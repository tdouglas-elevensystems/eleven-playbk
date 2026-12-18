// Read-only buyer view of a quote, opened from a private link (/api/quote?t=...).
// Playbk saves a frozen copy of the quote on the deal (data.quote) with a long random token.
// Generating a new quote or withdrawing it in Playbk replaces the token, so old links stop working.
// Only what is on the quote is shown: no qualification, notes or internal fields leave Playbk here.
// Needs Vercel env vars SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (server-side only).
import { LOGO, esc, base } from './_brand.js';

const money = n => '$' + Math.round(Number(n) || 0).toLocaleString('en-US');
const fmtDate = iso => {
  if (!iso) return '';
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  if (!y) return '';
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
};

function page(title, inner, extra = '') {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>${esc(title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#fff;color:#353535;font:15px/1.55 Arial,Helvetica,sans-serif}
.wrap{max-width:860px;margin:0 auto;padding:28px 20px 48px}
header{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding-bottom:18px;border-bottom:1px solid #CCCCCC}
.tag{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#808080;font-weight:700}
h1{font-size:28px;line-height:1.15;color:#161616;margin:28px 0 6px}
.lead{color:#454545;margin:0 0 22px}
.meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px 24px;margin:0 0 26px}
.meta div{font-size:13px}.meta b{display:block;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#1175B6;margin-bottom:2px}
.label{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#1175B6;font-weight:700;border-bottom:1px solid #1175B6;padding-bottom:6px;margin:0 0 12px}
table{width:100%;border-collapse:collapse;font-size:14px}
th{background:#161616;color:#fff;text-align:left;font-size:12px;padding:9px 10px}th:last-child,td:last-child{text-align:right;white-space:nowrap}
td{padding:10px;border-bottom:1px solid #CCCCCC;vertical-align:top}
td small{display:block;color:#808080;font-size:12px;margin-top:2px;font-weight:400}
tr.tot td{font-weight:700;color:#161616;border-bottom:1px solid #808080}
tr.neg td:last-child{color:#353535}
.notes{margin-top:26px}.notes ul{margin:0;padding-left:18px}.notes li{margin:0 0 6px;font-size:13px;color:#454545}
.actions{display:flex;gap:12px;align-items:center;margin-top:28px;flex-wrap:wrap}
.btn{min-height:44px;padding:0 22px;border:0;border-radius:6px;background:#1175B6;color:#fff;font:700 14px Arial,sans-serif;cursor:pointer}
.msg{font-size:13px;color:#808080}
.prep{margin-top:22px;font-size:13px;color:#454545}
footer{margin-top:36px;padding-top:14px;border-top:1px solid #CCCCCC;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:#808080}
@media print{.actions{display:none}.wrap{padding:0}}
</style></head><body><div class="wrap">
<header>${LOGO}<span class="tag">Quote</span></header>
${inner}
<footer>ELEVEN SYSTEMS | elevensystems.com | CONFIDENTIAL</footer>
</div>${extra}</body></html>`;
}

function rowsOf(q) {
  const R = [];
  (q.lines || []).forEach(l => R.push({ cls: l.neg ? 'neg' : '', name: l.name, sub: l.sub || '', amt: (l.neg ? '–' : '') + money(l.amount) }));
  R.push({ cls: 'tot', name: 'Annual recurring', sub: 'Billed annually, paid up front', amt: money(q.arr) });
  if (q.implementation) R.push({ cls: '', name: 'Implementation fee (one time)', sub: q.implBilling === 'split' ? '50% at signing, 50% at accepted go-live' : 'Due at signing', amt: money(q.implementation) });
  R.push({ cls: 'tot', name: 'Year one total', sub: '', amt: money(q.year1) });
  if (q.term > 1) R.push({ cls: 'tot', name: `Total contract value (${q.term} years)`, sub: `Years two${q.term > 2 ? ' and three' : ''} billed annually at the annual recurring amount`, amt: money(q.tcv) });
  return R;
}

function notesOf(q) {
  const n = ['All fees are in US dollars, billed annually and paid up front.'];
  if (q.implementation) n.push('The implementation fee is fixed and one time. It covers onboarding your data with the Eleven DataHub and our Customer Success team.');
  n.push(q.term > 1
    ? `After the initial ${q.term}-year term, the subscription renews for successive 12-month terms unless either party gives notice at least 30 days before the end of the current term.`
    : 'The subscription renews for successive 12-month terms unless either party gives notice at least 30 days before the end of the current term.');
  if (q.start) n.push(`Proposed service start: ${fmtDate(q.start)}.`);
  n.push(`This quote is valid until ${fmtDate(q.validUntil)}. Final terms are set out in the signed agreement.`);
  return n;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  const gone = msg => res.status(404).send(page('Quote not available', `<h1>This quote link isn't active</h1><p class="lead">${esc(msg)}</p>`));
  if (req.method !== 'GET') return res.status(405).send(page('Not allowed', '<h1>Not allowed</h1>'));
  const t = String((req.query && req.query.t) || '');
  if (!/^[A-Za-z0-9_-]{24,80}$/.test(t)) return gone('Ask your Eleven contact for a current quote.');
  const url = base(), key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) return res.status(503).send(page('Not set up', '<h1>Sharing is not set up yet</h1><p class="lead">Your Eleven contact needs to finish setting up sharing.</p>'));
  let rows;
  try {
    const r = await fetch(`${url}/rest/v1/opps?select=data&data->data->quote->>token=eq.${encodeURIComponent(t)}&limit=1`,
      { headers: key.startsWith('eyJ') ? { apikey: key, Authorization: 'Bearer ' + key } : { apikey: key } });
    if (!r.ok) { console.error('quote lookup failed', r.status, (await r.text()).slice(0, 300)); const e = new Error('lookup'); e.code = r.status; throw e; }
    rows = await r.json();
  } catch (e) {
    return res.status(503).send(page('Try again', `<h1>Something went wrong</h1><p class="lead">Please try the link again in a minute.</p><p class="msg">Ref ${esc(e.code || 'net')}</p>`));
  }
  const opp = rows && rows[0] && rows[0].data;
  const q = opp && opp.data && opp.data.quote;
  if (!q || q.token !== t) return gone('Ask your Eleven contact for a current quote.');

  const expired = q.validUntil && new Date(String(q.validUntil).slice(0, 10) + 'T23:59:59-08:00').getTime() < Date.now();
  if (expired) return res.status(200).send(page('Quote expired', `<h1>This quote has expired</h1><p class="lead">Quote ${esc(q.no)} was valid until ${esc(fmtDate(q.validUntil))}. Ask your Eleven contact for an updated quote.</p>`));

  const R = rowsOf(q), N = notesOf(q);
  const buyer = q.buyer || 'Your quote';
  const pdfData = { no: q.no, issued: fmtDate(q.issued), valid: fmtDate(q.validUntil), buyer, attn: q.attn || '', preparedBy: q.preparedBy || '', rows: R, notes: N };
  const json = JSON.stringify(pdfData).replace(/</g, '\\u003c');
  const fileName = `Eleven quote ${String(q.no || '').replace(/[^A-Za-z0-9 ._-]/g, '')}.pdf`;

  const inner = `
<h1>Quote for ${esc(buyer)}</h1>
<p class="lead">Annual pricing for the Eleven platform, as we discussed.</p>
<div class="meta">
  <div><b>Quote no.</b>${esc(q.no)}</div>
  <div><b>Issued</b>${esc(fmtDate(q.issued))}</div>
  <div><b>Valid until</b>${esc(fmtDate(q.validUntil))}</div>
  <div><b>Prepared for</b>${esc(buyer)}${q.attn ? `<br>Attn: ${esc(q.attn)}` : ''}</div>
</div>
<div class="label">Pricing</div>
<table><thead><tr><th>Item</th><th>Amount</th></tr></thead><tbody>
${R.map(r => `<tr class="${r.cls}"><td>${esc(r.name)}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</td><td>${esc(r.amt)}</td></tr>`).join('')}
</tbody></table>
<div class="notes"><div class="label">Terms</div><ul>${N.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
${q.preparedBy ? `<p class="prep">Prepared by: ${esc(q.preparedBy)}</p>` : ''}
<div class="actions"><button class="btn" id="dl">Download PDF</button><span class="msg" id="msg"></span></div>`;

  const script = `<script id="qdata" type="application/json">${json}</script>
<script>
(function(){
  var Q = JSON.parse(document.getElementById('qdata').textContent), FN = ${JSON.stringify(fileName)};
  function load(src){return new Promise(function(ok,no){var s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=no;document.head.appendChild(s);});}
  function logoPng(){return new Promise(function(ok){var svg=document.querySelector('header svg');if(!svg)return ok(null);
    var xml=new XMLSerializer().serializeToString(svg),img=new Image();img.onload=function(){var c=document.createElement('canvas');c.width=1200;c.height=150;var x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,0,c.width,c.height);ok(c.toDataURL('image/png'));};img.onerror=function(){ok(null);};
    img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(xml);});}
  async function make(){
    var msg=document.getElementById('msg');msg.textContent='Preparing PDF…';
    try{ if(!window.jspdf) await load('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'); }catch(e){ msg.textContent=''; window.print(); return; }
    var logo=await logoPng(), doc=new window.jspdf.jsPDF({unit:'pt',format:'letter'}), X=54, R=558, y=50;
    function T(t,x,yy,o){o=o||{};doc.setFont('helvetica',o.b?'bold':'normal');doc.setFontSize(o.s||9.5);doc.setTextColor(o.c||'#353535');doc.text(String(t),x,yy,o.a?{align:o.a}:undefined);}
    if(logo) doc.addImage(logo,'PNG',X,y-10,150,18.75);
    T('QUOTE',R,y+4,{b:1,s:8,c:'#808080',a:'right'});
    y+=24;doc.setDrawColor('#CCCCCC');doc.line(X,y,R,y);y+=34;
    T('Quote for '+Q.buyer,X,y,{b:1,s:18,c:'#161616'});y+=28;
    var meta=[['QUOTE NO.',Q.no],['ISSUED',Q.issued],['VALID UNTIL',Q.valid],['PREPARED FOR',Q.buyer+(Q.attn?'\\nAttn: '+Q.attn:'')]];
    var cw=(R-X)/4;meta.forEach(function(m,i){T(m[0],X+i*cw,y,{b:1,s:7,c:'#1175B6'});String(m[1]).split('\\n').forEach(function(l,j){T(l,X+i*cw,y+13+j*12,{s:9});});});
    y+=48;T('PRICING',X,y,{b:1,s:7.5,c:'#1175B6'});y+=6;doc.setDrawColor('#1175B6');doc.line(X,y,R,y);y+=10;
    doc.setFillColor('#161616');doc.rect(X,y,R-X,20,'F');T('Item',X+8,y+13.5,{b:1,s:8.5,c:'#ffffff'});T('Amount',R-8,y+13.5,{b:1,s:8.5,c:'#ffffff',a:'right'});y+=20;
    Q.rows.forEach(function(r){var tot=r.cls==='tot';doc.setFontSize(9.5);var w=doc.splitTextToSize(r.name,R-X-130),ws=r.sub?doc.splitTextToSize(r.sub,R-X-130):[],h=Math.max(24,(w.length+ws.length)*12+12);
      w.forEach(function(t,j){T(t,X+8,y+15+j*12,{b:tot,c:tot?'#161616':'#353535'});});ws.forEach(function(t,j){T(t,X+8,y+15+(w.length+j)*12,{s:8.5,c:'#808080'});});
      T(r.amt,R-8,y+15,{b:tot,c:tot?'#161616':'#353535',a:'right'});y+=h;doc.setDrawColor(tot?'#808080':'#CCCCCC');doc.line(X,y,R,y);});
    y+=26;T('TERMS',X,y,{b:1,s:7.5,c:'#1175B6'});y+=6;doc.setDrawColor('#1175B6');doc.line(X,y,R,y);y+=16;
    Q.notes.forEach(function(n){doc.setFontSize(9);var w=doc.splitTextToSize(n,R-X-14);T('•',X,y,{s:9});w.forEach(function(t,j){T(t,X+12,y+j*11.5,{s:9,c:'#454545'});});y+=w.length*11.5+6;});
    if(Q.preparedBy){y+=10;T('Prepared by: '+Q.preparedBy,X,y,{s:9,c:'#454545'});}
    doc.setDrawColor('#CCCCCC');doc.line(X,748,R,748);T('ELEVEN SYSTEMS  |  ELEVENSYSTEMS.COM  |  CONFIDENTIAL',X,762,{s:7,c:'#808080'});
    doc.save(FN);msg.textContent='';
  }
  document.getElementById('dl').addEventListener('click',function(){make().catch(function(){document.getElementById('msg').textContent='';window.print();});});
})();
</script>`;
  return res.status(200).send(page(`${buyer} | Eleven quote ${q.no || ''}`, inner, script));
}
