/**
 * stall.mjs: a busy machine, put inside one test's own process, so a race shows every time
 * rather than one run in twenty (docs/build/next-3.md, part I: "make each fail on purpose").
 *
 *   STALL_MS=25 STALL_EVERY=5 node --import ./docs/build/next-3-review/stall.mjs scripts/test-x.mjs
 *
 * Every STALL_EVERY ms the event loop is held for STALL_MS ms, as when the process is
 * descheduled on a loaded PC: each timer, each I/O callback comes late, by up to STALL_MS.
 * Defaults: 25 ms held every 5 ms. It never changes the order of events, only their times, so a
 * test that waits for the thing itself passes under it, and one that waits a fixed time does not.
 * The timer is unref'd: it never keeps a test alive.
 *
 * STALL_FS_MS=<ms> also holds every synchronous file write (writeFileSync, appendFileSync,
 * renameSync, fsyncSync, writeSync) that long, as a disk busy with someone else's writes does.
 * STALL_MS=0 leaves the timer out and stalls only the disk.
 */
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

const busy = (ms) => { const end = performance.now() + ms; while (performance.now() < end) { /* held */ } };
const hold = process.env.STALL_MS === '0' ? 0 : Math.max(1, Number(process.env.STALL_MS) || 25);
const every = Math.max(1, Number(process.env.STALL_EVERY) || 5);
if (hold) setInterval(() => busy(hold), every).unref();
const disk = Number(process.env.STALL_FS_MS) || 0;
if (disk > 0) {
  for (const name of ['writeFileSync', 'appendFileSync', 'renameSync', 'fsyncSync', 'writeSync']) {
    const real = fs[name];
    fs[name] = function (...a) { busy(disk); return real.apply(this, a); };
  }
  syncBuiltinESMExports();
}
