import React, { useState, useEffect, useRef } from 'react';
import { Menu, X, User, Ticket, ChevronDown, LogOut } from 'lucide-react';
import logoPng from '../../assets/images/erasebg-teklozy.webp';
import { AUTH_CHANGE_EVENT, getCurrentSessionSync, getValidSession, signOut, SupabaseSession } from '../../lib/supabase';
import { siteNavigate } from '../../lib/siteNavigation';

interface HeaderProps {
  /** Kept for existing callers. TekOne and the home sections are reached through siteNavigate. */
  onScrollToLevel: (levelId: number) => void;
  /** Kept for existing callers; "Success Stories" now lives in the footer. */
  onScrollToAchievements?: () => void;
  onOpenContact: () => void;
  onOpenLogin: () => void;
  onOpenProfile?: (section?: 'profile' | 'passes') => void;
  onOpenTeam?: () => void;
  onOpenEvents?: () => void;
  onOpenClubs?: () => void;
  activeNav?: 'home' | 'career-levels' | 'events' | 'clubs' | 'team' | 'opportunities' | 'login' | 'profile' | 'passes';
  forceCapsule?: boolean;
}

/**
 * Site header: a light, frosted bar that matches the page's warm background.
 * It gains a soft shadow once the page scrolls, so it reads as lifted only when needed.
 */
export const Header: React.FC<HeaderProps> = ({
  onOpenContact,
  onOpenLogin,
  onOpenProfile,
  onOpenTeam,
  onOpenEvents,
  onOpenClubs,
  activeNav = 'home',
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [session, setSession] = useState<SupabaseSession | null>(() => getCurrentSessionSync());
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    getValidSession().then((s) => {
      if (active) setSession(s);
    });
    const syncAuth = () => {
      setSession(getCurrentSessionSync());
    };
    window.addEventListener(AUTH_CHANGE_EVENT, syncAuth);
    return () => {
      active = false;
      window.removeEventListener(AUTH_CHANGE_EVENT, syncAuth);
    };
  }, []);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileMenuOpen(false);
    };
    const onPointer = (e: PointerEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [profileMenuOpen]);

  const handleProfileClick = (section: 'profile' | 'passes' = 'profile') => {
    setProfileMenuOpen(false);
    if (onOpenProfile) {
      onOpenProfile(section);
    } else if (typeof window !== 'undefined') {
      window.location.hash = section === 'passes' ? '#passes' : '#profile';
    }
  };

  const userDisplayName = (() => {
    if (!session) return '';
    const full = (session.user.user_metadata?.full_name as string | undefined) || '';
    const first = full.trim().split(/\s+/)[0];
    if (first) return first;
    return session.user.email?.split('@')[0] || 'Profile';
  })();

  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const navWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 8);
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
        toggleRef.current?.focus();
      }
    };
    const onPointer = (e: PointerEvent) => {
      if (navWrapRef.current && !navWrapRef.current.contains(e.target as Node)) setMobileMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [mobileMenuOpen]);

  const skipToContent = (e: React.MouseEvent) => {
    e.preventDefault();
    const target = document.querySelector<HTMLElement>('main, section');
    if (!target) return;
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start' });
  };

  const close = () => setMobileMenuOpen(false);
  const goHome = () => {
    siteNavigate({ view: 'home' });
    close();
  };
  const goServices = () => {
    siteNavigate({ view: 'home', section: 'services' });
    close();
  };
  const goHowWeWork = () => {
    siteNavigate({ view: 'home', section: 'how-we-work' });
    close();
  };
  const goCareerLevels = () => {
    siteNavigate({ view: 'career-levels' });
    close();
  };
  const goTeam = () => {
    if (onOpenTeam) onOpenTeam();
    else window.location.hash = '#team';
    close();
  };
  const goEvents = () => {
    onOpenEvents?.();
    close();
  };
  const goClubs = () => {
    onOpenClubs?.();
    close();
  };

  const links: Array<{ label: string; onClick: () => void; active?: boolean }> = [
    { label: 'Services', onClick: goServices },
    { label: 'How we work', onClick: goHowWeWork },
    { label: 'TekOne', onClick: goCareerLevels, active: activeNav === 'career-levels' },
    { label: 'Events & Programs', onClick: goEvents, active: activeNav === 'events' },
    { label: 'Clubs', onClick: goClubs, active: activeNav === 'clubs' },
    { label: 'Our Team', onClick: goTeam, active: activeNav === 'team' },
  ];

  const focusRing =
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0088E0]';

  return (
    <header
      ref={navWrapRef}
      className={`fixed inset-x-0 top-0 z-50 border-b ${activeNav === 'home' ? 'bg-white/85' : 'bg-[#F7F7F2]/90'} font-manrope backdrop-blur-md transition-[border-color,box-shadow] duration-200 ${
        isScrolled ? 'border-slate-900/10 shadow-[0_8px_24px_-20px_rgba(15,23,42,0.4)]' : 'border-transparent'
      }`}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <nav
          aria-label="Main Navigation"
          className="flex h-14 items-center justify-between gap-4 sm:h-16"
        >
          <button
            type="button"
            onClick={goHome}
            aria-label="Teklozy home"
            className={`flex shrink-0 cursor-pointer select-none items-center gap-2.5 rounded-lg ${focusRing}`}
          >
            <div className="flex h-9 w-9 shrink-0 items-start justify-center overflow-hidden">
              <img
                decoding="async"
                src={logoPng}
                alt=""
                className="h-[150%] w-full object-contain"
              />
            </div>
            <span aria-hidden="true" className="font-display text-2xl font-bold tracking-tight text-[#10233F]">
              Tek<span className="text-[#0088E0]">lozy</span>
            </span>
          </button>

          <div className="hidden items-center gap-0.5 text-sm font-medium lg:flex xl:gap-1">
            {links.map((l) => (
              <button
                key={l.label}
                type="button"
                onClick={l.onClick}
                aria-current={l.active ? 'page' : undefined}
                className={`min-h-[40px] cursor-pointer whitespace-nowrap rounded-full px-2.5 transition-colors xl:px-3.5 duration-150 ${focusRing} ${
                  l.active
                    ? 'bg-[#E3F1FB] font-semibold text-[#0B4F85]'
                    : 'text-slate-600 hover:bg-slate-900/5 hover:text-[#10233F]'
                }`}
              >
                {l.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {session ? (
              <div ref={profileMenuRef} className="relative hidden lg:block">
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen((prev) => !prev)}
                  aria-expanded={profileMenuOpen}
                  aria-haspopup="menu"
                  className={`min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition-colors inline-flex ${focusRing} ${
                    activeNav === 'profile' || activeNav === 'passes'
                      ? 'bg-[#E3F1FB] text-[#0B4F85]'
                      : 'bg-slate-900/5 text-[#10233F] hover:bg-slate-900/10'
                  }`}
                >
                  <User className="h-4 w-4 text-[#0088E0]" />
                  <span>{userDisplayName}</span>
                  <ChevronDown className={`h-3.5 w-3.5 text-slate-500 transition-transform ${profileMenuOpen ? 'rotate-180' : ''}`} />
                </button>

                {profileMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-48 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl z-50"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleProfileClick('profile')}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                        activeNav === 'profile'
                          ? 'bg-[#E3F1FB] text-[#0B4F85]'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <User className="h-3.5 w-3.5 text-[#0088E0]" />
                      <span>Profile</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleProfileClick('passes')}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                        activeNav === 'passes'
                          ? 'bg-[#E3F1FB] text-[#0B4F85]'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Ticket className="h-3.5 w-3.5 text-[#0088E0]" />
                      <span>Passes</span>
                    </button>
                    <div className="my-1 border-t border-slate-100" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={async () => {
                        setProfileMenuOpen(false);
                        await signOut();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Log out</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenLogin}
                className={`hidden min-h-[40px] cursor-pointer rounded-full px-3.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-900/5 hover:text-[#10233F] lg:inline-block ${focusRing}`}
              >
                Log in
              </button>
            )}
            <button
              type="button"
              onClick={onOpenContact}
              className={`hidden min-h-[40px] shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#10233F] px-5 text-sm font-semibold text-white transition-[background-color,transform] duration-150 ease-out hover:bg-[#1a3558] active:scale-[0.97] sm:inline-flex ${focusRing}`}
            >
              Book a call
            </button>
            <button
              ref={toggleRef}
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav"
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              className={`flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-[#10233F] transition-colors hover:bg-slate-900/5 lg:hidden ${focusRing}`}
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </nav>

        {mobileMenuOpen && (
          <div id="mobile-nav" className="max-h-[calc(100dvh-3.5rem)] overflow-y-auto overscroll-contain border-t border-slate-900/10 py-3 animate-in fade-in slide-in-from-top-2 duration-200 motion-reduce:animate-none lg:hidden">
            <div className="flex flex-col gap-1 text-sm font-medium">
              {links.map((l) => (
                <button
                  key={l.label}
                  type="button"
                  onClick={l.onClick}
                  aria-current={l.active ? 'page' : undefined}
                  className={`min-h-[44px] cursor-pointer rounded-xl px-3 text-left transition-colors ${focusRing} ${
                    l.active ? 'bg-[#E3F1FB] font-semibold text-[#0B4F85]' : 'text-slate-700 hover:bg-slate-900/5'
                  }`}
                >
                  {l.label}
                </button>
              ))}
              <div className="mt-2 flex flex-col gap-2 border-t border-slate-900/10 pt-3">
                {session ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        handleProfileClick('profile');
                        close();
                      }}
                      className={`min-h-[44px] w-full cursor-pointer rounded-xl border border-sky-200 bg-sky-50 text-center font-semibold text-[#0B4F85] transition-colors hover:bg-sky-100 inline-flex items-center justify-center gap-2 ${focusRing}`}
                    >
                      <User className="h-4 w-4" />
                      Profile
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleProfileClick('passes');
                        close();
                      }}
                      className={`min-h-[44px] w-full cursor-pointer rounded-xl border border-sky-200 bg-white text-center font-semibold text-[#0B4F85] transition-colors hover:bg-sky-50 inline-flex items-center justify-center gap-2 ${focusRing}`}
                    >
                      <Ticket className="h-4 w-4" />
                      Passes
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenLogin();
                      close();
                    }}
                    className={`min-h-[44px] w-full cursor-pointer rounded-xl border border-slate-900/10 bg-white text-center font-semibold text-[#10233F] transition-colors hover:bg-slate-50 ${focusRing}`}
                  >
                    Log in
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onOpenContact();
                    close();
                  }}
                  className={`min-h-[44px] w-full cursor-pointer rounded-xl bg-[#10233F] text-center font-semibold text-white transition-colors hover:bg-[#1a3558] ${focusRing}`}
                >
                  Book a call
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </header>
  );
};

export default Header;
