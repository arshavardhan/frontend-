// Public policy texts (drafts for Indian legal review).
//
// Markers inside strings:
//   {{operatorKey}}   -> a value from OPERATOR (src/legal/operator.ts); shown as a
//                        "[to be confirmed: …]" marker while null.
//   {{tbc:text}}      -> a business decision not yet made; always shown as a marker.
//
// The version strings must match rows in public.policy_documents. When a text
// changes, bump the version, classify the change (editorial / material /
// new_purpose) and publish it with publish_policy_version() — see
// docs/privacy/POLICY_VERSIONING.md.

export type PolicySlug = 'terms' | 'privacy' | 'community_guidelines' | 'cookies' | 'grievance' | 'privacy_rights' | 'children';

export type Block =
  | string
  | { list: string[] }
  | { table: { head: string[]; rows: string[][] } }
  | { note: string };

export interface PolicySection {
  id: string;
  heading: string;
  blocks: Block[];
}

export interface PolicyDocument {
  slug: PolicySlug;
  hash: string;
  title: string;
  shortTitle: string;
  version: string;
  effectiveDate: string | null;
  summary: string;
  sections: PolicySection[];
}

const VERSION = '1.2.1-draft';

export const TERMS: PolicyDocument = {
  slug: 'terms',
  hash: '#terms',
  title: 'Terms of Use',
  shortTitle: 'Terms',
  version: VERSION,
  effectiveDate: null,
  summary: 'The agreement between you and Teklozy for using the website, club applications, events and the club community.',
  sections: [
    {
      id: 'who',
      heading: '1. Who we are and what these terms cover',
      blocks: [
        'Teklozy is operated by {{legalEntityName}} ({{registrationDetails}}), {{registeredAddress}} ("Teklozy", "we", "us").',
        { note: 'Available now: accounts, club discovery, club applications and memberships, event and hackathon registration, and the privacy and complaint tools. Not available yet: community chat, direct messages, presence and typing indicators, club channels, file sharing and the members\' announcement feed. Parts of this document that describe those features apply only once they launch, and we will publish an updated version before that happens.' },
        'These Terms apply when you visit the Teklozy website, create an account, register for events, apply to student clubs, or (once it is available) use the club community (channels, direct messages, reactions and file sharing). Our Privacy Policy, Community Guidelines, Cookie & Browser Storage Notice and Grievance page form part of these Terms.',
        'If you do not agree to these Terms, please do not create an account or use the community.',
      ],
    },
    {
      id: 'eligibility',
      heading: '2. Who can use Teklozy',
      blocks: [
        'Age requirements are set out in our Notice for Young Users and Parents. {{tbc:Teklozy has not yet decided whether users under 18 will be admitted. Until it does, new applications and community sign-ups are paused.}}',
        'You must give accurate information about yourself, including your date of birth, and keep your sign-in details secure. You are responsible for activity on your account unless it results from our failure to protect it.',
      ],
    },
    {
      id: 'account',
      heading: '3. Your account and username',
      blocks: [
        'You can sign in with e-mail and password, or with Google or GitHub. When you join the community you choose a username. Your username is a public alias shown to other members; it does not make you anonymous to Teklozy. Teklozy staff can link your username to your account where needed to run the service, enforce these Terms, answer complaints or comply with law.',
        'Usernames cannot be changed. We may reclaim or refuse usernames that impersonate others, are offensive, or are reserved.',
      ],
    },
    {
      id: 'content',
      heading: '4. Your content stays yours',
      blocks: [
        'You keep ownership of everything you create and share on Teklozy — your projects, résumé, application answers, messages and files ("your content"). We do not claim ownership of it.',
        'You give Teklozy a limited, non-exclusive, royalty-free permission to store, copy, display and transmit your content only as needed to operate the features you use: for example, to show your message to the members of the channel you posted in, or to let reviewers of the club you applied to read your application. This permission ends when your content is deleted, except for copies we must keep for the reasons explained in the Privacy Policy (for example, evidence for a complaint or a legal obligation).',
        'We do not sell your content or personal data, and we do not use your content or messages to train artificial-intelligence models. If that ever changes, we will ask for your separate, opt-in consent first.',
        'You are responsible for having the rights to what you share. Do not upload other people\'s work, personal information or confidential material without permission.',
      ],
    },
    {
      id: 'rules',
      heading: '5. Rules of conduct',
      blocks: [
        'You must follow the Community Guidelines. In particular, you must not host, display, upload, share or send content that is unlawful or that the Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021 require us to prohibit, including content that is obscene, invades another person\'s privacy (including bodily privacy), is harmful to children, is defamatory, harasses or intimidates on grounds of gender, religion, caste or otherwise, infringes intellectual property, impersonates someone, deceives or misleads about its origin, is synthetically generated to deceive, contains malware, or threatens the unity, integrity, defence, security or sovereignty of India or public order.',
        'You must not try to break, overload, scrape or gain unauthorised access to Teklozy or any other system. Authorised security learning (for example, capture-the-flag exercises run by a club on infrastructure built for that purpose) is welcome and is described in the Community Guidelines.',
      ],
    },
    {
      id: 'moderation',
      heading: '6. Moderation, suspension and appeals',
      blocks: [
        'Club moderators and Teklozy staff may remove content, time out or ban members of a club, restrict accounts, or end access to the community if these Terms or the Community Guidelines are breached, or where the law requires it. Decisions about complaints are made by people, not automatically, except that content reported in the most urgent categories (for example, intimate images shared without consent or child sexual abuse material) may be hidden automatically while a person reviews it.',
        'We do not monitor all content continuously. We act on reports, complaints and lawful orders.',
        'If you disagree with a decision, you can ask us to review it through the Grievance page. If you are not satisfied with our Grievance Officer\'s decision, you may appeal to the Grievance Appellate Committee constituted by the Government of India within 30 days of receiving it (https://gac.gov.in).',
        'We will inform you of our rules and policies at least once every three months, and promptly when they change in a material way.',
      ],
    },
    {
      id: 'paid-events',
      heading: '7. Paid events',
      blocks: [
        'Some events, such as the Teklozy Hackathon, charge a registration fee. Each paid event has its own event terms, shown and accepted before payment. For the Hackathon these are the Hackathon Terms at /#hackathon-terms. If the event terms and these Terms differ on an event matter, the event terms apply.',
        'The fee shown on the payment page is the full amount, inclusive of all applicable taxes. Payments are processed by Cashfree Payments on its hosted checkout; Teklozy never receives your card, UPI or bank details.',
        'A registration is confirmed only after the payment provider confirms the payment to Teklozy. Fees are non-refundable, except as the event terms provide (for example, duplicate or wrong-amount charges, or an event Teklozy cancels).',
      ],
    },
    {
      id: 'service',
      heading: '8. The service',
      blocks: [
        'Teklozy is offered as it is. We work to keep it available and secure, but we cannot promise it will be uninterrupted or error-free. Club membership decisions are made by club reviewers and Teklozy staff and are not guaranteed.',
        'We may change or discontinue features. If we discontinue the community, we will give reasonable notice and a way to export your data where practical.',
      ],
    },
    {
      id: 'liability',
      heading: '9. Liability',
      blocks: [
        'Nothing in these Terms limits liability that cannot be limited under Indian law, including liability for fraud or for our failure to take reasonable security measures. Subject to that, we are not liable for indirect or consequential loss arising from your use of Teklozy. {{tbc:Any monetary cap on liability is to be decided with legal counsel.}}',
      ],
    },
    {
      id: 'ending',
      heading: '10. Ending your use',
      blocks: [
        'You can stop using Teklozy and ask us to delete your account at any time from the Privacy Center. Deletion is explained in our Privacy Rights page.',
      ],
    },
    {
      id: 'changes',
      heading: '11. Changes to these Terms',
      blocks: [
        'Each version of these Terms has a version number and effective date, and earlier versions are kept on record. Editorial changes (such as fixing typos or clarifying wording without changing meaning) take effect when published. For material changes we will tell you in advance and ask you to accept the new Terms before you continue posting in the community.',
      ],
    },
    {
      id: 'law',
      heading: '12. Governing law and contact',
      blocks: [
        'These Terms are governed by the laws of India. {{governingLawAndJurisdiction}}',
        'Questions: {{supportEmail}}. Complaints: see the Grievance page.',
      ],
    },
  ],
};

export const PRIVACY: PolicyDocument = {
  slug: 'privacy',
  hash: '#privacy',
  title: 'Privacy Policy',
  shortTitle: 'Privacy',
  version: VERSION,
  effectiveDate: null,
  summary: 'What personal data Teklozy collects, why, who can see it, where it is processed, how long we keep it and your choices.',
  sections: [
    {
      id: 'summary',
      heading: 'The short version',
      blocks: [{ note: 'Available now: accounts, club discovery, club applications and memberships, event and hackathon registration, and the privacy and complaint tools. Not available yet: community chat, direct messages, presence and typing indicators, club channels, file sharing and the members\' announcement feed. Parts of this document that describe those features apply only once they launch, and we will publish an updated version before that happens.' },{
        list: [
          'We collect what you give us to apply to clubs, register for events, contact us and (once it launches) take part in the community, plus a small amount of technical data needed to run and secure the service.',
          'Community features are not available yet. When they launch, your username will be shown to other members. Your e-mail, phone and application details are not shown to other members. Teklozy staff can link your username to your account.',
          'Channel messages are visible to members of that channel and its moderators. Direct messages are visible to the two participants; staff see one only if it is reported, or through restricted administrator database access. Messages are not end-to-end encrypted.',
          'We do not sell personal data, show ads, use third-party analytics, or train AI models on your data.',
          'Optional uses (résumé upload, programme e-mails) are off unless you switch them on, and you can switch them off at any time.',
          'You can see, correct, export and delete your data from the Privacy Center.',
        ],
      }],
    },
    {
      id: 'controller',
      heading: '1. Who is responsible for your data',
      blocks: [
        '{{legalEntityName}}, {{registeredAddress}}, decides why and how your personal data is processed for Teklozy. Contact for privacy questions: {{privacyContactName}}, {{privacyEmail}}.',
        'This policy is published under the Information Technology Act, 2000 and the Information Technology (Reasonable security practices and procedures and sensitive personal data or information) Rules, 2011, and has been prepared with the Digital Personal Data Protection Act, 2023 and the Digital Personal Data Protection Rules, 2025 in mind, whose main obligations apply from 13 May 2027.',
      ],
    },
    {
      id: 'what',
      heading: '2. What we collect and why',
      blocks: [
        {
          table: {
            head: ['Data', 'Why we use it', 'Required?', 'Who can see it'],
            rows: [
              ['Account: e-mail, password (stored by our authentication provider in hashed form) or Google/GitHub sign-in identifier, name and institution you enter', 'Create and secure your account', 'Required for an account', 'You; Teklozy staff with account administration access'],
              ['Date of birth', 'Apply the eligibility policy (age check)', 'Required to apply or join the community', 'You; privacy officers'],
              ['Club application: contact details, phone, college, course, interests, skills, projects, availability, answers', 'Assess your application and manage membership', 'Required to apply', 'You; reviewers of that club; Teklozy staff who review applications'],
              ['Résumé file (optional)', 'Let reviewers of that application read it', 'Optional — only with your separate consent', 'You; reviewers of that club after an access check that is logged'],
              ['Event registration details, including teammates\' names and contact details you enter', 'Run the event and contact participants', 'Required to register', 'You; Teklozy event staff'],
              ['Contact-form messages', 'Answer your enquiry', 'Required to send a message', 'Teklozy staff'],
              ['Payment records for paid event registrations: order and payment references, amount, currency, status and payment-method type. Card, UPI and bank details are entered on Cashfree\'s page and are not received by Teklozy', 'Confirm and reconcile payments and handle refunds', 'Only if you pay a registration fee online (online payment is not enabled yet)', 'You (status of your own payment); Teklozy event and finance staff'],
              ['Community profile: username, optional display name, avatar colour', 'Identify you to other members', 'Required to join the community', 'Members of clubs you belong to and people you message'],
              ['Messages, replies, reactions, mentions and files you share', 'Deliver them to the channel or person you chose', 'Your choice', 'Members of that channel or conversation; moderators and staff handling reports'],
              ['Read positions, typing and recent-activity signals', 'Show unread counts and who is active', 'Generated when you use the community', 'Read positions: only you. Activity: members of the same channel'],
              ['Blocks, reports, complaints, moderation actions', 'Keep the community safe and handle complaints', 'Generated by use', 'You (your own); moderators and staff handling the case'],
              ['Consent and policy-acceptance records', 'Show what you agreed to and when', 'Generated by use', 'You; privacy officers'],
              ['Nominee details (optional)', 'Let a person you choose exercise your rights if you die or become incapacitated', 'Optional', 'You; privacy officers'],
              ['Technical data: sign-in events and IP addresses recorded by our hosting and authentication providers, error and rate-limit counters', 'Security, abuse prevention and troubleshooting', 'Collected automatically', 'Teklozy engineers with log access; our providers'],
              ['Aggregate performance metrics (message timings, reconnect counts) without any user identifier', 'Keep the community fast and reliable', 'Collected automatically', 'Teklozy engineers'],
            ],
          },
        },
        'We do not collect government identity documents. We do not use device fingerprinting, advertising identifiers or third-party analytics.',
      ],
    },
    {
      id: 'basis',
      heading: '3. Our reasons for processing',
      blocks: [
        'We process personal data with your consent for each specific purpose (club application processing, community participation, résumé review, programme e-mails), and for certain legitimate uses permitted by law, such as complying with legal obligations, responding to lawful orders, and preventing harm.',
        'Three different things are recorded separately: accepting the Terms of Use (our agreement with you), confirming that you have read this Privacy Policy (a record that you were informed — not consent), and your consent to each specific purpose. Optional purposes are never pre-selected and are never a condition of using the rest of Teklozy.',
        {
          table: {
            head: ['If you withdraw consent for…', 'What happens'],
            rows: [
              ['Club application processing', 'Pending applications are withdrawn, application records are deleted and your club memberships end (so community access ends too).'],
              ['Résumé review', 'Your résumé is removed from your applications and the stored file is queued for deletion.'],
              ['Community participation', 'Your community access (reading, posting, presence) is suspended straight away and live connections are cut. Messages you already posted stay until you delete them or your account.'],
              ['Programme e-mails', 'No further programme e-mails are sent.'],
            ],
          },
        },
        'Withdrawal does not affect processing that happened before it, or records we must keep by law (see section 6).',
      ],
    },
    {
      id: 'sharing',
      heading: '4. Service providers and other recipients',
      blocks: [
        'We use these providers to run Teklozy. They process data on our instructions under their contractual terms:',
        {
          table: {
            head: ['Provider', 'What it does', 'Where data is processed'],
            rows: [
              ['Supabase', 'Database, authentication, file storage, real-time messaging, server functions, backups', 'Primary region: {{databaseRegion}}. Supabase states that some processing (for example support, monitoring and certain subprocessors) can occur outside the selected region.'],
              ['Vercel', 'Hosting and delivery of the website', '{{hostingRegion}}'],
              ['Google / GitHub', 'Only if you choose to sign in with them', 'According to their own privacy policies'],
              ['Cashfree Payments', 'Payment processing for event registration fees, only once online payment is enabled', '{{tbc:Cashfree processing location to be confirmed}}'],
              ['E-mail delivery: {{emailProvider}}', 'Sign-in, password-reset and service e-mails', 'To be confirmed'],
            ],
          },
        },
        'We do not promise that your data stays only in India. Where data is processed outside India we rely on the providers\' contractual safeguards, and we will follow any restrictions the Government of India notifies under section 16 of the Digital Personal Data Protection Act, 2023.',
        'We may disclose information to government agencies, courts or law enforcement when required by law or a valid order, after review by an authorised Teklozy officer. We do not sell personal data.',
      ],
    },
    {
      id: 'security',
      heading: '5. How we protect data',
      blocks: [
        'Data is sent over encrypted (HTTPS) connections. Access inside Teklozy is limited by role and enforced by database rules:',
        {
          list: [
            'Club reviewers see applications to their own club. Each time a reviewer opens a résumé, the access is logged.',
            'Club moderators see the channels of their club and reports about them. They do not see your e-mail, phone or application.',
            'Complaint handlers see the complaints assigned to the complaint desk and the preserved evidence; each case they open is logged. Child sexual abuse material is never displayed to them.',
            'Privacy officers handle rights requests, parental-consent verification and legal holds.',
            'A small number of named engineers with database administrator access can technically reach all data in order to operate and repair the service. Changes to staff permissions are recorded in a security log.',
          ],
        },
        'Messages are not end-to-end encrypted. No system is completely secure.',
        'Security incidents are handled under a written procedure: we contain the problem, assess whose data is affected, report qualifying cyber-security incidents to CERT-In within the 6 hours its directions require, and tell affected people and, from May 2027, the Data Protection Board, as the law requires.',
      ],
    },
    {
      id: 'retention',
      heading: '6. How long we keep data',
      blocks: [
        'We keep each kind of data only as long as needed for its purpose, then delete it automatically. The current schedule is below; periods marked "proposed" are awaiting approval and will be confirmed before launch.',
        {
          table: {
            head: ['Data', 'How long'],
            rows: [
              ['Account, profile, community profile', 'Until you delete your account'],
              ['Club applications that were not accepted, withdrawn or wait-listed', 'Proposed: 180 days after the last update'],
              ['Résumé files', 'Proposed: 90 days after the application decision, or earlier if you remove them'],
              ['Messages', 'Until you or a moderator deletes them, or your account is deleted'],
              ['Declined message requests', 'Proposed: 30 days'],
              ['Reports and removed-content records', 'Proposed: 180 days after resolution (Indian law requires removed content to be preserved for 180 days)'],
              ['Complaints (grievances)', 'Proposed: 3 years after closure'],
              ['Privacy requests', 'Proposed: 1 year after completion'],
              ['Audit and access logs', 'Proposed: 1 year'],
              ['Consent and policy-acceptance records', 'While your account exists, then proposed: 1 year'],
              ['Registration information after account deletion', '180 days, where Indian law requires it, in restricted storage'],
              ['Event registrations and contact messages', 'Proposed: 1 year after the event or message'],
              ['Security log (no message content)', 'At least 180 days, as CERT-In requires'],
              ['Usernames of deleted accounts', 'A one-way fingerprint of the username (not the name itself) for a proposed 90 days, so nobody can take it over to impersonate you'],
              ['Backups', '{{backupRetention}}. Deleted data disappears from backups when they expire; if a backup is ever restored we re-apply deletions before the service resumes.'],
            ],
          },
        },
        'Data subject to a legal hold (for example, a court order or an open investigation) is kept until the hold ends. Holds are as narrow as possible (for example, only messages), have a named owner, a documented reason, a review at least every 90 days and an expiry date.',
      ],
    },
    {
      id: 'rights',
      heading: '7. Your rights and choices',
      blocks: [
        'You can access, correct and export your data, manage your consents, ask questions, nominate someone, and ask us to delete your account from the Privacy Center. See the Privacy Rights page for details and response times. You can also complain to our Grievance Officer and, once it begins accepting complaints under the Digital Personal Data Protection Act, 2023, to the Data Protection Board of India.',
      ],
    },
    {
      id: 'children',
      heading: '8. Children',
      blocks: ['See our Notice for Young Users and Parents.'],
    },
    {
      id: 'changes',
      heading: '9. Changes to this policy',
      blocks: [
        'Each version is numbered and dated and earlier versions are kept. We will tell you about material changes before they apply, and ask for fresh consent before using your data for a new purpose.',
      ],
    },
  ],
};

export const GUIDELINES: PolicyDocument = {
  slug: 'community_guidelines',
  hash: '#community-guidelines',
  title: 'Community Guidelines and Acceptable Use',
  shortTitle: 'Community Guidelines',
  version: VERSION,
  effectiveDate: null,
  summary: 'How we expect members to treat each other in Teklozy club channels and direct messages.',
  sections: [
    {
      id: 'availability',
      heading: 'When these guidelines apply',
      blocks: [
        { note: 'Club channels and direct messages are not available yet. These guidelines apply once they launch; accepting them is not needed to apply to a club.' },
      ],
    },
    {
      id: 'spirit',
      heading: 'Be the club member you would want to meet',
      blocks: [
        'Teklozy clubs are for learning, building and helping each other. Be respectful, assume good intent, and keep discussion relevant to the channel.',
      ],
    },
    {
      id: 'not-allowed',
      heading: 'Not allowed',
      blocks: [{
        list: [
          'Harassment, bullying, threats, stalking or encouraging others to do these.',
          'Hate or discrimination based on religion, caste, gender, sexual orientation, disability, ethnicity, region or similar characteristics.',
          'Sexual content, nudity, or intimate images of anyone shared without their consent (including edited, "morphed" or AI-generated images). Any sexual content involving children is illegal and will be reported to the authorities.',
          'Sharing someone\'s private information — phone numbers, addresses, screenshots of private messages, documents — without their permission (doxxing).',
          'Impersonating another person, club, college or Teklozy, including through usernames or AI-generated media.',
          'Deceptive synthetic or AI-generated content presented as real.',
          'Spam, scams, phishing, pyramid schemes, or unsolicited promotion.',
          'Malware, links to malicious sites, or instructions to attack systems you are not authorised to test.',
          'Content that infringes copyright or other rights — including sharing paid course material or other people\'s code without permission.',
          'Promoting self-harm, violence or illegal activity.',
          'Cheating schemes, such as selling assignments or exam answers.',
        ],
      }],
    },
    {
      id: 'security-clubs',
      heading: 'Security and cybersecurity clubs',
      blocks: [
        'Learning how attacks work is part of security education. It is allowed when it is authorised and contained:',
        {
          list: [
            'Allowed: discussing vulnerabilities and defences; capture-the-flag (CTF) challenges on infrastructure built for them; practising on your own systems, intentionally vulnerable labs, or programmes that invite testing (bug bounties) within their rules; responsible disclosure.',
            'Not allowed: scanning, attacking or accessing any system — including Teklozy, your college or another member\'s accounts — without written permission from its owner; sharing stolen data, credentials or working exploits for unpatched systems you do not own; recruiting others to do these things.',
          ],
        },
        'If you find a security problem in Teklozy, report it through the Grievance page (category "Something else") instead of testing further.',
      ],
    },
    {
      id: 'dms',
      heading: 'Direct messages',
      blocks: [
        'Direct messages start as requests that the other person can accept, decline or block. Respect a decline. Direct messages are visible only to the two participants. They are not end-to-end encrypted: if one of you reports a message, a copy is shared with the moderators or complaint handlers, and named administrators can reach stored data when operating the service.',
      ],
    },
    {
      id: 'enforcement',
      heading: 'What happens if the rules are broken',
      blocks: [
        'Moderators and staff act on reports and complaints; they do not watch every conversation. Depending on severity, we may remove content, time out or ban a member from a club, restrict or close an account, and — where the law requires — preserve information and inform authorities. Where we act on your content or account, we will tell you what we did and how to ask for a review, unless the law or safety prevents it.',
        'To report: use "Report" on a message or member, or the Grievance page. In an emergency, contact local emergency services (112 in India).',
      ],
    },
  ],
};

export const COOKIES: PolicyDocument = {
  slug: 'cookies',
  hash: '#cookies',
  title: 'Cookie and Browser Storage Notice',
  shortTitle: 'Cookies & storage',
  version: VERSION,
  effectiveDate: null,
  summary: 'What Teklozy stores in your browser and why.',
  sections: [
    {
      id: 'overview',
      heading: 'Overview',
      blocks: [
        'Teklozy does not use advertising or analytics cookies or trackers. We store a small amount of information in your browser\'s local and session storage so that sign-in and the features you use work. These items are strictly necessary for the features you use, so we do not ask for consent to them; if we ever add optional analytics, we will ask first.',
        'Fonts are served from Teklozy\'s own website, not from a third-party font service.',
      ],
    },
    {
      id: 'items',
      heading: 'What we store',
      blocks: [{
        table: {
          head: ['Name', 'Type', 'Purpose', 'How long'],
          rows: [
            ['teklozy-auth (and a provider-specific key)', 'Local storage if you choose "Remember me", otherwise session storage', 'Keeps you signed in', 'Until you sign out, or until the browser session ends'],
            ['teklozy-auth-persist', 'Local storage', 'Remembers your "Remember me" choice', 'Until you sign out or clear storage'],
            ['teklozy_clubs_cache_v2', 'Local storage', 'Caches the public list of clubs so pages load quickly', 'Replaced on each visit'],
            ['teklozy_events_cache_v2', 'Local storage', 'Caches the public list of events', 'Replaced on each visit'],
            ['teklozy_one_percent_watchlist', 'Local storage', 'Remembers whether you asked to watch for the 1% Club opening', 'Until you change it or clear storage'],
            ['teklozy_return_after_login', 'Session storage', 'Returns you to the hackathon page or payment-status page after you sign in (only those two pages are allowed)', 'Removed as soon as it is used, or when the tab is closed'],
            ['teklozy-draft:…', 'Session storage', 'Only once community features launch: keeps an unsent message draft if you switch channels or lose connection', 'Until the tab is closed or the message is sent'],
          ],
        },
      }],
      // Note: keep this table in sync with every localStorage/sessionStorage key used in src/.
    },
    {
      id: 'providers',
      heading: 'Providers',
      blocks: [
        'If you sign in with Google or GitHub, those services set their own cookies on their own websites under their policies. Our hosting provider may process your IP address to deliver pages and protect against abuse; this does not involve cookies on Teklozy.',
        'You can clear Teklozy\'s storage at any time through your browser settings; you will be signed out.',
      ],
    },
  ],
};

export const GRIEVANCE: PolicyDocument = {
  slug: 'grievance',
  hash: '#grievance',
  title: 'Grievances and Content Reporting',
  shortTitle: 'Grievances',
  version: VERSION,
  effectiveDate: null,
  summary: 'How to complain about content, accounts or the handling of your data, and how quickly we respond.',
  sections: [
    {
      id: 'officer',
      heading: 'Grievance Officer',
      blocks: [
        'Name: {{grievanceOfficerName}}',
        'Designation: {{grievanceOfficerDesignation}}',
        'E-mail: {{grievanceOfficerEmail}}',
        'Address: {{grievanceOfficerAddress}}',
        'You can also use the complaint form on this page. You do not need a Teklozy account; if you do not have one, give an e-mail address so we can reply.',
      ],
    },
    {
      id: 'timelines',
      heading: 'How quickly we respond',
      blocks: [
        'Every complaint receives a reference number and a private tracking code immediately. You need both to check progress without signing in; we store only a fingerprint of the code and cannot show it again. Time limits follow the Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021, as amended up to February 2026, and run from when we receive your complaint:',
        {
          table: {
            head: ['Complaint', 'Time limit', 'Rule'],
            rows: [
              ['Content showing you (or someone you act for) nude, partly nude or in a sexual act, or impersonating you, including morphed or AI-made images', 'Action within 2 hours', 'r.3(2)(b)'],
              ['Requests to remove other unlawful content — harassment, privacy invasion, doxxing, content harmful to children, impersonation of someone else, deceptive synthetic media', 'Resolved within 36 hours', 'r.3(2)(a)(i), proviso'],
              ['Copyright and other intellectual-property complaints, account, privacy and other complaints', 'Acknowledged within 24 hours; resolved within 7 days', 'r.3(2)(a)(i)'],
            ],
          },
        },
        'For child sexual abuse material we aim to act within 2 hours and report it to the authorities as the law requires.',
        'If you report a message that shows you in an intimate way, it may be hidden at once while a person reviews it. To limit misuse, this needs a signed-in account that can see the message and your confirmation that it shows you (or someone you act for), and it happens at most a few times a day per person. The message is preserved as evidence, and restored if the report is unfounded.',
        'Every decision is made by a person, who records the reason. We tell you the outcome; where we act on someone\'s content we tell them what we did and how to ask for a review. To appeal a decision, file a complaint in the category "Account, membership or moderation complaint" and give the original reference.',
      ],
    },
    {
      id: 'appeal',
      heading: 'If you are not satisfied',
      blocks: [
        'You may appeal the Grievance Officer\'s decision to the Grievance Appellate Committee within 30 days of receiving it (https://gac.gov.in). For crimes, including child sexual abuse material, you can also report at https://cybercrime.gov.in or call 1930.',
      ],
    },
  ],
};

export const PRIVACY_RIGHTS: PolicyDocument = {
  slug: 'privacy_rights',
  hash: '#privacy-rights',
  title: 'Your Privacy Rights and Account Deletion',
  shortTitle: 'Privacy rights',
  version: VERSION,
  effectiveDate: null,
  summary: 'How to access, correct, export or delete your data, manage consents and nominate someone.',
  sections: [
    {
      id: 'how',
      heading: 'How to make a request',
      blocks: [
        'Sign in and open the Privacy Center. Requests are tied to your signed-in account so that nobody else can make them for you. If you cannot sign in, write to {{privacyEmail}} from the e-mail address on your account.',
        'We aim to respond within 30 days. Under the Digital Personal Data Protection Rules, 2025 the outer limit will be 90 days from 13 May 2027.',
      ],
    },
    {
      id: 'rights',
      heading: 'What you can do',
      blocks: [{
        list: [
          'See your data: download a copy of the personal data about you (your account, profile, applications, memberships, the messages you wrote, your consents and requests). The export does not include other people\'s messages or private details.',
          'Correct your data: update your name and institution directly; ask us to correct anything else.',
          'Manage consent: switch optional purposes on or off; see the history of what you agreed to.',
          'Nominate someone to exercise your rights if you die or become unable to.',
          'Ask a question or raise a privacy complaint.',
          'Delete your account.',
        ],
      }],
    },
    {
      id: 'deletion',
      heading: 'What account deletion does',
      blocks: [
        'When you ask to delete your account, deletion is scheduled after a proposed 7-day window during which you can cancel; the date is shown in the Privacy Center. The window protects you if someone else gets into your account, or if you change your mind. {{tbc:Operator to confirm the length of the cancellation window.}} After that:',
        {
          list: [
            'Your profile, username, applications, résumés, memberships, age declaration, nominee and settings are deleted.',
            'Messages you wrote are replaced with "deleted" placeholders and their text, files and reactions are removed. Other people\'s messages — including their replies to you — remain, because they belong to them.',
            'A one-way fingerprint of your username (not the username itself) is kept for a proposed 90 days so nobody can take it over to impersonate you.',
            'Messages that mention you keep their text, because they belong to their authors, but they no longer link to you.',
            'Reports you made stay on record without your name. Complaint records follow their retention period.',
            'Where Indian law requires, your registration information is kept in restricted storage for 180 days and then deleted.',
            'Data under a legal hold is kept until the hold ends. A hold can cover only part of your data; everything else is still deleted, and the request shows as paused until the hold ends.',
            'Uploaded files are deleted from storage and your sign-in account is removed; the request shows as completed only after both are confirmed.',
            'Backups expire on their own schedule ({{backupRetention}}); if a backup is ever restored, deletions are re-applied.',
          ],
        },
        'Deletion is not instant: allow the cancellation window plus up to 7 days for processing.',
      ],
    },
  ],
};

export const CHILDREN: PolicyDocument = {
  slug: 'children',
  hash: '#children',
  title: 'Notice for Young Users and Parents',
  shortTitle: 'Young users',
  version: VERSION,
  effectiveDate: null,
  summary: 'Age rules for Teklozy and how parents or guardians are involved.',
  sections: [
    {
      id: 'status',
      heading: 'Current position',
      blocks: [
        '{{tbc:Teklozy has not yet decided whether to admit users under 18. Until that decision is made and this notice is updated, new club applications and community sign-ups are paused for everyone.}}',
        'Under Indian law a person under 18 is a child, and processing a child\'s personal data requires the verifiable consent of a parent or lawful guardian.',
      ],
    },
    {
      id: 'if-adults-only',
      heading: 'If Teklozy is for adults only',
      blocks: [
        'You must be 18 or older. We ask for your date of birth before you apply or join the community. If we learn that an account belongs to someone under 18, we will close it and delete the data.',
      ],
    },
    {
      id: 'if-minors',
      heading: 'If Teklozy admits users under 18',
      blocks: [{
        list: [
          'A parent or lawful guardian must give consent from their own adult Teklozy account, using a one-time code from the young person. A Teklozy privacy officer then checks that they are an identifiable adult under a verification procedure approved in advance — for example a DigiLocker virtual token — and records only a reference to that check. A young person ticking a box is never enough, and the officer cannot verify a request they are party to.',
          'We do not ask for identity documents by default.',
          'Young users cannot receive or send direct messages and cannot opt in to promotional e-mails.',
          'We do not track young users\' behaviour or show them targeted advertising.',
          'A parent or guardian can withdraw consent at any time from their own Privacy Center; the young person then loses access to applications and the community. They can also ask to see the data or delete the account through the Grievance page (category "Request from a parent or guardian").',
        ],
      }],
    },
  ],
};

export const POLICY_DOCUMENTS: PolicyDocument[] = [TERMS, PRIVACY, GUIDELINES, COOKIES, GRIEVANCE, PRIVACY_RIGHTS, CHILDREN];

export const policyBySlug = (slug: PolicySlug) => POLICY_DOCUMENTS.find((d) => d.slug === slug)!;
export const policyByHash = (hash: string) => POLICY_DOCUMENTS.find((d) => d.hash === hash) ?? null;
