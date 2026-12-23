// One person, one project, one access.
//
// A collaborator with two accesses to one project got everything twice (their mind map was drawn twice over itself), and
// their folders came from one branch while their chats ran on the other. A second access is refused now, with words that
// name the one there is; data from before may still hold two, and every list has the project once.
//
// Real git worktrees in a temp folder. Windows-safe: HOME and USERPROFILE point there too.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const T = mkdtempSync(join(tmpdir(), 'crundi-two-accesses-'));
process.env.HOME = process.env.USERPROFILE = T;
process.env.DATA_DIR = join(T, 'data');
process.env.PROJECTS_DIR = join(T, 'projects');
process.env.COLLAB_WORKTREES_DIR = join(T, 'worktrees');
process.env.TELEGRAM_BOT_TOKEN = '';
let failed = 0;
const ok = (c, name, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + name + (c || extra === undefined ? '' : ' ' + JSON.stringify(extra))); if (!c) failed++; };

try {
  for (const p of ['harbour', 'lighthouse']) {
    const dir = join(T, 'projects', p);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'a.txt'), 'a');
    const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: dir, stdio: 'pipe' });
    git('init', '-q'); git('add', '.'); git('commit', '-qm', 'one');
  }
  mkdirSync(join(T, 'data'), { recursive: true });
  const { addProject } = await import('../src/project-store.js');
  for (const p of ['harbour', 'lighthouse']) if (typeof addProject === 'function') { try { addProject(p, join(T, 'projects', p)); } catch { /* found by PROJECTS_DIR already */ } }
  const C = await import('../src/collaborators.js');
  const FILE = join(T, 'data', 'collaborators.json');
  const branches = () => readdirSync(C.worktreesRoot()).length;

  const one = await C.createMany({ name: 'Mina', projects: ['harbour', 'lighthouse'], hours: 24 });
  ok(one.ok && one.collaborators.length === 2, 'two projects for one person: two accesses, as before', one);
  const made = branches();
  const two = await C.createMany({ name: 'mina', projects: ['Harbour'], hours: 24 });
  ok(!two.ok && /mina already has access to harbour for another 24 hours, on the branch collab\/mina-[0-9a-f]+\. Extend that access, or end it first\./i.test(two.error) && two.error.includes(one.collaborators[0].branch), 'a second access to the same project is refused, and names the one they have', two);
  ok(branches() === made, 'and no second branch was made for it');
  const pair = await Promise.all([C.create({ name: 'Omar', project: 'harbour', hours: 5 }), C.create({ name: 'Omar', project: 'harbour', hours: 5 })]);
  ok(pair.filter((r) => r.ok).length === 1 && C.liveByIdentity('pc:omar').length === 1, 'pressed twice: one access', pair.map((r) => r.error));
  ok((await C.create({ name: 'Lena', project: 'harbour', hours: 5 })).ok, 'another person may have the same project');

  // Ended, given again; then the ended one given back.
  const first = one.collaborators[0];
  C.update(first.id, { revoked: true });
  const again = await C.create({ name: 'Mina', project: 'harbour', hours: 100 });
  ok(again.ok, 'once it has ended they can be given a new one', again);
  const back = C.update(first.id, { revoked: false });
  ok(!back.ok && /already has access to harbour for another 4 days/.test(back.error) && C.get(first.id).revoked === true, 'and the ended one cannot be given back beside it', back);
  ok(C.update(again.collaborator.id, { hours: 48 }).ok, 'the one they have can be extended');

  // Two from before.
  const d = JSON.parse(readFileSync(FILE, 'utf8'));
  d.collaborators.find((c) => c.id === first.id).revoked = false;
  writeFileSync(FILE, JSON.stringify(d));
  ok(C.liveByIdentity('pc:mina').length === 3, 'data from before may hold two');
  const acc = C.accessesOf('pc:mina');
  ok(acc.length === 2 && acc.map((c) => c.project).sort().join() === 'harbour,lighthouse' && acc.find((c) => c.project === 'harbour').id === first.id, 'each project once, with the older access', acc.map((c) => c.project));
  C.update(first.id, { revoked: true });
  ok(C.accessesOf('pc:mina').find((c) => c.project === 'harbour').id === again.collaborator.id, 'and the other takes over when it ends');
  ok(C.update(again.collaborator.id, { tokenLimit: 1000 }).ok && existsSync(again.collaborator.worktreePath), 'both can still be changed');

  // The page's lists are made from that, never from the raw records.
  const web = readFileSync(join(root, 'src', 'webapp.js'), 'utf8').replace(/\r\n/g, '\n');
  const raw = web.split('\n').filter((l) => l.includes('.liveByIdentity(') && !/\.liveByIdentity\([^)]*\)\.(length|some\()/.test(l));
  ok(raw.length === 0 && /invitations = collaborators\.accessesOf\(collabKey\);/.test(web) && /projects: invitations\.map\(c => c\.project\),/.test(web), 'webapp.js builds a person\'s projects from accessesOf alone', raw);
} finally {
  rmSync(T, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
console.log(failed ? `\n${failed} failed` : '\ntwo accesses: all passed');
process.exit(failed ? 1 : 0);
