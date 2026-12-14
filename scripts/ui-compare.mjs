#!/usr/bin/env node
// Compare two folders of screenshots, pixel for pixel. No tolerance.
//
//   node scripts/ui-compare.mjs <before> <after> [--out <folder for diff pictures>]
//
// Files with the same bytes pass at once. Otherwise both PNGs are decoded and
// every pixel's RGBA compared. Exit 0 only when every picture is in both
// folders, the same size, and has no differing pixel. The same folder given
// twice fails: a mistyped path must not look like proof. For each failing pair a
// diff picture is written: the changed pixels in red over the "before" picture
// in grey.
//
// Plain Node (zlib), no dependency. Reads 8-bit, non-interlaced PNGs, which is
// what Chrome and Roborazzi write.

import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** @returns {{width:number, height:number, data:Buffer}} RGBA, 4 bytes a pixel */
export function decodePng(buf) {
  if (buf.length < 8 || !buf.subarray(0, 8).equals(SIG)) throw new Error('not a PNG');
  let pos = 8, width = 0, height = 0, depth = 0, type = 0, interlace = 0;
  let palette = null, trns = null;
  const idat = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const name = buf.toString('latin1', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (name === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      depth = body[8]; type = body[9]; interlace = body[12];
    } else if (name === 'PLTE') palette = body;
    else if (name === 'tRNS') trns = body;
    else if (name === 'IDAT') idat.push(body);
    else if (name === 'IEND') break;
  }
  if (depth !== 8) throw new Error('only 8-bit PNGs are read (this one is ' + depth + '-bit)');
  if (interlace) throw new Error('interlaced PNGs are not read');
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (!channels) throw new Error('unknown PNG colour type ' + type);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length < (stride + 1) * height) throw new Error('PNG data is short');
  const px = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const inRow = y * (stride + 1) + 1;
    const outRow = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? px[outRow + x - channels] : 0;
      const b = y > 0 ? px[outRow - stride + x] : 0;
      const c = x >= channels && y > 0 ? px[outRow - stride + x - channels] : 0;
      let v = raw[inRow + x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      else if (filter !== 0) throw new Error('unknown PNG filter ' + filter);
      px[outRow + x] = v & 255;
    }
  }
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0, n = width * height; i < n; i++) {
    let r, g, b, a = 255;
    if (type === 6) { r = px[i * 4]; g = px[i * 4 + 1]; b = px[i * 4 + 2]; a = px[i * 4 + 3]; }
    else if (type === 2) { r = px[i * 3]; g = px[i * 3 + 1]; b = px[i * 3 + 2]; }
    else if (type === 0) { r = g = b = px[i]; }
    else if (type === 4) { r = g = b = px[i * 2]; a = px[i * 2 + 1]; }
    else { const k = px[i]; r = palette[k * 3]; g = palette[k * 3 + 1]; b = palette[k * 3 + 2]; a = trns && k < trns.length ? trns[k] : 255; }
    data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b; data[i * 4 + 3] = a;
  }
  return { width, height, data };
}

let crcTable = null;
function crc32(buf) {
  if (!crcTable) {
    crcTable = new Int32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c; }
  }
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

/** An RGBA picture as a PNG file. */
export function encodePng({ width, height, data }) {
  const chunk = (name, body) => {
    const out = Buffer.alloc(12 + body.length);
    out.writeUInt32BE(body.length, 0);
    out.write(name, 4, 'latin1');
    body.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4);
  head[8] = 8; head[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) data.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([SIG, chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/**
 * @returns {{same:boolean, differing:number, reason?:string, diff?:{width:number,height:number,data:Buffer}}}
 */
export function comparePng(a, b) {
  if (a.equals(b)) return { same: true, differing: 0 };
  let pa, pb;
  try { pa = decodePng(a); pb = decodePng(b); } catch (err) { return { same: false, differing: -1, reason: err.message }; }
  if (pa.width !== pb.width || pa.height !== pb.height) {
    return { same: false, differing: -1, reason: `size ${pa.width}x${pa.height} against ${pb.width}x${pb.height}` };
  }
  let differing = 0;
  const diff = Buffer.alloc(pa.data.length);
  for (let i = 0; i < pa.data.length; i += 4) {
    const changed = pa.data[i] !== pb.data[i] || pa.data[i + 1] !== pb.data[i + 1] || pa.data[i + 2] !== pb.data[i + 2] || pa.data[i + 3] !== pb.data[i + 3];
    if (changed) { differing++; diff[i] = 255; diff[i + 1] = 0; diff[i + 2] = 0; diff[i + 3] = 255; }
    else { const g = 40 + Math.round((pa.data[i] * 0.3 + pa.data[i + 1] * 0.59 + pa.data[i + 2] * 0.11) * 0.45); diff[i] = diff[i + 1] = diff[i + 2] = g; diff[i + 3] = 255; }
  }
  return { same: differing === 0, differing, diff: { width: pa.width, height: pa.height, data: diff } };
}

/** Compare two folders. @returns {{ok:boolean, lines:string[], results:object[]}} */
export function compareFolders(before, after, out = '') {
  const list = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => /\.png$/i.test(f)).sort() : []);
  // One folder under two spellings (a link, a "..", a trailing slash) is still one folder.
  const real = (dir) => { try { return realpathSync(resolve(dir)); } catch { return resolve(dir); } };
  if (real(before) === real(after)) return { ok: false, lines: ['FAIL  both paths are the same folder: ' + real(before), 'The folders differ'], results: [] };
  const names = [...new Set([...list(before), ...list(after)])].sort();
  const lines = [];
  const results = [];
  let ok = names.length > 0;
  if (!names.length) lines.push('FAIL  no pictures in either folder');
  for (const name of names) {
    const fa = join(before, name), fb = join(after, name);
    if (!existsSync(fa) || !existsSync(fb)) {
      ok = false;
      lines.push(`FAIL  ${name}: missing in ${existsSync(fa) ? 'the second folder' : 'the first folder'}`);
      results.push({ name, same: false, reason: 'missing' });
      continue;
    }
    const r = comparePng(readFileSync(fa), readFileSync(fb));
    results.push({ name, same: r.same, differing: r.differing, reason: r.reason || '' });
    if (r.same) { lines.push(`ok    ${name}`); continue; }
    ok = false;
    lines.push(`FAIL  ${name}: ${r.reason || r.differing + ' pixels differ'}`);
    if (out && r.diff) { mkdirSync(out, { recursive: true }); writeFileSync(join(out, name), encodePng(r.diff)); }
  }
  lines.push(ok ? `${names.length} pictures, 0 differing pixels` : 'The folders differ');
  return { ok, lines, results };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rest = process.argv.slice(2);
  const i = rest.indexOf('--out');
  const out = i >= 0 ? rest[i + 1] : '';
  const dirs = rest.filter((a, k) => !(i >= 0 && (k === i || k === i + 1)));
  if (dirs.length !== 2) { console.error('usage: ui-compare.mjs <before> <after> [--out <folder>]'); process.exit(2); }
  const r = compareFolders(resolve(dirs[0]), resolve(dirs[1]), out ? resolve(out) : '');
  for (const l of r.lines) console.log(l);
  process.exit(r.ok ? 0 : 1);
}
