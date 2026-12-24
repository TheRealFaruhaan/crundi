// Where the client's window is on the virtual display, for ffmpeg's x11grab. The driver's state.window says where
// the client places itself, which on X11 can be a few pixels from where the X window is (seen: 2 to the right), so a
// grab from the driver's place takes a strip of the black screen and leaves out the window's other edge. The X window
// of the driver's size nearest that place is the one grabbed; none found: the driver's place.
import { execFileSync } from 'node:child_process';

/** "x,y" of the window `w` ({ x, y, w, h } of the driver's state.window) on the display, for x11grab's -i. */
export function grabAt(w) {
  const near = `${Math.round(w.x)},${Math.round(w.y)}`;
  let out = '';
  try { out = execFileSync('xwininfo', ['-root', '-children'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return near; }
  let best = null;
  for (const m of out.matchAll(/\s(\d+)x(\d+)\+(-?\d+)\+(-?\d+)\s/g)) {
    const [W, H, X, Y] = m.slice(1).map(Number);
    if (W !== Math.round(w.w) || H !== Math.round(w.h)) continue;
    const d = Math.abs(X - w.x) + Math.abs(Y - w.y);
    if (d <= 32 && (!best || d < best.d)) best = { X, Y, d };
  }
  return best ? `${best.X},${best.Y}` : near;
}
