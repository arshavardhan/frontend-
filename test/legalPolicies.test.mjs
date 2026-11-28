// Static checks on the policy texts, routes and browser-storage notice.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { POLICY_DOCUMENTS } from '../src/legal/documents.ts';
import { OPERATOR, PLACEHOLDER_LABELS, POLICY_PUBLICATION } from '../src/legal/operator.ts';
import { LEGAL_HASHES, FOOTER_LEGAL_LINKS, legalViewFromHash } from '../src/legal/routes.ts';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');
const migration = read('backend/supabase/migrations/202611280008_privacy_and_grievances.sql');
const allText = POLICY_DOCUMENTS.map((d) => JSON.stringify(d)).join('\n');

describe('policy documents', () => {
  it('match the versions seeded in policy_documents', () => {
    for (const doc of POLICY_DOCUMENTS) {
      assert.match(migration, new RegExp(`\\('${doc.slug}', '${doc.version.replace(/\./g, '\\.')}'`), `${doc.slug} ${doc.version} not seeded`);
    }
  });

  it('are marked as drafts until legal review is recorded', () => {
    assert.equal(POLICY_PUBLICATION.legallyReviewed, false);
    for (const doc of POLICY_DOCUMENTS) {
      assert.match(doc.version, /-draft$/);
      assert.equal(doc.effectiveDate, null);
    }
  });

  it('only reference operator placeholders that exist, and invent no contact details', () => {
    for (const m of allText.matchAll(/\{\{([A-Za-z]+)\}\}/g)) {
      assert.ok(m[1] in OPERATOR, `unknown placeholder ${m[1]}`);
      assert.ok(m[1] in PLACEHOLDER_LABELS);
    }
    assert.ok(Object.values(OPERATOR).every((v) => v === null), 'operator details must come from the operator');
    assert.doesNotMatch(allText, /mailto:|tel:|@teklozy\.(com|in)/i);
  });

  it('avoid prohibited claims', () => {
    // Statements that would be untrue for this system.
    assert.doesNotMatch(allText, /messages are end-to-end encrypted|fully encrypted|100% secure|(?<!No system is )completely secure|stored only in India|data never leaves India|deleted instantly|immediately and permanently deleted|fully compliant|certified compliant/i);
    assert.match(allText, /not end-to-end encrypted/);
    assert.match(allText, /does not make you anonymous to Teklozy/);
    assert.match(allText, /do not use your content or messages to train artificial-intelligence models/);
    assert.match(allText, /We do not claim ownership/);
    assert.doesNotMatch(allText, /we (own|acquire ownership of) (your|all)/i);
  });

  it('do not promise continuous monitoring', () => {
    assert.doesNotMatch(allText, /24\/7 monitoring|(?<!not )monitor all (content|messages) continuously|we review every message/i);
    assert.match(allText, /do not monitor all content continuously|do not watch every conversation/);
  });
});

describe('routes and links', () => {
  it('route every policy hash and the privacy tools', () => {
    for (const doc of POLICY_DOCUMENTS) assert.equal(LEGAL_HASHES[doc.hash], doc.slug);
    assert.equal(legalViewFromHash('#privacy-center'), 'privacy_center');
    assert.equal(legalViewFromHash('#nope'), null);
    for (const link of FOOTER_LEGAL_LINKS) assert.ok(LEGAL_HASHES[link.href], link.href);
  });

  it('show the legal links in the shared footer', () => {
    const footer = read('src/components/layout/Footer.tsx');
    assert.match(footer, /FOOTER_LEGAL_LINKS\.map/);
    assert.match(footer, /aria-label="Legal"/);
  });
});

describe('browser storage notice', () => {
  it('lists every key the app writes', () => {
    const cookies = JSON.stringify(POLICY_DOCUMENTS.find((d) => d.slug === 'cookies'));
    const keys = [
      [read('src/lib/supabase.ts'), /STORAGE_KEY = '([^']+)'/],
      [read('src/lib/clubsService.ts'), /CLUBS_STORAGE_KEY = '([^']+)'/],
      [read('src/lib/eventsService.ts'), /EVENTS_STORAGE_KEY = '([^']+)'/],
    ];
    for (const [src, re] of keys) {
      const key = src.match(re)[1];
      assert.ok(cookies.includes(key), `${key} missing from the storage notice`);
    }
    assert.ok(cookies.includes('teklozy-draft:'));
  });

  it('no longer persists event registrations in the browser', () => {
    const events = read('src/lib/eventsService.ts');
    assert.doesNotMatch(events, /localStorage\.setItem\(REGISTRATIONS_STORAGE_KEY/);
    assert.match(events, /localStorage\.removeItem\(REGISTRATIONS_STORAGE_KEY\)/);
  });

  it('self-hosts fonts', () => {
    assert.doesNotMatch(read('index.html'), /fonts\.googleapis|fonts\.gstatic/);
    assert.match(read('src/main.jsx'), /@fontsource\/manrope/);
  });
});

describe('consent UI', () => {
  const modal = read('src/components/clubs/ClubApplicationMultiStepModal.tsx');
  it('keeps every consent unticked by default and separate from Terms acceptance', () => {
    for (const name of ['acceptTerms', 'applicationConsent', 'marketingOptIn', 'resumeConsent', 'consentGiven']) {
      assert.match(modal, new RegExp(`\\[${name}, set\\w+\\] = useState\\(false\\)`), `${name} must default to false`);
    }
    assert.match(modal, /acceptPolicies\(\['terms', 'privacy'\], 'application'\)/);
    assert.match(modal, /setConsent\('club_application', true, 'application'\)/);
  });
  it('records résumé consent before uploading and treats the résumé as optional', () => {
    const consentAt = modal.indexOf("setConsent('resume_processing', true, 'resume_upload')");
    const uploadAt = modal.indexOf('await uploadResume(');
    assert.ok(consentAt > 0 && consentAt < uploadAt);
    assert.doesNotMatch(modal, /Please upload your resume in PDF format/);
  });
});
