import React, { useState, useEffect, useRef, useCallback, Suspense, lazy } from 'react';
import { Header } from './components/sections/Header';
import { Footer } from './components/layout/Footer';
import { HomePage } from './components/pages/HomePage';
import { ContactUsModal } from './components/ui/ContactUsModal';
import { LoginPage } from './components/pages/LoginPage';
import { ProfilePage } from './components/pages/ProfilePage';
import { TeamPage } from './components/pages/TeamPage';
import { EventsPage } from './components/pages/EventsPage';
import { ClubsPage } from './components/pages/ClubsPage';
import { OpportunitiesPage } from './components/pages/OpportunitiesPage';
import { TeklozyPreloader } from './components/ui/TeklozyPreloader';
import { completeOAuthCallback } from './lib/supabase';
import {
  CareerLevelsAnchor,
  HomeSection,
  SITE_NAVIGATE_EVENT,
  SiteNavigationRequest,
  careerLevelsHash,
  prefersReducedMotion,
  readCareerLevelsAnchor,
  readHomeSection,
} from './lib/siteNavigation';

// TekOne (the learning section, the former home page) and its images load only when that view is opened.
const CareerLevelsPage = lazy(() => import('./components/pages/CareerLevelsPage'));

const HOME_TITLE = 'Teklozy | AI as a Service, Enterprise Products & Digital Marketing';
const CAREER_LEVELS_TITLE = 'TekOne | Teklozy';

type AppView = 'home' | 'career-levels' | 'login' | 'profile' | 'team' | 'events' | 'clubs' | 'opportunities';

export default function App() {
  const [isLoading, setIsLoading] = useState(true);
  const [showContactModal, setShowContactModal] = useState<boolean>(false);
  const [contactTopic, setContactTopic] = useState<string | undefined>(undefined);
  // Where to land inside Career Levels; the nonce lets the same target be requested again.
  const [careerTarget, setCareerTarget] = useState<{ anchor: CareerLevelsAnchor; nonce: number }>(() => ({
    anchor: typeof window !== 'undefined' ? readCareerLevelsAnchor(window.location.hash, window.location.pathname) ?? '' : '',
    nonce: 0,
  }));
  // Home section to scroll to after the home page renders.
  const [homeTarget, setHomeTarget] = useState<{ section: HomeSection; nonce: number } | null>(() => {
    if (typeof window === 'undefined') return null;
    const section = readHomeSection(window.location.hash);
    return section ? { section, nonce: 0 } : null;
  });
  const navNonce = useRef(1);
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
  const [currentView, setCurrentView] = useState<AppView>(() => {
    if (typeof window !== 'undefined') {
      const path = window.location.pathname;
      const hash = window.location.hash;
      if (readCareerLevelsAnchor(hash, path) !== null) return 'career-levels';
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

  const openContact = useCallback((topic?: string) => {
    setContactTopic(topic);
    setShowContactModal(true);
  }, []);

  const closeContact = useCallback(() => {
    setShowContactModal(false);
    setContactTopic(undefined);
  }, []);

  // Page title per view: TekOne has its own; every other view uses the site title.
  useEffect(() => {
    document.title = currentView === 'career-levels' ? CAREER_LEVELS_TITLE : HOME_TITLE;
  }, [currentView]);

  useEffect(() => {
    const hash = window.location.hash;
    if (hash.includes('access_token=') || hash.includes('error_description=')) {
      completeOAuthCallback()
        .then((ok) => window.location.replace(ok ? '/#profile' : '/#login'))
        .catch(() => window.location.replace('/#login'));
    }
  }, []);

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
      const careerAnchor = readCareerLevelsAnchor(hash, path);
      const homeSection = readHomeSection(hash);
      if (careerAnchor !== null) {
        setCareerTarget({ anchor: careerAnchor, nonce: navNonce.current++ });
        setCurrentView('career-levels');
      } else if (path === '/login' || hash.startsWith('#login')) {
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
        setHomeTarget(homeSection ? { section: homeSection, nonce: navNonce.current++ } : null);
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
    setHomeTarget(null);
    setCurrentView('home');
    if (window.location.pathname !== '/' || window.location.hash) {
      window.history.pushState(null, '', '/');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  /** Opens the home page and scrolls to one of its sections. */
  const navigateToHomeSection = (section: HomeSection) => {
    const hash = `#${section}`;
    if (window.location.pathname !== '/' || window.location.hash !== hash) {
      window.history.pushState(null, '', `/${hash}`);
    }
    setHomeTarget({ section, nonce: navNonce.current++ });
    setCurrentView('home');
  };

  /** Opens TekOne at its hero, or at 'achievements' / 'level-<n>'. */
  const navigateToCareerLevels = (anchor: CareerLevelsAnchor = '') => {
    const hash = careerLevelsHash(anchor);
    if (window.location.hash !== hash) {
      window.history.pushState(null, '', `/${hash}`);
    }
    if (currentView !== 'career-levels' && !anchor) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    setCareerTarget({ anchor, nonce: navNonce.current++ });
    setCurrentView('career-levels');
  };

  const navigateToAchievements = () => navigateToCareerLevels('achievements');
  const navigateToLevel = (levelId: number) => navigateToCareerLevels(`level-${levelId}`);

  // Navigation requests from the shared navbar and footer.
  const siteNavRef = useRef<(request: SiteNavigationRequest) => void>(() => {});
  siteNavRef.current = (request) => {
    if (request.view === 'career-levels') navigateToCareerLevels(request.anchor ?? '');
    else if (request.section) navigateToHomeSection(request.section);
    else navigateToHome();
  };
  useEffect(() => {
    const onNavigate = (e: Event) => siteNavRef.current((e as CustomEvent<SiteNavigationRequest>).detail);
    window.addEventListener(SITE_NAVIGATE_EVENT, onNavigate);
    return () => window.removeEventListener(SITE_NAVIGATE_EVENT, onNavigate);
  }, []);

  // Scroll to a home section once the home page has rendered.
  useEffect(() => {
    if (currentView !== 'home' || !homeTarget) return;
    let cancelled = false;
    let tries = 0;
    let timer = 0;
    const attempt = () => {
      if (cancelled) return;
      const el = document.getElementById(homeTarget.section);
      if (el) {
        el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
        return;
      }
      if (tries++ < 40) timer = window.setTimeout(attempt, 50);
    };
    timer = window.setTimeout(attempt, 30);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [currentView, homeTarget]);

  const contactModal = (
    <ContactUsModal
      isOpen={showContactModal}
      onClose={closeContact}
      initialTopic={contactTopic}
    />
  );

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
        {contactModal}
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
          onScrollToLevel={navigateToLevel}
          onScrollToAchievements={navigateToAchievements}
          onOpenEvents={(subView = 'detail') => navigateToEvents(subView)}
          onOpenClubs={navigateToClubs}
          onOpenOpportunities={navigateToOpportunities}
          onOpenTeam={navigateToTeam}
          onOpenLogin={(mode = 'login') => navigateToLogin(mode)}
          onOpenContact={() => setShowContactModal(true)}
        />
        {contactModal}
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
          onScrollToLevel={navigateToLevel}
          onScrollToAchievements={navigateToAchievements}
        />
        {contactModal}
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
          onScrollToLevel={navigateToLevel}
          onOpenEvents={() => navigateToEvents('discover')}
          onOpenClubs={navigateToClubs}
          onOpenOpportunities={navigateToOpportunities}
          onOpenTeam={navigateToTeam}
          onOpenLogin={navigateToLogin}
          onOpenContact={() => setShowContactModal(true)}
        />
        {contactModal}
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
          onScrollToLevel={navigateToLevel}
          onOpenEvents={navigateToEvents}
          onOpenClubs={navigateToClubs}
          onOpenOpportunities={navigateToOpportunities}
          onOpenTeam={navigateToTeam}
          onOpenLogin={navigateToLogin}
          onOpenContact={() => setShowContactModal(true)}
        />
        {contactModal}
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
          onScrollToLevel={navigateToLevel}
          onOpenEvents={navigateToEvents}
          onOpenClubs={navigateToClubs}
          onOpenOpportunities={navigateToOpportunities}
          onOpenTeam={navigateToTeam}
          onOpenLogin={navigateToLogin}
          onOpenContact={() => setShowContactModal(true)}
        />
        {contactModal}
      </>
    );
  }

  // TekOne (formerly Career Levels): the former home page, loaded on demand
  if (currentView === 'career-levels') {
    return (
      <>
        {isLoading && <TeklozyPreloader onComplete={() => setIsLoading(false)} />}
        <Suspense fallback={<div className="min-h-screen bg-[#F7F7F2]" aria-busy="true" />}>
          <CareerLevelsPage
            anchor={careerTarget.anchor}
            anchorNonce={careerTarget.nonce}
            onOpenContact={() => openContact()}
            onOpenLogin={() => navigateToLogin('login')}
            onOpenProfile={(sec) => navigateToProfile(sec)}
            onOpenTeam={navigateToTeam}
            onOpenEvents={() => navigateToEvents('discover')}
            onOpenClubs={navigateToClubs}
            onOpenOpportunities={navigateToOpportunities}
            onRegisterHackathon={() => navigateToEvents('detail')}
          />
        </Suspense>
        {contactModal}
      </>
    );
  }

  // Home: AI as a Service
  return (
    <>
      {/* Brand Intro Preloader with GSAP DrawSVG & Fill Animation */}
      {isLoading && <TeklozyPreloader variant="business" onComplete={() => setIsLoading(false)} />}

      <div className="relative min-h-screen bg-[#F8FAFC] text-[#0F172A] selection:bg-[#0088E0] selection:text-white">
        <Header
          forceCapsule
          activeNav="home"
          onScrollToLevel={navigateToLevel}
          onScrollToAchievements={navigateToAchievements}
          onOpenContact={() => openContact('AI as a Service')}
          onOpenLogin={() => navigateToLogin('login')}
          onOpenProfile={(sec) => navigateToProfile(sec)}
          onOpenTeam={navigateToTeam}
          onOpenEvents={navigateToEvents}
          onOpenClubs={navigateToClubs}
        />

        <HomePage
          onOpenContact={openContact}
          onOpenCareerLevels={() => navigateToCareerLevels()}
          onOpenEvents={() => navigateToEvents('discover')}
        />

        <Footer
          brandName="Teklozy"
          ctaVariant="business"
          onBackToTop={() => window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })}
          onNavigateToLevel={navigateToLevel}
          onOpenLogin={() => navigateToLogin('login')}
          onOpenContact={() => openContact('AI as a Service')}
          onOpenOpportunities={navigateToOpportunities}
          onOpenEvents={navigateToEvents}
          onOpenClubs={navigateToClubs}
          onOpenTeam={navigateToTeam}
        />

        {contactModal}
      </div>
    </>
  );
}
