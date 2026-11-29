// Computes the SHA-256 recorded in public.policy_documents for each policy text.
// Usage: node scripts/policy-hashes.mjs        -> prints JSON
//        node scripts/policy-hashes.mjs --sql  -> prints INSERTs for a migration
import { createHash } from 'node:crypto';
import { POLICY_DOCUMENTS } from '../src/legal/documents.ts';

export const policyHash = (doc) =>
  createHash('sha256').update(JSON.stringify({ slug: doc.slug, version: doc.version, title: doc.title, sections: doc.sections })).digest('hex');

const kindOf = (slug) => (slug === 'terms' || slug === 'community_guidelines' ? 'accept' : slug === 'privacy' ? 'acknowledge' : 'notice');

if (process.argv.includes('--sql')) {
  const rows = POLICY_DOCUMENTS.map((d) => `  ('${d.slug}', '${d.version}', null, '${policyHash(d)}', 'material', ${kindOf(d.slug) !== 'notice'}, '${kindOf(d.slug)}', 'Draft revised after implementation audit (not legally reviewed)')`);
  console.log(`insert into public.policy_documents (slug, version, effective_date, content_sha256, change_class, requires_acceptance, response_kind, summary_of_changes) values\n${rows.join(',\n')}\non conflict do nothing;`);
} else if (process.argv[1]?.endsWith('policy-hashes.mjs')) {
  console.log(JSON.stringify(Object.fromEntries(POLICY_DOCUMENTS.map((d) => [d.slug, { version: d.version, sha256: policyHash(d) }])), null, 2));
}
