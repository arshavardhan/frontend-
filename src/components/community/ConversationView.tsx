import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  CornerUpLeft,
  FileText,
  Flag,
  Image as ImageIcon,
  Loader2,
  Lock,
  Paperclip,
  Pencil,
  RotateCcw,
  SendHorizontal,
  SmilePlus,
  Trash2,
  X,
} from 'lucide-react';
import * as api from '../../lib/community/api';
import { toCommunityError } from '../../lib/community/errors';
import type { ChatMessage, PendingMessage, PostDenial, PublicProfile, Scope } from '../../lib/community/types';
import { useConversation } from './useConversation';
import { Avatar, ConnectionBadge, InlineError, SafeText, displayName, formatTime } from './ui';

export const REACTION_EMOJI = ['👍', '❤️', '😂', '🎉', '🙏', '👀', '🔥', '✅', '🚀', '💡', '😮', '😢'];
const REPORT_CATEGORIES = ['spam', 'harassment', 'hate', 'self_harm', 'sexual', 'violence', 'privacy', 'other'];
const MAX_LEN = 4000;

const DENIAL_COPY: Record<string, string> = {
  read_only_channel: 'This is a read-only channel. Only club leads can post here.',
  timed_out: 'You are timed out in this club and cannot post right now.',
  channel_archived: 'This channel is archived. History stays readable.',
  blocked: 'Messaging is unavailable because one of you has blocked the other.',
  request_pending: 'Message request sent. You can send more once they accept.',
  request_pending_accept: 'Accept the request to reply.',
  request_declined: 'This message request was declined.',
  forbidden: 'You cannot post here.',
  not_eligible: 'An active club membership is required.',
};

interface Props {
  scope: Scope;
  title: string;
  subtitle?: string | null;
  isPrivate?: boolean;
  postDenial: PostDenial;
  canModerate: boolean;
  me: PublicProfile;
  profiles: Record<string, PublicProfile>;
  ensureProfiles: (ids: string[]) => void;
  onSessionExpired: () => void;
  onRead: (scope: Scope) => void;
  headerActions?: React.ReactNode;
}

function draftKey(scope: Scope) {
  return `teklozy-draft:${scope.channelId ?? `dm:${scope.conversationId}`}`;
}

export const ConversationView: React.FC<Props> = ({
  scope,
  title,
  subtitle,
  isPrivate,
  postDenial,
  canModerate,
  me,
  profiles,
  ensureProfiles,
  onSessionExpired,
  onRead,
  headerActions,
}) => {
  const convo = useConversation(scope, me.user_id, onSessionExpired);
  const listRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [actionError, setActionError] = useState('');
  const lastAcked = useRef<string | null>(null);

  // Resolve author/mention profiles in batches.
  useEffect(() => {
    const ids = new Set<string>();
    for (const m of convo.messages) {
      if (m.author_id) ids.add(m.author_id);
      m.mentions?.forEach((id) => ids.add(id));
      if (m.reply_to?.author_id) ids.add(m.reply_to.author_id);
    }
    convo.typingUserIds.forEach((id) => ids.add(id));
    const missing = [...ids].filter((id) => !profiles[id]);
    if (missing.length) ensureProfiles(missing);
  }, [convo.messages, convo.typingUserIds, profiles, ensureProfiles]);

  // Stick to the bottom when already there.
  useEffect(() => {
    const el = listRef.current;
    if (el && atBottom) el.scrollTop = el.scrollHeight;
  }, [convo.messages.length, convo.pending.length, atBottom]);

  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
  };

  // Debounced read acknowledgement — only for a visible, focused tab scrolled to the bottom.
  const newest = convo.messages[convo.messages.length - 1];
  useEffect(() => {
    if (!newest || newest.id === lastAcked.current) return undefined;
    const tryAck = () => {
      if (document.visibilityState !== 'visible' || !document.hasFocus() || !atBottom) return;
      lastAcked.current = newest.id;
      api.markRead(newest.id).then(() => onRead(scope)).catch(() => {
        lastAcked.current = null;
      });
    };
    const timer = setTimeout(tryAck, 1200);
    window.addEventListener('focus', tryAck);
    document.addEventListener('visibilitychange', tryAck);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', tryAck);
      document.removeEventListener('visibilitychange', tryAck);
    };
  }, [newest, atBottom, scope, onRead]);

  const loadOlder = async () => {
    const el = listRef.current;
    const previousHeight = el?.scrollHeight ?? 0;
    await convo.loadOlder();
    requestAnimationFrame(() => {
      if (el) el.scrollTop = el.scrollHeight - previousHeight;
    });
  };

  const mentionedUsernames = useCallback(
    (m: ChatMessage) => new Set((m.mentions || []).map((id) => profiles[id]?.username).filter(Boolean) as string[]),
    [profiles],
  );

  const runAction = async (fn: () => Promise<void>) => {
    setActionError('');
    try {
      await fn();
    } catch (error) {
      setActionError(toCommunityError(error).message);
    }
  };

  const typingNames = convo.typingUserIds.map((id) => displayName(profiles[id])).slice(0, 3);

  return (
    <section className="flex flex-1 min-h-0 flex-col bg-white" aria-label={title}>
      <header className="flex items-center gap-3 border-b border-slate-100 px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-1.5 truncate text-base font-black text-[#10233F]">
            {isPrivate && <Lock size={14} className="text-slate-400" aria-label="Private" />}
            {title}
          </h2>
          {subtitle && <p className="truncate text-xs text-slate-500">{subtitle}</p>}
        </div>
        <ConnectionBadge status={convo.status} />
        {headerActions}
      </header>

      {convo.status === 'revoked' ? (
        <div className="flex flex-1 items-center justify-center p-8 text-center">
          <div className="max-w-sm space-y-2">
            <Lock className="mx-auto text-slate-400" />
            <p className="font-black text-[#10233F]">You no longer have access to this conversation.</p>
            <p className="text-sm text-slate-500">Your membership, role or channel access changed. Pick another channel.</p>
          </div>
        </div>
      ) : (
        <>
          <div ref={listRef} onScroll={onScroll} className="relative flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 py-3 space-y-1" aria-live="polite" aria-relevant="additions">
            {convo.loadError && <InlineError message={convo.loadError.message} onRetry={() => void convo.reload()} />}
            {convo.hasMoreBefore && (
              <div className="flex justify-center py-2">
                <button type="button" onClick={loadOlder} disabled={convo.loadingOlder} className="text-xs font-bold text-[#0088E0] hover:underline disabled:opacity-50">
                  {convo.loadingOlder ? 'Loading…' : 'Load older messages'}
                </button>
              </div>
            )}
            {!convo.loadedInitial && !convo.loadError && (
              <p className="flex items-center justify-center gap-2 py-10 text-sm text-slate-400" role="status">
                <Loader2 size={16} className="animate-spin" /> Loading messages…
              </p>
            )}
            {convo.loadedInitial && convo.messages.length === 0 && convo.pending.length === 0 && (
              <p className="py-10 text-center text-sm text-slate-400">No messages yet. Say hello 👋</p>
            )}
            {convo.messages.map((m, i) => (
              <MessageItem
                key={m.id}
                message={m}
                previous={convo.messages[i - 1]}
                author={m.author_id ? profiles[m.author_id] : undefined}
                replyAuthor={m.reply_to?.author_id ? profiles[m.reply_to.author_id] : undefined}
                isMine={m.author_id === me.user_id}
                me={me}
                canModerate={canModerate && !!scope.channelId}
                canReact={postDenial === null || postDenial === 'read_only_channel'}
                mentioned={mentionedUsernames(m)}
                onReply={() => setReplyTo(m)}
                onEdit={(content) => runAction(() => convo.edit(m.id, content))}
                onDelete={(reason) => runAction(() => convo.remove(m.id, reason))}
                onReact={(emoji, active) => runAction(() => convo.react(m.id, emoji, active))}
                onReport={(category, details) => runAction(async () => { await api.reportMessage(m.id, category, details); })}
              />
            ))}
            {convo.pending.map((p) => (
              <PendingItem key={p.clientRequestId} pending={p} me={me} onRetry={() => void convo.retry(p.clientRequestId)} onDiscard={() => convo.discard(p.clientRequestId)} />
            ))}
          </div>

          {!atBottom && (
            <button
              type="button"
              onClick={() => {
                const el = listRef.current;
                if (el) el.scrollTop = el.scrollHeight;
              }}
              className="mx-auto -mt-12 mb-2 inline-flex items-center gap-1 rounded-full bg-[#10233F] px-3 py-1.5 text-xs font-bold text-white shadow"
            >
              <ArrowDown size={12} /> Jump to latest
            </button>
          )}

          <div className="min-h-[1.25rem] px-4 text-[11px] text-slate-500" aria-live="polite">
            {typingNames.length > 0 && `${typingNames.join(', ')} ${typingNames.length === 1 ? 'is' : 'are'} typing…`}
          </div>
          {actionError && (
            <div className="px-4 pb-2">
              <InlineError message={actionError} />
            </div>
          )}
          <Composer
            scope={scope}
            disabledReason={postDenial ? DENIAL_COPY[postDenial] || 'You cannot post here.' : null}
            replyTo={replyTo}
            replyAuthor={replyTo?.author_id ? profiles[replyTo.author_id] : undefined}
            onCancelReply={() => setReplyTo(null)}
            onTyping={convo.notifyTyping}
            onSend={async (content, attachmentIds) => {
              const reply = replyTo?.id ?? null;
              setReplyTo(null);
              setAtBottom(true);
              await convo.send(content, reply, attachmentIds);
            }}
            placeholder={`Message ${scope.channelId ? `#${title}` : title}`}
          />
        </>
      )}
    </section>
  );
};

// ---------------------------------------------------------------------------

const PendingItem: React.FC<{ pending: PendingMessage; me: PublicProfile; onRetry: () => void; onDiscard: () => void }> = ({ pending, me, onRetry, onDiscard }) => (
  <div className={`flex gap-3 rounded-xl px-2 py-1.5 ${pending.status === 'failed' ? 'bg-red-50' : 'opacity-70'}`}>
    <Avatar profile={me} />
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-2 text-xs">
        <span className="font-black text-[#10233F]">{displayName(me)}</span>
        <span className="text-slate-400">{pending.status === 'pending' ? 'Sending…' : 'Not sent'}</span>
      </div>
      <p className="text-sm text-slate-800 whitespace-pre-wrap break-words">{pending.content}</p>
      {pending.status === 'failed' && (
        <div className="mt-1 flex flex-wrap items-center gap-3 text-xs">
          <span className="text-red-700">{pending.error}</span>
          <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 font-bold text-[#0088E0]">
            <RotateCcw size={12} /> Retry
          </button>
          <button type="button" onClick={onDiscard} className="font-bold text-slate-500">
            Discard
          </button>
        </div>
      )}
    </div>
  </div>
);

interface MessageItemProps {
  message: ChatMessage;
  previous?: ChatMessage;
  author?: PublicProfile;
  replyAuthor?: PublicProfile;
  isMine: boolean;
  me: PublicProfile;
  canModerate: boolean;
  canReact: boolean;
  mentioned: Set<string>;
  onReply: () => void;
  onEdit: (content: string) => Promise<void>;
  onDelete: (reason: string | null) => Promise<void>;
  onReact: (emoji: string, active: boolean) => Promise<void>;
  onReport: (category: string, details: string | null) => Promise<void>;
}

const MessageItem: React.FC<MessageItemProps> = React.memo(function MessageItem({
  message: m,
  previous,
  author,
  replyAuthor,
  isMine,
  me,
  canModerate,
  canReact,
  mentioned,
  onReply,
  onEdit,
  onDelete,
  onReact,
  onReport,
}) {
  const [mode, setMode] = useState<'view' | 'edit' | 'delete' | 'report' | 'react'>('view');
  const [draft, setDraft] = useState(m.content ?? '');
  const [reason, setReason] = useState('');
  const [category, setCategory] = useState('spam');
  const compact =
    previous && previous.author_id === m.author_id && !m.reply_to && Date.parse(m.created_at) - Date.parse(previous.created_at) < 5 * 60 * 1000;
  const deleted = !!m.deleted_at;
  const moderatorDelete = canModerate && !isMine;

  return (
    <article className={`group relative flex gap-3 rounded-xl px-2 ${compact ? 'py-0.5' : 'pt-2 pb-1'} hover:bg-slate-50`} aria-label={`${displayName(author)} at ${formatTime(m.created_at)}`}>
      <div className="w-9 shrink-0">{!compact && <Avatar profile={author} />}</div>
      <div className="min-w-0 flex-1">
        {!compact && (
          <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
            <span className="font-black text-[#10233F]">{displayName(author)}</span>
            {author?.username && author.display_name && <span className="text-slate-400">@{author.username}</span>}
            <time dateTime={m.created_at} className="text-slate-400">{formatTime(m.created_at)}</time>
          </div>
        )}
        {m.reply_to && (
          <div className="mb-0.5 flex items-center gap-1 text-[11px] text-slate-500">
            <CornerUpLeft size={11} />
            <span className="font-bold">{displayName(replyAuthor)}</span>
            <span className="truncate">{m.reply_to.deleted ? 'Original message was deleted' : m.reply_to.excerpt}</span>
          </div>
        )}
        {deleted ? (
          <p className="text-sm italic text-slate-400">
            {m.deletion_kind === 'moderator' ? 'Message removed by a moderator.' : 'Message deleted.'}
          </p>
        ) : mode === 'edit' ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await onEdit(draft);
              setMode('view');
            }}
            className="space-y-1"
          >
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={MAX_LEN} rows={3} className="w-full rounded-lg border border-slate-200 p-2 text-sm focus:border-[#0088E0] focus:outline-none" aria-label="Edit message" />
            <div className="flex gap-2 text-xs">
              <button type="submit" className="font-bold text-[#0088E0]">Save</button>
              <button type="button" onClick={() => setMode('view')} className="text-slate-500">Cancel</button>
            </div>
          </form>
        ) : (
          <div className="text-sm text-slate-800">
            {m.content && <SafeText text={m.content} mentionedUsernames={mentioned} myUsername={me.username} />}
            {m.edited_at && <span className="ml-1 text-[10px] text-slate-400">(edited)</span>}
          </div>
        )}
        {!deleted && m.attachments && m.attachments.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-2">
            {m.attachments.map((a) => (
              <AttachmentView key={a.id} id={a.id} name={a.file_name} mime={a.mime} size={a.size} />
            ))}
          </div>
        )}
        {!deleted && m.reactions && m.reactions.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {m.reactions.map((r) => (
              <button
                key={r.emoji}
                type="button"
                disabled={!canReact}
                onClick={() => void onReact(r.emoji, !r.me)}
                aria-pressed={!!r.me}
                className={`rounded-full border px-2 py-0.5 text-xs ${r.me ? 'border-[#0088E0] bg-sky-50 text-[#0077CC]' : 'border-slate-200 bg-white text-slate-600'}`}
              >
                {r.emoji} {r.count}
              </button>
            ))}
          </div>
        )}
        {mode === 'react' && (
          <div className="mt-1 flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
            {REACTION_EMOJI.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="rounded p-1 text-lg hover:bg-slate-100"
                aria-label={`React ${emoji}`}
                onClick={() => {
                  setMode('view');
                  void onReact(emoji, true);
                }}
              >
                {emoji}
              </button>
            ))}
          </div>
        )}
        {mode === 'delete' && (
          <form
            className="mt-1 flex flex-wrap items-center gap-2 text-xs"
            onSubmit={async (e) => {
              e.preventDefault();
              await onDelete(moderatorDelete ? reason : null);
              setMode('view');
            }}
          >
            {moderatorDelete && (
              <input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={500} placeholder="Reason (logged)" className="rounded-lg border border-slate-200 px-2 py-1" aria-label="Removal reason" />
            )}
            <button type="submit" className="font-bold text-red-600">{moderatorDelete ? 'Remove message' : 'Delete'}</button>
            <button type="button" onClick={() => setMode('view')} className="text-slate-500">Cancel</button>
          </form>
        )}
        {mode === 'report' && (
          <form
            className="mt-1 flex flex-wrap items-center gap-2 text-xs"
            onSubmit={async (e) => {
              e.preventDefault();
              await onReport(category, reason.trim() || null);
              setMode('view');
            }}
          >
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1" aria-label="Report reason">
              {REPORT_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c.replace('_', ' ')}</option>
              ))}
            </select>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} placeholder="Details (optional)" className="rounded-lg border border-slate-200 px-2 py-1" aria-label="Report details" />
            <button type="submit" className="font-bold text-red-600">Send report</button>
            <button type="button" onClick={() => setMode('view')} className="text-slate-500">Cancel</button>
          </form>
        )}
      </div>
      {!deleted && mode === 'view' && (
        <div className="absolute -top-3 right-2 hidden gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5 shadow-sm group-hover:flex group-focus-within:flex">
          <IconButton label="Reply" onClick={onReply}><CornerUpLeft size={14} /></IconButton>
          {canReact && <IconButton label="Add reaction" onClick={() => setMode('react')}><SmilePlus size={14} /></IconButton>}
          {isMine && <IconButton label="Edit" onClick={() => { setDraft(m.content ?? ''); setMode('edit'); }}><Pencil size={14} /></IconButton>}
          {(isMine || canModerate) && <IconButton label={isMine ? 'Delete' : 'Remove (moderator)'} onClick={() => setMode('delete')}><Trash2 size={14} /></IconButton>}
          {!isMine && <IconButton label="Report" onClick={() => setMode('report')}><Flag size={14} /></IconButton>}
        </div>
      )}
    </article>
  );
});

const IconButton: React.FC<{ label: string; onClick: () => void; children: React.ReactNode }> = ({ label, onClick, children }) => (
  <button type="button" onClick={onClick} title={label} aria-label={label} className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-[#0088E0]">
    {children}
  </button>
);

const AttachmentView: React.FC<{ id: string; name: string; mime: string; size: number }> = ({ id, name, mime, size }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const isImage = mime?.startsWith('image/');

  // Nothing is downloaded until the reader asks for it: no signed-URL request
  // and no image egress for messages merely scrolled past.
  const showImage = async () => {
    setLoading(true);
    try {
      setUrl(await api.getAttachmentUrl(id, false));
    } catch (e) {
      setError(toCommunityError(e).message);
    } finally {
      setLoading(false);
    }
  };

  const download = async () => {
    try {
      const signed = await api.getAttachmentUrl(id, true);
      window.open(signed, '_blank', 'noopener,noreferrer');
    } catch (e) {
      setError(toCommunityError(e).message);
    }
  };

  if (isImage && url) {
    // Images render through <img>; uploads are never executed or inlined as HTML.
    return <img src={url} alt={name} loading="lazy" referrerPolicy="no-referrer" className="max-h-60 max-w-xs rounded-xl border border-slate-200 object-contain" />;
  }
  return (
    <button type="button" onClick={isImage ? showImage : download} disabled={loading} aria-label={isImage ? `Show image ${name}` : `Download ${name}`}
      className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 hover:border-[#0088E0]">
      {isImage ? <ImageIcon size={14} /> : <FileText size={14} />}
      <span className="max-w-[12rem] truncate font-bold">{name}</span>
      <span className="text-slate-400">{Math.ceil(size / 1024)} KB{isImage ? (loading ? ' · loading…' : ' · tap to show') : ''}</span>
      {error && <span className="text-red-600">{error}</span>}
    </button>
  );
};

// ---------------------------------------------------------------------------

interface ComposerProps {
  scope: Scope;
  disabledReason: string | null;
  replyTo: ChatMessage | null;
  replyAuthor?: PublicProfile;
  onCancelReply: () => void;
  onTyping: () => void;
  onSend: (content: string, attachmentIds: string[]) => Promise<void>;
  placeholder: string;
}

const Composer: React.FC<ComposerProps> = ({ scope, disabledReason, replyTo, replyAuthor, onCancelReply, onTyping, onSend, placeholder }) => {
  const key = draftKey(scope);
  // Drafts survive reloads and connection failures (sessionStorage: per-tab, disposable).
  const [text, setText] = useState(() => {
    try {
      return window.sessionStorage.getItem(key) ?? '';
    } catch {
      return '';
    }
  });
  const [uploads, setUploads] = useState<Array<{ id?: string; name: string; status: 'uploading' | 'ready' | 'failed'; error?: string }>>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      setText(window.sessionStorage.getItem(key) ?? '');
    } catch {
      setText('');
    }
    setUploads([]);
  }, [key]);

  useEffect(() => {
    try {
      if (text) window.sessionStorage.setItem(key, text);
      else window.sessionStorage.removeItem(key);
    } catch {
      // storage unavailable; draft lives in memory
    }
  }, [key, text]);

  const readyIds = useMemo(() => uploads.filter((u) => u.status === 'ready' && u.id).map((u) => u.id!), [uploads]);
  const uploading = uploads.some((u) => u.status === 'uploading');
  const canSend = !disabledReason && !uploading && (text.trim().length > 0 || readyIds.length > 0) && text.length <= MAX_LEN;

  const submit = async () => {
    if (!canSend) return;
    const content = text;
    const ids = readyIds;
    setText('');
    setUploads([]);
    await onSend(content, ids);
  };

  const pickFiles = async (files: FileList | null) => {
    if (!files) return;
    for (const file of Array.from(files).slice(0, 4 - uploads.length)) {
      const temp = { name: file.name, status: 'uploading' as const };
      setUploads((u) => [...u, temp]);
      try {
        const result = await api.uploadAttachment(scope, file);
        setUploads((u) => u.map((x) => (x === temp ? { name: file.name, id: result.id, status: 'ready' } : x)));
      } catch (error) {
        setUploads((u) => u.map((x) => (x === temp ? { name: file.name, status: 'failed', error: toCommunityError(error).message } : x)));
      }
    }
    if (fileRef.current) fileRef.current.value = '';
  };

  if (disabledReason) {
    return <div className="border-t border-slate-100 px-4 py-3 text-center text-xs text-slate-500">{disabledReason}</div>;
  }

  return (
    <div className="border-t border-slate-100 px-3 py-3">
      {replyTo && (
        <div className="mb-2 flex items-center gap-2 rounded-lg bg-sky-50 px-3 py-1.5 text-xs text-slate-600">
          <CornerUpLeft size={12} />
          <span className="flex-1 truncate">
            Replying to <span className="font-bold">{displayName(replyAuthor)}</span>: {replyTo.content}
          </span>
          <button type="button" onClick={onCancelReply} aria-label="Cancel reply"><X size={14} /></button>
        </div>
      )}
      {uploads.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-2 text-xs">
          {uploads.map((u, i) => (
            <li key={`${u.name}-${i}`} className={`flex items-center gap-1 rounded-lg border px-2 py-1 ${u.status === 'failed' ? 'border-red-200 bg-red-50 text-red-700' : 'border-slate-200 bg-slate-50'}`}>
              {u.status === 'uploading' && <Loader2 size={12} className="animate-spin" />}
              <span className="max-w-[10rem] truncate">{u.name}</span>
              {u.error && <span>— {u.error}</span>}
              <button type="button" aria-label={`Remove ${u.name}`} onClick={() => setUploads((all) => all.filter((x) => x !== u))}><X size={12} /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-white px-2 py-1.5 focus-within:border-[#0088E0]">
        <button type="button" onClick={() => fileRef.current?.click()} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Attach file (PNG, JPEG, WebP, GIF or PDF up to 5 MB)" disabled={uploads.length >= 4}>
          <Paperclip size={18} />
        </button>
        <input ref={fileRef} type="file" hidden multiple accept={api.ATTACHMENT_TYPES.join(',')} onChange={(e) => void pickFiles(e.target.files)} />
        <textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (e.target.value) onTyping();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
          rows={1}
          maxLength={MAX_LEN + 200}
          placeholder={placeholder}
          aria-label={placeholder}
          className="max-h-40 min-h-[2.25rem] flex-1 resize-none bg-transparent py-1.5 text-sm focus:outline-none"
        />
        <button type="button" onClick={() => void submit()} disabled={!canSend} className="rounded-xl bg-[#0088E0] p-2 text-white disabled:opacity-40" aria-label="Send message">
          <SendHorizontal size={18} />
        </button>
      </div>
      {text.length > MAX_LEN - 200 && (
        <p className={`mt-1 text-right text-[11px] ${text.length > MAX_LEN ? 'text-red-600' : 'text-slate-400'}`}>
          {text.length}/{MAX_LEN}
        </p>
      )}
    </div>
  );
};
