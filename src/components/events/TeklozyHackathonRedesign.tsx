import React, { useEffect, useState } from 'react';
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
  Briefcase,
  UserPlus,
  LogIn,
} from 'lucide-react';
import { TeklozyEvent, EventRegistration, TeamMember } from '../../types/events';
import { checkHackathonRegistrationEligibility, registerForEvent, resumePendingHackathonRegistration } from '../../lib/eventsService';
import { openRazorpayCheckout } from '../../lib/razorpayCheckout';
import { getSavedProfile, getValidSession, isSupabaseConfigured } from '../../lib/supabase';
import { HACKATHON_TERMS, HACKATHON_TERMS_VERSION } from '../../lib/hackathonTerms';
import { HackathonPassCard } from './HackathonPassCard';

interface TeklozyHackathonRedesignProps {
  event?: TeklozyEvent;
  registeredEventIds?: string[];
  onOpenMyRegistrations?: () => void;
  onRegisteredSuccess?: (reg: EventRegistration) => void;
  onOpenLogin?: (mode?: 'login' | 'signup') => void;
  onOpenProfile?: () => void;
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
    desc: 'Make clinical care more accessible, connected, and reliable. Tackle hospital insurance friction and end-to-end blood unit traceability.',
    icon: <HeartPulse size={20} />,
    tone: 'health',
    image: '/track-healthcare.jpg',
    challenge: 'How might we predict hospital insurance claim repudiations and ensure end-to-end blood unit safety and traceability?',
    skills: ['Clinical NLP', 'QR / Barcode Traceability', 'Inventory Expiry Alerts', 'FastAPI / React'],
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
        id: 'blood-transfusion-safety',
        title: 'Blood Transfusion Safety and Traceability',
        concept: 'End-to-end blood unit tracking from collection to transfusion with real-time inventory, expiry monitoring, and hospital request coordination.',
        whyItMatters: 'Hospitals and blood banks face difficulties tracking blood units from collection to transfusion, maintaining accurate inventory, monitoring expiry dates, and coordinating blood requests — leading to delays, wastage, and patient safety risks.',
        solutionDirection: 'Build a QR/barcode-driven blood lifecycle tracker with blood-group inventory dashboards, automated FEFO (First-Expired, First-Out) expiry alerts, and urgent hospital-to-blood-bank request matching.',
        demoConcept: 'Live blood bank & hospital portal: Scan a blood bag QR to trace donor-to-bedside history, trigger near-expiry alerts, and fulfill an emergency O-negative hospital request in real time.',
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
    'The registration fee is strictly ₹150 per participant. It is calculated dynamically: 2 members = ₹300, 3 members = ₹450, and 4 members = ₹600. This covers 24-hour venue access, meals, snacks, high-speed Wi-Fi, mentorship, official certificates, and physical merchandise.',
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
    'First prize: ₹25,000 | Second prize: ₹15,000 | Third prize: ₹10,000 (Total prize pool: ₹50,000), plus internship opportunities for top performers. In addition, every participant receives an official participation certificate and physical Teklozy Hackathon merchandise.',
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
  onRegisteredSuccess,
  onOpenLogin,
  onOpenProfile,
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
  const [authGateOpen, setAuthGateOpen] = useState<boolean>(false);
  const [termsAccepted, setTermsAccepted] = useState<boolean>(false);
  const [termsModalOpen, setTermsModalOpen] = useState<boolean>(false);
  const [step, setStep] = useState<number>(0);
  const [regDone, setRegDone] = useState<boolean>(false);
  const [confirmedPassId, setConfirmedPassId] = useState<string>('');
  const [confirmedRegistration, setConfirmedRegistration] = useState<EventRegistration | null>(null);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);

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

  const totalFee = reg.teamSize * 150;

  const openRegistration = async (preselectedTrack?: string, preselectedProblem?: string) => {
    setStep(0);
    setRegDone(false);
    setTermsAccepted(false);
    setFormError('');
    setDialog('');
    if (preselectedTrack) updateReg('track', preselectedTrack);
    if (preselectedProblem) updateReg('problem', preselectedProblem);

    const session = await getValidSession();
    if (!session) {
      setAuthGateOpen(true);
      return;
    }

    const meta = (session.user.user_metadata || {}) as Record<string, string | undefined>;
    const savedProfile = getSavedProfile(session.user.id);
    setReg((prev) => ({
      ...prev,
      name: prev.name || savedProfile.fullName || meta.full_name || '',
      email: session.user.email || '',
      phone: prev.phone || savedProfile.phone || meta.phone || '',
      college: prev.college || savedProfile.college || meta.college || '',
      department: prev.department || savedProfile.branch || meta.branch || '',
      year: savedProfile.year || meta.year || prev.year,
      github: prev.github || savedProfile.githubUrl || meta.github_url || '',
      linkedin: prev.linkedin || savedProfile.linkedinUrl || meta.linkedin_url || '',
    }));
    setRegOpen(true);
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

  // Finish a registration that was paid for but not confirmed (tab closed or
  // connection lost right after paying). Runs once when the page opens.
  useEffect(() => {
    let cancelled = false;
    resumePendingHackathonRegistration()
      .then((confirmed) => {
        if (cancelled || !confirmed) return;
        setConfirmedPassId(confirmed.id);
        setConfirmedRegistration(confirmed);
        setRegDone(true);
        setRegOpen(true);
        onRegisteredSuccess?.(confirmed);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setStep(2);
        setRegDone(false);
        setFormError(err instanceof Error ? err.message : 'We could not confirm your earlier payment yet. Please contact the organisers.');
        setRegOpen(true);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    if (!termsAccepted) {
      setFormError('Please accept the Hackathon Terms & Conditions (including the Non-Refundable Fee Policy) before paying.');
      return;
    }
    setIsProcessing(true);
    setFormError('');
    try {
      const extraCount = reg.teamSize - 1;
      const detailedMembers: TeamMember[] = additionalMembers.slice(0, extraCount).map((m, idx) => ({
        name: m.name.trim(),
        email: m.email.trim(),
        phone: m.phone.trim(),
        college: m.college.trim(),
        department: m.department.trim(),
        year: m.year,
        github: m.github.trim(),
        linkedin: m.linkedin.trim(),
        role: `Member ${idx + 2}`,
      }));

      const session = await getValidSession();
      if (!isSupabaseConfigured) {
        throw new Error('Registration is not available right now. Please try again later.');
      }
      if (!session?.access_token) {
        throw new Error('Authentication required. Please log in with Google, GitHub, or email before paying.');
      }

      // Block already-registered accounts BEFORE opening Razorpay Checkout
      // (the server checks again when it creates the order).
      await checkHackathonRegistrationEligibility();

      const paymentProof = await openRazorpayCheckout({
        teamSize: reg.teamSize,
        accessToken: session?.access_token || '',
        name: 'Teklozy Hackathon 2026',
        description: `${reg.teamName.trim()} (${reg.teamSize} members)`,
        prefill: {
          name: reg.name.trim(),
          email: reg.email.trim(),
          contact: reg.phone.trim(),
        },
        notes: {
          team_name: reg.teamName.trim().slice(0, 60),
          track: reg.track,
        },
      });

      const regResult = await registerForEvent({
        eventId: 'teklozy-hackathon-2026',
        eventTitle: 'Teklozy Hackathon 2026',
        studentId: session?.user?.id,
        fullName: reg.name.trim(),
        email: reg.email.trim(),
        phone: reg.phone.trim(),
        college: reg.college.trim(),
        degree: 'B.Tech / Undergraduate',
        branch: reg.department.trim() || 'Computer Science',
        currentYear: reg.year,
        location: 'Chalapathi Institute of Engineering and Technology, Guntur',
        participationType: 'Team',
        teamName: reg.teamName.trim(),
        teamSize: reg.teamSize,
        teamMembers: detailedMembers,
        preferredDomain: reg.track,
        technicalSkills: TRACKS_DATA.find((t) => t.name === reg.track)?.skills || [],
        experienceLevel: 'Intermediate',
        githubUrl: reg.github.trim() || undefined,
        linkedinUrl: reg.linkedin.trim() || undefined,
        motivation: `Selected Challenge: ${reg.problem} (${reg.track})`,
        challengeTitle: reg.problem,
        paymentAmount: totalFee,
        paymentStatus: 'Pending', // the server sets Paid only after confirming with Razorpay
        orderId: paymentProof.razorpay_order_id,
        paymentTransactionId: paymentProof.razorpay_payment_id,
        razorpay_order_id: paymentProof.razorpay_order_id,
        razorpay_payment_id: paymentProof.razorpay_payment_id,
        razorpay_signature: paymentProof.razorpay_signature,
        termsAccepted,
        termsVersion: HACKATHON_TERMS_VERSION,
      });

      setConfirmedPassId(regResult.id);
      setConfirmedRegistration(regResult);
      if (onRegisteredSuccess) {
        onRegisteredSuccess(regResult);
      }
      setRegDone(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to complete registration. Please check your details.';
      setFormError(msg);
    } finally {
      setIsProcessing(false);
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
            <div className="tk-hero-prize-pill">
              <Trophy size={20} className="tk-hero-prize-icon" />
              <div className="tk-hero-prize-text">
                <b><span className="tk-price"><span className="rupee">₹</span>50,000</span></b>
                <span>Prize Pool</span>
              </div>
            </div>
            <div className="tk-hero-prize-pill">
              <Briefcase size={20} className="tk-hero-prize-icon" />
              <div className="tk-hero-prize-text">
                <b>Internship Offers</b>
                <span>For Top Performers</span>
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
                    <em><span className="rupee">₹</span>50,000.</em>
                  </h2>
                </div>
                <p>
                  Merit-based cash prizes for the top three teams, internship opportunities for top performers, plus participation certificates and hackathon merchandise for every participant.
                </p>
              </div>

              <div className="tk-overview-summary" style={{ marginTop: '10px', marginBottom: '20px' }}>
                <div className="tk-overview-stat" style={{ border: '2px solid #f3b76d', background: '#071A30', color: '#fff' }}>
                  <small style={{ color: '#f3b76d' }}>FIRST PRIZE</small>
                  <b style={{ color: '#fff', fontSize: '26px' }}><span className="rupee">₹</span>25,000</b>
                </div>
                <div className="tk-overview-stat">
                  <small>SECOND PRIZE</small>
                  <b style={{ fontSize: '24px' }}><span className="rupee">₹</span>15,000</b>
                </div>
                <div className="tk-overview-stat">
                  <small>THIRD PRIZE</small>
                  <b style={{ fontSize: '24px' }}><span className="rupee">₹</span>10,000</b>
                </div>
              </div>

              {/* Attractive Internship Opportunities Spotlight */}
              <div
                style={{
                  background: 'linear-gradient(135deg, #071A30 0%, #0D2D4F 55%, #123962 100%)',
                  border: '2px solid rgba(243, 183, 109, 0.72)',
                  borderRadius: '20px',
                  padding: '26px',
                  marginBottom: '22px',
                  color: '#fff',
                  boxShadow: '0 18px 38px rgba(7, 26, 48, 0.22)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '16px',
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                    <div
                      style={{
                        width: '48px',
                        height: '48px',
                        borderRadius: '14px',
                        background: 'rgba(243, 183, 109, 0.18)',
                        border: '1.5px solid rgba(243, 183, 109, 0.55)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <Briefcase size={24} color="#f3b76d" />
                    </div>
                    <div>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 800, letterSpacing: '1.3px', color: '#f3b76d', textTransform: 'uppercase', marginBottom: '3px' }}>
                        <Sparkles size={13} /> Career Fast-Track • Exclusive Bonus
                      </div>
                      <h3 style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: '#FFFFFF', letterSpacing: '-0.3px' }}>
                        Internship Offers for Top Performers
                      </h3>
                    </div>
                  </div>
                  <span
                    style={{
                      padding: '8px 16px',
                      borderRadius: '9999px',
                      background: 'linear-gradient(90deg, #F3B76D 0%, #F7D098 100%)',
                      color: '#071A30',
                      fontSize: '12px',
                      fontWeight: 800,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    Top Performers Eligible
                  </span>
                </div>

                <p style={{ fontSize: '14px', lineHeight: 1.6, color: '#DCE6F2', margin: 0 }}>
                  Winning squads and standout individual builders earn direct internship opportunities and fast-track engineering interviews with Teklozy and partner product teams.
                </p>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                  {[
                    'Direct Internship Interviews',
                    'Fast-Track Engineering Roles',
                    'Mentor Endorsement & PPO Path',
                  ].map((perk) => (
                    <span
                      key={perk}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '6px 12px',
                        borderRadius: '9999px',
                        background: 'rgba(255, 255, 255, 0.08)',
                        border: '1px solid rgba(243, 183, 109, 0.32)',
                        fontSize: '12px',
                        fontWeight: 600,
                        color: '#F8FAFC',
                      }}
                    >
                      <CheckCircle2 size={13} color="#f3b76d" />
                      {perk}
                    </span>
                  ))}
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

              {/* Official Terms & Non-Refundable Fee Policy */}
              <div style={{ marginTop: '28px', background: '#071A30', color: '#fff', borderRadius: '18px', padding: '24px', border: '1px solid rgba(243, 183, 109, 0.4)' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '14px' }}>
                  <div>
                    <span style={{ fontSize: '11px', fontWeight: 800, letterSpacing: '1.2px', color: '#f3b76d', textTransform: 'uppercase', display: 'block' }}>
                      TERMS &amp; REFUND POLICY · {HACKATHON_TERMS_VERSION}
                    </span>
                    <h3 style={{ margin: '4px 0 0', fontSize: '20px', fontWeight: 800, color: '#fff' }}>
                      Participation, Payment &amp; Non-Refundable Fee Terms
                    </h3>
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {HACKATHON_TERMS.map((section) => (
                    <div key={section.id} style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '12px', padding: '14px 16px' }}>
                      <h4 style={{ margin: '0 0 8px', fontSize: '14px', fontWeight: 800, color: '#F7D098' }}>
                        {section.heading}
                      </h4>
                      <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '13px', color: '#CBD5E1', lineHeight: 1.55 }}>
                        {section.points.map((pt, idx) => (
                          <li key={idx}>{pt}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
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
            <span>Dynamic calculation at <span className="tk-price"><span className="rupee">₹</span>150</span> per participant. Secure Razorpay checkout.</span>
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
                              value={reg.email}
                              readOnly
                              aria-readonly="true"
                              title="The team leader is the signed-in account. To use another e-mail, sign in with that account."
                              placeholder="leader@college.edu"
                              required
                            />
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
                              <span>Registration Fee (<span className="rupee">₹</span>150 × {reg.teamSize})</span>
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

                          <div className="secure-note">
                            <ShieldCheck /> Razorpay Standard Checkout • Only one registration is allowed per account &amp; email • Fees are non-refundable.
                          </div>

                          <label
                            style={{
                              display: 'flex',
                              alignItems: 'flex-start',
                              gap: '10px',
                              marginTop: '12px',
                              padding: '12px 14px',
                              borderRadius: '12px',
                              background: '#FAF0E4',
                              border: '1px solid #EADDCF',
                              fontSize: '12.5px',
                              color: '#071A30',
                              cursor: 'pointer',
                              lineHeight: 1.45,
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={termsAccepted}
                              onChange={(e) => {
                                setTermsAccepted(e.target.checked);
                                setFormError('');
                              }}
                              style={{ marginTop: '2px', width: '16px', height: '16px', flexShrink: 0, accentColor: '#071A30' }}
                            />
                            <span>
                              I accept the{' '}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.preventDefault();
                                  setTermsModalOpen(true);
                                }}
                                style={{ background: 'none', border: 'none', padding: 0, color: '#0088E0', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer' }}
                              >
                                Hackathon Terms &amp; Conditions
                              </button>
                              , including that <strong>registration fees are strictly non-refundable once paid</strong> (except duplicate/wrong-amount charges or event cancellation by Teklozy).
                            </span>
                          </label>
                        </div>
                      </>
                    )}
                  </div>

                  <aside className={`registration-summary summary-step-${step}`}>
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
                      <small><span className="rupee">₹</span>150 per participant</small>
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
                        <b>Razorpay Payments</b>
                        <small>End-to-end encrypted</small>
                      </div>
                    </div>
                  </aside>
                </div>

                {formError && (
                  <div
                    role="alert"
                    style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', padding: '10px 14px', borderRadius: '10px', fontSize: '12.5px', fontWeight: 600, marginTop: '16px' }}
                  >
                    {formError}
                  </div>
                )}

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
                      disabled={isProcessing}
                      onClick={handleCompleteRegistration}
                    >
                      {isProcessing ? `Processing ₹${totalFee}...` : `Pay ₹${totalFee} & Confirm`} <ArrowUpRight />
                    </button>
                  )}
                </div>

                <div
                  className="registration-foot"
                  style={{ fontSize: '13.5px', fontWeight: 600, color: '#071A30' }}
                >
                  <ShieldCheck /> Only one registration is allowed per account &amp; email.
                </div>
              </>
            ) : (
              <div className="registration-success compact-success">
                <div className="success-head">
                  <span className="success-badge"><CheckCircle2 /></span>
                  <div>
                    <h2>You&apos;re in!</h2>
                    <span className="success-sub">Registration verified &middot; {confirmedPassId}</span>
                  </div>
                </div>

                {confirmedRegistration && (
                  <HackathonPassCard
                    registration={confirmedRegistration}
                    compact
                    actionsOnTop
                    extraActions={
                      <button
                        type="button"
                        className="tk-cred-primary-action"
                        onClick={() => {
                          closeRegistrationModal();
                          if (typeof window !== 'undefined') {
                            window.location.hash = '#passes';
                          } else if (onOpenProfile) {
                            onOpenProfile();
                          }
                        }}
                      >
                        <ArrowUpRight size={14} /> My Passes
                      </button>
                    }
                  />
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ACCOUNT REQUIRED POPUP BEFORE REGISTRATION */}
      {authGateOpen && (
        <div className="dialog-backdrop" onClick={() => setAuthGateOpen(false)}>
          <div className="dialog" style={{ maxWidth: '460px', textAlign: 'left', padding: '28px' }} onClick={(e) => e.stopPropagation()}>
            <button className="dialog-close" onClick={() => setAuthGateOpen(false)} aria-label="Close">
              <X />
            </button>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '6px 12px', borderRadius: '9999px', background: '#E3F1FB', color: '#0B4F85', fontSize: '11px', fontWeight: 800, letterSpacing: '0.7px', textTransform: 'uppercase', marginBottom: '12px' }}>
              <ShieldCheck size={14} /> Account Required
            </div>
            <h3 style={{ fontSize: '22px', fontWeight: 800, color: '#071A30', margin: '0 0 8px', lineHeight: 1.2 }}>
              Create an account to register
            </h3>
            <p style={{ fontSize: '13.5px', lineHeight: 1.55, color: '#475569', margin: '0 0 20px' }}>
              Before registering for Teklozy Hackathon 2026, please create a student account or log in. Your unique Pass ID, QR entry pass, and team details will be saved directly to your Profile.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <button
                type="button"
                className="pill-button dark"
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={() => {
                  setAuthGateOpen(false);
                  if (typeof window !== 'undefined') {
                    window.sessionStorage.setItem('teklozy_post_auth_return', 'hackathon');
                  }
                  if (onOpenLogin) {
                    onOpenLogin('signup');
                  } else if (typeof window !== 'undefined') {
                    window.location.hash = '#login?mode=signup';
                  }
                }}
              >
                <UserPlus size={16} /> Create Student Account (Sign Up)
              </button>
              <button
                type="button"
                className="back-button"
                style={{ width: '100%', justifyContent: 'center', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                onClick={() => {
                  setAuthGateOpen(false);
                  if (typeof window !== 'undefined') {
                    window.sessionStorage.setItem('teklozy_post_auth_return', 'hackathon');
                  }
                  if (onOpenLogin) {
                    onOpenLogin('login');
                  } else if (typeof window !== 'undefined') {
                    window.location.hash = '#login';
                  }
                }}
              >
                <LogIn size={16} /> Already have an account? Log In
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TERMS & REFUND POLICY MODAL */}
      {termsModalOpen && (
        <div className="dialog-backdrop" onClick={() => setTermsModalOpen(false)}>
          <div
            className="dialog"
            style={{ maxWidth: '640px', maxHeight: '82vh', overflowY: 'auto', textAlign: 'left', padding: '28px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button className="dialog-close" onClick={() => setTermsModalOpen(false)} aria-label="Close">
              <X />
            </button>
            <span style={{ fontSize: '11px', fontWeight: 800, letterSpacing: '1px', textTransform: 'uppercase', color: '#0088E0' }}>
              Teklozy Hackathon 2026 · {HACKATHON_TERMS_VERSION}
            </span>
            <h3 style={{ margin: '4px 0 14px', fontSize: '22px', fontWeight: 800, color: '#071A30' }}>
              Terms, Payment &amp; Non-Refundable Fee Policy
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {HACKATHON_TERMS.map((section) => (
                <div key={section.id} style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '12px 14px' }}>
                  <h4 style={{ margin: '0 0 6px', fontSize: '13.5px', fontWeight: 800, color: '#071A30' }}>
                    {section.heading}
                  </h4>
                  <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12.5px', color: '#475569', lineHeight: 1.5, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {section.points.map((pt, idx) => (
                      <li key={idx}>{pt}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div style={{ marginTop: '18px', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                className="pill-button dark"
                onClick={() => {
                  setTermsAccepted(true);
                  setTermsModalOpen(false);
                }}
              >
                Accept &amp; Continue
              </button>
            </div>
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
          <b><span className="tk-price"><span className="rupee">₹</span>50,000</span> in prizes</b>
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
