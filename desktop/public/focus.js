// Agent Agile Focus. Phone client for the hub described in docs/API.md.
// Every dynamic value reaches the page through text nodes or setAttribute. There is no innerHTML here.
import { subscribe, command, detail } from './api.js';

/* ---------- DOM ---------- */
const $ = q => document.querySelector(q);
const SVG = 'http://www.w3.org/2000/svg';
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k === 'a') el.dataset.a = v;
    else if (k === 'v') el.dataset.v = typeof v === 'string' ? v : JSON.stringify(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...kids.flat(Infinity).filter(x => x != null && x !== false && x !== '').map(x => x instanceof Node ? x : String(x)));
  return el;
}
const ICON = { back: 'M13.5 4.5L7 11l6.5 6.5', x: 'M5.5 5.5l11 11M16.5 5.5l-11 11', go: 'M8.5 5l6 6-6 6', clock: 'M11 3.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15zM11 7v4.3l2.8 1.8', msg: 'M4 5h14v10H10l-4 3.5V15H4z' };
function icon(name, size = 22) {
  const s = document.createElementNS(SVG, 'svg'), p = document.createElementNS(SVG, 'path');
  for (const [k, v] of Object.entries({ width: size, height: size, viewBox: '0 0 22 22', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.9, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) s.setAttribute(k, v);
  p.setAttribute('d', ICON[name]); s.append(p); return s;
}
const btn = (cls, a, v, ...kids) => h('button', { type: 'button', class: cls, a, v }, ...kids);
const off = (b, disabled) => { b.disabled = !!disabled; return b; };
const h1 = text => h('h1', { tabindex: '-1', class: String(text).length > 44 ? 'long' : null }, text);
const h2 = (text, cls) => h('h2', { tabindex: '-1', class: cls }, text);
const p = (...kids) => h('p', null, ...kids);
const kv = rows => h('dl', { class: 'kv' }, rows.filter(Boolean).map(([k, ...v]) => h('div', null, h('dt', null, k), h('dd', null, ...v))));
const row = (a, v, title, small, mark) => btn(null, a, v, mark && h('span', { class: 'yours', role: 'img', 'aria-label': 'Needs you' }), h('span', null, title, small && h('small', null, small)), icon('go', 18));
const rows = (...items) => { const list = items.flat().filter(Boolean); return list.length ? h('div', { class: 'rows' }, list) : null; };
const cap = text => h('h3', { class: 'cap' }, text);
function safeUrl(u) {
  if (!u) return null;
  try { const x = new URL(u, location.href); return ['https:', 'http:', 't3-thread:'].includes(x.protocol) ? x.href : null; } catch { return null; }
}
const link = (url, cls, text) => { const href = safeUrl(url); return href && h('a', { class: cls, href, target: href.startsWith('http') ? '_blank' : null, rel: 'noopener noreferrer' }, text); };

/* ---------- Words ---------- */
const NUM = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const Num = n => NUM[n] || String(n);
const many = (n, one, more = one + 's') => `${n} ${n === 1 ? one : more}`;
const short = d => { const s = String(d || '').replace(/^sha\d+[:-]/i, ''); return s ? s.slice(0, 8) : 'none'; };
const F = o => new Intl.DateTimeFormat(undefined, o);
const F_TIME = F({ hour: 'numeric', minute: '2-digit' }), F_DAY = F({ weekday: 'short' }), F_DATE = F({ day: 'numeric', month: 'short' }), F_YEAR = F({ day: 'numeric', month: 'short', year: 'numeric' });
function when(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'time unknown';
  const d = new Date(ms), n = new Date(now());
  if (Number.isNaN(+d)) return 'time unknown';
  const t = F_TIME.format(d), midnight = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((midnight(d) - midnight(n)) / 864e5);
  if (!days) return t;
  if (Math.abs(days) < 7) return `${F_DAY.format(d)} ${t}`;
  return `${(d.getFullYear() === n.getFullYear() ? F_DATE : F_YEAR).format(d)}, ${t}`;
}
const PHASE = { draft: 'Draft, not started', accepted: 'Accepted, not started', running: 'Under way', paused: 'Paused', stopping: 'Stopping', cancelled: 'Cancelled', failed: 'Stopped on a failure', review: 'Ready for your decision', approved: 'Approved, no receipt yet', done: 'Done', rejected: 'Rejected', changes: 'Changes requested' };
const phase = m => m.phase === 'approved' && m.receipt ? 'Approved, receipt recorded' : PHASE[m.phase] || m.phase;
const VERDICT = { approved: 'Approved', rejected: 'Rejected', changes: 'Changes requested' };
const LEVEL = { 4: 'needs you', 3: 'being checked', 2: 'working', 1: 'waiting', 0: 'settled' };
const Y = { 4: '-39px', 3: '12.5%', 2: '37.5%', 1: '62.5%', 0: '87.5%' };

/* ---------- State ---------- */
const S = {
  snap: null, error: null, gotAt: 0, offset: 0,
  view: 'home', missionId: null, picked: false,
  pin: null, held: null, delta: null,
  sheet: null, sending: null, fail: null,
  drafts: new Map(), noteTargets: new Map(), convo: new Map(), expanded: new Set(), needKeys: null, toast: ''
};
const STALE_MS = 90_000, SEND_MS = 30_000;
const now = () => Date.now() + S.offset;
const asOf = () => S.snap?.now ?? null;
const stale = () => !!S.snap && (!!S.error || Date.now() - S.gotAt > STALE_MS);
const mission = id => S.snap?.missions.find(m => m.id === id) || null;
const jobOf = (m, id) => m?.jobs.find(j => j.id === id) || null;
const hostOf = id => S.snap?.hosts.find(x => x.id === id) || null;
const hostName = id => hostOf(id)?.name || id || 'not set';
const ENDED = new Set(['cancelled', 'done', 'rejected', 'stopping']);
const askOpen = m => !!m?.ask && m.ask.status === 'open' && !ENDED.has(m.phase);
const failed = (m, j) => j.status === 'failed' && !ENDED.has(m.phase);
/* The agent has stopped to ask something, or a turn has to be stopped by hand. Both are answered in its own thread. */
const asking = (m, j) => (j.status === 'waiting' && !ENDED.has(m.phase)) || (m.phase === 'stopping' && j.status === 'stopping' && !!j.blocker);
const jobHost = (m, j) => j.profile?.host || m.host;
function retryProblem(m, j) {
  if (!failed(m, j) || !['running', 'failed'].includes(m.phase) || j.attempts.at(-1)?.status !== 'failed') return 'This attempt cannot be retried now.';
  if (m.retries >= m.budget.retries) return 'The retry limit is used up.';
  if (!(m.deadline > now())) return 'The time limit has passed.';
  if (stale() || hostOf(jobHost(m, j))?.status !== 'online') return 'Reconnect before retrying.';
  return '';
}
const lost = (m, j) => {
  if (j.status === 'stale') return true;
  if (j.lane === 'done' || ENDED.has(m.phase) || m.phase === 'draft' || m.phase === 'accepted') return false;
  const x = hostOf(jobHost(m, j)); return !!x && (x.status === 'stale' || x.status === 'offline');
};
function level(m, j) {
  if (failed(m, j) || asking(m, j)) return 4;
  if (j.lane === 'done' || j.status === 'cancelled' || (ENDED.has(m.phase) && m.phase !== 'stopping')) return 0;
  if (j.lane === 'verification') return 3;
  return j.lane === 'running' && j.status !== 'paused' && m.phase !== 'paused' ? 2 : 1;
}
function glyphs(m) {
  const g = m.jobs.map(j => [...(j.role || j.title || '?').trim()][0]?.toUpperCase() || '?');
  return new Set(g).size === g.length ? g : m.jobs.map((_, i) => String(i + 1));
}
const glyph = (m, j) => glyphs(m)[m.jobs.indexOf(j)] || '?';
const place = (m, j) => JSON.stringify([m.id, j.id]);

/* What needs attention, what is set aside, and what we cannot vouch for. Everything on Home derives from this. */
function outlook() {
  const o = { needs: [], later: [], desk: [], quiet: new Map(), live: 0, liveMissions: 0, homeDown: false, homeAsks: [] };
  const sn = S.snap; if (!sn) return o;
  for (const m of sn.missions) {
    if (askOpen(m)) (m.ask.remindAt && m.ask.remindAt > now() ? o.later : o.needs).push({ k: 'ask', m, key: JSON.stringify([m.id, m.ask.id, m.ask.revision, m.ask.digest]), due: !!m.ask.remindAt });
    const bad = m.jobs.filter(j => failed(m, j));
    for (const j of bad) o.needs.push({ k: 'job', m, j, key: JSON.stringify([m.id, j.id, j.attempt]) });
    for (const j of m.jobs) if (asking(m, j)) o.needs.push({ k: 'job', asks: true, m, j, key: JSON.stringify([m.id, j.id, j.attempt, j.status]) });
    if (m.phase === 'failed' && !bad.length) o.needs.push({ k: 'mission', m, key: JSON.stringify([m.id, m.generation]) });
    const live = m.jobs.filter(j => { const l = level(m, j); return l === 2 || l === 3; }).length;
    if (live) { o.live += live; o.liveMissions++; }
    if (['draft', 'accepted', 'paused'].includes(m.phase) || (m.phase === 'changes' && !live)) o.desk.push(m);
    for (const j of m.jobs) if (lost(m, j)) { const id = jobHost(m, j), x = o.quiet.get(id) || { name: hostName(id), seen: hostOf(id)?.seen, n: 0 }; x.n++; o.quiet.set(id, x); }
  }
  const rank = n => n.k === 'ask' ? (n.due ? 0 : 1) : 2;
  o.needs.sort((a, b) => rank(a) - rank(b));
  o.later.sort((a, b) => a.m.ask.remindAt - b.m.ask.remindAt);
  if (sn.mode === 'home') {
    o.homeDown = !sn.home?.connected;
    const mine = new Set(sn.missions.map(m => m.ask?.id).filter(Boolean));
    if (!o.homeDown) o.homeAsks = (sn.home.asks || []).filter(a => !mine.has(a.id));
  }
  return o;
}
function current(o) {
  let m = mission(S.missionId);
  if (!m) { m = (o.needs[0] || o.later[0])?.m || S.snap?.missions.find(x => !ENDED.has(x.phase) && x.phase !== 'approved') || S.snap?.missions[0] || null; S.missionId = m?.id ?? null; S.picked = false; }
  return m;
}

/* ---------- Check-in: which recorded events this phone has already shown ----------
   Only "I'm caught up" moves it, and only over the updates that were listed. */
let seenKey = null, seenVal = null;
const eid = e => `${e.id}@${e.at}`;
function seen() {
  const key = `focus.checkin.v1.${S.snap?.mode}`;
  if (key === seenKey) return seenVal;
  seenKey = key; seenVal = null;
  try { const x = JSON.parse(localStorage.getItem(key)); if (x && typeof x.at === 'number' && typeof x.floor === 'number' && Array.isArray(x.ids)) seenVal = { at: x.at, floor: x.floor, ids: x.ids, jobs: x.jobs && typeof x.jobs === 'object' ? x.jobs : {} }; } catch { /* private mode or damaged value: treat as a first visit */ }
  return seenVal;
}
const updateCount = events => new Set(events.map(e => JSON.stringify([e.missionId,e.jobId]))).size;
function fresh() {
  const s = seen(), ev = S.snap?.events || [];
  if (!s) return ev;
  const ids = new Set(s.ids); return ev.filter(e => e.at >= s.floor && !ids.has(eid(e)));
}
function gap() { const s = seen(), ev = S.snap?.events || []; if (!s?.ids.length || !ev.length) return false; const ids = new Set(s.ids); return !ev.some(e => ids.has(eid(e))); }
function checkIn(brief) {
  const old = seen(), listed = new Set([...(old?.ids || []), ...brief.items.map(eid)]);
  const known = S.snap.events.filter(e => listed.has(eid(e)) || (old && e.at < old.floor)).slice(0, 1000);
  seenVal = { at: brief.at, floor: known.length ? Math.min(...known.map(e => e.at)) : old?.floor ?? 0, ids: known.map(eid), jobs: brief.jobs };
  try { localStorage.setItem(seenKey, JSON.stringify(seenVal)); } catch { toast('This browser will forget this check-in when you close it.'); }
}
const since = () => seen() ? `since ${when(seen().at)}` : 'recorded';

/* ---------- Exact request ---------- */
const pinOf = m => ({ mission: m.id, ask: m.ask.id, rev: String(m.ask.revision), digest: m.ask.digest, exact: true });
const samePin = (a, b) => !!a && !!b && a.mission === b.mission && a.ask === b.ask && a.rev === b.rev && a.digest === b.digest;
function pinState() {
  if (!S.snap) return 'loading';
  const m = mission(S.pin?.mission);
  if (!m) return 'missing';
  if (!S.pin.exact) return 'inexact';
  return m.ask && samePin(pinOf(m), S.pin) ? 'current' : 'replaced';
}
const verdictOn = pin => S.snap?.decisions.find(d => d.missionId === pin.mission && d.id === pin.ask && String(d.revision) === pin.rev && d.digest === pin.digest) || null;
const pinUrl = x => `${location.pathname}?${new URLSearchParams({ mission: x.mission, ask: x.ask, rev: x.rev, digest: x.digest })}`;
function readLocation() {
  const q = new URLSearchParams(location.search), get = k => q.get(k) || '';
  if (q.has('ask') || q.has('rev') || q.has('digest')) {
    const pin = { mission: get('mission'), ask: get('ask'), rev: get('rev'), digest: get('digest') };
    pin.exact = !!(pin.mission && pin.ask && pin.digest && /^\d+$/.test(pin.rev));
    if (!samePin(pin, S.pin)) { S.held = null; S.delta = null; }
    S.pin = pin; S.view = 'ask'; S.missionId = pin.mission || S.missionId;
  } else {
    S.pin = S.held = S.delta = null;
    S.view = history.state?.view === 'caught' ? 'caught' : 'home';
    if (q.get('mission')) { S.missionId = q.get('mission'); S.picked = true; } else if (!S.picked) S.missionId = null;
  }
}
function showAsk(m, replace) {
  if (!m?.ask) return;
  const next = pinOf(m);
  if (!samePin(next, S.pin)) { S.held = null; S.delta = replace && S.pin?.exact && S.pin.mission === m.id ? S.pin : null; }
  history[replace ? 'replaceState' : 'pushState'](replace ? history.state : { in: 1 }, '', pinUrl(next));
  S.pin = next; S.view = 'ask'; S.missionId = m.id; S.sheet = null; S.fail = null;
  settle(); render(true);
}
function goHome() {
  S.sheet = null;
  if (history.state?.in) return history.back();
  history.replaceState(null, '', location.pathname); readLocation(); render(true);
}

/* ---------- Hub ---------- */
let stop = null;
function connect() {
  const old = stop; stop = null; old?.();
  stop = subscribe(receive);
}
function receive(snapshot, error) {
  /* api.js replays its cached snapshot on subscribe, so only a new object counts as fresh. */
  if (snapshot && snapshot !== S.snap) {
    if (!error) { S.offset = snapshot.now - Date.now(); S.gotAt = Date.now(); }
    S.snap = snapshot;
  }
  if (snapshot || error) S.error = error ? String(error.message || error) : null;
  const o = outlook(), keys = new Set(o.needs.map(n => n.key));
  if (S.needKeys && [...keys].some(k => !S.needKeys.has(k))) say('Something new needs you.');
  if (S.snap) S.needKeys = keys;
  document.title = S.snap?.home?.live && o.homeAsks.length ? '('+o.homeAsks.length+') Focus' : keys.size ? `(${keys.size}) Focus` : 'Agent Agile Focus';
  settle(); render();
  if (S.sheet?.k === 'talk') loadConvo(S.sheet.m, S.sheet.j, 5000);
}
/* A request can be replaced or decided elsewhere at any moment. Never swap it under the reader. */
const DECIDING = new Set(['approve', 'reject', 'change', 'later']);
function settle() {
  if (S.view !== 'ask' || S.sending) return;
  const st = pinState(), m = mission(S.pin.mission);
  if (st === 'current') S.held = { m, a: m.ask };
  if (!DECIDING.has(S.sheet?.k)) return;
  if (st !== 'current') { S.sheet = { k: 'stopped' }; S.fail = null; say('This request changed. The copy you had open can no longer be decided.'); }
  else if (!askOpen(m)) { S.sheet = null; S.fail = null; toast('This request is no longer open.'); }
}
async function send(tag, type, fields) {
  if (S.sending) return false;
  S.sending = tag; S.fail = null; render(); say('Sending');
  let timer;
  try {
    const snap = await Promise.race([command(type, fields), new Promise((_, no) => { timer = setTimeout(() => no(new Error('No answer after 30 seconds. It may still have gone through.')), SEND_MS); })]);
    S.sending = null; if (snap?.missions && !(S.snap && snap.now < S.snap.now)) receive(snap, null);
    return true;
  } catch (e) {
    S.sending = null; S.fail = { tag, text: String(e?.message || 'The hub did not say why.') };
    say(`Not confirmed. ${S.fail.text}`); connect(); settle(); render(); return false;
  } finally { clearTimeout(timer); }
}
async function decide(verdict, note) {
  settle();
  const m = mission(S.pin?.mission);
  if (pinState() !== 'current' || !askOpen(m)) return render();
  const a = m.ask, pin = S.pin;
  if (!await send('decide', 'decide', { missionId: m.id, askId: a.id, revision: a.revision, digest: a.digest, verdict, note })) return;
  S.drafts.delete(`change:${m.id}`); S.drafts.delete(`reject:${m.id}`);
  S.sheet = null; settle(); render(true);
  const rec = mission(pin.mission)?.ask, done = verdictOn(pin) || (rec && samePin(pinOf(mission(pin.mission)), pin) && rec.status !== 'open');
  toast(done ? `${VERDICT[verdict]}. Recorded for revision ${pin.rev}.` : 'Sent. The hub has not shown it as recorded yet.');
}
async function remind(at) {
  settle();
  const m = mission(S.pin?.mission); if (pinState() !== 'current' || !askOpen(m)) return render();
  const a = m.ask;
  if (!await send('remind', 'remind', { missionId: m.id, askId: a.id, revision: a.revision, digest: a.digest, remindAt: at })) return;
  S.sheet = null; render(); toast(at ? `Still open. Focus will bring it back at ${when(at)}.` : 'Reminder cancelled. The request is still open.');
}
async function loadConvo(mid, jid, minAge = 0) {
  const key = JSON.stringify([mid, jid]), had = S.convo.get(key);
  if (had?.busy || (had && Date.now() - had.at < minAge)) return;
  S.convo.set(key, { ...had, busy: true, at: Date.now() });
  let next;
  try { const d = await detail(mid, jid); next = { messages: [...(d?.messages || [])].sort((a, b) => a.at - b.at), url: d?.url || null, error: null }; }
  catch (e) { next = { ...had, error: String(e?.message || 'The hub did not say why.') }; }
  S.convo.set(key, { ...next, busy: false, at: Date.now() });
  if (S.sheet?.k === 'talk') render();
}

/* ---------- Screens ---------- */
function headline(o) {
  const sn = S.snap, n = o.needs[0], names = [...o.quiet.values()];
  if (o.needs.length) {
    const c = o.needs.length, asks = o.needs.every(x => x.k === 'ask');
    const title = c > 1 ? `${Num(c)} ${asks ? 'decisions' : 'things'} need you.` : n.k === 'ask' ? (n.due ? 'Reminder: one decision is open.' : 'One decision needs you.') : n.k === 'job' ? (n.asks ? 'One job is waiting on you.' : 'One job stopped.') : 'One mission stopped.';
    if (n.k === 'ask' && n.m.ask.comparison) {
      const best = n.m.ask.comparison.scores.find(x => x.role === n.m.ask.comparison.winner);
      if (best) return [title, h('b', null, best.role + ' passed ' + best.passed + ' of ' + best.total + ' checks.'), ' Review the changelog rules before saving them to the pilot registry.'];
    }
    if (n.k === 'ask') return [title, h('b', null, n.m.ask.action), '. ', n.m.ask.summary];
    if (n.k === 'job') return [title, h('b', null, n.j.title), ` in ${n.m.title}. `, n.j.blocker || n.j.progress];
    return [title, h('b', null, n.m.title), ' stopped on a failure. Nothing restarts by itself.'];
  }
  if (o.later.length) return [o.later.length === 1 ? 'One decision, set aside.' : `${Num(o.later.length)} decisions, set aside.`, h('b', null, o.later[0].m.ask.action), ` is still open. Focus brings it back at ${when(o.later[0].m.ask.remindAt)}.`];
  if (stale()) return ['No known blockers.', `This is what the hub reported at ${when(asOf())}. Anything since then is missing.`];
  if (o.homeDown) return ['No known blockers.', 'Home isn\u2019t connected, so requests waiting there are not shown. ', sn.home?.error];
  if (sn.home?.missing?.length) return ['Some reports are missing.', 'Waiting for ' + sn.home.missing.join(', ') + '. Check again before acting.'];
  if (names.length) return ['No known blockers.', h('b', null, `${names.map(x => x.name).join(', ')} ${names.length === 1 ? 'has' : 'have'} gone quiet.`), ` ${many(names.reduce((a, x) => a + x.n, 0), 'job')} may have moved on since the last report.`];
  if (o.homeAsks.length) return [`${Num(o.homeAsks.length)} waiting in Home.`, h('b', null, o.homeAsks[0].title), o.homeAsks.length > 1 ? ` and ${o.homeAsks.length - 1} more. They are decided in Home.` : '. It is decided in Home.'];
  if (sn.home?.tasksOnly) return ['Tasks only.', many(sn.home.tasks.length,'task') + ' at the last relay. Check Home for open requests.'];
  if (sn.home?.capturedAt) return ['No requests in this snapshot.', 'Check Home for changes since it was opened.'];
  if (sn.home?.readOnly) return ['No open Home requests.', many(sn.home.tasks.length,'task') + ' in view. Server workflows are outside this check-in.'];
  if (!sn.missions.length) return ['No missions yet.', 'Plan and start one in the Workbench. It shows up here.'];
  if (o.desk.length) return ['No decision is waiting.', h('b', null, o.desk[0].title), ` is ${phase(o.desk[0]).toLowerCase()}`, o.desk.length > 1 ? `, and ${o.desk.length - 1} more wait at the desk.` : '. It continues from the Workbench.'];
  if (o.live) return ['Nothing needs you.', `${many(o.live, 'job')} under way in ${many(o.liveMissions, 'mission')}. Tap a marker for details.`];
  const m = sn.missions[0];
  return ['Nothing needs you.', h('b', null, m.title), `: ${phase(m).toLowerCase()}.`];
}
function network() {
  if (!stale()) return null;
  return h('div', { class: 'net' }, h('span', null, h('b', null, `Showing ${when(asOf())}. `), S.error || 'The hub hasn\u2019t answered since then.'), btn(null, 'reconnect', null, 'Try again'));
}
function waterline(m) {
  const cols = h('div', { class: 'cols' }), bands = ['Checking', 'Working', 'Waiting', 'Settled'].map(t => h('i', null, t));
  if (!m) return h('div', { class: 'pic' }, bands, cols);
  const g = glyphs(m), old = seen()?.jobs || {}, open = askOpen(m), max = open ? 6 : 7;
  let list = m.jobs.map((j, i) => ({ j, g: g[i], n: level(m, j) }));
  const extra = list.length > max ? list.length - max + 1 : 0;
  if (extra) list = [...list].sort((a, b) => b.n - a.n).slice(0, max - 1).sort((a, b) => m.jobs.indexOf(a.j) - m.jobs.indexOf(b.j));
  const items = list.map(x => ({ ...x }));
  if (open) {
    const selected = items.find(x => x.j.role === m.ask.comparison?.winner);
    if (selected) Object.assign(selected, { ask: m.ask, n: 4 });
    else items.splice(Math.floor(items.length / 2), 0, { ask: m.ask, g: '?', n: 4 });
  }
  if (extra) items.push({ more: extra, g: `+${extra}`, n: 0 });
  items.forEach((x, i) => {
    const X = `${(i + .5) / items.length * 100}%`, y1 = Y[x.n], you = x.n === 4, was = x.j ? old[place(m, x.j)] : undefined, moved = Number.isInteger(was) && was >= 0 && was <= 4 && was !== x.n, y0 = moved ? Y[was] : y1;
    if (moved) {
      const down = x.n < was;
      cols.append(h('div', { class: `tr${you ? ' y' : ''}`, style: { left: X, '--t': down || you ? (down ? y0 : y1) : `calc(${y1} + 27px)`, '--h': `calc(${down ? y1 : y0} - ${down ? y0 : y1}${down || you ? '' : ' - 27px'})`, '--o': down ? 'top' : 'bottom' } }));
      if (was < 4) cols.append(h('div', { class: 'was', style: { left: X, top: y0 } }));
    }
    const dim = x.j && (lost(m, x.j) || stale()), later = x.ask && m.ask.remindAt > now();
    const note = x.ask ? '' : x.more ? 'more' : lost(m, x.j) ? `at ${when(x.j.updatedAt)}` : x.j.attempt > 1 && x.n === 2 ? `try ${x.j.attempt}` : m.ask?.comparison?.scores.find(s=>s.role===x.j.role) ? x.j.progress.split(' ')[0] : x.j.status;
    const label = x.ask ? `Request, revision ${m.ask.revision}, ${later ? 'set aside, still open' : 'needs you'}` : x.more ? `${x.more} more jobs` : `${x.j.title}, ${LEVEL[x.n]}, ${x.j.status}${dim ? ', last known' : ''}`;
    cols.append(h('button', { type: 'button', class: ['mk', !x.n && 'lo', dim && 'st', you && 'you', later && 'later', items.length > 5 && 'many', x.more && 'sq'].filter(Boolean).join(' '), style: { left: X, '--y0': y0, '--y1': y1 }, a: x.ask ? 'ask' : 'sheet', v: x.ask ? m.id : x.more ? { k: 'mission', m: m.id } : { k: 'job', m: m.id, j: x.j.id }, 'aria-label': label }, h('b', null, x.g), !you && h('span', null, note)));
  });
  return h('div', { class: 'pic' }, bands, !items.length && h('div', { class: 'none' }, 'No jobs planned yet'), cols);
}
function liveHome(o) {
  const ok = o.connected && !stale(), active = o.tasks.filter(t => t.state === 'claimed');
  const parked = o.tasks.filter(t => t.state === 'parked').length;
  const requests = ok ? o.asks : [];
  return h('div', {class:'v', 'data-k':'live-home'},
    h('div', {class:'top'}, h('span',null,'Agent Agile Focus'), h('span',null,ok ? 'Live Home' : 'Home offline')),
    h('div', {class:'sub'}, o.checkedAt ? (ok ? 'Checked ' : 'Last known tasks · ') + when(o.checkedAt) : 'Waiting for Home'),
    h('div',{class:'say'}, h1(!ok ? 'Requests unavailable.' : requests.length ? many(requests.length,'open request') + '.' : 'No open Home requests.'),
      p(!ok ? 'Reconnecting. Check Home before acting.' : many(active.length,'task') + ' in progress · ' + parked + ' parked.')),
    h('div',{class:'body'},
      requests.length > 0 && cap('Review in Home'),
      rows(requests.map(a => link(o.url+'/#ask-'+a.id, '', 'Request '+a.id+' · '+a.title+' ↗'))),
      active.length > 0 && cap(ok ? 'In progress' : 'Last known work'),
      active.length > 0 && kv(active.map(t => [t.id, t.title, h('small',null,' · '+(t.owner || 'Unassigned'))]))),
    h('div',{class:'act'}, ok && link(o.url, 'b q', 'Open Home'), h('a',{class:'b w',href:'/'},'Open the Workbench')));
}

function home() {
  if (S.snap?.home?.live) return liveHome(S.snap.home);
  if (!S.snap) return h('div', { class: 'v', 'data-k': 'home' }, h('div', { class: 'top' }, h('span', null, 'Agent Agile Focus')),
    h('div', { class: 'say' }, h1(S.error ? 'Can\u2019t reach the hub.' : 'Checking in.'), p(S.error ? `${S.error} Nothing is known yet, so this isn\u2019t an all-clear.` : 'Getting the current state from the hub.')),
    h('div', { class: 'pic' }, h('i'), h('i'), h('i'), h('i')), h('div', { class: 'act' }, S.error && btn('b w', 'reconnect', null, 'Try again')));
  const o = outlook(), m = current(o), [title, ...text] = headline(o), n = updateCount(fresh()), s = seen(), first = o.needs[0], total = S.snap.missions.length;
  const over = m && (askOpen(m) || m.jobs.some(j => level(m, j) === 4));
  const updates = s ? `${n ? many(n, 'update') : 'No updates'} since ${when(s.at)}` : n ? `${many(n, 'recorded update')}` : 'Check in';
  const open = o.needs.length ? first : o.later[0];
  return h('div', { class: 'v', 'data-k': 'home' },
    h('div', { class: 'top' }, h('span', null, 'Agent Agile Focus'), h('span', null, s ? `Checked in ${when(s.at)}` : 'First visit')),
    h('div', { class: 'sub', title: [S.snap.home.source,S.snap.release].filter(Boolean).join(' · ') }, S.snap.mode === 'pilot' ? 'Sample · simulated' : S.snap.home.capturedAt ? (S.snap.home.tasksOnly ? 'Read-only relay · ' : 'Read-only snapshot · opened ') + when(S.snap.home.capturedAt) : 'Home'),
    network(),
    h('div', { class: `say${over ? ' up' : ''}` }, h1(title), h('p', { class: 'clamp' }, ...text),
      m && h('div', { class: 'mline' }, btn(null, 'sheet', { k: 'mission', m: m.id }, h('span', null, m.title, h('small', null, phase(m))), icon('go', 16)), total > 1 && btn(null, 'sheet', { k: 'missions' }, `All ${total}`))),
    waterline(m),
    h('div', { class: 'act' },
      open && btn(`b ${o.needs.length ? 'y' : 'q'}`, open.k === 'ask' ? 'ask' : 'sheet', open.k === 'ask' ? open.m.id : open.k === 'job' ? { k: 'job', m: open.m.id, j: open.j.id } : { k: 'mission', m: open.m.id }, open.k === 'ask' ? 'Read the request' : open.asks ? 'See what it needs' : 'See what stopped'),
      o.needs.length + o.later.length > 1 && btn('b q', 'sheet', { k: 'needs' }, `See all ${o.needs.length + o.later.length}`),
      o.homeAsks.length > 0 && S.snap.home.url && link(S.snap.home.url+'/#ask-'+o.homeAsks[0].id, 'b q', 'Review in Home'),
      !total && h('a', { class: 'b w', href: '/' }, 'Open the Workbench'),
      btn(`b ${o.needs.length || !total ? 'q' : 'w'}`, 'brief', null, updates)));
}
/* The closing claim is only as strong as what we actually know. */
function closing(o, unseen) {
  if (o.needs.length) return { title: `${Num(o.needs.length)} ${o.needs.length === 1 ? 'thing still needs' : 'things still need'} you.`, lines: ['You have seen the updates. This part is still open.'], need: true };
  const lines = [];
  if (stale()) lines.push(`The hub can\u2019t be reached, so this only covers what was known at ${when(asOf())}.`);
  if (unseen) lines.push(`${many(unseen, 'newer update')} arrived while you were reading.`);
  if (o.later.length) lines.push(`${o.later.length === 1 ? 'One decision is' : `${o.later.length} decisions are`} still open. Focus brings ${o.later.length === 1 ? 'it' : 'the first'} back at ${when(o.later[0].m.ask.remindAt)}. There\u2019s no phone alert, so open Focus then.`);
  if (o.quiet.size) lines.push(`${[...o.quiet.values()].map(x => x.name).join(', ')} went quiet, so work there is only known up to its last report.`);
  if (S.snap.home?.missing?.length) lines.push('Reports unavailable from ' + S.snap.home.missing.join(', ') + '.');
  if (S.snap.home?.tasksOnly) lines.push('Open requests are unavailable in this relay. Check Home.');
  else if (S.snap.home?.capturedAt) lines.push('Snapshot only. Check Home for later requests.');
  else if (S.snap.home?.readOnly) lines.push('This check-in covers only the Home board.');
  if (o.homeDown) lines.push('Home isn\u2019t connected, so requests waiting there are not counted.');
  if (o.homeAsks.length) lines.push(`${many(o.homeAsks.length, 'request')} still ${o.homeAsks.length === 1 ? 'waits' : 'wait'} in Home.`);
  if (o.desk.length) lines.push(`${many(o.desk.length, 'mission')} ${o.desk.length === 1 ? 'waits' : 'wait'} at the Workbench.`);
  if (lines.length) return { title: 'That\u2019s all for now.', lines };
  lines.push(o.live ? `No decision is waiting. ${many(o.live, 'job')} still under way, so check in again later.` : 'No decision is waiting. You can put this away.');
  if (S.snap.mode === 'pilot') lines.push('This covers the local pilot only, not Home.');
  return { title: 'You\u2019re caught up.', lines };
}
function caught() {
  if (!S.snap) return home();
  const o = outlook(), n = updateCount(fresh()), c = closing(o, n);
  return h('div', { class: 'v done', 'data-k': 'caught' }, h('div', { class: 'say' }, h1(c.title), c.lines.map(x => p(x))),
    h('div', { class: 'act' }, c.need && (o.needs[0].k === 'ask' ? btn('b y', 'ask', o.needs[0].m.id, 'Read the request') : btn('b y', 'sheet', { k: 'needs' }, 'See what needs you')), n > 0 && btn('b w', 'brief', null, `Read ${many(n, 'newer update')}`), stale() && btn('b w', 'reconnect', null, 'Try the hub again'), btn('b q', 'home', null, 'Back to the overview')));
}
const bar = (title, small) => h('div', { class: 'bar' }, btnLabel('home', null, 'Back to the overview', icon('back')), h('span', null, title), small && h('small', null, small));
function btnLabel(a, v, label, ...kids) { return h('button', { type: 'button', a, v, 'aria-label': label }, ...kids); }
const proofRow = (x, src) => row('sheet', { k: 'proof', src }, x.label, `${x.verified ? 'Verified' : 'Not verified'}, ${when(x.at)}`);
function askContent(m, a) {
  const best = a.comparison?.scores.find(x => x.role === a.comparison.winner);
  const ok = a.evidence.filter(e => e.verified).length, n = a.evidence.length;
  return [h1(a.action), h('div', { class: 'cp' }, h('span', null, m.title), h('span', null, 'exact copy ', h('span', { class: 'dg' }, short(a.digest)))),
    best ? h('div', { class: 'sc' }, h('div', { class: 'hd' }, h('b', null, best.passed + '/' + best.total), h('span', null, 'checks passed by ' + best.role))) :
    h('div', { class: 'sc' }, h('div', { class: 'hd' }, h('b', null, ok), h('span', null, n ? `of ${many(n, 'piece')} of evidence verified.` : 'pieces of evidence. None was attached.'))),
    h('div', { class: 'pt' }, a.summary && h('p', { class: 'pre' }, a.summary), a.change && a.change.length <= 280 && h('p', { class: 'pre' }, h('b', null, 'What changes: '), a.change))];
}
function slip(title, big, cls, ...kids) { return h('section', { class: 'slip' }, h('h2', null, title), h('div', { class: `big ${cls || ''}` }, big), ...kids); }
function decisionSlip(d, a) {
  return slip(d ? `Your decision, ${when(d.at)}` : 'Decision', VERDICT[d?.verdict || a?.status] || d?.verdict || a?.status, '', h('span', { class: 'dg' }, short(d?.digest || a?.digest)), d?.note && h('p', { class: 'pre' }, `\u201c${d.note}\u201d`), p('It covers this exact copy and no other.'));
}
function askView() {
  const st = pinState(), pin = S.pin, m = mission(pin.mission), wrap = (foot, ...body) => h('div', { class: 'v', 'data-k': 'ask' }, bar(/^\d+$/.test(pin.rev) ? `Request, revision ${pin.rev}` : 'Request', S.snap?.mode === 'pilot' ? 'Sample' : m?.project), network(), h('div', { class: 'body' }, ...body), foot);
  const back = h('div', { class: 'foot one' }, btn('b o', 'home', null, 'Back to the overview'));
  const newer = m?.ask && h('div', { class: 'foot one' }, btn('b k', 'askreplace', m.id, askOpen(m) ? `Read revision ${m.ask.revision}` : `See revision ${m.ask.revision}`));
  if (st === 'loading') return wrap(S.error ? h('div', { class: 'foot one' }, btn('b k', 'reconnect', null, 'Try again')) : null, h1(S.error ? 'Can\u2019t reach the hub.' : 'Opening the request.'), p(S.error ? `${S.error} This request can\u2019t be checked, so there is nothing to decide yet.` : 'Checking that it is still current.'));
  if (st === 'missing') return wrap(back, h1('This request isn\u2019t here.'), p('The hub has no mission with this link\u2019s ID. Nothing was opened or decided.'));
  if (st === 'inexact') return wrap(newer || back, h1('This link is incomplete.'), p('It doesn\u2019t name one exact revision and copy, so nothing can be decided from it.', m.ask ? ' You can open the latest request for this mission instead.' : ' This mission has no request right now.'));
  if (st === 'replaced') {
    const d = verdictOn(pin), held = S.held;
    return wrap(newer || back,
      h('div', { class: 'al', role: held ? 'alert' : null }, h('b', null, held ? 'This changed while you had it open.' : 'This revision is out of date.'), m.ask ? `Revision ${pin.rev} was replaced by revision ${m.ask.revision}.` : 'The mission no longer has this request.', d ? '' : ' It can\u2019t be decided any more, and no decision on it is recorded.'),
      h('div', { class: 'old' }, held ? askContent(held.m, held.a) : [h1(`Revision ${pin.rev}`), h('div', { class: 'cp' }, h('span', null, m.title), h('span', null, 'copy ', h('span', { class: 'dg' }, short(pin.digest))))]),
      d && decisionSlip(d));
  }
  const a = m.ask, evid = a.evidence.map((x, i) => proofRow(x, ['ask', m.id, i]));
  const whole = a.change && a.change.length > 280 && row('sheet', { k: 'content' }, 'The exact content', `Copy ${short(a.digest)}`);
  const more = [row('sheet', { k: 'after' }, 'What a decision does', 'And the full digest'), m.criteria && row('sheet', { k: 'criteria', m: m.id }, 'What it had to meet', 'The acceptance criteria'), row('sheet', { k: 'mission', m: m.id }, 'The mission behind it', many(m.jobs.length, 'job'))];
  if (askOpen(m)) {
    const later = a.remindAt && a.remindAt > now();
    return wrap(h('div', { class: 'foot' }, btn('t', 'sheet', { k: 'later' }, icon('clock'), 'Later'), btn('t', 'sheet', { k: 'reply' }, icon('msg'), 'Reply'), btn('b y', 'sheet', { k: 'approve' }, `Approve revision ${a.revision}`)),
      S.delta && h('div', { class: 'al' }, h('b', null, `This replaced revision ${S.delta.rev}`), `The copy went from ${short(S.delta.digest)} to ${short(a.digest)}. Read it as a new request.`),
      later && h('div', { class: 'al' }, h('b', null, 'Set aside, still open'), `Focus brings it back at ${when(a.remindAt)}.`),
      askContent(m, a), rows(whole, evid, more), h('div', { class: 'stk' }, btn('b q bad', 'sheet', { k: 'reject' }, 'Reject this revision')));
  }
  const d = verdictOn(pin), r = m.receipt; let title, next;
  if (a.status === 'open' || a.status === 'cancelled') { title = 'This is no longer open.'; next = slip('Mission', phase(m), '', p('The mission ended before a decision was made on this request.')); }
  else if (a.status === 'approved') {
    if (r) {
      title = r.verified ? 'Approved, with a receipt.' : 'The receipt isn\u2019t verified.';
      next = slip(`Receipt, ${when(r.at)}`, r.label, r.verified ? 'ok' : 'er', h('span', { class: 'dg' }, short(r.digest)), h('p', { class: 'pre' }, r.text), p(r.digest === a.digest ? 'It names the same copy you approved.' : `Its digest is not the approved one, ${short(a.digest)}.`));
    } else {
      const bad = m.phase === 'failed' || m.jobs.some(j => failed(m, j));
      title = bad ? 'Approved, then it stopped.' : 'Approved. No receipt yet.';
      next = slip('Receipt', bad ? 'None. The mission failed.' : 'Waiting for one', bad ? 'er' : '', p('Your approval is recorded. Until a receipt arrives, don\u2019t assume the action happened.'));
    }
  } else if (a.status === 'changes') { title = 'Changes requested.'; next = slip('What happens next', phase(m), '', p('This revision can\u2019t be approved. A new copy would arrive here as a new request.')); }
  else { title = a.status === 'rejected' ? 'Rejected.' : `This request is ${a.status}.`; next = slip('What happens next', 'Nothing is applied', '', p('The work and its evidence stay on record.')); }
  const wait = a.status === 'approved' && !r;
  return wrap(wait ? h('div', { class: 'foot one' }, off(btn('b k', 'refresh', m.id, S.sending === 'refresh' ? 'Checking\u2026' : 'Check for a receipt'), S.sending)) : back,
    h1(title), (d || VERDICT[a.status]) && decisionSlip(d, a), next, S.fail?.tag === 'refresh' && h('p', { class: 'er', role: 'alert' }, S.fail.text), cap(a.action), rows(whole, evid, r && proofRow(r, ['receipt', m.id]), more));
}

/* ---------- Sheets ---------- */
function field(key, label, placeholder) {
  const t = h('textarea', { id: 'tx', 'data-draft': key, placeholder, maxlength: 2000 }); t.value = S.drafts.get(key) || ''; t.disabled = !!S.sending;
  return [h('label', { class: 'fl', for: 'tx' }, label), t];
}
const failure = tag => h('p', { class: 'er', role: 'alert' }, S.fail?.tag === tag ? S.fail.text : null);
const sendBtn = (cls, a, v, text, tag, blocked) => off(btn(cls, a, v, S.sending === tag ? 'Sending\u2026' : text), S.sending || blocked);
const offline = () => stale() && h('div', { class: 'al bad' }, h('b', null, 'Can\u2019t reach the hub'), `${S.error || 'It hasn\u2019t answered for a while.'} Nothing can be sent until it does. `, btn('lk', 'reconnect', null, 'Try again'));
function proofAt([src, mid, a, b]) {
  const m = mission(mid); if (!m) return null;
  if (src === 'receipt') return m.receipt;
  if (src === 'ask') return (S.view === 'ask' && S.held?.m.id === mid ? S.held.a : m.ask)?.evidence[a];
  return jobOf(m, a)?.evidence[b];
}
const quietNote = (m, j) => lost(m, j) && p(`${hostName(jobHost(m, j))} was last heard ${hostOf(jobHost(m, j))?.seen ? when(hostOf(jobHost(m, j)).seen) : 'at an unknown time'}. This is the last report, not the current state.`);
const SHEETS = {
  brief(s) {
    const o = outlook(), listed = new Set(s.brief.items.map(eid)), newer = updateCount(fresh().filter(e => !listed.has(eid(e)))), c = closing(o, newer), groups = new Map();
    for (const e of s.brief.items) { const k = JSON.stringify([e.missionId, e.jobId]); groups.has(k) ? groups.get(k).push(e) : groups.set(k, [e]); }
    const li = [...groups].map(([k, ev]) => {
      const e = ev[0], m = mission(e.missionId), j = jobOf(m, e.jobId), more = ev.slice(1), open = S.expanded.has(k);
      return h('li', null, h('span', { class: `n${j ? '' : ' sq'}${j && lost(m, j) ? ' st' : ''}`, 'aria-hidden': 'true' }, j ? glyph(m, j) : [...(m?.title || '\u00b7')][0]), h('div', null, h('h3', null, e.text), p([j?.title, m?.title, when(e.at)].filter(Boolean).join(' \u00b7 ')),
        more.length > 0 && h('button', { type: 'button', class: 'lk', a: 'expand', v: k, 'aria-expanded': String(open) }, open ? 'Hide earlier' : `${more.length} earlier`), more.length > 0 && ' ',
        j ? btn('lk', 'sheet', { k: 'job', m: m.id, j: j.id }, 'See the job') : m && btn('lk', 'sheet', { k: 'mission', m: m.id }, 'See the mission'),
        open && h('ul', { class: 'earlier' }, more.map(x => h('li', null, `${when(x.at)}. ${x.text}`)))));
    });
    return [s.brief.since ? `${when(s.brief.since)} to ${when(s.brief.at)}` : `Up to ${when(s.brief.at)}`, h2(s.brief.since ? 'Since your last check-in' : 'Everything recorded so far'),
      s.brief.gap && p('The hub no longer lists the updates from your last check-in, so some in between may be missing.'),
      li.length ? h('ul', { class: 'br' }, li) : p('No new updates were recorded.'),
      h('div', { class: 'floor' }, h('p', null, h('b', null, c.need ? c.title : 'That\u2019s the end of the list.'), c.need ? 'Checking in marks these updates as read. It doesn\u2019t decide anything.' : c.lines[0]),
        newer > 0 && btn('b w', 'brief', null, `Add ${many(newer, 'newer update')}`), c.need && (o.needs[0].k === 'ask' ? btn('b y', 'ask', o.needs[0].m.id, 'Read the request') : btn('b y', 'sheet', { k: 'needs' }, 'See what needs you')),
        btn(c.need || newer ? 'b q' : 'b w', 'checkin', null, c.need ? 'Mark these as read' : 'I\u2019m caught up'))];
  },
  needs() {
    const o = outlook(), line = n => n.k === 'ask' ? row('ask', n.m.id, n.m.ask.action, `${n.m.title}, revision ${n.m.ask.revision}${n.m.ask.remindAt > now() ? `, back at ${when(n.m.ask.remindAt)}` : ''}`, !(n.m.ask.remindAt > now())) : n.k === 'job' ? row('sheet', { k: 'job', m: n.m.id, j: n.j.id }, `${n.j.title} ${n.asks ? 'is waiting on you' : 'stopped'}`, `${n.m.title}, attempt ${n.j.attempt}`, true) : row('sheet', { k: 'mission', m: n.m.id }, n.m.title, 'Stopped on a failure', true);
    return ['Yours', h2('What needs you'), rows(o.needs.map(line)) || p('Nothing is waiting for you right now.'), o.later.length > 0 && [cap('Set aside, still open'), rows(o.later.map(line))]];
  },
  missions() {
    const o = outlook(), mine = new Set(o.needs.map(n => n.m.id)), all = [...S.snap.missions].sort((a, b) => mine.has(b.id) - mine.has(a.id));
    return ['Missions', h2(many(all.length, 'mission')), rows(all.map(m => row('pick', m.id, m.title, `${phase(m)}, ${when(m.updatedAt)}`, mine.has(m.id)))), S.snap.hosts.length > 0 && rows(row('sheet', { k: 'hosts' }, 'Hosts', 'When each machine was last heard'))];
  },
  hosts() {
    return ['Hosts', h2('Machines'), kv(S.snap.hosts.map(x => [x.name, x.status === 'unconfigured' ? 'Not set up' : `${{ online: 'Online', stale: 'Gone quiet', offline: 'Offline' }[x.status] || x.status}, last heard ${x.seen ? when(x.seen) : 'never'}`, x.note && `. ${x.note}`])), stale() && p(`These are from ${when(asOf())}.`)];
  },
  mission(s) {
    const m = mission(s.m); if (!m) return gone();
    const g = glyphs(m), ds = S.snap.decisions.filter(d => d.missionId === m.id);
    return [m.project || 'Mission', h2(m.title), h('p', { class: 'pre' }, m.goal), kv([['Now', phase(m)], m.taskId && ['Task', m.taskId], ['Runs on', hostName(m.host)], ['Limits', `${m.budget.minutes} min, ${many(m.budget.retries, 'retry', 'retries')}, ${many(m.budget.agents, 'agent')}`], m.estimate && ['Estimate', m.estimate], ['Updated', when(m.updatedAt)]]),
      m.ask && rows(row('ask', m.id, m.ask.action, `Request, revision ${m.ask.revision}, ${m.ask.status}`, askOpen(m)), m.receipt && proofRow(m.receipt, ['receipt', m.id])), !m.ask && m.receipt && rows(proofRow(m.receipt, ['receipt', m.id])),
      m.jobs.length > 0 && [cap('Jobs'), rows(m.jobs.map((j, i) => row('sheet', { k: 'job', m: m.id, j: j.id }, `${g[i]}. ${j.title}`, `${j.status}${j.progress ? `. ${j.progress}` : ''}`, level(m, j) === 4)))],
      m.milestones.length > 0 && [cap('Plan'), h('ul', { class: 'ml' }, m.milestones.map(x => h('li', null, h('span', { 'aria-hidden': 'true' }, x.done ? '\u2713' : '\u25cb'), h('span', null, x.title, h('span', { class: 'sr' }, x.done ? ', done' : ', not done')))))],
      ds.length > 0 && [cap('Decisions'), kv(ds.map(d => [when(d.at), `${VERDICT[d.verdict] || d.verdict}, revision ${d.revision}, `, h('span', { class: 'dg' }, short(d.digest)), d.note && h('div', { class: 'pre' }, `\u201c${d.note}\u201d`)]))],
      p('Starting, editing, pausing and cancelling are done in the Workbench.'), h('div', { class: 'stk' }, h('a', { class: 'b o', href: '/' }, 'Open the Workbench'))];
  },
  job(s) {
    const m = mission(s.m), j = jobOf(m, s.j); if (!j) return gone();
    const deps = j.dependencies.map(id => jobOf(m, id)).filter(x => x && x.lane !== 'done').map(x => x.title), pf = j.profile;
    return [m.title, h2(j.title), h('p', { class: 'pre' }, j.goal || j.role), quietNote(m, j), asking(m, j) && h('div', { class: 'al' }, h('b', null, 'This needs you in its own conversation'), j.blocker || 'It is waiting for an answer.', ' ', link(j.threadUrl, 'lk', 'Open it') || 'Open it from the desktop. The hub gave no web link.'),
      kv([[lost(m, j) || stale() ? 'Last seen' : 'Now', j.status, j.progress && `. ${j.progress}`], j.blocker && ['Blocked by', j.blocker], deps.length > 0 && ['Waiting on', deps.join(', ')], j.next && ['Next', j.next], ['Role', j.role], ['Runs on', hostName(jobHost(m, j))], pf && ['Agent', [pf.provider, pf.model, pf.reasoning].filter(Boolean).join(', ')], pf && ['Access', pf.permission], ['Attempt', j.attempt], ['Usage', j.usage || 'Not reported'], ['Updated', when(j.updatedAt)]]),
      j.evidence.length > 0 && [cap('Evidence'), rows(j.evidence.map((x, i) => proofRow(x, ['job', m.id, j.id, i])))],
      j.attempts.length > 0 && [cap('Attempts'), kv([...j.attempts].sort((a, b) => b.number - a.number).map(x => [`${x.number}, ${x.status}`, x.summary || 'No summary', ` (${when(x.at)})`]))],
      failure('retry'), h('div', { class: 'stk' }, failed(m, j) && (retryProblem(m, j) ? p(retryProblem(m, j)) : btn('b y', 'sheet', { k: 'retry', m: m.id, j: j.id }, 'Retry this job')), btn('b o', 'sheet', { k: 'talk', m: m.id, j: j.id }, icon('msg', 20), 'Message'), link(j.threadUrl, 'b q', 'Open the full conversation'))];
  },
  retry(s) {
    const m = mission(s.m), j = jobOf(m, s.j); if (!j) return gone();
    if (!failed(m, j)) return [m.title, h2('This job has moved on.'), p(`${j.title} is now ${j.status}, on attempt ${j.attempt}.`), h('div', { class: 'stk' }, btn('b k', 'back', null, 'Back'))];
    const problem = retryProblem(m, j);
    if (problem) return [m.title, h2('Retry unavailable'), p(problem), btn('b q', 'back', null, 'Back')];
    return [m.title, h2(`Retry ${j.title}?`), p(`This starts attempt ${j.attempt + 1}. Attempt ${j.attempt} and its evidence are kept. Other jobs aren\u2019t restarted.`), kv([['Limit', many(m.budget.retries, 'retry', 'retries')], j.blocker && ['It stopped on', j.blocker]]), offline(), failure('retry'), h('div', { class: 'stk' }, sendBtn('b y', 'retry', { m: m.id, j: j.id, n: j.attempt }, `Start attempt ${j.attempt + 1}`, 'retry', stale()), off(btn('b q', 'back', null, 'Not now'), S.sending))];
  },
  talk(s) {
    const m = mission(s.m), j = jobOf(m, s.j); if (!j) return gone();
    const c = S.convo.get(JSON.stringify([m.id, j.id])), list = c?.messages, key = `msg:${m.id}/${j.id}`, me = w => /^(you|user)\b/i.test(w || '');
    const target = S.noteTargets.get(key);
    const moved = target && (target.attempt !== j.attempt || target.revision !== m.revision);
    const current = { m: m.id, j: j.id, attempt: j.attempt, revision: m.revision };
    return [m.title, h2(s.pick ? 'Ask about this' : `Message ${j.title}`), s.pick && m.jobs.length > 1 && h('div', { class: 'chips', role: 'group', 'aria-label': 'Who to ask' }, m.jobs.map(x => h('button', { type: 'button', a: 'to', v: x.id, 'aria-pressed': String(x === j) }, x.title))),
      quietNote(m, j), c?.error && h('p', { class: 'er' }, `Couldn\u2019t load the conversation. ${c.error}`), !list && !c?.error && p('Loading the conversation.'), list && !list.length && p('No messages yet.'),
      list?.map(x => h('div', { class: `msg${me(x.who) ? ' me' : ''}` }, h('small', null, `${me(x.who) ? 'You' : x.who}, ${when(x.at)}`), h('span', null, x.text))),
      offline(), S.snap.mode === 'pilot' ? [
        field(key, `Note for attempt ${target?.attempt ?? j.attempt}`, 'Write a note'),
        moved && h('div', { class: 'al', role: 'alert' },
          `Your draft is for attempt ${target.attempt}, plan revision ${target.revision}. The job changed. `,
          off(btn('lk', 'moveNote', current, `Move draft to attempt ${j.attempt}, revision ${m.revision}`), stale() || !j.attempt || S.sending)),
        failure('message'), h('div', { class: 'stk' }, sendBtn('b k', 'message', current, 'Save note', 'message', stale() || !j.attempt || moved)),
        p('Pilot workers cannot reply. Notes never approve or start work.')] : [p('Read-only here. Reply and manage permissions in T3 Code.'), link(c?.url || j.threadUrl, 'b q', 'Open the full conversation')]];
  },
  reply() {
    const m = mission(S.pin.mission) || S.held.m;
    return [`Request, revision ${S.pin.rev}`, h2('What do you want to say?'), rows(m.jobs.length > 0 && row('sheet', { k: 'talk', m: m.id, j: m.jobs[m.jobs.length - 1].id, pick: 1 }, 'Ask a question', 'The request stays open'), row('sheet', { k: 'change' }, 'Request changes', 'Closes this revision to approval'))];
  },
  approve() {
    const { m, a } = S.held, bad = S.fail?.tag === 'decide', weak = a.evidence.filter(e => !e.verified).length;
    return [`Request, revision ${a.revision}`, bad ? h2('Not confirmed.', 'er') : h2('Approve this exact copy?'), bad && [p(S.fail.text), p('No approval is showing yet. Trying again can only approve this same copy.')],
      kv([['Action', a.action], ['For', m.title], ['Revision', a.revision], ['Digest', h('span', { class: 'full' }, a.digest)], ['Evidence', a.evidence.length ? `${a.evidence.length - weak} of ${a.evidence.length} verified` : 'None attached'], ['Then', 'A separate step carries it out and leaves a receipt']]), offline(),
      h('div', { class: 'stk' }, sendBtn('b y', 'approve', null, bad ? 'Try again' : `Approve revision ${a.revision}`, 'decide', stale()), off(btn('b q', 'close', null, 'Not yet'), S.sending))];
  },
  reject() {
    const { a } = S.held;
    return [`Request, revision ${a.revision}`, h2('Reject this revision?'), p('Nothing is applied. The work and its evidence are kept. If you\u2019d like it improved, request changes instead.'), kv([['Copy', h('span', { class: 'dg' }, short(a.digest))]]), offline(), field(`reject:${S.pin.mission}`, 'Reason, if you want to leave one', ''), failure('decide'), h('div', { class: 'stk' }, sendBtn('b bad', 'reject', null, `Reject revision ${a.revision}`, 'decide', stale()), off(btn('b q', 'sheet', { k: 'change' }, 'Request changes'), S.sending))];
  },
  change() {
    const { a } = S.held;
    return [`Request, revision ${a.revision}`, h2('What should change?'), p(`Revision ${a.revision} can\u2019t be approved after this. Your note is recorded as the decision.`), offline(), field(`change:${S.pin.mission}`, 'Your note', 'Say what you\u2019d like to be different'), failure('decide'), h('div', { class: 'stk' }, sendBtn('b k', 'change', null, 'Request changes', 'decide', stale()))];
  },
  later() {
    const { a } = S.held, t = new Date(now()), at = (d, hh, mm) => new Date(t.getFullYear(), t.getMonth(), t.getDate() + d, hh, mm).getTime();
    const opts = [['hour', 'In an hour'], at(0, 18, 0) > now() + 36e5 && ['evening', `This evening, ${when(at(0, 18, 0))}`], ['morning', `Tomorrow, ${F_TIME.format(at(1, 8, 30))}`]].filter(Boolean);
    return ['Request', h2('Set aside until'), p('The request stays open, and this doesn\u2019t approve or reject it. Focus shows it as a reminder when you open the page after that time. It can\u2019t alert this phone.'), a.remindAt && kv([['Set for', when(a.remindAt)]]), offline(), failure('remind'), h('div', { class: 'stk' }, opts.map(([v, l]) => sendBtn('b o', 'remind', v, l, 'remind', stale())), a.remindAt && sendBtn('b q', 'remind', 'none', 'Cancel the reminder', 'remind', stale()))];
  },
  stopped() {
    const m = mission(S.pin.mission), a = m?.ask, d = verdictOn(S.pin);
    return ['Request', h2('Stopped. This copy was replaced.'), p(d ? `A decision on it was recorded before that: ${(VERDICT[d.verdict] || d.verdict).toLowerCase()}.` : 'It can\u2019t be decided any more, and no decision on it is recorded.'), kv([['You had', `Revision ${S.pin.rev} `, h('span', { class: 'dg' }, short(S.pin.digest))], ['Now', ...(a ? [`Revision ${a.revision} `, h('span', { class: 'dg' }, short(a.digest))] : ['No request'])]]), h('div', { class: 'stk' }, a ? btn('b k', 'askreplace', m.id, `Read revision ${a.revision}`) : btn('b k', 'home', null, 'Back to the overview'))];
  },
  proof(s) {
    const x = s.proof;
    if (!x) return gone();
    return ['Evidence', h2(x.label), p(h('span', { class: x.verified ? 'ok' : 'er' }, x.verified ? 'Verified by the hub' : 'Not verified')), h('pre', null, x.text), kv([['Digest', h('span', { class: 'full' }, x.digest || 'None recorded')], ['Recorded', when(x.at)]])];
  },
  after() {
    const a = (S.held || { a: mission(S.pin?.mission)?.ask }).a; if (!a) return gone();
    return [`Request, revision ${a.revision}`, h2('What a decision does'), kv([['Approve', `Records your approval of one copy for one action: ${a.action}`], ['Then', 'A separate step carries it out. Its receipt appears on this request.'], ['Changes', 'Closes this revision and records your note'], ['Reject', 'Closes this revision. Nothing is applied.'], ['Digest', h('span', { class: 'full' }, a.digest)]]), p('If the copy changes at all, an approval doesn\u2019t carry over.')];
  },
  content() { const a = S.held?.a; return a ? [`Request, revision ${a.revision}`, h2('The exact content'), h('pre', null, a.change), a.change.length >= 6000 && p('The hub sends the first 6,000 characters. There may be more.'), kv([['Digest', h('span', { class: 'full' }, a.digest)]])] : gone(); },
  criteria(s) { const m = mission(s.m); return m ? [m.title, h2('What it had to meet'), h('pre', null, m.criteria)] : gone(); }
};
const gone = () => ['Not found', h2('This isn\u2019t available any more.'), p('The hub no longer lists it.')];

/* ---------- Rendering ----------
   Build the next view, and touch the page only if it differs. Keeps scroll, focus and typing across polls. */
const keyOf = el => el?.id ? { id: el.id } : el?.dataset?.a ? { a: el.dataset.a, v: el.dataset.v } : /^H[12]$/.test(el?.tagName || '') ? { tag: el.tagName } : null;
const findKey = (root, k) => !k ? null : k.id ? root.querySelector(`#${CSS.escape(k.id)}`) : k.tag ? root.querySelector(k.tag) : [...root.querySelectorAll('[data-a]')].find(b => b.dataset.a === k.a && b.dataset.v === k.v) || null;
function swap(root, next, scroller, keep) {
  const old = root.firstElementChild;
  if (keep && old) { const cls = next.className; if (old.classList.contains('in')) next.classList.add('in'); if (old.isEqualNode(next)) return false; next.className = cls; }
  const act = root.contains(document.activeElement) ? document.activeElement : null, key = keyOf(act), caret = act?.tagName === 'TEXTAREA' ? [act.selectionStart, act.selectionEnd] : null, top = scroller()?.scrollTop || 0;
  root.replaceChildren(next);
  if (keep) {
    const sc = scroller(); if (sc) sc.scrollTop = top;
    if (key) { const t = findKey(root, key) || root.querySelector('h1,h2'); t?.focus({ preventScroll: true }); if (caret && t?.tagName === 'TEXTAREA') t.setSelectionRange(...caret); }
  }
  return true;
}
let shownSheet = null, opener = null;
function render(anim) {
  const scr = $('#scr'), dlg = $('#sheet'), view = S.view === 'ask' ? askView() : S.view === 'caught' ? caught() : home();
  const same = !anim && scr.firstElementChild?.dataset.k === view.dataset.k;
  if (!same) view.classList.add('in');
  swap(scr, view, () => scr.firstElementChild, same);
  if (anim && !S.sheet) scr.querySelector('h1')?.focus({ preventScroll: true });
  if (S.sheet) {
    const s = S.sheet, [title, ...body] = SHEETS[s.k](s), fresh = s !== shownSheet;
    const content = h('div', null, h('div', { class: 'grab' }, h('span', null, title), off(btnLabel(s.from ? 'back' : 'close', null, s.from ? 'Back' : 'Close', icon(s.from ? 'back' : 'x')), S.sending)), ...body);
    dlg.setAttribute('aria-label', title);
    if (!dlg.open) { opener = keyOf(document.activeElement); }
    swap(dlg, content, () => dlg, !fresh); shownSheet = s;
    if (!dlg.open) dlg.showModal();
    if (fresh) { dlg.scrollTop = 0; dlg.querySelector('h2')?.focus({ preventScroll: true }); }
  } else if (dlg.open) {
    shownSheet = null; dlg.close(); dlg.replaceChildren();
    (anim ? scr.querySelector('h1') : findKey(scr, opener) || scr.querySelector('h1'))?.focus({ preventScroll: true });
  }
}
function say(t) { const l = $('#live'); l.textContent = ''; setTimeout(() => { l.textContent = t; }, 60); }
let toastTimer;
function toast(t) { $('#toast').replaceChildren(h('div', { class: 'toast' }, t)); say(t); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').replaceChildren(), 4500); }

/* ---------- Actions ---------- */
function openSheet(s) {
  if (s.k === 'proof') s.proof = proofAt(s.src);
  S.fail = null; S.sheet = { ...s, from: S.sheet && S.sheet.k !== 'reply' ? S.sheet : null }; settle(); render();
  if (s.k === 'talk') loadConvo(s.m, s.j);
}
const close = () => { if (S.sending) return; S.sheet = null; S.fail = null; render(); };
const back = () => { if (S.sending) return; S.sheet = S.sheet?.from || null; S.fail = null; settle(); render(); };
const draft = key => (S.drafts.get(key) || '').trim();
const ACT = {
  home: goHome, close, back,
  reconnect() { say('Trying the hub again'); connect(); },
  ask(id) { const m = mission(id); if (S.view === 'ask' && m?.ask && samePin(pinOf(m), S.pin)) return close(); showAsk(m, S.view === 'ask'); },
  askreplace: id => showAsk(mission(id), true),
  sheet: v => openSheet(JSON.parse(v)),
  pick(id) { S.missionId = id; S.picked = true; S.sheet = null; if (S.view === 'home') render(true); else goHome(); },
  expand(k) { S.expanded.has(k) ? S.expanded.delete(k) : S.expanded.add(k); render(); },
  brief() {
    const jobs = {}; for (const m of S.snap.missions) for (const j of m.jobs) jobs[place(m, j)] = level(m, j);
    S.expanded.clear(); S.fail = null; S.sheet = { k: 'brief', brief: { items: fresh(), at: asOf(), since: seen()?.at || null, gap: gap(), jobs } }; render();
  },
  checkin() {
    let s = S.sheet; while (s && s.k !== 'brief') s = s.from; if (!s) return;
    checkIn(s.brief); S.sheet = null; S.view = 'caught';
    if (history.state?.view !== 'caught') history.pushState({ in: 1, view: 'caught' }, '', location.pathname);
    render(true); say($('#scr h1')?.textContent || '');
  },
  to(id) { S.fail = null; S.sheet = { ...S.sheet, j: id }; render(); loadConvo(S.sheet.m, id); },
  approve: () => decide('approved', ''),
  reject: () => decide('rejected', draft(`reject:${S.pin?.mission}`)),
  change() { const t = draft(`change:${S.pin?.mission}`); if (!t) { S.fail = { tag: 'decide', text: 'Say what should change first.' }; render(); return $('#tx')?.focus(); } decide('changes', t); },
  remind(v) { const t = new Date(now()), at = (d, hh, mm) => new Date(t.getFullYear(), t.getMonth(), t.getDate() + d, hh, mm).getTime(); remind({ hour: Math.round(now() + 36e5), evening: at(0, 18, 0), morning: at(1, 8, 30), none: null }[v]); },
  async retry(v) {
    const { m: mid, j: jid, n } = JSON.parse(v), m = mission(mid), j = jobOf(m, jid);
    if (!j || retryProblem(m, j) || j.attempt !== n) return render();
    if (await send('retry', 'retry', { missionId: mid, revision: m.revision, jobId: jid, attempt: n })) { S.sheet = S.sheet?.from || null; render(); toast('Retry accepted. The earlier attempt is kept.'); }
  },
  moveNote(v) {
    const { m: mid, j: jid, attempt, revision } = JSON.parse(v), m = mission(mid);
    const key = `msg:${mid}/${jid}`;
    if (!S.noteTargets.has(key) || m?.revision !== revision || jobOf(m, jid)?.attempt !== attempt) return render();
    S.noteTargets.set(key, { attempt, revision });
    S.fail = null; render(); $('#tx')?.focus();
  },
  async message(v) {
    const { m: mid, j: jid } = JSON.parse(v), m = mission(mid), j = jobOf(m, jid), key = `msg:${mid}/${jid}`, text = draft(key); if (!j) return render();
    if (!text) { S.fail = { tag: 'message', text: 'Write a message first.' }; render(); return $('#tx')?.focus(); }
    const target = S.noteTargets.get(key);
    if (!target || target.attempt !== j.attempt || target.revision !== m.revision) return render();
    if (await send('message', 'message', { missionId: mid, jobId: jid, ...target, text })) { S.noteTargets.delete(key); S.drafts.delete(key); const t = $('#tx'); if (t?.dataset.draft === key) t.value = ''; render(); say('Message accepted by the hub.'); }
    loadConvo(mid, jid);
  },
  async refresh(id) { const m = mission(id); if (m && await send('refresh', 'refresh', { missionId: id, revision: m.revision })) { render(); if (!mission(id)?.receipt) toast('The hub is checking. There is no receipt yet.'); } }
};
document.addEventListener('click', e => {
  const b = e.target.closest?.('[data-a]');
  if (b && !b.disabled && Object.hasOwn(ACT, b.dataset.a)) return ACT[b.dataset.a](b.dataset.v);
  const dlg = $('#sheet');
  if (e.target === dlg && dlg.open) { const r = dlg.getBoundingClientRect(); if (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right) close(); }
});
document.addEventListener('input', e => {
  const key = e.target.dataset?.draft;
  if (!key) return;
  S.drafts.set(key, e.target.value);
  if (S.sheet?.k !== 'talk') return;
  const m = mission(S.sheet.m), j = jobOf(m, S.sheet.j);
  if (!e.target.value) { S.noteTargets.delete(key); render(); }
  else if (j && !S.noteTargets.has(key)) S.noteTargets.set(key, { attempt: j.attempt, revision: m.revision });
});
$('#sheet').addEventListener('cancel', e => { e.preventDefault(); S.sheet?.from ? back() : close(); });
$('#sheet').addEventListener('close', () => { if (S.sheet && !$('#sheet').open) { S.sheet = null; shownSheet = null; render(); } });

/* Drag a sheet down to close it. The close button does the same. */
let drag = null;
$('#sheet').addEventListener('pointerdown', e => { if (e.target.closest('.grab') && !e.target.closest('button')) drag = { y: e.clientY, id: e.pointerId }; });
addEventListener('pointermove', e => { if (drag?.id === e.pointerId) $('#sheet').style.transform = `translateY(${Math.max(0, e.clientY - drag.y)}px)`; });
addEventListener('pointerup', e => { if (drag?.id !== e.pointerId) return; const d = e.clientY - drag.y; drag = null; $('#sheet').style.transform = ''; if (d > 90) close(); });
addEventListener('pointercancel', () => { drag = null; $('#sheet').style.transform = ''; });

/* Keep the sheet above an on-screen keyboard that overlays the page. */
const vv = window.visualViewport;
vv?.addEventListener('resize', () => document.documentElement.style.setProperty('--kb', `${vv.scale === 1 ? Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) : 0}px`));

addEventListener('popstate', () => { S.sheet = null; S.fail = null; readLocation(); settle(); render(true); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { connect(); render(); } });
addEventListener('online', connect);
/* Reminders come due and data goes stale without any new snapshot. */
setInterval(() => { if (document.visibilityState !== 'visible') return; if (S.snap && Date.now() - S.gotAt > 60_000) connect(); settle(); render(); }, 15_000);

readLocation(); render(true); connect();
