// Edge Function: finalize-attachment
//
// Called by the browser after uploading to community-attachments. Runs with the
// service role (from the Edge runtime environment, never shipped to browsers):
//   1. identifies the caller from their JWT,
//   2. checks they own the pending attachment row,
//   3. downloads the object and validates size + magic bytes (+ PDF policy),
//   4. marks the attachment ready or rejected (and deletes rejected objects).
// Until this succeeds the file is unreadable (storage RLS requires status=ready).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { validateAttachment } from '../_shared/fileValidation.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

function log(level: 'info' | 'warn' | 'error', event: string, fields: Record<string, unknown>) {
  // Structured, token-free logs (visible in Supabase → Edge Functions → Logs).
  console[level](JSON.stringify({ ts: new Date().toISOString(), fn: 'finalize-attachment', event, ...fields }));
}

// Communication (including attachments) is deferred for this release. The
// function refuses all work unless COMMUNICATION_ENABLED=true is set as an Edge
// Function secret (see migration 202611300001). Do not deploy it until then.
const COMMUNICATION_ENABLED = Deno.env.get('COMMUNICATION_ENABLED') === 'true';

Deno.serve(async (req) => {
  if (!COMMUNICATION_ENABLED) return json({ ok: false, reason: 'feature_disabled' }, 404);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ ok: false, reason: 'method_not_allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) return json({ ok: false, reason: 'misconfigured' }, 500);

  const authorization = req.headers.get('Authorization') ?? '';
  const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return json({ ok: false, reason: 'unauthenticated' }, 401);
  const userId = userData.user.id;

  let attachmentId: string | undefined;
  try {
    attachmentId = (await req.json())?.attachment_id;
  } catch {
    return json({ ok: false, reason: 'invalid_body' }, 400);
  }
  if (!attachmentId || !/^[0-9a-f-]{36}$/.test(attachmentId)) return json({ ok: false, reason: 'invalid_attachment_id' }, 400);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: row, error: rowError } = await admin
    .from('message_attachments')
    .select('id, uploader_id, storage_path, declared_mime, size_bytes, status')
    .eq('id', attachmentId)
    .maybeSingle();
  if (rowError) {
    log('error', 'lookup_failed', { attachmentId, code: rowError.code });
    return json({ ok: false, reason: 'lookup_failed' }, 500);
  }
  // Same answer for "missing" and "not yours" to avoid leaking existence.
  if (!row || row.uploader_id !== userId) return json({ ok: false, reason: 'not_found' }, 404);
  if (row.status === 'ready') return json({ ok: true, status: 'ready' });
  if (row.status !== 'pending') return json({ ok: false, reason: row.status }, 409);

  const { data: blob, error: downloadError } = await admin.storage.from('community-attachments').download(row.storage_path);
  if (downloadError || !blob) {
    log('warn', 'object_missing', { attachmentId });
    return json({ ok: false, reason: 'upload_not_found' }, 409);
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const result = validateAttachment(bytes, row.declared_mime, row.size_bytes);

  const { error: markError } = await admin.rpc('mark_attachment_processed', {
    p_attachment_id: attachmentId,
    p_ok: result.ok,
    p_verified_mime: result.detectedType,
    p_actual_size: bytes.byteLength,
    p_reason: result.reason ?? null,
  });
  if (markError) {
    log('error', 'mark_failed', { attachmentId, code: markError.code });
    return json({ ok: false, reason: 'mark_failed' }, 500);
  }
  if (!result.ok) {
    await admin.storage.from('community-attachments').remove([row.storage_path]);
    log('info', 'rejected', { attachmentId, reason: result.reason });
    return json({ ok: false, reason: result.reason }, 422);
  }
  log('info', 'accepted', { attachmentId, type: result.detectedType, bytes: bytes.byteLength });
  return json({ ok: true, status: 'ready' });
});
