//! The words on the factory canvas's lines: tools/factory-flow/src/convert.js edgeRole (what a line says),
//! wordsWidth, placeSideWords (a lane's words), the placing of every other line's words (toFlow's entryWords),
//! HOLD_WORDS and holdWords (who holds a step in a Dry run), as Android's FactoryGraphModel has them, with its
//! collate (the web's localeCompare for ids). Held, with model.rs, by Android's factory-canvas.json (every line's
//! words and where they sit).

use serde_json::Value;
use std::cmp::Ordering;
use std::collections::HashMap;

use super::route::{js_hypot, js_round, last_across, middle_of, p, Bounds, P};
use super::tree::{self, js_len, BranchTree};

/// Words on a line are 20 high and kept 8 apart.
pub const WORDS_H: f64 = 20.0;
pub const WORDS_GAP: f64 = 8.0;
/// How far inside its frame a side line and its words keep, at least.
pub const SIDE_IN: f64 = 8.0;
/// A frame's head, under which words may stand inside it.
const FRAME_HEAD: f64 = 44.0;
/// Built-in output words are written small on the line ("no, max 2"); the person's own words keep their case.
const LOWER: [&str; 5] = ["Yes", "No", "None", "Done", "Timed out"];

/// The room words on a line take: 11 px type, 6 px each side.
pub fn words_width(s: &str) -> f64 {
    (js_len(s) as f64 * 6.2).ceil() + 14.0
}

/// What a connection is, for its tone and its words.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RoleKind {
    /// Dashed: a note's label.
    Note,
    /// A manager's Finish.
    Finish,
    /// A manager's branch going out: its name.
    Branch,
    /// Back to the manager whose branch it is in: "<Branch> back".
    Return,
    /// The output's words and its round limit ("no, max 2").
    Flow,
}

/// A connection's role, its words, and the branch it goes out on or comes back from (home, id, name).
#[derive(Clone, Debug, PartialEq)]
pub struct Role {
    pub kind: RoleKind,
    pub label: String,
    pub branch: Option<(String, String, String)>,
}

/// What a connection is and says (convert.js edgeRole); `tree` is the Director's walk (branch_tree, not loose).
pub fn edge_role(f: &Value, tree: &BranchTree, e: &Value) -> Role {
    let s = tree::node(f, tree::source(e));
    let t = tree::node(f, tree::target(e));
    let note = tree::note_label(e);
    let role = |kind, label: String, branch| Role { kind, label, branch };
    if tree::edge_kind(e) == "note" {
        return role(RoleKind::Note, if note.is_empty() { "note".into() } else { note.into() }, None);
    }
    let mut bits = Vec::new();
    if tree::require_note(e) {
        bits.push(format!("{} required", if note.is_empty() { "note" } else { note }));
    } else if !note.is_empty() {
        bits.push(note.to_string());
    }
    let join = |l: Vec<String>| l.into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(", ");
    let handle = tree::source_handle(e);
    if handle == "finish" {
        return role(RoleKind::Finish, join([vec!["Finish".to_string()], bits].concat()), None);
    }
    if let Some(br) = tree::branches_of(s).into_iter().find(|b| b.id == handle) {
        let name = if br.name.is_empty() { "Branch".to_string() } else { br.name.clone() };
        let shown = if br.name.is_empty() { br.id.clone() } else { br.name.clone() };
        let home = s.map(tree::node_id).unwrap_or("").to_string();
        return role(RoleKind::Branch, join([vec![name], bits].concat()), Some((home, br.id, shown)));
    }
    let raw = s.map(|s| tree::handle_label(s, handle)).unwrap_or_default();
    let hl = if LOWER.contains(&raw.as_str()) { raw.to_lowercase() } else { raw };
    let max = tree::max_rounds(e);
    let max = if max > 0 { vec![format!("max {max}")] } else { Vec::new() };
    if let (Some(t), Some(at)) = (t, tree.branch_at(tree::source(e))) {
        if tree::node_type(t) == "manager" && at.home == tree::node_id(t) {
            let name = tree::branches_of(Some(t)).into_iter().find(|b| b.id == at.id).map(|b| if b.name.is_empty() { b.id } else { b.name }).unwrap_or_default();
            let who = if tree::employee_id(t).is_empty() {
                "the Director".to_string()
            } else {
                [tree::shown_name(tree::person(f, tree::employee_id(t))), tree::shown_label(Some(t))].into_iter().find(|s| !s.is_empty()).unwrap_or_else(|| "its manager".into())
            };
            let words = if !hl.is_empty() { format!("{hl}: back to {who}") } else if !name.is_empty() { format!("{name} back") } else { String::new() };
            return role(RoleKind::Return, join([vec![words], max, bits].concat()), Some((at.home.clone(), at.id.clone(), name)));
        }
    }
    role(RoleKind::Flow, join([vec![hl], max, bits].concat()), None)
}

/// The words of who holds a step in a Dry run, by its token's status.
pub const HOLD_WORDS: [(&str, &str); 7] = [
    ("work", "Working"),
    ("answer", "Deciding"),
    ("ask", "Waiting on you"),
    ("join", "Waiting"),
    ("wait", "Waiting"),
    ("delegated", "On a job"),
    ("idle", "Waiting for its branches"),
];

fn hold_word(status: &str) -> Option<&'static str> {
    HOLD_WORDS.iter().find(|(k, _)| *k == status).map(|(_, w)| *w)
}

/// Who holds a step (convert.js holdWords): the first holder not waiting for its branches, "×N" when N hold it that
/// way (F262); "" when nobody does.
pub fn hold_words(statuses: &[&str]) -> String {
    let list: Vec<&str> = statuses.iter().copied().filter(|s| hold_word(s).is_some()).collect();
    let Some(&t) = list.iter().find(|s| **s != "idle").or(list.first()) else { return String::new() };
    let words = hold_word(t).unwrap_or("");
    let n = list.iter().filter(|s| hold_word(s) == Some(words)).count();
    if n > 1 { format!("{words} ×{n}") } else { words.to_string() }
}

/// Ids in the order JavaScript's localeCompare puts them: marks before digits before letters, letters by their
/// letter whatever their case, and on a tie the small letter first.
pub fn collate(a: &str, b: &str) -> Ordering {
    let cls = |c: char| if c.is_alphabetic() { 2 } else if c.is_numeric() { 1 } else { 0 };
    let low = |c: char| c.to_lowercase().next().unwrap_or(c);
    let (ac, bc): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    for (&x, &y) in ac.iter().zip(&bc) {
        if cls(x) != cls(y) {
            return cls(x).cmp(&cls(y));
        }
        let c = low(x).cmp(&low(y));
        if c != Ordering::Equal {
            return c;
        }
    }
    if ac.len() != bc.len() {
        return ac.len().cmp(&bc.len());
    }
    for (&x, &y) in ac.iter().zip(&bc) {
        if x != y {
            return if x.is_lowercase() { Ordering::Less } else { Ordering::Greater };
        }
    }
    Ordering::Equal
}

/// Where words may stand: never on a step (4 round it) nor other words (8 apart), never across an open frame's
/// border or on its title line.
pub struct Room {
    taken: Vec<Bounds>,
    open: Vec<Bounds>,
}

impl Room {
    /// The room left round these steps and closed boxes, with these open frames.
    pub fn new(steps: &[Bounds], open: Vec<Bounds>) -> Self {
        Room { taken: steps.iter().map(|r| Bounds::new(r.x0 - 4.0, r.y0 - 4.0, r.x1 + 4.0, r.y1 + 4.0)).collect(), open }
    }
    fn across(&self, r: &Bounds) -> bool {
        self.open.iter().any(|b| r.meets(b) && !(r.x0 >= b.x0 + 4.0 && r.x1 <= b.x1 - 4.0 && r.y0 >= b.y0 + FRAME_HEAD && r.y1 <= b.y1 - 4.0))
    }
    /// Whether words may stand in `r`.
    pub fn free(&self, r: &Bounds) -> bool {
        !self.across(r) && !self.taken.iter().any(|o| r.meets(o))
    }
    /// Words now stand in `r`.
    pub fn take(&mut self, r: Bounds) {
        self.taken.push(r);
    }
}

/// A lane's words: their centre and their left and right.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SideWords {
    pub x: f64,
    pub y: f64,
    pub x0: f64,
    pub x1: f64,
}

/// A line that runs in a lane, for placeSideWords: its lane's x and index, its runs to and from the lane, how long
/// its upright is (the shortest are placed first), its words, and the open frame it runs in.
pub struct SideLine {
    pub id: String,
    pub lane_x: f64,
    pub lane_idx: usize,
    pub top: f64,
    pub bottom: f64,
    pub span: f64,
    pub words: String,
    pub frame: Option<Bounds>,
}

/// Where the words of the lines in lanes go (placeSideWords): on the upright, at the height it prefers, else the
/// nearest free one, centred, else just right of it, else just left, else against its frame's inner edge.
pub fn place_side_words(mut lines: Vec<SideLine>, room: &mut Room) -> HashMap<String, SideWords> {
    lines.sort_by(|a, b| a.span.total_cmp(&b.span).then(a.lane_x.total_cmp(&b.lane_x)).then_with(|| collate(&a.id, &b.id)));
    let half = WORDS_H / 2.0 + WORDS_GAP / 2.0;
    let mut out = HashMap::new();
    for l in lines.iter().filter(|l| !l.words.is_empty()) {
        let (x, top, bottom) = (l.lane_x, l.top, l.bottom);
        let want = top + (bottom - top) * (0.25 + 0.17 * (l.lane_idx % 4) as f64);
        let w = words_width(&l.words);
        let lo = top.min(bottom) + WORDS_H / 2.0;
        let hi = top.max(bottom) - WORDS_H / 2.0;
        let mut ys = vec![want];
        let mut d = 4.0;
        while d <= (hi - lo).max(0.0) + 4.0 {
            if want - d >= lo {
                ys.push(want - d);
            }
            if want + d <= hi {
                ys.push(want + d);
            }
            d += 4.0;
        }
        let in_l = l.frame.as_ref().map_or(f64::NEG_INFINITY, |f| f.x0 + SIDE_IN);
        let in_r = l.frame.as_ref().map_or(f64::INFINITY, |f| f.x1 - SIDE_IN);
        let mut spots = vec![(x - w / 2.0, x + w / 2.0), (x + 6.0, x + 6.0 + w), (x - 6.0 - w, x - 6.0)];
        if l.frame.is_some() {
            spots.push((in_r - w, in_r));
        }
        let mut pick = None;
        'spots: for (ax0, ax1) in spots.into_iter().filter(|(a, b)| *a >= in_l && *b <= in_r) {
            for &y in &ys {
                if y < lo - 0.5 || y > hi + 0.5 {
                    continue;
                }
                if room.free(&Bounds::new(ax0 - WORDS_GAP / 2.0, y - half, ax1 + WORDS_GAP / 2.0, y + half)) {
                    pick = Some(SideWords { x: (ax0 + ax1) / 2.0, y, x0: ax0, x1: ax1 });
                    break 'spots;
                }
            }
        }
        let k = pick.unwrap_or_else(|| {
            let ax0 = in_l.max((x - w / 2.0).min(in_r - w));
            SideWords { x: ax0 + w / 2.0, y: want, x0: ax0, x1: ax0 + w }
        });
        room.take(Bounds::new(k.x0 - WORDS_GAP / 2.0, k.y - half, k.x1 + WORDS_GAP / 2.0, k.y + half));
        out.insert(l.id.clone(), SideWords { x: js_round(k.x), y: js_round(k.y), x0: js_round(k.x0), x1: js_round(k.x1) });
    }
    out
}

/// Any other line with words, for placing them: its role and words, its points as drawn, its handle's point, the
/// point over its target it comes in at, the open frame it goes into (a branch's words may stand just over it), and
/// whether it is drawn as React Flow's smooth step (`mid` is then React Flow's place for its words).
pub struct PlainLine {
    pub id: String,
    pub kind: RoleKind,
    pub words: String,
    pub pts: Vec<P>,
    pub from: P,
    pub into: P,
    pub entry_frame: Option<Bounds>,
    pub smooth: bool,
    pub mid: P,
}

impl PlainLine {
    /// Where its words sit by default: React Flow's place for a smooth step, a routed branch's last run across, else
    /// the middle of the line.
    pub fn default_mid(pts: &[P], kind: RoleKind, smooth_mid: Option<P>) -> P {
        smooth_mid.or(if kind == RoleKind::Branch { last_across(pts) } else { None }).unwrap_or_else(|| middle_of(pts))
    }
}

struct Along {
    x: f64,
    y: f64,
    up: bool,
    to_end: f64,
}

/// The words of every other line, on the line as drawn: where React Flow puts them or the nearest free place along
/// the same line, clear of every other line where they may be (F261); a Finish's first on its own upright, off its
/// corners; a branch's just over the frame it goes into or on its own last run across; else beside the line.
/// `runs`: every run of every line (its id the line's). Rounded as the web's.
pub fn place_line_words(mut lines: Vec<PlainLine>, runs: &[Bounds], room: &mut Room) -> HashMap<String, P> {
    let branch = |l: &PlainLine| l.kind == RoleKind::Branch;
    lines.sort_by(|a, b| branch(b).cmp(&branch(a)).then_with(|| collate(&a.id, &b.id)));
    let half = WORDS_H / 2.0 + WORDS_GAP / 2.0;
    let mut out = HashMap::new();
    for l in lines.iter().filter(|l| !l.words.is_empty()) {
        let w = words_width(&l.words);
        let rect = |q: P| Bounds::new(q.x - w / 2.0 - WORDS_GAP / 2.0, q.y - half, q.x + w / 2.0 + WORDS_GAP / 2.0, q.y + half);
        let (a, into, mid, pts) = (l.from, l.into, l.mid, &l.pts);
        let mut spots: Vec<P> = Vec::new();
        if let Some(b) = l.entry_frame.as_ref().filter(|_| branch(l)) {
            let mut y = b.y0 - WORDS_H / 2.0 - 4.0;
            for _ in 0..12 {
                spots.push(p(into.x, y));
                y -= 4.0;
            }
        }
        let entry = spots.clone();
        let mut along = Vec::new();
        for i in 1..pts.len() {
            let (s, q) = (pts[i - 1], pts[i]);
            let n = ((js_hypot(q.x - s.x, q.y - s.y) / 4.0).floor() as usize).max(1);
            for k in 0..=n {
                let (kf, nf) = (k as f64, n as f64);
                along.push(Along { x: s.x + ((q.x - s.x) * kf) / nf, y: s.y + ((q.y - s.y) * kf) / nf, up: s.x == q.x, to_end: ((q.y - s.y).abs() * k.min(n - k) as f64) / nf });
            }
        }
        let mut keyed: Vec<(f64, Along)> = along.into_iter().map(|o| (js_hypot(o.x - mid.x, o.y - mid.y), o)).collect();
        keyed.sort_by(|x, y| x.0.total_cmp(&y.0));
        let from_mid: Vec<Along> = keyed.into_iter().map(|(_, o)| o).collect();
        // A routed branch's: every place by its own stretch (40 up or down of it) before any on the shared way.
        let groups: Vec<Vec<&Along>> = if branch(l) && !l.smooth {
            vec![from_mid.iter().filter(|o| (o.y - mid.y).abs() <= 40.0).collect(), from_mid.iter().filter(|o| (o.y - mid.y).abs() > 40.0).collect()]
        } else {
            vec![from_mid.iter().collect()]
        };
        let between = |y: f64| y > a.y + half && y < into.y - half;
        for g in &groups {
            spots.extend(g.iter().filter(|o| between(o.y)).map(|o| p(o.x, o.y)));
            for o in g.iter().filter(|o| o.up && between(o.y)) {
                spots.push(p(o.x + w / 2.0 + 6.0, o.y));
                spots.push(p(o.x - w / 2.0 - 6.0, o.y));
            }
            for o in g.iter().filter(|o| !o.up) {
                spots.push(p(o.x, o.y - half - 2.0));
                spots.push(p(o.x, o.y + half + 2.0));
            }
        }
        let clear = |o: &Bounds| !runs.iter().any(|q| q.id != l.id && q.meets(o));
        let best: Vec<P> = match l.kind {
            RoleKind::Finish => from_mid.iter().filter(|o| o.up && o.to_end >= half).map(|o| p(o.x, o.y)).chain(spots.iter().copied()).collect(),
            RoleKind::Branch => entry.iter().copied().chain(from_mid.iter().filter(|o| !o.up && (o.y - mid.y).abs() < 1.0).map(|o| p(o.x, o.y))).collect(),
            _ => spots.clone(),
        };
        let at = best
            .iter()
            .find(|q| {
                let o = rect(**q);
                clear(&o) && room.free(&o)
            })
            .or_else(|| spots.iter().find(|q| room.free(&rect(**q))))
            .copied()
            .unwrap_or(mid);
        room.take(rect(at));
        out.insert(l.id.clone(), p(js_round(at.x), js_round(at.y)));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    // FactoryBranchesTest "ids sort as the web's" and convert.js holdWords (F262).
    #[test]
    fn collate_and_hold_words() {
        let mut ids = vec!["eB", "eA", "ea", "eb2", "e1", "e_1"];
        ids.sort_by(|a, b| collate(a, b));
        assert_eq!(ids, vec!["e_1", "e1", "ea", "eA", "eB", "eb2"]);
        assert_eq!(hold_words(&[]), "");
        assert_eq!(hold_words(&["idle", "work"]), "Working");
        assert_eq!(hold_words(&["work", "work", "idle"]), "Working ×2");
        assert_eq!(hold_words(&["join", "wait", "zzz"]), "Waiting ×2");
        assert_eq!(hold_words(&["idle"]), "Waiting for its branches");
        assert_eq!(words_width("Finish"), 52.0);
    }
}
