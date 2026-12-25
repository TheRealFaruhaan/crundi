//! A run's screen in the tab (section 9): the layout and its Live side
//! (9.3). On top the bar, the lines that need the person and who works; then
//! the run's canvas with the step chosen on it and a transcript over it, the
//! Director's chat docked at its right with the factory's cards in its band,
//! and the replay under them. Detail stands in the canvas's place.
//!
//! The state is the page's (`run::Page`); here are the things that need a
//! window: the canvas, the chats, the popovers. Each part draws alone: a run
//! that waits draws nothing, one at work only its dots and clocks.

use super::{canvas::{CanvasEvent, CanvasView, Mode, Pick, Source}, detail::DetailView, panel, run::{bar, page::{Do, Drawn, Frame, Page, View}, say::Step, sizes as z}, run_store::{self, Control}, store::{Leaf, Part}, transcript::{Talk, TalkEvent, Who}};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};

/// The run's canvas, while Live is on show.
struct Shown { source: Entity<Source>, view: Entity<CanvasView>, _sub: Subscription }
/// A chat on show, and its listener.
struct Chat { talk: Entity<Talk>, _sub: Subscription }

pub struct RunView {
    pub(super) page: Entity<Page>,
    frame: Entity<Part<Frame>>,
    drawn: Entity<Part<Drawn>>,
    top: Entity<Leaf<super::run::page::Top>>,
    lines: Entity<Leaf<super::run::page::Lines>>,
    strip: Entity<Leaf<Vec<super::run::say::Worker>>>,
    replay: Entity<Leaf<super::run::page::Replay>>,
    step: Entity<Leaf<Option<Step>>>,
    detail: Option<Entity<DetailView>>,
    canvas: Option<Shown>,
    over: Option<Chat>,
    dock: Option<Chat>,
    safety: w::Watch,
    focus: FocusHandle,
    _subs: Vec<Subscription>,
}

impl RunView {
    pub fn new(page: &Entity<Page>, window: &mut Window, cx: &mut App) -> Entity<RunView> {
        let (page, run, p) = { let x = page.read(cx); (page.clone(), x.run.clone(), x.parts.clone()) };
        let (top, lines) = (Leaf::plain("fx-run-top", &p.top, bar::top_view, cx), Leaf::plain("fx-run-lines", &p.lines, bar::lines_view, cx));
        let (strip, replay, step) = (Leaf::plain("fx-run-strip", &p.strip, bar::strip_view, cx), Leaf::plain("fx-run-replay", &p.replay, bar::replay_view, cx), Leaf::plain("fx-run-step", &p.step, step_view, cx));
        let safety = run_store::safety(&run, window, cx);
        let v = cx.new(|cx| RunView { _subs: vec![
            cx.observe_in(&p.frame, window, |v: &mut RunView, _, window, cx| { v.lay(window, cx); cx.notify(); }),
            cx.observe(&p.drawn, |v: &mut RunView, _, cx| v.feed(cx)),
            cx.subscribe_in(&page, window, |v: &mut RunView, _, e: &Do, window, cx| v.told(e, window, cx)),
        ], page, frame: p.frame, drawn: p.drawn, top, lines, strip, replay, step, detail: None, canvas: None, over: None, dock: None, safety, focus: cx.focus_handle() });
        v.update(cx, |v, cx| v.lay(window, cx));
        v
    }

    /// The views of what the frame places: made as they come on show, let go as they leave it.
    fn lay(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let f = self.frame.read(cx).get();
        if f.first.is_some() { (self.canvas, self.over, self.dock, self.detail) = (None, None, None, None); return; }
        if f.view == View::Detail { (self.canvas, self.over) = (None, None); if self.detail.is_none() { self.detail = Some(DetailView::new(&self.page, window, cx)); } }
        else {
            self.detail = None;
            if self.canvas.is_none() { self.make_canvas(cx); }
        }
        let have = |c: &Option<Chat>, cx: &App| c.as_ref().map(|c| c.talk.read(cx).who.chat.clone());
        if have(&self.over, cx) != f.talk.as_ref().map(|w| w.chat.clone()) {
            self.over = f.talk.clone().map(|who| self.chat(who, true, window, cx));
            // (Back: the keys are the canvas's again.)
            if self.over.is_none() && let Some(c) = &self.canvas { let h = c.view.focus_handle(cx); window.focus(&h, cx); }
        }
        let dock = f.dock.as_ref().map(|d| d.0.clone()).filter(|w| !w.chat.is_empty());
        if have(&self.dock, cx) != dock.as_ref().map(|w| w.chat.clone()) { self.dock = dock.clone().map(|who| self.chat(who, false, window, cx)); }
        if let (Some(c), Some(who), Some((_, _, pinned))) = (&self.dock, dock, &f.dock) { let pinned = *pinned; c.talk.update(cx, |t, cx| { t.set_sub(who.sub, cx); t.set_pinned(pinned, cx); }); }
    }

    fn chat(&mut self, who: Who, over: bool, window: &mut Window, cx: &mut Context<Self>) -> Chat {
        let talk = Talk::new(who, over, window, cx);
        let page = self.page.clone();
        let _sub = cx.subscribe(&talk, move |_, _, e: &TalkEvent, cx| {
            let (page, e) = (page.clone(), match e { TalkEvent::Close => None, TalkEvent::Pin(on) => Some(*on) });
            cx.defer(move |cx| page.update(cx, |p, cx| match e { Some(on) => p.pin_chat(on, cx), None if over => p.close_talk(cx), None => p.hide_chat(true, cx) }));
        });
        Chat { talk, _sub }
    }

    fn make_canvas(&mut self, cx: &mut Context<Self>) {
        let d = self.drawn.read(cx).get();
        let factory = d.graph.run["factoryId"].as_str().unwrap_or("").to_string();
        let source = cx.new(|cx| { let mut x = Source::of_run(d.graph.run.clone(), d.live); x.set_times(d.graph.times.clone(), cx); x });
        let view = cx.new(|cx| { let mut v = CanvasView::new(source.clone(), Mode::Run, cx); v.keep_folds(&factory, cx); v });
        let _sub = cx.subscribe(&view, |v: &mut RunView, view, e: &CanvasEvent, cx| {
            let page = v.page.clone();
            let e = e.clone();
            // (A department's frame is its manager's step.)
            let picked = match &e { CanvasEvent::Picked(Some(Pick::Node(id))) => Some(id.clone()), _ => None };
            if picked.is_some() && page.read(cx).pick != picked {
                // The card shows it, or its person's transcript opens; then nothing is chosen on the canvas.
                let view = view.downgrade();
                cx.defer(move |cx| {
                    let chosen = page.update(cx, |p, cx| { p.press_step(&picked.unwrap_or_default(), cx); p.pick.is_some() });
                    if !chosen { let _ = view.update(cx, |v, cx| v.select(None, cx)); }
                });
                return;
            }
            match e {
                CanvasEvent::Picked(None) | CanvasEvent::Ground => cx.defer(move |cx| page.update(cx, |p, cx| p.choose(None, cx))),
                CanvasEvent::Open(id) => cx.defer(move |cx| page.update(cx, |p, cx| p.open_step(&id, cx))),
                _ => {}
            }
        });
        self.canvas = Some(Shown { source, view, _sub });
    }
    fn feed(&mut self, cx: &mut Context<Self>) {
        let Some(c) = &self.canvas else { return };
        let d = self.drawn.read(cx).get();
        c.source.update(cx, |x, cx| { x.set_times(d.graph.times.clone(), cx); x.set_run(d.graph.run.clone(), d.live, cx); });
    }

    fn told(&mut self, e: &Do, window: &mut Window, cx: &mut Context<Self>) {
        let (run, page) = (self.page.read(cx).run.clone(), self.page.clone());
        let canvas = self.canvas.as_ref().map(|c| c.view.clone());
        match e {
            Do::FoldAll(close) => if let Some(c) = canvas { c.update(cx, |v, cx| v.fold_all(*close, cx)); },
            Do::Step(id) => if let Some(c) = canvas { c.update(cx, |v, cx| v.show_step(id, cx)); },
            Do::Unpick => if let Some(c) = canvas { c.update(cx, |v, cx| v.select(None, cx)); },
            Do::Card(key) => { let key = key.clone(); window.defer(cx, move |window, cx| super::run::band::take_keys(&run, &key, window, cx)); }
            Do::Press(Control::Pause) if crundi_shell::caps::has(cx, "factory-pause-options") == Some(true) => page.update(cx, |p, cx| { let ask = p.asks().is_none().then_some(false); p.ask_pause(ask, cx) }),
            Do::Press(c) => {
                let (key, body) = match c { Control::Pause => ("ctl:pause", json!({ "action": "pause" })), Control::Recover => ("ctl:recover", json!({ "action": "recover", "note": "" })), _ => ("ctl:resume", json!({ "action": "resume" })) };
                page.update(cx, |p, cx| p.act(key, body, cx));
            }
            Do::Stop => window.defer(cx, move |window, cx| panel::foot::stop(&run, window, cx)),
            Do::Move(id) => {
                let (id, r2) = (id.clone(), run.clone());
                window.defer(cx, move |window, cx| panel::ask_move(&run, &id.clone(), window, cx, move |_, cx| run_store::control(&r2, "ctl:move", json!({ "action": "moveToServer", "worker": id }), cx)));
            }
        }
    }

    /// Esc: how to pause, the step's card, then a past moment. (A transcript over the canvas takes its own itself.)
    fn esc(&mut self, cx: &mut Context<Self>) -> bool {
        let page = self.page.clone();
        if page.read(cx).diff.is_some() && page.read(cx).view == View::Detail { cx.defer(move |cx| page.update(cx, |p, cx| p.set_diff(None, cx))); return true; }
        if page.read(cx).asks().is_some() { cx.defer(move |cx| page.update(cx, |p, cx| p.ask_pause(None, cx))); return true; }
        let (step, past) = { let p = page.read(cx); (p.pick.is_some() && p.view == View::Live, !p.live() && p.view == View::Live) };
        if !step && !past { return false; }
        cx.defer(move |cx| page.update(cx, |p, cx| if step { p.choose(None, cx); cx.emit(Do::Unpick); } else { p.back_to_live(cx) }));
        true
    }

    fn body(&self, f: &Frame, cx: &mut Context<Self>) -> AnyElement {
        if let Some(d) = self.page.read(cx).diff.clone().filter(|_| f.diff) { return div().flex_1().min_h_0().w_full().child(whole(d)).into_any_element(); }
        if let Some(d) = self.detail.as_ref().filter(|_| f.view == View::Detail) { return div().flex_1().min_h_0().w_full().child(whole(d.clone())).into_any_element(); }
        let (canvas, over, step) = (self.canvas.as_ref().map(|c| c.view.clone()), self.over.as_ref().map(|c| c.talk.clone()), f.step.then(|| Leaf::fit(&self.step, cx)));
        let left = move |_: &mut Window, _: &mut App| div().relative().size_full().min_h_0().min_w_0()
            .children(canvas.map(whole))
            .children(step.map(|s| div().id("run-stepcard").occlude().absolute().top(T::S_3).left(T::S_3).w(z::STEP_W).max_w(relative(0.96)).max_h(relative(0.96)).overflow_y_scroll()
                .bg(T::bg1()).border_1().border_color(T::line_2()).rounded(T::R_CARD).child(s)))
            .children(over.map(|o| div().absolute().inset_0().child(whole(o))));
        let Some((who, width, pinned)) = f.dock.clone() else { return div().flex_1().min_h_0().w_full().child(div().relative().size_full().children(self.canvas.as_ref().map(|_| canvas_area(left)))).into_any_element() };
        let dock = self.dock.as_ref().map(|c| c.talk.clone());
        let right = move |_: &mut Window, _: &mut App| div().size_full().min_h_0().min_w_0().border_l_1().border_color(T::line()).bg(T::bg1()).map(|d| match dock {
            Some(t) if !who.chat.is_empty() => d.child(whole(t)),
            _ => d.flex().flex_col().child(empty_head(&who.sub)).child(div().p(T::S_4).text_size(T::TX).text_color(T::t3()).child("The Director\u{2019}s chat is not open yet")),
        });
        if pinned { return div().flex_1().min_h_0().w_full().flex().child(div().flex_1().min_w_0().h_full().child(canvas_area(left))).child(div().flex_none().w(width).h_full().child(canvas_area(right))).into_any_element(); }
        let page = self.page.downgrade();
        div().flex_1().min_h_0().w_full().flex().child(w::split_pane("run-split", width, left, right, move |w, _, cx| { let page = page.clone(); cx.defer(move |cx| { let _ = page.update(cx, |p, cx| p.chat_width(w, cx)); }); })
            .first(z::CHAT_W).held(w::SplitSide::Right).min(z::CHAT_MIN).name("Resize the Director\u{2019}s chat")).into_any_element()
    }

    pub fn state(&self, cx: &App) -> Value {
        json!({ "canvas": self.canvas.as_ref().map(|c| c.view.read(cx).state(cx)), "over": self.over.as_ref().map(|c| c.talk.read(cx).state(cx)), "dock": self.dock.as_ref().map(|c| c.talk.read(cx).state(cx)) })
    }
    /// For the driver: the transcript over the canvas, else the docked chat.
    pub fn talk(&self) -> Option<Entity<Talk>> { self.over.as_ref().or(self.dock.as_ref()).map(|c| c.talk.clone()) }
    pub fn canvas(&self) -> Option<Entity<CanvasView>> { self.canvas.as_ref().map(|c| c.view.clone()) }
    pub fn detail(&self) -> Option<Entity<DetailView>> { self.detail.clone() }
}

/// A view over all the room it is given, drawn again only when it is told (a dot that breathes on the canvas is not the
/// chat's to draw).
fn whole<V: Render>(v: Entity<V>) -> AnyElement { v.cached(StyleRefinement::default().size_full()).into_any_element() }
fn canvas_area<E: IntoElement>(f: impl FnOnce(&mut Window, &mut App) -> E + 'static) -> impl IntoElement { Late(Box::new(move |w, cx| f(w, cx).into_any_element())) }
/// What the split's two sides are, where there is no split.
#[derive(IntoElement)]
struct Late(Box<dyn FnOnce(&mut Window, &mut App) -> AnyElement>);
impl RenderOnce for Late { fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement { (self.0)(window, cx) } }

/// The docked chat's head while there is no chat.
fn empty_head(sub: &str) -> AnyElement {
    div().flex().flex_none().items_center().gap(T::S_2).h(T::PH_H).pl(T::S_3).pr(T::S_1).border_b_1().border_color(T::line())
        .child(div().flex().flex_none().text_color(T::warn()).child(w::ico(Ico::Crown, T::IC_TAB))).child(div().flex_none().text_size(T::TX).font_weight(T::W_500).child("Director"))
        .child(div().flex_initial().min_w_0().truncate().text_size(T::TX_META).text_color(T::t3()).child(super::transcript::sub_words(sub)))
        .child(w::status_dot("parked", false)).child(div().flex_1())
        .child(w::icon_button("run-nochat-close", IconName::X, "Close").on_click(bar::on(|p, cx| p.hide_chat(true, cx)))).into_any_element()
}

impl Render for RunView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("fx-run");
        let f = self.frame.read(cx).get();
        let root = div().id("run").key_context("FactoryRun").track_focus(&self.focus).relative().size_full().min_h_0().flex().flex_col().bg(T::bg0()).text_color(T::t1())
            .on_key_down(cx.listener(|v, e: &KeyDownEvent, _, cx| if e.keystroke.key == "escape" && v.esc(cx) { cx.stop_propagation(); }));
        if let Some(why) = &f.first {
            let page = self.page.clone();
            let back = div().flex_none().w_full().h(T::H_ROW).child(w::page_bar().bg(T::bg1()).child(w::crumbs("run-crumbs", Some(Ico::Factory), vec![w::crumb("Factories", |_, cx| cx.defer(super::close_sub)), w::crumb_here("Run")])));
            let say = if why.is_empty() { div().text_size(T::TX).text_color(T::t3()).child("Loading the run\u{2026}").into_any_element() }
                else { div().max_w(z::STEP_W).child(w::failed("run-failed", format!("Could not load the run: {why}"), Some(w::act(move |_, cx| { let run = page.read(cx).run.clone(); cx.defer(move |cx| run_store::read(&run, false, cx)); })))).into_any_element() };
            // (Asked for as it opens: the minute's read counts from here, and tries again after a failure.)
            return root.child(back).child(div().flex_1().w_full().flex().items_center().justify_center().px(T::S_4).child(say)).child(self.safety.mark());
        }
        let page = self.page.downgrade();
        let (was, wide) = { let p = self.page.read(cx); (p.narrow, p.wide) };
        // (The bar's width is known once it is laid out; its words change only at a step.)
        let probe = canvas(move |b, _, cx| { let n = bar::narrow(b.size.width); if n != was || b.size.width != wide { let page = page.clone(); cx.defer(move |cx| { let _ = page.update(cx, |p, cx| { p.wide = b.size.width; p.set_narrow(n, cx); }); }); } }, |_, _, _, _| {}).absolute().top_0().left_0().size_full();
        root.child(div().relative().w_full().h(T::H_ROW).flex_none().child(Leaf::full(&self.top)).child(probe))
            .when(f.lines, |d| d.child(Leaf::fit(&self.lines, cx)))
            .when(f.strip, |d| d.child(Leaf::fit(&self.strip, cx)))
            // (Between the lines and the canvas, where no strip draws it.)
            .when(f.lines && !f.strip, |d| d.child(div().w_full().flex_none().h(T::S_2).border_b_1().border_color(T::line())))
            .child(self.body(&f, cx))
            .when(f.replay, |d| d.child(Leaf::row(&self.replay, T::H_ROW)))
            // Asked again once a minute, in case an event was missed: while it is seen, and live.
            .when(f.live, |d| d.child(self.safety.mark()))
    }
}

/// The card of the step chosen: who, what now, how often, its branches; each round it did.
fn step_view(d: &Option<Step>, window: &mut Window, _: &mut App) -> AnyElement {
    let Some(d) = d else { return div().into_any_element() };
    let tone = match d.tone { "warn" => T::warn(), "accent" => T::accent(), _ => T::t3() };
    let ico = match d.icon { "crown" => Ico::Crown, "decide" => Ico::Decide, "ask" => Ico::Ask, "wait" => Ico::Wait, _ => Ico::User };
    let head = div().flex().items_center().gap(T::S_2).h(T::PH_H).pl(T::S_4).pr(T::S_2).border_b_1().border_color(T::line())
        .child(div().flex().flex_none().text_color(tone).child(w::ico(ico, T::IC_TAB)))
        .child(div().flex_initial().min_w_0().truncate().text_size(T::TX).font_weight(T::W_500).child(d.name.clone()))
        .when(!d.role.is_empty(), |h| h.child(div().flex_shrink(100.).min_w_0().truncate().text_size(T::TX_META).text_color(T::t3()).child(d.role.clone())))
        .child(div().flex_1()).child(w::icon_button("run-step-close", IconName::X, "Close").on_click(bar::on(|p, cx| { p.choose(None, cx); cx.emit(Do::Unpick); })));
    let room = d.facts.iter().map(|f| super::detail::wide(f.0, T::TX_DESC, T::SANS, window)).fold(px(0.), |a, b| a.max(b));
    let facts = div().w_full().flex().flex_col().gap(T::S_1).text_size(T::TX_DESC).children(d.facts.iter().map(|(k, v)| div().flex().gap(T::S_3).child(div().flex_none().w(room).text_color(T::t3()).child(*k)).child(div().flex_1().min_w_0().child(v.clone()))));
    let visits = d.visits.iter().enumerate().map(|(i, v)| div().id(("run-visit", i)).w_full().flex().flex_col().gap(T::S_1).py(T::S_2).px(T::S_3).rounded(T::R_CTL).border_1().border_color(T::line()).bg(T::bg2()).text_size(T::TX_DESC)
        .child(div().flex().justify_between().text_size(T::TX_META).text_color(T::t3()).child(format!("{}{}", v.who, if v.finished { " \u{b7} finished" } else { "" })).child(format!("#{}", v.no)))
        .when(!v.summary.is_empty(), |x| x.child(div().line_height(relative(z::LINE_H)).child(v.summary.clone())))
        .when(!v.answers.is_empty(), |x| x.child(div().text_size(T::TX_META).text_color(T::t2()).child(format!("Answers: {}", v.answers))))
        .when(!v.skills.is_empty(), |x| x.child(div().flex().flex_wrap().gap(T::S_1).children(v.skills.iter().enumerate().map(|(j, k)| w::pill(("run-skill", i * 100 + j), k.clone()).font_family(T::MONO_DS).text_size(z::SKILL_TX))))));
    let (chat, who) = (d.chat.clone(), d.person.clone());
    div().w_full().flex().flex_col().child(head).child(div().flex().flex_col().gap(T::S_3).py(T::S_3).px(T::S_4).child(facts)
        .when(!d.chat.is_empty(), |b| b.child(div().flex().child(w::small_button("run-step-open", if d.director { "Open the Director\u{2019}s transcript" } else { "Open their transcript" }, Some(IconName::MessageSquare), w::Kind::Primary).on_click(bar::on(move |p, cx| p.open_talk(&chat, &who, cx))))))
        .when(!d.hint.is_empty(), |b| b.child(div().text_size(T::TX_META).text_color(T::t3()).child(d.hint)))
        .children(visits)).into_any_element()
}
