// Small DOM layer. Every dynamic value becomes a text node or a set attribute.
// Nothing here parses markup, so untrusted text can never turn into elements.
const SVG = 'http://www.w3.org/2000/svg';
const DATA = ['_on', '_dbl', '_in', '_k'];

function put(el, kids) {
  for (const k of kids) {
    if (Array.isArray(k)) put(el, k);
    else if (k instanceof Node) el.append(k);
    else if (k != null && k !== false && k !== true && k !== '') el.append(document.createTextNode(String(k)));
  }
}

/** h('div.note.bad', {props}, ...children). Props are optional. */
export function h(tag, props, ...kids) {
  if (props == null || typeof props !== 'object' || props instanceof Node || Array.isArray(props)) { kids.unshift(props); props = {}; }
  const [name, ...cls] = tag.split('.'), el = document.createElement(name);
  if (props.class) cls.push(props.class);
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false || k === 'class' || k === 'value' || k === 'checked') continue;
    if (k === 'key') el._k = v;
    else if (k === 'on') el._on = v;
    else if (k === 'dbl') el._dbl = v;
    else if (k === 'input') el._in = v;
    else if (k === 'k') el.dataset.k = v;
    else if (k === 'a') el.dataset.a = v;
    else if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else el.setAttribute(k, v === true ? '' : v);
  }
  put(el, kids);
  if (props.value != null) el.value = props.value;
  if (props.checked != null) el.checked = !!props.checked;
  return el;
}

/** Only http(s) links, or the native thread scheme where asked for, are ever rendered. */
export function safeUrl(u, thread) {
  if (!u) return null;
  try { const x = new URL(String(u), location.href); return /^https?:$/.test(x.protocol) || (thread && x.protocol === 't3-thread:') ? x.href : null; } catch { return null; }
}

// Icons: o = circle, otherwise a path. Prefix * fills, ! thickens, ~ dashes.
const G = {
  dash: ['~o8,8,6'], ring: ['o8,8,6'], half: ['o8,8,6', '*M8 2a6 6 0 0 1 0 12z'], wait: ['o8,8,6', 'M8 4.6V8l2.4 1.6'],
  hold: ['o8,8,6', 'M6.4 5.6v4.8M9.6 5.6v4.8'], dia: ['*M8 1.2 14.8 8 8 14.8 1.2 8z'], eye: ['o8,8,6', '*o8,8,2.2'],
  tick: ['!m2.5 8.6 3.6 3.6 7.4-8.4'], cross: ['!m3.5 3.5 9 9m0-9-9 9'], stop: ['o8,8,6', 'M4 12 12 4'],
  gap: ['M2.3 6.2A6 6 0 0 1 8 2M13.7 9.8A6 6 0 0 1 8 14', 'M8 5v3.6M8 10.6v.3'],
  sync: ['M13.5 6.5A6 6 0 0 0 3 5M2.5 9.5A6 6 0 0 0 13 11', 'M3 2v3h3M13 14v-3h-3'],
  board: ['M2 3h12v10H2zM6 3v10M10 3v10'], home: ['M2.5 7.5 8 3l5.5 4.5V13h-11z'],
  prof: ['o8,5.5,2.7', 'M3 13.5c.6-2.7 2.5-4 5-4s4.4 1.3 5 4'], mach: ['M2.5 3h11v4.5h-11zM2.5 8.5h11V13h-11zM5 5.2h.1M5 10.7h.1'],
  deci: ['M8 2v4M8 6 3.500 10.500V14M8 6l4.500 4.500V14'], book: ['M8 4C6.500 3 4.500 2.800 2.500 3v9.500c2-.2 4 0 5.500 1 1.500-1 3.500-1.200 5.500-1V3c-2-.2-4 0-5.500 1zM8 4v9.500'],
  find: ['o7,7,4.2', 'm10.200 10.200 3.500 3.500'], bell: ['M4 11V7a4 4 0 0 1 8 0v4l1 1.200H3zM6.800 14h2.400'],
  pn: ['M2 3h12v10H2zM6 3v10'], pt: ['M2 3h12v10H2zM2 6.500h12'], pd: ['M2 3h12v10H2zM2 9.500h12'],
  sun: ['o8,8,5.5', '*M8 2.500a5.500 5.500 0 0 1 0 11z'], plus: ['M8 3v10M3 8h10'], back: ['M9.500 3.500 5 8l4.500 4.500'],
  up: ['M4 10l4-4 4 4'], down: ['M4 6l4 4 4-4'], x: ['m4 4 8 8m0-8-8 8'], out: ['M9 3h4v4M13 3 7.500 8.500M11 9.500V13H3V5h3.500'],
  chat: ['M2.500 3.500h11v7.500H7l-3 2.500V11H2.500z'], rst: ['M3 8a5 5 0 1 0 1.600-3.700M3 2.500v3h3'],
  mark: ['!M2 12.500h3.500V9H9V5.500h3.500V2'], phone: ['M5 2h6v12H5zM7.300 12h1.400'],
};
export function gl(name, cls = '', base = 'gl') {
  const s = document.createElementNS(SVG, 'svg');
  for (const [k, v] of Object.entries({ class: `${base} ${cls}`.trim(), viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5', 'aria-hidden': 'true' })) s.setAttribute(k, v);
  for (let d of G[name] || G.ring) {
    const f = /^[*!~]/.test(d) ? d[0] : ''; if (f) d = d.slice(1);
    const c = d[0] === 'o', e = document.createElementNS(SVG, c ? 'circle' : 'path');
    if (c) d.slice(1).split(',').forEach((v, i) => e.setAttribute(['cx', 'cy', 'r'][i], v)); else e.setAttribute('d', d);
    if (f === '*') e.setAttribute('fill', 'currentColor');
    if (f === '!') e.setAttribute('stroke-width', '2');
    if (f === '~') e.setAttribute('stroke-dasharray', '2.4 2.3');
    s.append(e);
  }
  return s;
}
export const ic = n => gl(n, '', 'ic');

/* ---- patching: keeps focus, selection, scroll and open menus across live updates ---- */
const same = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName && a._k === b._k && (a.nodeName !== 'INPUT' || a.type === b.type);

function patch(a, b) {
  if (a.nodeType !== 1) { if (a.data !== b.data) a.data = b.data; return; }
  for (const { name } of [...a.attributes]) if (name !== 'style' && !b.hasAttribute(name)) a.removeAttribute(name);
  for (const { name, value } of [...b.attributes]) if (name !== 'style' && a.getAttribute(name) !== value) a.setAttribute(name, value);
  if (a.style && a.style.cssText !== b.style.cssText) a.style.cssText = b.style.cssText;
  for (const p of DATA) a[p] = b[p];
  // Moving a newly selected option out of b can change b.value.
  const value = b.value;
  render(a, [...b.childNodes]);
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(a.nodeName)) {
    if (a.type === 'checkbox' || a.type === 'radio') { if (a.checked !== b.checked) a.checked = b.checked; }
    else if (a.value !== value) a.value = value;
  }
}

/** Make el's children match the given fresh nodes. */
export function render(el, next) {
  const old = [...el.childNodes], keyed = new Map(), kept = new Set(), out = [];
  for (const o of old) if (o._k != null) keyed.set(o._k, o);
  let i = 0;
  for (const n of next.flat(Infinity).filter(x => x instanceof Node)) {
    let m = null;
    if (n._k != null) { const c = keyed.get(n._k); if (c && !kept.has(c) && same(c, n)) m = c; }
    else for (let j = i; j < old.length; j++) if (old[j]._k == null && same(old[j], n)) { m = old[j]; i = j + 1; break; }
    if (m) { kept.add(m); out.push([m, n]); } else out.push([n, null]);
  }
  for (const o of old) if (!kept.has(o)) o.remove();
  let ref = el.firstChild;
  for (const [node, fresh] of out) {
    if (node === ref) ref = ref.nextSibling; else el.insertBefore(node, ref);
    if (fresh) patch(node, fresh);
  }
}
