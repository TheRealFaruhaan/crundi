// A project's own icon, if it has one.
//
// A project is marked by a coloured tile with letters on it (project-mark.js),
// worked out from its name. Many projects already have a picture that says who
// they are far better: the favicon of the site, the icon of the app, a logo in
// an assets folder. Where one is found it is used in place of the letters, on
// the compact chat's header, on a phone's bubble and on its live card.
//
// Nothing is configured. Each time a chat is opened in a project the usual
// places are looked in, under the usual names, and the full path of what is
// found is kept with the project (project-store.js). The address handed out
// carries the file's time and size, so a picture that is edited gets a new
// address, and everything that had the old one fetches again by itself. A
// project with no icon, or whose icon has since gone, keeps its letters.

import { readFileSync, statSync, realpathSync, readdirSync, writeFileSync, renameSync, rmSync, mkdirSync } from 'node:fs';
import { join, sep, extname, basename } from 'node:path';
import { deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';

// Folders, most telling first. A project's root, then where web projects keep
// what they serve, then where app projects keep theirs.
const DIRS = [
  '', 'public', 'static', 'assets', 'web/public', 'web/static', 'client/public', 'frontend/public', 'app/public',
  'src/assets', 'app/assets', 'www', 'images', 'img', 'icons', 'assets/icons', 'assets/images', 'assets/img',
  'public/icons', 'public/images', 'public/img', 'public/assets', 'static/icons', 'static/images', 'static/img',
  'resources', 'res', 'src/app',
  'android/app/src/main/res/mipmap-xxxhdpi', 'android/app/src/main/res/mipmap-xxhdpi',
  'app/src/main/res/mipmap-xxxhdpi', 'app/src/main/res/mipmap-xxhdpi',
];

// Names, best first, in three ranks. A picture made of dots comes before one
// made of lines, because a phone's notification can draw the first and not
// the second; and a big one before a small one.
const RASTER = [
  'icon-512.png', 'icon_512x512.png', 'icon-512x512.png', 'android-chrome-512x512.png',
  'icon-192.png', 'icon_192x192.png', 'icon-192x192.png', 'android-chrome-192x192.png',
  'apple-touch-icon.png', 'apple_touch_180.png', 'apple-touch-icon-180x180.png',
  'icon.png', 'app-icon.png', 'appicon.png', 'logo.png', 'ic_launcher.png',
  'favicon.png', 'favicon-96x96.png', 'favicon-32x32.png',
];
const ICO = ['favicon.ico', 'icon.ico'];
const VECTOR = ['icon.svg', 'logo.svg', 'favicon.svg'];

const TYPES = { '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml' };
// An icon is small. Anything bigger under one of these names is something
// else (a photograph called logo.jpg), and is not worth sending to a phone.
export const MAX_BYTES = 2 * 1024 * 1024;

// A name is not enough. "logo.png" is as often a wide wordmark as an icon,
// and a wordmark squeezed into a round head is worse than two letters. An
// icon is square, or near enough, and not tiny; a file that is not is passed
// over, and the search goes on to the next name.
const SQUARE = 1.15;
const MIN_SIDE = 32;
// A picture's sides are read from its header, and a header can claim any
// size: past this, decoding it would only cost memory (a decode bomb).
const MAX_SIDE = 8192;

// The size of a JPEG: the frame header (SOF) after the markers before it.
function jpegSize(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let at = 2;
  while (at + 4 <= buf.length) {
    if (buf[at] !== 0xff) return null;
    const marker = buf[at + 1];
    if (marker === 0xff) { at++; continue; }                 // fill byte
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue; }
    if (marker === 0xd9 || marker === 0xda) return null;      // end, or the picture began with no frame header
    const len = buf.readUInt16BE(at + 2);
    if (len < 2) return null;
    // C0 to CF are frame headers, except C4 (Huffman tables), C8 (reserved) and CC (arithmetic coding).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (at + 9 > buf.length) return null;
      return { h: buf.readUInt16BE(at + 5), w: buf.readUInt16BE(at + 7) };
    }
    at += 2 + len;
  }
  return null;
}

// The size of a WebP: RIFF, then one of three kinds of first chunk.
function webpSize(buf) {
  if (buf.length < 30 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WEBP') return null;
  const kind = buf.toString('latin1', 12, 16);
  if (kind === 'VP8 ') {
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
    return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
  }
  if (kind === 'VP8L') {
    if (buf[20] !== 0x2f) return null;
    const bits = buf.readUInt32LE(21);
    return { w: (bits & 0x3fff) + 1, h: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (kind === 'VP8X') return { w: buf.readUIntLE(24, 3) + 1, h: buf.readUIntLE(27, 3) + 1 };
  return null;
}

// The size an SVG says it is drawn at: its viewBox, or its width and height.
function svgSize(buf) {
  const head = buf.toString('utf8', 0, Math.min(buf.length, 4096));
  const tag = /<svg\b[^>]*>/i.exec(head);
  if (!tag) return null;
  const box = /\bviewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(tag[0]);
  if (box) return { w: Number(box[1]), h: Number(box[2]), vector: true };
  const w = /\bwidth\s*=\s*["']([\d.]+)/i.exec(tag[0]), h = /\bheight\s*=\s*["']([\d.]+)/i.exec(tag[0]);
  if (w && h) return { w: Number(w[1]), h: Number(h[1]), vector: true };
  return { w: 0, h: 0, vector: true };
}

/**
 * The size of a picture, by its kind: { w, h } (vector: true for a drawing,
 * whose size is only its proportions). Null when the bytes are not a picture
 * of that kind. A .ico counts as square: every picture in one is.
 */
export function pictureSize(buf, type) {
  if (!buf || buf.length < 16) return null;
  if (type === 'image/png') {
    if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47 || buf.toString('latin1', 12, 16) !== 'IHDR') return null;
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  }
  if (type === 'image/x-icon') {
    if (buf.length < 22 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1 || buf.readUInt16LE(4) === 0) return null;
    // The biggest picture in it, counting only entries that are square (a
    // width or height of 0 means 256) and lie inside the file. An entry
    // that is neither says the file is broken, not that it is an icon.
    let side = 0;
    for (let i = 0, n = buf.readUInt16LE(4); i < n && 6 + (i + 1) * 16 <= buf.length; i++) {
      const at = 6 + i * 16;
      const w = buf[at] || 256, h = buf[at + 1] || 256;
      const bytes = buf.readUInt32LE(at + 8), offset = buf.readUInt32LE(at + 12);
      if (w !== h || bytes < 8 || offset < 6 + n * 16 || offset + bytes > buf.length) return null;
      side = Math.max(side, w);
    }
    return side ? { w: side, h: side, ico: true } : null;
  }
  if (type === 'image/jpeg') return jpegSize(buf);
  if (type === 'image/webp') return webpSize(buf);
  if (type === 'image/svg+xml') return svgSize(buf);
  return null;
}

// The rules a raster picture is held to, uploaded or found: at most MAX_SIDE a
// side (a header can claim any size; decoding it would only cost memory),
// square within SQUARE, at least MIN_SIDE. '' when it passes, else the reason.
function rasterProblem(w, h) {
  if (w > MAX_SIDE || h > MAX_SIDE) return `Too large (${w} × ${h}): at most ${MAX_SIDE} × ${MAX_SIDE}`;
  if (Math.max(w, h) / Math.max(1, Math.min(w, h)) > SQUARE) return `Not a square picture (${w} × ${h})`;
  if (w < MIN_SIDE || h < MIN_SIDE) return `Too small (${w} × ${h}): at least ${MIN_SIDE} × ${MIN_SIDE}`;
  return '';
}
// The picture inside an .ico, which is what is served (as a PNG): it has to
// decode, and it is held to the raster rules, whatever the .ico's own
// directory says of it. '' when it passes, else the reason.
function icoInnerProblem(buf) {
  let png = null;
  try { png = pngFromIco(buf) || pngFromIcoBitmap(buf); } catch { png = null; }
  if (!png) return 'This file is damaged or not a picture';
  const inner = pictureSize(png, 'image/png');
  if (!inner) return 'This file is damaged or not a picture';
  return rasterProblem(inner.w, inner.h);
}
// The same check, by size alone, for an icon found in a folder: that is read
// every time a project list is built, so nothing is decoded. An embedded PNG
// is a slice of the file (pngFromIco) whose header gives its size; a plain
// bitmap's header gives its own. The full decode stays where a picture is
// taken (an upload, checkOwnIcon) or served (readProjectIcon).
function icoInnerSizeProblem(buf) {
  let size = null;
  try {
    const png = pngFromIco(buf);
    if (png) size = pictureSize(png, 'image/png');
    else { const bmp = pickIcoBitmap(buf); if (bmp) size = { w: bmp.width, h: bmp.height }; }
  } catch { size = null; }
  if (!size) return 'This file is damaged or not a picture';
  return rasterProblem(size.w, size.h);
}

/** Does this file LOOK like an icon: a real picture of its kind, square, and not too large? */
export function looksLikeIcon(buf, type) {
  const size = pictureSize(buf, type);
  if (!size) return false;
  // A .ico is an icon by definition: every picture in one is square.
  if (size.ico) return true;
  // A drawing's size is only its proportions; with no size given at all it
  // cannot be told, so it is not used.
  if (size.vector) return size.w > 0 && size.h > 0 && Math.max(size.w, size.h) / Math.min(size.w, size.h) <= SQUARE;
  // PNG, JPEG and WebP: the upload's rules, so a found one is never a decode
  // bomb or an oblong (the letters are drawn instead).
  return rasterProblem(size.w, size.h) === '';
}

// ─── Your own icon ───
// The owner may give a project a picture of their own, uploaded through the
// project menu. It is kept in Crundi's data folder, never in the project's:
// a project's folder is the project's, and Crundi only ever reads it. One
// own icon per project; while there is one, the folder is not searched.

/** What kind of picture these bytes are, read from the bytes themselves; '' for none of ours. */
export function sniffIconType(buf) {
  if (!buf || buf.length < 12) return '';
  if (buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.readUInt16LE(0) === 0 && buf.readUInt16LE(2) === 1 && buf.readUInt16LE(4) > 0) return 'image/x-icon';
  // A drawing is text: an optional byte-order mark, an XML prolog, comments
  // or a doctype, and then the <svg> element.
  const head = buf.toString('utf8', 0, Math.min(buf.length, 4096)).replace(/^\uFEFF/, '');
  // (Any processing instruction is let through here so svgHasScript can
  // refuse it by name: only the XML declaration is allowed in the end.)
  if (/^\s*(?:<\?[\s\S]*?\?>\s*|<!--[\s\S]*?-->\s*|<!DOCTYPE[^\[>]*(?:\[[\s\S]*?\])?\s*>\s*)*<(?:[\w.-]+:)?svg\b/i.test(head)) return 'image/svg+xml';
  return '';
}

/**
 * Does this drawing carry anything that could run? It is only ever shown as
 * a picture and served sandboxed, but one with scripts in it is refused all
 * the same: a picture has no need of them.
 */
export function svgHasScript(buf) {
  const text = Buffer.isBuffer(buf) ? buf.toString('utf8') : String(buf || '');
  // Character references would let "javascript:" or "on" hide in plain sight.
  // XML allows any number of leading zeros, so they are read whole; one past
  // what Unicode has (or nonsense) reads as a space, never a throw. The five
  // named ones are read too, and the whole is read again until nothing
  // changes, so text escaped twice (&amp;lt;script&amp;gt; in an attribute
  // some other parser reads again) is seen as what it would become. Every
  // reading is checked.
  const char = (digits, base) => {
    const d = digits.replace(/^0+/, '') || '0';
    const n = d.length > 8 ? NaN : parseInt(d, base);
    return Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
  };
  const NAMED = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
  const decode = (t) => t.replace(/&#x([0-9a-f]+);?/gi, (_, h) => char(h, 16))
    .replace(/&#([0-9]+);?/g, (_, d) => char(d, 10))
    .replace(/&(lt|gt|amp|quot|apos);/gi, (_, n) => NAMED[n.toLowerCase()]);
  const readings = [text];
  for (let i = 0; i < 4; i++) {
    const next = decode(readings[readings.length - 1]);
    if (next === readings[readings.length - 1]) break;
    readings.push(next);
  }
  // An element may carry a namespace prefix (<svg:script>, <h:script>), and
  // a prefix may be written in any letters (<é:script>): anything up to the
  // colon that is not a delimiter.
  const el = (name) => new RegExp(`<\\s*(?:[^\\s<>\\/:="']+:)?${name}\\b`, 'i');
  const SCRIPT = el('script'), FOREIGN = el('foreignObject');
  return readings.some((plain) => SCRIPT.test(plain)
    || FOREIGN.test(plain)
    // HTML of any kind: a picture has no use for the XHTML namespace, and
    // inside a drawing it brings iframe (srcdoc), embed, object, meta
    // refresh, base and script under any name. Refused wherever it is named,
    // as a prefix or as the default, in any case.
    || /http:\/\/www\.w3\.org\/1999\/xhtml/i.test(plain)
    || /[\s"'\/:]srcdoc\s*=/i.test(plain)
    // An internal DTD can define entities, or supply attributes (a
    // namespace among them) by default, that hide any of this.
    || /<!ENTITY|<!ATTLIST|<!ELEMENT/i.test(plain)
    || /<!DOCTYPE[^>]*\[/i.test(plain)
    // A processing instruction other than the XML declaration: an
    // xml-stylesheet (XSLT) can turn the file into a page that runs script.
    || /<\?(?!xml[\s?])/i.test(plain)
    // Event handler attributes, with or without a prefix (onload, x:onclick),
    // and an animation that would set one.
    || /[\s\u0085"'\/:]on[a-z]+[\s\u0085]*=/i.test(plain)
    || /\battributeName\s*=\s*["']\s*(?:[^\s<>\/:="']+:)?on/i.test(plain)
    || /javascript:/i.test(plain.replace(/[\u0000- ]+/g, '')));
}

/** Why this drawing cannot be read as UTF-8 for certain ('' when it can). */
export function svgEncodingProblem(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf || ''));
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) return 'control byte';
    if (c === 0x7f) return 'control byte';
  }
  const head = b.toString('utf8', 0, Math.min(b.length, 1024)).replace(/^\uFEFF/, '');
  const decl = /^\s*<\?xml\b[^>]*?\?>/i.exec(head);
  if (decl) {
    const enc = /\bencoding\s*=\s*["']\s*([^"'\s]*)\s*["']/i.exec(decl[0]);
    if (enc && !/^(?:utf-?8|us-ascii|ascii)$/i.test(enc[1])) return `encoding ${enc[1]}`;
    if (!enc && /\bencoding\b/i.test(decl[0])) return 'encoding';
  }
  return '';
}

/** Does this drawing carry a DOCTYPE with an internal subset (entities, attribute defaults)? */
export function svgHasDtd(buf) {
  const text = Buffer.isBuffer(buf) ? buf.toString('utf8') : String(buf || '');
  return /<!ENTITY|<!ATTLIST|<!ELEMENT/i.test(text) || /<!DOCTYPE[^>]*\[/i.test(text);
}

const OWN_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/x-icon': 'ico' };
export const OWN_TYPES = Object.keys(OWN_EXT);

/** The folder own icons are kept in. */
export function ownIconDir(dataDir) { return join(dataDir, 'project-icons'); }

/**
 * The file name of a project's own icon: readable, and never two projects'
 * the same. `alt` gives the project's second name ("…-b"): a replace in the
 * same format is written there, so the new file never overwrites the one
 * the record still points at (saveOwnIcon).
 */
export function ownIconFileName(alias, type, alt = false) {
  const key = String(alias || '').toLowerCase();
  const safe = key.replace(/[^a-z0-9._-]+/g, '-').replace(/^[.-]+/, '').slice(0, 60) || 'project';
  const tag = createHash('sha1').update(key).digest('hex').slice(0, 8);
  return `${safe}-${tag}${alt ? '-b' : ''}.${OWN_EXT[type] || 'bin'}`;
}

/**
 * What is wrong with an upload, in words for the person, or '' when it will
 * do. The kind is taken from the bytes, never from what the sender said.
 * @returns {{ type: string, error: string }}
 */
export function checkOwnIcon(buf) {
  const type = sniffIconType(buf);
  if (!type) return { type: '', error: 'Not a PNG, JPEG, WebP, SVG or ICO file' };
  if (buf.length > MAX_BYTES) return { type, error: 'The picture is over 2 MB' };
  if (type === 'image/svg+xml') {
    // The filter reads the drawing as UTF-8. A browser honours the encoding
    // the XML declaration names, and some (ISO-2022-JP and its kin) drop
    // escape sequences that could split <script> or onload= so that only
    // the browser sees them. So only UTF-8 (or plain ASCII) is taken, and
    // no control bytes at all, which XML has no use for (tab, line feed and
    // carriage return aside). It is also served as UTF-8 (serveProjectIcon).
    if (svgEncodingProblem(buf)) return { type, error: 'This SVG is not saved as UTF-8. Save it as UTF-8, or use a PNG' };
    // Older editors (Illustrator) write a DOCTYPE with its own definitions.
    // Those are refused (they could hide anything), but they are not scripts.
    if (svgHasDtd(buf)) return { type, error: 'This SVG carries a DOCTYPE with its own definitions (an older export). Export it again without them, or use a PNG' };
    if (svgHasScript(buf)) return { type, error: 'This SVG has scripts in it. Export it without them, or use a PNG' };
  }
  const size = pictureSize(buf, type);
  if (!size) return { type, error: 'This file is damaged or not a picture' };
  if (size.ico) {
    if (size.w < MIN_SIDE) return { type, error: `Too small (${size.w} × ${size.h}): at least ${MIN_SIDE} × ${MIN_SIDE}` };
    return { type, error: icoInnerProblem(buf) };
  }
  if (size.vector) {
    if (!(size.w > 0 && size.h > 0)) return { type, error: 'This SVG has no size: give it a viewBox, or a width and height' };
    if (Math.max(size.w, size.h) / Math.min(size.w, size.h) > SQUARE) return { type, error: `Not a square picture (${size.w} × ${size.h})` };
    return { type, error: '' };
  }
  return { type, error: rasterProblem(size.w, size.h) };
}

/**
 * A project's own icon, checked against its record: the file is still in the
 * data folder, still the size it was saved at. Null when there is none.
 * @param {string} dataDir  Crundi's data folder
 * @param {string} alias
 * @param {{ file: string, type: string, size: number, mtimeMs: number, sha1: string } | undefined} rec  the record (project-store.js getOwnIcon)
 * @returns {{ file: string, type: string, size: number, mtimeMs: number, sha1: string, own: true } | null}
 */
export function ownIcon(dataDir, alias, rec) {
  if (!dataDir || !alias || !rec || typeof rec.file !== 'string' || !OWN_EXT[rec.type]) return null;
  // Only a plain name inside the folder, never a path out of it.
  if (!rec.file || basename(rec.file) !== rec.file || rec.file.startsWith('.')) return null;
  try {
    const file = join(ownIconDir(dataDir), rec.file);
    const st = statSync(file);
    if (!st.isFile() || st.size !== rec.size) return null;
    return { file, type: rec.type, size: rec.size, mtimeMs: rec.mtimeMs, sha1: String(rec.sha1 || ''), own: true };
  } catch { return null; }
}

/**
 * Write an upload as the new file of a project's own icon. The bytes must
 * have passed checkOwnIcon. The file is written whole (a temporary name,
 * then renamed) under a name the current record does not use, so nothing it
 * points at is touched. The caller then saves the record (setOwnIcon) and
 * only after that removes the old file (finishOwnIcon): new file, record,
 * old file gone, in that order (2.6). Nothing is written anywhere but the
 * data folder.
 * @returns {{ file: string, type: string, size: number, mtimeMs: number, sha1: string }} the new record
 */
export function saveOwnIcon(dataDir, alias, buf, type, prev) {
  const dir = ownIconDir(dataDir);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const base = ownIconFileName(alias, type);
  const name = prev && prev.file === base ? ownIconFileName(alias, type, true) : base;
  const file = join(dir, name);
  const tmp = join(dir, `.${name}.${process.pid}.${Date.now().toString(36)}.tmp`);
  writeFileSync(tmp, buf, { mode: 0o600 });
  try { renameSync(tmp, file); } catch (e) { try { rmSync(tmp, { force: true }); } catch { /* gone */ } throw e; }
  const st = statSync(file);
  return { file: name, type, size: st.size, mtimeMs: Math.floor(st.mtimeMs), sha1: createHash('sha1').update(buf).digest('hex') };
}

/** After the record names `rec`: the previous file goes, and anything else of this project's left behind. */
export function finishOwnIcon(dataDir, alias, rec, prev) {
  if (prev && prev.file && prev.file !== rec.file) removeOwnIcon(dataDir, prev);
  sweepOwnIcons(dataDir, alias, rec.file);
}

/**
 * Delete every file of this project in the icon folder but `keep`: the same
 * name with another type, its second name, and a temporary one left by a
 * save that never finished. One project, one file, whatever happened before.
 */
export function sweepOwnIcons(dataDir, alias, keep) {
  const stem = ownIconFileName(alias, '').replace(/\.bin$/, '');
  let names;
  try { names = readdirSync(ownIconDir(dataDir)); } catch { return 0; }
  let n = 0;
  for (const f of names) {
    if (f === keep) continue;
    const mine = Object.values(OWN_EXT).some((ext) => f === `${stem}.${ext}` || f === `${stem}-b.${ext}`)
      || ((f.startsWith(`.${stem}.`) || f.startsWith(`.${stem}-b.`)) && f.endsWith('.tmp'));
    if (!mine) continue;
    try { rmSync(join(ownIconDir(dataDir), f), { force: true }); n++; } catch { /* next time */ }
  }
  return n;
}

/** Delete a project's own icon file (its record is cleared by the caller). */
export function removeOwnIcon(dataDir, rec) {
  if (!dataDir || !rec || typeof rec.file !== 'string' || !rec.file || basename(rec.file) !== rec.file || rec.file.startsWith('.')) return false;
  try { rmSync(join(ownIconDir(dataDir), rec.file), { force: true }); return true; } catch { return false; }
}

/** The address of a project's own icon. "o" marks it as your own; the rest changes with the picture. */
export function ownIconUrl(name, rec) {
  if (!name || !rec) return '';
  const tag = String(rec.sha1 || '').slice(0, 8).toLowerCase().replace(/[^0-9a-f]/g, '');
  return `/api/project-icon?project=${encodeURIComponent(name)}&v=o${Math.floor(Number(rec.mtimeMs) || 0).toString(36)}-${(Number(rec.size) || 0).toString(36)}-${tag}`;
}

function usable(root, rel) {
  try {
    const file = join(root, rel);
    const st = statSync(file);
    if (!st.isFile() || st.size < 16 || st.size > MAX_BYTES) return null;
    // A link out of the project is not the project's icon, and following it
    // would let a project hand out any file on the machine.
    const real = realpathSync(file);
    const base = realpathSync(root);
    if (real !== base && !real.startsWith(base + sep)) return null;
    const type = TYPES[extname(rel).toLowerCase()] || '';
    const bytes = readFileSync(real);
    if (!looksLikeIcon(bytes, type)) return null;
    // A found .ico: the picture inside it (what is served) passes the upload's
    // checks too, or the letters are drawn.
    if (type === 'image/x-icon' && icoInnerSizeProblem(bytes)) return null;
    // A drawing found in the folder passes the same filter as an upload: one
    // with scripts in it is not used (the letters are drawn), as the served
    // policy does not travel with a picture a client shows from a blob.
    // Nor one in an encoding other than UTF-8 (or with control bytes): a browser
    // honouring its declaration could read a script the filter cannot see. So
    // every drawing served is UTF-8, and is said to be (serveProjectIcon).
    if (type === 'image/svg+xml' && (svgEncodingProblem(bytes) || svgHasScript(bytes))) return null;
    return { file: real, rel, type, size: st.size, mtimeMs: Math.floor(st.mtimeMs) };
  } catch { return null; }
}

// ─── A mark made for a dark background ───
// Crundi is dark. A logo drawn in a dark colour, which is what most projects
// put first, all but disappears on it; many projects also keep a version for
// dark backgrounds ("logo-white.svg", "mark-dark.png", "icon-inverse.svg"),
// often in a brand folder. Where there is one, it is used before anything else.
const DARK_DIRS = [...DIRS,
  'brand', 'branding', 'logo', 'logos', 'public/brand', 'public/branding', 'public/logo', 'public/logos',
  'static/brand', 'static/logos', 'assets/brand', 'assets/branding', 'assets/logo', 'assets/logos',
  'src/assets/brand', 'src/assets/logos', 'src/assets/images', 'src/assets/icons', 'website/static/img', 'docs/static/img',
];
// The file is a mark of some kind...
const MARK_WORD = /(icon|logo|mark|favicon|symbol|emblem|glyph)/i;
// ...for a dark background. "light" is left out on purpose: "logo-light" is as
// often the one for a light page as the light-coloured one.
const DARK_WORD = /(?:^|[-_.\s])(white|dark|darkmode|dark-mode|on-dark|ondark|inverse|inverted|reversed|negative|night)(?=[-_.\s]|$)/i;
const TYPE_RANK = { '.png': 0, '.ico': 1, '.svg': 2 };

// "dark" in a name can also mean a mark drawn IN a dark colour. An SVG says
// its colours in the open, so one whose colours are all dark is passed over.
function svgAllDark(buf) {
  const text = buf.toString('utf8', 0, Math.min(buf.length, 256 * 1024));
  const named = { white: 'ffffff', black: '000000' };
  const found = [];
  const re = /(?:fill|stroke|stop-color|color)\s*[=:]\s*["']?\s*(#[0-9a-f]{3,8}\b|white\b|black\b|rgba?\([^)]*\))/gi;
  let m;
  while ((m = re.exec(text))) {
    let v = m[1].toLowerCase(), r, g, b;
    if (named[v]) v = '#' + named[v];
    if (v[0] === '#') {
      let h = v.slice(1);
      if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('');
      r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16);
    } else {
      const n = v.match(/[\d.]+/g) || [];
      [r, g, b] = n.map(Number);
    }
    if ([r, g, b].some((x) => !Number.isFinite(x))) continue;
    found.push((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255);
  }
  return found.length > 0 && found.every((l) => l < 0.3);
}

function sameAsPlain(root, dir, name, stem, ext, file) {
  const plain = stem.replace(DARK_WORD, '') + ext;
  if (!plain || plain === name) return false;
  try { return readFileSync(join(root, dir, plain)).equals(readFileSync(file)); } catch { return false; }
}

/** The project's mark for dark backgrounds, or null. */
export function findDarkIcon(root) {
  const hits = [];
  DARK_DIRS.forEach((dir, dirRank) => {
    let names;
    try { names = readdirSync(dir ? join(root, dir) : root); } catch { return; }
    for (const name of names) {
      const ext = extname(name).toLowerCase();
      if (!(ext in TYPE_RANK)) continue;
      const stem = name.slice(0, -ext.length);
      if (!MARK_WORD.test(stem) || !DARK_WORD.test(stem)) continue;
      const hit = usable(root, dir ? `${dir}/${name}` : name);
      if (!hit) continue;
      if (ext === '.svg') { try { if (svgAllDark(readFileSync(hit.file))) continue; } catch { continue; } }
      // A "dark" copy that is the same file as the plain one is no better, and
      // would only push a better picture of the same thing (a PNG) aside.
      if (sameAsPlain(root, dir, name, stem, ext, hit.file)) continue;
      // A mark or icon before a whole logo, a big picture before a small one.
      const kind = /(icon|mark|symbol|favicon|emblem|glyph)/i.test(stem) ? 0 : 1;
      let side = 0;
      if (ext === '.png') { try { side = readFileSync(hit.file).readUInt32BE(16); } catch { /* unknown */ } }
      hits.push({ hit, key: [TYPE_RANK[ext], kind, -side, dirRank, name] });
    }
  });
  if (!hits.length) return null;
  hits.sort((a, b) => { for (let i = 0; i < a.key.length; i++) { if (a.key[i] < b.key[i]) return -1; if (a.key[i] > b.key[i]) return 1; } return 0; });
  return hits[0].hit;
}

/**
 * The project's icon file, or null. A mark made for a dark background comes
 * first, where the project has one.
 * @returns {{ file: string, rel: string, type: string, size: number, mtimeMs: number } | null}
 */
export function findProjectIcon(root) {
  if (!root) return null;
  const dark = findDarkIcon(root);
  if (dark) return dark;
  for (const names of [RASTER, ICO, VECTOR]) {
    for (const name of names) {
      for (const dir of DIRS) {
        const hit = usable(root, dir ? `${dir}/${name}` : name);
        if (hit) return hit;
      }
    }
  }
  return null;
}

/**
 * The picture inside a .ico file, where it holds one as PNG (the usual way
 * for anything made in the last fifteen years). A phone cannot draw a .ico,
 * and can draw this. Null when the file only holds old-style bitmaps.
 */
export function pngFromIco(buf) {
  if (!buf || buf.length < 22 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return null;
  const count = buf.readUInt16LE(4);
  let best = null, bestSize = -1;
  for (let i = 0; i < count && 6 + (i + 1) * 16 <= buf.length; i++) {
    const at = 6 + i * 16;
    const width = buf[at] || 256;
    const bytes = buf.readUInt32LE(at + 8), offset = buf.readUInt32LE(at + 12);
    if (offset + bytes > buf.length || bytes < 8) continue;
    const isPng = buf.readUInt32BE(offset) === 0x89504e47;
    if (isPng && width > bestSize) { bestSize = width; best = buf.subarray(offset, offset + bytes); }
  }
  return best;
}

// ─── An old-style .ico, turned into a PNG ───
// Older favicons hold plain bitmaps, which a phone cannot draw either. The
// biggest one is read and written out again as a PNG. Done in memory when the
// icon is asked for: nothing is written into the project's folder, and the
// answer is kept by everything that fetched it, under the icon's address.

let crcTable = null;
function crc32(buf) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
/** Pixels (RGBA, top row first) as a PNG file. */
export function pngFromRgba(rgba, width, height) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4);
  head[8] = 8; head[9] = 6;   // eight bits a channel, colour with alpha
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) rgba.copy(rows, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

// The plain bitmap pngFromIcoBitmap would draw: the biggest one it can read
// (uncompressed, 1 to 1024 a side, a depth it knows). Its header only: no
// pixel is read, so a size can be had without decoding the picture.
function pickIcoBitmap(buf) {
  if (!buf || buf.length < 22 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return null;
  const count = buf.readUInt16LE(4);
  let best = null;
  for (let i = 0; i < count && 6 + (i + 1) * 16 <= buf.length; i++) {
    const at = 6 + i * 16;
    const bytes = buf.readUInt32LE(at + 8), offset = buf.readUInt32LE(at + 12);
    if (bytes < 40 || offset + bytes > buf.length || buf.readUInt32LE(offset) !== 40) continue;
    const width = buf.readInt32LE(offset + 4), height = Math.abs(buf.readInt32LE(offset + 8)) >> 1;
    const bpp = buf.readUInt16LE(offset + 14), compression = buf.readUInt32LE(offset + 16);
    if (compression !== 0 || width < 1 || height < 1 || width > 1024 || height > 1024 || ![1, 4, 8, 24, 32].includes(bpp)) continue;
    if (!best || width * bpp > best.width * best.bpp) best = { offset, bytes, width, height, bpp };
  }
  return best;
}

/**
 * The biggest plain bitmap in a .ico, as a PNG. Null when there is none this
 * can read (a compressed or oddly made one): the letters are drawn then.
 */
export function pngFromIcoBitmap(buf) {
  const best = pickIcoBitmap(buf);
  if (!best) return null;
  const { offset, bytes, width, height, bpp } = best;
  const end = offset + bytes;
  let colours = bpp <= 8 ? buf.readUInt32LE(offset + 32) || (1 << bpp) : 0;
  const palette = offset + 40;
  const pixels = palette + colours * 4;
  const rowBytes = ((width * bpp + 31) >> 5) << 2;
  const maskRow = ((width + 31) >> 5) << 2;
  const mask = pixels + rowBytes * height;
  if (pixels + rowBytes * height > end) return null;
  const hasMask = mask + maskRow * height <= end;
  const rgba = Buffer.alloc(width * height * 4);
  let anyAlpha = false;
  for (let y = 0; y < height; y++) {
    const src = pixels + (height - 1 - y) * rowBytes;   // stored bottom row first
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      let r, g, b, a = 255;
      if (bpp === 32) { b = buf[src + x * 4]; g = buf[src + x * 4 + 1]; r = buf[src + x * 4 + 2]; a = buf[src + x * 4 + 3]; if (a) anyAlpha = true; }
      else if (bpp === 24) { b = buf[src + x * 3]; g = buf[src + x * 3 + 1]; r = buf[src + x * 3 + 2]; }
      else {
        const idx = bpp === 8 ? buf[src + x] : bpp === 4 ? (buf[src + (x >> 1)] >> (x & 1 ? 0 : 4)) & 15 : (buf[src + (x >> 3)] >> (7 - (x & 7))) & 1;
        const p = palette + idx * 4;
        if (p + 3 >= end) return null;
        b = buf[p]; g = buf[p + 1]; r = buf[p + 2];
      }
      rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = a;
    }
  }
  // Without a channel of its own, what is see-through is said by the mask
  // that follows the picture: one bit a pixel, set where nothing is drawn.
  if (bpp !== 32 || !anyAlpha) {
    for (let y = 0; y < height; y++) {
      const src = mask + (height - 1 - y) * maskRow;
      for (let x = 0; x < width; x++) {
        const clear = hasMask && ((buf[src + (x >> 3)] >> (7 - (x & 7))) & 1) === 1;
        rgba[(y * width + x) * 4 + 3] = clear ? 0 : 255;
      }
    }
  }
  return pngFromRgba(rgba, width, height);
}

/** The bytes to answer with, and what they are. A .ico always leaves as a PNG if it can. */
export function readProjectIcon(icon) {
  const body = readFileSync(icon.file);
  if (icon.type === 'image/x-icon') {
    let png = pngFromIco(body);
    if (!png) { try { png = pngFromIcoBitmap(body); } catch { png = null; } }
    if (png) return { body: png, type: 'image/png' };
  }
  return { body, type: icon.type || 'application/octet-stream' };
}

/**
 * The stored icon of a project, checked: the file that was found when a chat
 * was last opened there, if it is still on disk and still an icon. One stat
 * and one small read, which is cheap enough to do every time a mark is made.
 *
 * @param {string} root  the project's folder
 * @param {string} file  the full path kept in the projects list ('' for none)
 */
export function storedIcon(root, file) {
  if (!root || !file) return null;
  try {
    const base = realpathSync(root);
    const real = realpathSync(file);
    if (!real.startsWith(base + sep)) return null;
    return usable(base, real.slice(base.length + 1).split(sep).join('/'));
  } catch { return null; }
}

/**
 * The address a page or a phone fetches the icon from, or '' when the project
 * has none (and the letters are drawn, as before). The `v` is the file's time
 * and size: a changed file is a new address, so everything that had the old
 * one fetches again by itself. `own` is the project's own icon as ownIcon()
 * gives it: where there is one it is the answer, and the folder is not read.
 */
export function projectIconUrl(name, root, file, own) {
  if (own) return ownIconUrl(name, own);
  const icon = storedIcon(root, file);
  if (!icon || !name) return '';
  return foundIconUrl(name, icon);
}
function foundIconUrl(name, icon) {
  return `/api/project-icon?project=${encodeURIComponent(name)}&v=${icon.mtimeMs.toString(36)}-${icon.size.toString(36)}`;
}

/** Is this an address this file hands out? What a phone is sent is checked against it. */
export function isProjectIconUrl(u) {
  return typeof u === 'string' && u.length <= 300 && /^\/api\/project-icon\?project=[^&#\s]{1,200}&v=[0-9a-z-]{1,40}$/.test(u);
}

/**
 * The icon fields of a project as clients are sent them: the address, and
 * where the picture comes from. `iconSource` is 'own' or 'found' (absent for
 * the letters); `iconFoundAt` is the found file's path inside the project,
 * with forward slashes, for the line "Found in assets/icon.png". The folder
 * is not read while the project has its own icon.
 *
 * @param {{ alias: string, path: string, iconFile?: string }} p
 * @param {string} dataDir
 * @param {object | undefined} ownRec  project-store.js getOwnIcon(alias)
 * @returns {{ icon: string, iconSource?: 'own' | 'found', iconFoundAt?: string }}
 */
export function iconFieldsOf(p, dataDir, ownRec) {
  if (!p || !p.alias) return { icon: '' };
  const own = ownIcon(dataDir, p.alias, ownRec);
  if (own) return { icon: ownIconUrl(p.alias, own), iconSource: 'own' };
  const found = storedIcon(p.path, p.iconFile);
  if (!found) return { icon: '' };
  return {
    icon: foundIconUrl(p.alias, found),
    iconSource: 'found',
    iconFoundAt: String(found.rel || '').split(sep).join('/'),
  };
}
