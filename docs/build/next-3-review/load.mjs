#!/usr/bin/env node
/**
 * load.mjs: the heavy job that runs beside `npm run check` in phase 3 (docs/build/next-3.md, part I).
 * The same for everyone in the run, so a result "with the load" means one thing.
 *
 *   node docs/build/next-3-review/load.mjs [--procs 16] [--mb 4] [--every 200] [--minutes 180] [--dir <folder>]
 *
 * - `--procs` busy processes (default 16, one per thread of the PC), each a plain CPU loop at
 *   normal priority (no nice), so the one-minute load average climbs to 16 or more.
 * - Steady disk writes: `--mb` MB every `--every` ms (default 4 MB / 200 ms, about 20 MB/s), each
 *   chunk fsync'd, into one file that starts again at 256 MB. Default folder: `logs/load-scratch`
 *   in this tree (git ignores logs/), not /tmp, which is tmpfs on the PC and would take memory.
 * - Stop it by its PID: `kill <pid>` (SIGTERM or SIGINT). It stops its children and deletes its
 *   folder. Killed hard, the children see their parent gone and stop on their own within a second.
 * - `--minutes` is a safety net: it stops itself after that long (default 180).
 *
 * It prints one line `load: pid <pid> ...` at start and every 30 s the load average.
 * Never start it while a build holds /tmp/crundi-build.lock or the Windows VM is up (next-runs.md).
 */

import { fork } from 'node:child_process';
import { openSync, writeSync, fsyncSync, closeSync, mkdirSync, rmSync, ftruncateSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadavg } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, def) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : def;
};

if (process.argv[2] === '--spin') {
  // One busy child. Works in slices so it can notice its parent is gone.
  const slice = () => {
    if (!process.connected) process.exit(0);
    const end = Date.now() + 50;
    let x = 0;
    while (Date.now() < end) { for (let i = 0; i < 10000; i++) x = (x * 1103515245 + 12345) % 2147483647; }
    setImmediate(slice);
  };
  process.on('disconnect', () => process.exit(0));
  slice();
} else {
  const procs = Math.max(0, parseInt(arg('procs', '16'), 10));
  const mb = Math.max(0, Number(arg('mb', '4')));
  const every = Math.max(20, parseInt(arg('every', '200'), 10));
  const minutes = Math.max(1, Number(arg('minutes', '180')));
  const dir = resolve(arg('dir', join(here, '..', '..', '..', 'logs', 'load-scratch')), String(process.pid));

  const kids = [];
  for (let i = 0; i < procs; i++) kids.push(fork(fileURLToPath(import.meta.url), ['--spin'], { stdio: 'ignore' }));

  let fd = null;
  let written = 0;
  const chunk = Buffer.alloc(Math.round(mb * 1024 * 1024), 0x5a);
  const cap = 256 * 1024 * 1024;
  if (chunk.length) {
    mkdirSync(dir, { recursive: true });
    fd = openSync(join(dir, 'load.bin'), 'w');
  }
  const writer = chunk.length ? setInterval(() => {
    if (written + chunk.length > cap) { ftruncateSync(fd, 0); written = 0; }
    writeSync(fd, chunk, 0, chunk.length, written);
    fsyncSync(fd);
    written += chunk.length;
  }, every) : null;

  const report = () => console.log(`load: pid ${process.pid}, ${kids.length} busy, ${mb} MB/${every} ms, loadavg ${loadavg().map((n) => n.toFixed(1)).join(' ')}`);
  report();
  const ticker = setInterval(report, 30000);

  let stopping = false;
  const stop = (why) => {
    if (stopping) return;
    stopping = true;
    clearInterval(ticker);
    if (writer) clearInterval(writer);
    for (const k of kids) { try { k.kill('SIGTERM'); } catch {} }
    if (fd !== null) { try { closeSync(fd); } catch {} }
    try { rmSync(dir, { recursive: true, force: true }); } catch {}
    console.log(`load: stopped (${why})`);
    process.exit(0);
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGHUP', () => stop('SIGHUP'));
  setTimeout(() => stop(`${minutes} min are up`), minutes * 60000).unref();
}
