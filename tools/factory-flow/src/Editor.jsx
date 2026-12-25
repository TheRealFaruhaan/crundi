import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback, Component } from 'react';
import { createPortal } from 'react-dom';
import { ReactFlow, ReactFlowProvider, Background, MiniMap, useReactFlow } from '@xyflow/react';
import { validateFactory, normalizeFactory, genId, MANAGER_ID, flowGraph, reachable, layoutFactory } from '../../../src/factory-model.js';
import { toFlow, AGENTS, isFixed, isManagerNode, isBranchEdge, departments, cannotUnmanage, cannotDeleteNode, reopenFactory, allowedDeletion, finishTargets, loadClosed, saveClosed, allDepartments, freeSpot, connected } from './convert.js';
import { nodeTypes, edgeTypes, Markers } from './nodes.jsx';
import { Legend, ZoomStrip, useWidth, NARROW, miniColor, PRO, fitOptions, showsMap } from './canvas.jsx';
import { Icon } from './icons.jsx';
import { NodeInspector, EdgeInspector, FactorySettings } from './Inspector.jsx';
import { PersonPanel, IssuesPanel, LeftColumn, DRAG_TYPE, newEmployee, personaItems, addBranch, modelWindow, modelLabel } from './Panel.jsx';
import { ReadView } from './ReadView.jsx';
import { DryRun } from './DryRun.jsx';
import { Held } from './held.jsx';
import { hhmm } from './live.js';
import { saver, leaveQuestion, notWithout, whyNot } from './saver.js';
import { cx, Btn, IB, Seg, Crumbs, IssuesPill, Alert, useMenu, usePhone, ask } from './ui.jsx';

const clone = (o) => JSON.parse(JSON.stringify(o));
const HISTORY_MAX = 100;
const SAVE_DELAY = 1200;

function newNode(kind, position) {
  const [type, arg] = kind.split(':');
  const base = { id: genId('n_'), type, label: '', position };
  if (type === 'employee') return { ...base, employeeId: arg || '' };
  // A manager's own node (dragged in from the people list).
  if (type === 'manager') return { ...base, employeeId: arg || '' };
  if (type === 'decision') {
    const opts = arg === 'yesno' ? [] : [{ id: genId('o_'), label: 'Option 1' }, { id: genId('o_'), label: 'Option 2' }];
    return { ...base, decision: { kind: arg, question: '', options: opts, answeredBy: null } };
  }
  if (type === 'join') return { ...base, join: { forkId: '' } };
  if (type === 'ask') return { ...base, ask: { prompt: '', replies: [{ id: genId('o_'), label: 'Go ahead' }, { id: genId('o_'), label: 'Stop' }] } };
  if (type === 'wait') return { ...base, wait: { kind: 'command', minutes: 10, at: '09:00', command: '', every: 60, timeout: 60, what: '' } };
  return base;
}


function Inner({ apiFetch, factoryId, onClose, onStart = null, onRuns = null, initial, workers = null, branches = null, gate = null }) {
  const rf = useReactFlow();
  const phone = usePhone();
  const [f, setF] = useState(initial.factory);
  const [version, setVersion] = useState(initial.factory.version);
  const [save, setSave] = useState('saved');
  // When the server last stored it (the factory's updatedAt), not when the editor opened.
  const stamp = (x) => { const t = Date.parse((x && x.updatedAt) || ''); return Number.isFinite(t) ? t : Date.now(); };
  const [savedAt, setSavedAt] = useState(() => stamp(initial.factory));
  const [saveWhy, setSaveWhy] = useState('');   // the server's own words when it refuses a save
  const [notice, setNotice] = useState('');     // why something the person just tried was not done (a node that cannot be deleted)
  // Whether the draft as it stands was drawn: a draft the editor could not
  // draw (it threw) is never saved when the editor goes away.
  const drawn = useRef(true);
  drawn.current = false;
  useLayoutEffect(() => { drawn.current = true; });
  // What the side panel shows: the selection (a node, an edge, a person:
  // { kind: 'person', id, nodeId? }), else side: 'issues', 'dry', or the
  // factory's settings. On the phone: the read view until "Edit the flow",
  // then the canvas with its bottom tabs (tab: the sheet open).
  const [selection, setSelection] = useState(null);
  const [side, setSide] = useState('');
  const [tab, setTab] = useState(null);
  const [editing, setEditing] = useState(false);
  // The server's tree of the definition (GET /api/factories/get `tree`): the
  // phone's read view draws its rows as they come, as Android does (F24); it
  // is fetched again after a save while the read view is shown. An older
  // server sends none: the bundle's own tree then.
  const [srvTree, setSrvTree] = useState(() => ({ v: initial.factory.version, rows: Array.isArray(initial.tree) ? initial.tree : null }));
  const [addTo, setAddTo] = useState(null);       // a step waiting for a new person
  const [caps, setCaps] = useState(null);
  const [runs, setRuns] = useState(null);
  const [menuEl, openMenu] = useMenu();
  const [skills, setSkills] = useState([]);
  // The machine's secrets, by name (never values), when the server can
  // pre-authorise them for a run (capability 'factory-secrets'). null: hidden.
  const [secretList, setSecretList] = useState(null);
  // Managers and branches (capability 'factory-branches'): offered unless the
  // server says it has none of it (an older server would drop them on save).
  const [canBranch, setCanBranch] = useState(branches == null ? true : !!branches);
  // A manager's Finish may lead on into its parent's branch (capability
  // 'factory-finish-onward'); an older server keeps today's rule: its parent only.
  const [onward, setOnward] = useState(false);
  // Departments drawn closed, kept per factory on this device; Open all / Close all.
  const [closed, setClosed] = useState(() => loadClosed(factoryId));
  const closedRef = useRef(closed); closedRef.current = closed;
  const setClosedKept = useCallback((next) => { setClosed(next); saveClosed(factoryId, next); }, [factoryId]);
  const toggleDept = useCallback((id) => { const next = new Set(closedRef.current); if (next.has(id)) next.delete(id); else next.add(id); setClosedKept(next); }, [setClosedKept]);
  // While a Finish is dragged: where it may go (lit) and the rest (dim).
  const [finishDrag, setFinishDrag] = useState(null);
  const [canvasRef, canvasW] = useWidth();
  // The canvas's width for a fit, before it is first measured: the window less the two columns.
  const canvasWidth = () => canvasW || (wrap.current && wrap.current.clientWidth) || Math.max(0, (typeof window !== 'undefined' ? window.innerWidth : 0) - 588);
  const canvasEl = useCallback((el) => { wrap.current = el; canvasRef(el); }, [canvasRef]);
  const [run, setRun] = useState(null);
  const [toast, setToast] = useState('');
  // Measured node sizes. React Flow reports them as 'dimensions' changes; in
  // controlled mode they must be handed back or the minimap, fitView and the
  // layout never learn how big a node is.
  const [sizes, setSizes] = useState({});
  const past = useRef([]), future = useRef([]);
  const last = useRef({ key: '', at: 0 });
  const dragStart = useRef(null);
  const saveTimer = useRef(null);
  const wrap = useRef(null);
  const sheetRef = useRef(null);   // the phone's tab sheet (its height for the Dry run's fit, F204)
  const [, force] = useState(0);

  useEffect(() => {
    apiFetch('/api/skills').then(r => r.json()).then(j => setSkills((j.skills || []).map(s => ({ name: s.name, description: s.description || '', scope: s.scope })))).catch(() => {});
    apiFetch('/api/handshake').then(r => r.json()).then(hs => {
      const caps = (hs && hs.server && hs.server.capabilities) || null;
      setCaps(Array.isArray(caps) ? caps : []);
      if (branches == null && Array.isArray(caps)) setCanBranch(caps.includes('factory-branches'));
      setOnward(Array.isArray(caps) && caps.includes('factory-finish-onward'));
      if (!(caps || []).includes('factory-secrets')) return;
      return apiFetch('/api/secrets').then(r => r.json()).then(j => { if (j && j.ok) setSecretList((j.secrets || []).map(x => ({ id: x.id, name: x.name, description: x.description || '' }))); });
    }).catch(() => {});
    apiFetch('/api/factory-runs').then(r => r.json()).then(j => { if (j && j.ok) setRuns((j.runs || []).filter(r => r.factoryId === factoryId).length); }).catch(() => {});
  }, []);
  const globalSkills = useMemo(() => new Set(skills.filter(s => s.scope === 'global' || s.scope === 'synced').map(s => s.name)), [skills]);
  const uniqueSkills = useMemo(() => { const m = new Map(); for (const s of skills) if (!m.has(s.name)) m.set(s.name, s); return [...m.values()]; }, [skills]);
  // The models' windows (GET /api/factories/get modelWindows): Auto-compact past a model's window is a warning, as on the server.
  const models = useMemo(() => {
    const w = initial.modelWindows;
    if (!w || typeof w !== 'object' || !Object.keys(w).length) return null;
    return { windowOf: (m) => modelWindow(w, m), nameOf: (m) => modelLabel(m) };
  }, [initial.modelWindows]);
  const validation = useMemo(() => validateFactory(f, { skills: skills.length ? globalSkills : null, knownWorkers: workers, models }), [f, globalSkills, skills.length, workers, models]);

  // ─── Saving: one at a time (saver.js) ───
  const fRef = useRef(f); fRef.current = f;
  const saves = useRef(null);
  if (!saves.current) {
    saves.current = saver({
      version: initial.factory.version,
      send: (baseVersion) => apiFetch('/api/factories', { method: 'POST', body: JSON.stringify({ action: 'save', id: factoryId, definition: fRef.current, baseVersion }) }).then(r => r.json()),
      told: (state, more) => {
        if (more.factory) { setVersion(more.factory.version); setSavedAt(stamp(more.factory)); setSaveWhy(''); }
        if (more.why) setSaveWhy(more.why); else if (state === 'error') setSaveWhy('');
        setSave(state);
      },
    });
  }
  const doSave = useCallback((forced = false) => { clearTimeout(saveTimer.current); return saves.current.save(forced === true); }, []);

  // ─── Changes, undo, redo ───
  const mutate = useCallback((fn, key = '') => {
    if (run) return;
    setNotice('');
    setF(prev => {
      const now = Date.now();
      const coalesce = key && last.current.key === key && now - last.current.at < 1500;
      last.current = { key, at: now };
      if (!coalesce) { past.current.push(prev); if (past.current.length > HISTORY_MAX) past.current.shift(); future.current = []; }
      const next = clone(prev);
      fn(next);
      return next;
    });
    saves.current.touch();
  }, [run]);
  const undo = () => { if (!past.current.length || run) return; setF(cur => { future.current.push(cur); return past.current.pop(); }); last.current = { key: '', at: 0 }; saves.current.touch(); force(x => x + 1); };
  const redo = () => { if (!future.current.length || run) return; setF(cur => { past.current.push(cur); return future.current.pop(); }); last.current = { key: '', at: 0 }; saves.current.touch(); force(x => x + 1); };

  // ─── When it saves ───
  useEffect(() => {
    if (!saves.current.dirty || saves.current.state === 'conflict') return;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(doSave, SAVE_DELAY);
  }, [f, doSave]);
  useEffect(() => () => { clearTimeout(saveTimer.current); if (saves.current.dirty && drawn.current) doSave(); }, []);
  // After a conflict: the server's own factory. Until then the words, and Reload, stay whatever is typed.
  const reload = async () => {
    let j;
    try { j = await apiFetch('/api/factories/get?id=' + encodeURIComponent(factoryId)).then(r => r.json()); } catch (err) { j = { error: whyNot(err) }; }
    if (!j.ok) { flash('Could not reload it: ' + (j.error || 'the server gave no reason')); return; }
    setSrvTree({ v: j.factory.version, rows: Array.isArray(j.tree) ? j.tree : null }); setF(j.factory); setVersion(j.factory.version); setSavedAt(stamp(j.factory)); past.current = []; future.current = []; saves.current.reset(j.factory.version);
  };

  // ─── Keyboard ───
  useEffect(() => {
    const onKey = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if (e.key.toLowerCase() === 's') { e.preventDefault(); doSave(); return; }
      if (typing) return;
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ─── Canvas ───
  // A person picked in the Team is ringed on the canvas at their manager's node.
  const flowSel = selection && selection.kind === 'person' ? (selection.nodeId ? { kind: 'node', id: selection.nodeId } : null) : selection;
  const routes = useRef(null);   // the lines of the last drawing, for one made while a step is dragged
  const flow = useMemo(() => {
    const out = toFlow(f, { validation, selection: flowSel, run, readOnly: !!run, sizes, closed, finishDrag, onToggle: toggleDept, draft: dragStart.current ? routes.current : null });
    routes.current = out.routes;
    for (const n of out.nodes) if (sizes[n.id] && n.type !== 'frame' && n.type !== 'dirframe' && n.type !== 'dept') n.measured = sizes[n.id];
    return out;
  }, [f, validation, flowSel && flowSel.kind, flowSel && flowSel.id, run, sizes, closed, finishDrag, toggleDept]);
  const select = (s) => { setSelection(s); setSide(''); if (phone && s) setTab('edit'); };

  const onNodesChange = useCallback((changes) => {
    const moves = changes.filter(c => c.type === 'position' && c.position);
    const removes = changes.filter(c => c.type === 'remove').map(c => c.id);
    // A closed department's box is not its manager's node: its size is not kept as the node's.
    const dims = changes.filter(c => c.type === 'dimensions' && c.dimensions && !String(c.id).startsWith('frame:') && !closedRef.current.has(c.id));
    if (dims.length) setSizes(prev => { const next = { ...prev }; for (const c of dims) next[c.id] = { width: c.dimensions.width, height: c.dimensions.height }; return next; });
    if (moves.length) {
      const dragging = moves.some(c => c.dragging);
      if (dragging && !dragStart.current) dragStart.current = fRef.current;
      setF(prev => {
        const next = clone(prev);
        for (const c of moves) { const n = next.nodes.find(x => x.id === c.id); if (n) n.position = { x: Math.round(c.position.x), y: Math.round(c.position.y) }; }
        return next;
      });
      if (!dragging && dragStart.current) {
        past.current.push(dragStart.current); future.current = []; dragStart.current = null;
        saves.current.touch();
      }
    }
    if (removes.length) {
      // A manager's node stays while its department holds branches or steps
      // (every door: the Delete key, the inspector's button), with the reason.
      const why = removes.map(id => cannotDeleteNode(fRef.current, id)).filter(Boolean);
      const blocked = new Set(removes.filter(id => cannotDeleteNode(fRef.current, id)));
      if (blocked.size === removes.length) { setNotice(why[0]); return; }
      mutate(d => {
        const gone = new Set(removes.filter(id => { const n = d.nodes.find(x => x.id === id); return n && !isFixed(n) && !blocked.has(id); }));
        d.nodes = d.nodes.filter(n => !gone.has(n.id));
        d.edges = d.edges.filter(e => !gone.has(e.source) && !gone.has(e.target));
        for (const n of d.nodes) if (n.type === 'join' && gone.has(n.join.forkId)) n.join.forkId = '';
      }, delKey.current);
      setSelection(null);
      if (why.length) setNotice(why[0]);
    }
  }, [mutate]);
  // The Delete key asks for the selected nodes and every connection on
  // them. A node that may not go (a manager whose department still holds
  // branches or steps) keeps its connections too; the reason is shown.
  // One press of Delete is one undo entry: React Flow then sends the
  // connections and the node as two changes, and both carry this press's key
  // (so one Ctrl+Z gives the step back with its connections).
  const delKey = useRef('');
  const onBeforeDelete = useCallback(async ({ nodes: ns, edges: es }) => {
    delKey.current = 'delete:' + Date.now();
    setTimeout(() => { delKey.current = ''; }, 400);
    const a = allowedDeletion(fRef.current, ns.map(n => n.id), es.map(e => e.id), es.filter(e => e.selected).map(e => e.id));
    if (a.why) setNotice(a.why);
    return { nodes: ns.filter(n => a.nodes.includes(n.id)), edges: es.filter(e => a.edges.includes(e.id)) };
  }, []);
  const onEdgesChange = useCallback((changes) => {
    const removes = changes.filter(c => c.type === 'remove').map(c => c.id);
    if (!removes.length) return;
    mutate(d => { d.edges = d.edges.filter(e => !removes.includes(e.id) || e.sourceHandle === 'finish'); }, delKey.current);
    setSelection(null);
  }, [mutate]);

  const onwardRef = useRef(onward); onwardRef.current = onward;
  const isValidConnection = useCallback((c) => {
    const s = fRef.current.nodes.find(n => n.id === c.source), t = fRef.current.nodes.find(n => n.id === c.target);
    if (!s || !t || c.source === c.target) return false;
    if (c.sourceHandle === 'note') return c.targetHandle === 'notein' && AGENTS.has(s.type) && AGENTS.has(t.type);
    if (c.targetHandle !== 'in' || t.type === 'start') return false;
    // The Director's Finish ends the run; a manager's goes back to its own
    // manager, or on into that manager's branch when the server can run it.
    if (c.sourceHandle === 'finish') return finishTargets(fRef.current, s.id, { onward: onwardRef.current }).has(t.id);
    if (t.type === 'end') return false;
    return true;
  }, []);
  const onConnect = useCallback((c) => {
    if (!isValidConnection(c)) return;
    // Drawn again to where it already leads: no edit, so its round limit and its note's rule and words stay.
    if (connected(fRef.current, c)) return;
    let limited = false;
    mutate(d => {
      if (c.sourceHandle === 'note') {
        d.edges.push({ id: genId('e_'), kind: 'note', source: c.source, sourceHandle: 'note', target: c.target, requireNote: false, noteLabel: '', maxRounds: 0 });
        return;
      }
      d.edges = d.edges.filter(e => !(e.kind === 'flow' && e.source === c.source && e.sourceHandle === c.sourceHandle));
      // An edge that closes a loop gets a round limit straight away: a loop
      // without one cannot run, and 3 is a sensible start.
      // A branch is not such a loop: its manager decides each round, so the
      // way out of a manager node into a branch needs no limit.
      const fresh = { kind: 'flow', source: c.source, sourceHandle: c.sourceHandle };
      const g = flowGraph(d, { exclude: e => isBranchEdge(d, e) });
      const closesLoop = !isBranchEdge(d, fresh) && reachable(g, [c.target]).has(c.source);
      limited = closesLoop;
      d.edges.push({ id: genId('e_'), kind: 'flow', source: c.source, sourceHandle: c.sourceHandle, target: c.target, requireNote: false, noteLabel: '', maxRounds: closesLoop ? 3 : 0 });
    });
    if (limited) flash('That closes a loop, so it got a round limit of 3. Change it on the connection.');
  }, [mutate, isValidConnection]);

  const flash = (t) => { setToast(t); setTimeout(() => setToast(x => x === t ? '' : x), 4000); };

  const addAt = useCallback((kind, position) => {
    const pos = position || (() => {
      const r = wrap.current?.getBoundingClientRect();
      return rf.screenToFlowPosition({ x: (r?.left || 0) + (r?.width || 600) / 2, y: (r?.top || 0) + (r?.height || 400) / 2 });
    })();
    const snapped = { x: Math.round(pos.x / 16) * 16, y: Math.round(pos.y / 16) * 16 };
    const n = newNode(kind, snapped);
    mutate(d => {
      n.position = freeSpot(d.nodes, snapped);
      d.nodes.push(n);
      if (kind === 'decision:many') d.nodes.push({ ...newNode('join', freeSpot(d.nodes, { x: n.position.x, y: n.position.y + 240 })), label: 'Join', join: { forkId: n.id } });
    });
    setSelection({ kind: 'node', id: n.id }); setSide('');
    setTab(phone ? 'edit' : null);
  }, [mutate, rf, phone]);

  const onDrop = useCallback((e) => {
    const kind = e.dataTransfer.getData(DRAG_TYPE);
    if (!kind) return;
    e.preventDefault();
    addAt(kind, rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }));
  }, [addAt, rf]);

  // Tidy (3.3.3): the server's own layout (layoutFactory), with the server's
  // node sizes (never the widths measured here), always for the open sizes
  // whatever is closed now, so the web's positions are exactly the server's
  // and Android's (F23, decision 16) and opening or closing a department never
  // stacks steps: departments compact, returns inside their frames, the
  // Director's branches stacked beside it; without managers, top to bottom.
  const layout = () => {
    const at = new Map(layoutFactory(f).nodes.map(n => [n.id, n.position]));
    mutate(d => { for (const n of d.nodes) { const p = at.get(n.id); if (p) n.position = { x: p.x, y: p.y }; } });
    setTimeout(() => rf.fitView(fitOptions(canvasWidth(), { duration: 300 })), 50);
  };

  const pickIssue = (it) => {
    if (phone) setTab(it.employeeId || it.nodeId || (it.nodeIds || [])[0] || it.edgeId ? 'edit' : tab);
    if (it.employeeId) { personSel(it.employeeId); return; }
    const id = it.nodeId || (it.nodeIds || [])[0];
    if (id) {
      setSelection({ kind: 'node', id }); setSide('');
      if (phone) setEditing(true);
      const n = rf.getNode(id);
      if (n) rf.setCenter(n.position.x + (n.measured?.width || 200) / 2, n.position.y + 40, { zoom: Math.max(rf.getZoom(), 0.9), duration: 300 });
      return;
    }
    if (it.edgeId) { setSelection({ kind: 'edge', id: it.edgeId }); setSide(''); }
  };

  // A person, picked from the Team, an issue or "Reports to": a manager with
  // their node, so the canvas rings it.
  const personSel = (id) => {
    const r = f.roster.find(x => x.id === id);
    const node = id === MANAGER_ID ? f.nodes.find(n => n.type === 'manager' && !n.employeeId) : r && r.role === 'manager' ? f.nodes.find(n => isManagerNode(n) && n.employeeId === id) : null;
    setSelection({ kind: 'person', id, nodeId: node ? node.id : '' }); setSide('');
  };

  const addPerson = (tpl, toStep = addTo) => {
    const e = newEmployee(tpl, f, uniqueSkills.length ? uniqueSkills : null);
    mutate(d => {
      d.roster.push(e);
      if (toStep) { const n = d.nodes.find(x => x.id === toStep); if (n && !n.employeeId) n.employeeId = e.id; }
    });
    setAddTo(null);
    setSelection({ kind: 'person', id: e.id, nodeId: '' }); setSide('');
  };

  const removeEmployee = async (id) => {
    const theirs = (n) => n.employeeId === id && (n.type === 'employee' || n.type === 'manager');
    const steps = f.nodes.filter(theirs).length;
    const r = f.roster.find(x => x.id === id);
    // A manager whose department still holds branches or steps stays, as with its switch.
    const why = cannotUnmanage(f, id);
    if (why) { await ask({ title: `${r?.name || 'This person'} runs a department and cannot be removed yet`, body: why, ok: true }); return; }
    if (!(await ask({ title: `Remove ${r?.name || 'this person'} from the team?`, body: steps ? `Their ${steps} ${steps === 1 ? 'step goes' : 'steps go'} from the flow too` : '', yes: 'Remove', danger: true }))) return;
    mutate(d => {
      const gone = new Set(d.nodes.filter(theirs).map(n => n.id));
      d.nodes = d.nodes.filter(n => !gone.has(n.id));
      d.edges = d.edges.filter(e => !gone.has(e.source) && !gone.has(e.target));
      d.roster = d.roster.filter(x => x.id !== id);
      for (const n of d.nodes) if (n.type === 'decision' && n.decision.answeredBy === id) n.decision.answeredBy = null;
    });
    setSelection(null);
  };

  // ─── The side panel ───
  const selNode = selection?.kind === 'node' ? f.nodes.find(n => n.id === selection.id) : null;
  const selEdge = selection?.kind === 'edge' ? f.edges.find(e => e.id === selection.id) : null;
  // A manager's node and the Director's are a person: their panel is the person's.
  const personId = selection?.kind === 'person' ? selection.id : selNode && selNode.type === 'manager' ? (selNode.employeeId || MANAGER_ID) : '';
  const closePanel = () => { setSelection(null); setSide(''); if (phone) setTab(null); };
  const panelCtx = {
    mutate, skills: uniqueSkills, workers, canBranch, onward, caps,
    sizes: initial.autocompactSizes, windows: initial.modelWindows || {},
    issuesByEmployee: flow.issues.employees, nodeIssues: flow.issues.nodes,
    select: (s) => { if (s.kind === 'person') personSel(s.id); else select(s); },
    onRemove: removeEmployee, onClose: closePanel, flash,
  };
  const openRoster = (id, nodeId, el) => {
    if (id === 'new') { setAddTo(nodeId); openMenu(el || document.activeElement, { title: 'Add a person', desc: 'They do this step. Templates are starting points: change the persona however you like.', items: personaItems(), onPick: it => addPerson(it.id || null, nodeId) }); return; }
    personSel(id);
  };
  const dry = <DryRun f={normalizeFactory(f)} run={run} setRun={setRun} valid={validation.ok} onClose={closePanel} />;
  // What is selected, its fields held while a dry run is on (held.jsx); always in the same place, so starting or ending one draws no field anew.
  const panel = () => {
    if (side === 'issues') return <IssuesPanel validation={validation} onPick={pickIssue} onClose={closePanel} />;
    if (side === 'dry') return dry;
    return <Held held={!!run}>{fields()}</Held>;
  };
  const fields = () => {
    if (personId && f.roster.some(r => r.id === personId)) return <PersonPanel key={personId} f={f} rosterId={personId} ctx={panelCtx} />;
    if (selNode) return <NodeInspector f={f} node={selNode} issues={flow.issues.nodes.get(selNode.id) || []} skills={uniqueSkills} mutate={mutate} workers={workers} canBranch={canBranch} onClose={closePanel} flash={flash}
      remove={() => onNodesChange([{ type: 'remove', id: selNode.id }])} openRoster={openRoster} />;
    if (selEdge) return <EdgeInspector f={f} edge={selEdge} issues={flow.issues.edges.get(selEdge.id) || []} mutate={mutate} onClose={closePanel} flash={flash} remove={() => onEdgesChange([{ type: 'remove', id: selEdge.id }])} />;
    return <FactorySettings f={f} mutate={mutate} skills={uniqueSkills} secretList={secretList} onClose={null} flash={flash} />;
  };
  const left = (
    <LeftColumn f={f} selNode={selNode} selPerson={personId} canBranch={canBranch} dry={!!run} errorsByEmployee={flow.issues.employees}
      onAdd={(k) => addAt(k)} onPerson={(id) => { personSel(id); if (phone) setTab('edit'); }} onAddPerson={(tpl) => { addPerson(tpl, null); if (phone) setTab('edit'); }}
      onBranch={() => { if (selNode) mutate(d => addBranch(d, selNode.id)); }}
      onNote={(target) => { if (selNode) onConnect({ source: selNode.id, sourceHandle: 'note', target, targetHandle: 'notein' }); }} />
  );

  // ─── The bar's actions ───
  const openAll = () => setClosedKept(new Set());
  const closeAll = () => setClosedKept(allDepartments(f));
  const hasDepts = useMemo(() => departments(f).size > 0, [f]);
  const fit = () => rf.fitView(fitOptions(canvasWidth(), { duration: 300 }));
  const settled = async (did) => {
    clearTimeout(saveTimer.current);
    if (await saves.current.settle()) return true;
    flash(notWithout(did, saves.current));
    return false;
  };
  // What the server copies or gives out is what it has: these go on once it has this, as Start does.
  const exportIt = async () => {
    if (!(await settled('Not exported'))) return;
    try {
      const j = await apiFetch('/api/factories/export?id=' + encodeURIComponent(factoryId)).then(r => r.json());
      if (!j.ok) { flash(j.error || 'Could not export it'); return; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(j.data, null, 2)], { type: 'application/json' }));
      a.download = (f.name || 'factory').replace(/[^a-z0-9-]+/gi, '-').toLowerCase() + '.factory.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (err) { flash('Could not export it: ' + whyNot(err)); }
  };
  const duplicate = async () => {
    if (!(await settled('Not copied'))) return;
    try {
      const j = await apiFetch('/api/factories', { method: 'POST', body: JSON.stringify({ action: 'duplicate', id: factoryId }) }).then(r => r.json());
      flash(j.ok ? 'Copied as "' + (j.factory && j.factory.name || 'a copy') + '". It is in the Factories list.' : (j.error || 'Could not copy it'));
    } catch (err) { flash('Could not copy it: ' + whyNot(err)); }
  };
  const remove = async () => {
    if (!(await ask({ title: 'Delete "' + (f.name || 'Untitled factory') + '"?', body: 'Runs that already started keep their own copy', yes: 'Delete', danger: true }))) return;
    try {
      const j = await apiFetch('/api/factories', { method: 'POST', body: JSON.stringify({ action: 'delete', id: factoryId }) }).then(r => r.json());
      if (!j.ok) { flash(j.error || 'Could not delete it'); return; }
      saves.current.drop(); clearTimeout(saveTimer.current);
      if (onClose) onClose();
    } catch (err) { flash('Could not delete it: ' + whyNot(err)); }
  };
  // A run starts from what the server has: not before it has this.
  const start = async () => {
    if (onStart && await settled('Not started')) onStart(factoryId);
  };
  // Out of the editor (Back, Runs): once everything is saved. It could not be: why, and Stay or go without it.
  const leaving = useRef(false);
  const leave = async (to) => {
    if (leaving.current) return false;
    leaving.current = true;
    clearTimeout(saveTimer.current);
    const s = saves.current;
    const go = (await s.settle()) || await ask(leaveQuestion(fRef.current.name || '', s));
    leaving.current = false;
    if (go) { s.drop(); if (to) to(); }
    return !!go;
  };
  // The host asks the same before it opens something else in the editor's place (a run opened from elsewhere).
  if (gate) gate.leave = leave;
  const back = () => leave(() => { if (onClose) onClose(); });
  const moreMenu = (el, phoneRead = false) => openMenu(el, {
    title: f.name || 'Untitled factory', label: 'More',
    items: [
      ...(phoneRead ? [{ id: 'edit', title: 'Edit the flow', icon: 'pencil' }, ...(onStart ? [{ id: 'start', title: 'Start a factory', icon: 'play', disabled: !validation.ok, desc: validation.ok ? '' : 'Fix the problems first' }] : [])] : [
        { id: 'tidy', title: 'Tidy the layout', icon: 'layout', disabled: !!run, desc: run ? 'End the dry run first' : '' },
        { id: 'fit', title: 'Fit to screen', icon: 'fit' },
      ]),
      { id: 'settings', title: 'Settings', icon: 'settings' },
      ...(phoneRead ? [] : [{ id: 'dry', title: 'Dry run', icon: 'flask' }]),
      { sep: true },
      { id: 'export', title: 'Export', icon: 'download' },
      { id: 'dup', title: 'Duplicate', icon: 'copy' },
      { id: 'del', title: 'Delete', icon: 'trash', danger: true },
    ],
    onPick: (it) => ({ edit: () => setEditing(true), start, tidy: layout, fit, settings: () => { setSelection(null); setSide('settings'); if (phone) setTab('edit'); }, dry: () => { setSelection(null); if (phone) setTab('dry'); else setSide('dry'); }, export: exportIt, dup: duplicate, del: remove }[it.id] || (() => {}))(),
  });
  const saveWords = { saved: <>Saved <span className="ds-mono">{hhmm(savedAt)}</span></>, saving: 'Saving…', dirty: 'Unsaved', conflict: 'Changed elsewhere', error: 'Not saved' }[save];
  const saveState = (
    <span className={cx('ff-save', 'ff-save--' + save)} title={save === 'error' && saveWhy ? saveWhy : validation.ok ? '' : 'Saved as a draft: fix the problems to run it'}>
      {saveWords}{validation.ok ? '' : ' · draft'}
      {save === 'conflict' && <Btn sm onClick={reload}>Reload</Btn>}
      {save === 'error' && <Btn sm onClick={() => doSave(true)}>Retry</Btn>}
    </span>
  );
  const errs = validation.errors.length, warns = validation.warnings.length;
  const toggleIssues = () => { if (phone) { setTab(tab === 'issues' ? null : 'issues'); return; } setSelection(null); setSide(side === 'issues' ? '' : 'issues'); };

  const alerts = (
    <>
      {/* Under the bar, on a line of their own: the server's reason for a refused save, and why a change was not made. */}
      {save === 'error' && saveWhy && <Alert className="ff-barline">{saveWhy}</Alert>}
      {notice && <Alert tone="warn" className="ff-barline" onClose={() => setNotice('')}>{notice}</Alert>}
    </>
  );

  const readShown = phone && !editing;
  useEffect(() => {
    if (!readShown || save !== 'saved' || srvTree.v === version || !Array.isArray(initial.tree)) return undefined;
    let gone = false;
    apiFetch('/api/factories/get?id=' + encodeURIComponent(factoryId)).then(r => r.json()).then(j => {
      if (gone) return;
      setSrvTree({ v: version, rows: j && j.ok && j.factory && j.factory.version === version && Array.isArray(j.tree) ? j.tree : null });
    }).catch(() => { if (!gone) setSrvTree({ v: version, rows: null }); });
    return () => { gone = true; };
  }, [readShown, save, version, srvTree.v]);

  // The phone's sheets close on Esc (F39): the canvas editor's tab sheet here, the read view's PhoneSheet itself.
  useEffect(() => {
    if (!phone || !editing || !tab) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); setTab(null); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phone, editing, tab]);

  // The phone's Dry run (F204): the graph is fitted in the room above its sheet, so whoever holds a step shows;
  // again only when the sheet's height changes (a ResizeObserver, nothing on a clock), and in full when it closes.
  const dryFitOn = phone && editing && tab === 'dry';
  useEffect(() => {
    if (!dryFitOn) return undefined;
    const el = sheetRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    let h = -1, t = 0;
    const refit = () => {
      const nh = Math.round(el.getBoundingClientRect().height);
      if (nh === h) return;
      h = nh; clearTimeout(t);
      t = setTimeout(() => { try { rf.fitView({ padding: { top: '40px', left: '16px', right: '16px', bottom: (nh + 16) + 'px' }, maxZoom: 1, duration: 200 }); } catch { /* not measured yet */ } }, 60);
    };
    const ro = new ResizeObserver(refit);
    ro.observe(el); refit();
    return () => { ro.disconnect(); clearTimeout(t); try { rf.fitView(fitOptions(canvasWidth(), { duration: 200 })); } catch { /* gone */ } };
  }, [dryFitOn, rf]);

  // ─── The phone: the read view first (O1) ───
  if (phone && !editing) {
    return (
      <div className="ff-editor ff-editor--read phone">
        <ReadView f={f} version={version || 0} tree={srvTree.v === version && !saves.current.dirty ? srvTree.rows : null} validation={validation} saveState={saveState} onMore={(el) => moreMenu(el, true)} onClose={onClose ? back : null}
          onEdit={() => setEditing(true)} onPick={pickIssue} onPerson={(id) => { personSel(id); setTab('edit'); }} onStep={(id) => { setSelection({ kind: 'node', id }); setSide(''); setTab('edit'); }} />
        {alerts}
        {tab === 'edit' && (selection || side) && <PhoneSheet onClose={closePanel}>{panel()}</PhoneSheet>}
        {menuEl}
        {toast && <div className="ff-toast" role="status">{toast}</div>}
      </div>
    );
  }

  const canvas = (
    <div className="ff-canvas" ref={canvasEl} onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }} onDrop={onDrop}>
      <ReactFlow proOptions={PRO}
        nodes={flow.nodes} edges={flow.edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
        onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect} isValidConnection={isValidConnection}
        onBeforeDelete={onBeforeDelete}
        onConnectStart={(_, p) => { if (p && p.handleId === 'finish' && p.handleType === 'source') setFinishDrag({ source: p.nodeId, targets: finishTargets(fRef.current, p.nodeId, { onward: onwardRef.current }) }); }}
        onConnectEnd={() => setFinishDrag(null)}
        onNodeClick={(_, n) => { if (n.type === 'dirframe') return; select({ kind: 'node', id: n.type === 'frame' ? n.data.managerNodeId : n.id }); }} onEdgeClick={(_, e) => select({ kind: 'edge', id: e.id })}
        onPaneClick={() => { setSelection(null); if (phone) setTab(null); }}
        nodesConnectable={!run} elementsSelectable
        snapToGrid snapGrid={[16, 16]} fitView fitViewOptions={fitOptions(canvasWidth())} minZoom={0.15} maxZoom={2}
        deleteKeyCode={run ? null : ['Delete', 'Backspace']} connectionRadius={30} colorMode="dark"
      >
        <Background gap={16} size={1} />
        {!phone && showsMap(canvasWidth()) && <MiniMap position="top-right" pannable zoomable nodeColor={miniColor} nodeStrokeWidth={0} maskColor="rgba(14,15,17,0.7)" />}
      </ReactFlow>
      <Markers />
      <Legend narrow={phone || (canvasW > 0 && canvasW < NARROW)} />
      <ZoomStrip width={canvasW} />
      {toast && <div className="ff-toast" role="status">{toast}</div>}
    </div>
  );

  // ─── The phone's canvas editor: today's bottom tabs, the sheet at 56% ───
  if (phone) {
    const tabs = [
      { id: 'add', icon: 'plus', label: 'Add' },
      { id: 'edit', icon: 'pencil', label: 'Edit' },
      { id: 'team', icon: 'users', label: 'Team' },
      { id: 'issues', icon: errs ? 'alert-circle' : 'check', label: errs ? 'Fix ' + errs : 'Issues' },
      { id: 'dry', icon: 'flask', label: 'Dry run' },
    ];
    return (
      <div className={cx('ff-editor', 'phone', run && 'dry')}>
        <div className="ds-bar ff-bar ff-bar--phone">
          <IB icon="chevron-left" label="Back to the read view" onClick={() => { setEditing(false); setTab(null); }} />
          <span className="ff-bar__name">{f.name || 'Untitled factory'}</span>
          {saveState}
          <span className="ds-bar__sp" />
          <IB icon="undo" label="Undo" disabled={!past.current.length || !!run} onClick={undo} />
          <IB icon="redo" label="Redo" disabled={!future.current.length || !!run} onClick={redo} />
          <IB icon="more" label="More" onClick={(e) => moreMenu(e.currentTarget)} />
        </div>
        {alerts}
        <div className="ff-body">{canvas}</div>
        {tab && (
          <div className="ff-psheet" ref={sheetRef} role="dialog" aria-label={tabs.find(t => t.id === tab)?.label}>
            <div className="ff-psheet__grab" />
            <div className="ff-psheet__body">
              {tab === 'add' || tab === 'team' ? left : tab === 'issues' ? <IssuesPanel validation={validation} onPick={pickIssue} onClose={() => setTab(null)} /> : tab === 'dry' ? dry : panel()}
            </div>
          </div>
        )}
        <nav className="ff-phonebar" aria-label="Editor">
          {tabs.map(t => (
            <button key={t.id} type="button" className={cx('ff-ptab', tab === t.id && 'is-on', t.id === 'issues' && errs && 'is-bad')} aria-pressed={tab === t.id} onClick={() => setTab(tab === t.id ? null : t.id)}>
              <Icon name={t.icon} size={18} /><span>{t.label}</span>
            </button>
          ))}
        </nav>
        {menuEl}
      </div>
    );
  }

  return (
    <div className={cx('ff-editor', run && 'dry')}>
      <div className="ds-bar ff-bar">
        <Crumbs items={[{ text: 'Factories', onClick: onClose ? back : null, keep: true }, { text: f.name || 'Untitled factory' }]} />
        <Seg label="Editor or runs" value="editor" onChange={(v) => { if (v === 'runs' && onRuns) leave(() => onRuns(factoryId)); }}
          items={[{ id: 'editor', label: 'Editor' }, { id: 'runs', label: 'Runs', n: runs == null ? null : runs, disabled: !onRuns, title: onRuns ? 'This factory\'s runs' : '' }]} />
        {saveState}
        <span className="ds-bar__sp" />
        {hasDepts && <Btn v="ghost" sm icon="max" className="ff-bar__all" title="Open every department" onClick={openAll}>Open all</Btn>}
        {hasDepts && <Btn v="ghost" sm icon="min" className="ff-bar__all" title="Close every department" onClick={closeAll}>Close all</Btn>}
        <IssuesPill errors={errs} warnings={warns} onClick={toggleIssues} pressed={side === 'issues'} />
        <IB icon="undo" label="Undo (Ctrl+Z)" disabled={!past.current.length || !!run} onClick={undo} />
        <IB icon="redo" label="Redo (Ctrl+Shift+Z)" disabled={!future.current.length || !!run} onClick={redo} />
        <IB icon="more" label="More: Tidy, Fit, Settings, Dry run, Export, Duplicate, Delete" onClick={(e) => moreMenu(e.currentTarget)} />
        <Btn sm title="Save now (Ctrl+S)" disabled={save === 'saving'} onClick={() => doSave(true)}>Save</Btn>
        {onStart && <Btn v="primary" sm icon="play" className="ff-bar__start" aria-label="Start a factory" disabled={!validation.ok} title={validation.ok ? '' : 'Fix the problems first'} onClick={start}>Start a factory</Btn>}
      </div>
      {alerts}
      <div className="ff-body">
        <aside className="ff-left">{left}</aside>
        {canvas}
        <aside className="ff-right">{panel()}</aside>
      </div>
      {menuEl}
    </div>
  );
}

/** A person's or a step's panel as a sheet over the phone's read view. */
function PhoneSheet({ onClose, children }) {
  // Esc closes it, as the drawer and the menus (F39); a field's own Esc (a menu open in it) comes first.
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="ds ff-portal">
      <div className="ds-scrim" onClick={onClose} />
      <div className="ds-sheet ff-sheet--panel" role="dialog">
        <div className="ds-sheet__grab" />
        {children}
      </div>
    </div>, document.body);
}

// A draft the editor cannot draw must not take the whole page down, and is
// not saved (see `drawn` above): the person is told, and can open the
// factory again as it was last saved.
export class Boundary extends Component {
  constructor(props) { super(props); this.state = { err: null, failed: '', busy: false }; }
  static getDerivedStateFromError(err) { return { err }; }
  render() {
    if (!this.state.err) return this.props.children;
    // "Open it again" first gets what there is to open (the factory as it is
    // saved now, not as it was first loaded), then draws afresh.
    const again = async () => {
      this.setState({ busy: true, failed: '' });
      const r = await this.props.onAgain();
      if (r && r.ok === false) this.setState({ busy: false, failed: r.error || 'Could not open it' });
      else this.setState({ err: null, busy: false, failed: '' });
    };
    return (
      <div className="ff-loading">
        <p>{this.props.what || 'The editor could not draw this change and stopped. The change was not saved.'}</p>
        <p className="ff-hint">{String(this.state.err && this.state.err.message || this.state.err)}</p>
        {this.state.failed && <p className="ff-hint">{this.state.failed}</p>}
        <button type="button" className="ds-btn ds-btn--sm" disabled={this.state.busy} onClick={again}>Open it again</button>
      </div>
    );
  }
}

export function Editor(props) {
  // What the editor starts from: the factory as first loaded, then, after
  // "Open it again", as it was saved last (its version with it, so the next
  // save meets no conflict).
  const [opened, setOpened] = useState({ n: 0, initial: props.initial });
  const openAgain = async () => {
    const r = await reopenFactory(props.apiFetch, props.factoryId);
    if (r.ok) setOpened(o => ({ n: o.n + 1, initial: r.initial }));
    return r;
  };
  return <Boundary onAgain={openAgain}><ReactFlowProvider><Inner key={opened.n} {...props} initial={opened.initial} /></ReactFlowProvider></Boundary>;
}
