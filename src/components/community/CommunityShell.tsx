import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AtSign, Hash, Lock, Megaphone, Menu, MessagesSquare, ShieldCheck, Users, X } from 'lucide-react';
import * as api from '../../lib/community/api';
import { toCommunityError } from '../../lib/community/errors';
import { logEvent, takeMetricsSnapshot } from '../../lib/community/metrics';
import { TopicConnection } from '../../lib/community/realtime';
import type { CommunityChannel, CommunityClub, DirectConversation, PublicProfile, Scope } from '../../lib/community/types';
import { AnnouncementsPanel } from './AnnouncementsPanel';
import { ConversationView } from './ConversationView';
import { DirectHeaderActions, DirectInbox } from './DirectInbox';
import { MembersPanel } from './MembersPanel';
import { ModerationPanel } from './ModerationPanel';
import { Avatar, CenteredState, InlineError, displayName } from './ui';

type View = { kind: 'channel'; id: string } | { kind: 'dm'; id: string } | { kind: 'announcements' } | { kind: 'moderation' } | { kind: 'none' };

interface Props {
  me: PublicProfile;
  isStaff: boolean;
  onSessionExpired: () => void;
}

// Badges for channels you are NOT viewing are refreshed by one aggregate call
// (no subscriptions to every channel): every 2 minutes while visible, on focus,
// and when a personal hint (mention, DM, read on another device) arrives.
const UNREAD_POLL_MS = 120000;
const METRICS_FLUSH_MS = 60000;

export const CommunityShell: React.FC<Props> = ({ me, isStaff, onSessionExpired }) => {
  const [clubs, setClubs] = useState<CommunityClub[]>([]);
  const [activeClubId, setActiveClubId] = useState<string | null>(null);
  const [channels, setChannels] = useState<CommunityChannel[]>([]);
  const [view, setView] = useState<View>({ kind: 'none' });
  const [conversations, setConversations] = useState<DirectConversation[]>([]);
  const [unread, setUnread] = useState<Record<string, { unread: number; mentions: number }>>({});
  const [announcementUnread, setAnnouncementUnread] = useState<Record<string, number>>({});
  const [profiles, setProfiles] = useState<Record<string, PublicProfile>>({ [me.user_id]: me });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [navOpen, setNavOpen] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<'channels' | 'dms'>('channels');
  const pendingProfiles = useRef(new Set<string>());

  const activeClub = clubs.find((c) => c.club_id === activeClubId) || null;
  const canModerate = !!activeClub && ['owner', 'moderator', 'staff'].includes(activeClub.role);
  const canManageChannels = !!activeClub && (activeClub.role === 'owner' || activeClub.role === 'staff');

  const handleError = useCallback(
    (e: unknown) => {
      const c = toCommunityError(e);
      if (c.kind === 'session_expired') onSessionExpired();
      setError(c.message);
    },
    [onSessionExpired],
  );

  const ensureProfiles = useCallback((ids: string[]) => {
    const wanted = ids.filter((id) => id && !pendingProfiles.current.has(id));
    if (!wanted.length) return;
    wanted.forEach((id) => pendingProfiles.current.add(id));
    api
      .getPublicProfiles(wanted.slice(0, 200))
      .then((rows) => setProfiles((p) => ({ ...p, ...Object.fromEntries(rows.map((r) => [r.user_id, r])) })))
      .catch(() => wanted.forEach((id) => pendingProfiles.current.delete(id)));
  }, []);

  const loadClubs = useCallback(async () => {
    try {
      const list = await api.listCommunityClubs();
      setClubs(list);
      setActiveClubId((current) => (current && list.some((c) => c.club_id === current) ? current : list[0]?.club_id ?? null));
    } catch (e) {
      handleError(e);
    } finally {
      setLoading(false);
    }
  }, [handleError]);

  const loadChannels = useCallback(async () => {
    if (!activeClubId) return;
    try {
      const role = clubs.find((c) => c.club_id === activeClubId)?.role;
      const list = await api.listClubChannels(activeClubId, role === 'owner' || role === 'staff');
      setChannels(list);
      setUnread((u) => ({ ...u, ...Object.fromEntries(list.map((c) => [c.id, { unread: c.unread_count, mentions: c.mention_count }])) }));
      setView((v) => {
        if (v.kind === 'channel' && list.some((c) => c.id === v.id)) return v;
        if (v.kind === 'dm' || v.kind === 'moderation' || v.kind === 'announcements') return v;
        const first = list.find((c) => !c.archived_at && c.slug === 'general') || list.find((c) => !c.archived_at);
        return first ? { kind: 'channel', id: first.id } : { kind: 'none' };
      });
    } catch (e) {
      handleError(e);
    }
  }, [activeClubId, clubs, handleError]);

  const loadConversations = useCallback(async () => {
    try {
      setConversations(await api.listDirectConversations());
    } catch (e) {
      handleError(e);
    }
  }, [handleError]);

  const refreshUnread = useCallback(async () => {
    if (document.visibilityState !== 'visible') return;
    try {
      const summary = await api.getBadges();
      setAnnouncementUnread(Object.fromEntries(summary.announcements.map((a) => [a.club_id, a.unread])));
      setUnread((u) => ({
        ...u,
        ...Object.fromEntries(summary.channels.map((c) => [c.channel_id, { unread: c.unread_count, mentions: c.mention_count }])),
        ...Object.fromEntries(summary.conversations.map((c) => [`dm:${c.conversation_id}`, { unread: c.unread_count, mentions: 0 }])),
      }));
    } catch {
      // badges are best-effort; the next poll retries
    }
  }, []);

  useEffect(() => {
    void loadClubs();
    void loadConversations();
  }, [loadClubs, loadConversations]);

  useEffect(() => {
    void loadChannels();
  }, [loadChannels]);

  // Unread badges: periodic poll + on focus (no per-channel subscriptions for unopened channels).
  useEffect(() => {
    void refreshUnread();
    const timer = setInterval(refreshUnread, UNREAD_POLL_MS);
    window.addEventListener('focus', refreshUnread);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refreshUnread);
    };
  }, [refreshUnread]);

  // Personal topic: mentions, DM activity, read-state sync across tabs/devices, access changes.
  // Handlers go through a ref so switching clubs does not reconnect this socket.
  const personalHandlers = useRef({ refreshUnread, loadConversations, loadClubs, loadChannels });
  personalHandlers.current = { refreshUnread, loadConversations, loadClubs, loadChannels };
  useEffect(() => {
    const h = () => personalHandlers.current;
    const connection = new TopicConnection(
      async () => `u:${me.user_id}`,
      {
        onEvent: (event) => {
          if (event === 'mention' || event === 'read_state') void h().refreshUnread();
          if (event === 'dm_request' || event === 'dm_activity' || event === 'dm_accepted') {
            void h().loadConversations();
            void h().refreshUnread();
          }
          if (event === 'access_changed' || event === 'sanction') {
            void h().loadClubs();
            void h().loadChannels();
          }
        },
        onResync: () => {
          void h().refreshUnread();
          void h().loadConversations();
        },
      },
      'personal',
    );
    connection.start();
    return () => connection.stop();
  }, [me.user_id]);

  // Flush aggregated client metrics.
  useEffect(() => {
    const flush = () => {
      const snapshot = takeMetricsSnapshot();
      if (snapshot) api.reportClientMetrics(snapshot).catch((e) => logEvent('warn', 'metrics_flush_failed', String(e?.message)));
    };
    const timer = setInterval(flush, METRICS_FLUSH_MS);
    return () => {
      clearInterval(timer);
      flush();
    };
  }, []);

  const viewKey = view.kind === 'channel' || view.kind === 'dm' ? `${view.kind}:${view.id}` : view.kind;
  const scope: Scope | null = useMemo(
    () => (view.kind === 'channel' ? { channelId: view.id } : view.kind === 'dm' ? { conversationId: view.id } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [viewKey],
  );
  const activeChannel = view.kind === 'channel' ? channels.find((c) => c.id === view.id) : undefined;
  const activeConversation = view.kind === 'dm' ? conversations.find((c) => c.id === view.id) : undefined;

  const onAnnouncementsRead = useCallback(() => {
    if (activeClubId) setAnnouncementUnread((u) => ({ ...u, [activeClubId]: 0 }));
  }, [activeClubId]);

  const onRead = useCallback((s: Scope) => {
    const key = s.channelId ?? `dm:${s.conversationId}`;
    setUnread((u) => ({ ...u, [key]: { unread: 0, mentions: 0 } }));
  }, []);

  const openDm = async (profile: PublicProfile) => {
    try {
      const conversation = await api.openDirectConversation(profile.user_id);
      await loadConversations();
      setSidebarTab('dms');
      setView({ kind: 'dm', id: conversation.id });
      setMembersOpen(false);
    } catch (e) {
      handleError(e);
    }
  };

  const visibleChannels = useMemo(() => channels.filter((c) => !c.archived_at), [channels]);
  const dmUnreadTotal = conversations.reduce((n, c) => n + (unread[`dm:${c.id}`]?.unread ?? c.unread_count ?? 0), 0);

  if (loading) return <CenteredState title="Loading your community…" />;
  if (clubs.length === 0) {
    return (
      <CenteredState
        icon={<Users />}
        title="No club communities available"
        body="Your membership may have ended or been restricted. Check your club applications for details."
      />
    );
  }

  const sidebar = (
    <nav className="flex h-full w-72 max-w-[85vw] flex-col border-r border-slate-100 bg-slate-50" aria-label="Community navigation">
      <div className="flex gap-1 overflow-x-auto border-b border-slate-100 p-2" role="tablist" aria-label="Clubs">
        {clubs.map((club) => {
          return (
            <button
              key={club.club_id}
              type="button"
              role="tab"
              aria-selected={club.club_id === activeClubId}
              onClick={() => {
                setActiveClubId(club.club_id);
                setSidebarTab('channels');
                setView({ kind: 'none' });
              }}
              title={club.name}
              className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-black ${club.club_id === activeClubId ? 'text-white shadow' : 'bg-white text-slate-600 border border-slate-200'}`}
              style={club.club_id === activeClubId ? { backgroundColor: club.accent_color || '#0088E0' } : undefined}
            >
              {club.name.split(/[\s&]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('')}
              <span className="sr-only">{club.name}</span>
            </button>
          );
        })}
      </div>

      <div className="flex border-b border-slate-100 text-xs font-bold">
        <button type="button" onClick={() => setSidebarTab('channels')} aria-pressed={sidebarTab === 'channels'} className={`flex-1 py-2 ${sidebarTab === 'channels' ? 'text-[#0088E0] border-b-2 border-[#0088E0]' : 'text-slate-500'}`}>
          Channels
        </button>
        <button type="button" onClick={() => setSidebarTab('dms')} aria-pressed={sidebarTab === 'dms'} className={`flex-1 py-2 ${sidebarTab === 'dms' ? 'text-[#0088E0] border-b-2 border-[#0088E0]' : 'text-slate-500'}`}>
          Direct {dmUnreadTotal > 0 && <span className="ml-1 rounded-full bg-[#0088E0] px-1.5 text-[10px] text-white">{dmUnreadTotal > 99 ? '99+' : dmUnreadTotal}</span>}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {sidebarTab === 'channels' ? (
          <>
            <p className="px-2 pb-1 text-[10px] font-black uppercase tracking-wider text-slate-400">{activeClub?.name}</p>
            {activeClub?.timed_out_until && (
              <p className="mx-2 mb-2 rounded-lg bg-amber-50 px-2 py-1 text-[11px] text-amber-800">Timed out until {new Date(activeClub.timed_out_until).toLocaleString()}</p>
            )}
            <button
              type="button"
              onClick={() => { setView({ kind: 'announcements' }); setNavOpen(false); }}
              aria-current={view.kind === 'announcements' ? 'page' : undefined}
              className={`mb-1 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ${view.kind === 'announcements' ? 'bg-sky-100 text-[#10233F] font-black' : (announcementUnread[activeClubId ?? ''] ?? 0) > 0 ? 'font-black text-slate-800 hover:bg-white' : 'text-slate-500 hover:bg-white'}`}
            >
              <Megaphone size={14} />
              <span className="flex-1">Announcements</span>
              {(announcementUnread[activeClubId ?? ''] ?? 0) > 0 && view.kind !== 'announcements' && (
                <span className="rounded-full bg-[#0088E0] px-1.5 text-[10px] font-black text-white" aria-label={`${announcementUnread[activeClubId ?? '']} unread announcements`}>
                  {announcementUnread[activeClubId ?? ''] > 98 ? '99+' : announcementUnread[activeClubId ?? '']}
                </span>
              )}
            </button>
            <ul className="space-y-0.5">
              {visibleChannels.map((c) => {
                const counts = unread[c.id] || { unread: 0, mentions: 0 };
                const active = view.kind === 'channel' && view.id === c.id;
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setView({ kind: 'channel', id: c.id });
                        setNavOpen(false);
                      }}
                      aria-current={active ? 'page' : undefined}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ${active ? 'bg-sky-100 text-[#10233F] font-black' : counts.unread ? 'font-black text-slate-800 hover:bg-white' : 'text-slate-500 hover:bg-white'}`}
                    >
                      {c.kind === 'announcement' ? <Megaphone size={14} /> : c.is_private ? <Lock size={14} /> : <Hash size={14} />}
                      <span className="flex-1 truncate">{c.name}</span>
                      {counts.mentions > 0 && (
                        <span className="inline-flex items-center rounded-full bg-amber-500 px-1.5 text-[10px] font-black text-white" aria-label={`${counts.mentions} mentions`}>
                          <AtSign size={9} />{counts.mentions}
                        </span>
                      )}
                      {counts.unread > 0 && !active && (
                        <span className="rounded-full bg-[#0088E0] px-1.5 text-[10px] font-black text-white" aria-label={`${counts.unread} unread`}>
                          {counts.unread > 99 ? '99+' : counts.unread}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
            {canModerate && (
              <button
                type="button"
                onClick={() => {
                  setView({ kind: 'moderation' });
                  setNavOpen(false);
                }}
                aria-current={view.kind === 'moderation' ? 'page' : undefined}
                className={`mt-3 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-bold ${view.kind === 'moderation' ? 'bg-sky-100 text-[#10233F]' : 'text-slate-600 hover:bg-white'}`}
              >
                <ShieldCheck size={14} /> Moderation
              </button>
            )}
          </>
        ) : (
          <DirectInbox
            conversations={conversations}
            activeId={view.kind === 'dm' ? view.id : null}
            onOpen={(c) => {
              setView({ kind: 'dm', id: c.id });
              setNavOpen(false);
            }}
            onChanged={() => void loadConversations()}
          />
        )}
      </div>

      <p className="border-t border-slate-100 px-3 pt-2 text-[10px] leading-snug text-slate-400">
        Unread counts for other channels update about every 2 minutes and when you return to this tab. The open conversation is live.
      </p>
      <div className="flex items-center gap-2 p-3">
        <Avatar profile={me} size="sm" />
        <div className="min-w-0">
          <p className="truncate text-sm font-black text-[#10233F]">{displayName(me)}</p>
          <p className="truncate text-[11px] text-slate-500">@{me.username}{isStaff ? ' · staff' : ''}</p>
        </div>
      </div>
    </nav>
  );

  return (
    <div className="relative flex flex-1 min-h-0">
      <div className="hidden md:flex">{sidebar}</div>
      {navOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden" role="dialog" aria-modal="true" aria-label="Community navigation">
          {sidebar}
          <button type="button" className="flex-1 bg-black/30" aria-label="Close navigation" onClick={() => setNavOpen(false)} />
        </div>
      )}

      <div className="flex flex-1 min-w-0 flex-col">
        <div className="flex items-center gap-2 border-b border-slate-100 bg-white px-3 py-2 md:hidden">
          <button type="button" onClick={() => setNavOpen(true)} aria-label="Open channels and messages" className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100">
            <Menu size={18} />
          </button>
          <span className="truncate text-sm font-black text-[#10233F]">
            {activeChannel ? `#${activeChannel.name}` : activeConversation ? displayName(activeConversation.other) : view.kind === 'moderation' ? 'Moderation' : view.kind === 'announcements' ? 'Announcements' : activeClub?.name}
          </span>
        </div>
        {error && (
          <div className="px-3 pt-2">
            <InlineError message={error} onRetry={() => { setError(''); void loadClubs(); void loadChannels(); void loadConversations(); }} />
          </div>
        )}
        <div className="flex flex-1 min-h-0">
          {view.kind === 'channel' && activeChannel && scope ? (
            <>
              <ConversationView
                key={activeChannel.id}
                scope={scope}
                title={activeChannel.name}
                subtitle={activeChannel.topic}
                isPrivate={activeChannel.is_private}
                postDenial={activeChannel.post_denial}
                canModerate={canModerate}
                me={me}
                profiles={profiles}
                ensureProfiles={ensureProfiles}
                onSessionExpired={onSessionExpired}
                onRead={onRead}
                headerActions={
                  <button type="button" onClick={() => setMembersOpen((o) => !o)} aria-pressed={membersOpen} aria-label="Toggle member list" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
                    {membersOpen ? <X size={16} /> : <Users size={16} />}
                  </button>
                }
              />
              {membersOpen && (
                <div className="fixed inset-y-0 right-0 z-30 flex w-72 max-w-[85vw] bg-white shadow-xl lg:static lg:shadow-none">
                  <MembersPanel channelId={activeChannel.id} meId={me.user_id} onClose={() => setMembersOpen(false)} onMessageUser={(p) => void openDm(p)} />
                </div>
              )}
            </>
          ) : view.kind === 'dm' && activeConversation && scope ? (
            <ConversationView
              key={activeConversation.id}
              scope={scope}
              title={displayName(activeConversation.other)}
              subtitle={activeConversation.other.username ? `@${activeConversation.other.username} · not end-to-end encrypted` : null}
              postDenial={activeConversation.post_denial}
              canModerate={false}
              me={me}
              profiles={profiles}
              ensureProfiles={ensureProfiles}
              onSessionExpired={onSessionExpired}
              onRead={onRead}
              headerActions={<DirectHeaderActions conversation={activeConversation} onChanged={() => void loadConversations()} />}
            />
          ) : view.kind === 'announcements' && activeClub ? (
            <AnnouncementsPanel
              key={activeClub.club_id}
              clubId={activeClub.club_id}
              clubName={activeClub.name}
              onSessionExpired={onSessionExpired}
              onRead={onAnnouncementsRead}
            />
          ) : view.kind === 'moderation' && activeClub && canModerate ? (
            <ModerationPanel
              clubId={activeClub.club_id}
              clubName={activeClub.name}
              myRole={activeClub.role}
              meId={me.user_id}
              channels={channels}
              canManageChannels={canManageChannels}
              onChannelsChanged={() => void loadChannels()}
            />
          ) : (
            <CenteredState icon={<MessagesSquare />} title="Pick a channel" body="Choose a channel or direct message to start chatting." />
          )}
        </div>
      </div>
    </div>
  );
};
