//! A container's page over its list: where one is, its state, what can be
//! done; Overview, Logs, Stats, Shell and Inspect. Esc or the way back
//! returns to the list where it was.

use super::{containers, fmt::{self}, forwards, kit::{self, arr, enc, s as ss, t}, logs, overview, seg, shell, sizes, stats, store::{self, Docker, V}};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::*;
use serde_json::Value;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Tab { #[default] Overview, Logs, Stats, Shell, Inspect }
impl Tab {
    pub const ALL: [Tab; 5] = [Tab::Overview, Tab::Logs, Tab::Stats, Tab::Shell, Tab::Inspect];
    pub fn key(self) -> &'static str { ["overview", "logs", "stats", "shell", "inspect"][self as usize] }
    fn label(self) -> &'static str { ["Overview", "Logs", "Stats", "Shell", "Inspect"][self as usize] }
    pub fn of(key: &str) -> Option<Tab> { Tab::ALL.into_iter().find(|t| t.key() == key) }
}

/// The container whose page is open.
pub struct Open {
    pub id: String,
    /// It as a list says it, and all of it (`overview`, `inspect`).
    pub c: Option<Value>,
    pub data: Option<Value>,
    pub err: Option<w::LoadError>,
    pub tab: Tab,
    pub log: Entity<w::LogPane>,
    /// The last line of each stream, not ended yet.
    pub part: [String; 2],
    pub log_ref: Option<String>,
    pub log_started: bool,
    /// What the shell's bar says of one that ended.
    pub shell_said: Option<String>,
    pub inspect: Entity<w::LogView>,
    pub labels_open: bool,
    /// Reads counted: a late answer is not laid over a later one.
    n: u64,
}

/// The most lines of Inspect: all of them.
const INSPECT_MAX: usize = 100_000;

fn name_of(o: &Open) -> String { o.c.as_ref().map(|c| ss(c, "name")).unwrap_or_else(|| o.id.clone()) }
pub fn running(c: &Value) -> bool { t(c, "running") || ss(c, "state") == "running" }

pub fn current(cx: &mut App) -> Option<Entity<Open>> { store::read(cx, |s| s.open.clone()) }
/// The container on the open page.
pub fn container(cx: &mut App) -> Option<Value> { current(cx).and_then(|o| o.read(cx).c.clone()) }
/// Is it still the open one?
pub fn here(o: &Entity<Open>, cx: &mut App) -> bool { current(cx).is_some_and(|x| x == *o) }
/// Change it, and tell its page.
pub fn upd<R>(o: &Entity<Open>, cx: &mut App, f: impl FnOnce(&mut Open) -> R) -> R { o.update(cx, |o, cx| { let r = f(o); cx.notify(); r }) }

pub fn open(id: &str, window: &mut Window, cx: &mut App) {
    if id.is_empty() { return; }
    let first = current(cx).is_none();
    let back = if first { window.focused(cx) } else { store::read(cx, |s| s.back_to.clone()) };
    leave(cx);
    let c = store::from(V::Containers, cx, |h| h.all().find(|c| ss(c, "id") == id || ss(c, "name") == id).cloned());
    let o = cx.new(|cx| Open {
        id: id.into(), c, data: None, err: None, tab: Tab::Overview, part: Default::default(), log_ref: None, log_started: false, shell_said: None, labels_open: false, n: 0,
        log: cx.new(|cx| w::LogPane::new("Log", true, true, window, cx)), inspect: cx.new(|cx| w::LogView::new("Inspect", cx).max(INSPECT_MAX)),
    });
    let hub = store::ent(cx);
    let page = cx.new(|cx| Page::new(hub, o.clone(), window, cx));
    store::upd(cx, |s| { s.open = Some(o.clone()); s.page = Some(page.into()); s.back_to = back; });
    fetch(o, cx);
}

/// All of it, read.
fn fetch(o: Entity<Open>, cx: &mut App) {
    let id = o.read(cx).id.clone();
    let n = upd(&o, cx, |o| { o.err = None; o.n += 1; o.n });
    kit::go(cx, move |api| kit::meant(api.get(&format!("/api/docker/containers/detail?id={}", enc(&id)))), move |r, cx| {
        if !here(&o, cx) || o.read(cx).n != n { return; }
        match r {
            Err(e) => upd(&o, cx, |o| o.err = Some(if kit::missing(&e) { w::LoadError::Missing } else { w::LoadError::Said(kit::why(&e).into()) })),
            Ok(d) => {
                lay(&o, d, cx);
                let tab = o.read(cx).tab;
                select(tab, cx);
                store::load_forwards(cx);
            }
        }
    });
}

/// An answer that says the same draws nothing.
fn lay(o: &Entity<Open>, d: Value, cx: &mut App) {
    if o.read(cx).data.as_ref() == Some(&d) { return; }
    let c = d["container"].clone();
    let json = serde_json::to_string_pretty(&d["inspect"]).unwrap_or_default();
    let view = upd(o, cx, |o| { if !ss(&c, "id").is_empty() { o.id = ss(&c, "id"); } o.c = Some(c); o.data = Some(d); o.inspect.clone() });
    view.update(cx, |v, cx| {
        // It is read from its start.
        if v.buf().is_empty() { v.set_follow(false, cx); }
        v.set(&json, cx);
    });
}

/// What runs for the page ends with it.
fn leave(cx: &mut App) {
    logs::rest(cx);
    shell::close(cx);
    if store::read(cx, |s| s.open.is_some()) { store::upd(cx, |s| { s.open = None; s.page = None; }); }
}

/// The page goes, and the keys go back to the row it came from.
pub fn close(cx: &mut App) {
    let Some(o) = current(cx) else { return };
    let id = o.read(cx).id.clone();
    leave(cx);
    let v = store::read(cx, |s| s.view);
    let row = if v == V::Containers { store::from(v, cx, |h| h.keys.get(&id).cloned()) } else { None };
    let last = store::quiet(cx, |s| s.back_to.take());
    if let Some(k) = row.or(last) { cx.defer(move |cx| kit::with_window(cx, |window, cx| k.focus(window, cx))); }
}
/// Back to the list, read again.
pub fn back(cx: &mut App) { if current(cx).is_some() { close(cx); store::reload(cx); } }

pub fn select(tab: Tab, cx: &mut App) {
    let Some(o) = current(cx) else { return };
    if o.read(cx).tab != tab { upd(&o, cx, |o| o.tab = tab); }
    if o.read(cx).data.is_none() { return; }
    match tab {
        Tab::Logs if !o.read(cx).log_started => logs::follow(cx),
        Tab::Shell if !shell::is_open(cx) && o.read(cx).shell_said.is_none() => shell::open(cx),
        _ => {}
    }
}

/// The tab shows again with this page open.
pub fn seen(cx: &mut App) {
    let Some(o) = current(cx) else { return };
    if o.read(cx).data.is_none() { return fetch(o, cx); }
    let tab = o.read(cx).tab;
    select(tab, cx);
    refresh(false, None, cx);
}

/// Something was done to a container: its page is read again, or the list.
pub fn changed(id: &str, verb: &'static str, cx: &mut App) {
    if current(cx).is_some_and(|o| o.read(cx).id == id) { refresh(true, Some(verb), cx) } else { store::reload(cx) }
}

/// Its state, read again. Overview and Inspect follow when it moved, or when
/// something was done to it (`force`), so they do not say "running" with the
/// old start time after a Stop.
pub fn refresh(force: bool, then: Option<&'static str>, cx: &mut App) { ask(force, then, None, cx) }
fn ask(force: bool, then: Option<&'static str>, one: Option<w::Asked>, cx: &mut App) {
    let Some(o) = current(cx) else { return };
    if o.read(cx).data.is_none() || crundi_shell::api(cx).is_none() { return; }
    let n = o.update(cx, |o, _| { o.n += 1; o.n });
    kit::go(cx, |api| kit::meant(api.get("/api/docker/containers")), move |r, cx| {
        drop(one);
        let Ok(d) = r else { return };
        if !here(&o, cx) || o.read(cx).n != n { return; }
        let id = o.read(cx).id.clone();
        let Some(c) = arr(&d, "containers").into_iter().find(|c| ss(c, "id") == id).cloned() else {
            let name = o.read(cx).c.as_ref().map(|c| ss(c, "name")).unwrap_or("The container".into());
            kit::info(cx, &format!("{name} is gone"));
            return back(cx);
        };
        let was = o.read(cx).c.clone().unwrap_or_default();
        let state = |c: &Value| (ss(c, "state"), t(c, "running"), ss(c, "health"));
        let (moved, came, live) = (state(&was) != state(&c), running(&c) != running(&was), running(&c));
        if was != c { upd(&o, cx, |o| o.c = Some(c)); }
        if came && live && o.read(cx).tab == Tab::Shell && !shell::is_open(cx) { shell::open(cx); }
        if moved || force { reread(o.clone(), cx); }
        // What it said and what ran in it ended with it: both begin again.
        if matches!(then, Some("start" | "restart" | "unpause")) && o.read(cx).log_started { logs::follow(cx); }
        if matches!(then, Some("start" | "restart")) && o.read(cx).tab == Tab::Shell { shell::open(cx); }
    });
}
fn reread(o: Entity<Open>, cx: &mut App) {
    let (id, n) = (o.read(cx).id.clone(), o.read(cx).n);
    kit::go(cx, move |api| kit::meant(api.get(&format!("/api/docker/containers/detail?id={}", enc(&id)))), move |r, cx| {
        if let Ok(d) = r && here(&o, cx) && o.read(cx).n == n && d.get("container").is_some_and(|c| !c.is_null()) { lay(&o, d, cx); }
    });
}

// ─── The page ───

pub struct Page { hub: Entity<Docker>, open: Entity<Open>, keys: [FocusHandle; 5], focus: FocusHandle, inside: Option<FocusHandle>, scroll: ScrollHandle, stats: Entity<stats::Stats>, watch: w::Watch, _subs: Vec<Subscription> }

impl Page {
    fn new(hub: Entity<Docker>, open: Entity<Open>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let f = hub.read(cx).at(V::Forwards).clone();
        // It took its list's place, and the keys with it.
        let focus = cx.focus_handle();
        let to = focus.clone();
        window.defer(cx, move |window, cx| to.focus(window, cx));
        let subs = vec![cx.observe_in(&open, window, |_, _, window, cx| { cx.notify(); hold(window, cx); }), cx.observe(&hub, |_, _, cx| cx.notify()), cx.observe(&f, |_, _, cx| cx.notify())];
        let id = open.read(cx).c.as_ref().map(|c| ss(c, "id")).unwrap_or_else(|| open.read(cx).id.clone());
        let numbers = stats::of(&id, &hub, cx);
        let stats = cx.new(|cx| stats::Stats::new(numbers, hub.clone(), window, cx));
        Page { keys: std::array::from_fn(|_| cx.focus_handle()), focus, inside: None, scroll: ScrollHandle::new(), stats, watch: w::watch(V::Stacks.every().unwrap_or_default(), window, cx, |one, cx| ask(false, None, Some(one), cx)), hub, open, _subs: subs }
    }

    fn bar(&self, o: &Open, step: f32, window: &mut Window, cx: &mut App) -> Div {
        let list = self.hub.read(cx).view.label();
        let wide = step >= sizes::COLS_FROM;
        let mut bar = w::page_bar().gap(T::S_2).child(div().flex().flex_shrink(1.).min_w_0().child(w::crumbs("docker-here", None, vec![w::crumb(list, |_, cx| back(cx)).tip("Back to the list"), w::crumb_here(name_of(o))])));
        let Some(c) = o.c.as_ref() else { return bar };
        if wide {
            let words = ss(c, "status");
            bar = bar.child(div().flex().flex_shrink(1.).items_center().gap(sizes::STATE_GAP).min_w_0().text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t2())
                .child(w::status_dot(fmt::dot_of(c), false)).child(w::find::mark(words.clone())).child(div().min_w_0().truncate().child(words)));
        }
        let id = o.id.clone();
        let acts = shown(c, wide);
        let btns: Vec<AnyElement> = containers::verbs(c).into_iter().filter(|v| acts.contains(&v.0)).map(|(verb, label, icon)| {
            let id = id.clone();
            let kind = if matches!(verb, "start" | "unpause") { w::Kind::Primary } else { w::Kind::Default };
            w::small_button(ElementId::Name(format!("docker-do-{verb}").into()), label, Some(icon), kind).flex_none().on_click(move |_, window, cx| containers::do_it(&id, verb, window, cx)).into_any_element()
        }).collect();
        let more = seg::more("docker-page-more", page_menu, |what, window, cx| page_pick(&what, window, cx), window, cx);
        bar.child(w::bar_space()).children(btns).child(more)
    }
}

/// Stop becomes Start: the page keeps the keys when the button that had them went.
pub fn hold(window: &mut Window, cx: &mut App) {
    let Some(p) = store::read(cx, |s| s.page.clone()).and_then(|p| p.downcast::<Page>().ok()) else { return };
    window.on_next_frame(move |window, cx| {
        let p = p.read(cx);
        if p.inside.is_some() && window.focused(cx) == p.inside && !p.focus.contains_focused(window, cx) { let to = p.focus.clone(); to.focus(window, cx); }
    });
}

/// A sheet over the page is gone: `back` has the keys again, or the page where
/// that is not drawn any more (a shell that opened just before the sheet did).
pub fn home(back: &FocusHandle, window: &mut Window, cx: &mut App) {
    back.focus(window, cx);
    let Some(p) = store::read(cx, |s| s.page.clone()).and_then(|p| p.downcast::<Page>().ok()) else { return };
    window.on_next_frame(move |window, cx| {
        let to = p.read(cx).focus.clone();
        if !w::modal_open(cx) && !to.contains_focused(window, cx) { to.focus(window, cx); }
    });
}

/// The verbs that stand in the bar; the others are behind its "…".
fn shown(c: &Value, wide: bool) -> &'static [&'static str] {
    match (ss(c, "state").as_str(), wide) { ("running", true) => &["stop", "restart", "pause"], ("running", _) => &["stop"], ("paused", true) => &["unpause", "stop"], ("paused", _) => &["unpause"], _ => &["start"] }
}
pub fn page_menu(cx: &mut App) -> Vec<w::MenuRow> {
    let Some(c) = container(cx) else { return vec![] };
    let wide = store::read(cx, |s| s.wide(sizes::COLS_FROM));
    let mut out = containers::verb_rows(&c, shown(&c, wide));
    let own = vec![w::MenuRow::item("refresh", "Refresh").icon(IconName::RefreshCw), containers::rename_row()];
    out.extend(if out.is_empty() { own } else { containers::apart(own) });
    out.extend(containers::apart(containers::end_rows(&c)));
    out
}
pub fn page_pick(what: &str, window: &mut Window, cx: &mut App) {
    if what == "refresh" { return refresh(false, None, cx); }
    if let Some(o) = current(cx) { let id = o.read(cx).id.clone(); containers::do_it(&id, what, window, cx); }
}

impl Render for Page {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("docker-page");
        if self.focus.contains_focused(window, cx) { self.inside = window.focused(cx); }
        let open = self.open.clone();
        let step = self.hub.read(cx).step;
        open.update(cx, |o, cx| {
            let bar = self.bar(o, step, window, cx);
            let full = step < sizes::STEPS[0];
            let tabs = div().flex().flex_none().min_w_0().px(if full { T::S_3 } else { T::S_4 }).py(T::S_2).border_b_1().border_color(T::line())
                .child(seg::seg("docker-tabs", "Container", Tab::ALL.into_iter().map(|t| (t.label(), String::new())).collect(), o.tab as usize, full, &self.keys, |i, _, cx| select(Tab::ALL[i], cx), window));
            let body = self.body(o, step, window, cx);
            div().id("docker-page").track_focus(&self.focus).relative().size_full().child(self.watch.mark())
                // Esc, once nothing inside took it (the shell does, and a filter with words).
                .on_key_down(|e: &KeyDownEvent, _, cx| if e.keystroke.key == "escape" && !e.keystroke.modifiers.modified() { cx.stop_propagation(); back(cx); })
                .child(w::view_page("docker-container").bar(div().flex().flex_col().flex_none().w_full().child(bar).child(tabs)).body(div().flex().flex_col().flex_1().min_w_0().min_h_0().child(body)))
        })
    }
}

impl Page {
    fn body(&self, o: &Open, step: f32, window: &mut Window, cx: &mut App) -> AnyElement {
        let full = |e: AnyElement| div().flex().flex_col().flex_1().min_w_0().min_h_0().child(e).into_any_element();
        let Some(d) = &o.data else {
            let e = match &o.err {
                None => w::loading("Loading the container").into_any_element(),
                Some(w::LoadError::Missing) => w::empty_state("This server does not support a container’s page").icon(Ico::Docker).into_any_element(),
                Some(w::LoadError::Said(e)) => { let o = self.open.clone(); w::failed("docker-page-err", if e.is_empty() { "Could not open it".into() } else { e.clone() }, Some(w::act(move |_, cx| fetch(o.clone(), cx)))).into_any_element() }
            };
            return full(div().p(T::S_4).child(e).into_any_element());
        };
        match o.tab {
            Tab::Overview => {
                let c = o.c.as_ref().map(|c| (ss(c, "name"), ss(c, "service"), ss(c, "project"))).unwrap_or_default();
                let ports = store::from(V::Forwards, cx, |h| overview::ports(&d["overview"], h));
                let mut p = w::view_page("docker-overview").scroll(&self.scroll);
                for e in overview::sections(&d["overview"], ports, c, o.labels_open, step >= sizes::COLS_FROM) { p = p.section(e); }
                full(p.into_any_element())
            }
            Tab::Logs => full(AnyView::from(o.log.clone()).cached(StyleRefinement::default().size_full()).into_any_element()),
            Tab::Stats => full(AnyView::from(self.stats.clone()).cached(StyleRefinement::default().size_full()).into_any_element()),
            Tab::Shell => shell::pane(o, window, cx),
            Tab::Inspect => div().flex().flex_1().min_w_0().min_h_0().pt(T::S_3).px(T::S_4).pb(T::S_4).child(w::output_box(&o.inspect).fill()).into_any_element(),
        }
    }
}

/// "Add forward" beside a port of this container.
pub fn add_forward(port: u16, c: (String, String, String), window: &mut Window, cx: &mut App) { forwards::ask_add(port, Some((c.0, c.1)), c.2, window, cx) }
pub fn toggle_labels(cx: &mut App) { if let Some(o) = current(cx) { upd(&o, cx, |o| o.labels_open = !o.labels_open); } }
