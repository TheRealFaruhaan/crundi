// Phase 4's worktree pictures (docs/build/next-4.md E): the rail's rows under Harbour, its groups, a worktree's
// menu, New worktree, Remove, the narrow rail's menu and the top bar of an open one. The stub server predates the
// worktree routes, so this scene answers them from the clients' own fixtures (crates/core/fixtures/worktrees), with
// the project renamed Harbour; nothing in a client is special for a picture.
import { readFileSync } from 'node:fs';

const fx = (name) => JSON.parse(readFileSync(new URL(`../../crates/core/fixtures/worktrees/${name}.json`, import.meta.url), 'utf8').replaceAll('crundi', 'harbour'));
const LIST = fx('list');
const COUNT = LIST.worktrees.length;
const withCount = (p) => (p.alias === 'harbour' ? { ...p, worktrees: COUNT } : p);
const caps = (d) => ({ ...d, server: { ...d.server, capabilities: [...new Set([...(d.server?.capabilities || []), 'worktrees'])] } });
const plan = (url) => {
  const a = url.searchParams.get('alias') || '';
  const p = a.includes('login-page') ? fx('remove-clean') : a.includes('sam') ? fx('remove-refused') : fx('remove-dirty');
  // Its own branch and alias, whatever the fixture's.
  const t = LIST.worktrees.find((w) => w.alias === a);
  return t ? { ...p, alias: a, branch: t.branch } : p;
};

export const scenes = {
  wt: {
    answers: {
      '/api/handshake': caps,
      '/api/projects': (d) => ({ ...d, projects: (d.projects || []).map(withCount) }),
      '/api/state': (d) => ({ ...d, projects: (d.projects || []).map(withCount) }),
    },
    // Answered here, never asked of the stub (shots-front.mjs `fixed`).
    fixed: { '/api/worktrees': () => ({ ...LIST, rev: 'shots-1' }), '/api/worktrees/remove': plan },
    posts: { '/api/worktrees/do': { ok: true, worktree: LIST.worktrees[0] } },
  },
};
