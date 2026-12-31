#!/usr/bin/env node
/**
 * test-alias-at-and-mcp-cwd.mjs — two small server fixes of next-4's review, asked of a real server.
 *
 * F6: a new project alias with an '@' would read as `<project>@<worktree>`, so it is refused, with a plain
 *     sentence, by registerProject and by POST /api/projects (single mode, which would make the folder, too).
 *     A folder in PROJECTS_DIR whose own name has an '@' goes on working: it is listed, it answers, and
 *     saving it again (the edit form) still registers it.
 * F13: register_service over MCP with no cwd takes the project's folder, as POST /api/services does.
 *
 * Throwaway data, a server on 127.0.0.1 on a free port, nothing reached outside. Windows-safe.
 * Run: node scripts/test-alias-at-and-mcp-cwd.mjs
 */
import { mkdirSync, writeFileSync, existsSync, readFileSync, realpathSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => import(pathToFileURL(join(ROOT, p)).href);
let failed = 0;
const ok = (c, name, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + name + (c || extra === undefined ? '' : ' ' + JSON.stringify(extra).slice(0, 400))); if (!c) failed++; };
const same = (a, b) => { try { return realpathSync.native(a) === realpathSync.native(b); } catch { return resolve(a || '') === resolve(b || ''); } };

const root = mkdtempSync(join(tmpdir(), 'crundi-alias-at-'));
const data = join(root, 'data'), pdir = join(root, 'projects');
mkdirSync(data); mkdirSync(pdir);
mkdirSync(join(pdir, 'Beta@x'));            // a folder of today whose own name has an '@'
mkdirSync(join(pdir, 'plain'));
for (const k of Object.keys(process.env)) if (/^(TELEGRAM|CLOUDFLARE|CF_|CRUNDI_|ALLOWED_)/.test(k)) delete process.env[k];
Object.assign(process.env, {
  DATA_DIR: data, DOTENV_PATH: join(data, '.env'), PROJECTS_DIR: pdir,
  COLLAB_WORKTREES_DIR: join(root, 'collab'), FACTORY_WORKTREES_DIR: join(root, 'factory'), PROJECT_WORKTREES_DIR: join(root, 'pw'),
  HOMEPOOL_DISABLE: '1', DISABLE_TUNNEL: '1', WEB_HOST: '127.0.0.1', DEEPGRAM_HOST: 'api.deepgram.com',
});
writeFileSync(process.env.DOTENV_PATH, '');
const mine = join(root, 'mine'); mkdirSync(mine);
writeFileSync(join(data, 'projects.json'), JSON.stringify({ mine: { path: mine, name: 'Mine' } }));

const { config } = await mod('src/config.js');
if (!String(config.dataDir).startsWith(root)) throw new Error('not the throwaway data: ' + config.dataDir);
Object.assign(config, { tlsMode: 'off', webPort: 0 });
const store = await mod('src/project-store.js');
const reg = await mod('src/service-registry.js');

// ─── registerProject itself ───
{
  const r = store.registerProject('new@one', join(root, 'n1'), 'N', { create: true });
  ok(!r.ok && /cannot contain "@"/.test(r.error || '') && /worktree/.test(r.error), 'registerProject refuses a new alias with an "@", saying why', r);
  ok(!existsSync(join(root, 'n1')), '... and makes no folder for it');
  ok(!store.getProject('new@one'), '... and registers nothing');
  const b = store.registerProject('beta@x', join(pdir, 'Beta@x'), 'Beta edited');
  ok(b.ok && store.getProject('beta@x')?.name === 'Beta edited', 'a folder in PROJECTS_DIR named with an "@" can still be saved again (edit)', b);
  const m = store.registerProject('mine', mine, 'Mine again');
  ok(m.ok, 'an alias without "@" registers as before', m);
}

const { createWebApp } = await mod('src/webapp.js');
const claudeUi = new Proxy({ list: () => [], has: () => false, meta: () => null, entriesForAlias: () => [], closeCollaboratorSessions: () => [], onTurnEnd: () => {} },
  { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : () => null) });
const app = createWebApp({ config, claudeTerminals: null, claudeUi, bot: null, mcpDispatch: async () => ({ ok: true }), serverLogs: [], onServerLog: () => {}, getChatId: () => null, setChatId: () => {} });
await app.start(0);
const base = 'http://127.0.0.1:' + app.getPort();
{ const realFetch = globalThis.fetch; globalThis.fetch = (u, o) => (/^http:\/\/127\.0\.0\.1:/.test(String(u)) ? realFetch(u, o) : Promise.reject(new Error('this test asks nothing of the internet'))); }
const call = async (token, method, path, body) => {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let d; try { d = JSON.parse(text); } catch { d = { text }; }
  return { status: r.status, d };
};
const apiKey = readFileSync(join(data, '.api-key'), 'utf8').trim();
const mcp = (tool, args) => fetch(base + '/api/mcp/call', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Api-Key': apiKey }, body: JSON.stringify({ tool, args }) }).then(async (x) => ({ status: x.status, d: await x.json() }));

try {
  const owner = (await call('', 'POST', '/api/auth/setup', { method: 'password', password: 'the-owners-password' })).d.token;
  ok(!!owner, 'the owner is signed in');

  // ─── F6 through the route ───
  const r1 = await call(owner, 'POST', '/api/projects', { alias: 'shop@v2', path: join(root, 'shop'), create: true });
  ok(r1.status === 400 && !r1.d.ok && /cannot contain "@"/.test(r1.d.error || ''), 'POST /api/projects refuses a new alias with an "@", with the sentence', r1);
  ok(!existsSync(join(root, 'shop')), '... and makes no folder');
  const r2 = await call(owner, 'POST', '/api/projects', { alias: 'Shop@V2' });
  ok(r2.status === 400 && /cannot contain "@"/.test(r2.d.error || ''), 'single mode (alias only): refused the same, whatever the case', r2);
  ok(!existsSync(join(pdir, 'Shop@V2')) && !existsSync(join(pdir, 'shop@v2')), '... and no folder is made in PROJECTS_DIR');
  const r3 = await call(owner, 'POST', '/api/projects', { alias: 'shop' });
  ok(r3.d.ok && existsSync(join(pdir, 'shop')), 'single mode: a plain alias still makes its folder', r3);
  const r4 = await call(owner, 'POST', '/api/projects', { alias: 'beta@x', path: join(pdir, 'Beta@x'), name: 'Beta' });
  ok(r4.d.ok, 'the route still saves the "@" folder of PROJECTS_DIR', r4);
  const list = await call(owner, 'GET', '/api/projects');
  ok((list.d.projects || []).some((p) => p.alias === 'beta@x') && !(list.d.projects || []).some((p) => p.alias === 'shop@v2'), 'the list has beta@x and not the refused one', list.d.projects?.map((p) => p.alias));

  // ─── F13: register_service over MCP takes the project's folder ───
  const s1 = await mcp('register_service', { alias: 'mine', name: 'web', command: 'node -e 0' });
  ok(s1.d.ok, 'MCP register_service with no cwd registers', s1.d);
  const svc = reg.getRegistered(reg.makeKey('mine', 'web'));
  ok(svc && same(svc.cwd, mine), '... in the project\'s folder, as the route does', svc);
  const s2 = await mcp('register_service', { alias: 'mine', name: 'api', command: 'node -e 0', cwd: join(root, 'elsewhere') });
  const svc2 = reg.getRegistered(reg.makeKey('mine', 'api'));
  ok(s2.d.ok && svc2 && same(svc2.cwd, join(root, 'elsewhere')), 'a cwd given over MCP is kept', [s2.d, svc2]);
  const s3 = await mcp('register_service', { alias: 'nosuch', name: 'x', command: 'node -e 0' });
  ok(!s3.d.ok && /Working directory/.test(s3.d.error || ''), 'no cwd and no such project: refused as before', s3.d);
} finally {
  await app.stop?.();
  try { rmSync(root, { recursive: true, force: true }); } catch { /* left for the OS */ }
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
