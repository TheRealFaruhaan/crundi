#!/usr/bin/env node
// The browser self-check of the design system: what the shared script (app/vendor/crundi-ds.js) and the two dev
// pages (/dev/style, /dev/style/layout) actually do, in a real browser. scripts/test-design-system.mjs holds the
// stylesheet and matches the script's source text; this runs the behaviour: menus, sheets and the arrow keys, the
// sheet's drag with a real finger, touch areas, the folds of the composer bar and the chat header at every width.
//
//   node scripts/ui-capture.mjs seed
//   node scripts/ui-capture.mjs serve --port 4600 &        (a dev Crundi; stop it by its PID afterwards)
//   node scripts/ui-self-check.mjs 4600
//   node scripts/ui-self-check.mjs 4600 --cru [--out <folder>]     (Cru's frames on the main page; see ui-cru-check.mjs)
//   node scripts/ui-self-check.mjs 4600 --widgets                  (the widget frames on /dev/style#widgets; see ui-widgets-check.mjs)
//
// Not in npm run check: it needs Chrome and a running dev Crundi, as scripts/ui-capture.mjs does, and takes about
// five minutes. Run it after any change to crundi-ds.js, ds.css or the dev pages. It uses the server's own headless
// browser module, signs in nowhere (the dev pages need no sign-in), and closes its browser whatever happens.
// Synthetic keys reach the script's own listeners; what the browser itself does with Tab and Enter is a pass by hand.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// The server's own module, loaded with the dev data folder so it never looks at a live one.
process.env.DATA_DIR = join(ROOT, '.dev-data'); process.env.DOTENV_PATH = join(ROOT, '.env.dev');
const browser = await import(pathToFileURL(join(ROOT, 'src', 'browser-headless.js')).href);
// Whatever ends this early, a throw or a signal (kill <pid>, which is how a background run is stopped here, Ctrl C, a
// closed terminal), the browser this started is stopped first: no Chrome and no profile folder is left behind.
// The browser is shut down once, whoever asks first: a stop (the first throw or signal, which prints its line and
// exits 1) or the script's own end (which exits with the run's own code). `stopping` is that one shutdown and the
// exit after it, the only way out from then on. A cause that comes later does nothing but wait for it: the call that
// was in flight failing as Chrome goes, or a signal while the end is already closing the browser (a second shutdown
// would find nothing left to do, return at once, and its exit would cut the first short, with the profile folder
// still in the temp folder). And once stopping, nothing of the checks reaches the browser module again: a call into
// it, new or in flight, never comes back, so no check carries on, no line is printed after the stop's, and no second
// browser is started (the module starts one for any call).
let stopping = null;
const never = new Promise(() => {});
const closeThenExit = (code) => { stopping = browser.shutdown().catch(() => { /* already gone */ }).then(() => process.exit(code)); return stopping; };
const stop = (why) => {
  if (stopping) return stopping;
  console.error(why && why.stack || why);
  return closeThenExit(1);
};
// The script's own end, with the run's own code. A stop that came first keeps its exit.
const end = (code) => stopping || closeThenExit(code);
const call = (msg) => (stopping ? never : browser.handle(msg).then((r) => (stopping ? never : r), (err) => (stopping ? never : Promise.reject(err))));
// A page it opens is whole before anything is asked of it: /dev/style is long since the native widgets section (6b),
// and its floating menus and sheets come at its end.
const loaded = async (key) => {
  for (let i = 0; i < 100; i++) {
    const r = await call({ type: 'browserEval', key, code: 'document.readyState' });
    if (!r || !r.ok || r.result === 'complete' || r.result === '"complete"') return;
    await new Promise((res) => setTimeout(res, 100));
  }
};
const h = {
  handle: (msg) => call(msg).then(async (r) => { if (msg && (msg.type === 'browserOpen' || msg.type === 'browserNavigate') && r && r.ok) await loaded(msg.key); return r; }),
};
process.on('uncaughtException', stop);
process.on('unhandledRejection', stop);
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => stop('stopped by ' + sig + ': the browser is closed'));
const PORT = String(process.argv[2] || '');
// The same ports scripts/ui-capture.mjs refuses: never the live server's or the machine's.
{ const p = parseInt(PORT, 10); if (!/^\d+$/.test(PORT) || p < 1024 || p > 65535 || p === 8888 || (p >= 7480 && p <= 7599)) { console.error('usage: node scripts/ui-self-check.mjs <port of a dev Crundi on 127.0.0.1>'); process.exit(2); } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The Cru set (phase 5, docs/build/redesign-5.md 6.3) on its own: the main page signed in, so it needs a seeded dev
// Crundi (node scripts/ui-capture.mjs seed, then serve). --out <folder> keeps its pictures.
//   node scripts/ui-self-check.mjs 4600 --cru [--out <folder>]
if (process.argv.includes('--cru')) {
  const { runCruSet, cruSetInputs } = await import('./ui-cru-check.mjs');
  const oi = process.argv.indexOf('--out');
  const res = await runCruSet({ h, base: 'http://127.0.0.1:' + PORT, ...cruSetInputs(ROOT), out: oi > 0 ? String(process.argv[oi + 1] || '') : '' });
  const bad = res.filter((r) => !r[1]).length;
  console.log('\n' + (bad ? bad + ' of ' + res.length + ' Cru checks failed.' : 'All ' + res.length + ' Cru checks passed.'));
  await end(bad ? 1 : 0);
}
// The widgets set (phase 6a, docs/build/redesign-6.md 7) on its own: the five frames on /dev/style#widgets at 1440 and 390.
//   node scripts/ui-self-check.mjs 4600 --widgets
if (process.argv.includes('--widgets')) {
  const { runWidgetsSet } = await import('./ui-widgets-check.mjs');
  const res = await runWidgetsSet({ h, base: 'http://127.0.0.1:' + PORT });
  const bad = res.filter((r) => !r[1]).length;
  console.log('\n' + (bad ? bad + ' of ' + res.length + ' widget checks failed.' : 'All ' + res.length + ' widget checks passed.'));
  await end(bad ? 1 : 0);
}
const k = 'keys';
await h.handle({ type: 'browserOpen', key: k, url: 'http://127.0.0.1:' + PORT + '/dev/style', width: 1280, height: 900 });
const ev = async (code) => { const r = await h.handle({ type: 'browserEval', key: k, code }); if (!r.ok) throw new Error(r.error); return r.result; };
const pre = `const key = (k, o) => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o || {}))); const at = () => { const a = document.activeElement; return a ? (a.querySelector('.ds-mi__title') || a).textContent.trim().slice(0, 30) || a.className : ''; };`;
const out = await ev(`(() => { ${pre}
  const r = [];
  const trig = document.querySelector('[data-ds-menu="dsp-menu-perm"]'); const menu = document.getElementById('dsp-menu-perm');
  // Opened by a pointer the menu itself holds focus (no ring), and Down goes to the first item; opened from the keyboard the first item has it.
  trig.click(); const quiet = document.activeElement === menu; key('ArrowDown'); const firstByDown = at() === 'Manual'; key('Escape');
  r.push(['opened by a pointer, the menu holds focus and Down goes to the first item', quiet && firstByDown]);
  trig.focus(); key('Enter'); trig.click();
  r.push(['menu opens on <body> with the scope', !menu.hidden && menu.parentNode === document.body && menu.classList.contains('ds') && menu.classList.contains('is-open')]);
  r.push(['trigger says expanded', trig.getAttribute('aria-expanded') === 'true']);
  r.push(['focus on the first item', at() === 'Manual']);
  key('ArrowDown'); r.push(['Down moves', at() === 'Accept edits']);
  key('End'); r.push(['End reaches the last item, Bypass checks, which can be chosen here', at() === 'Bypass checks' && document.activeElement.getAttribute('aria-disabled') !== 'true' && /Claude never pauses/.test(document.activeElement.textContent)]);
  key('ArrowDown'); r.push(['Down wraps to the first', at() === 'Manual']);
  r.push(['the permission menu has its title and one-line description', menu.querySelector('.ds-menu__title').textContent === 'Permission mode' && menu.querySelector('.ds-menu__desc').textContent === 'How Claude asks before it acts']);
  key('Home'); key('ArrowUp'); r.push(['Up wraps to the last', at() === 'Bypass checks']);
  key('Escape'); r.push(['Esc closes, focus back on the trigger', menu.hidden && document.activeElement === trig && trig.getAttribute('aria-expanded') === 'false']);
  trig.click(); key('ArrowDown'); document.activeElement.click();
  r.push(['choosing an item selects it (demo), closes, focus back', menu.hidden && document.activeElement === trig && menu.querySelector('[aria-checked="true"] .ds-mi__title').textContent === 'Accept edits']);
  trig.click(); document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); r.push(['a press outside closes', menu.hidden]);
  // The same menu on a server that cannot switch to Bypass checks in a running chat: the item is there, greyed, with the reason.
  const trigOff = document.querySelector('[data-ds-menu="dsp-menu-perm-off"]'); const menuOff = document.getElementById('dsp-menu-perm-off');
  trigOff.focus(); trigOff.click(); key('End');
  r.push(['End reaches the unavailable item, which says why', at() === 'Bypass checks' && document.activeElement.getAttribute('aria-disabled') === 'true' && /This server cannot switch to it in a running chat/.test(document.activeElement.textContent)]);
  document.activeElement.click(); r.push(['an unavailable item does nothing', !menuOff.hidden && document.activeElement.getAttribute('aria-checked') === 'false']);
  key('Escape');
  // F59c: with focus outside the items, Up goes to the last and Down to the first.
  trig.focus(); trig.click(); document.activeElement.blur(); key('ArrowUp'); r.push(['with focus outside the items, Up goes to the last item', at() === 'Bypass checks']);
  document.activeElement.blur(); key('ArrowDown'); r.push(['and Down to the first', at() === 'Manual']);
  key('Escape');
  // F72: the model menu says what a change costs, under its list.
  const note = document.querySelector('#dsp-menu-model .ds-menu__note');
  r.push(['the model menu ends in its cost line', !!note && /re-reads the whole conversation once \\(272\\.2k tokens\\)/.test(note.textContent) && !note.nextElementSibling]);
  trig.click(); window.dispatchEvent(new Event('resize')); r.push(['a resize closes', menu.hidden]);
  const later = document.querySelector('[data-ds-menu="dsp-menu-later"]'); later.click(); trig.click();
  r.push(['one menu at a time', document.getElementById('dsp-menu-later').hidden && !menu.hidden]); key('Escape');
  const mr = (() => { later.click(); const m = document.getElementById('dsp-menu-later').getBoundingClientRect(); const t = later.getBoundingClientRect(); key('Escape'); return (Math.abs(m.right - t.right) <= 1 || Math.abs(m.left - 8) <= 1) && m.left >= 8 && m.right <= innerWidth - 8 && (m.top >= t.bottom || m.bottom <= t.top); })();
  r.push(['menu placed by its trigger, end-aligned, inside the viewport', mr]);
  const st = document.querySelector('[data-ds-sheet="dsp-sheet"]'); const sheet = document.getElementById('dsp-sheet'); const scrim = sheet.previousElementSibling;
  st.focus(); st.click();
  r.push(['sheet and scrim open', !sheet.hidden && !scrim.hidden && sheet.classList.contains('is-open')]);
  r.push(['focus on the first row', at().startsWith('Secrets for this chat')]);
  const f = [...sheet.querySelectorAll('button')]; f[f.length - 1].focus(); key('Tab'); r.push(['Tab from the last row stays inside', sheet.contains(document.activeElement) && at().startsWith('Secrets')]);
  key('Tab', { shiftKey: true }); r.push(['Shift Tab from the first goes to the last', at().startsWith('Close panel')]);
  key('Escape'); r.push(['Esc closes, focus back on the opener', sheet.hidden && scrim.hidden && document.activeElement === st]);
  st.click(); scrim.click(); r.push(['a tap on the scrim closes', sheet.hidden]);
  const seg = document.querySelector('.ds-seg[data-ds-demo]'); const items = [...seg.querySelectorAll('.ds-seg__item')];
  items[0].focus(); key('ArrowRight'); r.push(['Right moves focus in a segmented control, not the selection', document.activeElement === items[1] && items[0].getAttribute('aria-checked') === 'true' && items[1].tabIndex === 0]);
  key('ArrowRight'); r.push(['Right wraps', document.activeElement === items[0]]);
  items[1].click(); r.push(['a click selects (demo)', items[1].getAttribute('aria-checked') === 'true' && items[0].getAttribute('aria-checked') === 'false']);
  const tabs = document.querySelector('.ds-tabs[data-ds-demo]'); const ts = [...tabs.querySelectorAll('.ds-tab')];
  ts[0].focus(); key('End'); r.push(['End in tabs', document.activeElement === ts[ts.length - 1] && ts[0].getAttribute('aria-selected') === 'true']);
  document.activeElement.blur(); r.push(['leaving puts the tab stop back on the selected tab', ts[0].tabIndex === 0 && ts[ts.length - 1].tabIndex === -1]);
  // ─── after the first review ───
  const centre = (el) => { const b = el.getBoundingClientRect(); return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); };
  st.click();
  const row = sheet.querySelector('.ds-sheet__row');
  CrundiDS.openMenu(row, menu);
  r.push(['a menu opened from a sheet is over it', menu.contains(centre(menu)) && !sheet.hidden]);
  key('Escape'); r.push(['Esc closes the menu first, the sheet stays', menu.hidden && !sheet.hidden]);
  const swRow = sheet.querySelector('.ds-sheet__row[role="switch"]'); const drawn = swRow.querySelector('.ds-switch');
  const c0 = swRow.getAttribute('aria-checked');
  swRow.querySelector('span').click();
  const c1 = swRow.getAttribute('aria-checked');
  r.push(['a tap on the words of a switch row flips the row', swRow.tagName === 'BUTTON' && c1 !== c0 && drawn.tagName === 'SPAN' && drawn.getAttribute('aria-hidden') === 'true']);
  r.push(['the drawn switch follows the row', drawn.matches('.ds-sheet__row[aria-checked="true"] > .ds-switch') === (c1 === 'true')]);
  swRow.click(); r.push(['a tap anywhere else on the row flips it back', swRow.getAttribute('aria-checked') === c0]);
  key('Escape');
  const comp = document.querySelector('#c-composer .dsp-live .ds-composer'); const ring = (el) => { const c = getComputedStyle(el); return c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0; };
  comp.querySelector('.ds-ib').focus(); r.push(['focus on a tool in the composer: no ring on the box', !ring(comp)]);
  comp.querySelector('.ds-composer__text').focus(); r.push(['focus on the text: the box is ringed', ring(comp)]);
  const fld = [...document.querySelectorAll('#c-field .dsp-live .ds-field')].pop();
  fld.querySelector('.ds-ib').focus(); const a1 = !ring(fld); fld.querySelector('input').focus(); r.push(['the same for a text field with a tool', a1 && ring(fld)]);
  document.activeElement.blur();
  const halves = [...document.querySelectorAll('#c-composer .dsp-grid .ds-composer')].pop().querySelectorAll('.ds-split button');
  r.push(['a disabled composer: both halves of its split button carry disabled', halves.length === 2 && [...halves].every((b) => b.disabled)]);
  const busy = document.querySelector('#c-button .dsp-live .ds-btn[aria-busy="true"]'); let clicks = 0; busy.addEventListener('click', () => { clicks++; }); busy.click();
  r.push(['a busy button swallows a click', clicks === 0]);
  const scrimsBefore = document.querySelectorAll('.ds-scrim').length;
  const made = document.createElement('div'); made.className = 'ds-sheet'; made.hidden = true; made.innerHTML = '<button type="button" class="ds-sheet__row">One</button>'; document.body.appendChild(made);
  CrundiDS.openSheet(made); CrundiDS.closeSheet(); CrundiDS.openSheet(made); CrundiDS.closeSheet(); CrundiDS.openSheet(made); CrundiDS.closeSheet();
  r.push(['a sheet with no scrim gets one, once, directly before it, opened three times', made.previousElementSibling.classList.contains('ds-scrim') && !made.previousElementSibling.previousElementSibling.classList.contains('ds-scrim') && document.querySelectorAll('.ds-scrim').length === scrimsBefore + 1]);
  made.previousElementSibling.remove(); made.remove();
  const ultra = document.querySelector('#dsp-menu-model .ds-mi--switch'); const u0 = ultra.getAttribute('aria-checked'); ultra.click();
  r.push(['the Ultracode item is a button that flips, its switch following', ultra.tagName === 'BUTTON' && ultra.getAttribute('role') === 'menuitemcheckbox' && ultra.getAttribute('aria-checked') !== u0 && ultra.querySelector('.ds-switch').matches('.ds-mi[aria-checked="true"] > .ds-switch') === (u0 !== 'true')]);
  const subRow = [...document.querySelectorAll('#c-row .ds-row')].find((x) => x.querySelector('.ds-row__sub')); const nm = subRow.querySelector('.ds-row__name'), sb = subRow.querySelector('.ds-row__sub');
  r.push(['in a 220 row the name is whole and the sub line gives way', nm.scrollWidth <= nm.clientWidth + 1 && sb.scrollWidth > sb.clientWidth + 1]);
  const sw = document.querySelector('.ds-switch[data-ds-demo]'); const was = sw.getAttribute('aria-checked'); sw.click(); r.push(['switch flips (demo)', sw.getAttribute('aria-checked') !== was]);
  return JSON.stringify(r);
})()`);
let bad = 0;
for (const [what, ok] of JSON.parse(out)) { console.log((ok ? 'ok    ' : 'FAIL  ') + what); if (!ok) bad++; }

// ─── the full review: F58, F59, F67, F73, F74, F78 ───
const full = JSON.parse(await ev(`(async () => { ${pre}
  const r = []; const root = document.documentElement; const frame = () => new Promise((d) => requestAnimationFrame(() => requestAnimationFrame(d)));
  const trig = document.querySelector('[data-ds-menu="dsp-menu-perm"]'); const menu = document.getElementById('dsp-menu-perm');
  const st = document.querySelector('[data-ds-sheet="dsp-sheet"]'); const sheet = document.getElementById('dsp-sheet');
  const tab = () => { const e = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }); document.body.dispatchEvent(e); return e.defaultPrevented; };
  // F58: a sheet removed from the page while open.
  const made = () => { const el = document.createElement('div'); el.className = 'ds-sheet'; el.hidden = true; el.innerHTML = '<button type="button" class="ds-sheet__row">One</button>'; document.body.appendChild(el); return el; };
  let m1 = made(); CrundiDS.openSheet(m1); const scrim1 = m1.previousElementSibling; const locked = root.style.overflow === 'hidden';
  m1.remove();
  const swallowed = tab();
  r.push(['a sheet removed while open: at the next key the page scrolls again, its scrim is gone and Tab is not swallowed', locked && root.style.overflow === '' && root.style.paddingRight === '' && !scrim1.isConnected && !swallowed]);
  m1 = made(); CrundiDS.openSheet(m1); const scrim2 = m1.previousElementSibling; m1.remove(); await new Promise((d) => setTimeout(d, 0));
  r.push(['and without any key or click: the script sees it leave and lets the page go', root.style.overflow === '' && !scrim2.isConnected]);
  // A scrim the screen wrote itself stays in the page, hidden.
  const own = document.createElement('div'); own.className = 'ds-scrim'; own.hidden = true; document.body.appendChild(own); m1 = made(); CrundiDS.openSheet(m1); m1.remove(); await new Promise((d) => setTimeout(d, 0));
  r.push(['a scrim the screen wrote itself is hidden, not removed', own.isConnected && own.hidden && root.style.overflow === '']); own.remove();
  // A menu removed while open.
  const mm = document.createElement('div'); mm.className = 'ds-menu'; mm.hidden = true; mm.innerHTML = '<button type="button" class="ds-mi">One</button>'; document.body.appendChild(mm);
  CrundiDS.openMenu(trig, mm); mm.remove(); await new Promise((d) => setTimeout(d, 0));
  r.push(['a menu removed while open: its trigger no longer says expanded', trig.getAttribute('aria-expanded') === 'false']);
  trig.focus(); trig.click(); r.push(['and the next menu opens as usual', !menu.hidden && at() === 'Manual']); key('Escape');
  // F59a: only a scroll that moves the trigger closes the menu.
  const box = document.createElement('div'); box.style.cssText = 'position:fixed;left:0;top:0;width:40px;height:40px;overflow:auto'; box.innerHTML = '<div style="height:400px"></div>'; document.body.appendChild(box);
  trig.scrollIntoView({ block: 'center' }); await frame();
  trig.click(); box.scrollTop = 120; await frame(); await frame();
  r.push(['something else on the screen scrolls: the menu stays open', box.scrollTop === 120 && !menu.hidden]);
  window.scrollBy(0, 40); await frame(); await frame();
  r.push(['the page scrolls: the menu closes', menu.hidden]); box.remove();
  const wrap = trig.parentElement; trig.click(); wrap.dispatchEvent(new Event('scroll')); r.push(['something round the trigger scrolls: the menu closes', menu.hidden]);
  // F59b: a sheet opened from a menu item gives focus back to the menu's trigger.
  trig.focus(); trig.click(); const item = document.activeElement; CrundiDS.openSheet(sheet);
  const closedMenu = menu.hidden && menu.contains(item); CrundiDS.closeSheet();
  r.push(['a sheet opened from a menu item: the menu closes, and when the sheet closes focus is on the menu\\'s trigger', closedMenu && sheet.hidden && document.activeElement === trig]);
  // F67: a disabled composer and a disabled field with a tool are faded once.
  const through = (el, box) => { let o = 1; for (let n = el; n && n !== box.parentElement; n = n.parentElement) o *= parseFloat(getComputedStyle(n).opacity); return Math.round(o * 100) / 100; };
  const dc = [...document.querySelectorAll('#c-composer .dsp-grid .ds-composer')].pop();
  const tools = [...dc.querySelectorAll('.ds-composer__bar button')]; const seen = tools.map((t) => through(t, dc));
  r.push(['a disabled composer is at 40% once: the box ' + getComputedStyle(dc).opacity + ', its ' + tools.length + ' tools ' + [...new Set(seen)].join(', '), getComputedStyle(dc).opacity === '0.4' && tools.length === 7 && tools.every((t) => t.disabled) && seen.every((o) => o === 0.4)]);
  const df = [...document.querySelectorAll('#c-field .dsp-grid .ds-field')].filter((f) => f.querySelector('.ds-ib') && f.querySelector('input:disabled')).pop(); const clear = df.querySelector('.ds-ib');
  r.push(['a disabled field with a tool: the box 40%, the tool with it (' + through(clear, df) + ')', getComputedStyle(df).opacity === '0.4' && clear.disabled && through(clear, df) === 0.4]);
  const byClass = dc.cloneNode(true); byClass.classList.add('is-disabled'); byClass.querySelectorAll('[disabled]').forEach((x) => { x.removeAttribute('disabled'); x.classList.add('is-disabled'); }); dc.parentElement.appendChild(byClass);
  const seenC = [...byClass.querySelectorAll('.ds-composer__bar button')].map((t) => through(t, byClass));
  r.push(['the same by class alone (is-disabled): ' + [...new Set(seenC)].join(', '), getComputedStyle(byClass).opacity === '0.4' && seenC.every((o) => o === 0.4)]); byClass.remove();
  // F96: the box disabled by its attribute, a tool inside disabled by class only.
  const mixF = df.cloneNode(true); const mtF = mixF.querySelector('.ds-ib'); mtF.removeAttribute('disabled'); mtF.classList.add('is-disabled'); df.parentElement.appendChild(mixF);
  const mixC = dc.cloneNode(true); const mtC = [...mixC.querySelectorAll('.ds-composer__bar button')]; mtC.forEach((x) => { x.removeAttribute('disabled'); x.classList.add('is-disabled'); }); dc.parentElement.appendChild(mixC);
  const seenM = mtC.map((t) => through(t, mixC));
  r.push(['a field and a composer disabled by the attribute, their tools by class only: still 40% once (field tool ' + through(mtF, mixF) + ', composer tools ' + [...new Set(seenM)].join(', ') + ')', mixF.querySelector('input').disabled && through(mtF, mixF) === 0.4 && mixC.querySelector('textarea').disabled && seenM.length === 7 && seenM.every((o) => o === 0.4)]);
  mixF.remove(); mixC.remove();
  // F150: a spinner left in a button that is no longer busy does not show.
  const bb = document.querySelector('#c-button .dsp-live .ds-btn[aria-busy="true"]'); const sp = bb.querySelector('.ds-spin'); const shown = getComputedStyle(sp).display;
  bb.removeAttribute('aria-busy'); const after = getComputedStyle(sp).display; bb.setAttribute('aria-busy', 'true');
  r.push(['a busy button shows its spinner (' + shown + '); once it is no longer busy the spinner left in it does not show (' + after + ')', shown !== 'none' && after === 'none' && getComputedStyle(sp).display !== 'none']);
  // F161: a card's gaps are explicit: 6 between the title and the body, 12 above the meta, also when the title stands alone over it.
  const card = document.querySelector('#c-card .ds-card').cloneNode(true); card.querySelector('.ds-card__body').remove(); document.querySelector('#c-card .ds-card').parentElement.appendChild(card);
  const gapTM = Math.round((card.querySelector('.ds-card__meta').getBoundingClientRect().top - card.querySelector('.ds-card__title').getBoundingClientRect().bottom) * 10) / 10; card.remove();
  const full = document.querySelector('#c-card .ds-card'); const gapTB = Math.round((full.querySelector('.ds-card__body').getBoundingClientRect().top - full.querySelector('.ds-card__title').getBoundingClientRect().bottom) * 10) / 10;
  const gapBM = Math.round((full.querySelector('.ds-card__meta').getBoundingClientRect().top - full.querySelector('.ds-card__body').getBoundingClientRect().bottom) * 10) / 10;
  r.push(['a card: ' + gapTB + ' between the title and the body, ' + gapBM + ' above the meta, and ' + gapTM + ' between a title and a meta with no body', gapTB === 6 && gapBM === 12 && gapTM === 12]);
  // F73: nested radii.
  const rad = (el) => getComputedStyle(el).borderTopLeftRadius;
  r.push(['a menu item is radius 6 in a menu of 12 with 6 padding; a sheet row 8 in a sheet of 16 with 8', rad(menu.querySelector('.ds-mi')) === '6px' && rad(menu) === '12px' && getComputedStyle(menu).paddingTop === '6px' && rad(sheet.querySelector('.ds-sheet__row')) === '8px' && rad(sheet) === '16px' && getComputedStyle(sheet).paddingLeft === '8px']);
  // F74: the row icon button's icon.
  const rib = document.querySelector('#c-ib .dsp-grid .ds-ib--row .ic'); r.push(['the row icon button draws a 13 icon', getComputedStyle(rib).width === '13px' && getComputedStyle(rib).height === '13px']);
  // F78: Tab goes from live example to live example.
  const stops = [...document.querySelectorAll('button, a[href], input, textarea, [tabindex]')].filter((e) => !e.disabled && e.tabIndex >= 0 && e.getClientRects().length && !e.closest('[inert]'));
  const inGrid = [...document.querySelectorAll('.dsp-cell button, .dsp-cell input, .dsp-cell textarea, .dsp-cell a')];
  r.push(['no specimen is a tab stop: ' + stops.length + ' stops on the page (the live demos and the contents), ' + inGrid.length + ' specimens all inert', inGrid.length > 150 && inGrid.every((e) => e.closest('[inert]')) && stops.every((e) => !e.closest('.dsp-cell, .dsp-static, .dsp-frame')) && stops.length < 120]);
  return JSON.stringify(r);
})()`));
for (const [what, ok] of full) { console.log((ok ? 'ok    ' : 'FAIL  ') + what); if (!ok) bad++; }

// A window too low for the menu: it stays inside and scrolls.
await h.handle({ type: 'browserResize', key: k, width: 1280, height: 230 });
const low = JSON.parse(await ev(`(() => { ${pre}
  const trig = document.querySelector('[data-ds-menu="dsp-menu-perm"]'); const menu = document.getElementById('dsp-menu-perm');
  trig.scrollIntoView({ block: 'start' }); trig.click();
  const top = parseFloat(menu.style.top); key('End'); const f = document.activeElement.getBoundingClientRect(); const mb = menu.getBoundingClientRect();
  const r = [['a menu taller than the window stays inside it and scrolls', top >= 8 && top + menu.offsetHeight <= innerHeight - 8 && menu.scrollHeight > menu.clientHeight],
    ['End brings the last item into view', at() === 'Bypass checks' && f.bottom <= mb.bottom + 1 && f.top >= mb.top - 1]];
  key('Escape'); return JSON.stringify(r); })()`));
for (const [what, ok] of low) { console.log((ok ? 'ok    ' : 'FAIL  ') + what); if (!ok) bad++; }
{
  // A real wheel, turned well past the menu's end: the menu stays and the page under it does not move.
  const at = JSON.parse(await ev(`(() => { const trig = document.querySelector('[data-ds-menu="dsp-menu-perm"]'); trig.scrollIntoView({ block: 'start' }); return new Promise((done) => setTimeout(() => { trig.click(); const b = document.getElementById('dsp-menu-perm').getBoundingClientRect(); done(JSON.stringify({ x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2), page: scrollY })); }, 300)); })()`));
  await sleep(400);
  await h.handle({ type: 'browserWheel', key: k, x: at.x, y: at.y, ticks: Array.from({ length: 10 }, () => ({ dy: 120, wait: 60 })) });
  await sleep(300);
  const after = JSON.parse(await ev(`(() => { const menu = document.getElementById('dsp-menu-perm'); return JSON.stringify({ open: !menu.hidden, atEnd: menu.scrollTop + menu.clientHeight >= menu.scrollHeight - 1, scrolled: menu.scrollTop > 0, page: scrollY }); })()`));
  const good = after.open && after.scrolled && after.atEnd && after.page === at.page;
  console.log((good ? 'ok    ' : 'FAIL  ') + 'a wheel turned past a tall menu\'s end: the menu stays open and the page does not move'); if (!good) bad++;
  await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); 'ok'`);
}

// Touch, at phone width: no hit area takes a neighbour's taps.
const m = 'keys-touch';
await h.handle({ type: 'browserOpen', key: m, url: 'http://127.0.0.1:' + PORT + '/dev/style', width: 390, height: 844, mobile: true, dpr: 2 });
const evm = async (code) => { const r = await h.handle({ type: 'browserEval', key: m, code }); if (!r.ok) throw new Error(r.error); return r.result; };
const touch = JSON.parse(await evm(`(() => {
  const r = []; const hit = (x, y) => document.elementFromPoint(x, y);
  const seg = [...document.querySelectorAll('#c-seg .dsp-live .ds-seg')].pop(); seg.scrollIntoView({ block: 'center' });
  const items = [...seg.querySelectorAll('.ds-seg__item')]; const month = items[2], all = items[3]; const mb = month.getBoundingClientRect(), ab = all.getBoundingClientRect();
  r.push(['coarse pointer in this page', matchMedia('(pointer: coarse)').matches]);
  r.push(['the right edge of Month is Month, the left edge of All is All', hit(mb.right - 1, mb.top + mb.height / 2) === month && hit(ab.left + 1, ab.top + ab.height / 2) === all]);
  r.push(['a segmented item is 44 high to the finger', hit(mb.left + mb.width / 2, mb.top - 8) === month && hit(mb.left + mb.width / 2, mb.bottom + 8) === month]);
  const comp = document.querySelector('#c-composer .dsp-live .ds-composer'); comp.scrollIntoView({ block: 'center' });
  const voice = comp.querySelector('.ds-ib[title="Voice input"]'), send = comp.querySelector('.ds-split__main'), more = comp.querySelector('.ds-split__more');
  const vb = voice.getBoundingClientRect(), sb = send.getBoundingClientRect(), xb = more.getBoundingClientRect();
  r.push(['the right edge of Voice input is Voice input, the left edge of Send is Send', hit(vb.right - 1, vb.top + vb.height / 2) === voice && hit(sb.left + 1, sb.top + sb.height / 2) === send]);
  r.push(['Send and Send later keep their own halves', hit(sb.right - 1, sb.top + sb.height / 2) === send && hit(xb.left + 1, xb.top + xb.height / 2) === more]);
  const fld = document.querySelector('#c-field .dsp-live .ds-field'); fld.scrollIntoView({ block: 'center' }); const fb = fld.getBoundingClientRect();
  r.push(['a text field is 44 high to the finger', fld.contains(hit(fb.left + 40, fb.top - 2)) && fld.contains(hit(fb.left + 40, fb.bottom + 1))]);
  return JSON.stringify(r); })()`));
for (const [what, ok] of touch) { console.log((ok ? 'ok    ' : 'FAIL  ') + what); if (!ok) bad++; }

// The full review, at touch: F68 (menu items 44 high), F74 (the row icon button 44 wide), F77 (nothing scrolls sideways inside its block).
const touch3 = JSON.parse(await evm(`(async () => {
  const r = []; const hit = (x, y) => document.elementFromPoint(x, y); const frame = () => new Promise((d) => requestAnimationFrame(() => requestAnimationFrame(d)));
  const later = document.querySelector('[data-ds-menu="dsp-menu-later"]'); later.scrollIntoView({ block: 'center' }); await frame(); later.click(); await new Promise((d) => setTimeout(d, 260));
  const lm = document.getElementById('dsp-menu-later'); const items = [...lm.querySelectorAll('.ds-mi')];
  const hs = items.map((i) => Math.round(i.getBoundingClientRect().height)); const mid = items.map((i) => { const a = i.getBoundingClientRect(), t = i.querySelector('.ds-mi__title').getBoundingClientRect(), v = i.querySelector('.ds-mi__value'); const vb = v ? v.getBoundingClientRect() : t; return Math.max(Math.abs((a.top + a.bottom) / 2 - (t.top + t.bottom) / 2), Math.abs((a.top + a.bottom) / 2 - (vb.top + vb.bottom) / 2)); });
  const xs = items.map((i) => Math.round(i.querySelector('.ds-mi__title').getBoundingClientRect().left));
  r.push(['on touch the four Send later items are ' + hs.join(', ') + ' high, each title and value centred', items.length === 4 && hs.every((h) => h >= 44) && mid.every((d) => d <= 1)]);
  r.push(['their titles start on one line (x ' + [...new Set(xs)].join(', ') + ')', new Set(xs).size === 1]);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  const perm = document.querySelector('[data-ds-menu="dsp-menu-perm"]'); perm.scrollIntoView({ block: 'center' }); await frame(); perm.click(); await new Promise((d) => setTimeout(d, 260));
  const ph = [...document.querySelectorAll('#dsp-menu-perm .ds-mi')].map((i) => Math.round(i.getBoundingClientRect().height));
  r.push(['items with a description are ' + [...new Set(ph)].join(', ') + ' high', ph.length === 6 && ph.every((h) => h >= 44)]);
  { const its = [...document.querySelectorAll('#dsp-menu-perm .ds-mi')]; const name = (i) => i.querySelector('.ds-mi__title').textContent; const cap = (i) => i.querySelector('.ds-kbd').textContent;
    r.push(['the permission menu has six modes, Don\\'t ask fifth and Bypass checks last under the separator, keycaps 1 to 6: ' + its.map(name).join(', '), its.map(name).join('|') === 'Manual|Accept edits|Plan|Auto|Don\\'t ask|Bypass checks' && its.map(cap).join('') === '123456' && its[4].nextElementSibling.classList.contains('ds-menu__sep') && /Never asks\\. Anything not already allowed is refused\\./.test(its[4].textContent)]); }
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  const fld = [...document.querySelectorAll('#c-field .dsp-live .ds-field')].pop(); fld.scrollIntoView({ block: 'center' }); await frame();
  const x = fld.querySelector('.ds-ib--row'); const xb = x.getBoundingClientRect(); const area = getComputedStyle(x, '::before');
  r.push(['the 24 row icon button at a field\\'s end is ' + Math.round(parseFloat(area.width)) + ' wide and ' + Math.round(parseFloat(area.height)) + ' high to the finger, between the input and the field\\'s edge, never on the input', parseFloat(area.width) >= 44 && parseFloat(area.height) >= 44 && hit(xb.left - 7, xb.top + xb.height / 2) === x && hit(xb.right + 11, xb.top + xb.height / 2) === x && hit(xb.left - 9, xb.top + xb.height / 2) === fld.querySelector('input')]);
  const SIDEWAYS = ['wv-graph', 'wv-tscroll', 'wv-log__lines', 'wv-code__t', 'wv-heat__body', 'wv-tabs__bar', 'wv-choice__seg'];
  const wide = [...document.querySelectorAll('.dsp-block *, .dsp-sec > *, .dsp-tablewrap, .dsp-table')].filter((e) => e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX) && !e.closest('.ds-menu, .ds-sheet') && !e.classList.contains('ds-strip') && !SIDEWAYS.some((c) => e.classList.contains(c))).map((e) => e.className + ' ' + e.scrollWidth + ' in ' + e.clientWidth);
  // A strip (ds-strip) is made to scroll sideways, inside itself: its chips run on past its edge. So are a native
  // widget's wide blocks (docs/design-system.md, "A graph wider than its block"): a graph, a wide table, an unwrapped
  // log or code, a heatmap, tabs and a segmented choice, each inside its own block.
  r.push(['nothing scrolls sideways inside its block at 390, but a strip inside itself' + (wide.length ? ' (' + wide.slice(0, 4).join('; ') + ')' : ''), wide.length === 0]);
  const tb = document.querySelector('.dsp-table'); const row = tb.querySelector('tbody tr'); 
  r.push(['the old names table is stacked: ' + Math.round(tb.getBoundingClientRect().width) + ' wide, a block per name', tb.getBoundingClientRect().width <= innerWidth - 32 + 1 && getComputedStyle(row).display === 'grid' && getComputedStyle(tb.querySelector('thead')).display === 'none']);
  const segs = [...document.querySelectorAll('#c-seg .dsp-live .ds-seg')].map((e) => e.getBoundingClientRect()); const lv = document.querySelector('#c-seg .dsp-live').getBoundingClientRect();
  r.push(['the two live segmented controls and the live tabs are whole inside their block, wrapping where they must', segs.length === 2 && segs.every((b) => b.left >= lv.left - 0.5 && b.right <= lv.right + 0.5) && (segs[1].top >= segs[0].bottom || segs[1].left >= segs[0].right)]);
  return JSON.stringify(r); })()`));
for (const [what, ok] of touch3) { console.log((ok ? 'ok    ' : 'FAIL  ') + what); if (!ok) bad++; }

// The second review, at touch.
const touch2 = JSON.parse(await evm(`(() => {
  const r = []; const hit = (x, y) => document.elementFromPoint(x, y);
  const comp = document.querySelector('#c-composer .dsp-live .ds-composer'); comp.scrollIntoView({ block: 'center' });
  const text = comp.querySelector('.ds-composer__text'); const tb = text.getBoundingClientRect();
  const tools = [...comp.querySelectorAll('.ds-composer__bar .ds-ib, .ds-composer__bar .ds-pill--select, .ds-composer__bar .ds-split__main, .ds-composer__bar .ds-split__more')];
  const stolen = [];
  for (const t of tools) { const b = t.getBoundingClientRect(); for (const up of [1, 4, 7]) { if (hit(b.left + b.width / 2, tb.bottom - up) !== text) stolen.push((t.title || t.textContent.trim()) + ' at ' + up); } }
  r.push(['a tap on the last line of the composer text, over any tool, lands in the text' + (stolen.length ? ' (' + stolen.join(', ') + ')' : ''), tools.length === 6 && stolen.length === 0]);
  const send = comp.querySelector('.ds-split__main'); const sb = send.getBoundingClientRect();
  r.push(['the tools are still 44 high to the finger, downwards', hit(sb.left + sb.width / 2, sb.top + 43) === send]);
  const bg = (el) => getComputedStyle(el).backgroundColor; const clear = 'rgba(0, 0, 0, 0)';
  const on = [...document.querySelectorAll('#c-menu .dsp-grid .ds-mi--switch[aria-checked="true"]')];
  r.push(['a switch item that is on: no fill at rest, a fill on hover, focus and press', on.length === 4 && bg(on[0]) === clear && on.slice(1).every((x) => bg(x) !== clear)]);
  const drawn = document.querySelector('#c-menu .ds-mi > .ds-switch'), rowDrawn = document.querySelector('.ds-sheet__row > .ds-switch'), real = document.querySelector('#c-switch button.ds-switch');
  r.push(['a drawn switch has no touch area, a real one has', getComputedStyle(drawn, '::before').content === 'none' && getComputedStyle(rowDrawn, '::before').content === 'none' && getComputedStyle(real, '::before').content !== 'none']);
  return JSON.stringify(r); })()`));
for (const [what, ok] of touch2) { console.log((ok ? 'ok    ' : 'FAIL  ') + what); if (!ok) bad++; }

// Every control's own edges hit itself: no hit area of a neighbour lies on it.
const SWEEP = `(async () => {
  const hit = (x, y) => document.elementFromPoint(x, y);
  const els = [...document.querySelectorAll('button, a[href], input, textarea, [role="switch"], [role="tab"], [role="radio"], [role^="menuitem"]')].filter((e) => !e.disabled && e.getClientRects().length && !e.closest('[inert]'));
  let tried = 0; const lost = [];
  for (const el of els) {
    if (document.documentElement.scrollHeight > innerHeight + 4) el.scrollIntoView({ block: 'center' });
    const b = el.getBoundingClientRect();
    if (b.width < 2 || b.height < 2 || b.left < 0 || b.top < 0 || b.right > innerWidth || b.bottom > innerHeight) continue;
    const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
    // A link in running text is an inline box: the next letter, kerned against its last one (the "." after "link"),
    // can lie over its last pixel. Its own paragraph there is the text, not a neighbour's hit area.
    const inline = el.matches('a[href]') && getComputedStyle(el).display === 'inline';
    const own = (h) => !!h && (el.contains(h) || h.contains(el) && (h.matches('label') || inline && h === el.parentElement));
    if (!own(hit(cx, cy))) continue;                      // covered or clipped: not on the screen as a control
    tried++;
    const edges = { left: [b.left + 1, cy], right: [b.right - 1, cy], top: [cx, b.top + 1], bottom: [cx, b.bottom - 1] };
    for (const [name, [x, y]] of Object.entries(edges)) { const h = hit(x, y); if (!own(h)) lost.push((el.getAttribute('aria-label') || el.title || el.textContent.trim() || el.className).slice(0, 28) + ': ' + name + ' goes to ' + ((h && (h.getAttribute('aria-label') || h.title || h.className)) || 'nothing').toString().slice(0, 28)); }
  }
  return JSON.stringify({ tried, lost });
})()`;
const sweep = async (path) => {
  await h.handle({ type: 'browserNavigate', key: m, url: 'http://127.0.0.1:' + PORT + '/x-sweep' });
  await h.handle({ type: 'browserNavigate', key: m, url: 'http://127.0.0.1:' + PORT + path });
  await sleep(400);
  const r = JSON.parse(await evm(SWEEP));
  const good = r.tried > 0 && r.lost.length === 0;
  console.log((good ? 'ok    ' : 'FAIL  ') + 'at 390 with touch, ' + path + ': each of ' + r.tried + ' controls keeps its own edges' + (r.lost.length ? ' (' + r.lost.slice(0, 5).join('; ') + ')' : '')); if (!good) bad++;
};
for (const path of ['/dev/style', '/dev/style/layout', '/dev/style/layout#waiting', '/dev/style/layout#terminal', '/dev/style/layout#terminal,ring', '/dev/style/layout#sheet', '/dev/style/layout#model', '/dev/style/layout#factory']) await sweep(path);

// F69: the sheet drags to close, with a real finger, at 390 by 844.
{
  await h.handle({ type: 'browserNavigate', key: m, url: 'http://127.0.0.1:' + PORT + '/dev/style' });
  await sleep(400);
  const open = async (extra = '') => JSON.parse(await evm(`(() => { const st = document.querySelector('[data-ds-sheet="dsp-sheet"]'); const sheet = document.getElementById('dsp-sheet'); ${extra}
    if (sheet.hidden) { st.scrollIntoView({ block: 'center' }); st.focus(); st.click(); }
    window.__ran = 0; window.__last = null; window.__gone = 0; window.__lift = 0; if (!window.__seen) { window.__seen = true;
      document.addEventListener('touchend', () => { window.__lift = Date.now(); }, true);
      sheet.addEventListener('transitionrun', (e) => { if (e.propertyName === 'transform') { window.__ran++; window.__last = { at: Date.now(), transform: sheet.style.transform, transition: sheet.style.transition, hidden: sheet.hidden, scrim: sheet.previousElementSibling.style.opacity, scrimT: sheet.previousElementSibling.style.transition }; } });
      new MutationObserver(() => { if (sheet.hidden && !window.__gone) window.__gone = Date.now(); }).observe(sheet, { attributes: true, attributeFilter: ['hidden'] }); }
    return new Promise((done) => setTimeout(() => { const s = sheet.getBoundingClientRect(), t = sheet.querySelector('.ds-sheet__title').getBoundingClientRect(), g = sheet.querySelector('.ds-sheet__grab').getBoundingClientRect(), row = sheet.querySelectorAll('.ds-sheet__row')[2].getBoundingClientRect();
      done(JSON.stringify({ top: Math.round(s.top), cx: Math.round(s.left + s.width / 2), title: Math.round(t.top + t.height / 2), grab: Math.round(g.top + g.height / 2), row: Math.round(row.top + row.height / 2), scroll: sheet.scrollTop })); }, 450)); })()`));
  const state = async () => JSON.parse(await evm(`(() => { const sheet = document.getElementById('dsp-sheet'); const s = sheet.getBoundingClientRect(); return JSON.stringify({ open: !sheet.hidden, top: Math.round(s.top), transform: sheet.style.transform, transition: sheet.style.transition, root: document.documentElement.style.overflow, ran: window.__ran, last: window.__last, gone: window.__gone, lift: window.__lift, scrim: sheet.previousElementSibling.style.opacity + sheet.previousElementSibling.style.transition, focus: document.activeElement === document.querySelector('[data-ds-sheet="dsp-sheet"]') }); })()`));
  // points: [y, wait] after the start; the finger lifts after the last.
  const finger = async (x, y0, points, lift = 250, startWait = 40) => {
    const steps = [{ type: 'touchStart', points: [{ x, y: y0, id: 1 }], wait: startWait }];
    for (const [y, wait] of points) steps.push({ type: 'touchMove', points: [{ x, y, id: 1 }], wait });
    steps.push({ type: 'touchEnd', points: [], wait: lift });
    await h.handle({ type: 'browserTouch', key: m, steps });
  };
  const slow = (y0, by, n = 10, wait = 30) => Array.from({ length: n }, (_, i) => [Math.round(y0 + by * (i + 1) / n), wait]);
  const say = (good, what, got) => { console.log((good ? 'ok    ' : 'FAIL  ') + what + (good ? '' : ' (' + JSON.stringify(got) + ')')); if (!good) bad++; };

  let at = await open();
  await finger(at.cx, at.grab, [...slow(at.grab, 250), [at.grab + 250, 150]]);
  let got = await state();
  say(!got.open && got.root === '' && got.transform === '' && got.focus, 'a finger drags the sheet 250 px down from its handle and lifts: it closes, the page scrolls again, focus is back on the opener', got);

  // F109: let go past the threshold, the sheet carries on down and off in 120 ms, its scrim fading, and only then is hidden.
  at = await open();
  await finger(at.cx, at.grab, [...slow(at.grab, 100), [at.grab + 100, 150]], 400);
  got = await state();
  // Timed from the finger's lift, which is when the script sets the slide going: the browser's own transition event
  // can come a frame or more later on a busy machine, so it only shows that the slide ran and what it was set to.
  { const took = got.lift && got.gone ? got.gone - got.lift : -1;
    say(!got.open && !!got.last && got.last.transform === 'translateY(100%)' && /^transform 120ms/.test(got.last.transition) && got.last.hidden === false && got.last.scrim === '0' && /^opacity 120ms/.test(got.last.scrimT)
      && took >= 120 && took <= 500 && got.transform === '' && got.transition === '' && got.scrim === '' && got.root === '' && got.focus,
      'dragged 100 px down from its handle and let go: it slides down and off in 120 ms (hidden ' + took + ' ms after the finger lifted) with its scrim fading, then it is hidden and left clean', got); }

  // F101: the touchmove listener that is not passive is on the page only while a sheet is open.
  { const lis = JSON.parse(await evm(`(() => { const sheet = document.getElementById('dsp-sheet'); const calls = [];
      document.addEventListener = function (t, f, o) { if (t === 'touchmove') calls.push('add ' + JSON.stringify(o)); return Document.prototype.addEventListener.call(document, t, f, o); };
      document.removeEventListener = function (t, f, o) { if (t === 'touchmove') calls.push('remove'); return Document.prototype.removeEventListener.call(document, t, f, o); };
      CrundiDS.openSheet(sheet); const opened = calls.length; CrundiDS.closeSheet(); CrundiDS.openSheet(sheet); CrundiDS.closeSheet();
      delete document.addEventListener; delete document.removeEventListener;
      return JSON.stringify({ calls, opened }); })()`));
    say(lis.opened === 1 && lis.calls.join(' | ') === 'add {"passive":false} | remove | add {"passive":false} | remove', 'the touchmove listener that is not passive is added when a sheet opens and removed when it closes, each time', lis); }

  at = await open();
  await finger(at.cx, at.title, [...slow(at.title, 40, 6), [at.title + 40, 150]], 20);
  const mid = await state();
  await sleep(300);
  got = await state();
  say(got.open && got.top === at.top && got.transform === '' && got.transition === '' && got.ran >= 1 && /120ms/.test(mid.transition), 'dragged 40 px from its title and let go: it returns in 120 ms and stays open', { mid, got, at });

  await finger(at.cx, at.row, [...slow(at.row, 200), [at.row + 200, 150]]);
  got = await state();
  say(!got.open && got.root === '', 'dragged 200 px down from a row, the rows at their top: it closes', got);

  // A fling: one quick move of 76 px (under the 80 that closes by distance). How fast the sent events reach the
  // page depends on the machine, so the page records what it saw and the check holds the script to its own rule:
  // faster than 0.5 px a ms at the lift, it closes. Tried again if this machine was too slow to make one.
  let flung = null, slowOnes = [];
  for (let tries = 0; tries < 5 && !flung; tries++) {
    at = await open();
    await evm(`(() => { window.__pts = []; window.__end = 0; if (!window.__rec) { window.__rec = true; for (const n of ['touchstart', 'touchmove']) document.addEventListener(n, (e) => window.__pts.push([e.touches[0].clientY, Date.now()]), true); document.addEventListener('touchend', () => { window.__end = Date.now(); }, true); } return 'ok'; })()`);
    await finger(at.cx, at.title, [[at.title + 76, 0]], 250, 0);
    const seen = JSON.parse(await evm('JSON.stringify({ pts: window.__pts, end: window.__end })'));
    const a = seen.pts[0], b = seen.pts[seen.pts.length - 1];
    const speed = seen.pts.length >= 2 && seen.end - b[1] <= 100 ? (b[0] - a[0]) / Math.max(1, b[1] - a[1]) : 0;
    got = await state();
    if (speed > 0.5) flung = { speed: Math.round(speed * 100) / 100, moved: Math.round(b[0] - a[0]), got };
    else { slowOnes.push({ speed: Math.round(speed * 100) / 100, open: got.open }); if (!got.open) break; }
  }
  say(!!flung && !flung.got.open && flung.moved < 80 && slowOnes.every((x) => x.open), 'flung down from its title (' + (flung ? flung.moved + ' px at ' + flung.speed + ' px a ms' : 'no fling made') + '): it closes though it moved less than 80' + (slowOnes.length ? '; ' + slowOnes.length + ' slower one(s) under 0.5 stayed open' : ''), { flung, slowOnes });

  at = await open();
  await finger(at.cx, at.title, [...slow(at.title, 300, 8, 30), [at.title + 240, 0], [at.title + 180, 0]], 300);
  got = await state();
  say(got.open && got.top === at.top && got.transform === '', 'dragged 300 px down and thrown back up, let go 180 px down: it stays open, back in its place', got);

  await finger(at.cx, at.row, slow(at.row, -150), 250);
  got = await state();
  say(got.open && got.top === at.top && got.transform === '', 'a drag up on the rows does not move the sheet', got);

  // Reduced motion (the class that stands for the setting): let go early, it is back at once, with no animation.
  await evm(`(() => { CrundiDS.closeSheet(); return 'ok'; })()`);
  at = await open(`sheet.classList.add('ds-still');`);
  await finger(at.cx, at.title, [...slow(at.title, 40, 6), [at.title + 40, 150]], 20);
  const still = await state();
  await sleep(250);
  got = await state();
  say(still.open && still.transform === '' && still.transition === '' && got.ran === 0 && got.top === at.top, 'under reduced motion a sheet let go early is back at once: no transition runs', { still, got });
  await finger(at.cx, at.title, [...slow(at.title, 120, 8), [at.title + 120, 150]], 60);
  got = await state();
  say(!got.open && got.ran === 0 && got.transform === '' && got.root === '', 'under reduced motion a sheet dragged past the threshold closes at once: no slide', got);
  await evm(`(() => { document.getElementById('dsp-sheet').classList.remove('ds-still'); CrundiDS.closeSheet(); return 'ok'; })()`);

  // A mouse moves it from the title too.
  at = await open();
  const mouse = JSON.parse(await evm(`(() => { const sheet = document.getElementById('dsp-sheet'); const t = sheet.querySelector('.ds-sheet__title'); const b = t.getBoundingClientRect(); const x = b.left + 20, y = b.top + b.height / 2;
    const ev = (type, dy, buttons) => (type === 'pointerdown' ? t : document).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, buttons, clientX: x, clientY: y + dy }));
    ev('pointerdown', 0, 1); ev('pointermove', 30, 1); ev('pointermove', 120, 1); const moved = sheet.style.transform; ev('pointerup', 120, 0);
    return new Promise((done) => setTimeout(() => done(JSON.stringify({ moved, open: !sheet.hidden })), 300)); })()`));
  say(mouse.moved === 'translateY(120px)' && !mouse.open, 'a mouse drags it from the title as well: 120 px down and released, it slides off and closes', mouse);

  // F101: a mouse drag whose release was lost (let go outside the window) ends at the next move without the button.
  at = await open();
  const lost = JSON.parse(await evm(`(() => { const sheet = document.getElementById('dsp-sheet'); const t = sheet.querySelector('.ds-sheet__title'); const b = t.getBoundingClientRect(); const x = b.left + 20, y = b.top + b.height / 2;
    const ev = (type, dy, buttons) => (type === 'pointerdown' ? t : document).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, buttons, clientX: x, clientY: y + dy }));
    ev('pointerdown', 0, 1); ev('pointermove', 40, 1); const held = sheet.style.transform;
    // The pointer rests 150 ms before the move without the button, as a hand that left the window and came back does:
    // sent in one go, the 40 px and that move can fall on two sides of a clock tick, and 40 px in 1 ms reads as a throw.
    return new Promise((done) => setTimeout(() => { ev('pointermove', 40, 0); ev('pointermove', 200, 1); const after = sheet.style.transform;
      setTimeout(() => done(JSON.stringify({ held, after, later: sheet.style.transform, open: !sheet.hidden })), 300); }, 150)); })()`));
  say(lost.held === 'translateY(40px)' && lost.after !== 'translateY(200px)' && lost.later === '' && lost.open, 'a mouse drag whose release was lost: at the next move without the button it ends (40 px down, so the sheet returns) and later moves do not carry it', lost);
  await evm(`(() => { CrundiDS.closeSheet(); return 'ok'; })()`);

  // F124, F125: the sheet's two timers, and a sheet taken out of the page mid-motion (the function is at the foot of this file).
  await sheetTimerChecks({ h, m, say, sleep });
  // F129, F130: a sheet or menu taken out of the page while open and put back unopened, and a still press across the return's timer.
  await putBackChecks({ h, m, say, sleep });
}

// A sheet open on a short phone screen: drags on its rows and on the scrim do not move the page behind it.
await h.handle({ type: 'browserNavigate', key: m, url: 'http://127.0.0.1:' + PORT + '/dev/style' });
await h.handle({ type: 'browserResize', key: m, width: 390, height: 400 });
await sleep(300);
const sheetAt = JSON.parse(await evm(`(() => { const st = document.querySelector('[data-ds-sheet="dsp-sheet"]'); st.scrollIntoView({ block: 'center' }); return new Promise((done) => setTimeout(() => { st.click(); setTimeout(() => { const s = document.getElementById('dsp-sheet').getBoundingClientRect(); done(JSON.stringify({ page: scrollY, sx: Math.round(s.left + s.width / 2), sy: Math.round(s.top + s.height / 2), top: Math.round(s.top) })); }, 400); }, 300)); })()`));
const drag = async (x, y0, y1) => {
  const steps = [{ type: 'touchStart', points: [{ x, y: y0, id: 1 }], wait: 30 }];
  for (let i = 1; i <= 8; i++) steps.push({ type: 'touchMove', points: [{ x, y: Math.round(y0 + (y1 - y0) * i / 8), id: 1 }], wait: 20 });
  steps.push({ type: 'touchEnd', points: [], wait: 250 });
  await h.handle({ type: 'browserTouch', key: m, steps });
};
for (let i = 0; i < 3; i++) await drag(sheetAt.sx, Math.min(390, sheetAt.sy + 60), Math.max(sheetAt.top + 10, sheetAt.sy - 120));
if (sheetAt.top > 40) await drag(sheetAt.sx, Math.max(12, sheetAt.top - 12), 4);
await sleep(300);
const held = JSON.parse(await evm(`JSON.stringify({ page: scrollY, open: !document.getElementById('dsp-sheet').hidden, root: document.documentElement.style.overflow })`));
{ const good = held.open && held.page === sheetAt.page && held.root === 'hidden';
  console.log((good ? 'ok    ' : 'FAIL  ') + 'drags on an open sheet\'s rows and on its scrim: the page behind does not move (' + sheetAt.page + ' to ' + held.page + ')'); if (!good) bad++; }
{
  // A screen too short for the sheet: its rows scroll. Scrolled, a drag down on them scrolls them back; it does not move the sheet.
  await h.handle({ type: 'browserResize', key: m, width: 390, height: 300 });
  await sleep(300);
  for (let i = 0; i < 2; i++) await drag(sheetAt.sx, 240, 120);
  await sleep(200);
  const before = JSON.parse(await evm(`(() => { const s = document.getElementById('dsp-sheet'); return JSON.stringify({ scroll: s.scrollTop, top: Math.round(s.getBoundingClientRect().top) }); })()`));
  await drag(sheetAt.sx, 150, 230);
  await sleep(300);
  const after = JSON.parse(await evm(`(() => { const s = document.getElementById('dsp-sheet'); return JSON.stringify({ scroll: s.scrollTop, top: Math.round(s.getBoundingClientRect().top), open: !s.hidden, transform: s.style.transform }); })()`));
  const good = before.scroll > 0 && after.open && after.scroll < before.scroll && after.top === before.top && after.transform === '';
  console.log((good ? 'ok    ' : 'FAIL  ') + 'with its rows scrolled (' + before.scroll + '), a drag down on them scrolls them back (' + after.scroll + ') and the sheet stays where it is' + (good ? '' : ' (' + JSON.stringify({ before, after }) + ')')); if (!good) bad++;
}
const freed = JSON.parse(await evm(`(() => { CrundiDS.closeSheet(); return JSON.stringify({ root: document.documentElement.style.overflow, hidden: document.getElementById('dsp-sheet').hidden }); })()`));
{ const good = freed.hidden && freed.root === '';
  console.log((good ? 'ok    ' : 'FAIL  ') + 'closing the sheet gives the page its scrolling back'); if (!good) bad++; }
await h.handle({ type: 'browserClose', key: m });

// The layout preview's top bar at every width from 320 to 1920: nothing squeezed, cut, or over its neighbour.
{
  const w = 'keys-top';
  await h.handle({ type: 'browserOpen', key: w, url: 'http://127.0.0.1:' + PORT + '/dev/style/layout', width: 1920, height: 800 });
  const evw = async (code) => { const r = await h.handle({ type: 'browserEval', key: w, code }); if (!r.ok) throw new Error(r.error); return r.result; };
  const LOOK = `new Promise((done) => requestAnimationFrame(() => {
    const vis = (e) => e && e.getClientRects().length && e.getBoundingClientRect().width > 0;
    const whole = (e) => e.scrollWidth <= e.clientWidth;
    const inside = (e, box) => { const a = e.getBoundingClientRect(), b = box.getBoundingClientRect(); return a.left >= b.left - 0.5 && a.right <= b.right + 0.5; };
    const bad = [];
    const top = document.querySelector('.dsp-top'); const kids = [...top.children].filter(vis);
    for (let i = 1; i < kids.length; i++) { if (kids[i - 1].getBoundingClientRect().right > kids[i].getBoundingClientRect().left + 0.5) bad.push(kids[i - 1].className + ' over ' + kids[i].className); }
    if (kids[kids.length - 1].getBoundingClientRect().right > innerWidth + 0.5) bad.push('the bar\\'s end is outside the window');
    const proj = document.querySelector('.dsp-proj'), name = proj.querySelector('.dsp-proj__n'), chev = proj.querySelector('.ic');
    if (!whole(name)) bad.push('the project\\'s name is truncated');
    if (chev.getBoundingClientRect().width < 13.5 || !inside(chev, proj)) bad.push('the picker\\'s chevron is cut');
    const search = document.querySelector('.dsp-search');
    if (vis(search)) { const key = search.querySelector('.ds-kbd'), ic = search.querySelector('.ic'); const pad = 8;
      const sb = search.getBoundingClientRect(), kb = key.getBoundingClientRect();
      if (kb.right > sb.right - pad + 0.5 || kb.width < key.scrollWidth) bad.push('the search keycap is cut');
      if (ic.getBoundingClientRect().width < 13.5 || !inside(ic, search)) bad.push('the search icon is cut');
      if (!whole(search)) bad.push('the search is narrower than what it shows'); }
    for (const m of document.querySelectorAll('.dsp-meter')) { if (vis(m) && !inside(m, top)) bad.push('a meter is outside the bar'); }
    if (document.documentElement.scrollWidth > innerWidth) bad.push('the page scrolls sideways');
    done(JSON.stringify(bad));
  }))`;
  const failed = [];
  let widths = 0;
  for (let width = 320; width <= 1920; width++) {
    await h.handle({ type: 'browserResize', key: w, width, height: 800 });
    const r = JSON.parse(await evw(LOOK));
    widths++;
    if (r.length) failed.push(width + ': ' + r.join(', '));
  }
  const good = failed.length === 0;
  console.log((good ? 'ok    ' : 'FAIL  ') + 'the layout preview\'s top bar at each of ' + widths + ' widths, 320 to 1920: the project\'s name whole, its chevron whole, the search keycap and icon whole, nothing over its neighbour, nothing outside' + (good ? '' : ' (' + failed.length + ' widths fail; first: ' + failed.slice(0, 4).join(' | ') + '; last: ' + failed[failed.length - 1] + ')')); if (!good) bad++;
  await h.handle({ type: 'browserClose', key: w });
}

// F94: the composer bar's fold, measured on the bar itself. At every width, for each model family of the page's own
// model menu, in every composer on the screen: the last control ends inside the bar, Voice, Stop and Send keep
// their size, and from a 320 screen up no name is cut.
{
  const FAMILIES = ['Opus', 'Fable', 'Haiku', 'Sonnet'];
  const MEASURE = `(() => { const out = [];
    for (const comp of [...document.querySelectorAll('.ds-composer')].filter((c) => c.getClientRects().length && c.querySelector('.dsp-mp'))) {
      const bar = comp.querySelector('.ds-composer__bar'); const mn = bar.querySelector('.dsp-mn'); const name = mn.firstChild; const keep = name.textContent;
      for (const f of ${JSON.stringify(FAMILIES)}) { name.textContent = f;
        const kids = [...bar.children].filter((c) => c.getClientRects().length); const last = kids[kids.length - 1].getBoundingClientRect();
        const over = Math.round((last.right - bar.getBoundingClientRect().right) * 10) / 10;
        const fixed = [...bar.querySelectorAll('.ds-ib, .ds-split')].filter((e) => e.getClientRects().length).map((e) => Math.round(e.getBoundingClientRect().width * 10) / 10);
        out.push({ f, over, moved: fixed.some((w) => w !== 28 && w !== 50), cut: mn.scrollWidth > mn.clientWidth, stop: !!bar.querySelector('[title="Stop"]'), w: Math.round(comp.getBoundingClientRect().width) }); }
      name.textContent = keep; }
    return JSON.stringify(out); })()`;
  const sweepBar = async (label, mobile, path, from, to, step) => {
    const key = 'keys-bar-' + label.replace(/[^a-z0-9]+/gi, '-');
    await h.handle({ type: 'browserOpen', key, url: 'http://127.0.0.1:' + PORT + path, width: from, height: 800, mobile, dpr: mobile ? 2 : 1 });
    const evb = async (code) => { const r = await h.handle({ type: 'browserEval', key, code }); if (!r.ok) throw new Error(r.error); return r.result; };
    await sleep(500);
    const fails = []; let widths = 0, composers = 0, worst = -Infinity, cuts = 0, withStop = 0;
    for (let width = from; width <= to; width += step) {
      await h.handle({ type: 'browserResize', key, width, height: 800 });
      const r = JSON.parse(await evb(MEASURE));
      widths++; composers = Math.max(composers, r.length / FAMILIES.length);
      for (const x of r) { worst = Math.max(worst, x.over); if (x.cut) cuts++; if (x.stop) withStop++;
        if (x.over > 0.05 || x.moved || x.cut) fails.push(width + ' ' + x.f + (x.over > 0.05 ? ' over by ' + x.over : '') + (x.moved ? ' a fixed control changed size' : '') + (x.cut ? ' name cut' : '') + ' (composer ' + x.w + ')'); }
    }
    await h.handle({ type: 'browserClose', key });
    const good = fails.length === 0 && composers >= 1;
    console.log((good ? 'ok    ' : 'FAIL  ') + label + ', every ' + (step === 1 ? '' : step + ' px of the ') + 'width ' + from + ' to ' + to + ' (' + widths + ' widths, ' + composers + ' composer' + (composers === 1 ? '' : 's') + (withStop ? ' with Stop' : '') + ', Opus, Fable, Haiku and Sonnet): the bar never ends outside its room (worst ' + worst + '), Voice, Stop and Send keep their size, no name is cut' + (good ? '' : ' (' + fails.length + ' fail; first: ' + fails.slice(0, 5).join(' | ') + '; last: ' + fails[fails.length - 1] + ')')); if (!good) bad++;
  };
  // F97: an arrow is as big as the keycap text it stands for.
  {
    const key = 'keys-arrows';
    await h.handle({ type: 'browserOpen', key, url: 'http://127.0.0.1:' + PORT + '/dev/style/layout#terminal,ring', width: 390, height: 844, mobile: true, dpr: 2 });
    await sleep(500);
    const r = await h.handle({ type: 'browserEval', key, code: `(() => { const size = (sel) => [...document.querySelectorAll(sel)].map((e) => parseFloat(getComputedStyle(e).width) + ' in ' + getComputedStyle(e.parentElement).fontSize); return JSON.stringify({ ring: [...new Set(size('.dsp-ring .dsp-arw'))], tray: [...new Set(size('.dsp-keytray .dsp-arw'))] }); })()` });
    const a = JSON.parse(r.result);
    // The laid-out size: the slot under the finger is drawn 1.2 times larger, arrow and all, which is not a second size.
    const good = a.ring.length === 1 && a.ring[0] === '11 in 11px' && a.tray.length === 1 && a.tray[0] === '12 in 12px';
    console.log((good ? 'ok    ' : 'FAIL  ') + 'the arrows are the size of the keycap text they stand for: 11 in the hold ring, 12 in the key tray' + (good ? '' : ' (' + JSON.stringify(a) + ')')); if (!good) bad++;
    await h.handle({ type: 'browserClose', key });
  }
  await sweepBar('the layout preview on a phone, working', true, '/dev/style/layout', 320, 400, 1);
  await sweepBar('the layout preview on a phone, waiting', true, '/dev/style/layout#waiting', 320, 400, 1);
  await sweepBar('the layout preview on a desktop, working, four panels', false, '/dev/style/layout', 641, 1920, 1);
  await sweepBar('the layout preview on a desktop, working, three panels', false, '/dev/style/layout#wide', 641, 1920, 1);
  await sweepBar('the style page on a phone', true, '/dev/style', 320, 400, 1);
  await sweepBar('the style page in a desktop window with a scrollbar', false, '/dev/style', 320, 720, 1);
}

// F99: the style page at every width from 320 to 1920, in a desktop window whose scrollbar takes room: the page is
// never wider than its window, and no type sample leaves its cell.
{
  const key = 'keys-style-widths';
  await h.handle({ type: 'browserOpen', key, url: 'http://127.0.0.1:' + PORT + '/dev/style', width: 1920, height: 800 });
  const evs = async (code) => { const r = await h.handle({ type: 'browserEval', key, code }); if (!r.ok) throw new Error(r.error); return r.result; };
  await sleep(600);
  const LOOK = `(() => { const root = document.documentElement; const out = [];
    if (root.scrollWidth > root.clientWidth) out.push('the page is ' + root.scrollWidth + ' wide in ' + root.clientWidth);
    for (const cell of document.querySelectorAll('.dsp-types > span')) { const c = cell.getBoundingClientRect(); const r = document.createRange(); r.selectNodeContents(cell); const t = r.getBoundingClientRect();
      if (t.width && t.right > c.right + 0.5) out.push('a type sample ends ' + Math.round(t.right - c.right) + ' px outside its cell'); }
    return JSON.stringify({ out, bar: innerWidth - root.clientWidth }); })()`;
  const failed = []; let widths = 0, bar = 0;
  for (let width = 320; width <= 1920; width++) {
    await h.handle({ type: 'browserResize', key, width, height: 800 });
    const r = JSON.parse(await evs(LOOK));
    widths++; bar = Math.max(bar, r.bar);
    if (r.out.length) failed.push(width + ': ' + r.out[0]);
  }
  await h.handle({ type: 'browserClose', key });
  const good = failed.length === 0 && bar > 0;
  console.log((good ? 'ok    ' : 'FAIL  ') + 'the style page at each of ' + widths + ' widths, 320 to 1920, in a window with a scrollbar of ' + bar + ' px: never wider than its window, and no type sample leaves its cell' + (good ? '' : ' (' + failed.length + ' widths fail; first: ' + failed.slice(0, 4).join(' | ') + '; last: ' + failed[failed.length - 1] + ')')); if (!good) bad++;
}

// F108: the panel's fold is at an outer width of 520 exactly: a panel 520 wide or more keeps the composer's context
// meter and "Manual"; one under 520 has folded them. (The chat header's kind goes earlier, under 531: the next block.)
{
  const key = 'keys-fold-520';
  await h.handle({ type: 'browserOpen', key, url: 'http://127.0.0.1:' + PORT + '/dev/style/layout#wide', width: 1660, height: 800 });
  const evf = async (code) => { const r = await h.handle({ type: 'browserEval', key, code }); if (!r.ok) throw new Error(r.error); return r.result; };
  await sleep(500);
  const LOOK = `(() => { const p = document.querySelector('.dsp-chat.is-focus'); const vis = (sel) => { const e = p.querySelector(sel); return !!e && e.getClientRects().length > 0; };
    return JSON.stringify({ w: Math.round(p.getBoundingClientRect().width * 100) / 100, kind: vis('.dsp-ph__kind'), ctx: vis('.ds-composer.dsp-is-working .dsp-ctx'), manual: vis('.ds-composer.dsp-is-working .dsp-pl') }); })()`;
  const wrong = []; let lowestWhole = Infinity, highestFolded = 0;
  for (let width = 1630; width <= 1670; width++) {
    await h.handle({ type: 'browserResize', key, width, height: 800 });
    const r = JSON.parse(await evf(LOOK));
    const whole = r.ctx && r.manual, folded = !r.ctx && !r.manual && !r.kind;
    if (whole) lowestWhole = Math.min(lowestWhole, r.w); if (folded) highestFolded = Math.max(highestFolded, r.w);
    if ((r.w >= 520) !== whole || (r.w < 520) !== folded) wrong.push(width + ': panel ' + r.w + ' ' + JSON.stringify(r));
  }
  await h.handle({ type: 'browserClose', key });
  const good = wrong.length === 0 && lowestWhole >= 520 && lowestWhole < 520.4 && highestFolded < 520 && highestFolded > 519.6;
  console.log((good ? 'ok    ' : 'FAIL  ') + 'the composer bar folds under a panel of 520, as the document says: the narrowest panel that keeps the context meter and "Manual" is ' + lowestWhole + ' wide, the widest folded one ' + highestFolded + (good ? '' : ' (' + wrong.slice(0, 4).join(' | ') + ')')); if (!good) bad++;
}

// The chat panel's header with its two counts (Agents, Background commands), at every desktop width, with four panels
// and with three: the title is whole, or the header is at its last fold (a panel under 396) and the title still has
// 90 px; both counts and Close always show; nothing in the header lies on its neighbour or leaves it. Then the Agents
// list (#agents), and the phone's one mark.
{
  const LOOK = `(() => { const p = document.querySelector('.dsp-chat.is-focus'); const ph = p.querySelector('.dsp-ph'); const vis = (e) => !!e && e.getClientRects().length > 0; const out = [];
    const t = ph.querySelector('.dsp-ph__title'); const tw = t.getBoundingClientRect().width; const pw = p.getBoundingClientRect().width;
    if (tw < t.scrollWidth - 0.5 && (pw >= 396 || tw < 90)) out.push('the title has ' + Math.round(tw) + ' of ' + t.scrollWidth);
    const tools = ph.querySelector('.dsp-tools--d'); const counts = [...tools.querySelectorAll('.ds-ib--count')].filter(vis).map((e) => e.getAttribute('aria-label').split(':')[0].split(' for')[0]);
    if (!counts.includes('Agents') || !counts.includes('Background commands')) out.push('counts showing: ' + counts.join(', '));
    if (!vis(tools.querySelector('[title="Close"]'))) out.push('Close is not showing');
    const kids = [...ph.children].filter(vis).map((e) => e.getBoundingClientRect());
    for (let i = 1; i < kids.length; i++) if (kids[i - 1].right > kids[i].left + 0.5) out.push('piece ' + i + ' lies on the next');
    const hb = ph.getBoundingClientRect(); if (kids[kids.length - 1].right > hb.right - 7.5) out.push('the tools end outside the header');
    return JSON.stringify({ out, panel: Math.round(pw * 100) / 100, title: Math.round(tw), tools: [...tools.children].filter(vis).length, word: vis(ph.querySelector('.dsp-busy__w')), kind: vis(ph.querySelector('.dsp-ph__kind')) }); })()`;
  // Where each fold falls, by the panel's outer width: the narrowest panel seen with each form, and the widest without it.
  const edges = { tools7: [Infinity, 0], kind: [Infinity, 0], word: [Infinity, 0], secrets: [Infinity, 0] };
  const note = (k, has, w) => { if (has) edges[k][0] = Math.min(edges[k][0], w); else edges[k][1] = Math.max(edges[k][1], w); };
  for (const [label, path] of [['four panels', '/dev/style/layout'], ['three panels', '/dev/style/layout#wide']]) {
    const key = 'keys-head-' + label.replace(' ', '-');
    await h.handle({ type: 'browserOpen', key, url: 'http://127.0.0.1:' + PORT + path, width: 1920, height: 800 });
    const evh = async (code) => { const r = await h.handle({ type: 'browserEval', key, code }); if (!r.ok) throw new Error(r.error); return r.result; };
    await sleep(500);
    const failed = []; let widths = 0, narrow = Infinity, least = Infinity; const forms = new Set();
    for (let width = 641; width <= 1920; width++) {
      await h.handle({ type: 'browserResize', key, width, height: 800 });
      const r = JSON.parse(await evh(LOOK));
      widths++; narrow = Math.min(narrow, r.panel); least = Math.min(least, r.title); forms.add(r.tools + ' tools' + (r.kind ? ', kind' : '') + (r.word ? ', Working' : ''));
      note('tools7', r.tools === 7, r.panel); note('kind', r.kind, r.panel); note('word', r.word, r.panel); note('secrets', r.tools >= 5, r.panel);
      if (r.out.length) failed.push(width + ' (panel ' + r.panel + '): ' + r.out[0]);
    }
    await h.handle({ type: 'browserClose', key });
    const good = failed.length === 0;
    console.log((good ? 'ok    ' : 'FAIL  ') + 'the chat header with its two counts, ' + label + ', every width 641 to 1920 (' + widths + ' widths, panels from ' + Math.round(narrow) + ' wide): the title is whole down to a panel of 396 and keeps at least 90 below it (least seen ' + least + '), Agents, Background commands and Close always show, nothing lies on its neighbour; ' + forms.size + ' forms seen' + (good ? '' : ' (' + failed.length + ' fail; first: ' + failed.slice(0, 4).join(' | ') + ')')); if (!good) bad++;
  }
  { const at = (k, n) => edges[k][0] >= n && edges[k][0] < n + 0.4 && edges[k][1] < n && edges[k][1] > n - 0.4;
    const good = at('tools7', 591) && at('kind', 531) && at('word', 496) && at('secrets', 439);
    console.log((good ? 'ok    ' : 'FAIL  ') + 'the header\'s folds fall where the document says, by the panel\'s outer width: all seven tools from ' + edges.tools7[0] + ' (not at ' + edges.tools7[1] + '), the kind from ' + edges.kind[0] + ' (' + edges.kind[1] + '), "Working" from ' + edges.word[0] + ' (' + edges.word[1] + '), Secrets from ' + edges.secrets[0] + ' (' + edges.secrets[1] + ')'); if (!good) bad++; }

  // The Agents list, at 1920 (a panel of 456) and at 1024 (the narrowest panel, 360).
  for (const [width, height] of [[1920, 1080], [1024, 800]]) {
    const key = 'keys-agents-' + width;
    await h.handle({ type: 'browserOpen', key, url: 'http://127.0.0.1:' + PORT + '/dev/style/layout#agents', width, height });
    await sleep(500);
    const r = JSON.parse((await h.handle({ type: 'browserEval', key, code: `(() => { const p = document.querySelector('.dsp-chat.is-focus'); const pop = p.querySelector('.dsp-pop'); const a = pop.getBoundingClientRect(), b = p.getBoundingClientRect(), hd = p.querySelector('.dsp-ph').getBoundingClientRect();
      const rows = [...pop.querySelectorAll('.dsp-ar')]; const cut = (e) => e.scrollWidth > e.clientWidth + 1;
      const ag = p.querySelector('.dsp-ag-btn'), cmd = ag.nextElementSibling;
      return JSON.stringify({ panel: Math.round(b.width), shown: pop.getClientRects().length > 0, role: pop.getAttribute('role'), inside: a.left >= b.left && a.right <= b.right && a.bottom <= b.bottom, under: a.top >= hd.bottom, rows: rows.length,
        running: pop.querySelectorAll('.dsp-ar__st > .ds-dot--ok.is-live').length, finished: pop.querySelectorAll('.dsp-ar__st > .ds-dot--idle').length, failed: pop.querySelectorAll('.dsp-ar__st > .ds-dot--bad').length, spinners: pop.querySelectorAll('.ds-spin').length, said: pop.querySelector('.ds-menu__desc').textContent,
        live: [ag.querySelectorAll('.ds-dot--ok.is-live').length, getComputedStyle(pop.querySelector('.dsp-ar__st > .ds-dot--idle')).backgroundColor],
        nameX: [...new Set(rows.map((r) => Math.round(r.querySelector('.dsp-ar__n').getBoundingClientRect().left * 10) / 10))], slot: [...new Set(rows.map((r) => r.querySelector('.dsp-ar__st').getBoundingClientRect().width))],
        namesCut: rows.filter((r) => cut(r.querySelector('.dsp-ar__n'))).length, stepsCut: rows.filter((r) => cut(r.querySelector('.dsp-ar__s'))).length, stepUnder: rows.every((r) => r.querySelector('.dsp-ar__s').getBoundingClientRect().top >= r.querySelector('.dsp-ar__n').getBoundingClientRect().bottom - 0.5),
        radius: [...new Set(rows.map((r) => getComputedStyle(r).borderTopLeftRadius))], menu: [getComputedStyle(pop).borderTopLeftRadius, getComputedStyle(pop).paddingTop],
        twoButtons: rows.every((r) => r.tagName === 'DIV' && !r.hasAttribute('role') && r.children.length === 3 && r.children[1].tagName === 'BUTTON' && r.children[2].tagName === 'BUTTON' && !r.children[1].querySelector('button')),
        chevrons: pop.querySelectorAll('.dsp-ar__open > .ic').length, times: rows.map((r) => r.querySelector('.dsp-ar__t').textContent), note: pop.querySelector('.ds-menu__note').textContent, page: document.documentElement.scrollWidth <= innerWidth,
        popup: [ag.getAttribute('aria-haspopup'), cmd.getAttribute('aria-haspopup'), ag.hasAttribute('aria-expanded')], dots: [ag.querySelectorAll('.ds-dot--ok').length, cmd.querySelectorAll('.ds-dot').length], labels: [ag.getAttribute('aria-label'), cmd.getAttribute('aria-label')], more: p.querySelector('.dsp-more1').getAttribute('aria-label') }); })()` })).result);
    await h.handle({ type: 'browserClose', key });
    const good = r.shown && r.role === 'dialog' && r.inside && r.under && r.rows === 4 && r.running === 2 && r.finished === 1 && r.failed === 1 && r.spinners === 0 && r.said === '2 running, 2 finished' && r.live[0] === 1 && r.nameX.length === 1 && r.slot.length === 1 && r.slot[0] === 12 && r.namesCut === 0 && r.stepsCut === 0 && r.stepUnder
      && r.radius.length === 1 && r.radius[0] === '6px' && r.menu[0] === '12px' && r.menu[1] === '6px' && r.twoButtons && r.chevrons === 4 && r.page && /leaves this list after 5 minutes/.test(r.note)
      && r.popup[0] === 'dialog' && r.popup[1] === 'dialog' && r.popup[2] === false && r.dots[0] === 1 && r.dots[1] === 0 && /2 running/.test(r.labels[0]) && /finished/.test(r.labels[1]) && r.more === 'More';
    console.log((good ? 'ok    ' : 'FAIL  ') + 'the Agents list in a panel of ' + r.panel + ' (#agents at ' + width + '): a dialog under the header and inside its panel; four two-line rows, every name starting at x ' + r.nameX.join(', ') + ' behind a 12 slot, no name and no step cut, radius 6 in the menu\'s 12 with 6; the part that opens and Dismiss are two buttons side by side; one dot with three meanings, the same as on the header: the live green dot on the two running rows and by the Agents count, the grey dot on the finished row, the red on the failed one; the Commands count, all finished, has none' + (good ? '' : ' (' + JSON.stringify(r) + ')')); if (!good) bad++;
  }

  // The phone: one mark on "…", which takes no room.
  { const key = 'keys-phone-mark'; const seen = [];
    await h.handle({ type: 'browserOpen', key, url: 'http://127.0.0.1:' + PORT + '/dev/style/layout', width: 390, height: 760, mobile: true, dpr: 2 });
    await sleep(500);
    for (const width of [390, 360, 320]) {
      await h.handle({ type: 'browserResize', key, width, height: 760 });
      seen.push(JSON.parse((await h.handle({ type: 'browserEval', key, code: `(() => { const ph = document.querySelector('.dsp-chat.is-focus .dsp-ph'); const t = ph.querySelector('.dsp-ph__title'); const more = ph.querySelector('.dsp-more-m'); const dot = more.querySelector('.ds-dot'); const mb = more.getBoundingClientRect(), db = dot.getBoundingClientRect();
        const withDot = t.getBoundingClientRect().width; dot.style.display = 'none'; const without = t.getBoundingClientRect().width; dot.style.display = '';
        return JSON.stringify({ w: innerWidth, title: Math.round(withDot * 10) / 10, same: withDot === without, needs: t.scrollWidth, dotShown: dot.getClientRects().length > 0, live: dot.classList.contains('is-live'), size: db.width, inButton: db.left >= mb.left && db.right <= mb.right + 2 && db.top >= mb.top && db.bottom <= mb.bottom, colour: getComputedStyle(dot).backgroundColor, word: ph.querySelector('.dsp-busy__w').getClientRects().length > 0, label: more.getAttribute('aria-label'), counts: ph.querySelectorAll('.dsp-tools--m .ds-ib--count').length, page: document.documentElement.scrollWidth <= innerWidth }); })()` })).result));
    }
    await h.handle({ type: 'browserClose', key });
    const good = seen.every((x) => x.dotShown && x.live && x.size === 8 && x.inButton && x.colour === 'rgb(95, 185, 138)' && x.same && x.word && x.page && /running/.test(x.label)) && seen[0].title >= seen[0].needs - 1 && seen[1].title >= seen[1].needs - 1;
    console.log((good ? 'ok    ' : 'FAIL  ') + 'the phone\'s header at 390, 360 and 320: its "…" carries one live green mark (8, inside the button), which takes nothing from the title (' + seen.map((x) => x.title + ' of ' + x.needs + ' at ' + x.w).join(', ') + ') and leaves "Working" in place' + (good ? '' : ' (' + JSON.stringify(seen) + ')')); if (!good) bad++; }
}

// The Factory panel, drawn to the approved spec (mockups/factory-redesign.html, #bench): idle in the default state,
// running with #factory. Its header at every desktop width, what the running panel holds at 1920, and the phone's panel.
{
  const LOOK = `(() => { const p = document.querySelector('.dsp-panel--frun'); const ph = p.querySelector('.dsp-ph'); const vis = (e) => !!e && e.getClientRects().length > 0; const out = [];
    const t = ph.querySelector('.dsp-ph__title'); const k = ph.querySelector('.dsp-ph__kind'); const pw = p.getBoundingClientRect().width;
    if (t.getBoundingClientRect().width < t.scrollWidth - 0.5) out.push('the title is cut');
    const tools = ph.querySelector('.dsp-tools--d');
    if (!vis(ph.querySelector('.dsp-busy > .ds-dot'))) out.push('the live dot is not showing');
    if ([...tools.querySelectorAll('.ds-seg__item')].filter(vis).length !== 2) out.push('Tree | Canvas is not showing');
    if (!vis(tools.querySelector('[title="Close"]'))) out.push('Close is not showing');
    if (vis(tools.querySelector('.dsp-ffold')) === vis(tools.querySelector('.dsp-fmore'))) out.push('the three tools and their "More" show together, or neither');
    if (!vis(k) || k.getBoundingClientRect().width < 40) out.push('the name of the run has under 40');
    const kids = [...ph.children].filter(vis).map((e) => e.getBoundingClientRect());
    for (let i = 1; i < kids.length; i++) if (kids[i - 1].right > kids[i].left + 0.5) out.push('piece ' + i + ' lies on the next');
    const hb = ph.getBoundingClientRect(); if (kids[kids.length - 1].right > hb.right - 7.5) out.push('the tools end outside the header');
    return JSON.stringify({ out, panel: Math.round(pw * 100) / 100, tools: vis(tools.querySelector('.dsp-ffold')), timer: vis(ph.querySelector('.dsp-busy > .ds-mono')), words: vis(ph.querySelector('.dsp-fview__w')), name: k.scrollWidth <= k.clientWidth + 0.5 }); })()`;
  const edges = { tools: [Infinity, 0], timer: [Infinity, 0], words: [Infinity, 0], name: [Infinity, 0] };
  const key = 'keys-factory-head';
  await h.handle({ type: 'browserOpen', key, url: 'http://127.0.0.1:' + PORT + '/dev/style/layout#factory', width: 1920, height: 800 });
  const evf = async (code) => { const r = await h.handle({ type: 'browserEval', key, code }); if (!r.ok) throw new Error(r.error); return r.result; };
  await sleep(500);
  const failed = []; let widths = 0, narrow = Infinity, wide = 0;
  for (let width = 641; width <= 1920; width++) {
    await h.handle({ type: 'browserResize', key, width, height: 800 });
    const r = JSON.parse(await evf(LOOK));
    widths++; narrow = Math.min(narrow, r.panel); wide = Math.max(wide, r.panel);
    for (const name of Object.keys(edges)) { if (r[name]) edges[name][0] = Math.min(edges[name][0], r.panel); else edges[name][1] = Math.max(edges[name][1], r.panel); }
    if (r.out.length) failed.push(width + ' (panel ' + r.panel + '): ' + r.out[0]);
  }
  { const at = (k, n) => edges[k][0] >= n && edges[k][0] < n + 0.4 && edges[k][1] < n && edges[k][1] > n - 0.4;
    const good = failed.length === 0 && at('tools', 564) && at('timer', 504) && at('words', 447) && at('name', 370);
    console.log((good ? 'ok    ' : 'FAIL  ') + 'the running Factory panel\'s header (#factory), every width 641 to 1920 (' + widths + ' widths, panels from ' + Math.round(narrow) + ' to ' + Math.round(wide) + ' wide): "Factory" is whole, the live dot, Tree | Canvas and Close always show, nothing lies on its neighbour; by the panel\'s outer width all its tools show from ' + edges.tools[0] + ' (not at ' + edges.tools[1] + '), the timer from ' + edges.timer[0] + ' (' + edges.timer[1] + '), the view\'s words from ' + edges.words[0] + ' (' + edges.words[1] + '), the run\'s name whole from ' + edges.name[0] + ' (' + edges.name[1] + ')' + (failed.length ? ' (' + failed.length + ' fail; first: ' + failed.slice(0, 4).join(' | ') + ')' : '')); if (!good) bad++; }

  // What the running panel holds, at 1920: the spec's pieces, on the shared components where there is one.
  await h.handle({ type: 'browserResize', key, width: 1920, height: 1080 });
  { const r = JSON.parse(await evf(`(() => { const vis = (e) => !!e && e.getClientRects().length > 0; const p = document.querySelector('.dsp-panel--frun'); const cs = (e) => getComputedStyle(e); const tx = (e) => e.textContent.replace(/\\s+/g, ' ').trim();
      const w = p.querySelector('.dsp-fw'); const rows = [...p.querySelectorAll('.dsp-tnode')]; const foot = [...p.querySelectorAll('.dsp-ffoot .ds-btn')];
      return JSON.stringify({ panels: [...document.querySelectorAll('.dsp-panel')].filter(vis).length, idle: vis(document.querySelector('.dsp-panel--factory')), run: vis(p), width: Math.round(p.getBoundingClientRect().width),
        seg: [...p.querySelectorAll('.dsp-fview .ds-seg__item')].map((e) => tx(e) + ':' + e.getAttribute('aria-checked')), kind: tx(p.querySelector('.dsp-ph__kind')), live: p.querySelectorAll('.dsp-ph .ds-dot--ok.is-live').length,
        card: w.classList.contains('ds-card'), head: tx(w.querySelector('.dsp-fw__h')), items: w.querySelectorAll('.dsp-fw__it').length, itemH: [...w.querySelectorAll('.dsp-fw__it')].map((e) => e.getBoundingClientRect().height), allow: tx(w.querySelector('.ds-btn')), allowH: w.querySelector('.ds-btn').getBoundingClientRect().height,
        tiles: [...p.querySelectorAll('.dsp-ft dt')].map(tx), figures: [...p.querySelectorAll('.dsp-ft dd')].map(tx), tileFont: cs(p.querySelector('.dsp-ft dd')).fontFamily.includes('Mono'),
        fhd: tx(p.querySelector('.dsp-fhd')), fhdTools: [...p.querySelectorAll('.dsp-fhd .ds-ib--row')].map((e) => e.title), rows: rows.length, rowH: Math.min(...rows.map((e) => e.getBoundingClientRect().height)), toggles: rows.filter((e) => e.tagName === 'BUTTON').map((e) => e.getAttribute('aria-expanded')).join(','),
        after: rows.filter((e) => /^After Finish: /.test(tx(e.querySelector('.dsp-tnode__nm')))).length, lim: tx(p.querySelector('.dsp-lim')), liveRows: p.querySelectorAll('.dsp-tnode .ds-dot--ok.is-live').length, waitRows: p.querySelectorAll('.dsp-tnode .ds-dot--warn').length, later: p.querySelectorAll('.dsp-tnode .ds-dot--parked').length, spinners: p.querySelectorAll('.ds-spin').length,
        indent: [...new Set(rows.map((e) => cs(e).paddingLeft))].join(','), foot: foot.map(tx), stop: foot[1].className, dock: vis(p.querySelector('.dsp-fdock')), toolRows: [...document.querySelectorAll('.dsp-chat.is-focus .dsp-trow')].filter(vis).map((e) => e.getBoundingClientRect().height + ':' + getComputedStyle(e.querySelector('.dsp-tn')).borderBottomWidth).join(','), icons: [...p.querySelectorAll('svg.ic')].filter((e) => e.innerHTML).length, page: document.documentElement.scrollWidth <= innerWidth }); })()`));
    const good = r.panels === 3 && !r.idle && r.run && r.width >= 590 && r.seg.join('|') === 'Tree:true|Canvas:false' && r.kind === 'Crundi redesign, r7' && r.live === 1
      && r.card && r.head === 'Waiting for you 2' && r.items === 2 && r.itemH.every((x) => x >= 48) && r.allow === 'Allow once' && r.allowH === 28
      && r.tiles.join('|') === 'Phase|Handoffs|Cost' && r.figures.join('|') === '1 of 3|34 of 200|$18.40' && r.tileFont && /^Departments and branches 8$/.test(r.fhd) && r.fhdTools.join('|') === 'Open all|Close all'
      && r.rows === 14 && r.rowH >= 44 && r.toggles === 'true,false,true,false,false,false,false' && r.after === 1 && r.lim === 'max 2' && r.liveRows === 4 && r.waitRows === 2 && r.later === 4 && r.spinners === 0 && r.indent === '0px,16px,32px'
      && r.foot.join('|') === 'Pause|Stop|Run detail' && /ds-btn--danger/.test(r.stop) && /ds-btn--ghost/.test(r.stop) && !r.dock && r.icons === 43 && r.page && /^28:0px(,28:0px)+$/.test(r.toolRows);
    console.log((good ? 'ok    ' : 'FAIL  ') + 'the running Factory panel at 1920 (#factory, three panels, this one ' + r.width + ' wide): Tree | Canvas with Tree on, the run\'s name and one live dot in the header; "Waiting for you 2" on the shared card with two rows of 48 or more and Allow once at 28; the tiles Phase, Handoffs and Cost in mono; "Departments and branches 8" with Open all and Close all; 14 tree rows of 44 or more at three depths, seven that open or close, one "After Finish" step with its limit; Pause, Stop (ghost, danger) and Run detail; all 43 icons drawn, from the set and the page\'s own four; the chat\'s tool rows beside it are 28 high as before (the tree\'s class names are its own)' + (good ? '' : ' (' + JSON.stringify(r) + ')')); if (!good) bad++; }
  await h.handle({ type: 'browserClose', key });

  // The idle panel in the default state, and the running one on a phone.
  { const key2 = 'keys-factory-idle';
    await h.handle({ type: 'browserOpen', key: key2, url: 'http://127.0.0.1:' + PORT + '/dev/style/layout', width: 1920, height: 1080 });
    await sleep(500);
    const r = JSON.parse((await h.handle({ type: 'browserEval', key: key2, code: `(() => { const vis = (e) => !!e && e.getClientRects().length > 0; const p = document.querySelector('.dsp-panel--factory'); const tx = (e) => e.textContent.replace(/\\s+/g, ' ').trim(); const rows = [...p.querySelectorAll('.dsp-fr')];
      return JSON.stringify({ idle: vis(p), run: vis(document.querySelector('.dsp-panel--frun')), primary: [...p.querySelectorAll('.ds-btn--primary')].map(tx), heads: [...p.querySelectorAll('.dsp-sect')].map((e) => tx(e)), rows: rows.length, rowH: Math.min(...rows.map((e) => e.getBoundingClientRect().height)), bad: p.querySelectorAll('.dsp-fr > .ds-dot--bad').length, done: p.querySelectorAll('.dsp-fr > .ds-dot--idle').length, green: p.querySelectorAll('.dsp-fr > .ds-dot--ok').length, cut: rows.filter((e) => { const b = e.querySelector('.dsp-fr__rt').getBoundingClientRect(), a = e.getBoundingClientRect(); return b.right > a.right; }).length, icons: [...p.querySelectorAll('svg.ic')].filter((e) => e.innerHTML).length }); })()` })).result);
    await h.handle({ type: 'browserClose', key: key2 });
    const good = r.idle && !r.run && r.primary.join('|') === 'Start a factory' && r.heads.join('|') === 'Earlier runs 8|Triggers 1 Add trigger' && r.rows === 6 && r.rowH >= 44 && r.bad === 1 && r.done === 4 && r.green === 0 && r.cut === 0 && r.icons === 9;
    console.log((good ? 'ok    ' : 'FAIL  ') + 'the idle Factory panel in the default state: one primary, "Start a factory"; Earlier runs above Triggers; six two-line rows of 44 or more; a failed run in --bad, finished runs in --t3, no green on a run that is over' + (good ? '' : ' (' + JSON.stringify(r) + ')')); if (!good) bad++; }
  { const key3 = 'keys-factory-phone'; const seen = [];
    await h.handle({ type: 'browserOpen', key: key3, url: 'http://127.0.0.1:' + PORT + '/dev/style/layout#factory', width: 390, height: 844, mobile: true, dpr: 2 });
    await sleep(500);
    for (const width of [390, 360, 320]) {
      await h.handle({ type: 'browserResize', key: key3, width, height: 844 });
      seen.push(JSON.parse((await h.handle({ type: 'browserEval', key: key3, code: `(() => { const vis = (e) => !!e && e.getClientRects().length > 0; const p = document.querySelector('.dsp-panel--frun'); const tx = (e) => e.textContent.replace(/\\s+/g, ' ').trim(); const t = p.querySelector('.dsp-ph__title');
        const rows = [...p.querySelectorAll('.dsp-tnode')]; const hit = (e) => { const b = e.getBoundingClientRect(); return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2 - 21) === e || e.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2 - 21)); };
        return JSON.stringify({ w: innerWidth, run: vis(p), chat: vis(document.querySelector('.dsp-chat.is-focus')), panel: Math.round(p.getBoundingClientRect().width), title: t.getBoundingClientRect().width >= t.scrollWidth - 0.5, kind: vis(p.querySelector('.dsp-ph__kind')), tools: [...p.querySelectorAll('.dsp-tools--m .ds-ib')].filter(vis).map((e) => e.title).join('|'),
          hidden: ['.dsp-fview', '.dsp-ft', '.dsp-fhd', '.dsp-ffoot', '.dsp-busy'].filter((q) => vis(p.querySelector(q))).join(','), card: vis(p.querySelector('.dsp-fw')), itemH: Math.min(...[...p.querySelectorAll('.dsp-fw__it')].map((e) => e.getBoundingClientRect().height)), allowArea: hit(p.querySelector('.dsp-fw .ds-btn')),
          rowH: Math.min(...rows.map((e) => e.getBoundingClientRect().height)), name: getComputedStyle(p.querySelector('.dsp-tnode__nm')).fontSize, namesCut: rows.filter((e) => { const n = e.querySelector('.dsp-tnode__nm > span'); return n.scrollWidth > n.clientWidth; }).length, namesClipped: rows.filter((e) => { const b = e.querySelector('.dsp-tnode__nm'), n = b.querySelector(':scope > span'); const pad = parseFloat(getComputedStyle(n).paddingRight) || 0; return n.getBoundingClientRect().right - pad > b.getBoundingClientRect().right + 0.5 || (n.scrollWidth > n.clientWidth && getComputedStyle(n).textOverflow !== 'ellipsis'); }).length, dock: vis(p.querySelector('.dsp-fdock')), chat2: tx(p.querySelector('.dsp-fdock .ds-btn')), strip: tx(document.querySelector('.dsp-strip__fac [aria-selected="true"]')), stripShown: vis(document.querySelector('.dsp-strip__fac')) && !vis(document.querySelector('.dsp-strip__std')), page: document.documentElement.scrollWidth <= innerWidth }); })()` })).result));
    }
    await h.handle({ type: 'browserClose', key: key3 });
    const good = seen.every((x) => x.run && !x.chat && x.panel === x.w && x.title && x.kind && x.tools === 'More|Close' && x.hidden === '' && x.card && x.itemH >= 52 && x.allowArea && x.rowH >= 48 && x.name === '14.5px' && x.namesClipped === 0 && (x.w < 360 || x.namesCut === 0) && x.dock && x.chat2 === 'Chat' && x.strip === 'Factory, r7' && x.stripShown && x.page);
    console.log((good ? 'ok    ' : 'FAIL  ') + 'the running Factory panel on a phone (#factory at 390, 360 and 320): it takes the chat\'s place across the whole screen, under a strip with "Factory, r7" selected; the header has the run\'s name, "…" and Close; the waiting card with rows of 52 or more and Allow once 44 high to the finger, tree rows of 48 or more with every name whole at 390 and 360 and none cut without an ellipsis at 320 (' + seen.map((x) => x.namesCut + ' shortened at ' + x.w).join(', ') + '), the dock with Chat; no tiles, view switch, timer or foot, as in the spec\'s phone panel; the page is no wider than the screen' + (good ? '' : ' (' + JSON.stringify(seen) + ')')); if (!good) bad++; }
}

// A sheet opened on a desktop page, where the scrollbar takes room: nothing behind it moves sideways.
for (const [width, height] of [[1280, 900], [1920, 1080]]) {
  const d = 'keys-desk-' + width;
  await h.handle({ type: 'browserOpen', key: d, url: 'http://127.0.0.1:' + PORT + '/dev/style', width, height });
  const evd = async (code) => { const r = await h.handle({ type: 'browserEval', key: d, code }); if (!r.ok) throw new Error(r.error); return r.result; };
  const r = JSON.parse(await evd(`(() => { const st = document.querySelector('[data-ds-sheet="dsp-sheet"]'); st.scrollIntoView({ block: 'center' }); const main = document.querySelector('.dsp-page'); const m = () => ({ x: st.getBoundingClientRect().left, w: document.body.getBoundingClientRect().width, mw: main.getBoundingClientRect().width, mx: main.getBoundingClientRect().left, bar: innerWidth - document.documentElement.clientWidth, y: scrollY });
    const before = m(); st.click(); const open = m(); const style = document.documentElement.getAttribute('style') || ''; const sheet = document.getElementById('dsp-sheet'); const sc = sheet.previousElementSibling.getBoundingClientRect(), sh = sheet.getBoundingClientRect(); const cover = { scrim: [sc.left, sc.top, sc.width, sc.height], win: [0, 0, innerWidth, innerHeight], sheetRight: sh.right, sheetLeft: sh.left }; CrundiDS.closeSheet(); const after = m(); return JSON.stringify({ before, open, after, style, cover, left: document.documentElement.getAttribute('style') || '' }); })()`));
  const same = (a, b) => a.x === b.x && a.w === b.w && a.mw === b.mw && a.mx === b.mx && a.y === b.y;
  const covers = JSON.stringify(r.cover.scrim) === JSON.stringify(r.cover.win) && r.cover.sheetLeft === 0 && r.cover.sheetRight === r.cover.win[2];
  const good = r.before.bar > 0 && same(r.open, r.before) && same(r.after, r.before) && covers && /overflow: hidden/.test(r.style) && !/gutter/.test(r.style) && r.left === '';
  console.log((good ? 'ok    ' : 'FAIL  ') + 'a sheet opened at ' + width + ' with a scrollbar of ' + r.before.bar + ' px: the opener, the page column and the body stay as they were, before, open and after, and the scrim and the sheet reach the window\'s edge' + (good ? '' : ' (' + JSON.stringify(r) + ')')); if (!good) bad++;
  await h.handle({ type: 'browserClose', key: d });
}

// A page that had set its own root overflow inline, in any form, has exactly that back after a sheet opened and closed.
{
  const d = 'keys-root';
  await h.handle({ type: 'browserOpen', key: d, url: 'http://127.0.0.1:' + PORT + '/dev/style', width: 1280, height: 900 });
  const evd = async (code) => { const r = await h.handle({ type: 'browserEval', key: d, code }); if (!r.ok) throw new Error(r.error); return r.result; };
  const cases = ['overflow-y: hidden;', 'overflow-x: clip;', 'overflow-y: scroll;', 'overflow: hidden auto;', 'overflow-x: hidden; padding-right: 7px;', ''];
  const r = JSON.parse(await evd(`(() => { const root = document.documentElement; const sheet = document.getElementById('dsp-sheet'); const out = [];
    const read = () => { const c = getComputedStyle(root); return { attr: root.getAttribute('style') || '', ox: c.overflowX, oy: c.overflowY, pad: c.paddingRight }; };
    for (const css of ${JSON.stringify(cases)}) { if (css) root.setAttribute('style', css); else root.removeAttribute('style');
      const before = read(); CrundiDS.openSheet(sheet); const open = read(); CrundiDS.closeSheet(); const after = read();
      out.push({ css, same: before.attr === after.attr && before.ox === after.ox && before.oy === after.oy && before.pad === after.pad, held: open.ox === 'hidden' && open.oy === 'hidden', before, after }); }
    root.removeAttribute('style'); return JSON.stringify(out); })()`));
  for (const c of r) { const good = c.same && c.held;
    console.log((good ? 'ok    ' : 'FAIL  ') + 'a root with ' + (c.css ? 'inline "' + c.css + '"' : 'no inline style') + ': held while a sheet is open, and the same style and computed overflow after it closes' + (good ? '' : ' (' + JSON.stringify(c) + ')')); if (!good) bad++; }
  await h.handle({ type: 'browserClose', key: d });
}

const logs = await h.handle({ type: 'browserConsole', key: k });
console.log('console:', JSON.stringify((logs.logs || []).map((l) => l.text)).slice(0, 300));
await h.handle({ type: 'browserClose', key: k }); await end(bad ? 1 : 0);

// F124 and F125: the sheet's two timers, and a sheet taken out of the page while it is dragged or sliding off.
// On the script as it was before the fix all four of these fail (seen in redesign phase 1's run).
// h: the browser module; m: the key of a page open on /dev/style at 390 x 844 with touch; say(good, what, got); sleep(ms).
async function sheetTimerChecks({ h, m, say, sleep }) {
  const evm = async (code) => { const r = await h.handle({ type: 'browserEval', key: m, code }); if (!r.ok) throw new Error(r.error); return r.result; };
  const open = async () => JSON.parse(await evm(`(() => { const st = document.querySelector('[data-ds-sheet="dsp-sheet"]'); const sheet = document.getElementById('dsp-sheet');
    if (sheet.hidden) { st.scrollIntoView({ block: 'center' }); st.focus(); st.click(); }
    return new Promise((done) => setTimeout(() => { const s = sheet.getBoundingClientRect(), t = sheet.querySelector('.ds-sheet__title').getBoundingClientRect();
      done(JSON.stringify({ top: Math.round(s.top), cx: Math.round(s.left + s.width / 2), title: Math.round(t.top + t.height / 2) })); }, 450)); })()`));
  // Watches the sheet from the second lift until it is hidden: where its top is and what its inline transform says, every frame.
  const WATCH = `(() => { const sheet = document.getElementById('dsp-sheet'); window.__w = { ends: [], frames: [], hiddenAt: 0 };
    if (!window.__wOn) { window.__wOn = true;
      document.addEventListener('touchend', () => { const w = window.__w; w.ends.push(Date.now());
        if (w.ends.length === 2) { const tick = () => { w.frames.push([Date.now() - w.ends[1], Math.round(sheet.getBoundingClientRect().top), sheet.style.transform, sheet.hidden]); if (sheet.hidden) { w.hiddenAt = Date.now() - w.ends[1]; return; } if (Date.now() - w.ends[1] < 700) requestAnimationFrame(tick); }; tick(); } }, true); }
    return 'ok'; })()`;
  const read = async () => JSON.parse(await evm('JSON.stringify(window.__w)'));

  // F124, with a real finger: a short drag let go (it starts back to its place), then at once a second drag that
  // closes it. The second lift has to come inside the 160 ms the first one's timer waits; how fast sent touches
  // reach the page depends on the machine, so the page records the two lifts and a try outside the window is tried again.
  let hit = null; const missed = [];
  for (let tries = 0; tries < 8 && !hit; tries++) {
    const at = await open();
    await evm(WATCH);
    const steps = [
      { type: 'touchStart', points: [{ x: at.cx, y: at.title, id: 1 }], wait: 30 },
      { type: 'touchMove', points: [{ x: at.cx, y: at.title + 20, id: 1 }], wait: 30 },
      { type: 'touchMove', points: [{ x: at.cx, y: at.title + 40, id: 1 }], wait: 120 },
      { type: 'touchEnd', points: [], wait: 0 },
      { type: 'touchStart', points: [{ x: at.cx, y: at.title + 20, id: 2 }], wait: 0 },
      { type: 'touchMove', points: [{ x: at.cx, y: at.title + 180, id: 2 }], wait: 0 },
      { type: 'touchEnd', points: [], wait: 700 },
    ];
    await h.handle({ type: 'browserTouch', key: m, steps });
    const w = await read();
    const gap = w.ends.length >= 2 ? w.ends[1] - w.ends[0] : -1;
    const state = JSON.parse(await evm(`(() => { const s = document.getElementById('dsp-sheet'); return JSON.stringify({ hidden: s.hidden, transform: s.style.transform, transition: s.style.transition }); })()`));
    if (gap > 20 && gap < 160 && w.frames.length > 2) hit = { gap, at, w, state };
    else { missed.push(gap); if (!state.hidden) await evm(`(() => { CrundiDS.closeSheet(); return 'ok'; })()`); }
  }
  if (hit) {
    const tops = hit.w.frames.filter((f) => !f[3]).map((f) => f[1]);
    const backUp = tops.some((t, i) => i > 0 && t < tops[i - 1] - 1);
    // The first frame is the lift itself, before the script has answered it; from the frame the slide is set, it stays set until the sheet is hidden.
    const shown = hit.w.frames.filter((f) => !f[3]); const from = shown.findIndex((f) => f[2] === 'translateY(100%)');
    const kept = from >= 0 && from <= 1 && shown.slice(from).every((f) => f[2] === 'translateY(100%)');
    say(!backUp && kept && hit.state.hidden && hit.state.transform === '' && hit.w.hiddenAt > 100 && hit.w.hiddenAt < 400,
      'a short drag let go, then a second drag that closes it ' + hit.gap + ' ms later (inside the first one\'s 160 ms): the sheet goes down and off, never back up (its top frame by frame: ' + tops.join(', ') + '; hidden after ' + hit.w.hiddenAt + ' ms)',
      { gap: hit.gap, frames: hit.w.frames, state: hit.state });
  } else say(false, 'a short drag let go, then a second drag that closes it inside 160 ms: no try landed inside the window on this machine (gaps ' + missed.join(', ') + ')', { missed });

  // The same race made certain: a real finger for the short drag, then, 60 ms after it lifts, a mouse drag shut from
  // the page itself. The first timer falls due 100 ms into the slide.
  {
    const at = await open();
    await evm(`(() => { const sheet = document.getElementById('dsp-sheet'); const t = sheet.querySelector('.ds-sheet__title'); window.__race = null;
      const once = () => { document.removeEventListener('touchend', once, true); const t0 = Date.now();
        setTimeout(() => { const b = t.getBoundingClientRect(); const x = b.left + 20, y = b.top + b.height / 2;
          const ev = (type, dy, buttons) => (type === 'pointerdown' ? t : document).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, buttons, clientX: x, clientY: y + dy }));
          ev('pointerdown', 0, 1); ev('pointermove', 30, 1); ev('pointermove', 130, 1); ev('pointerup', 130, 0);
          const frames = []; const began = Date.now(); const tick = () => { frames.push([Date.now() - began, Math.round(sheet.getBoundingClientRect().top), sheet.style.transform, sheet.hidden]); if (sheet.hidden || Date.now() - began > 600) { window.__race = { slideBegan: began - t0, frames }; return; } requestAnimationFrame(tick); }; tick();
        }, 60); };
      document.addEventListener('touchend', once, true); return 'ok'; })()`);
    await h.handle({ type: 'browserTouch', key: m, steps: [
      { type: 'touchStart', points: [{ x: at.cx, y: at.title, id: 1 }], wait: 30 },
      { type: 'touchMove', points: [{ x: at.cx, y: at.title + 20, id: 1 }], wait: 30 },
      { type: 'touchMove', points: [{ x: at.cx, y: at.title + 40, id: 1 }], wait: 120 },
      { type: 'touchEnd', points: [], wait: 900 },
    ] });
    const r = JSON.parse(await evm('JSON.stringify(window.__race)'));
    const shown = r ? r.frames.filter((f) => !f[3]) : [];
    const tops = shown.map((f) => f[1]);
    const good = !!r && shown.length > 2 && !tops.some((t, i) => i > 0 && t < tops[i - 1] - 1) && shown.every((f) => f[2] === 'translateY(100%)') && r.frames[r.frames.length - 1][3] === true;
    say(good, 'the same with the second drag 60 ms after the lift, so the first timer falls due in the middle of the slide: the sheet keeps going down (its top frame by frame: ' + tops.join(', ') + ') and is then hidden', r);
    await evm(`(() => { const s = document.getElementById('dsp-sheet'); if (!s.hidden) CrundiDS.closeSheet(); return 'ok'; })()`);
  }

  // F125: a sheet taken out of the page while it slides off, or while it is dragged, then put back and opened: it sits in its open place.
  for (const [how, what] of [['slide', 'while it slides off'], ['drag', 'in the middle of a drag']]) {
    await open();
    const r = JSON.parse(await evm(`(() => { const sheet = document.getElementById('dsp-sheet'); const t = sheet.querySelector('.ds-sheet__title'); const b = t.getBoundingClientRect(); const x = b.left + 20, y = b.top + b.height / 2; const home = Math.round(sheet.getBoundingClientRect().top);
      const ev = (type, dy, buttons) => (type === 'pointerdown' ? t : document).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, buttons, clientX: x, clientY: y + dy }));
      ev('pointerdown', 0, 1); ev('pointermove', 30, 1); ev('pointermove', ${how === 'slide' ? 130 : 60}, 1); ${how === 'slide' ? "ev('pointerup', 130, 0);" : ''}
      const at = { transform: sheet.style.transform, transition: sheet.style.transition };
      return new Promise((done) => setTimeout(() => { const next = sheet.nextSibling; sheet.remove();
        setTimeout(() => { const gone = { transform: sheet.style.transform, transition: sheet.style.transition, root: document.documentElement.style.overflow };
          document.body.insertBefore(sheet, next); CrundiDS.openSheet(sheet);
          setTimeout(() => { const s = sheet.getBoundingClientRect(); done(JSON.stringify({ home, at, gone, open: !sheet.hidden, top: Math.round(s.top), bottom: Math.round(s.bottom), screen: innerHeight, transform: sheet.style.transform, transition: sheet.style.transition })); }, 450); }, 300); }, 40)); })()`));
    say(r.open && r.top === r.home && r.bottom === r.screen && r.transform === '' && r.transition === '' && r.gone.transform === '' && r.gone.transition === '' && r.gone.root === '',
      'a sheet taken out of the page ' + what + ' (it was at ' + r.at.transform + '), put back and opened: it sits in its open place, with no transform or transition left on it', r);
    await evm(`(() => { CrundiDS.closeSheet(); return 'ok'; })()`);
  }
}

// F129 and F130: a sheet or menu taken out of the page while open and put back without being opened, and a still
// press across the return's timer. On the script as it was before the fix these fail (seen in redesign phase 1's run).
// h: the browser module; m: the key of a page open on /dev/style at 390 x 844 with touch; say(good, what, got); sleep(ms).
async function putBackChecks({ h, m, say, sleep }) {
  const evm = async (code) => { const r = await h.handle({ type: 'browserEval', key: m, code }); if (!r.ok) throw new Error(r.error); return r.result; };

  // F129, a sheet: removed while open (at rest, in the middle of a drag, while it slides off), put back and not opened.
  for (const [how, what] of [['rest', 'at rest'], ['drag', 'in the middle of a drag'], ['slide', 'while it slides off']]) {
    const r = JSON.parse(await evm(`(() => { const st = document.querySelector('[data-ds-sheet="dsp-sheet"]'); const sheet = document.getElementById('dsp-sheet'); const scrim = sheet.previousElementSibling;
      const wait = (ms) => new Promise((d) => setTimeout(d, ms));
      const look = () => { const b = sheet.getBoundingClientRect(); return { hidden: sheet.hidden, isOpen: sheet.classList.contains('is-open'), shown: sheet.getClientRects().length > 0, top: Math.round(b.top), scrimHidden: scrim.hidden, root: document.documentElement.style.overflow }; };
      return (async () => {
        if (!sheet.hidden) CrundiDS.closeSheet();
        st.scrollIntoView({ block: 'center' }); st.focus(); st.click(); await wait(450);
        const home = Math.round(sheet.getBoundingClientRect().top);
        const t = sheet.querySelector('.ds-sheet__title'); const b = t.getBoundingClientRect(); const x = b.left + 20, y = b.top + b.height / 2;
        const ev = (type, dy, buttons) => (type === 'pointerdown' ? t : document).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, buttons, clientX: x, clientY: y + dy }));
        ${how === 'rest' ? '' : "ev('pointerdown', 0, 1); ev('pointermove', 30, 1); ev('pointermove', " + (how === 'slide' ? 130 : 60) + ", 1);"} ${how === 'slide' ? "ev('pointerup', 130, 0);" : ''}
        await wait(40);
        const next = sheet.nextSibling; sheet.remove(); await wait(100);
        document.body.insertBefore(sheet, next); await wait(60);
        const back = look(); const y0 = scrollY;
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); CrundiDS.closeSheet(); await wait(30);
        const afterEsc = look();
        CrundiDS.openSheet(sheet); await wait(450); const opened = look();
        CrundiDS.closeSheet(); await wait(30); const closed = look();
        return JSON.stringify({ home, back, afterEsc, opened, closed });
      })(); })()`));
    const gone = (x) => x.hidden && !x.isOpen && !x.shown && x.scrimHidden && x.root === '';
    say(gone(r.back) && gone(r.afterEsc) && !r.opened.hidden && r.opened.isOpen && r.opened.top === r.home && !r.opened.scrimHidden && r.opened.root === 'hidden' && gone(r.closed),
      'a sheet taken out of the page ' + what + ' and put back without being opened: it is hidden, nothing of it is on the screen and the page is free; then it opens in its place and closes as usual', r);
  }

  // F129, a menu: removed while open, put back and not opened.
  {
    const r = JSON.parse(await evm(`(() => { const trig = document.querySelector('[data-ds-menu="dsp-menu-later"]'); const menu = document.getElementById('dsp-menu-later');
      const wait = (ms) => new Promise((d) => setTimeout(d, ms));
      const look = () => ({ hidden: menu.hidden, isOpen: menu.classList.contains('is-open'), shown: menu.getClientRects().length > 0, expanded: trig.getAttribute('aria-expanded') });
      return (async () => {
        trig.scrollIntoView({ block: 'center' }); await wait(300); trig.focus(); trig.click(); await wait(250);
        const was = look();
        const next = menu.nextSibling; menu.remove(); await wait(100);
        document.body.insertBefore(menu, next); await wait(60);
        const back = look();
        CrundiDS.closeMenu(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(30);
        const afterEsc = look();
        trig.click(); await wait(250); const opened = look();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(30); const closed = look();
        return JSON.stringify({ was, back, afterEsc, opened, closed });
      })(); })()`));
    const gone = (x) => x.hidden && !x.isOpen && !x.shown && x.expanded === 'false';
    say(!r.was.hidden && r.was.expanded === 'true' && gone(r.back) && gone(r.afterEsc) && !r.opened.hidden && r.opened.isOpen && r.opened.shown && r.opened.expanded === 'true' && gone(r.closed),
      'a menu taken out of the page while open and put back without being opened: it is hidden and its trigger says collapsed, which is true; then it opens and closes as usual', r);
  }

  // F130, with a real finger: a short drag let go, then a still press (no move) held across the return's timer. Afterwards
  // nothing of the return is left on the sheet. The page records the lifts and the press, so a try whose press did not
  // span the timer (160 ms after the first lift) is tried again.
  {
    let hit = null; const missed = [];
    for (let tries = 0; tries < 6 && !hit; tries++) {
      const at = JSON.parse(await evm(`(() => { const st = document.querySelector('[data-ds-sheet="dsp-sheet"]'); const sheet = document.getElementById('dsp-sheet'); if (sheet.hidden) { st.scrollIntoView({ block: 'center' }); st.focus(); st.click(); }
        window.__p = { ends: [], starts: [] };
        if (!window.__pOn) { window.__pOn = true; document.addEventListener('touchstart', () => window.__p.starts.push(Date.now()), true); document.addEventListener('touchend', () => window.__p.ends.push(Date.now()), true); }
        return new Promise((done) => setTimeout(() => { const s = sheet.getBoundingClientRect(), t = sheet.querySelector('.ds-sheet__title').getBoundingClientRect(); done(JSON.stringify({ top: Math.round(s.top), cx: Math.round(s.left + s.width / 2), title: Math.round(t.top + t.height / 2) })); }, 450)); })()`));
      await h.handle({ type: 'browserTouch', key: m, steps: [
        { type: 'touchStart', points: [{ x: at.cx, y: at.title, id: 1 }], wait: 30 },
        { type: 'touchMove', points: [{ x: at.cx, y: at.title + 20, id: 1 }], wait: 30 },
        { type: 'touchMove', points: [{ x: at.cx, y: at.title + 40, id: 1 }], wait: 120 },
        { type: 'touchEnd', points: [], wait: 50 },
        { type: 'touchStart', points: [{ x: at.cx, y: at.title, id: 2 }], wait: 260 },
        { type: 'touchEnd', points: [], wait: 350 },
      ] });
      const r = JSON.parse(await evm(`(() => { const s = document.getElementById('dsp-sheet'); const p = window.__p; return JSON.stringify({ pressFrom: p.starts[1] - p.ends[0], pressTo: p.ends[1] - p.ends[0], open: !s.hidden, top: Math.round(s.getBoundingClientRect().top), transform: s.style.transform, transition: s.style.transition }); })()`));
      if (r.pressFrom < 160 && r.pressTo > 160) hit = { at, r }; else missed.push(r.pressFrom + ' to ' + r.pressTo);
    }
    if (hit) say(hit.r.open && hit.r.top === hit.at.top && hit.r.transform === '' && hit.r.transition === '',
      'a short drag let go, then a finger held still on the sheet from ' + hit.r.pressFrom + ' to ' + hit.r.pressTo + ' ms after the lift (across the return\'s timer at 160): the sheet is in its place with no inline transform or transition left', hit.r);
    else say(false, 'a still press across the return\'s timer: no try had the press span 160 ms after the lift on this machine (' + missed.join('; ') + ')', { missed });
    await evm(`(() => { const s = document.getElementById('dsp-sheet'); if (!s.hidden) CrundiDS.closeSheet(); return 'ok'; })()`);
  }
}
