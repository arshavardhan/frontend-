import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as api from '../../lib/community/api';
import { toCommunityError, type CommunityError } from '../../lib/community/errors';
import {
  addPending,
  applyReactions,
  emptyMessageList,
  mergeMessages,
  newestCursor,
  oldestCursor,
  orderedMessages,
  removePending,
  setHistoryPage,
  updatePending,
  type MessageListState,
} from '../../lib/community/messageStore';
import { recordDeliveryLag, recordRecovered, recordSend, logEvent } from '../../lib/community/metrics';
import { TopicConnection, type ConnectionStatus } from '../../lib/community/realtime';
import type { ChatMessage, Reaction, Scope } from '../../lib/community/types';

const MAX_CATCHUP_PAGES = 5;
const TYPING_THROTTLE_MS = 4000;

function newRequestId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  // RFC4122 v4 fallback
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export interface ConversationApi {
  messages: ChatMessage[];
  pending: MessageListState['pending'];
  hasMoreBefore: boolean;
  loadedInitial: boolean;
  loadingOlder: boolean;
  status: ConnectionStatus;
  statusDetail?: string;
  loadError: CommunityError | null;
  typingUserIds: string[];
  send: (content: string, replyToId: string | null, attachmentIds: string[]) => Promise<void>;
  retry: (clientRequestId: string) => Promise<void>;
  discard: (clientRequestId: string) => void;
  loadOlder: () => Promise<void>;
  edit: (id: string, content: string) => Promise<void>;
  remove: (id: string, reason: string | null) => Promise<void>;
  react: (id: string, emoji: string, active: boolean) => Promise<void>;
  notifyTyping: () => void;
  reload: () => Promise<void>;
}

export function useConversation(scope: Scope | null, myUserId: string, onSessionExpired: () => void): ConversationApi {
  const [state, setState] = useState<MessageListState>(emptyMessageList);
  const stateRef = useRef(state);
  stateRef.current = state;
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [statusDetail, setStatusDetail] = useState<string | undefined>();
  const [loadError, setLoadError] = useState<CommunityError | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [typing, setTyping] = useState<Record<string, number>>({});
  const lastTypingSent = useRef(0);
  const scopeKey = scope ? scope.channelId ?? `dm:${scope.conversationId}` : '';
  const scopeRef = useRef(scope);
  scopeRef.current = scope;

  const handleError = useCallback(
    (error: unknown) => {
      const classified = toCommunityError(error);
      if (classified.kind === 'session_expired') onSessionExpired();
      return classified;
    },
    [onSessionExpired],
  );

  const loadInitial = useCallback(async () => {
    const current = scopeRef.current;
    if (!current) return;
    setLoadError(null);
    try {
      const page = await api.getMessagesBefore(current, null);
      setState((s) => setHistoryPage(s, page.messages, page.has_more));
    } catch (error) {
      setLoadError(handleError(error));
    }
  }, [handleError]);

  // Catch-up after (re)subscribe: fetch everything newer than what we hold.
  const resync = useCallback(async () => {
    const current = scopeRef.current;
    if (!current) return;
    if (!stateRef.current.loadedInitial) {
      await loadInitial();
      return;
    }
    let cursor = newestCursor(stateRef.current);
    if (!cursor) {
      await loadInitial();
      return;
    }
    let recovered = 0;
    for (let i = 0; i < MAX_CATCHUP_PAGES; i += 1) {
      const page = await api.getMessagesAfter(current, cursor);
      recovered += page.messages.length;
      setState((s) => mergeMessages(s, page.messages));
      if (!page.has_more || page.messages.length === 0) {
        if (recovered) recordRecovered(recovered);
        return;
      }
      const last = page.messages[page.messages.length - 1];
      cursor = { created_at: last.created_at, id: last.id };
    }
    // Too far behind: drop the stale window and start from the latest page.
    logEvent('info', 'resync_reset', 'Catch-up window exceeded; reloading latest history');
    setState((s) => ({ ...emptyMessageList(), pending: s.pending }));
    await loadInitial();
  }, [loadInitial]);

  // Subscribe for the lifetime of this scope; clean up on change/unmount.
  useEffect(() => {
    setState(emptyMessageList());
    setTyping({});
    setLoadError(null);
    if (!scope) return undefined;
    const label = scope.channelId ? `channel:${scope.channelId}` : `dm:${scope.conversationId}`;
    const connection = new TopicConnection(
      () => api.getRealtimeTopic(scope),
      {
        onStatus: (next, detail) => {
          setStatus(next);
          setStatusDetail(detail);
        },
        onResync: resync,
        onEvent: (event, payload) => {
          if (event === 'message_created' || event === 'message_updated' || event === 'message_deleted') {
            const message = payload as unknown as ChatMessage;
            if (event === 'message_created' && message.created_at) recordDeliveryLag(Date.now() - Date.parse(message.created_at));
            setState((s) => mergeMessages(s, [message]));
            if (message.author_id) {
              setTyping((t) => {
                if (!t[message.author_id!]) return t;
                const next = { ...t };
                delete next[message.author_id!];
                return next;
              });
            }
            // Broadcasts carry the canonical record; fetch derived data (attachments, reply previews).
            if (event === 'message_created' && (message.has_attachments || message.reply_to_id)) {
              api.getMessagesByIds([message.id]).then((full) => setState((s) => mergeMessages(s, full))).catch(() => undefined);
            }
          } else if (event === 'reactions_changed') {
            const { message_id: messageId, reactions } = payload as { message_id: string; reactions: Reaction[] };
            setState((s) => applyReactions(s, messageId, reactions));
          } else if (event === 'typing') {
            const { user_id: userId, expires_in_ms: ttl } = payload as { user_id: string; expires_in_ms: number };
            if (userId && userId !== myUserId) setTyping((t) => ({ ...t, [userId]: Date.now() + Math.min(ttl || 6000, 10000) }));
          }
        },
      },
      label,
    );
    connection.start();
    void loadInitial();
    return () => connection.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey, myUserId]);

  // Expire typing indicators.
  useEffect(() => {
    const timer = setInterval(() => {
      setTyping((t) => {
        const now = Date.now();
        const entries = Object.entries(t).filter(([, until]) => until > now);
        return entries.length === Object.keys(t).length ? t : Object.fromEntries(entries);
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const deliver = useCallback(
    async (clientRequestId: string, content: string, replyToId: string | null, attachmentIds: string[]) => {
      const current = scopeRef.current;
      if (!current) return;
      const started = performance.now();
      try {
        const saved = await api.sendMessage(current, clientRequestId, content, replyToId, attachmentIds);
        recordSend(performance.now() - started, true);
        setState((s) => mergeMessages(removePending(s, clientRequestId), [saved]));
      } catch (error) {
        recordSend(performance.now() - started, false);
        const classified = handleError(error);
        // Keep the pending entry (same clientRequestId) so a retry cannot duplicate.
        setState((s) => updatePending(s, clientRequestId, { status: 'failed', error: classified.message }));
      }
    },
    [handleError],
  );

  const send = useCallback(
    async (content: string, replyToId: string | null, attachmentIds: string[]) => {
      const clientRequestId = newRequestId();
      setState((s) =>
        addPending(s, { clientRequestId, content, replyToId, attachmentIds, status: 'pending', createdLocalAt: Date.now() }),
      );
      await deliver(clientRequestId, content, replyToId, attachmentIds);
    },
    [deliver],
  );

  const retry = useCallback(
    async (clientRequestId: string) => {
      const entry = stateRef.current.pending.find((p) => p.clientRequestId === clientRequestId);
      if (!entry) return;
      setState((s) => updatePending(s, clientRequestId, { status: 'pending', error: undefined }));
      await deliver(entry.clientRequestId, entry.content, entry.replyToId, entry.attachmentIds);
    },
    [deliver],
  );

  const discard = useCallback((clientRequestId: string) => setState((s) => removePending(s, clientRequestId)), []);

  const loadOlder = useCallback(async () => {
    const current = scopeRef.current;
    const cursor = oldestCursor(stateRef.current);
    if (!current || !cursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await api.getMessagesBefore(current, cursor);
      setState((s) => setHistoryPage(s, page.messages, page.has_more));
    } catch (error) {
      setLoadError(handleError(error));
    } finally {
      setLoadingOlder(false);
    }
  }, [handleError, loadingOlder]);

  const edit = useCallback(async (id: string, content: string) => {
    try {
      const saved = await api.editMessage(id, content);
      setState((s) => mergeMessages(s, [saved]));
    } catch (error) {
      throw handleError(error);
    }
  }, [handleError]);

  const remove = useCallback(async (id: string, reason: string | null) => {
    try {
      const saved = await api.deleteMessage(id, reason);
      setState((s) => mergeMessages(s, [saved]));
    } catch (error) {
      throw handleError(error);
    }
  }, [handleError]);

  const react = useCallback(async (id: string, emoji: string, active: boolean) => {
    try {
      const saved = await api.setReaction(id, emoji, active);
      setState((s) => mergeMessages(s, [{ ...saved, edited_at: saved.edited_at }]));
      setState((s) => applyReactions(s, id, saved.reactions || [], new Set((saved.reactions || []).filter((r) => r.me).map((r) => r.emoji))));
    } catch (error) {
      throw handleError(error);
    }
  }, [handleError]);

  const notifyTyping = useCallback(() => {
    const current = scopeRef.current;
    // Typing hints go to every viewer of the topic, so they are sent only in
    // direct messages (one recipient). The server also ignores channel typing
    // unless community_features.channel_typing is enabled.
    if (!current || !current.conversationId) return;
    const now = Date.now();
    if (now - lastTypingSent.current < TYPING_THROTTLE_MS) return;
    lastTypingSent.current = now;
    api.signalTyping(current).catch(() => undefined);
  }, []);

  const messages = useMemo(() => orderedMessages(state), [state]);
  const typingUserIds = useMemo(() => Object.keys(typing), [typing]);

  return {
    messages,
    pending: state.pending,
    hasMoreBefore: state.hasMoreBefore,
    loadedInitial: state.loadedInitial,
    loadingOlder,
    status,
    statusDetail,
    loadError,
    typingUserIds,
    send,
    retry,
    discard,
    loadOlder,
    edit,
    remove,
    react,
    notifyTyping,
    reload: loadInitial,
  };
}
