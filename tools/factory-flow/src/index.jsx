// window.CrundiFactoryFlow: the factory editor (and, in card 7, the live
// graph), as a self-contained island. React and React Flow live only in this
// bundle; the page loads it when a factory is opened.
import { createRoot } from 'react-dom/client';
import '@xyflow/react/dist/style.css';
import './styles.css';
import { Editor, Boundary } from './Editor.jsx';
import { Viewer } from './Viewer.jsx';

// workers: the owner's PCs [{ id, name, online }] for the "Runs on" fields (null: none offered).
// branches: whether the server has managers and branches (capability
// 'factory-branches'). Leave it out and the editor asks /api/handshake itself.
function mountEditor(el, { apiFetch, factoryId, onClose, workers = null, branches = null }) {
  const root = createRoot(el);
  el.classList.add('ff-host');
  let destroyed = false;
  root.render(<div className="ff-loading">Loading…</div>);
  apiFetch('/api/factories/get?id=' + encodeURIComponent(factoryId)).then(r => r.json()).then(j => {
    if (destroyed) return;
    if (!j.ok) { root.render(<div className="ff-loading">{j.error || 'Could not open this factory.'}</div>); return; }
    root.render(<Editor apiFetch={apiFetch} factoryId={factoryId} onClose={onClose} initial={j} workers={Array.isArray(workers) ? workers : null} branches={typeof branches === 'boolean' ? branches : null} />);
  }).catch(err => { if (!destroyed) root.render(<div className="ff-loading">Could not open this factory: {String(err.message || err)}</div>); });
  return { destroy() { destroyed = true; root.unmount(); el.classList.remove('ff-host'); } };
}

/**
 * The live graph of a run, with its replay.
 * subscribe(cb) -> unsubscribe: the host calls cb({ id }) when a run changes
 * (its factoryRun event); without it the view polls. openChat(chatId, name)
 * opens a person's chat.
 */
function mountViewer(el, { apiFetch, runId, subscribe, openChat, onClose, mode }) {
  const root = createRoot(el);
  el.classList.add('ff-host');
  // A run the view cannot draw must not take the page down with it.
  const draw = (n) => root.render(<Boundary key={n} what="This run could not be drawn." onAgain={async () => { draw(n + 1); return { ok: true }; }}><Viewer apiFetch={apiFetch} runId={runId} subscribe={subscribe} openChat={openChat} onClose={onClose} mode={mode} /></Boundary>);
  draw(0);
  return { destroy() { root.unmount(); el.classList.remove('ff-host'); } };
}

/* global __FF_SRC_HASH__ */
window.CrundiFactoryFlow = { mountEditor, mountViewer, version: 1, srcHash: __FF_SRC_HASH__ };
