import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CircleCheck,
  FileText,
  Globe,
  Headset,
  History,
  KeyRound,
  Layers,
  MessageCircle,
  Power,
  ShieldCheck,
  Target,
  UserCheck,
  Workflow,
  Zap,
} from 'lucide-react';
import { CASE_STUDIES } from '../../data/caseStudies';
import { HACKATHON_NAME, LMS_NAME } from '../../config/brandNames';
import { prefersReducedMotion, siteNavigate } from '../../lib/siteNavigation';
import tekOneVisual from '../../assets/images/clubs-imgs/Collaborative Session.png';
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
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0084D4]';

const primaryButton = `group aiaas-btn inline-flex min-h-[46px] cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-[#0A0D12] px-6 font-manrope text-sm font-semibold text-white hover:bg-[#1E2530] ${focusRing}`;
const secondaryButton = `group aiaas-btn inline-flex min-h-[46px] cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-[#0A0D12]/14 bg-white px-6 font-manrope text-sm font-semibold text-[#0A0D12] hover:border-[#0A0D12]/28 hover:bg-[#FAF9F7] ${focusRing}`;
const sectionTitle =
  'font-serif text-[28px] font-medium leading-[1.12] tracking-[-0.025em] text-[#0A0D12] sm:text-[42px] lg:text-[48px]';
const container = 'mx-auto max-w-7xl px-4 sm:px-8 lg:px-10';

/** Arrow-key navigation shared by tab lists. */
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

/** One-shot scroll reveal wrapper (stays visible if JS/IO unavailable). */
function Reveal({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(() => prefersReducedMotion());

  useEffect(() => {
    if (visible) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          io.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  return (
    <div ref={ref} className={`aiaas-reveal ${visible ? 'is-visible' : ''} ${className}`}>
      {children}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Hero: Overtone-style Midnight-Framed Interactive Workspace                  */
/* -------------------------------------------------------------------------- */

type FeedItem =
  | { kind: 'in'; channel: string; text: string }
  | { kind: 'step'; text: string }
  | { kind: 'out'; text: string }
  | { kind: 'status'; text: string; tone: 'approve' | 'done' };

const CONSOLE_AGENTS: Array<{
  id: string;
  name: string;
  shortLabel: string;
  headline: string;
  channel: string;
  dot: string;
  Icon: typeof Headset;
  feed: FeedItem[];
  stages: Array<{ label: string; detail: string; chipBg: string; chipColor: string; Icon: typeof Zap }>;
}> = [
  {
    id: 'support',
    name: 'Support',
    shortLabel: 'WhatsApp · Email',
    headline: 'automation',
    channel: 'WhatsApp · Email · Chat',
    dot: 'bg-[#E86A42]',
    Icon: Headset,
    feed: [
      { kind: 'in', channel: 'WhatsApp', text: 'Can I change the delivery address on my order?' },
      { kind: 'step', text: 'Finds the order and checks your delivery rules' },
      { kind: 'out', text: 'Yes. It has not shipped yet. I updated the address and sent a confirmation.' },
      { kind: 'status', text: 'Resolved · logged in your helpdesk', tone: 'done' },
    ],
    stages: [
      { label: 'Receive', detail: 'WhatsApp & chat', chipBg: 'bg-[#FDF0EB]', chipColor: 'text-[#C8512C]', Icon: MessageCircle },
      { label: 'Verify', detail: 'Order & rules', chipBg: 'bg-[#EFEFFB]', chipColor: 'text-[#4F56D1]', Icon: ShieldCheck },
      { label: 'Reply', detail: 'Instant answer', chipBg: 'bg-[#EBF5FC]', chipColor: 'text-[#006CB0]', Icon: Zap },
      { label: 'Handoff', detail: 'Complex cases', chipBg: 'bg-[#F4F2EE]', chipColor: 'text-[#0A0D12]', Icon: UserCheck },
    ],
  },
  {
    id: 'sales',
    name: 'Sales',
    shortLabel: 'Web form · CRM',
    headline: 'qualification',
    channel: 'Website form · CRM',
    dot: 'bg-[#0084D4]',
    Icon: Target,
    feed: [
      { kind: 'in', channel: 'Website form', text: 'New enquiry: pricing for a team plan' },
      { kind: 'step', text: 'Checks the enquiry against your ideal customer' },
      { kind: 'step', text: 'Adds the lead and notes to your CRM' },
      { kind: 'out', text: 'Thanks for reaching out. Here are two times to speak with our team this week.' },
      { kind: 'status', text: 'Call booked · owner notified', tone: 'done' },
    ],
    stages: [
      { label: 'Capture', detail: 'Every new lead', chipBg: 'bg-[#EBF5FC]', chipColor: 'text-[#006CB0]', Icon: Target },
      { label: 'Qualify', detail: 'Fit criteria', chipBg: 'bg-[#EFEFFB]', chipColor: 'text-[#4F56D1]', Icon: Check },
      { label: 'Sync', detail: 'CRM notes added', chipBg: 'bg-[#E9F7F1]', chipColor: 'text-[#0B7C57]', Icon: Layers },
      { label: 'Book', detail: 'Calendar slots', chipBg: 'bg-[#FDF0EB]', chipColor: 'text-[#C8512C]', Icon: UserCheck },
    ],
  },
  {
    id: 'documents',
    name: 'Documents',
    shortLabel: 'Email · ERP',
    headline: 'verification',
    channel: 'Email inbox · ERP',
    dot: 'bg-[#0D9468]',
    Icon: FileText,
    feed: [
      { kind: 'in', channel: 'Email', text: 'Invoice attached (PDF, 3 pages)' },
      { kind: 'step', text: 'Reads the supplier, line items and due date' },
      { kind: 'step', text: 'Matches it to the purchase order' },
      { kind: 'status', text: 'Ready for finance approval', tone: 'approve' },
    ],
    stages: [
      { label: 'Extract', detail: 'PDFs & scans', chipBg: 'bg-[#FDF4E7]', chipColor: 'text-[#B26E10]', Icon: FileText },
      { label: 'Match', detail: 'PO & line items', chipBg: 'bg-[#EBF5FC]', chipColor: 'text-[#006CB0]', Icon: Check },
      { label: 'Flag', detail: 'Mismatches', chipBg: 'bg-[#FDF0EB]', chipColor: 'text-[#C8512C]', Icon: ShieldCheck },
      { label: 'Approve', detail: 'Human sign-off', chipBg: 'bg-[#E9F7F1]', chipColor: 'text-[#0B7C57]', Icon: UserCheck },
    ],
  },
  {
    id: 'operations',
    name: 'Operations',
    shortLabel: 'Sheets · Email',
    headline: 'coordination',
    channel: 'Spreadsheets · Email',
    dot: 'bg-[#5B64E6]',
    Icon: Workflow,
    feed: [
      { kind: 'in', channel: 'Every morning', text: 'Sales, stock and orders in three different sheets' },
      { kind: 'step', text: 'Combines and cleans the data' },
      { kind: 'step', text: 'Flags anything unusual' },
      { kind: 'out', text: 'Daily summary posted to your team with two items to check.' },
      { kind: 'status', text: 'Sent to your team', tone: 'done' },
    ],
    stages: [
      { label: 'Collect', detail: '3 source sheets', chipBg: 'bg-[#EBF5FC]', chipColor: 'text-[#006CB0]', Icon: Layers },
      { label: 'Clean', detail: 'Dedupe & format', chipBg: 'bg-[#EFEFFB]', chipColor: 'text-[#4F56D1]', Icon: Check },
      { label: 'Check', detail: 'Flag anomalies', chipBg: 'bg-[#FDF4E7]', chipColor: 'text-[#B26E10]', Icon: ShieldCheck },
      { label: 'Post', detail: 'Team digest', chipBg: 'bg-[#E9F7F1]', chipColor: 'text-[#0B7C57]', Icon: CircleCheck },
    ],
  },
];

const ITEM_MS = 1100;
const HOLD_MS = 3200;

function AgentStage() {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [reduced] = useState(() => prefersReducedMotion());
  const [agentIndex, setAgentIndex] = useState(0);
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? 99 : 2));
  const [autoplay, setAutoplay] = useState(() => !prefersReducedMotion());
  const [inView, setInView] = useState(true);
  const { refs, onKeyDown } = useTabKeys(CONSOLE_AGENTS.length, (i) => choose(i), true);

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
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.12 });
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
    <div ref={panelRef} className="aiaas-stage-frame mx-auto max-w-[1120px] rounded-[20px] sm:rounded-[24px] p-1.5 sm:p-3.5">
      <div
        data-ui
        className="aiaas-stage-window relative overflow-hidden rounded-[14px] sm:rounded-[18px] border border-[#0A0D12]/8 bg-white"
      >
        <div aria-hidden="true" className="aiaas-crest-edge h-[2px] w-full" />

        {/* Window Chrome */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#0A0D12]/8 bg-[#FAF9F7] px-4 py-3 sm:px-6 sm:py-3.5">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <span aria-hidden="true" className="flex gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#CBD5E1]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#CBD5E1]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#CBD5E1]" />
            </span>
            <p className="font-manrope text-[12px] sm:text-[13px] font-semibold text-[#0A0D12]">Teklozy agent workspace</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E9F7F1] px-2.5 py-0.5 sm:px-3 sm:py-1 font-manrope text-[11px] sm:text-[12px] font-medium text-[#0B7C57]">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#0D9468]" />
            Running
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)]">
          {/* Left Queue Switcher */}
          <div
            role="tablist"
            aria-label="Live agent preview"
            aria-orientation="vertical"
            className="aiaas-no-scrollbar flex snap-x snap-mandatory gap-1.5 overflow-x-auto border-b border-[#0A0D12]/8 bg-[#FAF9F7]/70 p-2.5 sm:p-3 lg:flex-col lg:border-b-0 lg:border-r lg:p-4"
          >
            {CONSOLE_AGENTS.map((a, i) => {
              const selected = i === agentIndex;
              return (
                <button
                  key={a.id}
                  ref={(el) => {
                    refs.current[i] = el;
                  }}
                  id={`stage-tab-${a.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls="stage-panel"
                  tabIndex={selected ? 0 : -1}
                  onClick={() => choose(i)}
                  onKeyDown={(e) => onKeyDown(e, i)}
                  className={`aiaas-btn flex shrink-0 cursor-pointer items-center justify-between gap-2.5 rounded-[10px] px-3.5 py-2.5 text-left lg:w-full ${focusRing} ${
                    selected
                      ? 'bg-[#0A0D12] text-white'
                      : 'text-[#475569] hover:bg-white hover:text-[#0A0D12]'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <span aria-hidden="true" className={`h-2 w-2 rounded-full ${a.dot}`} />
                    <span>
                      <span className="block font-manrope text-[13px] font-semibold leading-tight">{a.name}</span>
                      <span className={`hidden lg:block mt-0.5 font-manrope text-[11px] ${selected ? 'text-slate-300' : 'text-[#64748B]'}`}>
                        {a.shortLabel}
                      </span>
                    </span>
                  </span>
                  <ArrowUpRight
                    className={`hidden h-3.5 w-3.5 shrink-0 lg:block ${selected ? 'text-[#16C4F0]' : 'text-[#94A3B8]'}`}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>
              );
            })}

            <div className="mt-auto hidden pt-6 lg:block">
              <div className="rounded-xl border border-[#0A0D12]/8 bg-white p-3.5">
                <p className="font-manrope text-[12px] font-semibold text-[#0A0D12]">Workflow guardrails</p>
                <div className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-[#EEF2F6]">
                  <span className="h-full w-[52%] bg-[#0084D4]" />
                  <span className="h-full w-[28%] bg-[#E86A42]" />
                  <span className="h-full w-[20%] bg-[#0D9468]" />
                </div>
                <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 font-manrope text-[11px] text-[#64748B]">
                  <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-[#0084D4]" /> Auto</span>
                  <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-[#E86A42]" /> Review</span>
                  <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-[#0D9468]" /> Logged</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right Live Execution Surface */}
          <div
            id="stage-panel"
            role="tabpanel"
            aria-labelledby={`stage-tab-${agent.id}`}
            className="flex flex-col bg-white"
          >
            <div className="grid grid-cols-2 gap-2 border-b border-[#0A0D12]/8 bg-[#F3F5F8]/60 p-3 sm:grid-cols-4 sm:gap-3 sm:p-5">
              {agent.stages.map((st) => (
                <div key={st.label} className="rounded-xl border border-[#0A0D12]/6 bg-white p-2.5 sm:p-3.5">
                  <span className={`inline-flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-lg ${st.chipBg} ${st.chipColor}`}>
                    <st.Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" strokeWidth={1.75} aria-hidden="true" />
                  </span>
                  <p className="mt-2 sm:mt-2.5 font-display text-[13px] sm:text-[14px] font-semibold text-[#0A0D12]">{st.label}</p>
                  <p className="font-manrope text-[11px] sm:text-[12px] text-[#64748B]">{st.detail}</p>
                </div>
              ))}
            </div>

            <div className="flex h-[320px] sm:h-[348px] flex-col overflow-hidden p-4 sm:p-6">
              <div className="mb-3.5 flex shrink-0 flex-wrap items-center justify-between gap-2">
                <span className="font-display text-[16px] font-semibold text-[#0A0D12]">
                  {agent.name} {agent.headline}
                </span>
                <span className="font-manrope text-[12px] text-[#64748B]">{agent.channel}</span>
              </div>

              <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto pr-1">
                {visible.map((item, i) => (
                  <ConsoleItem key={`${agent.id}-${i}`} item={item} />
                ))}
                {!complete && !reduced && (
                  <span aria-hidden="true" className="aiaas-typing ml-1 mt-1 flex gap-1.5">
                    <span />
                    <span />
                    <span />
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ConsoleItem({ item }: { item: FeedItem }) {
  if (item.kind === 'in') {
    return (
      <div className="aiaas-feed-item max-w-[86%]">
        <p className="mb-1 font-manrope text-[11px] font-medium text-[#64748B]">{item.channel}</p>
        <p className="rounded-xl rounded-tl-[4px] border border-[#0A0D12]/8 bg-[#FAF9F7] px-4 py-2.5 text-[14px] leading-[1.45] text-[#0A0D12]">
          {item.text}
        </p>
      </div>
    );
  }
  if (item.kind === 'step') {
    return (
      <p className="aiaas-feed-item flex items-center gap-2.5 pl-1 font-manrope text-[13px] text-[#475569]">
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#EBF5FC] text-[#0084D4]">
          <Check className="h-3.5 w-3.5" strokeWidth={2} />
        </span>
        {item.text}
      </p>
    );
  }
  if (item.kind === 'out') {
    return (
      <div className="aiaas-feed-item ml-auto max-w-[86%]">
        <p className="mb-1 text-right font-manrope text-[11px] font-medium text-[#006CB0]">Agent reply</p>
        <p className="rounded-xl rounded-tr-[4px] bg-[#0084D4] px-4 py-2.5 text-[14px] leading-[1.45] text-white">
          {item.text}
        </p>
      </div>
    );
  }
  return (
    <div className="aiaas-feed-item mt-auto pt-2">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#0A0D12]/8 bg-[#FAF9F7] px-4 py-3">
        <span className="inline-flex items-center gap-2 font-manrope text-[13px] font-semibold text-[#0A0D12]">
          <CircleCheck
            className={`h-4 w-4 shrink-0 ${item.tone === 'done' ? 'text-[#0D9468]' : 'text-[#0084D4]'}`}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          {item.text}
        </span>
        {item.tone === 'approve' && (
          <span className="rounded-lg bg-[#0A0D12] px-3 py-1 font-manrope text-[12px] font-semibold text-white">
            Approve
          </span>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Sticky-Stacking Agent Cards (webanimationv2.mp4 signature choreography)     */
/* -------------------------------------------------------------------------- */

function SupportPreview() {
  return (
    <div className="space-y-3 text-[13px]">
      <div className="flex items-center justify-between border-b border-[#0A0D12]/8 pb-2.5">
        <span className="font-display font-semibold text-[#0A0D12]">Support queue</span>
        <span className="rounded-full bg-[#E9F7F1] px-2.5 py-0.5 text-[11px] font-medium text-[#0B7C57]">24/7 active</span>
      </div>
      <div className="rounded-lg bg-[#FAF9F7] px-3.5 py-2.5 text-[#475569]">Can I change the delivery address?</div>
      <div className="ml-6 rounded-lg bg-[#E86A42] px-3.5 py-2.5 text-white">Updated before dispatch. Confirmation sent.</div>
      <p className="font-manrope text-[12px] text-[#64748B]">Refunds and escalations always go to your team.</p>
    </div>
  );
}

function SalesPreview() {
  return (
    <div className="space-y-3 text-[13px]">
      <div className="flex items-center justify-between border-b border-[#0A0D12]/8 pb-2.5">
        <span className="font-display font-semibold text-[#0A0D12]">Lead qualification</span>
        <span className="rounded-full bg-[#EBF5FC] px-2.5 py-0.5 text-[11px] font-medium text-[#006CB0]">CRM synced</span>
      </div>
      <div className="grid grid-cols-4 gap-2 text-center text-[11px] font-semibold">
        <div className="rounded-lg bg-[#EBF5FC] py-2.5 text-[#006CB0]">New</div>
        <div className="rounded-lg bg-[#FAF9F7] py-2.5 text-[#475569]">Check</div>
        <div className="rounded-lg bg-[#E9F7F1] py-2.5 text-[#0B7C57]">Qualified</div>
        <div className="rounded-lg bg-[#0A0D12] py-2.5 text-white">Booked</div>
      </div>
      <p className="font-manrope text-[12px] text-[#64748B]">Calendar slots sent with full context in CRM.</p>
    </div>
  );
}

function DocumentsPreview() {
  return (
    <div className="space-y-2 text-[13px]">
      <div className="flex items-center justify-between border-b border-[#0A0D12]/8 pb-2.5">
        <span className="font-display font-semibold text-[#0A0D12]">Invoice check</span>
        <span className="text-[11px] text-[#64748B]">PDF · Scan</span>
      </div>
      {[
        { k: 'Supplier & line items', v: 'Extracted', cls: 'bg-[#E9F7F1] text-[#0B7C57]' },
        { k: 'Purchase order match', v: 'Verified', cls: 'bg-[#EBF5FC] text-[#006CB0]' },
        { k: 'Post to accounting', v: 'Needs approval', cls: 'bg-[#FDF4E7] text-[#B26E10]' },
      ].map((r) => (
        <div key={r.k} className="flex items-center justify-between rounded-lg bg-[#FAF9F7] px-3 py-2">
          <span className="text-[#0A0D12]">{r.k}</span>
          <span className={`rounded px-2 py-0.5 text-[11px] font-medium ${r.cls}`}>{r.v}</span>
        </div>
      ))}
    </div>
  );
}

function KnowledgePreview() {
  return (
    <div className="space-y-3 text-[13px]">
      <div className="rounded-lg bg-[#FAF9F7] px-3.5 py-2.5 text-[#0A0D12]">What is our remote reimbursement policy?</div>
      <div className="rounded-lg border border-[#5B64E6]/25 bg-[#EFEFFB] p-3.5 text-[#1E1B4B]">
        <p className="font-semibold">Answer from Team Handbook</p>
        <p className="mt-1 text-[12px] text-[#4F56D1]">Direct source link attached · Role permissions respected</p>
      </div>
    </div>
  );
}

function OperationsPreview() {
  return (
    <div className="space-y-3 text-[13px]">
      <div className="flex items-center justify-between border-b border-[#0A0D12]/8 pb-2.5">
        <span className="font-display font-semibold text-[#0A0D12]">Daily tool sync</span>
        <span className="text-[11px] text-[#64748B]">Every morning</span>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center text-[12px] font-semibold">
        <div className="rounded-lg bg-[#FAF9F7] py-3 text-[#475569]">Sheets</div>
        <div className="rounded-lg bg-[#0084D4] py-3 text-white">Teklozy</div>
        <div className="rounded-lg bg-[#FAF9F7] py-3 text-[#475569]">CRM / ERP</div>
      </div>
      <p className="font-manrope text-[12px] text-[#64748B]">Exceptions route directly to the right owner.</p>
    </div>
  );
}

function ReportingPreview() {
  return (
    <div className="space-y-2.5 text-[13px]">
      <div className="flex items-center justify-between border-b border-[#0A0D12]/8 pb-2">
        <span className="font-display font-semibold text-[#0A0D12]">Weekly manager digest</span>
        <span className="text-[11px] text-[#64748B]">Email · WhatsApp</span>
      </div>
      <div className="flex h-14 items-end gap-2 pt-1">
        {[38, 56, 48, 72, 60, 84, 70, 96].map((h, i) => (
          <span
            key={i}
            style={{ height: `${h}%` }}
            className={`flex-1 rounded-t-[4px] ${i === 7 ? 'bg-[#0084D4]' : i === 5 ? 'bg-[#D98A1C]' : 'bg-[#E2E8F0]'}`}
          />
        ))}
      </div>
      <p className="font-manrope text-[12px] text-[#64748B]">Clear summary with anomalies highlighted.</p>
    </div>
  );
}

const STACKED_AGENTS = [
  {
    id: 'support',
    name: 'Customer support agent',
    channels: 'Website chat · WhatsApp · Email',
    bg: 'bg-[#FDF0EB]',
    dot: 'bg-[#E86A42]',
    summary: 'Answers customers around the clock using your rules, and hands complex cases to your team.',
    handles: ['Order, booking and account questions', 'Returns and policy guidance', 'Context collected before human handoff'],
    Preview: SupportPreview,
  },
  {
    id: 'sales',
    name: 'Sales and lead agent',
    channels: 'Web forms · WhatsApp · CRM',
    bg: 'bg-[#EBF5FC]',
    dot: 'bg-[#0084D4]',
    summary: 'Replies to every new enquiry quickly, qualifies it and keeps your CRM clean and current.',
    handles: ['First reply to every incoming lead', 'Qualifying questions and call booking', 'Timely follow-up reminders'],
    Preview: SalesPreview,
  },
  {
    id: 'documents',
    name: 'Document agent',
    channels: 'Email inbox · Shared drive · ERP',
    bg: 'bg-[#E9F7F1]',
    dot: 'bg-[#0D9468]',
    summary: 'Reads invoices, forms and contracts, extracts key fields and checks them against your records.',
    handles: ['PDFs, scans and photographed forms', 'Matching totals to purchase orders', 'Human approval before saving'],
    Preview: DocumentsPreview,
  },
  {
    id: 'knowledge',
    name: 'Knowledge assistant',
    channels: 'Team chat · Web app',
    bg: 'bg-[#EFEFFB]',
    dot: 'bg-[#5B64E6]',
    summary: 'Gives staff reliable answers from your own documents and policies, always with the source linked.',
    handles: ['Source links with every answer', 'Faster onboarding for new staff', 'Drafts for replies and internal docs'],
    Preview: KnowledgePreview,
  },
  {
    id: 'operations',
    name: 'Operations agent',
    channels: 'Spreadsheets · CRM · ERP · Email',
    bg: 'bg-[#F4F2EE]',
    dot: 'bg-[#0A0D12]',
    summary: 'Takes over repetitive back-office steps that copy, clean and sync data across your tools.',
    handles: ['Syncing records between systems', 'Routine alerts and scheduling', 'Daily consistency checks'],
    Preview: OperationsPreview,
  },
  {
    id: 'reporting',
    name: 'Reporting agent',
    channels: 'Databases · Email · WhatsApp',
    bg: 'bg-[#FDF4E7]',
    dot: 'bg-[#D98A1C]',
    summary: 'Pulls numbers from your tools and delivers a concise written summary every day or week.',
    handles: ['Combining multiple data sources', 'Spotting unusual swings early', 'Plain-language notes for managers'],
    Preview: ReportingPreview,
  },
];

/* -------------------------------------------------------------------------- */
/* Overtone-Inspired Isometric 3-Plate Architecture Visual                     */
/* -------------------------------------------------------------------------- */

function IsometricStack() {
  return (
    <div className="aiaas-iso-scene relative mx-auto flex w-full max-w-[540px] flex-col items-center justify-center rounded-[24px] border border-[#0A0D12]/8 bg-[#FAF9F7] px-6 py-12 sm:py-16">
      <div className="aiaas-iso-stack" aria-label="Three-layer managed AI architecture">
        {/* Bottom Plate: Your tools & data */}
        <div className="aiaas-iso-plate aiaas-iso-plate-bot flex items-center justify-center p-5">
          <div className="grid grid-cols-2 gap-2 text-center font-manrope text-[11px] font-semibold text-[#CBD5E1]">
            <span className="rounded-md border border-white/15 bg-white/10 px-2.5 py-2">CRM</span>
            <span className="rounded-md border border-white/15 bg-white/10 px-2.5 py-2">ERP</span>
            <span className="rounded-md border border-white/15 bg-white/10 px-2.5 py-2">Sheets</span>
            <span className="rounded-md border border-white/15 bg-white/10 px-2.5 py-2">Helpdesk</span>
          </div>
        </div>

        {/* Middle Plate: Teklozy managed AI agents */}
        <div className="aiaas-iso-plate aiaas-iso-plate-mid flex items-center justify-center p-5">
          <div className="rounded-xl bg-white/90 px-4 py-3 text-center shadow-sm">
            <span className="block font-display text-[13px] font-semibold text-[#0A0D12]">Teklozy agents</span>
            <span className="mt-0.5 block font-manrope text-[10px] font-medium text-[#006CB0]">
              Hosted · Monitored · Updated
            </span>
          </div>
        </div>

        {/* Top Plate: Your customers & team */}
        <div className="aiaas-iso-plate aiaas-iso-plate-top flex items-center justify-center p-5">
          <div className="grid grid-cols-2 gap-2 text-center font-manrope text-[11px] font-semibold text-[#0A0D12]">
            <span className="rounded-md bg-[#FAF9F7] px-2.5 py-2">Website</span>
            <span className="rounded-md bg-[#FAF9F7] px-2.5 py-2">WhatsApp</span>
            <span className="rounded-md bg-[#FAF9F7] px-2.5 py-2">Email</span>
            <span className="rounded-md bg-[#FAF9F7] px-2.5 py-2">Phone</span>
          </div>
        </div>
      </div>

      {/* Clean horizontal legend row below the 3D scene */}
      <div className="mt-10 grid w-full grid-cols-3 gap-3 border-t border-[#0A0D12]/8 pt-5 text-center font-manrope text-[12px]">
        <div>
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#0A0D12]">
            <span className="h-2 w-2 rounded-full border border-[#0A0D12]/25 bg-white" />
            Channels
          </span>
          <p className="mt-0.5 text-[11px] text-[#64748B]">Web, WhatsApp, email</p>
        </div>
        <div>
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#006CB0]">
            <span className="h-2 w-2 rounded-full bg-[#0084D4]" />
            Managed AI
          </span>
          <p className="mt-0.5 text-[11px] text-[#64748B]">Built & run by Teklozy</p>
        </div>
        <div>
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#0A0D12]">
            <span className="h-2 w-2 rounded-full bg-[#0C1420]" />
            Your systems
          </span>
          <p className="mt-0.5 text-[11px] text-[#64748B]">CRM, ERP, databases</p>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Data & Process Line                                                         */
/* -------------------------------------------------------------------------- */

const INDUSTRIES = [
  {
    id: 'education',
    label: 'Education',
    today: 'Admissions teams answer the same questions all day.',
    agent: 'An admissions agent answers routine enquiries and routes serious applicants to staff.',
    tag: 'Admissions workflow',
    incoming: 'When does semester registration close for B.Tech?',
    outcome: 'Deadline shared with fee link · Counsellor notified for scholarship question',
    accent: 'bg-[#EFEFFB] text-[#4F56D1]',
  },
  {
    id: 'healthcare',
    label: 'Healthcare',
    today: 'Front desks lose hours to appointment calls.',
    agent: 'A booking assistant handles requests and reminders while staff stay in control.',
    tag: 'Booking assistant',
    incoming: 'Can I reschedule my Thursday follow-up to Monday morning?',
    outcome: 'Slot moved · Automated SMS reminder queued · Front desk synced',
    accent: 'bg-[#E9F7F1] text-[#0B7C57]',
  },
  {
    id: 'retail',
    label: 'Retail',
    today: 'Customer messages arrive across too many channels.',
    agent: 'One agent sorts every message, drafts replies and flags the urgent ones.',
    tag: 'Order triage',
    incoming: 'Where is order #4082? I need to update my delivery address.',
    outcome: 'Order located · Address updated before dispatch · Confirmation sent',
    accent: 'bg-[#FDF0EB] text-[#C8512C]',
  },
  {
    id: 'finance',
    label: 'Finance',
    today: 'Teams retype data from PDFs and invoices by hand.',
    agent: 'Documents are read, matched against orders and sent for human approval.',
    tag: 'Invoice matching',
    incoming: 'Supplier invoice attached (PDF, 3 pages)',
    outcome: 'Line items matched to PO · Paused for finance manager sign-off',
    accent: 'bg-[#FDF4E7] text-[#B26E10]',
  },
  {
    id: 'agriculture',
    label: 'Agriculture',
    today: 'Farmers wait too long for straightforward guidance.',
    agent: 'A local-language assistant answers common questions and escalates complex cases to experts.',
    tag: 'Local advisory',
    incoming: 'Question about irrigation timing in regional language',
    outcome: 'Clear local-language answer sent · Complex crop issue referred to agronomist',
    accent: 'bg-[#EBF5FC] text-[#006CB0]',
  },
];

const PROCESS_STEPS = [
  { title: 'Discover', text: 'We map your process and identify where an agent saves real hours.' },
  { title: 'Design', text: 'You review every rule, handoff and screen before we build.' },
  { title: 'Build', text: 'Short cycles with working software to review in each one.' },
  { title: 'Launch', text: 'We connect it to your tools and train your team.' },
  { title: 'Run and improve', text: 'We monitor outputs, fix issues and refine answers every month.' },
];

const MONTHLY = [
  'Watch every agent for errors and odd answers',
  'Fix issues and update workflows when your process changes',
  'Improve answers using real customer conversations',
  'Send a short, plain-language monthly report',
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
    <ol ref={listRef} className="relative mt-12 grid gap-9 lg:mt-14 lg:grid-cols-5 lg:gap-7">
      <span aria-hidden="true" className="absolute left-0 right-0 top-[7px] hidden h-[2px] bg-[#E2E8F0] lg:block" />
      <span
        aria-hidden="true"
        className="aiaas-process__fill absolute left-0 right-0 top-[7px] hidden h-[2px] origin-left bg-[#0084D4] lg:block"
        style={{ transform: `scaleX(${progress})` }}
      />
      <span aria-hidden="true" className="absolute bottom-0 left-[7px] top-0 w-[2px] bg-[#E2E8F0] lg:hidden" />
      <span
        aria-hidden="true"
        className="aiaas-process__fill absolute bottom-0 left-[7px] top-0 w-[2px] origin-top bg-[#0084D4] lg:hidden"
        style={{ transform: `scaleY(${progress})` }}
      />
      {PROCESS_STEPS.map((step, i) => {
        const reached = progress >= i / last - 0.02;
        return (
          <li key={step.title} className="relative flex gap-5 lg:flex-col lg:gap-0">
            <span
              aria-hidden="true"
              className={`relative z-10 mt-1 h-4 w-4 shrink-0 rounded-sm transition-colors duration-200 lg:mt-0 ${
                reached ? 'bg-[#0084D4]' : 'bg-[#CBD5E1]'
              }`}
            />
            <div className="lg:mt-5">
              <h3 className="font-display text-[19px] font-semibold text-[#0A0D12]">{step.title}</h3>
              <p className="mt-2 text-[14px] leading-[1.6] text-[#475569]">{step.text}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export const HomePage: React.FC<HomePageProps> = ({ onOpenContact, onOpenCareerLevels, onOpenEvents }) => {
  const [industryIndex, setIndustryIndex] = useState(0);
  const { refs: indRefs, onKeyDown: onIndKeyDown } = useTabKeys(INDUSTRIES.length, setIndustryIndex);
  const currentIndustry = INDUSTRIES[industryIndex];
  const caseStudies = CASE_STUDIES.slice(0, 3);

  return (
    <main id="main-content" className="aiaas-home font-editorial text-[#0A0D12]">
      {/* Hero: Stratify-inspired Crisp White + Inline Tilted Crest Badge + Quiet Workflow Flanks */}
      <section aria-labelledby="home-hero-title" className="aiaas-hero overflow-hidden">
        <div className={`${container} relative pb-12 pt-20 sm:pb-20 sm:pt-28 lg:pb-24 lg:pt-32`}>
          <div className="relative mx-auto max-w-4xl text-center">
            {/* Left subtle workflow node flank (desktop only) */}
            <div
              aria-hidden="true"
              className="aiaas-flank-fade pointer-events-none hidden lg:flex items-center gap-3 absolute -left-24 xl:-left-32 top-44"
            >
              <div className="flex items-center gap-2 rounded-xl border border-[#0A0D12]/8 bg-white px-3 py-2.5 shadow-sm">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0D9468] text-white">
                  <Zap className="h-3.5 w-3.5" strokeWidth={2} />
                </span>
                <span className="h-1.5 w-10 rounded-full bg-[#E2E8F0]" />
              </div>
              <svg width="36" height="72" viewBox="0 0 36 72" fill="none" className="text-[#CBD5E1]">
                <path d="M0 36 C18 36, 18 14, 36 14" stroke="currentColor" strokeWidth="1.5" />
                <path d="M0 36 C18 36, 18 58, 36 58" stroke="currentColor" strokeWidth="1.5" />
              </svg>
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-2 rounded-xl border border-[#0A0D12]/6 bg-white/95 px-3 py-2 shadow-sm">
                  <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#EFEFFB] text-[#5B64E6]">
                    <MessageCircle className="h-3 w-3" strokeWidth={2} />
                  </span>
                  <span className="h-1.5 w-9 rounded-full bg-[#E2E8F0]" />
                </div>
                <div className="flex items-center gap-2 rounded-xl border border-[#0A0D12]/6 bg-white/95 px-3 py-2 shadow-sm">
                  <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#EBF5FC] text-[#0084D4]">
                    <ShieldCheck className="h-3 w-3" strokeWidth={2} />
                  </span>
                  <span className="h-1.5 w-9 rounded-full bg-[#E2E8F0]" />
                </div>
              </div>
            </div>

            {/* Right subtle rule-logic flank (desktop only) */}
            <div
              aria-hidden="true"
              className="aiaas-flank-fade-right pointer-events-none hidden lg:flex flex-col items-end gap-2.5 absolute -right-24 xl:-right-32 top-44"
            >
              <div className="rounded-xl border border-[#0A0D12]/8 bg-white px-3.5 py-2.5 text-left shadow-sm">
                <div className="flex items-center gap-2 font-manrope text-[11px] text-[#64748B]">
                  <span>Matched</span>
                  <span className="rounded-md bg-[#F1F5F9] px-2 py-0.5 font-semibold text-[#0A0D12]">Invoice PO</span>
                </div>
                <div className="mt-1.5 flex items-center gap-2 font-manrope text-[11px] text-[#64748B]">
                  <span>Status</span>
                  <span className="rounded-md bg-[#E9F7F1] px-2 py-0.5 font-semibold text-[#0B7C57]">Ready</span>
                </div>
              </div>
              <span className="mr-4 rounded-md border border-[#0A0D12]/8 bg-white/90 px-2 py-0.5 font-manrope text-[10px] font-semibold tracking-wide text-[#64748B] shadow-sm">
                HUMAN REVIEW
              </span>
            </div>

            <p className="aiaas-enter aiaas-enter-1 font-manrope text-[12px] font-semibold uppercase tracking-[0.14em] text-[#0074D9]">
              Managed AI Operations
            </p>
            <h1
              id="home-hero-title"
              className="aiaas-enter aiaas-enter-1 mt-3 sm:mt-4 font-display text-[32px] min-[400px]:text-[36px] font-semibold leading-[1.1] tracking-[-0.03em] text-[#0A0D12] sm:text-[56px] lg:text-[64px]"
            >
              <span className="block">AI Agents Built</span>
              <span className="mt-1 inline-flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5 sm:gap-x-4">
                <span>For Real</span>
                <span
                  aria-hidden="true"
                  className="aiaas-hero-badge inline-flex h-[34px] w-[34px] min-[400px]:h-[38px] min-[400px]:w-[38px] sm:h-[58px] sm:w-[58px] lg:h-[64px] lg:w-[64px] items-center justify-center rounded-[10px] sm:rounded-[18px] align-middle"
                >
                  <svg viewBox="0 0 120 96" className="h-5 w-5 sm:h-8 sm:w-8 lg:h-9 lg:w-9" fill="none">
                    <polygon points="8,10 112,10 96,26 70,26 60,36 50,26 24,26" fill="#FFFFFF" />
                    <polygon points="30,36 54,36 60,42 66,36 90,36 78,48 69,48 69,76 60,86 51,76 51,48 42,48" fill="#BFE8FF" />
                  </svg>
                </span>
                <span>Work</span>
              </span>
            </h1>
            <p className="aiaas-enter aiaas-enter-2 mx-auto mt-4 sm:mt-5 max-w-[34rem] text-[15px] leading-[1.6] text-[#475569] sm:text-[18px]">
              Teklozy designs, connects and runs AI agents for your support, sales, documents and operations as one managed service.
            </p>
            <div className="aiaas-enter aiaas-enter-3 mt-6 sm:mt-7 flex flex-col items-stretch justify-center gap-2.5 sm:flex-row sm:items-center sm:gap-3">
              <button
                type="button"
                onClick={() => onOpenContact(CONTACT_TOPICS.ai)}
                className={`group aiaas-btn inline-flex min-h-[48px] w-full sm:w-auto cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-[#0074D9] px-6 font-manrope text-sm font-semibold text-white shadow-[0_8px_20px_-8px_rgba(0,116,217,0.55)] hover:bg-[#005FB5] ${focusRing}`}
              >
                Book a discovery call
                <ArrowRight className="aiaas-arrow-shift h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => siteNavigate({ view: 'home', section: 'services' })}
                className={`group aiaas-btn inline-flex min-h-[48px] w-full sm:w-auto cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-[#0A0D12]/12 bg-white px-6 font-manrope text-sm font-semibold text-[#0A0D12] hover:border-[#0074D9]/40 hover:bg-[#F5F9FF] ${focusRing}`}
              >
                See live agents
              </button>
            </div>
          </div>

          <div className="aiaas-enter aiaas-enter-4 mx-auto mt-7 sm:mt-10 flex max-w-4xl flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-[#0A0D12]/6 pt-5 font-manrope text-[12px] font-medium text-[#64748B] sm:gap-x-8 sm:gap-y-3 sm:pt-6 sm:text-[13px]">
            {['Support', 'Sales', 'Documents', 'Knowledge', 'Operations', 'Reporting'].map((cap) => (
              <span key={cap} className="inline-flex items-center gap-2">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#0084D4]" />
                {cap}
              </span>
            ))}
          </div>

          <div className="aiaas-enter aiaas-enter-4 mt-8 sm:mt-10">
            <AgentStage />
          </div>
        </div>
      </section>

      {/* Sticky-Stacking Agent Showcase (webanimationv2.mp4 signature scroll choreography) */}
      <section id="services" aria-labelledby="services-title" className="scroll-mt-20 bg-white py-14 sm:py-24 lg:py-28">
        <div className={container}>
          <Reveal className="mx-auto max-w-2xl text-center">
            <h2 id="services-title" className={sectionTitle}>
              Agents we build and run for you
            </h2>
            <p className="mt-3 sm:mt-4 text-[15px] leading-[1.58] text-[#475569] sm:text-[17px]">
              Scroll through each workflow. Every agent handles one clear job, connects to your tools and hands sensitive decisions to your team.
            </p>
          </Reveal>

          <div className="mt-8 space-y-5 pb-6 sm:mt-12 sm:space-y-6 sm:pb-8 lg:mt-16">
            {STACKED_AGENTS.map((agent, i) => (
              <article
                key={agent.id}
                style={{ '--stack-idx': i } as React.CSSProperties}
                className={`aiaas-stack-card overflow-hidden rounded-[20px] sm:rounded-[22px] border border-[#0A0D12]/8 ${agent.bg}`}
              >
                {/* Compact Stacked Deck Header Bar (single row on mobile & desktop) */}
                <div className="flex items-center justify-between gap-3 border-b border-[#0A0D12]/8 px-4 py-3 sm:px-8 sm:py-4">
                  <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                    <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${agent.dot}`} />
                    <h3 className="truncate font-display text-[15px] font-semibold tracking-[-0.015em] text-[#0A0D12] sm:text-[20px]">
                      {agent.name}
                    </h3>
                    <span className="hidden font-manrope text-[12px] font-medium text-[#64748B] md:inline">
                      {agent.channels}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenContact(CONTACT_TOPICS.ai)}
                    aria-label={`Talk through ${agent.name}`}
                    className={`group aiaas-btn inline-flex min-h-[34px] sm:min-h-[38px] shrink-0 cursor-pointer items-center justify-center gap-1.5 sm:gap-2 rounded-[8px] bg-[#0A0D12] px-3 sm:px-4 font-manrope text-[12px] sm:text-[13px] font-semibold text-white hover:bg-[#1E2530] ${focusRing}`}
                  >
                    <span className="hidden sm:inline">Talk through this workflow</span>
                    <span className="sm:hidden">Discuss</span>
                    <ArrowRight className="aiaas-arrow-shift h-3.5 w-3.5 text-[#16C4F0]" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>

                {/* Compact Mobile / Two-Column Desktop Body + Preview */}
                <div className="grid grid-cols-1 items-center gap-4 p-4 sm:gap-8 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12 lg:p-10">
                  <div>
                    <p className="font-serif text-[20px] font-medium leading-[1.24] tracking-[-0.02em] text-[#0A0D12] sm:text-[32px] sm:leading-[1.2]">
                      {agent.summary}
                    </p>
                    <ul className="mt-3.5 space-y-2 sm:mt-6 sm:space-y-2.5">
                      {agent.handles.map((h) => (
                        <li key={h} className="flex items-start gap-2 sm:gap-2.5 text-[13.5px] sm:text-[15px] leading-[1.45] sm:leading-[1.5] text-[#334155]">
                          <Check className="mt-0.5 sm:mt-1 h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0 text-[#0A0D12]" strokeWidth={2} aria-hidden="true" />
                          {h}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="lg:px-4">
                    <div className="aiaas-tilt-preview rounded-xl sm:rounded-2xl border border-[#0A0D12]/8 bg-white p-3.5 sm:p-6">
                      <agent.Preview />
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Managed Service: Overtone-Inspired Isometric 3-Plate Architecture */}
      <section aria-labelledby="aiaas-title" className="border-t border-[#0A0D12]/8 bg-white py-20 sm:py-24 lg:py-28">
        <Reveal className={`${container} grid grid-cols-[minmax(0,1fr)] items-center gap-12 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:gap-16`}>
          <div>
            <h2
              id="aiaas-title"
              className="font-serif text-[34px] font-medium leading-[1.08] tracking-[-0.025em] text-[#0A0D12] sm:text-[44px]"
            >
              One team to build, host and maintain every agent
            </h2>
            <ul className="mt-8 space-y-4">
              {[
                'We design each agent around your real process.',
                'We monitor performance and update workflows every month.',
                'Your team gets working output without managing servers or models.',
                'Start with one focused workflow and expand once it proves value.',
              ].map((t) => (
                <li key={t} className="flex items-start gap-3 text-[16px] leading-[1.6] text-[#475569]">
                  <span className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#EBF5FC] text-[#0084D4]">
                    <Check className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden="true" />
                  </span>
                  {t}
                </li>
              ))}
            </ul>
            <div className="mt-9">
              <button type="button" onClick={() => onOpenContact(CONTACT_TOPICS.ai)} className={primaryButton}>
                Start with one agent
                <ArrowRight className="aiaas-arrow-shift h-4 w-4 text-[#16C4F0]" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          </div>

          <IsometricStack />
        </Reveal>
      </section>

      {/* Industries: Interactive Split with Live Workflow Preview Card */}
      <section aria-labelledby="industries-title" className="bg-[#FAF9F7] py-20 sm:py-24 lg:py-28">
        <Reveal className={container}>
          <h2 id="industries-title" className={`${sectionTitle} text-center`}>
            Where an agent helps first
          </h2>
          <div className="mt-10">
            <div role="tablist" aria-label="Industries" className="aiaas-no-scrollbar flex flex-nowrap justify-start gap-1 overflow-x-auto border-b border-[#0A0D12]/10 sm:flex-wrap sm:justify-center sm:gap-2">
              {INDUSTRIES.map((ind, i) => {
                const isSelected = i === industryIndex;
                return (
                  <button
                    key={ind.id}
                    ref={(el) => {
                      indRefs.current[i] = el;
                    }}
                    id={`industry-tab-${ind.id}`}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    aria-controls="industry-panel"
                    tabIndex={isSelected ? 0 : -1}
                    onClick={() => setIndustryIndex(i)}
                    onKeyDown={(e) => onIndKeyDown(e, i)}
                    className={`min-h-[44px] cursor-pointer border-b-2 px-5 font-manrope text-sm font-semibold transition-colors duration-150 ${focusRing} ${
                      isSelected
                        ? 'border-[#0084D4] text-[#0A0D12]'
                        : 'border-transparent text-[#64748B] hover:text-[#0A0D12]'
                    }`}
                  >
                    {ind.label}
                  </button>
                );
              })}
            </div>

            <div
              key={currentIndustry.id}
              id="industry-panel"
              role="tabpanel"
              aria-labelledby={`industry-tab-${currentIndustry.id}`}
              tabIndex={0}
              className={`aiaas-tabpanel mt-8 grid overflow-hidden rounded-[22px] border border-[#0A0D12]/8 bg-white lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] ${focusRing}`}
            >
              <div className="flex flex-col justify-center gap-8 p-8 sm:p-10">
                <div>
                  <p className="font-manrope text-[12px] font-semibold text-[#64748B]">Today</p>
                  <p className="mt-2 font-serif text-2xl font-normal leading-[1.3] text-[#475569]">
                    {currentIndustry.today}
                  </p>
                </div>
                <div className="border-t border-[#0A0D12]/8 pt-7">
                  <p className="font-manrope text-[12px] font-semibold text-[#006CB0]">With a Teklozy agent</p>
                  <p className="mt-2 font-serif text-2xl font-medium leading-[1.3] text-[#0A0D12]">
                    {currentIndustry.agent}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-center border-t border-[#0A0D12]/8 bg-[#F3F5F8] p-8 sm:p-10 lg:border-l lg:border-t-0">
                <div className="w-full max-w-[380px] rounded-2xl border border-[#0A0D12]/8 bg-white p-5 shadow-[0_14px_34px_-22px_rgba(10,13,18,0.22)]">
                  <div className="flex items-center justify-between border-b border-[#0A0D12]/8 pb-3">
                    <span className="font-display text-[14px] font-semibold text-[#0A0D12]">{currentIndustry.label}</span>
                    <span className={`rounded-full px-2.5 py-0.5 font-manrope text-[11px] font-semibold ${currentIndustry.accent}`}>
                      {currentIndustry.tag}
                    </span>
                  </div>
                  <div className="mt-4 space-y-3 text-[13px]">
                    <div className="rounded-xl bg-[#FAF9F7] px-3.5 py-2.5 leading-[1.45] text-[#475569]">
                      {currentIndustry.incoming}
                    </div>
                    <div className="flex items-start gap-2 rounded-xl bg-[#EBF5FC] px-3.5 py-2.5 leading-[1.45] text-[#0A0D12]">
                      <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0084D4]" strokeWidth={2} aria-hidden="true" />
                      <span>{currentIndustry.outcome}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </Reveal>
      </section>

      {/* How We Work: Progress Line + Midnight Ongoing Care Band */}
      <section id="how-we-work" aria-labelledby="how-we-work-title" className="scroll-mt-20 bg-white py-20 sm:py-24 lg:py-28">
        <Reveal className={container}>
          <h2 id="how-we-work-title" className={sectionTitle}>
            From first call to a live agent
          </h2>
          <ProcessLine />

          <div className="mt-16 overflow-hidden rounded-[22px] bg-[#0C1420] text-white">
            <div aria-hidden="true" className="aiaas-crest-edge h-[2px] w-full" />
            <div className="grid gap-8 p-7 sm:p-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-center lg:p-12">
              <div>
                <h3 className="font-serif text-3xl font-medium tracking-[-0.02em] text-white">
                  Ongoing care every month
                </h3>
                <p className="mt-3 text-[15px] leading-[1.6] text-[#94A3B8]">
                  Every live agent includes monitoring, updates and a clear monthly report.
                </p>
              </div>
              <ul className="grid gap-3 sm:grid-cols-2">
                {MONTHLY.map((m) => (
                  <li
                    key={m}
                    className="aiaas-midnight-layer flex items-start gap-2.5 rounded-xl border border-white/10 px-4 py-4 text-[14px] leading-[1.45] text-[#E2E8F0]"
                  >
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#16C4F0]" strokeWidth={2} aria-hidden="true" />
                    {m}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Reveal>
      </section>

      {/* Trust: Asymmetric Bento Grid with Mini UI Visuals */}
      <section aria-labelledby="trust-title" className="bg-[#FAF9F7] py-20 sm:py-24">
        <Reveal className={container}>
          <h2 id="trust-title" className={`${sectionTitle} text-center`}>
            Clear rules and human oversight
          </h2>
          <div className="mt-12 grid gap-5 lg:grid-cols-12">
            {/* Wide Card 1: People approve what matters */}
            <article className="flex flex-col justify-between rounded-[20px] border border-[#0A0D12]/8 bg-white p-7 sm:p-8 lg:col-span-7">
              <div>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FDF0EB] text-[#E86A42]">
                  <UserCheck className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <h3 className="mt-5 font-serif text-2xl font-medium text-[#0A0D12]">People approve what matters</h3>
                <p className="mt-2 max-w-md text-[15px] leading-[1.6] text-[#475569]">
                  Payments, refunds and sensitive actions wait for a person to say yes.
                </p>
              </div>
              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#0A0D12]/8 bg-[#FAF9F7] px-4 py-3.5">
                <span className="font-manrope text-[13px] font-medium text-[#0A0D12]">Refund request · Paused for review</span>
                <span className="inline-flex gap-2">
                  <span className="rounded-lg border border-[#0A0D12]/12 bg-white px-3 py-1 font-manrope text-[12px] font-medium text-[#475569]">Decline</span>
                  <span className="rounded-lg bg-[#0A0D12] px-3 py-1 font-manrope text-[12px] font-medium text-white">Approve</span>
                </span>
              </div>
            </article>

            {/* Card 2: Only the access it needs */}
            <article className="flex flex-col justify-between rounded-[20px] border border-[#0A0D12]/8 bg-white p-7 sm:p-8 lg:col-span-5">
              <div>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EBF5FC] text-[#0084D4]">
                  <KeyRound className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <h3 className="mt-5 font-serif text-2xl font-medium text-[#0A0D12]">Only the access it needs</h3>
                <p className="mt-2 text-[15px] leading-[1.6] text-[#475569]">
                  Each agent connects only to the tools and data required for its job.
                </p>
              </div>
              <div className="mt-6 flex flex-wrap gap-2 font-manrope text-[12px] font-medium">
                <span className="rounded-lg bg-[#E9F7F1] px-3 py-1.5 text-[#0B7C57]">CRM read/write</span>
                <span className="rounded-lg bg-[#EBF5FC] px-3 py-1.5 text-[#006CB0]">Helpdesk drafts</span>
                <span className="rounded-lg bg-[#F3F5F8] px-3 py-1.5 text-[#64748B]">No admin access</span>
              </div>
            </article>

            {/* Card 3: Every action is recorded */}
            <article className="flex flex-col justify-between rounded-[20px] border border-[#0A0D12]/8 bg-white p-7 sm:p-8 lg:col-span-5">
              <div>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EFEFFB] text-[#5B64E6]">
                  <History className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <h3 className="mt-5 font-serif text-2xl font-medium text-[#0A0D12]">Every action is recorded</h3>
                <p className="mt-2 text-[15px] leading-[1.6] text-[#475569]">
                  You can review what an agent did, when it ran and why.
                </p>
              </div>
              <div className="mt-6 space-y-2 rounded-xl bg-[#FAF9F7] p-3.5 font-manrope text-[12px] text-[#475569]">
                <div className="flex justify-between"><span>Matched invoice to PO</span><span className="text-[#0B7C57]">Logged</span></div>
                <div className="flex justify-between"><span>Sent approval request</span><span className="text-[#006CB0]">Logged</span></div>
              </div>
            </article>

            {/* Wide Card 4: You stay in control */}
            <article className="flex flex-col justify-between rounded-[20px] border border-[#0A0D12]/8 bg-[#0C1420] p-7 text-white sm:p-8 lg:col-span-7">
              <div>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-[#16C4F0]">
                  <Power className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <h3 className="mt-5 font-serif text-2xl font-medium text-white">You stay in control</h3>
                <p className="mt-2 max-w-md text-[15px] leading-[1.6] text-[#94A3B8]">
                  Pause or switch off any agent whenever you need to.
                </p>
              </div>
              <div className="mt-6 flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.05] px-4 py-3.5">
                <span className="inline-flex items-center gap-2 font-manrope text-[13px] font-medium text-white">
                  <span className="h-2 w-2 rounded-full bg-[#0D9468]" />
                  Support agent active
                </span>
                <span className="rounded-lg bg-white/10 px-3 py-1 font-manrope text-[12px] font-medium text-[#CBD5E1]">
                  Pause anytime
                </span>
              </div>
            </article>
          </div>
        </Reveal>
      </section>

      {/* Beyond Agents: Clean Editorial Split Cards */}
      <section aria-labelledby="beyond-title" className="bg-white py-20 sm:py-24 lg:py-28">
        <Reveal className={container}>
          <h2 id="beyond-title" className={`${sectionTitle} text-center`}>
            Products and growth with AI
          </h2>
          <div className="mt-12 grid gap-6 md:grid-cols-2">
            <article aria-labelledby="service-product-title" className="flex flex-col overflow-hidden rounded-[20px] border border-[#0A0D12]/8 bg-[#FAF9F7]">
              <div aria-hidden="true" className="h-[3px] w-full bg-[#0A0D12]" />
              <div className="flex flex-1 flex-col p-8 sm:p-10">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0A0D12] text-white">
                  <Globe className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <h3 id="service-product-title" className="mt-5 font-serif text-2xl font-medium tracking-[-0.02em] text-[#0A0D12] sm:text-3xl">
                  Enterprise product building
                </h3>
                <p className="mt-3 flex-1 text-[16px] leading-[1.6] text-[#475569]">
                  Web apps, mobile apps, SaaS platforms and internal tools taken from concept to live production.
                </p>
                <div className="mt-7">
                  <button type="button" onClick={() => onOpenContact(CONTACT_TOPICS.product)} className={secondaryButton}>
                    Plan your product
                    <ArrowRight className="aiaas-arrow-shift h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </article>
            <article aria-labelledby="service-marketing-title" className="flex flex-col overflow-hidden rounded-[20px] border border-[#0A0D12]/8 bg-[#FAF9F7]">
              <div aria-hidden="true" className="h-[3px] w-full bg-[#E86A42]" />
              <div className="flex flex-1 flex-col p-8 sm:p-10">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#E86A42] text-white">
                  <MessageCircle className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <h3 id="service-marketing-title" className="mt-5 font-serif text-2xl font-medium tracking-[-0.02em] text-[#0A0D12] sm:text-3xl">
                  Digital marketing
                </h3>
                <p className="mt-3 flex-1 text-[16px] leading-[1.6] text-[#475569]">
                  SEO, paid ads, content and campaigns delivered faster with AI-assisted production.
                </p>
                <div className="mt-7">
                  <button type="button" onClick={() => onOpenContact(CONTACT_TOPICS.marketing)} className={secondaryButton}>
                    Start a campaign
                    <ArrowRight className="aiaas-arrow-shift h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </article>
          </div>
        </Reveal>
      </section>

      {/* Recent Work */}
      {caseStudies.length > 0 && (
        <section aria-labelledby="work-title" className="bg-[#FAF9F7] py-20 sm:py-24">
          <div className={container}>
            <h2 id="work-title" className={sectionTitle}>
              Recent work
            </h2>
            <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {caseStudies.map((cs) => (
                <article key={cs.name} className="flex flex-col overflow-hidden rounded-[20px] border border-[#0A0D12]/8 bg-white">
                  <img src={cs.image} alt={cs.imageAlt} loading="lazy" decoding="async" className="aspect-[16/10] w-full object-cover" />
                  <div className="flex flex-1 flex-col p-6">
                    <h3 className="font-display text-xl font-semibold text-[#0A0D12]">{cs.name}</h3>
                    <dl className="mt-4 space-y-3 text-[14px] leading-[1.55]">
                      <div>
                        <dt className="font-manrope text-[13px] font-medium text-[#64748B]">Problem</dt>
                        <dd className="mt-1 text-[#475569]">{cs.problem}</dd>
                      </div>
                      <div>
                        <dt className="font-manrope text-[13px] font-medium text-[#64748B]">What we built</dt>
                        <dd className="mt-1 text-[#475569]">{cs.whatWeBuilt}</dd>
                      </div>
                      <div>
                        <dt className="font-manrope text-[13px] font-medium text-[#64748B]">Result</dt>
                        <dd className="mt-1 text-[#475569]">{cs.result}</dd>
                      </div>
                    </dl>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* For Students & Early Careers: Updated TekOne Visual + Hackathon */}
      <section aria-labelledby="products-title" className="bg-[#FAF9F7] py-20 sm:py-24 lg:py-28">
        <Reveal className={container}>
          <h2 id="products-title" className={`${sectionTitle} text-center`}>
            For students and early careers
          </h2>
          <div className="mt-12 grid gap-6 md:grid-cols-2">
            <article
              aria-labelledby="product-lms-title"
              className="group aiaas-card flex flex-col overflow-hidden rounded-[20px] border border-[#0A0D12]/8 bg-white"
            >
              <div className="overflow-hidden aspect-[16/9] bg-[#EBF5FC]">
                <img
                  src={tekOneVisual}
                  alt="Students collaborating around a Teklozy laptop during a hands-on learning session"
                  loading="lazy"
                  decoding="async"
                  className="aiaas-photo-zoom h-full w-full object-cover object-top"
                />
              </div>
              <div className="flex flex-1 flex-col p-7 sm:p-8">
                <h3 id="product-lms-title" className="font-serif text-2xl font-medium tracking-[-0.02em] text-[#0A0D12] sm:text-3xl">
                  {LMS_NAME}
                </h3>
                <p className="mt-2.5 flex-1 text-[15px] leading-[1.6] text-[#475569]">
                  Ten levels from first skill to first job, built around practical projects.
                </p>
                <div className="mt-6">
                  <button type="button" onClick={onOpenCareerLevels} className={secondaryButton}>
                    Explore {LMS_NAME}
                    <ArrowRight className="aiaas-arrow-shift h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </article>

            <article
              aria-labelledby="product-hackathon-title"
              className="group aiaas-card flex flex-col overflow-hidden rounded-[20px] border border-[#0A0D12]/8 bg-white"
            >
              <div className="overflow-hidden aspect-[16/9] bg-[#0C1420]">
                <img
                  src="/hackathon-hero.png"
                  alt="Teklozy Hackathon visual artwork featuring a classical marble bust against a midnight sky"
                  loading="lazy"
                  decoding="async"
                  className="aiaas-photo-zoom h-full w-full object-cover object-top"
                />
              </div>
              <div className="flex flex-1 flex-col p-7 sm:p-8">
                <h3 id="product-hackathon-title" className="font-serif text-2xl font-medium tracking-[-0.02em] text-[#0A0D12] sm:text-3xl">
                  {HACKATHON_NAME}
                </h3>
                <p className="mt-2.5 flex-1 text-[15px] leading-[1.6] text-[#475569]">
                  Our 24-hour build event for students solving real-world problems.
                </p>
                <div className="mt-6">
                  <button type="button" onClick={onOpenEvents} className={secondaryButton}>
                    View upcoming events
                    <ArrowRight className="aiaas-arrow-shift h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </article>
          </div>
        </Reveal>
      </section>
      {/* Final call to action: rendered by the shared footer band (ctaVariant="business") */}
    </main>
  );
};

export default HomePage;
