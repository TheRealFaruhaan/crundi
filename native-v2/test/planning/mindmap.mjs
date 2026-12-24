// The Mind map (run by test/planning.mjs), ported from
// native-gpui/test/planning/mindmap.mjs, with v2's checks: the map draws
// only the ideas on screen, a pan redraws the map alone, the idle map
// draws no frames.

let T;
const M = (p) => p.planningArea?.mindmap;
const modal = (p) => !!p.planningArea?.pointerModal;
const node = (p, text) => M(p)?.nodes?.find((n) => n.kind === 'node' && n.text === text);
const mm = async () => (await T.api.http('GET', '/api/mindmap')).body?.mindmap?.nodes || [];
const mpost = async (body) => (await T.api.http('POST', '/api/mindmap', body)).body;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Wait until the server's map passes test(nodes). */
async function server(t, what, test, ms = 15000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    last = await mm();
    try { if (test(last)) { t.check(what, true); return last; } } catch { /* not yet */ }
    await sleep(250);
  }
  t.check(what, false, last);
  return null;
}

/** Its tag of a kind: 'link' (a card), '' (its own project, its notes), 'above' (the project of the idea above). */
const tag = (n, tone) => n?.tags?.find((g) => g.tone === tone)?.text;
const centre = (n) => [n.box.x + n.box.w / 2, n.box.y + n.box.h / 2];

export async function run(T_, t) {
  T = T_;
  // ── The empty map ──
  await T.ui('tab', 'mindmap');
  await T.until('an empty map says how to start', (p) => M(p)?.state === 'empty');
  await sleep(300); await T.snap('planning', 'mindmap-empty');

  // ── Typing ideas in place: Tab nests, Ctrl+Enter is the next at its level, Enter saves and stops ──
  await T.act('mindmap-act', 'add-root');
  await T.until('+ Add idea opens a box on the canvas', (p) => M(p)?.state === 'ok' && M(p).draft?.on && !M(p).draft.parent);
  await T.key('Trip');
  await T.until('the words go in the box', (p) => M(p).draft?.text === 'Trip');
  await T.key('Tab');
  await T.until('Tab keeps it and opens one nested under it', (p) => node(p, 'Trip') && M(p).draft?.parent === node(p, 'Trip').id && M(p).draft.text === '');
  await T.key('Flights');
  await T.key('Return', ['Control']);
  await T.until('Ctrl+Enter keeps it and opens the next at its level', (p) => node(p, 'Flights') && M(p).draft?.after === node(p, 'Flights').id);
  await T.key('Hotel');
  await T.key('Return');
  const typed = await T.until('Enter keeps it and stops; it stays chosen', (p) => !M(p).draft && node(p, 'Hotel') && M(p).sel === node(p, 'Hotel').id && M(p).ring && M(p).saving === 0 && !node(p, 'Hotel').pending);
  await server(t, 'the server has the three, in order', (ns) => {
    const trip = ns.find((n) => n.text === 'Trip');
    const kids = ns.filter((n) => n.parentId === trip.id).map((n) => n.text);
    return kids.join() === 'Flights,Hotel';
  });
  if (typed) {
    const p = typed;
    t.check('columns by depth', node(p, 'Flights').x > node(p, 'Trip').x && node(p, 'Flights').x === node(p, 'Hotel').x, M(p).nodes);
    t.check('a parent sits between its children', node(p, 'Trip').y > node(p, 'Flights').y && node(p, 'Trip').y < node(p, 'Hotel').y);
    t.check('"add idea" boxes under each idea', M(p).nodes.filter((n) => n.kind === 'ghost').length === 3);
    t.check('links drawn', M(p).edges[0] === 2, M(p).edges);
  }

  // ── The keyboard: walk, fold, edit ──
  await T.key('Up', ['Control', 'Shift']);
  await T.until('Ctrl+Shift+Up: the idea above', (p) => M(p).sel === node(p, 'Flights')?.id);
  await T.key('Left', ['Control', 'Shift']);
  await T.until('Ctrl+Shift+Left: its parent', (p) => M(p).sel === node(p, 'Trip')?.id);
  await T.key('-');
  await T.until('− folds what is under it', (p) => !node(p, 'Flights') && node(p, 'Trip').collapsed);
  await T.key('+');
  await T.until('+ unfolds it', (p) => node(p, 'Flights') && !node(p, 'Trip').collapsed);
  await T.key('Return');
  await T.until('Enter edits it in place', (p) => M(p).edit?.text === 'Trip');
  await T.key(' 2026');
  await T.key('Return');
  await server(t, 'Enter saves the edit', (ns) => ns.some((n) => n.text === 'Trip 2026'));
  await T.until('the ring stays on it', (p) => !M(p).edit && M(p).sel === node(p, 'Trip 2026')?.id);
  await T.key('Tab');
  await T.until('Tab on the ring: a new idea under it', (p) => M(p).draft?.parent === node(p, 'Trip 2026')?.id);
  await T.key('Visa');
  await T.key('Escape');
  await T.until('Escape closes it unsaved', (p) => !M(p).draft && !node(p, 'Visa'));

  // ── Projects, links, notes (from the server: live) ──
  const task = (await T.api.http('POST', '/api/kanban', { project: 'demo', action: 'addTask', title: 'Book flights', status: 'todo' })).body;
  const taskId = task?.task?.id || task?.id;
  const pack = await mpost({ action: 'addNode', text: 'Packing list', project: 'demo', taskId });
  await mpost({ action: 'addNode', text: 'Socks', parentId: pack?.node?.id });
  const hotel = (await mm()).find((n) => n.text === 'Hotel');
  await mpost({ action: 'updateNode', id: hotel.id, notes: ['Near the beach'] });
  const live = await T.until('changes from elsewhere arrive live', (p) => tag(node(p, 'Packing list'), 'link') && tag(node(p, 'Socks'), 'above') === 'Demo' && node(p, 'Hotel')?.tags.some((g) => g.tip === '1 note'));
  if (live) {
    t.check('a linked idea shows its task', tag(node(live, 'Packing list'), 'link') === 'Book flights', node(live, 'Packing list'));
    t.check('the projects of the map: Demo, then General', M(live).projects.map((c) => c.name).join() === 'Demo,General', M(live).projects);
  }
  await T.act('mindmap-select', 'Hotel');
  await sleep(300); await T.snap('planning', 'mindmap-map');

  // The filter lights up matches, dims the rest (the "add idea" boxes too), and says how many.
  await T.act('mindmap-search', 'beach');
  await T.until('Filter ideas: a note matches', (p) => node(p, 'Hotel').hit && node(p, 'Flights').dim && M(p).nodes.filter((n) => n.kind === 'ghost').every((n) => n.dim) && M(p).found === '1 idea');
  await T.act('mindmap-search', '');
  await T.until('cleared, all as before', (p) => !node(p, 'Flights').dim && !node(p, 'Hotel').hit);

  // The projects' menu, by the button; a project off hides its ideas.
  await T.act('mindmap-act', 'project', '');
  await T.until('General off: its ideas hide, the bar says so', (p) => !node(p, 'Hotel') && node(p, 'Packing list') && M(p).hiddenCount === 3 && M(p).projects.find((c) => c.key === '').off);
  await T.act('mindmap-act', 'show-all');
  await T.until('Show all', (p) => node(p, 'Hotel') && M(p).hiddenCount === 0);

  // Show finished off: the idea of a card in Done goes, with what is under it.
  await T.api.http('POST', '/api/kanban', { project: 'demo', action: 'moveTask', taskId, status: 'done' });
  // (A card's column is read with the map: a change on the board says nothing here.)
  await T.act('mindmap-reload');
  await T.until('its card is in Done', (p) => node(p, 'Packing list')?.done, 10000);
  await T.act('mindmap-act', 'finished');
  await T.until('Show finished off: it is out of view, and Socks under it', (p) => !node(p, 'Packing list') && !node(p, 'Socks') && M(p).hiddenCount === 2 && !M(p).finished);
  await T.act('mindmap-act', 'show-all');
  await T.until('Show all turns it on again', (p) => M(p).finished && node(p, 'Socks') && M(p).hiddenCount === 0);
  await T.api.http('POST', '/api/kanban', { project: 'demo', action: 'moveTask', taskId, status: 'todo' });
  await T.act('mindmap-reload');
  await T.until('back in To do', (p) => !node(p, 'Packing list')?.done, 10000);

  // ── The details beside the map: a double click ──
  await T.act('mindmap-measure');
  let mp = await T.until('the canvas is measured', (p) => M(p).canvas[1] > 0 && node(p, 'Hotel')?.box);
  const [hx, hy] = centre(node(mp, 'Hotel'));
  await T.mouse('dblclick', hx, hy);
  await T.until('a double click opens its details', (p) => M(p).detail?.title === 'Hotel' && M(p).detail.notes.join() === 'Near the beach' && !M(p).detail.unlink && !M(p).detail.sheet && !modal(p));
  await sleep(300); await T.snap('planning', 'mindmap-detail');
  await T.act('mindmap-d-act', 'edit');
  await T.until('Edit: the words and the notes as boxes', (p) => M(p).detail?.editing && M(p).detail.text === 'Hotel' && M(p).detail.editNotes.join() === 'Near the beach');
  await T.act('mindmap-d-act', 'add-note');
  await T.act('mindmap-d-note', '1', 'Two towels');
  await T.act('mindmap-d-act', 'save');
  await server(t, 'Save keeps the notes', (ns) => ns.find((n) => n.text === 'Hotel')?.notes?.join('|') === 'Near the beach|Two towels');
  await T.until('and shows the idea as saved', (p) => M(p).detail && !M(p).detail.editing && M(p).detail.notes.length === 2 && node(p, 'Hotel').tags.some((g) => g.tip === '2 notes'));

  // Esc on typed words asks first (A8): Stay keeps them, Leave drops them.
  await T.act('mindmap-detail', 'Hotel');
  await T.act('mindmap-d-act', 'edit');
  await T.until('editing again', (p) => M(p).detail?.editing && M(p).detail.text === 'Hotel');
  await T.act('mindmap-d-text', 'Hotel by the sea');
  await T.key('Escape');
  await T.until('A8: Esc with typed words asks first', (p) => p.dialog?.title === 'Leave this page?' && p.dialog.intro === 'What you changed here is not saved.' && p.dialog.ok === 'Leave' && p.dialog.cancel === 'Stay');
  await T.ui('dialog-answer', 'false');
  await T.until('A8: Stay: the words are still there', (p) => !p.dialog && M(p).detail?.editing && M(p).detail.text === 'Hotel by the sea');
  await T.key('Escape');
  await T.until('asked again', (p) => p.dialog?.title === 'Leave this page?');
  await T.ui('dialog-answer', 'true');
  await T.until('A8: Leave closes it', (p) => !p.dialog && !M(p).detail && !modal(p));
  t.check('A8: and nothing was saved', (await mm()).some((n) => n.text === 'Hotel'));

  // Link / scope: the picker, scope to the project.
  await T.act('mindmap-detail', 'Hotel');
  await T.act('mindmap-d-act', 'link');
  await T.until('Link / scope opens the picker with the board', (p) => M(p).link && !M(p).link.loading && M(p).link.names.includes('Demo') && M(p).link.rows.some((r) => r.text === 'Book flights' && r.status === 'To do') && M(p).link.scope === 'Scope to “Demo” (no task)');
  await T.act('mindmap-l-search', 'zzz');
  await T.until('the search finds nothing', (p) => M(p).link.rows.length === 0);
  await T.act('mindmap-l-act', 'scope');
  await T.until('scoped to the project', (p) => !M(p).link && tag(node(p, 'Hotel'), '') === 'Demo');
  // A child keeps its parent's project: the picker is locked to it.
  await T.act('mindmap-detail', 'Socks');
  await T.act('mindmap-d-act', 'link');
  await T.until('a child is locked to its branch\'s project', (p) => M(p).link?.locked && M(p).link.lockedText.startsWith('Scoped to “Demo” (inherited from the idea above)'));
  await T.act('mindmap-l-act', 'pick', taskId, '');
  await T.until('linking a task', (p) => !M(p).link && tag(node(p, 'Socks'), 'link'));
  await T.act('mindmap-detail', 'Socks');
  await T.until('the details show the link, Open and Unlink', (p) => M(p).detail?.line?.words === 'Kanban: Demo · Book flights [To do]' && M(p).detail.line.open && M(p).detail.unlink);
  await T.act('mindmap-d-act', 'link');
  await T.until('Unlink', (p) => !tag(node(p, 'Socks'), 'link') && tag(node(p, 'Socks'), 'above') === 'Demo');

  // Move: under another idea, one level at a time, back again.
  await T.act('mindmap-d-act', 'move');
  const mv = await T.until('Move says what it moves, and where it can go', (p) => M(p).move?.title === 'Move “Socks”' && M(p).move.top && !M(p).move.up && !M(p).move.rows.includes(node(p, 'Packing list').id) && M(p).move.rows.includes(node(p, 'Hotel').id));
  if (mv) {
    await T.act('mindmap-m-act', 'under', node(mv, 'Hotel').id);
    await server(t, 'moved under Hotel', (ns) => ns.find((n) => n.text === 'Socks').parentId === ns.find((n) => n.text === 'Hotel').id);
    await T.until('and the dialog closes', (p) => !M(p).move && !modal(p));
    await mpost({ action: 'moveNode', id: node(mv, 'Socks').id, parentId: node(mv, 'Packing list').id });
    await T.until('put back', (p) => node(p, 'Socks')?.parent === node(p, 'Packing list')?.id);
  }
  await T.act('mindmap-d-act', 'close');
  await T.until('the details close', (p) => !M(p).detail);

  // ── Drag to rearrange: Flights onto the middle of Hotel ──
  await T.act('mindmap-measure');
  mp = await T.until('measured again', (p) => node(p, 'Flights')?.box && node(p, 'Hotel')?.box);
  const [fx, fy] = centre(node(mp, 'Flights'));
  const [tx, ty] = centre(node(mp, 'Hotel'));
  await T.mouse('move', fx, fy);
  await T.mouse('down', fx, fy);
  // Out to the gap between the columns, down, then into the middle of
  // Hotel from the side (crossing its top edge would open a "drop before" gap).
  const gx = node(mp, 'Hotel').box.x - 25;
  const path = [[gx, fy], [gx, (fy + ty) / 2], [gx, ty], [gx + 30, ty], [tx, ty]];
  for (const [x, y] of path) { await T.mouse('move', x, y); await sleep(60); }
  const dg = await T.until('dragging over the middle of an idea outlines it', (p) => M(p).drag && node(p, 'Hotel')?.target && node(p, 'Flights')?.lifted);
  if (!dg) { const p = await T.props(); console.log('drag debug', JSON.stringify({ from: [fx, fy], to: [tx, ty], drag: M(p).drag, f: node(p, 'Flights'), h: node(p, 'Hotel'), canvas: M(p).canvas, scroll: M(p).scroll, zoom: M(p).zoom, hover: M(p).hover })); }
  await sleep(300); await T.snap('planning', 'mindmap-drag');
  await T.mouse('up', tx, ty);
  await server(t, 'dropped: it is under that idea now', (ns) => ns.find((n) => n.text === 'Flights')?.parentId === ns.find((n) => n.text === 'Hotel')?.id);

  // ── Delete, twice ──
  await T.act('mindmap-select', 'Flights');
  await T.until('the ring on it', (p) => M(p).sel === node(p, 'Flights')?.id);
  await T.key('\u007f');
  await T.until('the first Delete warns', (p) => M(p).ring?.warn && M(p).ring.msg === 'Press Delete again to delete it');
  await T.key('\u007f');
  await server(t, 'the second deletes it', (ns) => !ns.some((n) => n.text === 'Flights'));

  // An idea typed under one deleted elsewhere keeps its words (H10): the
  // box goes to the top with them, and Enter puts it on the map from there.
  await T.act('mindmap-select', 'Socks');
  await T.until('the ring on Socks', (p) => M(p).sel === node(p, 'Socks')?.id);
  await T.key('Tab');
  await T.until('a new idea under Socks', (p) => M(p).draft?.parent === node(p, 'Socks')?.id);
  await T.key('Wool');
  await mpost({ action: 'deleteNode', id: (await mm()).find((n) => n.text === 'Socks').id });
  const h10 = await T.until('H10: Socks gone elsewhere, the words stay, at the top', (p) => !node(p, 'Socks') && M(p).draft && M(p).draft.parent === null && M(p).draft.text === 'Wool', 10000);
  if (!h10) { const p = await T.props(); console.log('   H10:', JSON.stringify({ draft: M(p).draft, ideas: M(p).nodes.filter((n) => n.kind === 'node').map((n) => [n.text, n.unsaved]) })); }
  await T.key('Return');
  await server(t, 'H10: and go in from there', (ns) => ns.some((n) => n.text === 'Wool' && !n.parentId));
  await T.key('Escape');

  // ── A press outside the map lets go of the ring (the web's document pointerdown) ──
  await T.act('mindmap-select', 'Hotel');
  await T.until('the ring on Hotel', (p) => M(p).sel === node(p, 'Hotel')?.id);
  await T.mouse('click', 25, 500);
  await T.until('a press outside the map (the sidebar) lets go of the ring', (p) => !M(p).sel);

  // ── A drag let go outside the map ends there, and nothing moves ──
  await T.act('mindmap-measure');
  mp = await T.until('measured', (p) => node(p, 'Hotel')?.box);
  const hotelParent = (await mm()).find((n) => n.text === 'Hotel')?.parentId;
  const [ox, oy] = centre(node(mp, 'Hotel'));
  await T.mouse('move', ox, oy);
  await T.mouse('down', ox, oy);
  for (const [x, y] of [[ox + 20, oy + 20], [ox + 60, oy + 40], [600, 500], [25, 500]]) { await T.mouse('move', x, y); await sleep(60); }
  await T.until('the drag follows the pointer out of the map', (p) => M(p).drag);
  await T.mouse('up', 25, 500);
  await T.until('let go outside the map: the drag ends', (p) => !M(p).drag);
  await sleep(400);
  t.check('…and nothing moved', (await mm()).find((n) => n.text === 'Hotel')?.parentId === hotelParent);

  // ── Zoom: Ctrl and +, Ctrl and the wheel ──
  const z0 = M(await T.props()).zoom;
  await T.key('=', ['Control']);
  await T.until('Ctrl and + zooms in', (p) => Math.abs(M(p).zoom - z0 * 1.2) < 0.01);
  await T.act('mindmap-wheel', '-120', '200', '200');
  await T.until('Ctrl and the wheel zoom out', (p) => M(p).zoom < z0 * 1.2 - 0.01);
  await T.act('mindmap-zoom', '1');

  // ── The shortcut sheet ──
  await T.act('mindmap-act', 'help');
  const hp = await T.until('Shortcuts opens the sheet', (p) => M(p).help?.rows.length > 30 && M(p).help.rows[0].head === 'Adding ideas' && M(p).help.rows.some((r) => r.head === 'Touch') && modal(p));
  if (hp) {
    const i = M(hp).help.rows.findIndex((r) => r.dia);
    await T.act('mindmap-h-toggle', String(i));
    await T.until('a row opens to its picture', (p) => M(p).help.rows[i].open);
  }
  await sleep(300); await T.snap('planning', 'mindmap-help');
  await T.act('mindmap-h-act', 'all');
  await T.until('Show all pictures', (p) => M(p).help.all && M(p).help.rows.filter((r) => r.dia).every((r) => r.open));
  // A press outside the sheet (on the scrim) closes it, as the web's.
  await T.mouse('click', 300, 500);
  await T.until('a press outside the sheet closes it', (p) => !M(p).help && !modal(p));
  // …and the details close by Esc.
  await T.act('mindmap-detail', 'Hotel');
  await sleep(400);
  const op = await T.until('the details again', (p) => M(p).detail?.title === 'Hotel' && !modal(p));
  if (op) {
    await T.mouse('click', M(op).canvas[0] + M(op).view[0] + 160, M(op).canvas[1] + 60);
    await T.key('Escape');
    await T.until('Esc in them closes them', (p) => !M(p).detail);
  }

  // ── A failed load over a map that is there keeps it (B6: an idea being
  // typed and words not saved are on no server) ──
  await T.act('mindmap-load-path', '/api/mindmap-nope');
  await sleep(1500);
  let fl = await T.props();
  t.check('B6: a failed load keeps the map that was loaded', M(fl).state === 'ok' && !!node(fl, 'Hotel'), { state: M(fl).state, error: M(fl).error });
  t.check('and a line over it says so', M(fl).again, M(fl).again);
  await T.act('mindmap-reload');
  await T.until('and a reload is as before', (p) => M(p).state === 'ok' && node(p, 'Hotel'));

  // ── A glide: a fold moves the ideas once, then nothing draws ──
  await T.act('mindmap-act', 'toggle', node(await T.props(), 'Packing list').id);
  await sleep(500);
  {
    const p0 = await T.props(), f0 = T.frames.mark();
    await sleep(3000);
    const p1 = await T.props(), f = T.frames.since(f0);
    const more = Object.keys(p1.renders).filter((k) => /^(mindmap|media)/.test(k) && p1.renders[k] !== (p0.renders[k] ?? 0));
    t.check('still for 3 s after a glide: no frame, nothing drawn again', f.frames === 0 && !more.length && !M(p1).gliding, { frames: f, more });
  }
  await T.act('mindmap-act', 'toggle', node(await T.props(), 'Packing list').id);

  // ── v2: a big map draws only what is on screen; a pan redraws the map alone ──
  const root = (await mpost({ action: 'addNode', text: 'Big' }))?.node?.id;
  for (let i = 0; i < 12; i++) {
    const k = (await mpost({ action: 'addNode', text: `Branch ${i}`, parentId: root }))?.node?.id;
    for (let j = 0; j < 8; j++) await mpost({ action: 'addNode', text: `Leaf ${i}.${j} with a few more words to wrap`, parentId: k });
  }
  const big = await T.until('a big map (over a hundred ideas)', (p) => M(p)?.nodes?.filter((n) => n.kind === 'node').length > 100, 30000);
  await sleep(500);
  let bp = await T.props();
  const total = M(bp).nodes.filter((n) => n.kind === 'node').length;
  t.check('only the ideas on screen are drawn', M(bp).drawn.length > 0 && M(bp).drawn.length < total, { drawn: M(bp).drawn.length, total });
  // Over the bare canvas, right of the columns (no idea under the pointer).
  const [vx, vy] = [M(bp).canvas[0] + M(bp).view[0] - 20, M(bp).canvas[1] + 200];
  await T.mouse('move', vx, vy);
  await sleep(300);
  const b0 = (await T.props()).renders || {};
  const fm = T.frames.mark();
  for (let i = 0; i < 40; i++) { await T.mouse('wheel', vx, vy, { dy: -60 }); await sleep(8); }
  await sleep(300);
  bp = await T.props();
  console.log(`  mindmap pan frames: ${JSON.stringify(T.frames.since(fm))}`);
  t.check('the wheel pans the map', M(bp).scroll[1] < -100, M(bp).scroll);
  t.check('a pan redraws the map alone (no toolbar)', (bp.renders['mindmap-toolbar'] ?? 0) === (b0['mindmap-toolbar'] ?? 0), { b0, b1: bp.renders });
  // (The pan's or the load's last frames land first: F105/F122.)
  await T.settle(500, 6000);
  const idle = T.frames.mark();
  await sleep(1500);
  t.check('the idle map draws no frames', T.frames.since(idle).frames === 0, T.frames.since(idle));
  // A small pan (within the margin the content last drew past the view)
  // moves the content's last frame: the map's content isn't drawn again
  // (F247, GPUI patch (e)); the frame around it is.
  {
    const r0 = (await T.props()).renders || {}, s0 = M(await T.props()).scroll[1];
    const fp = T.frames.mark();
    for (let i = 0; i < 3; i++) { await T.mouse('wheel', vx, vy, { dy: 40 }); await sleep(30); }
    await sleep(400);
    const p1 = await T.props();
    const d = (p1.renders['mindmap-map'] ?? 0) - (r0['mindmap-map'] ?? 0);
    console.log(`  mindmap small pan: ${Math.round(M(p1).scroll[1] - s0)} px, ${T.frames.since(fp).frames} frames, renders`, JSON.stringify(Object.fromEntries(Object.keys(p1.renders).map((k) => [k, p1.renders[k] - (r0[k] ?? 0)]).filter(([, v]) => v))));
    t.check('a small pan moves the map\'s last frame: its content renders 0 times (F247, patch e)', d === 0 && Math.abs(M(p1).scroll[1] - s0) > 50 && (p1.renders['mindmap-frame'] ?? 0) > (r0['mindmap-frame'] ?? 0), { d, s0, s1: M(p1).scroll[1] });
    await T.settle(500, 6000);
  }
  // A press on an idea right after a pan, moved a little within it,
  // starts the drag (F256): the map took no move of a press until a frame
  // had been drawn with it, so a pointer that stayed on its idea, or left it
  // before the next frame, started nothing. Once at rest, once straight
  // after a sweep of the wheel (the content built inline).
  for (const when of ['at rest', 'straight after a sweep']) {
    if (when !== 'at rest') for (let i = 0; i < 12; i++) { await T.mouse('wheel', vx, vy, { dy: i % 2 ? 40 : -40 }); await sleep(8); }
    const p0 = await T.props(), m0 = M(p0);
    const r = m0.nodes.find((n) => n.kind === 'node' && n.box && m0.drawn.includes(n.id) && n.box.w > 30 && n.box.x > m0.canvas[0] + 20 && n.box.y > m0.canvas[1] + 20 && n.box.y + n.box.h < m0.canvas[1] + m0.view[1] - 20);
    if (!r) { t.check(`(an idea on show to press, ${when})`, false, m0.drawn.length); continue; }
    const [x0, y0] = [r.box.x + 4, r.box.y + r.box.h / 2];
    await T.mouse('move', x0, y0);
    if (when === 'at rest') await sleep(300);
    await T.mouse('down', x0, y0);
    for (const dx of [5, 10, 16]) await T.mouse('move', x0 + Math.min(dx, r.box.w - 8), y0, { buttons: ['left'] });
    await T.until(`a press on an idea, moved within it, starts its drag (F256, ${when})`, (p) => M(p).drag?.id === r.id, 3000);
    await T.mouse('move', 25, 500, { buttons: ['left'] });
    await T.mouse('up', 25, 500);
    await T.until('…let go outside the map, the drag ends', (p) => !M(p).drag, 3000);
    await sleep(400);
  }
  await T.settle(500, 6000);
  void big;

  // ── The panel in a workbench pane ──
  await T.act('open-pane', 'mindmap');
  await T.ui('tab', 'workbench');
  const wp = await T.until('the workbench shows it, a view of its own', (p) => p.tab === 'workbench' && p.panes?.includes('panel:mindmap') && M(p).state === 'ok' && M(p).panel === 'demo' && !M(p).sel);
  await sleep(300); await T.snap('planning', 'mindmap-panel');
  if (wp) {
    await T.act('mindmap-select', 'Hotel');
    await T.act('mindmap-zoom', '0.5');
    await T.until('chosen and zoomed in the panel', (p) => M(p).sel && Math.abs(M(p).zoom - 0.5) < 0.001);
    await T.ui('tab', 'mindmap');
    await T.until('the tab has its own zoom and nothing chosen', (p) => p.tab === 'mindmap' && M(p).panel === null && !M(p).sel && Math.abs(M(p).zoom - 0.5) > 0.001);
  }
  await T.ui('tab', 'mindmap');
}
