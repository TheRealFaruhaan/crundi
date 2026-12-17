#!/usr/bin/env node
// Pictures of the main screens, taken the same way every time, so a redesign
// phase can prove what it changed and what it left alone.
//
//   node scripts/ui-capture.mjs seed
//   node scripts/ui-capture.mjs serve --port 4600      (foreground; stop it by its PID)
//   node scripts/ui-capture.mjs shoot --url http://127.0.0.1:4600 --out <folder> [--style | --layout [--mockup <file>] [--spec <file>] | --widths]
//
// The data folder is always <checkout>/.dev-data: scripts/dev-isolated.sh
// starts the dev Crundi on that folder and no other. --dir may still be given,
// and is refused unless it is that folder.
//
// seed   writes fixed data: one project, a kanban board, one parked chat with
//        a transcript. Nothing live: no Claude is started, no tokens are spent.
//        It also writes <checkout>/.env.dev, which the start script reads, but
//        only when there is none or the one there is its own (its first line
//        says so): a developer's own .env.dev is never replaced.
// serve  starts a dev Crundi on that data through scripts/dev-isolated.sh,
//        with an environment built from scratch, so nothing of a live server
//        this shell was started by (its projects folder, tokens, data folder)
//        reaches it.
// shoot  signs in with the dev instance's own key (loopback only) and drives
//        the server's own headless browser module. No new dependency. It
//        writes into an empty folder, or over a set this tool wrote before
//        (only the files that set's manifest lists are removed).
//
// Compare two folders with scripts/ui-compare.mjs. docs/build/redesign-1.md,
// section 9, is the procedure.

import { spawn, execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURES = join(ROOT, 'scripts', 'fixtures', 'ui-capture');
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

// Ports that belong to the live server and the machine. Never bound here.
const FORBIDDEN_PORT = (p) => p === 80 || p === 443 || p === 8888 || p === 22 || p === 53 || (p >= 7480 && p <= 7599);

// The one data folder, and the env file beside it, that scripts/dev-isolated.sh uses.
const DEV_DATA = join(ROOT, '.dev-data');
const ENV_FILE = join(ROOT, '.env.dev');
const ENV_MARK = '# Written by scripts/ui-capture.mjs seed. Safe to delete.';
const TOOL = 'scripts/ui-capture.mjs';

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { o._.push(a); continue; }
    const k = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) o[k] = true; else { o[k] = next; i++; }
  }
  return o;
}

function fail(msg) { console.error('ui-capture: ' + msg); process.exit(1); }
// Set by shoot when a signal stops it: the promise of its one stop (the browser closed, then the exit). See shoot.
let stopping = null;
// Set by shoot at its own end, normal or after a throw: the browser's shutdown it has begun itself. See shoot.
let closing = null;

/** The data folder. Any other --dir is refused: it would be seeded and never served. */
function dataDir(o, cmd) {
  const dir = resolve(String(o.dir && o.dir !== true ? o.dir : DEV_DATA));
  if (dir !== DEV_DATA) fail(cmd + ' works on ' + DEV_DATA + ' only (' + dir + ' was given). scripts/dev-isolated.sh always starts the dev Crundi on that folder, so another one would be seeded and never served. Leave --dir out.');
  return dir;
}
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const lf = (s) => String(s).replace(/\r\n/g, '\n');

// ─── seed ───────────────────────────────────────────────────────────────

// Where Claude Code keeps a folder's transcripts (as src/claude-ui.js works it out).
const transcriptFolder = (home, projectPath) => join(home, '.claude', 'projects', resolve(projectPath).replace(/[^a-zA-Z0-9]/g, '-'));

/** "Now minus N days and 12 hours": a relative time on screen then reads the same for hours either side. */
const daysAgo = (now, n) => now - n * DAY - 12 * HOUR;

async function seed(o) {
  const dir = dataDir(o, 'seed');
  // A developer's own .env.dev (the start script keeps one there, and it may hold dev settings) is not replaced.
  if (existsSync(ENV_FILE) && lf(readFileSync(ENV_FILE, 'utf8')).split('\n')[0].trim() !== ENV_MARK) {
    fail(ENV_FILE + ' is not one this tool wrote (its first line is not "' + ENV_MARK + '"). The capture needs its own: move yours aside, run the capture, then put it back.');
  }
  // Only ever a folder made for this: it is wiped.
  if (dir === ROOT || dir === dirname(ROOT) || dir.split(/[\\/]/).filter(Boolean).length < 3) fail('refusing to wipe ' + dir);
  if (existsSync(dir) && readdirSync(dir).length && !existsSync(join(dir, '.ui-capture-seed'))) {
    fail(dir + ' holds something this tool did not write. Remove it yourself, or pick another folder.');
  }
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const fx = readJson(join(FIXTURES, 'seed.json'));
  writeFileSync(join(dir, '.ui-capture-seed'), 'Written by scripts/ui-capture.mjs seed. Safe to delete.\n');

  // A home folder of its own: the dev Crundi reads ~/.claude from here, never the real one.
  const home = join(dir, 'home');
  mkdirSync(join(home, '.claude'), { recursive: true });

  // One small project.
  const projects = join(dir, 'projects');
  const projectPath = join(projects, fx.project.folder);
  for (const [name, body] of Object.entries(fx.project.files)) {
    const file = join(projectPath, ...name.split('/'));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, body);
    utimesSync(file, new Date(daysAgo(now, 9)), new Date(daysAgo(now, 9)));
  }
  const alias = fx.project.folder.toLowerCase();

  // The kanban board.
  const tasks = fx.kanban.map((t, i) => {
    const at = new Date(daysAgo(now, t.days ?? 5)).toISOString();
    return {
      id: 'c0de' + String(i + 1).padStart(12, '0'),
      title: t.title, description: t.description || '', status: t.status,
      todos: (t.todos || []).map((x, j) => ({
        id: 'd0' + String(i + 1).padStart(6, '0') + String(j + 1).padStart(8, '0'),
        text: x.text, done: !!x.done, deleted: false, createdAt: at, updatedAt: at,
      })),
      deleted: false, deletedAt: null, createdAt: at, updatedAt: at,
    };
  });
  writeFileSync(join(dir, 'kanban.json'), JSON.stringify({ [alias]: { tasks, history: [] } }, null, 2));

  // One parked chat. Its transcript is Claude Code's own file, written by hand.
  const chat = fx.chat;
  const tdir = transcriptFolder(home, projectPath);
  mkdirSync(tdir, { recursive: true });
  const base = daysAgo(now, chat.days);
  const lines = chat.transcript.map((rec, i) => JSON.stringify({
    ...rec, sessionId: chat.sessionId, cwd: projectPath, timestamp: new Date(base - (chat.transcript.length - i) * 60000).toISOString(),
  }));
  const tfile = join(tdir, chat.sessionId + '.jsonl');
  writeFileSync(tfile, lines.join('\n') + '\n');
  utimesSync(tfile, new Date(base), new Date(base));
  writeFileSync(join(dir, 'panes.json'), JSON.stringify({ v: 1, panes: { [chat.id]: {
    id: chat.id, project: alias, kind: 'ui', title: chat.title, titleBy: 'person', longTitle: '', order: 0,
    sessionId: chat.sessionId, cwd: projectPath,
    opts: { model: '', effort: '', skipPermissions: false, permissionMode: '' },
    status: 'parked', parkedAt: base, reason: 'idle',
  } } }));

  // A sign-in method, or the server stays in its first-run setup and shows nothing else.
  // The password is random and thrown away: the capture signs in with the instance's own key.
  const { hashPassword, generateTotpSecret } = await import('../src/auth-password.js');
  writeFileSync(join(dir, 'auth.json'), JSON.stringify({ password: { hash: hashPassword(randomBytes(24).toString('hex')), totpSecret: generateTotpSecret(), enabled: true } }, null, 2));

  // The env file scripts/dev-isolated.sh reads. In the checkout, where that script looks for it.
  writeFileSync(ENV_FILE, ENV_MARK + '\nPROJECTS_DIR=' + projects + '\nTLS_MODE=off\n');

  console.log('Seeded ' + dir);
  console.log('  project   ' + projectPath);
  console.log('  chat      /chat/' + chat.id + ' (parked, ' + chat.transcript.length + ' transcript records)');
  console.log('  kanban    ' + tasks.length + ' cards');
  console.log('  env       ' + ENV_FILE);
}

// ─── serve ──────────────────────────────────────────────────────────────

function portFree(port) {
  return new Promise((done) => {
    const s = createServer();
    s.once('error', () => done(false));
    s.listen(port, '127.0.0.1', () => s.close(() => done(true)));
  });
}

async function serve(o) {
  const dir = dataDir(o, 'serve');
  const port = parseInt(o.port, 10);
  if (!existsSync(join(dir, '.ui-capture-seed'))) fail('run "seed" first: ' + dir + ' is not a folder it wrote');
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || FORBIDDEN_PORT(port)) fail('serve needs --port <a free port that is not the live server\'s>');
  if (!(await portFree(port))) fail('port ' + port + ' is taken');
  const home = join(dir, 'home');
  // Built from scratch. A shell started by a live Crundi carries its projects
  // folder, its data folder and its tokens; none of that may reach this one.
  const env = {
    PATH: process.env.PATH || '', LANG: 'C.UTF-8', TZ: 'UTC',
    HOME: home, USERPROFILE: home,
    PROJECTS_DIR: join(dir, 'projects'),
    DEV_WEB_PORT: String(port),
    // Only the one loopback port: no proxy listeners on the Docker bridges.
    HOMEPOOL_DISABLE: '1',
  };
  for (const k of ['SystemRoot', 'TEMP', 'TMP', 'TMPDIR']) if (process.env[k]) env[k] = process.env[k];
  // For trying the cards above the composer: a quick idle recap, and what the fake Claude answers it with.
  for (const k of ['CRUNDI_RECAP_IDLE_MS', 'FAKE_SIDE_ANSWER', 'FAKE_HOLD_MS', 'FAKE_PER_TURN_EFFORT']) if (process.env[k]) env[k] = process.env[k];
  const child = spawn('bash', [join(ROOT, 'scripts', 'dev-isolated.sh')], { cwd: ROOT, env, stdio: 'inherit' });
  writeFileSync(join(dir, '.ui-capture-serve.json'), JSON.stringify({ pid: child.pid, port, startedAt: Date.now() }) + '\n');
  console.log('[ui-capture] dev Crundi PID ' + child.pid + ' on http://127.0.0.1:' + port + ' (stop it with: kill ' + child.pid + ')');
  const stop = () => { try { child.kill('SIGTERM'); } catch { /* gone */ } };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  child.on('exit', (code) => process.exit(code ?? 0));
}

// ─── shoot ──────────────────────────────────────────────────────────────

const VIEWPORTS = [
  { width: 1920, height: 1080, mobile: false, dpr: 1 },
  { width: 390, height: 844, mobile: true, dpr: 2 },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The server's first look for a newer Claude Code is 60 s after it starts (src/webapp.js); the answer takes a moment.
const START_NOTICE_MS = 80 * 1000;
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

async function shoot(o) {
  const base = String(o.url || '').replace(/\/+$/, '');
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) fail('shoot needs --url http://127.0.0.1:<port> (a dev Crundi on loopback)');
  // The same ports serve refuses: nothing is sent to the live server, not even a sign-in it would turn down.
  if (FORBIDDEN_PORT(parseInt(base.split(':').pop(), 10))) fail('shoot does not talk to port ' + base.split(':').pop() + ': it is the live server\'s or the machine\'s');
  if (!o.out || o.out === true) fail('shoot needs --out <folder>');
  const dir = dataDir(o, 'shoot');
  if (!existsSync(join(dir, '.ui-capture-seed'))) fail('run "seed" and "serve" first: ' + dir + ' is not a folder seed wrote (the dev instance\'s key is read from it)');
  const out = resolve(String(o.out));
  // Only an empty folder, or a set this tool wrote before, and of that set only the files its manifest lists.
  let old = null;
  if (existsSync(out) && readdirSync(out).length) {
    try { old = readJson(join(out, 'manifest.json')); } catch { old = null; }
    const ours = !!old && typeof old === 'object' && !!old.files && typeof old.files === 'object' && (old.tool === TOOL || (!!old.takenAt && !!old.kind && Array.isArray(old.masks)));
    if (!ours) fail(out + ' holds something this tool did not write (no manifest.json of its own). Pick an empty folder.');
  }
  const fx = readJson(join(FIXTURES, 'seed.json'));
  const masks = readJson(join(FIXTURES, 'masks.json'));
  const key = readFileSync(join(dir, '.api-key'), 'utf8').trim();

  // The server's own module, loaded with this folder's data so it never looks at a live one.
  process.env.DATA_DIR = dir;
  process.env.DOTENV_PATH = join(ROOT, '.env.dev');
  process.env.CRUNDI_CHROME_IDLE_MS = '600000';
  const browser = await import('../src/browser-headless.js');
  if (!browser.isSupported()) fail('no Chrome found (set CRUNDI_CHROME)');
  // Stopped by a signal (kill <pid>, Ctrl C, a closed terminal), node would end at once and leave Chrome and its
  // profile behind, so the browser is closed first. There is one stop: the signal prints its line and starts the
  // shutdown, and the exit that follows it is the only way out from then on. Once stopping, nothing here reaches the
  // browser module again: a call into it, new or in flight, never comes back (the finally blocks' calls included),
  // so no picture is written after the stop's line and no second browser is started (the module starts one for
  // any call).
  // The browser is shut down once. When shoot is at its own end and has begun closing the browser itself
  // (`closing`, set in the finally below), a signal does nothing: a second shutdown would find nothing left to do,
  // return at once, and its exit would cut the first short, with the profile folder still in the temp folder.
  // The run then ends by itself a moment later, with its own code.
  const never = new Promise(() => {});
  const headless = {
    handle: (msg) => (stopping ? never : browser.handle(msg).then((r) => (stopping ? never : r), (err) => (stopping ? never : Promise.reject(err)))),
    shutdown: () => (stopping ? never : (closing = closing || browser.shutdown().catch(() => { /* already gone */ }))),
  };
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
    process.on(sig, () => {
      if (stopping || closing) return;
      console.error('stopped by ' + sig + ': the browser is closed');
      stopping = browser.shutdown().catch(() => { /* already gone */ }).then(() => process.exit(1));
    });
  }

  // Sign in. A session of its own for every page: the page renews its tokens as it loads, and a
  // second page presenting the first one's spent token would get the whole session revoked.
  const signIn = async () => {
    const a = await (await fetch(base + '/api/auth/local', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }),
    })).json();
    // Thrown, not fail(): a page may be open (withPage signs in for each one), and an exit on the spot would leave
    // Chrome and its profile. A throw runs shoot's finally, which closes the browser; the last catch prints it, exit 1.
    if (!a.ok) throw new Error('sign-in refused: ' + (a.error || 'unknown'));
    return a;
  };
  const auth = await signIn();
  // The tour of what is new would cover the first screen; the same call its own Close makes.
  await fetch(base + '/api/whatsnew/seen', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + auth.token }, body: '{}' }).catch(() => {});

  // A minute after it starts, the server looks for a newer Claude Code and may file a notice in the
  // inbox, which lights the Inbox button. Wait until that has happened (or not), then mark the inbox
  // read, so the button is in the same state in every shot of every run.
  if (!o.style && !o.layout && !o.widths) {
    let startedAt = 0;
    try { startedAt = readJson(join(dir, '.ui-capture-serve.json')).startedAt || 0; } catch { /* started another way */ }
    const wait = (startedAt ? startedAt + START_NOTICE_MS : Date.now() + START_NOTICE_MS) - Date.now();
    if (wait > 0) { console.log('Waiting ' + Math.ceil(wait / 1000) + ' s for the server\'s start-up checks'); await sleep(wait); }
    const bearer = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + auth.token };
    const read = await (await fetch(base + '/api/inbox/read', { method: 'POST', headers: bearer, body: JSON.stringify({ all: true }) })).json().catch(() => null);
    if (!read || !read.ok || read.unread !== 0) fail('could not mark the dev inbox read');
  }

  mkdirSync(out, { recursive: true });
  if (old) {
    for (const f of Object.keys(old.files)) if (/^[^\\/]+\.png$/.test(f)) rmSync(join(out, f), { force: true });
    rmSync(join(out, 'manifest.json'), { force: true });
  }

  const files = {};
  const fontRequests = [];
  const notes = [];
  const checked = [];
  const widthViewports = [];
  let chrome = '';
  let n = 0;

  async function withPage(vp, url, fn) {
    const k = 'ui-capture-' + (++n);
    const opened = await headless.handle({ type: 'browserOpen', key: k, url: base + '/dev/null-capture-start', width: vp.width, height: vp.height, mobile: vp.mobile, dpr: vp.dpr });
    if (!opened.ok) throw new Error('could not open a page: ' + opened.error);
    const ev = async (code) => {
      const r = await headless.handle({ type: 'browserEval', key: k, code });
      if (!r.ok) throw new Error('page script failed: ' + r.error + '\n' + code.slice(0, 200));
      return r.result;
    };
    try {
      // Same origin as the app (a 404 page), so the session can be put in place before the app loads.
      const mine = await signIn();
      await ev('localStorage.setItem("crundi_token", ' + JSON.stringify(mine.token) + '); localStorage.setItem("crundi_refresh", ' + JSON.stringify(mine.refreshToken) + '); localStorage.setItem("crundi_last_project", ' + JSON.stringify(fx.project.folder.toLowerCase()) + '); "ok"');
      await headless.handle({ type: 'browserNetwork', key: k, action: 'start' });
      const nav = await headless.handle({ type: 'browserNavigate', key: k, url: base + url });
      if (!nav.ok) throw new Error('could not open ' + url + ': ' + nav.error);
      if (!chrome) chrome = await ev('navigator.userAgent');
      return await fn({ ev, k });
    } finally {
      const net = await headless.handle({ type: 'browserNetwork', key: k, action: 'log' }).catch(() => null);
      for (const e of (net && net.requests) || []) if (/\/vendor\/fonts\//.test(e.url || '')) fontRequests.push({ page: url, url: e.url, status: e.statusCode ?? null });
      await headless.handle({ type: 'browserClose', key: k });
    }
  }

  /** Until fn() says true. */
  async function until(ev, code, what, ms = 20000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if ((await ev(code)) === 'true') return;
      await sleep(150);
    }
    throw new Error('timed out waiting for ' + what);
  }

  // What every shot does first, the same on both sides of a comparison.
  const settle = async (ev) => {
    await ev('document.fonts.ready.then(() => "ok")');
    // 500 ms with no request in flight.
    await ev(`new Promise((done) => {
      let last = performance.now();
      const seen = () => { last = performance.now(); };
      const po = new PerformanceObserver(seen); try { po.observe({ type: 'resource', buffered: false }); } catch (e) { /* older Chrome */ }
      const t = setInterval(() => { if (performance.now() - last >= 500) { clearInterval(t); po.disconnect(); done('ok'); } }, 50);
    })`);
    await ev(`(() => {
      if (!document.getElementById('ui-capture-still')) {
        const st = document.createElement('style');
        st.id = 'ui-capture-still';
        st.textContent = '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; scroll-behavior: auto !important; }'
          + ${JSON.stringify(masks.map((m) => m.selector + ' { visibility: hidden !important; }').join(' '))};
        document.head.appendChild(st);
      }
      return 'ok';
    })()`);
    // One full repaint. What Chrome drew while the page's entry animations ran stays cached and
    // differs by a shade on rounded edges from one load to the next; drawn again from nothing,
    // two loads of the same page are the same picture.
    await ev(`new Promise((done) => {
      const root = document.documentElement;
      root.style.display = 'none';
      void root.offsetHeight;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        root.style.display = '';
        requestAnimationFrame(() => requestAnimationFrame(() => done('ok')));
      }));
    })`);
    await sleep(300);
    await ev(`(() => {
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
      window.scrollTo(0, 0);
      for (const el of document.querySelectorAll('*')) { if (el.scrollTop) el.scrollTop = 0; if (el.scrollLeft) el.scrollLeft = 0; }
      return 'ok';
    })()`);
    await sleep(250);
  };

  const snap = async (k, name) => {
    // Headless Chrome paints on demand, and right after a repaint it may still show a part of the
    // page from a low-resolution tile (blurred) while the sharp one is drawn. So a picture is kept
    // only when two captures in a row are the same bytes: the first makes it draw, the rest wait
    // for it to stop changing.
    let buf = null, settled = false;
    for (let i = 0; i < 12 && !settled; i++) {
      const r = await headless.handle({ type: 'browserScreenshot', key: k });
      if (!r.ok) throw new Error('screenshot failed: ' + r.error);
      const next = Buffer.from(r.data, 'base64');
      settled = !!buf && buf.equals(next);
      buf = next;
      if (!settled) await sleep(200);
    }
    if (!settled) notes.push(`${name}: the picture kept changing between captures`);
    writeFileSync(join(out, name), buf);
    files[name] = sha256(buf);
    console.log('  ' + name);
  };

  const appReady = (ev) => until(ev, `String(!!document.querySelector('#app.visible') && !document.querySelector('#boot:not(.gone)'))`, 'the app');
  const clickTab = (ev, tab) => ev(`(() => { const b = document.querySelector('.tab-btn[data-tab="${tab}"]'); if (!b) return 'missing'; b.click(); return 'ok'; })()`);

  try {
    if (!o.style && !o.layout && !o.widths) {
      for (const vp of VIEWPORTS) {
        const w = vp.width;
        // A fresh page for every picture: nothing one screen did (a pane opened, a tab visited) is
        // still in the page when the next is drawn.
        const inApp = (fn) => withPage(vp, '/', async ({ ev, k }) => {
          await appReady(ev);
          await until(ev, `String(!!document.querySelector('[data-action="pane-peek"][data-tid="${fx.chat.id}"]'))`, 'the seeded chat in the workbench');
          await sleep(1800);   // the tour's own timer has passed; nothing opens
          await fn(ev, k);
        });
        await inApp(async (ev, k) => {
          await settle(ev);
          await snap(k, `workbench-${w}.png`);
        });
        await inApp(async (ev, k) => {
          const full = await ev(readFileSync(join(FIXTURES, 'open-chat.js'), 'utf8').replace('__CHAT_ID__', fx.chat.id));
          if (full !== 'ok') notes.push(`chat-${w}: ${full}`);
          await sleep(900);
          await settle(ev);
          await snap(k, `chat-${w}.png`);
        });
        await inApp(async (ev, k) => {
          if ((await clickTab(ev, 'kanban')) !== 'ok') throw new Error('no Kanban tab');
          await until(ev, `String(document.body.innerText.includes(${JSON.stringify(fx.kanban[0].title)}))`, 'the kanban board');
          await sleep(500);
          await settle(ev);
          await snap(k, `kanban-${w}.png`);
        });
        await inApp(async (ev, k) => {
          if ((await clickTab(ev, 'settings')) !== 'ok') throw new Error('no Settings tab');
          await until(ev, `String(!!document.querySelector('.tab-panel.visible[data-panel="settings"]'))`, 'settings');
          await sleep(1200);
          await settle(ev);
          await snap(k, `settings-${w}.png`);
        });
        await withPage(vp, '/chat/' + fx.chat.id, async ({ ev, k }) => {
          // A parked chat has no live session, and the capture never starts Claude: the page shows its
          // own "Chat closed" state. A live chat (a later phase's fixture) shows its title instead.
          await until(ev, `String(!!document.querySelector('#cp-note.on') || document.getElementById('cp-title').textContent !== 'Crundi')`, 'the compact chat page');
          await sleep(1500);
          await settle(ev);
          await snap(k, `chat-page-${w}.png`);
        });
      }
    } else if (o.widths) {
      // No pictures: a dev page is opened at other widths and only its width is checked.
      // 660 and 641: the narrowest desktop form of the style page, just over the phone's 640, where its tables have the least room.
      for (const [path, list] of [['/dev/style', [660, 641, 360, 320]], ['/dev/style/layout', [1024, 768, 641, 360]]]) {
        for (const width of list) {
          const vp = { width, height: 800, mobile: width < 641, dpr: 1 };
          widthViewports.push({ page: path, ...vp });
          await withPage(vp, path, async ({ ev }) => {
            await until(ev, `String(!!document.querySelector('body.ds'))`, path + ' (is this a dev Crundi?)');
            await ev('document.fonts.ready.then(() => "ok")');
            const page = JSON.parse(await ev(`JSON.stringify({ sw: document.documentElement.scrollWidth, iw: Math.round(window.visualViewport ? window.visualViewport.width : document.documentElement.clientWidth) })`));
            checked.push(`${path} at ${width}: ${page.sw} wide in a ${page.iw} screen`);
            if (page.sw > page.iw) notes.push(`${path} at ${width}: the page is ${page.sw} wide in a ${page.iw} screen (sideways overflow)`);
          });
        }
      }
    } else if (o.layout) {
      // The layout preview, one viewport-sized picture per state, and the mockup beside it.
      const states = [['', 'layout'], ['#waiting', 'layout-waiting'], ['#terminal', 'layout-terminal'], ['#factory', 'layout-factory']];
      for (const vp of VIEWPORTS) {
        // The hold ring, the panel's sheet and the model sheet are the phone's: shot at phone width only. Three panels
        // side by side (the full composer bar, a header with its kind) and the Agents list are the desktop's.
        for (const [hash, name] of vp.mobile ? [...states, ['#terminal,ring', 'layout-terminal-ring'], ['#sheet', 'layout-sheet'], ['#model', 'layout-model']] : [...states, ['#wide', 'layout-wide'], ['#agents', 'layout-agents']]) {
          await withPage(vp, '/dev/style/layout' + hash, async ({ ev, k }) => {
            await until(ev, `String(!!document.querySelector('body.ds'))`, 'the layout preview (is this a dev Crundi?)');
            await settle(ev);
            const page = JSON.parse(await ev(`JSON.stringify({ sw: document.documentElement.scrollWidth, iw: Math.round(window.visualViewport ? window.visualViewport.width : document.documentElement.clientWidth), fonts: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family) })`));
            if (page.sw > page.iw) notes.push(`${name}-${vp.width}: the page is ${page.sw} wide in a ${page.iw} viewport (sideways overflow)`);
            if (!page.fonts.some((f) => /Geist/.test(f))) notes.push(`${name}-${vp.width}: Geist did not load`);
            await snap(k, `${name}-${vp.width}.png`);
          });
        }
        // A design file itself, opened from disk. It loads its fonts from the web; it is in no package.
        const fromDisk = async (file, hash, name) => {
          const k = 'ui-capture-disk-' + name;
          const opened = await headless.handle({ type: 'browserOpen', key: k, url: pathToFileURL(resolve(String(file))).href + hash, width: vp.width, height: vp.height, mobile: vp.mobile, dpr: vp.dpr });
          if (!opened.ok) throw new Error('could not open ' + file + ': ' + opened.error);
          try {
            await headless.handle({ type: 'browserEval', key: k, code: 'document.fonts.ready.then(() => "ok")' });
            // Its working dot and spinner move; stopped, as the preview's are, so the picture settles.
            await headless.handle({ type: 'browserEval', key: k, code: `(() => { const st = document.createElement('style'); st.textContent = '*, *::before, *::after { animation: none !important; transition: none !important; }'; document.head.appendChild(st); return 'ok'; })()` });
            await sleep(1500);
            await snap(k, name);
          } finally { await headless.handle({ type: 'browserClose', key: k }); }
        };
        if (o.mockup && o.mockup !== true) await fromDisk(o.mockup, '', `mockup-${vp.width}.png`);
        // The approved Factory spec at its workbench state, beside the preview's #factory.
        if (o.spec && o.spec !== true) await fromDisk(o.spec, '#bench', `spec-bench-${vp.width}.png`);
      }
    } else {
      for (const vp of VIEWPORTS) {
        const w = vp.width;
        await withPage(vp, '/dev/style', async ({ ev, k }) => {
          await until(ev, `String(!!document.querySelector('body.ds'))`, 'the style page (is this a dev Crundi?)');
          await settle(ev);
          const page = JSON.parse(await ev(`JSON.stringify({ h: document.documentElement.scrollHeight, sw: document.documentElement.scrollWidth, iw: Math.round(window.visualViewport ? window.visualViewport.width : document.documentElement.clientWidth), ih: Math.round(window.visualViewport ? window.visualViewport.height : document.documentElement.clientHeight) })`));
          if (page.sw > page.iw) notes.push(`style-${w}: the page is ${page.sw} wide in a ${page.iw} viewport (sideways overflow)`);
          const steps = Math.max(1, Math.ceil(page.h / page.ih));
          for (let i = 0; i < steps; i++) {
            await ev(`window.scrollTo(0, ${i * page.ih}); 'ok'`);
            await sleep(150);
            await snap(k, `style-${w}-${String(i + 1).padStart(2, '0')}.png`);
          }
        });
      }
    }
  } finally {
    await headless.shutdown();
  }

  // What tree was shot. A commit names it only when nothing in the checkout differs from that commit;
  // otherwise the manifest says so in words and gives a hash of every file that differs, so the
  // pictures can still be matched to a tree.
  let commit = '', status = '', known = true;
  try { commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { known = false; }
  // Every untracked file on a line of its own (a new folder is otherwise one line, with nothing to hash).
  try { status = lf(execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: ROOT, encoding: 'utf8' })).replace(/\s+$/, ''); } catch { known = false; }
  const changed = (status ? status.split('\n') : []).map((line) => {
    const file = line.slice(3).replace(/^.* -> /, '').replace(/^"|"$/g, '');
    let hash = null;
    try { hash = sha256(readFileSync(join(ROOT, file))); } catch { /* deleted, or a folder */ }
    return { status: line.slice(0, 2).trim(), file, sha256: hash };
  });
  const tree = !known ? 'UNKNOWN: this is not a git checkout, so no commit names what was shot'
    : changed.length ? 'NOT CLEAN: what was shot is commit ' + commit + ' plus ' + changed.length + ' uncommitted change' + (changed.length === 1 ? '' : 's') + ', listed under "uncommitted" with a hash of each file as it was shot'
      : 'clean: what was shot is commit ' + commit + ' exactly';
  if (!known || changed.length) console.error('WARNING: ' + tree);
  const manifest = {
    tool: TOOL,
    takenAt: new Date().toISOString(),
    commit, tree,
    uncommitted: changed,
    gitStatus: status ? status.split('\n') : [],
    chrome,
    kind: o.widths ? 'width check' : o.layout ? 'layout preview' : o.style ? 'style page' : 'screens',
    widthsChecked: checked.length ? checked : undefined,
    how: o.widths ? ['No pictures. Each dev page is opened at the widths under "viewports" (800 high, touch under 641), its fonts awaited, and the page\'s scroll width compared with the screen\'s; "widthsChecked" has what was measured. A page wider than its screen fails the run.']
      : o.layout ? ['The layout preview at /dev/style/layout, one viewport-sized picture per state: default, #waiting, #terminal and #factory (a factory running, the Factory panel as the approved spec draws it) at both sizes, #wide (three panels, so the full composer bar and a header with its kind show) and #agents (the Agents list of the chat open) at 1920 only, #terminal,ring, #sheet and #model at 390 only. The mockup opened from disk beside it, and with --spec the approved Factory spec at #bench (spec-bench).'] : o.style ? ['The style page walked top to bottom in viewport steps.'] : [
      'Data: scripts/fixtures/ui-capture/seed.json, written by "seed". One project, a kanban board, one parked chat. No Claude is started.',
      'workbench: the project\'s workbench with the parked chat in its pane.',
      'chat: that chat peeked (its transcript readable) and laid over the whole screen with the page\'s own full-screen classes. A parked pane has no Full screen button; see fixtures/ui-capture/open-chat.js.',
      'kanban, settings: their tabs.',
      'chat-page: /chat/<id> for the parked chat. It has no live session, so the page shows its "Chat closed" state: head, note and button, not a transcript. This picture proves those parts are unchanged. It does not show a transcript on that page: that the page\'s own CSS is the same with and without the design system\'s stylesheet is proved byte for byte by scripts/test-design-system.mjs (T7).',
      'The inbox is marked read first (a minute after it starts the server may file a notice about a newer Claude Code, which would light the Inbox button at a time of its own).',
      'Every picture is taken in a page of its own, freshly loaded.',
      'Before each shot: fonts ready, 500 ms without a request, animations, transitions and the caret off, one full repaint (the root hidden and shown), every scroll position at the top, the masks hidden. A picture is kept when two captures in a row are the same bytes.',
    ],
    viewports: o.widths ? widthViewports : VIEWPORTS,
    masks,
    fontRequests,
    fontRequestsOnScreens: o.style || o.layout || o.widths ? undefined : fontRequests.length,
    notes,
    files,
  };
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  for (const c of checked) console.log('  ' + c);
  console.log('Wrote ' + Object.keys(files).length + ' pictures and manifest.json to ' + out);
  let bad = false;
  if (!o.style && !o.layout && !o.widths && fontRequests.length) { console.error('FAIL: a screen asked for a bundled font: ' + fontRequests.map((f) => f.url).join(', ')); bad = true; }
  for (const note of notes) { console.error('FAIL: ' + note); bad = true; }
  process.exit(bad ? 1 : 0);
}

const o = args(process.argv.slice(3));
const cmd = process.argv[2];
if (cmd === 'seed') await seed(o);
else if (cmd === 'serve') await serve(o);
else if (cmd === 'shoot') await shoot(o).catch((err) => { if (stopping) return stopping; console.error('ui-capture: ' + (err && err.stack || err)); process.exit(1); });
else fail('usage: ui-capture.mjs seed|serve|shoot (see the top of the file)');
