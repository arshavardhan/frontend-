import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import * as privacy from '../../lib/privacyService';
import { getCurrentUser } from '../../lib/supabase';
import type { GrievanceQueueItem } from '../../lib/privacyService';

const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const PRIORITY_STYLE: Record<string, string> = {
  urgent: 'bg-red-100 text-red-800',
  high: 'bg-amber-100 text-amber-900',
  normal: 'bg-slate-100 text-slate-700',
};

type CaseDetail = {
  id: string;
  reference: string;
  category: string;
  status: string;
  description: string;
  content_location: string | null;
  reporter_email: string | null;
  reporter_name: string | null;
  reporter: { username: string | null } | null;
  subject: { username: string | null } | null;
  message: { id: string; content: string | null; created_at: string; deleted_at: string | null; quarantined_at: string | null; is_direct_message: boolean } | null;
  evidence: Array<{ captured_at: string; reason: string; content: string | null; attachments: number }>;
  notifications: Array<{ kind: string; status: string; attempts: number; last_error: string | null }>;
  clock_started_at: string;
  target_due_at: string | null;
  authority_reference: string | null;
  legal_hold: boolean;
  resolve_due_at: string;
  decision: string | null;
  decision_public_note: string | null;
  events: Array<{ event: string; note: string | null; created_at: string; visible_to_reporter: boolean }>;
};

/**
 * Restricted case management for people with the handle_grievances permission.
 * The server enforces access; opening a case is recorded in the sensitive
 * access log. Nothing here sends content or reports outside Teklozy.
 */
export const GrievanceDesk: React.FC = () => {
  const [queue, setQueue] = useState<GrievanceQueueItem[] | null>(null);
  const [undelivered, setUndelivered] = useState(0);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<CaseDetail | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await privacy.listGrievanceCases(null);
      setQueue(res.cases);
      setUndelivered(res.undelivered_notifications);
      setError('');
    } catch (e) {
      setError(privacy.toPrivacyError(e).message);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const open = async (id: string) => {
    try {
      setSelected((await privacy.getGrievanceCase(id)) as unknown as CaseDetail);
    } catch (e) {
      setError(privacy.toPrivacyError(e).message);
    }
  };

  if (error && !queue) return <p role="alert" className="rounded-2xl border border-red-100 bg-red-50 p-4 text-sm text-red-800">{error}</p>;
  if (!queue) return <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" /> Loading cases…</p>;

  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-5">
      <section aria-labelledby="desk-queue" className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="desk-queue" className="text-lg font-black text-[#10233F]">Open cases ({queue.length})</h2>
          <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1 text-sm font-semibold text-slate-600"><RefreshCw size={14} /> Refresh</button>
        </div>
        {undelivered > 0 && (
          <p role="status" className="text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-100 rounded-lg px-2 py-1">
            {undelivered} notification{undelivered === 1 ? '' : 's'} could not be delivered. Complainants still see updates with their reference and tracking code.
          </p>
        )}
        {queue.length === 0 && <p className="text-sm text-slate-500">No open cases.</p>}
        <ul className="divide-y divide-slate-100">
          {queue.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => void open(c.id)} className={`w-full text-left py-2.5 px-1 rounded-lg hover:bg-slate-50 ${selected?.id === c.id ? 'bg-sky-50' : ''}`}>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase ${PRIORITY_STYLE[c.priority]}`}>{c.priority}</span>
                  <span className="font-mono text-xs">{c.reference}</span>
                  <span className="text-slate-600">{c.category.replace(/_/g, ' ')}</span>
                  {c.overdue && <span className="inline-flex items-center gap-1 text-xs font-bold text-red-700"><AlertTriangle size={12} /> overdue</span>}
                  {c.escalated && <span className="text-xs font-bold text-red-700">escalated</span>}
                  {c.is_appeal && <span className="text-xs font-bold text-violet-700">appeal</span>}
                  <span className="text-xs text-slate-500">{c.assigned_to_me ? 'mine' : c.assigned ? 'assigned' : 'unassigned'}</span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">{c.status.replace(/_/g, ' ')} · due {fmt(c.resolve_due_at)}</p>
              </button>
            </li>
          ))}
        </ul>
      </section>
      {selected ? <CaseEditor detail={selected} onSaved={async () => { await load(); await open(selected.id); }} /> : (
        <p className="rounded-2xl border border-dashed border-slate-200 p-6 text-sm text-slate-500">Select a case. Opening a case is logged.</p>
      )}
    </div>
  );
};

function CaseEditor({ detail, onSaved }: { detail: CaseDetail; onSaved: () => Promise<void> }) {
  const [status, setStatus] = useState<'in_review' | 'action_taken' | 'no_action' | 'escalated' | 'closed'>('in_review');
  const [note, setNote] = useState('');
  const [decision, setDecision] = useState('');
  const [publicNote, setPublicNote] = useState('');
  const [messageAction, setMessageAction] = useState<'' | 'remove' | 'restore'>('');
  const [tellReporter, setTellReporter] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const needsDecision = status === 'action_taken' || status === 'no_action';

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await privacy.updateGrievanceCase({
        id: detail.id, status, note, visibleToReporter: tellReporter, decision: decision || null,
        publicNote: publicNote || null, messageAction: messageAction || null,
      });
      setNote('');
      await onSaved();
    } catch (e) {
      setError(privacy.toPrivacyError(e).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="desk-case" className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
      <div>
        <h2 id="desk-case" className="text-lg font-black text-[#10233F]">Case {detail.reference}</h2>
        <p className="text-sm text-slate-500">
          {detail.category.replace(/_/g, ' ')} · {detail.status.replace(/_/g, ' ')} · clock started {fmt(detail.clock_started_at)} · statutory due {fmt(detail.resolve_due_at)}
          {detail.target_due_at && ` · internal target ${fmt(detail.target_due_at)}`}
        </p>
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={async () => {
              try {
                const me = await getCurrentUser();
                await privacy.assignGrievanceCase(detail.id, me?.id ?? null);
                await onSaved();
              } catch (e) {
                setError(privacy.toPrivacyError(e).message);
              }
            }}
            className="rounded-full border border-slate-200 px-3 py-1 text-xs font-bold text-slate-700">Assign to me</button>
        </div>
        {detail.legal_hold && <p className="mt-1 text-sm font-bold text-amber-900">A legal hold applies to the account involved. Do not delete records outside this workflow.</p>}
      </div>
      <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-slate-500">Reporter</dt><dd>{detail.reporter?.username ? `@${detail.reporter.username}` : detail.reporter_name || detail.reporter_email || 'Signed-in user (no username)'}</dd>
        <dt className="text-slate-500">About</dt><dd>{detail.subject?.username ? `@${detail.subject.username}` : '—'}</dd>
        <dt className="text-slate-500">Location</dt><dd className="break-words">{detail.content_location || '—'}</dd>
      </dl>
      <p className="text-sm whitespace-pre-wrap rounded-xl bg-slate-50 p-3">{detail.description}</p>
      {detail.message && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm space-y-1">
          <p className="text-xs font-bold text-amber-900">
            Reported {detail.message.is_direct_message ? 'direct message' : 'channel message'} · {fmt(detail.message.created_at)}
            {detail.message.quarantined_at && ' · hidden pending review'}
            {detail.message.deleted_at && ' · removed'}
          </p>
          {detail.category === 'csam' ? (
            <p className="text-amber-900">Content is not displayed for this category. Follow the CSAM runbook; do not copy or forward it.</p>
          ) : (
            <p className="whitespace-pre-wrap text-slate-800">{detail.message.content || '(no text)'}</p>
          )}
        </div>
      )}
      {detail.evidence.length > 0 && (
        <details className="rounded-xl border border-slate-200 p-3 text-sm">
          <summary className="cursor-pointer font-semibold">Preserved evidence ({detail.evidence.length}) — opening a case is logged</summary>
          <ul className="mt-2 space-y-2">
            {detail.evidence.map((e, i) => (
              <li key={i} className="text-xs text-slate-600">
                {fmt(e.captured_at)} · {e.reason.replace(/_/g, ' ')} · {e.attachments} attachment(s)
                {e.content !== null ? <p className="mt-1 whitespace-pre-wrap text-slate-800">{e.content}</p> : <p className="mt-1 italic">Content withheld for this category.</p>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {detail.notifications.some((n) => n.status !== 'sent') && (
        <p className="text-xs text-amber-900">Notification delivery: {detail.notifications.map((n) => `${n.kind.replace(/_/g, ' ')} – ${n.status}${n.last_error ? ` (${n.last_error})` : ''}`).join('; ')}</p>
      )}
      <form onSubmit={save} className="space-y-3">
        <div className="grid sm:grid-cols-2 gap-2">
          <label className="text-xs font-bold text-slate-600">New status
            <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white font-normal">
              <option value="in_review">In review</option>
              <option value="action_taken">Action taken</option>
              <option value="no_action">No action needed</option>
              <option value="escalated">Escalated</option>
              <option value="closed">Closed</option>
            </select>
          </label>
          {detail.message && (
            <label className="text-xs font-bold text-slate-600">Message action
              <select value={messageAction} onChange={(e) => setMessageAction(e.target.value as typeof messageAction)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white font-normal">
                <option value="">None</option>
                <option value="remove">Remove message</option>
                <option value="restore">Restore (un-hide)</option>
              </select>
            </label>
          )}
        </div>
        <label className="block text-xs font-bold text-slate-600">Internal note
          <textarea required value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={4000} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-normal" />
        </label>
        {needsDecision && (
          <>
            <label className="block text-xs font-bold text-slate-600">Decision and reason (internal, required)
              <textarea required value={decision} onChange={(e) => setDecision(e.target.value)} rows={2} maxLength={2000} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-normal" />
            </label>
            <label className="block text-xs font-bold text-slate-600">Message to the complainant
              <textarea value={publicNote} onChange={(e) => setPublicNote(e.target.value)} rows={2} maxLength={1000} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-normal" placeholder="What we did and how to appeal (Grievance Appellate Committee, 30 days)." />
            </label>
          </>
        )}
        <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={tellReporter} onChange={(e) => setTellReporter(e.target.checked)} /> Show this update to the complainant</label>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <button type="submit" disabled={busy} className="rounded-full bg-[#0088E0] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Save update</button>
      </form>
      <details className="text-xs text-slate-500">
        <summary className="cursor-pointer">Case history ({detail.events.length})</summary>
        <ul className="mt-1 space-y-0.5">
          {detail.events.map((e, i) => <li key={i}>{fmt(e.created_at)} — {e.event}{e.note ? `: ${e.note}` : ''}{e.visible_to_reporter ? ' (shared)' : ''}</li>)}
        </ul>
      </details>
    </section>
  );
}
