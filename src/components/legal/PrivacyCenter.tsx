import React, { useCallback, useEffect, useState } from 'react';
import { Download, Loader2, ShieldCheck, Trash2 } from 'lucide-react';
import { requireSupabase } from '../../lib/supabase';
import * as privacy from '../../lib/privacyService';
import type { ConsentState, Eligibility, PolicyStatus, PrivacyRequest } from '../../lib/privacyService';
import { policyBySlug, type PolicySlug } from '../../legal/documents';

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

function Card({ title, id, children, description }: { title: string; id: string; description?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 space-y-3">
      <div>
        <h2 id={id} className="text-lg font-black text-[#10233F]">{title}</h2>
        {description && <p className="text-sm text-slate-500 mt-0.5">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const run = useCallback(async (fn: () => Promise<unknown>, success = '') => {
    setBusy(true);
    setError('');
    setDone('');
    try {
      await fn();
      setDone(success);
      return true;
    } catch (e) {
      setError(privacy.toPrivacyError(e).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  const feedback = (
    <>
      {error && <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-100 rounded-xl px-3 py-2">{error}</p>}
      {done && <p role="status" className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-100 rounded-xl px-3 py-2">{done}</p>}
    </>
  );
  return { busy, run, feedback };
}

export const PrivacyCenter: React.FC<{ userId: string }> = ({ userId }) => {
  const [policies, setPolicies] = useState<PolicyStatus | null>(null);
  const [consents, setConsents] = useState<ConsentState[]>([]);
  const [eligibility, setEligibility] = useState<Eligibility | null>(null);
  const [requests, setRequests] = useState<PrivacyRequest[]>([]);
  const [loadError, setLoadError] = useState('');

  const reload = useCallback(async () => {
    try {
      const [p, c, e, r] = await Promise.all([privacy.getPolicyStatus(), privacy.getConsents(), privacy.getEligibility(), privacy.listMyRequests()]);
      setPolicies(p);
      setConsents(c);
      setEligibility(e);
      setRequests(r);
      setLoadError('');
    } catch (err) {
      setLoadError(privacy.toPrivacyError(err).message);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  if (loadError) {
    return <p role="alert" className="rounded-2xl border border-red-100 bg-red-50 p-4 text-sm text-red-800">{loadError}</p>;
  }
  if (!policies || !eligibility) {
    return <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" /> Loading your privacy settings…</p>;
  }

  const openErasure = requests.find((r) => r.request_type === 'erasure' && ['submitted', 'scheduled', 'in_progress'].includes(r.status));

  return (
    <div className="space-y-5">
      <PoliciesCard status={policies} onChange={setPolicies} />
      <ConsentsCard consents={consents} onChange={setConsents} />
      <EligibilityCard eligibility={eligibility} onChange={reload} />
      <DetailsCard userId={userId} />
      <ExportCard />
      <RequestsCard requests={requests} onChange={reload} />
      <NomineeCard />
      <DeletionCard openRequest={openErasure ?? null} onChange={reload} />
    </div>
  );
};

function PoliciesCard({ status, onChange }: { status: PolicyStatus; onChange: (s: PolicyStatus) => void }) {
  const { busy, run, feedback } = useAction();
  const pending = status.policies.filter((p) => p.requires_acceptance && !p.accepted_current);
  return (
    <Card id="pc-policies" title="Policies you have accepted" description="Each policy has a version. We ask you to accept again only when a change is material.">
      <ul className="divide-y divide-slate-100 text-sm">
        {status.policies.map((p) => {
          const doc = policyBySlug(p.slug as PolicySlug);
          return (
            <li key={p.slug} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <a href={doc?.hash ?? '#privacy'} className="font-semibold text-[#0077CC] underline">{doc?.title ?? p.slug}</a>
              <span className="text-slate-500">
                v{p.current_version}
                {p.requires_acceptance ? (p.accepted_current ? ' · accepted' : ' · needs your acceptance') : ' · notice only'}
              </span>
            </li>
          );
        })}
      </ul>
      {pending.length > 0 && (
        <button type="button" disabled={busy} onClick={() => run(async () => onChange(await privacy.acceptPolicies(pending.map((p) => p.slug), 'settings')), 'Thank you — recorded.')}
          className="rounded-full bg-[#0088E0] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
          I have read and accept the updated {pending.map((p) => policyBySlug(p.slug as PolicySlug)?.shortTitle ?? p.slug).join(', ')}
        </button>
      )}
      {feedback}
    </Card>
  );
}

function ConsentsCard({ consents, onChange }: { consents: ConsentState[]; onChange: (c: ConsentState[]) => void }) {
  const { busy, run, feedback } = useAction();
  return (
    <Card id="pc-consents" title="Your consents" description="Switch each purpose on or off. Withdrawing is as easy as giving consent, and does not affect processing that already happened.">
      <ul className="space-y-3">
        {consents.map((c) => (
          <li key={c.purpose} className="rounded-xl border border-slate-100 p-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-bold text-sm text-[#10233F]">{c.title}</p>
                <p className="text-sm text-slate-600">{c.description}</p>
                {c.required_for && <p className="text-xs text-slate-500 mt-1">Needed for: {c.required_for}. Switching off stops that feature but nothing else.</p>}
              </div>
              <label className="inline-flex items-center gap-2 text-sm font-semibold shrink-0">
                <input type="checkbox" role="switch" aria-checked={c.granted} checked={c.granted} disabled={busy}
                  onChange={(e) => run(async () => onChange(await privacy.setConsent(c.purpose, e.target.checked, 'privacy_center')),
                    e.target.checked ? 'Consent recorded.' : 'Consent withdrawn.')}
                  className="h-5 w-5 accent-[#0088E0]" />
                {c.granted ? 'On' : 'Off'}
              </label>
            </div>
            {c.history.length > 0 && (
              <details className="mt-2 text-xs text-slate-500">
                <summary className="cursor-pointer">History</summary>
                <ul className="mt-1 space-y-0.5">
                  {c.history.map((h, i) => <li key={i}>{fmt(h.at)} — {h.action} (notice v{h.notice_version}, via {h.source.replace(/_/g, ' ')})</li>)}
                </ul>
              </details>
            )}
          </li>
        ))}
      </ul>
      {feedback}
    </Card>
  );
}

function EligibilityCard({ eligibility, onChange }: { eligibility: Eligibility; onChange: () => void }) {
  const { busy, run, feedback } = useAction();
  const [dob, setDob] = useState('');
  const [guardian, setGuardian] = useState({ name: '', email: '', relationship: 'parent' as 'parent' | 'lawful_guardian' });
  return (
    <Card id="pc-age" title="Age and eligibility">
      {eligibility.mode === 'not_configured' && (
        <p className="text-sm text-amber-900 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
          Teklozy has not yet published its eligibility policy, so new applications and community sign-ups are paused.
        </p>
      )}
      {eligibility.declared ? (
        <p className="text-sm text-slate-600">
          You have confirmed your date of birth{eligibility.is_minor ? ' (under 18)' : ''}. To correct it, file a correction request below.
        </p>
      ) : (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void run(async () => { await privacy.declareBirthDate(dob); onChange(); }, 'Saved.'); }}>
          <div>
            <label htmlFor="pc-dob" className="block text-xs font-bold text-slate-600 mb-1">Date of birth</label>
            <input id="pc-dob" type="date" required value={dob} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDob(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm" />
          </div>
          <button type="submit" disabled={busy || !dob} className="rounded-full bg-[#0088E0] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Confirm</button>
          <p className="basis-full text-xs text-slate-500">Used only to apply the age policy. It cannot be changed here once confirmed.</p>
        </form>
      )}
      {eligibility.denial === 'verified_parental_consent_required' && (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void run(async () => { await privacy.requestParentalConsent(guardian.name, guardian.email, guardian.relationship); onChange(); }, 'Request sent. A Teklozy privacy officer will verify your parent or guardian before your account is activated.'); }}>
          <p className="text-sm text-slate-700">
            Because you are under 18, a parent or lawful guardian must consent. We will contact them and verify that they are an adult; your own confirmation is not enough.
            {eligibility.parental_consent_status && <strong> Current status: {eligibility.parental_consent_status}.</strong>}
          </p>
          <div className="grid sm:grid-cols-3 gap-2">
            <input aria-label="Parent or guardian name" required placeholder="Parent or guardian name" value={guardian.name} onChange={(e) => setGuardian({ ...guardian, name: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2 text-sm" />
            <input aria-label="Parent or guardian e-mail" required type="email" placeholder="Their e-mail" value={guardian.email} onChange={(e) => setGuardian({ ...guardian, email: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2 text-sm" />
            <select aria-label="Relationship" value={guardian.relationship} onChange={(e) => setGuardian({ ...guardian, relationship: e.target.value as 'parent' | 'lawful_guardian' })} className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white">
              <option value="parent">Parent</option>
              <option value="lawful_guardian">Lawful guardian</option>
            </select>
          </div>
          <button type="submit" disabled={busy} className="rounded-full bg-[#0088E0] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Ask for consent</button>
        </form>
      )}
      {eligibility.denial === 'below_minimum_age' && <p className="text-sm text-slate-700">You do not meet the minimum age for Teklozy. You can delete your account below.</p>}
      {feedback}
    </Card>
  );
}

function DetailsCard({ userId }: { userId: string }) {
  const { busy, run, feedback } = useAction();
  const [fullName, setFullName] = useState('');
  const [institution, setInstitution] = useState('');
  useEffect(() => {
    requireSupabase().from('profiles').select('full_name, institution_name').eq('id', userId).maybeSingle()
      .then(({ data }) => { if (data) { setFullName(data.full_name ?? ''); setInstitution(data.institution_name ?? ''); } });
  }, [userId]);
  return (
    <Card id="pc-details" title="Correct your details" description="Your username cannot be changed. To correct anything else (such as application answers or your date of birth), file a correction request below.">
      <form className="grid sm:grid-cols-[1fr_1fr_auto] gap-2 items-end" onSubmit={(e) => { e.preventDefault(); void run(() => privacy.correctDetails(fullName, institution), 'Updated.'); }}>
        <div>
          <label htmlFor="pc-name" className="block text-xs font-bold text-slate-600 mb-1">Full name</label>
          <input id="pc-name" value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={120} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" autoComplete="name" />
        </div>
        <div>
          <label htmlFor="pc-inst" className="block text-xs font-bold text-slate-600 mb-1">College / institution</label>
          <input id="pc-inst" value={institution} onChange={(e) => setInstitution(e.target.value)} maxLength={200} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
        </div>
        <button type="submit" disabled={busy} className="rounded-full bg-[#0088E0] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Save</button>
      </form>
      {feedback}
    </Card>
  );
}

function ExportCard() {
  const { busy, run, feedback } = useAction();
  const download = () => run(async () => {
    const data = await privacy.exportMyData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `teklozy-my-data-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'Your download has started. Store the file safely — it contains your personal data.');
  return (
    <Card id="pc-export" title="Download your data" description="A machine-readable copy of the personal data about you. It does not include other people's messages or private details. Limited to a few downloads a day.">
      <button type="button" onClick={download} disabled={busy} className="inline-flex items-center gap-2 rounded-full border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700 disabled:opacity-50">
        {busy ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />} Download (JSON)
      </button>
      {feedback}
    </Card>
  );
}

const REQUEST_LABELS: Record<string, string> = {
  access: 'Information about how my data is used',
  correction: 'Correct my data',
  consent_help: 'Help with consent',
  nomination: 'Nomination',
  other: 'Other privacy question or complaint',
  erasure: 'Delete my account',
};

function RequestsCard({ requests, onChange }: { requests: PrivacyRequest[]; onChange: () => void }) {
  const { busy, run, feedback } = useAction();
  const [type, setType] = useState<'access' | 'correction' | 'consent_help' | 'other'>('correction');
  const [details, setDetails] = useState('');
  return (
    <Card id="pc-requests" title="Requests and questions" description="We aim to respond within 30 days and keep you updated here.">
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void run(async () => { await privacy.submitPrivacyRequest(type, details); setDetails(''); onChange(); }, 'Request filed.'); }}>
        <div className="grid sm:grid-cols-[220px_1fr] gap-2">
          <select aria-label="Request type" value={type} onChange={(e) => setType(e.target.value as typeof type)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white">
            {(['correction', 'access', 'consent_help', 'other'] as const).map((t) => <option key={t} value={t}>{REQUEST_LABELS[t]}</option>)}
          </select>
          <textarea aria-label="Details" value={details} onChange={(e) => setDetails(e.target.value)} maxLength={2000} rows={2} required className="rounded-xl border border-slate-200 px-3 py-2 text-sm" placeholder="Tell us what you need. Do not include passwords." />
        </div>
        <button type="submit" disabled={busy || details.trim().length < 3} className="rounded-full bg-[#0088E0] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Send request</button>
      </form>
      {requests.length > 0 && (
        <ul className="divide-y divide-slate-100 text-sm">
          {requests.map((r) => (
            <li key={r.id} className="py-2">
              <div className="flex flex-wrap justify-between gap-2">
                <span><span className="font-mono text-xs">{r.reference}</span> · {REQUEST_LABELS[r.request_type]}</span>
                <span className="font-semibold">{r.status.replace(/_/g, ' ')}</span>
              </div>
              <p className="text-xs text-slate-500">Filed {fmt(r.created_at)}{r.resolution ? ` · ${r.resolution}` : ''}</p>
            </li>
          ))}
        </ul>
      )}
      {feedback}
    </Card>
  );
}

function NomineeCard() {
  const { busy, run, feedback } = useAction();
  const [form, setForm] = useState({ name: '', relationship: '', email: '' });
  return (
    <Card id="pc-nominee" title="Nominate someone (optional)" description="A person who may exercise your privacy rights if you die or become unable to. Tell them you have nominated them.">
      <form className="grid sm:grid-cols-[1fr_1fr_1fr_auto] gap-2 items-end" onSubmit={(e) => { e.preventDefault(); void run(() => privacy.setNominee(form.name, form.relationship, form.email), 'Nominee saved.'); }}>
        <input aria-label="Nominee name" required placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2 text-sm" />
        <input aria-label="Relationship" required placeholder="Relationship" value={form.relationship} onChange={(e) => setForm({ ...form, relationship: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2 text-sm" />
        <input aria-label="Nominee e-mail" required type="email" placeholder="E-mail" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2 text-sm" />
        <button type="submit" disabled={busy} className="rounded-full bg-[#0088E0] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Save</button>
      </form>
      <button type="button" disabled={busy} onClick={() => run(() => privacy.setNominee(null, '', ''), 'Nominee removed.')} className="text-xs font-semibold text-slate-500 underline">Remove nominee</button>
      {feedback}
    </Card>
  );
}

function DeletionCard({ openRequest, onChange }: { openRequest: PrivacyRequest | null; onChange: () => void }) {
  const { busy, run, feedback } = useAction();
  const [confirm, setConfirm] = useState('');
  const [reason, setReason] = useState('');
  return (
    <Card id="pc-delete" title="Delete your account" description="Read what deletion does on the Privacy Rights page before you continue.">
      {openRequest ? (
        <div className="space-y-2 text-sm">
          <p className="text-slate-700">
            Deletion request <span className="font-mono">{openRequest.reference}</span> is <strong>{openRequest.status.replace(/_/g, ' ')}</strong>.
            {openRequest.scheduled_for && openRequest.status === 'scheduled' && ` It will run after ${fmt(openRequest.scheduled_for)}; you can cancel until then.`}
          </p>
          {['submitted', 'scheduled'].includes(openRequest.status) && (
            <button type="button" disabled={busy} onClick={() => run(async () => { await privacy.cancelRequest(openRequest.id); onChange(); }, 'Deletion cancelled.')}
              className="rounded-full border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700 disabled:opacity-50">Cancel deletion</button>
          )}
        </div>
      ) : (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void run(async () => { await privacy.requestErasure(reason.trim() || null); setConfirm(''); onChange(); }, 'Deletion scheduled.'); }}>
          <p className="text-sm text-slate-700">
            Your profile, applications, résumés and memberships will be deleted, and the text of your messages removed. Others' messages stay. There is a cancellation window before deletion runs, and some records are kept where the law requires.
            {' '}<a href="#privacy-rights" className="text-[#0077CC] underline">Details</a>
          </p>
          <textarea aria-label="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} rows={2} placeholder="Why are you leaving? (optional)" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
          <label htmlFor="pc-delete-confirm" className="block text-xs font-bold text-slate-600">Type DELETE to confirm</label>
          <div className="flex flex-wrap gap-2">
            <input id="pc-delete-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm" autoComplete="off" />
            <button type="submit" disabled={busy || confirm !== 'DELETE'} className="inline-flex items-center gap-2 rounded-full bg-red-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
              <Trash2 size={15} /> Schedule deletion
            </button>
          </div>
        </form>
      )}
      {feedback}
    </Card>
  );
}

export const PrivacyCenterHeader = () => (
  <p className="flex items-center gap-2 text-sm text-slate-600"><ShieldCheck size={16} className="text-emerald-600" /> Changes here are saved to your account immediately and recorded with a timestamp.</p>
);
