/**
 * git/history.js — today's history answers on the engine: the commits of the
 * checked-out branch, a page at a time, and one commit's changes. These were
 * src/git-log.js (synchronous); `/api/git/log` and `/api/git/show` answer the
 * same shapes as before, so an older client sees no difference.
 */
import { git, GitError, topOf, FS, RS, isoDate } from './run.js';
import { showCommit } from './inspect.js';

/** `git log` output in our format to commits. */
export function parseLog(raw) {
  const out = [];
  for (const rec of String(raw || '').split(RS)) {
    const t = rec.replace(/^\n+/, '');
    if (!t.trim()) continue;
    const [hash, parents, author, email, date, refs, subject, body] = t.split(FS);
    if (!hash || !/^[0-9a-f]{7,64}$/.test(hash)) continue;
    out.push({
      hash,
      short: hash.slice(0, 7),
      parents: (parents || '').split(' ').filter(Boolean),
      author: author || '',
      email: email || '',
      date: isoDate(date),
      refs: (refs || '').split(',').map((s) => s.trim()).filter(Boolean),
      subject: subject || '',
      body: (body || '').trim(),
    });
  }
  return out;
}

const FORMAT = ['%H', '%P', '%an', '%ae', '%aI', '%D', '%s', '%b'].join('%x1f') + '%x1e';

/** The last commits reachable from HEAD, newest first. → { commits, more } */
export async function gitLog(dir, { limit = 50, skip = 0, signal } = {}) {
  const top = await topOf(dir);
  const n = Math.max(1, Math.min(200, parseInt(limit, 10) || 50));
  const s = Math.max(0, parseInt(skip, 10) || 0);
  let raw = '';
  // A repository with no commits yet has no HEAD to log: that is an empty history.
  const h = await git(top, ['rev-parse', '--verify', '--quiet', 'HEAD'], { ok: [0, 1], signal });
  if (!h.stdout.trim()) return { commits: [], more: false };
  try {
    raw = (await git(top, ['log', `--max-count=${n + 1}`, `--skip=${s}`, `--format=${FORMAT}`, 'HEAD', '--'], { signal })).stdout;
  } catch (err) {
    // A repository with no commits yet has no HEAD to log: that is an empty history.
    if (err.code === 'no-commits' || /does not have any commits|unknown revision|bad default revision|ambiguous argument 'HEAD'/i.test(String(err.detail || err.message))) return { commits: [], more: false };
    throw err;
  }
  const commits = parseLog(raw);
  return { commits: commits.slice(0, n), more: commits.length > n };
}

/** One commit: who, when, the message, which files, and the patch (cut at 400 KB). */
export async function gitShow(dir, hash, { signal } = {}) {
  if (!/^[0-9a-f]{4,64}$/i.test(String(hash || ''))) throw new GitError('bad-input', 'Not a commit id');
  const c = await showCommit(dir, String(hash).toLowerCase(), { signal });
  return { ...c, files: c.files.map(({ file, add, del, binary }) => ({ file, add, del, binary })) };
}
