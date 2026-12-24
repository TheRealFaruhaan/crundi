// PNG pictures read and compared with Node alone (zlib), for the suites'
// T.diff: the PC has no ImageMagick. 8-bit pictures, not interlaced (what
// the driver's snapshot and the web's shots write); palette, grey and alpha
// forms read too.

import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync, inflateSync } from 'node:zlib';

/** A PNG file's pixels: { w, h, rgba } (4 bytes a pixel). */
export function readPng(file) {
  const b = readFileSync(file);
  if (b.readUInt32BE(0) !== 0x89504e47) throw new Error(`${file}: not a PNG`);
  let at = 8, w = 0, h = 0, depth = 0, type = 0, interlace = 0, palette = null, trns = null;
  const idat = [];
  while (at < b.length) {
    const len = b.readUInt32BE(at), kind = b.toString('latin1', at + 4, at + 8), data = b.subarray(at + 8, at + 8 + len);
    if (kind === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; type = data[9]; interlace = data[12]; }
    else if (kind === 'PLTE') palette = data;
    else if (kind === 'tRNS') trns = data;
    else if (kind === 'IDAT') idat.push(data);
    else if (kind === 'IEND') break;
    at += 12 + len;
  }
  if (depth !== 8 || interlace) throw new Error(`${file}: only 8-bit pictures, not interlaced (depth ${depth}, interlace ${interlace})`);
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (!ch) throw new Error(`${file}: colour type ${type}`);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * ch, px = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? px[row + x - ch] : 0, up = y ? px[row - stride + x] : 0, c = y && x >= ch ? px[row - stride + x - ch] : 0;
      let v = src[x];
      if (f === 1) v += a;
      else if (f === 2) v += up;
      else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      px[row + x] = v & 255;
    }
  }
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const s = i * ch, d = i * 4;
    if (type === 6) { px.copy(rgba, d, s, s + 4); continue; }
    if (type === 2) { rgba[d] = px[s]; rgba[d + 1] = px[s + 1]; rgba[d + 2] = px[s + 2]; rgba[d + 3] = 255; continue; }
    if (type === 0 || type === 4) { rgba[d] = rgba[d + 1] = rgba[d + 2] = px[s]; rgba[d + 3] = type === 4 ? px[s + 1] : 255; continue; }
    const k = px[s];
    rgba[d] = palette[k * 3]; rgba[d + 1] = palette[k * 3 + 1]; rgba[d + 2] = palette[k * 3 + 2]; rgba[d + 3] = trns && k < trns.length ? trns[k] : 255;
  }
  return { w, h, rgba };
}

/** "WxH+X+Y" (ImageMagick's geometry) as { w, h, x, y }; none: the whole picture. */
export function geometry(crop, pic) {
  if (!crop) return { w: pic.w, h: pic.h, x: 0, y: 0 };
  const m = /^(\d+)x(\d+)\+(-?\d+)\+(-?\d+)$/.exec(crop);
  if (!m) throw new Error(`crop ${crop}: not WxH+X+Y`);
  return { w: +m[1], h: +m[2], x: +m[3], y: +m[4] };
}

/** How many pixels differ between two pictures in a crop (ImageMagick's
 *  `compare -metric AE`): with `fuzz` (a fraction, 0 to 1), a pixel differs
 *  only when its colour is further than that from the other's. A crop is
 *  cut to what both pictures have; pictures of other sizes compare in the
 *  part they share, the rest of the crop counting as different. */
export function diffPixels(a, b, crop, fuzz = 0) {
  const A = readPng(a), B = readPng(b), g = geometry(crop, A);
  const limit = (fuzz * 255) ** 2 * 3;
  let n = 0;
  for (let y = g.y; y < g.y + g.h; y++) {
    for (let x = g.x; x < g.x + g.w; x++) {
      const inA = x >= 0 && y >= 0 && x < A.w && y < A.h, inB = x >= 0 && y >= 0 && x < B.w && y < B.h;
      if (!inA && !inB) continue;
      if (inA !== inB) { n++; continue; }
      const i = (y * A.w + x) * 4, j = (y * B.w + x) * 4;
      let d = 0;
      // (Over a transparent ground the alpha counts as a colour.)
      for (let c = 0; c < 4; c++) { const e = A.rgba[i + c] - B.rgba[j + c]; d += e * e; }
      if (d > limit) n++;
    }
  }
  return n;
}

/** Pixels { w, h, rgba } written as an 8-bit RGBA PNG. */
export function writePng(file, { w, h, rgba }) {
  const crc = (buf) => { let c = ~0; for (const x of buf) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (kind, data) => { const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(kind, 4, 'latin1'); const tail = Buffer.alloc(4); tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0); return Buffer.concat([head, data, tail]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  writeFileSync(file, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

/** A crop of a picture, each pixel `zoom` times (to look at a detail), as pixels. */
export function cropZoom(pic, crop, zoom = 1) {
  const g = geometry(crop, pic), w = g.w * zoom, h = g.h * zoom, rgba = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = g.x + Math.floor(x / zoom), sy = g.y + Math.floor(y / zoom);
    if (sx < 0 || sy < 0 || sx >= pic.w || sy >= pic.h) continue;
    pic.rgba.copy(rgba, (y * w + x) * 4, (sy * pic.w + sx) * 4, (sy * pic.w + sx) * 4 + 4);
  }
  return { w, h, rgba };
}

// node test/png.mjs <a.png> <WxH+X+Y> <zoom> <out.png> [<b.png>]: a detail, zoomed; with b, the two side by side.
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const [a, crop, zoom, out, b] = process.argv.slice(2);
  const A = cropZoom(readPng(a), crop, Number(zoom) || 1);
  if (!b) writePng(out, A);
  else {
    const B = cropZoom(readPng(b), crop, Number(zoom) || 1), gap = 8, w = A.w * 2 + gap, rgba = Buffer.alloc(w * A.h * 4, 0x80);
    for (let y = 0; y < A.h; y++) { A.rgba.copy(rgba, y * w * 4, y * A.w * 4, (y + 1) * A.w * 4); B.rgba.copy(rgba, (y * w + A.w + gap) * 4, y * B.w * 4, (y + 1) * B.w * 4); }
    writePng(out, { w, h: A.h, rgba });
  }
}
