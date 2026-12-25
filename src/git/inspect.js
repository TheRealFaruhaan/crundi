/**
 * git/inspect.js — looking at changes, and staging them by file, hunk or line.
 *
 *   showCommit(dir, hash)                     one commit with its files and patch (today's gitShow shape)
 *   fileDiff(dir, { file, of, between, context })   one file's diff in parts, with a token
 *   applyLines(dir, { file, of, to, diff, hunks })  stage, unstage or discard hunks or single lines
 *   stage(dir, { files }) / unstage(dir, { files })
 *   previewDiscard(dir, { files }) / discard(dir, { files, token })
 *   compare(dir, { a, b })                    commits each way and the files changed
 *   fileHistory(dir, { file, limit, cursor }) the commits that changed a file, across renames
 *   blame(dir, { file, rev, start, end })     who last changed each line, in a range
 *
 * Diffs keep CRLF exactly: a line's text `t` has no line ending, and the patch
 * a selection becomes is built here from git's own diff, never by a client.
 */

import { readFileSync, existsSync, statSync, rmSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { git, gitPaths, GitError, topOf, withRepoLock, checkHash, checkRev, checkPath, pathspecs, mustCommit, makeToken, makePreview, confirmed, parseNumstatZ, COMMIT_FORMAT, parseCommits, FS, RS, isoDate } from './run.js';
import { status, untrackedInWayOf } from './state.js';
import { changedFiles, mergeBase } from './merge.js';
import { ask, plural, note } from './words.js';

// Fixed prefixes and submodule form whatever the person's diff.noprefix, diff.mnemonicPrefix or
// diff.submodule say, so the engine's own parsing and `git apply` always agree (F14).
const DIFF = ['--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', '--submodule=short'];
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

async function headOrEmpty(top) {
  const r = await git(top, ['rev-parse', '--verify', '--quiet', 'HEAD'], { ok: [0, 1] });
  return r.stdout.trim() || EMPTY_TREE;
}

// ─── One commit ───

const SHOW_FORMAT = ['%H', '%P', '%an', '%ae', '%aI', '%D', '%s', '%b'].join('%x1f') + '%x1e';
const PATCH_LIMIT = 400 * 1024;

/**
 * One commit: who, when, the message, which files, and the patch (cut at 400 KB).
 * { hash, short, parents, author, email, date, refs: [decoration strings], subject, body,
 *   files: [{ file, add, del, binary, status, from? }], diff, truncated }
 * A merge shows its changes against its first parent, or the one named by `against`; the first commit against nothing.
 */
export async function showCommit(dir, hash, { signal, against = null } = {}) {
  const top = await topOf(dir);
  const h = checkHash(hash);
  const r = await git(top, ['show', '-s', `--format=${SHOW_FORMAT}`, h, '--'], { signal }).catch((e) => { throw e.code === 'bad-ref' || e.code === 'git' ? new GitError('not-found', 'That commit is not in this repository.', e.detail) : e; });
  const [full, parents, author, email, date, refs, subject, body] = r.stdout.replace(/^[\r\n]+/, '').split(RS)[0].split(FS);
  const ps = parents.split(' ').filter(Boolean);
  if (against && !ps.includes(against)) throw new GitError('bad-input', 'against is one of the commit\'s parents.');
  const from = against || ps[0] || EMPTY_TREE;
  const files = (await changedFiles(top, from, full, { signal })).map(({ file, add, del, binary, status: st, from: old }) => ({ file, add, del, binary, status: st, ...(old ? { from: old } : {}) }));
  const p = await git(top, ['diff', ...DIFF, '-M', from, full], { signal, maxBuffer: PATCH_LIMIT + 1, truncate: true });
  let diff = p.stdout;
  const truncated = p.truncated || diff.length > PATCH_LIMIT;
  if (diff.length > PATCH_LIMIT) diff = diff.slice(0, PATCH_LIMIT);
  return {
    hash: full, short: full.slice(0, 7), parents: ps, author, email, date: isoDate(date),
    refs: (refs || '').split(',').map((s) => s.trim()).filter(Boolean),
    subject, body: (body || '').trim(), files, diff, truncated,
  };
}

// ─── One file's diff, in parts ───

/** Split on \n, keeping each line's \r (CRLF stays exact). The last empty piece goes. */
function rawLines(text) {
  const L = String(text).split('\n');
  if (L.length && L[L.length - 1] === '') L.pop();
  return L;
}

const TOKEN_RX = /[\p{L}\p{N}_]+|\s+|./gsu;

/** The changed stretch of a line against its pair, as [start, end] UTF-16 offsets. */
export function changedWords(a, b) {
  if (a.length > 1000 || b.length > 1000) return [[], []];
  const ta = a.match(TOKEN_RX) || []; const tb = b.match(TOKEN_RX) || [];
  let p = 0;
  while (p < ta.length && p < tb.length && ta[p] === tb[p]) p++;
  let s = 0;
  while (s < ta.length - p && s < tb.length - p && ta[ta.length - 1 - s] === tb[tb.length - 1 - s]) s++;
  const off = (t, n) => t.slice(0, n).join('').length;
  const ra = p === ta.length - s ? [] : [[off(ta, p), off(ta, ta.length - s)]];
  const rb = p === tb.length - s ? [] : [[off(tb, p), off(tb, tb.length - s)]];
  return [ra, rb];
}

/**
 * Parse one file's unified diff (git's) to { header: [lines], hunks, meta }.
 * Each hunk keeps its raw lines (with \r) for building patches.
 */
export function parseFileDiff(raw) {
  const L = rawLines(raw);
  const header = []; const hunks = [];
  const meta = { binary: false, from: null, to: null, oldMode: null, newMode: null, newFile: false, deleted: false, similarity: null };
  let i = 0;
  for (; i < L.length && !L[i].startsWith('@@'); i++) {
    const l = L[i];
    header.push(l);
    let m;
    if (/^Binary files /.test(l) || l === 'GIT binary patch') meta.binary = true;
    else if ((m = l.match(/^old mode (\d+)/))) meta.oldMode = m[1];
    else if ((m = l.match(/^new mode (\d+)/))) meta.newMode = m[1];
    else if ((m = l.match(/^new file mode (\d+)/))) { meta.newFile = true; meta.newMode = m[1]; }
    else if ((m = l.match(/^deleted file mode (\d+)/))) { meta.deleted = true; meta.oldMode = m[1]; }
    else if ((m = l.match(/^rename from (.*)$/))) meta.from = m[1];
    else if ((m = l.match(/^rename to (.*)$/))) meta.to = m[1];
    else if ((m = l.match(/^similarity index (\d+)%/))) meta.similarity = +m[1];
  }
  let cur = null;
  for (; i < L.length; i++) {
    const l = L[i];
    const m = l.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/);
    if (m) {
      cur = { id: hunks.length, oldStart: +m[1], oldLines: m[2] === undefined ? 1 : +m[2], newStart: +m[3], newLines: m[4] === undefined ? 1 : +m[4], head: m[5].replace(/\r$/, '').trim(), raw: [] };
      hunks.push(cur);
      continue;
    }
    if (cur && (l[0] === ' ' || l[0] === '+' || l[0] === '-' || l[0] === '\\')) cur.raw.push(l);
    else if (cur && l === '') cur.raw.push(' '); // an empty context line some tools write without its space
  }
  return { header, hunks, meta };
}

/** A parsed hunk's lines for a client: [{ k, o, n, t, w }]. */
function clientLines(h) {
  const out = [];
  let o = h.oldStart; let n = h.newStart;
  for (const l of h.raw) {
    const k = l[0];
    const t = l.slice(1).replace(/\r$/, '');
    if (k === ' ') out.push({ k, o: o++, n: n++, t });
    else if (k === '-') out.push({ k, o: o++, n: null, t });
    else if (k === '+') out.push({ k, o: null, n: n++, t });
    else out.push({ k: '\\', o: null, n: null, t: l.slice(1).trim() });
  }
  // Changed words: pair the i-th removed line with the i-th added line of each change block.
  for (let i = 0; i < out.length;) {
    if (out[i].k !== '-' && out[i].k !== '+') { i++; continue; }
    const minus = []; const plus = [];
    let j = i;
    while (j < out.length && (out[j].k === '-' || out[j].k === '\\') ) { if (out[j].k === '-') minus.push(out[j]); j++; }
    while (j < out.length && (out[j].k === '+' || out[j].k === '\\')) { if (out[j].k === '+') plus.push(out[j]); j++; }
    const pairs = Math.min(minus.length, plus.length);
    for (let p = 0; p < pairs; p++) {
      const [wa, wb] = changedWords(minus[p].t, plus[p].t);
      if (wa.length) minus[p].w = wa;
      if (wb.length) plus[p].w = wb;
    }
    i = j > i ? j : i + 1;
  }
  for (const x of out) if (!x.w) x.w = [];
  return out;
}

/** When `rel` is the new name of a rename between two trees, its old name (so both go in the pathspec). */
async function renamedFrom(top, args, rel, signal) {
  const r = await git(top, ['diff', '--name-status', '-z', '-M', ...args], { signal, maxBuffer: 16 * 1024 * 1024 });
  const p = r.stdout.split('\0');
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (/^[RC]\d*$/.test(c)) { if (p[i + 2] === rel) return p[i + 1]; i += 2; } else if (/^[AMDTUX]$/.test(c)) i += 1;
  }
  return null;
}

/** The raw diff text of one file, and what it is. */
async function rawFileDiff(top, rel, { of = 'work', between = null, context = 3, signal, bytes = false } = {}) {
  // bytes: raw is a Buffer, git's own bytes (to build a patch from, F5).
  const B = bytes ? { binary: true } : {};
  // 'all': the whole file around the changes (still one hunk per change for staging).
  const U = context === 'all' ? '-U1000000' : `-U${Math.max(0, Math.min(1000, parseInt(context, 10) || 3))}`;
  const specsFor = async (args) => {
    const from = await renamedFrom(top, args, rel, signal);
    return from ? ['--', ':(literal)' + from, ':(literal)' + rel] : ['--', ':(literal)' + rel];
  };
  if (between) {
    const [a, b] = between;
    const ha = a ? await mustCommit(top, a) : null;
    const hb = await mustCommit(top, b);
    const from = ha || ((await git(top, ['rev-parse', '--verify', '--quiet', `${hb}^`], { ok: [0, 1] })).stdout.trim() || EMPTY_TREE);
    const r = await git(top, ['diff', ...DIFF, U, '-M', from, hb, ...(await specsFor([from, hb]))], { signal, ...B });
    return { raw: r.stdout, untracked: false };
  }
  if (of === 'index') {
    const base = await headOrEmpty(top);
    const r = await git(top, ['diff', ...DIFF, U, '--cached', '-M', base, ...(await specsFor(['--cached', base]))], { signal, ...B });
    return { raw: r.stdout, untracked: false };
  }
  if (of !== 'work') throw new GitError('bad-input', 'A diff is of work or index.');
  const spec = ':(literal)' + rel;
  const tracked = (await git(top, ['ls-files', '-z', '--', spec], { signal })).stdout;
  if (!tracked) return { raw: bytes ? untrackedDiffBytes(top, rel) : untrackedDiff(top, rel), untracked: true };
  const r = await git(top, ['diff', ...DIFF, U, '--', spec], { signal, ...B });
  return { raw: r.stdout, untracked: false };
}

/** An untracked file as a new-file diff of its own (git has none to give). */
function untrackedDiff(top, rel) { return untrackedDiffBytes(top, rel).toString('utf8'); }

/** The same, as bytes: the file's own bytes kept, UTF-8 or not (F5). */
function untrackedDiffBytes(top, rel) {
  const abs = join(top, rel);
  if (!existsSync(abs)) return Buffer.alloc(0);
  const st = lstatSync(abs);
  const mode = st.isSymbolicLink() ? '120000' : (st.mode & 0o111) && process.platform !== 'win32' ? '100755' : '100644';
  const L = (t) => Buffer.from(t, 'utf8').toString('latin1'); // a person's text, as the bytes git writes
  const head = L(`diff --git a/${rel} b/${rel}\nnew file mode ${mode}\n`);
  const done = (t) => Buffer.from(t, 'latin1');
  if (st.isSymbolicLink()) return done(head + L(`--- /dev/null\n+++ b/${rel}\n@@ -0,0 +1 @@\n+(link)\n\\ No newline at end of file\n`));
  if (st.size > 8 * 1024 * 1024) return done(head + L(`Binary files /dev/null and b/${rel} differ\n`));
  const buf = readFileSync(abs);
  if (buf.subarray(0, 8000).includes(0)) return done(head + L(`Binary files /dev/null and b/${rel} differ\n`));
  if (!buf.length) return done(head);
  const lines = buf.toString('latin1').split('\n');
  const noEol = lines[lines.length - 1] !== '';
  if (!noEol) lines.pop();
  let out = head + L(`--- /dev/null\n+++ b/${rel}\n@@ -0,0 +1${lines.length === 1 ? '' : ',' + lines.length} @@\n`);
  out += lines.map((l) => '+' + l).join('\n') + '\n';
  if (noEol) out += '\\ No newline at end of file\n';
  return done(out);
}

const DIFF_LIMIT = 400 * 1024;

/**
 * One file's diff in parts:
 * { file, from, status, binary, submodule, eol, add, del, note, truncated, token,
 *   hunks: [{ id, oldStart, oldLines, newStart, newLines, head, lines: [{ k, o, n, t, w }] }] }
 * of: 'work' (the folder against what is staged; an untracked file as all new)
 *     'index' (what is staged against HEAD); between: [a, b] two commits (a null: b's own change).
 * k is ' ', '-', '+' or '\\'; o and n are the old and new line numbers; t has no line
 * ending; w lists the changed words as [start, end] UTF-16 offsets in t.
 */
export async function fileDiff(dir, { file, of = 'work', between = null, context = 3, full = false, signal } = {}) {
  const top = await topOf(dir);
  const rel = checkPath(top, file);
  if (between) { if (!Array.isArray(between) || between.length !== 2) throw new GitError('bad-input', 'between is [a, b].'); if (between[0]) checkRev(between[0]); checkRev(between[1]); }
  const { raw, untracked } = await rawFileDiff(top, rel, { of, between, context, signal });
  return shapeDiff(rel, raw, { untracked, of, between, full });
}

const DIFF_LINES = 5000;

/** Every removed line matched by an added one that differs only in its line ending: { from, to } or null. */
function eolOnly(hunks) {
  const minus = []; const plus = [];
  for (const h of hunks) for (const l of h.raw) { if (l[0] === '-') minus.push(l.slice(1)); else if (l[0] === '+') plus.push(l.slice(1)); }
  if (!minus.length || minus.length !== plus.length) return null;
  const strip = (s) => s.replace(/\r$/, '');
  for (let i = 0; i < minus.length; i++) if (strip(minus[i]) !== strip(plus[i]) || minus[i] === plus[i]) return null;
  const kind = (L) => (L.every((s) => s.endsWith('\r')) ? 'CRLF' : L.some((s) => s.endsWith('\r')) ? 'mixed' : 'LF');
  return { from: kind(minus), to: kind(plus) };
}

function shapeDiff(rel, raw, { untracked, of, between, full = false }) {
  const { hunks, meta } = parseFileDiff(raw);
  const submodule = meta.newMode === '160000' || meta.oldMode === '160000' || /^[-+]Subproject commit /m.test(raw);
  let add = 0; let del = 0; let eolCr = 0; let eolLf = 0; let size = 0; let count = 0; let truncated = false;
  const out = [];
  for (const h of hunks) {
    for (const l of h.raw) {
      if (l[0] === '+') add++;
      else if (l[0] === '-') del++;
      if (l[0] !== '\\' && l[0] !== '-') { if (l.endsWith('\r')) eolCr++; else eolLf++; }
    }
    if (truncated) continue;
    const bytes = h.raw.reduce((s, l) => s + l.length + 1, 0);
    if (!full && (size + bytes > DIFF_LIMIT || count + h.raw.length > DIFF_LINES)) {
      // Past the limit: the part of this hunk that fits, and no more (full=1 asks for all of it).
      truncated = true;
      let keep = 0; let s = size;
      while (keep < h.raw.length && count + keep < DIFF_LINES && s + h.raw[keep].length + 1 <= DIFF_LIMIT) { s += h.raw[keep].length + 1; keep++; }
      // Cut first, then the changed words of what is sent only (F21).
      const lines = clientLines({ ...h, raw: h.raw.slice(0, keep) });
      if (lines.length) out.push({ id: h.id, oldStart: h.oldStart, oldLines: h.oldLines, newStart: h.newStart, newLines: h.newLines, head: h.head, lines });
      continue;
    }
    size += bytes; count += h.raw.length;
    out.push({ id: h.id, oldStart: h.oldStart, oldLines: h.oldLines, newStart: h.newStart, newLines: h.newLines, head: h.head, lines: clientLines(h) });
  }
  const status = untracked ? 'untracked' : meta.newFile ? 'added' : meta.deleted ? 'deleted' : meta.from ? 'renamed' : raw ? 'modified' : 'unchanged';
  const notes = [];
  const eols = !meta.binary && !submodule ? eolOnly(hunks) : null;
  if (meta.binary) notes.push(note('binary'));
  if (meta.oldMode && meta.newMode && meta.oldMode !== meta.newMode && !meta.newFile && !meta.deleted && !hunks.length && !submodule) notes.push(note('mode', { from: meta.oldMode, to: meta.newMode }));
  if (meta.from && !hunks.length) notes.push(note('renamed', { from: meta.from }));
  if (submodule) {
    const a = raw.match(/^-Subproject commit ([0-9a-f]{7})/m); const b = raw.match(/^\+Subproject commit ([0-9a-f]{7})/m);
    notes.push(note('submodule', { from: a && a[1], to: b && b[1] }));
  }
  if (eols) notes.push(note('eol', eols));
  if (truncated) notes.push(note('truncated'));
  return {
    file: rel, from: meta.from, status, binary: meta.binary, submodule,
    eol: eolCr && eolLf ? 'mixed' : eolCr ? 'crlf' : eolLf ? 'lf' : null,
    add, del, note: notes.length > 1 ? notes.map((n) => n + '.').join(' ') : notes[0] || '', truncated,
    token: makeToken('diff', { rel, of: between ? 'between' : of, between: between || null, raw }),
    hunks: out,
  };
}

/**
 * One hunk's lines with only `pick` (indexes into it; null for all) applied,
 * as patch lines. Forward (staging, applied to the old side): a removed line
 * not chosen stays as context, an added line not chosen is left out. Reversed
 * (unstaging or discarding, applied to the new side): the other way round.
 * Within a change block the i-th removed line pairs with the i-th added line,
 * and a chosen line goes next to its pair, so the lines keep their order.
 * Each raw line keeps its \r; a "\ No newline" marker follows its line.
 */
export function selectLines(raw, pick, reverse) {
  const items = [];
  for (let i = 0; i < raw.length; i++) {
    const l = raw[i];
    if (l[0] === '\\') { if (items.length) items[items.length - 1].marker = l; continue; }
    items.push({ k: l[0], text: l.slice(1), chosen: !pick || pick.has(i), marker: null });
  }
  const body = []; let oldN = 0; let newN = 0; let changed = 0;
  const emit = (k, it) => {
    body.push(k + it.text);
    if (it.marker) body.push(it.marker);
    if (k !== '+') oldN++;
    if (k !== '-') newN++;
  };
  for (let i = 0; i < items.length;) {
    if (items[i].k === ' ') { emit(' ', items[i]); i++; continue; }
    const minus = []; const plus = [];
    while (i < items.length && items[i].k === '-') minus.push(items[i++]);
    while (i < items.length && items[i].k === '+') plus.push(items[i++]);
    if (!reverse) {
      // The old side's lines stay in order; each chosen added line goes after its pair.
      minus.forEach((m, j) => {
        if (m.chosen) { emit('-', m); changed++; } else emit(' ', m);
        if (plus[j] && plus[j].chosen) { emit('+', plus[j]); changed++; }
      });
      for (let j = minus.length; j < plus.length; j++) if (plus[j].chosen) { emit('+', plus[j]); changed++; }
    } else {
      // The new side's lines stay in order; each chosen removed line goes before its pair.
      plus.forEach((p, j) => {
        if (minus[j] && minus[j].chosen) { emit('-', minus[j]); changed++; }
        if (p.chosen) { emit('+', p); changed++; } else emit(' ', p);
      });
      for (let j = plus.length; j < minus.length; j++) if (minus[j].chosen) { emit('-', minus[j]); changed++; }
    }
  }
  return { body, oldN, newN, changed };
}

/**
 * Stage, unstage or discard hunks of one file, or single lines of them.
 *   of 'work' + to 'stage'    the folder's lines into the index
 *   of 'work' + to 'discard'  the folder's lines back to what is staged
 *   of 'index' + to 'unstage' staged lines back out of the index (the folder keeps them)
 * `diff` is the token fileDiff gave ('stale' with the new diff when the file
 * changed since). hunks: [{ id, lines? }]: lines are indexes into that hunk's
 * lines (only '+' and '-' count); none means the whole hunk.
 * → { file, applied: number of lines, diff: the file's diff now }
 */
export async function applyLines(dir, { file, of = 'work', to = 'stage', diff: token, hunks: want = [], context = 3 } = {}) {
  const top = await topOf(dir);
  const rel = checkPath(top, file);
  const combo = `${of}:${to}`;
  if (!['work:stage', 'work:discard', 'index:unstage'].includes(combo)) throw new GitError('bad-input', 'That is stage or discard from work, or unstage from index.');
  if (!Array.isArray(want) || !want.length) throw new GitError('bad-input', 'Say which hunks.');
  return withRepoLock(top, async () => {
    // Read once as bytes: the token is checked on the text, the patch built from the bytes,
    // so a line of a file that is not UTF-8 is staged with its own bytes (F5).
    const got = await rawFileDiff(top, rel, { of, context, bytes: true });
    const untracked = got.untracked;
    const raw = got.raw.toString('utf8');
    const now = shapeDiff(rel, raw, { untracked, of });
    if (!token || token !== now.token) throw new GitError('stale', 'The file changed since you looked. Look again.', '', { diff: now });
    const { header, hunks, meta } = parseFileDiff(got.raw.toString('latin1'));
    if (meta.binary) throw new GitError('bad-input', 'A binary file is staged or discarded as a whole file.');
    const reverse = to !== 'stage';
    if (untracked && to === 'discard') throw new GitError('bad-input', 'A new file is discarded as a whole file.');
    let patch = header.join('\n') + '\n';
    let changed = 0;
    for (const w of want) {
      const h = hunks.find((x) => x.id === +w.id);
      if (!h) throw new GitError('stale', 'That hunk is not there any more. Look again.', '', { diff: now });
      const pick = Array.isArray(w.lines) ? new Set(w.lines.map(Number)) : null;
      const built = selectLines(h.raw, pick, reverse);
      changed += built.changed;
      const body = built.body; const oldN = built.oldN; const newN = built.newN;
      if (!body.some((l) => l[0] === '+' || l[0] === '-')) continue;
      patch += `@@ -${h.oldStart}${oldN === 1 ? '' : ',' + oldN} +${h.newStart}${newN === 1 ? '' : ',' + newN} @@\n` + body.join('\n') + '\n';
    }
    if (!changed) throw new GitError('bad-input', 'No changed lines were chosen.');
    const args = ['apply', '--recount', '--whitespace=nowarn', '--allow-overlap'];
    if (to === 'stage' || to === 'unstage') args.push('--cached');
    if (reverse) args.push('-R');
    args.push('-');
    try {
      await git(top, args, { write: true, input: Buffer.from(patch, 'latin1') });
    } catch (e) {
      throw new GitError('stale', 'Git could not apply those lines to the file as it is now. Look again.', e.detail, { diff: now });
    }
    const after = await rawFileDiff(top, rel, { of, context });
    return { file: rel, applied: changed, diff: shapeDiff(rel, after.raw, { untracked: after.untracked, of }) };
  });
}

// ─── Whole files ───

/** Stage files (new, changed or deleted). → { files } */
export async function stage(dir, { files }) {
  const top = await topOf(dir);
  const specs = pathspecs(top, files);
  return withRepoLock(top, async () => {
    await gitPaths(top, ['add', '-A'], specs, { write: true });
    return { files: specs.map((s) => s.slice(10)) };
  });
}

/** Unstage files: the folder keeps them as they are. → { files } */
export async function unstage(dir, { files }) {
  const top = await topOf(dir);
  const specs = pathspecs(top, files);
  return withRepoLock(top, async () => {
    const hasHead = (await git(top, ['rev-parse', '--verify', '--quiet', 'HEAD'], { ok: [0, 1] })).code === 0;
    if (hasHead) await gitPaths(top, ['reset', '-q', 'HEAD'], specs, { write: true, ok: [0, 1] });
    else await gitPaths(top, ['rm', '-q', '-r', '--cached', '--ignore-unmatch'], specs, { write: true });
    return { files: specs.map((s) => s.slice(10)) };
  });
}

/** What discarding these files' unstaged changes loses: each with its counts. */
export async function previewDiscard(dir, { files }) {
  const top = await topOf(dir);
  const rels = (Array.isArray(files) ? files : [files]).map((f) => checkPath(top, f));
  const st = await status(top);
  const out = [];
  for (const rel of rels) {
    const u = st.unstaged.find((f) => f.path === rel) || st.untracked.find((f) => f.path === rel);
    if (!u) continue;
    const partly = u.status !== 'untracked' && st.staged.some((f) => f.path === rel);
    out.push({ file: rel, status: u.status, add: u.add || 0, del: u.del || 0, ...(partly ? { partly: true } : {}) });
  }
  if (!out.length) throw new GitError('not-found', 'Those files have no unstaged changes.', '', { what: 'changes' });
  // A tracked file put back where a folder (or a file where its folder was) now stands would take the
  // person's untracked files there with it: refused, named (F184).
  const way = await untrackedInWayOf(top, out.filter((f) => f.status !== 'untracked').map((f) => f.file));
  if (way.files.length) throw new GitError('dirty', '', '', { files: way.files, untracked: true });
  // The token covers each file's size and time too, so an edit after the preview is caught.
  const stamp = (rel) => { try { const s = statSync(join(top, rel)); return [s.size, s.mtimeMs]; } catch { return null; } };
  return makePreview('discard', {
    ...ask('discard', { files: out }), files: out,
    facts: out.map((f) => [f.file, f.status, f.add, f.del, stamp(f.file)]),
  });
}

/**
 * Discard unstaged changes, with the preview's token: a tracked file goes back
 * to what is staged (the staged part stays), an untracked file is deleted.
 * → { files }
 */
export async function discard(dir, { files, token }) {
  const top = await topOf(dir);
  return withRepoLock(top, async () => {
    const preview = await previewDiscard(top, { files });
    confirmed(preview, token);
    const all = [...preview.allFiles];
    const tracked = all.filter((f) => f.status !== 'untracked').map((f) => ':(literal)' + f.file);
    if (tracked.length) await gitPaths(top, ['checkout'], tracked, { write: true });
    for (const f of all.filter((x) => x.status === 'untracked')) {
      const abs = join(top, checkPath(top, f.file));
      rmSync(abs, { force: true, recursive: false });
    }
    return { files: all.map((f) => f.file) };
  });
}

// ─── Comparing, history, blame ───

const brief = ({ hash, short, subject, author, date }) => ({ hash, short, subject, author, date });

/**
 * Compare two refs: { a, b, aHash, bHash, base, onlyA: commits, onlyB: commits, files }
 * files are what b changed since the two parted (a...b), or a against b directly with direct: true.
 */
export async function compare(dir, { a, b, direct = false, signal } = {}) {
  const top = await topOf(dir);
  checkRev(a); checkRev(b);
  const [aHash, bHash] = await Promise.all([mustCommit(top, a), mustCommit(top, b)]);
  const base = await mergeBase(top, aHash, bHash);
  const row = ({ hash, short, parents, author, email, date, subject }) => ({ hash, short, parents, author, email, date, subject });
  const log = async (x, y) => parseCommits((await git(top, ['log', `--format=${COMMIT_FORMAT}`, '--max-count=500', y, '--not', x], { signal })).stdout).map(row);
  const [onlyA, onlyB, files] = await Promise.all([log(bHash, aHash), log(aHash, bHash), changedFiles(top, direct || !base ? aHash : base, bHash, { signal })]);
  return { a, b, aHash, bHash, base, onlyA, onlyB, files };
}

/**
 * The commits that changed a file, newest first, following renames.
 * → { commits: [{ hash, short, subject, author, date, file, status, from? }], cursor, more }
 */
export async function fileHistory(dir, { file, limit = 50, cursor = null, signal } = {}) {
  const top = await topOf(dir);
  const rel = checkPath(top, file);
  const n = Math.max(1, Math.min(200, parseInt(limit, 10) || 50));
  const skip = cursor ? parseInt(String(cursor).replace(/^h1\./, ''), 10) || 0 : 0;
  const fmt = '%x1e%H%x1f%h%x1f%s%x1f%an%x1f%aI%x1f%P%x1f%ae';
  const page = ['--follow', '-M', `--max-count=${n + 1}`, `--skip=${skip}`];
  const [r, nums] = await Promise.all([
    // The path as it is, never a pattern: '[id].ts' is not 'i.ts' (F18).
    git(top, ['--literal-pathspecs', 'log', ...page, `--format=${fmt}`, '--name-status', '-z', '--', rel], { signal, timeout: 60000 }),
    git(top, ['--literal-pathspecs', 'log', ...page, '--format=%x1e%H', '--numstat', '-z', '--', rel], { signal, timeout: 60000 }),
  ]);
  const counts = new Map();
  for (const rec of nums.stdout.split(RS)) {
    const h = rec.slice(0, rec.search(/[\n\0]|$/));
    if (!/^[0-9a-f]{7,64}$/.test(h)) continue;
    const m = parseNumstatZ(rec.slice(h.length).replace(/^[\0\n]+/, ''));
    let add = 0; let del = 0; let binary = false;
    for (const v of m.values()) { add += v.add || 0; del += v.del || 0; binary = binary || !!v.binary; }
    counts.set(h, { add, del, binary });
  }
  const out = [];
  for (const rec of r.stdout.split(RS)) {
    if (!rec) continue;
    const z = rec.indexOf('\0');
    const head = z < 0 ? rec : rec.slice(0, z);
    const [hash, short, subject, author, date, parents, email] = head.split(FS);
    if (!/^[0-9a-f]{7,64}$/.test(hash || '')) continue;
    const rest = (z < 0 ? '' : rec.slice(z + 1)).replace(/^\n/, '').split('\0').filter((x) => x !== '');
    let st = null; let path = rel; let from = null;
    if (rest.length) {
      const code = rest[0];
      st = { A: 'added', M: 'modified', D: 'deleted', R: 'renamed', C: 'copied', T: 'typechange' }[code[0]] || 'modified';
      if (code[0] === 'R' || code[0] === 'C') { from = rest[1]; path = rest[2]; } else path = rest[1];
    }
    const c = counts.get(hash) || { add: 0, del: 0, binary: false };
    out.push({ hash, short, parents: (parents || '').split(' ').filter(Boolean), author, email: email || '', date: isoDate(date), subject, file: path, status: st, ...(from ? { from } : {}), add: c.add, del: c.del, binary: c.binary });
  }
  const more = out.length > n;
  return { commits: out.slice(0, n), cursor: more ? 'h1.' + (skip + n) : null, more };
}

/** A time and git's zone (+0530) as git's own ISO form: 2026-01-01T09:00:00+05:30, or Z at +0000. */
function isoAt(t, tz) {
  const m = /^([+-])(\d\d)(\d\d)$/.exec(String(tz || '').trim());
  const off = m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) : 0;
  const s = new Date(((t || 0) + off * 60) * 1000).toISOString().slice(0, 19);
  return off ? `${s}${m[1]}${m[2]}:${m[3]}` : `${s}Z`;
}

/**
 * Who last changed each line, lines start to end (1-based, at most 2,000 at a time).
 * → { file, rev, start, end, lines: [{ n, hash, t }], commits: { [hash]: { short, author, date, subject } } }
 */
export async function blame(dir, { file, rev = null, start = 1, end = null, signal } = {}) {
  const top = await topOf(dir);
  const rel = checkPath(top, file);
  if (rev) checkRev(rev);
  const s = Math.max(1, parseInt(start, 10) || 1);
  const e = Math.max(s, Math.min(s + 1999, parseInt(end, 10) || s + 499));
  const args = ['blame', '--porcelain', '-L', `${s},${e}`];
  if (rev) args.push(await mustCommit(top, rev));
  args.push('--', rel);
  let r;
  try { r = await git(top, args, { signal, timeout: 60000 }); } catch (err) {
    if (/has only \d+ lines?/.test(err.detail)) return { file: rel, rev, start: s, end: s - 1, lines: [], commits: {} };
    throw err;
  }
  const lines = []; const commits = {};
  let cur = null;
  for (const l of r.stdout.split('\n')) {
    const m = l.match(/^([0-9a-f]{40,64}) (\d+) (\d+)(?: \d+)?$/);
    if (m) { cur = { hash: m[1], n: +m[3] }; if (!commits[m[1]]) commits[m[1]] = { short: m[1].slice(0, 7), author: '', date: '', subject: '', previous: null, file: rel }; continue; }
    if (!cur) continue;
    if (l.startsWith('\t')) { lines.push({ n: cur.n, hash: cur.hash, t: l.slice(1).replace(/\r$/, '') }); continue; }
    const c = commits[cur.hash];
    if (l.startsWith('author ')) c.author = l.slice(7);
    else if (l.startsWith('author-time ')) c.time = +l.slice(12);
    else if (l.startsWith('author-tz ')) c.date = isoAt(c.time, l.slice(10));
    else if (l.startsWith('summary ')) c.subject = l.slice(8);
    else if (l.startsWith('previous ')) { const i = l.indexOf(' ', 9); c.previous = { hash: l.slice(9, i), file: l.slice(i + 1) }; }
    else if (l.startsWith('filename ')) c.file = l.slice(9);
  }
  for (const c of Object.values(commits)) delete c.time;
  return { file: rel, rev, start: s, end: s + lines.length - 1, lines, commits };
}

export { plural };
