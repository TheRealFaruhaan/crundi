// What sits on the canvas around the drawing, in the editor and the live run
// alike (docs/build/redesign-7a.md 3.3.3): the legend at the bottom left, the
// zoom strip at the bottom right, and the canvas's own width (the legend and
// the run's card fold under 900).
import { useCallback, useRef, useState } from 'react';
import { useReactFlow, useStore } from '@xyflow/react';
import { Icon } from './icons.jsx';

/**
 * The width of an element, measured once per resize. Returns a callback ref:
 * the observer is attached when the element appears (also after a loading
 * screen) and let go when it goes, never re-made on a render.
 */
export function useWidth() {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const ro = useRef(null);
  const ref = useCallback((el) => {
    if (ro.current) { ro.current.disconnect(); ro.current = null; }
    if (!el || typeof ResizeObserver === 'undefined') return;
    ro.current = new ResizeObserver(() => { const w = Math.round(el.clientWidth), h = Math.round(el.clientHeight); setBox(prev => (prev.w === w && prev.h === h ? prev : { w, h })); });
    ro.current.observe(el);
  }, []);
  return [ref, box.w, box.h];
}

// The minimap's colours: the tokens' values (a minimap fill does not read CSS variables).
export const miniColor = (n) => n.type === 'frame' || n.type === 'dirframe' ? 'rgba(139,142,245,0.06)' : n.data?.issues?.some(i => i.level === 'error') ? '#d0736c' : n.data?.live?.dot === 'live' ? '#5fb98a' : n.data?.live?.dot === 'warn' ? '#d6a24a' : '#3a3b41';

/** React Flow's own attribution is not drawn (F31): the canvas carries no extra link. */
export const PRO = { hideAttribution: true };

/**
 * Fit to the part of the canvas nothing covers (F37, F118): the legend at the
 * bottom left and the minimap at the top right take their width off each
 * side on a wide canvas; a narrow one (folded legend, no minimap) keeps 10%.
 * `bottom`: px kept clear at the bottom too (the run's Out now card).
 */
export function fitOptions(width, extra = {}, bottom = 0) {
  const wide = showsMap(width);
  return { padding: wide ? { top: '24px', bottom: Math.max(24, bottom) + 'px', left: '216px', right: '216px' } : 0.1, maxZoom: 1, ...extra };
}

/** Under this canvas width the legend and the run's card fold to their heads, and there is no minimap. */
export const NARROW = 900;

/**
 * Whether the canvas has room for the minimap (top right) and the open legend
 * (bottom left): fitting then keeps 216 px clear on both sides, so neither
 * covers a node (F117, F119). A narrower canvas has neither.
 */
export function showsMap(width) { return width >= NARROW; }

const ITEMS = [
  { k: 'flow', words: 'Sends work' },
  { k: 'return', words: 'Returns to its manager' },
  { k: 'finish', words: 'Finish, to the parent' },
];

// The legend's open or closed state, kept on this device: closed, it is the "?" button (it never covers the drawing for good).
const LEGEND_KEY = 'crundi.factoryFlow.legend';
const legendShut = () => { try { return localStorage.getItem(LEGEND_KEY) === 'closed'; } catch { return false; } };

export function Legend({ narrow }) {
  // null: as the device left it (open on a wide canvas unless closed there; folded on a narrow one).
  const [open, setOpenState] = useState(null);
  const setOpen = (v) => { setOpenState(v); if (!narrow) { try { localStorage.setItem(LEGEND_KEY, v ? 'open' : 'closed'); } catch { /* blocked */ } } };
  const shown = open == null ? !narrow && !legendShut() : open;
  if (!shown) {
    return <button type="button" className="ff-ib ff-legend-btn" title="What the lines mean" aria-label="What the lines mean" onClick={() => setOpen(true)}><Icon name="help-circle" size={16} /></button>;
  }
  return (
    <div className="ff-legend" role="note" aria-label="Legend">
      {ITEMS.map(i => <div key={i.k} className="ff-legend-i"><span className={'ff-legend-line ' + i.k} /><span>{i.words}</span></div>)}
      <div className="ff-legend-i"><span className="ff-legend-frame" /><span>Department</span></div>
      <div className="ff-legend-i"><span className="ds-tag">max 3</span><span>Round limit</span></div>
      <button type="button" className="ff-ib ff-legend-close" title="Close" aria-label="Close the legend" onClick={() => setOpen(false)}><Icon name="x" size={14} /></button>
    </div>
  );
}

/** Zoom out, the percentage, zoom in, fit: 15% to 200%. */
export function ZoomStrip({ onFit, width = 0, bottom = 0, children = null }) {
  const rf = useReactFlow();
  const zoom = useStore(s => s.transform[2]);
  const fit = onFit || (() => rf.fitView(fitOptions(width, { duration: 300 }, bottom)));
  return (
    <div className="ff-zoom" role="group" aria-label="Zoom">
      {children}
      <button type="button" className="ff-ib" title="Zoom out" aria-label="Zoom out" onClick={() => rf.zoomOut({ duration: 150 })}><Icon name="zoom-out" size={14} /></button>
      <span className="ff-mono ff-zoom-n">{Math.round(zoom * 100)}%</span>
      <button type="button" className="ff-ib" title="Zoom in" aria-label="Zoom in" onClick={() => rf.zoomIn({ duration: 150 })}><Icon name="zoom-in" size={14} /></button>
      <button type="button" className="ff-ib" title="Fit" aria-label="Fit" onClick={fit}><Icon name="fit" size={14} /></button>
    </div>
  );
}
