// Thin, typed wrappers around the community RPCs. Every call checks the server
// response and throws a classified CommunityError; nothing reports success
// unless the database confirmed it.
import { requireSupabase } from '../supabase';
import { CommunityError, toCommunityError } from './errors';
import { recordAuthorizationFailure, recordRateLimited } from './metrics';
import type {
  ChatMessage,
  CommunityChannel,
  CommunityClub,
  CommunityState,
  DirectConversation,
  MessagePage,
  ModerationOverview,
  PublicProfile,
  ReportEntry,
  Scope,
} from './types';

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  let client;
  try {
    client = requireSupabase();
  } catch (error) {
    throw new CommunityError('not_configured', (error as Error).message);
  }
  const { data, error } = await client.rpc(fn, args);
  if (error) {
    const classified = toCommunityError(error);
    if (classified.kind === 'forbidden') recordAuthorizationFailure();
    if (classified.kind === 'rate_limited') recordRateLimited();
    throw classified;
  }
  return data as T;
}

const scopeArgs = (scope: Scope) => ({
  p_channel_id: scope.channelId ?? null,
  p_conversation_id: scope.conversationId ?? null,
});

// Identity -------------------------------------------------------------------
export const getCommunityState = () => rpc<CommunityState>('get_my_community_state');
export const checkUsername = (username: string) =>
  rpc<{ available: boolean; reason: 'invalid_format' | 'reserved' | 'taken' | null; username: string }>('check_username_available', { p_username: username });
export const claimUsername = (username: string, displayName: string | null, avatarColor: string) =>
  rpc<PublicProfile>('claim_username', { p_username: username, p_display_name: displayName, p_avatar_color: avatarColor });
export const updateProfile = (displayName: string | null, avatarColor: string) =>
  rpc<PublicProfile>('update_community_profile', { p_display_name: displayName, p_avatar_color: avatarColor });
export const getPublicProfiles = (ids: string[]) => rpc<PublicProfile[]>('get_public_profiles', { p_user_ids: ids });

// Clubs, channels -------------------------------------------------------------
export const listCommunityClubs = () => rpc<CommunityClub[]>('list_community_clubs');
export const listClubChannels = (clubId: string, includeArchived = false) =>
  rpc<CommunityChannel[]>('list_club_channels', { p_club_id: clubId, p_include_archived: includeArchived });
export const getRealtimeTopic = (scope: Scope) => rpc<string>('get_realtime_topic', scopeArgs(scope));
export const getUnreadSummary = () =>
  rpc<{ channels: Array<{ channel_id: string; club_id: string; unread_count: number; mention_count: number }>; conversations: Array<{ conversation_id: string; unread_count: number }> }>('get_unread_summary');
export const listChannelMembers = (channelId: string, afterUsername: string | null = null) =>
  rpc<Array<PublicProfile & { role: string }>>('list_channel_members', { p_channel_id: channelId, p_after_username: afterUsername, p_limit: 100 });
export const listChannelPresence = (channelId: string) => rpc<string[]>('list_channel_presence', { p_channel_id: channelId });
export const presenceHeartbeat = (channelId: string) => rpc<boolean>('presence_heartbeat', { p_channel_id: channelId });

// Messages ---------------------------------------------------------------------
export const PAGE_SIZE = 50;

export const getMessagesBefore = (scope: Scope, cursor: { created_at: string; id: string } | null, limit = PAGE_SIZE) =>
  rpc<MessagePage>('get_messages', {
    ...scopeArgs(scope),
    p_before_created_at: cursor?.created_at ?? null,
    p_before_id: cursor?.id ?? null,
    p_after_created_at: null,
    p_after_id: null,
    p_limit: limit,
  });

export const getMessagesAfter = (scope: Scope, cursor: { created_at: string; id: string }, limit = 100) =>
  rpc<MessagePage>('get_messages', {
    ...scopeArgs(scope),
    p_before_created_at: null,
    p_before_id: null,
    p_after_created_at: cursor.created_at,
    p_after_id: cursor.id,
    p_limit: limit,
  });

export const getMessagesByIds = (ids: string[]) => rpc<ChatMessage[]>('get_messages_by_ids', { p_ids: ids });

export const sendMessage = (scope: Scope, clientRequestId: string, content: string, replyToId: string | null, attachmentIds: string[]) =>
  rpc<ChatMessage>('send_message', {
    p_client_request_id: clientRequestId,
    p_content: content,
    ...scopeArgs(scope),
    p_reply_to_id: replyToId,
    p_attachment_ids: attachmentIds,
  });

export const editMessage = (id: string, content: string) => rpc<ChatMessage>('edit_message', { p_message_id: id, p_content: content });
export const deleteMessage = (id: string, reason: string | null) => rpc<ChatMessage>('delete_message', { p_message_id: id, p_reason: reason });
export const setReaction = (id: string, emoji: string, active: boolean) =>
  rpc<ChatMessage>('set_reaction', { p_message_id: id, p_emoji: emoji, p_active: active });
export const markRead = (messageId: string) => rpc<unknown>('mark_read', { p_message_id: messageId });
export const signalTyping = (scope: Scope) => rpc<boolean>('signal_typing', scopeArgs(scope));
export const searchMessages = (clubId: string, query: string) =>
  rpc<ChatMessage[]>('search_messages', { p_club_id: clubId, p_query: query, p_limit: 20 });

// Moderation -------------------------------------------------------------------
export const reportMessage = (messageId: string, category: string, details: string | null) =>
  rpc<string>('report_message', { p_message_id: messageId, p_category: category, p_details: details });
export const reportUser = (userId: string, category: string, details: string | null, clubId: string | null) =>
  rpc<string>('report_user', { p_user_id: userId, p_category: category, p_details: details, p_club_id: clubId });
export const listReports = (clubId: string | null, status: string | null = 'open') =>
  rpc<ReportEntry[]>('list_reports', { p_club_id: clubId, p_status: status, p_limit: 50 });
export const resolveReport = (id: string, status: 'reviewing' | 'resolved' | 'dismissed', note: string | null) =>
  rpc<void>('resolve_report', { p_report_id: id, p_status: status, p_note: note });
export const getModerationOverview = (clubId: string) => rpc<ModerationOverview>('list_club_moderation', { p_club_id: clubId });
export const timeoutMember = (clubId: string, userId: string, minutes: number, reason: string) =>
  rpc<unknown>('timeout_member', { p_club_id: clubId, p_user_id: userId, p_minutes: minutes, p_reason: reason });
export const banMember = (clubId: string, userId: string, reason: string) =>
  rpc<unknown>('ban_member', { p_club_id: clubId, p_user_id: userId, p_reason: reason });
export const revokeSanction = (id: string, reason: string) => rpc<void>('revoke_sanction', { p_sanction_id: id, p_reason: reason });
export const setMemberRole = (clubId: string, userId: string, role: 'owner' | 'moderator' | 'member') =>
  rpc<void>('set_member_role', { p_club_id: clubId, p_user_id: userId, p_role: role });
export const createChannel = (clubId: string, slug: string, name: string, kind: 'text' | 'announcement', isPrivate: boolean, topic: string | null) =>
  rpc<CommunityChannel>('create_channel', { p_club_id: clubId, p_slug: slug, p_name: name, p_kind: kind, p_is_private: isPrivate, p_topic: topic });
export const updateChannel = (
  channelId: string,
  patch: { name?: string; topic?: string; position?: number; archived?: boolean; isPrivate?: boolean; kind?: 'text' | 'announcement' },
) =>
  rpc<CommunityChannel>('update_channel', {
    p_channel_id: channelId,
    p_name: patch.name ?? null,
    p_topic: patch.topic ?? null,
    p_position: patch.position ?? null,
    p_archived: patch.archived ?? null,
    p_is_private: patch.isPrivate ?? null,
    p_kind: patch.kind ?? null,
  });
export const setPrivateChannelMember = (channelId: string, userId: string, member: boolean) =>
  rpc<void>('set_private_channel_member', { p_channel_id: channelId, p_user_id: userId, p_member: member });

// Direct messages ----------------------------------------------------------------
export const findUserByUsername = (username: string) => rpc<PublicProfile | null>('find_user_by_username', { p_username: username });
export const openDirectConversation = (userId: string) => rpc<DirectConversation>('open_direct_conversation', { p_user_id: userId });
export const respondDirectRequest = (id: string, accept: boolean) =>
  rpc<DirectConversation>('respond_direct_request', { p_conversation_id: id, p_accept: accept });
export const listDirectConversations = () => rpc<DirectConversation[]>('list_direct_conversations');
export const setUserBlock = (userId: string, blocked: boolean) => rpc<void>('set_user_block', { p_user_id: userId, p_blocked: blocked });
export const listBlockedUsers = () => rpc<PublicProfile[]>('list_blocked_users');

// Attachments ----------------------------------------------------------------------
export const ATTACHMENT_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'];
export const ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;

export async function uploadAttachment(scope: Scope, file: File): Promise<{ id: string; file_name: string }> {
  if (!ATTACHMENT_TYPES.includes(file.type)) {
    throw new CommunityError('validation', 'Only PNG, JPEG, WebP, GIF images and PDF files are supported.');
  }
  if (file.size > ATTACHMENT_MAX_BYTES) throw new CommunityError('validation', 'Files must be 5 MB or smaller.');
  const slot = await rpc<{ id: string; bucket: string; path: string }>('create_attachment_upload', {
    p_file_name: file.name,
    p_mime: file.type,
    p_size: file.size,
    ...scopeArgs(scope),
  });
  const client = requireSupabase();
  const { error: uploadError } = await client.storage.from(slot.bucket).upload(slot.path, file, { contentType: file.type, upsert: false });
  if (uploadError) throw toCommunityError(uploadError, 'Upload failed.');
  // Server-side validation (magic bytes, size) gates availability.
  const { data, error } = await client.functions.invoke('finalize-attachment', { body: { attachment_id: slot.id } });
  if (error) throw toCommunityError(error, 'The file could not be processed.');
  if (!data?.ok) throw new CommunityError('validation', data?.reason || 'The file was rejected by validation.');
  return { id: slot.id, file_name: file.name };
}

export async function getAttachmentUrl(attachmentId: string, download: boolean): Promise<string> {
  const meta = await rpc<{ bucket: string; path: string; file_name: string }>('get_attachment_download', { p_attachment_id: attachmentId });
  const client = requireSupabase();
  // Short-lived URL; storage RLS re-checks access when signing.
  const { data, error } = await client.storage.from(meta.bucket).createSignedUrl(meta.path, 60, download ? { download: meta.file_name } : undefined);
  if (error || !data?.signedUrl) throw toCommunityError(error, 'Could not open the attachment.');
  return data.signedUrl;
}

// Metrics ----------------------------------------------------------------------------
export const reportClientMetrics = (payload: Record<string, number | null>) => rpc<void>('report_client_metrics', { p: payload });

// Announcement feed ------------------------------------------------------------
export interface Announcement {
  id: string;
  club_id: string;
  title: string;
  content: string;
  is_important: boolean;
  visibility: 'members' | 'public';
  published_at: string;
  author: PublicProfile | null;
  replayed?: boolean;
}
export interface AnnouncementPage {
  items: Announcement[];
  has_more: boolean;
  last_read_at: string | null;
  last_read_id: string | null;
  can_publish: boolean;
}
export const listAnnouncements = (clubId: string, before: { at: string; id: string } | null = null, limit = 20) =>
  rpc<AnnouncementPage>('list_club_announcements', { p_club_id: clubId, p_before_at: before?.at ?? null, p_before_id: before?.id ?? null, p_limit: limit });
export const markAnnouncementsRead = (clubId: string, upto: { at: string; id: string }) =>
  rpc<unknown>('mark_announcements_read', { p_club_id: clubId, p_upto_at: upto.at, p_upto_id: upto.id });
export const getAnnouncementTopic = (clubId: string) => rpc<string>('get_announcement_topic', { p_club_id: clubId });
export const publishAnnouncement = (clubId: string, title: string, content: string, important: boolean, visibility: 'members' | 'public', requestId: string) =>
  rpc<Announcement>('publish_club_announcement', {
    p_club_id: clubId, p_title: title, p_content: content, p_is_important: important, p_visibility: visibility, p_client_request_id: requestId,
  });
export const deleteAnnouncement = (id: string) => rpc<void>('delete_club_announcement', { p_id: id });

// One call for every badge: chat unread + mentions + announcement unread per club.
export interface Badges {
  channels: Array<{ channel_id: string; club_id: string; unread_count: number; mention_count: number }>;
  conversations: Array<{ conversation_id: string; unread_count: number }>;
  announcements: Array<{ club_id: string; unread: number }>;
}
export const getBadges = () => rpc<Badges>('get_badges');
