-- ============================================================================
-- Migration 202611280007: operational metrics, retention and maintenance
-- ============================================================================

insert into public.rate_limit_policies (action, max_count, window_seconds) values
  ('client_metrics', 6, 60)
on conflict (action) do nothing;

-- Aggregated client-side observations (no tokens, no message bodies, no URLs).
create table if not exists public.community_client_metrics (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete set null,
  recorded_at timestamptz not null default now(),
  window_seconds integer not null check (window_seconds between 1 and 3600),
  send_count integer not null default 0 check (send_count >= 0),
  send_failures integer not null default 0 check (send_failures >= 0),
  persist_ms_p50 integer check (persist_ms_p50 between 0 and 600000),
  persist_ms_p95 integer check (persist_ms_p95 between 0 and 600000),
  delivery_lag_ms_p50 integer check (delivery_lag_ms_p50 between 0 and 600000),
  delivery_lag_ms_p95 integer check (delivery_lag_ms_p95 between 0 and 600000),
  realtime_disconnects integer not null default 0 check (realtime_disconnects >= 0),
  realtime_join_failures integer not null default 0 check (realtime_join_failures >= 0),
  authorization_failures integer not null default 0 check (authorization_failures >= 0),
  rate_limited integer not null default 0 check (rate_limited >= 0),
  recovered_messages integer not null default 0 check (recovered_messages >= 0)
);
create index if not exists community_client_metrics_time_idx on public.community_client_metrics (recorded_at desc);
alter table public.community_client_metrics enable row level security;
revoke all on public.community_client_metrics from anon, authenticated;

create or replace function public.report_client_metrics(p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then return; end if;
  if not public.try_rate_limit('client_metrics') then return; end if;
  insert into public.community_client_metrics (
    user_id, window_seconds, send_count, send_failures, persist_ms_p50, persist_ms_p95, delivery_lag_ms_p50,
    delivery_lag_ms_p95, realtime_disconnects, realtime_join_failures, authorization_failures, rate_limited, recovered_messages
  ) values (
    auth.uid(),
    least(greatest(coalesce((p ->> 'window_seconds')::int, 60), 1), 3600),
    least(greatest(coalesce((p ->> 'send_count')::int, 0), 0), 100000),
    least(greatest(coalesce((p ->> 'send_failures')::int, 0), 0), 100000),
    least(greatest((p ->> 'persist_ms_p50')::int, 0), 600000),
    least(greatest((p ->> 'persist_ms_p95')::int, 0), 600000),
    least(greatest((p ->> 'delivery_lag_ms_p50')::int, 0), 600000),
    least(greatest((p ->> 'delivery_lag_ms_p95')::int, 0), 600000),
    least(greatest(coalesce((p ->> 'realtime_disconnects')::int, 0), 0), 100000),
    least(greatest(coalesce((p ->> 'realtime_join_failures')::int, 0), 0), 100000),
    least(greatest(coalesce((p ->> 'authorization_failures')::int, 0), 0), 100000),
    least(greatest(coalesce((p ->> 'rate_limited')::int, 0), 0), 100000),
    least(greatest(coalesce((p ->> 'recovered_messages')::int, 0), 0), 100000)
  );
exception when invalid_text_representation or numeric_value_out_of_range then
  return;  -- malformed metrics are dropped, never surfaced to users
end;
$$;
revoke execute on function public.report_client_metrics(jsonb) from public, anon;
grant execute on function public.report_client_metrics(jsonb) to authenticated;

-- Staff dashboard view of the last 24h (percentiles of per-client percentiles
-- are approximations; see docs/community/OPERATIONS.md).
create or replace function public.community_health_summary(p_hours integer default 24)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_platform_permission('moderate_community') then perform public.raise_denial('forbidden'); end if;
  return (
    select jsonb_build_object(
      'reports', count(*),
      'sends', coalesce(sum(send_count), 0),
      'send_failures', coalesce(sum(send_failures), 0),
      'persist_ms_p50', percentile_cont(0.5) within group (order by persist_ms_p50),
      'persist_ms_p95', percentile_cont(0.95) within group (order by persist_ms_p95),
      'delivery_lag_ms_p50', percentile_cont(0.5) within group (order by delivery_lag_ms_p50),
      'delivery_lag_ms_p95', percentile_cont(0.95) within group (order by delivery_lag_ms_p95),
      'realtime_disconnects', coalesce(sum(realtime_disconnects), 0),
      'realtime_join_failures', coalesce(sum(realtime_join_failures), 0),
      'authorization_failures', coalesce(sum(authorization_failures), 0),
      'rate_limited', coalesce(sum(rate_limited), 0),
      'messages_last_period', (select count(*) from public.messages where created_at > now() - make_interval(hours => p_hours))
    )
    from public.community_client_metrics
    where recorded_at > now() - make_interval(hours => least(greatest(p_hours, 1), 168))
  );
end;
$$;
revoke execute on function public.community_health_summary(integer) from public, anon;
grant execute on function public.community_health_summary(integer) to authenticated;

-- Retention / housekeeping. Message history itself is retained indefinitely
-- (tombstones included) unless a retention policy is adopted; see docs.
create or replace function public.community_maintenance()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_counters integer;
  v_presence integer;
  v_metrics integer;
begin
  delete from public.rate_limit_counters where window_start < now() - interval '1 day';
  get diagnostics v_counters = row_count;
  delete from public.channel_presence where last_seen_at < now() - interval '10 minutes';
  get diagnostics v_presence = row_count;
  delete from public.community_client_metrics where recorded_at < now() - interval '30 days';
  get diagnostics v_metrics = row_count;
  return jsonb_build_object('rate_limit_counters', v_counters, 'presence', v_presence, 'client_metrics', v_metrics);
end;
$$;
revoke execute on function public.community_maintenance() from public, anon, authenticated;
grant execute on function public.community_maintenance() to service_role;

-- Schedule with pg_cron when the extension is enabled (Dashboard → Database →
-- Extensions). Without it, call community_maintenance() from a scheduled job.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('teklozy-community-maintenance', '*/15 * * * *', 'select public.community_maintenance()');
  end if;
end $$;
