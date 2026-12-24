// Views. Each one is derived from the snapshot and local state, and returns fresh nodes.
import { h, gl, ic, safeUrl } from './workbench-dom.js';
import {experiments} from './climb.js';
import {workspaces} from './workspaces.js';
import * as W from './workbench-state.js';
const { S, L, ACT, LANES, hm, ago, cap, jk, M, J, hostOf, hostName, laneOf, look, lost, blocked, offers, askOpen, evidence } = W;

/* ---- pieces ---- */
const B = (label, a, on, { c = '', why = '', ...x } = {}) => h('button.b', { type: 'button', class: c, a, k: a, on, disabled: !!why, title: why || null, ...x }, label);
const lk = (label, a, on, x = {}) => h('button.lk', { type: 'button', a, on, ...x }, label);
const ib = (icon, label, a, on, x = {}) => h('button.ib', { type: 'button', a, k: a, on, title: label, 'aria-label': label, ...x }, ic(icon));
const ext = (label, url, c = 'b', x = {}) => { const u = safeUrl(url); return u && h('a.' + c, { href: u, target: '_blank', rel: 'noopener noreferrer', ...x }, label); };
const thread = (label, url) => { const u = safeUrl(url, true); return u && h('a.b', { href: u, a: 'thread', target: /^http/.test(u) ? '_blank' : null, rel: 'noopener noreferrer' }, label); };
const mut = (...k) => h('span.mut', null, k);
const st = ([g, c, l]) => h('span.st', { class: c === 'c-you' ? 'hot' : '' }, gl(g, c === 'c-you' ? '' : c), l);
const note = (kind, icon, ...k) => h('div.note', { class: kind, role: kind === 'bad' ? 'alert' : null }, gl(icon, kind === 'bad' ? 'c-bad' : kind === 'ok' ? 'c-ok' : ''), h('span.grow', null, k));
function tile(role) {
  const w = String(role || '?').split(/[\s_-]+/).filter(Boolean), last = w.at(-1) || '?', peer = w.length > 1 && last.length <= 2;
  return h('span.tile', { class: peer ? '' : 'o', 'aria-hidden': 'true' }, peer ? last.toUpperCase() : w.length > 1 ? w[0][0].toUpperCase() + w[1][0].toLowerCase() : cap(last.slice(0, 2)));
}
const isSel = (m, j) => S.sel?.m === m.id && S.sel?.j === j.id;
const h1 = (...k) => h('h1', { tabindex: '-1', k: 'h1' }, k);
const page = (key, ...k) => h('div.pg.scr', { key: 'pg:' + key }, h('div', null, k));
const table = (heads, rows, none) => rows.length ? h('table', null, h('thead', null, h('tr', null, heads.map(x => h('th', { scope: 'col' }, x)))), h('tbody', null, rows)) : h('p.mut', null, none);
const tr = (...c) => h('tr', null, c.map(x => h('td', null, x)));
const missionLink = m => m ? lk(m.title, 'mission', () => ACT.mission(m.id)) : mut('Not in this snapshot');
const backB = () => B([ic('back'), 'Back ', h('kbd', null, 'Esc')], 'back', () => ACT.back());
const askUrl = (mid, a) => '/focus.html?' + new URLSearchParams({ mission: mid, ask: a.id, rev: a.revision, digest: a.digest });

/* ---- mission actions: values are captured when rendered, so an action means what was on screen ---- */
const act = (type, label, m, x = {}) => offers(type, m) && B(label, type, () => ACT.lifecycle(type, m.id, m.revision), { why: blocked(type, m), ...x });
const cancelB = m => offers('cancel', m) && B(m.phase === 'draft' ? 'Discard draft' : 'Cancel', 'cancel', () => ACT.dlg({ n: 'cancel', m: m.id }), { c: 'q', why: blocked('cancel', m) });
const retryB = (m, j) => offers('retry', m) && j.status === 'failed' && B(`Start attempt ${j.attempt + 1}`, 'retry', () => ACT.retry(m.id, m.revision, j.id, j.attempt), { why: blocked('retry', m, j) });
const reviewB = m => B('Review request', 'review', () => ACT.ask(m.id, m.ask), { c: 'y' });

/* ---- board ---- */
const line = (g, c, t) => [gl(g, c), h('span', null, t)];
function card(m, j) {
  const [g, c, l] = look(m, j), on = isSel(m, j), away = lost(m, j), done = laneOf(j) === 5, id = jk(m.id, j.id);
  const bold = away || ['failed', 'paused', 'stopping', 'cancelled'].includes(j.status) || (j.attempt > 1 && !done) || (done && !W.proven(j));
  return h('li.cd', { key: id, class: [away && 'lost', on && 'on', done && 'dim'].filter(Boolean).join(' '), 'data-job': j.id, 'data-status': j.status },
    h('button.c', { type: 'button', k: 'c' + id, a: 'select', on: () => ACT.sel(m.id, j.id), dbl: () => ACT.open(m.id, j.id), 'aria-pressed': String(on) },
      h('span.cf', null, tile(j.role), h('span', null, cap(j.role)), h('span.hs', null, S.mis ? hostName(W.jobHost(m, j)) : m.title), h('i', { title: j.updatedAt ? `Last report ${hm(j.updatedAt, 1)}` : null }, laneOf(j) > 1 ? ago(j.updatedAt) : '')),
      h('span.ct', null, j.title),
      h('span.cx', null, line(g, c, [bold && h('b', { class: c === 'c-run' ? '' : c }, l + '. '), W.cardLine(m, j) || (!bold && l)]))),
    j.status === 'failed' && retryB(m, j) && h('div.act', null, retryB(m, j)));
}
const askCard = m => h('li.cd.hot.ask', { key: 'ask:' + m.id },
  h('button.c', { type: 'button', k: 'ask:' + m.id, a: 'open-ask', on: () => ACT.ask(m.id, m.ask), dbl: () => ACT.ask(m.id, m.ask) },
    h('span.cs', null, gl('dia'), h('span', null, 'Needs your decision'), h('i', null, ago(m.ask.at))),
    h('span.ct', null, m.ask.action), h('span.cx', null, h('span', null, S.mis ? m.ask.summary : m.title)), h('span.mono', { title: m.ask.digest }, `r${m.ask.revision} ${W.short(m.ask.digest)}`)),
  h('div.act', null, reviewB(m)));
function board() {
  return h('div.bd', { key: 'bd' }, LANES.map(([id, name], i) => {
    const cards = [...(i === 3 ? W.inView().filter(askOpen).map(askCard) : []), ...W.laneJobs(i).map(x => card(x.m, x.j))];
    return h('section.ln', { key: id, 'data-lane': id, 'aria-label': `${name}, ${cards.length}` }, h('h2', null, name, ' ', h('i', null, cards.length)), h('ul.scr', null, cards.length ? cards : h('li.none', null, 'None')));
  }));
}

/* ---- mission header and plan ---- */
function head() {
  const m = W.mis();
  if (!m) {
    const jobs = S.snap.missions.flatMap(m => W.ENDED.includes(m.phase) ? [] : m.jobs), n = W.openAsks().length;
    return h('div.mh', { key: 'mh' }, h1('All work'), h('div.fx.grow', null, h('span', null, h('b', null, jobs.filter(j => laneOf(j) > 1 && laneOf(j) < 5).length), ' in progress'), h('span', null, n ? [h('b', null, n), n > 1 ? ' need you' : ' needs you'] : S.snap.home.readOnly ? 'Home viewer' : S.snap.home.missing?.length ? 'Some hosts are offline' : 'No mission decision waiting')));
  }
  const busy = m.jobs.filter(j => ['running','waiting','stale','stopping'].includes(j.status)).length, ask = askOpen(m), used = m.startedAt && !W.ENDED.includes(m.phase) ? W.dur(W.now() - m.startedAt) : null;
  return h('div.mh', { key: 'mh' }, h1(m.title), h('div.fx.grow', null,
    st(W.phaseLook(m)), h('span', { title: 'Occupied slots include attempts awaiting host confirmation' }, h('b', null, busy), ` of ${m.budget.agents} slots`), h('span', null, used ? [h('b', null, used), ` of ${m.budget.minutes}m`] : [h('b', null, m.budget.minutes), ' min limit']),
    h('span', null, h('b', null, W.usedRetries(m)), ` of ${m.budget.retries} retries`), h('span', { title: `Plan revision ${m.revision}, generation ${m.generation}` }, 'Plan r', h('b', null, m.revision))),
    B(offers('edit', m) ? 'Edit plan' : 'View plan', 'plan', () => ACT.plan(m.id), { c: 'q' }),
    act('refresh', 'Check now', m, { c: 'q', title: 'Ask the host for its current receipts' }), act('pause', 'Pause', m), cancelB(m), act('resume', 'Resume', m, { c: 'k' }), act('accept', 'Accept plan', m, { c: 'k' }),
    act('dispatch', `Dispatch ${W.plural(m.jobs.length, 'job')}`, m, { c: 'y' }), ask && reviewB(m),
    m.receipt && B('View receipt', 'receipt', () => ACT.dlg({ n: 'proof', p: m.receipt, t: 'Receipt' })));
}
function route(m) {
  const at = m.milestones.findIndex(x => !x.done), run = !['draft', 'accepted', ...W.ENDED].includes(m.phase), ask = askOpen(m);
  const s = m.milestones.map((x, i) => h('span.ms', { class: i === at && run ? 'now' : '' }, gl(x.done ? 'tick' : i === at && run ? (ask ? 'dia' : 'half') : 'dash', x.done ? 'c-ok' : i === at && run ? (ask ? 'c-you' : 'c-run') : 'mut'), x.title, h('span.sr', null, x.done ? ', done' : i === at && run ? ', next' : ', not reached')));
  return h('div.rt', null, s.length ? s.flatMap((x, i) => i ? [h('i'), x] : [x]) : mut('This plan has no milestones yet.'));
}
const sepr = (k, o, name) => h('div.sep', { key: 'sep' + k, class: o + (S.drag === k ? ' drag' : ''), role: 'separator', tabindex: '0', 'aria-orientation': o === 'v' ? 'vertical' : 'horizontal', 'aria-label': `Resize ${name}`, 'aria-valuenow': L[k], 'aria-valuemin': W.LIM[k][0], 'aria-valuemax': W.LIM[k][1], 'data-sep': k, k: 'sep' + k });
function plan() {
  const m = W.mis();
  if (!m) return L.planO ? S.snap.missions.filter(m => !W.ENDED.includes(m.phase)).map(m => h('div.mrow', { key: 'mr' + m.id }, h('button', { type: 'button', a: 'mission', on: () => ACT.mission(m.id) }, m.title), route(m))) : null;
  return [h('div.pb', { key: 'pb' }, route(m), B([L.planO ? 'Hide' : 'Show', ' timeline ', ic(L.planO ? 'up' : 'down')], 'timeline', () => ACT.tog('planO'), { c: 'q', 'aria-expanded': String(!!L.planO) })), L.planO ? [timeline(m), sepr('plan', 'h', 'plan')] : null];
}
const STEP = [1e4, 3e4, 6e4, 3e5, 6e5, 18e5, 36e5, 108e5, 216e5, 432e5, 864e5, 6048e5];
/** Only recorded times are drawn: reports, checks, and attempts from their start to their recorded end. */
function timeline(m) {
  const evs = W.eventsOf(m), decs = S.snap.decisions.filter(d => d.missionId === m.id), stamps = [m.createdAt, m.updatedAt, ...evs.map(e => e.at), ...m.jobs.flatMap(j => [...(j.attempts || []), ...evidence(j)].map(x => x.at))].filter(x => x != null);
  const t0 = Math.min(...stamps, W.now()), over = W.ENDED.includes(m.phase), t1 = Math.max(over ? Math.max(...stamps, t0) : W.now(), t0 + 1000), span = t1 - t0, X = t => Math.max(0, Math.min(62, (t - t0) / span * 62)).toFixed(2) + '%';
  const step = STEP.find(s => span / s <= 6) || span / 5, ax = [];
  for (let t = Math.ceil(t0 / step) * step; t < t1 - span * .06; t += step) if (t - t0 > span * .03) ax.push(h('span', { style: { left: X(t) } }, hm(t, step < 6e4)));
  const mark = (c, t, title) => h('span.sgm', { class: c, style: { left: `calc(${X(t)} - 3px)` }, title: `${hm(t, 1)} ${title}` });
  const row = (who, on, sel, marks, next, y) => [h('button.who', { type: 'button', class: sel ? 'on' : '', a: 'row', on }, who), h('div.tr', { class: sel ? 'on' : '', on }, marks, h('span.nl'), h('span.nxt', { class: y ? 'y' : '', title: next || null }, next))];
  const rows = m.jobs.flatMap(j => {
    const mine = evs.filter(e => e.jobId === j.id && e.at != null).slice(0, 60), [, , l] = look(m, j), away = lost(m, j), ends = a => a.end ?? (a.status === 'running' ? away ? hostOf(W.jobHost(m, j))?.seen ?? a.at : t1 : a.at);
    const marks = [(j.attempts || []).filter(a => a.at != null).map(a => { const e = Math.max(a.at, ends(a)); return h('span.sgm.ob', { class: a.status === 'failed' ? 'bad' : '', style: { left: X(a.at), width: `calc(${X(e)} - ${X(a.at)})` }, title: `Attempt ${a.number}, ${hm(a.at, 1)} to ${a.end ? hm(a.end, 1) : 'now'}` }); }),
      mine.map(e => mark('ev', e.at, e.text)), (j.attempts || []).filter(a => a.status === 'failed' && a.at != null).map(a => mark('bd1', ends(a), `Attempt ${a.number} failed: ${a.summary}`)), evidence(j).filter(e => e.verified && e.at != null).map(e => mark('ok', e.at, `Checked: ${e.label}`))];
    return row([tile(j.role), h('span', null, cap(j.role))], () => ACT.sel(m.id, j.id), isSel(m, j), marks, lost(m, j) ? `Unknown until ${hostName(W.jobHost(m, j))} answers` : laneOf(j) === 5 || !j.next ? l : j.next);
  });
  const ask = askOpen(m);
  rows.push(row([h('span.tile.o', null, 'You'), h('span', null, 'Decisions')], () => ask ? ACT.ask(m.id, m.ask) : ACT.go('decisions'), false, [decs.filter(d => d.at != null).map(d => mark('dm', d.at, `${cap(d.verdict)}: ${d.action}`)), ask && ask.at != null && mark('dm you', ask.at, ask.action)], ask ? `Decide revision ${ask.revision}: ${ask.action}` : decs[0] ? `${cap(decs[0].verdict)} at ${hm(decs[0].at)}` : 'Nothing to decide yet', !!ask));
  return h('div.tl', { key: 'tl' }, h('span.mut.tlk', null, 'Recorded reports'), h('div.ax', null, ax, h('span.nw', { style: { left: '62%' } }, over ? 'End' : hm(t1)), h('span', { style: { left: 'calc(62% + 11px)', transform: 'none', 'padding-left': '22px' } }, 'What happens next')), rows);
}

/* ---- inspector ---- */
const sec = (t, ...k) => [h('h3', null, t), k];
const evList = (list, none) => list.length ? h('ul', null, list.map(e => h('li', null, gl(e.verified ? 'tick' : 'ring', e.verified ? 'c-ok' : 'mut'), h('span', null, lk(e.label, 'evidence', () => ACT.dlg({ n: 'proof', p: e })), h('br'), mut(e.verified ? 'Independently checked' : 'Reported, not checked'))))) : h('p.mut', null, none);
function facts(m, j, full) {
  const away = lost(m, j), host = hostName(W.jobHost(m, j)), h0 = hostOf(W.jobHost(m, j)), ev = W.eventsOf(m, j).slice(0, full ? 12 : 5), past = W.attemptsOf(j).filter(a => a.number !== j.attempt || a.status === 'failed'), p = j.profile, saved = p && W.savedProfile(p.id);
  return [
    [sec('Goal', h('p', null, j.goal || j.title)), j.dependencies.length ? sec('Depends on', h('ul', null, j.dependencies.map(d => { const x = J(m.id, d); if (!x) return h('li.mut', null, d); const [g, c, l] = look(m, x); return h('li', null, gl(g, c), h('span', null, lk(cap(x.role), 'dep', () => ACT.sel(m.id, d)), ' ', mut(l))); }))) : null],
    sec('Observed progress', away && h('p', null, h('b', null, h0?.seen ? `Nothing newer than ${hm(h0.seen)}.` : 'No recent report.'), ' It may still be working.'), h('p', null, j.progress || mut('No progress reported.')), ev.length ? h('ul', { style: { 'margin-top': '6px' } }, ev.map(e => h('li', { key: e.id }, h('time', { title: hm(e.at, 1) }, hm(e.at)), h('span', null, e.text)))) : null),
    [sec('Blocker', h('p', null, away ? `No contact with ${host}.` : j.blocker || 'None reported')), sec('Next', h('p', null, away ? `Wait for ${host}. Nothing is started elsewhere.` : j.next || 'Nothing reported')), retryB(m, j) && h('div', { style: { 'margin-top': '9px' } }, retryB(m, j)), past.length ? sec('Attempts kept', h('ul', null, past.map(a => h('li', null, gl(a.status === 'failed' ? 'cross' : 'ring', a.status === 'failed' ? 'c-bad' : 'mut'), h('span', null, h('b', null, `Attempt ${a.number}. `), a.summary || cap(a.status), a.at != null && [' ', mut(hm(a.at))]))))) : null],
    sec('Evidence', evList(evidence(j), 'Nothing linked yet. Proof appears here when it is recorded.')),
    [sec('Usage', h('p', null, j.usage || mut('Not reported'))), p ? sec('Profile', h('p', null, [p.provider, p.model, p.reasoning].filter(Boolean).join(', ') || 'Not set', h('br'), mut(`${W.PERMS.find(x => x[0] === p.permission)?.[1] || p.permission}, on ${host}`)), h('p', null, saved ? lk(p.name || saved.name, 'profile', () => ACT.profile(saved.id)) : p.name || mut('Not a saved profile'), saved && !W.sameProfile(saved, p) ? mut(', edited for this mission') : null), h('p.mut', null, p.tools.length ? `Tools: ${p.tools.join(', ')}` : 'No tools')) : sec('Profile', h('p.mut', null, 'No agent is attached.'))],
  ];
}
function dock() {
  const m = S.sel && M(S.sel.m), j = m && J(m.id, S.sel.j); if (!j) return null;
  const o = L.dockO, bar = h('div.dh', { key: 'dh' }, tile(j.role), h('h2', null, `${cap(j.role)}: ${j.title}`), st(look(m, j)), !o && h('span.mut.clip', null, W.cardLine(m, j)), h('span.grow'), h('span.mono.mut', null, `${m.taskId ? m.taskId + ' / ' : ''}${j.id}`), B([ic('chat'), 'Open conversation'], 'open', () => ACT.open(m.id, j.id)), ib(o ? 'down' : 'up', o ? 'Collapse detail' : 'Expand detail', 'dock', () => ACT.tog('dockO'), { 'aria-expanded': String(!!o) }));
  return o ? [sepr('dock', 'h', 'detail'), h('section.dk', { key: 'dk', 'aria-label': 'Detail' }, bar, h('div.dg.fc.scr', { key: 'dg' + jk(m.id, j.id) }, facts(m, j).map(x => h('section', null, x))))] : h('section.dkc', { key: 'dkc', 'aria-label': 'Detail, collapsed' }, bar);
}

/* ---- conversation ---- */
function chat() {
  const { m: mid, j: jid } = S.view, m = M(mid), j = J(mid, jid);
  if (!j) return missing('This conversation is no longer in the snapshot.');
  const key = jk(mid, jid), c = S.chat.key === key ? S.chat : {}, msgs = (c.messages || []).map((x, i) => [x, i]).sort((a, b) => (a[0].at ?? 0) - (b[0].at ?? 0) || a[1] - b[1]), d = S.drafts[key], moved = d?.text && d.attempt !== j.attempt, why = blocked('message', m, j), away = lost(m, j), url = c.url || j.threadUrl;
  return [
    h('div.dh.ch', { key: 'chh' }, backB(), tile(j.role), h('h2', { tabindex: '-1', k: 'h1' }, `${cap(j.role)}: ${j.title}`), st(look(m, j)), h('span.grow'), j.attempt > 1 && mut(`Attempt ${j.attempt}`), retryB(m, j), thread([ic('out'), 'Open in T3 Code'], url)),
    h('div.cv', { key: 'cv' + key },
      h('nav.wl.scr', { 'aria-label': 'Workers in this mission' }, m.jobs.map(x => { const [g, cl, l] = look(m, x); return h('button.ni', { type: 'button', a: 'worker', on: () => ACT.open(m.id, x.id), 'aria-current': x === j ? 'page' : 'false' }, gl(g, cl), h('span', null, cap(x.role), h('small', null, l))); })),
      h('section.lg', { 'aria-label': 'Conversation' },
        away && h('div.pad', { key: 'away' }, note('', 'gap', h('b', null, `${hostName(W.jobHost(m, j))} is not reporting. `), 'This conversation may be behind.')),
        c.error && h('div.pad', { key: 'cerr' }, note('bad', 'cross', h('b', null, 'The conversation could not be refreshed. '), c.error)),
        h('ol.log.scr', { key: 'log', role: 'log', 'aria-label': 'Messages', tabindex: '0' }, msgs.length ? msgs.map(([x]) => h('li', null, h('time', { title: hm(x.at, 1) }, x.at == null ? '' : hm(x.at)), h('div', { class: /^(you|human|user)\b/i.test(x.who) ? 'me' : '' }, h('b', null, x.who), h('p', null, x.text)))) : h('li', null, h('time'), h('p.mut', null, c.messages ? 'No messages yet.' : c.error ? 'Nothing has been loaded.' : 'Loading the conversation\u2026'))),
        !W.isPilot() ? h('p.mut.pad', null, 'Read-only thread. Open in T3 Code to reply or manage permissions.') : h('div.cmp', { key: 'cmp' }, h('div', null, h('label.lab', { for: 'msg' }, W.isPilot() ? `Note for ${cap(j.role)}` : `Message ${cap(j.role)}`), h('div.row', { style: { 'align-items': 'flex-end' } },
          h('textarea', { id: 'msg', rows: '2', k: 'msg', value: d?.text || '', input: v => ACT.draft(key, v, j.attempt), 'data-send': 'send' }), B(W.isPilot() ? 'Save note' : 'Send', 'send', () => ACT.send(m.id, j.id), { c: 'k', why: why || (moved ? 'Confirm the new attempt first.' : !d?.text.trim() ? 'Write a message first.' : '') })),
          moved ? h('p.c-bad.row.gap', { role: 'alert' }, `Attempt ${j.attempt} started after you began writing.`, lk(`Send this to attempt ${j.attempt} instead`, 'rebind', () => ACT.rebind(key, j.attempt))) : h('p.mut.gap', null, why || (W.isPilot() ? 'Saved as a note on this attempt. Pilot fixtures cannot reply. It never counts as an approval. Ctrl+Enter saves.' : 'Messages steer the worker. They never count as an approval. Ctrl+Enter sends.'))))),
      h('aside.fr.fc.scr', { 'aria-label': 'Job facts' }, facts(m, j, 1).map(x => h('section', null, x)))),
  ];
}
const missing = t => page('gone', h1('Not available'), h('p.lede', null, t), backB());

/* ---- exact request ---- */
const STATE = { open: 'Open', approved: 'Approved', rejected: 'Rejected', changes: 'Changes requested', superseded: 'Out of date', closed: 'Closed', gone: 'Not available' };
function changeView(t) {
  const s = W.lines(t); if (!s) return h('p.mut', null, 'No change description was supplied.');
  return h('div.diff', null, s.split('\n').map(x => h('div', { class: /^\+/.test(x) ? 'a' : /^-/.test(x) ? 'd' : 'p' }, x || ' ')));
}
function askPage() {
  const v = S.view, a = v.ask, { st: state, m, cur, dec } = W.askState(v), nk = JSON.stringify([v.m, a.id, a.revision, a.digest]), other = cur && !W.sameAsk(cur, a), full = a.action != null;
  const live = state === 'open', why = m ? blocked('decide', m) : 'Not available.', noteText = S.notes[nk] || '', ok = (a.evidence || []).filter(e => e.verified), weak = (a.evidence || []).filter(e => !e.verified), rem = live ? cur.remindAt : null;
  const say = verdict => ACT.decide({ missionId: v.m, askId: a.id, revision: a.revision, digest: a.digest, verdict, note: noteText.trim() }, nk);
  const openCur = other && B(`Open revision ${cur.revision}`, 'current', () => ACT.ask(v.m, cur), { c: 'k' });
  return page('ask' + nk, h('div.row.top', null, backB(), mut(`Request ${a.id}, revision ${a.revision}. ${m?.title || ''}`)),
    state === 'superseded' || state === 'gone' || state === 'closed' ? h('div.note.bad', { role: 'alert' }, gl('stop', 'c-bad'), h('span.grow', null, h('b', null, state === 'closed' ? 'This mission no longer accepts a decision.' : 'This request is out of date and cannot be decided.'), h('br'), other ? `The live request is revision ${cur.revision}, digest ${W.short(cur.digest)}.` : 'There is no matching live request.'), openCur)
      : state === 'approved' ? note('ok', 'tick', h('b', null, `Approved${dec ? ' at ' + hm(dec.at) : ''}. `), m.receipt ? m.receipt.digest === a.digest ? 'The receipt has the same digest you approved.' : `The receipt has digest ${W.short(m.receipt.digest)}, which differs from this request.` : 'The action is finished only when a receipt is recorded.', dec?.note && [h('br'), dec.note], ' ', m.receipt && lk('View receipt', 'receipt', () => ACT.dlg({ n: 'proof', p: m.receipt, t: 'Receipt' })))
        : live ? null : note('', state === 'rejected' ? 'stop' : 'rst', h('b', null, `${STATE[state] || cap(state)}${dec ? ' at ' + hm(dec.at) : ''}. `), dec?.note || '', openCur),
    h1(full ? a.action : `Request ${a.id}, revision ${a.revision}`), h('p.lede', null, full ? a.summary : 'Only the reference for this request was in the link. Its content is not in the current snapshot.'),
    h('div.two', null,
      h('div', null, full && h('div.blk', null, h('h2', null, 'What changes'), changeView(a.change)),
        full && h('div.blk', null, h('h2', null, 'Evidence'), !ok.length && note('bad', 'gap', h('b', null, 'No independently checked evidence is attached to this request.')),
          table(['Check', 'Result', 'Digest', ''], (a.evidence || []).map(e => tr(lk(e.label, 'evidence', () => ACT.dlg({ n: 'proof', p: e })), h('span.pre', null, e.text), [h('span.mono', { title: e.digest }, W.short(e.digest) || 'none'), e.digest && e.digest === a.digest && [h('br'), mut('Same as this request')]], h('span.st', null, gl(e.verified ? 'tick' : 'ring', e.verified ? 'c-ok' : 'mut'), e.verified ? 'Checked' : 'Reported'))), 'Nothing is attached.'))),
      h('div', null, h('div.dec', { class: live ? 'live' : '' }, h('h2', null, live ? 'Your decision' : 'The request'),
        h('dl.kv', null, [['Revision', h('b', null, a.revision)], ['Digest', h('span.mono', null, a.digest)], ['Action', a.action || 'Not in this snapshot'], ['Mission', m ? missionLink(m) : v.m], ['Sent', hm(a.at)], ['State', STATE[state] || cap(state)]].map(([t, d]) => [h('dt', null, t), h('dd', null, d)])),
        live ? [h('label.lab', { for: 'note' }, 'Note ', mut('(required when asking for changes)')), h('textarea', { id: 'note', rows: '2', k: 'note', value: noteText, input: x => { S.notes[nk] = x; } }),
          h('div.row.wrap.gap2', null, B(`Approve revision ${a.revision}`, 'approve', () => say('approved'), { c: 'y big', why }), B('Ask for changes', 'changes', () => say('changes'), { c: 'big', why: why || (noteText.trim() ? '' : 'Say what should change in the note.') }), B('Reject', 'reject', () => say('rejected'), { c: 'big', why })),
          h('p.mut.gap', null, why || 'This applies once, to this revision and digest only.')] : h('p.mut', null, 'No verdict is available on this revision.')),
        live && h('div.blk.gap2', null, h('h2', null, 'Remind me'), rem != null && h('p', null, h('b', null, rem <= W.now() ? `Due since ${hm(rem)}.` : `Set for ${hm(rem)}.`)), h('div.row.wrap.gap', null,
          B('In 1 hour', 'remind-hour', () => ACT.remind(v.m, a, W.now() + 36e5), { why }), B('Tomorrow, 09:00', 'remind-tomorrow', () => { const d = new Date(W.now()); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); ACT.remind(v.m, a, d.getTime()); }, { why }), rem != null && B('Clear', 'remind-clear', () => ACT.remind(v.m, a, null), { c: 'q', why })), h('p.mut.gap', null, 'The request stays open. Reminders appear here and under the bell, not as desktop notifications.')),
        weak.length ? h('div.blk.gap2', null, h('h2', null, 'Not independently checked'), h('ul.ck', null, weak.map(e => h('li', null, gl('ring', 'mut'), h('span', null, e.label))))) : null,
        h('div.row.wrap', null, full && live && h('a.b', { href: askUrl(v.m, a), a: 'focus' }, ic('phone'), 'Open in Focus')),
        live && W.isPilot() && h('div.quiet', null, h('p.mut', null, 'Pilot test: replace this candidate on purpose, to prove that this revision can no longer be approved.'), h('div.gap', null, B('Supersede this candidate', 'revise', () => ACT.lifecycle('revise', m.id, m.revision), { why: blocked('revise', m) }))))));
}

/* ---- composer ---- */
const field = (label, hint, el) => h('label.fld', null, h('span', null, label, hint && [' ', h('small', null, hint)]), el);
const problems = (e, t) => e.length ? note('bad', 'cross', t && h('b', null, t + ' '), e.map((x, i) => [i ? h('br') : null, x])) : null;
function newPage() {
  const c = S.comps.new ||= W.newMission(), fix = c.kind === 'fix', tasks = S.snap.home.tasks, need = !W.isPilot(), free = !need || tasks.some(t => t.id === c.taskId && W.taskFree(t)), up = (k, v) => { c[k] = v; };
  const e = [need && !free && 'Choose an open Home task without an active mission.', !c.goal.trim() && 'Describe the goal.', !c.criteria.trim() && 'Say how the result will be checked.', !c.host && 'Choose a machine.'].filter(Boolean);
  return page('new', h('div.nar', null, h1(fix ? 'Start a small fix' : 'Start from a goal'), h('p.lede', null, fix ? 'One worker makes the change, then an independent check. You see the plan before anything starts.' : 'Say what better looks like. You get a draft plan with a team and limits that you can edit. Nothing starts until you accept it and dispatch.'),
    h('fieldset.fld', null, h('legend.lab', null, 'Shape'), h('div.op', null, [['ensemble', 'Ensemble, several independent workers'], ['fix', 'Small fix, one worker and a check']].map(([v, t]) => h('label', null, h('input', { type: 'radio', name: 'kind', value: v, k: 'kind' + v, checked: c.kind === v, input: () => W.changeShape(c, v) }), t)))),
    tasks.length || need ? field('Home task', need ? null : 'Optional in the pilot', h('select', { k: 'taskId', value: c.taskId, input: v => { up('taskId', v); if (S.snap.home.sample && v) W.changeShape(c, v === 'T2' ? 'fix' : 'ensemble'); } }, h('option', { value: '' }, need ? 'Choose a task' : 'None'), tasks.map(t => h('option', { value: t.id, disabled: !W.taskFree(t) }, `${t.id}: ${t.title} (${t.state})`)))) : null,
    field(fix ? 'What needs fixing?' : 'Goal', null, h('textarea', { rows: '3', k: 'goal', value: c.goal, input: v => up('goal', v) })), field('Done when', 'One check per line', h('textarea', { rows: '3', k: 'criteria', value: c.criteria, input: v => up('criteria', v) })),
    field('Machine', null, h('select', { k: 'host', value: c.host, input: v => up('host', v) }, h('option', { value: '' }, 'Choose a machine'), S.snap.hosts.map(x => h('option', { value: x.id, disabled: x.status === 'unconfigured' }, `${x.name}, ${x.status}`)))),
    W.isPilot() && h('p.mut.blk', null, 'Pilot only. Editing this brief changes the plan text. The fixed examples always test changelog rules or invoice dates. No AI calls or project changes.'),
    c.tried && problems(e), h('div.row', null, B('Prepare a draft plan', 'propose', () => { c.tried = true; e.length ? ACT.draw('goal') : ACT.propose(c); }, { c: 'k big', why: blocked('propose') }), B('Cancel', 'leave', () => ACT.back(), { c: 'q big' }))));
}
const profLine = p => [`${[p.provider || 'no provider', p.model || 'no model', p.reasoning && p.reasoning + ' reasoning'].filter(Boolean).join(', ')}, on ${hostName(p.host)}`];
function planPage() {
  const m = M(S.view.m); if (!m) return missing('This mission is no longer in the snapshot.');
  const c = W.comp(m), dirty = W.planDirty(c), stale = c.rev !== m.revision, can = offers('edit', m), e = can ? W.planProblems(m, c) : [], fix = m.kind === 'fix', by = Object.fromEntries(m.jobs.map(j => [j.id, j]));
  const why = blocked('edit', m) || (stale ? 'This plan changed while you were editing.' : e[0]) || '', num = ([k, t, min, max]) => field(t, `${min} to ${max}`, h('input', { type: 'number', min, max, step: '1', k: 'b' + k, value: c.budget[k], input: v => { c.budget[k] = v; } }));
  return [page('plan' + m.id, h('div.row.top', null, backB(), st(W.phaseLook(m)), mut(`${m.taskId ? m.taskId + '. ' : ''}${cap(m.kind)} on ${hostName(m.host)}`)), h1(`Plan, revision ${m.revision}`),
    h('p.lede', null, m.phase === 'accepted' ? 'You accepted this revision. Dispatch is a separate step. Saving an edit creates a new draft that needs fresh acceptance.' : can ? 'Edit anything, then accept the exact revision you want. Accepting does not start work.' : 'This plan is fixed while the mission is in this state.'),
    stale && note('bad', 'stop', h('b', null, `This plan is now at revision ${m.revision}. `), `Your edits were made to revision ${c.rev} and cannot be saved over it. `, lk('Load the current plan', 'reload-plan', () => { delete S.comps[m.id]; ACT.draw(); })),
    h('div.flow', null, W.levels(m.jobs).map((g, i) => [i ? h('i') : null, h('div', null, h('b', null, g.length > 2 ? W.plural(g.length, 'job') : g.map(j => cap(j.role)).join(', ')), h('small', null, i ? 'After ' + [...new Set(g.flatMap(j => j.dependencies))].map(d => cap(by[d]?.role || d)).slice(0, 3).join(', ') : g.length > 1 ? 'First, in parallel' : 'First'))])),
    h('fieldset', { disabled: !can }, h('div.two', null,
      h('div', null, h('h2', null, 'Team'), m.jobs.map(j => { const p = c.profiles[j.id] ||= W.copyProfile(j.profile), er = can ? W.profileProblems(p) : [], sv = W.savedProfile(p.id), own = !sv || !W.sameProfile(sv, p);
        return h('div.tm', { key: j.id }, tile(j.role), h('div', null, h('b', null, cap(j.role)), h('p', null, j.title), h('p.mut', null, profLine(p), own && sv ? ' (this mission only)' : ''), er.map(x => h('p.c-bad', null, x))),
          h('div.stack', null, h('select', { 'aria-label': `Profile for ${cap(j.role)}`, k: 'sel' + j.id, value: own ? '' : p.id, input: v => { const x = W.savedProfile(v); if (x) c.profiles[j.id] = W.copyProfile(x); } }, own && h('option', { value: '' }, p.name ? `${p.name}, edited` : 'Custom'), W.profileList().map(x => h('option', { value: x.id }, x.name))), can && B('Edit profile', 'edit-profile', () => ACT.jobProfile(m.id, j.id), { k: 'ep' + j.id }))); })),
      h('div', null, field('Goal', null, h('textarea', { rows: '3', k: 'goal', value: c.goal, input: v => { c.goal = v; } })), field('Done when', null, h('textarea', { rows: '4', k: 'criteria', value: c.criteria, input: v => { c.criteria = v; } })),
        h('h2', null, 'Limits'), h('div.sg2', null, W.BUDGET.map(num)), h('p', null, h('b', null, 'Estimate '), m.estimate || 'Not supplied', dirty && mut(' For the saved revision.')), h('p.mut.gap', null, 'If a limit is reached, work stops. No other model or machine is substituted.'),
        h('h2.gap2', null, 'Milestones'), h('ul.ck', null, m.milestones.map(x => h('li', null, gl(x.done ? 'tick' : 'dash', x.done ? 'c-ok' : 'mut'), h('span', null, x.title)))))))),
    h('div.foot', { key: 'foot' }, dirty ? [B('Save as a new draft', 'save-plan', () => ACT.savePlan(m.id), { c: 'k big', why }), B('Discard edits', 'discard', () => { delete S.comps[m.id]; ACT.draw(); }, { c: 'q big' })]
      : [m.phase === 'draft' && fix && B('Accept & dispatch fix', 'accept-dispatch', () => ACT.acceptDispatch(m.id, m.revision), { c: 'y big', why: blocked('accept', m) || e[0] || '' }), act('accept', fix ? 'Accept only' : 'Accept plan', m, { c: fix ? 'big' : 'k big', why: blocked('accept', m) || e[0] || '' }), act('dispatch', `Dispatch ${W.plural(m.jobs.length, 'job')}`, m, { c: 'y big' }), B('Open the board', 'board', () => ACT.mission(m.id), { c: 'q big' })],
      h('span', { class: e.length || stale ? 'c-bad' : 'mut', role: 'status' }, stale ? 'Load the current plan first.' : e.length ? e[0] + (e.length > 1 ? ` And ${e.length - 1} more.` : '') : dirty ? 'Not saved yet.' : m.phase === 'draft' ? 'Accepting fixes this revision.' : m.phase === 'accepted' ? blocked('dispatch', m) || 'Ready to dispatch.' : ''))];
}

/* ---- profiles ---- */
function profileForm(p) {
  const x = hostOf(p.host), pr = W.provOf(p), list = (a, v) => v && !a.includes(v) ? [...a, v] : a;
  const radios = (name, opts, no = () => '') => h('div.op', { role: 'radiogroup', 'aria-label': cap(name) }, opts.length ? opts.map(([v, t]) => { const n = no(v); return h('label', { key: name + v, class: n ? 'no' : '' }, h('input', { type: 'radio', name: 'p-' + name, value: v, k: name + v, checked: p[name] === v, disabled: name === 'permission' && !!n && p[name] !== v, input: () => { p[name] = v; } }), t, n && [' ', h('small', null, n)]); }) : mut('None reported by this machine.'));
  const checks = (name, opts, no = () => '') => h('div.op', null, opts.length ? opts.map(([v, t]) => { const n = no(v), on = p[name].includes(v); return h('label', { key: name + v, class: n ? 'no' : '' }, h('input', { type: 'checkbox', value: v, k: name + v, checked: on, disabled: !!n && !on, input: (_, c) => { p[name] = c ? [...p[name].filter(z => z !== v), v] : p[name].filter(z => z !== v); } }), t, n && [' ', h('small', null, n)]); }) : mut('None available.'));
  const row = (t, hint, el) => h('div.fld', null, h('span', null, t, hint && [' ', h('small', null, hint)]), el), same = a => a.map(v => [v, v]), e = W.profileProblems(p), ro = W.isPilot() ? 'not in the pilot' : '';
  return [field('Name', null, h('input', { type: 'text', k: 'pname', value: p.name, input: v => { p.name = v; } })),
    row('Machine', null, radios('host', S.snap.hosts.map(z => [z.id, z.name]), v => { const s = hostOf(v)?.status; return s === 'online' ? '' : s; })),
    row('Provider', null, radios('provider', same(list((x?.providers || []).map(z => z.id), p.provider)), v => x?.providers.some(z => z.id === v) ? '' : 'not on this machine')),
    row('Model', null, radios('model', same(list(pr?.models || [], p.model)), v => pr?.models.includes(v) ? '' : 'not offered here')),
    row('Reasoning', null, radios('reasoning', same(list(pr?.reasoning || [], p.reasoning)), v => pr?.reasoning.includes(v) ? '' : 'not offered here')),
    row('Permission', null, radios('permission', W.PERMS, v => v === 'workspace' ? ro : '')), row('Tools', null, checks('tools', W.TOOLS, v => v === 'edit' ? ro : '')),
    row('Skills', 'Vetted skills only', checks('skills', same([...new Set([...S.snap.skills, ...p.skills])]), v => S.snap.skills.includes(v) ? '' : 'not vetted')),
    h('p.mut.blk', null, 'Fallback: none. If a choice is unavailable, work stops and nothing is substituted.'), problems(e)];
}
function profilesPage() {
  const list = W.profileList(), e = S.pe && !S.pe.job ? S.pe : (S.pe = ACT.editProfile(list[0]?.id || '')), p = e.p, saved = W.savedProfile(e.id), dirty = JSON.stringify(p) !== e.base, moved = saved && JSON.stringify(W.copyProfile(saved)) !== e.base, bad = W.profileProblems(p).filter(x => !W.hostProblem(p.host) || x !== W.hostProblem(p.host));
  const why = blocked('profile') || (!p.name.trim() ? 'Name this profile.' : bad[0]) || '', use = S.snap.missions.flatMap(m => m.jobs.filter(j => j.profile?.id === e.id && e.id && laneOf(j) > 1 && laneOf(j) < 5)).length;
  return h('div.ls', { key: 'profiles' }, h('nav.scr', { 'aria-label': 'Profiles' }, h('h2.lsh', null, 'Profiles'), list.map(x => h('button.ni', { type: 'button', key: x.id, a: 'pick-profile', on: () => ACT.pick(x.id), 'aria-current': x.id === e.id ? 'page' : 'false' }, h('span', null, x.name, h('br'), mut(`${x.provider}, ${x.model}`)))), h('div.gap', null, B([ic('plus'), 'New profile'], 'new-profile', () => ACT.pick(''), { c: 'q' }))),
    h('div.col', null, page('prof' + e.id, h('div.nar', null, h1(e.id ? saved?.name || p.name : 'New profile'), h('p.lede', null, e.id ? (use ? `${W.plural(use, 'active job')} started from this profile and keep their own settings. ` : '') + 'Changes apply to later plans.' : 'Saving a profile never starts work or grants access.'), moved && note('bad', 'stop', h('b', null, 'This profile changed after you opened it. '), lk('Load the saved version', 'reload-profile', () => ACT.pick(e.id, 1))), profileForm(p))),
      h('div.foot', null, B(e.id ? 'Save profile' : 'Create profile', 'save-profile', () => ACT.saveProfile(p), { c: 'k big', why: why || (moved ? 'Load the saved version first.' : dirty || !e.id ? '' : 'No changes to save.') }), e.id && B('Save as a new profile', 'copy-profile', () => ACT.saveProfile({ ...p, id: '' }), { c: 'big', why: why || (dirty ? '' : 'Change something first.') }), dirty && B('Discard changes', 'discard-profile', () => ACT.pick(e.id, 1), { c: 'q big' }), h('span', { class: dirty && why ? 'c-bad' : 'mut' }, dirty ? why || 'Not saved yet' : 'No changes'))));
}

/* ---- other places ---- */
function liveBoard(o) {
  const online = o.connected && !S.error;
  const lanes = [['open','Backlog'],['claimed','In progress'],['asks','Needs you'],['parked','Parked'],['done','Done · 3 days']];
  return [
    h('div.mh', { key: 'live-head' }, h1('Home board'), h('span.grow.mut', null,
      o.checkedAt ? (online ? 'Checked ' : 'Last known tasks · ') + hm(o.checkedAt, 1) : 'Waiting for Home'),
      online && ext('Open Home', o.url)),
    h('div.bd.liveboard', { key: 'live-board' }, lanes.map(([id, name]) => {
      const asks = id === 'asks', unknown = !online && (asks || !o.checkedAt);
      const items = asks ? (online ? o.asks : []) : o.tasks.filter(x => x.state === id);
      return h('section.ln', { key: id, 'aria-label': name },
        h('h2', null, name, ' ', h('i', null, unknown ? '—' : items.length)),
        h('ul.scr', null, items.length ? items.map(x => {
          const expanded = S.liveTask === x.id;
          return h('li.cd', { key: id + x.id }, asks ?
            ext([h('span.cs', null, 'Request ', x.id), h('span.ct', null, x.title), h('span.cx', null, 'Review in Home ↗')], o.url + '/#ask-' + x.id, 'native') :
            h('button.c', { type:'button', k:'task-'+x.id, 'aria-expanded': String(expanded),
              on: () => { S.liveTask = expanded ? null : x.id; ACT.draw(); } },
              h('span.cf', null, h('b.mono',null,x.id), h('span.hs',null,x.owner || 'Unassigned'), h('i',null,hm(x.updatedAt))),
              h('span.ct',null,x.title),
              expanded ? h('span.pre.mut',null,x.note || 'No notes yet.') : x.note && h('span.cx',null,h('span',null,x.note))));
        }) : h('li.none', null, unknown ? 'Unavailable' : 'None')));
    }))
  ];
}

function homePage() {
  const o = S.snap.home;
  if (o.live) return liveBoard(o);
  const tabs = [['tasks', `Tasks ${o.tasks.length}`], ['missions', `Missions ${S.snap.missions.length}`], ['asks', o.tasksOnly ? 'Requests unavailable' : `Requests ${o.asks.length}`], ['history', 'Run history'], ['activity', 'Activity']], t = S.tab;
  const body = {
    tasks: () => table(['Task', 'Title', 'State', 'Owner', 'Note', 'Mission'], o.tasks.map(x => { const ms = S.snap.missions.filter(m => m.taskId === x.id); return tr(h('span.mono', null, x.id), h('b', null, x.title), cap(x.state), x.owner, x.note, o.readOnly ? '—' : ms.length ? ms.map((m, i) => [i ? h('br') : null, missionLink(m)]) : B('Plan a mission', 'plan-task', () => ACT.compose('ensemble', x), { why: S.error ? 'Disconnected.' : W.taskFree(x) ? '' : `This task is ${x.state}.` })); }), o.connected ? 'Home has no tasks to show.' : 'No Home tasks are loaded.'),
    missions: () => table(['Mission', 'Task', 'Project', 'Kind', 'State', 'Machine', 'Updated'], S.snap.missions.map(m => tr(missionLink(m), h('span.mono', null, m.taskId || ''), m.project, cap(m.kind), st(W.phaseLook(m)), hostName(m.host), hm(m.updatedAt))), 'No missions yet.'),
    asks: () => table(['Request', 'Title', ''], o.asks.map(x => tr(h('span.mono', null, x.id), h('b', null, x.title), o.url ? ext('Open in Home', o.url+'/#ask-'+x.id, 'lk') : 'Decide in Home')), o.tasksOnly ? 'Open requests are only available in Home.' : 'No Home requests are loaded.'),
    history: () => table(['Mission', 'Worker', 'Attempt', 'Result', 'When', ''], S.snap.missions.flatMap(m => m.jobs.flatMap(j => W.attemptsOf(j).reverse().map(a => tr(missionLink(m), cap(j.role), a.number, [h('b', null, cap(a.status)), a.summary && [h('br'), a.summary]], hm(a.at), lk('Conversation', 'open', () => ACT.open(m.id, j.id)))))), 'Nothing has run yet.'),
    activity: () => [table(['When', 'Mission', 'Worker', 'Report'], S.snap.events.slice(0, 200).map(e => tr(h('span', { title: hm(e.at, 1) }, hm(e.at)), missionLink(M(e.missionId)), cap(J(e.missionId, e.jobId)?.role || ''), e.text)), 'Nothing has been reported yet.'), S.snap.events.length > 200 && h('p.mut.gap', null, `Showing the newest 200 of ${S.snap.events.length}.`)],
  }[t]();
  return page('home', h1('Home OS'), h('p.lede', null, 'Home holds the shared board and decisions. Missions here refer to those records.'),
    o.readOnly && note('', 'gap', 'Read-only view. Open a request in Home to decide it. Decide in Home.'),
    o.capturedAt && note('', 'gap', (o.tasksOnly ? 'Tasks only. Requests are unavailable. Relay captured ' : 'Snapshot opened ') + new Date(o.capturedAt).toLocaleString() + ' · ' + o.source + '. Reopen to refresh.'),
    o.sample && note('', 'gap', 'Fictional sample tasks. Plans and evidence stay in the sample profile.'),
    !o.sample && !o.connected && note(!W.isPilot() && o.error ? 'bad' : '', 'gap', h('b', null, 'Not connected to Home. '), W.isPilot() ? 'The pilot is an isolated lab, so nothing here reads or changes your Home board.' : o.error || 'Tasks and requests may be missing or old.'),
    h('div.row.blk', null, h('div.tabs', null, tabs.map(([k, l]) => h('button', { type: 'button', a: 'tab-' + k, k: 'tab-' + k, on: () => ACT.tab(k), 'aria-pressed': String(t === k) }, l))), h('span.grow'), ext([ic('out'), 'Open Home'], o.url)), h('div', { key: 'tab' + t }, body));
}
function decisionsPage() {
  return page('decisions', h1('Decisions'), h('p.lede', null, 'What you decided, when, and the exact revision it covered.'),
    W.openAsks().map(m => h('div.dec.live.row.blk', { key: m.id }, h('span.grow', null, h('b', null, m.ask.action), h('br'), mut(`${m.title}. Revision ${m.ask.revision}, sent ${hm(m.ask.at)}.`)), reviewB(m))),
    table(['When', 'Decision', 'Action', 'Revision', 'Note', 'Mission'], S.snap.decisions.map(d => tr(hm(d.at), h('b', null, cap(d.verdict)), d.action, [`r${d.revision}`, h('br'), h('span.mono.mut', { title: d.digest }, W.short(d.digest))], d.note, missionLink(M(d.missionId)))), 'No decisions have been recorded.'));
}
const HS = { online: ['tick', 'c-ok', 'Online'], stale: ['gap', '', 'Quiet'], offline: ['gap', '', 'No contact'], unconfigured: ['dash', 'mut', 'Not set up'] };
const hs = s => HS[s] || ['ring', '', cap(s)];
function machinesPage() {
  return page('machines', h1('Machines'), h('p.lede', null, 'These machines run the work. If one goes quiet, its workers stay where they are.'),
    table(['Machine', 'Contact', 'Last heard', 'Can run', 'Working there now'], S.snap.hosts.map(x => { const w = S.snap.missions.flatMap(m => W.ENDED.includes(m.phase) ? [] : m.jobs.filter(j => W.jobHost(m, j) === x.id && laneOf(j) > 1 && laneOf(j) < 5).map(j => [m, j]));
      return tr([h('b', null, x.name), x.note && [h('br'), mut(x.note)]], st(hs(x.status)), x.seen == null ? mut('Never') : `${hm(x.seen)}${ago(x.seen) === 'now' ? '' : ', ' + ago(x.seen) + ' ago'}`, x.providers.length ? x.providers.map((p, i) => [i ? h('br') : null, h('b', null, p.id), mut(' ' + p.models.join(', '))]) : mut('No provider reported'), w.length ? [w.map(([m, j], i) => [i ? ', ' : null, lk(cap(j.role), 'goto', () => ACT.goto(m.id, j.id))]), x.status !== 'online' && [h('br'), mut('As last observed')]] : mut('None')); }), 'No machines are configured.'));
}
function glossaryPage() {
  const q = S.gq.trim().toLowerCase(), list = S.snap.glossary.filter(g => [g.term, g.definition, ...g.aliases].join(' ').toLowerCase().includes(q));
  return page('glossary', h1('Glossary'), h('p.lede', null, 'The shared vocabulary for you and every agent.'), h('div.nar.blk', null, field('Find a term', null, h('input', { type: 'text', k: 'gq', value: S.gq, input: v => { S.gq = v; } }))),
    list.length ? h('dl.gls', null, list.map(g => [h('dt', null, g.term), h('dd', null, g.definition, g.aliases.length ? [h('br'), mut('Also: ' + g.aliases.join(', '))] : null)])) : h('p.mut', null, q ? 'No term matches.' : 'The glossary is empty.'));
}

/* ---- shell ---- */
function nav() {
  const v = S.view.n, o = L.navO, n = W.openAsks().length;
  const I = (g, l, a, on, cur, c) => h('button.ni', { type: 'button', key: 'n' + a, a: 'nav-' + a, on, 'aria-current': cur ? 'page' : 'false', title: o ? null : l, 'aria-label': o ? null : l }, ic(g), o && h('span', null, l), o && c ? h('i', null, c) : null);
  const folders=S.snap.desktop && I('prof','Workspaces','workspaces',()=>ACT.go('workspaces'),v==='workspaces');
  if (S.snap.home.live) {
    const home = S.snap.home, up = home.connected && !S.error;
    const items = [I('board','Home board','home',()=>ACT.go('home'),v==='home'||v==='board'),
      folders, S.snap.experiments && I('deci','Experiments','experiments',()=>ACT.go('experiments'),v==='experiments'), I('book','Glossary','glossary',()=>ACT.go('glossary'),v==='glossary')];
    if (!o) return h('nav.nav.rail.scr',{key:'rail','aria-label':'Main',style:{width:'44px'}},items);
    return [h('nav.nav.scr',{key:'nav','aria-label':'Main'},items,h('h2',null,'Requests'),
      up && home.asks.length ? home.asks.map(a=>ext(a.title,home.url+'/#ask-'+a.id,'ni')) :
      h('p.pj',null,up?'No open requests':'Unavailable')),sepr('nav','v','navigation')];
  }
  const places = [['home', 'Home OS', 'home'], ['deci', 'Decisions', 'decisions', n ? `${n} open` : ''], ['prof', 'Profiles', 'profiles'], ['mach', 'Machines', 'machines'], ['book', 'Glossary', 'glossary']].map(([g, l, a, c]) => I(g, l, a, () => ACT.go(a), v === a || (a === 'decisions' && v === 'ask'), c));
  if(folders)places.unshift(folders);
  const all = I('board', 'All work', 'all', () => ACT.mission(''), v === 'board' && !S.mis, S.snap.missions.flatMap(m => W.ENDED.includes(m.phase) ? [] : m.jobs).filter(j => laneOf(j) < 5).length), cur = m => ['board', 'chat', 'plan'].includes(v) && S.mis === m.id;
  const mi = m => { const [g, c, l] = W.phaseLook(m); return h('button.ni', { type: 'button', key: 'm' + m.id, class: o ? 'sub' : '', a: 'mission', on: () => ACT.mission(m.id), 'aria-current': cur(m) ? 'page' : 'false', title: `${m.title}. ${l}`, 'aria-label': `${m.title}. ${l}` }, gl(g, c, o ? 'gl' : 'ic'), o && h('span', null, m.title)); };
  if (!o) return h('nav.nav.rail.scr', { key: 'rail', 'aria-label': 'Main', style: { width: '44px' } }, all, S.snap.missions.map(mi), h('span.gapv'), places);
  const projects = [...new Set(S.snap.missions.map(m => m.project || 'No project'))];
  return [h('nav.nav.scr', { key: 'nav', 'aria-label': 'Main' }, all, h('h2', null, 'Projects'), projects.length ? projects.map(p => [h('div.pj', { key: 'p' + p }, p), S.snap.missions.filter(m => (m.project || 'No project') === p).map(mi)]) : h('p.pj', null, 'No missions yet'), h('h2', null, 'Home'), places), sepr('nav', 'v', 'navigation')];
}
const needLine = x => x.t === 'ask' ? [x.due ? 'Reminder due. ' : '', `${x.m.title}, revision ${x.m.ask.revision}`] : x.t === 'failed' ? `${x.m.title}. Attempt ${x.j.attempt} failed` : 'Waiting in Home';
function bell(list) {
  return h('div.menu.bellm', { key: 'bell' }, h('p.mut.none', null, 'Only things that need you appear here.'), list.length ? list.map(x => { const k = [gl(x.t === 'failed' ? 'cross' : 'dia', x.t === 'failed' ? 'c-bad' : 'c-you'), h('span', null, h('b', null, x.t === 'ask' ? x.m.ask.action : x.t === 'failed' ? `${cap(x.j.role)}: ${x.j.title}` : x.ask.title), h('small', null, needLine(x), x.at != null && `, ${hm(x.at)}`))];
    if (x.t === 'home' && S.snap.home.live) return !S.error && S.snap.home.url && ext(k,S.snap.home.url+'/#ask-'+x.ask.id,'native');
    return x.t === 'home' ? h('button', { type: 'button', on: () => { ACT.tab('asks'); ACT.go('home'); } }, k) : h('button', { type: 'button', a: 'need', on: () => x.t === 'ask' ? ACT.ask(x.m.id, x.m.ask) : ACT.goto(x.m.id, x.j.id) }, k); }) : h('p.none', null, S.snap.home.live && (!S.snap.home.connected || S.error) ? 'Requests unavailable.' : 'Nothing right now.'));
}
function toast() {
  const m = S.toast && M(S.toast.m); if (!m || !W.sameAsk(m.ask, S.toast.ask) || !askOpen(m)) return null;
  return h('div.toast', { key: 'toast', role: 'status' }, h('div.row.mut', null, ic('mark'), 'Agent Agile', h('span.grow'), hm(m.ask.at)), h('h3', null, m.ask.action), h('p', null, S.toast.changed ? `The request changed to revision ${m.ask.revision}. The earlier one cannot be approved.` : m.ask.summary), h('div.row', null, B('Review request', 'toast-review', () => ACT.ask(m.id, m.ask), { c: 'y' }), B('Dismiss', 'dismiss', () => { S.toast = null; ACT.draw(); }, { c: 'q' })));
}
const bars = () => [
  S.snap.home.live && !S.snap.home.connected && !S.error && h('div.bar.bad', {key:'home-down',role:'alert'}, 'Home unavailable. Requests are unknown. ', S.snap.home.error),
  S.error && h('div.bar.bad', { key: 'err', role: 'alert' }, gl('gap', 'c-bad'), h('span.grow', null, h('b', null, 'Connection lost. '), `Showing what was known at ${hm(S.snap.now, 1)}. Actions are off until it returns. `, !/^(Disconnected|Offline)/.test(S.error) && S.error)),
  S.fault && h('div.bar.bad', { key: 'fault', role: 'alert' }, gl('cross', 'c-bad'), h('span.grow', null, h('b', null, `${S.fault.t} was not confirmed. Check the current state before retrying. `), S.fault.x), B('Dismiss', 'dismiss-fault', () => { S.fault = null; ACT.draw(); }, { c: 'q' })),
];
const PAGES = { experiments, workspaces, chat, ask: askPage, new: newPage, plan: planPage, profiles: profilesPage, home: homePage, decisions: decisionsPage, machines: machinesPage, glossary: glossaryPage };
const boardView = () => S.snap.home.live ? liveBoard(S.snap.home) : [head(), plan(), S.snap.home.readOnly && h('div.bar', null, 'Home viewer. Server execution is off.', B('Open Home OS', 'home', () => ACT.go('home'))), !S.snap.home.readOnly && !S.snap.missions.length && h('div.bar', { key: 'empty' }, h('span.grow', null, 'No missions yet. Start from a goal, or hand over one small fix.'), B([ic('plus'), 'New mission'], 'first', () => ACT.compose('ensemble'), { c: 'k' })), board(), dock()];
export function app() {
  if (!S.snap) return h('div.boot', { key: 'boot' }, S.error ? [h('p', null, h('b', null, 'The workbench server is not answering.')), h('p', { role: 'alert' }, S.error), h('p.mut', null, 'It keeps trying.')] : 'Opening the workbench\u2026');
  const unknown = S.snap.home.live && (!S.snap.home.connected || S.error);
  const need = unknown ? [] : W.attention(), v = S.view.n, off = S.error ? 'Disconnected.' : S.snap.home.readOnly ? 'Home viewer is read-only.' : '', tog = (k, g, w) => ib(g, `${L[k] ? 'Collapse' : 'Expand'} ${w}`, 'tog-' + k, () => ACT.tog(k), { 'aria-pressed': String(!!L[k]) });
  return h('div.app', { key: 'app', style: { '--nav': L.nav + 'px', '--plan': L.plan + 'px', '--dock': L.dock + 'px' } },
    h('header.tb', null, h('div.brand', null, ic('mark'), S.snap.desktop?'Agent OS':'Agent Agile'), tog('navO', 'pn', 'navigation'), h('span.pilot', { key: 'pilot', title: [S.snap.home.source, S.snap.release].filter(Boolean).join(' · ') }, W.isPilot() ? 'Sample · simulated' : S.snap.home.live ? (S.snap.home.connected && !S.error ? 'Live Home · read-only' : 'Home offline') : S.snap.home.readOnly ? 'Snapshot · read-only' : 'Home'),
      !S.snap.home.live && h('button.find', { type: 'button', a: 'palette', k: 'palette', on: () => ACT.palette() }, ic('find'), h('span.grow', null, 'Go to a job, mission or place'), h('kbd', null, 'Ctrl K')),
      S.snap.home.live ? h('span.grow') : [B('Small fix', 'new-fix', () => ACT.compose('fix'), { c: 'q', why: off }), B([ic('plus'), 'New mission'], 'new-mission', () => ACT.compose('ensemble'), { why: off }), h('span.gaph'), tog('planO', 'pt', 'plan'), tog('dockO', 'pd', 'detail'), ib('rst', 'Restore layout', 'restore', () => ACT.restore()), ], ib('sun', 'Switch between light and dark', 'theme', () => ACT.theme()),
      h('a.ib', { href: '/focus.html', title: 'Open Focus', 'aria-label': 'Open Focus' }, ic('phone')), h('button.ib.bell', { type: 'button', a: 'bell', k: 'bell', on: () => ACT.menu('bell'), 'aria-expanded': String(S.menu === 'bell'), 'aria-label': unknown ? 'Requests unavailable' : `Needs you, ${need.length}`, title: 'Needs you' }, ic('bell'), need.length ? h('b', null, need.length) : null)),
    h('div.mid', null, nav(), h('main.main', { key: 'main' }, bars(), v === 'board' ? boardView() : PAGES[v]())),
    h('footer.sb', null, h('button', { type: 'button', on: () => ACT.go('home') }, gl(S.snap.home.connected && !S.error ? 'tick' : 'gap', S.snap.home.connected && !S.error ? 'c-ok' : ''), h('b', null, 'Home'), S.snap.home.live && S.error ? ' offline' : S.snap.home.sample ? ' sample' : S.snap.home.capturedAt ? ' snapshot' : S.snap.home.connected ? ' connected' : ' not connected'), S.snap.hosts.map(x => { const [g, c, l] = hs(x.status); return h('button', { type: 'button', key: x.id, on: () => ACT.go('machines') }, gl(g, c), h('b', null, x.name), ` ${l.toLowerCase()}${x.status !== 'online' && x.seen ? ' since ' + hm(x.seen) : ''}`); }), h('span.grow'), v === 'board' ? [h('span', null, 'Arrows move'), h('span', null, 'Enter opens the conversation')] : h('span', null, 'Esc goes back'), h('span', { class: S.error ? 'c-bad' : '' }, S.busy ? 'Confirming\u2026' : S.error ? 'Disconnected' : S.snap.home.live && !S.snap.home.connected ? 'Reconnecting' : `As of ${hm(S.snap.home.checkedAt || S.snap.home.capturedAt || S.snap.now, 1)}`)),
    toast(), S.menu === 'bell' && bell(need));
}

/* ---- dialogs ---- */
export function dialog() {
  const d = S.dlg, close = (t = 'Close', c = 'k') => B(t, 'close', () => ACT.dlg(null), { c }), box = (title, body, foot) => h('div', { key: 'dlg' + d.n }, h('div.db.scr', null, h('h2', { k: 'dt', tabindex: '-1' }, title), S.fault && note('bad', 'cross', S.fault.x), body), h('div.df', null, foot));
  if (d.n === 'proof') return box(d.p.label || d.t || 'Evidence', [h('p.row.blk', null, gl(d.p.verified ? 'tick' : 'ring', d.p.verified ? 'c-ok' : 'mut'), d.p.verified ? 'Independently checked' : 'Reported, not independently checked'), h('p.pre.blk', null, d.p.text), h('dl.kv', null, h('dt', null, 'Recorded'), h('dd', null, hm(d.p.at, 1)), h('dt', null, 'Digest'), h('dd.mono', null, d.p.digest || 'None supplied'))], close());
  if (d.n === 'cancel') { const m = M(d.m); if (!m) return box('Mission not available', null, close()); const why = blocked('cancel', m), dr = m.phase === 'draft';
    return box(dr ? 'Discard this draft?' : 'Cancel this mission?', [h('p', null, h('b', null, m.title)), h('p.gap', null, dr ? 'Nothing has started.' : 'Workers are asked to stop. It counts as stopped only when the host confirms. Evidence and history are kept.'), why && h('p.c-bad.gap', null, why)], [close(dr ? 'Keep it' : 'Keep going', 'q'), B(dr ? 'Discard draft' : 'Cancel mission', 'confirm-cancel', () => ACT.cancel(m.id), { c: 'k', why })]); }
  if (d.n === 'profile') { const m = M(d.m), j = J(d.m, d.j), e = S.pe; if (!j || !e) return box('Job not available', null, close()); const bad = W.profileProblems(e.p), sv = W.savedProfile(e.p.id);
    return box(`${cap(j.role)} profile`, [h('p.mut.blk', null, 'Use it for this mission only, or save it for later plans too. Neither starts work.'), profileForm(e.p)], [close('Cancel', 'q'), B(sv ? 'Save to the reusable profile' : 'Save as a reusable profile', 'use-saved', () => ACT.useProfile(m.id, j.id, true), { why: blocked('profile') || (!e.p.name.trim() ? 'Name this profile.' : bad[0]) || '' }), B('Use for this mission only', 'use-once', () => ACT.useProfile(m.id, j.id, false), { c: 'k', why: bad[0] || '' })]); }
  if (d.n === 'palette') { const q = S.q.trim().toLowerCase(), all = [...W.openAsks().map(m => ['dia', m.ask.action, 'Needs your decision', () => ACT.ask(m.id, m.ask)]), ...S.snap.missions.map(m => [W.phaseLook(m)[0], m.title, 'Mission', () => ACT.mission(m.id)]), ...S.snap.missions.flatMap(m => m.jobs.map(j => [look(m, j)[0], j.title, `${cap(j.role)}, ${m.title}`, () => ACT.goto(m.id, j.id)])), ...[['home', 'Home OS'], ['decisions', 'Decisions'], ['profiles', 'Profiles'], ['machines', 'Machines'], ['glossary', 'Glossary']].map(([a, l]) => ['ring', l, 'Place', () => ACT.go(a)])], hit = all.filter(x => (x[1] + ' ' + x[2]).toLowerCase().includes(q)).slice(0, 12);
    return h('div', { key: 'pal' }, h('div.pq', null, h('input', { type: 'text', id: 'pq', k: 'pq', 'aria-label': 'Go to', placeholder: 'Go to a job, mission or place', value: S.q, input: v => { S.q = v; } })), h('ul.menu.pal', null, hit.length ? hit.map(x => h('li', null, h('button', { type: 'button', a: 'hit', on: () => { S.dlg = null; x[3](); } }, gl(x[0]), h('span.grow', null, x[1]), mut(x[2])))) : h('li.none', null, 'No match.'))); }
  return h('div', null, close());
}
