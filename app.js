/* Customer Onboarding Intelligence: Tableau dashboard extension. Fake data, ABC LLC. */
"use strict";

const DAY = 864e5;
const ASOF = Date.UTC(2026, 10, 30) / DAY;
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov'];
const STAGES = ['Kickoff','Data integration','Configuration','Training','User acceptance','Go-live'];
const FRAC = [.08,.27,.22,.13,.20,.10];
const PLAN = {Enterprise:140,'Mid-market':92,SMB:58};
const ACTS = [
  ['Kickoff meeting held','Success plan agreed','Project team named'],
  ['Data extract received','SSO configured','API integration tested'],
  ['Workspace configured','Workflows mapped','Roles and permissions set'],
  ['Admin training delivered','End-user training delivered'],
  ['UAT scripts shared','Defects resolved','Customer sign-off received'],
  ['Cutover plan approved','Production go-live']
];
const BLOCK = [
  ['Contract clarification pending'],
  ['Customer data extract not received','SSO / API integration failure'],
  ['Scope change request open'],
  ['Customer trainer availability'],
  ['Awaiting customer UAT sign-off','Critical defects open in UAT'],
  ['Cutover window not confirmed']
];
const BLOCK_ACT = {'Customer data extract not received':'Data extract received','SSO / API integration failure':'SSO configured','Scope change request open':'Workflows mapped','Customer trainer availability':'End-user training delivered','Awaiting customer UAT sign-off':'Customer sign-off received','Critical defects open in UAT':'Defects resolved','Contract clarification pending':'Success plan agreed','Cutover window not confirmed':'Cutover plan approved'};
const REMEDY = {
  'Customer data extract not received':['Escalate to the customer IT sponsor with a dated data request','Send the sample-file template so the extract can start','Agree an interim manual load so go-live is not held by the feed'],
  'SSO / API integration failure':['Book a joint session with customer IT and solutions engineering','Raise a priority support case with the integration logs attached','Phase the go-live: launch on password login, add SSO after'],
  'Scope change request open':['Run a change-control review this week','Move the new scope into a post-go-live phase','Confirm the revised go-live date in writing'],
  'Customer trainer availability':['Offer recorded sessions plus one live Q&A','Run train-the-trainer for two customer champions'],
  'Awaiting customer UAT sign-off':['Send a sign-off checklist listing the open items','Book a 30-minute sign-off call with the decision maker'],
  'Critical defects open in UAT':['Triage open defects with product support daily','Agree which defects block go-live and which can follow'],
  'Contract clarification pending':['Ask the account executive to resolve the open contract terms','Start technical kickoff in parallel where terms allow'],
  'Cutover window not confirmed':['Propose two cutover windows with a rollback plan'],
  'Implementation resource shortfall':['Rebalance the owner’s workload or assign a co-owner','Flag the capacity gap to the onboarding lead']
};
const OWN_BY_REGION = {'North America':['L. Moreau','D. Haddad','K. Novak','M. Lindqvist'],EMEA:['A. Okafor','M. Lindqvist','K. Novak'],APAC:['P. Raman','S. Chen'],LATAM:['J. Alvarez']};
const SLIP = {'A. Okafor':.9,'M. Lindqvist':1.0,'P. Raman':1.04,'J. Alvarez':1.3,'S. Chen':.94,'L. Moreau':1.05,'D. Haddad':1.38,'K. Novak':.98};
const OWNERS = Object.keys(SLIP);
const SEGMENTS = ['Enterprise','Mid-market','SMB'];
const REGIONS = ['North America','EMEA','APAC','LATAM'];


/* =========================================================
   DATA LAYER: four tables -> account model -> metrics.
   Inside Tableau the tables are read row-level from the workbook's data sources
   (Extensions API logical-table readers). In a plain browser, the same CSVs are
   fetched from ./data so the page can be previewed. One code path builds the model.
   ========================================================= */
const norm = s => String(s).replace(/\s*\([^)]*\)\s*$/, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const TABLES = {
  accounts:   {key: 'accountname',   label: 'Account Name',   need: ['Account ID','Account Name','Segment','Region','Owner','ARR','Status','Contract Date','Start Date','Expected Go-Live','Actual Go-Live','Pause Date','Cancel Date','Current Stage Index','Primary Blocker','Blocker Raised','Past Blocker','Past Blocker Stage','Last Activity','Progress']},
  stages:     {key: 'plannedstart',  label: 'Planned Start',  need: ['Account ID','Stage Index','Planned Start','Planned Days','Actual Start','Actual End','Stage Status']},
  activities: {key: 'activityorder', label: 'Activity Order', need: ['Account ID','Stage Index','Activity Order','Activity','Done','Blocked','Activity Date']},
  bridge:     {key: 'startingarr',   label: 'Starting ARR',   need: ['Month','Starting ARR','New ARR','Expansion ARR','Contraction ARR','Churned ARR','Ending ARR','Starting Logos','New Logos','Churned Logos','Ending Logos']}
};
const isNull = v => v == null || v === '' || v === '%null%' || v === 'Null';
function toDay(v){
  if (isNull(v)) return null;
  if (v instanceof Date) return (v.getUTCHours() === 0 ? Date.UTC(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate()) : Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())) / DAY;
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY;
  const t = new Date(v); return isNaN(t) ? null : Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / DAY;
}
const num = v => isNull(v) ? null : +v;
const str = v => isNull(v) ? '' : String(v);

/* tables: {name: {cols, rows}} -> keyed row objects per required table; throws a readable message */
function pickTables(tables){
  const out = {};
  for (const [name, spec] of Object.entries(TABLES)) {
    const t = Object.values(tables).find(t => t.cols.some(c => norm(c) === spec.key));
    if (!t) throw new Error(`No table with a "${spec.label}" column was found (the ${name} table).\nTables found: ${Object.keys(tables).join(', ') || '(none)'}`);
    const idx = {}, missing = [];
    spec.need.forEach(f => { const i = t.cols.findIndex(c => norm(c) === norm(f)); if (i < 0) missing.push(f); idx[f] = i; });
    if (missing.length) throw new Error(`The ${name} table is missing: ${missing.join(', ')}.\nFields found: ${t.cols.join(', ')}`);
    out[name] = t.rows.map(r => { const o = {}; spec.need.forEach(f => o[f] = r[idx[f]]); return o; });
  }
  return out;
}

function buildModel(T){
  const by = (rows, k) => rows.reduce((m, r) => ((m[str(r[k])] ||= []).push(r), m), {});
  const stG = by(T.stages, 'Account ID'), acG = by(T.activities, 'Account ID');
  const accts = T.accounts.map(r => {
    const id = str(r['Account ID']), status = str(r['Status']);
    const st = (stG[id] || []).slice().sort((p, q) => num(p['Stage Index']) - num(q['Stage Index']));
    const pStart = [], planned = [], stages = [];
    st.forEach(s => { const i = num(s['Stage Index']); pStart[i] = toDay(s['Planned Start']); planned[i] = num(s['Planned Days']);
      const as = toDay(s['Actual Start']); if (as != null) stages.push({s: i, start: as, end: toDay(s['Actual End']), done: str(s['Stage Status']) === 'Done'}); });
    const acts = (acG[id] || []).slice().sort((p, q) => num(p['Activity Order']) - num(q['Activity Order']))
      .map(x => ({stage: num(x['Stage Index']), name: str(x['Activity']), done: !!num(x['Done']), blocked: !!num(x['Blocked']), date: toDay(x['Activity Date'])}));
    const csi = num(r['Current Stage Index']);
    const pastBlocker = str(r['Past Blocker']) || null;
    return {id, name: str(r['Account Name']), seg: str(r['Segment']), region: str(r['Region']), owner: str(r['Owner']), arr: num(r['ARR']) || 0, status,
      contract: toDay(r['Contract Date']), start: toDay(r['Start Date']), expected: toDay(r['Expected Go-Live']), goLive: toDay(r['Actual Go-Live']),
      pauseDate: toDay(r['Pause Date']), cancelDate: toDay(r['Cancel Date']), curStage: status === 'Completed' || csi == null || csi > 5 ? null : csi,
      blocker: str(r['Primary Blocker']) || 'None', blockerRaised: toDay(r['Blocker Raised']), pastBlocker, blockStage: pastBlocker ? num(r['Past Blocker Stage']) : -1,
      lastAct: toDay(r['Last Activity']), progress: num(r['Progress']) || 0, planned, pStart, stages, acts};
  });
  accts.forEach(a => {
    a.delayed = a.status === 'Active' && ASOF > a.expected;
    a.daysDelayed = a.delayed ? ASOF - a.expected : 0;
    const quiet = ASOF - a.lastAct;
    a.risk = a.delayed ? ((a.daysDelayed > 30 || quiet > 14) ? 'High' : a.daysDelayed >= 15 ? 'Medium' : 'Low') : null;
  });
  // dimension lists keep the designed order, then append anything new found in the data
  const order = (base, vals) => { const u = [...new Set(vals)]; return [...base.filter(v => u.includes(v)), ...u.filter(v => !base.includes(v)).sort()]; };
  OWNERS.splice(0, OWNERS.length, ...order(Object.keys(SLIP), accts.map(a => a.owner)));
  SEGMENTS.splice(0, SEGMENTS.length, ...order(['Enterprise','Mid-market','SMB'], accts.map(a => a.seg)));
  REGIONS.splice(0, REGIONS.length, ...order(['North America','EMEA','APAC','LATAM'], accts.map(a => a.region)));

  const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const bridge = T.bridge.map(b => { const d = new Date(toDay(b['Month']) * DAY), y = d.getUTCFullYear(), mo = d.getUTCMonth();
    return {y, mo, label: MON[mo] + ' ' + y, start: num(b['Starting ARR']), newArr: num(b['New ARR']), exp: num(b['Expansion ARR']), con: num(b['Contraction ARR']), chu: num(b['Churned ARR']), end: num(b['Ending ARR']),
      startLogos: num(b['Starting Logos']), newLogos: num(b['New Logos']), churnLogos: num(b['Churned Logos']), endLogos: num(b['Ending Logos'])}; })
    .sort((p, q) => p.y - q.y || p.mo - q.mo);
  // trailing-12-month retention for each 2026 month (needs the 11 prior months)
  const ttm = [];
  bridge.forEach((r, q) => { if (r.y !== 2026 || q < 11) return; const w = bridge.slice(q - 11, q + 1), st = bridge[q - 11].start;
    const loss = w.reduce((s, x) => s + x.con + x.chu, 0), ex = w.reduce((s, x) => s + x.exp, 0);
    ttm.push({grr: 1 - loss / st, nrr: 1 + (ex - loss) / st, logoChurn: w.reduce((s, x) => s + x.churnLogos, 0) / bridge[q - 11].startLogos, arr: r.end}); });
  if (ttm.length !== MONTHS.length) throw new Error(`The ARR bridge needs monthly rows from Jan 2025 to Nov 2026; found ${bridge.length} rows.`);

  return {accts, bridge, ttm, ...metrics(accts, bridge, ttm)};
}

/* account-based metrics; recomputed whenever the dashboard filter changes */
function metrics(accts, bridge, ttm){
  const ME = MONTHS.map((m, i) => Date.UTC(2026, i + 1, 0) / DAY);
  const activeAt = (a, d) => a.start <= d && !(a.goLive && a.goLive <= d) && !(a.cancelDate && a.cancelDate <= d) && !(a.pauseDate && a.pauseDate <= d);
  const monthOf = d => new Date(d * DAY).getUTCMonth();
  const series = MONTHS.map((m, i) => {
    const comp = accts.filter(a => a.goLive && monthOf(a.goLive) === i && a.goLive >= Date.UTC(2026, 0, 1) / DAY);
    const ont = comp.filter(a => a.goLive <= a.expected).length;
    return {m, started: accts.filter(a => monthOf(a.start) === i).length, completed: comp.length, onTime: ont, rate: comp.length ? ont / comp.length : null,
      active: accts.filter(a => activeAt(a, ME[i])).length, delayed: accts.filter(a => activeAt(a, ME[i]) && a.expected < ME[i]).length,
      arrOnb: accts.filter(a => activeAt(a, ME[i])).reduce((t, a) => t + a.arr, 0), arrRisk: accts.filter(a => activeAt(a, ME[i]) && a.expected < ME[i]).reduce((t, a) => t + a.arr, 0),
      avgDur: comp.length ? comp.reduce((t, a) => t + (a.goLive - a.start), 0) / comp.length : null};
  });
  const completed = accts.filter(a => a.status === 'Completed');
  const k = {total: accts.length, active: accts.filter(a => a.status === 'Active').length, completed: completed.length,
    paused: accts.filter(a => a.status === 'Paused').length, cancelled: accts.filter(a => a.status === 'Cancelled').length,
    onTime: completed.filter(a => a.goLive <= a.expected).length, delayed: accts.filter(a => a.delayed).length,
    avgDur: completed.length ? completed.reduce((s, a) => s + (a.goLive - a.start), 0) / completed.length : null};
  k.rate = k.onTime / Math.max(1, k.completed);
  const sumR = (a, b) => { let c = 0, o = 0; for (let i = a; i <= b; i++) { c += series[i].completed; o += series[i].onTime; } return c ? o / c : 0; };
  k.rateLast3 = sumR(8, 10); k.ratePrev3 = sumR(5, 7);
  k.activePrev = series[9].active; k.delayedPrev = series[9].delayed;
  const last = ttm[ttm.length - 1];
  Object.assign(k, {arr: last.arr, grr: last.grr, nrr: last.nrr, logoChurn: last.logoChurn,
    arrOnb: accts.filter(a => a.status === 'Active').reduce((s, a) => s + a.arr, 0),
    arrRisk: accts.filter(a => a.delayed).reduce((s, a) => s + a.arr, 0), logos: bridge[bridge.length - 1].endLogos});
  return {series, k};
}

/* ---------- sources ---------- */
function parseCSV(text){
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c; }
  if (f || row.length) { row.push(f); rows.push(row); }
  return {cols: rows[0], rows: rows.slice(1).filter(r => r.length > 1)};
}
async function loadPreview(){
  const names = ['onboarding_accounts', 'onboarding_stages', 'onboarding_activities', 'arr_bridge'], t = {};
  await Promise.all(names.map(async n => { const r = await fetch(`data/${n}.csv`); if (!r.ok) throw new Error(`data/${n}.csv: HTTP ${r.status}`); t[n] = parseCSV(await r.text()); }));
  return t;
}
async function loadTableau(){
  const dash = tableau.extensions.dashboardContent.dashboard, seen = new Map();
  for (const ws of dash.worksheets) for (const ds of await ws.getDataSourcesAsync()) seen.set(ds.id, ds);
  if (!seen.size) throw new Error('No worksheet on this dashboard uses a data source. Add the feed sheets for the four onboarding tables to the dashboard.');
  const t = {};
  for (const ds of seen.values()) for (const lt of await ds.getLogicalTablesAsync()) {
    let dt;
    if (ds.getLogicalTableDataReaderAsync) { const rd = await ds.getLogicalTableDataReaderAsync(lt.id, 10000, {ignoreAliases: true}); dt = await rd.getAllPagesAsync(); await rd.releaseAsync(); }
    else dt = await ds.getLogicalTableDataAsync(lt.id, {ignoreAliases: true, maxRows: 0});
    t[`${ds.name} › ${lt.caption}`] = {cols: dt.columns.map(c => c.fieldName), rows: dt.data.map(r => r.map(v => v.value))};
  }
  return t;
}
let DATA = null, BASE = null, SOURCE = 'Preview';
/* dashboard-wide filter: clicking a segment, region, owner, status or stage filters every view */
const GF_LABEL = {seg: 'Segment', region: 'Region', owner: 'Owner', status: 'Status', stage: 'Stage'};
const gfValue = (k, v) => k === 'stage' ? STAGES[+v] : k === 'region' && v === 'North America' ? 'NORAM' : v;
const regL = v => v === 'North America' ? 'NORAM' : v;
function applyFilter(){
  const f = appState.gf;
  const keep = a => (!f.seg || a.seg === f.seg) && (!f.region || a.region === f.region) && (!f.owner || a.owner === f.owner)
    && (!f.status || a.status === f.status) && (f.stage == null || (a.status === 'Active' && a.curStage === +f.stage));
  const accts = Object.keys(f).length ? BASE.accts.filter(keep) : BASE.accts;
  DATA = {...BASE, accts, ...metrics(accts, BASE.bridge, BASE.ttm)};
}
const isOn = (k, v) => appState.gf[k] != null && String(appState.gf[k]) === String(v);
const TW = 460;   // width of the trend chart beside each KPI (card 600 − KPI column 140)

const fmt = d => { const t = new Date(d * DAY); return t.getUTCDate() + ' ' + ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][t.getUTCMonth()] + ' ' + t.getUTCFullYear(); };
const fmtS = d => { const t = new Date(d * DAY); return t.getUTCDate() + ' ' + ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][t.getUTCMonth()]; };
const pct = v => Math.round(v * 100) + '%';
const pct1 = v => (v * 100).toFixed(1) + '%';
const money = v => v >= 1e6 ? '$' + (v / 1e6).toFixed(1) + 'M' : '$' + Math.round(v / 1000) + 'k';
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const DEFS = [
  ['ARR', 'Annual recurring revenue of all live and contracted subscriptions at month-end. A new logo’s ARR counts from its contract date, not its go-live date.'],
  ['GRR (trailing 12 months)', '1 − (contraction + churned ARR over the last 12 months) ÷ ARR at the start of that window. Expansion and new logos are excluded. Accounts cancelled during onboarding count as churned ARR.'],
  ['NRR (trailing 12 months)', '(starting ARR + expansion − contraction − churned ARR over the last 12 months) ÷ starting ARR. New logos are excluded.'],
  ['Logo churn (trailing 12 months)', 'Customers lost over the last 12 months ÷ customers at the start of that window.'],
  ['ARR in onboarding / ARR at risk', 'ARR of Active onboarding accounts / of Delayed accounts. Contracted but not yet delivering value.'],
  ['Onboarding account', 'A customer with a signed contract whose onboarding started between 5 Jan and 30 Nov 2026. Every account has exactly one status: Active, Completed, Paused or Cancelled.'],
  ['Active onboarding', 'Status is Active on the as-of date (30 Nov 2026): started, not live, not paused, not cancelled.'],
  ['Completed onboarding', 'The Go-live stage is finished. Actual go-live date = end of the Go-live stage.'],
  ['Delayed account', 'An Active account whose expected go-live date is before the as-of date. Days delayed = as-of date − expected go-live date. Paused and cancelled accounts are never counted as delayed.'],
  ['Expected go-live date', 'Onboarding start + the planned duration of all six stages, set at kickoff from the segment template (Enterprise ≈ 140, Mid-market ≈ 92, SMB ≈ 58 days). It is not re-baselined.'],
  ['On-time completion rate', 'Completed accounts with actual go-live ≤ expected go-live ÷ all completed accounts. The change chip compares Sep–Nov with Jun–Aug.'],
  ['Average onboarding duration', 'Mean of (actual go-live − onboarding start) across completed accounts, in calendar days.'],
  ['Paused and cancelled', 'Included in the account total only. Excluded from active, delayed, on-time and duration metrics. Monthly history drops a paused account from its pause date and a cancelled one from its cancel date.'],
  ['Risk classification', 'Delayed accounts only. High: more than 30 days delayed, or no logged activity for more than 14 days. Medium: 15–30 days delayed. Low: 1–14 days delayed.'],
  ['Month-end trend values', 'Active and delayed are counted on the last day of each month using the same rules. November’s month-end equals the as-of date, so the last bar matches the KPI.']
];

const appState = { view: 'overview', viewBy: 'Segment', filt: {range: 'All', stage: 'All', seg: 'All', owner: 'All', region: 'All'}, sort: {k: 'daysDelayed', dir: -1}, acc: null, defs: false, hide: ['seg', 'region', 'expected'], q: '', colMenu: false, gf: {}, page: 0, per: 10, fopen: false };

const ICON = {
  ov: '<svg viewBox="0 0 16 16" fill="currentColor"><rect x="1" y="9" width="3" height="6"/><rect x="6" y="5" width="3" height="10"/><rect x="11" y="2" width="3" height="13"/></svg>',
  tb: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="1.5" y="2.5" width="13" height="11"/><path d="M1.5 6h13M1.5 9.5h13M6 6v7.5"/></svg>',
  inv: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="6.5" cy="6.5" r="4.5"/><path d="M10 10l4.5 4.5"/></svg>'
};

/* top filters section: same state as click-to-filter */
const STATUSES = ['Active', 'Completed', 'Paused', 'Cancelled'];
function filterPanel(st){
  const f = st.gf;
  const sel = (k, label, opts) => `<label>${label}<select data-gf="${k}" aria-label="${label}"><option value="">All</option>${opts.map(([v, t]) => `<option value="${esc(v)}"${f[k] != null && String(f[k]) === String(v) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  const n = DATA.accts.length;
  return `<div class="fpanel" role="region" aria-label="Dashboard filters">
    ${sel('seg', 'Segment', SEGMENTS.map(v => [v, v]))}
    ${sel('region', 'Region', REGIONS.map(v => [v, regL(v)]))}
    ${sel('owner', 'Owner', OWNERS.map(v => [v, v]))}
    ${sel('status', 'Status', STATUSES.map(v => [v, v]))}
    ${sel('stage', 'Current stage', STAGES.map((v, i) => [i, (i + 1) + '. ' + v]))}
    <button class="lnk" data-clearf ${Object.keys(f).length ? '' : 'disabled'}>Clear all</button>
    <div class="fsum"><b>${n}</b> of ${BASE.accts.length} accounts</div>
  </div>`;
}

/* bar trend in the reference style: outline comparison bar behind, solid current bar in front */
function trendSVG(opts){
  const W = TW, H = 250, L = 47, Rr = 21, T = 52, B = 30;
  const n = MONTHS.length, bw = (W - L - Rr) / n;
  const max = opts.max;
  const y = v => T + (H - T - B) * (1 - v / max);
  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;left:0;top:0">`;
  opts.ticks.forEach(t => { s += `<line x1="${L}" x2="${W - Rr}" y1="${y(t)}" y2="${y(t)}" stroke="#E6E8EB" stroke-dasharray="1 3"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end" font-size="11.5" fill="#87919B">${opts.tf(t)}</text>`; });
  MONTHS.forEach((m, i) => {
    const x = L + i * bw;
    if (opts.outline) { const v = opts.outline[i]; if (v != null) s += `<rect x="${x + bw * .1}" y="${y(v)}" width="${bw * .8}" height="${y(0) - y(v)}" fill="#F2F5F8" stroke="#C2CEDA" stroke-width="1"/>`; }
    const v = opts.solid[i];
    if (v == null) s += `<text x="${x + bw / 2}" y="${y(0) - 4}" text-anchor="middle" font-size="11.5" fill="#B5B5B5">–</text>`;
    else s += `<rect x="${x + bw * .3}" y="${y(v)}" width="${bw * .4}" height="${Math.max(0, y(0) - y(v))}" fill="${opts.color || '#3E5C76'}"><title>${m}: ${opts.tip(i)}</title></rect>`;
    s += `<text x="${x + bw / 2}" y="${H - 11}" text-anchor="middle" font-size="11.5" fill="#87919B">${m}</text>`;
  });
  if (opts.target != null) s += `<line x1="${L}" x2="${W - Rr}" y1="${y(opts.target)}" y2="${y(opts.target)}" stroke="#56728F" stroke-width="1" stroke-dasharray="4 3"/><text x="${W - Rr}" y="${y(opts.target) - 5}" text-anchor="end" font-size="11.5" fill="#56728F" paint-order="stroke" stroke="#fff" stroke-width="4">target ${opts.tf(opts.target)}</text>`;
  return s + '</svg>';
}

/* ---------- advanced chart kit (gold/beige reference palette) ---------- */
const STAGE_COL = ['#E4EAF0','#C7D3DE','#A3B6C8','#7C95AE','#56728F','#34506D'];
const STAGE_AB = ['Kickoff','Data','Config','Train','UAT','Live'];
const MEND = MONTHS.map((m, i) => Date.UTC(2026, i + 1, 0) / DAY);
const activeAtG = (a, d) => a.start <= d && !(a.goLive && a.goLive <= d) && !(a.cancelDate && a.cancelDate <= d) && !(a.pauseDate && a.pauseDate <= d);
const stageAt = (a, d) => { for (const st of a.stages) if (st.start <= d && (st.end == null || st.end > d)) return st.s; return null; };
const smooth = pts => pts.map((p, i) => i ? `C${(pts[i - 1][0] + p[0]) / 2} ${pts[i - 1][1]},${(pts[i - 1][0] + p[0]) / 2} ${p[1]},${p[0]} ${p[1]}` : `M${p[0]} ${p[1]}`).join(' ');
const smoothCont = pts => pts.map((p, i) => i ? `C${(pts[i - 1][0] + p[0]) / 2} ${pts[i - 1][1]},${(pts[i - 1][0] + p[0]) / 2} ${p[1]},${p[0]} ${p[1]}` : `L${p[0]} ${p[1]}`).join(' ');

/* parity gauge: semicircle, value arc, target tick, needle */
function gaugeSVG(v, target, w, col){
  const r = w / 2 - 8, cx = w / 2, cy = r + 8, H = r + 16;
  const pt = (f, rr) => [cx - rr * Math.cos(Math.PI * f), cy - rr * Math.sin(Math.PI * f)];
  const arc = (f0, f1, c, sw) => { const [x0, y0] = pt(f0, r), [x1, y1] = pt(f1, r); return `<path d="M${x0} ${y0} A${r} ${r} 0 0 1 ${x1} ${y1}" fill="none" stroke="${c}" stroke-width="${sw}"/>`; };
  let s = `<svg width="${w}" height="${H}" viewBox="0 0 ${w} ${H}" style="display:block;margin:0 auto">` + arc(0, 1, '#EDEDED', 9) + arc(0, Math.max(.002, v), col || '#3E5C76', 9);
  if (target != null) { const [a0, b0] = pt(target, r - 8), [a1, b1] = pt(target, r + 8); s += `<line x1="${a0}" y1="${b0}" x2="${a1}" y2="${b1}" stroke="#56728F" stroke-width="2"><title>target ${Math.round(target * 100)}%</title></line>`; }
  const [nx, ny] = pt(v, r - 14);
  return s + `<line x1="${cx}" y1="${cy}" x2="${nx}" y2="${ny}" stroke="#444" stroke-width="2" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="4" fill="#444"/></svg>`;
}

/* streamgraph: active onboardings by current stage at each month-end */
function streamSVG(){
  const W = TW, H = 250, L = 16, Rr = 30, T = 66, B = 30;
  const counts = MEND.map(d => { const c = [0, 0, 0, 0, 0, 0]; DATA.accts.forEach(a => { if (activeAtG(a, d)) { const s = stageAt(a, d); if (s != null) c[s]++; } }); return c; });
  const tot = counts.map(c => c.reduce((p, q) => p + q, 0)), max = Math.max(...tot);
  const n = MONTHS.length, x = i => L + (W - L - Rr) * i / (n - 1), mid = T + (H - T - B) / 2, sc = (H - T - B) / max;
  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;left:0;top:0">`;
  for (let st = 0; st < 6; st++) {
    const lo = counts.map((c, i) => [x(i), mid - tot[i] * sc / 2 + c.slice(0, st).reduce((p, q) => p + q, 0) * sc]);
    const hi = counts.map((c, i) => [x(i), lo[i][1] + c[st] * sc]);
    s += `<path d="${smooth(lo)} ${smoothCont(hi.slice().reverse())} Z" fill="${STAGE_COL[st]}" stroke="#fff" stroke-width=".6" data-k="st${st}" data-filter="stage:${st}" class="${isOn('stage', st) ? 'sel' : ''}" style="cursor:pointer"><title>${STAGES[st]} · Nov month-end ${counts[n - 1][st]} active · click to filter the dashboard</title></path>`;
  }
  MONTHS.forEach((m, i) => { if (i % 2 === 0 || i === n - 1) s += `<text x="${x(i)}" y="${H - 11}" text-anchor="middle" font-size="11.5" fill="#87919B">${m}</text>`; });
  s += `<text x="${x(n - 1) + 6}" y="${mid + 4}" font-size="11.5" font-weight="600" fill="#1F2B36">${tot[n - 1]}</text>`;
  s += `<g transform="translate(21,52)">${STAGE_AB.map((t, i) => `<g data-k="st${i}">${keySVG(i * 66 + 6, -4, STAGE_COL[i], i < 2 ? '#7C95AE' : STAGE_COL[i])}<text x="${i * 66 + 16}" y="0" font-size="11.5" fill="#87919B">${t}</text></g>`).join('')}</g>`;
  return s + '</svg>';
}

/* beeswarm: each active account by days vs expected go-live */
function swarmSVG(){
  const W = TW, H = 250, L = 18, Rr = 16, T = 62, B = 34;
  const act = DATA.accts.filter(a => a.status === 'Active').map(a => ({a, v: ASOF - a.expected})).sort((p, q) => p.v - q.v);
  const lo = Math.floor(Math.min(...act.map(d => d.v)) / 30) * 30, hi = Math.ceil(Math.max(...act.map(d => d.v)) / 30) * 30;
  const x = v => L + (W - L - Rr) * (v - lo) / (hi - lo);
  const r = 4.3, cy = T + (H - T - B) / 2, placed = [];
  act.forEach(d => { const px = x(d.v); for (let k = 0; k < 400; k++) { const dy = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 1.2; if (placed.every(p => (p.x - px) ** 2 + (p.y - cy - dy) ** 2 >= (2 * r + .6) ** 2)) { placed.push({x: px, y: cy + dy, d}); break; } } });
  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;left:0;top:0">`;
  s += `<rect x="${x(0)}" y="${T - 6}" width="${x(hi) - x(0)}" height="${H - T - B + 12}" fill="#FBF3F1"/>`;
  s += `<line x1="${x(0)}" x2="${x(0)}" y1="${T - 6}" y2="${H - B + 6}" stroke="#56728F" stroke-dasharray="3 3"/>`;
  for (let t = lo; t <= hi; t += 60) s += `<text x="${x(t)}" y="${H - 12}" text-anchor="${t === lo ? 'start' : t + 60 > hi ? 'end' : 'middle'}" font-size="11.5" fill="#87919B">${t > 0 ? '+' + t : t}</text>`;
  s += `<text x="${L}" y="${T - 16}" font-size="11.5" fill="#87919B">1 dot = 1 active account · days vs expected go-live</text>`;
  s += `<text x="${x(0) - 5}" y="${T + 4}" text-anchor="end" font-size="11.5" fill="#87919B">← days of buffer left</text><text x="${x(0) + 5}" y="${T + 4}" font-size="11.5" fill="#C4553F">days late →</text>`;
  placed.forEach(p => { const late = p.d.v > 0; s += `<circle cx="${p.x}" cy="${p.y}" r="${r}" fill="${late ? '#C4553F' : '#3E5C76'}" fill-opacity="${late ? .9 : .75}" stroke="#fff" stroke-width=".8" class="dotm" data-acc="${p.d.a.id}"><title>${esc(p.d.a.name)} · ${p.d.a.owner} · ${late ? p.d.v + ' days late' : -p.d.v + ' days to expected go-live'} · click to investigate</title></circle>`; });
  return s + '</svg>';
}

/* sankey: segment -> current stage -> on track / delayed (active accounts) */
function sankeySVG(W, H){
  const act = DATA.accts.filter(a => a.status === 'Active');
  const stIdx = STAGES.map((s, i) => i).filter(i => act.some(a => a.curStage === i));
  const cols = [SEGMENTS.filter(sg => act.some(a => a.seg === sg)).map(sg => ({k:'seg', id:sg, l:sg})), stIdx.map(i => ({k:'stage', id:i, l:STAGES[i]})), [{k:'out', id:false, l:'On track'}, {k:'out', id:true, l:'Delayed'}].filter(o => act.some(a => a.delayed === o.id))];
  const val = (nd, a) => nd.k === 'seg' ? a.seg === nd.id : nd.k === 'stage' ? a.curStage === nd.id : a.delayed === nd.id;
  const pad = 7, nw = 10, X = [112, 268, 432];
  const sc = Math.min(...cols.map(c => (H - pad * (c.length - 1)) / act.length));
  cols.forEach((c, ci) => { let y = (H - (act.length * sc + pad * (c.length - 1))) / 2; c.forEach(nd => { nd.v = act.filter(a => val(nd, a)).length; nd.y = y; nd.h = nd.v * sc; nd.x = X[ci]; nd.oo = 0; nd.io = 0; y += nd.h + pad; }); });
  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
  const links = [];
  [0, 1].forEach(ci => cols[ci].forEach(src => cols[ci + 1].forEach(tgt => { const v = act.filter(a => val(src, a) && val(tgt, a)).length; if (v) links.push({src, tgt, v, ci}); })));
  links.forEach(l => { const w = l.v * sc, ys = l.src.y + l.src.oo, yt = l.tgt.y + l.tgt.io; l.src.oo += w; l.tgt.io += w;
    const xs = l.src.x + nw, xt = l.tgt.x, mx = (xs + xt) / 2;
    const col = l.ci === 0 ? ['#DCE3EA', '#C4D0DB', '#A9B9C8'][SEGMENTS.indexOf(l.src.id)] : (l.tgt.id ? '#EBB8AC' : '#DCE3EA');
    s += `<path d="M${xs} ${ys} C${mx} ${ys},${mx} ${yt},${xt} ${yt} L${xt} ${yt + w} C${mx} ${yt + w},${mx} ${ys + w},${xs} ${ys + w} Z" fill="${col}" fill-opacity=".75" data-k="n${l.src.l} n${l.tgt.l}"><title>${l.src.l} → ${l.tgt.l}: ${l.v} accounts</title></path>`; });
  cols.forEach((c, ci) => c.forEach(nd => {
    const fill = nd.k === 'out' ? (nd.id ? '#C4553F' : '#3E5C76') : nd.k === 'stage' ? STAGE_COL[nd.id] : '#56728F';
    const go = nd.k === 'stage' ? ` data-filter="stage:${nd.id}" data-tip="${STAGES[nd.id]} · ${nd.v} active · click to filter"` : nd.k === 'seg' ? ` data-filter="seg:${nd.id}" data-tip="${nd.id} · ${nd.v} active · click to filter"` : nd.k === 'out' && nd.id ? ` data-go="range:All" data-tip="Open the delayed accounts table"` : '';
    s += `<g${go} data-k="n${nd.l}"><rect x="${nd.x}" y="${nd.y}" width="${nw}" height="${Math.max(1, nd.h)}" fill="${fill}" stroke="#FFFFFF" stroke-width=".5"/>`;
    const ly = nd.y + nd.h / 2 + 4, txt = `<tspan font-weight="600">${nd.l}</tspan> ${nd.v}`;
    if (ci === 0) s += `<text x="${nd.x - 6}" y="${ly}" text-anchor="end" font-size="11.5" fill="#1F2B36">${txt}</text>`;
    else s += `<text x="${nd.x + nw + 5}" y="${ly}" font-size="11.5" fill="#1F2B36" paint-order="stroke" stroke="#fff" stroke-width="3">${txt}</text>`;
    s += '</g>';
  }));
  return s + '</svg>';
}

/* curved rank bump: owners ranked by % of active accounts delayed, Jun–Nov month-ends */
function bumpSVG(W, H){
  const mi = [5, 6, 7, 8, 9, 10];
  const share = OWNERS.map(o => mi.map(i => { const act = DATA.accts.filter(a => a.owner === o && activeAtG(a, MEND[i])); return act.length ? act.filter(a => a.expected < MEND[i]).length / act.length : 0; }));
  const ranks = mi.map((m, j) => { const ord = OWNERS.map((o, k) => k).sort((p, q) => share[q][j] - share[p][j] || OWNERS[p].localeCompare(OWNERS[q])); const r = []; ord.forEach((k, pos) => r[k] = pos + 1); return r; });
  const L = 26, Rr = 112, T = 18, B = 22, x = j => L + (W - L - Rr) * j / (mi.length - 1), y = r => T + (H - T - B) * (r - 1) / (OWNERS.length - 1);
  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
  for (let r = 1; r <= OWNERS.length; r++) s += `<text x="${L - 12}" y="${y(r) + 4}" text-anchor="end" font-size="11.5" fill="#87919B">${r}°</text>`;
  mi.forEach((m, j) => s += `<text x="${x(j)}" y="${H - 4}" text-anchor="middle" font-size="11.5" fill="#87919B">${MONTHS[m]}</text>`);
  const last = ranks[mi.length - 1];
  const order = OWNERS.map((o, k) => k).sort((p, q) => last[q] - last[p]);
  order.forEach(k => {
    const hot = last[k] <= 2, col = last[k] === 1 ? '#C4553F' : last[k] === 2 ? '#34506D' : '#D3D9DF';
    const pts = mi.map((m, j) => [x(j), y(ranks[j][k])]);
    s += `<path d="${smooth(pts)}" fill="none" stroke="${col}" stroke-width="${hot ? 3 : 1.6}" data-k="o${k}" data-filter="owner:${OWNERS[k]}" style="cursor:pointer"><title>${OWNERS[k]} · click to filter the dashboard</title></path>`;
    pts.forEach((p, j) => s += `<circle cx="${p[0]}" cy="${p[1]}" r="${hot ? 4 : 3}" fill="${col}" data-k="o${k}"><title>${OWNERS[k]} · ${MONTHS[mi[j]]}: ${Math.round(share[k][j] * 100)}% delayed</title></circle>`);
    s += `<text x="${x(mi.length - 1) + 9}" y="${y(last[k]) + 4}" font-size="11.5" font-weight="${hot ? 600 : 400}" fill="${hot ? col : '#777'}" data-k="o${k}" data-filter="owner:${OWNERS[k]}" style="cursor:pointer">${OWNERS[k]} · ${Math.round(share[k][mi.length - 1] * 100)}%</text>`;
  });
  return s + '</svg>';
}

/* radar: stage pace vs plan (actual ÷ planned days), account vs segment median of completed accounts */
function radarSVG(a, size){
  const cx = size / 2, cy = size / 2, R = size / 2 - 30, MAX = 3;
  const ratio = (acc, s) => { const st = acc.stages[s]; if (!st) return null; const e = st.end || (acc.cancelDate || acc.pauseDate || ASOF); return Math.min(MAX, (e - st.start) / acc.planned[s]); };
  const peers = DATA.accts.filter(p => p.status === 'Completed' && p.seg === a.seg);
  const med = STAGES.map((n, s) => { const v = peers.map(p => ratio(p, s)).sort((p, q) => p - q); return v.length ? v[Math.floor(v.length / 2)] : 1; });
  const ang = s => -Math.PI / 2 + s * 2 * Math.PI / 6, pt = (s, v) => [cx + R * v / MAX * Math.cos(ang(s)), cy + R * v / MAX * Math.sin(ang(s))];
  let s = `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="overflow:visible">`;
  [1, 2, 3].forEach(k => s += `<polygon points="${STAGES.map((n, i) => pt(i, k).join(',')).join(' ')}" fill="none" stroke="${k === 1 ? '#34506D' : '#E6E8EB'}" stroke-width="${k === 1 ? 1.2 : 1}" ${k === 1 ? 'stroke-dasharray="3 3"' : ''}/>`);
  STAGES.forEach((n, i) => { const [ex, ey] = pt(i, MAX); s += `<line x1="${cx}" y1="${cy}" x2="${ex}" y2="${ey}" stroke="#EEF0F2"/>`; const [lx, ly] = pt(i, MAX + .42); s += `<text x="${lx}" y="${ly + 4}" text-anchor="${Math.abs(Math.cos(ang(i))) < .2 ? 'middle' : Math.cos(ang(i)) > 0 ? 'start' : 'end'}" font-size="11.5" fill="#4A5763">${STAGE_AB[i]}</text>`; });
  s += `<polygon points="${med.map((v, i) => pt(i, v).join(',')).join(' ')}" fill="#E8E8E8" fill-opacity=".6" stroke="#9A9A9A" stroke-width="1"/>`;
  const av = STAGES.map((n, i) => ratio(a, i));
  s += `<polygon points="${av.map((v, i) => pt(i, v == null ? 0 : v).join(',')).join(' ')}" fill="#3E5C76" fill-opacity=".28" stroke="#34506D" stroke-width="2"/>`;
  av.forEach((v, i) => { if (v != null) { const [px, py] = pt(i, v); s += `<circle cx="${px}" cy="${py}" r="3.5" fill="${a.stages[i].done ? '#34506D' : '#C4553F'}"><title>${STAGES[i]}: ${v >= MAX ? '≥' : ''}${v.toFixed(1)}× planned days (segment median ${med[i].toFixed(1)}×)</title></circle>`; } });
  s += `<text x="${pt(0, 1)[0] + 4}" y="${pt(0, 1)[1] + 12}" font-size="11.5" fill="#56728F">1×</text>`;
  return s + '</svg>';
}

/* NRR / GRR trailing-12-month lines with 100% reference and end labels */
function retentionSVG(W, H){
  const br = DATA.bridge, n = br.length, win = br.slice(n - 12), t = DATA.ttm;
  const sum = k => win.reduce((s, r) => s + r[k], 0);
  const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const lbl = r => `${MON[r.mo]} '${String(r.y).slice(2)}`;
  const start = win[0].start, end = win[11].end;
  const steps = [
    {l: lbl(win[0]), sub: 'start', v: start, kind: 'total'},
    {l: 'New', sub: 'logos', v: sum('newArr'), kind: 'up'},
    {l: 'Expand', full: 'Expansion', sub: '', v: sum('exp'), kind: 'up'},
    {l: 'Contract', full: 'Contraction', sub: '', v: -sum('con'), kind: 'down'},
    {l: 'Churn', sub: '', v: -sum('chu'), kind: 'down'},
    {l: lbl(win[11]), sub: 'end', v: end, kind: 'total'}
  ];
  // waterfall geometry (left 360 px)
  const WW = 324, T = 21, B = 34, L = 0, top = Math.ceil(Math.max(start + sum('newArr') + sum('exp'), end) / 1e7) * 1e7;
  const y = v => T + (H - T - B) * (1 - v / top), bw = (WW - L) / steps.length;
  let run = 0, s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
  [0, top / 2, top].forEach(v => s += `<line x1="${L}" x2="${WW}" y1="${y(v)}" y2="${y(v)}" stroke="#ECEEF0" ${v ? 'stroke-dasharray="1 3"' : ''}/>`);
  steps.forEach((st, i) => {
    const x = L + i * bw + bw * .18, w = bw * .64;
    let y0, y1;
    if (st.kind === 'total') { y0 = 0; y1 = st.v; run = st.v; }
    else { y0 = run; y1 = run + st.v; run = y1; }
    const lo = Math.min(y0, y1), hi = Math.max(y0, y1);
    const col = st.kind === 'total' ? '#34506D' : st.kind === 'up' ? '#7C95AE' : '#C4553F';
    const val = st.kind === 'total' ? money(st.v) : (st.v > 0 ? '+' : '−') + money(Math.abs(st.v));
    s += `<g data-k="wf${i}" data-tip="${st.full || st.l}${st.sub && st.kind !== 'total' ? ' ' + st.sub : ''}: ${st.kind === 'total' ? money(st.v) + ' ARR' : val + ' over 12 months'}">`;
    s += `<rect x="${x}" y="${y(hi)}" width="${w}" height="${Math.max(1.5, y(lo) - y(hi))}" rx="2" fill="${col}"${st.kind === 'down' ? ' fill-opacity=".85"' : ''}/>`;
    s += `<text x="${x + w / 2}" y="${y(hi) - 5}" text-anchor="middle" font-size="11.5" font-weight="600" fill="${st.kind === 'down' ? '#C4553F' : '#1F2B36'}">${val}</text>`;
    s += `<text x="${x + w / 2}" y="${H - 18}" text-anchor="middle" font-size="11.5" fill="#4A5763">${st.l}</text>`;
    if (st.sub) s += `<text x="${x + w / 2}" y="${H - 5}" text-anchor="middle" font-size="11.5" fill="#87919B">${st.sub}</text>`;
    s += '</g>';
    if (i < steps.length - 1) s += `<line x1="${x + w}" x2="${x + bw}" y1="${y(run)}" y2="${y(run)}" stroke="#A9B6C2" stroke-dasharray="2 2"/>`;
  });
  // retention tiles (right)
  const X0 = 344, TW2 = W - X0, tile = (key, label, y0, col, since, sinceIdx) => {
    const vals = t.map(r => r[key]), last = vals[vals.length - 1], d = (last - vals[sinceIdx]) * 100;
    const lo = Math.min(...vals, 1) - .01, hi = Math.max(...vals, 1) + .01, sw = TW2 - 13, sh = 26, sy = y0 + 47;
    const px = i => X0 + 13 + (sw - 13) * i / (vals.length - 1), py = v => sy + sh * (hi - v) / (hi - lo);
    let g = `<g data-k="${key}"><rect x="${X0}" y="${y0}" width="${TW2}" height="83" rx="6" fill="#F6F7F9"/>`;
    g += `<text x="${X0 + 13}" y="${y0 + 18}" font-size="11.5" font-weight="600" letter-spacing=".06em" fill="#87919B">${label}</text>`;
    g += `<text x="${X0 + 13}" y="${y0 + 41}" font-size="21" font-weight="600" fill="${col}">${pct1(last)}</text>`;
    g += `<text x="${X0 + TW2 - 13}" y="${y0 + 18}" text-anchor="end" font-size="11.5" font-weight="600" fill="${d < 0 ? '#C4553F' : '#56728F'}">${d >= 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(1)} pts ${since}</text>`;
    g += `<line x1="${X0 + 13}" x2="${X0 + sw}" y1="${py(1)}" y2="${py(1)}" stroke="#A9B6C2" stroke-dasharray="2 2"/>`;
    g += `<path d="${vals.map((v, i) => (i ? 'L' : 'M') + px(i) + ' ' + py(v)).join(' ')}" fill="none" stroke="${col}" stroke-width="1.8"/>`;
    g += vals.map((v, i) => `<circle cx="${px(i)}" cy="${py(v)}" r="${i === vals.length - 1 ? 3.5 : 6}" fill="${i === vals.length - 1 ? col : 'transparent'}" data-tip="${MONTHS[i]} 2026 · ${label} ${pct1(v)}"/>`).join('');
    return g + '</g>';
  };
  s += tile('nrr', 'NRR · TTM', 0, '#34506D', 'vs Jan', 0);
  s += tile('grr', 'GRR · TTM', H - 83 - 13, '#C4553F', 'vs Jul', 6);
  s += `<text x="${X0}" y="${H - 1}" font-size="11.5" fill="#87919B">dashed line = 100%</text>`;
  return s + '</svg>';
}

function kpiCard(x, y, w, h, kpi, trend, title, legend){
  return `<div class="crd" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px">
    <div class="kpi"><div class="t">${kpi.t}</div>${kpi.gauge ? `<div style="margin-top:10px">${kpi.gauge}</div>` : `<div class="bar ${kpi.red ? 'red' : ''}"><i style="width:${kpi.bar * 100}%"></i></div>`}
      <div class="big ${kpi.red ? 'red' : ''}" ${kpi.gauge ? 'style="margin-top:5px"' : ''}>${kpi.big}</div><div class="cur">${kpi.cur}</div>
      <div class="chip ${kpi.bad ? 'bad' : ''}">${kpi.chip}</div><div class="vs">${kpi.vs}</div></div>
    <div class="trend">${trend}<div class="ptitle">${title}<span class="lg">${legend}</span></div></div>
  </div>`;
}

function rowsPanel(x, y, w, h, title, desc, rows, extra){
  return `<div class="crd" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px">
    <div class="ptitle">${title} <em>| ${desc}</em>${extra || ''}</div>
    <div class="rows" style="top:52px">${rows.map(r => `<div class="row ${r.click ? 'cl' : ''} ${r.click && isOn(...r.click.split(':')) ? 'on' : ''}" ${r.click ? `data-filter="${r.click}" tabindex="0" role="button" data-tip="Click to filter the dashboard"` : ''} style="height:${r.h || 30}px"><i style="width:${Math.max(0, Math.min(1, r.f)) * 100}%"></i><b>${esc(r.l)}</b><span>${r.v}</span></div>`).join('')}</div>
  </div>`;
}

/* =========================================================
   MULTI-PAGE SHELL: navigation rail, page header, segmented filters, KPI tiles
   ========================================================= */
const PAGES = [
  {id: 'overview', g: 'Monitor', t: 'Overview', q: 'Are onboardings landing on time?', ic: 'ov'},
  {id: 'revenue', g: 'Monitor', t: 'Revenue & retention', q: 'How much ARR is waiting to go live, and are we keeping it?', ic: 'rev'},
  {id: 'delayed', g: 'Investigate', t: 'Delayed accounts', q: 'Which accounts are late, and why?', ic: 'tb'},
  {id: 'stages', g: 'Investigate', t: 'Stage bottlenecks', q: 'Where does onboarding stall?', ic: 'stg'},
  {id: 'account', g: 'Investigate', t: 'Account investigation', q: 'What is holding this account back?', ic: 'inv'},
  {id: 'team', g: 'Optimise', t: 'Team & owners', q: 'Who needs help to land their accounts?', ic: 'team'},
  {id: 'about', g: 'About', t: 'Definitions & how to use', q: 'What does each number mean?', ic: 'info'}
];
Object.assign(ICON, {
  rev: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 12l4-4 3 3 5-6"/><path d="M10 5h4v4"/></svg>',
  stg: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 3h12l-4.5 5.5V13l-3 1.5V8.5z"/></svg>',
  team: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="6" cy="5.5" r="2.5"/><path d="M1.5 14c.6-2.6 2.3-4 4.5-4s3.9 1.4 4.5 4"/><circle cx="11.5" cy="6" r="2"/><path d="M11 10c1.8.1 3 1.3 3.5 3.5"/></svg>',
  info: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="6.5"/><path d="M8 7v4.5M8 4.6v.1"/></svg>'
});
const REG_SHORT = {'North America': 'NORAM'};

function rail(st){
  const groups = [...new Set(PAGES.map(p => p.g))];
  return `<nav class="rail" aria-label="Pages">
    <div class="brand"><div class="logo">ABC</div><div class="bt"><b>Onboarding intelligence</b><span>ABC LLC · Customer success</span></div></div>
    ${groups.map(g => `<div class="grp"><span class="gl">${g}</span>${PAGES.filter(p => p.g === g).map(p => `<button data-nav="${p.id}" aria-current="${st.view === p.id ? 'page' : 'false'}" data-tipr="${p.t}">${ICON[p.ic]}<span class="nl">${p.t}</span></button>`).join('')}</div>`).join('')}
    <div class="rf"><span class="live"></span><span class="nl">Data as of 30 Nov 2026<br>${SOURCE} · fake data</span></div>
  </nav>`;
}

function segCtl(k, label, vals){
  const cur = appState.gf[k];
  return `<div class="segc"><span class="sl">${label}</span><div class="sg" role="group" aria-label="${label}">
    <button data-setf="${k}:" aria-pressed="${cur == null}">All</button>
    ${vals.map(v => `<button data-setf="${k}:${esc(v)}" aria-pressed="${cur === v}">${esc(REG_SHORT[v] || v)}</button>`).join('')}</div></div>`;
}

function header(st){
  const P = PAGES.find(p => p.id === st.view) || PAGES[0];
  const extra = Object.entries(st.gf).filter(([k]) => k !== 'seg' && k !== 'region');
  const nExtra = extra.length;
  return `<div class="crumb">${P.g} / ${P.t}</div>
  <div class="ttl"><h1>${P.t}</h1><span class="q">${P.q}</span></div>
  <div class="meta">As of 30 Nov 2026 · Fake data · ${SOURCE}<button class="ibtn" data-nav="about" aria-label="Definitions and how to use">i</button></div>
  <div class="fbar">
    ${segCtl('seg', 'Segment', SEGMENTS)}
    ${segCtl('region', 'Region', REGIONS)}
    <button class="ftog" data-ftog aria-expanded="${st.fopen}"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M1.5 3h13l-5 6v4.5l-3 1.5V9z"/></svg>More filters${nExtra ? ` <b>${nExtra}</b>` : ''}<span class="car" aria-hidden="true">${st.fopen ? '▴' : '▾'}</span></button>
    ${!st.fopen && nExtra ? `<span class="chips">${extra.map(([k, v]) => `<button class="fchip" data-filter="${k}:${v}" data-tip="Remove this filter">${GF_LABEL[k]}: <b>${esc(gfValue(k, v))}</b> <span aria-hidden="true">✕</span></button>`).join('')}</span>` : ''}
    ${Object.keys(st.gf).length ? '<button class="lnk clr" data-clearf>Clear all</button>' : '<span class="cue">Tip: click any chart to filter every page</span>'}
  </div>
  ${st.fopen ? filterPanel(st) : ''}
  <div class="tiles">${tilesFor(st).map(tile).join('')}</div>`;
}

/* KPI tile: label, value, comparison line, mini bar sparkline (current period dark) */
function sparkBars(vals, red){
  const v = vals.map(x => x == null ? null : +x), ok = v.filter(x => x != null);
  if (ok.length < 2) return '';
  const W = 160, H = 21, mx = Math.max(...ok), mn = Math.min(...ok), lo = mn - (mx - mn || mx * .1) * .6, bw = W / v.length;
  return `<svg class="spk" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${v.map((x, i) => x == null ? '' : `<rect x="${i * bw + 1}" y="${H - Math.max(1.5, H * (x - lo) / (mx - lo || 1))}" width="${Math.max(1, bw - 2)}" height="${Math.max(1.5, H * (x - lo) / (mx - lo || 1))}" rx="1" fill="${i === v.length - 1 ? (red ? '#C4553F' : '#1F2B36') : '#DCE3EA'}"/>`).join('')}</svg>`;
}
function tile(o){
  return `<div class="tile${o.nav ? ' go' : ''}"${o.nav ? ` data-nav="${o.nav}" role="button" tabindex="0"` : ''}${o.tip ? ` data-tip="${esc(o.tip)}"` : ''}>
    <span class="tl">${o.l}</span><b class="${o.red ? 'red' : ''}">${o.v}</b><span class="ts ${o.cls || ''}">${o.sub || '&nbsp;'}</span>${o.spark ? sparkBars(o.spark, o.red) : ''}</div>`;
}
const signPts = d => `${d >= 0 ? '▲' : '▼'} ${Math.abs(d * 100).toFixed(1)} pts`;
function tilesFor(st){
  const {k, series, ttm, bridge, accts} = DATA, n = bridge.length, win = bridge.slice(n - 12);
  const del = accts.filter(a => a.delayed), act = accts.filter(a => a.status === 'Active');
  const sum = f => win.reduce((s, r) => s + r[f], 0);
  if (st.view === 'revenue') return [
    {l: 'New ARR · TTM', v: money(sum('newArr')), sub: `${win.reduce((s, r) => s + r.newLogos, 0)} new logos`, spark: win.map(r => r.newArr)},
    {l: 'Expansion · TTM', v: money(sum('exp')), sub: `${pct1(sum('exp') / win[0].start)} of starting ARR`, spark: win.map(r => r.exp)},
    {l: 'Contraction · TTM', v: '−' + money(sum('con')), red: 1, sub: `${pct1(sum('con') / win[0].start)} of starting ARR`, spark: win.map(r => r.con)},
    {l: 'Churned ARR · TTM', v: '−' + money(sum('chu')), red: 1, sub: `${pct1(sum('chu') / win[0].start)} of starting ARR`, spark: win.map(r => r.chu)},
    {l: 'Customers', v: bridge[n - 1].endLogos.toLocaleString('en-US'), sub: `▲ ${bridge[n - 1].endLogos - win[0].startLogos} in 12 months`, cls: 'good', spark: win.map(r => r.endLogos)},
    {l: 'Logo churn · TTM', v: pct1(k.logoChurn), red: 1, sub: `${win.reduce((s, r) => s + r.churnLogos, 0)} customers lost`, spark: ttm.map(r => r.logoChurn)}
  ];
  if (st.view === 'delayed') {
    const avgLate = del.length ? Math.round(del.reduce((s, a) => s + a.daysDelayed, 0) / del.length) : 0;
    const quiet = act.filter(a => ASOF - a.lastAct > 14).length, high = del.filter(a => a.risk === 'High').length;
    const oldest = act.filter(a => a.blockerRaised).reduce((m, a) => Math.max(m, ASOF - a.blockerRaised), 0);
    return [
      {l: 'Delayed accounts', v: k.delayed, red: 1, sub: `${pct(k.delayed / Math.max(1, k.active))} of active`, spark: series.map(s => s.delayed)},
      {l: 'ARR at risk', v: money(k.arrRisk), red: 1, sub: `${pct(k.arrRisk / Math.max(1, k.arrOnb))} of ARR in onboarding`, spark: series.map(s => s.arrRisk)},
      {l: 'Avg days late', v: avgLate + ' d', sub: `longest ${del.reduce((m, a) => Math.max(m, a.daysDelayed), 0)} days`},
      {l: 'High risk', v: high, red: high > 0, sub: '>30 days late or quiet >14 d'},
      {l: 'Quiet accounts', v: quiet, sub: 'no activity for 14+ days'},
      {l: 'Oldest open blocker', v: oldest + ' d', sub: 'days since it was raised'}
    ];
  }
  if (st.view === 'stages') {
    const blocked = act.filter(a => a.blocker !== 'None');
    const byB = Object.entries(blocked.reduce((m, a) => (m[a.blocker] = (m[a.blocker] || 0) + 1, m), {})).sort((a, b) => b[1] - a[1]);
    const med = STAGES.map((nm, s) => { const v = accts.map(a => stageRatio(a, s)).filter(x => x != null).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : 0; });
    const lateBy = STAGES.map((nm, s) => del.filter(a => a.curStage === s).length), lateStage = lateBy.indexOf(Math.max(...lateBy));
    const lateDays = del.map(a => a.daysDelayed).sort((a, b) => a - b);
    return [
      {l: 'Open blockers', v: blocked.length, red: blocked.length > 0, sub: `${pct(blocked.length / Math.max(1, act.length))} of active accounts`},
      {l: 'ARR blocked', v: money(blocked.reduce((s, a) => s + a.arr, 0)), red: 1, sub: 'ARR of accounts with a blocker'},
      {l: 'Most delays sit in', v: STAGE_AB[lateStage], sub: `${lateBy[lateStage]} of ${del.length} delayed accounts`},
      {l: 'Top blocker', v: byB[0] ? byB[0][1] : 0, sub: byB[0] ? byB[0][0] : 'none open', tip: byB[0] ? byB[0][0] : ''},
      {l: 'Stuck in UAT', v: act.filter(a => a.curStage === 4).length, sub: `${act.filter(a => a.curStage === 4 && a.delayed).length} of them late`},
      {l: 'Median days late', v: (lateDays.length ? lateDays[Math.floor(lateDays.length / 2)] : 0) + ' d', sub: 'across delayed accounts'}
    ];
  }
  if (st.view === 'team') {
    const per = OWNERS.map(o => { const a = act.filter(x => x.owner === o); return {o, n: a.length, d: a.filter(x => x.delayed).length}; }).filter(r => r.n);
    const busiest = per.slice().sort((a, b) => b.n - a.n)[0] || {o: '–', n: 0};
    const worst = per.slice().sort((a, b) => b.d / b.n - a.d / a.n)[0] || {o: '–', n: 1, d: 0};
    const ot = OWNERS.map(o => { const c = accts.filter(x => x.owner === o && x.status === 'Completed'); return {o, r: c.length ? c.filter(x => x.goLive <= x.expected).length / c.length : null, c: c.length}; }).filter(r => r.r != null && r.c >= 5).sort((a, b) => b.r - a.r);
    return [
      {l: 'Owners', v: per.length, sub: 'with active onboardings'},
      {l: 'Active per owner', v: (act.length / Math.max(1, per.length)).toFixed(1), sub: 'average workload'},
      {l: 'Busiest owner', v: busiest.n, sub: busiest.o + ' · active accounts'},
      {l: 'Highest delay rate', v: pct(worst.d / Math.max(1, worst.n)), red: 1, sub: worst.o},
      {l: 'Best on-time rate', v: ot[0] ? pct(ot[0].r) : '–', cls: 'good', sub: ot[0] ? ot[0].o + ' · completed' : ''},
      {l: 'ARR at risk', v: money(k.arrRisk), red: 1, sub: `${k.delayed} delayed accounts`, nav: 'delayed'}
    ];
  }
  if (st.view === 'account') {
    const a = DATA.accts.find(x => x.id === st.acc) || BASE.accts.find(x => x.id === st.acc);
    const done = a.acts.filter(x => x.done).length;
    return [
      {l: 'ARR', v: money(a.arr), sub: `${a.seg} · ${regL(a.region)}`},
      {l: 'Days late', v: a.daysDelayed || 0, red: a.daysDelayed > 0, sub: `expected ${fmtS(a.expected)}`},
      {l: 'Progress', v: pct(a.progress), sub: a.status === 'Completed' ? 'live' : 'in ' + STAGES[a.curStage]},
      {l: 'Days elapsed', v: (a.goLive || ASOF) - a.start, sub: `since ${fmtS(a.start)}`},
      {l: 'Activities done', v: `${done}/${a.acts.length}`, sub: `${a.acts.filter(x => x.blocked).length} blocked`},
      {l: 'Open blocker', v: a.blockerRaised ? (ASOF - a.blockerRaised) + ' d' : '–', red: !!a.blockerRaised, sub: a.blocker === 'None' ? 'no open blocker' : a.blocker, tip: a.blocker}
    ];
  }
  // overview + about: company context
  return [
    {l: 'ARR', v: money(k.arr), sub: `▲ ${money(k.arr - win[0].start)} in 12 months`, cls: 'good', spark: win.map(r => r.end)},
    {l: 'NRR · TTM', v: pct1(k.nrr), sub: `${signPts(k.nrr - ttm[0].nrr)} vs Jan`, cls: k.nrr < ttm[0].nrr ? 'bad' : 'good', spark: ttm.map(r => r.nrr)},
    {l: 'GRR · TTM', v: pct1(k.grr), red: 1, sub: `${signPts(k.grr - ttm[6].grr)} vs Jul`, cls: 'bad', spark: ttm.map(r => r.grr)},
    {l: 'ARR in onboarding', v: money(k.arrOnb), sub: `${k.active} active accounts`, spark: series.map(s => s.arrOnb)},
    {l: 'ARR at risk', v: money(k.arrRisk), red: 1, sub: `${k.delayed} delayed · click to open`, spark: series.map(s => s.arrRisk), nav: 'delayed'},
    {l: 'Avg time to live', v: k.avgDur == null ? '–' : Math.round(k.avgDur) + ' d', sub: `${k.completed} completed`, spark: series.map(s => s.avgDur)}
  ];
}

/* ---------- shared helpers for the new pages ---------- */
function stageRatio(a, s){ const st = a.stages.find(x => x.s === s); if (!st || !a.planned[s]) return null; const e = st.end || (a.cancelDate || a.pauseDate || ASOF); return (e - st.start) / a.planned[s]; }
const card = (x, y, w, h, title, body, extra) => `<div class="crd" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"${extra || ''}><div class="ptitle">${title}</div>${body}</div>`;

/* overview: severity cards for the accounts that need attention */
function needsAttention(){
  const rank = {High: 0, Medium: 1, Low: 2};
  const list = DATA.accts.filter(a => a.delayed).sort((a, b) => rank[a.risk] - rank[b.risk] || b.arr - a.arr).slice(0, 3);
  const body = `<div class="nlist">${list.map(a => `<button class="ncard ${a.risk}" data-acc="${a.id}">
      <span class="nh"><b>${esc(a.name)}</b><span class="pill ${a.risk}">${a.risk}</span></span>
      <span class="nd">${a.daysDelayed} days late · ${STAGES[a.curStage]} · ${esc(a.blocker === 'None' ? 'no blocker logged' : a.blocker)}</span>
      <span class="na">${money(a.arr)} ARR<span aria-hidden="true">›</span></span></button>`).join('') || '<div class="empty">No delayed accounts in this selection.</div>'}
    <button class="lnk more" data-nav="delayed">View all ${DATA.k.delayed} delayed accounts →</button></div>`;
  return card(647, 698, 579, 248, 'Needs attention now <em>| highest risk first, then ARR · click to investigate</em>', body);
}

/* ---------- Revenue & retention ---------- */
function monthlyBridgeSVG(W, H){
  const br = DATA.bridge, win = br.slice(br.length - 12), MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const up = Math.max(...win.map(r => r.newArr + r.exp)), dn = Math.max(...win.map(r => r.con + r.chu));
  const L = 76, R = 13, T = 21, B = 47, ih = H - T - B, top = Math.ceil(up / 5e5) * 5e5, bot = Math.ceil(dn / 5e5) * 5e5;
  const y = v => T + ih * (top - v) / (top + bot), bw = (W - L - R) / win.length;
  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
  [top, top / 2, 0, -bot].forEach(v => s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${v ? '#ECEEF0' : '#A9B6C2'}" ${v ? 'stroke-dasharray="1 3"' : ''}/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" font-size="11.5" fill="#87919B">${v ? (v > 0 ? '+' : '−') + money(Math.abs(v)) : '0'}</text>`);
  win.forEach((r, i) => {
    const x = L + i * bw + bw * .22, w = bw * .56, net = r.newArr + r.exp - r.con - r.chu, lab = `${MON[r.mo]} '${String(r.y).slice(2)}`;
    s += `<g data-k="m${i}" data-tip="${lab}: +${money(r.newArr)} new · +${money(r.exp)} expansion · −${money(r.con)} contraction · −${money(r.chu)} churn · ending ARR ${money(r.end)}">`;
    s += `<rect x="${x}" y="${y(r.newArr)}" width="${w}" height="${y(0) - y(r.newArr)}" fill="#34506D"/>`;
    s += `<rect x="${x}" y="${y(r.newArr + r.exp)}" width="${w}" height="${y(r.newArr) - y(r.newArr + r.exp)}" fill="#A3B6C8"/>`;
    s += `<rect x="${x}" y="${y(0)}" width="${w}" height="${y(-r.con) - y(0)}" fill="#EBB8AC"/>`;
    s += `<rect x="${x}" y="${y(-r.con)}" width="${w}" height="${y(-r.con - r.chu) - y(-r.con)}" fill="#C4553F"/>`;
    s += `<text x="${x + w / 2}" y="${y(r.newArr + r.exp) - 5}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#1F2B36">${net >= 0 ? '+' : '−'}${money(Math.abs(net))}</text>`;
    s += `<text x="${x + w / 2}" y="${H - 26}" text-anchor="middle" font-size="11.5" fill="#4A5763">${lab}</text>`;
    s += `<text x="${x + w / 2}" y="${H - 8}" text-anchor="middle" font-size="11.5" fill="#87919B">${money(r.end)}</text></g>`;
  });
  s += `<text x="${L - 8}" y="${H - 8}" text-anchor="end" font-size="11.5" fill="#87919B">ending ARR</text>`;
  return s + '</svg>';
}
function arrWaitingSVG(W, H){
  const act = DATA.accts.filter(a => a.status === 'Active'), MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const bk = [{l: 'Overdue', f: a => a.expected < ASOF, red: 1}];
  for (let m = 0; m < 5; m++) { const y0 = Date.UTC(2026, 11 + m, 1) / DAY, y1 = Date.UTC(2026, 12 + m, 1) / DAY, d = new Date(y0 * DAY); bk.push({l: `${MON[d.getUTCMonth()]} '${String(d.getUTCFullYear()).slice(2)}`, f: a => a.expected >= Math.max(y0, ASOF) && a.expected < y1}); }
  bk.push({l: 'Later', f: a => a.expected >= Date.UTC(2027, 4, 1) / DAY});
  bk.forEach(b => { b.a = act.filter(b.f); b.v = b.a.reduce((s, a) => s + a.arr, 0); });
  const mx = Math.max(1, ...bk.map(b => b.v)), L = 8, T = 34, B = 47, bw = (W - L * 2) / bk.length, y = v => T + (H - T - B) * (1 - v / mx);
  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
  bk.forEach((b, i) => {
    const x = L + i * bw + bw * .2, w = bw * .6;
    s += `<g${b.red ? ' data-nav="delayed" style="cursor:pointer"' : ''} data-tip="${b.l}: ${money(b.v)} ARR across ${b.a.length} accounts${b.red ? ' · click to open the delayed table' : ''}">`;
    s += `<rect x="${x}" y="${y(b.v)}" width="${w}" height="${Math.max(1.5, y(0) - y(b.v))}" rx="2" fill="${b.red ? '#C4553F' : '#7C95AE'}"/>`;
    s += `<text x="${x + w / 2}" y="${y(b.v) - 5}" text-anchor="middle" font-size="11.5" font-weight="600" fill="${b.red ? '#C4553F' : '#1F2B36'}">${money(b.v)}</text>`;
    s += `<text x="${x + w / 2}" y="${H - 26}" text-anchor="middle" font-size="11.5" fill="#4A5763">${b.l}</text>`;
    s += `<text x="${x + w / 2}" y="${H - 8}" text-anchor="middle" font-size="11.5" fill="#87919B">${b.a.length} acc.</text></g>`;
  });
  return s + `<line x1="${L}" x2="${W - L}" y1="${y(0)}" y2="${y(0)}" stroke="#A9B6C2"/></svg>`;
}
function revenueView(st){
  let h = header(st);
  h += card(34, 172, 1192, 380, `Monthly ARR movement <em>| what each month added and lost · Dec 2025 – Nov 2026</em><span class="lg"><span>${KEY('#34506D')}new</span><span>${KEY('#A3B6C8')}expansion</span><span>${KEY('#EBB8AC', '#C4553F')}contraction</span><span>${KEY('#C4553F')}churn</span></span>`,
    `<div style="position:absolute;left:16px;top:47px">${monthlyBridgeSVG(1158, 318)}</div>`);
  h += card(34, 565, 600, 381, `ARR bridge and retention <em>| trailing 12 months</em><span class="lg"><span>${KEY('#7C95AE')}added</span><span>${KEY('#C4553F')}lost</span></span>`,
    `<div style="position:absolute;left:16px;top:47px">${retentionSVG(566, 318)}</div>`);
  h += card(647, 565, 579, 381, `ARR waiting to go live <em>| active accounts by expected go-live month · red is already overdue</em>`,
    `<div style="position:absolute;left:16px;top:47px">${arrWaitingSVG(547, 318)}</div>`);
  return h;
}

/* ---------- Stage bottlenecks ---------- */
const PACE = [[1.1, '#DCE3EA', 'on plan (≤1.1×)'], [1.6, '#A3B6C8', 'slower (≤1.6×)'], [2.5, '#EBB8AC', 'much slower (≤2.5×)'], [Infinity, '#C4553F', 'severely slow (>2.5×)']];
const paceCol = r => PACE.find(p => r <= p[0])[1];
function stagesView(st){
  let h = header(st);
  const act = DATA.accts.filter(a => a.status === 'Active').sort((a, b) => b.daysDelayed - a.daysDelayed || a.expected - b.expected);
  const cols = `grid-template-columns:200px 58px repeat(6,1fr)`;
  const heat = `<div class="hm-head" style="${cols}"><span>Account</span><span>Late</span>${STAGE_AB.map(s => `<span>${s}</span>`).join('')}</div>
    <div class="hm" role="table">${act.map(a => `<div class="hm-row" style="${cols}" data-acc="${a.id}" role="row" tabindex="0">
      <span class="hm-n"><b>${esc(a.name)}</b><small>${a.owner} · ${a.seg}</small></span>
      <span class="hm-l ${a.delayed ? 'red' : ''}">${a.delayed ? a.daysDelayed + ' d' : 'on track'}</span>
      ${STAGES.map((nm, s) => { const r = stageRatio(a, s), cur = a.curStage === s; return `<span class="hm-c${cur ? ' cur' + (a.delayed ? ' late' : '') : ''}" style="background:${r == null ? '#F3F5F7' : paceCol(r)}" data-tip="${esc(a.name)} · ${nm}: ${r == null ? 'not started' : r.toFixed(1) + '× planned days (' + Math.round(r * a.planned[s]) + ' of ' + a.planned[s] + ')' + (cur ? ' · current stage' : '')}"></span>`; }).join('')}
    </div>`).join('')}</div>`;
  h += card(34, 172, 760, 774, `Stage pace by account <em>| actual ÷ planned days · current stage outlined · click a row to investigate</em>`,
    `<div class="hm-lg">${PACE.map(p => `<span>${KEY(p[1], p[1] === '#DCE3EA' ? '#A9B6C2' : p[1])}${p[2]}</span>`).join('')}<span>${KEY('#F3F5F7', '#A9B6C2')}not started</span></div>${heat}`);
  // blockers by type
  const blocked = DATA.accts.filter(a => a.status === 'Active' && a.blocker !== 'None');
  const byB = Object.values(blocked.reduce((m, a) => { (m[a.blocker] ||= {b: a.blocker, n: 0, arr: 0}); m[a.blocker].n++; m[a.blocker].arr += a.arr; return m; }, {})).sort((a, b) => b.n - a.n || b.arr - a.arr);
  const mx = Math.max(1, ...byB.map(b => b.n));
  h += card(807, 172, 419, 380, `Open blockers by type <em>| active accounts · click to list them</em>`,
    `<div class="blist">${byB.map(b => `<button class="brow" data-goq="${esc(b.b)}" data-tip="Open the delayed table searched for this blocker"><span class="bl"><span>${esc(b.b)}</span><b>${b.n} · ${money(b.arr)}</b></span><i style="width:${b.n / mx * 100}%"></i></button>`).join('') || '<div class="empty">No open blockers in this selection.</div>'}</div>`);
  // days in stage vs plan
  h += card(807, 565, 419, 381, `Days in stage vs plan <em>| median of finished stages</em><span class="lg"><span>${KEY('#A9B6C2')}plan</span><span>${KEY('#34506D')}actual</span></span>`,
    `<div style="position:absolute;left:16px;top:47px">${dwellSVG(387, 318)}</div>`);
  return h;
}
function dwellSVG(W, H){
  const rows = STAGES.map((nm, s) => {
    const fin = DATA.accts.map(a => { const st = a.stages.find(x => x.s === s && x.done); return st ? {act: st.end - st.start, plan: a.planned[s]} : null; }).filter(Boolean);
    const med = arr => { const v = arr.slice().sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : 0; };
    return {nm, n: fin.length, act: med(fin.map(f => f.act)), plan: med(fin.map(f => f.plan))};
  });
  const L = 112, R = 72, mx = Math.max(1, ...rows.map(r => Math.max(r.act, r.plan))) * 1.05, x = v => L + (W - L - R) * v / mx, rh = (H - 21) / rows.length;
  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
  rows.forEach((r, i) => {
    const cy = 8 + i * rh + rh / 2, over = r.plan && r.act > r.plan * 1.2;
    s += `<g data-k="dw${i}" data-tip="${r.nm}: median ${Math.round(r.act)} days vs ${Math.round(r.plan)} planned · ${r.n} finished">`;
    s += `<text x="0" y="${cy + 4}" font-size="11.5" fill="#4A5763">${r.nm}</text>`;
    s += `<line x1="${x(Math.min(r.act, r.plan))}" x2="${x(Math.max(r.act, r.plan))}" y1="${cy}" y2="${cy}" stroke="${over ? '#EBB8AC' : '#C7D3DE'}" stroke-width="5" stroke-linecap="round"/>`;
    s += `<circle cx="${x(r.plan)}" cy="${cy}" r="5" fill="#fff" stroke="#A9B6C2" stroke-width="2"/><circle cx="${x(r.act)}" cy="${cy}" r="5.5" fill="${over ? '#C4553F' : '#34506D'}"/>`;
    s += `<text x="${W}" y="${cy + 4}" text-anchor="end" font-size="11.5" font-weight="600" fill="${over ? '#C4553F' : '#1F2B36'}">${Math.round(r.act)} d <tspan font-weight="400" fill="#87919B">/ ${Math.round(r.plan)}</tspan></text></g>`;
  });
  return s + `<text x="${L}" y="${H - 2}" font-size="11.5" fill="#87919B">days · actual / planned</text></svg>`;
}

/* ---------- Team & owners ---------- */
function teamView(st){
  let h = header(st);
  const rows = OWNERS.map(o => {
    const all = DATA.accts.filter(a => a.owner === o), act = all.filter(a => a.status === 'Active'), del = act.filter(a => a.delayed), comp = all.filter(a => a.status === 'Completed');
    return {o, regions: [...new Set(all.map(a => REG_SHORT[a.region] || a.region))].join(', '), n: act.length, d: del.length, r: act.length ? del.length / act.length : 0,
      late: del.length ? Math.round(del.reduce((s, a) => s + a.daysDelayed, 0) / del.length) : 0, ot: comp.length ? comp.filter(a => a.goLive <= a.expected).length / comp.length : null,
      onb: act.reduce((s, a) => s + a.arr, 0), risk: del.reduce((s, a) => s + a.arr, 0)};
  }).filter(r => r.n || r.ot != null).sort((a, b) => b.r - a.r || b.d - a.d);
  const mxN = Math.max(1, ...rows.map(r => r.n));
  const tbl = `<div class="otbl"><table><colgroup><col style="width:34px"><col style="width:150px"><col style="width:180px"><col><col style="width:200px"><col style="width:110px"><col style="width:120px"><col style="width:130px"><col style="width:120px"></colgroup>
    <thead><tr><th>#</th><th>Owner</th><th>Regions</th><th>Active workload</th><th>% delayed</th><th>Avg days late</th><th>On-time (done)</th><th>ARR in onboarding</th><th>ARR at risk</th></tr></thead>
    <tbody>${rows.map((r, i) => `<tr data-filter="owner:${r.o}" class="${isOn('owner', r.o) ? 'on' : ''}" tabindex="0" data-tip="Click to filter the dashboard to ${r.o}">
      <td class="ix">${i + 1}</td><td><b>${r.o}</b></td><td>${r.regions}</td>
      <td><div class="ub2"><span>${r.n}</span><i style="width:${r.n / mxN * 100}%"></i></div></td>
      <td><div class="vb2"><span class="${r.r > .3 ? 'red' : ''}">${pct(r.r)}</span><i style="width:${r.r * 100}%"></i></div></td>
      <td>${r.d ? r.late + ' d' : '–'}</td><td>${r.ot == null ? '–' : pct(r.ot)}</td><td>${money(r.onb)}</td><td class="${r.risk ? 'red' : ''}">${r.risk ? money(r.risk) : '–'}</td></tr>`).join('')}</tbody></table></div>`;
  h += card(34, 172, 1192, 380, `Owner scorecard <em>| sorted by share of active accounts delayed · click a row to filter</em>`, tbl);
  h += card(34, 565, 600, 381, `Owner rank by % delayed <em>| Jun – Nov month-ends · click a line to filter</em>`, `<div style="position:absolute;left:16px;top:47px">${bumpSVG(566, 318)}</div>`);
  const vb = ['Status', 'Segment', 'Region'].includes(st.viewBy) ? st.viewBy : 'Segment', act = DATA.accts.filter(a => a.status === 'Active'), k = DATA.k;
  const vbSel = `<span style="position:absolute;left:0;top:0">View by:<span class="seg">${['Status', 'Segment', 'Region'].map(o => `<button data-vb="${o}" aria-pressed="${o === vb}">${o}</button>`).join('')}</span> <em style="margin-left:5px">| ${vb === 'Status' ? 'share | count, all accounts' : '% delayed | active'}</em></span>`;
  if (vb === 'Status') {
    const stat = STATUSES.map(s => ({l: s, n: DATA.accts.filter(a => a.status === s).length}));
    h += rowsPanel(647, 565, 579, 381, '', '', stat.map(s => ({l: s.l, f: s.n / Math.max(1, k.total), v: `${pct(s.n / Math.max(1, k.total))} | ${s.n}`, h: 47, click: 'status:' + s.l})), vbSel);
  } else {
    const key = vb === 'Segment' ? 'seg' : 'region', list = vb === 'Segment' ? SEGMENTS : REGIONS;
    h += rowsPanel(647, 565, 579, 381, '', '', list.map(v => { const a = act.filter(x => x[key] === v), d = a.filter(x => x.delayed); return {l: regL(v), f: a.length ? d.length / a.length : 0, v: `${a.length ? pct(d.length / a.length) : '–'} | ${a.length}`, h: 47, click: key + ':' + v}; }), vbSel);
  }
  return h.replace('<div class="ptitle"> <em>| </em>', '<div class="ptitle">');
}

/* ---------- About ---------- */
function aboutView(st){
  let h = header(st);
  const steps = [
    ['Pick a page from the rail on the left', 'Hover the rail to see page names. Monitor pages answer "how are we doing", Investigate pages answer "why", Optimise answers "who needs help".'],
    ['Filter once, everywhere', 'Use the Segment and Region switches, More filters, or click any segment, stage, owner or status in a chart. Every page, tile and table follows the same filter. Clear all resets it.'],
    ['Drill from a number to an account', 'ARR at risk and the red Overdue bar open the delayed-accounts table. Rows, dots and severity cards open the account investigation page.'],
    ['Read the tiles', 'Each tile shows the value, how it changed, and a mini bar history where the dark bar is the latest month.'],
    ['Trust the source line', 'The rail footer and header say where the numbers came from: Live from Tableau inside the workbook, Preview (CSV) in a browser.']
  ];
  h += card(34, 172, 590, 774, 'How to use this dashboard', `<ol class="steps">${steps.map(([t, d]) => `<li><b>${t}</b><span>${d}</span></li>`).join('')}</ol>
    <div class="srcbox"><b>Data</b><span>Four tables: onboarding accounts, onboarding stages, onboarding activities and the monthly ARR bridge. ABC LLC is a fictional company and all data is fake, as of 30 Nov 2026.</span></div>`);
  h += card(637, 172, 589, 774, 'Metric definitions', `<dl class="defl">${DEFS.map(([t, d]) => `<dt>${t}</dt><dd>${d}</dd>`).join('')}</dl>`);
  return h;
}


function overview(st){
  const {accts, series, k} = DATA;
  const act = accts.filter(a => a.status === 'Active');
  const del = accts.filter(a => a.delayed);
  const dRate = k.rateLast3 - k.ratePrev3;
  const dAct = k.active - k.activePrev, dDel = k.delayed - k.delayedPrev;
  const sgn = v => (v > 0 ? '▲ ' : v < 0 ? '▼ ' : '') + Math.abs(v);
  let h = header(st);
  // left KPI + trend cards
  h += kpiCard(34, 172, 600, 250, {t:'On-time<br>completion', bar:k.rate, gauge:gaugeSVG(k.rate, .8, 100), big:k.completed ? pct(k.rate) : '–', cur:`${k.onTime} / ${k.completed} on time`, chip:sgn(Math.round(dRate * 100)) + ' pts', bad:dRate < 0, vs:'Sep–Nov vs<br>Jun–Aug'},
    trendSVG({solid: series.map(s => s.rate), max:1, ticks:[0,.5,1], tf:v => Math.round(v * 100) + '%', target:.8, tip:i => series[i].rate == null ? 'no completions' : `${pct(series[i].rate)} on time (${series[i].onTime} of ${series[i].completed})`}),
    'On-time rate by go-live month', `<span>${KEY('#3E5C76')}on-time %</span>`);
  h += kpiCard(34, 435, 600, 250, {t:'Active<br>onboardings', bar:k.active / k.total, big:k.active, cur:`of ${k.total} accounts<br>${k.completed} completed`, chip:sgn(dAct), bad:false, vs:'vs 31 Oct<br>month-end'},
    streamSVG(),
    'Active onboardings by stage', '<em>month-end</em>');
  h += kpiCard(34, 698, 600, 248, {t:'Delayed<br>accounts', red:true, bar:k.delayed / k.active, big:k.delayed, cur:`${pct(k.delayed / k.active)} of active<br>${del.length ? `avg ${Math.round(del.reduce((s, a) => s + a.daysDelayed, 0) / del.length)} days late` : 'none delayed'}`, chip:sgn(dDel), bad:dDel > 0, vs:'vs 31 Oct<br>month-end'},
    swarmSVG(),
    'Schedule position', `<span>${KEY('#C4553F')}delayed</span><span>${KEY('#3E5C76')}on track</span>`);
  // status panel
  h += `<div class="crd" style="left:647px;top:172px;width:579px;height:250px">
    <div class="ptitle">ARR bridge and retention <em>| trailing 12 months to Nov 2026</em><span class="lg"><span>${KEY('#7C95AE')}added</span><span>${KEY('#C4553F')}lost</span></span></div>
    <div style="position:absolute;left:16px;top:42px">${retentionSVG(547, 196)}</div></div>`;
  // stage panel
  h += `<div class="crd" style="left:647px;top:435px;width:579px;height:250px">
    <div class="ptitle">Stage flow <em>| segment → current stage → schedule · click to filter</em></div>
    <div style="position:absolute;left:16px;top:44px">${sankeySVG(547, 196)}</div></div>`;
  h += needsAttention();
  return h.replace('<div class="ptitle"> <em>| </em>', '<div class="ptitle">');
}

/* legend key: dotted ring with a solid centre (HTML and in-SVG variants) */
const KEY = (col, ring) => `<svg class="key" width="13" height="13" viewBox="0 0 13 13" aria-hidden="true"><circle cx="6.5" cy="6.5" r="5.6" fill="${col}" fill-opacity=".18" stroke="${ring || col}" stroke-width="1.2" stroke-dasharray="1.3 1.7"/><circle cx="6.5" cy="6.5" r="2.4" fill="${col}"/></svg>`;
const keySVG = (x, y, col, ring) => `<circle cx="${x}" cy="${y}" r="5.6" fill="${col}" fill-opacity=".18" stroke="${ring || col}" stroke-width="1.2" stroke-dasharray="1.3 1.7"/><circle cx="${x}" cy="${y}" r="2.4" fill="${col}"/>`;

/* table columns, styled after a pipeline-report table: row index, two-line identity cells,
   numbered stage pills, value-over-bar cells, unit-bar progress, icon + colour status.
   [key, header, width (0 = rest), cell renderer, optional header legend]; Account cannot be hidden. */
const STAGE_TINT = ['#F1F4F7','#E9EEF3','#E2E8EE','#DAE2EA','#D2DBE5','#CAD5E0'];
const maxArr = () => Math.max(1, ...DATA.accts.filter(a => a.delayed).map(a => a.arr));
const TCOLS = [
  ['idx', '#', 34, (a, max, i) => `<td class="ix">${i + 1}</td>`],
  ['name', 'Account', 152, a => `<td><div class="two"><small>${a.id}</small><b>${esc(a.name)}</b></div></td>`],
  ['seg', 'Segment', 96, a => `<td>${a.seg}</td>`],
  ['region', 'Region', 112, a => `<td>${regL(a.region)}</td>`],
  ['owner', 'Owner', 104, a => `<td>${a.owner}</td>`],
  ['stage', 'Stage', 160, a => `<td><span class="spill" style="background:${STAGE_TINT[a.curStage]}">${a.curStage + 1}. ${STAGES[a.curStage]}</span></td>`],
  ['expected', 'Expected go-live', 112, a => `<td>${fmt(a.expected)}</td>`],
  ['daysDelayed', 'Days late', 96, (a, max) => `<td><div class="vb"><span>${a.daysDelayed}</span><i class="late" style="width:${Math.max(2, a.daysDelayed / max * 64)}px"></i></div></td>`],
  ['arr', 'ARR', 88, a => `<td><div class="vb"><span>${money(a.arr)}</span><i style="width:${Math.max(2, a.arr / maxArr() * 60)}px"></i></div></td>`],
  ['progress', 'Progress', 172, a => `<td><div class="ub"><span>${pct(a.progress)}</span>${STAGES.map((n, s) => `<i class="${s < a.curStage ? 'done' : s === a.curStage ? 'cur' : ''}" data-tip="${n}: ${s < a.curStage ? 'done' : s === a.curStage ? 'in progress, late' : 'not started'}"></i>`).join('')}</div></td>`, `${KEY('#A9B6C2')}done ${KEY('#C4553F')}late`],
  ['blocker', 'Primary blocker', 0, a => `<td class="wrap" title="${esc(a.blocker)}">${esc(a.blocker)}</td>`],
  ['lastAct', 'Last activity', 96, a => { const q = ASOF - a.lastAct; return `<td><div class="two"><b class="${q > 14 ? 'red' : ''}" style="font-weight:400">${fmtS(a.lastAct)}</b><small>${q} days ago</small></div></td>`; }],
  ['risk', 'Risk', 100, a => `<td><span class="risk ${a.risk}">${KEY(a.risk === 'High' ? '#C4553F' : a.risk === 'Medium' ? '#B07A45' : '#87919B')}${a.risk}</span></td>`]
];

/* tooltip + hover highlight: marks sharing a data-k token stay, the rest of that chart dims */
const tip = () => document.getElementById('tip');
function showTip(e, text){ const t = tip(); t.textContent = text; t.hidden = false;
  const r = t.getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight;
  let x = e.clientX + 13, y = e.clientY + 13; if (x + r.width > W - 8) x = e.clientX - r.width - 13; if (y + r.height > H - 8) y = e.clientY - r.height - 13;
  t.style.left = Math.max(8, x) + 'px'; t.style.top = Math.max(8, y) + 'px'; }
function hideTip(){ const t = tip(); if (t) t.hidden = true; }
function highlight(node){
  const svg = node && node.closest('svg');
  document.querySelectorAll('#app-host .dim').forEach(n => { if (!svg || !svg.contains(n)) n.classList.remove('dim'); });
  if (!node || !svg) return;
  const keys = new Set(node.dataset.k.split(' '));
  svg.querySelectorAll('[data-k]').forEach(n => n.classList.toggle('dim', !n.dataset.k.split(' ').some(x => keys.has(x))));
}


function filtered(st){
  const f = st.filt;
  let rows = DATA.accts.filter(a => a.delayed);
  const rng = {All:[0,1e9], '1–14 days':[1,14], '15–30 days':[15,30], '31–60 days':[31,60], 'Over 60 days':[61,1e9]}[f.range];
  rows = rows.filter(a => a.daysDelayed >= rng[0] && a.daysDelayed <= rng[1]);
  if (f.stage !== 'All') rows = rows.filter(a => STAGES[a.curStage] === f.stage);
  if (f.seg !== 'All') rows = rows.filter(a => a.seg === f.seg);
  if (f.owner !== 'All') rows = rows.filter(a => a.owner === f.owner);
  if (f.region !== 'All') rows = rows.filter(a => a.region === f.region);
  const q = (st.q || '').trim().toLowerCase();
  if (q) rows = rows.filter(a => [a.name, a.id, a.owner, a.blocker, a.seg, a.region].some(v => String(v).toLowerCase().includes(q)));
  const k = st.sort.k, dir = st.sort.dir;
  const val = a => k === 'stage' ? a.curStage : k === 'risk' ? {High:3, Medium:2, Low:1}[a.risk] : a[k];
  rows.sort((a, b) => { const x = val(a), y = val(b); return (x > y ? 1 : x < y ? -1 : 0) * dir || b.daysDelayed - a.daysDelayed; });
  return rows;
}

function delayedView(st){
  let h = header(st);
  const rows = filtered(st), f = st.filt;
  const max = Math.max(1, ...DATA.accts.filter(a => a.delayed).map(a => a.daysDelayed));
  const cols = TCOLS.filter(c => !st.hide.includes(c[0]));
  const per = st.per, pages = Math.max(1, Math.ceil(rows.length / per));
  st.page = Math.min(Math.max(0, st.page), pages - 1);
  const off = st.page * per, view = rows.slice(off, off + per);
  const pgBtns = Array.from({length: pages}, (_, i) => i).filter(i => pages <= 7 || i === 0 || i === pages - 1 || Math.abs(i - st.page) <= 1)
    .reduce((acc, i, j, arr) => { if (j && i - arr[j - 1] > 1) acc.push('<span class="gap">…</span>'); acc.push(`<button data-pg="${i}" aria-current="${i === st.page ? 'page' : 'false'}" aria-label="Page ${i + 1}">${i + 1}</button>`); return acc; }, []).join('');
  const pager = `<div class="pager">
      <label>Rows per page <select data-per aria-label="Rows per page">${[10, 25, 50].map(n => `<option${n === per ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <span class="rng">${rows.length ? `${off + 1}–${Math.min(off + per, rows.length)} of ${rows.length}` : '0 of 0'}</span>
      <span class="pgs"><button data-pg="prev" aria-label="Previous page" ${st.page === 0 ? 'disabled' : ''}>‹</button>${pgBtns}<button data-pg="next" aria-label="Next page" ${st.page >= pages - 1 ? 'disabled' : ''}>›</button></span>
    </div>`;
  const sel = (id, lab, opts, v) => `<label for="${id}">${lab}<select id="${id}" data-f="${id.split('-')[1]}">${opts.map(o => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
  const active = Object.values(f).filter(v => v !== 'All').length + (st.q ? 1 : 0);
  h += `<div class="crd" style="left:34px;top:172px;width:1192px;height:774px">
    <div class="filters">
      ${sel('f-range','Delay range',['All','1–14 days','15–30 days','31–60 days','Over 60 days'],f.range)}
      ${sel('f-stage','Stage',['All',...STAGES],f.stage)}
      
      ${sel('f-owner','Owner',['All',...OWNERS],f.owner)}
      
      <button class="reset" data-reset ${active ? '' : 'disabled'}>Reset${active ? ` (${active})` : ''}</button>
      <div class="cnt"><b>${rows.length}</b>delayed · ${money(rows.reduce((s, a) => s + a.arr, 0))} ARR at risk</div>
    </div>
    <div class="tools">
      <label class="search"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="6.5" cy="6.5" r="4.5"/><path d="M10 10l4.5 4.5"/></svg><input type="search" data-q placeholder="Search account, owner or blocker" value="${esc(st.q || '')}" aria-label="Search delayed accounts"></label>
      <div class="colwrap"><button class="tbtn" data-colmenu aria-expanded="${!!st.colMenu}"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11"/><path d="M6 2.5v11M10.5 2.5v11"/></svg>Columns <em>${cols.length} of ${TCOLS.length}</em></button>
        ${st.colMenu ? `<div class="colmenu" role="group" aria-label="Show or hide columns">
          <div class="cmh"><span>Show columns</span><button class="lnk" data-colall>Show all</button></div>
          ${TCOLS.map(c => `<label class="${c[0] === 'name' ? 'lock' : ''}"><input type="checkbox" data-col="${c[0]}" ${st.hide.includes(c[0]) ? '' : 'checked'} ${c[0] === 'name' ? 'disabled' : ''}><span class="cb"></span>${c[1]}</label>`).join('')}
        </div>` : ''}</div>
      <span class="hint">Click a column header to sort · click a row to investigate the account</span>
    </div>
    <div class="tbl"><table style="min-width:${cols.reduce((w, c) => w + (c[2] || 140), 0)}px"><colgroup>${cols.map(c => `<col${c[2] ? ` style="width:${c[2]}px"` : ''}>`).join('')}</colgroup>
      <thead><tr>${cols.map(c => `<th ${c[0] === 'idx' ? '' : `data-sort="${c[0]}"`} ${st.sort.k === c[0] ? `aria-sort="${st.sort.dir < 0 ? 'descending' : 'ascending'}"` : ''}>${c[1]}${c[4] ? ` <span class="thl">| ${c[4]}</span>` : ""}</th>`).join('')}</tr></thead>
      <tbody>${view.map((a, ri) => `<tr data-acc="${a.id}" tabindex="0" title="Open investigation for ${esc(a.name)}">${cols.map(c => c[3](a, max, off + ri)).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length}" style="padding:34px;text-align:center;color:var(--mute)">No delayed accounts match these filters. Reset to see all ${DATA.k.delayed}.</td></tr>`}</tbody></table></div>
    ${pager}
  </div>`;
  return h;
}

function gantt(a){
  const W = 537, H = 236, L = 112, Rr = 34, T = 30, rowH = 30;
  const lastEnd = Math.max(ASOF, a.expected, ...(a.stages.map(s => s.end || 0)));
  const x0 = a.start - 3, x1 = lastEnd + 6;
  const x = d => L + (W - L - Rr) * (d - x0) / (x1 - x0);
  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block">`;
  // month ticks
  for (let m = 0; m < 12; m++) { const d = Date.UTC(2026, m, 1) / DAY; if (d > x0 && d < x1) s += `<line x1="${x(d)}" x2="${x(d)}" y1="${T - 6}" y2="${T + rowH * 6}" stroke="#EEF0F2"/><text x="${x(d) + 3}" y="${T - 10}" font-size="11.5" fill="#87919B">${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][m]}</text>`; }
  STAGES.forEach((nm, i) => {
    const y = T + i * rowH;
    const cur = a.curStage === i && a.status !== 'Completed';
    s += `<text x="0" y="${y + rowH / 2 + 4}" font-size="11.5" fill="${cur ? '#1F2B36' : '#4A5763'}" font-weight="${cur ? 600 : 400}">${nm}</text>`;
    s += `<rect x="${x(a.pStart[i])}" y="${y + 7}" width="${Math.max(2, x(a.pStart[i] + a.planned[i]) - x(a.pStart[i]))}" height="20" fill="#EDF1F4"/>`;
    const st = a.stages[i];
    if (st) { const e = st.end || (a.cancelDate || a.pauseDate || ASOF); s += `<rect x="${x(st.start)}" y="${y + 13}" width="${Math.max(2, x(e) - x(st.start))}" height="8" fill="${st.done ? '#3E5C76' : '#C4553F'}"/>`; if (!st.done) s += `<circle cx="${x(e)}" cy="${y + 17}" r="4" fill="#C4553F"/>`; }
  });
  const yb = T + rowH * 6;
  s += `<line x1="${x(a.expected)}" x2="${x(a.expected)}" y1="${T - 4}" y2="${yb}" stroke="#56728F" stroke-dasharray="4 3"/><text x="${x(a.expected) - 4}" y="${yb + 15}" text-anchor="end" font-size="11.5" fill="#56728F">expected go-live ${fmtS(a.expected)}</text>`;
  if (a.status !== 'Completed') s += `<line x1="${x(ASOF)}" x2="${x(ASOF)}" y1="${T - 4}" y2="${yb}" stroke="#333" stroke-width="1"/><text x="${x(ASOF) + 4}" y="${yb + 15}" font-size="11.5" fill="#1F2B36">as of</text>`;
  return s + '</svg>';
}

function accountView(st){
  let h = header(st);
  const a = DATA.accts.find(x => x.id === st.acc) || BASE.accts.find(x => x.id === st.acc);
  const delayedList = DATA.accts.filter(x => x.delayed).sort((p, q) => q.daysDelayed - p.daysDelayed);
  const others = DATA.accts.filter(x => x.status === 'Active' && !x.delayed).sort((p, q) => p.name.localeCompare(q.name));
  const quiet = ASOF - a.lastAct;
  const stageLbl = a.status === 'Completed' ? 'Live' : STAGES[a.curStage];
  h += `<div class="crd prof" style="left:34px;top:172px;width:600px;height:330px;padding:21px">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:13px"><div><div style="font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--mute)">Account profile · ${a.id}</div><h6 style="margin-top:5px">${esc(a.name)}</h6>
      <div style="font-size:13px;color:#666;margin-top:5px">${a.seg} · ${regL(a.region)} · <b style="color:#333">${money(a.arr)} ARR</b></div></div>
      <div style="display:flex;gap:5px;flex-shrink:0"><span class="pill st">${a.status}</span>${a.risk ? `<span class="pill ${a.risk}">${a.risk} risk</span>` : ''}</div></div>
    <div class="fields">
      <div><span>Contract date</span><b>${fmt(a.contract)}</b></div>
      <div><span>Onboarding start</span><b>${fmt(a.start)}</b></div>
      <div><span>Expected go-live</span><b>${fmt(a.expected)}</b></div>
      <div><span>Current stage</span><b>${stageLbl}</b></div>
      <div><span>Account owner</span><b>${a.owner}</b></div>
      <div><span>Last activity</span><b class="${quiet > 14 && a.status === 'Active' ? 'red' : ''}">${fmtS(a.lastAct)} · ${quiet} d ago</b></div>
      <div><span>Days elapsed</span><b>${(a.goLive || ASOF) - a.start}</b></div>
      <div><span>Days overdue</span><b class="${a.daysDelayed ? 'red' : ''}">${a.daysDelayed || 0}</b></div>
      <div><span>Primary blocker</span><b class="${a.blocker !== 'None' ? 'red' : ''}" style="white-space:normal">${esc(a.blocker)}</b></div>
    </div>
    <div class="prog"><div style="display:flex;justify-content:space-between;font-size:13px"><span style="color:#666">Progress <em style="font-style:normal;color:#9A9A9A">(planned stage weights)</em></span><b>${pct(a.progress)}</b></div><div class="tr"><i style="width:${a.progress * 100}%"></i></div></div>
  </div>`;
  // timeline
  h += `<div class="crd" style="left:647px;top:172px;width:579px;height:330px">
    <div class="sec">Stage-by-stage timeline <em>| planned vs actual</em></div>
    <div class="acc-pick"><label class="vh" for="acc-sel" style="position:absolute;left:-9999px">Account</label><select id="acc-sel" data-acc-sel>
      <optgroup label="Delayed (${delayedList.length})">${delayedList.map(x => `<option value="${x.id}"${x.id === a.id ? ' selected' : ''}>${esc(x.name)} · ${x.daysDelayed} d</option>`).join('')}</optgroup>
      <optgroup label="Active, on track">${others.map(x => `<option value="${x.id}"${x.id === a.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</optgroup></select></div>
    <div style="position:absolute;left:21px;top:50px">${gantt(a)}</div>
    <div class="lgrow" style="position:absolute;left:21px;bottom:13px"><span>${KEY('#C2CEDA', '#87919B')}planned</span><span>${KEY('#3E5C76')}actual, complete</span><span>${KEY('#C4553F')}in progress</span></div>
  </div>`;
  // activities
  const byStage = STAGES.map((s, i) => ({s, i, items: a.acts.filter(x => x.stage === i)}));
  const done = a.acts.filter(x => x.done).length;
  h += `<div class="crd" style="left:34px;top:515px;width:600px;height:206px">
    <div class="sec">Stage pace vs plan <em>| actual ÷ planned days</em></div>
    <div style="position:absolute;left:21px;top:34px">${radarSVG(a, 168)}</div>
    <div class="lgcol" style="position:absolute;left:233px;top:55px;right:21px">
      <div>${KEY('#34506D')}<b>This account</b></div>
      <div>${KEY('#9A9A9A')}${a.seg} median, completed accounts</div>
      <div>${KEY('#56728F')}1× = on plan · outer ring 3×</div>
      <div class="note">A spike outward shows the stage that consumed the delay. A red point is the stage still in progress.</div>
    </div></div>`;
  h += `<div class="crd" style="left:34px;top:734px;width:600px;height:212px;padding:55px 21px 13px;overflow:auto">
    <div class="sec">Activities <em>| ${done} completed · ${a.acts.length - done} pending</em></div>
    <ul class="lst">${byStage.map(g => `<li class="gs">${g.s}</li>` + g.items.map(x => `<li class="${x.blocked ? 'blk' : ''}"><span>${x.done ? '<span style="color:#34506D">✓</span>' : x.blocked ? '<span>✕</span>' : '<span style="color:#BBB">○</span>'}</span><span>${esc(x.name)}${x.blocked ? ' <b style="font-size:11.5px">· blocked</b>' : ''}</span><span class="d">${x.done ? fmtS(x.date) : 'due ' + fmtS(x.date)}</span></li>`).join('')).join('')}</ul>
  </div>`;
  // blockers + remediation + history
  const rem = (REMEDY[a.blocker] || []).slice();
  if (a.status === 'Active' && quiet > 14) rem.unshift(`Re-engage the executive sponsor: no logged activity for ${quiet} days`);
  if (a.status === 'Active' && a.daysDelayed > 30) rem.push('Agree a re-baselined go-live date and record it as a plan change');
  const hist = [];
  hist.push({d:a.contract, t:'Contract signed'});
  hist.push({d:a.start, t:'Onboarding kickoff'});
  a.stages.forEach(s => { if (s.done) hist.push({d:s.end, t:STAGES[s.s] + ' completed'}); });
  if (a.pastBlocker) hist.push({d:a.pStart[a.blockStage] + 3, t:'Blocker raised and later resolved: ' + a.pastBlocker});
  if (a.blockerRaised) hist.push({d:a.blockerRaised, t:'Blocker raised: ' + a.blocker, red:true});
  if (a.pauseDate) hist.push({d:a.pauseDate, t:'Onboarding paused by customer'});
  if (a.cancelDate) hist.push({d:a.cancelDate, t:'Onboarding cancelled'});
  if (a.status === 'Active') hist.push({d:a.lastAct, t:'Last logged activity: status call with customer'});
  hist.sort((p, q) => q.d - p.d);
  h += `<div class="crd" style="left:647px;top:515px;width:579px;height:431px;padding:55px 21px 13px;overflow:auto">
    <div class="sec">Blockers and suggested actions</div>
    ${a.blocker !== 'None' ? `<div class="blkbox"><b>${esc(a.blocker)}</b><br><span style="color:#666">raised ${fmtS(a.blockerRaised)} · open ${ASOF - a.blockerRaised} day${ASOF - a.blockerRaised === 1 ? "" : "s"} · stage: ${STAGES[a.curStage]}</span></div>` : `<div class="blkbox" style="border-left-color:#34506D;background:#F2F5F8">No open blocker.</div>`}
    ${rem.length ? `<div style="font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--mute);margin:13px 0 5px">Suggested remediation <span style="text-transform:none;letter-spacing:0">(rule-based playbook)</span></div><ol class="rem">${rem.map(r => `<li>${esc(r)}</li>`).join('')}</ol>` : ''}
    <div style="font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--mute);margin:13px 0 5px">Activity history</div>
    <ul class="lst">${hist.map(e => `<li${e.red ? ' class="blk"' : ''}><span style="color:#A9B6C2">•</span><span>${esc(e.t)}</span><span class="d">${fmtS(e.d)}</span></li>`).join('')}</ul>
  </div>`;
  return h;
}

function renderApp(el, st, interactive){
  const V = {overview, revenue: revenueView, delayed: delayedView, stages: stagesView, account: accountView, team: teamView, about: aboutView}[st.view] || overview;
  el.innerHTML = `<div class="app${st.fopen ? ' fopen' : ''}">${rail(st)}<div class="page">${V(st)}</div></div>`;
  // native SVG <title> tooltips become styled tooltips
  el.querySelectorAll('svg title').forEach(t => { t.parentNode.setAttribute('data-tip', t.textContent); t.remove(); });
  if (!interactive) { el.querySelectorAll('button,select,input,[tabindex]').forEach(n => { n.tabIndex = -1; n.setAttribute('aria-hidden', 'true'); }); el.querySelector('.app').style.pointerEvents = 'none'; }
}

function bindApp(el, st){
  const rerender = () => { hideTip(); renderApp(el, st, true); fit(); };
  el.addEventListener('click', e => {
    const t = e.target.closest('[data-filter],[data-clearf],[data-nav],[data-vb],[data-defs],[data-go],[data-sort],[data-acc],[data-reset],[data-colmenu],[data-colall],[data-pg],[data-ftog],[data-setf],[data-goq]');
    if (!t) { if (st.colMenu && !e.target.closest('.colmenu')) { st.colMenu = false; rerender(); } return; }
    if (!t.dataset.pg && !t.hasAttribute('data-ftog') && !t.hasAttribute('data-colmenu') && !t.hasAttribute('data-colall') && !t.dataset.nav) st.page = 0;
    if (t.dataset.setf != null) { const i = t.dataset.setf.indexOf(':'), k = t.dataset.setf.slice(0, i), v = t.dataset.setf.slice(i + 1); if (v === '') delete st.gf[k]; else st.gf[k] = v; applyFilter(); if (!DATA.accts.some(a => a.id === st.acc)) { const d = DATA.accts.filter(a => a.delayed); st.acc = (d[0] || DATA.accts[0] || BASE.accts[0]).id; } }
    else if (t.dataset.goq) { st.filt = {range:'All', stage:'All', seg:'All', owner:'All', region:'All'}; st.q = t.dataset.goq; st.view = 'delayed'; }
    else if (t.dataset.filter) { const i = t.dataset.filter.indexOf(':'), k = t.dataset.filter.slice(0, i), v = t.dataset.filter.slice(i + 1); if (isOn(k, v)) delete st.gf[k]; else st.gf[k] = v; applyFilter(); if (!DATA.accts.some(a => a.id === st.acc)) { const d = DATA.accts.filter(a => a.delayed); st.acc = (d[0] || DATA.accts[0] || BASE.accts[0]).id; } }
    else if (t.hasAttribute('data-clearf')) { st.gf = {}; applyFilter(); }
    else if (t.dataset.nav) { st.view = t.dataset.nav; st.defs = false; st.colMenu = false; }
    else if (t.dataset.vb) st.viewBy = t.dataset.vb;
    else if (t.hasAttribute('data-defs')) st.defs = !st.defs;
    else if (t.dataset.go) { const [k, v] = t.dataset.go.split(':'); st.filt = {range:'All', stage:'All', seg:'All', owner:'All', region:'All'}; st.q = ''; st.filt[k] = v; st.view = 'delayed'; }
    else if (t.dataset.sort) { const k = t.dataset.sort; st.sort = st.sort.k === k ? {k, dir: -st.sort.dir} : {k, dir: k === 'daysDelayed' || k === 'risk' || k === 'arr' ? -1 : 1}; }
    else if (t.dataset.acc) { st.acc = t.dataset.acc; st.view = 'account'; st.colMenu = false; }
    else if (t.hasAttribute('data-reset')) { st.filt = {range:'All', stage:'All', seg:'All', owner:'All', region:'All'}; st.q = ''; }
    else if (t.hasAttribute('data-ftog')) st.fopen = !st.fopen;
    else if (t.dataset.pg) { if (t.disabled) return; st.page = t.dataset.pg === 'prev' ? st.page - 1 : t.dataset.pg === 'next' ? st.page + 1 : +t.dataset.pg; }
    else if (t.hasAttribute('data-colmenu')) st.colMenu = !st.colMenu;
    else if (t.hasAttribute('data-colall')) st.hide = [];
    rerender();
  });
  el.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-acc],[data-go],[data-nav],[data-filter]')) { e.preventDefault(); e.target.click(); }
    if (e.key === 'Escape' && (st.colMenu || st.defs)) { st.colMenu = false; st.defs = false; rerender(); }
  });
  el.addEventListener('change', e => {
    if (e.target.dataset.f) { st.filt[e.target.dataset.f] = e.target.value; st.page = 0; rerender(); }
    if (e.target.dataset.gf) { const k = e.target.dataset.gf; if (e.target.value === '') delete st.gf[k]; else st.gf[k] = e.target.value; applyFilter(); st.page = 0; if (!DATA.accts.some(a => a.id === st.acc)) { const d = DATA.accts.filter(a => a.delayed); st.acc = (d[0] || DATA.accts[0] || BASE.accts[0]).id; } rerender(); }
    if (e.target.hasAttribute('data-per')) { st.per = +e.target.value; st.page = 0; rerender(); }
    if (e.target.hasAttribute('data-acc-sel')) { st.acc = e.target.value; rerender(); }
    if (e.target.dataset.col) { const c = e.target.dataset.col; st.hide = e.target.checked ? st.hide.filter(x => x !== c) : [...st.hide, c]; rerender(); }
  });
  el.addEventListener('input', e => {
    if (!e.target.hasAttribute('data-q')) return;
    const pos = e.target.selectionStart; st.q = e.target.value; st.page = 0; rerender();
    const q = el.querySelector('[data-q]'); if (q) { q.focus(); q.setSelectionRange(pos, pos); }
  });
  el.addEventListener('mouseover', e => {
    const k = e.target.closest('[data-k]'); highlight(k);
    const t = e.target.closest('[data-tip]'); if (t) showTip(e, t.dataset.tip); else hideTip();
  });
  el.addEventListener('mousemove', e => { const t = e.target.closest('[data-tip]'); if (t) showTip(e, t.dataset.tip); });
  el.addEventListener('mouseleave', () => { hideTip(); highlight(null); });
}
// the KPI "Delayed accounts" card is clickable in overview: delegate on card
document.addEventListener('click', e => { const c = e.target.closest('#app-host .crd'); if (c && appState.view === 'overview' && c.style.top === '698px' && c.style.left === '34px') { appState.view = 'delayed'; appState.filt = {range:'All', stage:'All', seg:'All', owner:'All', region:'All'}; renderApp(document.getElementById('app-host'), appState, true); } });

/* =========================================================
   BOOT: load data, render, fit the 1260 × 980 canvas to the zone
   ========================================================= */
const CANVAS = {w: 1324, h: 1067}, FPANEL = 81;   // the open filters section (top 157, 68 tall) pushes cards from 172 to 238
function fit(){
  // Fill the zone's width (text stays readable); scroll vertically when the zone is shorter than the canvas.
  const box = document.getElementById('stage'), host = document.getElementById('app-host');
  const w = box.clientWidth, s = Math.max(0.85, w / CANVAS.w), ch = CANVAS.h + (appState.fopen ? FPANEL : 0);
  host.style.transform = `translate(${Math.max(0, (w - CANVAS.w * s) / 2)}px, 0) scale(${s})`;
  document.getElementById('spacer').style.height = Math.ceil(ch * s) + 'px';
  box.style.overflowX = CANVAS.w * s > w + 1 ? 'auto' : 'hidden';
}
function showError(msg){
  const el = document.getElementById('msg');
  el.hidden = false; el.className = 'msg err';
  el.innerHTML = `<b>The dashboard could not load its data</b><pre>${esc(msg)}</pre>`;
}
async function refresh(){
  try {
    const tables = window.__inTableau ? await loadTableau() : await loadPreview();
    BASE = buildModel(pickTables(tables)); applyFilter();
    SOURCE = window.__inTableau ? 'Live from Tableau' : 'Preview (CSV)';
    if (!appState.acc || !DATA.accts.some(a => a.id === appState.acc)) {
      const d = DATA.accts.filter(a => a.delayed).sort((a, b) => b.daysDelayed - a.daysDelayed);
      appState.acc = (d[2] || d[0] || DATA.accts[0]).id;
    }
    document.getElementById('msg').hidden = true;
    renderApp(document.getElementById('app-host'), appState, true);
    fit();
  } catch (e) { showError(e && e.message || String(e)); }
}
window.addEventListener('resize', fit);
window.addEventListener('DOMContentLoaded', () => {
  bindApp(document.getElementById('app-host'), appState);
  window.__inTableau = window.parent !== window && !!(window.tableau && tableau.extensions);
  if (!window.__inTableau) { refresh(); return; }
  tableau.extensions.initializeAsync().then(() => {
    let t = null; const again = () => { clearTimeout(t); t = setTimeout(refresh, 300); };
    tableau.extensions.dashboardContent.dashboard.worksheets.forEach(ws => ws.addEventListener(tableau.TableauEventType.SummaryDataChanged, again));
    refresh();
  }, e => showError('The Tableau Extensions API failed to initialise: ' + (e && e.message || e)));
});
