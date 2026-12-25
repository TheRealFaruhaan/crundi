#!/usr/bin/env node
/**
 * test-claude-settings.mjs — Claude Code's saved auto-compact window per model (src/claude-settings.js,
 * docs/build/redesign-4.md 2.5; capability 'claude-autocompact-settings'):
 *   - read: per model, top-level, none, a missing file, invalid JSON; savedFor's order (model, all, auto);
 *   - write: keeps every other key, their order, the indent (2 and 4 spaces, tabs), CRLF and the trailing
 *     newline; writes "auto" as the string (D3); is atomic (a temp file, then rename: no partial file and
 *     no temp file left when the write throws); creates the file with 0600 when missing (mode not checked
 *     on Windows); refuses a file that is not valid JSON rather than overwrite it;
 *   - CLAUDE_CONFIG_DIR wins over HOME; the env variable;
 *   - the routes (source): owner only (403 for a collaborator), the SSE event, the env case.
 * Never touches the real ~/.claude: CLAUDE_CONFIG_DIR, HOME and USERPROFILE are temp folders.
 *
 * Run: node scripts/test-claude-settings.mjs
 */

import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, statSync, existsSync } from 'node:fs';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-claude-settings-'));
const home = join(tmp, 'home');
const cfg = join(tmp, 'claude-config');
mkdirSync(home, { recursive: true });
process.env.HOME = process.env.USERPROFILE = home;
process.env.CLAUDE_CONFIG_DIR = cfg;
delete process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW;
process.on('exit', () => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* leave it */ } });

let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : ' -> ' + d)); if (!c) failed++; };
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');

const cs = await import('../src/claude-settings.js');
const file = join(cfg, 'settings.json');
const put = (text) => { mkdirSync(cfg, { recursive: true }); writeFileSync(file, text); };
const text = () => readFileSync(file, 'utf8');
const leftovers = () => readdirSync(cfg).filter((f) => f !== 'settings.json');

// ─── Where ───
ok(cs.configDir() === cfg, 'CLAUDE_CONFIG_DIR is the config folder when set');
delete process.env.CLAUDE_CONFIG_DIR;
ok(cs.configDir() === join(home, '.claude'), 'else ~/.claude (HOME / USERPROFILE through homedir)');
process.env.CLAUDE_CONFIG_DIR = cfg;

// ─── Read ───
let r = cs.readAutocompact();
ok(r.all === null && Object.keys(r.models).length === 0, 'read: a missing file is empty', JSON.stringify(r));
ok(cs.savedFor('claude-opus-5-5') === 'auto' && cs.sourceFor('claude-opus-5-5') === 'none', 'read: nothing saved is Auto, from none');
put(JSON.stringify({ theme: 'dark', autoCompactWindow: 500000, modelSettings: { 'claude-opus-5-5': { autoCompactWindow: 300000 }, 'claude-haiku-5-5': { autoCompactWindow: 'auto' }, 'claude-sonnet-5-5': { other: 1 } } }, null, 2) + '\n');
r = cs.readAutocompact();
ok(r.all === 500000 && r.models['claude-opus-5-5'] === 300000 && r.models['claude-haiku-5-5'] === 'auto' && !('claude-sonnet-5-5' in r.models), 'read: per model and top-level', JSON.stringify(r));
ok(cs.savedFor('claude-opus-5-5') === 300000 && cs.sourceFor('claude-opus-5-5') === 'model', 'savedFor: the model\'s own value first');
ok(cs.savedFor('claude-haiku-5-5') === 'auto', 'savedFor: a model\'s "auto" wins over the top-level value (D3)');
ok(cs.savedFor('claude-sonnet-5-5') === 500000 && cs.sourceFor('claude-sonnet-5-5') === 'all', 'savedFor: else the top-level value');
put('{ "theme": "dark", ');
r = cs.readAutocompact();
ok(r.error === cs.INVALID_SETTINGS, 'read: invalid JSON says so', JSON.stringify(r));
ok(cs.savedFor('claude-opus-5-5') === 'auto', 'savedFor: an unreadable file counts as Auto');

// ─── Write refuses an invalid file ───
let w = cs.writeAutocompact('claude-opus-5-5', 300000);
ok(!w.ok && w.status === 409 && w.error === cs.INVALID_SETTINGS, 'write: refused (409) on a file that is not valid JSON', JSON.stringify(w));
ok(text() === '{ "theme": "dark", ', 'write: and the file is left as it was');
w = cs.writeAutocompact('claude-opus-5-5', 'big');
ok(!w.ok && w.status === 400, 'write: a value that is not auto or a count is refused (400)');

// ─── Write keeps everything else ───
for (const [label, indent] of [['2 spaces', 2], ['4 spaces', 4], ['tabs', '\t']]) {
  const before = { model: 'opus', enabledPlugins: { a: true }, modelSettings: { 'claude-opus-5-5': { effort: 'high' } }, zLast: [1, 2] };
  put(JSON.stringify(before, null, indent) + '\n');
  w = cs.writeAutocompact('claude-opus-5-5', 400000);
  const want = JSON.parse(JSON.stringify(before));
  want.modelSettings['claude-opus-5-5'].autoCompactWindow = 400000;
  ok(w.ok && text() === JSON.stringify(want, null, indent) + '\n', 'write (' + label + '): the one key set; other keys, order, indent and the trailing newline kept', JSON.stringify(text()));
}
put('{\r\n  "theme": "dark"\r\n}');
w = cs.writeAutocompact('claude-fable-5-2', 'auto');
ok(w.ok && text() === '{\r\n  "theme": "dark",\r\n  "modelSettings": {\r\n    "claude-fable-5-2": {\r\n      "autoCompactWindow": "auto"\r\n    }\r\n  }\r\n}', 'write: CRLF kept, no trailing newline added where there was none, "auto" written as the string (D3)', JSON.stringify(text()));
ok(cs.savedFor('claude-fable-5-2') === 'auto' && cs.sourceFor('claude-fable-5-2') === 'model', 'read after write: the cache follows the write');
ok(leftovers().length === 0, 'write: no temp file left', JSON.stringify(leftovers()));

// ─── Atomic: a throwing write leaves neither a partial file nor a temp file ───
{
  put('{\n  "theme": "dark"\n}\n');
  const before = text();
  let threw = false;
  // A config folder that cannot be written (read-only, POSIX): the temp file cannot be made.
  if (process.platform !== 'win32' && process.getuid && process.getuid() !== 0) {
    fs.chmodSync(cfg, 0o500);
    try { w = cs.writeAutocompact('claude-opus-5-5', 300000); } catch { threw = true; }
    fs.chmodSync(cfg, 0o700);
    ok(!threw && !w.ok && w.status === 500, 'atomic: a write that cannot be made is answered, not thrown', JSON.stringify(w));
    ok(text() === before && leftovers().length === 0, 'atomic: the file is untouched and no temp file is left');
  } else {
    console.log('SKIP  atomic write failure: needs a non-root POSIX user to make the folder read-only. NOT verified here.');
  }
  const src = read('src', 'claude-settings.js');
  ok(/writeFileSync\(tmp, out, \{ mode: 0o600 \}\);\s*renameSync\(tmp, file\);/.test(src) && /unlinkSync\(tmp\)/.test(src), 'atomic: written to a temp file in the same folder, then renamed; the temp file removed on failure (source)');
}

// ─── A new file ───
rmSync(cfg, { recursive: true, force: true });
w = cs.writeAutocompact('claude-opus-5-5', 600000);
ok(w.ok && JSON.parse(text()).modelSettings['claude-opus-5-5'].autoCompactWindow === 600000 && text().endsWith('}\n') && text().includes('\n  "modelSettings"'), 'new file: created with 2 spaces and a trailing newline', JSON.stringify(text()));
if (process.platform !== 'win32') ok((statSync(file).mode & 0o777) === 0o600, 'new file: mode 0600', (statSync(file).mode & 0o777).toString(8));
else console.log('SKIP  new file mode: Windows has no POSIX modes.');

// ─── A symlinked settings file (a dotfiles manager's): the target is written, the link stays (F4) ───
if (process.platform !== 'win32') {
  const real = join(tmp, 'dotfiles', 'claude-settings.json');
  mkdirSync(dirname(real), { recursive: true });
  writeFileSync(real, '{\n  "theme": "dark"\n}\n');
  rmSync(file, { force: true });
  fs.symlinkSync(real, file);
  w = cs.writeAutocompact('claude-opus-5-5', 400000);
  ok(w.ok && fs.lstatSync(file).isSymbolicLink(), 'symlink: the link is still a link', JSON.stringify(w));
  ok(JSON.parse(readFileSync(real, 'utf8')).modelSettings['claude-opus-5-5'].autoCompactWindow === 400000 && JSON.parse(readFileSync(real, 'utf8')).theme === 'dark', 'symlink: its target holds the new value and the old keys');
  ok(readdirSync(dirname(real)).length === 1, 'symlink: no temp file left beside the target', JSON.stringify(readdirSync(dirname(real))));
  rmSync(file, { force: true });
} else {
  console.log('SKIP  symlinked settings: symlinks need extra rights on Windows.');
}
{
  const src = read('src', 'claude-settings.js');
  ok(!/statSync\(file\)\.mode/.test(src), 'mode: 0600 always, no unused copy of the original\'s mode (source)');
}

// ─── The env variable ───
ok(cs.envWindow() === null, 'env: unset is null');
process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = '200000';
ok(cs.envWindow() === 200000, 'env: read as a number');
delete process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW;

// ─── The real settings file was never touched ───
ok(!existsSync(join(home, '.claude', 'settings.json')), 'the temp HOME has no settings.json: nothing was written outside CLAUDE_CONFIG_DIR');

// ─── The routes (source) ───
{
  const web = read('src', 'webapp.js');
  const route = web.slice(web.indexOf("if (path === '/api/claude-autocompact'"), web.indexOf("// The models a chat can switch to (capability 'chat-models')."));
  ok(route.length > 200, 'route: GET/POST /api/claude-autocompact exists');
  ok(/if \(isConfined\(principal\)\) return json\(res, \{ ok: false, error: 'Only the owner can set this' \}, 403\);/.test(route), 'route: 403 "Only the owner can set this" for a collaborator');
  ok(/broadcastOwnerSSE\('claude-autocompact', answer\)/.test(route), 'route: a save sends the SSE event claude-autocompact (owner pages only)');
  ok(/if \(envWindow\(\) !== null\) return json\(res, \{ ok: false, error: 'Set on the server by ' \+ ENV_WINDOW \}, 409\);/.test(route), 'route: the env variable refuses a save (409, its words)');
  ok(/env: envWindow\(\)/.test(web) && /invalid: true/.test(web), 'route: the answer carries env, and invalid: true for a bad file');
  ok(/claudeUi\.onAutocompact\(\(\) => \{\s*try \{ broadcastOwnerSSE\('claude-autocompact'/.test(web), 'route: a chat\'s /autocompact sends the same event');
  const policy = read('src', 'access-policy.js');
  ok(!/claude-autocompact/.test(policy), 'policy: no collaborator route to it');
  ok(/'claude-autocompact-settings'/.test(read('src', 'client-version.js')), 'capability claude-autocompact-settings is listed');
}

console.log(failed ? `\n${failed} FAILED` : '\nAll passed.');
process.exit(failed ? 1 : 0);
