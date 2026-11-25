import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import useAsync from '../hooks/useAsync';
import LessonReader from '../components/reader/LessonReader';
import { ErrorState, LoadingState } from '../components/shared/States';

/**
 * Level 1 · Welcome to Teklozy: the seven-page guide to the Developer course. The pages come from
 * the backend's content/stage-1/discover/welcome/ files (GET journey/welcome-guide). Finishing the
 * guide completes the "welcome" Discover module.
 */
export default function WelcomeGuidePage() {
  const { currentRoute, navigate, stageModules, run } = useApp();
  const { data, loading, error, reload } = useAsync(() => api.get('journey/welcome-guide'), []);
  const [busy, setBusy] = useState(false);
  const pages = data?.pages ?? [];
  const index = Math.min(Math.max(Number(currentRoute?.query?.page ?? 1) - 1, 0), Math.max(pages.length - 1, 0));
  const page = pages[index];
  const welcome = stageModules?.modules?.find((m) => m.key === (data?.moduleKey ?? 'welcome'));
  const done = Boolean(welcome?.isCompleted);
  const open = (i) => navigate('level/1/guide', { page: i + 1 });

  async function finish() {
    if (done) return navigate('level/1');
    setBusy(true);
    try {
      await run(() => api.post('journey/stage-modules/complete', { number: 1, moduleKey: data.moduleKey }), 'Welcome module completed.');
      navigate('level/1');
    } catch { /* AppContext shows the API error. */ }
    finally { setBusy(false); }
  }

  if (error) return <div className="generic-workspace-page"><ErrorState message={error} onRetry={reload} /></div>;
  if (loading && !data) return <div className="generic-workspace-page"><LoadingState label="Loading the guide…" /></div>;
  if (!page) return <div className="generic-workspace-page"><ErrorState message="The welcome guide has no pages yet." onRetry={reload} /></div>;

  const nav = {
    title: 'Welcome to Teklozy',
    sections: [{
      id: 'guide',
      kicker: 'Level 1 · Discover',
      title: 'Guide to the Developer course',
      progress: `${index + 1}/${pages.length}`,
      defaultOpen: true,
      items: pages.map((p, i) => ({
        id: p.id,
        kind: 'reading',
        number: i + 1,
        title: p.title,
        state: done || i < index ? 'completed' : 'available',
        meta: `Reading · ${p.minutes} min`,
        onOpen: () => open(i),
      })),
    }],
  };
  const last = index === pages.length - 1;
  const primary = !last
    ? { label: `Next: ${pages[index + 1].title}`, onClick: () => open(index + 1) }
    : { label: done ? 'Back to Level 1' : 'Finish the guide', icon: done ? undefined : 'check', onClick: finish, busy };

  return (
    <LessonReader
      nav={nav}
      currentId={page.id}
      onBack={() => navigate('level/1')}
      backLabel="Level 1"
      pill={`Page ${index + 1} of ${pages.length}`}
      minutes={page.minutes}
      title={page.title}
      intro={page.reading.intro}
      blocks={page.reading.blocks}
      formats={page.reading.formats}
      footer={{ prev: index > 0 ? { onClick: () => open(index - 1) } : null, primary }}
    />
  );
}
