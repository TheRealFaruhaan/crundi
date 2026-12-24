//! A native widget's view (redesign-8-3.md 9.2; schema src/widget-runtime/native-schema.json) parsed into a tree of
//! components, and what each component reads: the part of app/vendor/crundi-native-widgets.js that walks a view
//! (build and kids, B.<type>'s slots, inputCtl's default bind) and the `tracker` and `hit` that decide which
//! watchers new data runs again. Held by every scripts/fixtures/native-widgets/components/*.json and examples/*.json:
//! each parses with every component found and none unknown.
//!
//! The server has linted the view, so nothing is checked here. Every component keeps its fields as the server sent
//! them (`props`, slots included); an unknown type is kept as [`Kind::Unknown`] with nothing under it (drawn as
//! nothing; the caller logs [`View::unknown_types`] once). The web tracks what a watcher reads while it runs; here
//! it is read from the view once: every path and {{template}} in a component's own fields (not its children's, not
//! its actions', which run on a press), an input's default store key, and for a row template the rows' source.
//! Any root that is not one of the format's own words is taken for a source's name, declared or not, as the web's
//! tracker notes it: what /api/widgets/doc answers has no `sources`, and Claude may push a source before the manifest
//! declares it. So a plain word that happens to name a source counts too: a component built again for nothing, never
//! one missed.
//! A path is read by nw_bind's parse_path, so the tracker and the renderer take it by one rule.
//!
//! Left to the caller (the web does it in crundi-native-widgets.js, nothing here does):
//! - the view's `when`: each condition watched, its actions run when it turns true on new data, never on the first
//!   values (whenTriggers);
//! - a row drawn again when its own value or its index changes, whatever it reads (eachRows); [`Tracker::marked`]
//!   names a row's template, which stands for every row of it;
//! - a table's own sort and "Show all" (B.table): they are the table's state, not the view's, so when either changes
//!   the table and all its cells are drawn again;
//! - `now` renewed at every change, before what it marks is read again (M.changed).

use crate::nw_bind::{self, Part, parse_path};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

/// A component's type.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Kind {
    Stack,
    Row,
    Grid,
    Split,
    Section,
    Tabs,
    Accordion,
    Card,
    Divider,
    Form,
    Text,
    Heading,
    Metric,
    Kv,
    List,
    Table,
    Badge,
    Progress,
    Checklist,
    Timeline,
    Calendar,
    Heatmap,
    Countdown,
    Log,
    Code,
    Image,
    Icon,
    Alert,
    Empty,
    Audio,
    Chart,
    Svg,
    Graph,
    Button,
    Choice,
    Input,
    Date,
    Slider,
    Switch,
    Stepper,
    Rating,
    Color,
    File,
    Draw,
    Camera,
    Mic,
    Download,
    /// A type this client does not know: drawn as nothing.
    Unknown,
}

/// Every type the schema allows, by its name.
pub const KINDS: [(&str, Kind); 47] = [
    ("stack", Kind::Stack),
    ("row", Kind::Row),
    ("grid", Kind::Grid),
    ("split", Kind::Split),
    ("section", Kind::Section),
    ("tabs", Kind::Tabs),
    ("accordion", Kind::Accordion),
    ("card", Kind::Card),
    ("divider", Kind::Divider),
    ("form", Kind::Form),
    ("text", Kind::Text),
    ("heading", Kind::Heading),
    ("metric", Kind::Metric),
    ("kv", Kind::Kv),
    ("list", Kind::List),
    ("table", Kind::Table),
    ("badge", Kind::Badge),
    ("progress", Kind::Progress),
    ("checklist", Kind::Checklist),
    ("timeline", Kind::Timeline),
    ("calendar", Kind::Calendar),
    ("heatmap", Kind::Heatmap),
    ("countdown", Kind::Countdown),
    ("log", Kind::Log),
    ("code", Kind::Code),
    ("image", Kind::Image),
    ("icon", Kind::Icon),
    ("alert", Kind::Alert),
    ("empty", Kind::Empty),
    ("audio", Kind::Audio),
    ("chart", Kind::Chart),
    ("svg", Kind::Svg),
    ("graph", Kind::Graph),
    ("button", Kind::Button),
    ("choice", Kind::Choice),
    ("input", Kind::Input),
    ("date", Kind::Date),
    ("slider", Kind::Slider),
    ("switch", Kind::Switch),
    ("stepper", Kind::Stepper),
    ("rating", Kind::Rating),
    ("color", Kind::Color),
    ("file", Kind::File),
    ("draw", Kind::Draw),
    ("camera", Kind::Camera),
    ("mic", Kind::Mic),
    ("download", Kind::Download),
];

impl Kind {
    /// The kind of a `type`.
    pub fn from_type(t: &str) -> Kind {
        KINDS.iter().find(|(k, _)| *k == t).map_or(Kind::Unknown, |(_, k)| *k)
    }
    /// The schema's name ("" for Unknown: its own is in the props).
    pub fn key(self) -> &'static str {
        KINDS.iter().find(|(_, k)| *k == self).map_or("", |(n, _)| n)
    }
    /// An input that keeps its value in the store or state (the web's inputCtl).
    pub fn is_input(self) -> bool {
        matches!(
            self,
            Kind::Choice | Kind::Input | Kind::Date | Kind::Slider | Kind::Switch | Kind::Stepper | Kind::Rating | Kind::Color | Kind::File | Kind::Draw | Kind::Camera | Kind::Mic
        )
    }
}

/// What a component reads: a source (its value or its error), a store key, a state key (None: all of them), or the
/// clock (`now`, an `ago` format).
#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Dep {
    Source(String),
    Store(Option<String>),
    State(Option<String>),
    Now,
}

/// A change `change` reaches a component that reads `dep` (the web's `hit`): the same, or either is a whole
/// store or state.
pub fn hit(dep: &Dep, change: &Dep) -> bool {
    match (dep, change) {
        (Dep::Store(a), Dep::Store(b)) | (Dep::State(a), Dep::State(b)) => a.is_none() || b.is_none() || a == b,
        (a, b) => a == b,
    }
}

/// A component's index in [`View::nodes`].
pub type NodeId = usize;

/// One component.
#[derive(Clone, Debug, PartialEq)]
pub struct Node {
    pub kind: Kind,
    /// The component's object as the server sent it, its slots included.
    pub props: Value,
    pub parent: Option<NodeId>,
    /// The components under it, by slot, in order.
    pub slots: Vec<Slot>,
    /// What its own fields read.
    pub deps: BTreeSet<Dep>,
}

impl Node {
    /// Its `type` as written.
    pub fn type_name(&self) -> &str {
        self.props.get("type").and_then(Value::as_str).unwrap_or("")
    }
}

/// The components in one of a component's slots: its field's path ("children", "item", "header.actions",
/// "items.2.view", "columns.0.cell"; an index is the item's place in the props).
#[derive(Clone, Debug, PartialEq)]
pub struct Slot {
    pub name: String,
    pub kids: Vec<NodeId>,
}

/// A widget's view: its components, the view's top ones and the chip face's.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct View {
    pub nodes: Vec<Node>,
    pub view: Vec<NodeId>,
    pub chip: Vec<NodeId>,
}

/// What `row.*` and `index` mean where a component sits, and the form it is in.
#[derive(Clone, Default)]
struct Cx {
    row: BTreeSet<Dep>,
    form: Option<String>,
}

#[derive(Default)]
struct Reads {
    deps: BTreeSet<Dep>,
    row: bool,
}

impl Reads {
    /// A path read: its source, store key, state key, the clock, or the row.
    fn path(&mut self, p: &str) {
        let Some(parts) = parse_path(p) else { return };
        let key = |i: usize| {
            parts.get(i).map(|p| match p {
                Part::Key(k) => k.clone(),
                Part::Index(n) => n.to_string(),
            })
        };
        let Some(root) = key(0) else { return };
        let dep = match root.as_str() {
            "now" => Dep::Now,
            "row" | "index" => {
                self.row = true;
                return;
            }
            "state" => Dep::State(key(1)),
            "store" => match key(1) {
                Some(k) => Dep::Store(Some(k)),
                None => return,
            },
            "error" => match (key(1), parts.len()) {
                (Some(k), 2) => Dep::Source(k),
                _ => return,
            },
            _ => Dep::Source(root),
        };
        self.deps.insert(dep);
    }

    /// Every path in a component's fields, `skip` (its slots) and its actions left out.
    fn walk(&mut self, v: &Value, skip: &[*const Value]) {
        self.walk_in(v, skip, false)
    }

    fn walk_in(&mut self, v: &Value, skip: &[*const Value], acts: bool) {
        if skip.contains(&(v as *const Value)) {
            return;
        }
        match v {
            Value::String(s) if s.contains("{{") => {
                for (p, f) in nw_bind::template_paths(s) {
                    self.path(p);
                    if f == "ago" {
                        self.deps.insert(Dep::Now);
                    }
                }
            }
            Value::String(s) => self.path(s),
            Value::Array(a) => a.iter().for_each(|x| self.walk_in(x, skip, acts)),
            Value::Object(o) => {
                for (k, x) in o {
                    match k.as_str() {
                        "type" | "id" => {}
                        "action" if !acts => {}
                        "format" if x == "ago" => {
                            self.deps.insert(Dep::Now);
                        }
                        _ => self.walk_in(x, skip, acts),
                    }
                }
            }
            _ => {}
        }
    }
}

/// The sources anything in these reads (a view, a chip's face, a `when`), at a press or a condition too, declared or
/// not: what /api/widgets/doc answers names no sources. A plain word of theirs that could be a source's name is named
/// with them (as above), so a caller asks which of these there is.
pub fn sources_read<'a>(parts: impl IntoIterator<Item = &'a Value>) -> BTreeSet<String> {
    let mut r = Reads::default();
    parts.into_iter().for_each(|v| r.walk_in(v, &[], true));
    r.deps.into_iter().filter_map(|d| if let Dep::Source(n) = d { Some(n) } else { None }).collect()
}

/// One component or an array of them (the web's toList).
fn to_list(v: &Value) -> &[Value] {
    match v {
        Value::Array(a) => a,
        Value::Object(_) => std::slice::from_ref(v),
        _ => &[],
    }
}

struct Parser {
    nodes: Vec<Node>,
}

impl Parser {
    fn list(&mut self, v: &Value, parent: Option<NodeId>, cx: &Cx) -> Vec<NodeId> {
        to_list(v).iter().filter_map(|c| self.component(c, parent, cx)).collect()
    }

    /// The slots of a component as the web's B.<type> builds them: (path, value, a row template).
    fn slots<'a>(kind: Kind, c: &'a Value) -> Vec<(String, &'a Value, bool)> {
        let mut out = Vec::new();
        let mut one = |name: &str, row: bool| {
            if let Some(v) = c.get(name) {
                out.push((name.to_string(), v, row));
            }
        };
        match kind {
            Kind::Stack | Kind::Row | Kind::Form => one("children", false),
            Kind::Grid => {
                one("children", false);
                one("item", true);
            }
            Kind::Split => {
                one("sidebar", false);
                one("main", false);
            }
            Kind::Section => {
                one("actions", false);
                one("children", false);
            }
            Kind::List => one("item", true),
            Kind::Card => {
                match c.get("header") {
                    Some(h) if h.is_object() && h.get("type").is_none() => {
                        if let Some(a) = h.get("actions") {
                            out.push(("header.actions".into(), a, false));
                        }
                    }
                    Some(h) => out.push(("header".into(), h, false)),
                    None => {}
                }
                match c.get("body") {
                    Some(b) => out.push(("body".into(), b, false)),
                    None => {
                        if let Some(ch) = c.get("children") {
                            out.push(("children".into(), ch, false));
                        }
                    }
                }
                if let Some(f) = c.get("footer") {
                    out.push(("footer".into(), f, false));
                }
            }
            Kind::Tabs | Kind::Accordion | Kind::Table => {
                let (list, field, row) = if kind == Kind::Table { ("columns", "cell", true) } else { ("items", "view", false) };
                for (i, it) in c.get(list).and_then(Value::as_array).into_iter().flatten().enumerate() {
                    if let Some(v) = it.get(field) {
                        out.push((format!("{list}.{i}.{field}"), v, row));
                    }
                }
            }
            _ => {}
        }
        out
    }

    fn component(&mut self, c: &Value, parent: Option<NodeId>, cx: &Cx) -> Option<NodeId> {
        if !c.is_object() {
            return None;
        }
        let kind = Kind::from_type(c.get("type").and_then(Value::as_str).unwrap_or(""));
        let id = self.nodes.len();
        let mut node = Node { kind, props: c.clone(), parent, slots: Vec::new(), deps: BTreeSet::new() };
        if kind == Kind::Unknown {
            self.nodes.push(node);
            return Some(id);
        }
        let slots = Self::slots(kind, c);
        // A card draws its body or else its children: the one left is not its own field either.
        let mut skip: Vec<*const Value> = slots.iter().map(|s| s.1 as *const Value).collect();
        if kind == Kind::Card {
            skip.extend(c.get("children").map(|v| v as *const Value));
        }
        let mut reads = Reads::default();
        reads.walk(c, &skip);
        let own_id = c.get("id").and_then(Value::as_str);
        if kind.is_input() && !c.get("bind").is_some_and(Value::is_string) {
            match (&cx.form, own_id) {
                (Some(f), Some(_)) => reads.deps.insert(Dep::Store(Some(f.clone()))),
                (None, Some(k)) => reads.deps.insert(Dep::Store(Some(k.to_string()))),
                _ => false,
            };
        }
        let node_reads_now = reads.deps.contains(&Dep::Now);
        node.deps = reads.deps;
        if reads.row {
            node.deps.extend(cx.row.iter().cloned());
        }
        self.nodes.push(node);
        let mut inner = cx.clone();
        if kind == Kind::Form {
            inner.form = Some(own_id.unwrap_or("form").to_string());
        }
        let mut rows = inner.clone();
        if slots.iter().any(|s| s.2) {
            // What says which row stands where: the items, and for a table its filter too. When either changes, a cell
            // kept in its place has another row, so it is marked with the table.
            let mut from = Reads::default();
            if let Some(v) = c.get("items") {
                from.walk(v, &[]);
            }
            if let Some(v) = c.get("filter").filter(|v| kind == Kind::Table && !v.is_null()) {
                from.walk(v, &[]);
                // The filter looks in the words shown, and those of an `ago` column change with the clock.
                if node_reads_now {
                    from.deps.insert(Dep::Now);
                }
            }
            rows.row = from.deps;
            if from.row {
                rows.row.extend(cx.row.iter().cloned());
            }
        }
        for (name, v, row) in slots {
            let kids = self.list(v, Some(id), if row { &rows } else { &inner });
            self.nodes[id].slots.push(Slot { name, kids });
        }
        Some(id)
    }
}

impl View {
    /// A widget's view from its manifest or from what /api/widgets/doc answers: `view` (one component or an array),
    /// and the chip's face, which a manifest has as `chip.view` and the answer as `chipView`.
    pub fn parse(manifest: &Value) -> View {
        let mut p = Parser { nodes: Vec::new() };
        let cx = Cx::default();
        let view = manifest.get("view").map(|v| p.list(v, None, &cx)).unwrap_or_default();
        let chip = manifest.get("chip").and_then(|c| c.get("view")).or_else(|| manifest.get("chipView")).map(|v| p.list(v, None, &cx)).unwrap_or_default();
        View { nodes: p.nodes, view, chip }
    }

    /// The types it has that this client does not know, each once, in order of name.
    pub fn unknown_types(&self) -> Vec<String> {
        self.nodes.iter().filter(|n| n.kind == Kind::Unknown).map(|n| n.type_name().to_string()).collect::<BTreeSet<_>>().into_iter().collect()
    }
}

/// Which components read what (NW's `tracker`): a source's new value, a store key saved or a state key set marks
/// only the components bound to it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Tracker {
    bound: BTreeMap<Dep, Vec<NodeId>>,
}

impl Tracker {
    /// The tracker of a view.
    pub fn new(view: &View) -> Tracker {
        let mut bound: BTreeMap<Dep, Vec<NodeId>> = BTreeMap::new();
        for (i, n) in view.nodes.iter().enumerate() {
            for d in &n.deps {
                bound.entry(d.clone()).or_default().push(i);
            }
        }
        Tracker { bound }
    }

    /// The components that read exactly this.
    pub fn bound(&self, dep: &Dep) -> &[NodeId] {
        self.bound.get(dep).map(Vec::as_slice).unwrap_or(&[])
    }

    /// The components these changes reach, in order, each once.
    pub fn marked(&self, changed: &[Dep]) -> Vec<NodeId> {
        let mut out = BTreeSet::new();
        for (d, ids) in &self.bound {
            if changed.iter().any(|c| hit(d, c)) {
                out.extend(ids.iter().copied());
            }
        }
        out.into_iter().collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::{dir, json};
    use serde_json::json;

    /// Every object with a string `type` under a view, as Android's NativeFixtures.typesIn finds them.
    fn types_in(v: &Value, out: &mut Vec<String>) {
        match v {
            Value::Object(o) => {
                if let Some(t) = o.get("type").and_then(Value::as_str) {
                    out.push(t.to_string());
                }
                for (k, x) in o {
                    if k != "options" && k != "manifest" {
                        types_in(x, out);
                    }
                }
            }
            Value::Array(a) => a.iter().for_each(|x| types_in(x, out)),
            _ => {}
        }
    }

    /// Every action's JSON under a view, run together.
    fn actions_text(v: &Value, out: &mut String) {
        match v {
            Value::Object(o) => {
                for (k, x) in o {
                    if k == "action" {
                        out.push_str(&x.to_string());
                    } else {
                        actions_text(x, out);
                    }
                }
            }
            Value::Array(a) => a.iter().for_each(|x| actions_text(x, out)),
            _ => {}
        }
    }

    fn names(folder: &str) -> Vec<String> {
        let mut n: Vec<String> = std::fs::read_dir(dir().join("native-widgets").join(folder))
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .filter(|n| n.ends_with(".json"))
            .collect();
        n.sort();
        n
    }

    #[test]
    fn every_fixture_view_parses_whole() {
        let mut wrong = Vec::new();
        let mut used = BTreeSet::new();
        let (mut files, mut comps) = (0, 0);
        for folder in ["components", "examples"] {
            for name in names(folder) {
                files += 1;
                let f = json(&format!("native-widgets/{folder}/{name}"));
                let m = &f["manifest"];
                let v = View::parse(m);
                let mut want = Vec::new();
                types_in(&m["view"], &mut want);
                types_in(&m["chip"], &mut want);
                let mut got: Vec<String> = v.nodes.iter().map(|n| n.type_name().to_string()).collect();
                comps += got.len();
                want.sort();
                got.sort();
                if got != want {
                    wrong.push(format!("{name}: found {got:?}, there are {want:?}"));
                }
                if !v.unknown_types().is_empty() {
                    wrong.push(format!("{name}: unknown {:?}", v.unknown_types()));
                }
                if let Some(c) = f["component"].as_str() {
                    if !v.nodes.iter().any(|n| n.kind.key() == c) {
                        wrong.push(format!("{name}: no {c}"));
                    }
                }
                // Each source the sample feeds is read by some component, unless only its actions read it (on a press).
                let t = Tracker::new(&v);
                let mut acts = String::new();
                actions_text(m, &mut acts);
                for k in f["data"].as_object().into_iter().flatten().map(|(k, _)| k) {
                    if t.marked(&[Dep::Source(k.clone())]).is_empty() && !acts.contains(&format!("{{{{{k}.")) {
                        wrong.push(format!("{name}: nothing reads {k}"));
                    }
                }
                // Each node is under its parent's slot, and every top one has none.
                for (i, n) in v.nodes.iter().enumerate() {
                    let placed = match n.parent {
                        Some(p) => v.nodes[p].slots.iter().any(|s| s.kids.contains(&i)),
                        None => v.view.contains(&i) || v.chip.contains(&i),
                    };
                    if !placed {
                        wrong.push(format!("{name}: node {i} not under its parent"));
                    }
                }
                used.extend(v.nodes.iter().map(|n| n.kind));
            }
        }
        assert!(wrong.is_empty(), "{} wrong of {files} views:\n{}", wrong.len(), wrong.join("\n"));
        assert_eq!((files, comps), (51, 281));
        assert_eq!(used.len(), 47, "every component is in some sample");
    }

    #[test]
    fn the_kinds_are_the_schemas() {
        let p = dir().join("../../src/widget-runtime/native-schema.json");
        let s: Value = serde_json::from_str(&std::fs::read_to_string(&p).unwrap().replace("\r\n", "\n")).unwrap();
        let schema: BTreeSet<&str> = s["components"].as_object().unwrap().keys().map(String::as_str).collect();
        let mine: BTreeSet<&str> = KINDS.iter().map(|(k, _)| *k).collect();
        assert_eq!(schema, mine);
        for (k, kind) in KINDS {
            assert_eq!((Kind::from_type(k), kind.key()), (kind, k));
        }
        assert_eq!(Kind::from_type("sparkle"), Kind::Unknown);
    }

    #[test]
    fn unknown_kinds_are_kept_as_nothing() {
        let v = View::parse(&json!({
            "sources": {"a": {}},
            "view": {"type": "stack", "children": [
                {"type": "sparkle", "text": "{{a.x}}", "children": [{"type": "text", "text": "under it"}]},
                {"text": "no type"},
                "not a component",
                {"type": "sparkle"},
                {"type": "text", "text": "{{a.y}}"}
            ]}
        }));
        assert_eq!(v.nodes.len(), 5);
        assert_eq!(v.unknown_types(), vec!["".to_string(), "sparkle".to_string()]);
        let u = &v.nodes[1];
        assert_eq!((u.kind, u.type_name(), u.slots.len(), u.deps.len()), (Kind::Unknown, "sparkle", 0, 0));
        // Its fields are kept whole.
        assert_eq!(u.props["children"][0]["text"], "under it");
        assert_eq!(v.nodes[0].slots[0].kids, vec![1, 2, 3, 4]);
        assert_eq!(Tracker::new(&v).marked(&[Dep::Source("a".into())]), vec![4]);
    }

    #[test]
    fn a_change_marks_only_what_reads_it() {
        let v = View::parse(&json!({
            "sources": {"tasks": {}, "ci": {}},
            "view": [
                {"type": "text", "text": "{{tasks.count}} open, {{ci.at | ago}}"},
                {"type": "metric", "label": "Builds", "value": "ci.builds", "format": "int"},
                {"type": "list", "items": "tasks.rows", "item": {"type": "row", "children": [
                    {"type": "text", "text": "{{row.title}}"},
                    {"type": "badge", "text": "fixed"}
                ]}},
                {"type": "tabs", "selected": "state.tab", "items": [
                    {"label": "{{ci.state}}", "view": [{"type": "switch", "label": "On", "bind": "state.on"}]}
                ]},
                {"type": "form", "id": "note", "children": [{"type": "input", "id": "title", "label": "Title"}]},
                {"type": "input", "id": "name", "label": "Name"},
                {"type": "button", "label": "Go", "show": {"path": "store.ready", "eq": true}, "action": {"kind": "prompt", "text": "{{tasks.count}}"}},
                {"type": "text", "text": "tasks"},
                {"type": "text", "text": "Plain words. {{ missing.x }}"},
                {"type": "kv", "items": "error.ci"}
            ]
        }));
        let kinds: Vec<&str> = v.nodes.iter().map(|n| n.kind.key()).collect();
        assert_eq!(kinds, ["text", "metric", "list", "row", "text", "badge", "tabs", "switch", "form", "input", "input", "button", "text", "text", "kv"]);
        let t = Tracker::new(&v);
        let src = |s: &str| Dep::Source(s.into());
        let store = |s: &str| Dep::Store(Some(s.into()));
        let state = |s: &str| Dep::State(Some(s.into()));
        // The list and its row's text read tasks; the plain word "tasks" counts too; the button's action does not. One
        // that is not declared ("missing") is heard all the same.
        assert_eq!(t.marked(&[src("tasks")]), vec![0, 2, 4, 12]);
        assert_eq!(t.marked(&[src("ci")]), vec![0, 1, 6, 14]);
        assert_eq!(t.marked(&[src("missing")]), vec![13]);
        assert_eq!(t.marked(&[Dep::Now]), vec![0]);
        assert_eq!(t.marked(&[state("tab")]), vec![6]);
        assert_eq!(t.marked(&[state("on")]), vec![7]);
        assert_eq!(t.marked(&[Dep::State(None)]), vec![6, 7]);
        // An input keeps store.<id>, in a form store.<form>.<id>.
        assert_eq!(t.marked(&[store("note")]), vec![9]);
        assert_eq!(t.marked(&[store("name")]), vec![10]);
        assert_eq!(t.marked(&[store("ready")]), vec![11]);
        assert_eq!(t.marked(&[Dep::Store(None)]), vec![9, 10, 11]);
        assert_eq!(t.marked(&[store("title"), src("nope")]), Vec::<NodeId>::new());
        assert_eq!(t.bound(&src("tasks")), &[0, 2, 4, 12]);
        assert_eq!(v.nodes[7].parent, Some(6));
        assert_eq!(v.nodes[6].slots[0].name, "items.0.view");
        assert!(hit(&Dep::Store(None), &store("x")) && !hit(&store("x"), &store("y")) && !hit(&state("x"), &store("x")));
    }

    /// What /api/widgets/doc answers, as it comes: no `sources`, and the chip's face beside the view. The same
    /// components hear the same data as from the manifest.
    #[test]
    fn a_doc_answer_is_read_as_its_manifest_is() {
        let f = json("port-repairs.json");
        let docs = f["docs"].as_array().unwrap();
        for d in docs {
            let name = d["file"].as_str().unwrap();
            let (file, answer) = (json(&format!("native-widgets/{name}")), &d["answer"]);
            assert!(answer.get("sources").is_none() && answer.get("chip").is_none() && answer.get("chipView").is_some(), "{name}");
            let (v, m) = (View::parse(answer), View::parse(&file["manifest"]));
            // The server writes some fields its own way (one action as a list of one): the rest is the same, part for part.
            let parts = |v: &View| (v.nodes.iter().map(|n| (n.kind, n.parent, n.slots.clone(), n.deps.clone())).collect::<Vec<_>>(), v.view.clone(), v.chip.clone());
            assert_eq!(parts(&v), parts(&m), "{name}");
            let t = Tracker::new(&v);
            for k in file["data"].as_object().unwrap().keys() {
                let marked = t.marked(&[Dep::Source(k.clone())]);
                assert!(!marked.is_empty(), "{name}: nothing hears {k}");
            }
        }
        // The one with a face: its chip hears the data too.
        let v = View::parse(&docs[2]["answer"]);
        assert!(!v.chip.is_empty() && v.nodes[v.chip[0]].deps.contains(&Dep::Source("ci".into())), "{:?}", v.chip);
        // A view that cannot be drawn is null, and so is a face that is not there.
        assert_eq!(View::parse(&json!({"kind": "native", "view": null, "chipView": null})), View::default());
    }

    #[test]
    fn the_sources_a_view_reads() {
        let names = |v: &[&Value]| sources_read(v.iter().copied()).into_iter().collect::<Vec<_>>();
        let view = json!({"type": "stack", "children": [
            {"type": "list", "items": "ci.rows", "item": [{"type": "text", "text": "{{row.n}} {{index}} {{error.mail}}"}]},
            {"type": "button", "label": "Up {{mem.up | pct}}", "action": [{"kind": "run", "name": "x", "params": {"a": "{{pressed.v}}", "b": "{{store.a}}"}}]},
            {"type": "text", "text": "{{state.x}}", "show": {"path": "seen.on", "eq": true}}
        ]});
        let (chip, when) = (json!([{"type": "badge", "text": "{{face.word}}"}]), json!([{"if": "alarm.on", "do": {"kind": "speak", "text": "{{said.t}}"}}]));
        let all = names(&[&view, &chip, &when]);
        for n in ["ci", "mail", "mem", "pressed", "seen", "face", "alarm", "said"] {
            assert!(all.iter().any(|x| x == n), "{n}: {all:?}");
        }
        for n in ["row", "index", "store", "state", "error", "now"] {
            assert!(!all.iter().any(|x| x == n), "{n}: {all:?}");
        }
        assert_eq!(names(&[&Value::Null]), Vec::<String>::new());
        // Every source the samples have data for is named, from the answer alone.
        for d in json("port-repairs.json")["docs"].as_array().unwrap() {
            let a = &d["answer"];
            let all = names(&[&a["view"], &a["chipView"], &a["when"]]);
            for k in json(&format!("native-widgets/{}", d["file"].as_str().unwrap()))["data"].as_object().unwrap().keys() {
                assert!(all.contains(k), "{}: {k}", d["file"]);
            }
        }
    }

    #[test]
    fn a_tables_filter_marks_its_cells() {
        // The table's sample: the filter's field, the table (`filter: "state.q"`), the badge in its last column.
        let v = View::parse(&json("native-widgets/components/table.json")["manifest"]);
        let at = |k: Kind| v.nodes.iter().position(|n| n.kind == k).unwrap();
        let t = Tracker::new(&v);
        assert_eq!(t.marked(&[Dep::State(Some("q".into()))]), vec![at(Kind::Input), at(Kind::Table), at(Kind::Badge)]);
        assert_eq!(t.marked(&[Dep::Source("demo".into())]), vec![at(Kind::Table), at(Kind::Badge)]);
        // A cell that reads nothing of its row has nothing to be marked for.
        let of = |filter: Value| {
            let v = View::parse(&json!({"view": {"type": "table", "items": "a.rows", "filter": filter, "columns": [
                {"key": "at", "format": "ago"},
                {"key": "s", "cell": {"type": "badge", "text": "{{row.s}}"}},
                {"key": "x", "cell": {"type": "text", "text": "{{b.fixed}}"}}
            ]}}));
            let t = Tracker::new(&v);
            (t.marked(&[Dep::Store(Some("find".into()))]), t.marked(&[Dep::Now]))
        };
        assert_eq!(of(json!("store.find")), (vec![0, 1], vec![0, 1]));
        // No filter: the clock moves no row.
        assert_eq!(of(Value::Null), (vec![], vec![0]));
    }

    #[test]
    fn paths_and_templates() {
        // Paths are nw_bind's: what each root reads.
        let mut r = Reads::default();
        for p in ["a.b[0].c", "store.x-y[-1]", "store[2]", "state", "error.a", "error.a.b", "now", "b.c", "2026-12", "a b", "a.", "store"] {
            r.path(p);
        }
        let want: BTreeSet<Dep> = [Dep::Source("a".into()), Dep::Source("b".into()), Dep::Store(Some("x-y".into())), Dep::Store(Some("2".into())), Dep::State(None), Dep::Now].into();
        assert_eq!((r.deps, r.row), (want, false));
        r = Reads::default();
        r.path("index");
        assert!(r.row && r.deps.is_empty());
        assert_eq!(nw_bind::template_paths("{{ a.b | pct }} of {{c}}"), vec![("a.b", "pct"), ("c", "")]);
        assert_eq!(nw_bind::template_paths("{{a}b}} {{ok}}"), vec![("ok", "")]);
        assert_eq!(nw_bind::template_paths("{{a|b|c}} {{"), Vec::<(&str, &str)>::new());
        assert_eq!(nw_bind::template_paths("{{ a |  pct  }}{{b|}}{{c d}}"), vec![("a", "pct"), ("b", ""), ("c d", "")]);
    }
}
