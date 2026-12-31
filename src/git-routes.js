/**
 * git-routes.js — every /api/git/* route, on the git engine (src/git/).
 *
 * Build spec docs/build/redesign-7b.md section 3. Today's ten routes and
 * stageHunk answer as they always have (an older client sees no difference),
 * on the engine: asynchronous, inside the repository, `-z` names. The new
 * reads (repos, graph, refs, stash, compare, file history, blame, conflicts)
 * and one route for every act (`POST /api/git/do`) come beside them.
 *
 * Addressing (3.1): `project` (alias), `repo` (a repository's top inside the
 * project, by its path from the project's root; none is the root one) and
 * `worktree` (a folder `git worktree list` of that repository names). A
 * collaborator's project is already their worktree: `worktree` is refused for
 * them, and the graph, the stash and everything that moves or discards is
 * refused by src/access-policy.js before it gets here.
 *
 * Answers: { ok: true, … } or { ok: false, error, code, detail, … }, the
 * sentence from src/git/words.js and git's own words, scrubbed. A write that
 * worked carries the repository's new `rev`. Events, to the owner's pages:
 * `git` { project, repo, rev } 150 ms after the last write, and `git-op`
 * { project, repo, op } as an operation starts, moves and ends.
 */
import { realpathSync, existsSync, readFileSync, rmSync, statSync, lstatSync, readlinkSync, writeFileSync } from 'node:fs';
import { join, resolve as resolvePath, relative, sep, isAbsolute, basename, dirname } from 'node:path';
import { homedir } from 'node:os';
import { AsyncResource } from 'node:async_hooks';
import { createHash, randomBytes } from 'node:crypto';

import {
  git, GitError, topOf, repoPaths, checkPath, checkHash, checkRev, checkRefName, makeToken, parseCommits, COMMIT_FORMAT, withRepoLock, lockBusy, splitZ, isoDate, confineGit, confinedRequest, sandboxRequest, isConfinedDir, filteredFiles, gitPaths, gitAtLeast } from './git/run.js';
import { gitSandboxArgs } from './collab-sandbox.js';
import { findRepos, invalidate, worktreeOf } from './git/discover.js';
import { listWorktrees } from './git/worktrees.js';
import { worktreeRoots as allWorktreeRoots } from './worktree-roots.js';
import { repoState, status as fileStatus, rev as repoRev, currentOp, eachLimit, untrackedInWay, untrackedInWayOf } from './git/state.js';
import { graph as graphOf, refMap } from './git/graph.js';
import {
  branches as listBranches, remoteBranches, remotes as listRemotes, tags as listTags, createBranch, renameBranch,
  previewDeleteBranch, deleteBranch, onlyOn, keptElsewhere, setUpstream, createTag, previewDeleteTag, deleteTag, pushTag, checkout,
} from './git/refs.js';
import { previewMerge, merge } from './git/merge.js';
import { previewRebase, rebase, cherryPick, revert, previewReset, reset, commit, continueOp, skipOp, previewAbort, abortOp, resolvedFiles, previewAbortStash, abortStash, expectHead } from './git/ops.js';
import { stashList, stashSave, stashShow, stashApply, stashPop, previewDropStash, stashDrop, stashBranch } from './git/stash.js';
import { stashPart } from './git/stash-parts.js';
import { fetch, pull, previewPush, push, pushTarget } from './git/remote.js';
import { conflicts as conflictList, conflictFile, resolve as resolveFile, unresolve, decode as decodeBytes } from './git/conflicts.js';
import { showCommit, fileDiff, applyLines, stage, unstage, previewDiscard, discard, compare, fileHistory, blame } from './git/inspect.js';
import { runJob, jobOf, cancel as cancelJob, onJob } from './git/jobs.js';
import { gitLog, gitShow } from './git/history.js';
import * as W from './git/words.js';

const DETAIL_MAX = 4000;
const ANSWER_AFTER_MS = 2000;
const EVENT_AFTER_MS = 150;
const CONFLICT_MAX = 1024 * 1024;
const LISTS = 100;

// ─── Small things ───

const real = (p) => { try { return realpathSync.native(p); } catch { return resolvePath(p); } };
const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
const inside = (root, p) => { const r = relative(root, p); return r === '' || (!!r && r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r)); };
const relOf = (root, p) => relative(root, p).split(sep).join('/');
const out = async (dir, args, o) => (await git(dir, args, o)).stdout;
const quiet = (p, v = null) => p.catch(() => v);
const brief = (c) => ({ hash: c.hash, short: c.short || String(c.hash || '').slice(0, 7), subject: c.subject || '', date: c.date || '', ...(c.author ? { author: c.author } : {}) });
const commitRow = (c) => ({ hash: c.hash, short: c.short || c.hash.slice(0, 7), parents: c.parents || [], author: c.author || '', email: c.email || '', date: c.date || '', subject: c.subject || '' });
const fileRow = (f) => ({ file: f.file ?? f.path, status: f.status || 'modified', add: f.add || 0, del: f.del || 0 });
const STATUS_WORD = { added: 'added', deleted: 'deleted', renamed: 'renamed', modified: 'modified' };
const legacyStatus = (s) => STATUS_WORD[s] || 'modified';

/** The worktree roots discovery skips (2.3): the factory's, collaborators', the workers' and the projects'. */
/**
 * A worktree's place in few words (contract 6): relative to the repository it is named from
 * when it is near (../gitproj-fix), else under ~, else the path itself. Always with forward slashes.
 */
export function shortPlace(dir, from, h = homedir()) {
  if (!dir) return dir;
  const fwd = (x) => x.split(sep).join('/');
  if (from) {
    const rel = relative(resolvePath(from), resolvePath(dir));
    const ups = rel.split(/[\\/]/).filter((x) => x === '..').length;
    if (rel && !isAbsolute(rel) && ups <= 2) return fwd(rel.startsWith('..') ? rel : `./${rel}`);
  }
  const home = relative(resolvePath(h), resolvePath(dir));
  if (home === '') return '~';
  if (home && !home.startsWith('..') && !isAbsolute(home)) return `~/${fwd(home)}`;
  return fwd(dir);
}

// The worktree roots discovery skips: one list, worktree-roots.js (PROJECT_WORKTREES_DIR honoured too).
export const worktreeRoots = (dataDir, h = homedir()) => allWorktreeRoots(dataDir, h);

/**
 * Each repository's label for the repository button (card cfe17c00207401d1, 2): its name, or, when two share it, the
 * shortest end of its path that tells them apart (work/api, old/api). Forward slashes; names compared case-blind.
 */
export function repoLabels(list) {
  const segs = list.map((r) => String(r.dir || '').split(/[\\/]+/).filter(Boolean));
  return list.map((r, i) => {
    const name = String(r.name || segs[i][segs[i].length - 1] || '');
    const twins = list.map((x, j) => j).filter((j) => j !== i && String(list[j].name || '').toLowerCase() === name.toLowerCase());
    if (!twins.length) return name;
    for (let k = 2; k <= segs[i].length; k++) {
      const end = segs[i].slice(-k).join('/').toLowerCase();
      if (twins.every((j) => segs[j].slice(-k).join('/').toLowerCase() !== end)) return segs[i].slice(-k).join('/');
    }
    return segs[i].join('/') || name;
  });
}

class HttpError extends Error {
  constructor(status, body) { super(body.error); this.status = status; this.body = body; }
}
const refuse = (status, error, code = null) => new HttpError(status, { ok: false, error, ...(code ? { code } : {}) });

/**
 * Make the routes. Everything about the server comes in here; nothing is
 * imported from webapp.js.
 *   json(res, body, status), readBody(req), broadcastOwner(event, data),
 *   isConfined(principal), dataDir
 */
/**
 * May git run in a collaborator's worktree (F9)? Its `.git` must be a plain file
 * (lstat: not a folder, not a link) whose gitdir really lies in the owner's own
 * repository, under <common dir>/worktrees/, and names that same common dir. A
 * .git they wrote themselves, through an upload or their chat, would point git at
 * another repository or bring its config (core.fsmonitor runs a program as the
 * server's user): then nothing of git runs for them.
 * → '' when it may, else the reason (for the log). `place` is given its git dir and the common one.
 */
export async function collaboratorGitOk(root, ownerRoot, place = {}) {
  try {
    if (!root || !ownerRoot) return 'no project';
    const dotGit = join(root, '.git');
    const st = lstatSync(dotGit);
    if (!st.isFile() || st.isSymbolicLink()) return '.git is not a plain file';
    const m = readFileSync(dotGit, 'utf8').match(/^gitdir:\s*(.+?)\s*$/m);
    if (!m) return '.git names no gitdir';
    const gitDir = realpathSync.native(isAbsolute(m[1]) ? m[1] : resolvePath(root, m[1]));
    const c0 = (await out(ownerRoot, ['rev-parse', '--git-common-dir'])).trim() || '.git';
    const common = realpathSync.native(isAbsolute(c0) ? c0 : resolvePath(ownerRoot, c0));
    const worktrees = join(common, 'worktrees');
    const cmp = (x) => (process.platform === 'win32' || process.platform === 'darwin' ? x.toLowerCase() : x);
    if (cmp(dirname(gitDir)) !== cmp(worktrees)) return 'gitdir is not one of the project\'s worktrees';
    let named = resolvePath(gitDir, '..', '..');
    try { const c = readFileSync(join(gitDir, 'commondir'), 'utf8').trim(); if (c) named = isAbsolute(c) ? c : resolvePath(gitDir, c); } catch {}
    if (cmp(realpathSync.native(named)) !== cmp(common)) return 'its commondir is another repository';
    // git's own link back (F182): <gitDir>/gitdir names the .git file of the worktree it belongs to. Another
    // worktree's line copied into this .git names that other folder, so it is refused here.
    let back = '';
    try { back = readFileSync(join(gitDir, 'gitdir'), 'utf8').trim(); } catch { return 'its worktree record has no gitdir'; }
    if (!back) return 'its worktree record has no gitdir';
    const backReal = (() => { try { return realpathSync.native(isAbsolute(back) ? back : resolvePath(gitDir, back)); } catch { return null; } })();
    if (!backReal || cmp(backReal) !== cmp(realpathSync.native(dotGit))) return 'its gitdir belongs to another worktree';
    Object.assign(place, { gitDir, commonDir: common });
    return '';
  } catch (e) { return 'unreadable: ' + (e?.code || e?.message || e); }
}

/**
 * Confine git in a collaborator's worktree (F183, F226, F227), then say whether it may run there at all, as
 * collaboratorGitOk does. Where the machine has the sandbox of their chats, git runs in it.
 */
export async function confineCollaborator(root, ownerRoot, hide = []) {
  confineGit(root);
  const place = {};
  const why = await collaboratorGitOk(root, ownerRoot, place);
  sandboxRequest(why ? null : (o) => gitSandboxArgs({ root: realpathSync.native(root), ...place, hide, ...o }));
  return why;
}

export function createGitRoutes({ json, readBody, broadcastOwner = () => {}, isConfined = () => false, dataDir = null, hideFromCollaborators = () => [] } = {}) {
  // ─── Operations: id → what the route knows about them ───
  const opMeta = new Map(); // job id → { project, repo, act, said, error, result }
  const stashStops = new Map(); // repository dir → the stash apply that stopped (its footprint: stash.js stashFootprint), while it is resolved
  const timers = new Map(); // project\0repo → timeout of the `git` event

  /** A failed answer as op.error: the same fields, without ok and rev. */
  const opError = (e) => { if (!e) return null; const { ok: _ok, rev: _rev, ...rest } = e; return rest; };
  const opId = (jobIdValue) => 'g_' + String(jobIdValue).replace(/^j/, '');
  const jobId = (id) => 'j' + String(id || '').replace(/^g_/, '');

  function shapeOp(j) {
    if (!j) return null;
    const m = opMeta.get(j.id) || {};
    return {
      id: opId(j.id), act: m.act || j.kind, repo: m.repo ?? '', title: j.title,
      state: j.state, line: j.line || '', pct: j.percent ?? (j.state === 'done' ? 100 : null),
      canCancel: !!j.canCancel, startedAt: Date.parse(j.started) || 0, endedAt: j.ended ? Date.parse(j.ended) || 0 : 0,
      said: j.state === 'done' ? m.said || '' : '', result: j.state === 'done' ? m.result ?? null : null,
      error: j.state === 'failed' || j.state === 'cancelled' ? opError(m.error) || { error: W.errorText(j.error?.code || 'git'), code: j.error?.code || 'git', detail: j.error?.detail || '' } : null,
    };
  }

  onJob((j) => {
    // The first event comes from inside runJob, before the act's facts are kept: look again a moment later.
    if (!opMeta.has(j.id)) { if (j.state === 'running') setImmediate(() => { const m = opMeta.get(j.id); const now = jobOf(j.id); if (m && now) broadcastOwner('git-op', { project: m.project, repo: m.repo, op: shapeOp(now) }); }); return; }
    const m = opMeta.get(j.id);
    // The shaped error is written by the act's own catch before the job ends; let it land first.
    const send = () => broadcastOwner('git-op', { project: m.project, repo: m.repo, op: shapeOp(jobOf(j.id) || j) });
    if (j.state === 'running') send(); else setImmediate(send);
  });

  function changed(loc) {
    invalidate(loc.root);
    const key = loc.alias + '\0' + loc.repo;
    clearTimeout(timers.get(key));
    const t = setTimeout(async () => {
      timers.delete(key);
      const r = await quiet(repoRev(loc.dir), '');
      broadcastOwner('git', { project: loc.alias, repo: loc.repo, rev: r });
    }, EVENT_AFTER_MS);
    t.unref?.();
    timers.set(key, t);
  }

  // ─── Where a request points (3.1) ───

  /**
   * → { alias, project, root, dir (the working copy acted on), top, repo, worktree, confined }
   * Throws HttpError: 404 no project, 403 outside it, 400 a worktree it does not have;
   * a folder that is not a repository's top is the answer not-a-repo (200).
   */
  async function locate(params, ctx, { needRepo = true } = {}) {
    const alias = params.project;
    const project = ctx.getProject(alias);
    if (!project) throw refuse(404, 'Project not found');
    const confined = isConfined(ctx.principal);
    const root = real(project.path);
    const repo = String(params.repo ?? '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    const loc = { alias: project.alias || alias, project, root, repo, worktree: null, confined };
    if (confined) {
      // Their own worktree only (F9): no other repository by `repo`, and git runs only when
      // its .git really is one of the project's worktrees.
      if (repo) throw refuse(403, 'Not available to collaborator access.');
      const owner = ctx.ownerProject ? ctx.ownerProject(alias) : null;
      const why = await confineCollaborator(root, owner && owner.path ? real(owner.path) : null, hideFromCollaborators());
      if (why) { console.warn(`[git] collaborator refused in ${root}: ${why}`); throw refuse(403, 'Not available to collaborator access.'); }
    }
    if (!needRepo) return loc;
    let top;
    if (!repo) {
      top = await topOf(root).catch((e) => { throw e.code === 'not-a-repo' || e.code === 'git' ? new GitError('not-a-repo') : e; });
    } else {
      if (repo.split('/').includes('..')) throw refuse(403, 'That folder is outside the project');
      const abs = real(join(root, repo));
      if (!inside(root, abs)) throw refuse(403, 'That folder is outside the project');
      const p = await repoPaths(abs).catch(() => null);
      if (!p || !p.top || !same(real(p.top), abs)) throw new GitError('not-a-repo');
      top = abs;
    }
    loc.top = top;
    loc.dir = top;
    if (params.worktree) {
      if (confined) throw refuse(403, 'Not available to collaborator access.');
      const want = real(String(params.worktree));
      const list = await quiet(listWorktrees(top), []);
      const w = list.find((x) => !x.bare && same(real(x.dir), want));
      if (!w || w.prunable) throw refuse(400, 'That folder is not a worktree of this repository', 'bad-path');
      loc.worktree = w.dir;
      loc.dir = w.dir;
    }
    return loc;
  }

  // ─── Answers that went wrong ───

  async function branchFacts(dir) {
    const branch = await quiet(out(dir, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { ok: [0, 1] }).then((s) => s.trim() || null));
    const upstream = branch ? await quiet(out(dir, ['for-each-ref', '--format=%(upstream:short)', `refs/heads/${branch}`]).then((s) => s.trim() || null)) : null;
    return { branch, upstream };
  }

  async function fileObjects(dir, files) {
    const st = await quiet(fileStatus(dir), null);
    const all = st ? [...st.unstaged, ...st.staged, ...st.untracked, ...st.conflicted] : [];
    return files.map((f) => {
      const p = typeof f === 'string' ? f : f.file;
      const hit = all.find((x) => x.path === p);
      return { file: p, status: hit ? (hit.status === 'unmerged' ? 'conflicted' : hit.status) : 'modified', add: hit?.add || 0, del: hit?.del || 0 };
    });
  }

  /** The preview a client shows (3.3): the spec's fields, the act as the client sent it. */
  function shapePreview(p, act) {
    if (!p) return null;
    return {
      act: act || p.act, title: p.title, body: p.body, note: p.note || '', confirm: p.confirm, danger: !!p.danger, token: p.token,
      files: (p.files || []).map(fileRow), moreFiles: p.moreFiles || 0,
      commits: (p.commits || []).map(brief), moreCommits: p.moreCommits || 0,
      conflicts: Array.isArray(p.conflicts) ? p.conflicts : null,
    };
  }

  async function failure(e, loc, facts = {}) {
    if (e instanceof HttpError) return { status: e.status, body: e.body };
    // An unexpected error: its message to the client, its stack to the server's log only (F23).
    if (!(e instanceof GitError)) { console.error('[git] unexpected:', e?.stack || e); e = new GitError('git', '', String(e?.message || e)); }
    // A well-formed name that names nothing is not there, rather than a name that will not work.
    if (e.code === 'bad-ref' && !/not allowed|not a commit id|is not a valid|option/i.test(e.message + ' ' + e.detail)) {
      const was = e; e = new GitError('not-found', '', was.detail);
    }
    const dir = loc?.dir;
    const known = dir && ['checked-out-elsewhere', 'current-branch', 'no-upstream', 'non-fast-forward', 'diverged', 'remote-moved', 'empty'].includes(e.code)
      ? { ...(await branchFacts(dir)), ...facts } : facts;
    const x = { ...known, files: e.files, commits: e.commits, worktree: e.worktree ? shortPlace(e.worktree, dir) : known.worktree, kind: e.operation?.kind || known.kind };
    if (e.branch) x.branch = e.branch;
    if (e.upstream) x.upstream = e.upstream;
    if (e.what) x.what = e.what;
    if (e.ref) x.ref = e.ref;
    if (e.code === 'stash-kept') Object.assign(x, { part: e.part, cause: e.cause, act: e.act }); // why, in its words
    const body = {
      ok: false,
      error: e.code === 'bad-input' && e.message ? e.message.replace(/\.$/, '') : W.errorText(e.code, x),
      code: e.code,
      detail: String(e.detail || '').slice(0, DETAIL_MAX),
    };
    if (e.files && e.code === 'dirty') body.files = dir ? await fileObjects(dir, e.files) : e.files.map((f) => ({ file: f, status: 'modified', add: 0, del: 0 }));
    else if (e.files) body.files = e.files.map((f) => (typeof f === 'string' ? f : f.file));
    if (e.preview) body.preview = shapePreview(e.preview, facts.act);
    if (e.worktree) { body.worktree = e.worktree; body.worktreeShort = shortPlace(e.worktree, dir); }
    if (e.commits && e.code !== 'confirm') body.commits = e.commits.map(brief);
    if (e.operation) body.doing = await doingOf(dir, e.operation);
    else if (e.code === 'conflict' && dir) body.doing = await currentDoing(dir);
    if (e.stash) { body.stash = e.stash; body.kept = !!e.kept; }
    if (e.code === 'stash-kept') Object.assign(body, { part: e.part, cause: e.cause, stash: e.hash, ...(e.act ? { act: e.act } : {}) });
    if (e.diff) body.diff = e.diff;
    // Card cfe17c00207401d1: the repository a worktree's .git names is gone, and where it was.
    if (e.code === 'main-gone' && e.path && !(loc && loc.confined)) body.path = e.path;
    // Contract 2: where it could go instead, for "Push to origin/feature and track it".
    if (e.code === 'other-name') Object.assign(body, { upstream: e.upstream, remote: e.remote, branch: e.branch });
    // Contract 8: what runs.
    if (e.code === 'busy') { body.op = e.op ?? null; if (e.running !== undefined) body.running = e.running; }
    // Contract 10: the names asked for that are gone.
    if (Array.isArray(e.refs)) body.refs = e.refs;
    // Contract 3: an amend over another HEAD says which HEAD is there now, as a 409.
    if (e.head !== undefined) body.head = e.head;
    if (e.code === 'confirm' && !body.preview) body.error = W.errorText('confirm');
    return { status: e.http || (e.code === 'bad-input' ? 400 : 200), body };
  }

  // ─── What is under way, in words ───

  /** dir → { total, head } of the last cherry-pick of several commits (F157). */
  const seqTotals = new Map();

  async function doingOf(dir, op) {
    if (!dir) return null;
    if (!op && stashStops.has(dir)) op = { kind: 'conflicts' };
    if (!op) return null;
    const branch = await quiet(out(dir, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { ok: [0, 1] }).then((s) => s.trim() || null));
    const nameAt = async (h) => (h ? (await quiet(out(dir, ['for-each-ref', '--points-at', h, '--format=%(refname:short)', 'refs/heads', 'refs/remotes']), '')).split(/\r?\n/).filter(Boolean)[0] || null : null);
    if (op.kind === 'cherry-pick') {
      // The sequencer's todo holds the step that stopped and those after it.
      const rec = seqTotals.get(dir);
      const started = await quiet(repoPaths(dir).then((p) => readFileSync(join(p.gitDir, 'sequencer', 'head'), 'utf8').trim()), '');
      const left = op.left || 1;
      if (rec && started && rec.head === started && rec.total >= left) op = { ...op, step: rec.total - left + 1, left: left - 1 };
      else op = { ...op, step: 1, left: Math.max(0, left - 1) };
    } else if (seqTotals.has(dir)) seqTotals.delete(dir);
    const subjects = new Map();
    if (op.current) subjects.set(op.current, (await quiet(out(dir, ['log', '-1', '--format=%s', op.current, '--']), '')).trim());
    const doing = W.doing(op, { branch, ontoName: op.kind === 'rebase' ? await nameAt(op.onto) : null, subjectOf: (h) => subjects.get(h) || '' });
    // Contract 7: a merge's own message, as git would put it in the editor, without the comment lines.
    if (doing && op.kind === 'merge') doing.message = await mergeMessage(dir);
    return doing;
  }

  async function mergeMessage(dir) {
    try {
      const p = await repoPaths(dir);
      const raw = readFileSync(join(p.gitDir, 'MERGE_MSG'), 'utf8');
      const cc = (await quiet(out(dir, ['config', '--get', 'core.commentChar'], { ok: [0, 1] }), '')).trim();
      const mark = cc && cc !== 'auto' ? cc : '#';
      const kept = raw.split(/\r?\n/).filter((l) => !l.startsWith(mark));
      return kept.join('\n').replace(/\s+$/, '').replace(/^\s*\n/, '') || null;
    } catch { return null; }
  }

  /**
   * The stash apply that stopped here, or null. Forgotten when HEAD moved (committed or
   * checked out elsewhere) or when nothing of the stash is left in the files (F7).
   */
  async function stashStop(dir) {
    const s = stashStops.get(dir);
    if (!s) return null;
    if (s === true) return { head: null, indexBefore: null, files: [], stash: null };
    const h = await quiet(headHash(dir), null);
    if (s.head && h !== s.head) { stashStops.delete(dir); return null; }
    const st = await quiet(fileStatus(dir), null);
    if (st && !st.conflicted.length && s.indexBefore) {
      const spec = s.files.map((f) => ':(literal)' + f);
      const left = spec.length ? (await quiet(gitPaths(dir, ['diff', '--name-only', s.indexBefore], spec).then((r) => r.stdout), 'x')).trim() : '';
      const brought = st.untracked.some((f) => s.files.includes(f.path));
      if (!left && !brought) { stashStops.delete(dir); return null; }
    }
    return s;
  }

  async function currentDoing(dir) {
    const op = await quiet(currentOp(dir), null);
    if (op && op.kind !== 'conflicts') stashStops.delete(dir);
    if (!op && stashStops.has(dir) && !(await stashStop(dir))) return null;
    if (!op && stashStops.has(dir)) {
      // A stash apply that stopped, all resolved: still shown until Continue ends it.
      return doingOf(dir, { kind: 'conflicts' });
    }
    return doingOf(dir, op);
  }

  // ─── A repository as the list shows it (3.2) ───

  /**
   * Busy (contract 8): an act of ours still running in this folder, or a write that has
   * held the repository's lock for more than 2 s (a hook that waits): answer at once
   * with what runs, instead of waiting in line behind it.
   */
  async function refuseBusy(dir) {
    const op = runningOp(dir);
    if (op) throw new GitError('busy', '', '', { op });
    const held = await lockBusy(dir);
    if (held) throw new GitError('busy', '', '', { op: null, since: held.since, running: held.what || '' });
  }

  function runningOp(dir) {
    for (const [id, m] of opMeta) {
      if (m.dir !== dir) continue;
      const j = jobOf(id);
      if (j && j.state === 'running') return shapeOp(j);
    }
    return null;
  }

  async function upstreamOf(dir, st) {
    if (st.upstream) return { name: st.upstream, gone: false };
    if (st.upstreamGone && st.branch) {
      const n = await quiet(out(dir, ['for-each-ref', '--format=%(upstream:short)', `refs/heads/${st.branch}`]).then((s) => s.trim()), '');
      return { name: n || null, gone: true };
    }
    return null;
  }

  async function entryOf(loc, r, { confined }) {
    const dir = loc.worktree && r.path === loc.repo ? loc.worktree : r.dir;
    const base = { repo: r.path, name: r.name, dir, kind: r.kind };
    if (!confined) Object.assign(base, { above: !!r.above, linkedTo: null });
    try {
      const [st, rv, wts] = await Promise.all([repoState(dir), repoRev(dir), confined ? [] : quiet(listWorktrees(dir), [])]);
      const entry = {
        ...base,
        rev: rv,
        head: { branch: st.detached ? null : st.branch, detached: st.detached, hash: st.head || null, short: st.short || null, unborn: !!st.empty },
        upstream: await upstreamOf(dir, st),
        ahead: st.ahead || 0, behind: st.behind || 0,
        counts: st.counts,
        stashes: st.stashes || 0,
        doing: await currentDoing(dir),
      };
      if (!confined) {
        const main = wts.find((w) => w.main);
        if (r.linkedTo || st.linkedTo) {
          const to = r.linkedTo || st.linkedTo;
          entry.linkedTo = { dir: to, short: shortPlace(to, dir), branch: main && same(real(main.dir), real(to)) ? main.branch : null };
        }
        entry.worktrees = wts.filter((w) => !w.bare && !same(real(w.dir), real(dir))).map((w) => ({
          dir: w.dir, short: shortPlace(w.dir, dir), name: basename(w.dir), branch: w.branch || null, head: w.head ? w.head.slice(0, 7) : null,
          detached: !!w.detached, locked: !!w.locked, prunable: !!w.prunable, current: false,
        }));
      }
      entry.op = runningOp(dir);
      return entry;
    } catch (e) {
      const f = await failure(e, null);
      return { ...base, rev: null, head: null, upstream: null, ahead: 0, behind: 0, counts: null, stashes: 0, doing: null, ...(confined ? {} : { worktrees: [] }), op: null, error: f.body.error, ...(f.body.code === 'main-gone' ? { code: 'main-gone', ...(confined ? {} : { path: f.body.path }) } : {}) };
    }
  }

  async function reposOf(loc, { fresh = false } = {}) {
    // A collaborator: their worktree, never a walk for repositories inside it (F9).
    if (loc.confined) {
      const p = await repoPaths(loc.root).catch(() => null);
      const list = p && p.top && same(real(p.top), loc.root) ? [{ dir: loc.root, path: '', name: basename(loc.root), kind: 'root', above: false, linkedTo: null }] : [];
      return { list, truncated: false };
    }
    const skip = worktreeRoots(dataDir).filter((s) => !inside(real(s), loc.root));
    const found = await findRepos(loc.root, { skip, fresh });
    let list = found.repos;
    // A collaborator sees their own repository, the root: their worktree.
    if (loc.confined) list = list.filter((r) => r.kind === 'root');
    return { list, truncated: !!found.truncated };
  }

  /**
   * At most READ_SLOTS repositories are read at once, for every client together (F24):
   * fifty repositories once started a few hundred git processes at the same moment.
   */
  const READ_SLOTS = 6;
  let reading = 0;
  const waiting = [];
  function slot(fn) {
    return new Promise((done, fail) => {
      const go = () => { reading++; Promise.resolve().then(fn).then(done, fail).finally(() => { reading--; const next = waiting.shift(); if (next) next(); }); };
      if (reading < READ_SLOTS) go(); else waiting.push(AsyncResource.bind(go)); // in its own request's context (confinedRequest), not of the one that ends
    });
  }

  /** A hash of every repository's rev and what runs there: the list's `rev`. */
  async function listRev(loc, list) {
    const h = createHash('sha256');
    const revs = await Promise.all(list.map((r) => slot(() => quiet(repoRev(r.dir), 'x'))));
    list.forEach((r, i) => {
      const op = runningOp(r.dir);
      h.update(`${r.path}\0${r.kind}\0${revs[i]}\0${op ? op.id + op.state : ''}\0${stashStops.has(r.dir) ? 's' : ''}\n`);
    });
    return h.digest('hex').slice(0, 16);
  }

  // ─── Today's info, with the repository spread in ───

  /** status() to today's files[] rows, plus from, conflict, submodule, binary (3.2). */
  function infoRows(st) {
    const tracked = [];
    for (const f of st.conflicted) tracked.push({ k: 0, row: { file: f.path, xy: f.xy || 'UU', staged: false, status: 'conflicted', add: 0, del: 0, from: null, conflict: f.kind === 'submodule' ? 'both-modified' : f.kind, submodule: f.kind === 'submodule', binary: false } });
    for (const f of st.staged) tracked.push({ k: 1, row: { file: f.path, xy: f.xy, staged: true, status: legacyStatus(f.status), add: f.add || 0, del: f.del || 0, from: f.oldPath || null, conflict: null, submodule: !!f.submodule, binary: !!f.binary } });
    for (const f of st.unstaged) tracked.push({ k: 2, row: { file: f.path, xy: f.xy, staged: false, status: f.status === 'deleted' ? 'deleted' : 'modified', add: f.add || 0, del: f.del || 0, from: null, conflict: null, submodule: !!f.submodule, binary: !!f.binary } });
    tracked.sort((a, b) => (a.row.file < b.row.file ? -1 : a.row.file > b.row.file ? 1 : a.k - b.k));
    const untracked = st.untracked.map((f) => ({ file: f.path, xy: '??', staged: false, status: 'untracked', add: f.add || 0, del: 0, from: null, conflict: null, submodule: false, binary: !!f.binary }));
    return [...tracked.map((t) => t.row), ...untracked];
  }

  async function info(loc, { since } = {}) {
    const dir = loc.dir;
    const rv = await repoRev(dir);
    if (since && since === rv) return { ok: true, same: true, rev: rv };
    const [st, files] = await Promise.all([repoState(dir), fileStatus(dir)]);
    const { list } = await quiet(reposOf(loc), { list: [] });
    const r = list.find((x) => x.path === loc.repo) || { path: loc.repo, dir: loc.top, name: basename(loc.top), kind: loc.repo ? 'nested' : 'root', above: false, linkedTo: null };
    const entry = await entryOf(loc, r, { confined: loc.confined });
    const branch = st.detached ? 'HEAD' : st.branch || 'HEAD';
    return { ok: true, ...entry, rev: rv, branch, files: infoRows(files), ahead: st.ahead || 0, behind: st.behind || 0, more: files.more || 0 };
  }

  // ─── Today's diff, and the diff in parts (3.4) ───

  async function legacyDiff(loc, file, cached) {
    const dir = loc.dir;
    const rel = checkPath(dir, file);
    const spec = ':(literal)' + rel;
    const trim = (s) => s.replace(/\s+$/, '');
    const show = async (what) => trim(await out(dir, ['show', what]));
    const diff = trim(await out(dir, cached ? ['diff', '--cached', '--', spec] : ['diff', '--', spec]));
    let old = ''; let neu = '';
    if (cached) {
      old = await quiet(show(`HEAD:${rel}`), '');
      neu = await quiet(show(`:${rel}`), '');
    } else {
      old = await quiet(show(`:${rel}`), null);
      if (old === null) old = await quiet(show(`HEAD:${rel}`), '');
      // Never through a link (F9 c): a link's text is where it points, as git has it.
      try { const abs = join(dir, rel); neu = lstatSync(abs).isSymbolicLink() ? readlinkSync(abs) : readFileSync(abs, 'utf-8'); } catch { neu = ''; }
    }
    return { ok: true, diff, old, new: neu, file };
  }

  /** A rev to its commit's hash; not-found when it names nothing. */
  async function revParse(dir, rev) {
    const h = (await out(dir, ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`], { ok: [0, 1] })).trim();
    if (!h) throw new GitError('not-found');
    return h;
  }

  /** Is this commit on the collaborator's own branch (reachable from their HEAD)? */
  async function onOwnBranch(dir, hash) {
    const r = await git(dir, ['merge-base', '--is-ancestor', hash, 'HEAD'], { ok: [0, 1, 128] }).catch(() => ({ code: 1 }));
    return r.code === 0;
  }

  async function partsDiff(loc, q) {
    const dir = loc.dir;
    const file = q.get('file');
    if (!file) throw new GitError('bad-input', 'Say which file.');
    const ofRaw = q.get('of') || (q.get('cached') === '1' ? 'index' : 'work');
    const context = q.get('context') === 'all' ? 'all' : 3;
    const full = q.get('full') === '1';
    let of = 'work'; let between = null;
    if (ofRaw === 'work' || ofRaw === 'index') of = ofRaw;
    else if (ofRaw.startsWith('commit:')) {
      const [h, p] = ofRaw.slice(7).split(':');
      checkHash(h);
      if (loc.confined && !(await onOwnBranch(dir, h))) throw refuse(403, 'That commit is not on your branch');
      const parent = p ? (/^\d$/.test(p) ? await revParse(dir, `${h}^${p}`) : checkHash(p)) : null;
      // The parent given must really be one of the commit's parents, or on their branch (F133).
      if (loc.confined && parent && !/^\d$/.test(p)) {
        const parents = (await quiet(out(dir, ['rev-parse', `${h}^@`]), '')).split(/\s+/).filter(Boolean);
        if (!parents.some((x) => x.startsWith(parent) || parent.startsWith(x)) && !(await onOwnBranch(dir, parent))) throw refuse(403, 'That commit is not on your branch');
      }
      between = [parent, h];
    } else if (ofRaw.startsWith('range:')) {
      if (loc.confined) throw refuse(403, 'Not available to collaborator access.');
      const m = ofRaw.slice(6).split('..');
      if (m.length !== 2 || !m[1]) throw new GitError('bad-input', 'A range is a..b.');
      between = [m[0] || null, m[1]];
    } else if (ofRaw.startsWith('stash:')) {
      if (loc.confined) throw refuse(403, 'Not available to collaborator access.');
      const h = checkHash(ofRaw.slice(6));
      const first = await revParse(dir, `${h}^1`);
      between = [first, h];
      const rel = checkPath(dir, file);
      const inTracked = (await quiet(out(dir, ['diff', '--name-only', '-z', first, h, '--', ':(literal)' + rel]), '')).length > 0;
      const third = inTracked ? null : await quiet(revParse(dir, `${h}^3`), null);
      if (third) between = [null, third];
    } else throw new GitError('bad-input', 'of is work, index, commit:<hash>, range:<a>..<b> or stash:<hash>.');
    const d = await fileDiff(dir, { file, of, between, context, full });
    return { ok: true, ...d, from: d.from || q.get('from') || null };
  }

  // ─── One commit (show) with parts=1 ───

  function shapeRefs(refs, upstreams, from = null) {
    const listRefs = [];
    const remoteHere = new Set(refs.filter((r) => r.kind === 'remote').map((r) => r.name));
    const folded = new Set();
    for (const r of refs) {
      if (r.kind === 'branch') {
        const up = upstreams.get(r.name);
        const remote = up && remoteHere.has(up) ? up : null;
        if (remote) folded.add(remote);
        listRefs.push({ name: r.name, kind: 'branch', current: !!r.current, remote, worktree: r.worktree ? { dir: r.worktree, short: shortPlace(r.worktree, from), name: basename(r.worktree) } : null });
      }
    }
    for (const r of refs) {
      if (r.kind === 'remote' && !folded.has(r.name) && !/\/HEAD$/.test(r.name)) listRefs.push({ name: r.name, kind: 'remote' });
      else if (r.kind === 'tag') listRefs.push({ name: r.name, kind: 'tag' });
      else if (r.kind === 'head') listRefs.push(r.worktree ? { name: 'HEAD', kind: 'head', worktree: { dir: r.worktree, short: shortPlace(r.worktree, from), name: basename(r.worktree) } } : { name: 'HEAD', kind: 'head' });
    }
    // HEAD first, then branches, remotes, tags: as refMap ordered them, the head kept in front.
    return listRefs.sort((a, b) => (a.kind === 'head' ? -1 : b.kind === 'head' ? 1 : 0));
  }

  async function upstreamMap(dir) {
    const m = new Map();
    for (const l of (await quiet(out(dir, ['for-each-ref', '--format=%(refname:short)%1f%(upstream:short)', 'refs/heads']), '')).split(/\r?\n/)) {
      const [b, u] = l.split('\x1f');
      if (b && u) m.set(b, u);
    }
    return m;
  }

  // `against`: a merge's other parent, whose files are listed then (a client asks when the person chooses it).
  async function showParts(loc, hash, against) {
    const dir = loc.dir;
    checkHash(hash);
    if (loc.confined && !(await onOwnBranch(dir, hash))) throw refuse(403, 'That commit is not on your branch');
    const c = await showCommit(dir, hash, { against: against || null });
    const [meta, refs, ups] = await Promise.all([
      out(dir, ['show', '-s', '--format=%cn%x1f%cI', c.hash, '--']),
      refMap(dir),
      upstreamMap(dir),
    ]);
    const [committer, committedAt] = meta.trim().split('\x1f');
    const MAX = 300;
    const files = c.files.map((f) => ({ file: f.file, from: f.from || null, status: f.status || 'modified', add: f.add || 0, del: f.del || 0, binary: !!f.binary }));
    return {
      ok: true,
      commit: {
        hash: c.hash, short: c.short, parents: c.parents, author: c.author, email: c.email, date: c.date,
        committer, committedAt: isoDate(committedAt), subject: c.subject, body: c.body,
        refs: shapeRefs(refs.map.get(c.hash) || [], ups, loc.dir),
        files: files.slice(0, MAX), more: Math.max(0, files.length - MAX), ...(against ? { against } : {}),
      },
    };
  }

  // ─── The graph ───

  async function graphRoute(loc, q) {
    const dir = loc.dir;
    const limit = Math.max(1, Math.min(300, parseInt(q.get('limit'), 10) || 100));
    const refs = q.get('refs') ? q.get('refs').split(',').map((s) => s.trim()).filter(Boolean) : null;
    const search = (q.get('q') || '').trim();
    const [g, ups, rv] = await Promise.all([
      graphOf(dir, { limit, cursor: q.get('cursor') || null, refs, search }),
      upstreamMap(dir),
      repoRev(dir),
    ]);
    return {
      ok: true, rev: rv, cursor: g.more ? g.cursor : null, total: null, flat: !!search,
      rows: g.rows.map((r) => ({
        hash: r.hash, short: r.short, parents: r.parents, author: r.author, email: r.email, date: r.date, subject: r.subject,
        refs: shapeRefs(r.refs || [], ups, dir), lane: r.lane, color: r.color, width: r.width, segs: r.segs,
      })),
    };
  }

  // ─── Branches, remotes, tags ───

  async function refsRoute(loc) {
    const dir = loc.dir;
    const [st, bs, rbs, rms, tgs, mergedOut, rv, fetchedAt] = await Promise.all([
      repoState(dir), listBranches(dir), remoteBranches(dir), listRemotes(dir), listTags(dir),
      quiet(out(dir, ['branch', '--merged', 'HEAD', '--format=%(refname:short)']), ''),
      repoRev(dir),
      repoPaths(dir).then((p) => { try { return statSync(join(p.commonDir, 'FETCH_HEAD')).mtime.toISOString(); } catch { return null; } }),
    ]);
    const merged = new Set(mergedOut.split(/\r?\n/).filter(Boolean));
    const localOf = new Map();
    for (const b of bs) if (b.upstream) localOf.set(b.upstream, b.name);
    return {
      ok: true, rev: rv,
      head: { branch: st.detached ? null : st.branch, detached: st.detached, hash: st.head || null, short: st.short || null, unborn: !!st.empty },
      branches: bs.map((b) => ({
        name: b.name, hash: b.hash, short: b.short, subject: b.subject, date: b.date, current: b.current,
        upstream: b.upstream, gone: !!b.upstreamGone, ahead: b.ahead || 0, behind: b.behind || 0,
        merged: !b.current && merged.has(b.name), worktree: b.worktree ? { dir: b.worktree, short: shortPlace(b.worktree, dir), name: basename(b.worktree) } : null,
      })),
      remotes: rms.map((r) => ({
        name: r.name, url: r.fetch || r.push || '', fetchedAt,
        branches: rbs.filter((b) => b.remote === r.name).map((b) => ({ name: b.name, hash: b.hash, short: b.short, subject: b.subject, date: b.date, local: localOf.get(b.name) || null })),
      })),
      tags: tgs.map((t) => ({ name: t.name, hash: t.hash, short: t.short, annotated: t.annotated, message: t.message, date: t.date })),
    };
  }

  async function stashRoute(loc) {
    const dir = loc.dir;
    const list = await stashList(dir);
    // Four stashes at a time (F24).
    const stashes = new Array(list.length);
    await eachLimit(list, 4, async (s, k) => {
      const shown = await quiet(stashShow({ dir, hash: s.hash }), null);
      stashes[k] = { hash: s.hash, message: s.message, branch: s.branch, date: s.date, files: shown ? shown.files.length + shown.untracked.length : 0 };
    });
    return { ok: true, stashes };
  }

  async function compareRoute(loc, from, to) {
    const dir = loc.dir;
    if (!from || !to) throw new GitError('bad-input', 'Say from and to.');
    const c = await compare(dir, { a: from, b: to });
    const count = async (x, y) => parseInt(await quiet(out(dir, ['rev-list', '--count', y, '--not', x]), '0'), 10) || 0;
    const [aheadCount, behindCount] = await Promise.all([count(c.aHash, c.bHash), count(c.bHash, c.aHash)]);
    const files = c.files.map((f) => ({ file: f.file, from: f.from || null, status: f.status || 'modified', add: f.add || 0, del: f.del || 0, binary: !!f.binary }));
    return {
      ok: true, from, to, base: c.base ? c.base.slice(0, 7) : null,
      ahead: c.onlyB.slice(0, LISTS).map(commitRow), aheadCount,
      behind: c.onlyA.slice(0, LISTS).map(commitRow), behindCount,
      files: files.slice(0, 500), filesCount: files.length,
    };
  }

  async function historyRoute(loc, file, cursor) {
    const h = await fileHistory(loc.dir, { file, limit: 50, cursor });
    return {
      ok: true,
      commits: h.commits.map((c) => ({ ...commitRow(c), file: c.file, from: c.from || null, status: c.status || 'modified', add: c.add || 0, del: c.del || 0 })),
      cursor: h.more ? h.cursor : null,
    };
  }

  async function blameRoute(loc, q) {
    const dir = loc.dir;
    const file = q.get('file');
    if (!file) throw new GitError('bad-input', 'Say which file.');
    const rev = q.get('rev') || null;
    const start = Math.max(1, parseInt(q.get('start'), 10) || 1);
    const count = Math.max(1, Math.min(2000, parseInt(q.get('count'), 10) || 500));
    const b = await blame(dir, { file, rev, start, end: start + count - 1 });
    const rel = b.file;
    let total = 0;
    try {
      const text = rev ? await out(dir, ['cat-file', '-p', `${(await out(dir, ['rev-parse', '--verify', `${rev}^{commit}`])).trim()}:${rel}`]) : readFileSync(join(await topOf(dir), rel), 'utf8');
      total = text.length ? text.split('\n').length - (text.endsWith('\n') ? 1 : 0) : 0;
    } catch {}
    const blocks = [];
    for (const l of b.lines) {
      const last = blocks[blocks.length - 1];
      if (last && last.hash === l.hash && last.start + last.count === l.n) { last.count++; continue; }
      const c = b.commits[l.hash] || {};
      const uncommitted = /^0+$/.test(l.hash);
      blocks.push({
        start: l.n, count: 1, hash: l.hash, short: l.hash.slice(0, 7),
        author: uncommitted ? '' : c.author || '', date: uncommitted ? '' : c.date || '', subject: uncommitted ? '' : c.subject || '',
        uncommitted, previous: c.previous || null,
      });
    }
    return { ok: true, file: rel, rev: rev || 'HEAD', lines: total, start, text: b.lines.map((l) => l.t), blocks };
  }

  // ─── Conflicts ───

  /** The conflict's token: over the file's bytes (or its size when too big), so any change is seen. */
  function conflictToken(rel, bytes, kind) {
    return makeToken('conflict', { rel, kind, text: createHash('sha256').update(bytes || '').digest('hex') });
  }

  async function conflictsRoute(loc) {
    const dir = loc.dir;
    const c = await conflictList(dir);
    const files = [];
    for (const f of c.files) {
      let hunks = 0;
      // The list is read once and passed on (F13): no status for each file.
      if (!f.binary && f.kind !== 'submodule') hunks = (await quiet(conflictFile({ dir, file: f.file, list: c, countOnly: true }), { count: 0 })).count || 0;
      files.push({ file: f.file, kind: f.kind === 'submodule' ? 'both-modified' : f.kind, binary: !!f.binary, submodule: f.kind === 'submodule', hunks });
    }
    const resolved = await resolvedFiles(await topOf(dir));
    const doing = await currentDoing(dir);
    return { ok: true, doing, files, resolved, sides: { a: c.a, b: c.b }, canContinue: !!doing && files.length === 0 };
  }

  async function conflictRoute(loc, file) {
    const dir = loc.dir;
    if (!file) throw new GitError('bad-input', 'Say which file.');
    const top = await topOf(dir);
    const rel = checkPath(top, file);
    const abs = join(top, rel);
    let size = 0;
    try { size = lstatSync(abs).size; } catch {}
    if (size > CONFLICT_MAX) {
      const c = await conflictList(dir);
      const f = c.files.find((x) => x.file === rel);
      if (!f) throw new GitError('not-found', 'That file is not in conflict.', '', { what: 'conflict' });
      return { ok: true, file: rel, kind: f.kind, binary: !!f.binary, token: conflictToken(rel, String(size), f.kind), eol: null, sides: { a: c.a, b: c.b }, tooBig: true, text: null };
    }
    const f = await conflictFile({ dir, file: rel });
    // Never read through a link (F6); bytes that are not UTF-8 shown as Latin-1 (F5).
    const text = f.bytes ? decodeBytes(f.bytes) : '';
    return {
      ok: true, file: f.file, kind: f.kind === 'submodule' ? 'both-modified' : f.kind, binary: !!f.binary, ...(f.kind === 'submodule' ? { submodule: true } : {}),
      ...(f.link ? { link: true } : {}), ...(f.bytes && !f.utf8 ? { utf8: false } : {}),
      token: conflictToken(rel, f.bytes || String(size), f.kind), eol: f.eol,
      sides: { a: f.a, b: f.b },
      parts: f.parts ? f.parts.map((p) => ('n' in p ? { n: p.n, a: p.a, b: p.b, base: p.base ?? null } : { t: p.text })) : null,
      text: f.binary ? null : text,
    };
  }

  // ─── The acts (3.3) ───

  /** git's pull setting: rebase, merge, ff-only, or null when none is set (O6: ask). */
  async function pullSetting(dir, branch) {
    const get = async (k) => (await quiet(out(dir, ['config', '--get', k], { ok: [0, 1] }), '')).trim().toLowerCase();
    const br = branch ? await get(`branch.${branch}.rebase`) : '';
    const pr = br || await get('pull.rebase');
    if (pr) return ['false', 'no', '0', 'off'].includes(pr) ? 'merge' : 'rebase';
    const ff = await get('pull.ff');
    if (ff === 'only') return 'ff-only';
    if (ff === 'false' || ff === 'true') return 'merge';
    return null;
  }

  async function defaultRemote(dir, branch) {
    if (branch) {
      const r = (await quiet(out(dir, ['config', '--get', `branch.${branch}.remote`], { ok: [0, 1] }), '')).trim();
      if (r) return r;
    }
    const names = (await quiet(out(dir, ['remote']), '')).split(/\r?\n/).filter(Boolean);
    return names.includes('origin') ? 'origin' : names[0] || null;
  }

  async function headHash(dir) { return (await quiet(out(dir, ['rev-parse', '--verify', '--quiet', 'HEAD'], { ok: [0, 1] }), '')).trim() || null; }

  async function changedFileRows(dir) {
    const st = await fileStatus(dir);
    const seen = new Map();
    for (const f of [...st.conflicted, ...st.staged, ...st.unstaged]) if (!seen.has(f.path)) seen.set(f.path, { file: f.path, status: f.status === 'unmerged' ? 'conflicted' : f.status, add: f.add || 0, del: f.del || 0 });
    return { tracked: [...seen.values()], untracked: st.untracked.map((f) => ({ file: f.path, status: 'untracked', add: f.add || 0, del: 0 })) };
  }

  /** A question this route words itself: a preview with a token over the facts. */
  function question(act, words, facts, more = {}) {
    return {
      act, ...words, note: words.note || '', danger: more.danger ?? true, ask: true,
      token: makeToken('ask-' + act, facts),
      files: (more.files || []).slice(0, 20), moreFiles: Math.max(0, (more.files || []).length - 20),
      commits: (more.commits || []).slice(0, 20), moreCommits: Math.max(0, (more.commits || []).length - 20),
      conflicts: more.conflicts ?? null,
    };
  }

  /** Commits HEAD has that no branch, tag or remote has: what leaving a detached HEAD leaves behind. */
  async function headOnly(dir) {
    const h = await headHash(dir);
    if (!h) return [];
    return parseCommits(await quiet(out(dir, ['log', `--format=${COMMIT_FORMAT}`, '--max-count=200', h, '--not', '--branches', '--tags', '--remotes']), ''));
  }

  /**
   * Each act: { title(facts), preview?(): a preview or null (nothing to ask),
   * always: ask even when nothing is lost, run({ signal, progress, cancellable, token, preview }), said(result) }.
   * `b` is the request's body, `dir` the working copy.
   */
  function acts(b, dir, loc) {
    const str = (v) => (v == null ? '' : String(v));

    /** A branch to merge into or rebase that is not the one you are on: it is here, and can be checked out with nothing left behind. */
    async function otherBranch(name) {
      if (!(await quiet(out(dir, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`]), ''))) throw new GitError('not-found', '', '', { ref: name });
      const w = (await quiet(listWorktrees(dir), [])).find((x) => !x.current && x.branch === name);
      if (w) throw new GitError('checked-out-elsewhere', '', '', { worktree: w.dir, branch: name });
      const st = await repoState(dir);
      const n = st.detached ? (await headOnly(dir)).length : 0;
      if (n) throw new GitError('bad-input', `${n === 1 ? 'A commit here belongs' : `${n} commits here belong`} to no branch. Make a branch for ${n === 1 ? 'it' : 'them'} first.`);
    }

    /**
     * The branch a cherry-pick or a revert was asked on (`on`: its name, '' for a commit without one). Another one checked
     * out since: the question that says so, answered `stale` and asked again. A client that does not send it is not asked.
     */
    async function askedOn() { return typeof b.on === 'string' ? { on: b.on, now: (await branchFacts(dir)).branch || '' } : {}; }
    function movedQuestion(act, f, hashes) {
      if (f.on === undefined || f.on === f.now) return null;
      return { ...question(act, W.ask('movedBranch', { act, was: f.on, now: f.now, commits: hashes.length, short: hashes[0].slice(0, 7) }), { on: f.on, now: f.now, hashes }, { danger: false }), stale: true };
    }

    /**
     * The checkout's question, or null: commits left behind without a branch, the changes
     * discarded, a commit checked out without a branch. Its token covers `changes` and the
     * files that go (F4), so a token given for one is refused for the other.
     */
    async function checkoutQuestion(f) {
      const st = await repoState(dir);
      let lost = [];
      let stamp = [];
      if (f.changes === 'discard') {
        // Untracked or ignored paths in the target's way are refused before asking (F184): the question
        // could only name what is lost, and these would be lost with no undo. The run checks again.
        const way = await quiet(untrackedInWay(dir, f.ref), { files: [] });
        if (way.files.length) throw new GitError('dirty', '', '', { files: way.files, untracked: true });
        lost = (await changedFileRows(dir)).tracked;
        stamp = lost.map((r) => [r.file, r.status, r.add, r.del, (() => { try { const s = statSync(join(dir, r.file)); return [s.size, s.mtimeMs]; } catch { return null; } })()]);
      }
      const facts = { h: st.head, ref: f.ref, changes: f.changes, files: stamp };
      if (st.detached) {
        const left = await headOnly(dir);
        if (left.length) {
          return question('checkout', W.ask('leaveCommits', { commits: left.length, short: st.short, files: lost.length }), { ...facts, left: left.map((c) => c.hash) }, { commits: left.map(brief), files: lost });
        }
      }
      if (lost.length) return question('checkout', W.ask('checkoutDiscard', { ref: f.ref, files: lost.length }), facts, { files: lost });
      if (b.hash) return question('checkout', W.ask('checkoutCommit', { short: f.ref.slice(0, 7) }), facts, { danger: false });
      return null;
    }

    return {
      checkout: {
        async facts() {
          const ref = b.hash ? checkHash(b.hash) : str(b.ref);
          if (!ref) throw new GitError('bad-input', 'Say which branch or commit.');
          const changes = b.changes ? str(b.changes) : 'keep';
          if (!['keep', 'discard', 'stash'].includes(changes)) throw new GitError('bad-input', 'changes is keep, discard or stash.');
          return { ref, changes };
        },
        title: (f) => W.title('checkout', f),
        preview: (f) => checkoutQuestion(f),
        async run({ signal, token }, f) {
          // Everything is checked again inside the repository's lock, then switched in one go (F3).
          const guard = async () => {
            const q = await checkoutQuestion(f);
            if (q && q.token !== token) throw new GitError(token ? 'stale' : 'confirm', '', '', { preview: q });
          };
          return checkout({ dir, ref: f.ref, changes: f.changes, guard, signal });
        },
        said: (r) => W.said('checkout', { branch: r.branch, short: (r.head || '').slice(0, 7), detached: r.detached }),
      },
      'branch-create': {
        facts: () => ({ name: checkRefName(str(b.name), { what: 'branch' }), at: b.at || 'HEAD', checkout: !!b.checkout }),
        run: (_, f) => createBranch({ dir, name: f.name, from: f.at, checkout: f.checkout }),
        said: (r, f) => W.said('branch-create', f),
      },
      'branch-rename': {
        facts: async () => ({ name: str(b.name), to: str(b.to), upstream: (await quiet(out(dir, ['for-each-ref', '--format=%(upstream:short)', `refs/heads/${str(b.name)}`]), '')).trim() || null }),
        run: (_, f) => renameBranch({ dir, from: f.name, to: f.to }),
        said: (r, f) => W.said('branch-rename', f),
      },
      'branch-delete': {
        // Always asks, merged or not (3.3); with `remote` also deletes it there.
        always: true,
        facts: async () => {
          const name = str(b.name);
          // The branch you are on, or one another folder has, is refused before any question (run checks again).
          if ((await branchFacts(dir)).branch === name) throw new GitError('current-branch', '', '', { branch: name });
          const elsewhere = (await quiet(listWorktrees(dir), [])).find((w) => !w.current && w.branch === name);
          if (elsewhere) throw new GitError('checked-out-elsewhere', '', '', { worktree: elsewhere.dir, branch: name });
          let remote = null; let remoteName = null;
          if (b.remote) {
            const up = (await quiet(out(dir, ['for-each-ref', '--format=%(upstream:short)', `refs/heads/${name}`]), '')).trim();
            remote = typeof b.remote === 'string' && b.remote !== 'true' ? b.remote : up ? up.split('/')[0] : await defaultRemote(dir, name);
            remoteName = up && up.startsWith(remote + '/') ? up.slice(remote.length + 1) : name;
          }
          return { name, remote, remoteName };
        },
        async preview(f) {
          const here = await previewDeleteBranch({ dir, name: f.name });
          const there = f.remote ? await previewDeleteBranch({ dir, name: f.remoteName, remote: f.remote }) : null;
          const st = await branchFacts(dir);
          // Deleting both: what neither of the two keeps is lost, so count without both.
          const top = await topOf(dir);
          const commits = there ? await onlyOn(top, [`refs/heads/${f.name}`, `refs/remotes/${f.remote}/${f.remoteName}`], here.hash) : here.commits;
          const keptOn = there ? (commits.length ? null : await keptElsewhere(top, here.hash, [`refs/heads/${f.name}`, `refs/remotes/${f.remote}/${f.remoteName}`], st.branch)) : here.keptOn;
          const words = W.ask('deleteBranch', { name: f.name, current: st.branch || 'HEAD', commits: commits.length, keptOn, remote: f.remote, remoteName: f.remoteName });
          return question('branch-delete', words, { here: here.token, there: there && there.token, commits: commits.map((c) => c.hash) }, { commits, danger: commits.length > 0 || !!f.remote });
        },
        async run({ signal, progress }, f) {
          const wts = await quiet(listWorktrees(dir), []);
          const cur = (await branchFacts(dir)).branch;
          if (cur === f.name) throw new GitError('current-branch', '', '', { branch: f.name });
          const other = wts.find((w) => !w.current && w.branch === f.name);
          if (other) throw new GitError('checked-out-elsewhere', '', '', { worktree: other.dir, branch: f.name });
          const here = await previewDeleteBranch({ dir, name: f.name });
          // The remote first (F200): it may refuse (moved there since the fetch, no right to), and then the
          // local branch is still here, as the failure says. The local one after, with its own lease.
          if (f.remote) {
            const there = await previewDeleteBranch({ dir, name: f.remoteName, remote: f.remote });
            await deleteBranch({ dir, name: f.remoteName, remote: f.remote, token: there.token, signal, onProgress: progress });
          }
          return deleteBranch({ dir, name: f.name, token: here.token, signal });
        },
        said: (r, f) => W.said('branch-delete', { name: f.name, short: (r.hash || '').slice(0, 7), remote: f.remote, remoteName: f.remoteName }),
      },
      'remote-branch-delete': {
        always: true,
        facts: () => {
          const name = str(b.name);
          const i = name.indexOf('/');
          if (i < 1) throw new GitError('bad-input', 'A remote branch is remote/name.');
          return { name, remote: name.slice(0, i), branch: name.slice(i + 1) };
        },
        title: (f) => W.title('remote-branch-delete', f),
        preview: async (f) => previewDeleteBranch({ dir, name: f.branch, remote: f.remote }),
        run: ({ signal, progress, token }, f) => deleteBranch({ dir, name: f.branch, remote: f.remote, token, signal, onProgress: progress }),
        said: (r, f) => W.said('remote-branch-delete', f),
      },
      upstream: {
        facts: () => ({ branch: str(b.name), upstream: b.upstream ? str(b.upstream) : null }),
        run: (_, f) => setUpstream({ dir, branch: f.branch, upstream: f.upstream }),
        said: (r, f) => W.said('upstream', f),
      },
      merge: {
        // into: another branch than the one you are on (owner, 23 Dec). It is checked out first, and stays so.
        facts: async () => {
          const here = (await branchFacts(dir)).branch;
          const into = b.into ? checkRefName(str(b.into), { what: 'branch' }) : null;
          const other = into && into !== here ? into : null;
          if (other) await otherBranch(other);
          if (into && into === str(b.ref)) throw new GitError('bad-input', 'Choose another branch: a branch is not merged into itself.');
          return { source: str(b.ref), target: into || here || 'HEAD', other, here };
        },
        title: (f) => W.title('merge', f),
        form: (f) => previewMerge({ dir, source: f.source, target: f.other, checkout: !!f.other }),
        async run({ signal }, f) {
          const go = (source) => merge({ dir, source, message: str(b.message), noFf: !!b.noFf, squash: !!b.squash, signal });
          if (!f.other) return go(f.source);
          // Uncommitted changes stay with the branch they were made on: said before anything moves.
          const st = await fileStatus(dir);
          const mine = [...new Set([...st.staged, ...st.unstaged, ...st.conflicted].map((x) => x.path))];
          if (mine.length) throw new GitError('dirty', '', '', { files: mine });
          const was = f.here || await headHash(dir);
          // The names git would use after the checkout: HEAD is another commit then.
          const source = f.source === 'HEAD' ? was : f.source;
          await checkout({ dir, ref: f.other, signal });
          try { return await go(source); } catch (e) {
            // Stopped on conflicts: settled there. Not merged at all: back to where the person was.
            if (e.code !== 'conflict' && !(await quiet(currentOp(dir)))) await quiet(checkout({ dir, ref: was }));
            throw e;
          }
        },
        said: (r, f) => W.said('merge', { ...f, outcome: r.outcome }),
      },
      rebase: {
        always: true,
        // Both names checked before git sees them: '--output=…' is not a branch (F10).
        // branch: another one than the one you are on; git checks it out first, and it stays so.
        facts: async () => {
          const here = (await branchFacts(dir)).branch;
          const branch = b.branch ? checkRefName(str(b.branch), { what: 'branch' }) : here;
          const other = branch && branch !== here ? branch : null;
          if (other) await otherBranch(other);
          return { onto: checkRev(str(b.onto)), branch, other };
        },
        title: (f) => W.title('rebase', f),
        preview: (f) => previewRebase({ dir, onto: f.onto, branch: f.other }),
        form: (f) => previewRebase({ dir, onto: f.onto, branch: f.other }),
        async run({ signal }, f) {
          const before = f.other ? (await out(dir, ['rev-parse', `refs/heads/${f.other}`])).trim() : await headHash(dir);
          const r = await rebase({ dir, onto: f.onto, branch: f.other, signal });
          const n = parseInt(await quiet(out(dir, ['rev-list', '--count', `${f.onto}..HEAD`]), '0'), 10) || 0;
          return { ...r, commits: before === r.head ? 0 : n };
        },
        said: (r, f) => W.said('rebase', { outcome: r.outcome, commits: r.commits, onto: f.onto, branch: f.branch }),
      },
      'cherry-pick': {
        facts: async () => ({ commits: (Array.isArray(b.hashes) ? b.hashes : [b.hashes]).filter(Boolean).map((h) => checkHash(String(h))), ...(await askedOn()) }),
        title: (f) => W.title('cherry-pick', f),
        preview: (f) => movedQuestion('cherry-pick', f, f.commits),
        async run({ signal }, f) {
          // git keeps no count of the steps done or skipped: remember how many were asked for (F157).
          if (f.commits.length > 1) seqTotals.set(dir, { total: f.commits.length, head: await headHash(dir) });
          return cherryPick({ dir, commits: f.commits, parent: b.parent || null, signal });
        },
        said: (r, f) => W.said('cherry-pick', f),
      },
      revert: {
        facts: async () => ({ hash: checkHash(str(b.hash)), short: str(b.hash).slice(0, 7), ...(await askedOn()) }),
        title: (f) => W.title('revert', f),
        preview: (f) => movedQuestion('revert', f, [f.hash]),
        run: ({ signal }, f) => revert({ dir, commits: [f.hash], parent: b.parent || null, signal }),
        said: (r, f) => W.said('revert', f),
      },
      reset: {
        always: b.mode === 'hard',
        facts: async () => ({ hash: str(b.hash), mode: b.mode || 'mixed', branch: (await branchFacts(dir)).branch, short: str(b.hash).slice(0, 7) }),
        title: (f) => W.title('reset', f),
        async preview(f) {
          const p = await previewReset({ dir, to: f.hash, mode: f.mode });
          // Hard always asks; soft and mixed only when commits would be on no branch.
          if (f.mode === 'hard' || (p.commits || []).some((c) => c.kept === false)) return p;
          return { ...p, quiet: true };
        },
        run: ({ signal, token, preview: p }, f) => reset({ dir, to: f.hash, mode: f.mode, token: p?.quiet ? p.token : token, signal }),
        said: (r, f) => W.said('reset', { branch: f.branch, short: (r.head || f.hash).slice(0, 7) }),
      },
      'tag-create': {
        facts: async () => ({ name: checkRefName(str(b.name), { what: 'tag' }), at: b.at || 'HEAD', push: !!b.push, remote: b.push ? await defaultRemote(dir, (await branchFacts(dir)).branch) : null }),
        async run({ signal, progress }, f) {
          const r = await createTag({ dir, name: f.name, at: f.at, message: str(b.message), signal });
          if (f.push) await pushTag({ dir, name: f.name, remote: f.remote || 'origin', signal, onProgress: progress });
          return r;
        },
        said: (r, f) => W.said('tag-create', { name: f.name, pushed: f.push, remote: f.remote }),
      },
      'tag-delete': {
        always: true,
        facts: async () => ({ name: str(b.name), remote: b.remote ? (typeof b.remote === 'string' && b.remote !== 'true' ? b.remote : await defaultRemote(dir, null)) : null }),
        async preview(f) {
          const here = await previewDeleteTag({ dir, name: f.name });
          const words = W.ask('deleteTag', { name: f.name, remote: f.remote });
          return question('tag-delete', words, { here: here.token, remote: f.remote }, { commits: here.commits, danger: here.commits.length > 0 || !!f.remote });
        },
        async run({ signal, progress }, f) {
          // The remote's first, leased on our tag (F8), then ours: a refused remote leaves both as they were.
          if (f.remote) {
            const there = await previewDeleteTag({ dir, name: f.name, remote: f.remote });
            await deleteTag({ dir, name: f.name, remote: f.remote, token: there.token, signal, onProgress: progress });
          }
          const here = await previewDeleteTag({ dir, name: f.name }).catch((e) => { if (e.code === 'not-found' && f.remote) return null; throw e; });
          return here ? deleteTag({ dir, name: f.name, token: here.token, signal }) : { deleted: f.name, remote: f.remote };
        },
        said: (r, f) => W.said('tag-delete', f),
      },
      'tag-push': {
        facts: async () => ({ name: str(b.name), remote: b.remote ? str(b.remote) : await defaultRemote(dir, (await branchFacts(dir)).branch) }),
        title: (f) => W.title('tag-push', f),
        run: ({ signal, progress }, f) => {
          if (!f.remote) throw new GitError('no-remote');
          return pushTag({ dir, name: f.name, remote: f.remote, signal, onProgress: progress });
        },
        said: (r, f) => W.said('tag-push', f),
      },
      'stash-save': {
        facts: async () => {
          // One part (card 60a28b402c67eb2b, capability git-stash-parts): what 'staged' | 'unstaged', files to name some.
          if (b.what !== undefined || b.files !== undefined) {
            if (b.what !== 'staged' && b.what !== 'unstaged') throw new GitError('bad-input', 'what is staged or unstaged.');
            if (b.files !== undefined && (!Array.isArray(b.files) || !b.files.length || b.files.some((x) => typeof x !== 'string' || !x))) throw new GitError('bad-input', 'files is a list of paths.');
            return { what: b.what, files: b.files ? b.files.length : 0, named: b.files ? b.files.map(String) : null };
          }
          const rows = await changedFileRows(dir);
          return { files: rows.tracked.length + (b.untracked ? rows.untracked.length : 0) };
        },
        run: ({ signal }, f) => (f.what
          ? stashPart({ dir, what: f.what, files: f.named, message: str(b.message), signal })
          : stashSave({ dir, message: str(b.message), untracked: !!b.untracked, signal })),
        said: (r, f) => (f.what ? W.said('stash-save', { what: f.what, files: r.files, name: r.one || '' }) : W.said('stash-save', f)),
      },
      'stash-apply': {
        facts: () => ({ hash: checkHash(str(b.hash)) }),
        run: ({ signal }, f) => stashApply({ dir, hash: f.hash, signal }),
        said: () => W.said('stash-apply'),
      },
      'stash-pop': {
        facts: () => ({ hash: checkHash(str(b.hash)) }),
        run: ({ signal }, f) => stashPop({ dir, hash: f.hash, signal }),
        said: () => W.said('stash-pop'),
      },
      'stash-drop': {
        always: true,
        facts: () => ({ hash: checkHash(str(b.hash)) }),
        preview: (f) => previewDropStash({ dir, hash: f.hash }),
        run: ({ signal, token }, f) => stashDrop({ dir, hash: f.hash, token, signal }),
        said: () => W.said('stash-drop'),
      },
      'stash-branch': {
        facts: () => ({ hash: checkHash(str(b.hash)), name: checkRefName(str(b.name), { what: 'branch' }) }),
        run: ({ signal }, f) => stashBranch({ dir, hash: f.hash, branch: f.name, signal }),
        said: (r, f) => W.said('stash-branch', f),
      },
      fetch: {
        facts: () => ({ remote: b.remote ? str(b.remote) : null, prune: b.prune !== false }),
        title: (f) => W.title('fetch', f),
        async run({ signal, progress }, f) {
          const before = new Map((await remoteBranches(dir)).map((x) => [x.name, x.hash]));
          const r = await fetch({ dir, remote: f.remote, prune: f.prune, signal, onProgress: progress });
          const after = await remoteBranches(dir);
          const moved = after.filter((x) => before.get(x.name) !== x.hash);
          let commits = 0;
          if (moved.length) {
            const n = await git(dir, ['rev-list', '--count', '--stdin'], { input: [...moved.map((x) => x.hash), ...[...before.values()].map((h) => '^' + h)].join('\n') + '\n', signal }).catch(() => null);
            commits = n ? +n.stdout.trim() || 0 : 0;
          }
          return { ...r, branches: moved.filter((x) => !before.has(x.name)).length, commits, moved: moved.length + [...before.keys()].filter((k) => !after.some((x) => x.name === k)).length };
        },
        said: (r, f) => W.said('fetch', { remote: f.remote || 'The remote', branches: r.branches, commits: r.commits, moved: r.moved }),
      },
      pull: {
        facts: async () => {
          const { branch, upstream } = await branchFacts(dir);
          const how = b.how ? { ff: 'ff-only', merge: 'merge', rebase: 'rebase' }[b.how] : await pullSetting(dir, branch);
          if (b.how && !how) throw new GitError('bad-input', 'how is ff, merge or rebase.');
          return { branch, upstream, how: how || 'ff-only' };
        },
        title: (f) => W.title('pull', f),
        async run({ signal, progress, cancellable }, f) {
          const r = await pull({ dir, mode: f.how, signal, onProgress: progress, cancellable });
          return { ...r, commits: r.commits || 0 };
        },
        said: (r, f) => W.said('pull', { outcome: r.outcome, commits: r.commits, branch: f.branch }),
      },
      push: {
        facts: async () => {
          const st = await branchFacts(dir);
          const branch = b.branch ? str(b.branch) : st.branch;
          if (!branch) throw new GitError('bad-input', 'HEAD is detached: check out a branch to push.');
          const upstream = branch === st.branch ? st.upstream : (await quiet(out(dir, ['for-each-ref', '--format=%(upstream:short)', `refs/heads/${branch}`]), '')).trim() || null;
          // A remote chosen by name (Push to…) wins, and needs no upstream.
          const chosen = b.remote ? checkRefName(str(b.remote), { what: 'remote' }) : null;
          if (chosen && !(await listRemotes(dir)).some((x) => x.name === chosen)) throw new GitError('no-remote', `There is no remote called ${chosen}.`);
          // Where git itself would push (F1): pushRemote, pushDefault, the upstream's remote; an
          // upstream of another name answers other-name here, before anything is pushed.
          let place = null;
          try { place = await pushTarget(await topOf(dir), { remote: chosen, branch, setUpstream: !!b.setUpstream }); } catch (e) { if (e.code !== 'no-remote' && e.code !== 'no-upstream') throw e; }
          const remote = place ? place.remote : chosen;
          return { branch, upstream, remote, dst: place ? place.dst : branch, onUpstream: !!place?.hasUpstream, chosen: !!chosen, force: !!b.force, setUpstream: !!b.setUpstream };
        },
        title: (f) => W.title('push', f),
        always: !!b.force,
        async preview(f) {
          if (!f.force) return null;
          const p = await previewPush({ dir, branch: f.branch, remote: f.remote, setUpstream: f.setUpstream });
          // Asked to force: the force-push question even when nothing on the remote is lost (4.2, None).
          if (p.state === 'diverged') return p;
          return { ...p, ...W.ask('forcePush', { upstream: `${p.remote}/${p.dst}`, remote: p.remote, commits: 0 }), danger: false };
        },
        async run({ signal, progress, token }, f) {
          if (!f.remote) throw new GitError('no-remote');
          if (!f.upstream && !f.setUpstream && !f.chosen) throw new GitError('no-upstream', '', '', { branch: f.branch, remote: f.remote });
          const p = await previewPush({ dir, branch: f.branch, remote: f.remote, setUpstream: f.setUpstream });
          const r = await push({ dir, branch: f.branch, remote: f.remote, setUpstream: f.setUpstream, tags: !!b.tags, lease: f.force, token: f.force ? token : null, signal, onProgress: progress });
          return { ...r, commits: p.going.length + (p.moreGoing || 0), upstream: `${r.remote}/${r.dst}`, forced: f.force && p.state === 'diverged' };
        },
        said: (r) => W.said('push', r),
      },
      // A commit as an act (capability git-commit-act, F201): a job like the others, so a hook that runs long
      // can be cancelled, and everything behind it answers busy.
      commit: {
        facts: () => {
          const message = str(b.message);
          if (!message.trim()) throw new GitError('bad-input', 'A commit needs a message.');
          return { message, all: !!b.all };
        },
        title: () => W.title('commit'),
        run: ({ signal }, f) => commit({ dir, message: f.message, all: f.all, signal }),
        said: (r) => W.said('commit', { short: r.short, subject: r.subject }),
      },
      amend: {
        facts: async () => {
          const h = await headHash(dir);
          // expect (contract 3): the full HEAD hash the person saw; another HEAD answers 409 stale.
          const expect = b.expect == null || b.expect === '' ? '' : str(b.expect).toLowerCase();
          if (expect && !/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(expect)) throw new GitError('bad-input', 'expect is a full commit hash.');
          if (expect && h !== expect) throw new GitError('stale', '', '', { head: h || null, http: 409 });
          return { h, staged: b.staged !== false, expect };
        },
        async preview(f) {
          if (!f.h) throw new GitError('no-commits');
          const on = (await quiet(out(dir, ['branch', '-r', '--contains', f.h, '--format=%(refname:short)']), '')).split(/\r?\n/).filter(Boolean);
          if (!on.length) return null;
          return question('amend', W.ask('amendPushed', { remote: on[0].split('/')[0] }), { h: f.h, on }, { danger: true });
        },
        async run({ signal }, f) {
          if (f.staged) return commit({ dir, message: str(b.message), amend: true, expect: f.expect, signal });
          return withRepoLock(dir, async () => {
            if (f.expect) await expectHead(dir, f.expect);
            const msg = str(b.message);
            await git(dir, ['commit', '--amend', '--only', ...(msg.trim() ? ['-F', '-'] : ['--no-edit'])], { write: true, signal, input: msg.trim() ? msg : undefined });
            const c = parseCommits(await out(dir, ['log', '-1', `--format=${COMMIT_FORMAT}`]))[0];
            return { hash: c.hash, short: c.short, subject: c.subject };
          });
        },
        said: (r) => W.said('amend', { short: r.short }),
      },
      lines: {
        facts: () => {
          const to = str(b.to || 'stage');
          if (!b.file || !b.diff || !Array.isArray(b.hunks) || !b.hunks.length) throw new GitError('bad-input', 'Say the file, the diff and which hunks.');
          return { file: str(b.file), of: str(b.of || 'work'), to };
        },
        always: b.to === 'discard',
        async preview(f) {
          if (f.to !== 'discard') return null;
          let n = 0;
          for (const ctx of [3, 'all']) {
            const d = await fileDiff(dir, { file: f.file, of: f.of, context: ctx });
            if (d.token !== b.diff) continue;
            for (const want of b.hunks) {
              const h = d.hunks.find((x) => x.id === want.id);
              if (!h) continue;
              n += Array.isArray(want.lines) ? want.lines.filter((i) => h.lines[i] && h.lines[i].k !== ' ' && h.lines[i].k !== '\\').length : h.lines.filter((l) => l.k === '+' || l.k === '-').length;
            }
            return question('lines', W.ask('discardLines', { lines: n, file: f.file }), { diff: b.diff, hunks: b.hunks });
          }
          throw new GitError('stale', '', '', { diff: await fileDiff(dir, { file: f.file, of: f.of }) });
        },
        async run(_, f) {
          let last = null;
          for (const context of [3, 'all']) {
            try { const r = await applyLines(dir, { file: f.file, of: f.of, to: f.to, diff: b.diff, hunks: b.hunks, context }); return { ...r, lines: r.applied }; } catch (e) {
              if (e.code !== 'stale') throw e;
              last = e;
            }
          }
          throw last;
        },
        said: (r, f) => W.said('lines', { to: f.to, lines: r.lines }),
      },
      discard: {
        always: true,
        facts: async () => {
          let files = Array.isArray(b.files) ? b.files.map(String) : b.file ? [String(b.file)] : [];
          if (b.all) { const rows = await changedFileRows(dir); files = [...(await fileStatus(dir)).unstaged.map((x) => x.path), ...rows.untracked.map((x) => x.file)]; }
          if (!files.length) throw new GitError('bad-input', 'Say which files.');
          return { files: [...new Set(files)] };
        },
        preview: (f) => previewDiscard(dir, { files: f.files }),
        run: ({ token }, f) => discard(dir, { files: f.files, token }),
        said: (r) => W.said('discard', { files: r.files }),
      },
      resolve: {
        facts: () => ({ file: str(b.file), how: str(b.how || (b.choices ? 'parts' : '')) }),
        async run(_, f) {
          // The conflict's token is required (contract 4) and checked inside the lock (F25):
          // without it, or for a file that changed since, the answer is stale with the conflict now.
          const guard = async () => {
            const cur = await conflictRoute(loc, f.file);
            if (!b.conflict || b.conflict !== cur.token) throw new GitError('stale', '', '', { conflict: cur });
          };
          const how = f.how;
          const one = { dir, file: f.file, guard };
          let r;
          if (how === 'parts') r = await resolveFile({ ...one, choices: b.choices });
          else if (how === 'a' || how === 'b') r = await resolveFile({ ...one, take: how });
          else if (how === 'keep' || how === 'delete') r = await resolveFile({ ...one, action: how });
          // Markers kept as written only because the person said so (anyway); never through a link.
          else if (how === 'text') r = await resolveFile({ ...one, text: str(b.text), anyway: !!b.anyway });
          else throw new GitError('bad-input', 'how is parts, a, b, text, keep or delete.');
          return r;
        },
        said: (r, f) => W.said('resolve', { file: f.file, left: r.left }),
      },
      unresolve: {
        facts: () => ({ file: str(b.file) }),
        run: (_, f) => unresolve({ dir, file: f.file }),
        said: (r, f) => W.said('unresolve', f),
      },
      continue: {
        facts: async () => ({ kind: (await quiet(currentOp(dir), null))?.kind || ((await stashStop(dir)) ? 'conflicts' : null) }),
        async run({ signal }, f) {
          if (f.kind === 'conflicts') {
            const st = await fileStatus(dir);
            if (st.conflicted.length) throw new GitError('unresolved', '', '', { files: st.conflicted.map((x) => x.path) });
            stashStops.delete(dir);
            return { done: true, operation: null, head: await headHash(dir) };
          }
          return continueOp({ dir, message: b.message ? str(b.message) : null, signal });
        },
        said: (r, f) => W.said('continue', { kind: f.kind, done: r.done }),
      },
      skip: {
        always: true,
        facts: async () => {
          const op = await quiet(currentOp(dir), null);
          if (!op) throw new GitError('nothing-in-progress');
          const subject = op.current ? (await quiet(out(dir, ['log', '-1', '--format=%s', op.current, '--']), '')).trim() : '';
          // What Skip puts back, named in the question: a rebase's skip (and a cherry-pick's or revert's before
          // git 2.23, a reset --hard) takes every change back to the last commit, the person's own unstaged edits
          // to other files too; a cherry-pick's or revert's own --skip only the step's, staged and in conflict.
          const st = await fileStatus(dir);
          const hard = op.kind === 'rebase' || op.kind === 'am' || !(await gitAtLeast(2, 23));
          const seen = new Set(), files = [];
          for (const x of [...st.conflicted, ...st.staged, ...(hard ? st.unstaged : [])]) {
            if (seen.has(x.path)) continue;
            seen.add(x.path);
            files.push({ file: x.path, status: x.status === 'unmerged' ? 'conflicted' : x.status, add: x.add || 0, del: x.del || 0 });
          }
          const own = hard ? st.unstaged.filter((x) => !st.staged.some((y) => y.path === x.path) && !st.conflicted.some((y) => y.path === x.path)).length : 0;
          return { op, subject, files, own };
        },
        preview: (f) => (f.op.kind === 'merge' || f.op.kind === 'conflicts' ? null
          : question('skip', W.ask('skip', { subject: f.subject, own: f.own }), { op: f.op, files: f.files.map((x) => [x.file, x.status, x.add, x.del]) }, { files: f.files })),
        run: ({ signal }) => skipOp({ dir, signal }),
        said: (r, f) => W.said('skip', f),
      },
      abort: {
        always: true,
        facts: async () => ({ kind: (await quiet(currentOp(dir), null))?.kind || ((await stashStop(dir)) ? 'conflicts' : null) }),
        async preview(f) {
          if (!f.kind) throw new GitError('nothing-in-progress');
          // A stash apply that stopped: only the stash's own files go back, exactly as listed (F7, F134, F151).
          if (f.kind === 'conflicts') {
            const s = await stashStop(dir);
            return previewAbortStash({ dir, stop: s && s.indexBefore ? s : null });
          }
          return previewAbort({ dir });
        },
        async run({ signal, token }, f) {
          if (f.kind === 'conflicts') {
            const s = await stashStop(dir);
            const r = await abortStash({ dir, stop: s && s.indexBefore ? s : null, token, signal });
            stashStops.delete(dir);
            return r;
          }
          stashStops.delete(dir);
          return abortOp({ dir, token, signal });
        },
        said: (r, f) => W.said('abort', f),
      },
    };
  }

  /** The act, checked, with its preview: { def, facts, preview } or throws (confirm, stale, bad-input). */
  async function prepare(b, loc, { asking = false } = {}) {
    const act = String(b.act || '');
    const table = acts(b, loc.dir, loc);
    const def = Object.prototype.hasOwnProperty.call(table, act) ? table[act] : null;
    if (!def) throw new GitError('bad-input', `There is no act ${act || '(none)'}.`);
    const facts = def.facts ? await def.facts() : {};
    let preview = null;
    if (asking && def.form) preview = await def.form(facts);
    else if (def.preview) preview = await def.preview(facts);
    return { act, def, facts, preview };
  }

  function needsAsking(def, preview) {
    if (!preview || preview.quiet) return false;
    return preview.ask || def.always || preview.danger || (preview.files?.length || 0) + (preview.commits?.length || 0) > 0;
  }

  async function doAct(b, loc) {
    const { act, def, facts, preview } = await prepare(b, loc);
    if (needsAsking(def, preview)) {
      if (!b.token) throw new GitError(preview.stale ? 'stale' : 'confirm', '', '', { preview });
      if (b.token !== preview.token) throw new GitError('stale', '', '', { preview });
    }
    const dir = loc.dir;
    await refuseBusy(dir);
    const meta = { project: loc.alias, repo: loc.repo, act, dir, said: '', result: null, error: null };
    const title = def.title ? def.title(facts) : W.title(act, facts);
    // Cancel for every act that reaches a remote (F12).
    const net = ['fetch', 'pull', 'push', 'remote-branch-delete', 'tag-push', 'commit', 'amend'].includes(act)
      || (['branch-delete', 'tag-delete'].includes(act) && !!facts.remote) || (act === 'tag-create' && !!facts.push);
    const job = runJob({ dir, kind: act, title, canCancel: net }, async (ctl) => {
      try {
        const r = await def.run({ ...ctl, token: b.token || null, preview }, facts);
        meta.said = def.said ? def.said(r || {}, facts) : W.said(act, facts);
        meta.result = r ?? null;
        return r;
      } catch (e) {
        if (e?.code === 'conflict' && (act === 'stash-apply' || act === 'stash-pop')) stashStops.set(dir, e.stop || true);
        const f = await failure(e, loc, { ...facts, act });
        meta.error = f.body;
        meta.status = e?.http || null; // only an error that asks for its own status (contract 3)
        throw e;
      } finally {
        changed(loc);
      }
    });
    opMeta.set(job.id, meta);
    setTimeout(() => opMeta.delete(job.id), 11 * 60 * 1000).unref?.();
    let timer;
    const settled = await Promise.race([
      job.done.then(() => 'done', () => 'failed'),
      new Promise((r) => { timer = setTimeout(() => r('running'), ANSWER_AFTER_MS); }),
    ]);
    clearTimeout(timer);
    const rv = await quiet(repoRev(dir), null);
    if (settled === 'failed') {
      // Within the 2 s a failure is a plain answer; the operation is still there to be asked about.
      const j = jobOf(job.id);
      if (j?.state === 'cancelled') return { ...meta.error, ok: false, code: 'cancelled', error: W.errorText('cancelled'), rev: rv };
      const body = { ...(meta.error || (await failure(new GitError('git'), loc)).body), rev: rv };
      // A failure with its own status (contract 3's 409 stale) keeps it.
      if (meta.status) throw new HttpError(meta.status, body);
      return body;
    }
    return { ok: true, rev: rv, op: shapeOp(jobOf(job.id)) };
  }

  // ─── A collaborator never stages or commits a repository inside their worktree (F183) ───

  /** Refuse when what would be staged holds a nested repository, or a submodule's pointer. */
  async function refuseNested(dir, files) {
    const list = (Array.isArray(files) ? files : [files]).map(String).filter(Boolean);
    if (!list.length) return;
    const spec = list.map((f) => ':(literal)' + checkPath(dir, f));
    // An untracked repository is listed with a slash at its end, as a folder git does not go into.
    const others = splitZ((await gitPaths(dir, ['ls-files', '-z', '--others', '--exclude-standard'], spec)).stdout);
    const nested = others.filter((f) => f.endsWith('/'));
    // A tracked submodule's pointer (mode 160000), changed or not.
    const links = splitZ((await gitPaths(dir, ['ls-files', '-z', '-s'], spec)).stdout).filter((l) => l.startsWith('160000 ')).map((l) => l.split('\t')[1]);
    const all = [...nested.map((f) => f.replace(/\/$/, '')), ...links];
    if (all.length) throw refuse(403, `${all[0]} is a repository of its own: it cannot be staged here.`, 'nested-repo');
  }

  /**
   * Refuse to stage a file that a filter stores in another form (git-lfs): filters are off in a collaborator's
   * worktree (F226), so it would go in whole.
   */
  async function refuseFiltered(dir, files) {
    const list = (Array.isArray(files) ? files : [files]).map(String).filter(Boolean);
    if (!list.length) return;
    const spec = list.map((f) => ':(literal)' + checkPath(dir, f));
    const names = splitZ((await gitPaths(dir, ['ls-files', '-z', '--modified', '--others', '--exclude-standard'], spec)).stdout);
    const hit = (await filteredFiles(dir, names.filter((f) => existsSync(join(dir, f)))))[0];
    if (hit) throw refuse(403, `${hit.file} is kept through the git filter ${hit.filter}, which does not run in a collaborator's folder. Commit it from the chat instead.`, 'filtered');
  }

  /** Refuse a commit when the index holds a submodule pointer that HEAD does not. */
  async function refuseNestedStaged(dir) {
    const inIndex = splitZ(await out(dir, ['ls-files', '-z', '-s'])).filter((l) => l.startsWith('160000 ')).map((l) => l.slice(7));
    if (!inIndex.length) return;
    const inHead = new Set(splitZ(await quiet(out(dir, ['ls-tree', '-r', '-z', 'HEAD']), '')).filter((l) => l.startsWith('160000 commit ')).map((l) => { const [m, t] = l.split('\t'); return `${m.split(' ')[2]} 0\t${t}`; }));
    const added = inIndex.filter((x) => !inHead.has(x));
    if (added.length) throw refuse(403, `${added[0].split('\t')[1]} is a repository of its own: it cannot be committed here.`, 'nested-repo');
  }

  // ─── Today's writes, on the engine ───

  async function legacyWrite(path, b, loc) {
    const dir = loc.dir;
    switch (path) {
      case '/api/git/stage':
        if (loc.confined) await refuseNested(dir, b.files || []);
        if (isConfinedDir(dir)) await refuseFiltered(dir, b.files || []);
        await stage(dir, { files: b.files || [] }); break;
      case '/api/git/unstage': await unstage(dir, { files: b.files || [] }); break;
      case '/api/git/commit':
        if (loc.confined) await refuseNestedStaged(dir);
        await commit({ dir, message: b.message }); break;
      case '/api/git/push': {
        // As plain `git push` would (F1): git's own choice of remote and branch there.
        const { branch, upstream } = await branchFacts(dir);
        if (!(await listRemotes(dir)).length) throw new GitError('no-remote');
        if (!upstream) throw new GitError('no-upstream', '', '', { branch });
        await push({ dir, branch });
        break;
      }
      case '/api/git/pull': {
        const { branch } = await branchFacts(dir);
        const r = await pull({ dir, mode: (await pullSetting(dir, branch)) || 'ff-only' });
        const n = r.commits || 0;
        changed(loc);
        return { ok: true, output: W.said('pull', { outcome: r.outcome, commits: n, branch }), rev: await repoRev(dir) };
      }
      case '/api/git/discard': {
        // Today's discard: the file back to HEAD, or deleted when untracked (the act `discard` is the careful one).
        // One file only (F11): never '.', the repository itself or a folder, which once deleted
        // the whole repository, .git included, or a nested one with it.
        const rel = checkPath(dir, String(b.file || ''));
        const full = join(dir, rel);
        if (!rel || rel === '.' || rel.split('/').includes('.git')) throw new GitError('bad-path', 'Discard one file at a time.');
        let ls = null;
        try { ls = lstatSync(full); } catch {}
        if (ls && ls.isDirectory()) throw new GitError('bad-path', 'That is a folder: discard its files one at a time.');
        await withRepoLock(dir, async () => {
          const st = splitZ(await out(dir, ['status', '--porcelain', '-z', '--untracked-files=all', '--', ':(literal)' + rel]));
          if (st.includes('?? ' + rel)) {
            // Deleted only as the very file status lists as untracked: the file or link itself, never a folder.
            if (ls) rmSync(full, { force: true, recursive: false });
          } else if (st.length) {
            // Never through the person's untracked files where its folder was (F184).
            const way = await untrackedInWayOf(dir, [rel]);
            if (way.files.length) throw new GitError('dirty', '', '', { files: way.files, untracked: true });
            await git(dir, ['checkout', 'HEAD', '--', ':(literal)' + rel], { write: true });
          } else throw new GitError('not-found', 'That file has no changes to discard.', '', { what: 'changes' });
        });
        break;
      }
      case '/api/git/stageHunk':
        await withRepoLock(dir, () => git(dir, ['apply', '--cached', '--recount', '--allow-empty', '-'], { write: true, input: String(b.patch) }));
        break;
      default: return null;
    }
    changed(loc);
    return { ok: true, rev: await repoRev(dir) };
  }

  const LEGACY_WRITES = new Set(['/api/git/stage', '/api/git/unstage', '/api/git/commit', '/api/git/push', '/api/git/pull', '/api/git/discard', '/api/git/stageHunk']);

  // ─── The router ───

  /**
   * Handle one /api/git/* request. → true when it was one of ours.
   * ctx: { path, url, principal, getProject }
   */
  async function handle(req, res, ctx) {
    const { path, url } = ctx;
    if (!path.startsWith('/api/git/')) return false;
    const q = url.searchParams;
    const params = { project: q.get('project'), repo: q.get('repo'), worktree: q.get('worktree') };

    if (req.method === 'GET') {
      const reads = {
        '/api/git/repos': async (loc) => {
          const { list, truncated } = await reposOf(loc, { fresh: q.get('fresh') === '1' });
          const rv = await listRev(loc, list);
          if (q.get('since') && q.get('since') === rv) return { ok: true, same: true, rev: rv };
          const repos = await Promise.all(list.map((r) => slot(() => entryOf(loc, r, { confined: loc.confined }))));
          const labels = repoLabels(repos);
          return { ok: true, rev: rv, truncated, repos: repos.map((r, i) => ({ ...r, label: labels[i] })) };
        },
        '/api/git/info': (loc) => info(loc, { since: q.get('since') }),
        '/api/git/diff': (loc) => (q.get('parts') === '1' ? partsDiff(loc, q) : legacyDiff(loc, q.get('file') || '', q.get('cached') === '1')),
        '/api/git/log': async (loc) => ({ ok: true, ...(await gitLog(loc.dir, { limit: q.get('limit'), skip: q.get('skip') })) }),
        '/api/git/show': async (loc) => {
          const h = q.get('hash');
          if (q.get('parts') === '1') return showParts(loc, h, q.get('against'));
          if (loc.confined && /^[0-9a-f]{4,64}$/i.test(String(h || '')) && !(await onOwnBranch(loc.dir, h))) throw refuse(403, 'That commit is not on your branch');
          return { ok: true, commit: await gitShow(loc.dir, h) };
        },
        '/api/git/graph': (loc) => graphRoute(loc, q),
        '/api/git/refs': (loc) => refsRoute(loc),
        '/api/git/stash': (loc) => stashRoute(loc),
        '/api/git/compare': (loc) => compareRoute(loc, q.get('from'), q.get('to')),
        '/api/git/file-history': (loc) => historyRoute(loc, q.get('file'), q.get('cursor')),
        '/api/git/blame': (loc) => blameRoute(loc, q),
        '/api/git/conflicts': (loc) => conflictsRoute(loc),
        '/api/git/conflict': (loc) => conflictRoute(loc, q.get('file')),
      };
      if (path === '/api/git/op') {
        const j = jobOf(jobId(q.get('id')));
        if (!j || !opMeta.has(j.id)) return json(res, { ok: false, error: 'That operation is not known here', code: 'not-found' }), true;
        if (ctx.getProject && !ctx.getProject(opMeta.get(j.id).project)) return json(res, { ok: false, error: 'Project not found' }, 404), true;
        return json(res, { ok: true, rev: await quiet(repoRev(opMeta.get(j.id).dir), null), op: shapeOp(j) }), true;
      }
      const fn = reads[path];
      if (!fn) return false;
      let loc = null;
      try {
        // The list is of a folder that need not be a repository itself (a project holding several).
        loc = await locate(params, ctx, { needRepo: path !== '/api/git/repos' });
        json(res, await fn(loc));
      } catch (e) {
        const f = await failure(e, loc);
        json(res, f.body, f.status);
      }
      return true;
    }

    if (req.method === 'POST') {
      if (!LEGACY_WRITES.has(path) && !['/api/git/do', '/api/git/preview', '/api/git/cancel'].includes(path)) return false;
      let b;
      try { b = JSON.parse(await readBody(req) || '{}'); } catch { json(res, { ok: false, error: 'That request is not complete', code: 'bad-input' }, 400); return true; }
      if (path === '/api/git/cancel') {
        const j = jobOf(jobId(b.id));
        const m = j && opMeta.get(j.id);
        if (!m || !ctx.getProject(m.project)) { json(res, { ok: false, error: 'That operation is not known here', code: 'not-found' }); return true; }
        const okay = cancelJob(j.id);
        json(res, okay ? { ok: true } : { ok: false, error: 'It cannot be cancelled now', code: 'git' });
        return true;
      }
      // Today's answers for what today's routes refused as incomplete.
      if (path === '/api/git/commit' && (!ctx.getProject(b.project) || !b.message)) { json(res, { ok: false, error: 'Missing project or message' }, 400); return true; }
      if (path === '/api/git/stageHunk' && (!ctx.getProject(b.project) || !b.patch)) { json(res, { ok: false, error: 'Missing project or patch' }, 400); return true; }
      let loc = null;
      const where = { project: b.project, repo: b.repo, worktree: b.worktree };
      try {
        loc = await locate(where, ctx);
        let body;
        if (LEGACY_WRITES.has(path)) { await refuseBusy(loc.dir); body = await legacyWrite(path, b, loc); }
        else if (path === '/api/git/preview') {
          const p = await prepare(b, loc, { asking: true });
          body = { ok: true, preview: shapePreview(p.preview, p.act) };
        } else body = await doAct(b, loc);
        json(res, body);
      } catch (e) {
        const f = await failure(e, loc, { act: b.act });
        json(res, f.body, f.status);
      }
      return true;
    }
    return false;
  }

  return { handle: (req, res, ctx) => confinedRequest(() => handle(req, res, ctx)), worktreeRoots: () => worktreeRoots(dataDir) };
}
