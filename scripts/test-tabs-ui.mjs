/**
 * The tabs of phase 7c in a browser (docs/build/redesign-7c.md, 8): one frame, and each builder adds the tabs they build.
 *
 * What every tab is held to, at 1280, 700 and 390 (a phone, touch), on fixtures, with no server behind it:
 *   - nothing scrolls sideways; no native select; confirm(), prompt() and alert() are never called;
 *   - the same answer again writes nothing in the page; typed words and the scroll are kept through a refresh;
 *   - at rest nothing is drawn: no timer, no frame, no animation, no change;
 *   - Back goes one step up, from the thing to its list, before it leaves the tab;
 *   - no error from a script.
 *
 * ADD A TAB: one entry in TABS below, in your part of the list.
 *   { name: 'Services',
 *     css: ['services.css'],                       // files of src/design-system, after ds.css
 *     scripts: ['crundi-services.js'],             // files of app/vendor, after crundi-icons, crundi-ds and crundi-toast
 *     api: (method, path, body, q) => ({ ok: true, … }),   // what the server says; undefined is a 404. window.CALLS has each call
 *     mount: `window.TAB = CrundiServices.mount(document.getElementById('host'), { apiFetch: fetch });`,   // browser code
 *     ready: `$('.ds-lrow')`,                      // true once the first answer is drawn
 *     refresh: `TAB.changed()`,                    // what an event or a poll does: the same answer again
 *     type: `.ds-search input`,                    // a field whose words must survive a refresh (left out: none); typed: what is typed there
 *     open: `click($('.ds-lrow'))`, opened: `$('.ds-cols.is-open')`, back: `TAB.back()`, closed: `!$('.ds-cols.is-open')`,   // left out: nothing opens
 *     wide: ':not(*)',                             // a selector for what may scroll sideways (a wide table)
 *     more: async ({ run, ok, at, w, mobile, shot }) => { … } }   // your own checks: run(code) gives what the browser code returns; mouse({ action, x, y }) is real input
 * A tab that is still inside src/webapp-html.js sets page: true: the whole page is served, signed in, with `api` behind it,
 * `hash` is the tab to open (go to it in mount), and css and scripts are not needed. signedOut: true starts it with no
 * session; seed is browser code run before the page (what storage holds); offline: true leaves out the check at rest.
 *
 * TABS_UI_ONLY=Services runs one tab. TABS_UI_SHOTS=<folder> keeps a picture of each width (for a look, not a check);
 * TABS_UI_WIDE=1440 takes the widest at that width.
 * Skipped, loudly, on a machine with no headless browser. Windows-safe: \r\n is normalised, HOME and USERPROFILE point at a
 * temp folder.
 */
import { readFileSync, writeFileSync, existsSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { SIDE_SCROLL } from './side-scroll.mjs';
import { PAGE_WATCH, SETTLE } from './settle.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-tabs-ui-'));
const realHome = process.env.HOME, realProfile = process.env.USERPROFILE;
process.env.HOME = tmp;
process.env.USERPROFILE = tmp;
process.env.CRUNDI_DATA_DIR = join(tmp, 'data');
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
let passed = 0, failed = 0;
function ok(cond, name, detail) {
  if (cond) { passed++; console.log('  ok   ' + name); return; }
  failed++;
  console.log('  FAIL ' + name + (detail === undefined ? '' : '\n       ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 1200)));
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ═══ The tabs ═══
const TABS = [];

// ─── Web shell: the parts themselves (round 0), put together as a tab ───
const LONG = Array.from({ length: 60 }, (_, i) => ({ name: 'Service ' + (i + 1), cmd: 'npm run dev -- --port ' + (4300 + i), on: i % 3 === 0 }));
TABS.push({
  name: 'parts',
  api: (m, p) => (p === '/api/things' ? { ok: true, list: LONG } : undefined),
  mount: `
    const D = CrundiDS, mk = (t, c, p) => { const n = document.createElement(t); if (c) n.className = c; if (p) p.appendChild(n); return n; };
    const host = document.getElementById('host'), view = mk('div', 'ds ds-view', host), bar = mk('div', 'ds-bar', view);
    mk('span', 'ds-bar__t', bar).textContent = 'Services';
    const sum = mk('span', 'ds-t-meta', bar); sum.textContent = '20 of 60 running';
    mk('span', 'ds-bar__sp', bar);
    let q = '', seen = '', rows = [];
    const T = window.TAB = { asked: [], retried: 0 };
    T.search = D.search({ placeholder: 'Search services', onInput: (v) => { T.asked.push(v); q = v.toLowerCase(); draw(); } });
    bar.appendChild(T.search);
    const add = mk('button', 'ds-btn ds-btn--primary ds-btn--sm', bar); add.type = 'button'; add.textContent = 'Add';
    const cols = mk('div', 'ds-cols', view), list = mk('div', 'ds-cols__list', cols), main = mk('div', 'ds-cols__main', cols);
    const load = D.loading(); list.appendChild(load);
    const dbar = mk('div', 'ds-bar', main), bk = mk('button', 'ds-ib ds-bar__back', dbar); bk.type = 'button'; bk.setAttribute('aria-label', 'Back'); bk.innerHTML = D.ic('arrow-left');
    bk.onclick = () => T.back(); let cr = null;
    const page = mk('div', 'ds-page', main), col = mk('div', 'ds-page__col', page);
    T.notice = D.failed('Could not read the log', () => new Promise((r) => { T.retried++; T.settle = r; })); col.appendChild(T.notice);
    const kvc = mk('div', 'ds-card ds-card--list', col);
    T.kv = D.kv([{ k: 'Address', v: 'https://harbour.example.com/a/rather/long/address/that/wraps/on/a/phone', copy: true }, { k: 'Port', v: '4310' }]); kvc.appendChild(T.kv);
    const sc = mk('div', 'ds-card ds-card--list', col);
    const sw = mk('button', 'ds-switch'); sw.type = 'button'; sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', 'false'); mk('span', 'ds-switch__knob', sw); sw.onclick = () => sw.setAttribute('aria-checked', String(sw.getAttribute('aria-checked') !== 'true'));
    T.sw = sw; T.sel = D.select({ options: [['ask', 'Ask'], ['auto', 'Auto']], value: 'ask' });
    T.set = D.set({ label: 'Start with the server', desc: 'Also after an update', control: sw }); sc.appendChild(T.set);
    sc.appendChild(D.set({ label: 'Permission mode', control: T.sel }));
    T.go = D.set({ label: 'PIN', value: 'Not set', onClick: () => { T.went = true; } }); sc.appendChild(T.go);
    T.pass = D.field({ kind: 'secret', value: 'correct horse' }); T.pset = D.set({ label: 'Passphrase', stack: true, control: T.pass }); sc.appendChild(T.pset);
    const chg = mk('button', 'ds-btn ds-btn--sm'); chg.type = 'button'; chg.textContent = 'Change'; sc.appendChild(D.set({ label: 'Folder', control: chg })); T.chg = chg;
    T.pre = D.pre({ text: Array.from({ length: 80 }, (_, i) => 'line ' + (i + 1)).join('\\n') + '\\n', label: 'Log' }); col.appendChild(T.pre);
    function draw() {
      const next = rows.filter((x) => !q || x.name.toLowerCase().includes(q)), sig = JSON.stringify(next);
      if (sig === seen) return;
      seen = sig; list.textContent = '';
      if (!next.length) { list.appendChild(D.empty({ icon: 'search', title: 'Nothing matches \\u201c' + q + '\\u201d' })); return; }
      next.forEach((x) => list.appendChild(D.lrow({ dot: x.on ? 'ok' : 'idle', name: x.name, sub: [{ mono: x.cmd }], onClick: () => T.open(x) })));
    }
    T.open = (x) => { if (cr) cr.remove(); cr = D.crumbs([{ text: x.name }]); bk.after(cr); cols.classList.add('is-open'); T.pre.toEnd(); };
    T.back = () => { cols.classList.remove('is-open'); };
    T.changed = async () => { rows = (await (await fetch('/api/things')).json()).list; draw(); T.kv.set([{ k: 'Address', v: 'https://harbour.example.com/a/rather/long/address/that/wraps/on/a/phone', copy: true }, { k: 'Port', v: '4310' }]); T.set.setDesc('Also after an update'); T.go.setValue('Not set'); };
    T.changed();`,
  ready: `$$('.ds-lrow').length === 60`,
  refresh: `TAB.changed()`,
  type: `.ds-set--stack input`,
  open: `click($$('.ds-lrow')[30])`, opened: `$('.ds-cols.is-open')`, back: `click($('.ds-bar__back') || { dispatchEvent() { TAB.back(); } })`, closed: `!$('.ds-cols.is-open')`,
  more: async ({ run, ok, at, w, mobile, shot }) => {
    const small = w < 560;
    let r = await run(`const box = (s) => { const n = $(s); if (!n) return null; const b = n.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; }; TAB.open({ name: 'Service 1' }); await idle(); const o = { bar: box('.ds-bar'), list: box('.ds-cols__list'), main: box('.ds-cols__main'), back: !!$('.ds-bar__back'), set: box('.ds-set'), kv: box('.ds-kv__r:nth-child(2)'), col: box('.ds-page__col'), pre: box('.ds-pre__t') }; TAB.back(); await idle(); o.list1 = box('.ds-cols__list'); o.main1 = box('.ds-cols__main'); return o;`);
    ok(w >= 760 ? r.list && r.list[0] === 300 && r.main && !r.back && r.main1 : !r.list && r.main[0] === w && r.back && r.list1[0] === w && !r.main1, at + 'from 760 the list is 300 beside the detail with no Back; under it one at a time, with Back', r);
    ok(r.bar[1] === 49 || r.bar[1] === 48, at + 'the bar is 48', r.bar);
    ok(r.set[1] >= (w <= 640 ? 56 : 48) && r.kv[1] === 32 && r.pre[1] === 320 && r.col[0] <= 880, at + 'a setting row is 48 (56 on the phone), a key and its value 32, output at most 320, the column at most 880', r);

    // Search: a field in the bar, or an icon that opens a row of its own.
    r = await run(`const s = TAB.search, i = s.input, b0 = $('.ds-cols').getBoundingClientRect().top; const o = { shown0: i.getClientRects().length > 0 }; if (!o.shown0) click($('.ds-search__open')); o.focus = document.activeElement === i || o.shown0; o.push = $('.ds-cols').getBoundingClientRect().top - b0; o.w = Math.round(i.closest('.ds-field').getBoundingClientRect().width);
      i.focus(); put(i, 'service 60'); await idle(); o.n = $$('.ds-lrow').length; put(i, 'zzz'); await idle(); o.none = ($('.ds-empty') || {}).textContent; key('Escape'); await idle(); o.back = $$('.ds-lrow').length; o.value = i.value; key('Escape'); await idle(); o.open = s.classList.contains('is-open'); o.at = Math.round($('.ds-cols').getBoundingClientRect().top - b0); o.asked = TAB.asked; return o;`);
    ok(small ? !r.shown0 && r.push === 48 && r.w === w - 24 : r.shown0 && r.push === 0 && r.w === 220, at + (small ? 'search is an icon that opens a row as wide as the screen, and the list makes room for it' : 'search is a field of 220 in the bar'), r);
    ok(r.focus && r.n === 1 && /Nothing matches “zzz”/.test(r.none || '') && r.back === 60 && r.value === '' && !r.open && r.at === 0 && same(r.asked, ['service 60', 'zzz', '']), at + 'it filters as one types, says when nothing matches, and Esc clears it, then closes it', r);

    // The setting rows.
    r = await run(`TAB.open({ name: 'Service 1' }); const lab = [...document.querySelectorAll('.ds-set__l')]; const named = (n) => (n.getAttribute('aria-labelledby') || '').split(' ').map((i) => (document.getElementById(i) || {}).textContent).join(' ');
      const o = { sw: named(TAB.sw), sel: named(TAB.sel), pass: named(TAB.pass.input), chg: named(TAB.chg), desc: (document.getElementById(TAB.sw.getAttribute('aria-describedby')) || {}).textContent };
      lab[0].click(); o.on = TAB.sw.getAttribute('aria-checked'); lab[1].click(); o.selFocus = document.activeElement === TAB.sel && !$('.ds-menu, .ds-sheet'); click(TAB.go); o.went = TAB.went;
      TAB.pset.setError('Too short'); o.err = $('.ds-set__e').textContent; o.bad = TAB.pass.input.getAttribute('aria-invalid'); TAB.pset.setError(''); o.gone = !$('.ds-set__e') && !TAB.pass.input.hasAttribute('aria-invalid');
      const eye = $('.ds-field__eye'); o.type0 = TAB.pass.input.type; eye.click(); o.type1 = TAB.pass.input.type; o.eye = eye.getAttribute('aria-label'); eye.click(); o.type2 = TAB.pass.input.type; TAB.set.setOff(true); o.off = TAB.sw.disabled; TAB.set.setOff(false); return o;`);
    ok(r.sw === 'Start with the server' && r.sel === 'Permission mode Ask' && r.pass === 'Passphrase' && r.chg === 'Folder Change' && r.desc === 'Also after an update', at + 'a row names and describes its control', r);
    ok(r.on === 'true' && r.selFocus && r.went && r.off, at + 'pressing the name turns the switch, puts the focus on a select, and a row with a chevron opens', r);
    ok(r.err === 'Too short' && r.bad === 'true' && r.gone && same([r.type0, r.type1, r.type2, r.eye], ['password', 'text', 'password', 'Hide']), at + 'what is wrong is said under it and goes again; the eye shows and hides', r);

    // Output, Copy, Retry.
    r = await run(`TAB.open({ name: 'Service 1' }); TAB.pre.toEnd(); const t = $('.ds-pre__t'), end = () => Math.round(t.scrollHeight - t.scrollTop - t.clientHeight); const o = {}; TAB.pre.append('more\\n'.repeat(5)); o.follows = end(); t.scrollTop = 40; TAB.pre.append('late\\n', 'err'); o.stays = t.scrollTop; o.err = getComputedStyle($('.ds-pre__e')).color; t.scrollTop = t.scrollHeight; TAB.pre.append('x\\n'); o.again = end();
      const got = []; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (s) => { got.push(s); return Promise.resolve(); } } }); $('.ds-kv__r .ds-ib').click(); $('.ds-pre__copy').click(); await idle(); o.kv = got[0]; o.log = (got[1] || '').slice(0, 7) + (got[1] || '').slice(-7); o.toast = (document.querySelector('.ds-toast') || {}).textContent;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }); document.execCommand = (c) => { got.push(c + ':' + document.activeElement.value); return true; }; await CrundiDS.copy('older way'); o.old = got[2];
      const b = TAB.notice.querySelector('button'); b.click(); b.click(); await idle(); o.busy = b.getAttribute('aria-busy'); TAB.settle(); await idle(); o.free = !b.hasAttribute('aria-busy'); o.retried = TAB.retried; TAB.retried = 0; return o;`);
    ok(r.follows <= 1 && r.stays === 40 && r.again <= 1 && r.err === 'rgb(208, 115, 108)', at + 'output follows its end until it is scrolled up; stderr is --bad', r);
    ok(/^https:\/\/harbour/.test(r.kv || '') && r.log === 'line 1\nlate\nx\n' && r.toast === 'Copied' && r.old === 'copy:older way', at + 'Copy takes the value or all of the output and says Copied, on a page with no clipboard too', r);
    ok(r.busy === 'true' && r.free && r.retried === 1, at + 'Retry runs once and spins until it is done', r);

    // The form's new kinds.
    r = await run(`const out = []; const p = CrundiDS.form({ title: 'Add', okLabel: 'Add', fields: [{ name: 'name', label: 'Name', required: true }, { kind: 'note', text: 'Only this server can read it' }, { name: 'value', label: 'Value', kind: 'secret', lines: 3, required: true }, { name: 'pin', label: 'PIN', kind: 'secret', numeric: true, max: 8, check: (v) => v.length < 4 ? 'From 4 to 8 digits' : '' }, { name: 'mins', label: 'After', kind: 'number', min: 1, max: 60, unit: 'minutes' }, { name: 'day', label: 'Day', kind: 'date', value: '2026-12-24' }, { name: 'at', label: 'Time', kind: 'time' }] });
      const d = await wait(() => $('.ds-dlg.is-open')), f = (n) => d.querySelector('[name=' + n + ']'), good = () => !d.querySelector('[data-ds-dlg=ok]').disabled, o = { ok0: good(), note: [...d.querySelectorAll('.ds-dlg__p')].map((n) => n.textContent).join('|'), hid: getComputedStyle(f('value')).webkitTextSecurity, types: [f('pin').type].concat(['day', 'at'].map((n) => f(n).tagName + ' ' + f(n).textContent)) };
      put(f('name'), 'STRIPE'); put(f('value'), 'a\\nb'); o.ok1 = good(); put(f('pin'), '12a'); o.pin = f('pin').value; o.why = [...d.querySelectorAll('.ds-dlg__err')].filter((n) => !n.hidden).map((n) => n.textContent).join('|'); o.ok2 = good(); put(f('pin'), '1234'); put(f('mins'), '90'); o.far = [...d.querySelectorAll('.ds-dlg__err')].filter((n) => !n.hidden).map((n) => n.textContent).join('|'); put(f('mins'), 'x'); o.nan = [...d.querySelectorAll('.ds-dlg__err')].filter((n) => !n.hidden).map((n) => n.textContent).join('|'); put(f('mins'), '59'); f('mins').focus(); key('ArrowUp'); key('ArrowUp'); o.step = f('mins').value;
      o.h = Math.round(f('name').closest('.ds-field').getBoundingClientRect().height); o.over = d.scrollWidth > d.clientWidth; d.querySelector('[data-ds-dlg=ok]').click(); o.got = await p; return o;`);
    ok(!r.ok0 && r.ok1 && !r.ok2 && r.pin === '12' && r.why === 'From 4 to 8 digits' && r.far === 'From 1 to 60' && r.nan === 'Enter a number' && r.step === '60', at + 'a form waits for what it needs, takes digits only in a PIN, and says what is wrong with a number', r);
    ok(same(r.got, { name: 'STRIPE', value: 'a\nb', pin: '1234', mins: 60, day: '2026-12-24', at: '' }) && r.note === 'Only this server can read it' && r.hid === 'disc' && same(r.types, ['password', 'BUTTON Thu 24 Dec 2026', 'BUTTON Not set']) && r.h === (w <= 640 ? 40 : 32) && !r.over, at + 'hidden, number, date, time and note give their values; fields are 32, 40 on the phone', r);

    // An onOk that opens the next dialog: the form under it goes, the new one stays, and nothing is left behind (F46).
    r = await run(`const o = {}; const from = $$('.ds-bar button')[0]; from.focus(); let q = null; const p = CrundiDS.form({ title: 'First', okLabel: 'Next', fields: [{ name: 'a', label: 'A', value: 'x' }], onOk: () => { q = CrundiDS.ask({ title: 'Second?', body: 'Really.', confirm: 'Do it' }); return { done: true }; } });
      const d = await wait(() => $('.ds-dlg.is-open')); await idle(); d.querySelector('[data-ds-dlg=ok]').click(); await wait(() => /Second/.test(($('.ds-dlg.is-open') || {}).textContent || '')); await p; await idle(400); const all = $$('.ds-dlg'); o.n = all.length; o.t = /Second\\?/.test((all[0] || {}).textContent || ''); o.scrim = $$('.ds-scrim').length; const at = all[0].getBoundingClientRect(); o.top = all[0].contains(document.elementFromPoint(at.left + at.width / 2, at.top + 12));
      all[0].querySelector('[data-ds-dlg=ok]').click(); o.yes = await q; await idle(400); o.left = document.querySelectorAll('.ds-dlg, .ds-scrim').length; o.scroll = getComputedStyle(document.body).overflow; o.back = document.activeElement === from; return o;`);
    ok(r.n === 1 && r.t && r.scrim === 1 && r.top && r.yes === true && r.left === 0 && r.scroll !== 'hidden' && r.back, at + 'a form whose OK opens another dialog closes under it, and the focus and the scroll come back', r);

    // Words in a form of five fields or more are asked about before Esc drops them; with nothing typed it just closes (ruling 34).
    r = await run(`const o = {}; const F = () => CrundiDS.form({ title: 'Five', okLabel: 'Save', fields: ['a', 'b', 'c', 'd', 'e'].map((n) => ({ name: n, label: n.toUpperCase() })) }); let p = F(); await wait(() => $('.ds-dlg.is-open')); await idle(); $('.ds-dlg [name=a]').focus(); key('Escape'); o.none = await p; await wait(() => !$('.ds-dlg'));
      p = F(); let d = await wait(() => $('.ds-dlg.is-open')); await idle(); put(d.querySelector('[name=c]'), 'kept words'); d.querySelector('[name=c]').focus(); key('Escape'); await wait(() => $$('.ds-dlg.is-open').length === 2); const top = () => $$('.ds-dlg.is-open').pop(); o.words = top().textContent; [...top().querySelectorAll('.ds-btn')].find((b) => b.textContent === 'Stay').click(); await wait(() => $$('.ds-dlg.is-open').length === 1); await idle(400); o.kept = d.querySelector('[name=c]').value;
      d.querySelector('[name=c]').focus(); key('Escape'); await wait(() => $$('.ds-dlg.is-open').length === 2); [...top().querySelectorAll('.ds-btn')].find((b) => b.textContent === 'Leave').click(); o.got = await p; await wait(() => !$('.ds-dlg')); await idle(400); o.left = document.querySelectorAll('.ds-dlg, .ds-scrim').length; return o;`);
    ok(r.none === null && /Leave this page\?.*What you changed here is not saved\./.test(r.words || '') && r.kept === 'kept words' && r.got === null && r.left === 0, at + 'a long form with words in it asks before Esc drops them; an untouched one just closes', r);

    // The same with text areas and a box of the caller's own in it, and by Cancel and a press outside; two short fields do not ask.
    r = await run(`const o = {}; const box = document.createElement('div'), own = CrundiDS.field({ label: 'Folder', named: true }); box.appendChild(own); const F = () => CrundiDS.form({ title: 'Add', okLabel: 'Add', extra: box, fields: [{ name: 'name', label: 'Name' }, { name: 'value', label: 'Value', kind: 'secret', lines: 3 }, { name: 'about', label: 'About', kind: 'area', rows: 2, cls: 'mine' }, { name: 'pin', label: 'PIN' }] });
      const top = () => $$('.ds-dlg.is-open').pop(), two = () => wait(() => $$('.ds-dlg.is-open').length === 2), one = () => wait(() => $$('.ds-dlg.is-open').length === 1), pick = (t) => [...top().querySelectorAll('.ds-btn')].find((b) => b.textContent === t).click();
      const p = F(), d = await wait(() => $('.ds-dlg.is-open')); await idle(); o.h = ['value', 'about'].map((n) => Math.round(d.querySelector('[name=' + n + ']').getBoundingClientRect().height)); o.cls = !!d.querySelector('.mine'); put(own.input, '/srv/here'); d.querySelector('[data-ds-dlg=cancel]').click(); await two(); o.own = top().textContent; pick('Stay'); await one(); await idle(300); put(d.querySelector('[name=value]'), 'a\\nb'); put(d.querySelector('[name=about]'), 'what for'); const sc = $$('.ds-scrim')[0]; click(sc); await two(); o.out = /Leave this page/.test(top().textContent); pick('Stay'); await one(); await idle(300);
      o.kept = [own.input.value, d.querySelector('[name=value]').value, d.querySelector('[name=about]').value]; d.querySelector('[data-ds-dlg=cancel]').click(); await two(); pick('Leave'); o.got = await p; await wait(() => !$('.ds-dlg'));
      const q = CrundiDS.form({ title: 'Two', okLabel: 'Save', fields: [{ name: 'a', label: 'A' }, { name: 'b', label: 'B' }] }), e = await wait(() => $('.ds-dlg.is-open')); await idle(); put(e.querySelector('[name=a]'), 'x'); e.querySelector('[data-ds-dlg=cancel]').click(); o.short = await q; await wait(() => !$('.ds-dlg')); await idle(300); o.left = document.querySelectorAll('.ds-dlg, .ds-scrim').length; return o;`);
    ok(/Leave this page\?/.test(r.own || '') && r.out && same(r.kept, ['/srv/here', 'a\nb', 'what for']) && r.got === null && r.short === null && r.left === 0, at + 'so do Cancel and a press outside, for text areas and the caller’s own box too; Stay keeps every word; a short form just closes', r);

    ok(r.h && r.h[0] >= 84 && r.h[0] <= 90 && r.h[1] >= 64 && r.h[1] <= 70 && r.cls, at + 'a text area in a form is as high as its rows, and keeps a class of its own', r);

    // The date and time picker (1.4): what it says, the keys, the limits, one change when it closes, the focus back on the field.
    const W = `const mkw = (o) => { if (window.WH) WH.remove(); window.CH = []; const n = window.WH = CrundiDS.when(Object.assign({ label: 'Starts', onChange: (v) => CH.push(v) }, o)); n.addEventListener('change', () => CH.push('change')); const b = $('.ds-bar'); b.insertBefore(n, b.lastChild); return n; };
      const pk = () => $('.ds-pop--when, .ds-sheet--when'), gone = () => wait(() => !document.querySelector('.ds-pop--when, .ds-sheet--when')), on = () => (document.activeElement.getAttribute('aria-label') || document.activeElement.textContent || '');
      const days = () => $$('.ds-when__d'), sel = () => $$('.ds-when [aria-selected=true]').map((x) => x.textContent).join(':'), month = () => $('.ds-when__m').textContent, foot = (t) => $$('.ds-when__foot .ds-btn').find((x) => x.textContent === t);`;
    // (Measured once it has opened: at 390 the sheet rises, and a busy machine was still moving it at a fixed 250 ms.)
    r = await run(W + `const n = mkw({ kind: 'date', value: '2026-12-24' }); const o = { text: n.textContent, name: n.getAttribute('aria-label') }; n.focus(); key('ArrowDown'); await wait(pk); await idle(); await settle();
      o.at = on(); o.n = days().length; o.month = month(); o.sel = sel(); o.pop = !!$('.ds-pop--when'); o.title = ($('.ds-sheet__title') || {}).textContent; o.exp = n.getAttribute('aria-expanded'); const b = days()[0].getBoundingClientRect(), p = pk().getBoundingClientRect(); o.cell = [Math.round(b.width), Math.round(b.height)]; o.in = p.left >= 0 && p.right <= innerWidth && p.bottom <= innerHeight + 1; o.wide = pk().scrollWidth > pk().clientWidth;
      const step = []; for (const k of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'PageUp', 'PageDown', 'PageDown', 'PageDown']) { key(k); step.push(on()); } o.step = step; key('Home'); const h = on(); key('End'); o.week = [h, on()]; o.month2 = month(); o.none = CH.slice(); key('Escape'); await gone(); o.kept = n.value; o.back = document.activeElement === n; o.exp2 = n.getAttribute('aria-expanded'); o.ch = CH.slice(); return o;`);
    ok(r.text === 'Thu 24 Dec 2026' && r.name === 'Starts, Thu 24 Dec 2026' && r.at === 'Thursday 24 December 2026' && r.n === 42 && r.month === 'December 2026' && r.sel === '24' && r.exp === 'true' && r.in && !r.wide && (w <= 640 ? !r.pop && r.title === 'Starts' : r.pop), at + 'a day opens on its month, the focus on the day, in ' + (w <= 640 ? 'a sheet with the label' : 'a popover'), r);
    ok(mobile ? r.cell[1] === 44 && r.cell[0] >= 40 : same(r.cell, [32, 32]), at + 'its cells are 32, 44 to a finger', r.cell);
    ok(same(r.step, ['Friday 25 December 2026', 'Friday 1 January 2027', 'Thursday 31 December 2026', 'Thursday 24 December 2026', 'Tuesday 24 November 2026', 'Thursday 24 December 2026', 'Sunday 24 January 2027', 'Wednesday 24 February 2027']) && r.month2 === 'February 2027' && /^(Mon|Sun|Sat|Fri)/.test(r.week[0]) && r.week[0] !== r.week[1], at + 'the arrows go a day and a week, Page Up and Down a month, Home and End the week', r);
    ok(r.kept === '2026-12-24' && r.back && r.exp2 === 'false' && same(r.ch, []), at + 'Esc keeps the day, says nothing changed, and the focus is back on the field', r);

    r = await run(W + `const n = mkw({ kind: 'date', value: '2026-12-10', min: '2026-12-07', max: '2026-12-28', optional: true }); const o = {}; n.focus(); key('ArrowDown'); await wait(pk); await idle(); o.off = days().filter((x) => x.disabled).length; o.nav = $$('.ds-when__h button').map((x) => x.disabled); key('PageUp'); o.low = on(); key('PageDown'); o.high = on(); document.activeElement.click(); await gone(); o.v = n.value; o.ch = CH.slice(); o.back = document.activeElement === n;
      click(n); await wait(pk); await idle(); o.clear = !!foot('Clear'); o.done = !!foot('Done'); foot('Clear').click(); await gone(); o.none = n.textContent; o.v2 = n.value; o.ch2 = CH.slice(2); click(n); await wait(pk); await idle(); o.clear2 = !!foot('Clear'); o.sel = sel(); click(n); key('Escape'); await gone(); o.v3 = n.value; return o;`);
    ok(r.off === 20 && same(r.nav, [true, true]) && r.low === 'Monday 7 December 2026' && r.high === 'Monday 28 December 2026', at + 'what is out of its limits cannot be reached', r);
    ok(r.v === '2026-12-28' && same(r.ch, ['change', '2026-12-28']) && r.back && r.clear && !r.done && r.none === 'Not set' && r.v2 === '' && same(r.ch2, ['change', '']) && !r.clear2 && r.sel === '' && r.v3 === '', at + 'a day chosen closes it with one change; Clear is there where there is something to clear', r);

    r = await run(W + `const n = mkw({ kind: 'time', value: '09:00' }); const o = {}; n.focus(); key('ArrowDown'); await wait(pk); await idle(); const i = $('.ds-when input'); o.focus = document.activeElement === i; o.mode = i.inputMode; o.opts = $$('.ds-when__o').length; o.sel = sel(); const seen = (x) => { const c = x.parentNode.getBoundingClientRect(), b = x.getBoundingClientRect(); return b.top >= c.top - 1 && b.bottom <= c.bottom + 1; }; o.seen = $$('.ds-when__o[aria-selected=true]').every(seen);
      put(i, '1'); o.one = sel(); put(i, '907'); o.typed = sel(); o.none = CH.slice(); key('Enter'); await gone(); o.v = n.value; o.text = n.textContent; o.ch = CH.slice(); o.back = document.activeElement === n;
      click(n); await wait(pk); await idle(); put($('.ds-when input'), '2561'); $('.ds-when input').focus(); key('Enter'); await idle(100); o.bad = !!pk() && $('.ds-when .ds-field').classList.contains('is-invalid'); put($('.ds-when input'), '17:45'); o.good = !$('.ds-when .ds-field').classList.contains('is-invalid'); o.seen2 = $$('.ds-when__o[aria-selected=true]').every(seen); key('ArrowDown'); o.hour = on(); key('ArrowUp'); key('Enter'); o.min = on(); key('ArrowDown'); key('Enter'); o.done = on(); document.activeElement.click(); await gone(); o.v2 = n.value;
      click(n); await wait(pk); await idle(); const t0 = CH.length; $$('.ds-when__o')[8].click(); $$('.ds-when__o')[24].click(); o.open = !!pk(); foot('Done').click(); await gone(); o.v3 = n.value; o.ch3 = CH.slice(t0); return o;`);
    ok(r.focus === (w > 640 || r.focus) && r.mode === 'numeric' && r.opts === 36 && r.sel === '09:00' && r.seen, at + 'a time: 24 hours, minutes by five, at its value', r);
    ok(r.one === '09:00' && r.typed === '09' && same(r.none, []) && r.v === '09:07' && r.text === '09:07' && same(r.ch, ['change', '09:07']) && r.back && r.bad && r.good && r.seen2, at + 'any minute is typed over the columns; what is no time stays open and says so', r);
    ok(r.hour === '17' && r.min === '45' && r.done === 'Done' && r.v2 === '16:50' && r.open && r.v3 === '08:00' && same(r.ch3, ['change', '08:00']), at + 'its columns work by the arrows and Enter, and by a press; one change at Done', r);

    r = await run(W + `const n = mkw({ kind: 'datetime', value: '2026-12-31T18:00', min: '2026-12-20' }); const o = { text: n.textContent }; click(n); await wait(pk); await idle(); const c = $('.ds-when__cal').getBoundingClientRect(), t = $('.ds-when__t').getBoundingClientRect(), p = pk().getBoundingClientRect(); o.side = t.left >= c.right; o.under = t.top >= c.bottom; o.in = p.left >= 0 && p.right <= innerWidth && p.top >= 0 && p.bottom <= innerHeight + 1; o.wide = pk().scrollWidth > pk().clientWidth; days().find((x) => /^Friday 25 December/.test(x.getAttribute('aria-label'))).click(); o.open = !!pk(); $$('.ds-when__o')[7].click(); foot('Done').click(); await gone(); o.v = n.value; o.ch = CH.slice();
      const m = mkw({ kind: 'datetime' }); click(m); await wait(pk); await idle(); o.sel = sel(); o.now = $$('.ds-when__d--today').length; foot('Done').click(); await gone(); const d = new Date(); o.now1 = m.value === d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + 'T09:00'; m.value = '2026-02-31T10:00'; o.no = m.value; WH.remove(); window.WH = null; return o;`);
    ok(r.text === 'Thu 31 Dec 2026, 18:00' && r.in && !r.wide && (w <= 640 ? r.under : r.side) && r.open && r.v === '2026-12-25T07:00' && same(r.ch, ['change', '2026-12-25T07:00']), at + 'a day and a time ' + (w <= 640 ? 'under each other' : 'side by side') + ', taken with Done', r);
    ok(r.sel === '' && r.now === 1 && r.now1 && r.no === '', at + 'nothing chosen: today at 09:00 with Done; a day that does not exist is none', r);

    // Over a dialog: Esc closes the picker, not the form under it.
    r = await run(W + `const p = CrundiDS.form({ title: 'Snooze', okLabel: 'Snooze', fields: [{ name: 'till', label: 'Until', kind: 'datetime', value: '2026-12-24T09:00', required: true }] }); const d = await wait(() => $('.ds-dlg.is-open')), n = d.querySelector('[name=till]'); n.focus(); key('ArrowDown'); await wait(pk); const onDay = () => document.elementFromPoint(...((b) => [b.left + b.width / 2, b.top + b.height / 2])($$('.ds-when__d')[10].getBoundingClientRect())); await wait(onDay); await idle(); const o = { over: (onDay() || {}).className }; key('Escape'); await gone(); await idle(); o.form = !!$('.ds-dlg.is-open'); o.back = document.activeElement === n; click(n); await wait(pk); await idle(); $$('.ds-when__o')[10].click(); foot('Done').click(); await gone(); d.querySelector('[data-ds-dlg=ok]').click(); o.got = await p; await idle(400); o.left = document.querySelectorAll('.ds-when, .ds-dlg.is-open, .ds-scrim.is-open').length; return o;`);
    ok(/ds-when__d/.test(r.over || '') && r.form && r.back && same(r.got, { till: '2026-12-24T10:00' }) && r.left === 0, at + 'in a form it opens over it, Esc closes the picker alone, and nothing is left behind', r);
    { await run(W + `const n = mkw({ kind: 'datetime', value: '2026-12-31T18:00', optional: true }); click(n); await wait(pk); await idle(400); return 1;`); await shot('when'); await run(`key('Escape'); await idle(400); WH.remove(); return 1;`); }
  },
});

// ─── Web shell: Settings, sign-in and the screens around the tabs ───
const ST_AT = Date.parse('2026-12-21T09:02:00Z');
const ST = { old: false, factory: false, lock: { on: false, mode: 'full' }, kid: {}, sent: [], x: {} };     // x: another answer for a path, (m, body, qs) => it
const ST_KID = () => ({ ok: true, on: false, since: 0, pinSet: true, by: '', paused: false, extraMinutes: 0, playing: '', asks: [], instructions: '# Kid mode\n', parentName: '', ...ST.kid });
const ST_VOICE = { ok: true, model: 'haiku', brain: 'api', billingDay: 1, periodStart: '2026-12-01', nextReset: '2027-01-01', deepgramBillingDay: 1, deepgramPeriodStart: '2026-12-01', deepgramNextReset: '2027-01-01', pauseMs: 2000, speechRate: 1, effort: 'low', efforts: ['low', 'medium', 'high'], volume: 100, adminMode: false, adminCapable: false, ownerOnly: true,
  away: { on: false, allow: ['chats'] }, awayClasses: [{ id: 'chats', label: 'Message, start and close Claude chats' }, { id: 'kanban', label: 'Add, change and move kanban cards' }], screenCloseSeconds: 60, cliIdleMinutes: 30, models: [{ id: 'haiku', label: 'Claude Haiku', efforts: ['low', 'medium', 'high'], apiDefaultEffort: 'medium' }],
  anthropicKeySet: true, deepgramKeySet: true, anthropicAdminKeySet: false, ttsVoice: '', monthlyLimitUsd: 50, deepgramLimitUsd: 200, limitReached: false, deepgramLimitReached: false, spend: { month: '2026-12-01', deepgramMonth: '2026-12-01', claudeUsd: 4.2, deepgramUsd: 1.1, turns: 12, totalUsd: 5.3 }, kidMode: { on: false, pinSet: true }, kidVoice: '', kidSpeechRate: 1, kidReflex: true, kidChattiness: 'normal', kidPauseMs: 3200, kidGames: { improve: true, from: '01:00', to: '05:00' } };
const LONG_WORDS = 'Build and test a project on a machine running Crundi, working through its own tools instead of shelling out: services, forwards, tunnels, the browser, secrets, the board and the mind map. Platform-specific throughout, since paths, shells and port checks differ. ' + 'Use whenever a long-running process is started or shown to somebody on a phone, a real browser is driven, a credential is handled, or board state is read or written. '.repeat(4);
const ST_GET = {
  '/api/update/status': () => ({ ok: true, update: { current: '1.22.0', latest: '1.22.1', notesUrl: 'https://example.com/notes', available: true, checkedAt: ST_AT, error: '', applying: false, failure: null, blocker: '', channel: 'production', latestKind: 'production' }, log: '', canRestart: true }),
  '/api/claude-update/status': () => ({ ok: true, claude: { installed: '2.1.354', latest: '2.1.354', tested: '2.1.354', available: false, canUpdate: true, checkedAt: ST_AT, error: '' } }),
  '/api/settings': () => ({ ok: true, settings: { PROJECTS_DIR: '/srv/a/rather/long/folder/name/that/wraps/on/a/phone/projects', WEB_PORT: '0', CLOUDFLARE_TUNNEL_TOKEN: '', CLOUDFLARE_TUNNEL_URL: '', DATA_DIR: '' }, envPath: '/srv/crundi/.env', chatId: '', notifyPrefs: { serviceDown: 'always', ...(ST.factory ? { factory: 'away' } : {}) }, limitWarmup: { enabled: false, suspended: true }, queuedLimitReset: 0, systemPrompt: 'Be brief.', systemPromptMax: 8000, autoParkMinutes: 60, autoParkMin: 10 }),
  '/api/auth/config': () => ({ ok: true, telegram: false, password: true, google: false, github: false, passwordSet: true, telegramAvailable: false, oauth: { google: { configured: false }, github: { configured: false } }, callbackUrls: { google: 'https://harbour.example.com/g', github: 'https://harbour.example.com/h' }, telegramBot: { tokenSet: false, allowedUsername: '', botUsername: '', status: 'not-set-up', restartRequired: false } }),
  '/api/backup': () => ({ ok: true, storage: { endpoint: '', region: 'auto', bucket: '', prefix: 'crundi/', accessKeyId: '', pathStyle: true, hasSecret: false }, hasPassphrase: false, schedule: { enabled: true, frequency: 'weekly', time: '03:00', weekday: 0, everyHours: 12 }, keep: 14, configured: false, running: null, waiting: null, last: null, nextAt: null, timezone: 'Indian/Maldives', restored: null, staged: false, restoreAttempt: null, restartMode: '' }),
  '/api/claude-autocompact': () => ({ ok: true, models: [{ id: 'opus', full: 'claude-opus', name: 'Opus', window: 1000000, value: 'auto' }, { id: 'haiku', full: 'claude-haiku', name: 'Haiku', window: 200000, value: 200000 }], env: null, sizes: [200000, 300000, 400000] }),
  '/api/skills': () => ({ ok: true, skills: [{ scope: 'global', name: 'release-notes', description: 'Write the release notes from the merged pull requests since the last tag.', files: 1, origin: 'user' }, { scope: 'global', name: 'crundi', description: LONG_WORDS, files: 4, origin: 'bundled', readOnly: true }, { scope: 'project:atlas', name: 'deploy', description: 'Ship atlas.', files: 2, origin: 'user' }], scopes: [{ id: 'global', label: 'All projects', path: '/srv/skills' }, { id: 'project:atlas', label: 'atlas', path: '/srv/atlas' }], limits: { upload: 52428800, editable: 1048576, file: 26214400 } }),
  '/api/skills/detail': () => ({ ok: true, skill: { scope: 'global', name: 'release-notes', description: 'Write the release notes.', files: 1, origin: 'user', readOnly: false, modifiedAt: ST_AT }, path: '/srv/skills/release-notes', files: [{ path: 'SKILL.md', size: 156, mtime: ST_AT }] }),
  '/api/notify/channels': () => ({ ok: true, channels: [{ id: 'inbox', label: 'Crundi inbox', describe: 'Always on. Messages are kept here first.', available: true, enabled: true, alwaysOn: true }, { id: 'telegram', label: 'Telegram', describe: '', available: false, unavailableReason: 'No Telegram bot is configured.', enabled: false, telegram: { chatId: '', botStatus: 'not-set-up', tokenSet: false } }, { id: 'webpush', label: 'Browser notifications', describe: 'For browsers.', available: true, enabled: false }] }),
  '/api/auth/sessions': () => ({ ok: true, sessions: [{ id: 'a', current: true, createdAt: ST_AT, lastSeenAt: ST_AT, userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/152.0 Safari/537.36', ip: '10.0.0.2' }, { id: 'b', current: false, device: { name: 'Pixel 9' }, createdAt: ST_AT, lastSeenAt: ST_AT, userAgent: 'okhttp', ip: '10.0.0.3' }] }),
  '/api/push/mobile': () => ({ ok: true, hasKey: false, keyHint: '', relayUrl: 'https://relay.example.com', customRelay: false, contact: {}, keyHelp: 'Ask for one, then enter it in Settings.', devices: [], lastError: '' }),
  '/api/voice/settings': () => ST_VOICE,
  '/api/voice/brain-stats': () => ({ ok: true, brain: 'api', stats: [] }),
  '/api/voice/wakeups': () => ({ ok: true, tickers: [{ id: 'heartbeat', type: 'ticker', builtin: true, name: 'Heartbeat', purpose: 'A regular look round. ' + LONG_WORDS, every: 30, days: [], window: { from: '08:00', to: '22:00' }, enabled: false, summary: 'every 30 minutes, between 08:00 and 22:00' }], triggers: [], kinds: ['at'], limits: { perHour: 12, firedLastHour: 0, minEvery: 5, defaultCooldown: 30 } }),
  '/api/voice/memory': () => ({ ok: true, files: [{ path: '/memories/heartbeat.md', text: 'Look round.\n', size: 12 }] }),
  '/api/voice/speaker': () => ({ ok: true, available: true, enrolled: false, phrases: 0, seconds: 0, minPhrases: 5, prompts: ['Hey Cru'], shortWords: { trained: false, words: 0, clips: 0 }, wordPrompts: ['Yes'], wordRepeats: 3, minWords: 5, ownerOnly: true }),
  '/api/voice/kid': () => ST_KID(),
  '/api/voice/kid/games': () => ({ ok: true, games: [{ id: 'letters', title: 'Letters', skills: ['letters'], ageRange: '3-4', version: 1, createdBy: 'builtin', enabled: true }], workshop: { runs: [] } }),
  '/api/voice/kid/friend': () => ({ ok: true, text: '' }),
  '/api/voice/kid/progress': () => ({ ok: true, areas: [{ id: 'l', label: 'Letters', about: 'Knowing letters. ' + LONG_WORDS, level: 2, trend: 'up', series: [{ mastery: 0.2 }, { mastery: 0.5 }], learning: ['B'], mastered: ['A'] }], playTime: [{ date: '2026-12-20', minutes: 14 }], notes: [] }),
  '/api/lock': () => ({ ok: true, on: false, mode: 'full', since: 0, by: '', pinSet: true, auto: { on: false, minutes: 10, mode: 'full' }, autoMinutes: [1, 2, 5, 10], ...ST.lock }),
};
const ST_PAGES = ['server', 'config', 'backup', 'chats', 'prompt', 'skills', 'general', 'voice', 'kid', 'notifications', 'signin', 'pin', 'sessions', 'phone', 'device'];
TABS.push({
  name: 'Settings', css: ['settings.css'],
  scripts: ['crundi-settings.js', 'crundi-settings-cru.js', 'crundi-settings-store.js'],
  api: (m, p, body, qs) => {
    if (ST.x[p]) { if (m !== 'GET') ST.sent.push([p, body]); return ST.x[p](m, body, qs); }
    if (m !== 'GET') { ST.sent.push([p, body]); if (!p.startsWith('/api/lock/')) return { ok: true }; ST.lock = { ...ST.lock, on: p === '/api/lock/start', mode: body.mode || 'full' }; return { ok: true, ...ST.lock }; }
    if (ST.old && !/^\/api\/(settings|auth\/(config|sessions)|notify\/channels)$/.test(p)) return undefined;
    return ST_GET[p] ? ST_GET[p]() : undefined;
  },
  mount: `
    window.CrundiVoice = {}; window.CTX = { project: null, caps: ['claude-autocompact-settings', 'skills-install-link'], keys: 'shift', said: [] };
    window.TAB = CrundiSettings.mount(document.getElementById('host'), { apiFetch: (u, i) => fetch(u, i), toast: (t) => CTX.said.push(t), role: () => 'owner', caps: () => Promise.resolve(CTX.caps), project: () => CTX.project,
      newlineKey: { get: () => CTX.keys, set: (v) => { CTX.keys = v; } }, clearSession() {}, whatsNew() { CTX.news = true; }, chatDefaults: () => Promise.resolve(CTX.defaults || { ok: true, permissionMode: '', autocompact: '' }), chatDefaultsChanged() {}, pushSubscribe: () => Promise.resolve(), oauth: { desktop: false }, voice: {}, kid: { started() {} } });
    window.STEPOUT = async () => { innerWidth >= 760 ? click($('[data-st-page=server]')) : TAB.back(); const d = await wait(() => $('.ds-dlg.is-open'), 800); if (d) click(d.querySelector('.ds-btn--danger')); await idle(300); };
    TAB.show();`,
  ready: `$('[data-st-page=kid]') && $('[data-st-page=pin]')`,
  refresh: `TAB.show()`,
  type: `.ds-page input`,
  open: `click($('[data-st-page=config]'))`, opened: `$('.ds-page input')`, back: `STEPOUT()`, closed: `innerWidth >= 760 ? TAB.page === 'server' : !$('.ds-cols.is-open') && $('[data-st-page=config]')`,
  more: async ({ run, ok, at, w, shot }) => {
    ST.old = false; ST.lock = {}; ST.kid = {}; ST.sent.length = 0; ST.x = {};
    const side = w >= 760;
    let r = await run(`return { rows: $$('[data-st-page]').map((n) => n.dataset.stPage), heads: $$('.st-nav .ds-sect__t').map((n) => n.textContent), list: $('.ds-cols__list').getBoundingClientRect().width, news: ($('.st-nav .ds-alert, .st-nav [role=status]') || {}).textContent, back: !!$('.ds-bar__back') };`);
    ok(same(r.rows, [...ST_PAGES, 'whatsnew']) && r.list === (side ? 240 : w) && r.back === false, at + 'the list has every page in its order, ' + (side ? '240 wide beside the page' : 'as wide as the screen'), r);
    ok(/1\.22\.1/.test(r.news || ''), at + 'an update is said at the top of the list', r.news);

    // Every page: it draws, holds nothing sideways, and rests.
    for (const id of ST_PAGES) {
      // (Rests once it has its answers: settle(), not a fixed 300 ms after it drew; a busy machine put a late answer in the window.)
      r = await run(`click($('[data-st-page=${id}]')); const up = await wait(() => TAB.page === '${id}' && $('.ds-page').textContent.trim() && !$('.ds-page .ds-load')); await idle(300); await settle();
        const s = sideScroll(''); if (document.documentElement.scrollWidth > innerWidth + 1) s.push('the page is ' + document.documentElement.scrollWidth);
        const st = window.setTimeout, si = window.setInterval, rf = window.requestAnimationFrame; let drawn = 0; const seen = []; window.setTimeout = function () { drawn++; return st.apply(window, arguments); }; window.setInterval = function () { drawn++; return si.apply(window, arguments); }; window.requestAnimationFrame = function (f) { drawn++; return rf.call(window, f); };
        const mo = new MutationObserver((l) => { drawn += l.length; l.forEach((m) => seen.push(m.type + ' ' + (m.target.className || m.target.nodeName) + ' ' + (m.attributeName || ''))); }); mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true }); await new Promise((f) => st(f, 400)); mo.disconnect(); window.setTimeout = st; window.setInterval = si; window.requestAnimationFrame = rf;
        const o = { up: !!up, s, drawn, seen: seen.slice(0, 8), sel: document.querySelectorAll('select').length, bad: $$('.ds-page .ds-alert--bad').map((n) => n.textContent), noname: $$('.ds-page button').filter((b) => !b.labels.length).filter((b) => !(b.textContent.trim() || b.getAttribute('aria-label') || (document.getElementById(b.getAttribute('aria-labelledby')) || {}).textContent)).length, title: ($('.st-bar__t') || {}).textContent, heads: $$('.ds-page .ds-sect').filter((n) => { const t = n.querySelector('.ds-sect__tg, .ds-sect__t'), x = t && t.querySelector('.ds-sect__t') || t; return parseFloat(getComputedStyle(n).borderBottomWidth) > 0 || (x && x.tagName !== 'BUTTON' && !x.closest('button') && !n.querySelector('.ds-chev') && x.getBoundingClientRect().left - n.getBoundingClientRect().left > 0.5); }).map((n) => n.textContent), errs: ERRS.slice(), anims: document.getAnimations().length }; return o;`);
      ok(r.up && same(r.s, []) && r.drawn === 0 && r.anims === 0 && r.sel === 0 && same(r.bad, []) && same(r.heads, []) && r.noname === 0 && (side || r.title) && same(r.errs, []), at + 'the page "' + id + '" draws, fits, rests, and names its buttons', r);
      await shot(id);
      if (!side) await run(`TAB.back(); await idle(120); return 1;`);
    }

    // The PIN: a page of its own under Access, and nothing of it under Cru.
    r = await run(`click($('[data-st-page=voice]')); await wait(() => TAB.page === 'voice' && $('.ds-page .ds-set')); await idle(200); const v = $('.ds-page').textContent; if (innerWidth < 760) TAB.back(); click($('[data-st-page=kid]')); await wait(() => TAB.page === 'kid' && $('.ds-page .ds-set')); await idle(200);
      const k = $('.ds-page'), go = $$('.ds-page .ds-set').find((n) => /PIN/.test(n.textContent) && !/Start kid/.test(n.textContent)); const o = { voice: /\\bPIN\\b/.test(v), field: k.querySelectorAll('input[inputmode=numeric]').length, go: go && go.textContent };
      const n = CALLS.length; click(go.querySelector('button') || go); await wait(() => TAB.page === 'pin' && $('.ds-page .ds-set')); await idle(200); o.page = TAB.page; o.asked = CALLS.slice(n).map((c) => c.join(' ')); return o;`);
    ok(r.voice === false && r.field === 0 && r.page === 'pin', at + 'nothing under Cru holds the PIN; Kid mode\'s row opens its page', r);
    ok(same(r.asked, ['GET /api/lock']), at + 'the PIN page asks only for the lock', r.asked);
    ST.sent.length = 0;
    r = await run(`const set = () => $$('.ds-page .ds-set'), b = (t) => $$('.ds-page button').find((n) => n.textContent.trim() === t); click(b('Change')); const d = await wait(() => $('.ds-dlg.is-open')), i = d.querySelector('input'); const okb = () => [...d.querySelectorAll('.ds-btn')].find((n) => n.textContent.trim() === 'Change'); const o = { off: okb().disabled }; put(i, '12'); click(okb()); await idle(150); o.short = !!$('.ds-dlg.is-open'); put(i, '4821'); click(okb()); await wait(() => !$('.ds-dlg.is-open')); await idle(200);
      click(b('Lock now')); const m = await wait(() => $('.ds-menu, .ds-sheet')); o.menu = $$('.ds-mi, .ds-sheet__row').map((n) => n.textContent.trim()); await idle(300); click($$('.ds-mi, .ds-sheet__row').find((n) => /Screen visible/.test(n.textContent))); await wait(() => b('Unlock')); o.lock = set().map((n) => n.textContent).find((t) => /PC lock/.test(t) && /Locked/.test(t)); click(b('Unlock')); await wait(() => b('Lock now')); await idle(200);
      o.kept = Object.keys(localStorage).concat(Object.keys(sessionStorage)).some((k) => /4821/.test(localStorage.getItem(k) || sessionStorage.getItem(k) || '')); return o;`);
    ok(r.off && r.short && !r.kept && /screen visible/.test(r.lock || '') && r.menu && r.menu.length === 2, at + 'the PIN is set in a dialog that wants 4 to 8 digits, and Lock now asks how', r);
    ok(same(ST.sent.map((x) => x[0]), ['/api/voice/kid/pin', '/api/lock/start', '/api/lock/end']) && same(ST.sent[0][1], { pin: '4821' }) && ST.sent[1][1].mode === 'visible', at + 'and sends only what it is about', ST.sent);
    r = await run(`const t0 = $$('.ds-page .ds-set')[0]; const x = await watched(async () => TAB.event('pc-lock', { on: true, mode: 'full' })); const o = { same: t0.isConnected, n: x.n, says: /Locked/.test($('.ds-page').textContent) }; TAB.event('pc-lock', { on: false }); TAB.event('voice-kid', { on: true, since: Date.now() }); await idle(200); o.kid = $('.ds-page').textContent; o.list = $('[data-st-page=kid]') && $('[data-st-page=kid]').textContent; TAB.event('voice-kid', { on: false }); await idle(150); return o;`);
    ok(r.same && r.n > 0 && r.n < 12 && r.says && /end it to change the PIN/.test(r.kid), at + 'a lock from elsewhere patches its row; while kid mode is on the PIN cannot be changed', r);

    // Kid mode on: how Cru talks and the nights are off, and one line says why.
    ST.kid = { on: true, since: ST_AT };
    r = await run(`if (innerWidth < 760) TAB.back(); else { click($('[data-st-page=chats]')); await idle(200); } click($('[data-st-page=kid]')); await wait(() => TAB.page === 'kid' && /How kid Cru talks/.test($('.ds-page').textContent)); await idle(250); const rows = (t) => $$('.ds-page .ds-set').filter((n) => n.textContent.includes(t)); const o = { off: ['Chattiness', 'Wait before answering', 'Instant cheers', 'On a night after'].map((t) => rows(t).length === 1 && [...rows(t)[0].querySelectorAll('button, input')].every((b) => b.disabled)), line: $('.ds-page').textContent.split('Kid mode is on: end it to change these').length - 1 }; return o;`);
    ok(same(r.off, [true, true, true, true]) && r.line === 1, at + 'while kid mode is on its talk and the nights cannot be changed, and one line says why', r);
    await shot('kid-on');
    ST.kid = {};
    // The factory's own event, only from a server that has it; the System prompt says how long it is.
    r = await run(`const ev = async () => { if (innerWidth < 760) TAB.back(); click($('[data-st-page=chats]')); await idle(150); if (innerWidth < 760) TAB.back(); click($('[data-st-page=notifications]')); await wait(() => TAB.page === 'notifications' && /A service starts/.test($('.ds-page').textContent)); await idle(150); return /A factory run starts, needs you or ends/.test($('.ds-page').textContent); }; const o = { without: await ev() }; return o;`);
    ST.factory = true;
    r.with = (await run(`if (innerWidth < 760) TAB.back(); click($('[data-st-page=prompt]')); await wait(() => TAB.page === 'prompt' && $('.ds-page textarea')); const o = { n: /9 of 8000/.test($('.ds-page').textContent) }; const a = $('.ds-page textarea'), was = a.value; put(a, 'Be'); o.live = /2 of 8000/.test($('.ds-page').textContent); put(a, was); if (innerWidth < 760) TAB.back(); click($('[data-st-page=notifications]')); await wait(() => TAB.page === 'notifications' && /A service starts/.test($('.ds-page').textContent)); await idle(150); o.row = /A factory run starts, needs you or ends/.test($('.ds-page').textContent); return o;`));
    ST.factory = false;
    ok(r.without === false && r.with.row && r.with.n && r.with.live, at + 'the factory\'s event only from a server that sends it; a system prompt says how long it is', r);
    await run(`if (innerWidth >= 760) { click($('[data-st-page=pin]')); await idle(200); } return 1;`);

    // Not saved: leaving asks, and staying keeps the words.
    r = await run(`if (innerWidth < 760) TAB.back(); click($('[data-st-page=config]')); const i = await wait(() => $('.ds-page input')); put(i, '/srv/other'); if (innerWidth >= 760) click($('[data-st-page=chats]')); else TAB.back(); const d = await wait(() => $('.ds-dlg.is-open')); const o = { asked: !!d }; click([...d.querySelectorAll('.ds-btn')].find((n) => !n.classList.contains('ds-btn--danger'))); await wait(() => !$('.ds-dlg.is-open')); await idle(300); o.kept = $('.ds-page input').value; o.page = TAB.page; await STEPOUT(); o.left = TAB.page; return o;`);
    ok(r.asked && r.kept === '/srv/other' && r.page === 'config' && r.left !== 'config', at + 'leaving words that are not saved asks first', r);

    // Somebody else's words in a row: two lines at most, over the row's full width, and whole on the skill's own page.
    r = await run(`click($('[data-st-page=skills]')); await wait(() => TAB.page === 'skills' && $('.ds-page .ds-set')); await idle(200); const row = $$('.ds-page .ds-set').find((n) => /^crundi/.test(n.textContent)), d = row.querySelector('.ds-set__d'), n = row.querySelector('.ds-set__n'), l = row.querySelector('.ds-set__l'), b = (x) => x.getBoundingClientRect();
      const o = { lines: Math.round(b(d).height / parseFloat(getComputedStyle(d).lineHeight)), wide: b(row).width - b(d).width, high: b(row).height, note: n.textContent, small: getComputedStyle(n).fontSize, line: Math.abs((b(n).top + b(n).bottom) - (b(l).top + b(l).bottom)) < 4, under: b(d).top >= b(l).bottom };`
      + `click(row); await wait(() => $('.ds-crumbs')); await idle(150); o.whole = $('.ds-page').textContent.includes(${JSON.stringify(LONG_WORDS.trim().slice(-300))}); TAB.back(); await wait(() => !$('.ds-crumbs')); if (innerWidth < 760) TAB.back(); await idle(120); return o;`);
    ok(r.lines === 2 && r.wide <= 25 && r.high < 90 && r.note === 'included with Crundi' && r.small === '12px' && r.line && r.under && r.whole, at + 'a skill with 900 characters is two lines over the full row, whole on its page', r);
    r = await run(`click($('[data-st-page=kid]')); const d = await wait(() => TAB.page === 'kid' && $('.ds-page .ds-set__d--clip.is-more')); await idle(250); const h = d.getBoundingClientRect().height, o = { role: d.getAttribute('role'), was: d.getAttribute('aria-expanded') }; d.focus(); key('Enter'); await idle(60); o.open = d.getBoundingClientRect().height > h * 2 && d.getAttribute('aria-expanded'); click(d); await idle(60); o.shut = d.getBoundingClientRect().height === h; o.plain = $$('.ds-page .ds-set__d--clip:not(.is-more)').filter((n) => n.getAttribute('role')).length; if (innerWidth < 760) TAB.back(); await idle(100); return o;`);
    ok(r.role === 'button' && r.was === 'false' && r.open === 'true' && r.shut && r.plain === 0, at + 'where no page is behind it, a press opens the words and folds them', r);

    // A skill, one step further in; Back comes out of it before it leaves the page.
    r = await run(`click($('[data-st-page=skills]')); await wait(() => TAB.page === 'skills' && $('.ds-page .ds-set')); const row = $$('.ds-page .ds-set').find((n) => /release-notes/.test(n.textContent)); click(row.querySelector('button') || row); await wait(() => $('.ds-crumbs')); await idle(200); const o = { in: !!$('.ds-crumbs'), md: /SKILL\\.md/.test($('.ds-page').textContent) }; TAB.back(); await wait(() => !$('.ds-crumbs')); o.out = TAB.page; if (innerWidth < 760) TAB.back(); await idle(150); o.list = TAB.page; return o;`);
    ok(r.in && r.md && r.out === 'skills' && r.list === (side ? 'skills' : ''), at + 'Back comes out of a skill first', r);

    // A project open: its own words join the System prompt page.
    r = await run(`CTX.project = { alias: 'atlas', name: 'atlas', systemPrompt: 'Ask first.', saved() {} }; click($('[data-st-page=prompt]')); await wait(() => TAB.page === 'prompt' && $$('.ds-page textarea').length === 2); await idle(200); const o = { v: $$('.ds-page textarea').map((n) => n.value), s: sideScroll('') }; CTX.project = null; if (innerWidth < 760) TAB.back(); return o;`);
    ok(same(r.v, ['Be brief.', 'Ask first.']) && same(r.s, []), at + 'the open project\'s own system prompt is beside the one for all', r);
    r = await run(`click($('[data-st-page=whatsnew]')); return { news: CTX.news, page: TAB.page };`);
    ok(r.news === true, at + 'What\'s new opens, and is no page', r);

    // UAT 7c. An update restarts the server under this page: no answer meanwhile is part of it, and the new version ends it.
    const GO = `const go = async (id) => { if (innerWidth < 760) TAB.back(); click($('[data-st-page=' + id + ']')); await wait(() => TAB.page === id && $('.ds-page').textContent.trim() && !$('.ds-page .ds-load')); await idle(250); }; const set = (t) => $$('.ds-page .ds-set').find((n) => (n.querySelector('.ds-set__l') || n).textContent.trim() === t); const btn = (t, n) => [...(n || document).querySelectorAll('.ds-page button, .ds-alert button, .ds-page__foot button')].find((x) => x.textContent.trim() === t); const count = (p) => CALLS.filter((c) => c.join(' ') === p).length;`;
    const upd = ST_GET['/api/update/status'];
    ST.x['/api/update/status'] = () => { const d = upd(); d.update.applying = true; return d; };
    r = await run(GO + `window.ST0 = window.ST0 || window.setTimeout; window.setTimeout = (f, ms, ...a) => ST0(f, ms === 5000 ? 80 : ms, ...a); await go('chats'); await go('server'); return { t: $('.ds-page .ds-alert').textContent, list: ($('.st-nav .ds-alert') || {}).textContent || '' };`);
    ST.x['/api/update/status'] = () => ({ ok: false, error: 'Bad gateway', status: 502 });
    const r15 = await run(GO + `const n = count('GET /api/update/status'); await idle(500); return { more: count('GET /api/update/status') - n, t: ($('.ds-page .ds-alert') || {}).textContent, page: $('.ds-page').textContent };`);
    ST.x['/api/update/status'] = () => { const d = upd(); d.update.current = '1.22.1'; d.update.available = false; return d; };
    const r15b = await run(GO + `const done = await wait(() => /Crundi 1\\.22\\.1/.test($('.ds-page').textContent) && !/Updating/.test($('.ds-page').textContent), 3000); const n = count('GET /api/update/status'); await idle(300); window.setTimeout = ST0; return { done: !!done, more: count('GET /api/update/status') - n };`);
    delete ST.x['/api/update/status'];
    ok(/^Updating Crundi/.test(r.t) && r15.more > 1 && /^Updating Crundi/.test(r15.t || '') && !/Could not check/.test(r15.page) && r15b.done && r15b.more === 0, at + 'an update says "Updating" while the server is away, asks until it is back, then stops', [r, r15, r15b]);
    ok(r.list === '', at + 'while it updates the list no longer says a version is available', r.list);

    // The spending limits are the person's words too: leaving asks, and saving keys leaves them.
    ST.sent.length = 0;
    r = await run(GO + `await go('voice'); const f = set('Claude API limit').querySelector('input'); put(f, '75'); if (innerWidth >= 760) click($('[data-st-page=chats]')); else TAB.back(); const d = await wait(() => $('.ds-dlg.is-open'), 1500); const o = { asked: !!d, words: d && d.textContent }; if (d) { click([...d.querySelectorAll('.ds-btn')].find((n) => n.textContent.trim() === 'Stay')); await wait(() => !$('.ds-dlg.is-open')); }
      const k = set('Deepgram key').querySelector('input'); put(k, 'dg-1'); click(btn('Save keys')); await wait(() => !k.value); await idle(200); o.kept = f.isConnected && f.value; o.hint = k.placeholder; click(btn('Save limits')); await idle(250); if (innerWidth >= 760) click($('[data-st-page=chats]')); else TAB.back(); await idle(250); o.free = !$('.ds-dlg.is-open') && TAB.page !== 'voice'; return o;`);
    ok(r.asked && /Leave this page\?.*What you changed here is not saved/.test(r.words || '') && r.kept === '75' && /^Set\./.test(r.hint) && r.free && ST.sent[1] && ST.sent[1][1].monthlyLimitUsd === 75, at + 'a typed limit asks before it is lost, stays when a key is saved, and is done once saved', { r, sent: ST.sent });
    // An emptied limit is no limit (100000, the most the server takes), shown back as an empty box; a typed 0 stays 0; a billing day is not left empty.
    ST.sent.length = 0;
    const voice = { ...ST_VOICE };
    ST.x['/api/voice/settings'] = (m, b) => (m === 'GET' ? voice : Object.assign(voice, b));
    r = await run(GO + `await go('voice'); const inp = (l) => set(l).querySelector('input'), o = {}; put(inp('Claude API limit'), ''); put(inp('Deepgram limit'), '0'); o.said = inp('Claude API limit').placeholder; click(btn('Save limits')); await idle(300);
      const day = inp('Deepgram billing day'), was = day.value; put(day, ''); click(btn('Save limits')); await idle(200); o.err = /Enter a number/.test(set('Deepgram billing day').textContent); put(day, was);
      put(inp('Deepgram limit'), ''); click(btn('Save limits')); await idle(300); if (innerWidth >= 760) click($('[data-st-page=chats]')); else TAB.back(); await idle(250); await go('voice'); o.back = [inp('Claude API limit').value, inp('Deepgram limit').value, inp('Deepgram limit').placeholder];
      put(inp('Claude API limit'), '50'); put(inp('Deepgram limit'), '200'); click(btn('Save limits')); await idle(300); if (innerWidth >= 760) click($('[data-st-page=chats]')); else TAB.back(); await idle(250); return o;`);
    ok(r.said === 'No limit' && r.err && same(r.back, ['', '', 'No limit']) && same(ST.sent.map((x) => [x[1].monthlyLimitUsd, x[1].deepgramLimitUsd]), [[100000, 0], [100000, 100000], [50, 200]]), at + 'an emptied spending limit is no limit, and is shown back as an empty box; a typed 0 stays 0', { r, sent: ST.sent });
    delete ST.x['/api/voice/settings'];

    // What changed elsewhere: a wake-up, and a game made overnight.
    const wk = ST_GET['/api/voice/wakeups'], gm = ST_GET['/api/voice/kid/games'];
    ST.x['/api/voice/wakeups'] = () => { const d = wk(); d.tickers[0].name = 'Morning briefing'; return d; };
    ST.x['/api/voice/kid/games'] = () => gm();
    r = await run(GO + `await go('voice'); return { was: /Morning briefing/.test($('.ds-page').textContent) };`);
    ST.x['/api/voice/wakeups'] = () => { const d = wk(); d.tickers[0].name = 'Evening briefing'; return d; };
    r.now = await run(GO + `TAB.event('voice-wakeups'); return !!(await wait(() => /Evening briefing/.test($('.ds-page').textContent), 1500));`);
    await run(GO + `await go('kid'); return 1;`);
    ST.x['/api/voice/kid/games'] = () => { const d = gm(); d.games.push({ id: 'n', title: 'Night sounds', enabled: true, isNew: true }); return d; };
    r.game = await run(GO + `TAB.event('voice-kid-games'); return !!(await wait(() => /Night sounds, new/.test($('.ds-page').textContent), 1500));`);
    ST.x = {};
    ok(r.was && r.now && r.game, at + 'a wake-up and a game changed elsewhere show at once', r);

    // Notifications: only the choice made is sent, and Allow reads the channels again.
    ST.sent.length = 0;
    r = await run(GO + `await go('notifications'); click(set('A service starts').querySelector('.ds-field--select, [role=combobox]')); await wait(() => $('.ds-menu, .ds-sheet')); await idle(250); click($$('.ds-mi, .ds-sheet__row').find((n) => n.textContent.trim() === 'Always')); await idle(300); const n = count('GET /api/notify/channels'); click(btn('Allow')); await wait(() => count('GET /api/notify/channels') > n, 1500); await idle(200); return { again: count('GET /api/notify/channels') - n, text: $('.ds-page').textContent };`);
    ok(same(ST.sent, [['/api/settings', { notifyPrefs: { serviceUp: 'always' } }]]) && r.again === 1, at + 'a notification choice sends itself alone; Allow reads what is allowed now', { r: r.again, sent: ST.sent });

    // Two choices on their way: a refusal goes back to the last one the server took.
    r = await run(`const K = CrundiSettings.kit, on = []; const g = K.seg([['a', 'A'], ['b', 'B'], ['c', 'C']], 'a', () => new Promise((f) => on.push(f))); const p = async (i) => { g.children[i].click(); await idle(5); }; const o = {}; await p(1); await p(2); on[1]('No'); await idle(10); o.wait = g.__v; on[0](); await idle(10); o.first = g.__v; await p(0); await p(2); on[2](false); on[3](false); await idle(10); o.both = g.__v; await p(0); on[4](); await idle(10); o.last = g.__v; return o;`);
    ok(same([r.first, r.both, r.last], ['b', 'b', 'a']), at + 'two choices at once: a refused one leaves the last one the server took', r);

    // A late answer never replaces what was opened after it.
    const det = ST_GET['/api/skills/detail'];
    ST.x['/api/skills/detail'] = async (m, b, qs) => { if (qs.get('name') === 'crundi') await new Promise((f) => setTimeout(f, 500)); return det(); };
    r = await run(GO + `await go('skills'); const row = (t) => $$('.ds-page .ds-set').find((n) => n.textContent.startsWith(t)); click(row('crundi')); click(row('release-notes')); await wait(() => $('.ds-crumbs')); const o = { is: $('.ds-crumbs').textContent }; await idle(700); o.still = $('.ds-crumbs').textContent; TAB.back(); await idle(100); return o;`);
    ST.x = {};
    ok(/release-notes/.test(r.is) && r.still === r.is, at + 'a skill that answers late does not replace the one opened after it', r);

    // Not loaded: said with the reason and Retry, and Retry brings it.
    ST.x['/api/lock'] = () => ({ ok: false, error: 'Disk full', status: 500 });
    r = await run(GO + `await go('pin'); return { t: $('.ds-page').textContent };`);
    ST.x = {};
    r.after = await run(GO + `click(btn('Retry')); return !!(await wait(() => set('PC lock'), 1500));`);
    r.chats = await run(GO + `CTX.defaults = { error: 'Disk full' }; await go('chats'); const o = { t: $('.ds-page').textContent }; CTX.defaults = null; click(btn('Retry')); o.after = !!(await wait(() => set('Permission mode'), 1500)); return o;`);
    ok(/^Could not load the PIN and the PC lock: Disk full/.test(r.t) && r.after && /^Could not load what new chats start with: Disk full/.test(r.chats.t) && !/does not support/.test(r.chats.t) && r.chats.after, at + 'the PIN page and New chats say why they did not load, and Retry brings them', r);

    // The System prompt follows the project; a passphrase that was saved is a new one from then on.
    r = await run(GO + `await go('prompt'); const o = { one: $$('.ds-page textarea').length }; CTX.project = { alias: 'atlas', name: 'atlas', systemPrompt: 'Ask first.', saved() {} }; TAB.event('project'); o.two = !!(await wait(() => $$('.ds-page textarea').length === 2, 1500)); put($$('.ds-page textarea')[0], 'Typing'); CTX.project = null; TAB.event('project'); await idle(250); o.kept = $$('.ds-page textarea')[0].value; put($$('.ds-page textarea')[0], 'Be brief.');
      await go('backup'); put(set('Passphrase').querySelector('input'), 'long enough'); put(set('Again').querySelector('input'), 'long enough'); click(btn('Save')); await wait(() => set('New passphrase'), 1500); const f = set('New passphrase'); o.pass = f && f.querySelector('input').placeholder; o.empty = f && f.querySelector('input').value === ''; o.sans = f && f.querySelector('input').classList.contains('is-words'); return o;`);
    ok(r.one === 1 && r.two && r.kept === 'Typing' && /^Set\. Leave empty/.test(r.pass || '') && r.empty && r.sans, at + 'the project\'s own prompt follows the project but not over typed words; a saved passphrase is said as set', r);

    // A prompt that is too long is said and refused, never cut without a word.
    r = await run(GO + `await go('prompt'); const a = $('.ds-page textarea'), n = count('POST /api/settings'), o = {}; put(a, 'x'.repeat(8003)); await idle(50); o.len = a.value.length; o.said = $('.ds-page').textContent; click(btn('Save')); await idle(200); o.sent = count('POST /api/settings') - n; o.toast = JSON.stringify(CTX.said.slice(-1)); put(a, 'Be brief.'); await idle(50); o.after = $('.ds-page').textContent; return o;`);
    ok(r.len === 8003 && /8003 of 8000, 3 too long/.test(r.said) && r.sent === 0 && /at most 8000 characters/.test(r.toast) && !/too long/.test(r.after), at + 'a system prompt that is too long says so and is not saved, nor cut', { ...r, said: undefined, after: undefined });

    // A sign-in test whose page is left before it began: its window closes and nobody waits for it.
    const cfg = ST_GET['/api/auth/config'];
    ST.x['/api/auth/config'] = () => { const d = cfg(); d.oauth.google = { configured: true, verified: false, allowed: 'a@example.com', clientId: 'x', secretSet: true }; return d; };
    ST.x['/api/auth/oauth/start'] = async () => { await new Promise((f) => setTimeout(f, 400)); return { ok: true, pollId: 'p', url: 'about:blank' }; };
    r = await run(GO + `const was = window.open; window.TESTWIN = { closed: false, close() { this.closed = true; }, location: {} }; window.open = () => TESTWIN; await go('signin'); click(btn('Test')); await idle(80); await go('sessions'); await idle(2200); window.open = was; return { shut: TESTWIN.closed, asked: count('POST /api/auth/oauth/poll'), page: TAB.page };`);
    ST.x = {};
    ok(r.shut && r.asked === 0 && r.page === 'sessions', at + 'a sign-in test left before it began closes its window and does not wait', r);
    await run(`if (innerWidth < 760) TAB.back(); return 1;`);

    // The tickers in full, the lock with its time, and kid mode's card in its page.
    ST.x['/api/voice/wakeups'] = () => { const d = wk(); Object.assign(d.tickers[0], { lastFiredAt: new Date(ST_AT).toISOString(), fires: 214 }); return d; };
    ST.lock = { on: true, mode: 'visible', since: Date.parse('2026-12-20T14:02:00') };
    r = await run(GO + `await go('voice'); const d = set('Heartbeat').querySelector('.ds-set__d'); const o = { whole: d.scrollHeight <= d.clientHeight + 1, t: d.textContent.slice(-60) }; await go('pin'); o.lock = set('PC lock').querySelector('.ds-set__d').textContent; TAB.event('pc-lock', { on: true, mode: 'visible', since: 0 }); o.old = set('PC lock').querySelector('.ds-set__d').textContent; TAB.event('pc-lock', { on: false }); o.off = set('PC lock').querySelector('.ds-set__d').textContent; return o;`);
    ok(r.whole && /Last woke Cru .*, 214 in all\. Made by Cru\.$/.test(r.t), at + 'a ticker is told in full, when it last woke Cru too', r);
    ok(/^Locked since 20 Dec.*, 14:02, screen visible$/.test(r.lock) && r.old === 'Locked, screen visible' && r.off === 'Unlocked', at + 'the PC lock says since when, or without a time from the server only that it is locked', r);
    ST.lock = {}; ST.kid = { on: true, since: Date.parse('2026-12-20T14:02:00') };
    r = await run(GO + `await go('chats'); await go('kid'); const plain = $('.ds-page').textContent; return { said: $$('.ds-page .ds-alert, .ds-page .kid-card').length, pin: /only the PIN ends it/.test(plain), card: /The card at the top/.test(plain) };`);
    ok(r.said === 1 && r.pin && !r.card, at + 'kid mode on: its page says so once', r);
    ST.kid = {}; delete ST.x['/api/voice/wakeups'];
    // A server older than this page: what it lacks is not listed, or says so in plain words.
    ST.old = true;
    r = await run(`CTX.caps = []; document.getElementById('host').textContent = ''; const f = window.fetch; ERRS.length = 0; window.TAB = CrundiSettings.mount(document.getElementById('host'), { apiFetch: (u, i) => f(u, i), toast() {}, role: () => 'owner', caps: () => Promise.resolve([]), project: () => null, newlineKey: { get: () => 'shift', set() {} }, clearSession() {}, whatsNew() {}, chatDefaults: () => Promise.resolve({ ok: false, unsupported: true }), chatDefaultsChanged() {}, pushSubscribe() {}, oauth: {}, voice: {}, kid: { started() {} } });
      await TAB.show(); await idle(300); const o = { rows: $$('[data-st-page]').map((n) => n.dataset.stPage), said: {} }; for (const id of ['skills', 'backup', 'chats', 'phone', 'server', 'voice']) { if (!$('[data-st-page=' + id + ']')) continue; click($('[data-st-page=' + id + ']')); await wait(() => TAB.page === id && $('.ds-page').textContent.trim() && !$('.ds-page .ds-load')); await idle(200); o.said[id] = $('.ds-page').textContent; if (innerWidth < 760) TAB.back(); await idle(100); } o.errs = ERRS.slice(); return o;`);
    ST.old = false;
    ok(r.rows && !r.rows.includes('kid') && !r.rows.includes('pin') && Object.values(r.said).every((t) => /does not support/.test(t)) && same(r.errs, []), at + 'an older server: no kid mode or PIN in the list, and the rest say what it does not support', r);
  },
});

// Over every tab: the kid mode card, the same as a note in Cru's own screen, and the PC lock.
TABS.push({
  name: 'Kid and lock', css: ['kid.css', 'cru.css', 'shell.css', 'settings.css'], scripts: ['crundi-kid.js', 'crundi-settings.js', 'crundi-settings-store.js'],
  api: (m, p, body) => {
    if (p === '/api/voice/kid/time') return { ok: false, error: 'The kid screen is not answering' };
    if (p === '/api/lock/unlock') return body.pin === '4821' ? { ok: true } : { ok: false, error: 'Wrong PIN' };
    return m === 'POST' ? { ok: true } : undefined;
  },
  mount: `
    window.SENT = []; const post = async (p, b) => { SENT.push([p, b]); return (await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) })).json(); };
    sessionStorage.clear();
    window.KS = { on: true, since: Date.now() - 12 * 60000 - 4000, extraMinutes: 15, playing: 'Letters', paused: true, asks: [{ title: 'May we watch Alphablocks?' }] };
    window.K = CrundiKid.frames({ post, openAsk: () => { window.ASKOPEN = true; }, host: (() => { const n = document.createElement('div'); n.className = 'ds shl-notices'; n.id = 'notices'; const p = document.createElement('button'); p.id = 'under'; p.textContent = 'A control of the page'; document.getElementById('host').append(n, p); return n; })() }); window.L = CrundiKid.lock({ post, onOpen: () => { L.put(null); window.OPENED = true; } }); K.put(KS);`,
  ready: `$('.kid-card .kid-line')`,
  refresh: `K.put(Object.assign({}, KS))`,
  open: `click($('.kid-card [aria-label^=Fold]'))`, opened: `$('.kid-pill') && !$('.kid-box')`, back: `click($('.kid-pill'))`, closed: `$('.kid-box') && !$('.kid-pill')`,
  more: async ({ run, ok, at, w, shot }) => {
    let r = await run(`const o = { line: $('.kid-line').textContent, ask: $('.kid-ask').textContent, acts: $$('.kid-acts button').map((n) => n.textContent) }; click($('.kid-ask .ds-btn')); o.open = window.ASKOPEN; const b = (t) => $$('.kid-acts button').find((n) => n.textContent === t); click(b('Resume')); await idle(150); click(b('Add 15 min')); click(b('Add 15 min')); await wait(() => $('.kid-err')); o.err = $('.kid-err').textContent; o.sent = SENT.slice(); click(b('End kid mode')); const d = await wait(() => $('.ds-dlg.is-open')); o.title = d.textContent; click(d.querySelector('.ds-btn--danger')); await wait(() => SENT.some((x) => x[0] === '/api/voice/kid/end')); o.end = SENT.length; await idle(300); return o;`);
    ok(r.line === '12 min, +15 added · Letters · paused' && /Asking you: May we watch/.test(r.ask) && r.open && same(r.acts, ['Resume', 'Add 15 min', 'End kid mode']), at + 'the card says how long, what and what is asked, and the question opens', r);
    ok(same(r.sent, [['/api/voice/kid/pause', { paused: false }], ['/api/voice/kid/time', { minutes: 15 }]]) && r.err === 'The kid screen is not answering' && r.end === 3, at + 'its buttons send what they say, ending asks first, and a refusal is said in the card', r);
    r.t = await run(`L.put({ on: true, mode: 'full' }); await idle(50); const o = { clock: $('.kid-clock').textContent, date: $('.kid-date').textContent }; L.put(null); return o;`);
    ok(/^\d\d:\d\d$/.test(r.t.clock) && /^[A-Z][a-z]+day \d{1,2} [A-Z][a-z]+$/.test(r.t.date), at + 'the lock\'s clock is 24 hours, its date the day first', r.t);
    r = await run(`const h = document.createElement('div'); h.id = 'cru'; document.body.appendChild(h); const undo = K.note(h); const o = { n: document.querySelectorAll('.kid-card--note').length, fold: h.querySelectorAll('[aria-label^=Fold]').length, line: h.querySelector('.kid-line').textContent }; K.put(null); o.gone = document.querySelectorAll('.kid-card').length; K.put(KS); o.again = document.querySelectorAll('.kid-card').length; undo(); o.left = document.querySelectorAll('.kid-card').length; K.put(null); o.none = document.querySelectorAll('.kid-card').length; h.remove(); return o;`);
    ok(r.n === 1 && r.fold === 0 && r.gone === 0 && r.again === 2 && r.left === 1 && r.none === 0, at + 'the same note is in Cru\'s screen while it is there, and both go when kid mode ends', r);

    // The notices over the tabs have a place of their own: nothing of the page is under them, and the Settings page that says the same has them instead.
    r = await run(`K.put(Object.assign({}, KS, { asks: [] })); const box = (n) => n ? n.getBoundingClientRect() : { bottom: 0, height: 0 }, top = () => Math.round(box($('#under')).top); window.DUE = CrundiSettings.backupNotice({ apiFetch: (u, i) => fetch(u, i), toast() {}, host: $('#notices') });
      DUE.put({ waiting: { slot: 5 } }); await idle(100); const o = { kid: Math.round(box($('.kid-card')).height), due: Math.round(box($('.st-due')).height), kidOver: box($('.kid-card')).bottom > top(), dueOver: box($('.st-due')).bottom > top(), both: box($('.kid-card')).bottom > box($('.st-due')).top, s: sideScroll('') }; return o;`);
    await shot('notices');
    Object.assign(r, await run(`const o = {}, box = (n) => n ? n.getBoundingClientRect() : { height: 0 };
      const n = $('#notices'); n.dataset.page = 'kid'; o.onKid = [!!$('.kid-card'), !!$('.st-due')]; n.dataset.page = 'backup'; o.onBackup = [!!$('.kid-card'), !!$('.st-due')]; delete n.dataset.page; click($('.st-due [aria-label=Close]')); DUE.put({ waiting: { slot: 5 } }); o.closed = !$('.st-due'); K.put(null); o.empty = Math.round(box(document.getElementById('notices')).height); K.put(KS); return o;`));
    ok(!r.kidOver && !r.dueOver && !r.both && same(r.s, []) && (w < 760 || (r.kid <= 48 && r.due <= 48)) && r.closed && r.empty === 0, at + 'the kid mode card and "A backup is due" stand over the page, never on it, one line where there is room; with neither there is nothing', r);
    ok(same(r.onKid, [false, true]) && same(r.onBackup, [true, false]), at + 'neither is there while the Settings page that says the same is open', r);

    for (const mode of ['full', 'visible']) {
      r = await run(`window.OPENED = false; L.put({ on: true, mode: '${mode}' }); await idle(300); const el = $('#pc-lock'), i = el.querySelector('input'), o = { on: L.isOn(), focus: document.activeElement === i, type: i.type, mode: i.inputMode, pad: el.querySelectorAll('.kid-pad button').length, s: sideScroll('') }; const x = await watched(async () => L.put({ on: true, mode: '${mode}' })); o.still = x.n; put(i, '1111'); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await wait(() => el.querySelector('.kid-err').textContent); o.err = el.querySelector('.kid-err').textContent; o.empty = i.value; return o;`);
      ok(r.on && r.focus && r.mode === 'numeric' && r.pad === (mode === 'full' ? 12 : 0) && r.still === 0 && same(r.s, []) && r.err === 'Wrong PIN' && r.empty === '', at + 'the lock, ' + mode + ': the PIN is asked for, a wrong one is said and emptied, the same lock again draws nothing', r);
      await shot('lock-' + mode);
      r = await run(mode === 'full' ? `'4821'.split('').forEach((d) => click($$('.kid-pad button').find((n) => n.textContent === d))); click($('.kid-pad [aria-label=Unlock]')); await wait(() => window.OPENED); return { gone: !$('#pc-lock'), on: L.isOn() };`
        : `const i = $('#pc-lock input'); put(i, '4821'); click($$('#pc-lock button').find((n) => n.textContent === 'Unlock')); await wait(() => window.OPENED); return { gone: !$('#pc-lock'), on: L.isOn() };`);
      ok(r.gone && r.on === false, at + 'the lock, ' + mode + ': the right PIN takes it away', r);
    }
  },
});

// Before the app: signing in, the first run and its restore, a collaborator, the phone app, and every way the server can
// say no, say nothing, or be too old to know. The whole page is served; each screen is mounted again on it.
const SI = { methods: {}, say: {} };
TABS.push({
  name: 'Signing in', page: true, signedOut: true,
  api: async (m, p, body) => {
    if (p === '/fx') { SI.say = body.say || {}; SI.methods = body.methods || {}; SI.polls = 0; return { ok: true }; }
    if (SI.say[p] === 'old') return undefined;
    if (SI.say[p] === 'slow') { await new Promise((r) => setTimeout(r, 900)); return { ok: false, error: 'Incorrect password or code', status: 401 }; }
    if (SI.say[p] === 'late') await new Promise((r) => setTimeout(r, 500)); else if (SI.say[p]) return SI.say[p];
    if (p === '/api/auth/methods') return Object.assign({ ok: true, telegram: false, password: true }, SI.methods);
    if (p === '/api/auth/password') return body.code === '482113' ? { ok: true, token: 'T' } : { ok: false, error: 'Incorrect password or code', status: 401 };
    if (p === '/api/auth/collab') return body.passcode === 'plum' ? { ok: true, token: 'C' } : { ok: false, error: 'That name and passcode do not match, or the access has ended', status: 401 };
    if (p === '/api/auth/setup') return { ok: true, token: 'S', totpSecret: 'JBSWY3DPEHPK3PXPJBSWY3DP', uri: 'otpauth://totp/Crundi:owner?secret=JBSWY3DPEHPK3PXPJBSWY3DP&issuer=Crundi' };
    if (p === '/api/auth/oauth/start') return { ok: true, mode: 'poll', pollId: 'p1', confirmCode: '7K2M', url: '/vendor/none.js' };
    if (p === '/api/auth/oauth/poll') return ++SI.polls > 1 ? { ok: true, status: 'failed', error: 'This account is not allowed here' } : { ok: true, status: 'waiting' };
    if (p === '/api/backup/setup/list') return body.storage.bucket === 'empty' ? { ok: true, items: [] } : body.storage.bucket ? { ok: true, items: [{ key: 'a', at: '2026-12-22T03:00:00Z', host: 'harbour', size: 48234567 }, { key: 'b', at: '2026-12-21T03:00:00Z', host: 'harbour', size: 47234567 }] } : { ok: false, error: 'Enter the bucket' };
    if (p === '/api/backup/setup/restore') return { ok: true, restartMode: '' };
    if (p === '/api/backup/setup/status') return SI.polls++ < 1 ? { ok: true, running: { phase: 'downloading', done: 40, total: 100, reason: 'restore' } } : { ok: true, restoreAttempt: SI.polls < 3 ? { ok: false, error: 'The passphrase is not right' } : { ok: true } };
    return undefined;
  },
  mount: `
    window.DONE = []; window.KEPT = []; window.TG = null;
    window.open = (u) => { window.OPENED = u; return null; };
    window.SI = async (methods, say, ctx) => { await fetch('/fx', { method: 'POST', body: JSON.stringify({ methods, say }) }); return CrundiSignin.mount(document.getElementById('login-screen'), Object.assign({ store: (d) => { KEPT.push(d.token); return true; }, done: (h) => DONE.push(h), desktop: () => false, bot: '', refused: () => {}, bytes: (n) => Math.round(n / 1048576) + ' MB' }, ctx || {})); };`,
  ready: `$('#login-submit') && !$('#boot')`,
  type: '#login-password', typed: 'half typed', refresh: `1`,
  more: async ({ run, ok, at, w, shot }) => {
    let r = await run(`const o = { box: $('.ar-col').getBoundingClientRect().width, h: $('#login-submit').getBoundingClientRect().height, prim: $$('.ar-col .ds-btn--primary').length };
      put($('#login-password'), ''); click($('#login-submit')); await idle(60); o.asked = CALLS.filter((c) => c[1] === '/api/auth/password').length; o.empty = $$('.ds-dlg__err').map((n) => n.textContent);
      put($('#login-password'), 'a long password'); put($('#login-code'), '111111'); click($('#login-submit')); await wait(() => $('.ar-say .ds-alert')); o.err = $('.ar-say .ds-alert__t').textContent; o.code = $('#login-code').value; o.pw = $('#login-password').value; o.bad = $('#login-code').getAttribute('aria-invalid'); o.focus = document.activeElement.id; return o;`);
    ok(r.asked === 0 && same(r.empty, ['Enter the password', 'Enter the 6 digits your authenticator shows']) && r.err === 'Incorrect password or code' && r.code === '' && r.pw === 'a long password' && r.bad === 'true' && r.focus === 'login-code', at + 'a wrong code: the server\'s words, the code emptied and marked, the password kept; an empty field is said before anything is sent', r);
    ok(r.prim === 1 && r.box === Math.min(360, w - 32) && r.h === (w < 641 ? 44 : 40), at + 'one column of 360 (or the phone\'s width), one primary', r);
    await shot('wrong-code');
    r = await run(`await SI({ password: true, telegram: true, telegramBotId: '12345', google: true, github: true }).then((s) => s.start()); await wait(() => $('#oauth-btn-github')); return { ways: $$('.ar-ways .ds-btn').map((n) => n.textContent), or: $('.ar-or').textContent, s: sideScroll(''), page: document.documentElement.scrollWidth <= innerWidth };`);
    ok(same(r.ways, ['Sign in with Telegram', 'Sign in with Google', 'Sign in with GitHub']) && r.or === 'or' && same(r.s, []) && r.page, at + 'a button for each way that is on, then the password', r);
    await run('await idle(200); return 1;'); await shot('every-way');
    r = await run(`click($('#oauth-btn-google')); await wait(() => $('.ar-code')); const o = { code: $('.ar-code').textContent, opened: window.OPENED }; return o;`);
    ok(r.code === '7K2M' && r.opened === '/vendor/none.js', at + 'a provider in another window: the code to compare, and the page opened', r);
    await shot('waiting');
    r = await run(`await wait(() => $('.ar-say .ds-alert')); const o = { err: $('.ar-say .ds-alert__t').textContent, back: !!$('#oauth-btn-google') }; click($('#oauth-btn-github')); await wait(() => $('.ar-code')); click($$('.ar-v .ds-btn').find((n) => n.textContent === 'Cancel')); o.cancel = !!$('#oauth-btn-google'); const n = CALLS.length; await idle(1800); o.quiet = CALLS.length === n; return o;`);
    ok(r.err === 'This account is not allowed here' && r.back && r.cancel && r.quiet, at + 'refused there: back at the ways in with why; Cancel stops asking', r);
    // Telegram's popup closed: its own embedded button comes, with the words.
    r = await run(`window.OPENED = null; await SI({ google: true }, { '/api/auth/oauth/start': 'late' }).then((s) => s.start()); await wait(() => $('#oauth-btn-google')); click($('#oauth-btn-google')); await idle(50); click($('#collab-login-link')); await idle(900); return { form: !!$('#collab-login-name'), code: !!$('.ar-code'), opened: window.OPENED };`);
    ok(r.form && !r.code && !r.opened, at + 'a provider\'s answer that comes late does not take the place of the form opened meanwhile', r);
    r = await run(`window.Telegram = { Login: { auth: (o, cb) => cb(false) } }; const s = await SI({ telegram: true, telegramBotId: '12345', password: false }, {}, { bot: '' }); s.start(); await wait(() => $('#oauth-btn-telegram')); click($('#oauth-btn-telegram')); await wait(() => $('.ar-tg')); return { say: $('.ar-say').textContent, tg: $('.ar-tg').textContent, btn: !!$('#oauth-btn-telegram') };`);
    ok(/did not finish/.test(r.say) && /does not know its bot/.test(r.tg) && !r.btn, at + 'Telegram\'s popup closed: its embedded button instead, and why', r);
    // No answer, a slow one, an older server, and a server that cannot be reached at all.
    r = await run(`const st = window.setTimeout; window.setTimeout = (f, ms, ...a) => st(f, ms === 6000 ? 200 : ms, ...a); const o = {}; await SI({}, { '/api/auth/password': 'slow' }).then((s) => s.start()); await wait(() => $('#login-submit')); put($('#login-password'), 'x'); put($('#login-code'), '111111'); click($('#login-submit')); o.busy = $('#login-submit').getAttribute('aria-busy'); await wait(() => $('.ar-say .ds-alert')); o.slow = $('.ar-say').textContent; await wait(() => /Incorrect/.test($('.ar-say').textContent)); window.setTimeout = st; o.after = $('.ar-say').textContent; return o;`);
    ok(r.busy === 'true' && r.slow === 'The server is taking a while to answer' && r.after === 'Incorrect password or code', at + 'a slow answer is said, then what it was', r);
    r = await run(`const o = {}; await SI({}, { '/api/auth/collab': 'old', '/api/auth/methods': 'old' }).then((s) => s.start()); await wait(() => $('.ar-tg')); o.tg = $('.ar-tg').textContent; click($('#collab-login-link')); put($('#collab-login-name'), 'Sam'); put($('#collab-login-pass'), 'plum'); click($('#collab-login-submit')); await wait(() => $('.ar-say .ds-alert')); o.collab = $('.ar-say').textContent;
      const f = window.fetch; window.fetch = () => Promise.reject(new TypeError('Failed to fetch')); const s = CrundiSignin.mount(document.getElementById('login-screen'), { store() {}, done() {}, desktop: () => false }); s.start(); await wait(() => $('.ar-say .ds-alert')); o.none = $('.ar-v').textContent; window.fetch = f; await fetch('/fx', { method: 'POST', body: '{}' }); click($$('.ar-v .ds-btn')[0]); o.again = !!(await wait(() => $('#login-submit'))); return o;`);
    ok(/bot’s name/.test(r.tg) && r.collab === 'This server does not support collaborators' && r.none === 'Could not reach the serverCheck the connection and try again.Try again' && r.again, at + 'an older server and one out of reach have their words, and Try again', r);
    // A collaborator.
    r = await run(`await SI({}).then((s) => s.start()); await wait(() => $('#collab-login-link')); click($('#collab-login-link')); const o = { only: !$('#login-submit') }; put($('#collab-login-name'), 'Sam'); put($('#collab-login-pass'), 'pear'); click($('#collab-login-submit')); await wait(() => $('.ar-say .ds-alert')); o.err = $('.ar-say').textContent; o.pass = $('#collab-login-pass').value; return o;`);
    ok(r.only && r.err === 'That name and passcode do not match, or the access has ended' && r.pass === '', at + 'a collaborator\'s way in stands alone; a wrong passcode is said', r);
    await shot('collaborator');
    r = await run(`put($('#collab-login-pass'), 'plum'); click($('#collab-login-submit')); await wait(() => DONE.length); const o = { done: DONE.slice(), kept: KEPT.slice() }; click($('#collab-login-back')); o.back = !!$('#login-submit'); click($('#collab-login-link')); $('#collab-login-name').focus(); key('Escape'); o.esc = !!$('#login-submit'); return o;`);
    ok(r.esc && same(r.done, ['collaborator']) && same(r.kept, ['C']) && r.back, at + 'the right one opens the app; Back is the ordinary sign-in', r);
    // The first run.
    r = await run(`await SI({ setupRequired: true }).then((s) => s.start()); await wait(() => $('#setup-submit')); const o = {}; put($('#setup-pw'), 'short'); click($('#setup-submit')); await idle(50); o.short = $('.ar-say').textContent; o.asked = CALLS.filter((c) => c[1] === '/api/auth/setup').length; put($('#setup-pw'), ''); return o;`);
    ok(r.short === 'The password needs at least 12 characters' && r.asked === 0, at + 'the first run: a short password is said before it is sent', r);
    r = await run(`await SI({ setupRequired: true }).then((s) => s.start()); await wait(() => $('#setup-submit')); return {};`); await shot('first-run');
    r = await run(`put($('#setup-pw'), 'a long enough one'); click($('#setup-submit')); await wait(() => $('#setup-done')); const o = { code: $('.ds-kv').textContent, off: $('#setup-done').disabled, uri: $('#setup-uri').href.slice(0, 10) }; $('#setup-saved').checked || document.getElementById('setup-saved').click(); o.on = !$('#setup-done').disabled; return o;`);
    ok(/JBSWY3DP/.test(r.code) && r.off && r.on && r.uri === 'otpauth://', at + 'then the authenticator\'s code, once: Continue waits for the tick', r);
    await shot('authenticator');
    r = await run(`DONE.length = 0; click($('#setup-done')); const o = { done: DONE.slice() }; await SI({ setupRequired: true }).then((s) => s.start()); await wait(() => $('#setup-restore-link')); click($('#setup-restore-link')); put($('#lr-prefix'), 'mine/'); $('#lr-prefix').focus(); key('Escape'); o.esc = !!$('#setup-submit'); click($('#setup-restore-link')); o.still = $('#lr-prefix').value; click($('#lr-find')); await wait(() => $('.ar-say .ds-alert')); o.none = $('.ar-say').textContent; put($('#lr-bucket'), 'empty'); click($('#lr-find')); await wait(() => /No backups/.test($('.ar-say').textContent)); o.empty = $('.ar-say').textContent; put($('#lr-endpoint'), 'https://a.example.com'); put($('#lr-bucket'), 'crundi'); put($('#lr-key'), 'AK'); put($('#lr-secret'), 'SK'); click($('#lr-find')); await wait(() => $('.ar-pick .ds-opt')); o.picks = $$('.ar-pick .ds-opt__d').map((n) => n.textContent); o.prim = $$('.ar-col .ds-btn--primary').map((n) => n.id); return o;`);
    ok(r.esc && r.still === 'mine/', at + 'Esc leaves the restore, and what was typed is still there', r);
    ok(same(r.done, ['setup']) && r.none === 'Enter the bucket' && /^No backups in this folder/.test(r.empty) && same(r.picks, ['harbour · 46 MB', 'harbour · 45 MB']) && same(r.prim, ['lr-go']), at + 'the restore: why not, none there, then the backups to choose from', r);
    await run('await idle(300); return 1;'); await shot('restore');
    r = await run(`const o = {}; click($('#lr-go')); await idle(60); o.pass = $('.ds-dlg__err').textContent; await fetch('/fx', { method: 'POST', body: '{"methods":{"setupRequired":true}}' }); put($('#lr-pass'), 'secret'); click($('#lr-go')); await wait(() => $('.ar-run .ds-mline')); o.run = $('.ar-run').textContent; o.bar = $('.ar-run .ds-mline__fill').style.width; return o;`);
    ok(r.pass === 'Enter the passphrase the backup was made with' && r.run === 'Downloading, 40%' && r.bar === '40%', at + 'how far it is', r);
    await shot('restoring');
    r = await run(`await wait(() => $('.ar-say .ds-alert')); const o = { err: $('.ar-say').textContent, back: !!$('#lr-go') }; click($('#lr-go')); await wait(() => /ready/.test(($('.ar-say') || {}).textContent || '')); o.ready = $('.ar-say').textContent; return o;`);
    ok(r.err === 'The passphrase is not right' && r.back && r.ready === 'The backup is ready. Restart Crundi to finish restoring it.', at + 'a wrong passphrase brings the form back; done says what is next', r);
    // The phone app, and a start-up with no answer.
    r = await run(`const s = await SI({}); let went = 0; s.pair({ can: true, go: () => { went++; } }); click($$('.ar-v .ds-btn')[0]); return { t: $('.ar-t').textContent, went, forms: $$('.ar-v input').length };`);
    ok(r.t === 'Pair this phone again' && r.went === 1 && r.forms === 0, at + 'the phone app has one way forward, and no form', r);
    await shot('pair-again');
    r = await run(`const s = await SI({}); let again = 0; s.stuck(() => { again++; }); click($$('.ar-v .ds-btn')[0]); return { prim: $('.ar-v .ds-btn').classList.contains('ds-btn--primary'), t: $('.ar-v').textContent, again };`);
    ok(r.t === 'The server did not answerIt may still be starting. Wait a moment, then try again.Try again' && r.prim && r.again === 1, at + 'a start-up with no answer says so', r);
    await shot('no-answer');
    r = await run(`const b = document.getElementById('boot'); b.style.display = ''; b.classList.remove('gone'); document.getElementById('boot-note').textContent = 'Starting your workbench'; await idle(300); return { over: document.elementFromPoint(innerWidth / 2, innerHeight / 2 + 70) && getComputedStyle(b).backgroundColor };`);
    ok(r.over === 'rgb(14, 15, 17)', at + 'the start-up screen is the mark on --bg0', r);
    await shot('start-up');
    await run(`document.getElementById('boot').style.display = 'none'; return 1;`);
  },
});

// F50: a secret Claude asked for before the page opened floats over the page at once, as the PC client does (the
// sec-dock), not only after the next request or a visit to the Secrets tab.
TABS.push({
  name: 'Secrets waiting at start', page: true, offline: true,
  api: (m, p) => {
    if (p === '/api/status') return { ok: true, role: 'owner' };
    if (p === '/api/projects' && m === 'GET') return { ok: true, projects: [{ alias: 'harbour', name: 'Harbour', path: '/home/me/harbour' }] };
    if (p === '/api/projects/config') return { ok: true, projectsDir: '/home/me/projects', mode: 'multi' };
    if (p === '/api/state') return { ok: true, terminals: [] };
    if (p === '/api/secrets') return { ok: true, secrets: [{ id: 's1', name: 'STRIPE_KEY', description: '', createdAt: new Date().toISOString(), lock: 'passphrase' }], requests: [{ id: 'r1', secretId: 's1', secretName: 'STRIPE_KEY', kind: 'get', lock: 'passphrase', project: 'harbour' }] };
    if (/^\/api\/(usage|voice|telegram|widgets|inbox|factory|kanban)/.test(p)) return { ok: true };
    return m === 'POST' ? { ok: true } : undefined;
  },
  mount: ``,
  ready: `$('#app') && $('.sec-dock')`,
  more: async ({ run, ok, at }) => {
    const r = await run(`const d = $('.sec-dock'); return { up: !!d, cards: d ? d.querySelectorAll('.cc-req').length : 0, name: d ? d.textContent.includes('STRIPE_KEY') : false };`);
    ok(r.up && r.cards === 1 && r.name, at + 'a secret asked for before the page opened floats over it at once', r);
  },
});

// Over the app: adding a project, an app signing in, an older bot's data, a newer page, a client that is too old, the
// download tray, What's new and Connect a phone.
const AR = {};
TABS.push({
  name: 'Around', page: true, offline: true, seed: `sessionStorage.setItem('crundi_app_login','${'ab12'.repeat(6)}');`,
  api: async (m, p, body) => {
    if (p === '/fx') { Object.assign(AR, body); return { ok: true }; }
    if (p === '/api/status') return { ok: true, role: 'owner' };
    if (p === '/api/projects/config') return { ok: true, projectsDir: '/home/me/projects', mode: AR.mode || 'multi' };
    if (p === '/api/projects' && m === 'GET') return { ok: true, projects: [{ alias: 'harbour', name: 'Harbour', path: '/home/me/harbour' }] };
    if (p === '/api/projects/check-path') return { ok: true, exists: body.path !== '/home/me/new' };
    if (p === '/api/projects') { AR.added = body; return body.alias === 'harbour' ? { ok: false, error: 'There is already a project called harbour' } : { ok: true }; }
    if (p === '/api/import/check') return { ok: true, available: true };
    if (p === '/api/import') return AR.importFails ? { ok: false, error: 'The old file could not be read' } : { ok: true, projects: 3 };
    if (p === '/api/auth/app/info') return { ok: true, confirmCode: '4821', device: { name: 'Studio PC' } };
    if (p === '/api/auth/app/approve') return AR.approveFails ? { ok: false, error: 'This sign-in request has expired or was already answered.' } : { ok: true };
    if (p === '/api/pair/start' && AR.noCode) return { ok: false, error: 'Pairing is off on this server' };
    if (p === '/api/pair/start') return { ok: true, code: 'c1', mark: '', qr: '<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="#fff"/><path d="M1 1h3v3H1zM6 1h3v3H6zM1 6h3v3H1zM6 6h2v2H6z"/></svg>', link: 'crundi://pair#x', expiresIn: 300 };
    if (p === '/api/pair/status') return { ok: true, state: AR.pair || 'waiting', device: { name: 'Pixel 9' } };
    if (p === '/api/pair/cancel') { AR.cancelled = body.code; return { ok: true }; }
    if (p === '/api/state') return { ok: true, terminals: [] };
    if (p === '/fx-get') return { ok: true, fx: AR };
    if (/^\/api\/usage(\/latest)?$/.test(p)) return { ok: true, fetchedAt: new Date(Date.now() - 125000).toISOString(), stale: true, error: 'HTTP 429', fiveHour: { utilization: 61, resetsAt: new Date(Date.now() + 83 * 60000).toISOString() }, week: { utilization: 70, resetsAt: new Date(Date.now() + 82 * 3600000).toISOString() } };
    if (p === '/api/usage/history') return { ok: true, records: Array.from({ length: 48 }, (_, i) => ({ at: Date.now() - (48 - i) * 1800000, five: (i * 7) % 90, week: 20 + i, fiveOpt: 50, weekOpt: 30 + i / 2 })) };
    if (p === '/api/kanban' && m === 'GET') return AR.board ? { ok: true, board: { statuses: ['backlog', 'todo'], tasks: [] } } : { ok: false, error: 'the board file could not be read' };
    if (/^\/api\/(usage|voice|telegram|widgets|inbox|factory)/.test(p)) return { ok: true };
    return m === 'POST' ? { ok: true } : undefined;
  },
  mount: `window.FX = (o) => fetch('/fx', { method: 'POST', body: JSON.stringify(o) }); window.DLG = () => $('.ds-dlg.is-open'); window.BTN = (t) => [...DLG().querySelectorAll('.ds-dlg__foot .ds-btn')].find((n) => n.textContent === t);`,
  ready: `$('#app') && DLG()`,
  more: async ({ run, ok, at, w, shot }) => {
    const calm = () => shots && run(`document.querySelectorAll('.ds-toast.is-open').forEach((n) => { n.style.opacity = '0'; }); await idle(450); return 1;`); // a picture of what is at rest
    // What start-up asks comes one after the other: the app first or the import, never one over the other.
    let r = await run(`const o = { n: $$('.ds-dlg.is-open').length, seen: [] }; for (let i = 0; i < 2; i++) { const t = await wait(() => DLG() && DLG().querySelector('.ds-dlg__t').textContent); o.seen.push(t); if (/Sign in Crundi/.test(t)) { o.code = $('.ar-code').textContent; o.foot = [...DLG().querySelectorAll('.ds-dlg__foot .ds-btn')].map((n) => n.textContent); await FX({ approveFails: true }); click(BTN('Allow')); await wait(() => $('.ds-dlg .ds-alert')); o.err = $('.ds-dlg .ds-alert__t').textContent; window.HOLD = 1; } return o; }`);
    const first = r.seen && r.seen[0];
    if (/Import/.test(first || '')) {
      await calm(); await shot('import');
      r = await run(`await FX({ importFails: true }); click(BTN('Import')); await wait(() => $('.ds-dlg .ds-alert')); const o = { err: $('.ds-dlg .ds-alert__t').textContent }; await FX({ importFails: false }); click(BTN('Import')); await wait(() => $('.ds-toast.is-open')); o.said = $('.ds-toast').textContent; await wait(() => DLG() && /Sign in Crundi/.test(DLG().textContent)); o.code = $('.ar-code').textContent; return o;`);
      ok(r.err === 'The old file could not be read' && r.said === 'Imported 3 projects' && r.code === '4821', at + 'the import: why it failed, then what came in; the app\'s question after it', r);
      await calm(); await shot('app-sign-in');
      r = await run(`await FX({ approveFails: true }); click(BTN('Allow')); await wait(() => $('.ds-dlg .ds-alert')); const o = { err: $('.ds-dlg .ds-alert__t').textContent }; await FX({ approveFails: false }); click(BTN('Allow')); await wait(() => !DLG()); await wait(() => $('.ds-toast.is-open') && /signed in/.test($('.ds-toast').textContent)); o.said = $('.ds-toast').textContent; return o;`);
    } else {
      await calm(); await shot('app-sign-in');
      r = await run(`const o = { err: $('.ds-dlg .ds-alert__t').textContent }; await FX({ approveFails: false }); click(BTN('Allow')); await wait(() => $('.ds-toast.is-open') && /signed in/.test($('.ds-toast').textContent)); o.said = $('.ds-toast').textContent; await wait(() => DLG() && /Import/.test(DLG().textContent)); return o;`);
      await calm(); await shot('import');
      const x = await run(`await FX({ importFails: false }); click(BTN('Import')); await wait(() => $('.ds-toast.is-open') && /Imported/.test($('.ds-toast').textContent)); return { said: $('.ds-toast').textContent };`);
      ok(x.said === 'Imported 3 projects', at + 'the import says what came in', x);
    }
    ok(/^This sign-in request has expired/.test(r.err) && r.said === 'Crundi on Studio PC is signed in. You can go back to the app.', at + 'an app signing in: the code to compare, a refusal said in the dialog, then done', r);
    // Add a project.
    r = await run(`await wait(() => !DLG()); document.querySelector('[data-action=add-project]').click(); await wait(DLG); const o = { labels: [...DLG().querySelectorAll('.ds-label')].map((n) => n.textContent), off: BTN('Add').disabled }; return o;`);
    ok(same(r.labels, ['Alias', 'Folder', 'Name']) && r.off, at + 'Add project: the alias, the folder, the name; Add waits for what it needs', r);
    await calm(); await shot('add-project');
    r = await run(`const f = [...DLG().querySelectorAll('input')]; put(f[0], 'harbour'); put(f[1], '/home/me/harbour'); click(BTN('Add')); await wait(() => $('.ds-dlg .ds-alert')); const o = { err: $('.ds-dlg .ds-alert__t').textContent }; put(f[0], 'New Site'); put(f[1], '/home/me/new'); click(BTN('Add')); const q = await wait(() => $$('.ds-dlg.is-open').find((n) => /Make this folder/.test(n.textContent))); o.ask = q && q.querySelector('.ds-dlg__p').textContent; click([...q.querySelectorAll('.ds-btn')].find((n) => n.textContent === 'Cancel')); await wait(() => $('.ds-dlg__err')); o.no = $('.ds-dlg__err').textContent; click(BTN('Add')); const q2 = await wait(() => $$('.ds-dlg.is-open').find((n) => /Make this folder/.test(n.textContent))); click([...q2.querySelectorAll('.ds-btn')].find((n) => n.textContent === 'Make it')); await wait(() => !DLG()); o.added = (await (await fetch('/fx-get')).json()).fx.added; return o;`);
    ok(r.err === 'There is already a project called harbour' && r.ask === '/home/me/new is not there yet.' && r.no === 'This folder is not there' && same(r.added, { alias: 'newsite', path: '/home/me/new', name: 'newsite', create: true }), at + 'a refusal is said in the dialog; a folder that is not there is asked about, never confirm()', r);
    // A newer page.
    r = await run(`await idle(300); let up = 0; CrundiNotices.sync(() => { up++; }); CrundiNotices.sync(() => {}); const n = $('.ar-float'), b = n.getBoundingClientRect(), nav = $('.shl-nav'), o = { one: $$('.ar-float').length, in: b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight, clear: !nav || nav.getBoundingClientRect().top >= b.bottom }; window.UP = () => up; return o;`);
    ok(r.one === 1 && r.in && r.clear, at + 'a newer page: one notice, in the window and over the bottom bar, not on it', r);
    await run('await idle(250); return 1;'); await shot('newer-page');
    r = await run(`click($$('.ar-float .ds-btn')[0]); return { up: UP(), gone: !$('.ar-float') };`);
    ok(r.up === 1 && r.gone, at + 'Update updates', r);
    // The download tray.
    r = await run(`const f = window.fetch; let step; window.fetch = (u, i) => /\\/fake$/.test(String(u)) ? Promise.resolve(new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(400000)); step = () => { c.enqueue(new Uint8Array(600000)); c.close(); }; i.signal.addEventListener('abort', () => c.error(new DOMException('x', 'AbortError'))); } }), { headers: { 'Content-Length': '1000000' } })) : /\\/gone$/.test(String(u)) ? Promise.resolve(new Response('{"error":"The file is gone"}', { status: 404 })) : f(u, i);
      HTMLAnchorElement.prototype.click = function () { window.SAVED = this.download; }; const o = {};
      const d = crundiDownload({ url: '/api/fake', name: 'harbour-release-2026-12-23-with-a-rather-long-name.tar.gz' }); await wait(() => $('.ar-dl .ds-mline')); o.going = $('.ar-dl__s').textContent; o.bar = $('.ar-dl .ds-mline__fill').style.width; window.STEP = step; window.D = d; const e = await crundiDownload({ url: '/api/gone', name: 'notes.txt' }); o.fail = [e.ok, $$('.ar-dl__s')[1].textContent]; o.quiet = await crundiDownload({ url: '/api/gone', name: 'q', quiet: true }); o.rows = $$('.ar-dl').length; return o;`);
    ok(r.going === '391 KB of 977 KB' && r.bar === '40%' && same(r.fail, [false, 'The file is gone']) && r.quiet && r.quiet.error === 'The file is gone' && r.rows === 2, at + 'the download tray: how far, why it failed; a quiet one leaves no row', r);
    await shot('downloads');
    r = await run(`STEP(); await D; const o = { said: $('.ar-dl.is-done .ar-dl__s').textContent, saved: window.SAVED }; $$('.ar-dl__x').forEach(click); const c = crundiDownload({ url: '/api/fake', name: 'big.iso' }); await wait(() => $('.ar-dl .ds-mline')); click($('.ar-dl__x')); o.cancel = await c; o.off = $('.ar-dl__s').textContent; return o;`);
    ok((await run(`return { a: document.getAnimations().filter((a) => a.effect && a.effect.target && a.effect.target.closest('.ar-dls, .ar-float')).length };`)).a === 0, at + 'nothing in the tray moves by itself');
    ok(r.said === 'Saved, 977 KB' && /^harbour-release/.test(r.saved) && r.cancel.cancelled && r.off === 'Cancelled', at + 'saved, and one that is cancelled', r);
    // What's new.
    r = await run(`const steps = [{ id: 'a', tag: 'Chats', title: 'Every chat has a tidy menu', body: 'Icon, name, mode and model are in one place.', keys: [{ keys: ['Ctrl', 'K'], text: 'Search everything' }], art: '<div class="wna"><div id="wn-t" style="position:absolute;inset:40px;background:var(--bg-card);border:1px solid var(--border)"></div></div>', artTitle: 'A chat', version: '1.22.0' }, { id: 'b', title: 'Second', body: 'Two', tag: 'Files' }];
      CrundiWhatsNew.open({ version: '1.22.0', steps, palette: { 'bg-card': 'rgb(1, 2, 3)', border: 'rgb(4, 5, 6)' } }); await wait(() => $('.wn-root.in')); await idle(300); const o = { bg: getComputedStyle($('#wn-t')).backgroundColor, root: getComputedStyle($('.wn-root')).backgroundColor, s: sideScroll(''), mark: !!$('.wn-logo .cb-headmark') && !!$('.wn-name .cb-word'), foot: $('.wn-foot').getBoundingClientRect().bottom <= innerHeight + 1 }; return o;`);
    ok(r.bg === 'rgb(1, 2, 3)' && r.root === 'rgb(14, 15, 17)' && r.foot && r.mark, at + 'What\'s new: the frame in today\'s colours, a step in its own', r);
    await shot('whats-new');
    r = await run(`key('ArrowRight'); key('ArrowRight'); const o = { t: $('.wn-title').textContent, list: $$('.wn-li b').map((n) => n.textContent) }; await idle(100); return o;`);
    ok(r.t === 'You are up to date' && same(r.list, ['Every chat has a tidy menu', 'Second']), at + 'its end lists what was in it', r);
    await calm(); await shot('whats-new-end');
    // Connect a phone.
    r = await run(`key('Escape'); await wait(() => !$('.wn-root')); await FX({ pair: 'waiting', cancelled: '' }); CrundiPhone.connect({ apiFetch: fetch, toast() {} }); await wait(() => $('.ar-ph__pic svg')); const o = { t: $('.ar-ph__t').textContent, s: $('.ar-ph__s').textContent, b: $$('.ar-ph__a .ds-btn').map((n) => n.textContent) }; return o;`);
    ok(/point it here/.test(r.t) && /QR code/.test(r.s) && /Code expires in [45]:/.test(r.s) && same(r.b, ['Copy the pairing link']), at + 'Connect a phone: the picture, how long it lasts, the link', r);
    await calm(); await shot('connect-a-phone');
    r = await run(`click(BTN('Close')); await idle(200); const o = { back: (await (await fetch('/fx-get')).json()).fx.cancelled }; await FX({ pair: 'expired' }); CrundiPhone.connect({ apiFetch: fetch, toast() {} }); await wait(() => /ran out/.test(($('.ar-ph__t') || {}).textContent || '')); o.over = $$('.ar-ph__a .ds-btn').map((n) => n.textContent); click($$('.ar-ph__a .ds-btn')[0]); await FX({ pair: 'paired' }); await wait(() => /connected/.test($('.ar-ph__t').textContent)); o.t = $('.ar-ph__t').textContent; o.shut = !!(await wait(() => !DLG(), 5000)); return o;`);
    ok(r.back === 'c1' && same(r.over, ['New code']) && r.t === 'Pixel 9 connected' && r.shut, at + 'closed, its code is taken back; run out, a new one; connected, it closes by itself', r);
    // No code to show: the reason and New code, with no empty square over them (N38).
    r = await run(`await FX({ pair: 'waiting', noCode: true }); CrundiPhone.connect({ apiFetch: fetch, toast() {} }); await wait(() => /Pairing is off/.test(($('.ar-ph__t') || {}).textContent || '')); const o = { pic: !!$('.ar-ph__pic'), b: $$('.ar-ph__a .ds-btn').map((n) => n.textContent) }; await idle(300); window.PH = o; return o;`);
    ok(!r.pic && same(r.b, ['New code']), at + 'no pairing code: why, and New code, with no empty picture', r);
    await calm(); await shot('no-code');
    r = await run(`await FX({ noCode: false }); click($$('.ar-ph__a .ds-btn')[0]); await wait(() => $('.ar-ph__pic svg')); const o = { again: true }; click(BTN('Close')); await wait(() => !DLG()); return o;`);
    ok(r.again, at + 'New code brings the picture back', r);
    // The usage history: each fact once, the reset as a time of 24 hours, how old it is once.
    r = await run(`document.getElementById('shl-meters').click(); await wait(() => $$('.shl-um').length >= 2 && $('.inf-uc')); await idle(1000); const o = { rows: $$('.shl-um').map((n) => n.querySelector('.shl-um__s').textContent), notes: $$('.shl-um__n').length, cut: $$('.shl-um *').filter((n) => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflow === 'hidden').map((n) => n.className) }; return o;`);
    ok(/^72% of the window gone\. Resets in 1h 2\dm, \w{3} \d\d:\d\d$/.test((r.rows || [])[0] || '') && /^5[01]% of the week gone\. Resets in 3d (9|10)h, \w{3} \d\d:\d\d/.test(r.rows[1] || '') && r.notes === 1 && !r.cut.length, at + 'the usage says each window’s share gone and its end once, and once how old it is', r);
    await calm(); await shot('usage');
    // The board that did not load says why, with Retry, and Retry brings it.
    r = await run(`if ($('#usage-modal.visible')) click($('#uc-close')); else CrundiDS.closeSheet(); await idle(400); await FX({ board: false }); document.querySelector('#tab-bar [data-tab=kanban]').click(); const a = await wait(() => $('#kanban-panel .ds-alert')); await idle(300); const o = { t: a.querySelector('.ds-alert__t').textContent, s: sideScroll('') }; return o;`);
    ok(r.t === 'Could not load the board: the board file could not be read', at + 'a board that did not load says why', r);
    await calm(); await shot('board-failed');
    r = await run(`await FX({ board: true }); click($('#kanban-panel .ds-alert button')); await wait(() => !$('#kanban-panel .ds-alert') && $('#kanban-panel .kan-root')); await idle(200); return { t: $('#kanban-panel').textContent };`);
    ok(/To do/.test(r.t || ''), at + 'Retry brings the board', r);
    // A client that is too old, last: it covers everything.
    r = await run(`CrundiNotices.outdated({ mark: '<svg class="cb-mini" viewBox="0 0 1 1"></svg>', kind: 'desktop', have: '1.20.0', needs: '1.22.0-dev.4', updater: { checkForUpdates: async () => ({ channel: 'production' }), setUpdateChannel: async () => {}, installUpdate() {} } }); await wait(() => /dev build/.test($('#update-required').textContent)); return { m: !!$('#update-required > .ar-in__mark + .ar-col'), b: $$('#update-required .ds-btn').map((n) => n.textContent), n: $('#update-required .ar-p').textContent };`);
    ok(r.m && same(r.b, ['Switch to dev builds', 'Check for update']) && r.n === 'This Crundi client is version 1.20.0. This server needs version 1.22.0-dev.4 or newer.', at + 'too old for the server: the mark, what it is, what is needed, and the dev channel when only that has it', r);
    await calm(); await shot('update-required');
  },
});

// ─── Web chat: Inbox, Info, Secrets, Browsers, Usage ───

// Inbox: its columns, its states and Copy. The words of Copy are held by test-inbox-plain.
const ibxAt = Date.now() - 3600000;
const ibxMsgs = (n) => Array.from({ length: n }, (_, i) => ({ id: 'm' + i, thread: 'chat:c1', kind: i ? 'message' : 'question', title: i ? 'Build ' + (200 - i) + ' is green' : 'Shall I deploy it now?', text: '- **Harbour** is ready\n- see `deploy.log` at https://harbour.example.com/a/rather/long/address/that/has/to/wrap/' + i, at: ibxAt - i * 60000, read: true, link: '/chat/c1', media: [] }));
const ibxThreads = Array.from({ length: 24 }, (_, i) => ({ key: i ? 'project:p' + i : 'chat:c1', kind: i ? 'project' : 'chat', title: i ? 'Project ' + i : 'Release notes for the harbour release', subtitle: i ? '' : 'Harbour', project: i ? 'p' + i : 'harbour', chatId: i ? '' : 'c1', unread: i === 3 ? 2 : 0, count: 30, last: { title: 'The last thing it said, which is longer than the row has room for', at: ibxAt - i * 86400000 } }));
TABS.push({
  name: 'Inbox',
  css: ['chat-log.css', 'inbox.css'],
  scripts: ['crundi-inbox.js'],
  api: (m, p, body, q) => (p === '/api/inbox/threads' ? { ok: true, unread: 2, threads: ibxThreads } : p === '/api/inbox' ? { ok: true, items: q.get('thread') === 'chat:c1' ? ibxMsgs(30) : [] } : p === '/api/inbox/read' ? { ok: true, unread: 0 } : p === '/api/bad' ? { ok: false, status: 500, error: 'The disk is full' } : undefined),
  mount: `window.BAD = false; window.COPIED = []; window.TAB = CrundiInbox.mount(document.getElementById('host'), { apiFetch: (p, o) => { (window.REQS = window.REQS || []).push(p + (o && o.body ? ' ' + o.body : '')); return fetch(BAD ? '/api/bad' : p, o); }, toast: (t, k) => CrundiToast.show(t, { kind: k }), copy: (t) => COPIED.push(t), visible: () => true, allowed: () => true, count: () => {}, mediaUrl: (m) => m.url, pic: () => '', openChat: () => {}, openLink: () => {} }); TAB.open();`,
  ready: `$$('.ds-lrow').length === 24`,
  refresh: `TAB.load()`,
  open: `click($('.ds-lrow'))`, opened: `$$('.ibx-msg').length === 30`, back: `click($('.ds-bar__back') || { dispatchEvent() { document.querySelector('.ds-cols').classList.remove('is-open'); } })`, closed: `!$('.ds-cols.is-open')`,
  more: async ({ run, ok, at, w, shot }) => {
    let r = await run(`TAB.back(); await idle(); click($('.ds-lrow')); await wait(() => $$('.ibx-msg').length === 30); await idle(); const c = document.querySelector('.ds-cols'), l = $('.ds-cols__list'), o = { list: l && Math.round(l.getBoundingClientRect().width), main: Math.round($('.ds-cols__main').getBoundingClientRect().width), back: !!$('.ds-bar__back'), end: Math.round($('.ibx-conv').scrollHeight - $('.ibx-conv').scrollTop - $('.ibx-conv').clientHeight), bars: $$('.ds-bar').length }; $$('.ibx-msg')[29].querySelector('[aria-label=Copy]').click(); o.copied = COPIED[0]; return o;`);
    ok(w >= 760 ? r.list === 400 && !r.back : r.list === null && r.back && r.main === w && r.bars === 1, at + 'the list keeps its own width beside the conversation; narrow, one at a time under one bar', r);
    ok(r.end <= 1 && /^Shall I deploy it now\?\n• Harbour is ready\n• see deploy\.log/.test(r.copied || ''), at + 'it opens at the newest, and Copy takes the whole message', r);
    // Events a moment apart are gathered, each conversation among them (an answer in one, a message in another).
    r = await run(`REQS.length = 0; TAB.event({ unread: 1, thread: 'chat:c1', item: { id: 'x', thread: 'chat:c1' } }); TAB.event({ unread: 1, thread: 'project:p3' }); await wait(() => REQS.some((p) => /threads/.test(p))); await idle(); return { asked: REQS.slice() };`);
    ok(!r.thrown && r.asked.filter((p) => p.startsWith('/api/inbox?') && p.includes('chat%3Ac1')).length === 1 && r.asked.some((p) => p.startsWith('/api/inbox/read') && p.includes('chat:c1')) && r.asked.filter((p) => p === '/api/inbox/threads').length === 1, at + 'the open conversation loads again, and is read, when another conversation\'s event follows its own', r);
    r = await run(`REQS.length = 0; TAB.event({ unread: 1, thread: 'project:p3' }); await wait(() => REQS.some((p) => /threads/.test(p))); await idle(); return { asked: REQS.slice(), name: getComputedStyle(document.querySelector('.ibx-bar > .ds-bar__t')).display };`);
    ok(!r.thrown && r.asked.length === 1 && r.name === 'block', at + 'an event about another one loads only the list; the bar says Inbox at every width', r);
    r = await run(`const o = {}; const h = document.getElementById('host'); h.textContent = ''; BAD = true; window.T2 = CrundiInbox.mount(h, { apiFetch: (p, x) => fetch(BAD ? '/api/bad' : p, x), toast: () => {}, copy: () => {}, visible: () => true, allowed: () => true, count: () => {}, mediaUrl: (m) => m.url, pic: () => '', openChat: () => {}, openLink: () => {} }); await T2.open(); await idle(); o.err = ($('.ds-alert') || {}).textContent; BAD = false; $('.ds-alert .ds-btn').click(); await wait(() => $$('.ds-lrow').length === 24); o.rows = $$('.ds-lrow').length; o.gone = !$('.ds-alert'); return o;`);
    ok(/Could not load the inbox: The disk is full/.test(r.err || '') && r.rows === 24 && r.gone, at + 'what failed is said, with Retry', r);
  },
});

// Secrets: the tab, the card that floats over the other tabs, and the dialogs. A made store: PINs 111111, passphrase 'correct horse'.
const agoIso = (days) => new Date(Date.now() - days * 86400000).toISOString();
let vault = null;
const newVault = () => ({
  secrets: [
    { id: 's1', name: 'STRIPE_KEY', description: 'Test mode, for the shop', createdAt: agoIso(2), lock: 'passphrase', needsUpgrade: false },
    { id: 's2', name: 'DEPLOY_TOKEN', description: '', createdAt: agoIso(1), lock: 'pin', needsUpgrade: true },
    ...Array.from({ length: 7 }, (_, i) => ({ id: 'n' + i, name: 'SERVICE_ACCOUNT_CREDENTIALS_FOR_THE_STAGING_CLUSTER_' + i, description: 'The staging cluster, region ' + i + ', read only', createdAt: agoIso(40 + i), lock: 'passphrase', needsUpgrade: false })),
  ],
  requests: [
    { id: 'r1', secretId: 's2', secretName: 'DEPLOY_TOKEN', project: 'harbour', reason: 'To publish the release', kind: 'run', command: 'curl -sS -H "Authorization: Bearer $TOKEN" https://harbour.example.com/api/releases \\\n  -d @release.json', envName: 'TOKEN', lock: 'pin', needsUpgrade: true, sessionId: 'c1' },
    { id: 'r2', secretId: 's1', secretName: 'STRIPE_KEY', project: 'harbour', reason: '', kind: 'get', command: '', envName: '', lock: 'passphrase', needsUpgrade: false, sessionId: '' },
  ],
  posts: [],
});
TABS.push({
  name: 'Secrets',
  css: ['chat-log.css', 'secrets.css'],
  scripts: ['crundi-secret-lock.js', 'crundi-chat-secrets.js', 'crundi-secrets.js'],
  api: (m, p, body) => {
    if (p === '/api/reset') { vault = newVault(); return { ok: true }; }
    if (p === '/api/handshake') return { ok: true, server: { capabilities: ['chat-secret-preauth', 'secret-passphrase', 'secret-edit', 'secret-upgrade'] } };
    if (p === '/api/secrets/chat') return { ok: true, grants: [], chats: {} };
    if (p !== '/api/secrets') return undefined;
    if (!vault) vault = newVault();
    if (m === 'GET') return { ok: true, secrets: vault.secrets, requests: vault.requests };
    vault.posts.push(body);
    const lockOk = (id, pin) => pin === ((vault.secrets.find((s) => s.id === id) || {}).lock === 'pin' ? '111111' : 'correct horse');
    if (body.action === 'reveal') return lockOk(body.id, body.pin) ? { ok: true, value: 'sk_test_line_one\nline two of ' + body.id } : { ok: false, error: 'Incorrect passphrase' };
    if (body.action === 'approve') {
      const r = vault.requests.find((x) => x.id === body.reqId);
      if (!lockOk(r.secretId, body.pin)) return { ok: false, error: 'Incorrect PIN' };
      vault.requests = vault.requests.filter((x) => x !== r);
      return { ok: true, preauthorised: !!body.allowForChat };
    }
    if (body.action === 'deny') { vault.requests = vault.requests.filter((x) => x.id !== body.reqId); return { ok: true }; }
    if (body.action === 'delete') { vault.secrets = vault.secrets.filter((x) => x.id !== body.id); return { ok: true }; }
    if (body.action === 'add') { vault.secrets.unshift({ id: 'new', name: body.name, description: body.description, createdAt: agoIso(0), lock: 'passphrase', needsUpgrade: false }); return { ok: true, id: 'new' }; }
    if (body.action === 'edit' || body.action === 'updateMeta') {
      const x = vault.secrets.find((q) => q.id === body.id);
      if (body.action === 'edit' && !lockOk(body.id, body.pin)) return { ok: false, error: 'Incorrect PIN' };
      Object.assign(x, body.name ? { name: body.name, description: body.description } : {}, body.newPin ? { lock: 'passphrase', needsUpgrade: false } : {});
      return { ok: true, relocked: !!body.newPin };
    }
    return { ok: false, error: 'Unknown secrets action' };
  },
  mount: `
    await fetch('/api/reset');
    window.FRONT = true; window.N = []; window.SAID = [];
    const call = (p, o) => fetch(p, o), toast = (t, k) => { SAID.push(t); CrundiToast.show(t, { kind: k }); };
    CrundiChatSecrets.configure({ apiFetch: call, toast }); await CrundiChatSecrets.supported();
    window.TAB = CrundiSecrets.mount(document.getElementById('host'), { apiFetch: call, toast, visible: () => FRONT, count: (n) => { if (N[N.length - 1] !== n) N.push(n); }, who: (r) => (r.sessionId ? 'Release notes, ' : '') + 'Harbour', canAllow: (r) => r.kind === 'run' && !!r.sessionId });
    TAB.show();`,
  ready: `$$('.sec-row').length === 9 && $$('.cc-req').length === 2`,
  refresh: `TAB.load()`,
  type: `.cc-req__f input`, typed: '1234',
  more: async ({ run, ok, at, w, mobile, shot }) => {
    // What waits.
    let r = await run(`const h = $('.sec-ask > .ds-card__head'); return { dot: !!(h && h.firstElementChild && h.firstElementChild.matches('.ds-dot.ds-dot--warn')), words: h ? h.textContent : '' };`);
    ok(r.dot && r.words === 'Waiting for you2', at + 'the "Waiting for you" head has the shared warn card\'s dot, its words and its count', r);
    r = await run(`const c = $$('.cc-req'); const o = { cards: c.map((x) => x.textContent), first: !!c[0].querySelector('.cc-req__f input'), second: !!c[1].querySelector('.cc-req__f input'), sel: !!c[0].querySelector('.ds-field--select'), n: N, focus: document.activeElement === c[0].querySelector('.cc-req__f input') };
      const go = c[1].querySelector('.ds-btn--primary'); go.click(); o.moved = !!c[1].querySelector('.cc-req__f input') && !c[0].querySelector('.cc-req__f input') && document.activeElement === c[1].querySelector('.cc-req__f input'); o.kind = c[1].querySelector('.cc-req__f input').getAttribute('aria-label') + c[1].querySelector('.cc-req__f input').placeholder;
      c[0].querySelector('.ds-btn--primary').click(); const i = c[0].querySelector('.cc-req__f input'); put(i, '12'); key('Enter'); await idle(); o.short = c[0].querySelector('.cc-req__e').textContent; put(i, '222222'); key('Enter'); await wait(() => /Incorrect/.test(c[0].querySelector('.cc-req__e').textContent)); o.wrong = c[0].querySelector('.cc-req__e').textContent; o.stays = c[0].isConnected; return o;`);
    ok(/Run a command with DEPLOY_TOKEN.*Release notes, Harbour.*To publish the release.*curl -sS.*\$TOKEN\. Claude does not see it/s.test(r.cards && r.cards[0]) && /Read STRIPE_KEY.*Claude will be able to read this value/.test(r.cards[1]), at + 'a request says who asks, what for, the command and what Claude sees', r);
    ok(r.first && !r.second && r.sel && r.n.slice(-1)[0] === 2, at + 'the first request is ready to be answered, with "Allow for this chat", and the tab counts two', r);
    ok(r.moved && r.kind === 'PassphrasePassphrase', at + 'Allow on another card opens its lock there', r);
    ok(r.short === 'Enter a 6-digit PIN' && r.wrong === 'Incorrect PIN' && r.stays, at + 'a short or wrong PIN is said on the card, which stays', r);
    await shot('ask');
    r = await run(`const c = $$('.cc-req')[0]; c.querySelector('.ds-check__input').click(); const o = { sel: c.querySelector('.ds-field--select').textContent }; const i = c.querySelector('.cc-req__f input'); put(i, '111111'); i.focus(); key('Enter'); await wait(() => $$('.cc-req').length === 1); o.said = SAID.slice(-1)[0]; await wait(() => $('.ds-dlg.is-open')); o.up = $('.ds-dlg').textContent; await idle(300); return o;`);
    ok(/1 hour/.test(r.sel || '') && r.said === 'Allowed, and for this chat from now on' && /A new lock for DEPLOY_TOKEN/.test(r.up || ''), at + 'the PIN and Enter allow it, for the chat too, and an old lock is offered a new one', r);
    await shot('upgrade');
    r = await run(`const d = $('.ds-dlg'), a = d.querySelector('[name=a]'), b = d.querySelector('[name=b]'), go = d.querySelector('[data-ds-dlg=ok]'); const o = { off: go.disabled }; put(a, '12345678'); o.rule = [...d.querySelectorAll('.ds-dlg__err')].filter((n) => !n.hidden).map((n) => n.textContent)[0]; put(a, 'battery staple'); put(b, 'battery'); o.two = [...d.querySelectorAll('.ds-dlg__err')].filter((n) => !n.hidden).map((n) => n.textContent)[0]; put(b, 'battery staple'); o.on = !go.disabled; go.click(); await wait(() => !$('.ds-dlg')); await idle(400); o.tags = $$('.sec-row .ds-tag').length; return o;`);
    ok(r.off && r.on && /not only digits/.test(r.rule || '') && r.two === 'The two do not match.' && r.tags === 0, at + 'the new passphrase is typed twice and meets the rule; the old mark is gone', r);

    // A value: the eye, the 30 seconds, leaving, Copy.
    r = await run(`const row = $$('.sec-row').find((n) => /STRIPE_KEY/.test(n.textContent)), eye = row.querySelector('[aria-label^="Show"]'); const o = { row: row.querySelector('.sec-row__at').textContent, old: $$('.sec-row__at')[8].textContent }; eye.click(); const d = await wait(() => $('.ds-dlg.is-open')); await idle(300); const i = d.querySelector('[name=lock]'); o.dots = !!d.querySelector('.cc-dots'); put(i, 'nope'); d.querySelector('[data-ds-dlg=ok]').click(); await wait(() => /Incorrect/.test(d.textContent)); o.wrong = !!$('.ds-dlg'); put(i, 'correct horse');
      const st = window.setTimeout, late = []; window.setTimeout = (f, ms) => (ms === 30000 ? (late.push(f), 7) : st(f, ms)); d.querySelector('[data-ds-dlg=ok]').click(); await wait(() => $('.sec-row .ds-pre')); window.setTimeout = st; o.v = $('.sec-row .ds-pre').textContent; o.eye = eye.getAttribute('aria-label'); o.n = late.length; await idle(400); window.LATE = late; return o;`);
    ok(r.row === '2 days ago' && /^[A-Z][a-z][a-z] \d+ [A-Z]|^\d+ [A-Z][a-z][a-z] \d{4}$/.test(r.old || ''), at + 'how old a secret is: "2 days ago", then the date', r);
    ok(!r.dots && r.wrong && /sk_test_line_one/.test(r.v || '') && /line two/.test(r.v) && r.eye === 'Hide the value of STRIPE_KEY' && r.n === 1, at + 'the eye asks for the passphrase and shows the value, all of its lines, under the row', r);
    await shot('shown');
    r = await run(`const got = []; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (s) => { got.push(s); return Promise.resolve(); } } }); const row = $$('.sec-row').find((n) => /STRIPE_KEY/.test(n.textContent)), cp = row.querySelector('[aria-label^="Copy"]'); cp.click(); await idle(); const o = { shown: got[0], dlg: !!$('.ds-dlg') }; LATE[0](); await idle(); o.after30 = !$('.sec-row .ds-pre'); cp.click(); const d = await wait(() => $('.ds-dlg.is-open')); put(d.querySelector('[name=lock]'), 'correct horse'); d.querySelector('[data-ds-dlg=ok]').click(); await wait(() => got.length > 1); o.asked = got[1]; await idle(400); o.none = !$('.sec-row .ds-pre');
      row.querySelector('[aria-label^="Show"]').click(); const e = await wait(() => $('.ds-dlg.is-open')); put(e.querySelector('[name=lock]'), 'correct horse'); e.querySelector('[data-ds-dlg=ok]').click(); await wait(() => $('.sec-row .ds-pre')); FRONT = false; TAB.leave(); await idle(); o.left = !document.querySelector('.sec-row .ds-pre'); return o;`);
    ok(/line two/.test(r.shown || '') && !r.dlg && r.after30, at + 'Copy copies what is shown; after 30 seconds it is hidden', r);
    ok(/sk_test_line_one\nline two/.test(r.asked || '') && r.none && r.left, at + 'Copy with nothing shown asks first and shows nothing; leaving the tab hides a value', r);

    // The card over the other tabs.
    r = await run(`await idle(400); const d = $('.sec-dock'), b = d && d.getBoundingClientRect(); const o = { up: !!d, box: b && [Math.round(b.left), Math.round(innerWidth - b.right), Math.round(innerHeight - b.bottom)], armed: !!(d && d.querySelector('.cc-req__f input')), focus: !!d && d.contains(document.activeElement) }; const i = d.querySelector('.cc-req__f input'); put(i, 'half'); TAB.event({ requests: ${JSON.stringify(newVault().requests.slice(1))}.concat([{ id: 'r9', secretId: 's1', secretName: 'STRIPE_KEY', kind: 'get', lock: 'passphrase' }]) }); await idle(); o.kept = d.querySelector('.cc-req__f input') === i && i.value; o.two = d.querySelectorAll('.cc-req').length; return o;`);
    ok(r.up && r.armed && !r.focus && (w <= 640 ? r.box[0] === 12 && r.box[1] === 12 && r.box[2] >= 60 : r.box[1] === 16 && r.box[2] === 16), at + 'on another tab it floats at the bottom right, without taking the keyboard', r);
    ok(r.kept === 'half' && r.two === 2, at + 'another request arriving leaves what is typed', r);
    await shot('dock');
    r = await run(`TAB.event({ requests: ${JSON.stringify(newVault().requests.slice(1))} }); const no = [...$('.sec-dock').querySelectorAll('.ds-btn')].find((b) => b.textContent === 'Reject'); no.click(); await wait(() => !$('.sec-dock')); const o = { gone: !$('.sec-dock'), said: SAID.slice(-1)[0] }; FRONT = true; await TAB.show(); o.ask = !!$('.sec-ask'); o.n = N.slice(-1)[0]; return o;`);
    ok(r.gone && r.said === 'Rejected' && !r.ask && r.n === 0, at + 'Reject answers it; with none left both are gone', r);

    // Search, a PIN's dots, the menu, Edit, Add, Delete.
    r = await run(`const o = {}; const s = $('.ds-search input') || (click($('.ds-search__open')), $('.ds-search input')); put(s, 'stripe'); await idle(); o.one = $$('.sec-row').length; put(s, 'zzz'); await idle(); o.none = $('.ds-empty').textContent; put(s, ''); await idle(); o.all = $$('.sec-row').length; s.focus(); key('Escape'); await idle();
      const more = $$('.sec-row [aria-label^="More"]')[0]; more.click(); await idle(300); o.menu = $$('.ds-mi, .ds-sheet__row').map((n) => n.textContent.trim()); $$('.ds-mi, .ds-sheet__row')[0].click(); const d = await wait(() => $('.ds-dlg.is-open')); await idle(300); const f = (n) => d.querySelector('[name=' + n + ']'); const vis = (n) => f(n).getClientRects().length > 0; o.asks = [vis('pin'), vis('a')]; put(f('value'), 'a\\nb'); o.asks2 = [vis('pin'), vis('a')]; put(f('value'), ''); f('relock').click(); o.asks3 = [vis('pin'), vis('a')]; f('relock').click(); put(f('name'), 'STRIPE_TEST_KEY'); d.querySelector('[data-ds-dlg=ok]').click(); await wait(() => !$('.ds-dlg')); await idle(300); o.name = $$('.sec-row__name')[0].textContent; return o;`);
    ok(r.one === 1 && /Nothing matches/.test(r.none || '') && r.all === 9 && same(r.menu, ['Edit', 'Delete']), at + 'search filters, and "…" has Edit and Delete', r);
    ok(same(r.asks, [false, false]) && same(r.asks2, [true, false]) && same(r.asks3, [true, true]) && r.name === 'STRIPE_TEST_KEY', at + 'Edit asks for the lock only when the value or the lock changes', r);
    r = await run(`const o = {}; [...document.querySelectorAll('.ds-bar .ds-btn')].find((b) => /Add/.test(b.textContent)).click(); const d = await wait(() => $('.ds-dlg.is-open')); await idle(300); const f = (n) => d.querySelector('[name=' + n + ']'); o.off = d.querySelector('[data-ds-dlg=ok]').disabled; put(f('name'), 'NEW'); put(f('value'), 'one\\ntwo'); o.hid = getComputedStyle(f('value')).webkitTextSecurity; put(f('pin'), 'battery staple'); put(f('again'), 'battery staple'); o.on = !d.querySelector('[data-ds-dlg=ok]').disabled; window.ADD = d; return o;`);
    ok(r.off && r.on && r.hid === 'disc', at + 'Add: a hidden value of several lines, the passphrase twice', r);
    await shot('add');
    // The value and description boxes are as tall as their lines (Esc asking first, ruling 34, is the shared form's).
    r = await run(`const tall = (n) => Math.round(ADD.querySelector('[name=' + n + ']').getBoundingClientRect().height); return { val: tall('value'), desc: tall('description') };`);
    ok(r.val > 50 && r.val < 100 && r.desc < 80, at + 'Add: the value and description boxes as tall as their lines (3 and 2), not 120', r);
    r = await run(`ADD.querySelector('[data-ds-dlg=ok]').click(); await wait(() => $$('.sec-row').length === 10); await idle(400); const o = { today: $$('.sec-row__at')[0].textContent }; $$('.sec-row [aria-label^="More"]')[0].click(); await idle(300); $$('.ds-mi, .ds-sheet__row')[1].click(); const d = await wait(() => $('.ds-dlg.is-open')); o.q = d.textContent; await idle(300); d.querySelector('[data-ds-dlg=ok]').click(); await wait(() => $$('.sec-row').length === 9); o.n = $$('.sec-row').length; await idle(300); return o;`);
    ok(r.today === 'today' && /Delete NEW\?/.test(r.q || '') && r.n === 9, at + 'an added secret is first, and Delete asks', r);
    r = await run(`CrundiSecretLock.ask({ title: 'Show the value', words: 'Enter the PIN of DEPLOY_TOKEN.', lock: 'pin', run: () => ({ ok: true }) }); const d = await wait(() => $('.ds-dlg.is-open')); await idle(300); const i = d.querySelector('[name=lock]'); put(i, '12a4'); const o = { v: i.value, on: d.querySelectorAll('.cc-dots .is-on').length, all: d.querySelectorAll('.cc-dots > span').length, mode: i.inputMode, go: d.querySelector('[data-ds-dlg=ok]').textContent.trim() }; return o;`);
    ok(r.v === '124' && r.on === 3 && r.all === 6 && r.mode === 'numeric' && r.go === 'Show', at + 'a PIN: digits only, and six dots that fill; its button says Show (as Android)', r);
    await shot('pin');
    r = await run(`key('Escape'); await wait(() => !$('.ds-dlg')); return { shut: !$('.ds-dlg') };`);
    ok(r.shut, at + 'Esc cancels it', r);
  },
});

// Browsers: the bar keeps what was chosen, the pictures, and "…". A made list; a picture is one pixel.
const PNG1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
let brs = null;
TABS.push({
  name: 'Browsers',
  css: ['browsers.css'],
  scripts: ['crundi-browsers.js'],
  api: (m, p, body) => {
    if (p === '/api/reset') { brs = { posts: [], list: Array.from({ length: 5 }, (_, i) => ({ key: 'k' + i, alias: 'harbour', name: i ? 'browser-17000' + i : 'checkout flow', url: 'http://localhost:300' + i + '/a/rather/long/path/that/does/not/fit?in=one&line=' + i, width: i % 2 ? 1280 : 393, height: i % 2 ? 720 : 852, consoleLogCount: i, on: i % 2 ? 'desktop' : 'server', ...(i === 3 ? { hostName: 'Office PC' } : {}) })) }; return { ok: true }; }
    if (!brs) return undefined;       // the page's icon
    if (p === '/api/browsers') return { browsers: brs.list, places: { server: true, desktop: true } };
    brs.posts.push([p, body]);
    if (p === '/api/browsers/open') { if (/nowhere/.test(body.url)) return { ok: false, error: 'It did not answer' }; brs.list.unshift({ key: 'new', alias: body.alias, name: body.name, url: body.url, width: body.width, height: body.height, consoleLogCount: 0, on: body.on || 'server' }); return { ok: true, key: 'new' }; }
    if (/screenshot$/.test(p)) return /k1/.test(p) ? { ok: false, error: 'It is still loading' } : { ok: true, data: PNG1 };
    if (/close$/.test(p)) { brs.list = brs.list.filter((b) => !p.includes('/' + b.key + '/')); return { ok: true }; }
    if (/navigate$/.test(p)) { brs.list.find((b) => p.includes('/' + b.key + '/')).url = body.url; return { ok: true }; }
    return p === '/api/posts' ? { ok: true, posts: brs.posts } : undefined;
  },
  mount: `await fetch('/api/reset'); window.PICS = []; window.DRAWN = []; window.TAB = CrundiBrowsers.mount(document.getElementById('host'), { apiFetch: (p, o) => fetch(p, o), toast: (t, k) => CrundiToast.show(t, { kind: k }), project: () => 'harbour', projectName: () => 'Harbour', drawer: () => ({ openUrl: (u, n) => DRAWN.push([u, n]) }), picture: (o) => PICS.push(o.name) }); TAB.show();`,
  ready: `$$('.br-card').length === 5`,
  refresh: `TAB.load()`,
  type: `.br-bar__url input`,
  more: async ({ run, ok, at, w, shot }) => {
    let r = await run(`const g = $$('.br-card').map((c) => Math.round(c.getBoundingClientRect().top)); const p = $('.br-shot').getBoundingClientRect(); return { across: g.filter((t) => t === g[0]).length, ratio: Math.round(p.width / p.height * 100), t: $$('.br-card')[0].textContent, t1: $$('.br-card')[1].textContent, t3: $$('.br-card')[3].textContent, opts: 0, bar: Math.round($('.br-bar').getBoundingClientRect().height), on: !!$('.br-bar__on') };`);
    ok(r.across === (w >= 1000 ? 3 : w >= 660 ? 2 : 1) && r.ratio === 160 && r.on && (w < 700 || r.bar === 48 || r.bar === 49), at + 'the pictures are 16:10, three, two or one across; the bar is one line where it fits', r);
    ok(/checkout flowThis server.*Harbour · 393×852$/.test(r.t) && /localhost:3001Desktop app.*1280×720 · 1 console line$/.test(r.t1) && /Office PC.*3 console lines/.test(r.t3), at + 'a card has its name or its host, where it runs, project, size and console lines', r);
    r = await run(`const o = {}; const c = $$('.br-card'); c[0].querySelector('.br-shot').click(); await wait(() => c[0].querySelector('img')); await idle(); o.at = c[0].querySelector('.br-shot__at').textContent; c[0].querySelector('.br-shot').click(); o.pics = PICS.slice(); c[1].querySelector('.br-shot').click(); await wait(() => c[1].querySelector('.br-shot__e')); o.bad = c[1].querySelector('.br-shot').textContent; o.spin = $$('.ds-spin').length; await TAB.load(); o.mono = getComputedStyle($('.br-bar__url input')).fontFamily; o.kept = !!c[0].querySelector('img') && c[0].isConnected; return o;`);
    ok(/^([01]\d|2[0-3]):\d\d$/.test(r.at || '') && /Geist Mono/.test(r.mono || '') && same(r.pics, ['checkout flow']) && /No picture: It is still loading/.test(r.bad || '') && r.spin === 0 && r.kept, at + 'a press takes the picture, another enlarges it; one that failed says why; a refresh keeps it', r);
    await shot('pictures');
    r = await run(`const dev = $('.br-bar__dev'), i = $('.br-bar__url input'); const o = { dev: dev.textContent }; click(dev); await idle(300); const it = $$('.ds-menu--select .ds-mi, .ds-sheet--select .ds-sheet__row'); o.n = it.length; it[9].click(); await idle(300); put(i, 'localhost:3000/x'); i.focus(); i.form.requestSubmit(); await wait(() => $$('.br-card').length === 6); o.dev2 = dev.textContent; o.url = i.value; o.post = (await (await fetch('/api/posts')).json()).posts.slice(-2)[0][1]; put(i, 'nowhere.example.com'); i.form.requestSubmit(); await wait(() => $('.ds-toast')); o.said = $('.ds-toast').textContent; return o;`);
    ok(/iPhone 16 Pro 393×852/.test(r.dev || '') && r.n === 16 && /iPad Air/.test(r.dev2 || '') && r.url === 'localhost:3000/x' && r.post && r.post.url === 'http://localhost:3000/x' && r.post.width === 820 && r.post.alias === 'harbour', at + 'Enter opens it at the device chosen; localhost gets http, and the address and the device stay', r);
    ok(/Could not open it: It did not answer/.test(r.said || ''), at + 'one that did not open says why', r);
    r = await run(`click($('.br-bar__dev')); await idle(300); const it = $$('.ds-menu--select .ds-mi, .ds-sheet--select .ds-sheet__row'), h = it.map((n) => Math.round(n.getBoundingClientRect().height)); key('Escape'); await idle(200); return { h: [...new Set(h)], n: it.length };`);
    ok(r.n === 16 && r.h.length === 1, at + 'every device in the list is on one line', r);
    r = await run(`const o = {}; const more = () => $$('.br-card [aria-label^="More"]')[0]; const pick = async (n) => { more().click(); await idle(300); const it = $$('.ds-mi, .ds-sheet__row'); o.menu = it.map((x) => x.textContent.trim()); it.find((x) => x.textContent.trim() === n).click(); await idle(300); }; await pick('Go to'); const d = await wait(() => $('.ds-dlg.is-open')); put(d.querySelector('[name=url]'), 'example.com/next'); d.querySelector('[data-ds-dlg=ok]').click(); await wait(() => !$('.ds-dlg')); await idle(300); o.u = $$('.br-card__u')[0].textContent; await pick('Open in the drawer'); o.drawn = DRAWN[0]; await pick('Close'); const q = await wait(() => $('.ds-dlg.is-open')); o.q = q.textContent; await idle(300); q.querySelector('[data-ds-dlg=ok]').click(); await wait(() => $$('.br-card').length === 5); o.left = $$('.br-card').length; return o;`);
    ok(same(r.menu, ['Go to', 'Screenshot', 'Open in the drawer', 'Close']) && r.u === 'https://example.com/next' && same(r.drawn, ['https://example.com/next', 'server']), at + '"…" goes to an address and opens it in the drawer', r);
    ok(/Close this browser\?/.test(r.q || '') && r.left === 5, at + 'Close asks first', r);
  },
});

// ─── Web chat: Info ───
let inf = null;
const GB = 1073741824;
const INF_SYS = {
  at: 1000, cpu: { overall: 34.2, cores: [12, 40, 71, 93, 5, 8, 22, 31] }, mem: { used: 12.4 * GB, total: 31.2 * GB, swapUsed: 0.4 * GB, swapTotal: 4 * GB }, disk: { used: 402 * GB, total: 468 * GB },
  load: { one: 2.41, five: 1.9, fifteen: 1.72 }, net: { rxPerSec: 1572864, txPerSec: 209715 }, uptimeSec: 86400 * 12 + 3600 * 4, processUptimeSec: 3600 * 7 + 120, processRssBytes: 412 * 1048576,
  host: { hostname: 'harbour-1', platform: 'linux', release: '6.8.0', arch: 'x64', cpuModel: 'Example 8-Core Processor', cores: 8 },
  interfaces: [{ name: 'eth0', addresses: [{ address: '203.0.113.24' }, { address: '2001:db8:85a3:8d3:1319:8a2e:370:7348' }] }],
  history: { cpu: Array.from({ length: 60 }, (_, i) => 20 + (i * 7) % 40), mem: Array.from({ length: 60 }, (_, i) => 38 + (i % 9)) },
};
TABS.push({
  name: 'Info',
  css: ['info.css'],
  scripts: ['crundi-forward-form.js', 'crundi-info.js'],
  api: (m, p, body) => {
    if (p === '/api/reset') {
      const DAY = 86400000, now = Date.now();
      const who = (id, name, project, o) => ({ id, name, project, telegram: '', branch: 'collab/' + name.toLowerCase() + '/' + project, expiresAt: now + 3 * DAY + 60000, tokensUsed: 0, tokenLimit: 0, allowedDomains: [], ...o });
      inf = {
        posts: [], noGit: true, sandbox: { ok: true, problems: [] },
        people: [who('a', 'Sam', 'harbour', { telegram: 'sam', tokensUsed: 1400000, tokenLimit: 2000000, allowedDomains: ['registry.npmjs.org', 'a-rather-long-host-name.internal.example.com'] }), who('b', 'Sam', 'tide', { telegram: 'sam', tokenLimit: 2000000, revoked: true }), who('d', 'Ines', 'harbour', { expiresAt: now + 5 * 3600000 + 60000 })],
        forwards: [{ host: 'harbour', port: 4310, mode: 'subdomain', url: 'https://harbour.crundi.example.com', public: true, project: 'harbour' }, { host: 'hook', port: 4500, mode: 'path', url: 'https://crundi.example.com/tunnel/hook/' }],
        tasks: [
          { id: 'npm-cache', label: 'npm cache', description: 'Packages npm keeps so it does not fetch them again.', available: true, bytes: 1.2 * GB, details: [] },
          { id: 'docker-system-prune', label: 'Stopped containers', description: 'Every stopped container, and what only they use.', danger: true, available: true, bytes: 0, details: ['tide-db', 'old-proxy'] },
          { id: 'apt-cache', label: 'Package archives', description: 'Installer files apt already unpacked.', elevated: true, available: false, bytes: 0, details: [], reason: 'Needs sudo without a password' },
          { id: 'pip-cache', label: 'pip cache', description: 'Wheels pip keeps.', available: true, bytes: 0, details: [] },
        ],
      };
      return { ok: true };
    }
    if (!inf) return undefined;       // the page's icon
    if (p === '/api/posts') return { ok: true, posts: inf.posts };
    if (p === '/api/no-sandbox') { inf.sandbox = { ok: false, canAutoFix: true, supported: true, problems: ['bubblewrap is not installed'] }; return { ok: true }; }
    if (m !== 'GET') inf.posts.push([m, p, body]);
    if (p === '/api/tunnel') return { tunnelUrl: 'https://crundi.example.com', tunnels: { main: { status: 'active' } }, named: true, target: '127.0.0.1:8080' };
    if (p === '/api/server-logs') return { logs: Array.from({ length: 60 }, (_, i) => ({ time: 1700000000000 + i * 1000, level: i === 20 ? 'error' : i === 30 ? 'warn' : 'info', text: 'line ' + (i + 1) })) };
    if (p === '/api/maintenance') {
      if (m === 'GET') return { tasks: inf.tasks };
      const t = inf.tasks.find((x) => x.id === body.id), freed = t.bytes;
      t.bytes = 0; t.details = [];
      return { ok: true, freed };
    }
    if (p === '/api/docker/forwards') return { ok: true, forwards: [{ host: 'harbour', state: 'container', container: { name: 'harbour-web', running: true } }, { host: 'hook', state: 'orphaned' }] };
    if (p === '/api/forwards/options') return { ok: true, domain: 'crundi.example.com', choices: [{ id: 'path', available: true }, { id: 'subdomain', available: true, suggestedDomain: 'example.com' }] };
    if (p === '/api/forwards') {
      if (m === 'GET') return { ok: true, forwards: inf.forwards };
      if (body.name === 'hook') return { ok: false, error: '"hook" is already in use.' };
      inf.forwards.push({ host: body.name, port: body.port, mode: body.mode, url: 'https://' + body.name + '.example.com', public: body.public, project: body.project });
      return { ok: true };
    }
    if (p.startsWith('/api/forwards/')) { inf.forwards = inf.forwards.filter((f) => f.host !== p.split('/').pop()); return { ok: true }; }
    if (p !== '/api/collaborators') return undefined;
    if (m === 'GET') return { ok: true, collaborators: inf.people, sandbox: inf.sandbox };
    const at = inf.people.find((x) => x.id === body.id);
    switch (body.action) {
      case 'create': {
        if (body.projects.includes('tide') && inf.noGit) return { ok: false, error: 'tide is not a git repository', needsGit: ['tide'] };
        const made = body.projects.map((x) => ({ id: 'n' + x, name: body.name, project: x, telegram: '', branch: 'collab/new', expiresAt: Date.now() + body.hours * 3600000, tokensUsed: 0, tokenLimit: body.tokenLimit, allowedDomains: [] }));
        inf.people.push(...made);
        return { ok: true, collaborators: made, passcode: 'brave-otter-41' };
      }
      case 'gitPreview': return { ok: true, files: 214, bytes: 3200000, risky: [{ path: 'certs/server.pem', why: 'a private key' }], excluded: [{ path: '.env', why: 'environment file' }], ignoring: ['node_modules'], wouldWriteIgnore: true };
      case 'initGit': inf.noGit = false; return { ok: true };
      case 'mergePreview': return { ok: true, clean: at.id === 'a', conflicts: at.id === 'a' ? [] : ['src/index.js'], commits: 3, target: 'main', branch: at.branch };
      case 'merge': return { ok: true, merged: at.branch, into: 'main', commits: 3 };
      case 'revoke': at.revoked = true; return { ok: true };
      case 'update': if (body.revoked === false) at.revoked = false; if (body.hours) at.expiresAt = Date.now() + body.hours * 3600000 + 60000; return { ok: true };
      case 'setLimit': inf.people.filter((x) => x.name === at.name).forEach((x) => { x.tokenLimit = body.tokenLimit; }); return { ok: true };
      case 'removeDomain': at.allowedDomains = at.allowedDomains.filter((x) => x !== body.host); return { ok: true };
      case 'remove': inf.people = inf.people.filter((x) => x !== at); return { ok: true };
      case 'sandboxSetup': inf.sandbox = { ok: true, problems: [] }; return { ok: true };
      default: return { ok: false, error: 'Unknown action' };
    }
  },
  mount: `await fetch('/api/reset'); window.SUBS = 0; window.POLLED = 0; window.SYS = ${JSON.stringify(INF_SYS)};
    window.TAB = CrundiInfo.mount(document.getElementById('host'), { apiFetch: (p, o) => fetch(p, o), toast: (t, k) => CrundiToast.show(t, { kind: k }), project: () => ({ alias: 'harbour', name: 'Harbour', path: '/srv/harbour' }), projects: () => [{ alias: 'harbour', name: 'Harbour' }, { alias: 'tide', name: 'Tide' }], counts: () => ({ chats: 2, services: 3, running: 1 }), subscribe: () => { SUBS++; }, polled: () => { POLLED++; } });
    TAB.show(); TAB.stats(SYS);
    window.pick = async (label, name) => { await idle(300); $$('[aria-label="More for ' + label + '"]')[0].click(); await idle(300); const it = $$('.ds-mi, .ds-sheet__row'); window.MENU = it.map((x) => x.textContent.trim()); if (name) { it.find((x) => x.textContent.trim().startsWith(name)).click(); await idle(300); } };
    window.dlg = () => wait(() => $('.ds-dlg.is-open')); window.okBtn = (d) => d.querySelector('[data-ds-dlg=ok]');
    window.yes = async () => { okBtn($('.ds-dlg.is-open')).click(); await wait(() => !$('.ds-dlg')); await idle(300); };
    window.last = async () => (await (await fetch('/api/posts')).json()).posts.slice(-1)[0][2];
    window.headBtn = (sec) => $('.inf-sec--' + sec + ' .ds-sect .ds-btn');`,
  ready: `$$('.inf-tile').length === 6 && $$('.inf-person').length === 2 && $$('.inf-row').length === 3 && $$('.inf-fwd').length === 2 && /line 60/.test($('.ds-pre__t').textContent)`,
  refresh: `(TAB.stats(Object.assign({}, SYS)), TAB.load(), idle(400))`,
  more: async ({ run, ok, at, w, shot }) => {
    // The page, the tiles and this server.
    let r = await run(`const x = (n) => { const b = $('.inf-sec--' + n).getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top)]; }; return { now: x('now'), log: x('log'), server: x('server'), fw: x('forwards'), up: $('.ds-bar__meta').textContent, tiles: $$('.inf-tile').map((n) => n.textContent), across: new Set($$('.inf-tile').map((n) => Math.round(n.getBoundingClientRect().left))).size, cores: $$('.inf-core').length, grey: new Set([getComputedStyle($('.inf-tile--cpu path')).stroke, getComputedStyle($('.inf-tile--mem path')).stroke, getComputedStyle($('.inf-tile--swap .ds-mline__fill')).backgroundColor, getComputedStyle($('.inf-tile--load .ds-mline__fill')).backgroundColor, ...$$('.inf-core__f').map((n) => getComputedStyle(n).backgroundColor)]).size, disk: $('.inf-tile--disk .ds-mline').className };`);
    ok(w >= 1100 ? r.server[0] > r.now[0] && r.log[0] === r.now[0] && r.server[1] === r.now[1] : r.server[0] === r.now[0] && r.log[1] > r.fw[1], at + 'two columns from 1100 with the log under Now; one under it, the log last', r);
    ok(r.up === 'Up 12 d 4 h' && r.across === 2 && r.cores === 8 && r.grey === 1 && /--bad/.test(r.disk) && r.tiles[0] === 'CPU34%of 8 cores' && r.tiles[1] === 'Memory12.4 GBof 31.2 GB' && r.tiles[4] === 'Load2.411.90 and 1.72' && r.tiles[5] === 'Traffic1.5 MB/sin, 205 KB/s out', at + 'the tiles, two across, all one grey but the disk, which is nearly full; the uptime in the bar', r);
    // The CPU tile's line follows the meters' rule (grey, --warn past 60, --bad past 85); the core bars stay grey.
    r = await run(`const at = (v) => { TAB.stats(Object.assign({}, SYS, { cpu: { overall: v, cores: SYS.cpu.cores } })); return [getComputedStyle($('.inf-tile--cpu path')).stroke, new Set($$('.inf-core__f').map((n) => getComputedStyle(n).backgroundColor)).size]; };
      const o = { low: at(34), warn: at(72), bad: at(91) }; at(SYS.cpu.overall); return o;`);
    ok(r.low && r.low[0] === 'rgb(162, 164, 172)' && same(r.warn, ['rgb(214, 162, 74)', 1]) && same(r.bad, ['rgb(208, 115, 108)', 1]) && r.low[1] === 1, at + "the CPU line is grey, --warn past 60 and --bad past 85; the core bars stay grey", r);
    r = await run(`const kv = $$('.inf-sec--server .ds-kv__r').map((n) => n.textContent), href = $('.inf-sec--server a').href; const x = await watched(async () => { TAB.stats(Object.assign({}, SYS, { at: 2000, processRssBytes: 413 * 1048576 })); }); return { kv, href, n: x.n, what: x.what };`);
    ok(same(r.kv, ['ProjectHarbour', 'Aliasharbour', 'Path/srv/harbour', 'Claude2 chats', 'Services1 of 3 running', 'TunnelConnected', 'Addresshttps://crundi.example.com', 'Cloudflare serviceHTTP → 127.0.0.1:8080', 'Network eth0203.0.113.24  2001:db8:85a3:8d3:1319:8a2e:370:7348', 'Hostharbour-1', 'SystemLinux 6.8.0 x64', 'Processor8 cores, Example 8-Core Processor', 'CrundiUp 7 h 2 min, 412 MB']) && r.href === 'https://crundi.example.com/', at + 'this server: project, status, tunnel, addresses, host, system, processor', r.kv);
    ok(r.n > 0 && r.n <= 4, at + 'a poll writes only what changed', r);

    // Reclaim space.
    r = await run(`const row = (i) => $$('.inf-sec--reclaim .ds-set')[i], o = { total: $('.inf-sec--reclaim .ds-sect__r').textContent, off: $$('.inf-sec--reclaim .ds-set').map((n) => n.querySelector('.ds-btn').disabled), t: $$('.inf-sec--reclaim .ds-set').map((n) => n.textContent) }; row(1).querySelector('.ds-btn').click(); const d = await dlg(); o.q = d.textContent; o.n = d.querySelectorAll('.ds-lose__r').length; await yes(); await wait(() => row(1).querySelector('.ds-btn').disabled); row(0).querySelector('.ds-btn').click(); await dlg(); await yes(); o.said = await wait(() => $$('.ds-toast').map((n) => n.textContent).find((x) => /Freed 1\\.2 GB/.test(x))); await wait(() => row(0).querySelector('.ds-btn').disabled); o.polled = POLLED; return o;`);
    ok(r.total === '1.2 GB can go' && same(r.off, [false, false, true, true]) && /Will remove: tide-db, old-proxy/.test(r.t[1]) && /Package archivesroot.*Needs sudo without a password/.test(r.t[2]) && /Nothing to remove/.test(r.t[3]), at + 'reclaim: what goes by name, the greyed ones with why', r);
    ok(/Remove stopped containers\?/.test(r.q || '') && r.n === 2 && r.said && r.polled === 2, at + 'it asks first with the names, says what it freed, and the figures are read again', r);

    // Collaborators.
    r = await run(`const o = { p: $$('.inf-person').map((n) => n.textContent) }; await pick('Sam in Tide', 'Restore'); await wait(() => !/Revoked/.test($('.inf-person').textContent)); o.restored = await last(); await pick('Ines in Harbour', 'Revoke'); o.menu = MENU; o.q = (await dlg()).textContent; await yes(); await wait(() => /Revoked/.test($$('.inf-person')[1].textContent)); o.revoked = await last(); return o;`);
    ok(/^Sam@sam · 1\.4M of 2M tokensHarbourcollab\/sam\/harbour3 days leftTidecollab\/sam\/tideRevokedAllowed sites/.test(r.p[0]) && /^InesPasscode only · 0 tokensHarbour.*5 hours left$/.test(r.p[1]), at + 'a person with their tokens, projects, branches, time left and allowed sites', r.p);
    ok(same(r.menu, ['Extend', 'Merge', 'Revoke', 'Remove']) && same(r.restored, { action: 'update', id: 'b', revoked: false }) && /They lose access now and their chats there close/.test(r.q || '') && r.revoked.action === 'revoke', at + 'Restore, and Revoke asks first', r);
    await shot('people');
    r = await run(`const o = {}; await pick('Sam in Harbour', 'Extend'); let d = await dlg(); put(d.querySelector('[name=amount]'), '6'); click(d.querySelector('.ds-field--select')); await idle(300); $$('.ds-menu--select .ds-mi, .ds-sheet--select .ds-sheet__row').find((n) => /Hours/.test(n.textContent)).click(); await idle(300); await yes(); o.ext = await last(); await pick('Sam in Harbour', 'Merge'); o.m = (await dlg()).textContent; await yes(); o.merged = await last(); await pick('Ines in Harbour', 'Merge'); d = await dlg(); o.c = d.textContent; o.held = okBtn(d).disabled; d.querySelector('[data-ds-dlg=cancel]').click(); await wait(() => !$('.ds-dlg')); return o;`);
    ok(same(r.ext, { action: 'update', id: 'a', hours: 6 }) && /Merge Sam into main\?3 commits/.test(r.m || '') && r.merged.action === 'merge', at + 'extend by hours, and merge after its question', r);
    ok(/src\/index\.js/.test(r.c || '') && r.held && /cannot be merged yet/.test(r.c), at + 'a merge that would conflict says where, and cannot be pressed', r);
    r = await run(`const o = {}; await pick('Sam', 'Change the limit'); let d = await dlg(); put(d.querySelector('[name=limit]'), 'lots'); await idle(); o.bad = d.textContent; put(d.querySelector('[name=limit]'), '500k'); await yes(); o.lim = await last(); $('[aria-label^="Remove registry.npmjs.org"]').click(); await wait(() => !/registry/.test($('.inf-person').textContent)); o.dom = await last(); await pick('Ines in Harbour', 'Remove'); o.rm = (await dlg()).textContent; await yes(); await wait(() => $$('.inf-person').length === 1); return o;`);
    ok(/Try something like 2M or 500k/.test(r.bad || '') && same(r.lim, { action: 'setLimit', id: 'a', tokenLimit: 500000 }) && same(r.dom, { action: 'removeDomain', id: 'a', host: 'registry.npmjs.org' }), at + 'the limit, and taking a site away', r);
    ok(/what they did not commit is lost\. Commits not merged yet stay on their branch/.test(r.rm || ''), at + 'Remove says what is lost and what stays', r);

    // An invite for a project that has no Git yet, then the passcode, once.
    r = await run(`const o = {}; headBtn('people').click(); const d = await dlg(); put(d.querySelector('[name=name]'), 'Noor'); await idle(); o.t = d.textContent; okBtn(d).click(); await idle(300); o.none = /Choose at least one project/.test(d.textContent); put(d.querySelector('[name=limit]'), '2M'); d.querySelectorAll('.inf-pick input')[1].click(); await idle(); return o;`);
    ok(/Ends \w+.*any time\./.test(r.t || '') && r.none, at + 'the invite says the day it ends, and wants a project', r);
    await shot('invite');
    r = await run(`const o = {}, on = (re) => wait(() => $$('.ds-dlg.is-open').find((n) => re.test(n.textContent))); okBtn($('.ds-dlg.is-open')).click(); let d = await on(/Set up Git in Tide/); await idle(300); o.git = d.textContent; okBtn(d).click(); d = await on(/brave-otter-41/); await idle(300); o.pass = d.textContent; o.copies = d.querySelectorAll('.ds-kv .ds-ib').length; o.made = await last(); const cp = [], keep = CrundiDS.copy; CrundiDS.copy = (t) => { cp.push(t); return Promise.resolve(true); }; [...d.querySelectorAll('button')].find((b) => /Copy everything/.test(b.textContent)).click(); CrundiDS.copy = keep; o.all = cp[0]; return o;`);
    ok(/214 files, 3\.1 MB\. These look private/.test(r.git || '') && /certs\/server\.pem/.test(r.git) && /Kept out of Git: \.env \(environment file\)\. Folders left out: node_modules/.test(r.git), at + 'a project with no Git: what its first commit would have, before it is set up', r);
    ok(/Access for Noor/.test(r.pass || '') && r.copies === 3 && /shown only now/.test(r.pass) && r.made.hours === 168 && r.made.tokenLimit === 2000000 && same(r.made.projects, ['tide']), at + 'then the passcode, once, with a Copy for each line', r);
    ok(/\nPasscode: brave-otter-41\nProjects: Tide\nAccess ends: (Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2} [A-Z][a-z]{2}, \d\d:\d\d\n/.test(r.all || ''), at + 'Copy everything has the projects and the line "Access ends", in Android\'s words', r.all);
    await shot('passcode');
    // F46: an invite for a project with Git: the form closes before the passcode shows, so one press makes one access.
    r = await run(`const creates = async () => (await (await fetch('/api/posts')).json()).posts.filter((x) => x[2] && x[2].action === 'create').length;
      $('.ds-dlg.is-open [data-ds-dlg=cancel]').click(); await wait(() => !$('.ds-dlg')); await idle(300);
      const n0 = await creates(); headBtn('people').click(); const d = await dlg(); put(d.querySelector('[name=name]'), 'Lea'); d.querySelectorAll('.inf-pick input')[0].click(); await idle(); okBtn(d).click();
      await wait(() => $$('.ds-dlg.is-open').find((n) => /brave-otter-41/.test(n.textContent))); await idle(300);
      return { open: $$('.ds-dlg.is-open').length, form: !!$('.ds-dlg.is-open [name=limit]'), made: (await creates()) - n0 };`);
    ok(r.open === 1 && !r.form && r.made === 1, at + 'F46: the invite form closes first, then the passcode shows alone; one press, one access', r);
    r = await run(`const o = {}; $('.ds-dlg.is-open [data-ds-dlg=cancel]').click(); await wait(() => !$('.ds-dlg')); await idle(300); await fetch('/api/no-sandbox'); TAB.load(); const a = await wait(() => $('.inf-sec--people .ds-alert--warn')); o.t = a.textContent; o.off = headBtn('people').disabled; a.querySelector('.ds-btn').click(); o.q = (await dlg()).textContent; await yes(); o.gone = !!(await wait(() => !$('.inf-sec--people .ds-alert--warn'))); return o;`);
    ok(/bubblewrap is not installed/.test(r.t || '') && r.off && /Set up the sandbox\?/.test(r.q || '') && r.gone, at + 'no sandbox: why, nobody can be invited, and Set up asks first', r);

    // Forwards.
    await run(`$('.inf-sec--forwards').scrollIntoView({ block: 'start' }); await idle(200); return 1;`);
    await shot('forwards');
    await run(`headBtn('forwards').click(); await dlg(); await idle(300); return 1;`);
    await shot('fwdform');
    await run(`$$('.ds-dlg.is-open [data-ds-dlg=cancel]').pop().click(); await wait(() => !$('.ds-dlg.is-open')); await idle(300); return 1;`);
    r = await run(`const rows = () => $$('.inf-sec--forwards .inf-fwd'), o = { t: rows().map((n) => n.textContent), heads: $$('.inf-sec--forwards .inf-fgroup .ds-sect__t').map((n) => n.textContent), help: $$('.inf-sec--forwards .inf-fhelp').map((n) => n.textContent), tags: $$('.inf-sec--forwards .inf-ftag').map((n) => n.textContent), dots: $$('.inf-sec--forwards .inf-fwd .ds-dot').map((n) => n.className.replace('ds-dot ds-dot--', '')) }; headBtn('forwards').click(); const d = await dlg(); o.form = [...d.querySelectorAll('.ds-label, .ds-check__t')].map((n) => n.firstChild.textContent); o.opts = [...d.querySelectorAll('.ds-opt__t')].map((n) => n.textContent); put(d.querySelector('[name=port]'), '4600'); put(d.querySelector('[name=name]'), 'hook'); await idle(); okBtn(d).click(); o.bad = !!(await wait(() => /already in use/.test(d.textContent))); put(d.querySelector('[name=name]'), 'next'); await yes(); o.add = await last(); o.n = rows().length; await pick('next', 'Remove'); o.q = (await dlg()).textContent; await yes(); await wait(() => rows().length === 2); return o;`);
    ok(same(r.heads, ['Nothing behind it', 'Running container']) && /^No container publishes this port/.test(r.help[0]) && r.help.length === 1 && same(r.dots, ['warn', 'ok']) && same(r.tags, ['crundi.example.com/tunnel/hook/', 'harbour.crundi.example.com', 'harbour-web']), at + 'forwards are grouped by what is behind them, each group with its line of help, the address and the container as tags (as Android)', r);
    ok(same(r.form, ['Port on this machine', 'Name (optional)', 'Address', 'Project', 'Public', 'Warn me if it goes down']) && same(r.opts, ['A name of its own', 'A path here']), at + 'Add is the shared add-forward form: port, name, address, project, Public and Warn me', r);
    ok(/^harbourpublicport 4310 · subdomain · Harbour/.test(r.t[1]) && r.bad && same(r.add, { name: 'next', port: 4600, mode: 'subdomain', public: false, project: 'harbour' }) && r.n === 3 && /Remove next\?/.test(r.q || ''), at + 'forwards: a row each, Add says what is wrong, Remove asks', r);

    // The log.
    r = await run(`const t = $('.ds-pre__t'), o = { e: $$('.ds-pre__e').length, w: $$('.ds-pre__w').length, subs: SUBS > 0 }; TAB.log({ time: Date.now(), level: 'info', text: 'a new line' }); o.more = /a new line/.test(t.textContent); headBtn('log').click(); await idle(); const b = $('.ds-pre').getBoundingClientRect(); o.full = [Math.round(b.width), Math.round(b.height)]; o.end = Math.round(t.scrollHeight - t.scrollTop - t.clientHeight); o.main = !!$('.inf-main'); return o;`);
    ok(r.e === 1 && r.w === 1 && r.subs && r.more && r.full[0] === w - 24 && r.full[1] > 600 && r.end <= 1 && !r.main, at + 'the log is live, with its errors and warnings, and Open gives it the whole page', r);
    await shot('log');
    r = await run(`$('.ds-bar__back').click(); await idle(); return { main: !!$('.inf-main'), pre: !!$('.inf-sec--log .ds-pre') };`);
    ok(r.main && r.pre, at + 'Back puts it in its place', r);
  },
});

// ─── PC builder 1: Workers, Services, Docker, Homepool ───

// ─── PC builder 2: Notes, Mindmap, Media, Schedule, the Widgets tab's Checks ───

// A function of the web app (src/webapp-html.js), as it is there: the Mindmap's drag is the app's makeDraggable,
// and a drop on a chat is its wbDropTargetAt, so the test drives the real ones, not a copy that could drift.
const appFn = (name) => {
  const src = read('src', 'webapp-html.js'), at = src.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('webapp-html.js has no function ' + name);
  let i = src.indexOf('{', at), depth = 0;
  for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) break; }
  const body = src.slice(at, i + 1);
  if (/\\|\$\{|`/.test(body)) throw new Error(name + ' has escapes or a template part: read it from the served page instead');
  return body;
};
// Notes (3.1): app/vendor/crundi-notes.js's tab on the fixture pages; the editor without CodeMirror (its plain code box).
const NT_AT = Date.UTC(2026, 11, 22, 9, 30);
const NT = { sent: [], pages: null, save: null, wait: 0, down: false, list: null };   // save: what the next saves answer (a list, used up); wait: ms before a save's answer
const ntPages = () => [
  { id: 'pg1', title: 'Release plan', preview: 'What ships in 1.23, and in which order.', updatedAt: new Date(NT_AT).toISOString(), version: 3 },
  { id: 'pg2', title: 'Ideas', preview: 'Collected as they came.', updatedAt: new Date(NT_AT - 86400000).toISOString(), version: 1 },
  { id: 'pg3', title: 'A very long page title that has to give way before the time does on a phone', preview: 'Long.', updatedAt: new Date(NT_AT - 5 * 86400000).toISOString(), version: 1 },
  { id: 'pg4', title: 'Old draft', preview: 'Gone.', updatedAt: new Date(NT_AT - 9 * 86400000).toISOString(), version: 2, deleted: true, deletedAt: new Date(NT_AT - 2 * 86400000).toISOString() },
];
const NT_PAGE = { id: 'pg1', title: 'Release plan', version: 3, updatedAt: new Date(NT_AT).toISOString(), blocks: [
  { id: 'b1', type: 'h1', text: 'Plan' },
  { id: 'b2', type: 'bullet', text: 'Web' }, { id: 'b3', type: 'bullet', text: 'Notes tab', level: 1, folded: true }, { id: 'b4', type: 'bullet', text: 'Its trash', level: 2 },
  { id: 'b5', type: 'todo', text: 'Write the <strong>notes</strong>', checked: true }, { id: 'b6', type: 'quote', text: 'Grey unless something is wrong.' },
  { id: 'b7', type: 'code', lang: 'js', text: 'const a = 1;\nconsole.log(a);' },
  { id: 'b8', type: 'table', header: true, rows: [['Client', 'State'], ['Web', 'done'], ['Android', 'next']] }, { id: 'b9', type: 'divider' }, { id: 'b10', type: 'p', text: 'The end.' }] };
TABS.push({
  name: 'Notes', css: ['notes.css'], scripts: ['crundi-notes.js'],
  api: (m, p, body, qs) => {
    if (!NT.pages) NT.pages = ntPages();
    if (NT.list && p === '/api/notes' && m === 'GET') return NT.list;
    if (p === '/api/notes' && m === 'GET') return { ok: true, pages: NT.pages.filter((x) => qs.get('includeDeleted') || !x.deleted) };
    if (p === '/api/notes/page') return NT_PAGE.id === qs.get('id') ? { ok: true, page: NT_PAGE } : { ok: true, page: { ...NT.pages.find((x) => x.id === qs.get('id')), blocks: [{ id: 'q1', type: 'p', text: 'Some words.' }] } };
    if (p === '/api/notes' && m === 'POST') {
      NT.sent.push(body);
      if (body.action === 'save' || (body.action === 'create' && body.blocks)) {
        const own = NT.save && NT.save.length ? NT.save.shift() : null;
        const a = own || (body.action === 'save' ? { ok: true, version: (Number(body.baseVersion) || 0) + 1 } : { ok: true, page: { id: 'cp1', title: body.title, version: 1 } });
        return NT.wait ? new Promise((go) => setTimeout(() => go(a), NT.wait)) : a;
      }
      if (body.action === 'delete') NT.pages.find((x) => x.id === body.id).deleted = true;
      if (body.action === 'create') return { ok: true, page: { id: 'pg9', title: '', updatedAt: new Date(NT_AT).toISOString(), version: 1 } };
      return { ok: true };
    }
    return undefined;
  },
  // Send to a chat is the web app's own (notesSendBlock), on two chats, one parked, and a terminal.
  mount: `window.CHATS = [{ id: 'c1', kind: 'ui', title: 'Release notes' }, { id: 't1', kind: 'pty', title: 'A shell' }, { id: 'c2', kind: 'parked', paneKind: 'ui', title: 'Put away' }]; window.GOT = []; window.SAID = [];
    window.liveTermsForProject = () => CHATS; window.toast = (m) => SAID.push(m); window.chatViews = new Map([['c1', {}]]); window.goToChat = (id) => { GOT.push(id); return true; }; window.insertRefToTarget = (t, md) => GOT.push([t.kind, t.id, md]);
    (0, eval)(${JSON.stringify(['notesChats', 'notesSendWhy', 'notesSendBlock'].map(appFn).join('\n'))});
    window.NTF = []; window.TAB = CrundiNotes.mountManager(document.getElementById('host'), { project: 'harbour', apiFetch: (u, i) => fetch(u, i), toast() {}, clientId: 'me', sendBlock: notesSendBlock, sendWhy: notesSendWhy, onFont: (d) => NTF.push(d), initialPageId: innerWidth >= 760 ? 'pg1' : null });`,
  ready: `$('.nt-pages .ds-lrow') && (innerWidth < 760 || $('.nt-title'))`,
  refresh: `TAB.remoteChange({ action: 'save', id: 'pg2', by: 'someone', version: 9 })`,
  open: `click($$('.nt-pages .ds-lrow').find((n) => /Release plan/.test(n.textContent)))`, opened: `$('.ds-cols.is-open .nt-title') && $('.nt-block')`,
  back: `TAB.back()`, closed: `innerWidth >= 760 ? !!$('.nt-title') : !$('.ds-cols.is-open') && !!$('.nt-pages .ds-lrow')`,
  more: async ({ run, ok, at, w, shot }) => {
    NT.sent.length = 0;
    const side = w >= 760;
    let r = await run(`if (!$('.nt-title')) { click($$('.nt-pages .ds-lrow').find((n) => /Release plan/.test(n.textContent))); await wait(() => $('.nt-title')); }
      await idle(200);
      const box = (n) => n ? Math.round(n.getBoundingClientRect().width) : 0;
      return { list: innerWidth >= 760 ? box($('.nt-side')) : 0, col: box($('.nt-page')), crumb: ($('.nt-main .ds-crumbs__cur') || {}).textContent, state: ($('.nt-state') || {}).textContent,
        glyphs: $$('.nt-gutter, .nt-fold, .nt-code-head, .nt-tbar').map((n) => n.textContent.trim()).filter((t) => /[\\u2190-\\u2bff]/.test(t)).length,
        hidden: [...document.querySelectorAll('.nt-block')].filter((n) => n.classList.contains('nt-hid')).map((n) => n.dataset.id), check: !!$('.nt-block.t-todo .ds-check'), back: !!$('.nt-main .ds-bar__back') };`);
    const side_ = side;
    ok((!side_ || r.list === 300) && r.col <= 800 && r.crumb === 'Release plan' && r.state === 'Saved' && r.glyphs === 0 && same(r.hidden, ['b4']) && r.check && r.back === !side_, at + 'the page: ' + (side_ ? '300 of pages beside it, ' : 'Back over it, ') + 'its title as the crumb, "Saved", icons not glyphs, folds kept, the design system\'s check', r);
    await shot('page');
    r = await run(`const t = $('.nt-title'); t.focus(); const g = getSelection(), rg = document.createRange(); rg.selectNodeContents(t); rg.collapse(false); g.removeAllRanges(); g.addRange(rg); document.execCommand('insertText', false, ' v2'); await idle(50); const mid = $('.nt-state').textContent; await wait(() => $('.nt-state').textContent === 'Saved', 3000); return { mid, end: $('.nt-state').textContent, crumb: $('.nt-main .ds-crumbs__cur').textContent };`);
    const save = NT.sent.find((b) => b.action === 'save');
    ok(r.mid === 'Saving…' && r.end === 'Saved' && r.crumb === 'Release plan v2' && save && save.title === 'Release plan v2', at + 'typing says Saving… then Saved, and the crumb follows the title', r);
    ok(save && same(save.blocks.filter((b) => b.level || b.folded).map((b) => [b.id, b.level || 0, !!b.folded]), [['b3', 1, true], ['b4', 2, false]]), at + 'a save keeps the nesting and the folds', save && save.blocks);
    r = await run(`click($('.nt-main [aria-label="More for this page"]')); await wait(() => $('.ds-menu, .ds-sheet')); await idle(250); const o = { items: $$('.ds-mi, .ds-sheet__row').map((n) => n.textContent.trim()) }; key('Escape'); await idle(300); return o;`);
    ok(r.items && r.items[0] === 'Copy as Markdown' && /Move to trash/.test(r.items[r.items.length - 1]) && r.items.some((t) => /Reset text size/.test(t)), at + 'the page\'s "…": Copy as Markdown, the text size, Move to trash last', r);
    r = await run(`const b = $$('.nt-main .nt-size button'); if (b.length) { click(b[1]); click(b[0]); } return { n: b.length, f: NTF.slice() };`);
    ok(side_ ? r.n === 2 && same(r.f, [1, -1]) : true, at + 'the text size is in the bar', r);
    // Send to a chat: from a block's menu and the selection's bar, the project's chats; the Markdown goes into the chosen one's box and it opens.
    const SEND = `const menu = async () => { await wait(() => $('.ds-menu, .ds-sheet')); await idle(300); return $$('.ds-mi, .ds-sheet__row'); }; const named = (l, re) => l.find((n) => re.test(n.textContent.trim())); const gone = () => wait(() => !$('.ds-menu, .ds-sheet'));
      const grip = (id) => document.querySelector('.nt-block[data-id="' + id + '"] .nt-gutter [aria-label="Block menu"]'); const head = () => { const m = $('.ds-menu, .ds-sheet'); return [m.querySelector('.ds-menu__title, .ds-sheet__title').textContent, m.querySelector('.ds-menu__desc, .ds-sheet__info').textContent]; };`;
    r = await run(SEND + `const o = {}; click(grip('b2')); let l = await menu(); click(named(l, /^Send to a chat/)); await wait(() => named($$('.ds-mi, .ds-sheet__row'), /^Release notes/)); l = await menu();
      o.head = head(); o.rows = l.map((n) => [n.textContent.trim(), n.getAttribute('aria-disabled') === 'true']); click(named(l, /^Put away/)); o.off = GOT.length; click(named(l, /^Release notes/)); await gone(); o.got = GOT.splice(0); return o;`);
    ok(r.head && same(r.head, ['Send to a chat', "It goes into the chat's message box, to send from there."]) && same(r.rows, [['Release notes', false], ['Put awayResume this pane first', true]]) && r.off === 0 && r.got[0] === 'c1' && r.got[1][1] === 'c1' && /^- Web\n {2,4}- Notes tab\n {4,8}- Its trash$/.test(r.got[1][2]), at + 'a block\'s Send to a chat: the project\'s chats, a parked one greyed with why; its Markdown, what is under it too, goes into the chosen one, which opens', r);
    r = await run(SEND + `const o = {}; $('.nt-root').dispatchEvent(new KeyboardEvent('keydown', { key: 'A', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })); await wait(() => $('.nt-selbar.on')); const bar = $('.nt-selbar'); o.bar = [...bar.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') || b.textContent.trim());
      const br = bar.getBoundingClientRect(); o.fits = bar.scrollWidth <= bar.clientWidth && [...bar.children].every((n) => n.getBoundingClientRect().right <= br.right + 0.5); click(bar.querySelector('[aria-label="Send to a chat"]')); const l = await menu(); o.head = head(); await new Promise((d) => setTimeout(d, 0)); return o;`);
    await shot('send');
    r.got = await run(SEND + `click(named($$('.ds-mi, .ds-sheet__row'), /^Release notes/)); await gone(); return GOT.splice(0);`);
    ok(same(r.bar, ['Copy as Markdown', 'Send to a chat', 'Select all', 'Delete the selected blocks', 'Clear the selection (Esc)']) && r.fits && r.head[0] === 'Send to a chat' && r.got[0] === 'c1' && /^# Plan/.test(r.got[1][2]) && /The end\.$/.test(r.got[1][2].trim()), at + 'the selection\'s bar has Send to a chat after Copy, fits, and sends all that is selected', r);
    r = await run(SEND + `const o = {}, was = CHATS; CHATS = [was[1]]; click($('.nt-selbar [aria-label="Send to a chat"]')); await idle(200); o.menu = !!$('.ds-menu, .ds-sheet'); o.said = SAID.splice(0); click($('.nt-selbar [aria-label^="Clear"]')); click(grip('b10')); const it = named(await menu(), /^Send to a chat/); o.t = it.textContent.trim(); o.off = it.getAttribute('aria-disabled'); key('Escape'); await gone(); CHATS = was; o.got = GOT.length; return o;`);
    ok(!r.menu && same(r.said, ['This project has no chat open']) && r.t === 'Send to a chatThis project has no chat open' && r.off === 'true' && r.got === 0, at + 'with no chat open it says so, in the menu and from the bar', r);
    // Trash: Restore, and Delete for good asks first.
    r = await run(`if (innerWidth < 760) TAB.back(); await idle(100); click($('.nt-foot .ds-lrow')); await wait(() => $('.nt-trow')); await idle(200); const o = { rows: $$('.nt-trow').length, title: $('.nt-side__t').textContent, words: $('.nt-trow').textContent, at: ($('.nt-trow__at') || {}).textContent, atRight: $('.nt-trow__at') ? Math.round($('.nt-trow__at').getBoundingClientRect().right - $('.nt-trow').getBoundingClientRect().right) : null }; return o;`);
    await shot('trash');
    r = await run(`const o = ${JSON.stringify(r)};
      click($$('.nt-trow button').find((n) => /Delete for good/.test(n.textContent))); const d = await wait(() => $('.ds-dlg.is-open')); o.asked = d && d.textContent; o.first = document.activeElement && document.activeElement.textContent; await idle(250); click([...d.querySelectorAll('button')].find((n) => /Delete for good/.test(n.textContent))); await wait(() => !$('.ds-dlg.is-open')); await idle(300);
      TAB.back(); await idle(150); o.again = !!$('.nt-foot .ds-lrow') && !$('.nt-trow'); return o;`);
    ok(r.rows === 1 && r.title === 'Trash' && /Old draft/.test(r.words) && /Restore/.test(r.words) && !!r.at && !/^\d\d:\d\d$/.test(r.at) && r.atRight > -40 && /for good/.test(r.asked || '') && r.first === 'Cancel' && r.again, at + 'the trash: its pages with when each was trashed at the right, Restore and Delete for good, which asks first; Back leaves it', r);
    ok(NT.sent.some((b) => b.action === 'purge' && b.id === 'pg4'), at + 'Delete for good purges the page', NT.sent.map((b) => b.action));
    r = await run(`const s = $('.nt-side .ds-search'); if (s.querySelector('.ds-search__open').getClientRects().length) click(s.querySelector('.ds-search__open')); const i = s.querySelector('input'); put(i, 'zebra'); await idle(100); const o = { none: ($('.nt-pages .ds-empty') || {}).textContent }; await TAB.remoteChange({ action: 'save', id: 'pg2', by: 'x' }); await idle(300); o.kept = i.value; put(i, ''); await idle(100); o.rows = $$('.nt-pages .ds-lrow').length; return o;`);
    ok(/Nothing matches “zebra”/.test(r.none || '') && r.kept === 'zebra' && r.rows === 3, at + 'search filters the pages, says when nothing matches, and keeps its words through a refresh', r);
    // ── The save path (UAT 7c: F5, F6, F7, F45): one save at a time, nothing typed is lost ──
    const T = `const tt = async (w) => { const t = $('.nt-title'); t.focus(); const g = getSelection(), rg = document.createRange(); rg.selectNodeContents(t); rg.collapse(false); g.removeAllRanges(); g.addRange(rg); document.execCommand('insertText', false, w); }; const pick = async (re) => { if (innerWidth < 760) TAB.back(); await idle(60); click($$('.nt-pages .ds-lrow').find((n) => re.test(n.textContent))); await wait(() => $('.nt-title') && $('.nt-block'), 3000); await idle(150); }; const st = () => $('.nt-state').textContent;`;
    const saves = () => NT.sent.filter((b) => b.action === 'save' && b.id === 'pg1');
    // Typed while a save is on its way, then another page: the save ends first, then the rest is sent, on its version.
    await run(T + `await pick(/Release plan/); return 1;`);
    NT.sent.length = 0; NT.wait = 500;
    r = await run(T + `await tt(' one'); await wait(() => st() === 'Saving…'); await idle(800); await tt(' two'); await pick(/Ideas/); const o = { title: $('.nt-title').textContent, state: st() }; await idle(1500); o.after = st(); o.crumb = $('.nt-main .ds-crumbs__cur').textContent; return o;`);
    ok(saves().length === 2 && / one$/.test(saves()[0].title) && / one two$/.test(saves()[1].title) && saves()[1].baseVersion === saves()[0].baseVersion + 1 && r.title === 'Ideas' && r.crumb === 'Ideas' && r.after === 'Saved', at + 'typed during a save, then another page: the rest is saved after it, on its version, and says nothing on the page opened next', { r, s: saves().map((b) => [b.title, b.baseVersion]) });
    // Refused: the words stay, why, Retry; another page and back: they are still there, and Retry saves them.
    NT.wait = 0;
    await run(T + `await pick(/Release plan/); return 1;`);
    NT.save = [{ ok: false, error: 'The disk is full' }, { ok: false, error: 'The disk is full' }, { ok: false, error: 'The disk is full' }];
    r = await run(T + `await tt(' kept'); const w = await wait(() => $('.nt-warn'), 3000); const o = { said: w && w.textContent, retry: !!(w && w.querySelector('.ds-alert__act')), state: st(), title: $('.nt-title').textContent }; await pick(/Ideas/); o.other = !$('.nt-warn') && $('.nt-title').textContent; await pick(/Release plan/); await wait(() => $('.nt-warn')); o.again = $('.nt-title').textContent; return o;`);
    await shot('refused');
    NT.save = null;
    const r2 = await run(T + `click($('.nt-warn .ds-alert__act')); await wait(() => st() === 'Saved', 2000); return { state: st(), warn: !!$('.nt-warn'), title: $('.nt-title').textContent };`);
    ok(/The disk is full/.test(r.said || '') && r.retry && r.state === 'Not saved' && / kept$/.test(r.title) && r.other === 'Ideas' && / kept$/.test(r.again) && r2.state === 'Saved' && !r2.warn && / kept$/.test(saves().pop().title), at + 'a refused save: why, with Retry; another page and back keeps the words, and Retry saves them', { r, r2 });
    // The refusal comes once another page is open: that page says Saved, and what was typed is still kept (F7).
    NT.wait = 900; NT.save = [{ ok: false, error: 'The disk is full' }]; NT.sent.length = 0;
    r = await run(T + `await tt(' late'); await wait(() => st() === 'Saving…'); await idle(850); await pick(/Ideas/); const seen = [], o = { title: $('.nt-title').textContent, was: st() }; const mo = new MutationObserver(() => seen.push(st())); mo.observe($('.nt-state'), { childList: true, characterData: true, subtree: true }); await idle(1300); mo.disconnect(); o.seen = seen; o.state = st(); o.warn = !!$('.nt-warn'); return o;`);
    ok(saves().length === 1 && !NT.save.length && r.title === 'Ideas' && r.was === 'Saved' && r.state === 'Saved' && !r.warn && r.seen.every((x) => x === 'Saved'), at + 'a save refused after its page was left changes nothing on the page shown', { r, sent: saves().length });
    NT.wait = 0; NT.save = null;
    r = await run(T + `await pick(/Release plan/); await wait(() => st() === 'Saved', 3000); return { title: $('.nt-title').textContent, state: st() };`);
    ok(r.state === 'Saved' && / late$/.test((saves().pop() || {}).title || ''), at + 'and it is saved when that page is opened again', { r, sent: saves().map((b) => b.title) });
    // To the trash after a refused save: not sent once more; back from the trash and opened, it is saved (F73).
    NT.save = [{ ok: false, error: 'The disk is full' }, { ok: false, error: 'The disk is full' }]; NT.sent.length = 0;
    r = await run(T + `await tt(' trashed'); await wait(() => $('.nt-warn'), 3000); click($('.nt-main [aria-label="More for this page"]')); await wait(() => $('.ds-menu, .ds-sheet')); await idle(250); click($$('.ds-mi, .ds-sheet__row').find((n) => /Move to trash/.test(n.textContent))); await idle(700); return { open: !!$('.nt-title') };`);
    const order = NT.sent.map((b) => b.action);
    NT.save = null; delete NT.pages[0].deleted;
    r.after = await run(T + `await TAB.remoteChange({ action: 'restore', id: 'pg1', by: 'x' }); await idle(300); await pick(/Release plan/); await wait(() => st() === 'Saved', 3000); return $('.nt-title').textContent;`);
    ok(same(order, ['save', 'save', 'delete']) && r.after === 'Release plan' && / trashed$/.test((saves().pop() || {}).title || ''), at + 'moved to the trash after a refused save: nothing is sent after the delete, and the words are saved once the page is opened again', { r, order });
    // Changed elsewhere and the copy cannot be made: nothing of theirs is shown, the words stay; Retry makes it.
    const theirs = { id: 'pg1', title: 'Theirs', version: 90, blocks: [{ id: 'z1', type: 'p', text: 'Their words.' }] };
    NT.save = [{ ok: false, conflict: true, page: theirs }, { ok: false, error: 'No room for a copy' }];
    r = await run(T + `await tt(' mine'); await wait(() => $('.nt-warn'), 3000); return { said: ($('.nt-warn') || {}).textContent, title: $('.nt-title').textContent };`);
    NT.save = [{ ok: false, conflict: true, page: theirs }]; NT.sent.length = 0;
    const r3 = await run(T + `click($('.nt-warn .ds-alert__act')); await wait(() => $('.nt-title').textContent === 'Theirs', 3000); return { title: $('.nt-title').textContent, state: st() };`);
    const copy = NT.sent.find((b) => b.action === 'create');
    ok(/a copy of yours could not be saved: No room/.test(r.said || '') && / mine$/.test(r.title) && r3.title === 'Theirs' && r3.state === 'Saved' && copy && / mine \(your copy\)$/.test(copy.title), at + 'changed elsewhere: theirs is shown only once yours is a page of its own', { r, r3, sent: NT.sent.map((b) => [b.action, b.title]) });
    // Deleted for good elsewhere with words not saved: they are a page of their own, on the page open and for one left before.
    const bye = { ok: false, error: 'Page not found' };
    NT.save = [1, 2].map(() => ({ ok: false, error: 'The disk is full' })); NT.sent.length = 0;
    r = await run(T + `await tt(' unsaved'); await wait(() => $('.nt-warn'), 3000); const red = getComputedStyle($('.nt-state')).color; await pick(/Ideas/); return { red, title: $('.nt-title').textContent };`);
    NT.save = [bye]; const back1 = NT.pages; NT.pages = NT.pages.filter((x) => x.id !== 'pg1');
    r.after = await run(T + `await TAB.remoteChange({ action: 'purge', id: 'pg1', by: 'x' }); await idle(500); return $('.nt-title').textContent;`);
    const mine = NT.sent.find((b) => b.action === 'create');
    ok(mine && / unsaved$/.test(mine.title) && mine.blocks && mine.blocks.length && r.after === 'Ideas', at + 'words not saved of a page deleted for good elsewhere are a page of their own', { r, sent: NT.sent.map((b) => [b.action, b.title]) });
    NT.pages = back1.concat([{ id: 'cp1', title: 'Mine again', preview: '', updatedAt: new Date(NT_AT).toISOString() }]); NT.sent.length = 0;
    await run(T + `await TAB.remoteChange({ action: 'restore', id: 'pg1', by: 'x' }); await idle(300); await pick(/Release plan/); return 1;`);
    NT.save = [bye];
    r = await run(T + `await tt(' open'); await wait(() => $('.nt-title') && $('.nt-title').textContent === 'Mine again', 4000); return { title: $('.nt-title') && $('.nt-title').textContent, state: st() };`);
    ok(r.title === 'Mine again' && / open$/.test((NT.sent.find((b) => b.action === 'create') || {}).title || ''), at + 'and the page open on the screen becomes that page', { r, sent: NT.sent.map((b) => [b.action, b.title]) });
    NT.save = null; NT.pages = back1;
    await run(T + `await TAB.remoteChange({ action: 'save', id: 'pg2', by: 'x' }); await idle(300); await pick(/Release plan/); return 1;`);
    // Out of reach: --bad here as in a pane.
    r = await run(T + `const f = window.fetch; window.fetch = (u, i) => (i && i.method === 'POST' ? Promise.reject(new Error('away')) : f(u, i)); await tt(' off'); await wait(() => /Offline/.test(st()), 3000); const p = document.createElement('i'); p.style.color = 'var(--bad)'; $('.nt-state').appendChild(p); const o = { said: st(), same: getComputedStyle(p).color === getComputedStyle($('.nt-state')).color }; p.remove(); window.fetch = f; await wait(() => st() === 'Saved', 6000); return o;`);
    ok(r.said === 'Offline, kept here' && r.same, at + '"Offline, kept here" is --bad in the tab too', r);
    // No pages: said once, in the page's place where there is one beside the list.
    NT.list = { ok: true, pages: [] };
    r = await run(`const h = document.createElement('div'); h.style.cssText = 'position:fixed;inset:0;z-index:5'; document.body.appendChild(h); const v = CrundiNotes.mountManager(h, { project: 'empty', apiFetch: (u, i) => fetch(u, i), toast() {} }); await wait(() => /No pages yet/.test(h.textContent)); await idle(200); const seen = [...h.querySelectorAll('.ds-empty')].filter((n) => n.getClientRects().length); const o = { n: seen.length, t: seen[0] && seen[0].textContent }; if (v && v.unmount) v.unmount(); h.remove(); return o;`);
    ok(r.n === 1 && /^No pages yet.*New page$/.test(r.t), at + 'with no pages it says so once, with New page once', r);
    // The list does not load: the one form, and a server without the route.
    NT.list = { status: 500, ok: false, error: 'The disk is gone' };
    r = await run(`await TAB.remoteChange({ action: 'save', id: 'pg2', by: 'x' }); await idle(300); if (innerWidth < 760) TAB.back(); return { said: ($('.nt-pages .ds-alert') || {}).textContent, rows: $$('.nt-pages .ds-lrow').length };`);
    ok(/Could not refresh the notes: The disk is gone/.test(r.said || '') && r.rows === 3, at + 'a list that does not load again says so and keeps what is there', r);
    NT.list = { status: 404, ok: false, error: 'Not found' };
    r = await run(`const h = document.createElement('div'); h.style.cssText = 'position:fixed;inset:0;z-index:5'; document.body.appendChild(h); const v = CrundiNotes.mountManager(h, { project: 'other', apiFetch: (u, i) => fetch(u, i), toast() {} }); await idle(400); const o = { words: h.querySelector('.nt-pages').textContent, retry: !!h.querySelector('.ds-alert') }; v.destroy(); h.remove(); return o;`);
    ok(/^This server does not support notesUpdate the server to use it\.$/.test(r.words || '') && !r.retry, at + 'a server without notes says so', r);
    NT.list = null; NT.save = null;
    NT.pages = null;
  },
});

// Mindmap (3.2): app/vendor/crundi-mindmap.js on 300 ideas over four levels: links (a card in Done, a subtask, one gone),
// a scoped theme, notes, a long idea; the details, Move, Link, Delete, the keys, the help, the touch bar.
const MM = { sent: [], list: null, seq: 0, no: null, read: null, wait: 0 };   // no: what a POST answers instead; read: a GET
const MM_AT = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
const mmList = () => {
  const out = [], add = (id, text, parentId, x = {}) => out.push({ id, text, parentId, notes: [], project: null, linkedTask: null, createdAt: MM_AT, updatedAt: MM_AT, ...x });
  for (let i = 1; i <= 10; i++) {
    add('r' + i, 'Theme ' + i, null, i === 1 ? { project: 'harbour' } : i === 2 ? { linkedTask: { project: 'atlas', taskId: 't1' } } : i === 3 ? { notes: ['First note', 'Second note'] } : {});
    for (let j = 1; j <= 4; j++) {
      add('r' + i + 'c' + j, 'Theme ' + i + ' · part ' + j, 'r' + i);
      for (let k = 1; k <= 6; k++) add('r' + i + 'c' + j + 'l' + k, 'Idea ' + i + '.' + j + '.' + k, 'r' + i + 'c' + j);
    }
  }
  for (let x = 1; x <= 10; x++) add('x' + x, 'Deeper ' + x, 'r1c1l1');
  const f = (id) => out.find((n) => n.id === id);
  f('r4c1l1').text = 'Near the beach'; f('r4c1l2').text = 'A beach hut'; f('r5c2l3').text = 'Beach towels';
  f('r6c1l1').text = 'A long idea that goes on and on, about the way the harbour lights come on one by one when the evening comes in off the sea, and the boats';
  f('r7c1l1').linkedTask = { project: 'harbour', taskId: 't2', todoId: 'd1' };
  f('r8c1l1').linkedTask = { project: 'harbour', taskId: 'gone' };
  return out;
};
const mmInfo = (n) => {
  const l = n.linkedTask;
  if (!l) return null;
  if (l.taskId === 't1') return { kind: 'task', project: 'atlas', taskId: 't1', title: 'Ship the atlas', status: 'done', todosDone: 0, todosTotal: 0 };
  if (l.taskId === 't2' && l.todoId) return { kind: 'todo', taskTitle: 'Harbour lights', text: 'Order the bulbs', done: false };
  if (l.taskId === 'bin') return { kind: 'task', project: 'atlas', taskId: 'bin', title: 'A sign nobody wants', status: 'todo', deleted: true, todosDone: 0, todosTotal: 0 };
  if (l.taskId === 't2') return { kind: 'task', project: 'harbour', taskId: 't2', title: 'Harbour lights', status: 'todo', todosDone: 0, todosTotal: 1 };
  return { missing: true };
};
const mmOut = () => MM.list.map((n) => {
  let e = null;
  for (let p = n, g = 0; p && g < 32; p = MM.list.find((y) => y.id === p.parentId), g++) { e = (p.linkedTask && p.linkedTask.project) || p.project; if (e) break; }
  return { ...n, notes: [...n.notes], effectiveProject: e || null, linkedTaskInfo: mmInfo(n) };
});
const mmUnder = (id) => { const s = new Set([id]); let grew = true; while (grew) { grew = false; for (const n of MM.list) if (n.parentId && s.has(n.parentId) && !s.has(n.id)) { s.add(n.id); grew = true; } } return s; };
TABS.push({
  name: 'Mindmap', css: ['mindmap.css'], scripts: ['crundi-mindmap.js'],
  wide: '.mm-canvas',                        // the map pans both ways: its canvas is the one scroller meant to
  api: (m, p, body) => {
    if (!MM.list) MM.list = mmList();
    if (p === '/api/mindmap' && m === 'GET') return MM.read || { ok: true, mindmap: { nodes: mmOut() } };
    if (p === '/api/kanban') return { ok: true, board: { tasks: [{ id: 't2', title: 'Harbour lights', status: 'todo', todos: [{ id: 'd1', text: 'Order the bulbs', done: false }] }, { id: 't3', title: 'Paint the pier', status: 'in_progress', todos: [] }] } };
    if (p === '/api/mindmap' && m === 'POST') {
      MM.sent.push(body);
      if (MM.no) return MM.no;
      if (MM.slow && body.action === 'updateNode' && body.text === MM.slow) { return new Promise((go) => setTimeout(() => { const x = MM.list.find((n) => n.id === body.id); x.text = body.text; go({ ok: true, node: x }); }, 500)); }
      if (MM.wait && body.action === 'updateNode') { const x = MM.list.find((n) => n.id === body.id); x.text = body.text; return new Promise((go) => setTimeout(() => go({ ok: true, node: x }), MM.wait)); }
      const n = MM.list.find((x) => x.id === body.id);
      if (body.action === 'addNode') { const x = { id: 'new' + (++MM.seq), text: body.text, parentId: body.parentId || null, notes: [], project: null, linkedTask: null, createdAt: MM_AT, updatedAt: MM_AT }; MM.list.push(x); return { ok: true, node: x }; }
      if (body.action === 'updateNode' && n) { n.text = body.text; if (body.notes) n.notes = body.notes; return { ok: true, node: n }; }
      if (body.action === 'deleteNode') { const s = mmUnder(body.id); MM.list = MM.list.filter((x) => !s.has(x.id)); return { ok: true }; }
      if (body.action === 'moveNode' && n) { MM.list = MM.list.filter((x) => x !== n); n.parentId = body.parentId || null; const sib = MM.list.filter((x) => (x.parentId || null) === n.parentId); const ref = body.index !== undefined ? sib[body.index] : null; MM.list.splice(ref ? MM.list.indexOf(ref) : MM.list.length, 0, n); return { ok: true }; }
      if (body.action === 'linkNode' && n) { n.linkedTask = { project: body.project, taskId: body.taskId, todoId: body.todoId }; return { ok: true }; }
      if (body.action === 'unlinkNode' && n) { n.linkedTask = null; n.project = null; return { ok: true }; }
      if (body.action === 'scopeProject' && n) { n.project = body.project; return { ok: true }; }
      return { ok: false, error: 'No such idea' };
    }
    return undefined;
  },
  mount: `window.TAB = CrundiMindmap.mount(document.getElementById('host'), { apiFetch: (u, i) => fetch(u, i), project: () => 'harbour', projects: () => [{ alias: 'harbour', name: 'Harbour' }, { alias: 'atlas', name: 'Atlas' }], toast() {}, openCard: (p, t) => { window.OPENED = [p, t]; }, openMapMedia: () => { window.MAPMEDIA = 1; }, attachMedia: (id) => { window.ATTACH = id; }, collab: () => !!window.COLLAB });`,
  ready: `$$('.mm-idea').length === 300`,
  refresh: `TAB.load()`,
  open: `TAB.flash('r3', true)`, opened: `$('.mm-side__text')`,
  back: `TAB.back()`, closed: `!$('.mm-side__text') && !$('.ds-sheet.is-open')`,
  more: async ({ run, ok, at, w, mobile, shot, mouse, touch }) => {
    MM.sent.length = 0;
    const narrow = w <= 640, slim = w < 760;
    const MENU = `const dlgs = () => $$('.ds-dlg.is-open'), top = () => dlgs().pop() || null; const pick = async (re) => { await wait(() => $('.ds-menu, .ds-sheet')); await idle(250); const it = $$('.ds-mi, .ds-sheet__row').find((n) => re.test(n.textContent.trim())); if (it) click(it); await idle(300); return !!it; }; const node = (id) => document.querySelector('.mm-node[data-node="' + id + '"]'); const sent = async (a) => { await idle(400); return 1; };`;
    // The look: the bar, a node, the lines, the canvas; no emoji.
    let r = await run(`const cs = (n) => n && getComputedStyle(n); const nd = cs($('.mm-idea')), cv = cs($('.mm-canvas')), ed = cs($('.mm-edge'));
      const vis = (s) => !!$(s); const o = { bar: ['.mm-bar .ds-search', '.mm-filter', '.mm-fin', '.mm-bar [aria-label="Zoom out"]', '.mm-bar [aria-label="Zoom in"]', '.mm-bar [aria-label="Fit the map"]', '.mm-bar [aria-label="Mindmap shortcuts"]', '.mm-bar [aria-label=More]', '.mm-zoom', '.mm-add'].map(vis),
        node: [nd.backgroundColor, nd.borderTopColor, nd.borderTopLeftRadius, nd.paddingTop + ' ' + nd.paddingLeft, nd.fontSize], canvas: [cv.backgroundColor, cv.backgroundImage], edge: [ed.stroke, ed.strokeWidth],
        emoji: /[\\u{1F300}-\\u{1FAFF}\\u{2600}-\\u{27BF}]/u.test(document.body.textContent), glyph: /[🔗📁📝☑☐↳🔽✕]/u.test(document.body.textContent), tags: $$('.mm-tag').length, tagIc: getComputedStyle($('.mm-tag .ic')).width,
        filter: document.querySelector('.mm-filter .mm-lbl').textContent, ghosts: $$('.mm-ghost').length, title: ($('.mm-bar .ds-bar__t') || {}).textContent || '', plain: $('.mm-filter').className === 'ds-ib mm-filter mm-filter--ic' && $('.mm-bar').scrollWidth <= $('.mm-bar').clientWidth, add: [...$('.mm-add').querySelectorAll('.mm-lbl')].filter((n) => n.getClientRects().length).map((n) => n.textContent).join(), first: [...$('.mm-bar').children].find((n) => n.getClientRects().length).className };
      return o;`);
    ok(mobile ? r.title === 'Mindmap' && /ds-bar__t/.test(r.first) && r.add === 'Add idea' && r.plain : r.title === '' && r.add === 'Add idea', at + (mobile ? 'the phone: the bar starts with "Mindmap", as every tab, the projects are an icon button beside the search, and Add says "Add idea"' : 'no tab name in the bar; Add says "Add idea"'), r);
    ok(same(r.node, ['rgb(26, 27, 31)', 'rgba(230, 232, 238, 0.07)', '8px', '8px 12px', '13px']) && same(r.canvas, ['rgb(14, 15, 17)', 'none']) && same(r.edge, ['rgba(230, 232, 238, 0.12)', '1px']), at + 'a node is --bg2 on --line, radius 8, 8 by 12, 13; lines 1 --line-2; the canvas --bg0 with no dots', r);
    ok(same(r.bar, slim ? [true, true, false, false, false, false, false, true, true, true] : [true, true, true, true, true, true, true, false, false, true]), at + (slim ? "under 760 the bar: search, projects, More and Add; zoom and Fit at the map's corner" : 'the bar: search, projects, Show finished, Media, zoom out, zoom in, Fit, help, Add'), r.bar);
    ok(!r.emoji && !r.glyph && r.tags >= 6 && r.tagIc === '12px' && r.ghosts === 300 && r.filter === 'All projects', at + 'meta are ds-tags with 12 icons, no emoji; an add box under every open idea', r);
    // Search: the count, the hits on --accent, the rest at 40%.
    r = await run(`const s = $('.mm-bar .ds-search'); if (!$('.mm-bar .ds-search input')) click(s.querySelector('.ds-search__open')); await idle(100); put(s.querySelector('input'), 'beach'); await idle(300); await wait(() => $('.mm-idea.is-dim') && getComputedStyle($('.mm-idea.is-dim')).opacity === '0.4');
      const o = { count: ($('.mm-count') || {}).textContent, hits: $$('.mm-idea.is-hit').map((n) => n.dataset.node), dim: getComputedStyle($('.mm-idea.is-dim')).opacity, edge: getComputedStyle($('.mm-idea.is-hit')).borderTopColor };
      return o;`);
    await shot('search');
    await run(`const s = $('.mm-bar .ds-search input') || document.querySelector('.mm-bar .ds-search input'); put(s, ''); await idle(300); return 1;`);
    ok(r.count === '3 ideas' && same(r.hits, ['r4c1l1', 'r4c1l2', 'r5c2l3']) && r.dim === '0.4' && r.edge !== 'rgba(230, 232, 238, 0.07)', at + 'Filter: the count, the three found lit, the rest at 40%', r);
    // Fold and unfold with the node's button; folded it says how many are under it.
    r = await run(`const f = () => document.querySelector('.mm-node[data-node=r10] .mm-fold'); click(f()); await idle(300); const o = { n: $$('.mm-idea').length, says: f().textContent, label: f().getAttribute('aria-label') }; click(f()); await idle(300); o.back = $$('.mm-idea').length; return o;`);
    ok(r.n === 300 - 28 && r.says === '4' && r.label === 'Show the ideas under it' && r.back === 300, at + 'the fold hides what is under an idea and says how many; again shows them', r);
    // Show finished off: the idea linked to a card in Done goes, with what is under it; "N ideas hidden", Show all.
    if (slim) r = await run(MENU + `click($('.mm-bar [aria-label=More]')); const a = await pick(/^Show finished/); await idle(300); return { a, n: $$('.mm-idea').length, note: ($('.mm-hid__t') || $('.mm-note__t') || {}).textContent, inBar: !!$('.mm-hid__t'), twice: !!$('.mm-hid__t') && !!$('.mm-note__t') };`);
    else r = await run(`click($('.mm-fin .ds-switch')); await idle(300); return { a: true, n: $$('.mm-idea').length, note: ($('.mm-hid__t') || $('.mm-note__t') || {}).textContent, inBar: !!$('.mm-hid__t'), twice: !!$('.mm-hid__t') && !!$('.mm-note__t') };`);
    const fin = r;
    r = await run(`click($('.mm-hid .ds-btn') || $('.mm-note .ds-btn')); await idle(300); return { n: $$('.mm-idea').length, note: !!$('.mm-note') || !!$('.mm-hid') };`);
    ok(fin.a && fin.n === 300 - 29 && fin.note === '29 ideas hidden' && fin.inBar === (w >= 1000) && !fin.twice && r.n === 300 && !r.note, at + 'Show finished off hides the idea on a Done card and its ideas, says how many, once; Show all brings them back', [fin, r]);
    // The project filter: a menu with a tick for each project.
    r = await run(MENU + `click($('.mm-filter')); await wait(() => $('.ds-menu, .ds-sheet')); await idle(250); const items = $$('.ds-mi, .ds-sheet__row').map((n) => n.textContent.trim() + (n.getAttribute('aria-checked') === 'true' ? '*' : '')); await pick(/^Atlas/); await idle(300); const o = { items, n: $$('.mm-idea').length, label: $('.mm-filter').getAttribute('title') }; click($('.mm-hid .ds-btn') || $('.mm-note .ds-btn')); await idle(300); o.back = $$('.mm-idea').length; return o;`);
    ok(same(r.items, ['Atlas*', 'Harbour*', 'General*', 'Show all']) && r.n === 300 - 29 && r.label === 'Projects: 2 of 3 projects' && r.back === 300, at + 'projects: a tick for each, General last; one off hides its ideas', r);
    // The details: the text, the link line, notes, the count under it and when edited, the actions.
    r = await run(`TAB.flash('r2', true); await wait(() => $('.mm-side__text')); await idle(300); const box = $('.mm-side') || $('.mm-sheet'); const o = { col: !!$('.mm-side'), w: $('.mm-side') ? Math.round($('.mm-side').getBoundingClientRect().width) : 0, text: $('.mm-side__text').textContent, link: ($('.mm-link__t') || {}).textContent, none: ($('.mm-side__none') || {}).textContent, meta: ($('.mm-side__meta') || {}).textContent, acts: $$('.mm-acts__r').map((n) => n.textContent.trim()), sel: !!$('.mm-node[data-node=r2].is-sel') };
      click($$('.mm-link .ds-btn')[0]); await idle(100); o.opened = window.OPENED; return o;`);
    await shot('details');
    ok(r.col === !narrow && (narrow || r.w === 320) && r.text === 'Theme 2' && r.link === 'Kanban: Atlas · Ship the atlas [Done]' && r.none === 'No notes yet' && r.meta === '4 ideas under it · edited 2 h ago' && r.sel, at + (narrow ? 'the details in a sheet' : 'the details in a 320 column at the right') + ': text, link, notes, how many under it and when edited', r);
    ok(same(r.acts, ['Edit', 'Add child', 'Unlink', 'Move', 'Fold the ideas under it', 'Delete']) && same(r.opened, ['atlas', 't1']), at + 'its actions as on Android; Open goes to the linked card', r);
    // A collaborator's idea always has their project: only a card is unlinked; else Link / scope (F90).
    r = await run(`window.COLLAB = true; const acts = async (id) => { TAB.flash(id, true); await idle(400); return $$('.mm-acts__r').map((n) => n.textContent.trim()); }; const o = { card: await acts('r2'), top: await acts('r1') }; window.COLLAB = false; o.owner = await acts('r1'); await acts('r2'); return o;`);
    ok(r.owner.includes('Unlink') && r.card.includes('Unlink') && r.top.includes('Link / scope') && !r.top.includes('Unlink'), at + 'a collaborator is offered Link / scope for an idea with their project alone, Unlink for a card (F90)', r);
    // Edit in the details: notes rows, Save sends text and notes; an empty text is refused.
    MM.sent.length = 0;
    r = await run(`click($$('.mm-acts__r')[0]); await wait(() => $$('.mm-ned, .mm-side__b textarea').length); await idle(200); const ta = $$('.mm-side__b textarea, .mm-sheet textarea')[0]; put(ta, ''); click($$('.mm-side__f .ds-btn, .mm-sheet .ds-dlg__foot > .ds-btn').find((n) => /Save/.test(n.textContent))); await idle(100); const o = { err: ($('.ds-dlg__err:not([hidden])') || {}).textContent, foot: $$('.mm-side__f .ds-btn, .mm-sheet .ds-dlg__foot > .ds-btn').map((n) => n.textContent.trim()), inFoot: !!$('.mm-sheet .ds-dlg__foot') && !$('.mm-side__f') };
      put(ta, 'Theme two'); click($$('.mm-ned + .ds-btn, .mm-side__s > .ds-btn').find((n) => /Add note/.test(n.textContent))); await idle(100); put($$('.mm-ned textarea')[0], 'A note'); click($$('.mm-side__f .ds-btn, .mm-sheet .ds-dlg__foot > .ds-btn').find((n) => /Save/.test(n.textContent))); await idle(500); o.text = ($('.mm-side__text') || {}).textContent; o.after = $$('.mm-sheet .ds-dlg__foot > .ds-btn').map((n) => n.textContent.trim()); return o;`);
    ok(same(r.foot, ['Cancel', 'Save']) && r.inFoot === narrow && same(r.after, narrow ? ['Close'] : []), at + 'Edit idea has one foot, Cancel and Save; on the phone it is the sheet\'s, and Close is back once saved', r);
    ok(r.err === 'Idea text is required' && r.text === 'Theme two' && MM.sent.some((b) => b.action === 'updateNode' && b.id === 'r2' && b.text === 'Theme two' && same(b.notes, ['A note'])), at + 'Edit in the details: an empty text is refused; Save sends the text and the notes', [r, MM.sent]);
    // Move: up, down, top level, and under another, in a picker; Delete asks, saying how many go with it.
    MM.sent.length = 0;
    r = await run(MENU + `TAB.flash('r5c2', true); await wait(() => $('.mm-side__text')); await idle(250); const n0 = dlgs().length; click($$('.mm-acts__r').find((n) => /^Move$/.test(n.textContent.trim()))); await wait(() => dlgs().length > n0); const d = top(); await idle(300);
      const o = { title: d.querySelector('.ds-dlg__tt').textContent, rows: [...d.querySelectorAll('.mm-pk__rows .ds-mi')].map((n) => n.textContent.trim()), under: d.querySelectorAll('.ds-tn').length, native: d.querySelectorAll('select').length, touch: matchMedia('(pointer: coarse)').matches, typing: document.activeElement === d.querySelector('.mm-pk__q input') };
      return o;`);
    await shot('move');
    ok(r.typing === !r.touch, at + 'Move opens ' + (r.touch ? 'without its search focused on touch, where the keyboard would cover the list' : 'ready to type in its search'), r);
    let r2 = await run(MENU + `const n0 = dlgs().length, d = top(); click([...d.querySelectorAll('.ds-tn')].find((n) => /^Theme 9$/.test(n.textContent.trim()))); await idle(600); return { closed: dlgs().length === n0 - 1 };`);
    ok(r.title === 'Move “Theme 5 · part 2”' && same(r.rows, ['Move up', 'Move down', 'Make it a top-level idea']) && r.under === 300 - 8 && r.native === 0 && r2.closed && MM.sent.some((b) => b.action === 'moveNode' && b.id === 'r5c2' && b.parentId === 'r9'), at + 'Move: up, down, top level, then a tree to put it under (not itself, its own or its parent)', [r, r2, MM.sent]);
    MM.sent.length = 0;
    r = await run(MENU + `TAB.flash('r5', true); await wait(() => $('.mm-side__text')); await idle(250); const n0 = dlgs().length; click($$('.mm-acts__r').find((n) => /^Delete$/.test(n.textContent.trim()))); await wait(() => dlgs().length > n0); const d = top(); await idle(300); const o = { said: d.textContent, focus: document.activeElement && document.activeElement.textContent };
      click([...d.querySelectorAll('.ds-btn')].find((n) => /^Delete$/.test(n.textContent.trim()))); await wait(() => !dlgs().length); await idle(500); o.gone = !document.querySelector('.mm-node[data-node=r5]'); o.side = !!$('.mm-side__text'); return o;`);
    ok(/Delete idea/.test(r.said) && /Delete this idea and the 21 ideas under it\?/.test(r.said) && r.focus === 'Cancel' && r.gone && !r.side && MM.sent.some((b) => b.action === 'deleteNode' && b.id === 'r5'), at + 'Delete asks, saying how many go with it; Cancel first; then the idea and its ideas go', [r, MM.sent]);
    // Link: a form-sized dialog: the project, Scope, then a search and a tree of tasks and subtasks.
    MM.sent.length = 0;
    r = await run(MENU + `TAB.flash('r9c3', true); await wait(() => $('.mm-side__text')); await idle(250); const n0 = dlgs().length; click($$('.mm-acts__r').find((n) => /^Link \\/ scope$/.test(n.textContent.trim()))); await wait(() => dlgs().length > n0); const d = top(); await wait(() => d.querySelectorAll('.ds-tn').length); await idle(300);
      const o = { title: d.querySelector('.ds-dlg__tt').textContent, scope: d.querySelector('.mm-pk__scope').textContent.trim(), rows: [...d.querySelectorAll('.ds-tn')].map((n) => n.querySelector('.ds-tn__label').textContent), native: d.querySelectorAll('select').length, sel: !!d.querySelector('.ds-field--select') };
      put(d.querySelector('.mm-pk__q input'), 'bulb'); await idle(200); o.found = [...d.querySelectorAll('.ds-tn')].map((n) => n.querySelector('.ds-tn__label').textContent);
      click(d.querySelectorAll('.ds-tn')[1]); await wait(() => dlgs().length === n0); await idle(500); o.link = ($('.mm-link__t') || {}).textContent; return o;`);
    await shot('link');
    ok(r.title === 'Scope to a project, or link a task' && r.scope === 'Scope to “Harbour” (no task)' && same(r.rows, ['Harbour lights', 'Order the bulbs', 'Paint the pier']) && r.native === 0 && r.sel && same(r.found, ['Harbour lights', 'Order the bulbs']), at + 'Link: the project in the shared select, Scope to it, a search and a tree of tasks and subtasks', r);
    ok(MM.sent.some((b) => b.action === 'linkNode' && b.id === 'r9c3' && b.taskId === 't2' && b.todoId === 'd1'), at + 'picking a subtask links it', MM.sent);
    await run(`TAB.back(); await idle(400); return 1;`);
    // The help: true on touch (the gestures first), every key, pictures that open.
    r = await run(MENU + `if (${slim}) { click($('.mm-bar [aria-label=More]')); await pick(/Mindmap shortcuts/); } else click($('.mm-bar [aria-label="Mindmap shortcuts"]')); const d = await wait(() => top()); await idle(300);
      const o = { groups: [...d.querySelectorAll('.mm-help__g > .ds-label')].map((n) => n.textContent), rows: d.querySelectorAll('.mm-help__r').length, pics: d.querySelectorAll('details').length }; click(d.querySelector('.mm-help__all')); await idle(200); o.open = d.querySelectorAll('details[open]').length; return o;`);
    await shot('help');
    await run(MENU + `const d = top(); if (d) click([...d.querySelectorAll('.ds-dlg__foot .ds-btn')].pop()); await idle(400); return 1;`);
    const first = mobile ? 'Touch' : 'Adding ideas';
    ok(r.groups && r.groups[0] === first && r.groups.length === 6 && r.rows >= 38 && r.pics === 9 && r.open === 9, at + 'the help: ' + first + ' first, every key, nine pictures that Show all opens', r);
    if (mobile) {
      // Tap selects (the 44 bar at the foot), a tap on it again edits.
      r = await run(`const n = () => document.querySelector('.mm-node[data-node=r9c1]'); n().scrollIntoView({ block: 'center', inline: 'center' }); click(n()); await idle(200); const bar = $('.mm-act'); const o = { sel: n().classList.contains('is-sel'), h: bar && Math.round(bar.getBoundingClientRect().height), acts: bar ? [...bar.querySelectorAll('button')].map((b) => b.getAttribute('aria-label')) : [] };
        click(n()); await idle(200); o.edit = !!n().querySelector('.mm-edit'); TAB.back(); await idle(200); TAB.back(); await idle(300); o.bar = !!$('.mm-act'); return o;`);
      ok(r.sel && r.h === 44 && same(r.acts, ['Edit', 'Add an idea under it', 'Details', 'Fold the ideas under it', 'Move', 'Delete']) && r.edit && !r.bar, at + 'tap selects and shows its actions in a 44 bar at the foot; a tap again edits', r);
      await shot('touch');
    } else {
      // The keys (docs/design-system.md, Patterns, Mindmap).
      MM.sent.length = 0;
      r = await run(`const cv = $('.mm-canvas'); const sel = () => ($('.mm-idea.is-sel') || { dataset: {} }).dataset.node; const ck = (k) => key(k, { ctrlKey: true, shiftKey: true });
        TAB.flash('r1c1'); cv.focus(); await idle(100); const o = { a: sel() }; ck('ArrowDown'); o.down = sel(); ck('ArrowLeft'); o.left = sel(); ck('ArrowRight'); o.right = sel(); ck('ArrowUp'); o.up = sel();
        TAB.flash('r1c4'); cv.focus(); ck('ArrowDown'); o.cross = sel();
        key('Escape'); await idle(50); o.esc = sel() || '';
        TAB.flash('r9c2'); cv.focus(); key('Enter'); await idle(50); const ta = $('.mm-edit'); o.edit = !!ta; put(ta, 'Renamed'); key('Enter'); await idle(400); o.renamed = document.querySelector('.mm-node[data-node=r9c2] .mm-idea__t').textContent;
        cv.focus(); key('Tab'); await idle(100); const d = $('.mm-draft textarea'); o.draft = !!d && document.activeElement === d; put(d, 'Child one'); key('Enter', { ctrlKey: true }); await idle(600); o.next = !!$('.mm-draft textarea'); put($('.mm-draft textarea'), 'Child two'); key('Enter'); await idle(700); o.after = !$('.mm-draft');
        TAB.flash('r10c4l6'); cv.focus(); key('Delete'); await idle(50); const dn = document.querySelector('.mm-node[data-node=r10c4l6]'); o.warn = dn.dataset.msg; o.red = getComputedStyle(dn).borderTopColor; o.anims = document.getAnimations().length; key('Delete'); await idle(500); o.deleted = !document.querySelector('.mm-node[data-node=r10c4l6]');
        const z0 = $('.mm-scale').style.transform; key('=', { ctrlKey: true }); await idle(50); o.zoom = [z0, $('.mm-scale').style.transform]; click($('[aria-label="Fit the map"]')); await idle(50); o.fit = $('.mm-scale').style.transform;
        return o;`);
      await shot('keys');
      ok(r.a === 'r1c1' && r.down === 'r1c2' && r.left === 'r1' && r.right === 'r1c2' && r.up === 'r1c1' && r.cross === 'r2c1' && r.esc === '', at + 'Ctrl+Shift+arrows walk the map: along a level and across parents, to the parent, to the middle child; Esc lets go', r);
      ok(r.edit && r.renamed === 'Renamed' && MM.sent.some((b) => b.action === 'updateNode' && b.id === 'r9c2' && b.text === 'Renamed'), at + 'Enter edits the selected idea, Enter saves', r);
      const adds = MM.sent.filter((b) => b.action === 'addNode');
      ok(r.draft && r.next && r.after && adds.length === 2 && adds.every((b) => b.parentId === 'r9c2') && adds.map((b) => b.text).join() === 'Child one,Child two', at + 'Tab starts one under it; Ctrl+Enter saves and starts the next at its level; Enter saves and stops', [r, adds]);
      ok(/^Press Delete again to delete it$/.test(r.warn || '') && r.red === 'rgb(208, 115, 108)' && r.anims === 0 && r.deleted && MM.sent.some((b) => b.action === 'deleteNode' && b.id === 'r10c4l6'), at + 'Delete: the first press turns its edge --bad, still, and says so; the second deletes', r);
      ok(r.zoom && r.zoom[0] !== r.zoom[1] && /scale\(/.test(r.fit), at + 'Ctrl and + zoom the map; Fit fits it', r);
      // One click edits in place, a double click opens the details.
      r = await run(`const n = () => document.querySelector('.mm-node[data-node=r3c1]'); click(n()); await idle(400); const o = { edit: !!n().querySelector('.mm-edit') }; key('Escape'); await idle(100); click(n()); click(n()); await idle(400); o.side = ($('.mm-side__text') || {}).textContent; o.noEdit = !n().querySelector('.mm-edit'); TAB.back(); await idle(200); return o;`);
      ok(r.edit && r.side === 'Theme 3 · part 1' && r.noEdit, at + 'a click edits in place; a double click opens the details', r);
    }
    r = await run(`const b = $('.mm-bar .ds-btn.mm-wide'); if (b) click(b); return { media: window.MAPMEDIA || 0 };`);
    ok(slim || r.media === 1, at + "Media opens the map's own media", r);
    await mmKept({ run, ok, at, shot });
    if (w === 1280) await mmDrags({ run, ok, at, mouse });
    if (mobile) await mmTouch({ run, ok, at, touch, shot });
    MM.list = null;
  },
});

// UAT 7c, F8, F9, F10, F44: words the server refuses stay where they were typed, with why; a map that does not load again stays.
async function mmKept({ run, ok, at, shot }) {
  const E = `const node = (id) => document.querySelector('.mm-node[data-node="' + id + '"]'), words = (id) => ((node(id) || document).querySelector('.mm-idea__t') || {}).textContent;
    const editing = async (id) => { TAB.flash(id); await idle(150); if (matchMedia('(pointer: coarse)').matches) { click(node(id)); await idle(50); if (!node(id).querySelector('.mm-edit')) click(node(id)); } else { $('.mm-canvas').focus(); key('Enter'); } await idle(80); return $('.mm-edit'); };`;
  const bad = { status: 500, ok: false, error: 'The disk is full' };
  // Edited in place, refused: the words stay on the map, marked; a press on the mark saves them.
  MM.no = bad;
  let r = await run(E + `const ta = await editing('r6c2'); if (!ta) return { none: true }; put(ta, 'My new words'); key('Enter'); const m = await wait(() => node('r6c2').querySelector('.mm-unsaved'), 4000); await TAB.load(); return { words: words('r6c2'), mark: m && m.title, still: words('r6c2') };`);
  await shot('refused');
  MM.no = null; MM.sent.length = 0;
  let r2 = await run(E + `click(node('r6c2').querySelector('.mm-unsaved')); await wait(() => !node('r6c2').querySelector('.mm-unsaved'), 4000); await idle(200); return { words: words('r6c2'), mark: !!node('r6c2').querySelector('.mm-unsaved') };`);
  ok(r.words === 'My new words' && r.still === 'My new words' && /The disk is full/.test(r.mark || '') && r2.words === 'My new words' && !r2.mark && MM.list.find((n) => n.id === 'r6c2').text === 'My new words', at + 'an idea edited in place and refused keeps its words and says why; pressed, it is saved', { r, r2, sent: MM.sent });
  // Out of reach for both, the save and the list after it: marked at once, not at the next list that comes (F73).
  MM.no = bad; MM.read = { status: 500, ok: false, error: 'The list is broken' };
  r = await run(E + `const ta = await editing('r6c3'); if (!ta) return { none: true }; put(ta, 'Out of reach'); key('Enter'); await idle(600); const m = node('r6c3').querySelector('.mm-unsaved'); return { words: words('r6c3'), mark: m && m.title };`);
  MM.no = MM.read = null;
  r2 = await run(E + `await TAB.load(); const m = node('r6c3').querySelector('.mm-unsaved'); if (m) click(m); return !!(await wait(() => !node('r6c3').querySelector('.mm-unsaved'), 4000));`);
  ok(r.words === 'Out of reach' && /The disk is full/.test(r.mark || '') && r2 && MM.list.find((n) => n.id === 'r6c3').text === 'Out of reach', at + 'refused with no list to be had either: "Not saved" stands at once', { r, r2 });
  // A Save answered late leaves the words being typed in another idea's editor (F73).
  MM.wait = 900;
  r = await run(E + `const edit = async (id) => { TAB.flash(id, true); const q = await wait(() => $('.ds-dlg--ask.is-open') || !$('.mm-side__b textarea') && $('.mm-side__text'), 2000); if (q && q.matches('.ds-dlg')) { await idle(250); click([...q.querySelectorAll('.ds-btn')].find((n) => /^Leave$/.test(n.textContent.trim()))); await wait(() => $('.mm-side__text') && !$('.ds-dlg--ask.is-open'), 2000); } await idle(200); click($$('.mm-acts__r')[0]); const t = await wait(() => $('.mm-side__b textarea'), 2000); await idle(50); return t; };
    put(await edit('r9c2'), 'First, saved late'); click($$('.mm-side__f .ds-btn, .mm-sheet .ds-dlg__foot > .ds-btn').pop()); await idle(20); const two = await edit('r9c3'); put(two, 'Still being typed'); await wait(() => words('r9c2') === 'First, saved late', 3000); await idle(300); return { kept: ($('.mm-side__b textarea') || {}).value, first: words('r9c2') };`);
  MM.wait = 0;
  await run(`click($$('.mm-side__f .ds-btn, .mm-sheet .ds-dlg__foot > .ds-btn')[0]); await idle(200); TAB.back(); await idle(300); return 1;`);
  ok(r.kept === 'Still being typed' && r.first === 'First, saved late', at + 'a Save answered late does not take what is typed in the next idea', r);
  // A new idea, and one under it, refused.
  MM.no = bad;
  r = await run(E + `click($('.mm-add')); await idle(100); put($('.mm-draft textarea'), 'Kept idea'); key('Enter'); await wait(() => $('.mm-unsaved'), 4000); await TAB.load(); const m = $$('.mm-unsaved'); return { n: m.length, words: m[0] && m[0].closest('.mm-idea').querySelector('.mm-idea__t').textContent, why: m[0] && m[0].title };`);
  MM.no = null; MM.sent.length = 0;
  r2 = await run(E + `click($('.mm-unsaved')); await idle(600); return { n: $$('.mm-unsaved').length, has: $$('.mm-idea__t').some((n) => n.textContent === 'Kept idea') };`);
  ok(r.n === 1 && r.words === 'Kept idea' && /The disk is full/.test(r.why || '') && r2.n === 0 && r2.has && MM.sent.filter((b) => b.action === 'addNode').length === 1 && MM.list.some((n) => n.text === 'Kept idea'), at + 'a new idea that is refused stays on the map; pressed, it is saved once', { r, r2, sent: MM.sent });
  // A card in the trash is no live link: the mark of one that is gone, the words name it, and nothing opens it.
  MM.list.find((n) => n.id === 'r9').linkedTask = { project: 'atlas', taskId: 'bin' };
  r = await run(E + `await TAB.load(); await idle(100); const t = node('r9').querySelector('.mm-tag--bad'); const o = { tag: t && t.textContent, title: t && t.title }; TAB.flash('r9', true); await wait(() => $('.mm-side__text')); await idle(250); const l = $('.mm-link'); o.line = l.textContent; o.bad = l.classList.contains('mm-link--bad'); TAB.back(); await idle(300); return o;`);
  ok(r.tag === 'removed' && r.title === 'Kanban: Atlas · A sign nobody wants [To do, deleted]' && r.line === r.title && r.bad, at + 'a link to a deleted card reads as gone, by its project\u2019s name, and has no Open', r);
  MM.list.find((n) => n.id === 'r9').linkedTask = null;
  await run(E + `await TAB.load(); await idle(100); return 1;`);
  // Two quick edits of one idea: one after the other, the newer words last, and the older ones never come back meanwhile.
  MM.slow = 'First words'; MM.sent.length = 0;
  // (The end is read once both saves have their answers: settle(), not a fixed 900 ms a busy machine can outlast.)
  r = await run(E + `put(await editing('r7c1'), 'First words'); key('Enter'); await idle(60); put(await editing('r7c1'), 'Second words'); key('Enter'); await TAB.load(); const mid = words('r7c1'); await idle(900); await settle(); return { mid, end: words('r7c1') };`);
  MM.slow = '';
  ok(r.mid === 'Second words' && r.end === 'Second words' && MM.list.find((n) => n.id === 'r7c1').text === 'Second words' && MM.sent.filter((b) => b.action === 'updateNode').map((b) => b.text).join() === 'First words,Second words', at + 'two quick edits of one idea go one after the other: the newer words stand', { r, sent: MM.sent });
  // A new idea not saved, and the one above it: a refused deletion brings both back; deleted by someone else, the new one stays, at the nearest above.
  if (!/^Mindmap at 390/.test(at)) {
    const CHILD = E + `TAB.flash('r8c1'); await idle(100); $('.mm-canvas').focus(); key('Tab'); await idle(100); put($('.mm-draft textarea'), 'Not saved yet'); key('Enter'); await wait(() => $('.mm-unsaved'), 4000); await idle(200);`;
    MM.no = bad;
    r = await run(CHILD + `TAB.flash('r8c1'); $('.mm-canvas').focus(); key('Delete'); await idle(60); key('Delete'); const gone = !node('r8c1'); await idle(700); return { gone, back: !!node('r8c1'), kept: $$('.mm-unsaved').map((n) => n.closest('.mm-idea').querySelector('.mm-idea__t').textContent) };`);
    ok(r.gone && r.back && same(r.kept, ['Not saved yet']), at + 'a deletion that is refused brings back the new ideas under it that were not saved yet', r);
    { const s = mmUnder('r8c1'); MM.list = MM.list.filter((x) => !s.has(x.id)); }
    MM.no = null; MM.sent.length = 0;
    r = await run(E + `await TAB.load(); await idle(100); const o = { up: !!node('r8c1'), kept: $$('.mm-unsaved').length }; if ($('.mm-unsaved')) click($('.mm-unsaved')); await idle(600); o.left = $$('.mm-unsaved').length; return o;`);
    ok(!r.up && r.kept === 1 && r.left === 0 && (MM.sent.find((b) => b.action === 'addNode') || {}).parentId === 'r8', at + 'the idea above a new unsaved one deleted elsewhere: the new one stays, under the next above, and can be saved', { r, sent: MM.sent });
  }
  // The details' form: an event does not wipe it, the arrows select in it, a refusal leaves it as it is.
  MM.no = bad;
  r = await run(E + `TAB.flash('r9c1', true); await wait(() => $('.mm-side__text')); await idle(250); click($$('.mm-acts__r')[0]); await wait(() => $('.mm-side__b textarea')); await idle(100); const ta = $('.mm-side__b textarea'); ta.focus(); put(ta, 'Typed in the form');
    const e = new KeyboardEvent('keydown', { key: 'ArrowLeft', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }); ta.dispatchEvent(e); const o = { taken: e.defaultPrevented }; return o;`);
  MM.list.find((n) => n.id === 'r9c1').notes = ['From someone else'];
  r2 = await run(E + `await TAB.load(); await idle(100); const o = { wiped: ($('.mm-side__b textarea') || {}).value }; click($$('.mm-side__f .ds-btn, .mm-sheet .ds-dlg__foot > .ds-btn')[1]); await wait(() => $('.mm-side__b .ds-dlg__err'), 4000); o.err = ($('.mm-side__b .ds-dlg__err') || {}).textContent; o.kept = ($('.mm-side__b textarea') || {}).value; return o;`);
  await shot('form-refused');
  ok(!r.taken && r2.wiped === 'Typed in the form' && r2.kept === 'Typed in the form' && /Could not save the idea: The disk is full/.test(r2.err || ''), at + "the details' form keeps its words through an event and a refusal, and Ctrl+Shift+arrows are the box's own", { r, r2 });
  r = await run(E + `TAB.back(); const d = await wait(() => $('.ds-dlg--ask.is-open')); await idle(250); const o = { q: d && d.textContent }; click([...d.querySelectorAll('.ds-btn')].find((n) => /^Leave$/.test(n.textContent.trim()))); await idle(500); o.shut = !$('.mm-side__b'); return o;`);
  ok(/Leave this page\?What you changed here is not saved\./.test(r.q || '') && r.shut, at + 'closing the form with words not saved asks first', r);
  MM.no = null;
  // A reload that fails: the map stays, a line says so; Retry takes it away.
  MM.read = { status: 500, ok: false, error: 'The list is broken' };
  r = await run(`await TAB.load(); await idle(100); return { n: $$('.mm-idea').length, said: ($('.mm-fail') || {}).textContent, empty: !!$('.mm-empty') };`);
  await shot('reload-failed');
  MM.read = null;
  r2 = await run(`click($('.mm-fail .ds-alert__act')); await idle(300); return { said: !!$('.mm-fail'), n: $$('.mm-idea').length };`);
  ok(r.n > 250 && !r.empty && /Could not refresh the mind map: The list is broken/.test(r.said || '') && !r2.said && r2.n === r.n, at + 'a map that does not load again stays and says so, with Retry', { r, r2 });
}

// UAT 7c, F43: a touch that reorders. The map makes room under the finger, and the drag still ends when it lifts.
async function mmTouch({ run, ok, at, touch, shot }) {
  await run(`TAB.destroy(); window.wbAutoScroll = function () {}; window.wbAutoScrollStop = function () {};
    (0, eval)(${JSON.stringify(appFn('makeDraggable') + '\nwindow.makeDraggable = makeDraggable;')});
    const host = document.getElementById('host'); host.innerHTML = '';
    window.TAB = CrundiMindmap.mount(host, { apiFetch: (u, i) => fetch(u, i), project: () => 'harbour', projects: () => [], toast() {}, draggable: (el, h) => makeDraggable(el, h) });
    await wait(() => $$('.mm-idea').length > 250); await idle(200); document.querySelector('.mm-node[data-node=r2c2l2]').scrollIntoView({ block: 'center', inline: 'center' }); await idle(150); return 1;`);
  const r = await run(`const b = (id, y) => { const t = document.querySelector('.mm-node[data-node=' + id + ']'), r = t.getBoundingClientRect(), w = t.querySelector('.mm-idea__t').getBoundingClientRect(); return { x: Math.round(w.left + 15), y: Math.round(y === 'top' ? r.top + 4 : w.top + w.height / 2) }; }; return { from: b('r2c2l3'), to: b('r2c2l1', 'top') };`);
  MM.sent.length = 0;
  const p = (x, y) => [{ x, y }], steps = [{ type: 'touchStart', points: p(r.from.x, r.from.y), wait: 450 }];
  for (let i = 1; i <= 8; i++) steps.push({ type: 'touchMove', points: p(r.from.x, Math.round(r.from.y + (r.to.y - r.from.y) * i / 8)), wait: 30 });
  steps[steps.length - 1].wait = 300;
  await touch(steps);
  MM.list.find((n) => n.id === 'r2c2l3').notes = ['Changed meanwhile'];
  const held = await run(`await TAB.load(); return { gap: !!$('.mm-drop'), lifted: !!$('.mm-idea.is-lifted') };`);
  await shot('touch-held');
  await touch([{ type: 'touchMove', points: p(r.to.x, r.to.y + 1), wait: 60 }, { type: 'touchEnd', points: [], wait: 500 }]);
  const end = await run(`return { lifted: !!$('.mm-idea.is-lifted'), clone: !!document.querySelector('.drag-clone'), body: document.body.classList.contains('dragging-active'), gap: !!$('.mm-drop') };`);
  ok(held.gap && held.lifted && !end.lifted && !end.clone && !end.body && !end.gap && MM.sent.some((b) => b.action === 'moveNode' && b.id === 'r2c2l3' && b.index === 0), at + 'a touch reorders: the gap opens, a reload in the middle takes nothing away, and it lands when the finger lifts', { r, held, end, sent: MM.sent });
}

// The Mindmap's drag with a real mouse (CDP input, as a person's), through the app's own makeDraggable and
// wbDropTargetAt: nest an idea in another, put one before its first sibling, make one top level on the empty
// canvas, and drop one on a chat, which takes a reference to it and moves nothing.
async function mmDrags({ run, ok, at, mouse }) {
  let r = await run(`TAB.destroy();
    window.wbAutoScroll = function () {}; window.wbAutoScrollStop = function () {};
    (0, eval)(${JSON.stringify(appFn('makeDraggable') + '\n' + appFn('wbDropTargetAt') + '\nwindow.makeDraggable = makeDraggable; window.wbDropTargetAt = wbDropTargetAt;')});
    const host = document.getElementById('host'); host.innerHTML = ''; window.DROPPED = [];
    window.TAB = CrundiMindmap.mount(host, { apiFetch: (u, i) => fetch(u, i), project: () => 'harbour', projects: () => [{ alias: 'harbour', name: 'Harbour' }], toast() {},
      draggable: (el, h) => makeDraggable(el, h), dropTarget: (x, y) => wbDropTargetAt(x, y), dropRef: (t, id) => DROPPED.push([t.kind, t.id, id]) });
    const up = !!(await wait(() => $$('.mm-idea').length > 250)); await idle(300);
    const chat = document.createElement('div'); chat.className = 'term-cell'; chat.dataset.tid = 'chat-1';
    chat.style.cssText = 'position:fixed;right:0;bottom:0;width:180px;height:120px;z-index:50;background:var(--bg1)'; document.body.appendChild(chat);
    return { up, all: $$('.mm-idea').length, drags: $$('.mm-idea').filter((n) => n._mmDrag).length };`);
  ok(r.up && r.drags === r.all, at + 'drag: every idea is draggable through the app\'s makeDraggable', r);
  if (!r.up) return;
  // Where an idea is on screen, brought into view first; top, middle or bottom of it.
  const spot = (id, part, scroll = true) => run(`const n = document.querySelector('.mm-node[data-node="' + ${JSON.stringify(id)} + '"]'); if (!n) return { none: true };
    if (${scroll}) { n.scrollIntoView({ block: 'center', inline: 'center' }); await idle(150); } const b = n.getBoundingClientRect(), t = n.querySelector('.mm-idea__t').getBoundingClientRect();
    const y = { top: b.top + b.height * 0.12, mid: b.top + b.height / 2, bottom: b.bottom - b.height * 0.12, text: t.top + t.height / 2 }[${JSON.stringify(part)}];
    return { x: Math.round(${JSON.stringify(part)} === 'text' ? t.left + Math.min(20, t.width / 2) : b.left + b.width / 2), y: Math.round(y) };`);
  // again(): where [to] is now. On the way there the pointer crosses other ideas' edges; held there a moment (a busy machine
  // makes the moment longer), the map opens a gap and the ideas below move. So the drag waits for the map to settle and goes
  // on to where its idea is then, as a hand would (9eb48e45726df8d5), and after the drop waits for the move to be answered.
  const drag = async (from, to, again = null) => {
    await mouse({ action: 'down', x: from.x, y: from.y });
    await mouse({ action: 'move', x: from.x + 12, y: from.y + 8, duration: 80 });
    await mouse({ action: 'move', x: to.x, y: to.y, duration: 300 });
    await run('await idle(200); await settle(); return 1;');           // held a moment: the map opens the gap
    if (again) { const now = await again(); if (!now.none) to = now; }
    await mouse({ action: 'move', x: to.x, y: to.y + 1, duration: 50 });
    await run('await settle(); return 1;');
    const held = await run(`return { lifted: !!document.querySelector('.mm-idea.is-lifted'), clone: !!$('.drag-clone'), target: ($('.mm-idea.is-target') || {}).dataset ? $('.mm-idea.is-target').dataset.node : '', gap: !!$('.mm-drop') };`);
    await mouse({ action: 'up' });
    await run('await idle(500); await settle(); return 1;');
    return held;
  };
  const moved = (id) => MM.sent.filter((b) => b.action === 'moveNode' && b.id === id);
  const order = (pid) => MM.list.filter((n) => (n.parentId || null) === pid).map((n) => n.id).join();
  // Nest: on the middle of another idea.
  MM.sent.length = 0;
  let b = await spot('r2c1l3', 'mid'), a = await spot('r2c1l1', 'text', false);
  let held = await drag(a, b, () => spot('r2c1l3', 'mid', false));
  ok(held.lifted && held.clone && held.target === 'r2c1l3' && same(moved('r2c1l1').map((x) => [x.parentId, x.index]), [['r2c1l3', undefined]]) && MM.list.find((n) => n.id === 'r2c1l1').parentId === 'r2c1l3',
    at + 'drag onto the middle of an idea nests it there (lifted, a clone under the pointer, the idea it goes into lit)', [a, b, held, MM.sent]);
  // Reorder: on the top edge of the first sibling.
  MM.sent.length = 0;
  b = await spot('r2c2l1', 'top'); a = await spot('r2c2l4', 'text', false);
  held = await drag(a, b, () => spot('r2c2l1', 'top', false));
  ok(held.gap && held.lifted && same(moved('r2c2l4').map((x) => [x.parentId, x.index]), [['r2c2', 0]]) && /^r2c2l4,r2c2l1,r2c2l2,r2c2l3/.test(order('r2c2')),
    at + 'drag onto the top edge of an idea puts it before that one: a gap opens where it lands, the idea stays lifted through the redraw', [a, b, held, MM.sent, order('r2c2')]);
  // Top level: on the empty canvas.
  MM.sent.length = 0;
  a = await spot('r2c3l2', 'text');
  b = await run(`const cv = $('.mm-canvas').getBoundingClientRect(); for (let y = cv.top + 10; y < cv.bottom - 10; y += 12) for (let x = cv.left + 10; x < cv.right - 200; x += 12) {
      const e = document.elementFromPoint(x, y); if (e && $('.mm-canvas').contains(e) && !e.closest('.mm-node') && Math.hypot(x - ${a.x}, y - ${a.y}) > 60) return { x: Math.round(x), y: Math.round(y) }; } return { none: true };`);
  held = b.none ? {} : await drag(a, b);
  ok(!b.none && same(moved('r2c3l2').map((x) => [x.parentId, x.index]), [[null, undefined]]) && MM.list.find((n) => n.id === 'r2c3l2').parentId === null,
    at + 'drag onto the empty canvas makes it a top-level idea', [a, b, held, MM.sent]);
  // A chat: it takes a reference; the map moves nothing.
  MM.sent.length = 0;
  a = await spot('r2c4l1', 'text');
  r = await run(`const c = document.querySelector('.term-cell[data-tid=chat-1]').getBoundingClientRect(); return { x: Math.round(c.left + c.width / 2), y: Math.round(c.top + c.height / 2) };`);
  held = await drag(a, r);
  const dropped = await run(`return { d: DROPPED, lifted: !!$('.mm-idea.is-lifted'), clone: !!$('.drag-clone') };`);
  ok(same(dropped.d, [['term', 'chat-1', 'r2c4l1']]) && !moved('r2c4l1').length && !dropped.lifted && !dropped.clone && MM.list.find((n) => n.id === 'r2c4l1').parentId === 'r2c4',
    at + 'drag onto a chat hands it the idea (a reference) and moves nothing; nothing is left lifted', [a, r, held, dropped, MM.sent]);
  await run(`document.querySelector('.term-cell[data-tid=chat-1]').remove(); return 1;`);
}

// Schedule (3.5): app/vendor/crundi-schedule.js's list and its editor page, on four schedules over two projects.
const SC_AT = new Date(); SC_AT.setHours(7, 5, 0, 0);
const SC = { sent: [], list: null, no: null, board: null };   // no: what the list answers instead; board: the same for the board
// A day still to come whenever this runs (a fixed one goes by): two days from now, as the list and the picker say it.
const SC_ONCE = (() => {
  const d = new Date(), y = d.getFullYear(); d.setDate(d.getDate() + 2);
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()] + ' ' + d.getDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()], full = day + ' ' + d.getFullYear();
  return { iso: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), full, row: d.getFullYear() === y ? day : full };
})();
const scList = () => [
  { id: 's1', name: 'Morning review', project: 'harbour', enabled: true, lastRun: SC_AT.toISOString(), conditions: [{ type: 'usage', metric: '5h', op: 'below', value: 80 }],
    when: { mode: 'recurring', time: '09:00', days: [1, 2, 3, 4, 5] }, action: { kind: 'agent', agent: 'claude', mode: 'normal', model: 'opus', effort: '', session: 'new', prompt: 'Read the overnight logs\nand say what broke' } },
  { id: 's2', name: 'Grafana alerts', project: 'harbour', enabled: false, conditions: [], when: { mode: 'webhook' }, webhook: { auth: 'key', key: 'k123', signatureHeader: 'x-crundi-signature', timestampHeader: '', idempotency: '' },
    action: { kind: 'chat', mode: 'normal', model: '', effort: '', session: 'resume', sessionId: 'a1b2c3d4-0000-4000-8000-000000000000', prompt: 'Look into this alert: {{payload.message}}', cwd: '' } },
  { id: 's3', name: 'Nightly build', project: 'harbour', enabled: false, conditions: [], when: { mode: 'once', date: SC_ONCE.iso, time: '23:00', days: [] }, action: { kind: 'command', command: 'npm run build' } },
  { id: 's4', name: 'Restart web', project: 'atlas', enabled: true, conditions: [], when: { mode: 'recurring', time: '03:00', days: [0, 1, 2, 3, 4, 5, 6] }, action: { kind: 'service', serviceKey: 'atlas:web', op: 'toggle' } },
];
TABS.push({
  name: 'Schedule', css: ['schedule.css'], scripts: ['crundi-schedule.js'],
  api: (m, p, body, qs) => {
    if (!SC.list) SC.list = scList();
    if (p === '/api/schedules' && m === 'GET' && SC.no) return SC.no;
    if (p === '/api/kanban' && SC.board) return SC.board;
    if (p === '/api/schedules' && m === 'GET') return { ok: true, schedules: SC.list.filter((x) => !qs.get('project') || x.project === qs.get('project')), services: [{ key: 'harbour:web', name: 'web', alias: 'harbour', status: 'running' }, { key: 'atlas:web', name: 'web', alias: 'atlas', status: 'stopped' }] };
    if (p === '/api/kanban' && qs.get('project') === 'atlas') return { ok: true, board: { statuses: ['backlog', 'todo', 'in_progress', 'done'], tasks: [{ id: 'a1', title: 'Atlas card', todos: [] }] } };
    if (p === '/api/kanban') return { ok: true, board: { statuses: ['backlog', 'todo', 'in_progress', 'done'], tasks: [{ id: 't1', title: 'Ship 1.23', todos: [{ id: 'd1', text: 'Notes' }] }] } };
    if (p === '/api/schedules' && m === 'POST') {
      SC.sent.push(body);
      if (body.action === 'enable') { const x = SC.list.find((y) => y.id === body.id); if (x) x.enabled = body.enabled; return { ok: true }; }
      if (body.action === 'add') { const x = { id: 's' + (5 + SC.list.length), ...body.schedule, webhook: { ...(body.schedule.webhook || {}), key: 'newkey9' } }; SC.list.push(x); return { ok: true, schedule: x }; }
      if (body.action === 'provisionChat') return { ok: true, sessionId: 'ffff0000-0000-4000-8000-000000000000' };
      if (body.action === 'rotateHook') return { ok: true, schedule: { webhook: { key: 'k999', secret: '' } } };
      return { ok: true };
    }
    return undefined;
  },
  mount: `window.TAB = CrundiSchedule.mount(document.getElementById('host'), { apiFetch: (u, i) => fetch(u, i), project: () => window.SCPROJ || 'harbour', projects: () => [{ alias: 'harbour', name: 'Harbour', path: '/srv/harbour' }, { alias: 'atlas', name: 'Atlas', path: '/srv/atlas' }], statusLabel: (s) => ({ todo: 'To do', done: 'Done', backlog: 'Backlog', in_progress: 'In progress' })[s] || s, toast() {}, origin: 'https://harbour.example.com' });`,
  ready: `$$('.sch-item').length === 3`,
  refresh: `TAB.load()`,
  open: `click($$('.sch-item .ds-lrow')[0])`, opened: `$('.sch-edit .ds-page__foot') && $('.sch-edit .ds-sect')`,
  type: `.sch-edit .sch-field input`,
  back: `(async () => { TAB.back(); const d = await wait(() => $('.ds-dlg.is-open'), 1000); if (d) { await idle(250); click([...d.querySelectorAll('button')].find((n) => /^Leave$/.test(n.textContent.trim()))); await wait(() => !$('.ds-dlg.is-open')); } })()`,
  closed: `!$('.sch-edit') && $$('.sch-item').length === 3`,
  more: async ({ run, ok, at, w, shot }) => {
    SC.sent.length = 0;
    const phone = w <= 640;
    const MENU = `const pick = async (re) => { const m = await wait(() => $('.ds-menu, .ds-sheet')); await idle(250); const it = $$('.ds-mi, .ds-sheet__row').find((n) => re.test(n.textContent.trim())); if (it) click(it); await idle(300); return !!it; }; const items = async () => { await wait(() => $('.ds-menu, .ds-sheet')); await idle(250); return $$('.ds-mi, .ds-sheet__row').map((n) => n.textContent.trim()); };`;
    let r = await run(`const row = (i) => { const n = $$('.sch-item')[i]; return { name: n.querySelector('.ds-lrow__name').textContent, sub: n.querySelector('.ds-lrow__sub').textContent, rt: (n.querySelector('.ds-lrow__rt') || {}).textContent || '', dot: n.querySelector('.ds-dot').className, off: n.querySelector('.ds-lrow').classList.contains('ds-lrow--off'), sw: n.querySelector('.ds-switch').getAttribute('aria-checked'), tag: !!n.querySelector('.ds-tag') }; };
      return { rows: [0, 1, 2].map(row), title: !!$('.sch-bar .ds-bar__t'), filter: ($('.sch-filter .ds-field__v') || {}).textContent, add: ($('.sch-bar .ds-btn--primary') || {}).textContent };`);
    ok(r.rows && /^Morning review.*Every weekday at 09:00, if 5h usage below 80%$/.test(r.rows[0].name) && r.rows[0].sub === 'Agent · opus · Read the overnight logs' && /Ran 07:05/.test(r.rows[0].rt) && /ds-dot--ok/.test(r.rows[0].dot) && r.rows[0].sw === 'true' && !r.rows[0].off,
      at + 'a row: the dot, its name and when with its conditions, what it does and the prompt\'s first line, when it last ran, its switch', r);
    ok(r.rows && /When called$/.test(r.rows[1].name) && r.rows[1].sub === 'Background chat · one ongoing chat · Look into this alert: {{payload.message}}' && r.rows[1].off && /ds-dot--idle/.test(r.rows[1].dot)
      && r.rows[2].name.endsWith('Once, ' + SC_ONCE.row + ' at 23:00') && r.rows[2].sub === 'Runs npm run build' && !r.rows.some((x) => x.tag),
      at + 'the background chat has its line; an off one is grey; once says its day; no project tag for one project', r);
    ok(r.title === phone && r.filter === 'Harbour' && /Add/.test(r.add || ''), at + 'the bar: the project filter and Add' + (phone ? ', and the tab\'s name on the phone' : ''), r);
    r = await run(MENU + `click($('.sch-filter')); const ok1 = await pick(/^All projects$/); await wait(() => $$('.sch-item').length === 4); const o = { ok1, tags: $$('.sch-item .ds-tag').map((n) => n.textContent), sub: $$('.sch-item .ds-lrow__sub')[3].innerText }; click($('.sch-filter')); o.ok2 = await pick(/^Harbour$/); await wait(() => $$('.sch-item').length === 3); o.back = $$('.sch-item').length; return o;`);
    ok(r.ok1 && same(r.tags, phone ? [] : ['Harbour', 'Harbour', 'Harbour', 'Atlas']) && r.sub === (phone ? 'Atlas · ' : '') + 'Starts or stops web' && r.ok2 && r.back === 3, at + 'All projects shows each one\'s project by its name; back to this project', r);
    r = await run(`click($$('.sch-item .ds-switch')[2]); await idle(400); await settle(); return { on: $$('.sch-item .ds-switch')[2].getAttribute('aria-checked'), dot: $$('.sch-item .ds-dot')[2].className };`);
    ok(SC.sent.some((b) => b.action === 'enable' && b.id === 's3' && b.enabled === true) && r.on === 'true' && /ds-dot--ok/.test(r.dot), at + 'the switch turns it on', [SC.sent, r]);
    r = await run(MENU + `click($$('.sch-item .sch-more')[1]); const a = await items(); key('Escape'); await idle(300); click($$('.sch-item .sch-more')[0]); const b = await items(); const o = { a, b }; await pick(/^Delete$/); const d = await wait(() => $('.ds-dlg.is-open')); o.asked = d && d.textContent; o.first = document.activeElement && document.activeElement.textContent; await idle(250); click([...d.querySelectorAll('button')].find((n) => /^Delete$/.test(n.textContent.trim()))); await wait(() => !$('.ds-dlg.is-open')); await idle(300); return o;`);
    ok(r.a && same(r.a.map((t) => t.replace(/\s+/g, ' ')), ['Edit', 'Copy the address', 'Delete']) && same(r.b, ['Edit', 'Delete']) && /Delete “Morning review”\?/.test(r.asked || '') && r.first === 'Cancel', at + '"…": Edit, Copy the address when called, Delete last, which asks first', r);
    ok(SC.sent.some((b) => b.action === 'delete' && b.id === 's1'), at + 'Delete sends the delete', SC.sent.map((b) => b.action));
    // A new one: the checks before saving, then Save.
    SC.sent.length = 0;
    r = await run(`click($('.sch-bar .ds-btn--primary')); await wait(() => $('.sch-edit .ds-page__foot')); await idle(200); const save = () => click($('.sch-edit .ds-page__foot .ds-btn--primary'));
      const o = { crumb: ($('.sch-edit .ds-crumbs__cur') || {}).textContent, segs: $$('.sch-edit .ds-seg').map((g) => g.getAttribute('aria-label')), native: document.querySelectorAll('.sch-edit input[type=date], .sch-edit input[type=time], .sch-edit select').length, days: $$('.sch-days [aria-checked=true]').length, time: ($('.sch-edit .ds-field--time .ds-field__v') || {}).textContent, on: ($('.sch-edit .ds-set .ds-switch') || {}).getAttribute && $('.sch-edit .ds-set .ds-switch').getAttribute('aria-checked') };
      save(); await idle(200); o.errs = $$('.sch-edit .ds-dlg__err').map((n) => n.textContent); o.focus = document.activeElement && document.activeElement.getAttribute('data-k');
      const nm = $('.sch-edit .sch-field input'); put(nm, 'Weekly tidy'); o.crumb2 = $('.sch-edit .ds-crumbs__cur').textContent; o.errs2 = $$('.sch-edit .ds-dlg__err').map((n) => n.textContent);
      click($$('.sch-days .ds-seg__item')[5]); click($$('.sch-days .ds-seg__item')[6]);
      put($('.sch-edit textarea'), 'Tidy the branches'); save(); await wait(() => !$('.sch-edit')); await idle(200); o.closed = !$('.sch-edit'); return o;`);
    const add = SC.sent.find((b) => b.action === 'add');
    ok(r.crumb === 'New schedule' && same(r.segs, ['When', 'Days', 'Does', 'Agent', 'Mode', 'Session']) && r.native === 0 && r.days === 7 && r.time === '09:00' && r.on === 'true', at + 'a new one: a page with When, the days, the shared time picker, Does and On', r);
    ok(same(r.errs, ['Give the schedule a name', 'The agent needs a prompt']) && r.focus === 'name' && r.crumb2 === 'Weekly tidy' && same(r.errs2, ['The agent needs a prompt']), at + 'Save checks first: the reasons under their fields, the first one focused; typing clears it', r);
    ok(r.closed && add && add.schedule.name === 'Weekly tidy' && same(add.schedule.when.days, [1, 2, 3, 4, 5]) && add.schedule.when.mode === 'recurring' && add.schedule.action.prompt === 'Tidy the branches' && add.schedule.enabled === true && 'tz' in add.schedule, at + 'Save sends it, with its zone, and goes back to the list', add);
    // When called: only the actions a webhook can do; saved, it stays open with its address hidden, an eye and Copy.
    SC.sent.length = 0;
    r = await run(MENU + `click($('.sch-bar .ds-btn--primary')); await wait(() => $('.sch-edit .ds-page__foot')); put($('.sch-edit .sch-field input'), 'Alerts'); click($$('.sch-edit [aria-label=When] .ds-seg__item').find((n) => /When called/.test(n.textContent))); await idle(100);
      const o = { does: $$('.sch-edit [aria-label=Does] .ds-seg__item').map((n) => n.textContent + (n.getAttribute('aria-checked') === 'true' ? '*' : '')), before: ($$('.sch-edit .sch-hint').find((n) => /address is made/.test(n.textContent)) || {}).textContent };
      put($('.sch-edit textarea'), 'Look into it'); click($('.sch-edit .ds-page__foot .ds-btn--primary')); await wait(() => $('.sch-edit .ds-alert--done')); await idle(200);
      const addr = $$('.sch-edit .sch-copy input')[0]; o.said = ($('.sch-edit .ds-alert--done') || {}).textContent; o.ref = ($('.sch-refusal') || {}).textContent;
      if (!addr) { TAB.back(); await idle(300); const d = $('.ds-dlg.is-open'); if (d) click([...d.querySelectorAll('button')].find((n) => /^Leave$/.test(n.textContent.trim()))); await idle(300); return o; } o.type = addr && addr.type; o.value = addr && addr.value; o.eye = !!$('.sch-edit .sch-copy .ds-field__eye'); o.copy = !!$('.sch-edit .sch-copy__b');
      click($('.sch-edit .sch-copy .ds-field__eye')); o.shown = addr.type; o.crumb = $('.sch-edit .ds-crumbs__cur').textContent;
      TAB.back(); await idle(300); o.left = !$('.sch-edit') && !$('.ds-dlg.is-open'); return o;`);
    ok(r.does && same(r.does, ['Chat*', 'Service']) && /made when you save/.test(r.before || ''), at + 'When called offers only a chat or a service, and says its address comes with the save', r);
    ok(r.said === 'Saved. Its address is below.' && r.type === 'password' && r.value === 'https://harbour.example.com/api/schedule-hook/s10?key=newkey9' && r.eye && r.copy && r.shown === 'text' && r.left, at + 'saved, it stays open: its address hidden, with an eye and Copy; nothing unsaved, Back leaves at once', r);
    // One ongoing chat: "Start a new one" starts it when saved.
    SC.sent.length = 0;
    r = await run(`click($$('.sch-item .ds-lrow').find((n) => /Grafana/.test(n.textContent))); await wait(() => $('.sch-edit .ds-page__foot')); await idle(200); const conv = () => ($('.sch-edit .sch-conv') || {}).textContent; const o = { a: conv() };
      click($$('.sch-edit .sch-conv .ds-btn')[0]); o.b = conv(); click($('.sch-edit .ds-page__foot .ds-btn--primary')); await wait(() => !$('.sch-edit')); await idle(200); o.closed = !$('.sch-edit'); return o;`);
    ok(/Comes back to a1b2c3d4…/.test(r.a || '') && /A new conversation starts when you save/.test(r.b || '') && r.closed && same(SC.sent.map((b) => b.action), ['update', 'provisionChat']), at + '"Start a new one" says it starts when you save, and does so then', [r, SC.sent.map((b) => b.action)]);
    // Once: the shared date picker; a condition added and taken away; Back asks when something changed.
    r = await run(MENU + `click($$('.sch-item .ds-lrow').find((n) => /Nightly/.test(n.textContent))); await wait(() => $('.sch-edit .ds-page__foot')); await idle(200); const o = { date: ($('.sch-edit .ds-field--date .ds-field__v') || {}).textContent, cmd: ($$('.sch-edit .sch-field input').find((n) => n.value === 'npm run build') || {}).value };
      click($('.sch-edit [data-k=addcond]')); o.items = await items(); await pick(/card/); await wait(() => $('.sch-cond')); await idle(300); o.cond = $('.sch-cond').textContent; click($('.sch-cond__x')); await idle(100); o.none = !$('.sch-cond');
      click($$('.sch-edit [aria-label=When] .ds-seg__item')[1]); await idle(100); TAB.back(); const d = await wait(() => $('.ds-dlg.is-open'), 1500); o.asked = d && d.textContent; await idle(250); click([...d.querySelectorAll('button')].find((n) => /^Leave$/.test(n.textContent.trim()))); await wait(() => !$('.ds-dlg.is-open')); await idle(200); o.left = !$('.sch-edit'); return o;`);
    ok(r.date === SC_ONCE.full && r.cmd === 'npm run build' && same(r.items, ['5h usage', 'Weekly usage', 'Open terminals', 'A card’s status']) && /Card.*Pick a card.*is.*Backlog/.test(r.cond || '') && r.none, at + 'once shows its day in the shared picker; a condition is a row with Remove', r);
    ok(/Leave this page\?/.test(r.asked || '') && r.left, at + 'Back with something changed asks first, then leaves', r);
    // UAT 7c, F12: what a schedule was set to and is no longer there is shown as that, and Save asks for another.
    // (After a step that asks the server, settle(): the answer is waited for, not a fixed 250 to 400 ms. 9eb48e45726df8d5.)
    const GO = `const openRow = async (re) => { click($$('.sch-item .ds-lrow').find((n) => re.test(n.textContent))); await wait(() => $('.sch-edit .ds-page__foot')); await idle(250); await settle(); }; const save = async () => { click($('.sch-edit .ds-page__foot .ds-btn--primary')); await idle(250); await settle(); }; const errs = () => $$('.sch-edit .ds-dlg__err').map((n) => n.textContent); const leaveIt = async () => { TAB.back(); const d = await wait(() => $('.ds-dlg.is-open'), 600); if (d) { await idle(250); click([...d.querySelectorAll('button')].find((n) => /^Leave$/.test(n.textContent.trim()))); } await wait(() => !$('.sch-edit')); await idle(200); };`;
    SC.list.push({ id: 'd1', name: 'Dead ends', project: 'harbour', enabled: true, conditions: [{ type: 'kanban', taskId: 'nope', todoId: '', status: 'todo' }], when: { mode: 'recurring', time: '09:00', days: [1] }, action: { kind: 'service', serviceKey: 'harbour:old', op: 'start' } },
      { id: 'd2', name: 'Long past', project: 'harbour', enabled: true, conditions: [{ type: 'terminals', op: 'below', value: 3 }], when: { mode: 'once', date: '2024-02-03', time: '23:00', days: [] }, action: { kind: 'command', command: 'ls' } });
    SC.sent.length = 0;
    r = await run(GO + `await TAB.load(); await idle(200); await openRow(/Dead ends/); const o = { sv: ($('.sch-edit [data-k=service] .ds-field__v') || {}).textContent, card: ($('.sch-edit [data-k=c0task] .ds-field__v') || {}).textContent }; await save(); o.errs = errs(); o.open = !!$('.sch-edit'); return o;`);
    await shot('gone');
    ok(r.sv === 'No longer there' && r.card === 'No longer there' && r.open && same(r.errs, ['This card is no longer there: pick another', 'This service is no longer there: pick another']) && !SC.sent.length, at + 'a deleted service and card are shown as no longer there, and Save asks for another', { r, sent: SC.sent });
    r = await run(GO + MENU + `click($('.sch-edit [data-k=service]')); await pick(/^web$/); await idle(100); click($('.sch-edit [data-k=c0task]')); await pick(/Ship 1\\.23/); await idle(100); await save(); await wait(() => !$('.sch-edit'), 2000); await idle(200); return { open: !!$('.sch-edit') };`);
    ok(!r.open && SC.sent[0] && SC.sent[0].schedule.action.serviceKey === 'harbour:web' && SC.sent[0].schedule.conditions[0].taskId === 't1', at + 'others chosen, it saves them', { r, sent: SC.sent });
    // Another project: its conditions stay, the card said to be no longer there; the project back, the card is there again.
    SC.list.push({ id: 'd3', name: 'Follows', project: 'harbour', enabled: true, conditions: [{ type: 'kanban', taskId: 't1', todoId: 'd1', status: 'done' }], when: { mode: 'recurring', time: '09:00', days: [1] }, action: { kind: 'command', command: 'ls' } });
    r = await run(GO + MENU + `await TAB.load(); await idle(200); await openRow(/Follows/); const v = (k) => ($('.sch-edit [data-k=' + k + '] .ds-field__v') || {}).textContent; const proj = () => $$('.sch-edit .sch-field .ds-field').find((n) => /^(Harbour|Atlas)$/.test((n.querySelector('.ds-field__v') || {}).textContent)); const o = { was: [v('c0task'), v('c0todo')] };
      click(proj()); await pick(/^Atlas$/); await idle(300); await settle(); o.other = v('c0task'); await save(); o.errs = errs(); click(proj()); await pick(/^Harbour$/); await idle(300); await settle(); o.again = [v('c0task'), v('c0todo')]; await leaveIt(); return o;`);
    ok(same(r.was, ['Ship 1.23', 'Notes']) && r.other === 'No longer there' && same(r.errs, ['This card is no longer there: pick another']) && same(r.again, ['Ship 1.23', 'Notes']), at + 'another project keeps the conditions, the card marked as no longer there', r);
    SC.list.pop();
    // A time gone by, an emptied number; the board that does not load.
    SC.sent.length = 0; SC.board = { status: 500, ok: false, error: 'No board' };
    r = await run(GO + MENU + `const row = $$('.sch-item').find((n) => /Long past/.test(n.textContent)); const o = { row: row.textContent, dot: row.querySelector('.ds-dot').className }; await openRow(/Long past/); put($('.sch-edit [data-k=c0v]'), ''); await save(); o.errs = errs();
      click($('.sch-edit [data-k=addcond]')); await pick(/card/); await wait(() => $$('.sch-cond').length === 2); await idle(300); o.board = $$('.sch-cond')[1].textContent; o.retry = !!$$('.sch-cond')[1].querySelector('.ds-btn'); return o;`);
    SC.board = null;
    const rb = await run(GO + `click($$('.sch-cond')[1].querySelector('.ds-btn')); await idle(400); const o = { board: $$('.sch-cond')[1].textContent }; await leaveIt(); return o;`);
    ok(/Once, Sat 3 Feb 2024 at 23:00, past/.test(r.row) && !/ds-dot--ok/.test(r.dot) && same(r.errs, ['That is past: pick a later time', 'Give a number']) && !SC.sent.length, at + 'a time gone by is said, in the list and on Save; an emptied number is asked for', { r, sent: SC.sent });
    ok(/The board did not load/.test(r.board) && r.retry && /Pick a card/.test(rb.board), at + 'a board that does not load says so, with Retry', { r, rb });
    // The switch keeps the focus and has the task's name; another project that does not load leaves no old rows.
    r = await run(`const sw = () => $$('.sch-item').find((n) => /Morning review/.test(n.textContent)).querySelector('.ds-switch'); const o = { name: sw().getAttribute('aria-label') }; sw().focus(); click(sw()); await idle(400); await settle(); o.kept = document.activeElement === sw(); o.now = sw().getAttribute('aria-label'); click(sw()); await idle(400); await settle(); return o;`);
    ok(r.name === 'Morning review: on, switch off' && r.kept && r.now === 'Morning review: off, switch on', at + 'a switch says whose it is and keeps the focus', r);
    SC.no = { status: 500, ok: false, error: 'The disk is gone' };
    r = await run(`const p0 = window.SCPROJ; window.SCPROJ = 'atlas'; await TAB.load(); await idle(200); const o = { words: $('.sch-list').textContent, rows: $$('.sch-item').length }; return o;`);
    SC.no = { status: 404, ok: false, error: 'Not found' };
    const old = await run(`await TAB.load(); await idle(200); return { words: $('.sch-list').textContent };`);
    SC.no = null;
    await run(`window.SCPROJ = ''; await TAB.load(); await idle(200); return 1;`);
    ok(/Could not load the schedules: The disk is gone/.test(r.words) && r.rows === 0 && old.words === 'This server does not support schedulesUpdate the server to use it.', at + 'another project that does not load shows why and none of the old rows; a server without them says so', { r, old });
    SC.list = null;
  },
});

// Media (3.3): app/vendor/crundi-media.js's tab on nine files over two projects, its viewer, the dialog and an idea's strip.
const MD = { sent: [], list: null, empty: false, fail: false };
const mdList = () => [
  { id: 'm1', originalName: 'harbour-deck.png', kind: 'image', ext: '.png', size: 245760, project: 'harbour', projectName: 'Harbour', path: '/srv/media/m1.png', link: { type: 'task', taskId: 't1' }, linkStatus: 'alive', linkLabel: 'Ship 1.23' },
  { id: 'm2', originalName: 'whiteboard.jpg', kind: 'image', ext: '.jpg', size: 1887436, project: 'harbour', projectName: 'Harbour', path: '/srv/media/m2.jpg', link: { type: 'node', nodeId: 'n1' }, linkStatus: 'alive', linkLabel: 'Offline mode' },
  { id: 'm3', originalName: 'demo.mp4', kind: 'video', ext: '.mp4', size: 12582912, project: 'harbour', projectName: 'Harbour', path: '/srv/media/m3.mp4', link: null, linkStatus: 'none' },
  { id: 'm4', originalName: 'standup.m4a', kind: 'audio', ext: '.m4a', size: 1048576, project: 'harbour', projectName: 'Harbour', path: '/srv/media/m4.m4a', link: null, linkStatus: 'none' },
  { id: 'm5', originalName: 'spec.pdf', kind: 'pdf', ext: '.pdf', size: 524288, project: 'harbour', projectName: 'Harbour', path: '/srv/media/m5.pdf', link: { type: 'todo', taskId: 't1', todoId: 'd9' }, linkStatus: 'deleted', linkLabel: null },
  { id: 'm6', originalName: 'build-logs.zip', kind: 'other', ext: '.zip', size: 2048, project: 'harbour', projectName: 'Harbour', path: '/srv/media/m6.zip', link: null, linkStatus: 'none' },
  { id: 'm7', originalName: 'a-rather-long-screenshot-name-from-the-phone-2026-12-22.png', kind: 'image', ext: '.png', size: 98304, project: 'harbour', projectName: 'Harbour', path: '/srv/media/m7.png', link: null, linkStatus: 'none' },
  { id: 'm8', originalName: 'shelf.png', kind: 'image', ext: '.png', size: 4096, project: null, projectName: null, path: '/srv/media/m8.png', link: null, linkStatus: 'none' },
  { id: 'a1', originalName: 'atlas-map.png', kind: 'image', ext: '.png', size: 65536, project: 'atlas', projectName: 'Atlas', path: '/srv/media/a1.png', link: null, linkStatus: 'none' },
];
const MD_MOUNT = `
  const SVG = (n) => 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="#24262b"/><circle cx="' + (120 + n * 40) + '" cy="200" r="90" fill="#4a4e57"/></svg>');
  window.MDO = { jumped: [], changed: 0 };
  window.MD_OPTS = { apiFetch: (u, i) => fetch(u, i), project: () => window.PROJ || 'harbour', projects: () => [{ alias: 'harbour', name: 'Harbour' }, { alias: 'atlas', name: 'Atlas' }],
    rawUrl: (id, dl) => (/^m[1278]$|^a1$/.test(id) && !dl ? SVG(parseInt(id.slice(1), 10) || 0) : '/raw/' + id), toast() {}, jump: (it) => MDO.jumped.push(it.id), changed: () => { MDO.changed++; } };
  CrundiMedia.setup({ rawUrl: MD_OPTS.rawUrl });`;
TABS.push({
  name: 'Media', css: ['chat-log.css', 'media.css'], scripts: ['crundi-widgets.js', 'crundi-media.js'],
  api: async (m, p, body, qs) => {
    if (!MD.list) MD.list = mdList();
    if (p === '/api/media/list') {
      if (MD.old) return undefined;
      if (MD.fail) return { ok: false, error: 'The disk is not there' };
      if (MD.empty) return { ok: true, items: [] };
      const pr = qs.get('project'), lt = qs.get('linkType');
      return { ok: true, items: MD.list.filter((x) => (!pr || x.project === pr || (qs.get('includeGeneral') && !x.project)) && (!lt || (x.link && x.link.type === lt && (!qs.get('nodeId') || x.link.nodeId === qs.get('nodeId')) && (!qs.get('taskId') || x.link.taskId === qs.get('taskId'))))) };
    }
    if (p === '/api/media/upload') { MD.sent.push({ upload: body.name, project: body.project || null, link: body.link || null }); await new Promise((r) => setTimeout(r, 250)); return body.name === 'broken.txt' ? { ok: false, error: 'Too large' } : { ok: true }; }
    if (p === '/api/media/delete') { MD.sent.push({ del: body.id }); MD.list = MD.list.filter((x) => x.id !== body.id); return { ok: true }; }
    return undefined;
  },
  mount: MD_MOUNT + `window.TAB = CrundiMedia.mount(document.getElementById('host'), MD_OPTS);`,
  ready: `$$('.md-tile').length === 8`,
  refresh: `TAB.load()`,
  open: `click($('.md-tile .md-tile__pic'))`, opened: `$('#media-lightbox.visible .md-v__img') && $('.md-v__img').complete`,
  back: `TAB.back()`, closed: `!$('.md-v') && !document.querySelector('#media-lightbox.visible')`,
  more: async ({ run, ok, at, w, shot }) => {
    MD.sent.length = 0;
    const narrow = w < 560, phone = w <= 640;
    const MENU = `const items = async () => { await wait(() => $('.ds-menu, .ds-sheet')); await idle(250); return $$('.ds-mi, .ds-sheet__row').map((n) => n.textContent.trim() + (n.getAttribute('aria-disabled') === 'true' ? ' (off)' : '')); }; const pick = async (re) => { await wait(() => $('.ds-menu, .ds-sheet')); await idle(250); const it = $$('.ds-mi, .ds-sheet__row').find((n) => re.test(n.textContent.trim())); if (it) click(it); await idle(300); return !!it; };`;
    // The bar and the tiles.
    let r = await run(`const box = (n) => { const b = n.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height), Math.round(b.top)]; };
      const tiles = $$('.md-tile'), pics = tiles.map((t) => box(t.querySelector('.md-tile__pic')));
      return { kinds: $$('.md-kseg .ds-seg__item').map((n) => n.textContent), sel: ($('.md-ksel .ds-field__v') || {}).textContent || '', scope: $$('.md-scope .ds-seg__item').map((n) => n.textContent),
        title: !!$('.md-bar .ds-bar__t'), fits: (() => { const b = $('.md-bar').getBoundingClientRect(), u = $('.md-up').getBoundingClientRect(); return u.right <= b.right - 8 && $('.md-bar').scrollWidth <= $('.md-bar').clientWidth; })(), primary: $$('.ds-btn--primary').map((n) => n.getAttribute('title') || n.textContent.trim()), more: !!$('.md-more'),
        pics, perRow: pics.filter((p) => p[2] === pics[0][2]).length, gap: tiles.length > 1 ? Math.round(tiles[1].getBoundingClientRect().left - tiles[0].getBoundingClientRect().right) : 0,
        name: tiles[0].querySelector('.md-tile__n').textContent, size: tiles[0].querySelector('.md-tile__s').textContent, sizeFont: getComputedStyle(tiles[0].querySelector('.md-tile__s .ds-mono')).fontFamily,
        nameFs: getComputedStyle(tiles[0].querySelector('.md-tile__n')).fontSize, sizeFs: getComputedStyle(tiles[0].querySelector('.md-tile__s')).fontSize,
        glyph: tiles[2].querySelector('.md-face').textContent, buttons: tiles[0].querySelectorAll('button').length, img: !!tiles[0].querySelector('img.md-tile__img') };`);
    ok((narrow ? r.kinds.length === 0 && r.sel === 'All' : same(r.kinds, ['All', 'Pictures', 'Videos', 'Audio', 'Files'])) && (w < 760 ? r.scope.length === 0 : same(r.scope, ['This project', 'All'])) && r.fits,
      at + 'the bar: the kinds as a segment' + (narrow ? ', a select under 560' : '') + ', This project and All' + (w < 760 ? ' in "…"' : '') + ', all of it inside the bar', r);
    ok(r.title === phone && same(r.primary, ['Upload']) && r.more, at + 'Upload is the one primary; the tab\'s name only on the phone', r);
    ok(r.pics.every((p) => Math.abs(p[0] - p[1]) <= 1) && (narrow ? r.perRow === 3 && r.gap === 8 : r.pics[0][0] >= 160), at + 'square tiles, ' + (narrow ? 'three across, 8 apart' : '160 or more'), r);
    ok(r.name === 'harbour-deck.png' && r.size === '240 KB' && /mono/i.test(r.sizeFont) && r.nameFs === '12.5px' && r.sizeFs === '12px' && r.glyph === 'mp4' && r.img && r.buttons === 2,
      at + 'a tile: the picture (or the kind and its extension), the name 12.5, the size 12 mono, no buttons but itself and "…"', r);
    // Kinds.
    r = await run(MENU + `const k = async (v, label) => { if ($('.md-kseg')) click($$('.md-kseg .ds-seg__item').find((n) => n.textContent === label)); else { click($('.md-ksel')); await pick(new RegExp('^' + label + '$')); } await idle(150); return $$('.md-tile .md-tile__n').map((n) => n.textContent); };
      const o = { pics: await k('image', 'Pictures'), vids: await k('video', 'Videos'), aud: await k('audio', 'Audio'), files: await k('files', 'Files') }; await k('all', 'All'); o.all = $$('.md-tile').length; return o;`);
    ok(r.pics && r.pics.length === 4 && same(r.vids, ['demo.mp4']) && same(r.aud, ['standup.m4a']) && same(r.files, ['spec.pdf', 'build-logs.zip']) && r.all === 8, at + 'the kinds: Pictures, Videos, Audio, Files (a PDF and the rest)', r);
    // Search, and its words kept through a refresh.
    r = await run(`const s = $('.md-bar .ds-search'); if (s.querySelector('.ds-search__open').getClientRects().length) click(s.querySelector('.ds-search__open')); const i = s.querySelector('input'); i.focus(); put(i, 'zebra'); await idle(100);
      const o = { none: ($('.md-state .ds-empty') || {}).textContent }; await TAB.load(); await idle(200); o.kept = i.value; o.focus = document.activeElement === i; put(i, 'board'); await idle(100); o.found = $$('.md-tile .md-tile__n').map((n) => n.textContent); put(i, ''); await idle(100); o.back = $$('.md-tile').length; return o;`);
    ok(/Nothing matches “zebra”/.test(r.none || '') && r.kept === 'zebra' && r.focus && same(r.found, ['whiteboard.jpg']) && r.back === 8, at + 'search filters by name, says when nothing matches, and keeps its words and focus through a refresh', r);
    // The tile's menu: Download, Copy path, Go to the card or idea, Delete last; right-click opens the same.
    r = await run(MENU + `click($$('.md-tile .md-tile__more')[0]); const a = await items(); key('Escape'); await idle(300);
      const t2 = $$('.md-tile')[1].querySelector('.md-tile__pic'), b2 = t2.getBoundingClientRect(); t2.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b2.left + 20, clientY: b2.top + 20 })); const b = await items(); key('Escape'); await idle(300);
      click($$('.md-tile .md-tile__more')[4]); const c = await items(); key('Escape'); await idle(300); click($$('.md-tile .md-tile__more')[2]); const d = await items(); key('Escape'); await idle(300);
      click($$('.md-tile .md-tile__more')[0]); await pick(/^Go to the card$/); return { a, b, c, d, jumped: MDO.jumped.slice() };`);
    ok(same(r.a, ['Download', 'Copy path', 'Go to the card', 'Delete']) && same(r.b, ['Download', 'Copy path', 'Go to the idea', 'Delete']) && same(r.d, ['Download', 'Copy path', 'Delete']),
      at + 'a tile\'s "…" and its right-click: Download, Copy path, Go to the card or the idea when linked, Delete last', r);
    ok(r.c && r.c[2] === 'Go to the cardIts subtask was deleted (off)' && same(r.jumped, ['m1']), at + 'a link that is gone is off and says so; Go to the card goes there', r);
    // Delete asks first.
    r = await run(MENU + `click($$('.md-tile .md-tile__more')[5]); await pick(/^Delete$/); const d = await wait(() => $('.ds-dlg.is-open')); const o = { asked: d && d.textContent, first: document.activeElement && document.activeElement.textContent }; await idle(250);
      click([...d.querySelectorAll('button')].find((n) => /^Delete$/.test(n.textContent.trim()))); await wait(() => !$('.ds-dlg.is-open')); await idle(300); return o;`);
    ok(/Delete “build-logs\.zip”\?/.test(r.asked || '') && r.first === 'Cancel' && MD.sent.some((x) => x.del === 'm6'), at + 'Delete asks first (Cancel focused), then deletes', [r, MD.sent]);
    // The viewer: the name, the size, where it is linked, previous and next, zoom.
    r = await run(`click($('.md-tile .md-tile__pic')); await wait(() => $('.md-v__img') && $('.md-v__img').complete && $('.md-v__img').naturalWidth); await idle(150);
      const v = () => ({ name: $('.md-v__n').textContent, size: ($('.md-v__z') || {}).textContent || '', link: ($('.md-v__l') || {}).textContent || '', count: ($('.md-v__c') || {}).textContent || '', pct: ($('.md-v__pct') || {}).textContent || '' });
      const o = { a: v(), dl: !!$('.md-v__dl'), focus: document.activeElement && document.activeElement.className };
      const img = $('.md-v__img'); click($$('.md-v__zoom .ds-ib')[1]); await idle(50); o.zoomed = img.style.transform; o.pct = $('.md-v__pct').textContent; key('0'); await idle(50); o.fit = img.style.transform;
      click($('.md-v__go[aria-label=Next]')); await idle(100); o.b = v(); key('ArrowRight'); await idle(100); o.c = v(); o.video = !!$('.md-v__stage video'); key('ArrowLeft'); await idle(50); key('ArrowLeft'); await idle(50); key('ArrowLeft'); await idle(100); o.last = v();
      o.other = $('.md-v__stage .ds-empty') ? $('.md-v__stage .ds-empty').textContent : ''; return o;`);
    await shot('viewer');
    ok(r.a && r.a.name === 'harbour-deck.png' && r.a.size === '240 KB' && r.a.link === 'Card: Ship 1.23' && (phone || r.a.count === '1 of 7') && r.dl && /md-v__pic/.test(r.focus || ''), at + 'the viewer: name, size, the card it is on, "1 of 7", Download; the picture has the keys', r);
    ok(/scale\(1\.5/.test(r.zoomed || '') && r.a && Math.abs(parseInt(r.pct, 10) - parseInt(r.a.pct, 10) * 1.5) <= 1 && r.fit === '', at + 'zoom in makes it half as large again (' + (r.a && r.a.pct) + ' to ' + r.pct + '), 0 fits it again', r);
    ok(r.b && r.b.name === 'whiteboard.jpg' && r.b.link === 'Idea: Offline mode' && r.c.name === 'demo.mp4' && r.video && r.last.name === 'shelf.png', at + 'Next, and Left and Right, go through what the tab shows; a video plays in it', r);
    r = await run(`key('Escape'); await idle(200); return { open: !!document.querySelector('#media-lightbox.visible'), back: document.activeElement && document.activeElement.className };`);
    ok(!r.open && /md-tile__pic/.test(r.back || ''), at + 'Esc closes the viewer, and focus goes back to the tile', r);
    // A PDF and a file that cannot be shown.
    r = await run(`CrundiMedia.view([{ id: 'm5', kind: 'pdf', originalName: 'spec.pdf', size: 524288 }, { id: 'm6', kind: 'other', originalName: 'build-logs.zip', ext: '.zip', size: 2048 }], 1, {}); await idle(100); const o = { other: ($('.md-v__stage .ds-empty') || {}).textContent, nav: !!$('.md-v__nav') };
      key('ArrowLeft'); await idle(100); o.pdf = ($('.md-v__pdf') || {}).title; CrundiMedia.closeView(); await idle(100); o.shut = !CrundiMedia.viewing(); return o;`);
    ok(/This file cannot be shown here/.test(r.other || '') && /zip, 2\.0 KB/.test(r.other || '') && /Download/.test(r.other || '') && r.pdf === 'spec.pdf' && r.shut, at + 'a PDF plays in the viewer; a file it cannot show says so, with Download', r);
    // Scope: All shows the other project's too, with their project, and says where an upload goes.
    r = await run(MENU + `if ($('.md-scope')) click($$('.md-scope .ds-seg__item')[1]); else { click($('.md-more')); await pick(/^All projects$/); } await wait(() => $$('.md-tile').length === 8); await idle(150);
      return { n: $$('.md-tile').length, atlas: ($$('.md-tile .md-tile__s').map((n) => n.textContent).find((t) => /Atlas/.test(t)) || ''), up: $('.md-up').getAttribute('title') };`);
    ok(r.n === 8 && r.atlas === '64 KB · Atlas' && r.up === 'Upload to Harbour, the open project', at + 'All shows every project\'s, each with its project, and Upload says it goes to the open one', r);
    // Uploading: "Uploading 1 of 2", into the open project, and a failure with Retry.
    MD.sent.length = 0;
    r = await run(`TAB.upload([new File(['a'], 'one.txt'), new File(['b'], 'broken.txt')]); await idle(60); const o = { mid: ($('.md-notice .ds-alert') || {}).textContent };
      await wait(() => $('.md-notice .ds-alert--bad'), 3000); await idle(100); o.fail = ($('.md-notice .ds-alert--bad') || {}).textContent; o.retry = !!$('.md-notice .ds-alert--bad .ds-btn'); return o;`);
    ok(/^Uploading 1 of 2 to Harbour, the open project$/.test(r.mid || '') && /Could not upload broken\.txt: Too large/.test(r.fail || '') && r.retry, at + '"Uploading 1 of 2", saying where it goes; what failed says why, with Retry', r);
    ok(same(MD.sent.map((x) => [x.upload, x.project]), [['one.txt', 'harbour'], ['broken.txt', 'harbour']]), at + 'while All is shown an upload goes to the open project', MD.sent);
    // Dropped files upload too.
    MD.sent.length = 0;
    r = await run(`const dt = new DataTransfer(); dt.items.add(new File(['c'], 'dropped.png', { type: 'image/png' })); const root = $('.md-view');
      root.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt })); await idle(50); const o = { drop: ($('.md-drop') || {}).textContent };
      root.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); await idle(50); o.gone = !$('.md-drop'); await wait(() => !$('.md-notice .ds-alert--info'), 3000); await idle(200);
      if ($('.md-scope')) click($$('.md-scope .ds-seg__item')[0]); else { const c = $('.md-more'); click(c); await wait(() => $('.ds-menu, .ds-sheet')); await idle(250); click($$('.ds-mi, .ds-sheet__row').find((n) => /^This project$/.test(n.textContent.trim()))); } await idle(300); return o;`);
    ok(r.drop === 'Drop to upload to Harbour, the open project' && r.gone && same(MD.sent.map((x) => x.upload), ['dropped.png']), at + 'files dropped on the tab upload, and it says where they go', [r, MD.sent]);
    // UAT 7c, F13: a file goes where it was dropped, also when another project is open by its turn, and Retry sends it there;
    // what failed stays with its project, and can be sent away.
    MD.sent.length = 0;
    r = await run(`click($('.md-notice .ds-alert__x')); TAB.upload([new File(['a'], 'one.txt'), new File(['b'], 'broken.txt')]); await idle(50); TAB.upload([new File(['c'], 'late.txt')]); window.PROJ = 'atlas'; await TAB.load(); TAB.upload([new File(['d'], 'atlas.txt')]);
      await wait(() => !$('.md-notice .ds-alert--info'), 5000); await idle(200); const o = { elsewhere: !!$('.md-notice .ds-alert--bad') }; window.PROJ = 'harbour'; await TAB.load(); await idle(100); const f = $('.md-notice .ds-alert--bad'); o.here = f && f.textContent; window.HELD = f; return o;`);
    const went = MD.sent.map((x) => x.upload + ' ' + x.project);
    MD.sent.length = 0;
    const r4 = await run(`const b = HELD.querySelector('.ds-alert__act'); window.PROJ = 'atlas'; click(b); await wait(() => !$('.md-notice .ds-alert--info'), 5000); await idle(150); window.PROJ = 'harbour'; await TAB.load(); await idle(100); const x = $('.md-notice .ds-alert--bad .ds-alert__x'); const o = { again: !!x }; if (x) click(x); await idle(50); await TAB.load(); o.left = !!$('.md-notice .ds-alert--bad'); return o;`);
    ok(same(went, ['one.txt harbour', 'broken.txt harbour', 'late.txt harbour', 'atlas.txt atlas']) && !r.elsewhere && /Could not upload broken\.txt/.test(r.here || '') && same(MD.sent.map((x) => x.upload + ' ' + x.project), ['broken.txt harbour']) && r4.again && !r4.left,
      at + 'a file goes to the project it was dropped on, and Retry too; the failure stays with that project and can be dismissed', { r, went, r4, sent: MD.sent });
    // A sound opens in the chat's own card, and the picture has no ring round it when it opens.
    r = await run(`CrundiWidgets.configure({ apiFetch: (u, i) => fetch(u, i), mediaUrl: (u) => u + '?token=x' }); CrundiMedia.view([{ id: 'm4', kind: 'audio', originalName: 'standup.m4a', size: 1048576 }], 0, {}); await idle(300); const o = { card: !!$('.md-v .cc-snd'), name: ($('.md-v .cc-snd__t') || {}).textContent, own: !!document.querySelector('.md-v audio[controls]'), src: document.querySelector('.md-v audio').getAttribute('src') }; return o;`);
    await shot('sound');
    const r5 = await run(`CrundiMedia.closeView(); key('Tab'); click($('.md-tile .md-tile__pic')); await wait(() => $('.md-v__img')); await idle(150); const o = { ring: getComputedStyle($('.md-v__pic')).outlineStyle, focus: document.activeElement === $('.md-v__pic') }; CrundiMedia.closeView(); return o;`);
    ok(r.card && r.name === 'standup.m4a' && !r.own && r.src === '/api/media/raw/m4?token=x' && r5.ring === 'none' && r5.focus, at + 'a sound opens in the sound card; a picture opens with the keys and no ring', { r, r5 });
    // A server without media.
    MD.old = true;
    r = await run(`const h = document.createElement('div'); h.style.cssText = 'position:fixed;inset:0;z-index:5'; document.body.appendChild(h); const v = CrundiMedia.mount(h, Object.assign({}, MD_OPTS)); await idle(300); const o = { t: h.querySelector('.md-state').textContent }; v.destroy(); h.remove(); return o;`);
    MD.old = false;
    ok(r.t === 'This server does not support mediaUpdate the server to use it.', at + 'a server without media says so', r);
    // Failed and empty.
    MD.fail = true;
    r = await run(`await TAB.load(); await idle(200); const o = { fail: ($('.md-notice .ds-alert--bad') || {}).textContent, tiles: $$('.md-tile').length }; return o;`);
    MD.fail = false; MD.empty = true;
    const r2 = await run(`await TAB.load(); await idle(200); return { empty: ($('.md-state .ds-empty') || {}).textContent, tiles: $$('.md-tile').length };`);
    MD.empty = false;
    await run(`await TAB.load(); await wait(() => $$('.md-tile').length === 7); return 1;`);
    ok(/Could not refresh the media: The disk is not there/.test(r.fail || '') && /Retry/.test(r.fail || '') && r.tiles === 7 && /No media in this project yet/.test(r2.empty || '') && /Upload/.test(r2.empty || '') && r2.tiles === 0,
      at + 'a failed refresh says why with Retry and keeps the tiles; none says so, with Upload', [r, r2]);
    // One idea's media alone, in a dialog: no kinds or scope, and Upload attaches there.
    MD.sent.length = 0;
    r = await run(`const d = CrundiMedia.dialog('Idea media', Object.assign({}, MD_OPTS, { state: { scope: 'project', kind: 'all', linkFilter: { type: 'node', nodeId: 'n1' }, uploadLink: { type: 'node', nodeId: 'n1' } } })); await wait(() => $('.md-dlg.is-open .md-tile')); await idle(250);
      const o = { title: $('.md-dlg .ds-dlg__t').textContent, tiles: $$('.md-dlg .md-tile .md-tile__n').map((n) => n.textContent), kinds: !!$('.md-dlg .md-kseg, .md-dlg .md-ksel'), more: !!$('.md-dlg .md-more'), id: $('.md-dlg').id };
      d.tab.upload([new File(['d'], 'sketch.png')]); await wait(() => !$('.md-dlg .md-notice .ds-alert'), 3000); await idle(100); key('Escape'); await idle(400); o.gone = !document.querySelector('.md-dlg') && !document.querySelector('.ds-scrim.is-open'); return o;`);
    ok(r.title === 'Idea media' && same(r.tiles, ['whiteboard.jpg']) && !r.kinds && !r.more && r.id === 'media-modal' && r.gone, at + 'one idea\'s media alone in a dialog, without the kinds or the scope; Esc closes it', r);
    ok(same(MD.sent, [{ upload: 'sketch.png', project: null, link: { type: 'node', nodeId: 'n1' } }]), at + 'its Upload attaches to the idea', MD.sent);
    // An idea's strip: 56 squares, then Attach; the same answer again writes nothing.
    r = await run(`const h = document.createElement('div'); h.style.width = '300px'; document.body.appendChild(h); const got = []; const s = CrundiMedia.strip(h, { project: 'harbour', link: { type: 'node', nodeId: 'n1' }, apiFetch: (u, i) => fetch(u, i), onOpen: (items, i) => got.push([items.length, i]), onAttach: () => got.push('attach') });
      await wait(() => h.querySelector('.md-strip__t')); await idle(100); const t = h.querySelector('.md-strip__t').getBoundingClientRect(); const o = { n: h.querySelectorAll('.md-strip__t').length, sq: [Math.round(t.width), Math.round(t.height)], last: h.querySelector('.md-strip').lastElementChild.textContent };
      const x = await watched(async () => { await s.reload(); await s.reload(); }); o.writes = x.n; h.querySelector('.md-strip__t').click(); h.querySelector('.md-strip__add').click(); o.got = got; s.destroy(); h.remove(); return o;`);
    ok(r.n === 1 && same(r.sq, [56, 56]) && r.last === 'Attach' && r.writes === 0 && same(r.got, [[1, 0], 'attach']), at + 'an idea\'s strip: 56 squares, Attach at the end; a reload of the same writes nothing', r);
    MD.list = null;
  },
});

// The Widgets tab's Checks (3.4): crundi-widgets.js's shotsNode on three pictures, opened large in the media viewer.
const WG_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect width="480" height="300" fill="#202227"/><rect x="40" y="40" width="400" height="60" rx="8" fill="#3a3d45"/></svg>';
TABS.push({
  name: 'Widgets checks', css: ['widgets.css', 'media.css'], scripts: ['crundi-widgets.js', 'crundi-media.js'],
  api: (m, p) => (p === '/api/widgets/renders' ? { ok: true, renders: { at: 1, shots: [{ frame: 'card', state: 'live' }, { frame: 'card', state: 'empty' }, { frame: 'pane', state: 'live' }] } } : undefined),
  mount: `const svg = ${JSON.stringify(WG_SVG)};
    CrundiWidgets.configure({ apiFetch: (u, i) => /render-image/.test(u) ? Promise.resolve(new Response(new Blob([svg], { type: 'image/svg+xml' }))) : fetch(u, i) });
    const host = document.getElementById('host'), side = document.createElement('div'); side.className = 'wf-tab__side'; host.appendChild(side); const card = document.createElement('div'); card.className = 'ds-card'; side.appendChild(card);
    card.appendChild(CrundiWidgets.shotsNode('harbour', 'w1'));
    window.TAB = { back() { if (CrundiMedia.viewing()) { CrundiMedia.closeView(); return true; } return false; } };`,
  ready: `$$('.wf-shot__i').length === 3 && $$('.wf-shot__i').every((n) => n.complete && n.naturalWidth)`,
  open: `click($$('.wf-shot')[1])`, opened: `$('#media-lightbox.visible .md-v__img') && $('.md-v__img').complete`,
  back: `TAB.back()`, closed: `!$('.md-v')`,
  wide: '.wf-shots',                         // the row of pictures scrolls sideways, as it always has
  more: async ({ run, ok, at, w }) => {
    const phone = w <= 640;
    let r = await run(`const s = $$('.wf-shot'), i = s[0].querySelector('.wf-shot__i'), t = s[0].querySelector('.wf-shot__t'), cs = getComputedStyle(t);
      return { words: s.map((n) => n.textContent), h: Math.round(i.getBoundingClientRect().height), mono: /mono/i.test(cs.fontFamily), fs: cs.fontSize, styles: !!document.querySelector('style#wg-styles') && /wg-shot/.test(document.getElementById('wg-styles').textContent) };`);
    ok(same(r.words, ['card', 'card · empty', 'pane']) && r.h === (phone ? 180 : 150) && r.mono && r.fs === '12px' && !r.styles, at + 'the Checks: each picture ' + (phone ? 180 : 150) + ' high, its frame and state under it in mono 12, on wf- classes (no injected wg-shot)', r);
    r = await run(`click($$('.wf-shot')[1]); await wait(() => $('.md-v__img') && $('.md-v__img').complete); await idle(100); const o = { name: $('.md-v__n').textContent, count: document.querySelector('.md-v__c').textContent, zoom: $$('.md-v__zoom .ds-ib').length, dl: !!$('.md-v__dl') };
      click($('.md-v__go[aria-label=Next]')); await idle(100); o.next = $('.md-v__n').textContent; key('Escape'); await idle(200); o.shut = !CrundiMedia.viewing(); return o;`);
    ok(r.name === 'card · empty' && r.count === '2 of 3' && r.zoom === 2 && r.dl && r.next === 'pane' && r.shut, at + 'a check opens large in the media viewer, with zoom, previous and next through the check\'s pictures', r);
  },
});


// ─── PC builder 1: Services (app/vendor/crundi-services.js), on fixtures ───
const SV_HIST = (a, b) => Array.from({ length: 30 }, (_, i) => a + (b - a) * (i / 29));
const SV = {
  services: [
    { key: 'harbour:web', name: 'web', alias: 'harbour', command: 'npm run dev -- --port 4310', projectPath: '/srv/harbour', status: 'running', pid: 4242, memory: 251658240, cpuPct: 12.5, uptime: '2h 3m', tunnelPort: 4310, tunnelEnabled: false, tunnelStatus: null, tunnelUrl: null, byCollaborator: false },
    { key: 'harbour:api', name: 'api', alias: 'harbour', command: 'docker compose up', projectPath: '/srv/harbour', status: 'running', pid: 4300, memory: 734003200, cpuPct: 91, uptime: '15m', tunnelPort: 4320, tunnelEnabled: true, tunnelStatus: 'active', tunnelUrl: 'https://quiet-lake-1234.trycloudflare.com', containers: [{ name: 'harbour-api-1' }, { name: 'harbour-db-1' }], byCollaborator: true, createdByName: 'Ana' },
    { key: 'harbour:worker', name: 'worker', alias: 'harbour', command: 'node worker.js', projectPath: '/srv/harbour', status: 'crashed', pid: null, memory: null, cpuPct: null, uptime: null, tunnelPort: 0, tunnelEnabled: false, byCollaborator: false },
    { key: 'atlas:docs', name: 'docs', alias: 'atlas', command: 'npx serve -l 4400', projectPath: '/srv/atlas', status: 'stopped', pid: null, memory: null, uptime: null, tunnelPort: 0, tunnelEnabled: false, byCollaborator: false },
  ],
  stats: { 'harbour:web': { status: 'running', pid: 4242, cpuPct: 12.5, memory: 251658240, cpuHistory: SV_HIST(2, 12.5), memHistory: SV_HIST(2e8, 251658240) }, 'harbour:api': { status: 'running', pid: 4300, cpuPct: 91, memory: 734003200, containers: [{ name: 'harbour-api-1', cpuPct: 80, memory: 5e8 }, { name: 'harbour-db-1', cpuPct: 11, memory: 2.3e8 }], cpuHistory: SV_HIST(40, 91), memHistory: SV_HIST(6e8, 734003200) } },
  forwards: [
    { host: 'web', port: 4310, mode: 'subdomain', public: true, project: 'harbour', url: 'https://web.harbour.example.com' },
    { host: 'grafana', port: 3000, mode: 'subdomain', public: false, project: '', url: 'https://grafana.harbour.example.com', watch: false },
  ],
  logs: ['> web@1.0.0 dev', 'Listening on http://localhost:4310', '[err] (node:42) Warning: a deprecated option', 'GET / 200 3 ms'],
};
TABS.push({
  name: 'Services', css: ['services.css'], scripts: ['crundi-forward-form.js', 'crundi-services.js'],
  api: (m, p, body, q) => {
    if (globalThis.SV_OLD) return undefined;
    if (p === '/api/handshake') return globalThis.SV_REPLACE ? { ok: true, server: { capabilities: ['handshake', 'forward-replace'] } } : { ok: true, server: { capabilities: ['handshake'] } };
    // A collaborator's public address waits for the owner.
    if (m === 'POST' && p === '/api/forwards' && globalThis.SV_WAIT && body.public) return { ok: false, pendingApproval: true, requestId: 'r2', error: 'Sent to the owner to approve.', status: 202 };
    if (p === '/sv-collab') { globalThis.SV_COLLAB = true; return { ok: true }; }
    if (p === '/sv-flag') { globalThis['SV_' + q.get('k')] = q.get('v') === '1'; return { ok: true }; }
    if (m === 'GET' && /\/logs$/.test(p) && globalThis.SV_LOGFAIL) return { ok: false, error: 'the log is gone', status: 500 };
    if (m === 'GET' && /\/logs$/.test(p) && globalThis.SV_LOG2) return { logs: SV.logs.concat(['GET /again 200 2 ms']) };
    if (m === 'GET' && p === '/api/services') return { services: globalThis.SV_WAIT ? SV.services.map((s) => ({ ...s, mine: true })) : SV.services };
    if (m === 'GET' && p === '/api/forwards') return { ok: true, forwards: globalThis.SV_PRIV ? SV.forwards.map((f) => (f.host === 'web' ? { ...f, public: false } : f)) : SV.forwards, domain: 'harbour.example.com' };
    if (m === 'GET' && p === '/api/forwards/options') return { ok: true, domain: 'harbour.example.com', choices: [{ id: 'subdomain', available: true, suggestedDomain: 'harbour.example.com' }, { id: 'path', available: true }] };
    if (m === 'GET' && /^\/api\/services\/[^/]+\/logs$/.test(p)) return { logs: SV.logs };
    if (m === 'POST' && p === '/api/services' && globalThis.SV_COLLAB) return { ok: false, pendingApproval: true, requestId: 'r1', error: 'Sent to the project owner.', status: 202 };
    if (globalThis.SV_REFUSE && m === 'POST' && (p === '/api/forwards' ? body.name !== 'web' || body.mode !== 'subdomain' : /\/tunnel$/.test(p))) return { ok: false, error: '"docs" is already in use.', status: 400 };
    if (m === 'POST' || m === 'DELETE' || m === 'PATCH') return { ok: true, forward: body && body.name ? { host: body.name, url: 'https://' + body.name + '.harbour.example.com' } : undefined };
    return undefined;
  },
  mount: `window.TOASTS = []; window.STATS = ${JSON.stringify(SV.stats)};
    window.SVLIST = ${JSON.stringify(SV.services)}; window.SENT = [];
    window.REMOUNT = () => { window.TAB = CrundiServices.mount(document.getElementById('host'), { apiFetch: (u, i) => { if (i && i.method && i.method !== 'GET') SENT.push([i.method + ' ' + u, i.body ? JSON.parse(i.body) : null]); return fetch(u, i); }, toast: (t, k) => TOASTS.push([t, k || '']), icon: (n) => CrundiDS.ic(n), role: () => window.ROLE || 'owner', project: () => window.PROJ || 'harbour', projects: () => [{ alias: 'harbour', name: 'Harbour' }, { alias: 'atlas', name: 'Atlas' }], changed: () => {} }); TAB.show(); TAB.stats(STATS); };
    REMOUNT();`,
  ready: `$('.sv-row .ds-lrow__name') && document.querySelector('.sv-count')`,
  refresh: `(async () => { await TAB.refresh(); TAB.stats(JSON.parse(JSON.stringify(STATS))); })()`,
  open: `if (innerWidth < 760) click($('.sv-open')); await wait(() => $('.sv-page'))`,
  opened: `$('.sv-page [data-a="expose"][data-v="path"]')`,
  back: `TAB.back()`,
  closed: `innerWidth >= 760 || !$('.sv-cols.is-open')`,
  more: async ({ run, ok, at, w, mobile, shot, same }) => {
    const H = `const tx = (n) => (n ? n.textContent.replace(/\\s+/g, ' ').trim() : ''); const dlg = () => $('.ds-dlg.is-open'); const items = () => $$('.ds-mi, .ds-sheet__row'); const item = (t) => items().find((n) => tx(n).indexOf(t) === 0);
      const row = (n) => $$('.sv-row').find((r) => tx(r.querySelector('.ds-lrow__name')).indexOf(n) === 0); const sent = (m, re) => CALLS.filter((c) => c[0] === m && re.test(c[1])).length;
      const press = (t) => { const b = [...dlg().querySelectorAll('button')].find((x) => tx(x) === t); if (!b) throw new Error('no ' + t + ' in ' + [...dlg().querySelectorAll('button')].map(tx)); b.click(); };`;
    let r = await run(H + `if (innerWidth < 760 && $('.sv-cols.is-open')) TAB.back(); await idle(); return { count: tx(document.querySelector('.sv-count')), countShown: !!$('.sv-count'), addW: Math.round($('.sv-bar [data-a="add"]').getBoundingClientRect().width), rows: $$('.sv-row[data-key]').map((n) => [tx(n.querySelector('.ds-lrow__name')), n.querySelector('.ds-dot').className.replace('ds-dot ', ''), tx(n.querySelector('.ds-lrow__sub'))]), cpu: tx(row('api').querySelector('.ds-lrow__rt')), hot: !!row('api').querySelector('.sv-spark--hot path'), cool: !!row('web').querySelector('.sv-spark:not(.sv-spark--hot) path'), seg: $$('.sv-scope .ds-seg__item').map(tx), title: !!$('.sv-bar .ds-bar__t'), fwds: $$('.sv-fwds .sv-row').map((n) => tx(n.querySelector('.ds-lrow__name'))) };`);
    ok(r.count === '2 of 3 running' && same(r.rows, [['web', 'ds-dot--ok', 'npm run dev -- --port 4310'], ['api', 'ds-dot--ok', 'docker compose up'], ['worker', 'ds-dot--bad', 'node worker.js']]) && /91%/.test(r.cpu) && /700 MB/.test(r.cpu) && r.hot && r.cool
      && same(r.seg, ['Harbour', 'All projects']) && r.title === mobile && r.countShown && r.addW > 50 && same(r.fwds, ['grafana']), at + 'the bar counts what runs; each row has its dot, command, CPU and memory with their lines (grey, the hot one --bad); the forwards no service shows', r);
    if (w === 1280) {
      r = await run(H + `click($('[data-a="scope"][data-v="all"]')); await idle(); const all = $$('.sv-row[data-key]').map((n) => tx(n.querySelector('.ds-lrow__name'))); click($('[data-a="scope"][data-v="one"]')); await idle(); return { all, count: tx($('.sv-count')) };`);
      ok(same(r.all, ['webHarbour', 'apiHarbour', 'workerHarbour', 'docsAtlas']) && r.count === '2 of 3 running', at + 'All projects shows every project’s, each with its project', r);
      await run(H + `click(row('api').querySelector('.sv-open')); await wait(() => tx($('.sv-dbar .ds-crumbs__cur')) === 'api'); await idle(); return 1;`);
      r = await run(H + `return { head: tx($('.sv-head')), figs: $$('.sv-figs .ds-kv__k').map(tx), use: $$('.sv-page .ds-kv__r[title] .ds-kv__v').map(tx), how: tx($('.sv-how .ds-seg__item[aria-checked="true"]')), addr: tx($('.sv-reach a')), ctrs: $$('.sv-page .ds-kv__k.ds-mono').map(tx), log: $('.ds-pre__t') && $('.ds-pre__t').textContent, err: tx($('.ds-pre__e')) };`);
      ok(/^Running, up 15m · Added by Ana$/.test(r.head) && same(r.figs, ['Project', 'Command', 'Folder', 'Port', 'Measured']) && same(r.use, ['91%', '700 MB']) && r.how === 'Tunnel' && r.addr === 'https://quiet-lake-1234.trycloudflare.com'
        && same(r.ctrs, ['harbour-api-1', 'harbour-db-1']) && /Listening on/.test(r.log) && r.err === '(node:42) Warning: a deprecated option', at + 'a service’s page: state, who added it, figures, usage, how it is reached, its containers, its log with stderr marked', r);
      await shot('api');
      // Delete asks first, in the page's own dialog.
      r = await run(H + `click($('.sv-dbar [data-a="menu"]')); await wait(() => items().length); const it = items().map(tx); item('Delete').click(); await wait(dlg); const t = tx(dlg().querySelector('.ds-dlg__t')); press('Delete'); await wait(() => !dlg()); await idle(); return { it, t, del: sent('POST', /harbour%3Aapi\\/delete$/) };`);
      ok(r.it.some((x) => /^Restart/.test(x)) && r.it.some((x) => /^Port/.test(x)) && r.it.some((x) => /^Log/.test(x)) && r.t === 'Delete api?' && r.del === 1, at + '"…" has Restart, Port, Log and Delete, which asks first', r);
      // Start: busy at once, then the call.
      r = await run(H + `click(row('worker').querySelector('[data-a="start"]')); const busy = row('worker').querySelector('.ds-dot').className; await idle(); return { busy, start: sent('POST', /harbour%3Aworker\\/start$/) };`);
      ok(/ds-dot--warn/.test(r.busy) && r.start === 1, at + 'Start: the dot is --warn at once, and the call goes', r);
      // Port: a form, never prompt().
      r = await run(H + `click(row('web').querySelector('.sv-open')); await wait(() => tx($('.sv-dbar .ds-crumbs__cur')) === 'web'); click($('[data-a="port"]')); await wait(dlg); const n = dlg().querySelector('input'); put(n, '4311'); press('Save'); await wait(() => !dlg()); await idle(); return { port: sent('POST', /harbour%3Aweb\\/tunnel$/) };`);
      ok(r.port === 1, at + 'the port is set in a form', r);
      // Off, for a forward, removes it: asked first.
      r = await run(H + `click($('[data-a="expose"][data-v="off"]')); await wait(dlg); const t = tx(dlg().querySelector('.ds-dlg__t')); press('Cancel'); await wait(() => !dlg()); await idle(); return { t, del: sent('DELETE', /\\/api\\/forwards\\/web$/), on: tx($('.sv-how .ds-seg__item[aria-checked="true"]')) };`);
      ok(r.t === 'Remove web?' && r.del === 0 && r.on === 'Subdomain', at + 'Off asks before it removes a forward, and Cancel leaves it', r);
      // A public path: named in the shared add-forward form (crundi-forward-form.js), then asked before it is published.
      r = await run(H + `const last = () => { const a = $$('.ds-dlg.is-open'); return a[a.length - 1]; }; click($('[data-a="expose"][data-v="path"]')); const f = await wait(() => last() && last().querySelector('input[name="name"]') ? last() : null); const n = f.querySelector('input[name="name"]'); const pre = n.value; const t0 = tx(f.querySelector('.ds-dlg__t'));
        const opts = [...f.querySelectorAll('.ds-opt')].map((b) => tx(b.querySelector('.ds-opt__t')) + (b.getAttribute('aria-checked') === 'true' ? '*' : '')); const watch = !!f.querySelector('input[name="watch"]'); const fixed = !f.querySelector('input[name="port"]');
        put(n, 'Bad Name'); n.dispatchEvent(new Event('blur')); await idle(150); const why = [...f.querySelectorAll('.ds-dlg__err')].map(tx).join(' '); put(n, 'docs'); await idle(100); const addr = tx([...f.querySelectorAll('.ds-opt')].find((b) => b.getAttribute('aria-checked') === 'true').querySelector('.ds-opt__d'));
        const pub = f.querySelector('input[name="public"]'); const seeded = pub.checked; f.querySelector('[data-ds-dlg=ok]').click(); const q = await wait(() => last() !== f ? last() : null); const t = tx(q.querySelector('.ds-dlg__t')); q.querySelector('[data-ds-dlg=ok]').click(); await wait(() => !$('.ds-dlg.is-open')); await idle(400);
        return { pre, t0, opts, watch, fixed, seeded, why, addr, t, del: sent('DELETE', /\\/api\\/forwards\\/web$/), made: sent('POST', /\\/api\\/forwards$/) };`);
      ok(r.pre === 'web' && r.t0 === 'The address of web' && same(r.opts, ['A name of its own', 'A path here*']) && !r.watch && r.fixed && r.seeded === true && /Small letters/.test(r.why) && /^\/tunnel\/docs\//.test(r.addr) && r.t === 'Publish docs?' && r.del === 1 && r.made === 1, at + 'a path or subdomain is named in the shared add-forward form (its port fixed, Public as the forward there has it), checked, and asked before it goes public', r);
      // The new address comes before the old one goes: a refused one leaves the old one working (another name, the same name, a tunnel).
      r = await run(H + `await fetch('/sv-flag?k=REFUSE&v=1'); const o = {}; const since = async (name) => { const n0 = CALLS.length; click($('[data-a="expose"][data-v="path"]')); const f = await wait(() => dlg() && dlg().querySelector('input[name="name"]') && dlg()); put(f.querySelector('input[name="name"]'), name); const pub = f.querySelector('input[name="public"]'); if (pub.checked) pub.click(); f.querySelector('[data-ds-dlg=ok]').click();
          const err = await wait(() => /already in use/.test(tx(f))); await idle(200); press('Cancel'); await wait(() => !dlg()); return { err: !!err, calls: CALLS.slice(n0).filter((c) => c[0] !== 'GET').map((c) => c[0] + ' ' + c[1].replace(/\\?.*/, '')) }; };
        o.other = await since('docs'); o.same = await since('web'); const n1 = CALLS.length; click($('[data-a="expose"][data-v="tunnel"]')); await idle(300); o.tunnel = CALLS.slice(n1).filter((c) => c[0] !== 'GET').map((c) => c[0] + ' ' + c[1]);
        TOASTS.length = 0; await fetch('/sv-flag?k=REFUSE&v=0'); const n2 = CALLS.length; click($('[data-a="expose"][data-v="path"]')); const f = await wait(() => dlg() && dlg().querySelector('input[name="name"]') && dlg()); put(f.querySelector('input[name="name"]'), 'docs'); const pub = f.querySelector('input[name="public"]'); if (pub.checked) pub.click(); f.querySelector('[data-ds-dlg=ok]').click(); await wait(() => !dlg()); await idle(300);
        o.good = CALLS.slice(n2).filter((c) => c[0] !== 'GET').map((c) => c[0] + ' ' + c[1]); return o;`);
      ok(r.other && r.other.err && same(r.other.calls, ['POST /api/forwards']) && r.same.err && same(r.same.calls.slice(0, 3), ['DELETE /api/forwards/web', 'POST /api/forwards', 'POST /api/forwards']) && r.tunnel.length === 1 && /tunnel$/.test(r.tunnel[0]) && same(r.good.slice(0, 2), ['POST /api/forwards', 'DELETE /api/forwards/web']), at + 'a new address is made before the old one goes: refused, the old one is never taken away, or is put back when the name is the same', r);
      // An address of the same name: an older server's old one goes first and is put back while the owner is asked; one
      // that names forward-replace is asked once, to change it in one step.
      r = await run(H + `const o = {}; window.ROLE = 'collaborator'; const last = () => { const a = $$('.ds-dlg.is-open'); return a[a.length - 1]; };
        const ask = async (name, pub, mode) => { SENT.length = 0; click($('[data-a="expose"][data-v="' + mode + '"]')); const f = await wait(() => last() && last().querySelector('input[name="name"]') ? last() : null); put(f.querySelector('input[name="name"]'), name); const c = f.querySelector('input[name="public"]'); if (c.checked !== pub) c.click(); f.querySelector('[data-ds-dlg=ok]').click();
          if (pub) { const q = await wait(() => last() && last() !== f ? last() : null); q.querySelector('[data-ds-dlg=ok]').click(); } await idle(400); const why = dlg() ? [...f.querySelectorAll('.ds-dlg__err, .ds-alert')].map(tx).join(' ') : ''; if (dlg()) { press('Cancel'); await wait(() => !dlg()); }
          const got = { why, note: tx($('.sv-left .ds-alert--info')), calls: SENT.slice() }; const x = $('[data-a="note-x"]'); if (x) click(x); await idle(); return got; };
        await fetch('/sv-flag?k=WAIT&v=1'); await fetch('/sv-flag?k=PRIV&v=1'); await TAB.refresh(); await idle();
        o.old = await ask('web', true, 'path'); await fetch('/sv-flag?k=PRIV&v=0'); await TAB.refresh(); await idle(); o.oldPublic = await ask('web', true, 'path');
        await fetch('/sv-flag?k=REPLACE&v=1'); REMOUNT(); await wait(() => row('web')); click(row('web').querySelector('.sv-open')); await wait(() => $('[data-a="expose"][data-v="path"]')); await idle(200);
        o.wait = await ask('web', true, 'path'); window.ROLE = 'owner'; await fetch('/sv-flag?k=WAIT&v=0'); o.now = await ask('web', false, 'path'); o.other = await ask('docs', false, 'path'); return o;`);
      const posts = (x) => ((x || {}).calls || []).map((c) => c[0]);
      ok(same(posts(r.old), ['DELETE /api/forwards/web', 'POST /api/forwards', 'POST /api/forwards']) && /^Sent to the owner to approve\. web stays as it is/.test(r.old.note) && !r.old.why && r.old.calls[2][1].public === false, at + 'an older server: an address of the same name that has to wait for the owner is put back, and the note says so', r);
      ok(r.oldPublic && !r.oldPublic.calls.length && /would take web down until the owner answers/.test(r.oldPublic.why), at + 'an older server: a public one, which only the owner could put back, is not taken down for a question', r.oldPublic);
      ok(r.wait && same(posts(r.wait), ['POST /api/forwards']) && r.wait.calls[0][1].replace === true && /^Sent to the owner to approve: a public address needs their OK/.test(r.wait.note), at + 'forward-replace: one request with replace: true, nothing taken down while the owner is asked, and the note stays', r.wait);
      ok(r.now && same(posts(r.now), ['POST /api/forwards']) && r.now.calls[0][1].replace === true && r.now.calls[0][1].name === 'web', at + 'forward-replace: the owner’s change of the same name is one request', r.now);
      ok(same(posts(r.other).slice(0, 2), ['POST /api/forwards', 'DELETE /api/forwards/web']) && !('replace' in r.other.calls[0][1]), at + 'forward-replace: another name is made first, then the old one goes, as before', r.other);
      // Ended right after Start: an error only when it crashed.
      r = await run(H + `const say = async (status) => { TOASTS.length = 0; await TAB.refresh(); const l = JSON.parse(JSON.stringify(SVLIST)); const s = l.filter((x) => x.name === 'worker')[0]; s.status = 'stopped'; s.startedAt = 1; TAB.state(l); await idle(); click(row('worker').querySelector('[data-a="start"]')); await idle(50); s.startedAt = 2; s.status = status; TAB.state(l); return TOASTS.slice(); };
        const o = { stopped: await say('stopped'), crashed: await say('crashed') }; TOASTS.length = 0; return o;`);
      ok(same(r.stopped[0], ['worker has ended. Its log says more.', 'info']) && same(r.crashed[0], ['worker ended with an error. Its log says why.', 'error']), at + 'a service that ends right after Start: an error only when it crashed', r);
      // A forward no service shows: its menu, Remove asks.
      r = await run(H + `click($('.sv-fwds [data-a="fwd-menu"].ds-ib')); await wait(() => items().length); const it = items().map(tx); item('Remove').click(); await wait(dlg); const t = tx(dlg().querySelector('.ds-dlg__t')); press('Remove'); await wait(() => !dlg()); await idle(); return { it, t, del: sent('DELETE', /\\/api\\/forwards\\/grafana$/) };`);
      ok(r.it.some((x) => /^Open/.test(x)) && r.it.some((x) => /^Copy the address/.test(x)) && r.it.some((x) => /^Project/.test(x)) && r.it.some((x) => /^Warn me if it goes down/.test(x)) && r.t === 'Remove grafana?' && r.del === 1, at + 'a loose forward: Open, Copy, its project, a warning when it goes down, and Remove after asking', r);
      // A collaborator's request waits for the owner: a notice, not an error.
      r = await run(H + `window.ROLE = 'collaborator'; await fetch('/sv-collab'); click($('.sv-bar [data-a="add"]')); await wait(dlg); const f = [...dlg().querySelectorAll('input')]; put(f[0], 'queue'); put(f[1], 'node queue.js'); press('Register'); await wait(() => !dlg()); await idle(300); const o = { note: tx($('.sv-left .ds-alert--info')), bad: TOASTS.filter((x) => x[1] === 'error').length }; window.ROLE = 'owner'; click($('[data-a="note-x"]')); await idle(); o.gone = !$('.sv-left .ds-alert'); return o;`);
      ok(/^Sent to the owner to approve/.test(r.note) && r.bad === 0 && r.gone, at + 'a collaborator’s service waits for the owner: a notice, never an error', r);
      // F1: a collaborator's forwards are read again on every load, as the owner's (they were read once only).
      r = await run(H + `window.ROLE = 'collaborator'; const n0 = sent('GET', /\\/api\\/forwards$/); await TAB.refresh(); await idle(); await TAB.refresh(); await idle(); const n1 = sent('GET', /\\/api\\/forwards$/); window.ROLE = 'owner'; return { n0, n1 };`);
      ok(r.n1 - r.n0 === 2, at + 'F1: a collaborator’s forwards are read again on every load', r);
      // F4: a service's log is read again each time its page opens; F3: a log that could not be read says so, over the old lines.
      r = await run(H + `const log = () => ($('.sv-page .ds-pre__t') || {}).textContent || ''; const show = async (n) => { click(row(n).querySelector('.sv-open')); await wait(() => tx($('.sv-dbar .ds-crumbs__cur')) === n); await idle(150); };
        await show('web'); const first = log(); await fetch('/sv-flag?k=LOG2&v=1'); await show('api'); await show('web'); await wait(() => /GET \\/again/.test(log())).catch(() => 0); const again = log();
        await fetch('/sv-flag?k=LOGFAIL&v=1'); await show('api'); await show('web'); await wait(() => /Could not read/.test(log())).catch(() => 0); const bad = log(); const red = tx($('.sv-page .ds-pre__e'));
        await fetch('/sv-flag?k=LOGFAIL&v=0'); await fetch('/sv-flag?k=LOG2&v=0'); return { first: /Listening on/.test(first) && !/again/.test(first), again: /GET \\/again/.test(again), bad, red };`);
      ok(r.first && r.again, at + 'F4: opening a service again reads its log again', r);
      ok(/^Could not read the log: the log is gone/.test(r.bad) && /Could not read the log/.test(r.red), at + 'F3: a log that could not be read says why, in red, in place of the old lines', r);
    }
    if (mobile) {
      r = await run(H + `click(row('web').querySelector('.sv-open')); await wait(() => $('.sv-page')); await idle(); const o = { bar: !!$('.sv-bar'), back: !!$('.sv-dbar .ds-bar__back'), h: Math.round($('.sv-dbar').getBoundingClientRect().height) }; TAB.back(); await idle(); o.list = !!$('.sv-left'); o.rowH = Math.round(row('web').getBoundingClientRect().height); return o;`);
      ok(!r.bar && r.back && r.list && r.rowH >= 56, at + 'the phone: a service on its own screen with Back; rows of 56', r);
      // F2: another project chosen while a service is open: its page closes (Stop and Delete no longer act on the old one).
      r = await run(H + `click(row('web').querySelector('.sv-open')); await wait(() => $('.sv-cols.is-open')); await idle(); window.PROJ = 'atlas'; await TAB.refresh(); await idle(); const o = { open: !!$('.sv-cols.is-open'), rows: $$('.sv-row[data-key]').map((n) => n.getAttribute('data-key')) }; window.PROJ = null; await TAB.refresh(); await idle(); o.back = !$('.sv-cols.is-open') && !!row('web'); return o;`);
      ok(!r.open && same(r.rows, ['atlas:docs']) && r.back, at + 'F2: choosing another project closes the open service’s page', r);
    }
  },
});

// ─── PC builder 1: Workers (app/vendor/crundi-workers.js), on scripts/fixtures/workers-storage-ui.json ───
const WK = JSON.parse(read('scripts', 'fixtures', 'workers-storage-ui.json'));
TABS.push({
  name: 'Workers', css: ['workers.css'], scripts: ['crundi-workers.js'],
  api: (m, p, body) => {
    if (p !== '/api/workers') return undefined;
    if (m === 'GET') return WK.list;
    const a = body.action;
    if (a === 'worker-storage-status' || a === 'worker-storage') return WK.storage[body.id] || { ok: false, error: 'No such PC' };
    if (a === 'jobs') return { ok: true, jobs: (WK.jobs && WK.jobs[body.id]) || [] };
    if (a === 'history') return { ok: true, history: [{ at: '2026-12-23T22:15:09.000Z', type: 'joined', by: 'Ada' }] };
    return { ok: true };
  },
  mount: `Date.now = () => ${WK.now}; window.TAB = CrundiWorkers.mount(document.getElementById('host'), { apiFetch: (u, i) => fetch(u, i), toast: () => {}, icon: (n) => CrundiDS.ic(n), send: () => true, serverUrl: () => 'https://crundi.example', caps: () => Promise.resolve(${JSON.stringify(WK.caps)}) }); TAB.show();`,
  ready: `$('.wk-pc') && (innerWidth < 760 || $('.wk-store .wk-grp'))`,
  refresh: `TAB.refresh()`,
  open: `click($$('.wk-pc')[0])`,
  opened: `$('.wk-page') && $('.wk-store .wk-grp')`,
  back: `TAB.back()`,
  closed: `innerWidth >= 760 || !$('.wk-cols.is-open')`,
  more: async ({ run, ok, at }) => {
    // The server's times are UTC: the log and the history are in this place's time (here 5 hours on).
    const r = await run(`const g = Date.prototype.getHours, d = Date.prototype.getDate; Date.prototype.getHours = function () { return (this.getUTCHours() + 5) % 24; }; Date.prototype.getDate = function () { return new Date(this.getTime() + 5 * 3600000).getUTCDate(); };
      click($$('.wk-pc').find((n) => /studio/i.test(n.textContent))); await wait(() => $('[data-r=log]')); click($$('.wk-page [data-a=history]')[0]); await wait(() => $('[data-r=hist]')); await TAB.refresh(); await idle(100);
      const o = { log: $('[data-r=log]').textContent.split('\\n')[0], hist: $('[data-r=hist]').textContent }; Date.prototype.getHours = g; Date.prototype.getDate = d; return o;`);
    ok(/^16:30:00  Connected to the server$/.test(r.log) && /^2026-12-24 03:15:09  joined \(Ada\)$/.test(r.hist), at + 'the PC\u2019s log and its history are in local time', r);
  },
});

// ─── PC builder 1: Homepool (docs/build/redesign-7c.md 3.8) ───
// Two own networks with nodes (one over its mobile cap), the server and the pool bridge, keys in all three exit states and
// one off, a request that waits and two answered, the change log, and this PC as a node (a fake desktop app).
const HP_DAY = 86400000;
const HP_NODE = (o) => ({ kind: 'crundi-app', enabled: true, up: true, paused: false, connectedAt: Date.now() - 3 * 3600e3, streams: 2, slots: 3, usage: { bytes: 120e6, conns: 40 }, lastSeenAt: Date.now(), ...o });
const HP_USE = (id, block) => ({ socks: `socks5h://${id}:<secret>@127.0.0.1:4380`, http: `http://${id}:<secret>@127.0.0.1:4381`, status: `http://${id}:<secret>@127.0.0.1:4381/status`, login: `user ${id} (add @<network> to pin a network, #<n> for slot n), password: the key's secret`, fromDocker: 'host.docker.internal (with extra_hosts: ["host.docker.internal:host-gateway"]) or 172.17.0.1',
  ...(block ? { block: { any: 'socks5://host.docker.internal:4400', slots: '4401-4408 (slot N = 4400 + N)', status: 'http://host.docker.internal:4409/', from: ['homepool'], compose: ['PROXY_URL: socks5://host.docker.internal:4400', 'PROXY_STATUS_URL: http://host.docker.internal:4409/', 'extra_hosts: ["host.docker.internal:host-gateway"]'] } } : {}) });
const HP_FRESH = () => {
  const now = Date.now(), at = (m) => now - m * 60000;
  return { ok: true,
    ports: { socks: 4380, http: 4381, blocks: [4400, 4600], hosts: ['127.0.0.1', '172.17.0.1'] },
    networks: [
      { id: 'server', name: 'Server', builtin: true, live: 1 },
      { id: 'pool', name: 'Standalone homepool', builtin: true, live: 2, enabled: true, pool: { up: true, liveCount: 2, nodes: [{ id: 'p1', name: 'Mum\u2019s router' }, { id: 'p2', name: 'Office NUC' }], error: '' } },
      { id: 'home', name: 'Home', live: 2 },
      { id: 'ali', name: 'Ali\u2019s place', live: 0 },
    ],
    nodes: [
      HP_NODE({ id: 'n-pixel', name: 'Pixel 9', network: 'home', streams: 3, slots: 4, info: { platform: 'Android 15', network: 'mobile', publicIp: '203.0.113.7', mobileCapMb: 500, mobileBytesToday: 540 * 1048576 }, usage: { bytes: 540 * 1048576, conns: 120 } }),
      HP_NODE({ id: 'n-desk', name: 'Desk PC', network: 'home', info: { platform: 'Windows 11', network: 'wifi', publicIp: '203.0.113.7', mobileCapMb: 0 } }),
      HP_NODE({ id: 'n-moto', name: 'Moto G', network: 'home', paused: true, streams: 0, slots: 0, info: { platform: 'Android 14', network: 'mobile', publicIp: '198.51.100.20', pauseReason: 'on mobile data', mobileCapMb: 1000, mobileBytesToday: 120 * 1048576 } }),
      HP_NODE({ id: 'n-ali', name: 'Ali\u2019s laptop', network: 'ali', kind: 'standalone', up: false, info: null, connectedAt: 0, streams: 0, slots: 0, usage: { bytes: 0, conns: 0 }, lastSeenAt: now - 2 * HP_DAY }),
      HP_NODE({ id: 'n-pi', name: 'Spare Pi', network: '', kind: 'standalone', enabled: false, up: false, info: null, connectedAt: 0, streams: 0, slots: 0, usage: { bytes: 0, conns: 0 }, lastSeenAt: 0 }),
    ],
    keys: [
      { id: 'k-scraper', name: 'insta-scraper', kind: 'software', networks: ['home', 'pool'], enabled: true, slots: 8, expiresAt: now + 7 * HP_DAY, dailyCapMb: 2048, fallbackToServer: false, portBlock: true, ports: { base: 4400, status: 4409 }, allowFrom: ['homepool'],
        usage: { bytes: 812e6, conns: 340, refused: 2, lastUsedAt: at(10) }, refusal: '', open: 2, use: HP_USE('k-scraper', true),
        status: { egressAvailable: true, fallbackInUse: false, refusal: '', slots: [{ slot: '1', node: 'n-pixel', boundAt: new Date(at(50)).toISOString() }, { slot: '2', node: 'n-desk', boundAt: new Date(at(40)).toISOString() }] } },
      { id: 'k-atlas', name: 'atlas', kind: 'project', project: 'atlas', networks: ['ali'], enabled: true, slots: 4, expiresAt: null, dailyCapMb: 0, fallbackToServer: true, usage: { bytes: 64e6, conns: 12, refused: 0, lastUsedAt: at(90) }, refusal: '', open: 0, use: HP_USE('k-atlas'), status: { egressAvailable: true, fallbackInUse: true, refusal: '', slots: [] } },
      { id: 'k-chat', name: 'Read the posts', kind: 'chat', chatId: 'c0ffee12a9', chatTitle: 'Read the public posts', project: 'atlas', networks: ['ali'], enabled: true, slots: 2, expiresAt: now + HP_DAY, dailyCapMb: 200, fallbackToServer: false, usage: { bytes: 0, conns: 0, refused: 5, lastUsedAt: 0 }, refusal: '', open: 0, use: HP_USE('k-chat'), status: { egressAvailable: false, fallbackInUse: false, refusal: 'no node of network "Ali\u2019s place" is up', slots: [] } },
      { id: 'k-old', name: 'old-bot', kind: 'software', networks: ['server'], enabled: false, slots: 1, expiresAt: null, dailyCapMb: 0, fallbackToServer: false, portBlock: false, usage: { bytes: 0, conns: 0, refused: 1, lastUsedAt: at(3000) }, refusal: 'switched off by the owner', open: 0, use: HP_USE('k-old'), status: { egressAvailable: false, fallbackInUse: false, refusal: 'switched off by the owner', slots: [] } },
    ],
    requests: [
      { id: 'r-shop', status: 'pending', kind: 'chat', name: 'shop-prices', chatId: 'abcd1234ef', chatTitle: 'Check the shop prices', project: 'harbour', networks: ['home'], reason: 'The shop refuses data centre addresses; the prices have to be read from a home line.', createdAt: at(5) },
      { id: 'r-old', status: 'approved', kind: 'chat', name: 'Read the posts', chatId: 'c0ffee12a9', chatTitle: 'Read the public posts', project: 'atlas', networks: ['ali'], createdAt: at(200), decidedBy: 'chat', decidedAt: at(190) },
      { id: 'r-no', status: 'refused', kind: 'project', project: 'atlas', networks: ['server'], createdAt: at(400), decidedBy: 'approvals', decidedAt: at(380) },
    ],
    settings: { poolBridge: { enabled: true }, bindTtlMs: 3600e3 },
    log: [
      { at: at(5), what: 'request', request: 'r-shop' },
      { at: at(10), what: 'node-up', node: 'n-pixel' },
      { at: at(60), what: 'node-moved', node: 'n-ali', to: 'ali' },
      { at: at(120), what: 'refused-login', user: 'k-old', from: '172.21.0.5' },
      { at: at(190), what: 'key-added', key: 'k-chat' },
    ],
    usageDay: '2026-12-23' };
};
const HP = { data: HP_FRESH(), sent: [], old: false };
const HP_SETUP = { id: 'n-pixel', key: 'hpn_9f3c1a2b', code: 'crundi-homepool://harbour.example.com/hpn_9f3c1a2b', server: 'https://harbour.example.com',
  qr: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29"><rect width="29" height="29" fill="#fff"/><path d="M4 4h7v7h-7z" fill="#000"/></svg>', docker: "docker run -d --name crundi-homepool-node --restart unless-stopped -e HOMEPOOL_CODE='crundi-homepool://harbour.example.com/hpn_9f3c1a2b' node:22-alpine" };
TABS.push({
  name: 'Homepool', css: ['homepool.css'], scripts: ['crundi-homepool.js'],
  api: async (m, p, body) => {
    if (p === '/hp-reset') { HP.data = HP_FRESH(); HP.sent.length = 0; HP.old = false; HP.slow = 0; return { ok: true }; }
    // The next read answers late, with what was there when it was asked (a poll begun before a change).
    if (p === '/hp-slow') { HP.slow = body.ms; return { ok: true }; }
    if (p !== '/api/homepool' || HP.old) return undefined;
    if (m === 'GET') { const was = JSON.parse(JSON.stringify(HP.data)), ms = HP.slow; HP.slow = 0; if (ms) await new Promise((r) => setTimeout(r, ms)); return was; }
    HP.sent.push(body);
    if (body.action === 'node-update' && body.enabled !== undefined) HP.data = { ...HP.data, nodes: HP.data.nodes.map((n) => (n.id === body.id ? { ...n, enabled: body.enabled } : n)) };
    const ov = () => { const { ok, ...rest } = HP.data; return rest; };
    if (body.action === 'request-decide') HP.data = { ...HP.data, requests: HP.data.requests.map((r) => (r.id === body.id ? { ...r, status: body.approve ? 'approved' : 'refused', decidedBy: 'settings', decidedAt: Date.now() } : r)) };
    if (body.action === 'node-reissue' || body.action === 'node-add') return { ok: true, node: HP_SETUP, overview: ov() };
    if (body.action === 'key-add') return { ok: true, key: { id: 'k-new', name: (body.key && body.key.name) || '' }, secret: 'hps_s3cret', use: HP_USE('k-new'), overview: ov() };
    return { ok: true, overview: ov() };
  },
  mount: `
    await fetch('/hp-reset', { method: 'POST' });
    window.SAID = []; window.COPIED = []; CrundiDS.copy = (t) => { COPIED.push(t); return Promise.resolve(true); };
    window.DESK = { calls: [], st: { configured: true, enabled: true, state: 'connected', name: 'studio', deviceId: 'dev-1', node: { id: 'n-desk', name: 'Desk PC', network: 'home', networkName: 'Home' }, publicIp: '203.0.113.7', connectedAt: Date.now() - 7200e3, streams: 2, bytesUp: 1e8, bytesDown: 4e8, serverView: { slots: 3, bytesToday: 3e8, connsToday: 80, keys: ['insta-scraper'] }, log: ['14:00 connected', '14:05 slot 1 bound to Desk PC'] } };
    const desk = { status: async () => DESK.st, start: async () => { DESK.calls.push('start'); DESK.st = Object.assign({}, DESK.st, { enabled: true, state: 'connected' }); return { ok: true, status: DESK.st }; }, stop: async () => { DESK.calls.push('stop'); DESK.st = Object.assign({}, DESK.st, { enabled: false, state: 'stopped' }); return { ok: true, status: DESK.st }; }, forget: async () => { DESK.calls.push('forget'); DESK.st = { configured: false, name: 'studio', deviceId: 'dev-1' }; return { ok: true, status: DESK.st }; }, share: async () => ({ ok: true, status: DESK.st }) };
    window.HPOPTS = { apiFetch: (u, i) => fetch(u, i), toast: (t) => SAID.push(t), icon: (n) => CrundiDS.ic(n), projects: () => [{ alias: 'atlas', name: 'Atlas shop' }, { alias: 'harbour', name: 'harbour' }], desktop: desk, localServer: false };
    window.TAB = CrundiHomepool.mount(document.getElementById('host'), HPOPTS);
    window.HPOUT = async () => { TAB.back(); const d = await wait(() => $('.ds-dlg.is-open'), 800); if (d) { click(d.querySelector('.ds-btn--danger')); await wait(() => !$('.ds-dlg.is-open')); } await idle(300); TAB.back(); await idle(200); };
    TAB.show();`,
  ready: `$('.hp-req')`,
  refresh: `TAB.refresh()`,
  type: `.hp-edit .ds-field__input`,
  open: `click($('[data-tab=access]')); await wait(() => $('[data-a=key-open]')); click($('[data-a=key-open]')); await wait(() => $('[data-a=key-edit]')); click($('[data-a=key-edit]'))`,
  opened: `$('.hp-edit .ds-set')`,
  back: `HPOUT()`,
  closed: `!$('.hp-edit .ds-set') && !$('.hp-khead') && !!$('[data-a=key-open]')`,
  more: async ({ run, ok, at, w, shot }) => {
    // F14: a poll that began before a switch was pressed answers after it, with the old state: the switch stays where it was put.
    let f14 = await run(`click($('[data-tab=networks]')); const sw = () => $$('[data-a="node-toggle"]').find((b) => b.getAttribute('aria-checked') === 'true' && !b.disabled); await wait(sw); const b = sw(), id = b.getAttribute('data-id'), now = () => $('[data-a="node-toggle"][data-id="' + id + '"]').getAttribute('aria-checked');
      await fetch('/hp-slow', { method: 'POST', body: JSON.stringify({ ms: 900 }) }); const poll = TAB.refresh(); await idle(150); click(b); await idle(300); const mid = now(); await poll; await idle(400);
      const o = { id, mid, after: now() }; await fetch('/hp-reset', { method: 'POST' }); await TAB.refresh(); await idle(200); return o;`);
    ok(f14.mid === 'false' && f14.after === 'false', at + 'F14: a poll begun before a change and answered after it does not put the switch back', f14);
    const phone = w <= 640;
    const reset = `await fetch('/hp-reset', { method: 'POST' }); TAB.back(); TAB.back(); TAB.hide(); TAB.show(); await wait(() => $('.hp-req')); await idle(200);`;
    // It opens on Requests while one waits: first in the segment, with its count; the request is a warn card with its three answers.
    let r = await run(reset + `const seg = $$('.hp-seg .ds-seg__item'); return { order: seg.map((n) => n.dataset.tab), on: (seg.find((n) => n.getAttribute('aria-checked') === 'true') || {}).dataset, n: ($('.hp-seg .ds-seg__n') || {}).textContent, warn: !!$('.hp-req.ds-card--warn'), acts: $$('.hp-req .hp-acts .ds-btn').map((n) => n.textContent.trim()), title: !!$('.ds-bar__t'), bad: $$('.ds-alert--bad').length, sum: $$('.hp-sum .ds-stat__k').map((n) => n.textContent), from: $('.hp-req .hp-p').textContent };`);
    ok(same(r.order, ['requests', 'networks', 'access', 'activity']) && r.on && r.on.tab === 'requests' && r.n === '1' && r.warn && same(r.acts, ['Approve', 'Change\u2026', 'Refuse']) && r.bad === 0, at + 'it opens on Requests, first with its count; the request is a warn card with Approve, Change and Refuse', r);
    ok(r.title === phone && same(r.sum, ['Nodes up', 'Keys in use', 'Data today', 'Waiting for you']) && /From the chat “Check the shop prices” in harbour/.test(r.from), at + 'the tab\'s name is the bar\'s title only on the phone; the summary has data today and what waits', r);
    await shot('requests');
    // Refuse asks first (Cancel keeps it); Change opens the access page filled in, kind fixed; a quick expiry; Approve sends the changes.
    r = await run(`click($$('.hp-req .ds-btn').find((n) => /Refuse/.test(n.textContent))); const d = await wait(() => $('.ds-dlg.is-open')); const o = { asked: d.textContent }; click(d.querySelector('[data-ds-dlg=cancel]')); await wait(() => !$('.ds-dlg.is-open')); await idle(200); o.still = !!$('.hp-req');
      click($$('.hp-req .ds-btn').find((n) => /Change/.test(n.textContent))); await wait(() => $('.hp-edit .ds-set')); await idle(200); o.crumb = $('.ds-crumbs').textContent; o.kind = $('[data-f=kind]').textContent; o.kindSel = !!$('[data-f=kind] .ds-field--select'); o.chat = $('[data-f=chat]').textContent; o.home = $$('.hp-checks input').filter((i) => i.checked).map((i) => i.value);
      click($$('.hp-quick .ds-seg__item').find((n) => n.textContent === '7 days')); o.q = $$('.hp-quick [aria-checked=true]').map((n) => n.textContent); o.w = $('.hp-exp .ds-field__v').textContent; click($('.hp-save')); await wait(() => !$('.hp-edit .ds-set')); await idle(300); o.tab = ($('.hp-seg [aria-checked=true]') || {}).dataset; o.segs = $$('.hp-seg .ds-seg__item').map((n) => n.dataset.tab); return o;`);
    const ch = HP.sent.find((x) => x.action === 'request-decide');
    ok(/Refuse this request/.test(r.asked) && r.still && /Requests/.test(r.crumb) && /Chat/.test(r.kind) && /Fixed once made/.test(r.kind) && !r.kindSel && /Check the shop prices/.test(r.chat) && same(r.home, ['home']), at + 'Refuse asks first; Change opens the access page filled in, its kind fixed', r);
    ok(same(r.q, ['7 days']) && r.w && r.w !== 'Not set' && ch && ch.approve === true && ch.id === 'r-shop' && ch.changes && Math.abs(ch.changes.expiresAt - (Date.now() + 7 * HP_DAY)) < 120000 && same(ch.changes.networks, ['home']) && ch.changes.kind === 'chat', at + 'a quick expiry fills the exact one, and Approve sends the changes', { r, ch });
    ok(r.tab && r.tab.tab === 'access' && !r.segs.includes('requests'), at + 'with nothing waiting Requests leaves the segment, and it shows Access', r);
    r = await run(reset + `click($$('.hp-req .ds-btn').find((n) => n.textContent.trim() === 'Approve')); await wait(() => !$('.hp-req')); await idle(200); click($$('.hp-seg .ds-seg__item').find((n) => n.dataset.tab === 'activity')); await idle(200); return { ans: $$('.hp-ans').map((n) => n.textContent), pre: ($('.ds-pre__t') || {}).textContent, red: $$('.ds-pre__e').map((n) => n.textContent).join('|'), said: SAID.slice(-1) };`);
    const ap = HP.sent.filter((x) => x.action === 'request-decide');
    ok(ap.length === 1 && ap[0].approve === true && !ap[0].changes && r.said[0] === 'Approved', at + 'Approve on the card sends only the answer', HP.sent);
    ok(r.ans.length === 3 && r.ans.some((t) => /Approved in the chat/.test(t)) && r.ans.some((t) => /Refused in Things waiting on you/.test(t)) && /Ali’s laptop moved to Ali’s place/.test(r.pre || '') && /Refused a proxy login as k-old from 172\.21\.0\.5$/.test(r.red || ''), at + 'Activity: the answered requests say where, and the change log is output, a refused login in red', r);
    await shot('activity');
    r = await run(reset + `click($$('.hp-req .ds-btn').find((n) => /Refuse/.test(n.textContent))); const d = await wait(() => $('.ds-dlg.is-open')); click(d.querySelector('.ds-btn--danger')); await wait(() => !$('.hp-req')); await idle(200); return 1;`);
    ok(HP.sent.length === 1 && HP.sent[0].approve === false, at + 'Refuse, confirmed, refuses it', HP.sent);

    // Networks: this PC first with its switch; a card a network; each node a row with its dot, address, words, the mobile meter, a switch and "…".
    r = await run(reset + `click($('[data-tab=networks]')); await idle(200); const cards = $$('.hp-net').map((n) => n.getAttribute('aria-label')); const row = (t) => $$('.hp-row').find((n) => n.textContent.includes(t));
      const px = row('Pixel 9'), mo = row('Moto G'); const o = { cards, pc: !!$$('.hp-net')[0].querySelector('[data-a=pc-toggle]'), pxAddr: px.querySelector('.hp-addr').textContent, pxBad: !!px.querySelector('.ds-mline--bad'), pxWords: px.querySelector('.hp-mob__t').textContent, moBad: !!mo.querySelector('.ds-mline--bad'), moSub: mo.querySelector('.hp-rs').textContent, pxToday: (px.querySelector('.hp-today') || {}).textContent, sw: !!px.querySelector('.ds-switch'), more: !!px.querySelector('.hp-more'), pills: $$('.hp-tab .ds-pill, .hp-tab [class*=chip]').length };
      click(px.querySelector('.hp-more')); const m = await wait(() => $('.ds-menu, .ds-sheet--menu')); o.menu = $$('.ds-mi, .ds-sheet__row').map((n) => n.querySelector('.ds-mi__title, .ds-sheet__body > span') ? n.querySelector('.ds-mi__title, .ds-sheet__body > span').textContent : n.textContent.trim()); await idle(250);
      click($$('.ds-mi, .ds-sheet__row').find((n) => /Move to/.test(n.textContent))); await idle(300); const m2 = await wait(() => $('.ds-menu, .ds-sheet--menu')); o.move = $$('.ds-mi, .ds-sheet__row').map((n) => n.textContent.trim() + (n.getAttribute('aria-checked') === 'true' ? '*' : '')); click($$('.ds-mi, .ds-sheet__row').find((n) => /Ali/.test(n.textContent))); await idle(300); return o;`);
    ok(same(r.cards, ['This PC', 'Server', 'Standalone homepool', 'Home', 'Ali’s place', 'Not in a network']) && r.pc, at + 'this PC is the first card, with its switch; then a card for each network and one for the nodes in none', r);
    ok(r.pxAddr === '203.0.113.7' && r.pxBad && /540 MB.*500 MB, over its cap/.test(r.pxWords) && !r.moBad && /Paused: on mobile data/.test(r.moSub) && /^\S+ [KMG]?B today$/.test(r.pxToday || '') && r.sw && r.more && r.pills === 0, at + 'a node: address, its state in words, its data today, a mobile meter of its cap (red only past it), a switch and "…"', r);
    ok(same(r.menu, ['Rename…', 'Move to…', 'New key…', 'Remove…']) && r.move.includes('Home*') && HP.sent.some((x) => x.action === 'node-update' && x.id === 'n-pixel' && x.network === 'ali'), at + 'its menu: Rename, Move to, New key, Remove; Move to moves it', { r, sent: HP.sent });
    await shot('networks');
    // New key: asked, then shown once with its QR, its code, the Docker line, and Copy the setup.
    r = await run(`const px = $$('.hp-row').find((n) => n.textContent.includes('Pixel 9')); click(px.querySelector('.hp-more')); await wait(() => $('.ds-menu, .ds-sheet--menu')); await idle(250); click($$('.ds-mi, .ds-sheet__row').find((n) => /New key/.test(n.textContent))); const d = await wait(() => $('.ds-dlg.is-open')); await idle(250); click(d.querySelector('[data-ds-dlg=ok]'));
      const s = await wait(() => { const x = $('.ds-dlg.is-open'); return x && x.querySelector('.hp-qr') ? x : null; }); await idle(300); const o = { qr: !!s.querySelector('.hp-qr svg'), kv: [...s.querySelectorAll('.ds-kv__k')].map((n) => n.textContent), btns: [...s.querySelectorAll('.ds-btn')].filter((b) => b.getClientRects().length).map((b) => b.textContent.trim()) };
      click([...s.querySelectorAll('.ds-btn')].find((b) => /Copy the setup/.test(b.textContent))); o.copied = COPIED.slice(-1)[0]; click(s.querySelector('[data-ds-dlg=cancel]')); await wait(() => !$('.ds-dlg.is-open')); await idle(300); return o;`);
    ok(r.qr && same(r.kv, ['Code', 'With Docker']) && same(r.btns, ['Copy the setup', 'Done']) && /Code: crundi-homepool:\/\/harbour/.test(r.copied || '') && /With Docker: docker run/.test(r.copied || ''), at + 'a new key is asked about, then shown once with its QR, code and Docker line, and Copy the setup copies them', r);
    // This PC's switch stops and starts it.
    r = await run(`click($('[data-a=pc-toggle]')); await wait(() => DESK.calls.length === 1); await idle(200); const o = { off: $('[data-a=pc-toggle]').getAttribute('aria-checked'), word: $$('.hp-net')[0].textContent.includes('Stopped') }; click($('[data-a=pc-toggle]')); await wait(() => DESK.calls.length === 2); await idle(200); o.calls = DESK.calls.slice(); o.on = $('[data-a=pc-toggle]').getAttribute('aria-checked'); return o;`);
    ok(r.off === 'false' && r.word && r.on === 'true' && same(r.calls, ['stop', 'start']), at + 'this PC\'s switch stops and starts its node', r);
    // Shared, and stopped before it has ever connected: its node is known by its device, and goes from the server too.
    HP.data = { ...HP.data, nodes: HP.data.nodes.map((n) => (n.id === 'n-desk' ? { ...n, deviceId: 'dev-1' } : n)) }; HP.sent.length = 0;
    r = await run(`const was = DESK.st; DESK.st = { ...was, node: null, state: 'connecting' }; await TAB.refresh(); await idle(200); click($('[data-a=pc-more]')); await wait(() => $('.ds-menu, .ds-sheet')); await idle(250); click($$('.ds-mi, .ds-sheet__row').find((n) => /^Stop sharing/.test(n.textContent.trim()))); const d = await wait(() => $('.ds-dlg.is-open'), 2000); if (d) click(d.querySelector('.ds-btn--danger')); await wait(() => !$('.ds-dlg.is-open')); await idle(200); const o = { forgot: DESK.calls.includes('forget') }; DESK.calls = DESK.calls.filter((c) => c !== 'forget'); DESK.st = was; await TAB.refresh(); await idle(200); return o;`);
    ok(r.forgot && HP.sent.some((b) => b.action === 'node-remove' && b.id === 'n-desk'), at + 'a PC that stops sharing before it ever connected takes its node off the server', { r, sent: HP.sent });

    // Access: every exit state in words, slots and expiry; "…" Edit, Switch off, New secret (software), Revoke.
    r = await run(`click($('[data-tab=access]')); await idle(200); const rows = $$('.hp-key').map((n) => n.textContent); const sub = (i) => $$('.hp-key .ds-lrow__sub')[i].textContent; const o = { rows: rows.length, s: [0, 1, 2, 3].map(sub), dots: $$('.hp-key .ds-dot').map((n) => n.className.replace('ds-dot ds-dot--', '')) };
      click($$('.hp-item .hp-more')[0]); await wait(() => $('.ds-menu, .ds-sheet--menu')); o.menu = $$('.ds-mi__title, .ds-sheet--menu .ds-sheet__body > span:first-child').map((n) => n.textContent); key('Escape'); await idle(250); click($$('.hp-item .hp-more')[1]); await wait(() => $('.ds-menu, .ds-sheet--menu')); o.menu2 = $$('.ds-mi__title, .ds-sheet--menu .ds-sheet__body > span:first-child').map((n) => n.textContent); click($$('.ds-mi, .ds-sheet__row').find((n) => /Switch off/.test(n.textContent))); await idle(400); return o;`);
    ok(r.rows === 4 && /Through Home, Standalone homepool · up · 8 slots · expires/.test(r.s[0]) && /using the server · 4 slots · no expiry/.test(r.s[1]) && /none, no node of network/.test(r.s[2]) && /off/.test(r.s[3]) && same(r.dots, ['ok', 'warn', 'bad', 'idle']), at + 'Access: who, through which networks and the exit\'s state (up, using the server, none, off), slots, expiry', r);
    ok(same(r.menu, ['Edit…', 'Switch off', 'New secret…', 'Revoke…']) && same(r.menu2, ['Edit…', 'Switch off', 'Revoke…']) && HP.sent.some((x) => x.action === 'key-update' && x.id === 'k-atlas' && x.key.enabled === false), at + 'a key\'s menu: Edit, Switch off, New secret for software only, Revoke', { r, sent: HP.sent.slice(-2) });
    // One key opened: what it is for, how to use it with Copy, the port block, its slots; a project's key says what it is for.
    r = await run(`click($$('[data-a=key-open]')[0]); await wait(() => $('.hp-khead')); await idle(200); const o = { k: $$('[data-r=keycol] .ds-kv__k').map((n) => n.textContent), copies: $$('[data-r=keycol] [data-a=copy]').length, sects: $$('[data-r=keycol] .ds-sect__t').map((n) => n.textContent), pre: !!$('[data-r=keycol] .ds-pre'), s: sideScroll('') }; return o;`);
    await shot('key');
    r = Object.assign(r, await run(`const o = {}; TAB.back(); await idle(200); click($$('[data-a=key-open]')[1]); await wait(() => $('.hp-khead')); await idle(200); o.p = $('[data-r=keycol]').textContent; o.pc = $$('[data-r=keycol] [data-a=copy]').length; const f = $('[data-r=keycol] [data-a=how-fold]'); o.fold = f && f.getAttribute('aria-expanded'); click(f); await idle(200); o.opened = $$('[data-r=keycol] .ds-kv__k').map((n) => n.textContent).includes('SOCKS5'); o.pc2 = $$('[data-r=keycol] [data-a=copy]').length; TAB.back(); await idle(200); return o;`));
    ok(r.k.includes('SOCKS5') && r.k.includes('Port block') && r.copies >= 5 && same(r.sects, ['How to use it', 'Port block, no login', 'Slots in use']) && r.pre && same(r.s, []), at + 'a software key: its figures, how to use it with Copy, its port block and its slots', r);
    ok(/Every chat of Atlas shop leaves through it, with the MCP tools homepool_proxy and homepool_fetch/.test(r.p) && r.pc === 0 && r.fold === 'false' && r.opened && r.pc2 >= 3, at + 'a project\'s key says what it is for; its proxy lines are folded under How to use it, and open with Copy', r);
    // Give access, with an exact expiry from the shared picker; the secret is shown once with Copy the setup.
    r = await run(`click($('[data-a=add]')); await wait(() => $('.ds-menu, .ds-sheet--menu')); await idle(250); click($$('.ds-mi, .ds-sheet__row').find((n) => /Access/.test(n.textContent))); await wait(() => $('.hp-edit .ds-set')); await idle(200);
      const o = { native: document.querySelectorAll('.hp-edit input[type=date], .hp-edit input[type=time], .hp-edit input[type=datetime-local], select').length, never: ($$('.hp-quick [aria-checked=true]')[0] || {}).textContent };
      put($('[data-f=name] input'), 'price-bot'); $$('.hp-checks input').find((i) => i.value === 'server').click(); click($('.hp-save')); await idle(200); o.err = ($('[data-f=nets] .ds-set__e') || {}).textContent; o.none = CALLS.filter((c) => c[0] === 'POST' && c[1] === '/api/homepool').length;
      $$('.hp-checks input').find((i) => i.value === 'home').click();
      const f = $('.hp-exp .ds-field--datetime'); click(f); const pk = await wait(() => $('.ds-pop--when, .ds-sheet--when')); await idle(300); const days = $$('.ds-when__d').filter((d) => !d.disabled && !d.classList.contains('ds-when__d--far')); const day = days[days.length - 1]; o.day = day.getAttribute('aria-label'); click(day); await idle(100); $$('.ds-when__o')[23].click(); $$('.ds-when__foot .ds-btn').find((x) => x.textContent === 'Done').click(); await wait(() => !$('.ds-pop--when, .ds-sheet--when')); await idle(200);
      o.v = f.value; o.q = $$('.hp-quick [aria-checked=true]').length; click($('.hp-save')); const s = await wait(() => { const x = $('.ds-dlg.is-open'); return x && /shown this once/.test(x.textContent) ? x : null; }); await idle(300); o.secret = s && [...s.querySelectorAll('.ds-kv__k')].map((n) => n.textContent); click([...s.querySelectorAll('.ds-btn')].find((b) => /Copy the setup/.test(b.textContent))); o.copied = COPIED.slice(-1)[0]; click(s.querySelector('[data-ds-dlg=cancel]')); await wait(() => !$('.ds-dlg.is-open')); await idle(300); o.left = !!$('.hp-edit .ds-set'); return o;`);
    const add = HP.sent.find((x) => x.action === 'key-add');
    ok(r.native === 0 && r.never === 'Never' && r.err === 'Pick at least one network', at + 'the access page: no native field, Never at first, and a key with no network is said under its row', r);
    ok(add && HP.sent.filter((x) => x.action === 'key-add').length === 1 && add.key.name === 'price-bot' && same(add.key.networks, ['home']) && r.q === 0 && /T\d\d:\d\d$/.test(r.v) && add.key.expiresAt === new Date(r.v).getTime() && add.key.kind === 'software', at + 'an exact expiry from the shared picker is sent as it was chosen', { r, add });
    ok(same(r.secret, ['User', 'Password', 'SOCKS5', 'HTTP proxy']) && /password: hps_s3cret/.test(r.copied || '') && !r.left, at + 'the secret is shown once, with Copy the setup, and the page closes', r);
    // The same answer again writes nothing, in every view.
    for (const v of ['networks', 'access', 'activity']) {
      r = await run(`click($('[data-tab=${v}]')); await idle(200); const x = await watched(async () => { await TAB.refresh(); await idle(200); await TAB.refresh(); }); return x;`);
      ok(r.n === 0, at + v + ': the same answer again writes nothing', r);
    }
    r = await run(`click($('[data-tab=access]')); await idle(200); click($$('[data-a=key-open]')[0]); await wait(() => $('.hp-khead')); await idle(200); const x = await watched(async () => { await TAB.refresh(); await TAB.refresh(); }); TAB.back(); await idle(200); return x;`);
    ok(r.n === 0, at + 'an open key: the same answer again writes nothing', r);
    // An older server: it says so, never a crash.
    HP.old = true;
    r = await run(`TAB.hide(); document.getElementById('host').textContent = ''; ERRS.length = 0; window.TAB = CrundiHomepool.mount(document.getElementById('host'), HPOPTS); TAB.show(); await wait(() => $('.ds-empty')); await idle(200); return { t: $('.ds-empty').textContent, errs: ERRS.slice() };`);
    HP.old = false;
    ok(/This server does not support Homepool/.test(r.t) && same(r.errs, []), at + 'an older server: "This server does not support Homepool", never a crash', r);
    await run(`TAB.hide(); return 1;`);
  },
});

// ─── PC builder 1: Docker (app/vendor/crundi-docker.js, docs/build/redesign-7c.md 3.7), on fixtures ───
// Seven containers (a Compose stack of three, one whose compose file is gone, a paused and a stopped one), images,
// volumes, networks, four forwards (one orphaned, one to another program), the engine and its disk use. POST /dk-old
// makes it an older server: no forwards, no disk use, no stats.
let dkOld = false, dkStat = 0, dkStarted = null, dkLong = 0, dkBad = false, dkNoUrl = false;
const DK_NOW = Math.floor(Date.now() / 1000);
const dkPort = (pub, priv, type = 'tcp') => ({ ip: pub ? '0.0.0.0' : '', public: pub, private: priv, type });
const dkCtr = (id, name, image, state, status, o = {}) => ({ id, fullId: id + 'f'.repeat(52), name, image, imageId: 'sha256:' + id, command: o.command || '', created: DK_NOW - 86400 * 3, state, status, health: o.health || '', running: state === 'running', project: o.project || '', service: o.service || '', ports: o.ports || [], networks: o.networks || [], mounts: o.mounts || [] });
const DK_CTRS = [
  dkCtr('a1b2c3d4e5f6', 'atlas-web-1', 'nginx:alpine', 'running', 'Up 3 hours', { project: 'atlas', service: 'web', ports: [dkPort(8080, 80), dkPort(0, 443)], networks: [{ name: 'atlas_default', ip: '172.20.0.2' }] }),
  dkCtr('b2c3d4e5f6a1', 'atlas-api-1', 'node:22-slim', 'running', 'Up 3 hours (unhealthy)', { project: 'atlas', service: 'api', health: 'unhealthy', ports: [dkPort(3000, 3000)] }),
  dkCtr('c3d4e5f6a1b2', 'atlas-db-1', 'postgres:16', 'running', 'Up 3 hours (healthy)', { project: 'atlas', service: 'db', health: 'healthy', ports: [dkPort(0, 5432)], mounts: [{ type: 'volume', name: 'atlas_pgdata', destination: '/var/lib/postgresql/data' }] }),
  dkCtr('d4e5f6a1b2c3', 'harbour-app-1', 'ghcr.io/harbour/app:2.4.1', 'exited', 'Exited (0) 2 days ago', { project: 'harbour', service: 'app' }),
  dkCtr('e5f6a1b2c3d4', 'redis', 'redis:7', 'paused', 'Up 5 days (Paused)', { ports: [dkPort(6379, 6379)] }),
  dkCtr('f6a1b2c3d4e5', 'nightly-backup', 'busybox:1.36', 'exited', 'Exited (1) 9 hours ago'),
  dkCtr('a7b8c9d0e1f2', 'scratch-tester', 'alpine:3.20', 'created', 'Created'),
];
const dkStats = (c, i) => (c.running ? { at: Date.now(), cpuPct: [2.4, 61.2, 0.8, 0, 0, 0, 0][i], cpus: 8, memory: [24, 310, 182, 0, 0, 0, 0][i] * 1048576, memoryLimit: 8 * 1073741824, pids: 4, netRx: 1, netTx: 1, blkRead: 1, blkWrite: 1 } : null);
const DK_STACKS = [
  { name: 'atlas', directory: '/srv/atlas', files: ['/srv/atlas/compose.yml'], filesPresent: true, live: 3, total: 3, containers: DK_CTRS.slice(0, 3) },
  { name: 'harbour', directory: '/srv/harbour', files: ['/srv/harbour/docker-compose.yml'], filesPresent: false, live: 0, total: 1, containers: [DK_CTRS[3]] },
];
const dkImg = (id, tags, size, usedBy, days) => ({ id, fullId: 'sha256:' + id + '0'.repeat(52), tags, name: tags[0] || 'ghcr.io/old/thing (untagged)', size, created: DK_NOW - 86400 * days, dangling: !tags.length, usedBy });
const DK_IMAGES = [
  dkImg('11aa22bb33cc', ['nginx:alpine', 'nginx:1.27-alpine'], 52428800, ['atlas-web-1'], 12),
  dkImg('22bb33cc44dd', ['node:22-slim'], 241172480, ['atlas-api-1'], 30),
  dkImg('33cc44dd55ee', ['postgres:16'], 451936256, ['atlas-db-1'], 40),
  dkImg('44dd55ee66ff', ['redis:7'], 121634816, ['redis'], 60),
  dkImg('55ee66ff7788', [], 734003200, [], 90),
  dkImg('66ff77889900', ['busybox:1.36'], 4404019, ['nightly-backup'], 200),
];
const DK_VOLUMES = [
  { name: 'atlas_pgdata', driver: 'local', mountpoint: '/var/lib/docker/volumes/atlas_pgdata/_data', created: '2026-11-02T10:00:00Z', project: 'atlas', anonymous: false, usedBy: ['atlas-db-1'] },
  { name: '9f3c1a2b'.repeat(8), driver: 'local', mountpoint: '/var/lib/docker/volumes/' + '9f3c1a2b'.repeat(8) + '/_data', created: '2026-10-01T10:00:00Z', project: '', anonymous: true, usedBy: [] },
  { name: 'build-cache', driver: 'local', mountpoint: '/var/lib/docker/volumes/build-cache/_data', created: '2026-09-01T10:00:00Z', project: '', anonymous: false, usedBy: [] },
];
const dkNet = (id, name, driver, o = {}) => ({ id, fullId: id + '0'.repeat(52), name, driver, scope: 'local', subnet: o.subnet || '', gateway: o.gateway || '', internal: !!o.internal, builtin: !!o.builtin, project: o.project || '', usedBy: o.usedBy || [] });
const DK_NETS = [
  dkNet('n1n1n1n1n1n1', 'atlas_default', 'bridge', { subnet: '172.20.0.0/16', gateway: '172.20.0.1', project: 'atlas', usedBy: ['atlas-web-1', 'atlas-api-1', 'atlas-db-1'] }),
  dkNet('n2n2n2n2n2n2', 'old_backend', 'bridge', { subnet: '172.21.0.0/16', internal: true }),
  dkNet('n3n3n3n3n3n3', 'bridge', 'bridge', { builtin: true, subnet: '172.17.0.0/16', gateway: '172.17.0.1', usedBy: ['redis'] }),
  dkNet('n4n4n4n4n4n4', 'host', 'host', { builtin: true }),
  dkNet('n5n5n5n5n5n5', 'none', 'null', { builtin: true }),
];
const dkFwd = (host, port, state, o = {}) => ({ host, port, mode: o.mode || 'subdomain', public: !!o.public, project: o.project || '', description: o.description || '', watch: !!o.watch, url: o.mode === 'path' ? 'https://harbour.example.com/tunnel/' + host + '/' : 'https://' + host + '.harbour.example.com', container: o.container || null, listening: state !== 'orphaned', state });
const DK_FWDS = [
  dkFwd('web', 8080, 'container', { project: 'atlas', description: 'Container atlas-web-1', watch: true, container: { name: 'atlas-web-1', running: true, health: '' } }),
  dkFwd('api', 3000, 'container', { project: 'atlas', public: true, container: { name: 'atlas-api-1', running: true, health: 'unhealthy' } }),
  dkFwd('old-preview', 9999, 'orphaned', { mode: 'path', description: 'Last week’s preview' }),
  dkFwd('vite', 5173, 'other', {}),
];
const DK_ENGINE = { version: '27.3.1', apiVersion: '1.47', compose: '2.29.7', os: 'Ubuntu 24.04.1 LTS', kernel: '6.8.0-49-generic', arch: 'x86_64', cpus: 8, memory: 33554432000, storageDriver: 'overlay2', cgroup: 'systemd v2', rootDir: '/var/lib/docker', name: 'harbour', containers: 7, running: 3, paused: 1, stopped: 3, images: 6, warnings: ['WARNING: No swap limit support'] };
const DK_DISK = { images: { count: 6, size: 1605575475, reclaimable: 738407219 }, containers: { count: 7, size: 52428800, reclaimable: 1048576 }, volumes: { count: 3, size: 2147483648, reclaimable: 104857600 }, build: { count: 12, size: 314572800, reclaimable: 314572800 } };
const DK_LOG = ['2026-12-20T09:00:01.123456789Z \u001b[32mINFO\u001b[0m listening on :80', '2026-12-20T09:00:02.000000000Z GET /health 200 1ms', '2026-12-20T09:00:03.000000000Z \u001b[31mERROR\u001b[0m upstream atlas-api-1:3000 timed out', '2026-12-20T09:00:04.000000000Z GET /health 200 2ms', ''].join('\n');
const dkDetail = (c) => ({ ok: true, container: c, overview: { id: c.fullId, name: c.name, image: c.image, imageId: c.imageId, created: '2026-12-17T09:00:00Z', startedAt: dkStarted || '2026-12-20T06:00:00Z', finishedAt: '0001-01-01T00:00:00Z', state: c.state, exitCode: 0, error: '', oomKilled: false, health: c.health, restartCount: 1, restartPolicy: 'unless-stopped', tty: false, entrypoint: '/docker-entrypoint.sh', cmd: 'nginx -g daemon off;', workingDir: '/', user: '', hostname: c.id, ports: c.ports, networks: [{ name: 'atlas_default', ip: '172.20.0.2', gateway: '172.20.0.1', mac: '02:42:ac:14:00:02' }], mounts: [{ type: 'bind', name: '', source: '/srv/atlas/nginx.conf', destination: '/etc/nginx/nginx.conf', rw: false }], env: [{ key: 'NGINX_PORT', value: '80', hidden: false }, { key: 'API_TOKEN', value: '', hidden: true }], labels: { 'com.docker.compose.project': c.project, 'com.docker.compose.service': c.service }, project: c.project, service: c.service }, inspect: { Id: c.fullId, Name: '/' + c.name, State: { Status: c.state, StartedAt: dkStarted || '2026-12-20T06:00:00Z' }, Config: { Image: c.image } } });
const DK_JOBS = {};
TABS.push({
  name: 'Docker', css: ['docker.css'], scripts: ['crundi-forward-form.js', 'crundi-docker.js'],
  api: (m, p, b, q) => {
    if (p === '/dk-old') { dkOld = !!b.on; return { ok: true }; }
    if (p === '/dk-set') { if ('started' in b) dkStarted = b.started; if ('long' in b) dkLong = b.long; if ('bad' in b) dkBad = b.bad; if ('nourl' in b) dkNoUrl = !!b.nourl; return { ok: true }; }
    if (p === '/api/docker/containers/action' && b && b.action === 'restart') dkStarted = '2026-12-20T10:30:00Z';
    if (p === '/api/docker/images/pull' && dkLong) { DK_JOBS.j3 = 0; return { ok: true, job: 'j3' }; }
    if (p === '/api/docker/job' && q.get('id') === 'j3') {
      const n = DK_JOBS.j3 = (DK_JOBS.j3 || 0) + 1;
      if (dkLong === 2) return { ok: true, title: 'pull', text: '', next: 99999, done: true, code: 0 };
      return { ok: true, title: 'pull', text: n === 1 ? Array.from({ length: 80 }, (_, i) => 'layer ' + i + ': Downloading').join('\n') + '\n' : 'more ' + n + '\n', next: n * 1000, done: false, code: null };
    }
    if (p === '/api/docker/status') return { ok: true, installed: true, reachable: true, error: '', version: '27.3.1', apiVersion: '1.47', os: 'linux', arch: 'amd64' };
    if (p === '/api/docker/containers' && m === 'GET' && dkBad) return { ok: false, error: 'The engine did not answer', status: 500 };
    if (p === '/api/docker/containers' && m === 'GET') return { ok: true, containers: q.get('stats') === '1' ? DK_CTRS.map((c, i) => Object.assign({}, c, { stats: dkStats(c, i) })) : DK_CTRS };
    if (p === '/api/docker/containers/detail') { const c = DK_CTRS.find((x) => x.id === q.get('id') || x.name === q.get('id')); return c ? dkDetail(c) : { ok: false, error: 'No such container', status: 404 }; }
    if (p === '/api/docker/containers/logs') return { ok: true, name: 'atlas-web-1', text: DK_LOG };
    if (p === '/api/docker/containers/stats') { if (dkOld) return undefined; dkStat++; return { ok: true, running: true, stats: { at: Date.now(), cpuPct: 2 + (dkStat % 3), cpus: 8, memory: (20 + dkStat) * 1048576, memoryLimit: 8 * 1073741824, pids: 4, netRx: dkStat * 4096, netTx: dkStat * 1024, blkRead: dkStat * 8192, blkWrite: dkStat * 2048 } }; }
    if (p === '/api/docker/containers/action' || p === '/api/docker/containers/rename' || p === '/api/docker/containers/remove') return { ok: true, name: 'atlas-web-1' };
    if (p === '/api/docker/stacks') return { ok: true, stacks: DK_STACKS };
    if (p === '/api/docker/stacks/action') return { ok: true, job: 'j2', command: 'docker compose up -d' };
    if (p === '/api/docker/images') return { ok: true, images: DK_IMAGES };
    if (p === '/api/docker/images/pull') { DK_JOBS.j1 = 0; return { ok: true, job: 'j1' }; }
    if (p === '/api/docker/job') { const n = DK_JOBS[q.get('id')] = (DK_JOBS[q.get('id')] || 0) + 1; return n < 2 ? { ok: true, title: 'pull', text: 'alpine: Pulling from library/nginx\n', next: 34, done: false, code: null } : { ok: true, title: 'pull', text: 'Status: Downloaded newer image for nginx:alpine\n', next: 80, done: true, code: 0 }; }
    if (p === '/api/docker/volumes') return { ok: true, volumes: DK_VOLUMES };
    if (p === '/api/docker/networks') return { ok: true, networks: DK_NETS };
    if (p === '/api/docker/system') return { ok: true, engine: DK_ENGINE };
    if (p === '/api/docker/system/df') return dkOld ? undefined : { ok: true, disk: DK_DISK };
    if (p === '/api/docker/prune') return { ok: true, removed: 2, reclaimed: 1048576 };
    if (p.startsWith('/api/docker/') && /remove$/.test(p)) return { ok: true, name: 'thing' };
    if (p === '/api/docker/forwards') return dkOld ? undefined : { ok: true, forwards: dkNoUrl ? DK_FWDS.map((f) => (f.host === 'vite' ? { ...f, url: '' } : f)) : DK_FWDS, domain: 'harbour.example.com' };
    if (p === '/api/forwards/options') return { ok: true, domain: 'harbour.example.com', choices: [{ id: 'path', available: true }, { id: 'subdomain', available: true, suggestedDomain: 'harbour.example.com' }] };
    if (p === '/api/forwards' && m === 'POST') return { ok: true, forward: { host: b.name, url: 'https://' + b.name + '.harbour.example.com', port: b.port } };
    if (p.startsWith('/api/forwards/')) return { ok: true, forward: DK_FWDS[0] };
    if (p === '/api/projects') return { projects: [{ alias: 'atlas', name: 'atlas' }, { alias: 'harbour', name: 'harbour' }] };
    return undefined;
  },
  mount: `window.TAB = CrundiDocker.mount(document.getElementById('host'), { projects: () => [{ alias: 'atlas', name: 'Atlas shop' }, { alias: 'harbour', name: 'harbour' }], apiFetch: (u, i) => fetch(u, i), poll: false, send: () => false }); TAB.show();`,
  ready: `$$('.dk-v[data-v=containers] .dk-row').length === 7`,
  refresh: `TAB.refresh()`,
  type: `.dk-logbar input`,
  open: `click($('.dk-v[data-v=containers] .ds-lrow')); await wait(() => $('.dk-ov .ds-kv')); click($('.dk-dseg [data-t=logs]'))`,
  opened: `$('.dk-logbar input') && $$('.dk-ln').length > 2`,
  back: `TAB.back()`,
  closed: `!$('.dk-detail') && $('.dk-v[data-v=containers] .dk-row')`,
  more: async ({ run, ok, at, w, mobile, shot, mouse }) => {
    // Going to a view: the segment, or the select under 700.
    const GO = `const vis = (n) => n.getClientRects().length > 0;
      const pick = (label) => wait(() => [...document.querySelectorAll('.ds-sheet__row, .ds-mi')].filter(vis).find((n) => n.textContent.trim().indexOf(label) === 0));
      const go = async (v, label) => { const s = $('.dk-seg [data-v="' + v + '"]'); if (s) click(s); else { click($('.dk-sel')); const r = await pick(label); click(r); } await wait(() => $('.dk-v[data-v="' + v + '"]')); await idle(300); };
      const gone = () => wait(() => !$('.ds-dlg.is-open') && !$('.ds-menu.is-open') && !$('.ds-sheet.is-open'), 3000);
      const posts = (s) => CALLS.filter((c) => c[0] !== 'GET' && c[1].indexOf(s) >= 0).length;`;
    const STILL = `const still = async () => { await idle(300); const st0 = window.setTimeout, si = window.setInterval, rf = window.requestAnimationFrame; let timers = 0, frames = 0, n = 0;
      window.setTimeout = function () { timers++; return st0.apply(window, arguments); }; window.setInterval = function () { timers++; return si.apply(window, arguments); }; window.requestAnimationFrame = function (f) { frames++; return rf.call(window, f); };
      const mo = new MutationObserver((l) => { n += l.length; }); mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
      await new Promise((r) => st0(r, 1200)); mo.disconnect(); window.setTimeout = st0; window.setInterval = si; window.requestAnimationFrame = rf; return { n, timers, frames, anims: document.getAnimations().length }; };`;

    // Every view's rows, the counts, the chips; the tree keeps a fold through a refresh; the engine's version (a gain).
    let r = await run(GO + `const o = {}, V = (v) => '.dk-v[data-v=' + v + '] ';
      o.containers = $$(V('containers') + '.dk-row').length; o.sum = $(V('containers') + '.dk-sum').textContent; o.chips = $$(V('containers') + '.dk-chip').map((n) => n.textContent);
      o.dots = $$(V('containers') + '.ds-lrow .ds-dot').map((n) => n.className.replace('ds-dot ds-dot--', '')); o.subs = $$(V('containers') + '.ds-lrow__sub').map((n) => n.textContent);
      o.count = document.querySelector('.dk-seg [data-v=containers] .ds-seg__n').textContent;
      await go('stacks', 'Stacks'); o.stacks = $$('.dk-tree .ds-tn .ds-tn__label').map((n) => n.textContent); o.stackSub = $$('.dk-tree .ds-tn__sub').map((n) => n.textContent);
      click($$('.dk-tree .ds-tn')[0]); await idle(); o.folded = $$('.dk-tree .ds-tn').length; await TAB.refresh(); await idle(); o.keptFold = $$('.dk-tree .ds-tn').length; click($$('.dk-tree .ds-tn')[0]); await idle(); o.unfolded = $$('.dk-tree .ds-tn').length;
      o.stackMore = $$('.dk-tn__more').length;
      await go('images', 'Images'); o.images = $$(V('images') + '.dk-row').length; o.imgSub = $$(V('images') + '.ds-lrow__sub').map((n) => n.textContent);
      await go('volumes', 'Volumes'); o.volumes = $$(V('volumes') + '.dk-row').length; o.folder = $(V('volumes') + '.ds-lrow__sub').textContent;
      await go('networks', 'Networks'); o.networks = $$(V('networks') + '.dk-row').length; o.netNote = $$(V('networks') + '.ds-lrow__note').map((n) => n.textContent);
      await go('forwards', 'Forwards'); o.forwards = $$(V('forwards') + '.dk-row').length; o.groups = $$(V('forwards') + '.dk-group .ds-sect__t').map((n) => n.textContent); o.fsub = $$(V('forwards') + '.ds-lrow__sub').map((n) => n.textContent); o.fsum = $(V('forwards') + '.dk-sum').textContent;
      await go('system', 'System'); await wait(() => $$('.dk-disk .ds-set').length); o.engine = $$(V('system') + '.ds-kv__r').map((n) => n.textContent).slice(0, 2); o.meta = ($('.dk-meta') || {}).textContent || ''; o.disk = $$('.dk-disk .ds-set .ds-set__l').map((n) => n.textContent); o.refresh = !!$('.dk-bar [aria-label=Refresh]'); o.search = !!$('.dk-bar .ds-search input, .dk-bar .ds-search__open'); o.warn = ($(V('system') + '.ds-alert') || {}).textContent; o.spins = $$(V('system') + '.ds-spin').length;
      return o;`);
    await shot('system');
    await run(GO + `await go('containers', 'Containers'); return 1;`);
    ok(r.containers === 7 && /7 containers · 3 running · 1 paused · 3 stopped · 64.4% CPU, of one core · 516 MB memory/.test(r.sum) && same(r.dots, ['ok', 'warn', 'ok', 'idle', 'warn', 'idle', 'idle']) && r.subs[1].indexOf('Up 3 hours (unhealthy) · node:22-slim · atlas') === 0 && r.count === '7', at + 'containers: a row each with its dot and its state in words, the counts over them', r);
    // The hover's fill goes across the whole row, its chips and its "…" too; on the phone's edge-to-edge rows it has no round corners.
    {
      const p = await run(`const b = $('.dk-v[data-v=containers] .dk-row').querySelector('.ds-lrow__name').getBoundingClientRect(); return { x: Math.round(b.left + 4), y: Math.round(b.top + b.height / 2) };`);
      // A server without a mouse says (hover: none): the page's own hover rules are let through, and the pointer is a real one.
      if (!mobile) { await run(`const open = (l) => { for (const c of l) { if (c.media && c.media.mediaText === '(hover: hover)') c.media.mediaText = 'all'; if (c.cssRules && !c.selectorText) open(c.cssRules); } }; for (const s of document.styleSheets) open(s.cssRules); return 1;`); await mouse({ action: 'move', x: p.x, y: p.y }); }
      const h = await run(`await idle(300); const rows = $$('.dk-v[data-v=containers] .dk-row'), cs = getComputedStyle(rows[0]), at = (n) => { for (; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (c !== 'rgba(0, 0, 0, 0)') return c; } return ''; };
        const probe = document.createElement('i'); probe.style.color = 'var(--bg2)'; rows[0].appendChild(probe); const bg2 = getComputedStyle(probe).color; probe.remove();
        return { bg2, row: cs.backgroundColor, name: at(rows[0].querySelector('.ds-lrow__name')), chips: at(rows[0].querySelector('.dk-row__chips')), more: at(rows[0].querySelector('.dk-row__more')), next: getComputedStyle(rows[1]).backgroundColor, radius: cs.borderTopLeftRadius, line: getComputedStyle(rows[1]).borderTopWidth };`);
      ok(mobile ? h.radius === '0px' && h.line === '1px' : h.row === h.bg2 && h.name === h.bg2 && h.chips === h.bg2 && h.more === h.bg2 && h.next !== h.bg2, at + (mobile ? 'the rows run edge to edge with straight lines between them' : 'the row under the pointer is filled whole: its name, its chips and its "…"'), h);
      await shot('row-hover');
      if (!mobile) await mouse({ action: 'move', x: 2, y: 2 });
    }
    ok(r.chips.indexOf('8080→80') >= 0 && r.chips.indexOf('web') >= 0, at + 'address chips ' + (w >= 760 ? 'beside the rows' : 'under the rows’ words') + ': ports and forwards', r.chips);
    ok(same(r.stacks, ['atlas', 'web', 'api', 'db', 'harbour', 'app']) && r.folded === 3 && r.keptFold === 3 && r.unfolded === 6 && r.stackMore === 2 && /not found on this machine/.test(r.stackSub.join(' | ')) && /nginx:alpine · 8080→80/.test(r.stackSub.join(' | ')), at + 'stacks: a tree that folds its containers (kept through a refresh), each with its image and ports, and a "…"', r);
    ok(r.images === 6 && /untagged/.test(r.imgSub.join('|')) && r.volumes === 3 && /\/var\/lib\/docker\/volumes\/atlas_pgdata\/_data/.test(r.folder) && r.networks === 5 && r.netNote.filter((x) => x === 'built in').length === 3, at + 'images, volumes (with their folder) and networks', r);
    ok(r.forwards === 4 && same(r.groups, ['Nothing behind it', 'Running container', 'Another program']) && /project Atlas shop/.test(r.fsub.join('|')) && /4 forwards · 1 with nothing behind them/.test(r.fsum), at + 'forwards by what is behind them, with their count and project (a gain)', r);
    ok(/^Engine27\.3\.1 \(API 1\.47\)/.test(r.engine[0]) && (w >= 1100 ? r.meta === 'Engine 27.3.1' : r.meta === '') && r.disk.length === 4 && r.refresh && !r.search && /No swap limit/.test(r.warn || '') && r.spins === 0, at + 'System: the engine’s version (in the bar too where there is room), disk use with Clean, Refresh, no filter, no spinner left once loaded', r);

    // A same answer writes nothing, in every view.
    r = await run(GO + `const o = {}; for (const [v, l] of [['stacks', 'Stacks'], ['images', 'Images'], ['volumes', 'Volumes'], ['networks', 'Networks'], ['forwards', 'Forwards'], ['system', 'System'], ['containers', 'Containers']]) { await go(v, l); o[v] = (await watched(async () => { await TAB.refresh(); await idle(200); await TAB.refresh(); })).n; } return o;`);
    ok(Object.values(r).every((n) => n === 0), at + 'in every view the same answer again changes nothing in the page', r);

    // A read that fails over a list already shown: the list stays, and it could not be refreshed (not loaded).
    r = await run(GO + `const set = (b) => fetch('/dk-set', { method: 'POST', body: JSON.stringify(b) }); await set({ bad: true }); await TAB.refresh(); await wait(() => $('.dk-notice .ds-alert')); const o = { said: $('.dk-notice .ds-alert__t').textContent, n: $$('.dk-v[data-v=containers] .dk-row').length }; await set({ bad: false }); click($('.dk-notice .ds-alert__act')); o.gone = !!(await wait(() => !$('.dk-notice .ds-alert'))); return o;`);
    ok(r.said === 'Could not refresh the containers: The engine did not answer' && r.n === 7 && r.gone, at + 'a list that does not refresh stays and says so, with Retry', r);

    // The filter, and "Nothing matches".
    r = await run(GO + `const s = $('.dk-bar .ds-search') || document.querySelector('.dk-bar .ds-search'); if ($('.dk-bar .ds-search__open')) click($('.dk-bar .ds-search__open')); const i = s.input; i.focus(); put(i, 'atlas api'); await idle(); const o = { n: $$('.dk-v[data-v=containers] .dk-row').length }; put(i, 'zzz'); await idle(); o.none = ($('.dk-v[data-v=containers] .ds-empty') || {}).textContent; await go('images', 'Images'); o.other = i.value; await go('containers', 'Containers'); o.back = i.value; i.focus(); put(i, ''); key('Escape'); await idle(); o.all = $$('.dk-v[data-v=containers] .dk-row').length; return o;`);
    ok(r.n === 1 && /Nothing matches “zzz”/.test(r.none || '') && r.other === '' && r.back === 'zzz' && r.all === 7, at + 'the filter narrows the list, says when nothing matches, and each view keeps its own', r);

    // A container's page: its segments, its actions in the bar, the log (marks, Follow), stats only while shown, inspect, shell.
    r = await run(GO + STILL + `click($('.dk-v[data-v=containers] .ds-lrow')); await wait(() => $('.dk-ov .ds-kv'));
      const o = { segs: $$('.dk-dseg .ds-seg__item').map((n) => n.textContent), crumb: ($('.dk-dbar .ds-crumbs__cur') || {}).textContent, acts: $$('.dk-dacts .ds-btn').map((n) => n.textContent.trim()), back: !!$('.dk-dbar .ds-bar__back'), first: ($('.dk-dbar .ds-crumbs__c') || {}).textContent || '', state: ($('.dk-dstate') || {}).textContent || '' };
      o.kv = $$('.dk-ov .ds-kv__k').map((n) => n.textContent).slice(0, 4); o.ports = $$('.dk-ov .dk-portctl .dk-chip').map((n) => n.textContent); o.addFwd = $$('.dk-portctl .ds-btn').map((n) => n.textContent.trim()); o.hidden = $$('.dk-ov .ds-kv__v').some((n) => n.textContent === 'hidden');
      click($('.dk-dseg [data-t=logs]')); await wait(() => $$('.dk-ln').length > 3); o.lines = $$('.dk-ln').length; o.ansi = !!$('.dk-ln .dk-a-32') && !!$('.dk-ln .dk-a-31'); o.once = /read once/.test($('.dk-ln--sys').textContent); o.ts = getComputedStyle(document.querySelector('.dk-ts')).display;
      put($('.dk-logbar input'), 'health'); await idle(400); o.marked = $$('.dk-mark').map((n) => n.textContent); o.shown = $$('.dk-ln').length; put($('.dk-logbar input'), ''); await idle(400);
      const f = $('.dk-logbar [aria-label="Follow the end"]'); click(f); o.follow = f.getAttribute('aria-pressed'); click(f);
      const sc = () => CALLS.filter((c) => c[1].indexOf('/containers/stats') >= 0).length; const s0 = sc();
      click($('.dk-dseg [data-t=stats]')); await wait(() => $$('.dk-chart').length === 4 && sc() - s0 >= 2, 6000); await idle(100); o.charts = $$('.dk-chart .dk-chart__k').map((n) => n.textContent); o.path = ($('.dk-spark__a') || { getAttribute() { return ''; } }).getAttribute('d').length > 10;
      o.statsRead = sc() - s0;
      click($('.dk-dseg [data-t=shell]')); await idle(); o.shell = $('.dk-shellbar').textContent;
      click($('.dk-dseg [data-t=inspect]')); await idle(); o.inspect = ($('.dk-pane--pad .ds-pre__t') || {}).textContent.slice(0, 20);
      const s1 = sc(); click($('.dk-dseg [data-t=overview]')); o.idle = await still(); o.after = sc() - s1;
      return o;`);
    await shot('detail');
    ok(same(r.segs, ['Overview', 'Logs', 'Stats', 'Shell', 'Inspect']) && r.crumb === 'atlas-web-1' && r.back === (w <= 640) && r.first === (w <= 640 ? '' : 'Containers') && r.acts[0] === 'Stop' && (w >= 760 ? same(r.acts, ['Stop', 'Restart', 'Pause']) && /Up 3 hours/.test(r.state) : r.acts.length === 1), at + 'a container’s page: the crumbs (the phone: the arrow and its name), its actions in the bar, Overview Logs Stats Shell Inspect as a segment', r);
    ok(same(r.kv, ['Status', 'Started', 'Restarts', 'Restart policy']) && r.ports.length === 1 && r.ports[0] === 'web' && same(r.addFwd, ['Another']) && r.hidden, at + 'Overview: its state, its ports with their forwards and Add forward, secrets hidden', r);
    ok(r.lines >= 5 && r.ansi && r.once && r.ts === 'none' && same(r.marked, ['health', 'health']) && r.shown === 2 && r.follow === 'false', at + 'Logs: read once without a socket, colours, the filter marks matches, Follow can be turned off', r);
    ok(same(r.charts, ['CPU', 'Memory', 'Network', 'Disk']) && r.path && r.statsRead >= 2 && r.after === 0 && r.idle.n === 0 && r.idle.timers === 0 && r.idle.frames === 0 && r.idle.anims === 0, at + 'Stats: four sparklines, read only while Stats is on screen; after it nothing is drawn', r);
    ok(/terminal component did not load/.test(r.shell) && /^\{\s*"Id"/.test(r.inspect || ''), at + 'Shell says why it cannot open here; Inspect shows the JSON', r);

    // An action that ends something asks first (CrundiDS.ask, never confirm), and Cancel does nothing.
    r = await run(GO + `const o = {}; const b = $$('.dk-dacts .ds-btn').find((n) => n.textContent.trim() === 'Stop'); click(b); const d = await wait(() => $('.ds-dlg.is-open')); o.q = d && d.querySelector('.ds-dlg__t').textContent; o.before = posts('/containers/action');
      d.querySelector('[data-ds-dlg=cancel]').click(); await gone(); o.cancelled = posts('/containers/action');
      await wait(() => b.getAttribute('aria-busy') !== 'true'); click(b); const d2 = await wait(() => $('.ds-dlg.is-open')); d2.querySelector('[data-ds-dlg=ok]').click(); await gone(); await idle(300); o.done = posts('/containers/action'); o.toast = (document.querySelector('.ds-toast') || {}).textContent;
      click($('.dk-dbar [aria-label=More]')); const mi = await pick('Remove…'); if (!mi) return o; click(mi); const f = await wait(() => $('.ds-dlg.is-open')); if (!f) return o; o.rm = f && f.querySelector('.ds-dlg__t').textContent; o.checks = f ? [...f.querySelectorAll('.ds-check')].map((n) => n.textContent.trim()) : []; f.querySelector('[data-ds-dlg=cancel]').click(); await gone();
      o.backed = TAB.back(); await idle(); o.again = TAB.back(); return o;`);
    ok(r.q === 'Stop atlas-web-1?' && r.before === 0 && r.cancelled === 0 && r.done === 1 && /Stopped atlas-web-1/.test(r.toast || '') && r.rm === 'Remove atlas-web-1?' && r.checks.length === 2 && r.backed === true && r.again === false, at + 'Stop asks first and Cancel does nothing; Remove is a form with its two choices; Back goes up once, then says there is nothing', r);
    // F48: after Restart the container's own page shows its new start, without reopening it (Overview and Inspect).
    if (w >= 760) {
      r = await run(GO + `const started = () => { const k = $$('.dk-ov .ds-kv__r').find((x) => /^Started/.test(x.querySelector('.ds-kv__k').textContent)); return k ? k.querySelector('.ds-kv__v').textContent : ''; };
        click($('.dk-v[data-v=containers] .ds-lrow')); await wait(() => $('.dk-ov .ds-kv')); await idle(200); const o = { before: started() };
        click($$('.dk-dacts .ds-btn').find((n) => n.textContent.trim() === 'Restart')); const d = await wait(() => $('.ds-dlg.is-open')); d.querySelector('[data-ds-dlg=ok]').click(); await gone();
        await wait(() => started() !== o.before, 4000).catch(() => 0); o.after = started(); click($('.dk-dseg [data-t=inspect]')); await idle(200); o.inspect = $$('.ds-pre__t').some((x) => /10:30:00/.test(x.textContent)); click($('.dk-dseg [data-t=overview]')); await idle();
        await fetch('/dk-set', { method: 'POST', body: JSON.stringify({ started: null }) }); TAB.back(); await idle(); return o;`);
      ok(r.before && r.after && r.after !== r.before && r.inspect, at + 'F48: after Restart the open page says its new start time in Overview and Inspect, without reopening it', r);
    }

    // A pull's output in the drawer at the foot, which folds away while it runs.
    r = await run(GO + `await go('images', 'Images'); const o = {}; const p = $('.dk-primary .ds-btn'); o.primary = !!p; if (p) click(p); else { click($('.dk-bar [aria-label=More]')); click(await pick('Pull an image')); }
      const f = await wait(() => $('.ds-dlg.is-open')); const i = f.querySelector('input'); i.focus(); put(i, 'nginx:alpine'); f.querySelector('[data-ds-dlg=ok]').click(); await gone();
      await wait(() => $('.dk-job')); o.title = $('.dk-job__t').textContent; o.running = $('.dk-job__s').textContent; click($('.dk-job [aria-expanded]')); o.folded = !$('.dk-job .ds-pre'); click($('.dk-job [aria-expanded]'));
      await wait(() => /Done/.test($('.dk-job__s').textContent), 6000); o.state = $('.dk-job__s').textContent; o.out = $('.dk-job .ds-pre__t').textContent; o.blocks = !$('.ds-scrim.is-open');
      click($('.dk-job [aria-label=Close]')); await idle(); o.closed = !$('.dk-job'); await go('containers', 'Containers'); return o;`);
    ok(r.primary === (w >= 900) && r.title === 'Pull nginx:alpine' && r.running === 'Running' && r.folded && r.state === 'Done' && /Pulling from library\/nginx\nStatus: Downloaded/.test(r.out) && r.blocks && r.closed, at + 'Pull: a form, then its output in a drawer at the foot that folds away while it runs and blocks nothing', r);
    // F11: a running job's output scrolled up stays where it was while it grows (every 700 ms poll pulled it back down).
    r = await run(GO + `const set = (b) => fetch('/dk-set', { method: 'POST', body: JSON.stringify(b) }); await go('images', 'Images'); await set({ long: 1 });
      const p = $('.dk-primary .ds-btn'); if (p) click(p); else { click($('.dk-bar [aria-label=More]')); click(await pick('Pull an image')); }
      const f = await wait(() => $('.ds-dlg.is-open')); put(f.querySelector('input'), 'big:latest'); f.querySelector('[data-ds-dlg=ok]').click(); await gone();
      const t = await wait(() => { const x = $('.dk-job .ds-pre__t'); return x && /layer 79/.test(x.textContent) ? x : null; }); await idle(200);
      const more = () => (t.textContent.match(/more \\d/g) || []).length;
      const o = { end0: t.scrollHeight - t.clientHeight - t.scrollTop <= 24, tall: t.scrollHeight > t.clientHeight + 100 }; t.scrollTop = 0; t.dispatchEvent(new Event('scroll')); const n0 = more();
      await wait(() => more() >= n0 + 2, 6000).catch(() => 0); o.grew = more() - n0; o.top = t.scrollTop;
      await set({ long: 2 }); await wait(() => /Done/.test($('.dk-job__s').textContent), 6000); click($('.dk-job [aria-label=Close]')); await idle(); await set({ long: 0 }); await go('containers', 'Containers'); return o;`);
    ok(r.end0 && r.tall && r.grew >= 2 && r.top < 5, at + 'F11: a running job scrolled up stays where it was while its output grows', r);

    // Forwards: Copy the address, after Open; off with why where there is none yet.
    const FWM = `const more = (name) => click($$('.dk-v[data-v=forwards] .dk-row').find((n) => n.querySelector('.ds-lrow__name').textContent.indexOf(name) === 0).querySelector('.dk-row__more')); const items = async () => { await wait(() => $('.ds-menu, .ds-sheet')); await idle(300); return $$('.ds-mi, .ds-sheet__row').map((n) => [n.textContent.trim(), n.getAttribute('aria-disabled') === 'true']); };`;
    r = await run(GO + FWM + ` const o = {}; await go('forwards', 'Forwards'); more('web'); o.rows = await items(); return o;`);
    await shot('copy');
    r = Object.assign(r, await run(GO + `const o = {}, got = [], was = Object.getOwnPropertyDescriptor(navigator, 'clipboard'); Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (s) => { got.push(s); return Promise.resolve(); } } });
      ${FWM}
      click(await pick('Copy the address')); await idle(200); o.got = got.slice(); await fetch('/dk-set', { method: 'POST', body: JSON.stringify({ nourl: 1 }) }); await TAB.refresh(); await idle(300);
      more('vite'); o.none = await items(); key('Escape'); await idle(300); await fetch('/dk-set', { method: 'POST', body: JSON.stringify({ nourl: 0 }) }); if (was) Object.defineProperty(navigator, 'clipboard', was); else delete navigator.clipboard; await TAB.refresh(); return o;`));
    ok(/^Open web/.test(r.rows[0][0]) && same(r.rows[1], ['Copy the address', false]) && same(r.got, ['https://web.harbour.example.com/']) && same(r.none.slice(0, 2), [['Open viteIt has no address yet', true], ['Copy the addressIt has no address yet', true]]), at + 'a forward’s menu has Copy the address after Open, and says when it has none yet', r);
    // Forwards: a forward's project (a gain), removing the orphaned asks first.
    r = await run(GO + `await go('forwards', 'Forwards'); const o = {}; const row = $$('.dk-v[data-v=forwards] .dk-row').find((n) => n.querySelector('.ds-lrow__name').textContent.indexOf('web') === 0);
      click(row.querySelector('.dk-row__more')); click(await pick('Project')); const f = await wait(() => $('.ds-dlg.is-open')); o.title = f.querySelector('.ds-dlg__t').textContent; click(f.querySelector('.ds-field--select')); click(await pick('harbour')); await idle(200); f.querySelector('[data-ds-dlg=ok]').click(); await gone(); await idle(200);
      o.patch = CALLS.filter((c) => c[0] === 'PATCH').map((c) => c[1]);
      click($('.dk-bar [aria-label=More]')); click(await pick('Remove 1 orphaned')); const d = await wait(() => $('.ds-dlg.is-open')); o.ask = d.querySelector('.ds-dlg__t').textContent + ' ' + d.querySelector('.ds-dlg__p').textContent; d.querySelector('[data-ds-dlg=cancel]').click(); await gone(); o.deleted = CALLS.filter((c) => c[0] === 'DELETE').length;
      await go('containers', 'Containers'); return o;`);
    ok(r.title === 'Which project does web serve?' && same(r.patch, ['/api/forwards/web']) && /^Remove 1 orphaned forward\? Nothing is behind it: old-preview\./.test(r.ask) && r.deleted === 0, at + 'a forward’s project is chosen from a list; Remove orphaned asks first', r);

    // An older server: what it lacks says so, nothing breaks.
    r = await run(GO + `await fetch('/dk-old', { method: 'POST', body: JSON.stringify({ on: true }) }); TAB.hide(); window.TAB = CrundiDocker.mount(document.getElementById('host'), { apiFetch: (u, i) => fetch(u, i), poll: false, send: () => false }); await TAB.show();
      await wait(() => $$('.dk-row').length === 7); const o = {}; await go('forwards', 'Forwards'); o.fwd = ($('.dk-v[data-v=forwards] .ds-empty__t') || {}).textContent; await go('system', 'System'); await wait(() => $('.dk-disk .ds-empty__t')); o.disk = $('.dk-disk .ds-empty__t').textContent;
      await go('containers', 'Containers'); click($('.dk-v[data-v=containers] .ds-lrow')); await wait(() => $('.dk-ov .ds-kv')); click($('.dk-dseg [data-t=stats]')); await wait(() => $('.dk-statsbody .ds-empty__t')); o.stats = $('.dk-statsbody .ds-empty__t').textContent; TAB.back();
      await fetch('/dk-old', { method: 'POST', body: JSON.stringify({ on: false }) }); return o;`);
    ok(r.fwd === 'This server does not support forwards in the Docker tab' && r.disk === 'This server does not support measuring disk use' && /does not support a container’s numbers/.test(r.stats || ''), at + 'an older server: "This server does not support …" where it lacks a route, and nothing breaks', r);
  },
});

// ═══ The frame ═══
const only = process.env.TABS_UI_ONLY || '', shots = process.env.TABS_UI_SHOTS || '';
if (shots) mkdirSync(shots, { recursive: true });
const headless = await import('../src/browser-headless.js');
if (!process.env.CRUNDI_CHROME) {
  // Looked for with the real home folder: a Chrome may be in the home's puppeteer cache.
  if (realHome) process.env.HOME = realHome;
  if (realProfile) process.env.USERPROFILE = realProfile;
  try { const found = headless.findChrome(); if (found) process.env.CRUNDI_CHROME = found; } finally { process.env.HOME = tmp; process.env.USERPROFILE = tmp; }
}
if (!headless.isSupported()) {
  console.log('tabs ui: SKIP, no headless browser on this machine (set CRUNDI_CHROME). NOT verified here.');
} else {
  const { getWebappHtml } = await import('../src/webapp-html.js');
  const { iconPathsFromPage } = await import('../src/icons.js');
  const DSM = await import('../src/design-system.js');
  const main = getWebappHtml('', '1.0.0').replace(/\r\n/g, '\n');
  const iconsJs = DSM.iconsScript(iconPathsFromPage(main));
  const tokens = (/:root\s*\{[\s\S]*?\n\s*\}/.exec(main) || [''])[0];
  // Before anything else on the page: what must never be called, every call to the server, and what a script got wrong.
  // TABS_UI_STALL=<ms>: the page's thread held that long every 5 ms, as on a loaded machine (to show a wait that is a fixed time).
  const STALL = Number(process.env.TABS_UI_STALL) > 0 ? '<script>setInterval(function(){var e=performance.now()+' + Number(process.env.TABS_UI_STALL) + ';while(performance.now()<e){}},5);<\/script>' : '';
  const WATCH = STALL + "<script>window.ASKED=[];window.CALLS=[];window.ERRS=[];['confirm','prompt','alert'].forEach(function(k){window[k]=function(t){ASKED.push(k+': '+t);return k==='prompt'?null:false;};});"
    + "window.addEventListener('error',function(e){ERRS.push(String(e.message));});window.addEventListener('unhandledrejection',function(e){ERRS.push('unhandled: '+String(e.reason&&e.reason.stack||e.reason));});"
    + "(function(){var f=window.fetch;window.fetch=function(u,i){var m=(i&&i.method)||'GET';CALLS.push([m,String(u&&u.url||u)]);return f.apply(window,arguments);};})();<\/script>"
    // What the page still has under way, for settle() (scripts/settle.mjs): a check at rest waits for it, not a fixed time.
    + PAGE_WATCH;
  let tab = null;
  const bare = (t) => '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' + WATCH
    + '<style>' + tokens + '\n' + DSM.DS_CSS + '\n' + (t.css || []).map((f) => read('src', 'design-system', f)).join('\n') + '\nhtml,body{margin:0;height:100%;background:var(--bg0)}#host{height:100vh;display:flex;flex-direction:column;overflow:hidden}</style>'
    + ['crundi-icons.js', 'crundi-ds.js', 'crundi-toast.js', ...(t.scripts || [])].map((f) => '<script src="/vendor/' + f + '"><\/script>').join('') + '</head><body class="ds"><div id="host"></div></body></html>';
  const server = createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), p = u.pathname;
    const send = (type, body, code = 200) => { res.writeHead(code, { 'Content-Type': type }); res.end(body); };
    if (p === '/') return send('text/html; charset=utf-8', tab.page ? main.replace('<head>', '<head>' + WATCH) : bare(tab));
    if (p === '/seed') return send('text/html; charset=utf-8', '<!DOCTYPE html><script>localStorage.clear();sessionStorage.clear();' + (tab.signedOut ? '' : 'localStorage.setItem("crundi_token","tok");localStorage.setItem("crundi_refresh","ref");localStorage.setItem("crundi_last_project","harbour");') + (tab.seed || '') + 'location.replace("/");<\/script>');
    if (p === '/vendor/crundi-icons.js') return send('text/javascript; charset=utf-8', iconsJs);
    const v = /^\/vendor\/((?:fonts\/|whatsnew\/)?[a-z0-9._-]+)$/i.exec(p);
    if (v) { const f = join(root, 'app', 'vendor', v[1]); return existsSync(f) ? send(/\.woff2$/.test(f) ? 'font/woff2' : /\.css$/.test(f) ? 'text/css' : 'text/javascript; charset=utf-8', readFileSync(f)) : send('text/plain', '', 404); }
    let raw = ''; for await (const c of req) raw += c;
    let body = {}; try { body = raw ? JSON.parse(raw) : {}; } catch { /* a file */ }
    // TABS_UI_SLOW=<ms>: every answer that long on its way, as from a loaded server (to show a wait that is a fixed time).
    if (Number(process.env.TABS_UI_SLOW) > 0) await new Promise((r) => setTimeout(r, Number(process.env.TABS_UI_SLOW)));
    const a = tab.api ? await tab.api(req.method, p, body, u.searchParams) : undefined;
    return a === undefined ? send('application/json', JSON.stringify({ ok: false, error: 'Not found' }), 404) : send('application/json', JSON.stringify(a), a && a.status > 399 ? a.status : 200);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const PRE = `
    const wait = async (f, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { let v; try { v = await f(); } catch (e) { v = null; } if (v) return v; await new Promise((r) => (window.__st || setTimeout)(r, 25)); } return null; };
    const $$ = (s) => [...document.querySelectorAll(s)].filter((n) => n.getClientRects().length);
    const $ = (s) => $$(s)[0] || null;
    const click = (n) => n.dispatchEvent(new PointerEvent('click', { bubbles: true, cancelable: true, view: window, pointerType: window.TOUCH ? 'touch' : 'mouse' }));
    const key = (k, o) => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o || {})));
    const put = (n, v) => { n.value = v; n.dispatchEvent(new Event('input', { bubbles: true })); };
    const idle = (ms) => new Promise((r) => (window.__st || setTimeout)(r, ms || 250));
    ${SETTLE}
    const watched = async (f) => { let n = 0; const what = []; const mo = new MutationObserver((l) => { n += l.length; l.slice(0, 3).forEach((m) => what.push(m.type + ' ' + (m.target.className || m.target.nodeName) + ' ' + (m.attributeName || ''))); }); mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true }); await f(); await idle(500); mo.disconnect(); return { n, what: what.slice(0, 6) }; };
    ${SIDE_SCROLL}
  `;
  const keys = [];
  const H = (msg) => headless.handle(msg);
  // Cut off (a timeout, Ctrl+C, output piped into head): the browser is closed first, or it stays running for good.
  let leaving = false;
  const leave = async (code) => {
    if (leaving) return;
    leaving = true;
    const t = setTimeout(() => process.exit(code), 5000);
    await headless.shutdown().catch(() => {});
    clearTimeout(t);
    try { rmSync(tmp, { recursive: true, force: true }); } catch { /* the next clean-up of the temp folder */ }
    process.exit(code);
  };
  for (const [sig, code] of [['SIGTERM', 143], ['SIGINT', 130], ['SIGHUP', 129]]) process.on(sig, () => leave(code));
  process.stdout.on('error', (e) => { if (e.code === 'EPIPE') leave(1); });
  try {
    for (const t of TABS) {
      if (only && t.name !== only) continue;
      tab = t;
      console.log('tabs ui: ' + t.name);
      for (const [w, h, mobile] of [[Number(process.env.TABS_UI_WIDE) || 1280, 900, false], [700, 900, false], [390, 844, true]]) {
        const k = t.name + w, at = t.name + ' at ' + w + ': ';
        while (keys.length) await H({ type: 'browserClose', key: keys.pop() }).catch(() => {});   // one page at a time: a browser has at most 20
        const o = await H({ type: 'browserOpen', key: k, url: base + (t.page ? '/seed' : '/'), width: w, height: h, mobile, dpr: 1 });
        keys.push(k);
        if (!o.ok) { ok(false, at + 'the page opens', o.error); continue; }
        const run = async (code) => {
          const r = await H({ type: 'browserEval', key: k, code: '(async () => { try { return JSON.stringify(await (async () => {' + PRE + code + '})()) || "null"; } catch (e) { return JSON.stringify({ thrown: String(e && e.stack || e) }); } })()' }).catch((e) => ({ ok: false, error: e.message }));
          if (!r.ok) return { thrown: r.error };
          try { return JSON.parse(r.result) ?? {}; } catch { return { thrown: 'unreadable: ' + r.result }; }
        };
        const shot = async (n) => { if (!shots) return; const s = await H({ type: 'browserScreenshot', key: k }); if (s.ok) writeFileSync(join(shots, t.name + '-' + w + (n ? '-' + n : '') + '.png'), Buffer.from(s.data, 'base64')); };
        let r = await run(`await wait(() => window.CrundiDS && document.readyState === 'complete'); window.TOUCH = ${mobile}; window.S0 = null; ${t.mount}; return { up: !!(await wait(() => ${t.ready})) };`);
        ok(r.up, at + 'it draws what the server answered', r);
        if (!r.up) continue;
        await run('await idle(400); return 1;');
        await shot('');
        const everyWidth = async (where) => {
          const x = await run(`const s = sideScroll(${JSON.stringify(t.wide || '')}); if (document.documentElement.scrollWidth > innerWidth + 1) s.push('the page is ' + document.documentElement.scrollWidth); return { s, sel: ${t.page ? "$$('select')" : "document.querySelectorAll('select')"}.length };`);
          ok(same(x.s, []), at + where + 'nothing scrolls sideways', x);
          ok(x.sel === 0, at + where + 'no native select', x);
        };
        await everyWidth('');
        const still = async (where) => {
          const x = await run(`await idle(300); await settle(); const st = window.setTimeout, si = window.setInterval, rf = window.requestAnimationFrame; let timers = 0, frames = 0;
            window.setTimeout = function () { timers++; return st.apply(window, arguments); }; window.setInterval = function () { timers++; return si.apply(window, arguments); }; window.requestAnimationFrame = function (f) { frames++; return rf.call(window, f); };
            let n = 0; const mo = new MutationObserver((l) => { n += l.length; }); mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
            await new Promise((r) => st(r, 1200)); mo.disconnect(); window.setTimeout = st; window.setInterval = si; window.requestAnimationFrame = rf;
            return { changes: n, timers, frames, anims: document.getAnimations().map((a) => (a.animationName || a.transitionProperty) + ' on ' + (a.effect && a.effect.target && a.effect.target.className)) };`);
          ok(x.changes === 0 && x.timers === 0 && x.frames === 0 && same(x.anims, []), at + where + 'at rest nothing is drawn: no change, timer, frame or animation', x);
        };
        if (!t.offline) await still('');     // with no socket the page is reconnecting, and its line says so
        if (t.refresh) {
          r = await run(`const x = await watched(async () => { await (${t.refresh}); await idle(300); await (${t.refresh}); }); return x;`);
          ok(r.n === 0, at + 'the same answer twice again changes nothing in the page', r);
          r = await run(`const boxes = () => $$('*').filter((n) => n.scrollHeight > n.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(n).overflowY)); const b = boxes()[0]; if (b) b.scrollTop = 30; await (${t.refresh}); await idle(300); return { had: !!b, top: b ? b.scrollTop : 0, there: !b || b.isConnected };`);
          ok(!r.had || (r.top === 30 && r.there), at + 'the scroll is kept through a refresh', r);
        }
        if (t.open) {
          r = await run(`${t.open}; const up = !!(await wait(() => ${t.opened})); await idle(300); return { up };`);
          ok(r.up, at + 'a thing opens from the list', r);
          await shot('open');
          await everyWidth('opened, ');
          await still('opened, ');
        }
        if (t.type && t.refresh) {
          r = await run(`const n = $(${JSON.stringify(t.type)}); if (!n) return { none: true }; n.focus(); put(n, ${JSON.stringify(t.typed || 'half typed')}); await (${t.refresh}); await idle(300); const m = $(${JSON.stringify(t.type)}); return { v: m && m.value, focus: document.activeElement === m, same: n === m };`);
          ok(!r.none && r.v === (t.typed || 'half typed') && r.focus, at + 'typed words and the focus are kept through a refresh', r);
        }
        if (t.open) {
          r = await run(`await (${t.back}); return { shut: !!(await wait(() => ${t.closed}, 2000)) };`);
          ok(r.shut, at + 'Back goes one step up, to the list', r);
        }
        // Real mouse input (CDP, as a person's), for what a synthetic event cannot show: a drag.
        const mouse = (m) => H({ type: 'browserMouse', key: k, ...m });
        const touch = (steps) => H({ type: 'browserTouch', key: k, steps });
        if (t.more) await t.more({ run, ok, at, w, h, mobile, shot, same, mouse, touch });
        r = await run('return { asked: ASKED, errs: ERRS };');
        ok(same(r.asked, []), at + 'confirm(), prompt() and alert() were never called', r);
        ok(same(r.errs, []), at + 'no error from a script', r);
      }
    }
  } finally {
    for (const k of keys) await H({ type: 'browserClose', key: k }).catch(() => {});
    await headless.shutdown().catch(() => {});
    server.close();
  }
}

if (realHome) process.env.HOME = realHome;
rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
console.log(`\ntabs ui: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
