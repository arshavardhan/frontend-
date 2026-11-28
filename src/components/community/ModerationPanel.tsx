import React, { useCallback, useEffect, useState } from 'react';
import { Archive, Hash, Lock, Megaphone, RefreshCw, ShieldCheck } from 'lucide-react';
import * as api from '../../lib/community/api';
import { toCommunityError } from '../../lib/community/errors';
import type { CommunityChannel, CommunityRole, ModerationOverview, ReportEntry } from '../../lib/community/types';
import { Avatar, InlineError, displayName, formatTime } from './ui';

interface Props {
  clubId: string;
  clubName: string;
  myRole: CommunityRole;
  meId: string;
  channels: CommunityChannel[];
  canManageChannels: boolean;
  onChannelsChanged: () => void;
}

type Tab = 'reports' | 'members' | 'channels' | 'log';

export const ModerationPanel: React.FC<Props> = ({ clubId, clubName, myRole, meId, channels, canManageChannels, onChannelsChanged }) => {
  const [tab, setTab] = useState<Tab>('reports');
  const [overview, setOverview] = useState<ModerationOverview | null>(null);
  const [reports, setReports] = useState<ReportEntry[]>([]);
  const [statusFilter, setStatusFilter] = useState<'open' | 'reviewing' | 'resolved' | 'dismissed'>('open');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const [o, r] = await Promise.all([api.getModerationOverview(clubId), api.listReports(clubId, statusFilter)]);
      setOverview(o);
      setReports(r);
    } catch (e) {
      setError(toCommunityError(e).message);
    }
  }, [clubId, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (fn: () => Promise<unknown>, success: string) => {
    setError('');
    setNotice('');
    try {
      await fn();
      setNotice(success);
      await load();
    } catch (e) {
      setError(toCommunityError(e).message);
    }
  };

  const rank = (role: string) => ({ staff: 4, owner: 3, moderator: 2, member: 1 } as Record<string, number>)[role] ?? 0;

  return (
    <section className="flex flex-1 min-h-0 flex-col bg-white" aria-label={`Moderation for ${clubName}`}>
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
        <ShieldCheck size={18} className="text-[#0088E0]" />
        <h2 className="flex-1 text-base font-black text-[#10233F]">Moderation · {clubName}</h2>
        <button type="button" onClick={() => void load()} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Refresh"><RefreshCw size={14} /></button>
      </header>
      <nav className="flex gap-1 border-b border-slate-100 px-3 py-2 text-xs font-bold" aria-label="Moderation sections">
        {(['reports', 'members', 'channels', 'log'] as Tab[]).filter((t) => t !== 'channels' || canManageChannels).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} aria-current={tab === t ? 'page' : undefined} className={`rounded-full px-3 py-1 capitalize ${tab === t ? 'bg-[#10233F] text-white' : 'text-slate-500 hover:bg-slate-100'}`}>
            {t === 'log' ? 'Audit log' : t}
          </button>
        ))}
      </nav>
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {error && <InlineError message={error} />}
        {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{notice}</p>}

        {tab === 'reports' && (
          <>
            <label className="text-xs text-slate-500">
              Show{' '}
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)} className="rounded-lg border border-slate-200 px-2 py-1">
                <option value="open">open</option>
                <option value="reviewing">reviewing</option>
                <option value="resolved">resolved</option>
                <option value="dismissed">dismissed</option>
              </select>
            </label>
            {reports.length === 0 && <p className="text-sm text-slate-400">No {statusFilter} reports.</p>}
            {reports.map((r) => (
              <ReportCard key={r.id} report={r} onResolve={(status, note) => run(() => api.resolveReport(r.id, status, note), `Report marked ${status}.`)} />
            ))}
          </>
        )}

        {tab === 'members' && overview && (
          <>
            {overview.sanctions.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">Active sanctions</h3>
                {overview.sanctions.map((s) => (
                  <div key={s.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs">
                    <Avatar profile={s.user} size="sm" />
                    <span className="font-bold">{displayName(s.user)}</span>
                    <span className="rounded-full bg-white px-2 py-0.5 font-bold uppercase">{s.kind}</span>
                    <span className="flex-1 text-slate-600">{s.reason}{s.expires_at ? ` · until ${formatTime(s.expires_at)}` : ''}</span>
                    {(s.kind === 'timeout' || myRole === 'owner' || myRole === 'staff') && (
                      <button type="button" onClick={() => run(() => api.revokeSanction(s.id, 'Lifted by moderator'), 'Sanction lifted.')} className="font-bold text-[#0088E0]">Lift</button>
                    )}
                  </div>
                ))}
              </div>
            )}
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">Members · {overview.members.length}</h3>
            <ul className="space-y-1">
              {overview.members.map((m) => (
                <MemberRow
                  key={m.user_id}
                  member={m}
                  canAct={m.user_id !== meId && rank(m.role) < rank(myRole)}
                  canSetRoles={myRole === 'owner' || myRole === 'staff'}
                  onTimeout={(minutes, reason) => run(() => api.timeoutMember(clubId, m.user_id, minutes, reason), `${displayName(m)} timed out for ${minutes} minutes.`)}
                  onBan={(reason) => run(() => api.banMember(clubId, m.user_id, reason), `${displayName(m)} banned from ${clubName}.`)}
                  onRole={(role) => run(() => api.setMemberRole(clubId, m.user_id, role), `${displayName(m)} is now ${role}.`)}
                />
              ))}
            </ul>
          </>
        )}

        {tab === 'channels' && canManageChannels && (
          <ChannelManager clubId={clubId} channels={channels} members={overview?.members ?? []} run={run} onChanged={onChannelsChanged} />
        )}

        {tab === 'log' && overview && (
          <ul className="space-y-1 text-xs">
            {overview.actions.length === 0 && <li className="text-slate-400">No moderation actions yet.</li>}
            {overview.actions.map((a) => (
              <li key={a.id} className="rounded-lg border border-slate-100 px-3 py-2">
                <span className="font-bold">{displayName(a.actor)}</span> <span className="text-slate-500">{a.action.replace(/_/g, ' ')}</span>
                {a.target && <> → <span className="font-bold">{displayName(a.target)}</span></>}
                {a.reason && <span className="text-slate-600"> — “{a.reason}”</span>}
                <time className="ml-2 text-slate-400" dateTime={a.created_at}>{formatTime(a.created_at)}</time>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};

const ReportCard: React.FC<{ report: ReportEntry; onResolve: (status: 'reviewing' | 'resolved' | 'dismissed', note: string | null) => void }> = ({ report, onResolve }) => {
  const [note, setNote] = useState('');
  return (
    <article className="rounded-xl border border-slate-200 p-3 text-xs space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-red-50 px-2 py-0.5 font-bold uppercase text-red-700">{report.category.replace('_', ' ')}</span>
        <span className="text-slate-500">by {displayName(report.reporter)}</span>
        {report.reported_user && <span className="text-slate-500">about <span className="font-bold text-slate-700">{displayName(report.reported_user)}</span></span>}
        <time className="ml-auto text-slate-400" dateTime={report.created_at}>{formatTime(report.created_at)}</time>
      </div>
      {report.message_snapshot && <blockquote className="whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-2 text-slate-700">{report.message_snapshot}</blockquote>}
      {report.details && <p className="text-slate-600">{report.details}</p>}
      {report.status === 'open' || report.status === 'reviewing' ? (
        <div className="flex flex-wrap items-center gap-2">
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="Resolution note" className="flex-1 rounded-lg border border-slate-200 px-2 py-1" aria-label="Resolution note" />
          {report.status === 'open' && <button type="button" onClick={() => onResolve('reviewing', note || null)} className="font-bold text-slate-600">Reviewing</button>}
          <button type="button" onClick={() => onResolve('resolved', note || null)} className="font-bold text-emerald-700">Resolve</button>
          <button type="button" onClick={() => onResolve('dismissed', note || null)} className="font-bold text-slate-500">Dismiss</button>
        </div>
      ) : (
        report.resolution_note && <p className="text-slate-500">Note: {report.resolution_note}</p>
      )}
    </article>
  );
};

const MemberRow: React.FC<{
  member: ModerationOverview['members'][number];
  canAct: boolean;
  canSetRoles: boolean;
  onTimeout: (minutes: number, reason: string) => void;
  onBan: (reason: string) => void;
  onRole: (role: 'moderator' | 'member') => void;
}> = ({ member, canAct, canSetRoles, onTimeout, onBan, onRole }) => {
  const [mode, setMode] = useState<'none' | 'timeout' | 'ban'>('none');
  const [minutes, setMinutes] = useState(60);
  const [reason, setReason] = useState('');
  return (
    <li className="rounded-xl border border-slate-100 px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <Avatar profile={member} size="sm" />
        <span className="font-bold text-slate-700">{displayName(member)}</span>
        <span className="text-slate-400">@{member.username}</span>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 font-bold text-slate-600">{member.role}</span>
        {canAct && (
          <span className="ml-auto flex gap-2">
            {canSetRoles && member.role !== 'owner' && (
              <button type="button" onClick={() => onRole(member.role === 'moderator' ? 'member' : 'moderator')} className="font-bold text-[#0088E0]">
                {member.role === 'moderator' ? 'Remove moderator' : 'Make moderator'}
              </button>
            )}
            <button type="button" onClick={() => setMode(mode === 'timeout' ? 'none' : 'timeout')} className="font-bold text-amber-700">Timeout</button>
            <button type="button" onClick={() => setMode(mode === 'ban' ? 'none' : 'ban')} className="font-bold text-red-600">Ban</button>
          </span>
        )}
      </div>
      {mode !== 'none' && (
        <form
          className="mt-2 flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (mode === 'timeout') onTimeout(minutes, reason);
            else onBan(reason);
            setMode('none');
            setReason('');
          }}
        >
          {mode === 'timeout' && (
            <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="rounded-lg border border-slate-200 px-2 py-1" aria-label="Timeout length">
              <option value={10}>10 minutes</option>
              <option value={60}>1 hour</option>
              <option value={1440}>1 day</option>
              <option value={10080}>7 days</option>
            </select>
          )}
          <input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={500} placeholder="Reason (logged)" className="flex-1 rounded-lg border border-slate-200 px-2 py-1" aria-label="Reason" />
          <button type="submit" className={`font-bold ${mode === 'ban' ? 'text-red-600' : 'text-amber-700'}`}>Confirm {mode}</button>
        </form>
      )}
    </li>
  );
};

const ChannelManager: React.FC<{
  clubId: string;
  channels: CommunityChannel[];
  members: ModerationOverview['members'];
  run: (fn: () => Promise<unknown>, success: string) => Promise<void>;
  onChanged: () => void;
}> = ({ clubId, channels, members, run, onChanged }) => {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'text' | 'announcement'>('text');
  const [isPrivate, setIsPrivate] = useState(false);
  const [memberChannel, setMemberChannel] = useState('');
  const [memberId, setMemberId] = useState('');
  const slug = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);

  const after = async (fn: () => Promise<unknown>, success: string) => {
    await run(fn, success);
    onChanged();
  };

  return (
    <div className="space-y-4 text-xs">
      <form
        className="space-y-2 rounded-xl border border-slate-200 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!slug) return;
          void after(() => api.createChannel(clubId, slug, name.trim(), kind, isPrivate, null), `#${slug} created.`).then(() => setName(''));
        }}
      >
        <h3 className="font-black text-slate-700">New channel</h3>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Channel name" className="w-full rounded-lg border border-slate-200 px-2 py-1.5" aria-label="Channel name" />
        <div className="flex flex-wrap gap-3">
          <label className="flex items-center gap-1"><input type="radio" checked={kind === 'text'} onChange={() => setKind('text')} /> Text</label>
          <label className="flex items-center gap-1"><input type="radio" checked={kind === 'announcement'} onChange={() => setKind('announcement')} /> Announcement (read-only)</label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={isPrivate} onChange={(e) => setIsPrivate(e.target.checked)} /> Private</label>
        </div>
        <button type="submit" disabled={!slug} className="rounded-lg bg-[#0088E0] px-3 py-1.5 font-bold text-white disabled:opacity-50">Create</button>
      </form>

      <ul className="space-y-1">
        {channels.map((c, i) => (
          <li key={c.id} className="flex items-center gap-2 rounded-lg border border-slate-100 px-3 py-1.5">
            {c.kind === 'announcement' ? <Megaphone size={12} /> : c.is_private ? <Lock size={12} /> : <Hash size={12} />}
            <span className={`flex-1 font-bold ${c.archived_at ? 'text-slate-400 line-through' : 'text-slate-700'}`}>{c.name}</span>
            <button type="button" disabled={i === 0} onClick={() => void after(() => api.updateChannel(c.id, { position: channels[i - 1].position - 1 }), 'Order updated.')} className="px-1 text-slate-500 disabled:opacity-30" aria-label={`Move ${c.name} up`}>↑</button>
            <button type="button" disabled={i === channels.length - 1} onClick={() => void after(() => api.updateChannel(c.id, { position: channels[i + 1].position + 1 }), 'Order updated.')} className="px-1 text-slate-500 disabled:opacity-30" aria-label={`Move ${c.name} down`}>↓</button>
            <button type="button" onClick={() => void after(() => api.updateChannel(c.id, { archived: !c.archived_at }), c.archived_at ? 'Channel restored.' : 'Channel archived.')} className="inline-flex items-center gap-1 font-bold text-slate-500">
              <Archive size={12} /> {c.archived_at ? 'Restore' : 'Archive'}
            </button>
          </li>
        ))}
      </ul>

      {channels.some((c) => c.is_private) && (
        <form
          className="space-y-2 rounded-xl border border-slate-200 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (memberChannel && memberId) void after(() => api.setPrivateChannelMember(memberChannel, memberId, true), 'Member added to private channel.');
          }}
        >
          <h3 className="font-black text-slate-700">Private channel access</h3>
          <div className="flex flex-wrap gap-2">
            <select value={memberChannel} onChange={(e) => setMemberChannel(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1" aria-label="Private channel">
              <option value="">Channel…</option>
              {channels.filter((c) => c.is_private).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select value={memberId} onChange={(e) => setMemberId(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1" aria-label="Member">
              <option value="">Member…</option>
              {members.map((m) => <option key={m.user_id} value={m.user_id}>{displayName(m)}</option>)}
            </select>
            <button type="submit" className="font-bold text-[#0088E0]">Add</button>
            <button type="button" onClick={() => memberChannel && memberId && void after(() => api.setPrivateChannelMember(memberChannel, memberId, false), 'Member removed; their live access was revoked.')} className="font-bold text-red-600">Remove</button>
          </div>
        </form>
      )}
    </div>
  );
};
