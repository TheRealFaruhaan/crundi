// What delivery 3's pictures need on the pictures' server (shots-seed.mjs says
// when it runs): the project Ferry desk with the widgets of shots-widgets-3.mjs
// and the four worked examples (scripts/seed-widgets.mjs), and one chat ($ferry)
// for those that dock to a chat or sit in one. Cru's pictures are taken in
// Harbour, and need nothing kept: what she says is in the scenes. Invented
// things only, in the stub server's own folder; no account, no key, no voice.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, openSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { picture } from './shots-kit.mjs';
import { WIDGETS } from './shots-widgets-3.mjs';

export const PROJECT = 'pier', CHAT = 'Afternoon boats';
const EXAMPLES = ['server', 'task-progress', 'release-builds', 'ci-chip'];
/** A picture Cru showed in a reply (chat-media.js keeps them by such a name). */
export const SHOWN = 'fe44000000000001.png';

/** Before the server starts: the project, its widgets as widget_open leaves them, and the pictures of a last check. */
export async function before({ D, data, put, git, seed, registerProject }) {
  const dir = join(D, PROJECT);
  put(dir, 'README.md', '# Ferry desk\n\nThree boats, nine crossings a day.\n');
  put(dir, '.gitignore', '.crundi/\n');
  git(dir, ['init', '-q', '-b', 'main']); git(dir, ['add', '.']); git(dir, ['commit', '-q', '-m', 'Start the ferry desk']);
  const r = registerProject(PROJECT, dir, 'Ferry desk'); if (r && r.ok === false) throw new Error(r.error);
  const W = await import(new URL('../../../src/widget-store.js', import.meta.url));
  const { lintNative, problemText } = await import(new URL('../../../src/widget-native.js', import.meta.url));

  seed('seed-widgets.mjs', data, PROJECT, dir);
  for (const w of W.list(PROJECT)) if (!EXAMPLES.includes(w.id)) W.remove(PROJECT, w.id);
  for (const w of WIDGETS) {
    const manifest = { ...w.manifest, slot: w.slot };
    if (!w.html) { const l = lintNative(manifest); if (!l.ok) throw new Error(`${w.id}: ${l.errors.map(problemText).join('; ')}`); }
    const ok = (x) => { if (!x.ok) throw new Error(`${w.id}: ${x.error}`); };
    ok(W.upsert(PROJECT, w.id, { title: manifest.title, slot: w.slot, chat: '', lifecycle: 'pinned' }));
    const src = W.sourceDir(PROJECT, w.id);
    put(src, 'widget.json', JSON.stringify(manifest, null, 2) + '\n');
    if (w.html) put(src, 'index.html', w.html);
    for (const [name, value] of Object.entries(w.data || {})) ok(W.push(PROJECT, w.id, name, { value }));
    W.snapshot(PROJECT, w.id);
    if (w.fault) W.addFault(PROJECT, w.id, { message: w.fault, where: 'native' });
    if (w.closed) W.setUser(PROJECT, w.id, { closed: true });
    if (w.checked) {
      const out = join(W.stateDirOf(PROJECT, w.id), 'renders'); mkdirSync(out, { recursive: true });
      const shots = [['tab', 'live', 640, 420], ['mobile-tab', 'live', 390, 420], ['tab', 'empty', 640, 420], ['mobile-tab', 'empty', 390, 420]];
      for (const [frame, state, w1, h1] of shots) writeFileSync(join(out, `${frame}--${state}.png`), picture(w1, h1));
      writeFileSync(join(out, 'index.json'), JSON.stringify({ at: Date.now(), shots: shots.map(([frame, state, width, height]) => ({ frame, state, width, height, label: frame, faults: [], ready: true })) }));
    }
  }
  const media = join(data, 'chat-media', 'cru-voice'); mkdirSync(media, { recursive: true });
  writeFileSync(join(media, SHOWN), picture(640, 360));
}

/** Once it runs: the chat, the widgets docked to it, and the front that shows the scenes (its address is the session's from now on). */
export async function after({ chat, session }) {
  const ferry = await chat(PROJECT, CHAT, 'List the numbers one to ten as words');
  const D = `/tmp/crundi-devtest-${session.port}`, port = session.port + 3, me = fileURLToPath(import.meta.url);
  execFileSync(process.execPath, [me, 'dock', ferry], { stdio: 'inherit', env: { ...process.env, HOME: `${D}-home`, USERPROFILE: `${D}-home`, DATA_DIR: join(D, 'data'), DOTENV_PATH: join(D, 'config', 'crundi', '.env'), CRUNDI_DEV: '1' } });
  if (execFileSync('ss', ['-ltnH', `sport = :${port}`]).toString().trim()) throw new Error(`port ${port} (the third front's) is taken; pick another port`);
  const out = openSync(`${D}/front-3.log`, 'a');
  const f = spawn(process.execPath, [fileURLToPath(new URL('shots-front-3.mjs', import.meta.url)), String(port), String(session.port + 2), D, ferry], { detached: true, stdio: ['ignore', out, out] });
  writeFileSync(`${D}/front-3.pid`, String(f.pid));
  f.unref();
  return { ferry, front: `http://127.0.0.1:${port}` };
}

// The chat's id is known only once the server runs; the store is files, and read again for every list.
if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === 'dock') {
  const W = await import(new URL('../../../src/widget-store.js', import.meta.url));
  for (const id of [...WIDGETS.filter((w) => w.chat).map((w) => w.id), 'task-progress']) { const r = W.upsert(PROJECT, id, { chat: process.argv[3] }); if (!r.ok) throw new Error(r.error); }
}
