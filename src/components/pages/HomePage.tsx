import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Database,
  FileCheck2,
  LayoutGrid,
  Mail,
  ScanText,
  TrendingUp,
  Workflow,
} from 'lucide-react';
import { CASE_STUDIES } from '../../data/caseStudies';
import { HACKATHON_NAME, LMS_NAME } from '../../config/brandNames';
import { prefersReducedMotion, siteNavigate } from '../../lib/siteNavigation';
import '../../styles/home-aiaas.css';

/** Contact topics; must match the option values in ContactUsModal. */
export const CONTACT_TOPICS = {
  ai: 'AI as a Service',
  product: 'Enterprise product',
  marketing: 'Digital marketing',
} as const;

interface HomePageProps {
  onOpenContact: (topic?: string) => void;
  onOpenCareerLevels: () => void;
  onOpenEvents: () => void;
}

const focusRing =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0088E0]';
const primaryButton = `inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-full bg-[#10233F] px-6 font-manrope text-sm font-bold text-white transition-[background-color,transform] duration-150 ease-out hover:bg-[#1a3558] active:scale-[0.98] motion-reduce:transform-none ${focusRing}`;
const secondaryButton = `inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-full border border-[#DCE6F0] bg-white px-6 font-manrope text-sm font-bold text-[#10233F] transition-colors duration-150 hover:border-[#0088E0]/40 hover:bg-[#F4F8FC] ${focusRing}`;
const eyebrow = 'font-manrope text-xs font-bold uppercase tracking-[0.18em] text-[#1F6AAE]';
const sectionTitle = 'font-display text-3xl font-extrabold tracking-[-0.03em] text-[#10233F] sm:text-4xl lg:text-[44px] lg:leading-[1.1]';

/* -------------------------------------------------------------------------- */
/* Hero workflow panel                                                         */
/* -------------------------------------------------------------------------- */

const WORKFLOW_STEPS = [
  { label: 'New customer enquiry', Icon: Mail },
  { label: 'AI agent reads it', Icon: ScanText },
  { label: 'Checks your CRM', Icon: Database },
  { label: 'Reply drafted for approval', Icon: FileCheck2 },
];

const STEP_MS = 1500;
const HOLD_MS = 2800;
const RESET_MS = 700;

/**
 * A small, code-built example of one request moving through four steps.
 * Each step lights up in turn along a thin blue line, then the loop restarts.
 * With reduced motion it shows the finished state and does not animate.
 */
function WorkflowPanel() {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [reduced] = useState(() => prefersReducedMotion());
  // -1 = idle (between loops), 0..3 = step being worked on, 4 = all done
  const [active, setActive] = useState<number>(() => (prefersReducedMotion() ? WORKFLOW_STEPS.length : 0));
  const [inView, setInView] = useState(true);

  useEffect(() => {
    const el = panelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (reduced || !inView) return;
    let timer = 0;
    if (active === -1) {
      timer = window.setTimeout(() => setActive(0), RESET_MS);
    } else if (active < WORKFLOW_STEPS.length) {
      timer = window.setTimeout(() => setActive(active + 1), STEP_MS);
    } else {
      timer = window.setTimeout(() => setActive(-1), HOLD_MS);
    }
    return () => window.clearTimeout(timer);
  }, [active, reduced, inView]);

  const last = WORKFLOW_STEPS.length - 1;
  const progress = active <= 0 ? 0 : Math.min(active, last) / last;
  const finished = active >= WORKFLOW_STEPS.length;

  return (
    <div
      ref={panelRef}
      className="aiaas-workflow relative w-full max-w-[460px] rounded-[28px] border border-[#DCE6F0] bg-white/90 p-5 shadow-[0_30px_70px_-40px_rgba(16,35,63,0.45)] backdrop-blur-sm sm:p-7"
    >
      <div className="flex items-center justify-between gap-3">
        <p className={eyebrow}>Example workflow</p>
        <span aria-hidden="true" className="flex gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#DCE6F0]" />
          <span className="h-2 w-2 rounded-full bg-[#DCE6F0]" />
          <span className="h-2 w-2 rounded-full bg-[#0088E0]/70" />
        </span>
      </div>

      <ol className="relative mt-6 space-y-3" aria-label="Example workflow steps">
        {/* Thin connecting line and its blue fill */}
        <span aria-hidden="true" className="absolute left-[22px] top-[26px] bottom-[26px] w-[2px] rounded-full bg-[#DCE6F0]" />
        <span
          aria-hidden="true"
          className="aiaas-workflow__fill absolute left-[22px] top-[26px] bottom-[26px] w-[2px] origin-top rounded-full bg-[#0088E0]"
          style={{ transform: `scaleY(${progress})` }}
        />
        {WORKFLOW_STEPS.map(({ label, Icon }, i) => {
          const state = active > i ? 'done' : active === i ? 'active' : 'waiting';
          return (
            <li key={label} className="relative flex items-center gap-4" data-state={state}>
              <span
                aria-hidden="true"
                className={`relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition-colors duration-500 ${
                  state === 'done'
                    ? 'border-[#0088E0] bg-[#0088E0] text-white'
                    : state === 'active'
                      ? 'aiaas-workflow__node--active border-[#0088E0] bg-white text-[#0088E0]'
                      : 'border-[#DCE6F0] bg-[#F4F8FC] text-slate-400'
                }`}
              >
                <Icon className="h-[18px] w-[18px]" strokeWidth={2.2} />
              </span>
              <span
                className={`flex min-h-[52px] flex-1 items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 transition-colors duration-500 ${
                  state === 'waiting' ? 'border-[#EEF3F8] bg-white' : 'border-[#DCE6F0] bg-[#F8FBFE]'
                }`}
              >
                <span
                  className={`font-display text-[15px] font-semibold leading-snug transition-colors duration-500 ${
                    state === 'waiting' ? 'text-slate-500' : 'text-[#10233F]'
                  }`}
                >
                  {label}
                </span>
                <span
                  aria-hidden="true"
                  className={`shrink-0 font-manrope text-[11px] font-bold transition-opacity duration-300 ${
                    state === 'waiting' ? 'opacity-0' : 'opacity-100'
                  } ${state === 'done' ? 'text-[#0B6BB0]' : 'text-[#1F6AAE]'}`}
                >
                  {state === 'done' ? <Check className="h-4 w-4" strokeWidth={3} /> : 'Working…'}
                </span>
              </span>
            </li>
          );
        })}
      </ol>

      {/* Decorative approval row: the team stays in control */}
      <div
        aria-hidden="true"
        className={`mt-5 flex items-center justify-between gap-3 rounded-2xl border border-dashed border-[#CFE0F0] px-4 py-3 transition-opacity duration-500 ${
          finished ? 'opacity-100' : 'opacity-40'
        }`}
      >
        <span className="font-manrope text-xs font-semibold text-slate-600">Waiting for your team</span>
        <span className="flex gap-2">
          <span className="rounded-full border border-[#DCE6F0] bg-white px-3 py-1 font-manrope text-xs font-bold text-[#10233F]">Edit</span>
          <span className="rounded-full bg-[#10233F] px-3 py-1 font-manrope text-xs font-bold text-white">Approve</span>
        </span>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* How we work: five steps on a line that draws itself on scroll               */
/* -------------------------------------------------------------------------- */

const PROCESS_STEPS = [
  { title: 'Discover', text: 'We learn your process and find where AI will actually help.' },
  { title: 'Design', text: 'You see the workflow and screens before we build.' },
  { title: 'Build', text: 'We work in short cycles, with something to review in each one.' },
  { title: 'Deploy', text: 'We connect it to your tools and train your team.' },
  { title: 'Support', text: 'We monitor it, fix issues and keep improving it.' },
];

function ProcessLine() {
  const listRef = useRef<HTMLOListElement | null>(null);
  const [progress, setProgress] = useState(() => (prefersReducedMotion() ? 1 : 0));

  useEffect(() => {
    if (prefersReducedMotion()) {
      setProgress(1);
      return;
    }
    const el = listRef.current;
    if (!el) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight || 1;
      const horizontal = window.matchMedia('(min-width: 1024px)').matches;
      const p = horizontal
        ? (vh * 0.85 - rect.top) / (vh * 0.45)
        : (vh * 0.75 - rect.top) / Math.max(rect.height, 1);
      setProgress(Math.max(0, Math.min(1, p)));
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  const last = PROCESS_STEPS.length - 1;

  return (
    <ol ref={listRef} className="relative mt-12 grid gap-9 lg:mt-16 lg:grid-cols-5 lg:gap-6">
      {/* Desktop: horizontal line through the step markers */}
      <span aria-hidden="true" className="absolute left-[10%] right-[10%] top-[22px] hidden h-[2px] rounded-full bg-[#DCE6F0] lg:block" />
      <span
        aria-hidden="true"
        className="aiaas-process__fill absolute left-[10%] right-[10%] top-[22px] hidden h-[2px] origin-left rounded-full bg-[#0088E0] lg:block"
        style={{ transform: `scaleX(${progress})` }}
      />
      {/* Mobile and tablet: vertical line */}
      <span aria-hidden="true" className="absolute bottom-[22px] left-[21px] top-[22px] w-[2px] rounded-full bg-[#DCE6F0] lg:hidden" />
      <span
        aria-hidden="true"
        className="aiaas-process__fill absolute bottom-[22px] left-[21px] top-[22px] w-[2px] origin-top rounded-full bg-[#0088E0] lg:hidden"
        style={{ transform: `scaleY(${progress})` }}
      />

      {PROCESS_STEPS.map((step, i) => {
        const reached = progress >= i / last - 0.02;
        return (
          <li key={step.title} className="relative flex gap-5 lg:flex-col lg:items-center lg:gap-0 lg:text-center">
            <span
              aria-hidden="true"
              className={`relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 font-manrope text-sm font-extrabold transition-colors duration-500 ${
                reached ? 'border-[#0088E0] bg-[#0088E0] text-white' : 'border-[#DCE6F0] bg-white text-slate-500'
              }`}
            >
              {i + 1}
            </span>
            <div className="pt-1.5 lg:mt-5 lg:pt-0">
              <h3 className="font-display text-xl font-bold tracking-[-0.02em] text-[#10233F]">{step.title}</h3>
              <p className="mt-2 max-w-[260px] text-[15px] leading-relaxed text-slate-600 lg:mx-auto">{step.text}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/* -------------------------------------------------------------------------- */
/* Use cases: tabs, one open at a time                                         */
/* -------------------------------------------------------------------------- */

const USE_CASES = [
  {
    id: 'education',
    label: 'Education',
    problem: 'Admissions teams answer the same questions all day.',
    solution: 'An agent answers routine enquiries and passes serious applicants to staff.',
  },
  {
    id: 'healthcare',
    label: 'Healthcare',
    problem: 'Front desks lose hours to appointment calls.',
    solution: 'An assistant handles booking requests and reminders. Staff stay in control.',
  },
  {
    id: 'retail',
    label: 'Retail',
    problem: 'Customer messages arrive on many channels.',
    solution: 'One agent sorts them, drafts replies and flags urgent ones.',
  },
  {
    id: 'finance',
    label: 'Finance',
    problem: 'Teams retype data from documents.',
    solution: 'Documents are read, checked and sent for human approval.',
  },
  {
    id: 'agriculture',
    label: 'Agriculture',
    problem: 'Farmers wait too long for basic guidance.',
    solution: 'A local-language assistant answers common questions and refers hard ones to experts.',
  },
];

function UseCaseTabs() {
  const [selected, setSelected] = useState(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const focusTab = (index: number) => {
    const next = (index + USE_CASES.length) % USE_CASES.length;
    setSelected(next);
    tabRefs.current[next]?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      focusTab(index + 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      focusTab(index - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusTab(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      focusTab(USE_CASES.length - 1);
    }
  };

  const current = USE_CASES[selected];

  return (
    <div className="mt-10">
      <div role="tablist" aria-label="Industries" className="flex flex-wrap gap-2">
        {USE_CASES.map((uc, i) => {
          const isSelected = i === selected;
          return (
            <button
              key={uc.id}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              id={`use-case-tab-${uc.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`use-case-panel-${uc.id}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setSelected(i)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={`min-h-[44px] cursor-pointer rounded-full border px-5 font-manrope text-sm font-bold transition-colors duration-150 ${focusRing} ${
                isSelected
                  ? 'border-[#10233F] bg-[#10233F] text-white'
                  : 'border-[#DCE6F0] bg-white text-[#10233F] hover:border-[#0088E0]/40 hover:bg-[#F4F8FC]'
              }`}
            >
              {uc.label}
            </button>
          );
        })}
      </div>

      <div
        key={current.id}
        id={`use-case-panel-${current.id}`}
        role="tabpanel"
        aria-labelledby={`use-case-tab-${current.id}`}
        tabIndex={0}
        className={`aiaas-tabpanel mt-6 grid gap-4 rounded-[28px] border border-[#DCE6F0] bg-white p-4 sm:p-6 md:grid-cols-[1fr_auto_1fr] md:items-stretch md:gap-5 ${focusRing}`}
      >
        <div className="rounded-2xl bg-[#F8FAFC] p-5 sm:p-6">
          <p className="font-manrope text-xs font-bold uppercase tracking-[0.16em] text-slate-600">The problem</p>
          <p className="mt-3 font-display text-xl font-semibold leading-snug tracking-[-0.01em] text-[#10233F] sm:text-2xl">
            {current.problem}
          </p>
        </div>
        <div aria-hidden="true" className="flex items-center justify-center text-[#0088E0]">
          <ArrowRight className="h-6 w-6 rotate-90 md:rotate-0" />
        </div>
        <div className="rounded-2xl border border-[#CFE6F8] bg-[#F4F8FC] p-5 sm:p-6">
          <p className="font-manrope text-xs font-bold uppercase tracking-[0.16em] text-[#1F6AAE]">How AI helps</p>
          <p className="mt-3 font-display text-xl font-semibold leading-snug tracking-[-0.01em] text-[#10233F] sm:text-2xl">
            {current.solution}
          </p>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Light fade-ins for sections below the hero                                  */
/* -------------------------------------------------------------------------- */

function useReveal(rootRef: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const items = Array.from(root.querySelectorAll<HTMLElement>('[data-reveal]'));
    if (prefersReducedMotion() || typeof IntersectionObserver === 'undefined') {
      items.forEach((el) => el.classList.add('is-revealed'));
      return;
    }
    root.classList.add('aiaas-reveal-ready');
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-revealed');
            io.unobserve(entry.target);
          }
        });
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 }
    );
    items.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [rootRef]);
}

/* -------------------------------------------------------------------------- */
/* Page                                                                        */
/* -------------------------------------------------------------------------- */

export const HomePage: React.FC<HomePageProps> = ({ onOpenContact, onOpenCareerLevels, onOpenEvents }) => {
  const mainRef = useRef<HTMLElement | null>(null);
  useReveal(mainRef);

  const caseStudies = CASE_STUDIES.slice(0, 3);

  return (
    <main ref={mainRef} id="main-content" className="aiaas-home font-editorial text-[#0F172A]">
      {/* 5.1 Hero */}
      <section aria-labelledby="home-hero-title" className="aiaas-hero relative overflow-hidden">
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-5 pb-16 pt-28 sm:px-8 sm:pb-20 sm:pt-32 lg:grid-cols-[1.05fr_0.95fr] lg:gap-10 lg:px-10 lg:pb-24 lg:pt-36">
          <div>
            <p className={eyebrow}>AI as a Service</p>
            <h1
              id="home-hero-title"
              className="mt-4 font-display text-[40px] font-extrabold leading-[1.04] tracking-[-0.04em] text-[#10233F] sm:text-6xl lg:text-[54px] xl:text-[62px]"
            >
              AI that works
              <span className="block text-[#0088E0]">inside your business.</span>
            </h1>
            <p className="mt-6 max-w-[560px] text-base leading-[1.7] text-[#405875] sm:text-lg">
              We design, build and run AI agents, enterprise products and digital growth systems, so your team spends
              less time on repeat work.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => onOpenContact()} className={primaryButton}>
                Book a call
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => siteNavigate({ view: 'home', section: 'services' })}
                className={secondaryButton}
              >
                See what we build
              </button>
            </div>
            <ul className="mt-9 flex flex-wrap gap-3" aria-label="What we do">
              {[
                { label: 'AI Agents', Icon: Workflow, tint: 'from-[#0088E0] to-[#0066B3]' },
                { label: 'Enterprise Products', Icon: LayoutGrid, tint: 'from-[#10233F] to-[#24476A]' },
                { label: 'Digital Growth', Icon: TrendingUp, tint: 'from-[#0E9F8E] to-[#0B7C70]' },
              ].map(({ label, Icon, tint }) => (
                <li
                  key={label}
                  className="inline-flex items-center gap-3 rounded-2xl border border-white/80 bg-white/75 px-4 py-2.5 shadow-[0_8px_24px_rgba(24,72,120,0.10)] backdrop-blur-md"
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm ${tint}`}
                  >
                    <Icon className="h-4 w-4" strokeWidth={2.4} />
                  </span>
                  <span className="whitespace-nowrap font-manrope text-sm font-bold text-[#163451]">{label}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex justify-center lg:justify-end">
            <WorkflowPanel />
          </div>
        </div>
      </section>

      {/* 5.2 Problem strip */}
      <section aria-label="The work we take off your team" className="border-y border-[#DCE6F0] bg-white">
        <p className="mx-auto max-w-7xl px-5 py-7 text-center font-display text-lg font-semibold leading-relaxed tracking-[-0.01em] text-[#10233F] sm:px-8 sm:text-xl lg:px-10">
          Slow replies. Manual data entry. Tools that don&rsquo;t talk to each other.{' '}
          <span className="text-[#0B6BB0]">That&rsquo;s the work we take off your team.</span>
        </p>
      </section>

      {/* 5.3 Services */}
      <section id="services" aria-labelledby="services-title" className="scroll-mt-20 py-20 sm:py-24 lg:py-28">
        <div className="mx-auto max-w-7xl px-5 sm:px-8 lg:px-10">
          <div data-reveal>
            <p className={eyebrow}>Services</p>
            <h2 id="services-title" className={`mt-3 ${sectionTitle}`}>
              What we build
            </h2>
          </div>

          <div className="mt-10 grid gap-5 lg:grid-cols-12">
            {/* Featured: AI as a Service */}
            <article
              data-reveal
              aria-labelledby="service-ai-title"
              className="aiaas-featured relative overflow-hidden rounded-[32px] bg-[#10233F] p-7 text-white sm:p-10 lg:col-span-7 lg:row-span-2 lg:p-12"
            >
              <h3 id="service-ai-title" className="font-display text-3xl font-extrabold tracking-[-0.03em] text-white sm:text-4xl">
                AI as a Service
              </h3>
              <p className="mt-4 max-w-[520px] text-base leading-relaxed text-slate-200 sm:text-lg">
                AI agents and automations, built around how you already work and maintained by us.
              </p>
              <ul className="mt-8 grid gap-3 sm:grid-cols-2">
                {['Customer support agents', 'Sales and lead follow-up', 'Document and data processing', 'Internal knowledge assistants'].map(
                  (item) => (
                    <li key={item} className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3.5">
                      <span aria-hidden="true" className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#38BDF8]/20 text-sky-300">
                        <Check className="h-3.5 w-3.5" strokeWidth={3} />
                      </span>
                      <span className="font-manrope text-[15px] font-semibold text-white">{item}</span>
                    </li>
                  )
                )}
              </ul>
              <button
                type="button"
                onClick={() => onOpenContact(CONTACT_TOPICS.ai)}
                className={`mt-9 inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-full bg-white px-6 font-manrope text-sm font-bold text-[#10233F] transition-colors hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300`}
              >
                Discuss an AI project
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </article>

            <article
              data-reveal
              aria-labelledby="service-product-title"
              className="flex flex-col rounded-[28px] border border-[#DCE6F0] bg-white p-7 sm:p-8 lg:col-span-5"
            >
              <h3 id="service-product-title" className="font-display text-2xl font-bold tracking-[-0.02em] text-[#10233F]">
                Enterprise product building
              </h3>
              <p className="mt-3 flex-1 text-[15px] leading-relaxed text-slate-600 sm:text-base">
                Web apps, mobile apps, SaaS platforms and internal tools, from first idea to live product.
              </p>
              <div className="mt-6">
                <button type="button" onClick={() => onOpenContact(CONTACT_TOPICS.product)} className={secondaryButton}>
                  Plan a product
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </article>

            <article
              data-reveal
              aria-labelledby="service-marketing-title"
              className="flex flex-col rounded-[28px] border border-[#DCE6F0] bg-[#F4F8FC] p-7 sm:p-8 lg:col-span-5"
            >
              <h3 id="service-marketing-title" className="font-display text-2xl font-bold tracking-[-0.02em] text-[#10233F]">
                Digital marketing
              </h3>
              <p className="mt-3 flex-1 text-[15px] leading-relaxed text-slate-600 sm:text-base">
                SEO, paid ads, content and campaigns, with AI speeding up the work.
              </p>
              <div className="mt-6">
                <button type="button" onClick={() => onOpenContact(CONTACT_TOPICS.marketing)} className={secondaryButton}>
                  Grow your reach
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* 5.4 How we work */}
      <section
        id="how-we-work"
        aria-labelledby="how-we-work-title"
        className="scroll-mt-20 border-y border-[#DCE6F0] bg-[#F4F8FC] py-20 sm:py-24 lg:py-28"
      >
        <div className="mx-auto max-w-7xl px-5 sm:px-8 lg:px-10">
          <div data-reveal>
            <p className={eyebrow}>How we work</p>
            <h2 id="how-we-work-title" className={`mt-3 ${sectionTitle}`}>
              From first call to live system
            </h2>
          </div>
          <ProcessLine />
        </div>
      </section>

      {/* 5.5 Use cases */}
      <section aria-labelledby="use-cases-title" className="py-20 sm:py-24 lg:py-28">
        <div className="mx-auto max-w-7xl px-5 sm:px-8 lg:px-10" data-reveal>
          <p className={eyebrow}>Example use cases</p>
          <h2 id="use-cases-title" className={`mt-3 ${sectionTitle}`}>
            Where it helps first
          </h2>
          <UseCaseTabs />
        </div>
      </section>

      {/* 5.6 Recent work: hidden until there are real case studies */}
      {caseStudies.length > 0 && (
        <section aria-labelledby="work-title" className="border-t border-[#DCE6F0] py-20 sm:py-24 lg:py-28">
          <div className="mx-auto max-w-7xl px-5 sm:px-8 lg:px-10">
            <h2 id="work-title" className={sectionTitle} data-reveal>
              Recent work
            </h2>
            <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {caseStudies.map((cs) => (
                <article key={cs.name} data-reveal className="flex flex-col overflow-hidden rounded-[28px] border border-[#DCE6F0] bg-white">
                  <img src={cs.image} alt={cs.imageAlt} loading="lazy" decoding="async" className="aspect-[16/10] w-full object-cover" />
                  <div className="flex flex-1 flex-col p-6">
                    <h3 className="font-display text-xl font-bold text-[#10233F]">{cs.name}</h3>
                    <dl className="mt-4 space-y-3 text-[15px] leading-relaxed">
                      <div>
                        <dt className="font-manrope text-xs font-bold uppercase tracking-[0.14em] text-slate-600">Problem</dt>
                        <dd className="mt-1 text-slate-700">{cs.problem}</dd>
                      </div>
                      <div>
                        <dt className="font-manrope text-xs font-bold uppercase tracking-[0.14em] text-slate-600">What we built</dt>
                        <dd className="mt-1 text-slate-700">{cs.whatWeBuilt}</dd>
                      </div>
                      <div>
                        <dt className="font-manrope text-xs font-bold uppercase tracking-[0.14em] text-slate-600">Result</dt>
                        <dd className="mt-1 text-slate-700">{cs.result}</dd>
                      </div>
                    </dl>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 5.7 Our products */}
      <section aria-labelledby="products-title" className="border-t border-[#DCE6F0] bg-white py-20 sm:py-24 lg:py-28">
        <div className="mx-auto max-w-7xl px-5 sm:px-8 lg:px-10">
          <h2 id="products-title" className={sectionTitle} data-reveal>
            Also from Teklozy
          </h2>
          <div className="mt-10 grid gap-5 md:grid-cols-2">
            <article data-reveal aria-labelledby="product-lms-title" className="flex flex-col rounded-[28px] border border-[#DCE6F0] bg-[#F4F8FC] p-7 sm:p-9">
              <h3 id="product-lms-title" className="font-display text-2xl font-bold tracking-[-0.02em] text-[#10233F]">
                {LMS_NAME}
              </h3>
              <p className="mt-3 flex-1 text-[15px] leading-relaxed text-slate-600 sm:text-base">
                Our learning platform. Ten levels from first skill to first job.
              </p>
              <div className="mt-6">
                <button type="button" onClick={onOpenCareerLevels} className={secondaryButton}>
                  Explore Career Levels
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </article>
            <article data-reveal aria-labelledby="product-hackathon-title" className="flex flex-col rounded-[28px] border border-[#DCE6F0] bg-[#F4F8FC] p-7 sm:p-9">
              <h3 id="product-hackathon-title" className="font-display text-2xl font-bold tracking-[-0.02em] text-[#10233F]">
                {HACKATHON_NAME}
              </h3>
              <p className="mt-3 flex-1 text-[15px] leading-relaxed text-slate-600 sm:text-base">
                Our 24-hour build event for students solving real problems.
              </p>
              <div className="mt-6">
                <button type="button" onClick={onOpenEvents} className={secondaryButton}>
                  See events
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </article>
          </div>
        </div>
      </section>
      {/* 5.8 Final call to action: rendered by the shared footer band (ctaVariant="business") */}
    </main>
  );
};

export default HomePage;
