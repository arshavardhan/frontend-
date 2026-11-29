// Release feature switches. Values are inlined at build time by Vite, so code
// behind a `false` switch is removed from the production bundle entirely.
//
// Communication (community chat, direct messages, presence/typing, channels,
// attachments, the members-only announcement feed) is DEFERRED for this
// release. The database side is switched off by migration
// 202611300001_release_scope_communication_gate.sql. Turning this on also
// requires backend/supabase/rollback/202611300001_enable_communication.sql.
export const COMMUNICATION_ENABLED: boolean = import.meta.env.VITE_FEATURE_COMMUNICATION === 'true';
