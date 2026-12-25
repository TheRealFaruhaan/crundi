#!/usr/bin/env node
// Staging by file, hunk and single line (src/git/inspect.js): single-line
// staging in a CRLF file keeps every \r, unstaging and discarding lines, a new
// file staged in part, a diff token that went stale, and discarding whole files
// back to what is staged. All on throwaway repositories in a temporary folder.
import { writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { sandbox, runner } from './git-fixture.mjs';

const sb = sandbox('git-lines');
const E = await import('../src/git/index.js');
const { ok, throws, end } = runner('git engine lines');
const staged = (r, f) => sb.sh(r, 'show', `:${f}`);
const idx = (h, k, t) => h.lines.findIndex((l) => l.k === k && l.t === t);

try {
  const r = sb.repo('lines');
  const base = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel', 'india', 'juliet', 'kilo', 'lima'].join('\r\n') + '\r\n';
  sb.change(r, { 'crlf.txt': base, 'lf.txt': 'one\ntwo\nthree\n' }, 'Base');

  // Two hunks in a CRLF file; stage one line of the first.
  writeFileSync(join(r, 'crlf.txt'), base.replace('bravo', 'BRAVO').replace('charlie', 'CHARLIE').replace('kilo', 'KILO'));
  let d = await E.fileDiff(r, { file: 'crlf.txt' });
  ok(d.hunks.length === 2 && d.eol === 'crlf', 'two hunks in a CRLF file', d.hunks.map((h) => h.head));
  const h0 = d.hunks[0];
  const pick = [idx(h0, '-', 'bravo'), idx(h0, '+', 'BRAVO')];
  ok(pick.every((i) => i >= 0), 'the lines are found by their text, with no line ending');
  const res = await E.applyLines(r, { file: 'crlf.txt', of: 'work', to: 'stage', diff: d.token, hunks: [{ id: h0.id, lines: pick }] });
  ok(res.applied === 2, 'two lines applied (the - and the + of one change)');
  const inIndex = staged(r, 'crlf.txt');
  ok(inIndex === base.replace('bravo', 'BRAVO'), 'the index has only that one line changed, every CRLF kept exactly', JSON.stringify(inIndex.slice(0, 60)));
  ok(readFileSync(join(r, 'crlf.txt'), 'utf8').includes('CHARLIE\r\n'), 'the folder keeps all its changes');
  const st = await E.status(r);
  ok(st.staged.some((f) => f.path === 'crlf.txt') && st.unstaged.some((f) => f.path === 'crlf.txt'), 'the file is now both staged and changed');

  // The old token is stale now; the answer carries the new diff.
  const stale = await throws(() => E.applyLines(r, { file: 'crlf.txt', of: 'work', to: 'stage', diff: d.token, hunks: [{ id: 0 }] }), 'stale', 'the diff token from before is stale');
  ok(stale?.diff?.token && stale.diff.token !== d.token, 'with the diff as it is now');

  // A whole hunk (the second one) staged.
  d = res.diff;
  const kiloHunk = d.hunks.find((h) => h.lines.some((l) => l.t === 'KILO'));
  await E.applyLines(r, { file: 'crlf.txt', of: 'work', to: 'stage', diff: d.token, hunks: [{ id: kiloHunk.id }] });
  ok(staged(r, 'crlf.txt') === base.replace('bravo', 'BRAVO').replace('kilo', 'KILO'), 'a whole hunk staged');

  // Unstage one line back out of the index.
  let di = await E.fileDiff(r, { file: 'crlf.txt', of: 'index' });
  const hk = di.hunks.find((h) => h.lines.some((l) => l.t === 'KILO'));
  await E.applyLines(r, { file: 'crlf.txt', of: 'index', to: 'unstage', diff: di.token, hunks: [{ id: hk.id, lines: [idx(hk, '-', 'kilo'), idx(hk, '+', 'KILO')] }] });
  ok(staged(r, 'crlf.txt') === base.replace('bravo', 'BRAVO'), 'one change unstaged; the other stays staged');
  ok(readFileSync(join(r, 'crlf.txt'), 'utf8').includes('KILO\r\n'), 'and the folder still has it');

  // Discard one line in the folder: back to what is staged.
  d = await E.fileDiff(r, { file: 'crlf.txt' });
  const hc = d.hunks.find((h) => h.lines.some((l) => l.t === 'CHARLIE'));
  await E.applyLines(r, { file: 'crlf.txt', of: 'work', to: 'discard', diff: d.token, hunks: [{ id: hc.id, lines: [idx(hc, '-', 'charlie'), idx(hc, '+', 'CHARLIE')] }] });
  const now = readFileSync(join(r, 'crlf.txt'), 'utf8');
  ok(now === base.replace('bravo', 'BRAVO').replace('kilo', 'KILO'), 'a discarded line goes back, the rest of the folder\'s changes stay, CRLF exact', JSON.stringify(now));

  // Choosing only a removed line: the added line next to it is left out.
  writeFileSync(join(r, 'lf.txt'), 'one\nTWO\nthree\n');
  d = await E.fileDiff(r, { file: 'lf.txt' });
  await E.applyLines(r, { file: 'lf.txt', of: 'work', to: 'stage', diff: d.token, hunks: [{ id: 0, lines: [idx(d.hunks[0], '-', 'two')] }] });
  ok(staged(r, 'lf.txt') === 'one\nthree\n', 'only the removal staged');
  di = await E.fileDiff(r, { file: 'lf.txt', of: 'index' });
  await E.applyLines(r, { file: 'lf.txt', of: 'index', to: 'unstage', diff: di.token, hunks: [{ id: 0 }] });
  ok(staged(r, 'lf.txt') === 'one\ntwo\nthree\n', 'and unstaged again as a whole hunk');

  // A new file staged in part.
  writeFileSync(join(r, 'brand new.txt'), 'first\nsecond\nthird\n');
  d = await E.fileDiff(r, { file: 'brand new.txt' });
  await E.applyLines(r, { file: 'brand new.txt', of: 'work', to: 'stage', diff: d.token, hunks: [{ id: 0, lines: [0, 2] }] });
  ok(staged(r, 'brand new.txt') === 'first\nthird\n', 'an untracked file staged two lines of three');
  await throws(() => E.applyLines(r, { file: 'crlf.txt', of: 'index', to: 'discard', diff: 'x', hunks: [{ id: 0 }] }), 'bad-input', 'discarding from the index is not a thing');
  await throws(() => E.applyLines(r, { file: 'crlf.txt', of: 'work', to: 'stage', diff: d.token, hunks: [] }), 'bad-input', 'no hunks: bad-input');
  await throws(() => E.applyLines(r, { file: '../outside', of: 'work', to: 'stage', diff: 'x', hunks: [{ id: 0 }] }), 'bad-path', 'a path outside: bad-path');

  // Whole files: stage, unstage, discard back to what is staged.
  await E.stage(r, { files: ['brand new.txt'] });
  ok(staged(r, 'brand new.txt') === 'first\nsecond\nthird\n', 'a whole file staged');
  await E.unstage(r, { files: ['brand new.txt'] });
  ok((await E.status(r)).untracked.some((f) => f.path === 'brand new.txt'), 'unstaged: a new file is untracked again');
  rmSync(join(r, 'lf.txt'));
  await E.stage(r, { files: ['lf.txt'] });
  ok((await E.status(r)).staged.some((f) => f.path === 'lf.txt' && f.status === 'deleted'), 'a deleted file is staged as deleted');
  await E.unstage(r, { files: ['lf.txt'] });
  sb.sh(r, 'checkout', '--', 'lf.txt');

  // Discard needs the preview's token; it keeps what is staged.
  writeFileSync(join(r, 'lf.txt'), 'staged version\n'); sb.sh(r, 'add', 'lf.txt');
  writeFileSync(join(r, 'lf.txt'), 'folder version\n');
  const no = await throws(() => E.discard(r, { files: ['lf.txt', 'brand new.txt'] }), 'confirm', 'discard without the token: confirm');
  const pv = no.preview;
  ok(pv.files.length === 2 && pv.files.find((f) => f.file === 'brand new.txt').status === 'untracked' && pv.files.find((f) => f.file === 'lf.txt').add === 1, 'the preview lists each file with its counts', pv.files);
  writeFileSync(join(r, 'lf.txt'), 'folder version, edited again\n');
  await throws(() => E.discard(r, { files: ['lf.txt', 'brand new.txt'], token: pv.token }), 'stale', 'an edit after the preview makes the token stale');
  const pv2 = await E.previewDiscard(r, { files: ['lf.txt', 'brand new.txt'] });
  await E.discard(r, { files: ['lf.txt', 'brand new.txt'], token: pv2.token });
  ok(readFileSync(join(r, 'lf.txt'), 'utf8') === 'staged version\n', 'a discarded file goes back to what is staged, not to HEAD');
  ok(!existsSync(join(r, 'brand new.txt')), 'a discarded untracked file is deleted');
  await throws(() => E.previewDiscard(r, { files: ['crlf.txt'] }).then((p) => (p.files.length ? p : null)).then(async () => { await E.previewDiscard(r, { files: ['nothing-here.txt'] }); }), 'not-found', 'a file with no changes: not-found');

  // An empty repository: unstage works with no HEAD.
  const u = sb.repo('unborn');
  writeFileSync(join(u, 'x.txt'), 'x\n');
  await E.stage(u, { files: ['x.txt'] });
  ok((await E.status(u)).staged.length === 1, 'staged in a repository with no commits');
  await E.unstage(u, { files: ['x.txt'] });
  ok((await E.status(u)).untracked.length === 1 && !(await E.status(u)).staged.length, 'and unstaged with no HEAD');
  const first = await E.commit({ dir: u, message: 'First', all: false }).catch((e) => e);
  ok(first.code === 'nothing-staged', 'committing nothing in an empty repository: nothing-staged');
} finally {
  sb.done();
}
end();
