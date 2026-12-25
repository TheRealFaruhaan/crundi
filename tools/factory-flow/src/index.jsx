// window.CrundiFactoryFlow: the factory editor (and, in card 7, the live
// graph), as a self-contained island. React and React Flow live only in this
// bundle; the page loads it when a factory is opened.
import { createRoot } from 'react-dom/client';
import '@xyflow/react/dist/style.css';
import './styles.css';
import { Editor, Boundary } from './Editor.jsx';
import { Viewer } from './Viewer.jsx';
import { whyNot } from './saver.js';

// workers: the owner's PCs [{ id, name, online }] for the "Runs on" fields (null: none offered).
// branches: whether the server has managers and branches (capability
// 'factory-branches'). Leave it out and the editor asks /api/handshake itself.
// onStart(factoryId): the bar's "Start a factory" (the host opens its start
// form); onRuns(factoryId): "Runs" (the host shows this factory's runs).
// Either left out, its control is not offered.
function mountEditor(el, { apiFetch, factoryId, onClose, onStart = null, onRuns = null, workers = null, branches = null }) {
  const root = createRoot(el);
  el.classList.add('ff-host', 'ds');
  let destroyed = false;
  const gate = {};
  root.render(<div className="ff-loading">Loading…</div>);
  apiFetch('/api/factories/get?id=' + encodeURIComponent(factoryId)).then(r => r.json()).then(j => {
    if (destroyed) return;
    if (!j.ok) { root.render(<div className="ff-loading">{j.error || 'Could not open this factory'}</div>); return; }
    root.render(<Editor gate={gate} apiFetch={apiFetch} factoryId={factoryId} onClose={onClose} onStart={typeof onStart === 'function' ? onStart : null} onRuns={typeof onRuns === 'function' ? onRuns : null} initial={j} workers={Array.isArray(workers) ? workers : null} branches={typeof branches === 'boolean' ? branches : null} />);
  }).catch(err => { if (!destroyed) root.render(<div className="ff-loading">Could not open this factory: {whyNot(err)}</div>); });
  return {
    destroy() { destroyed = true; root.unmount(); el.classList.remove('ff-host', 'ds'); },
    /** Before something else takes the editor's place: everything saved, or the person says to go without it. Resolves whether to go. */
    leave: () => (gate.leave ? gate.leave() : Promise.resolve(true)),
  };
}

/**
 * The live graph of a run, with its replay, and its Detail (Live | Detail).
 * subscribe(cb) -> unsubscribe: the host calls cb({ id }) when a run changes
 * (its factoryRun event). There is no poll: without events the view is
 * fetched once, and again every 60 s while the run is live (D6).
 * openChat(chatId, name) opens a person's chat.
 * chrome: false when the host draws the bar and the chip strip itself (the
 * workbench's Factory panel, crundi-factory-bench.js).
 * The handle's chatSlot(el) takes the host's chat column (the Director's
 * chat) into the view: at the right under the bar, hidden in Detail and while
 * the host hides it. commits() counts the view's renders, for the idle check
 * (scripts/test-factory-flow-idle.mjs): a still run makes none.
 */
function mountViewer(el, { apiFetch, runId, subscribe, openChat, onClose, mode, chrome = true, only = '' }) {
  const root = createRoot(el);
  el.classList.add('ff-host', 'ds');
  let commits = 0;
  const onCommit = () => { commits++; };
  const slot = { el: null, subs: new Set() };
  // A run the view cannot draw must not take the page down with it.
  const draw = (n) => root.render(<Boundary key={n} what="This run could not be drawn" onAgain={async () => { draw(n + 1); return { ok: true }; }}><Viewer apiFetch={apiFetch} runId={runId} subscribe={subscribe} openChat={openChat} onClose={onClose} mode={mode} onCommit={onCommit} chrome={chrome !== false} slot={slot} only={only} /></Boundary>);
  draw(0);
  return {
    destroy() { root.unmount(); el.classList.remove('ff-host', 'ds'); },
    commits: () => commits,
    chatSlot(node) { slot.el = node || null; for (const fn of slot.subs) fn(); },
  };
}

/**
 * The run's Detail alone (3.5; the phone's Detail in the run screen): the
 * same data as the Viewer's, without the canvas or a bar.
 */
function mountDetail(el, { apiFetch, runId, subscribe, openChat = null }) {
  return mountViewer(el, { apiFetch, runId, subscribe, openChat, only: 'detail' });
}

/* global __FF_SRC_HASH__ */
window.CrundiFactoryFlow = { mountEditor, mountViewer, mountDetail, version: 3, srcHash: __FF_SRC_HASH__ };
