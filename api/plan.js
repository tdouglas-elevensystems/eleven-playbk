// Read-only buyer view of a deal's Mutual Action Plan, opened from a private link (/api/plan?t=...).
// The link holds a long random token saved on the deal (data.map.shareToken). Stopping sharing in
// Playbk clears the token and the link stops working. Only dates, owners, actions and status are shown:
// no qualification, pricing, notes or internal fields ever leave Playbk through this route.
// Needs Vercel env vars SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (server-side only).

const base = () => (process.env.SUPABASE_URL || '').trim().replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 160 3048 380" role="img" aria-label="Eleven Systems" style="height:22px;width:auto;display:block;fill:#161616"> <defs> <clipPath id="clip-Horizontal_Black"> <rect width="3048" height="700"/> </clipPath> </defs> <g id="Horizontal_Black" data-name="Horizontal Black" clip-path="url(#clip-Horizontal_Black)"> <g id="Group_69016" data-name="Group 69016" transform="translate(0 172)"> <path id="Path_11009" data-name="Path 11009" d="M113.671,278.239l-11.287-11.288L72.156,236.723,64.3,228.869,38.584,203.151,27.644,192.213,13.437,178,27.644,163.8l10.939-10.939,25.231-25.237,13.465-13.463,25.1-25.1,11.3-11.3,20.653-20.647,16.194-16.2L178,13.432l30.085,30.086,13.591,13.6L242.329,77.76l11.3,11.3,25.564,25.569,7.9,7.9,5.1,5.1,25.242,25.242L328.359,163.8,342.567,178l-14.208,14.208-10.934,10.934-27.46,27.46-7.855,7.854-28.485,28.49-75.62,75.621ZM178.005,0,144.412,33.6l-9.1,9.107L100.25,77.76l-11.3,11.3L70.075,107.935l-6.265,6.259-1.637,1.637L38.584,139.42,27.644,150.364,0,178.01l6.718,6.713.005-.005,20.922,20.922,10.939,10.939,19.11,19.11,42.551,42.551L178.005,356l77.759-77.76,11.283-11.287,21.666-21.666,7.861-7.854,20.852-20.858,31.855-31.855.006.005L356,178.01,228.393,50.4l.006-.005L215.7,37.7Z" transform="translate(0 0)"/> <g id="Layer_1" transform="translate(90.315 90.315)"> <g id="Group_54326" data-name="Group 54326" transform="translate(0 0)"> <path id="Path_8566" data-name="Path 8566" d="M107.9,156.739l41.717-41.716L109.76,74.9Z" transform="translate(25.752 -27.338)"/> <path id="Path_8567" data-name="Path 8567" d="M156.976,68.426,145.284,57,57.6,144.684l34.277,34.277Z" transform="translate(-57.6 -57)"/> <path id="Path_8568" data-name="Path 8568" d="M137.034,75.991,125.342,64.3,81.5,195.827l24.18,24.445,9.034-8.768Z" transform="translate(-17.995 -44.903)"/> </g> </g> </g> <path id="Path_11719" data-name="Path 11719" d="M-1282.4-4.418V-198.862h147.353v30.556H-1247.48v50.556h99.655V-87.2h-99.655v52.222h113.851V-4.418Zm190.225,0V-198.862h34.922V-35.529h104.482V-4.418Zm175.745,0V-198.862h147.353v30.556H-881.51v50.556h99.655V-87.2H-881.51v52.222h113.851V-4.418Zm255.81,1.389-82.62-195.833h38.613l59.907,149.444L-585.1-198.862h37.761L-629.675-3.029Zm147.353-1.389V-198.862h147.353v30.556H-478.346v50.556h99.655V-87.2h-99.655v52.222H-364.5V-4.418Zm190.225,0V-198.862h32.367L-184.208-64.418V-198.862h34.354V-4.418H-179.1L-288.689-142.751V-4.418ZM55.987-1.64q-47.414,0-82.9-31.111L-5.907-57.2Q23.9-31.918,56.839-31.918q16.183,0,25.695-6.806t9.511-17.639v-.556q0-10.833-9.085-17.222T47.186-86.64a271.623,271.623,0,0,1-28.392-8.333A82.159,82.159,0,0,1-1.648-105.807a39.179,39.179,0,0,1-13.2-16.25q-4.117-9.583-4.117-22.639v-.556q0-25,19.022-40.694T48.889-201.64q40.884,0,72.115,24.444l-18.739,25.833q-27.54-20-53.944-20-14.764,0-23.565,6.528t-8.8,16.528v.556a19.925,19.925,0,0,0,9.511,17.639q9.511,6.25,37.9,12.917Q96.3-109.418,111.635-96.5t15.332,36.25v.556q0,26.944-19.59,42.5T55.987-1.64ZM218.1-4.418V-81.084L139.175-198.862h41.452l55.364,85.833,56.216-85.833h40.032L253.31-81.918v77.5ZM422.525-1.64q-47.414,0-82.9-31.111L360.631-57.2q29.811,25.278,62.746,25.278,16.183,0,25.695-6.806t9.511-17.639v-.556q0-10.833-9.085-17.222t-35.774-12.5a271.622,271.622,0,0,1-28.392-8.333,82.159,82.159,0,0,1-20.442-10.833,39.179,39.179,0,0,1-13.2-16.25q-4.117-9.583-4.117-22.639v-.556q0-25,19.022-40.694t48.834-15.694q40.884,0,72.115,24.444L468.8-151.362q-27.54-20-53.944-20-14.764,0-23.565,6.528t-8.8,16.528v.556A19.925,19.925,0,0,0,392-130.112q9.511,6.25,37.9,12.917,32.934,7.778,48.266,20.694T493.5-60.251v.556q0,26.944-19.59,42.5T422.525-1.64ZM579.248-4.418V-167.2h-63.03v-31.667H677.483V-167.2h-63.03V-4.418Zm135.145,0V-198.862H861.746v30.556H749.315v50.556H848.97V-87.2H749.315v52.222H863.166V-4.418Zm190.225,0V-198.862h37.193l60.475,91.944,60.475-91.944h37.193V-4.418h-34.922V-143.862L1002.286-52.2h-1.136l-62.178-91.111V-4.418Zm316,2.778q-47.414,0-82.9-31.111l21.01-24.444q29.811,25.278,62.746,25.278,16.184,0,25.695-6.806t9.511-17.639v-.556q0-10.833-9.085-17.222t-35.774-12.5a271.628,271.628,0,0,1-28.392-8.333,82.158,82.158,0,0,1-20.442-10.833,39.18,39.18,0,0,1-13.2-16.25q-4.117-9.583-4.117-22.639v-.556q0-25,19.023-40.694t48.834-15.694q40.884,0,72.115,24.444L1266.9-151.362q-27.54-20-53.944-20-14.764,0-23.565,6.528t-8.8,16.528v.556a19.925,19.925,0,0,0,9.511,17.639q9.511,6.25,37.9,12.917,32.934,7.778,48.266,20.694t15.332,36.25v.556q0,26.944-19.59,42.5T1220.618-1.64Z" transform="translate(1756.402 452.64)"/> </g> </svg>`;
const STATUS = { 'Done': ['#00B300', 'Done'], 'In progress': ['#1175B6', 'In progress'], 'Blocked': ['#FF3B30', 'Blocked'], 'Open': ['#808080', 'Open'] };

function page(title, inner) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>${esc(title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#fff;color:#353535;font:15px/1.55 Arial,Helvetica,sans-serif}
.wrap{max-width:960px;margin:0 auto;padding:28px 20px 48px}
header{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding-bottom:18px;border-bottom:1px solid #CCCCCC}
.tag{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#808080;font-weight:700}
h1{font-size:28px;line-height:1.15;color:#161616;margin:28px 0 6px}
.lead{color:#454545;margin:0 0 24px}
.label{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#1175B6;font-weight:700;border-bottom:1px solid #1175B6;padding-bottom:6px;margin:0 0 12px}
.scroll{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:14px}
th{background:#161616;color:#fff;text-align:left;font-size:12px;padding:9px 10px;white-space:nowrap}
td{padding:10px;border-bottom:1px solid #CCCCCC;vertical-align:top}
.st{display:inline-block;font-size:12px;font-weight:700;white-space:nowrap}
.empty{color:#808080}
footer{margin-top:36px;padding-top:14px;border-top:1px solid #CCCCCC;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:#808080}
@media(max-width:600px){table,thead,tbody,tr,td{display:block}thead{display:none}tr{border-bottom:1px solid #CCCCCC;padding:8px 0}td{border:0;padding:3px 0}td::before{content:attr(data-l);display:inline-block;width:8.5em;color:#808080;font-size:12px}}
</style></head><body><div class="wrap">
<header>${LOGO}<span class="tag">Mutual Action Plan</span></header>
${inner}
<footer>ELEVEN SYSTEMS | elevensystems.com | CONFIDENTIAL</footer>
</div></body></html>`;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  const gone = msg => res.status(404).send(page('Plan not available', `<h1>This plan link isn't active</h1><p class="lead">${esc(msg)}</p>`));
  if (req.method !== 'GET') return res.status(405).send(page('Not allowed', '<h1>Not allowed</h1>'));
  const t = String((req.query && req.query.t) || '');
  if (!/^[A-Za-z0-9_-]{24,80}$/.test(t)) return gone('Ask your Eleven contact for a current link.');
  const url = base(), key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) return res.status(503).send(page('Not set up', '<h1>Sharing is not set up yet</h1><p class="lead">Your Eleven contact needs to finish setting up plan sharing.</p>'));
  let rows;
  try {
    const r = await fetch(`${url}/rest/v1/opps?select=data&data->data->map->>shareToken=eq.${encodeURIComponent(t)}&limit=1`,
      { headers: key.startsWith('eyJ') ? { apikey: key, Authorization: 'Bearer ' + key } : { apikey: key } });   // legacy service_role JWT, or a new sb_secret_ key
    if (!r.ok) {
      const body = (await r.text()).slice(0, 300);
      console.error('plan lookup failed', r.status, body);
      const e = new Error('lookup failed'); e.code = r.status; e.hint = /api key|jwt|unauthor/i.test(body) ? 'key' : ''; throw e;
    }
    rows = await r.json();
  } catch (e) {
    const ref = 'Ref ' + (e.code || 'net') + (e.hint ? '-' + e.hint : '');
    return res.status(503).send(page('Try again', `<h1>Something went wrong</h1><p class="lead">Please try the link again in a minute.</p><p class="empty" style="font-size:12px">${esc(ref)}</p>`));
  }
  const opp = rows && rows[0] && rows[0].data;
  const map = opp && opp.data && opp.data.map;
  if (!map || map.shareToken !== t) return gone('Ask your Eleven contact for a current link.');
  const sn = (opp.data && opp.data.snapshot) || {};
  const account = sn.firmName || opp.name || 'Your plan';
  const items = (map.rows || []).filter(r => (r.action || '').trim());
  const rowsHTML = items.length ? items.map(r => {
    const s = STATUS[r.status] || STATUS.Open;
    return `<tr><td data-l="Date">${esc(r.date || '')}</td><td data-l="Action">${esc(r.action)}</td><td data-l="Eleven">${esc(r.ownerEleven || '')}</td><td data-l="Your team">${esc(r.ownerAccount || '')}</td><td data-l="Status"><span class="st" style="color:${s[0]}">${s[1]}</span></td></tr>`;
  }).join('') : '';
  const updated = opp.updatedAt ? new Date(opp.updatedAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/Los_Angeles' }) : '';
  return res.status(200).send(page(`${account} | Mutual Action Plan`, `
<h1>${esc(account)} and Eleven</h1>
<p class="lead">The steps we agreed, who owns each one, and where it stands.${updated ? ` Updated ${esc(updated)}.` : ''}</p>
<div class="label">Plan</div>
${items.length ? `<div class="scroll"><table><thead><tr><th>Date</th><th>Action</th><th>Eleven</th><th>Your team</th><th>Status</th></tr></thead><tbody>${rowsHTML}</tbody></table></div>`
  : '<p class="empty">No steps have been added yet.</p>'}`));
}
