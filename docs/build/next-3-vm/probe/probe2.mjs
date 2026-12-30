// The traced copy of the module (src/browser-headless-traced.js: the tree's file with log lines only).
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const BINS = process.argv.slice(2);
const realHome = process.env.HOME, realProfile = process.env.USERPROFILE;
for (const bin of BINS) for (const asTests of [true, false, true]) {
  const tmp = mkdtempSync(join(tmpdir(), 'probe-mod-'));
  if (asTests) { process.env.HOME = tmp; process.env.USERPROFILE = tmp; } else { if (realHome) process.env.HOME = realHome; else delete process.env.HOME; process.env.USERPROFILE = realProfile; }
  process.env.CRUNDI_CHROME = bin;
  console.log(`== ${bin.split('\\').pop()} asTests=${asTests} HOME=${process.env.HOME} USERPROFILE=${process.env.USERPROFILE}`);
  const t0 = Date.now();
  const m = await import(`./src/browser-headless-traced.js?n=${Math.random()}`);
  const r = await m.handle({ type: 'browserOpen', key: 'p', url: 'about:blank' });
  console.log(`   open ${JSON.stringify(r)} in ${Date.now() - t0} ms; ${JSON.stringify(m.sandboxStatus())}`);
  await m.handle({ type: 'browserClose', key: 'p' });
  await m.stopForExit(6000);
  if (realHome) process.env.HOME = realHome; else delete process.env.HOME; process.env.USERPROFILE = realProfile;
  try { rmSync(tmp, { recursive: true, force: true }); } catch { /* left */ }
}
process.exit(0);
