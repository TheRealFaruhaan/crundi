//! The dialog the factories' forms stand in (`.fac-dlg`): its title and ×,
//! the fields, which scroll, and the buttons at its foot. It is on the
//! window's one modal layer.

use super::super::sizes as z;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::FocusTrapElement as _;

/// A form that stands in it.
pub trait Sheet: Render + Sized + 'static {
    /// What holds the keys in it when none of its fields does.
    fn keys(&self) -> FocusHandle;
    /// It works: nothing closes it.
    fn busy(&self) -> bool { false }
    /// What would be lost by closing it.
    fn dirty(&self, _cx: &App) -> w::Dirty { w::Dirty::default() }
    /// It was closed.
    fn gone(&mut self, cx: &mut Context<Self>);
}

/// Put it over the window. `back` gets the keys when it goes.
pub fn put_up<S: Sheet>(sheet: &Entity<S>, width: Pixels, back: Option<FocusHandle>, window: &mut Window, cx: &mut App) {
    let (me, asked) = (sheet.downgrade(), sheet.downgrade());
    w::modal_pinned(window, cx, width, sheet.clone().into(), move |window, cx| {
        let Some(s) = me.upgrade() else { return };
        // (A press outside while it works: it is put back.)
        if s.read(cx).busy() && crundi_shell::api(cx).is_some() { return put_up(&s, width, back.clone(), window, cx); }
        s.update(cx, |s, cx| s.gone(cx));
        if let Some(b) = &back { window.focus(b, cx); }
        cx.defer(super::super::publish);
    });
    if !w::keys_held() { sheet.read(cx).keys().focus(window, cx); }
    w::modal_asks(cx, move |cx| asked.upgrade().filter(|s| !s.read(cx).busy()).map(|s| s.read(cx).dirty(cx)).unwrap_or_default());
}

/// The dialog as drawn. `foot`: what stands at its left, and at its right.
pub fn frame(id: &'static str, title: impl Into<SharedString>, trap: &FocusHandle, scroll: Option<&ScrollHandle>, body: Vec<AnyElement>, foot: Option<(Vec<AnyElement>, Vec<AnyElement>)>) -> impl IntoElement {
    let title = title.into();
    div().id(id).relative().flex().flex_col().w_full().min_h_0().max_h_full().pt(T::S_2).pb(T::S_4)
        .child(div().flex().flex_none().items_center().gap(T::S_2).pl(T::S_2).pr(T::S_3)
            .child(div().flex_1().min_w_0().pt(T::S_1).px(T::S_3).pb(T::S_2).text_size(T::TX).line_height(relative(T::LH)).font_weight(T::W_500).text_color(T::t1()).child(w::find::mark(title.clone())).child(title))
            .child(w::row_icon_button("close", w::IconName::X, "Close").on_click(|_, window, cx| window.defer(cx, w::modal_leave))))
        .child(div().id("body").flex().flex_col().flex_1().min_h_0().overflow_y_scroll().when_some(scroll, |d, s| d.track_scroll(s)).gap(T::S_4).px(T::S_2 + T::S_3).pb(T::S_3).children(body))
        .when_some(foot, |d, (left, right)| d.child(div().flex().flex_none().flex_wrap().items_center().gap(T::S_2).pt(T::S_3).px(T::S_2 + T::S_3).border_t_1().border_color(T::line())
            .children(left).child(div().flex_1()).children(right)))
        .focus_trap(ElementId::Name(format!("{id}-trap").into()), trap)
}

// ─── The fields ───

/// A field: its label ("required" after it, or a word at the right), and the control under it.
pub fn field(label: impl Into<SharedString>, required: bool, right: impl Into<SharedString>, control: impl IntoElement) -> Div {
    let (label, right) = (label.into(), right.into());
    let small = |t: SharedString| div().flex_none().text_color(T::t3()).child(t);
    div().flex().flex_col().min_w_0()
        .child(div().flex().items_center().mb(T::S_2).text_size(T::TX_META).line_height(relative(z::LH_META)).text_color(T::t2())
            .child(w::find::mark(label.clone())).child(div().min_w_0().child(label))
            .when(required, |d| d.child(small("required".into()).ml(z::DOT_GAP).text_size(z::REQ)))
            .when(!right.is_empty(), |d| d.child(div().flex_1()).child(small(right))))
        .child(control)
}
/// Two fields side by side.
pub fn pair(a: impl IntoElement, b: impl IntoElement) -> Div { let half = || div().flex_1().min_w_0(); div().flex().gap(T::S_3).child(half().child(a)).child(half().child(b)) }
/// Words of explanation (`.fac-cr__hint`).
pub fn hint(t: impl Into<SharedString>) -> Div { div().text_size(T::TX_META).line_height(relative(z::LH_META)).text_color(T::t3()).child(t.into()) }
/// Words that say what the dialog is for (`.ds-t-desc`).
pub fn words(t: impl Into<SharedString>) -> Div { div().text_size(T::TX_DESC).line_height(relative(z::LH_DESC)).text_color(T::t2()).child(t.into()) }
