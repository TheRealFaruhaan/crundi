//! Ports the graph component's layout (D6; redesign-8-3.md 9.6) from app/vendor/crundi-native-widgets.js:
//! graphNodeSize, layoutGraph and the edge label's place, labelAt (Android's NativeGraphLayout.kt), held position
//! for position by scripts/fixtures/native-widgets/graph-layout.json, every graph.
//!
//! Longest-path layers (back edges, found by a depth-first walk in input order, left out), one barycentre pass down
//! and one up, ties by input order; layers 48 apart, nodes 16 apart, each layer centred on the widest. Integer
//! positions; an edge's points may be halves.
//!
//! Left to the caller: only the first 60 nodes and 120 edges are given to it, taken before repeated ids go.

use serde_json::Value;

pub const LAYER_GAP: i64 = 48;
pub const NODE_GAP: i64 = 16;
pub const ELBOW: f64 = 24.0;

/// A node as the layout needs it: its id and the words drawn (templates filled), and its tone.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct GraphNode {
    pub id: String,
    pub title: String,
    pub sub: String,
    pub tone: Option<String>,
}

/// An edge between two ids.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct GraphEdge {
    pub from: String,
    pub to: String,
    pub label: Option<String>,
}

/// JavaScript's String(x) for an id: a string as is, a number or boolean as written; none for null.
fn id_text(v: &Value) -> Option<String> {
    match v {
        Value::Null => None,
        Value::String(s) => Some(s.clone()),
        x => Some(x.to_string()),
    }
}

fn words(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        x => x.to_string(),
    }
}

impl GraphNode {
    /// From `{ id, title, sub, tone }` with its words as written (null with no id).
    pub fn from_json(v: &Value) -> Option<Self> {
        Some(GraphNode {
            id: id_text(v.get("id")?)?,
            title: v.get("title").map(words).unwrap_or_default(),
            sub: v.get("sub").map(words).unwrap_or_default(),
            tone: v.get("tone").and_then(Value::as_str).map(String::from),
        })
    }
}

impl GraphEdge {
    /// From `{ from, to, label }` (an end that is null names no node).
    pub fn from_json(v: &Value) -> Self {
        let end = |k: &str| v.get(k).and_then(id_text).unwrap_or_else(|| "undefined".into());
        GraphEdge { from: end("from"), to: end("to"), label: v.get("label").filter(|l| !l.is_null()).map(words) }
    }
}

/// A placed node.
#[derive(Clone, Debug, PartialEq)]
pub struct PlacedNode {
    pub id: String,
    pub x: i64,
    pub y: i64,
    pub w: i64,
    pub h: i64,
    pub layer: usize,
}

/// A routed edge: its points from the source to the target.
#[derive(Clone, Debug, PartialEq)]
pub struct Route {
    pub from: String,
    pub to: String,
    pub label: Option<String>,
    pub points: Vec<(f64, f64)>,
}

/// A laid out graph.
#[derive(Clone, Debug, PartialEq)]
pub struct GraphLayout {
    pub width: i64,
    pub height: i64,
    pub nodes: Vec<PlacedNode>,
    pub edges: Vec<Route>,
}

/// A node's size (graphNodeSize): 120 to 180 wide by its longer line (7 a character, 14 more for a tone's dot,
/// rounded up to 4), 40 high, 52 with a second line.
pub fn graph_node_size(n: &GraphNode) -> (i64, i64) {
    let dot = if n.tone.as_deref().is_some_and(|t| !t.is_empty() && t != "default") { 14 } else { 0 };
    let len = n.title.chars().count().max(n.sub.chars().count()) as i64;
    let w = ((24 + dot + 7 * len + 3) / 4 * 4).clamp(120, 180);
    (w, if n.sub.is_empty() { 40 } else { 52 })
}

struct Node {
    idx: usize,
    w: i64,
    h: i64,
    layer: usize,
    x: i64,
    y: i64,
    out: Vec<usize>,
    inn: Vec<usize>,
}

struct Edge {
    a: usize,
    b: usize,
    back: bool,
}

/// Lays out a graph (layoutGraph); `direction` "tb" is top to bottom, anything else left to right. Repeated ids
/// keep the first, self edges and edges to unknown ids are dropped.
pub fn layout_graph(nodes: &[GraphNode], edges: &[GraphEdge], direction: &str) -> GraphLayout {
    let mut list: Vec<Node> = Vec::new();
    let mut ids: Vec<&str> = Vec::new();
    let mut by_id = std::collections::HashMap::new();
    for n in nodes {
        if by_id.contains_key(n.id.as_str()) {
            continue;
        }
        let (w, h) = graph_node_size(n);
        by_id.insert(n.id.as_str(), list.len());
        ids.push(&n.id);
        list.push(Node { idx: list.len(), w, h, layer: 0, x: 0, y: 0, out: Vec::new(), inn: Vec::new() });
    }
    let mut es: Vec<Edge> = Vec::new();
    let mut labels: Vec<Option<String>> = Vec::new();
    for e in edges {
        let (Some(&a), Some(&b)) = (by_id.get(e.from.as_str()), by_id.get(e.to.as_str())) else { continue };
        if a == b {
            continue;
        }
        list[a].out.push(es.len());
        es.push(Edge { a, b, back: false });
        labels.push(e.label.clone());
    }
    // Back edges: a depth-first walk from each node in input order, out-edges in input order (1 on the stack, 2 done).
    let mut mark = vec![0u8; list.len()];
    for start in 0..list.len() {
        if mark[start] != 0 {
            continue;
        }
        let mut stack = vec![(start, 0usize)];
        mark[start] = 1;
        while let Some(top) = stack.last_mut() {
            let (n, i) = *top;
            if i >= list[n].out.len() {
                mark[n] = 2;
                stack.pop();
                continue;
            }
            top.1 += 1;
            let e = list[n].out[i];
            let b = es[e].b;
            match mark[b] {
                1 => es[e].back = true,
                0 => {
                    mark[b] = 1;
                    stack.push((b, 0));
                }
                _ => {}
            }
        }
    }
    for (i, e) in es.iter().enumerate() {
        if !e.back {
            list[e.b].inn.push(i);
        }
    }
    // Longest-path layers, in topological order.
    let mut indeg: Vec<usize> = list.iter().map(|n| n.inn.len()).collect();
    let mut queue: Vec<usize> = (0..list.len()).filter(|&n| indeg[n] == 0).collect();
    let mut qi = 0;
    while qi < queue.len() {
        let u = queue[qi];
        qi += 1;
        for k in 0..list[u].out.len() {
            let e = &es[list[u].out[k]];
            if e.back {
                continue;
            }
            let b = e.b;
            list[b].layer = list[b].layer.max(list[u].layer + 1);
            indeg[b] -= 1;
            if indeg[b] == 0 {
                queue.push(b);
            }
        }
    }
    let layer_count = list.iter().map(|n| n.layer + 1).max().unwrap_or(0);
    let mut layers: Vec<Vec<usize>> = vec![Vec::new(); layer_count];
    for (i, n) in list.iter().enumerate() {
        layers[n.layer].push(i);
    }
    let mut pos = vec![0usize; list.len()];
    for l in &layers {
        for (i, &n) in l.iter().enumerate() {
            pos[n] = i;
        }
    }
    let order = |layer: &mut [usize], pos: &mut [usize], nb: &dyn Fn(usize) -> Vec<usize>| {
        let bary: Vec<(usize, f64)> = layer
            .iter()
            .map(|&n| {
                let ns = nb(n);
                (n, if ns.is_empty() { pos[n] as f64 } else { ns.iter().map(|&m| pos[m] as f64).sum::<f64>() / ns.len() as f64 })
            })
            .collect();
        let of = |n: usize| bary.iter().find(|b| b.0 == n).map_or(0.0, |b| b.1);
        layer.sort_by(|&x, &y| of(x).partial_cmp(&of(y)).unwrap_or(std::cmp::Ordering::Equal).then(list[x].idx.cmp(&list[y].idx)));
        for (i, &n) in layer.iter().enumerate() {
            pos[n] = i;
        }
    };
    let preds = |n: usize| list[n].inn.iter().map(|&e| es[e].a).collect::<Vec<_>>();
    let succs = |n: usize| list[n].out.iter().filter(|&&e| !es[e].back).map(|&e| es[e].b).collect::<Vec<_>>();
    for layer in layers.iter_mut().skip(1) {
        order(layer.as_mut_slice(), &mut pos, &preds);
    }
    for layer in layers.iter_mut().rev().skip(1) {
        order(layer.as_mut_slice(), &mut pos, &succs);
    }
    // Positions.
    let lr = direction != "tb";
    let gaps = |len: usize| NODE_GAP * len.saturating_sub(1) as i64;
    let (width, height);
    if lr {
        let spans: Vec<i64> = layers.iter().map(|l| l.iter().map(|&n| list[n].h).sum::<i64>() + gaps(l.len())).collect();
        height = spans.iter().copied().max().unwrap_or(0).max(0);
        let mut x = 0;
        for (l, layer) in layers.iter().enumerate() {
            let lw = layer.iter().map(|&n| list[n].w).max().unwrap_or(0);
            let mut y = (height - spans[l]).div_euclid(2);
            for &n in layer {
                list[n].x = x + (lw - list[n].w).div_euclid(2);
                list[n].y = y;
                y += list[n].h + NODE_GAP;
            }
            x += lw + LAYER_GAP;
        }
        width = if layer_count > 0 { x - LAYER_GAP } else { 0 };
    } else {
        let spans: Vec<i64> = layers.iter().map(|l| l.iter().map(|&n| list[n].w).sum::<i64>() + gaps(l.len())).collect();
        width = spans.iter().copied().max().unwrap_or(0).max(0);
        let mut y = 0;
        for (l, layer) in layers.iter().enumerate() {
            let lh = layer.iter().map(|&n| list[n].h).max().unwrap_or(0);
            let mut x = (width - spans[l]).div_euclid(2);
            for &n in layer {
                list[n].x = x;
                list[n].y = y + (lh - list[n].h).div_euclid(2);
                x += list[n].w + NODE_GAP;
            }
            y += lh + LAYER_GAP;
        }
        height = if layer_count > 0 { y - LAYER_GAP } else { 0 };
    }
    let routes = es.iter().zip(labels).map(|(e, label)| Route { from: ids[e.a].to_string(), to: ids[e.b].to_string(), label, points: route(&list[e.a], &list[e.b], lr) }).collect();
    GraphLayout {
        width,
        height,
        nodes: list.iter().enumerate().map(|(i, n)| PlacedNode { id: ids[i].to_string(), x: n.x, y: n.y, w: n.w, h: n.h, layer: n.layer }).collect(),
        edges: routes,
    }
}

/// An edge's points: forward ones with one elbow in the gap before the target (straight when level); back up a
/// layer, routed as forward and reversed; within a layer, the facing sides' middles.
fn route(a: &Node, b: &Node, lr: bool) -> Vec<(f64, f64)> {
    let (ax, ay, aw, ah) = (a.x as f64, a.y as f64, a.w as f64, a.h as f64);
    let (bx, by, bw, bh) = (b.x as f64, b.y as f64, b.w as f64, b.h as f64);
    if b.layer > a.layer {
        if lr {
            let (s, t) = ((ax + aw, ay + ah / 2.0), (bx, by + bh / 2.0));
            if s.1 == t.1 {
                return vec![s, t];
            }
            let mx = t.0 - ELBOW;
            return vec![s, (mx, s.1), (mx, t.1), t];
        }
        let (s, t) = ((ax + aw / 2.0, ay + ah), (bx + bw / 2.0, by));
        if s.0 == t.0 {
            return vec![s, t];
        }
        let my = t.1 - ELBOW;
        return vec![s, (s.0, my), (t.0, my), t];
    }
    if b.layer < a.layer {
        let mut r = route(b, a, lr);
        r.reverse();
        return r;
    }
    if lr {
        let down = a.y < b.y;
        return vec![(ax + aw / 2.0, if down { ay + ah } else { ay }), (bx + bw / 2.0, if down { by } else { by + bh })];
    }
    let right = a.x < b.x;
    vec![(if right { ax + aw } else { ax }, ay + ah / 2.0), (if right { bx } else { bx + bw }, by + bh / 2.0)]
}

/// Where an edge's label `w` wide sits (labelAt): the middle of the edge's longest leg; on the leg into the node,
/// moved back so its box stops 8 before the end (as far as the leg allows). Rounded as JavaScript's Math.round.
pub fn label_at(points: &[(f64, f64)], w: f64) -> (f64, f64) {
    if points.len() < 2 {
        return points.first().copied().unwrap_or((0.0, 0.0));
    }
    let (mut best, mut len) = (0, -1.0);
    for i in 0..points.len() - 1 {
        let d = (points[i + 1].0 - points[i].0).hypot(points[i + 1].1 - points[i].1);
        if d > len {
            len = d;
            best = i;
        }
    }
    let (a, b) = (points[best], points[best + 1]);
    let mut k = 0.5;
    if best == points.len() - 2 && len > 0.0 {
        // The box's far end at k·len + w/2 on a level leg; an upright one holds 16, so half that.
        let half = if (b.0 - a.0).abs() >= (b.1 - a.1).abs() { w / 2.0 } else { 8.0 };
        k = (half / len).max((0.5f64).min((len - 8.0 - half) / len));
    }
    let r = |x: f64| (x + 0.5).floor();
    (r(a.0 + (b.0 - a.0) * k), r(a.1 + (b.1 - a.1) * k))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::{json, near};

    #[test]
    fn graph_layout_fixture() {
        let f = json("native-widgets/graph-layout.json");
        let mut wrong = Vec::new();
        let mut n = 0;
        for g in f["graphs"].as_array().unwrap() {
            n += 1;
            let name = g["name"].as_str().unwrap();
            let nodes: Vec<GraphNode> = g["nodes"].as_array().unwrap().iter().filter_map(GraphNode::from_json).collect();
            let edges: Vec<GraphEdge> = g["edges"].as_array().unwrap().iter().map(GraphEdge::from_json).collect();
            let got = layout_graph(&nodes, &edges, g["direction"].as_str().unwrap_or("lr"));
            let want = &g["expect"];
            if (got.width, got.height) != (want["width"].as_i64().unwrap(), want["height"].as_i64().unwrap()) {
                wrong.push(format!("{name}: {} × {}", got.width, got.height));
            }
            let wn: Vec<PlacedNode> = want["nodes"]
                .as_array()
                .unwrap()
                .iter()
                .map(|v| PlacedNode {
                    id: v["id"].as_str().unwrap().into(),
                    x: v["x"].as_i64().unwrap(),
                    y: v["y"].as_i64().unwrap(),
                    w: v["w"].as_i64().unwrap(),
                    h: v["h"].as_i64().unwrap(),
                    layer: v["layer"].as_u64().unwrap() as usize,
                })
                .collect();
            if got.nodes != wn {
                wrong.push(format!("{name}: nodes {:?}", got.nodes));
            }
            let we = want["edges"].as_array().unwrap();
            let same = we.len() == got.edges.len()
                && we.iter().zip(&got.edges).all(|(w, e)| {
                    let pts = w["points"].as_array().unwrap();
                    w["from"] == e.from.as_str()
                        && w["to"] == e.to.as_str()
                        && w.get("label").and_then(Value::as_str) == e.label.as_deref()
                        && pts.len() == e.points.len()
                        && pts.iter().zip(&e.points).all(|(p, q)| near(p[0].as_f64().unwrap(), q.0) && near(p[1].as_f64().unwrap(), q.1))
                });
            if !same {
                wrong.push(format!("{name}: edges {:?}", got.edges));
            }
        }
        assert!(wrong.is_empty(), "{} of {n} graphs wrong:\n{}", wrong.len(), wrong.join("\n"));
        assert_eq!(n, 10);
    }

    #[test]
    fn node_sizes() {
        let n = |title: &str, sub: &str, tone: Option<&str>| graph_node_size(&GraphNode { id: "a".into(), title: title.into(), sub: sub.into(), tone: tone.map(String::from) });
        assert_eq!(n("Alone", "", None), (120, 40));
        // 24 + 14 + 7 × 14 = 136.
        assert_eq!(n("Fourteen chars", "x", Some("ok")), (136, 52));
        assert_eq!(n("Fourteen chars", "", Some("default")), (124, 40));
        assert_eq!(n(&"x".repeat(40), "", None), (180, 40));
        assert_eq!(layout_graph(&[], &[], "lr"), GraphLayout { width: 0, height: 0, nodes: vec![], edges: vec![] });
    }

    #[test]
    fn edge_labels_sit_on_the_longest_leg() {
        // A level edge 100 long, a label 20 wide: the middle.
        assert_eq!(label_at(&[(0.0, 0.0), (100.0, 0.0)], 20.0), (50.0, 0.0));
        // A short last leg: pulled back so the box stops 8 before the end, but not before the start.
        assert_eq!(label_at(&[(0.0, 0.0), (100.0, 0.0)], 90.0), (47.0, 0.0));
        assert_eq!(label_at(&[(0.0, 0.0), (40.0, 0.0)], 60.0), (30.0, 0.0));
        // An upright last leg holds the box's 16, so half of that.
        assert_eq!(label_at(&[(0.0, 0.0), (0.0, 30.0)], 40.0), (0.0, 14.0));
        // The longest leg is not the last: its middle.
        assert_eq!(label_at(&[(0.0, 0.0), (0.0, 80.0), (10.0, 80.0)], 30.0), (0.0, 40.0));
        assert_eq!(label_at(&[(7.0, 9.0)], 10.0), (7.0, 9.0));
    }
}
