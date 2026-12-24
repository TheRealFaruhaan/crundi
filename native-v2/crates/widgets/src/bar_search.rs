//! DS › Search in a bar (`.ds-search`, `CrundiDS.search`): the field 28 high
//! and 220 wide (120 at least), a 13 magnifier, the words 12.5 and a 24 × to
//! empty it. In a view under 560 it is a button; a press opens the field on a
//! row of its own under the bar, 48 high and as wide as the view, and the
//! page makes room for it. Esc empties it, then closes it and gives the keys
//! back to the button; closing takes the words away too, so a list never
//! stays filtered by words that cannot be seen.
//!
//! `let search = cx.new(|cx| BarSearch::new("Search services", window, cx))`,
//! `search_bar(page_bar().child(…).child(bar_search(&search, narrow)), &search, narrow)`,
//! and `cx.subscribe(&search, |me, _, said: &SearchSaid, cx| …)`.

use crate::{part::row_ib, sizes::*, Input, InputEvent, InputState};
use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};

/// The words it holds now, trimmed: said when they are others than before.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct SearchSaid(pub SharedString);

pub struct BarSearch { input: Entity<InputState>, name: SharedString, open: bool, last: SharedString, button: FocusHandle, _sub: Subscription }

impl EventEmitter<SearchSaid> for BarSearch {}

/// Is a view this wide one whose search is a button?
pub fn search_narrow(width: Pixels) -> bool { width < NARROW }

impl BarSearch {
    /// `name`: its placeholder, and the button's tip.
    pub fn new(name: impl Into<SharedString>, window: &mut Window, cx: &mut Context<Self>) -> Self { Self::with(name, "", window, cx) }
    /// It starts with words, so it starts open.
    pub fn with(name: impl Into<SharedString>, value: &str, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let name: SharedString = name.into();
        let (ph, v) = (name.clone(), value.to_string());
        let input = cx.new(|cx| { let mut s = InputState::new(window, cx).placeholder(ph); s.set_value(v, window, cx); s });
        let _sub = cx.subscribe(&input, |me: &mut Self, _, e: &InputEvent, cx| if matches!(e, InputEvent::Change) { me.said(cx) });
        BarSearch { input, name, open: !value.trim().is_empty(), last: value.trim().to_string().into(), button: cx.focus_handle().tab_stop(true).tab_index(0), _sub }
    }
    pub fn input(&self) -> &Entity<InputState> { &self.input }
    /// Its words, trimmed.
    pub fn value(&self) -> SharedString { self.last.clone() }
    /// Is its row open, in a narrow view? Words are never out of sight.
    pub fn is_open(&self) -> bool { self.open || !self.last.is_empty() }

    fn said(&mut self, cx: &mut Context<Self>) {
        let v = self.input.read(cx).value().trim().to_string();
        cx.notify();
        if self.last.as_ref() != v { self.last = v.into(); cx.emit(SearchSaid(self.last.clone())); }
    }
    pub fn set_value(&mut self, v: &str, window: &mut Window, cx: &mut Context<Self>) {
        self.input.update(cx, |s, cx| s.set_value(v.to_string(), window, cx));
        if !v.is_empty() { self.open = true; }
        self.said(cx);
    }
    /// The keys come to its field (a screen's Ctrl F).
    pub fn show(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.open = true;
        self.input.update(cx, |s, cx| s.focus(window, cx));
        cx.notify();
    }
    /// Closed, and its words gone. `keys`: they were in it, and go to the button.
    pub fn close(&mut self, keys: bool, window: &mut Window, cx: &mut Context<Self>) {
        self.set_value("", window, cx);
        self.open = false;
        if keys { let b = self.button.clone(); window.defer(cx, move |window, cx| b.focus(window, cx)); }
        cx.notify();
    }
}

/// What stands in the bar: the field, or in a narrow view its button.
pub fn bar_search(state: &Entity<BarSearch>, narrow: bool) -> SearchPart { SearchPart { state: state.clone(), narrow, row: false } }

/// A bar with its search's row under it while that is open. The two are as
/// high as they are, so what comes after them makes room.
pub fn search_bar(bar: impl IntoElement, state: &Entity<BarSearch>, narrow: bool) -> Div {
    div().flex().flex_col().flex_none().w_full().min_w_0().child(bar).child(SearchPart { state: state.clone(), narrow, row: true })
}

#[derive(IntoElement)]
pub struct SearchPart { state: Entity<BarSearch>, narrow: bool, row: bool }

/// The field, `h` high; `narrow`: Esc on it empty closes it.
fn field(state: &Entity<BarSearch>, h: Pixels, narrow: bool, cx: &App) -> Stateful<Div> {
    let s = state.read(cx);
    let words = !s.input.read(cx).value().is_empty();
    let (esc, clear) = (state.clone(), state.clone());
    let x = words.then(|| row_ib("clear", IconName::X, "Clear").on_click(move |_, window, cx| clear.update(cx, |s, cx| { s.set_value("", window, cx); s.input.update(cx, |i, cx| i.focus(window, cx)); })));
    div().id("search").role(Role::Search).flex_1().min_w_0()
        .on_key_down(move |e: &KeyDownEvent, window, cx| {
            if e.keystroke.key != "escape" || e.keystroke.modifiers.modified() { return; }
            esc.update(cx, |s, cx| {
                if !s.input.read(cx).value().is_empty() { cx.stop_propagation(); s.set_value("", window, cx); }
                else if narrow { cx.stop_propagation(); s.close(true, window, cx); }
            });
        })
        .child(crate::in_focus(Styled::h(Input::new(&s.input).focus_bordered(false), h).pl(T::S_3).pr(T::S_05).text_size(T::TX_DESC).rounded(T::R_CTL).bg(T::bg2()).aria_label(s.name.clone())
            .prefix(div().flex().flex_none().text_color(T::t3()).child(crate::icon(IconName::Search, T::IC_ROW))).suffix(div().flex().flex_none().children(x)), &s.input))
}

impl RenderOnce for SearchPart {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let SearchPart { state, narrow, row } = self;
        let open = state.read(cx).is_open();
        let (name, button) = (state.read(cx).name.clone(), state.read(cx).button.clone());
        match (row, narrow) {
            (true, true) if open => div().flex().items_center().w_full().h(T::H_ROW).px(T::S_3).border_b_1().border_color(T::line()).bg(T::bg0()).child(field(&state, T::H_CTL, true, cx)).into_any_element(),
            (true, _) => div().into_any_element(),
            (false, false) => div().flex().flex_basis(T::SEARCH_W).flex_shrink(1.).min_w(SEARCH_MIN).child(field(&state, T::H_SM, false, cx)).into_any_element(),
            (false, true) => div().flex_none().child(crate::icon_button("search-open", IconName::Search, name).track_focus(&button)
                .when(open, |b| b.bg(T::bg3()).text_color(T::t1()))
                .on_click(move |_, window, cx| state.update(cx, |s, cx| if open { s.close(true, window, cx) } else { s.show(window, cx) }))).into_any_element(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    struct Place { search: Entity<BarSearch>, w: Pixels, said: Vec<String>, _sub: Subscription }
    impl Render for Place {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            let narrow = search_narrow(self.w);
            div().w(self.w).child(search_bar(crate::page_bar().child(bar_search(&self.search, narrow)), &self.search, narrow))
        }
    }

    #[gpui::test]
    fn in_a_narrow_view_it_opens_under_the_bar_and_esc_empties_then_closes_it(cx: &mut TestAppContext) {
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crate::init(cx); });
        let (v, cx) = cx.add_window_view(|window, cx| {
            let search = cx.new(|cx| BarSearch::new("Search services", window, cx));
            let _sub = cx.subscribe(&search, |p: &mut Place, _, s: &SearchSaid, _| p.said.push(s.0.to_string()));
            Place { search, w: px(340.), said: vec![], _sub }
        });
        let s = v.read_with(cx, |v, _| v.search.clone());
        let at = |cx: &mut VisualTestContext| s.read_with(cx, |s, _| (s.is_open(), s.value().to_string()));
        assert_eq!(at(cx), (false, "".into()));
        // The button is the first thing in the bar.
        cx.simulate_click(point(T::S_4 + px(10.), px(24.)), Modifiers::default());
        cx.run_until_parked();
        assert!(cx.update(|window, cx| s.read(cx).input.read(cx).focus_handle(cx).is_focused(window)));
        cx.simulate_input("web ");
        assert_eq!(at(cx), (true, "web".into()));
        cx.simulate_keystrokes("escape");
        assert_eq!(at(cx), (true, "".into()));
        cx.simulate_keystrokes("escape");
        cx.run_until_parked();
        assert_eq!(at(cx), (false, "".into()));
        assert!(cx.update(|window, cx| s.read(cx).button.is_focused(window)), "the keys go back to the button");
        // Words said once each, and none for the space.
        v.read_with(cx, |v, _| assert_eq!(v.said, ["w", "we", "web", ""]));
        // With words it is open however it got them, and closing takes them away.
        v.update(cx, |v, cx| { v.w = px(900.); cx.notify(); });
        cx.update(|window, cx| s.update(cx, |s, cx| { s.set_value("db", window, cx); }));
        v.update(cx, |v, cx| { v.w = px(340.); cx.notify(); });
        cx.run_until_parked();
        assert_eq!(at(cx), (true, "db".into()));
        cx.update(|window, cx| s.update(cx, |s, cx| s.close(false, window, cx)));
        assert_eq!(at(cx), (false, "".into()));
    }
}
