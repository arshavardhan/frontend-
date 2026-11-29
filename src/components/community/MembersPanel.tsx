import React, { useEffect, useState } from 'react';
import { MessageCircle, Shield, X } from 'lucide-react';
import * as api from '../../lib/community/api';
import { toCommunityError } from '../../lib/community/errors';
import type { PublicProfile } from '../../lib/community/types';
import { Avatar, InlineError, displayName } from './ui';

interface Props {
  channelId: string;
  meId: string;
  onClose: () => void;
  onMessageUser: (profile: PublicProfile) => void;
}

const PRESENCE_INTERVAL_MS = 30000;

// Member list with presence scoped to the open channel only (no global presence).
export const MembersPanel: React.FC<Props> = ({ channelId, meId, onClose, onMessageUser }) => {
  const [members, setMembers] = useState<Array<PublicProfile & { role: string }>>([]);
  const [online, setOnline] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<(PublicProfile & { role: string }) | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError('');
    api
      .listChannelMembers(channelId)
      .then((rows) => !cancelled && setMembers(rows))
      .catch((e) => !cancelled && setError(toCommunityError(e).message));
    return () => {
      cancelled = true;
    };
  }, [channelId]);

  // Heartbeat + presence poll only while this tab is visible.
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      if (document.visibilityState !== 'visible') return;
      await api.presenceHeartbeat(channelId).catch(() => undefined);
      const ids = await api.listChannelPresence(channelId).catch(() => null);
      if (!cancelled && ids) setOnline(new Set(ids));
    };
    void tick();
    const timer = setInterval(tick, PRESENCE_INTERVAL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [channelId]);

  const sorted = [...members].sort((a, b) => Number(online.has(b.user_id)) - Number(online.has(a.user_id)));

  return (
    <aside className="flex w-full flex-col border-l border-slate-100 bg-slate-50/60 lg:w-64" aria-label="Channel members">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
        <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">Members · {members.length}</h3>
        <button type="button" onClick={onClose} aria-label="Close member list" className="rounded p-1 text-slate-500 hover:bg-slate-100"><X size={16} /></button>
      </div>
      {error && <div className="p-3"><InlineError message={error} /></div>}
      <ul className="flex-1 overflow-y-auto p-2 space-y-0.5">
        {sorted.map((m) => (
          <li key={m.user_id}>
            <button type="button" onClick={() => setSelected(m)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-white">
              <Avatar profile={m} size="sm" online={online.has(m.user_id)} />
              <span className="min-w-0 flex-1 truncate text-sm font-bold text-slate-700">{displayName(m)}</span>
              {m.role !== 'member' && <Shield size={12} className="text-[#0088E0]" aria-label={m.role} />}
            </button>
          </li>
        ))}
      </ul>
      {selected && (
        <div className="border-t border-slate-200 bg-white p-4 space-y-2" aria-label="Member profile">
          <div className="flex items-center gap-3">
            <Avatar profile={selected} size="lg" online={online.has(selected.user_id)} />
            <div className="min-w-0">
              <p className="truncate font-black text-[#10233F]">{displayName(selected)}</p>
              <p className="truncate text-xs text-slate-500">@{selected.username} · {selected.role}</p>
            </div>
          </div>
          {selected.user_id !== meId && (
            <button type="button" onClick={() => onMessageUser(selected)} className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-sky-200 py-2 text-xs font-bold text-[#0088E0] hover:bg-sky-50">
              <MessageCircle size={14} /> Message
            </button>
          )}
        </div>
      )}
    </aside>
  );
};
