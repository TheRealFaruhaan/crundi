#!/usr/bin/env node
// Mini is retired (docs/build/redesign-5.md 3.12, D7, D8, T2): the chat mascot and everything that hooked it are
// gone from every client, with nothing left dangling. A static check over the files as they are served and the
// Android tree; the Settings row and the keys are held by scripts/test-shell.mjs too.
//
// Windows-safe: every file is read with CR LF turned into LF; nothing is written; no bubblewrap.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// Read as text whatever the file holds (claude-chat.js has bytes grep calls binary: read it all, as grep -a).
const read = (p) => readFileSync(join(ROOT, p), 'latin1').replace(/\r\n/g, '\n');
let failed = 0, passed = 0;
function ok(cond, what, detail) {
  if (cond) { passed++; console.log('  PASS  ' + what); }
  else { failed++; console.log('  FAIL  ' + what + (detail ? '\n        ' + detail : '')); }
}

// ─── The web: the file, its tags, its readers ───
ok(!existsSync(join(ROOT, 'app', 'vendor', 'crundi-mini.js')), 'app/vendor/crundi-mini.js is deleted');
const { getWebappHtml } = await import(pathToFileURL(join(ROOT, 'src', 'webapp-html.js')).href);
const page = getWebappHtml({}).replace(/\r\n/g, '\n');
ok(!page.includes('crundi-mini.js'), 'the main page loads no crundi-mini.js');
ok(!read('src/chat-page.js').includes('crundi-mini.js'), 'the compact chat page loads no crundi-mini.js');

// Every served script and page: no Mini, no Mini setting, no hook kept only for Mini.
const SERVED = ['src/webapp-html.js', 'src/chat-page.js', 'app/vendor/claude-chat.js', 'app/vendor/crundi-ds.js', 'app/vendor/crundi-chat-page.js', 'app/vendor/crundi-voice.js', 'app/vendor/crundi-whatsnew.js'];
const WORDS = [['CrundiMini', /\bCrundiMini\b/], ['crundi_mini_off', /crundi_mini_off(?!', 'crundi_mini_pct', 'crundi_mini_update_at'\])/], ['mini-toggle', /mini-toggle/], ['ts-input', /\bts-input\b/], ['cc-narrow', /\bcc-narrow\b/]];
for (const f of SERVED) {
  if (!existsSync(join(ROOT, f))) continue;
  const text = read(f);
  const hit = WORDS.filter(([, re]) => re.test(text)).map(([w]) => w);
  ok(!hit.length, f + ' has no CrundiMini, Mini setting or Mini hook', hit.join(', '));
}
// The one place the old keys may still be named: the line that clears them once (D7).
ok(/\['crundi_mini_off', 'crundi_mini_pct', 'crundi_mini_update_at'\]\.forEach\(\(k\) => localStorage\.removeItem\(k\)\)/.test(read('src/webapp-html.js')), 'the main page clears Mini\'s keys on this device (D7)');

// The parked card's hooks that only Mini read (D8).
const ds = read('app/vendor/crundi-ds.js');
for (const w of ['pk-veil', 'pk-resume', 'pk-alt']) ok(!ds.includes(w), 'crundi-ds.js has no ' + w + ' (D8)');

// ─── Android ───
const ANDROID = join(ROOT, 'android', 'app', 'src');
ok(!existsSync(join(ANDROID, 'main', 'java', 'mv', 'obitech', 'crundi', 'ui', 'mini')), 'Android has no ui/mini');
function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.kt$/.test(n)) out.push(p);
  }
  return out;
}
const kt = walk(join(ANDROID, 'main')).filter((p) => /miniTarget|import mv\.obitech\.crundi\.ui\.mini\b/.test(readFileSync(p, 'utf8')));
ok(!kt.length, 'no Android source names miniTarget or imports ui.mini', kt.map((p) => p.slice(ROOT.length + 1)).join(', '));

console.log('\n' + (failed ? failed + ' of ' + (passed + failed) + ' Mini checks failed.' : 'All ' + passed + ' Mini checks passed.'));
process.exit(failed ? 1 : 0);
