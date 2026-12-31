#!/usr/bin/env node
/**
 * test-service-folder-gone.mjs — a service whose folder is gone (F9 of next-4's review).
 *
 * Before, startService spawned it there anyway and answered ok; a moment later the service "crashed" with a
 * spawn error in its log, which is all the person saw. Now the start says the folder is gone and answers not ok,
 * and leaves no running entry. A service whose folder is there starts as before. Real processes, throwaway data.
 *
 * Run: node scripts/test-service-folder-gone.mjs
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => import(pathToFileURL(join(ROOT, p)).href);
const wait = (ms) => new Promise((f) => setTimeout(f, ms));
let failed = 0;
const ok = (c, name, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + name + (c || extra === undefined ? '' : ' ' + JSON.stringify(extra).slice(0, 400))); if (!c) failed++; };

const root = mkdtempSync(join(tmpdir(), 'crundi-svc-gone-'));
const data = join(root, 'data'); mkdirSync(data);
for (const k of Object.keys(process.env)) if (/^(TELEGRAM|CLOUDFLARE|CF_|CRUNDI_|ALLOWED_)/.test(k)) delete process.env[k];
Object.assign(process.env, { DATA_DIR: data, DOTENV_PATH: join(data, '.env'), PROJECTS_DIR: join(root, 'none'), DISABLE_TUNNEL: '1', HOMEPOOL_DISABLE: '1' });
writeFileSync(process.env.DOTENV_PATH, '');
const { config } = await mod('src/config.js');
if (!String(config.dataDir).startsWith(root)) throw new Error('not the throwaway data: ' + config.dataDir);
const reg = await mod('src/service-registry.js');
const svc = await mod('src/services.js');

const here = join(root, 'here'), gone = join(root, 'gone'), file = join(root, 'a-file');
mkdirSync(here); mkdirSync(gone); writeFileSync(file, 'x');
const cmd = `node -e "setTimeout(()=>{}, 30000)"`;
for (const [name, cwd] of [['good', here], ['lost', gone], ['filed', file]]) {
  const r = reg.registerService({ alias: 'demo', name, cwd, command: cmd });
  ok(r.ok, `registered ${name}`, r);
}
rmSync(gone, { recursive: true, force: true });   // the folder goes after it was registered (a removed worktree)

try {
  const lost = svc.startService(reg.makeKey('demo', 'lost'));
  ok(!lost.ok, 'a service whose folder is gone does not answer ok', lost);
  ok(/is gone/.test(lost.error || '') && (lost.error || '').includes(gone), '... and says its folder is gone, naming it', lost.error);
  await wait(300);
  const st = svc.getService(reg.makeKey('demo', 'lost'));
  ok(!st || st.status !== 'running', '... and nothing is left running for it', st && st.status);

  const filed = svc.startService(reg.makeKey('demo', 'filed'));
  ok(!filed.ok && /not a folder/.test(filed.error || ''), 'a working folder that is a file: refused, saying so', filed);

  const good = svc.startService(reg.makeKey('demo', 'good'));
  ok(good.ok, 'a service whose folder is there starts as before', good);
  await wait(500);
  ok(svc.getService(reg.makeKey('demo', 'good'))?.status === 'running', '... and runs');
  const again = svc.startService(reg.makeKey('demo', 'good'));
  ok(!again.ok && /already running/.test(again.error || ''), 'starting it twice still says it is running', again);
} finally {
  await svc.killAllServices();
  try { rmSync(root, { recursive: true, force: true }); } catch {}
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
