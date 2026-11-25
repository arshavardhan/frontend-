import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { makeApp } from './mockApp';

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../src/context/AppContext', () => ({ useApp: () => globalThis.__app }));
vi.mock('../../src/lib/api', () => ({
  api: { get, post, put: vi.fn(), patch: vi.fn() },
  errorMessage: (e) => e.message,
  ApiError: class ApiError extends Error {},
}));

const { default: LevelOverviewPage } = await import('../../src/pages/LevelOverviewPage');
const { default: FoundationWorkPage } = await import('../../src/pages/FoundationWorkPage');
const { default: ReadingBlocks } = await import('../../src/components/reader/ReadingBlocks');
const { default: LessonReader } = await import('../../src/components/reader/LessonReader');
const { resetLevelOverviews } = await import('../../src/hooks/useLevelOverview');

function routeGet(map) {
  get.mockImplementation((path, params) => {
    const v = map[path];
    if (v === undefined) return Promise.reject(new Error(`unexpected ${path}`));
    return Promise.resolve(typeof v === 'function' ? v(params) : v);
  });
}

beforeEach(() => {
  get.mockReset();
  post.mockReset();
  post.mockResolvedValue({ ok: true });
  resetLevelOverviews();
  window.scrollTo = vi.fn();
  window.matchMedia = vi.fn(() => ({ matches: true, addListener() {}, removeListener() {} }));
});

const batchId = 'development-basics';
const card = (id, position, title, state, concepts) => ({
  id, position, title, icon: 'server', track: 'backend', lessonCount: concepts.length, estimatedMinutes: null,
  status: 'published', state, isNext: state === 'available', target: { type: 'batch-module', batchId, moduleId: id }, concepts,
});
const modules = [
  card('BE01', 7, 'Client-Server & HTTP', 'completed', [{ id: 'S2-04-C01', title: 'Client-Server Architecture' }, { id: 'S2-04-C02', title: 'HTTP Protocol' }]),
  card('BE02', 8, 'HTTP Semantics & REST', 'available', [{ id: 'S2-04-C03', title: 'HTTP Methods' }]),
];
const overview = {
  level: { number: 2, id: 'learn-basics', title: 'Learn Basics', label: 'Core Foundations', summary: '', outcomes: [], emblem: { badge: '/b.webp', icon: 'code' }, theme: 'azure', artwork: { hero: '/h.jpg', heroAlt: '', landmark: '/l.png', landmarkAlt: '' }, publication: 'published' },
  hero: { title: 'Build a Strong Foundation', highlight: 'Foundation', summary: 'Learn.' },
  access: { state: 'in_progress', unlocked: true, enrolled: true, requirement: null, details: null },
  batch: { id: batchId, title: 'Development Basics' },
  curriculum: { kind: 'batch', reviewStatus: 'approved' },
  progress: { modulesCompleted: 1, modulesTotal: 2, percent: 50, lessonsTotal: 3, publishedModules: 2 },
  modules,
  groups: [{
    id: 'client-server-http', position: 1, title: 'Client, Server & HTTP', summary: 'How clients talk to servers.', icon: 'server',
    moduleIds: ['BE01', 'BE02'], modules: modules.map((m) => ({ id: m.id, title: m.title, state: m.state })),
    modulesCompleted: 1, modulesTotal: 2, lessonsTotal: 3, percent: 50, state: 'in_progress', status: 'published', isNext: true,
  }],
  rewards: { xp: 50, badge: null, currencies: [], requirement: 'Complete all modules.' },
  sections: [],
  nextAction: { kind: 'continue', label: 'Continue', target: { type: 'batch-module', batchId, moduleId: 'BE02' } },
  extras: { projects: [], competitions: [], quests: [] },
};
const outline = (moduleId, items) => ({
  module: { id: moduleId, code: moduleId, title: moduleId === 'BE01' ? 'Client-Server & HTTP' : 'HTTP Semantics & REST', concepts: [] },
  progress: { itemsCompleted: items.filter((i) => i.state === 'completed').length, itemsTotal: items.length, percent: 0 },
  items, next: null,
});
const be02Items = [
  { itemId: 'S2-04-C03:lesson', kind: 'lesson', conceptId: 'S2-04-C03', title: 'HTTP Methods', minutes: 8, state: 'available' },
  { itemId: 'S2-04-C03:challenge', kind: 'challenge', conceptId: 'S2-04-C03', title: 'Ticket: status codes', minutes: null, state: 'locked' },
];

describe('Level 2 overview groups', () => {
  it('shows one card per group with its modules and combined progress, and opens it with ?group=', async () => {
    globalThis.__app = makeApp({ statuses: ['completed', 'current'] });
    routeGet({ 'levels/overview': overview });
    render(<LevelOverviewPage level={2} />);
    const cardBtn = await screen.findByRole('button', { name: /01: client, server & http\. 1 of 2 modules complete\. in progress, up next/i });
    // Compact card: header only (number, title, progress); module titles show when it is opened.
    expect(cardBtn.textContent).not.toContain('HTTP Semantics & REST');
    expect(cardBtn.textContent).toContain('1/2');
    expect(screen.queryByRole('button', { name: /module 07/i })).toBeNull();
    fireEvent.click(cardBtn);
    expect(globalThis.__app.navigate).toHaveBeenCalledWith('level/2/path', { group: 'client-server-http' });
  });

  it('opens a group as collapsible modules listing their activities', async () => {
    globalThis.__app = makeApp({ statuses: ['completed', 'current'], currentRoute: { path: 'level/2/path', query: { group: 'client-server-http' } } });
    routeGet({ 'levels/overview': overview, 'stage2/modules/outline': (p) => outline(p.moduleId, be02Items) });
    render(<LevelOverviewPage level={2} />);
    expect(await screen.findByRole('heading', { name: 'Client, Server & HTTP' })).toBeTruthy();
    const be01 = screen.getByRole('button', { name: /client-server & http/i, expanded: false });
    const be02 = screen.getByRole('button', { name: /http semantics & rest/i, expanded: true });
    expect(be01).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: /http methods/i }));
    expect(globalThis.__app.navigate).toHaveBeenCalledWith('stage2/lesson', { batch: batchId, module: 'BE02', concept: 'S2-04-C03', part: 'lesson' });
    expect(screen.getByRole('button', { name: /ticket: status codes/i }).disabled).toBe(true);
    fireEvent.click(be02);
    expect(screen.queryByRole('button', { name: /http methods/i })).toBeNull();
  });
});

const reading = {
  title: 'Client-Server Architecture',
  intro: [{ t: 'text', v: 'A shop’s checkout form refuses quantities above 10.' }],
  blocks: [
    { type: 'objectives', title: "In this lesson, you'll learn", items: [[{ t: 'text', v: 'Where rules live' }]] },
    { type: 'heading', level: 2, id: 'what-it-does', content: [{ t: 'text', v: 'What it does' }] },
    { type: 'paragraph', content: [{ t: 'text', v: 'Clients send requests; ' }, { t: 'strong', c: [{ t: 'text', v: 'servers decide' }] }, { t: 'text', v: '.' }] },
    { type: 'code', language: 'javascript', code: "if (qty > 10) showError('Max 10');" },
  ],
  outline: [{ id: 'what-it-does', title: 'What it does' }],
};
const be01Items = [
  { itemId: 'S2-04-C01:lesson', kind: 'lesson', conceptId: 'S2-04-C01', title: 'Client-Server Architecture', minutes: 8, state: 'available' },
  { itemId: 'S2-04-C01:guided', kind: 'guided', conceptId: 'S2-04-C01', title: 'Guided problem: 250 units', minutes: 6, state: 'locked' },
];

describe('Lesson reader', () => {
  it('shows the concept reading in the reader with the group outline and only the formats that exist', async () => {
    const q = { batch: batchId, module: 'BE01', concept: 'S2-04-C01', part: 'lesson' };
    globalThis.__app = makeApp({ currentRoute: { path: 'stage2/lesson', query: q, raw: 'x' } });
    routeGet({
      'levels/overview': overview,
      'stage2/lessons': {
        itemId: 'S2-04-C01:lesson', conceptId: 'S2-04-C01', moduleId: 'BE01', title: 'Client-Server Architecture', kind: 'lesson',
        position: { index: 1, of: 2 }, minutes: 8, completed: false, reading,
        formats: { read: true, visual: null, watch: null },
        tabs: { resources: [{ title: 'MDN', publisher: 'MDN Web Docs', url: 'https://developer.mozilla.org/', supports: 'x' }], notes: { body: '', revision: 0 } },
      },
      'stage2/modules/outline': (p) => outline(p.moduleId, p.moduleId === 'BE01' ? be01Items : be02Items),
    });
    render(<FoundationWorkPage lesson />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Client-Server Architecture' })).toBeTruthy();
    expect(screen.getByText('A shop’s checkout form refuses quantities above 10.')).toBeTruthy();
    expect(screen.getByText('Where rules live')).toBeTruthy();
    expect(screen.getByText('servers decide').tagName).toBe('STRONG');
    expect(screen.queryByRole('tablist', { name: 'Lesson format' })).toBeNull();
    expect(screen.getByText('Lesson 1 of 2')).toBeTruthy();
    // The outline shows both modules of the card; the other module loads its own items.
    expect((await screen.findAllByText('HTTP Semantics & REST')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /mark complete/i }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('stage2/lessons/complete', { batchId, conceptId: 'S2-04-C01', part: 'lesson' }));
    fireEvent.click(screen.getAllByRole('button', { name: /learning path/i })[0]);
    expect(globalThis.__app.navigate).toHaveBeenCalledWith('level/2/path', { group: 'client-server-http' });
  });

  it('offers Visual and Watch only when they exist, and embeds only validated players', () => {
    const nav = { sections: [] };
    const { rerender } = render(
      <LessonReader nav={nav} currentId="a" title="T" blocks={[]} formats={{ read: true, visual: { title: null, images: [{ src: '/api/content-media/x/a.png', alt: 'Flow', caption: 'Cap' }] }, watch: { source: { kind: 'embed', provider: 'youtube', videoId: 'dQw4w9WgXcQ', embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0' }, poster: null, captions: null, transcript: [{ type: 'paragraph', content: [{ t: 'text', v: 'Hello' }] }] } }} onBack={() => {}} />,
    );
    expect(screen.getAllByRole('tab').map((t) => t.textContent.trim())).toEqual(['Read', 'Visual', 'Watch']);
    fireEvent.click(screen.getByRole('tab', { name: /visual/i }));
    expect(screen.getByRole('img', { name: 'Flow' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /watch/i }));
    expect(document.querySelector('iframe').getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0');
    expect(screen.getByText('Transcript')).toBeTruthy();
    rerender(<LessonReader nav={nav} currentId="b" title="T" blocks={[]} formats={{ read: true, visual: null, watch: { source: { kind: 'embed', embedUrl: 'https://evil.example/x' }, transcript: null } }} onBack={() => {}} />);
    fireEvent.click(screen.getByRole('tab', { name: /watch/i }));
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('renders reading blocks as text, never as HTML, and drops unsafe links and images', () => {
    render(
      <ReadingBlocks blocks={[
        { type: 'paragraph', content: [{ t: 'text', v: '<script>alert(1)</script>' }, { t: 'link', href: 'javascript:alert(1)', c: [{ t: 'text', v: 'bad link' }] }] },
        { type: 'image', src: 'http://evil.example/x.png', alt: 'x', caption: null },
        { type: 'table', align: [null], header: [[{ t: 'text', v: 'Term' }]], rows: [[[{ t: 'text', v: 'Client' }]]] },
      ]} />,
    );
    expect(document.querySelector('script')).toBeNull();

    expect(document.querySelector('a')).toBeNull();
    expect(screen.getByText(/bad link/)).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByRole('columnheader', { name: 'Term' })).toBeTruthy();
  });
});
