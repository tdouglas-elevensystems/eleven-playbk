// Deal Inspector rules (not a route). Pure functions: the call on each deal is made here, by fixed rules
// anyone can read. Claude only supplies evidence from call summaries; it never sets the call.
export const DAY = 86400000;
const OPEN = ['discovery', 'qualification', 'alignment', 'scope', 'commitment'];
const STAGE_FC = { discovery: 'Pipeline', qualification: 'Pipeline', alignment: 'Upside', scope: 'Upside', commitment: 'Commit' };
const LATE = new Set(['alignment', 'scope', 'commitment']);

export function parseDay(str) {
  const s = String(str || '').trim();
  if (!s) return null;
  const yr = y => (+y < 100 ? +y + 2000 : +y);
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (m) return Date.UTC(yr(m[3]), +m[1] - 1, +m[2], 20);
  m = s.match(/^Q([1-4])\s*(?:FY)?\s*'?(\d{2}|\d{4})$/i);
  if (m) return Date.UTC(yr(m[2]), +m[1] * 3, 0, 20);
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], 20);
  if (!/\d{4}/.test(s)) return null;          // "next week" or "Jan 5" is not a firm date
  const t = Date.parse(s);
  return isNaN(t) ? null : t;
}
export const fmtDay = t => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Los_Angeles' });
export const stageOf = o => (o && o.data && o.data.deal && o.data.deal.stage) || '';
export const isOpen = o => !!(o && o.data && !o.archived && OPEN.includes(stageOf(o)));
export function forecastOf(o) { const dl = o.data.deal || {}; return dl.fcCall || STAGE_FC[dl.stage] || ''; }
const yesIn = (o, sec) => { const a = (o.data.meddpicc && o.data.meddpicc.meddAnswers) || {}; return [0, 1, 2, 3].filter(i => a[`${sec}_${i}`] === 'yes').length; };
export const meddYes = o => Object.values((o.data.meddpicc && o.data.meddpicc.meddAnswers) || {}).filter(v => v === 'yes').length;

// "Melville FO" -> "melville", so a meeting titled "Melville | Eleven Demo" can be matched to the deal
export const squash = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
export function dealKey(name) {
  const base = String(name || '').split(/\s[-|–]\s/)[0].replace(/\b(single|multi|family|office|offices|fo|sfo|mfo|capital|partners|group|holdings|llc|inc)\b/gi, ' ');
  const k = squash(base);
  return k.length >= 5 ? k : '';
}
export function matchMeetings(name, meetings) {
  const k = dealKey(name);
  return k ? meetings.filter(m => squash(m.title).includes(k)) : [];
}

// ai: { buyer: {status, evidence, source}, next_step: {date, what, source} } or null
export function inspect(o, { items = [], meetings = [], ai = null, now = Date.now() } = {}) {
  const x = o.data, dl = x.deal || {}, stage = dl.stage, late = LATE.has(stage), checks = [];
  const add = (id, label, state, detail, source) => checks.push({ id, label, state, detail, ...(source ? { source } : {}) });

  // 1. Economic buyer
  const eb = yesIn(o, 'economic_buyer'), said = ai && ai.buyer;
  if (said && said.status === 'yes') add('buyer', 'Economic buyer', 'ok', said.evidence, said.source);
  else if (eb === 4) add('buyer', 'Economic buyer', 'ok', 'All four questions confirmed in Playbk');
  else add('buyer', 'Economic buyer', late && eb < 2 ? 'bad' : 'warn', `${eb} of 4 questions confirmed` + (said && said.status === 'no' ? `. ${said.evidence}` : ', and no call shows them engaged'), said && said.status === 'no' ? said.source : null);

  // 2. Paper and decision process
  const pd = yesIn(o, 'paper_process') + yesIn(o, 'decision_process');
  add('process', 'Paper and decision process', pd >= 6 ? 'ok' : pd >= 3 || !late ? 'warn' : 'bad', `${pd} of 8 questions confirmed`);

  // 3. Dated next step
  const rows = ((x.map && x.map.rows) || []).filter(r => r && !/done|complete|closed/i.test(r.status || '')).map(r => ({ t: parseDay(r.date), what: r.action })).filter(r => r.t && r.t >= now - DAY);
  const mine = matchMeetings(o.name, meetings);
  const booked = mine.filter(m => m.t > now).map(m => ({ t: m.t, what: m.title, source: 'HubSpot calendar' }));
  const touch = parseDay(x.map && x.map.nextTouch), aiT = ai && ai.next_step ? parseDay(ai.next_step.date) : null;
  const steps = [...rows, ...booked, ...(touch && touch >= now - DAY ? [{ t: touch, what: 'Next touch' }] : []), ...(aiT && aiT >= now - DAY ? [{ t: aiT, what: ai.next_step.what, source: ai.next_step.source }] : [])].sort((a, b) => a.t - b.t);
  if (steps.length) add('next', 'Dated next step', 'ok', `${fmtDay(steps[0].t)}: ${steps[0].what || 'step in the action plan'}`, steps[0].source);
  else if (x.map && (x.map.nextTouch || '').trim()) add('next', 'Dated next step', 'warn', `"${x.map.nextTouch.trim().slice(0, 120)}" has no firm future date`);
  else add('next', 'Dated next step', 'bad', 'Nothing scheduled');

  // 4. Last contact. A summary that looks like this deal's but isn't linked is a data gap, not silence.
  const linked = new Set(items.map(i => String(i.id).split(':')[1]));
  const unlinked = mine.filter(m => m.sybill && m.t <= now && !linked.has(String(m.id))).sort((a, b) => b.t - a.t);
  const times = [...items.map(i => Date.parse(i.at)), ...(x.calls || []).map(c => parseDay(c.date)), Date.parse((x.snapshot && x.snapshot.hubspot && x.snapshot.hubspot.lastContact) || '')].filter(t => t && t <= now);
  const last = times.length ? Math.max(...times) : null, days = last ? Math.floor((now - last) / DAY) : null;
  const newer = unlinked[0] && (!last || unlinked[0].t > last + DAY) ? unlinked[0] : null;
  if (newer) add('contact', 'Last contact', 'unknown', `A ${fmtDay(newer.t)} call looks like this deal's but isn't linked to it in HubSpot: "${newer.title}"`);
  else if (days === null) add('contact', 'Last contact', 'unknown', 'No calls, meetings or notes are linked to this deal');
  else add('contact', 'Last contact', days >= 30 ? 'bad' : days >= 14 ? 'warn' : 'ok', days === 0 ? 'Today' : `${days} day${days === 1 ? '' : 's'} ago, ${fmtDay(last)}`);

  // 5. Close date
  const close = parseDay(x.snapshot && x.snapshot.renewalQ), slips = (dl.slips || []).length;
  const toClose = close ? Math.round((close - now) / DAY) : null, pushed = slips ? `, pushed ${slips} time${slips === 1 ? '' : 's'}` : '';
  if (toClose === null) add('close', 'Close date', 'warn', 'Not set');
  else if (toClose < 0) add('close', 'Close date', 'bad', `Passed on ${fmtDay(close)}${pushed}`);
  else if (slips >= 2 || (toClose <= 30 && !late)) add('close', 'Close date', 'bad', `${fmtDay(close)}${pushed}${toClose <= 30 && !late ? `, ${toClose} days away while still in ${stage}` : ''}`);
  else add('close', 'Close date', slips ? 'warn' : 'ok', fmtDay(close) + pushed);

  const st = id => checks.find(c => c.id === id).state, bad = checks.filter(c => c.state === 'bad').length, warn = checks.filter(c => c.state === 'warn').length;
  let verdict;
  if (st('contact') === 'unknown') verdict = 'nodata';
  else if (bad >= 3 || (st('close') === 'bad' && st('contact') === 'bad') || (toClose !== null && toClose <= 45 && st('buyer') !== 'ok' && st('process') !== 'ok' && st('next') === 'bad')) verdict = 'notreal';
  else if (bad >= 1 || warn >= 3) verdict = 'risk';
  else verdict = 'ontrack';

  const fc = forecastOf(o), weak = checks.filter(c => c.state === 'bad' || c.state === 'warn' || c.state === 'unknown').map(c => c.label.toLowerCase());
  const list = weak.length > 1 ? weak.slice(0, -1).join(', ') + ' and ' + weak[weak.length - 1] : weak[0];
  const challenge = (fc === 'Commit' && verdict !== 'ontrack') || (fc === 'Upside' && verdict === 'notreal') ? `You have this as ${fc}. Still open: ${list}.` : '';
  const MOVE = { contact: newer ? 'Link the missing call to this deal in HubSpot.' : days !== null ? 'Get back in touch: agree a time to talk this week.' : 'Link this deal\'s calls in HubSpot, or log the last conversation.', buyer: 'Ask your champion for a meeting that includes the person who approves the spend.', next: 'Agree a dated next step with the buyer.', close: 'Reset the close date to one the buyer has agreed to.', process: 'Ask who reviews, approves and signs, and how long each step takes.' };
  const order = ['unknown', 'bad', 'warn'], pri = ['contact', 'next', 'buyer', 'close', 'process'];
  const worst = checks.filter(c => c.state !== 'ok').sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || pri.indexOf(a.id) - pri.indexOf(b.id))[0];
  const move = !worst ? 'Keep to the plan.' : (worst.state !== 'unknown' && ai && ai.next_move) || MOVE[worst.id];
  return { verdict, checks, challenge, move, forecast: fc, stage, close: close ? new Date(close).toISOString().slice(0, 10) : null, medd: Math.round(meddYes(o) / 28 * 100) };
}
