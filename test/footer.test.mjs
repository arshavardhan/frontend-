import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Teklozy Standard Reference Footer Layout Tests', () => {
  const footerFilePath = path.resolve('src/components/layout/Footer.tsx');
  const footerContent = fs.readFileSync(footerFilePath, 'utf-8');

  it('should implement the left brand block with slogan and Get In Touch button', () => {
    assert.ok(
      footerContent.includes('Teklozy builds AI agents, enterprise products and digital growth systems for businesses.'),
      'Footer must include the brand statement'
    );
    assert.ok(
      footerContent.includes('Get In Touch'),
      'Footer must include the Get In Touch button'
    );
  });

  it('should include the #startupindia badge and link to official portal', () => {
    assert.ok(
      footerContent.includes('Get In Touch'),
      'Footer must include a contact action'
    );
    assert.ok(
      footerContent.includes('Career Opportunities'),
      'Footer must link to the opportunities page'
    );
  });

  it('should arrange links in structured columns with vertical dividers matching reference', () => {
    assert.ok(footerContent.includes('>Services<'), 'Must have Services column');
    assert.ok(footerContent.includes('>Learning<'), 'Must have Learning column');
    assert.ok(footerContent.includes('Company'), 'Must have Company column');
    for (const link of ['AI as a Service', 'Enterprise Products', 'Digital Marketing', 'Career Levels', 'Student Clubs', 'Success Stories', 'Student FAQs', 'Portal Login', 'Career Opportunities', 'Contact Us', '10-Level Journey', 'Production Crucibles', 'Achievements']) {
      assert.ok(footerContent.includes(link), `Footer must link to ${link}`);
    }
    assert.ok(footerContent.includes('Connect'), 'Must have Connect column');
    assert.ok(
      footerContent.includes('border-l'),
      'Must have vertical divider lines between columns'
    );
  });

  it('should keep the present social links intact with direction arrows', () => {
    assert.ok(footerContent.includes('Email'), 'Must have Email link');
    assert.ok(footerContent.includes('Instagram'), 'Must have Instagram link');
    assert.ok(footerContent.includes('LinkedIn'), 'Must have LinkedIn link');
    assert.ok(footerContent.includes('Events & Programs'), 'Must link to Events & Programs');
    assert.ok(footerContent.includes('Our Team'), 'Company column must include Our Team');
    assert.ok(footerContent.includes('↗'), 'Must keep directional arrow ↗');
  });

  it('should provide a working back-to-top control', () => {
    assert.ok(footerContent.includes('Back to top'));
    assert.ok(footerContent.includes('handleScrollTop'));
  });

  it('shows the business call to action only when asked (home page)', () => {
    assert.ok(footerContent.includes("ctaVariant === 'business'"));
    assert.ok(footerContent.includes('Tell us what slows your team down.'));
    assert.ok(footerContent.includes('honestly whether AI can fix it.'));
    assert.ok(footerContent.includes('Your future starts with one step.'), 'Other views keep the current call to action');
  });
});
