#!/usr/bin/env node
// Every picture pair of the redesign's lists (docs/build/redesign-8*.md: the rows of test/tools/shots-states-*.mjs and
// the native scripts test/*-shots*.mjs) taken again on ONE client build and ONE web tree, each half from the pictures'
// server freshly seeded (test/tools/shots-server.mjs), at the sizes of the rows, into one folder outside the repository:
// <folder>/<name>-native.png and <name>-web.png, with index.html and index.tsv saying for each pair its name, size, the
// state (the delivery, the scene and how it is reached), when each half was taken and from what, and which pairs have
// one half only. It drives the scripts that are there and nothing else: each native script, then the web's rows of the
// names it took (each a few minutes after its own seed, so "2 minutes ago" is the same on both), Git's the other way
// round; the web's rows no script takes come last, web only.
//
//   NATIVE_BIN=… tools/pc-run.sh node test/pairs.mjs [part …] [--out <folder>] [--port <n>]
//     part      some of the list (--list shows it): a native script's name (git, kanban, shell …) or "web-only"; none: all
//     --out     default ~/crundi-work/pairs; a part taken again replaces its pictures there, the index keeps the rest
//     --port    the server's (default 4600: it takes that to +4; the client's driver is +6)
//     --list    the parts and their scripts, nothing taken
//
// A script that fails is said in the index and the run goes on; the index is written after each part and when the
// run is stopped, so what was taken is never lost. Each part (its script and its web rows) takes the build lock for
// itself (flock -o: a build or another suite waits for it, and it for them), so pictures never run in somebody's build.
import { spawn, execFileSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url)), ROOT = resolve(HERE, '..', '..');
const LOCK = '/tmp/crundi-build.lock';

// The native scripts, in the order they run (Git last: what it does changes the repositories). `session`: the script
// is given the server's session file, not the front's address; `prefix`: the web's names are the script's with it;
// `alone`: states the script takes only when run for them alone (another server's state), each on a fresh server.
const PARTS = [
  ['shell', 'shell-shots.mjs'], ['around', 'around-shots.mjs'], ['workbench', 'workbench-shots.mjs'],
  ['chat-2', 'chat-shots-2.mjs'], ['parked', 'parked-shots.mjs'],
  ['cru', 'cru-shots.mjs'], ['kid', 'kid-shots.mjs'], ['widgets', 'widgets-shots.mjs'],
  ['kanban', 'kanban-shots.mjs'], ['files', 'files-shots.mjs'], ['editor', 'editor-shots.mjs', { session: true }],
  ['factories', 'factories-shots.mjs'], ['factory-panel', 'factory-panel-shots.mjs'], ['factory-run', 'factory-run-shots.mjs'],
  ['docker', 'docker-shots.mjs'], ['workers', 'workers-shots.mjs'], ['homepool', 'homepool-shots.mjs'],
  ['secrets', 'secrets-shots.mjs'], ['settings', 'settings-shots.mjs'], ['settings-cru', 'settings-cru-shots.mjs'],
  ['media', 'media-shots.mjs'], ['notes', 'notes-shots.mjs'], ['mindmap', 'mindmap-shots.mjs'],
  ['schedule', 'schedule-shots.mjs'], ['services', 'services-shots.mjs'],
  ['git', 'git-shots.mjs', { prefix: 'git-', webFirst: ['git-*'], alone: ['old-server'] }],
].map(([name, script, o = {}]) => ({ name, script, ...o }));
// The other sizes a picture is taken at: its name ends so (1440 by 900 has none).
const SIZES = { 1024: '1024x700', 1200: '1200x900', 1600: '1600x900' };

const args = process.argv.slice(2), take = (f, d) => { const i = args.indexOf(f); return i < 0 ? d : args.splice(i, 2)[1]; };
const OUT = resolve(take('--out', join(homedir(), 'crundi-work', 'pairs'))), PORT = Number(take('--port', '4600'));
if (args.includes('--list')) { for (const p of PARTS) console.log(`${p.name.padEnd(14)} test/${p.script}${p.prefix ? `   (the web's names: ${p.prefix}<name>)` : ''}`); console.log('web-only       the web\'s rows no script takes'); process.exit(0); }
const asked = args.filter((a) => !a.startsWith('--'));
const unknown = asked.filter((a) => a !== 'web-only' && !PARTS.some((p) => p.name === a));
if (unknown.length) { console.error(`No part ${unknown.join(', ')} (--list shows them)`); process.exit(2); }
const BIN = process.env.NATIVE_BIN;
if (!BIN || !existsSync(BIN)) { console.error('Set NATIVE_BIN to the client build'); process.exit(2); }
if (OUT.startsWith(ROOT + '/') || OUT === ROOT) { console.error(`${OUT} is inside the repository: the pictures are not committed`); process.exit(2); }
if (!process.env.DISPLAY) { console.error('Run under tools/pc-run.sh (a virtual display of its own)'); process.exit(2); }
const parts = asked.length ? PARTS.filter((p) => asked.includes(p.name)) : PARTS, webOnly = !asked.length || asked.includes('web-only');
mkdirSync(OUT, { recursive: true });

// ─── What the pictures are of: the build, the web tree, the web's rows ───
let from = ''; try { from = readFileSync(join(BIN, '..', 'FROM'), 'utf8').trim().split(/\s+/).slice(1).join(' '); } catch { /* built elsewhere */ }
const git = (...a) => execFileSync('git', a, { cwd: ROOT }).toString().trim();
const tree = `${git('rev-parse', '--short=10', 'HEAD')}${git('status', '--porcelain', '--', 'src', 'app').length ? ' with changes not committed' : ''}`;
const ROWS = new Map();
for (const line of execFileSync(process.execPath, [join(HERE, 'tools', 'web-shots.mjs'), '--list']).toString().split('\n')) {
  const m = /^(\S+)\s+(\S+)( \*)?(?:\s+\[([^\]]+)\])?\s*(.*)$/.exec(line);
  if (m) ROWS.set(m[2], { of: m[1], small: !!m[3], scene: m[4] || 'base', how: m[5].slice(0, 90) });
}
const META = join(OUT, 'index.json');
let meta = {}; try { meta = JSON.parse(readFileSync(META, 'utf8')); } catch { /* the first run */ }
// What did not come out, by part, for the index's head (a part taken again replaces its own lines).
const SAID = join(OUT, 'not-out.json');
let saidBy = {}; try { saidBy = JSON.parse(readFileSync(SAID, 'utf8')); } catch { /* the first run */ }
for (const p of [...parts.map((x) => x.name), ...(webOnly ? ['web-only'] : [])]) saidBy[p] = [];
const say = (part, text) => (saidBy[part] ||= []).push(text);

// ─── Running a step (its part holds the build lock): with a time limit, its output kept ───
const LOGS = join(OUT, 'logs'); mkdirSync(LOGS, { recursive: true });
function run(label, cmd, argv, env = {}, minutes = 25) {
  return new Promise((ok) => {
    const log = join(LOGS, `${label}.log`);
    const c = spawn(cmd, argv, { cwd: join(ROOT, 'native-v2'), env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    c.stdout.on('data', (d) => { text += d; }); c.stderr.on('data', (d) => { text += d; });
    const t = setTimeout(() => { text += `\n(stopped after ${minutes} minutes)\n`; c.kill('SIGTERM'); }, minutes * 60_000);
    c.on('exit', (code) => { clearTimeout(t); writeFileSync(log, text); ok({ code, text }); });
  });
}
/** `fn` with the build lock held: a part's native and web halves back to back, nobody's build or suite between them. */
async function locked(fn) {
  const h = spawn('flock', ['-o', LOCK, 'sh', '-c', 'echo held; read x'], { stdio: ['pipe', 'pipe', 'ignore'] });
  await new Promise((ok, no) => { h.stdout.once('data', ok); h.once('exit', () => no(new Error('the build lock was not taken'))); });
  try { return await fn(); } finally { h.stdin.end(); }
}
// (Its output to a file: the server it leaves running would hold a pipe open.)
const server = (cmd) => { const fd = openSync(join(LOGS, `server-${cmd}.log`), 'w'); try { execFileSync(process.execPath, [join(HERE, 'tools', 'shots-server.mjs'), cmd, String(PORT)], { cwd: join(ROOT, 'native-v2'), stdio: ['ignore', fd, fd] }); } finally { closeSync(fd); } };
let up = false;
const down = () => { if (up) { try { server('down'); } catch { /* gone */ } up = false; } };
// Each half from the seed as it was made: what a script does on the server (a setting, a chat, a layout, a scene it
// leaves) must not show in the next one's pictures.
const fresh = () => { down(); server('up'); up = true; };
// The front every script and row is given: the session's (the last delivery's seed starts the outermost front, which
// knows every delivery's scenes; port + 1 knows the first delivery's only).
const front = () => JSON.parse(readFileSync(`/tmp/crundi-devtest-${PORT}/session.json`, 'utf8')).front;
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { down(); try { writeIndex(); } catch { /* stopped before the run began */ } process.exit(130); });

const sizeOf = (file) => { const b = readFileSync(file); return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`; };
const note = (file, part) => { const st = statSync(join(OUT, file)); meta[file] = { part, size: sizeOf(join(OUT, file)), at: st.mtime.toISOString(), from: file.endsWith('-native.png') ? `client ${from || BIN}` : `web ${tree}` }; };
/** A web name and its size from a picture's name (without -native/-web): ['kanban-board', '1024x700'] or ['kanban', '1440x900']. */
function sized(name) {
  const m = /^(.*)-(\d{3,4})$/.exec(name);
  if (m && SIZES[m[2]] && ROWS.has(m[1]) && !ROWS.has(name)) return [m[1], SIZES[m[2]]];
  return [name, '1440x900'];
}

async function web(part, given) {
  // A row marked for the smaller window is taken there too, whether or not the native script took it so.
  const names = new Set(given);
  for (const n of given) { const [row, size] = sized(n); if (size === '1440x900' && ROWS.get(row)?.small) names.add(row + '-1024'); }
  // A native half of another size than its name says (a row "at 700 wide": inbox-narrow) has its web half at that size.
  const bySize = {}, to = new Map();
  for (const n of names) {
    let [row, size] = sized(n);
    if (!ROWS.has(row)) continue;
    const own = meta[`${n}-native.png`]?.size;
    if (own && own !== size) size = own;
    (bySize[size] ||= new Set()).add(row);
    to.set(size === '1440x900' ? `${row}-web.png` : `${row}-${size.split('x')[0]}-web.png`, `${n}-web.png`);
  }
  const tmp = join(OUT, `.web-${part}`); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
  for (const [k, [size, rows]] of Object.entries(bySize).entries()) {
    // (Each size on a server of its own: what a row before did, a commit still running, stays on the server.)
    if (k) fresh();
    const r = await run(`${part}-web-${size}`, process.execPath, [join(HERE, 'tools', 'web-shots.mjs'), front(), size, ...rows, '--out', tmp]);
    for (const m of r.text.matchAll(/^FAIL\s+(\S+): (.*)$/gm)) say(part, `${m[1]}: the web's row failed: ${m[2].slice(0, 160)}`);
    for (const m of r.text.matchAll(/^ok\s+(\S+)\s+\(the page threw: (.*)\)$/gm)) say(part, `${m[1]}: taken, but the page threw: ${m[2].slice(0, 160)}`);
    if (r.code && !/^(ok|FAIL) /m.test(r.text)) say(part, `${part}: web-shots at ${size} did not run (logs/${part}-web-${size}.log)`);
  }
  for (const f of readdirSync(tmp)) if (f.endsWith('-web.png')) { const g = to.get(f) || f; renameSync(join(tmp, f), join(OUT, g)); note(g, part); }
  rmSync(tmp, { recursive: true, force: true });
}

async function native(p) {
  const tmp = join(OUT, `.native-${p.name}`); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
  for (const only of [[], ...(p.alone || []).map((n) => [n])]) {
    if (only.length) fresh();
    const target = p.session ? `/tmp/crundi-devtest-${PORT}/session.json` : front(), log = [p.name, ...only].join('-');
    const r = await run(log, 'dbus-run-session', ['--', process.execPath, join(HERE, p.script), target, ...only],
      { PAIRS_DIR: tmp, CRUNDI_TEST_PORT: String(PORT + 6), NATIVE_BIN: BIN, SMALL: '1' });
    if (r.code) say(p.name, `${p.name}: test/${p.script} ${only.join(' ')}${only.length ? ' ' : ''}ended with ${r.code}: ${(r.text.trim().split('\n').filter((l) => !/dbus-daemon|xdg-desktop-portal|fusermount/.test(l) && /^\(not seen|fail|error|never|timed out|stopped/i.test(l)).pop() || r.text.trim().split('\n').pop() || '').slice(0, 200)} (logs/${log}.log)`);
  }
  const names = [];
  for (const f of readdirSync(tmp)) {
    if (!f.endsWith('-native.png')) continue;
    const name = (p.prefix || '') + f.slice(0, -'-native.png'.length);
    renameSync(join(tmp, f), join(OUT, `${name}-native.png`)); note(`${name}-native.png`, p.name); names.push(name);
  }
  rmSync(tmp, { recursive: true, force: true });
  if (!names.length) say(p.name, `${p.name}: no native picture came out`);
  return names;
}

// ─── The run ───
const started = Date.now();
try {
  console.log(`client ${from || BIN}; web ${tree}; into ${OUT}`);
  const taken = new Set();
  for (const p of parts) {
    console.log(`${p.name} …`);
    // The pictures of a part taken again replace its old ones.
    for (const [f, m] of Object.entries(meta)) if (m.part === p.name) { rmSync(join(OUT, f), { force: true }); delete meta[f]; }
    const names = await locked(async () => {
      if (p.webFirst) { fresh(); const rows = [...ROWS.keys()].filter((n) => p.webFirst.some((g) => (g.endsWith('*') ? n.startsWith(g.slice(0, -1)) : n === g))); await web(p.name, rows); rows.forEach((n) => taken.add(n)); }
      fresh(); const got = await native(p);
      if (!p.webFirst) { fresh(); await web(p.name, got); }
      return got;
    });
    for (const n of names) taken.add(sized(n)[0]);
    console.log(`  ${names.length} native`);
    writeIndex(); // (each part's, so a run that is stopped keeps what it took)
  }
  if (webOnly) {
    for (const [f, m] of Object.entries(meta)) if (m.part === 'web-only') { rmSync(join(OUT, f), { force: true }); delete meta[f]; }
    // Every part's names, also those of an earlier run (a part run alone leaves the others' in the index).
    for (const f of Object.keys(meta)) taken.add(sized(f.replace(/-(native|web)\.png$/, ''))[0]);
    const rest = [...ROWS.keys()].filter((n) => !taken.has(n));
    console.log(`web only: ${rest.length} rows …`);
    // (In turns of 60, the lock let go between them.)
    for (let i = 0; i < rest.length; i += 60) await locked(() => { fresh(); return web('web-only', rest.slice(i, i + 60)); });
    writeIndex();
  }
} finally { down(); }

// ─── The index: index.json, index.tsv, index.html, not-out.txt ───
function writeIndex() {
  writeFileSync(META, JSON.stringify(meta, null, 1));
  writeFileSync(SAID, JSON.stringify(saidBy, null, 1));
  const said = Object.values(saidBy).flat();
  const pairs = new Map();
  for (const f of Object.keys(meta)) { const m = /^(.*)-(native|web)\.png$/.exec(f); if (m && existsSync(join(OUT, f))) (pairs.get(m[1]) || pairs.set(m[1], {}).get(m[1]))[m[2]] = f; }
  const list = [...pairs.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, h]) => {
    const row = ROWS.get(sized(name)[0]), n = h.native && meta[h.native], w = h.web && meta[h.web];
    const missing = !h.native ? 'native' : !h.web ? 'web' : '';
    return { name, size: (n || w).size, sizes: n && w && n.size !== w.size ? `native ${n.size}, web ${w.size}` : '', of: row ? row.of : '', scene: row ? row.scene : '', how: row ? row.how : `${(n || w).part}: no web row`,
      native: n ? `${n.at} ${n.from}` : '', web: w ? `${w.at} ${w.from}` : '', missing, h };
  });
  const tsv = ['name\tsize\tdelivery\tscene\tnative taken\tweb taken\tmissing\thow', ...list.map((r) => [r.name, r.sizes || r.size, r.of, r.scene, r.native, r.web, r.missing, r.how].join('\t'))];
  writeFileSync(join(OUT, 'index.tsv'), tsv.join('\n') + '\n');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const both = list.filter((r) => !r.missing).length, onlyN = list.filter((r) => r.missing === 'web'), onlyW = list.filter((r) => r.missing === 'native');
  writeFileSync(join(OUT, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Picture pairs</title>
  <style>body{font:14px system-ui;margin:16px;background:#f6f6f4}table{border-collapse:collapse}td,th{border-bottom:1px solid #ddd;padding:6px;vertical-align:top;text-align:left}img{width:560px;border:1px solid #ccc;background:#fff}.miss{color:#b3261e}</style>
  <h1>Picture pairs</h1><p>${list.length} names: ${both} pairs, ${onlyN.length} native only, ${onlyW.length} web only. Last run ${esc(new Date(started).toISOString())} to ${esc(new Date().toISOString())}, parts: ${esc(asked.join(' ') || 'all')}.</p>
  <p>Native: ${esc(from || BIN)}. Web: ${esc(tree)}.</p>
  ${said.length ? `<h2>Did not come out</h2><ul>${said.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
  <table><tr><th>name</th><th>native</th><th>web</th></tr>
  ${list.map((r) => `<tr id="${esc(r.name)}"><td><b>${esc(r.name)}</b><br>${esc(r.sizes || r.size)}<br>delivery ${esc(r.of || '-')}, scene ${esc(r.scene || '-')}<br><small>${esc(r.how)}</small><br><small>native ${esc(r.native || '-')}<br>web ${esc(r.web || '-')}</small>${r.missing ? `<br><span class="miss">no ${r.missing} half</span>` : ''}</td><td>${r.h.native ? `<a href="${esc(r.h.native)}"><img loading="lazy" src="${esc(r.h.native)}"></a>` : ''}</td><td>${r.h.web ? `<a href="${esc(r.h.web)}"><img loading="lazy" src="${esc(r.h.web)}"></a>` : ''}</td></tr>`).join('\n')}
  </table>`);
  writeFileSync(join(OUT, 'not-out.txt'), said.join('\n') + (said.length ? '\n' : ''));
  return { both, onlyN, onlyW, said };
}
const { both, onlyN, onlyW, said } = writeIndex();
console.log(`${both} pairs, ${onlyN.length} native only, ${onlyW.length} web only, ${said.length} said; ${Math.round((Date.now() - started) / 60000)} minutes. ${join(OUT, 'index.html')}`);
