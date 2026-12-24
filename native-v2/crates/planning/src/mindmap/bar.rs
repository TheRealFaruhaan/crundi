//! The bar over the map and the projects' chips, and what they do.

use super::*;
use crundi_core::driver::rendered;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

pub(super) fn act(a: &str, id: &str, window: &mut Window, cx: &mut App) {
    match a {
        "add-root" => start_draft(None, None, window, cx),
        "media" => media_modal(window, cx),
        "help" => open_help(window, cx),
        "toggle" => { with(cx, |s| if !s.collapsed.remove(id) { s.collapsed.insert(id.to_string()); }); render(window, cx); }
        "retry" => retry(id, window, cx),
        "ghost" => start_draft(Some(id.to_string()), None, window, cx),
        "chip" => { with(cx, |s| if !s.hidden.remove(id) { s.hidden.insert(id.to_string()); }); render(window, cx); }
        "chip-all" => { with(cx, |s| s.hidden.clear()); render(window, cx); }
        _ => {}
    }
}

/// The filter: starting one opens every folded idea (so matches show);
/// clearing it folds them back as they were.
pub(super) fn set_search(q: &str, window: &mut Window, cx: &mut App) {
    let shown = with(cx, |s| {
        let had = !s.search.trim().is_empty();
        let has = !q.trim().is_empty();
        s.search = q.to_string();
        if has && !had { s.saved_collapsed = Some(std::mem::take(&mut s.collapsed)); }
        else if !has && had { if let Some(c) = s.saved_collapsed.take() { s.collapsed.extend(c); } }
        s.ui.as_ref().map(|u| u.search.clone())
    });
    if let Some(e) = shown { if e.read(cx).value().as_ref() != q { set_line(Some(e), q, window, cx); } }
    render(window, cx);
}

/// The toolbar's Media (openMediaModal 'Media · Mindmap').
pub(super) fn media_modal(_window: &mut Window, cx: &mut App) {
    crate::media::open("Media \u{00b7} Mindmap", crate::media::Scope::kind("mindmap"), None, None, cx);
}

#[derive(Clone, PartialEq, Default)]
pub(super) struct Bar { pub(super) bar: bool, pub(super) chips: Vec<(String, String, bool)>, pub(super) hidden: usize }

pub struct Toolbar { pub(super) store: Entity<M>, pub(super) bar: Bar, pub(super) fold: bool, pub(super) embedded: bool, pub height: Pixels, pub(super) _sub: Subscription }

impl Toolbar {
    pub(super) fn new(store: Entity<M>, embedded: bool, cx: &mut Context<Self>) -> Self {
        let sub = cx.observe(&store, |this: &mut Self, s, cx| { let b = bar_of(s.read(cx)); if b != this.bar { this.bar = b; cx.notify(); } });
        let bar = bar_of(store.read(cx));
        Toolbar { store, bar, fold: false, embedded, height: T::BTN_H + T::SP_6 * 2. + px(1.), _sub: sub }
    }
}

pub(super) fn bar_of(s: &M) -> Bar { Bar { bar: s.bar, chips: s.chips.iter().map(|c| (c.key.clone(), c.label.clone(), c.off)).collect(), hidden: s.hidden_count } }

impl Render for Toolbar {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("mindmap-toolbar");
        let fold = self.fold;
        let s = self.store.read(cx);
        let search = s.ui.as_ref().map(|u| u.search.clone());
        let mut col = div().w_full().flex().flex_col()
            // A press here gives the map the keys (the web's: the map was the last thing pressed),
            // unless it went to the filter box.
            .on_mouse_down(MouseButton::Left, move |_, window, cx| {
                let st = super::store(cx);
                let (search, canvas) = { let m = st.read(cx); (m.ui.as_ref().map(|u| u.search.clone()), m.ui.as_ref().map(|u| u.canvas.clone())) };
                if !search.is_some_and(|e| e.focus_handle(cx).is_focused(window)) { if let Some(c) = canvas { c.focus(window, cx); } }
            })
            // Its buttons and chips in paint layers (w::layer: the bar is
            // replayed every frame); the filter box is not (its caret).
            .child(w::toolbar()
                .child(w::layer(w::primary("mm-add", "+ Add idea").on_click(|_, window, cx| super::act("add-root", "", window, cx))))
                .child(w::layer(w::button("mm-media", if fold { "" } else { "Media" }).icon(IconName::Images).on_click(|_, window, cx| super::act("media", "", window, cx))))
                .child(div().w(T::SP_48 * 3. + T::SP_16).children(search.as_ref().map(w::input)))
                .child(div().flex_1())
                .when(!self.embedded, |d| d.child(w::layer(w::button("mm-help", if fold { "?" } else { "? Shortcuts" }).tooltip("Mindmap shortcuts").on_click(|_, window, cx| super::act("help", "", window, cx))))));
        // The project bar (.mm-proj-bar): its chips wrap, as the web's.
        if self.bar.bar && s.state != "empty" {
            let mut bar = div().flex().flex_none().flex_wrap().items_center().gap(T::SP_6).px(T::SP_12).py(T::SP_8).bg(T::bg_secondary()).border_b_1().border_color(T::border())
                .child(div().text_size(T::TEXT_12).text_color(T::text_muted()).child("Projects:"));
            for (i, (key, label, off)) in self.bar.chips.iter().enumerate() {
                let k = key.clone();
                bar = bar.child(w::filter_chip(("mm-proj", i), label.clone(), *off, false).on_click(move |_, window, cx| super::act("chip", &k, window, cx)));
            }
            if self.bar.hidden > 0 {
                bar = bar.child(div().flex().items_center().gap(T::SP_4).pl(T::SP_4).text_size(T::TEXT_12).text_color(T::amber())
                        .child(w::icon(IconName::Funnel, T::ICON_SM)).child(format!("filtered ({} hidden)", self.bar.hidden)))
                    .child(w::filter_chip("mm-proj-all", "Show all", false, true).on_click(|_, window, cx| super::act("chip-all", "", window, cx)));
            }
            col = col.child(w::layer(bar));
        }
        // Cached at the height it laid out at; the width folds it (the web's @container 480px).
        let me = cx.entity().downgrade();
        col.relative().child(canvas(move |b, _, cx| {
            let (h, fold) = (b.size.height, b.size.width < T::MINDMAP_FOLD);
            if let Some(me) = me.upgrade() {
                let t = me.read(cx);
                if (t.height - h).abs() > px(0.5) || t.fold != fold { cx.defer(move |cx| me.update(cx, |t, cx| { t.height = h; t.fold = fold; cx.notify(); })); }
            }
        }, |_, _, _, _| {}).absolute().top_0().left_0().size_full())
    }
}
