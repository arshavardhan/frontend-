import React, { useState, useEffect } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Header } from '../sections/Header';
import { Footer } from '../layout/Footer';
import { ClubsLandingView } from '../clubs/ClubsLandingView';
import { ClubDetailsView } from '../clubs/ClubDetailsView';
import { StudentClubsDashboardView } from '../clubs/StudentClubsDashboardView';
import { ClubAdminPortal } from '../clubs/ClubAdminPortal';
import { TeklozyClub, ClubApplication, ClubMembership } from '../../types/clubs';
import {
  getClubs,
  loadClubs,
  getMyClubApplications,
  getMyMemberships,
  getMyClubPermissions,
  discardLegacyBrowserRecords,
  type ClubPermissions,
} from '../../lib/clubsService';
import { onAuthChange } from '../../lib/supabase';

interface ClubsPageProps {
  onNavigateHome: () => void;
  onScrollToLevel: (levelId: number) => void;
  onScrollToAchievements?: () => void;
  onOpenEvents: () => void;
  onOpenClubs: () => void;
  onOpenOpportunities: () => void;
  onOpenTeam: () => void;
  onOpenLogin: () => void;
  onOpenContact: () => void;
  onOpenCommunity?: () => void;
}

export const ClubsPage: React.FC<ClubsPageProps> = ({
  onNavigateHome,
  onScrollToLevel,
  onScrollToAchievements,
  onOpenEvents,
  onOpenClubs,
  onOpenOpportunities,
  onOpenTeam,
  onOpenLogin,
  onOpenContact,
  onOpenCommunity,
}) => {
  const [subView, setSubView] = useState<'discover' | 'detail' | 'my-applications' | 'admin'>('discover');
  const [clubs, setClubs] = useState<TeklozyClub[]>(() => loadClubs());
  const [selectedClubSlug, setSelectedClubSlug] = useState<string>('development-club');
  // Applications and memberships always come from the server for the signed-in user.
  const [applications, setApplications] = useState<ClubApplication[]>([]);
  const [memberships, setMemberships] = useState<ClubMembership[]>([]);
  const [permissions, setPermissions] = useState<ClubPermissions>({ reviewApplications: false, moderateCommunity: false, ownedClubs: [] });
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  const refreshData = async () => {
    setIsLoading(true);
    setLoadError('');
    try {
      const [clubList, apps, mems, perms] = await Promise.all([
        getClubs(),
        getMyClubApplications(),
        getMyMemberships(),
        getMyClubPermissions(),
      ]);
      setClubs(clubList);
      setApplications(apps);
      setMemberships(mems);
      setPermissions(perms);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not load your club records.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    discardLegacyBrowserRecords();
    refreshData();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    // Reload on sign-in / sign-out so records always match the current account.
    return onAuthChange(() => {
      refreshData();
    });
  }, []);

  const canReview = permissions.reviewApplications || permissions.ownedClubs.length > 0;

  const handleSelectClub = (slug: string) => {
    setSelectedClubSlug(slug);
    setSubView('detail');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleApplicationSuccess = (app: ClubApplication) => {
    setApplications((prev) => [app, ...prev.filter((a) => a.id !== app.id)]);
  };

  const activeClub = clubs.find((c) => c.slug === selectedClubSlug || c.id === selectedClubSlug) || clubs[0];
  const appliedClubIds = applications.map((a) => a.clubId);
  const activeAppForClub = applications.find((a) => a.clubId === activeClub?.id);

  return (
    <div className="min-h-screen bg-[#F7FAFE] text-slate-900 font-manrope">
      <Header
        forceCapsule
        activeNav="clubs"
        onScrollToLevel={onScrollToLevel}
        onScrollToAchievements={onScrollToAchievements}
        onOpenContact={onOpenContact}
        onOpenLogin={onOpenLogin}
        onOpenTeam={onOpenTeam}
        onOpenEvents={onOpenEvents}
        onOpenClubs={onOpenClubs}
      />

      <main className="min-h-[75vh] px-4 sm:px-6 pt-20 sm:pt-[5.5rem] pb-16 max-w-7xl mx-auto">
        {subView === 'discover' && loadError && (
          <div role="alert" className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-center justify-between gap-3">
            <span>Your club records could not be loaded: {loadError}</span>
            <button type="button" onClick={refreshData} className="font-bold underline shrink-0">Retry</button>
          </div>
        )}
        {subView === 'discover' && (
          <ClubsLandingView
            clubs={clubs}
            onSelectClub={handleSelectClub}
            onOpenMyApplications={() => setSubView('my-applications')}
            onOpenAdminPortal={() => setSubView('admin')}
            appliedClubIds={appliedClubIds}
          />
        )}

        {subView === 'detail' && activeClub && (
          <ClubDetailsView
            club={activeClub}
            onBack={() => {
              setSubView('discover');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onApplicationSuccess={handleApplicationSuccess}
            isApplied={appliedClubIds.includes(activeClub.id)}
            appliedStatus={activeAppForClub?.status}
          />
        )}

        {subView === 'my-applications' && (
          <div className="space-y-6">
            <button
              onClick={() => setSubView('discover')}
              className="inline-flex items-center gap-2 text-sm font-semibold text-slate-500 hover:text-[#0088E0] transition-colors cursor-pointer"
            >
              <ArrowLeft size={16} /> Back to Clubs Catalog
            </button>
            {loadError && (
              <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-center justify-between gap-3">
                <span>{loadError}</span>
                <button type="button" onClick={refreshData} className="font-bold underline">Retry</button>
              </div>
            )}
            {isLoading && applications.length === 0 && !loadError && (
              <p className="text-sm text-slate-500" role="status">Loading your club records…</p>
            )}
            <StudentClubsDashboardView
              applications={applications}
              memberships={memberships}
              onOpenCommunity={onOpenCommunity}
              onOpenClub={(slug) => handleSelectClub(slug)}
              onBrowseClubs={() => setSubView('discover')}
              onChanged={refreshData}
            />
          </div>
        )}

        {subView === 'admin' && (
          <div className="space-y-6">
            <button
              onClick={() => setSubView('discover')}
              className="inline-flex items-center gap-2 text-sm font-semibold text-slate-500 hover:text-[#0088E0] transition-colors cursor-pointer"
            >
              <ArrowLeft size={16} /> Back to Clubs Catalog
            </button>
            {canReview ? (
              <ClubAdminPortal
                clubs={clubs}
                onRefreshClubs={refreshData}
                onClose={() => setSubView('discover')}
              />
            ) : (
              <div role="alert" className="bg-white rounded-3xl border border-sky-100 p-8 text-center max-w-xl mx-auto">
                <h3 className="text-xl font-black text-slate-900">Reviewer access required</h3>
                <p className="mt-2 text-sm text-slate-500">
                  The admissions portal is available to Teklozy management and club owners. Sign in with an authorized account.
                </p>
              </div>
            )}
          </div>
        )}
      </main>

      <Footer
        brandName="Teklozy"
        onBackToTop={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        onOpenContact={onOpenContact}
        onOpenLogin={onOpenLogin}
        onOpenOpportunities={onOpenOpportunities}
        onOpenEvents={onOpenEvents}
        onOpenClubs={onOpenClubs}
        onNavigateToLevel={onScrollToLevel}
      />
    </div>
  );
};
