//! Tidy: src/factory-model.js layoutFactory with layoutEdges, layoutWidthOf and layoutDepartments, as Android's
//! FactoryEdit.layout and TidyByDepartment have them, so every client's Tidy gives the server's very positions.
//! Held by every case of android/app/src/test/resources/api/factory-layout.json, as FactoryCanvasTest and
//! FactoryBranchesTest check it (and every factory of factory-canvas.json tidied again stays where it is).
//!
//! Without managers or branches: top to bottom, layers by the longest path from Start, each layer centred, End last.
//! With them, by department: each compact in its frame (its manager on top, its branches side by side under it,
//! room on its right for its returns' lanes and for its small box), the steps after a department's Finish in a
//! column to its right; the Director heads the factory with End beside it, its branches holding a department in a
//! column on the left, its own steps stacked on the right. Always the open sizes and the widths guessed from the
//! words, never drawn ones. Only each step's "position" changes; everything else in the definition is kept.

use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

use super::tree::{self, branch_tree, edge_kind, edges, js_len, node_id, nodes, source, target, BranchTree, MANAGER_ID};

const W: f64 = 200.0;
const H: f64 = 56.0;
const GX: f64 = 48.0;
const GY: f64 = 56.0;
const PAD: f64 = 16.0;
const HEAD: f64 = 44.0;
const LANE: f64 = 24.0;
const LANE0: f64 = 24.0;
const CLOSED_W: f64 = 400.0;
const CLOSED_H: f64 = 118.0;
const DIR_GAP: f64 = 72.0;
const BLOCK_GAP: f64 = 64.0;
const ROW_GAP: f64 = 32.0;
const BUS: f64 = 112.0;

fn js_round(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// The connections that read top to bottom: every one but a note and those going back up a loop (found walking
/// from Start, a loop's limited connection the one left out). Source and target ids.
pub fn layout_edges(f: &Value) -> Vec<(String, String)> {
    let all = nodes(f);
    let mut out: Vec<(&str, Vec<&Value>)> = all.iter().map(|n| (node_id(n), Vec::new())).collect();
    let at: HashMap<&str, usize> = out.iter().enumerate().map(|(i, (id, _))| (*id, i)).collect();
    for e in edges(f) {
        if edge_kind(e) != "note" && at.contains_key(source(e)) && at.contains_key(target(e)) {
            out[at[source(e)]].1.push(e);
        }
    }
    for (_, list) in out.iter_mut() {
        list.sort_by_key(|e| tree::max_rounds(e) > 0);
    }
    fn visit<'a>(id: &'a str, out: &[(&'a str, Vec<&'a Value>)], at: &HashMap<&'a str, usize>, state: &mut HashMap<&'a str, u8>, keep: &mut Vec<(String, String)>) {
        state.insert(id, 1);
        for &e in &out[at[id]].1 {
            let t = target(e);
            if state.get(t) == Some(&1) {
                continue;
            }
            keep.push((id.to_string(), t.to_string()));
            if !state.contains_key(t) {
                visit(t, out, at, state, keep);
            }
        }
        state.insert(id, 2);
    }
    let mut state = HashMap::new();
    let mut keep = Vec::new();
    if let Some(s) = all.iter().find(|n| tree::node_type(n) == "start") {
        visit(node_id(s), &out, &at, &mut state, &mut keep);
    }
    for n in &all {
        if !state.contains_key(node_id(n)) {
            visit(node_id(n), &out, &at, &mut state, &mut keep);
        }
    }
    keep
}

/// The width Tidy guesses for a step from its words (layoutWidthOf), 128 to 200.
pub fn layout_width_of(f: &Value, n: &Value) -> f64 {
    let ty = tree::node_type(n);
    let who = tree::person(f, if ty == "manager" { match tree::employee_id(n) { "" => MANAGER_ID, e => e } } else { tree::employee_id(n) });
    let label = tree::label(n);
    let words = match ty {
        "employee" | "manager" => {
            let name = who.and_then(|p| p.get("name")).and_then(Value::as_str).unwrap_or("");
            js_len(if name.is_empty() { label } else { name }).max(18)
        }
        "decision" => {
            let q = n.get("decision").and_then(|d| d.get("question")).and_then(Value::as_str).unwrap_or("");
            js_len([label, q, "Decision"].into_iter().find(|s| !s.is_empty()).unwrap_or("")) + 6
        }
        _ => js_len(if label.is_empty() { ty } else { label }),
    };
    js_round(56.0 + words as f64 * 7.0).min(W).max(128.0)
}

/// Where Tidy puts every step (its box's top left), by id, in the definition's order.
pub fn tidy_positions(f: &Value) -> Vec<(String, f64, f64)> {
    let all = nodes(f);
    let mut dag: Vec<(&str, Vec<String>)> = all.iter().map(|n| (node_id(n), Vec::new())).collect();
    let at: HashMap<&str, usize> = dag.iter().enumerate().map(|(i, (id, _))| (*id, i)).collect();
    for (a, b) in layout_edges(f) {
        let i = at[a.as_str()];
        dag[i].1.push(b);
    }
    fn topo<'a>(id: &str, dag: &'a [(&'a str, Vec<String>)], at: &HashMap<&str, usize>, seen: &mut HashSet<&'a str>, order: &mut Vec<&'a str>) {
        let i = at[id];
        if !seen.insert(dag[i].0) {
            return;
        }
        for t in &dag[i].1 {
            topo(t, dag, at, seen, order);
        }
        order.push(dag[i].0);
    }
    let (mut seen, mut order) = (HashSet::new(), Vec::new());
    for n in &all {
        topo(node_id(n), &dag, &at, &mut seen, &mut order);
    }
    order.reverse();
    let mut layer: HashMap<&str, i64> = HashMap::new();
    for &id in &order {
        layer.entry(id).or_insert(0);
    }
    for &id in &order {
        let l = layer[id];
        for t in &dag[at[id]].1 {
            let e = layer.entry(t.as_str()).or_insert(0);
            *e = (*e).max(l + 1);
        }
    }
    if let Some(end) = all.iter().find(|n| tree::node_type(n) == "end") {
        let top = layer.values().copied().max().unwrap_or(0);
        let here = layer.get(node_id(end)).copied();
        layer.insert(node_id(end), top + if here == Some(top) { 0 } else { 1 });
    }
    let t = branch_tree(f, false);
    let pos: HashMap<String, (f64, f64)> = if !t.uses || t.director.is_empty() {
        let mut rows: Vec<(i64, Vec<&str>)> = Vec::new();
        for n in &all {
            let l = layer.get(node_id(n)).copied().unwrap_or(0);
            match rows.iter_mut().find(|(k, _)| *k == l) {
                Some((_, ids)) => ids.push(node_id(n)),
                None => rows.push((l, vec![node_id(n)])),
            }
        }
        let (w, h, gap) = (240.0, 130.0, 40.0);
        let mut pos = HashMap::new();
        for (l, ids) in rows {
            let width = ids.len() as f64 * w + (ids.len() as f64 - 1.0) * gap;
            for (i, id) in ids.into_iter().enumerate() {
                pos.insert(id.to_string(), (js_round(-width / 2.0 + i as f64 * (w + gap)), l as f64 * (h + gap)));
            }
        }
        pos
    } else {
        TidyByDepartment::new(f, &t).positions()
    };
    all.iter().map(|n| {
        let (x, y) = pos.get(node_id(n)).copied().unwrap_or((0.0, 0.0));
        (node_id(n).to_string(), x, y)
    }).collect()
}

/// The factory tidied: a copy with each step's "position" set, all else as it was.
pub fn layout_factory(f: &Value) -> Value {
    let at: HashMap<String, (f64, f64)> = tidy_positions(f).into_iter().map(|(id, x, y)| (id, (x, y))).collect();
    let num = |v: f64| if v.fract() == 0.0 && v.abs() < 9e15 { json!(v as i64) } else { json!(v) };
    let mut out = f.clone();
    if let Some(list) = out.get_mut("nodes").and_then(Value::as_array_mut) {
        for n in list.iter_mut().filter(|n| n.is_object()) {
            let (x, y) = at.get(node_id(n)).copied().unwrap_or((0.0, 0.0));
            n["position"] = json!({ "x": num(x), "y": num(y) });
        }
    }
    out
}

/// A block of the layout: a step's slot, a department's frame, or a branch's rows (headed by an open department
/// whose Finish leads on, the rows after it in a column to its right).
enum Block<'a> {
    Node(&'a str),
    Dept { m: &'a str, cw: f64, kids_w: f64, kids: Vec<Block<'a>>, w: f64, h: f64 },
    Rows { shown: Vec<Vec<&'a str>>, boxes: HashMap<&'a str, Block<'a>>, row_w: Vec<f64>, row_h: Vec<f64>, head: bool, tail_w: f64, w: f64, h: f64 },
}

impl Block<'_> {
    fn w(&self) -> f64 {
        match self {
            Block::Node(_) => W,
            Block::Dept { w, .. } | Block::Rows { w, .. } => *w,
        }
    }
    fn h(&self) -> f64 {
        match self {
            Block::Node(_) => H,
            Block::Dept { h, .. } | Block::Rows { h, .. } => *h,
        }
    }
}

/// layoutDepartments' state: the walk, each branch's steps in the walk's order, the steps no branch reaches.
struct TidyByDepartment<'a> {
    f: &'a Value,
    tree: &'a BranchTree,
    by_id: HashMap<&'a str, &'a Value>,
    rank: HashMap<&'a str, usize>,
    items: HashMap<String, Vec<&'a str>>,
    loose: Vec<&'a str>,
    keep: HashSet<String>,
    flows: Vec<&'a Value>,
}

impl<'a> TidyByDepartment<'a> {
    fn new(f: &'a Value, tree: &'a BranchTree) -> Self {
        let all = nodes(f);
        let by_id: HashMap<&str, &Value> = all.iter().map(|n| (node_id(n), *n)).collect();
        // The order things were found walking the flow, so a layer keeps the flow's own order.
        let mut rank: HashMap<&str, usize> = HashMap::new();
        for m in &tree.managers {
            for b in &m.branches {
                for id in &b.nodes {
                    let n = rank.len();
                    if let Some(k) = by_id.get_key_value(id.as_str()).map(|(k, _)| *k) {
                        rank.entry(k).or_insert(n);
                    }
                }
            }
        }
        let mut items: HashMap<String, Vec<&str>> = HashMap::new();
        let mut loose = Vec::new();
        for n in &all {
            let id = node_id(n);
            if id == tree.director || matches!(tree::node_type(n), "start" | "end") {
                continue;
            }
            match tree.branch_at(id) {
                Some(at) => items.entry(format!("{}|{}", at.home, at.id)).or_default().push(id),
                None => loose.push(id),
            }
        }
        let mut d = TidyByDepartment {
            f,
            tree,
            by_id,
            rank,
            items,
            loose,
            keep: layout_edges(f).into_iter().map(|(a, b)| format!("{a}>{b}")).collect(),
            flows: edges(f).into_iter().filter(|e| edge_kind(e) != "note").collect(),
        };
        d.flows.retain(|e| d.by_id.contains_key(source(e)) && d.by_id.contains_key(target(e)));
        let mut items = std::mem::take(&mut d.items);
        for list in items.values_mut() {
            list.sort_by_key(|id| d.rank_of(id));
        }
        d.items = items;
        d
    }

    fn rank_of(&self, id: &str) -> usize {
        self.rank.get(id).copied().unwrap_or(1_000_000_000)
    }

    fn is_dept(&self, id: &str) -> bool {
        tree::is_manager_node(self.by_id.get(id).copied()) && self.tree.manager(id).is_some()
    }

    /// The item of a branch that holds a step: the step, or the department inside the branch that holds it.
    fn rep_in(&self, key: &str, id: &str) -> Option<String> {
        let mut x = id.to_string();
        for _ in 0..80 {
            let at = self.tree.branch_at(&x)?;
            if format!("{}|{}", at.home, at.id) == key {
                return Some(x);
            }
            x = at.home.clone();
        }
        None
    }

    /// The departments a step is in, innermost first (a manager is in its own).
    fn chain(&self, id: &str) -> Vec<String> {
        let mut out = if self.is_dept(id) { vec![id.to_string()] } else { Vec::new() };
        let mut at = self.tree.branch_at(id);
        let mut guard = 0;
        while let Some(a) = at.filter(|_| guard < 80) {
            if self.is_dept(&a.home) {
                out.push(a.home.clone());
            }
            at = self.tree.branch_at(&a.home);
            guard += 1;
        }
        out
    }

    fn common(&self, a: &str, b: &str) -> String {
        let cb = self.chain(b);
        self.chain(a).into_iter().find(|h| cb.contains(h)).unwrap_or_default()
    }

    /// A department's lanes: the connections back up inside it (its returns, its loops).
    fn lanes_of(&self, m: &str) -> usize {
        self.flows
            .iter()
            .filter(|e| tree::source_handle(e) != "finish" && (target(e) == m || !self.keep.contains(&format!("{}>{}", source(e), target(e)))) && self.common(source(e), target(e)) == m)
            .count()
    }

    fn width_of(&self, id: &str) -> f64 {
        layout_width_of(self.f, self.by_id[id])
    }

    fn branch_box(&self, key: &str, seen: &HashSet<&'a str>) -> Option<Block<'a>> {
        let ids: Vec<&'a str> = self.items.get(key).cloned().unwrap_or_default();
        if ids.is_empty() {
            return None;
        }
        let mut boxes: HashMap<&'a str, Block<'a>> = HashMap::new();
        for &id in &ids {
            boxes.insert(id, if self.is_dept(id) { self.dept_box(id, seen) } else { Block::Node(id) });
        }
        // Layers by the longest way in, over the connections that read forward.
        let mut next: HashMap<&str, Vec<&'a str>> = ids.iter().map(|id| (*id, Vec::new())).collect();
        let mut prev: HashMap<&str, Vec<&'a str>> = ids.iter().map(|id| (*id, Vec::new())).collect();
        for e in &self.flows {
            if !self.keep.contains(&format!("{}>{}", source(e), target(e))) {
                continue;
            }
            let (Some(a), Some(b)) = (self.rep_in(key, source(e)), self.rep_in(key, target(e))) else { continue };
            let (Some(&a), Some(&b)) = (ids.iter().find(|x| **x == a), ids.iter().find(|x| **x == b)) else { continue };
            if a != b {
                if !next[a].contains(&b) {
                    next.get_mut(a).unwrap().push(b);
                }
                if !prev[b].contains(&a) {
                    prev.get_mut(b).unwrap().push(a);
                }
            }
        }
        let mut layer: HashMap<&str, usize> = ids.iter().map(|id| (*id, 0)).collect();
        let (mut moved, mut round) = (true, 0);
        while moved && round < ids.len() + 2 {
            moved = false;
            for a in &ids {
                for b in &next[a] {
                    if layer[b] < layer[a] + 1 {
                        let v = layer[a] + 1;
                        layer.insert(*b, v);
                        moved = true;
                    }
                }
            }
            round += 1;
        }
        let mut rows: Vec<Vec<&'a str>> = Vec::new();
        for &id in &ids {
            let l = layer[id];
            while rows.len() <= l {
                rows.push(Vec::new());
            }
            rows[l].push(id);
        }
        let mut shown: Vec<Vec<&'a str>> = rows.into_iter().filter(|r| !r.is_empty()).collect();
        // Each row in the order of the row above it (where its steps come from).
        for r in 1..shown.len() {
            let above: HashMap<&str, usize> = shown[r - 1].iter().enumerate().map(|(i, id)| (*id, i)).collect();
            let mid = |id: &str| {
                let ps: Vec<usize> = prev[id].iter().filter_map(|q| above.get(q).copied()).collect();
                if ps.is_empty() { 1e6 } else { ps.iter().sum::<usize>() as f64 / ps.len() as f64 }
            };
            shown[r].sort_by(|a, b| mid(*a).total_cmp(&mid(*b)).then(self.rank_of(a).cmp(&self.rank_of(b))));
        }
        let row_w: Vec<f64> = shown.iter().map(|r| r.iter().map(|id| boxes[id].w()).sum::<f64>() + (r.len() as f64 - 1.0) * GX).collect();
        let row_h: Vec<f64> = shown.iter().map(|r| r.iter().map(|id| boxes[id].h()).fold(f64::NEG_INFINITY, f64::max)).collect();
        // A branch that starts with an open department and goes on after its Finish: the steps after it stand in a
        // column to the frame's right, from its manager's row.
        let head = shown[0].len() == 1 && self.is_dept(shown[0][0]) && shown.len() > 1;
        if head {
            let first = &boxes[shown[0][0]];
            let tail_w = row_w[1..].iter().copied().fold(f64::NEG_INFINITY, f64::max);
            let tail_h = row_h[1..].iter().sum::<f64>() + (shown.len() as f64 - 2.0) * GY;
            let (w, h) = (first.w() + BUS + tail_w, first.h().max(PAD + HEAD + tail_h));
            return Some(Block::Rows { shown, boxes, row_w, row_h, head, tail_w, w, h });
        }
        let w = row_w.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        let h = row_h.iter().sum::<f64>() + (shown.len() as f64 - 1.0) * GY;
        Some(Block::Rows { shown, boxes, row_w, row_h, head, tail_w: 0.0, w, h })
    }

    fn dept_box(&self, m: &'a str, seen: &HashSet<&'a str>) -> Block<'a> {
        if seen.contains(m) {
            return Block::Node(m);
        }
        let mut inner = seen.clone();
        inner.insert(m);
        let info = self.tree.manager(m).expect("a department is a manager of the walk");
        let kids: Vec<Block<'a>> = info.branches.iter().filter_map(|b| self.branch_box(&format!("{m}|{}", b.id), &inner)).collect();
        let kids_w = kids.iter().map(Block::w).sum::<f64>() + (kids.len() as f64 - 1.0).max(0.0) * GX;
        let kids_h = kids.iter().map(Block::h).fold(0.0, f64::max);
        let cw = W.max(kids_w);
        let ch = H + if kids.is_empty() { 0.0 } else { GY + kids_h };
        let lanes = self.lanes_of(m);
        let pad_r = PAD + if lanes > 0 { LANE0 + lanes as f64 * LANE } else { 0.0 };
        // Room for its small box too: closed, it stands 16 left of its manager and as wide as CLOSED_W.
        let mgr_at = PAD + (cw - W) / 2.0 + (W - self.width_of(m)) / 2.0;
        let w = (cw + PAD + pad_r).max((mgr_at - PAD + CLOSED_W).ceil());
        let h = (ch + PAD * 2.0 + HEAD).max(CLOSED_H);
        Block::Dept { m, cw, kids_w, kids, w, h }
    }

    fn place(&self, b: &Block, x: f64, y: f64, pos: &mut HashMap<String, (f64, f64)>) {
        match b {
            Block::Node(id) => {
                pos.insert(id.to_string(), (js_round(x + (W - self.width_of(id)) / 2.0), js_round(y)));
            }
            Block::Dept { m, cw, kids_w, kids, .. } => {
                let (ix, iy) = (x + PAD, y + PAD + HEAD);
                self.place(&Block::Node(*m), ix + (cw - W) / 2.0, iy, pos);
                let mut kx = ix + (cw - kids_w) / 2.0;
                for k in kids {
                    self.place(k, kx, iy + H + GY, pos);
                    kx += k.w() + GX;
                }
            }
            Block::Rows { shown, boxes, row_w, row_h, head, tail_w, w, .. } => {
                let mut cy = y;
                let mut from = 0;
                let mut left = x;
                let mut room = *w;
                if *head {
                    let first = &boxes[shown[0][0]];
                    self.place(first, x, y, pos);
                    cy = y + PAD + HEAD;
                    from = 1;
                    left = x + first.w() + BUS;
                    room = *tail_w;
                }
                for i in from..shown.len() {
                    let mut cx = left + (room - row_w[i]) / 2.0;
                    for id in &shown[i] {
                        let b = &boxes[id];
                        self.place(b, cx, cy, pos);
                        cx += b.w() + GX;
                    }
                    cy += row_h[i] + GY;
                }
            }
        }
    }

    fn positions(&self) -> HashMap<String, (f64, f64)> {
        let d = self.tree.director.as_str();
        let mut pos: HashMap<String, (f64, f64)> = HashMap::new();
        let root: HashSet<&str> = self.by_id.get_key_value(d).map(|(k, _)| *k).into_iter().collect();
        let (mut big, mut small) = (Vec::new(), Vec::new());
        for b in self.tree.manager(d).map(|m| m.branches.as_slice()).unwrap_or(&[]) {
            let key = format!("{d}|{}", b.id);
            let ids = self.items.get(&key).cloned().unwrap_or_default();
            // A department in the branch: the left column; the Director's own steps (one or several): on the right.
            let Some(block) = self.branch_box(&key, &root) else { continue };
            if ids.iter().any(|id| self.is_dept(id)) { big.push(block) } else { small.push(block) }
        }
        let left_w = big.iter().map(Block::w).fold(0.0, f64::max);
        let dir_x = if big.is_empty() { 0.0 } else { (W + GX).max(left_w - W) };
        let right_x = dir_x + W + BUS;
        pos.insert(d.to_string(), (dir_x, 0.0));
        let all = nodes(self.f);
        if let Some(s) = all.iter().find(|n| tree::node_type(n) == "start") {
            pos.insert(node_id(s).to_string(), (dir_x, -(H + GY)));
        }
        if let Some(e) = all.iter().find(|n| tree::node_type(n) == "end") {
            pos.insert(node_id(e).to_string(), (dir_x - GX - W, 0.0));
        }
        let (mut y, mut bottom) = (H + DIR_GAP, H);
        for b in &big {
            self.place(b, 0.0, y, &mut pos);
            y += b.h() + BLOCK_GAP;
            bottom = bottom.max(y - BLOCK_GAP);
        }
        y = H + DIR_GAP;
        for b in &small {
            self.place(b, right_x, y, &mut pos);
            y += b.h() + ROW_GAP;
            bottom = bottom.max(y - ROW_GAP);
        }
        // Steps the Director's branches do not reach: a row of their own under everything.
        let mut loose = self.loose.clone();
        loose.sort_by_key(|id| self.rank_of(id));
        for (i, id) in loose.into_iter().enumerate() {
            pos.entry(id.to_string()).or_insert((i as f64 * (W + GX), bottom + BLOCK_GAP));
        }
        pos
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::{android, json};

    // FactoryCanvasTest "Tidy gives the server's positions for every factory, whatever is closed" and
    // FactoryBranchesTest "Tidy gives the server's positions, the open sizes whatever is closed".
    #[test]
    fn layout_fixture() {
        let data = android("factory-layout.json");
        let cases = data["cases"].as_array().unwrap();
        assert!(cases.len() >= 10);
        let (mut wrong, mut n) = (Vec::new(), 0);
        for c in cases {
            let name = c["name"].as_str().unwrap();
            let want = c["positions"].as_object().unwrap();
            let got = tidy_positions(&c["factory"]);
            n += 1;
            if got.len() != want.len() {
                wrong.push(format!("{name}: {} positions, want {}", got.len(), want.len()));
            }
            for (id, x, y) in &got {
                n += 1;
                let w = &want[id.as_str()];
                if w["x"].as_f64() != Some(*x) || w["y"].as_f64() != Some(*y) {
                    wrong.push(format!("{name}: {id} at ({x}, {y}), want ({}, {})", w["x"], w["y"]));
                }
            }
        }
        // A tidied factory tidied again stays where it is (the canvas's cases are tidied, some then closed).
        let canvas = android("factory-canvas.json");
        for (key, f) in canvas["factories"].as_object().unwrap() {
            for (id, x, y) in tidy_positions(f) {
                n += 1;
                let (sx, sy) = tree::position(tree::node(f, &id).unwrap());
                if (sx, sy) != (x, y) {
                    wrong.push(format!("{key}: {id} moves from ({sx}, {sy}) to ({x}, {y})"));
                }
            }
        }
        // The Finish onward example: End beside the Director, the steps after Web shell's Finish in a column to its right.
        let onward: HashMap<String, (f64, f64)> = tidy_positions(&json("factory-finish-onward.json")).into_iter().map(|(id, x, y)| (id, (x, y))).collect();
        n += 1;
        if !(onward["dir"].1 == onward["end"].1 && onward["end"].0 < onward["dir"].0 && onward["webtester"].0 > onward["paneldev"].0 && onward["dOk"].1 > onward["webtester"].1) {
            wrong.push(format!("finish onward: {onward:?}"));
        }
        assert!(wrong.is_empty(), "{} of {n} wrong:\n{:#?}", wrong.len(), wrong.iter().take(40).collect::<Vec<_>>());
    }

    // A factory without managers is laid out as before, every step on its own spot; Tidy changes the positions only.
    #[test]
    fn plain_layout_keeps_the_rest() {
        let mut f = android("factory-template-pair.json")["factory"].clone();
        f["future"] = serde_json::json!({ "kept": 1 });
        f["nodes"][1]["somethingNew"] = serde_json::json!("kept");
        let laid = layout_factory(&f);
        let spots: HashSet<String> = nodes(&laid).iter().map(|n| n["position"].to_string()).collect();
        assert_eq!(spots.len(), nodes(&f).len());
        assert!(super::super::tree::departments(&f).is_empty());
        let mut back = laid.clone();
        for (a, b) in back["nodes"].as_array_mut().unwrap().iter_mut().zip(f["nodes"].as_array().unwrap()) {
            a["position"] = b["position"].clone();
        }
        assert_eq!(back, f);
        assert_eq!(nodes(&laid).iter().map(|n| node_id(n)).collect::<Vec<_>>(), nodes(&f).iter().map(|n| node_id(n)).collect::<Vec<_>>());
    }
}
