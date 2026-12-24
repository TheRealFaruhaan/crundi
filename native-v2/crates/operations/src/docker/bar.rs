//! The tab's bar: the views across it (or in a select), the engine's version,
//! the filter, the view's own button, and the clean-ups behind "…".

use super::{fmt::{plural, PRUNES}, forwards, seg, sizes, store::{self, Docker, V}, system, things};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

/// What it draws. Told the same again, it is not drawn.
#[derive(Clone, PartialEq, Default)]
struct Look { view: V, n: [Option<usize>; 7], engine: String, step: f32, adds: bool }

pub struct Bar { hub: Entity<Docker>, pub search: Entity<w::BarSearch>, keys: [FocusHandle; 7], look: Look, _subs: Vec<Subscription> }

/// A narrow tab's filter is a button, and its field a row of its own.
pub fn narrow(step: f32) -> bool { step < sizes::STEPS[0] }

impl Bar {
    pub fn new(hub: Entity<Docker>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let filter = |hub: &Entity<Docker>, cx: &App| { let s = hub.read(cx); s.at(s.view).read(cx).filter.clone() };
        let words = filter(&hub, cx);
        let search = cx.new(|cx| w::BarSearch::with("Filter", &words, window, cx));
        let mut subs = vec![
            // Another view has its own words.
            cx.observe_in(&hub, window, move |b: &mut Bar, hub, window, cx| {
                let was = b.look.view;
                b.told(cx);
                if hub.read(cx).view == was { return; }
                let words = filter(&hub, cx);
                if b.search.read(cx).value().as_ref() != words { b.search.update(cx, |s, cx| s.set_value(&words, window, cx)); }
            }),
            cx.subscribe(&search, |_, _, said: &w::SearchSaid, cx| { let v = store::read(cx, |s| s.view); store::set_filter(v, &said.0, cx); }),
            cx.observe(&search, |_, _, cx| cx.notify()),
        ];
        let held = hub.read(cx).held.clone();
        subs.extend(held.iter().map(|h| cx.observe(h, |b: &mut Bar, _, cx| b.told(cx))));
        let mut b = Bar { hub, search, keys: std::array::from_fn(|_| cx.focus_handle()), look: Look::default(), _subs: subs };
        b.told(cx);
        b
    }

    fn told(&mut self, cx: &mut Context<Self>) {
        let s = self.hub.read(cx);
        let f = s.at(V::Forwards).read(cx);
        let now = Look { view: s.view, n: s.counts(cx), engine: s.engine(), step: s.step, adds: f.rows.is_some() && f.err != Some(w::LoadError::Missing) };
        if now != self.look { self.look = now; cx.notify(); }
    }
}

/// The view's own button: its words, its icon.
fn primary(l: &Look) -> Option<(&'static str, IconName)> {
    match l.view { V::Images => Some(("Pull", IconName::Download)), V::Forwards if l.adds => Some(("Add forward", IconName::Plus)), _ => None }
}
fn press(v: V, window: &mut Window, cx: &mut App) { if v == V::Images { things::ask_pull("", window, cx) } else { forwards::ask_add(0, None, String::new(), window, cx) } }

/// What is behind the bar's "…".
pub fn menu_rows(cx: &mut App) -> Vec<w::MenuRow> {
    let (v, step) = store::read(cx, |s| (s.view, s.step));
    let mut out = vec![w::MenuRow::item("refresh", "Refresh").icon(IconName::RefreshCw)];
    let adds = store::from(V::Forwards, cx, |f| f.rows.is_some() && f.err != Some(w::LoadError::Missing));
    if step < sizes::PRIMARY_FROM {
        if v == V::Images { out.push(w::MenuRow::item("own", "Pull an image…").icon(IconName::Download)); }
        if v == V::Forwards && adds { out.push(w::MenuRow::item("own", "Add a forward…").icon(IconName::Plus)); }
    }
    let clean: &[&str] = match v {
        V::Containers => &["containers"], V::Images => &["images", "images-all"], V::Volumes => &["volumes"], V::Networks => &["networks"],
        V::System => &["containers", "images-all", "volumes", "networks", "build"], _ => &[],
    };
    let mut ends: Vec<w::MenuRow> = clean.iter().filter_map(|k| PRUNES.iter().find(|p| p.kind == *k)).map(|p| w::MenuRow::item(format!("prune:{}", p.kind), p.label).icon(IconName::Trash).danger()).collect();
    if v == V::Forwards {
        let n = forwards::orphans(cx).len();
        ends.push(if n > 0 { w::MenuRow::item("orphans", format!("Remove {}…", plural(n, "orphaned forward"))).icon(IconName::Trash).danger() }
            else { w::cannot(w::MenuRow::item("orphans", "Remove orphaned forwards…").icon(IconName::Trash).danger(), "Every forward has something behind it") });
    }
    if !ends.is_empty() { let r = ends.remove(0).sep(); ends.insert(0, r); }
    out.extend(ends);
    out
}
pub fn menu_pick(id: &str, window: &mut Window, cx: &mut App) {
    match id {
        "refresh" => store::refresh(cx),
        "own" => { let v = store::read(cx, |s| s.view); press(v, window, cx); }
        "orphans" => forwards::ask_remove_orphans(window, cx),
        _ => if let Some(k) = id.strip_prefix("prune:") { system::ask_prune(k, window, cx); }
    }
}

impl Render for Bar {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("docker-bar");
        let l = self.look.clone();
        let on = l.view as usize;
        let pick = |i: usize, _: &mut Window, cx: &mut App| store::set_view(V::ALL[i], cx);
        let views = if l.step >= sizes::SEG_FROM {
            let n = |i: usize| if l.step >= sizes::COUNTS_FROM { l.n[i].map(|n| n.to_string()).unwrap_or_default() } else { String::new() };
            seg::seg("docker-views", "Docker", V::ALL.into_iter().map(|v| (v.label(), n(v as usize))).collect(), on, false, &self.keys, pick, window).into_any_element()
        } else {
            div().flex().flex_basis(sizes::SELECT_W).flex_shrink(1.).min_w(sizes::SELECT_MIN_W).child(w::dropdown_of("docker-views", V::ALL.iter().map(|v| v.label().into()).collect(), on, false, true, pick)).into_any_element()
        };
        let (search, small) = (self.search.clone(), narrow(l.step));
        let mut bar = w::page_bar().gap(T::S_2).child(views).child(w::bar_space());
        if l.step >= sizes::ENGINE_FROM && !l.engine.is_empty() { bar = bar.child(w::bar_meta(vec![vec![w::words("Engine ").mono(l.engine.clone())]])); }
        if l.view == V::System { bar = bar.child(w::icon_button("docker-refresh", IconName::RefreshCw, "Refresh").on_click(|_, _, cx| store::refresh(cx))); }
        else { bar = bar.child(w::bar_search(&search, small)); }
        if l.step >= sizes::PRIMARY_FROM && let Some((words, icon)) = primary(&l) {
            let v = l.view;
            bar = bar.child(w::small_button("docker-primary", words, Some(icon), w::Kind::Primary).flex_none().on_click(move |_, window, cx| press(v, window, cx)));
        }
        let bar = bar.child(seg::more("docker-more", menu_rows, |id, window, cx| menu_pick(&id, window, cx), window, cx));
        div().size_full().map(|d| if l.view == V::System { d.child(bar) } else { d.child(w::search_bar(bar, &search, small)) })
    }
}
