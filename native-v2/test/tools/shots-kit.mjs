// What the rows of shots-states-*.mjs are written with (web-shots.mjs says how a row looks).
import { deflateSync, crc32 } from 'node:zlib';

// ─── The workbench, laid out ───
export const row = (...kids) => ({ dir: 'row', kids }), col = (...kids) => ({ dir: 'col', kids });
export const LAYOUT = row(['chat', 44], col(['term', 50], ['git', 50]));
/** One panel this many pixels wide at 1440, the others beside it. (The chat and the terminal are always there: one left out is given a column of its own.) */
export const wide = (key, px, beside) => row([key, px], [beside, 1440 - 56 - 24 - px]);

// ─── How to reach things that several states share ───
export const head = (key, sel) => `.term-cell[data-cellkey^="${key}"] .term-head ${sel}`;
export const CHAT = 'live:$chat', TERM = 'live:$term';
export const tab = (id) => async (p) => { await p.eval(`document.querySelector('.tab-btn[data-tab="${id}"]').click()`); await p.quiet(900); };
export const toast = (text, tone) => async (p) => { await p.eval(`void CrundiToast.show(${JSON.stringify(text)}, ${JSON.stringify(tone)})`); };
export const dialog = (js) => async (p) => { await p.eval(`void (${js})`); await p.wait('.ds-dlg.is-open'); };
export const jump = (words) => async (p) => { await p.key('k', { ctrl: true }); await p.wait('#shl-jump.is-open'); await p.quiet(500); if (words) await p.type(words); };

/** A picture for the crop: a gradient, never a file of this machine's. */
export function picture(w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3, t = (x + y) / (w + h); raw[o] = 40 + 90 * t; raw[o + 1] = 90 + 60 * t; raw[o + 2] = 120 + 110 * (1 - t); }
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), len = Buffer.alloc(4), crc = Buffer.alloc(4); len.writeUInt32BE(d.length); crc.writeUInt32BE(crc32(b)); return Buffer.concat([len, b, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
