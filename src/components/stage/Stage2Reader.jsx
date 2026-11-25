import React, { useEffect, useMemo, useState } from 'react';
import { Clock3 } from 'lucide-react';
import { api, errorMessage } from '../../lib/api';
import useLevelOverview from '../../hooks/useLevelOverview';
import LessonReader from '../reader/LessonReader';

const KIND = { lesson: 'Reading', guided: 'Guided problem', challenge: 'Ticket' };
const pad2 = (n) => String(n).padStart(2, '0');

function Notes({ initial, refInput }) {
  const [note, setNote] = useState(initial ?? { body: '', revision: 0 });
  const [body, setBody] = useState(initial?.body ?? '');
  const [status, setStatus] = useState('');
  async function save() {
    setStatus('Saving…');
    try {
      const updated = await api.put('stage2/lessons/notes', { batchId: refInput.batchId, conceptId: refInput.conceptId, body, revision: note.revision });
      setNote(updated);
      setStatus('Notes saved.');
    } catch (e) { setStatus(errorMessage(e)); }
  }
  return (
    <>
      <label className="visually-hidden" htmlFor="lr-notes">Your notes</label>
      <textarea id="lr-notes" className="notes-textarea" rows={5} maxLength={10000} value={body}
        placeholder="Write what you learned, questions to ask, or links to revisit." onChange={(e) => setBody(e.target.value)} />
      <div className="ls-notes-row">
        <small className="ls-muted" role="status">{status}</small>
        <button type="button" className="btn-outline-small" onClick={save} disabled={body === note.body}>Save notes</button>
      </div>
    </>
  );
}

/** Outlines of the other modules on the same overview card, so the sidebar shows the whole card. */
function useSiblingOutlines(batchId, moduleIds) {
  const [outlines, setOutlines] = useState({});
  const key = moduleIds.join(',');
  useEffect(() => {
    let live = true;
    Promise.all(moduleIds.map((id) => api.get('stage2/modules/outline', { batchId, moduleId: id }).then((o) => [id, o]).catch(() => [id, null])))
      .then((rows) => { if (live) setOutlines(Object.fromEntries(rows)); });
    return () => { live = false; };
  }, [batchId, key]);
  return outlines;
}

/**
 * A Level 2/3 concept lesson (or a tunnel lesson) in the lesson reader. Reading blocks and the
 * available formats come from GET stage2/lessons; the outline from stage2/modules/outline.
 */
export default function Stage2Reader({ q, lesson: data, outline, onOpen, onBack, onReload }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => setError(''), [data?.itemId]);
  const overview = useLevelOverview(q.tunnel ? null : q.batch === 'development-advanced' ? 3 : 2, { revalidate: false });
  const group = q.tunnel ? null : overview.data?.groups?.find((g) => g.moduleIds.includes(q.module)) ?? null;
  const siblingIds = useMemo(() => (group ? group.moduleIds.filter((id) => id !== q.module) : []), [group, q.module]);
  const siblings = useSiblingOutlines(q.batch, siblingIds);

  const awaiting = data?.status === 'awaiting_content';
  // A Level 3 concept with a published reading but no exercises yet: readable, not completable.
  const preview = data?.status === 'preview';
  const items = outline?.items ?? [];
  const here = items.findIndex((i) => i.itemId === data?.itemId);
  const prevItem = here > 0 ? items[here - 1] : null;
  const nextItem = here >= 0 ? items.slice(here + 1).find((i) => i.state !== 'awaiting_content') ?? null : null;
  const refInput = { batchId: q.batch, conceptId: q.concept, part: q.part === 'guided' ? 'guided' : 'lesson' };
  const positionOf = (id) => overview.data?.modules?.find((m) => m.id === id)?.position;

  const section = (moduleId, o) => ({
    id: moduleId,
    kicker: positionOf(moduleId) ? `Module ${pad2(positionOf(moduleId))}` : o?.module?.code ?? moduleId,
    title: o?.module?.title ?? moduleId,
    progress: o?.progress ? `${o.progress.itemsCompleted}/${o.progress.itemsTotal}` : null,
    loading: !o,
    items: (o?.items ?? []).map((it) => ({
      id: it.itemId,
      kind: it.kind,
      title: it.title,
      state: it.state,
      meta: `${KIND[it.kind] ?? it.kind}${it.minutes ? ` · ${it.minutes} min` : ''}`,
      onOpen: () => onOpen(it, moduleId),
    })),
  });
  const moduleIds = group ? group.moduleIds : [q.module];
  const nav = {
    title: group?.title ?? outline?.module?.title ?? data?.moduleTitle,
    sections: moduleIds.map((id) => (id === q.module ? section(id, outline) : section(id, siblings[id]))),
  };

  async function complete() {
    setBusy(true);
    setError('');
    try { await api.post('stage2/lessons/complete', refInput); await onReload(); }
    catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }

  const reading = data?.reading;
  const resources = data?.tabs?.resources ?? [];
  const primary = awaiting || preview
    ? (nextItem ? { label: `Next: ${nextItem.title}`, onClick: () => onOpen(nextItem) } : { label: 'Back to the learning path', onClick: () => onBack(group?.id) })
    : !data?.completed ? { label: 'Mark complete', icon: 'check', onClick: complete, busy }
    : nextItem ? { label: `Next: ${nextItem.title}`, onClick: () => onOpen(nextItem) }
    : { label: 'Back to the learning path', onClick: () => onBack(group?.id) };

  return (
    <LessonReader
      nav={nav}
      currentId={data?.itemId}
      onBack={() => onBack(group?.id)}
      backLabel={q.tunnel ? (q.level ? `Level ${q.level}` : 'Tunnel') : 'Learning path'}
      pill={data?.position ? `${data.kind === 'guided' ? 'Guided problem' : 'Lesson'} ${data.position.index} of ${data.position.of}` : null}
      minutes={data?.minutes}
      title={reading?.title ?? data?.title}
      intro={reading?.intro}
      blocks={reading?.blocks ?? []}
      formats={data?.formats}
      notice={awaiting ? (
        <p className="lr-notice"><Clock3 size={18} /> <span>This lesson is being written.{data?.guided?.brief ? ` It will cover: ${data.guided.brief}` : ''}</span></p>
      ) : preview ? (
        <p className="lr-notice"><Clock3 size={18} /> <span>Preview: this lesson is still being written, so it cannot be completed yet. Its guided problem and challenge are coming soon.</span></p>
      ) : null}
      after={!awaiting && !preview && (resources.length > 0 || data?.tabs?.notes) ? (
        <div className="lr-extra">
          {resources.length > 0 && (
            <details>
              <summary>Sources <small>{resources.length}</small></summary>
              <div className="lr-extra__body">
                <ul className="lr-sources">
                  {resources.map((r) => (
                    <li key={r.url}><a href={r.url} target="_blank" rel="noreferrer noopener">{r.title}</a>{r.publisher && <small>{r.publisher}{r.supports ? ` · ${r.supports}` : ''}</small>}</li>
                  ))}
                </ul>
              </div>
            </details>
          )}
          {data?.tabs?.notes && (
            <details>
              <summary>Your notes</summary>
              <div className="lr-extra__body"><Notes key={data.itemId} initial={data.tabs.notes} refInput={refInput} /></div>
            </details>
          )}
        </div>
      ) : null}
      error={error}
      footer={{ prev: prevItem ? { onClick: () => onOpen(prevItem) } : null, primary }}
    />
  );
}
