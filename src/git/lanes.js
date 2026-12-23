/**
 * git/lanes.js — the branch graph's lanes. Pure: no imports, no Node, so it runs
 * as it is in a browser, and Android ports it line for line. The server lays the
 * graph out with it (graph.js); both clients test against the same fixtures
 * (scripts/fixtures/git-graph/*.json, from the routes; the layout's own cases in
 * scripts/fixtures/git-lanes/).
 *
 * Input: commits in topological order (every commit before its parents), each
 * { hash, parents: [hash, ...] }. Paging carries the state on: pass the `carry`
 * a page gave back with the next page's commits.
 *
 * Each row: { hash, lane, color, width, segs }
 *   lane   the column of the commit's dot (0 is the left)
 *   color  the dot's colour, 0 to 7
 *   width  the columns this row draws in
 *   segs   the lines of this row, each { from, to, color, part }:
 *          part 'through'  from the top edge at column `from` to the bottom edge at column `to`
 *          part 'in'       from the top edge at column `from` to the dot
 *          part 'out'      from the dot to the bottom edge at column `to`
 *
 * Rules: a commit takes the leftmost lane waiting for it (any other lane waiting
 * for it ends there, joining in); its first parent keeps its lane and colour;
 * each other parent goes to a lane already waiting for it, or to the leftmost
 * free lane. A tip (nothing waiting for it) opens a lane the same way. Lanes
 * never move sideways while they pass: a free one is reused, trailing free ones
 * are dropped.
 *
 * Colours go by the order lanes start (0, 1, 2, ... 7, 0, ...), skipping a
 * colour that a lane beside the new one has, while eight colours suffice.
 */

export const COLORS = 8;

/**
 * @param {{hash: string, parents: string[]}[]} commits
 * @param {{ lanes: ({hash: string, color: number}|null)[], next: number }} [carry]
 * @returns {{ rows: {hash: string, lane: number, color: number, width: number,
 *   segs: {from: number, to: number, color: number, part: 'through'|'in'|'out'}[]}[],
 *   carry: { lanes: ({hash: string, color: number}|null)[], next: number } }}
 */
export function layoutLanes(commits, carry) {
  const lanes = carry && Array.isArray(carry.lanes) ? carry.lanes.map((l) => (l ? { hash: l.hash, color: l.color } : null)) : [];
  let next = carry && Number.isInteger(carry.next) ? carry.next : 0;
  const rows = [];
  const free = () => { const i = lanes.indexOf(null); return i < 0 ? lanes.length : i; };
  // A new lane's colour: the next in order, unless a lane beside it has that one.
  const colorAt = (j) => {
    const near = [];
    if (j > 0 && lanes[j - 1]) near.push(lanes[j - 1].color);
    if (j + 1 < lanes.length && lanes[j + 1]) near.push(lanes[j + 1].color);
    const first = next % COLORS;
    next++;
    for (let k = 0; k < COLORS; k++) {
      const c = (first + k) % COLORS;
      if (!near.includes(c)) return c;
    }
    return first;
  };

  for (const c of commits || []) {
    const parents = Array.isArray(c.parents) ? c.parents : [];
    const before = lanes.map((l) => (l ? { hash: l.hash, color: l.color } : null));
    const waiting = [];
    for (let i = 0; i < lanes.length; i++) if (lanes[i] && lanes[i].hash === c.hash) waiting.push(i);

    let lane, color;
    if (waiting.length) {
      lane = waiting[0];
      color = lanes[lane].color;
    } else {
      lane = free();
      color = colorAt(lane);
    }
    const ins = waiting.map((i) => ({ from: i, to: lane, color: before[i].color, part: 'in' }));
    for (const i of waiting) lanes[i] = null;

    const outs = [];
    if (parents.length) {
      lanes[lane] = { hash: parents[0], color };
      outs.push({ from: lane, to: lane, color, part: 'out' });
      for (let p = 1; p < parents.length; p++) {
        let j = -1;
        for (let i = 0; i < lanes.length; i++) if (i !== lane && lanes[i] && lanes[i].hash === parents[p]) { j = i; break; }
        if (j < 0) {
          j = free();
          lanes[j] = { hash: parents[p], color: 0 };
          lanes[j].color = colorAt(j);
        }
        outs.push({ from: lane, to: j, color: lanes[j].color, part: 'out' });
      }
    } else {
      lanes[lane] = null;
    }

    const throughs = [];
    for (let i = 0; i < before.length; i++) {
      if (before[i] && !waiting.includes(i)) throughs.push({ from: i, to: i, color: before[i].color, part: 'through' });
    }
    const segs = [...throughs, ...ins, ...outs];
    let width = lane + 1;
    for (const s of segs) width = Math.max(width, s.from + 1, s.to + 1);
    while (lanes.length && lanes[lanes.length - 1] === null) lanes.pop();
    rows.push({ hash: c.hash, lane, color, width, segs });
  }
  return { rows, carry: { lanes: lanes.map((l) => (l ? { hash: l.hash, color: l.color } : null)), next } };
}
