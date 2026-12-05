import { handleRetryHackathonSheetsSync } from '../../backend/server/hackathonRegisterHandler.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
    const result = await handleRetryHackathonSheetsSync({
      authHeader,
      env: process.env,
    });
    return res.status(result.statusCode).json(result.body);
  } catch (error) {
    console.error('[Teklozy API] api/hackathon/sync-sheets.js', error instanceof Error ? error.message : '');
    return res.status(500).json({
      ok: false,
      error: 'Something went wrong. Please try again.',
    });
  }
}
