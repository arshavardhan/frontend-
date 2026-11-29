import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import { Header } from './components/sections/Header';
import { HeroSection } from './components/sections/HeroSection';
import { JourneySection } from './components/sections/JourneySection';
import { Achivements } from './components/sections/achivements';
import { Footer } from './components/layout/Footer';
import { ContactUsModal } from './components/ui/ContactUsModal';
import { LoginPage } from './components/pages/LoginPage';
import { TeamPage } from './components/pages/TeamPage';
import { EventsPage } from './components/pages/EventsPage';
import { ClubsPage } from './components/pages/ClubsPage';
import { OpportunitiesPage } from './components/pages/OpportunitiesPage';
import { TeklozyPreloader } from './components/ui/TeklozyPreloader';
import { HackathonFloatingNotification } from './components/ui/HackathonFloatingNotification';
import { HackathonPaymentStatusPage } from './components/events/HackathonPaymentStatusPage';
import { HackathonPaymentsAdmin } from './components/events/HackathonPaymentsAdmin';
import { HackathonTermsPage } from './components/events/HackathonTermsPage';
import { takeReturnAfterLogin } from './lib/returnTo';
import { useTeklozyJourney } from './hooks/useTeklozyJourney';
import { legalViewFromHash, type LegalView } from './legal/routes';

import { COMMUNICATION_ENABLED } from './config/features';

// The community app is deferred for this release. With the switch off, Vite
// removes this import, so no community code ships or loads.
// The check is written inline (not via COMMUNICATION_ENABLED) so the bundler can
// fold it to a constant and drop the dynamic import when the switch is off.
const CommunityPage = import.meta.env.VITE_FEATURE_COMMUNICATION === 'true'
  ? lazy(() => import('./components/community/CommunityPage'))
  : null;
// Policy pages, Privacy Center and the grievance desk are code-split too.
const LegalPage = lazy(() => import('./components/legal/LegalPage'));

export default function App() {
  const [isLoading, setIsLoading] = useState(true);
  const pendingAchievements = useRef(false);
  const [eventsInitialView, setEventsInitialView] = useState<'discover' | 'detail'>(() => {
    if (typeof window !== 'undefined' && window.location.hash.includes('teklozy-hackathon-2026')) {
      return 'detail';
    }
    return 'discover';
  });
  const [legalView, setLegalView] = useState<LegalView | null>(() =>
    typeof window !== 'undefined' ? legalViewFromHash(window.location.hash) : null,
  );
  const [currentView, setCurrentView] = useState<'home' | 'login' | 'team' | 'events' | 'clubs' | 'opportunities' | 'community' | 'legal' | 'hackathon-payment' | 'hackathon-admin-payments' | 'hackathon-terms'>(() => {
    if (typeof window !== 'undefined') {
      if (legalViewFromHash(window.location.hash)) return 'legal';
      const path = window.location.pathname;
      const hash = window.location.hash;
      if (hash === '#hackathon-terms') return 'hackathon-terms';
      if (hash.startsWith('#hackathon-payment')) return 'hackathon-payment';
      if (hash === '#hackathon-admin-payments') return 'hackathon-admin-payments';
      if (path === '/login' || hash === '#login' || hash === '#signup') return 'login';
      if (path === '/team' || hash === '#team') return 'team';
      if (path === '/events' || hash.startsWith('#events')) return 'events';
      if (path === '/clubs' || hash === '#clubs') return 'clubs';
      if (path === '/opportunities' || hash === '#opportunities') return 'opportunities';
      if (COMMUNICATION_ENABLED && (path === '/community' || hash === '#community')) return 'community';
      return 'home';
    }
    return 'home';
  });

  const {
    lenisRef,
    activeLevelId,
    setActiveLevelId,
    scrollToLevel,
    scrollToTop,
    showContactModal,
    setShowContactModal,
  } = useTeklozyJourney(currentView === 'home');

  // Handle browser back/forward buttons & URL hash changes
  useEffect(() => {
    const handleUrlChange = () => {
      const hash = window.location.hash;
      const path = window.location.pathname;
      const legal = legalViewFromHash(hash);
      if (legal) {
        setLegalView(legal);
        setCurrentView('legal');
        window.scrollTo({ top: 0 });
      } else if (hash === '#hackathon-terms') {
        setCurrentView('hackathon-terms');
        window.scrollTo({ top: 0 });
      } else if (hash.startsWith('#hackathon-payment')) {
        setCurrentView('hackathon-payment');
      } else if (hash === '#hackathon-admin-payments') {
        setCurrentView('hackathon-admin-payments');
      } else if (path === '/login' || hash === '#login' || hash === '#signup') {
        setCurrentView('login');
      } else if (path === '/team' || hash === '#team') {
        setCurrentView('team');
      } else if (path === '/events' || hash.startsWith('#events')) {
        if (hash.includes('teklozy-hackathon-2026')) {
          setEventsInitialView('detail');
        } else {
          setEventsInitialView('discover');
        }
        setCurrentView('events');
      } else if (path === '/clubs' || hash === '#clubs') {
        setCurrentView('clubs');
      } else if (path === '/opportunities' || hash === '#opportunities') {
        setCurrentView('opportunities');
      } else if (COMMUNICATION_ENABLED && (path === '/community' || hash === '#community')) {
        setCurrentView('community');
      } else {
        setCurrentView('home');
      }
    };

    window.addEventListener('popstate', handleUrlChange);
    window.addEventListener('hashchange', handleUrlChange);
    return () => {
      window.removeEventListener('popstate', handleUrlChange);
      window.removeEventListener('hashchange', handleUrlChange);
    };
  }, []);

  const navigateToLogin = () => {
    setCurrentView('login');
    window.location.hash = '#login';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navigateToEvents = (initialSubView: 'discover' | 'detail' = 'discover') => {
    setEventsInitialView(initialSubView);
    setCurrentView('events');
    window.location.hash = initialSubView === 'detail' ? '#events/teklozy-hackathon-2026' : '#events';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navigateToClubs = () => {
    setCurrentView('clubs');
    window.location.hash = '#clubs';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navigateToCommunity = () => {
    setCurrentView('community');
    window.location.hash = '#community';
    window.scrollTo({ top: 0 });
  };

  const navigateToOpportunities = () => {
    setCurrentView('opportunities');
    window.location.hash = '#opportunities';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navigateToTeam = () => {
    setCurrentView('team');
    window.location.hash = '#team';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navigateToHome = () => {
    setCurrentView('home');
    if (window.location.pathname !== '/' || window.location.hash) {
      window.history.pushState(null, '', '/');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    if (currentView !== 'home' || !pendingAchievements.current) return;
    pendingAchievements.current = false;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById('achievements')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [currentView]);

  const navigateToAchievements = () => {
    if (currentView !== 'home') {
      pendingAchievements.current = true;
      navigateToHome();
    } else {
      scrollToAchievements();
    }
  };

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

  // If viewing the dedicated Login Page
  if (currentView === 'login') {
    return (
      <>
        {isLoading && <TeklozyPreloader onComplete={() => setIsLoading(false)} />}
        <LoginPage
          onNavigateHome={() => {
            const target = takeReturnAfterLogin();
            if (target) window.location.hash = target;
            else navigateToHome();
          }}
          onOpenContact={() => setShowContactModal(true)}
        />
        <ContactUsModal
          isOpen={showContactModal}
          onClose={() => setShowContactModal(false)}
        />
      </>
    );
  }

  if (currentView === 'hackathon-payment') {
    return (
      <HackathonPaymentStatusPage
        onBackToHackathon={() => navigateToEvents('detail')}
        onOpenLogin={navigateToLogin}
      />
    );
  }

  if (currentView === 'hackathon-terms') {
    return <HackathonTermsPage onBackToHackathon={() => navigateToEvents('detail')} />;
  }

  if (currentView === 'hackathon-admin-payments') {
    return <HackathonPaymentsAdmin onBack={() => navigateToEvents('detail')} />;
  }

  // If viewing the dedicated Our Team Page
  if (currentView === 'team') {
    return (
      <>
        {isLoading && <TeklozyPreloader onComplete={() => setIsLoading(false)} />}
        <TeamPage
          onNavigateHome={navigateToHome}
          onOpenContact={() => setShowContactModal(true)}
          onOpenLogin={navigateToLogin}
          onOpenTeam={() => document.getElementById('team-roster')?.scrollIntoView({ behavior: 'smooth' })}
          onOpenEvents={navigateToEvents}
          onOpenClubs={navigateToClubs}
          onOpenOpportunities={navigateToOpportunities}
          onScrollToLevel={(levelId) => {
            navigateToHome();
            setTimeout(() => scrollToLevel(levelId), 200);
          }}
          onScrollToAchievements={navigateToAchievements}
        />
        <ContactUsModal
          isOpen={showContactModal}
          onClose={() => setShowContactModal(false)}
        />
      </>
    );
  }

  // If viewing Events & Programs
  if (currentView === 'events') {
    return (
      <EventsPage
        initialSubView={eventsInitialView}
        onScrollToAchievements={navigateToAchievements}
        onNavigateHome={navigateToHome}
        onScrollToLevel={(levelId) => {
          navigateToHome();
          window.setTimeout(() => scrollToLevel(levelId), 240);
        }}
        onOpenEvents={() => navigateToEvents('discover')}
        onOpenClubs={navigateToClubs}
        onOpenOpportunities={navigateToOpportunities}
        onOpenTeam={navigateToTeam}
        onOpenLogin={navigateToLogin}
        onOpenContact={() => setShowContactModal(true)}
      />
    );
  }

  // If viewing Student Clubs
  if (currentView === 'clubs') {
    return (
      <ClubsPage
        onScrollToAchievements={navigateToAchievements}
        onNavigateHome={navigateToHome}
        onScrollToLevel={(levelId) => {
          navigateToHome();
          window.setTimeout(() => scrollToLevel(levelId), 240);
        }}
        onOpenEvents={navigateToEvents}
        onOpenClubs={navigateToClubs}
        onOpenOpportunities={navigateToOpportunities}
        onOpenTeam={navigateToTeam}
        onOpenLogin={navigateToLogin}
        onOpenContact={() => setShowContactModal(true)}
        onOpenCommunity={COMMUNICATION_ENABLED ? navigateToCommunity : undefined}
      />
    );
  }

  if (currentView === 'legal' && legalView) {
    return (
      <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Loading…</div>}>
        <LegalPage view={legalView} onNavigateHome={navigateToHome} onOpenLogin={navigateToLogin} />
      </Suspense>
    );
  }

  if (currentView === 'community' && CommunityPage) {
    return (
      <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Loading community…</div>}>
        <CommunityPage onNavigateHome={navigateToHome} onOpenLogin={navigateToLogin} onOpenClubs={navigateToClubs} />
      </Suspense>
    );
  }

  // If viewing Career Opportunities
  if (currentView === 'opportunities') {
    return (
      <OpportunitiesPage
        onScrollToAchievements={navigateToAchievements}
        onNavigateHome={navigateToHome}
        onScrollToLevel={(levelId) => {
          navigateToHome();
          window.setTimeout(() => scrollToLevel(levelId), 240);
        }}
        onOpenEvents={navigateToEvents}
        onOpenClubs={navigateToClubs}
        onOpenOpportunities={navigateToOpportunities}
        onOpenTeam={navigateToTeam}
        onOpenLogin={navigateToLogin}
        onOpenContact={() => setShowContactModal(true)}
      />
    );
  }

  return (
    <>
      {/* Brand Intro Preloader with GSAP DrawSVG & Fill Animation */}
      {isLoading && <TeklozyPreloader onComplete={() => setIsLoading(false)} />}

      <div className="relative min-h-screen bg-[#F7F7F2] text-[#1A1A1A] font-manrope selection:bg-[#0088E0] selection:text-white">
        <h1 className="sr-only">Teklozy — 10-Level Gamified Career Journey</h1>

        {/* 1. Floating Capsule Header with Events & Programs and Clubs */}
        <Header
          forceCapsule
          activeNav="home"
          onScrollToLevel={scrollToLevel}
          onScrollToAchievements={navigateToAchievements}
          onOpenContact={() => setShowContactModal(true)}
          onOpenLogin={navigateToLogin}
          onOpenTeam={navigateToTeam}
          onOpenEvents={navigateToEvents}
          onOpenClubs={navigateToClubs}
        />

        {/* 2. Connected Modular Hero Section */}
        <HeroSection
          activeLevelId={activeLevelId}
          onScrollToLevel={scrollToLevel}
          onOpenContact={() => setShowContactModal(true)}
          onOpenLogin={navigateToLogin}
        />

        {/* 3. 10-Level Scroll River Path Journey */}
        <JourneySection
          activeLevelId={activeLevelId}
          onActiveLevelChange={setActiveLevelId}
          onScrollToLevel={scrollToLevel}
          onOpenContact={() => setShowContactModal(true)}
        />

        {/* 4. Success Stories from Our Community (Combined Achievements & Collaboration) */}
        <Achivements onOpenContact={() => setShowContactModal(true)} />

        {/* 5. Statement Footer */}
        <Footer
          brandName="Teklozy"
          onBackToTop={scrollToTop}
          onNavigateToLevel={scrollToLevel}
          onOpenContact={() => setShowContactModal(true)}
          onOpenOpportunities={navigateToOpportunities}
          onOpenEvents={navigateToEvents}
          onOpenClubs={navigateToClubs}
        />

        {/* 6. Contact Us Modal (Form + Social Links for Students & Management) */}
        <ContactUsModal
          isOpen={showContactModal}
          onClose={() => setShowContactModal(false)}
        />

        {/* 7. Floating Hackathon Notification Popup (Bottom-Right) */}
        <HackathonFloatingNotification
          onRegister={() => navigateToEvents('detail')}
        />
      </div>
    </>
  );
}
