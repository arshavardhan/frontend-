import React, { useState, useEffect, useRef } from 'react';
import { Header } from './components/sections/Header';
import { HeroSection } from './components/sections/HeroSection';
import { JourneySection } from './components/sections/JourneySection';
import { Achivements } from './components/sections/achivements';
import { Footer } from './components/layout/Footer';
import { ContactUsModal } from './components/ui/ContactUsModal';
import { LoginPage } from './components/pages/LoginPage';
import { ProfilePage } from './components/pages/ProfilePage';
import { TeamPage } from './components/pages/TeamPage';
import { EventsPage } from './components/pages/EventsPage';
import { ClubsPage } from './components/pages/ClubsPage';
import { OpportunitiesPage } from './components/pages/OpportunitiesPage';
import { TeklozyPreloader } from './components/ui/TeklozyPreloader';
import { HackathonFloatingNotification } from './components/ui/HackathonFloatingNotification';
import { useTeklozyJourney } from './hooks/useTeklozyJourney';

export default function App() {
  const [isLoading, setIsLoading] = useState(true);
  const pendingAchievements = useRef(false);
  const [eventsInitialView, setEventsInitialView] = useState<'discover' | 'detail'>(() => {
    if (typeof window !== 'undefined' && window.location.hash.includes('teklozy-hackathon-2026')) {
      return 'detail';
    }
    return 'discover';
  });
  const [loginInitialMode, setLoginInitialMode] = useState<'login' | 'signup'>(() => {
    if (typeof window !== 'undefined' && window.location.hash.includes('mode=signup')) {
      return 'signup';
    }
    return 'login';
  });
  const [profileSection, setProfileSection] = useState<'profile' | 'passes'>(() => {
    if (typeof window !== 'undefined' && (window.location.pathname === '/passes' || window.location.hash.startsWith('#passes'))) {
      return 'passes';
    }
    return 'profile';
  });
  const [currentView, setCurrentView] = useState<'home' | 'login' | 'profile' | 'team' | 'events' | 'clubs' | 'opportunities'>(() => {
    if (typeof window !== 'undefined') {
      const path = window.location.pathname;
      const hash = window.location.hash;
      if (path === '/login' || hash.startsWith('#login')) return 'login';
      if (path === '/profile' || path === '/passes' || hash.startsWith('#profile') || hash.startsWith('#passes')) return 'profile';
      if (path === '/team' || hash === '#team') return 'team';
      if (path === '/events' || hash.startsWith('#events')) return 'events';
      if (path === '/clubs' || hash === '#clubs') return 'clubs';
      if (path === '/opportunities' || hash === '#opportunities') return 'opportunities';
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

  // Open Contact modal if URL is /contact or #contact
  useEffect(() => {
    if (typeof window !== 'undefined') {
      if (window.location.pathname === '/contact' || window.location.hash.startsWith('#contact')) {
        setShowContactModal(true);
      }
    }
  }, [setShowContactModal]);

  // Handle browser back/forward buttons & URL hash changes
  useEffect(() => {
    const handleUrlChange = () => {
      const hash = window.location.hash;
      const path = window.location.pathname;
      if (path === '/contact' || hash.startsWith('#contact')) {
        setShowContactModal(true);
      }
      if (path === '/login' || hash.startsWith('#login')) {
        setLoginInitialMode(hash.includes('mode=signup') ? 'signup' : 'login');
        setCurrentView('login');
      } else if (path === '/profile' || path === '/passes' || hash.startsWith('#profile') || hash.startsWith('#passes')) {
        setProfileSection(path === '/passes' || hash.startsWith('#passes') ? 'passes' : 'profile');
        setCurrentView('profile');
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

  const navigateToLogin = (mode: 'login' | 'signup' = 'login') => {
    setLoginInitialMode(mode);
    setCurrentView('login');
    window.location.hash = mode === 'signup' ? '#login?mode=signup' : '#login';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navigateToProfile = (section: 'profile' | 'passes' = 'profile') => {
    setProfileSection(section);
    setCurrentView('profile');
    window.location.hash = section === 'passes' ? '#passes' : '#profile';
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
    const handleAuthSuccess = () => {
      const returnTarget = typeof window !== 'undefined'
        ? window.sessionStorage.getItem('teklozy_post_auth_return')
        : null;
      if (returnTarget === 'hackathon') {
        window.sessionStorage.removeItem('teklozy_post_auth_return');
        navigateToEvents('detail');
        return;
      }
      navigateToHome();
    };

    return (
      <>
        {isLoading && <TeklozyPreloader onComplete={() => setIsLoading(false)} />}
        <LoginPage
          initialMode={loginInitialMode}
          onNavigateHome={navigateToHome}
          onAuthSuccess={handleAuthSuccess}
          onOpenContact={() => setShowContactModal(true)}
        />
        <ContactUsModal
          isOpen={showContactModal}
          onClose={() => setShowContactModal(false)}
        />
      </>
    );
  }

  // If viewing the Student Profile & Hackathon Passes Page
  if (currentView === 'profile') {
    return (
      <>
        {isLoading && <TeklozyPreloader onComplete={() => setIsLoading(false)} />}
        <ProfilePage
          section={profileSection}
          onChangeSection={navigateToProfile}
          onNavigateHome={navigateToHome}
          onScrollToLevel={(levelId) => {
            navigateToHome();
            window.setTimeout(() => scrollToLevel(levelId), 240);
          }}
          onScrollToAchievements={navigateToAchievements}
          onOpenEvents={(subView = 'detail') => navigateToEvents(subView)}
          onOpenClubs={navigateToClubs}
          onOpenOpportunities={navigateToOpportunities}
          onOpenTeam={navigateToTeam}
          onOpenLogin={(mode = 'login') => navigateToLogin(mode)}
          onOpenContact={() => setShowContactModal(true)}
        />
        <ContactUsModal
          isOpen={showContactModal}
          onClose={() => setShowContactModal(false)}
        />
      </>
    );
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
      <>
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
        <ContactUsModal
          isOpen={showContactModal}
          onClose={() => setShowContactModal(false)}
        />
      </>
    );
  }

  // If viewing Student Clubs
  if (currentView === 'clubs') {
    return (
      <>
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
        />
        <ContactUsModal
          isOpen={showContactModal}
          onClose={() => setShowContactModal(false)}
        />
      </>
    );
  }

  // If viewing Career Opportunities
  if (currentView === 'opportunities') {
    return (
      <>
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
        <ContactUsModal
          isOpen={showContactModal}
          onClose={() => setShowContactModal(false)}
        />
      </>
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
          onOpenLogin={() => navigateToLogin('login')}
          onOpenProfile={(sec) => navigateToProfile(sec)}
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
