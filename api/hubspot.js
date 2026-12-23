import { requireMember } from './_auth.js';
// Read-only HubSpot bridge for Playbk (Phase 1).
// Holds the HubSpot service key server-side (Vercel env var HUBSPOT_TOKEN); the browser never sees it.
// Actions (POST JSON):
//   { action: 'list' }            -> open deals in the EFO Pipeline
//   { action: 'deal', id: '123' } -> one deal with its contacts, company and owner
//   { action: 'activity', id: '123' } -> the deal's notes, meetings and calls (e.g. Sybill summaries), newest first
//   { action: 'update', id: '123', close, stage, amount, meddpicc_score, economic_buyer_confirmed, meddpicc_last_reviewed, segment }
//      -> writes only these deal fields (never owner, contacts or anything else)
//   { action: 'note', id: '123', kind, date, participants, summary, text } -> saves a note on the deal (manual comms added in Playbk)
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

export async function hs(path, token, opts = {}) {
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

// Notes, meetings and calls logged on a deal, as plain text for Comms Analysis
const ACT = {
  notes:    { props: ['hs_note_body', 'hs_timestamp'], kind: 'Note', title: () => 'Note', body: p => p.hs_note_body },
  meetings: { props: ['hs_meeting_title', 'hs_meeting_body', 'hs_internal_meeting_notes', 'hs_timestamp', 'hs_meeting_start_time'], kind: 'Meeting',
              title: p => p.hs_meeting_title || 'Meeting', body: p => [p.hs_meeting_body, p.hs_internal_meeting_notes].filter(Boolean).join('\n\n') },
  calls:    { props: ['hs_call_title', 'hs_call_body', 'hs_timestamp'], kind: 'Call', title: p => p.hs_call_title || 'Call', body: p => p.hs_call_body }
};
const plain = html => String(html || '')
  .replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h\d)>/gi, '\n').replace(/<li[^>]*>/gi, '- ')
  .replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/\n{3,}/g, '\n\n').trim();
export async function getActivity(id, token) {
  const out = [], denied = [];
  for (const [type, cfg] of Object.entries(ACT)) {
    try {
      const a = await hs(`/crm/v4/objects/deals/${id}/associations/${type}?limit=100`, token);
      const ids = (a.results || []).map(r => String(r.toObjectId)).slice(0, 50);
      if (!ids.length) continue;
      const r = await hs(`/crm/v3/objects/${type}/batch/read`, token, { method: 'POST', body: JSON.stringify({ properties: cfg.props, inputs: ids.map(x => ({ id: x })) }) });
      (r.results || []).forEach(o => {
        const p = o.properties || {}, text = plain(cfg.body(p));
        if (!text) return;
        out.push({ id: type + ':' + o.id, kind: cfg.kind, title: plain(cfg.title(p)).slice(0, 140), at: p.hs_meeting_start_time || p.hs_timestamp || o.createdAt || null, text: text.slice(0, 60000) });
      });
    } catch (e) {
      if (e.status === 403) denied.push(type); else throw e;
    }
  }
  out.sort((x, y) => String(y.at || '').localeCompare(String(x.at || '')));
  return { items: out.slice(0, 30), denied };
}

const escH = v => String(v == null ? '' : v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SEGMENTS = new Set(['sfo', 'mfo', 'advisor_led_family', 'institutional_wealth', 'partner']);
const TO_HS = Object.fromEntries(Object.entries(STAGE).map(([k, v]) => [v, k]));
async function updateDeal(id, b, token) {
  const props = {};
  if (b.close != null) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.close))) { const e = new Error('Invalid close date'); e.status = 400; throw e; }
    props.closedate = `${b.close}T20:00:00.000Z`;   // midday Pacific, so the date shows the same everywhere
  }
  if (b.stage != null) {
    if (!TO_HS[b.stage]) { const e = new Error('Unknown stage'); e.status = 400; throw e; }
    props.dealstage = TO_HS[b.stage];
  }
  // Qualification and value fields Playbk owns (same fields the weekly sync used to write)
  if (b.amount != null) { const n = Number(b.amount); if (!(n > 0) || n > 1e9) { const e = new Error('Invalid amount'); e.status = 400; throw e; } props.amount = String(Math.round(n)); }
  if (b.meddpicc_score != null) { const n = Math.round(Number(b.meddpicc_score)); if (!(n >= 0 && n <= 100)) { const e = new Error('Invalid score'); e.status = 400; throw e; } props.meddpicc_score = String(n); }
  if (b.economic_buyer_confirmed != null) props.economic_buyer_confirmed = b.economic_buyer_confirmed ? 'true' : 'false';
  if (b.meddpicc_last_reviewed != null) { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.meddpicc_last_reviewed))) { const e = new Error('Invalid review date'); e.status = 400; throw e; } props.meddpicc_last_reviewed = b.meddpicc_last_reviewed; }
  if (b.segment != null) { if (!SEGMENTS.has(b.segment)) { const e = new Error('Unknown segment'); e.status = 400; throw e; } props.segment = b.segment; }
  if (!Object.keys(props).length) { const e = new Error('Nothing to update'); e.status = 400; throw e; }
  const r = await hs(`/crm/v3/objects/deals/${id}`, token, { method: 'PATCH', body: JSON.stringify({ properties: props }) });
  const p = (r && r.properties) || {};
  return { stage: STAGE[p.dealstage] || p.dealstage || null, close: p.closedate ? String(p.closedate).slice(0, 10) : null };
}
async function addNote(id, b, token, who) {
  const kind = ['Call', 'Email', 'Proposal'].includes(b.kind) ? b.kind : 'Comms';
  const head = `<p><strong>${escH(kind)} logged from Playbk</strong>${b.date ? ' · ' + escH(b.date) : ''}${who ? ' · by ' + escH(who) : ''}</p>`;
  const parts = b.participants ? `<p>Participants: ${escH(String(b.participants).slice(0, 500))}</p>` : '';
  const sum = b.summary ? `<p><strong>Summary:</strong> ${escH(String(b.summary).slice(0, 3000))}</p>` : '';
  let text = String(b.text || '').slice(0, 40000);
  const body = head + parts + sum + (text ? `<p><strong>Original:</strong></p><p>${escH(text).replace(/\n/g, '<br>')}</p>` : '');
  const r = await hs('/crm/v3/objects/notes', token, { method: 'POST', body: JSON.stringify({
    properties: { hs_timestamp: new Date().toISOString(), hs_note_body: body },
    associations: [{ to: { id }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 214 }] }]
  }) });
  return { noteId: r && r.id };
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
    if (body.action === 'activity') {
      const id = String(body.id || '').trim();
      if (!/^\d{3,20}$/.test(id)) return res.status(400).json({ error: { message: 'Invalid HubSpot deal ID' } });
      return res.status(200).json(await getActivity(id, token));
    }
    if (body.action === 'update') {
      const id = String(body.id || '').trim();
      if (!/^\d{3,20}$/.test(id)) return res.status(400).json({ error: { message: 'Invalid HubSpot deal ID' } });
      try { return res.status(200).json(await updateDeal(id, body, token)); }
      catch (e) {
        if (e.status === 403) return res.status(403).json({ error: { message: 'the HubSpot key can read deals but not change them (add the deal write scope)' } });
        if (e.status === 400) return res.status(400).json({ error: { message: e.message } });
        throw e;
      }
    }
    if (body.action === 'note') {
      const id = String(body.id || '').trim();
      if (!/^\d{3,20}$/.test(id)) return res.status(400).json({ error: { message: 'Invalid HubSpot deal ID' } });
      if (!String(body.text || body.summary || '').trim()) return res.status(400).json({ error: { message: 'Nothing to save' } });
      try { return res.status(200).json(await addNote(id, body, token, String(body.by || '').slice(0, 120))); }
      catch (e) {
        if (e.status === 403) return res.status(403).json({ error: { message: 'the HubSpot key can read but not write notes (add the deal write scope)' } });
        throw e;
      }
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
