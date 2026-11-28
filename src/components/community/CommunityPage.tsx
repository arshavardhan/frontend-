import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, ShieldAlert, Users } from 'lucide-react';
import { BrandLogo } from '../ui/BrandLogo';
import { getValidSession, isSupabaseConfigured, onAuthChange } from '../../lib/supabase';
import * as api from '../../lib/community/api';
import { toCommunityError } from '../../lib/community/errors';
import type { CommunityState, PublicProfile } from '../../lib/community/types';
import { CommunityShell } from './CommunityShell';
import { UsernameSetup } from './UsernameSetup';
import { PolicyGate } from './PolicyGate';
import { CenteredState } from './ui';

interface Props {
  onNavigateHome: () => void;
  onOpenLogin: () => void;
  onOpenClubs: () => void;
}

type Phase =
  | { kind: 'loading' }
  | { kind: 'not_configured' }
  | { kind: 'signed_out' }
  | { kind: 'expired' }
  | { kind: 'not_eligible' }
  | { kind: 'error'; message: string }
  | { kind: 'needs_username'; state: CommunityState }
  | { kind: 'ready'; state: CommunityState; profile: PublicProfile };

// Journey: login → approved membership → username setup → club channels → conversation.
export const CommunityPage: React.FC<Props> = ({ onNavigateHome, onOpenLogin, onOpenClubs }) => {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setPhase({ kind: 'not_configured' });
      return;
    }
    const session = await getValidSession();
    if (!session) {
      setPhase({ kind: 'signed_out' });
      return;
    }
    try {
      const state = await api.getCommunityState();
      if (!state.eligible) setPhase({ kind: 'not_eligible' });
      else if (!state.profile) setPhase({ kind: 'needs_username', state });
      else setPhase({ kind: 'ready', state, profile: state.profile });
    } catch (error) {
      const c = toCommunityError(error);
      setPhase(c.kind === 'session_expired' ? { kind: 'expired' } : { kind: 'error', message: c.message });
    }
  }, []);

  useEffect(() => {
    void load();
    // Sign-out anywhere (another tab, expiry) tears the community down.
    return onAuthChange((session) => {
      if (!session) setPhase((p) => (p.kind === 'ready' || p.kind === 'needs_username' ? { kind: 'expired' } : p));
    });
  }, [load]);

  const onSessionExpired = useCallback(() => setPhase({ kind: 'expired' }), []);

  return (
    <div className="flex h-[100dvh] flex-col bg-[#F7FAFE] font-manrope text-slate-900">
      <header className="flex items-center gap-3 border-b border-slate-100 bg-white px-4 py-2">
        <button type="button" onClick={onNavigateHome} aria-label="Teklozy home" className="shrink-0">
          <BrandLogo className="h-8" showWordmark={false} />
        </button>
        <h1 className="flex-1 truncate text-sm font-black text-[#10233F]">Teklozy Clubs Community</h1>
        <a href="#privacy-center" className="hidden sm:inline text-xs font-semibold text-slate-500 hover:text-[#0088E0]">Privacy</a>
        <a href="#grievance" className="hidden sm:inline text-xs font-semibold text-slate-500 hover:text-[#0088E0]">Report a problem</a>
        <button type="button" onClick={onOpenClubs} className="inline-flex items-center gap-1 rounded-full border border-sky-200 px-3 py-1 text-xs font-bold text-[#0088E0] hover:bg-sky-50">
          <ArrowLeft size={12} /> Clubs
        </button>
      </header>

      {phase.kind === 'ready' && <PolicyGate />}
      <main className="flex flex-1 min-h-0">
        {phase.kind === 'loading' && <CenteredState title="Opening community…" />}
        {phase.kind === 'not_configured' && (
          <CenteredState icon={<ShieldAlert />} title="Community is unavailable" body="This site is not connected to its backend. Please try again later." />
        )}
        {(phase.kind === 'signed_out' || phase.kind === 'expired') && (
          <CenteredState
            icon={<KeyRound />}
            title={phase.kind === 'expired' ? 'Your session has expired' : 'Sign in to open the community'}
            body={phase.kind === 'expired' ? 'Sign in again to continue. Unsent drafts in this tab are kept.' : 'Club channels are available to approved members.'}
            action={
              <button type="button" onClick={onOpenLogin} className="rounded-full bg-[#0088E0] px-6 py-2.5 text-sm font-bold text-white shadow hover:bg-[#0077CC]">
                Sign in
              </button>
            }
          />
        )}
        {phase.kind === 'not_eligible' && (
          <CenteredState
            icon={<Users />}
            title="Approved membership required"
            body="The community opens once a club accepts your application. Track your applications in the Clubs dashboard."
            action={
              <button type="button" onClick={onOpenClubs} className="rounded-full bg-[#0088E0] px-6 py-2.5 text-sm font-bold text-white shadow hover:bg-[#0077CC]">
                Go to Clubs
              </button>
            }
          />
        )}
        {phase.kind === 'error' && (
          <CenteredState
            icon={<ShieldAlert />}
            title="We couldn't open the community"
            body={phase.message}
            action={
              <button type="button" onClick={() => void load()} className="rounded-full border border-sky-200 px-6 py-2 text-sm font-bold text-[#0088E0]">
                Try again
              </button>
            }
          />
        )}
        {phase.kind === 'needs_username' && (
          <UsernameSetup onDone={(profile) => setPhase({ kind: 'ready', state: { ...phase.state, profile: { ...profile, created_at: new Date().toISOString() } }, profile })} />
        )}
        {phase.kind === 'ready' && <CommunityShell me={phase.profile} isStaff={phase.state.is_staff} onSessionExpired={onSessionExpired} />}
      </main>
    </div>
  );
};

export default CommunityPage;
