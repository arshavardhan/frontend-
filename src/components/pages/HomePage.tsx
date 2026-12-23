import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  ChartColumn,
  Check,
  CircleCheck,
  FileText,
  Globe,
  Headset,
  History,
  KeyRound,
  MessageCircle,
  Power,
  Target,
  UserCheck,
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
const eyebrow = 'font-manrope text-xs font-bold uppercase tracking-[0.16em] text-[#1F6AAE]';
const sectionTitle =
  'font-display text-3xl font-extrabold tracking-[-0.03em] text-[#10233F] sm:text-4xl lg:text-[44px] lg:leading-[1.08]';
const container = 'mx-auto max-w-7xl px-5 sm:px-8 lg:px-10';

/** Arrow-key navigation shared by the tab lists on this page. */
function useTabKeys(count: number, select: (i: number) => void, vertical = false) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = vertical ? ['ArrowDown', 'ArrowRight'] : ['ArrowRight', 'ArrowDown'];
    const prev = vertical ? ['ArrowUp', 'ArrowLeft'] : ['ArrowLeft', 'ArrowUp'];
    let target = -1;
    if (next.includes(e.key)) target = (index + 1) % count;
    else if (prev.includes(e.key)) target = (index - 1 + count) % count;
    else if (e.key === 'Home') target = 0;
    else if (e.key === 'End') target = count - 1;
    if (target < 0) return;
    e.preventDefault();
    select(target);
    refs.current[target]?.focus();
  };
  return { refs, onKeyDown };
}

/* -------------------------------------------------------------------------- */
/* Hero: agent console                                                         */
/* -------------------------------------------------------------------------- */

type FeedItem =
  | { kind: 'in'; channel: string; text: string }
  | { kind: 'step'; text: string }
  | { kind: 'out'; text: string }
  | { kind: 'status'; text: string; tone: 'approve' | 'done' };

const CONSOLE_AGENTS: Array<{ id: string; name: string; Icon: typeof Headset; feed: FeedItem[] }> = [
  {
    id: 'support',
    name: 'Support',
    Icon: Headset,
    feed: [
      { kind: 'in', channel: 'WhatsApp', text: 'Can I change the delivery address on my order?' },
      { kind: 'step', text: 'Finds the order and checks your delivery rules' },
      { kind: 'out', text: 'Yes — it hasn’t shipped yet. I’ve updated the address and sent you a confirmation.' },
      { kind: 'status', text: 'Resolved · logged in your helpdesk', tone: 'done' },
    ],
  },
  {
    id: 'sales',
    name: 'Sales',
    Icon: Target,
    feed: [
      { kind: 'in', channel: 'Website form', text: 'New enquiry: pricing for a team plan' },
      { kind: 'step', text: 'Checks the enquiry against your ideal customer' },
      { kind: 'step', text: 'Adds the lead and notes to your CRM' },
      { kind: 'out', text: 'Thanks for reaching out — here are two times to speak with our team this week.' },
      { kind: 'status', text: 'Call booked · owner notified', tone: 'done' },
    ],
  },
  {
    id: 'documents',
    name: 'Documents',
    Icon: FileText,
    feed: [
      { kind: 'in', channel: 'Email', text: 'Invoice attached (PDF, 3 pages)' },
      { kind: 'step', text: 'Reads the supplier, line items and due date' },
      { kind: 'step', text: 'Matches it to the purchase order' },
      { kind: 'status', text: 'Ready for finance approval', tone: 'approve' },
    ],
  },
  {
    id: 'operations',
    name: 'Operations',
    Icon: Workflow,
    feed: [
      { kind: 'in', channel: 'Every morning', text: 'Sales, stock and orders in three different sheets' },
      { kind: 'step', text: 'Combines and cleans the data' },
      { kind: 'step', text: 'Flags anything unusual' },
      { kind: 'out', text: 'Daily summary posted to your team with two items to check.' },
      { kind: 'status', text: 'Sent to your team', tone: 'done' },
    ],
  },
];

const ITEM_MS = 1150;
const HOLD_MS = 2600;

function AgentConsole() {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [reduced] = useState(() => prefersReducedMotion());
  const [agentIndex, setAgentIndex] = useState(0);
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? 99 : 1));
  const [autoplay, setAutoplay] = useState(() => !prefersReducedMotion());
  const [inView, setInView] = useState(true);
  const { refs, onKeyDown } = useTabKeys(CONSOLE_AGENTS.length, (i) => choose(i));

  const agent = CONSOLE_AGENTS[agentIndex];
  const complete = shown >= agent.feed.length;

  function choose(i: number) {
    setAgentIndex(i);
    setShown(reduced ? 99 : 1);
    setAutoplay(false);
  }

  useEffect(() => {
    const el = panelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (reduced || !inView) return;
    let timer = 0;
    if (!complete) {
      timer = window.setTimeout(() => setShown((n) => n + 1), ITEM_MS);
    } else if (autoplay) {
      timer = window.setTimeout(() => {
        setAgentIndex((i) => (i + 1) % CONSOLE_AGENTS.length);
        setShown(1);
      }, HOLD_MS);
    }
    return () => window.clearTimeout(timer);
  }, [shown, complete, autoplay, reduced, inView]);

  const visible = agent.feed.slice(0, Math.min(shown, agent.feed.length));

  return (
    <div
      ref={panelRef}
      className="aiaas-console relative w-full max-w-[500px] overflow-hidden rounded-[28px] border border-[#DCE6F0] bg-white shadow-[0_40px_80px_-48px_rgba(16,35,63,0.55)]"
    >
      <div className="flex items-center justify-between border-b border-[#EEF3F8] px-5 py-3.5 sm:px-6">
        <p className="font-manrope text-sm font-bold text-[#10233F]">Teklozy agents</p>
        <span className="inline-flex items-center gap-2 font-manrope text-xs font-semibold text-[#0F766E]">
          <span aria-hidden="true" className="aiaas-live-dot h-2 w-2 rounded-full bg-[#14B8A6]" />
          Running
        </span>
      </div>

      <div role="tablist" aria-label="Agents" className="flex gap-1 overflow-x-auto px-3 pt-3 sm:px-4">
        {CONSOLE_AGENTS.map((a, i) => {
          const selected = i === agentIndex;
          return (
            <button
              key={a.id}
              ref={(el) => {
                refs.current[i] = el;
              }}
              id={`console-tab-${a.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls="console-panel"
              tabIndex={selected ? 0 : -1}
              onClick={() => choose(i)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={`inline-flex min-h-[40px] shrink-0 cursor-pointer items-center gap-2 rounded-full px-3.5 font-manrope text-[13px] font-bold transition-colors ${focusRing} ${
                selected ? 'bg-[#10233F] text-white' : 'text-slate-600 hover:bg-[#F4F8FC] hover:text-[#10233F]'
              }`}
            >
              <a.Icon className="h-4 w-4" aria-hidden="true" />
              {a.name}
            </button>
          );
        })}
      </div>

      <div
        id="console-panel"
        role="tabpanel"
        aria-labelledby={`console-tab-${agent.id}`}
        className="flex min-h-[300px] flex-col gap-3 px-4 pb-5 pt-4 sm:px-5"
      >
        {visible.map((item, i) => (
          <ConsoleItem key={`${agent.id}-${i}`} item={item} />
        ))}
        {!complete && !reduced && (
          <span aria-hidden="true" className="aiaas-typing ml-1 mt-1 flex gap-1">
            <span />
            <span />
            <span />
          </span>
        )}
      </div>
    </div>
  );
}

function ConsoleItem({ item }: { item: FeedItem }) {
  if (item.kind === 'in') {
    return (
      <div className="aiaas-feed-item max-w-[88%]">
        <p className="mb-1 font-manrope text-[11px] font-bold text-slate-500">{item.channel}</p>
        <p className="rounded-2xl rounded-tl-md border border-[#E6EDF5] bg-[#F8FAFC] px-4 py-2.5 text-[14px] leading-snug text-[#0F172A]">
          {item.text}
        </p>
      </div>
    );
  }
  if (item.kind === 'step') {
    return (
      <p className="aiaas-feed-item flex items-center gap-2.5 pl-1 font-manrope text-[13px] font-semibold text-slate-600">
        <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#E3F1FB] text-[#0B6BB0]">
          <Check className="h-3 w-3" strokeWidth={3} />
        </span>
        {item.text}
      </p>
    );
  }
  if (item.kind === 'out') {
    return (
      <div className="aiaas-feed-item ml-auto max-w-[88%]">
        <p className="mb-1 text-right font-manrope text-[11px] font-bold text-[#0B6BB0]">Agent reply</p>
        <p className="rounded-2xl rounded-tr-md bg-[#0B6BB0] px-4 py-2.5 text-[14px] leading-snug text-white">{item.text}</p>
      </div>
    );
  }
  return (
    <div className="aiaas-feed-item mt-1 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DCE6F0] bg-[#F8FBFE] px-4 py-3">
      <span className="inline-flex items-center gap-2 font-manrope text-[13px] font-bold text-[#10233F]">
        <CircleCheck className={`h-4 w-4 ${item.tone === 'done' ? 'text-[#0F766E]' : 'text-[#0B6BB0]'}`} aria-hidden="true" />
        {item.text}
      </span>
      {item.tone === 'approve' && (
        <span aria-hidden="true" className="rounded-full bg-[#10233F] px-3 py-1 font-manrope text-xs font-bold text-white">
          Approve
        </span>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Agents we build and run                                                     */
/* -------------------------------------------------------------------------- */

const AGENTS = [
  {
    id: 'support',
    name: 'Customer support agent',
    Icon: Headset,
    summary: 'Answers customers on chat, WhatsApp and email at any hour, and hands complex cases to your team.',
    handles: ['Order, booking and account questions', 'Returns and policy questions, using your rules', 'Collects the details your team needs before handing over'],
    channels: ['Website chat', 'WhatsApp', 'Email'],
    human: 'Refunds, complaints and anything unusual go to a person.',
  },
  {
    id: 'sales',
    name: 'Sales and lead agent',
    Icon: Target,
    summary: 'Replies to every new enquiry quickly, qualifies it and keeps your CRM up to date.',
    handles: ['A first reply to every enquiry', 'Qualifying questions and call booking', 'Follow-up reminders so no lead goes cold'],
    channels: ['Website forms', 'WhatsApp', 'Email', 'CRM'],
    human: 'Your sales team takes over every qualified lead.',
  },
  {
    id: 'documents',
    name: 'Document agent',
    Icon: FileText,
    summary: 'Reads invoices, forms and contracts, pulls out the data and checks it against your records.',
    handles: ['Fields from PDFs, scans and photos', 'Matching against orders and records', 'Flagging anything that doesn’t add up'],
    channels: ['Email inbox', 'Shared drive', 'ERP'],
    human: 'Your team approves each record before it is saved.',
  },
  {
    id: 'knowledge',
    name: 'Knowledge assistant',
    Icon: BookOpen,
    summary: 'Gives your team answers from your own documents, policies and past work, with the source.',
    handles: ['Answers with a link to where they came from', 'Faster onboarding for new staff', 'First drafts of replies and documents'],
    channels: ['Team chat', 'Web app'],
    human: 'Each person only sees what they are allowed to see.',
  },
  {
    id: 'operations',
    name: 'Operations agent',
    Icon: Workflow,
    summary: 'Takes over repetitive back-office steps that move data between your tools.',
    handles: ['Copying data between systems', 'Scheduling and reminders', 'Routine daily checks'],
    channels: ['Spreadsheets', 'CRM', 'ERP', 'Email'],
    human: 'Exceptions are sent to the right person to decide.',
  },
  {
    id: 'reporting',
    name: 'Reporting agent',
    Icon: ChartColumn,
    summary: 'Pulls numbers from your tools and sends a clear written summary every day or week.',
    handles: ['Combining data from several sources', 'Spotting unusual changes', 'Plain-language summaries for managers'],
    channels: ['Spreadsheets', 'Databases', 'Email', 'WhatsApp'],
    human: 'Decisions stay with your managers.',
  },
];

function AgentsCatalog({ onOpenContact }: { onOpenContact: HomePageProps['onOpenContact'] }) {
  const [selected, setSelected] = useState(0);
  const { refs, onKeyDown } = useTabKeys(AGENTS.length, setSelected, true);
  const agent = AGENTS[selected];

  return (
    <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-5 lg:mt-12 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-8">
      <div role="tablist" aria-label="AI agents" aria-orientation="vertical" className="flex flex-wrap gap-2 lg:flex-col lg:gap-1.5">
        {AGENTS.map((a, i) => {
          const isSelected = i === selected;
          return (
            <button
              key={a.id}
              ref={(el) => {
                refs.current[i] = el;
              }}
              id={`agent-tab-${a.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls="agent-panel"
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setSelected(i)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={`group flex min-h-[44px] cursor-pointer items-center gap-3 rounded-full border px-4 text-left transition-colors duration-150 lg:min-h-[64px] lg:rounded-2xl lg:px-5 ${focusRing} ${
                isSelected
                  ? 'border-[#10233F] bg-[#10233F] text-white'
                  : 'border-[#DCE6F0] bg-white text-[#10233F] hover:border-[#0088E0]/40 hover:bg-[#F4F8FC]'
              }`}
            >
              <a.Icon className={`h-[18px] w-[18px] shrink-0 ${isSelected ? 'text-sky-300' : 'text-[#0B6BB0]'}`} aria-hidden="true" />
              <span className="font-manrope text-sm font-bold lg:text-[15px]">{a.name}</span>
              <ArrowRight
                className={`ml-auto hidden h-4 w-4 transition-transform lg:block ${isSelected ? 'translate-x-0 opacity-100' : '-translate-x-1 opacity-0 group-hover:opacity-60'}`}
                aria-hidden="true"
              />
            </button>
          );
        })}
      </div>

      <div
        key={agent.id}
        id="agent-panel"
        role="tabpanel"
        aria-labelledby={`agent-tab-${agent.id}`}
        tabIndex={0}
        className={`aiaas-tabpanel flex flex-col rounded-[28px] border border-[#DCE6F0] bg-white p-6 sm:p-8 lg:p-10 ${focusRing}`}
      >
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#E3F1FB] text-[#0B6BB0]">
            <agent.Icon className="h-5 w-5" />
          </span>
          <h3 className="font-display text-2xl font-bold tracking-[-0.02em] text-[#10233F] sm:text-[28px]">{agent.name}</h3>
        </div>
        <p className="mt-4 text-base leading-relaxed text-slate-700 sm:text-lg">{agent.summary}</p>

        <div className="mt-7 grid gap-6 sm:grid-cols-2">
          <div>
            <p className="font-manrope text-xs font-bold uppercase tracking-[0.14em] text-slate-600">What it handles</p>
            <ul className="mt-3 space-y-2.5">
              {agent.handles.map((h) => (
                <li key={h} className="flex items-start gap-2.5 text-[15px] leading-snug text-[#0F172A]">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#0B6BB0]" strokeWidth={3} aria-hidden="true" />
                  {h}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="font-manrope text-xs font-bold uppercase tracking-[0.14em] text-slate-600">Where it works</p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {agent.channels.map((c) => (
                <li key={c} className="rounded-full border border-[#DCE6F0] bg-[#F8FAFC] px-3 py-1.5 font-manrope text-[13px] font-semibold text-[#10233F]">
                  {c}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <p className="mt-7 flex items-start gap-2.5 rounded-2xl bg-[#F4F8FC] px-4 py-3.5 text-[15px] leading-snug text-[#10233F]">
          <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0B6BB0]" aria-hidden="true" />
          {agent.human}
        </p>

        <div className="mt-7">
          <button type="button" onClick={() => onOpenContact(CONTACT_TOPICS.ai)} className={primaryButton}>
            Discuss this agent
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* What "as a service" means: the service stack                                */
/* -------------------------------------------------------------------------- */

const STACK = [
  { label: 'Your customers and team', items: ['Website', 'WhatsApp', 'Email', 'Phone'], tone: 'plain' },
  { label: 'Your AI agents', items: ['Support', 'Sales', 'Documents', 'Operations'], tone: 'agents' },
  { label: 'Run by Teklozy', items: ['Hosting', 'Monitoring', 'Security', 'Updates', 'Human handoff'], tone: 'teklozy' },
  { label: 'Your tools and data', items: ['CRM', 'Spreadsheets', 'ERP', 'Helpdesk', 'Databases'], tone: 'plain' },
] as const;

function ServiceStack() {
  return (
    <div className="relative" aria-label="How AI as a Service fits into your business" role="group">
      {STACK.map((layer, i) => (
        <React.Fragment key={layer.label}>
          {i > 0 && (
            <div aria-hidden="true" className="aiaas-stack-link mx-auto flex h-9 w-full max-w-[60%] justify-between px-6">
              <span />
              <span />
              <span />
            </div>
          )}
          <div
            className={`rounded-2xl border px-4 py-4 sm:px-5 ${
              layer.tone === 'agents'
                ? 'border-sky-400/50 bg-[#0B6BB0]'
                : layer.tone === 'teklozy'
                  ? 'border-white/20 bg-white/[0.10]'
                  : 'border-white/10 bg-white/[0.04]'
            }`}
          >
            <p className={`font-manrope text-xs font-bold uppercase tracking-[0.14em] ${layer.tone === 'agents' ? 'text-sky-100' : 'text-sky-300'}`}>
              {layer.label}
            </p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {layer.items.map((item) => (
                <li
                  key={item}
                  className={`rounded-full px-3 py-1.5 font-manrope text-[13px] font-semibold ${
                    layer.tone === 'agents' ? 'bg-white text-[#10233F]' : 'border border-white/15 bg-white/[0.06] text-white'
                  }`}
                >
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </React.Fragment>
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Industries                                                                   */
/* -------------------------------------------------------------------------- */

const INDUSTRIES = [
  {
    id: 'education',
    label: 'Education',
    today: 'Admissions teams answer the same questions all day.',
    agent: 'An admissions agent answers routine enquiries and passes serious applicants to staff.',
  },
  {
    id: 'healthcare',
    label: 'Healthcare',
    today: 'Front desks lose hours to appointment calls.',
    agent: 'A booking assistant handles requests and reminders while staff stay in control.',
  },
  {
    id: 'retail',
    label: 'Retail',
    today: 'Customer messages arrive on many channels.',
    agent: 'One agent sorts them, drafts replies and flags the urgent ones.',
  },
  {
    id: 'finance',
    label: 'Finance',
    today: 'Teams retype data from documents.',
    agent: 'Documents are read, checked and sent for human approval.',
  },
  {
    id: 'agriculture',
    label: 'Agriculture',
    today: 'Farmers wait too long for basic guidance.',
    agent: 'A local-language assistant answers common questions and refers hard ones to experts.',
  },
];

function IndustryTabs() {
  const [selected, setSelected] = useState(0);
  const { refs, onKeyDown } = useTabKeys(INDUSTRIES.length, setSelected);
  const current = INDUSTRIES[selected];

  return (
    <div className="mt-10">
      <div role="tablist" aria-label="Industries" className="flex flex-wrap gap-2">
        {INDUSTRIES.map((ind, i) => {
          const isSelected = i === selected;
          return (
            <button
              key={ind.id}
              ref={(el) => {
                refs.current[i] = el;
              }}
              id={`industry-tab-${ind.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls="industry-panel"
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setSelected(i)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={`min-h-[44px] cursor-pointer rounded-full border px-5 font-manrope text-sm font-bold transition-colors duration-150 ${focusRing} ${
                isSelected
                  ? 'border-[#10233F] bg-[#10233F] text-white'
                  : 'border-[#DCE6F0] bg-white text-[#10233F] hover:border-[#0088E0]/40 hover:bg-[#F4F8FC]'
              }`}
            >
              {ind.label}
            </button>
          );
        })}
      </div>

      <div
        key={current.id}
        id="industry-panel"
        role="tabpanel"
        aria-labelledby={`industry-tab-${current.id}`}
        tabIndex={0}
        className={`aiaas-tabpanel mt-6 grid overflow-hidden rounded-[28px] border border-[#DCE6F0] bg-white md:grid-cols-2 ${focusRing}`}
      >
        <div className="p-6 sm:p-8">
          <p className="font-manrope text-xs font-bold uppercase tracking-[0.14em] text-slate-600">Today</p>
          <p className="mt-3 font-display text-xl font-semibold leading-snug tracking-[-0.01em] text-slate-700 sm:text-2xl">{current.today}</p>
        </div>
        <div className="border-t border-[#DCE6F0] bg-[#F4F8FC] p-6 sm:p-8 md:border-l md:border-t-0">
          <p className="font-manrope text-xs font-bold uppercase tracking-[0.14em] text-[#1F6AAE]">With a Teklozy agent</p>
          <p className="mt-3 font-display text-xl font-semibold leading-snug tracking-[-0.01em] text-[#10233F] sm:text-2xl">{current.agent}</p>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* How we work: line that draws itself on scroll                               */
/* -------------------------------------------------------------------------- */

const PROCESS_STEPS = [
  { title: 'Discover', text: 'We learn your process and find where an agent will actually help.' },
  { title: 'Design', text: 'You see the workflow and screens before we build.' },
  { title: 'Build', text: 'Short cycles, with something to review in each one.' },
  { title: 'Launch', text: 'We connect it to your tools and train your team.' },
  { title: 'Run and improve', text: 'We monitor it, fix issues and keep making it better.' },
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
      const p = horizontal ? (vh * 0.85 - rect.top) / (vh * 0.4) : (vh * 0.75 - rect.top) / Math.max(rect.height, 1);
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
    <ol ref={listRef} className="relative mt-12 grid gap-9 lg:mt-14 lg:grid-cols-5 lg:gap-6">
      <span aria-hidden="true" className="absolute left-[10%] right-[10%] top-[22px] hidden h-[2px] rounded-full bg-[#DCE6F0] lg:block" />
      <span
        aria-hidden="true"
        className="aiaas-process__fill absolute left-[10%] right-[10%] top-[22px] hidden h-[2px] origin-left rounded-full bg-[#0088E0] lg:block"
        style={{ transform: `scaleX(${progress})` }}
      />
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
/* Page                                                                        */
/* -------------------------------------------------------------------------- */

const MONTHLY = [
  'Watch every agent for errors and odd answers',
  'Fix issues and update it when your process changes',
  'Improve answers using real conversations',
  'Send you a short, plain-language report',
];

const PRINCIPLES = [
  { Icon: UserCheck, title: 'People approve what matters', text: 'Payments, refunds and anything sensitive wait for a person to say yes.' },
  { Icon: KeyRound, title: 'Only the access it needs', text: 'Each agent can reach only the tools and data its job requires.' },
  { Icon: History, title: 'Every action is recorded', text: 'You can see what an agent did, when and why.' },
  { Icon: Power, title: 'You stay in control', text: 'Pause or switch off any agent at any time.' },
];

export const HomePage: React.FC<HomePageProps> = ({ onOpenContact, onOpenCareerLevels, onOpenEvents }) => {
  const caseStudies = CASE_STUDIES.slice(0, 3);

  return (
    <main id="main-content" className="aiaas-home font-editorial text-[#0F172A]">
      {/* Hero */}
      <section aria-labelledby="home-hero-title" className="aiaas-hero relative overflow-hidden">
        <div className={`${container} relative grid grid-cols-[minmax(0,1fr)] items-center gap-12 pb-16 pt-28 sm:pb-20 sm:pt-32 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-12 lg:pb-24 lg:pt-36`}>
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-[#CFE6F8] bg-white/80 px-3.5 py-1.5 font-manrope text-xs font-bold text-[#0B6BB0]">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#0088E0]" />
              AI as a Service
            </p>
            <h1
              id="home-hero-title"
              className="mt-5 font-display text-[40px] font-extrabold leading-[1.04] tracking-[-0.04em] text-[#10233F] sm:text-[52px] lg:text-[46px] xl:text-[54px]"
            >
              <span className="block">AI agents that</span>
              <span className="block">do the work.</span>
              <span className="mt-1 block text-[#0088E0]">Built and run by Teklozy.</span>
            </h1>
            <p className="mt-6 max-w-[560px] text-base leading-[1.7] text-[#405875] sm:text-lg">
              Teklozy designs AI agents for your support, sales, documents and operations, connects them to the tools you
              already use, and runs them for you as a fully managed service.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => onOpenContact(CONTACT_TOPICS.ai)} className={primaryButton}>
                Book a call
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button type="button" onClick={() => siteNavigate({ view: 'home', section: 'services' })} className={secondaryButton}>
                See the agents
              </button>
            </div>
            <ul className="mt-9 flex flex-wrap gap-x-6 gap-y-3" aria-label="What you get">
              {['Managed end to end', 'Works with your tools', 'People stay in control'].map((t) => (
                <li key={t} className="flex items-center gap-2 font-manrope text-sm font-semibold text-[#163451]">
                  <CircleCheck className="h-[18px] w-[18px] text-[#0B6BB0]" aria-hidden="true" />
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex min-w-0 justify-center lg:justify-end">
            <AgentConsole />
          </div>
        </div>
      </section>

      {/* Agents we build and run */}
      <section id="services" aria-labelledby="services-title" className="scroll-mt-20 bg-white py-20 sm:py-24 lg:py-28">
        <div className={container}>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-end">
            <div>
              <p className={eyebrow}>AI agents</p>
              <h2 id="services-title" className={`mt-3 ${sectionTitle}`}>
                Agents we build and run for you
              </h2>
            </div>
            <p className="max-w-[520px] text-base leading-relaxed text-slate-600 lg:justify-self-end">
              Each agent is shaped around one job in your business, connected to your tools and checked by your team where
              it matters.
            </p>
          </div>
          <AgentsCatalog onOpenContact={onOpenContact} />
        </div>
      </section>

      {/* What "as a service" means */}
      <section aria-labelledby="aiaas-title" className="aiaas-navy relative overflow-hidden bg-[#10233F] py-20 text-white sm:py-24 lg:py-28">
        <div className={`${container} grid grid-cols-[minmax(0,1fr)] items-center gap-12 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:gap-16`}>
          <div>
            <p className="font-manrope text-xs font-bold uppercase tracking-[0.16em] text-sky-300">As a service</p>
            <h2 id="aiaas-title" className="mt-3 font-display text-3xl font-extrabold tracking-[-0.03em] text-white sm:text-4xl lg:text-[44px] lg:leading-[1.08]">
              You get working AI, not another system to look after.
            </h2>
            <ul className="mt-8 space-y-4">
              {[
                'We design and build each agent around your process.',
                'We host, monitor and improve it every month.',
                'No AI team, servers or models to manage on your side.',
                'Start with one agent, then add more as it proves itself.',
              ].map((t) => (
                <li key={t} className="flex items-start gap-3 text-base leading-relaxed text-slate-200 sm:text-[17px]">
                  <span aria-hidden="true" className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-400/20 text-sky-300">
                    <Check className="h-3.5 w-3.5" strokeWidth={3} />
                  </span>
                  {t}
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => onOpenContact(CONTACT_TOPICS.ai)}
              className="mt-9 inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-full bg-white px-6 font-manrope text-sm font-bold text-[#10233F] transition-colors hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300"
            >
              Start with one agent
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <ServiceStack />
        </div>
      </section>

      {/* Industries */}
      <section aria-labelledby="industries-title" className="bg-[#F4F8FC] py-20 sm:py-24 lg:py-28">
        <div className={container}>
          <p className={eyebrow}>Industries</p>
          <h2 id="industries-title" className={`mt-3 ${sectionTitle}`}>
            Where an agent helps first
          </h2>
          <IndustryTabs />
        </div>
      </section>

      {/* How we work */}
      <section id="how-we-work" aria-labelledby="how-we-work-title" className="scroll-mt-20 bg-white py-20 sm:py-24 lg:py-28">
        <div className={container}>
          <p className={eyebrow}>How we work</p>
          <h2 id="how-we-work-title" className={`mt-3 ${sectionTitle}`}>
            From first call to a live agent
          </h2>
          <ProcessLine />

          <div className="mt-14 grid gap-6 rounded-[28px] border border-[#DCE6F0] bg-[#F8FAFC] p-6 sm:p-8 lg:mt-16 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-center lg:p-10">
            <div>
              <h3 className="font-display text-2xl font-bold tracking-[-0.02em] text-[#10233F]">After launch, every month we</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-slate-600">This is what makes it a service, not a one-off project.</p>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2">
              {MONTHLY.map((m) => (
                <li key={m} className="flex items-start gap-3 rounded-2xl bg-white px-4 py-3.5 text-[15px] leading-snug text-[#0F172A] shadow-[0_1px_0_#DCE6F0]">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#0B6BB0]" strokeWidth={3} aria-hidden="true" />
                  {m}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Trust */}
      <section aria-labelledby="trust-title" className="border-t border-[#DCE6F0] bg-[#F8FAFC] py-20 sm:py-24">
        <div className={container}>
          <h2 id="trust-title" className={sectionTitle}>
            Built so you can trust it
          </h2>
          <ul className="mt-10 grid overflow-hidden rounded-[28px] border border-[#DCE6F0] bg-white sm:grid-cols-2 lg:grid-cols-4">
            {PRINCIPLES.map(({ Icon, title, text }, i) => (
              <li
                key={title}
                className={`p-6 sm:p-7 ${i > 0 ? 'border-t border-[#DCE6F0]' : ''} ${i === 1 ? 'sm:border-l sm:border-t-0' : ''} ${
                  i === 2 ? 'sm:border-t lg:border-l lg:border-t-0' : ''
                } ${i === 3 ? 'sm:border-l lg:border-t-0' : ''}`}
              >
                <Icon className="h-5 w-5 text-[#0B6BB0]" aria-hidden="true" />
                <h3 className="mt-4 font-display text-lg font-bold text-[#10233F]">{title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-slate-600">{text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Beyond agents */}
      <section aria-labelledby="beyond-title" className="bg-white py-20 sm:py-24 lg:py-28">
        <div className={container}>
          <p className={eyebrow}>Also from our team</p>
          <h2 id="beyond-title" className={`mt-3 ${sectionTitle}`}>
            Products and growth, built with AI
          </h2>
          <div className="mt-10 grid gap-5 md:grid-cols-2">
            <article aria-labelledby="service-product-title" className="flex flex-col rounded-[28px] border border-[#DCE6F0] bg-white p-7 sm:p-9">
              <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#E3F1FB] text-[#0B6BB0]">
                <Globe className="h-5 w-5" />
              </span>
              <h3 id="service-product-title" className="mt-5 font-display text-2xl font-bold tracking-[-0.02em] text-[#10233F]">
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
            <article aria-labelledby="service-marketing-title" className="flex flex-col rounded-[28px] border border-[#DCE6F0] bg-white p-7 sm:p-9">
              <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#E3F1FB] text-[#0B6BB0]">
                <MessageCircle className="h-5 w-5" />
              </span>
              <h3 id="service-marketing-title" className="mt-5 font-display text-2xl font-bold tracking-[-0.02em] text-[#10233F]">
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

      {/* Recent work: hidden until there are real case studies */}
      {caseStudies.length > 0 && (
        <section aria-labelledby="work-title" className="border-t border-[#DCE6F0] bg-white py-20 sm:py-24 lg:py-28">
          <div className={container}>
            <h2 id="work-title" className={sectionTitle}>
              Recent work
            </h2>
            <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {caseStudies.map((cs) => (
                <article key={cs.name} className="flex flex-col overflow-hidden rounded-[28px] border border-[#DCE6F0] bg-white">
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

      {/* TekOne and the hackathon */}
      <section aria-labelledby="products-title" className="border-t border-[#DCE6F0] bg-[#F4F8FC] py-20 sm:py-24">
        <div className={container}>
          <h2 id="products-title" className={sectionTitle}>
            For students and early careers
          </h2>
          <div className="mt-10 grid gap-5 md:grid-cols-2">
            <article aria-labelledby="product-lms-title" className="flex flex-col rounded-[28px] border border-[#DCE6F0] bg-white p-7 sm:p-9">
              <p className={eyebrow}>Learning platform</p>
              <h3 id="product-lms-title" className="mt-3 font-display text-3xl font-extrabold tracking-[-0.03em] text-[#10233F]">
                {LMS_NAME}
              </h3>
              <p className="mt-3 flex-1 text-[15px] leading-relaxed text-slate-600 sm:text-base">
                Ten levels from first skill to first job, with real projects along the way.
              </p>
              <div className="mt-6">
                <button type="button" onClick={onOpenCareerLevels} className={secondaryButton}>
                  Explore {LMS_NAME}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </article>
            <article aria-labelledby="product-hackathon-title" className="flex flex-col rounded-[28px] border border-[#DCE6F0] bg-white p-7 sm:p-9">
              <p className={eyebrow}>Events</p>
              <h3 id="product-hackathon-title" className="mt-3 font-display text-3xl font-extrabold tracking-[-0.03em] text-[#10233F]">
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
      {/* Final call to action: rendered by the shared footer band (ctaVariant="business") */}
    </main>
  );
};

export default HomePage;
