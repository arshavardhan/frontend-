-- Re-enables deferred communication features switched off by
-- 202611300001_release_scope_communication_gate.sql.
-- Run ONLY after the communication release is approved (policies, moderation
-- staffing, Realtime cost budget, attachment scanning). Also set
-- VITE_FEATURE_COMMUNICATION=true in the frontend build and deploy the
-- finalize-attachment function.

begin;

update public.platform_settings set value = '{"enabled": true}'::jsonb, note = 'Communication enabled'
 where key = 'communication';

grant select on public.channel_members, public.channel_read_states, public.member_sanctions,
  public.message_mentions, public.message_reactions, public.moderation_actions, public.user_blocks
  to authenticated;

create policy "teklozy community receive" on realtime.messages for select to authenticated
  using (realtime.messages.extension = 'broadcast' and public.realtime_can_receive(realtime.topic()));
create policy "community attachments read" on storage.objects for select to authenticated
  using (bucket_id = 'community-attachments' and public.can_download_attachment_object(name));
create policy "community attachments upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'community-attachments' and public.can_upload_attachment_object(name));

grant execute on function public.ban_member(text,uuid,text) to authenticated;
grant execute on function public.can_download_attachment_object(text) to authenticated;
grant execute on function public.can_manage_channels(text) to authenticated;
grant execute on function public.can_upload_attachment_object(text) to authenticated;
grant execute on function public.check_username_available(text) to authenticated;
grant execute on function public.claim_username(text,text,text) to authenticated;
grant execute on function public.community_health_summary(integer) to authenticated;
grant execute on function public.create_attachment_upload(text,text,integer,uuid,uuid) to authenticated;
grant execute on function public.create_channel(text,text,text,text,boolean,text) to authenticated;
grant execute on function public.delete_club_announcement(uuid) to authenticated;
grant execute on function public.delete_message(uuid,text) to authenticated;
grant execute on function public.edit_message(uuid,text) to authenticated;
grant execute on function public.find_user_by_username(text) to authenticated;
grant execute on function public.get_announcement_topic(text) to authenticated;
grant execute on function public.get_attachment_download(uuid) to authenticated;
grant execute on function public.get_badges() to authenticated;
grant execute on function public.get_messages(uuid,uuid,timestamp with time zone,uuid,timestamp with time zone,uuid,integer) to authenticated;
grant execute on function public.get_messages_by_ids(uuid[]) to authenticated;
grant execute on function public.get_my_community_state() to authenticated;
grant execute on function public.get_public_profiles(uuid[]) to authenticated;
grant execute on function public.get_realtime_topic(uuid,uuid) to authenticated;
grant execute on function public.get_unread_summary() to authenticated;
grant execute on function public.is_community_eligible(uuid) to authenticated;
grant execute on function public.list_blocked_users() to authenticated;
grant execute on function public.list_channel_members(uuid,text,integer) to authenticated;
grant execute on function public.list_channel_presence(uuid) to authenticated;
grant execute on function public.list_club_announcements(text,timestamp with time zone,uuid,integer) to authenticated;
grant execute on function public.list_club_channels(text,boolean) to authenticated;
grant execute on function public.list_club_moderation(text) to authenticated;
grant execute on function public.list_community_clubs() to authenticated;
grant execute on function public.list_direct_conversations() to authenticated;
grant execute on function public.list_reports(text,text,integer) to authenticated;
grant execute on function public.mark_announcements_read(text,timestamp with time zone,uuid) to authenticated;
grant execute on function public.mark_read(uuid) to authenticated;
grant execute on function public.open_direct_conversation(uuid) to authenticated;
grant execute on function public.presence_heartbeat(uuid) to authenticated;
grant execute on function public.publish_club_announcement(text,text,text,boolean,text,uuid) to authenticated;
grant execute on function public.realtime_can_receive(text) to authenticated;
grant execute on function public.report_client_metrics(jsonb) to authenticated;
grant execute on function public.report_message(uuid,text,text) to authenticated;
grant execute on function public.report_user(uuid,text,text,text) to authenticated;
grant execute on function public.resolve_report(uuid,text,text) to authenticated;
grant execute on function public.respond_direct_request(uuid,boolean) to authenticated;
grant execute on function public.revoke_sanction(uuid,text) to authenticated;
grant execute on function public.search_messages(text,text,integer) to authenticated;
grant execute on function public.send_message(uuid,text,uuid,uuid,uuid,uuid[]) to authenticated;
grant execute on function public.set_member_role(text,uuid,text) to authenticated;
grant execute on function public.set_private_channel_member(uuid,uuid,boolean) to authenticated;
grant execute on function public.set_reaction(uuid,text,boolean) to authenticated;
grant execute on function public.set_user_block(uuid,boolean) to authenticated;
grant execute on function public.signal_typing(uuid,uuid) to authenticated;
grant execute on function public.timeout_member(text,uuid,integer,text) to authenticated;
grant execute on function public.update_channel(uuid,text,text,integer,boolean,boolean,text) to authenticated;
grant execute on function public.update_community_profile(text,text) to authenticated;
commit;
