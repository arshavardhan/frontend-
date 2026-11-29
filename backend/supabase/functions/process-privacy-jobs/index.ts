// Edge Function: process-privacy-jobs (scheduled, service role)
//
// Every step is idempotent and safe to run concurrently: database work uses
// FOR UPDATE SKIP LOCKED claims with short leases, so overlapping invocations
// process disjoint rows, and anything that fails stays queued for the next run.
//
//   1. run_due_erasures          – erase in the database after the cancellation window
//   2. storage_deletion_queue    – delete Storage objects (résumés, attachments)
//   3. awaiting_external         – delete the Auth user, then complete_erasure()
//   4. escalate_overdue_grievances
//   5. notification_outbox       – deliver reference-only notices via the
//                                  configured channel (none configured → recorded
//                                  as failed attempts, visible in the desk)
//   6. run_retention_all         – dry run unless ?retention=apply
//
// Logs carry counts and opaque references only — never names, e-mail
// addresses, file names, message text or complaint text.
import { createClient } from 'npm:@supabase/supabase-js@2';

const log = (event: string, extra: Record<string, unknown> = {}) =>
  console.info(JSON.stringify({ fn: 'process-privacy-jobs', event, ...extra }));

type Claimed = { id: number; bucket: string; path: string };
type Notice = { id: number; kind: string; reference: string; recipient_email: string | null };

const TEMPLATES: Record<string, (ref: string) => { subject: string; text: string }> = {
  grievance_update: (ref) => ({ subject: `Update on your Teklozy complaint ${ref}`, text: `There is an update on complaint ${ref}. Check it on the Teklozy Grievance page with your reference and tracking code.` }),
  content_actioned: (ref) => ({ subject: 'Action taken on your Teklozy content', text: `Content you posted was actioned under case ${ref}. You can ask for a review on the Teklozy Grievance page (category "Account", quoting ${ref}).` }),
  staff_escalation: (ref) => ({ subject: `Escalation: case ${ref}`, text: `Case ${ref} is overdue or unassigned. Open the grievance desk.` }),
  privacy_request_update: (ref) => ({ subject: `Update on your privacy request ${ref}`, text: `There is an update on privacy request ${ref}. See the Privacy Center.` }),
};

async function deliver(n: Notice): Promise<string | null> {
  const url = Deno.env.get('NOTIFY_WEBHOOK_URL');
  const staffAddress = Deno.env.get('STAFF_ALERT_ADDRESS');
  const to = n.kind === 'staff_escalation' ? staffAddress : n.recipient_email;
  if (!url) return 'no_delivery_channel';
  if (!to) return 'no_recipient';
  const template = TEMPLATES[n.kind];
  if (!template) return 'no_template';
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${Deno.env.get('NOTIFY_WEBHOOK_SECRET') ?? ''}` },
    body: JSON.stringify({ to, ...template(n.reference) }),
  });
  return res.ok ? null : `http_${res.status}`;
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) {
    return new Response(JSON.stringify({ ok: false }), { status: 401 });
  }
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const applyRetention = new URL(req.url).searchParams.get('retention') === 'apply';
  const summary: Record<string, unknown> = {};
  const failures: string[] = [];

  // 1. database erasure
  const { data: erased, error: e1 } = await admin.rpc('run_due_erasures', { p_limit: 20 });
  if (e1) failures.push(`run_due_erasures:${e1.code}`);
  summary.erasures_started = (erased ?? []).length;

  // 2. storage deletions
  let removed = 0;
  for (let round = 0; round < 10; round += 1) {
    const { data: batch, error } = await admin.rpc('claim_storage_deletions', { p_limit: 100 });
    if (error) { failures.push(`claim_storage:${error.code}`); break; }
    const rows = (batch ?? []) as Claimed[];
    if (!rows.length) break;
    for (const bucket of new Set(rows.map((r) => r.bucket))) {
      const group = rows.filter((r) => r.bucket === bucket);
      const { error: rmError } = await admin.storage.from(bucket).remove(group.map((r) => r.path));
      // Missing objects are reported as success by Storage, so retries are safe.
      await admin.rpc('complete_storage_deletions', {
        p_done: rmError ? [] : group.map((r) => r.id),
        p_failed: rmError ? group.map((r) => r.id) : [],
        p_error: rmError ? rmError.message : null,
      });
      if (rmError) failures.push(`storage:${bucket}`);
      else removed += group.length;
    }
  }
  summary.storage_objects_removed = removed;

  // 3. auth deletion and completion
  const { data: pending, error: e3 } = await admin.rpc('list_erasures_awaiting_external', { p_limit: 20 });
  if (e3) failures.push(`awaiting_external:${e3.code}`);
  let completed = 0;
  for (const item of (pending ?? []) as Array<{ request_id: string; reference: string; user_id: string; storage_pending: number }>) {
    if (item.storage_pending > 0) continue; // next run
    const { error } = await admin.auth.admin.deleteUser(item.user_id);
    if (error && !/not found/i.test(error.message)) { failures.push(`auth:${item.reference}`); continue; }
    const { data: done } = await admin.rpc('complete_erasure', { p_request_id: item.request_id });
    if (done) completed += 1;
  }
  summary.erasures_completed = completed;

  // 4. grievance escalation
  const { data: escalated, error: e4 } = await admin.rpc('escalate_overdue_grievances');
  if (e4) failures.push(`escalate:${e4.code}`);
  summary.grievances_escalated = escalated ?? 0;

  // 5. notifications
  const { data: notices, error: e5 } = await admin.rpc('claim_notifications', { p_limit: 50 });
  if (e5) failures.push(`claim_notifications:${e5.code}`);
  let sent = 0;
  let undelivered = 0;
  for (const n of (notices ?? []) as Notice[]) {
    let problem: string | null;
    try { problem = await deliver(n); } catch { problem = 'network_error'; }
    await admin.rpc('complete_notification', { p_id: n.id, p_sent: problem === null, p_error: problem });
    if (problem) undelivered += 1; else sent += 1;
  }
  summary.notifications_sent = sent;
  summary.notifications_undelivered = undelivered;

  // 6. retention (approved categories only)
  const { data: retention, error: e6 } = await admin.rpc('run_retention_all', { p_dry_run: !applyRetention });
  if (e6) failures.push(`retention:${e6.code}`);
  summary.retention = { applied: applyRetention, categories: retention ? Object.keys(retention).length : 0 };

  log('done', { ...summary, failures });
  return new Response(JSON.stringify({ ok: failures.length === 0, ...summary, failures }), {
    status: failures.length ? 207 : 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
