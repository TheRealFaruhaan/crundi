#!/usr/bin/env node
// Every sentence git says (src/git/words.js, spec section 4) against the spec
// and against scripts/fixtures/git/words.json, which both clients test with.
//   - every error code has its sentence, and the examples give 4.1's sentences
//     word for word; every code the engine or the routes raise is one of them;
//   - every question the engine asks is in ASK and has an example; the 4.2
//     buttons; every act of the routes has a result and a title;
//   - the sentence rules: sentence case, no full stop after a single sentence
//     (errors, results, reasons and titles never end in one), a question's body
//     ends each of several sentences with one, nothing reads "undefined";
//   - words.json is exactly allWords().
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as W from '../src/git/words.js';
import { CODES, classify } from '../src/git/run.js';
import { runner } from './git-fixture.mjs';

const { ok, end } = runner('git words');
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const lf = (s) => s.replace(/\r\n/g, '\n');
const spec = lf(readFileSync(join(root, 'docs', 'build', 'redesign-7b.md'), 'utf8'));
const srcs = [...readdirSync(join(root, 'src', 'git')).filter((f) => f.endsWith('.js')).map((f) => join(root, 'src', 'git', f)), join(root, 'src', 'git-routes.js')]
  .map((f) => ({ f, s: lf(readFileSync(f, 'utf8')) }));
const all = W.allWords();

// ─── Errors ───
ok(CODES.length === Object.keys(W.ERRORS).length && CODES.every((c) => typeof W.ERRORS[c] === 'function'), 'every code has a sentence', CODES.length);
ok(CODES.every((c) => c in W.EXAMPLES.errors) && Object.keys(W.EXAMPLES.errors).every((c) => CODES.includes(c)), 'every code has an example, and only codes do');
{
  const raised = new Set();
  for (const { s } of srcs) for (const m of s.matchAll(/GitError\('([a-z-]+)'|\bcode: '([a-z-]+)'/g)) raised.add(m[1] || m[2]);
  const unknown = [...raised].filter((c) => !CODES.includes(c));
  ok(raised.size > 30 && unknown.length === 0, 'every code the engine and the routes raise has its sentence', unknown.join(', '));
}
{
  const table = spec.split('### 4.1')[1].split('### 4.2')[0];
  const rows = [...table.matchAll(/^\| `([a-z-]+)` \| (.*) \|$/gm)].map((m) => [m[1], m[2].replace(/ \(`[^)]*\)$/, '').replace(/ \(anything else.*\)$/, '')]);
  ok(rows.length >= 34, '4.1 read from the spec', rows.length);
  const off = rows.filter(([c, want]) => W.errorText(c, W.EXAMPLES.errors[c]) !== want).map(([c, want]) => `${c}: "${W.errorText(c, W.EXAMPLES.errors[c])}" not "${want}"`);
  ok(off.length === 0, 'the examples give 4.1\'s sentences word for word', off.join('; '));
  ok(rows.every(([c]) => CODES.includes(c)), 'and every code of 4.1 is a code');
}
ok(W.errorText('dirty', {}) === 'Your changes are in the way' && W.errorText('dirty', { files: ['a'] }) === 'Your changes to 1 file are in the way', 'dirty without files, and with one');
ok(W.errorText('in-progress', { kind: 'rebase' }) === 'A rebase is under way here. Continue or abort it first', 'in-progress names the kind');
ok(W.errorText('nonsense-code') === W.errorText('git'), 'a code it does not know reads as git\'s');
// F147: what is gone, in its own words; a commit stays 'That commit is not here'.
ok(W.errorText('not-found', { what: 'branch', ref: 'feature/x' }) === 'There is no branch feature/x here' && W.errorText('not-found', { what: 'branch' }) === 'That branch is not here any more', 'not-found for a branch names a branch, not a commit (F147)');
ok(/changed since you were asked/.test(W.errorText('not-found', { what: 'changes' })) && W.errorText('not-found', {}) === 'That commit is not here', 'and for a discard whose file changed, it says so (F147)');

// ─── Questions ───
{
  const used = new Set();
  for (const { s } of srcs) for (const m of s.matchAll(/\bask\('([a-zA-Z]+)'/g)) used.add(m[1]);
  const missing = [...used].filter((k) => !(k in W.ASK));
  ok(used.size >= 15 && missing.length === 0, 'every question the engine asks is in ASK', missing.join(', ') || [...used].join(','));
  const examples = new Set(Object.entries(W.EXAMPLES.questions).map(([k, v]) => (Array.isArray(v) ? v[0] : k)));
  const noExample = Object.keys(W.ASK).filter((k) => !examples.has(k));
  ok(noExample.length === 0, 'every question has an example', noExample.join(', '));
}
{
  const q = all.questions;
  const buttons = {
    discard: 'Discard', 'discard-several': 'Discard', discardLines: 'Discard', checkoutDiscard: 'Discard and check out', checkoutCommit: 'Check out',
    leaveCommits: 'Leave them', reset: 'Reset', 'reset-hard': 'Reset and discard', deleteBranch: 'Delete', 'deleteBranch-remote': 'Delete both',
    deleteRemoteBranch: 'Delete on origin', deleteTag: 'Delete', dropStash: 'Drop', rebase: 'Rebase', amendPushed: 'Amend',
    forcePush: 'Force push', skip: 'Skip it', abort: 'Abort',
  };
  const off = Object.entries(buttons).filter(([k, b]) => q[k]?.confirm !== b).map(([k, b]) => `${k}: ${q[k]?.confirm} not ${b}`);
  ok(off.length === 0, 'the buttons of 4.2', off.join('; '));
  const titles = {
    discard: 'Discard your changes to a.js?', 'discard-several': 'Discard your changes to 5 files?', discardLines: 'Discard 3 lines of a.js?',
    checkoutDiscard: 'Check out dev and discard your changes?', checkoutCommit: 'Check out 3f2a1c9 without a branch?', leaveCommits: 'Leave 2 commits behind?',
    reset: 'Reset dev to 3f2a1c9?', deleteBranch: 'Delete feature/x?', 'deleteBranch-remote': 'Delete feature/x here and on origin?', 'deleteBranch-remote-other': 'Delete feature/x here and dev on origin?',
    movedBranch: 'Cherry-pick 2 commits on main?', 'movedBranch-revert': 'Revert 3f2a1c9 on no branch?',
    deleteRemoteBranch: 'Delete feature/x on origin?', deleteTag: 'Delete the tag v1.2?', dropStash: 'Drop this stash?',
    rebase: 'Rebase feature/x onto dev?', amendPushed: 'Amend a commit that is on origin?', forcePush: 'Overwrite origin/dev with yours?',
    skip: 'Leave out "Fix the header"?', abort: 'Abort the merge?', merge: 'Merge feature/x into dev',
  };
  const offT = Object.entries(titles).filter(([k, t]) => q[k]?.title !== t).map(([k, t]) => `${k}: "${q[k]?.title}"`);
  ok(offT.length === 0, 'the titles of 4.2', offT.join('; '));
  ok(q['discard-partly'].body.includes('What is staged stays') && q['discard-new'].body.includes('The file is new, so it is deleted'), 'discard: partly staged, and new');
  ok(q['discard-several'].body === '2 of them are new and are deleted. This cannot be undone.', 'discard several', q['discard-several'].body);
  ok(q['deleteBranch-not-merged'].body === '3 commits are only on this branch' && q.deleteBranch.body === 'Its commits are in dev', 'delete a branch: merged, and not');
  // The followed branch has another name: it is named under the question too, and in the result.
  ok(/Everyone who uses origin loses dev/.test(q['deleteBranch-remote-other'].body) && W.said('branch-delete', { name: 'feature/x', short: '3f2a1c9', remote: 'origin', remoteName: 'dev' }) === 'Deleted feature/x here and dev on origin (it was at 3f2a1c9)', 'delete a branch and the one it follows, of another name: both named');
  ok(q['rebase-pushed'].body.endsWith('3 of them are on origin already, so the next push has to be forced.'), 'rebase of pushed commits');
  ok(q['forcePush-none'].body === 'Nothing on origin is lost', 'force push losing nothing');
  ok(q['abort-resolved'].body.includes('The 2 files you resolved are undone'), 'abort with resolved files');
  ok(q['abort-stash'].title === 'Stop applying the stash?' && /stash stays in the list/.test(q['abort-stash'].body), 'abort after a stash pop says what happens to the stash');
  ok(q.merge.body === '4 commits, 12 files' && q.merge.note === '1 file will conflict', 'the merge form: what comes in, the foreseen conflict', JSON.stringify(q.merge));
  ok(W.ask('merge', { source: 'a', target: 'b', commits: 1, files: 1, conflicts: null }).note !== '', 'a merge whose conflicts are not known says so');
  ok(Object.values(q).every((x) => typeof x.note === 'string' && typeof x.title === 'string' && typeof x.body === 'string' && typeof x.confirm === 'string' && x.confirm), 'every question has title, body, button and note');
}

// ─── Results, titles, reasons, doing, notes ───
{
  const routes = srcs.find((x) => x.f.endsWith('git-routes.js')).s;
  const block = routes.slice(routes.indexOf('function acts('));
  const body = block.slice(0, block.indexOf('\n  }\n'));
  const acts = [...body.matchAll(/^ {6}'?([a-z][a-z-]*)'?: \{$/gm)].map((m) => m[1]);
  ok(acts.length >= 30, 'the acts read from the routes', acts.join(','));
  const noSaid = acts.filter((a) => !(a in W.SAID));
  const noTitle = acts.filter((a) => !(a in W.TITLES));
  ok(noSaid.length === 0, 'every act has its result', noSaid.join(', '));
  ok(noTitle.length === 0, 'every act has the title of its operation', noTitle.join(', '));
  const examples = new Set(Object.entries(W.EXAMPLES.results).map(([k, v]) => (Array.isArray(v) ? v[0] : k)));
  const noEx = Object.keys(W.SAID).filter((k) => !examples.has(k));
  ok(noEx.length === 0, 'every result has an example', noEx.join(', '));
}
{
  const r = all.results;
  const want = {
    checkout: 'Checked out dev', merge: 'Merged feature/x into dev', 'merge-up-to-date': 'dev is already up to date', pull: 'Pulled 3 commits',
    push: 'Pushed 2 commits to origin/dev', fetch: 'Fetched. origin has 2 new branches', rebase: 'Rebased 5 commits onto dev',
    'stash-save': 'Stashed 4 files', 'branch-delete': 'Deleted feature/x (it was at 3f2a1c9)',
  };
  const off = Object.entries(want).filter(([k, s]) => r[k]?.said !== s).map(([k]) => `${k}: "${r[k]?.said}"`);
  ok(off.length === 0, 'the results of 4.3', off.join('; '));
  const reasons = {
    'current-branch': 'This is the branch you are on', 'checked-out-elsewhere': 'Checked out in ~/wt/fix', 'in-progress': 'Finish the merge first',
    'no-remote': 'No remote', 'need-parent': 'A merge commit needs a side', unsupported: 'Not supported by this server',
  };
  const offR = Object.entries(reasons).filter(([k, s]) => all.reasons[k]?.reason !== s).map(([k]) => `${k}: "${all.reasons[k]?.reason}"`);
  ok(offR.length === 0, 'the reasons of 4.3', offR.join('; '));
  ok(Object.keys(W.REASONS).every((k) => k in W.EXAMPLES.reasons), 'every reason has an example');
  ok(Object.keys(W.NOTES).every((k) => k in W.EXAMPLES.notes), 'every note of a diff has an example');
  ok(all.notes.eol.note === 'Only the line endings changed: LF to CRLF', 'the line-ending note');
}
{
  const d = all.doing;
  ok(d.conflicts.doing.label === 'Applying a stash' && d.conflicts.doing.canSkip === false, 'conflicts after a stash pop: "Applying a stash", no Skip', JSON.stringify(d.conflicts.doing));
  ok(d.rebase.doing.canSkip === true && d.merge.doing.canSkip === false, 'a rebase can skip, a merge cannot');
  ok(Object.values(d).every((x) => typeof x.doing.label === 'string' && x.doing.label && !/undefined|null/.test(x.doing.label)), 'every operation in progress has its label');
  ok(Object.keys(W.OP_WORD).every((k) => k in W.EXAMPLES.doing || ['am', 'bisect'].includes(k)), 'the kinds in progress have examples');
}

// ─── The sentence rules, over every row ───
{
  const bad = [];
  const plain = (where, s) => {
    if (typeof s !== 'string') { bad.push(`${where}: not text`); return; }
    if (!s) return;
    if (/undefined|\bnull\b|NaN|\[object/.test(s)) bad.push(`${where}: "${s}"`);
    if (/\s{2,}|^\s|\s$/.test(s)) bad.push(`${where}: spacing "${s}"`);
    if (/\.\./.test(s.replace(/\.\.\./g, ''))) bad.push(`${where}: two full stops "${s}"`);
    // Sentence case: begins with a capital, a name as given (dev, origin/dev, a.js), a count or a quote.
    if (!/^[A-Z0-9"~]|^[a-z][\w./-]*[/.]|^dev\b|^origin\b|^feature\b|^fix\b/.test(s)) bad.push(`${where}: begins "${s}"`);
    // No Title Case: after the first word, a capital only where a sentence starts or a name is.
    const words = s.split(/\s+/).slice(1);
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (/^[A-Z][a-z]+$/.test(w) && !/[.?!:]$/.test(words[i - 1] || s.split(/\s+/)[0]) && !['Git', 'Continue', 'Abort', 'Skip', 'LF', 'CRLF', 'Choose', 'Merge', 'Pull', 'Check', 'Set', 'Try'].includes(w)) bad.push(`${where}: "${w}" in "${s}"`);
    }
  };
  const noStop = (where, s) => { plain(where, s); if (/[.]$/.test(s) && !/\.\.\.$/.test(s)) bad.push(`${where}: ends in a full stop "${s}"`); };
  const paragraph = (where, s) => {
    plain(where, s);
    const parts = s.split(/(?<=[.?!])\s+(?=[A-Z0-9"])/);
    if (parts.length === 1 && /\.$/.test(s)) bad.push(`${where}: one sentence with a full stop "${s}"`);
    if (parts.length > 1 && !/[.?!]$/.test(s)) bad.push(`${where}: several sentences, the last without a full stop "${s}"`);
  };
  for (const [k, x] of Object.entries(all.errors)) noStop(`error ${k}`, x.error);
  for (const [k, x] of Object.entries(all.results)) noStop(`result ${k}`, x.said);
  for (const [k, x] of Object.entries(all.reasons)) noStop(`reason ${k}`, x.reason);
  for (const [k, x] of Object.entries(all.notes)) noStop(`note ${k}`, x.note);
  for (const [k, x] of Object.entries(all.doing)) noStop(`doing ${k}`, x.doing.label);
  for (const [k, x] of Object.entries(all.questions)) {
    plain(`question ${k} title`, x.title);
    if (!/\?$/.test(x.title) && x.ask !== 'merge' && x.ask !== 'push') bad.push(`question ${k}: a question without "?"`);
    paragraph(`question ${k} body`, x.body);
    noStop(`question ${k} note`, x.note);
    noStop(`question ${k} button`, x.confirm);
  }
  for (const k of Object.keys(W.TITLES)) noStop(`title ${k}`, W.title(k, { name: 'feature/x', to: 'feature/y', branch: 'dev', remote: 'origin', ref: 'dev', source: 'feature/x', target: 'dev', onto: 'dev', short: '3f2a1c9', commits: 2, file: 'a.js', to2: 'stage' }));
  ok(bad.length === 0, 'every row: sentence case, full stops as the rules say, nothing undefined', bad.slice(0, 12).join('\n  '));
}
ok(W.sentences(['One']) === 'One' && W.sentences(['One.', 'Two']) === 'One. Two.' && W.sentences(['Why?', 'Two']) === 'Why? Two.' && W.sentences([null, 'Only']) === 'Only', 'sentences(): one has no stop, several each have one');
ok(W.plural(1, 'file') === '1 file' && W.plural(2, 'file') === '2 files' && W.plural(0, 'branch', 'branches') === '0 branches', 'plural()');
ok(W.home('/home/me/p/x', '/home/me') === '~/p/x' && W.home('/home/me', '/home/me') === '~' && W.home('/srv/x', '/home/me') === '/srv/x' && W.home('/home/meant', '/home/me') === '/home/meant', 'home(): the home folder as ~, and only it');

{
  // git commit's status after a resolution that changes nothing, on a branch that has diverged: empty, not diverged.
  const out = "On branch dev\nYour branch and 'origin/dev' have diverged,\nand have 21 and 12 different commits each, respectively.\n\nYou are currently reverting commit 8227363.\n  (all conflicts fixed: run \"git revert --continue\")\n\nnothing to commit, working tree clean\n";
  ok(classify('', out)?.code === 'empty', 'nothing to commit on a diverged branch reads as empty', classify('', out)?.code);
  ok(classify('fatal: Not possible to fast-forward, aborting.')?.code === 'diverged', 'a pull that cannot fast-forward is still diverged');
  ok(W.errorText('not-found', { what: 'conflict' }) === 'That file is not in conflict any more' && W.errorText('not-found', {}) === 'That commit is not here', 'not-found: a file no longer in conflict, else a commit');
}

// ─── words.json ───
{
  const file = JSON.parse(readFileSync(join(here, 'fixtures', 'git', 'words.json'), 'utf8'));
  const same = JSON.stringify(file) === JSON.stringify(all);
  let first = '';
  if (!same) for (const g of Object.keys(all)) for (const k of Object.keys({ ...all[g], ...(file[g] || {}) })) if (!first && JSON.stringify(all[g][k]) !== JSON.stringify(file[g]?.[k])) first = `${g}.${k}`;
  ok(same, 'scripts/fixtures/git/words.json is allWords() (node scripts/gen-git-fixtures.mjs writes it)', first);
}
end();
