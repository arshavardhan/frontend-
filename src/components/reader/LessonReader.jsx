import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft, ArrowRight, BookOpen, Check, ChevronDown, Clock3, Image as ImageIcon, ListTree, Lock, Play, Ticket, X,
} from 'lucide-react';
import ReadingBlocks, { Figure, Inline } from './ReadingBlocks';

/** Embeds the backend builds from a video ID; nothing else is ever put in an iframe. */
const EMBED = /^https:\/\/(www\.youtube-nocookie\.com\/embed\/[A-Za-z0-9_-]{11}|player\.vimeo\.com\/video\/\d{6,12})(\?[a-z=0-9&]*)?$/;
const FILE_SRC = /^(https:\/\/|\/api\/content-media\/|\/content-media\/)/;

const ICON = { completed: Check, locked: Lock, awaiting_content: Clock3 };

function ItemIcon({ item }) {
  const Icon = ICON[item.state] ?? (item.kind === 'challenge' ? Ticket : item.kind === 'quiz' ? Check : BookOpen);
  return <span className={`lr-item__icon is-${item.state}`} aria-hidden="true"><Icon size={item.state === 'completed' ? 15 : 15} strokeWidth={item.state === 'completed' ? 3 : 2} /></span>;
}

/** Collapsible module → items outline (sidebar on desktop, drawer on phones). */
function Outline({ nav, currentId, onPick }) {
  const [open, setOpen] = useState(() => new Set(nav.sections.filter((s) => s.items.some((i) => i.id === currentId) || s.defaultOpen).map((s) => s.id)));
  useEffect(() => {
    const holder = nav.sections.find((s) => s.items.some((i) => i.id === currentId));
    if (holder) setOpen((prev) => (prev.has(holder.id) ? prev : new Set([...prev, holder.id])));
  }, [currentId, nav.sections]);
  const toggle = (id) => setOpen((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <nav className="lr-outline" aria-label={nav.title ?? 'Lessons'}>
      {nav.title && <p className="lr-outline__title">{nav.title}</p>}
      {nav.sections.map((s) => {
        const isOpen = open.has(s.id);
        const panel = `lr-sec-${s.id}`;
        return (
          <section key={s.id} className={`lr-sec ${isOpen ? 'is-open' : ''}`}>
            <button type="button" className="lr-sec__head" aria-expanded={isOpen} aria-controls={panel} onClick={() => { toggle(s.id); s.onExpand?.(); }}>
              <span className="lr-sec__text">
                {s.kicker && <small>{s.kicker}</small>}
                <strong>{s.title}</strong>
              </span>
              {s.progress && <span className="lr-sec__meta">{s.progress}</span>}
              <ChevronDown size={18} className="lr-sec__chev" aria-hidden="true" />
            </button>
            {isOpen && (
              <ol id={panel} className="lr-items">
                {s.loading && <li className="lr-items__note">Loading…</li>}
                {s.items.map((item, i) => {
                  const current = item.id === currentId;
                  const disabled = !current && (item.state === 'locked' || item.state === 'awaiting_content' || !item.onOpen);
                  return (
                    <li key={item.id}>
                      <button type="button" className={`lr-item ${current ? 'is-current' : ''} is-${item.state}`} aria-current={current ? 'page' : undefined}
                        disabled={disabled} onClick={() => { if (!current) { item.onOpen(); onPick?.(); } }}>
                        <ItemIcon item={item} />
                        <span className="lr-item__text">
                          <strong>{item.number ?? i + 1}. {item.title}</strong>
                          <small>{item.meta}{item.state === 'completed' ? ' · Completed' : ''}</small>
                        </span>
                      </button>
                    </li>
                  );
                })}
                {!s.loading && !s.items.length && <li className="lr-items__note">{s.emptyText ?? 'Nothing here yet.'}</li>}
              </ol>
            )}
          </section>
        );
      })}
    </nav>
  );
}

function Watch({ watch }) {
  const src = watch.source;
  return (
    <div className="lr-watch">
      {src.kind === 'embed' && EMBED.test(src.embedUrl) ? (
        <div className="lr-video">
          <iframe src={src.embedUrl} title="Lesson video" loading="lazy" referrerPolicy="strict-origin-when-cross-origin"
            allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowFullScreen sandbox="allow-scripts allow-same-origin allow-presentation allow-popups" />
        </div>
      ) : src.kind === 'file' && FILE_SRC.test(src.src) ? (
        <div className="lr-video">
          <video controls preload="metadata" poster={watch.poster && FILE_SRC.test(watch.poster) ? watch.poster : undefined} crossOrigin="anonymous">
            <source src={src.src} type={src.mimeType} />
            {watch.captions && FILE_SRC.test(watch.captions) && <track kind="captions" src={watch.captions} srcLang="en" label="English" default />}
          </video>
        </div>
      ) : null}
      {watch.transcript?.length > 0 && (
        <details className="lr-transcript">
          <summary>Transcript</summary>
          <div className="lr-prose"><ReadingBlocks blocks={watch.transcript} /></div>
        </details>
      )}
    </div>
  );
}

/**
 * Lesson reading layout: a compact module outline, one lesson at a time in a readable column, the
 * formats the lesson really has (Read, Visual, Watch) and previous/next at the end.
 */
export default function LessonReader({
  nav, currentId, onBack, backLabel = 'Back', pill, title, intro, blocks, formats, visualContent, minutes,
  notice, children, before, after, footer, error,
}) {
  const visual = formats?.visual ?? null;
  const watch = formats?.watch ?? null;
  const hasVisual = Boolean(visual || visualContent);
  const available = [
    { id: 'read', label: 'Read', icon: BookOpen },
    ...(hasVisual ? [{ id: 'visual', label: 'Visual', icon: ImageIcon }] : []),
    ...(watch ? [{ id: 'watch', label: 'Watch', icon: Play }] : []),
  ];
  const [format, setFormat] = useState('read');
  const [drawer, setDrawer] = useState(false);
  const mainRef = useRef(null);
  const drawerId = useId();
  useEffect(() => { setFormat('read'); setDrawer(false); mainRef.current?.focus({ preventScroll: true }); window.scrollTo({ top: 0 }); }, [currentId]);
  useEffect(() => {
    if (!drawer) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setDrawer(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer]);
  const active = available.some((f) => f.id === format) ? format : 'read';

  return (
    <div className="lr-shell">
      <aside className="lr-side" aria-label="Lesson navigation">
        <button type="button" className="lr-back" onClick={onBack}><ArrowLeft size={18} /> {backLabel}</button>
        <Outline nav={nav} currentId={currentId} />
      </aside>

      {typeof document !== 'undefined' && createPortal(
        <div className="lr-shell-portal">
      <div className={`lr-drawer ${drawer ? 'is-open' : ''}`} id={drawerId} role="dialog" aria-modal="true" aria-label="Module outline" hidden={!drawer}>
        <div className="lr-drawer__panel">
          <div className="lr-drawer__head">
            <strong>Module outline</strong>
            <button type="button" className="lr-iconbtn" onClick={() => setDrawer(false)} aria-label="Close outline"><X size={20} /></button>
          </div>
          <Outline nav={nav} currentId={currentId} onPick={() => setDrawer(false)} />
        </div>
        <button type="button" className="lr-drawer__scrim" aria-label="Close outline" onClick={() => setDrawer(false)} />
      </div>
        </div>,
        document.body,
      )}

      <main className="lr-main" ref={mainRef} tabIndex={-1}>
        <div className="lr-mobilebar">
          <button type="button" className="lr-back" onClick={onBack}><ArrowLeft size={18} /> {backLabel}</button>
          <button type="button" className="lr-outlinebtn" aria-expanded={drawer} aria-controls={drawerId} onClick={() => setDrawer(true)}><ListTree size={18} /> Outline</button>
        </div>
        <article className="lr-article">
          <div className="lr-meta">
            {pill && <span className="lr-pill">{pill}</span>}
            {minutes ? <span className="lr-minutes"><Clock3 size={15} /> {minutes} min</span> : null}
          </div>
          <h1 className="lr-title">{title}</h1>
          {intro?.length > 0 && <p className="lr-intro"><Inline nodes={intro} /></p>}
          {notice}
          {available.length > 1 && (
            <div className="lr-formats" role="tablist" aria-label="Lesson format">
              {available.map((f) => (
                <button key={f.id} type="button" role="tab" aria-selected={active === f.id} className={active === f.id ? 'is-active' : ''} onClick={() => setFormat(f.id)}>
                  <f.icon size={16} /> {f.label}
                </button>
              ))}
            </div>
          )}
          {before}
          <div className="lr-prose" role={available.length > 1 ? 'tabpanel' : undefined}>
            {active === 'read' && <ReadingBlocks blocks={blocks} />}
            {active === 'visual' && (visualContent ?? (
              <>
                {visual?.title && <h2 className="lr-h2">{visual.title}</h2>}
                {visual?.images.map((img) => <Figure key={img.src} block={img} />)}
              </>
            ))}
            {active === 'watch' && watch && <Watch watch={watch} />}
            {children}
          </div>
          {after}
          {error && <div className="form-feedback-alert error" role="alert"><span>{error}</span></div>}
          {footer && (
            <footer className="lr-footer">
              {footer.prev ? <button type="button" className="lr-prev" onClick={footer.prev.onClick}><ArrowLeft size={18} /> Previous</button> : <span />}
              {footer.primary && (
                <button type="button" className="lr-next" onClick={footer.primary.onClick} disabled={footer.primary.busy}>
                  {footer.primary.busy ? 'Saving…' : footer.primary.label} {footer.primary.icon === 'check' ? <Check size={18} strokeWidth={3} /> : <ArrowRight size={18} />}
                </button>
              )}
            </footer>
          )}
        </article>
      </main>
    </div>
  );
}
