import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Megaphone, RefreshCw, Trash2 } from 'lucide-react';
import * as api from '../../lib/community/api';
import type { Announcement } from '../../lib/community/api';
import { toCommunityError } from '../../lib/community/errors';
import { createCoalescedRefresher, createReadMarker } from '../../lib/community/feed';
import { TopicConnection, type ConnectionStatus } from '../../lib/community/realtime';
import { CenteredState, InlineError, displayName } from './ui';

const REFRESH_MIN_INTERVAL_MS = 2000;
const READ_MARK_DELAY_MS = 1500;
const MAX_TITLE = 140;
const MAX_BODY = 2000;

function newRequestId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
}

/** True while the document is visible. */
function usePageVisible() {
  const [visible, setVisible] = useState(typeof document === 'undefined' || document.visibilityState === 'visible');
  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  return visible;
}

/**
 * Durable announcement feed for one club.
 *
 * * Content is fetched from PostgreSQL through an authorised, paginated RPC.
 * * A Realtime subscription exists ONLY while this panel is mounted and the
 *   tab is visible. It carries a tiny "feed changed" hint; the panel then
 *   re-fetches (coalesced, at most every 2 s).
 * * Becoming visible again or reconnecting reconciles from the database.
 * * Reading is recorded once per club (newest position), debounced.
 */
export function useAnnouncementFeed(clubId: string, onSessionExpired: () => void, onRead?: () => void) {
  const [items, setItems] = useState<Announcement[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [canPublish, setCanPublish] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [lastRead, setLastRead] = useState<{ at: string; id: string } | null>(null);
  const visible = usePageVisible();
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const fail = useCallback((e: unknown) => {
    const c = toCommunityError(e);
    if (c.kind === 'session_expired') onSessionExpired();
    setError(c.message);
  }, [onSessionExpired]);

  const loadLatest = useCallback(async () => {
    try {
      const page = await api.listAnnouncements(clubId, null, 20);
      setItems((current) => {
        const byId = new Map(current.map((a) => [a.id, a]));
        // Replace the newest window; keep older pages already loaded.
        const latestIds = new Set(page.items.map((a) => a.id));
        const oldest = page.items[page.items.length - 1];
        const keptOlder = oldest ? current.filter((a) => !latestIds.has(a.id) && (a.published_at < oldest.published_at || (a.published_at === oldest.published_at && a.id < oldest.id))) : [];
        page.items.forEach((a) => byId.set(a.id, a));
        return [...page.items, ...keptOlder];
      });
      if (!loaded) setHasMore(page.has_more);
      setCanPublish(page.can_publish);
      setLastRead(page.last_read_at && page.last_read_id ? { at: page.last_read_at, id: page.last_read_id } : null);
      setLoaded(true);
      setError('');
    } catch (e) {
      fail(e);
      setLoaded(true);
    }
  }, [clubId, fail, loaded]);
  const loadLatestRef = useRef(loadLatest);
  loadLatestRef.current = loadLatest;

  const loadOlder = useCallback(async () => {
    const oldest = itemsRef.current[itemsRef.current.length - 1];
    if (!oldest) return;
    try {
      const page = await api.listAnnouncements(clubId, { at: oldest.published_at, id: oldest.id }, 20);
      setItems((current) => [...current, ...page.items.filter((a) => !current.some((c) => c.id === a.id))]);
      setHasMore(page.has_more);
    } catch (e) {
      fail(e);
    }
  }, [clubId, fail]);

  // Reset on club change.
  useEffect(() => {
    setItems([]);
    setLoaded(false);
    setHasMore(false);
    setError('');
  }, [clubId]);

  // Subscribe only while visible; the coalescer turns bursts of hints into one fetch.
  useEffect(() => {
    if (!visible) {
      setStatus('offline');
      return undefined;
    }
    const refresher = createCoalescedRefresher(() => loadLatestRef.current(), REFRESH_MIN_INTERVAL_MS);
    const connection = new TopicConnection(
      () => api.getAnnouncementTopic(clubId),
      {
        onStatus: (s) => setStatus(s),
        onResync: () => refresher.request(),
        onEvent: (event) => { if (event === 'feed_changed') refresher.request(); },
      },
      `announcements:${clubId}`,
    );
    connection.start();
    return () => {
      connection.stop();
      refresher.dispose();
    };
  }, [clubId, visible]);

  // Mark the newest announcement read while it is on screen and the tab is visible.
  const markerRef = useRef<ReturnType<typeof createReadMarker> | null>(null);
  useEffect(() => {
    const marker = createReadMarker<{ at: string; id: string }>(async (pos) => {
      await api.markAnnouncementsRead(clubId, pos);
      onRead?.();
    }, READ_MARK_DELAY_MS);
    markerRef.current = marker;
    return () => { void marker.flush(); marker.dispose(); };
  }, [clubId, onRead]);
  useEffect(() => { markerRef.current?.known(lastRead); }, [lastRead]);
  useEffect(() => {
    const newest = items[0];
    if (newest && visible) markerRef.current?.mark({ at: newest.published_at, id: newest.id });
  }, [items, visible]);

  const prepend = useCallback((a: Announcement) => setItems((current) => [a, ...current.filter((c) => c.id !== a.id)]), []);
  const removeLocal = useCallback((id: string) => setItems((current) => current.filter((c) => c.id !== id)), []);

  return { items, hasMore, canPublish, loaded, error, status, lastRead, loadOlder, reload: loadLatest, prepend, removeLocal };
}

const isUnread = (a: Announcement, lastRead: { at: string; id: string } | null) =>
  !lastRead || a.published_at > lastRead.at || (a.published_at === lastRead.at && a.id > lastRead.id);

export const AnnouncementsPanel: React.FC<{
  clubId: string;
  clubName: string;
  onSessionExpired: () => void;
  onRead?: () => void;
}> = ({ clubId, clubName, onSessionExpired, onRead }) => {
  const feed = useAnnouncementFeed(clubId, onSessionExpired, onRead);
  const [initialRead, setInitialRead] = useState<{ at: string; id: string } | null | undefined>(undefined);
  useEffect(() => setInitialRead(undefined), [clubId]);
  useEffect(() => { if (feed.loaded && initialRead === undefined) setInitialRead(feed.lastRead); }, [feed.loaded, feed.lastRead, initialRead]);

  return (
    <section className="flex flex-1 min-w-0 flex-col" aria-labelledby="ann-title">
      <header className="flex items-center gap-2 border-b border-slate-100 bg-white px-4 py-3">
        <Megaphone size={16} className="text-[#0088E0]" />
        <div className="min-w-0 flex-1">
          <h2 id="ann-title" className="truncate text-sm font-black text-[#10233F]">Announcements</h2>
          <p className="truncate text-[11px] text-slate-500">
            {clubName} · {feed.status === 'live' ? 'live while this page is open' : feed.status === 'offline' ? 'paused while the tab is hidden' : 'connecting…'}
          </p>
        </div>
        <button type="button" onClick={() => void feed.reload()} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Refresh announcements">
          <RefreshCw size={15} />
        </button>
      </header>
      <div className="flex-1 overflow-y-auto bg-slate-50/50 p-3 sm:p-4 space-y-3">
        {feed.canPublish && <Composer clubId={clubId} onPublished={feed.prepend} />}
        {feed.error && <InlineError message={feed.error} onRetry={() => void feed.reload()} />}
        {!feed.loaded ? (
          <p className="text-sm text-slate-500">Loading announcements…</p>
        ) : feed.items.length === 0 ? (
          <CenteredState icon={<Megaphone />} title="No announcements yet" body="Club leads post official updates here. You will see them the next time you open this page." />
        ) : (
          <ul className="space-y-3">
            {feed.items.map((a) => (
              <li key={a.id} className={`rounded-2xl border bg-white p-4 ${a.is_important ? 'border-amber-200' : 'border-slate-200'}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-black text-[#10233F]">{a.title}</h3>
                  {a.is_important && <span className="rounded-full bg-amber-100 px-2 text-[10px] font-black text-amber-900">Important</span>}
                  {initialRead !== undefined && isUnread(a, initialRead) && <span className="rounded-full bg-[#0088E0] px-2 text-[10px] font-black text-white">New</span>}
                  {a.visibility === 'public' && <span className="rounded-full bg-slate-100 px-2 text-[10px] font-bold text-slate-600">Public</span>}
                </div>
                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{a.content}</p>
                <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-500">
                  <span>{new Date(a.published_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  {a.author && <span>· {displayName(a.author)}</span>}
                  {feed.canPublish && (
                    <button type="button" className="ml-auto inline-flex items-center gap-1 text-slate-400 hover:text-red-600"
                      onClick={async () => {
                        if (!window.confirm('Delete this announcement for everyone?')) return;
                        try { await api.deleteAnnouncement(a.id); feed.removeLocal(a.id); } catch (e) { window.alert(toCommunityError(e).message); }
                      }}>
                      <Trash2 size={12} /> Delete
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {feed.hasMore && (
          <button type="button" onClick={() => void feed.loadOlder()} className="w-full rounded-xl border border-slate-200 bg-white py-2 text-xs font-bold text-slate-600">
            Load older announcements
          </button>
        )}
      </div>
    </section>
  );
};

const Composer: React.FC<{ clubId: string; onPublished: (a: Announcement) => void }> = ({ clubId, onPublished }) => {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [important, setImportant] = useState(false);
  const [visibility, setVisibility] = useState<'members' | 'public'>('members');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Kept across retries of the same draft so a timeout + retry cannot publish twice.
  const requestId = useRef(newRequestId());

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const saved = await api.publishAnnouncement(clubId, title.trim(), body.trim(), important, visibility, requestId.current);
      onPublished(saved);
      setTitle('');
      setBody('');
      setImportant(false);
      setVisibility('members');
      requestId.current = newRequestId();
    } catch (err) {
      setError(`${toCommunityError(err).message} Your draft is kept — retrying will not post it twice.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="rounded-2xl border border-sky-100 bg-white p-3 space-y-2" aria-label="Publish an announcement">
      <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={MAX_TITLE} required minLength={3} placeholder="Announcement title"
        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" aria-label="Title" />
      <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={MAX_BODY} required minLength={3} rows={3} placeholder="What do members need to know?"
        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" aria-label="Announcement text" />
      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
        <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={important} onChange={(e) => setImportant(e.target.checked)} /> Important</label>
        <label className="inline-flex items-center gap-1.5">
          Visible to
          <select value={visibility} onChange={(e) => setVisibility(e.target.value as 'members' | 'public')} className="rounded border border-slate-200 bg-white px-1 py-0.5">
            <option value="members">club members only</option>
            <option value="public">everyone (public club page)</option>
          </select>
        </label>
        <span className="ml-auto text-slate-400">{body.length}/{MAX_BODY}</span>
        <button type="submit" disabled={busy || title.trim().length < 3 || body.trim().length < 3} className="rounded-full bg-[#0088E0] px-4 py-1.5 font-bold text-white disabled:opacity-50">
          {busy ? 'Publishing…' : 'Publish'}
        </button>
      </div>
      <p className="text-[11px] text-slate-500">Members currently viewing announcements see it within seconds; everyone else sees it next time they open the club. No e-mail or push is sent.</p>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    </form>
  );
};
