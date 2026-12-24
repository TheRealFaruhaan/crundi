// Never on the owner's desktop (round 8): a test or a picture script starts the client only on an Xvfb,
// and never with the Wayland session the shell happens to carry.
import { readdirSync, readFileSync } from 'node:fs';

/** Whether an X display is an Xvfb's (a window opened there is on no one's screen). */
export function isXvfb(display) {
  if (!display) return false;
  let pids = [];
  try { pids = readdirSync('/proc').filter((d) => /^\d+$/.test(d)); } catch { return false; }
  return pids.some((d) => { try { const a = readFileSync(`/proc/${d}/cmdline`, 'utf8').split('\0'); return /(^|\/)Xvfb$/.test(a[0]) && a[1] === display; } catch { return false; } });
}

/** Stop unless DISPLAY is an Xvfb; drop Wayland from this process's environment (and so its children's). */
export function virtualOnly(env = process.env) {
  delete env.WAYLAND_DISPLAY;
  delete env.WAYLAND_SOCKET;
  if (!isXvfb(env.DISPLAY)) { console.error('Run under xvfb-run or tools/pc-run.sh (DISPLAY is not a virtual display).'); process.exit(2); }
}
