//! What the panel places: the run that is going (its tree or its canvas, the
//! foot, what is over them), or the page with none going. Layout only: each
//! part is a view of its own that hears its own part of the run, so a change
//! draws that part and the rest is replayed.

use super::{close_over, fit, foot::{self, Foot}, head, idle::IdleView, load, open_chat, open_person, pops::RunPop, run_of, sizes as z, Bench, Do, Show};
use super::super::{canvas::{CanvasEvent, CanvasView, Mode, Source}, cards::Cards, list, answers::{arr, s}, run_store::{self, Control, Run}, run_tree::{Extra, RunTree, Tiles, WaitingCard}, seen, start, store, transcript::{Talk, TalkEvent, Who}, Shape};
use crundi_core::flow::live::MonoText;
use crundi_shell::Stores;
use crundi_theme::T;
use crundi_widgets as w;
use crundi_workbench::{HeadInfo, PaneParts};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::rc::Rc;

/// A panel for the workbench: the open project's as it is placed, that project's from then on.
pub(super) fn make(_: &crundi_workbench::PanelId, stores: &Stores, window: &mut Window, cx: &mut App) -> PaneParts {
    let project = stores.projects.read(cx).open.to_lowercase();
    let bench = super::bench(&project, cx);
    // Placed (again): read on its first draw.
    bench.update(cx, |b, _| b.asked = false);
    seen::look(window, cx);
    let view = PanelView::new(&bench, window, cx);
    let (info, of) = (bench.clone(), bench);
    PaneParts {
        // (In a cached view of its own: a change in the pane's head replays it.)
        body: Rc::new(move |_| view.clone().cached(StyleRefinement::default().size_full()).into_any_element()),
        info: Rc::new(move |cx| HeadInfo { title: "Factory".into(), long: String::new(), state: if matches!(info.read(cx).show, Show::Live(_)) { "working" } else { "idle" }.into() }),
        watch: Box::new(move |cx| { let me = cx.entity_id(); head::making(me, &of, cx); vec![cx.observe(&of, |h, _, cx| h.refresh(cx))] }),
    }
}

/// One project's panel: its body, and the area's dialogs over it.
pub(super) struct PanelView {
    bench: Entity<Bench>,
    idle: Entity<IdleView>,
    pub(super) live: Option<Entity<LiveView>>,
    shape: Entity<store::Part<Shape>>,
    dialogs: AnyView,
    _subs: [Subscription; 4],
}

impl PanelView {
    pub(super) fn new(bench: &Entity<Bench>, window: &mut Window, cx: &mut App) -> Entity<PanelView> {
        let (bench, shape, idle) = (bench.clone(), store::handles(cx).shown.panel, IdleView::new(bench, cx));
        let dialogs = start::dialogs(cx);
        let v = cx.new(|cx| PanelView { _subs: [
            cx.observe_in(&bench, window, |v: &mut PanelView, _, window, cx| v.follow(window, cx)),
            cx.observe(&shape, |_, _, cx| cx.notify()),
            cx.observe_window_activation(window, |_, window, cx| looked(window, cx)),
            cx.observe_window_visibility(window, |_, _, window, cx| looked(window, cx)),
        ], bench, idle, live: None, shape, dialogs });
        v.update(cx, |v, cx| v.follow(window, cx));
        v
    }
    /// Its run's views, made once for a run.
    fn follow(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        match run_of(&self.bench, cx) {
            Some(r) => if self.live.as_ref().is_none_or(|l| l.read(cx).run != r) { self.live = Some(LiveView::new(&self.bench, &r, window, cx)); },
            None => self.live = None,
        }
        cx.notify();
    }
}

/// The window came or went: what is due and can be seen now is read.
fn looked(window: &mut Window, cx: &mut App) { seen::look(window, cx); cx.defer(run_store::catch_up); }

impl Render for PanelView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        // Drawn before anyone read it (placed while on show): now, after this frame.
        if !self.bench.read(cx).asked { let b = self.bench.clone(); cx.defer(move |cx| if !b.read(cx).asked { let p = b.read(cx).project.clone(); b.update(cx, |b, _| b.asked = true); load(&p, cx); }); }
        let shape = self.shape.read(cx).get();
        div().relative().flex().flex_col().size_full().min_h_0().bg(T::bg1()).text_color(T::t1())
            .map(|d| match (&self.bench.read(cx).show, &self.live) {
                (Show::Live(_), Some(l)) => d.child(l.clone()),
                (Show::Idle | Show::Failed(_), _) => d.child(self.idle.clone().cached(StyleRefinement::default().size_full())),
                _ => d,
            })
            // (All over, though it draws over the window: a view of no size is not drawn.)
            .when(shape.dialogs, |d| d.child(self.dialogs.clone().cached(StyleRefinement::default().absolute().top_0().left_0().size_full())))
    }
}

/// The canvas of the run, while it is on show.
struct Drawn { source: Entity<Source>, view: Entity<CanvasView>, _sub: Subscription }

pub(in super::super) struct LiveView {
    bench: Entity<Bench>,
    pub(super) run: Entity<Run>,
    pub(super) waiting: Entity<WaitingCard>,
    tiles: Entity<Tiles>,
    pub(super) tree: Entity<RunTree>,
    extra: Entity<Extra>,
    foot: Entity<Foot>,
    pop: Entity<RunPop>,
    over: Option<(Entity<Talk>, Subscription)>,
    canvas: Option<Drawn>,
    /// The card open under the canvas's wait line.
    card: Option<(String, Entity<Cards>)>,
    scroll: ScrollHandle,
    narrow: bool,
    /// What the layout reads of the run, as drawn last: it came (or why not), it has a view, it is live, its wait line.
    was: Frame,
    safety: w::Watch,
    _subs: Vec<Subscription>,
}

#[derive(Clone, Default, PartialEq)]
struct Frame { first: Option<String>, view: bool, live: bool, line: Option<MonoText> }

impl LiveView {
    pub(super) fn new(bench: &Entity<Bench>, run: &Entity<Run>, window: &mut Window, cx: &mut App) -> Entity<LiveView> {
        let (pop, scroll, p) = (RunPop::new(run, cx), ScrollHandle::new(), run.read(cx).parts.clone());
        let (waiting, tiles, tree, extra, foot) = (WaitingCard::new(run, &pop, cx), Tiles::new(run, cx), RunTree::new(run, &scroll, cx), Extra::new(run, cx), Foot::new(run, &pop, cx));
        let (bench, run, safety) = (bench.clone(), run.clone(), run_store::safety(run, window, cx));
        let v = cx.new(|cx| {
            let look = |v: &mut LiveView, cx: &mut Context<LiveView>| v.look(cx);
            LiveView { _subs: vec![
                cx.observe_in(&bench, window, |v: &mut LiveView, _, window, cx| v.placed(window, cx)),
                cx.subscribe_in(&bench, window, |v: &mut LiveView, _, e: &Do, window, cx| v.told(e, window, cx)),
                cx.observe(&p.first, move |v: &mut LiveView, _, cx| look(v, cx)),
                cx.observe(&p.bar, move |v: &mut LiveView, _, cx| look(v, cx)),
                cx.observe(&p.ctl, move |v: &mut LiveView, _, cx| look(v, cx)),
                cx.observe(&p.waiting, move |v: &mut LiveView, w, cx| {
                    // Answered, here or elsewhere: its card goes with it.
                    let now = w.read(cx).get();
                    if v.card.as_ref().is_some_and(|(k, _)| !now.items.iter().any(|w| w.key() == *k)) { v.card = None; cx.notify(); }
                    look(v, cx)
                }),
                cx.observe(&p.graph, |v: &mut LiveView, _, cx| v.feed(cx)),
            ], bench, run, waiting, tiles, tree, extra, foot, pop, over: None, canvas: None, card: None, scroll, narrow: false, was: Frame::default(), safety }
        });
        v.update(cx, |v, cx| { v.look(cx); v.placed(window, cx); });
        let (b, me) = (v.read(cx).bench.clone(), v.downgrade());
        cx.defer(move |cx| b.update(cx, |b, _| b.view = Some(me)));
        v
    }

    /// Something of the run changed: the layout is drawn again only when what it reads did.
    fn look(&mut self, cx: &mut Context<Self>) {
        let p = self.run.read(cx).parts.clone();
        let now = Frame { first: (*p.first.read(cx).get()).clone(), view: p.bar.read(cx).get().view, live: self.run.read(cx).live(), line: if self.on_canvas(cx) { p.waiting.read(cx).get().line.clone() } else { None } };
        if now == self.was { return; }
        let gone = now.view != self.was.view || now.first != self.was.first;
        self.was = now;
        if gone { self.lay(cx); }
        cx.notify();
    }
    /// The canvas shows: chosen, or all there is (an older server gives no tree).
    fn on_canvas(&self, cx: &App) -> bool { self.bench.read(cx).canvas || (self.run.read(cx).came() && !self.run.read(cx).parts.bar.read(cx).get().view) }

    /// Tree or Canvas, the transcript over it.
    fn placed(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let over = self.bench.read(cx).over.clone();
        if self.over.as_ref().map(|o| o.0.read(cx).who.chat.clone()) != over.as_ref().map(|o| o.0.clone()) {
            self.over = over.map(|(chat, name, back)| {
                let project = self.bench.read(cx).project.clone();
                let talk = Talk::new(Who { chat, project, name, back, ..Default::default() }, true, window, cx);
                let sub = cx.subscribe(&talk, |v: &mut LiveView, _, e: &TalkEvent, cx| if matches!(e, TalkEvent::Close) { let b = v.bench.clone(); cx.defer(move |cx| close_over(&b, cx)); });
                (talk, sub)
            });
        }
        self.lay(cx);
        self.look(cx);
        cx.notify();
    }

    /// The canvas, made when it is on show and let go when it is not.
    fn lay(&mut self, cx: &mut Context<Self>) {
        if !self.on_canvas(cx) { self.canvas = None; self.card = None; return; }
        if self.canvas.is_some() || !self.run.read(cx).came() { return; }
        let r = self.run.read(cx);
        let (graph, live, factory) = (r.parts.graph.read(cx).get(), r.live(), s(&r.value(), "factoryId"));
        let source = cx.new(|cx| { let mut x = Source::of_run(graph.run.clone(), live); x.set_times(graph.times.clone(), cx); x });
        let view = cx.new(|cx| { let mut v = CanvasView::new(source.clone(), Mode::Panel, cx); v.keep_folds(&factory, cx); v });
        let sub = cx.subscribe(&view, |v: &mut LiveView, _, e: &CanvasEvent, cx| v.canvas_said(e, cx));
        self.canvas = Some(Drawn { source, view, _sub: sub });
    }
    fn feed(&mut self, cx: &mut Context<Self>) {
        self.lay(cx);
        let Some(d) = &self.canvas else { return };
        let r = self.run.read(cx);
        let (graph, live) = (r.parts.graph.read(cx).get(), r.live());
        d.source.update(cx, |x, cx| { x.set_times(graph.times.clone(), cx); x.set_run(graph.run.clone(), live, cx); });
    }

    /// A step pressed twice: its person's transcript.
    fn canvas_said(&mut self, e: &CanvasEvent, cx: &mut Context<Self>) {
        let CanvasEvent::Open(step) = e else { return };
        let run = self.run.read(cx).value();
        let Some((chat, name)) = person(&run, step) else { return };
        let (project, director) = (self.bench.read(cx).project.clone(), s(&run, "managerChatId"));
        cx.defer(move |cx| if chat == director { open_chat(&chat, cx) } else { open_person(&project, &chat, &name, "Canvas", cx) });
    }

    fn told(&mut self, e: &Do, window: &mut Window, cx: &mut Context<Self>) {
        match e {
            Do::Card(key) => {
                if self.on_canvas(cx) { self.open_card(key, window, cx); } else {
                    self.scroll.set_offset(point(px(0.), px(0.)));
                    self.waiting.update(cx, |w, cx| w.show(key, true, window, cx));
                }
            }
            Do::Step(id) => { self.lay(cx); if let Some(d) = &self.canvas { d.view.update(cx, |v, cx| v.show_step(id, cx)); } cx.notify(); }
            Do::Press(k) => match *k {
                "pause" => self.foot.update(cx, |f, cx| f.press(Control::Pause, window, cx)),
                "recover" => self.foot.update(cx, |f, cx| f.press(Control::Recover, window, cx)),
                "resume" => self.foot.update(cx, |f, cx| f.press(Control::Resume, window, cx)),
                "stop" => foot::stop(&self.run, window, cx),
                "pause-finish" => self.pop.update(cx, |p, cx| p.go("finish", window, cx)),
                "pause-now" => self.pop.update(cx, |p, cx| p.go("now", window, cx)),
                "recover-go" => self.pop.update(cx, |p, cx| p.go("", window, cx)),
                _ => self.pop.update(cx, |p, cx| p.close(window, cx)),
            },
        }
    }

    #[cfg(test)]
    pub(super) fn tiles(&self) -> Entity<Tiles> { self.tiles.clone() }
    /// The card under the canvas's wait line; the same one again shuts it.
    fn open_card(&mut self, key: &str, window: &mut Window, cx: &mut Context<Self>) {
        let same = self.card.as_ref().is_some_and(|(k, _)| k == key);
        self.card = (!same).then(|| (key.to_string(), Cards::one(&self.run, key, cx)));
        if let Some((_, c)) = &self.card { let c = c.clone(); window.defer(cx, move |window, cx| c.update(cx, |c, cx| c.take_keys(window, cx))); }
        cx.notify();
    }
    /// The wait line pressed: what waits first (an older server says no items: the run's screen has them).
    fn line_pressed(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let first = self.run.read(cx).parts.waiting.read(cx).get().items.first().map(|w| w.key());
        match first { Some(k) => self.open_card(&k, window, cx), None => { let id = self.run.read(cx).id.clone(); cx.defer(move |cx| list::open_run_in_tab(&id, cx)); } }
    }

    fn body(&mut self, cx: &mut Context<Self>) -> AnyElement {
        if let Some(why) = &self.was.first {
            // Nothing while it is read; what the server said when it could not be.
            if why.is_empty() { return div().flex_1().into_any_element(); }
            let run = self.run.clone();
            return div().flex_1().p(T::S_3).child(w::failed("fb-failed", format!("Could not load the run: {why}"), Some(w::act(move |_, cx| { let run = run.clone(); cx.defer(move |cx| run_store::read(&run, false, cx)); })))).into_any_element();
        }
        if self.on_canvas(cx) {
            let me = cx.entity().downgrade();
            return div().flex_1().min_h_0().w_full().flex().flex_col()
                .when_some(self.was.line.clone(), |d, l| d.child(div().flex_none().w_full().min_h(z::BAR_H).flex().items_center().px(T::S_2).border_b_1().border_color(T::line())
                    .child(w::wait_line("fb-wait", w::words(l.before).mono(l.mono).text(l.after)).on(move |window, cx| { let me = me.clone(); window.defer(cx, move |window, cx| { let _ = me.update(cx, |v, cx| v.line_pressed(window, cx)); }); }))))
                .when_some(self.card.as_ref().map(|(_, c)| c.clone()), |d, c| d.child(div().id("fb-card").flex_none().w_full().max_h(relative(0.6)).overflow_y_scroll().p(T::S_2).border_b_1().border_color(T::line()).child(c)))
                .child(div().relative().flex_1().min_h_0().w_full().children(self.canvas.as_ref().map(|d| d.view.clone())))
                .into_any_element();
        }
        let me = cx.entity().downgrade();
        let was = self.narrow;
        div().id("factory-tree").flex_1().min_h_0().w_full().overflow_y_scroll().track_scroll(&self.scroll)
            .child(div().relative().w_full().min_w_0().flex().flex_col().p(T::S_3)
                // (Its width, for the tiles: the layout is drawn again only when it crosses the step.)
                .child(canvas(move |b, _, cx| { let narrow = b.size.width - T::S_3 * 2. < px(z::TILES_STACK); if narrow != was { let me = me.clone(); cx.defer(move |cx| { let _ = me.update(cx, |v, cx| { v.narrow = narrow; v.tiles.update(cx, |t, cx| t.set_narrow(narrow, cx)); cx.notify(); }); }); } }, |_, _, _, _| {}).absolute().inset_0())
                .child(fit::place(&self.waiting, cx)).child(fit::place(&self.tiles, cx)).child(fit::place(&self.tree, cx)).child(fit::place(&self.extra, cx)))
            .into_any_element()
    }
}

/// A step's person: their chat and name (the run's tree says it, else its records).
fn person(run: &Value, step: &str) -> Option<(String, String)> {
    let tree = &run["view"]["tree"];
    if let Some(r) = tree.as_array().into_iter().flatten().find(|r| s(&r["target"], "nodeId") == step && !s(&r["target"], "chatId").is_empty()) { return Some((s(&r["target"], "chatId"), s(r, "name"))); }
    let f = &run["snapshot"];
    let node = arr(f, "nodes").iter().find(|n| s(n, "id") == step)?;
    if s(node, "type") == "manager" { return Some((s(run, "managerChatId"), "Director".into())).filter(|c| !c.0.is_empty()); }
    let who = s(node, "employeeId");
    let chat = s(&run["employees"][&who], "chatId");
    let name = arr(f, "roster").iter().find(|r| s(r, "id") == who).map(|r| s(r, "name")).unwrap_or_default();
    (!chat.is_empty()).then_some((chat, name))
}

impl Render for LiveView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let body = self.body(cx);
        div().relative().size_full().min_h_0().flex().flex_col()
            .child(body)
            .child(self.foot.clone().cached(StyleRefinement::default().w_full().h(z::BAR_H).flex_none()))
            .when(self.was.live, |d| d.child(self.safety.mark()))
            .child(self.pop.clone())
            .children(self.over.as_ref().map(|o| div().absolute().inset_0().child(o.0.clone())))
    }
}

/// What the panel's views have on show, for the driver.
pub(super) fn drawn(bench: &Entity<Bench>, cx: &mut App) -> Value {
    let Some(v) = bench.read(cx).view.as_ref().and_then(|v| v.upgrade()) else { return Value::Null };
    let v = v.read(cx);
    json!({ "card": if v.on_canvas(cx) { v.card.as_ref().map(|c| c.0.clone()) } else { v.waiting.read(cx).opened().map(String::from) }, "pop": v.pop.read(cx).word(), "canvas": v.canvas.as_ref().map(|c| c.view.read(cx).state(cx)), "tree": v.tree.read(cx).ids(cx), "over": v.over.as_ref().map(|o| o.0.read(cx).who.chat.clone()), "narrow": v.narrow })
}
