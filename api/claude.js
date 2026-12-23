import { requireMember } from './_auth.js';
// Model is enforced here so a retirement is a one-line fix (or a Vercel env var change).
// Set CLAUDE_MODEL in Vercel project settings to override without editing code.
export const DEFAULT_MODEL = 'claude-sonnet-5-5';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!(await requireMember(req, res))) return;

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: { message: 'ANTHROPIC_API_KEY not configured' } });
  }

  const body = { ...(req.body || {}), model: process.env.CLAUDE_MODEL || DEFAULT_MODEL };
  // Current models reject sampling params; strip them so old front-end calls can't break.
  delete body.temperature; delete body.top_p; delete body.top_k;

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify(body)
    });

    const data = await response.json();
    return res.status(response.status).json(data);
  } catch (err) {
    return res.status(500).json({ error: { message: err.message } });
  }
}
