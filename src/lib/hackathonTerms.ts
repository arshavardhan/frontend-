// Must match HACKATHON_TERMS_VERSION in backend/server/hackathonRegisterHandler.js.
export const HACKATHON_TERMS_VERSION = 'hackathon-2026-v3';

export interface TermsSection {
  id: string;
  heading: string;
  points: string[];
}

export const HACKATHON_TERMS: TermsSection[] = [
  {
    id: 'event',
    heading: '1. The Event',
    points: [
      'Teklozy Hackathon 2026 is a 24-hour, in-person team hackathon on 19–20 December 2026 at Chalapathi Institute of Engineering and Technology, Guntur, Andhra Pradesh.',
      'Registration closes on 12 December 2026 at 11:59 PM IST.',
    ],
  },
  {
    id: 'eligibility',
    heading: '2. Who Can Take Part',
    points: [
      'Open to currently enrolled college/university students and recent 2025/2026 graduates.',
      'Teams must have 2 to 4 members. Solo participation is not permitted.',
      'Every team member must attend in person and check in on 19 December 2026 by 9:00 AM IST.',
    ],
  },
  {
    id: 'registration',
    heading: '3. Registration and Payment',
    points: [
      'The team leader creates a Teklozy account, registers the whole team, and is the only person who pays. Teammates do not need separate accounts.',
      'Only one registration is allowed per Teklozy account and per email address. Duplicate registrations from the same account or email are not permitted.',
      'The leader confirms that teammates agreed to share their name, email, phone number, and college for this event.',
      'The fee is ₹150 per participant, inclusive of all applicable taxes (2 members = ₹300, 3 = ₹450, 4 = ₹600). The leader pays the whole amount in one payment.',
      'Payment is made through Razorpay\'s secure checkout. Card, UPI, and bank details are processed by Razorpay and are never stored by Teklozy.',
      'Your place is confirmed only after Teklozy has confirmed the payment with Razorpay and shows your Pass ID. Closing the payment window, a failed payment, or saving team details without paying does not confirm a place.',
      'If you were charged but did not receive a Pass ID, do not pay again: reopen the hackathon page on the same device, or contact the organisers with your Razorpay payment ID.',
      'Team details can be changed until payment is made. After payment, contact the organisers to request changes.',
    ],
  },
  {
    id: 'refunds',
    heading: '4. Fees Are Non-Refundable',
    points: [
      'Once paid, the registration fee is strictly non-refundable. This includes not attending, arriving late, a teammate dropping out, leaving early, or removal for breaking these terms.',
      'Exception: if you are charged twice for the same team, or charged an amount different from the fee shown, the extra or wrong payment is refunded to the original payment method. Bank processing times apply.',
      'If Teklozy cancels the event, every team that paid gets a full refund to the original payment method.',
      'If Teklozy postpones the event or changes it to online, paid registrations carry over to the new date or format. If your team cannot take part after that change, the leader can ask for a full refund within 7 days of our announcement.',
    ],
  },
  {
    id: 'conduct',
    heading: '5. At the Event',
    points: [
      'All code, models, and designs must be created during the official 24-hour sprint. Public open-source libraries and APIs are allowed with attribution.',
      'Teams take part in both evaluations: the 12-hour review (Day 1, 11:30 PM) and the final evaluation (Day 2, 11:30 AM).',
      'Repositories, prototype links, and documentation must be submitted before the 11:30 AM code freeze on Day 2.',
      'Participants keep ownership of the intellectual property they create.',
      'Treat everyone with respect and follow the venue\'s rules and the organisers\' instructions. Organisers may remove anyone whose behaviour puts others at risk or seriously disrupts the event.',
    ],
  },
  {
    id: 'data',
    heading: '6. Your Information',
    points: [
      'Teklozy uses team details to run the event, issue QR entry passes, and contact participants. Event staff see them; other participants do not.',
      'Payment records (order and payment references, amount, status) are kept to confirm and reconcile payments. Teklozy never receives card, UPI, or bank credentials.',
    ],
  },
  {
    id: 'contact',
    heading: '7. Questions',
    points: [
      'Use the Contact Us form on the Teklozy site or email teklozy@gmail.com and quote your Pass ID (TK-EVT-2026-…).',
    ],
  },
];
