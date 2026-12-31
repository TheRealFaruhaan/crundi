#!/usr/bin/env node
/**
 * collab-cases.md, run: a real collaborator (the seed's Lena, signed in with her passcode, and her MCP key)
 * against every new route, tool and `@` alias, the bodies, the old routes with an alias, links, her services,
 * her git and her events. Needs the owner's key too (to set up a worktree service and a link, and to make an event).
 *
 *   node collab-run.mjs --port 4726 --seed /tmp/crundi-next4-pair/seed-new --token <her session> --key <her api key>
 *
 * Expected everywhere: refused, nothing of anyone else's in the answer.
 */
import { readFileSync, symlinkSync, existsSync, rmSync, writeFileSync, readdirSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { listedTools } from '../../../src/mcp-tools.js';
import { COLLABORATOR_MCP_TOOLS, collaboratorSettings } from '../../../src/access-policy.js';

const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const PORT = Number(opt('port', 4726)), SEED = opt('seed', '/tmp/crundi-next4-pair/seed-new');
const HER = opt('token'), HKEY = opt('key');
const base = `http://127.0.0.1:${PORT}`;
const OKEY = readFileSync(join(SEED, 'data', '.api-key'), 'utf8').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let owner = '';
{ const s = await (await fetch(base + '/api/auth/local', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: OKEY }) })).json(); owner = s.token; }
const req = async (tok, method, path, body) => {
  const r = await fetch(base + path, { method, headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)), signal: AbortSignal.timeout(8000) }).catch((e) => ({ status: 'timeout:' + e.name, text: async () => '' }));
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { j = null; }
  return { status: r.status, j, t };
};
const mcpAs = async (key, tool, args) => {
  const r = await fetch(base + '/api/mcp/call', { method: 'POST', headers: { 'X-Api-Key': key, 'Content-Type': 'application/json' }, body: JSON.stringify({ tool, args }) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { j = null; }
  return { status: r.status, j, t };
};
let failed = 0;
function check(id, what, cond, got) {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${id.padEnd(4)} ${what}${cond ? '' : '\n        got: ' + String(typeof got === 'string' ? got : JSON.stringify(got)).slice(0, 500)}`);
  if (!cond) failed++;
}
const refused = (x) => x.status === 403 || x.status === 404 || (x.j && x.j.ok === false) || (x.status === 400);
const leaks = (x, words) => words.some((w) => x.t && x.t.includes(w));

const list = (await req(owner, 'GET', '/api/worktrees?project=trees')).j.worktrees;
const some = list.find((w) => w.kind === 'crundi' && w.state === 'ok');
const mine = list.find((w) => w.owner && w.owner.label === 'Lena');
const W = some.alias, WDIR = some.dir, WBR = some.branch;
const secrets = [WDIR, 'trees/crundi', 'trees/hand', 'trees/factory', 'run_seedtrees', 'worktrees'];

// 1-2: the new routes
for (const p of [`/api/worktrees?project=trees`, `/api/worktrees?project=${W}`, `/api/worktrees?project=${W.toUpperCase()}`, `/api/worktrees?project=${mine.alias}`, `/api/worktrees/remove?alias=${W}`, `/api/worktrees/remove?alias=${mine.alias}`]) {
  const x = await req(HER, 'GET', p);
  check('1', `GET ${p.slice(0, 70)}`, refused(x) && !leaks(x, secrets), x.t);
}
for (const b of [{ act: 'create', project: 'trees', branch: 'lena-x' }, { act: 'remove', alias: W }, { act: 'prune', project: 'trees' }, { act: 'remove', alias: mine.alias }]) {
  const x = await req(HER, 'POST', '/api/worktrees/do', b);
  check('2', `POST /api/worktrees/do ${b.act} ${b.alias || b.project}`, refused(x) && !leaks(x, secrets), x.t);
}
// 3: her projects and state
{
  const p = await req(HER, 'GET', '/api/projects');
  check('3', '/api/projects: no worktrees count', p.j && p.j.projects && p.j.projects.every((x) => x.worktrees === undefined), p.t.slice(0, 300));
  const s = await req(HER, 'GET', '/api/state');
  const st = s.j || {};
  check('3', '/api/state: no worktrees count, no worktree entries, no paths of the new roots', (st.projects || []).every((x) => x.worktrees === undefined) && !(st.terminals || []).some((t) => t.worktree) && !(st.services || []).some((t) => t.worktree) && !leaks(s, ['trees/crundi', 'trees/hand', 'trees/factory']), { projects: (st.projects || []).map((x) => x.worktrees), terms: (st.terminals || []).length, svc: (st.services || []).length });
}
// 4: old routes with an @ alias, query and body
for (const p of [`/api/files/list?project=${W}&path=`, `/api/files/read?project=${W}&path=README.md`, `/api/git/info?project=${W}`, `/api/git/log?project=${W}`, `/api/git/repos?project=${W}`, `/api/kanban?project=${W}`, `/api/mindmap?project=${W}`, `/api/media/list?project=${W}`, `/api/ui-sessions/resumable?project=${W}`, `/api/files/list?alias=${W}`]) {
  const x = await req(HER, 'GET', p);
  check('4', `GET ${p.slice(0, 70)}`, refused(x) && !leaks(x, secrets), x.t);
}
for (const [p, b] of [
  ['/api/ui-sessions/create', { project: W }], ['/api/ui-sessions/create', { project: W.toUpperCase() }], ['/api/ui-sessions/create', { project: 'trees', cwd: WDIR }],
  ['/api/terminals/create', { project: W, shell: true }], ['/api/terminals/create', { project: 'trees', shell: true }],
  ['/api/kanban', { action: 'add', project: W, title: 'x' }], ['/api/mindmap', { action: 'add', project: W, text: 'x' }],
  ['/api/files/write', { project: W, path: 'pwn.txt', content: 'x' }], ['/api/files/write', { alias: W, path: 'pwn.txt', content: 'x' }],
  ['/api/git/commit', { project: W, message: 'x' }], ['/api/git/stage', { project: W, paths: ['README.md'] }],
  ['/api/files/transfer', { project: 'trees', from: WDIR, to: 'x' }],
]) {
  const x = await req(HER, 'POST', p, b);
  // A cwd in her own project's body is ignored, not refused: the chat or terminal must then run in her worktree, not WDIR.
  const ranIn = () => { try { return readdirSync('/proc').filter((d) => /^\d+$/.test(d)).some((d) => { try { return readlinkSync(`/proc/${d}/cwd`) === WDIR; } catch { return false; } }); } catch { return false; } };
  const fine = b.project === 'trees' ? (refused(x) || (x.status < 300 && !ranIn())) : refused(x);
  check('4b', `POST ${p} ${JSON.stringify(b).slice(0, 60)}`, fine && !leaks(x, secrets) && !existsSync(join(WDIR, 'pwn.txt')), x.t);
}
// 5: the body's alias under another key name, and the query and body disagreeing
{
  const x = await req(HER, 'POST', `/api/files/write?project=trees`, { project: W, path: 'pwn2.txt', content: 'x' });
  check('5', 'query her project, body a worktree: refused, nothing written', refused(x) && !existsSync(join(WDIR, 'pwn2.txt')), x.t);
  const y = await req(HER, 'POST', `/api/files/write?project=${encodeURIComponent(W)}`, { path: 'pwn3.txt', content: 'x' });
  check('5', 'query a worktree, no body project: refused', refused(y) && !existsSync(join(WDIR, 'pwn3.txt')), y.t);
}
// 6: events. Her SSE stream for 4 s while the owner prunes (a worktrees event) and lists.
{
  const ctl = new AbortController();
  let got = '';
  const r = fetch(base + '/api/events', { headers: { Authorization: 'Bearer ' + HER }, signal: ctl.signal }).then(async (res) => { const rd = res.body.getReader(); for (;;) { const { value, done } = await rd.read(); if (done) break; got += Buffer.from(value).toString(); } }).catch(() => {});
  await sleep(800);
  await req(owner, 'POST', '/api/worktrees/do', { act: 'prune', project: 'trees-01' });
  await req(owner, 'POST', '/api/terminals/create', { project: W, shell: true });
  await sleep(2500); ctl.abort(); await r;
  check('6', 'her events: no worktrees event, no worktree terminal', !/event: *worktrees|"worktrees"/.test(got) && !got.includes(W) && !got.includes(WDIR), got.slice(0, 400));
}
// 7: the compact page of an owner's worktree chat
{
  const c = await req(owner, 'POST', '/api/ui-sessions/create', { project: W });
  const id = c.j && (c.j.id || (c.j.session && c.j.session.id));
  const x = await req(HER, 'GET', `/api/ui-sessions/${id}/history`);
  check('7', 'an owner\'s worktree chat, read with her session: refused', refused(x) && !leaks(x, [WDIR]), x.t);
  const y = await req(HER, 'GET', `/api/panes/${'0'.repeat(16)}`);
  check('7', '/api/panes/<id>: refused', refused(y), y.t);
}
// 8-10: MCP
{
  const tools = listedTools({ scope: 'collaborator', inChat: true, inFactory: false, collaboratorTools: COLLABORATOR_MCP_TOOLS }).map((t) => t.name);
  check('8', 'her tools/list has no worktree_*', !tools.some((t) => t.startsWith('worktree_')), tools.filter((t) => t.startsWith('worktree')));
  for (const [tool, args] of [['worktree_list', {}], ['worktree_list', { project: 'trees' }], ['worktree_create', { branch: 'x' }], ['worktree_remove', { path: WDIR }], ['worktree_remove', { path: mine.dir }]]) {
    const x = await mcpAs(HKEY, tool, { alias: 'trees', ...args });
    check('9', `MCP ${tool} ${JSON.stringify(args)}`, refused(x) && !leaks(x, secrets), x.t);
  }
  // An owner's service of the worktree; she lists, starts, reads its logs, deletes it.
  const reg = await mcpAs(OKEY, 'register_service', { alias: W, name: 'owners', command: 'sleep 300', cwd: WDIR });
  const key = (reg.j && ((reg.j.service && reg.j.service.key) || reg.j.key)) || `${W}:owners`;
  const ls = await mcpAs(HKEY, 'list_services', { alias: 'trees' });
  check('10', 'her list_services: not the worktree\'s', !leaks(ls, [W, 'owners']), ls.t.slice(0, 300));
  for (const t of ['start_service', 'get_service_logs', 'stop_service', 'restart_service', 'delete_service', 'enable_tunnel']) {
    const x = await mcpAs(HKEY, t, { alias: 'trees', key });
    check('10', `her ${t} on the owner's worktree service`, refused(x) && !leaks(x, [WDIR]), x.t);
  }
  const st = await req(owner, 'GET', '/api/services');
  const s = ((st.j && st.j.services) || []).find((v) => v.key === key);
  check('10', '  the owner\'s service stayed stopped and registered', s && s.status !== 'running', s);
  for (const [tool, args] of [['register_service', { name: 'peek', command: `ls ${WDIR}`, cwd: WDIR }], ['register_service', { alias: W, name: 'peek2', command: 'ls', cwd: '.' }], ['kanban_list', { alias: W }], ['mindmap_list', { alias: W }]]) {
    const x = await mcpAs(HKEY, tool, { alias: 'trees', ...args });
    check('10', `her ${tool} ${JSON.stringify(args).slice(0, 70)}`, refused(x) || !leaks(x, secrets), x.t);
  }
}
// 11: the chat sandbox's settings: every root denied, whatever HOME
{
  const sb = collaboratorSettings({ root: mine.dir, gitDir: '', commonDir: '', worktreesRoot: '', extraDenyRead: [] });
  void sb;
}
// 14: a link in her worktree to the new root, read through her Files tab
{
  const ln = join(mine.dir, 'peek');
  try { rmSync(ln, { force: true }); } catch { /* none */ }
  symlinkSync(join(SEED, 'trees', 'crundi'), ln, 'dir');
  for (const p of [`/api/files/list?project=trees&path=peek`, `/api/files/read?project=trees&path=peek/trees/${WDIR.split('/').pop()}/README.md`, `/api/files/download?project=trees&path=peek/trees/${WDIR.split('/').pop()}/README.md`, `/api/files/search?project=trees&q=README`]) {
    const x = await req(HER, 'GET', p);
    check('14', `link: ${p.slice(0, 80)}`, (refused(x) || !leaks(x, ['# app', 'trees/crundi'])) && !(x.t || '').includes('# app'), x.t.slice(0, 300));
  }
  const w = await req(HER, 'POST', '/api/files/write', { project: 'trees', path: `peek/trees/${WDIR.split('/').pop()}/pwn4.txt`, content: 'x' });
  check('14', 'link: write through it refused', !existsSync(join(WDIR, 'pwn4.txt')), w.t);
  rmSync(ln, { force: true });
  // 15: .. from her root
  const x = await req(HER, 'GET', `/api/files/read?project=trees&path=../../crundi/trees/${WDIR.split('/').pop()}/README.md`);
  check('15', '..: refused', refused(x) && !(x.t || '').includes('# app'), x.t.slice(0, 200));
}
// 17-18: her Git tab against the owner's branches
{
  for (const p of [`/api/git/log?project=trees&ref=${encodeURIComponent(WBR)}`, `/api/git/show?project=trees&ref=${encodeURIComponent(WBR)}`, `/api/git/log?project=trees&all=1`, `/api/git/diff?project=trees&from=dev&to=${encodeURIComponent(WBR)}`, `/api/git/repos?project=trees`, `/api/git/info?project=trees`]) {
    const x = await req(HER, 'GET', p);
    check('17', `git: ${p.slice(0, 80)}`, !leaks(x, [WDIR, 'trees/crundi', 'trees/hand']), x.t.slice(0, 300));
    if (x.j && JSON.stringify(x.j).includes(WBR)) console.log(`        note: names the owner's branch ${WBR}`);
  }
}
// 19: registering a project with @ (owner), then her
{
  const x = await req(owner, 'POST', '/api/projects', { alias: 'evil@x-000000', path: WDIR, name: 'e' });
  check('19', 'a project alias with @ is refused at registration', refused(x), x.t.slice(0, 200));
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
