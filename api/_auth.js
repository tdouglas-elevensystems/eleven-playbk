// Shared check for Playbk API routes: the caller must be signed in to Playbk
// and be on the members list (supabase/schema.sql). Files starting with "_" are not routes.
// If Supabase isn't configured, routes behave as before (protected only by Vercel Authentication).

const base = () => (process.env.SUPABASE_URL || '').trim().replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '');

export async function requireMember(req, res) {
  const url = base();
  const anon = (process.env.SUPABASE_ANON_KEY || '').trim();
  if (!url || !anon) return true;

  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) { res.status(401).json({ error: { message: 'Please sign in to Playbk again.' } }); return false; }

  try {
    const r = await fetch(url + '/rest/v1/rpc/is_playbk_member', {
      method: 'POST',
      headers: { apikey: anon, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: '{}'
    });
    if (r.status === 401) { res.status(401).json({ error: { message: 'Please sign in to Playbk again.' } }); return false; }
    const ok = r.ok && (await r.json()) === true;
    if (!ok) { res.status(403).json({ error: { message: 'This account does not have access to Playbk.' } }); return false; }
    return true;
  } catch (e) {
    res.status(503).json({ error: { message: 'Could not check your Playbk sign-in: ' + e.message } });
    return false;
  }
}
