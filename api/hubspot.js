import { requireMember } from './_auth.js';
// Read-only HubSpot bridge for Playbk (Phase 1).
// Holds the HubSpot service key server-side (Vercel env var HUBSPOT_TOKEN); the browser never sees it.
// Actions (POST JSON):
//   { action: 'list' }            -> open deals in the EFO Pipeline
//   { action: 'deal', id: '123' } -> one deal with its contacts, company and owner
// This route never writes to HubSpot.

const HS = 'https://api.hubapi.com';
const PIPELINE = 'default';
const STAGE = {
  appointmentscheduled: 'discovery',
  '3882034920': 'qualification',
  presentationscheduled: 'alignment',
  qualifiedtobuy: 'scope',
  '3929581291': 'commitment',
  closedwon: 'won',
  closedlost: 'lost',
  '3814919913': 'deferred'
};
const OPEN = new Set(['discovery', 'qualification', 'alignment', 'scope', 'commitment']);
const DEAL_URL = 'https://app.hubspot.com/contacts/242305422/record/0-3/';

async function hs(path, token, opts = {}) {
  const r = await fetch(HS + path, {
    ...opts,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(opts.headers || {}) }
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  if (!r.ok) {
    const msg = (data && (data.message || data.error)) || `HubSpot returned ${r.status}`;
    const err = new Error(msg);
    err.status = r.status;
    throw err;
  }
  return data;
}

const day = v => (v ? String(v).slice(0, 10) : null);
const num = v => (v === null || v === undefined || v === '' || isNaN(Number(v)) ? null : Number(v));

const ownerCache = new Map();
async function ownerName(id, token) {
  if (!id) return '';
  if (ownerCache.has(id)) return ownerCache.get(id);
  try {
    const o = await hs(`/crm/v3/owners/${encodeURIComponent(id)}`, token);
    const name = [o.firstName, o.lastName].filter(Boolean).join(' ') || o.email || '';
    ownerCache.set(id, name);
    return name;
  } catch (e) { return ''; }
}

async function listDeals(token) {
  const out = [];
  let after;
  for (let page = 0; page < 10; page++) {
    const body = {
      filterGroups: [{ filters: [{ propertyName: 'pipeline', operator: 'EQ', value: PIPELINE }] }],
      properties: ['dealname', 'dealstage', 'amount', 'closedate', 'hubspot_owner_id'],
      sorts: [{ propertyName: 'createdate', direction: 'DESCENDING' }],
      limit: 100
    };
    if (after) body.after = after;
    const r = await hs('/crm/v3/objects/deals/search', token, { method: 'POST', body: JSON.stringify(body) });
    (r.results || []).forEach(d => {
      const p = d.properties || {};
      const stage = STAGE[p.dealstage] || '';
      if (!OPEN.has(stage)) return;
      out.push({ id: String(d.id), name: String(p.dealname || '').trim(), stage, amount: num(p.amount), close: day(p.closedate), ownerId: p.hubspot_owner_id || '' });
    });
    after = r.paging && r.paging.next && r.paging.next.after;
    if (!after) break;
  }
  const owners = [...new Set(out.map(d => d.ownerId).filter(Boolean))];
  const names = Object.fromEntries(await Promise.all(owners.map(async id => [id, await ownerName(id, token)])));
  return out.map(({ ownerId, ...d }) => ({ ...d, owner: names[ownerId] || '' }));
}

async function getDeal(id, token) {
  const props = ['dealname', 'dealstage', 'amount', 'closedate', 'hs_next_step', 'notes_last_contacted', 'hubspot_owner_id', 'pipeline'];
  const d = await hs(`/crm/v3/objects/deals/${id}?properties=${props.join(',')}&associations=contacts,companies`, token);
  const p = d.properties || {};
  const assoc = d.associations || {};
  const contactIds = ((assoc.contacts && assoc.contacts.results) || []).map(x => String(x.id));
  const companyIds = ((assoc.companies && assoc.companies.results) || []).map(x => String(x.id));

  let contacts = [];
  if (contactIds.length) {
    const r = await hs('/crm/v3/objects/contacts/batch/read', token, {
      method: 'POST',
      body: JSON.stringify({ properties: ['firstname', 'lastname', 'jobtitle', 'email', 'phone'], inputs: [...new Set(contactIds)].slice(0, 50).map(x => ({ id: x })) })
    });
    contacts = (r.results || []).map(c => {
      const q = c.properties || {};
      return {
        id: String(c.id),
        name: [q.firstname, q.lastname].filter(Boolean).join(' ').trim() || q.email || '',
        title: q.jobtitle || '', email: q.email || '', phone: q.phone || ''
      };
    }).filter(c => c.name);
  }

  let company = null;
  if (companyIds.length) {
    try {
      const c = await hs(`/crm/v3/objects/companies/${companyIds[0]}?properties=name,state,country,domain`, token);
      const q = c.properties || {};
      company = { id: String(c.id), name: q.name || '', state: q.state || '', country: q.country || '', domain: q.domain || '' };
    } catch (e) { company = null; }
  }

  return {
    id: String(d.id),
    name: String(p.dealname || '').trim(),
    pipeline: p.pipeline || '',
    stage: STAGE[p.dealstage] || '',
    amount: num(p.amount),
    close: day(p.closedate),
    next: p.hs_next_step || '',
    lastContact: p.notes_last_contacted || null,
    owner: await ownerName(p.hubspot_owner_id, token),
    company,
    contacts,
    url: DEAL_URL + d.id
  };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: { message: 'Method not allowed' } });
  if (!(await requireMember(req, res))) return;
  const token = process.env.HUBSPOT_TOKEN;
  if (!token) return res.status(500).json({ error: { message: 'HUBSPOT_TOKEN is not configured in Vercel' } });

  const body = req.body || {};
  try {
    if (body.action === 'list') return res.status(200).json({ deals: await listDeals(token) });
    if (body.action === 'deal') {
      const id = String(body.id || '').trim();
      if (!/^\d{3,20}$/.test(id)) return res.status(400).json({ error: { message: 'Invalid HubSpot deal ID' } });
      return res.status(200).json({ deal: await getDeal(id, token) });
    }
    return res.status(400).json({ error: { message: 'Unknown action' } });
  } catch (e) {
    const status = e.status === 404 ? 404 : e.status === 401 || e.status === 403 ? 502 : 500;
    const message = e.status === 404 ? 'That HubSpot deal was not found'
      : e.status === 401 || e.status === 403 ? 'HubSpot refused the key. Check HUBSPOT_TOKEN and its scopes.'
      : e.message;
    return res.status(status).json({ error: { message } });
  }
}
