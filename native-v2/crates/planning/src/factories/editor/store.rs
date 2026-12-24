//! The factory open in the editor: what is held of it (`E`), its changes, undo and redo, and what each view shows of
//! it (`publish`). The canvas and the panels change it through one `Source` (canvas/mod.rs), which holds the steps to
//! undo; `take` hears of every change, whoever made it, and it is saved from there.

use super::*;

/// What is chosen: a step, a connection, or a person of the team (`node`: their own step, "" for none).
#[derive(Clone, PartialEq, Debug)]
pub(super) enum Sel { Node(String), Edge(String), Person { id: String, node: String } }

/// What stands in the side panel in place of what is chosen.
#[derive(Clone, Copy, Default, PartialEq, Debug)]
pub(super) enum InSide { #[default] None, Settings, Issues, Dry, Team }

/// Told when a save is over: whether everything is saved.
pub(super) type Then = Box<dyn FnOnce(bool, &mut App)>;

#[derive(Default)]
pub(crate) struct E {
    pub(super) open: bool,
    pub(super) id: String,
    /// The factory as it stands: the source's own (`take`).
    pub(super) f: Arc<Value>,
    /// Who holds it for the canvas and its undo; it goes with a factory that is kept.
    pub(super) source: Option<Entity<Source>>,
    pub(super) version: i64,
    /// When the server saved it last, and what it found then: `{ ok, errors, warnings }`.
    pub(super) saved_at: String,
    pub(super) validation: Shared<Value>,
    pub(super) save: String,
    pub(super) dirty: bool,
    pub(super) sel: Option<Sel>,
    pub(super) side: InSide,
    /// The step that waits for a person (the Team pane fills it).
    pub(super) add_to: Option<String>,
    /// Each skill once, by name: what "/" offers.
    pub(super) known: Shared<Vec<(String, String)>>,
    pub(super) secrets: Option<Shared<Vec<Value>>>,
    pub(super) secrets_asked: bool,
    /// The PCs of this person (id, name, online), once known.
    pub(super) workers: Option<Shared<Vec<(String, String, bool)>>>,
    /// The models' windows and the sizes Auto-compact offers, as the server gave them.
    pub(super) windows: Shared<Value>,
    pub(super) sizes: Shared<Value>,
    /// How many runs it has had, once known.
    pub(super) runs: Option<usize>,
    /// The settings' open sections, More of a person among them.
    pub(super) sects: Shared<BTreeSet<String>>,
    /// The left column's closed heads ("add", "team") and departments ("d:<step>").
    pub(super) shut: Shared<BTreeSet<String>>,
    /// The branch whose name is being typed.
    pub(super) renaming: String,
    /// Why a change was not made, until the next one is.
    pub(super) refused: String,
    /// The bar's width, in steps: how many of its words are folded.
    pub(super) narrow: u8,
    pub(super) save_gen: u64,
    /// A save is out: no second one leaves beside it. Whoever asks meanwhile
    /// waits here and is told once the last one is answered.
    pub(super) saving: bool,
    pub(super) waits: Vec<Then>,
    /// The request whose answer counts (a Reload makes the one out old news).
    pub(super) flight: u64,
    /// Why the last save did not go through.
    pub(super) why: String,
    /// Where the person goes once the edits are saved, or thrown away.
    pub(super) to: Option<Box<dyn FnOnce(&mut App)>>,
    pub(super) leaving: bool,
    /// The question it asks the person now (`ask_leave`), by its number.
    pub(super) asking: Option<u64>,
    /// Who opened it, and their sign-in (a sign-out takes the shell's away first).
    pub(super) me: Option<(String, Api)>,
    /// Not on show: kept from a sign-in that ended.
    pub(super) kept: bool,
    pub(super) state: String,
    pub(super) error: String,
    pub(super) gn: u64,
    pub(super) dry: Option<Dry>,
    /// Why the last step of the Dry run was not taken (its start too), and whether one is on its way.
    pub(super) dry_err: String,
    pub(super) dry_busy: bool,
    pub(super) dry_gn: u64,
    /// The factory without its steps' places, for the panels (`doc`), and of which one it was made.
    pub(super) doc: (Arc<Value>, Shared<Value>),
}

impl E {
    /// Changed elsewhere: nothing is sent until it is reloaded.
    pub(super) fn conflict(&self) -> bool { self.save == "conflict" }
    /// Something typed here is not with the server yet.
    pub(super) fn unsaved(&self) -> bool { self.open && self.state == "ok" && (self.dirty || self.saving) }
    /// This person opened it.
    pub(super) fn of(&self, who: &str) -> bool { self.me.as_ref().is_some_and(|m| m.0 == who) }
    /// Changed here.
    pub(super) fn touched(&mut self) { self.dirty = true; if !self.conflict() { self.save = "dirty".into(); } }
    /// What is not saved is let go.
    pub(super) fn let_go(&mut self) { self.save_gen += 1; self.flight += 1; self.saving = false; self.dirty = false; self.save = "saved".into(); self.why.clear(); }
    /// It cannot run as the server last saw it.
    pub(super) fn draft(&self) -> bool { self.state == "ok" && self.validation.get("ok").and_then(Value::as_bool) == Some(false) }
    /// The step chosen, or the chosen person's own.
    pub(super) fn node(&self) -> Option<&str> { match self.sel.as_ref()? { Sel::Node(id) => Some(id), Sel::Person { node, .. } if !node.is_empty() => Some(node), _ => None } }
    /// The person whose panel shows: chosen, or by their own step (a manager's, the Director's).
    pub(super) fn person(&self) -> Option<String> {
        let id = match self.sel.as_ref()? { Sel::Person { id, .. } => id.clone(), Sel::Node(id) => { let n = tree::node(&self.f, id).filter(|n| tree::node_type(n) == "manager")?; tree::roster_of_node(Some(n)) } Sel::Edge(_) => return None };
        tree::person(&self.f, &id).is_some().then_some(id)
    }
    /// The factory without its steps' places: a step moved draws no panel again.
    fn doc(&mut self) -> Shared<Value> {
        if !Arc::ptr_eq(&self.doc.0, &self.f) || self.doc.1.is_null() {
            let mut v = (*self.f).clone();
            for n in v.get_mut("nodes").and_then(Value::as_array_mut).into_iter().flatten() { if let Some(o) = n.as_object_mut() { o.shift_remove("position"); } }
            self.doc.1.put(v);
            self.doc.0 = self.f.clone();
        }
        self.doc.1.clone()
    }
}

pub(crate) fn blank() -> E { E::default() }

pub(super) fn with<R>(cx: &mut App, f: impl FnOnce(&mut E) -> R) -> R { area::handles(cx).edit.update(cx, |x, _| f(&mut x.e)) }

/// The canvas of the factory open.
pub(super) fn flow_view(cx: &mut App) -> Option<Entity<CanvasView>> { area::handles(cx).edit.read(cx).canvas.clone() }
pub(super) fn on_canvas<R>(cx: &mut App, f: impl FnOnce(&mut CanvasView, &mut Context<CanvasView>) -> R) -> Option<R> { flow_view(cx).map(|c| c.update(cx, f)) }

pub(super) fn data() -> Value { serde_json::from_str(data::DATA).unwrap_or(Value::Null) }

pub(super) const EDIT_TOOLS: [&str; 4] = ["Edit", "Write", "MultiEdit", "NotebookEdit"];

/// Nothing open.
pub fn reset_quiet(cx: &mut App) { let gn = with(cx, |e| e.gn + 1); show_edit(E { gn, ..blank() }, cx); }

/// mountEditor(): load the factory, then the skills, the secrets, the PCs and its runs' number.
pub fn open(id: &str, cx: &mut App) {
    let me = me(cx);
    // This person's own last changes to it, not with the server yet, are what it shows.
    let mine = me.as_ref().and_then(|m| kept(cx, |k| k.iter().find(|e| e.id == id && !e.saving && e.of(&m.0)).map(|e| e.gn)));
    if let Some(gn) = mine { show_kept(gn, cx); return; }
    let gn = with(cx, |e| e.gn + 1);
    show_edit(E { id: id.to_string(), me, state: "loading".into(), gn, ..fresh() }, cx);
    get(cx, format!("/api/factories/get?id={}", enc(id)), move |j, cx| {
        if with(cx, |e| e.gn != gn) { return; }
        if !b(&j, "ok") {
            let er = said(&j, "Could not open this factory");
            with(cx, |e| { e.state = "error".into(); e.error = er; });
            return;
        }
        load(&j, cx);
    });
    rest(cx);
}

/// A factory just opened: General and Permissions of its settings stand open.
pub(super) fn fresh() -> E { E { open: true, save: "saved".into(), sects: ["general", "perm"].into_iter().map(String::from).collect::<BTreeSet<_>>().into(), ..blank() } }

/// What the panels offer beside the factory itself.
pub(super) fn rest(cx: &mut App) {
    let (gn, id) = with(cx, |e| (e.gn, e.id.clone()));
    get(cx, "/api/skills".into(), move |j, cx| {
        let mut known: Vec<(String, String)> = vec![];
        for x in arr(&j, "skills") { let nm = s(x, "name"); if !known.iter().any(|k| k.0 == nm) { known.push((nm, s(x, "description"))); } }
        with(cx, |e| if e.gn == gn { e.known.put(known); });
    });
    // (An older server, or none paired: a PC's name is taken as it is typed.)
    get(cx, "/api/workers".into(), move |j, cx| {
        let Some(l) = j.get("workers").and_then(Value::as_array).filter(|_| b(&j, "ok")) else { return };
        let l: Vec<_> = l.iter().map(|x| (s(x, "id"), s(x, "name"), b(x, "online"))).collect();
        with(cx, |e| if e.gn == gn { e.workers = Some(l.into()); });
    });
    get(cx, "/api/factory-runs".into(), move |j, cx| {
        let Some(l) = j.get("runs").and_then(Value::as_array).filter(|_| b(&j, "ok")) else { return };
        let n = l.iter().filter(|r| s(r, "factoryId") == id).count();
        with(cx, |e| if e.gn == gn { e.runs = Some(n); });
    });
    secrets(cx);
}

/// The secrets' names, once the server is known to give them.
fn secrets(cx: &mut App) {
    if caps::has(cx, "factory-secrets") != Some(true) { return; }
    let Some(gn) = with(cx, |e| (e.open && !std::mem::replace(&mut e.secrets_asked, true)).then_some(e.gn)) else { return };
    get(cx, "/api/secrets".into(), move |j, cx| {
        if !b(&j, "ok") { return; }
        with(cx, |e| if e.gn == gn { e.secrets = Some(arr(&j, "secrets").to_vec().into()); });
    });
}

/// The server's factory is what the editor has from now on (opened, or read again): nothing to undo.
pub(super) fn load(j: &Value, cx: &mut App) {
    let Some(src) = with(cx, |e| e.source.clone()) else { return };
    on_canvas(cx, |c, cx| c.let_go(cx));
    let v = j["validation"].clone();
    src.update(cx, |s, cx| { s.set_factory(j["factory"].clone(), cx); s.set_validation(v.clone(), cx); });
    let f = src.read(cx).factory().unwrap_or_default();
    with(cx, |e| {
        e.version = f.get("version").and_then(Value::as_i64).unwrap_or(0);
        e.saved_at = s(&f, "updatedAt");
        e.f = f;
        e.validation.put(v);
        for (k, to) in [("modelWindows", &mut e.windows), ("autocompactSizes", &mut e.sizes)] { if let Some(x) = j.get(k) { to.put(x.clone()); } }
        e.state = "ok".into();
        e.refused.clear();
        settle(e);
    });
}

/// What is chosen is still there (an undo, a reload): else the settings again.
fn settle(e: &mut E) {
    let there = match &e.sel { None => true, Some(Sel::Node(i)) => tree::node(&e.f, i).is_some(), Some(Sel::Edge(i)) => rules::edge(&e.f, i).is_some(), Some(Sel::Person { id, .. }) => tree::person(&e.f, id).is_some() };
    if !there { e.sel = None; }
    if e.add_to.as_ref().is_some_and(|i| tree::node(&e.f, i).is_none()) { e.add_to = None; if e.side == InSide::Team { e.side = InSide::None; } }
    // A person made a manager, or an employee again, has another step of their own.
    if let Some(Sel::Person { id, node }) = &mut e.sel { *node = team::manager_node(&e.f, id).map(|n| tree::node_id(n).to_string()).unwrap_or_default(); }
}

/// The source's factory is what is saved: told after every change, whoever made it. True: there was one.
pub(super) fn take(cx: &mut App) -> bool {
    let Some(now) = with(cx, |e| e.source.clone()).and_then(|s| s.read(cx).factory()) else { return false };
    with(cx, |e| {
        if e.state != "ok" || Arc::ptr_eq(&e.f, &now) { return false; }
        e.f = now;
        e.touched();
        e.refused.clear();
        settle(e);
        true
    })
}

/// After a change: it is saved in a moment, and shown.
pub(super) fn changed(cx: &mut App) { if take(cx) { schedule_save(cx); } }

/// A change by a panel. `key`: the field typed in (its words are one step to undo), or "". The value it had already:
/// nothing to undo and nothing to save. It ends the Dry run: that walks the factory of before.
pub(super) fn mutate(key: &str, cx: &mut App, f: impl FnOnce(&mut Value)) {
    let Some((src, was)) = with(cx, |e| if e.open && e.state == "ok" { e.source.clone().map(|s| (s, e.f.clone())) } else { None }) else { return };
    let mut v = (*was).clone();
    f(&mut v);
    if v == *was { return; }
    dry_end(cx);
    src.update(cx, |s, cx| s.change(v, (!key.is_empty()).then_some(key), cx));
    changed(cx);
}

pub(super) fn undo(cx: &mut App) { on_canvas(cx, |c, cx| c.undo(cx)); changed(cx); }
pub(super) fn redo(cx: &mut App) { on_canvas(cx, |c, cx| c.redo(cx)); changed(cx); }

/// A word about what just happened (the shared toast).
pub(super) fn flash(t: &str, cx: &mut App) { crate::util::toast(cx, t, w::Toast::Info); }
pub(super) fn flash_bad(t: &str, cx: &mut App) { crate::util::toast(cx, t, w::Toast::Error); }

// ─── What is chosen ───

/// Choose it on the canvas and in the side, or nothing.
pub(super) fn select(sel: Option<Sel>, cx: &mut App) {
    let pick = match &sel { Some(Sel::Node(i)) => Some(Pick::Node(i.clone())), Some(Sel::Edge(i)) => Some(Pick::Edge(i.clone())), Some(Sel::Person { node, .. }) if !node.is_empty() => Some(Pick::Node(node.clone())), _ => None };
    with(cx, |e| { e.sel = sel; e.side = InSide::None; e.add_to = None; e.renaming.clear(); });
    // (What was made just now is in its drawing before it is chosen there.)
    on_canvas(cx, |c, cx| { c.sync(cx); c.select(pick, cx); });
}

/// A person, picked in the team, by an issue or by Reports to: with their own step, so that the canvas rings it.
pub(super) fn person_sel(id: &str, cx: &mut App) {
    let node = with(cx, |e| team::manager_node(&e.f, id).map(|n| tree::node_id(n).to_string())).unwrap_or_default();
    select(Some(Sel::Person { id: id.to_string(), node }), cx);
}

/// A view in the side in place of what is chosen; the same one again closes it (`toggle`).
pub(super) fn view(v: InSide, toggle: bool, cx: &mut App) {
    let v = if toggle && with(cx, |e| e.side == v) { InSide::None } else { v };
    select(None, cx);
    with(cx, |e| e.side = v);
}

/// Something was chosen on the canvas (or by `select`, which the side has already).
fn picked(cx: &mut App) {
    let Some(now) = flow_view(cx).map(|c| c.read(cx).selected(cx)) else { return };
    with(cx, |e| {
        let same = match (&now, &e.sel) {
            (None, None) => true,
            (None, Some(Sel::Person { node, .. })) => node.is_empty(),
            (Some(Pick::Node(n)), Some(Sel::Node(m))) => n == m,
            (Some(Pick::Node(n)), Some(Sel::Person { node, .. })) => n == node,
            (Some(Pick::Edge(n)), Some(Sel::Edge(m))) => n == m,
            _ => false,
        };
        if same { return; }
        e.sel = now.map(|p| match p { Pick::Node(i) => Sel::Node(i), Pick::Edge(i) => Sel::Edge(i) });
        if e.sel.is_some() { e.side = InSide::None; }
        e.add_to = None;
        e.renaming.clear();
    });
}

/// A step was added: one for a person has the team beside it, to say whose it is (4a G20).
pub(super) fn added(kind: &str, cx: &mut App) {
    if kind != "employee:" { return; }
    let Some(Pick::Node(id)) = flow_view(cx).and_then(|c| c.read(cx).selected(cx)) else { return };
    with(cx, |e| if tree::node(&e.f, &id).is_some_and(|n| tree::employee_id(n).is_empty()) { e.sel = Some(Sel::Node(id.clone())); e.add_to = Some(id); e.side = InSide::Team; });
}

// ─── What each view shows ───

/// Which parts are placed (`EditView`).
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Frame { pub state: String, pub error: String, pub notes: bool }

/// The lines under the bar: why the last save was refused, why a change was not made.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Notes { pub why: String, pub refused: String }

/// A factory's parts (store.rs), each drawn by its own view.
#[derive(Clone)]
pub(crate) struct EditParts {
    pub frame: Entity<Part<Frame>>,
    pub top: Entity<Part<Top>>,
    pub notes: Entity<Part<Notes>>,
    pub left: Entity<Part<LeftCol>>,
    pub side: Entity<Part<Side>>,
}

impl EditParts {
    pub fn new(cx: &mut App) -> EditParts { EditParts { frame: Part::new(cx), top: Part::new(cx), notes: Part::new(cx), left: Part::new(cx), side: Part::new(cx) } }
}

/// Put in what the editor looks like now: only the parts that differ tell their views.
pub(crate) fn publish(cx: &mut App) {
    let h = area::handles(cx);
    if !h.edit.read(cx).e.open { return; }
    let can = Can::now(cx);
    let slash = of(cx, |p| p.slash.clone());
    let (to, src) = { let x = h.edit.read(cx); (x.parts.clone(), x.e.source.clone()) };
    let (undo, redo) = src.map_or((false, false), |s| { let s = s.read(cx); (s.can_undo(), s.can_redo()) });
    let (frame, top, notes, left, side) = h.edit.update(cx, |x, _| {
        let e = &mut x.e;
        let doc = e.doc();
        let notes = Notes { why: if e.save == "error" { e.why.clone() } else { String::new() }, refused: e.refused.clone() };
        (Frame { state: e.state.clone(), error: e.error.clone(), notes: notes != Notes::default() }, Top::of(e, undo, redo), notes, LeftCol::of(e, &doc, &can), Side::of(e, doc, can, slash))
    });
    Part::set(&to.frame, frame, cx);
    Part::set(&to.top, top, cx);
    Part::set(&to.notes, notes, cx);
    if with(cx, |e| e.state == "ok") {
        Part::set(&to.left, left, cx);
        Part::set(&to.side, side, cx);
    }
}

/// The factory open in the editor: its definition, version, checks, save state and what is chosen (`e`), its canvas,
/// its panels' boxes, and the parts its views draw.
pub(crate) struct EditStore {
    pub e: E,
    pub parts: EditParts,
    pub(super) canvas: Option<Entity<CanvasView>>,
    pub(super) fields: Entity<Fields>,
    _subs: Vec<Subscription>,
}
impl EditStore {
    pub fn make(e: E, cx: &mut App) -> Entity<EditStore> { let (parts, fields) = (EditParts::new(cx), cx.new(|_| Fields::default())); cx.new(|_| EditStore { e, parts, canvas: None, fields, _subs: vec![] }) }
}

/// Another factory is in the editor (or none).
pub(super) fn show_edit(mut e: E, cx: &mut App) {
    area::handles(cx);
    // (A Dry run is not kept with the factory.)
    (e.dry, e.dry_busy) = (None, false);
    let (open, id, gn) = (e.open, e.id.clone(), e.gn);
    let src = open.then(|| e.source.get_or_insert_with(|| cx.new(|_| Source::default())).clone());
    let new = EditStore::make(e, cx);
    cx.global_mut::<area::Handles>().edit = new.clone();
    let Some(src) = src else { return };
    let view = cx.new(|cx| CanvasView::new(src.clone(), Mode::Edit, cx));
    view.update(cx, |c, cx| c.keep_folds(&id, cx));
    let mine = move |cx: &mut App| with(cx, |e| e.gn == gn);
    let can = caps::entity(cx);
    let subs = vec![
        cx.subscribe(&src, move |_, e: &Edited, cx| {
            if !mine(cx) { return; }
            changed(cx);
            if let Some(Edit::Add { kind, .. }) = &e.edit { added(kind, cx); }
            crate::factories::publish(cx);
        }),
        cx.subscribe(&view, move |_, ev: &CanvasEvent, cx| {
            if !mine(cx) { return; }
            match ev {
                CanvasEvent::Picked(_) => picked(cx),
                CanvasEvent::Ground => { picked(cx); with(cx, |e| { e.sel = None; if e.side == InSide::Team { e.side = InSide::None; } e.add_to = None; }); }
                // Why it was not done stays under the bar until the next change is.
                CanvasEvent::Said(t) => {
                    let pick = flow_view(cx).and_then(|c| c.read(cx).selected(cx));
                    with(cx, |e| if pick.is_some_and(|p| rules::cannot_delete(&e.f, &p).as_ref() == Some(t)) { e.refused = t.clone(); });
                }
                CanvasEvent::Open(_) => return,
            }
            crate::factories::publish(cx);
        }),
        cx.observe(&can, move |_, cx| { if mine(cx) { onward(cx); secrets(cx); crate::factories::publish(cx); } }),
    ];
    new.update(cx, |x, _| { x.canvas = Some(view); x._subs = subs; });
    onward(cx);
}

/// Whether this server runs a department's Finish on into its parent's branch.
fn onward(cx: &mut App) {
    let on = caps::has(cx, "factory-finish-onward") == Some(true);
    if let Some(s) = with(cx, |e| e.source.clone()) { s.update(cx, |s, _| s.set_onward(on)); }
}
