import React, { useState } from 'react';
import { Ban, Check, Flag, Search, X } from 'lucide-react';
import * as api from '../../lib/community/api';
import { toCommunityError } from '../../lib/community/errors';
import type { DirectConversation } from '../../lib/community/types';
import { Avatar, InlineError, displayName } from './ui';

interface Props {
  conversations: DirectConversation[];
  activeId: string | null;
  onOpen: (conversation: DirectConversation) => void;
  onChanged: () => void;
}

export const DirectInbox: React.FC<Props> = ({ conversations, activeId, onOpen, onChanged }) => {
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const start = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!query.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const profile = await api.findUserByUsername(query.trim().replace(/^@/, ''));
      if (!profile) {
        setError('No member with that exact username can receive messages from you.');
        return;
      }
      const conversation = await api.openDirectConversation(profile.user_id);
      setQuery('');
      onChanged();
      onOpen(conversation);
    } catch (e) {
      setError(toCommunityError(e).message);
    } finally {
      setBusy(false);
    }
  };

  const requests = conversations.filter((c) => c.status === 'pending' && !c.requested_by_me);
  const others = conversations.filter((c) => !(c.status === 'pending' && !c.requested_by_me));

  return (
    <div className="space-y-3">
      <form onSubmit={start} className="flex items-center gap-1.5 px-2" role="search">
        <label htmlFor="dm-username" className="sr-only">Message a member by exact username</label>
        <div className="relative flex-1">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input id="dm-username" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Exact @username" maxLength={25} className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-7 pr-2 text-xs focus:border-[#0088E0] focus:outline-none" />
        </div>
        <button type="submit" disabled={busy} className="rounded-lg bg-[#0088E0] px-2.5 py-1.5 text-xs font-bold text-white disabled:opacity-50">Chat</button>
      </form>
      {error && <div className="px-2"><InlineError message={error} /></div>}

      {requests.length > 0 && (
        <div>
          <h4 className="px-3 text-[10px] font-black uppercase tracking-wider text-amber-600">Message requests</h4>
          <ul className="mt-1 space-y-0.5">
            {requests.map((c) => (
              <li key={c.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white">
                <button type="button" onClick={() => onOpen(c)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                  <Avatar profile={c.other} size="sm" />
                  <span className="truncate text-sm font-bold text-slate-700">{displayName(c.other)}</span>
                </button>
                <RequestActions conversation={c} onDone={onChanged} onError={setError} />
              </li>
            ))}
          </ul>
        </div>
      )}

      <ul className="space-y-0.5" aria-label="Direct messages">
        {others.length === 0 && <li className="px-3 text-xs text-slate-400">No conversations yet.</li>}
        {others.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => onOpen(c)}
              aria-current={activeId === c.id ? 'page' : undefined}
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left ${activeId === c.id ? 'bg-sky-100' : 'hover:bg-white'}`}
            >
              <Avatar profile={c.other} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-slate-700">{displayName(c.other)}</span>
                {c.status !== 'accepted' && <span className="block text-[10px] text-slate-400">{c.status === 'pending' ? 'Request sent' : 'Declined'}</span>}
              </span>
              {c.unread_count > 0 && <span className="rounded-full bg-[#0088E0] px-1.5 text-[10px] font-black text-white">{c.unread_count > 99 ? '99+' : c.unread_count}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};

const RequestActions: React.FC<{ conversation: DirectConversation; onDone: () => void; onError: (m: string) => void }> = ({ conversation, onDone, onError }) => {
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      onDone();
    } catch (e) {
      onError(toCommunityError(e).message);
    }
  };
  return (
    <span className="flex gap-0.5">
      <button type="button" title="Accept" aria-label="Accept request" onClick={() => run(() => api.respondDirectRequest(conversation.id, true))} className="rounded p-1 text-emerald-600 hover:bg-emerald-50"><Check size={14} /></button>
      <button type="button" title="Decline" aria-label="Decline request" onClick={() => run(() => api.respondDirectRequest(conversation.id, false))} className="rounded p-1 text-slate-500 hover:bg-slate-100"><X size={14} /></button>
    </span>
  );
};

/** Header actions for an open DM: accept/decline, block/unblock, report. */
export const DirectHeaderActions: React.FC<{ conversation: DirectConversation; onChanged: () => void }> = ({ conversation, onChanged }) => {
  const [error, setError] = useState('');
  const [reporting, setReporting] = useState(false);
  const [details, setDetails] = useState('');
  const run = async (fn: () => Promise<unknown>) => {
    setError('');
    try {
      await fn();
      onChanged();
    } catch (e) {
      setError(toCommunityError(e).message);
    }
  };
  return (
    <div className="flex items-center gap-1">
      {conversation.status === 'pending' && !conversation.requested_by_me && (
        <>
          <button type="button" onClick={() => run(() => api.respondDirectRequest(conversation.id, true))} className="rounded-lg bg-emerald-600 px-2 py-1 text-xs font-bold text-white">Accept</button>
          <button type="button" onClick={() => run(() => api.respondDirectRequest(conversation.id, false))} className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-bold text-slate-600">Decline</button>
        </>
      )}
      <button
        type="button"
        onClick={() => run(() => api.setUserBlock(conversation.other.user_id, !conversation.i_blocked))}
        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-bold text-slate-600 hover:border-red-300 hover:text-red-600"
      >
        <Ban size={12} /> {conversation.i_blocked ? 'Unblock' : 'Block'}
      </button>
      <button type="button" onClick={() => setReporting((r) => !r)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-bold text-slate-600" aria-expanded={reporting}>
        <Flag size={12} /> Report
      </button>
      {reporting && (
        <form
          className="absolute right-4 top-14 z-20 w-64 space-y-2 rounded-xl border border-slate-200 bg-white p-3 shadow-lg"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => api.reportUser(conversation.other.user_id, 'harassment', details.trim() || null, null)).then(() => setReporting(false));
          }}
        >
          <p className="text-xs font-bold text-slate-700">Report {displayName(conversation.other)} to Teklozy moderators</p>
          <textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} rows={3} className="w-full rounded-lg border border-slate-200 p-2 text-xs" placeholder="What happened?" aria-label="Report details" />
          <button type="submit" className="w-full rounded-lg bg-red-600 py-1.5 text-xs font-bold text-white">Send report</button>
        </form>
      )}
      {error && <span className="text-[11px] text-red-600" role="alert">{error}</span>}
    </div>
  );
};
