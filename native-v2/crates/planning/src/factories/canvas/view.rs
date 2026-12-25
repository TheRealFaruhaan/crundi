//! The canvas's frame: what the pointer, the wheel and the keys do, where the person looks, and the views it places
//! there. It works the scene out again when the factory or its words changed (`sync`), and hands each view only the
//! part that did.

use super::bar::{Bar, Shown};
use super::content::{Connect, Content, Ground, Hand, InHand, Over, Stage};
use super::draw::{Measured, Ruler};
use super::edit::{self, Edit, Pick, SNAP};
use super::map::{self, OnShow, Picture};
use super::marks::Mark;
use super::say::{self, Live, Say};
use super::scene::{self, Hit, Scene, SceneIn};
use super::sizes as z;
use super::{Mode, Source};
use crate::util;
use super::rendered;
use crundi_core::flow::model::{canvas as place, CanvasIn, Line, Rect};
use crundi_core::flow::route::{simplify, smooth_step, Handle, Side, P};
use crundi_core::flow::tree;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;
use std::sync::Arc;
use std::time::{Duration, Instant};

actions!(factory_canvas, [NextStep, PrevStep]);
const CONTEXT: &str = "FactoryCanvas";

/// Tab walks the steps: bound in the canvas's own, deeper context, so it wins over the window's "focus next".
fn bind(cx: &mut App) {
    struct Bound;
    impl Global for Bound {}
    if cx.has_global::<Bound>() { return; }
    cx.set_global(Bound);
    cx.bind_keys([KeyBinding::new("tab", NextStep, Some(CONTEXT)), KeyBinding::new("shift-tab", PrevStep, Some(CONTEXT))]);
}

/// How far past the view the drawing is recorded: a quarter of the view, at most 200. None but the ground's own step
/// while pans follow close on each other: a sweep leaves any margin within a few frames.
const MARGIN_MAX: f32 = 200.0;
const MARGIN_FAST: f32 = z::DOTS + 1.0;
const PAN_FAST: Duration = Duration::from_millis(20);
const PAN_SETTLE: Duration = Duration::from_millis(150);
/// More steps than this are worked out off the UI thread, the drawing before staying until then.
const BIG: usize = 60;
/// More than this, and a dragged step's lines run plainly until it is let go.
const DRAG_WHOLE: usize = 120;
/// How far a press moves before it is a drag.
const DRAG_AT: f32 = 3.0;

/// What the person did that is for whoever placed the canvas.
#[derive(Clone, Debug, PartialEq)]
pub enum CanvasEvent {
    /// A step or a connection was chosen, or nothing (its panel opens).
    Picked(Option<Pick>),
    /// A still press on the empty ground, also with nothing chosen before it.
    Ground,
    /// A step was pressed twice: in a run, its person's transcript.
    Open(String),
    /// A sentence that says why something was not done, or what else was (toasted here too).
    Said(String),
}
impl EventEmitter<CanvasEvent> for CanvasView {}

/// What the pointer holds.
enum Grab {
    /// The ground: it pans. `press`: what it was pressed on, chosen if it never moved.
    Pan { from: Point<Pixels>, pan: (f32, f32), press: Option<Hit>, moved: bool },
    Step { id: String, from: Point<Pixels>, rect: Rect, at: P, by: P, moved: bool },
    Line { from: Point<Pixels>, node: String, handle: String, start: P, moved: bool },
    Press { hit: Hit, from: Point<Pixels> },
    /// The map: the view goes as far as the pointer does on it.
    Map { from: Point<Pixels>, pan: (f32, f32), moved: bool },
}

/// Someone at work, or a clock: what `marks.rs` draws on a card.
struct Busy { key: String, rect: Rect, closed: bool, moving: bool, since: Option<i64> }

pub struct CanvasView {
    pub(super) source: Entity<Source>,
    pub(super) mode: Mode,
    pub(super) stage: Entity<Stage>,
    content: Entity<Content>,
    over: Entity<Over>,
    hand: Entity<InHand>,
    ground: Entity<Ground>,
    bar: Entity<Bar>,
    picture: Entity<Picture>,
    on_show: Entity<OnShow>,
    focus: FocusHandle,

    says: HashMap<String, Rc<Say>>,
    says_of: Option<(Arc<Value>, Arc<Value>)>,
    ruler: Ruler,
    /// The factory whose folds are kept on this PC ("": only here), and its watcher.
    folds: String,
    folds_sub: Option<Subscription>,
    closed: HashSet<String>,
    made: Option<(Arc<Value>, SceneIn)>,
    seq: u64,
    build: Option<Task<()>>,

    busy: Vec<Busy>,
    marks: HashMap<String, Mark>,
    follow: bool,
    active: Vec<String>,
    /// Who was at work when it last followed.
    followed: Option<Vec<String>>,

    grab: Option<Grab>,
    /// Never moved by hand: it fits itself again when its size or its factory changes.
    auto: bool,
    /// The canvas has been fitted once.
    placed: bool,
    /// Tidied, its scene still on its way: it is fitted when it comes.
    refit: bool,
    glide: Option<Task<()>>,
    fast: bool,
    last: Option<(f32, f32, f32)>,
    last_at: Option<Instant>,
    settle: Option<Task<()>>,
    _subs: Vec<Subscription>,
}

impl CanvasView {
    pub fn new(source: Entity<Source>, mode: Mode, cx: &mut Context<Self>) -> Self {
        bind(cx);
        let stage = cx.new(|_| Stage::new(mode));
        let me = cx.entity().downgrade();
        // (`sync` tells other views, never this one's own observer again.)
        let subs = vec![cx.observe(&source, |v, _, cx| v.sync(cx))];
        let mut v = CanvasView {
            source, mode,
            content: cx.new(|_| Content::new(stage.clone())), over: cx.new(|_| Over::new(stage.clone())), hand: cx.new(|_| InHand::new(stage.clone())), ground: cx.new(|_| Ground),
            bar: cx.new(|_| Bar::new(mode, me)), picture: cx.new(|_| Picture::new(stage.clone())), on_show: cx.new(|_| OnShow::new(stage.clone())), stage,
            focus: cx.focus_handle().tab_stop(true), says: HashMap::new(), says_of: None, ruler: Ruler::default(), folds: String::new(), folds_sub: None, closed: HashSet::new(), made: None, seq: 0, build: None,
            busy: vec![], marks: HashMap::new(), follow: mode == Mode::Panel, active: vec![], followed: None, grab: None, auto: true, placed: false, refit: false, glide: None, fast: false, last: None, last_at: None, settle: None, _subs: subs,
        };
        v.sync(cx);
        v
    }

    /// Keep which departments are closed on this PC, under the factory's id (the web's crundi.factoryFlow.closed:<id>).
    pub fn keep_folds(&mut self, factory: &str, cx: &mut Context<Self>) {
        if self.folds == factory { return; }
        self.folds = factory.to_string();
        self.folds_sub = (!factory.is_empty()).then(|| {
            let folds = super::super::store::handles(cx).folds;
            cx.observe(&folds, |v, _, cx| v.read_folds(cx))
        });
        self.read_folds(cx);
    }
    fn read_folds(&mut self, cx: &mut Context<Self>) {
        if self.folds.is_empty() { return; }
        let (folds, key) = (super::super::store::handles(cx).folds, self.folds.clone());
        // (Not from inside its own update: `set_closed` tells its watchers after it.)
        let now: HashSet<String> = folds.update(cx, |f, _| f.closed(&key).iter().cloned().collect());
        if now != self.closed { self.closed = now; self.sync(cx); }
    }

    // ─── What is drawn ───

    /// The factory, its checks or the run changed: what is said, what is where, who is at work.
    pub fn sync(&mut self, cx: &mut Context<Self>) {
        let (factory, validation, live) = {
            let s = self.source.read(cx);
            let Some(f) = s.factory.clone() else { self.clear(cx); return };
            let live = match self.mode {
                Mode::Edit => Live::default(),
                Mode::Dry => say::of_dry(&f, &s.holders, &s.taken),
                Mode::Run | Mode::Panel => s.run.as_ref().map(|r| say::of_run(&f, r, s.live, &s.times, *chrono::Local::now().offset())).unwrap_or_default(),
            };
            (f, s.validation.clone(), live)
        };
        let mut says_as_before = true;
        if !self.says_of.as_ref().is_some_and(|(f, v)| Arc::ptr_eq(f, &factory) && Arc::ptr_eq(v, &validation)) {
            let says = scene::says(&factory, &validation);
            says_as_before = says == self.says;
            self.says = says;
            self.says_of = Some((factory.clone(), validation.clone()));
        }
        let sizes = scene::sizes(&factory, &self.says, &live, &mut Measured { ruler: &mut self.ruler, cx });
        let input = SceneIn { closed: self.closed.clone(), validation: (*validation).clone(), tokens: vec![], sizes };
        if self.made.as_ref().is_some_and(|(f, i)| *i == input && (Arc::ptr_eq(f, &factory) || (says_as_before && scene::drawn_alike(f, &factory)))) {
            // (Words that no card shows: the drawing stays, and goes with the factory as it is now.)
            if let Some(m) = &mut self.made { m.0 = factory; }
            // (Its scene may still be on its way: then it takes the news of then with it.)
            if self.build.is_none() { self.take_live(live, cx); }
            return;
        }
        self.made = Some((factory.clone(), input.clone()));
        self.seq += 1;
        let says = self.says.clone();
        if tree::nodes(&factory).len() <= BIG {
            self.build = None;
            let scene = Scene::make(factory, &input, &says);
            self.take_scene(scene, live, cx);
            return;
        }
        let seq = self.seq;
        self.build = Some(cx.spawn(async move |me, cx| {
            let (f, i) = (factory.clone(), input.canvas_in());
            let c = cx.background_executor().spawn(async move { place(&f, &i) }).await;
            let _ = me.update(cx, |v, cx| {
                if v.seq != seq { return; }
                v.build = None;
                let scene = Scene::of(factory, c, &says, &input.validation);
                v.take_scene(scene, live, cx);
                // What the run said meanwhile.
                v.sync(cx);
            });
        }));
    }

    fn clear(&mut self, cx: &mut Context<Self>) {
        self.made = None;
        self.says_of = None;
        self.build = None;
        self.seq += 1;
        self.busy.clear();
        self.marks.clear();
        (self.placed, self.auto, self.refit) = (false, true, false);
        self.stage.update(cx, |s, _| { s.scene = None; s.live = Rc::default(); s.hand = Hand::None; s.lifted = None; s.tip = None; });
        self.tell_drawn(cx);
        cx.notify();
    }

    fn take_scene(&mut self, scene: Scene, live: Live, cx: &mut Context<Self>) {
        let scene = Rc::new(scene);
        let (was, sel, ring) = { let s = self.stage.read(cx); (s.scene.clone(), s.sel.clone(), s.ring.clone()) };
        // A step that was seen and went into a closed department: the department stands for it.
        let stands = |i: &String| if was.as_ref().is_some_and(|w| w.card(i).is_some()) && scene.card(i).is_none() { scene.hidden_by.get(i).unwrap_or(i).clone() } else { i.clone() };
        // (What went with an undo or a delete is not chosen any more.)
        let sel = sel.and_then(|p| match p { Pick::Node(i) => scene.rect(&i).map(|_| Pick::Node(stands(&i))), Pick::Edge(i) => scene.line(&i).map(|_| Pick::Edge(i)) });
        let ring = ring.filter(|i| scene.rect(i).is_some()).map(|i| stands(&i));
        // What is in hand goes on from where it stands now. A step dropped before this scene came is not in hand.
        let mut held = None;
        let gone = match &mut self.grab {
            Some(Grab::Step { id, rect, at, by, moved, .. }) => match scene.rect(id) {
                Some(r) => {
                    *rect = r;
                    if let Some((x, y)) = tree::node(&scene.factory, id).map(tree::position) { *at = crundi_core::flow::route::p(x, y); }
                    if *moved { held = Some((id.clone(), r, *by)); }
                    false
                }
                None => true,
            },
            _ => false,
        };
        if gone { self.grab = None; }
        let line = match &self.grab { Some(Grab::Line { node, handle, moved: true, .. }) => Some((node.clone(), handle.clone())), _ => None };
        self.stage.update(cx, |s, _| {
            s.ring = ring;
            (s.hot, s.tip) = (None, None);
            s.lifted = held.as_ref().map(|h| h.0.clone());
            if line.is_none() { s.hand = Hand::None; }
            s.scene = Some(scene);
        });
        self.select(sel, cx);
        if let Some((id, r, by)) = held { self.carry(&id, &r, by, cx); }
        if let Some((node, handle)) = line { self.begin_connect(&node, &handle, cx); }
        self.set_live(live, cx);
        self.tell_drawn(cx);
        // The editor's view stays where it is while the factory changes under it; a run's shows all of it.
        if !self.placed || (self.auto && !self.mode.edits()) { self.fit(false, cx); } else if std::mem::take(&mut self.refit) { self.fit(true, cx); }
        self.follow_on(cx);
        cx.notify();
    }

    /// The run's news on a scene that stays: only the views whose words changed are told.
    fn take_live(&mut self, live: Live, cx: &mut Context<Self>) {
        let (was, was_past) = { let s = self.stage.read(cx); (s.live.clone(), s.past) };
        let had_out = self.bar.read(cx).has_out();
        self.set_live(live, cx);
        // Out now came or went: the room it leaves is another.
        if self.auto && self.placed && had_out != self.bar.read(cx).has_out() { self.fit(true, cx); }
        let now = self.stage.read(cx).live.clone();
        if !was.draws_as(&now) || was_past != self.stage.read(cx).past {
            self.content.update(cx, |_, cx| cx.notify());
            let dots = |l: &Live| l.cards.iter().map(|(k, c)| (k.clone(), c.dot)).collect::<HashMap<_, _>>();
            if dots(&was) != dots(&now) { self.picture.update(cx, |_, cx| cx.notify()); }
            if matches!(self.stage.read(cx).sel, Some(Pick::Edge(_))) { self.over.update(cx, |_, cx| cx.notify()); }
        }
        self.follow_on(cx);
    }

    fn set_live(&mut self, mut live: Live, cx: &mut Context<Self>) {
        let Some(scene) = self.stage.read(cx).scene.clone() else { return };
        if self.mode == Mode::Dry { say::dry_closed(&mut live, &self.source.read(cx).holders, &scene.hidden_by); }
        let past = self.mode.runs() && !self.source.read(cx).live;
        let busy: Vec<Busy> = if !self.mode.runs() { vec![] } else {
            let cards = scene.cards.iter().map(|c| (c.at.id.clone(), c.at.rect, false));
            let boxes = scene.frames.iter().filter(|f| f.at.closed).map(|f| (say::closed_key(&f.at.id), f.at.rect, true));
            cards.chain(boxes).filter_map(|(key, rect, closed)| { let l = live.cards.get(&key)?; ((l.at_work() && !past) || l.since.is_some()).then(|| Busy { rect, closed, moving: l.at_work() && !past, since: l.since, key }) }).collect()
        };
        let same = busy.len() == self.busy.len() && busy.iter().zip(&self.busy).all(|(a, b)| a.key == b.key && a.rect == b.rect && a.moving == b.moving && a.since == b.since);
        if !same { self.busy = busy; cx.notify(); }
        self.active = live.active.clone();
        self.stage.update(cx, |s, _| { s.live = Rc::new(live); s.past = past; });
        self.tell_bar(cx);
    }

    /// What is drawn is new, or lies elsewhere.
    fn tell_drawn(&self, cx: &mut Context<Self>) {
        self.content.update(cx, |_, cx| cx.notify());
        self.over.update(cx, |_, cx| cx.notify());
        self.picture.update(cx, |_, cx| cx.notify());
        self.on_show.update(cx, |_, cx| cx.notify());
    }
    fn tell_bar(&self, cx: &mut Context<Self>) {
        let s = self.stage.read(cx);
        let (out, returns, still) = Bar::rows(&s.live);
        let shown = Shown { percent: (s.zoom * 100.0).round() as i32, wide: s.size.0 >= z::NARROW, follow: self.follow, out, returns, still };
        self.bar.update(cx, |b, cx| b.show(shown, cx));
    }

    // ─── Where the person looks ───

    /// Look from here at this zoom.
    fn look(&mut self, zoom: f32, pan: (f32, f32), cx: &mut Context<Self>) {
        let zoom = zoom.clamp(z::ZOOM_MIN, z::ZOOM_MAX);
        let (was, was_pan) = { let s = self.stage.read(cx); (s.zoom, s.pan) };
        if was == zoom && was_pan == pan { return; }
        self.stage.update(cx, |s, _| { s.zoom = zoom; s.pan = pan; });
        self.on_show.update(cx, |_, cx| cx.notify());
        if was != zoom {
            self.content.update(cx, |_, cx| cx.notify());
            self.over.update(cx, |_, cx| cx.notify());
            self.hand.update(cx, |_, cx| cx.notify());
            self.tell_bar(cx);
        }
        cx.notify();
    }

    /// Moved by hand: it stays where it is put.
    fn by_hand(&mut self, cx: &mut Context<Self>) {
        self.auto = false;
        self.glide = None;
        if self.follow { self.set_follow(false, cx); }
    }

    pub fn pan_by(&mut self, dx: f32, dy: f32, cx: &mut Context<Self>) {
        self.by_hand(cx);
        let (zoom, pan) = { let s = self.stage.read(cx); (s.zoom, s.pan) };
        self.look(zoom, (pan.0 + dx, pan.1 + dy), cx);
    }
    /// Zoom by a factor about a place on the canvas.
    pub fn zoom_at(&mut self, by: f32, x: f32, y: f32, cx: &mut Context<Self>) {
        self.by_hand(cx);
        let (zoom, pan) = { let s = self.stage.read(cx); (s.zoom, s.pan) };
        let to = (zoom * by).clamp(z::ZOOM_MIN, z::ZOOM_MAX);
        let k = to / zoom;
        self.look(to, (x - (x - pan.0) * k, y - (y - pan.1) * k), cx);
    }
    /// The strip's buttons and the keys: about the middle, in 150 ms.
    pub fn zoom_by(&mut self, by: f32, cx: &mut Context<Self>) {
        self.by_hand(cx);
        let s = self.stage.read(cx);
        let (x, y) = (s.size.0 / 2.0, s.size.1 / 2.0);
        let to = (s.zoom * by).clamp(z::ZOOM_MIN, z::ZOOM_MAX);
        let k = to / s.zoom;
        let pan = (x - (x - s.pan.0) * k, y - (y - s.pan.1) * k);
        self.glide_to(to, pan, 150, cx);
    }

    /// The whole factory in view, clear of what stands over it (canvas.jsx fitOptions).
    pub fn fit(&mut self, glide: bool, cx: &mut Context<Self>) {
        let s = self.stage.read(cx);
        let Some(scene) = s.scene.clone() else { return };
        let (w_, h) = s.size;
        if w_ < 1.0 || h < 1.0 { return; }
        let pads = if w_ >= z::NARROW { [z::FIT_Y, z::FIT_SIDE, if self.mode.runs() && self.bar.read(cx).has_out() { z::FIT_OUT } else { z::FIT_Y }, z::FIT_SIDE] } else { shares(w_, h, z::FIT_SHARE) };
        let (zoom, pan) = framed(&scene.bounds, (w_, h), pads, 1.0);
        self.auto = true;
        self.placed = true;
        if glide { self.glide_to(zoom, pan, 300, cx); } else { self.glide = None; self.look(zoom, pan, cx); }
    }

    fn show_ids(&mut self, ids: &[String], ms: u64, cx: &mut Context<Self>) -> bool {
        let s = self.stage.read(cx);
        let Some(scene) = s.scene.clone() else { return false };
        let Some(b) = ids.iter().filter_map(|i| scene.rect(i)).reduce(scene::join) else { return false };
        let (zoom, pan) = framed(&b, s.size, shares(s.size.0, s.size.1, z::FOLLOW_SHARE), z::FOLLOW_ZOOM);
        self.auto = false;
        self.glide_to(zoom, pan, ms, cx);
        true
    }
    /// To where people are working.
    pub fn go_current(&mut self, cx: &mut Context<Self>) { let ids = self.active.clone(); self.show_ids(&ids, 300, cx); }
    pub fn follows(&self) -> bool { self.follow }
    pub fn set_follow(&mut self, on: bool, cx: &mut Context<Self>) {
        if self.follow == on { return; }
        self.follow = on;
        self.followed = None;
        self.tell_bar(cx);
        self.follow_on(cx);
    }
    /// Once for each change of who is at work.
    fn follow_on(&mut self, cx: &mut Context<Self>) {
        if !self.follow || self.stage.read(cx).size.0 < 1.0 || self.followed.as_ref() == Some(&self.active) { return; }
        self.followed = Some(self.active.clone());
        let ids = self.active.clone();
        if !self.show_ids(&ids, 450, cx) { self.fit(true, cx); }
    }

    /// A step chosen from outside, or from Out now: shown and chosen.
    pub fn show_step(&mut self, id: &str, cx: &mut Context<Self>) {
        if self.stage.read(cx).scene.as_ref().is_none_or(|s| s.rect(id).is_none()) { return; }
        self.select(Some(Pick::Node(id.to_string())), cx);
        self.reveal(id, cx);
    }
    /// A problem's step, chosen and in the middle of the view, near enough to read (the web's pickIssue).
    pub fn go_to(&mut self, id: &str, cx: &mut Context<Self>) {
        let s = self.stage.read(cx);
        let Some(r) = s.scene.as_ref().and_then(|c| c.rect(id)) else { return };
        let (zoom, size) = (s.zoom.max(z::GO_TO_ZOOM), s.size);
        self.select(Some(Pick::Node(id.to_string())), cx);
        self.auto = false;
        self.glide_to(zoom, (size.0 / 2.0 - r.cx() as f32 * zoom, size.1 / 2.0 - (r.y as f32 + z::GO_TO_DOWN) * zoom), 300, cx);
    }
    /// Another mode of the same canvas, where it stands: the editor's Dry run, and back.
    pub fn set_mode(&mut self, mode: Mode, cx: &mut Context<Self>) {
        if self.mode == mode { return; }
        self.let_go(cx);
        (self.mode, self.auto) = (mode, false);
        self.stage.update(cx, |s, _| s.mode = mode);
        self.bar.update(cx, |b, cx| b.set_mode(mode, cx));
        self.sync(cx);
        cx.notify();
    }
    /// Pan as little as brings it into view.
    fn reveal(&mut self, id: &str, cx: &mut Context<Self>) {
        let s = self.stage.read(cx);
        let Some(r) = s.scene.as_ref().and_then(|c| c.rect(id)) else { return };
        let ((x0, y0), (x1, y1)) = (s.screen(crundi_core::flow::route::p(r.x, r.y)), s.screen(crundi_core::flow::route::p(r.r(), r.b())));
        let m = z::FIT_Y;
        let by = |a: f32, b: f32, max: f32| if a < m { m - a } else if b > max - m { (max - m - b).max(m - a) } else { 0.0 };
        let (dx, dy) = (by(x0, x1, s.size.0), by(y0, y1, s.size.1));
        if dx == 0.0 && dy == 0.0 { return; }
        let (zoom, pan) = (s.zoom, (s.pan.0 + dx, s.pan.1 + dy));
        self.auto = false;
        self.glide_to(zoom, pan, 150, cx);
    }

    pub(super) fn map_down(&mut self, at: Point<Pixels>, cx: &mut Context<Self>) {
        if self.grab.is_none() { self.grab = Some(Grab::Map { from: at, pan: self.stage.read(cx).pan, moved: false }); }
    }
    /// The wheel over the map: nearer or farther, the middle staying.
    pub(super) fn map_wheel(&mut self, e: &ScrollEvent, window: &Window, cx: &mut Context<Self>) {
        let (dy, notch, (w_, h)) = (f32::from(e.delta.pixel_delta(window.line_height()).y), 3.0 * f32::from(window.line_height()), self.stage.read(cx).size);
        self.zoom_at((z::MAP_WHEEL * dy / notch).exp2(), w_ / 2.0, h / 2.0, cx);
    }
    /// The map was pressed: that place in the middle.
    fn map_to(&mut self, at: Point<Pixels>, cx: &mut Context<Self>) {
        let s = self.stage.read(cx);
        let Some(scene) = &s.scene else { return };
        let left = f32::from(s.at.x) + s.size.0 - f32::from(z::MAP_IN) - z::MAP_W;
        let q = map::world(&scene.bounds, f32::from(at.x) - left, f32::from(at.y) - f32::from(s.at.y) - f32::from(z::MAP_IN));
        let (zoom, pan) = (s.zoom, (s.size.0 / 2.0 - q.x as f32 * s.zoom, s.size.1 / 2.0 - q.y as f32 * s.zoom));
        self.by_hand(cx);
        self.look(zoom, pan, cx);
    }

    /// There in `ms`: the middle moves straight, the zoom by equal shares. At once where the PC asks for no motion.
    fn glide_to(&mut self, zoom: f32, pan: (f32, f32), ms: u64, cx: &mut Context<Self>) {
        let s = self.stage.read(cx);
        let (z0, p0, (w_, h)) = (s.zoom, s.pan, s.size);
        self.glide = None;
        if z0 == zoom && p0 == pan { return; }
        if cx.reduce_motion() { self.look(zoom, pan, cx); return; }
        let mid = |z: f32, p: (f32, f32)| ((w_ / 2.0 - p.0) / z, (h / 2.0 - p.1) / z);
        let (a, b) = (mid(z0, p0), mid(zoom, pan));
        // (By the clock: a PC that draws slowly takes fewer steps, not a longer way.)
        let from = cx.background_executor().now();
        self.glide = Some(cx.spawn(async move |me, cx| {
            loop {
                cx.background_executor().timer(Duration::from_millis(16)).await;
                let t = ((cx.background_executor().now() - from).as_secs_f32() * 1000.0 / ms.max(1) as f32).min(1.0);
                let over = t >= 1.0;
                let t = t * t * (3.0 - 2.0 * t);
                let go = me.update(cx, |v, cx| {
                    let zt = z0 * (zoom / z0).powf(t);
                    let (x, y) = (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t);
                    if over { v.look(zoom, pan, cx); } else { v.look(zt, (w_ / 2.0 - x * zt, h / 2.0 - y * zt), cx); }
                });
                if over || go.is_err() { return; }
            }
        }));
    }

    fn measured(&mut self, b: Bounds<Pixels>, cx: &mut Context<Self>) {
        let size = (f32::from(b.size.width), f32::from(b.size.height));
        let was = self.stage.update(cx, |s, _| { let was = s.size; s.at = b.origin; s.size = size; was });
        if was == size { return; }
        self.on_show.update(cx, |_, cx| cx.notify());
        self.tell_bar(cx);
        if self.auto { self.fit(false, cx); }
        // (What it follows is looked at again from the new size.)
        self.followed = None;
        self.follow_on(cx);
        cx.notify();
    }

    // ─── What is chosen ───

    pub fn selected(&self, cx: &App) -> Option<Pick> { self.stage.read(cx).sel.clone() }
    pub fn select(&mut self, p: Option<Pick>, cx: &mut Context<Self>) {
        if self.stage.read(cx).sel == p { return; }
        self.stage.update(cx, |s, _| s.sel = p.clone());
        self.over.update(cx, |_, cx| cx.notify());
        cx.emit(CanvasEvent::Picked(p));
    }
    fn set_ring(&mut self, id: Option<String>, cx: &mut Context<Self>) {
        if self.stage.read(cx).ring == id { return; }
        self.stage.update(cx, |s, _| s.ring = id);
        self.over.update(cx, |_, cx| cx.notify());
    }
    fn set_hot(&mut self, h: Option<Hit>, cx: &mut Context<Self>) {
        if self.stage.read(cx).hot == h { return; }
        self.stage.update(cx, |s, _| s.hot = h);
        self.over.update(cx, |_, cx| cx.notify());
    }

    fn panning(&mut self, on: bool, cx: &mut Context<Self>) {
        if self.stage.read(cx).panning == on { return; }
        self.stage.update(cx, |s, _| s.panning = on);
        self.over.update(cx, |_, cx| cx.notify());
    }

    pub(super) fn hit(&self, at: Point<Pixels>, cx: &App) -> Hit {
        let s = self.stage.read(cx);
        let Some(scene) = &s.scene else { return Hit::Ground };
        scene.hit(s.world(f32::from(at.x - s.at.x), f32::from(at.y - s.at.y)), s.zoom, self.mode.edits(), &s.noted())
    }
    /// The pointer is here with nothing in hand: what it is on, and that thing's words.
    fn point_at(&mut self, at: Point<Pixels>, cx: &mut Context<Self>) {
        let h = self.hit(at, cx);
        let tip = {
            let s = self.stage.read(cx);
            let q = s.world(f32::from(at.x - s.at.x), f32::from(at.y - s.at.y));
            let noted = if self.mode.edits() { s.noted() } else { vec![] };
            s.scene.as_ref().and_then(|c| c.tip(q, s.zoom, &h, &s.live, self.mode.edits(), &noted))
        };
        self.set_tip(tip, cx);
        self.set_hot(Some(h), cx);
    }
    fn set_tip(&mut self, t: Option<(Rect, String)>, cx: &mut Context<Self>) {
        if self.stage.read(cx).tip == t { return; }
        self.stage.update(cx, |s, _| s.tip = t);
        self.over.update(cx, |_, cx| cx.notify());
    }

    // ─── Changes ───

    fn said(&mut self, text: String, kind: w::Toast, cx: &mut Context<Self>) {
        if text.is_empty() { return; }
        cx.emit(CanvasEvent::Said(text.clone()));
        cx.defer(move |cx| util::toast(cx, &text, kind));
    }

    /// Do an edit and choose what it made. False: it was not done (and said why).
    pub fn edit(&mut self, e: Edit, cx: &mut Context<Self>) -> bool { self.edit_in(e, None, cx) }
    /// `run`: as `Source::edit` has it.
    fn edit_in(&mut self, e: Edit, run: Option<&str>, cx: &mut Context<Self>) -> bool {
        if !self.mode.edits() { return false; }
        match self.source.update(cx, |s, cx| s.edit(e, run, cx)) {
            Err(why) => { self.said(why, w::Toast::Error, cx); false }
            Ok(done) => {
                // (Its scene is made before the new step is chosen: a choice of what is not there is dropped.)
                self.sync(cx);
                if let Some(p) = done.select { self.select(Some(p), cx); }
                if let Some(t) = done.say { self.said(t.to_string(), w::Toast::Info, cx); }
                true
            }
        }
    }
    /// A step of a kind (`Edit::Add`) at a place in the window (dropped there), or in the middle of the view.
    pub fn add(&mut self, kind: &str, at: Option<Point<Pixels>>, cx: &mut Context<Self>) -> bool {
        let q = { let s = self.stage.read(cx); let (x, y) = at.map_or((s.size.0 / 2.0, s.size.1 / 2.0), |p| (f32::from(p.x - s.at.x), f32::from(p.y - s.at.y))); s.world(x, y) };
        self.auto = false;
        self.edit(Edit::Add { kind: kind.into(), x: q.x, y: q.y }, cx)
    }
    /// The step is inside a closed department.
    fn unseen(&self, id: &str, cx: &App) -> bool {
        !self.closed.is_empty() && self.source.read(cx).factory.as_ref().is_some_and(|f| tree::departments(f).iter().any(|d| d.id != id && self.closed.contains(&d.id) && d.holds(id)))
    }
    pub fn delete(&mut self, p: Pick, cx: &mut Context<Self>) -> bool {
        // (Nothing goes that the person does not see.)
        if matches!(&p, Pick::Node(i) if self.unseen(i, cx)) { return false; }
        let why = self.source.read(cx).factory.as_ref().and_then(|f| edit::cannot_delete(f, &p));
        if let Some(why) = why { self.said(why, w::Toast::Info, cx); return false; }
        let ok = self.edit(match &p { Pick::Node(i) => Edit::DeleteNode(i.clone()), Pick::Edge(i) => Edit::DeleteEdge(i.clone()) }, cx);
        if ok { self.select(None, cx); }
        ok
    }
    pub fn tidy(&mut self, cx: &mut Context<Self>) {
        if !self.mode.edits() { return; }
        self.edit(Edit::Tidy, cx);
        if self.build.is_some() { self.refit = true; } else { self.fit(true, cx); }
    }
    pub fn undo(&mut self, cx: &mut Context<Self>) { if self.mode.edits() { self.source.update(cx, |s, cx| s.undo(cx)); } }
    pub fn redo(&mut self, cx: &mut Context<Self>) { if self.mode.edits() { self.source.update(cx, |s, cx| s.redo(cx)); } }

    pub fn is_closed(&self, id: &str) -> bool { self.closed.contains(id) }
    /// Close or open departments, each by its manager's step.
    pub fn fold(&mut self, ids: &[String], close: bool, cx: &mut Context<Self>) {
        if self.folds.is_empty() {
            for id in ids { if close { self.closed.insert(id.clone()); } else { self.closed.remove(id); } }
        } else {
            let (folds, key) = (super::super::store::handles(cx).folds, self.folds.clone());
            folds.update(cx, |f, cx| for id in ids { f.set_closed(&key, id, close, cx); });
            self.closed = folds.update(cx, |f, _| f.closed(&key).iter().cloned().collect());
        }
        self.sync(cx);
    }
    pub fn fold_all(&mut self, close: bool, cx: &mut Context<Self>) {
        let ids: Vec<String> = match &self.source.read(cx).factory { Some(f) => tree::departments(f).iter().map(|d| d.id.clone()).collect(), None => return };
        self.fold(&ids, close, cx);
    }

    // ─── The pointer ───

    pub(super) fn down(&mut self, e: &MouseDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        window.focus(&self.focus, cx);
        self.set_ring(None, cx);
        // (A glide goes on: a press alone does not stop it, a drag does.)
        let pan = self.stage.read(cx).pan;
        if e.button == MouseButton::Middle { self.grab = Some(Grab::Pan { from: e.position, pan, press: None, moved: false }); return; }
        let h = self.hit(e.position, cx);
        self.set_hot(Some(h.clone()), cx);
        if e.click_count == 2 && let Hit::Node(id) = &h { cx.emit(CanvasEvent::Open(id.clone())); }
        let s = self.stage.read(cx);
        self.grab = Some(match h {
            Hit::Port { node, handle } if self.mode.edits() => {
                let r = s.scene.as_ref().and_then(|c| c.rect(&node)).unwrap_or_default();
                let start = s.scene.as_ref().and_then(|c| c.card(&node)).and_then(|c| c.at.ports.iter().find(|t| t.handle == handle).map(|t| t.at));
                let start = start.unwrap_or_else(|| if handle == "note" { scene::note_port(&r, false) } else { crundi_core::flow::route::p(r.r() + 3.0, r.cy()) });
                Grab::Line { from: e.position, node, handle, start, moved: false }
            }
            Hit::Node(id) if self.mode.edits() => {
                let rect = s.scene.as_ref().and_then(|c| c.rect(&id)).unwrap_or_default();
                let at = s.scene.as_ref().and_then(|c| tree::node(&c.factory, &id).map(tree::position)).unwrap_or((rect.x, rect.y));
                Grab::Step { id, from: e.position, rect, at: crundi_core::flow::route::p(at.0, at.1), by: crundi_core::flow::route::p(0.0, 0.0), moved: false }
            }
            hit @ (Hit::Toggle(_) | Hit::Line(_)) => Grab::Press { hit, from: e.position },
            h => Grab::Pan { from: e.position, pan, press: Some(h), moved: false },
        });
    }

    pub(super) fn moved(&mut self, at: Point<Pixels>, cx: &mut Context<Self>) {
        let Some(mut g) = self.grab.take() else { return };
        let far = |from: Point<Pixels>| far(at, from);
        match &mut g {
            Grab::Press { .. } => {}
            Grab::Map { from, pan, moved } => if *moved || far(*from) {
                self.by_hand(cx);
                let s = self.stage.read(cx);
                if !std::mem::replace(moved, true) { *pan = s.pan; }
                let by = s.zoom * s.scene.as_ref().map_or(0.0, |c| map::per_px(&c.bounds));
                let (zoom, to) = (s.zoom, (pan.0 - f32::from(at.x - from.x) * by, pan.1 - f32::from(at.y - from.y) * by));
                self.look(zoom, to, cx);
            },
            Grab::Pan { from, pan, moved, .. } => if *moved || far(*from) {
                self.by_hand(cx);
                let (zoom, now) = { let s = self.stage.read(cx); (s.zoom, s.pan) };
                // (A glide may have gone on since the press.)
                if !std::mem::replace(moved, true) { *pan = now; self.panning(true, cx); }
                let to = (pan.0 + f32::from(at.x - from.x), pan.1 + f32::from(at.y - from.y));
                self.look(zoom, to, cx);
            },
            Grab::Step { id, from, rect, at: stood, by, moved } => if *moved || far(*from) {
                let first = !std::mem::replace(moved, true);
                if first && self.glide.take().is_some() { *from = at; }
                let zoom = self.stage.read(cx).zoom;
                let to = |v: f64, d: Pixels| edit::snap(v + (f32::from(d) / zoom) as f64) - v;
                let now = crundi_core::flow::route::p(to(stood.x, at.x - from.x), to(stood.y, at.y - from.y));
                if first || now != *by { *by = now; self.carry(id, rect, now, cx); }
                if first {
                    self.stage.update(cx, |s, _| { s.lifted = Some(id.clone()); (s.hot, s.tip) = (None, None); });
                    self.content.update(cx, |_, cx| cx.notify());
                    self.over.update(cx, |_, cx| cx.notify());
                    cx.notify();
                }
            },
            Grab::Line { from, node, handle, start, moved } => if *moved || far(*from) {
                let first = !std::mem::replace(moved, true);
                if first { self.glide = None; self.begin_connect(node, handle, cx); }
                let (node, handle, start) = (node.clone(), handle.clone(), *start);
                self.stage.update(cx, |s, _| {
                    let q = s.world(f32::from(at.x - s.at.x), f32::from(at.y - s.at.y));
                    let over = match (&s.scene, &s.connect) { (Some(scene), Some(c)) => scene.drop_on(q, &c.allowed), _ => None };
                    // Onto a step it may lead to, it runs to that step's way in.
                    let end = over.as_ref().and_then(|i| s.scene.as_ref()?.rect(i)).map_or(q, |r| crundi_core::flow::route::p(r.cx(), r.y - 3.0));
                    let side = match handle.as_str() { "note" => Side::Left, "finish" => Side::Right, _ => Side::Bottom };
                    let (pts, _) = smooth_step(Handle { x: start.x, y: start.y, side }, Handle { x: end.x, y: end.y, side: Side::Top }, 16.0);
                    s.hand = Hand::Line { points: simplify(&pts), note: handle == "note" };
                    if let Some(c) = &mut s.connect && c.from == node { c.over = over; }
                });
                self.hand.update(cx, |_, cx| cx.notify());
                if first { cx.notify(); }
            },
        }
        self.grab = Some(g);
    }

    fn begin_connect(&mut self, node: &str, handle: &str, cx: &mut Context<Self>) {
        let s = self.source.read(cx);
        let allowed = s.factory.as_ref().map(|f| edit::targets(f, node, handle, s.onward)).unwrap_or_default();
        self.stage.update(cx, |s, _| { s.connect = Some(Connect { from: node.into(), handle: handle.into(), allowed, over: None }); (s.hot, s.tip) = (None, None); });
        self.content.update(cx, |_, cx| cx.notify());
        self.over.update(cx, |_, cx| cx.notify());
    }

    /// The step in hand, `by` from where it stood, with its lines as they would run there.
    fn carry(&mut self, id: &str, rect: &Rect, by: P, cx: &mut Context<Self>) {
        let Some(scene) = self.stage.read(cx).scene.clone() else { return };
        let hid = |x: &str| scene.hidden_by.get(x).is_some_and(|b| b == id);
        let lines: Vec<Line> = if scene.cards.len() <= DRAG_WHOLE && let Some((f, i)) = &self.made {
            place(f, &CanvasIn { drag: Some((id.to_string(), by.x, by.y)), draft: Some(scene.routes.clone()), ..i.canvas_in() }).lines.into_iter().filter(|l| l.source == id || l.target == id || hid(&l.source) || hid(&l.target)).collect()
        } else {
            scene.lines.iter().filter(|l| l.source == id || l.target == id).filter_map(|l| {
                let (a, b) = (*l.points.first()?, *l.points.last()?);
                let mv = |q: P, on: bool| if on { crundi_core::flow::route::p(q.x + by.x, q.y + by.y) } else { q };
                let (a, b) = (mv(a, l.source == id), mv(b, l.target == id));
                let side = match l.handle.as_str() { "finish" => Side::Right, "note" => Side::Left, _ => Side::Bottom };
                let (pts, mid) = smooth_step(Handle { x: a.x, y: a.y, side }, Handle { x: b.x, y: b.y, side: if l.handle == "note" { Side::Left } else { Side::Top } }, 16.0);
                Some(Line { points: simplify(&pts), words_at: mid, ..l.clone() })
            }).collect()
        };
        let at = crundi_core::flow::route::p(rect.x + by.x, rect.y + by.y);
        self.stage.update(cx, |s, _| s.hand = Hand::Step { id: id.to_string(), at, lines });
        self.hand.update(cx, |_, cx| cx.notify());
    }

    pub(super) fn up(&mut self, at: Point<Pixels>, cx: &mut Context<Self>) {
        let Some(g) = self.grab.take() else { return };
        self.panning(false, cx);
        match g {
            Grab::Map { moved, .. } => if !moved { self.map_to(at, cx); },
            Grab::Press { hit, from } => if !far(at, from) || self.hit(at, cx) == hit {
                match hit { Hit::Toggle(id) => { let close = !self.is_closed(&id); self.fold(&[id], close, cx); } h => self.select(h.pick(), cx) }
            },
            Grab::Pan { press, moved, .. } => if !moved && let Some(h) = press {
                self.select(h.pick(), cx);
                if h == Hit::Ground { cx.emit(CanvasEvent::Ground); }
            },
            Grab::Step { id, at: stood, by, moved, .. } => {
                if !moved { self.select(Some(Pick::Node(id)), cx); return; }
                self.auto = false;
                let went = by != crundi_core::flow::route::p(0.0, 0.0) && self.edit(Edit::Move { id: id.clone(), x: stood.x + by.x, y: stood.y + by.y }, cx);
                if !went { self.let_go(cx); self.select(Some(Pick::Node(id)), cx); }
            }
            Grab::Line { node, handle, moved, .. } => {
                let to = self.stage.read(cx).connect.as_ref().and_then(|c| c.over.clone());
                self.let_go(cx);
                if !moved { self.select(Some(Pick::Node(node)), cx); }
                else if let Some(target) = to { self.auto = false; self.edit(Edit::Connect { source: node, handle, target }, cx); }
            }
        }
    }

    /// Nothing in hand: what was lifted is where it stood. (The editor's, before it reads the factory again.)
    pub fn let_go(&mut self, cx: &mut Context<Self>) {
        self.grab = None;
        self.panning(false, cx);
        self.stage.update(cx, |s, _| { s.hand = Hand::None; s.lifted = None; s.connect = None; });
        self.content.update(cx, |_, cx| cx.notify());
        self.over.update(cx, |_, cx| cx.notify());
        cx.notify();
    }

    fn wheel(&mut self, e: &ScrollEvent, window: &mut Window, cx: &mut Context<Self>) {
        let d = e.delta.pixel_delta(window.line_height());
        let (dx, dy) = (f32::from(d.x), f32::from(d.y));
        if e.modifiers.control || e.modifiers.platform {
            let at = self.stage.read(cx).at;
            // (A notch, three lines, is about one press of the strip's button.)
            self.zoom_at(z::ZOOM_BY.powf(dy / (3.0 * f32::from(window.line_height()))), f32::from(e.position.x - at.x), f32::from(e.position.y - at.y), cx);
        } else if e.modifiers.shift && dx == 0.0 { self.pan_by(dy, 0.0, cx); } else { self.pan_by(dx, dy, cx); }
    }

    // ─── The keys ───

    /// Tab: to the next step, as they are read. False: it was the last.
    fn walk(&mut self, back: bool, cx: &mut Context<Self>) -> bool {
        let s = self.stage.read(cx);
        let Some(scene) = &s.scene else { return false };
        let all = scene.walk();
        let from = s.ring.clone().or_else(|| match &s.sel { Some(Pick::Node(i)) => Some(i.clone()), _ => None });
        let i = from.and_then(|r| all.iter().position(|x| *x == r));
        let next = match (i, back) { (None, false) => 0, (None, true) => all.len().wrapping_sub(1), (Some(i), false) => i + 1, (Some(i), true) => i.wrapping_sub(1) };
        let Some(id) = all.get(next).cloned() else { self.set_ring(None, cx); return false };
        self.set_ring(Some(id.clone()), cx);
        self.reveal(&id, cx);
        true
    }

    /// The keys are on the canvas and nothing is held there: an Esc is first for what stands beside it.
    pub fn takes_esc_last(&self, window: &Window, cx: &App) -> bool { self.focus.is_focused(window) && self.grab.is_none() && self.stage.read(cx).connect.is_none() }
    /// A key pressed on the canvas. False: it is not one of its own.
    pub(super) fn key(&mut self, e: &Keystroke, window: &mut Window, cx: &mut Context<Self>) -> bool {
        let cmd = e.modifiers.control || e.modifiers.platform;
        let edits = self.mode.edits();
        let (sel, ring) = { let s = self.stage.read(cx); (s.sel.clone(), s.ring.clone()) };
        match e.key.as_str() {
            "z" if cmd && edits => if e.modifiers.shift { self.redo(cx) } else { self.undo(cx) },
            "y" if cmd && edits => self.redo(cx),
            _ if cmd || e.modifiers.alt => return false,
            "delete" | "backspace" if edits => match sel { Some(p) => { self.delete(p, cx); } None => return false },
            "enter" | "space" => match ring { Some(id) => self.select(Some(Pick::Node(id)), cx), None => return false },
            "menu" => { self.key_menu(window, cx); }
            "f10" if e.modifiers.shift => { self.key_menu(window, cx); }
            "escape" => {
                if self.grab.is_some() || self.stage.read(cx).connect.is_some() { self.let_go(cx); }
                else if sel.is_some() { self.select(None, cx); }
                else if ring.is_some() { self.set_ring(None, cx); }
                else { return false; }
            }
            k @ ("left" | "right" | "up" | "down") => {
                let (dx, dy) = match k { "left" => (-1.0, 0.0), "right" => (1.0, 0.0), "up" => (0.0, -1.0), _ => (0.0, 1.0) };
                match &sel {
                    Some(Pick::Node(id)) if edits => {
                        let Some((x, y)) = self.source.read(cx).factory.as_ref().and_then(|f| tree::node(f, id).map(tree::position)) else { return false };
                        self.auto = false;
                        self.edit_in(Edit::Move { id: id.clone(), x: x + dx * SNAP, y: y + dy * SNAP }, Some(&format!("move:{id}")), cx);
                    }
                    _ => self.pan_by((-dx * SNAP * 4.0) as f32, (-dy * SNAP * 4.0) as f32, cx),
                }
            }
            _ => return false,
        }
        true
    }

    /// The menu of what is chosen or ringed (else the ground's), by the keyboard.
    fn key_menu(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let s = self.stage.read(cx);
        let hit = match (&s.ring, &s.sel) { (Some(i), _) | (None, Some(Pick::Node(i))) => Hit::Node(i.clone()), (None, Some(Pick::Edge(i))) => Hit::Line(i.clone()), _ => Hit::Ground };
        let at = match (&hit, &s.scene) {
            (Hit::Node(i), Some(c)) => c.rect(i).map(|r| s.screen(crundi_core::flow::route::p(r.x, r.b()))),
            (Hit::Line(i), Some(c)) => c.line(i).map(|l| s.screen(l.words_at)),
            _ => None,
        }.unwrap_or((s.size.0 / 2.0, s.size.1 / 2.0));
        let at = s.at + point(px(at.0), px(at.1));
        self.menu(hit, at, true, window, cx);
    }

    /// What is on it, for the driver and the tests.
    pub fn state(&self, cx: &App) -> Value {
        let s = self.stage.read(cx);
        serde_json::json!({
            "zoom": s.zoom, "x": s.pan.0, "y": s.pan.1, "w": s.size.0, "h": s.size.1, "left": f32::from(s.at.x), "top": f32::from(s.at.y),
            "selected": s.sel.as_ref().map(|p| p.id().to_string()), "ring": s.ring, "follow": self.follow, "active": self.active, "marks": self.marks.len(),
            "cards": s.scene.as_ref().map_or(0, |c| c.cards.len()), "closed": self.closed.iter().cloned().collect::<Vec<_>>(), "lifted": s.lifted, "hand": !matches!(s.hand, Hand::None), "tip": s.tip.as_ref().map(|t| t.1.clone()), "connecting": s.connect.is_some(),
        })
    }
    /// Where a step is in the window: its middle, or one of its ports ("finish", "out", "note"…).
    pub fn place_of(&self, id: &str, port: &str, cx: &App) -> Option<Point<Pixels>> {
        let s = self.stage.read(cx);
        let scene = s.scene.as_ref()?;
        let q = match (port, scene.card(id)) {
            ("", _) => { let r = scene.rect(id)?; crundi_core::flow::route::p(r.cx(), r.cy()) }
            ("note" | "notein", _) => scene::note_port(&scene.rect(id)?, port == "notein"),
            (h, Some(c)) => c.at.ports.iter().find(|t| t.handle == h).map(|t| scene::port_at(h, t.at))?,
            (_, None) => { let r = scene.rect(id)?; crundi_core::flow::route::p(r.r(), r.cy()) }
        };
        let (x, y) = s.screen(q);
        Some(s.at + point(px(x), px(y)))
    }
}

/// The pointer went far enough from where it was pressed to be dragging.
fn far(at: Point<Pixels>, from: Point<Pixels>) -> bool { let d = at - from; f32::from(d.x).abs().max(f32::from(d.y).abs()) >= DRAG_AT }

/// React Flow's share of the view kept clear on each side.
fn shares(w_: f32, h: f32, share: f32) -> [f32; 4] {
    let of = |v: f32| ((v - v / (1.0 + share)) * 0.5).floor();
    [of(h), of(w_), of(h), of(w_)]
}

/// `b` in the middle of the view, as near as its sides (top, right, bottom, left) and `max` allow (React Flow's
/// getViewportForBounds: the middle of the whole view, moved only where a side would be too near).
pub(super) fn framed(b: &Rect, (w_, h): (f32, f32), [top, right, bottom, left]: [f32; 4], max: f32) -> (f32, (f32, f32)) {
    let zoom = ((w_ - left - right) / b.w.max(1.0) as f32).min((h - top - bottom) / b.h.max(1.0) as f32).clamp(z::ZOOM_MIN, max);
    let side = |size: f32, mid: f64, a: f64, b: f64, before: f32, after: f32| {
        let at = size / 2.0 - mid as f32 * zoom;
        let (gap0, gap1) = (a as f32 * zoom + at, size - (b as f32 * zoom + at));
        at - (gap0 - before).min(0.0) + (gap1 - after).min(0.0)
    };
    (zoom, (side(w_, b.cx(), b.x, b.r(), left, right), side(h, b.cy(), b.y, b.b(), top, bottom)))
}

impl Focusable for CanvasView { fn focus_handle(&self, _: &App) -> FocusHandle { self.focus.clone() } }

impl Render for CanvasView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("canvas-frame");
        let (zoom, pan, size_, sheet, has, showing, held) = {
            let s = self.stage.read(cx);
            (s.zoom, s.pan, s.size, s.sheet(), s.scene.is_some(), s.view((0.0, 0.0)), !matches!(s.hand, Hand::None))
        };
        // A pan close on the last one: no margin until they stop, then once more with it.
        let now = (pan.0, pan.1, zoom);
        if self.last != Some(now) {
            let t = Instant::now();
            if self.last.is_some() && self.last_at.is_some_and(|l| t - l < PAN_FAST) {
                self.fast = true;
                self.settle = Some(cx.spawn(async move |me, cx| {
                    cx.background_executor().timer(PAN_SETTLE).await;
                    let _ = me.update(cx, |v, cx| { v.fast = false; v.settle = None; cx.notify(); });
                }));
            }
            self.last_at = Some(t);
            self.last = Some(now);
        }
        let quarter = |v: f32| (v / 4.0).clamp(MARGIN_FAST, MARGIN_MAX);
        let margin = if self.fast { (MARGIN_FAST, MARGIN_FAST) } else { (quarter(size_.0), quarter(size_.1)) };
        self.content.read(cx).margin.set(margin);
        // On whole device pixels: moved by a part of one, a recorded drawing would be made again.
        let sf = window.scale_factor().max(1.0);
        let snap = |v: f32| (v * sf).round() / sf;
        let (left, top) = (snap(pan.0 + sheet.x as f32 * zoom), snap(pan.1 + sheet.y as f32 * zoom));
        let place = || StyleRefinement::default().absolute().left(px(left)).top(px(top)).w(px(sheet.w as f32 * zoom)).h(px(sheet.h as f32 * zoom));
        let full = || StyleRefinement::default().absolute().top_0().left_0().size_full();
        let mut root = div().id("factory-canvas").track_focus(&self.focus).key_context(CONTEXT).relative().size_full().overflow_hidden().bg(T::bg0()).cursor(CursorStyle::OpenHand)
            .wide_clip(size(px(margin.0), px(margin.1)))
            .on_action(cx.listener(|v, _: &NextStep, _, cx| if !v.walk(false, cx) { cx.propagate(); }))
            .on_action(cx.listener(|v, _: &PrevStep, _, cx| if !v.walk(true, cx) { cx.propagate(); }))
            .on_key_down(cx.listener(|v, e: &KeyDownEvent, window, cx| if v.key(&e.keystroke, window, cx) { cx.stop_propagation(); }))
            .on_mouse_down(MouseButton::Left, cx.listener(|v, e, window, cx| v.down(e, window, cx)))
            .on_mouse_down(MouseButton::Middle, cx.listener(|v, e, window, cx| v.down(e, window, cx)))
            .on_mouse_down(MouseButton::Right, cx.listener(|v, e: &MouseDownEvent, window, cx| {
                window.focus(&v.focus, cx);
                let h = v.hit(e.position, cx);
                if let Some(p) = h.pick() { v.select(Some(p), cx); }
                v.menu(h, e.position, false, window, cx);
                cx.stop_propagation();
            }))
            .on_mouse_move(cx.listener(|v, e: &MouseMoveEvent, _, cx| if v.grab.is_none() { v.point_at(e.position, cx); }))
            .on_hover(cx.listener(|v, on: &bool, _, cx| if !*on && v.grab.is_none() { v.set_tip(None, cx); v.set_hot(None, cx); }))
            .on_scroll(cx.listener(|v, e, window, cx| { v.wheel(e, window, cx); cx.stop_propagation(); }))
            .on_pinch(cx.listener(|v, e: &PinchEvent, _, cx| { let at = v.stage.read(cx).at; v.zoom_at(1.0 + e.delta, f32::from(e.position.x - at.x), f32::from(e.position.y - at.y), cx); cx.stop_propagation(); }));
        // Its size; and while something is held, its moves and its release wherever they are.
        let me = cx.entity().downgrade();
        root = root.child(canvas({
            let me = me.clone();
            move |b, _, cx| { let me = me.clone(); if let Some(v) = me.upgrade() { let s = v.read(cx).stage.read(cx); if s.at != b.origin || s.size != (f32::from(b.size.width), f32::from(b.size.height)) { cx.defer(move |cx| { let _ = me.update(cx, |v, cx| v.measured(b, cx)); }); } } }
        }, move |_, _, window, _| {
            let (a, b) = (me.clone(), me);
            window.on_mouse_event(move |e: &MouseMoveEvent, phase, _, cx| if phase == DispatchPhase::Capture {
                let _ = a.update(cx, |v, cx| if v.grab.is_some() {
                    // (Let go where the window could not hear it.)
                    if e.pressed_button.is_none() { v.up(e.position, cx); } else { v.moved(e.position, cx); }
                });
            });
            window.on_mouse_event(move |e: &MouseUpEvent, phase, _, cx| if phase == DispatchPhase::Capture && matches!(e.button, MouseButton::Left | MouseButton::Middle) {
                let _ = b.update(cx, |v, cx| if v.grab.is_some() { v.up(e.position, cx); });
            });
        }).absolute().top_0().left_0().size_full());
        if size_.0 < 1.0 { return root.into_any_element(); }
        // The ground, one step past the view all round, placed within that step.
        let step = z::DOTS;
        let at = |v: f32| px(snap(v.rem_euclid(step)) - step);
        root = root.child(self.ground.clone().cached(StyleRefinement::default().absolute().left(at(pan.0)).top(at(pan.1)).w(px(size_.0 + 2.0 * step)).h(px(size_.1 + 2.0 * step))));
        if has {
            root = root.child(if self.fast {
                let el = self.content.update(cx, |c, cx| c.build(window, cx));
                div().absolute().left(px(left)).top(px(top)).w(px(sheet.w as f32 * zoom)).h(px(sheet.h as f32 * zoom)).child(el).into_any_element()
            } else { self.content.clone().cached(place()).into_any_element() });
            root = root.children(self.marks(&showing, zoom, |r| (left + (r.x - sheet.x) as f32 * zoom, top + (r.y - sheet.y) as f32 * zoom), window, cx));
            root = root.child(self.over.clone().cached(place())).when(held, |d| d.child(self.hand.clone().cached(place())));
        }
        let wide = size_.0 >= z::NARROW && self.mode != Mode::Panel && has;
        root.when(wide, |d| d.child(map::map(&self.picture, &self.on_show, cx.entity().downgrade()))).child(self.bar.clone().cached(full())).into_any_element()
    }
}

impl CanvasView {
    /// The dots and clocks of the people at work in view; the others' are let go, and with them their timers.
    fn marks(&mut self, showing: &Rect, zoom: f32, at: impl Fn(&Rect) -> (f32, f32), window: &mut Window, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let mut out = vec![];
        let mut seen: HashSet<&str> = HashSet::new();
        for b in self.busy.iter().filter(|b| scene::meets(&b.rect, showing)) {
            seen.insert(&b.key);
            let m = self.marks.entry(b.key.clone()).or_insert_with(|| Mark { dot: None, clock: None });
            m.sync(b.moving, b.since, zoom, cx);
            out.extend(m.place(at(&b.rect), &b.rect, b.closed, zoom, window));
        }
        self.marks.retain(|k, _| seen.contains(k.as_str()));
        out
    }
}
