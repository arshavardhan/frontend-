import { handleRetryClubSheetsSync } from '../../backend/server/clubsApplyHandler.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }
  try {
    const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
    const result = await handleRetryClubSheetsSync({ authHeader, env: process.env });
    return res.status(result.statusCode).json(result.body);
  } catch (error) {
    console.error('[Teklozy API] api/clubs/sync-sheets.js', error instanceof Error ? error.message : '');
    return res.status(500).json({
      ok: false,
      error: 'Something went wrong. Please try again.',
    });
  }
}
