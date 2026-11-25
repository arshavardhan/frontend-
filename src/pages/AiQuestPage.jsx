import React, { useEffect, useId, useState } from 'react';
import {
  ArrowLeft, ArrowRight, BrainCircuit, Layers, Sparkles, Lock, CheckCircle2, ChevronDown, ChevronRight, Play,
  Circle, CircleDot, Eye, RotateCcw, Target, Clock3,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import useAsync from '../hooks/useAsync';
import { ErrorState, LoadingState } from '../components/shared/States';
import { QUEST_MAP_ART, buildQuest, groupOf, levelAction, useQuestStore } from '../lib/aiQuest';
import '../styles/ai-quest.css';

/**
 * AI Quest (the AI Tunnel as a three-level quest).
 *   #/tunnel/ai                          the illustrated map, one clickable target per level
 *   #/tunnel/ai/level/<n>                a level: artwork + Level Overview panel with learning groups
 *   #/tunnel/ai/level/<n>/module/<id>    preview view for a module whose lessons are not published yet
 * Published modules open the existing module page (`stage2/module`). Data: GET tunnels/overview.
 */
export default function AiQuestPage() {
  const { currentRoute, navigate, user } = useApp();
  const from = currentRoute.query.from === 'stage2' ? 'stage2' : 'home';
  const match = currentRoute.path.match(/^tunnel\/ai\/level\/(\d)(?:\/module\/([A-Za-z0-9-]+))?$/);
  const levelNumber = Number(match?.[1] ?? 0);
  const moduleId = match?.[2] ?? null;
  const { data, error, loading, reload } = useAsync(() => api.get('tunnels/overview', { tunnelId: 'ai' }), []);
  const { store, markVisited, setPreviewDone } = useQuestStore(user?.id);

  useEffect(() => { window.scrollTo?.(0, 0); }, [currentRoute.path]);

  if (error) return <div className="aq"><ErrorState message={error} onRetry={reload} /></div>;
  if (loading && !data) return <div className="aq"><LoadingState label="Loading the AI Quest…" /></div>;
  if (!data) return null;

  const quest = buildQuest(data, store);
  const level = quest.levels.find((l) => l.number === levelNumber) ?? null;

  /** Opens a module: published → the existing module page; otherwise → its preview view. */
  const openModule = (lvl, m) => {
    markVisited(m.id);
    if (m.preview) navigate(`tunnel/ai/level/${lvl.number}/module/${m.id}`, { from });
    else navigate('stage2/module', { batch: data.batchId, module: m.id, tunnel: 'ai', level: lvl.number, from });
  };
  const goLevel = (n, extra = {}) => navigate(`tunnel/ai/level/${n}`, { from, ...extra });
  const goMap = () => navigate('tunnel/ai', { from });

  if (level && moduleId) {
    const m = level.modules.find((x) => x.id === moduleId);
    if (!m) return <div className="aq"><ErrorState message="This module is not part of this level." /></div>;
    return <PreviewModule level={level} module={m} onBack={() => goLevel(level.number, { group: groupOf(level, m.id)?.id })}
      onOpen={(next) => openModule(level, next)} onToggle={(done) => setPreviewDone(m.id, done)} goMap={goMap} />;
  }
  if (level) return <QuestLevel key={level.number} level={level} initialGroup={currentRoute.query.group} onBack={goMap} onOpen={(m) => openModule(level, m)} />;
  return <QuestMap quest={quest} from={from} navigate={navigate} goLevel={goLevel} />;
}

const LEVEL_ICONS = [BrainCircuit, Layers, Sparkles];
const pad2 = (n) => String(n).padStart(2, '0');
const STATE_TEXT = { completed: 'Completed', in_progress: 'In progress', available: 'Not started', locked: 'Locked' };

/* ================================================================== map */

function QuestMap({ quest, from, navigate, goLevel }) {
  const { levels } = quest;
  return (
    <div className="aq aq--map">
      <section className="aq-stage" aria-label="AI Quest map">
        <header className="aq-float aq-float--head">
          <button type="button" className="aq-chipbtn" onClick={() => navigate(from)}><ArrowLeft size={16} aria-hidden="true" /> {from === 'home' ? 'Home' : 'Stage 2'}</button>
          <div className="aq-float__title">
            <span className="aq-float__tile" aria-hidden="true"><BrainCircuit size={24} /></span>
            <div>
              <h1>AI <em>Quest</em></h1>
              <p>Three levels, from AI foundations to agents. Pick a stage to open it.</p>
            </div>
          </div>
        </header>

        {/* The artwork covers the whole area; stage targets are placed in % of the artwork itself. */}
        <div className="aq-canvas">
          <img className="aq-canvas__art" src={QUEST_MAP_ART} alt="" width="1672" height="941" draggable="false" />
          <ul className="aq-map__targets">
            {levels.map((l) => {
              const status = l.state === 'completed' ? 'Completed' : l.state === 'locked' ? 'Locked' : `${l.completed} of ${l.total} modules complete`;
              return (
                <li key={l.number}>
                  <button type="button" className={`aq-target aq-target--${l.number} is-${l.state} ${quest.current === l ? 'is-current' : ''}`}
                    onClick={() => goLevel(l.number)} aria-label={`Level ${l.number}: ${l.title}. ${status}. Open level.`}>
                    <span className="aq-target__hex" aria-hidden="true" />
                    <span className="aq-target__box" aria-hidden="true">
                      <small>
                        {l.state === 'completed' && <CheckCircle2 />}{l.state === 'locked' && <Lock />}
                        Level {l.number}{l.state === 'in_progress' ? ` · ${l.percent}%` : l.state === 'completed' ? ' · Done' : ''}
                      </small>
                      <strong>{l.title}</strong>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>


        <aside className="aq-float aq-float--progress" aria-labelledby="aq-summary-title">
          <div className="aq-summary__head">
            <div>
              <h2 id="aq-summary-title">Your Quest Progress</h2>
              <p>{quest.levelsCompleted} of {levels.length} levels · {quest.modulesCompleted} of {quest.modulesTotal} modules</p>
            </div>
            <strong className="aq-summary__pct">{quest.percent}%</strong>
          </div>
          <span className="aq-bar" role="progressbar" aria-label="AI Quest progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={quest.percent}><i style={{ width: `${quest.percent}%` }} /></span>
          <ol className="aq-summary__levels">
            {levels.map((l) => {
              const Icon = LEVEL_ICONS[l.number - 1];
              return (
                <li key={l.number}>
                  <button type="button" className={`aq-lvl is-${l.state}`} onClick={() => goLevel(l.number)}
                    aria-label={`Open Level ${l.number}: ${l.title}, ${STATE_TEXT[l.state] ?? l.state}, ${l.percent}%`}>
                    <span className="aq-lvl__icon" aria-hidden="true">{l.state === 'locked' ? <Lock size={16} /> : l.state === 'completed' ? <CheckCircle2 size={17} /> : <Icon size={17} />}</span>
                    <span className="aq-lvl__text">
                      <strong>{l.title}</strong>
                      <span className="aq-bar aq-bar--thin" aria-hidden="true"><i style={{ width: `${l.percent}%` }} /></span>
                    </span>
                    <span className="aq-lvl__pct" aria-hidden="true">{l.percent}%</span>
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ol>
        </aside>
      </section>
    </div>
  );
}

/* ================================================================== level */

function ProgressRing({ value }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  return (
    <span className="aq-ring" aria-hidden="true">
      <svg viewBox="0 0 100 100" focusable="false">
        <circle cx="50" cy="50" r={r} className="aq-ring__track" />
        <circle cx="50" cy="50" r={r} className="aq-ring__fill" strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)} />
      </svg>
      <strong>{value}%</strong>
    </span>
  );
}

function ModuleStateIcon({ state }) {
  if (state === 'completed') return <CheckCircle2 size={18} />;
  if (state === 'locked') return <Lock size={16} />;
  if (state === 'in_progress') return <CircleDot size={18} />;
  return <Circle size={18} />;
}

function QuestLevel({ level, initialGroup, onBack, onOpen }) {
  const action = levelAction(level);
  // Groups start closed so the page fits one screen; returning from a module reopens its group.
  const firstOpenGroup = initialGroup && level.groups.some((g) => g.id === initialGroup) ? initialGroup : null;
  const [openGroup, setOpenGroup] = useState(firstOpenGroup);
  const uid = useId();
  return (
    <div className="aq aq--level">
      <h1 className="aq-sr">Level {level.number} of 3: {level.title}</h1>
      <div className="aq-level">
        <div className="aq-level__art">
          <button type="button" className="aq-art-back" onClick={onBack}><ArrowLeft size={18} aria-hidden="true" /> Back to AI Quest</button>
          <img src={level.art} alt="" width="976" height="941" draggable="false" />
        </div>

        <section className="aq-panel" aria-labelledby={`${uid}-ov`}>
          <h2 id={`${uid}-ov`} className="aq-panel__tag">Level Overview</h2>
          <div className="aq-overview">
            <ProgressRing value={level.percent} />
            <div className="aq-overview__text">
              <strong>{level.title}</strong>
              <span>{level.groupsCompleted} of {level.groups.length} groups completed · {level.completed} of {level.total} modules</span>
              <span className="aq-bar" role="progressbar" aria-label={`${level.title} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={level.percent}><i style={{ width: `${level.percent}%` }} /></span>
            </div>
          </div>
          {level.state === 'locked' && <p className="aq-panel__note"><Lock size={16} aria-hidden="true" /> Complete the previous level to unlock this one.</p>}

          <h3 className="aq-panel__h">Learning Path</h3>
          <ol className="aq-groups">
            {level.groups.map((g) => {
              const expanded = openGroup === g.id;
              const listId = `${uid}-${g.id}`;
              return (
                <li key={g.id} className={`aq-group is-${g.state} ${expanded ? 'is-open' : ''}`}>
                  <button type="button" className="aq-group__btn" aria-expanded={expanded} aria-controls={listId}
                    onClick={() => setOpenGroup(expanded ? null : g.id)}>
                    <span className="aq-group__play" aria-hidden="true">
                      {g.state === 'completed' ? <CheckCircle2 size={18} /> : g.state === 'locked' ? <Lock size={15} /> : <Play size={15} fill="currentColor" />}
                    </span>
                    <span className="aq-group__num" aria-hidden="true">{pad2(g.number)}</span>
                    <span className="aq-group__title">{g.title}<small>{g.completed} / {g.total} {g.total === 1 ? 'module' : 'modules'}{g.state === 'completed' ? ' · Completed' : ''}</small></span>
                    <ChevronDown className="aq-group__chev" size={20} aria-hidden="true" />
                  </button>
                  <ul id={listId} className="aq-mods" hidden={!expanded}>
                    {g.modules.map((m) => (
                      <li key={m.id}>
                        <button type="button" className={`aq-mod is-${m.state}`} disabled={m.state === 'locked'} onClick={() => onOpen(m)}
                          aria-label={`${m.code}: ${m.title}. ${STATE_TEXT[m.state] ?? m.state}${m.preview ? ', preview content' : ''}.`}>
                          <span className="aq-mod__state" aria-hidden="true"><ModuleStateIcon state={m.state} /></span>
                          <span className="aq-mod__text">
                            <strong>{m.title}</strong>
                            <small>{m.code} · {STATE_TEXT[m.state] ?? m.state}{m.preview && <em className="aq-mod__preview">Preview</em>}</small>
                          </span>
                          {m.state !== 'locked' && <ArrowRight size={18} aria-hidden="true" />}
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ol>

          <button type="button" className="aq-cta" disabled={!action.module} onClick={() => action.module && onOpen(action.module)}>
            {action.kind === 'review' ? <RotateCcw size={22} aria-hidden="true" /> : action.kind === 'locked' ? <Lock size={20} aria-hidden="true" /> : <Play size={22} fill="currentColor" aria-hidden="true" />}
            {action.label}
          </button>
          {action.module && <p className="aq-cta__hint">{action.kind === 'continue' ? 'Resume' : action.kind === 'review' ? 'Starts with' : 'Opens'} {action.module.code}: {action.module.title}</p>}
        </section>
      </div>
    </div>
  );
}

/* ================================================================== preview module */

function PreviewModule({ level, module: m, onBack, onOpen, onToggle, goMap }) {
  const group = groupOf(level, m.id);
  const index = level.modules.findIndex((x) => x.id === m.id);
  const next = level.modules.slice(index + 1).find((x) => x.state !== 'locked' && x.state !== 'completed') ?? null;
  const done = m.state === 'completed';
  const [announce, setAnnounce] = useState('');
  if (!m.preview) {
    return (
      <div className="aq aq--preview">
        <ErrorState message="This module has published lessons. Open it from its level." />
        <button type="button" className="aq-back" onClick={onBack}><ArrowLeft size={18} aria-hidden="true" /> Level {level.number}</button>
      </div>
    );
  }
  const toggle = (value) => { onToggle(value); setAnnounce(value ? `${m.title} marked complete.` : `${m.title} marked not complete.`); };
  return (
    <div className="aq aq--preview">
      <nav className="aq-preview__nav" aria-label="Quest navigation">
        <button type="button" className="aq-back" onClick={onBack}><ArrowLeft size={18} aria-hidden="true" /> Level {level.number}: {level.title}</button>
        <button type="button" className="aq-link" onClick={goMap}>Back to AI Quest</button>
      </nav>
      <article className="aq-preview">
        <header className="aq-preview__head">
          <span className="aq-preview__badge"><Eye size={16} aria-hidden="true" /> Preview content</span>
          <span className="aq-preview__crumb">Level {level.number} · {group?.title} · {m.code}</span>
          <h1>{m.title}</h1>
          <p className="aq-preview__note">The full lessons for this module are still being written. This preview shows what the module covers and lets you track your progress, which is saved in this browser.</p>
        </header>
        <section>
          <h2><Target size={20} aria-hidden="true" /> What this module covers</h2>
          <p>{m.teaches ?? 'Details for this module will be added with its lessons.'}</p>
        </section>
        {m.independentProblem && (
          <section>
            <h2><Clock3 size={20} aria-hidden="true" /> Practice problem (planned)</h2>
            <p>{m.independentProblem}</p>
          </section>
        )}
        {m.prerequisites?.length > 0 && (
          <section>
            <h2><Layers size={20} aria-hidden="true" /> Builds on</h2>
            <p>{m.prerequisites.join(', ')}</p>
          </section>
        )}
        <footer className="aq-preview__foot">
          {done ? (
            <>
              <strong className="aq-preview__done"><CheckCircle2 size={20} aria-hidden="true" /> Module completed</strong>
              <div className="aq-preview__actions">
                {next
                  ? <button type="button" className="aq-cta aq-cta--inline" onClick={() => onOpen(next)}>Next: {next.title} <ArrowRight size={18} aria-hidden="true" /></button>
                  : <button type="button" className="aq-cta aq-cta--inline" onClick={onBack}>Back to Level {level.number} <ArrowRight size={18} aria-hidden="true" /></button>}
                <button type="button" className="aq-ghost" onClick={() => toggle(false)}><RotateCcw size={16} aria-hidden="true" /> Mark as not complete</button>
              </div>
            </>
          ) : (
            <button type="button" className="aq-cta aq-cta--inline" onClick={() => toggle(true)}><CheckCircle2 size={20} aria-hidden="true" /> Mark module complete</button>
          )}
          <p className="aq-sr" role="status">{announce}</p>
        </footer>
      </article>
    </div>
  );
}
