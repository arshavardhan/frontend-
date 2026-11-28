import React from 'react';
import { AlertCircle, CloudOff, Loader2, ShieldAlert, Wifi } from 'lucide-react';
import type { PublicProfile } from '../../lib/community/types';
import type { ConnectionStatus } from '../../lib/community/realtime';

const AVATAR_COLORS: Record<string, string> = {
  sky: 'bg-sky-100 text-sky-800',
  violet: 'bg-violet-100 text-violet-800',
  emerald: 'bg-emerald-100 text-emerald-800',
  amber: 'bg-amber-100 text-amber-800',
  rose: 'bg-rose-100 text-rose-800',
  slate: 'bg-slate-200 text-slate-700',
  indigo: 'bg-indigo-100 text-indigo-800',
  teal: 'bg-teal-100 text-teal-800',
};
export const AVATAR_COLOR_KEYS = Object.keys(AVATAR_COLORS);

export function displayName(profile?: PublicProfile | null): string {
  if (!profile?.username) return 'Former member';
  return profile.display_name || profile.username;
}

export const Avatar: React.FC<{ profile?: PublicProfile | null; size?: 'sm' | 'md' | 'lg'; online?: boolean }> = ({ profile, size = 'md', online }) => {
  const dims = size === 'sm' ? 'w-7 h-7 text-[11px]' : size === 'lg' ? 'w-12 h-12 text-base' : 'w-9 h-9 text-sm';
  const label = (profile?.display_name || profile?.username || '?').trim().slice(0, 1).toUpperCase();
  return (
    <span className={`relative inline-flex shrink-0 items-center justify-center rounded-full font-black ${dims} ${AVATAR_COLORS[profile?.avatar_color || 'slate'] || AVATAR_COLORS.slate}`} aria-hidden="true">
      {label}
      {online !== undefined && (
        <span className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white ${online ? 'bg-emerald-500' : 'bg-slate-300'}`} />
      )}
    </span>
  );
};

const URL_PATTERN = /(https?:\/\/[^\s<>"')\]]+)/g;
const MENTION_PATTERN = /(^|[^A-Za-z0-9_])@([A-Za-z0-9_]{3,24})/g;

/**
 * Renders user text safely: React escapes everything, http(s) links become
 * rel="noopener noreferrer nofollow ugc" anchors, and @mentions are highlighted
 * only when the server bound them to a user UUID. No HTML is ever injected.
 */
export const SafeText: React.FC<{ text: string; mentionedUsernames: Set<string>; myUsername?: string | null }> = ({ text, mentionedUsernames, myUsername }) => {
  const parts: React.ReactNode[] = [];
  text.split(URL_PATTERN).forEach((chunk, i) => {
    if (i % 2 === 1) {
      const href = chunk.replace(/[.,;:!?]+$/, '');
      const trailing = chunk.slice(href.length);
      parts.push(
        <a key={`u${i}`} href={href} target="_blank" rel="noopener noreferrer nofollow ugc" className="text-[#0088E0] underline break-all">
          {href}
        </a>,
      );
      if (trailing) parts.push(trailing);
      return;
    }
    let last = 0;
    chunk.replace(MENTION_PATTERN, (match, lead: string, name: string, offset: number) => {
      const lower = name.toLowerCase();
      if (!mentionedUsernames.has(lower)) return match;
      parts.push(chunk.slice(last, offset + lead.length));
      parts.push(
        <span key={`m${i}-${offset}`} className={`rounded px-0.5 font-bold ${lower === myUsername ? 'bg-amber-100 text-amber-900' : 'bg-sky-100 text-[#0077CC]'}`}>
          @{name}
        </span>,
      );
      last = offset + match.length;
      return match;
    });
    parts.push(chunk.slice(last));
  });
  return <span className="whitespace-pre-wrap break-words">{parts}</span>;
};

export const ConnectionBadge: React.FC<{ status: ConnectionStatus }> = ({ status }) => {
  if (status === 'live') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700" title="Live updates connected">
        <Wifi size={12} /> Live
      </span>
    );
  }
  const label = status === 'offline' ? 'Offline' : status === 'revoked' ? 'Access removed' : status === 'reconnecting' ? 'Reconnecting…' : 'Connecting…';
  return (
    <span role="status" className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700">
      {status === 'offline' ? <CloudOff size={12} /> : status === 'revoked' ? <ShieldAlert size={12} /> : <Loader2 size={12} className="animate-spin" />}
      {label}
    </span>
  );
};

export const InlineError: React.FC<{ message: string; onRetry?: () => void }> = ({ message, onRetry }) => (
  <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
    <AlertCircle size={14} className="mt-0.5 shrink-0" />
    <span className="flex-1">{message}</span>
    {onRetry && (
      <button type="button" onClick={onRetry} className="font-bold underline">
        Retry
      </button>
    )}
  </div>
);

export const CenteredState: React.FC<{ title: string; body?: React.ReactNode; action?: React.ReactNode; icon?: React.ReactNode }> = ({ title, body, action, icon }) => (
  <div className="flex flex-1 items-center justify-center p-8">
    <div className="max-w-md text-center space-y-3">
      {icon && <div className="mx-auto w-12 h-12 rounded-full bg-sky-50 text-[#0088E0] flex items-center justify-center">{icon}</div>}
      <h2 className="text-lg font-black text-[#10233F]">{title}</h2>
      {body && <div className="text-sm text-slate-500 leading-relaxed">{body}</div>}
      {action}
    </div>
  </div>
);

export function formatTime(iso: string): string {
  const d = new Date(iso);
  const sameDay = new Date().toDateString() === d.toDateString();
  return sameDay
    ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
