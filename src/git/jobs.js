/**
 * git/jobs.js — long git work (fetch, pull, push, a big rebase) as jobs a
 * client can follow and, for network work, cancel.
 *
 *   runJob({ dir, kind, title, canCancel }, fn) → the job (its `done` promise resolves to fn's result)
 *   jobOf(id)       the job as JSON, or null
 *   runningIn(dir)  the jobs still running in dir
 *   cancel(id)      cancel a job that can be cancelled; true when it was
 *   onJob(cb)       cb(job) on every start, progress and end; returns the unsubscribe
 *
 * fn gets { signal, progress(line), cancellable(yes) }: `progress` takes git's
 * progress lines (they are passed on as `line`, with `phase` and `percent` when
 * git gave them); `cancellable(false)` says the job is past the part that can be
 * stopped (a pull that has fetched and is merging). Only work on a remote can be
 * cancelled: fetch, the fetch of a pull, push, deleting a branch or a tag there,
 * pushing a tag (the caller says canCancel only when the act reaches a remote).
 *
 * In memory only: a finished job is kept 10 minutes, then forgotten.
 */

import { randomBytes } from 'node:crypto';
import { GitError } from './run.js';

const KEEP_MS = 10 * 60 * 1000;
const jobs = new Map();
const listeners = new Set();
// Every act that talks to a remote (F12): fetch, pull, push, and deleting or pushing on a remote.
// A commit and an amend too (F201): stopping one leaves no commit made, and its lock is cleared.
const CANCELLABLE = new Set(['fetch', 'pull', 'push', 'remote-branch-delete', 'branch-delete', 'tag-delete', 'tag-push', 'tag-create', 'commit', 'amend']);

const snapshot = (j) => ({
  id: j.id, dir: j.dir, kind: j.kind, title: j.title,
  state: j.state, canCancel: j.state === 'running' && j.canCancel,
  started: j.started, ended: j.ended, line: j.line, phase: j.phase, percent: j.percent,
  result: j.result === undefined ? null : j.result,
  error: j.error ? (typeof j.error.toJSON === 'function' ? j.error.toJSON() : { code: 'git', message: String(j.error.message || j.error), detail: '' }) : null,
});

function emit(j) {
  const s = snapshot(j);
  for (const cb of listeners) { try { cb(s); } catch {} }
}

/** git's progress line to its phase and percent ("Receiving objects:  45% (9/20)"). */
export function parseProgress(line) {
  const m = String(line).match(/^(?:remote:\s*)?([A-Za-z][A-Za-z ]+?):\s+(\d{1,3})%/);
  return m ? { phase: m[1].trim(), percent: Math.min(100, +m[2]) } : { phase: null, percent: null };
}

/**
 * @param {{ dir: string, kind: string, title: string, canCancel?: boolean }} o
 * @param {(ctx: { signal: AbortSignal, progress: (line: string) => void, cancellable: (yes: boolean) => void }) => Promise<any>} fn
 */
export function runJob({ dir, kind, title, canCancel = false }, fn) {
  const ctl = new AbortController();
  const j = {
    id: 'j' + randomBytes(8).toString('hex'), dir, kind, title: title || kind,
    canCancel: !!canCancel && CANCELLABLE.has(kind), state: 'running',
    started: new Date().toISOString(), ended: null, line: '', phase: null, percent: null,
    result: undefined, error: null, ctl,
  };
  jobs.set(j.id, j);
  let last = 0; let pending = null;
  const progress = (line) => {
    if (j.state !== 'running') return;
    j.line = String(line || '').slice(0, 300);
    const p = parseProgress(j.line);
    if (p.phase) { j.phase = p.phase; j.percent = p.percent; }
    // At most four updates a second go out; the last line always does.
    const now = Date.now();
    if (now - last >= 250) { last = now; emit(j); } else if (!pending) {
      pending = setTimeout(() => { pending = null; last = Date.now(); if (j.state === 'running') emit(j); }, 250 - (now - last));
      pending.unref?.();
    }
  };
  const cancellable = (yes) => { const v = !!yes && CANCELLABLE.has(kind); if (v !== j.canCancel) { j.canCancel = v; emit(j); } };
  const finish = () => {
    j.ended = new Date().toISOString();
    if (pending) { clearTimeout(pending); pending = null; }
    emit(j);
    const t = setTimeout(() => jobs.delete(j.id), KEEP_MS);
    t.unref?.();
  };
  emit(j);
  const done = Promise.resolve()
    .then(() => fn({ signal: ctl.signal, progress, cancellable }))
    .then((result) => { j.state = 'done'; j.result = result; finish(); return result; },
      (err) => {
        j.state = err?.code === 'cancelled' || ctl.signal.aborted ? 'cancelled' : 'failed';
        j.error = err instanceof GitError ? err : new GitError(ctl.signal.aborted ? 'cancelled' : 'git', '', String(err?.message || err));
        finish();
        throw j.error;
      });
  done.catch(() => {}); // a caller that does not wait still sees the error on the job
  const out = snapshot(j);
  Object.defineProperty(out, 'done', { value: done, enumerable: false });
  return out;
}

export function jobOf(id) { const j = jobs.get(id); return j ? snapshot(j) : null; }

export function runningIn(dir) { return [...jobs.values()].filter((j) => j.state === 'running' && j.dir === dir).map(snapshot); }

export function cancel(id) {
  const j = jobs.get(id);
  if (!j || j.state !== 'running' || !j.canCancel) return false;
  j.ctl.abort();
  return true;
}

export function onJob(cb) { listeners.add(cb); return () => listeners.delete(cb); }
