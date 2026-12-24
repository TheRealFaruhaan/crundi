//! A segmented control whose labels are known only as it is drawn, with
//! items that may be greyed and say why (`.ds-seg`; the shared `w::segmented`
//! takes fixed words, none of them off). 4a: goes once that one can.

use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;

pub struct Item { pub label: SharedString, pub off: bool, pub tip: SharedString }

type Pick = Rc<dyn Fn(usize, &mut Window, &mut App)>;

/// Tab reaches the chosen one; the arrows, Home and End move the keys among
/// those that can be chosen, Enter or Space chooses (as `w::seg`'s).
pub fn choice(id: &'static str, name: &'static str, items: Vec<Item>, on: usize, keys: &[FocusHandle], pick: impl Fn(usize, &mut Window, &mut App) + 'static, window: &Window) -> Stateful<Div> {
    let pick: Pick = Rc::new(pick);
    let can: Rc<Vec<usize>> = Rc::new(items.iter().enumerate().filter(|(_, x)| !x.off).map(|(i, _)| i).collect());
    let keys: Rc<Vec<FocusHandle>> = Rc::new(keys.iter().enumerate().map(|(i, k)| k.clone().tab_index(0).tab_stop(if can.contains(&on) { i == on } else { can.first() == Some(&i) })).collect());
    w::seg::track().id(id).flex_shrink(1.).min_w_0().overflow_hidden().role(Role::RadioGroup).aria_label(name).children(items.into_iter().enumerate().map(|(i, x)| {
        let (p1, p2, can, all) = (pick.clone(), pick.clone(), can.clone(), keys.clone());
        let item = w::seg::look(div().id(("item", i)), i == on).relative().flex_shrink(1.).min_w_0().role(Role::RadioButton).aria_label(x.label.clone()).aria_selected(i == on)
            .child(w::find::mark(x.label.clone())).child(div().min_w_0().truncate().child(x.label));
        w::tip(item, x.tip).map(|d| if x.off { d.opacity(T::O_OFF) } else {
            d.cursor_pointer().when_some(keys.get(i), |d, k| d.track_focus(k).when(w::looks::key_focused(k, window), |d| d.child(w::looks::ring_box(T::R_ITEM))))
                .on_click(move |_, window, cx| p1(i, window, cx))
                .on_key_down(move |e, window, cx| {
                    let at = can.iter().position(|c| *c == i).unwrap_or(0);
                    let to = match e.keystroke.key.as_str() {
                        "right" | "down" => (at + 1) % can.len(),
                        "left" | "up" => (at + can.len() - 1) % can.len(),
                        "home" => 0,
                        "end" => can.len() - 1,
                        "enter" | "space" => { cx.stop_propagation(); return p2(i, window, cx); }
                        _ => return,
                    };
                    cx.stop_propagation();
                    if let Some(k) = all.get(can[to]) { k.focus(window, cx); }
                })
        })
    }))
}
