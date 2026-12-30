#!/usr/bin/env node
/**
 * test-update-channels.mjs — production / dev update channels.
 *
 * Version order is the whole mechanism: 1.2.0-dev.1 < 1.2.0-dev.2 < 1.2.0-dev.10
 * < 1.2.0 < 1.2.1-dev.1. Get it right and "a newer production release is
 * always offered over a dev build" and "leaving dev waits for a newer
 * production release" both follow without special cases.
 *
 * Checks the server's isNewer, the desktop app's copy in app/main.js (they must
 * agree), and the server's release choice per channel against a fake GitHub.
 *
 * Run: node scripts/test-update-channels.mjs
 */

import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = mkdtempSync(join(tmpdir(), 'chan-test-'));
process.env.DATA_DIR = dataDir;

let failed = 0;
const ok = (c, l) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l); if (!c) failed++; };

const su = await import('../src/server-update.js');

// The desktop app's copy, lifted out of app/main.js (it imports electron).
const mainSrc = readFileSync(join(root, 'app', 'main.js'), 'utf8').split(/\r?\n/).join('\n');
const fn = mainSrc.match(/function versionGt\(a, b\) \{[^]*?\n\}/);
if (!fn) { console.log('FAIL  could not find versionGt in app/main.js'); process.exit(1); }
const versionGt = new Function(fn[0] + '\nreturn versionGt;')();

const ORDER = ['1.19.8', '1.19.9-dev.1', '1.19.9-dev.2', '1.19.9-dev.10', '1.19.9', '1.19.10-dev.1', '1.20.0'];
for (let i = 0; i < ORDER.length; i++) {
  for (let j = 0; j < ORDER.length; j++) {
    const want = i > j;
    if (su.isNewer(ORDER[i], ORDER[j]) !== want) ok(false, `server: isNewer(${ORDER[i]}, ${ORDER[j]}) should be ${want}`);
    if (versionGt(ORDER[i], ORDER[j]) !== want) ok(false, `desktop: versionGt(${ORDER[i]}, ${ORDER[j]}) should be ${want}`);
  }
}
ok(true, 'server and desktop agree on the order ' + ORDER.join(' < '));
ok(su.isNewer('v1.19.9', '1.19.9-dev.3') && versionGt('v1.19.9', '1.19.9-dev.3'), 'a leading v is ignored');

// ─── release choice against a fake GitHub ───
const rel = (tag, prerelease, extra = {}) => ({
  tag_name: tag, prerelease, draft: false, html_url: 'https://example/' + tag, body: '',
  assets: [{ name: `crundi-server-linux-${process.arch === 'arm64' ? 'arm64' : 'x64'}-${tag.slice(1)}.tar.gz`, browser_download_url: 'https://example/dl/' + tag }],
  ...extra,
});
let LIST = [], LATEST = null, calls = [];
globalThis.fetch = async (url) => {
  calls.push(String(url));
  const body = /releases\/latest$/.test(url) ? LATEST : LIST;
  return { ok: true, status: 200, json: async () => body };
};

// Production follows "latest", whatever prereleases exist.
LATEST = rel('v1.19.8', false);
LIST = [rel('v1.19.9-dev.2', true), rel('v1.19.9-dev.1', true), rel('v1.19.8', false)];
ok(su.getChannel() === 'production', 'the default channel is production');
await su.check({ force: true });
ok(su.status().latest === '1.19.8' && su.status().latestKind === 'production' && /releases\/latest$/.test(calls.at(-1)), 'production offers the latest production release and asks GitHub for "latest"');

// Dev picks the highest of either kind.
su.setChannel('dev');
await su.check({ force: true });
ok(su.getChannel() === 'dev' && /releases\?per_page/.test(calls.at(-1)), 'dev lists releases rather than asking for "latest"');
ok(su.status().latest === '1.19.9-dev.2' && su.status().latestKind === 'dev', 'dev offers the newest dev build: ' + su.status().latest);

// A production release newer than every dev build wins on dev.
LIST = [rel('v1.19.9', false), rel('v1.19.9-dev.2', true), rel('v1.19.9-dev.1', true)];
await new Promise(r => setTimeout(r, 5100));   // the forced-check floor
await su.check({ force: true });
ok(su.status().latest === '1.19.9' && su.status().latestKind === 'production', 'on dev, a newer production release is what is offered');

// Drafts are never offered.
LIST = [rel('v1.20.0', false, { draft: true }), rel('v1.19.9', false)];
await new Promise(r => setTimeout(r, 5100));
await su.check({ force: true });
ok(su.status().latest === '1.19.9', 'a draft release is never offered');

// The channel survives a restart (it is on disk).
ok(JSON.parse(readFileSync(join(dataDir, 'update-channel.json'), 'utf-8')).channel === 'dev', 'the channel is stored on disk');
su.setChannel('production');
ok(su.getChannel() === 'production', 'switching back to production is stored');

{
  // An update's download used to stay in the temp folder for good (about 1 GB each).
  // The sweep that removes them runs at every start, in a temp folder shared
  // with any other Crundi on the machine, so it must leave alone an update
  // that one of those is running right now.
  const { mkdirSync: mk, existsSync: ex, writeFileSync: wf, utimesSync: ut } = await import('node:fs');
  const { tmpdir: td } = await import('node:os');
  const { join: j } = await import('node:path');
  // A temp folder of this test's own: the real one may hold a real update.
  const saved = { TMPDIR: process.env.TMPDIR, TEMP: process.env.TEMP, TMP: process.env.TMP, CRUNDI_DEV: process.env.CRUNDI_DEV };
  const sweep = j(dataDir, 'tmp');
  mk(sweep, { recursive: true });
  process.env.TMPDIR = process.env.TEMP = process.env.TMP = sweep;
  delete process.env.CRUNDI_DEV;
  ok(td() === sweep, 'the sweep is tried in a temp folder of the test\'s own');
  const aged = (dir) => { const t = new Date(Date.now() - 2 * 60 * 60 * 1000); ut(dir, t, t); };
  const old = j(td(), 'crundi-update-0.0.0-test'), running = j(td(), 'crundi-update-9.9.9-dev.1'), other = j(td(), 'crundi-update-notes');
  mk(old); wf(j(old, 'pkg.tar.gz'), 'x'); aged(old);
  mk(running); wf(j(running, 'pkg.tar.gz'), 'x');
  mk(other); aged(other);
  let n = su.cleanLeftovers();
  ok(n === 1 && !ex(old), 'leftover update downloads in the temp folder are removed');
  ok(ex(j(running, 'pkg.tar.gz')), 'an update folder changed within the last hour stays: another Crundi may be installing from it');
  ok(ex(other), 'only update folders: anything else named alike stays');
  aged(running);
  process.env.CRUNDI_DEV = '1';
  n = su.cleanLeftovers();
  ok(n === 0 && ex(running), 'a dev Crundi sweeps nothing: the folders are the live server\'s');
  ok(/dev Crundi does not update itself/.test(su.updateBlocker({ version: '99.0.0', asset: {} })), 'a dev Crundi never installs an update: it ends by restarting the live service');
  delete process.env.CRUNDI_DEV;
  n = su.cleanLeftovers();
  ok(n === 1 && !ex(running), 'the live server does remove it once it is old');
  for (const k of Object.keys(saved)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  const script = readFileSync(new URL('../src/server-update.js', import.meta.url), 'utf8');
  ok(/bash scripts\/install\.sh[\s\S]{0,200}rm -rf "\$\{work\}"/.test(script), 'the update script removes its own download once installed');
}

rmSync(dataDir, { recursive: true, force: true });
if (failed) { console.log(`\n${failed} channel check(s) failed`); process.exit(1); }
console.log('\nAll update-channel checks passed.');
