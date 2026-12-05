import { requireRole } from '../../backend/server/supabaseAuth.js';
import {
  syncHackathonRegistrationToSheet,
  syncClubApplicationToSheet,
} from '../../backend/server/sheetsHandler.js';

// Manual Google Sheets append for management only. Registrations and club
// applications are synced automatically by their own endpoints; this route
// previously accepted anonymous requests and let anyone write rows into the
// organisers' sheets.
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
    const auth = await requireRole(authHeader, ['management'], process.env);
    if (auth.error) return res.status(auth.error.statusCode).json(auth.error.body);

    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const { type, payload } = body;

    if (!type || !payload || typeof payload !== 'object') {
      return res.status(400).json({ ok: false, error: 'Missing type or payload.' });
    }

    if (type === 'hackathon') {
      if (!process.env.GOOGLE_HACKATHON_SHEET_ID) {
        return res.status(200).json({ ok: false, skipped: true, reason: 'GOOGLE_HACKATHON_SHEET_ID is not configured yet.' });
      }
      await syncHackathonRegistrationToSheet(payload, process.env);
      return res.status(200).json({ ok: true });
    }

    if (type === 'club') {
      if (!process.env.GOOGLE_CLUBS_SHEET_ID) {
        return res.status(200).json({ ok: false, skipped: true, reason: 'GOOGLE_CLUBS_SHEET_ID is not configured yet.' });
      }
      await syncClubApplicationToSheet(payload, process.env);
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ ok: false, error: 'Unsupported sync type.' });
  } catch (error) {
    console.error('[Teklozy API] api/sheets/sync.js', error instanceof Error ? error.message : '');
    return res.status(500).json({ ok: false, error: 'Google Sheets sync failed.' });
  }
}
