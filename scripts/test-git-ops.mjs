#!/usr/bin/env node
// The git engine's writes (src/git/): branches, tags, checkout, merge, rebase,
// cherry-pick, revert, stash, reset, commit, and conflicts resolved, continued,
// skipped and aborted. All on throwaway repositories in a temporary folder
// (scripts/git-fixture.mjs), never on this repository. Never a bare git stash.
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { sandbox, runner } from './git-fixture.mjs';

const sb = sandbox('git-ops');
const E = await import('../src/git/index.js');
const { ok, throws, end } = runner('git engine writes');

/** A repository with main and a branch that conflicts with it on one file. */
function conflicted(name, { a = 'main side\n', b = 'feature side\n', base = 'base\n', file = 'f.txt' } = {}) {
  const r = sb.repo(name);
  sb.change(r, { [file]: base, 'other.txt': 'o\n' }, 'Base');
  sb.sh(r, 'checkout', '-q', '-b', 'feature');
  sb.change(r, { [file]: b }, 'Feature changes f');
  sb.sh(r, 'checkout', '-q', 'main');
  sb.change(r, { [file]: a }, 'Main changes f');
  return r;
}

try {
  // ─── Branches, tags, checkout ───
  {
    const r = sb.repo('refs');
    sb.change(r, { 'a': '1\n' }, 'One');
    const made = await E.createBranch({ dir: r, name: 'topic' });
    ok(made.name === 'topic' && made.hash === sb.head(r), 'a branch is made at HEAD');
    await throws(() => E.createBranch({ dir: r, name: 'topic' }), 'exists', 'a branch that exists: exists');
    await throws(() => E.createBranch({ dir: r, name: '--force' }), 'bad-ref', 'a name that git would read as an option is refused');
    await E.createBranch({ dir: r, name: 'café-ünïcode' });
    ok((await E.branches(r)).some((b) => b.name === 'café-ünïcode') && (await E.graph(r, {})).rows[0].refs.some((x) => x.name === 'café-ünïcode'), 'a non-ASCII branch name, in the list and on the graph');
    await E.deleteBranch({ dir: r, name: 'café-ünïcode' });
    await E.createBranch({ dir: r, name: 'feature/new', checkout: true });
    ok((await E.repoState(r)).branch === 'feature/new', 'made and checked out');
    sb.change(r, { 'b': '2\n' }, 'Work on the new branch');
    await E.renameBranch({ dir: r, from: 'feature/new', to: 'feature/renamed' });
    ok((await E.repoState(r)).branch === 'feature/renamed', 'the checked-out branch is renamed');
    await throws(() => E.deleteBranch({ dir: r, name: 'feature/renamed' }), 'current-branch', 'the checked-out branch cannot be deleted');
    await E.checkout({ dir: r, ref: 'main' });
    const merged = await E.deleteBranch({ dir: r, name: 'topic' });
    ok(merged.deleted === 'topic', 'a branch with nothing of its own goes without a token');
    const e = await throws(() => E.deleteBranch({ dir: r, name: 'feature/renamed' }), 'confirm', 'an unmerged branch needs confirming');
    ok(e?.reason === 'not-merged' && e.preview.commits.length === 1 && e.preview.commits[0].subject === 'Work on the new branch' && e.preview.token, 'the preview lists the commit that would be lost, with hash and subject', e?.preview);
    await throws(() => E.deleteBranch({ dir: r, name: 'feature/renamed', token: 'x'.repeat(32) }), 'stale', 'a wrong token is refused as stale');
    const pv = await E.previewDeleteBranch({ dir: r, name: 'feature/renamed' });
    sb.sh(r, 'branch', '-f', 'feature/renamed', 'main');
    const st = await throws(() => E.deleteBranch({ dir: r, name: 'feature/renamed', token: pv.token }), 'stale', 'a token from before the branch moved is stale');
    ok(st?.preview && st.preview.commits.length === 0, 'and the stale error carries the new preview');
    sb.sh(r, 'branch', '-f', 'feature/renamed', pv.hash);
    const pv2 = await E.previewDeleteBranch({ dir: r, name: 'feature/renamed' });
    await E.deleteBranch({ dir: r, name: 'feature/renamed', token: pv2.token });
    ok(!(await E.branches(r)).some((b) => b.name === 'feature/renamed'), 'with the preview\'s token the unmerged branch goes');
    // Worktrees: a branch checked out elsewhere.
    sb.sh(r, 'branch', 'busy');
    const wt = join(sb.root, 'refs-wt');
    sb.sh(r, 'worktree', 'add', '-q', wt, 'busy');
    const ce = await throws(() => E.checkout({ dir: r, ref: 'busy' }), 'checked-out-elsewhere', 'checking out a branch another worktree has: checked-out-elsewhere');
    ok(ce?.worktree === wt && ce.message.includes(wt), 'it says which worktree, plainly', ce?.message);
    await throws(() => E.deleteBranch({ dir: r, name: 'busy' }), 'checked-out-elsewhere', 'and it cannot be deleted from here');
    // Detached checkout of a commit, and of a tag.
    const first = sb.head(r);
    sb.change(r, { 'c': '3\n' }, 'Three');
    const d = await E.checkout({ dir: r, ref: first });
    ok(d.detached && d.head === first && (await E.repoState(r)).detached, 'a commit is checked out as a detached HEAD');
    await E.checkout({ dir: r, ref: 'main' });
    await E.createTag({ dir: r, name: 'v1', at: first });
    await E.createTag({ dir: r, name: 'v1-annotated', message: 'Release one\n\nNotes.' });
    const tg = await E.tags(r);
    ok(tg.find((t) => t.name === 'v1').hash === first && !tg.find((t) => t.name === 'v1').annotated && tg.find((t) => t.name === 'v1-annotated').annotated && tg.find((t) => t.name === 'v1-annotated').message === 'Release one', 'lightweight and annotated tags, each with its commit');
    await throws(() => E.createTag({ dir: r, name: 'v1' }), 'exists', 'a tag that exists: exists');
    const td = await E.checkout({ dir: r, ref: 'v1' });
    ok(td.detached && td.head === first, 'a tag is checked out detached');
    await E.checkout({ dir: r, ref: 'main' });
    await E.deleteTag({ dir: r, name: 'v1' });
    ok(!(await E.tags(r)).some((t) => t.name === 'v1'), 'a tag on a commit a branch has goes without a token');
    // A tag that is the only way to a commit.
    sb.sh(r, 'checkout', '-q', '--detach');
    sb.change(r, { 'lonely': 'x\n' }, 'Only on a tag');
    sb.sh(r, 'tag', 'lonely');
    sb.sh(r, 'checkout', '-q', 'main');
    await throws(() => E.deleteTag({ dir: r, name: 'lonely' }), 'confirm', 'a tag that is the only way to a commit needs confirming');
    // Dirty checkout.
    sb.sh(r, 'checkout', '-q', '-b', 'differs');
    sb.change(r, { 'a': 'differs\n' }, 'a differs');
    sb.sh(r, 'checkout', '-q', 'main');
    writeFileSync(join(r, 'a'), 'local edit\n');
    const dirty = await throws(() => E.checkout({ dir: r, ref: 'differs' }), 'dirty', 'local changes in the way: dirty');
    ok(dirty?.files?.includes('a'), 'with the files in the way', dirty?.files);
    sb.sh(r, 'checkout', '-q', '--', 'a');
    // Upstream.
    const up = await E.setUpstream({ dir: r, branch: 'differs', upstream: 'main' });
    ok(up.upstream === 'main' && (await E.branches(r)).find((b) => b.name === 'differs').upstream === 'main', 'an upstream is set');
    await E.setUpstream({ dir: r, branch: 'differs', upstream: null });
    ok(!(await E.branches(r)).find((b) => b.name === 'differs').upstream, 'and cleared');
  }

  // ─── Merge ───
  {
    const r = conflicted('merge');
    sb.sh(r, 'checkout', '-q', '-b', 'ff', 'main');
    sb.change(r, { 'ff.txt': 'ff\n' }, 'Fast-forwardable');
    sb.sh(r, 'checkout', '-q', 'main');
    const pff = await E.previewMerge({ dir: r, source: 'ff' });
    ok(pff.state === 'fast-forward' && pff.commits.length === 1 && pff.files[0].file === 'ff.txt' && pff.conflicts.length === 0 && pff.act === 'merge' && pff.danger === false, 'preview: a fast-forward, its commit and file', pff);
    const pm = await E.previewMerge({ dir: r, source: 'feature' });
    ok(pm.state === 'merge' && JSON.stringify(pm.conflicts) === '["f.txt"]' && pm.note, 'preview: a merge that will conflict says which file', pm);
    const pt = await E.previewMerge({ dir: r, source: 'feature', target: 'ff' });
    ok(pt.target === 'ff' && pt.conflicts.length === 1, 'preview into another branch, with no working copy for it');
    const up2 = await E.previewMerge({ dir: r, source: 'main', target: 'ff' });
    ok(up2.state === 'up-to-date', 'preview: already merged is up-to-date');
    const m1 = await E.merge({ dir: r, source: 'ff' });
    ok(m1.outcome === 'fast-forward', 'a fast-forward merge');
    const c = await throws(() => E.merge({ dir: r, source: 'feature' }), 'conflict', 'a conflicting merge stops: conflict');
    ok(JSON.stringify(c?.files) === '["f.txt"]', 'with the conflicted files');
    const rs = await E.repoState(r);
    ok(rs.operation?.kind === 'merge' && rs.operation.source === 'feature' && rs.counts.conflicted === 1, 'the state says a merge is in progress, from feature', rs.operation);
    await throws(() => E.merge({ dir: r, source: 'ff' }), 'in-progress', 'another merge during it: in-progress');
    const list = await E.conflicts(r);
    ok(list.a.label === 'main' && list.a.yours && list.b.label === 'feature' && !list.b.yours, 'the sides: a is main (yours), b is feature', list);
    ok(list.files[0].kind === 'both-modified', 'the conflict kind');
    const cf = await E.conflictFile({ dir: r, file: 'f.txt' });
    ok(cf.count === 1 && cf.parts.find((p) => 'n' in p).a === 'main side\n' && cf.parts.find((p) => 'n' in p).b === 'feature side\n', 'the file in parts: each side\'s text', cf.parts);
    await throws(() => E.continueOp({ dir: r }), 'unresolved', 'continue with a conflict left: unresolved');
    await throws(() => E.resolve({ dir: r, file: 'f.txt', choices: {} }), 'unresolved', 'choices that leave a conflict out are refused');
    await E.resolve({ dir: r, file: 'f.txt', choices: { 0: 'ab' } });
    ok(readFileSync(join(r, 'f.txt'), 'utf8') === 'main side\nfeature side\n', 'resolved with both, a then b');
    await E.unresolve({ dir: r, file: 'f.txt' });
    ok(/<<<<<<<[\s\S]*>>>>>>>/.test(readFileSync(join(r, 'f.txt'), 'utf8')) && (await E.status(r)).conflicted.length === 1, 'unresolve puts the conflict back');
    await E.resolve({ dir: r, file: 'f.txt', choices: ['ba'] });
    ok(readFileSync(join(r, 'f.txt'), 'utf8') === 'feature side\nmain side\n', 'resolved with both, b then a');
    const done = await E.continueOp({ dir: r });
    ok(done.done && !(await E.repoState(r)).operation, 'continue makes the merge commit');
    const mc = await E.showCommit(r, done.head);
    ok(mc.parents.length === 2 && /Merge branch 'feature'/.test(mc.subject), 'a merge commit with two parents', mc.subject);
    // A merge aborted.
    const r2 = conflicted('merge-abort');
    await throws(() => E.merge({ dir: r2, source: 'feature' }), 'conflict', 'another conflicting merge');
    const ab = await throws(() => E.abortOp({ dir: r2 }), 'confirm', 'aborting a merge with changes needs confirming');
    ok(ab?.preview?.files?.some((f) => f.file === 'f.txt'), 'the abort preview lists what is lost');
    await E.abortOp({ dir: r2, token: ab.preview.token });
    ok(!(await E.repoState(r2)).operation && readFileSync(join(r2, 'f.txt'), 'utf8') === 'main side\n', 'aborted: back as before');
    await throws(() => E.abortOp({ dir: r2 }), 'nothing-in-progress', 'nothing to abort: nothing-in-progress');
    // A merge with a message of its own still knows where it comes from.
    const r2b = conflicted('merge-message');
    await throws(() => E.merge({ dir: r2b, source: 'feature', message: 'Merge feature into main' }), 'conflict', 'a conflicting merge with a message of its own');
    const r2bs = await E.repoState(r2b);
    ok(r2bs.operation?.source === 'feature', 'its source is still known from "Merge feature into main"', r2bs.operation);
    // --no-ff and squash.
    const r3 = sb.repo('merge-modes');
    sb.change(r3, { a: '1\n' }, 'One');
    sb.sh(r3, 'checkout', '-q', '-b', 's'); sb.change(r3, { s: 's\n' }, 'S'); sb.sh(r3, 'checkout', '-q', 'main');
    const noff = await E.merge({ dir: r3, source: 's', noFf: true, message: 'Merge s, always a commit' });
    ok(noff.outcome === 'merged' && (await E.showCommit(r3, noff.head)).subject === 'Merge s, always a commit', '--no-ff makes a merge commit with the message given');
    sb.sh(r3, 'checkout', '-q', '-b', 'q'); sb.change(r3, { q: 'q\n' }, 'Q'); sb.sh(r3, 'checkout', '-q', 'main');
    const sq = await E.merge({ dir: r3, source: 'q', squash: true });
    ok(sq.outcome === 'squashed' && (await E.status(r3)).staged.some((f) => f.path === 'q'), 'a squash leaves the changes staged');
    await E.commit({ dir: r3, message: 'Squashed q' });
    // Merge in a linked worktree (the worktree's "merge back" uses the same call with dir the main copy).
    const wt = join(sb.root, 'merge-modes-wt');
    sb.sh(r3, 'worktree', 'add', '-q', '-b', 'wt-branch', wt);
    sb.change(wt, { w: 'w\n' }, 'From the worktree');
    const back = await E.merge({ dir: r3, source: 'wt-branch' });
    ok(back.outcome === 'fast-forward' && existsSync(join(r3, 'w')), 'merging a worktree\'s branch back into the main working copy');
  }

  // ─── Rebase: sides swapped, continue, skip, abort ───
  {
    const r = conflicted('rebase');
    sb.sh(r, 'checkout', '-q', 'feature');
    sb.change(r, { 'f2.txt': 'second\n' }, 'Feature second commit');
    const pr = await E.previewRebase({ dir: r, onto: 'main' });
    ok(pr.state === 'rebase' && pr.commits.length === 2 && pr.branch === 'feature' && pr.published.length === 0, 'preview: the commits that are replayed', pr);
    const c = await throws(() => E.rebase({ dir: r, onto: 'main' }), 'conflict', 'a rebase that conflicts stops');
    const op = (await E.repoState(r)).operation;
    ok(op?.kind === 'rebase' && op.step === 1 && op.total === 2 && op.headName === 'feature', 'the state: rebase, step 1 of 2, of feature', op);
    const list = await E.conflicts(r);
    ok(list.a.label === 'main' && !list.a.yours && list.b.label === 'feature' && list.b.yours && /Feature changes f/.test(list.b.sub), 'in a rebase the sides say which is yours: b is feature (git\'s "theirs")', list);
    await E.resolve({ dir: r, file: 'f.txt', take: 'b' });
    ok(readFileSync(join(r, 'f.txt'), 'utf8') === 'feature side\n', 'take b: the feature\'s version');
    const cont = await E.continueOp({ dir: r });
    ok(cont.done && !(await E.repoState(r)).operation && (await E.repoState(r)).branch === 'feature', 'continue finishes the rebase, back on feature');
    // A rebase skipped, then one aborted.
    const r2 = conflicted('rebase-skip');
    sb.sh(r2, 'checkout', '-q', 'feature');
    await throws(() => E.rebase({ dir: r2, onto: 'main' }), 'conflict', 'a second conflicting rebase');
    const sk = await E.skipOp({ dir: r2 });
    ok(sk.done && readFileSync(join(r2, 'f.txt'), 'utf8') === 'main side\n', 'skip drops the conflicting commit and finishes');
    const r3 = conflicted('rebase-abort');
    sb.sh(r3, 'checkout', '-q', 'feature');
    const before = sb.head(r3);
    await throws(() => E.rebase({ dir: r3, onto: 'main' }), 'conflict', 'a third conflicting rebase');
    const pa = await E.previewAbort({ dir: r3 });
    ok(pa.operation.kind === 'rebase' && pa.back === before, 'the abort preview says where the branch goes back to');
    await E.abortOp({ dir: r3, token: pa.token });
    ok(sb.head(r3) === before && !(await E.repoState(r3)).operation, 'aborted: the branch is where it was');
    await throws(() => E.rebase({ dir: r3, onto: '-i' }), 'bad-ref', 'an option as onto is refused');
    // Published commits are named in the preview.
    const rp = sb.repo('rebase-pub');
    sb.change(rp, { a: '1\n' }, 'One');
    const remote = sb.repo('rebase-pub.git', { bare: true });
    sb.sh(rp, 'remote', 'add', 'origin', remote);
    sb.sh(rp, 'checkout', '-q', '-b', 'topic');
    sb.change(rp, { t: '1\n' }, 'Pushed topic commit');
    sb.sh(rp, 'push', '-q', '-u', 'origin', 'topic');
    sb.change(rp, { t2: '1\n' }, 'Local topic commit');
    sb.sh(rp, 'checkout', '-q', 'main'); sb.change(rp, { m: '1\n' }, 'Main moves'); sb.sh(rp, 'checkout', '-q', 'topic');
    const pp = await E.previewRebase({ dir: rp, onto: 'main' });
    ok(pp.published.length === 1 && pp.commits.find((x) => x.hash === pp.published[0]).subject === 'Pushed topic commit' && /has to be forced/.test(pp.body) && pp.danger, 'a rebase preview says which commits are already on the remote', pp);
  }

  // ─── Cherry-pick and revert ───
  {
    const r = conflicted('pick');
    sb.sh(r, 'checkout', '-q', 'feature');
    sb.change(r, { 'p1.txt': '1\n' }, 'Pick one'); const h1 = sb.head(r);
    sb.change(r, { 'p2.txt': '2\n' }, 'Pick two'); const h2 = sb.head(r);
    const conflicting = sb.head(r, 'HEAD~2');
    sb.sh(r, 'checkout', '-q', 'main');
    const two = await E.cherryPick({ dir: r, commits: [h1, h2] });
    ok(two.outcome === 'picked' && existsSync(join(r, 'p1.txt')) && existsSync(join(r, 'p2.txt')), 'two commits picked, in order');
    await throws(() => E.cherryPick({ dir: r, commits: [h1] }), 'empty', 'picking what is already here: empty');
    ok(!(await E.repoState(r)).operation || (await E.skipOp({ dir: r }), true), 'and the empty pick can be skipped');
    await throws(() => E.cherryPick({ dir: r, commits: [conflicting] }), 'conflict', 'a conflicting cherry-pick stops');
    const list = await E.conflicts(r);
    ok(list.operation.kind === 'cherry-pick' && list.a.label === 'main' && /Feature changes f/.test(list.b.sub), 'the sides of a cherry-pick');
    await throws(() => E.resolve({ dir: r, file: 'f.txt', text: '<<<<<<< x\na\n=======\nb\n>>>>>>> y\n' }), 'markers', 'edited text that still has markers: markers');
    await E.resolve({ dir: r, file: 'f.txt', text: 'edited by hand\n' });
    const cont = await E.continueOp({ dir: r });
    ok(cont.done && readFileSync(join(r, 'f.txt'), 'utf8') === 'edited by hand\n', 'resolved by edited text and continued');
    await throws(() => E.cherryPick({ dir: r, commits: ['nothex'] }), 'bad-ref', 'only hashes are picked');
    // A cherry-pick aborted.
    sb.change(r, { 'f.txt': 'main again\n' }, 'Main again');
    await throws(() => E.cherryPick({ dir: r, commits: [conflicting] }), 'conflict', 'a conflicting cherry-pick again');
    const pca = await E.previewAbort({ dir: r });
    await E.abortOp({ dir: r, token: pca.token });
    ok(!(await E.repoState(r)).operation && readFileSync(join(r, 'f.txt'), 'utf8') === 'main again\n', 'a cherry-pick aborted');
    // A merge commit: it needs a parent.
    const rm = sb.repo('pick-merge');
    sb.change(rm, { a: '1\n' }, 'One');
    sb.sh(rm, 'checkout', '-q', '-b', 'side'); sb.change(rm, { s: '1\n' }, 'Side'); sb.sh(rm, 'checkout', '-q', 'main');
    sb.change(rm, { m: '1\n' }, 'Main'); sb.stamp(); sb.sh(rm, 'merge', '-q', '--no-edit', 'side'); const mh = sb.head(rm);
    sb.sh(rm, 'checkout', '-q', '-b', 'target', 'HEAD~1');
    await throws(() => E.cherryPick({ dir: rm, commits: [mh] }), 'need-parent', 'a merge commit without a parent: need-parent');
    const pm = await E.cherryPick({ dir: rm, commits: [mh], parent: 1 });
    ok(pm.outcome === 'picked' && existsSync(join(rm, 's')), 'with parent 1, the side\'s changes come over');
    sb.sh(rm, 'checkout', '-q', 'main');
    const rv = await E.revert({ dir: rm, commits: [mh], parent: 1 });
    ok(rv.outcome === 'reverted' && !existsSync(join(rm, 's')), 'a merge commit reverted with its parent: the side\'s changes go');
    // A revert that conflicts, aborted.
    const rr = sb.repo('revert');
    sb.change(rr, { f: '1\n' }, 'One'); sb.change(rr, { f: '2\n' }, 'Two'); const two2 = sb.head(rr); sb.change(rr, { f: '3\n' }, 'Three');
    await throws(() => E.revert({ dir: rr, commits: [two2] }), 'conflict', 'a revert that conflicts stops');
    ok((await E.repoState(rr)).operation?.kind === 'revert', 'the state says revert');
    const pa = await E.previewAbort({ dir: rr });
    await E.abortOp({ dir: rr, token: pa.token });
    ok(!(await E.repoState(rr)).operation && readFileSync(join(rr, 'f'), 'utf8') === '3\n', 'the revert is aborted');
    // Skip a revert step.
    await throws(() => E.revert({ dir: rr, commits: [two2] }), 'conflict', 'the revert again');
    const sk = await E.skipOp({ dir: rr });
    ok(sk.done && readFileSync(join(rr, 'f'), 'utf8') === '3\n', 'skipped');
  }

  // ─── Conflicts of other kinds, and CRLF ───
  {
    const r = sb.repo('kinds');
    sb.change(r, { 'del.txt': 'keep me?\n', 'crlf.txt': 'one\r\ntwo\r\nthree\r\n', 'bin.dat': Buffer.from([0, 1, 2]) }, 'Base');
    sb.sh(r, 'checkout', '-q', '-b', 'other');
    sb.sh(r, 'rm', '-q', 'del.txt');
    sb.change(r, { 'crlf.txt': 'one\r\nOTHER\r\nthree\r\n', 'bin.dat': Buffer.from([0, 9, 9]), 'added.txt': 'other add\n' }, 'Other side');
    sb.sh(r, 'checkout', '-q', 'main');
    sb.change(r, { 'del.txt': 'changed here\n', 'crlf.txt': 'one\r\nMAIN\r\nthree\r\n', 'bin.dat': Buffer.from([0, 7, 7]), 'added.txt': 'main add\n' }, 'Main side');
    await throws(() => E.merge({ dir: r, source: 'other' }), 'conflict', 'a merge with four kinds of conflict');
    const list = await E.conflicts(r);
    const kind = (f) => list.files.find((x) => x.file === f)?.kind;
    ok(kind('del.txt') === 'deleted-by-them' && kind('added.txt') === 'both-added' && kind('crlf.txt') === 'both-modified', 'kinds: deleted by them, both added, both modified', list.files);
    ok(list.files.find((x) => x.file === 'bin.dat')?.binary, 'a binary conflict is marked');
    ok((await E.status(r)).conflicted.length === 4 && !(await E.status(r)).staged.some((f) => f.path === 'crlf.txt'), 'each conflicted file is one row');
    const cf = await E.conflictFile({ dir: r, file: 'crlf.txt' });
    ok(cf.eol === 'crlf' && cf.parts.find((p) => 'n' in p).a === 'MAIN\r\n', 'a CRLF conflict keeps its line endings in parts');
    await E.resolve({ dir: r, file: 'crlf.txt', choices: { 0: 'ab' } });
    ok(readFileSync(join(r, 'crlf.txt'), 'utf8') === 'one\r\nMAIN\r\nOTHER\r\nthree\r\n', 'resolved: CRLF exactly as it was');
    await E.unresolve({ dir: r, file: 'crlf.txt' });
    await E.resolve({ dir: r, file: 'crlf.txt', text: 'one\ntyped\nthree\n' });
    ok(readFileSync(join(r, 'crlf.txt'), 'utf8') === 'one\r\ntyped\r\nthree\r\n', 'typed in a text box, which gives plain line ends: the CRLF file keeps its own');
    await E.resolve({ dir: r, file: 'bin.dat', take: 'b' });
    ok(readFileSync(join(r, 'bin.dat'))[1] === 9, 'a binary file resolved by taking a side');
    await E.resolve({ dir: r, file: 'del.txt', action: 'delete' });
    ok(!existsSync(join(r, 'del.txt')), 'a deleted-by-them file resolved by deleting it');
    await E.resolve({ dir: r, file: 'added.txt', take: 'a' });
    const cont = await E.continueOp({ dir: r });
    ok(cont.done, 'all resolved, the merge goes on');
  }

  // ─── Stash ───
  {
    const r = sb.repo('stash');
    sb.change(r, { f: 'base\n' }, 'Base');
    writeFileSync(join(r, 'f'), 'first stash\n');
    const s1 = await E.stashSave({ dir: r, message: 'first' });
    writeFileSync(join(r, 'f'), 'second stash\n'); writeFileSync(join(r, 'new.txt'), 'untracked\n');
    const s2 = await E.stashSave({ dir: r, message: 'second, with untracked', untracked: true });
    ok(!existsSync(join(r, 'new.txt')), 'untracked files go into the stash when asked');
    await throws(() => E.stashSave({ dir: r, message: 'nothing' }), 'empty', 'nothing to stash: empty');
    let list = await E.stashList(r);
    ok(list.length === 2 && list[0].hash === s2.hash && list[0].message === 'second, with untracked' && list[0].branch === 'main' && list[1].index === 1, 'the list: newest first, with message, branch and index', list);
    const show = await E.stashShow({ dir: r, hash: s2.hash });
    ok(show.files.some((f) => f.file === 'f') && show.untracked.some((f) => f.file === 'new.txt'), 'a stash shows its files and untracked files');
    // Drop by hash: the older one, even after another stash was pushed on top.
    writeFileSync(join(r, 'f'), 'third\n');
    const s3 = await E.stashSave({ dir: r, message: 'third' });
    const d = await throws(() => E.stashDrop({ dir: r, hash: s1.hash }), 'confirm', 'dropping a stash needs confirming');
    ok(d?.preview?.files?.some((f) => f.file === 'f'), 'the drop preview lists its files');
    await E.stashDrop({ dir: r, hash: s1.hash, token: d.preview.token });
    list = await E.stashList(r);
    ok(list.length === 2 && list.map((s) => s.hash).join() === [s3.hash, s2.hash].join(), 'the stash dropped is the one named by hash, not by index');
    await throws(() => E.stashApply({ dir: r, hash: s1.hash }), 'not-found', 'a dropped stash: not-found');
    await E.stashApply({ dir: r, hash: s3.hash });
    ok(readFileSync(join(r, 'f'), 'utf8') === 'third\n' && (await E.stashList(r)).length === 2, 'apply keeps the stash');
    sb.sh(r, 'checkout', '-q', '--', 'f');
    await E.stashPop({ dir: r, hash: s3.hash });
    ok((await E.stashList(r)).length === 1, 'pop drops it');
    sb.sh(r, 'checkout', '-q', '--', 'f');
    // Pop that conflicts: the stash is kept; resolved, or aborted.
    sb.change(r, { f: 'committed meanwhile\n' }, 'Meanwhile');
    const pc = await throws(() => E.stashPop({ dir: r, hash: s2.hash }), 'conflict', 'a pop that conflicts stops');
    ok(pc?.kept && (await E.stashList(r)).length === 1, 'and keeps the stash');
    const st = await E.repoState(r);
    ok(st.operation?.kind === 'conflicts', 'the state: conflicts with no operation (a stash apply)');
    const sides = await E.conflicts(r);
    ok(sides.b.label === 'the stash', 'the sides name the stash');
    const pa = await E.previewAbort({ dir: r });
    await E.abortOp({ dir: r, token: pa.token });
    ok(!(await E.repoState(r)).operation && readFileSync(join(r, 'f'), 'utf8') === 'committed meanwhile\n', 'aborted: the files as before the pop');
    for (const f of ['new.txt']) if (existsSync(join(r, f))) sb.try(r, 'clean', '-fdq');
    await throws(() => E.stashPop({ dir: r, hash: s2.hash }), 'conflict', 'the pop again');
    const res = await E.resolve({ dir: r, file: 'f', take: 'b' });
    ok(res.left.length === 0 && !(await E.repoState(r)).operation, 'resolving the last file ends it: a stash apply has nothing to continue');
    ok(readFileSync(join(r, 'f'), 'utf8') === 'second stash\n' && (await E.stashList(r)).length === 1, 'the stash\'s side is taken, and the stash is still there to drop');
    await throws(() => E.continueOp({ dir: r }), 'nothing-in-progress', 'continue after that: nothing-in-progress');
    sb.sh(r, 'reset', '-q', '--hard'); sb.try(r, 'clean', '-fdq');
    const sbr = await E.stashBranch({ dir: r, hash: s2.hash, branch: 'from-stash' });
    ok(sbr.branch === 'from-stash' && (await E.repoState(r)).branch === 'from-stash' && (await E.stashList(r)).length === 0, 'a branch from a stash, applied and dropped');
  }

  // ─── Reset ───
  {
    const r = sb.repo('reset');
    sb.change(r, { f: '1\n' }, 'One'); const one = sb.head(r);
    sb.change(r, { f: '2\n' }, 'Two');
    sb.change(r, { f: '3\n' }, 'Three');
    for (const mode of ['soft', 'mixed', 'hard']) {
      const p = await E.previewReset({ dir: r, to: one, mode });
      ok(p.commits.length === 2 && p.commits.every((c) => c.kept === false) && p.token && p.act === 'reset', `${mode}: the preview lists the two commits leaving, none kept elsewhere`);
      await throws(() => E.reset({ dir: r, to: one, mode }), 'confirm', `${mode}: without the token, confirm`);
    }
    writeFileSync(join(r, 'f'), 'uncommitted\n');
    const ph = await E.previewReset({ dir: r, to: one, mode: 'hard' });
    ok(ph.files.length === 1 && ph.files[0].file === 'f' && ph.danger, 'hard: the files whose changes are thrown away');
    writeFileSync(join(r, 'f'), 'edited after the preview\n');
    const stale = await throws(() => E.reset({ dir: r, to: one, mode: 'hard', token: ph.token }), 'stale', 'a token from before an edit is stale');
    ok(stale?.preview?.token && stale.preview.token !== ph.token, 'with the new preview');
    const ps = await E.previewReset({ dir: r, to: one, mode: 'soft' });
    await E.reset({ dir: r, to: one, mode: 'soft', token: ps.token });
    ok(sb.head(r) === one && (await E.status(r)).staged.some((f) => f.path === 'f'), 'soft: the branch moves, changes stay staged');
    sb.sh(r, 'reset', '-q', '--hard', 'ORIG_HEAD');
    const pm = await E.previewReset({ dir: r, to: one, mode: 'mixed' });
    await E.reset({ dir: r, to: one, mode: 'mixed', token: pm.token });
    ok(sb.head(r) === one && (await E.status(r)).unstaged.some((f) => f.path === 'f') && !(await E.status(r)).staged.length, 'mixed: the changes stay in the files, unstaged');
    sb.sh(r, 'reset', '-q', '--hard', 'ORIG_HEAD');
    writeFileSync(join(r, 'f'), 'dirty\n');
    const ph2 = await E.previewReset({ dir: r, to: one, mode: 'hard' });
    await E.reset({ dir: r, to: one, mode: 'hard', token: ph2.token });
    ok(sb.head(r) === one && readFileSync(join(r, 'f'), 'utf8') === '1\n', 'hard: the branch and the files go back');
    sb.sh(r, 'branch', 'keeps', 'ORIG_HEAD');
    sb.sh(r, 'reset', '-q', '--hard', 'keeps');
    const pk = await E.previewReset({ dir: r, to: one, mode: 'hard' });
    ok(pk.commits.every((c) => c.kept === true) && !pk.note, 'commits another branch still has are marked kept');
  }

  // ─── Commit ───
  {
    const r = sb.repo('commit');
    sb.change(r, { f: '1\n' }, 'One');
    await throws(() => E.commit({ dir: r, message: 'Nothing' }), 'nothing-staged', 'nothing staged: nothing-staged');
    await throws(() => E.commit({ dir: r, message: '  ' }), 'bad-input', 'an empty message is refused');
    writeFileSync(join(r, 'f'), '2\n'); sb.sh(r, 'add', 'f');
    const c = await E.commit({ dir: r, message: 'Subject line\n\nA body with "quotes" and ünïcode.' });
    const shown = await E.showCommit(r, c.hash);
    ok(shown.subject === 'Subject line' && shown.body === 'A body with "quotes" and ünïcode.', 'a commit with a subject and a body, exactly');
    const a = await E.commit({ dir: r, amend: true, message: 'Amended subject' });
    ok(a.subject === 'Amended subject' && (await E.showCommit(r, a.hash)).parents[0] === shown.parents[0], 'an amend replaces the last commit');
    const keep = await E.commit({ dir: r, amend: true });
    ok(keep.subject === 'Amended subject', 'an amend with no message keeps its message');
    writeFileSync(join(r, 'f'), '3\n');
    const all = await E.commit({ dir: r, message: 'All tracked', all: true });
    ok(all.subject === 'All tracked' && !(await E.status(r)).unstaged.length, 'all: stages tracked changes first');
    // A hook that refuses, and no identity.
    writeFileSync(join(r, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\necho "no commits today" >&2\nexit 1\n', { mode: 0o755 });
    writeFileSync(join(r, 'f'), '4\n'); sb.sh(r, 'add', 'f');
    const hk = await throws(() => E.commit({ dir: r, message: 'Refused' }), 'hook', 'a pre-commit hook that refuses: hook');
    ok(hk?.detail.includes('no commits today'), 'with the hook\'s own words as the detail');
    sb.sh(r, 'config', 'core.hooksPath', '/nonexistent-hooks');
    const keepEnv = { ...process.env };
    for (const k of ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'EMAIL']) delete process.env[k];
    sb.sh(r, 'config', 'user.useConfigOnly', 'true');
    await throws(() => E.commit({ dir: r, message: 'Who?' }), 'no-identity', 'no name and email on this machine: no-identity');
    Object.assign(process.env, keepEnv);
  }
} finally {
  sb.done();
}
end();
