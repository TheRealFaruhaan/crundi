//! A component that is not a layout, a view of its own: a changed value
//! draws this one again and no other (docs/build/redesign-8-3.md 9.2). It is
//! placed cached at the size it measured, measured again only when what it
//! shows changes.

use crate::calendar::iso;
use crate::capture::Pad;
use crate::eval::Row;
use crate::chart::{self, plot::{Chart, Plot}};
use crate::host::{Host, Place};
use crate::inputs::Field;
use crate::look;
use crate::model::{Env, Model, Piece};
use crate::player::Sound;
use crate::runtime::Native;
use crate::{svg, table};
use crundi_core::driver::rendered;
use crundi_core::nw_bind::Tone;
use crundi_core::nw_view::{Kind, NodeId};
use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};
use std::cell::{Cell, RefCell};
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

/// What runs and what failed, by the key of what was pressed; shared by a
/// copy's parts, which draw it.
#[derive(Default)]
pub struct Acts { pub busy: HashSet<SharedString>, pub failed: HashMap<SharedString, Failure> }
/// What failed: its words, the component and the row pressed, and the part
/// that says it. It goes with its row.
#[derive(Clone, Debug, PartialEq)]
pub struct Failure { pub words: SharedString, pub node: NodeId, pub row: Option<Row>, pub owner: SharedString }
impl std::fmt::Display for Failure { fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { f.write_str(&self.words) } }
impl Acts {
    pub fn said(&self, key: &str) -> Option<SharedString> { self.failed.get(key).map(|f| f.words.clone()) }
}
pub type Shared = Rc<RefCell<Acts>>;
pub type Subs = Rc<RefCell<HashMap<SharedString, Entity<Leaf>>>>;

/// What was pressed: a component, the row it was drawn for, the key its
/// busy state and its failure are kept under, and the part that shows them.
#[derive(Clone)]
pub struct Press { pub node: NodeId, pub row: Option<Row>, pub key: SharedString, pub owner: SharedString }

/// How a drawn part tells the copy it was pressed, and draws its cells.
/// `base`: the width of the layout it stands in, which its options go by
/// (the web's container), not its own.
#[derive(Clone)]
pub struct Hand { pub native: WeakEntity<Native>, pub acts: Shared, pub subs: Subs, pub node: NodeId, pub key: SharedString, pub owner: SharedString, pub row: RowNow, pub place: Place, pub base: f32 }
/// The row a part stands for. A press reads it then: a part whose row
/// changed and looks the same is not drawn again.
pub type RowNow = Rc<RefCell<Option<Row>>>;

/// The key of a row's press.
fn row_key(key: &str, row: &Row) -> SharedString { format!("{key}/{}", row.key).into() }

impl Hand {
    fn what(&self, row: Option<Row>) -> Press {
        match row { Some(r) => Press { node: self.node, key: row_key(&self.key, &r), row: Some(r), owner: self.owner.clone() }, None => Press { node: self.node, key: self.key.clone(), row: self.row.borrow().clone(), owner: self.owner.clone() } }
    }
    /// A press of the component, or of one of its rows. The actions start
    /// once the click is over, so nothing is updated twice at once.
    pub fn press(&self, row: Option<Row>) -> impl Fn(&ClickEvent, &mut Window, &mut App) + 'static {
        let me = self.clone();
        move |_, _, cx| {
            cx.stop_propagation();
            let (native, what) = (me.native.clone(), me.what(row.clone()));
            cx.defer(move |cx| { native.update(cx, |n, cx| n.pressed(what, cx)).ok(); });
        }
    }
    /// The whole of a card or of a row as one press: not for a press that
    /// began on a control inside it.
    pub fn press_whole(&self, d: Stateful<Div>, row: Option<Row>) -> Stateful<Div> {
        let me = look::Owner::of(&self.native, &self.what(row.clone()).key);
        let go = self.press(row);
        look::press_of(d, me).on_click(move |e, window, cx| if me.began(e) { go(e, window, cx) })
    }
    pub fn busy(&self, row: Option<&Row>) -> bool {
        let a = self.acts.borrow();
        match row { Some(r) => a.busy.contains(&row_key(&self.key, r)), None => a.busy.contains(&self.key) }
    }
    pub fn failed(&self) -> Option<SharedString> { self.acts.borrow().said(&self.key) }
    /// The rows whose action failed, by their place in these, and the words.
    pub fn failed_rows<'a>(&self, rows: impl Iterator<Item = &'a Row>) -> Vec<(usize, SharedString)> {
        let a = self.acts.borrow();
        if a.failed.is_empty() { return vec![]; }
        rows.enumerate().filter_map(|(i, r)| Some((i, a.said(&row_key(&self.key, r))?))).collect()
    }

    /// A cell's component, in `room`.
    pub fn piece(&self, p: &Piece, row: &Row, room: f32) -> AnyElement {
        if !p.show { return div().into_any_element(); }
        let hand = Hand { node: p.node, key: p.key.clone(), row: Rc::new(RefCell::new(Some(row.clone()))), ..self.clone() };
        match &p.model {
            Model::Pile { across, gap } => {
                let d = div().flex().gap(px(*gap as f32)).min_w_0();
                let d = if *across { d.items_center() } else { d.w_full().flex_col() };
                // One that is not shown takes no gap either.
                d.children(p.kids.iter().filter(|k| k.show).map(|k| hand.piece(k, row, room))).into_any_element()
            }
            Model::Sub => match self.subs.borrow().get(&p.key) { Some(l) => Seat { leaf: l.clone(), fit: Fit::Hug(room.max(1.)), base: self.base }.into_any_element(), None => div().into_any_element() },
            m => {
                let failed = hand.failed().map(|w| look::alert(Tone::Bad, w, None).mt(T::S_2));
                let e = simple(m, &hand);
                if failed.is_none() { return e; }
                div().flex().flex_col().min_w_0().child(e).children(failed).into_any_element()
            }
        }
    }
}

/// The components that keep nothing of their own, drawn from their model.
fn simple(m: &Model, hand: &Hand) -> AnyElement {
    let r = hand.base as f64;
    match m {
        Model::Text(x) => x.draw().into_any_element(),
        Model::Heading(x) => x.draw().into_any_element(),
        Model::Icon(x) => x.draw(),
        Model::Badge(x) => x.draw().into_any_element(),
        Model::Alert(x) => x.draw(hand).into_any_element(),
        Model::Empty(x) => x.draw(hand).into_any_element(),
        Model::Metric(x) => x.draw(r).into_any_element(),
        Model::Kv(x) => x.draw(r).into_any_element(),
        Model::Progress(x) => x.draw().into_any_element(),
        Model::Spark(x) => x.draw().into_any_element(),
        Model::Button(x) => x.draw(hand),
        Model::Divider => div().w_full().h(px(1.)).bg(T::line()).into_any_element(),
        _ => div().into_any_element(),
    }
}

/// How wide a component is laid: as its box, or as its own words up to it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Fit { Fill(f32), Hug(f32) }

pub struct Leaf {
    native: WeakEntity<Native>,
    host: Rc<dyn Host>,
    pub kind: Kind,
    pub model: Model,
    pub env: Env,
    pub hand: Hand,
    /// The width it is drawn for, and the sizes it measured.
    room: f32,
    memo: Vec<(Fit, f32, Size<Pixels>)>,
    /// How often it changed: what holds its height measures it again then.
    pub rev: u64,
    /// The heights of a table's rows that hold components.
    heights: table::Heights,
    /// What the person did to it.
    pub table: table::Ui,
    /// An input's draft and its saving.
    pub field: Option<Box<Field>>,
    /// A player's sound.
    pub sound: Option<Box<Sound>>,
    /// Where it stands in the window, as last drawn.
    pub at: Rc<Cell<Bounds<Pixels>>>,
    /// It is to be brought into view once it stands where it will.
    pub bring: bool,
    open: bool,
    shift: i32,
    /// The day of a calendar the keys stand at, and the handle it has then
    /// (a player's bar has it too).
    day: Option<chrono::NaiveDate>,
    pub days: FocusHandle,
    heat: Rc<Cell<Option<(usize, usize)>>>,
    /// A chart as drawn at a width.
    plot: Option<Rc<Plot>>,
    /// An svg as drawn at a width: read once while nothing changes.
    svg: Option<(f32, Option<svg::Drawn>)>,
    /// Where the pointer is over a chart's drawing, where that stands, and
    /// what lies over it for the point under the pointer.
    over: Option<(f32, f32)>,
    plot_at: Rc<Cell<Bounds<Pixels>>>,
    pub tip: Option<Entity<chart::tip::Tip>>,
    tick: Option<(i64, Task<()>)>,
    /// A download just handed over says so for a moment.
    saved: Option<Task<()>>,
    pub seen: bool,
}

/// The names the counted views go by.
fn counted(k: Kind) -> &'static str {
    macro_rules! names { ($($k:ident $n:literal),*) => { match k { $(Kind::$k => concat!("nw:", $n),)* _ => "nw:other" } } }
    names!(Text "text", Heading "heading", Icon "icon", Badge "badge", Alert "alert", Empty "empty", Metric "metric", Kv "kv", Progress "progress", Countdown "countdown", Log "log", Code "code",
        Image "image", List "list", Checklist "checklist", Timeline "timeline", Table "table", Calendar "calendar", Heatmap "heatmap", Chart "chart", Button "button", Divider "divider", Input "input", Choice "choice", Date "date", Slider "slider", Switch "switch", Stepper "stepper", Rating "rating", Color "color", Graph "graph", Svg "svg", Download "download", Audio "audio", File "file", Draw "draw", Mic "mic", Camera "camera")
}

impl Leaf {
    pub fn new(host: Rc<dyn Host>, kind: Kind, model: Model, env: Env, hand: Hand, seen: bool, cx: &mut Context<Self>) -> Leaf {
        let files = matches!(kind, Kind::File | Kind::Draw | Kind::Mic | Kind::Camera);
        if files { cx.on_release(|me: &mut Leaf, cx| me.drop_cap(cx)).detach(); }
        let (at, plot_at) = (Rc::<Cell<Bounds<Pixels>>>::default(), Rc::<Cell<Bounds<Pixels>>>::default());
        let mut field = match &model { Model::Field(m) => Some(Box::new(Field::new(m, cx))), _ => None };
        if let (Kind::Draw, Model::Field(m), Some(c)) = (kind, &model, field.as_mut().and_then(|f| f.cap.as_mut())) { c.pad = Some(Pad::new(m, at.clone(), cx)); }
        let tip = (kind == Kind::Chart).then(|| cx.new(|_| chart::tip::Tip::new(at.clone(), plot_at.clone())));
        let sound = (kind == Kind::Audio).then(Box::default);
        Leaf { field, sound, at, bring: false, native: hand.native.clone(), host, kind, model, env, hand, room: 0., memo: vec![], rev: 0, heights: Default::default(), table: Default::default(), open: false, shift: 0, day: None, days: cx.focus_handle().tab_stop(true), heat: Rc::default(), plot: None, svg: None, over: None, plot_at, tip, tick: None, saved: None, seen }
    }

    /// What it shows now; the same again draws nothing.
    pub fn set(&mut self, model: Model, env: Env, row: Option<Row>, cx: &mut Context<Self>) {
        *self.hand.row.borrow_mut() = row;
        if self.model == model && self.env == env { return; }
        // Another month named by the data opens that month.
        if let (Model::Calendar(a), Model::Calendar(b)) = (&self.model, &model) && a != b { self.shift = 0; }
        if let (Model::Audio(a), Model::Audio(b)) = (&self.model, &model) && a.src != b.src { self.other_sound(); }
        // What an input is told is what its key holds now, not its other words.
        let told = matches!((&self.model, &model), (Model::Field(a), Model::Field(b)) if a.value != b.value);
        self.model = model;
        self.env = env;
        if told { self.field_told(); }
        self.changed(cx);
    }
    /// Its size may be another now.
    pub fn changed(&mut self, cx: &mut Context<Self>) { self.pad_follows(cx); self.memo.clear(); self.rev += 1; self.plot = None; self.svg = None; cx.notify(); }

    /// Its size in a place, and the width it is drawn for from then on.
    pub fn size_for(&mut self, fit: Fit, base: f32, window: &mut Window, cx: &mut Context<Self>) -> Size<Pixels> {
        // A failure under a button takes the width there is.
        let failed = self.hand.failed().is_some() || self.sound.as_ref().is_some_and(|s| s.failed.is_some());
        let fit = match fit { Fit::Hug(w) if failed => Fit::Fill(w), f => f };
        let room = match fit { Fit::Fill(w) | Fit::Hug(w) => w.max(1.) };
        self.room = room;
        self.hand.base = base;
        if let Some((.., s)) = self.memo.iter().find(|(f, b, _)| *f == fit && *b == base) { return *s; }
        let mut measure = |me: &mut Self, w: AvailableSpace, cx: &mut Context<Self>| me.framed(window, cx).layout_as_root(size(w, AvailableSpace::MinContent), window, cx);
        let s = match fit {
            Fit::Fill(_) => size(px(room), measure(self, AvailableSpace::Definite(px(room)), cx).height),
            Fit::Hug(_) => {
                let s = measure(self, AvailableSpace::MaxContent, cx);
                if s.width <= px(room) { size(s.width.ceil(), s.height) } else { size(px(room), measure(self, AvailableSpace::Definite(px(room)), cx).height) }
            }
        };
        let s = size(s.width, s.height.ceil());
        // A picture's height is known once it has come.
        if self.kind != Kind::Image {
            if self.memo.len() > 3 { self.memo.remove(0); }
            self.memo.push((fit, base, s));
        }
        s
    }

    fn framed(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        div().w_full().font_family(T::SANS).child(self.content(window, cx)).into_any_element()
    }

    fn content(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let (room, compact) = (self.room, self.env.compact);
        let hand = self.hand.clone();
        let ground = look::ground(hand.place);
        match self.model.clone() {
            Model::Countdown(c) => c.draw().into_any_element(),
            Model::Log(l) => { let all = cx.listener(|me, _: &ClickEvent, _, cx| { me.open = true; me.changed(cx); }); l.draw(self.open, ground, all).into_any_element() }
            Model::Code(c) => {
                let (text, host) = (c.text.clone(), self.host.clone());
                c.draw(ground, move |_, _, cx| {
                    cx.write_to_clipboard(ClipboardItem::new_string(text.to_string()));
                    crate::actions::say(&host, "Copied", cx);
                }).into_any_element()
            }
            Model::Image(p) => { let f = if p.src.is_empty() { None } else { self.host.file(&p.src).image }; p.draw(room, f).into_any_element() }
            Model::List(l) => l.draw(compact, &hand).into_any_element(),
            Model::Checklist(l) => l.draw(compact, &hand).into_any_element(),
            Model::Timeline(t) => t.draw(ground).into_any_element(),
            Model::Table(t) => {
                let me = cx.weak_entity();
                let sort = move |by: &str, _: &mut Window, cx: &mut App| { me.update(cx, |me, cx| me.sort(by, "toggle", cx)).ok(); };
                let all = cx.listener(|me, _: &ClickEvent, _, cx| { me.table.all = true; me.changed(cx); });
                t.draw(&self.table.clone(), room, compact, &hand, &self.heights, sort, all, window, cx).into_any_element()
            }
            Model::Calendar(c) => {
                let me = cx.weak_entity();
                let turn = move |by: i32, _: &mut Window, cx: &mut App| { me.update(cx, |me, cx| { me.shift += by; me.changed(cx); }).ok(); };
                let (native, bind) = (self.native.clone(), c.bind.clone());
                let at = c.at(self.shift, self.day);
                let (me, keys) = (cx.weak_entity(), self.days.clone());
                let grid = c.draw(room, compact, self.shift, at, &self.days, turn, move |d, window, cx| {
                    let (native, bind, me) = (native.clone(), bind.clone(), me.clone());
                    keys.focus(window, cx);
                    cx.defer(move |cx| {
                        me.update(cx, |me, cx| if me.day != Some(d) { me.day = Some(d); me.changed(cx); }).ok();
                        native.update(cx, |n, cx| if let Some(b) = bind { let told = crate::runtime::noted(&b); n.set_key(&b, iso(d).into(), told, cx) }).ok();
                    });
                });
                if c.bind.is_none() { return grid.into_any_element(); }
                grid.on_key_down(cx.listener(move |me, e: &KeyDownEvent, window, cx| {
                    let Model::Calendar(c) = &me.model else { return };
                    if e.keystroke.modifiers.modified() || !me.days.is_focused(window) { return; }
                    let Some((day, shift)) = c.go(c.at(me.shift, me.day), &e.keystroke.key) else { return };
                    cx.stop_propagation();
                    (me.day, me.shift) = (Some(day), shift);
                    me.changed(cx);
                })).into_any_element()
            }
            Model::Field(m) => { self.settle_field(window, cx); self.draw_field(&m, room, window, cx) }
            Model::Chart(c) => self.draw_chart(&c, room, ground, cx),
            Model::Graph(g) => g.draw(&hand, window).into_any_element(),
            Model::Svg(v) => {
                if self.svg.as_ref().is_none_or(|s| s.0 != room) { self.svg = Some((room, v.work_out(room))); }
                svg::Svg::draw(&self.svg.as_ref().expect("just worked out").1)
            }
            Model::Download(d) => { let size = d.file.as_ref().and_then(|f| self.host.file_size(f, cx)); d.draw(&hand, size, self.saved.is_some()).into_any_element() }
            Model::Audio(a) => self.draw_audio(&a, window, cx),
            Model::Heatmap(h) => h.draw(room, compact, &self.heat).into_any_element(),
            m => {
                let failed = hand.failed().map(|w| look::alert(Tone::Bad, w, None).mt(T::S_2).w_full());
                let e = simple(&m, &hand);
                if failed.is_none() { return div().w_full().flex().flex_col().map(|d| if matches!(m, Model::Icon(_)) { d.items_start() } else { d }).child(e).into_any_element(); }
                div().w_full().flex().flex_col().items_start().child(e).children(failed).into_any_element()
            }
        }
    }

    /// The pointer is here over the chart's drawing (None: nowhere): what it
    /// hits there is said over it.
    fn point(&mut self, p: Option<(f32, f32)>, cx: &mut Context<Self>) {
        self.over = p;
        let hit = p.and_then(|(x, y)| self.plot.as_ref()?.pick(x, y));
        if let Some(t) = &self.tip { t.update(cx, |t, cx| t.set(hit, p.unwrap_or_default(), cx)); }
    }

    /// A chart: its legend, and the drawing kept while nothing changes. What
    /// is under the pointer is `Tip`'s, over it (`Seat`).
    fn draw_chart(&mut self, c: &Rc<Chart>, room: f32, ground: Hsla, cx: &mut Context<Self>) -> AnyElement {
        let w = room.floor();
        let col = div().w_full().flex().flex_col().gap(T::S_2);
        if c.is_empty() {
            if self.over.is_some() { let me = cx.weak_entity(); cx.defer(move |cx| { me.update(cx, |me, cx| me.point(None, cx)).ok(); }); }
            return col.child(div().w_full().h(px(c.high(w))).flex().items_center().justify_center().child(look::none(c.empty.clone()))).into_any_element();
        }
        let plot = match &self.plot {
            Some(p) if p.w == w => p.clone(),
            _ => {
                let p = Rc::new(c.plot(w, ground));
                self.plot = Some(p.clone());
                // Another drawing under a resting pointer: what it hits now.
                if self.over.is_some() { let me = cx.weak_entity(); cx.defer(move |cx| { me.update(cx, |me, cx| me.point(me.over, cx)).ok(); }); }
                p
            }
        };
        let at = self.plot_at.clone();
        let drawn = div().id("plot").relative().w(px(w)).h(px(plot.h)).child(chart::plot::lines(&plot, at))
            .on_mouse_move(cx.listener(|me, e: &MouseMoveEvent, _, cx| {
                let b = me.plot_at.get();
                let p = (f32::from(e.position.x - b.left()), f32::from(e.position.y - b.top()));
                if me.over != Some(p) { me.point(Some(p), cx); }
            }))
            .on_hover(cx.listener(|me, on: &bool, _, cx| if !on { me.point(None, cx); }));
        let legend = chart::legend::legend(c.entries());
        if c.legend == "bottom" { col.child(drawn).children(legend) } else { col.children(legend).child(drawn) }.into_any_element()
    }

    pub fn sort(&mut self, by: &str, order: &str, cx: &mut Context<Self>) {
        if let Model::Table(t) = &self.model { t.sort_by(&mut self.table, by, order); self.changed(cx); }
    }
    pub fn filter(&mut self, q: String, cx: &mut Context<Self>) { table::Table::filter_by(&mut self.table, q); self.changed(cx); }
    /// The table's rows as shown, as a file.
    pub fn export(&self, json: bool) -> Option<String> { match &self.model { Model::Table(t) => Some(t.export(&self.table, self.hand.base, json)), _ => None } }

    /// The chart's drawing as a file of its own.
    pub fn chart_svg(&self) -> Option<String> {
        let Model::Chart(c) = &self.model else { return None };
        let plot = self.plot.clone().unwrap_or_else(|| Rc::new(c.plot(if self.room > 1. { self.room.floor() } else { 560. }, look::ground(self.hand.place))));
        Some(crate::draw::to_svg(&plot.marks, plot.w, plot.h, T::bg1()))
    }
    /// A download was handed over.
    pub fn say_saved(&mut self, cx: &mut Context<Self>) {
        if !matches!(self.model, Model::Download(_)) { return; }
        self.saved = Some(cx.spawn(async move |me, cx| {
            cx.background_executor().timer(std::time::Duration::from_secs(2)).await;
            me.update(cx, |me, cx| { me.saved = None; me.changed(cx); }).ok();
        }));
        self.changed(cx);
    }

    pub(crate) fn host(&self) -> Rc<dyn Host> { self.host.clone() }
    /// What lies over it, a view of its own: a chart's tip, a stroke under the pen.
    fn over(&self) -> Option<AnyView> {
        self.tip.clone().map(AnyView::from).or_else(|| Some(self.field.as_ref()?.cap.as_ref()?.pad.as_ref()?.live()))
    }
    /// The width it is drawn for.
    pub(crate) fn room(&self) -> f32 { self.room }

    /// It stands at `b` now: the host brings that into view.
    fn brought(&mut self, at: Bounds<Pixels>, cx: &mut Context<Self>) {
        self.bring = false;
        let host = self.host.clone();
        cx.defer(move |cx| host.act(crate::host::Action { what: crate::host::Do::Focus { at }, press: true, done: Box::new(|_, _| {}) }, cx));
    }

    pub fn set_seen(&mut self, on: bool, cx: &mut Context<Self>) {
        if self.seen == on { return; }
        self.seen = on;
        if matches!(self.model, Model::Countdown(_)) { self.tick = None; cx.notify(); }
        // A player's place is asked again once it is drawn (`in_view`).
        if on && self.sound.is_some() { cx.notify(); }
        // The camera runs only while it is seen.
        if !on && self.kind == Kind::Camera { self.camera_hidden(cx); }
    }

    /// A countdown's own second (or minute), while it runs and is seen.
    fn ticks(&mut self, cx: &mut Context<Self>) {
        let Model::Countdown(c) = &self.model else { return };
        let to = c.to.unwrap_or(0);
        let Some(wait) = c.next(c.now()).filter(|_| self.seen) else { self.tick = None; return };
        if self.tick.as_ref().is_some_and(|t| t.0 == to) { return; }
        self.tick = Some((to, cx.spawn(async move |me, cx| {
            cx.background_executor().timer(wait).await;
            me.update(cx, |me, cx| { me.tick = None; me.changed(cx); }).ok();
        })));
    }
}

impl Render for Leaf {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered(counted(self.kind));
        self.ticks(cx);
        self.framed(window, cx)
    }
}

/// A component in its place: measured there, then drawn cached at that size.
pub struct Seat { pub leaf: Entity<Leaf>, pub fit: Fit, pub base: f32 }
impl IntoElement for Seat { type Element = Self; fn into_element(self) -> Self { self } }
impl Element for Seat {
    type RequestLayoutState = AnyElement;
    type PrepaintState = ();
    fn id(&self) -> Option<ElementId> { None }
    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> { None }
    fn request_layout(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, window: &mut Window, cx: &mut App) -> (LayoutId, AnyElement) {
        let s = self.leaf.update(cx, |l, cx| l.size_for(self.fit, self.base, window, cx));
        let part = AnyView::from(self.leaf.clone()).cached(StyleRefinement::default().w(s.width).h(s.height).flex_none());
        let mut e = match self.leaf.read(cx).over() {
            Some(over) => div().relative().w(s.width).h(s.height).flex_none().child(part).child(over.cached(StyleRefinement::default().absolute().top_0().left_0().w(s.width).h(s.height))).into_any_element(),
            None => part.into_any_element(),
        };
        (e.request_layout(window, cx), e)
    }
    fn prepaint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, b: Bounds<Pixels>, e: &mut AnyElement, window: &mut Window, cx: &mut App) {
        self.leaf.read(cx).at.set(b);
        if self.leaf.read(cx).bring { self.leaf.update(cx, |l, cx| l.brought(b, cx)); }
        if self.leaf.read(cx).sound.is_some() && b.intersects(&window.content_mask().bounds) { self.leaf.update(cx, |l, cx| l.in_view(cx)); }
        e.prepaint(window, cx);
    }
    fn paint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, _: Bounds<Pixels>, e: &mut AnyElement, _: &mut (), window: &mut Window, cx: &mut App) { e.paint(window, cx); }
}

