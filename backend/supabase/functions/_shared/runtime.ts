// Deno (Supabase Edge Runtime) wiring for the payment handlers.
// Secrets are read from Edge Function secrets only (supabase secrets set ...).
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_DB_URL are injected by Supabase.
import postgres from 'npm:postgres@3.4.7';
import { createCashfreeClient, DEFAULT_API_VERSION, type CashfreeEnvironment } from './cashfree.ts';
import type { Deps } from './payments.ts';

let sql: ReturnType<typeof postgres> | null = null;

function env(name: string, fallback = ''): string {
  return (Deno.env.get(name) ?? fallback).trim();
}

export function makeDeps(): Deps {
  const environment = (env('CASHFREE_ENV', 'SANDBOX').toUpperCase() === 'PRODUCTION' ? 'PRODUCTION' : 'SANDBOX') as CashfreeEnvironment;
  const supabaseUrl = env('SUPABASE_URL').replace(/\/$/, '');
  const anonKey = env('SUPABASE_ANON_KEY');
  const appId = env('CASHFREE_APP_ID');
  const secretKey = env('CASHFREE_SECRET_KEY');
  if (!sql) sql = postgres(env('SUPABASE_DB_URL'), { max: 2, prepare: false, idle_timeout: 20 });
  const db = sql;
  return {
    settings: {
      environment,
      productionEnabled: env('PAYMENTS_PRODUCTION_ENABLED') === 'true',
      secretKey,
      appUrl: env('APP_URL').replace(/\/$/, ''),
      notifyUrl: env('CASHFREE_NOTIFY_URL', `${supabaseUrl}/functions/v1/cashfree-webhook`),
      allowedOrigins: env('ALLOWED_ORIGINS').split(',').map((s) => s.trim()).filter(Boolean),
      cronSecret: env('CRON_SECRET'),
      eventId: 'teklozy-hackathon-2026',
    },
    cashfree: appId && secretKey
      ? createCashfreeClient({ environment, appId, secretKey, apiVersion: env('CASHFREE_API_VERSION', DEFAULT_API_VERSION) })
      : null,
    db: {
      async call(fn, args) {
        if (!/^[a-z_]+$/.test(fn)) throw new Error('bad function name');
        const placeholders = args.map((_, i) => `$${i + 1}`).join(', ');
        const rows = await db.unsafe(`select payments.${fn}(${placeholders}) as r`, args as never[]);
        return rows[0]?.r;
      },
      async query(text, args) {
        return await db.unsafe(text, args as never[]);
      },
    },
    async authenticate(token) {
      const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
        headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return null;
      const user = await res.json();
      return user?.id ? { id: String(user.id) } : null;
    },
    log(event, detail = {}) {
      // Structured, secret-free logs (no tokens, keys, card or customer data).
      console.log(JSON.stringify({ at: new Date().toISOString(), event, ...detail }));
    },
  };
}
