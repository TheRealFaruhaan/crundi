#!/usr/bin/env node
// The tabs' seed for the owner's try (scripts/seed-tabs-try.mjs, docs/build/redesign-7c.md 7): what it writes, that a
// second run changes nothing, and that it writes only inside the try (never the live server's data, never a real
// project). Windows-safe: HOME and USERPROFILE are a temp folder, line endings are not compared.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

let failed = 0;
const ok = (cond, name, extra) => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond || extra === undefined ? '' : '\n     ' + String(extra).slice(0, 1500))); if (!cond) failed++; };
const tmp = mkdtempSync(join(tmpdir(), 'seed7c-'));
const seedJs = join(dirname(fileURLToPath(import.meta.url)), 'seed-tabs-try.mjs');
const env = { ...process.env, CRUNDI_LIVE_DATA: join(tmp, 'no-live'), HOME: tmp, USERPROFILE: tmp, PROJECTS_DIR: join(tmp, 'projects'), TRY_DIR: '', DATA_DIR: '', DOTENV_PATH: '' };
const run = (...a) => { try { return { ok: true, out: execFileSync(process.execPath, [seedJs, ...a], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }; } catch (e) { return { ok: false, out: String(e.stdout || '') + String(e.stderr || '') }; } };
const json = (...p) => JSON.parse(readFileSync(join(...p), 'utf8'));

try {
  const tr = join(tmp, 'try'), data = join(tr, 'devdata');
  // As owner-try.sh does: the factory seed first (the board whose cards the ideas and a file link to), when git is here.
  let git = true;
  try { execFileSync('git', ['--version'], { stdio: 'ignore' }); } catch { git = false; }
  if (git) execFileSync(process.execPath, [join(dirname(seedJs), 'seed-factory-try.mjs'), data, 'harbour', join(tr, 'devproj')], { env, stdio: 'ignore' });
  else console.log('SKIP  the links to cards: git is not on this machine (the factory seed needs it)');
  const a = run(data, 'harbour', tr);
  const b = run(data, 'harbour', tr);
  ok(a.ok && /done/.test(a.out), 'the seed runs', a.out);
  ok(b.ok && /nothing to change/.test(b.out), 'a second run changes nothing', b.out);

  const notesDir = join(data, 'notes', 'harbour');
  const pages = existsSync(notesDir) ? readdirSync(notesDir).filter((f) => f.endsWith('.json')).map((f) => json(notesDir, f)) : [];
  const live = pages.filter((p) => !p.deleted), nested = live.find((p) => p.title === 'Release plan');
  ok(live.length === 5 && pages.filter((p) => p.deleted).length === 1, 'notes: five pages and one in the trash', pages.map((p) => p.title + (p.deleted ? ' (trash)' : '')).join(', '));
  ok(nested && Math.max(...nested.blocks.map((x) => x.level || 0)) === 3 && nested.blocks.some((x) => x.folded)
    && live.some((p) => p.blocks.some((x) => x.type === 'table')) && live.some((p) => p.blocks.some((x) => x.type === 'code')) && live.some((p) => p.blocks.filter((x) => x.type === 'todo').length >= 3)
    && live.some((p) => p.blocks.length > 40), 'notes: nested three deep with a fold, a table, code, a to-do list, a long one');

  const mm = json(data, 'mindmap.json').nodes;
  const depth = (n) => { let d = 0; for (let p = n; p && p.parentId; p = mm.find((x) => x.id === p.parentId)) d++; return d; };
  const media = json(data, 'media.json').items;
  ok(mm.length === 30 && Math.max(...mm.map(depth)) === 3 && mm.some((n) => n.notes && n.notes.length) && (!git || mm.some((n) => n.linkedTask)) && media.some((m) => m.link && m.link.type === 'node'),
    'mindmap: 30 ideas over four levels, notes, links to cards, one with a picture', mm.length);
  const files = media.filter((m) => !(m.link && m.link.type === 'node') && !/finish-onward/.test(m.originalName || m.name || ''));
  ok(files.length === 6 && files.filter((m) => m.link).length === (git ? 1 : 0) && new Set(media.map((m) => m.kind)).size >= 4, 'media: six files of several kinds, two linked (a card, an idea)', media.map((m) => m.kind).join(' '));

  const sch = json(data, 'schedules.json').schedules;
  ok(sch.length === 4 && sch.every((s) => s.enabled === false) && ['once', 'recurring', 'webhook'].every((m) => sch.some((s) => s.when.mode === m)) && sch.some((s) => s.action.kind === 'chat'), 'schedules: once, weekdays, when called, a background chat; all off');

  const reg = (() => { try { return json(data, 'services.json'); } catch { return null; } })();
  const list = reg ? (Array.isArray(reg) ? reg : Object.values(reg.services || reg)) : [];
  const hello = list.find((s) => s && s.name === 'hello-server'), port = hello && Number((/PORT=(\d+)/.exec(hello.command) || [])[1]);
  ok(list.length === 3 && hello && port >= 4700 && port <= 4799 && list.every((s) => !s.tunnelEnabled) && existsSync(join(tr, 'services', 'hello.js')) && /console\.error/.test(readFileSync(join(tr, 'services', 'hello.js'), 'utf8')),
    'services: three, the server on a port of 4700 to 4799 writes to stderr; none exposed', JSON.stringify(list).slice(0, 400));

  const inbox = json(data, 'inbox.json').items;
  const threads = new Set(inbox.map((x) => x.thread));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  ok(inbox.length === 12 && threads.size === 4 && inbox.some((x) => /\| Tab \|/.test(x.text) && /```/.test(x.text) && /^## /m.test(x.text) && /^ {2}- /m.test(x.text))
    && inbox.some((x) => x.media && x.media.some((m) => m.url && /image/.test(m.mime))) && inbox.some((x) => x.media && x.media.some((m) => !m.url))
    && inbox.filter((x) => !x.read && x.at >= today.getTime()).length >= 3, 'inbox: 4 conversations, 12 messages; Markdown for Copy, a picture, one not kept, unread ones of today');

  const sec = json(data, 'secrets.json').secrets;
  ok(sec.length === 3 && sec.filter((s) => s.lock === 'passphrase').length === 2 && sec.some((s) => !s.lock && !s.kdf), 'secrets: two under a passphrase, one under the old PIN');
  ok(existsSync(join(tr, 'devproj', '.claude', 'skills', 'release-notes', 'SKILL.md')) && existsSync(join(tr, 'devproj', '.claude', 'skills', 'try-tour', 'SKILL.md')) && !existsSync(join(tmp, '.claude', 'skills')),
    'skills: two in the project, none in the home\'s global skills');
  const w = json(data, 'workers.json').workers, st = json(data, 'workers', 'storage.json').last;
  const copies = (st.w5eed7c0001 && st.w5eed7c0001.report.copies) || [];
  ok(w.length === 1 && !w[0].keyHash && copies.some((c) => c.inUse) && copies.some((c) => c.work === 'yes') && copies.some((c) => c.kind === 'chat' && c.work === 'no' && !c.inUse) && copies.some((c) => c.kind === 'jobs'),
    'workers: one PC that never connects, with a report of each kind of copy');
  ok(/Workers, Add a PC/.test(a.out) && /passphrase "try-the-tabs"/.test(a.out) && /Homepool, Docker and Browsers/.test(a.out), 'it says how to add a real PC, the locks, and what uses the machine\'s own');

  // Only inside the try: the live server's data, and a project folder outside the try, are refused.
  const liveRun = run(join(tmp, '.config', 'crundi', 'data'), 'harbour', join(tmp, '.config', 'crundi'));
  ok(!liveRun.ok && /live server's data/.test(liveRun.out) && !existsSync(join(tmp, '.config', 'crundi', 'data', 'notes')), 'a folder in ~/.config/crundi is refused, and nothing is written there', liveRun.out);
  mkdirSync(join(tmp, 'projects', 'crundi'), { recursive: true });
  const real = run(join(tmp, 'try2', 'devdata'), 'crundi', join(tmp, 'try2'));
  ok(!real.ok && /outside this try's folder/.test(real.out) && readdirSync(join(tmp, 'projects', 'crundi')).length === 0, 'an alias that names a real project under the projects folder is refused; nothing is written there', real.out);
} finally {
  try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a temp folder */ }
}
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
