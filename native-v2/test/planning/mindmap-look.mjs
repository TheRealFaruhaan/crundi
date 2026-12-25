// The ideas as drawn (by the map's one element, idea_el.rs): one under the
// pointer that says no more than it did at rest looks the same but for its
// edge, a long one opens over its neighbour, and Cru finds their words (run
// by test/planning.mjs; needs the snapshots).
import { execFileSync } from 'node:child_process';
import { saveView, restoreView } from './map-view.mjs';

let T;
const M = (p) => p.planningArea?.mindmap;
const mpost = async (body) => (await T.api.http('POST', '/api/mindmap', body)).body;

export async function run(T_, t) {
  T = T_;
  const task = (await T.api.http('POST', '/api/kanban', { project: 'demo', action: 'addTask', title: 'Look task', status: 'todo' })).body;
  const taskId = task?.task?.id || task?.id;
  const root = (await mpost({ action: 'addNode', text: 'Look: a root idea' }))?.node?.id;
  await mpost({ action: 'addNode', text: 'A long idea whose words go on well past two lines of the card, so they are cut with an ellipsis', parentId: root });
  const scoped = (await mpost({ action: 'addNode', text: 'Scoped to the project' }))?.node?.id;
  await mpost({ action: 'scopeProject', id: scoped, project: 'demo' });
  await mpost({ action: 'addNode', text: 'Inherits the project', parentId: scoped });
  await mpost({ action: 'addNode', text: 'Linked to a task', project: 'demo', taskId });
  const noted = (await mpost({ action: 'addNode', text: 'With notes', parentId: root }))?.node?.id;
  await mpost({ action: 'updateNode', id: noted, notes: ['one', 'two'] });
  const folded = (await mpost({ action: 'addNode', text: 'Folded', parentId: root }))?.node?.id;
  await mpost({ action: 'addNode', text: 'Hidden under it', parentId: folded });
  await T.ui('tab', 'mindmap');
  await T.until('the look ideas show', (p) => M(p)?.state === 'ok' && M(p).nodes.some((n) => n.text === 'Inherits the project' && n.tags.some((g) => g.tone === 'above')));
  const view0 = await saveView(T);
  await T.ui('mindmap-zoom', '1');
  await T.ui('mindmap-act', 'toggle', folded);
  await t.sleep(500);
  await T.mouse('move', 60, 600);
  await t.sleep(600);
  const rest = await T.snap('planning', 'mindmap-look-rest');
  const p = await T.state();
  t.check('the map draws its ideas as one element', M(p).drawn.length > 5, M(p).drawn.length);
  // A short idea under the pointer: inside its edge nothing moves or changes.
  const short = M(p).nodes.find((n) => n.text === 'Look: a root idea').box;
  await T.mouse('move', short.x + short.w / 2, short.y + short.h / 2);
  await t.sleep(600);
  const over = await T.snap('planning', 'mindmap-look-over');
  await T.mouse('move', 60, 600);
  if (rest?.ok && over?.ok) {
    const crop = `${Math.round(short.w - 24)}x${Math.round(short.h - 6)}+${Math.round(short.x + 3)}+${Math.round(short.y + 3)}`;
    let n = T.diff(rest.path, over.path, crop);
    if (n < 0) {
      const py = 'import sys;from PIL import Image,ImageChops;w,h,x,y=map(int,sys.argv[3].replace("+","x").split("x"));a=Image.open(sys.argv[1]).convert("RGB").crop((x,y,x+w,y+h));b=Image.open(sys.argv[2]).convert("RGB").crop((x,y,x+w,y+h));d=ImageChops.difference(a,b).convert("L");print(sum(1 for v in d.getdata() if v))';
      try { n = Number(execFileSync('python3', ['-I', '-c', py, rest.path, over.path, crop], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()); } catch { /* none */ }
    }
    t.check('an idea under the pointer reads as at rest (pixels differing inside its edge)', n === 0, { n, crop });
  } else console.log('(no snapshots: skipped the picture check)');
  // F202: Cru's highlight finds an idea's words drawn at rest (idea_el) and its chip's,
  // and rings them inside the idea.
  {
    const D = (p) => p.areas?.desktop || {};
    await T.mouse('move', 60, 600);
    // (A big map, left by the suites before: panned to the idea first.)
    const view = (p) => { const [cx, cy] = M(p).canvas, [vw, vh] = M(p).view; return { x: cx, y: cy, w: vw, h: vh }; };
    const shown = (p, text) => { const v = view(p), b = M(p).nodes.find((x) => x.text === text)?.box; return b && b.x >= v.x && b.y >= v.y && b.x + b.w <= v.x + v.w && b.y + b.h <= v.y + v.h; };
    const showIdea = async (text) => {
      const q0 = await T.state();
      if (shown(q0, text)) return;
      const v = view(q0), b = M(q0).nodes.find((x) => x.text === text).box;
      const [dx, dy] = [b.x - (v.x + v.w / 3), b.y - (v.y + v.h / 2)];
      await T.act('mindmap-pan', String(dx), String(dy));
      if (!shown(await T.state(), text)) await T.act('mindmap-pan', String(-2 * dx), String(-2 * dy));
      await T.until(`"${text}" on show to find`, (p) => shown(p, text), 4000);
    };
    await showIdea('Scoped to the project');
    await t.sleep(400);
    await T.act('cru-ui-go', JSON.stringify({ id: 'ml1', tab: 'mindmap', highlight: 'Scoped to the project', note: 'This idea' }));
    const q = await T.until('Cru\'s highlight finds an idea at rest by its words (F202)', (p) => D(p).cru?.lastAck?.id === 'ml1' && D(p).cru.lastAck.found === true, 8000);
    if (q) {
      const r = D(q).cruSpot?.ring?.at, n = M(q).nodes.find((x) => x.text === 'Scoped to the project')?.box;
      t.check('…the ring is on its words, inside the idea', !!(r && n && r.x >= n.x - 1 && r.y >= n.y - 1 && r.x + r.w <= n.x + n.w + 1 && r.h < n.h), { r, n });
    }
    await t.sleep(500);
    await T.mouse('click', 60, 600);
    await T.until('…a press: the ring goes', (p) => !D(p).cruSpot?.ring, 4000);
    await showIdea('Linked to a task');
    await T.mouse('move', 60, 600);
    await t.sleep(400);
    await T.act('cru-ui-go', JSON.stringify({ id: 'ml2', tab: 'mindmap', highlight: 'Look task', note: 'Its card' }));
    await T.until('…and a tag\'s words (F202)', (p) => D(p).cru?.lastAck?.id === 'ml2' && D(p).cru.lastAck.found === true, 8000);
    await t.sleep(500);
    await T.mouse('click', 60, 600);
    await T.until('…the ring goes', (p) => !D(p).cruSpot?.ring, 4000);
  }

  // A long idea hovered opens up over the idea under it (the owner, 22 Nov):
  // opaque, drawn over its neighbour's words (the web's :hover z-index 20).
  // The picture where the two lie over each other does not change when the
  // neighbour's words do: none of them show through.
  {
    const long = 'Hover: ' + Array.from({ length: 12 }, (_, i) => `a long line of words number ${i + 1}`).join(', ');
    const hroot = (await mpost({ action: 'addNode', text: 'Hover: a root' }))?.node?.id;
    const longId = (await mpost({ action: 'addNode', text: long, parentId: hroot }))?.node?.id;
    const nbId = (await mpost({ action: 'addNode', text: 'Neighbour words lie under it', parentId: hroot }))?.node?.id;
    const box = (p, id) => M(p).nodes.find((x) => x.id === id)?.box;
    const view = (p) => { const [cx, cy] = M(p).canvas, [vw, vh] = M(p).view; return { x: cx, y: cy, w: vw, h: vh }; };
    const both = (p) => { const v = view(p); return [longId, nbId].every((id) => { const b = box(p, id); return b && b.x >= v.x && b.y >= v.y && b.x + b.w <= v.x + v.w && b.y + b.h <= v.y + v.h; }) && box(p, longId).y + 200 <= v.y + v.h; };
    let q = await T.until('a long idea and one under it', (p) => box(p, longId) && box(p, nbId), 8000);
    if (q && !both(q)) {
      const v = view(q), b = box(q, longId);
      const [dx, dy] = [b.x - (v.x + v.w / 3), b.y - (v.y + 40)];
      await T.act('mindmap-pan', String(dx), String(dy));
      await t.sleep(300);
      if (!both(await T.state())) await T.act('mindmap-pan', String(-2 * dx), String(-2 * dy));
      q = await T.until('…both on show', both, 4000);
      if (!q) { const z = await T.state(); console.log('   view', view(z), 'long', box(z, longId), 'under', box(z, nbId)); }
    }
    // Pixels differing between two pictures in a crop (ImageMagick, else PIL).
    const diff = (x, y, crop) => {
      let n = T.diff(x, y, crop);
      if (n < 0) {
        const py = 'import sys;from PIL import Image,ImageChops;w,h,x,y=map(int,sys.argv[3].replace("+","x").split("x"));a=Image.open(sys.argv[1]).convert("RGB").crop((x,y,x+w,y+h));b=Image.open(sys.argv[2]).convert("RGB").crop((x,y,x+w,y+h));d=ImageChops.difference(a,b).convert("L");print(sum(1 for v in d.getdata() if v))';
        try { n = Number(execFileSync('python3', ['-I', '-c', py, x, y, crop], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()); } catch { /* none */ }
      }
      return n;
    };
    const shot = async (name) => {
      await T.mouse('move', 60, 600);
      await t.sleep(300);
      const p0 = await T.state(), b = box(p0, longId);
      await T.mouse('move', b.x + b.w / 2, b.y + b.h / 2);
      const h = await T.until(`the long idea hovered opens up (${name})`, (p) => M(p).hover === longId, 4000);
      await t.sleep(400);
      return h && T.snap('planning', name);
    };
    if (q) {
      const nb = box(q, nbId), lb = box(q, longId);
      t.check('the neighbour lies under the long idea', nb.y > lb.y + lb.h && Math.abs(nb.x - lb.x) < 2, { lb, nb });
      const a = await shot('mindmap-hover-over');
      await mpost({ action: 'updateNode', id: nbId, text: 'Other words are under it now' });
      await T.until('the neighbour has other words', (p) => M(p).nodes.some((x) => x.id === nbId && x.text === 'Other words are under it now'), 6000);
      const b = await shot('mindmap-hover-over-2');
      await T.mouse('move', 60, 600);
      await T.until('…away, it closes', (p) => !M(p).hover, 4000);
      await t.sleep(400);
      const c = await T.snap('planning', 'mindmap-hover-off');
      if (a?.ok && b?.ok && c?.ok) {
        const n2 = box(await T.state(), nbId);
        const crop = `${Math.round(n2.w - 8)}x${Math.round(n2.h - 4)}+${Math.round(n2.x + 4)}+${Math.round(n2.y + 2)}`;
        t.check('the opened idea covers its neighbour (drawn there)', diff(b.path, c.path, crop) > 0, crop);
        t.check('…opaque: none of the neighbour\'s words show through it', diff(a.path, b.path, crop) === 0, crop);
      }
    }
    await mpost({ action: 'deleteNode', id: hroot });
  }
  await restoreView(T, t, view0, 'mindmap-look');
}
