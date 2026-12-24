// Agent Agile Workbench: actions, navigation and live updates.
import { subscribe, command, detail } from './api.js';
import { render } from './workbench-dom.js';
import * as W from './workbench-state.js';
import { app, dialog } from './workbench-views.js';
const { S, L, L0, LIM, ACT, M, J, jk } = W;
const $ = (s, r = document) => r.querySelector(s), root = $('#root'), dlg = $('#dlg');
const tell = t => { $('#live').textContent = t; };
const text = e => String(e?.message || e || 'Unknown error');

/* ---- layout preferences are the only thing kept in this browser ---- */
const STORE = 'agent-agile-layout';
try { const v = JSON.parse(localStorage.getItem(STORE) || '{}'); for (const k in L0) if (typeof v[k] === typeof L0[k]) L[k] = v[k]; } catch { /* defaults */ }
const saveL = () => { try { localStorage.setItem(STORE, JSON.stringify(L)); } catch { /* private mode */ } };
const dark = matchMedia('(prefers-color-scheme:dark)');
const theme = () => { document.documentElement.dataset.theme = L.theme || (dark.matches ? 'dark' : 'light'); };
function size(k, v) {
  const max = k === 'nav' ? LIM.nav[1] : Math.max(LIM[k][0], Math.min(LIM[k][1], innerHeight - 400));
  L[k] = Math.round(Math.max(LIM[k][0], Math.min(max, v)));
}

/* ---- drawing ---- */
const savingForm = () => ['propose', 'edit', 'profile'].includes(S.busy);
function draw(focus) {
  const ae = document.activeElement, key = focus || ae?.dataset?.k, log = $('.log'), logKey = S.view.n === 'chat' ? jk(S.view.m, S.view.j) : '';
  const stick = !log || log._for !== logKey || log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  render(root, [app()]);
  const lg = $('.log'); if (lg) { if (stick) lg.scrollTop = lg.scrollHeight; lg._for = logKey; }
  if (S.dlg && S.snap) { render(dlg, [dialog()]); if (!dlg.open) { dlg.showModal(); focus = S.dlg.n === 'palette' ? 'pq' : 'dt'; } } else if (dlg.open) dlg.close();
  if (savingForm() && ['new', 'plan', 'profiles'].includes(S.view.n)) {
    // Reapply on every render, including snapshots arriving during a save.
    for (const control of document.querySelectorAll('main input, main textarea, main select, main button, #dlg input, #dlg select, #dlg textarea, #dlg button'))
      control.disabled = true;
  }
  const want = focus || (ae && ae !== document.body && !ae.isConnected ? key : ''), scope = dlg.open ? dlg : root;
  if (want) scope.querySelector(`[data-k="${CSS.escape(want)}"]`)?.focus({ preventScroll: !focus });
  theme();
}

/* ---- places. The browser history is the back stack, so Alt+Left and Escape agree ---- */
const place = () => ({ view: S.view, mis: S.mis, sel: S.sel, tab: S.tab });
function url() {
  const p = new URLSearchParams(), v = S.view;
  if (v.n !== 'board') p.set('view', v.n);
  if (v.m || S.mis) p.set('mission', v.m || S.mis);
  if (v.n === 'chat' ? v.j : v.n === 'board' && S.sel?.m === S.mis && S.sel.j) p.set('job', v.n === 'chat' ? v.j : S.sel.j);
  if (v.n === 'ask') { p.set('ask', v.ask.id); p.set('rev', v.ask.revision); p.set('digest', v.ask.digest); }
  const s = p.toString(); return location.pathname + (s ? '#' + s : '');
}
const stamp = d => history.replaceState({ ...place(), d }, '', url());
const depth = () => history.state?.d || 0;
function to(view, patch = {}, focus = 'h1') {
  stamp(depth()); Object.assign(S, patch, { view, menu: '', dlg: null });
  history.pushState({ ...place(), d: depth() + 1 }, '', url());
  if (view.n === 'chat') pull(true);
  draw(focus);
}
function settle() {
  if (S.snap.experiments && S.view.n==='experiments') return;
  if (S.snap.desktop && S.view.n==='workspaces') return;
  if (S.snap.home.live && !['home','glossary'].includes(S.view.n)) S.view = {n:'home'};
  if (S.view.n === 'chat' && !J(S.view.m, S.view.j) || S.view.n === 'plan' && !M(S.view.m)) return;
  if (S.mis && !M(S.mis)) S.mis = '';
  if (!S.sel || !J(S.sel.m, S.sel.j) || (S.mis && S.sel.m !== S.mis)) S.sel = W.pickJob();
}
function fromUrl() {
  const p = new URLSearchParams(location.hash.slice(1) || location.search), m = p.get('mission') || '', v = p.get('view'), j = p.get('job');
  if (S.snap.experiments && v==='experiments') return {view:{n:v}};
  if (S.snap.desktop && v==='workspaces') return {view:{n:v}};
  if (p.get('ask')) {
    const ref = { id: p.get('ask'), revision: Number(p.get('rev')), digest: p.get('digest') || '' }, cur = M(m)?.ask;
    return { view: { n: 'ask', m, ask: W.sameAsk(cur, ref) ? { ...cur } : ref }, mis: M(m) ? m : '' };
  }
  if (v === 'chat' && J(m, j)) return { view: { n: 'chat', m, j }, mis: m, sel: { m, j } };
  if (v === 'plan' && M(m)) return { view: { n: 'plan', m }, mis: m };
  if (['home', 'decisions', 'profiles', 'machines', 'glossary', 'new'].includes(v)) return { view: { n: v } };
  if (S.snap.home.readOnly) return {view:{n:'home'}};
  if (M(m)) return { view: { n: 'board' }, mis: m, sel: J(m, j) ? { m, j } : null };
  const first = W.openAsks()[0] || S.snap.missions.find(x => !W.ENDED.includes(x.phase)) || null;
  return { view: { n: 'board' }, mis: first?.id || '' };
}
addEventListener('popstate', e => {
  if (!S.snap) return;
  Object.assign(S, e.state?.view ? { view: e.state.view, mis: e.state.mis, sel: e.state.sel, tab: e.state.tab } : fromUrl(), { menu: '', dlg: null });
  if (S.view.n !== 'profiles') S.pe = null;
  settle(); if (S.view.n === 'chat') pull(true);
  draw(S.view.n === 'board' && S.sel ? 'c' + jk(S.sel.m, S.sel.j) : 'h1');
});

/* ---- live data ---- */
let seen = null;
function take(snap, error) {
  const first = !S.snap;
  // A slow response must not replace a newer snapshot. A large step back is a corrected server clock.
  if (snap && !(S.snap && snap.now < S.snap.now && S.snap.now - snap.now < 60000)) {
    if (snap !== S.snap) S.off = snap.now - Date.now();
    S.snap = snap;
    if(snap.desktop) document.title='Agent OS · '+(snap.home.live?'Home':'Sample');
    const cur = new Map(W.openAsks().map(m => [m.id, m.ask]));
    if (seen) for (const [id, a] of cur) if (!W.sameAsk(a, seen.get(id)) && !(S.view.n === 'ask' && S.view.m === id && W.sameAsk(S.view.ask, a))) S.toast = { m: id, ask: { id: a.id, revision: a.revision, digest: a.digest }, changed: seen.has(id) };
    seen = cur;
  }
  const back = S.error && !error; S.error = error ? text(error) : null;
  if (S.error && !first && !back) tell('Connection lost.'); else if (back) tell('Connected again.');
  if (!S.snap) return draw();
  if (first) { Object.assign(S, history.state?.view ? { view: history.state.view, mis: history.state.mis, sel: history.state.sel, tab: history.state.tab || 'tasks' } : fromUrl()); }
  settle();
  if (first) stamp(depth());
  pull(); draw();
}
async function pull(force) {
  const v = S.view; if (v.n !== 'chat' || S.error || !J(v.m, v.j)) return;
  const key = jk(v.m, v.j);
  if (S.chat.key !== key) S.chat = { key, messages: null, url: null, error: null, at: 0, busy: false };
  const c = S.chat; if (c.busy || (!force && Date.now() - c.at < 2500)) return;
  c.busy = true;
  try { const d = await detail(v.m, v.j); c.messages = d.messages; c.url = d.url; c.error = null; } catch (e) { c.error = text(e); }
  c.busy = false; c.at = Date.now();
  if (S.chat === c && S.view.n === 'chat') draw();
}

/** One command at a time. The result shown is always the server's, never an assumption. */
async function run(type, fields, label, done) {
  if (S.busy) return null;
  const f = document.activeElement?.dataset?.k;
  if (S.error || !S.snap) { S.fault = { t: label, x: 'The workbench is disconnected.' }; draw(); return null; }
  S.busy = type; S.fault = null; draw();
  let snap = null;
  try { snap = await command(type, fields); if (!snap) throw new Error('The server returned no state. Check the mission before trying again.'); } catch (e) { S.fault = { t: label, x: text(e) }; tell(`${label} was not confirmed. Check the current state before retrying. ${text(e)}`); snap = null; }
  S.busy = '';
  if (snap) { take(snap, null); if (done) tell(done); }
  const ae = document.activeElement; draw(!ae || ae === document.body || ae.disabled ? f : undefined);
  return snap;
}
const find = (snap, id) => snap?.missions.find(m => m.id === id) || null;

/* ---- actions ---- */
const LIFE = { accept: ['Accept plan', 'Accepted. Nothing has started.'], dispatch: ['Dispatch', 'Dispatched.'], pause: ['Pause', 'Pause requested.'], resume: ['Resume', 'Resume requested.'], refresh: ['Check', 'Checked.'], revise: ['Supersede', 'The candidate was superseded.'] };
Object.assign(ACT, {
  draw,
  sel(m, j) { S.sel = { m, j }; S.menu = ''; if (S.view.n === 'chat') return ACT.open(m, j); if (!L.dockO) { L.dockO = 1; saveL(); } stamp(depth()); draw(); },
  open(m, j) { if (!J(m, j)) return; const v = { n: 'chat', m, j }, p = { sel: { m, j }, mis: S.mis && m }; if (S.view.n !== 'chat') return to(v, p); Object.assign(S, p, { view: v }); stamp(depth()); pull(true); draw('h1'); },
  goto(m, j) { L.dockO = 1; to({ n: 'board' }, { mis: S.mis && m, sel: { m, j } }, 'c' + jk(m, j)); },
  mission(m) { if (S.view.n === 'board' && S.mis === m) return draw('h1'); to({ n: 'board' }, { mis: m }); settle(); stamp(depth()); draw(); },
  go(n) { if (S.view.n === n) { S.menu = ''; S.dlg = null; return draw('h1'); } S.pe = null; to({ n }); },
  back() { S.menu = ''; if (depth() > 0) history.back(); else { S.view = { n: 'board' }; settle(); stamp(0); draw('h1'); } },
  tab(t) { S.tab = t; stamp(depth()); draw(); },
  tog(k) { L[k] = L[k] ? 0 : 1; saveL(); draw(); },
  restore() { const t = L.theme; Object.assign(L, L0, { theme: t }); saveL(); tell('Layout restored.'); draw(); },
  theme() { L.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; saveL(); draw(); },
  menu(k) { S.menu = S.menu === k ? '' : k; draw(); },
  dlg(d) { S.dlg = d; if (!d && S.pe?.job) S.pe = null; if (d) S.fault = null; draw(); },
  palette() { S.q = ''; S.menu = ''; S.dlg = { n: 'palette' }; draw(); },

  // The request is copied when opened. Everything on that page, including the verdict, refers to this copy.
  ask(m, a) { S.toast = null; to({ n: 'ask', m, ask: structuredClone(a) }, { mis: S.mis && m }); },
  async decide(f, noteKey) {
    const v = S.view; if (v.n !== 'ask' || W.askState(v).st !== 'open' || !W.sameAsk(v.ask, { id: f.askId, revision: f.revision, digest: f.digest })) return draw();
    if (await run('decide', f, 'Your decision', { approved: 'Approved.', rejected: 'Rejected.', changes: 'Changes requested.' }[f.verdict])) { delete S.notes[noteKey]; draw('h1'); }
  },
  remind(m, a, at) { return run('remind', { missionId: m, askId: a.id, revision: a.revision, digest: a.digest, remindAt: at }, 'The reminder', at == null ? 'Reminder cleared.' : 'Reminder set.'); },

  async lifecycle(type, m, rev) {
    const s = await run(type, { missionId: m, revision: rev }, LIFE[type][0], LIFE[type][1]);
    if (s && type === 'dispatch' && S.view.n === 'plan') ACT.mission(m);
  },
  async cancel(m) { const x = M(m); if (x && await run('cancel', { missionId: m, revision: x.revision }, 'Cancel', 'Cancel requested.')) { S.dlg = null; draw('h1'); } },
  retry(m, rev, j, attempt) { return run('retry', { missionId: m, revision: rev, jobId: j, attempt }, 'Retry', 'A new attempt was requested. The failed one is kept.'); },

  draft(key, v, attempt) { const d = S.drafts[key]; S.drafts[key] = { text: v, attempt: d?.text ? d.attempt : attempt }; },
  rebind(key, attempt) { S.drafts[key].attempt = attempt; draw('msg'); },
  async send(m, j) {
    const key = jk(m, j), d = S.drafts[key], x = M(m), job = J(m, j), t = d?.text.trim();
    if (!t || !job || W.blocked('message', x, job) || d.attempt !== job.attempt) return draw('msg');
    if (await run('message', { missionId: m, revision: x.revision, jobId: j, attempt: d.attempt, text: t }, 'Your message', W.isPilot() ? 'Note saved.' : 'Message sent.')) { if (S.drafts[key]?.text.trim() === t) delete S.drafts[key]; await pull(true); draw('msg'); }
  },

  compose(kind, task) { if (S.snap.home.sample && task) kind = task.id === 'T2' ? 'fix' : 'ensemble'; const c = S.comps.new; if (c && !task && c.kind !== kind) W.changeShape(c, kind); if (!c || c.kind !== kind || task) S.comps.new = { ...W.newMission(kind), ...(c && !task ? { goal: c.goal, criteria: c.criteria, taskId: c.taskId } : task ? { taskId: task.id, goal: task.title } : {}) }; if (S.view.n === 'new') return draw('goal'); to({ n: 'new' }, {}, 'goal'); },
  async propose(c) {
    const had = new Set(S.snap.missions.map(m => m.id)), s = await run('propose', { taskId: c.taskId || null, goal: c.goal.trim(), criteria: c.criteria.trim(), kind: c.kind, host: c.host }, 'The draft', 'Draft ready. Nothing has started.');
    if (!s || S.comps.new !== c) return; const m = s.missions.find(x => !had.has(x.id)) || s.missions[0]; delete S.comps.new;
    if (m && S.view.n === 'new') { S.view = { n: 'plan', m: m.id }; S.mis = m.id; settle(); stamp(depth()); draw('h1'); }
  },
  plan(m) { to({ n: 'plan', m }, { mis: m }); settle(); },
  async savePlan(id) {
    const m = M(id), c = S.comps[id]; if (!m || !c || c.rev !== m.revision || W.planProblems(m, c).length) return draw();
    if (await run('edit', { missionId: id, revision: c.rev, ...W.planFields(c) }, 'Saving the plan', 'Saved as a new draft.')) { delete S.comps[id]; draw('h1'); }
  },
  // Two separate commands. The second runs only if the accepted plan is still the one just reviewed.
  async acceptDispatch(id, rev) {
    const before = M(id), plan = before && JSON.stringify(W.planFields(W.planDraft(before))), s = await run('accept', { missionId: id, revision: rev }, 'Accept plan', 'Accepted.'), m = find(s, id);
    if (!m) return;
    if (m.phase !== 'accepted' || JSON.stringify(W.planFields(W.planDraft(m))) !== plan) { S.fault = { t: 'Dispatch', x: 'The plan changed after it was accepted. Review it before dispatching.' }; return draw('h1'); }
    const why = W.blocked('dispatch', m); if (why) { S.fault = { t: 'Dispatch', x: why }; return draw('h1'); }
    await ACT.lifecycle('dispatch', id, m.revision);
  },

  editProfile(id, from) { const p = W.copyProfile(from || W.savedProfile(id) || W.blankProfile()); return { id, p, base: JSON.stringify(p) }; },
  pick(id) { S.pe = ACT.editProfile(id); draw(id ? 'h1' : 'pname'); },
  profile(id) { S.pe = null; to({ n: 'profiles' }); ACT.pick(id); },
  async saveProfile(p) {
    const editor = S.pe;
    const had = new Set(S.snap.profiles.map(x => x.id)), s = await run('profile', { profile: W.copyProfile(p) }, 'Saving the profile', 'Profile saved.'); if (!s) return null;
    const saved = p.id ? s.profiles.find(x => x.id === p.id) : s.profiles.find(x => !had.has(x.id)); if (S.view.n === 'profiles' && S.pe === editor && saved) ACT.pick(saved.id);
    return saved || null;
  },
  jobProfile(m, j) { const c = W.comp(M(m)); S.pe = { ...ACT.editProfile('', c.profiles[j]), job: j }; ACT.dlg({ n: 'profile', m, j }); },
  async useProfile(m, j, keep) {
    const c = S.comps[m], p = W.copyProfile(S.pe.p); if (!c) return ACT.dlg(null);
    if (keep) { const s = await ACT.saveProfile({ ...p, id: W.savedProfile(p.id) ? p.id : '' }); if (!s) return; c.profiles[j] = W.copyProfile(s); } else c.profiles[j] = p;
    S.pe = null; S.dlg = null; draw('ep' + j);
  },
});

/* ---- input ---- */
const up = (e, p) => { for (let n = e.target; n && n !== document; n = n.parentNode) if (n[p]) return n; return null; };
document.addEventListener('click', e => {
  const b = up(e, '_on');
  if (e.target === dlg && !savingForm()) return ACT.dlg(null);
  if (!b) { if (S.menu && !e.target.closest('.menu')) { S.menu = ''; draw(); } return; }
  if (!b.disabled) b._on(e);
});
const field = e => { const t = e.target; if (!t._in) return; const box = t.type === 'checkbox' || t.type === 'radio'; if (box !== (e.type === 'change') && t.nodeName !== 'SELECT') return; if (t.nodeName === 'SELECT' && e.type !== 'change') return; t._in(t.value, t.checked); draw(); };
document.addEventListener('input', field);
document.addEventListener('change', field);
document.addEventListener('dblclick', e => {
  const s = e.target.closest('[data-sep]'); if (s) { size(s.dataset.sep, L0[s.dataset.sep]); saveL(); return draw(); }
  up(e, '_dbl')?._dbl();
});
document.addEventListener('keydown', e => {
  const t = e.target;
  if (savingForm()) { if (e.key === 'Escape') e.preventDefault(); return; }
  if (!S.snap?.home.live && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); return S.snap && ACT.palette(); }
  if (dlg.open) { if (t.id === 'pq' && e.key === 'Enter') { e.preventDefault(); $('[data-a=hit]', dlg)?.click(); } return; }
  if (e.isComposing || !S.snap) return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && t.dataset?.send) { e.preventDefault(); return $('[data-a=send]')?.click(); }
  const s = t.closest?.('[data-sep]');
  if (s && /^Arrow/.test(e.key)) { const k = s.dataset.sep, d = /Right|Down/.test(e.key) ? 1 : -1; e.preventDefault(); size(k, L[k] + d * 12 * (k === 'dock' ? -1 : 1)); saveL(); return draw(); }
  if (e.key === 'Escape') { if (S.menu) { S.menu = ''; draw('bell'); } else if (S.view.n !== 'board') { e.preventDefault(); ACT.back(); } else if (S.toast) { S.toast = null; draw(); } return; }
  const c = t.closest?.('.cd>button.c'); if (!c || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === 'Enter' && c._dbl) { e.preventDefault(); return c._dbl(); }
  if (!/^Arrow/.test(e.key)) return;
  e.preventDefault();
  const lanes = [...root.querySelectorAll('.ln')].map(l => [...l.querySelectorAll('.cd>button.c')]); let i = lanes.findIndex(l => l.includes(c)), j = lanes[i].indexOf(c);
  if (e.key === 'ArrowDown') j++; else if (e.key === 'ArrowUp') j--; else { const d = e.key === 'ArrowRight' ? 1 : -1; do i += d; while (lanes[i] && !lanes[i].length); if (!lanes[i]) return; j = Math.min(j, lanes[i].length - 1); }
  const n = lanes[i][j]; if (!n) return;
  if (n.dataset.a === 'select') n._on(); n.focus(); n.scrollIntoView({ block: 'nearest', inline: 'nearest' });
});
document.addEventListener('pointerdown', e => {
  const s = e.target.closest?.('[data-sep]'); if (!s || e.button) return;
  e.preventDefault(); const k = s.dataset.sep, h = k !== 'nav', o = h ? e.clientY : e.clientX, v = L[k], g = k === 'dock' ? -1 : 1;
  s.setPointerCapture(e.pointerId); S.drag = k; draw();
  const mv = x => { size(k, v + ((h ? x.clientY : x.clientX) - o) * g); $('.app').style.setProperty('--' + k, L[k] + 'px'); };
  const end = () => { s.removeEventListener('pointermove', mv); s.removeEventListener('pointerup', end); s.removeEventListener('pointercancel', end); S.drag = ''; saveL(); draw(); };
  s.addEventListener('pointermove', mv); s.addEventListener('pointerup', end); s.addEventListener('pointercancel', end);
});
dlg.addEventListener('close', () => { if (S.dlg) { S.dlg = null; if (S.pe?.job) S.pe = null; draw(); } });
dark.addEventListener('change', theme);

/* ---- start ---- */
theme(); draw();
subscribe((snapshot, error) => take(snapshot, error));
setInterval(() => { if (!document.hidden) { pull(); if (S.snap && !S.drag) draw(); } }, 5000);
