import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

// Local development only: serves the same /api handlers that Vercel deploys
// (api/**/*.js), so dev and production run identical server code. The
// server-only variables from .env are made available to them as process.env
// here; they are never exposed to the browser (only VITE_/NEXT_PUBLIC_ are).
const ROUTES = {
  '/api/create-order': './api/create-order.js',
  '/api/verify-payment': './api/verify-payment.js',
  '/api/razorpay-webhook': './api/razorpay-webhook.js',
  '/api/hackathon/register': './api/hackathon/register.js',
  '/api/hackathon/sync-sheets': './api/hackathon/sync-sheets.js',
  '/api/clubs/apply': './api/clubs/apply.js',
  '/api/clubs/status': './api/clubs/status.js',
  '/api/clubs/sync-sheets': './api/clubs/sync-sheets.js',
  '/api/sheets/sync': './api/sheets/sync.js',
};

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => resolve(raw));
    req.on('error', reject);
  });
}

function teklozyApiMiddleware(serverEnv) {
  return {
    name: 'teklozy-backend-api',
    configureServer(server) {
      for (const [key, value] of Object.entries(serverEnv)) {
        if (process.env[key] === undefined) process.env[key] = value;
      }
      for (const [route, file] of Object.entries(ROUTES)) {
        server.middlewares.use(route, async (req, res) => {
          try {
            const mod = await server.ssrLoadModule(file);
            const raw = await readRawBody(req);
            if (typeof mod.POST === 'function') {
              if (req.method !== 'POST') {
                res.statusCode = 405;
                res.end();
                return;
              }
              const request = new Request(`http://localhost${req.originalUrl || route}`, { method: 'POST', headers: req.headers, body: raw });
              const response = await mod.POST(request);
              res.statusCode = response.status;
              res.setHeader('Content-Type', 'application/json');
              res.end(await response.text());
              return;
            }
            let parsed = {};
            if (raw) {
              try { parsed = JSON.parse(raw); } catch { parsed = raw; }
            }
            req.body = parsed;
            res.status = (code) => { res.statusCode = code; return res; };
            res.json = (payload) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(payload)); return res; };
            await mod.default(req, res);
          } catch (error) {
            console.error('[Teklozy dev API]', route, error instanceof Error ? error.message : error);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: 'Something went wrong. Please try again.' }));
          }
        });
      }
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const serverEnv = loadEnv(mode, process.cwd(), '');
  return {
    envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
    plugins: [react(), teklozyApiMiddleware(serverEnv)],
    server: {
      port: 5599,
    },
  };
});
