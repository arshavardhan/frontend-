import { useCallback, useEffect, useState } from 'react';

/**
 * AI Quest: presentation config and progress rules for `#/tunnel/ai`.
 *
 * EDITABLE STARTER CONTENT. Level titles match the headings painted into the artwork; each learning
 * group lists the existing AI Tunnel module IDs it shows, in order. Module IDs, lessons and backend
 * progress are unchanged: groups only change how the modules are presented.
 */
export const QUEST_LEVELS = [
  {
    number: 1,
    title: 'AI Foundations',
    art: '/illustrations/ai-quest-level-1.webp',
    groups: [
      { id: 'understanding-ai', title: 'Understanding AI', modules: ['AI01', 'AI02'] },
      { id: 'data-learning', title: 'Data & Learning', modules: ['AI03', 'AI04'] },
      { id: 'models-predictions', title: 'Models & Predictions', modules: ['AI05', 'AI06'] },
      { id: 'responsible-ai', title: 'Responsible AI', modules: ['AI07'] },
    ],
  },
  {
    number: 2,
    title: 'Deep Learning & GenAI',
    art: '/illustrations/ai-quest-level-2.webp',
    groups: [
      { id: 'neural-networks', title: 'Neural Networks', modules: ['AI08', 'AI09'] },
      { id: 'deep-learning', title: 'Deep Learning', modules: ['AI10', 'AI11'] },
      { id: 'genai-llms', title: 'Generative AI & LLMs', modules: ['AI12', 'AI13'] },
      { id: 'building-genai', title: 'Building with GenAI', modules: ['AI14'] },
    ],
  },
  {
    number: 3,
    title: 'Agentic AI',
    art: '/illustrations/ai-quest-level-3.webp',
    groups: [
      { id: 'agent-fundamentals', title: 'Agent Fundamentals', modules: ['AI15'] },
      { id: 'tools-function-calling', title: 'Tools & Function Calling', modules: ['AI16', 'AI17'] },
      { id: 'memory-workflows', title: 'Memory & Workflows', modules: ['AI18', 'AI19'] },
      { id: 'building-agent', title: 'Building an AI Agent', modules: ['AI20'] },
    ],
  },
];

export const QUEST_MAP_ART = '/illustrations/ai-quest-overview.webp';

/* ------------------------------------------------------------------ preview progress store */

const EMPTY = { preview: {}, visited: {} };
const storageKey = (userId) => `teklozy.aiQuest.v1.${userId || 'anonymous'}`;

function read(userId) {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey(userId)) || 'null');
    return raw && typeof raw === 'object' ? { preview: raw.preview ?? {}, visited: raw.visited ?? {} } : EMPTY;
  } catch { return EMPTY; }
}

/**
 * Browser-saved quest state, per learner:
 * - `preview`: modules completed in preview (only modules with no published lessons yet);
 * - `visited`: when each module was last opened, for Continue Learning.
 * Published modules keep their progress in the existing backend (lesson completion).
 */
export function useQuestStore(userId) {
  const [store, setStore] = useState(() => read(userId));
  useEffect(() => { setStore(read(userId)); }, [userId]);
  useEffect(() => {
    const onStorage = (e) => { if (e.key === storageKey(userId)) setStore(read(userId)); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [userId]);
  // Saved synchronously: opening a module navigates away (and unmounts this page) straight after.
  const update = useCallback((fn) => {
    const next = fn(read(userId));
    try { localStorage.setItem(storageKey(userId), JSON.stringify(next)); } catch { /* storage unavailable */ }
    setStore(next);
  }, [userId]);
  const markVisited = useCallback((moduleId) => update((s) => ({ ...s, visited: { ...s.visited, [moduleId]: Date.now() } })), [update]);
  const setPreviewDone = useCallback((moduleId, done) => update((s) => {
    const preview = { ...s.preview };
    if (done) preview[moduleId] = Date.now(); else delete preview[moduleId];
    return { ...s, preview };
  }), [update]);
  return { store, markVisited, setPreviewDone };
}

/* ------------------------------------------------------------------ progress rules */

/**
 * Merge the backend overview with preview progress. Rules:
 * - a published module uses its backend state (lessons → module completion, prerequisites);
 * - a module without published lessons is a preview module: completed when marked complete here,
 *   locked when the backend locks it and one of its prerequisites is not complete yet;
 * - a group / level is complete when all its modules are; a level is locked when all its modules are.
 */
export function buildQuest(data, store) {
  const raw = new Map();
  (data?.levels ?? []).forEach((l) => l.modules.forEach((m) => raw.set(m.id, m)));
  const done = (id) => {
    const m = raw.get(id);
    if (!m) return false;
    return m.state === 'completed' || (m.status !== 'published' && Boolean(store.preview[id]));
  };
  const moduleView = (m, index) => {
    const preview = m.status !== 'published';
    let state;
    if (!data.open) state = 'locked';
    else if (done(m.id)) state = 'completed';
    else if (!preview) state = m.state ?? 'locked';
    else if (m.state === 'locked' && (m.prerequisites ?? []).some((p) => raw.has(p) && !done(p))) state = 'locked';
    else state = store.visited[m.id] ? 'in_progress' : 'available';
    return { ...m, index, preview, state, visitedAt: store.visited[m.id] ?? 0 };
  };

  const levels = QUEST_LEVELS.map((cfg, li) => {
    const source = data?.levels?.[li];
    const modules = (source?.modules ?? []).map((m, i) => moduleView(m, i));
    const byId = new Map(modules.map((m) => [m.id, m]));
    const listed = new Set();
    const groups = cfg.groups.map((g, gi) => {
      const mods = g.modules.map((id) => byId.get(id)).filter(Boolean);
      mods.forEach((m) => listed.add(m.id));
      return { ...g, number: gi + 1, modules: mods, ...rollup(mods) };
    });
    // Modules missing from the config still show, in a final group, so nothing is hidden.
    const extra = modules.filter((m) => !listed.has(m.id));
    if (extra.length) groups.push({ id: 'more', title: 'More modules', number: groups.length + 1, modules: extra, ...rollup(extra) });
    const r = rollup(modules);
    return {
      ...cfg, id: source?.id ?? `level-${cfg.number}`, summary: source?.summary ?? '', goal: source?.goal ?? '',
      modules, groups, ...r,
      groupsCompleted: groups.filter((g) => g.state === 'completed').length,
      state: modules.length === 0 ? 'locked' : r.state,
    };
  });
  const modulesTotal = levels.reduce((n, l) => n + l.total, 0);
  const modulesCompleted = levels.reduce((n, l) => n + l.completed, 0);
  return {
    levels,
    levelsCompleted: levels.filter((l) => l.state === 'completed').length,
    modulesTotal, modulesCompleted,
    percent: modulesTotal ? Math.floor((modulesCompleted * 100) / modulesTotal) : 0,
    current: levels.find((l) => l.state !== 'completed' && l.state !== 'locked') ?? null,
  };
}

function rollup(mods) {
  const total = mods.length;
  const completed = mods.filter((m) => m.state === 'completed').length;
  const state = total > 0 && completed === total ? 'completed'
    : mods.length > 0 && mods.every((m) => m.state === 'locked') ? 'locked'
    : mods.some((m) => m.state === 'completed' || m.state === 'in_progress') ? 'in_progress' : 'available';
  return { total, completed, percent: total ? Math.floor((completed * 100) / total) : 0, state };
}

/**
 * Where the level's main button goes.
 * Continue Learning → the most recently visited incomplete, open module.
 * Start Learning → the first incomplete, open module. Review → the first module once all are done.
 */
export function levelAction(level) {
  const open = (m) => m.state !== 'locked' && m.state !== 'completed';
  const recent = level.modules.filter((m) => open(m) && m.visitedAt).sort((a, b) => b.visitedAt - a.visitedAt)[0];
  if (recent) return { kind: 'continue', label: 'Continue Learning', module: recent };
  const first = level.modules.find(open);
  if (first) return { kind: 'start', label: 'Start Learning', module: first };
  if (level.state === 'completed') return { kind: 'review', label: 'Review Level', module: level.modules[0] };
  return { kind: 'locked', label: 'Level locked', module: null };
}

export const groupOf = (level, moduleId) => level.groups.find((g) => g.modules.some((m) => m.id === moduleId)) ?? null;
