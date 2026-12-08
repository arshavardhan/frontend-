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
    const tabs = ['Overview', 'Problem Statements', 'Submission', 'Prizes', 'Rules', 'FAQ'];
    for (const tab of tabs) {
      assert.match(redesignCode, new RegExp(`label:\\s*'${tab}'`));
    }
    // Timeline section removed from the hackathon page
    assert.doesNotMatch(redesignCode, /label:\s*'Timeline'/);
    assert.doesNotMatch(redesignCode, /activeTab === 'timeline'/);
    assert.match(redesignCode, /activeTab === 'problems'/);

    // Three domain filters
    assert.match(redesignCode, /name:\s*'Agriculture'/);
    assert.match(redesignCode, /name:\s*'Medical'/);
    assert.match(redesignCode, /name:\s*'Finance'/);

    // Six problem statements
    assert.match(redesignCode, /AquaShare/);
    assert.match(redesignCode, /ExportSure/);
    assert.match(redesignCode, /ClaimCare AI/);
    assert.match(redesignCode, /Blood Transfusion Safety and Traceability/);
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

  test('4. REGISTRATION PRICING: ₹149 per participant only, no breakdowns or totals', () => {
    assert.match(cssCode, /\.tk-price\s*\{[^}]*white-space:\s*nowrap/);
    assert.match(redesignCode, /FEE_PER_PARTICIPANT_INR = 149/);
    assert.match(redesignCode, /totalFee\s*=\s*reg\.teamSize\s*\*\s*FEE_PER_PARTICIPANT_INR/);
    assert.match(redesignCode, /each participant has to pay ₹149/);
    // No team breakdowns, totals or old fee
    assert.doesNotMatch(redesignCode, /\d members –/);
    assert.doesNotMatch(redesignCode, /₹\s*(300|450|600)\b|>(300|450|600)</);
    assert.doesNotMatch(redesignCode, /Total payable|Pay ₹|sidebar-fee-breakdown/);
    assert.doesNotMatch(redesignCode, /₹<\/span>150|₹150/);
  });

  test('5. COLLABORATION SECTION REMOVED: No community-gallery, Ideas are better when shared, or Different minds', () => {
    assert.doesNotMatch(redesignCode, /community-gallery/);
    assert.doesNotMatch(redesignCode, /Ideas are better/);
    assert.doesNotMatch(redesignCode, /Different minds\. One mission\./);
    assert.doesNotMatch(redesignCode, /gallery-collaborate\.png/);
    assert.doesNotMatch(redesignCode, /gallery-experiment\.jpg/);
    assert.doesNotMatch(redesignCode, /gallery-showcase\.jpg/);
  });

  test('6. PRESERVED SECTIONS: Hero, Prizes, Venue Map, Registration Modal (Timeline schedule removed)', () => {
    assert.match(redesignCode, /className="tk-hack-hero"/);
    assert.match(redesignCode, /tk-mobile-sticky-bar/);
    assert.match(redesignCode, /tk-hero-prize-pill/);
    assert.doesNotMatch(redesignCode, /SCHEDULE_DAY1|SCHEDULE_DAY2|COMPLETE 24-HOUR SCHEDULE/);
    assert.match(redesignCode, /25,000/);
    assert.match(redesignCode, /15,000/);
    assert.match(redesignCode, /10,000/);
    assert.match(redesignCode, /50,000/);
    assert.match(redesignCode, /Internship Opportunities/i);
    assert.match(redesignCode, /Participation Certificate/);
    assert.match(redesignCode, /Hackathon Merchandise/);
    assert.match(redesignCode, /Chalapathi Institute of Engineering and Technology/);
    assert.match(redesignCode, /16\.3703827/);
    assert.match(redesignCode, /80\.4359082/);
    assert.match(redesignCode, /className="registration-modal"/);
  });
});
