//! Settings' frame: the list of pages beside the page on show, from 760 wide;
//! under that one of them, the page with Back. It opens and keeps the pages,
//! asks "Leave this page?" where one has something not saved, and draws the
//! bar and the foot round the page. `Know` is what the list says beside the
//! names; it is asked for once a sign-in, not on a timer and not at a tab
//! switch.

use super::{pages::{page, Page, PageView, PAGES}, sizes};
use crate::compat::AreaEvent;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Map, Value};
use std::{collections::HashMap, rc::Rc};

// ─── What the list knows ───

/// What the pages' `when` and `news` read.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Know {
    /// `/api/update/status`'s `update`; Null while not known.
    pub server: Value,
    /// The server is the one inside the PC app: it updates with it.
    pub embedded: bool,
    /// `/api/voice/kid` (its `voice-kid` events laid over it); Null while not
    /// known, and where the server has no kid mode.
    pub kid: Value,
    /// This app's own update, as the updater says it.
    pub app: Value,
}

struct KnowH(Entity<Know>);
impl Global for KnowH {}

pub fn know_ent(cx: &mut App) -> Entity<Know> {
    if let Some(h) = cx.try_global::<KnowH>() { return h.0.clone(); }
    let e = cx.new(|_| Know::default());
    cx.set_global(KnowH(e.clone()));
    e
}
/// Read it (in a page's `when` and `news`, in handlers).
pub fn know<R: Default>(cx: &App, f: impl FnOnce(&Know) -> R) -> R { cx.try_global::<KnowH>().map(|h| f(h.0.read(cx))).unwrap_or_default() }
/// Learn something: the list is drawn again only when it is something new.
pub fn learn(cx: &mut App, f: impl FnOnce(&mut Know)) {
    know_ent(cx).update(cx, |k, cx| { let was = k.clone(); f(k); if *k != was { cx.notify(); } });
}

/// Signed in as the owner of the server (not as a collaborator)?
pub fn owner(cx: &App) -> bool { crundi_shell::try_stores(cx).is_none_or(|s| s.session.read(cx).who == "owner") }

/// Ask what the list says beside its names.
fn ask(cx: &mut App) {
    let turn = ent(cx).update(cx, |f, _| { f.asked = true; f.turn += 1; f.turn });
    crundi_shell::call(cx, |api| Ok(json!({ "u": api.get("/api/update/status").unwrap_or(Value::Null), "k": api.get("/api/voice/kid").unwrap_or(Value::Null) })), move |r, cx| {
        let f = ent(cx);
        if f.read(cx).turn != turn { return; }
        let v = r.unwrap_or(Value::Null);
        let ok = |k: &str| v[k]["ok"] == true;
        learn(cx, |n| {
            if ok("u") { n.server = v["u"]["update"].clone(); n.embedded = v["u"]["embedded"] == true; }
            n.kid = if ok("k") { v["k"].clone() } else { Value::Null };
        });
        // (Drawn for the first answer; after it `learn` draws what is new.)
        f.update(cx, |f, cx| if !std::mem::replace(&mut f.told, true) { cx.notify(); });
    });
}

// ─── The frame ───

pub struct Frame {
    /// The page on show.
    cur: Option<&'static str>,
    /// The page to open: once there is a window, and what decides that it is there is known.
    wanted: Option<&'static str>,
    pages: HashMap<&'static str, Rc<dyn PageView>>,
    rows: HashMap<&'static str, FocusHandle>,
    /// List and page side by side; None until it was laid out once.
    wide: Option<bool>,
    shown: bool,
    asked: bool,
    told: bool,
    turn: u64,
    scroll: ScrollHandle,
    nav: Option<Entity<Nav>>,
}

struct FrameH(Entity<Frame>);
impl Global for FrameH {}

pub fn ent(cx: &mut App) -> Entity<Frame> {
    if let Some(h) = cx.try_global::<FrameH>() { return h.0.clone(); }
    let e = cx.new(|_| Frame { cur: None, wanted: None, pages: HashMap::new(), rows: HashMap::new(), wide: None, shown: false, asked: false, told: false, turn: 0, scroll: ScrollHandle::new(), nav: None });
    cx.set_global(FrameH(e.clone()));
    // What becomes known can bring the page that is waited for.
    let k = know_ent(cx);
    e.update(cx, |_, cx| cx.observe(&k, |f, _, cx| if f.wanted.is_some() { cx.notify(); }).detach());
    e
}

/// The page on show, or the one about to be.
pub fn on_show(cx: &mut App) -> Option<&'static str> { let f = ent(cx).read(cx); f.wanted.or(f.cur) }

/// Open a page as soon as it can be (from a handler with no window).
pub fn want(id: &'static str, cx: &mut App) { ent(cx).update(cx, |f, cx| { f.wanted = Some(id); cx.notify(); }); }

fn current(cx: &mut App) -> Option<Rc<dyn PageView>> { let f = ent(cx).read(cx); f.cur.and_then(|id| f.pages.get(id).cloned()) }

/// Go to a page (None: the list alone), after asking when the one on show has
/// something not saved.
pub fn go(to: Option<&'static str>, window: &mut Window, cx: &mut App) {
    let e = ent(cx);
    if e.read(cx).cur == to { e.update(cx, |f, _| f.wanted = None); return; }
    let Some(p) = current(cx).filter(|p| p.dirty(cx)) else { return put(to, window, cx) };
    e.update(cx, |f, _| f.wanted = None);
    let words = p.lost(cx);
    w::leave(window, cx, words.as_deref(), move |yes, window, cx| if yes { p.forget(cx); put(to, window, cx); });
}

fn put(to: Option<&'static str>, window: &mut Window, cx: &mut App) {
    let e = ent(cx);
    if let Some(p) = current(cx) { p.left(cx); }
    let made = to.and_then(page).map(|p| (p.id, e.read(cx).pages.get(p.id).cloned().unwrap_or_else(|| Rc::from((p.make)(window, cx)))));
    e.update(cx, |f, cx| {
        f.wanted = None;
        f.cur = to;
        if let Some((id, p)) = &made { f.pages.insert(*id, p.clone()); }
        cx.notify();
    });
    if let Some((_, p)) = made { p.opened(cx); }
}

/// The page waited for, if it can be opened now; side by side with nothing
/// open, the first of the list.
fn settle(window: &mut Window, cx: &mut App) {
    let e = ent(cx);
    let (wanted, cur, wide, told) = { let f = e.read(cx); (f.wanted, f.cur, f.wide == Some(true), f.told) };
    if let Some(p) = wanted.and_then(page) {
        if (p.when)(cx) { return go(Some(p.id), window, cx); }
        if !told { return; }
        e.update(cx, |f, _| f.wanted = None);
    }
    if cur.is_none() && wide && let Some(p) = PAGES.iter().find(|p| (p.when)(cx)) { put(Some(p.id), window, cx); }
}

/// Out of a step further in, then to the list where it is not beside the page.
/// False: there was nowhere to go back to.
pub fn back(window: &mut Window, cx: &mut App) -> bool {
    if let Some(p) = current(cx).filter(|p| p.step(cx).is_some()) { p.up(window, cx); return true; }
    let f = ent(cx).read(cx);
    if f.wide != Some(false) || f.cur.is_none() { return false; }
    go(None, window, cx);
    true
}

/// The tab came on show or went. Back on it, what the list and the page say is
/// read again, as when a page is opened (`PageView::opened`); not where
/// something is changed and not saved, nor in a step further in.
pub fn show(on: bool, cx: &mut App) {
    let e = ent(cx);
    let was = e.update(cx, |f, _| std::mem::replace(&mut f.shown, on));
    if on && !was {
        ask(cx);
        if let Some(p) = current(cx).filter(|p| !p.dirty(cx) && p.step(cx).is_none()) { p.opened(cx); }
    }
    if was && !on && let Some(p) = current(cx) { p.hidden(cx); }
}

/// An event, for the pages made so far.
pub fn event(ev: &AreaEvent, cx: &mut App) {
    match ev {
        AreaEvent::Server("voice-kid", v) => learn(cx, |k| match (&mut k.kid, v) {
            (Value::Object(k), Value::Object(v)) => k.extend(v.clone()),
            (k, v) => *k = (*v).clone(),
        }),
        AreaEvent::Connected(true) => if ent(cx).read(cx).asked { ask(cx); },
        _ => {}
    }
    for p in made(cx) { p.event(ev, cx); }
}

pub fn project(alias: &str, cx: &mut App) { for p in made(cx) { p.project(alias, cx); } }

/// Every page made so far, the one on show first.
fn made(cx: &mut App) -> Vec<Rc<dyn PageView>> {
    let f = ent(cx).read(cx);
    f.cur.iter().chain(f.pages.keys().filter(|k| Some(**k) != f.cur)).filter_map(|k| f.pages.get(k).cloned()).collect()
}

/// Signed out: nothing of it is another person's to see.
pub fn forget(cx: &mut App) {
    if let Some(p) = current(cx) { p.left(cx); }
    ent(cx).update(cx, |f, cx| { f.cur = None; f.wanted = None; f.pages.clear(); f.asked = false; f.told = false; f.turn += 1; cx.notify(); });
    learn(cx, |k| { let app = std::mem::take(&mut k.app); *k = Know { app, ..Default::default() }; });
}

/// The server came back: what the list and the page on show say is asked again
/// (what is typed stays), the other pages when they are opened.
pub fn again(cx: &mut App) {
    if ent(cx).read(cx).asked { ask(cx); }
    for p in made(cx) { p.stale(cx); }
    if let Some(p) = current(cx) { p.opened(cx); }
}

/// What `id` shows is old: it is read when it is opened next.
pub fn stale(id: &str, cx: &mut App) { let p = ent(cx).read(cx).pages.get(id).cloned(); if let Some(p) = p { p.stale(cx); } }

/// What another area put in a slot changed: the page on show is drawn again.
pub fn parts_changed(cx: &mut App) {
    let Some(e) = cx.try_global::<FrameH>().map(|h| h.0.clone()) else { return };
    let f = e.read(cx);
    if let Some(p) = f.cur.and_then(|id| f.pages.get(id).cloned()) { cx.notify(p.view().entity_id()); }
}

/// The driver: `id`'s page, made and read as if it was opened, but not shown.
pub fn have(id: &str, window: &mut Window, cx: &mut App) {
    let Some(p) = page(id).filter(|p| !ent(cx).read(cx).pages.contains_key(p.id)) else { return };
    let v: Rc<dyn PageView> = Rc::from((p.make)(window, cx));
    ent(cx).update(cx, |f, _| f.pages.insert(p.id, v.clone()));
    v.opened(cx);
    v.left(cx);
}

/// The driver: a control of the page on show, else of another one made.
pub fn act(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> bool { made(cx).iter().any(|p| p.act(name, args, window, cx)) }

pub fn state(cx: &mut App) -> Value {
    let f = ent(cx).read(cx);
    let list: Vec<Value> = PAGES.iter().filter(|p| (p.when)(cx)).map(|p| json!({ "id": p.id, "title": p.title, "news": (p.news)(cx).map(|s| s.to_string()) })).collect();
    json!({ "page": f.cur, "wide": f.wide, "list": list, "notice": notice_words(cx), "dirty": f.cur.and_then(|c| f.pages.get(c)).is_some_and(|p| p.dirty(cx)),
        "pages": f.pages.iter().map(|(k, p)| (k.to_string(), p.state(cx))).collect::<Map<_, _>>() })
}

impl Render for Frame {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings");
        if self.wanted.is_some() || (self.cur.is_none() && self.wide == Some(true)) { window.defer(cx, settle); }
        let nav = self.nav.get_or_insert_with(|| { let me = cx.entity(); cx.new(|cx| Nav::new(&me, cx)) }).clone();
        for p in PAGES { self.rows.entry(p.id).or_insert_with(|| cx.focus_handle().tab_index(0).tab_stop(true)); }
        let full = || StyleRefinement::default().size_full();
        let on = self.cur.and_then(page).and_then(|p| self.pages.get(p.id).map(|v| (p, v.clone())));
        let mut cols = w::cols("settings-cols", self.cur.is_some(), &self.scroll, move |_, _, _| AnyView::from(nav).cached(full()),
            move |both, window, cx| match on { Some((p, v)) => detail(p, v, both, window, cx).into_any_element(), None => div().into_any_element() }).nav().list_scrolls();
        if let Some(h) = self.cur.and_then(|id| self.rows.get(id)) { cols = cols.back_to(h); }
        let wide = self.wide;
        div().relative().flex().flex_col().size_full().bg(T::bg0())
            // How wide it stands, told once it is laid out.
            .child(canvas(move |b, _, cx| {
                let now = Some(w::cols_beside(b.size.width));
                if now != wide { cx.defer(move |cx| ent(cx).update(cx, |f, cx| if f.wide != now { f.wide = now; cx.notify(); })); }
            }, |_, _, _, _| {}).absolute().size_full())
            .child(cols)
    }
}

/// The page with what stands round it.
fn detail(p: &'static Page, v: Rc<dyn PageView>, both: bool, window: &mut Window, cx: &mut App) -> impl IntoElement + use<> {
    let (step, tools, foot) = (v.step(cx), v.tools(window, cx), v.foot(window, cx));
    let further = step.is_some();
    let body = div().flex_1().w_full().min_w_0().min_h_0().child(v.view().cached(StyleRefinement::default().size_full()));
    let mut page = w::view_page(SharedString::from(format!("settings-{}", p.id))).body(body).alone(!both);
    if !both || further || !tools.is_empty() {
        let title = match step {
            Some(s) => w::crumbs("settings-crumbs", None, vec![w::crumb(p.title, |window, cx| { back(window, cx); }), w::crumb_here(s)]).into_any_element(),
            None => div().min_w_0().truncate().text_size(T::TX).line_height(relative(T::LH)).font_weight(T::W_500).child(p.title).into_any_element(),
        };
        page = page.bar(w::page_bar()
            .when(!both && !further, |d| d.child(w::icon_button("settings-back", IconName::ArrowLeft, "Back").on_click(|_, window, cx| { back(window, cx); })))
            .child(title).child(w::bar_space()).child(div().flex().flex_none().items_center().gap(T::S_2).children(tools)));
    }
    if !both || further { page = page.back(|window, cx| { back(window, cx); }); }
    for b in foot { page = page.foot(b); }
    page
}

// ─── The list ───

/// A version the server can take now is a notice over the list.
fn notice_words(cx: &App) -> Option<String> {
    know(cx, |k| { let u = &k.server; (u["available"] == true && u["blocker"].as_str().unwrap_or("").is_empty() && u["applying"] != true).then(|| format!("Crundi {} is available", u["latest"].as_str().unwrap_or(""))) })
}

struct Nav { frame: Entity<Frame>, _subs: Vec<Subscription> }

impl Nav {
    fn new(frame: &Entity<Frame>, cx: &mut Context<Self>) -> Self {
        let (k, caps) = (know_ent(cx), crundi_shell::caps::entity(cx));
        Nav { _subs: vec![cx.observe(frame, |_, _, cx| cx.notify()), cx.observe(&k, |_, _, cx| cx.notify()), cx.observe(&caps, |_, _, cx| cx.notify())], frame: frame.clone() }
    }
}

impl Render for Nav {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-list");
        let f = self.frame.read(cx);
        let beside = f.wide != Some(false);
        let shown: Vec<&'static Page> = PAGES.iter().filter(|p| (p.when)(cx)).collect();
        let mut list = div().id("settings-list").role(Role::Navigation).aria_label("Settings").size_full().min_h_0().flex().flex_col().overflow_y_scroll().track_scroll(&f.scroll)
            .map(|d| if beside { d.p(T::S_2) } else { d.pb(T::S_6) });
        if let Some(t) = notice_words(cx) {
            list = list.child(div().flex_none().map(|d| if beside { d.pb(T::S_1) } else { d.pt(T::S_3).px(T::S_3) })
                .child(w::notice("settings-news", w::Tone::Info, t).icon(Ico::Download).action("Open", None, |window, cx| go(Some("server"), window, cx))));
        }
        let mut group = None;
        for (i, p) in shown.iter().enumerate() {
            let first = group != Some(p.group);
            if first {
                group = Some(p.group);
                // A group of one page with the same name would say it twice.
                let named = !p.group.is_empty() && !(p.group == p.title && shown.iter().filter(|x| x.group == p.group).count() == 1);
                list = list.child(if named {
                    div().flex_none().flex().items_end().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3())
                        .map(|d| if beside { d.h(sizes::GROUP_H).px(T::S_2).pb(T::S_1) } else { d.h(sizes::GROUP_H_ALONE).px(T::S_4).pb(sizes::GROUP_PB_ALONE) }).child(p.group)
                } else { div().flex_none().h(if beside { T::S_3 } else { T::S_4 }) });
            }
            list = list.child(row(p, i, beside, beside && f.cur == Some(p.id), !beside && !first, f.rows.get(p.id), cx));
        }
        div().relative().size_full().min_h_0().text_color(T::t1()).child(list).child(w::bar_over("settings-list-y", &f.scroll))
    }
}

/// A page's row (`.ds-row--click.st-row`).
#[allow(clippy::too_many_arguments)]
fn row(p: &'static Page, i: usize, beside: bool, on: bool, line: bool, keys: Option<&FocusHandle>, cx: &App) -> Stateful<Div> {
    let news = (p.news)(cx);
    let (ic, tx) = if beside { (T::IC_TAB, T::TX) } else { (sizes::ROW_IC_ALONE, sizes::ROW_TX_ALONE) };
    div().id(("settings-row", i)).relative().flex().flex_none().items_center().w_full().min_w_0().cursor_pointer().text_size(tx).line_height(relative(T::LH))
        .map(|d| if beside { d.gap(T::S_2).min_h(T::H_CTL).py(T::S_05).px(T::S_2).rounded(T::R_CTL) } else { d.gap(T::S_3).min_h(sizes::ROW_H_ALONE).py(T::S_2).px(T::S_4) })
        .when(line, |d| d.border_t_1().border_color(T::line()))
        .map(|d| if on { d.bg(T::bg3()) } else { d.hover(|s| s.bg(T::bg2())).active(|s| s.bg(T::bg3())) })
        .role(Role::Button).aria_label(p.title).focus_visible(|s| s.shadow(sizes::ring_in())).when_some(keys, |d, f| d.track_focus(f))
        .on_click(move |_, window, cx| match p.act { Some(f) => f(cx), None => go(Some(p.id), window, cx) })
        .child(div().flex_none().flex().text_color(if beside { T::t3() } else { T::t2() }).child(w::ico(p.icon, ic)))
        .child(div().flex_1().min_w_0().flex().flex_col().child(div().relative().min_w_0().child(w::find::mark(p.title)).child(div().truncate().child(p.title)))
            .when_some(news, |d, t| d.child(div().min_w_0().truncate().text_size(T::TX_META).line_height(relative(sizes::NEWS_LH)).text_color(T::t2()).child(t))))
        .when(!beside, |d| d.child(div().flex_none().flex().text_color(T::t3()).child(w::ico(if p.act.is_some() { Ico::ExternalLink } else { Ico::ChevronRight }, sizes::ROW_GO))))
}
