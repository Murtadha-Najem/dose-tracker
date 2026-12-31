'use strict';
const KEY = 'dose-tracker';
const app = document.getElementById('app');
const blank = () => ({ plan: null, taken: {}, prn: [], notes: {}, changes: {} });
let S = blank(), day = 0;
try { S = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY)) || {}); } catch { }

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch { toast('ما انحفظ! ذاكرة المتصفح مقفولة أو ممتلئة'); }
}
// Text is always added as text nodes, never as HTML.
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.flat().filter(x => x !== null && x !== undefined && x !== false));
  return n;
}
function toast(t) {
  let n = document.getElementById('toast');
  if (!n) document.body.append(n = el('div', { id: 'toast', role: 'status' }));
  n.textContent = t; clearTimeout(toast.t); toast.t = setTimeout(() => n.textContent = '', 3000);
}
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = i => { const [y, m, d] = S.plan.start.split('-').map(Number); return new Date(y, m - 1, d + i); };
const WD = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const short = d => `${d.getDate()}/${d.getMonth() + 1}`;
const clock = t => { const d = new Date(t), h = d.getHours(); return `${h % 12 || 12}:${pad(d.getMinutes())} ${h < 12 ? 'ص' : 'م'}`; };
function todayIndex() {
  const now = new Date(); now.setHours(0, 0, 0, 0);
  return Math.max(0, Math.min(S.plan.days - 1, Math.round((now - dateOf(0)) / 864e5)));
}

/* ---- schedule code: base64url(deflate(JSON)) ---- */
async function decode(code) {
  const b = atob(code.trim().replace(/^.*#s=/s, '').replace(/-/g, '+').replace(/_/g, '/'));
  const stream = new Blob([Uint8Array.from(b, c => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const p = JSON.parse(await new Response(stream).text());
  if (!p.id || !/^\d{4}-\d\d-\d\d$/.test(p.start) || !(p.days > 0) || !Array.isArray(p.slots)) throw new Error('bad plan');
  return p;
}
async function load(code) {
  let p;
  try { p = await decode(code); } catch { toast('الكود مو صحيح أو ناقص'); return; }
  if (S.plan && S.plan.id !== p.id) {
    if (!confirm('أكو جدول قديم محفوظ. تستبدله وتمسح تسجيلاته؟')) return;
    S = blank();
  }
  S.plan = p; save(); day = todayIndex(); toast('انحفظ الجدول بجهازك');
}

/* ---- doses ---- */
function amount(med, d, planned) {
  if (!planned) return null;
  const c = S.changes[med];
  if (!c || d < c.from) return { t: planned };
  if (c.stop) return { t: 'موقوف', off: true };
  return { t: c.dose || planned };
}
function dosesOn(d) {
  return S.plan.slots.map((s, si) => ({
    ...s, doses: s.meds.map((m, mi) => ({ med: m.n, info: m.d, key: `${d}.${si}.${mi}`, a: amount(m.n, d, m.a[d]) })).filter(x => x.a)
  })).filter(s => s.doses.length);
}
const countOn = d => { const l = dosesOn(d).flatMap(s => s.doses).filter(x => !x.a.off); return [l.filter(x => S.taken[x.key]).length, l.length]; };

function setTaken(key, on) { if (on) S.taken[key] = Date.now(); else delete S.taken[key]; save(); render(); }

function slotCard(s) {
  return el('section', { className: 'card' },
    el('div', { className: 'slot' }, el('h2', {}, s.t), el('span', { className: 'mute' }, s.h)),
    s.doses.map(x => {
      const at = S.taken[x.key];
      if (x.a.off) return el('div', { className: 'dose off' }, el('span', { className: 'nm' }, el('b', { dir: 'auto' }, x.med)), el('span', { className: 'amt' }, 'موقوف'));
      return el('label', { className: `dose${at ? ' done' : ''}${x.a.t.startsWith('نص') ? ' half' : ''}` },
        el('input', { type: 'checkbox', id: 'd' + x.key, checked: !!at, onchange: e => setTaken(x.key, e.target.checked) }),
        el('span', { className: 'nm' }, el('b', {}, el('bdi', {}, x.med)), el('small', {}, at ? `انأخذ ${clock(at)}` : x.info)),
        el('span', { className: 'amt' }, x.a.t));
    }));
}

/* ---- as-needed inhaler ---- */
function tooSoon(list, hours) {
  const a = [...list].sort((x, y) => x - y);
  return a.length > 1 && a.at(-1) - a.at(-2) < hours * 36e5 && Date.now() - a.at(-1) < 12 * 36e5;
}
function prnCard() {
  const p = S.plan.prn; if (!p) return null;
  const on = iso(dateOf(day)), list = S.prn.filter(t => iso(new Date(t)) === on), last = Math.max(...S.prn);
  const isToday = on === iso(new Date());
  return el('section', { className: 'card' },
    el('div', { className: 'slot' }, el('h2', {}, p.n), el('span', { className: 'mute' }, `${isToday ? 'اليوم' : 'بهذا اليوم'}: ${list.length} مرة`)),
    el('p', { className: 'mute' }, p.d, S.prn.length ? `، آخر مرة ${clock(last)} (${short(new Date(last))})` : ''),
    el('div', { className: 'row' }, el('button', { className: 'main', id: 'prn', onclick: () => { S.prn.push(Date.now()); save(); day = todayIndex(); render(); toast('تسجلت'); } }, 'أخذته هسه')),
    tooSoon(S.prn, p.hours) && el('div', { className: 'alert', role: 'alert' }, el('b', {}, 'انتبه: '), p.warn),
    list.length ? el('ul', { className: 'log' }, list.map(t => el('li', {}, clock(t), el('button', { className: 'link', onclick: () => { S.prn.splice(S.prn.indexOf(t), 1); save(); render(); } }, 'امسح')))) : null);
}

/* ---- daily note ---- */
const LEVEL = ['', 'ماكو ضيق', 'خفيف', 'متوسط', 'قوي'];
function noteCard() {
  const n = S.notes[day] || {};
  const set = (k, v) => { (S.notes[day] ||= {})[k] = v; save(); };
  const pick = (id, k, label, opts) => el('label', { className: 'f' }, el('span', {}, label),
    el('select', { id, onchange: e => { set(k, e.target.value); render(); } }, opts.map((o, i) => el('option', { value: o, selected: (n[k] || '') === o }, i ? o : 'اختار'))));
  return el('section', { className: 'card' }, el('h2', {}, 'شلون چان يومك؟'),
    pick('n1', 'breath', 'ضيق النفس', LEVEL),
    pick('n2', 'night', 'الليلة اللي قبلها', ['', 'نمت زين', 'گعدت مرة من الضيق', 'گعدت أكثر من مرة']),
    pick('n3', 'phlegm', 'البلغم', ['', 'ماكو', 'شفاف أو أبيض', 'أصفر أو أخضر', 'بيه دم']),
    el('label', { className: 'f' }, el('span', {}, 'ملاحظات'), el('textarea', { id: 'n4', value: n.text || '', oninput: e => set('text', e.target.value) })));
}

/* ---- doctor summary ---- */
function summary() {
  const out = [];
  for (let d = 0; d <= todayIndex(); d++) {
    const dt = dateOf(d), [a, b] = countOn(d), n = S.notes[d] || {};
    out.push(`${WD[dt.getDay()]} ${short(dt)}`, `- الجرعات: ${a} من ${b}`);
    const miss = dosesOn(d).flatMap(s => s.doses.filter(x => !x.a.off && !S.taken[x.key]).map(x => `${x.med} (${s.t})`));
    if (miss.length) out.push(`- مو مأشرة: ${miss.join('، ')}`);
    if (S.plan.prn) out.push(`- ${S.plan.prn.n}: ${S.prn.filter(t => iso(new Date(t)) === iso(dt)).map(clock).join('، ') || 'ما مسجل'}`);
    if (n.breath) out.push(`- ضيق النفس: ${n.breath}`);
    if (n.night) out.push(`- الليلة قبلها: ${n.night}`);
    if (n.phlegm) out.push(`- البلغم: ${n.phlegm}`);
    if (n.text) out.push(`- ملاحظات: ${n.text}`);
    out.push('');
  }
  return out.join('\n').trim();
}
async function copySummary() {
  const t = summary();
  try { await navigator.clipboard.writeText(t); toast('تم نسخ الملخص'); }
  catch { prompt('انسخ الملخص:', t); }
}

/* ---- changes made by the doctor ---- */
function changesCard() {
  const names = [...new Set(S.plan.slots.flatMap(s => s.meds.map(m => m.n)))];
  const upd = (m, k, v) => { const c = S.changes[m] || {}; c.from = todayIndex(); c[k] = v; if (!c.stop && !c.dose) delete S.changes[m]; else S.changes[m] = c; save(); render(); };
  return el('details', { className: 'card', id: 'chg', open: changesCard.open, ontoggle: e => changesCard.open = e.target.open },
    el('summary', {}, 'الطبيب غيّر شي؟'),
    el('p', { className: 'mute' }, 'التغيير يبدأ من جرعات اليوم. اترك الجرعة فارغة حتى تبقى مثل الجدول.'),
    names.map((m, i) => { const c = S.changes[m] || {}; return el('div', { className: 'med' }, el('b', {}, el('bdi', {}, m)),
      el('label', {}, el('input', { type: 'checkbox', id: 'c' + i, checked: !!c.stop, onchange: e => upd(m, 'stop', e.target.checked) }), 'موقوف'),
      el('input', { type: 'text', id: 't' + i, value: c.dose || '', maxLength: 30, placeholder: 'الجرعة الجديدة كل مرة', 'aria-label': `جرعة ${m} الجديدة`, onchange: e => upd(m, 'dose', e.target.value.trim()) })); }));
}

function render() {
  const focus = document.activeElement?.id, y = scrollY;
  if (!S.plan) {
    const box = el('textarea', { id: 'code', dir: 'ltr', placeholder: '#s=...', 'aria-label': 'كود الجدول' });
    app.replaceChildren(el('h1', {}, 'متتبع الدوا'), el('section', { className: 'card' }, el('p', {}, 'ماكو جدول بهذا الجهاز. افتح رابط الجدول الخاص بيك، أو الصق الكود هنا.'), box,
      el('div', { className: 'row' }, el('button', { className: 'main', onclick: async () => { await load(box.value); render(); } }, 'ضيف الجدول'))));
    return;
  }
  const dt = dateOf(day), [a, b] = countOn(day), P = S.plan;
  app.replaceChildren(
    el('h1', {}, 'متتبع الدوا'),
    el('nav', { className: 'days', 'aria-label': 'الأيام' }, Array.from({ length: P.days }, (_, i) => { const d = dateOf(i), [x, z] = countOn(i);
      return el('button', { id: 'day' + i, 'aria-pressed': String(i === day), onclick: () => { day = i; render(); } }, WD[d.getDay()], el('b', {}, short(d)), z && x === z ? '✓' : `${x}/${z}`); })),
    el('div', { className: 'bar', role: 'progressbar', 'aria-label': 'جرعات اليوم', 'aria-valuenow': a, 'aria-valuemin': 0, 'aria-valuemax': b }, (() => { const f = el('div'); f.style.width = b ? `${a / b * 100}%` : '0'; return f; })()),
    el('p', { className: 'mute' }, `${WD[dt.getDay()]} ${short(dt)}: أخذت ${a} من ${b}`),
    ...(P.before && !S.okBefore ? [el('section', { className: 'card' }, el('h2', {}, 'قبل أول جرعة'), el('ul', {}, P.before.map(t => el('li', {}, t))), el('div', { className: 'row' }, el('button', { id: 'ok', onclick: () => { S.okBefore = true; save(); render(); } }, 'قريتها')))] : []),
    ...dosesOn(day).map(slotCard),
    ...[prnCard(), S.notes[day]?.phlegm === 'بيه دم' && el('div', { className: 'alert', role: 'alert' }, el('b', {}, 'انتبه: '), 'دم بالبلغم يحتاج طوارئ.')].filter(Boolean),
    noteCard(),
    el('section', { className: 'card er' }, el('h2', {}, 'طوارئ فوراً'), el('p', {}, P.er)),
    ...(P.tips || []).map(t => el('details', { className: 'card' }, el('summary', {}, t.t), el('ul', {}, t.l.map(x => el('li', {}, x))))),
    changesCard(),
    el('section', { className: 'card' }, el('h2', {}, 'للطبيب'), el('p', { className: 'mute' }, 'ملخص الجرعات والأعراض لحد اليوم.'),
      el('div', { className: 'row' }, el('button', { className: 'main', onclick: copySummary }, 'انسخ الملخص'),
        el('button', { className: 'link', onclick: () => { if (confirm('تمسح الجدول وكل التسجيلات من هذا الجهاز؟')) { S = blank(); localStorage.removeItem(KEY); render(); } } }, 'امسح كلشي'))),
    el('p', { className: 'mute' }, 'كل شي محفوظ بهذا المتصفح فقط. مسح بيانات المتصفح يمسح التسجيلات.'));
  if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
  scrollTo(0, y);
}

async function start() {
  if (location.hash.startsWith('#s=')) { const h = location.hash; history.replaceState(null, '', location.pathname); await load(h); }
  if (S.plan) day = todayIndex();
  render();
}
addEventListener('hashchange', start);
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.plan && start.on !== iso(new Date())) { start.on = iso(new Date()); day = todayIndex(); render(); } });
start.on = iso(new Date());
start();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
