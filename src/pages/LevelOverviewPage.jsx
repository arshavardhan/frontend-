import React, { useState } from 'react';
import {
  ArrowLeft, ArrowRight, BookOpen, CheckCircle2, ChevronDown, ChevronRight, Clock3, Code2, BrainCircuit, Gift, Layers, Link2,
  Lock, Play, Rocket, Terminal, Ticket, Trophy, Zap,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import useAsync from '../hooks/useAsync';
import useLevelOverview from '../hooks/useLevelOverview';
import { levelIdentity, themeVars } from '../lib/levelThemes';
import { nextLesson, pad2 } from '../utils/journey';
import { ModuleArt } from '../components/level/LevelIcons';
import { ErrorState, LoadingState } from '../components/shared/States';
import ReadingBlocks, { Inline } from '../components/reader/ReadingBlocks';

const MAIN_PATH = 'software-development';

const STATE_TEXT = {
  completed: 'Completed',
  in_progress: 'In progress',
  available: 'Available',
  locked: 'Locked',
  awaiting_content: 'Content coming soon',
  upcoming: 'Upcoming',
};

const ACTION_BUTTON = {
  start: 'Get Started',
  enroll: 'Get Started',
  continue: 'Continue',
  review: 'Review',
  wait: 'Coming Soon',
};

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* ------------------------------------------------------------------ actions */

/** Every way into a level's content goes through here, so the hero, cards and rewards agree. */
function useLevelActions(number, reload) {
  const { navigate, run, finalizePath, triggerToast } = useApp();
  const [busy, setBusy] = useState(false);

  async function withBusy(fn) {
    setBusy(true);
    try { await fn(); } catch { /* run() and the API client already reported the error */ } finally { setBusy(false); }
  }

  /** Level 1: opens the next Development lesson, joining the course first when needed. */
  async function continueCourse() {
    const level = await api.get('journey/level', { number: 1, pathwayId: MAIN_PATH });
    let course = level?.course;
    if (course && !course.enrollmentId) {
      await api.post('journey/enrollment', { pathwayId: MAIN_PATH }).catch(() => undefined);
      await api.post('course-enrollments', { versionId: course.id });
      course = (await api.get('journey/level', { number: 1, pathwayId: MAIN_PATH }))?.course;
    }
    const lesson = nextLesson(course);
    if (lesson) navigate('lesson', { path: MAIN_PATH, lesson: lesson.id });
    else triggerToast('Every Development lesson is complete.');
  }

  /** A Stage 2/3 module at its next step: lesson, guided problem or challenge. */
  async function openNextActivity(batchId, moduleId) {
    const outline = await api.get('stage2/modules/outline', { batchId, moduleId });
    const item = outline?.next ? outline.items.find((i) => i.itemId === outline.next.itemId) : null;
    if (!item) { navigate('stage2/module', { batch: batchId, module: moduleId }); return; }
    if (item.kind === 'challenge') {
      const challenge = await api.get('stage2/challenges', { batchId, conceptId: item.conceptId }).catch(() => null);
      const storage = challenge?.storage ?? { moduleId: item.moduleId, challengeId: item.challengeId };
      navigate('stage2/ticket', { batch: batchId, module: storage.moduleId, challenge: storage.challengeId || undefined, concept: item.conceptId, outline: moduleId });
      return;
    }
    navigate('stage2/lesson', { batch: batchId, module: moduleId, concept: item.conceptId, part: item.kind });
  }

  async function openStageModule(target) {
    switch (target.completionRule) {
      case 'orientation':
        // The welcome guide completes this module when the learner finishes its last page.
        navigate('level/1/guide');
        return;
      case 'profile_setup': navigate('profile'); return;
      case 'path_exploration': await continueCourse(); return;
      case 'path_finalization':
        await finalizePath(MAIN_PATH);
        await reload();
        navigate('level/2');
        return;
      default:
    }
  }

  /** A module card: Level 1 modules are actions; Stage 2/3 modules open their outline. */
  const openModule = (module) => withBusy(async () => {
    if (!module.target) return;
    if (module.target.type === 'stage-module') await openStageModule(module.target);
    else navigate('stage2/module', { batch: module.target.batchId, module: module.target.moduleId });
  });

  /** The level's primary action, chosen by the server from the learner's state. */
  const primary = (action) => withBusy(async () => {
    if (!action) return;
    switch (action.kind) {
      case 'start':
      case 'continue':
        if (action.target.type === 'stage-module') await openStageModule(action.target);
        else await openNextActivity(action.target.batchId, action.target.moduleId);
        return;
      case 'enroll':
        await run(() => api.post(action.endpoint), `Welcome to Level ${number}.`);
        await reload();
        return;
      case 'review':
        if (action.level) navigate(`level/${action.level}`);
        else document.getElementById('lv-path')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        return;
      case 'unlock':
        navigate(`level/${action.level}`);
        return;
      default:
    }
  });

  return { busy, openModule, primary };
}

/* ------------------------------------------------------------------ parts */

function HeroTitle({ title, highlight }) {
  const at = highlight ? title.lastIndexOf(highlight) : -1;
  if (at < 0) return <h1 className="lv-hero__title">{title}</h1>;
  return (
    <h1 className="lv-hero__title">
      {title.slice(0, at).trim()} <em>{highlight}</em>{title.slice(at + highlight.length)}
    </h1>
  );
}

function ActionButton({ action, busy, className, onClick, children }) {
  const disabled = busy || !action || action.kind === 'wait';
  return (
    <button type="button" className={className} disabled={disabled} aria-busy={busy || undefined} onClick={onClick}>
      {children}
    </button>
  );
}

function Hero({ number, identity, data, action, busy, onPrimary, onBack }) {
  const hero = data?.hero;
  const label = data?.level?.label ?? identity.label;
  const art = data?.level?.artwork?.hero ?? identity.hero;
  return (
    <header className="lv-hero">
      <img className="lv-hero__art" src={art} alt={data?.level?.artwork?.heroAlt ?? ''} />
      <div className="lv-hero__shade" aria-hidden="true" />
      <div className="lv-hero__copy">
        <button type="button" className="lv-back" onClick={onBack}><ArrowLeft size={17} /> Back</button>
        <span className="lv-hero__pill">Level {number} <span aria-hidden="true">•</span> {label}</span>
        {hero ? <HeroTitle title={hero.title} highlight={hero.highlight} /> : <h1 className="lv-hero__title">{identity.title}</h1>}
        {hero?.summary && <p className="lv-hero__summary">{hero.summary}</p>}
        {action && action.kind !== 'wait' && (
          <ActionButton action={action} busy={busy} className="lv-cta" onClick={onPrimary}>
            {action.kind === 'review' ? <CheckCircle2 size={20} /> : action.kind === 'unlock' ? <Lock size={18} /> : <Play size={20} fill="currentColor" />}
            <span>{busy ? 'Opening…' : action.label}</span>
            <ArrowRight size={20} />
          </ActionButton>
        )}
        {action?.kind === 'wait' && <span className="lv-hero__note"><Clock3 size={17} /> {action.label}</span>}
      </div>
    </header>
  );
}

function StatusBanner({ number, access, curriculum, publication }) {
  if (access.state === 'locked')
    return (
      <div className="lv-banner is-locked" role="status">
        <Lock size={19} />
        <span>
          <strong>Level {number} is locked.</strong> {access.requirement}
          {publication === 'in_preparation' && ' Its content is also still being prepared, so the modules below are a preview.'}
        </span>
      </div>
    );
  if (access.state === 'in_preparation')
    return (
      <div className="lv-banner is-preparing" role="status">
        <Clock3 size={19} />
        <span><strong>Content being prepared.</strong> These planned modules {curriculum?.reviewStatus === 'proposed' ? 'are a preview and may change before they open' : 'open as soon as they are published'}.</span>
      </div>
    );
  if (access.state === 'completed')
    return (
      <div className="lv-banner is-done" role="status">
        <CheckCircle2 size={19} />
        <span><strong>Level {number} complete.</strong> You can review any module at any time.</span>
      </div>
    );
  if (!access.enrolled && access.state === 'available')
    return (
      <div className="lv-banner" role="status">
        <Rocket size={19} />
        <span><strong>Level {number} is open.</strong> Start learning to unlock your modules.</span>
      </div>
    );
  return null;
}

function ModuleCard({ module, onOpen, busy }) {
  const interactive = Boolean(module.target) && module.state !== 'locked';
  const meta = module.lessonCount != null ? plural(module.lessonCount, 'Lesson')
    : module.estimatedMinutes != null ? `${module.estimatedMinutes} min` : STATE_TEXT[module.state];
  const StateIcon = module.state === 'completed' ? CheckCircle2
    : module.state === 'locked' ? Lock
    : module.state === 'awaiting_content' || module.state === 'upcoming' ? Clock3 : ChevronRight;
  const body = (
    <>
      <span className="lv-card__num">{pad2(module.position)}</span>
      <ModuleArt icon={module.icon} />
      <strong className="lv-card__title">{module.title}</strong>
      <span className="lv-card__foot">
        <span className="lv-card__meta">
          {module.lessonCount != null ? <BookOpen size={15} /> : module.estimatedMinutes != null ? <Clock3 size={15} /> : null}
          {meta}
        </span>
        <StateIcon size={19} className="lv-card__state" aria-hidden="true" />
      </span>
    </>
  );
  const label = `Module ${pad2(module.position)}: ${module.title}. ${meta}. ${STATE_TEXT[module.state]}${module.isNext ? ', up next' : ''}.`;
  const cls = `lv-card is-${module.state} ${module.isNext ? 'is-next' : ''}`;
  if (!interactive)
    return <li><div className={cls} aria-label={label} title={STATE_TEXT[module.state]}>{body}</div></li>;
  return (
    <li>
      <button type="button" className={cls} aria-label={label} onClick={() => onOpen(module)} disabled={busy}>
        {body}
      </button>
    </li>
  );
}

/** "About this stage": the level's introduction from the backend's content/ files, collapsed by default. */
function AboutStage({ intro }) {
  if (!intro) return null;
  return (
    <details className="lv-about">
      <summary>
        <span className="lv-about__text">
          <strong>About this stage</strong>
          <small>{intro.title}{intro.minutes ? ` · ${intro.minutes} min read` : ''}</small>
        </span>
        <ChevronDown size={20} className="lv-about__chev" aria-hidden="true" />
      </summary>
      <div className="lv-about__body lr-prose">
        {intro.intro?.length > 0 && <p className="lr-intro"><Inline nodes={intro.intro} /></p>}
        <ReadingBlocks blocks={intro.blocks} />
      </div>
    </details>
  );
}

function PathGrid({ data, loading, error, reload, onOpen, onOpenGroup, busy, number }) {
  const progress = data?.progress;
  return (
    <section className="lv-path" id="lv-path" aria-labelledby="lv-path-title">
      <header className="lv-path__head">
        <h2 id="lv-path-title"><Layers size={34} className="lv-path__icon" /> Your Learning Path</h2>
        {progress && (
          <div className="lv-progress" aria-label={`${progress.modulesCompleted} of ${progress.modulesTotal} modules completed, ${progress.percent}%`}>
            <span className="lv-progress__text">{progress.modulesCompleted} / {progress.modulesTotal} Modules Completed</span>
            <span className="lv-progress__bar" aria-hidden="true"><span style={{ width: `${progress.percent}%` }} /></span>
            <span className="lv-progress__pct">{progress.percent}%</span>
          </div>
        )}
      </header>
      {error && !data ? <ErrorState message={error} onRetry={reload} />
        : !data ? (
          <ol className="lv-grid" aria-busy="true" aria-label={`Loading Level ${number} modules`}>
            {Array.from({ length: 8 }, (_, i) => <li key={i}><div className="lv-card is-skeleton tk-skeleton" /></li>)}
          </ol>
        ) : (
          <>
            <StatusBanner number={number} access={data.access} curriculum={data.curriculum} publication={data.level.publication} />
            {error && <ErrorState message={`${error} Showing the last loaded progress.`} onRetry={reload} />}
            {data.groups?.length ? (
              <ol className="lv-grid lv-grid--groups" aria-busy={loading || undefined}>
                {data.groups.map((g) => <GroupCard key={g.id} group={g} onOpen={onOpenGroup} />)}
              </ol>
            ) : (
              <ol className="lv-grid" aria-busy={loading || undefined}>
                {data.modules.map((m) => <ModuleCard key={m.id} module={m} onOpen={onOpen} busy={busy} />)}
              </ol>
            )}
          </>
        )}
    </section>
  );
}

function RewardsPanel({ number, data, identity, action, busy, onPrimary }) {
  const rewards = data?.rewards;
  const tiles = [];
  if (rewards?.xp > 0) tiles.push(<li key="xp" className="lv-reward"><Zap size={30} className="lv-reward__icon" /><strong>+{rewards.xp.toLocaleString()} XP</strong></li>);
  if (rewards?.badge) tiles.push(<li key="badge" className="lv-reward"><img src={data.level.emblem.badge ?? identity.badge} alt="" className="lv-reward__badge" /><strong>{rewards.badge.title}</strong></li>);
  for (const c of rewards?.currencies ?? []) tiles.push(<li key={c.id} className="lv-reward"><Trophy size={28} className="lv-reward__icon" /><strong>{c.amount.toLocaleString()} {c.title}</strong></li>);
  const label = !action ? 'Get Started' : action.kind === 'unlock' ? `Go to Level ${action.level}` : ACTION_BUTTON[action.kind];
  return (
    <aside className="lv-rewards" aria-labelledby="lv-rewards-title">
      <h2 id="lv-rewards-title"><Gift size={34} className="lv-rewards__icon" /> Level {number} Rewards</h2>
      {!data ? <LoadingState label="Loading rewards…" /> : (
        <>
          <p className="lv-rewards__req">{rewards.requirement}</p>
          {tiles.length ? <ul className="lv-rewards__tiles">{tiles}</ul>
            : <p className="lv-rewards__none">Rewards for this level are announced when its curriculum is published.</p>}
          <ActionButton action={action} busy={busy} className="lv-cta lv-cta--wide" onClick={onPrimary}>
            {action?.kind === 'wait' ? <Clock3 size={22} /> : action?.kind === 'unlock' ? <Lock size={20} /> : <Play size={24} fill="currentColor" />}
            <span>{label}</span>
          </ActionButton>
        </>
      )}
    </aside>
  );
}


/* ------------------------------------------------------------------ module groups */

const ITEM_KIND = { lesson: 'Reading', guided: 'Guided problem', challenge: 'Ticket' };

/** One overview card that stands for 1–3 related modules, with their combined progress. */
function GroupCard({ group, onOpen }) {
  const StateIcon = group.state === 'completed' ? CheckCircle2
    : group.state === 'locked' ? Lock
    : group.state === 'awaiting_content' || group.state === 'upcoming' ? Clock3 : ChevronRight;
  const label = `${pad2(group.position)}: ${group.title}. ${group.modulesCompleted} of ${group.modulesTotal} modules complete. ${STATE_TEXT[group.state] ?? ''}${group.isNext ? ', up next' : ''}.`;
  return (
    <li>
      <button type="button" className={`lv-gcard is-${group.state} ${group.isNext ? 'is-next' : ''}`} aria-label={label} title={group.summary} onClick={() => onOpen(group)}>
        <span className="lv-gcard__top">
          <span className="lv-card__num">{pad2(group.position)}</span>
          <ModuleArt icon={group.icon} />
        </span>
        <strong className="lv-gcard__title">{group.title}</strong>
        <span className="lv-gcard__foot">
          <span className="lv-gcard__bar"><span style={{ width: `${group.percent}%` }} /></span>
          <small>{group.modulesCompleted}/{group.modulesTotal}</small>
          <StateIcon size={18} className="lv-card__state" aria-hidden="true" />
        </span>
      </button>
    </li>
  );
}

/** A module inside an opened group: collapsible, listing its concepts (and, once enrolled, its activities). */
function GroupModule({ module, batchId, open, onToggle }) {
  const { navigate } = useApp();
  const enrolled = Boolean(module.target);
  const outline = useAsync(() => api.get('stage2/modules/outline', { batchId, moduleId: module.id }),
    [batchId, module.id], { enabled: open && enrolled && Boolean(batchId) });
  const items = outline.data?.items ?? [];
  const openItem = async (item) => {
    if (item.kind !== 'challenge') {
      navigate('stage2/lesson', { batch: batchId, module: module.id, concept: item.conceptId, part: item.kind });
      return;
    }
    const challenge = await api.get('stage2/challenges', { batchId, conceptId: item.conceptId }).catch(() => null);
    const storage = challenge?.storage ?? { moduleId: item.moduleId, challengeId: item.challengeId };
    navigate('stage2/ticket', { batch: batchId, module: storage.moduleId, challenge: storage.challengeId || undefined, concept: item.conceptId, outline: module.id });
  };
  const panelId = `lv-gm-${module.id}`;
  const meta = module.lessonCount != null ? plural(module.lessonCount, 'concept') : STATE_TEXT[module.state];
  return (
    <li className={`lv-gmod is-${module.state} ${open ? 'is-open' : ''}`}>
      <button type="button" className="lv-gmod__head" aria-expanded={open} aria-controls={panelId} onClick={onToggle}>
        <span className="lv-gmod__state" aria-hidden="true">
          {module.state === 'completed' ? <CheckCircle2 size={20} /> : module.state === 'locked' ? <Lock size={18} /> : module.state === 'awaiting_content' ? <Clock3 size={18} /> : <Play size={16} fill="currentColor" />}
        </span>
        <span className="lv-gmod__text">
          <small>Module {pad2(module.position)} · {STATE_TEXT[module.state]}</small>
          <strong>{module.title}</strong>
        </span>
        <span className="lv-gmod__meta">{meta}</span>
        <ChevronDown size={20} className="lv-gmod__chev" aria-hidden="true" />
      </button>
      {open && (
        <div id={panelId} className="lv-gmod__body">
          {/* Enrolled modules list their activities; a module awaiting content has a target only when one of its lessons can be previewed. */}
          {enrolled ? (
            outline.error ? <ErrorState message={outline.error} onRetry={outline.reload} />
              : !outline.data ? <LoadingState label="Loading module…" />
              : (
                <ol className="lv-gitems">
                  {items.map((item) => {
                    const disabled = item.state === 'locked' || item.state === 'awaiting_content';
                    return (
                      <li key={item.itemId}>
                        <button type="button" className={`lv-gitem is-${item.state}`} disabled={disabled} onClick={() => openItem(item)}>
                          <span className="lv-gitem__icon" aria-hidden="true">
                            {item.state === 'completed' ? <CheckCircle2 size={18} /> : disabled ? <Lock size={16} /> : item.kind === 'challenge' ? <Ticket size={16} /> : <BookOpen size={16} />}
                          </span>
                          <span className="lv-gitem__text">
                            <strong>{item.title}</strong>
                            <small>{ITEM_KIND[item.kind] ?? item.kind}{item.minutes ? ` · ${item.minutes} min` : ''}{item.state === 'completed' ? ' · Completed' : item.state === 'awaiting_content' ? ' · Content coming soon' : item.state === 'preview' ? ' · Preview' : ''}</small>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )
          ) : (
            <ol className="lv-gitems">
              {(module.concepts ?? []).map((c, i) => (
                <li key={c.id}>
                  <div className="lv-gitem is-static">
                    <span className="lv-gitem__icon" aria-hidden="true"><BookOpen size={16} /></span>
                    <span className="lv-gitem__text"><strong>{c.title}</strong><small>Concept {i + 1}</small></span>
                  </div>
                </li>
              ))}
              {!(module.concepts ?? []).length && <li className="lv-empty"><Clock3 size={16} /> Concepts for this module are being prepared.</li>}
            </ol>
          )}
        </div>
      )}
    </li>
  );
}

/** An opened overview card: its modules as collapsible sections, the first unfinished one open. */
function GroupDetail({ group, data, onBack }) {
  const modules = group.moduleIds.map((id) => data.modules.find((m) => m.id === id)).filter(Boolean);
  const firstOpen = (modules.find((m) => m.state !== 'completed') ?? modules[0])?.id;
  const [openIds, setOpenIds] = useState(() => new Set(firstOpen ? [firstOpen] : []));
  const toggle = (id) => setOpenIds((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  return (
    <section className="lv-path lv-group" aria-labelledby="lv-group-title">
      <header className="lv-group__head">
        <button type="button" className="lv-linkbtn" onClick={onBack}><ArrowLeft size={16} /> All modules</button>
        <h2 id="lv-group-title">{group.title}</h2>
        <p>{group.summary}</p>
        <div className="lv-progress" aria-label={`${group.modulesCompleted} of ${group.modulesTotal} modules completed, ${group.percent}%`}>
          <span className="lv-progress__text">{group.modulesCompleted} / {group.modulesTotal} Modules Completed</span>
          <span className="lv-progress__bar" aria-hidden="true"><span style={{ width: `${group.percent}%` }} /></span>
          <span className="lv-progress__pct">{group.percent}%</span>
        </div>
      </header>
      <ol className="lv-gmods">
        {modules.map((m) => (
          <GroupModule key={m.id} module={m} batchId={data.batch?.id ?? m.target?.batchId} open={openIds.has(m.id)} onToggle={() => toggle(m.id)} />
        ))}
      </ol>
    </section>
  );
}

/* ------------------------------------------------------------------ sections */

function SectionShell({ title, icon: Icon, onBack, children }) {
  return (
    <section className="lv-path lv-section" aria-labelledby="lv-section-title">
      <header className="lv-path__head">
        <h2 id="lv-section-title"><Icon size={32} className="lv-path__icon" /> {title}</h2>
        <button type="button" className="lv-linkbtn" onClick={onBack}><ArrowLeft size={16} /> Learning Path</button>
      </header>
      {children}
    </section>
  );
}

function PracticeSection({ data, number, onBack }) {
  const { navigate } = useApp();
  const batchId = data?.batch?.id;
  const practice = useAsync(() => api.get('stage2/validation-challenges', { batchId }), [batchId], { enabled: Boolean(batchId) });
  const items = practice.data?.items ?? [];
  return (
    <SectionShell title="Practice" icon={Trophy} onBack={onBack}>
      {!batchId ? <p className="lv-empty"><Lock size={18} /> Practice opens when you start Level {number}.</p>
        : practice.error ? <ErrorState message={practice.error} onRetry={practice.reload} />
        : practice.loading ? <LoadingState label="Loading practice…" />
        : items.length ? (
          <ul className="lv-list">
            {items.map((item) => (
              <li key={item.conceptId ?? item.challengeId ?? item.moduleId}>
                <button type="button" className="lv-row" onClick={() => navigate(
                  item.conceptId ? 'stage2/module' : 'stage2/ticket',
                  { batch: batchId, module: item.slotId ?? item.moduleId, challenge: item.conceptId ? undefined : item.challengeId },
                )}>
                  <span className="lv-row__icon"><Trophy size={20} /></span>
                  <span className="lv-row__text"><strong>{item.title}</strong><small>{item.slotId ?? item.moduleId} · {item.kind === 'lab' ? 'Hands-on lab' : 'Written ticket'}</small></span>
                  <ArrowRight size={18} />
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="lv-empty"><Clock3 size={18} /> Practice challenges for Level {number} are being prepared.</p>}
    </SectionShell>
  );
}

function ProjectsSection({ data, onBack }) {
  const items = [...(data?.extras?.projects ?? []), ...(data?.extras?.quests ?? [])];
  return (
    <SectionShell title="Projects" icon={Rocket} onBack={onBack}>
      {items.length ? (
        <ul className="lv-list">
          {items.map((p) => (
            <li key={p.id}>
              <div className="lv-row is-static">
                <span className="lv-row__icon"><Rocket size={20} /></span>
                <span className="lv-row__text">
                  <strong>{p.title}{p.optional ? ' (optional quest)' : ''}</strong>
                  <small>{p.summary}</small>
                  {p.skills?.length > 0 && <span className="lv-tags">{p.skills.map((s) => <span key={s}>{s}</span>)}</span>}
                </span>
                <span className="lv-chip">{p.status === 'coming_soon' ? 'Coming soon' : 'Open'}</span>
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="lv-empty"><Clock3 size={18} /> Projects for this level are being prepared.</p>}
    </SectionShell>
  );
}

function ToolsSection({ number, onBack }) {
  const { navigate } = useApp();
  const tools = useAsync(() => api.get('tools/connections'), []);
  const from = 'home';
  return (
    <SectionShell title="Tools" icon={Terminal} onBack={onBack}>
      <ul className="lv-list">
        <li>
          <button type="button" className="lv-row" onClick={() => navigate('build')}>
            <span className="lv-row__icon"><Terminal size={20} /></span>
            <span className="lv-row__text"><strong>CodeLab</strong><small>Hands-on sandbox labs with a terminal and live preview</small></span>
            <ArrowRight size={18} />
          </button>
        </li>
        <li>
          <button type="button" className="lv-row" onClick={() => navigate('tunnel/dsa', { from })}>
            <span className="lv-row__icon"><Code2 size={20} /></span>
            <span className="lv-row__text"><strong>DSA Tunnel</strong><small>Optional data structures and algorithms side quest</small></span>
            <ArrowRight size={18} />
          </button>
        </li>
        <li>
          <button type="button" className="lv-row" onClick={() => navigate('tunnel/ai', { from })}>
            <span className="lv-row__icon"><BrainCircuit size={20} /></span>
            <span className="lv-row__text"><strong>AI Tunnel</strong><small>Optional artificial intelligence side quest</small></span>
            <ArrowRight size={18} />
          </button>
        </li>
        {tools.error ? <li><ErrorState message={tools.error} onRetry={tools.reload} /></li>
          : (tools.data?.items ?? []).map((t) => (
            <li key={t.tool}>
              <div className="lv-row is-static">
                <span className="lv-row__icon"><Link2 size={20} /></span>
                <span className="lv-row__text"><strong>{t.title}</strong><small>{t.connected ? `Connected as ${t.handle}` : t.description}</small></span>
                {t.connected && t.profileUrl ? <a className="lv-chip" href={t.profileUrl} target="_blank" rel="noreferrer">Open profile</a>
                  : <span className="lv-chip">{t.connected ? 'Connected' : 'Not connected'}</span>}
              </div>
            </li>
          ))}
      </ul>
    </SectionShell>
  );
}

function CompetitionSection({ data, onBack }) {
  const { navigate } = useApp();
  const items = data?.extras?.competitions ?? [];
  return (
    <SectionShell title="Competition" icon={Trophy} onBack={onBack}>
      {items.length ? (
        <ul className="lv-list">
          {items.map((c) => {
            const open = c.status === 'available' && c.problemSlug;
            const inner = (
              <>
                <span className="lv-row__icon"><Trophy size={20} /></span>
                <span className="lv-row__text"><strong>{c.title}</strong><small>{c.summary}</small></span>
                {open ? <ArrowRight size={18} /> : <span className="lv-chip">Coming soon</span>}
              </>
            );
            return (
              <li key={c.id}>
                {open ? <button type="button" className="lv-row" onClick={() => navigate('dsa/problem', { slug: c.problemSlug })}>{inner}</button>
                  : <div className="lv-row is-static">{inner}</div>}
              </li>
            );
          })}
        </ul>
      ) : <p className="lv-empty"><Clock3 size={18} /> Competitions for this level are being prepared.</p>}
    </SectionShell>
  );
}

/* ------------------------------------------------------------------ page */

/**
 * The shared overview of every level (1–10): hero, learning path, rewards and the level's own
 * sections. All values come from GET levels/overview; the theme and artwork follow the level.
 */
export default function LevelOverviewPage({ level, section }) {
  const { navigate, currentRoute } = useApp();
  const groupId = currentRoute?.query?.group ?? null;
  const overview = useLevelOverview(level);
  const { data, error, loading, reload } = overview;
  const identity = levelIdentity(level);
  const theme = data?.level?.theme ?? identity.theme;
  const { busy, openModule, primary } = useLevelActions(level, reload);
  const action = data?.nextAction ?? null;
  const supported = data?.sections?.find((s) => s.id === section);
  const activeSection = supported ? section : null;
  const backToPath = () => navigate(`level/${level}/path`);
  const openGroup = (g) => navigate(`level/${level}/path`, { group: g.id });
  const activeGroup = !activeSection && groupId ? data?.groups?.find((g) => g.id === groupId) ?? null : null;

  return (
    <div className={`lv-page lv-theme-${theme}`} style={themeVars(theme)} data-level={level}>
      <Hero number={level} identity={identity} data={data} action={action} busy={busy}
        onPrimary={() => primary(action)} onBack={() => navigate(`level/${level}`)} />
      <div className="lv-layout">
        <div className="lv-main">
          {activeSection === 'practice' ? <PracticeSection data={data} number={level} onBack={backToPath} />
            : activeSection === 'projects' ? <ProjectsSection data={data} onBack={backToPath} />
            : activeSection === 'tools' ? <ToolsSection number={level} onBack={backToPath} />
            : activeSection === 'competition' ? <CompetitionSection data={data} onBack={backToPath} />
            : activeGroup ? <GroupDetail key={activeGroup.id} group={activeGroup} data={data} onBack={backToPath} />
            : <><AboutStage intro={data?.introduction} /><PathGrid data={data} loading={loading} error={error} reload={reload} onOpen={openModule} onOpenGroup={openGroup} busy={busy} number={level} /></>}
        </div>
        <RewardsPanel number={level} data={data} identity={identity} action={action} busy={busy} onPrimary={() => primary(action)} />
      </div>
    </div>
  );
}
