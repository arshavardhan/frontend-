import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Search } from 'lucide-react';
import {
  getGrievanceStatus,
  listGrievanceCategories,
  submitGrievance,
  toPrivacyError,
  type GrievanceAck,
  type GrievanceCategory,
  type GrievanceStatus,
} from '../../lib/privacyService';

// Used only if the category list cannot be loaded; mirrors migration 0009.
const FALLBACK_CATEGORIES: GrievanceCategory[] = [
  { key: 'ncii', label: 'Intimate or sexual images of you (or someone you act for), including morphed or AI-made images', acknowledge_hours: 24, resolve_hours: 2, priority: 'urgent', requires_subject_attestation: true },
  { key: 'impersonation', label: 'Impersonation of you (or someone you act for) in electronic form', acknowledge_hours: 24, resolve_hours: 2, priority: 'urgent', requires_subject_attestation: true },
  { key: 'csam', label: 'Child sexual abuse material', acknowledge_hours: 24, resolve_hours: 36, priority: 'urgent', internal_target_hours: 2 },
  { key: 'harassment', label: 'Harassment, threats or hate', acknowledge_hours: 24, resolve_hours: 36, priority: 'high' },
  { key: 'doxxing', label: "Sharing someone's private information (doxxing)", acknowledge_hours: 24, resolve_hours: 36, priority: 'high' },
  { key: 'unlawful_content', label: 'Other potentially unlawful content, including impersonation of someone else', acknowledge_hours: 24, resolve_hours: 36, priority: 'high' },
  { key: 'synthetic_media', label: 'Deceptive synthetic or AI-generated media', acknowledge_hours: 24, resolve_hours: 36, priority: 'high' },
  { key: 'copyright', label: 'Copyright, trademark or patent complaint', acknowledge_hours: 24, resolve_hours: 168, priority: 'normal' },
  { key: 'privacy', label: 'Privacy or personal-data grievance', acknowledge_hours: 24, resolve_hours: 168, priority: 'normal' },
  { key: 'account', label: 'Account, membership or moderation complaint, including appeals', acknowledge_hours: 24, resolve_hours: 168, priority: 'normal' },
  { key: 'parental_request', label: 'Request from a parent or guardian', acknowledge_hours: 24, resolve_hours: 168, priority: 'high' },
  { key: 'other', label: 'Something else', acknowledge_hours: 24, resolve_hours: 168, priority: 'normal' },
];

const formatDue = (hours: number) => (hours < 48 ? `${hours} hour${hours === 1 ? '' : 's'}` : `${Math.round(hours / 24)} days`);
const fmt = (iso: string) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export const GrievanceForm: React.FC<{ signedIn: boolean; defaultEmail?: string | null; prefillMessageId?: string | null }> = ({ signedIn, defaultEmail, prefillMessageId }) => {
  const [categories, setCategories] = useState<GrievanceCategory[]>(FALLBACK_CATEGORIES);
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState(defaultEmail ?? '');
  const [attested, setAttested] = useState(false);
  const [appealRef, setAppealRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ack, setAck] = useState<GrievanceAck | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    listGrievanceCategories().then((rows) => rows.length && setCategories(rows)).catch(() => undefined);
  }, []);

  const selected = categories.find((c) => c.key === category);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (!category) return setError('Choose what your complaint is about.');
    if (description.trim().length < 10) return setError('Describe the problem in at least 10 characters.');
    if (!signedIn && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return setError('Enter an e-mail address so we can reply.');
    if (selected?.requires_subject_attestation && !attested) return setError('Confirm that the content shows you, or someone you are acting for.');
    setBusy(true);
    try {
      const result = await submitGrievance({
        category,
        description: description.trim(),
        messageId: prefillMessageId ?? null,
        contentLocation: location.trim() || null,
        subjectUsername: username.trim().replace(/^@/, '') || null,
        reporterName: name.trim() || null,
        reporterEmail: signedIn ? null : email.trim(),
        subjectAttested: attested,
        appealReference: category === 'account' && appealRef.trim() ? appealRef.trim() : null,
      });
      setAck(result);
    } catch (e) {
      setError(toPrivacyError(e).message);
    } finally {
      setBusy(false);
    }
  };

  if (ack) {
    return (
      <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 space-y-3">
        <p className="flex items-center gap-2 font-black text-emerald-900"><CheckCircle2 size={18} /> Complaint received</p>
        <p className="text-sm text-emerald-900">
          Reference <strong className="font-mono">{ack.reference}</strong>. We aim to act by {fmt(ack.resolve_due_at)}.
          {ack.hidden_pending_review && ' The message you reported has been hidden while a person reviews it.'}
        </p>
        <div className="rounded-xl bg-white border border-emerald-200 p-3 text-sm">
          <p className="font-bold text-emerald-950">Your tracking code (shown only once)</p>
          <p className="font-mono text-xs break-all mt-1" data-testid="tracking-token">{ack.tracking_token}</p>
          <p className="text-xs text-emerald-900 mt-1">
            Keep it private. You need the reference and this code to check progress{signedIn ? ' if you are not signed in' : ''}. We cannot show it again.
          </p>
          <button type="button" onClick={() => { void navigator.clipboard?.writeText(`${ack.reference} ${ack.tracking_token}`); setCopied(true); }}
            className="mt-2 text-xs font-bold text-emerald-900 underline">{copied ? 'Copied' : 'Copy reference and code'}</button>
        </div>
        <p className="text-xs text-emerald-800">If someone is in immediate danger, call 112. For crimes you can also report at cybercrime.gov.in or call 1930.</p>
        <button type="button" onClick={() => { setAck(null); setDescription(''); setLocation(''); setUsername(''); setCategory(''); setAttested(false); setCopied(false); }} className="text-sm font-bold text-emerald-900 underline">
          File another complaint
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 space-y-4" aria-labelledby="grievance-form-title" noValidate>
      <h3 id="grievance-form-title" className="text-lg font-black text-[#10233F]">File a complaint</h3>
      <div>
        <label htmlFor="g-category" className="block text-xs font-bold text-slate-600 mb-1">What is it about?</label>
        <select id="g-category" value={category} onChange={(e) => setCategory(e.target.value)} required className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm bg-white">
          <option value="">Choose a category…</option>
          {categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
        {selected && (
          <p className="mt-1 text-xs text-slate-500">
            {selected.resolve_hours <= 2
              ? `We must act within ${formatDue(selected.resolve_hours)} of receiving your complaint.`
              : `Acknowledged within ${formatDue(selected.acknowledge_hours)}; resolved within ${formatDue(selected.resolve_hours)}.`}
            {selected.internal_target_hours ? ` We aim to act within ${formatDue(selected.internal_target_hours)}.` : ''}
            {selected.key === 'csam' && ' Do not download, copy or forward the material — just tell us where it is.'}
          </p>
        )}
        {selected?.requires_subject_attestation && (
          <label className="mt-2 flex items-start gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={attested} onChange={(e) => setAttested(e.target.checked)} className="mt-0.5 h-4 w-4" />
            <span>The content shows me, or a person I am authorised to act for. (False reports can lead to action on your account.)</span>
          </label>
        )}
        {signedIn && category === 'account' && (
          <div className="mt-2">
            <label htmlFor="g-appeal" className="block text-xs font-bold text-slate-600 mb-1">Appealing a decision? Reference (optional)</label>
            <input id="g-appeal" value={appealRef} onChange={(e) => setAppealRef(e.target.value)} maxLength={30} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono" placeholder="GRV-2026-…" />
          </div>
        )}
      </div>
      <div>
        <label htmlFor="g-description" className="block text-xs font-bold text-slate-600 mb-1">What happened?</label>
        <textarea id="g-description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} rows={5} required
          className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" placeholder="Describe the problem and what you would like us to do. Do not include passwords." />
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="g-location" className="block text-xs font-bold text-slate-600 mb-1">Where is it? (optional)</label>
          <input id="g-location" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={500} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" placeholder="Club, channel, link or date" />
        </div>
        <div>
          <label htmlFor="g-username" className="block text-xs font-bold text-slate-600 mb-1">Username involved (optional)</label>
          <input id="g-username" value={username} onChange={(e) => setUsername(e.target.value)} maxLength={25} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" placeholder="@username" />
        </div>
      </div>
      {!signedIn && (
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="g-name" className="block text-xs font-bold text-slate-600 mb-1">Your name (optional)</label>
            <input id="g-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" autoComplete="name" />
          </div>
          <div>
            <label htmlFor="g-email" className="block text-xs font-bold text-slate-600 mb-1">Your e-mail (for our reply)</label>
            <input id="g-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} required className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" autoComplete="email" />
          </div>
        </div>
      )}
      <p className="text-xs text-slate-500">
        We use these details only to handle your complaint, and keep the case record for the period in our Privacy Policy. A person reviews every complaint.
      </p>
      {error && <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-100 rounded-xl px-3 py-2">{error}</p>}
      <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-full bg-[#0088E0] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">
        {busy && <Loader2 size={16} className="animate-spin" />} Submit complaint
      </button>
    </form>
  );
};

export const GrievanceLookup: React.FC<{ signedIn: boolean }> = ({ signedIn }) => {
  const [reference, setReference] = useState('');
  const [token, setToken] = useState('');
  const [result, setResult] = useState<GrievanceStatus | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const lookup = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      setResult(await getGrievanceStatus(reference.trim(), token.trim() || null));
    } catch (e) {
      setError(toPrivacyError(e).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={lookup} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 space-y-3" aria-labelledby="grievance-lookup-title">
      <h3 id="grievance-lookup-title" className="text-lg font-black text-[#10233F]">Check a complaint</h3>
      <div className="flex flex-col sm:flex-row gap-2">
        <label className="sr-only" htmlFor="g-ref">Reference</label>
        <input id="g-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="GRV-2026-XXXXXXXX" className="flex-1 rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-mono" />
        <label className="sr-only" htmlFor="g-ref-token">Tracking code</label>
        <input id="g-ref-token" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false}
          placeholder={signedIn ? 'Tracking code (not needed for your own complaints)' : 'Tracking code'} className="flex-[2] rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-mono" />
        <button type="submit" disabled={busy || !reference.trim()} className="inline-flex items-center justify-center gap-2 rounded-full border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 disabled:opacity-50">
          <Search size={15} /> Check
        </button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {result === null && <p className="text-sm text-slate-600">No complaint matches that reference and tracking code.</p>}
      {result && (
        <div className="text-sm text-slate-700 space-y-1" aria-live="polite">
          <p><strong>Status:</strong> {result.status.replace(/_/g, ' ')}</p>
          <p><strong>Filed:</strong> {fmt(result.created_at)} · <strong>Target:</strong> {fmt(result.resolve_due_at)}</p>
          {result.decision_note && <p><strong>Outcome:</strong> {result.decision_note}</p>}
          <ul className="list-disc pl-5 text-slate-500">
            {result.events.map((e, i) => <li key={i}>{fmt(e.at)} — {e.note ?? e.event.replace(/_/g, ' ')}</li>)}
          </ul>
        </div>
      )}
    </form>
  );
};
