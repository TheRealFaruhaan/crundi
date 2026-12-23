//! What a client draws of the branch graph from the server's rows (D2: the server lays the lanes out, see
//! `git_lanes`). Ports Android's GitGraph.kt (GitLaneSet, GitGraphGeometry, GitForm, GitGraphDraw.column, laneX,
//! widthOf, corner, shapes, work and path's corners, graphColumns), the scroll place of GitTabStore.kt
//! (graphPlace, keepGraphPlace), the marks of Git.kt (GitRefMark, refFromName) and GitGraphView.kt (markOn), and the
//! web's graphRow, lanesWidth and the "not committed" row of GraphView.rows (app/vendor/crundi-git.js). The sizes
//! are scripts/fixtures/git/geometry.json; the rows drawn are those of scripts/fixtures/git-graph/ and git-lanes/.
//!
//! Everything is in pixels at `px` per dp, with the row's top left at 0, 0. A line leaves or meets the dot's level,
//! runs sideways and turns with a rounded corner (a `Q` whose control point is the bend); every line that reaches a
//! row's edge does so upright, at its lane's x, so rows join edge to edge. Lanes past the most drawn share the last
//! column, faded (the renderer's alpha is [`FADED`]). A colour is the server's index; the palette is the renderer's.

use std::collections::HashMap;

use serde_json::Value;

use crate::git_lanes::{Part, Row, Seg};

/// The alpha of a faded line or dot: lanes past the most drawn.
pub const FADED: f32 = 0.4;
/// The knock-out under a dot, in the row's ground, so the lines stop short of it: its radius in dp.
pub const KNOCK: f32 = 7.0;

/// One form's sizes, in dp: a row's height, a lane's spacing, the first lane's middle, the most lanes, a bend's corner.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LaneSet {
    pub row: f32,
    pub lane: f32,
    pub first: f32,
    pub max: usize,
    pub corner: f32,
}

impl LaneSet {
    /// The full tab when wide, a workbench panel, the phone: geometry.json's three sets.
    pub const WIDE: LaneSet = LaneSet { row: 28.0, lane: 16.0, first: 10.0, max: 12, corner: 10.0 };
    pub const PANEL: LaneSet = LaneSet { row: 44.0, lane: 12.0, first: 10.0, max: 6, corner: 9.0 };
    pub const PHONE: LaneSet = LaneSet { row: 56.0, lane: 12.0, first: 10.0, max: 6, corner: 9.0 };

    fn from_json(v: &Value, d: LaneSet) -> LaneSet {
        let max = v["max"].as_u64().filter(|m| *m >= 1).map_or(d.max, |m| m as usize);
        LaneSet { row: num(&v["row"], d.row), lane: num(&v["lane"], d.lane), first: num(&v["first"], d.first), max, corner: num(&v["corner"], d.corner) }
    }
}

/// geometry.json: the three forms, then the stroke, the dot's radius, a merge's ring, HEAD's ring and its dot (dp).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Geometry {
    pub wide: LaneSet,
    pub panel: LaneSet,
    pub phone: LaneSet,
    pub stroke: f32,
    pub dot: f32,
    pub merge: f32,
    pub head: f32,
    pub head_dot: f32,
}

impl Geometry {
    /// The built-in sizes, equal to geometry.json.
    pub const DEFAULT: Geometry =
        Geometry { wide: LaneSet::WIDE, panel: LaneSet::PANEL, phone: LaneSet::PHONE, stroke: 1.5, dot: 4.0, merge: 3.5, head: 6.0, head_dot: 3.0 };

    /// geometry.json's text: what it leaves out (or gives as something else than a number) keeps its default; a
    /// text that is not a JSON object is the default.
    pub fn parse(text: &str) -> Geometry {
        serde_json::from_str::<Value>(text).ok().filter(Value::is_object).map_or(Geometry::DEFAULT, |v| Geometry::from_json(&v))
    }

    /// geometry.json parsed, read as [`Geometry::parse`] reads it.
    pub fn from_json(v: &Value) -> Geometry {
        let d = Geometry::DEFAULT;
        Geometry {
            wide: LaneSet::from_json(&v["wide"], d.wide),
            panel: LaneSet::from_json(&v["panel"], d.panel),
            phone: LaneSet::from_json(&v["phone"], d.phone),
            stroke: num(&v["stroke"], d.stroke),
            dot: num(&v["dot"], d.dot),
            merge: num(&v["merge"], d.merge),
            head: num(&v["head"], d.head),
            head_dot: num(&v["headDot"], d.head_dot),
        }
    }

    /// The sizes of one form.
    pub fn of(&self, form: Form) -> LaneSet {
        match form {
            Form::Wide => self.wide,
            Form::Panel => self.panel,
            Form::Phone => self.phone,
        }
    }
}

impl Default for Geometry {
    fn default() -> Self {
        Geometry::DEFAULT
    }
}

fn num(v: &Value, d: f32) -> f32 {
    v.as_f64().map_or(d, |n| n as f32)
}

/// The three forms of the Git tab: the full tab when wide, a workbench panel, the phone.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Form {
    Wide,
    Panel,
    Phone,
}

/// A point in the row, in px.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Pt {
    pub x: f32,
    pub y: f32,
}

fn pt(x: f32, y: f32) -> Pt {
    Pt { x, y }
}

/// One rounded corner of a stroke: the straight run stops at `from`, a quadratic with its control at `at` (the bend)
/// ends at `to`, where the next run starts.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Corner {
    pub from: Pt,
    pub at: Pt,
    pub to: Pt,
}

/// A stroke: a polyline of `points` whose inner points are rounded by up to `corner`. `color` is the server's index,
/// `None` for the "not committed" line (the renderer's muted ink); `faded` past the most lanes; `dashed` that line.
#[derive(Clone, Debug, PartialEq)]
pub struct Stroke {
    pub points: Vec<Pt>,
    pub corner: f32,
    pub color: Option<usize>,
    pub faded: bool,
    pub dashed: bool,
}

impl Stroke {
    /// Whether it turns (more than a straight run).
    pub fn bends(&self) -> bool {
        self.points.len() > 2
    }

    /// Its rounded corners, as the web draws them: each at most `corner`, the whole of a run that only it uses, half
    /// of a run it shares with the next corner. A corner with no room is left sharp (not listed).
    pub fn corners(&self) -> Vec<Corner> {
        let p = &self.points;
        let n = p.len();
        let mut out = Vec::new();
        for i in 1..n.saturating_sub(1) {
            let (a, b, c) = (p[i - 1], p[i], p[i + 1]);
            let len_in = (b.x - a.x).hypot(b.y - a.y);
            let len_out = (c.x - b.x).hypot(c.y - b.y);
            let share_in = if i > 1 { 2.0 } else { 1.0 };
            let share_out = if i + 2 < n { 2.0 } else { 1.0 };
            let r = self.corner.min(len_in / share_in).min(len_out / share_out);
            if r <= 0.0 {
                continue;
            }
            let from = pt(b.x - (b.x - a.x) * r / len_in, b.y - (b.y - a.y) * r / len_in);
            let to = pt(b.x + (c.x - b.x) * r / len_out, b.y + (c.y - b.y) * r / len_out);
            out.push(Corner { from, at: b, to });
        }
        out
    }
}

/// What a dot is: filled, a merge's ring, HEAD's ring with a dot, the uncommitted changes' dashed ring.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DotKind {
    Plain,
    Merge,
    Head,
    Work,
}

/// The dot, in px; `color` is `None` for the uncommitted changes.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Dot {
    pub x: f32,
    pub y: f32,
    pub color: Option<usize>,
    pub faded: bool,
    pub kind: DotKind,
}

/// The dashed line from the "not committed" row down to HEAD's ring, in a row under it: `Through` a row above HEAD
/// (after a fetch, origin/dev sits over dev), `ToDot` HEAD's own row, from its top to the ring; the lane is HEAD's.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum WorkLine {
    #[default]
    None,
    Through(usize),
    ToDot(usize),
}

/// What one row draws: its strokes, the first under the rest, and its dot over them.
#[derive(Clone, Debug, PartialEq)]
pub struct Shapes {
    pub strokes: Vec<Stroke>,
    pub dot: Dot,
}

/// A lane's column (lanes past the most drawn share the last), and whether it is faded.
pub fn column(lane: usize, s: &LaneSet) -> (usize, bool) {
    if lane >= s.max { (s.max - 1, true) } else { (lane, false) }
}

/// The middle of a lane's column, in px at `px` per dp.
pub fn lane_x(lane: usize, s: &LaneSet, px: f32) -> f32 {
    (s.first + s.lane * column(lane, s).0 as f32) * px
}

/// The lanes' column for `lanes` lanes in use, in dp: the first lane's middle and 2, a spacing per lane (at least
/// one, at most the most drawn), and 4 more when wide (the web's lanesWidth; Android's 12 for the first 10 and 2).
pub fn width_of(lanes: usize, s: &LaneSet, wide: bool) -> f32 {
    s.first + 2.0 + s.lane * lanes.clamp(1, s.max) as f32 + if wide { 4.0 } else { 0.0 }
}

/// A bend's corner, in px: the set's, never more than the spacing less 3, so neighbours' corners do not touch.
pub fn corner(s: &LaneSet, px: f32) -> f32 {
    s.corner.min(s.lane - 3.0).max(0.0) * px
}

/// How many lane columns the rows read need: the widest row (and HEAD's lane under a "not committed" row), at
/// least one, at most the most drawn. The lanes' column is [`width_of`] it.
pub fn columns(rows: &[GraphRow], work: Option<&WorkPlan>, s: &LaneSet) -> usize {
    let widest = rows.iter().map(|r| {
        let l = &r.lanes;
        l.segs.iter().fold(l.width.max(l.lane + 1), |w, g| w.max(g.from + 1).max(g.to + 1))
    });
    let w = widest.chain(work.map(|p| p.lane + 1)).max().unwrap_or(1);
    w.clamp(1, s.max)
}

fn seg_points(g: &Seg, lane: usize, s: &LaneSet, px: f32) -> Vec<Pt> {
    let h = s.row * px;
    let m = h / 2.0;
    let x = |l: usize| lane_x(l, s, px);
    let same = |a: usize, b: usize| column(a, s).0 == column(b, s).0;
    match g.part {
        Part::In if same(g.from, lane) => vec![pt(x(g.from), 0.0), pt(x(lane), m)],
        Part::In => vec![pt(x(g.from), 0.0), pt(x(g.from), m), pt(x(lane), m)],
        Part::Out if same(g.to, lane) => vec![pt(x(lane), m), pt(x(g.to), h)],
        Part::Out => vec![pt(x(lane), m), pt(x(g.to), m), pt(x(g.to), h)],
        Part::Through if same(g.from, g.to) => vec![pt(x(g.from), 0.0), pt(x(g.to), h)],
        Part::Through => vec![pt(x(g.from), 0.0), pt(x(g.from), m), pt(x(g.to), m), pt(x(g.to), h)],
    }
}

/// The dashed line of the uncommitted changes from `y0` to `y1` in `lane`.
fn dash(lane: usize, y0: f32, y1: f32, s: &LaneSet, px: f32) -> Stroke {
    let x = lane_x(lane, s, px);
    Stroke { points: vec![pt(x, y0), pt(x, y1)], corner: 0.0, color: None, faded: column(lane, s).1, dashed: true }
}

/// One row's strokes and dot, in px. `through` straight down, or down to the dot's level, across and down again;
/// `in` down to the dot's level and across to the dot; `out` across from the dot and down. The farthest first, so
/// the near ones lie on top; the "not committed" line (`work`) under them all. `head`: the commit HEAD is on.
pub fn shapes(r: &GraphRow, s: &LaneSet, px: f32, head: bool, work: WorkLine) -> Shapes {
    let h = s.row * px;
    let m = h / 2.0;
    let q = corner(s, px);
    let l = &r.lanes;
    let mut segs: Vec<&Seg> = l.segs.iter().collect();
    segs.sort_by_key(|g| std::cmp::Reverse(g.from.abs_diff(g.to)));
    let mut strokes: Vec<Stroke> = match work {
        WorkLine::None => vec![],
        WorkLine::Through(lane) => vec![dash(lane, 0.0, h, s, px)],
        WorkLine::ToDot(lane) => vec![dash(lane, 0.0, m, s, px)],
    };
    strokes.extend(segs.into_iter().map(|g| Stroke {
        points: seg_points(g, l.lane, s, px),
        corner: q,
        color: Some(g.color),
        faded: column(g.from, s).1 || column(g.to, s).1,
        dashed: false,
    }));
    let kind = if head {
        DotKind::Head
    } else if r.is_merge() {
        DotKind::Merge
    } else {
        DotKind::Plain
    };
    Shapes { strokes, dot: Dot { x: lane_x(l.lane, s, px), y: m, color: Some(l.color), faded: column(l.lane, s).1, kind } }
}

/// Where the "not committed" row's line goes: HEAD's lane, and HEAD's row among those read (`None`: no line down).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct WorkPlan {
    pub lane: usize,
    pub head: Option<usize>,
}

impl WorkPlan {
    /// Whether the line runs down from the "not committed" row.
    pub fn down(&self) -> bool {
        self.head.is_some()
    }

    /// What row `i` carries of the line: through it above HEAD, to the ring on HEAD's row, nothing under it.
    pub fn line(&self, i: usize) -> WorkLine {
        match self.head {
            Some(h) if i < h => WorkLine::Through(self.lane),
            Some(h) if i == h => WorkLine::ToDot(self.lane),
            _ => WorkLine::None,
        }
    }
}

/// The plan for `rows` with HEAD on the commit `head` (lane 0 and no line when it is not among them).
pub fn work_plan(rows: &[GraphRow], head: &str) -> WorkPlan {
    match rows.iter().position(|r| !head.is_empty() && r.hash == head) {
        Some(i) => WorkPlan { lane: rows[i].lanes.lane, head: Some(i) },
        None => WorkPlan::default(),
    }
}

/// Whether the "not committed" row stands on top: files changed, and the whole graph shown (no search, no branch
/// filter, not a flat list).
pub fn shows_work(files: usize, search: &str, filtered: bool, flat: bool) -> bool {
    files > 0 && search.is_empty() && !filtered && !flat
}

/// The "not committed" row: a dashed ring in HEAD's lane, its dashed line down when HEAD is among the rows; the
/// lines coming into the first row's top pass through it, so it joins the row under it.
pub fn work(plan: &WorkPlan, first: Option<&GraphRow>, s: &LaneSet, px: f32) -> Shapes {
    let h = s.row * px;
    let q = corner(s, px);
    let mut strokes: Vec<Stroke> = if plan.down() { vec![dash(plan.lane, h / 2.0, h, s, px)] } else { vec![] };
    let above = first.map_or(&[][..], |r| &r.lanes.segs[..]).iter().filter(|g| g.part != Part::Out);
    strokes.extend(above.map(|g| {
        let x = lane_x(g.from, s, px);
        Stroke { points: vec![pt(x, 0.0), pt(x, h)], corner: q, color: Some(g.color), faded: column(g.from, s).1, dashed: false }
    }));
    Shapes { strokes, dot: Dot { x: lane_x(plan.lane, s, px), y: h / 2.0, color: None, faded: false, kind: DotKind::Work } }
}

/// A worktree a branch is checked out in.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Worktree {
    pub dir: String,
    pub name: String,
    pub short: Option<String>,
}

impl Worktree {
    /// As the person reads it: `short` from a newer server, else `dir`.
    pub fn place(&self) -> &str {
        self.short.as_deref().filter(|s| !s.is_empty()).unwrap_or(&self.dir)
    }
}

/// What a mark names.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum MarkKind {
    #[default]
    Branch,
    Remote,
    Tag,
    Head,
}

impl MarkKind {
    /// The server's name.
    pub fn key(self) -> &'static str {
        match self {
            MarkKind::Branch => "branch",
            MarkKind::Remote => "remote",
            MarkKind::Tag => "tag",
            MarkKind::Head => "head",
        }
    }
    /// From the server's name; anything else is a branch.
    pub fn parse(s: &str) -> Self {
        match s {
            "remote" => MarkKind::Remote,
            "tag" => MarkKind::Tag,
            "head" => MarkKind::Head,
            _ => MarkKind::Branch,
        }
    }
}

/// A mark on a commit: a branch (`current`, its upstream on the same commit, the worktree it is checked out in), a
/// remote branch, a tag, or a detached HEAD.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct RefMark {
    pub name: String,
    pub kind: MarkKind,
    pub current: bool,
    pub remote: Option<String>,
    pub worktree: Option<Worktree>,
}

impl RefMark {
    /// From the route's `{ name, kind, current, remote, worktree }`; `None` without a name.
    pub fn from_json(v: &Value) -> Option<Self> {
        let s = |k: &str| v[k].as_str().map(String::from);
        let worktree = v["worktree"].is_object().then(|| Worktree {
            dir: v["worktree"]["dir"].as_str().unwrap_or("").into(),
            name: v["worktree"]["name"].as_str().unwrap_or("").into(),
            short: v["worktree"]["short"].as_str().map(String::from),
        });
        Some(RefMark {
            name: s("name")?,
            kind: MarkKind::parse(v["kind"].as_str().unwrap_or("")),
            current: v["current"].as_bool().unwrap_or(false),
            remote: s("remote"),
            worktree,
        })
    }

    /// One of git's decorations as an older server sends it ("HEAD -> dev", "HEAD", "tag: v1", "origin/dev", "dev").
    pub fn from_name(s: &str) -> Self {
        let (name, kind, current) = if let Some(b) = s.strip_prefix("HEAD -> ") {
            (b, MarkKind::Branch, true)
        } else if s == "HEAD" {
            (s, MarkKind::Head, false)
        } else if let Some(t) = s.strip_prefix("tag: ") {
            (t, MarkKind::Tag, false)
        } else if s.contains('/') {
            (s, MarkKind::Remote, false)
        } else {
            (s, MarkKind::Branch, false)
        };
        RefMark { name: name.into(), kind, current, ..Default::default() }
    }
}

/// Which menu a mark opens.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MarkMenu {
    Commit,
    Branch,
    Remote,
    Tag,
}

/// markOn: a remote's, a tag's, a branch's menu; a detached HEAD opens the commit's.
pub fn mark_on(m: &RefMark) -> MarkMenu {
    match m.kind {
        MarkKind::Remote => MarkMenu::Remote,
        MarkKind::Tag => MarkMenu::Tag,
        MarkKind::Head => MarkMenu::Commit,
        MarkKind::Branch => MarkMenu::Branch,
    }
}

/// One row of `GET /api/git/graph`: the commit, its marks and its lanes as the server laid them out.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct GraphRow {
    pub hash: String,
    pub short: String,
    pub parents: Vec<String>,
    pub author: String,
    pub email: String,
    pub date: String,
    pub subject: String,
    pub refs: Vec<RefMark>,
    pub lanes: Row,
}

impl GraphRow {
    /// From the route's row; `short` is the hash's first 7 when left out, marks may be objects or git's names.
    pub fn from_json(v: &Value) -> Self {
        let s = |k: &str| v[k].as_str().unwrap_or("").to_string();
        let hash = s("hash");
        let refs = v["refs"].as_array().map(|a| {
            a.iter().filter_map(|m| if m.is_object() { RefMark::from_json(m) } else { m.as_str().map(RefMark::from_name) }).collect()
        });
        GraphRow {
            short: v["short"].as_str().map_or_else(|| hash.chars().take(7).collect(), String::from),
            parents: crate::git_lanes::Commit::from_json(v).parents,
            author: s("author"),
            email: s("email"),
            date: s("date"),
            subject: s("subject"),
            refs: refs.unwrap_or_default(),
            lanes: Row::from_json(v),
            hash,
        }
    }

    /// A merge: more than one parent (its dot is a ring).
    pub fn is_merge(&self) -> bool {
        self.parents.len() > 1
    }
}

/// Where each repository's graph list was scrolled, kept while the tab is away (A18). A place belongs to one
/// opening of the graph: a search, a cleared search or another filter opens at the top, though the old list,
/// leaving the screen, keeps its place after the opening forgot it (F189).
#[derive(Clone, Debug, Default)]
pub struct Places {
    opens: u64,
    kept: HashMap<String, (u64, usize, f32)>,
}

impl Places {
    /// The graph opened from the top (openGraph): its place is forgotten; the opening's number.
    pub fn open(&mut self, repo: &str) -> u64 {
        self.kept.remove(repo);
        self.opens += 1;
        self.opens
    }

    /// Where opening `opened` of `repo` starts: the first row in view and its offset, the top when none was kept.
    pub fn place(&self, repo: &str, opened: u64) -> (usize, f32) {
        self.kept.get(repo).filter(|k| k.0 == opened).map_or((0, 0.0), |k| (k.1, k.2))
    }

    /// A list leaving the screen keeps where it was.
    pub fn keep(&mut self, repo: &str, opened: u64, index: usize, offset: f32) {
        self.kept.insert(repo.to_string(), (opened, index, offset));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::{dir, json, near, text};
    use std::collections::BTreeSet;
    use std::fmt::Debug;

    /// Every mismatch, asserted once at the end with how many were checked.
    #[derive(Default)]
    struct Checks {
        wrong: Vec<String>,
        n: usize,
    }

    impl Checks {
        fn eq<T: PartialEq + Debug>(&mut self, what: &str, got: T, want: T) {
            self.n += 1;
            if got != want {
                self.wrong.push(format!("{what}: {got:?}, not {want:?}"));
            }
        }
        fn ok(&mut self, what: &str, good: bool) {
            self.eq(what, good, true);
        }
        fn done(self) {
            assert!(self.wrong.is_empty(), "{} of {} wrong:\n{}", self.wrong.len(), self.n, self.wrong.join("\n"));
        }
    }

    fn rows(name: &str) -> Vec<GraphRow> {
        json(&format!("git-graph/{name}.json"))["rows"].as_array().unwrap().iter().map(GraphRow::from_json).collect()
    }

    fn seg(from: usize, to: usize, color: usize, part: Part) -> Seg {
        Seg { from, to, color, part }
    }

    fn row(lane: usize, color: usize, parents: &[&str], segs: Vec<Seg>) -> GraphRow {
        GraphRow { parents: parents.iter().map(|p| p.to_string()).collect(), lanes: Row { lane, color, width: 1, segs, ..Default::default() }, ..Default::default() }
    }

    fn geometry() -> Geometry {
        Geometry::parse(&text("git/geometry.json"))
    }

    #[test]
    fn the_geometry_comes_from_its_file() {
        let g = geometry();
        let mut c = Checks::default();
        c.eq("wide", g.wide, LaneSet { row: 28.0, lane: 16.0, first: 10.0, max: 12, corner: 10.0 });
        c.eq("panel", g.panel, LaneSet { row: 44.0, lane: 12.0, first: 10.0, max: 6, corner: 9.0 });
        c.eq("phone", g.phone, LaneSet { row: 56.0, lane: 12.0, first: 10.0, max: 6, corner: 9.0 });
        c.eq("rings", (g.stroke, g.dot, g.merge, g.head, g.head_dot), (1.5, 4.0, 3.5, 6.0, 3.0));
        // The built-in sizes are the file's, so a client without it draws the same.
        c.eq("default", g, Geometry::default());
        c.eq("of", (g.of(Form::Wide), g.of(Form::Panel), g.of(Form::Phone)), (g.wide, g.panel, g.phone));
        // A file that leaves something out keeps the default for it; one that cannot be read is the default.
        let part = Geometry::parse(r#"{"wide":{"lane":20}}"#);
        c.eq("partial lane", part.wide.lane, 20.0);
        c.eq("partial rest", (part.wide.row, part.phone), (28.0, Geometry::DEFAULT.phone));
        c.eq("not json", Geometry::parse("not json"), Geometry::DEFAULT);
        c.eq("not an object", Geometry::parse("[1]"), Geometry::DEFAULT);
        c.eq("not a number", Geometry::parse(r#"{"dot":"big","panel":{"max":0}}"#), Geometry::DEFAULT);
        c.done();
    }

    #[test]
    fn each_part_of_a_row_is_where_it_belongs() {
        let mut c = Checks::default();
        let r = row(1, 2, &[], vec![seg(0, 0, 0, Part::Through), seg(1, 1, 2, Part::In), seg(1, 2, 3, Part::Out)]);
        let phone = geometry().phone;
        let s = shapes(&r, &phone, 2.0, false, WorkLine::None);
        let x = |lane: f32| (10.0 + 12.0 * lane) * 2.0;
        let h = 112.0;
        let by = |k: usize| s.strokes.iter().find(|st| st.color == Some(k)).unwrap();
        // through: top edge to bottom edge; in: top to the dot; out: the dot, sideways at its level, then down.
        c.eq("through", by(0).points.clone(), vec![pt(x(0.0), 0.0), pt(x(0.0), h)]);
        c.eq("in", by(2).points.clone(), vec![pt(x(1.0), 0.0), pt(x(1.0), h / 2.0)]);
        c.eq("out", by(3).points.clone(), vec![pt(x(1.0), h / 2.0), pt(x(2.0), h / 2.0), pt(x(2.0), h)]);
        c.ok("out bends", by(3).bends());
        c.ok("through does not", !by(0).bends());
        c.eq("dot", s.dot, Dot { x: x(1.0), y: h / 2.0, color: Some(2), faded: false, kind: DotKind::Plain });
        // The far strokes first, so the near ones lie on top.
        c.eq("far first", s.strokes[0].color, Some(3));
        c.done();
    }

    #[test]
    fn a_bend_turns_once_with_a_rounded_corner() {
        let g = geometry();
        let (wide, panel, phone) = (g.wide, g.panel, g.phone);
        let mut c = Checks::default();
        // A line coming in from another lane runs down to the dot's level, then sideways to the dot.
        let m = row(0, 0, &["a", "b"], vec![seg(2, 0, 4, Part::In)]);
        let st = shapes(&m, &wide, 1.0, false, WorkLine::None).strokes.remove(0);
        c.eq("in points", st.points.clone(), vec![pt(42.0, 0.0), pt(42.0, 14.0), pt(10.0, 14.0)]);
        // The corner is the set's, never more than the spacing less 3 (so neighbours' corners do not touch).
        c.eq("corner", st.corner, 10.0);
        c.eq("phone corner", corner(&phone, 1.0), 9.0);
        c.eq("narrow corner", corner(&LaneSet { lane: 8.0, corner: 10.0, ..LaneSet::WIDE }, 1.0), 5.0);
        // The web's Q: M42 0 V4 Q42 14 32 14 H10.
        c.eq("in Q", st.corners(), vec![Corner { from: pt(42.0, 4.0), at: pt(42.0, 14.0), to: pt(32.0, 14.0) }]);
        // A through line that changes lanes turns twice at the row's middle: one rounded step, each corner at most
        // half the run between them (the web's M26 0 V6 Q26 14 34 14 H34 Q42 14 42 22 V28).
        let t = shapes(&row(0, 0, &[], vec![seg(1, 2, 0, Part::Through)]), &wide, 1.0, false, WorkLine::None).strokes.remove(0);
        c.eq("through points", t.points.clone(), vec![pt(26.0, 0.0), pt(26.0, 14.0), pt(42.0, 14.0), pt(42.0, 28.0)]);
        let want = vec![
            Corner { from: pt(26.0, 6.0), at: pt(26.0, 14.0), to: pt(34.0, 14.0) },
            Corner { from: pt(34.0, 14.0), at: pt(42.0, 14.0), to: pt(42.0, 22.0) },
        ];
        c.eq("through Q", t.corners(), want);
        // The corners of 10 or 6: an out in the wide form, a step in the panel.
        let o = shapes(&row(0, 0, &[], vec![seg(0, 1, 1, Part::Out)]), &wide, 1.0, false, WorkLine::None).strokes.remove(0);
        c.eq("out Q", o.corners(), vec![Corner { from: pt(16.0, 14.0), at: pt(26.0, 14.0), to: pt(26.0, 24.0) }]);
        let p = shapes(&row(0, 0, &[], vec![seg(1, 2, 0, Part::Through)]), &panel, 1.0, false, WorkLine::None).strokes.remove(0);
        c.ok("panel step 6", p.corners().iter().all(|k| near((k.at.x - k.from.x).abs().max((k.at.y - k.from.y).abs()) as f64, 6.0)));
        c.done();
    }

    #[test]
    fn head_merge_and_uncommitted_dots() {
        let wide = geometry().wide;
        let mut c = Checks::default();
        let m = row(0, 0, &["a", "b"], vec![]);
        c.eq("merge", shapes(&m, &wide, 1.0, false, WorkLine::None).dot.kind, DotKind::Merge);
        c.eq("head", shapes(&m, &wide, 1.0, true, WorkLine::None).dot.kind, DotKind::Head);
        let w = work(&WorkPlan { lane: 1, head: Some(0) }, None, &wide, 1.0);
        c.eq("work dot", (w.dot.kind, w.dot.color), (DotKind::Work, None));
        c.eq("work line", w.strokes.iter().map(|s| (s.points.clone(), s.dashed)).collect::<Vec<_>>(), vec![(vec![pt(26.0, 14.0), pt(26.0, 28.0)], true)]);
        // HEAD not among the rows: no line down.
        c.ok("no line", work(&WorkPlan { lane: 1, head: None }, None, &wide, 1.0).strokes.is_empty());
        // The line goes on to HEAD's ring: straight through a row above it (origin/dev over dev), under its own
        // lines, then from the top of HEAD's row to its ring.
        let above = row(0, 0, &["h"], vec![seg(0, 0, 0, Part::Out)]);
        let through = shapes(&above, &wide, 1.0, false, WorkLine::Through(0)).strokes;
        c.eq("through", through[0].points.clone(), vec![pt(10.0, 0.0), pt(10.0, 28.0)]);
        c.ok("dashed under", through[0].dashed && !through.last().unwrap().dashed);
        let to_ring = shapes(&m, &wide, 1.0, true, WorkLine::ToDot(0)).strokes.remove(0);
        c.eq("to the ring", to_ring.points, vec![pt(10.0, 0.0), pt(10.0, 14.0)]);
        c.ok("no dashes", shapes(&m, &wide, 1.0, false, WorkLine::None).strokes.iter().all(|s| !s.dashed));
        c.done();
    }

    #[test]
    fn git_graph_not_committed_row() {
        let wide = geometry().wide;
        let mut c = Checks::default();
        // Shown only over the whole graph with files changed.
        c.eq("shown", (shows_work(2, "", false, false), shows_work(0, "", false, false)), (true, false));
        c.eq("hidden", (shows_work(2, "fix", false, false), shows_work(2, "", true, false), shows_work(2, "", false, true)), (false, false, false));
        // HEAD on crossing's third row (feature/a's second commit, lane 1): through the two above, to its ring.
        let rs = rows("crossing");
        let plan = work_plan(&rs, &rs[2].hash);
        c.eq("plan", plan, WorkPlan { lane: 1, head: Some(2) });
        c.eq("lines", (0..4).map(|i| plan.line(i)).collect::<Vec<_>>(), vec![WorkLine::Through(1), WorkLine::Through(1), WorkLine::ToDot(1), WorkLine::None]);
        c.eq("not there", work_plan(&rs, "nope"), WorkPlan::default());
        c.eq("no head", work_plan(&rs, ""), WorkPlan::default());
        // HEAD's lane counts in the lanes' column even when the rows above are narrower.
        let narrow = vec![row(0, 0, &["b"], vec![seg(0, 0, 0, Part::Out)])];
        c.eq("columns", (columns(&narrow, None, &wide), columns(&narrow, Some(&WorkPlan { lane: 3, head: None }), &wide)), (1, 4));
        c.eq("no rows", columns(&[], None, &wide), 1);
        c.done();
    }

    #[test]
    fn lanes_past_the_most_drawn_share_the_last_column_faded() {
        let g = geometry();
        let (wide, phone) = (g.wide, g.phone);
        let mut c = Checks::default();
        let many = rows("many-branches");
        c.eq("widest", many.iter().map(|r| r.lanes.width).max(), Some(12));
        c.eq("phone columns", columns(&many, None, &phone), 6);
        c.eq("wide columns", columns(&many, None, &wide), 12);
        let far = many.iter().find(|r| r.lanes.lane >= 6).unwrap();
        let s = shapes(far, &phone, 1.0, false, WorkLine::None);
        c.ok("far faded", s.dot.faded);
        c.eq("last column", s.dot.x, lane_x(5, &phone, 1.0));
        // Every line that touches a lane past the most is faded, and none is drawn past the last column.
        for r in &many {
            let sh = shapes(r, &phone, 1.0, false, WorkLine::None);
            let past = r.lanes.segs.iter().filter(|g| g.from >= 6 || g.to >= 6).count();
            c.eq(&format!("{}: faded lines", r.short), sh.strokes.iter().filter(|st| st.faded).count(), past);
            c.ok(&format!("{}: in the columns", r.short), sh.strokes.iter().flat_map(|st| &st.points).all(|p| p.x <= lane_x(5, &phone, 1.0)));
        }
        // Lanes inside the most drawn are whole.
        c.ok("near whole", !shapes(many.iter().find(|r| r.lanes.lane == 0).unwrap(), &phone, 1.0, false, WorkLine::None).dot.faded);
        c.eq("alpha", FADED, 0.4);
        c.done();
    }

    #[test]
    fn each_row_meets_the_next() {
        let mut c = Checks::default();
        for name in ["one-merge", "crossing", "many-branches"] {
            let rs = rows(name);
            for (i, w) in rs.windows(2).enumerate() {
                let bottom: BTreeSet<usize> = w[0].lanes.segs.iter().filter(|s| s.part != Part::In).map(|s| s.to).collect();
                let top: BTreeSet<usize> = w[1].lanes.segs.iter().filter(|s| s.part != Part::Out).map(|s| s.from).collect();
                c.eq(&format!("{name}: row {i}'s bottom edge meets row {}'s top", i + 1), bottom, top);
            }
        }
        c.done();
    }

    /// The strokes of `list` (one row's shapes each, top to bottom) meet edge to edge: each line reaches an edge
    /// upright at one x, the next row takes it there in its colour, the dot's ends are at the dot, corners fit.
    fn meet(c: &mut Checks, what: &str, list: &[Shapes], s: &LaneSet, px: f32) {
        let h = s.row * px;
        let m = h / 2.0;
        let key = |st: &Stroke, p: Pt| ((p.x * 100.0).round() as i64, st.color, st.faded, st.dashed);
        for (i, sh) in list.iter().enumerate() {
            for st in &sh.strokes {
                let (p, n) = (&st.points, st.points.len());
                let (a, z) = (p[0], p[n - 1]);
                let at = format!("{what} row {i} {p:?}");
                c.ok(&format!("{at}: starts at the top or the dot"), a.y == 0.0 || (a.y == m && a.x == sh.dot.x));
                c.ok(&format!("{at}: ends at the bottom or the dot"), z.y == h || (z.y == m && z.x == sh.dot.x));
                c.ok(&format!("{at}: upright at the edges"), (a.y != 0.0 || p[1].x == a.x) && (z.y != h || p[n - 2].x == z.x));
                c.ok(&format!("{at}: square runs"), p.windows(2).all(|w| w[0].x == w[1].x || w[0].y == w[1].y));
                let ks = st.corners();
                let fits = p.windows(2).enumerate().all(|(j, w)| {
                    let len = (w[1].x - w[0].x).abs() + (w[1].y - w[0].y).abs();
                    let used: f32 = ks.iter().filter(|k| k.at == w[0] && j > 0).map(|k| (k.to.x - k.at.x).abs() + (k.to.y - k.at.y).abs()).sum::<f32>()
                        + ks.iter().filter(|k| k.at == w[1] && j + 2 < n).map(|k| (k.from.x - k.at.x).abs() + (k.from.y - k.at.y).abs()).sum::<f32>();
                    used <= len + 1e-3
                });
                c.ok(&format!("{at}: corners fit their runs"), fits && ks.len() == n - 2);
            }
            if let Some(next) = list.get(i + 1) {
                let bottom: BTreeSet<_> = sh.strokes.iter().filter_map(|st| st.points.last().filter(|p| p.y == h).map(|p| key(st, *p))).collect();
                let top: BTreeSet<_> = next.strokes.iter().filter_map(|st| st.points.first().filter(|p| p.y == 0.0).map(|p| key(st, *p))).collect();
                c.eq(&format!("{what}: row {i}'s bottom meets row {}'s top", i + 1), bottom, top);
            }
        }
    }

    #[test]
    fn git_graph_rows_meet_edge_to_edge() {
        let g = geometry();
        let mut c = Checks::default();
        let mut cases = 0;
        for sub in ["git-graph", "git-lanes"] {
            let mut names: Vec<String> = std::fs::read_dir(dir().join(sub)).unwrap().filter_map(|e| e.ok()?.file_name().into_string().ok()).collect();
            names.retain(|n| n.ends_with(".json"));
            names.sort();
            for n in names {
                let rs: Vec<GraphRow> = json(&format!("{sub}/{n}"))["rows"].as_array().unwrap().iter().map(GraphRow::from_json).collect();
                for form in [Form::Wide, Form::Panel, Form::Phone] {
                    let s = g.of(form);
                    for px in [1.0, 1.5, 2.75] {
                        cases += 1;
                        let plain: Vec<Shapes> = rs.iter().map(|r| shapes(r, &s, px, false, WorkLine::None)).collect();
                        meet(&mut c, &format!("{sub}/{n} {form:?} {px}"), &plain, &s, px);
                        // With the "not committed" row on top and its line down to HEAD on the third row.
                        let hi = 2.min(rs.len() - 1);
                        let plan = work_plan(&rs, &rs[hi].hash);
                        let mut with = vec![work(&plan, rs.first(), &s, px)];
                        with.extend(rs.iter().enumerate().map(|(i, r)| shapes(r, &s, px, i == hi, plan.line(i))));
                        meet(&mut c, &format!("{sub}/{n} {form:?} {px} not committed"), &with, &s, px);
                    }
                }
            }
        }
        assert_eq!(cases, 17 * 9, "fixtures read");
        c.done();
    }

    #[test]
    fn a_merge_is_drawn_as_one() {
        let g = geometry();
        let mut c = Checks::default();
        let m = rows("one-merge");
        c.ok("is a merge", m[0].is_merge());
        c.eq("ring", shapes(&m[0], &g.wide, 1.0, false, WorkLine::None).dot.kind, DotKind::Merge);
        c.eq("columns", columns(&m, None, &g.wide), 2);
        // The column: 12 and the lanes' spacing for each, and 4 more when wide (the mockup's).
        c.eq("wide width", width_of(2, &g.wide, true), 12.0 + 16.0 * 2.0 + 4.0);
        c.eq("phone width", width_of(30, &g.phone, false), 12.0 + 12.0 * 6.0);
        c.eq("at least one", width_of(0, &g.panel, false), 12.0 + 12.0);
        c.done();
    }

    #[test]
    fn refs_and_worktrees_read_from_the_rows() {
        let mut c = Checks::default();
        // The server's samples: the current branch on its tip, and a detached HEAD as its own mark.
        let cross = rows("crossing");
        let main = &cross.iter().find(|r| r.refs.iter().any(|m| m.current)).unwrap().refs[0];
        c.eq("main", (main.name.as_str(), main.kind), ("main", MarkKind::Branch));
        let det = rows("detached");
        let heads: Vec<&RefMark> = det.iter().flat_map(|r| &r.refs).filter(|m| m.kind == MarkKind::Head).collect();
        c.eq("head", heads.iter().map(|m| (m.name.as_str(), m.worktree.is_none())).collect::<Vec<_>>(), vec![("HEAD", true)]);
        c.eq("short", (cross[0].short.len(), cross[0].hash.starts_with(&cross[0].short)), (7, true));
        // The route's shape (shapeRefs in src/git-routes.js), held here in a small sample of its own.
        let own = GraphRow::from_json(&serde_json::json!({ "hash": "a1b2c3d4e5", "parents": ["b2"], "refs": [
            { "name": "dev", "kind": "branch", "current": true, "remote": "origin/dev", "worktree": null },
            { "name": "fix/login", "kind": "branch", "current": false, "remote": null, "worktree": { "dir": "/home/me/wt/fix", "name": "fix" } },
            { "name": "origin/main", "kind": "remote" },
            { "name": "v1.22.0", "kind": "tag" },
            { "name": "HEAD", "kind": "head", "worktree": { "dir": "/home/me/wt/spike", "name": "spike", "short": "~/wt/spike" } },
            { "kind": "tag" }, 7 ] }));
        let r = &own.refs;
        c.eq("dev", (r[0].current, r[0].remote.as_deref()), (true, Some("origin/dev")));
        c.eq("fix", r[1].worktree.as_ref().map(|w| (w.name.as_str(), w.dir.as_str(), w.place())), Some(("fix", "/home/me/wt/fix", "/home/me/wt/fix")));
        c.eq("kinds", r.iter().map(|m| m.kind.key()).collect::<Vec<_>>(), vec!["branch", "branch", "remote", "tag", "head"]);
        c.eq("spike", r[4].worktree.as_ref().map(|w| (w.name.as_str(), w.place())), Some(("spike", "~/wt/spike")));
        c.eq("own short", own.short.as_str(), "a1b2c3d");
        c.eq("head's menu", mark_on(&RefMark { name: "HEAD".into(), kind: MarkKind::Head, ..Default::default() }), MarkMenu::Commit);
        c.eq("menus", r.iter().map(mark_on).collect::<Vec<_>>(), vec![MarkMenu::Branch, MarkMenu::Branch, MarkMenu::Remote, MarkMenu::Tag, MarkMenu::Commit]);
        // An older server's decorations.
        let old = GraphRow::from_json(&serde_json::json!({ "hash": "h", "refs": ["HEAD -> dev", "HEAD", "tag: v1", "origin/dev", "main"] }));
        let got: Vec<(&str, &str, bool)> = old.refs.iter().map(|m| (m.name.as_str(), m.kind.key(), m.current)).collect();
        c.eq("decorations", got, vec![("dev", "branch", true), ("HEAD", "head", false), ("v1", "tag", false), ("origin/dev", "remote", false), ("main", "branch", false)]);
        c.ok("refs not a list", GraphRow::from_json(&serde_json::json!({ "hash": "h", "refs": "x" })).refs.is_empty());
        c.done();
    }

    #[test]
    fn a_search_or_a_filter_opens_at_the_top() {
        // F189: after the graph was scrolled, a search, Clear the search or another filter opens at the top, never
        // at the old list's place, though the old list, leaving the screen, keeps its place after the opening.
        let mut c = Checks::default();
        let mut p = Places::default();
        let all = p.open("r");
        c.eq("first", p.place("r", all), (0, 0.0));
        let search = p.open("r");
        p.keep("r", all, 60, 0.0);
        c.eq("search at the top", p.place("r", search), (0, 0.0));
        let cleared = p.open("r");
        p.keep("r", search, 69, 3.0);
        c.eq("cleared at the top", p.place("r", cleared), (0, 0.0));
        let dev = p.open("r");
        p.keep("r", cleared, 50, 0.0);
        c.eq("filter at the top", p.place("r", dev), (0, 0.0));
        // The same opening, away and back (A18): its place is kept, and only for that repository.
        p.keep("r", dev, 40, 12.5);
        c.eq("back", p.place("r", dev), (40, 12.5));
        c.eq("another repository", p.place("other", dev), (0, 0.0));
        c.done();
    }
}
