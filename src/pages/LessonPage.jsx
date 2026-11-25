import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { api, errorMessage } from '../lib/api';
import VisualSections from '../components/VisualSections';
import LessonReader from '../components/reader/LessonReader';
import { Check, Lock, HelpCircle } from 'lucide-react';

const REFLECTION_MIN = 20;

/** Graded course quiz: starts one attempt and submits it; the server grades and awards XP. */
function CourseQuiz({ enrollmentId, lesson, onPassed }) {
  const { run } = useApp();
  const [definition, setDefinition] = useState(null);
  const [answers, setAnswers] = useState({});
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setDefinition(null);
    setAnswers({});
    setResult(null);
    api.get('course-assessments', { enrollmentId, lessonId: lesson.id }).then(setDefinition).catch((e) => setError(errorMessage(e)));
  }, [enrollmentId, lesson.id]);

  const choose = (q, option) =>
    setAnswers((prev) => {
      const current = prev[q.key] ?? [];
      const multi = q.kind === 'multiple';
      return { ...prev, [q.key]: multi ? (current.includes(option) ? current.filter((o) => o !== option) : [...current, option]) : [option] };
    });

  const submit = async () => {
    try {
      const attempt = await api.post('course-attempts', { enrollmentId, lessonId: lesson.id, requestKey: crypto.randomUUID() });
      const graded = await run(() => api.post('course-attempts/submit', { id: attempt.id, responses: answers }));
      setResult(graded);
      if (graded.state === 'passed') onPassed();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  if (error) return <div className="form-feedback-alert error" role="alert"><span>{error}</span></div>;
  if (!definition) return <p>Loading knowledge check…</p>;
  return (
    <div className="quiz-test-panel">
      <p className="quiz-intro">Pass mark {definition.pass_percent}%. Your answers are graded on the server.</p>
      {definition.questions.map((q, i) => (
        <fieldset key={q.key} className="quiz-question-block">
          <legend>{i + 1}. {q.prompt}</legend>
          {(q.options ?? []).map((o) => (
            <label key={o} className={`quiz-option-row ${(answers[q.key] ?? []).includes(o) ? 'is-selected' : ''}`}>
              <input
                type={q.kind === 'multiple' ? 'checkbox' : 'radio'}
                name={q.key}
                checked={(answers[q.key] ?? []).includes(o)}
                onChange={() => choose(q, o)}
                disabled={Boolean(result)}
              />
              <span>{o}</span>
            </label>
          ))}
        </fieldset>
      ))}
      {result ? (
        <div className={`form-feedback-alert ${result.state === 'passed' ? 'success' : 'error'}`} role="status">
          <span>
            {result.state === 'passed' ? 'Passed' : result.state === 'failed' ? 'Not passed yet' : 'Submitted'}
            {result.score !== null && result.score !== undefined ? `: ${result.score}%` : ''}. {result.feedback || ''}
          </span>
          {result.state === 'failed' && (
            <button className="inline-link-btn" onClick={() => { setResult(null); setAnswers({}); }}>Try again</button>
          )}
        </div>
      ) : (
        <button className="btn-nav-next" onClick={submit} disabled={definition.questions.some((q) => !(answers[q.key] ?? []).length)}>
          <span>Submit answers</span>
          <Check size={16} />
        </button>
      )}
    </div>
  );
}

/** Ungraded quick check inside a visual lesson. */
function QuickCheck({ lessonId, quickCheck }) {
  const [answers, setAnswers] = useState({});
  const [result, setResult] = useState(null);
  const toggle = (q, id) =>
    setAnswers((prev) => {
      const current = prev[q.id] ?? [];
      return { ...prev, [q.id]: q.kind === 'multiple' ? (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]) : [id] };
    });
  const check = async () => {
    setResult(await api.post('lessons/content/quick-check', {
      lessonId,
      answers: quickCheck.questions.map((q) => ({ questionId: q.id, optionIds: answers[q.id] ?? [] })),
    }));
  };
  const byId = new Map((result?.results ?? []).map((r) => [r.questionId, r]));
  return (
    <div className="quiz-test-panel">
      <h3><HelpCircle size={16} /> {quickCheck.title || 'Quick check'}</h3>
      {quickCheck.questions.map((q, i) => (
        <fieldset key={q.id} className="quiz-question-block">
          <legend>{i + 1}. {q.prompt}</legend>
          {q.options.map((o) => (
            <label key={o.id} className={`quiz-option-row ${(answers[q.id] ?? []).includes(o.id) ? 'is-selected' : ''}`}>
              <input type={q.kind === 'multiple' ? 'checkbox' : 'radio'} name={q.id} checked={(answers[q.id] ?? []).includes(o.id)} onChange={() => toggle(q, o.id)} />
              <span>{o.label}</span>
            </label>
          ))}
          {byId.get(q.id) && (
            <p className={byId.get(q.id).correct ? 'quiz-feedback-ok' : 'quiz-feedback-bad'}>
              {byId.get(q.id).correct ? 'Correct. ' : 'Not quite. '}{byId.get(q.id).explanation}
            </p>
          )}
        </fieldset>
      ))}
      <button className="save-notes-btn" onClick={check}>Check answers (not graded)</button>
      {result && <p>{result.correctCount} of {result.questionCount} correct.</p>}
    </div>
  );
}

export default function LessonPage() {
  const { currentRoute, navigate, run, triggerToast } = useApp();
  const pathId = currentRoute.query.path || '';
  const lessonId = currentRoute.query.lesson || '';

  const [level, setLevel] = useState(null);
  const [material, setMaterial] = useState(null);
  const [visual, setVisual] = useState(null);
  const [error, setError] = useState('');
  const [notesOpen, setNotesOpen] = useState(false);
  const [reflection, setReflection] = useState('');

  const loadCourse = useCallback(async () => {
    try {
      setLevel(await api.get('journey/level', { number: 1, pathwayId: pathId }));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [pathId]);
  // Reload on every lesson change: access and completion move as the learner progresses.
  useEffect(() => {
    loadCourse();
  }, [loadCourse, lessonId]);

  const course = level?.course;
  const modules = course?.modules ?? [];
  const allLessons = useMemo(() => modules.flatMap((m) => m.lessons.map((l) => ({ ...l, moduleId: m.id }))), [modules]);
  const lesson = allLessons.find((l) => l.id === lessonId);
  const index = allLessons.findIndex((l) => l.id === lessonId);
  const prev = index > 0 ? allLessons[index - 1] : null;
  const next = index >= 0 && index < allLessons.length - 1 ? allLessons[index + 1] : null;

  useEffect(() => {
    setReflection(localStorage.getItem(`teklozy-reflection-${lessonId}`) || '');
    setNotesOpen(false);
  }, [lessonId]);

  useEffect(() => {
    if (!course?.enrollmentId || !lesson) return;
    setMaterial(null);
    setVisual(null);
    if (!lesson.access.allowed) return;
    if (lesson.kind !== 'quiz') {
      api.post('courses/lessons/start', { enrollmentId: course.enrollmentId, lessonId }).catch(() => undefined);
      api.get('courses/material', { versionId: course.id, lessonId }).then(setMaterial).catch((e) => setError(errorMessage(e)));
      if (lesson.contentFormat === 'visual') api.get('lessons/content', { lessonId }).then(setVisual).catch(() => setVisual(null));
    }
  }, [course?.enrollmentId, course?.id, lesson?.id, lesson?.access?.allowed, lesson?.kind, lesson?.contentFormat, lessonId]);

  const go = (target) => {
    if (!target) return;
    if (!target.access.allowed && !target.isCompleted) {
      triggerToast(target.access.nextAction || 'Finish this lesson first.');
      return;
    }
    navigate('lesson', { path: pathId, lesson: target.id });
  };

  const complete = async () => {
    if (reflection.trim().length < REFLECTION_MIN) {
      setNotesOpen(true);
      triggerToast(`Write a short reflection (at least ${REFLECTION_MIN} characters) in Notes to complete this lesson.`);
      return;
    }
    try {
      await run(
        () => api.post('courses/lessons/complete', { enrollmentId: course.enrollmentId, lessonId, reflection: reflection.trim() }),
        'Lesson completed.',
      );
      await loadCourse();
    } catch {
      /* toast shown */
    }
  };

  if (error) return <div className="generic-workspace-page"><div className="form-feedback-alert error" role="alert"><span>{error}</span></div></div>;
  if (!course) return <div className="generic-workspace-page"><p>Loading lesson…</p></div>;
  if (!course.enrollmentId) {
    navigate('level/1', {}, true);
    return null;
  }
  if (!lesson) return <div className="generic-workspace-page"><p>This lesson is not part of the course.</p></div>;


  const kindLabel = (l) => (l.kind === 'quiz' ? 'Quiz' : l.contentFormat === 'visual' ? 'Visual' : l.contentFormat === 'video' ? 'Video' : 'Reading');
  const locked = !lesson.access.allowed && !lesson.isCompleted;
  const reading = material?.reading ?? null;
  const pad = (n) => String(n).padStart(2, '0');
  const nav = {
    title: course.title,
    sections: modules.map((m, mi) => ({
      id: m.id,
      kicker: `Module ${pad(mi + 1)}`,
      title: m.title,
      progress: `${m.lessons.filter((l) => l.isCompleted).length}/${m.lessons.length}`,
      items: m.lessons.map((l) => ({
        id: l.id,
        kind: l.kind,
        title: l.title,
        state: l.isCompleted ? 'completed' : !l.access.allowed ? 'locked' : 'available',
        meta: `${kindLabel(l)}${l.estimatedMinutes ? ` · ${l.estimatedMinutes} min` : ''}`,
        onOpen: () => go(l),
      })),
    })),
  };
  const visualContent = lesson.contentFormat === 'visual' && visual ? (
    <>
      <VisualSections sections={visual.sections} />
      {visual.quickCheck && <QuickCheck lessonId={lessonId} quickCheck={visual.quickCheck} />}
    </>
  ) : null;
  const formats = reading?.formats ?? { read: true, visual: null, watch: null };
  const needsReflection = lesson.kind !== 'quiz' && !lesson.isCompleted && lesson.access.allowed;
  const primary = needsReflection ? { label: 'Complete lesson', icon: 'check', onClick: complete }
    : next ? { label: `Next: ${next.title}`, onClick: () => go(next) }
    : { label: 'Back to Level 1', onClick: () => navigate('level/1') };

  return (
    <LessonReader
      nav={nav}
      currentId={lessonId}
      onBack={() => navigate('level/1')}
      backLabel="Level 1"
      pill={`Lesson ${index + 1} of ${allLessons.length}`}
      minutes={lesson.estimatedMinutes}
      title={reading?.title ?? visual?.title ?? lesson.title}
      intro={locked || lesson.kind === 'quiz' ? null : reading?.intro}
      blocks={locked || lesson.kind === 'quiz' ? [] : reading?.blocks ?? []}
      formats={locked || lesson.kind === 'quiz' ? null : formats}
      visualContent={locked || lesson.kind === 'quiz' ? null : visualContent}
      notice={locked ? (
        <p className="lr-notice"><Lock size={18} /> <span>{lesson.access.nextAction || 'Finish the earlier lessons first.'}</span></p>
      ) : !material && lesson.kind !== 'quiz' ? <p className="lr-notice">Loading lesson…</p> : null}
      after={needsReflection ? (
        <div className="lr-extra">
          <details open={notesOpen} onToggle={(e) => setNotesOpen(e.currentTarget.open)}>
            <summary>Your reflection <small>{reflection.trim().length}/{REFLECTION_MIN} characters to complete</small></summary>
            <div className="lr-extra__body">
              <label className="visually-hidden" htmlFor="lr-reflection">Your reflection</label>
              <textarea id="lr-reflection" className="notes-textarea" value={reflection} maxLength={2000}
                placeholder={`What did you learn? Write at least ${REFLECTION_MIN} characters; this reflection is saved when you complete the lesson.`}
                onChange={(e) => { setReflection(e.target.value); localStorage.setItem(`teklozy-reflection-${lessonId}`, e.target.value); }} />
            </div>
          </details>
        </div>
      ) : null}
      footer={{ prev: prev ? { onClick: () => go(prev) } : null, primary }}
    >
      {lesson.kind === 'quiz' && !locked && <CourseQuiz enrollmentId={course.enrollmentId} lesson={lesson} onPassed={loadCourse} />}
    </LessonReader>
  );
}
