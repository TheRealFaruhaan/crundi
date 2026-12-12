/**
 * tar-lite.js — a small tar writer (ustar, with pax headers for long names),
 * enough to send a project's changed files to a worker (src/workers-jobs.js).
 * Regular files (mode kept, so executables stay executable) and symlinks.
 */
import { lstatSync, fstatSync, readlinkSync, openSync, readSync, closeSync } from 'node:fs';

const BLOCK = 512;

function octal(n, width) {
  const s = Math.max(0, Math.floor(n)).toString(8);
  return s.padStart(width - 1, '0') + '\0';
}

function header({ name, size, mode, mtime, type = '0', linkname = '' }) {
  const h = Buffer.alloc(BLOCK, 0);
  h.write(name.slice(0, 100), 0, 'utf8');
  h.write(octal(mode & 0o7777, 8), 100, 'ascii');
  h.write(octal(0, 8), 108, 'ascii');
  h.write(octal(0, 8), 116, 'ascii');
  h.write(octal(size, 12), 124, 'ascii');
  h.write(octal(mtime, 12), 136, 'ascii');
  h.fill(' ', 148, 156);
  h.write(type, 156, 'ascii');
  h.write(linkname.slice(0, 100), 157, 'utf8');
  h.write('ustar\0', 257, 'ascii');
  h.write('00', 263, 'ascii');
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += h[i];
  h.write(octal(sum, 7) + ' ', 148, 'ascii');
  return h;
}

function paxRecord(key, value) {
  const body = ` ${key}=${value}\n`;
  let len = Buffer.byteLength(body) + 1;
  while (Buffer.byteLength(String(len) + body) !== len) len = Buffer.byteLength(String(len) + body);
  return String(len) + body;
}

const pad = (n) => (n % BLOCK ? Buffer.alloc(BLOCK - (n % BLOCK), 0) : Buffer.alloc(0));

/** Why a file could not be read, in a few plain words (for a list of files that were left out). */
export function fileProblem(err) {
  const code = err && err.code;
  if (code === 'EACCES' || code === 'EPERM') return 'permission denied';
  if (code === 'ENOENT' || code === 'ENOTDIR') return 'no longer there';
  if (code === 'EISDIR') return 'it is a folder now';
  if (code === 'EBUSY') return 'in use by another program';
  if (code) return `could not be read (${code})`;
  return `could not be read (${String((err && err.message) || err).slice(0, 80)})`;
}

// A file up to this size is read whole BEFORE its header is written, so a
// read that fails leaves nothing of it in the stream.
const WHOLE = 1024 * 1024;

/** Read up to `size` bytes of an open file (less when it is shorter by now). */
function readWhole(fd, size) {
  const buf = Buffer.alloc(size);
  let got = 0;
  while (got < size) {
    const n = readSync(fd, buf, got, size - got, got);
    if (n <= 0) break;
    got += n;
  }
  return got === size ? buf : buf.subarray(0, got);
}

/**
 * Write `files` (relative paths under `root`) as a tar, calling `out(buf)` for
 * every piece in order (it may return a promise, which is awaited: that is
 * the backpressure).
 *
 * One file's trouble is that file's alone: a file that cannot be read
 * (permission denied), that vanished since it was listed, or that is not a
 * file at all (a socket, a pipe) is left out, pushed onto `skipped` as
 * { path, reason }, and the tar carries on. Each file is opened and measured
 * before its header is written, so nothing of a file that cannot be opened is
 * in the stream.
 *
 * A large file is streamed, and its header (with its size) is out before its
 * last byte is read. If it shrinks or a read fails partway, the rest is padded
 * so the tar stays valid, and the path is returned in `damaged` as well as
 * `skipped`: what the receiver unpacked there is NOT that file, and it must
 * remove it rather than keep something that looks complete.
 *
 * `onFile(path, size)` is called after each file is through.
 * Returns { damaged: [path] }.
 */
export async function writeTar(root, files, out, { skipped = [], onFile = null } = {}) {
  const CHUNK = 256 * 1024;
  const damaged = [];
  for (const rel of files) {
    const abs = `${root}/${rel}`;
    const name = rel.split('\\').join('/');
    const skip = (reason) => { skipped.push({ path: name, reason }); };
    let st;
    try { st = lstatSync(abs); } catch (err) { skip(fileProblem(err)); continue; }
    const isLink = st.isSymbolicLink();
    if (!isLink && !st.isFile()) {
      // A folder where a file was listed (a submodule) is nothing to say; a socket or a pipe is.
      if (!st.isDirectory()) skip('not a regular file');
      continue;
    }
    let linkname = '';
    let fd = null, size = 0, whole = null;
    try {
      if (isLink) linkname = readlinkSync(abs);
      else {
        fd = openSync(abs, 'r');
        size = fstatSync(fd).size;
        if (size <= WHOLE) { whole = readWhole(fd, size); size = whole.length; }
      }
    } catch (err) {
      if (fd !== null) { try { closeSync(fd); } catch { /* closed */ } }
      skip(fileProblem(err));
      continue;
    }
    try {
      const longName = Buffer.byteLength(name) > 100 || Buffer.byteLength(linkname) > 100;
      if (longName) {
        const pax = Buffer.from(paxRecord('path', name) + (linkname ? paxRecord('linkpath', linkname) : ''), 'utf8');
        await out(header({ name: 'PaxHeader', size: pax.length, mode: 0o644, mtime: st.mtimeMs / 1000, type: 'x' }));
        await out(pax); await out(pad(pax.length));
      }
      if (isLink) {
        await out(header({ name, size: 0, mode: 0o777, mtime: st.mtimeMs / 1000, type: '2', linkname }));
        if (onFile) onFile(name, 0);
        continue;
      }
      await out(header({ name, size, mode: st.mode, mtime: st.mtimeMs / 1000 }));
      if (whole) {
        if (whole.length) await out(whole);
      } else {
        let left = size, pos = 0, why = '';
        while (left > 0) {
          const buf = Buffer.alloc(Math.min(CHUNK, left));
          let n = 0;
          try { n = readSync(fd, buf, 0, buf.length, pos); } catch (err) { why = fileProblem(err); }
          if (n <= 0) {
            // Shorter than its header says, or unreadable from here on: pad to
            // the declared size (the stream must stay a tar) and say that
            // what was sent is not the file.
            for (; left > 0; left -= Math.min(CHUNK, left)) await out(Buffer.alloc(Math.min(CHUNK, left), 0));
            damaged.push(name);
            skip(why || 'it changed while it was being read');
            break;
          }
          await out(n === buf.length ? buf : buf.subarray(0, n));
          left -= n; pos += n;
        }
      }
      await out(pad(size));
      if (onFile) onFile(name, size);
    } finally {
      if (fd !== null) { try { closeSync(fd); } catch { /* closed */ } }
    }
  }
  await out(Buffer.alloc(BLOCK * 2, 0));
  return { damaged };
}
