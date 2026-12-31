/**
 * worktrees.js — a project's git worktrees: read, made, removed and cleaned up
 * (docs/worktrees.md, docs/build/next-4.md B and C).
 *
 * Git is the only record. The rows come from git's own records
 * (worktree-records.js, no git), and each worktree's status from one
 * `git status` in it, four at a time for every client together, one read per
 * project at once (a second asker joins the first). Nothing here runs on a
 * timer: a client asks when it shows the rows, and on the `worktrees` event.
 *
 * Who made a worktree comes from where it lives (worktree-roots.js) and, for a
 * factory run, a collaborator and a worker chat, from what the server knows
 * of them now (the hooks given). Nothing is stored.
 *
 * Remove never loses anything unlisted: what is uncommitted or untracked,
 * what git ignores and would delete with it (.env), and the commits only a
 * detached worktree holds are listed first, with a token of what was listed;
 * removing them needs that token, and a list that changed since is `stale`.
 * It refuses, in the same breath as removing, while anything runs in it.
 */

import { existsSync, mkdirSync, readdirSync, lstatSync, readFileSync, rmdirSync, rmSync, realpathSync } from 'node:fs';
import { join, resolve, relative, isAbsolute, sep } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { readdir, lstat } from 'node:fs/promises';

import { git, checkRefName, withRepoLock, mainGone, isConfinedDir } from './git/run.js';
import { SKIP_NAMES } from './git/discover.js';
import { mainCommonDir, listRecords, readRecord, recordNames, forgetCounts, worktreeCount } from './worktree-records.js';
import { kindOfDir, projectWorktreesRoot, isInside } from './worktree-roots.js';
import { markRemoving, splitWorktreeAlias } from './project-store.js';

export const KIND_ORDER = ['crundi', 'hand', 'factory', 'collaborator', 'worker'];
const LIST_MAX = 200;        // files listed in a remove preview; the rest are counted
const LOOSE_MAX = 50;
const TAG_MAX = 2000;       // files inside an ignored folder its token entry covers
const STATUS_SLOTS = 4;
const STATUS_ARGS = ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=normal'];
const DEVICE_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/**
 * Does a factory run still hold its worktree? While the run is known and has no outcome — merged, kept or
 * discarded — a stopped or failed one too: its work waits on the owner (changed after the plan's review, 4).
 */
export function runHolds(run) {
  if (!run) return false;
  const ENDS = ['merged', 'kept', 'discarded'];
  return !(ENDS.includes((run.outcome && run.outcome.how) || '') || ENDS.includes(run.status));
}

class WtError extends Error {
  constructor(status, code, message, extra = {}) { super(message); this.status = status; this.code = code; Object.assign(this, extra); }
}

const fwd = (p) => String(p || '').split(sep).join('/');

/** A worktree's place in few words: under ~ when it is, else the path. Forward slashes. */
function shortOf(dir, h) {
  const r = relative(resolve(h), resolve(dir));
  if (r === '') return '~';
  if (r && !r.startsWith('..') && !isAbsolute(r)) return `~/${fwd(r)}`;
  return fwd(dir);
}

/**
 * The folder name for a branch (next-4.md C): everything outside [A-Za-z0-9._-] as `-`, runs of `-` one, `.` and
 * `-` off both ends, 60 at most, a Windows device name with `-1` after it, `worktree` when nothing is left.
 */
export function folderNameFor(branch) {
  let n = String(branch || '').replace(/[^A-Za-z0-9._-]/g, '-').replace(/-+/g, '-').replace(/^[.-]+|[.-]+$/g, '');
  n = n.slice(0, 60).replace(/[.-]+$/, '');
  if (DEVICE_RE.test(n)) n += '-1';
  return n || 'worktree';
}

/** The first of name, name-2, name-3… that is neither a folder in `parentDir` nor a record (letter case aside). */
export function freeName(name, parentDir, commonDir) {
  const taken = new Set();
  try { for (const f of readdirSync(parentDir)) taken.add(f.toLowerCase()); } catch { /* no folder yet */ }
  for (const r of recordNames(commonDir)) taken.add(r.toLowerCase());
  if (!taken.has(name.toLowerCase())) return name;
  for (let i = 2; ; i++) { const n = `${name}-${i}`; if (!taken.has(n.toLowerCase())) return n; }
}

/** `git status --porcelain=v2 --branch -z` to { oid, head, upstream, ahead, behind, changes, untracked: [paths] }. */
export function parseStatusV2(raw) {
  const out = { oid: null, head: null, upstream: null, ahead: null, behind: null, changes: 0, untracked: [] };
  const parts = String(raw || '').split('\0');
  for (let i = 0; i < parts.length; i++) {
    const l = parts[i];
    if (!l) continue;
    if (l.startsWith('# branch.oid ')) { const v = l.slice(13); out.oid = /^[0-9a-f]+$/.test(v) ? v : null; }
    else if (l.startsWith('# branch.head ')) { const v = l.slice(14); out.head = v === '(detached)' ? null : v; }
    else if (l.startsWith('# branch.upstream ')) out.upstream = l.slice(18);
    else if (l.startsWith('# branch.ab ')) { const m = l.match(/\+(\d+) -(\d+)/); if (m) { out.ahead = +m[1]; out.behind = +m[2]; } }
    else if (l[0] === '1' || l[0] === 'u') out.changes++;
    else if (l[0] === '?') { out.changes++; out.untracked.push(l.slice(2)); }
    else if (l[0] === '2') { out.changes++; i++; } // a rename carries its old path next
  }
  return out;
}

/** `git status --porcelain=v1 -z` to [{ file, status }] (untracked, conflicted, added, deleted, renamed, modified). */
export function parseStatusV1(raw) {
  const rows = [];
  const parts = String(raw || '').split('\0');
  for (let i = 0; i < parts.length; i++) {
    const l = parts[i];
    if (!l || l.length < 4) continue;
    const xy = l.slice(0, 2); const file = l.slice(3);
    let status = 'modified';
    if (xy === '??') status = 'untracked';
    else if (xy === '!!') status = 'ignored';
    else if (xy.includes('U') || xy === 'AA' || xy === 'DD') status = 'conflicted';
    else if (xy.includes('R')) { status = 'renamed'; i++; }
    else if (xy.includes('C')) { status = 'added'; i++; }
    else if (xy.includes('A')) status = 'added';
    else if (xy.includes('D')) status = 'deleted';
    rows.push({ file, status });
  }
  return rows;
}

const OPS = [['MERGE_HEAD', 'merge'], ['rebase-merge', 'rebase'], ['rebase-apply', 'rebase'], ['CHERRY_PICK_HEAD', 'cherry-pick'], ['REVERT_HEAD', 'revert'], ['BISECT_LOG', 'bisect']];
/** The operation under way in a worktree, from its record's files (no git). */
function doingIn(commonDir, record) {
  const d = join(commonDir, 'worktrees', record);
  for (const [f, kind] of OPS) if (existsSync(join(d, f))) return kind;
  return null;
}

/**
 * The initialised submodules of a working folder, nested ones too, as paths from it (forward slashes): those
 * with a repository of their own checked out there. None without a .gitmodules (no git then).
 */
async function submodulesIn(dir) {
  if (!existsSync(join(dir, '.gitmodules'))) return [];
  const r = await git(dir, ['submodule', 'status', '--recursive'], { ok: [0, 1, 128], timeout: 30000 }).catch(() => null);
  const out = [];
  for (const l of (r ? r.stdout : '').split(/\r?\n/)) {
    // " <sha> path (describe)", "+<sha> …" moved on, "U…" conflicted, "-<sha> path" not initialised.
    const m = l.match(/^([ +U])[0-9a-f]{7,64} (.+?)(?: \([^()]*\))?$/);
    if (m && existsSync(join(dir, m[2], '.git'))) out.push(m[2]);
  }
  return out.slice(0, 50);
}

/** The branch a main working copy is on, from its HEAD file; null when detached. */
function branchOfCommon(commonDir) {
  try {
    const t = readFileSync(join(commonDir, 'HEAD'), 'utf8').trim();
    const m = t.match(/^ref:\s*refs\/heads\/(.+)$/);
    return m ? m[1] : null;
  } catch { return null; }
}

/**
 * @param {object} o
 * @param {(alias: string) => any} o.getProject   unscoped: answers a worktree's `<project>@<id>` too
 * @param {() => any[]} o.listProjects
 * @param {string} o.dataDir
 * @param {object} [o.owners]  { factoryRun(runId) → { name, status, running } | null,
 *   collaborator(dir) → { name, live } | null, workerChat(dir) → { pc, title, chat, exists } | null }
 * @param {(alias: string, dir: string) => { kind, id, title }[]} [o.busyIn]  chats, terminals and services running in it
 * @param {(alias: string, dir: string, { drop }) => { closed: string[], services: string[] }} [o.leftovers]
 *   its parked panes and stopped services; dropped when `drop`
 * @param {(event: string, data: object) => void} [o.broadcast]  to the owner's pages
 */
export function createWorktrees({
  getProject, listProjects = () => [], dataDir = '', owners = {}, busyIn = () => [],
  leftovers = () => ({ closed: [], services: [] }), broadcast = () => {}, home = homedir(),
} = {}) {
  const boot = randomBytes(3).toString('hex');
  const gens = new Map();      // project alias → { gen, hash }
  const inflight = new Map();  // project alias (and the one worktree read again) → { p, at } of the list being read
  const changes = new Map();   // project alias → how many times changed() was told (a read remembers it as `at`)
  const removing = new Set();  // worktree aliases a remove is under way for

  // Four status reads at once, for every client and project together.
  let reading = 0;
  const queue = [];
  function slot(fn) {
    return new Promise((done, fail) => {
      const go = () => { reading++; Promise.resolve().then(fn).then(done, fail).finally(() => { reading--; const n = queue.shift(); if (n) n(); }); };
      if (reading < STATUS_SLOTS) go(); else queue.push(go);
    });
  }

  function revFor(project, hash) {
    let g = gens.get(project);
    if (!g) { g = { gen: 1, hash }; gens.set(project, g); }
    else if (hash !== null && g.hash !== hash) { g.gen++; g.hash = hash; }
    return `${boot}.${g.gen}`;
  }

  /**
   * Something changed in this project's worktrees: the next list is read anew, and the owner's pages are told.
   * `worktree`: the alias of the one that changed (a git op, a turn end or a terminal's exit in it), so a page
   * reads that one again (server review F50, F51); none when the project itself changed (its branch moved).
   * `count`: how many it has now (its records, no git), so a page that never read its list updates the arrow from
   * the event alone instead of reading every project again (review F60 d).
   */
  function changed(project, worktree = '') {
    const key = String(project || '').toLowerCase();
    if (!key) return;
    const g = gens.get(key) || { gen: 0, hash: null };
    g.gen++;
    gens.set(key, g);
    changes.set(key, (changes.get(key) || 0) + 1);
    const p = getProject(key);
    let count;
    if (p && p.path) { forgetCounts(p.path); try { count = worktreeCount(p.path); } catch { count = undefined; } }
    const w = String(worktree || '').toLowerCase();
    broadcast('worktrees', { project: key, rev: `${boot}.${g.gen}`, ...(w && w.startsWith(`${key}@`) ? { worktree: w } : {}), ...(typeof count === 'number' ? { count } : {}) });
  }

  /** The project and its repository an alias (the project's or one of its worktrees') belongs to. */
  function projectOf(alias) {
    const p = alias ? getProject(String(alias)) : null;
    if (!p) throw new WtError(404, 'not-found', 'Project not found');
    const proj = p.parent ? getProject(p.parent) : p;
    if (!proj) throw new WtError(404, 'not-found', 'Project not found');
    return { asked: p, proj, alias: String(proj.alias).toLowerCase(), common: mainCommonDir(proj.path) };
  }

  function ownerOf(kind, parts, dir) {
    try {
      if (kind === 'factory') {
        const runId = parts[1] || '';
        const r = runId && owners.factoryRun ? owners.factoryRun(runId) : null;
        const who = parts[2] && parts[2] !== 'main' ? ` · ${parts[2]}` : '';
        // Two runs of one factory read apart (server review F10): the run's title, else its short id.
        const t = r ? String(r.title || '').split(/\r?\n/)[0].trim() : '';
        const run = t ? (t.length > 48 ? `${t.slice(0, 47)}…` : t) : r ? String(r.short || runId.replace(/^run_/, '').slice(-6)) : '';
        return { label: r ? `${r.name}${run ? ` · ${run}` : ''}${who}` : null, runId: runId || null, running: !!(r && r.running) };
      }
      if (kind === 'collaborator') {
        const c = owners.collaborator ? owners.collaborator(dir) : null;
        return { label: c ? c.name : null, running: !!(c && c.live) };
      }
      if (kind === 'worker') {
        const w = owners.workerChat ? owners.workerChat(dir) : null;
        return { label: w ? `${w.pc}${w.title ? ` · ${w.title}` : ''}` : null, chat: w ? w.chat : null, worker: w ? w.pc : null, running: !!(w && w.exists) };
      }
    } catch { /* a run, person or chat that cannot be read: no label */ }
    return { label: null };
  }

  /** A listed project whose folder is this one, or null. */
  function projectAt(dir, list) {
    for (const p of list) if (p.path && existsSync(p.path) && isInside(p.path, dir) && isInside(dir, p.path)) return String(p.alias).toLowerCase();
    return null;
  }

  /**
   * Branch, changes, ahead and behind of one worktree: one git status. Ahead and behind come from `ab` (one
   * for-each-ref for the whole repository, aheadBehind) when given; else from the status's upstream, and one
   * rev-list against the project's branch without one (as before, git older than 2.41). A detached one: rev-list.
   */
  async function statusOf(dir, projectBranch, ab = null) {
    const r = await git(dir, STATUS_ARGS, { timeout: 20000 });
    return statusFrom(dir, r.stdout, projectBranch, ab);
  }
  /** statusOf's answer from a status already read (one of statusMany's). */
  async function statusFrom(dir, raw, projectBranch, ab = null) {
    const st = parseStatusV2(raw);
    // Crundi's own files, untracked when its .gitignore lines could not be written (server review F20), are no change.
    const ours = st.untracked.filter((f) => crundiOnly(dir, f)).length;
    const out = { head: st.oid, branch: st.head, changes: st.changes - ours, ahead: st.ahead, behind: st.behind, against: st.upstream };
    const fromAb = st.head && ab ? abOf(ab, st.head, projectBranch) : null;
    if (fromAb) return Object.assign(out, fromAb);
    if (!out.against) {
      out.against = projectBranch && projectBranch !== st.head ? projectBranch : null;
      out.ahead = null; out.behind = null;
      if (out.against && st.oid) {
        const c = await git(dir, ['rev-list', '--left-right', '--count', `refs/heads/${out.against}...HEAD`], { timeout: 20000, ok: [0, 128] });
        const m = c.stdout.trim().match(/^(\d+)\s+(\d+)$/);
        if (m) { out.behind = +m[1]; out.ahead = +m[2]; } else out.against = null;
      }
    }
    return out;
  }

  /**
   * The status of many worktrees from one git (review F63): `git for-each-repo` runs each one's status in turn,
   * so this server starts one program for them all instead of one each (a start costs it some milliseconds of
   * its own time, whatever the slots). Their outputs come in the order asked, each from its "# branch.oid" line.
   * -> [raw status per dir] or null when that cannot be told apart (one failed, an older git): then each is read
   * on its own. Confined folders never come here (their git is set up per folder).
   */
  let manyOff = false;
  async function statusMany(repoDir, dirs) {
    if (manyOff || dirs.length < 2) return null;
    // A key of this call's own (review F93): for-each-repo reads it from every config scope, the repository's own
    // .git/config too, where a fixed key could be planted to name other folders.
    const key = `crundi.wt${randomBytes(8).toString('hex')}`;
    const cfg = dirs.flatMap((d) => ['-c', `${key}=${d}`]);
    const r = await git(repoDir, [...cfg, 'for-each-repo', `--config=${key}`, ...STATUS_ARGS], { ok: [0, 1, 128, 129], timeout: 20000 + dirs.length * 2000 }).catch(() => null);
    if (!r) return null;
    if (r.code !== 0 && /for-each-repo/.test(String(r.stderr || '')) && !String(r.stdout)) { manyOff = true; return null; }
    const groups = [];
    for (const e of String(r.stdout).split('\0')) {
      if (!e) continue;
      if (e.startsWith('# branch.oid ')) groups.push([]);
      if (!groups.length) return null;
      groups[groups.length - 1].push(e);
    }
    if (r.code !== 0 || groups.length !== dirs.length) return null;
    return groups.map((g) => g.join('\0') + '\0');
  }

  /**
   * Ahead and behind of every local branch, in one git call (server review F51): against its upstream when it has
   * one (upstream:track), else against the project's branch (ahead-behind, git 2.41 and later). A Map branch →
   * { upstream, ahead, behind, gone }, or null when git cannot (older git: statusOf does it per worktree then).
   */
  async function aheadBehind(repoDir, projectBranch) {
    const fmt = ['%(refname:lstrip=2)', '%(upstream:short)', '%(upstream:track,nobracket)', ...(projectBranch ? [`%(ahead-behind:refs/heads/${projectBranch})`] : [])].join('%00');
    const r = await git(repoDir, ['for-each-ref', `--format=${fmt}`, 'refs/heads'], { ok: [0, 128, 129], timeout: 30000 }).catch(() => null);
    if (!r || r.code !== 0) return null;
    const m = new Map();
    for (const l of r.stdout.split(/\r?\n/)) {
      if (!l) continue;
      const [name, upstream, track, abp] = l.split('\0');
      const e = { upstream: upstream || null, ahead: null, behind: null, gone: false, vsProject: null };
      if (upstream) {
        if (/gone/.test(track || '')) e.gone = true;
        else { const a = /ahead (\d+)/.exec(track || ''); const b = /behind (\d+)/.exec(track || ''); e.ahead = a ? +a[1] : 0; e.behind = b ? +b[1] : 0; }
      }
      const pm = /^(\d+) (\d+)$/.exec(String(abp || '').trim());
      if (pm) e.vsProject = { ahead: +pm[1], behind: +pm[2] };
      m.set(name, e);
    }
    return m;
  }

  /** One branch's { against, ahead, behind } from aheadBehind's map, as statusOf has always said them; null when not there. */
  function abOf(ab, branch, projectBranch) {
    const e = ab.get(branch);
    if (!e) return null;
    if (e.upstream) return { against: e.upstream, ahead: e.gone ? null : e.ahead, behind: e.gone ? null : e.behind };
    if (!projectBranch || projectBranch === branch) return { against: null, ahead: null, behind: null };
    return e.vsProject ? { against: projectBranch, ahead: e.vsProject.ahead, behind: e.vsProject.behind } : null;
  }

  function baseRow(alias, common, rec, list) {
    const { kind, parts } = kindOfDir(rec.dir, dataDir, home);
    return {
      alias: `${alias}@${rec.id}`, id: rec.id, name: rec.branch || (rec.head ? rec.head.slice(0, 7) : rec.record),
      dir: rec.dir, short: shortOf(rec.dir, home), branch: rec.branch, head: rec.head, detached: !rec.branch,
      kind, owner: ownerOf(kind, parts, rec.dir),
      state: rec.exists ? 'ok' : 'gone',
      changes: null, ahead: null, behind: null, against: null, loose: rec.exists ? null : 0,
      locked: rec.locked, lockReason: rec.lockReason || '', doing: rec.exists ? doingIn(common, rec.record) : null,
      project: rec.exists ? projectAt(rec.dir, list) : null, error: null,
    };
  }

  /** The order every client shows: Crundi's and by hand by name, the groups by kind, then the gone ones. */
  function sortRows(rows) {
    const rank = (r) => (r.state === 'gone' ? 9 : r.kind === 'crundi' || r.kind === 'hand' ? 0 : 1 + KIND_ORDER.indexOf(r.kind));
    return rows.sort((a, b) => rank(a) - rank(b) || String(a.name).localeCompare(String(b.name)) || String(a.id).localeCompare(String(b.id)));
  }

  const lastRows = new Map(); // project alias → the rows of its last full or partial read (status fields kept)
  const lastAt = new Map();   // project alias → the change count the read that wrote lastRows began at
  const unreadable = new Set(); // worktree folders whose status the last read of them could not get (review F94)

  /**
   * The list. `only`: the alias of one worktree whose status is read again (its event, or its menu opened): the
   * others keep their changes from the last read, and every row's ahead and behind come from one for-each-ref
   * (server review F50, F51). Records are always read again (files, no git), so one made or gone meanwhile shows.
   */
  async function readList(alias, proj, common, only = '', at = 0) {
    const projectBranch = common ? branchOfCommon(common) : null;
    const root = shortOf(join(projectWorktreesRoot(home), alias), home);
    if (!common) {
      // The project's own folder is a worktree whose repository is gone (card cfe17c00207401d1): said, with where.
      const lost = mainGone(proj.path);
      const why = lost ? { code: 'main-gone', error: 'The repository this worktree belongs to is gone', path: lost } : {};
      return { project: alias, repo: false, branch: null, root, gone: 0, worktrees: [], ...why };
    }
    const list = listProjects();
    const recs = recordNames(common).map((n) => readRecord(common, n));
    const rows = recs.map((rec) => baseRow(alias, common, rec, list));
    const before = only ? lastRows.get(alias) : null;
    const kept = new Map((before || []).map((r) => [r.alias, r]));
    const ab = await aheadBehind(proj.path, projectBranch);
    // The rows whose status is read now: in batches of one git each (statusMany), as many at once as the slots.
    const fresh = rows.filter((row) => row.state !== 'gone' && !(before && row.alias !== only && kept.get(row.alias) && kept.get(row.alias).state === 'ok' && !kept.get(row.alias).error));
    const batched = new Map();
    // One the last read found git could not read is read alone (review F94): in a batch it would send every other
    // status of that batch round a second time. Read well again, it comes back into the batch.
    const many = fresh.filter((row) => !isConfinedDir(row.dir) && !unreadable.has(row.dir));
    if (many.length > 1) {
      // One slot fewer than there are: a slow full read never holds them all, so one worktree's own read (its
      // event, its menu opened) does not wait behind it.
      const per = Math.max(2, Math.ceil(many.length / (STATUS_SLOTS - 1)));
      const parts = [];
      for (let i = 0; i < many.length; i += per) parts.push(many.slice(i, i + per));
      await Promise.all(parts.map((part) => slot(() => statusMany(proj.path, part.map((x) => x.dir))).then((raws) => {
        if (raws) part.forEach((x, i) => batched.set(x.alias, raws[i]));
      }, () => null)));
    }
    await Promise.all(rows.map((row) => {
      // A gone one that was detached may be all that holds its commits: how many, so Clean up can say so.
      if (row.state === 'gone') {
        const was = kept.get(row.alias);
        if (before && row.alias !== only && was && was.state === 'gone' && was.head === row.head) { row.loose = was.loose; return null; }
        return row.detached && row.head ? looseCount(proj.path, row.head).then((n) => { row.loose = n; }) : null;
      }
      const was = kept.get(row.alias);
      if (before && row.alias !== only && was && was.state === 'ok' && !was.error) {
        // Kept from the last read: its changes; ahead and behind fresh when the map has its branch.
        row.changes = was.changes; row.head = was.head || row.head;
        const f = row.branch && ab ? abOf(ab, row.branch, projectBranch) : null;
        Object.assign(row, f || { ahead: was.ahead, behind: was.behind, against: was.against });
        return null;
      }
      const raw = batched.get(row.alias);
      return (raw !== undefined ? statusFrom(row.dir, raw, projectBranch, ab) : slot(() => statusOf(row.dir, projectBranch, ab))).then((s) => {
        row.changes = s.changes; row.ahead = s.ahead; row.behind = s.behind; row.against = s.against;
        if (s.head) row.head = s.head;
        unreadable.delete(row.dir);
      }, (e) => {
        row.error = String(e && e.message || e).slice(0, 300);
        if (unreadable.size > 5000) unreadable.clear();
        unreadable.add(row.dir);
      });
    }));
    // Only a read that began at the same or a later change than the rows held (Director, step 7): a slow full read
    // that ends after a newer partial one never writes its older rows over it.
    if (at >= (lastAt.has(alias) ? lastAt.get(alias) : -1)) { lastRows.set(alias, rows.map((r) => ({ ...r }))); lastAt.set(alias, at); }
    return { project: alias, repo: true, branch: projectBranch, root, gone: rows.filter((r) => r.state === 'gone' && !r.locked).length, worktrees: sortRows(rows) };
  }

  /**
   * GET /api/worktrees: { ok, rev, project, repo, branch, root, gone, worktrees } or { ok, same, rev }.
   * `worktree`: the alias of the one worktree to read again (its `worktrees` event names it, or its menu is
   * opened); the others as last read. Without it, or with nothing read before, every one is read.
   */
  async function list(aliasIn, { since = '', worktree = '' } = {}) {
    const { alias, proj, common } = projectOf(aliasIn);
    const one = String(worktree || '').toLowerCase();
    const only = one && one.startsWith(`${alias}@`) && lastRows.has(alias) ? one : '';
    const key = only ? `${alias} ${only}` : alias;
    // A request joins only a read that began after the last change (Director, step 7): one begun before it would
    // give old rows under the new rev, kept by that client until the next event.
    const at = changes.get(alias) || 0;
    const current = (k) => { const e = inflight.get(k); return e && e.at === at ? e : null; };
    let e = current(key) || (only ? current(alias) : null);
    if (!e) {
      const mine = { at, p: null };
      mine.p = readList(alias, proj, common, only, at).finally(() => { if (inflight.get(key) === mine) inflight.delete(key); });
      inflight.set(key, mine);
      e = mine;
    }
    const body = await e.p;
    const hash = createHash('sha1').update(JSON.stringify(body)).digest('hex');
    const rev = revFor(alias, hash);
    if (since && since === rev) return { ok: true, same: true, rev };
    return { ok: true, rev, ...body };
  }

  /** One row as the list has it, read now (after a create). */
  async function rowOf(alias, common, record) {
    const rec = readRecord(common, record);
    const row = baseRow(alias, common, rec, listProjects());
    if (row.state === 'ok') {
      try { const s = await statusOf(row.dir, branchOfCommon(common)); Object.assign(row, { changes: s.changes, ahead: s.ahead, behind: s.behind, against: s.against, head: s.head || row.head }); }
      catch (e) { row.error = String(e && e.message || e).slice(0, 300); }
    }
    return row;
  }

  // ─── Create ───

  async function refExists(dir, ref) {
    const r = await git(dir, ['show-ref', '--verify', '--quiet', ref], { ok: [0, 1, 128] });
    return r.code === 0;
  }

  /** { act: "create", project, branch, from? } → { ok, worktree }. */
  async function create({ project, branch, from } = {}) {
    const { alias, proj, common } = projectOf(project);
    if (!common) throw new WtError(400, 'not-a-repo', 'This project is not the top of a git repository, so it has no worktrees');
    const name = String(branch ?? '').trim();
    try { checkRefName(name, { what: 'branch name' }); } catch (e) { throw new WtError(400, 'bad-ref', e.message); }
    const chk = await git(proj.path, ['check-ref-format', '--branch', name], { ok: [0, 1, 128] });
    if (chk.code !== 0) throw new WtError(400, 'bad-ref', 'That branch name is not allowed');
    return withRepoLock(proj.path, async () => {
      const local = await refExists(proj.path, `refs/heads/${name}`);
      let args;
      let made = false; // a new branch this call makes, to be taken back if the rest fails
      let startSha = ''; // the commit that new branch starts at: a branch at another tip is not this call's
      if (local) {
        const recs = listRecords(proj.path);
        const there = recs.find((r) => r.branch === name);
        const mainHere = branchOfCommon(common) === name;
        if (there && !there.exists) {
          // Held by a record whose folder is gone (server review F16): Clean up frees the branch.
          throw new WtError(409, 'checked-out-elsewhere', `${name} is held by a worktree whose folder is gone (${shortOf(there.dir, home)}): Clean up frees it`, { worktree: there.dir, worktreeShort: shortOf(there.dir, home), branch: name, gone: true });
        }
        if (there || mainHere) {
          const where = there ? there.dir : proj.path;
          throw new WtError(409, 'checked-out-elsewhere', `${name} is checked out in another folder: ${shortOf(where, home)}`, { worktree: where, worktreeShort: shortOf(where, home), branch: name });
        }
        args = (dir) => ['worktree', 'add', dir, name];
      } else {
        const remotes = (await git(proj.path, ['for-each-ref', '--format=%(refname:short)', `refs/remotes/*/${name}`], { ok: [0, 1] })).stdout.split(/\r?\n/).filter(Boolean);
        const remote = remotes.find((r) => r === `origin/${name}`) || (remotes.length === 1 ? remotes[0] : null);
        if (remote && from == null) {
          startSha = (await git(proj.path, ['rev-parse', '--verify', '--quiet', `refs/remotes/${remote}^{commit}`], { ok: [0, 1, 128] })).stdout.trim();
          args = (dir) => ['worktree', 'add', '--track', '-b', name, dir, remote];
        } else {
          const start = from == null || String(from).trim() === '' ? 'HEAD' : String(from).trim();
          if (start.startsWith('-')) throw new WtError(400, 'bad-ref', 'That starting point is not allowed');
          const v = await git(proj.path, ['rev-parse', '--verify', '--quiet', `${start}^{commit}`], { ok: [0, 1, 128] });
          if (v.code !== 0 || !v.stdout.trim()) {
            // An empty repository (server review F16): said so, not as a starting point it cannot find.
            const any = start === 'HEAD' ? '' : (await git(proj.path, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], { ok: [0, 1, 128] })).stdout.trim();
            if (!any) throw new WtError(400, 'no-commit', 'This repository has no commit yet: make one, then a worktree can start from it');
            throw new WtError(400, 'not-found', `${start} names no commit here`);
          }
          startSha = v.stdout.trim();
          args = (dir) => ['worktree', 'add', '-b', name, dir, startSha];
        }
        made = true;
      }
      const root = projectWorktreesRoot(home);
      const parentDir = join(root, alias);
      mkdirSync(root, { recursive: true, mode: 0o700 });
      mkdirSync(parentDir, { recursive: true, mode: 0o700 });
      const folder = freeName(folderNameFor(name), parentDir, common);
      const dir = join(parentDir, folder);
      // This call's record is the one whose folder is `dir`. Others in the same repository (a factory run, a
      // collaborator, a worker PC, a person at a terminal) do not hold our lock and may add theirs meanwhile.
      // The record's folder is git's path as given, or its real path (records.js real): either is ours. Windows and
      // macOS compare without case, as their file systems do.
      const parentReal = (() => { try { return realpathSync.native(parentDir); } catch { return resolve(parentDir); } })();
      const fold = (x) => (process.platform === 'win32' || process.platform === 'darwin' ? x.toLowerCase() : x);
      const mine = new Set([resolve(dir), join(parentReal, folder)].map(fold));
      const before = new Set(recordNames(common)); // and new since this call began
      const ownRecord = () => recordNames(common).find((n) => { if (before.has(n)) return false; const d = readRecord(common, n).dir; return !!d && mine.has(fold(resolve(d))); });
      try {
        await git(proj.path, args(dir), { write: true, timeout: 120000 });
      } catch (e) {
        // Nothing of this call left behind: its record, its folder, the branch it made. Never another's.
        const n = ownRecord();
        if (n) {
          await git(proj.path, ['worktree', 'remove', '--force', dir], { ok: [0, 128], write: true }).catch(() => {});
          try { rmSync(join(common, 'worktrees', n), { recursive: true, force: true }); } catch { /* left as it is */ }
        }
        try { if (existsSync(dir) && readdirSync(dir).length === 0) rmdirSync(dir); } catch { /* left as it is */ }
        // The branch only when this call made it: git did not refuse it as already there, and it is still at our start.
        const theirs = /already exists/i.test(`${e.message || ''} ${e.detail || ''}`);
        if (made && startSha && !theirs) {
          const tip = (await git(proj.path, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`], { ok: [0, 1, 128] }).catch(() => ({ stdout: '' }))).stdout.trim();
          if (tip && tip === startSha) await git(proj.path, ['branch', '-D', name], { ok: [0, 1], write: true }).catch(() => {});
        }
        throw new WtError(400, e.code || 'git', String(e.message || 'The worktree could not be made'), { detail: String(e.detail || '').slice(0, 2000) });
      }
      const rec = ownRecord() || folder;
      const row = await rowOf(alias, common, rec);
      changed(alias, row.alias);
      return { ok: true, worktree: row };
    }, 'worktree add');
  }

  // ─── Remove ───

  function statTag(dir, file) {
    try { const s = lstatSync(join(dir, file)); return `${s.size}:${Math.floor(s.mtimeMs)}`; } catch { return 'x'; }
  }

  const skipped = (p) => String(p).replace(/\/$/, '').split('/').some((seg) => SKIP_NAMES.has(seg));

  /**
   * Crundi's own files in a folder, made again at every chat or terminal it starts: .mcp.json naming only Crundi's
   * server, and .claude/settings.local.json holding only Crundi's hooks. Not counted as lost; anything else
   * in them (another server, a permission the person allowed) is.
   */
  function crundiOnly(dir, entry) {
    const read = (f) => { try { return JSON.parse(readFileSync(join(dir, f), 'utf8')); } catch { return null; } };
    const onlyKeys = (o, keys) => o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every((k) => keys.includes(k));
    const mcpOk = () => {
      const o = read('.mcp.json');
      return onlyKeys(o, ['mcpServers']) && onlyKeys(o.mcpServers, ['crundi']) && /mcp-stdio\.js$/.test(String(((o.mcpServers.crundi || {}).args || [])[0] || ''));
    };
    const hooksOk = () => {
      const o = read(join('.claude', 'settings.local.json'));
      if (!onlyKeys(o, ['hooks']) || !o.hooks || typeof o.hooks !== 'object') return false;
      return Object.values(o.hooks).every((groups) => Array.isArray(groups) && groups.every((g) => g && Array.isArray(g.hooks) && g.hooks.every((h) => h && typeof h.command === 'string' && h.command.includes('claude-hook.js'))));
    };
    if (entry === '.mcp.json') return mcpOk();
    if (entry === '.claude/settings.local.json') return hooksOk();
    if (entry === '.claude/') {
      let names = [];
      try { names = readdirSync(join(dir, '.claude')); } catch { return false; }
      return names.length === 1 && names[0] === 'settings.local.json' && hooksOk();
    }
    return false;
  }

  /**
   * What a folder holds, walked without following links: { bytes, files, capped } — at most 50 000 entries, then
   * `capped` (a node_modules can be millions). Async, so a big one does not hold the server.
   */
  async function sizeOf(root, { max = 50000 } = {}) {
    let bytes = 0; let files = 0; let seen = 0; let capped = false;
    // `tag`: the first TAG_MAX entries by name, each with its size and time, the same whichever `max` was asked,
    // so the preview's token and the one read right before removing agree.
    const tag = createHash('sha1');
    const stack = [root];
    while (stack.length) {
      const d = stack.pop();
      let names = [];
      try { names = (await readdir(d, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)); } catch { continue; }
      for (const e of names) {
        if (++seen > max) { capped = true; stack.length = 0; break; }
        const p = join(d, e.name);
        if (e.isDirectory()) { stack.push(p); if (seen <= TAG_MAX) tag.update(`${relative(root, p)}/\0`); continue; }
        files++;
        try { const z = await lstat(p); bytes += z.size; if (seen <= TAG_MAX) tag.update(`${relative(root, p)}:${z.size}:${Math.floor(z.mtimeMs)}\0`); } catch { /* gone meanwhile */ }
      }
    }
    return { bytes, files, capped, tag: tag.digest('hex').slice(0, 16) };
  }

  /** Everything Remove looks at, read now. */
  async function look(aliasIn, { loss = true } = {}) {
    const key = String(aliasIn || '').toLowerCase();
    const gone = () => new WtError(404, 'not-found', 'That worktree is not there (its folder may be gone: Clean up clears it)');
    // A project of the list by that alias wins; else found from its record, as getProject does (but also while
    // it is marked as being removed, when getProject answers nothing).
    const real = getProject(key);
    if (real && !real.parent) return { refuse: { code: 'main', reason: "This is the project's own folder, not a worktree" }, p: real };
    const w = splitWorktreeAlias(key);
    const parent = w ? getProject(w.parent) : null;
    if (!w || !parent || parent.parent) throw gone();
    const { alias, proj, common } = projectOf(w.parent);
    const rec = recordNames(common).map((n) => readRecord(common, n)).find((r) => r.id === w.id);
    if (!rec) throw gone();
    const p = { alias: key, parent: alias, path: rec.dir, worktree: { id: rec.id, branch: rec.branch } };
    const dir = rec.dir;
    const into = branchOfCommon(common);
    const out = { p, alias, proj, common, rec, dir, into };
    // A gone row (its folder is not there): only Clean up clears it (changed after the plan's review, 8).
    if (!rec.exists) { out.refuse = { code: 'gone', reason: 'Its folder is gone. Clean up clears it' }; return out; }
    const own = projectAt(dir, listProjects());
    if (own) { out.refuse = { code: 'project', reason: `This folder is the project ${own} of its own: remove it there` }; return out; }
    if (rec.locked) { out.refuse = { code: 'locked', reason: `It is locked${rec.lockReason ? `: ${rec.lockReason}` : ''}. Unlock it with git first` }; return out; }
    const { kind, parts } = kindOfDir(dir, dataDir, home);
    const owner = ownerOf(kind, parts, dir);
    if (kind === 'factory' && owner.running) { out.refuse = { code: 'factory', reason: `It belongs to a factory run that is not finished${owner.label ? ` (${owner.label})` : ''}: the run removes it when it ends` }; return out; }
    if (kind === 'collaborator' && owner.running) { out.refuse = { code: 'collaborator', reason: `It is ${owner.label || 'a collaborator'}'s, whose access is still open: it goes when their access is removed` }; return out; }
    if (kind === 'worker' && owner.running) { out.refuse = { code: 'worker', reason: `It holds what a chat on ${owner.worker || 'a PC'} brought back, and that chat still exists: it goes with the chat` }; return out; }
    // Each once (review F64): a chat that is both a session and a pane, or found by its alias and by its folder.
    const seen = new Set();
    const busy = (busyIn(key, dir) || []).filter((b) => { const k = b && b.id ? `id:${b.id}` : `${b && b.kind}:${b && b.title}`; if (seen.has(k)) return false; seen.add(k); return true; });
    if (busy.length) {
      const names = busy.slice(0, 5).map((b) => `${b.kind === 'service' ? 'the service' : b.kind === 'terminal' ? 'the terminal' : b.kind === 'process' ? 'the program' : 'the chat'} ${b.title ? `"${b.title}"` : b.id}`);
      const said = `${names.join(', ')}${busy.length > 5 ? ` and ${busy.length - 5} more` : ''} ${busy.length === 1 ? 'runs' : 'run'} in it. Close ${busy.length === 1 ? 'it' : 'them'} first`;
      // A sentence (server review F53): its first letter a capital.
      out.refuse = { code: 'busy', reason: said.charAt(0).toUpperCase() + said.slice(1), busy };
      return out;
    }
    if (loss) await readLoss(out, { size: true });
    return out;
  }

  /**
   * What would be lost, read into `x` (look's): changes, ignored (with ignoredFolders), skipped, loose, merged,
   * the leftovers and the token. `size: false` (Remove) sizes nothing: what the token covers is read and nothing
   * slow after it, so a file changed meanwhile is not lost unlisted.
   */
  async function readLoss(x, { size = true } = {}) {
    const { dir, common, rec, proj, into, p } = x;
    const key = p.alias;
    // What would be lost. Every untracked file (`all`) is what the token covers; the list shows a wholly untracked
    // folder once, with its file count (`normal`, read with the ignored ones in the same call).
    const [st, ign] = await Promise.all([
      git(dir, ['status', '--porcelain=v1', '-z', '--untracked-files=all'], { timeout: 30000 }),
      git(dir, ['status', '--porcelain=v1', '-z', '--ignored=traditional', '--untracked-files=normal'], { timeout: 30000 }),
    ]);
    // Crundi's own files (crundiOnly) are no loss, untracked too: its .gitignore lines may not have been written (server review F20).
    const all = parseStatusV1(st.stdout);
    const ours = all.some((r) => r.status === 'untracked' && crundiOnly(dir, r.file)); // git still asks --force for them
    const every = all.filter((r) => r.status !== 'ignored' && !(r.status === 'untracked' && crundiOnly(dir, r.file)));
    const shown = parseStatusV1(ign.stdout);
    const untrackedAll = every.filter((r) => r.status === 'untracked').map((r) => r.file);
    const repoTags = new Map(); // a repository inside: git lists it as one entry; its token covers its files
    const changes = every.filter((r) => r.status !== 'untracked');
    for (const r of shown) {
      if (r.status !== 'untracked' || crundiOnly(dir, r.file)) continue;
      if (!r.file.endsWith('/')) { changes.push({ file: r.file, status: 'untracked' }); continue; }
      // A folder of its own repository (git lists it as one entry, never its files): `repo: true`, its files counted here.
      const repo = existsSync(join(dir, r.file, '.git'));
      let files = untrackedAll.filter((f) => f.startsWith(r.file)).length;
      if (repo) { const z = await sizeOf(join(dir, r.file), { max: size ? 50000 : TAG_MAX }); repoTags.set(r.file, z.tag); files = z.files; }
      changes.push({ file: r.file, status: 'untracked', files, ...(repo ? { repo: true } : {}) });
    }
    const doing = doingIn(common, rec.record);
    if (doing) changes.unshift({ file: '', status: 'in-progress', doing });
    const ignoredRows = shown.filter((r) => r.status === 'ignored' && !crundiOnly(dir, r.file));
    const ignored = ignoredRows.filter((r) => !skipped(r.file)).map((r) => r.file);
    // node_modules, build and the like that git ignores: named with their size, and no force needed for them alone.
    const skippedRows = [];
    for (const r of ignoredRows.filter((y) => skipped(y.file)).slice(0, LIST_MAX)) {
      if (!size) { skippedRows.push({ file: r.file }); continue; }
      const z = await sizeOf(join(dir, r.file));
      skippedRows.push({ file: r.file, bytes: z.bytes, ...(z.capped ? { capped: true } : {}) });
    }
    let loose = [];
    const commitsOf = (out, sub) => out.split(/\r?\n/).filter(Boolean).map((y) => { const [short, ...s] = y.split('\0'); return { short, subject: s.join('\0'), ...(sub ? { sub } : {}) }; });
    if (!rec.branch) {
      const l = await git(dir, ['log', '--format=%h%x00%s', '-n', String(LOOSE_MAX + 1), 'HEAD', '--not', '--branches', '--tags', '--remotes'], { ok: [0, 128], timeout: 30000 });
      loose = commitsOf(l.stdout);
    }
    // Initialised submodules (server review F3): their repositories live in this worktree's record and go with it,
    // so their own changes, what their git ignores, and the commits no remote of theirs has are listed too (`sub`
    // names the submodule), and git is given --force, which it asks for any worktree that has one.
    const subs = await submodulesIn(dir);
    const subEvery = []; const subSkipped = [];
    for (const sp of subs) {
      const sd = join(dir, sp);
      const [s1, s2, l] = await Promise.all([
        git(sd, ['status', '--porcelain=v1', '-z', '--untracked-files=all'], { ok: [0, 128], timeout: 30000 }),
        // --untracked-files=no would list no ignored file at all (server review F47): normal, as for the worktree.
        git(sd, ['status', '--porcelain=v1', '-z', '--ignored=traditional', '--untracked-files=normal'], { ok: [0, 128], timeout: 30000 }),
        git(sd, ['log', '--format=%h%x00%s', '-n', String(LOOSE_MAX + 1), 'HEAD', '--branches', '--tags', '--not', '--remotes'], { ok: [0, 128], timeout: 30000 }),
      ]);
      for (const r of parseStatusV1(s1.stdout)) {
        if (r.status === 'ignored' || subs.includes(`${sp}/${r.file.replace(/\/$/, '')}`)) continue;
        const row = { file: `${sp}/${r.file}`, status: r.status, sub: sp };
        subEvery.push(row); changes.push(row);
      }
      for (const r of parseStatusV1(s2.stdout)) {
        if (r.status !== 'ignored' || crundiOnly(sd, r.file) || subs.includes(`${sp}/${r.file.replace(/\/$/, '')}`)) continue;
        if (skipped(r.file)) subSkipped.push(`${sp}/${r.file}`); else ignored.push(`${sp}/${r.file}`);
      }
      loose.push(...commitsOf(l.stdout, sp));
    }
    // Sized after the submodules' own (server review F47): an ignored folder in a submodule is one entry too.
    // An ignored folder (data/) is one entry: its files counted and sized for the list, and its token entry
    // covers the files inside (the first TAG_MAX), not only the folder's own time.
    const ignoredFolders = [];
    const folderTags = new Map();
    for (const f of ignored.filter((y) => y.endsWith('/')).slice(0, LIST_MAX)) {
      const z = await sizeOf(join(dir, f), { max: size ? 50000 : TAG_MAX });
      folderTags.set(f, z.tag);
      if (size) ignoredFolders.push({ file: f, files: z.files, bytes: z.bytes, ...(z.capped ? { capped: true } : {}) });
    }
    // A submodule's build folders (its node_modules): named with their size, as the worktree's own.
    for (const f of subSkipped.slice(0, LIST_MAX)) {
      if (!size) { skippedRows.push({ file: f }); continue; }
      const z = await sizeOf(join(dir, f));
      skippedRows.push({ file: f, bytes: z.bytes, ...(z.capped ? { capped: true } : {}) });
    }
    // Merged: the branch's tip is in the project's branch now (merge-base --is-ancestor), never what
    // `git branch -d` would think of it (changed after the plan's review, 3). The count is only to say how many.
    let unmerged = null; let merged = false; let tip = '';
    if (rec.branch) {
      tip = (await git(proj.path, ['rev-parse', '--verify', '--quiet', `refs/heads/${rec.branch}`], { ok: [0, 1, 128] })).stdout.trim();
    }
    if (rec.branch && into && rec.branch !== into) {
      const [c, a] = await Promise.all([
        git(proj.path, ['rev-list', '--count', `refs/heads/${into}..refs/heads/${rec.branch}`], { ok: [0, 128] }),
        git(proj.path, ['merge-base', '--is-ancestor', `refs/heads/${rec.branch}`, `refs/heads/${into}`], { ok: [0, 1, 128] }),
      ]);
      unmerged = /^\d+$/.test(c.stdout.trim()) ? +c.stdout.trim() : null;
      merged = a.code === 0;
    }
    const left = leftovers(key, dir, { drop: false }) || { closed: [], services: [] };
    const head = (await git(dir, ['rev-parse', '--verify', '--quiet', 'HEAD'], { ok: [0, 1, 128] })).stdout.trim();
    const token = createHash('sha1').update(JSON.stringify({
      head, branch: rec.branch, tip,
      changes: every.concat(subEvery).map((c) => [c.file, c.status, repoTags.get(c.file) || statTag(dir, c.file)]).concat(doing ? [['', 'in-progress', doing]] : []),
      ignored: ignored.map((f) => [f, f.endsWith('/') ? (folderTags.get(f) || statTag(dir, f.replace(/\/$/, ''))) : statTag(dir, f)]),
      loose: loose.map((x) => x.short),
    })).digest('hex').slice(0, 20);
    Object.assign(x, { changes, ignored, ignoredFolders, skipped: skippedRows, loose, subs, ours, unmerged, merged, left, token, tip });
    return x;
  }

  function previewBody(x) {
    const body = { ok: true, can: !x.refuse };
    if (x.refuse) { body.code = x.refuse.code; body.reason = x.refuse.reason; if (x.refuse.busy) body.busy = x.refuse.busy; }
    const changes = x.changes || [];
    Object.assign(body, {
      alias: x.p ? x.p.alias : null, dir: x.dir || null,
      changes: changes.slice(0, LIST_MAX), moreChanges: Math.max(0, changes.length - LIST_MAX),
      ignored: (x.ignored || []).slice(0, LIST_MAX), moreIgnored: Math.max(0, (x.ignored || []).length - LIST_MAX),
      ignoredFolders: x.ignoredFolders || [],
      skipped: x.skipped || [],
      loose: (x.loose || []).slice(0, LOOSE_MAX), moreLoose: Math.max(0, (x.loose || []).length - LOOSE_MAX),
      closed: x.left ? x.left.closed.length : 0, services: x.left ? x.left.services : [],
      branch: x.rec ? x.rec.branch : null, into: x.into || null,
      merged: !!x.merged,
      unmerged: x.unmerged ?? null,
      token: x.token || null,
    });
    return body;
  }

  const losesAnything = (x) => !!((x.changes && x.changes.length) || (x.ignored && x.ignored.length) || (x.loose && x.loose.length));

  /** GET /api/worktrees/remove?alias= → what Remove would do. */
  async function previewRemove(alias) { return previewBody(await look(alias)); }

  /**
   * { act: "remove", alias, force?, token?, deleteBranch?: true|"unmerged", from? } → { ok, removed, closed, services, branchDeleted }.
   * `from`: the alias of the chat asking (MCP), which may not remove the one it runs in.
   */
  async function remove({ alias: aliasIn, force = false, token = '', deleteBranch = false, from = '' } = {}) {
    const key = String(aliasIn || '').toLowerCase();
    if (from && String(from).toLowerCase() === key) throw new WtError(409, 'own', 'A chat cannot remove the worktree it runs in');
    // One remove of a worktree at a time (server review F2): a second is told, and never touches the first one's mark.
    if (removing.has(key)) throw new WtError(409, 'removing', 'It is being removed already');
    removing.add(key);
    // From here no chat, terminal or service can start in it (getProject answers nothing for it), and everything
    // is looked at again: a chat started since the preview, or a file changed since, counts.
    markRemoving(key, true);
    try {
      const x = await look(key, { loss: false });
      if (x.refuse) throw new WtError(409, x.refuse.code, x.refuse.reason, { preview: previewBody(x) });
      // Once more: a chat whose start had passed getProject before the mark is running by now.
      const late = busyIn(key, x.dir) || [];
      if (late.length) throw new WtError(409, 'busy', `${late.length === 1 ? 'Something' : `${late.length} things`} started in it meanwhile. Close ${late.length === 1 ? 'it' : 'them'} first`, { busy: late });
      // What the token covers, read last: nothing is sized, and nothing but these checks comes between it and
      // git worktree remove, so a file changed after it was listed is never lost unlisted.
      await readLoss(x, { size: false });
      if (deleteBranch === true && x.rec.branch && !x.merged) {
        throw new WtError(409, 'unmerged', `${x.rec.branch} has ${x.unmerged == null ? 'commits' : `${x.unmerged} commit${x.unmerged === 1 ? '' : 's'}`} that ${x.into || 'the project\'s branch'} does not have: say "unmerged" to delete it anyway`, { preview: previewBody(x) });
      }
      if (losesAnything(x) && !force) throw new WtError(409, 'confirm', 'Removing it would lose what is listed', { preview: previewBody(x) });
      // The token covers the branch's tip too: compared whenever anything is lost, and whenever an unmerged branch
      // goes with it (server review F45), so a commit made after the list is never deleted unlisted.
      const unmergedDelete = !!(deleteBranch && x.rec.branch && x.rec.branch !== x.into && !x.merged);
      if ((losesAnything(x) || unmergedDelete) && (!token || token !== x.token)) {
        throw new WtError(409, 'stale', 'What would be lost changed since it was listed', { preview: previewBody(x) });
      }
      const hard = !!((x.changes && x.changes.length) || (x.ignored && x.ignored.length) || (x.subs && x.subs.length) || x.ours);
      let branchDeleted = null;
      // --force once at most: a locked one was refused above, and stays locked. The branch goes in the same hold of
      // the repository's lock, and only at the tip that was read (update-ref -d with its old value): one that moved
      // since stays, as does one another worktree has checked out.
      await withRepoLock(x.proj.path, async () => {
        await git(x.proj.path, ['worktree', 'remove', ...(hard ? ['--force'] : []), x.dir], { write: true, timeout: 120000 });
        if (deleteBranch && x.rec.branch && x.rec.branch !== x.into && x.tip) {
          const held = recordNames(x.common).some((n) => readRecord(x.common, n).branch === x.rec.branch);
          if (!held) {
            const r = await git(x.proj.path, ['update-ref', '-d', `refs/heads/${x.rec.branch}`, x.tip], { ok: [0, 1, 128], write: true }).catch(() => ({ code: 1 }));
            if (r.code === 0) branchDeleted = x.rec.branch;
          }
        }
      }, 'worktree remove');
      const left = leftovers(key, x.dir, { drop: true }) || { closed: [], services: [] };
      changed(x.alias, key);
      return { ok: true, removed: x.dir, closed: left.closed.length, services: left.services, branchDeleted };
    } finally { markRemoving(key, false); removing.delete(key); }
  }

  /**
   * How many commits `head` has that no branch, tag or remote holds (a gone detached worktree's): 0 when none, or
   * when that commit no longer exists; null when git cannot say (a timeout, any other error), so the record is kept.
   */
  async function looseCount(repoDir, head) {
    if (!/^[0-9a-f]{7,64}$/i.test(String(head || ''))) return 0;
    let r;
    try { r = await git(repoDir, ['rev-list', '--count', head, '--not', '--branches', '--tags', '--remotes'], { ok: [0, 128], timeout: 20000 }); } catch { return null; }
    if (r.code === 0 && /^\d+$/.test(r.stdout.trim())) return +r.stdout.trim();
    // git's words for a commit it does not have: nothing of it is left to lose.
    if (r.code === 128 && /bad (object|revision)|unknown revision|not a valid object|invalid object/i.test(r.stderr || '')) return 0;
    return null;
  }

  /**
   * { act: "prune", project, force? } → { ok, cleared: [names], kept: [{ alias, name, loose }], closed, services }. Forgets the gone,
   * unlocked records (what `git worktree prune` would), but keeps one that was detached and alone holds commits
   * unless forced: the clients say how many before clearing it. `loose` is null when git could not count them
   * (a timeout, an error): unknown is kept like some, since the record may be all that holds them.
   * `force`: true forgets every one of them; a list of aliases (server review F58) forgets only those the person
   * was shown and agreed to, and keeps, in `kept`, any other that holds commits (gone since the list was read).
   * No whole-repository prune: only these records.
   */
  async function prune({ project, force = false } = {}) {
    const { alias, proj, common } = projectOf(project);
    if (!common) return { ok: true, cleared: [], kept: [], closed: 0, services: [] };
    const agreed = Array.isArray(force) ? new Set(force.map((a) => String(a || '').toLowerCase())) : null;
    const forced = (wa) => force === true || (agreed ? agreed.has(wa) : false);
    const cleared = []; const kept = []; let closed = 0; const services = [];
    await withRepoLock(proj.path, async () => {
      for (const n of recordNames(common)) {
        const r = readRecord(common, n);
        if (r.exists || r.locked) continue;
        const loose = !r.branch && r.head ? await looseCount(proj.path, r.head) : 0;
        const name = r.branch || (r.head ? r.head.slice(0, 7) : r.record);
        const wa = `${alias}@${r.id}`;
        if ((loose === null || loose > 0) && !forced(wa)) { kept.push({ alias: wa, name, loose }); continue; }
        try { rmSync(join(common, 'worktrees', n), { recursive: true, force: true }); } catch { continue; /* left for next time */ }
        cleared.push(name);
        // What Remove drops goes with it (server review F1): its parked panes and stopped services.
        try { const left = leftovers(wa, r.dir, { drop: true }) || { closed: [], services: [] }; closed += left.closed.length; services.push(...left.services); } catch { /* nothing of it left */ }
      }
      try { if (existsSync(join(common, 'worktrees')) && readdirSync(join(common, 'worktrees')).length === 0) rmdirSync(join(common, 'worktrees')); } catch { /* fine */ }
    }, 'worktree prune');
    changed(alias);
    return { ok: true, cleared, kept, closed, services };
  }

  /** The worktree whose folder is `path`, among every project's: { alias, project } or null (fs only). */
  function byPath(path) {
    const want = resolve(String(path || ''));
    for (const p of listProjects()) {
      const common = mainCommonDir(p.path);
      if (!common) continue;
      for (const n of recordNames(common)) {
        const r = readRecord(common, n);
        if (r.dir && (isInside(r.dir, want) && isInside(want, r.dir))) return { alias: `${String(p.alias).toLowerCase()}@${r.id}`, project: String(p.alias).toLowerCase(), dir: r.dir };
      }
    }
    return null;
  }

  return { list, create, previewRemove, remove, prune, changed, byPath };
}

/**
 * An answer as a chat's MCP tool gets it (server review F15): no token, at the top or in its preview, so a chat
 * cannot force a removal of what it was not shown.
 */
export function withoutToken(body) {
  if (!body || typeof body !== 'object') return body;
  const { token, ...rest } = body;
  if (rest.preview && typeof rest.preview === 'object') { const { token: t, ...p } = rest.preview; rest.preview = p; }
  return rest;
}

/**
 * A short cache by alias (server review F11: /api/state reads every chat's and terminal's worktree each time):
 * get(alias) reads it once a `ttl`, letter case aside; forget() drops all, on create, remove and prune.
 */
export function aliasCache(read, { ttl = 3000, now = Date.now, max = 2000 } = {}) {
  const m = new Map();
  return {
    get(alias) {
      const k = String(alias || '').toLowerCase();
      const t = now(); const e = m.get(k);
      if (e && t - e.at < ttl) return e.v;
      const v = read(k);
      if (m.size >= max) m.clear();
      m.set(k, { v, at: t });
      return v;
    },
    forget() { m.clear(); },
  };
}

/** An error as the routes answer it: { status, body }. */
export function wtFailure(e) {
  if (e instanceof WtError) {
    const { status, code, message, ...rest } = e;
    return { status, body: { ok: false, error: message, code, ...rest } };
  }
  return { status: 500, body: { ok: false, error: String(e && e.message || e), code: 'error' } };
}
