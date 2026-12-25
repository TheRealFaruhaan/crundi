/**
 * git/conflicts.js — files in conflict, and resolving them.
 *
 *   conflicts(dir)                 { operation, a, b, files: [{ file, kind, binary }] }
 *   conflictFile({ dir, file })    { file, kind, binary, eol, a, b, parts, count }
 *   resolve({ dir, file, choices | take | text | action })
 *   unresolve({ dir, file })       put the conflict back (git checkout -m)
 *
 * The two sides are `a` and `b`, never "ours" and "theirs": in a rebase git
 * swaps those (ours is the branch being rebased onto, theirs is your commit),
 * so each side says what it is: { label, sub, yours }. `a` is always what git
 * calls ours (the side of HEAD), `b` what it calls theirs; `yours` marks the
 * side that is the person's own work.
 *
 * Parts of a file: [{ text } | { n, a, b, base }], in order; joined back they
 * are the file exactly, line endings included. `base` is the common version's
 * text of that part (from the file's diff3 markers, or else from git's own three
 * versions), '' when it had none there, and null only when the file had no common
 * version at all (added on both sides).
 *
 * Bytes, not text (F5): a file is read and written as bytes, so one that is not
 * UTF-8 keeps every byte it had; its parts are shown as Latin-1. Typing a new text
 * is refused for such a file (choose sides instead). A link is never read or written
 * through (F6): it is resolved by taking one side, as a binary file is.
 */

import { readFileSync, writeFileSync, existsSync, statSync, lstatSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { git, GitError, topOf, withRepoLock, checkPath, resolveCommit, splitZ, gitAtLeast } from './run.js';
import { currentOp, status } from './state.js';

async function subject(top, hash) {
  if (!hash) return '';
  const r = await git(top, ['log', '-1', '--format=%h %s', hash], { ok: [0, 128] }).catch(() => ({ stdout: '' }));
  return r.stdout.trim();
}

async function nameOf(top, hash) {
  if (!hash) return null;
  const r = await git(top, ['for-each-ref', '--points-at', hash, '--format=%(refname:short)', 'refs/heads', 'refs/remotes'], {}).catch(() => ({ stdout: '' }));
  return r.stdout.split(/\r?\n/).filter(Boolean)[0] || null;
}

/** The two sides of the conflict in progress, named for a person. */
export async function sides(top, op) {
  const branch = (await git(top, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { ok: [0, 1] })).stdout.trim() || null;
  const headHash = await resolveCommit(top, 'HEAD');
  const kind = op?.kind || 'conflicts';
  if (kind === 'rebase' || kind === 'am') {
    const onto = op.onto ? (await nameOf(top, op.onto)) || op.onto.slice(0, 7) : 'the new base';
    const progress = op.total ? `, step ${op.step} of ${op.total}` : '';
    return {
      a: { label: onto, sub: `what ${op.headName || 'the branch'} is being rebased onto${progress}`, yours: false },
      b: { label: op.headName || 'your commit', sub: await subject(top, op.current) || 'the commit being replayed', yours: true },
    };
  }
  const here = { label: branch || 'HEAD', sub: await subject(top, headHash), yours: true };
  if (kind === 'merge') return { a: here, b: { label: op.source || (op.current ? op.current.slice(0, 7) : 'the other branch'), sub: await subject(top, op.current), yours: false } };
  if (kind === 'cherry-pick') return { a: here, b: { label: 'the picked commit', sub: await subject(top, op.current), yours: false } };
  if (kind === 'revert') return { a: here, b: { label: 'the revert', sub: `undoing ${await subject(top, op.current)}`, yours: false } };
  return { a: { ...here, sub: 'your files' }, b: { label: 'the stash', sub: 'the changes being applied', yours: true } };
}

const isLinkAt = (abs) => { try { return lstatSync(abs).isSymbolicLink(); } catch { return false; } };
const isBinary = (abs) => { try { if (isLinkAt(abs)) return true; const st = statSync(abs); if (!st.isFile() || st.size > 20 * 1024 * 1024) return st.isFile(); return readFileSync(abs).subarray(0, 8000).includes(0); } catch { return false; } };

/** Bytes are UTF-8 when they decode and encode back the same. */
export const isUtf8 = (buf) => Buffer.from(buf.toString('utf8'), 'utf8').equals(buf);
/** Bytes as text for a person: UTF-8, else Latin-1 (each byte one letter). */
export const decode = (buf) => (isUtf8(buf) ? buf.toString('utf8') : buf.toString('latin1'));

/** The index's stages of a conflicted file: { '1': { mode, oid }, '2': …, '3': … } (the ones there are). */
export async function stagesOf(top, rel) {
  const r = await git(top, ['ls-files', '-u', '-z', '--', ':(literal)' + rel], {});
  const out = {};
  for (const l of splitZ(r.stdout)) { const m = l.match(/^(\d+) ([0-9a-f]+) ([123])\t/); if (m) out[m[3]] = { mode: m[1], oid: m[2] }; }
  return out;
}
const linkStage = (st) => Object.values(st).some((x) => x.mode === '120000');

async function blob(top, oid) { return (await git(top, ['cat-file', 'blob', oid], { binary: true })).stdout; }

/**
 * git's own three versions merged again with diff3 markers and the given labels
 * (Latin-1 strings, so bytes stay bytes), or null when there is no common version.
 * Used for each part's base, and to put a conflict back with the branches' names.
 */
async function remerge(top, st, { labels = ['a', 'base', 'b'], diff3 = true } = {}) {
  if (!st['2'] || !st['3']) return null;
  const tmp = mkdtempSync(join(tmpdir(), 'crundi-merge-'));
  try {
    const f = (n, buf) => { const p = join(tmp, n); writeFileSync(p, buf); return p; };
    const a = f('a', await blob(top, st['2'].oid));
    const o = f('o', st['1'] ? await blob(top, st['1'].oid) : Buffer.alloc(0));
    const b = f('b', await blob(top, st['3'].oid));
    // zdiff3 (git 2.35) cuts the parts as a merge does; diff3 before it.
    const style = diff3 ? [(await gitAtLeast(2, 35).catch(() => false)) ? '--zdiff3' : '--diff3'] : [];
    const r = await git(top, ['merge-file', '-p', ...style, '-L', labels[0], '-L', labels[1], '-L', labels[2], a, o, b], { ok: Array.from({ length: 128 }, (_, i) => i), binary: true });
    return { text: r.stdout.toString('latin1'), hasBase: !!st['1'] };
  } finally { try { rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch {} }
}

/** Every conflicted file, with the sides: { operation, a, b, files: [{ file, kind, binary }] } */
export async function conflicts(dir, { signal } = {}) {
  const top = await topOf(dir);
  const [st, op] = await Promise.all([status(top, { signal }), currentOp(top)]);
  const s = await sides(top, op);
  const files = st.conflicted.map((f) => ({ file: f.path, kind: f.kind, binary: f.kind !== 'submodule' && isBinary(join(top, f.path)) }));
  return { operation: op, a: s.a, b: s.b, files };
}

const RX = { start: /^<{7}(?: |\r?\n?$)/, base: /^\|{7}(?: |\r?\n?$)/, mid: /^={7}\r?\n?$/, end: /^>{7}(?: |\r?\n?$)/ };

/** Split text into lines that keep their own ending. */
function lines(text) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    const j = text.indexOf('\n', i);
    if (j < 0) { out.push(text.slice(i)); break; }
    out.push(text.slice(i, j + 1));
    i = j + 1;
  }
  return out;
}

/** A file's text to parts: [{ text } | { n, a, b, base }]; null when its markers are broken. */
export function parseConflict(text) {
  const parts = [];
  let plain = '';
  let n = 0;
  const L = lines(String(text));
  for (let i = 0; i < L.length; i++) {
    if (!RX.start.test(L[i])) { plain += L[i]; continue; }
    // A hunk: <<<<<<< a ... [||||||| base ...] ======= b ... >>>>>>>
    let j = i + 1; let a = ''; let base = null; let b = '';
    while (j < L.length && !RX.base.test(L[j]) && !RX.mid.test(L[j])) a += L[j++];
    if (j < L.length && RX.base.test(L[j])) { base = ''; j++; while (j < L.length && !RX.mid.test(L[j])) base += L[j++]; }
    if (j >= L.length) return null;
    j++;
    while (j < L.length && !RX.end.test(L[j])) b += L[j++];
    if (j >= L.length) return null;
    if (plain) { parts.push({ text: plain }); plain = ''; }
    parts.push({ n: n++, a, b, base, markers: { start: L[i], end: L[j] } });
    i = j;
  }
  if (plain) parts.push({ text: plain });
  return parts;
}

/** The file's line ending: 'crlf', 'lf', 'mixed' or null (no line breaks). */
export function eolOf(text) {
  const crlf = (text.match(/\r\n/g) || []).length;
  const lf = (text.match(/\n/g) || []).length - crlf;
  return crlf && lf ? 'mixed' : crlf ? 'crlf' : lf ? 'lf' : null;
}

/**
 * One conflicted file in parts. `list` is conflicts(dir) when the caller has it
 * already (the conflicts route reads it once for every file, F13).
 * → { file, kind, binary, link, utf8, eol, a, b, parts, count, bytes (the file's, or null) }
 */
export async function conflictFile({ dir, file, list = null, countOnly = false }) {
  const top = await topOf(dir);
  const rel = checkPath(top, file);
  list = list || await conflicts(top);
  const f = list.files.find((x) => x.file === rel);
  if (!f) throw new GitError('not-found', 'That file is not in conflict.', '', { what: 'conflict' });
  const abs = join(top, rel);
  // countOnly (the list's count of conflicts in each file): no git call for each file (F13).
  const st = f.kind === 'submodule' || countOnly ? {} : await stagesOf(top, rel);
  const link = linkStage(st) || isLinkAt(abs);
  const head = { file: rel, kind: f.kind, binary: f.binary || link, link, a: list.a, b: list.b };
  if (head.binary || f.kind === 'submodule' || !existsSync(abs)) return { ...head, utf8: true, eol: null, parts: null, count: 0, bytes: null };
  const bytes = readFileSync(abs);
  const utf8 = isUtf8(bytes);
  const L = bytes.toString('latin1');
  const parts = parseConflict(L) || [{ text: L }];
  if (countOnly) return { ...head, utf8, eol: null, parts: null, count: parts.filter((p) => 'n' in p).length, bytes: null };
  // Each part's base (F142): from its own diff3 markers, else from git's three versions merged again.
  if (parts.some((p) => 'n' in p && p.base === null)) {
    const again = await remerge(top, st).catch(() => null);
    const theirs = again && again.hasBase ? (parseConflict(again.text) || []).filter((p) => 'n' in p) : [];
    // git's blobs may have LF where the file has CRLF (core.autocrlf): matched without line endings,
    // and the base given with the file's own (F198).
    const lf = (x) => String(x ?? '').replace(/\r\n/g, '\n');
    const crlf = eolOf(L) === 'crlf';
    for (const p of parts) {
      if (!('n' in p) || p.base !== null || !again || !again.hasBase) continue;
      const m = theirs.find((x) => lf(x.a) === lf(p.a) && lf(x.b) === lf(p.b)) || (theirs[p.n] && theirs.length === parts.filter((x) => 'n' in x).length ? theirs[p.n] : null);
      p.base = m ? (crlf ? lf(m.base).replace(/\n/g, '\r\n') : m.base ?? '') : null;
    }
  }
  const dec = (x) => (x === null || x === undefined ? x : utf8 ? Buffer.from(x, 'latin1').toString('utf8') : x);
  const count = parts.filter((p) => 'n' in p).length;
  const shown = parts.map(({ markers, ...p }) => ('n' in p ? { n: p.n, a: dec(p.a), b: dec(p.b), base: dec(p.base) } : { text: dec(p.text) }));
  return { ...head, utf8, eol: eolOf(L), parts: shown, count, bytes };
}

/** A part's text for a choice: 'a', 'b', 'ab' (a then b) or 'ba' (b then a). */
function pick(part, choice, eol) {
  // When the first side has no line break at its end, joining two sides needs one.
  const join2 = (x, y) => (x && !/\n$/.test(x) && y ? x + (eol === 'crlf' ? '\r\n' : '\n') + y : x + y);
  if (choice === 'a') return part.a;
  if (choice === 'b') return part.b;
  if (choice === 'ab') return join2(part.a, part.b);
  if (choice === 'ba') return join2(part.b, part.a);
  throw new GitError('bad-input', 'A choice is a, b, ab or ba.');
}

const hasMarkers = (text) => lines(text).some((l) => RX.start.test(l) || RX.end.test(l)) && lines(text).some((l) => RX.mid.test(l));

/**
 * Resolve one conflicted file, by exactly one of:
 *   choices  { [n]: 'a' | 'b' | 'ab' | 'ba' } (or an array by n), one for every hunk
 *   take     'a' or 'b': the whole file from one side
 *   text     the file as the person edited it ('markers' when it still has conflict markers)
 *   action   'delete' (remove the file) or 'keep' (keep it as it is in the folder)
 * The file is staged as resolved. → { file, resolved: true, left: conflicted files still left }
 */
export async function resolve({ dir, file, choices = null, take = null, text = null, action = null, anyway = false, guard = null }) {
  const top = await topOf(dir);
  const rel = checkPath(top, file);
  const spec = ':(literal)' + rel;
  const abs = join(top, rel);
  return withRepoLock(top, async () => {
    const st = await status(top);
    const f = st.conflicted.find((x) => x.path === rel);
    if (!f) throw new GitError('not-found', 'That file is not in conflict.', '', { what: 'conflict' });
    // The conflict the person saw, checked inside the lock (F25).
    if (guard) await guard();
    // A link has no text: never read or written through (F6); one side is taken whole.
    const link = linkStage(await stagesOf(top, rel)) || isLinkAt(abs);
    if (link && (choices || (text !== null && text !== undefined) || action === 'keep')) {
      throw new GitError('bad-input', 'This is a link: choose one side for it as a whole.');
    }
    if (choices) {
      const buf = readFileSync(abs);
      const raw = buf.toString('latin1'); // bytes kept as they are, UTF-8 or not (F5)
      const parts = parseConflict(raw);
      if (!parts) throw new GitError('markers', 'The conflict markers in that file are broken: edit it as text instead.');
      const eol = eolOf(raw);
      let out = '';
      for (const p of parts) {
        if (!('n' in p)) { out += p.text; continue; }
        const c = Array.isArray(choices) ? choices[p.n] : choices[p.n] ?? choices[String(p.n)];
        if (!c) throw new GitError('unresolved', `Choose a side for every conflict in the file (number ${p.n + 1} has none).`);
        out += pick(p, c, eol);
      }
      writeFileSync(abs, Buffer.from(out, 'latin1'));
      await git(top, ['add', '--', spec], { write: true });
    } else if (take) {
      if (take !== 'a' && take !== 'b') throw new GitError('bad-input', 'Take is a or b.');
      // a is git's --ours and b its --theirs, whatever the operation.
      const stage = take === 'a' ? '2' : '3';
      const has = await git(top, ['ls-files', '-u', '-z', '--', spec]);
      const stages = new Set(has.stdout.split('\0').filter(Boolean).map((l) => l.split(/\s+/)[2]));
      if (!stages.has(stage)) {
        // That side deleted the file: taking it deletes the file.
        await git(top, ['rm', '-q', '--cached', '--ignore-unmatch', '--', spec], { write: true });
        if (existsSync(abs)) { const { rmSync } = await import('node:fs'); rmSync(abs, { force: true }); }
      } else {
        await git(top, ['checkout', take === 'a' ? '--ours' : '--theirs', '--', spec], { write: true });
        await git(top, ['add', '--', spec], { write: true });
      }
    } else if (text !== null && text !== undefined) {
      const old = existsSync(abs) ? readFileSync(abs) : null;
      // A browser's text box gives plain line ends whatever it was given: a CRLF file keeps its own.
      let t = String(text);
      if (old && !t.includes('\r') && eolOf(old.toString('latin1')) === 'crlf') t = t.replace(/\n/g, '\r\n');
      if (old && !isUtf8(old)) throw new GitError('bad-input', 'This file is not UTF-8 text, so typing would change its letters: choose a side for each conflict instead.');
      if (hasMarkers(t) && !anyway) throw new GitError('markers');
      writeFileSync(abs, t);
      await git(top, ['add', '--', spec], { write: true });
    } else if (action === 'delete') {
      await git(top, ['rm', '-q', '--cached', '--ignore-unmatch', '--', spec], { write: true });
      if (existsSync(abs)) { const { rmSync } = await import('node:fs'); rmSync(abs, { force: true }); }
    } else if (action === 'keep') {
      if (!existsSync(abs)) throw new GitError('not-found', 'The file is not in the folder to keep.', '', { what: 'file' });
      if (!isBinary(abs) && hasMarkers(readFileSync(abs).toString('latin1'))) throw new GitError('markers');
      await git(top, ['add', '--', spec], { write: true });
    } else {
      throw new GitError('bad-input', 'Say how to resolve it: choices, take, text or action.');
    }
    const after = await status(top);
    return { file: rel, resolved: true, left: after.conflicted.map((x) => x.path) };
  });
}

/** Put a resolved file back in conflict, as git first left it. → { file } */
export async function unresolve({ dir, file }) {
  const top = await topOf(dir);
  const rel = checkPath(top, file);
  return withRepoLock(top, async () => {
    if (!(await currentOp(top))) throw new GitError('nothing-in-progress');
    const op = await currentOp(top);
    try {
      await git(top, ['checkout', '-m', '--', ':(literal)' + rel], { write: true });
    } catch (e) {
      throw new GitError('not-found', 'Git no longer has the two sides of that file, so its conflict cannot come back.', e.detail);
    }
    // git writes "ours" and "theirs" in the markers; only those lines get the sides' names (F148), in the
    // file git wrote, so its line endings (CRLF with core.autocrlf) and everything else stay as git made them (F198).
    const abs = join(top, rel);
    const st = await stagesOf(top, rel);
    if (!linkStage(st) && !isLinkAt(abs) && existsSync(abs)) {
      const s2 = await sides(top, op);
      const raw = readFileSync(abs).toString('latin1');
      // A label's UTF-8 bytes, in the latin1 string the file is handled as.
      const one = (x) => Buffer.from(String(x || '').replace(/[\r\n]+/g, ' '), 'utf8').toString('latin1');
      const out = lines(raw).map((l) => {
        const end = (l.match(/\r?\n$/) || [''])[0];
        if (/^<{7}(?: |\r?\n?$)/.test(l)) return `<<<<<<< ${one(s2.a.label)}${end}`;
        if (/^>{7}(?: |\r?\n?$)/.test(l)) return `>>>>>>> ${one(s2.b.label)}${end}`;
        return l;
      }).join('');
      if (out !== raw) writeFileSync(abs, Buffer.from(out, 'latin1'));
    }
    return { file: rel };
  });
}
