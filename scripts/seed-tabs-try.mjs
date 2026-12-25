#!/usr/bin/env node
/**
 * Seeds for the owner's try of phase 7c, the tabs (docs/build/redesign-7c.md 7).
 *
 *   node scripts/seed-tabs-try.mjs <dataDir> <alias> <tryFolder>
 *
 * Writes only into the try's own data folder and the try's folder (scripts/try-guard.mjs), into the project <alias>
 * (registered at <tryFolder>/devproj when it is not known yet):
 * - Notes: 5 pages (one nested three deep with folds, a table, code, a to-do list, a long one) and one in the trash;
 * - Mindmap: 30 ideas over 4 levels with notes, links to the project's cards (the factory seed's board), one with a picture;
 * - Media: 6 files of every kind, two linked (one to a card, one to an idea);
 * - Schedule: once, every weekday, when called, a background chat; all off;
 * - Services: a small Node server (a free port of 4700 to 4799, from the top: owner-try.sh takes the web port from the
 *   bottom) that also writes to stderr, one that fails, one that idles; none started, none exposed;
 * - Inbox: 4 conversations, 12 messages: one with headings, nested bullets, code and a table (for Copy), one with a
 *   picture, one whose file was not kept, unread ones from today;
 * - Secrets: 3; two under the passphrase "try-the-tabs" (a new lock must be one), one under the old PIN 123456, so the
 *   "Old PIN" tag and its upgrade can be tried; Skills: 2, in the project (never the home's global skills);
 * - Workers: one PC, offline, with a last storage report holding a copy of each kind (in use, work not brought back,
 *   work unknown, clean).
 * Homepool, Docker and Browsers use what the machine has. Never the live server's data, tokens or services.
 *
 * Idempotent: each part is written once (found by a name of its own) and a second run changes nothing. Run it before
 * the try's Crundi starts (owner-try.sh up does): the server reads some of these once, at boot.
 */
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve, dirname, sep } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { tryRootOf, outsideTry } from './try-guard.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const PIN = '123456';                 // the old 6-digit lock, on one secret (its "Old PIN" tag and the upgrade)
export const PASSPHRASE = 'try-the-tabs';    // a new secret's lock: a passphrase of 8 or more, not only digits
const DAY = 86400000;
const WORKER_ID = 'w5eed7c0001';

function liveDataDirs() {
  const h = homedir();
  return [join(h, '.config', 'crundi'), join(h, '.local', 'share', 'crundi')].map((p) => resolve(p));
}
function writeIfChanged(file, body) {
  try { if (readFileSync(file, 'utf8') === body) return false; } catch { /* new */ }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
  return true;
}

// ─── Small files of each kind, made here (nothing is downloaded) ───
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
/** A PNG of w × h, a soft diagonal of two greys and a band of the accent, so a picture is plainly a picture. */
export function png(w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3, t = (x + y) / (w + h);
      const band = Math.abs(y - h * 0.62 - (x - w / 2) * 0.18) < h * 0.05;
      raw[o] = band ? 99 : Math.round(22 + 40 * t); raw[o + 1] = band ? 102 : Math.round(23 + 42 * t); raw[o + 2] = band ? 241 : Math.round(27 + 48 * t);
    }
  }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
/** A second of a soft 440 Hz tone, 8 kHz mono 16 bit. */
export function wav() {
  const rate = 8000, n = rate, data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 6000 * Math.min(1, i / 400, (n - i) / 400)), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}
/** A one-page PDF with a line of words. */
export function pdf(text) {
  const stream = `BT /F1 18 Tf 72 720 Td (${String(text).replace(/[()\\]/g, '')}) Tj ET`;
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n'; const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + at.map((a) => String(a).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
const SVG_CHART = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300" viewBox="0 0 480 300"><rect width="480" height="300" rx="12" fill="#101114"/><path d="M32 240 L120 180 L200 200 L280 120 L360 140 L448 64" fill="none" stroke="#a2a4ac" stroke-width="2"/><g fill="#5b5e66" font-family="sans-serif" font-size="12"><text x="32" y="276">Mon</text><text x="424" y="276">Sun</text></g><text x="32" y="40" fill="#e8e8ea" font-family="sans-serif" font-size="15">Weekly usage</text></svg>';

// ─── What goes in ───
const b = (type, text, more = {}) => ({ type, text, ...more });
export const PAGES = [
  { title: 'Release plan', blocks: [
    b('h1', 'Release 1.23'), b('p', 'What ships, in which order, and who checks it.'),
    b('bullet', 'Web'), b('bullet', 'Notes, Schedule, Mindmap', { level: 1 }), b('bullet', 'The trash and its Restore', { level: 2 }), b('bullet', 'Delete for good asks first', { level: 2 }),
    b('bullet', 'Settings, the PIN', { level: 1, folded: true }), b('bullet', 'PIN and PC lock', { level: 2 }), b('bullet', 'Kid mode points there', { level: 3 }),
    b('bullet', 'Android'), b('number', 'Build'), b('number', 'Test on the phone'), b('number', 'Hand to the owner'),
    { type: 'divider' }, b('quote', 'Grey unless something is wrong.')] },
  { title: 'To do this week', blocks: [
    b('todo', 'Seed the try', { checked: true }), b('todo', 'Notes on the <strong>design system</strong>', { checked: true }), b('todo', 'Schedule with the shared date picker'),
    b('todo', 'Mindmap: keep every key', { level: 1 }), b('todo', 'Media viewer'), b('p', 'Anything left goes to the next round.')] },
  { title: 'Clients compared', blocks: [
    b('h2', 'Where each client stands'),
    { type: 'table', header: true, rows: [['Tab', 'Web', 'Android', 'Note'], ['Notes', 'done', 'done', 'nesting kept'], ['Schedule', 'done', 'next', 'pickers'], ['Mindmap', 'next', 'next', 'keys on web'], ['Media', 'next', 'next', 'viewer']] },
    b('p', 'Read across a row: a gap is a finding.')] },
  { title: 'Snippets', blocks: [
    b('h3', 'Start the dev server'), { type: 'code', lang: 'sh', text: 'CRUNDI_DEV=1 DEV_WEB_PORT=4681 node src/index.js --dev' },
    b('h3', 'A long line that scrolls'), { type: 'code', lang: 'js', text: "const pages = await fetch('/api/notes?project=' + encodeURIComponent(alias) + '&includeDeleted=1').then((r) => r.json()).then((d) => d.pages.filter((p) => !p.deleted));" },
    { type: 'code', lang: 'js', wrap: true, text: '// The same line, wrapped:\nconst all = pages.map((p) => ({ id: p.id, title: p.title || \'Untitled\', when: p.updatedAt, words: (p.preview || \'\').slice(0, 80) }));' },
    b('p', 'Inline <code>code</code>, a <a href="https://example.com/crundi">link</a>, <em>emphasis</em> and <s>a change of mind</s>.')] },
  { title: 'A long page', blocks: [b('h1', 'Meeting notes, every week of the quarter')].concat(Array.from({ length: 13 }, (_, i) => [
    b('h2', `Week ${i + 1}`),
    b('p', `What we looked at in week ${i + 1}: the screens that changed, what the owner said about them, and what goes into the next round. Each week is long enough to scroll, so the page shows how the column reads on a phone and on a wide screen.`),
    b('bullet', 'Decided: one primary button a view'), b('bullet', 'Open: the phone\u2019s format keys', { level: 1 })]).flat()) },
];
export const TRASHED = { title: 'Old draft', blocks: [b('p', 'An earlier plan, kept in the trash so Restore and Delete for good can be tried.')] };

/** The mind map: [text, children] over four levels; 30 ideas in all. */
export const IDEAS = ['Crundi 1.23', [
  ['Notes', [['Nesting', [['Fold a branch'], ['Indent from the menu']]], ['Trash', [['Restore'], ['Delete for good']]], ['Copy as Markdown']]],
  ['Schedule', [['Pickers', [['Date'], ['Time']]], ['Webhook', [['Address hidden'], ['New secret']]], ['Background chat']]],
  ['Mindmap', [['Keys', [['Tab adds a child'], ['Enter adds a sibling']]], ['Details column'], ['Media strip']]],
  ['Media', [['Viewer', [['Zoom and pan'], ['Previous and next']]], ['Upload by drop']]],
  ['Later', [['PC client']]],
]];

export async function seed({ dataDir, project, folder, log = () => {} }) {
  const data = resolve(String(dataDir || ''));
  if (!dataDir) return { ok: false, error: 'Give the try\'s data folder' };
  for (const live of liveDataDirs()) if (data === live || data.startsWith(live + sep)) return { ok: false, error: `${data} is the live server's data: seeds go only into a try's own data folder` };
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(String(project || ''))) return { ok: false, error: 'Give the project\'s alias' };
  if (!folder) return { ok: false, error: 'Give the try\'s folder' };
  process.env.DATA_DIR = data;
  if (!process.env.DOTENV_PATH) process.env.DOTENV_PATH = join(data, '.env');
  process.env.CRUNDI_DEV ||= '1';
  mkdirSync(data, { recursive: true });
  const { config } = await import('../src/config.js');
  if (resolve(config.dataDir) !== data) return { ok: false, error: `This process already uses the data folder ${config.dataDir}: run the seeds in a process of their own` };
  const root = tryRootOf(data);
  const tryDir = resolve(folder);
  const where = outsideTry(root, project, tryDir);
  if (where) return { ok: false, error: where };
  const out = { ok: true, changed: 0, said: [], servicePort: 0 };
  const did = (m) => { log(m); out.changed++; };

  // The project: the factory seed's when it ran, else a folder of the try's own.
  const { getProject, registerProject } = await import('../src/project-store.js');
  const known = getProject(project);
  if (known) { const why = outsideTry(root, project, known.path, { found: true }); if (why) return { ok: false, error: why }; }
  const dir = known ? resolve(known.path) : join(tryDir, 'devproj');
  if (!known) {
    mkdirSync(dir, { recursive: true });
    const r = registerProject(project, dir, project);
    if (r && r.ok === false) return { ok: false, error: r.error || 'Could not add the project' };
    did(`added the project ${project} (${dir})`);
  }

  // ─── Notes ───
  const notes = await import('../src/notes-store.js');
  const have = notes.listPages(project, { includeDeleted: true });
  for (const p of PAGES) {
    if (have.some((x) => x.title === p.title)) continue;
    const r = notes.createPage(project, { title: p.title, blocks: p.blocks });
    if (r && r.ok === false) return { ok: false, error: 'notes: ' + r.error };
    did(`note "${p.title}"`);
  }
  if (!have.some((x) => x.title === TRASHED.title)) {
    const r = notes.createPage(project, { title: TRASHED.title, blocks: TRASHED.blocks });
    const id = (r && r.page && r.page.id) || (r && r.id);
    if (id) notes.deletePage(project, id);
    did(`note "${TRASHED.title}", in the trash`);
  }

  // ─── Media: six files, made first so an idea can carry its picture ───
  const media = await import('../src/media-store.js');
  const kanban = await import('../src/kanban-store.js');
  const cards = (kanban.getBoard(project).tasks || []);
  const files = media.listMedia({ project });
  const hasFile = (n) => files.some((f) => f.originalName === n || f.name === n);
  const FILES = [
    ['harbour.png', () => png(640, 400), cards[0] ? { type: 'task', taskId: cards[0].id } : null],
    ['usage-chart.svg', () => Buffer.from(SVG_CHART), null],
    ['release-notes.pdf', () => pdf('Release notes, 1.23: the tabs on the design system.'), null],
    ['chime.wav', () => wav(), null],
    ['checklist.md', () => Buffer.from('# Before the try\n\n- Seed the try\n- Open every tab at 1440 and 390\n- Compare with the phone\n'), null],
    ['server.log', () => Buffer.from(Array.from({ length: 40 }, (_, i) => `2026-12-23T09:${String(i).padStart(2, '0')}:00Z ${i % 7 === 3 ? 'WARN' : 'INFO'} request ${i + 1} took ${20 + (i * 7) % 90} ms`).join('\n') + '\n'), null],
  ];
  const made = {};
  for (const [name, body, link] of FILES) {
    if (hasFile(name)) { made[name] = files.find((f) => f.originalName === name || f.name === name); continue; }
    const r = media.addMediaFromBuffer({ name, buffer: body(), project, link });
    if (!r.ok) return { ok: false, error: 'media: ' + r.error };
    made[name] = r.item;
    did(`media ${name}`);
  }

  // ─── Mindmap: 30 ideas over four levels; notes, links to the cards, a picture on one ───
  const mm = await import('../src/mindmap-store.js');
  const map = mm.getMindmap(project);
  const nodes = (map && map.nodes) || [];
  if (!nodes.some((n) => n.text === IDEAS[0])) {
    let k = 0, pictured = null;
    const add = (text, parentId, depth) => {
      const opts = { text, parentId, project, scope: parentId ? undefined : project };
      if (k % 4 === 1) opts.notes = [`Why: ${text.toLowerCase()} came up in the review.`, 'Who: the web and the phone together.'];
      // Every fifth idea at the second level and below points at a card of the board.
      if (depth >= 1 && k % 5 === 2 && cards.length) { const c = cards[k % cards.length]; opts.linkedTask = { project, taskId: c.id }; }
      k++;
      const r = mm.addNode(opts);
      if (!r.ok) throw new Error('mindmap: ' + r.error);
      if (text === 'Viewer') pictured = r.node.id;
      return r.node.id;
    };
    const walk = ([text, kids], parentId, depth) => { const id = add(text, parentId, depth); for (const c of kids || []) walk(c, id, depth + 1); };
    try { walk(IDEAS, null, 0); } catch (e) { return { ok: false, error: e.message }; }
    if (pictured) {
      const r = media.addMediaFromBuffer({ name: 'viewer-sketch.png', buffer: png(320, 200), project, link: { type: 'node', nodeId: pictured } });
      if (!r.ok) return { ok: false, error: 'media: ' + r.error };
    }
    did(`${k} ideas in the mind map, one with a picture`);
  }

  // ─── Schedule: four, all off ───
  const sched = await import('../src/schedule-store.js');
  const schedules = sched.listSchedules(project);
  const tomorrow = new Date(Date.now() + DAY);
  const day = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
  let tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* none */ }
  const SCHED = [
    { name: 'Tidy the release notes once', when: { mode: 'once', date: day, time: '09:00' }, action: { kind: 'agent', agent: 'claude', mode: 'normal', model: 'sonnet', effort: 'medium', session: 'new', prompt: 'Read the merged changes since the last tag and tidy docs/release-notes.md.\nKeep the owner\u2019s words.' } },
    { name: 'Tests every weekday', when: { mode: 'recurring', time: '07:30', days: [1, 2, 3, 4, 5] }, action: { kind: 'command', command: 'npm test' }, conditions: [{ type: 'usage', metric: '5h', op: 'below', value: 60 }] },
    { name: 'Look into an alert', when: { mode: 'webhook' }, action: { kind: 'chat', mode: 'normal', model: '', effort: '', session: 'new', cwd: '', prompt: 'Look into this alert: {{payload.message}}' }, webhook: { auth: 'key' } },
    { name: 'Morning summary', when: { mode: 'recurring', time: '08:00', days: [0, 1, 2, 3, 4, 5, 6] }, action: { kind: 'chat', mode: 'normal', model: 'haiku', effort: 'low', session: 'new', cwd: '', prompt: 'Summarise what changed in this project yesterday, in five lines.' } },
  ];
  for (const s of SCHED) {
    if (schedules.some((x) => x.name === s.name)) continue;
    const r = sched.addSchedule({ ...s, project, enabled: false, tz });
    if (!r.ok) return { ok: false, error: 'schedule: ' + r.error };
    did(`schedule "${s.name}" (off)`);
  }

  // ─── Services: three, none started ───
  const reg = await import('../src/service-registry.js');
  const sdir = join(tryDir, 'services');
  const listed = reg.listRegisteredForProject(project) || [];
  let port = 0;
  const net = await import('node:net');
  const free = (p) => new Promise((ok) => { const s = net.createServer(); s.once('error', () => ok(false)); s.listen(p, '127.0.0.1', () => s.close(() => ok(true))); });
  for (let p = 4799; p >= 4700 && !port; p--) if (await free(p)) port = p;
  const prev = listed.find((s) => s.name === 'hello-server');
  if (prev) { const m = /PORT=(\d+)/.exec(prev.command || ''); port = m ? Number(m[1]) : port; }
  out.servicePort = port;
  const SVCS = [
    ['hello-server', 'hello.js', `PORT=${port} node hello.js`, `// A small server for the try: says hello, and writes a line to stderr for every request.
const http = require('http');
const port = Number(process.env.PORT) || ${port};
http.createServer((req, res) => {
  console.error('request ' + req.method + ' ' + req.url);
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Hello from the try\\n');
}).listen(port, '127.0.0.1', () => console.log('listening on http://127.0.0.1:' + port));
`],
    ['fails-at-start', 'fails.js', 'node fails.js', `// Fails on purpose, so the Services tab shows a failed service.
console.log('starting');
console.error('Error: the database at 127.0.0.1:1 does not answer');
process.exit(1);
`],
    ['quiet-worker', 'idle.js', 'node idle.js', `// Does nothing but stay up (a stopped service until it is started).
console.log('idle, waiting');
setInterval(() => {}, 1 << 30);
`],
  ];
  for (const [name, file, command, body] of SVCS) {
    writeIfChanged(join(sdir, file), body);
    if (listed.some((s) => s.name === name)) continue;
    const r = reg.registerService({ alias: project, name, cwd: sdir, command });
    if (r && r.ok === false) return { ok: false, error: 'service: ' + r.error };
    did(`service ${name}`);
  }

  // ─── Inbox: four conversations, twelve messages ───
  const { createInboxStore } = await import('../src/inbox-store.js');
  const inboxFile = join(data, 'inbox.json');
  let hasInbox = false;
  try { hasInbox = JSON.parse(readFileSync(inboxFile, 'utf8')).items.some((x) => x.title === 'Weekly report'); } catch { /* none yet */ }
  if (!hasInbox) {
    const now = Date.now(), midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const today = (h, m) => Math.min(now - 60000, midnight.getTime() + (h * 60 + m) * 60000);
    let at = 0;
    // One store (two would each write their own list); a file over its limit is "not kept", as a big one is on a server.
    const box = createInboxStore({ dataDir: data, now: () => at, maxMediaBytes: 256 * 1024 });
    const put = (when, o, read) => { at = when; const it = box.add(o); if (read) box.markRead({ ids: [it.id] }); return it; };
    const chat = 'seedchat7c01';
    const REPORT = [
      '## What happened this week', '',
      '- Notes moved to the design system', '  - the trash has Restore and Delete for good', '  - nesting survives a save on the phone',
      '- Schedule uses the shared pickers', '', '1. Seeded the try', '2. Took the pictures', '', '### The numbers', '',
      '| Tab | Web | Android |', '| --- | --- | --- |', '| Notes | done | done |', '| Schedule | done | next |', '',
      'Run it with `npm run check`:', '', '```sh', 'npm run check', 'TABS_UI_ONLY=Notes node scripts/test-tabs-ui.mjs', '```', '',
      'More in [the spec](https://example.com/redesign-7c).'].join('\n');
    put(now - 6 * DAY, { kind: 'message', title: 'Welcome to the try', text: 'Everything here is the try\u2019s own: change what you like.' }, true);
    put(now - 5 * DAY, { kind: 'system', title: 'Backup finished', text: 'The nightly backup of the try finished in 4 s.' }, true);
    put(now - 3 * DAY, { kind: 'report', title: 'Weekly report', text: REPORT, project }, true);
    put(now - 2 * DAY, { kind: 'photo', title: 'The harbour, as drawn', text: 'A picture for the viewer.', project, files: [{ buffer: png(800, 500), name: 'harbour-drawn.png' }] }, true);
    put(now - 2 * DAY + 3600000, { kind: 'file', title: 'The log you asked for', text: 'It was too big to keep.', project, files: [{ buffer: Buffer.from('a log line of the try\n'.repeat(16000)), name: 'server-full.log' }] }, true);
    put(now - DAY, { kind: 'message', title: 'Chat finished', text: 'The chat "Seed the try" finished: 12 files changed.', chatId: chat, chatTitle: 'Seed the try', project }, true);
    put(now - DAY + 600000, { kind: 'question', title: 'Which port for the hello server?', text: `It takes ${port || 4799}, the highest free one.`, chatId: chat, chatTitle: 'Seed the try', project }, true);
    put(today(8, 2), { kind: 'message', title: 'Good morning', text: 'Three schedules are off in this try. Turn one on to see it run.', cru: true }, false);
    put(today(8, 15), { kind: 'alert', title: 'A service stopped', text: 'fails-at-start stopped with code 1.', project }, false);
    put(today(9, 0), { kind: 'message', title: 'Notes are ready to try', text: 'Open the Notes tab: five pages and one in the trash.', chatId: chat, chatTitle: 'Seed the try', project }, false);
    put(today(9, 5), { kind: 'permission', title: 'Allow a command?', text: 'npm install in the try\u2019s project', chatId: chat, chatTitle: 'Seed the try', project }, false);
    put(today(9, 20), { kind: 'message', title: 'One more thing', text: 'The worker in the Workers tab is a record only: it never connects.', cru: true }, false);
    did('12 inbox messages in 4 conversations');
  }

  // ─── Secrets: two under the passphrase, one under the old PIN ───
  const secrets = await import('../src/secrets-store.js');
  const SECRETS = [['STRIPE_TEST_KEY', 'Stripe test mode, for the shop demo', 'sk_test_51SeedOnlyNotARealKey0000000000'], ['DEPLOY_SSH_KEY', 'The try\u2019s deploy key (not a real one)', '-----BEGIN OPENSSH PRIVATE KEY-----\nc2VlZCBvbmx5LCBub3QgYSByZWFsIGtleQ==\n-----END OPENSSH PRIVATE KEY-----']];
  const haveS = secrets.listSecrets();
  for (const [name, description, value] of SECRETS) {
    if (haveS.some((s) => s.name === name)) continue;
    const r = await secrets.addSecret({ name, description, value, pin: PASSPHRASE });
    if (r && r.ok === false) return { ok: false, error: 'secret: ' + r.error };
    did(`secret ${name}`);
  }
  if (!haveS.some((s) => s.name === 'GRAFANA_WEBHOOK_SECRET')) {
    // As a secret of before passphrases was sealed: a 6-digit PIN, the legacy scrypt, no kdf field.
    const C = await import('node:crypto');
    const salt = C.randomBytes(16), iv = C.randomBytes(12), K = secrets.KDF_LEGACY;
    const key = C.scryptSync(PIN, salt, 32, { N: K.N, r: K.r, p: K.p, maxmem: 128 * K.N * K.r * K.p + 32 * 1048576 });
    const ci = C.createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([ci.update('whsec_seed_only_7c', 'utf-8'), ci.final()]);
    const at = new Date(Date.now() - 30 * DAY).toISOString();
    const sfile = join(data, 'secrets.json');
    let store = { secrets: [] };
    try { const d = JSON.parse(readFileSync(sfile, 'utf8')); if (Array.isArray(d.secrets)) store = { secrets: d.secrets }; } catch { /* none yet */ }
    store.secrets.push({ id: C.randomBytes(8).toString('hex'), name: 'GRAFANA_WEBHOOK_SECRET', description: 'Signs the alert calls (an old PIN lock)', salt: salt.toString('base64'), iv: iv.toString('base64'), tag: ci.getAuthTag().toString('base64'), data: enc.toString('base64'), createdAt: at, updatedAt: at });
    writeFileSync(sfile, JSON.stringify(store, null, 2), { mode: 0o600 });
    const check = await secrets.decryptSecret(store.secrets[store.secrets.length - 1].id, PIN);
    if (!check.ok) return { ok: false, error: 'secret: the old PIN record does not open: ' + check.error };
    did('secret GRAFANA_WEBHOOK_SECRET (old PIN)');
  }

  // ─── Skills: two, in the project (the home's global skills are the owner's real ones) ───
  const skills = await import('../src/skills-store.js');
  skills.configure({ getProject: (a) => (String(a).toLowerCase() === project.toLowerCase() ? { alias: project, path: dir, name: project } : getProject(a)), projects: () => [{ alias: project, path: dir, name: project }] });
  for (const [name, description] of [['release-notes', 'Write the release notes from the merged changes since the last tag.'], ['try-tour', 'Walk the owner through the try, one tab at a time.']]) {
    if (existsSync(join(dir, '.claude', 'skills', name, 'SKILL.md'))) continue;
    const r = skills.create('project:' + project, { name, description });
    if (r && r.ok === false) return { ok: false, error: 'skill: ' + r.error };
    did(`skill ${name}`);
  }

  // ─── Workers: one PC, offline, with a storage report of every kind of copy ───
  const wfile = join(data, 'workers.json');
  let wd = { version: 1, workers: [] };
  try { const raw = JSON.parse(readFileSync(wfile, 'utf8')); if (Array.isArray(raw.workers)) wd = { version: 1, workers: raw.workers }; } catch { /* none yet */ }
  if (!wd.workers.some((w) => w.id === WORKER_ID)) {
    const fx = JSON.parse(readFileSync(join(here, 'fixtures', 'workers-storage-ui.json'), 'utf8'));
    const like = fx.list.workers[0];
    const seen = new Date(Date.now() - 3 * DAY).toISOString();
    wd.workers.push({
      id: WORKER_ID, name: 'Seed PC', deviceId: '', kind: 'native', version: like.version || '1.31.0', createdAt: new Date(Date.now() - 40 * DAY).toISOString(), lastSeenAt: seen,
      allowChats: true, allowCommands: true, paused: false, pausedBy: '', customLabels: ['studio'], info: like.info || null, revoked: false, keyHash: '',
      history: [{ at: new Date(Date.now() - 40 * DAY).toISOString(), what: 'joined', kind: 'native' }],
    });
    mkdirSync(data, { recursive: true });
    writeFileSync(wfile, JSON.stringify(wd, null, 2), { mode: 0o600 });
    const sfile = join(data, 'workers', 'storage.json');
    let last = {};
    try { last = JSON.parse(readFileSync(sfile, 'utf8')).last || {}; } catch { /* none yet */ }
    const G = 1073741824, M = 1048576, used = (d) => Date.now() - d * DAY;
    const copies = [
      { id: `clone:${project}`, kind: 'clone', project, source: 'git', folder: project, bytes: Math.round(6.2 * G), files: 18234, cacheBytes: Math.round(3.1 * G), caches: ['target', 'node_modules'], usedAt: used(3), inUse: true, work: 'no', chats: 3 },
      { id: 'chat:5eed0000000000a1', kind: 'chat', chat: '5eed0000000000a1', project, source: 'git', folder: `${project}@5eed0000000000a1`, bytes: Math.round(1.4 * G), files: 5321, cacheBytes: 800 * M, caches: ['node_modules'], usedAt: used(4), inUse: false, work: 'yes', why: 'Files changed since its work was last brought back.' },
      { id: 'chat:5eed0000000000a2', kind: 'chat', chat: '5eed0000000000a2', project, source: 'git', folder: `${project}@5eed0000000000a2`, bytes: Math.round(2.1 * G), files: 6020, cacheBytes: Math.round(1.2 * G), caches: ['target'], usedAt: used(52), inUse: false, work: 'no' },
      { id: 'chat:5eed0000000000a3', kind: 'chat', chat: '5eed0000000000a3', project, source: 'git', folder: `${project}@5eed0000000000a3`, bytes: 300 * M, files: 812, cacheBytes: 0, caches: [], usedAt: used(20), inUse: false, work: 'no' },
      { id: 'jobs:plain', kind: 'jobs', project: 'plain', source: 'copy', folder: 'plain@copy', bytes: 800 * M, files: 2200, cacheBytes: 300 * M, caches: ['node_modules'], usedAt: used(6), inUse: false, work: 'no' },
    ];
    const total = copies.reduce((n, c) => n + c.bytes, 0) + 950 * M;
    last[WORKER_ID] = { at: seen, report: {
      at: Date.now() - 3 * DAY, tookMs: 2140, sizes: 'length', workDir: (like.info && like.info.workDir) || 'C:\\Users\\you\\crundi-work', partial: false,
      disk: { free: 120 * G, total: 476 * G }, total, copies,
      temp: [{ id: 'temp:pieces', what: 'bundles and tars of pulls and uploads', bytes: 700 * M, files: 14 }, { id: 'temp:jobs', what: 'logs, results and received files of jobs that have ended', bytes: 250 * M, files: 96 }],
    } };
    mkdirSync(dirname(sfile), { recursive: true });
    writeFileSync(sfile, JSON.stringify({ v: 1, last }), { mode: 0o600 });
    did('the worker "Seed PC" (offline) with its last storage report');
  }

  out.said = [
    `Notes, Mindmap, Media, Schedule (all four off), Services (none started; hello-server on 127.0.0.1:${port}), Inbox, Secrets (passphrase "${PASSPHRASE}"; GRAFANA_WEBHOOK_SECRET has the old PIN ${PIN}), two skills in the project and the worker "Seed PC" are in "${project}".`,
    'The worker "Seed PC" is a record only and never connects: to try storage and cleanup on a real one, open Workers, Add a PC, and run the join command on your own PC (or Settings, Use this PC as a worker, in the PC app).',
    'Homepool, Docker and Browsers show what this machine has.',
  ];
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dataDir, project, folder] = process.argv.slice(2);
  const r = await seed({ dataDir, project, folder, log: (m) => console.log('seed: ' + m) }).catch((e) => ({ ok: false, error: e.stack || e.message }));
  if (!r.ok) { console.error('seed-tabs-try: ' + r.error); process.exit(1); }
  for (const s of r.said) console.log('seed: ' + s);
  console.log(`seed: ${r.changed ? 'done' : 'nothing to change'}`);
  process.exit(0);
}
