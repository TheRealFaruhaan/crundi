// The run's changes (F199): the design system's dialog on the desktop and its bottom sheet on the phone (the shell's
// dialog sheet, fac-dlg: a head, a body that scrolls), the diff drawn as the chat draws one (cc-diff: --bg0, radius 10,
// Geist Mono 12, added lines on --ok 8%, removed on --bad 8%, the file and hunk heads in --t3). The sheet is the design
// system's own (CrundiDS.openSheet: its scrim, Esc, Back, the drag to close, focus kept inside and given back), with
// React drawing what is in it.
import { useState, useEffect, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Icon } from './icons.jsx';
import { whyNot } from './saver.js';
import { cx, IB, Alert } from './ui.jsx';

// Lines drawn at a time: a long diff shows its start and a button for the next lot.
export const DIFF_STEP = 2000;

/** A diff's lines with their kind: head (diff, index, ---, +++, @@), add, del or plain. */
export function diffLines(text) {
  const t = String(text || '').replace(/\r\n/g, '\n').replace(/\n$/, '');
  if (!t) return [];
  return t.split('\n').map((l) => {
    if (/^(diff |index |--- |\+\+\+ |@@|new file|deleted file|similarity |rename |old mode|new mode|Binary files)/.test(l)) return { k: 'head', t: l };
    if (l[0] === '+') return { k: 'add', g: '+', t: l.slice(1) };
    if (l[0] === '-') return { k: 'del', g: '−', t: l.slice(1) };
    return { k: '', g: '', t: l[0] === ' ' ? l.slice(1) : l };
  });
}

function DiffBody({ branch, load, close, titleId }) {
  const [s, setS] = useState({ loading: true });
  const [shown, setShown] = useState(DIFF_STEP);
  useEffect(() => {
    let gone = false;
    Promise.resolve().then(load).then((v) => { if (!gone) setS(v || { error: 'The diff could not be read' }); }, (e) => { if (!gone) setS({ error: whyNot(e) }); });
    return () => { gone = true; };
  }, []);
  const lines = useMemo(() => diffLines(s.text), [s.text]);
  const more = Math.min(DIFF_STEP, lines.length - shown);
  return (
    <>
      <div className="ds-sheet__grab" />
      <div className="fac-dlg__head">
        <div id={titleId} className="ds-sheet__title fac-dlg__t">The run's changes</div>
        <IB icon="x" label="Close" onClick={close} />
      </div>
      <div className="fac-dlg__body ff-diffdlg__body">
        {branch ? <p className="ds-t-desc ff-diffdlg__on"><Icon name="branch" size={14} /><span className="ds-mono">{branch}</span></p> : null}
        {s.loading ? <p className="ff-hint">Reading the diff</p>
          : s.error ? <Alert>{s.error}</Alert>
          : !lines.length ? <p className="ff-hint">No changes</p>
          : (
            <div className="cc-diff ff-diffdlg__diff ds-mono">
              <div className="cc-diff__b" tabIndex={0} aria-label="The diff">
                {lines.slice(0, shown).map((l, i) => (
                  <div key={i} className={cx('cc-dl', l.k && 'is-' + l.k)}>{l.k === 'head' ? null : <span className="cc-dl__g" aria-hidden="true">{l.g}</span>}{l.t || ' '}</div>
                ))}
              </div>
              {more > 0 ? <button type="button" className="ds-btn ds-btn--sm ds-btn--ghost cc-diff__all" onClick={() => setShown(shown + DIFF_STEP)}>Show {more} more {more === 1 ? 'line' : 'lines'}</button> : null}
            </div>
          )}
        {s.truncated ? <Alert tone="warn">The diff is long; this is the start of it</Alert> : null}
      </div>
    </>
  );
}

/** Opens the run's changes; load() gives { text, truncated } or { error }. */
export function openDiff({ branch, load }) {
  const D = (typeof window !== 'undefined' && window.CrundiDS) || null;
  const d = document.createElement('div');
  d.className = 'ds ds-sheet shl-sheet shl-sheet--dialog fac-dlg fac-dlg--wide ff-diffdlg';
  d.hidden = true;
  d.setAttribute('role', 'dialog');
  d.setAttribute('aria-modal', 'true');
  const titleId = 'ff-diff-' + Math.random().toString(36).slice(2, 8);
  d.setAttribute('aria-labelledby', titleId);
  const root = createRoot(d);
  let done = false;
  // Without the design system's script (never in Crundi's pages), the sheet shows and Esc closes it.
  const close = () => { if (D && D.closeSheet && !d.hidden) D.closeSheet(); else d.hidden = true; };
  const mo = new MutationObserver(() => {
    if (!d.hidden || done) return;
    done = true; mo.disconnect();
    setTimeout(() => { root.unmount(); d.remove(); }, 400);
  });
  mo.observe(d, { attributes: true, attributeFilter: ['hidden'] });
  if (!D) d.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  flushSync(() => root.render(<DiffBody branch={branch} load={load} close={close} titleId={titleId} />));
  document.body.appendChild(d);
  if (D && D.openSheet) D.openSheet(d);
  else { d.hidden = false; const x = d.querySelector('.ds-ib'); if (x) x.focus(); }
  return close;
}
