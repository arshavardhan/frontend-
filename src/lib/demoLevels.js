/**
 * Guest preview copy of the backend's level definitions (tecklozy backend:
 * src/stages/stage-N/…/stageNLevel.registry.ts). Only the guest workspace reads this file;
 * signed-in learners always get GET levels/overview from the server. Keep the two in step.
 */
import { levelIdentity } from './levelThemes';
import generatedContent from './generatedContent';

const MODULE_GROUPS = generatedContent.moduleGroups ?? {};

const planned = (n, titles) => titles.map(([title, icon], i) => ({ id: `L${n}-${String(i + 1).padStart(2, '0')}`, title, icon }));

const PREPARING = "Completion requirements will be published with this level's curriculum.";

export const DEMO_LEVELS = {
  1: {
    id: 'discover', hero: { title: 'Explore Your Tech Future', highlight: 'Tech Future', summary: 'Get to know the Developer course, set up your profile and explore how software is built.' },
    summary: 'Get to know the Developer course, set up your profile and explore how software is designed, built and deployed.',
    publication: 'published', curriculum: { kind: 'stage-modules' }, sections: ['practice'],
    completion: 'Complete all {modules} Discover modules and the Discover lessons to unlock Level 2.',
  },
  2: {
    id: 'core-foundations', hero: { title: 'Build a Strong Foundation', highlight: 'Foundation', summary: 'Learn how real applications work, then prove it by fixing and building them in a real workspace.' },
    summary: 'Development Basics, with hands-on tickets and labs.',
    publication: 'published', curriculum: { kind: 'batch', batchId: 'development-basics' }, sections: ['practice', 'projects', 'tools', 'competition'],
    completion: 'Complete all {modules} modules, then pass the qualification ticket to unlock Level 3.',
  },
  3: {
    id: 'advanced-development', hero: { title: 'Build Like a Senior Engineer', highlight: 'Senior Engineer', summary: 'Design, scale and operate the repair-booking system: architecture, performance, security and safe releases under real constraints.' },
    summary: 'Deep-dive into architecture, systems design and performance.',
    publication: 'published', curriculum: { kind: 'batch', batchId: 'development-advanced' }, sections: ['practice', 'projects', 'tools', 'competition'],
    completion: 'Complete all {modules} modules to finish Level 3.',
  },
  4: { id: 'start-building', hero: { title: 'Build Real Projects', highlight: 'Real Projects', summary: 'Plan, build and ship a real product with a professional team workflow.' }, modules: planned(4, [['Project Planning', 'list'], ['Git & Team Workflow', 'git'], ['Build Your First Project', 'hammer'], ['Code Review', 'review']]) },
  5: { id: 'networking', hero: { title: 'Grow Your Network', highlight: 'Your Network', summary: 'Connect with mentors, professionals and peers who help you grow faster.' }, modules: planned(5, [['Your Developer Brand', 'user'], ['Mentor Sessions', 'mentor'], ['Study Groups', 'users'], ['Community Events', 'calendar']]) },
  6: { id: 'advanced-building', hero: { title: 'Ship Production Projects', highlight: 'Production Projects', summary: 'Build larger, production-grade projects and contribute to team builds.' }, modules: planned(6, [['Production-Grade Projects', 'rocket'], ['Testing at Scale', 'flask'], ['Team Builds', 'users'], ['Deploy & Monitor', 'activity']]) },
  7: { id: 'interview-prep', hero: { title: 'Ace Your Interviews', highlight: 'Interviews', summary: 'Practise technical problems, system design and behavioural interviews.' }, modules: planned(7, [['DSA Interview Practice', 'code'], ['System Design Interviews', 'network'], ['Behavioural Interviews', 'message'], ['Mock Interviews', 'mic']]) },
  8: { id: 'apply', hero: { title: 'Land the Right Role', highlight: 'Right Role', summary: 'Apply to roles that match your verified skills, and track every application.' }, modules: planned(8, [['Resume & Portfolio', 'file'], ['Job Matching', 'target'], ['Application Tracker', 'list'], ['Offer Negotiation', 'handshake']]) },
  9: { id: 'premium', hero: { title: 'Accelerate Your Career', highlight: 'Your Career', summary: 'Mentor coaching, salary benchmarks and one-to-one reviews.' }, modules: planned(9, [['Mentor Coaching', 'mentor'], ['Salary Benchmarks', 'chart'], ['One-to-One Reviews', 'review'], ['Career Strategy', 'compass']]) },
  10: { id: 'alumni-connect', hero: { title: 'Give Back and Keep Growing', highlight: 'Keep Growing', summary: 'Join the alumni network, mentor new learners and keep learning.' }, modules: planned(10, [['Alumni Network', 'globe'], ['Mentor New Learners', 'heart'], ['Give-Back Projects', 'sparkles'], ['Lifelong Learning', 'infinity']]) },
};

/** Same grouping as the backend's levelOverview `groups` (moduleGroups.rules.ts). */
function groupState(states) {
  if (states.length && states.every((x) => x === 'completed')) return 'completed';
  if (states.some((x) => x === 'in_progress' || x === 'completed')) return 'in_progress';
  return ['available', 'locked', 'awaiting_content', 'upcoming'].find((x) => states.includes(x)) ?? 'locked';
}
/** Same as the backend's cardsInGroupOrder: modules listed and numbered 01, 02, … in the cards' learning order. */
function cardsInGroupOrder(groups, cards) {
  const rank = new Map(groups.flatMap((g) => g.modules).map((id, i) => [id, i]));
  return [...cards]
    .sort((a, b) => (rank.get(a.id) ?? 1e6 + a.position) - (rank.get(b.id) ?? 1e6 + b.position))
    .map((c, i) => ({ ...c, position: i + 1 }));
}

function groupCards(groups, cards) {
  const index = new Map(cards.map((c, i) => [c.id, i]));
  return groups
    .map((g) => ({ g, list: g.modules.filter((id) => index.has(id)).map((id) => cards[index.get(id)]) }))
    .filter((x) => x.list.length)
    .map(({ g, list }, i) => {
      const completed = list.filter((c) => c.state === 'completed').length;
      const counted = list.filter((c) => c.lessonCount != null);
      return {
        id: g.id, position: i + 1, title: g.title, summary: g.summary, icon: list[0].icon,
        moduleIds: list.map((c) => c.id), modules: list.map((c) => ({ id: c.id, title: c.title, state: c.state })),
        modulesCompleted: completed, modulesTotal: list.length,
        lessonsTotal: counted.length ? counted.reduce((n, c) => n + c.lessonCount, 0) : null,
        percent: Math.floor((completed * 100) / list.length), state: groupState(list.map((c) => c.state)),
        status: list.some((c) => c.status === 'published') ? 'published' : list[0].status, isNext: list.some((c) => c.isNext),
      };
    });
}

const TRACK_ICONS = { 'ui-ux': 'pen', frontend: 'layout', backend: 'server', database: 'database', deployment: 'cloud', quality: 'shield' };
const STAGE_ICONS = { welcome: 'compass', 'developer-profile': 'user', 'explore-paths': 'map', 'plan-career': 'target' };

/**
 * Builds the same response as GET levels/overview from the guest state. `ctx` supplies the demo
 * backend's own derived state so this file stays free of its internals.
 */
export function demoLevelOverview(n, ctx) {
  const def = DEMO_LEVELS[n];
  const identity = levelIdentity(n);
  const isPlanned = Boolean(def.modules);
  let modules;
  let enrolled = true;
  let enrollEndpoint = null;
  let batch = null;
  if (n === 1) {
    modules = ctx.stageModules().modules.map((m) => ({
      id: m.key, position: m.position, title: m.title, icon: STAGE_ICONS[m.key] ?? 'compass', track: null, lessonCount: null,
      estimatedMinutes: m.estimatedMinutes, status: 'published', state: m.isCompleted ? 'completed' : m.isLocked ? 'locked' : 'available',
      target: { type: 'stage-module', key: m.key, completionRule: m.completionRule },
    }));
  } else if (!isPlanned) {
    const batchId = def.curriculum.batchId;
    // Content review: the guest preview treats every batch as enrolled so nothing is locked.
    enrolled = true;
    enrollEndpoint = n === 2 ? 'stage2/enrollment' : null;
    batch = enrolled ? { id: batchId, title: batchId === 'development-basics' ? 'Development Basics' : 'Development Advanced' } : null;
    modules = ctx.curriculum(batchId).map((m, i) => {
      const awaiting = m.status !== 'published';
      // An unpublished Level 3 module opens when one of its concepts has a reading to preview.
      const previewable = awaiting && (m.concepts ?? []).some((c) => generatedContent.previews?.[c.id]);
      return {
        id: m.id, position: i + 1, title: m.title ?? m.id, icon: TRACK_ICONS[m.track] ?? 'code', track: m.track,
        lessonCount: m.concepts?.length ?? null, estimatedMinutes: null, status: awaiting ? 'awaiting_content' : 'published',
        state: awaiting ? 'awaiting_content' : enrolled ? m.state : 'locked',
        target: (awaiting && !previewable) || !enrolled ? null : { type: 'batch-module', batchId, moduleId: m.id },
        concepts: (m.concepts ?? []).map((c) => ({ id: c.id, title: c.title })),
      };
    });
  } else {
    enrolled = false;
    modules = def.modules.map((m, i) => ({ ...m, position: i + 1, track: null, lessonCount: null, estimatedMinutes: null, status: 'upcoming', state: 'upcoming', target: null }));
  }
  const groupList = !isPlanned && n > 1 ? MODULE_GROUPS[def.curriculum?.batchId] : null;
  if (groupList) modules = cardsInGroupOrder(groupList, modules);
  const nextId = (modules.find((m) => m.state === 'in_progress') ?? modules.find((m) => m.state === 'available'))?.id;
  modules = modules.map((m) => ({ ...m, isNext: m.id === nextId }));
  const completed = modules.filter((m) => m.state === 'completed').length;
  const counted = modules.filter((m) => m.lessonCount != null);
  const progress = {
    modulesCompleted: completed, modulesTotal: modules.length,
    percent: modules.length ? Math.floor((completed * 100) / modules.length) : 0,
    lessonsTotal: counted.length ? counted.reduce((s, m) => s + m.lessonCount, 0) : null,
    publishedModules: modules.filter((m) => m.status === 'published').length,
  };
  // The guest preview keeps every level open for testing, so nothing is locked here.
  const state = isPlanned ? 'in_preparation'
    : enrolled && completed === modules.length ? 'completed'
    : enrolled && (completed > 0 || modules.some((m) => m.state === 'in_progress')) ? 'in_progress' : 'available';
  const next = modules.find((m) => m.isNext);
  const nextAction = state === 'in_preparation' ? { kind: 'wait', label: 'Content being prepared' }
    : !enrolled && enrollEndpoint ? { kind: 'enroll', label: 'Start Learning', endpoint: enrollEndpoint }
    : state === 'completed' || !next?.target ? { kind: 'review', label: 'Review Modules', level: null }
    : { kind: state === 'in_progress' ? 'continue' : 'start', label: state === 'in_progress' ? 'Continue' : 'Start Learning', target: next.target };
  const journeyLevel = ctx.journeyLevel(n);
  const sections = (def.sections ?? []).map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1), available: true }));
  return {
    level: {
      number: n, id: def.id, title: identity.title, label: identity.label, summary: def.summary ?? def.hero.summary, outcomes: [],
      emblem: { badge: identity.badge, icon: 'compass' }, theme: identity.theme,
      artwork: { hero: identity.hero, heroAlt: '', landmark: identity.landmark, landmarkAlt: '' },
      publication: isPlanned ? 'in_preparation' : 'published',
    },
    hero: def.hero,
    introduction: generatedContent.introductions?.[n] ?? null,
    access: { state, unlocked: true, enrolled, requirement: null, details: null },
    batch,
    curriculum: { kind: isPlanned ? 'planned' : def.curriculum.kind, reviewStatus: isPlanned ? 'proposed' : 'approved' },
    progress,
    modules,
    groups: !isPlanned && MODULE_GROUPS[def.curriculum?.batchId] ? groupCards(MODULE_GROUPS[def.curriculum.batchId], modules) : null,
    rewards: {
      xp: journeyLevel?.rewardXp ?? 0,
      badge: journeyLevel?.badge ? { id: journeyLevel.badge, title: `Level ${n} Badge` } : null,
      currencies: [],
      requirement: (def.completion ?? PREPARING).replaceAll('{modules}', String(modules.length)),
    },
    sections,
    nextAction,
    extras: { projects: ctx.projects(n), competitions: n === 2 || n === 3 ? ctx.competitions() : [], quests: [] },
  };
}
