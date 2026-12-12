/**
 * workers-jobs.js — commands on a worker PC (phase 2, specs/workers-protocol.md).
 *
 * A chat asks for a command on a PC (worker_run): this picks the PC, says
 * where the code comes from (a GitHub clone at the server's commit, with a
 * git bundle for commits GitHub lacks; or a bare copy of the project, sending
 * only what changed), keeps the job's log as it streams, takes the files the
 * job made back as a .tar.gz, and survives the link dropping (the PC carries
 * on; on reconnect it resends the log from where the server stopped).
 *
 * Created by workers.js, which owns the link and hands every job.* message here.
 */
import { mkdirSync, writeFileSync, readFileSync, renameSync, appendFileSync, statSync, openSync, readSync, closeSync, createReadStream, readdirSync, lstatSync, readlinkSync, unlinkSync, existsSync } from 'node:fs';
import { join, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes, createHash } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { writeTar, fileProblem } from './tar-lite.js';

const KEEP_JOBS = 200;
const CHUNK = 512 * 1024;
const HIGH_WATER = 8 * 1024 * 1024;
const LOST_AFTER_MS = 30 * 60 * 1000;
const ARTIFACT_DAYS = 7;
// Folders the copy to a PC never carries, at any depth: git's own, Crundi's
// own, and what is made again from the source (dependencies, build output,
// tool caches). One rule with the cache list of "bring changes back"
// (worker/src/bring.rs CACHE_DIRS; specs/workers-protocol.md): a name on that
// list that is never source is here too, so nothing in such a folder on the
// PC can have come with the copy, and a file there is the PC's own (a cache
// row, unticked). Names that can be source ("out", "*.egg-info") are copied:
// what came with the copy is the project's own.
export const COPY_NEVER_SOURCE = ['node_modules', 'target', 'dist', 'build', '.next', '__pycache__',
  '.venv', 'venv', '.gradle', '.cache', '.nuxt', '.svelte-kit', '.turbo', '.parcel-cache', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.tox', '.eggs'];
export const COPY_EXCLUDE = new Set(['.git', '.crundi', '.crundi-jobs', ...COPY_NEVER_SOURCE]);
/** Is this path inside a folder the copy never carries? What is there on the PC is the PC's: never sent, never removed. */
export const copyExcluded = (rel) => String(rel).split('/').some(p => COPY_EXCLUDE.has(p));
const FINISHED = new Set(['done', 'failed', 'cancelled', 'refused', 'lost', 'error']);

const BUNDLE_NOTE = 'Commits GitHub does not have yet were sent from the server.';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

export function git(args, cwd, { maxBuffer = 64 * 1024 * 1024, encoding = 'utf8' } = {}) {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, maxBuffer, encoding, timeout: 120_000, windowsHide: true }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: stdout, err: String(stderr || (err && err.message) || '') });
    });
  });
}

// How many of the commits a PC says it has are looked at for one bundle.
const MAX_HAVES = 128;
const SHA = /^[0-9a-f]{40}$/;

/** Which of these commits this repository has, in the order given (one git process). */
function knownCommits(root, shas) {
  if (!shas.length) return Promise.resolve([]);
  return new Promise((resolve) => {
    let out = '';
    let child;
    try { child = spawn('git', ['cat-file', '--batch-check'], { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }); }
    catch { resolve([]); return; }
    child.stdout.on('data', (b) => { out += b; });
    child.on('error', () => resolve([]));
    child.on('close', () => {
      const have = new Set();
      for (const line of out.split('\n')) { const m = /^([0-9a-f]{40}) commit /.exec(line); if (m) have.add(m[1]); }
      resolve(shas.filter(x => have.has(x)));
    });
    child.stdin.on('error', () => { /* git went away; close says the rest */ });
    child.stdin.end(shas.join('\n') + '\n');
  });
}

/**
 * What a PC asked for with job.need / chat.need { kind:"bundle" }: the commits
 * it says it has (`have`, the one an older worker sends, and `haves`, the tips
 * of everything in its clone), and whether it wants the whole history
 * (`full`, asked after a bundle did not give it the commit). A bare string is
 * `have`.
 */
export function bundleNeed(m) {
  const o = typeof m === 'string' ? { have: m } : (m && typeof m === 'object' ? m : {});
  const seen = new Set();
  for (const x of [o.have, ...(Array.isArray(o.haves) ? o.haves : [])]) {
    if (typeof x === 'string' && SHA.test(x)) seen.add(x);
    if (seen.size >= MAX_HAVES) break;
  }
  return { haves: [...seen], full: o.full === true };
}

/**
 * Make the git bundle that gives a PC `commit`, in `file`.
 *
 * It holds the commit itself and everything under it that the PC lacks,
 * judged ONLY by what the PC said it has (and this repository has too). With
 * nothing known, or `full`, that is the whole history up to the commit.
 *
 * It used to leave out everything on this server's origin/* instead ("the PC
 * cloned from GitHub, so it has that"). A PC's clone is older than that: it
 * fetches only the one branch it is asked for, so whatever reached GitHub since
 * it cloned is NOT there. git then refuses the whole bundle ("Repository lacks
 * these prerequisite commits") and the step fails. It also bundled the branch
 * (or HEAD) rather than the commit, so a branch that had moved, or a HEAD on
 * another branch, gave a valid bundle without the commit in it.
 *
 * `git` is { branch, commit }. The bundled ref is the branch when it points at
 * the commit (the PC then keeps it as refs/crundi-bundle/heads/<branch>), else
 * a temporary ref made for the bundle and deleted again.
 * Returns { ok, error, commit, ref, excluded: [sha], full }.
 */
export async function makeBundle(root, gitInfo, need, file) {
  const branch = gitInfo && typeof gitInfo.branch === 'string' && !gitInfo.branch.startsWith('-') ? gitInfo.branch : '';
  const branchRef = branch ? `refs/heads/${branch}` : 'HEAD';
  const tipOf = async (ref) => (await git(['rev-parse', '--verify', '-q', `${ref}^{commit}`], root)).out.trim();
  const asked = gitInfo && SHA.test(String(gitInfo.commit || '')) ? gitInfo.commit : '';
  const commit = asked || await tipOf(branchRef);
  if (!SHA.test(commit) || !(await git(['cat-file', '-e', `${commit}^{commit}`], root)).ok) {
    // Name what was asked for: a commit by its short sha, a branch in full.
    const what = asked ? `Commit ${asked.slice(0, 12)} is not` : branch ? `Branch ${branch} is not` : 'HEAD has no commit';
    return { ok: false, error: `${what} in the repository on the server.`, commit, ref: '', excluded: [], full: false };
  }
  const { haves, full } = bundleNeed(need);
  let ref = branch && (await tipOf(branchRef)) === commit ? branchRef : '';
  let tmpRef = '';
  try {
    if (!ref) {
      tmpRef = `refs/crundi-tmp/bundle-${randomBytes(6).toString('hex')}`;
      const u = await git(['update-ref', tmpRef, commit], root);
      if (!u.ok) return { ok: false, error: `Could not name commit ${commit.slice(0, 12)} for a bundle: ${u.err.slice(0, 300)}`, commit, ref: '', excluded: [], full };
      ref = tmpRef;
    }
    const excluded = full ? [] : (await knownCommits(root, haves)).filter(x => x !== commit);
    let r = await git(['bundle', 'create', file, ref, ...excluded.map(x => `^${x}`)], root);
    // Nothing left after the exclusions (the PC named a commit above this
    // one): the whole history then, which is never wrong.
    if (!r.ok && excluded.length) {
      r = await git(['bundle', 'create', file, ref], root);
      if (r.ok) return { ok: true, error: '', commit, ref, excluded: [], full: true };
    }
    if (!r.ok) return { ok: false, error: r.err.slice(0, 300), commit, ref, excluded, full };
    return { ok: true, error: '', commit, ref, excluded, full: full || !excluded.length };
  } finally {
    if (tmpRef) await git(['update-ref', '-d', tmpRef], root);
  }
}

/** A GitHub SSH remote as https (the PC signs in with its own GitHub access, gh's https by default). */
export function httpsRemote(url) {
  const u = String(url || '').trim();
  let m = /^git@github\.com:(.+?)(\.git)?$/.exec(u);
  if (m) return `https://github.com/${m[1]}.git`;
  m = /^ssh:\/\/git@github\.com\/(.+?)(\.git)?$/.exec(u);
  if (m) return `https://github.com/${m[1]}.git`;
  return u;
}

/** Lines of a .crundiignore: a name matches anywhere, a path with "/" matches from the top. */
function ignoreOf(root) {
  let lines = [];
  try { lines = readFileSync(join(root, '.crundiignore'), 'utf8').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')); } catch { /* none */ }
  return (rel) => {
    const parts = rel.split('/');
    if (parts.some(p => COPY_EXCLUDE.has(p))) return true;
    for (const l of lines) {
      const pat = l.replace(/\/+$/, '');
      if (pat.includes('/')) { const p = pat.replace(/^\/+/, ''); if (rel === p || rel.startsWith(p + '/')) return true; }
      else if (parts.includes(pat)) return true;
    }
    return false;
  };
}

/** The project's files for a copy: git's view when it is a repository, else a walk. */
/**
 * The files of a project that go to a PC. `skipped` (optional) receives
 * { path, reason } for folders that could not be listed (a folder only root
 * may read, in a Docker volume): what is in them is not in the list.
 */
export async function projectFiles(root, skipped = null) {
  const ign = ignoreOf(root);
  const g = await git(['ls-files', '-co', '--exclude-standard', '-z'], root);
  let list;
  if (g.ok) {
    list = g.out.split('\0').filter(Boolean);
    // git lists what it can and warns about the rest.
    if (skipped) for (const m of g.err.matchAll(/could not open directory '([^'\n]+)': ([^\n]+)/g)) {
      skipped.push({ path: m[1].replace(/\/+$/, '') + '/', reason: /permission denied/i.test(m[2]) ? 'permission denied' : m[2].trim().toLowerCase().slice(0, 80) });
    }
  } else {
    list = [];
    const walk = (dir) => {
      let names = [];
      try { names = readdirSync(join(root, dir)); } catch (err) {
        // The project's own folder: there is no copy to make, and an empty
        // one must not pass for it.
        if (!dir) throw new Error(`the project folder ${root} cannot be read (${fileProblem(err)})`);
        if (skipped) skipped.push({ path: `${dir}/`, reason: fileProblem(err) });
        return;
      }
      for (const n of names) {
        const rel = dir ? `${dir}/${n}` : n;
        if (ign(rel)) continue;
        let st; try { st = lstatSync(join(root, rel)); } catch { continue; }
        if (st.isDirectory()) walk(rel); else if (st.isFile() || st.isSymbolicLink()) list.push(rel);
        if (list.length > 200_000) return;
      }
    };
    walk('');
  }
  return list.map(p => p.split(sep).join('/')).filter(p => !ign(p) && !p.startsWith('../'));
}

const count = (n) => Math.max(0, Math.round(n)).toLocaleString('en-US');

/** "120 of 297 MB" (KB for a small copy). */
export function sizePair(done, total) {
  const MB = 1024 * 1024;
  if (total >= 10 * MB) return `${count(Math.min(done, total) / MB)} of ${count(total / MB)} MB`;
  if (total >= MB) return `${(Math.min(done, total) / MB).toFixed(1)} of ${(total / MB).toFixed(1)} MB`;
  return `${count(Math.min(done, total) / 1024)} of ${count(Math.max(total, 1) / 1024)} KB`;
}

/**
 * What a copy to a PC is doing, as one line: p is { phase: 'checking' |
 * 'sending', files, totalFiles, bytes, totalBytes }.
 */
export function copyProgressText(p, pc = 'the PC') {
  if (!p) return '';
  if (p.phase === 'checking') return `Comparing the project with the copy on ${pc}: ${count(p.files)} of ${count(p.totalFiles)} files`;
  return `Copying the project to ${pc}: ${count(p.files)} of ${count(p.totalFiles)} files, ${sizePair(p.bytes, p.totalBytes)}`;
}

/**
 * The files a copy left out, as one line naming each and why:
 * "Not copied to <PC>: a/b.toml (permission denied), c.sock (not a regular file) and 3 more."
 */
export function notCopiedText(skipped, pc = 'the PC', max = 10) {
  const list = Array.isArray(skipped) ? skipped : [];
  if (!list.length) return '';
  const named = list.slice(0, max).map(x => `${x.path} (${x.reason})`).join(', ');
  const more = list.length - Math.min(list.length, max);
  return `Not copied to ${pc}: ${named}${more > 0 ? ` and ${count(more)} more` : ''}.`;
}

export function createJobs({
  dataDir, now = () => Date.now(), sendTo, bufferedOf = () => 0, workerOf = () => null, candidates, changed = () => {}, log = () => {}, onJob = () => {},
  // A copy says how far it is about once a second, and while the server is
  // still comparing files (nothing to send yet) an empty piece goes out this
  // often, so a PC's 10-minute wait for the server does not run out on a big
  // project. Tests make both short.
  copyProgressMs = 1000, copyKeepaliveMs = 20_000,
}) {
  const DIR = join(dataDir, 'workers');
  const LOGS = join(DIR, 'jobs');
  const ARTS = join(DIR, 'artifacts');
  const FILE = join(DIR, 'jobs.json');
  try { mkdirSync(LOGS, { recursive: true }); mkdirSync(ARTS, { recursive: true }); } catch { /* reported on use */ }

  let jobs = [];
  try { jobs = JSON.parse(readFileSync(FILE, 'utf8')).jobs || []; } catch { /* first run */ }
  // A restart forgets nothing it wrote; jobs that were live are now unknown.
  for (const j of jobs) if (!FINISHED.has(j.state)) { j.state = 'lost'; j.error = j.error || 'The server restarted while it ran.'; }
  const byId = new Map(jobs.map(j => [j.id, j]));
  const waiters = new Map();     // job -> [resolve]
  const live = new Map();        // job -> { artFd?, artTmp, lostTimer }
  const hashCache = new Map();   // abs path -> { size, mtimeMs, hash }
  // Per PC and project: the files the last copy had. Only those may be removed
  // on the PC; anything else there (what a build made) is the PC's and stays.
  const COPIES = join(DIR, 'copies.json');
  let copies = {};
  try { copies = JSON.parse(readFileSync(COPIES, 'utf8')) || {}; } catch { /* first run */ }
  function saveCopies() { try { writeFileSync(`${COPIES}.tmp`, JSON.stringify(copies), { mode: 0o600 }); renameSync(`${COPIES}.tmp`, COPIES); } catch { /* disk */ } }

  let saveTimer = null;
  function save() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try {
        if (jobs.length > KEEP_JOBS) {
          for (const j of jobs.splice(0, jobs.length - KEEP_JOBS)) { byId.delete(j.id); try { unlinkSync(logPath(j.id)); } catch { /* gone */ } }
        }
        writeFileSync(`${FILE}.tmp`, JSON.stringify({ jobs }, null, 1), { mode: 0o600 });
        renameSync(`${FILE}.tmp`, FILE);
      } catch (err) { log(`[workers] jobs save failed: ${err.message}`); }
    }, 500);
    saveTimer.unref?.();
  }
  const logPath = (id) => join(LOGS, `${id}.log`);
  const iso = () => new Date(now()).toISOString();

  // Old artifacts go after a week.
  function sweepArtifacts() {
    const cut = now() - ARTIFACT_DAYS * 86400e3;
    try { for (const f of readdirSync(ARTS)) { const p = join(ARTS, f); try { if (statSync(p).mtimeMs < cut) unlinkSync(p); } catch { /* gone */ } } } catch { /* none */ }
    for (const j of jobs) if (j.artifact && !existsSync(j.artifact.path)) j.artifact.expired = true;
  }
  const sweepTimer = setInterval(sweepArtifacts, 6 * 3600e3); sweepTimer.unref?.();
  sweepArtifacts();

  function settle(j) {
    const ws = waiters.get(j.id) || [];
    waiters.delete(j.id);
    for (const r of ws) r();
    const l = live.get(j.id);
    if (l && l.lostTimer) clearTimeout(l.lostTimer);
    if (l && l.artFd != null) { try { closeSync(l.artFd); } catch { /* closed */ } }
    live.delete(j.id);
    save(); changed();
    try { onJob(j.id, true); } catch { /* a listener */ }
  }
  function finish(j, state, extra = {}) {
    if (FINISHED.has(j.state)) return;
    Object.assign(j, extra, { state, endedAt: iso() });
    settle(j);
  }

  /** Pick the PC: a named one, else the first that is free and has every label. */
  function pick({ worker, labels = [] }) {
    const want = String(worker || '').trim().toLowerCase();
    const list = candidates();
    const busy = new Set(jobs.filter(j => !FINISHED.has(j.state)).map(j => j.workerId));
    if (want) {
      const w = list.find(x => x.id.toLowerCase() === want || x.name.toLowerCase() === want);
      if (!w) return { error: `No worker "${worker}". Workers: ${list.map(x => x.name).join(', ') || 'none'}.` };
      if (!w.online) return { error: `${w.name} is offline (last seen ${w.lastSeenAt || 'never'}).` };
      if (!w.jobs) return { error: `${w.name} runs an older worker without commands. Update it on that PC.` };
      if (!w.allowCommands) return { error: `${w.name} does not allow commands (its switch in the Workers tab).` };
      if (w.paused) return { error: `${w.name} is paused.` };
      if (w.inUse) return { error: `${w.name} is in use: it takes jobs only when its owner is away (its setting in the Workers tab).` };
      if (w.onBattery) return { error: `${w.name} is on battery: it takes jobs only when plugged in (its setting in the Workers tab).` };
      if (busy.has(w.id)) return { error: `${w.name} is running another job. Wait for it (worker_job) or pick another PC.` };
      return { w };
    }
    const need = (labels || []).map(l => String(l).toLowerCase());
    const fit = list.filter(x => need.every(l => x.labels.includes(l)));
    const ok = fit.find(x => x.online && x.jobs && x.allowCommands && !x.paused && !x.inUse && !x.onBattery && !busy.has(x.id));
    if (ok) return { w: ok };
    if (!list.length) return { error: 'No PCs are joined as workers. Add one in the Workers tab.' };
    if (!fit.length) return { error: `No worker has every label ${need.join(', ')}.` };
    const why = fit.map(x => `${x.name}: ${!x.online ? 'offline' : !x.jobs ? 'older worker' : !x.allowCommands ? 'commands off' : x.paused ? 'paused' : x.inUse ? 'in use (only when away)' : x.onBattery ? 'on battery' : 'busy'}`).join('; ');
    return { error: `No worker is free right now (${why}).` };
  }

  /** Start a job. Returns { ok, job } or { ok:false, error }. */
  async function run({ alias, projectPath, command, worker, labels, source, branch, cwd, artifacts, env, timeoutMinutes, chatId }) {
    const cmd = String(command || '').trim();
    if (!cmd) return { ok: false, error: 'No command given.' };
    if (!projectPath) return { ok: false, error: 'This chat has no project folder to send.' };
    const p = pick({ worker, labels: Array.isArray(labels) ? labels : (labels ? String(labels).split(/[\s,]+/).filter(Boolean) : []) });
    if (p.error) return { ok: false, error: p.error };
    const notes = [];
    let src = ['git', 'copy', 'none'].includes(source) ? source : '';
    let gitInfo = null;
    const isRepo = (await git(['rev-parse', '--is-inside-work-tree'], projectPath)).ok;
    if (src !== 'copy' && src !== 'none' && isRepo) {
      const url = httpsRemote((await git(['remote', 'get-url', 'origin'], projectPath)).out.trim());
      const br = String(branch || '').trim() || (await git(['rev-parse', '--abbrev-ref', 'HEAD'], projectPath)).out.trim();
      const commit = (await git(['rev-parse', `${br}^{commit}`], projectPath)).out.trim();
      if (url && /^https?:\/\//.test(url) && /^[0-9a-f]{40}$/.test(commit)) {
        gitInfo = { url, branch: br, commit };
        src = 'git';
        // Uncommitted changes matter only when they are on the branch being built.
        const current = (await git(['rev-parse', '--abbrev-ref', 'HEAD'], projectPath)).out.trim();
        const dirty = current === br ? (await git(['status', '--porcelain', '--untracked-files=no'], projectPath)).out.trim() : '';
        if (dirty) notes.push('The project has uncommitted changes on the server; they are not in a git job (commit them, or use source "copy").');
      } else if (src === 'git') return { ok: false, error: url ? `Branch "${br}" was not found.` : 'The project has no https/GitHub remote; use source "copy".' };
    }
    if (!src) src = 'copy';
    if (src === 'git' && !gitInfo) return { ok: false, error: 'The project is not a git repository; use source "copy".' };
    const relCwd = String(cwd || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (relCwd.split('/').includes('..')) return { ok: false, error: 'cwd must stay inside the project.' };
    const id = 'j' + randomBytes(6).toString('hex');
    const j = {
      id, workerId: p.w.id, workerName: p.w.name, project: str(alias, 120), command: cmd.slice(0, 8000), source: src,
      git: gitInfo, cwd: relCwd, artifacts: (Array.isArray(artifacts) ? artifacts : artifacts ? [artifacts] : []).map(String).slice(0, 50),
      timeoutSec: Math.max(60, Math.min(24 * 3600, Math.round((Number(timeoutMinutes) || 120) * 60))),
      state: 'starting', phase: '', detail: '', createdAt: iso(), startedAt: null, endedAt: null,
      exitCode: null, durationMs: null, timedOut: false, cancelled: false, logBytes: 0, artifact: null, notes, error: '', chatId: str(chatId, 80),
    };
    writeFileSync(logPath(id), '', { mode: 0o600 });
    jobs.push(j); byId.set(id, j);
    live.set(id, { projectPath, artTmp: '' });
    const sent = sendTo(p.w.id, {
      type: 'job.start', job: id, project: j.project || 'project', command: j.command, source: src,
      ...(gitInfo ? { git: gitInfo } : {}), ...(relCwd ? { cwd: relCwd } : {}),
      ...(env && typeof env === 'object' ? { env: Object.fromEntries(Object.entries(env).filter(([k, v]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && typeof v === 'string').slice(0, 50)) } : {}),
      timeoutSec: j.timeoutSec, artifacts: j.artifacts, lowPriority: true,
    });
    if (!sent) { finish(j, 'error', { error: 'Could not reach the PC.' }); return { ok: false, error: 'Could not reach the PC.' }; }
    save(); changed();
    // Wait briefly for accepted / refused, so a refusal is the answer.
    const t0 = now();
    while (j.state === 'starting' && now() - t0 < 15_000) await sleep(50);
    if (j.state === 'refused') return { ok: false, job: id, error: j.error || 'The PC refused the job.' };
    return { ok: true, job: id, worker: p.w.name, source: src, notes };
  }

  // ── Streaming to the PC ──
  // idKey: 'job' for a job; 'chat' when a chat's folder is being prepared
  // (src/workers-chats.js uses serveSource below).

  /**
   * One stream of `<type>` pieces to a PC: out(buf) queues bytes and sends
   * full pieces, end(extra) sends the last one, keepalive() an empty piece
   * when nothing has gone out for a while (every worker takes an empty piece
   * for what it is: no bytes, the wait starts again), fail(why) the last
   * piece with `error` in place of the rest. `onWait` is called while it
   * waits for a slow link to take what is queued.
   */
  function chunker(workerId, type, id, idKey = 'job', onWait = null) {
    let buf = [], size = 0, seq = 0, sentAt = now(), bytes = 0;
    const piece = async (data, last, extra = {}) => {
      // A slow link: wait for it, and let the caller say so meanwhile (onWait).
      while (bufferedOf(workerId) > HIGH_WATER) { await sleep(20); if (onWait) onWait(); }
      if (!sendTo(workerId, { type, [idKey]: id, seq: seq++, b64: data.toString('base64'), last, ...extra })) throw new Error('The PC disconnected.');
      sentAt = now();
    };
    return {
      /** Bytes that have left for the PC (not those still waiting on a slow link). */
      get bytes() { return Math.max(0, bytes - size - bufferedOf(workerId)); },
      async out(b) {
        buf.push(b); size += b.length; bytes += b.length;
        while (size >= CHUNK) {
          const all = Buffer.concat(buf);
          buf = [all.subarray(CHUNK)]; size = all.length - CHUNK;
          await piece(all.subarray(0, CHUNK), false);
        }
      },
      async keepalive(every) { if (now() - sentAt >= every) await piece(Buffer.alloc(0), false); },
      async end(extra = {}) { const data = Buffer.concat(buf); buf = []; size = 0; await piece(data, true, extra); },
      /** Not awaited, never throws: the PC may be the thing that is gone. */
      fail(why) { try { sendTo(workerId, { type, [idKey]: id, seq: seq++, b64: '', last: true, error: String(why).slice(0, 600) }); } catch { /* gone */ } },
    };
  }

  /** Does this PC's worker take a last piece with `error` (and `skipped`)? Older ones would unpack what came and call it complete. */
  const takesErrors = (workerId) => { const w = workerOf(workerId); return !!(w && Array.isArray(w.caps) && w.caps.includes('source-errors')); };
  const pcName = (workerId) => { const w = workerOf(workerId); return (w && w.name) || 'the PC'; };

  /**
   * The code could not be sent (a bundle that cannot be made, a copy that
   * broke off): end it NOW, with the reason. The PC used to hear nothing and
   * sat out its 10-minute wait, to report a timeout that named nothing.
   *
   * A worker that knows `error` is told with a last piece carrying it. An
   * older one ignores that field and would take a broken stream for a whole
   * one, so it is stopped instead (job.cancel; for a chat, the chat's own
   * `stop`). Either way the job, or the chat being started, ends here and now
   * with `why`; it does not wait for the PC to say so.
   */
  function failSource(j, as, stream, why) {
    log(`[workers] ${as ? 'chat' : 'job'} ${j.id}: ${why}`);
    if (takesErrors(j.workerId)) stream.fail(why);
    else if (as) { try { as.stop?.(); } catch { /* gone */ } }
    else sendTo(j.workerId, { type: 'job.cancel', job: j.id });
    if (as) { try { as.fail?.(why); } catch (err) { log(`[workers] chat ${j.id}: ${err.message}`); } }
    else finish(j, 'error', { error: why });
  }

  // `need`: what the PC asked with (bundleNeed above; a bare `have` string too).
  // `as` (a chat's folder, not a job): { root, type, idKey, fail, stop } and no job to fail.
  async function serveBundle(j, need, as = null) {
    const root = as ? as.root : live.get(j.id)?.projectPath;
    if (!root) return;
    const tmp = join(tmpdir(), `crundi-bundle-${j.id}-${randomBytes(3).toString('hex')}.bundle`);
    const stream = chunker(j.workerId, as ? as.type : 'job.bundle', j.id, as ? as.idKey : 'job');
    try {
      const r = await makeBundle(root, j.git, need, tmp);
      if (!r.ok) { failSource(j, as, stream, `Could not make a git bundle: ${r.error}`); return; }
      for await (const b of createReadStream(tmp, { highWaterMark: 256 * 1024 })) await stream.out(b);
      await stream.end();
      if (j.notes && !j.notes.includes(BUNDLE_NOTE)) j.notes.push(BUNDLE_NOTE);
    } catch (err) { failSource(j, as, stream, `Could not send the commits to ${pcName(j.workerId)}: ${err.message}`); }
    finally { try { unlinkSync(tmp); } catch { /* gone */ } }
  }

  async function hashOf(abs, st) {
    const c = hashCache.get(abs);
    if (c && c.size === st.size && c.mtimeMs === st.mtimeMs) return c.hash;
    let hash;
    if (st.isSymbolicLink()) hash = createHash('sha256').update('link:' + readlinkSync(abs)).digest('hex');
    else {
      const h = createHash('sha256');
      for await (const b of createReadStream(abs, { highWaterMark: 1024 * 1024 })) h.update(b);
      hash = h.digest('hex');
    }
    hashCache.set(abs, { size: st.size, mtimeMs: st.mtimeMs, hash });
    return hash;
  }

  /**
   * Send a PC the project as a copy: what is new or changed against `theirs`
   * (its manifest), as a tar, plus the paths to remove.
   *
   * A file this server cannot read, or that is gone by the time it is read,
   * is left out and named afterwards (a chat line, a job's note); the copy
   * carries on, and the file is tried again next time. A copy that cannot
   * finish at all ends the job or chat at once (failSource). While it runs it
   * says how far it is, and keeps the PC's wait from running out.
   */
  async function serveCopy(j, theirs, as = null) {
    const root = as ? as.root : live.get(j.id)?.projectPath;
    if (!root) return;
    const pc = pcName(j.workerId);
    // What to say while the link is slow: set once the sending starts.
    let waiting = null;
    const stream = chunker(j.workerId, as ? as.type : 'job.files', j.id, as ? as.idKey : 'job', () => { if (waiting) waiting(); });
    // How far it is: at most once per copyProgressMs, and nothing at all for a
    // copy that is over before the first of those is due.
    let saidAt = now(), said = false;
    const say = (p) => {
      if (now() - saidAt < copyProgressMs) return;
      saidAt = now(); said = true;
      if (as) { try { as.progress?.(p); } catch { /* a listener */ } }
      else if (!FINISHED.has(j.state)) { j.detail = copyProgressText(p, pc); changed(); }
    };
    try {
      const skipped = [];
      const files = await projectFiles(root, skipped);
      const mine = new Set(files);
      const send = [];
      let bytes = 0, checked = 0;
      for (const rel of files) {
        checked++;
        // Not there is nothing to say (git lists a tracked file that was
        // deleted from the folder); a file that cannot even be looked at is.
        let st; try { st = lstatSync(join(root, rel)); } catch (err) { if (err.code !== 'ENOENT' && err.code !== 'ENOTDIR') skipped.push({ path: rel, reason: fileProblem(err) }); continue; }
        const t = theirs && theirs[rel];
        const size = st.isSymbolicLink() ? 0 : st.size;
        let same = false;
        if (Array.isArray(t) && t[0] === size) {
          // Only a file the PC already has at this size is read here, to compare.
          try { same = t[1] === await hashOf(join(root, rel), st); }
          catch (err) { skipped.push({ path: rel, reason: fileProblem(err) }); continue; }
          say({ phase: 'checking', files: checked, totalFiles: files.length, bytes: 0, totalBytes: 0 });
          await stream.keepalive(copyKeepaliveMs);
        }
        if (!same) { send.push(rel); bytes += size; }
      }
      const ck = `${j.workerId}:${j.project}`;
      const before = new Set(copies[ck] || []);
      // What the PC has from the last copy and the project no longer has goes
      // there. Never a file inside a folder the copy does not carry (.venv,
      // .gradle ...): a PC that got one with an earlier copy, when such
      // folders were still sent, keeps it whole. It is its cache now.
      const removed = Object.keys(theirs || {}).filter(p => !mine.has(p) && before.has(p) && !copyExcluded(p)).slice(0, 100_000);
      let sentFiles = 0;
      const progress = () => say({ phase: 'sending', files: sentFiles, totalFiles: send.length, bytes: Math.min(stream.bytes, bytes), totalBytes: bytes });
      waiting = progress;
      const tar = await writeTar(root, send, async (b) => { await stream.out(b); progress(); }, { skipped, onFile: () => { sentFiles++; } });
      // Padded out after its header had gone: what the PC unpacked there is
      // not the file, so it removes it rather than keep a look-alike.
      for (const p of tar.damaged) if (!removed.includes(p)) removed.push(p);
      const toSend = new Set(send);
      j.copy = { files: files.length, sent: send.length - skipped.filter(x => toSend.has(x.path)).length, bytes, removed: removed.length, skipped: skipped.length };
      await stream.end({ removed, ...(skipped.length ? { skipped: skipped.slice(0, 200), skippedCount: skipped.length } : {}) });
      // Not what was skipped: the PC does not have it, so there is nothing of it to keep track of.
      const left = new Set(skipped.map(x => x.path));
      copies[ck] = left.size ? files.filter(f => !left.has(f)) : files; saveCopies();
      if (skipped.length) {
        const text = notCopiedText(skipped, pc);
        log(`[workers] ${as ? 'chat' : 'job'} ${j.id}: ${text}`);
        if (as) { try { as.skipped?.(skipped, text); } catch { /* a listener */ } }
        else if (j.notes && !j.notes.includes(text)) j.notes.push(text);
      }
    } catch (err) {
      failSource(j, as, stream, `Could not copy the project to ${pc}: ${err.message}`);
    } finally {
      if (said && as) { try { as.progress?.(null); } catch { /* a listener */ } }
      if (said && !as && /^(Copying|Comparing) the project/.test(j.detail || '')) j.detail = '';
    }
    if (!as) { save(); changed(); }
  }

  /**
   * A chat's folder on a PC, prepared like a job's (src/workers-chats.js):
   * `kind` 'bundle' (the PC's need message) or 'copy' (theirs, the PC's manifest). `c` is
   * { id, workerId, project, git, root }; answered with `type` chunks keyed by `idKey`.
   * The rest of the last argument is how the chat hears of it (see `as` below).
   */
  function serveSource(kind, c, arg, { type, idKey = 'chat', fail = null, stop = null, progress = null, skipped = null } = {}) {
    const j = { id: c.id, workerId: c.workerId, project: c.project, git: c.git || { branch: '' } };
    // fail(why): end the chat; stop(): tell an older worker to stop waiting;
    // progress(p | null) and skipped(list, text): for the chat to show.
    const as = { root: c.root, type, idKey, fail, stop, progress, skipped };
    return kind === 'bundle' ? serveBundle(j, arg, as) : serveCopy(j, arg || {}, as);
  }

  function appendLog(j, off, data) {
    if (typeof off !== 'number' || off > j.logBytes) {
      // A gap (we missed output): ask again from what we have.
      sendTo(j.workerId, { type: 'job.attach', job: j.id, from: j.logBytes });
      return;
    }
    const skip = j.logBytes - off;
    if (skip >= data.length) return;   // already have it
    const piece = skip ? data.subarray(skip) : data;
    try { appendFileSync(logPath(j.id), piece); } catch { /* disk */ }
    j.logBytes += piece.length;
  }

  function artifactChunk(j, m) {
    let l = live.get(j.id);
    if (!l) { l = { artTmp: '' }; live.set(j.id, l); }
    if (l.artFd == null) {
      if (m.seq !== 0) return;
      l.artTmp = join(ARTS, `${j.id}.tar.gz.part`);
      l.artFd = openSync(l.artTmp, 'w', 0o600);
      l.artSeq = 0;
    }
    if (m.seq !== l.artSeq) return;   // out of order: drop (the PC resends whole on reattach)
    l.artSeq++;
    const b = Buffer.from(String(m.b64 || ''), 'base64');
    if (b.length) { try { writeFileSync(l.artFd, b); } catch { /* disk */ } }
    if (m.last) {
      try { closeSync(l.artFd); } catch { /* closed */ }
      l.artFd = null;
      const final = join(ARTS, `${j.id}.tar.gz`);
      if (Number(m.count) > 0) { try { renameSync(l.artTmp, final); j.artifact = { path: final, bytes: statSync(final).size, count: Number(m.count) }; } catch { /* disk */ } }
      else { try { unlinkSync(l.artTmp); } catch { /* gone */ } j.artifact = { path: '', bytes: 0, count: 0 }; if (j.artifacts.length) j.notes.push('No files matched the artifact patterns.'); }
      save(); changed();
    }
  }

  /** Every job.* message from a PC. */
  function onMessage(w, m) {
    const j = byId.get(String(m.job || ''));
    if (!j || j.workerId !== w.id) return;
    handle(j, m);
    if (!FINISHED.has(j.state)) { try { onJob(j.id, false); } catch { /* a listener */ } }
  }
  function handle(j, m) {
    switch (m.type) {
      case 'job.accepted': if (j.state === 'starting') { j.state = 'preparing'; j.startedAt = iso(); save(); changed(); } return;
      case 'job.refused': finish(j, 'refused', { error: str(m.error, 400) || 'The PC refused the job.' }); return;
      case 'job.status': {
        const ph = ['preparing', 'running', 'collecting'].includes(m.phase) ? m.phase : '';
        if (ph && !FINISHED.has(j.state)) j.state = ph;
        j.phase = ph; j.detail = str(m.detail, 300);
        if (ph === 'running' && !j.runningAt) j.runningAt = iso();
        save(); changed(); return;
      }
      case 'job.need': if (m.kind === 'bundle' && j.git) serveBundle(j, m); return;
      case 'job.manifest': serveCopy(j, m.files && typeof m.files === 'object' ? m.files : {}); return;
      case 'job.out': if (typeof m.b64 === 'string') { appendLog(j, m.off, Buffer.from(m.b64, 'base64')); changed(); } return;
      case 'job.exit':
        Object.assign(j, { exitCode: typeof m.code === 'number' ? m.code : null, durationMs: typeof m.durationMs === 'number' ? m.durationMs : null, timedOut: !!m.timedOut, cancelled: !!m.cancelled || j.cancelled });
        // Failed before the command ran (the clone, the copy, a bad cwd): the PC says why.
        // (Not for a job the server already ended with its own reason.)
        if (m.error && !FINISHED.has(j.state)) j.error = str(m.error, 600);
        if (!FINISHED.has(j.state)) j.state = 'collecting';
        save(); changed(); return;
      case 'job.artifact': artifactChunk(j, m); return;
      case 'job.done':
        if (m.unknown) { finish(j, 'lost', { error: 'The PC no longer had this job.' }); return; }
        finish(j, j.cancelled ? 'cancelled' : j.exitCode === 0 && !j.timedOut ? 'done' : 'failed'); return;
      default: return;
    }
  }

  /** A PC (re)connected: carry on its jobs from where the server stopped. */
  function onHello(w, list) {
    const known = new Set();
    for (const x of Array.isArray(list) ? list : []) {
      const j = byId.get(String(x?.job || ''));
      if (!j || j.workerId !== w.id) continue;
      known.add(j.id);
      if (j.state === 'lost') { j.state = x.state === 'finished' ? 'collecting' : 'running'; j.error = ''; }
      if (FINISHED.has(j.state)) {
        // Over here, still going there: the server ended it while the PC was
        // away (a copy that broke off when the link dropped) and now takes
        // the PC for free, but the PC would refuse the next job as "already
        // running one". Tell it to stop. (Not a job it has finished too.)
        if (x.state !== 'finished') sendTo(w.id, { type: 'job.cancel', job: j.id });
        continue;
      }
      const l = live.get(j.id);
      if (l && l.lostTimer) { clearTimeout(l.lostTimer); l.lostTimer = null; }
      j.offline = false;
      sendTo(w.id, { type: 'job.attach', job: j.id, from: j.logBytes });
    }
    // Jobs it no longer knows ended without us.
    for (const j of jobs) {
      if (j.workerId === w.id && !FINISHED.has(j.state) && j.state !== 'starting' && !known.has(j.id) && j.offline) finish(j, 'lost', { error: 'The PC no longer had this job when it came back.' });
    }
    save(); changed();
  }

  /** A PC's link dropped: its jobs carry on there; lost if it stays away. */
  function onDrop(workerId) {
    for (const j of jobs) {
      if (j.workerId !== workerId || FINISHED.has(j.state)) continue;
      j.offline = true;
      let l = live.get(j.id); if (!l) { l = {}; live.set(j.id, l); }
      if (l.lostTimer) clearTimeout(l.lostTimer);
      l.lostTimer = setTimeout(() => finish(j, 'lost', { error: 'The PC was away for more than 30 minutes.' }), LOST_AFTER_MS);
      l.lostTimer.unref?.();
    }
    changed();
  }

  function tail(id, bytes = 4096) {
    const j = byId.get(id);
    if (!j) return '';
    const n = Math.max(0, Math.min(j.logBytes, Math.min(1024 * 1024, bytes)));
    if (!n) return '';
    const fd = openSync(logPath(id), 'r');
    try { const b = Buffer.alloc(n); readSync(fd, b, 0, n, j.logBytes - n); return b.toString('utf8'); }
    finally { closeSync(fd); }
  }

  function view(j, tailBytes = 0) {
    if (!j) return null;
    const out = {
      job: j.id, worker: j.workerName, workerId: j.workerId, project: j.project, command: j.command, source: j.source,
      branch: j.git?.branch || null, commit: j.git?.commit?.slice(0, 12) || null, cwd: j.cwd || '',
      state: j.state, running: !FINISHED.has(j.state), phase: j.phase, detail: j.detail, offline: !!j.offline,
      exitCode: j.exitCode, durationMs: j.durationMs, timedOut: j.timedOut, cancelled: j.cancelled,
      createdAt: j.createdAt, startedAt: j.startedAt, endedAt: j.endedAt, logBytes: j.logBytes, log: logPath(j.id),
      artifacts: j.artifact && j.artifact.count ? { path: j.artifact.path, bytes: j.artifact.bytes, count: j.artifact.count, expired: !!j.artifact.expired } : null,
      copy: j.copy || null, notes: j.notes || [], error: j.error || '',
    };
    if (tailBytes) out.tail = tail(j.id, tailBytes);
    return out;
  }

  /** Wait until the job ends or `ms` passes. */
  function wait(id, ms) {
    const j = byId.get(id);
    if (!j || FINISHED.has(j.state)) return Promise.resolve();
    return new Promise((resolve) => {
      const t = setTimeout(done, ms); t.unref?.();
      function done() { clearTimeout(t); const a = waiters.get(id) || []; const i = a.indexOf(done); if (i >= 0) a.splice(i, 1); resolve(); }
      const a = waiters.get(id) || []; a.push(done); waiters.set(id, a);
    });
  }

  function cancel(id) {
    const j = byId.get(id);
    if (!j) return { ok: false, error: 'No such job.' };
    if (FINISHED.has(j.state)) return { ok: true, job: view(j) };
    j.cancelled = true;
    if (!sendTo(j.workerId, { type: 'job.cancel', job: id })) finish(j, 'cancelled', { error: 'Cancelled while the PC was away.' });
    save(); changed();
    return { ok: true, job: view(j) };
  }

  const list = ({ workerId, limit = 30 } = {}) => jobs.filter(j => !workerId || j.workerId === workerId).slice(-limit).reverse().map(j => view(j));
  const busyWorkers = () => new Set(jobs.filter(j => !FINISHED.has(j.state)).map(j => j.workerId));

  function dispose() { clearInterval(sweepTimer); for (const l of live.values()) if (l.lostTimer) clearTimeout(l.lostTimer); if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; try { writeFileSync(FILE, JSON.stringify({ jobs }, null, 1)); } catch { /* fine */ } } }

  /** The copy of a project on a PC was removed there (a storage cleanup): nothing of it is on record any more. */
  function forgetCopy(workerId, project) {
    const ck = `${workerId}:${project}`;
    if (!(ck in copies)) return false;
    delete copies[ck]; saveCopies();
    return true;
  }
  return { run, serveSource, onMessage, onHello, onDrop, view: (id, t) => view(byId.get(id), t), wait, cancel, list, tail, busyWorkers, dispose, get: (id) => byId.get(id) || null, FINISHED, forgetCopy, copiedTo: (workerId, project) => (copies[`${workerId}:${project}`] || []).length,
    /** The projects this server has a record of having copied to that PC. */
    copiesOn: (workerId) => Object.keys(copies).filter(k => k.startsWith(`${workerId}:`)).map(k => k.slice(String(workerId).length + 1)) };
}
