-- ============================================================================
-- Migration 202611300001: release scope gate (communication deferred)
--
-- This release ships: public site + hackathon, student sign-up/login, club
-- discovery/application/review/membership (max two places), privacy/legal
-- controls and the (disabled) Cashfree integration.
--
-- Deferred and switched OFF here, without deleting any schema or data:
--   community chat, direct messages, presence/typing, channels, message
--   attachments, the members-only announcement feed, community metrics.
--
-- How:
--   1. platform_settings 'communication' = {"enabled": false} (documentation
--      of intent; checked by public.communication_enabled()).
--   2. Browser-callable communication RPCs lose EXECUTE for anon/authenticated.
--      Club, membership, privacy, grievance and payment RPCs are untouched.
--   3. Direct SELECT grants on communication tables are revoked.
--   4. public.emit_realtime() becomes a no-op while disabled, so membership and
--      application changes do not generate Realtime broadcasts.
--   5. The Realtime receive policy and the community-attachments storage
--      policies are dropped (re-created by the enable script).
--
-- The schema stays because the privacy migrations (export, erasure, retention)
-- reference these tables. Re-enable with
--   backend/supabase/rollback/202611300001_enable_communication.sql
-- after the communication release is approved.
-- ============================================================================

insert into public.platform_settings (key, value, note)
values ('communication', '{"enabled": false}'::jsonb,
        'Release scope 2026-12: chat, DMs, presence, channels, attachments and announcement feed deferred.')
on conflict (key) do update set value = '{"enabled": false}'::jsonb, note = excluded.note;

create or replace function public.communication_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select (value ->> 'enabled')::boolean from public.platform_settings where key = 'communication'), false);
$$;
revoke all on function public.communication_enabled() from public, anon, authenticated;
grant execute on function public.communication_enabled() to service_role;

-- 4. No Realtime traffic while communication is off.
create or replace function public.emit_realtime(p_topic text, p_event text, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.communication_enabled() then
    return;
  end if;
  perform realtime.send(p_payload, p_event, p_topic, true);
exception when others then
  raise warning 'realtime emit failed for event %: %', p_event, sqlstate;
end;
$$;
revoke execute on function public.emit_realtime(text, text, jsonb) from public, anon, authenticated;

-- 5. Nobody can receive broadcasts or touch community attachments.
drop policy if exists "teklozy community receive" on realtime.messages;
drop policy if exists "community attachments read" on storage.objects;
drop policy if exists "community attachments upload" on storage.objects;

-- 3. Direct table reads.
revoke select on public.channel_members, public.channel_read_states, public.member_sanctions,
  public.message_mentions, public.message_reactions, public.moderation_actions, public.user_blocks
  from anon, authenticated;

-- 2. Communication RPCs (54 functions; generated from the effective grants).
revoke execute on function public.ban_member(text,uuid,text) from public, anon, authenticated;
revoke execute on function public.can_download_attachment_object(text) from public, anon, authenticated;
revoke execute on function public.can_manage_channels(text) from public, anon, authenticated;
revoke execute on function public.can_upload_attachment_object(text) from public, anon, authenticated;
revoke execute on function public.check_username_available(text) from public, anon, authenticated;
revoke execute on function public.claim_username(text,text,text) from public, anon, authenticated;
revoke execute on function public.community_health_summary(integer) from public, anon, authenticated;
revoke execute on function public.create_attachment_upload(text,text,integer,uuid,uuid) from public, anon, authenticated;
revoke execute on function public.create_channel(text,text,text,text,boolean,text) from public, anon, authenticated;
revoke execute on function public.delete_club_announcement(uuid) from public, anon, authenticated;
revoke execute on function public.delete_message(uuid,text) from public, anon, authenticated;
revoke execute on function public.edit_message(uuid,text) from public, anon, authenticated;
revoke execute on function public.find_user_by_username(text) from public, anon, authenticated;
revoke execute on function public.get_announcement_topic(text) from public, anon, authenticated;
revoke execute on function public.get_attachment_download(uuid) from public, anon, authenticated;
revoke execute on function public.get_badges() from public, anon, authenticated;
revoke execute on function public.get_messages(uuid,uuid,timestamp with time zone,uuid,timestamp with time zone,uuid,integer) from public, anon, authenticated;
revoke execute on function public.get_messages_by_ids(uuid[]) from public, anon, authenticated;
revoke execute on function public.get_my_community_state() from public, anon, authenticated;
revoke execute on function public.get_public_profiles(uuid[]) from public, anon, authenticated;
revoke execute on function public.get_realtime_topic(uuid,uuid) from public, anon, authenticated;
revoke execute on function public.get_unread_summary() from public, anon, authenticated;
revoke execute on function public.is_community_eligible(uuid) from public, anon, authenticated;
revoke execute on function public.list_blocked_users() from public, anon, authenticated;
revoke execute on function public.list_channel_members(uuid,text,integer) from public, anon, authenticated;
revoke execute on function public.list_channel_presence(uuid) from public, anon, authenticated;
revoke execute on function public.list_club_announcements(text,timestamp with time zone,uuid,integer) from public, anon, authenticated;
revoke execute on function public.list_club_channels(text,boolean) from public, anon, authenticated;
revoke execute on function public.list_club_moderation(text) from public, anon, authenticated;
revoke execute on function public.list_community_clubs() from public, anon, authenticated;
revoke execute on function public.list_direct_conversations() from public, anon, authenticated;
revoke execute on function public.list_reports(text,text,integer) from public, anon, authenticated;
revoke execute on function public.mark_announcements_read(text,timestamp with time zone,uuid) from public, anon, authenticated;
revoke execute on function public.mark_read(uuid) from public, anon, authenticated;
revoke execute on function public.open_direct_conversation(uuid) from public, anon, authenticated;
revoke execute on function public.presence_heartbeat(uuid) from public, anon, authenticated;
revoke execute on function public.publish_club_announcement(text,text,text,boolean,text,uuid) from public, anon, authenticated;
revoke execute on function public.realtime_can_receive(text) from public, anon, authenticated;
revoke execute on function public.report_client_metrics(jsonb) from public, anon, authenticated;
revoke execute on function public.report_message(uuid,text,text) from public, anon, authenticated;
revoke execute on function public.report_user(uuid,text,text,text) from public, anon, authenticated;
revoke execute on function public.resolve_report(uuid,text,text) from public, anon, authenticated;
revoke execute on function public.respond_direct_request(uuid,boolean) from public, anon, authenticated;
revoke execute on function public.revoke_sanction(uuid,text) from public, anon, authenticated;
revoke execute on function public.search_messages(text,text,integer) from public, anon, authenticated;
revoke execute on function public.send_message(uuid,text,uuid,uuid,uuid,uuid[]) from public, anon, authenticated;
revoke execute on function public.set_member_role(text,uuid,text) from public, anon, authenticated;
revoke execute on function public.set_private_channel_member(uuid,uuid,boolean) from public, anon, authenticated;
revoke execute on function public.set_reaction(uuid,text,boolean) from public, anon, authenticated;
revoke execute on function public.set_user_block(uuid,boolean) from public, anon, authenticated;
revoke execute on function public.signal_typing(uuid,uuid) from public, anon, authenticated;
revoke execute on function public.timeout_member(text,uuid,integer,text) from public, anon, authenticated;
revoke execute on function public.update_channel(uuid,text,text,integer,boolean,boolean,text) from public, anon, authenticated;
revoke execute on function public.update_community_profile(text,text) from public, anon, authenticated;