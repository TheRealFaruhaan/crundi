//! The panel's header (10.2; the web's `head()`): while a run goes, its name
//! and short id where the title stands, its dot and clock, and Tree and
//! Canvas before the tools; else the word "Factory" and Refresh.
//!
//! The header itself is the workbench's: these are the parts it leaves to a
//! kind (`KindHead::parts`), each a view of its own, and what folds under a
//! width of the panel is `sizes.rs`.

use super::{run_of, set_view, sizes as z, Bench, Show, KEY};
use crate::factories::{list, run_store::{self, Bar}, store::Part};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use crundi_workbench::{HeadButton, HeadExtra, KindHead};
use gpui::{prelude::FluentBuilder as _, *};
use std::collections::HashMap;

/// Whose header is being made, from the pane's `watch` to `KindHead::each`.
#[derive(Default)]
struct Making(HashMap<EntityId, Entity<Bench>>);
impl Global for Making {}
pub(super) fn making(head: EntityId, bench: &Entity<Bench>, cx: &mut App) { cx.default_global::<Making>().0.insert(head, bench.clone()); }

pub(super) fn register(cx: &mut App) {
    crundi_workbench::register_head(cx, KEY, KindHead::new().each(|id, cx| match cx.default_global::<Making>().0.remove(&id) { Some(b) => of(&b, cx), None => KindHead::new() }));
}

/// The header of one project's panel.
fn of(bench: &Entity<Bench>, cx: &mut App) -> KindHead {
    let (title, seg) = (Name::new(bench, cx), Seg::new(bench, cx));
    let (extra, more, act) = (bench.clone(), bench.clone(), bench.downgrade());
    KindHead::new()
        .extra(move |_, cx| match extra.read(cx).show {
            Show::Live(_) => HeadExtra { buttons: vec![HeadButton::icon("fac-open", IconName::Maximize2, "Open in Factories")], fold: Some(z::FOLD_OPEN), ..Default::default() },
            _ => HeadExtra { buttons: vec![HeadButton::icon("fac-refresh", IconName::RefreshCw, "Refresh")], ..Default::default() },
        })
        .more(move |_, cx| {
            if !run_of(&more, cx).is_some_and(|r| has_view(&r, cx)) { return vec![]; }
            let canvas = more.read(cx).canvas;
            vec![w::MenuRow::item("fac-tree", "Tree").icon(IconName::List).current(!canvas), w::MenuRow::item("fac-canvas", "Canvas").icon(IconName::Network).current(canvas)]
        })
        // (Out of the header's own update.)
        .on_action(move |_, a, _, cx| { let (a, b) = (a.to_string(), act.clone()); cx.defer(move |cx| if let Some(b) = b.upgrade() { pressed(&a, &b, cx) }); })
        .parts(move |width, cx| {
            if !matches!(title.read(cx).bench.read(cx).show, Show::Live(_)) { return (None, None); }
            let (clock, words) = folds(width);
            title.update(cx, |n, _| n.wide = clock);
            seg.update(cx, |s, _| s.words = words);
            (Some(title.clone().into_any_element()), Some(seg.clone().into_any_element()))
        })
}

/// What a header this wide has room for: "Factory" and the clock, the words of Tree and Canvas.
pub(super) fn folds(width: f32) -> (bool, bool) { (width >= z::FOLD_CLOCK, width >= z::FOLD_SEG) }

fn pressed(a: &str, b: &Entity<Bench>, cx: &mut App) {
    match a {
        "fac-open" => if let Some(r) = run_of(b, cx) { let id = r.read(cx).id.clone(); list::open_run_in_tab(&id, cx); },
        // (Its own project's alone: a pane of another project asks for nothing.)
        "fac-refresh" => { let p = b.read(cx).project.clone(); super::load(&p, cx); }
        "fac-tree" => set_view(b, false, cx),
        "fac-canvas" => set_view(b, true, cx),
        _ => {}
    }
}
fn has_view(r: &Entity<run_store::Run>, cx: &App) -> bool { r.read(cx).parts.bar.read(cx).get().view }

/// Follows the bench's run: draws again when its name line changes.
fn follow<V: 'static>(bench: &Entity<Bench>, bar: fn(&mut V) -> &mut Option<(Entity<Part<Bar>>, Subscription)>, cx: &mut Context<V>) -> Subscription {
    cx.observe(bench, move |v, b, cx| {
        let now = run_of(&b, cx).map(|r| r.read(cx).parts.bar.clone());
        if bar(v).as_ref().map(|x| &x.0) != now.as_ref() { *bar(v) = now.map(|p| { let s = cx.observe(&p, |_, _, cx| cx.notify()); (p, s) }); }
        cx.notify();
    })
}

/// "Factory", the run's name and id, the dot, the clock.
pub(super) struct Name { bench: Entity<Bench>, bar: Option<(Entity<Part<Bar>>, Subscription)>, wide: bool, _sub: Subscription }
impl Name {
    pub(super) fn new(bench: &Entity<Bench>, cx: &mut App) -> Entity<Name> {
        let b = bench.clone();
        let v = cx.new(|cx| Name { _sub: follow(&b, |v: &mut Name| &mut v.bar, cx), bar: None, wide: true, bench: b });
        v.update(cx, |v, cx| if let Some(r) = run_of(&v.bench, cx) { let p = r.read(cx).parts.bar.clone(); let s = cx.observe(&p, |_, _, cx| cx.notify()); v.bar = Some((p, s)); });
        v
    }
}
impl Render for Name {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let Some(b) = self.bar.as_ref().map(|x| x.0.read(cx).get()).filter(|b| !b.name.is_empty()) else { return div().text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child("Factory").into_any_element() };
        let named = if b.short.is_empty() { b.name.clone() } else { format!("{}, {}", b.name, b.short) };
        let tip = if b.task.is_empty() { named.clone() } else { format!("{named}: {}", b.task) };
        div().flex_initial().min_w_0().flex().items_center().gap(T::S_2)
            .when(self.wide, |d| d.child(div().flex_none().text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child("Factory")))
            .child(div().id("fac-ph-run").flex_initial().min_w_0().flex().items_baseline().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).tooltip(w::tooltip(tip))
                .child(w::find::mark(named))
                .child(div().min_w_0().truncate().child(if b.short.is_empty() { b.name.clone() } else { format!("{},", b.name) }))
                .when(!b.short.is_empty(), |d| d.child(div().flex_none().ml(T::S_1).font_family(T::MONO_DS).child(b.short.clone()))))
            .child(div().id("fac-ph-state").flex_none().flex().items_center().gap(T::GAP_6).text_size(T::TX_META).text_color(T::t2()).tooltip(w::tooltip(b.tip))
                .child(w::status_dot(b.dot.0, b.dot.1))
                .when_some(b.since.filter(|_| self.wide), |d, ms| d.child(div().font_family(T::MONO_DS).child(w::elapsed("fac-ph-clock", ms)))))
            .into_any_element()
    }
}

/// Tree or Canvas: only with the run's view (an older server has the canvas alone).
pub(super) struct Seg { bench: Entity<Bench>, bar: Option<(Entity<Part<Bar>>, Subscription)>, words: bool, _sub: Subscription }
impl Seg {
    pub(super) fn new(bench: &Entity<Bench>, cx: &mut App) -> Entity<Seg> {
        let b = bench.clone();
        let v = cx.new(|cx| Seg { _sub: follow(&b, |v: &mut Seg| &mut v.bar, cx), bar: None, words: true, bench: b });
        v.update(cx, |v, cx| if let Some(r) = run_of(&v.bench, cx) { let p = r.read(cx).parts.bar.clone(); let s = cx.observe(&p, |_, _, cx| cx.notify()); v.bar = Some((p, s)); });
        v
    }
}
impl Render for Seg {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        if !self.bar.as_ref().is_some_and(|x| x.0.read(cx).get().view) { return div().into_any_element(); }
        let (on, b) = (self.bench.read(cx).canvas as usize, self.bench.downgrade());
        let pick = move |i: usize, cx: &mut App| { let b = b.clone(); cx.defer(move |cx| if let Some(b) = b.upgrade() { set_view(&b, i == 1, cx) }); };
        // (A press on it does not pick the panel up.)
        div().flex_none().mr(T::S_1).on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .child(if self.words {
                let tab = |icon, label: &'static str| w::SegTab { icon: Some(icon), label: label.into(), ..Default::default() };
                w::seg_tabs("fac-ph-seg", vec![tab(IconName::List, "Tree"), tab(IconName::Network, "Canvas")], on, move |i, _, cx| pick(i, cx))
            } else { w::segmented_icons("fac-ph-seg", &[&[IconName::List], &[IconName::Network]], on, move |i, _, cx| pick(*i, cx)) })
            .into_any_element()
    }
}
