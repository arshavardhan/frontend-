import { test, describe } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';

describe('Teklozy Hackathon 2026 Unified Tabs & Updates Quality Gate', () => {
  const redesignCode = fs.readFileSync('src/components/events/TeklozyHackathonRedesign.tsx', 'utf8');
  const cssCode = fs.readFileSync('src/styles/hackathon-editorial.css', 'utf8');
  const eventsPageCode = fs.readFileSync('src/components/pages/EventsPage.tsx', 'utf8');

  test('1. STRICT CHANGE CONTROL: Header and Footer remain intact and unmodified', () => {
    assert.match(eventsPageCode, /import\s+\{\s*Header\s*\}\s+from\s+['"]\.\.\/sections\/Header['"]/);
    assert.match(eventsPageCode, /import\s+\{\s*Footer\s*\}\s+from\s+['"]\.\.\/layout\/Footer['"]/);
    assert.match(eventsPageCode, /<Header/);
    assert.match(eventsPageCode, /<Footer/);
  });

  test('2. STICKY TIMER ONLY: Tabs scroll away normally; only right-side sidebar is sticky', () => {
    const tabsCssMatch = cssCode.match(/\.tk-unified-tabs\s*\{[^}]*\}/);
    assert.ok(tabsCssMatch, '.tk-unified-tabs rule must exist');
    assert.doesNotMatch(tabsCssMatch[0], /position\s*:\s*sticky/i);
    assert.doesNotMatch(tabsCssMatch[0], /position\s*:\s*fixed/i);

    assert.match(cssCode, /\.tk-journey-section\s+\.event-sidebar\s*\{[^}]*position\s*:\s*sticky/i);
  });

  test('3. PROBLEM STATEMENTS TAB: Added after Overview, 3 domain filters, 6 problems, NO owners, View Details functional', () => {
    const tabs = ['Overview', 'Problem Statements', 'Timeline', 'Submission', 'Prizes', 'Rules', 'FAQ'];
    for (const tab of tabs) {
      assert.match(redesignCode, new RegExp(`label:\\s*'${tab}'`));
    }
    assert.match(redesignCode, /activeTab === 'problems'/);

    // Three domain filters
    assert.match(redesignCode, /name:\s*'Agriculture'/);
    assert.match(redesignCode, /name:\s*'Medical'/);
    assert.match(redesignCode, /name:\s*'Finance'/);

    // Six problem statements
    assert.match(redesignCode, /AquaShare/);
    assert.match(redesignCode, /ExportSure/);
    assert.match(redesignCode, /ClaimCare AI/);
    assert.match(redesignCode, /OTSync/);
    assert.match(redesignCode, /NetPay/);
    assert.match(redesignCode, /PayShield/);

    // NO owner names or owner labels anywhere
    assert.doesNotMatch(redesignCode, /Mohan/);
    assert.doesNotMatch(redesignCode, /Harsha/);
    assert.doesNotMatch(redesignCode, /Pranay/);
    assert.doesNotMatch(redesignCode, /Owner:/i);
    assert.doesNotMatch(redesignCode, /Architect:/i);

    // Functional View Full Details
    assert.match(redesignCode, /expandedProblemId/);
    assert.match(redesignCode, /View Full Details/);
    assert.match(redesignCode, /Hide Details/);
    assert.match(redesignCode, /className="tk-ps-heading"/);
    assert.match(redesignCode, /className="tk-ps-domains"/);
    assert.match(redesignCode, /className="tk-ps-list"/);
    assert.match(redesignCode, /VENUE &amp; LOCATION ADDRESS/);
    assert.match(cssCode, /\.tk-hack-hero h1\{[^}]*color:#FFFFFF !important/);
    assert.match(cssCode, /\.tk-venue-map-wrap\s*\{[^}]*height:\s*220px/);
  });

  test('4. REGISTRATION PRICING: Single-line ₹ formatting and exact amounts', () => {
    assert.match(cssCode, /\.tk-price\s*\{[^}]*white-space:\s*nowrap/);
    assert.match(redesignCode, /2 members –/);
    assert.match(redesignCode, /3 members –/);
    assert.match(redesignCode, /4 members –/);
    // Display price: server-configured fee (payments.event_config), falling back to the
    // published ₹150 per participant. The browser never sends an amount to the server.
    assert.match(redesignCode, /PUBLISHED_FEE_PER_PARTICIPANT_MINOR\s*=\s*15000/);
    assert.match(redesignCode, /totalFeeMinor\s*=\s*reg\.teamSize\s*\*\s*feePerParticipantMinor/);
    assert.doesNotMatch(redesignCode, /paymentStatus:\s*'paid'/);
  });

  test('7. PAYMENT SAFETY: paid state comes only from the server; hosted checkout only', () => {
    const lib = fs.readFileSync('src/lib/hackathonPayments.ts', 'utf8');
    assert.match(redesignCode, /createPaymentOrder\(summary\.reference\)/);
    assert.match(redesignCode, /openHostedCheckout/);
    assert.doesNotMatch(lib, /CASHFREE_SECRET|x-client-secret|VITE_CASHFREE/);
    assert.doesNotMatch(lib, /localStorage\.setItem/);
    assert.match(lib, /sdk\.cashfree\.com\/js\/v3\/cashfree\.js/);
  });

  test('5. COLLABORATION SECTION REMOVED: No community-gallery, Ideas are better when shared, or Different minds', () => {
    assert.doesNotMatch(redesignCode, /community-gallery/);
    assert.doesNotMatch(redesignCode, /Ideas are better/);
    assert.doesNotMatch(redesignCode, /Different minds\. One mission\./);
    assert.doesNotMatch(redesignCode, /gallery-collaborate\.png/);
    assert.doesNotMatch(redesignCode, /gallery-experiment\.jpg/);
    assert.doesNotMatch(redesignCode, /gallery-showcase\.jpg/);
  });

  test('6. PRESERVED SECTIONS: Hero, Schedule, Prizes, Venue Map, Registration Modal', () => {
    assert.match(redesignCode, /className="tk-hack-hero"/);
    assert.match(redesignCode, /tk-mobile-sticky-bar/);
    assert.match(redesignCode, /tk-hero-prize-pill/);
    assert.match(redesignCode, /Intermediate evaluation after 12 hours/i);
    assert.match(redesignCode, /Final submission and evaluation after 24 hours/i);
    assert.match(redesignCode, /50,000/);
    assert.match(redesignCode, /30,000/);
    assert.match(redesignCode, /20,000/);
    assert.match(redesignCode, /1,00,000/);
    assert.match(redesignCode, /Participation Certificate/);
    assert.match(redesignCode, /Hackathon Merchandise/);
    assert.match(redesignCode, /Chalapathi Institute of Engineering and Technology/);
    assert.match(redesignCode, /16\.3703827/);
    assert.match(redesignCode, /80\.4359082/);
    assert.match(redesignCode, /className="registration-modal"/);
  });
});

describe('Hackathon payment rules (owner decisions 29 Nov 2026)', () => {
  const terms = fs.readFileSync('src/lib/hackathonTerms.ts', 'utf8');
  const redesign = fs.readFileSync('src/components/events/TeklozyHackathonRedesign.tsx', 'utf8');
  const migration = fs.readFileSync('backend/supabase/migrations/202611300005_hackathon_business_rules.sql', 'utf8');
  const termsV2 = fs.readFileSync('backend/supabase/migrations/202612010001_hackathon_terms_v2.sql', 'utf8');

  test('terms version matches the server configuration (latest terms migration)', () => {
    const version = terms.match(/HACKATHON_TERMS_VERSION = '([^']+)'/)[1];
    assert.match(termsV2, new RegExp(`terms_version = '${version}'`));
  });

  test('terms settle event cancellation and postponement (no open placeholders)', () => {
    assert.doesNotMatch(terms, /'\[to be confirmed/i);
    assert.match(terms, /cancels the event, every team that paid gets a full refund/);
    assert.match(terms, /postpones the event.*carry over.*within 7 days/s);
  });

  test('fee is non-refundable, tax-inclusive and paid by the leader for the team', () => {
    assert.match(terms, /non-refundable/i);
    assert.match(terms, /inclusive of all applicable taxes/);
    assert.match(terms, /only person who pays/);
    assert.match(migration, /capacity_unit = 'teams'/);
    assert.match(migration, /over_capacity_action = 'admit'/);
  });

  test('payment requires accepting the terms and acknowledging non-refundability', () => {
    assert.match(redesign, /href="#hackathon-terms"/);
    assert.match(redesign, /nonRefundableChecked/);
    assert.match(redesign, /!termsChecked \|\| !nonRefundableChecked/);
  });
});
