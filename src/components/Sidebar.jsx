import React from 'react';
import { useApp } from '../context/AppContext';
import {
  Home, BookOpen, Code2, Trophy, ArrowRight, Layers, Map as MapIcon, CornerUpLeft,
  PanelLeftClose, PanelLeftOpen,
} from 'lucide-react';
import { crestTitle, rankTitle, xpProgress } from '../utils/journey';

const NAV_ITEMS = [
  { id: 'home', label: 'Home', icon: Home, route: 'home' },
  { id: 'learn', label: 'Learn', icon: BookOpen, route: 'learn' },
  { id: 'build', label: 'CodeLab', icon: Code2, route: 'build' },
  { id: 'challenges', label: 'Challenges', icon: Trophy, route: 'challenges' },
];

/** The learner's current level: its scene and its full learning path. Follows them as they level up. */
export const levelSceneRoute = (n) => (n === 1 ? 'level/1' : n === 2 ? 'stage2' : `level/${n}`);
export const levelPathRoute = (n) => (n === 1 ? 'level/1' : n === 2 ? 'stage2/overview' : `level/${n}/path`);

/** The level whose pages are on screen (`level/3`, `level/3/path`, `stage2/overview` …), or null elsewhere. */
export function viewedLevel(path) {
  if (path === 'stage2' || path === 'stage2/overview') return 2;
  const n = Number(/^level\/(\d+)(?:\/path)?$/.exec(path)?.[1]);
  return n >= 1 && n <= 10 ? n : null;
}

/** Shield crest for the learner's current journey level; text and progress are live. */
function LevelCrest({ level, title, percent, onOpen, compact }) {
  return (
    <button type="button" className={`tk-crest ${compact ? 'is-compact' : ''}`} onClick={onOpen}
      aria-label={`Your current stage: Level ${level}, ${title}, ${percent}% complete. Open it.`}
      title={compact ? `Level ${level} · ${title}` : undefined}>
      <img src="/illustrations/level-crest.png" alt="" className="tk-crest__art" />
      <span className="tk-crest__text" aria-hidden="true">
        <strong>{compact ? `L${level}` : `Level ${level}`}</strong>
        {!compact && <span>{title}</span>}
        {!compact && <span className="tk-crest__bar"><span style={{ width: `${Math.max(3, percent)}%` }} /></span>}
      </span>
    </button>
  );
}

export default function Sidebar() {
  const {
    currentRoute,
    navigate,
    xp,
    gamification,
    dashboard,
    sidebarCollapsed,
    setSidebarCollapsed,
    mobileMenuOpen,
    setMobileMenuOpen,
    currentLevel = 1,
    levelProgress = 0,
  } = useApp();

  const currentPath = currentRoute.path;

  // The level section follows the stage on screen: on Level 3's pages it shows Level 3, elsewhere the learner's own level.
  const shownLevel = viewedLevel(currentPath) ?? currentLevel;
  const pathRoute = levelPathRoute(shownLevel);
  const sceneRoute = levelSceneRoute(shownLevel);
  const levelItems = [
    { id: 'path', label: 'Learning Path', icon: Layers, route: pathRoute },
    ...(sceneRoute !== pathRoute ? [{ id: 'scene', label: `Level ${shownLevel} Overview`, icon: MapIcon, route: sceneRoute }] : []),
    ...(shownLevel !== currentLevel ? [{ id: 'mine', label: `Back to Level ${currentLevel}`, icon: CornerUpLeft, route: levelSceneRoute(currentLevel) }] : []),
  ];
  const levelActive = (item) => item.id !== 'mine' && (currentPath === item.route || (item.id === 'scene' && currentPath === `level/${shownLevel}`)
    || (item.id === 'path' && currentPath === `level/${shownLevel}/path`));
  const onLevelPage = levelItems.some(levelActive);

  const isNavActive = (item) => {
    if (item.id === 'home') {
      return !onLevelPage && (currentPath === 'home' || currentPath.startsWith('level/') || currentPath === 'discover' || currentPath.startsWith('path/')
        || currentPath.startsWith('tunnel/') || currentPath.startsWith('stage2'));
    }
    return currentPath === item.route;
  };

  const navButton = (item, active) => {
    const Icon = item.icon;
    return (
      <button
        type="button"
        key={item.id}
        className={`sidebar-nav-btn ${active ? 'is-active' : ''}`}
        onClick={() => go(item.route)}
        title={sidebarCollapsed ? item.label : undefined}
        aria-current={active ? 'page' : undefined}
      >
        <Icon size={24} strokeWidth={2} className="nav-icon" />
        <span className="nav-label">{item.label}</span>
      </button>
    );
  };

  const go = (route, query) => {
    if (query) navigate(route, query);
    else navigate(route);
    setMobileMenuOpen(false);
  };

  const progress = xpProgress({ ...gamification, totalXp: gamification?.totalXp ?? xp ?? 0 });
  const platformLevel = gamification?.platformLevel ?? 1;
  const title = gamification?.levelTitle || rankTitle(platformLevel);
  const event = dashboard?.featuredEvent ?? dashboard?.upcomingEvents?.[0] ?? null;

  return (
    <>
      {mobileMenuOpen && (
        <div className="sidebar-backdrop-overlay" onClick={() => setMobileMenuOpen(false)} aria-hidden="true" />
      )}

      <aside
        className={`app-sidebar tk-sidebar ${['tunnel/dsa', 'dsa/chapter', 'dsa/problem'].includes(currentPath) ? 'is-dark' : ''} ${sidebarCollapsed ? 'is-collapsed' : ''} ${mobileMenuOpen ? 'mobile-visible' : ''}`}
        aria-label="Main sidebar navigation"
      >
        <div className="sidebar-inner-scroll">
          <div className="tk-stagecard">
            <LevelCrest
              level={currentLevel}
              title={crestTitle(currentLevel)}
              percent={levelProgress}
              compact={sidebarCollapsed}
              onOpen={() => go(sceneRoute)}
            />
            <div className="tk-stagecard__xp" title={`${progress.percent}% of the way to XP level ${platformLevel + 1}`}>
              <span>Lv. {platformLevel} · {title}</span>
              <small>{progress.xp.toLocaleString()} / {progress.to.toLocaleString()} XP</small>
            </div>
          </div>

          <h2 className="tk-navhead">Menu</h2>
          <nav className="sidebar-nav-list" aria-label="Primary sections">
            {NAV_ITEMS.map((item) => navButton(item, isNavActive(item)))}
          </nav>

          <h2 className="tk-navhead">
            {shownLevel === currentLevel ? 'Your level' : 'Viewing'} <span className="tk-navhead__pill">Level {shownLevel}</span>
          </h2>
          <nav className="sidebar-nav-list" aria-label={`Level ${shownLevel} pages`}>
            {levelItems.map((item) => navButton(item, levelActive(item)))}
          </nav>

          <div className="tk-promo">
            <img src="/illustrations/promo-trophy.png" alt="" className="tk-promo__art" />
            {event ? (
              <>
                <span className="tk-promo__tag">Live event</span>
                <strong>{event.title}</strong>
                <p>
                  {event.description || new Date(event.startsAt || event.starts_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                </p>
                <button type="button" className="tk-promo__btn" onClick={() => go('home')}>
                  See events <ArrowRight size={16} />
                </button>
              </>
            ) : (
              <>
                <span className="tk-promo__tag">Hands-on</span>
                <strong>Teklozy CodeLab</strong>
                <p>Fix real bugs in your own sandbox with a terminal and live preview.</p>
                <button type="button" className="tk-promo__btn" onClick={() => go('build')}>
                  Open CodeLab <ArrowRight size={16} />
                </button>
              </>
            )}
          </div>
        </div>

        <div className="sidebar-footer-collapse">
          <button
            type="button"
            className="collapse-action-btn"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!sidebarCollapsed}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={18} /> : (<><PanelLeftClose size={18} /><span>Collapse Sidebar</span></>)}
          </button>
        </div>
      </aside>
    </>
  );
}
