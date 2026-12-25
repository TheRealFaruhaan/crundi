#!/usr/bin/env node
/**
 * test-chat-regions.mjs — the chat body's regions and its stylesheet (docs/build/redesign-3.md, D1 and D2).
 *
 * app/vendor/claude-chat.js is one closure that three people edit in this phase. Its mount() is in four
 * contiguous regions, each marked once and in this order: K (core), T (transcript), C (composer),
 * A (agents and commands). Each of T, C and A builds its DOM in its own build function and wires it in
 * its own start function; K's boot() calls them, as the last line of mount(). The chat's CSS is three
 * real files under src/design-system/, joined as CHAT_CSS; the body no longer injects a stylesheet.
 *
 * Windows-safe: every file is read with \r\n folded to \n.
 *
 * Run: node scripts/test-chat-regions.mjs
 */

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHAT_CSS, CHAT_CSS_FILES } from '../src/design-system.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
let failed = 0;
const ok = (c, l) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l); if (!c) failed++; };

const chat = read('app', 'vendor', 'claude-chat.js');

// ─── No stylesheet in the script ───
ok(!/\bensureStyles\b/.test(chat), 'claude-chat.js has no ensureStyles');
ok(!/var CSS = \[/.test(chat) && !/STYLE_ID/.test(chat) && !/createElement\('style'\)/.test(chat), 'and no CSS array and no injected <style>');

// ─── The four regions, each once, in order ───
const MARKERS = [
  ['K', '// ═══ Region K: core'],
  ['T', '// ═══ Region T: transcript (W1)'],
  ['C', '// ═══ Region C: composer (W3)'],
  ['A', '// ═══ Region A: agents and commands (W2)'],
];
const at = MARKERS.map(([, m]) => chat.indexOf(m));
for (let i = 0; i < MARKERS.length; i++) {
  const [k, m] = MARKERS[i];
  ok(at[i] > 0 && chat.indexOf(m, at[i] + 1) < 0, `the Region ${k} marker is there, once`);
}
ok(at.every((x, i) => i === 0 || x > at[i - 1]), 'in the order K, T, C, A');
ok((chat.match(/\/\/ ═══ Region /g) || []).length === 4, 'and there are no other region markers');
const mountAt = chat.indexOf('function mount(host, opts) {');
const endAt = chat.indexOf('// ═══ End of the regions');
ok(mountAt > 0 && mountAt < at[0] && chat.slice(mountAt, at[0]).split('\n').length <= 2, 'Region K opens mount()');
ok(endAt > at[3] && /\/\/ ═══ End of the regions[^\n]*\n\s*return boot\(\);\n\s*\}/.test(chat), 'mount() ends with return boot(), after the last region');

// The text of each region.
const region = (i) => chat.slice(at[i], i + 1 < at.length ? at[i + 1] : endAt);
const defined = (txt, name) => new RegExp('\\n    function ' + name + '\\(').test(txt);
ok(defined(region(0), 'boot') && defined(region(0), 'startK'), 'Region K holds boot() and startK()');
for (const [i, k] of [[1, 'T'], [2, 'C'], [3, 'A']]) {
  ok(defined(region(i), 'build' + k) && defined(region(i), 'start' + k), `Region ${k} holds build${k}() and start${k}()`);
}
{
  const boot = region(0).slice(region(0).indexOf('function boot()'));
  const order = ['buildC()', 'buildA()', 'buildT()', 'startT()', 'startK()', 'startC()', 'startA()'].map((c) => boot.indexOf(c));
  ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])), 'boot() builds C, A and T, puts the panel together, then starts T, K, C and A');
}
// Statements that run when mount() reaches a region's text (outside its functions) declare state only:
// everything that touches the DOM or the page waits for boot().
{
  const lines = (txt) => txt.split('\n');
  let stray = [];
  for (let i = 1; i < 4; i++) {
    let depth = 0;
    for (const ln of lines(region(i))) {
      const code = ln.replace(/\/\/.*$/, '').replace(/'(?:[^'\\]|\\.)*'/g, "''").replace(/"(?:[^"\\]|\\.)*"/g, '""');
      if (depth === 0 && /^ {4}[A-Za-z_$][\w$.]*\.(addEventListener|appendChild|setAttribute|insertBefore)\(/.test(ln)) stray.push(ln.trim());
      for (const ch of code) { if (ch === '{') depth++; else if (ch === '}') depth--; }
    }
  }
  ok(stray.length === 0, 'no region wires or builds DOM outside its build and start functions' + (stray.length ? ': ' + stray.slice(0, 3).join(' | ') : ''));
}

// ─── The stylesheet ───
ok(JSON.stringify(CHAT_CSS_FILES) === JSON.stringify(['chat-log.css', 'chat-composer.css', 'chat-agents.css']), 'CHAT_CSS joins chat-log.css, chat-composer.css and chat-agents.css, in that order');
const files = CHAT_CSS_FILES.map((f) => read('src', 'design-system', f));
ok(CHAT_CSS === files.join('\n'), 'CHAT_CSS is the three files as they are on disk (line endings folded)');
// Every selector starts with .cc-, .ds or html.cc- (the chat's prefix); @keyframes and @media hold the same.
{
  const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
  const bad = [];
  const checkBlock = (css) => {
    let i = 0;
    while (i < css.length) {
      const open = css.indexOf('{', i);
      if (open < 0) break;
      const head = css.slice(i, open).trim();
      // find the matching close
      let d = 1, j = open + 1;
      while (j < css.length && d) { if (css[j] === '{') d++; else if (css[j] === '}') d--; j++; }
      const inner = css.slice(open + 1, j - 1);
      if (/^@media\b/.test(head) || /^@container\b/.test(head) || /^@supports\b/.test(head)) checkBlock(inner);
      else if (/^@keyframes\s+cc-/.test(head)) { /* the chat's own animations */ }
      else if (/^@/.test(head)) bad.push(head);
      else for (const sel of head.split(/,(?![^()]*\))/)) if (!/^(?::is\()?(\.cc-|\.ds\b|html\.cc-)/.test(sel.trim())) bad.push(sel.trim());
      i = j;
    }
  };
  for (const f of files) checkBlock(strip(f));
  ok(bad.length === 0, 'every selector in the chat\'s stylesheet starts with .cc-, .ds or html.cc-' + (bad.length ? ': ' + bad.slice(0, 4).join(' | ') : ''));
}
ok(/^\.cc-root\{/m.test(files[0]) && /^\.cc-composer\{/m.test(files[1]) && /^\.cc-agpanel\{/m.test(files[2]), 'the transcript, the composer and the agents each have their own file');

// ─── The pages carry it ───
const main = read('src', 'webapp-html.js');
ok(/\$\{DS_CSS\}\n\$\{SHELL_CSS\}\n\$\{CHAT_CSS\}\n/.test(main), 'the main page carries CHAT_CSS directly after SHELL_CSS');
{
  const s = (name) => main.indexOf("/vendor/" + name + "?v=");
  ok(s('crundi-icons.js') > 0 && s('crundi-icons.js') < s('crundi-ds.js'), 'the main page loads crundi-icons.js before crundi-ds.js');
  ok(s('claude-chat.js') > 0 && s('crundi-chat-icons.js') > s('claude-chat.js') && s('crundi-chat-homepool.js') > s('claude-chat.js'), 'and the chat icon picker and the homepool card after claude-chat.js');
}
const webapp = read('src', 'webapp.js');
ok(/path === '\/vendor\/crundi-icons\.js'/.test(webapp) && /chatCss: CHAT_CSS/.test(webapp), 'the server serves /vendor/crundi-icons.js and gives the compact page CHAT_CSS');

// ─── /vendor/crundi-icons.js ───
{
  const { iconsScript } = await import('../src/design-system.js');
  const { iconPathsFromPage } = await import('../src/style-page.js');
  const { getWebappHtml } = await import('../src/webapp-html.js');
  const icons = iconPathsFromPage(getWebappHtml({}));
  const js = iconsScript(icons);
  const win = {};
  new Function('window', js)(win);
  ok(win.CRUNDI_ICONS && Object.keys(win.CRUNDI_ICONS).length === Object.keys(icons).length && win.CRUNDI_ICONS.x === icons.x && Object.keys(icons).length > 50,
    'crundi-icons.js sets window.CRUNDI_ICONS to the page\'s icon set (' + Object.keys(icons).length + ' icons)');
}

// ─── The stubs part X fills in ───
for (const [f, g] of [['crundi-chat-icons.js', 'CrundiChatIcons'], ['crundi-chat-homepool.js', 'CrundiChatCards']]) {
  const src = read('app', 'vendor', f);
  const win = {};
  new Function('window', src)(win);
  ok(g in win, `${f} loads and sets window.${g}`);
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nAll passed');
