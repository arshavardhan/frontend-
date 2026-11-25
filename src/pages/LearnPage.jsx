import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { api, errorMessage } from '../lib/api';
import { Sparkles, FileText, ArrowRight, Search, HelpCircle, Lock, Check } from 'lucide-react';

/** Every Discover lesson of the Developer course, searchable and filterable by format. */
export default function LearnPage() {
  const { navigate, triggerToast } = useApp();
  const [filterType, setFilterType] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [course, setCourse] = useState(null);
  const [error, setError] = useState('');
  // One Developer course; its internal pathway id stays 'software-development'.
  const currentPath = { id: 'software-development' };

  useEffect(() => {
    setCourse(null);
    api
      .get('journey/level', { number: 1, pathwayId: currentPath.id })
      .then((d) => setCourse(d?.course ?? null))
      .catch((e) => setError(errorMessage(e)));
  }, []);

    const lessons = (course?.modules ?? []).flatMap((m) => m.lessons.map((l) => ({ ...l, module: m.title })));
  const format = (l) => (l.kind === 'quiz' ? 'QUIZ' : l.contentFormat === 'visual' ? 'VISUAL' : 'READING');
  const filtered = lessons.filter((l) => {
    const q = searchQuery.trim().toLowerCase();
    return (filterType === 'ALL' || format(l) === filterType) && (!q || `${l.title} ${l.module}`.toLowerCase().includes(q));
  });

  const open = (l) => {
    if (!course?.enrollmentId) {
      navigate('level/1');
      return;
    }
    if (!l.access.allowed && !l.isCompleted) {
      triggerToast(l.access.nextAction || 'Finish the earlier lessons first.');
      return;
    }
    navigate('lesson', { path: currentPath.id, lesson: l.id });
  };

  return (
    <div className="learn-catalog-page">
      <div className="learn-header-bar">
        <div>
          <span className="section-eyebrow">LESSONS</span>
          <h1>Learning Space</h1>
          <p>Every Discover lesson of the Developer course.</p>
        </div>
        <button className="btn-switch-track-top" onClick={() => navigate('level/1/path')}>
          <span>Course overview</span>
          <ArrowRight size={14} />
        </button>
      </div>

      <div className="learn-filter-toolbar">
        <div className="search-input-shell">
          <Search size={16} />
          <input type="text" placeholder="Search lessons and modules..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
        </div>
        <div className="format-filter-pills">
          {['ALL', 'READING', 'VISUAL', 'QUIZ'].map((f) => (
            <button key={f} className={`filter-pill-btn ${filterType === f ? 'active' : ''}`} onClick={() => setFilterType(f)}>
              {f === 'ALL' ? 'All Formats' : f}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="form-feedback-alert error" role="alert"><span>{error}</span></div>}
      {!course && !error && <p>Loading lessons…</p>}
      {course && !course.enrollmentId && (
        <div className="learn-bottom-cta-banner">
          <div>
            <h3>Start the Developer course</h3>
            <p>Level 1: Discover opens every lesson in order.</p>
          </div>
          <button className="btn-banner-action" onClick={() => navigate('level/1')}>
            <span>Go to Level 1</span>
            <ArrowRight size={14} />
          </button>
        </div>
      )}

      <div className="learn-cards-grid">
        {filtered.map((l) => {
          const Icon = l.kind === 'quiz' ? HelpCircle : l.contentFormat === 'visual' ? Sparkles : FileText;
          const locked = !l.access.allowed && !l.isCompleted;
          return (
            <div key={l.id} className={`learn-course-card ${locked ? 'is-locked' : ''}`} onClick={() => open(l)}>
              <div className="card-top-icon-strip">
                <div className="learn-card-icon-box"><Icon size={20} /></div>
                <span className="learn-card-format-tag">{format(l)} • {l.estimatedMinutes} min</span>
              </div>
              <div className="learn-card-body">
                <h3>{l.title}</h3>
                <p>{l.module}</p>
              </div>
              <div className="learn-card-footer">
                <span className="xp-earn-tag">{l.isCompleted ? <><Check size={13} /> Completed</> : locked ? <><Lock size={13} /> Locked</> : 'Available'}</span>
                <span className="open-lesson-link">
                  <span>Open</span>
                  <ArrowRight size={13} />
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="learn-bottom-cta-banner">
        <div>
          <h3>Ready to practise?</h3>
          <p>Stage 2 has workplace tickets and hands-on labs with a real terminal.</p>
        </div>
        <button className="btn-banner-action" onClick={() => navigate('stage2')}>
          <span>Open Stage 2</span>
          <ArrowRight size={14} />
        </button>
      </div>
    </div>
  );
}
