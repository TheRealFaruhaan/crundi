//! Where everything on the factory canvas lies, worked out without drawing: Android's FactoryGraphModel (GraphModel,
//! GraphSize, nodeIssues), which is tools/factory-flow/src/convert.js toFlow step for step. For a factory with the
//! given departments closed (and a step being dragged, and a Dry run's holders): every step's box and its handles,
//! the department frames (a closed one its small box) with their heads' widths, the Director's frame round the
//! whole factory, and every connection's route as drawn with its lane, its runs and its words. In the units the
//! factory stores its positions in. Held by every case of android/app/src/test/resources/api/factory-canvas.json,
//! as FactoryCanvasTest.kt checks it, and FactoryBranchesTest.kt's canvas cases.
//!
//! A connection back up the flow runs in a lane past the right of the department both its ends are in, the
//! Director's lanes past everything; a line that would cut through a frame or a step goes round on a clear line;
//! the words on a line never cover a step, other words or a frame's border, nor in the editor the card of errors
//! beside a step. Who holds a step in a Dry run is said
//! in the step itself (F247): it moves nothing. A node kind this client does not know is a plain box without
//! outputs, as the web draws it; the definition is only read.

use serde_json::Value;
use std::collections::{HashMap, HashSet};

use super::route::{js_hypot, js_round, loop_points, middle_of, ortho_route, p, route_ok, run_ok, simplify, smooth_step, Bounds, Handle, RuleFrame, Rules, Side, KEEP, P};
use super::tree::{self, branch_tree, departments, edge_kind, js_len, node_id, source, source_handle, target, Department, Departments};
use super::words::{edge_role, hold_words, place_line_words, place_side_words, words_width, PlainLine, Role, RoleKind, Room, SideLine, SideWords, SIDE_IN, WORDS_GAP, WORDS_H};

/// The slot Tidy keeps for a node (factory-model.js LAYOUT.W).
pub const SLOT: f64 = 200.0;
/// A closed department's box (convert.js CLOSED_W, CLOSED_H); 22 taller with a warning line.
pub const CLOSED_W: f64 = 400.0;
pub const CLOSED_H: f64 = 96.0;
pub const CLOSED_WARN_H: f64 = 118.0;
/// How far a loop runs under its source and over its target before it turns.
pub const LOOP_DROP: f64 = 16.0;
/// How far outside a node's edge a handle's point is (React Flow's 8 px handle and its border).
pub const HANDLE_OFF: f64 = 3.0;
const PAD: f64 = 16.0;
const HEAD: f64 = 44.0;
const LANE: f64 = 24.0;
/// How far the Director's own Finish leaves it and comes in over the Result (the others: 16).
const FINISH_OFF: f64 = 28.0;
/// A card of errors beside its step (nodes.jsx IssueMark, .ff-icard): 8 right of it, 148 wide, 14 and 16 for each line
/// of 17 letters high.
const CARD_OFF: f64 = 8.0;
const CARD_W: f64 = 148.0;
const DIRECTOR_SUB: &str = "The Director's department, the whole factory";

/// A rect: left, top, width, height.
#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl Rect {
    /// Its right edge.
    pub fn r(&self) -> f64 {
        self.x + self.w
    }
    /// Its bottom edge.
    pub fn b(&self) -> f64 {
        self.y + self.h
    }
    /// Its centre's x.
    pub fn cx(&self) -> f64 {
        self.x + self.w / 2.0
    }
    /// Its centre's y.
    pub fn cy(&self) -> f64 {
        self.y + self.h / 2.0
    }
    /// Whether `o` lies wholly inside it.
    pub fn holds(&self, o: &Rect) -> bool {
        o.x >= self.x && o.y >= self.y && o.r() <= self.r() && o.b() <= self.b()
    }
    /// Whether the point lies inside it (its edges too).
    pub fn has(&self, q: P) -> bool {
        q.x >= self.x && q.x <= self.r() && q.y >= self.y && q.y <= self.b()
    }
}

/// What kind of step a box is: a kind this client does not know is drawn as a plain box.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum NodeKind {
    Start,
    Director,
    Manager,
    Employee,
    Decision,
    Join,
    Ask,
    Wait,
    End,
    Other(String),
}

impl NodeKind {
    /// The kind of a step of the definition.
    pub fn of(n: &Value) -> Self {
        match tree::node_type(n) {
            "start" => NodeKind::Start,
            "manager" if tree::is_director_node(Some(n)) => NodeKind::Director,
            "manager" => NodeKind::Manager,
            "employee" => NodeKind::Employee,
            "decision" => NodeKind::Decision,
            "join" => NodeKind::Join,
            "ask" => NodeKind::Ask,
            "wait" => NodeKind::Wait,
            "end" => NodeKind::End,
            other => NodeKind::Other(other.to_string()),
        }
    }
}

/// Width and height of a step as the canvas draws it (GraphSize.of): the Director 200 × 56, a manager 200 × 52, a
/// step, an Ask me or the Result 184 × 44, the rest 160 × 32.
pub fn node_size(n: &Value) -> (f64, f64) {
    match NodeKind::of(n) {
        NodeKind::Director => (200.0, 56.0),
        NodeKind::Manager => (200.0, 52.0),
        NodeKind::Employee | NodeKind::Ask | NodeKind::End => (184.0, 44.0),
        _ => (160.0, 32.0),
    }
}

/// What a closed department's box warns of: the message, and whether it is an error; and the first error, which an
/// open step's card says in the editor (none: it has no card).
#[derive(Clone, Debug, PartialEq)]
pub struct NodeIssue {
    pub message: String,
    pub error: bool,
    pub first_error: Option<String>,
}

/// Each step's issue as a closed department's box shows it (nodeIssues): its first warning, else its first error,
/// from a validation (`{ errors, warnings }`, each with nodeId and nodeIds). Its first error is kept beside a warning.
pub fn node_issues(v: &Value) -> HashMap<String, NodeIssue> {
    let mut out: HashMap<String, NodeIssue> = HashMap::new();
    for (list, error) in [("errors", true), ("warnings", false)] {
        for i in tree::items(v, list) {
            let one = i.get("nodeId").and_then(Value::as_str).filter(|s| !s.is_empty());
            let many = i.get("nodeIds").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str);
            for id in one.into_iter().chain(many) {
                let had = out.get(id);
                if had.is_none_or(|had| had.error && !error) {
                    let message = i.get("message").and_then(Value::as_str).unwrap_or("").to_string();
                    let first_error = if error { Some(message.clone()) } else { had.and_then(|h| h.first_error.clone()) };
                    out.insert(id.to_string(), NodeIssue { message, error, first_error });
                }
            }
        }
    }
    out
}

/// What the canvas is drawn for: the departments closed, the steps' issues ([`node_issues`]: a closed box's warning, an
/// open step's card of errors), whether a run is shown (`run`: then no step has such a card), a Dry run's
/// holders (node id, token status; with any, a run is shown), a step being dragged (its id and how far), the lines as they stood before the
/// drag (`draft`: [`Canvas::routes`], so none is searched for on the way), and boxes measured otherwise than [`node_size`].
#[derive(Clone, Debug, Default)]
pub struct CanvasIn {
    pub closed: HashSet<String>,
    pub issues: HashMap<String, NodeIssue>,
    pub run: bool,
    pub tokens: Vec<(String, String)>,
    pub drag: Option<(String, f64, f64)>,
    pub draft: Option<HashMap<String, Vec<P>>>,
    pub sizes: HashMap<String, (f64, f64)>,
}

/// An output's handle on a box: its id and the point a line leaves it at.
#[derive(Clone, Debug, PartialEq)]
pub struct Port {
    pub handle: String,
    pub at: P,
}

/// A step as drawn: its box, its outputs' handles and its input's, and who holds it in a Dry run ("" nobody).
#[derive(Clone, Debug, PartialEq)]
pub struct NodeBox {
    pub id: String,
    pub kind: NodeKind,
    pub rect: Rect,
    pub ports: Vec<Port>,
    pub input: P,
    pub hold: String,
}

/// A frame: a department's (open round its members; closed, its small box at its manager's place) or the
/// Director's round the whole factory (`depth` -1). Its head's words and how wide they may run, and a closed one's
/// warning line (its manager's step's first warning, else its first error).
#[derive(Clone, Debug, PartialEq)]
pub struct FrameBox {
    pub id: String,
    pub depth: i32,
    pub rect: Rect,
    pub closed: bool,
    pub director: bool,
    pub head_w: Option<f64>,
    pub title: String,
    pub sub: String,
    pub warning: String,
    pub warning_error: bool,
    pub hold: String,
}

/// How a line is drawn: down the flow, back up a loop in its lane, back to the manager whose branch it is in, a
/// manager's Finish, a dashed note.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LineKind {
    Flow,
    Loop,
    Return,
    Finish,
    Note,
}

/// A connection as drawn: its ends as drawn (a closed frame stands for what it holds), its output, its kind and role, its
/// words and where they sit (`words_at`), its points as stroked; and toFlow's numbers: its route as found, its
/// lane and the runs to and from it, its words' place on the lane (labelX, labelY) or on the line (wordsX, wordsY).
#[derive(Clone, Debug, PartialEq)]
pub struct Line {
    pub id: String,
    pub source: String,
    pub target: String,
    pub handle: String,
    pub kind: LineKind,
    pub role: RoleKind,
    pub branch: Option<(String, String, String)>,
    pub words: String,
    pub words_at: P,
    pub points: Vec<P>,
    pub route: Option<Vec<P>>,
    pub lane_x: Option<f64>,
    pub lane_idx: Option<usize>,
    pub lane_down: Option<f64>,
    pub lane_up: Option<f64>,
    pub side_words: Option<SideWords>,
    pub words_place: Option<P>,
}

/// The canvas of a factory: steps, frames (shallowest first), the Director's frame, lines, what a closed frame
/// hides (each hidden step to the closed one standing for it), the closed frames shown, every line's route by id,
/// and all that is drawn.
#[derive(Clone, Debug)]
pub struct Canvas {
    pub nodes: Vec<NodeBox>,
    pub frames: Vec<FrameBox>,
    pub director: Option<FrameBox>,
    pub lines: Vec<Line>,
    pub hidden_by: HashMap<String, String>,
    pub closed_shown: Vec<String>,
    pub routes: HashMap<String, Vec<P>>,
    pub bounds: Rect,
}

impl Canvas {
    /// A department's frame as drawn now.
    pub fn frame(&self, id: &str) -> Option<&FrameBox> {
        self.frames.iter().find(|f| f.id == id)
    }
    /// A connection's line.
    pub fn line(&self, id: &str) -> Option<&Line> {
        self.lines.iter().find(|l| l.id == id)
    }
    /// A step's box (none while a closed frame stands for it).
    pub fn node(&self, id: &str) -> Option<&NodeBox> {
        self.nodes.iter().find(|n| n.id == id)
    }
}

/// How wide a frame's head is (convert.js headWidth): the longer of its title (7.6 a letter, and its crown and 6
/// before it but on the Director's) and its sub line (6.8 a letter), at most the frame's width less 64 and `cap`.
pub fn head_width(w: f64, title: &str, sub: &str, director: bool, cap: f64) -> f64 {
    let words = (if director { 0.0 } else { 19.0 } + js_len(title) as f64 * 7.6).max(js_len(sub) as f64 * 6.8);
    (w - 64.0).min(cap).min(words)
}

/// What a frame's head covers (convert.js headRects): its words from 16 in and 10 down to 50 down, and its fold toggle
/// at the top right (the Director's has none).
pub fn head_rects(x: f64, y: f64, w: f64, title: &str, sub: &str, director: bool, head_w: Option<f64>) -> Vec<Bounds> {
    let tw = head_w.unwrap_or_else(|| head_width(w, title, sub, director, f64::INFINITY)) + 4.0;
    let words = Bounds::new(x + 16.0, y + 10.0, x + 16.0 + tw, y + 50.0);
    if director { vec![words] } else { vec![words, Bounds::new(x + w - 40.0, y + 4.0, x + w - 4.0, y + 40.0)] }
}

/// The Director's frame's title (convert.js dirTitle): the factory's name with "(Director)" once.
fn director_title(f: &Value) -> String {
    let name = f.get("name").and_then(Value::as_str).unwrap_or("");
    let t = name.trim_end();
    if t.ends_with("(Director)") {
        return name.to_string();
    }
    format!("{} (Director)", if name.is_empty() { "Untitled factory" } else { name })
}

#[derive(Clone, Copy, Debug)]
struct BoxF {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    closed: bool,
}

impl BoxF {
    fn bounds(&self) -> Bounds {
        Bounds::new(self.x, self.y, self.x + self.w, self.y + self.h)
    }
}

#[derive(Clone, Copy, Debug)]
struct Run {
    down: f64,
    up: f64,
}

struct Ends {
    sx: f64,
    sy: f64,
    tx: f64,
    ty: f64,
    down: f64,
    up: f64,
}

struct Vis<'a> {
    e: &'a Value,
    id: String,
    s: String,
    t: String,
}

/// The factory as it stands for the canvas: who stands for whom, where each thing is and its handles.
struct G<'a> {
    by_id: HashMap<&'a str, &'a Value>,
    deps: Departments,
    rep_of: HashMap<String, String>,
    closed: HashSet<String>,
    opts: &'a CanvasIn,
}

impl G<'_> {
    fn hidden(&self, id: &str) -> bool {
        self.rep_of.get(id).is_none_or(|r| r != id)
    }
    fn shown_closed(&self, id: &str) -> bool {
        self.closed.contains(id) && !self.hidden(id)
    }
    fn pos(&self, id: &str) -> Option<(f64, f64)> {
        let (x, y) = tree::position(self.by_id.get(id)?);
        match &self.opts.drag {
            Some((d, dx, dy)) if d == id => Some((x + dx, y + dy)),
            _ => Some((x, y)),
        }
    }
    fn size_of(&self, id: &str) -> (f64, f64) {
        match (self.opts.sizes.get(id), self.by_id.get(id)) {
            (Some(z), _) => *z,
            (None, Some(n)) => node_size(n),
            _ => (200.0, 56.0),
        }
    }
    fn closed_h(&self, id: &str) -> f64 {
        if self.opts.issues.contains_key(id) { CLOSED_WARN_H } else { CLOSED_H }
    }
    fn z_of(&self, id: &str) -> (f64, f64) {
        if self.shown_closed(id) { (CLOSED_W, self.closed_h(id)) } else { self.size_of(id) }
    }
    /// Where a step's box stands; a closed department's 16 left of its manager and 60 over it.
    fn at(&self, id: &str) -> Option<P> {
        let (x, y) = self.pos(id)?;
        Some(if self.shown_closed(id) { p(x - PAD, y - PAD - HEAD) } else { p(x, y) })
    }
    fn rect_of(&self, id: &str) -> Bounds {
        let q = self.at(id).unwrap_or(p(0.0, 0.0));
        let (w, h) = self.z_of(id);
        Bounds { id: id.to_string(), x0: q.x, y0: q.y, x1: q.x + w, y1: q.y + h }
    }
    /// The bottom outputs at (i + 1) / (n + 1) of the width, the Finish at the middle of the right side, each
    /// HANDLE_OFF outside the edge; the input at the top's middle.
    fn out_pt(&self, id: &str, handle: &str) -> Handle {
        let q = self.at(id).unwrap_or(p(0.0, 0.0));
        let (w, h) = self.z_of(id);
        if handle == "finish" {
            return Handle { x: q.x + w + HANDLE_OFF, y: q.y + h / 2.0, side: Side::Right };
        }
        let outs: Vec<String> = match self.by_id.get(id) {
            Some(n) if !self.shown_closed(id) => tree::outputs_of(n).into_iter().filter(|h| h != "finish").collect(),
            _ => Vec::new(),
        };
        let share = match outs.iter().position(|o| o == handle) {
            Some(i) => (i + 1) as f64 / (outs.len() + 1) as f64,
            None => 0.5,
        };
        Handle { x: q.x + w * share, y: q.y + h + HANDLE_OFF, side: Side::Bottom }
    }
    fn in_pt(&self, id: &str) -> Handle {
        let q = self.at(id).unwrap_or(p(0.0, 0.0));
        let (w, _) = self.z_of(id);
        Handle { x: q.x + w / 2.0, y: q.y - HANDLE_OFF, side: Side::Top }
    }
    /// The departments a step is in, innermost first.
    fn chain_of(&self, id: &str) -> Vec<String> {
        let mut out: Vec<String> = Vec::new();
        let mut h = tree::home_of(&self.deps, id);
        while !h.is_empty() && !out.contains(&h) {
            out.push(h.clone());
            h = self.deps.get(&h).map(|d| d.parent.clone()).unwrap_or_default();
        }
        out
    }
    fn common_home(&self, a: &str, b: &str) -> String {
        let cb = self.chain_of(b);
        self.chain_of(a).into_iter().find(|h| cb.contains(h)).unwrap_or_default()
    }
    fn holds(&self, fid: &str, id: &str) -> bool {
        self.deps.get(fid).is_some_and(|d| fid == id || d.holds(id))
    }
}

fn find_box<'b>(boxes: &'b [(String, BoxF)], id: &str) -> Option<&'b BoxF> {
    boxes.iter().find(|(k, _)| k == id).map(|(_, b)| b)
}

fn by_depth(deps: &Departments, deepest_first: bool) -> Vec<&Department> {
    let mut v: Vec<&Department> = deps.iter().collect();
    if deepest_first { v.sort_by(|a, b| b.depth.cmp(&a.depth)) } else { v.sort_by(|a, b| a.depth.cmp(&b.depth)) }
    v
}

/// The bounds of every step and box, or none.
fn extent_of(steps: &[Bounds], boxes: &[(String, BoxF)]) -> Option<[f64; 4]> {
    let mut r = [f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY];
    for s in steps {
        r = [r[0].min(s.x0), r[1].min(s.y0), r[2].max(s.x1), r[3].max(s.y1)];
    }
    for (_, b) in boxes {
        r = [r[0].min(b.x), r[1].min(b.y), r[2].max(b.x + b.w), r[3].max(b.y + b.h)];
    }
    (r[0] != f64::INFINITY).then_some(r)
}

/// Where a note's words go on its dashed line (toFlow's noteWords): in its middle, else in the nearest free place along
/// it, else beside one of its uprights; clear of every other line where they may be. Rounded as the web's.
fn place_note_words(id: &str, words: &str, pts: &[P], mid: P, runs: &[Bounds], room: &mut Room) -> P {
    let (w, half) = (words_width(words), WORDS_H / 2.0 + WORDS_GAP / 2.0);
    let rect = |q: P| Bounds::new(q.x - w / 2.0 - WORDS_GAP / 2.0, q.y - half, q.x + w / 2.0 + WORDS_GAP / 2.0, q.y + half);
    // Every 4 along the line, the nearest to its middle first; and whether it is on an upright.
    let mut on: Vec<(P, bool)> = Vec::new();
    for s in pts.windows(2) {
        let (a, b) = (s[0], s[1]);
        let n = (js_hypot(b.x - a.x, b.y - a.y) / 4.0).floor().max(1.0);
        on.extend((0..=n as usize).map(|k| (p(a.x + (b.x - a.x) * k as f64 / n, a.y + (b.y - a.y) * k as f64 / n), a.x == b.x)));
    }
    let far = |q: P| js_hypot(q.x - mid.x, q.y - mid.y);
    on.sort_by(|a, b| far(a.0).total_cmp(&far(b.0)));
    let beside = on.iter().filter(|o| o.1).flat_map(|(q, _)| [p(q.x - w / 2.0 - 6.0, q.y), p(q.x + w / 2.0 + 6.0, q.y)]);
    let spots: Vec<P> = std::iter::once(mid).chain(on.iter().map(|o| o.0)).chain(beside).collect();
    let clear = |q: P| !runs.iter().any(|r| r.id != id && r.meets(&rect(q)));
    let at = spots.iter().find(|q| clear(**q) && room.free(&rect(**q))).or_else(|| spots.iter().find(|q| room.free(&rect(**q)))).copied().unwrap_or(mid);
    room.take(rect(at));
    p(js_round(at.x), js_round(at.y))
}

/// The canvas of factory `f` (a definition as GET /api/factories/get gives it) for `opts`.
pub fn canvas(f: &Value, opts: &CanvasIn) -> Canvas {
    let all = tree::nodes(f);
    let deps = departments(f);
    let tree = branch_tree(f, false);
    let branched = tree.uses && !tree.director.is_empty();
    let closed: HashSet<String> = opts.closed.iter().filter(|id| deps.get(id).is_some()).cloned().collect();
    // A node inside a closed department is drawn as that department (the outermost closed one).
    let rep_of: HashMap<String, String> = all
        .iter()
        .map(|n| {
            let id = node_id(n);
            let best = deps.iter().filter(|d| closed.contains(&d.id) && d.holds(id)).min_by_key(|d| d.depth);
            (id.to_string(), best.map_or(id, |d| d.id.as_str()).to_string())
        })
        .collect();
    let g = G { by_id: all.iter().map(|n| (node_id(n), *n)).collect(), deps, rep_of, closed, opts };
    let deps = &g.deps;

    // The connections as drawn: ends moved onto a closed department, the ones inside it gone.
    let mut visible: Vec<Vis> = Vec::new();
    let mut roles: HashMap<String, Role> = HashMap::new();
    for e in tree::edges(f) {
        let (src, tgt) = (source(e), target(e));
        let (Some(s), Some(t)) = (g.rep_of.get(src), g.rep_of.get(tgt)) else { continue };
        let note = edge_kind(e) == "note";
        if s == t && src != tgt && (g.hidden(src) || g.hidden(tgt) || g.shown_closed(s)) {
            continue;
        }
        // Only notes and a department's own Finish leave a closed department.
        if s != src && !note {
            continue;
        }
        if g.shown_closed(s) && s == src && !note && source_handle(e) != "finish" {
            continue;
        }
        let id = node_id(e).to_string();
        roles.insert(id.clone(), edge_role(f, &tree, e));
        visible.push(Vis { e, id, s: s.clone(), t: t.clone() });
    }
    let drawn: Vec<&Vis> = visible.iter().filter(|v| edge_kind(v.e) != "note" && g.at(&v.s).is_some() && g.at(&v.t).is_some()).collect();
    let homes: Vec<String> = drawn.iter().map(|v| g.common_home(&v.s, &v.t)).collect();
    let step_rects: Vec<Bounds> = all.iter().map(|n| node_id(n)).filter(|id| !g.hidden(id) && g.at(id).is_some()).map(|id| g.rect_of(id)).collect();
    let at_y = |id: &str| g.at(id).map_or(0.0, |q| q.y);

    // Loops (connections back up the flow) run in lanes past the right edge of the department both ends are in,
    // else past the right edge of the whole flow.
    let mut backs: Vec<usize> = (0..drawn.len())
        .filter(|&i| {
            let v = drawn[i];
            edge_kind(v.e) == "flow" && source_handle(v.e) != "finish" && at_y(&v.t) < at_y(&v.s) - 20.0
        })
        .collect();
    backs.sort_by(|a, b| at_y(&drawn[*a].s).total_cmp(&at_y(&drawn[*b].s)));
    let mut lanes_in: Vec<(String, Vec<usize>)> = Vec::new();
    for i in backs {
        match lanes_in.iter_mut().find(|(h, _)| *h == homes[i]) {
            Some((_, l)) => l.push(i),
            None => lanes_in.push((homes[i].clone(), vec![i])),
        }
    }
    let loop_ends = |i: usize| {
        let v = drawn[i];
        let (a, b) = (g.out_pt(&v.s, source_handle(v.e)), g.in_pt(&v.t));
        Ends { sx: a.x, sy: a.y, tx: b.x, ty: b.y, down: a.y + LOOP_DROP, up: b.y - LOOP_DROP }
    };
    let head_words: HashMap<&str, (String, String)> = deps.iter().map(|d| (d.id.as_str(), (tree::dept_name(f, &d.id), tree::frame_sub(f, d)))).collect();
    // The frames that hold one end of a line but not the other, with their heads, for the lines' rules.
    let one_end = |i: usize, boxes: &[(String, BoxF)]| {
        let v = drawn[i];
        let mut out = Vec::new();
        for (id, b) in boxes {
            if b.closed || g.holds(id, &v.s) == g.holds(id, &v.t) {
                continue;
            }
            let (title, sub) = &head_words[id.as_str()];
            let members = deps.get(id).map(Department::member_set);
            out.push(RuleFrame { id: id.clone(), x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h, heads: head_rects(b.x, b.y, b.w, title, sub, false, None), members });
        }
        out
    };
    // What a loop of a department goes round: its steps, the closed boxes and the frames inside it, but its own two
    // ends and the frames that hold them.
    let obstacles_in = |d: &Department, i: usize, boxes: &[(String, BoxF)]| {
        let v = drawn[i];
        let mut out = Vec::new();
        for id in &d.members {
            if *id == v.s || *id == v.t || g.hidden(id) || g.pos(id).is_none() {
                continue;
            }
            match find_box(boxes, id) {
                Some(b) => {
                    if !g.holds(id, &v.s) && !g.holds(id, &v.t) {
                        out.push(b.bounds());
                    }
                }
                None => out.push(g.rect_of(id)),
            }
        }
        out
    };
    // A loop's runs to and from its lane go round what lies between (F23): the nearest allowed height, from 16 under
    // its source (and over its target) on.
    let mut lane_runs: HashMap<String, Run> = HashMap::new();
    let mut run_around = |i: usize, x: f64, obs: Vec<Bounds>, frs: Vec<RuleFrame>| -> Run {
        let (e, v) = (loop_ends(i), drawn[i]);
        let l = Rules::new(obs.iter().collect(), &frs, &v.s, &v.t);
        let ok_down = |y: f64| run_ok(p(e.sx, e.sy), p(e.sx, y), &l, true, false, SIDE_IN, false, None) && run_ok(p(e.sx, y), p(x, y), &l, false, false, SIDE_IN, false, None);
        let ok_up = |y: f64| run_ok(p(x, y), p(e.tx, y), &l, false, false, SIDE_IN, false, None) && run_ok(p(e.tx, y), p(e.tx, e.ty), &l, false, true, SIDE_IN, false, None);
        let (mut below, mut above) = (vec![e.down], vec![e.up]);
        for o in &obs {
            below.push(o.y1 + LOOP_DROP);
            above.push(o.y0 - LOOP_DROP);
        }
        for fr in &frs {
            below.extend([fr.y0 + 12.0, fr.y1 + 12.0]);
            above.extend([fr.y0 - 12.0, fr.y1 - 12.0]);
            for r in &fr.heads {
                below.push(r.y1 + 8.0);
                above.push(r.y0 - 8.0);
            }
        }
        below.retain(|y| *y >= e.down);
        below.sort_by(f64::total_cmp);
        above.retain(|y| *y <= e.up);
        above.sort_by(|a, b| b.total_cmp(a));
        let down = below.into_iter().find(|y| ok_down(*y)).unwrap_or(e.down);
        let up = above.into_iter().find(|y| ok_up(*y)).unwrap_or(e.up);
        let r = Run { down, up };
        lane_runs.insert(v.id.clone(), r);
        r
    };

    // Frames, innermost first: each round its members, the frames inside it and its own lanes. A closed one is its small box.
    let mut boxes: Vec<(String, BoxF)> = Vec::new();
    let mut lane: HashMap<String, f64> = HashMap::new();
    let mut lane_idx: HashMap<String, usize> = HashMap::new();
    for d in by_depth(deps, true) {
        if g.hidden(&d.id) || g.pos(&d.id).is_none() {
            continue;
        }
        if g.shown_closed(&d.id) {
            let q = g.at(&d.id).unwrap_or(p(0.0, 0.0));
            boxes.push((d.id.clone(), BoxF { x: q.x, y: q.y, w: CLOSED_W, h: g.closed_h(&d.id), closed: true }));
            continue;
        }
        let mut r = [f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY];
        for id in std::iter::once(&d.id).chain(&d.own) {
            if g.pos(id).is_none() || g.hidden(id) {
                continue;
            }
            let b = match find_box(&boxes, id) {
                Some(inner) if *id != d.id => inner.bounds(),
                _ => g.rect_of(id),
            };
            r = [r[0].min(b.x0), r[1].min(b.y0), r[2].max(b.x1), r[3].max(b.y1)];
        }
        if r[0] == f64::INFINITY {
            continue;
        }
        let (mut bx, mut by) = (r[0] - PAD, r[1] - PAD - HEAD);
        // Its lanes: the first 24 past its members, one every LANE; a lane never nearer its ends than the line can turn.
        let (mut right, mut bottom) = (r[2] + PAD, r[3] + PAD);
        let list = lanes_in.iter().find(|(h, _)| *h == d.id).map(|(_, l)| l.clone()).unwrap_or_default();
        for (k, &i) in list.iter().enumerate() {
            let e = loop_ends(i);
            let x = (r[2] + 24.0 + k as f64 * LANE).max(e.sx.max(e.tx) + 32.0);
            lane.insert(drawn[i].id.clone(), x);
            lane_idx.insert(drawn[i].id.clone(), k);
            right = right.max(x + LANE + PAD);
            let run = run_around(i, x, obstacles_in(d, i, &boxes), one_end(i, &boxes));
            bottom = bottom.max(run.down + PAD);
            // Its whole line inside, 8 from the border and under the head (so a frame is as tall now as it will be).
            for q in loop_points(e.sx, e.sy, e.tx, e.ty, x, Some(run.down), Some(run.up)) {
                by = by.min(q.y - SIDE_IN - HEAD);
                bx = bx.min(q.x - SIDE_IN);
                right = right.max(q.x + SIDE_IN);
                bottom = bottom.max(q.y + SIDE_IN);
            }
        }
        boxes.push((d.id.clone(), BoxF { x: bx, y: by, w: right - bx, h: bottom - by, closed: false }));
    }
    let mut right = f64::NEG_INFINITY;
    for r in &step_rects {
        right = right.max(r.x1);
    }
    for (_, b) in &boxes {
        right = right.max(b.x + b.w);
    }
    if right == f64::NEG_INFINITY {
        right = 0.0;
    }
    for (home, list) in &lanes_in {
        if !home.is_empty() && find_box(&boxes, home).is_some_and(|b| !b.closed) {
            continue;
        }
        for (k, &i) in list.iter().enumerate() {
            let (e, v) = (loop_ends(i), drawn[i]);
            let x = (right + 32.0 + k as f64 * LANE).max(e.sx.max(e.tx) + 32.0);
            lane.insert(v.id.clone(), x);
            lane_idx.insert(v.id.clone(), k);
            let mut top: Vec<Bounds> = step_rects.iter().filter(|r| r.id != v.s && r.id != v.t && find_box(&boxes, &r.id).is_none()).cloned().collect();
            for (id, b) in &boxes {
                if !g.holds(id, &v.s) && !g.holds(id, &v.t) {
                    top.push(b.bounds());
                }
            }
            let frs = one_end(i, &boxes);
            run_around(i, x, top, frs);
        }
    }

    // A department's frame holds its own lines too (both ends inside it), 8 inside and under its head: grown for
    // them, and every frame round it grown with it.
    let mut route: HashMap<String, Vec<P>> = HashMap::new();
    let mut smooth_ids: HashSet<String> = HashSet::new();
    let off_of = |v: &Vis| if source_handle(v.e) == "finish" && v.s == tree.director { FINISH_OFF } else { 16.0 };
    let grow = |boxes: &mut Vec<(String, BoxF)>, route: &HashMap<String, Vec<P>>| {
        for d in by_depth(deps, true) {
            let Some(b) = find_box(boxes, &d.id).copied().filter(|b| !b.closed) else { continue };
            let (mut x0, mut y0, mut x1, mut y1) = (b.x, b.y, b.x + b.w, b.y + b.h);
            for (i, v) in drawn.iter().enumerate() {
                if homes[i] != d.id {
                    continue;
                }
                for q in route.get(&v.id).into_iter().flatten() {
                    x0 = x0.min(q.x - SIDE_IN);
                    x1 = x1.max(q.x + SIDE_IN);
                    y0 = y0.min(q.y - SIDE_IN - HEAD);
                    y1 = y1.max(q.y + SIDE_IN);
                }
            }
            for id in &d.own {
                if let Some(c) = find_box(boxes, id).filter(|_| *id != d.id) {
                    x0 = x0.min(c.x - PAD);
                    y0 = y0.min(c.y - PAD - HEAD);
                    x1 = x1.max(c.x + c.w + PAD);
                    y1 = y1.max(c.y + c.h + PAD);
                }
            }
            if let Some((_, b)) = boxes.iter_mut().find(|(k, _)| *k == d.id) {
                *b = BoxF { x: x0, y: y0, w: x1 - x0, h: y1 - y0, closed: false };
            }
        }
    };
    // The loops first, in their lanes, and the frames grown round them.
    for v in &drawn {
        let Some(&x) = lane.get(&v.id) else { continue };
        let (a, b) = (g.out_pt(&v.s, source_handle(v.e)), g.in_pt(&v.t));
        let r = lane_runs.get(&v.id);
        route.insert(v.id.clone(), loop_points(a.x, a.y, b.x, b.y, x, r.map(|r| r.down), r.map(|r| r.up)));
    }
    grow(&mut boxes, &route);
    // The heads of the frames as they stand now: a frame's words end before the line into its manager comes down
    // (headW, the most they take; F38), and its fold toggle.
    let mut heads: HashMap<String, (f64, Vec<Bounds>)> = HashMap::new();
    let mut head_of = |id: &str, x: f64, y: f64, w: f64, title: &str, sub: &str, director: bool| {
        let entry = if g.at(id).is_some() { g.in_pt(id).x } else { f64::INFINITY };
        let room = entry - (x + 16.0) - 12.0;
        let hw = head_width(w, title, sub, director, if entry > x + 16.0 && room >= 60.0 { room } else { f64::INFINITY });
        heads.insert(id.to_string(), (hw, head_rects(x, y, w, title, sub, director, Some(hw))));
    };
    for d in deps.iter() {
        let Some(b) = find_box(&boxes, &d.id).filter(|b| !b.closed) else { continue };
        let (title, sub) = &head_words[d.id.as_str()];
        head_of(&d.id, b.x, b.y, b.w, title, sub, false);
    }
    // The Director's frame as it will stand round every step, closed box and loop (its words may widen it later).
    let dir_box = |boxes: &[(String, BoxF)], route: &HashMap<String, Vec<P>>| {
        let mut r = extent_of(&step_rects, boxes)?;
        for q in route.values().flatten() {
            r = [r[0].min(q.x - SIDE_IN + PAD), r[1].min(q.y - SIDE_IN + PAD), r[2].max(q.x + SIDE_IN - PAD), r[3].max(q.y + SIDE_IN - PAD)];
        }
        Some(r)
    };
    let dir_title = director_title(f);
    if branched {
        if let Some(r) = dir_box(&boxes, &route) {
            head_of(&tree.director, r[0] - PAD, r[1] - PAD - HEAD, r[2] - r[0] + PAD * 2.0, &dir_title, DIRECTOR_SUB, true);
        }
    }
    // Every other line (F220, F38): React Flow's smooth step when every run of it is allowed; else the shortest line
    // with the fewest turns that is; else one that may leave the frame of its ends, which then grows round it.
    {
        let mut frs: Vec<RuleFrame> = Vec::new();
        for (id, b) in boxes.iter().filter(|(_, b)| !b.closed) {
            let hs = heads.get(id).map(|h| h.1.clone()).unwrap_or_default();
            frs.push(RuleFrame { id: id.clone(), x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h, heads: hs, members: deps.get(id).map(Department::member_set) });
        }
        if branched {
            if let Some(r) = dir_box(&boxes, &route) {
                let hs = heads.get(&tree.director).map(|h| h.1.clone()).unwrap_or_default();
                frs.push(RuleFrame { id: tree.director.clone(), x0: r[0] - PAD, y0: r[1] - PAD - HEAD, x1: r[2] + PAD, y1: r[3] + PAD, heads: hs, members: None });
            }
        }
        for v in &drawn {
            if lane.contains_key(&v.id) {
                continue;
            }
            let (a, b) = (g.out_pt(&v.s, source_handle(v.e)), g.in_pt(&v.t));
            let l = Rules::new(step_rects.iter().collect(), &frs, &v.s, &v.t);
            let smooth = smooth_step(a, b, off_of(v)).0;
            let (pts, plain) = match &opts.draft {
                // While a step is dragged: a line whose ends have not moved stays as it was, the others are drawn plainly.
                Some(draft) => match draft.get(&v.id) {
                    Some(k) if k.first() == Some(&p(a.x, a.y)) && k.last() == Some(&p(b.x, b.y)) => (k.clone(), false),
                    _ => (smooth, true),
                },
                None if route_ok(&smooth, &l, KEEP, true) => (smooth, true),
                None => match ortho_route(a, b, &l, true).or_else(|| ortho_route(a, b, &l, false)) {
                    Some(r) => (r, false),
                    None => (smooth, true),
                },
            };
            if plain {
                smooth_ids.insert(v.id.clone());
            }
            route.insert(v.id.clone(), pts);
        }
    }
    grow(&mut boxes, &route);

    // The words on side lines (placeSideWords): a lane's stay inside its own department's frame.
    let mut lane_frame: HashMap<usize, Bounds> = HashMap::new();
    for (home, list) in &lanes_in {
        if let Some(b) = find_box(&boxes, home).filter(|b| !b.closed) {
            for &i in list {
                lane_frame.insert(i, b.bounds());
            }
        }
    }
    // In the editor an error's card stands right of its step, over the lines: words keep clear of it as of a step.
    let mut in_way = step_rects.clone();
    if !opts.run && opts.tokens.is_empty() {
        for r in step_rects.iter().filter(|r| !g.shown_closed(&r.id)) {
            let Some(e) = opts.issues.get(&r.id).and_then(|i| i.first_error.as_ref()) else { continue };
            let x = r.x1 + CARD_OFF;
            in_way.push(Bounds::new(x, r.y0, x + CARD_W, r.y0 + 14.0 + 16.0 * js_len(e).div_ceil(17) as f64));
        }
    }
    let mut room = Room::new(&in_way, boxes.iter().filter(|(_, b)| !b.closed).map(|(_, b)| b.bounds()).collect());
    let mut side = Vec::new();
    for (i, v) in drawn.iter().enumerate() {
        let (Some(&x), Some(r)) = (lane.get(&v.id), roles.get(&v.id)) else { continue };
        if r.label.is_empty() {
            continue;
        }
        let (ps, pt, zs) = (g.at(&v.s).unwrap_or(p(0.0, 0.0)), g.at(&v.t).unwrap_or(p(0.0, 0.0)), g.z_of(&v.s));
        let run = lane_runs.get(&v.id);
        let span = run.map_or(ps.y + zs.1 - pt.y + 2.0 * LOOP_DROP, |r| r.down - r.up);
        let bottom = run.map_or(ps.y + zs.1 + LOOP_DROP, |r| r.down);
        let top = run.map_or(pt.y - LOOP_DROP, |r| r.up);
        side.push(SideLine { id: v.id.clone(), lane_x: x, lane_idx: lane_idx.get(&v.id).copied().unwrap_or(0), top, bottom, span, words: r.label.clone(), frame: lane_frame.get(&i).cloned() });
    }
    let label_at = place_side_words(side, &mut room);

    // The words of every other line, on the line as drawn.
    let mut runs: Vec<Bounds> = Vec::new();
    for (id, q) in &route {
        for i in 1..q.len() {
            runs.push(Bounds { id: id.clone(), x0: q[i].x.min(q[i - 1].x), y0: q[i].y.min(q[i - 1].y), x1: q[i].x.max(q[i - 1].x), y1: q[i].y.max(q[i - 1].y) });
        }
    }
    let mut plain = Vec::new();
    for v in &drawn {
        if lane.contains_key(&v.id) || label_at.contains_key(&v.id) {
            continue;
        }
        let (Some(r), Some(pts)) = (roles.get(&v.id), route.get(&v.id)) else { continue };
        let (a, into) = (g.out_pt(&v.s, source_handle(v.e)), g.in_pt(&v.t));
        let smooth = smooth_ids.contains(&v.id);
        let smooth_mid = smooth.then(|| smooth_step(a, into, off_of(v)).1);
        plain.push(PlainLine {
            id: v.id.clone(),
            kind: r.kind,
            words: r.label.clone(),
            pts: pts.clone(),
            from: p(a.x, a.y),
            into: p(into.x, into.y),
            entry_frame: find_box(&boxes, &v.t).filter(|b| !b.closed).map(BoxF::bounds),
            smooth,
            mid: PlainLine::default_mid(pts, r.kind, smooth_mid),
        });
    }
    let entry_words = place_line_words(plain, &runs, &mut room);

    // The notes' dashed lines: from the left of the source to the left of the target, 72% and 30% down (a closed box:
    // its middle), and their words on them.
    let mut notes: HashMap<String, (Vec<P>, P)> = HashMap::new();
    for v in visible.iter().filter(|v| edge_kind(v.e) == "note") {
        let side = |id: &str, down: f64| {
            let q = g.at(id)?;
            Some(Handle { x: q.x - HANDLE_OFF, y: q.y + g.z_of(id).1 * if g.shown_closed(id) { 0.5 } else { down }, side: Side::Left })
        };
        let (Some(s), Some(t)) = (side(&v.s, 0.72), side(&v.t, 0.3)) else { continue };
        let (pts, mid) = smooth_step(s, t, 16.0);
        let at = place_note_words(&v.id, &roles[&v.id].label, &pts, mid, &runs, &mut room);
        notes.insert(v.id.clone(), (pts, at));
    }

    // What is drawn: the steps, the frames, the Director's frame round everything.
    let mut rects: HashMap<String, Rect> = HashMap::new();
    for n in &all {
        let id = node_id(n);
        if g.hidden(id) || g.at(id).is_none() {
            continue;
        }
        let r = g.rect_of(id);
        rects.insert(id.to_string(), Rect { x: r.x0, y: r.y0, w: r.x1 - r.x0, h: r.y1 - r.y0 });
    }
    let mut holders: HashMap<&str, Vec<&str>> = HashMap::new();
    for (n, s) in &opts.tokens {
        holders.entry(n.as_str()).or_default().push(s.as_str());
    }
    let hold_of = |ids: &[&str]| {
        let mut seen = HashSet::new();
        let list: Vec<&str> = ids.iter().filter(|id| seen.insert(**id)).flat_map(|id| holders.get(id).cloned().unwrap_or_default()).collect();
        hold_words(&list)
    };
    let mut frames = Vec::new();
    for d in by_depth(deps, false) {
        let Some(b) = find_box(&boxes, &d.id) else { continue };
        let issue = opts.issues.get(&d.id);
        let (title, sub) = &head_words[d.id.as_str()];
        let held: Vec<&str> = std::iter::once(d.id.as_str()).chain(d.members.iter().map(String::as_str)).collect();
        frames.push(FrameBox {
            id: d.id.clone(),
            depth: d.depth as i32,
            rect: Rect { x: b.x, y: b.y, w: b.w, h: b.h },
            closed: b.closed,
            director: false,
            head_w: heads.get(&d.id).map(|h| h.0),
            title: title.clone(),
            sub: sub.clone(),
            warning: issue.map(|i| i.message.clone()).unwrap_or_default(),
            warning_error: issue.is_some_and(|i| i.error),
            hold: if b.closed { hold_of(&held) } else { String::new() },
        });
    }
    let director = if !branched {
        None
    } else {
        extent_of(&step_rects, &boxes).map(|mut r| {
            // Every line as drawn and every line's words stay inside the frame, 8 from its border at least (F23, F38).
            let mut keep = |x0: f64, y0: f64, x1: f64, y1: f64| {
                r = [r[0].min(x0 - SIDE_IN + PAD), r[1].min(y0 - SIDE_IN + PAD), r[2].max(x1 + SIDE_IN - PAD), r[3].max(y1 + SIDE_IN - PAD)];
            };
            for q in route.values().flatten() {
                keep(q.x, q.y, q.x, q.y);
            }
            for w in label_at.values() {
                keep(w.x0, w.y - WORDS_H / 2.0, w.x1, w.y + WORDS_H / 2.0);
            }
            for (id, q) in &entry_words {
                let w = roles.get(id).map_or(0.0, |r| words_width(&r.label));
                keep(q.x - w / 2.0, q.y - WORDS_H / 2.0, q.x + w / 2.0, q.y + WORDS_H / 2.0);
            }
            FrameBox {
                id: tree.director.clone(),
                depth: -1,
                rect: Rect { x: r[0] - PAD, y: r[1] - PAD - HEAD, w: (r[2] - r[0]) + PAD * 2.0, h: (r[3] - r[1]) + PAD * 2.0 + HEAD },
                closed: false,
                director: true,
                head_w: heads.get(&tree.director).map(|h| h.0),
                title: dir_title.clone(),
                sub: DIRECTOR_SUB.into(),
                warning: String::new(),
                warning_error: false,
                hold: String::new(),
            }
        })
    };

    // Each connection's line as drawn, and where its words sit: on a lane they move with the lane as drawn.
    let mut lines = Vec::new();
    for v in &visible {
        let role = roles[&v.id].clone();
        let kind = match role.kind {
            RoleKind::Note => LineKind::Note,
            RoleKind::Finish => LineKind::Finish,
            RoleKind::Return => LineKind::Return,
            _ if lane.contains_key(&v.id) => LineKind::Loop,
            _ => LineKind::Flow,
        };
        let path = route.get(&v.id);
        let lane_x = lane.get(&v.id).copied();
        let la = label_at.get(&v.id).copied();
        let note = notes.remove(&v.id);
        let ew = entry_words.get(&v.id).copied().or(note.as_ref().map(|n| n.1));
        let (points, words_at) = match (note, path) {
            (Some(note), _) => note,
            (None, Some(path)) => {
                let at = match (la, ew, lane_x) {
                    (Some(la), _, _) => p(la.x + lane_x.map_or(0.0, |x| path[2].x - x), la.y),
                    (None, Some(ew), _) => ew,
                    // No words: the middle of its upright for a loop, else the middle of the line.
                    (None, None, Some(_)) => p(path[2].x, (path[2].y + path[3].y) / 2.0),
                    _ => middle_of(path),
                };
                (path.clone(), at)
            }
            _ => (Vec::new(), p(0.0, 0.0)),
        };
        let in_lane = lane_x.is_some();
        lines.push(Line {
            id: v.id.clone(),
            source: v.s.clone(),
            target: v.t.clone(),
            handle: source_handle(v.e).to_string(),
            kind,
            role: role.kind,
            branch: role.branch,
            words: role.label,
            words_at,
            points: simplify(&points),
            route: path.cloned(),
            lane_x,
            lane_idx: lane_idx.get(&v.id).copied(),
            lane_down: lane_runs.get(&v.id).filter(|_| in_lane).map(|r| r.down),
            lane_up: lane_runs.get(&v.id).filter(|_| in_lane).map(|r| r.up),
            side_words: la,
            words_place: ew,
        });
    }

    let mut nodes = Vec::new();
    for n in &all {
        let id = node_id(n);
        let Some(&rect) = rects.get(id) else { continue };
        if g.shown_closed(id) {
            continue;
        }
        let ports = tree::outputs_of(n).into_iter().map(|h| Port { at: { let o = g.out_pt(id, &h); p(o.x, o.y) }, handle: h }).collect();
        let i = g.in_pt(id);
        nodes.push(NodeBox { id: id.to_string(), kind: NodeKind::of(n), rect, ports, input: p(i.x, i.y), hold: hold_of(&[id]) });
    }

    // All that is drawn.
    let mut e = [f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY];
    let mut take = |r: Rect| e = [e[0].min(r.x), e[1].min(r.y), e[2].max(r.r()), e[3].max(r.b())];
    rects.values().for_each(|r| take(*r));
    frames.iter().chain(director.iter()).for_each(|f| take(f.rect));
    for l in &lines {
        l.points.iter().for_each(|q| take(Rect { x: q.x - 4.0, y: q.y - 4.0, w: 8.0, h: 8.0 }));
        let w = words_width(&l.words).max(30.0);
        take(Rect { x: l.words_at.x - w / 2.0, y: l.words_at.y - 12.0, w, h: 24.0 });
    }
    let bounds = if e[0] == f64::INFINITY { Rect::default() } else { Rect { x: e[0], y: e[1], w: e[2] - e[0], h: e[3] - e[1] } };

    let hidden_by = all.iter().map(|n| node_id(n)).filter(|id| g.hidden(id) || g.shown_closed(id)).map(|id| (id.to_string(), g.rep_of[id].clone())).collect();
    let closed_shown = all.iter().map(|n| node_id(n).to_string()).filter(|id| g.shown_closed(id)).collect();
    Canvas { nodes, frames, director, lines, hidden_by, closed_shown, routes: route, bounds }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::android;
    use serde_json::json;

    struct Checks {
        wrong: Vec<String>,
        n: usize,
    }

    impl Checks {
        fn new() -> Self {
            Checks { wrong: Vec::new(), n: 0 }
        }
        fn ok(&mut self, ok: bool, what: impl FnOnce() -> String) {
            self.n += 1;
            if !ok {
                self.wrong.push(what());
            }
        }
        /// A number of the fixture (null: none) against ours, to `by`.
        fn near(&mut self, what: &str, want: &Value, have: Option<f64>, by: f64) {
            let w = want.as_f64();
            self.ok(match (w, have) {
                (None, None) => true,
                (Some(w), Some(h)) => (w - h).abs() <= by,
                _ => false,
            }, || format!("{what}: want {want}, have {have:?}"));
        }
        fn done(self, what: &str) {
            let first: Vec<&String> = self.wrong.iter().take(40).collect();
            assert!(self.wrong.is_empty(), "{what}: {} of {} wrong:\n{first:#?}", self.wrong.len(), self.n);
            assert!(self.n > 0);
        }
    }

    /// A case's factory and its canvas, with the case's closed departments and its validation's issues.
    fn drawn(data: &Value, c: &Value) -> (Value, Canvas) {
        let key = c["factory"].as_str().unwrap();
        let f = data["factories"][key].clone();
        let closed = c["closed"].as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect();
        let m = canvas(&f, &CanvasIn { closed, issues: node_issues(&data["validations"][key]), ..Default::default() });
        (f, m)
    }

    fn sorted(mut v: Vec<String>) -> Vec<String> {
        v.sort();
        v
    }

    // FactoryCanvasTest "the frames, heads, routes, lanes and words are the web's for every factory, open, closed and
    // closed after Tidy": every assertion, to 0.01 (a route's points to 0.051: the fixture keeps one decimal).
    #[test]
    fn canvas_fixture() {
        let data = android("factory-canvas.json");
        let cases = data["cases"].as_array().unwrap();
        let mut c = Checks::new();
        c.ok(cases.len() >= 29 && cases.iter().any(|x| x["name"] == "the big factory, every department closed"), || "the cases".into());
        c.ok(data["validations"].as_object().unwrap().values().any(|v| !v["warnings"].as_array().unwrap().is_empty()), || "a closed box with a warning is drawn".into());
        for case in cases {
            let name = case["name"].as_str().unwrap();
            let (_, m) = drawn(&data, case);
            let frames = case["frames"].as_array().unwrap();
            let want: Vec<String> = frames.iter().map(|w| w["id"].as_str().unwrap().to_string()).collect();
            let have: Vec<String> = m.frames.iter().map(|f| f.id.clone()).collect();
            c.ok(sorted(want.clone()) == sorted(have.clone()), || format!("{name}: the frames {want:?}, have {have:?}"));
            for w in frames {
                let id = w["id"].as_str().unwrap();
                let Some(fr) = m.frame(id) else { continue };
                c.ok(w["closed"].as_bool() == Some(fr.closed), || format!("{name}: {id} closed"));
                c.near(&format!("{name}: frame {id} x"), &w["x"], Some(fr.rect.x), 0.01);
                c.near(&format!("{name}: frame {id} y"), &w["y"], Some(fr.rect.y), 0.01);
                if !fr.closed {
                    c.near(&format!("{name}: frame {id} width"), &w["w"], Some(fr.rect.w), 0.01);
                    c.near(&format!("{name}: frame {id} height"), &w["h"], Some(fr.rect.h), 0.01);
                    c.near(&format!("{name}: frame {id}'s head width"), &w["headW"], fr.head_w, 0.01);
                } else {
                    c.ok((fr.rect.w - CLOSED_W).abs() < 0.01, || format!("{name}: closed {id} width {}", fr.rect.w));
                }
            }
            match (case["director"].as_object(), &m.director) {
                (None, d) => c.ok(d.is_none(), || format!("{name}: no Director's frame")),
                (Some(_), None) => c.ok(false, || format!("{name}: the Director's frame is missing")),
                (Some(_), Some(d)) => {
                    let w = &case["director"];
                    c.near(&format!("{name}: the Director's frame x"), &w["x"], Some(d.rect.x), 0.01);
                    c.near(&format!("{name}: the Director's frame y"), &w["y"], Some(d.rect.y), 0.01);
                    c.near(&format!("{name}: the Director's frame width"), &w["w"], Some(d.rect.w), 0.01);
                    c.near(&format!("{name}: the Director's frame height"), &w["h"], Some(d.rect.h), 0.01);
                    c.near(&format!("{name}: the Director's head width"), &w["headW"], d.head_w, 0.01);
                }
            }
            let edges = case["edges"].as_array().unwrap();
            let want: Vec<String> = edges.iter().map(|w| w["id"].as_str().unwrap().to_string()).collect();
            let have: Vec<String> = m.lines.iter().map(|l| l.id.clone()).collect();
            c.ok(sorted(want.clone()) == sorted(have.clone()), || format!("{name}: the connections drawn {want:?}, have {have:?}"));
            for w in edges {
                let id = w["id"].as_str().unwrap();
                let Some(l) = m.line(id) else { continue };
                c.ok(w["source"] == l.source.as_str(), || format!("{name}: {id} from {}", l.source));
                c.ok(w["target"] == l.target.as_str(), || format!("{name}: {id} to {}", l.target));
                c.ok(w["label"] == l.words.as_str(), || format!("{name}: {id} says {:?}, want {}", l.words, w["label"]));
                match (w["route"].as_array(), &l.route) {
                    (None, r) => c.ok(r.is_none(), || format!("{name}: {id} has no route")),
                    (Some(_), None) => c.ok(false, || format!("{name}: {id}'s route is missing")),
                    (Some(want), Some(have)) => {
                        c.ok(want.len() == have.len(), || format!("{name}: {id}'s route's points {have:?}, want {}", w["route"]));
                        for (i, (q, h)) in want.iter().zip(have).enumerate() {
                            c.near(&format!("{name}: {id} route x{i}"), &q["x"], Some(h.x), 0.051);
                            c.near(&format!("{name}: {id} route y{i}"), &q["y"], Some(h.y), 0.051);
                        }
                    }
                }
                c.near(&format!("{name}: {id} lane"), &w["laneX"], l.lane_x, 0.01);
                c.near(&format!("{name}: {id} run down"), &w["laneDown"], l.lane_down, 0.01);
                c.near(&format!("{name}: {id} run up"), &w["laneUp"], l.lane_up, 0.01);
                c.near(&format!("{name}: {id} words x on its side line"), &w["labelX"], l.side_words.map(|s| s.x), 0.01);
                c.near(&format!("{name}: {id} words y on its side line"), &w["labelY"], l.side_words.map(|s| s.y), 0.01);
                c.near(&format!("{name}: {id} words x"), &w["wordsX"], l.words_place.map(|q| q.x), 0.01);
                c.near(&format!("{name}: {id} words y"), &w["wordsY"], l.words_place.map(|q| q.y), 0.01);
            }
        }
        c.done("factory-canvas.json");
    }

    // FactoryCanvasTest "a dry run's holders move nothing, the canvas is the same with them as without (F247)"; and
    // here the holders are said on their steps and closed boxes.
    #[test]
    fn dry_run_holders_move_nothing() {
        let data = android("factory-canvas.json");
        let cases = data["cases"].as_array().unwrap();
        let c = cases.iter().find(|c| c.get("tokens").is_some()).unwrap();
        let plain = cases.iter().find(|x| x["name"] == c["factory"]).unwrap();
        assert_eq!(plain["frames"], c["frames"]);
        assert_eq!(plain["edges"], c["edges"]);
        assert_eq!(plain["director"], c["director"]);
        let tokens: Vec<(String, String)> = c["tokens"].as_array().unwrap().iter().map(|t| (t["nodeId"].as_str().unwrap().to_string(), t["status"].as_str().unwrap().to_string())).collect();
        assert!(tokens.len() >= 10);
        let (f, without) = drawn(&data, c);
        let with = canvas(&f, &CanvasIn { tokens: tokens.clone(), issues: node_issues(&data["validations"][c["factory"].as_str().unwrap()]), ..Default::default() });
        assert_eq!(with.lines, without.lines);
        assert_eq!(with.director, without.director);
        assert_eq!(with.nodes.iter().map(|n| n.rect).collect::<Vec<_>>(), without.nodes.iter().map(|n| n.rect).collect::<Vec<_>>());
        assert_eq!(with.node("dir").unwrap().hold, "Working ×2");
        assert_eq!(with.node("askOrder").unwrap().hold, "Waiting on you");
        assert!(without.nodes.iter().all(|n| n.hold.is_empty()));
        // A closed department says who holds anything inside it.
        let closed = canvas(&f, &CanvasIn { tokens, closed: ["weblead".to_string()].into(), ..Default::default() });
        assert!(!closed.frame("weblead").unwrap().hold.is_empty());
    }

    // convert.js toFlow: the card of a step's errors is in the way of words in the editor, and not while a run is shown
    // (the words' places as the web gives them for `run` null and { tokens: [] }).
    #[test]
    fn a_card_of_errors_is_in_the_way_only_in_the_editor() {
        let data = android("factory-canvas.json");
        let (f, issues) = (&data["factories"]["three levels"], node_issues(&data["validations"]["three levels"]));
        assert_eq!(issues.values().filter(|i| i.first_error.is_some()).count(), 1);
        let at = |i: CanvasIn| canvas(f, &i).line("eApi").unwrap().words_at.x;
        assert_eq!(at(CanvasIn { issues: issues.clone(), ..Default::default() }), 793.0);
        assert_eq!(at(CanvasIn { issues: issues.clone(), run: true, ..Default::default() }), 741.0);
        assert_eq!(at(CanvasIn { issues, tokens: vec![("dir".into(), "work".into())], ..Default::default() }), 741.0);
        assert_eq!(at(CanvasIn::default()), 741.0);
    }

    // FactoryCanvasTest "while a step is dragged the lines of the others stay as they stood".
    #[test]
    fn a_drag_keeps_the_other_lines() {
        let data = android("factory-canvas.json");
        let case = data["cases"].as_array().unwrap().iter().find(|c| c["name"].as_str().unwrap().starts_with("the big factory")).unwrap();
        let (f, m) = drawn(&data, case);
        let id = tree::nodes(&f).into_iter().find(|n| tree::node_type(n) == "employee").map(|n| node_id(n).to_string()).unwrap();
        let held = canvas(&f, &CanvasIn { drag: Some((id.clone(), 37.0, 21.0)), draft: Some(m.routes.clone()), ..Default::default() });
        assert_eq!(held.node(&id).unwrap().rect.x, m.node(&id).unwrap().rect.x + 37.0);
        let mut same = 0;
        for e in tree::edges(&f) {
            if source(e) == id || target(e) == id {
                continue;
            }
            let eid = node_id(e);
            let (Some(was), Some(now)) = (m.routes.get(eid), held.routes.get(eid)) else { continue };
            let kind = m.line(eid).unwrap().kind;
            if was.first() == now.first() && was.last() == now.last() && kind != LineKind::Loop && kind != LineKind::Return {
                assert_eq!(was, now, "{eid}");
                same += 1;
            }
        }
        assert!(same > 3, "some lines were compared");
    }

    // FactoryCanvasTest "every lane, run and side line's words keep 8 inside their own frame, also with every frame closed".
    #[test]
    fn lanes_keep_inside_their_frames() {
        let data = android("factory-canvas.json");
        let mut c = Checks::new();
        for case in data["cases"].as_array().unwrap() {
            let name = case["name"].as_str().unwrap();
            let (f, m) = drawn(&data, case);
            let Some(d) = m.director.as_ref().map(|d| d.rect) else { continue };
            let deps = departments(&f);
            for l in &m.lines {
                if let Some(x) = l.lane_x {
                    c.ok(x >= d.x + 8.0 - 0.01 && x <= d.r() - 8.0 + 0.01, || format!("{name}: {}'s side line keeps 8 inside the Director's frame", l.id));
                }
                for y in [l.lane_down, l.lane_up].into_iter().flatten() {
                    c.ok(y >= d.y && y <= d.b(), || format!("{name}: {}'s runs keep inside the Director's frame", l.id));
                }
                let mut homes = vec![tree::home_of(&deps, &l.source), tree::home_of(&deps, &l.target)];
                homes.dedup();
                let home = if homes.len() == 1 && !homes[0].is_empty() { Some(homes[0].clone()) } else { None };
                let fr = home.as_deref().and_then(|h| m.frame(h)).filter(|f| !f.closed).map(|f| f.rect);
                if let (Some(fr), Some(x)) = (fr, l.lane_x) {
                    c.ok(x >= fr.x + 8.0 && x <= fr.r() - 8.0, || format!("{name}: {}'s lane keeps 8 inside {home:?}'s frame", l.id));
                    for y in [l.lane_down, l.lane_up].into_iter().flatten() {
                        c.ok(y >= fr.y + 8.0 && y <= fr.b() - 8.0, || format!("{name}: {}'s runs keep 8 inside {home:?}'s frame", l.id));
                    }
                }
            }
        }
        c.done("lanes");
    }

    /// The example with the Mobile lead's Finish leading on into the Director's Mobile branch, tidied
    /// (FactoryGraphFixtures.finishOnward).
    fn finish_onward() -> Value {
        let mut f = android("factory-branched.json")["factory"].clone();
        let (lx, ly) = tree::position(tree::node(&f, "lead").unwrap());
        f["roster"].as_array_mut().unwrap().push(json!({ "id": "mt", "name": "Mobile tester", "persona": "Tests the app.", "model": "sonnet" }));
        f["nodes"].as_array_mut().unwrap().extend([
            json!({ "id": "mt", "type": "employee", "label": "Mobile tester", "employeeId": "mt", "position": { "x": lx + 320.0, "y": ly } }),
            json!({ "id": "mok", "type": "decision", "label": "Mobile approved?", "decision": { "kind": "yesno", "question": "Does the app pass?" }, "position": { "x": lx + 320.0, "y": ly + 170.0 } }),
        ]);
        for e in f["edges"].as_array_mut().unwrap() {
            if e["id"] == "eLeadFin" {
                e["target"] = json!("mt");
            }
        }
        f["edges"].as_array_mut().unwrap().extend([
            json!({ "id": "eMt", "kind": "flow", "source": "mt", "sourceHandle": "out", "target": "mok" }),
            json!({ "id": "eMokNo", "kind": "flow", "source": "mok", "sourceHandle": "no", "target": "lead", "maxRounds": 2 }),
            json!({ "id": "eMokYes", "kind": "flow", "source": "mok", "sourceHandle": "yes", "target": "dir" }),
        ]);
        super::super::tidy::layout_factory(&f)
    }

    // FactoryBranchesTest "each connection is drawn as its kind, returns inside their frame", "a closed department is
    // its frame alone, and its Finish still leads on", "the canvas holds every frame", and the "untouched" and
    // "no line runs through a node" checks, over Tidy's own layout of the Finish onward example.
    #[test]
    fn kinds_frames_and_a_closed_department() {
        let f = finish_onward();
        let mut c = Checks::new();
        let m = canvas(&f, &CanvasIn::default());
        let rect = |m: &Canvas, id: &str| m.node(id).unwrap().rect;
        let lead = rect(&m, "lead");
        let frame = m.frame("lead").unwrap().rect;
        let fin = m.line("eLeadFin").unwrap();
        c.ok(fin.kind == LineKind::Finish && fin.words == "Finish", || format!("the Finish: {fin:?}"));
        c.ok((fin.points[0].x - (lead.r() + 3.0)).abs() < 0.01 && (fin.points[0].y - lead.cy()).abs() < 0.01, || "the Finish leaves the right".into());
        let mt = rect(&m, "mt");
        c.ok(*fin.points.last().unwrap() == p(mt.cx(), mt.y - 3.0), || "the Finish ends over the Mobile tester's top".into());
        let steps_right = departments(&f).get("lead").unwrap().own.iter().filter_map(|id| m.node(id)).map(|n| n.rect.r()).fold(f64::NEG_INFINITY, f64::max);
        for (id, words) in [("eUiBack", "UI back"), ("eBackendBack", "Backend back")] {
            let r = m.line(id).unwrap();
            c.ok(r.kind == LineKind::Return && r.words == words, || format!("{id}: {:?} {:?}", r.kind, r.words));
            c.ok(r.points.iter().all(|q| frame.has(*q)), || format!("{id} leaves the frame: {:?}", r.points));
            c.ok(*r.points.last().unwrap() == p(lead.cx(), lead.y - 3.0), || format!("{id} comes into the lead's top"));
            c.ok(r.points.iter().any(|q| q.x > steps_right), || format!("{id} runs past the steps"));
        }
        let max_x = |id: &str| m.line(id).unwrap().points.iter().map(|q| q.x).fold(f64::NEG_INFINITY, f64::max);
        c.ok(max_x("eUiBack") != max_x("eBackendBack"), || "two returns, two lanes".into());
        c.ok(m.line("eUi").is_some_and(|l| l.words == "UI" && l.kind == LineKind::Flow), || "a branch says its name".into());
        let no = m.line("eMokNo").unwrap();
        c.ok(no.kind == LineKind::Loop && no.words == "no, max 2", || format!("eMokNo: {no:?}"));
        c.ok(*no.points.last().unwrap() == p(lead.cx(), lead.y - 3.0), || "the loop comes into the lead".into());
        let yes = m.line("eMokYes").unwrap();
        let dir = m.director.as_ref().unwrap().rect;
        c.ok(yes.kind == LineKind::Return && yes.words == "yes: back to the Director", || format!("eMokYes: {yes:?}"));
        c.ok(*yes.points.last().unwrap() == p(rect(&m, "dir").cx(), rect(&m, "dir").y - 3.0), || "back into the Director's top".into());
        c.ok(yes.points.iter().all(|q| dir.has(*q)), || "inside the Director's frame".into());
        c.ok(m.nodes.iter().map(|n| n.rect).chain(m.frames.iter().map(|f| f.rect)).all(|r| dir.holds(&r)), || "the Director's frame holds everything".into());
        for l in &m.lines {
            c.ok(dir.has(l.words_at), || format!("{}'s words are outside the Director's frame", l.id));
            c.ok(l.points.windows(2).all(|w| (w[0].x - w[1].x).abs() < 0.01 || (w[0].y - w[1].y).abs() < 0.01), || format!("{} has a slanted stretch", l.id));
        }
        for fr in m.frames.iter().chain(m.director.iter()) {
            c.ok(m.bounds.holds(&fr.rect), || format!("the canvas holds {}", fr.id));
        }
        // No step outside a department touches its frame; no line runs through a step but its own two ends.
        let deps = departments(&f);
        for fr in &m.frames {
            for n in &m.nodes {
                let r = n.rect;
                let hit = r.x < fr.rect.r() && r.r() > fr.rect.x && r.y < fr.rect.b() && r.b() > fr.rect.y;
                c.ok(deps.get(&fr.id).unwrap().holds(&n.id) || !hit, || format!("{} touches the frame of {}", n.id, fr.id));
            }
        }
        for l in &m.lines {
            for w in l.points.windows(2) {
                let (x0, x1, y0, y1) = (w[0].x.min(w[1].x), w[0].x.max(w[1].x), w[0].y.min(w[1].y), w[0].y.max(w[1].y));
                for n in m.nodes.iter().filter(|n| n.id != l.source && n.id != l.target) {
                    let q = n.rect;
                    c.ok(!(x1 > q.x + 2.0 && x0 < q.r() - 2.0 && y1 > q.y + 2.0 && y0 < q.b() - 2.0), || format!("{} runs through {}", l.id, n.id));
                }
            }
        }

        // Closed: everything in it hidden behind its small box at its manager's place; its Finish still leads on.
        let shut = canvas(&f, &CanvasIn { closed: ["lead".to_string()].into(), ..Default::default() });
        let own = &deps.get("lead").unwrap().members;
        c.ok(own.iter().all(|id| shut.hidden_by.get(id).map(String::as_str) == Some("lead")), || "everything in it is hidden".into());
        c.ok(shut.closed_shown == vec!["lead".to_string()], || format!("closed shown {:?}", shut.closed_shown));
        let box_ = shut.frame("lead").unwrap();
        let (x, y) = tree::position(tree::node(&f, "lead").unwrap());
        c.ok(box_.closed && box_.rect == Rect { x: x - 16.0, y: y - 60.0, w: CLOSED_W, h: CLOSED_H }, || format!("the small box {:?}", box_.rect));
        let inside = &deps.get("lead").unwrap().own;
        c.ok(shut.lines.iter().all(|l| !inside.contains(&l.source) && !inside.contains(&l.target)), || "no line into it but to the box".into());
        let mut ends: Vec<String> = shut.lines.iter().map(|l| format!("{}|{}|{}", l.source, l.handle, l.target)).collect();
        let n = ends.len();
        ends.sort();
        ends.dedup();
        c.ok(ends.len() == n, || "no line drawn twice".into());
        c.ok(*shut.line("eMobile").unwrap().points.last().unwrap() == p(box_.rect.cx(), box_.rect.y - 3.0), || "the branch comes into its top".into());
        let fin = shut.line("eLeadFin").unwrap();
        c.ok(fin.kind == LineKind::Finish && fin.points[0] == p(box_.rect.r() + 3.0, box_.rect.cy()) && fin.target == "mt", || format!("its Finish {fin:?}"));
        c.ok(shut.line("eMokNo").unwrap().target == "lead", || "the loop comes to the box".into());
        // With a warning, 22 taller and saying it.
        let warn: HashMap<String, NodeIssue> = [("lead".to_string(), NodeIssue { message: "Set to Fresh".into(), error: false, first_error: None })].into();
        let shut = canvas(&f, &CanvasIn { closed: ["lead".to_string()].into(), issues: warn, ..Default::default() });
        let b = shut.frame("lead").unwrap();
        c.ok(b.rect.h == CLOSED_WARN_H && b.warning == "Set to Fresh" && !b.warning_error, || format!("the warning {b:?}"));
        let v = json!({ "errors": [{ "message": "No way in", "nodeId": "lead" }], "warnings": [{ "message": "Set to Fresh", "nodeIds": ["lead", "mt"] }] });
        c.ok(node_issues(&v).get("lead") == Some(&NodeIssue { message: "Set to Fresh".into(), error: false, first_error: Some("No way in".into()) }), || "a warning first, its error kept".into());
        c.ok(node_issues(&json!({ "errors": v["errors"] })).get("lead") == Some(&NodeIssue { message: "No way in".into(), error: true, first_error: Some("No way in".into()) }), || "else an error".into());
        c.ok(!node_issues(&v).contains_key("mok"), || "none for mok".into());
        c.done("the Finish onward canvas");
    }

    // A node kind and a field this client does not know: the kind is drawn as a plain box without outputs, a line
    // into it drawn as any other, and the definition is never touched (8-4a section 7).
    #[test]
    fn an_unknown_kind_is_a_plain_box() {
        let mut f = android("factory-branched.json")["factory"].clone();
        f["fromANewerServer"] = json!({ "anything": [1, 2, 3] });
        f["nodes"].as_array_mut().unwrap().push(json!({ "id": "bot", "type": "robot", "label": "Robot", "position": { "x": 1400, "y": 400 }, "gears": 12 }));
        f["edges"].as_array_mut().unwrap().push(json!({ "id": "eBot", "kind": "flow", "source": "wr", "sourceHandle": "out", "target": "bot", "colour": "teal" }));
        let before = f.clone();
        let m = canvas(&f, &CanvasIn::default());
        assert_eq!(f, before);
        let bot = m.node("bot").unwrap();
        assert_eq!(bot.kind, NodeKind::Other("robot".into()));
        assert_eq!((bot.rect.w, bot.rect.h), (160.0, 32.0));
        assert!(bot.ports.is_empty());
        let l = m.line("eBot").unwrap();
        assert_eq!((l.source.as_str(), l.target.as_str(), l.kind), ("wr", "bot", LineKind::Flow));
        assert_eq!(*l.points.last().unwrap(), p(bot.rect.cx(), bot.rect.y - 3.0));
        // Tidy places it with the rest and keeps every field.
        let laid = super::super::tidy::layout_factory(&f);
        assert_eq!(laid["fromANewerServer"], f["fromANewerServer"]);
        let n = tree::node(&laid, "bot").unwrap();
        assert_eq!(n["gears"], 12);
        assert!(n["position"]["x"].is_number());
    }
}
