//! Ports the server's branch graph layout, layoutLanes and COLORS (src/git/lanes.js), held by every file of
//! scripts/fixtures/git-lanes/ (the layout's own cases, some page by page with the carry) and
//! scripts/fixtures/git-graph/ (the spec's eight, from the real route), as scripts/test-git-lanes.mjs checks them.
//!
//! Commits come in topological order (every commit before its parents). A commit takes the leftmost lane waiting
//! for it (any other lane waiting for it ends there, joining in); its first parent keeps its lane and colour; each
//! other parent goes to a lane already waiting for it, or to the leftmost free lane. A tip opens a lane the same
//! way. Lanes never move sideways: a free one is reused, trailing free ones are dropped. Colours go by the order
//! lanes start, skipping a colour a lane beside the new one has, while eight suffice. The carry a page gives back
//! lays out the next page so that it joins it. The clients do not lay out (D2): they read the server's rows.

use serde_json::{json, Value};

/// The colours a lane can have: a row's and a line's colour is 0 to 7.
pub const COLORS: usize = 8;

/// One commit as the layout takes it.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Commit {
    pub hash: String,
    pub parents: Vec<String>,
}

impl Commit {
    /// From `{ hash, parents }` (a commit or a server row); parents that are not a list are none.
    pub fn from_json(v: &Value) -> Self {
        let parents = v["parents"].as_array().map(|a| a.iter().filter_map(|p| p.as_str().map(String::from)).collect()).unwrap_or_default();
        Commit { hash: v["hash"].as_str().unwrap_or("").to_string(), parents }
    }
}

/// Which part of a row a line is: `Through` top edge at `from` to bottom edge at `to`; `In` top edge at `from` to
/// the dot; `Out` the dot to the bottom edge at `to`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Part {
    #[default]
    Through,
    In,
    Out,
}

impl Part {
    /// The server's name.
    pub fn key(self) -> &'static str {
        match self {
            Part::Through => "through",
            Part::In => "in",
            Part::Out => "out",
        }
    }
    /// From the server's name; anything else is a through line (as Android reads it).
    pub fn parse(s: &str) -> Self {
        match s {
            "in" => Part::In,
            "out" => Part::Out,
            _ => Part::Through,
        }
    }
}

/// One line of a row.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Seg {
    pub from: usize,
    pub to: usize,
    pub color: usize,
    pub part: Part,
}

impl Seg {
    /// From `{ from, to, color, part }`.
    pub fn from_json(v: &Value) -> Self {
        Seg { from: int(&v["from"]), to: int(&v["to"]), color: int(&v["color"]), part: Part::parse(v["part"].as_str().unwrap_or("")) }
    }
    /// As the server answers it.
    pub fn to_json(&self) -> Value {
        json!({ "from": self.from, "to": self.to, "color": self.color, "part": self.part.key() })
    }
}

/// One row's lanes: the dot's lane and colour, the columns it draws in, its lines (throughs, then ins, then outs).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Row {
    pub hash: String,
    pub lane: usize,
    pub color: usize,
    pub width: usize,
    pub segs: Vec<Seg>,
}

impl Row {
    /// The lane parts of a row `{ hash, lane, color, width, segs }` (a server row's other fields are left).
    pub fn from_json(v: &Value) -> Self {
        let segs = v["segs"].as_array().map(|a| a.iter().map(Seg::from_json).collect()).unwrap_or_default();
        Row { hash: v["hash"].as_str().unwrap_or("").to_string(), lane: int(&v["lane"]), color: int(&v["color"]), width: int(&v["width"]), segs }
    }
    /// As the server answers it, the lane parts only.
    pub fn to_json(&self) -> Value {
        let segs: Vec<Value> = self.segs.iter().map(Seg::to_json).collect();
        json!({ "hash": self.hash, "lane": self.lane, "color": self.color, "width": self.width, "segs": segs })
    }
}

/// A lane in use: the commit it waits for and its colour.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Lane {
    pub hash: String,
    pub color: usize,
}

/// What a page leaves for the next: the lanes (a free one is `None`) and the next colour in order.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Carry {
    pub lanes: Vec<Option<Lane>>,
    pub next: usize,
}

impl Carry {
    /// From `{ lanes: [{ hash, color } | null], next }`; lanes that are not a list are none, a `next` that is not
    /// a whole number is 0.
    pub fn from_json(v: &Value) -> Self {
        let lanes = v["lanes"].as_array().map(|a| {
            a.iter().map(|l| if l.is_object() { Some(Lane { hash: l["hash"].as_str().unwrap_or("").to_string(), color: int(&l["color"]) }) } else { None }).collect()
        });
        Carry { lanes: lanes.unwrap_or_default(), next: v["next"].as_u64().unwrap_or(0) as usize }
    }
    /// As it goes between the server and a cursor.
    pub fn to_json(&self) -> Value {
        let lanes: Vec<Value> = self.lanes.iter().map(|l| l.as_ref().map_or(Value::Null, |l| json!({ "hash": l.hash, "color": l.color }))).collect();
        json!({ "lanes": lanes, "next": self.next })
    }
}

/// The rows of a page and the carry for the next.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Layout {
    pub rows: Vec<Row>,
    pub carry: Carry,
}

fn int(v: &Value) -> usize {
    v.as_u64().unwrap_or(0) as usize
}

/// layoutLanes: the rows of `commits` (topological order), going on from `carry` when a page went before.
pub fn layout_lanes(commits: &[Commit], carry: Option<&Carry>) -> Layout {
    let mut lanes: Vec<Option<Lane>> = carry.map(|c| c.lanes.clone()).unwrap_or_default();
    let mut next = carry.map_or(0, |c| c.next);
    let mut rows = Vec::with_capacity(commits.len());
    let free = |lanes: &[Option<Lane>]| lanes.iter().position(Option::is_none).unwrap_or(lanes.len());
    // A new lane's colour: the next in order, unless a lane beside it has that one.
    let color_at = |lanes: &[Option<Lane>], next: &mut usize, j: usize| {
        let mut near = Vec::new();
        if let Some(Some(l)) = j.checked_sub(1).and_then(|i| lanes.get(i)) {
            near.push(l.color);
        }
        if let Some(Some(l)) = lanes.get(j + 1) {
            near.push(l.color);
        }
        let first = *next % COLORS;
        *next += 1;
        (0..COLORS).map(|k| (first + k) % COLORS).find(|c| !near.contains(c)).unwrap_or(first)
    };
    let put = |lanes: &mut Vec<Option<Lane>>, j: usize, l: Option<Lane>| {
        if j == lanes.len() {
            lanes.push(l);
        } else {
            lanes[j] = l;
        }
    };

    for c in commits {
        let before = lanes.clone();
        let waiting: Vec<usize> = (0..lanes.len()).filter(|&i| lanes[i].as_ref().is_some_and(|l| l.hash == c.hash)).collect();
        let (lane, color) = match waiting.first() {
            Some(&w) => (w, lanes[w].as_ref().map_or(0, |l| l.color)),
            None => {
                let j = free(&lanes);
                (j, color_at(&lanes, &mut next, j))
            }
        };
        let ins: Vec<Seg> = waiting.iter().map(|&i| Seg { from: i, to: lane, color: before[i].as_ref().map_or(0, |l| l.color), part: Part::In }).collect();
        for &i in &waiting {
            lanes[i] = None;
        }

        let mut outs = Vec::new();
        if let Some(first) = c.parents.first() {
            put(&mut lanes, lane, Some(Lane { hash: first.clone(), color }));
            outs.push(Seg { from: lane, to: lane, color, part: Part::Out });
            for p in &c.parents[1..] {
                let found = (0..lanes.len()).find(|&i| i != lane && lanes[i].as_ref().is_some_and(|l| &l.hash == p));
                let j = match found {
                    Some(j) => j,
                    None => {
                        let j = free(&lanes);
                        put(&mut lanes, j, Some(Lane { hash: p.clone(), color: 0 }));
                        let k = color_at(&lanes, &mut next, j);
                        if let Some(l) = lanes[j].as_mut() {
                            l.color = k;
                        }
                        j
                    }
                };
                outs.push(Seg { from: lane, to: j, color: lanes[j].as_ref().map_or(0, |l| l.color), part: Part::Out });
            }
        } else {
            put(&mut lanes, lane, None);
        }

        let throughs = before.iter().enumerate().filter(|(i, l)| l.is_some() && !waiting.contains(i));
        let mut segs: Vec<Seg> = throughs.map(|(i, l)| Seg { from: i, to: i, color: l.as_ref().map_or(0, |l| l.color), part: Part::Through }).collect();
        segs.extend(ins);
        segs.extend(outs);
        let width = segs.iter().fold(lane + 1, |w, s| w.max(s.from + 1).max(s.to + 1));
        while lanes.last().is_some_and(Option::is_none) {
            lanes.pop();
        }
        rows.push(Row { hash: c.hash.clone(), lane, color, width, segs });
    }
    Layout { rows, carry: Carry { lanes, next } }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::{dir, json};
    use std::collections::{BTreeSet, HashMap};

    /// A fixture folder's files, sorted: (name without .json, parsed).
    fn folder(sub: &str) -> Vec<(String, Value)> {
        let mut names: Vec<String> = std::fs::read_dir(dir().join(sub))
            .unwrap()
            .filter_map(|e| e.ok()?.file_name().into_string().ok())
            .filter(|n| n.ends_with(".json"))
            .collect();
        names.sort();
        names.into_iter().map(|n| (n.trim_end_matches(".json").to_string(), json(&format!("{sub}/{n}")))).collect()
    }

    fn commits(fx: &Value) -> Vec<Commit> {
        fx["commits"].as_array().unwrap().iter().map(Commit::from_json).collect()
    }

    /// The lane parts of a server row, as lanePart picks them.
    fn lane_part(v: &Value) -> Value {
        json!({ "hash": v["hash"], "lane": v["lane"], "color": v["color"], "width": v["width"], "segs": v["segs"] })
    }

    fn rows_json(rows: &[Row]) -> Value {
        Value::Array(rows.iter().map(Row::to_json).collect())
    }

    /// What goes out of each row's bottom comes into the next row's top, in its colour.
    fn joined(rows: &[Row]) -> Result<(), String> {
        for (i, w) in rows.windows(2).enumerate() {
            let below: BTreeSet<(usize, usize)> = w[0].segs.iter().filter(|s| s.part != Part::In).map(|s| (s.to, s.color)).collect();
            let above: BTreeSet<(usize, usize)> = w[1].segs.iter().filter(|s| s.part != Part::Out).map(|s| (s.from, s.color)).collect();
            if let Some(x) = below.difference(&above).next() {
                return Err(format!("row {i} leaves {x:?} that row {} does not take", i + 1));
            }
            if let Some(x) = above.difference(&below).next() {
                return Err(format!("row {} takes {x:?} that row {i} did not leave", i + 1));
            }
        }
        Ok(())
    }

    /// Every line in its row's width, in and out meet the dot, a through line neither moves nor crosses the dot.
    fn sane(rows: &[Row]) -> Result<(), String> {
        for r in rows {
            if r.color >= COLORS {
                return Err(format!("{} colour {}", r.hash, r.color));
            }
            for s in &r.segs {
                let why = if s.from >= r.width || s.to >= r.width {
                    "a segment outside its width"
                } else if s.part == Part::In && s.to != r.lane {
                    "an in line not to the dot"
                } else if s.part == Part::Out && s.from != r.lane {
                    "an out line not from the dot"
                } else if s.part == Part::Through && (s.from != s.to || s.from == r.lane) {
                    "a through line that moves or crosses the dot"
                } else if s.color >= COLORS {
                    "a segment colour past 7"
                } else {
                    continue;
                };
                return Err(format!("{} {why}", r.hash));
            }
        }
        Ok(())
    }

    #[test]
    fn git_lanes_fixtures() {
        let graph = folder("git-graph");
        let own = folder("git-lanes");
        let mut wrong = Vec::new();
        let mut checked = 0;
        let mut ok = |good: bool, what: String| {
            checked += 1;
            if !good {
                wrong.push(what);
            }
        };
        let spec = ["crossing", "detached", "linear", "many-branches", "octopus", "one-merge", "paged", "two-roots"];
        ok(graph.iter().map(|(n, _)| n.as_str()).eq(spec), format!("git-graph holds the spec's eight: {:?}", graph.iter().map(|(n, _)| n).collect::<Vec<_>>()));
        ok(own.len() >= 8, format!("git-lanes holds the layout's own cases: {}", own.len()));

        for (name, fx) in graph.iter().chain(&own) {
            let whole = layout_lanes(&commits(fx), None);
            let want: Vec<Value> = fx["rows"].as_array().unwrap().iter().map(lane_part).collect();
            ok(rows_json(&whole.rows) == Value::Array(want), format!("{name}: rows in one go: {}", rows_json(&whole.rows)));
            if fx["carry"].is_object() {
                ok(whole.carry.to_json() == fx["carry"], format!("{name}: the carry at the end: {}", whole.carry.to_json()));
            }
            match fx["pages"].as_array() {
                // The route's pages: every commit once, parents after children, lanes joined across pages.
                Some(pages) if pages.first().is_some_and(Value::is_array) => {
                    let paged: Vec<&Value> = pages.iter().flat_map(|p| p.as_array().unwrap()).collect();
                    let at: HashMap<&str, usize> = paged.iter().enumerate().map(|(i, r)| (r["hash"].as_str().unwrap(), i)).collect();
                    let all = fx["rows"].as_array().unwrap();
                    let once = paged.len() == all.len() && at.len() == paged.len() && all.iter().all(|r| at.contains_key(r["hash"].as_str().unwrap()));
                    ok(once, format!("{name}: the pages hold every commit once, none missing ({} of {})", paged.len(), all.len()));
                    let order = paged.iter().enumerate().all(|(i, r)| Commit::from_json(r).parents.iter().all(|p| at.get(p.as_str()).is_none_or(|&j| j > i)));
                    ok(order, format!("{name}: across the pages a commit comes before its parents"));
                    let rows: Vec<Row> = paged.iter().map(|r| Row::from_json(r)).collect();
                    let j = joined(&rows);
                    ok(j.is_ok(), format!("{name}: the lanes join from page to page: {j:?}"));
                }
                // The layout's cases: page by page, the carry through JSON as between the server and a cursor.
                Some(pages) => {
                    let all = commits(fx);
                    let (mut carry, mut at, mut rows) = (None::<Carry>, 0usize, Vec::new());
                    let sizes: Vec<usize> = pages.iter().map(int).chain([usize::MAX]).collect();
                    for n in sizes {
                        let part = &all[at..all.len().min(at.saturating_add(n))];
                        if part.is_empty() {
                            break;
                        }
                        let through = carry.as_ref().map(|c| Carry::from_json(&serde_json::from_str(&c.to_json().to_string()).unwrap()));
                        let r = layout_lanes(part, through.as_ref());
                        rows.extend(r.rows);
                        carry = Some(r.carry);
                        at += part.len();
                    }
                    ok(rows_json(&rows) == fx["rows"], format!("{name}: rows page by page ({pages:?}) are the same"));
                }
                None => {}
            }
            let s = sane(&whole.rows);
            ok(s.is_ok(), format!("{name}: every line stays in its row's width, in and out meet the dot, colours 0 to 7: {s:?}"));
        }

        // Lines continue: what goes out of a row's bottom comes into the next row's top.
        for (name, fx) in graph.iter().chain(&own) {
            let rows: Vec<Row> = fx["rows"].as_array().unwrap().iter().map(Row::from_json).collect();
            let j = joined(&rows);
            ok(j.is_ok(), format!("{name}: every line leaving a row enters the next one, in its colour: {j:?}"));
        }

        // Neighbours: a new lane does not take the colour of a lane beside it (while eight suffice).
        let fx = json("git-lanes/colours.json");
        let first = Row::from_json(&fx["rows"][0]);
        let mut outs: Vec<&Seg> = first.segs.iter().filter(|s| s.part == Part::Out).collect();
        outs.sort_by_key(|s| s.to);
        let apart = outs.windows(2).all(|w| w[0].color != w[1].color);
        ok(apart && outs.len() == 10, format!("ten lanes from one merge: no two side by side share a colour: {:?}", outs.iter().map(|s| s.color).collect::<Vec<_>>()));

        let none = layout_lanes(&[], None);
        ok(none.rows.is_empty() && none.carry == Carry::default() && none.carry.to_json() == json!({ "lanes": [], "next": 0 }), "no commits: no rows".into());

        assert!(wrong.is_empty(), "{} of {checked} checks wrong:\n{}", wrong.len(), wrong.join("\n"));
        assert!(checked >= 70, "only {checked} checks");
    }

    #[test]
    fn git_lanes_carry_reads_leniently() {
        // As lanes.js: lanes that are not a list are none, a next that is not whole is 0, a falsy lane is free.
        let c = Carry::from_json(&json!({ "lanes": "x", "next": 1.5 }));
        assert_eq!(c, Carry::default());
        let c = Carry::from_json(&json!({ "lanes": [null, { "hash": "a", "color": 3 }, 0], "next": 4 }));
        assert_eq!(c.lanes, vec![None, Some(Lane { hash: "a".into(), color: 3 }), None]);
        // A commit waited for in lane 1 takes it and its colour; the free lane 0 stays free.
        let r = layout_lanes(&[Commit { hash: "a".into(), parents: vec![] }], Some(&c));
        assert_eq!(r.rows[0], Row { hash: "a".into(), lane: 1, color: 3, width: 2, segs: vec![Seg { from: 1, to: 1, color: 3, part: Part::In }] });
        assert_eq!(r.carry, Carry { lanes: vec![], next: 4 });
        assert_eq!(Commit::from_json(&json!({ "hash": "h", "parents": "p" })).parents, Vec::<String>::new());
    }
}
