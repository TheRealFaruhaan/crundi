/**
 * git/graph.js — the commits of every branch and tag, paged, for the branch graph.
 *
 *   graph(dir, { limit, cursor, refs, search })
 *     → { rows: [{ hash, short, parents, author, email, date, subject,
 *                  refs: [{ name, kind, current, worktree }],
 *                  lane, color, width, segs: [{ from, to, color, part }] }],
 *         cursor: string | null, more: boolean, filtered: boolean,
 *         head: { branch, hash, detached } }
 *   refMap(dir)  every ref by the commit it points at
 *
 * Commits come in topological order (a commit before its parents), which is
 * what lanes.js needs, and the lanes are laid out here. Paging does not read the
 * whole history again: a page's cursor holds the commits still waiting to be
 * shown (the parents of what was shown, and the tips not reached yet) and the
 * lanes' state, and the next page walks from there. When that is long it is
 * kept in memory under an id; an id that is gone (a restart), or refs that
 * moved since, answer 'stale' and the client starts again. Stashes are not drawn.
 *
 * `search` matches the message, the author (name or email) or a hash, and gives
 * a flat list (`filtered: true`): there are no lanes to draw between matches.
 * `refs` limits the graph to the history of the named branches and tags.
 */

import { randomBytes, createHash } from 'node:crypto';
import { git, topOf, GitError, COMMIT_FORMAT, parseCommits, checkRev } from './run.js';
import { listWorktrees } from './worktrees.js';
import { layoutLanes } from './lanes.js';

const MAX_LIMIT = 500;

/**
 * Every ref by commit hash: Map(hash → [{ name, kind, current, worktree }]),
 * and the tips to walk from. Kinds: 'branch', 'remote', 'tag', 'head' (a
 * detached HEAD: this working copy's, or another worktree's with `worktree`).
 */
export async function refMap(dir, { signal } = {}) {
  const top = await topOf(dir);
  const FMT = '%(refname)%1f%(objectname)%1f%(*objectname)%1f%(symref)%1f%(objecttype)%1f%(*objecttype)';
  const [refsOut, headOut, wts] = await Promise.all([
    git(top, ['for-each-ref', `--format=${FMT}`, 'refs/heads', 'refs/remotes', 'refs/tags'], { signal }),
    git(top, ['rev-parse', '--verify', '--quiet', 'HEAD'], { ok: [0, 1], signal }).then((r) => r.stdout.trim() || null),
    listWorktrees(top, { signal }).catch(() => []),
  ]);
  const curBranch = await git(top, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { ok: [0, 1], signal }).then((r) => r.stdout.trim() || null).catch(() => null);
  const elsewhere = new Map(); // branch → worktree dir
  for (const w of wts) if (w.branch && !w.current) elsewhere.set(w.branch, w.dir);
  const map = new Map();
  const add = (hash, ref) => { if (!hash) return; if (!map.has(hash)) map.set(hash, []); map.get(hash).push(ref); };
  const tips = [];
  const list = [];
  for (const line of refsOut.stdout.split(/\r?\n/)) {
    if (!line) continue;
    const [full, obj, peeled, symref, type, peeledType] = line.split('\x1f');
    if (symref) continue; // origin/HEAD and other symbolic refs point at a branch already listed
    if ((peeled ? peeledType : type) !== 'commit') continue; // a tag of a tree or a blob has no history
    const hash = peeled || obj;
    let ref;
    if (full.startsWith('refs/heads/')) {
      const name = full.slice(11);
      ref = { name, kind: 'branch', current: name === curBranch, worktree: elsewhere.get(name) || null };
    } else if (full.startsWith('refs/remotes/')) {
      ref = { name: full.slice(13), kind: 'remote', current: false, worktree: null };
    } else if (full.startsWith('refs/tags/')) {
      ref = { name: full.slice(10), kind: 'tag', current: false, worktree: null };
    } else continue;
    add(hash, ref);
    list.push({ ...ref, full, hash });
    tips.push(hash);
  }
  if (headOut && !curBranch) { add(headOut, { name: 'HEAD', kind: 'head', current: true, worktree: null }); }
  if (headOut) tips.unshift(headOut);
  for (const w of wts) {
    if (w.current || !w.detached || !w.head || w.prunable) continue;
    add(w.head, { name: 'HEAD', kind: 'head', current: false, worktree: w.dir });
    tips.push(w.head);
  }
  // Refs on one commit: this working copy's first, then branches, remotes, tags.
  const rank = { head: 0, branch: 1, remote: 2, tag: 3 };
  for (const refs of map.values()) refs.sort((a, b) => (b.current - a.current) || (rank[a.kind] - rank[b.kind]) || (a.name < b.name ? -1 : 1));
  return { map, tips: [...new Set(tips)], list, head: { branch: curBranch, hash: headOut, detached: !!headOut && !curBranch } };
}

// ─── Cursors ───
//
// A cursor is opaque to clients: 'g1.' and base64url JSON { n, h, carry, key },
// or 'g1.@id' for one kept in memory when that would be long. h: the commits
// still waiting to be walked; carry: the lanes' state (lanes.js); key: a hash of
// the tips the walk started from, so a cursor after refs moved answers 'stale'.

const store = new Map(); // id → state
const STORE_MAX = 200;
const INLINE_MAX = 1500;

function encodeCursor(state) {
  const inline = 'g1.' + Buffer.from(JSON.stringify(state)).toString('base64url');
  if (inline.length <= INLINE_MAX) return inline;
  const id = randomBytes(12).toString('base64url');
  store.set(id, state);
  while (store.size > STORE_MAX) store.delete(store.keys().next().value);
  return 'g1.@' + id;
}

function decodeCursor(cursor) {
  const s = String(cursor);
  if (s.startsWith('g1.@')) {
    const st = store.get(s.slice(4));
    if (!st) throw new GitError('stale', 'The graph changed since that page. Start it again.');
    return st;
  }
  if (!s.startsWith('g1.')) throw new GitError('bad-input', 'That page marker is not valid. Start the graph again.');
  let st;
  try { st = JSON.parse(Buffer.from(s.slice(3), 'base64url').toString('utf8')); } catch { st = null; }
  if (!st || !Number.isInteger(st.n) || !Array.isArray(st.h) || !st.h.every((x) => /^[0-9a-f]{7,64}$/.test(x)) || typeof st.key !== 'string') {
    throw new GitError('bad-input', 'That page marker is not valid. Start the graph again.');
  }
  return st;
}

const tipsKey = (tips) => createHash('sha256').update([...tips].sort().join(',')).digest('hex').slice(0, 16);

/** The tips a `refs` filter names (branch, remote branch or tag names, or hashes). */
function tipsFor(refs, rm) {
  const want = (Array.isArray(refs) ? refs : String(refs).split(',')).map((s) => String(s).trim()).filter(Boolean);
  const out = [];
  const missing = [];
  for (const w of want) {
    checkRev(w);
    const hits = rm.list.filter((r) => r.name === w || r.full === w);
    if (hits.length) out.push(...hits.map((r) => r.hash));
    else if (w === 'HEAD' && rm.head.hash) out.push(rm.head.hash);
    else if (/^[0-9a-f]{7,64}$/.test(w)) out.push(w);
    else missing.push(w);
  }
  // Contract 10: every name asked for that is gone, at once, so the client drops them and asks again.
  if (missing.length) throw new GitError('not-found', missing.length === 1 ? `There is no branch or tag "${missing[0]}".` : 'Some of those branches are gone.', '', { refs: missing, what: 'branch', ref: missing.length === 1 ? missing[0] : undefined });
  return [...new Set(out)];
}

const decorate = (c, map) => ({
  hash: c.hash, short: c.short, parents: c.parents, author: c.author, email: c.email, date: c.date, subject: c.subject,
  refs: map.get(c.hash) || [],
});

/**
 * One page of the graph, laid out.
 * @param {string} dir
 * @param {{ limit?: number, cursor?: string, refs?: string[]|string, search?: string, signal?: AbortSignal }} [o]
 * @returns {Promise<{ rows: object[], cursor: string|null, more: boolean, filtered: boolean, head: object }>}
 *   each row { hash, short, parents, author, email, date, subject, refs, lane, color, width, segs }
 */
export async function graph(dir, { limit = 100, cursor = null, refs = null, search = '', signal } = {}) {
  const top = await topOf(dir);
  const n = Math.max(1, Math.min(MAX_LIMIT, parseInt(limit, 10) || 100));
  const rm = await refMap(top, { signal });
  const tips = refs && (Array.isArray(refs) ? refs.length : String(refs).trim()) ? tipsFor(refs, rm) : rm.tips;
  const base = { head: rm.head };
  if (!tips.length) return { rows: [], cursor: null, more: false, filtered: !!search, ...base };

  if (search && String(search).trim()) return searchPage(top, tips, String(search).trim(), n, cursor, rm, signal, base);

  const key = tipsKey(tips);
  let start = tips; let shownBefore = 0; let carry;
  if (cursor) {
    const c = decodeCursor(cursor);
    if (c.key !== key) throw new GitError('stale', 'Branches or tags moved since that page. Start the graph again.');
    start = c.h; shownBefore = c.n; carry = c.carry;
  }
  const args = ['log', '--topo-order', `--format=${COMMIT_FORMAT}`, `--max-count=${n + 1}`, '--stdin'];
  const r = await git(top, args, { input: start.join('\n') + '\n', signal, timeout: 120000 });
  const all = parseCommits(r.stdout);
  const page = all.slice(0, n);
  const more = all.length > n;
  const laid = layoutLanes(page, carry);
  let next = null;
  if (more) {
    const shown = new Set(page.map((c) => c.hash));
    const waiting = new Set();
    for (const h of start) if (!shown.has(h)) waiting.add(h);
    for (const c of page) for (const p of c.parents) if (!shown.has(p)) waiting.add(p);
    next = encodeCursor({ n: shownBefore + page.length, h: [...waiting], carry: laid.carry, key });
  }
  const rows = page.map((c, i) => ({ ...decorate(c, rm.map), lane: laid.rows[i].lane, color: laid.rows[i].color, width: laid.rows[i].width, segs: laid.rows[i].segs }));
  return { rows, cursor: next, more, filtered: false, ...base };
}

/** A flat page of commits whose message, author or hash matches, newest first. */
async function searchPage(top, tips, q, n, cursor, rm, signal, base) {
  let skip = 0;
  if (cursor) {
    const m = String(cursor).match(/^s1\.(\d+)$/);
    if (!m) throw new GitError('bad-input', 'That page marker is not valid. Start the search again.');
    skip = +m[1];
  }
  const want = skip + n + 1;
  const input = tips.join('\n') + '\n';
  const run = (extra) => git(top, ['log', '--date-order', `--format=${COMMIT_FORMAT}`, `--max-count=${want}`, '-i', '-F', ...extra, '--stdin'], { input, signal, timeout: 120000 })
    .then((r) => parseCommits(r.stdout)).catch(() => []);
  const lists = await Promise.all([run([`--grep=${q}`]), run([`--author=${q}`])]);
  if (/^[0-9a-f]{4,64}$/i.test(q)) {
    const h = await git(top, ['rev-parse', '--verify', '--quiet', q.toLowerCase() + '^{commit}'], { ok: [0, 1], signal }).then((x) => x.stdout.trim()).catch(() => '');
    if (h) {
      const one = await git(top, ['log', '-1', `--format=${COMMIT_FORMAT}`, h], { signal }).then((x) => parseCommits(x.stdout)).catch(() => []);
      lists.unshift(one);
    }
  }
  const seen = new Set(); const merged = [];
  for (const l of lists) for (const c of l) if (!seen.has(c.hash)) { seen.add(c.hash); merged.push(c); }
  merged.sort((a, b) => (a.committed < b.committed ? 1 : a.committed > b.committed ? -1 : 0));
  const page = merged.slice(skip, skip + n);
  const more = merged.length > skip + n;
  const rows = page.map((c) => ({ ...decorate(c, rm.map), lane: null, color: null, width: 0, segs: [] }));
  return { rows, cursor: more ? 's1.' + (skip + page.length) : null, more, filtered: true, ...base };
}
