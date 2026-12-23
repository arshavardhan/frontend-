// Site-wide navigation requests (navbar and footer → App view switcher).
//
// The navbar and footer are shared by every view, but only App knows how to
// switch views. Instead of threading new callbacks through every page, they
// dispatch a navigation request that App listens for.

export type HomeSection = 'services' | 'how-we-work';
/** 'achievements' or 'level-<n>' (e.g. 'level-6'); empty string = top of the page. */
export type CareerLevelsAnchor = '' | 'achievements' | `level-${number}`;

export type SiteNavigationRequest =
  | { view: 'home'; section?: HomeSection }
  | { view: 'career-levels'; anchor?: CareerLevelsAnchor };

export const SITE_NAVIGATE_EVENT = 'teklozy:navigate';

/** TekOne (the learning section, formerly "Career Levels"). */
export const CAREER_LEVELS_HASH = '#tekone';
/** Old address, still accepted so existing links keep working. */
export const LEGACY_CAREER_LEVELS_HASH = '#career-levels';
export const HOME_SECTIONS: HomeSection[] = ['services', 'how-we-work'];

export function siteNavigate(request: SiteNavigationRequest) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<SiteNavigationRequest>(SITE_NAVIGATE_EVENT, { detail: request }));
}

/** Reads '#tekone' or '#tekone/<anchor>' (and the old '#career-levels' forms). Returns null for other hashes. */
export function readCareerLevelsAnchor(hash: string, path = ''): CareerLevelsAnchor | null {
  if ((path === '/tekone' || path === '/career-levels') && !hash) return '';
  const base = [CAREER_LEVELS_HASH, LEGACY_CAREER_LEVELS_HASH].find((h) => hash === h || hash.startsWith(`${h}/`));
  if (!base) return null;
  const rest = hash.slice(base.length + 1);
  if (rest === 'achievements') return 'achievements';
  if (/^level-\d{1,2}$/.test(rest)) return rest as CareerLevelsAnchor;
  return '';
}

/** Reads '#services' or '#how-we-work'. */
export function readHomeSection(hash: string): HomeSection | null {
  const id = hash.replace(/^#/, '');
  return (HOME_SECTIONS as string[]).includes(id) ? (id as HomeSection) : null;
}

export function careerLevelsHash(anchor: CareerLevelsAnchor = '') {
  return anchor ? `${CAREER_LEVELS_HASH}/${anchor}` : CAREER_LEVELS_HASH;
}

export function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}
