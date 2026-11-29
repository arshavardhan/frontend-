// Shapes returned by the community RPCs (see docs/community/API.md).

export type CommunityRole = 'owner' | 'moderator' | 'member' | 'staff';

export interface PublicProfile {
  user_id: string;
  username: string | null;
  display_name: string | null;
  avatar_color: string;
}

export interface CommunityState {
  user_id: string;
  eligible: boolean;
  is_staff: boolean;
  profile: (PublicProfile & { created_at: string }) | null;
}

export interface CommunityClub {
  club_id: string;
  name: string;
  slug: string;
  accent_color: string;
  role: CommunityRole;
  timed_out_until: string | null;
}

export type PostDenial =
  | null
  | 'forbidden'
  | 'channel_archived'
  | 'timed_out'
  | 'read_only_channel'
  | 'blocked'
  | 'not_eligible'
  | 'request_pending'
  | 'request_pending_accept'
  | 'request_declined';

export interface CommunityChannel {
  id: string;
  club_id: string;
  slug: string;
  name: string;
  topic: string | null;
  kind: 'text' | 'announcement';
  is_private: boolean;
  position: number;
  archived_at: string | null;
  post_denial: PostDenial;
  unread_count: number;
  mention_count: number;
  last_message_at: string | null;
}

export interface Reaction {
  emoji: string;
  count: number;
  me?: boolean;
}

export interface AttachmentMeta {
  id: string;
  file_name: string;
  mime: string;
  size: number;
}

export interface ChatMessage {
  id: string;
  channel_id: string | null;
  conversation_id: string | null;
  author_id: string | null;
  client_request_id?: string | null;
  content: string | null;
  reply_to?: { id: string; author_id: string | null; excerpt: string | null; deleted: boolean } | null;
  reply_to_id?: string | null;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  deletion_kind: 'author' | 'moderator' | null;
  mentions: string[];
  reactions?: Reaction[];
  attachments?: AttachmentMeta[];
  has_attachments?: boolean;
  replayed?: boolean;
}

export interface PendingMessage {
  clientRequestId: string;
  content: string;
  replyToId: string | null;
  attachmentIds: string[];
  status: 'pending' | 'failed';
  error?: string;
  createdLocalAt: number;
}

export interface MessagePage {
  messages: ChatMessage[];
  has_more: boolean;
}

export interface DirectConversation {
  id: string;
  status: 'pending' | 'accepted' | 'declined';
  requested_by_me: boolean;
  other: PublicProfile;
  created_at: string;
  last_message_at: string | null;
  i_blocked: boolean;
  post_denial: PostDenial;
  unread_count: number;
}

export type Scope = { channelId: string; conversationId?: undefined } | { conversationId: string; channelId?: undefined };

export interface ModerationOverview {
  members: Array<PublicProfile & { role: CommunityRole }>;
  sanctions: Array<{ id: string; kind: 'timeout' | 'ban'; reason: string; created_at: string; expires_at: string | null; user: PublicProfile; created_by: PublicProfile }>;
  actions: Array<{ id: number; action: string; reason: string | null; created_at: string; actor: PublicProfile; target: PublicProfile | null; metadata: Record<string, unknown> }>;
}

export interface ReportEntry {
  id: string;
  category: string;
  details: string | null;
  status: 'open' | 'reviewing' | 'resolved' | 'dismissed';
  created_at: string;
  club_id: string | null;
  message_id: string | null;
  message_snapshot: string | null;
  reporter: PublicProfile;
  reported_user: PublicProfile | null;
  resolution_note: string | null;
}
