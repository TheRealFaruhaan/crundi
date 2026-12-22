#!/usr/bin/env node
/**
 * Seed widgets for the owner's try of native widgets (docs/build/redesign-6.md 4.17).
 *
 *   node scripts/seed-widgets.mjs <dataDir> <project> [<projectFolder>]
 *
 * Writes into <project>'s folder (.crundi/widgets/<id>/) and the try's data folder:
 *
 * - native: the four worked examples (server: the dashboard with a sidebar on the crundi stats source;
 *   task-progress: a dock bound to the chat's session; release-builds: inline, a list with badges and
 *   downloads; ci-chip: a native chip face), and one widget per component group made from the component
 *   samples of scripts/fixtures/native-widgets/components (layout, content, progress-set, charts, inputs with a
 *   form that saves, prompts, leaves a note for Claude and writes back to ./notes.jsonl, capture, diagram);
 *   each with a fixture "sample" for widget_render and its sample data pushed;
 * - complex: pomodoro and system-stats copied unchanged from ~/projects/sam-cv/.crundi/widgets/ when that
 *   folder is on this machine (real widgets of today; system-stats asks for approval), else skipped and said.
 *
 * Idempotent: a second run leaves everything as the first did (sources only written when they differ, data
 * pushed only when it differs, saved values only where the person has saved none). <projectFolder> registers
 * <project> in the try's data when it is not there yet. Never on the live server's data: a data folder inside
 * ~/.config/crundi or ~/.local/share/crundi is refused, and so is a project whose folder is outside the try's
 * own folder (the data folder's parent, or TRY_DIR; scripts/try-guard.mjs), given or found under its alias. Run it with the dev Crundi stopped or running; a
 * running one shows the widgets on its next list.
 */
import { readFileSync, existsSync, mkdirSync, writeFileSync, readdirSync, statSync, copyFileSync } from 'node:fs';
import { join, resolve, dirname, sep } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { tryRootOf, outsideTry } from './try-guard.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const FX = join(here, 'fixtures', 'native-widgets');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'));
const clone = (v) => JSON.parse(JSON.stringify(v));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The groups of component samples, one seed widget each (the design system's groups; Downloads go with captures). */
export const GROUPS = [
  ['layout', 'Layout', ['stack', 'row', 'grid', 'split', 'section', 'tabs', 'accordion', 'card', 'divider']],
  ['content', 'Content', ['text', 'heading', 'metric', 'kv', 'list', 'table', 'badge', 'log', 'code', 'image', 'icon', 'alert', 'empty', 'audio']],
  ['progress-set', 'Progress and time', ['progress', 'checklist', 'timeline', 'calendar', 'heatmap', 'countdown']],
  ['charts', 'Charts', ['chart']],
  ['inputs', 'Inputs', ['form', 'button', 'input', 'choice', 'date', 'slider', 'switch', 'stepper', 'rating', 'color']],
  ['capture', 'Capture and download', ['file', 'draw', 'camera', 'mic', 'download']],
  ['diagram', 'Diagrams', ['svg', 'graph']],
];

/** A sample's source "demo" renamed to the component's own name, in every path and template. */
function rename(v, from, to) {
  if (typeof v === 'string') return v.replace(new RegExp('(^|[^\\w$-]|error\\.)' + from + '(?=[.\\[]|$|\\s*[|}])', 'g'), (m, p) => (p.endsWith('.') && p !== 'error.' ? m : p + to));
  if (Array.isArray(v)) return v.map((x) => rename(x, from, to));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rename(x, from, to)]));
  return v;
}

const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ─── Dates relative to now (UAT 6b F213) ───
// The fixtures are dated at their "now" (19 Dec 2026, 12:00 UTC). A seed moves every date in them by the time from
// that to the anchor (when the try was first seeded, to the minute), so a deploy reads "2 hours ago", not "in 47
// minutes". The anchor is kept in the try's data, so seeding again changes nothing; after 6 hours it moves on.
const FIXTURE_NOW = Date.parse('2026-12-19T12:00:00Z');
const ISO_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONTH = /^(\d{4})-(\d{2})$/;
const TIME_KEY = /^(at|time|ts|when)$|At$/;
export function shiftDates(v, anchor, key = '') {
  const delta = anchor - FIXTURE_NOW;
  const days = Math.round(delta / 86400000);
  const day0 = new Date(FIXTURE_NOW), day1 = new Date(anchor);
  const months = (day1.getUTCFullYear() * 12 + day1.getUTCMonth()) - (day0.getUTCFullYear() * 12 + day0.getUTCMonth());
  const walk = (x, k) => {
    if (typeof x === 'string') {
      if (ISO_TIME.test(x)) { const t = Date.parse(x); return Number.isFinite(t) ? new Date(t + delta).toISOString().replace(/\.\d{3}Z$/, 'Z') : x; }
      if (ISO_DAY.test(x)) { const t = Date.parse(x + 'T00:00:00Z'); return Number.isFinite(t) ? new Date(t + days * 86400000).toISOString().slice(0, 10) : x; }
      const m = ISO_MONTH.exec(x);
      if (m) { const n = Number(m[1]) * 12 + Number(m[2]) - 1 + months; return Math.floor(n / 12) + '-' + String(n % 12 + 1).padStart(2, '0'); }
      return x;
    }
    if (typeof x === 'number') return TIME_KEY.test(k) && x > 1e12 && x < 1e13 ? x + delta : x;
    if (Array.isArray(x)) return x.map((y) => walk(y, k));
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([kk, y]) => [kk, kk === 'now' || kk === '$comment' ? y : walk(y, kk)]));
    return x;
  };
  return walk(v, key);
}

// ─── Small real files for what the samples show (UAT 6b F97, F214) ───
// A picture, a sound and a text, made here so the seed needs no binaries: the pictures and downloads in the try
// draw something real and give a size.
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
  return (crc ^ 0xffffffff) >>> 0;
}
/** A 320×240 PNG: the page colour with a soft diagonal band in one of the series colours. */
export function samplePng(hue = 0) {
  const W = 320, H = 240;
  const bands = [[0x8b, 0x8e, 0xf5], [0x4f, 0xb3, 0x8a], [0xe0, 0xa4, 0x4b], [0x5a, 0xa9, 0xe6]];
  const [r1, g1, b1] = bands[hue % bands.length];
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    for (let x = 0; x < W; x++) {
      const d = Math.abs((x - W / 2) * 0.6 + (y - H / 2)) / 90; const t = Math.max(0, 1 - d) * 0.85;
      const o = y * (W * 3 + 1) + 1 + x * 3;
      raw[o] = Math.round(0x16 + (r1 - 0x16) * t); raw[o + 1] = Math.round(0x17 + (g1 - 0x17) * t); raw[o + 2] = Math.round(0x1b + (b1 - 0x1b) * t);
    }
  }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
/** A one-second chime as a WAV (8 kHz, 16 bit, mono): two soft notes that fade. */
export function sampleWav(seconds = 1) {
  const rate = 8000, n = Math.round(rate * seconds);
  const data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) { const t = i / rate; const f = t < seconds / 2 ? 660 : 880; data.writeInt16LE(Math.round(Math.sin(2 * Math.PI * f * t) * Math.exp(-3 * (t % (seconds / 2))) * 9000), i * 2); }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}
/** What a seeded capture holds: a picture for an image, a chime for a sound, words for the rest. */
function captureBytes(c, i) {
  const mime = String(c.mime || '');
  if (mime.startsWith('image/')) return { name: String(c.name).replace(/\.\w+$/, '.png'), mime: 'image/png', data: samplePng(i) };
  if (mime.startsWith('audio/')) return { name: String(c.name).replace(/\.\w+$/, '.wav'), mime: 'audio/wav', data: sampleWav() };
  return { name: String(c.name), mime: mime || 'text/plain', data: Buffer.from(`${c.name}: a sample file, seeded for the owner's try of native widgets.\n`) };
}

/** One group's widget: every sample of the group, each in a section named for it. */
function groupWidget([id, title, comps]) {
  const m = { title, slot: 'tab', icon: 'grid', sources: {}, view: { type: 'stack', gap: 24, children: [] } };
  const data = {}, store = {}, acc = { actions: {}, state: {}, store: {} }, when = [];
  for (const c of comps) {
    const fx = readJson(join(FX, 'components', c + '.json'));
    const mf = rename(fx.manifest, 'demo', c);
    for (const [k, s] of Object.entries(mf.sources || {})) m.sources[k === 'demo' ? c : k] = s;
    for (const key of Object.keys(acc)) Object.assign(acc[key], mf[key] || {});
    if (Array.isArray(mf.when)) when.push(...mf.when);
    if (Array.isArray(mf.allow)) m.allow = [...new Set([...(m.allow || []), ...mf.allow])];
    m.view.children.push({ type: 'section', title: sentence(c), children: [mf.view] });
    const d = rename(fx.data || {}, 'demo', c);
    for (const [k, v] of Object.entries(d)) data[k === 'demo' ? c : k] = v;
    Object.assign(store, fx.store || {});
  }
  if (id === 'inputs') {
    // One primary per widget (UAT 6b F98): a form's submit is the primary, so the button sample's Save is a default
    // button here, and the write-back, a note for Claude and a prompt go on the form sample's own submit rather than
    // a second form. The owner approves the write once.
    const walk = (v) => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') { if (v.type === 'button' && v.variant === 'primary') delete v.variant; Object.values(v).forEach(walk); } };
    walk(m.view);
    acc.actions.note = { kind: 'file', path: './notes.jsonl', write: 'append-json' };
    m.allow = [...new Set([...(m.allow || []), 'prompt'])];
    const findForm = (v) => { if (Array.isArray(v)) { for (const x of v) { const f = findForm(x); if (f) return f; } return null; } if (v && typeof v === 'object') { if (v.type === 'form') return v; for (const x of Object.values(v)) { const f = findForm(x); if (f) return f; } } return null; };
    const form = findForm(m.view);
    form.submit = { ...form.submit, label: 'Send the order', action: [
      ...[].concat(form.submit.action),
      { kind: 'run', name: 'note', params: { name: '{{store.order.name}}', qty: '{{store.order.qty}}', size: '{{store.order.size}}', at: '{{now}}' } },
      { kind: 'prompt', text: 'An order from the Inputs widget: {{store.order.qty}} for {{store.order.name}}, size {{store.order.size}}' },
    ] };
  }
  for (const key of Object.keys(acc)) if (Object.keys(acc[key]).length) m[key] = acc[key];
  if (when.length) m.when = when;
  return { id, manifest: m, data, store };
}

/** The four worked examples, as seeds (4.2), with what each needs around it. */
function exampleWidgets() {
  const ex = (n) => readJson(join(FX, 'examples', n + '.json'));
  const out = [];
  const server = ex('dashboard-sidebar');
  out.push({ id: 'server', manifest: { ...server.manifest, slot: 'tab' }, data: { fleet: server.data.fleet }, fixture: server.data });
  const task = ex('task-progress');
  out.push({ id: 'task-progress', manifest: task.manifest, data: {}, fixture: task.data });
  const rel = ex('release-builds');
  // Its artefacts are small files kept in its own folder, so the downloads work in the try.
  const builds = clone(rel.data.builds);
  const files = {};
  for (const a of builds.artefacts || []) { const p = './artefacts/' + String(a.name).replace(/[^\w.-]/g, '_'); files[p.slice(2)] = `Sample artefact ${a.name}, seeded for the owner's try of native widgets.\n`; a.path = p; }
  files['builds.json'] = JSON.stringify(builds, null, 2) + '\n';
  // (Its fixture names the same files, so widget_render's downloads give a size too.)
  out.push({ id: 'release-builds', manifest: rel.manifest, data: {}, fixture: { ...rel.data, builds }, files });
  const ci = ex('one-line-status');
  out.push({ id: 'ci-chip', manifest: { ...ci.manifest, slot: 'chip' }, data: ci.data, fixture: ci.data });
  return out;
}

/** Every native seed: the examples, then the groups. */
export function seedSet() {
  return [...exampleWidgets(), ...GROUPS.map((g) => { const w = groupWidget(g); return { ...w, fixture: w.data }; })];
}

function liveDataDirs() {
  const h = homedir();
  return [join(h, '.config', 'crundi'), join(h, '.local', 'share', 'crundi')].map((p) => resolve(p));
}

function writeIfChanged(file, body) {
  try { const had = readFileSync(file); if (Buffer.isBuffer(body) ? had.equals(body) : had.toString('utf8') === body) return false; } catch { /* new */ }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
  return true;
}

/**
 * The files a seed's pictures and sounds name, made real (UAT 6b F214): "./x.png" in its own folder, "docs/x.png" in
 * the project, and a sound as a WAV ("./chime.mp3" becomes "./chime.wav"). Returns { own: { rel: bytes }, project:
 * { rel: bytes } }; the manifest's sound sources are renamed in place.
 */
function mediaFiles(manifest) {
  const own = {}, project = {};
  let n = 0;
  const walk = (v) => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (!v || typeof v !== 'object') return;
    if ((v.type === 'image' || v.type === 'audio') && typeof v.src === 'string' && !/^(store\.|files\/|https?:|\{\{)/.test(v.src)) {
      const ownFile = v.src.startsWith('./');
      const rel = v.src.replace(/^\.\//, '');
      if (v.type === 'audio') { const wav = rel.replace(/\.\w+$/, '.wav'); v.src = (ownFile ? './' : '') + wav; (ownFile ? own : project)[wav] = sampleWav(); }
      else (ownFile ? own : project)[rel] = samplePng(n++);
    }
    Object.values(v).forEach(walk);
  };
  walk(manifest.view);
  return { own, project };
}

function copyTree(from, to) {
  let n = 0;
  for (const e of readdirSync(from, { withFileTypes: true })) {
    const a = join(from, e.name), b = join(to, e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) { n += copyTree(a, b); continue; }
    if (!e.isFile()) continue;
    try { if (statSync(b).size === statSync(a).size && readFileSync(a).equals(readFileSync(b))) continue; } catch { /* new */ }
    mkdirSync(to, { recursive: true });
    copyFileSync(a, b);
    n++;
  }
  return n;
}

/**
 * Seed <project> in <dataDir>. Returns { ok, project, folder, native: [ids], complex: [ids], skipped: [why], changed }.
 * Exported for the tests, which run it twice in a temp folder.
 */
export async function seed({ dataDir, project, folder = '', log = () => {} }) {
  const data = resolve(String(dataDir || ''));
  if (!dataDir) return { ok: false, error: 'Give the try\'s data folder' };
  for (const live of liveDataDirs()) if (data === live || data.startsWith(live + sep)) return { ok: false, error: `${data} is the live server's data: seeds go only into a try's own data folder` };
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(String(project || ''))) return { ok: false, error: 'Give the project\'s alias' };
  process.env.DATA_DIR = data;
  if (!process.env.DOTENV_PATH) process.env.DOTENV_PATH = join(data, '.env');
  process.env.CRUNDI_DEV ||= '1'; // a missing .env never falls back to the installed server's (src/paths.js)
  mkdirSync(data, { recursive: true });
  const { config } = await import('../src/config.js');
  if (resolve(config.dataDir) !== data) return { ok: false, error: `This process already uses the data folder ${config.dataDir}: run the seeds in a process of their own` };
  const { getProject, registerProject } = await import('../src/project-store.js');
  const store = await import('../src/widget-store.js');
  const { lintNative, problemText } = await import('../src/widget-native.js');
  // Inside the try's own folder only (decision 17): neither the folder given nor one the alias
  // already names (a real project found under the projects folder) may be outside it.
  const tryRoot = tryRootOf(data);
  const given = outsideTry(tryRoot, project, folder);
  if (given) return { ok: false, error: given };
  const known = getProject(project);
  if (known) { const why = outsideTry(tryRoot, project, known.path, { found: true }); if (why) return { ok: false, error: why }; }
  if (!known) {
    if (!folder) return { ok: false, error: `No project "${project}" in ${data}: give its folder as the third argument to add it` };
    mkdirSync(folder, { recursive: true });
    const r = registerProject(project, resolve(folder), project);
    if (r && r.ok === false) return { ok: false, error: r.error || 'Could not add the project' };
    log(`added the project ${project} (${resolve(folder)})`);
  }
  const root = store.projectRoot(project);
  if (!root) return { ok: false, error: `The project "${project}" has no folder on this machine` };
  const out = { ok: true, project, folder: root, native: [], complex: [], skipped: [], changed: 0, problems: [] };

  const place = (id, manifest) => {
    const have = store.get(project, id);
    const want = { title: manifest.title || id, slot: manifest.slot || 'cell', icon: manifest.icon || '' };
    if (have && have.title === want.title && have.slot === want.slot && (have.icon || '') === want.icon && have.state === 'open') return false;
    const r = store.upsert(project, id, { ...want, lifecycle: 'pinned', ...(have ? {} : { chat: '' }) });
    if (!r.ok) throw new Error(`${id}: ${r.error}`);
    return true;
  };

  // The anchor the dates are moved to (see shiftDates): kept, so a second run changes nothing; renewed after 6 hours.
  const anchorFile = join(data, 'seed-widgets.json');
  let anchor = 0;
  try { anchor = Number(JSON.parse(readFileSync(anchorFile, 'utf8')).anchor) || 0; } catch { /* first seed */ }
  if (!(anchor > Date.now() - 6 * 3600000 && anchor <= Date.now() + 60000)) {
    anchor = Math.floor(Date.now() / 60000) * 60000;
    writeFileSync(anchorFile, JSON.stringify({ anchor, note: 'The time the seed widgets are dated from (scripts/seed-widgets.mjs).' }) + '\n');
  }

  for (const seeded of seedSet()) {
    const w = { ...seeded, manifest: shiftDates(seeded.manifest, anchor), data: shiftDates(seeded.data || {}, anchor), fixture: shiftDates(seeded.fixture || {}, anchor), store: shiftDates(seeded.store || {}, anchor) };
    const media = mediaFiles(w.manifest);
    const lint = lintNative(w.manifest);
    if (!lint.ok) { out.problems.push(`${w.id}: ${lint.errors.map(problemText).slice(0, 3).join('; ')}`); continue; }
    const dir = store.sourceDir(project, w.id);
    let changed = writeIfChanged(join(dir, 'widget.json'), JSON.stringify(w.manifest, null, 2) + '\n');
    changed = writeIfChanged(join(dir, 'fixtures', 'sample.json'), JSON.stringify(w.fixture || {}, null, 2) + '\n') || changed;
    for (const [rel, text] of Object.entries({ ...(w.files || {}), ...media.own })) changed = writeIfChanged(join(dir, ...rel.split('/')), text) || changed;
    // A picture the project should have: made only where the project has none (it is the person's folder).
    for (const [rel, bytes] of Object.entries(media.project)) { const f = join(root, ...rel.split('/')); if (!existsSync(f)) { writeIfChanged(f, bytes); changed = true; } }
    changed = place(w.id, w.manifest) || changed;
    const pushed = store.getPushed(project, w.id);
    for (const [name, value] of Object.entries(w.data || {})) {
      if (pushed[name] && same(pushed[name].value, value)) continue;
      const p = store.push(project, w.id, name, { value });
      if (!p.ok) throw new Error(`${w.id}.${name}: ${p.error}`);
      changed = true;
    }
    // Saved values to start from, only where the person has saved nothing yet (or where a seed left a capture whose
    // file is gone). A capture is made a real file the widget keeps, so it draws and downloads.
    const saved = store.storeAll(project, w.id);
    const kept = new Set(store.listFiles(project, w.id).map((f) => f.ref));
    let made = 0;
    const realise = (v) => {
      if (Array.isArray(v)) return v.map(realise);
      if (v && typeof v === 'object' && typeof v.ref === 'string' && /^files\//.test(v.ref)) {
        const b = captureBytes(v, made++);
        const up = store.saveUpload(project, w.id, b);
        if (!up.ok) throw new Error(`${w.id}: ${up.error}`);
        const { path: _p, ...file } = up.file;
        return { ...v, ...file };
      }
      return v;
    };
    for (const [k, v] of Object.entries(w.store || {})) {
      const have = k in saved && [...store.fileRefsIn(saved[k])].every((r) => kept.has(r));
      if (have) continue;
      store.storeSet(project, w.id, k, realise(v)); changed = true;
    }
    if (store.snapshot(project, w.id).changed) changed = true;
    if (changed) out.changed++;
    out.native.push(w.id);
  }

  const sam = join(homedir(), 'projects', 'sam-cv', '.crundi', 'widgets');
  for (const id of ['pomodoro', 'system-stats']) {
    const from = join(sam, id);
    if (!existsSync(join(from, 'widget.json')) && !existsSync(join(from, 'index.html'))) { out.skipped.push(`${id}: not on this machine (${from})`); continue; }
    let changed = copyTree(from, store.sourceDir(project, id)) > 0;
    const mf = store.readManifest(project, id);
    changed = place(id, { slot: 'cell', ...(mf.ok ? mf.manifest : {}), title: (mf.ok && mf.manifest.title) || id }) || changed;
    if (store.snapshot(project, id).changed) changed = true;
    if (changed) out.changed++;
    out.complex.push(id);
  }
  return out;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const [dataDir, project, folder] = process.argv.slice(2);
  if (!dataDir || !project) { console.error('Usage: node scripts/seed-widgets.mjs <dataDir> <project> [<projectFolder>]'); process.exit(2); }
  const r = await seed({ dataDir, project, folder, log: (l) => console.log(l) });
  if (!r.ok) { console.error('seed-widgets: ' + r.error); process.exit(1); }
  console.log(`Seeded ${r.native.length} native widget(s) (${r.native.join(', ')}) and ${r.complex.length} complex (${r.complex.join(', ') || 'none'}) in ${r.project} (${r.folder}); ${r.changed} changed.`);
  for (const s of r.skipped) console.log('  skipped ' + s);
  for (const p of r.problems) console.log('  NOT SEEDED (lint) ' + p);
  if (r.problems.length) process.exit(1);
}
