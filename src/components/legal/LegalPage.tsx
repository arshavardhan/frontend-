import React, { useEffect, useState } from 'react';
import { ArrowLeft, FileText, Printer } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import { getCurrentUser, isSupabaseConfigured, onAuthChange } from '../../lib/supabase';
import { POLICY_DOCUMENTS, policyBySlug } from '../../legal/documents';
import type { LegalView } from '../../legal/routes';
import { POLICY_PUBLICATION } from '../../legal/operator';
import { PolicyBody } from './PolicyText';
import { GrievanceForm, GrievanceLookup } from './GrievanceForm';
import { PrivacyCenter, PrivacyCenterHeader } from './PrivacyCenter';
import { GrievanceDesk } from './GrievanceDesk';


function DraftBanner({ version, effectiveDate }: { version: string; effectiveDate: string | null }) {
  if (POLICY_PUBLICATION.legallyReviewed && effectiveDate) {
    return <p className="text-sm text-slate-500">Version {version} · Effective {new Date(effectiveDate).toLocaleDateString('en-IN', { dateStyle: 'long' })}</p>;
  }
  return (
    <div role="note" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <strong>Draft version {version} — not yet in effect.</strong> This text is pending legal review. Items marked
      “to be confirmed” have not been decided yet.
    </div>
  );
}

function useSignedInUser() {
  const [user, setUser] = useState<User | null | undefined>(isSupabaseConfigured ? undefined : null);
  useEffect(() => {
    if (!isSupabaseConfigured) return undefined;
    let active = true;
    getCurrentUser().then((u) => active && setUser(u)).catch(() => active && setUser(null));
    const off = onAuthChange(() => { getCurrentUser().then((u) => active && setUser(u)).catch(() => undefined); });
    return () => { active = false; off(); };
  }, []);
  return user;
}

const LegalPage: React.FC<{ view: LegalView; onNavigateHome: () => void; onOpenLogin: () => void }> = ({ view, onNavigateHome, onOpenLogin }) => {
  const user = useSignedInUser();
  const doc = view === 'privacy_center' || view === 'grievance_desk' ? null : policyBySlug(view);
  const title = doc?.title ?? (view === 'privacy_center' ? 'Privacy Center' : 'Grievance desk');

  useEffect(() => {
    const previous = document.title;
    document.title = `${title} · Teklozy`;
    return () => { document.title = previous; };
  }, [title]);

  const signInPrompt = (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-700 space-y-3">
      <p>Sign in to manage your privacy settings. Requests are tied to your account so nobody else can make them for you.</p>
      <button type="button" onClick={onOpenLogin} className="rounded-full bg-[#0088E0] px-4 py-2 font-bold text-white">Sign in</button>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F7F7F2] text-[#1A1A1A] font-manrope">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <button type="button" onClick={onNavigateHome} className="inline-flex items-center gap-2 text-sm font-bold text-[#10233F]">
            <ArrowLeft size={16} /> Teklozy
          </button>
          {doc && (
            <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600">
              <Printer size={14} /> Print / save PDF
            </button>
          )}
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-6 px-4 py-6 sm:py-10 lg:grid-cols-[230px_minmax(0,1fr)]">
        <nav aria-label="Policies and privacy tools" className="print:hidden">
          <ul className="flex gap-2 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible lg:pb-0 text-sm">
            {POLICY_DOCUMENTS.map((d) => (
              <li key={d.slug} className="shrink-0">
                <a href={d.hash} aria-current={view === d.slug ? 'page' : undefined}
                  className={`flex items-center gap-2 rounded-xl px-3 py-2 font-semibold whitespace-nowrap ${view === d.slug ? 'bg-[#10233F] text-white' : 'text-slate-600 hover:bg-white'}`}>
                  <FileText size={14} className="shrink-0" /> {d.shortTitle}
                </a>
              </li>
            ))}
            <li className="shrink-0 lg:mt-3">
              <a href="#privacy-center" aria-current={view === 'privacy_center' ? 'page' : undefined}
                className={`block rounded-xl px-3 py-2 font-bold whitespace-nowrap ${view === 'privacy_center' ? 'bg-[#0088E0] text-white' : 'text-[#0077CC] hover:bg-white'}`}>
                Privacy Center
              </a>
            </li>
          </ul>
        </nav>

        <main id="main" className="min-w-0 space-y-6">
          <div className="space-y-3">
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-[#10233F]">{title}</h1>
            {doc && <p className="text-slate-600">{doc.summary}</p>}
            {doc && <DraftBanner version={doc.version} effectiveDate={doc.effectiveDate} />}
          </div>

          {doc && <PolicyBody doc={doc} />}

          {view === 'grievance' && (
            <div className="space-y-4">
              <GrievanceForm signedIn={Boolean(user)} />
              <GrievanceLookup signedIn={Boolean(user)} />
            </div>
          )}

          {view === 'privacy_rights' && (
            <p><a href="#privacy-center" className="inline-block rounded-full bg-[#0088E0] px-5 py-2.5 text-sm font-bold text-white">Open the Privacy Center</a></p>
          )}

          {view === 'privacy_center' && (
            user === undefined ? <p className="text-sm text-slate-500">Checking your session…</p>
              : user ? (<><PrivacyCenterHeader /><PrivacyCenter userId={user.id} /></>)
              : signInPrompt
          )}

          {view === 'grievance_desk' && (user ? <GrievanceDesk /> : user === null ? signInPrompt : null)}

          {doc && (
            <footer className="border-t border-slate-200 pt-4 text-xs text-slate-500">
              Earlier versions of this document are kept and available on request. Version {doc.version}.
            </footer>
          )}
        </main>
      </div>
    </div>
  );
};

export default LegalPage;
