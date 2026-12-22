// One shared 1 s tick for every running timer of the flow (D10 of
// docs/build/redesign-7a.md, as the chat header's). It runs only while at
// least one shown timer belongs to something live, and only while the page is
// visible; with none it is stopped, so a still screen is never redrawn. Each
// timer redraws only its own figures (useTick in a leaf component).
import { useSyncExternalStore } from 'react';

const subs = new Set();
let timer = null;
let now = Date.now();

function hidden() { return typeof document !== 'undefined' && !!document.hidden; }

function sync() {
  const want = subs.size > 0 && !hidden();
  if (want && !timer) {
    now = Date.now();
    timer = setInterval(() => { now = Date.now(); for (const fn of [...subs]) fn(); }, 1000);
  } else if (!want && timer) {
    clearInterval(timer);
    timer = null;
  }
}

if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { now = Date.now(); sync(); for (const fn of [...subs]) fn(); });

function subscribe(fn) {
  subs.add(fn);
  sync();
  return () => { subs.delete(fn); sync(); };
}
const noop = () => () => {};
const read = () => now;

/** The tick's time while `live` (subscribed), else a still value (no subscription at all). */
export function useTick(live) {
  return useSyncExternalStore(live ? subscribe : noop, live ? read : () => 0);
}


/**
 * "4:12", "1:06:30": a duration as the mockup's mono timers, one rule on
 * every client and in every place (F194): m:ss under an hour, h:mm:ss from
 * an hour ("30:00 of 8:00:00", "1:52:10 of 8:00:00").
 */
export function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  const two = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(x)}` : `${m}:${two(x)}`;
}

/** A mono timer from `since` (ms or ISO) while live; a still figure otherwise (`until` or nothing). */
export function Timer({ since, live = true, until = 0, className = 'ff-timer' }) {
  const t0 = typeof since === 'number' ? since : Date.parse(since || '');
  const on = live && Number.isFinite(t0);
  const t = useTick(on);
  if (!Number.isFinite(t0)) return null;
  const end = on ? t : (typeof until === 'number' ? until : Date.parse(until || '')) || 0;
  if (!end) return null;
  return <span className={className}>{clock(end - t0)}</span>;
}

/**
 * A run's time, one figure everywhere (F4, F29): the server's figures
 * (elapsedMs, and since while its clock runs; paused time is left out), so
 * a stopped run's clock stands at its end. Without the view (an older
 * server): from its start to its last change.
 */
export function runFigures(run) {
  const f = run && run.view && run.view.figures;
  if (f && Number.isFinite(f.elapsedMs)) return { since: f.since || 0, elapsedMs: f.elapsedMs, maxMs: (f.maxMinutes || 0) * 60000 };
  const a = Date.parse((run && run.createdAt) || ''), b = Date.parse((run && run.updatedAt) || '');
  const caps = run && run.caps;
  return { since: Number.isFinite(a) ? a : 0, elapsedMs: Number.isFinite(a) && Number.isFinite(b) ? b - a : 0, maxMs: caps ? caps.maxMinutes * 60000 : 0, old: true };
}

export function RunClock({ run, going, className = 'ff-timer' }) {
  const x = runFigures(run);
  if (going && x.since) return <Timer since={x.since} live className={className} />;
  return <span className={className}>{clock(x.elapsedMs)}</span>;
}
