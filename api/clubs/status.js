import { handleClubApplicationStatusUpdate } from '../../backend/server/clubsApplyHandler.js';

export default async function handler(req, res) {
  if (req.method !== 'PATCH' && req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
    const result = await handleClubApplicationStatusUpdate({ body, authHeader, env: process.env });
    return res.status(result.statusCode).json(result.body);
  } catch (error) {
    console.error('[Teklozy API] api/clubs/status.js', error instanceof Error ? error.message : '');
    return res.status(500).json({
      ok: false,
      error: 'Something went wrong. Please try again.',
    });
  }
}
