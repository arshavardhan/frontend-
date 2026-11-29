// LOCAL DATABASE: migration 0011 rolls back cleanly and keeps data private.
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startDatabase } from './harness/db.mjs';
import { makeMember, channelId, send, expectError, CLUB } from './harness/fixtures.mjs';

describe('rollback of migration 0011 [local database]', () => {
  let db;
  after(async () => db?.stop());
  it('applies the down script, keeps members-only announcements hidden and core messaging working', async () => {
    db = await startDatabase({ communication: true }); // uses community fixtures
    const lead = await makeMember(db, { role: 'owner' });
    await db.rpc(lead, 'publish_club_announcement', [CLUB, 'Private note', 'Members only text', false, 'members', null]);
    await db.admin.query(fs.readFileSync(new URL('../rollback/202611280011_down.sql', import.meta.url), 'utf8'));
    const anon = await db.as(null, (c) => c.query(`select title from public.club_announcements where title = 'Private note'`));
    assert.equal(anon.rows.length, 0);
    await expectError(db.rpc(lead, 'get_my_club_places'), /does not exist/);
    const app = await db.rpc(lead, 'submit_club_application', [{ clubId: 'ai-data-club', fullName: 'Rollback Test', consentGiven: true }]);
    assert.ok(app.id, 'original submit function restored');
    const general = await channelId(db, 'general');
    const m = await send(db, lead, general, 'still works');
    assert.equal(m.content, 'still works');
    const ann = await db.rpc(lead, 'publish_club_announcement', [CLUB, 'Old style', 'Old signature works', false]);
    assert.equal(ann.title, 'Old style');
  });
});
