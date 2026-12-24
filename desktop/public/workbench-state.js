// Workbench state, selectors and rules. No DOM access, so Node can import and test it.
// The server decides what is allowed. These rules only avoid offering what cannot apply.

export const S = {
  snap: null, error: null, off: 0,            // last trusted snapshot, connection error, server clock offset
  view: { n: 'board' }, mis: '', sel: null,   // place, mission filter ('' = all work), selected {m, j}
  tab: 'tasks', menu: '', dlg: null, toast: null, q: '', gq: '',
  busy: '', fault: null, chat: { key: '' },
  drafts: {}, notes: {}, comps: {}, pe: null, remind: '', drag: '',
};
export const ACT = {};                        // filled by workbench.js

export const L0 = { nav: 198, plan: 187, dock: 206, navO: 1, planO: 0, dockO: 1, theme: '' };
export const LIM = { nav: [150, 320], plan: [120, 340], dock: [130, 460] };
export const L = { ...L0 };

export const LANES = [['backlog', 'Backlog'], ['ready', 'Ready'], ['running', 'Running'], ['waiting', 'Waiting'], ['verification', 'Verification'], ['done', 'Done']];
export const PHASE = {
  draft: ['dash', 'mut', 'Draft plan'], accepted: ['ring', '', 'Accepted, not dispatched'], running: ['half', 'c-run', 'Running'],
  paused: ['hold', '', 'Paused'], stopping: ['sync', 'c-run', 'Stopping, waiting for confirmation'], cancelled: ['stop', 'mut', 'Cancelled'],
  failed: ['cross', 'c-bad', 'Failed'], review: ['dia', 'c-you', 'Needs your decision'], approved: ['sync', 'c-run', 'Approved, waiting for the receipt'],
  done: ['tick', 'c-ok', 'Done'], rejected: ['stop', 'mut', 'Rejected'], changes: ['rst', '', 'Changes requested'],
};
export const ENDED = ['cancelled', 'done', 'rejected'];
const LIVE = ['running', 'paused', 'stopping', 'failed', 'review', 'approved', 'changes'];
export const ALLOW = {
  edit: ['draft', 'accepted', 'changes'], accept: ['draft'], dispatch: ['accepted'], pause: ['running'], resume: ['paused'],
  cancel: ['draft', 'accepted', 'running', 'paused', 'failed', 'review', 'changes'], refresh: LIVE, retry: ['running', 'failed'],
  message: [...LIVE, ...ENDED], decide: ['review'], remind: ['review'], revise: ['review'],
};

/* ---- text ---- */
export const cap = s => { s = String(s ?? '').replace(/[-_]+/g, ' ').trim(); return s.charAt(0).toUpperCase() + s.slice(1); };
export const lines = v => Array.isArray(v) ? v.join('\n') : String(v ?? '');
export const now = () => Date.now() + S.off;
const two = n => String(n).padStart(2, '0');
export function hm(at, sec) {
  if (at == null) return 'unknown';
  const d = new Date(at), t = new Date(now()), s = `${two(d.getHours())}:${two(d.getMinutes())}${sec ? ':' + two(d.getSeconds()) : ''}`;
  return d.toDateString() === t.toDateString() ? s : `${d.getDate()} ${d.toLocaleString('en', { month: 'short' })}${d.getFullYear() === t.getFullYear() ? '' : ' ' + d.getFullYear()} ${s}`;
}
export function dur(ms) {
  const m = Math.round(ms / 60000);
  return m < 1 ? '<1m' : m < 60 ? m + 'm' : m < 1440 ? `${Math.floor(m / 60)}h${m % 60 ? ' ' + m % 60 + 'm' : ''}` : Math.floor(m / 1440) + 'd';
}
export const ago = at => at == null ? '' : now() - at < 60000 ? 'now' : dur(now() - at);
export const short = d => String(d ?? '').length > 16 ? String(d).slice(0, 12) + '\u2026' : String(d ?? '');
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/* ---- selectors ---- */
export const jk = (m, j) => encodeURIComponent(m) + '/' + encodeURIComponent(j);
export const M = id => S.snap?.missions.find(m => m.id === id) || null;
export const J = (m, j) => M(m)?.jobs.find(x => x.id === j) || null;
export const mis = () => S.mis ? M(S.mis) : null;
export const inView = () => S.mis ? (mis() ? [mis()] : []) : S.snap?.missions || [];
export const hostOf = id => S.snap?.hosts.find(x => x.id === id) || null;
export const hostName = id => hostOf(id)?.name || id || 'no host';
export const laneOf = j => Math.max(0, LANES.findIndex(l => l[0] === j.lane));
export const jobHost = (m, j) => j.profile?.host || m.host;
export const askOpen = m => m.ask?.status === 'open' && ALLOW.decide.includes(m.phase) ? m.ask : null;
export const openAsks = () => (S.snap?.missions || []).filter(askOpen);
export const isPilot = () => S.snap?.mode === 'pilot';
export const evidence = j => j.evidence || [];
export const proven = j => j.status === 'verified' || evidence(j).some(e => e.verified);
export const eventsOf = (m, j) => S.snap.events.filter(e => e.missionId === m.id && (!j || e.jobId === j.id));
export const usedRetries = m => m.retries ?? m.jobs.reduce((a, j) => a + Math.max(0, j.attempt - 1), 0);
export const taskFree = t => ['open', 'claimed'].includes(t.state) && !S.snap.missions.some(m => m.taskId === t.id && !ENDED.includes(m.phase));
export const profileList = () => [...S.snap.profiles].sort((a, b) => a.name.localeCompare(b.name));
export const attemptsOf = j => [...(j.attempts || [])].sort((a, b) => a.number - b.number);

/** Contact lost changes what we know about active work. It never moves the card. */
export function lost(m, j) {
  if (ENDED.includes(m.phase)) return '';
  const l = laneOf(j), h = hostOf(jobHost(m, j));
  if (j.status === 'stale') return 'stale';
  return l > 1 && l < 5 && h && ['stale', 'offline'].includes(h.status) ? h.status : '';
}
export function look(m, j) {
  const l = lost(m, j), h = hostOf(jobHost(m, j)), again = j.attempt > 1 ? `, attempt ${j.attempt}` : '';
  if (l) return ['gap', '', h?.seen && h.status !== 'online' ? `${l === 'stale' ? 'Quiet' : 'No contact'} since ${hm(h.seen)}` : 'Not reporting'];
  switch (j.status) {
    case 'failed': return ['cross', 'c-bad', `Attempt ${j.attempt} failed`];
    case 'paused': return ['hold', '', 'Paused' + again];
    case 'cancelled': return ['stop', 'mut', 'Cancelled'];
    case 'stopping': return ['sync', 'c-run', 'Stopping' + again];
    case 'compared': return ['ring', 'mut', 'Missed checks'];
    case 'verified': return ['tick', 'c-ok', 'Verified'];
    case 'queued': return ['ring', '', 'Queued' + again];
  }
  const lab = cap(j.status || LANES[laneOf(j)][1]) + again;
  return [
    ['dash', 'mut', lab], ['ring', '', lab], ['half', 'c-run', lab], ['wait', '', lab], ['eye', 'c-ok', lab],
    proven(j) ? ['tick', 'c-ok', lab] : ['ring', 'mut', 'Reported, not checked'],
  ][laneOf(j)];
}
export function phaseLook(m) {
  if (askOpen(m)) return PHASE.review;
  if (m.phase === 'done' && !m.receipt?.verified && !m.jobs.some(proven)) return ['ring', 'mut', 'Done, not independently checked'];
  return PHASE[m.phase] || ['ring', '', cap(m.phase)];
}
export const cardLine = (m, j) => lost(m, j) ? `Last seen: ${j.progress || 'no progress reported'}`
  : j.status === 'failed' || laneOf(j) === 3 ? j.blocker || j.progress || j.next || '' : j.progress || j.next || '';
export function laneJobs(i) {
  const a = inView().flatMap(m => m.jobs.filter(j => laneOf(j) === i).map(j => ({ m, j })));
  const f = x => x.j.status === 'failed' ? 0 : 1;
  return a.sort((x, y) => f(x) - f(y) || (i === 5 ? (y.j.updatedAt || 0) - (x.j.updatedAt || 0) : 0));
}
export function pickJob() {
  const all = inView().flatMap(m => m.jobs.map(j => ({ m, j })));
  const b = all.find(x => x.j.status === 'failed') || all.find(x => [2, 3, 4].includes(laneOf(x.j))) || all[0];
  return b ? { m: b.m.id, j: b.j.id } : null;
}

/* ---- exact requests ---- */
export const sameAsk = (a, b) => !!a && !!b && a.id === b.id && a.revision === b.revision && a.digest === b.digest;
/** Compare the request a person opened with the live one. A verdict is offered only on an exact, open match. */
export function askState(v) {
  const m = M(v.m), cur = m?.ask || null, dec = (S.snap?.decisions || []).find(d => d.missionId === v.m && d.id === v.ask.id && d.revision === v.ask.revision && d.digest === v.ask.digest) || null;
  if (!m) return { st: 'gone', m, cur, dec };
  if (sameAsk(cur, v.ask)) return { st: cur.status === 'open' && !ALLOW.decide.includes(m.phase) ? 'closed' : cur.status, m, cur, dec };
  return { st: dec ? dec.verdict : 'superseded', m, cur, dec };
}

/* ---- why something is unavailable. '' means it can be offered ---- */
export function hostProblem(id) {
  const x = hostOf(id);
  if (!x) return `${id || 'The chosen host'} is not a known machine.`;
  return x.status === 'online' ? '' : x.status === 'unconfigured' ? `${x.name} is not set up to run work.` : `${x.name} is ${x.status}.`;
}
export const offers = (type, m) => !!m && ALLOW[type].includes(m.phase);
export function blocked(type, m, j) {
  if (!S.snap) return 'Nothing is loaded yet.';
  if (S.error) return 'Disconnected. Actions return with the connection.';
  if (S.snap.home.readOnly) return 'This Home viewer is read-only.';
  if (S.busy) return 'Another action is still being confirmed.';
  if (m && ALLOW[type] && !offers(type, m)) return `Not available while the mission is ${(PHASE[m.phase]?.[2] || m.phase).toLowerCase()}.`;
  if (type === 'retry' && j?.status !== 'failed') return 'Only a failed attempt can be retried.';
  if (type === 'retry' && usedRetries(m) >= m.budget.retries) return 'The retry limit is used up.';
  if (['retry', 'resume'].includes(type) && m.deadline != null && m.deadline <= now()) return 'The time limit has passed.';
  if (type === 'message' && !(j?.attempts || []).length) return 'This job has not started, so there is nothing to message.';
  if (type === 'message' && !isPilot()) return 'Reply in the original T3 Code thread. This conversation is read-only.';
  if (type === 'dispatch' && !isPilot()) { const t = S.snap.home.tasks.find(x => x.id === m.taskId); if (t && t.state !== 'claimed') return `Claim ${t.id} in Home before dispatch.`; }
  if (type === 'dispatch') for (const id of new Set([m.host, ...m.jobs.map(x => jobHost(m, x))])) { const p = hostProblem(id); if (p) return p + ' Edit the plan or wait. No other host is chosen for you.'; }
  if (type === 'retry' || type === 'resume') return hostProblem(j ? jobHost(m, j) : m.host);
  return '';
}

/* ---- profiles and plans ---- */
export const TOOLS = [['read', 'Read files'], ['test', 'Run tests'], ['edit', 'Edit files']];
export const PERMS = [['read-only', 'Read only'], ['workspace', 'Write in own workspace']];
export const copyProfile = p => ({ id: p?.id ?? '', name: p?.name ?? '', provider: p?.provider ?? '', model: p?.model ?? '', reasoning: p?.reasoning ?? '', host: p?.host ?? '', skills: [...(p?.skills || [])], tools: [...(p?.tools || [])], permission: p?.permission || 'read-only', fallback: 'none' });
export const sameProfile = (a, b) => JSON.stringify(copyProfile(a)) === JSON.stringify(copyProfile(b));
export const savedProfile = id => id ? S.snap?.profiles.find(p => p.id === id) || null : null;
export const provOf = p => hostOf(p.host)?.providers.find(x => x.id === p.provider) || null;
export function profileProblems(p) {
  const e = [], x = hostOf(p.host), pr = provOf(p), hp = hostProblem(p.host);
  if (hp) e.push(hp);
  if (x) {
    if (!p.provider) e.push('Choose a provider.');
    else if (!pr) e.push(`${p.provider} is not available on ${x.name}.`);
    else {
      if (!pr.models.includes(p.model)) e.push(p.model ? `${p.model} is not offered by ${p.provider} on ${x.name}.` : 'Choose a model.');
      if (pr.reasoning.length && !pr.reasoning.includes(p.reasoning)) e.push(p.reasoning ? `${p.reasoning} reasoning is not offered by ${p.provider}.` : 'Choose a reasoning level.');
    }
  }
  if (isPilot() && (p.permission !== 'read-only' || p.tools.length !== 2 || !p.tools.includes('read') || !p.tools.includes('test'))) e.push('Pilot fixtures need read only, with Read files and Run tests.');
  else if (p.permission === 'read-only' && p.tools.includes('edit')) e.push('Read only does not allow Edit files.');
  const bad = p.skills.filter(s => !S.snap.skills.includes(s));
  if (bad.length) e.push(`Not a vetted skill: ${bad.join(', ')}.`);
  return e;
}
/** A blank profile. A value is filled in only when the machine offers exactly one. */
export function blankProfile() {
  const x = S.snap.hosts.find(h => h.status === 'online') || S.snap.hosts[0], one = a => a?.length === 1 ? a[0] : null, pr = one(x?.providers);
  return copyProfile({ host: x?.id, provider: pr?.id, model: one(pr?.models), reasoning: one(pr?.reasoning), tools: isPilot() ? ['read', 'test'] : ['read'] });
}

export const preset = kind => !isPilot() ? {goal:'', criteria:''} : kind === 'fix'
  ? {goal:'Keep invoice dates on their original calendar day', criteria:'Preserve all 30 issue dates across three time zones.'}
  : {goal:'Improve the changelog skill', criteria:'Keep source dates, flag breaking changes, handle empty lists and limit lines to 80 characters. Pass all 40 checks.'};
export function changeShape(c, kind) {
  const old = preset(c.kind), next = preset(kind);
  for (const field of ['goal','criteria']) if (c[field] === old[field]) c[field] = next[field];
  c.kind = kind;
}
export const newMission = (kind = 'ensemble') => ({ kind, taskId: '', ...preset(kind), host: (S.snap?.hosts.find(x => x.status === 'online') || S.snap?.hosts.find(x => x.status !== 'unconfigured'))?.id || '', tried: false });
export const planFields = c => ({ goal: c.goal, criteria: c.criteria, budget: Object.fromEntries(Object.entries(c.budget).map(([k, v]) => [k, Number(v)])), profiles: c.profiles });
export function planDraft(m) {
  const c = { m: m.id, rev: m.revision, goal: m.goal ?? '', criteria: lines(m.criteria), budget: Object.fromEntries(['minutes', 'retries', 'agents'].map(k => [k, String(m.budget?.[k] ?? '')])), profiles: Object.fromEntries(m.jobs.map(j => [j.id, copyProfile(j.profile)])) };
  c.base = JSON.stringify(planFields(c));
  return c;
}
export const planDirty = c => JSON.stringify(planFields(c)) !== c.base;
/** The editable copy of a plan. Untouched copies follow the server. Edited copies stay bound to their revision. */
export function comp(m) {
  let c = S.comps[m.id];
  if (!c || (c.rev !== m.revision && !planDirty(c))) c = S.comps[m.id] = planDraft(m);
  return c;
}
export const BUDGET = [['agents', 'Agents at once', 1, 6], ['minutes', 'Minutes', 1, 480], ['retries', 'Retries', 0, 5]];
export function planProblems(m, c) {
  const e = [];
  if (!c.goal.trim()) e.push('Describe the goal.');
  if (!c.criteria.trim()) e.push('Say how the result will be checked.');
  for (const [k, n, min, max] of BUDGET) {
    const v = c.budget[k].trim(); if (!/^\d+$/.test(v) || Number(v) < min || Number(v) > max) e.push(`${n} must be a whole number from ${min} to ${max}.`);
  }
  for (const j of m.jobs) for (const p of profileProblems(c.profiles[j.id] || copyProfile(j.profile))) e.push(`${cap(j.role)}: ${p}`);
  return [...new Set(e)];
}
/** Jobs grouped by dependency depth. Cycles and unknown ids cannot loop. */
export function levels(jobs) {
  const by = new Map(jobs.map(j => [j.id, j])), memo = new Map();
  const d = (j, seen) => { if (memo.has(j.id)) return memo.get(j.id); if (seen.has(j.id)) return 0; seen.add(j.id); const n = Math.max(-1, ...(j.dependencies || []).map(x => by.get(x)).filter(Boolean).map(x => d(x, seen))) + 1; memo.set(j.id, n); return n; };
  const out = []; for (const j of jobs) (out[d(j, new Set())] ||= []).push(j);
  return out.filter(Boolean);
}

/* ---- things that need a person ---- */
export function attention() {
  if (!S.snap) return [];
  const a = openAsks().map(m => ({ t: 'ask', m, at: m.ask.at, due: m.ask.remindAt != null && m.ask.remindAt <= now() }));
  for (const m of S.snap.missions) if (offers('retry', m)) for (const j of m.jobs) if (j.status === 'failed') a.push({ t: 'failed', m, j, at: j.updatedAt });
  for (const x of S.snap.home.asks) a.push({ t: 'home', ask: x, at: null });
  return a;
}
