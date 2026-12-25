#!/usr/bin/env node
// The git engine's remote work (src/git/remote.js, jobs.js): fetch, pull, push,
// push refused as non-fast-forward and then with lease, a lease the remote moved
// past, remote branch and tag deletes, credentials kept out of what is shown,
// and a running fetch cancelled leaving the repository usable. All on throwaway
// repositories in a temporary folder; the "slow remote" is a listener on
// 127.0.0.1 inside this test that never answers.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { sandbox, runner } from './git-fixture.mjs';

const sb = sandbox('git-remote');
const E = await import('../src/git/index.js');
const { ok, throws, end } = runner('git engine remote');

// A listener that takes connections and never answers (a remote that hangs), and one that asks for credentials.
const hang = createServer(() => {});
const auth = createServer((req, res) => { res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="x"' }); res.end(); });
await new Promise((d) => hang.listen(0, '127.0.0.1', d));
await new Promise((d) => auth.listen(0, '127.0.0.1', d));
const hangUrl = `http://127.0.0.1:${hang.address().port}/repo.git`;
const authUrl = `http://someone:s3cr3t-token@127.0.0.1:${auth.address().port}/repo.git`;

try {
  const origin = sb.repo('origin.git', { bare: true });
  const a = sb.repo('a');
  sb.change(a, { f: 'base\n' }, 'Base');
  await throws(() => E.fetch({ dir: a }), 'no-remote', 'fetch with no remote: no-remote');
  await throws(() => E.push({ dir: a }), 'no-remote', 'push with no remote: no-remote');
  sb.sh(a, 'remote', 'add', 'origin', origin);
  await throws(() => E.pull({ dir: a }), 'no-upstream', 'pull with no upstream: no-upstream');
  const first = await E.push({ dir: a, setUpstream: true });
  ok(first.outcome === 'pushed' && first.remote === 'origin' && first.dst === 'main', 'the first push, to origin');
  ok((await E.repoState(a)).upstream === 'origin/main', 'and sets the upstream');
  const again = await E.push({ dir: a });
  ok(again.outcome === 'up-to-date', 'pushing again: up to date');
  const b = join(sb.root, 'b');
  sb.sh(sb.root, 'clone', '-q', origin, 'b');
  sb.sh(b, 'config', 'core.autocrlf', 'false');

  // Fetch with progress, and pull fast-forward.
  for (let i = 0; i < 5; i++) sb.change(b, { [`b${i}.txt`]: `from b ${i}\n`.repeat(200) }, `B ${i}`);
  sb.sh(b, 'push', '-q');
  const lines = [];
  const fx = await E.fetch({ dir: a, remote: 'origin', prune: true, onProgress: (l) => lines.push(l) });
  ok(fx.fetched.join() === 'origin', 'fetch one remote');
  ok(lines.length > 0, 'with progress lines as they come', lines.slice(0, 3));
  ok((await E.repoState(a)).behind === 5, 'behind by the five fetched commits');
  let gaveUp = null;
  const pl = await E.pull({ dir: a, cancellable: (v) => { gaveUp = v; } });
  ok(pl.outcome === 'fast-forward' && (await E.repoState(a)).behind === 0, 'pull fast-forwards');
  ok(gaveUp === false, 'and says when it is past the part that can be cancelled');
  ok((await E.pull({ dir: a })).outcome === 'up-to-date', 'pull again: up to date');

  // Diverged: ff-only refuses, merge merges.
  sb.change(a, { 'a1.txt': 'a\n' }, 'A local');
  sb.change(b, { 'b9.txt': 'b\n' }, 'B remote'); sb.sh(b, 'push', '-q');
  await throws(() => E.pull({ dir: a, mode: 'ff-only' }), 'diverged', 'both moved on: ff-only says diverged');
  const pm = await E.pull({ dir: a, mode: 'merge' });
  ok(pm.outcome === 'merged' && (await E.showCommit(a, pm.head)).parents.length === 2, 'pull with merge makes a merge commit');
  await E.push({ dir: a });

  // Pull with rebase that conflicts, aborted.
  sb.sh(b, 'pull', '-q', '--no-rebase');
  sb.change(a, { f: 'a says\n' }, 'A edits f');
  sb.change(b, { f: 'b says\n' }, 'B edits f'); sb.sh(b, 'push', '-q');
  await throws(() => E.pull({ dir: a, mode: 'rebase' }), 'conflict', 'pull with rebase that conflicts stops');
  ok((await E.repoState(a)).operation?.kind === 'rebase', 'with the rebase in progress');
  const pa = await E.previewAbort({ dir: a });
  await E.abortOp({ dir: a, token: pa.token });
  ok(!(await E.repoState(a)).operation, 'and it can be aborted');

  // Push refused as non-fast-forward, then with lease.
  const nf = await throws(() => E.push({ dir: a }), 'non-fast-forward', 'a push the remote is ahead of: non-fast-forward');
  ok(nf?.preview?.state === 'diverged' && nf.preview.commits.some((c) => c.subject === 'B edits f'), 'with the preview of what a lease would replace', nf?.preview);
  await throws(() => E.push({ dir: a, lease: true }), 'confirm', 'with lease but no token: confirm');
  const pp = await E.previewPush({ dir: a });
  ok(pp.state === 'diverged' && pp.danger && pp.expect === sb.head(a, 'origin/main'), 'the lease expects the hash the preview saw');
  // The remote moves after the preview: the lease is refused.
  sb.change(b, { 'late.txt': 'late\n' }, 'B pushes late'); sb.sh(b, 'push', '-q');
  await throws(() => E.push({ dir: a, lease: true, token: pp.token }), 'remote-moved', 'the remote moved since the preview: remote-moved');
  ok(!(await E.git(origin, ['log', '--format=%s', 'main'])).stdout.includes('A edits f'), 'and nothing of ours went');
  await E.fetch({ dir: a });
  const pp2 = await E.previewPush({ dir: a });
  const leased = await E.push({ dir: a, lease: true, token: pp2.token });
  ok(leased.outcome === 'pushed' && (await E.git(origin, ['rev-parse', 'main'])).stdout.trim() === sb.head(a), 'with a fresh preview and its token the lease replaces the remote branch');

  // A new branch with its upstream; deleting it on the remote; tags.
  sb.sh(a, 'checkout', '-q', '-b', 'topic');
  sb.change(a, { t: 't\n' }, 'Topic');
  const tp = await E.push({ dir: a, setUpstream: true });
  ok(tp.dst === 'topic' && (await E.repoState(a)).upstream === 'origin/topic', 'a new branch pushed with its upstream');
  sb.sh(a, 'checkout', '-q', 'main');
  const dr = await throws(() => E.deleteBranch({ dir: a, name: 'topic', remote: 'origin' }), 'confirm', 'deleting a branch on the remote always needs confirming');
  await E.deleteBranch({ dir: a, name: 'topic', remote: 'origin', token: dr.preview.token });
  ok(!(await E.git(origin, ['branch', '--list', 'topic'])).stdout.trim(), 'and then it is gone from the remote');
  await E.createTag({ dir: a, name: 'v1', message: 'One' });
  await E.pushTag({ dir: a, name: 'v1' });
  ok((await E.git(origin, ['tag'])).stdout.includes('v1'), 'a tag pushed');
  const dt = await throws(() => E.deleteTag({ dir: a, name: 'v1', remote: 'origin' }), 'confirm', 'deleting a tag on the remote needs confirming');
  await E.deleteTag({ dir: a, name: 'v1', remote: 'origin', token: dt.preview.token });
  ok(!(await E.git(origin, ['tag'])).stdout.includes('v1'), 'and it goes');
  const dt2 = await throws(() => E.deleteTag({ dir: a, name: 'v1', remote: 'origin' }), 'confirm', 'a tag the remote never had asks the same');
  ok((await E.deleteTag({ dir: a, name: 'v1', remote: 'origin', token: dt2.preview.token })).deleted === 'v1', 'and is no failure: it is not there already (F177)');

  // Credentials never shown.
  sb.sh(a, 'remote', 'add', 'withtoken', authUrl);
  const rm = await E.remotes(a);
  ok(rm.find((x) => x.name === 'withtoken').fetch === `http://127.0.0.1:${auth.address().port}/repo.git`, 'remote addresses have user:token@ taken out');
  const ae = await throws(() => E.fetch({ dir: a, remote: 'withtoken' }), 'auth', 'a remote that asks for credentials: auth, without prompting');
  ok(ae && !JSON.stringify(ae.toJSON()).includes('s3cr3t'), 'and the error says nothing of the token', ae?.toJSON?.());

  // Cancel a running fetch: git stops, the repository is still usable.
  sb.sh(a, 'remote', 'add', 'slow', hangUrl);
  const ctl = new AbortController();
  const t0 = Date.now();
  const p = E.fetch({ dir: a, remote: 'slow', signal: ctl.signal });
  setTimeout(() => ctl.abort(), 300);
  await throws(() => p, 'cancelled', 'a fetch from a remote that hangs, cancelled');
  ok(Date.now() - t0 < 5000, 'stops at once');
  const st = await E.repoState(a);
  ok(st.branch === 'main' && !st.operation, 'the repository is usable after');
  ok((await E.fetch({ dir: a, remote: 'origin' })).fetched[0] === 'origin', 'and the next fetch works (no lock left behind)');
  sb.change(a, { after: 'x\n' }, 'A commit after the cancel');
  ok((await E.push({ dir: a })).outcome === 'pushed', 'and a push');

  // Jobs: follow and cancel.
  const seen = [];
  const off = E.onJob((j) => seen.push(j.state + (j.canCancel ? '+' : '')));
  const job = E.runJob({ dir: a, kind: 'fetch', title: 'Fetch slow', canCancel: true }, ({ signal, progress }) => E.fetch({ dir: a, remote: 'slow', signal, onProgress: progress }));
  ok(job.state === 'running' && job.canCancel && E.runningIn(a).some((j) => j.id === job.id), 'a job runs, and is listed as running in its folder');
  await new Promise((d) => setTimeout(d, 200));
  ok(E.cancel(job.id), 'a fetch job can be cancelled');
  await throws(() => job.done, 'cancelled', 'its promise ends cancelled');
  const j = E.jobOf(job.id);
  ok(j.state === 'cancelled' && j.error.code === 'cancelled' && j.ended && !j.canCancel, 'and the job says so, and is kept to be looked at');
  ok(seen[0] === 'running+' && seen[seen.length - 1] === 'cancelled', 'onJob hears the start and the end', seen);
  off();
  const mj = E.runJob({ dir: a, kind: 'merge', title: 'Merge', canCancel: true }, async () => 'merged');
  ok(!mj.canCancel && !E.cancel(mj.id), 'a merge job cannot be cancelled');
  ok((await mj.done) === 'merged' && E.jobOf(mj.id).result === 'merged', 'a job gives its result');
  const pj = E.runJob({ dir: a, kind: 'pull', title: 'Pull', canCancel: true }, ({ signal, progress, cancellable }) => E.pull({ dir: a, signal, onProgress: progress, cancellable }));
  await pj.done;
  ok(E.jobOf(pj.id).state === 'done' && !E.jobOf(pj.id).canCancel, 'a pull job is cancellable while it fetches, then not');
} finally {
  hang.closeAllConnections?.(); hang.close(); auth.close();
  sb.done();
}
end();
