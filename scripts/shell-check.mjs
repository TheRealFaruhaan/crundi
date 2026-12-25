#!/usr/bin/env node
// The browser check of the shell's top bar (docs/build/redesign-2.md 3.1, P10; the fold by fit of F236 and F243):
// at every desktop width, with a fresh and a stale usage reading, the approvals button and two widget chips (and the
// Telegram pill at the narrow ones, F255), and a short and a long project name, nothing is pushed out of the bar,
// the connection lies inside the window, the project's name keeps 36 at least and ends in an ellipsis when it is
// cut (never clipped mid-word), its chevron stays, and the folds come in their order (chips, pace word and reset,
// the stacked pair, the connection's word, the Telegram pill, then a stale sample's 'last known' words, which stay
// in words otherwise, 16 after the stacked pair; with the fullest bar the words still show at 641, as Android's,
// F330), the connection inside the bar's own right padding. From 1180 the search says its words whole or not at all
// (native and web, round 11), and under it there is none. Across the phone breakpoint, 768 to 640, the strip's
// current chip is the panel on screen (F329).
// scripts/test-shell.mjs holds the rules in the source; this measures what they do in a real browser.
//
//   a dev Crundi on loopback, started from a clean environment so nothing of a live server reaches it (a shell
//   opened from Crundi carries TELEGRAM_BOT_TOKEN, and a dev instance given it polls the live bot), for example
//     env -i PATH=/usr/bin:/bin HOME=<tmp> USERPROFILE=<tmp> XDG_CONFIG_HOME=<tmp>/.config DATA_DIR=<tmp>/data \
//       DOTENV_PATH=<tmp>/.env DEV_WEB_PORT=<free port> node src/index.js --dev
//   with a sign-in method set on it (POST /api/auth/setup, or its setup screen: until then the app does not show),
//   and stopped by its PID afterwards; then
//   node scripts/shell-check.mjs --url http://127.0.0.1:<port> --key <the API_KEY it printed at start>
//   (SHELL_CHECK_VERBOSE=1 prints what was measured under every line, not only under a failure)
//
// Not in npm run check: it needs Chrome and a running dev Crundi. It signs in with the dev instance's own key
// (loopback only), draws the readings, the approvals button and the chips into the page itself (no server state is
// changed), uses the server's own headless browser module with a temporary data folder, and closes its browser
// whatever happens.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : ''; };
const base = String(arg('url') || '').replace(/\/+$/, '');
const key = String(arg('key') || process.env.CRUNDI_DEV_KEY || '').trim();
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base) || !key) {
  console.error('usage: node scripts/shell-check.mjs --url http://127.0.0.1:<port> --key <dev API_KEY>');
  process.exit(2);
}
const port = parseInt(base.split(':').pop(), 10);
if ([80, 443, 8888, 22, 53].includes(port) || (port >= 7480 && port <= 7599)) { console.error('not that port: it is the live server\'s or the machine\'s'); process.exit(2); }

const data = mkdtempSync(join(tmpdir(), 'crundi-shell-check-'));
process.env.DATA_DIR = data;
const browser = await import(pathToFileURL(join(ROOT, 'src', 'browser-headless.js')).href);
let stopping = null;
const closeThenExit = (code) => {
  stopping = stopping || browser.shutdown().catch(() => { /* already gone */ }).then(() => { rmSync(data, { recursive: true, force: true }); process.exit(code); });
  return stopping;
};
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => { console.error('stopped by ' + sig + ': the browser is closed'); closeThenExit(1); });

let failed = 0, passed = 0;
const ok = (cond, what, detail) => {
  if (cond) { passed++; console.log("  PASS  " + what + (process.env.SHELL_CHECK_VERBOSE && detail ? "\n        " + detail : "")); }
  else { failed++; console.log('  FAIL  ' + what + (detail ? '\n        ' + detail : '')); }
};
const call = async (msg) => { const r = await browser.handle(msg); if (!r.ok) throw new Error(msg.type + ': ' + r.error); return r; };
// SHELL_CHECK_SHOTS=<folder> keeps a picture of the bar at 1024, 1180 and 1440 (for a look, not a check).
const picture = async (name) => { const to = process.env.SHELL_CHECK_SHOTS; if (!to) return; const r = await browser.handle({ type: 'browserScreenshot', key: 'shell-check' }); if (r.ok) writeFileSync(join(to, name + '.png'), Buffer.from(r.data, 'base64')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The reading the check shows, fresh or stale, is put behind the shared meters' own drawing: whenever the page draws
// the top bar's meters (drawMeters, in whatever form the fold asks for, the stacked pair at 3), it draws this one,
// not the dev instance's own (which has no Claude to read). Then the approvals button, the Telegram pill when asked,
// and two chips go into the bar, as the page shows them. The bar fits itself on the next frame.
const SETUP = (stale, tg) => `(() => {
  const now = Date.now(), H = 3600e3, top = document.getElementById('topbar'), btn = document.getElementById('shl-meters');
  window.__shlCheckStale = ${stale};
  if (!CrundiDS.__shlCheck) {
    const draw = CrundiDS.meters;
    CrundiDS.__shlCheck = true;
    CrundiDS.meters = (el, pair, o) => {
      if (el !== btn) return draw(el, pair, o);
      const t = Date.now();
      const mine = {
        five: { label: '5 hours', short: '5h', model: CrundiDS.pace({ used: 21, resetsAt: t + 4 * H + 8 * 60e3, windowMs: 5 * H, now: t, segments: 5 }), showReset: false },
        week: { label: 'Week', short: 'Wk', model: CrundiDS.pace({ used: 70, resetsAt: t + 52 * H, windowMs: 168 * H, now: t, segments: 7 }), showReset: true },
      };
      return draw(el, mine, { compact: !!(o && o.compact), stale: window.__shlCheckStale, error: 'shell-check', updatedAt: t - H });
    };
  }
  CrundiDS.meters(btn, null, { compact: top.classList.contains('shl-top--f3') });
  const ap = document.getElementById('approvals-btn'); ap.hidden = false; document.getElementById('approvals-count').textContent = '2';
  const tgb = document.getElementById('tg-badge'); if (tgb.hidden !== !${tg}) tgb.hidden = !${tg};
  const host = document.getElementById('wg-chips');
  if (!host.querySelector('.shl-check-chip')) {
    host.hidden = false;
    for (const t of ['Build', 'Deploy queue']) { const b = document.createElement('button'); b.className = 'wf-chip shl-check-chip'; b.setAttribute('aria-label', t); b.textContent = t + ' 42%'; host.appendChild(b); }
    // The page folds a chip by its widget (D13); these have none, so they follow the same count here.
    const room = CrundiWidgets.setChipRoom;
    CrundiWidgets.setChipRoom = (n) => { room(n); host.querySelectorAll('.shl-check-chip').forEach((b, i) => { if (b.hidden !== i >= n) b.hidden = i >= n; }); };
  }
  return document.getElementById('shl-meters').classList.contains('is-stale') === ${stale};
})()`;
// What is measured: the bar's overflow, the name's cut and the chevron's place, the connection, the folds.
const MEASURE = `(() => {
  const top = document.getElementById('topbar'), where = top.querySelector('.shl-where');
  const name = document.getElementById('current-project'), chev = document.querySelector('#shl-proj > svg:last-child, #shl-proj > .ic:last-child');
  const conn = document.getElementById('conn-badge');
  const w = where.getBoundingClientRect(), n = name.getBoundingClientRect(), c = chev ? chev.getBoundingClientRect() : null, k = conn.getBoundingClientRect();
  return JSON.stringify({
    barOver: top.scrollWidth - top.clientWidth,
    cut: name.scrollWidth > name.clientWidth + 0.5, ellipsis: getComputedStyle(name).textOverflow,
    nameIn: n.right <= w.right + 0.5, chevIn: !!c && c.width > 0 && c.right <= w.right + 0.5,
    // Inside the window and inside the bar's own right padding (8, as Android's padding end).
    connIn: k.width > 0 && k.right <= Math.min(document.documentElement.clientWidth, top.getBoundingClientRect().right - (parseFloat(getComputedStyle(top).paddingRight) || 0)) + 0.5, nameW: Math.round(name.clientWidth),
    folds: [1, 2, 3, 4, 5, 6].filter((i) => top.classList.contains('shl-top--f' + i)),
    // 'last known' in words (F330): the stale part of the meters, read as it is drawn.
    staleWords: (() => { const st = document.querySelector('#shl-meters.is-stale > .ds-meter__stale'); if (!st) return null; const cs = getComputedStyle(st); return parseFloat(cs.fontSize) > 0 && st.getBoundingClientRect().width > 20 && /last known/.test(st.textContent); })(),
    tgShown: (() => { const t = document.getElementById('tg-badge'); return !t.hidden && t.getClientRects().length > 0; })(),
    compact: document.getElementById('shl-meters').classList.contains('ds-meters--compact'),
    // The search: its words whole or not shown, and its icon and keys always whole.
    search: (() => { const s = document.getElementById('shl-search'), t = s.querySelector('.shl-search__t'), b = s.getBoundingClientRect(), k = document.getElementById('shl-search-k').getBoundingClientRect(), i = s.querySelector('.ic').getBoundingClientRect(); if (!b.width) return null; return { w: Math.round(b.width), words: t.getClientRects().length > 0, cut: t.scrollWidth > t.clientWidth + 0.5, whole: i.left >= b.left && i.right <= k.left && k.right <= b.right + 0.5, left: Math.round(b.right - k.right) }; })(),
    // The room between the stacked pair and 'last known' (16, Android's MetersGap, F330).
    pairGap: (() => { const b = document.querySelector('#shl-meters.ds-meters--compact.is-stale'), st = b && b.querySelector(':scope > .ds-meter__stale'); if (!st || !(st.getBoundingClientRect().width > 0)) return null; const ms = [...b.querySelectorAll(':scope > .ds-meter')].filter((x) => x.getClientRects().length); if (!ms.length) return null; return Math.round(st.getBoundingClientRect().left - Math.max(...ms.map((x) => x.getBoundingClientRect().right))); })(),
  });
})()`;

try {
  const a = await (await fetch(base + '/api/auth/local', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) })).json();
  if (!a.ok) throw new Error('sign-in refused: ' + (a.error || 'unknown'));
  const k = 'shell-check';
  await call({ type: 'browserOpen', key: k, url: base + '/dev/null-shell-check', width: 1440, height: 900 });
  const ev = async (code) => (await call({ type: 'browserEval', key: k, code })).result;
  // The first project, open, so the workbench has panels to show (the strip check).
  const list = await (await fetch(base + '/api/projects', { headers: { Authorization: 'Bearer ' + a.token } })).json().catch(() => null);
  const first = list && list.projects && list.projects[0] ? list.projects[0].alias : '';
  await ev('localStorage.setItem("crundi_token", ' + JSON.stringify(a.token) + '); localStorage.setItem("crundi_refresh", ' + JSON.stringify(a.refreshToken || '') + '); localStorage.setItem("crundi_last_project", ' + JSON.stringify(first) + '); "ok"');
  await call({ type: 'browserNavigate', key: k, url: base + '/' });
  // The app is up when the top bar and the shared script are. If it never shows (the setup screen of an instance
  // with no sign-in method), that is the one failure, said once, and nothing else is measured.
  let up = false;
  for (let i = 0; i < 60 && !up; i++) {
    // Up: the start-up screen gone, no sign-in or setup screen showing, the app and its top bar on screen.
    // (The browser module hands a result back as text: "false" is not up.)
    up = String(await ev('(() => { const on = (id) => { const e = document.getElementById(id); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).display !== "none"; }; return !!window.CrundiDS && !on("boot") && !on("login-screen") && on("app") && on("topbar"); })()')) === 'true';
    if (!up) await sleep(250);
  }
  if (!up) throw Object.assign(new Error('the app did not come up: set a sign-in method on the dev instance (POST /api/auth/setup), then run this again'), { said: true });
  const NAMES = ['Atlas', 'The extraordinarily long project name that goes on'];
  const WIDTHS = [641, 700, 741, 760, 768, 800, 820, 900, 940, 1024, 1180, 1240, 1280, 1366, 1440];
  // Fresh and stale at every width, then the fullest bar, stale with the Telegram pill too, at the narrowest ones
  // (F255: the pill goes last, after the connection's word).
  const RUNS = [{ stale: false, tg: false, widths: WIDTHS }, { stale: true, tg: false, widths: WIDTHS }, { stale: true, tg: true, widths: [641, 644, 660, 700, 760, 800, 1024] }];
  for (const { stale, tg, widths } of RUNS) {
    for (const nm of NAMES) {
      for (const width of widths) {
        await call({ type: 'browserResize', key: k, width, height: 900 });
        await ev('document.getElementById("current-project").textContent = ' + JSON.stringify(nm) + '; "ok"');
        // Drawn twice: the second time in the form the fold settled on (the stacked pair once it has folded to 3).
        let drawn = String(await ev(SETUP(stale, tg))) === 'true';
        await sleep(150);
        drawn = String(await ev(SETUP(stale, tg))) === 'true' && drawn;
        await sleep(150);
        const m = JSON.parse(await ev(MEASURE));
        const at = width + ' wide, "' + (nm.length > 12 ? nm.slice(0, 12) + '…' : nm) + '", ' + (stale ? 'last known' : 'fresh') + ', approvals' + (tg ? ', the Telegram pill' : '') + ' and two chips';
        ok(drawn && m.barOver <= 1 && m.connIn, at + ': nothing is pushed out of the bar; the connection is inside the window', JSON.stringify(m));
        ok(m.nameIn && m.chevIn && m.nameW >= 35 && (!m.cut || m.ellipsis === 'ellipsis'), at + ': the name keeps 36, ends in an ellipsis when cut, and its chevron stays', JSON.stringify(m));
        ok(m.folds.every((f, i) => f === i + 1) && m.compact === m.folds.includes(3), at + ': the folds come in their order (' + (m.folds.join(', ') || 'none') + ')', JSON.stringify(m));
        ok(width < 1180 ? !m.search : m.search && !m.search.cut && m.search.whole && m.search.left <= 6, at + (width < 1180 ? ': no search, the bar has no room for it' : ': the search says its words whole or not at all, its icon and keys at its two ends'), JSON.stringify(m.search));
        if (width === 1440 && nm === 'Atlas') { if (!stale) ok(m.search.words, at + ': with room, the search has its words', JSON.stringify(m.search)); await picture('top-bar-1440' + (stale ? '-stale' : '')); }
        if (width === 1180 || width === 1024) await picture('top-bar-' + width + (stale ? '-stale' : '') + (nm.length > 12 ? '-long' : ''));
        if (width === 1440 && nm === 'Atlas') ok(!m.folds.length, at + ': with room, nothing folds', JSON.stringify(m));
        if (tg) ok(m.tgShown === !m.folds.includes(5), at + ': the Telegram pill shows unless the row has folded it, last', JSON.stringify(m));
        // F330: a stale sample says 'last known' in words at every desktop width, the stacked pair included, unless
        // the row has folded even that (the last fold, 6).
        if (stale) ok(m.staleWords === !m.folds.includes(6), at + ': \'last known\' is in words unless the row has folded it, last of all', JSON.stringify(m));
        // Beside the stacked pair the words sit 16 after it, as Android's (MetersGap).
        if (stale && m.compact && m.staleWords) ok(m.pairGap === 16, at + ': \'last known\' sits 16 after the stacked pair', JSON.stringify(m));
        // The fullest bar (stale, the pill, approvals, two chips): the words stay in from 641 on, after every other
        // fold, since "Widgets 2" has no dot of its own (Android's at 641 too).
        if (tg && nm === 'Atlas' && width <= 660) ok(m.folds.join() === '1,2,3,4,5' && !m.tgShown && m.staleWords, at + ': the pill has gone, \'last known\' is still in words', JSON.stringify(m));
      }
    }
  }
  // F329: across the phone breakpoint the strip and the body agree. At 768 (one column at a time) with two panels,
  // show the second by its chip, narrow to 640: the panel the strip marks as current is the one on screen.
  {
    await call({ type: 'browserResize', key: k, width: 768, height: 900 });
    await ev('(() => { for (const kind of ["notes", "files"]) { const b = document.createElement("button"); b.dataset.action = "wb-add"; b.dataset.kind = kind; document.body.appendChild(b); b.click(); b.remove(); } return "ok"; })()');
    await sleep(900);
    const picked = await ev('(() => { const chips = [...document.querySelectorAll("#shl-strip .ds-chip")]; const other = chips.find((c) => c.getAttribute("aria-selected") !== "true"); if (!other) return ""; other.click(); return other.dataset.key || ""; })()');
    await sleep(400);
    await call({ type: 'browserResize', key: k, width: 640, height: 900 });
    await sleep(900);
    const r = JSON.parse(await ev(`(() => {
      const sel = document.querySelector('#shl-strip .ds-chip[aria-selected="true"]');
      const key = sel ? sel.dataset.key : '';
      const el = key && (key.indexOf('leaf:') === 0 ? document.querySelector('#term-grid .mosaic-leaf[data-leaf-id="' + key.slice(5) + '"]') : document.querySelector('#term-grid .term-cell[data-cellkey="' + CSS.escape(key) + '"]'));
      const g = document.getElementById('term-grid').getBoundingClientRect(), b = el ? el.getBoundingClientRect() : null;
      return JSON.stringify({ key, shown: !!b && b.width > 0 && Math.abs(b.left - g.left) < 2 && b.right <= g.right + 2 });
    })()`));
    ok(!!picked && r.key === picked && r.shown, '768 to 640: the chip the strip marks as current is the panel on screen (F329)', JSON.stringify({ picked, r }));
  }
  await call({ type: 'browserClose', key: k }).catch(() => {});
} catch (err) {
  failed++;
  console.error(err && err.said ? '  FAIL  ' + err.message : (err && err.stack || err));
}
console.log('\n' + (failed ? failed + ' of ' + (passed + failed) + ' top bar checks failed.' : 'All ' + passed + ' top bar checks passed.'));
await closeThenExit(failed ? 1 : 0);
