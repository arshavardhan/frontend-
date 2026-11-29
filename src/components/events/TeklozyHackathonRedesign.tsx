import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ArrowRight,
  Code2,
  Zap,
  Users,
  Laptop,
  Ticket,
  Trophy,
  Sprout,
  HeartPulse,
  ChartNoAxesColumnIncreasing,
  Play,
  CalendarDays,
  MapPin,
  Target,
  Award,
  X,
  CheckCircle2,
  Lightbulb,
  ShieldCheck,
  Timer,
  Layers,
  ChevronDown,
  Flame,
  Workflow,
  Medal,
  Sparkles,
  Copy,
  Check,
  ExternalLink,
  Navigation,
  Globe,
  CreditCard,
  Gift,
  FileText,
} from 'lucide-react';
import { TeklozyEvent, EventRegistration } from '../../types/events';
import {
  type CheckoutConfig,
  type RegistrationSummary,
  acceptPaymentTerms,
  createPaymentOrder,
  formatInr,
  friendlyPaymentError,
  getCheckoutConfig,
  getMyRegistration,
  isSignedIn,
  openHostedCheckout,
  rememberReturnAfterLogin,
  saveMyRegistration,
} from '../../lib/hackathonPayments';
import { getCurrentUser } from '../../lib/supabase';

// ₹150 per participant is the fee published on this page; the server's
// payments.event_config is authoritative and is shown once loaded.
const PUBLISHED_FEE_PER_PARTICIPANT_MINOR = 15000;

interface TeklozyHackathonRedesignProps {
  event?: TeklozyEvent;
  registeredEventIds?: string[];
  onOpenMyRegistrations?: () => void;
  onRegisteredSuccess?: (reg: EventRegistration) => void;
}

type InfoTab = 'overview' | 'problems' | 'timeline' | 'submission' | 'prizes' | 'rules' | 'faq';

const INFO_TABS: Array<{ id: InfoTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'problems', label: 'Problem Statements' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'submission', label: 'Submission' },
  { id: 'prizes', label: 'Prizes' },
  { id: 'rules', label: 'Rules' },
  { id: 'faq', label: 'FAQ' },
];

const TRACKS_DATA = [
  {
    id: 'agri',
    name: 'Agriculture',
    tag: 'AGRI / FOOD SYSTEMS',
    desc: 'Reimagine how food is grown, moved and sustained. Build intelligent tools for farm optimization, fair resource sharing, and export verification.',
    icon: <Sprout size={20} />,
    tone: 'agri',
    image: '/track-agriculture.jpg',
    challenge: 'How might technology optimize shared irrigation and prevent costly agro-export shipment rejections?',
    skills: ['IoT & Sensors', 'Multimodal OCR', 'Optimization Algorithms', 'Supply Chain APIs'],
    problems: [
      {
        id: 'aquashare',
        title: 'AquaShare',
        concept: 'Four farms share one irrigation pump. The system schedules water distribution intelligently and re-optimises when a field becomes dry.',
        whyItMatters: 'Over 68% of smallholder farmers rely on shared groundwater pumps. Unoptimized running hours waste energy and trigger disputes during sudden dry spells.',
        solutionDirection: 'Build an autonomous scheduling engine that monitors simulated soil moisture sensors and queues pump runtime, dynamically preempting lower-priority queues when drought stress is detected.',
        demoConcept: 'Interactive simulator showing 4 farm plots with live moisture bars, a shared pump state, an acute drought alert on Plot 3, and instant dynamic queue re-optimization.',
      },
      {
        id: 'exportsure',
        title: 'ExportSure',
        concept: 'Document extraction and export-compliance checking for a specific commodity and destination to help prevent rejected shipments.',
        whyItMatters: 'Export rejection costs agro-exporters millions annually. Because compliance rules differ across importing destinations, manual verification takes days and is prone to human error.',
        solutionDirection: 'Build an intelligent document processing pipeline that extracts structured shipment data from PDFs and certificates, cross-checks destination compliance standards, and highlights violations.',
        demoConcept: 'Upload dashboard where an export coordinator submits a test phytosanitary certificate and the system flags residue or documentation mismatches with corrective actions.',
      },
    ],
  },
  {
    id: 'health',
    name: 'Medical',
    tag: 'HEALTH / WELLBEING',
    desc: 'Make clinical care more accessible, connected, and reliable. Tackle hospital insurance friction and critical operating theatre delays.',
    icon: <HeartPulse size={20} />,
    tone: 'health',
    image: '/track-healthcare.jpg',
    challenge: 'How might machine intelligence predict hospital claim repudiations and dynamically orchestrate emergency surgeries?',
    skills: ['Clinical NLP', 'Constraint Optimization', 'FHIR / Health Tech', 'FastAPI'],
    problems: [
      {
        id: 'claimcare-ai',
        title: 'ClaimCare AI',
        concept: 'OCR, rule validation and explainable rejection-risk scoring to identify potential hospital insurance claim rejections.',
        whyItMatters: 'Claim repudiation rates in tertiary hospitals cause heavy financial strain on families and hospital debt. Pre-submission checks catch preventable coding and documentation errors.',
        solutionDirection: 'Develop an automated pre-submission adjudication engine that scans clinical documents, validates insurer rules, and outputs an explainable Claim Rejection Risk Score with corrective guidance.',
        demoConcept: 'Hospital claims desk view: Uploads a test patient packet and identifies missing pre-authorization timestamps or unbundled codes with a one-click amendment draft.',
      },
      {
        id: 'otsync',
        title: 'OTSync',
        concept: 'Operation theatre scheduling optimisation, demonstrating how an emergency case can automatically reshuffle the schedule.',
        whyItMatters: 'Every 15-minute delay in emergency surgical intervention escalates patient risk. Manual re-scheduling across multiple theatres causes severe cascade delays.',
        solutionDirection: 'Design an intelligent constraint-satisfaction scheduling engine that models surgeon specialties, sterile turnaround times, and equipment dependencies to reshuffle elective cases seamlessly.',
        demoConcept: 'Live OT Gantt chart showing active theatres where injecting an emergency case automatically evaluates alternatives and reassigns elective procedures without cancellations.',
      },
    ],
  },
  {
    id: 'finance',
    name: 'Finance',
    tag: 'FINTECH / INCLUSION',
    desc: 'Build a more trusted, transparent, and resilient financial ecosystem. Innovate in multi-party debt clearing and real-time fraud intervention.',
    icon: <ChartNoAxesColumnIncreasing size={20} />,
    tone: 'finance',
    image: '/track-finance.jpg',
    challenge: 'How might graph algorithms unlock MSME circular liquidity and NLP protect users against UPI coercive scams?',
    skills: ['Graph Algorithms', 'NLP Intent Classification', 'Payment Workflows', 'FinTech Security'],
    problems: [
      {
        id: 'netpay',
        title: 'NetPay',
        concept: 'A graph-based system that identifies circular debts and minimises the number of payments required to settle balances.',
        whyItMatters: 'MSMEs suffer from working capital gridlocks when businesses owe money in circular webs. Circular debt cancellation frees up immediate liquidity without bank loans.',
        solutionDirection: 'Construct a graph netting algorithm that detects closed debt cycles from invoice ledgers, collapses cycle values by the bottleneck amount, and outputs minimum settlement transfers.',
        demoConcept: 'Interactive network graph of SMEs with inter-company invoices where clicking "Run NetPay Settlement" dissolves cycles and minimizes required transfers.',
      },
      {
        id: 'payshield',
        title: 'PayShield',
        concept: 'Detect UPI scam indicators and highlight the exact suspicious phrases that triggered an alert.',
        whyItMatters: 'Over half of digital banking fraud occurs through coercive social engineering scams where victims approve transactions under false pretenses.',
        solutionDirection: 'Build an intent detection system that scans payment requests, notes, and messages in real time, detecting coercion and highlighting the exact trigger phrases before payment authorization.',
        demoConcept: 'Simulated payment prompt where PayShield highlights coercive trigger phrases in red and overlays a High-Risk Scam warning explaining why PIN entry debits funds.',
      },
    ],
  },
];

const SCHEDULE_DAY1 = [
  { time: '9:00–10:00 AM', act: 'Registration and breakfast' },
  { time: '10:00–10:30 AM', act: 'Welcome and opening' },
  { time: '10:30–11:00 AM', act: 'Challenges, rules, judging and safety briefing' },
  { time: '11:00–11:30 AM', act: 'Questions and final preparations' },
  { time: '11:30 AM', act: 'Hackathon begins', isMilestone: true },
  { time: '11:30 AM–12:30 PM', act: 'Planning and development' },
  { time: '12:30–12:45 PM', act: 'Optional icebreaker quiz' },
  { time: '12:45–2:15 PM', act: 'Lunch' },
  { time: '2:15–2:45 PM', act: 'Development and mentoring' },
  { time: '2:45–3:00 PM', act: 'Optional draw-and-guess challenge' },
  { time: '3:00–4:30 PM', act: 'Development' },
  { time: '4:30–5:00 PM', act: 'Refreshments and optional puzzles' },
  { time: '5:00–6:30 PM', act: 'Development and progress checks' },
  { time: '6:30–6:50 PM', act: 'Optional reverse-pitch challenge' },
  { time: '6:50–8:00 PM', act: 'Development and mentoring' },
  { time: '8:00–9:30 PM', act: 'Dinner' },
  { time: '9:30–10:00 PM', act: 'Development and fun-hour preparation' },
  { time: '10:00–11:00 PM', act: 'Music quiz, team quiz, dumb charades and meme captions' },
  { time: '11:00 PM onwards', act: 'Development and integration' },
  { time: '11:30 PM', act: 'Intermediate evaluation after 12 hours (Progress review and mentor feedback; development continues overnight)', isMilestone: true },
];

const SCHEDULE_DAY2 = [
  { time: 'Midnight–12:30 AM', act: 'Midnight snacks' },
  { time: '12:30–2:00 AM', act: 'Development' },
  { time: '2:00–2:15 AM', act: 'Optional puzzle break' },
  { time: '2:15–4:00 AM', act: 'Development and testing' },
  { time: '4:00–4:15 AM', act: 'Optional stretching break' },
  { time: '4:15–6:00 AM', act: 'Development and integration' },
  { time: '6:00–7:20 AM', act: 'Breakfast' },
  { time: '7:20–8:30 AM', act: 'Final mentoring and demo preparation' },
  { time: '8:30–10:30 AM', act: 'Parallel preliminary judging' },
  { time: '10:30–11:00 AM', act: 'Finalist announcement and final development' },
  { time: '11:00–11:30 AM', act: 'Final submissions' },
  { time: '11:30 AM', act: 'Hackathon ends — Final submission and evaluation after 24 hours', isMilestone: true },
  { time: '11:30–11:40 AM', act: 'Final presentation setup' },
  { time: '11:40 AM–12:10 PM', act: 'Four finalist presentations' },
  { time: '12:10–12:40 PM', act: 'Jury deliberation, awards and closing', isMilestone: true },
  { time: '12:40–1:40 PM', act: 'Lunch' },
  { time: '1:40–2:00 PM', act: 'Departure buffer' },
  { time: '2:00–3:00 PM', act: 'Cleanup and equipment handover' },
];

const FAQS_DATA = [
  [
    'Who can participate in Teklozy Hackathon 2026?',
    'Any currently enrolled college or university student (Undergraduate, Postgraduate, or recent Batch 2025/2026 graduates) across any recognized institution in India is eligible. Teams must have between 2 and 4 members.',
  ],
  [
    'What is the registration fee and how is it calculated?',
    'The registration fee is strictly ₹150 per participant. It is calculated dynamically: 2 members = ₹300, 3 members = ₹450, and 4 members = ₹600. This covers 24-hour venue access, meals, snacks, high-speed Wi-Fi, mentorship, official certificates, and physical merchandise. The fee is inclusive of all applicable taxes, is paid once by the team leader for the whole team, and is non-refundable (see the Hackathon Terms).',
  ],
  [
    'Is the hackathon online or offline?',
    'Teklozy Hackathon 2026 is strictly OFFLINE only. All participants must report in person to Chalapathi Institute of Engineering and Technology, Guntur, Andhra Pradesh on Saturday, 19 December 2026 by 9:00 AM IST.',
  ],
  [
    'What are the two evaluation milestones?',
    'There are two major evaluation milestones:\n• After 12 hours (11:30 PM on Day 1): Intermediate progress review and mentor feedback. Teams continue building overnight.\n• After 24 hours (11:30 AM on Day 2): Final code freeze, project submissions, and judging to determine finalists and winners.',
  ],
  [
    'What are the prizes and participant rewards?',
    'First prize: ₹50,000 | Second prize: ₹30,000 | Third prize: ₹20,000 (Total prize pool: ₹1,00,000). In addition, every participant receives an official participation certificate and physical Teklozy Hackathon merchandise.',
  ],
  [
    'Do we need a finished project before the hackathon?',
    'No! All code and prototypes must be developed during the official 24-hour sprint (19–20 December 2026). Boilerplates and open-source libraries are permitted with proper attribution.',
  ],
];

const RULES_LIST = [
  {
    title: 'Team Eligibility & Size',
    desc: 'Open to currently enrolled college/university students and recent 2025/2026 graduates. Teams must strictly consist of 2 to 4 members. Solo participation is not permitted.',
  },
  {
    title: 'Offline Attendance Requirement',
    desc: 'This is a strictly offline event held at Chalapathi Institute of Engineering and Technology, Guntur. All team members must check in on-site on 19 December 2026 by 9:00 AM IST.',
  },
  {
    title: 'Originality & Fair Play',
    desc: 'All source code, models, and designs must be created during the official 24-hour sprint window (11:30 AM Day 1 to 11:30 AM Day 2). Public open-source libraries and APIs are allowed with proper attribution.',
  },
  {
    title: 'Evaluation Milestones',
    desc: 'Teams must participate in both the 12-hour intermediate evaluation (Day 1, 11:30 PM) for mentor feedback and the 24-hour final evaluation (Day 2, 11:30 AM) for winner selection.',
  },
  {
    title: 'Submission Requirements',
    desc: 'Final Git repository commits, working prototype links, and project documentation must be submitted before the 11:30 AM code freeze on Day 2.',
  },
  {
    title: 'Intellectual Property & Conduct',
    desc: 'Participants retain 100% ownership of all intellectual property created during the hackathon. All attendees must follow the Teklozy Community Code of Conduct.',
  },
];

function Countdown() {
  const target = new Date('2026-12-19T09:00:00+05:30').getTime();
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const diff = Math.max(0, target - now);
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  const secs = Math.floor((diff % 60000) / 1000);

  return (
    <div className="countdown" role="timer" aria-label={`${days} days ${hours} hours ${mins} minutes ${secs} seconds until the hackathon`}>
      {[
        ['DAYS', days],
        ['HOURS', hours],
        ['MINUTES', mins],
        ['SECONDS', secs],
      ].map(([l, v]) => (
        <div className="countdown-unit" key={l}>
          <b>{String(v).padStart(2, '0')}</b>
          <span>{l}</span>
        </div>
      ))}
    </div>
  );
}

export const TeklozyHackathonRedesign: React.FC<TeklozyHackathonRedesignProps> = ({
  event,
  registeredEventIds = [],
  onOpenMyRegistrations,
}) => {
  const [activeTab, setActiveTab] = useState<InfoTab>('overview');
  const [activeTrack, setActiveTrack] = useState<string>('agri');
  const [expandedProblemId, setExpandedProblemId] = useState<string | null>(null);
  const [openFaq, setOpenFaq] = useState<number>(0);
  const [activeScheduleDay, setActiveScheduleDay] = useState<'day1' | 'day2'>('day1');
  const [dialog, setDialog] = useState<string>('');
  const [formError, setFormError] = useState<string>('');
  const [showMobileStickyBar, setShowMobileStickyBar] = useState<boolean>(false);

  // Registration Modal State
  const [regOpen, setRegOpen] = useState<boolean>(false);
  const [step, setStep] = useState<number>(0);
  const [regDone, setRegDone] = useState<boolean>(false);
  const [confirmedPassId, setConfirmedPassId] = useState<string>('');
  const [isProcessing, setIsProcessing] = useState<boolean>(false);

  // Server-side checkout state (fee, terms, availability) and the signed-in
  // user's own registration. Nothing here is trusted for payment confirmation.
  const [checkoutConfig, setCheckoutConfig] = useState<CheckoutConfig | null>(null);
  const [myRegistration, setMyRegistration] = useState<RegistrationSummary | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [termsChecked, setTermsChecked] = useState<boolean>(false);
  const [nonRefundableChecked, setNonRefundableChecked] = useState<boolean>(false);
  // The team leader is the signed-in account: its e-mail is used (server-enforced).
  const [accountEmail, setAccountEmail] = useState<string>('');
  const [savedNotice, setSavedNotice] = useState<string>('');
  const payLock = useRef(false);

  useEffect(() => {
    getCheckoutConfig().then(setCheckoutConfig).catch(() => setCheckoutConfig(null));
  }, []);

  const [reg, setReg] = useState({
    name: '',
    email: '',
    phone: '',
    college: '',
    department: '',
    year: '3rd Year',
    github: '',
    linkedin: '',
    teamName: '',
    teamSize: 2,
    track: 'Agriculture',
    problem: 'AquaShare',
  });

  const [additionalMembers, setAdditionalMembers] = useState<
    Array<{
      name: string;
      email: string;
      phone: string;
      college: string;
      department: string;
      year: string;
      github: string;
      linkedin: string;
    }>
  >([
    { name: '', email: '', phone: '', college: '', department: '', year: '3rd Year', github: '', linkedin: '' },
    { name: '', email: '', phone: '', college: '', department: '', year: '3rd Year', github: '', linkedin: '' },
    { name: '', email: '', phone: '', college: '', department: '', year: '3rd Year', github: '', linkedin: '' },
  ]);

  const updateReg = (k: string, v: unknown) => {
    setFormError('');
    setReg((p) => ({ ...p, [k]: v }));
  };
  const updateMember = (index: number, k: string, v: string) => {
    setFormError('');
    setAdditionalMembers((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], [k]: v };
      return copy;
    });
  };

  const feePerParticipantMinor = checkoutConfig?.feePerParticipantMinor ?? PUBLISHED_FEE_PER_PARTICIPANT_MINOR;
  const totalFeeMinor = reg.teamSize * feePerParticipantMinor;
  const totalFee = formatInr(totalFeeMinor).replace('₹', '');
  const checkoutAvailable = Boolean(checkoutConfig?.checkoutAvailable);
  const supportEmail = checkoutConfig?.supportEmail || null;
  const detailsLocked = Boolean(myRegistration?.attempt && ['ACTIVE', 'CREATING'].includes(myRegistration.attempt.status));
  const isPaid = myRegistration?.paymentStatus === 'Paid';

  const refreshMyRegistration = async () => {
    const authed = await isSignedIn().catch(() => false);
    setSignedIn(authed);
    if (authed) {
      const user = await getCurrentUser().catch(() => null);
      const email = user?.email?.toLowerCase() ?? '';
      setAccountEmail(email);
      if (email) updateReg('email', email);
    } else {
      setAccountEmail('');
    }
    if (!authed) {
      setMyRegistration(null);
      return null;
    }
    try {
      const summary = await getMyRegistration();
      setMyRegistration(summary);
      return summary;
    } catch {
      return null;
    }
  };

  const openRegistration = (preselectedTrack?: string, preselectedProblem?: string) => {
    setStep(0);
    setRegDone(false);
    setFormError('');
    setSavedNotice('');
    setDialog('');
    if (preselectedTrack) updateReg('track', preselectedTrack);
    if (preselectedProblem) updateReg('problem', preselectedProblem);
    setRegOpen(true);
    refreshMyRegistration().then((summary) => {
      if (summary && summary.paymentStatus === 'Paid') {
        setConfirmedPassId(summary.reference);
        setRegDone(true);
      } else if (summary && summary.attempt && ['ACTIVE', 'CREATING'].includes(summary.attempt.status)) {
        setStep(2);
      }
    });
  };

  const goToSignIn = () => {
    rememberReturnAfterLogin('#events/teklozy-hackathon-2026');
    window.location.hash = '#login';
  };

  const closeRegistrationModal = () => {
    setRegOpen(false);
    setFormError('');
    setDialog('');
  };

  const validateStep0 = (): boolean => {
    if (!reg.name.trim()) {
      setFormError('Please enter the Team Leader full name.');
      return false;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!reg.email.trim() || !emailRegex.test(reg.email.trim())) {
      setFormError('Please enter a valid email address for the Team Leader.');
      return false;
    }
    if (reg.phone.replace(/\D/g, '').length < 10) {
      setFormError('Please enter a valid 10-digit mobile number for the Team Leader.');
      return false;
    }
    if (!reg.college.trim()) {
      setFormError('Please enter your college / institution name.');
      return false;
    }
    if (!reg.department.trim()) {
      setFormError('Please enter your department / branch.');
      return false;
    }
    setFormError('');
    return true;
  };

  const validateStep1 = (): boolean => {
    if (!reg.teamName.trim()) {
      setFormError('Please enter a team name before continuing.');
      return false;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const extraCount = reg.teamSize - 1;
    for (let i = 0; i < extraCount; i++) {
      const m = additionalMembers[i];
      const num = i + 2;
      if (!m.name.trim()) {
        setFormError(`Please enter Member ${num} full name.`);
        return false;
      }
      if (!m.email.trim() || !emailRegex.test(m.email.trim())) {
        setFormError(`Please enter a valid email address for Member ${num}.`);
        return false;
      }
      if (m.phone.replace(/\D/g, '').length < 10) {
        setFormError(`Please enter a valid 10-digit phone number for Member ${num}.`);
        return false;
      }
      if (!m.college.trim()) {
        setFormError(`Please enter college / institution name for Member ${num}.`);
        return false;
      }
    }
    setFormError('');
    return true;
  };

  const navigateToTab = (tab: InfoTab) => {
    setActiveTab(tab);
    const el = document.getElementById('hackathon-info');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Scroll reveal observer
  useEffect(() => {
    const els = Array.from(document.querySelectorAll('.reveal'));
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add('visible');
            io.unobserve(e.target);
          }
        }),
      { threshold: 0.12 }
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  // Show mobile sticky bottom registration bar only after scrolling past Hero
  useEffect(() => {
    const heroEl = document.getElementById('home');
    if (!heroEl) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setShowMobileStickyBar(!entry.isIntersecting);
      },
      { threshold: 0.1 }
    );
    observer.observe(heroEl);
    return () => observer.disconnect();
  }, []);

  // Show mobile sticky bottom bar only after scrolling past the hero section
  useEffect(() => {
    const handleScroll = () => {
      const heroEl = document.getElementById('home');
      if (!heroEl) return;
      const rect = heroEl.getBoundingClientRect();
      setShowMobileStickyBar(rect.bottom <= 90);
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const handleCompleteRegistration = async () => {
    // Duplicate-click protection: one request at a time, even before React re-renders.
    if (payLock.current) return;
    payLock.current = true;
    setIsProcessing(true);
    setFormError('');
    setSavedNotice('');
    let redirecting = false;
    try {
      if (!(await isSignedIn())) {
        setSignedIn(false);
        setFormError('Please sign in before registering. Your team leader account receives the confirmation.');
        return;
      }
      setSignedIn(true);

      // 1. Save (or update) the team on the server. The server computes the amount.
      let summary = myRegistration;
      if (!detailsLocked) {
        const extraCount = reg.teamSize - 1;
        summary = await saveMyRegistration({
          teamName: reg.teamName.trim(),
          challengeDomain: reg.track as 'Agriculture' | 'Medical' | 'Finance',
          challengeName: reg.problem,
          leaderName: reg.name.trim(),
          leaderEmail: (accountEmail || reg.email).trim(), // replaced by the account e-mail on the server
          leaderPhone: reg.phone.trim(),
          leaderCollege: reg.college.trim(),
          leaderDepartment: reg.department.trim(),
          leaderYear: reg.year,
          leaderGithub: reg.github.trim(),
          leaderLinkedin: reg.linkedin.trim(),
          members: additionalMembers.slice(0, extraCount).map((m) => ({
            fullName: m.name.trim(),
            email: m.email.trim(),
            phone: m.phone.trim(),
            college: m.college.trim(),
            department: m.department.trim(),
            year: m.year,
            github: m.github.trim(),
            linkedin: m.linkedin.trim(),
          })),
        });
        setMyRegistration(summary);
      }
      if (!summary) throw new Error('Registration could not be saved.');

      // 2. Paid checkout only when staff have configured and opened it.
      if (!checkoutAvailable || !checkoutConfig?.termsVersion) {
        setSavedNotice(
          `Your details are saved. Payment is not available yet. Your place is not confirmed. (Reference ${summary.reference})`
        );
        return;
      }
      if (!termsChecked || !nonRefundableChecked) {
        setFormError('Please accept the Hackathon Terms and confirm you understand the fee is non-refundable.');
        return;
      }
      if (!summary.termsAccepted) {
        summary = await acceptPaymentTerms(summary.reference, checkoutConfig.termsVersion);
        setMyRegistration(summary);
      }

      // 3. Server creates (or reuses) the Cashfree order; we only receive a session id.
      const order = await createPaymentOrder(summary.reference);
      if (order.status === 'already_paid') {
        setMyRegistration(order.summary);
        setConfirmedPassId(order.summary.reference);
        setRegDone(true);
        return;
      }
      // 4. Hosted checkout. Card/UPI details are entered on Cashfree's page.
      redirecting = true;
      await openHostedCheckout(order.paymentSessionId, order.mode);
    } catch (err: unknown) {
      redirecting = false;
      setFormError(friendlyPaymentError(err));
      refreshMyRegistration();
    } finally {
      if (!redirecting) {
        payLock.current = false;
        setIsProcessing(false);
      }
    }
  };

  const selectedTrackData = TRACKS_DATA.find((t) => t.id === activeTrack) || TRACKS_DATA[0];

  return (
    <div className="site tk-hackathon-site">
      {/* SECTION 1 — HERO (PRESERVED EXACTLY AS IT IS) */}
      <section className="tk-hack-hero" id="home">
        <div className="hero-art"></div>
        <div className="hero-vignette"></div>
        <div className="hero-orbit orbit-one"></div>
        <div className="hero-orbit orbit-two"></div>
        <div className="hero-content">
          <div className="event-label">
            <Code2 size={19} /> TEKLOZY HACKATHON · 2026
          </div>
          <div className="hero-pretitle">
            <span></span> IDEAS INTO IMPACT · 2026
          </div>
          <h1>
            Think boldly.<br />
            Build <em>what matters.</em>
          </h1>
          <p>
            A 24-hour offline innovation sprint to solve real-world challenges, build working prototypes and present ideas that matter at Chalapathi Institute of Engineering and Technology, Guntur.
          </p>
          <div className="hero-ctas">
            <button className="pill-button pale" onClick={() => openRegistration()}>
              Register now <ArrowUpRight />
            </button>
            <button
              className="pill-button outline"
              onClick={() => navigateToTab('overview')}
            >
              <Play /> Explore the experience
            </button>
          </div>
          <div className="tk-hero-bottom-row">
            <div className="hero-proof">
              <span>
                <Users /> 24-hour innovation sprint
              </span>
              <span>
                <Zap /> Offline in Guntur, AP
              </span>
            </div>
            <div className="tk-hero-prize-pill">
              <Trophy size={20} className="tk-hero-prize-icon" />
              <div className="tk-hero-prize-text">
                <b><span className="tk-price"><span className="rupee">₹</span>1 Lakh</span></b>
                <span>Prize Pool</span>
              </div>
            </div>
          </div>
        </div>
        <div className="hero-side-note">
          <span>01</span>
          <i></i>
          <span>BUILD THE FUTURE</span>
        </div>
        <div className="hero-bottom-glow"></div>
      </section>

      {/* SECTION 2 — ONE UNIFIED TAB-BASED INFORMATION SECTION WITH STICKY EVENT PANEL */}
      <section className="event-details-layout tk-journey-section tk-unified-info section-wrap" id="hackathon-info">
        <div className="journey-main" style={{ minWidth: 0 }}>
          
          {/* Horizontal 6-Tab Bar */}
          <div className="tk-unified-tabs" role="tablist" aria-label="Hackathon Information Sections">
            {INFO_TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={activeTab === t.id}
                aria-controls={`panel-${t.id}`}
                id={`tab-${t.id}`}
                className={`tk-unified-tab ${activeTab === t.id ? 'active' : ''}`}
                onClick={() => setActiveTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div id="panel-overview" role="tabpanel" aria-labelledby="tab-overview" className="tk-tab-panel">
              <div className="section-heading" style={{ marginBottom: '18px' }}>
                <div>
                  <div className="eyebrow">
                    <i></i> TEKLOZY HACKATHON 2026
                  </div>
                  <h2>
                    A focused 24-hour sprint.<br />
                    <em>From idea to prototype.</em>
                  </h2>
                </div>
                <p>
                  Code, collaborate, and build real-world solutions across Agriculture, Medical, and Finance in an intensive 24-hour offline sprint at Chalapathi Institute of Engineering and Technology, Guntur.
                </p>
              </div>

              {/* Essential Event Details Summary */}
              <div className="tk-overview-summary" style={{ marginBottom: '14px' }}>
                <div className="tk-overview-stat">
                  <small>DATES</small>
                  <b>19–20 December 2026</b>
                </div>
                <div className="tk-overview-stat">
                  <small>DURATION &amp; MODE</small>
                  <b>24 Hours · Offline Only</b>
                </div>
                <div className="tk-overview-stat">
                  <small>TEAM &amp; FEE</small>
                  <b>2–4 Members · <span className="tk-price"><span className="rupee">₹</span>150</span>/person</b>
                </div>
              </div>

              {/* Location Address Box in Overview */}
              <div className="tk-overview-stat" style={{ marginBottom: '28px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                <div>
                  <small>VENUE &amp; LOCATION ADDRESS</small>
                  <b>Chalapathi Institute of Engineering and Technology</b>
                  <span style={{ fontSize: '13px', color: '#4B5563', display: 'block', marginTop: '3px' }}>
                    Chalapathi Nagar, Lam, Guntur – 522034, Andhra Pradesh, India
                  </span>
                </div>
                <a
                  href="https://www.google.com/maps/search/?api=1&query=Chalapathi+Institute+of+Engineering+and+Technology,+Lam,+Guntur"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontSize: '12.5px', fontWeight: 700, color: '#9d4d32', display: 'inline-flex', alignItems: 'center', gap: '5px', whiteSpace: 'nowrap' }}
                >
                  <MapPin size={14} /> View on Google Maps <ArrowUpRight size={13} />
                </a>
              </div>

              {/* 4-Stage 24-Hour Journey */}
              <div style={{ marginBottom: '28px' }}>
                <div className="eyebrow" style={{ marginBottom: '8px' }}>
                  <i></i> YOUR 24-HOUR JOURNEY
                </div>
                <div className="journey-line" style={{ marginTop: '16px' }}>
                  <article>
                    <div className="tk-journey-card-head">
                      <div className="journey-icon"><Lightbulb /></div>
                      <span className="journey-num">01</span>
                    </div>
                    <small>DISCOVER</small>
                    <h3>Find the problem</h3>
                    <p>Explore the six problem statements across Agriculture, Medical, and Finance and assemble your team of 2–4 members.</p>
                  </article>
                  <article>
                    <div className="tk-journey-card-head">
                      <div className="journey-icon"><Users /></div>
                      <span className="journey-num">02</span>
                    </div>
                    <small>COLLABORATE</small>
                    <h3>Build your solution</h3>
                    <p>Check in at Guntur on Dec 19 by 9:00 AM IST. The 24-hour sprint kicks off at 11:30 AM.</p>
                  </article>
                  <article>
                    <div className="tk-journey-card-head">
                      <div className="journey-icon"><Workflow /></div>
                      <span className="journey-num">03</span>
                    </div>
                    <small>EVALUATE (12H)</small>
                    <h3>Intermediate evaluation</h3>
                    <p>At 11:30 PM (after 12 hours), mentors evaluate progress and share feedback. Development continues overnight.</p>
                  </article>
                  <article>
                    <div className="tk-journey-card-head">
                      <div className="journey-icon"><Trophy /></div>
                      <span className="journey-num">04</span>
                    </div>
                    <small>SUBMIT (24H)</small>
                    <h3>Final evaluation & awards</h3>
                    <p>At 11:30 AM on Dec 20 (after 24 hours), code freeze, finalist pitches, awards and closing.</p>
                  </article>
                </div>
              </div>

              <div>
                <button
                  className="pill-button dark"
                  onClick={() => setActiveTab('problems')}
                  style={{ padding: '12px 24px', fontSize: '13.5px' }}
                >
                  Explore Problem Statements <ArrowRight size={16} />
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: PROBLEM STATEMENTS (TWO-STEP CLEAN LAYOUT) */}
          {activeTab === 'problems' && (
            <div id="panel-problems" role="tabpanel" aria-labelledby="tab-problems" className="tk-tab-panel">
              <div className="section-heading" style={{ marginBottom: '22px' }}>
                <div>
                  <div className="eyebrow">
                    <i></i> PROBLEM STATEMENTS
                  </div>
                  <h2>
                    Select a domain.<br />
                    <em>Explore challenges.</em>
                  </h2>
                </div>
                <p>
                  Choose one of the three competition domains below to view its two official problem statements.
                </p>
              </div>

              {/* Step 1: Three domain selection buttons in one horizontal row */}
              <div className="tk-ps-domains" role="tablist" aria-label="Challenge Domains">
                {TRACKS_DATA.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTrack === t.id}
                    className={`tk-ps-domain-btn ${activeTrack === t.id ? 'active' : ''}`}
                    onClick={() => {
                      setActiveTrack(t.id);
                      setExpandedProblemId(null);
                    }}
                  >
                    {t.icon}
                    <span>{t.name}</span>
                  </button>
                ))}
              </div>

              {/* Step 2: Selected domain heading */}
              <h3 className="tk-ps-heading">
                {selectedTrackData.name} Problem Statements
              </h3>

              {/* Step 3: Clean vertically stacked list of 2 problem statement cards */}
              <div className="tk-ps-list">
                {selectedTrackData.problems.map((p, index) => {
                  const isExpanded = expandedProblemId === p.id;
                  return (
                    <article
                      key={p.id}
                      className={`tk-ps-card ${isExpanded ? 'expanded' : ''}`}
                    >
                      <div className="tk-ps-card-top">
                        <span className="tk-ps-num">Problem 0{index + 1}</span>
                      </div>
                      <h4 className="tk-ps-title">{p.title}</h4>
                      <p className="tk-ps-desc">{p.concept}</p>

                      <button
                        type="button"
                        className="tk-ps-details-btn"
                        onClick={() => setExpandedProblemId(isExpanded ? null : p.id)}
                      >
                        <span>{isExpanded ? 'Hide Details' : 'View Full Details'}</span>
                        <ChevronDown
                          size={15}
                          style={{ transform: isExpanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s ease' }}
                        />
                      </button>

                      {isExpanded && (
                        <div style={{ marginTop: '18px', paddingTop: '18px', borderTop: '1px solid #f0e9df', display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '13.5px', color: '#374151' }}>
                          <div>
                            <strong style={{ color: '#9d4d32', display: 'block', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.8px' }}>Why It Matters</strong>
                            <p style={{ margin: '4px 0 0', lineHeight: 1.6 }}>{p.whyItMatters}</p>
                          </div>
                          <div>
                            <strong style={{ color: '#071A30', display: 'block', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.8px' }}>Suggested Solution Direction</strong>
                            <p style={{ margin: '4px 0 0', lineHeight: 1.6 }}>{p.solutionDirection}</p>
                          </div>
                          <div style={{ background: '#fff8ed', border: '1px solid #f3dfc4', borderRadius: '10px', padding: '12px 14px' }}>
                            <strong style={{ color: '#9d4d32', display: 'block', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.8px' }}>Target Demo Concept</strong>
                            <p style={{ margin: '4px 0 0', lineHeight: 1.6, color: '#102942' }}>{p.demoConcept}</p>
                          </div>
                          <div style={{ paddingTop: '4px' }}>
                            <button
                              type="button"
                              className="pill-button dark"
                              style={{ padding: '10px 20px', fontSize: '12.5px' }}
                              onClick={() => openRegistration(selectedTrackData.name, p.title)}
                            >
                              Select &amp; Register for {p.title} <ArrowUpRight size={14} />
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 2: TIMELINE */}
          {activeTab === 'timeline' && (
            <div id="panel-timeline" role="tabpanel" aria-labelledby="tab-timeline" className="tk-tab-panel">
              <div className="section-heading" style={{ marginBottom: '20px' }}>
                <div>
                  <div className="eyebrow">
                    <i></i> COMPLETE 24-HOUR SCHEDULE
                  </div>
                  <h2>
                    From kickoff to podium.<br />
                    <em>19–20 December 2026.</em>
                  </h2>
                </div>
                <p>
                  Hackathon begins at 11:30 AM on Day 1. Intermediate evaluation occurs after 12 hours (11:30 PM), and final submission & evaluation takes place after 24 hours (11:30 AM on Day 2).
                </p>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '20px' }}>
                <button
                  className={`pill-button ${activeScheduleDay === 'day1' ? 'dark' : 'outline'}`}
                  style={{ padding: '10px 20px', fontSize: '13px', color: activeScheduleDay === 'day1' ? '#fff' : '#071A30', borderColor: '#071A30' }}
                  onClick={() => setActiveScheduleDay('day1')}
                >
                  Day 1 — Saturday, 19 Dec (09:00 AM – Midnight)
                </button>
                <button
                  className={`pill-button ${activeScheduleDay === 'day2' ? 'dark' : 'outline'}`}
                  style={{ padding: '10px 20px', fontSize: '13px', color: activeScheduleDay === 'day2' ? '#fff' : '#071A30', borderColor: '#071A30' }}
                  onClick={() => setActiveScheduleDay('day2')}
                >
                  Day 2 — Sunday, 20 Dec (Midnight – 03:00 PM)
                </button>
              </div>

              <div style={{ background: '#FFFDF9', border: '1px solid #EADDCF', borderRadius: '16px', overflow: 'hidden' }}>
                {(activeScheduleDay === 'day1' ? SCHEDULE_DAY1 : SCHEDULE_DAY2).map((item, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'space-between',
                      gap: '8px',
                      padding: '14px 20px',
                      borderBottom: '1px solid #f0e9df',
                      background: item.isMilestone ? '#fff8ed' : 'transparent',
                      fontWeight: item.isMilestone ? 700 : 500,
                    }}
                  >
                    <span style={{ color: '#071A30', minWidth: '175px', fontFamily: "'DM Sans', sans-serif", fontVariantNumeric: 'tabular-nums', fontSize: '13.5px', fontWeight: 700, letterSpacing: '-0.01em' }}>
                      {item.time}
                    </span>
                    <span style={{ color: item.isMilestone ? '#9d4d32' : '#1F2937', flex: '1 1 260px', fontFamily: "'DM Sans', sans-serif", fontSize: '14px', fontWeight: item.isMilestone ? 700 : 500, lineHeight: 1.5 }}>
                      {item.act}
                    </span>
                    {item.isMilestone && (
                      <span style={{ color: '#9d4d32', background: '#FAF0E4', border: '1px solid #EADDCF', padding: '2px 10px', borderRadius: '9999px', fontSize: '10.5px', textTransform: 'uppercase', letterSpacing: '0.8px', fontWeight: 800, alignSelf: 'center' }}>
                        Milestone
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: SUBMISSION */}
          {activeTab === 'submission' && (
            <div id="panel-submission" role="tabpanel" aria-labelledby="tab-submission" className="tk-tab-panel">
              <div className="section-heading" style={{ marginBottom: '22px' }}>
                <div>
                  <div className="eyebrow">
                    <i></i> SUBMISSION INSTRUCTIONS
                  </div>
                  <h2>
                    Prepare your final.<br />
                    <em>Project submission.</em>
                  </h2>
                </div>
                <p>
                  All final submissions must be locked before the 24-hour code freeze on Sunday, 20 December 2026 at 11:30 AM IST.
                </p>
              </div>

              <div className="journey-line" style={{ marginTop: '12px' }}>
                <article>
                  <div className="tk-journey-card-head">
                    <div className="journey-icon"><Code2 /></div>
                    <span className="journey-num">01</span>
                  </div>
                  <small>CODE REPOSITORY</small>
                  <h3>GitHub Repository Link</h3>
                  <p>Provide a valid public (or judge-accessible) GitHub repository containing all source code written during the 24-hour sprint with a clear README.</p>
                </article>
                <article>
                  <div className="tk-journey-card-head">
                    <div className="journey-icon"><Globe /></div>
                    <span className="journey-num">02</span>
                  </div>
                  <small>LIVE PROTOTYPE</small>
                  <h3>Working Demo Link</h3>
                  <p>Include a deployed demo URL or local runnable demonstration setup showcasing the working solution for live jury evaluation.</p>
                </article>
                <article>
                  <div className="tk-journey-card-head">
                    <div className="journey-icon"><FileText /></div>
                    <span className="journey-num">03</span>
                  </div>
                  <small>PROJECT DETAILS</small>
                  <h3>Domain & Problem Brief</h3>
                  <p>State your team name, member list, selected domain (Agriculture, Medical, or Finance), problem statement, and architecture summary.</p>
                </article>
                <article>
                  <div className="tk-journey-card-head">
                    <div className="journey-icon"><Timer /></div>
                    <span className="journey-num">04</span>
                  </div>
                  <small>DEADLINE</small>
                  <h3>11:00–11:30 AM (Day 2)</h3>
                  <p>Final code freeze occurs strictly at 11:30 AM on 20 December 2026, followed immediately by finalist presentations on stage.</p>
                </article>
              </div>
            </div>
          )}

          {/* TAB 4: PRIZES */}
          {activeTab === 'prizes' && (
            <div id="panel-prizes" role="tabpanel" aria-labelledby="tab-prizes" className="tk-tab-panel">
              <div className="section-heading" style={{ marginBottom: '22px' }}>
                <div>
                  <div className="eyebrow">
                    <i></i> REWARDS & RECOGNITION
                  </div>
                  <h2>
                    Total Prize Pool:<br />
                    <em><span className="rupee">₹</span>1,00,000.</em>
                  </h2>
                </div>
                <p>
                  Merit-based cash prizes for the top three teams, plus participation certificates and hackathon merchandise for every participant.
                </p>
              </div>

              <div className="tk-overview-summary" style={{ marginTop: '10px', marginBottom: '24px' }}>
                <div className="tk-overview-stat" style={{ border: '2px solid #f3b76d', background: '#071A30', color: '#fff' }}>
                  <small style={{ color: '#f3b76d' }}>FIRST PRIZE</small>
                  <b style={{ color: '#fff', fontSize: '26px' }}><span className="rupee">₹</span>50,000</b>
                </div>
                <div className="tk-overview-stat">
                  <small>SECOND PRIZE</small>
                  <b style={{ fontSize: '24px' }}><span className="rupee">₹</span>30,000</b>
                </div>
                <div className="tk-overview-stat">
                  <small>THIRD PRIZE</small>
                  <b style={{ fontSize: '24px' }}><span className="rupee">₹</span>20,000</b>
                </div>
              </div>

              <div style={{ background: '#071A30', color: '#fff', borderRadius: '16px', padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ fontSize: '11px', fontWeight: 800, letterSpacing: '1.2px', color: '#f3b76d', textTransform: 'uppercase' }}>
                  FOR EVERY PARTICIPANT
                </div>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                  <Award size={20} color="#f3b76d" style={{ flexShrink: 0, marginTop: '2px' }} />
                  <div>
                    <b style={{ fontSize: '14px', display: 'block' }}>Participation Certificate</b>
                    <span style={{ fontSize: '13px', color: '#cbd6e0' }}>Every participant receives an official participation certificate upon completing the hackathon.</span>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                  <Gift size={20} color="#f3b76d" style={{ flexShrink: 0, marginTop: '2px' }} />
                  <div>
                    <b style={{ fontSize: '14px', display: 'block' }}>Hackathon Merchandise</b>
                    <span style={{ fontSize: '13px', color: '#cbd6e0' }}>Every participant receives official Teklozy Hackathon merchandise on-site at check-in.</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: RULES */}
          {activeTab === 'rules' && (
            <div id="panel-rules" role="tabpanel" aria-labelledby="tab-rules" className="tk-tab-panel">
              <div className="section-heading" style={{ marginBottom: '22px' }}>
                <div>
                  <div className="eyebrow">
                    <i></i> OFFICIAL GUIDELINES
                  </div>
                  <h2>
                    Hackathon rules<br />
                    <em>&amp; expectations.</em>
                  </h2>
                </div>
                <p>
                  Clear guidelines governing eligibility, offline attendance, code originality, and evaluation criteria.
                </p>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {RULES_LIST.map((r, i) => (
                  <div
                    key={r.title}
                    style={{
                      background: '#FFFDF9',
                      border: '1px solid #EADDCF',
                      borderRadius: '14px',
                      padding: '18px 20px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
                      <span style={{ fontSize: '11px', fontWeight: 800, color: '#9d4d32', background: '#FAF0E4', padding: '2px 8px', borderRadius: '9999px' }}>
                        0{i + 1}
                      </span>
                      <h3 style={{ margin: 0, fontFamily: 'Playfair Display, serif', fontSize: '18px', color: '#071A30' }}>{r.title}</h3>
                    </div>
                    <p style={{ margin: 0, fontSize: '13.5px', color: '#55595f', lineHeight: 1.6 }}>{r.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 6: FAQ */}
          {activeTab === 'faq' && (
            <div id="panel-faq" role="tabpanel" aria-labelledby="tab-faq" className="tk-tab-panel">
              <div className="section-heading" style={{ marginBottom: '22px' }}>
                <div>
                  <div className="eyebrow">
                    <i></i> GOOD TO KNOW
                  </div>
                  <h2>
                    Frequently asked<br />
                    <em>questions.</em>
                  </h2>
                </div>
                <p>Everything you need to know before arriving at Chalapathi Institute, Guntur.</p>
              </div>

              <div className="faq-list">
                {FAQS_DATA.map(([q, a], i) => (
                  <article className={openFaq === i ? 'faq-item opened' : 'faq-item'} key={q}>
                    <button onClick={() => setOpenFaq(openFaq === i ? -1 : i)}>
                      <span>{q}</span>
                      <ChevronDown />
                    </button>
                    {openFaq === i && <p style={{ whiteSpace: 'pre-line' }}>{a}</p>}
                  </article>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT-SIDE STICKY EVENT INFORMATION PANEL */}
        <aside className="event-sidebar" aria-label="Hackathon registration information">
          <div className="sidebar-countdown-head">
            <span>REGISTRATION & EVENT INFO</span>
            <h3>
              The event is<br />
              <em>getting closer.</em>
            </h3>
          </div>
          <div className="sidebar-countdown">
            <span className="sidebar-label">Countdown to opening</span>
            <Countdown />
          </div>
          <button className="sidebar-register" onClick={() => openRegistration()}>
            Register for Hackathon <ArrowUpRight size={17} />
          </button>
          <div className="sidebar-stat">
            <span>Event dates</span>
            <b>19–20 December 2026</b>
          </div>
          <div className="sidebar-stat">
            <span>Duration</span>
            <b>24 hours</b>
          </div>
          <div className="sidebar-stat">
            <span>Format</span>
            <b>Offline only</b>
          </div>
          <div className="sidebar-stat">
            <span>Team size</span>
            <b>2–4 members</b>
          </div>
          <div className="sidebar-stat">
            <span>Entry fee</span>
            <b><span className="tk-price"><span className="rupee">₹</span>150</span> / participant</b>
          </div>
          <div className="sidebar-stat">
            <span>Location</span>
            <b style={{ textAlign: 'right' }}>Chalapathi Institute, Guntur</b>
          </div>
          <div className="sidebar-fee-breakdown">
            <span>2 members – <b className="tk-price"><span className="rupee">₹</span>300</b></span>
            <span>3 members – <b className="tk-price"><span className="rupee">₹</span>450</b></span>
            <span>4 members – <b className="tk-price"><span className="rupee">₹</span>600</b></span>
          </div>
          <div className="sidebar-note">
            <ShieldCheck size={16} />
            <span>Dynamic calculation at <span className="tk-price"><span className="rupee">₹</span>150</span> per participant.{' '}
              {checkoutConfig?.checkoutAvailable ? 'Secure Cashfree checkout.' : 'Online payment is not open yet; you can save your team now.'}</span>
          </div>
        </aside>
      </section>

      {/* EXISTING VENUE AND MAP SECTION (PRESERVED 100% IDENTICALLY) */}
      <section className="section-wrap reveal" id="venue">
        <div className="section-heading">
          <div>
            <div className="eyebrow">
              <i></i> OFFLINE VENUE
            </div>
            <h2>
              Venue & Arrival Information.<br />
              <em>Chalapathi Institute of Engineering and Technology.</em>
            </h2>
          </div>
          <p>
            All participants must report in person on Saturday, 19 December 2026 by 9:00 AM IST.
          </p>
        </div>

        <div className="tk-venue-card">
          <div className="tk-venue-map-wrap">
            <iframe
              title="Chalapathi Institute of Engineering and Technology Map"
              src="https://maps.google.com/maps?q=Chalapathi+Institute+of+Engineering+and+Technology,+Guntur&ll=16.3703827,80.4359082&z=16&output=embed"
              style={{ width: '100%', height: '100%', border: 0 }}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
            <div style={{ position: 'absolute', top: '14px', right: '14px', background: 'rgba(255,255,255,0.95)', padding: '6px 14px', borderRadius: '8px', fontSize: '12px', fontWeight: 700, color: '#071A30', boxShadow: '0 2px 10px rgba(0,0,0,0.1)' }}>
              Guntur, Andhra Pradesh
            </div>
          </div>
          <div style={{ padding: '24px', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '16px' }}>
            <div>
              <small style={{ fontSize: '11px', fontWeight: 800, color: '#9d4d32', letterSpacing: '1px' }}>CONFIRMED DESTINATION</small>
              <h3 style={{ margin: '4px 0', fontSize: '20px', color: '#071A30', fontFamily: 'Playfair Display, serif' }}>Chalapathi Institute of Engineering and Technology</h3>
              <p style={{ margin: 0, fontSize: '13px', color: '#666' }}>Chalapathi Nagar, Lam, Guntur – 522034, Andhra Pradesh, India.</p>
              <small style={{ color: '#888', display: 'block', marginTop: '4px' }}>Reporting Time: <b>Saturday, 19 December 2026 • 9:00 AM IST</b></small>
            </div>
            <a
              href="https://www.google.com/maps/search/?api=1&query=Chalapathi+Institute+of+Engineering+and+Technology,+Lam,+Guntur"
              target="_blank"
              rel="noopener noreferrer"
              className="pill-button dark"
              style={{ padding: '12px 22px', fontSize: '13px' }}
            >
              <Navigation size={16} /> Open in Google Maps <ArrowUpRight size={14} />
            </a>
          </div>
        </div>
      </section>

      {/* REGISTRATION MODAL (PRESERVED EXACTLY AS IT IS) */}
      {regOpen && (
        <div className="registration-backdrop" onClick={closeRegistrationModal}>
          <div className="registration-modal" onClick={(e) => e.stopPropagation()}>
            <button className="registration-close" onClick={closeRegistrationModal}>
              <X />
            </button>

            {!regDone ? (
              <>
                <div className="registration-head">
                  <div className="eyebrow">
                    <i></i> TEKLOZY HACKATHON 2026
                  </div>
                  <h2>
                    {step === 0
                      ? 'Team Leader details.'
                      : step === 1
                      ? 'Squad & Member details.'
                      : 'Review & payment.'}
                  </h2>
                  <p>19–20 December 2026 · Offline in Guntur · 24-hour build sprint</p>
                </div>

                <div className="stepper">
                  {['Team Leader', 'Squad Members', 'Payment'].map((x, i) => (
                    <div className={step >= i ? 'step active' : 'step'} key={x}>
                      <span>{i + 1}</span>
                      <small>{x}</small>
                    </div>
                  ))}
                </div>

                <div className="registration-layout">
                  <div className="registration-stage">
                    {formError && (
                      <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', padding: '10px 14px', borderRadius: '10px', fontSize: '12.5px', fontWeight: 600, marginBottom: '14px' }}>
                        {formError}
                      </div>
                    )}
                    {myRegistration && !isPaid && step === 0 && (
                      <div role="status" style={{ background: '#F3F4F6', border: '1px solid #E5E7EB', color: '#374151', padding: '10px 14px', borderRadius: '10px', fontSize: '12.5px', marginBottom: '14px' }}>
                        You saved team <b>{myRegistration.teamName}</b> (reference {myRegistration.reference}).{' '}
                        {checkoutAvailable ? 'Payment is awaited' : 'Payment is not available yet'}; your place is <b>not confirmed</b>.
                        Re-enter and save your details below to change them{detailsLocked ? ' (locked while a payment is open)' : ''}.
                      </div>
                    )}
                    {signedIn === false && step === 0 && (
                      <div role="status" style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', color: '#1E3A8A', padding: '10px 14px', borderRadius: '10px', fontSize: '12.5px', marginBottom: '14px', display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <span>The team leader needs to sign in to register and pay. Sign in first so your details are not lost.</span>
                        <button type="button" className="pill-button dark" style={{ padding: '8px 14px', fontSize: '12px' }} onClick={goToSignIn}>
                          Sign in <ArrowUpRight size={14} />
                        </button>
                      </div>
                    )}
                    {/* STEP 0: TEAM LEADER DETAILS */}
                    {step === 0 && (
                      <>
                        <div className="stage-intro">
                          <span className="stage-index">01</span>
                          <div>
                            <h3>Team Leader details</h3>
                            <p>Primary point of contact for official sprint communication.</p>
                          </div>
                        </div>
                        <div className="registration-fields">
                          <label>
                            Full name *
                            <input
                              value={reg.name}
                              onChange={(e) => updateReg('name', e.target.value)}
                              placeholder="e.g. Priyanshu Roy"
                              required
                            />
                          </label>
                          <label>
                            Email address *
                            <input
                              type="email"
                              value={accountEmail || reg.email}
                              onChange={(e) => updateReg('email', e.target.value)}
                              placeholder="leader@college.edu"
                              readOnly={Boolean(accountEmail)}
                              aria-describedby="leader-email-note"
                              required
                            />
                            {accountEmail && (
                              <small id="leader-email-note" style={{ display: 'block', fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                                The team leader is the signed-in account; this e-mail receives all event updates.
                              </small>
                            )}
                          </label>
                          <label>
                            Phone number *
                            <input
                              value={reg.phone}
                              onChange={(e) => updateReg('phone', e.target.value)}
                              placeholder="+91 98765 43210"
                              required
                            />
                          </label>
                          <label>
                            College / Institution *
                            <input
                              value={reg.college}
                              onChange={(e) => updateReg('college', e.target.value)}
                              placeholder="Your college or institution"
                              required
                            />
                          </label>
                          <label>
                            Department / Branch *
                            <input
                              value={reg.department}
                              onChange={(e) => updateReg('department', e.target.value)}
                              placeholder="e.g. Computer Science"
                              required
                            />
                          </label>
                          <label>
                            Year of study *
                            <select value={reg.year} onChange={(e) => updateReg('year', e.target.value)}>
                              <option value="1st Year">1st Year</option>
                              <option value="2nd Year">2nd Year</option>
                              <option value="3rd Year">3rd Year</option>
                              <option value="4th Year">4th Year</option>
                              <option value="Postgraduate / Alumni">Postgraduate / Alumni</option>
                            </select>
                          </label>
                          <label>
                            GitHub profile URL
                            <input
                              value={reg.github}
                              onChange={(e) => updateReg('github', e.target.value)}
                              placeholder="https://github.com/username"
                            />
                          </label>
                          <label>
                            LinkedIn profile URL
                            <input
                              value={reg.linkedin}
                              onChange={(e) => updateReg('linkedin', e.target.value)}
                              placeholder="https://linkedin.com/in/username"
                            />
                          </label>
                        </div>
                      </>
                    )}

                    {/* STEP 1: SQUAD & ADDITIONAL PARTICIPANTS */}
                    {step === 1 && (
                      <>
                        <div className="stage-intro">
                          <span className="stage-index">02</span>
                          <div>
                            <h3>Squad & Member details</h3>
                            <p>Select challenge and enter details for all additional squad members.</p>
                          </div>
                        </div>
                        <div className="registration-fields">
                          <label>
                            Team name *
                            <input
                              value={reg.teamName}
                              onChange={(e) => updateReg('teamName', e.target.value)}
                              placeholder="e.g. Neural Builders"
                              required
                            />
                          </label>
                          <label>
                            Team size (2–4 members) *
                            <select
                              value={reg.teamSize}
                              onChange={(e) => updateReg('teamSize', Number(e.target.value))}
                            >
                              <option value={2}>2 members – ₹300</option>
                              <option value={3}>3 members – ₹450</option>
                              <option value={4}>4 members – ₹600</option>
                            </select>
                          </label>
                          <label>
                            Challenge track *
                            <select
                              value={reg.track}
                              onChange={(e) => {
                                const newTrack = e.target.value;
                                updateReg('track', newTrack);
                                const trackData = TRACKS_DATA.find((t) => t.name === newTrack);
                                if (trackData && trackData.problems.length > 0) {
                                  updateReg('problem', trackData.problems[0].title);
                                }
                              }}
                            >
                              <option value="Agriculture">Agriculture</option>
                              <option value="Medical">Medical</option>
                              <option value="Finance">Finance</option>
                            </select>
                          </label>
                          <label>
                            Problem statement *
                            <select
                              value={reg.problem}
                              onChange={(e) => updateReg('problem', e.target.value)}
                            >
                              {TRACKS_DATA.find((t) => t.name === reg.track)?.problems.map((p) => (
                                <option key={p.title} value={p.title}>
                                  {p.title} — {p.concept.slice(0, 65)}...
                                </option>
                              ))}
                            </select>
                          </label>
                          {(() => {
                            const activeProb = TRACKS_DATA.find((t) => t.name === reg.track)?.problems.find((p) => p.title === reg.problem);
                            if (!activeProb) return null;
                            return (
                              <div className="full-field" style={{ background: '#fff8ed', border: '1px solid #f3dfc4', borderRadius: '10px', padding: '12px 14px', fontSize: '12.5px', color: '#102942', lineHeight: 1.5 }}>
                                <strong style={{ color: '#9d4d32', display: 'block', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.6px', marginBottom: '3px' }}>
                                  Selected Statement: {activeProb.title}
                                </strong>
                                {activeProb.concept}
                              </div>
                            );
                          })()}

                          {/* Dynamic additional member fields */}
                          {Array.from({ length: reg.teamSize - 1 }).map((_, idx) => (
                            <div
                              key={idx}
                              className="full-field"
                              style={{
                                background: '#fcf8f2',
                                border: '1px solid #ebdccb',
                                borderRadius: '12px',
                                padding: '14px',
                                marginTop: '10px',
                              }}
                            >
                              <b style={{ color: '#071A30', display: 'block', marginBottom: '8px', fontSize: '13px' }}>
                                Member {idx + 2} Details *
                              </b>
                              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px' }}>
                                <input
                                  placeholder="Full Name *"
                                  value={additionalMembers[idx].name}
                                  onChange={(e) => updateMember(idx, 'name', e.target.value)}
                                  required
                                />
                                <input
                                  type="email"
                                  placeholder="Email Address *"
                                  value={additionalMembers[idx].email}
                                  onChange={(e) => updateMember(idx, 'email', e.target.value)}
                                  required
                                />
                                <input
                                  placeholder="Phone Number *"
                                  value={additionalMembers[idx].phone}
                                  onChange={(e) => updateMember(idx, 'phone', e.target.value)}
                                  required
                                />
                                <input
                                  placeholder="College Name *"
                                  value={additionalMembers[idx].college}
                                  onChange={(e) => updateMember(idx, 'college', e.target.value)}
                                  required
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    )}

                    {/* STEP 2: REVIEW & PAYMENT */}
                    {step === 2 && (
                      <>
                        <div className="stage-intro">
                          <span className="stage-index">03</span>
                          <div>
                            <h3>Review your registration</h3>
                            <p>Check your details and confirm the amount before continuing.</p>
                          </div>
                        </div>
                        <div className="payment-review">
                          <div className="review-line">
                            <span>Team Leader</span>
                            <b>{reg.name || '—'} ({reg.email})</b>
                          </div>
                          <div className="review-line">
                            <span>College</span>
                            <b>{reg.college || '—'}</b>
                          </div>
                          <div className="review-line">
                            <span>Squad</span>
                            <b>{reg.teamName} · {reg.teamSize} members</b>
                          </div>
                          <div className="review-line">
                            <span>Challenge</span>
                            <b>{reg.problem} ({reg.track})</b>
                          </div>
                          <div className="review-line">
                            <span>Venue</span>
                            <b>Chalapathi Institute, Guntur</b>
                          </div>

                          <div className="fee-breakdown">
                            <div>
                              <span>Registration Fee ({formatInr(feePerParticipantMinor)} × {reg.teamSize})</span>
                              <b><span className="rupee">₹</span>{totalFee}</b>
                            </div>
                            <div>
                              <span>Venue, Meals & Merchandise</span>
                              <b>Included (<span className="rupee">₹</span>0)</b>
                            </div>
                            <div className="fee-total">
                              <span>Total payable</span>
                              <strong><span className="rupee">₹</span>{totalFee}</strong>
                            </div>
                          </div>

                          <p className="tk-pay-basis" style={{ fontSize: '12.5px', color: '#4b5563', margin: '10px 0 0', lineHeight: 1.5 }}>
                            <b>One payment per team.</b> The team leader pays once for all {reg.teamSize} participants.
                            Your place is confirmed only after Cashfree confirms the payment to our server.
                            {checkoutConfig?.taxNote ? ` ${checkoutConfig.taxNote}` : ''}
                          </p>

                          {detailsLocked && myRegistration && (
                            <div className="tk-pay-notice" role="status" style={{ marginTop: '12px', background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E', padding: '10px 14px', borderRadius: '10px', fontSize: '12.5px' }}>
                              A payment is already open for registration <b>{myRegistration.reference}</b>
                              {' '}({formatInr(myRegistration.amountMinor)}). Continue below to complete it, or{' '}
                              <a href={`#hackathon-payment?order_id=${encodeURIComponent(myRegistration.attempt?.orderId ?? '')}`}>check its status</a>.
                            </div>
                          )}

                          {signedIn === false && (
                            <div className="tk-pay-notice" role="status" style={{ marginTop: '12px', background: '#EFF6FF', border: '1px solid #BFDBFE', color: '#1E3A8A', padding: '10px 14px', borderRadius: '10px', fontSize: '12.5px', display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                              <span>Sign in as the team leader to save your registration and pay.</span>
                              <button type="button" className="pill-button dark" style={{ padding: '8px 14px', fontSize: '12px' }} onClick={goToSignIn}>
                                Sign in <ArrowUpRight size={14} />
                              </button>
                            </div>
                          )}

                          {checkoutAvailable && checkoutConfig?.refundPolicyUrl ? (
                            <div style={{ marginTop: '12px', display: 'grid', gap: '8px' }}>
                              <label className="tk-pay-terms" style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', fontSize: '12.5px', color: '#1f2937', cursor: 'pointer' }}>
                                <input
                                  type="checkbox"
                                  checked={termsChecked}
                                  onChange={(e) => setTermsChecked(e.target.checked)}
                                  style={{ marginTop: '3px', width: '16px', height: '16px' }}
                                />
                                <span>
                                  I have read and accept the{' '}
                                  <a href="#hackathon-terms" target="_blank" rel="noopener noreferrer">Hackathon Terms &amp; Refund Policy</a>
                                  {checkoutConfig.termsVersion ? ` (version ${checkoutConfig.termsVersion})` : ''}, and my teammates agreed to share their details for this event.
                                </span>
                              </label>
                              <label className="tk-pay-nonrefundable" style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', fontSize: '12.5px', color: '#1f2937', cursor: 'pointer' }}>
                                <input
                                  type="checkbox"
                                  checked={nonRefundableChecked}
                                  onChange={(e) => setNonRefundableChecked(e.target.checked)}
                                  style={{ marginTop: '3px', width: '16px', height: '16px' }}
                                />
                                <span>
                                  I understand that I am paying <b>₹{totalFee}</b> for my whole team and that the fee is <b>non-refundable</b>.
                                </span>
                              </label>
                            </div>
                          ) : (
                            <div className="tk-pay-notice" role="status" style={{ marginTop: '12px', background: '#F3F4F6', border: '1px solid #E5E7EB', color: '#374151', padding: '10px 14px', borderRadius: '10px', fontSize: '12.5px' }}>
                              Payment is not available yet. You can save your team&apos;s details now; your place is <b>not confirmed</b> until payment is available and verified.
                            </div>
                          )}

                          {savedNotice && (
                            <div className="tk-pay-notice" role="status" style={{ marginTop: '12px', background: '#ECFDF5', border: '1px solid #A7F3D0', color: '#065F46', padding: '10px 14px', borderRadius: '10px', fontSize: '12.5px' }}>
                              {savedNotice}
                            </div>
                          )}

                          <div className="secure-note">
                            <ShieldCheck /> Payment happens on Cashfree&apos;s secure hosted page. Card and UPI details never reach Teklozy.
                            {checkoutConfig?.environment === 'SANDBOX' && checkoutAvailable ? ' TEST MODE: no real money is charged.' : ''}
                          </div>
                          <p style={{ fontSize: '11.5px', color: '#6b7280', margin: '8px 0 0' }}>
                            Payment questions?{' '}
                            {supportEmail ? <>Email <a href={`mailto:${supportEmail}`}>{supportEmail}</a></> : 'Use the Contact us form on this site'} with your registration reference.
                          </p>
                        </div>
                      </>
                    )}
                  </div>

                  <aside className="registration-summary">
                    <div className="summary-art">
                      <span>TEKLOZY HACKATHON 2026</span>
                      <b>
                        Build something<br />
                        <em>that matters.</em>
                      </b>
                      <small>19–20 DECEMBER 2026 · OFFLINE</small>
                    </div>
                    <div className="summary-price">
                      <span>SQUAD REGISTRATION</span>
                      <strong><span className="rupee">₹</span>{totalFee}</strong>
                      <small>{formatInr(feePerParticipantMinor)} per participant · one payment per team</small>
                    </div>
                    <div className="summary-includes">
                      <b>Included in your registration</b>
                      <span>
                        <CheckCircle2 /> 24-hour build sprint
                      </span>
                      <span>
                        <CheckCircle2 /> Participation certificate for all members
                      </span>
                      <span>
                        <CheckCircle2 /> Physical merchandise kit
                      </span>
                      <span>
                        <CheckCircle2 /> Full meals & refreshments
                      </span>
                    </div>
                    <div className="summary-payment">
                      <ShieldCheck />
                      <div>
                        <b>{checkoutConfig?.checkoutAvailable ? 'Cashfree Payments' : 'Payment not available yet'}</b>
                        <small>{checkoutConfig?.checkoutAvailable ? 'Hosted checkout · card/UPI details never reach Teklozy' : 'Your place is confirmed only after payment is verified'}</small>
                      </div>
                    </div>
                  </aside>
                </div>

                <div className="registration-actions">
                  {step > 0 && (
                    <button className="back-button" onClick={() => setStep(step - 1)}>
                      Back
                    </button>
                  )}
                  {step < 2 ? (
                    <button
                      className="pill-button dark"
                      onClick={() => {
                        if (step === 0 && !validateStep0()) return;
                        if (step === 1 && !validateStep1()) return;
                        setStep(step + 1);
                      }}
                    >
                      Continue <ArrowRight />
                    </button>
                  ) : (
                    <button
                      className="pill-button dark"
                      disabled={isProcessing || (checkoutAvailable && (!termsChecked || !nonRefundableChecked))}
                      aria-busy={isProcessing}
                      onClick={handleCompleteRegistration}
                    >
                      {isProcessing
                        ? 'Please wait…'
                        : checkoutAvailable
                        ? `Pay ₹${totalFee} securely`
                        : 'Save registration'}{' '}
                      <ArrowUpRight />
                    </button>
                  )}
                </div>

                <div className="registration-foot">
                  <ShieldCheck /> Your registration is confirmed only after payment is verified. Offline pass issued upon confirmation.
                </div>
              </>
            ) : (
              <div className="registration-success">
                <div className="success-icon">
                  <CheckCircle2 />
                </div>
                {isPaid && myRegistration?.registrationStatus === 'Confirmed' ? (
                  <>
                    <div className="eyebrow">
                      <i></i> PAYMENT VERIFIED · REGISTRATION CONFIRMED
                    </div>
                    <h2>
                      You&apos;re on your<br />
                      <em>way to build.</em>
                    </h2>
                    <p>
                      Your team&apos;s registration for Teklozy Hackathon 2026 is confirmed. Reference: <b>{confirmedPassId}</b>. Please present this at Chalapathi Institute, Guntur on Dec 19 at 9:00 AM IST.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="eyebrow">
                      <i></i> PAYMENT RECEIVED · UNDER REVIEW
                    </div>
                    <h2>
                      We have your<br />
                      <em>payment.</em>
                    </h2>
                    <p>
                      Your payment for reference <b>{confirmedPassId}</b> is verified, but your place is not confirmed yet
                      {myRegistration?.registrationStatus === 'Waitlisted' ? ' because the event is full; you are on the waitlist' : ''}.
                      Our team will contact the team leader. Questions:{' '}
                      {supportEmail ? <a href={`mailto:${supportEmail}`}>{supportEmail}</a> : 'use the Contact us form'}.
                    </p>
                  </>
                )}
                <button className="pill-button dark" onClick={closeRegistrationModal}>
                  Done <ArrowUpRight />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* DIALOG POPUP */}
      {dialog && (
        <div className="dialog-backdrop" onClick={() => setDialog('')}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <button className="dialog-close" onClick={() => setDialog('')}>
              <X />
            </button>
            <CheckCircle2 />
            <p>{dialog}</p>
            <button className="pill-button dark" onClick={() => setDialog('')}>
              Got it
            </button>
          </div>
        </div>
      )}

      {/* MOBILE STICKY BOTTOM REGISTRATION BAR */}
      <div className={`tk-mobile-sticky-bar ${showMobileStickyBar ? 'visible' : ''}`} role="region" aria-label="Quick registration">
        <div className="tk-mobile-sticky-info">
          <b><span className="tk-price"><span className="rupee">₹</span>1 Lakh</span> in prizes</b>
          <span>
            {Math.max(0, Math.floor((new Date('2026-12-19T09:00:00+05:30').getTime() - Date.now()) / 86400000))} days left to register
          </span>
        </div>
        <button
          type="button"
          className="tk-mobile-sticky-btn"
          onClick={() => openRegistration()}
        >
          Register <ArrowUpRight size={15} />
        </button>
      </div>
    </div>
  );
};
