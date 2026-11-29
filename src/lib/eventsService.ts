import { TeklozyEvent, EventRegistration, ParticipantRegistrationStatus } from '../types/events';
import { getValidSession, isSupabaseConfigured } from './supabase';

import hackathonImg from '../assets/images/community/community-8.webp';
import bootcampImg from '../assets/images/community/community-6.webp';
import webinarImg from '../assets/images/community/community-3.webp';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

const EVENTS_STORAGE_KEY = 'teklozy_events_cache_v2';
const REGISTRATIONS_STORAGE_KEY = 'teklozy_event_registrations_v2';

export const INITIAL_EVENTS: TeklozyEvent[] = [
  {
    id: 'teklozy-hackathon-2026',
    slug: 'teklozy-hackathon-2026',
    title: 'Teklozy Hackathon 2026',
    tagline: 'Code, collaborate, and build high-impact tech solutions in 24 hours.',
    category: 'Hackathon',
    dates: '19 December 2026 – 20 December 2026',
    startDate: '2026-12-19T09:00:00+05:30',
    endDate: '2026-12-20T15:00:00+05:30',
    duration: '24 Hours (Offline Sprint)',
    mode: 'In-person',
    location: 'Chalapathi Institute of Engineering and Technology, Guntur, Andhra Pradesh',
    bannerUrl: hackathonImg,
    imageUrl: hackathonImg,
    rating: 5.0,
    difficulty: 'Moderate Level',
    registrationStatus: 'Open',
    registrationDeadline: '12 December 2026, 11:59 PM IST',
    capacity: 250,
    currentRegistrations: 42,
    isFeatured: true,
    isPublished: true,
    about:
      'Teklozy Hackathon 2026 is an intense 24-hour offline student innovation sprint. Bring together your squad of 2 to 4 members to prototype production-ready solutions across Agriculture, Medical, and Finance domains with real mentor guidance and a ₹1,00,000 prize pool.',
    themes: [
      {
        title: 'Agriculture: AquaShare & ExportSure',
        description: 'Smart pump water distribution scheduling and document export-compliance verification.',
        isProvisional: false,
      },
      {
        title: 'Medical: ClaimCare AI & OTSync',
        description: 'Hospital insurance claim risk prediction and operation theatre schedule re-optimization.',
        isProvisional: false,
      },
      {
        title: 'Finance: NetPay & PayShield',
        description: 'Circular debt graph resolution and real-time UPI scam phrase indicator detection.',
        isProvisional: false,
      },
    ],
    eligibility: [
      'Open to all currently enrolled college / university students (Undergraduate & Postgraduate).',
      'Recent graduates (batch 2025/2026) are welcome to join.',
      'Teams must have a minimum of 2 and maximum of 4 members.',
      'Physical offline attendance throughout the 24 hours is required.',
    ],
    teamConfig: {
      minTeamSize: 2,
      maxTeamSize: 4,
      allowIndividual: false,
    },
    rules: [
      'All code and project assets must be created during the official 24-hour hackathon duration.',
      'Teams must have between 2 to 4 registered participants.',
      'Mandatory attendance at the 12-hour intermediate evaluation milestone (Day 1, 11:30 PM).',
      'Final project code freeze and submission at the 24-hour mark (Day 2, 11:30 AM).',
      'Registration fee of ₹150 per participant must be confirmed prior to check-in.',
      'Every team member must abide by the Teklozy Community Code of Conduct.',
    ],
    faqs: [
      {
        question: 'Who can participate in Teklozy Hackathon 2026?',
        answer: 'Any student enrolled in an accredited institution or university can participate. Beginners and experienced builders alike are encouraged to participate in teams of 2 to 4 members.',
      },
      {
        question: 'What is the registration fee?',
        answer: 'The registration fee is ₹150 per participant (2 members = ₹300, 3 members = ₹450, 4 members = ₹600). Every participant receives merchandise and a verified certificate. The fee is inclusive of all applicable taxes, paid once by the team leader for the whole team, and non-refundable.',
      },
      {
        question: 'Is the hackathon offline or hybrid?',
        answer: 'Teklozy Hackathon 2026 is strictly an offline in-person 24-hour hackathon. Physical attendance is required.',
      },
      {
        question: 'When will problem statements be finalized?',
        answer: 'The 6 core challenges (AquaShare, ExportSure, ClaimCare AI, OTSync, NetPay, PayShield) across Agriculture, Medical, and Finance are published on this page.',
      },
      {
        question: 'Can team members be from different colleges?',
        answer: 'Yes, cross-college and inter-disciplinary teams of 2 to 4 members are fully permitted and supported.',
      },
    ],
    placeholders: {
      venue: 'To be announced (Offline Venue — View Map for Location Details)',
      prizes: 'To be announced (₹1,00,000 Total Prize Pool: ₹50k, ₹30k, ₹20k)',
      sponsors: 'To be announced (Industry partner invitations underway)',
      finalProblems: 'To be announced (AquaShare, ExportSure, ClaimCare AI, OTSync, NetPay, PayShield)',
    },
    provisionalSchedule: [
      {
        day: 'Day 1 — Saturday',
        date: '19 December 2026',
        isProvisional: false,
        items: [
          { time: '09:00–10:00 AM', title: 'Registration and Breakfast', description: 'Badge pickup, hardware setup, and participant breakfast.' },
          { time: '10:00–10:30 AM', title: 'Welcome and Opening Ceremony', description: 'Welcome address by the Teklozy leadership team and partner briefings.' },
          { time: '10:30–11:00 AM', title: 'Challenges, Rules & Safety Briefing', description: 'Deep-dive into the 6 problem statements and evaluation criteria.' },
          { time: '11:00–11:30 AM', title: 'Questions & Final Preparations', description: 'Q&A session with mentors and initial workspace seating.' },
          { time: '11:30 AM', title: '24-Hour Hackathon Officially Begins', description: 'The clock starts! Architecture design and sprint kick-off.' },
          { time: '11:30 AM–12:30 PM', title: 'Planning and Development', description: 'Initial wireframing, GitHub repository setup, and task allocation.' },
          { time: '12:45–02:15 PM', title: 'Lunch Break & Informal Networking', description: 'Hot lunch served at the cafeteria.' },
          { time: '02:15–02:45 PM', title: 'Development & Mentoring Round 1', description: 'Architecture check-in with assigned domain mentors.' },
          { time: '04:30–05:00 PM', title: 'Refreshments & Optional Puzzles', description: 'Tea, coffee, and developer mini-challenges.' },
          { time: '05:00–06:30 PM', title: 'Development & Progress Checks', description: 'Frontend client construction and database integration.' },
          { time: '08:00–09:30 PM', title: 'Dinner Break', description: 'Dinner served to all participating teams.' },
          { time: '10:00–11:00 PM', title: 'Fun Hour', description: 'Music quiz, team quiz, dumb charades, and meme captions.' },
          { time: '11:00 PM onwards', title: '12-Hour Evaluation Checkpoint', description: 'Mandatory intermediate progress review. Teams continue developing into the night!' },
        ],
      },
      {
        day: 'Day 2 — Sunday',
        date: '20 December 2026',
        isProvisional: false,
        items: [
          { time: '12:00–12:30 AM', title: 'Midnight Snacks & Energy Refuel', description: 'Coffee, energy drinks, and midnight snacks.' },
          { time: '12:30–04:00 AM', title: 'Overnight Development & Testing', description: 'Core algorithm completion and API integration.' },
          { time: '04:15–06:00 AM', title: 'Sprint Integration & Bug Squashing', description: 'End-to-end integration and smoke tests.' },
          { time: '06:00–07:20 AM', title: 'Breakfast', description: 'Morning breakfast served to builders.' },
          { time: '07:20–08:30 AM', title: 'Final Mentoring & Demo Preparation', description: 'Dry runs with mentors and pitch slide finalization.' },
          { time: '08:30–10:30 AM', title: 'Parallel Preliminary Judging', description: 'Jury panels evaluate all teams at their designated booths.' },
          { time: '10:30–11:00 AM', title: 'Finalist Announcement (Top 4)', description: 'Selection of 4 teams advancing to the grand stage.' },
          { time: '11:00–11:30 AM', title: 'Final Code Submissions', description: 'Hard cutoff for GitHub repositories.' },
          { time: '11:30 AM', title: '24-Hour Hackathon Ends', description: 'Official end of the 24-hour sprint duration.' },
          { time: '11:40 AM–12:10 PM', title: 'Top 4 Finalist Presentations', description: 'Live pitch presentations on stage before the executive jury.' },
          { time: '12:10–12:40 PM', title: 'Jury Deliberation, Awards & Closing', description: 'Presentation of ₹1,00,000 in awards and certificates.' },
          { time: '12:40–01:40 PM', title: 'Lunch & Departure', description: 'Celebratory lunch and equipment handover.' },
        ],
      },
    ],
    announcements: [
      {
        id: 'ann-1',
        date: '15 November 2026',
        title: 'Registrations officially opened for Teklozy Hackathon 2026',
        content: 'Applications are now open for all student cohorts. Form your teams or sign up individually before the 12 December deadline.',
        isImportant: true,
      },
      {
        id: 'ann-2',
        date: '17 November 2026',
        title: 'Mentor & Volunteer onboarding in progress',
        content: 'Technical mentors specializing in AI, Cloud, and Product Design are currently being matched with participating teams.',
        isImportant: false,
      },
    ],
  },
  {
    id: 'fullstack-production-bootcamp-2026',
    slug: 'fullstack-production-bootcamp',
    title: 'Full-Stack Architecture & Cloud Bootcamp',
    tagline: 'Design resilient micro-services, Postgres schemas, and modern React clients.',
    category: 'Bootcamp',
    dates: '05 December 2026 – 07 December 2026',
    startDate: '2026-12-05T10:00:00+05:30',
    endDate: '2026-12-07T17:00:00+05:30',
    duration: '3 Days intensive',
    mode: 'Online',
    location: 'Teklozy Live Classroom & Discord',
    bannerUrl: bootcampImg,
    imageUrl: bootcampImg,
    rating: 4.8,
    difficulty: 'Hard Level',
    registrationStatus: 'Open',
    registrationDeadline: '02 December 2026',
    capacity: 100,
    currentRegistrations: 78,
    isFeatured: false,
    isPublished: true,
    about: 'An intensive, hands-on masterclass where students transition from toy applications to production-grade architecture with real-world authentication, indexing, caching, and CI/CD pipelines.',
    themes: [
      { title: 'Schema Design & Data Modeling', description: 'Normal forms, UUID vs Bigint, migrations, and index strategies.' },
      { title: 'Secure Authentication & RBAC', description: 'JWTs, session tokens, refresh flows, and Row Level Security.' },
    ],
    eligibility: ['Basic familiarity with JavaScript/TypeScript and database concepts.'],
    teamConfig: { minTeamSize: 1, maxTeamSize: 1, allowIndividual: true },
    rules: ['Active participation in hands-on labs required for certification.'],
    faqs: [{ question: 'Are recordings provided?', answer: 'Yes, all enrolled students receive lifetime access to session recordings.' }],
    placeholders: { venue: 'Online Stream', prizes: 'Not Applicable', sponsors: 'Teklozy Education Lab', finalProblems: 'Capstone architecture project' },
    provisionalSchedule: [],
    announcements: [],
  },
  {
    id: 'open-source-career-roundtable',
    slug: 'open-source-career-roundtable',
    title: 'Open Source Engineering & Career Roundtable',
    tagline: 'How contributing to open source accelerates your first high-growth developer role.',
    category: 'Webinar',
    dates: '28 November 2026',
    startDate: '2026-11-28T18:00:00+05:30',
    endDate: '2026-11-28T20:00:00+05:30',
    duration: '2 Hours',
    mode: 'Online',
    location: 'YouTube Live & Interactive Q&A',
    bannerUrl: webinarImg,
    imageUrl: webinarImg,
    rating: 4.9,
    difficulty: 'Easy Level',
    registrationStatus: 'Open',
    registrationDeadline: '28 November 2026, 05:00 PM',
    capacity: 500,
    currentRegistrations: 210,
    isFeatured: false,
    isPublished: true,
    about: 'Join industry contributors as they break down how to find good first issues, communicate effectively with maintainers, and translate merged pull requests into tangible job offers.',
    themes: [{ title: 'GitHub Workflows', description: 'Forking, branch management, clean commit hygiene, and RFCs.' }],
    eligibility: ['Open to all students and self-taught developers.'],
    teamConfig: { minTeamSize: 1, maxTeamSize: 1, allowIndividual: true },
    rules: ['Polite and constructive dialogue in chat.'],
    faqs: [],
    placeholders: { venue: 'Online Webinar', prizes: 'None', sponsors: 'Teklozy Community', finalProblems: 'None' },
    provisionalSchedule: [],
    announcements: [],
  },
];

// Helper to load events from cache or initial
export function loadEvents(): TeklozyEvent[] {
  if (typeof window === 'undefined') return INITIAL_EVENTS;
  try {
    const raw = window.localStorage.getItem(EVENTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((e) => (e.mode === 'Ofline' ? { ...e, mode: 'Hybrid' } : e));
      }
    }
  } catch {
    // ignore
  }
  return INITIAL_EVENTS;
}

export function saveEvents(events: TeklozyEvent[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(EVENTS_STORAGE_KEY, JSON.stringify(events));
  } catch {
    // ignore
  }
}

// Event registrations contain personal data (phone, college, teammates'
// details). They are kept only in memory for the current page session and are
// never written to browser storage. Older builds persisted them under
// REGISTRATIONS_STORAGE_KEY; that copy is removed on first use.
let sessionRegistrations: EventRegistration[] = [];
let legacyPurged = false;

function purgeLegacyRegistrationStorage(): void {
  if (legacyPurged || typeof window === 'undefined') return;
  legacyPurged = true;
  try {
    window.localStorage.removeItem(REGISTRATIONS_STORAGE_KEY);
  } catch {
    // storage unavailable: nothing to purge
  }
}

export function loadRegistrations(): EventRegistration[] {
  purgeLegacyRegistrationStorage();
  return [...sessionRegistrations];
}

export function saveRegistrations(registrations: EventRegistration[]): void {
  purgeLegacyRegistrationStorage();
  sessionRegistrations = [...registrations];
}

async function describeRestError(response: Response, fallback: string): Promise<Error> {
  let detail = '';
  try {
    const body = await response.json();
    detail = body?.message || body?.hint || '';
  } catch {
    // non-JSON error body
  }
  if (response.status === 409 || /duplicate key/i.test(detail)) {
    return new Error('A registration with this e-mail already exists for this event.');
  }
  if (response.status === 401 || response.status === 403) {
    return new Error('You are not allowed to do that. Please sign in again.');
  }
  return new Error(detail ? `${fallback} (${detail})` : fallback);
}

// Generate unique ID
export function generateRegistrationId(): string {
  const rand = Math.floor(10000 + Math.random() * 90000);
  return `TK-EVT-2026-${rand}`;
}

export async function getEvents(): Promise<TeklozyEvent[]> {
  const local = loadEvents();
  if (isSupabaseConfigured) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 1500);
      const response = await fetch(`${SUPABASE_URL}/rest/v1/events?select=*&order=start_date.asc`, {
        headers: { apikey: SUPABASE_ANON_KEY },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (response.ok) {
        const rows = await response.json();
        if (Array.isArray(rows) && rows.length > 0) {
          // Map DB rows to TeklozyEvent
          const mapped = rows.map((r: any) => ({
            id: r.id,
            slug: r.slug,
            title: r.title,
            tagline: r.tagline || '',
            category: r.category,
            dates: r.dates || '',
            startDate: r.start_date,
            endDate: r.end_date,
            duration: r.duration || '',
            mode: r.mode || 'Online',
            location: r.location || '',
            registrationStatus: r.registration_status || 'Open',
            registrationDeadline: r.registration_deadline || '',
            capacity: r.capacity,
            currentRegistrations: r.current_registrations || 0,
            isFeatured: Boolean(r.is_featured),
            isPublished: Boolean(r.is_published),
            about: r.about || '',
            themes: r.themes || [],
            eligibility: r.eligibility || [],
            teamConfig: r.team_config || { minTeamSize: 1, maxTeamSize: 4, allowIndividual: true },
            rules: r.rules || [],
            faqs: r.faqs || [],
            placeholders: r.placeholders || { venue: 'To be announced', prizes: 'To be announced', sponsors: 'To be announced', finalProblems: 'To be announced' },
            provisionalSchedule: r.provisional_schedule || [],
            announcements: r.announcements || [],
          }));
          saveEvents(mapped);
          return mapped;
        }
      }
    } catch {
      // fallback to local
    }
  }
  return local;
}

export async function getEventBySlug(slug: string): Promise<TeklozyEvent | null> {
  const events = await getEvents();
  return events.find((e) => e.slug === slug || e.id === slug) || null;
}

export async function registerForEvent(input: Omit<EventRegistration, 'id' | 'createdAt' | 'updatedAt' | 'status'>): Promise<EventRegistration> {
  const existing = loadRegistrations();

  // Duplicate registration check: same email for same event
  const isDuplicate = existing.some(
    (r) => r.eventId === input.eventId && r.email.trim().toLowerCase() === input.email.trim().toLowerCase()
  );
  if (isDuplicate) {
    throw new Error(`A registration with email ${input.email} already exists for this event.`);
  }

  const id = generateRegistrationId();
  const now = new Date().toISOString();
  const registration: EventRegistration = {
    ...input,
    id,
    status: 'Submitted',
    createdAt: now,
    updatedAt: now,
  };

  // If Supabase is configured the server is the source of truth: the
  // registration only counts once the database accepted it.
  if (isSupabaseConfigured) {
    const session = await getValidSession();
    const token = session?.access_token || SUPABASE_ANON_KEY;
    const response = await fetch(`${SUPABASE_URL}/rest/v1/event_registrations`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({
        id,
        event_id: input.eventId,
        event_title: input.eventTitle,
        full_name: input.fullName,
        email: input.email.toLowerCase(),
        phone: input.phone,
        college: input.college,
        degree: input.degree,
        branch: input.branch,
        current_year: input.currentYear,
        location: input.location,
        participation_type: input.participationType,
        team_name: input.teamName || null,
        team_size: input.teamSize || 1,
        team_members: input.teamMembers || [],
        preferred_domain: input.preferredDomain,
        technical_skills: input.technicalSkills,
        experience_level: input.experienceLevel,
        github_url: input.githubUrl || null,
        linkedin_url: input.linkedinUrl || null,
        portfolio_url: input.portfolioUrl || null,
        project_highlight: input.projectHighlight || null,
        motivation: input.motivation,
        status: 'Submitted',
      }),
    });
    if (!response.ok) throw await describeRestError(response, 'We could not save your registration. Please try again.');
  }

  saveRegistrations([registration, ...existing]);

  // Sync count on local event
  const events = loadEvents();
  const eventIdx = events.findIndex((e) => e.id === input.eventId);
  if (eventIdx !== -1) {
    events[eventIdx].currentRegistrations = (events[eventIdx].currentRegistrations || 0) + 1;
    saveEvents(events);
  }

  return registration;
}

export async function getStudentEventRegistrations(email?: string): Promise<EventRegistration[]> {
  const registrations = loadRegistrations();
  if (!email) return registrations;
  return registrations.filter((r) => r.email.toLowerCase() === email.toLowerCase());
}

export async function getAllEventRegistrations(): Promise<EventRegistration[]> {
  const local = loadRegistrations();
  if (isSupabaseConfigured) {
    try {
      const session = await getValidSession();
      if (session) {
        const response = await fetch(`${SUPABASE_URL}/rest/v1/event_registrations?select=*&order=created_at.desc`, {
          headers: {
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${session.access_token}`,
          },
        });
        if (response.ok) {
          const rows = await response.json();
          if (Array.isArray(rows)) {
            const mapped = rows.map((r: any) => ({
              id: r.id,
              eventId: r.event_id,
              eventTitle: r.event_title,
              fullName: r.full_name,
              email: r.email,
              phone: r.phone,
              college: r.college,
              degree: r.degree,
              branch: r.branch,
              currentYear: r.current_year,
              location: r.location,
              participationType: r.participation_type,
              teamName: r.team_name,
              teamSize: r.team_size,
              teamMembers: r.team_members || [],
              preferredDomain: r.preferred_domain,
              technicalSkills: r.technical_skills || [],
              experienceLevel: r.experience_level,
              githubUrl: r.github_url,
              linkedinUrl: r.linkedin_url,
              portfolioUrl: r.portfolio_url,
              projectHighlight: r.project_highlight,
              motivation: r.motivation,
              status: r.status,
              createdAt: r.created_at,
              updatedAt: r.updated_at,
              reviewerNotes: r.reviewer_notes,
            }));
            saveRegistrations(mapped);
            return mapped;
          }
        }
      }
    } catch {
      // fallback
    }
  }
  return local;
}

export async function updateEventRegistrationStatus(
  registrationId: string,
  newStatus: ParticipantRegistrationStatus,
  reviewerNotes?: string
): Promise<EventRegistration> {
  const registrations = loadRegistrations();
  const index = registrations.findIndex((r) => r.id === registrationId);
  if (index === -1) {
    throw new Error('Registration record not found.');
  }

  const updated: EventRegistration = {
    ...registrations[index],
    status: newStatus,
    reviewerNotes: reviewerNotes ?? registrations[index].reviewerNotes,
    updatedAt: new Date().toISOString(),
  };

  if (isSupabaseConfigured) {
    const session = await getValidSession();
    if (!session) throw new Error('Your session has expired. Please sign in again.');
    const response = await fetch(`${SUPABASE_URL}/rest/v1/event_registrations?id=eq.${encodeURIComponent(registrationId)}`, {
      method: 'PATCH',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({
        status: newStatus,
        reviewer_notes: updated.reviewerNotes,
        updated_at: updated.updatedAt,
      }),
    });
    if (!response.ok) throw await describeRestError(response, 'The status could not be updated.');
  }

  registrations[index] = updated;
  saveRegistrations(registrations);

  return updated;
}

export async function saveEvent(event: TeklozyEvent): Promise<TeklozyEvent> {
  const events = loadEvents();
  const index = events.findIndex((e) => e.id === event.id);
  if (index !== -1) {
    events[index] = event;
  } else {
    events.unshift(event);
  }
  saveEvents(events);
  return event;
}

export async function addEventAnnouncement(
  eventId: string,
  title: string,
  content: string,
  isImportant = false
): Promise<void> {
  const events = loadEvents();
  const event = events.find((e) => e.id === eventId);
  if (event) {
    const ann = {
      id: `ann-${Date.now()}`,
      date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
      title,
      content,
      isImportant,
    };
    event.announcements = [ann, ...(event.announcements || [])];
    saveEvents(events);
  }
}

export function exportRegistrationsToCsv(registrations: EventRegistration[]): string {
  const headers = [
    'Registration ID',
    'Event Title',
    'Participant Name',
    'Email',
    'Phone',
    'College',
    'Degree',
    'Branch',
    'Academic Year',
    'Type',
    'Team Name',
    'Team Size',
    'Preferred Domain',
    'Skills',
    'Status',
    'Registered At',
  ];

  const escapeCell = (val: any) => `"${String(val ?? '').replace(/"/g, '""')}"`;

  const rows = registrations.map((r) => [
    escapeCell(r.id),
    escapeCell(r.eventTitle),
    escapeCell(r.fullName),
    escapeCell(r.email),
    escapeCell(r.phone),
    escapeCell(r.college),
    escapeCell(r.degree),
    escapeCell(r.branch),
    escapeCell(r.currentYear),
    escapeCell(r.participationType),
    escapeCell(r.teamName || 'N/A'),
    escapeCell(r.teamSize || 1),
    escapeCell(r.preferredDomain),
    escapeCell((r.technicalSkills || []).join('; ')),
    escapeCell(r.status),
    escapeCell(r.createdAt),
  ]);

  return [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
}
