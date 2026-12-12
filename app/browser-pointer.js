/**
 * browser-pointer.js — browser_mouse for the desktop app's browsers (the
 * hidden windows and the drawer's tabs), as real mouse input.
 *
 * Events go through the tab's debugger (CDP Input.dispatchMouseEvent), not
 * webContents.sendInputEvent: CDP input is hit-tested by the browser like a
 * real mouse, so a click lands in a cross-site <iframe> (CodePen's preview, a
 * payment form) where sendInputEvent's never arrived, and its coordinates are
 * the page's CSS pixels at any device emulation scale.
 *
 * The pointer remembers where it is and which button is held, per tab, so a
 * chat can press, move while holding, and release in separate calls, or do it
 * in one with "drag".
 *
 * show(p), when given (a drawer tab), draws the chat's cursor over the page
 * before each step: { x, y, pressed, ms, linear, click }. It resolves when the
 * cursor has arrived (ms later), so what the person sees and what the page
 * gets stay in step. It must never throw: a web UI without the cursor simply
 * resolves at once.
 *
 * Pure apart from the two callbacks: no Electron import, so the drawer's e2e
 * harness and app/main.js run the same code.
 */

export const MOUSE_ACTIONS = ['move', 'click', 'double_click', 'down', 'up', 'drag'];
const BUTTONS = { left: 1, right: 2, middle: 4 };
const MAX_MS = 10000;

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

/** How long the visible cursor takes to travel from one point to another. */
export function glideMs(from, to) {
  if (!from || from.x == null || from.y == null) return 0;
  const d = Math.hypot(to.x - from.x, to.y - from.y);
  if (d < 1) return 0;
  return Math.round(clamp(140 + d * 0.45, 140, 480));
}

/** Check a browser_mouse request; returns an error message, or null. */
export function mouseError(msg) {
  const action = msg.action || 'click';
  if (!MOUSE_ACTIONS.includes(action)) return `action must be one of ${MOUSE_ACTIONS.join(', ')}`;
  if (msg.button != null && !BUTTONS[msg.button]) return 'button must be "left", "right" or "middle"';
  if (action !== 'up' && (num(msg.x) == null || num(msg.y) == null)) return `${action} needs x and y`;
  if (action === 'up' && (num(msg.x) == null) !== (num(msg.y) == null)) return 'up takes both x and y, or neither';
  if (action === 'drag' && (num(msg.toX) == null || num(msg.toY) == null)) return 'drag needs toX and toY (where to release)';
  if (msg.duration != null && (num(msg.duration) == null || num(msg.duration) < 0)) return 'duration must be a number of milliseconds';
  return null;
}

/**
 * Run one browser_mouse request.
 *   send(method, params) → Promise   the tab's CDP
 *   state                            per tab, kept by the caller: { x, y, down }
 *   show(p) → Promise | null         the visible cursor (drawer tabs only)
 * Returns { x, y, held } — where the pointer is now and the button still
 * held, if any.
 */
export async function runMouse({ send, state, show = null, msg }) {
  const err = mouseError(msg);
  if (err) throw new Error(err);
  const action = msg.action || 'click';
  const button = msg.button || 'left';
  const draw = async (p) => { if (show) { try { await show(p); } catch { /* the cursor is only a picture */ } } };
  const ev = (type, x, y, extra) => send('Input.dispatchMouseEvent', { type, x, y, ...extra });
  const held = () => (state.down ? { button: state.down, buttons: BUTTONS[state.down] } : { button: 'none', buttons: 0 });

  // Travel to (tx, ty). With a button held, the page gets the whole path
  // (a drag needs the movement, not just the end), in step with the cursor.
  async function travel(tx, ty, ms) {
    const from = state.x == null ? { x: tx, y: ty } : { x: state.x, y: state.y };
    if (ms == null) ms = glideMs(state.x == null ? null : from, { x: tx, y: ty });
    ms = clamp(Math.round(ms), 0, MAX_MS);
    if (!state.down) {
      await draw({ x: tx, y: ty, pressed: false, ms });
      await ev('mouseMoved', tx, ty, held());
    } else {
      const n = clamp(Math.round(ms / 16), 2, 120);
      const cursor = draw({ x: tx, y: ty, pressed: true, ms, linear: true });
      for (let i = 1; i <= n; i++) {
        const px = from.x + ((tx - from.x) * i) / n, py = from.y + ((ty - from.y) * i) / n;
        await ev('mouseMoved', px, py, held());
        await sleep(ms / n);
      }
      await cursor;
    }
    state.x = tx; state.y = ty;
  }
  async function press(clickCount = 1) {
    state.down = button;
    await draw({ x: state.x, y: state.y, pressed: true, ms: 0, click: true });
    await ev('mousePressed', state.x, state.y, { button, buttons: BUTTONS[button], clickCount });
  }
  async function release(clickCount = 1) {
    const b = state.down || button;
    state.down = null;
    await ev('mouseReleased', state.x, state.y, { button: b, buttons: 0, clickCount });
    await draw({ x: state.x, y: state.y, pressed: false, ms: 0 });
  }

  const x = num(msg.x), y = num(msg.y);
  const dur = num(msg.duration);
  try {
  switch (action) {
    case 'move':
      await travel(x, y, dur);
      break;
    case 'click':
    case 'double_click':
      if (state.down) await release();
      await travel(x, y, dur);
      await press(1); await release(1);
      if (action === 'double_click') { await sleep(60); await press(2); await release(2); }
      break;
    case 'down':
      if (state.down) await release();
      await travel(x, y, dur);
      await press(1);
      break;
    case 'up':
      if (x != null) await travel(x, y, dur);
      if (state.x == null) throw new Error('up needs x and y: the pointer has not been anywhere yet');
      if (state.down) await release();
      break;
    case 'drag': {
      if (state.down) await release();
      await travel(x, y, null);
      await press(1);
      await travel(num(msg.toX), num(msg.toY), dur == null ? 500 : dur);
      await release(1);
      break;
    }
  }
  } finally {
    // Done: the drawer gives the person's text field its focus back (real
    // input focused the tab).
    if (state.x != null) await draw({ x: state.x, y: state.y, pressed: !!state.down, ms: 0, end: true });
  }
  return { x: state.x, y: state.y, held: state.down || null };
}

// ─── browser_scroll's wheel ───
// The server plans a scroll as wheel ticks (src/browser-scroll.js) and this
// replays them as real input: the mouse goes to the point, then each tick is
// one CDP mouseWheel event there, which the browser hit-tests and delivers
// as a person's wheel (isTrusted; the scroller under the pointer takes it;
// the page's wheel and scroll listeners run). The same as headlessWheel in
// src/browser-headless.js.
//   msg: { x, y, ticks: [{ dx, dy, wait }], aim?, vet? }
//   evalPage(code) → Promise   runs a script in the page (for aim)
// aim, when given, is the source of a page function (x, y) → JSON point or
// null, asked before every tick: what is under the pointer changes as the
// page moves (a list that slides under it would take the next tick). null
// stops the wheel there; the server sees how far the page got. { gone: true }
// stops it too: the page navigated, nothing more is sent.
const WHEEL_MAX_TICKS = 60;
const WHEEL_MAX_WAIT_MS = 500;
// (The same in src/browser-headless.js.) The aim's answer may carry `vet: [[x, y], ...]`
// beside its point: "look at what is at these points, then ask again". Only
// the debugger can list listeners, so the host does: it takes the elements
// at those points from the page (msg.vet.stack), asks for each one's
// listeners, tells the page where the wheel listeners that could cancel are
// (msg.vet.mark), and asks the aim again with `true`. What it finds is a
// hint for where to aim, no more. When the look cannot be done (no scripts
// in the message, the debugger refuses) the tick goes to the point the
// answer already gave: a host that cannot look loses nothing.
const WHEEL_VET_ROUNDS = 8;
const WHEEL_VET_POINTS = 300;
export async function vetWheelPoints(send, points, vet) {
  const GROUP = 'crundi-wheel';
  const pts = [];
  for (const pt of (Array.isArray(points) ? points : []).slice(0, WHEEL_VET_POINTS)) {
    const px = Math.round(Number(pt && pt[0])), py = Math.round(Number(pt && pt[1]));
    if (Number.isFinite(px) && Number.isFinite(py)) pts.push([px, py]);
  }
  if (!pts.length) return;
  try {
    const arr = await send('Runtime.evaluate', { objectGroup: GROUP, returnByValue: false, expression: `${vet.stack}(${JSON.stringify(pts)})` });
    const id = arr && arr.result && arr.result.objectId;
    if (!id) throw new Error('the page did not hand over what is at those points');
    const props = await send('Runtime.getProperties', { objectId: id, ownProperties: true });
    const items = ((props && props.result) || []).filter((p) => /^\d+$/.test(p.name) && p.value && p.value.objectId).sort((a, b) => a.name - b.name);
    // One text per element: '' for no wheel listener that could cancel, else
    // where those listeners are in the page's scripts (the same listener on
    // another element gives the same text).
    const sigs = await Promise.all(items.map(async (it) => {
      try {
        const res = await send('DOMDebugger.getEventListeners', { objectId: it.value.objectId });
        const ls = ((res && res.listeners) || []).filter((l) => /^(wheel|mousewheel|DOMMouseScroll)$/.test(l.type) && !l.passive);
        return ls.map((l) => `${l.scriptId || ''}:${l.lineNumber ?? ''}:${l.columnNumber ?? ''}`).sort().join('|');
      } catch { return ''; }
    }));
    await send('Runtime.callFunctionOn', { objectId: id, functionDeclaration: vet.mark, arguments: [{ value: sigs }], returnByValue: true });
  } finally {
    Promise.resolve().then(() => send('Runtime.releaseObjectGroup', { objectGroup: GROUP })).catch(() => { /* nothing to release */ });
  }
}

export async function runWheel({ send, state, show = null, evalPage = null, msg }) {
  let x = num(msg.x), y = num(msg.y);
  if (x == null || y == null) throw new Error('wheel needs x and y (where the pointer is)');
  const ticks = Array.isArray(msg.ticks) ? msg.ticks.slice(0, WHEEL_MAX_TICKS) : [];
  const aim = typeof msg.aim === 'string' && msg.aim && evalPage ? msg.aim : '';
  const canVet = !!(msg.vet && typeof msg.vet.stack === 'string' && typeof msg.vet.mark === 'string');
  const draw = async (p) => { if (show) { try { await show(p); } catch { /* the cursor is only a picture */ } } };
  const held = state.down ? { button: state.down, buttons: BUTTONS[state.down] } : { button: 'none', buttons: 0 };
  const moveTo = async (px, py) => {
    await draw({ x: px, y: py, pressed: !!state.down, ms: glideMs(state.x == null ? null : { x: state.x, y: state.y }, { x: px, y: py }) });
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: px, y: py, ...held });
    state.x = px; state.y = py;
  };
  let sent = 0, stopped = false, there = false, gone = false, at = null;
  let lastAt = 0, gap = 0, aimCost = 0;
  try {
    for (const t of ticks) {
      const dx = num(t && t.dx) ?? 0, dy = num(t && t.dy) ?? 0;
      if (dx || dy) {
        // Ticks are `wait` apart, and what aiming and looking take counts
        // towards that. The waiting is done BEFORE the aim, though, by about
        // what an aim takes: a point aimed at and then sent to 30 ms later
        // may by then be on another page.
        await sleep(lastAt + gap - Date.now() - aimCost);
        const aimedAt = Date.now();
        if (aim) {
          let p = null;
          for (let round = 0; round <= WHEEL_VET_ROUNDS; round++) {
            try { const v = await evalPage(`(${aim})(${x},${y}${round ? ',true' : ''})`); p = typeof v === 'string' ? JSON.parse(v) : v; } catch { p = null; }
            if (!p || !Array.isArray(p.vet) || !canVet || round === WHEEL_VET_ROUNDS) break;
            // A look that fails: the tick goes to the point this answer gave.
            try { await vetWheelPoints(send, p.vet, msg.vet); } catch { break; }
          }
          if (p && p.gone) { gone = true; break; }
          if (!p || num(p.x) == null || num(p.y) == null) { stopped = true; break; }
          if (p.at && typeof p.at === 'object') at = p.at;
          if (num(p.x) !== x || num(p.y) !== y) { x = num(p.x); y = num(p.y); there = false; }
        }
        if (!there) { await moveTo(x, y); there = true; }
        aimCost = Math.min(200, Math.round((aimCost + (Date.now() - aimedAt)) / 2));
        await sleep(lastAt + gap - Date.now());
        await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: dx, deltaY: dy, ...held });
        lastAt = Date.now();
        sent++;
      }
      gap = clamp(num(t && t.wait) ?? 0, 0, WHEEL_MAX_WAIT_MS);
    }
    if (sent) await sleep(lastAt + gap - Date.now());
  } finally {
    if (there) await draw({ x: state.x, y: state.y, pressed: !!state.down, ms: 0, end: true });
  }
  // at: where the page said the scroller was at the last aim; gone: the
  // page's scroll state was not there any more (it navigated).
  return { x, y, ticks: sent, ...(stopped ? { stopped: true } : {}), ...(gone ? { stopped: true, gone: true } : {}), ...(at ? { at } : {}) };
}

