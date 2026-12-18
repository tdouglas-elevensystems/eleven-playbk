// Connections check for Playbk members: is each service set up, and can Playbk do what it needs?
// Never returns key values, only whether each check passed and what to fix.
import { requireMember } from './_auth.js';
import { base } from './_brand.js';

async function supabaseCheck() {
  const url = base(), anon = (process.env.SUPABASE_ANON_KEY || '').trim(), key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const out = [];
  out.push({ name: 'Shared database', ok: !!(url && anon), detail: url && anon ? 'Connected' : 'SUPABASE_URL or SUPABASE_ANON_KEY is missing in Vercel' });
  if (!key) { out.push({ name: 'Buyer links (plans and quotes)', ok: false, detail: 'SUPABASE_SERVICE_ROLE_KEY is missing in Vercel' }); return out; }
  try {
    const r = await fetch(`${url}/rest/v1/opps?select=id&limit=1`, { headers: key.startsWith('eyJ') ? { apikey: key, Authorization: 'Bearer ' + key } : { apikey: key } });
    out.push({ name: 'Buyer links (plans and quotes)', ok: r.ok, detail: r.ok ? 'Working' : r.status === 403 ? 'The secret key cannot read deals: run the grant in supabase/schema.sql section 6' : r.status === 401 ? 'The secret key was refused: copy it again into Vercel and redeploy' : `Database returned ${r.status}` });
  } catch (e) { out.push({ name: 'Buyer links (plans and quotes)', ok: false, detail: 'Could not reach the database' }); }
  return out;
}

async function hubspotCheck() {
  const token = (process.env.HUBSPOT_TOKEN || '').trim();
  if (!token) return [{ name: 'HubSpot', ok: false, detail: 'HUBSPOT_TOKEN is missing in Vercel' }];
  let scopes = null;
  try {
    const r = await fetch('https://api.hubapi.com/oauth/v2/private-apps/get/access-token-info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tokenKey: token }) });
    if (r.ok) { const j = await r.json(); scopes = Array.isArray(j.scopes) ? j.scopes : null; }
  } catch (e) { /* fall through to a plain read test */ }
  if (scopes) {
    const has = s => scopes.includes(s);
    return [
      { name: 'HubSpot: read deals, contacts and activity', ok: has('crm.objects.deals.read') && has('crm.objects.contacts.read'), detail: has('crm.objects.deals.read') ? 'Allowed' : 'Add crm.objects.deals.read and crm.objects.contacts.read to the private app' },
      { name: 'HubSpot: update deals and save notes', ok: has('crm.objects.deals.write'), detail: has('crm.objects.deals.write') ? 'Allowed' : 'Add crm.objects.deals.write to the private app (needed for stage, close date, ARR, qualification and notes)' }
    ];
  }
  try {
    const r = await fetch('https://api.hubapi.com/crm/v3/objects/deals?limit=1', { headers: { Authorization: 'Bearer ' + token } });
    return [
      { name: 'HubSpot: read deals, contacts and activity', ok: r.ok, detail: r.ok ? 'Allowed' : `HubSpot returned ${r.status}` },
      { name: 'HubSpot: update deals and save notes', ok: null, detail: 'Could not check the key\'s permissions. If updates fail, add crm.objects.deals.write to the private app' }
    ];
  } catch (e) { return [{ name: 'HubSpot', ok: false, detail: 'Could not reach HubSpot' }]; }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST' && req.method !== 'GET') return res.status(405).json({ error: { message: 'Method not allowed' } });
  if (!(await requireMember(req, res))) return;
  const [sbc, hsc] = await Promise.all([supabaseCheck(), hubspotCheck()]);
  const checks = [
    ...sbc, ...hsc,
    { name: 'Claude (call analysis, drafts, Ask Playbk)', ok: !!process.env.ANTHROPIC_API_KEY, detail: process.env.ANTHROPIC_API_KEY ? 'Key set' : 'ANTHROPIC_API_KEY is missing in Vercel' },
    { name: 'Audio transcription', ok: process.env.OPENAI_API_KEY ? true : null, detail: process.env.OPENAI_API_KEY ? 'Key set' : 'Optional: OPENAI_API_KEY not set, so audio files cannot be transcribed' }
  ];
  return res.status(200).json({ checks, at: new Date().toISOString() });
}
