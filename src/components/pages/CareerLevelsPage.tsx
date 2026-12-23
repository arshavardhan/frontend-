import React, { useEffect } from 'react';
import { Header } from '../sections/Header';
import { HeroSection } from '../sections/HeroSection';
import { JourneySection } from '../sections/JourneySection';
import { Achivements } from '../sections/achivements';
import { Footer } from '../layout/Footer';
import { HackathonFloatingNotification } from '../ui/HackathonFloatingNotification';
import { useTeklozyJourney } from '../../hooks/useTeklozyJourney';
import type { CareerLevelsAnchor } from '../../lib/siteNavigation';

interface CareerLevelsPageProps {
  /** Where to land: '' = top (hero), 'achievements', or 'level-<n>'. */
  anchor: CareerLevelsAnchor;
  /** Changes on every navigation request, so the same anchor can be scrolled to again. */
  anchorNonce: number;
  onOpenContact: () => void;
  onOpenLogin: () => void;
  onOpenProfile: (section?: 'profile' | 'passes') => void;
  onOpenTeam: () => void;
  onOpenEvents: () => void;
  onOpenClubs: () => void;
  onOpenOpportunities: () => void;
  onRegisterHackathon: () => void;
}

/**
 * TekOne (formerly "Career Levels"): the former home page, moved here unchanged
 * (hero, 10-stage journey, "Ready for level one?", Startup India mark,
 * community stories, gallery and impact numbers).
 *
 * Loaded lazily from App so the business home page stays fast. Smooth scrolling
 * (Lenis) and the GSAP scroll animations live only while this view is mounted and
 * are cleaned up when it unmounts.
 */
export const CareerLevelsPage: React.FC<CareerLevelsPageProps> = ({
  anchor,
  anchorNonce,
  onOpenContact,
  onOpenLogin,
  onOpenProfile,
  onOpenTeam,
  onOpenEvents,
  onOpenClubs,
  onOpenOpportunities,
  onRegisterHackathon,
}) => {
  const {
    lenisRef,
    activeLevelId,
    setActiveLevelId,
    scrollToLevel,
    scrollToTop,
  } = useTeklozyJourney(true);

  const scrollToAchievements = () => {
    const el = document.getElementById('achievements');
    if (el) {
      if (lenisRef.current) {
        lenisRef.current.scrollTo(el, { offset: -40, duration: 1.2 });
      } else {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

  // Land on the requested part of the page (top by default), waiting for it to render.
  useEffect(() => {
    if (!anchor) {
      lenisRef.current?.scrollTo(0, { immediate: true });
      window.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    const targetId = anchor === 'achievements' ? 'achievements' : `level-row-${anchor.replace('level-', '')}`;
    let cancelled = false;
    let tries = 0;
    let timer = 0;
    const attempt = () => {
      if (cancelled) return;
      if (document.getElementById(targetId)) {
        if (anchor === 'achievements') scrollToAchievements();
        else scrollToLevel(Number(anchor.replace('level-', '')));
        return;
      }
      if (tries++ < 80) timer = window.setTimeout(attempt, 50);
    };
    timer = window.setTimeout(attempt, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor, anchorNonce]);

  return (
    <div className="relative min-h-screen bg-[#F7F7F2] text-[#1A1A1A] font-manrope selection:bg-[#0088E0] selection:text-white">
      {/* Page description for assistive technology. Kept as text, not a heading: the hero has the page's only H1. */}
      <p className="sr-only">Teklozy — 10-Level Gamified Career Journey</p>

      {/* 1. Floating Capsule Header with Events & Programs and Clubs */}
      <Header
        forceCapsule
        activeNav="career-levels"
        onScrollToLevel={scrollToLevel}
        onScrollToAchievements={scrollToAchievements}
        onOpenContact={onOpenContact}
        onOpenLogin={onOpenLogin}
        onOpenProfile={onOpenProfile}
        onOpenTeam={onOpenTeam}
        onOpenEvents={onOpenEvents}
        onOpenClubs={onOpenClubs}
      />

      {/* 2. Connected Modular Hero Section */}
      <HeroSection
        activeLevelId={activeLevelId}
        onScrollToLevel={scrollToLevel}
        onOpenContact={onOpenContact}
        onOpenLogin={() => scrollToLevel(1)}
      />

      {/* 3. 10-Level Scroll River Path Journey */}
      <JourneySection
        activeLevelId={activeLevelId}
        onActiveLevelChange={setActiveLevelId}
        onScrollToLevel={scrollToLevel}
        onOpenContact={onOpenContact}
      />

      {/* 4. Success Stories from Our Community (Combined Achievements & Collaboration) */}
      <Achivements onOpenContact={onOpenContact} />

      {/* 5. Statement Footer */}
      <Footer
        brandName="Teklozy"
        onBackToTop={scrollToTop}
        onNavigateToLevel={scrollToLevel}
        onOpenLogin={() => scrollToLevel(1)}
        onOpenContact={onOpenContact}
        onOpenOpportunities={onOpenOpportunities}
        onOpenEvents={onOpenEvents}
        onOpenClubs={onOpenClubs}
        onOpenTeam={onOpenTeam}
      />

      {/* 6. Floating Hackathon Notification Popup (Bottom-Right); hides itself after the event ends */}
      <HackathonFloatingNotification onRegister={onRegisterHackathon} />
    </div>
  );
};

export default CareerLevelsPage;
