//! DS › Split button (`.ds-split`): the primary look in two halves, the
//! main action 28 square with its 14 icon and a 22 chevron (12) beside it
//! behind a `rgba(0,0,0,.15)` line; each half white on hover, the chevron
//! white while its menu is open; radius 8 outside. Send and Stop are drawn
//! by it in delivery 2: Send is arrow-up, while it works the queue (layers,
//! "Queue: it goes in after this step"); busy is the spinner in the main
//! half's place, that half inert; with no chevron (`only`) the main half is
//! round on both sides. `more` opens what the chevron offers (the one menu,
//! under the button: w::open_menu with Placement::Below).

use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;

type Main = Rc<dyn Fn(&ClickEvent, &mut Window, &mut App)>;
type More = Rc<dyn Fn(Bounds<Pixels>, &ClickEvent, &mut Window, &mut App)>;

/// The button: its id, the main half's icon and name.
pub fn split(id: &'static str, icon: IconName, tip: impl Into<SharedString>) -> Split {
    Split { id, icon, tip: tip.into(), open: false, off: false, busy: false, only: false, main_w: T::ICON_BTN, main: None, more: None }
}

#[derive(IntoElement)]
pub struct Split { id: &'static str, icon: IconName, tip: SharedString, open: bool, off: bool, busy: bool, only: bool, main_w: Pixels, main: Option<Main>, more: Option<More> }

impl Split {
    /// Its menu is open (the chevron white).
    pub fn open(mut self, on: bool) -> Self { self.open = on; self }
    /// Both halves off, at 40%.
    pub fn off(mut self, on: bool) -> Self { self.off = on; self }
    /// Its action runs: the spinner in the icon's place, the main half inert.
    pub fn busy(mut self, on: bool) -> Self { self.busy = on; self }
    /// The main half alone (no chevron).
    pub fn only(mut self, on: bool) -> Self { self.only = on; self }
    /// The main half's width (28; a terminal's Send is 32: shell.css `.shl-tin .ds-split__main`).
    pub fn main_w(mut self, w: Pixels) -> Self { self.main_w = w; self }
    pub fn on_main(mut self, f: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Self { self.main = Some(Rc::new(f)); self }
    /// The chevron, with the whole button's bounds (for the menu under it).
    pub fn on_more(mut self, f: impl Fn(Bounds<Pixels>, &ClickEvent, &mut Window, &mut App) + 'static) -> Self { self.more = Some(Rc::new(f)); self }
}

impl RenderOnce for Split {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let Split { id, icon, tip, open, off, busy, only, main_w, main, more } = self;
        let anchor = crate::Anchor::of((id, 1usize), window, cx);
        let a = anchor.clone();
        let half = |d: Stateful<Div>, live: bool| d.flex().flex_none().items_center().justify_center().h(T::ICON_BTN).bg(T::t1()).text_color(T::bg0())
            .when(live, |d| d.cursor_pointer().hover(|d| d.bg(T::white())));
        let main_live = !off && !busy;
        let face = if busy { crate::spinner(T::SPIN).color(T::bg0()).into_any_element() } else { crate::icon_of(icon, T::IC).into_any_element() };
        let main_half = half(div().id((id, 2usize)), main_live).w(main_w).map(|d| if only { d.rounded(T::R_CTL) } else { d.rounded_l(T::R_CTL) })
            .role(Role::Button).aria_label(tip.clone())
            .child(face).child(crate::find::label_mark(tip.clone()))
            .when_some(main.filter(|_| main_live), |d, f| d.on_click(move |e, w, cx| f(e, w, cx)));
        let more_half = (!only).then(|| half(div().id((id, 3usize)), !off).w(T::SPLIT_MORE).rounded_r(T::R_CTL).border_l_1().border_color(hsla(0., 0., 0., 0.15))
            .role(Role::Button).aria_label("More").aria_expanded(open)
            .when(open, |d| d.bg(T::white()))
            .child(crate::icon_of(IconName::ChevronDown, T::IC_CHEV))
            .when_some(more.filter(|_| !off), |d, f| d.on_click(move |e, w, cx| f(a.bounds(), e, w, cx))));
        div().relative().flex().flex_none().rounded(T::R_CTL).when(off, |d| d.opacity(T::O_OFF))
            .child(crate::tip(main_half, tip)).children(more_half).child(anchor.measure())
    }
}

/// The two halves; the main one calls `main`, the chevron `more(bounds)`
/// with the whole button's bounds (for the menu under it).
#[allow(clippy::too_many_arguments)]
pub fn split_button(
    id: &'static str,
    icon: IconName,
    tip: impl Into<SharedString>,
    open: bool,
    off: bool,
    main: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
    more: impl Fn(Bounds<Pixels>, &ClickEvent, &mut Window, &mut App) + 'static,
    _window: &mut Window,
    _cx: &mut App,
) -> impl IntoElement {
    split(id, icon, tip).open(open).off(off).on_main(main).on_more(more)
}
