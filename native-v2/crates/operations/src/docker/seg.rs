//! A segmented control whose items carry a count, or stand across the whole
//! width (`.ds-seg__n`, `.ds-seg--full`), and a bar's "…" (28), which opens
//! its menu under its right edge. 4a: goes once `w::segmented` has both and
//! `w::RowMenu` a button of a bar's size.

use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;

type Pick = Rc<dyn Fn(usize, &mut Window, &mut App)>;

/// Tab reaches the chosen one; the arrows, Home and End move the keys, Enter
/// or Space chooses (as `w::seg`'s).
pub fn seg(id: &'static str, name: &'static str, items: Vec<(&'static str, String)>, on: usize, full: bool, keys: &[FocusHandle], pick: impl Fn(usize, &mut Window, &mut App) + 'static, window: &Window) -> Stateful<Div> {
    let pick: Pick = Rc::new(pick);
    let n = items.len();
    let keys: Rc<Vec<FocusHandle>> = Rc::new(keys.iter().enumerate().map(|(i, k)| k.clone().tab_index(0).tab_stop(i == on)).collect());
    w::seg::track().id(id).when(full, |d| d.w_full()).role(Role::RadioGroup).aria_label(name).children(items.into_iter().enumerate().map(|(i, (label, count))| {
        let (p1, p2, all) = (pick.clone(), pick.clone(), keys.clone());
        w::seg::look(div().id(label), i == on).relative().cursor_pointer().role(Role::RadioButton).aria_label(label).aria_selected(i == on)
            .when(full, |d| d.flex_1().flex_shrink(1.).min_w_0().px(T::S_1))
            .child(w::find::mark(label)).child(label)
            .when(!count.is_empty(), |d| d.child(div().ml(T::S_05).font_family(T::MONO_DS).text_color(T::t3()).child(count)))
            .when_some(keys.get(i), |d, k| d.track_focus(k).when(w::looks::key_focused(k, window), |d| d.child(w::looks::ring_box(T::R_ITEM))))
            .on_click(move |_, window, cx| p1(i, window, cx))
            .on_key_down(move |e, window, cx| {
                let to = match e.keystroke.key.as_str() {
                    "right" | "down" => (i + 1) % n,
                    "left" | "up" => (i + n - 1) % n,
                    "home" => 0,
                    "end" => n - 1,
                    "enter" | "space" => { cx.stop_propagation(); return p2(i, window, cx); }
                    _ => return,
                };
                cx.stop_propagation();
                if let Some(k) = all.get(to) { k.focus(window, cx); }
            })
    }))
}

/// `rows` is asked when it opens; `then` gets what was picked.
pub fn more(id: &'static str, rows: impl Fn(&mut App) -> Vec<w::MenuRow> + 'static, then: impl Fn(String, &mut Window, &mut App) + 'static, window: &mut Window, cx: &mut App) -> Div {
    let at = w::Anchor::of((id, 1usize), window, cx);
    let (a, then) = (at.clone(), Rc::new(then));
    div().relative().flex_none().child(at.measure()).child(w::icon_button(id, IconName::Ellipsis, "More").on_click(move |e, _, cx| {
        let then = then.clone();
        let opts = w::MenuOpts { keyboard: e.is_keyboard(), opener: Some(id.into()), ..Default::default() };
        let rows = rows(cx);
        w::open_menu(cx, w::Placement::BelowEnd(a.bounds()), rows, opts, move |id, window, cx| then(id, window, cx));
    }))
}
