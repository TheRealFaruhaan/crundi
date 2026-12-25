//! One copy of a widget (docs/build/redesign-8-3.md 3.4, 9.2). It reads the
//! view once. A source's value, a saved key or one of the copy's own keys
//! marks the components bound to it (`core::nw_view::Tracker`): only those
//! are worked out again, and only one whose words, figures or marks came
//! out different is drawn again.

use crate::actions::{self, set_in, End, Run};
use crate::eval::{s, truthy_at, yes, Eval, Row, World, Zone};
use crate::host::{Doc, Done, Host, Place};
use crate::keys::Group;
use crate::layout::Heights;
use crate::leaf::{Acts, Failure, Hand, Leaf, Press, Shared, Subs};
use crate::model::{self, is_box, key_of, Env, Model};
use crate::rows;
use crundi_core::driver::rendered;
use crundi_core::nw_bind;
use crundi_core::nw_format::{to_number, to_text};
use crundi_core::nw_view::{self, Dep, Kind, Node, NodeId, Tracker, View};
use gpui::*;
use serde_json::{json, Value};
use std::cell::{Cell, RefCell};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::rc::Rc;
use std::time::Instant;

/// What a view is laid out from: its layouts with their own words, and the
/// parts in them. Two that are equal are drawn the same.
#[derive(Clone, Debug, PartialEq)]
pub enum Item { Leaf { key: SharedString, node: NodeId }, Box(Rc<BoxItem>) }
#[derive(Clone, Debug, PartialEq)]
pub struct BoxItem { pub node: NodeId, pub key: SharedString, pub row: Option<Row>, pub env: Env, pub face: Face, pub slots: Vec<Vec<Item>> }
#[derive(Clone, Debug, PartialEq)]
pub struct Tab { pub i: usize, pub label: SharedString, pub icon: Option<String>, pub count: SharedString }
#[derive(Clone, Debug, PartialEq)]
pub struct Fold { pub i: usize, pub title: SharedString, pub sub: SharedString, pub open: bool }
#[derive(Clone, Debug, PartialEq)]
pub struct Head { pub icon: Option<String>, pub title: SharedString, pub meta: Option<SharedString> }
#[derive(Clone, Debug, PartialEq)]
pub enum Face {
    Stack,
    Row,
    /// Its children, or a row's each; how many more there are than are drawn.
    Grid { more: usize, empty: Option<SharedString> },
    /// The sidebar, the main part.
    Split,
    /// The actions, the body (left out while shut). `open`: None, it does not fold.
    Section { head: Head, open: Option<bool> },
    Tabs { tabs: Vec<Tab>, on: usize },
    Accordion(Vec<Fold>),
    /// The head's actions (or the parts that are its head), the body, the footer.
    Card { head: Option<Head>, own: bool, foot: bool, click: bool },
    /// Its fields, and under them the button that sends them.
    Form { label: SharedString, icon: Option<String> },
    /// A list whose rows are components.
    Rows { rows: Vec<(Row, bool)>, more: usize, empty: SharedString },
}

/// How a part stands. One folded away (a shut section, another tab) or
/// hidden by its `show` stays, with what the person did to it, until its row
/// is gone; a form sends the first and leaves the second out.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Stand { Drawn, Folded, Hidden }

/// A part of the copy: its view, what it was worked out from, and when it
/// changes by itself. `order`: its place in the view, rows by their own.
struct Rec { leaf: Entity<Leaf>, node: NodeId, row: Option<Row>, env: Env, next: Option<i64>, stale: bool, stand: Stand, order: usize, walked: bool }
/// What the person did to a layout with no key of its own, and what of it
/// shows now: whether it is shut, which tab is on, the row it is in, and
/// its own rows, which can be pressed. `was`: what of it stood open when it
/// was last gone through, `opened`: what opened since, and when.
#[derive(Default)]
struct BoxUi { shut: Option<bool>, tab: usize, open: Option<BTreeSet<usize>>, folded: bool, on: usize, walked: bool, keys: Group, heights: Heights, row: Option<Row>, rows: Vec<Row>, was: Option<BTreeSet<usize>>, opened: HashMap<usize, Instant> }

pub struct Native {
    pub(crate) host: Rc<dyn Host>,
    pub(crate) doc: Rc<Doc>,
    pub(crate) place: Place,
    pub(crate) view: Rc<View>,
    tracker: Tracker,
    /// The component that draws a component (a table its cells' own), else itself.
    owner: Vec<NodeId>,
    pub(crate) world: Rc<World>,
    /// What it does by itself (`when`).
    pub(crate) rules: crate::when::Rules,
    recs: HashMap<SharedString, Rec>,
    subs: Subs,
    pub(crate) acts: Shared,
    ids: HashMap<String, NodeId>,
    /// The forms there are, by their keys, and the row each is in.
    forms: HashMap<SharedString, Option<Row>>,
    /// How what is being gone through stands, and how many parts came before.
    stand: Stand,
    count: usize,
    boxes: HashMap<SharedString, BoxUi>,
    pub(crate) plan: Vec<Item>,
    /// The next moment a layout's own words change.
    own_next: Option<i64>,
    timer: Option<(i64, Task<()>)>,
    seen: bool,
    /// The width it was last laid at.
    pub(crate) wide: Rc<Cell<f32>>,
    /// The width of the layout being laid, which its parts' options go by.
    pub(crate) base: f32,
    /// How high it came out.
    pub(crate) high: Rc<Cell<f32>>,
}

pub(crate) fn now_ms() -> i64 { chrono::Utc::now().timestamp_millis() }
fn object(v: &Value) -> Value { if v.is_object() { v.clone() } else { json!({}) } }

/// What its paths are read from, as the host has it now: the sources it
/// declares, and those its view, its chip and its conditions name that have
/// something already.
pub(crate) fn world_of(host: &dyn Host, doc: &Doc) -> World {
    let mut data = doc.sources.iter().map(|n| (n.clone(), source(host, n))).collect::<serde_json::Map<_, _>>();
    for n in nw_view::sources_read([&doc.view, &doc.chip_view, &doc.when]) {
        if data.contains_key(&n) { continue; }
        let v = source(host, &n);
        if v.as_object().is_some_and(|o| !o.is_empty()) { data.insert(n, v); }
    }
    World {
        data: Value::Object(data), store: host.data("store").map_or_else(|| json!({}), |v| object(&v)), defaults: object(&doc.store_defaults), state: object(&doc.state),
        now: doc.now.unwrap_or_else(now_ms), fixed: doc.now.is_some(), zone: if doc.utc { Zone::utc() } else { Zone::Local },
    }
}

impl Native {
    pub fn new(host: Rc<dyn Host>, place: Place, cx: &mut App) -> Entity<Self> {
        let doc = host.doc();
        let sources: serde_json::Map<String, Value> = doc.sources.iter().map(|n| (n.clone(), Value::Null)).collect();
        let view = View::parse(&json!({ "sources": sources, "view": doc.view }));
        let left_out: BTreeSet<&str> = view.nodes.iter().filter(|n| !model::landed(n.kind)).map(|n| n.type_name()).collect();
        if !left_out.is_empty() { log::warn!("widget {}: not drawn by this client: {}", doc.widget, left_out.into_iter().collect::<Vec<_>>().join(", ")); }
        let tracker = Tracker::new(&view);
        let mut owner: Vec<NodeId> = (0..view.nodes.len()).collect();
        for i in 0..view.nodes.len() {
            // A parent comes before its children, so its owner is known.
            if let Some(p) = view.nodes[i].parent && (view.nodes[p].kind == Kind::Table || owner[p] != p) { owner[i] = owner[p]; }
        }
        let ids = view.nodes.iter().enumerate().filter_map(|(i, n)| Some((s(&n.props, "id")?.to_string(), i))).collect();
        let world = world_of(&*host, &doc);
        cx.new(|cx| {
            let mut n = Native {
                rules: crate::when::Rules::read(&doc.when, &doc.widget), host, doc, place, view: Rc::new(view), tracker, owner, world: Rc::new(world), recs: HashMap::new(), subs: Rc::default(), acts: Rc::new(RefCell::new(Acts::default())), ids, forms: HashMap::new(), stand: Stand::Drawn, count: 0,
                boxes: HashMap::new(), plan: vec![], own_next: None, timer: None, seen: true, base: 0., wide: Rc::default(), high: Rc::default(),
            };
            n.replan(cx);
            for name in n.world.data.as_object().into_iter().flat_map(|o| o.keys()) { n.rules.told(name, &*n.host); }
            n.look_at_rules(cx);
            cx.on_release(|n: &mut Native, cx| n.gone(cx)).detach();
            n
        })
    }

    /// A source has another value (or fails, or works again).
    pub fn data_changed(&mut self, name: &str, cx: &mut Context<Self>) {
        let v = source(&*self.host, name);
        self.rules.told(name, &*self.host);
        if self.world.data.get(name) == Some(&v) { return self.rules.the_same(); }
        Rc::make_mut(&mut self.world).data[name] = v;
        self.reached(&[Dep::Source(name.into())], cx);
    }
    /// A key was saved, here or anywhere else.
    pub fn store_changed(&mut self, key: &str, cx: &mut Context<Self>) {
        let v = self.host.data("store").and_then(|s| s.get(key).cloned());
        if self.world.store.get(key) == v.as_ref() { return; }
        let store = Rc::make_mut(&mut self.world).store.as_object_mut().expect("an object");
        match v { Some(v) => { store.insert(key.into(), v); } None => { store.remove(key); } }
        self.reached(&[Dep::Store(Some(key.into()))], cx);
    }
    /// The host learnt the size of a download row's file: those rows are drawn again.
    pub fn sizes_known(&mut self, cx: &mut Context<Self>) {
        for r in self.recs.values() { if matches!(r.leaf.read(cx).model, crate::model::Model::Download(_)) { r.leaf.update(cx, |_, cx| cx.notify()); } }
    }
    /// Hidden, nothing of it ticks.
    pub fn set_seen(&mut self, on: bool, cx: &mut Context<Self>) {
        if self.seen == on { return; }
        self.seen = on;
        for r in self.recs.values() { r.leaf.update(cx, |l, cx| l.set_seen(on, cx)); }
        if on { self.catch_up(cx); } else { self.timer = None; }
    }

    /// Set one of the copy's own keys now, or save a key: it shows at once,
    /// the server's answer comes after.
    pub(crate) fn set_key(&mut self, path: &str, value: Value, done: Done, cx: &mut Context<Self>) {
        let parts = nw_bind::parse_path(path).unwrap_or_default();
        let (Some(nw_bind::Part::Key(root)), Some(nw_bind::Part::Key(top))) = (parts.first(), parts.get(1)) else { return done(Err("not a store or state key".into()), cx) };
        match root.as_str() {
            "state" => {
                let next = set_in(self.world.state.get(top), &parts[2..], value);
                if self.world.state.get(top) != Some(&next) {
                    Rc::make_mut(&mut self.world).state[top] = next;
                    self.reached(&[Dep::State(Some(top.clone()))], cx);
                }
                done(Ok(Value::Null), cx)
            }
            "store" => {
                let next = set_in(self.world.store.get(top).or(self.world.defaults.get(top)), &parts[2..], value);
                self.save_key(top, next, done, cx)
            }
            _ => done(Err("not a store or state key".into()), cx),
        }
    }
    pub(crate) fn save_key(&mut self, key: &str, value: Value, done: Done, cx: &mut Context<Self>) {
        if self.world.store.get(key) != Some(&value) {
            Rc::make_mut(&mut self.world).store[key] = value.clone();
            self.reached(&[Dep::Store(Some(key.into()))], cx);
        }
        // The host tells every copy, this one too: not while it is at work.
        let (host, key) = (self.host.clone(), key.to_string());
        cx.defer(move |cx| host.store_set(&key, value, done, cx));
    }

    /// Mark what these changes reach and work it out again.
    fn reached(&mut self, changed: &[Dep], cx: &mut Context<Self>) {
        if !self.world.fixed { Rc::make_mut(&mut self.world).now = now_ms(); }
        let marked: HashSet<NodeId> = self.tracker.marked(changed).into_iter().map(|i| self.owner[i]).collect();
        for r in self.recs.values_mut() { if marked.contains(&r.node) { r.stale = true; } }
        self.replan(cx);
        self.look_at_rules(cx);
    }

    /// The time went on: what says "3 minutes ago" says it anew.
    fn catch_up(&mut self, cx: &mut Context<Self>) {
        if self.world.fixed { return; }
        let now = now_ms();
        Rc::make_mut(&mut self.world).now = now;
        for r in self.recs.values_mut() { if r.next.is_some_and(|n| n <= now) { r.stale = true; } }
        self.replan(cx);
        self.look_at_rules(cx);
    }

    /// Go through the view as it stands: what is marked or new is worked
    /// out, the layouts' own words are read, and only what came out
    /// different is drawn.
    pub(crate) fn replan(&mut self, cx: &mut Context<Self>) {
        for r in self.recs.values_mut() { r.walked = false; }
        for b in self.boxes.values_mut() { b.walked = false; }
        self.own_next = None;
        self.forms.clear();
        (self.stand, self.count) = (Stand::Drawn, 0);
        let (world, view) = (self.world.clone(), self.view.clone());
        let env = Env { compact: self.doc.compact, ..Env::default() };
        let plan: Vec<Item> = view.view.iter().filter_map(|id| self.item(*id, None, "", env, &world, cx)).collect();
        // All there is was gone through: what was not has lost its row, and
        // goes with it. What was typed in it last is saved first.
        self.boxes.retain(|_, b| b.walked);
        let gone: Vec<SharedString> = self.recs.iter().filter(|(_, r)| !r.walked).map(|(k, _)| k.clone()).collect();
        for k in gone {
            let Some(r) = self.recs.remove(&k) else { continue };
            self.subs.borrow_mut().remove(&k);
            r.leaf.update(cx, |l, cx| { l.take_typed(cx); if l.due().is_some() { l.save_now(None, cx) } });
        }
        self.forget(cx);
        if plan != self.plan { self.plan = plan; cx.notify(); }
        self.schedule(cx);
    }

    /// A failure goes with its row. One known by its place only is found by
    /// what the row holds: another row has come to stand there.
    fn forget(&mut self, cx: &mut Context<Self>) {
        let failed: Vec<(SharedString, Failure)> = self.acts.borrow().failed.iter().map(|(k, f)| (k.clone(), f.clone())).collect();
        for (key, f) in failed {
            let now = self.stands(&key, &f, cx);
            if now.as_ref() == Some(&(key.clone(), f.owner.clone())) { continue; }
            {
                let mut a = self.acts.borrow_mut();
                a.failed.remove(&key);
                if let Some((k, owner)) = &now { a.failed.insert(k.clone(), Failure { owner: owner.clone(), ..f.clone() }); }
            }
            self.show_acts(&f.owner, cx);
            if let Some((_, owner)) = now { self.show_acts(&owner, cx); }
        }
    }
    /// The key a failure is kept under now, and the part that says it.
    fn stands(&self, key: &SharedString, f: &Failure, cx: &App) -> Option<(SharedString, SharedString)> {
        let there = self.recs.contains_key(&f.owner) || self.boxes.contains_key(&f.owner);
        let Some(row) = &f.row else { return there.then(|| (key.clone(), f.owner.clone())) };
        // Where it could stand: at the owner's own rows, or at those its owner is in.
        let own = |rows: &mut dyn Iterator<Item = &Row>, to: &dyn Fn(&Row) -> SharedString| rows.map(|r| (to(r), f.owner.clone(), r.clone())).collect::<Vec<_>>();
        let at_row = |r: &Row| SharedString::from(format!("{}/{}", f.owner, r.key));
        let leaf = self.recs.get(&f.owner).map(|r| r.leaf.read(cx));
        let all = if key.strip_prefix(f.owner.as_ref()).is_some_and(|k| k.starts_with('/')) {
            match leaf.map(|l| &l.model) {
                Some(Model::List(l)) => own(&mut l.rows(), &at_row),
                Some(Model::Checklist(l)) => own(&mut l.rows(), &at_row),
                Some(Model::Table(l)) => own(&mut l.rows(), &at_row),
                Some(Model::Graph(l)) => own(&mut l.rows(), &at_row),
                Some(_) => vec![],
                None => own(&mut self.boxes.get(&f.owner)?.rows.iter(), &at_row),
            }
        } else if let (Some(Model::Table(t)), false) = (leaf.map(|l| &l.model), key == &f.owner) {
            let path = row_path(&f.owner);
            own(&mut t.rows(), &|r| key_of(f.node, &if path.is_empty() { r.key.to_string() } else { format!("{path}/{}", r.key) }))
        } else {
            self.recs.iter().filter(|(_, r)| r.node == f.node).filter_map(|(k, r)| Some((k.clone(), k.clone(), r.row.clone()?)))
                .chain(self.boxes.iter().filter(|(k, _)| k.split('@').next() == key.split('@').next()).filter_map(|(k, b)| Some((k.clone(), k.clone(), b.row.clone()?)))).collect()
        };
        let by_place = |r: &Row| r.key.starts_with("i:");
        let here = all.iter().find(|a| a.0 == *key);
        if let Some(a) = here && (!by_place(row) || a.2.v == row.v) { return Some((a.0.clone(), a.1.clone())); }
        if !by_place(row) { return None; }
        all.into_iter().find(|a| by_place(&a.2) && a.2.v == row.v).map(|a| (a.0, a.1))
    }

    /// The copy goes: what was typed last goes to the host itself, each key
    /// once with all that was typed under it.
    fn gone(&mut self, cx: &mut App) {
        let mut keys: Vec<(String, Value)> = vec![];
        for l in self.leaves() {
            let Some((path, v)) = l.update(cx, |l, cx| { l.take_typed(cx); l.due() }) else { continue };
            let parts = nw_bind::parse_path(&path).unwrap_or_default();
            let (Some(nw_bind::Part::Key(root)), Some(nw_bind::Part::Key(top))) = (parts.first(), parts.get(1)) else { continue };
            if root != "store" { continue; }
            let i = keys.iter().position(|k| k.0 == *top).unwrap_or_else(|| {
                keys.push((top.clone(), self.world.store.get(top).or(self.world.defaults.get(top)).cloned().unwrap_or(Value::Null)));
                keys.len() - 1
            });
            keys[i].1 = set_in(Some(&keys[i].1), &parts[2..], v);
        }
        for (k, v) in keys {
            let key = k.clone();
            self.host.store_set(&k, v, Box::new(move |out, _| if let Err(e) = out { log::warn!("{key} not saved: {e}") }), cx);
        }
    }
    /// Every part, in the view's order.
    fn leaves(&self) -> Vec<Entity<Leaf>> {
        let mut all: Vec<&Rec> = self.recs.values().collect();
        all.sort_by_key(|r| r.order);
        all.into_iter().map(|r| r.leaf.clone()).collect()
    }

    fn schedule(&mut self, cx: &mut Context<Self>) {
        let at = self.recs.values().filter(|r| r.stand == Stand::Drawn).filter_map(|r| r.next).chain(self.own_next).min().filter(|_| self.seen && !self.world.fixed);
        let Some(at) = at else { self.timer = None; return };
        if self.timer.as_ref().is_some_and(|t| t.0 == at) { return; }
        let wait = std::time::Duration::from_millis((at - now_ms()).max(20) as u64);
        self.timer = Some((at, cx.spawn(async move |me, cx| {
            cx.background_executor().timer(wait).await;
            me.update(cx, |me, cx| { me.timer = None; me.catch_up(cx); }).ok();
        })));
    }

    /// Go on with what stands no better than this.
    fn standing<T>(&mut self, s: Stand, f: impl FnOnce(&mut Self) -> T) -> T {
        let was = self.stand;
        self.stand = was.max(s);
        let out = f(self);
        self.stand = was;
        out
    }

    /// One component where it stands. None: it is not drawn; what there is
    /// of it already is kept, and kept up.
    fn item(&mut self, id: NodeId, row: Option<&Row>, path: &str, env: Env, world: &World, cx: &mut Context<Self>) -> Option<Item> {
        let view = self.view.clone();
        let node = &view.nodes[id];
        if !model::landed(node.kind) { return None; }
        let next = Cell::new(None);
        let ev = Eval::new(world, row, &next);
        if self.stand != Stand::Hidden && !model::shown(&view, id, &ev) { self.standing(Stand::Hidden, |me| me.item(id, row, path, env, world, cx)); return None; }
        let key = key_of(id, path);
        if !is_box(node.kind) && !(node.kind == Kind::List && node.slots.iter().any(|s| s.name == "item")) {
            self.part(id, &key, row, path, env, &ev, cx);
            if let Some(r) = self.recs.get_mut(&key) && next.get().is_some() { r.next = next.get(); }
            return (self.stand == Stand::Drawn).then_some(Item::Leaf { key, node: id });
        }
        if self.stand != Stand::Drawn && !self.boxes.contains_key(&key) { return None; }
        let b = self.boxes.entry(key.clone()).or_default();
        (b.walked, b.row) = (true, row.cloned());
        let (face, slots) = self.face(node, &key, row, path, env, &ev, world, cx);
        if self.stand != Stand::Drawn { return None; }
        self.own_next = [self.own_next, next.get()].into_iter().flatten().min();
        Some(Item::Box(Rc::new(BoxItem { node: id, key, row: row.cloned(), env, face, slots })))
    }

    /// A part's view: made, worked out again, or left as it is.
    #[allow(clippy::too_many_arguments)]
    fn part(&mut self, id: NodeId, key: &SharedString, row: Option<&Row>, path: &str, env: Env, ev: &Eval, cx: &mut Context<Self>) {
        let view = self.view.clone();
        let stand = self.stand;
        self.count += 1;
        let order = self.count;
        // One hidden is worked out again when it shows.
        let same = match self.recs.get_mut(key) {
            Some(r) => {
                (r.stand, r.order, r.walked) = (stand, order, true);
                if stand == Stand::Hidden { r.stale = true; }
                stand == Stand::Hidden || (!r.stale && r.env == env && r.row.as_ref() == row)
            }
            None if stand != Stand::Drawn => return,
            None => false,
        };
        if !same {
            let m = model::read(&view, id, ev, env, path);
            match self.recs.get_mut(key) {
                Some(r) => {
                    (r.row, r.env, r.stale, r.next) = (row.cloned(), env, false, None);
                    r.leaf.update(cx, |l, cx| l.set(m, env, row.cloned(), cx));
                }
                None => {
                    let hand = Hand { native: cx.weak_entity(), acts: self.acts.clone(), subs: self.subs.clone(), node: id, key: key.clone(), owner: key.clone(), row: Rc::new(RefCell::new(row.cloned())), place: self.place, base: 0. };
                    let (host, kind, seen) = (self.host.clone(), view.nodes[id].kind, self.seen);
                    let leaf = cx.new(|cx| Leaf::new(host, kind, m, env, hand, seen, cx));
                    self.recs.insert(key.clone(), Rec { leaf, node: id, row: row.cloned(), env, next: None, stale: false, stand, order, walked: true });
                }
            }
        }
        // A table's cells that keep a state are parts too.
        let subs = match &self.recs[key].leaf.read(cx).model { Model::Table(t) => t.clone().subs.clone(), _ => return };
        for (sub, row, on) in subs {
            let at = if path.is_empty() { row.key.to_string() } else { format!("{path}/{}", row.key) };
            let k = key_of(sub, &at);
            let next = Cell::new(None);
            // The table was marked for them: its cells may read anything it does.
            if let Some(r) = self.recs.get_mut(&k) && !same { r.stale = true; }
            let ev = Eval::new(ev.world, Some(&row), &next);
            self.standing(if on { Stand::Drawn } else { Stand::Hidden }, |me| me.part(sub, &k, Some(&row), &at, env, &ev, cx));
            if let Some(r) = self.recs.get_mut(&k) {
                if next.get().is_some() { r.next = next.get(); }
                self.subs.borrow_mut().entry(k).or_insert_with(|| r.leaf.clone());
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn face(&mut self, node: &Node, key: &SharedString, row: Option<&Row>, path: &str, env: Env, ev: &Eval, world: &World, cx: &mut Context<Self>) -> (Face, Vec<Vec<Item>>) {
        let p = &node.props;
        let plain = Env { in_grid: false, ..env };
        let slot = |name: &str| node.slots.iter().find(|x| x.name == name).map(|x| x.kids.clone()).unwrap_or_default();
        macro_rules! kids {
            ($name:expr, $env:expr) => { kids!($name, $env, Stand::Drawn) };
            ($name:expr, $env:expr, $stand:expr) => { self.standing($stand, |me| slot($name).into_iter().filter_map(|k| me.item(k, row, path, $env, world, cx)).collect::<Vec<_>>()) };
        }
        let word = |v: &Value, k: &str| s(v, k).map(str::to_string);
        match node.kind {
            Kind::Row => (Face::Row, vec![kids!("children", plain)]),
            Kind::Grid => {
                let grid = Env { in_grid: true, ..env };
                let each = slot("item");
                if each.is_empty() || p.get("items").is_none() { return (Face::Grid { more: 0, empty: None }, vec![kids!("children", grid)]); }
                let rows = ev.rows(p.get("items"), s(p, "key"), false);
                let more = rows.len().saturating_sub(crate::sizes::DRAWN);
                let empty = rows.is_empty().then(|| p.get("empty").map(|e| ev.text(Some(e)))).flatten();
                (Face::Grid { more, empty }, vec![self.each(&rows, &each, path, grid, world, cx).into_iter().flatten().collect()])
            }
            Kind::Split => { let side = kids!("sidebar", plain); (Face::Split, vec![side, kids!("main", plain)]) }
            Kind::Section => {
                let open = yes(p, "collapsible").then(|| match p.get("collapsed") {
                    Some(Value::String(b)) => !truthy_at(ev, b),
                    c => !self.boxes.get(key).and_then(|u| u.shut).unwrap_or(c == Some(&Value::Bool(true))),
                });
                let head = Head { icon: word(p, "icon"), title: ev.text(p.get("title")), meta: p.get("meta").map(|m| ev.text(Some(m))) };
                let acts = kids!("actions", Env { quiet: true, ..plain });
                let shut = open == Some(false);
                if let Some(b) = self.boxes.get_mut(key) { b.folded = shut; }
                self.opens(key, if shut { BTreeSet::new() } else { BTreeSet::from([0]) }, cx);
                let body = kids!("children", plain, if shut { Stand::Folded } else { Stand::Drawn });
                (Face::Section { head, open }, vec![acts, body])
            }
            Kind::Tabs => {
                let items: Vec<&Value> = p.get("items").and_then(Value::as_array).into_iter().flatten().collect();
                let picked = match s(p, "selected") { Some(b) => ev.path(b).as_ref().and_then(to_number).unwrap_or(0.), None => self.boxes.get(key).map_or(0., |u| u.tab as f64) };
                let on = picked.round().clamp(0., items.len().saturating_sub(1) as f64) as usize;
                let tabs = items.iter().enumerate().filter(|(_, t)| t.get("show").is_none_or(|c| ev.cond(c))).map(|(i, t)| Tab {
                    i, label: ev.text(t.get("label")), icon: word(t, "icon"), count: t.get("count").and_then(|c| ev.value(Some(c))).map_or(String::new(), |v| to_text(&v, "")).into(),
                }).collect();
                if let Some(b) = self.boxes.get_mut(key) { b.on = on; }
                let mut shown = vec![];
                for (i, t) in items.iter().enumerate() {
                    let stand = if i == on { Stand::Drawn } else if t.get("show").is_none_or(|c| ev.cond(c)) { Stand::Folded } else { Stand::Hidden };
                    let view = kids!(&format!("items.{i}.view"), plain, stand);
                    if i == on { shown = view; }
                }
                (Face::Tabs { tabs, on }, vec![shown])
            }
            Kind::Accordion => {
                let items: Vec<&Value> = p.get("items").and_then(Value::as_array).into_iter().flatten().collect();
                let open = self.boxes.entry(key.clone()).or_default().open.get_or_insert_with(|| {
                    let all = items.iter().enumerate().filter(|(_, t)| yes(t, "open")).map(|(i, _)| i);
                    all.collect()
                }).clone();
                self.opens(key, open.clone(), cx);
                let mut folds = vec![];
                let mut slots = vec![];
                for (i, t) in items.iter().enumerate() {
                    if t.get("show").is_some_and(|c| !ev.cond(c)) { kids!(&format!("items.{i}.view"), plain, Stand::Hidden); continue; }
                    let open = open.contains(&i);
                    folds.push(Fold { i, title: ev.text(t.get("title")), sub: ev.text(t.get("sub")), open });
                    slots.push(kids!(&format!("items.{i}.view"), plain, if open { Stand::Drawn } else { Stand::Folded }));
                }
                (Face::Accordion(folds), slots)
            }
            Kind::Card => {
                let inner = Env { card: true, compact: env.compact || s(p, "density") == Some("compact"), ..plain };
                let h = p.get("header");
                let head = h.filter(|h| h.is_object() && h.get("type").is_none()).map(|h| Head { icon: word(h, "icon"), title: ev.text(h.get("title")), meta: h.get("meta").map(|m| ev.text(Some(m))) });
                let own = head.is_none() && h.is_some();
                let top = if own { kids!("header", inner) } else { kids!("header.actions", Env { quiet: true, ..inner }) };
                let body = if p.get("body").is_some() { kids!("body", inner) } else { kids!("children", inner) };
                let foot = kids!("footer", inner);
                (Face::Card { head, own, foot: p.get("footer").is_some(), click: yes(p, "clickable") && p.get("action").is_some() }, vec![top, body, foot])
            }
            Kind::Form => {
                self.forms.insert(key.clone(), row.cloned());
                let own = self.ids_of(node);
                let sub = p.get("submit").filter(|x| x.is_object());
                let label = sub.map_or_else(|| "Save".into(), |x| ev.text(x.get("label")));
                (Face::Form { label, icon: sub.and_then(|x| word(x, "icon")) }, vec![kids!("children", Env { form: own, ..plain })])
            }
            Kind::List => {
                let rows = ev.rows(p.get("items"), s(p, "key"), false);
                let more = rows.len().saturating_sub(crate::sizes::DRAWN);
                let slots = self.each(&rows, &slot("item"), path, Env { low: yes(p, "dense"), ..plain }, world, cx);
                if let Some(b) = self.boxes.get_mut(key) { b.rows = rows.iter().take(crate::sizes::DRAWN).cloned().collect(); }
                let rows = rows.into_iter().take(crate::sizes::DRAWN).map(|r| { let on = p.get("selected").is_some_and(|c| ev.on(&r).cond(c)); (r, on) }).collect();
                (Face::Rows { rows, more, empty: ev.text_or(p.get("empty"), "Nothing to show") }, slots)
            }
            _ => (Face::Stack, vec![kids!("children", plain)]),
        }
    }

    /// The same components for every row.
    fn each(&mut self, rows: &[Row], kids: &[NodeId], path: &str, env: Env, world: &World, cx: &mut Context<Self>) -> Vec<Vec<Item>> {
        rows.iter().take(crate::sizes::DRAWN).map(|r| {
            let at = if path.is_empty() { r.key.to_string() } else { format!("{path}/{}", r.key) };
            kids.iter().filter_map(|k| self.item(*k, Some(r), &at, env, world, cx)).collect()
        }).collect()
    }

    /// The part that draws a component, by its `id`: that of the row this is
    /// asked from (`at`: the row's path), else of a row round it, else the
    /// one that stands in no row.
    pub(crate) fn leaf_of(&self, id: &str, at: &str) -> Option<Entity<Leaf>> { self.rec_of(id, at).map(|r| r.leaf.clone()) }
    fn rec_of(&self, id: &str, at: &str) -> Option<&Rec> { let node = *self.ids.get(id)?; rows_out(at).find_map(|p| self.recs.get(&key_of(node, p))) }
    /// The focus handles of a layout's tabs.
    pub(crate) fn keys_of(&self, key: &str) -> Group { self.boxes.get(key).map(|b| b.keys.clone()).unwrap_or_default() }
    /// What of a layout stands open now: what was shut before opens in its
    /// time, once. What is there at first stands open at once.
    fn opens(&mut self, key: &str, open: BTreeSet<usize>, cx: &App) {
        let drawn = self.stand == Stand::Drawn;
        let Some(b) = self.boxes.get_mut(key) else { return };
        b.opened.retain(|i, at| open.contains(i) && rows::come(Some(*at), cx) < 1.);
        if drawn && !cx.reduce_motion() && let Some(was) = &b.was {
            let now = cx.background_executor().now();
            for i in open.difference(was) { b.opened.insert(*i, now); }
        }
        b.was = Some(open);
    }
    /// How far a part of a layout that opened has come, 0 to 1.
    pub(crate) fn come(&self, key: &str, i: usize, cx: &App) -> f32 { rows::come(self.boxes.get(key).and_then(|b| b.opened.get(&i).copied()), cx) }
    /// The same of the one that has come least: 1 when nothing of it moves.
    pub(crate) fn least_come(&self, key: &str, cx: &App) -> f32 { self.boxes.get(key).map_or(1., |b| b.opened.values().map(|at| rows::come(Some(*at), cx)).fold(1., f32::min)) }
    /// The heights of a layout's rows.
    pub(crate) fn heights_of(&self, key: &str) -> Heights { self.boxes.get(key).map(|b| b.heights.clone()).unwrap_or_default() }
    /// The key a layout is kept under for a row: its own, or one of a row round it.
    fn box_key(&self, id: NodeId, path: &str) -> Option<SharedString> { rows_out(path).map(|p| key_of(id, p)).find(|k| self.boxes.contains_key(k)) }
    pub(crate) fn leaf(&self, key: &str) -> Option<&Entity<Leaf>> { self.recs.get(key).map(|r| &r.leaf) }

    // ─── What the person does ───

    /// Something of a part, or of a layout, is busy or failed: draw it.
    fn show_acts(&mut self, owner: &SharedString, cx: &mut Context<Self>) {
        match self.recs.get(owner) { Some(r) => r.leaf.update(cx, |l, cx| l.changed(cx)), None => cx.notify() }
    }

    /// A button takes no focus, so no field is left when it is pressed: what
    /// was typed last is saved now, before the press reads it.
    fn send_drafts(&mut self, cx: &mut Context<Self>) {
        for l in self.leaves() { l.update(cx, |l, cx| { l.take_typed(cx); if l.due().is_some() { l.save_now(None, cx) } }); }
    }
    /// An action set this key: the fields that keep it, or a part of it, show
    /// what it holds now, whatever is typed in them.
    pub(crate) fn overrule(&mut self, path: &str, cx: &mut Context<Self>) {
        let Some(set) = nw_bind::parse_path(path) else { return };
        let one = |p: &str| nw_bind::parse_path(p).is_some_and(|p| p.iter().zip(&set).all(|(a, b)| a == b));
        for l in self.leaves() {
            if matches!(&l.read(cx).model, Model::Field(m) if m.path.as_deref().is_some_and(one)) { l.update(cx, |l, cx| l.overrule(cx)); }
        }
    }

    /// A press: its actions run, the part is busy until the last one ends,
    /// and a failure stands under it until the next press.
    pub(crate) fn pressed(&mut self, what: Press, cx: &mut Context<Self>) {
        if self.acts.borrow().busy.contains(&what.key) { return; }
        self.send_drafts(cx);
        let view = self.view.clone();
        let node = &view.nodes[what.node];
        // What it sends or asks for is still on its way.
        let mut files = self.named(node.props.get("check").unwrap_or(&Value::Null), row_path(&what.key), cx);
        files.extend(actions::list(node.props.get("action")).iter().filter_map(|a| a.get("attach")).flat_map(|a| self.files_at(a, cx)));
        let (again, owner) = (what.clone(), what.owner.clone());
        if self.wait_for_files(files, &what.key, &owner, move |me, ok, cx| if ok { me.pressed(again, cx) }, cx) { return; }
        // A download is its own action.
        let steps = if node.kind == Kind::Download { vec![json!({ "kind": "download", "from": node.props.get("from"), "name": node.props.get("name").cloned().unwrap_or_default() })] } else { actions::list(node.props.get("action")) };
        self.acts.borrow_mut().failed.remove(&what.key);
        if let Some(c) = node.props.get("check") && !self.check_named(c, row_path(&what.key), cx) { return self.show_acts(&what.owner, cx); }
        let form = self.recs.get(&what.owner).and_then(|r| self.form_at(&what.owner, r.env));
        let run = Run { steps, row: what.row.clone(), at: row_path(&what.key).into(), press: true, done: vec![], form };
        // A checklist's row first ticks its box.
        if node.kind == Kind::Checklist && let Some(b) = s(&node.props, "bind") {
            let id = what.row.as_ref().map(|r| r.v.get(s(&node.props, "key").unwrap_or("id")).cloned().unwrap_or_else(|| Value::from(r.i))).unwrap_or(Value::Null);
            let next = Cell::new(None);
            let mut on = match Eval::new(&self.world, None, &next).path(b) { Some(Value::Array(a)) => a, _ => vec![] };
            let had = on.len();
            on.retain(|x| !nw_bind::same(Some(x), Some(&id)));
            if on.len() == had { on.push(id); }
            let (me, me2, w2) = (cx.weak_entity(), cx.weak_entity(), what.clone());
            // Busy from before the save, while there is more to do than that:
            // a tick alone may be taken back at once.
            if !run.steps.is_empty() { self.acts.borrow_mut().busy.insert(what.key.clone()); }
            let ended = move |out: Result<(), actions::Fail>, cx: &mut App| { me2.update(cx, |me, cx| me.ended(&w2, out, cx)).ok(); };
            let done: Done = Box::new(move |out, cx| cx.defer(move |cx| match out { Ok(_) => actions::run(me, run, Box::new(ended), cx), Err(e) => ended(Err(actions::Fail { error: e, line: None }), cx) }));
            return self.set_key(b, Value::Array(on), done, cx);
        }
        self.acts.borrow_mut().busy.insert(what.key.clone());
        self.show_acts(&what.owner, cx);
        let me = cx.weak_entity();
        let end: End = { let me = me.clone(); Box::new(move |out, cx| { me.update(cx, |me, cx| me.ended(&what, out, cx)).ok(); }) };
        cx.defer(move |cx| actions::run(me, run, end, cx));
    }
    fn ended(&mut self, what: &Press, out: Result<(), actions::Fail>, cx: &mut Context<Self>) {
        let mut saved = None;
        {
            let mut a = self.acts.borrow_mut();
            a.busy.remove(&what.key);
            match out {
                Err(f) => { let could_not = self.could_not(what); a.failed.insert(what.key.clone(), Failure { words: f.said(&could_not), node: what.node, row: what.row.clone(), owner: what.owner.clone() }); }
                Ok(()) if self.view.nodes[what.node].kind == Kind::Download => if let Some(r) = self.recs.get(&what.owner) { saved = Some(r.leaf.clone()); },
                Ok(()) => {}
            }
        }
        // Its row may have gone meanwhile, or stand somewhere else.
        self.forget(cx);
        if let Some(l) = saved { l.update(cx, |l, cx| l.say_saved(cx)); }
        self.show_acts(&what.owner, cx);
    }

    /// What a press was for, in the words of its failure.
    fn could_not(&self, what: &Press) -> String {
        let node = &self.view.nodes[what.node];
        if node.kind != Kind::Download { return "do that".into(); }
        let next = Cell::new(None);
        format!("download {}", crate::download::name(node.props.get("from").unwrap_or(&Value::Null), node.props.get("name"), &Eval::new(&self.world, what.row.as_ref(), &next), "download"))
    }

    // ─── Forms and saving ───

    fn ids_of(&self, node: &Node) -> Option<NodeId> { self.view.nodes.iter().position(|n| std::ptr::eq(n, node)) }

    /// The form a part is in, by its key: the one drawn for its row, or for a row round it.
    pub(crate) fn form_at(&self, key: &str, env: Env) -> Option<SharedString> {
        let form = env.form?;
        let path = key.split_once('@').map_or("", |(_, p)| p);
        Some(rows_out(path).map(|p| key_of(form, p)).find(|k| self.forms.contains_key(k)).unwrap_or_else(|| key_of(form, "")))
    }
    /// A form's fields, in the view's order: those folded away too, not those
    /// a `show` hides.
    fn fields(&self, form: &str, cx: &App) -> Vec<Entity<Leaf>> {
        let mut out: Vec<(usize, Entity<Leaf>)> = self.recs.iter()
            .filter(|(k, r)| r.stand != Stand::Hidden && r.leaf.read(cx).field.is_some() && self.form_at(k, r.env).as_deref() == Some(form)).map(|(_, r)| (r.order, r.leaf.clone())).collect();
        out.sort_by_key(|x| x.0);
        out.into_iter().map(|x| x.1).collect()
    }
    /// Check these fields: each says what is wrong, and the first that is takes the keys.
    fn check_all(&mut self, fields: &[Entity<Leaf>], cx: &mut Context<Self>) -> bool {
        let bad: Vec<bool> = fields.iter().map(|l| l.update(cx, |l, cx| !l.check(cx))).collect();
        let Some(i) = bad.iter().position(|b| *b) else { return true };
        let key = fields[i].read(cx).hand.key.clone();
        self.reveal(&key, cx);
        fields[i].update(cx, |l, cx| l.go_to(cx));
        false
    }
    /// Open what a part is folded away in: its sections, its tabs, its accordion items.
    fn reveal(&mut self, key: &str, cx: &mut Context<Self>) {
        let (id, path) = key.split_once('@').unwrap_or((key, ""));
        let Some(mut kid) = id.parse::<NodeId>().ok().filter(|n| *n < self.view.nodes.len()) else { return };
        let view = self.view.clone();
        while let Some(up) = view.nodes[kid].parent {
            let node = &view.nodes[up];
            let slot = || node.slots.iter().find(|s| s.kids.contains(&kid)).and_then(|s| s.name.strip_prefix("items.")?.split('.').next()?.parse::<usize>().ok());
            if let Some(k) = self.box_key(up, path) {
                let b = &self.boxes[&k];
                let shut = |i: &usize| b.open.as_ref().is_some_and(|o| !o.contains(i));
                match node.kind {
                    Kind::Section if b.folded => self.fold(up, &k, false, cx),
                    Kind::Tabs => if let Some(i) = slot().filter(|i| *i != b.on) { self.pick_tab(up, &k, i, cx) },
                    Kind::Accordion => if let Some(i) = slot().filter(shut) { self.unfold(up, &k, i, cx) },
                    _ => {}
                }
            }
            kid = up;
        }
    }
    /// The same for those a press names, its own row's first. One a `show`
    /// hides is not asked for.
    fn check_named(&mut self, ids: &Value, at: &str, cx: &mut Context<Self>) -> bool {
        let fields = self.named(ids, at, cx);
        self.check_all(&fields, cx)
    }
    fn named(&self, ids: &Value, at: &str, cx: &App) -> Vec<Entity<Leaf>> {
        let ids: Vec<&str> = match ids { Value::Array(a) => a.iter().filter_map(Value::as_str).collect(), Value::String(s) => vec![s], _ => vec![] };
        ids.into_iter().filter_map(|i| self.rec_of(i, at)).filter(|r| r.stand != Stand::Hidden && r.leaf.read(cx).field.is_some()).map(|r| r.leaf.clone()).collect()
    }
    /// The fields that keep what these paths name ("store.photo").
    fn files_at(&self, paths: &Value, cx: &App) -> Vec<Entity<Leaf>> {
        let paths: Vec<&str> = match paths { Value::Array(a) => a.iter().filter_map(Value::as_str).collect(), Value::String(s) => vec![s], _ => vec![] };
        self.leaves().into_iter().filter(|l| matches!(&l.read(cx).model, Model::Field(m) if m.path.as_deref().is_some_and(|p| paths.contains(&p)))).collect()
    }
    /// A file of these fields is still on its way: `then` once all are there,
    /// with whether they got there; the first that did not takes the keys,
    /// and says why itself. Until then `key` is busy. False: none is.
    fn wait_for_files(&mut self, fields: Vec<Entity<Leaf>>, key: &SharedString, owner: &SharedString, then: impl FnOnce(&mut Self, bool, &mut Context<Self>) + 'static, cx: &mut Context<Self>) -> bool {
        let mut fields = fields;
        fields.retain(|l| l.read(cx).on_its_way());
        if fields.is_empty() { return false; }
        self.acts.borrow_mut().busy.insert(key.clone());
        self.acts.borrow_mut().failed.remove(key);
        self.show_acts(owner, cx);
        let (key, owner, me) = (key.clone(), owner.clone(), cx.weak_entity());
        // How many are still to come, and the first that did not.
        let left = Rc::new(RefCell::new((fields.len(), None::<Entity<Leaf>>, Some(then))));
        for l in fields {
            let (left, key, owner, me, of) = (left.clone(), key.clone(), owner.clone(), me.clone(), l.downgrade());
            let told = Box::new(move |ok: bool, cx: &mut App| {
                let (then, bad) = {
                    let mut a = left.borrow_mut();
                    a.0 -= 1;
                    if !ok && a.1.is_none() { a.1 = of.upgrade(); }
                    if a.0 > 0 { return; }
                    (a.2.take(), a.1.take())
                };
                me.update(cx, |me, cx| {
                    me.acts.borrow_mut().busy.remove(&key);
                    me.show_acts(&owner, cx);
                    if let Some(l) = &bad {
                        let k = l.read(cx).hand.key.clone();
                        me.reveal(&k, cx);
                        l.update(cx, |l, cx| l.go_to(cx));
                    }
                    if let Some(t) = then { t(me, bad.is_none(), cx); }
                }).ok();
            });
            l.update(cx, |l, cx| l.when_there(told, cx));
        }
        true
    }

    /// Send a form: its fields are checked, saved, then its actions run.
    pub(crate) fn submit(&mut self, form: SharedString, cx: &mut Context<Self>) {
        if self.acts.borrow().busy.contains(&form) { return; }
        let Some(node) = form.split('@').next().and_then(|n| n.parse::<NodeId>().ok()).filter(|n| *n < self.view.nodes.len()) else { return };
        let props = self.view.nodes[node].props.clone();
        self.acts.borrow_mut().failed.remove(&form);
        self.send_drafts(cx);
        cx.notify();
        let row = self.forms.get(&form).cloned().flatten();
        let fields = self.fields(&form, cx);
        let again = form.clone();
        if self.wait_for_files(fields.clone(), &form, &form, move |me, ok, cx| if ok { me.submit(again, cx) }, cx) { return; }
        if !self.check_all(&fields, cx) { return; }
        self.acts.borrow_mut().busy.insert(form.clone());
        // What it sends: a field typed in while it goes keeps what is typed.
        let sent: Vec<(Entity<Leaf>, Value)> = fields.iter().filter_map(|l| Some((l.clone(), l.read(cx).field.as_ref()?.value.clone()))).collect();
        let steps = actions::list(props.get("submit").and_then(|x| x.get("action")));
        let saves = !steps.iter().any(|a| s(a, "kind") == Some("save"));
        let named = fields.iter().any(|l| matches!(&l.read(cx).model, Model::Field(m) if m.path.is_some()));
        let run = Run { steps, row: row.clone(), at: row_path(&form).into(), press: true, done: if saves && named { vec!["saved".into()] } else { vec![] }, form: Some(form.clone()) };
        let label = { let next = Cell::new(None); props.get("submit").filter(|x| x.is_object()).map_or_else(|| "Save".into(), |x| Eval::new(&self.world, row.as_ref(), &next).text(x.get("label"))) };
        let (me, me2, key) = (cx.weak_entity(), cx.weak_entity(), form.clone());
        let (reset, in_row) = (yes(&props, "reset"), row.clone());
        let end: End = Box::new(move |out, cx| {
            me2.update(cx, |me, cx| {
                me.acts.borrow_mut().busy.remove(&key);
                match out {
                    Err(f) => { let w = f.said(&if label.is_empty() { "send".to_string() } else { label.to_lowercase() }); me.acts.borrow_mut().failed.insert(key.clone(), Failure { words: w, node, row: in_row, owner: key.clone() }); me.forget(cx); }
                    Ok(()) if reset => for (l, v) in &sent { l.update(cx, |l, cx| l.clear(v, cx)); },
                    Ok(()) => {}
                }
                cx.notify();
            }).ok();
        });
        if !saves { return cx.defer(move |cx| actions::run(me, run, end, cx)); }
        self.save_form(&form, Box::new(move |out, cx| cx.defer(move |cx| match out { Ok(_) => actions::run(me, run, end, cx), Err(e) => end(Err(actions::Fail { error: e, line: None }), cx) })), cx);
    }

    /// Save a form's fields: those of its own as one object, the others under their keys.
    fn save_form(&mut self, form: &str, done: Done, cx: &mut Context<Self>) {
        let fields = self.fields(form, cx);
        let mut own: serde_json::Map<String, Value> = Default::default();
        let mut jobs: Vec<(String, Value)> = vec![];
        let mut top = String::new();
        for l in &fields {
            let l = l.read(cx);
            let (Model::Field(m), Some(f)) = (&l.model, &l.field) else { continue };
            match (&m.path, &m.in_form) {
                (Some(p), Some(id)) => { top = p.strip_prefix("store.").and_then(|p| p.strip_suffix(&format!(".{id}"))).unwrap_or_default().to_string(); own.insert(id.clone(), f.value.clone()); }
                (Some(p), None) => jobs.push((p.clone(), f.value.clone())),
                _ => {}
            }
        }
        if !own.is_empty() {
            let mut all = self.world.store.get(&top).or(self.world.defaults.get(&top)).and_then(Value::as_object).cloned().unwrap_or_default();
            all.extend(own);
            jobs.insert(0, (format!("store.{top}"), Value::Object(all)));
        }
        let sent: Vec<(WeakEntity<Leaf>, Value)> = fields.iter().filter_map(|l| Some((l.downgrade(), l.read(cx).field.as_ref()?.value.clone()))).collect();
        let done: Done = Box::new(move |out, cx| {
            if out.is_ok() { for (l, v) in &sent { l.update(cx, |l, _| l.sent(v)).ok(); } }
            done(out, cx)
        });
        self.save_keys(jobs, done, cx);
    }

    /// Save these keys at once; `done` when the last one answered, with the first failure.
    fn save_keys(&mut self, jobs: Vec<(String, Value)>, done: Done, cx: &mut Context<Self>) {
        let each = joined(jobs.len(), done, cx);
        for ((k, v), d) in jobs.into_iter().zip(each) { self.set_key(&k, v, d, cx); }
    }

    /// The save action: its form, or the keys it names, a field that is at one saving its own draft.
    pub(crate) fn save(&mut self, a: &Value, at: &str, form: Option<SharedString>, done: Done, cx: &mut Context<Self>) {
        let named = s(a, "form").and_then(|f| self.ids.get(f)).map(|n| self.box_key(*n, at).unwrap_or_else(|| key_of(*n, "")));
        let keys: Vec<String> = match a.get("keys") { Some(Value::Array(l)) => l.iter().filter_map(Value::as_str).map(str::to_string).collect(), Some(Value::String(k)) => vec![k.clone()], _ => vec![] };
        if a.get("keys").is_none() && let Some(f) = named.or(form) { return self.save_form(&f, done, cx); }
        let mut leaves = vec![];
        let mut rest = vec![];
        for k in keys {
            let at: Vec<Entity<Leaf>> = self.recs.values().filter(|r| matches!(&r.leaf.read(cx).model, Model::Field(m) if m.path.as_deref() == Some(&k))).map(|r| r.leaf.clone()).collect();
            if at.is_empty() {
                let next = Cell::new(None);
                let v = Eval::new(&self.world, None, &next).path(&k).unwrap_or(Value::Null);
                rest.push((k, v));
            } else { leaves.extend(at); }
        }
        let mut each = joined(leaves.len() + rest.len(), done, cx).into_iter();
        for l in leaves { let d = each.next(); l.update(cx, |l, cx| l.save_now(d, cx)); }
        for (k, v) in rest { if let Some(d) = each.next() { self.set_key(&k, v, d, cx); } }
    }

    pub(crate) fn pick_tab(&mut self, id: NodeId, key: &SharedString, i: usize, cx: &mut Context<Self>) {
        match s(&self.view.clone().nodes[id].props, "selected") {
            Some(b) => self.set_key(b, Value::from(i), noted(b), cx),
            None => { self.boxes.entry(key.clone()).or_default().tab = i; self.replan(cx); }
        }
    }
    pub(crate) fn fold(&mut self, id: NodeId, key: &SharedString, open: bool, cx: &mut Context<Self>) {
        match self.view.clone().nodes[id].props.get("collapsed") {
            Some(Value::String(b)) => self.set_key(b, Value::Bool(open), noted(b), cx),
            _ => { self.boxes.entry(key.clone()).or_default().shut = Some(open); self.replan(cx); }
        }
    }
    pub(crate) fn unfold(&mut self, id: NodeId, key: &SharedString, i: usize, cx: &mut Context<Self>) {
        let many = yes(&self.view.nodes[id].props, "multiple");
        let open = self.boxes.entry(key.clone()).or_default().open.get_or_insert_with(BTreeSet::new);
        if !open.remove(&i) { if !many { open.clear(); } open.insert(i); }
        self.replan(cx);
    }
}

/// For a save with no place of its own to say that it failed (a tab, a fold,
/// a calendar's day): it is in the log.
pub(crate) fn noted(key: &str) -> Done { let key = key.to_string(); Box::new(move |out, _| if let Err(e) = out { log::warn!("{key} not saved: {e}") }) }

/// The rows a key stands in, the outermost first ("7@k:a/k:b", "7@k:a": a
/// part's; "7/k:a": a press on a row of a list).
fn row_path(key: &str) -> &str { key.trim_start_matches(|c: char| c.is_ascii_digit()).trim_start_matches(['@', '/']) }
/// A row's path, then those of the rows round it, then none ("a/b", "a", "").
fn rows_out(path: &str) -> impl Iterator<Item = &str> {
    std::iter::successors(Some(path), |p| (!p.is_empty()).then(|| p.rsplit_once('/').map_or("", |(a, _)| a)))
}

/// `n` answers that end in one: the first failure, once all are in.
fn joined(n: usize, done: Done, cx: &mut Context<Native>) -> Vec<Done> {
    if n == 0 { done(Ok(Value::Null), cx); return vec![]; }
    let all = Rc::new(RefCell::new((n, None::<String>, Some(done))));
    (0..n).map(|_| {
        let all = all.clone();
        Box::new(move |out: Result<Value, String>, cx: &mut App| {
            let last = {
                let mut a = all.borrow_mut();
                a.0 -= 1;
                if let Err(e) = out { a.1.get_or_insert(e); }
                if a.0 == 0 { a.2.take().map(|d| (d, a.1.take())) } else { None }
            };
            if let Some((d, bad)) = last { d(bad.map_or(Ok(Value::Null), Err), cx) }
        }) as Done
    }).collect()
}

/// A source as the paths read it: { value, error }.
pub(crate) fn source(host: &dyn Host, name: &str) -> Value {
    let mut o = serde_json::Map::new();
    if let Some(v) = host.data(name) { o.insert("value".into(), (*v).clone()); }
    if let Some(e) = host.data(&format!("error.{name}")) { o.insert("error".into(), (*e).clone()); }
    Value::Object(o)
}

impl Render for Native {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("nw:view");
        crate::layout::Frame { native: cx.entity(), wide: self.wide.clone(), high: self.high.clone() }
    }
}

/// A row's `align`, `justify` words.
pub(crate) fn word_of(p: &Value, k: &str, cls: crundi_core::nw_layout::WidthClass, d: &'static str) -> String {
    crundi_core::nw_layout::resolve_str(p.get(k), cls).map_or_else(|| d.to_string(), str::to_string)
}
