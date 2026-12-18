#!/usr/bin/env node
// Source checks on the workbench's parked pane, the resume chooser and Settings › Chats' auto-compact list
// (docs/build/redesign-4.md 6.1, W1). The drawing itself is CrundiDS's and is tested by test-parked-shared.mjs;
// this holds the page to how it uses it:
//   - no blur and no indigo fill in the parked pane's and the chooser's CSS (T1, T10);
//   - Mini's hook classes on the card (D9) and the old busy spinner kept (cr-busy);
//   - nothing in the parked or chooser code runs a clock or a frame loop (nothing drawn while idle);
//   - the card is drawn when the cell is built (its body is not in the cell yet), Peek opens the composer and
//     Hide shuts it, and the auto-compact list's model rows open their sizes in the same menu.
// A bare line break in a browser string is check-syntax.mjs's (it parses the rendered page).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
let failed = 0;
const ok = (c, l) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l); if (!c) failed++; };

const page = read('src', 'webapp-html.js');
const shellCss = read('src', 'design-system', 'shell.css');
const dsCss = read('src', 'design-system', 'ds.css');
const dsJs = read('app', 'vendor', 'crundi-ds.js');

// The text from the first `from` to the next `to` after it ('' when either is missing; to the end with toEnd).
function between(src, from, to, after = 0, toEnd = false) {
  const a = src.indexOf(from, after);
  if (a < 0) return '';
  const b = src.indexOf(to, a + from.length);
  return b < 0 ? (toEnd ? src.slice(a) : '') : src.slice(a, b);
}
const noComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');

const parkedCss = between(page, '/* Parked pane (phase 4', '/* A divider next to a pinned pane');
const chooserCss = between(shellCss, '/* ─── Resume chooser (phase 4', '\n/* ───', 0, true);
const pkCss = between(dsCss, '.ds-pk-host {', '/* ─── Peek strip');
const chooserJs = between(page, 'let crPendingLid = null;', 'function relTime(');
const parkedJs = between(page, 'const parkedViews = new Map();', '// ─── One panel header for every kind');
const buildAt = page.indexOf('function buildCellEl(');
const buildParked = between(page, "} else if (d.type === 'parked') {", "} else if (d.type === 'chat') {", buildAt);

ok(parkedCss && chooserCss && pkCss && chooserJs && parkedJs && buildParked, 'found the parked pane\'s CSS and code, the chooser\'s, and the card\'s rules in ds.css');

// ─── No blur, no indigo (T1, T10) ───

for (const [name, css] of [['the parked pane (webapp-html.js)', parkedCss], ['the chooser (shell.css)', chooserCss], ['the parked card (ds.css)', pkCss]]) {
  const c = noComments(css);
  ok(!/blur\(|backdrop-filter|filter\s*:/.test(c), name + ': no blur and no filter');
  ok(!/--accent/.test(c), name + ': no indigo (--accent)');
}
ok(!/#chat-resume-modal/.test(page) && !/function parkedChoicesHtml/.test(page), 'the old resume overlay and the old parked choices are gone');
ok(/<div class="pk-view ds-pk-log">/.test(buildParked) && /<div class="ds-card ds-pk"><\/div>/.test(buildParked), 'the parked body: the transcript as ds-pk-log, the card in the composer\'s place');

// ─── Mini's hooks (D9) and the busy spinner ───

ok(/el\.classList\.add\('parked-cell'\)/.test(buildParked) && !/pk-veil/.test(buildParked), 'the parked cell keeps .parked-cell; the card has no Mini hook left (pk-veil, phase 5 D8)');
ok(!/pk-resume|pk-alt|data-mode|pk-veil/.test(dsJs), 'the card\'s Mini hooks are gone from crundi-ds.js: no pk-resume, pk-alt[data-mode] or pk-veil (phase 5, D8)');
ok(/button\.cr-busy\s*\{/.test(page) && /@keyframes crSpin/.test(page) && /classList\.add\('cr-busy'\)/.test(page), 'cr-busy (the launcher\'s busy spinner) is kept');

// ─── Nothing drawn while idle ───

for (const [name, src] of [['the chooser', chooserJs], ['the parked pane', parkedJs], ['the parked cell\'s build', buildParked]]) {
  const c = noComments(src);
  ok(!/setInterval\s*\(|requestAnimationFrame\s*\(/.test(c), name + ': no setInterval and no requestAnimationFrame');
}
ok((noComments(chooserJs).match(/setTimeout\s*\(/g) || []).length <= 1, 'the chooser: one timer at most (the 250 ms before its loading row), never a loop');
ok(!/animation\s*:/.test(noComments(parkedCss)) && !/animation\s*:/.test(noComments(chooserCss)), 'no animation in the parked pane\'s or the chooser\'s CSS');

// ─── What the browser check found ───

ok(/parkedDraw\(el, d\.t, body\)/.test(buildParked) && /function parkedDraw\(cellEl, t, body\)/.test(parkedJs),
  'the card is drawn when the cell is built, through its body (not in the cell yet), so it is never empty');
ok(/peek: open, restore/.test(parkedJs) && /status: on \? 'running' : 'parked'/.test(parkedJs) && /pv\.peek\(!!on\)/.test(parkedJs),
  'Peek opens the chat\'s composer (a send resumes it first, then goes) and Hide shuts it again');
ok(/case 'set-ac-model': settingsAcStep\(d\.model\)/.test(page) && /function settingsAcStep\(/.test(page),
  'Settings › Chats: a model opens its sizes in the same menu (a desktop menu closes on any item)');
ok(/'Claude Code’s setting for every ' \+ \(m\.name \|\| m\.full \|\| m\.id\) \+ ' chat'/.test(page),
  'Settings › Chats: the sizes are under "Claude Code’s setting for every Opus 5.5 chat", as Android\'s sheet');
ok(/\{ icon: 'chevron-left', title: 'Auto-compact', act: 'set-ac-back', keep: true \}, \{ sep: true \}/.test(page) && /case 'set-ac-back': settingsAcStep\(''\)/.test(page),
  'Settings › Chats: the sizes list starts with "‹ Auto-compact", back to the models in place (every sizes list has its back row)');
ok(/of that model uses it\.';/.test(page) && /from its model menu at once\.' \}/.test(page), 'Settings › Chats: its two-sentence lines keep their full stops');
ok(!/not valid JSON\. Fix it on the server first\.?', retry: true/.test(page) && /return \{ unavailable: 'Claude Code’s settings file is not valid JSON\. Fix it on the server first\.' \}/.test(page),
  'Settings › Chats: an invalid settings file says so once, in two sentences with their full stops, with no "Could not load it" beside it');

// ─── Fix round (UAT, phase 4) ───

ok(/function parkedHeadWord\(t\)/.test(page) && /kind: parkedHeadWord\(t\), state: \{ st: 'parked', word: '', tip: parkedWhy\(t\) \}/.test(page) && /kindEl\.textContent = word/.test(parkedJs),
  'the parked header says "Resuming…" while it comes back (O5), and its dot\'s tooltip says why it closed');
ok(/return parkedResume\(t\.id, 'resume'\)/.test(parkedJs) && /async function parkedResume\(id, mode\)/.test(parkedJs), 'a send from Peek goes through Resume\'s path (its echo, its error)');
ok(/if \(!\(pv && pv\.peek\)\) m\.peek = false;/.test(parkedJs) && /if \(!above\) return;/.test(parkedJs), 'Peek is offered only once there is a composer to peek into, and the strip sits above it');
ok(/for \(const \[, pv\] of parkedViews\) \{ if \(pv\.restore\) pv\.restore\(\); \}/.test(page) && /log\.scrollTop = log\.scrollHeight/.test(parkedJs),
  'a parked transcript is pinned to its end on every mount and re-attach (Split right, Split down)');
ok(/if \(!changes\) return String\(path\)\.indexOf\('\/' \+ t\.id\) >= 0 \? Promise\.resolve\(new Response\('\{\}'\)\) : apiFetch\(path, init\);/.test(parkedJs),
  'Peek: reads not about this chat (capabilities, models, auto-compact) go to the server, as on the compact page; its own come back empty');
ok(/model: model\(\), modelId: model\(\)/.test(parkedJs), 'the Peek composer\'s model pill reads the chat\'s model');
ok(/focusVisible: !byPointer/.test(page) && /parkedFocus\(document\.querySelector\('#shl-cr \.shl-cr__acts \.ds-btn--primary'\), e\)/.test(page), 'focus moved after a click or a tap shows no ring (Hide, the chooser\'s long step)');
ok(/if \(!r\.ok \|\| !d \|\| !Array\.isArray\(d\.sessions\)\) failed =/.test(chooserJs), 'the chooser: a refused list is the failed state, never "nothing earlier" (which starts a chat)');
ok(/\(s\.tokens \|\| 0\) > 100000/.test(chooserJs), 'the chooser: long is past 100k, as the meter turns --warn');
ok(/\.shl-cr__row \.ds-ctx\.is-heavy > \.ds-ctx__bar\[hidden\] ~ \.ds-ctx__v \{ color: var\(--warn\); \}/.test(chooserCss), 'the chooser: a long row with no meter has its figure in --warn');
ok(/\.shl-sheet\.shl-sheet--dialog\.shl-cr \{ top: 15vh;[^}]*transform: translate\(-50%, 0\)/.test(chooserCss), 'the chooser: the dialog\'s top stays put between its steps');
ok(/function crWhen\(iso\)/.test(page) && /CR_MONTHS\[at\.getMonth\(\)\]/.test(page), 'the chooser: calendar days, then "11 Dec"');
{ const jump = between(page, 'function shlJumpItems() {', 'out.push(');
  ok(/const kind = c\.dataset\.ctype === 'parked' \? parkedWhy/.test(jump), 'the jump list: a parked chat says why it closed, not "Chat"'); }
ok(/return \{ missing: true,/.test(page) && /!\(claudeAcNow && claudeAcNow\.missing\)/.test(page),
  'Settings › Chats: a 404 or 405 from the route keeps phase 3\'s row, as a server without the capability');

console.log(failed ? '\n' + failed + ' failed' : '\nAll passed');
process.exit(failed ? 1 : 0);
