import React, { useEffect, useState } from 'react';
import { FileCheck2, X } from 'lucide-react';
import * as privacy from '../../lib/privacyService';
import type { PolicyStatus } from '../../lib/privacyService';

const LABELS: Record<string, { title: string; href: string }> = {
  terms: { title: 'Terms of Use', href: '#terms' },
  privacy: { title: 'Privacy Policy', href: '#privacy' },
  community_guidelines: { title: 'Community Guidelines', href: '#community-guidelines' },
};

/**
 * Shown above the community when a material policy change needs acceptance
 * (posting is blocked server-side until then; reading is not), or when the
 * quarterly reminder of the rules is due (IT Rules 2021 r.3(1)(c)).
 */
export const PolicyGate: React.FC = () => {
  const [status, setStatus] = useState<PolicyStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dismissedNotice, setDismissedNotice] = useState(false);

  useEffect(() => {
    privacy.getPolicyStatus().then(setStatus).catch(() => undefined);
  }, []);

  if (!status) return null;
  // Only Terms/Guidelines block posting; an updated Privacy notice is shown to read.
  const pending = status.policies.filter((p) => p.response_kind !== 'notice' && p.requires_acceptance && !p.accepted_current && LABELS[p.slug]);

  if (pending.length > 0) {
    return (
      <div role="region" aria-label="Updated policies" className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3">
          <FileCheck2 size={18} className="shrink-0" />
          <p className="flex-1 min-w-[220px]">
            We have updated{' '}
            {pending.map((p, i) => (
              <React.Fragment key={p.slug}>
                {i > 0 && (i === pending.length - 1 ? ' and ' : ', ')}
                <a href={LABELS[p.slug].href} target="_blank" rel="noopener" className="font-bold underline">{LABELS[p.slug].title}</a>
              </React.Fragment>
            ))}
            . Please review the changes.{pending.some((p) => p.response_kind === 'accept') ? ' You can keep reading, but you need to accept the Terms/Guidelines changes to post.' : ''}
          </p>
          <button type="button" disabled={busy} onClick={async () => {
            setBusy(true);
            setError('');
            try {
              setStatus(await privacy.acceptPolicies(pending.map((p) => p.slug), 'reacceptance'));
            } catch (e) {
              setError(privacy.toPrivacyError(e).message);
            } finally {
              setBusy(false);
            }
          }} className="rounded-full bg-[#10233F] px-4 py-1.5 text-xs font-bold text-white disabled:opacity-50">
            {pending.some((p) => p.response_kind === 'accept') ? 'I have read and accept' : 'I have read this'}
          </button>
          {error && <p role="alert" className="basis-full text-xs text-red-700">{error}</p>}
        </div>
      </div>
    );
  }

  if (status.periodic_notice_due && !dismissedNotice) {
    return (
      <div role="region" aria-label="Reminder of community rules" className="border-b border-sky-100 bg-sky-50 px-4 py-2.5 text-sm text-sky-950">
        <div className="mx-auto flex max-w-5xl items-start gap-3">
          <p className="flex-1">
            A reminder of our rules: follow the <a href="#community-guidelines" target="_blank" rel="noopener" className="font-bold underline">Community Guidelines</a>,{' '}
            <a href="#terms" target="_blank" rel="noopener" className="underline">Terms</a> and <a href="#privacy" target="_blank" rel="noopener" className="underline">Privacy Policy</a>.
            Breaking them can lead to removal of content or loss of access. Report problems from any message or on the <a href="#grievance" target="_blank" rel="noopener" className="underline">Grievance page</a>.
          </p>
          <button type="button" aria-label="Dismiss reminder" onClick={() => { setDismissedNotice(true); void privacy.acknowledgePeriodicNotice().catch(() => undefined); }}
            className="rounded-full p-1 hover:bg-sky-100"><X size={16} /></button>
        </div>
      </div>
    );
  }
  return null;
};
