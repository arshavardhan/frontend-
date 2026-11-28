// Edge Function: cleanup-attachments (scheduled)
//
// Deletes Storage objects for abandoned (never attached within 24h), rejected
// and removed attachments, then forgets their rows. Invoke on a schedule with
// the CRON_SECRET header (see docs/community/OPERATIONS.md). Also runs the
// database housekeeping function.
import { createClient } from 'npm:@supabase/supabase-js@2';

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) {
    return new Response(JSON.stringify({ ok: false }), { status: 401 });
  }
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  let removed = 0;
  for (let batch = 0; batch < 10; batch += 1) {
    const { data: rows, error } = await admin.rpc('list_attachments_for_cleanup', { p_limit: 200 });
    if (error) {
      console.error(JSON.stringify({ fn: 'cleanup-attachments', event: 'list_failed', code: error.code }));
      return new Response(JSON.stringify({ ok: false }), { status: 500 });
    }
    if (!rows?.length) break;
    const paths = rows.map((r: { storage_path: string }) => r.storage_path);
    const { error: removeError } = await admin.storage.from('community-attachments').remove(paths);
    if (removeError) {
      console.error(JSON.stringify({ fn: 'cleanup-attachments', event: 'remove_failed', message: removeError.message }));
      break;
    }
    const { data: forgotten } = await admin.rpc('forget_attachments', { p_ids: rows.map((r: { id: string }) => r.id) });
    removed += forgotten ?? 0;
  }

  const { data: housekeeping } = await admin.rpc('community_maintenance');
  console.info(JSON.stringify({ fn: 'cleanup-attachments', event: 'done', removed, housekeeping }));
  return new Response(JSON.stringify({ ok: true, removed, housekeeping }), { headers: { 'Content-Type': 'application/json' } });
});
