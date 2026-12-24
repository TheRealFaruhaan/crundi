//! The segmented control's two parts (DS › Segmented control, `.ds-seg`):
//! the track (`bg0`, a `line` edge, radius 8, 2 in, 2 apart) and an item (24
//! high, 10 across, radius 6, 12 `t2`; hover `t1`; on `bg3` and `t1`). Every
//! segmented look is drawn from these: `segmented`, `segmented_icons`,
//! `icon_switch`, and the retired `seg_tabs` and `option_buttons`.
//!
//! Keys (`keys`, as CrundiDS's roving groups): Tab reaches the chosen item
//! only; Left and Right move the focus round the items (Home and End to the
//! ends), never the choice; Enter or Space chooses. The ring shows after a
//! key only; pressed is `bg3`.

use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;

pub fn track() -> Div {
    div().flex().flex_none().items_center().p(T::S_05).gap(T::S_05).rounded(T::R_CTL).bg(T::bg0()).border_1().border_color(T::line())
}

/// A segmented control of checkboxes (the usage history's Window, `.uc-toggle`):
/// each item on or off by itself (`on[i]`), `flip(i)` when one is pressed;
/// every item is a tab stop, ← → move the focus, Enter or Space flips it.
pub fn toggles(id: &'static str, labels: &[&'static str], on: &[bool], flip: impl Fn(&usize, &mut Window, &mut App) + 'static) -> Div {
    toggles_of(id, labels, on, false, flip)
}

/// The same across its parent's width, the items sharing it (the schedule's
/// Days, `.ds-seg--full.sch-days`).
pub fn toggles_full(id: &'static str, labels: &[&'static str], on: &[bool], flip: impl Fn(&usize, &mut Window, &mut App) + 'static) -> Div {
    toggles_of(id, labels, on, true, flip)
}

fn toggles_of(id: &'static str, labels: &[&'static str], on: &[bool], full: bool, flip: impl Fn(&usize, &mut Window, &mut App) + 'static) -> Div {
    let flip: Rc<dyn Fn(&usize, &mut Window, &mut App)> = Rc::new(flip);
    let n = labels.len();
    let mut d = track().when(full, |d| d.w_full());
    for (i, l) in labels.iter().copied().enumerate() {
        let lit = on.get(i).copied().unwrap_or(false);
        let it = item((id, i), lit, flip.clone(), i, n).child(l);
        let it = if full { it.flex_1().flex_basis(px(0.)).min_w_0().px(T::S_1) } else { it };
        d = d.child(keys(it, id, i, n, true, flip.clone()));
    }
    d
}

/// The item's look alone (no click).
pub fn look(d: Stateful<Div>, on: bool) -> Stateful<Div> {
    d.flex().flex_none().items_center().justify_center().gap(T::S_1).h(T::H_PILL).px(T::SP_10).rounded(T::R_ITEM)
        .text_size(T::TX_META).whitespace_nowrap()
        .text_color(if on { T::t1() } else { T::t2() })
        .when(on, |d| d.bg(T::bg3()))
        .when(!on, |d| d.hover(|d| d.text_color(T::t1())).active(|d| d.bg(T::bg3())))
}

/// An item `i` of `n` that calls `pick(i)` when pressed.
pub fn item<P: Fn(&usize, &mut Window, &mut App) + 'static + ?Sized>(id: impl Into<ElementId>, on: bool, pick: Rc<P>, i: usize, _n: usize) -> Stateful<Div> {
    look(div().id(id), on).cursor_pointer().on_click(move |_, w, cx| pick(&i, w, cx))
}

/// An item with its keys: `group` names the control (its items' focus
/// handles are kept under it), `i` of `n`, `on` the chosen one (the tab stop).
pub fn keys(item: Stateful<Div>, group: impl Into<SharedString>, i: usize, n: usize, on: bool, pick: Rc<dyn Fn(&usize, &mut Window, &mut App)>) -> SegItem {
    SegItem { item, group: group.into(), i, n, on, pick }
}

#[derive(IntoElement)]
pub struct SegItem { item: Stateful<Div>, group: SharedString, i: usize, n: usize, on: bool, pick: Rc<dyn Fn(&usize, &mut Window, &mut App)> }

impl RenderOnce for SegItem {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let (i, n) = (self.i, self.n);
        let all = window.use_keyed_state(ElementId::Name(format!("seg-keys-{}", self.group).into()), cx, |_, _| Vec::<FocusHandle>::new());
        if all.read(cx).len() < n { all.update(cx, |v, cx| while v.len() < n { v.push(cx.focus_handle()); }); }
        let f = all.read(cx)[i].clone().tab_stop(self.on);
        let ring = crate::looks::key_focused(&f, window);
        let pick = self.pick;
        self.item.relative().track_focus(&f).when(ring, |d| d.child(crate::looks::ring_box(T::R_ITEM)))
            .on_key_down(move |e: &KeyDownEvent, w, cx| {
                let to = match e.keystroke.key.as_str() {
                    "right" => (i + 1) % n,
                    "left" => (i + n - 1) % n,
                    "home" => 0,
                    "end" => n - 1,
                    "enter" | "space" => { pick(&i, w, cx); cx.stop_propagation(); return; }
                    _ => return,
                };
                cx.stop_propagation();
                if let Some(h) = all.read(cx).get(to).cloned() { w.focus(&h, cx); }
            })
    }
}
