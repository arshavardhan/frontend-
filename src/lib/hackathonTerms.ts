// Teklozy Hackathon 2026 — participation, payment and refund terms.
//
// The version string must equal payments.event_config.terms_version
// (latest: migration 202612010001). Changing the text materially means: bump the
// version here AND in event_config; teams that accepted an older version are
// asked to accept again before paying (the server checks the version).
//
// Owner decisions reflected here (29 Nov 2026): fee non-refundable; ₹150 per
// participant inclusive of all applicable taxes; only the team leader signs up
// and pays; more than the ~100 expected teams are accepted.
// Marked [to be confirmed] = decisions not yet made; never shown as final.

export const HACKATHON_TERMS_VERSION = 'hackathon-2026-v2';

export interface TermsSection {
  id: string;
  heading: string;
  points: string[];
}

export const HACKATHON_TERMS: TermsSection[] = [
  {
    id: 'event',
    heading: '1. The event',
    points: [
      'Teklozy Hackathon 2026 is a 24-hour, in-person team hackathon on 19–20 December 2026 at Chalapathi Institute of Engineering and Technology, Guntur, Andhra Pradesh.',
      'Registration closes on 12 December 2026 at 11:59 PM IST.',
    ],
  },
  {
    id: 'eligibility',
    heading: '2. Who can take part',
    points: [
      'Open to currently enrolled college/university students and recent 2025/2026 graduates.',
      'Teams must have 2 to 4 members. Solo participation is not permitted.',
      'Every team member must attend in person and check in on 19 December 2026 by 9:00 AM IST.',
    ],
  },
  {
    id: 'registration',
    heading: '3. Registration and payment',
    points: [
      'The team leader creates a Teklozy account, registers the whole team and is the only person who pays. Teammates do not need accounts.',
      'The leader confirms that teammates agreed to share their name, e-mail, phone number and college for this event.',
      'The fee is ₹150 per participant, inclusive of all applicable taxes (2 members = ₹300, 3 = ₹450, 4 = ₹600). The leader pays the whole amount in one payment.',
      'Payment is made on Cashfree\'s secure hosted checkout. Card, UPI and bank details are entered on Cashfree\'s page and are never received by Teklozy.',
      'Your place is confirmed only after Cashfree confirms the payment to Teklozy. Saving team details, or returning from the payment page, does not confirm a place.',
      'Team details can be changed until payment is made. After payment, contact the organisers to change them.',
    ],
  },
  {
    id: 'refunds',
    heading: '4. Fees are non-refundable',
    points: [
      'Once paid, the registration fee is not refunded. This includes not attending, arriving late, a teammate dropping out, leaving early, or removal for breaking these terms.',
      'Exception: if you are charged twice for the same team, or charged an amount different from the fee shown, the extra or wrong payment is refunded to the original payment method. Bank processing times apply.',
      'If Teklozy cancels the event, every team that paid gets a full refund to the original payment method.',
      'If Teklozy postpones the event or changes it to online, paid registrations carry over to the new date or format. If your team cannot take part after that change, the leader can ask for a full refund within 7 days of our announcement.',
    ],
  },
  {
    id: 'conduct',
    heading: '5. At the event',
    points: [
      'All code, models and designs must be created during the official 24-hour sprint. Public open-source libraries and APIs are allowed with attribution.',
      'Teams take part in both evaluations: the 12-hour review (Day 1, 11:30 PM) and the final evaluation (Day 2, 11:30 AM).',
      'Repositories, prototype links and documentation must be submitted before the 11:30 AM code freeze on Day 2.',
      'Participants keep ownership of the intellectual property they create.',
      'Treat everyone with respect and follow the venue\'s rules and the organisers\' instructions. Organisers may remove anyone whose behaviour puts others at risk or seriously disrupts the event.',
    ],
  },
  {
    id: 'data',
    heading: '6. Your information',
    points: [
      'Teklozy uses the team details to run the event and contact participants. Event staff see them; other participants do not.',
      'Payment records (order and payment references, amount, status) are kept to confirm and reconcile payments. Teklozy never receives card, UPI or bank credentials.',
      'You can download or delete your data from the Privacy Center. Paid registrations keep the payment record but lose all personal details on deletion. Details are in the Privacy Policy.',
    ],
  },
  {
    id: 'contact',
    heading: '7. Questions',
    points: [
      'Use the Contact us form on the Teklozy site and quote your registration reference (TKH26-…).',
    ],
  },
];
