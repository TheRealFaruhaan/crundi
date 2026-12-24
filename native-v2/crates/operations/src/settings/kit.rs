//! What Settings' pages share: a page's reading (`Base`, `read`), a control
//! that saves at once and goes back when it is refused (`save`, `shown`,
//! `why`), a text box that knows what is saved (`Typed`), and the few shapes of
//! the web's settings.css that are no component (`part`, `words`, `link`).

use super::{pages::{PageView, STALE}, sizes};
use crate::compat::AreaEvent;
pub(super) use crate::{services::kit::{go, meant}, skills::common::{after, s, t, toast_error, toast_ok, with_window}};
use crundi_core::{api::{Api, ApiError, ApiResult}, day};
use crundi_theme::T;
use crundi_widgets::{self as w, InputEvent, InputState, LoadError, TextareaState};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{cell::RefCell, collections::HashMap, rc::Rc, time::Instant};

// ─── A page ───

/// What every page keeps: its place, how its reading stands, what is being saved.
pub struct Base {
    pub scroll: ScrollHandle,
    /// It is the page on show (whatever tab is).
    pub on: bool,
    /// It was read: what it shows is the server's.
    pub got: bool,
    pub err: Option<LoadError>,
    asked: Option<Instant>,
    turn: u64,
    tries: HashMap<String, Try>,
}
#[derive(Default)]
struct Try { to: String, going: u32, why: SharedString }

impl Base {
    pub fn new() -> Self { Base { scroll: ScrollHandle::new(), on: false, got: false, err: None, asked: None, turn: 0, tries: HashMap::new() } }
    /// What a control shows: the choice on its way, else the one that is saved.
    pub fn shown(&self, key: &str, saved: &str) -> String { self.tries.get(key).filter(|t| t.going > 0).map_or_else(|| saved.into(), |t| t.to.clone()) }
    pub fn on(&self, key: &str, saved: bool) -> bool { self.shown(key, if saved { "true" } else { "false" }) == "true" }
    /// Why its last choice was refused ("" when it was not).
    pub fn why(&self, key: &str) -> SharedString { self.tries.get(key).map(|t| t.why.clone()).unwrap_or_default() }
    pub fn say(&mut self, key: &str, why: impl Into<SharedString>) { self.tries.entry(key.into()).or_default().why = why.into(); }
    pub fn busy(&self, key: &str) -> bool { self.tries.get(key).is_some_and(|t| t.going > 0) }
    /// Read it again when it is opened next, however fresh.
    pub fn stale(&mut self) { self.asked = None; }
    /// A page whose parts are read each for itself: there from the start.
    pub fn read_now(&mut self) { (self.asked, self.got) = (Some(Instant::now()), true); }
    pub fn top(&self) { self.scroll.set_offset(point(px(0.), px(0.))); }
    pub fn state(&self) -> &'static str { if self.got { "data" } else if self.err.is_some() { "error" } else { "loading" } }
}

/// A page of Settings, as its own entity: what differs from page to page.
pub trait Body: Render + Sized + 'static {
    fn base(&self) -> &Base;
    fn base_mut(&mut self) -> &mut Base;
    /// Read it (`read`): when it is opened and older than `STALE` with nothing touched, by Retry, after a change.
    fn load(&mut self, cx: &mut Context<Self>);
    fn dirty(&self, _: &App) -> bool { false }
    fn lost(&self, _: &App) -> Option<SharedString> { None }
    fn forget(&mut self, _: &mut Context<Self>) {}
    fn left(&mut self, _: &mut Context<Self>) {}
    fn save(&mut self, _: &mut Window, _: &mut Context<Self>) {}
    fn foot(&mut self, _: &mut Window, _: &mut Context<Self>) -> Vec<AnyElement> { vec![] }
    fn act(&mut self, _name: &str, _args: &[String], _: &mut Window, _: &mut Context<Self>) -> bool { false }
    fn state(&self, _: &App) -> Value { json!({}) }
    fn event(&mut self, _: &AreaEvent, _: &mut Context<Self>) {}
    fn project(&mut self, _: &str, _: &mut Context<Self>) {}
}

/// The page as the frame has it.
pub struct Held<B>(pub Entity<B>);
pub fn held<B: Body>(cx: &mut App, make: impl FnOnce(&mut Context<B>) -> B) -> Box<dyn PageView> { Box::new(Held(cx.new(make))) }

impl<B: Body> PageView for Held<B> {
    fn view(&self) -> AnyView { self.0.clone().into() }
    fn opened(&self, cx: &mut App) {
        self.0.update(cx, |b, cx| {
            b.base_mut().on = true;
            let fresh = b.base().asked.is_some_and(|t| t.elapsed() <= STALE) && b.base().err.is_none();
            if !fresh && !b.dirty(cx) && b.base().tries.values().all(|t| t.going == 0) {
                b.base_mut().tries.clear();
                b.load(cx);
            }
        })
    }
    fn stale(&self, cx: &mut App) { self.0.update(cx, |b, _| b.base_mut().stale()) }
    fn dirty(&self, cx: &App) -> bool { self.0.read(cx).dirty(cx) }
    fn save(&self, window: &mut Window, cx: &mut App) { self.0.update(cx, |b, cx| b.save(window, cx)) }
    fn act(&self, name: &str, args: &[String], window: &mut Window, cx: &mut App) -> bool { self.0.update(cx, |b, cx| b.act(name, args, window, cx)) }
    fn state(&self, cx: &App) -> Value {
        let b = self.0.read(cx);
        let mut v = b.state(cx);
        if let Some(o) = v.as_object_mut() { o.insert("state".into(), b.base().state().into()); o.insert("missing".into(), matches!(b.base().err, Some(LoadError::Missing)).into()); }
        v
    }
    fn lost(&self, cx: &App) -> Option<SharedString> { self.0.read(cx).lost(cx) }
    fn forget(&self, cx: &mut App) { self.0.update(cx, |b, cx| b.forget(cx)) }
    fn left(&self, cx: &mut App) { self.0.update(cx, |b, cx| { b.base_mut().on = false; b.left(cx) }) }
    fn foot(&self, window: &mut Window, cx: &mut App) -> Vec<AnyElement> { self.0.update(cx, |b, cx| if b.base().got { b.foot(window, cx) } else { vec![] }) }
    fn event(&self, e: &AreaEvent, cx: &mut App) {
        self.0.update(cx, |b, cx| {
            // Back again: what could not be read while it was away is.
            if matches!(e, AreaEvent::Connected(true)) && b.base().on && b.base().err.is_some() { b.load(cx); }
            b.event(e, cx)
        })
    }
    fn project(&self, alias: &str, cx: &mut App) { self.0.update(cx, |b, cx| b.project(alias, cx)) }
}

// ─── Reading ───

/// Why it is not there, for `not_loaded`: a route this server does not have is no failure.
pub fn load_error(e: &ApiError) -> LoadError {
    match e { ApiError::Status(c, m) => LoadError::of(*c, m), e => LoadError::Said(e.to_string().into()) }
}
/// Why it was refused, to be shown at the control or in the dialog.
pub fn why(e: &ApiError) -> SharedString {
    match load_error(e) { LoadError::Missing => "This server does not support it".into(), LoadError::Said(t) => t }
}

/// Read the page: `done` with the answer, unless a later reading took its
/// place; a failure is kept in `base.err`. It is drawn once, at its end.
pub fn read<B: Body, R: Send + 'static>(b: &mut B, cx: &mut Context<B>, work: impl FnOnce(&Api) -> ApiResult<R> + Send + 'static, done: impl FnOnce(&mut B, R, &mut Context<B>) + 'static) {
    let base = b.base_mut();
    base.asked = Some(Instant::now());
    base.turn += 1;
    let (turn, me) = (base.turn, cx.weak_entity());
    go(cx, work, move |r, cx| { let _ = me.update(cx, |b, cx| {
        if b.base().turn != turn { return; }
        match r {
            Ok(v) => { let base = b.base_mut(); (base.got, base.err) = (true, None); done(b, v, cx); }
            Err(e) => b.base_mut().err = Some(load_error(&e)),
        }
        cx.notify();
    }); });
}

/// A choice that saves at once: it shows from now on, `took` keeps it when
/// the server has it; refused, the last saved one shows again and the control's
/// row says why. (`key`: the control; `to`: the choice, in words.)
pub fn save<B: Body>(b: &mut B, cx: &mut Context<B>, key: &str, to: &str, work: impl FnOnce(&Api) -> ApiResult + Send + 'static, took: impl FnOnce(&mut B, Value, &mut Context<B>) + 'static) {
    let (me, key) = (cx.weak_entity(), key.to_string());
    let e = b.base_mut().tries.entry(key.clone()).or_default();
    (e.to, e.why) = (to.into(), "".into());
    e.going += 1;
    cx.notify();
    go(cx, move |api| meant(work(api)), move |r, cx| { let _ = me.update(cx, |b, cx| {
        if let Some(e) = b.base_mut().tries.get_mut(&key) {
            e.going = e.going.saturating_sub(1);
            if let Err(why_) = &r { e.why = why(why_); }
        }
        if let Ok(v) = r { took(b, v, cx); }
        cx.notify();
    }); });
}

/// A page's column: what did not load, or what `parts` drew.
pub fn page<B: Body>(b: &B, id: &'static str, what: &'static str, parts: impl FnOnce() -> Vec<AnyElement>, cx: &Context<B>) -> AnyElement {
    let base = b.base();
    let me = cx.weak_entity();
    let mut p = w::view_page(id).form().scroll(&base.scroll);
    if let Some(e) = &base.err {
        let retry = w::act(move |_, cx| { let _ = me.update(cx, |b, cx| { b.load(cx); cx.notify(); }); });
        p = p.section(w::not_loaded(ElementId::from(SharedString::from(format!("{id}-lost"))), what, e, Some(retry)).again(base.got));
    }
    if base.got { for x in parts() { p = p.section(x); } }
    p.into_any_element()
}

// ─── Text boxes ───

/// A text box and what of it is saved.
#[derive(Clone)]
pub struct Typed { at: At, was: Rc<RefCell<Was>> }
#[derive(Clone)]
enum At { Line(Entity<InputState>), Area(Entity<TextareaState>) }
/// `filling`: its saved words are on their way into it.
#[derive(Default)]
struct Was { v: String, filling: bool }

impl Typed {
    /// `line` or `area`'s state, drawing `B` again with every letter (its foot, its count).
    pub fn line<B: 'static>(e: Entity<InputState>, cx: &mut Context<B>) -> Typed {
        cx.subscribe(&e, |_, _, e: &InputEvent, cx| if matches!(e, InputEvent::Change) { cx.notify() }).detach();
        let v = e.read(cx).value().to_string();
        Typed { at: At::Line(e), was: Rc::new(RefCell::new(Was { v, filling: false })) }
    }
    pub fn area<B: 'static>(e: Entity<TextareaState>, cx: &mut Context<B>) -> Typed {
        cx.subscribe(&e, |_, _, e: &InputEvent, cx| if matches!(e, InputEvent::Change) { cx.notify() }).detach();
        Typed { at: At::Area(e), was: Rc::new(RefCell::new(Was::default())) }
    }
    pub fn value(&self, cx: &App) -> String { match &self.at { At::Line(e) => e.read(cx).value().to_string(), At::Area(e) => e.read(cx).value().to_string() } }
    pub fn was(&self) -> String { self.was.borrow().v.clone() }
    /// Typed and not saved.
    pub fn touched(&self, cx: &App) -> bool { let w = self.was.borrow(); !w.filling && w.v != self.value(cx) }
    pub fn set(&self, v: &str, window: &mut Window, cx: &mut App) {
        let v = v.to_string();
        match &self.at { At::Line(e) => e.update(cx, |e, cx| e.set_value(v, window, cx)), At::Area(e) => e.update(cx, |e, cx| e.set_value(v, window, cx)) }
    }
    /// These are the words that are saved now; they show, unless others are typed.
    pub fn fill(&self, v: &str, cx: &mut App) {
        let typed = self.touched(cx);
        *self.was.borrow_mut() = Was { v: v.into(), filling: !typed };
        if !typed { self.back(cx); }
    }
    /// What it was saved with, this moment (not what was typed since).
    pub fn saved(&self, v: &str) { *self.was.borrow_mut() = Was { v: v.into(), filling: false }; }
    /// Back to the saved words.
    pub fn back(&self, cx: &mut App) {
        let me = self.clone();
        self.was.borrow_mut().filling = true;
        with_window(cx, move |window, cx| { let v = me.was(); if me.value(cx) != v { me.set(&v, window, cx); } me.was.borrow_mut().filling = false; });
    }
}

// ─── Words ───

/// A moment as the server sent it, in words that stay true while the page
/// stands: "14:02" today, else "21 Dec, 14:02"; "" for none.
pub fn at(v: &Value) -> String { day::date_text_of(&chrono::Local, v, chrono::Local::now().timestamp_millis(), day::DateOpts::default()) }
pub fn at_ms(ms: i64) -> String { day::date_text(&chrono::Local, ms, chrono::Local::now().timestamp_millis(), day::DateOpts::default()) }

/// `.st-words`: a line of words under a card.
pub fn words(t: impl Into<SharedString>) -> Div { div().text_size(T::TX_DESC).line_height(relative(T::LH)).text_color(T::t2()).child(t.into()) }

/// `.st-link`: it opens an address in the person's browser.
pub fn link(id: impl Into<ElementId>, text: impl Into<SharedString>, url: impl Into<String>) -> Stateful<Div> {
    let url = url.into();
    let text = text.into();
    w::link_sized(id, text.clone(), T::TX).self_start().line_height(relative(T::LH)).text_color(T::accent())
        .role(Role::Link).aria_label(text).tab_index(0).rounded(T::R_KEY).focus_visible(|s| s.shadow(sizes::ring_in()))
        .on_click(move |_, _, _| crate::skills::common::open_url(&url))
}

/// `.st-stack`: things under one another, 8 apart.
pub fn stack(list: impl IntoIterator<Item = AnyElement>) -> Div { div().flex().flex_col().gap(T::S_2).min_w_0().children(list) }

/// `.st-part`: a part of a page: its head (none where the page has one part),
/// what it holds, and at most one line of words under it.
pub fn part(id: &'static str, title: impl Into<SharedString>, body: impl IntoElement, note: impl Into<SharedString>) -> Part { Part { id, title: title.into(), body: body.into_any_element(), note: note.into(), right: None, button: false } }

#[derive(IntoElement)]
pub struct Part { id: &'static str, title: SharedString, body: AnyElement, note: SharedString, right: Option<AnyElement>, button: bool }
impl Part {
    /// Words at the head's right (`t3`).
    pub fn right(mut self, e: impl IntoElement) -> Self { self.right = Some(e.into_any_element()); self }
    /// A button there: the head stands 8 over the card then.
    pub fn button(mut self, e: impl IntoElement) -> Self { self.button = true; self.right(e) }
}
impl RenderOnce for Part {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let Part { id, title, body, note, right, button } = self;
        let mut head = w::sect(id, title.clone());
        if let Some(r) = right { head = head.right(r); }
        div().flex().flex_col().min_w_0()
            .when(!title.is_empty(), |d| d.child(div().when(!button, |d| d.mb(-T::S_2)).child(head)))
            .child(body)
            .when(!note.is_empty(), |d| d.child(words(note).mt(T::S_2)))
    }
}

/// An icon in a button.
pub fn icon(i: crundi_theme::Ico) -> gpui_component::Icon { w::ico(i, T::IC) }

/// Controls at a row's right, 8 apart (`.st-ctls`).
pub fn ctls(list: impl IntoIterator<Item = AnyElement>) -> Div { div().flex().flex_none().items_center().gap(T::S_2).children(list) }

/// Ask before something that ends or loses a thing; `yes` runs the work with
/// the question's reply (busy until it is done, and it says why it was refused).
pub fn ask(window: &mut Window, cx: &mut App, title: impl Into<SharedString>, body: impl Into<SharedString>, ok: &'static str, danger: bool, yes: impl Fn(w::form::FormReply, &mut Window, &mut App) + 'static) {
    // The action's icon where the web's has one (its `ask` `icon`): Remove a trash can, a sign-out log-out.
    let (ok_icon, ok_ico) = match ok { "Remove" => (Some(crundi_theme::IconName::Trash), None), "Sign out" | "Sign them out" | "Sign it out" => (None, Some(crundi_theme::Ico::LogOut)), _ => (None, None) };
    let f = w::form::Form { title: title.into(), intro: body.into(), ok: ok.into(), ok_icon, ok_ico, danger, ..Default::default() };
    w::form(window, cx, f, move |_, reply, window, cx| yes(reply, window, cx), |_, _, _| {});
}
/// The question's work: a call, then `done`; refused, the question says why.
pub fn answer(reply: w::form::FormReply, cx: &mut App, work: impl FnOnce(&Api) -> ApiResult + Send + 'static, done: impl FnOnce(Value, &mut App) + 'static) {
    go(cx, move |api| meant(work(api)), move |r, cx| match r {
        Ok(v) => { with_window(cx, move |window, cx| reply.done(window, cx)); done(v, cx); }
        Err(e) => reply.refused(why(&e), None, cx),
    });
}

// ─── What two pages have ───

/// Save, in a page's foot.
pub fn save_button<B: Body>(id: &'static str, saving: bool, cx: &mut Context<B>) -> AnyElement {
    if saving { return w::busy(id, "Save", w::Kind::Primary, w::Ctl::Normal).into_any_element(); }
    w::primary(id, "Save").on_click(cx.listener(|b, _, window, cx| b.save(window, cx))).into_any_element()
}

/// Production or Dev, for the server and for this app.
pub fn channel(id: &'static str, dev: bool, desc: impl Into<SharedString>, error: SharedString, pick: impl Fn(bool, &mut Window, &mut App) + 'static) -> w::SetRow {
    w::set_row(id, "Release channel").desc(desc).error(error).control(w::segmented(id, &["Production", "Dev"], dev as usize, move |i, window, cx| pick(*i == 1, window, cx)))
}
/// Nothing ever installs an older version, so leaving production is said
/// before it, not found out after it.
pub fn to_channel(what: &'static str, dev: bool, window: &mut Window, cx: &mut App, go: impl Fn(&mut App) + 'static) {
    // (After the press: the page it changes is the one that is handling it.)
    if !dev { return cx.defer(move |cx| go(cx)); }
    ask(window, cx, format!("Switch {what} to dev releases?"),
        "Dev builds are previews of what is coming and may be less stable.\n\nYou cannot go back to production until a production release newer than your dev build is out: Crundi never installs an older version. A newer production release is always offered on the dev channel too.",
        "Switch to dev", false, move |reply, window, cx| { reply.done(window, cx); go(cx); });
}

/// Restart the server: it is asked, and the page on show is read again once
/// the server answers.
pub fn restart(window: &mut Window, cx: &mut App) {
    ask(window, cx, "Restart the server?", "This ends every running chat and terminal on it. It comes back by itself in a few seconds.", "Restart", true, |reply, _, cx| {
        go(cx, |api| meant(api.post("/api/restart", &json!({}))), move |r, cx| match r {
            Err(e @ ApiError::Status(..)) => reply.refused(why(&e), None, cx),
            // The connection dropping is the restart.
            _ => {
                with_window(cx, move |window, cx| reply.done(window, cx));
                toast_ok(cx, "Restarting\u{2026}");
                back_yet(Instant::now(), 2500, cx);
            }
        });
    });
}
fn back_yet(since: Instant, wait: u64, cx: &mut App) {
    after(cx, wait, move |cx| {
        if since.elapsed().as_secs() > 60 { return toast_error(cx, "The server has not come back. Check it."); }
        go(cx, |api| api.get("/api/auth/methods"), move |r, cx| match r { Ok(_) => super::frame::again(cx), Err(ApiError::SignedOut) => {} Err(_) => back_yet(since, 1500, cx) });
    });
}
