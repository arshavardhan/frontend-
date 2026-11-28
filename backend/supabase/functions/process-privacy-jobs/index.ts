// Edge Function: process-privacy-jobs (scheduled, service role)
//
// 1. Executes account-erasure requests whose cancellation window has passed:
//    the database function erases/tombstones rows and returns the Storage
//    paths, which are deleted here; the Supabase Auth user is then deleted.
// 2. Runs the retention schedule for APPROVED categories only and deletes any
//    resume objects it releases.
//
// Invoke on a schedule with the CRON_SECRET header (docs/privacy/runbooks/
// PRIVACY_JOBS.md). Logs carry counts and request references only — never
// names, e-mails, file names or message content.
import { createClient } from 'npm:@supabase/supabase-js@2';

type ErasureResult = {
  user_id: string;
  reference: string;
  erased: boolean;
  storage_paths: Record<string, string[]>;
};

const log = (event: string, extra: Record<string, unknown> = {}) =>
  console.info(JSON.stringify({ fn: 'process-privacy-jobs', event, ...extra }));

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) {
    return new Response(JSON.stringify({ ok: false }), { status: 401 });
  }
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
  const dryRunRetention = new URL(req.url).searchParams.get('retention') !== 'apply';
  const failures: string[] = [];

  // --- erasure -------------------------------------------------------------
  const { data: erased, error: erasureError } = await admin.rpc('run_due_erasures', { p_limit: 20 });
  if (erasureError) {
    log('erasure_failed', { code: erasureError.code });
    return new Response(JSON.stringify({ ok: false }), { status: 500 });
  }
  for (const item of (erased ?? []) as ErasureResult[]) {
    for (const [bucket, paths] of Object.entries(item.storage_paths ?? {})) {
      if (!paths?.length) continue;
      const { error } = await admin.storage.from(bucket).remove(paths);
      if (error) failures.push(`${item.reference}:${bucket}`);
    }
    // Deleting the Auth user removes the login identity and cascades remaining
    // user-keyed rows. Tombstoned messages keep no author reference.
    const { error } = await admin.auth.admin.deleteUser(item.user_id);
    if (error && !/not found/i.test(error.message)) failures.push(`${item.reference}:auth`);
    log('erasure_done', { reference: item.reference });
  }

  // --- retention -----------------------------------------------------------
  const { data: retention, error: retentionError } = await admin.rpc('run_retention', { p_dry_run: dryRunRetention });
  if (retentionError) {
    log('retention_failed', { code: retentionError.code });
    failures.push('retention');
  } else if (!dryRunRetention) {
    const paths = (retention?.resume_paths_to_delete ?? []) as string[];
    if (paths.length) {
      const { error } = await admin.storage.from('club-resumes').remove(paths);
      if (error) failures.push('retention:club-resumes');
    }
  }

  // Failures are surfaced for a human to retry; nothing is silently dropped.
  log('done', { erasures: (erased ?? []).length, retention_dry_run: dryRunRetention, failures });
  return new Response(JSON.stringify({ ok: failures.length === 0, erasures: (erased ?? []).length, failures }), {
    status: failures.length ? 207 : 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
