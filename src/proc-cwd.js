/**
 * proc-cwd.js — which of this server's own processes stand in a folder (server review F7, docs/build/next-4.md).
 *
 * A terminal of a project whose shell was `cd`'d into one of its worktrees runs in that worktree, though its
 * alias is the project's. On Linux the processes under this server (shells, the programs started in them) are
 * read from /proc: each one's parent from /proc/<pid>/stat and its folder from /proc/<pid>/cwd. Elsewhere there is
 * no such read, and nothing is answered: what runs in a worktree is then known by its alias only.
 *
 * Read when asked (Remove's checks), never on a timer. git is left out: the server's own status reads run in
 * the worktrees they read.
 */

import { readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { resolve, relative, isAbsolute } from 'node:path';

const within = (dir, p) => { const r = relative(resolve(dir), resolve(p)); return r === '' || (!!r && !r.startsWith('..') && !isAbsolute(r)); };

/** pid → { ppid, comm } of every process /proc shows, or null off Linux. */
function table() {
  if (process.platform !== 'linux') return null;
  let names;
  try { names = readdirSync('/proc'); } catch { return null; }
  const out = new Map();
  for (const n of names) {
    if (!/^\d+$/.test(n)) continue;
    try {
      const s = readFileSync(`/proc/${n}/stat`, 'utf8');
      // "pid (comm) state ppid …": comm may hold spaces and parentheses, so read from the last ')'.
      const close = s.lastIndexOf(')');
      const comm = s.slice(s.indexOf('(') + 1, close);
      const ppid = +s.slice(close + 2).split(' ')[1];
      out.set(+n, { ppid, comm });
    } catch { /* gone meanwhile */ }
  }
  return out;
}

/**
 * The processes under `root` (this server by default) whose folder is `dir` or inside it:
 * [{ pid, comm, cwd }], at most `max`. [] off Linux or when none.
 */
export function processesIn(dir, { root = process.pid, max = 20 } = {}) {
  const t = table();
  if (!t || !dir) return [];
  const kids = new Map();
  for (const [pid, p] of t) { if (!kids.has(p.ppid)) kids.set(p.ppid, []); kids.get(p.ppid).push(pid); }
  const out = [];
  const stack = [...(kids.get(root) || [])];
  const seen = new Set();
  while (stack.length && out.length < max) {
    const pid = stack.pop();
    if (seen.has(pid)) continue;
    seen.add(pid);
    const p = t.get(pid);
    if (!p || p.comm === 'git') continue;
    let cwd = '';
    try { cwd = readlinkSync(`/proc/${pid}/cwd`); } catch { cwd = ''; }
    // The first in it of each line of descent: a shell there, not also the editor it runs.
    if (cwd && within(dir, cwd)) { out.push({ pid, comm: p.comm, cwd }); continue; }
    stack.push(...(kids.get(pid) || []));
  }
  return out;
}
