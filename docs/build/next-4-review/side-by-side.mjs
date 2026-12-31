#!/usr/bin/env node
/**
 * One picture per shot name with the clients side by side (clients-plan.md, part G): the same name from each
 * client's folder, scaled to one height, a label above each, a grey card where a client has none (said in the
 * label, so a missing one is seen and not mistaken for a blank screen). ffmpeg only.
 *
 *   node side-by-side.mjs --shots <dir> --out <dir> [--height 900] [--clients web-1440,web-390,compact,android,pc] [name …]
 *
 * <dir>/<client>/<name>.png in, <out>/<name>.png out. Without names: every name any client has.
 */
import { readdirSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 && a[i + 1] ? a[i + 1] : d; };
const SHOTS = opt('shots', ''), OUT = opt('out', '');
const H = Number(opt('height', 900));
const CLIENTS = opt('clients', 'web-1440,web-390,compact,android,pc').split(',');
const optVals = new Set(['shots', 'out', 'height', 'clients'].map((k) => opt(k, null)).filter(Boolean));
const names = a.filter((x, i) => !x.startsWith('--') && !(a[i - 1] || '').startsWith('--') && !optVals.has(x));
if (!SHOTS || !OUT) { console.error('usage: side-by-side.mjs --shots <dir> --out <dir> [--height 900] [--clients a,b] [name …]'); process.exit(2); }
mkdirSync(OUT, { recursive: true });
const all = names.length ? names : [...new Set(CLIENTS.flatMap((c) => (existsSync(join(SHOTS, c)) ? readdirSync(join(SHOTS, c)) : []).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4))))].sort();
const font = (() => { try { return execFileSync('fc-match', ['-f', '%{file}', 'sans'], { encoding: 'utf8' }).trim(); } catch { return ''; } })();
const esc = (t) => t.replace(/[\\:']/g, (c) => '\\' + c);
let made = 0;
for (const name of all) {
  const ins = [], parts = [];
  CLIENTS.forEach((c, i) => {
    const f = join(SHOTS, c, name + '.png');
    const have = existsSync(f);
    if (have) ins.push('-i', f); else ins.push('-f', 'lavfi', '-i', `color=c=0x2a2a2a:s=${Math.round(H * 0.46)}x${H}:d=1`);
    const label = have ? c : `${c}: none`;
    // Same height for all; a 36 px band above for the label.
    parts.push(`[${i}:v]scale=-2:${H},pad=iw+16:ih+36:8:36:color=0x111111${font ? `,drawtext=fontfile='${esc(font)}':text='${esc(label)}':x=10:y=9:fontsize=20:fontcolor=0xdddddd` : ''}[v${i}]`);
  });
  const filter = parts.join(';') + ';' + CLIENTS.map((_, i) => `[v${i}]`).join('') + `hstack=inputs=${CLIENTS.length}[out]`;
  try {
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...ins, '-filter_complex', filter, '-map', '[out]', '-frames:v', '1', join(OUT, name + '.png')], { stdio: ['ignore', 'ignore', 'pipe'] });
    made++; console.log(`ok   ${name}`);
  } catch (e) { console.log(`FAIL ${name}: ${String(e.stderr || e.message).slice(0, 300)}`); }
}
console.log(`${made} of ${all.length} made in ${OUT}`);
process.exit(made === all.length ? 0 : 1);
