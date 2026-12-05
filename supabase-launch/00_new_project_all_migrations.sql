-- =============================================================================
-- Teklozy — NEW, EMPTY Supabase project only: creates the whole database
-- (every file in backend/supabase/migrations, in order, including the launch
-- updates). Do NOT run this on a project that already has Teklozy data — use
-- 01_precheck.sql and 02_apply_launch_updates.sql there instead.
-- Supabase Dashboard → SQL Editor → New query → paste all → Run.
-- Runs in one transaction: if anything fails, nothing is created.
-- =============================================================================
begin;

-- >>>>>>>>>>>>>>>>>>>> 202610300001_initial_landing_page_backend.sql
-- Teklozy landing-page backend: profiles, public contact submissions and RLS.
-- Run this migration in Supabase SQL Editor or with Supabase CLI.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  institution_name text not null default '',
  role text not null default 'student' check (role in ('student', 'teacher', 'management')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists profiles_role_idx on public.profiles(role);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_role text;
begin
  requested_role := coalesce(new.raw_user_meta_data ->> 'requested_role', new.raw_user_meta_data ->> 'role', 'student');
  -- Public registration may create student or teacher accounts only.
  -- Management access must be provisioned by a trusted administrator.
  if requested_role not in ('student', 'teacher') then
    requested_role := 'student';
  end if;

  insert into public.profiles (id, full_name, institution_name, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''),
    coalesce(new.raw_user_meta_data ->> 'institution_name', new.raw_user_meta_data ->> 'college', ''),
    requested_role
  )
  on conflict (id) do update set
    full_name = excluded.full_name,
    institution_name = excluded.institution_name,
    updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
before update on public.profiles
for each row execute procedure public.set_updated_at();

create table if not exists public.contact_submissions (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(trim(full_name)) between 2 and 120),
  email text not null check (char_length(email) <= 254 and email ~* '^[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}$'),
  topic text not null check (topic in ('Student / Learner', 'College Partnership', 'Mentorship', 'Other')),
  message text not null check (char_length(trim(message)) between 10 and 5000),
  source text not null default 'landing_page' check (source = 'landing_page'),
  status text not null default 'new' check (status in ('new', 'in_progress', 'resolved', 'spam')),
  created_at timestamptz not null default now()
);

create index if not exists contact_submissions_created_at_idx
  on public.contact_submissions(created_at desc);
create index if not exists contact_submissions_status_idx
  on public.contact_submissions(status);

alter table public.profiles enable row level security;
alter table public.contact_submissions enable row level security;

-- Users can read their own profile. They cannot change their role from the client.
drop policy if exists "Users can read own profile" on public.profiles;
create policy "Users can read own profile"
on public.profiles for select
to authenticated
using (auth.uid() = id);

-- Profile writes are performed by the trusted auth trigger/admin only.

-- Anonymous visitors may submit contact forms; public users cannot read or modify submissions.
drop policy if exists "Anyone can submit landing page contact form" on public.contact_submissions;
create policy "Anyone can submit landing page contact form"
on public.contact_submissions for insert
to anon, authenticated
with check (
  source = 'landing_page'
  and status = 'new'
  and char_length(trim(full_name)) between 2 and 120
  and char_length(trim(message)) between 10 and 5000
);

revoke all on public.profiles from anon;
revoke insert, update, delete on public.profiles from authenticated;
grant select on public.profiles to authenticated;


revoke all on public.contact_submissions from anon, authenticated;
grant insert (full_name, email, topic, message, source) on public.contact_submissions to anon, authenticated;

-- Never expose a service_role key in frontend code. Use Supabase Dashboard/admin tools
-- to assign management role to trusted staff, e.g.:
-- update public.profiles set role = 'management' where id = '<auth-user-uuid>';

-- >>>>>>>>>>>>>>>>>>>> 202611170001_events_and_clubs_ecosystem.sql
-- ============================================================================
-- TEKLOZY EVENTS & PROGRAMS AND STUDENT CLUBS ECOSYSTEM MIGRATION
-- Migration: 202611170001_events_and_clubs_ecosystem.sql
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. EVENTS TABLES
-- ----------------------------------------------------------------------------

create table if not exists public.events (
  id text primary key,
  slug text unique not null,
  title text not null,
  tagline text not null default '',
  category text not null check (category in ('Hackathon', 'Workshop', 'Webinar', 'Bootcamp', 'Competition')),
  dates text not null,
  start_date timestamptz not null,
  end_date timestamptz not null,
  duration text not null,
  mode text not null check (mode in ('Online', 'Hybrid', 'In-person')),
  location text not null,
  banner_url text,
  registration_status text not null default 'Open' check (registration_status in ('Open', 'Closed', 'Coming Soon')),
  registration_deadline text not null,
  capacity integer default 200,
  current_registrations integer default 0,
  is_featured boolean not null default false,
  is_published boolean not null default true,
  about text not null,
  themes jsonb not null default '[]'::jsonb,
  eligibility text[] not null default '{}',
  team_config jsonb not null default '{"minTeamSize": 1, "maxTeamSize": 4, "allowIndividual": true}'::jsonb,
  rules text[] not null default '{}',
  faqs jsonb not null default '[]'::jsonb,
  placeholders jsonb not null default '{"venue": "To be announced", "prizes": "To be announced", "sponsors": "To be announced", "finalProblems": "To be announced"}'::jsonb,
  provisional_schedule jsonb not null default '[]'::jsonb,
  announcements jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists events_slug_idx on public.events(slug);
create index if not exists events_category_idx on public.events(category);
create index if not exists events_is_published_idx on public.events(is_published);

-- Event Schedules (normalized details)
create table if not exists public.event_schedules (
  id uuid primary key default gen_random_uuid(),
  event_id text not null references public.events(id) on delete cascade,
  day_label text not null,
  schedule_date date not null,
  is_provisional boolean not null default true,
  time_start text not null,
  time_end text,
  title text not null,
  description text not null default '',
  order_index integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists event_schedules_event_id_idx on public.event_schedules(event_id);

-- Event Registrations
create table if not exists public.event_registrations (
  id text primary key, -- e.g. TK-EVT-2026-10492
  event_id text not null references public.events(id) on delete cascade,
  event_title text not null,
  student_id uuid references auth.users(id) on delete set null,
  full_name text not null check (char_length(trim(full_name)) >= 2),
  email text not null check (email ~* '^[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}$'),
  phone text not null,
  college text not null,
  degree text not null,
  branch text not null,
  current_year text not null,
  location text not null,
  participation_type text not null check (participation_type in ('Individual', 'Team')),
  team_name text,
  team_size integer not null default 1,
  team_members jsonb not null default '[]'::jsonb,
  preferred_domain text not null,
  technical_skills text[] not null default '{}',
  experience_level text not null,
  github_url text,
  linkedin_url text,
  portfolio_url text,
  project_highlight text,
  motivation text not null,
  status text not null default 'Submitted' check (status in ('Submitted', 'Under Review', 'Confirmed', 'Waitlisted', 'Rejected', 'Cancelled')),
  submission_url text,
  reviewer_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint event_registrations_email_event_unique unique(event_id, email)
);

create index if not exists event_registrations_event_id_idx on public.event_registrations(event_id);
create index if not exists event_registrations_email_idx on public.event_registrations(email);
create index if not exists event_registrations_status_idx on public.event_registrations(status);

-- Event Teams (Detailed team entity)
create table if not exists public.event_teams (
  id uuid primary key default gen_random_uuid(),
  event_id text not null references public.events(id) on delete cascade,
  team_name text not null,
  team_code text unique,
  leader_registration_id text references public.event_registrations(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Event Team Members
create table if not exists public.event_team_members (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.event_teams(id) on delete cascade,
  member_name text not null,
  member_email text not null,
  member_phone text,
  member_college text,
  role_in_team text default 'Member',
  created_at timestamptz not null default now()
);

-- Event Announcements
create table if not exists public.event_announcements (
  id uuid primary key default gen_random_uuid(),
  event_id text not null references public.events(id) on delete cascade,
  title text not null,
  content text not null,
  is_important boolean not null default false,
  published_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 2. CLUBS TABLES
-- ----------------------------------------------------------------------------

create table if not exists public.clubs (
  id text primary key, -- e.g. 'dev-club'
  slug text unique not null,
  name text not null,
  tagline text not null default '',
  description text not null,
  icon_name text not null default 'Code2',
  accent_color text not null default '#0088E0',
  banner_gradient text not null default 'from-blue-600 to-indigo-700',
  category text not null,
  is_published boolean not null default true,
  is_application_open boolean not null default true,
  application_deadline text not null default '15 December 2026',
  mission text not null,
  objectives text[] not null default '{}',
  key_focus_areas text[] not null default '{}',
  skills_developed text[] not null default '{}',
  example_activities jsonb not null default '[]'::jsonb,
  sample_projects jsonb not null default '[]'::jsonb,
  expected_participation text not null,
  membership_requirements text[] not null default '{}',
  announcements jsonb not null default '[]'::jsonb,
  active_members_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists clubs_slug_idx on public.clubs(slug);
create index if not exists clubs_is_published_idx on public.clubs(is_published);

-- Club Interests dictionary
create table if not exists public.club_interests (
  id uuid primary key default gen_random_uuid(),
  club_id text not null references public.clubs(id) on delete cascade,
  interest_name text not null,
  description text,
  created_at timestamptz not null default now()
);

-- Club Applications (8-Step complete record)
create table if not exists public.club_applications (
  id text primary key, -- e.g. TK-CLB-2026-84920
  club_id text not null references public.clubs(id) on delete cascade,
  club_name text not null,
  student_id uuid references auth.users(id) on delete set null,

  -- Step 1: Personal
  full_name text not null,
  email text not null check (email ~* '^[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}$'),
  phone text not null,
  date_of_birth text,
  college text not null,
  degree text not null,
  branch text not null,
  current_year text not null,
  graduation_year text not null,
  location text not null,

  -- Step 2: Academic
  current_course text not null,
  specialization text not null,
  relevant_coursework text not null,
  cgpa_or_percentage text,
  academic_projects_summary text not null,
  certifications text not null,

  -- Step 3: Interests
  club_specific_interests text[] not null default '{}',
  primary_interest text not null,
  secondary_interests text[] not null default '{}',
  reason_for_joining text not null,
  learning_goals text not null,
  expected_contributions text not null,

  -- Step 4: Skills
  skills jsonb not null default '[]'::jsonb,

  -- Step 5: Projects
  projects jsonb not null default '[]'::jsonb,
  hackathon_experience text not null,
  community_experience text,
  leadership_experience text,

  -- Step 6: Resume
  resume_file_name text,
  resume_file_size integer,
  resume_storage_path text, -- Private path in Supabase Storage

  -- Step 7: Availability & Commitment
  hours_per_week text not null,
  preferred_days text[] not null default '{}',
  work_mode_preference text not null,
  willingness_meetings boolean not null default true,
  willingness_collaboration boolean not null default true,
  availability_notes text,

  -- Step 8: Meta & Status
  status text not null default 'Submitted' check (
    status in ('Draft', 'Submitted', 'Under Review', 'Shortlisted', 'Interview Scheduled', 'Accepted', 'Waitlisted', 'Rejected', 'Withdrawn')
  ),
  consent_given boolean not null default true,
  reviewer_notes jsonb not null default '[]'::jsonb,
  membership_id text,
  membership_issued_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint club_applications_email_club_unique unique(club_id, email)
);

create index if not exists club_applications_club_id_idx on public.club_applications(club_id);
create index if not exists club_applications_email_idx on public.club_applications(email);
create index if not exists club_applications_status_idx on public.club_applications(status);
create index if not exists club_applications_created_at_idx on public.club_applications(created_at desc);

-- Club Application Skills (Normalized lookup for filtering)
create table if not exists public.club_application_skills (
  id uuid primary key default gen_random_uuid(),
  application_id text not null references public.club_applications(id) on delete cascade,
  skill_name text not null,
  proficiency text not null check (proficiency in ('Beginner', 'Intermediate', 'Advanced')),
  created_at timestamptz not null default now()
);

create index if not exists club_app_skills_name_idx on public.club_application_skills(skill_name);

-- Club Application Projects (Normalized lookup)
create table if not exists public.club_application_projects (
  id uuid primary key default gen_random_uuid(),
  application_id text not null references public.club_applications(id) on delete cascade,
  title text not null,
  description text not null,
  technologies text not null,
  project_type text not null default 'Individual',
  github_url text,
  live_demo_url text,
  created_at timestamptz not null default now()
);

-- Club Memberships (Official member roster)
create table if not exists public.club_memberships (
  id uuid primary key default gen_random_uuid(),
  membership_id text unique not null, -- e.g. TK-MBR-DEV-2026-1042
  club_id text not null references public.clubs(id) on delete cascade,
  club_name text not null,
  student_id uuid references auth.users(id) on delete set null,
  student_name text not null,
  student_email text not null,
  college text not null,
  role text not null default 'Core Member',
  joined_at timestamptz not null default now(),
  status text not null default 'Active' check (status in ('Active', 'Alumni', 'Inactive'))
);

create index if not exists club_memberships_club_id_idx on public.club_memberships(club_id);
create index if not exists club_memberships_email_idx on public.club_memberships(student_email);

-- Club Reviewer Notes
create table if not exists public.club_reviewer_notes (
  id uuid primary key default gen_random_uuid(),
  application_id text not null references public.club_applications(id) on delete cascade,
  reviewer_id uuid references auth.users(id) on delete set null,
  author_name text not null default 'Admissions Reviewer',
  note text not null,
  created_at timestamptz not null default now()
);

-- Club Announcements
create table if not exists public.club_announcements (
  id uuid primary key default gen_random_uuid(),
  club_id text not null references public.clubs(id) on delete cascade,
  title text not null,
  content text not null,
  is_important boolean not null default false,
  published_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 3. STORAGE BUCKET CONFIGURATION FOR RESUMES
-- ----------------------------------------------------------------------------

-- Insert private bucket if not exists
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('club-resumes', 'club-resumes', false, 5242880, array['application/pdf']::text[])
on conflict (id) do update set
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = array['application/pdf']::text[];

-- ----------------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY (RLS) POLICIES
-- ----------------------------------------------------------------------------

alter table public.events enable row level security;
alter table public.event_schedules enable row level security;
alter table public.event_registrations enable row level security;
alter table public.event_teams enable row level security;
alter table public.event_team_members enable row level security;
alter table public.event_announcements enable row level security;

alter table public.clubs enable row level security;
alter table public.club_interests enable row level security;
alter table public.club_applications enable row level security;
alter table public.club_application_skills enable row level security;
alter table public.club_application_projects enable row level security;
alter table public.club_memberships enable row level security;
alter table public.club_reviewer_notes enable row level security;
alter table public.club_announcements enable row level security;

-- Events: Everyone can read published events
drop policy if exists "Public can read published events" on public.events;
create policy "Public can read published events"
  on public.events for select
  using (is_published = true);

-- Event Registrations: Anyone/Authenticated can insert
drop policy if exists "Anyone can submit event registration" on public.event_registrations;
create policy "Anyone can submit event registration"
  on public.event_registrations for insert
  to anon, authenticated
  with check (
    status = 'Submitted'
    and char_length(trim(full_name)) >= 2
    and char_length(trim(email)) >= 5
  );

-- Event Registrations: Users can select their own
drop policy if exists "Users can view own event registrations" on public.event_registrations;
create policy "Users can view own event registrations"
  on public.event_registrations for select
  using (
    auth.uid() = student_id
    or email = (auth.jwt() ->> 'email')
  );

-- Clubs: Everyone can view published clubs
drop policy if exists "Public can view published clubs" on public.clubs;
create policy "Public can view published clubs"
  on public.clubs for select
  using (is_published = true);

-- Club Applications: Students can submit applications
drop policy if exists "Anyone can submit club application" on public.club_applications;
create policy "Anyone can submit club application"
  on public.club_applications for insert
  to anon, authenticated
  with check (
    status = 'Submitted'
    and char_length(trim(full_name)) >= 2
    and char_length(trim(email)) >= 5
  );

-- Club Applications: Students can read only their own application
drop policy if exists "Students can read own club applications" on public.club_applications;
create policy "Students can read own club applications"
  on public.club_applications for select
  using (
    auth.uid() = student_id
    or email = (auth.jwt() ->> 'email')
  );

-- Ensure profiles table exists if initial migration was not run yet
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  institution_name text not null default '',
  role text not null default 'student' check (role in ('student', 'teacher', 'management')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Management role check helper function
create or replace function public.is_management()
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'management'
  );
$$;

-- Management policies (full access)
drop policy if exists "Management full access events" on public.events;
create policy "Management full access events"
  on public.events for all
  using (public.is_management());

drop policy if exists "Management full access event registrations" on public.event_registrations;
create policy "Management full access event registrations"
  on public.event_registrations for all
  using (public.is_management());

drop policy if exists "Management full access clubs" on public.clubs;
create policy "Management full access clubs"
  on public.clubs for all
  using (public.is_management());

drop policy if exists "Management full access club applications" on public.club_applications;
create policy "Management full access club applications"
  on public.club_applications for all
  using (public.is_management());

drop policy if exists "Management full access club memberships" on public.club_memberships;
create policy "Management full access club memberships"
  on public.club_memberships for all
  using (public.is_management());

-- Storage RLS: Resumes are private
drop policy if exists "Applicants can upload resume" on storage.objects;
create policy "Applicants can upload resume"
  on storage.objects for insert
  to anon, authenticated
  with check (
    bucket_id = 'club-resumes'
  );

drop policy if exists "Applicants read own resume" on storage.objects;
create policy "Applicants read own resume"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'club-resumes'
    and (
      storage.foldername(name))[1] = 'applicants'
      and (auth.uid()::text = (storage.foldername(name))[2] or public.is_management())
  );

-- Grants
grant select on public.events to anon, authenticated;
grant insert, select on public.event_registrations to anon, authenticated;
grant select on public.clubs to anon, authenticated;
grant insert, select on public.club_applications to anon, authenticated;
grant select on public.club_memberships to anon, authenticated;

-- >>>>>>>>>>>>>>>>>>>> 202611290001_cashfree_payments_and_hackathon_teams.sql
-- ==============================================================================
-- Teklozy Hackathon 2026: Cashfree Payments & Structured Team Registration Schema
-- Migration: 202611290001_cashfree_payments_and_hackathon_teams.sql
-- ==============================================================================

-- 1. Hackathon Teams Table
create table if not exists public.hackathon_teams (
  id uuid primary key default gen_random_uuid(),
  registration_id text unique not null,
  team_name text not null,
  team_size integer not null check (team_size between 2 and 4),
  challenge_domain text not null check (challenge_domain in ('Agriculture', 'Medical', 'Finance')),
  challenge_name text not null,
  leader_name text not null,
  leader_email text not null,
  leader_phone text not null,
  leader_college text not null,
  leader_department text,
  leader_year text,
  leader_github text,
  leader_linkedin text,
  total_fee numeric(10, 2) not null check (total_fee = team_size * 150.00),
  payment_status text not null default 'Pending' check (payment_status in ('Pending', 'Paid', 'Failed', 'Refunded')),
  status text not null default 'Submitted' check (status in ('Submitted', 'Confirmed', 'Waitlisted', 'Cancelled')),
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 2. Hackathon Participants Table (Members 2 to 4)
create table if not exists public.hackathon_participants (
  id uuid primary key default gen_random_uuid(),
  team_id uuid references public.hackathon_teams(id) on delete cascade not null,
  member_index integer not null check (member_index between 2 and 4),
  full_name text not null,
  email text not null,
  phone text not null,
  college text not null,
  department text,
  year_of_study text,
  github_url text,
  linkedin_url text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 3. Cashfree Payment Orders Table
create table if not exists public.cashfree_orders (
  id uuid primary key default gen_random_uuid(),
  order_id text unique not null,
  team_id uuid references public.hackathon_teams(id) on delete cascade not null,
  registration_id text not null,
  order_amount numeric(10, 2) not null,
  order_currency text not null default 'INR',
  payment_session_id text,
  customer_id text not null,
  customer_email text not null,
  customer_phone text not null,
  order_status text not null default 'ACTIVE' check (order_status in ('ACTIVE', 'PAID', 'EXPIRED', 'FAILED', 'TERMINATED')),
  environment text not null default 'SANDBOX' check (environment in ('SANDBOX', 'PRODUCTION')),
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 4. Payment Transactions Table
create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  order_id text references public.cashfree_orders(order_id) on delete cascade not null,
  cf_payment_id text unique,
  payment_amount numeric(10, 2) not null,
  payment_currency text not null default 'INR',
  payment_mode text,
  payment_status text not null check (payment_status in ('SUCCESS', 'FAILED', 'PENDING', 'USER_DROPPED', 'CANCELLED')),
  payment_time timestamp with time zone,
  bank_reference text,
  auth_id text,
  raw_response jsonb,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 5. Webhook Audit Events Table (Idempotent Webhook Processing)
create table if not exists public.cashfree_webhook_events (
  id uuid primary key default gen_random_uuid(),
  event_id text unique not null,
  event_type text not null,
  order_id text not null,
  signature text,
  raw_payload jsonb not null,
  processed_at timestamp with time zone default timezone('utc'::text, now()) not null,
  status text not null default 'PROCESSED'
);

-- Indexes for Fast Querying & Uniqueness
create index if not exists idx_hackathon_teams_reg_id on public.hackathon_teams(registration_id);
create index if not exists idx_hackathon_teams_leader_email on public.hackathon_teams(leader_email);
create index if not exists idx_hackathon_participants_team_id on public.hackathon_participants(team_id);
create index if not exists idx_cashfree_orders_order_id on public.cashfree_orders(order_id);
create index if not exists idx_cashfree_orders_reg_id on public.cashfree_orders(registration_id);
create index if not exists idx_payment_transactions_cf_pay_id on public.payment_transactions(cf_payment_id);
create index if not exists idx_webhook_events_order_id on public.cashfree_webhook_events(order_id);

-- Enable Row Level Security (RLS)
alter table public.hackathon_teams enable row level security;
alter table public.hackathon_participants enable row level security;
alter table public.cashfree_orders enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.cashfree_webhook_events enable row level security;

-- Public Anonymous Policies for Viewing / Creating Registrations
create policy "Allow anonymous creation of hackathon teams"
  on public.hackathon_teams for insert with check (true);

create policy "Allow reading confirmed teams"
  on public.hackathon_teams for select using (true);

create policy "Allow anonymous creation of participants"
  on public.hackathon_participants for insert with check (true);

create policy "Allow reading participants"
  on public.hackathon_participants for select using (true);

create policy "Allow reading cashfree orders"
  on public.cashfree_orders for select using (true);

-- >>>>>>>>>>>>>>>>>>>> 202612020001_hackathon_registrations_rls_and_sheets_sync.sql
-- ============================================================================
-- Teklozy Hackathon 2026: Verified Registration & Google Sheets Sync Schema
-- Migration: 202612020001_hackathon_registrations_rls_and_sheets_sync.sql
-- ============================================================================

create extension if not exists pgcrypto;

-- Ensure hackathon_registrations exists and has all required columns
create table if not exists public.hackathon_registrations (
  id uuid primary key default gen_random_uuid(),
  registration_id text unique,
  user_id uuid references auth.users(id) on delete set null,
  event_id text not null default 'teklozy-hackathon-2026',
  event_title text not null default 'Teklozy Hackathon 2026',
  team_name text not null,
  team_size integer not null check (team_size between 2 and 4),
  challenge_domain text not null,
  challenge_name text not null,
  leader_name text not null,
  leader_email text not null,
  leader_phone text not null,
  leader_college text not null,
  leader_department text,
  leader_year text,
  leader_github text,
  leader_linkedin text,
  participants jsonb not null default '[]'::jsonb,
  total_fee numeric(10, 2) not null default 0,
  payment_status text not null default 'Pending',
  payment_reference text,
  status text not null default 'Submitted',
  terms_version text default 'hackathon-2026-v2',
  sheets_synced boolean not null default false,
  sheets_sync_error text,
  sheets_synced_at timestamptz,
  created_at timestamptz not null default timezone('utc'::text, now()),
  updated_at timestamptz not null default timezone('utc'::text, now())
);

-- Add missing columns safely if table already existed with partial schema
alter table public.hackathon_registrations add column if not exists registration_id text unique;
alter table public.hackathon_registrations add column if not exists user_id uuid references auth.users(id) on delete set null;
alter table public.hackathon_registrations add column if not exists event_id text not null default 'teklozy-hackathon-2026';
alter table public.hackathon_registrations add column if not exists event_title text not null default 'Teklozy Hackathon 2026';
alter table public.hackathon_registrations add column if not exists team_name text;
alter table public.hackathon_registrations add column if not exists team_size integer;
alter table public.hackathon_registrations add column if not exists challenge_domain text;
alter table public.hackathon_registrations add column if not exists challenge_name text;
alter table public.hackathon_registrations add column if not exists leader_name text;
alter table public.hackathon_registrations add column if not exists leader_email text;
alter table public.hackathon_registrations add column if not exists leader_phone text;
alter table public.hackathon_registrations add column if not exists leader_college text;
alter table public.hackathon_registrations add column if not exists leader_department text;
alter table public.hackathon_registrations add column if not exists leader_year text;
alter table public.hackathon_registrations add column if not exists leader_github text;
alter table public.hackathon_registrations add column if not exists leader_linkedin text;
alter table public.hackathon_registrations add column if not exists participants jsonb not null default '[]'::jsonb;
alter table public.hackathon_registrations add column if not exists total_fee numeric(10, 2) not null default 0;
alter table public.hackathon_registrations add column if not exists payment_status text not null default 'Pending';
alter table public.hackathon_registrations add column if not exists payment_reference text;
alter table public.hackathon_registrations add column if not exists status text not null default 'Submitted';
alter table public.hackathon_registrations add column if not exists terms_version text default 'hackathon-2026-v2';
alter table public.hackathon_registrations add column if not exists sheets_synced boolean not null default false;
alter table public.hackathon_registrations add column if not exists sheets_sync_error text;
alter table public.hackathon_registrations add column if not exists sheets_synced_at timestamptz;
alter table public.hackathon_registrations add column if not exists created_at timestamptz not null default timezone('utc'::text, now());
alter table public.hackathon_registrations add column if not exists updated_at timestamptz not null default timezone('utc'::text, now());

-- Unique & lookup indexes
create index if not exists idx_hackathon_reg_user_id on public.hackathon_registrations(user_id);
create index if not exists idx_hackathon_reg_leader_email on public.hackathon_registrations(leader_email);
create index if not exists idx_hackathon_reg_sheets_synced on public.hackathon_registrations(sheets_synced);

-- Enable RLS
alter table public.hackathon_registrations enable row level security;

-- Grant authenticated users access (scoped by RLS to their own rows)
grant usage on schema public to authenticated;
grant select, insert, update on public.hackathon_registrations to authenticated;

-- RLS Policies
drop policy if exists "Authenticated users can view own hackathon registrations" on public.hackathon_registrations;
create policy "Authenticated users can view own hackathon registrations"
  on public.hackathon_registrations
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Authenticated users can insert own hackathon registrations" on public.hackathon_registrations;
create policy "Authenticated users can insert own hackathon registrations"
  on public.hackathon_registrations
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Authenticated users can update own hackathon registrations" on public.hackathon_registrations;
create policy "Authenticated users can update own hackathon registrations"
  on public.hackathon_registrations
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- >>>>>>>>>>>>>>>>>>>> 202612020002_clubs_sheets_sync_and_rls.sql
-- ============================================================================
-- Teklozy Clubs: Google Sheets Sync Tracking & RLS Policies
-- Migration: 202612020002_clubs_sheets_sync_and_rls.sql
-- ============================================================================

-- Add Google Sheets sync tracking columns to club_applications
alter table if exists public.club_applications
  add column if not exists sheets_synced boolean not null default false,
  add column if not exists sheets_sync_error text,
  add column if not exists sheets_synced_at timestamptz,
  add column if not exists sheets_worksheet_name text;

create index if not exists idx_club_applications_sheets_synced
  on public.club_applications(sheets_synced);

-- Enable RLS and grant authenticated role access
alter table if exists public.club_applications enable row level security;
grant usage on schema public to authenticated;
grant select, insert, update on public.club_applications to authenticated;

drop policy if exists "Students can view own club applications" on public.club_applications;
create policy "Students can view own club applications"
  on public.club_applications
  for select
  to authenticated
  using (auth.uid() = student_id);

drop policy if exists "Students can insert own club applications" on public.club_applications;
create policy "Students can insert own club applications"
  on public.club_applications
  for insert
  to authenticated
  with check (auth.uid() = student_id);

drop policy if exists "Admins and teachers can view all club applications" on public.club_applications;
create policy "Admins and teachers can view all club applications"
  on public.club_applications
  for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('management', 'teacher')
    )
  );

drop policy if exists "Admins and teachers can update club applications" on public.club_applications;
create policy "Admins and teachers can update club applications"
  on public.club_applications
  for update
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('management', 'teacher')
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('management', 'teacher')
    )
  );

-- >>>>>>>>>>>>>>>>>>>> 202612020003_clean_hackathon_registrations_columns.sql
-- ============================================================================
-- Clean up duplicate columns in public.hackathon_registrations
-- Keeps one canonical column per form field (matching Google Sheets 1:1)
-- Migration: 202612020003_clean_hackathon_registrations_columns.sql
-- ============================================================================

-- 0. Make sure the canonical columns exist. On the hosted project they were
--    created outside the migrations; without this, a fresh database (local,
--    staging, disaster recovery) cannot be rebuilt from the repository.
--    Every statement is a no-op where the column already exists.
alter table public.hackathon_registrations add column if not exists team_leader_name text;
alter table public.hackathon_registrations add column if not exists email text;
alter table public.hackathon_registrations add column if not exists phone text;
alter table public.hackathon_registrations add column if not exists college text;
alter table public.hackathon_registrations add column if not exists track text;
alter table public.hackathon_registrations add column if not exists registration_status text default 'Submitted';

-- 1. Backfill canonical columns from any temporary duplicate columns on existing rows
--    (only while the old columns still exist, so this file can be run again).
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'hackathon_registrations' and column_name = 'leader_name') then
    execute $sql$
update public.hackathon_registrations
set
  team_leader_name = coalesce(nullif(team_leader_name, ''), leader_name),
  email = coalesce(nullif(email, ''), leader_email),
  phone = coalesce(nullif(phone, ''), leader_phone),
  college = coalesce(nullif(college, ''), leader_college),
  track = coalesce(
    nullif(track, ''),
    case
      when coalesce(challenge_domain, '') <> '' and coalesce(challenge_name, '') <> ''
        then challenge_domain || ' — ' || challenge_name
      else coalesce(challenge_domain, challenge_name, '')
    end
  ),
  registration_status = coalesce(nullif(status, ''), registration_status, 'Submitted')
where
  team_leader_name is null
  or email is null
  or phone is null
  or college is null
  or track is null
    $sql$;
  end if;
end $$;

-- 2. Drop redundant duplicate columns
alter table public.hackathon_registrations
  drop column if exists leader_name,
  drop column if exists leader_email,
  drop column if exists leader_phone,
  drop column if exists leader_college,
  drop column if exists challenge_domain,
  drop column if exists challenge_name,
  drop column if exists status;

-- 3. Ensure canonical indexes exist
drop index if exists idx_hackathon_reg_leader_email;
create index if not exists idx_hackathon_reg_email on public.hackathon_registrations(email);

-- >>>>>>>>>>>>>>>>>>>> 202612050001_launch_security_hardening.sql
-- ============================================================================
-- Launch security hardening (QA review of hackathon-main 1fd8aff, 5 Dec 2026)
--
--  1. Sign-up can no longer self-assign the reviewer ("teacher"/Mentor) role.
--     Reviewer and management roles are granted by an administrator only.
--  2. hackathon_registrations is written only by the server (/api, service
--     role). Students keep read access to their own rows but can no longer
--     insert or update them, so they cannot mark themselves Paid/Confirmed.
--  3. One Razorpay payment can confirm at most one registration, and one
--     account has at most one registration per event (database-enforced).
--  4. club_applications is written only by the server; anonymous inserts with
--     an arbitrary student_id are no longer possible.
--  5. Two-club rule: a student holds at most two club places. Active
--     applications (Submitted, Under Review, Shortlisted, Interview Scheduled,
--     Waitlisted, Accepted) and Active memberships count; Draft, Rejected and
--     Withdrawn do not. Enforced transactionally (per-student advisory lock)
--     on insert and on status changes, for every write path.
--  6. Legacy Cashfree tables (hackathon_teams, hackathon_participants,
--     cashfree_*) are no longer used (payments are Razorpay). They allowed
--     anyone to read team members' names, e-mails and phones, and to insert
--     rows. All browser access is removed; the data itself is kept.
--  7. Resume storage: only signed-in students may upload, only into their own
--     folder (applicants/<user id>/...). Students read their own files;
--     management and reviewers read all.
--  8. Club applications are visible to their owner by account id only (not by
--     a typed e-mail address).
--  9. The five clubs the site offers exist in public.clubs (applications have
--     a foreign key to it). Existing club rows are never changed.
--
-- Existing data is never modified or deleted. If existing rows already break
-- rule 3, this migration stops with a message so they can be fixed by hand;
-- use public.audit_launch_integrity() to list problems (see docs/qa).
-- ============================================================================

-- 1. Student-only self sign-up ------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Whatever role the browser sends in sign-up metadata is ignored: every
  -- self-registered account is a student. Reviewer (teacher) and management
  -- roles are assigned by an administrator in public.profiles.
  insert into public.profiles (id, full_name, institution_name, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''),
    coalesce(new.raw_user_meta_data ->> 'institution_name', new.raw_user_meta_data ->> 'college', ''),
    'student'
  )
  on conflict (id) do update set
    full_name = excluded.full_name,
    institution_name = excluded.institution_name,
    updated_at = now();
  return new;
end;
$$;

-- 2. Server-only writes to hackathon registrations ----------------------------
drop policy if exists "Authenticated users can insert own hackathon registrations" on public.hackathon_registrations;
drop policy if exists "Authenticated users can update own hackathon registrations" on public.hackathon_registrations;
revoke all on public.hackathon_registrations from anon, authenticated;
grant select on public.hackathon_registrations to authenticated;

alter table public.hackathon_registrations add column if not exists razorpay_order_id text;

-- 3. One payment -> one registration; one registration per account per event --
do $$
begin
  if exists (
    select 1 from public.hackathon_registrations
    where payment_reference is not null
    group by payment_reference having count(*) > 1
  ) then
    raise exception 'launch_hardening: the same payment_reference is used by more than one hackathon registration. Fix these rows by hand (select * from public.audit_launch_integrity()) and re-run.';
  end if;
  if exists (
    select 1 from public.hackathon_registrations
    where user_id is not null
    group by user_id, event_id having count(*) > 1
  ) then
    raise exception 'launch_hardening: an account has more than one hackathon registration for the same event. Fix these rows by hand and re-run.';
  end if;
end $$;

create unique index if not exists hackathon_reg_payment_reference_uniq
  on public.hackathon_registrations (payment_reference) where payment_reference is not null;
create unique index if not exists hackathon_reg_razorpay_order_uniq
  on public.hackathon_registrations (razorpay_order_id) where razorpay_order_id is not null;
create unique index if not exists hackathon_reg_user_event_uniq
  on public.hackathon_registrations (user_id, event_id) where user_id is not null;

-- 4. Server-only inserts to club applications ---------------------------------
drop policy if exists "Anyone can submit club application" on public.club_applications;
drop policy if exists "Students can insert own club applications" on public.club_applications;
-- Least privilege: students read their own rows (RLS); mentors/management
-- may also update through RLS policies. Nothing else from the browser.
revoke all on public.club_applications from anon, authenticated;
grant select, update on public.club_applications to authenticated;

-- 5. Two-club rule ------------------------------------------------------------
create or replace function public.club_application_occupies_place(p_status text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_status in ('Submitted', 'Under Review', 'Shortlisted', 'Interview Scheduled', 'Waitlisted', 'Accepted');
$$;

create or replace function public.enforce_club_places()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_places integer;
begin
  if new.student_id is null or not public.club_application_occupies_place(new.status) then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and public.club_application_occupies_place(old.status)
     and old.student_id is not distinct from new.student_id
     and old.club_id = new.club_id then
    return new; -- moving between active states keeps the same place
  end if;

  -- Serialise all place-taking writes for this student (concurrent requests).
  perform pg_advisory_xact_lock(hashtextextended('teklozy-club-places:' || new.student_id::text, 0));

  if exists (
    select 1 from public.club_applications a
    where a.student_id = new.student_id and a.club_id = new.club_id and a.id <> new.id
      and public.club_application_occupies_place(a.status)
  ) or exists (
    select 1 from public.club_memberships m
    where m.student_id = new.student_id and m.club_id = new.club_id and m.status = 'Active'
  ) then
    raise exception 'You already have an active application or membership for this club.'
      using errcode = '23505', hint = 'club_duplicate';
  end if;

  select count(distinct club_id) into v_places from (
    select a.club_id from public.club_applications a
     where a.student_id = new.student_id and a.id <> new.id
       and public.club_application_occupies_place(a.status)
    union
    select m.club_id from public.club_memberships m
     where m.student_id = new.student_id and m.status = 'Active'
  ) taken;

  if v_places >= 2 then
    raise exception 'You can hold at most two club places. Withdraw an application or leave a club to apply here.'
      using errcode = 'P0001', hint = 'club_limit_reached';
  end if;
  return new;
end;
$$;

drop trigger if exists club_applications_enforce_places on public.club_applications;
create trigger club_applications_enforce_places
  before insert or update of status, student_id, club_id on public.club_applications
  for each row execute function public.enforce_club_places();

create or replace function public.enforce_club_membership_places()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_places integer;
begin
  if new.student_id is null or new.status <> 'Active' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'Active' and old.student_id is not distinct from new.student_id and old.club_id = new.club_id then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('teklozy-club-places:' || new.student_id::text, 0));
  select count(distinct club_id) into v_places from (
    select a.club_id from public.club_applications a
     where a.student_id = new.student_id and a.club_id <> new.club_id
       and public.club_application_occupies_place(a.status)
    union
    select m.club_id from public.club_memberships m
     where m.student_id = new.student_id and m.status = 'Active' and m.id <> new.id and m.club_id <> new.club_id
  ) taken;
  if v_places >= 2 then
    raise exception 'This student already holds two club places.'
      using errcode = 'P0001', hint = 'club_limit_reached';
  end if;
  return new;
end;
$$;

drop trigger if exists club_memberships_enforce_places on public.club_memberships;
create trigger club_memberships_enforce_places
  before insert or update of status, student_id, club_id on public.club_memberships
  for each row execute function public.enforce_club_membership_places();

-- Report-only integrity audit (never changes data). Management/service only.
create or replace function public.audit_launch_integrity()
returns table (problem text, subject text, details text)
language sql
stable
security definer
set search_path = ''
as $$
  select 'student_over_two_club_places', t.student_id::text, string_agg(t.club_id, ', ' order by t.club_id)
    from (
      select a.student_id, a.club_id from public.club_applications a
       where a.student_id is not null and public.club_application_occupies_place(a.status)
      union
      select m.student_id, m.club_id from public.club_memberships m
       where m.student_id is not null and m.status = 'Active'
    ) t
   group by t.student_id having count(distinct t.club_id) > 2
  union all
  select 'payment_reference_reused', r.payment_reference, string_agg(coalesce(r.registration_id, r.id::text), ', ')
    from public.hackathon_registrations r where r.payment_reference is not null
   group by r.payment_reference having count(*) > 1
  union all
  select 'account_with_multiple_registrations', r.user_id::text, string_agg(coalesce(r.registration_id, r.id::text), ', ')
    from public.hackathon_registrations r where r.user_id is not null
   group by r.user_id, r.event_id having count(*) > 1
  union all
  select 'paid_without_payment_reference', coalesce(r.registration_id, r.id::text), r.payment_status
    from public.hackathon_registrations r where r.payment_status = 'Paid' and r.payment_reference is null
  union all
  select 'self_assigned_reviewer_role', p.id::text, p.role
    from public.profiles p join auth.users u on u.id = p.id
   where p.role in ('teacher', 'management')
     and coalesce(u.raw_user_meta_data ->> 'requested_role', u.raw_user_meta_data ->> 'role') = p.role;
$$;

revoke all on function public.audit_launch_integrity() from public, anon, authenticated;
revoke all on function public.enforce_club_places() from public, anon, authenticated;
revoke all on function public.enforce_club_membership_places() from public, anon, authenticated;
grant execute on function public.audit_launch_integrity() to service_role;

-- 6. Lock down the unused Cashfree-era tables (data kept) ----------------------
do $$
declare t text;
begin
  foreach t in array array['hackathon_teams', 'hackathon_participants', 'cashfree_orders', 'payment_transactions', 'cashfree_webhook_events'] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
      execute format('revoke all on public.%I from anon, authenticated', t);
    end if;
  end loop;
end $$;
-- (only where the tables exist; a project without them is fine)
do $$
begin
  if to_regclass('public.hackathon_teams') is not null then
    drop policy if exists "Allow anonymous creation of hackathon teams" on public.hackathon_teams;
    drop policy if exists "Allow reading confirmed teams" on public.hackathon_teams;
  end if;
  if to_regclass('public.hackathon_participants') is not null then
    drop policy if exists "Allow anonymous creation of participants" on public.hackathon_participants;
    drop policy if exists "Allow reading participants" on public.hackathon_participants;
  end if;
  if to_regclass('public.cashfree_orders') is not null then
    drop policy if exists "Allow reading cashfree orders" on public.cashfree_orders;
  end if;
end $$;

-- 7. Resume storage ------------------------------------------------------------
drop policy if exists "Applicants can upload resume" on storage.objects;
create policy "Applicants can upload resume"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'club-resumes'
    and (storage.foldername(name))[1] = 'applicants'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

create or replace function public.is_club_reviewer()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('management', 'teacher'));
$$;
revoke all on function public.is_club_reviewer() from public, anon;
grant execute on function public.is_club_reviewer() to authenticated;

drop policy if exists "Applicants read own resume" on storage.objects;
create policy "Applicants read own resume"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'club-resumes'
    and (storage.foldername(name))[1] = 'applicants'
    and ((storage.foldername(name))[2] = auth.uid()::text or public.is_club_reviewer())
  );

-- 8. Club applications: owner by account id only -------------------------------
drop policy if exists "Students can read own club applications" on public.club_applications;

-- 9. The clubs offered on the site ---------------------------------------------
insert into public.clubs (id, slug, name, tagline, description, category, mission, expected_participation)
values
  ('dev-club', 'development-club', 'Development Club', '', 'Web, app and open-source development.', 'Development', 'Build real software together.', 'Weekly sessions'),
  ('ai-data-club', 'ai-data-science-club', 'Artificial Intelligence & Data Science Club', '', 'Machine learning, generative AI and data.', 'AI & Data', 'Learn and apply AI responsibly.', 'Weekly sessions'),
  ('design-creative-club', 'design-creative-club', 'Design & Creative Club', '', 'Interface, visual and product design.', 'Design', 'Design useful, delightful products.', 'Weekly sessions'),
  ('cyber-cloud-club', 'cybersecurity-cloud-club', 'Cybersecurity & Cloud Club', '', 'Security, ethical hacking and cloud.', 'Security & Cloud', 'Build and defend resilient systems.', 'Weekly sessions'),
  ('innovation-club', 'innovation-entrepreneurship-club', 'Innovation & Entrepreneurship Club', '', 'Turning student ideas into products.', 'Innovation', 'Turn ideas into ventures.', 'Weekly sessions')
on conflict do nothing;


-- >>>>>>>>>>>>>>>>>>>> 202612050002_razorpay_payment_ledger.sql
-- ============================================================================
-- Razorpay payment ledger (QA review, 5 Dec 2026)
--
-- Every Razorpay payment for the hackathon is recorded here by the server:
--   * by the signed webhook (/api/razorpay-webhook: order.paid,
--     payment.captured, payment.failed), and
--   * when a registration is confirmed (/api/hackathon/register).
-- It lets the organisers find payments that never became a registration
-- (browser closed after paying, duplicate payment) and refund or confirm
-- them by hand. Server-only: no browser access at all.
-- Amounts are integer paise.
-- ============================================================================

create table if not exists public.hackathon_payments (
  payment_id text primary key check (payment_id ~ '^pay_[A-Za-z0-9]+$'),
  order_id text not null check (order_id ~ '^order_[A-Za-z0-9]+$'),
  user_id uuid references auth.users(id) on delete set null,
  event_id text not null default 'teklozy-hackathon-2026',
  amount_paise integer not null check (amount_paise > 0),
  currency text not null default 'INR' check (currency = 'INR'),
  status text not null check (status in ('created', 'authorized', 'captured', 'failed', 'refunded')),
  registration_id text,
  last_event text,
  last_event_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists hackathon_payments_order_idx on public.hackathon_payments (order_id);
create index if not exists hackathon_payments_user_idx on public.hackathon_payments (user_id);

-- Webhook deliveries already processed (Razorpay may send an event more than
-- once). Only the id and type are kept, never the payload.
create table if not exists public.razorpay_webhook_events (
  event_id text primary key,
  event_type text not null,
  received_at timestamptz not null default now()
);

alter table public.hackathon_payments enable row level security;
alter table public.razorpay_webhook_events enable row level security;
revoke all on public.hackathon_payments from anon, authenticated;
revoke all on public.razorpay_webhook_events from anon, authenticated;
grant all on public.hackathon_payments to service_role;
grant all on public.razorpay_webhook_events to service_role;

-- Status only moves forward (a late "failed" or "authorized" event never
-- overwrites "captured"; "refunded" is final).
create or replace function public.record_hackathon_payment(
  p_payment_id text,
  p_order_id text,
  p_user_id uuid,
  p_amount_paise integer,
  p_currency text,
  p_status text,
  p_event text,
  p_registration_id text default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rank_of constant jsonb := '{"created":0,"failed":1,"authorized":2,"captured":3,"refunded":4}';
begin
  insert into public.hackathon_payments (payment_id, order_id, user_id, amount_paise, currency, status, registration_id, last_event, last_event_at)
  values (p_payment_id, p_order_id, p_user_id, p_amount_paise, p_currency, p_status, p_registration_id, p_event, now())
  on conflict (payment_id) do update set
    user_id = coalesce(public.hackathon_payments.user_id, excluded.user_id),
    registration_id = coalesce(excluded.registration_id, public.hackathon_payments.registration_id),
    status = case when (rank_of ->> excluded.status)::int > (rank_of ->> public.hackathon_payments.status)::int
                  then excluded.status else public.hackathon_payments.status end,
    last_event = excluded.last_event,
    last_event_at = now(),
    updated_at = now();
end;
$$;

revoke all on function public.record_hackathon_payment(text, text, uuid, integer, text, text, text, text) from public, anon, authenticated;
grant execute on function public.record_hackathon_payment(text, text, uuid, integer, text, text, text, text) to service_role;

-- Report-only: captured payments with no confirmed registration, and accounts
-- that paid more than once. Never changes data.
create or replace function public.audit_hackathon_payments()
returns table (problem text, payment_id text, order_id text, user_id uuid, amount_paise integer, captured_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select 'captured_without_registration', p.payment_id, p.order_id, p.user_id, p.amount_paise, p.last_event_at
    from public.hackathon_payments p
   where p.status = 'captured'
     and not exists (select 1 from public.hackathon_registrations r where r.payment_reference = p.payment_id)
  union all
  select 'account_paid_more_than_once', p.payment_id, p.order_id, p.user_id, p.amount_paise, p.last_event_at
    from public.hackathon_payments p
   where p.status = 'captured' and p.user_id is not null
     and (select count(*) from public.hackathon_payments q where q.user_id = p.user_id and q.status = 'captured' and q.event_id = p.event_id) > 1;
$$;

revoke all on function public.audit_hackathon_payments() from public, anon, authenticated;
grant execute on function public.audit_hackathon_payments() to service_role;

commit;
