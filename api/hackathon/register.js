import { handleHackathonRegistration } from '../../backend/server/hackathonRegisterHandler.js';

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
    const result = await handleHackathonRegistration({
      body,
      authHeader,
      env: process.env,
    });
    return res.status(result.statusCode).json(result.body);
  } catch (error) {
    console.error('[Teklozy API] api/hackathon/register.js', error instanceof Error ? error.message : '');
    return res.status(500).json({
      ok: false,
      error: 'Something went wrong. Please try again.',
    });
  }
}
