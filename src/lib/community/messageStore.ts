// Pure, framework-free message list state. PostgreSQL is the source of truth:
// this store only merges server records (from history pages, RPC responses and
// Realtime events), de-duplicates them, and tracks optimistic pending sends.
// Realtime events may be duplicated, reordered or missed; merging is
// idempotent and catch-up uses the newest-known cursor.
import type { ChatMessage, PendingMessage, Reaction } from './types';

export interface MessageListState {
  byId: Record<string, ChatMessage>;
  ids: string[]; // ascending by (created_at, id)
  pending: PendingMessage[];
  hasMoreBefore: boolean;
  loadedInitial: boolean;
}

export const emptyMessageList = (): MessageListState => ({
  byId: {},
  ids: [],
  pending: [],
  hasMoreBefore: false,
  loadedInitial: false,
});

export function compareMessages(a: Pick<ChatMessage, 'created_at' | 'id'>, b: Pick<ChatMessage, 'created_at' | 'id'>): number {
  const ta = Date.parse(a.created_at);
  const tb = Date.parse(b.created_at);
  if (ta !== tb) return ta < tb ? -1 : 1;
  // Postgres microsecond precision can collapse in Date.parse; compare raw strings next.
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

// A record is "newer" when it reflects a later edit or a deletion.
function version(m: ChatMessage): number {
  return Math.max(m.deleted_at ? Date.parse(m.deleted_at) : 0, m.edited_at ? Date.parse(m.edited_at) : 0);
}

function pick(existing: ChatMessage | undefined, incoming: ChatMessage): ChatMessage {
  if (!existing) return incoming;
  if (existing.deleted_at && !incoming.deleted_at) return { ...incoming, ...tombstone(existing) };
  const keep = version(incoming) >= version(existing) ? incoming : existing;
  // Realtime payloads omit some derived fields; keep the richest view.
  return {
    ...existing,
    ...keep,
    reactions: keep.reactions ?? existing.reactions,
    attachments: keep.deleted_at ? [] : keep.attachments ?? existing.attachments,
    reply_to: keep.reply_to ?? existing.reply_to,
  };
}

function tombstone(m: ChatMessage): Partial<ChatMessage> {
  return { content: null, deleted_at: m.deleted_at, deletion_kind: m.deletion_kind, attachments: [], reactions: [] };
}

export function mergeMessages(state: MessageListState, incoming: ChatMessage[]): MessageListState {
  if (incoming.length === 0) return state;
  const byId = { ...state.byId };
  let added = false;
  const confirmedRequests = new Set<string>();
  for (const m of incoming) {
    if (!m || !m.id) continue;
    if (!byId[m.id]) added = true;
    byId[m.id] = pick(byId[m.id], m);
    if (m.client_request_id) confirmedRequests.add(m.client_request_id);
  }
  const ids = added ? Object.values(byId).sort(compareMessages).map((m) => m.id) : state.ids;
  const pending = confirmedRequests.size
    ? state.pending.filter((p) => !confirmedRequests.has(p.clientRequestId))
    : state.pending;
  return { ...state, byId, ids, pending };
}

/** Applies a backward history page (initial load or "load older"). */
export function setHistoryPage(state: MessageListState, page: ChatMessage[], hasMoreBefore: boolean): MessageListState {
  return { ...mergeMessages(state, page), hasMoreBefore, loadedInitial: true };
}

export function applyReactions(state: MessageListState, messageId: string, reactions: Reaction[], myReactions?: Set<string>): MessageListState {
  const existing = state.byId[messageId];
  if (!existing) return state;
  const previousMine = new Set((existing.reactions || []).filter((r) => r.me).map((r) => r.emoji));
  const mine = myReactions ?? previousMine;
  return {
    ...state,
    byId: { ...state.byId, [messageId]: { ...existing, reactions: reactions.map((r) => ({ ...r, me: mine.has(r.emoji) })) } },
  };
}

export function addPending(state: MessageListState, pending: PendingMessage): MessageListState {
  if (state.pending.some((p) => p.clientRequestId === pending.clientRequestId)) return state;
  return { ...state, pending: [...state.pending, pending] };
}

export function updatePending(state: MessageListState, clientRequestId: string, patch: Partial<PendingMessage>): MessageListState {
  return { ...state, pending: state.pending.map((p) => (p.clientRequestId === clientRequestId ? { ...p, ...patch } : p)) };
}

export function removePending(state: MessageListState, clientRequestId: string): MessageListState {
  return { ...state, pending: state.pending.filter((p) => p.clientRequestId !== clientRequestId) };
}

export function oldestCursor(state: MessageListState): { created_at: string; id: string } | null {
  const id = state.ids[0];
  return id ? { created_at: state.byId[id].created_at, id } : null;
}

export function newestCursor(state: MessageListState): { created_at: string; id: string } | null {
  const id = state.ids[state.ids.length - 1];
  return id ? { created_at: state.byId[id].created_at, id } : null;
}

export function orderedMessages(state: MessageListState): ChatMessage[] {
  return state.ids.map((id) => state.byId[id]);
}

/** Newest message not written by `userId` that is still visible (for read acks). */
export function newestReadableMessage(state: MessageListState): ChatMessage | null {
  for (let i = state.ids.length - 1; i >= 0; i -= 1) {
    const m = state.byId[state.ids[i]];
    if (m) return m;
  }
  return null;
}
