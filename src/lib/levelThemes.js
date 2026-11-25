/**
 * Colour tokens of each level, derived from the level's own emblem (public/illustrations/stages/badge-N.webp).
 * The backend's level definition names the theme; these tokens decide how it looks.
 *
 * accent     emblem colour (icons, chevrons, selected borders)
 * ink        accent text that stays readable on white and on `pale`
 * pale       tinted surface behind selected cards and the active breadcrumb
 * border     selected-card border and dividers
 * nav        selected sidebar destination
 * fill       progress fill
 * button     primary button, with `buttonText` on top (WCAG AA for the bold 18px+ label)
 * heroAccent highlighted words in the hero title, on the dark hero
 * pill       level label on the hero (defaults to heroAccent, always with dark text)
 */
export const LEVEL_THEMES = {
  emerald: { accent: '#16a34a', ink: '#15803d', pale: '#effcf3', border: '#b7e9c7', nav: '#dcf7e5', fill: 'linear-gradient(90deg, #4ade80, #16a34a)', button: 'linear-gradient(180deg, #16a34a, #15803d)', buttonText: '#ffffff', heroAccent: '#86efac' },
  azure: { pill: '#e8f0ff', accent: '#1f6bf2', ink: '#1557d6', pale: '#eef5ff', border: '#c3d8ff', nav: '#dbe8ff', fill: 'linear-gradient(90deg, #38bdf8, #1d6ef5)', button: 'linear-gradient(180deg, #2a7bff, #0656e8)', buttonText: '#ffffff', heroAccent: '#3cc2ff' },
  gold: { pill: '#f8d150', accent: '#e0a409', ink: '#8a6300', pale: '#fff8e5', border: '#f6d77f', nav: '#fdefc4', fill: 'linear-gradient(90deg, #fde047, #f5b50a)', button: 'linear-gradient(180deg, #fcd34d, #f5b50a)', buttonText: '#1b1b1b', heroAccent: '#fcc93a' },
  ember: { accent: '#ea580c', ink: '#c2410c', pale: '#fff4ec', border: '#fdd0ab', nav: '#ffe6d3', fill: 'linear-gradient(90deg, #fdba74, #f97316)', button: 'linear-gradient(180deg, #ea580c, #c2410c)', buttonText: '#ffffff', heroAccent: '#fdba74' },
  teal: { accent: '#0d9488', ink: '#0f766e', pale: '#ecfdf9', border: '#a3e8da', nav: '#ccf7ee', fill: 'linear-gradient(90deg, #5eead4, #0d9488)', button: 'linear-gradient(180deg, #0d9488, #0f766e)', buttonText: '#ffffff', heroAccent: '#5eead4' },
  indigo: { accent: '#4f46e5', ink: '#4338ca', pale: '#f0f1ff', border: '#c9ccfe', nav: '#e1e3ff', fill: 'linear-gradient(90deg, #a5b4fc, #4f46e5)', button: 'linear-gradient(180deg, #6366f1, #4338ca)', buttonText: '#ffffff', heroAccent: '#a5b4fc' },
  crimson: { accent: '#e11d48', ink: '#be123c', pale: '#fff1f4', border: '#fdc8d3', nav: '#ffe1e8', fill: 'linear-gradient(90deg, #fda4af, #e11d48)', button: 'linear-gradient(180deg, #e11d48, #be123c)', buttonText: '#ffffff', heroAccent: '#fda4af' },
  sky: { accent: '#0284c7', ink: '#0369a1', pale: '#eef9ff', border: '#b6e0fa', nav: '#d9f0fd', fill: 'linear-gradient(90deg, #7dd3fc, #0284c7)', button: 'linear-gradient(180deg, #0284c7, #0369a1)', buttonText: '#ffffff', heroAccent: '#7dd3fc' },
  'royal-amber': { accent: '#c27c0e', ink: '#92400e', pale: '#fff9ec', border: '#f3cf86', nav: '#fcebc2', fill: 'linear-gradient(90deg, #fbbf24, #d97706)', button: 'linear-gradient(180deg, #d97706, #b45309)', buttonText: '#ffffff', heroAccent: '#fbbf24' },
  orchid: { accent: '#c026d3', ink: '#a21caf', pale: '#fdf2ff', border: '#f1c0f7', nav: '#fae1fd', fill: 'linear-gradient(90deg, #f0abfc, #c026d3)', button: 'linear-gradient(180deg, #c026d3, #a21caf)', buttonText: '#ffffff', heroAccent: '#f0abfc' },
};

/**
 * What the screen shows before the level's overview arrives (and while it is loading or failed):
 * the theme, emblem and artwork of each level. The backend's level definition takes over once loaded.
 */
export const LEVEL_IDENTITY = {
  1: { theme: 'emerald', title: 'Discover', label: 'Discover', landmark: '/illustrations/stages/pedestal-1.webp' },
  2: { theme: 'azure', title: 'Learn Basics', label: 'Core Foundations', landmark: '/illustrations/level2-sidebar-castle.png' },
  3: { theme: 'gold', title: 'Learn Advanced', label: 'Advanced Development', landmark: '/illustrations/levels/level-3-landmark.png' },
  4: { theme: 'ember', title: 'Start Building', label: 'Project Workflow', landmark: '/illustrations/stages/pedestal-4.webp' },
  5: { theme: 'teal', title: 'Networking', label: 'Community', landmark: '/illustrations/stages/pedestal-5.webp' },
  6: { theme: 'indigo', title: 'Advanced Building', label: 'Production Builds', landmark: '/illustrations/stages/pedestal-6.webp' },
  7: { theme: 'crimson', title: 'Interview Prep', label: 'Interview Ready', landmark: '/illustrations/stages/pedestal-7.webp' },
  8: { theme: 'sky', title: 'Apply', label: 'Job Search', landmark: '/illustrations/stages/pedestal-8.webp' },
  9: { theme: 'royal-amber', title: 'Premium', label: 'Career Coaching', landmark: '/illustrations/stages/pedestal-9.webp' },
  10: { theme: 'orchid', title: 'Alumni Connect', label: 'Alumni', landmark: '/illustrations/stages/pedestal-10.webp' },
};

export const levelIdentity = (n) => ({
  ...(LEVEL_IDENTITY[n] ?? LEVEL_IDENTITY[1]),
  number: n,
  // Level 3's existing badge is purple; its overview uses the gold recolour that matches its theme.
  badge: n === 3 ? '/illustrations/levels/badge-3-gold.webp' : `/illustrations/stages/badge-${n}.webp`,
  hero: `/illustrations/levels/level-${n}-hero.jpg`,
});

/** CSS custom properties for a theme, applied on the level page, its sidebar and its breadcrumb. */
export function themeVars(themeKey) {
  const t = LEVEL_THEMES[themeKey] ?? LEVEL_THEMES.azure;
  return {
    '--lv-accent': t.accent,
    '--lv-ink': t.ink,
    '--lv-pale': t.pale,
    '--lv-border': t.border,
    '--lv-nav': t.nav,
    '--lv-fill': t.fill,
    '--lv-button': t.button,
    '--lv-button-text': t.buttonText,
    '--lv-hero-accent': t.heroAccent,
    '--lv-pill': t.pill ?? t.heroAccent,
    '--lv-pill-text': '#0b1a38',
  };
}

/** The level a route belongs to: `level/3`, `level/3/path`, `stage2` and `stage2/overview`. */
export function levelOfRoute(path) {
  if (path === 'stage2' || path === 'stage2/overview') return 2;
  const n = Number(/^level\/(\d+)(?:\/path)?$/.exec(path ?? '')?.[1]);
  return n >= 1 && n <= 10 ? n : null;
}

/** Canonical route of a level's overview. */
export const levelRoute = (n) => `level/${n}`;

/** Warms the cache with every level's hero, so opening a level from Home never waits for its artwork. */
export function preloadLevelArt() {
  if (typeof Image === 'undefined') return;
  for (let n = 1; n <= 10; n += 1) {
    const img = new Image();
    img.src = levelIdentity(n).hero;
  }
}
