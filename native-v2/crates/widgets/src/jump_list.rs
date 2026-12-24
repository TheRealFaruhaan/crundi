//! DS › Jump list (ds.css `.ds-jump`; CrundiDS.jump): Ctrl K. A dialog 560
//! wide (the caller lays it 56 from the window's top, centred), at most 80
//! less than the window, 8 in, a `line_2` edge, radius 12, `bg2`, the
//! floating shadow. Its bar is the field (40, a search icon, the Esc
//! keycap); its list, at most 60% of the window, 8 under it, is
//! `crundi_core::jump::rows`: a group's heading (8 8 4, 12 `t3`), its rows
//! (`.ds-mi`: 8 in, 10 apart, radius 6, 13; the lead in one 16 box, an icon
//! 13 `t3` or the project's 16 picture; the title truncated; the meta 12
//! `t3`, at most 45%), the row under the keyboard `bg3`, "Show n more" under
//! a cut group; nothing matching: one line, 12 8 in, 13 `t2`. The caller
//! keeps the keys (core::jump::step: Up and Down move, Enter goes, Esc
//! closes) and `active`, the place among the pickable rows.

use crate::project_pic::{project_pic, Pic};
use crundi_core::jump::{more_words, nothing, Item, Row};
use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::input::{Input, InputState};

use std::rc::Rc;

/// A row's lead: the group's icon, a project's own picture, or a chat's own
/// icon (its name and colour, at 13: the web's chatIconEl(t, 13)).
#[derive(Clone)]
pub enum Lead { Icon(IconName), Pic { letters: SharedString, image: Option<ImageSource> }, Chat { name: SharedString, color: SharedString }, None }

/// One row (`.ds-jump__it`). `selected`: the keyboard's row.
pub fn jump_row(id: impl Into<ElementId>, lead: Lead, title: impl Into<SharedString>, meta: impl Into<SharedString>, selected: bool) -> Stateful<Div> {
    let meta: SharedString = meta.into();
    let title: SharedString = title.into();
    div().id(id).flex().items_center().gap(T::SP_10).w_full().p(T::S_2).rounded(T::R_ITEM).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1()).cursor_pointer()
        .map(|d| if selected { d.bg(T::bg3()) } else { d.hover(|s| s.bg(T::bg3())) })
        .map(|d| match lead {
            Lead::Icon(i) => d.child(div().flex().flex_none().items_center().justify_center().size(T::JUMP_LEAD).text_color(T::t3()).child(crate::icon(i, T::IC_ROW))),
            Lead::Pic { letters, image } => d.child(project_pic(letters, image, Pic::S16)),
            Lead::Chat { name, color } => d.child(div().flex().flex_none().items_center().justify_center().size(T::JUMP_LEAD).text_color(T::t3()).child(crate::chat_icon(&name, &color, 13))),
            Lead::None => d,
        })
        .child(div().flex_1().min_w_0().truncate().child(title.clone()))
        .child(crate::find::mark(title))
        .when(!meta.is_empty(), |d| d.child(div().flex_none().max_w(relative(T::JUMP_META)).truncate().text_size(T::TX_META).text_color(T::t3()).child(meta)))
}

/// The field: 40, a search icon, the query, the Esc keycap (the caller
/// hears Esc and a press on the keycap closes).
pub fn jump_field(state: &Entity<InputState>, on_esc: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> crate::InFocus<Input> {
    crate::field(state)
        .prefix(div().flex().flex_none().text_color(T::t3()).child(crate::icon(IconName::Search, T::IC)))
        .suffix(div().id(("jump-esc", state.entity_id().as_u64() as usize)).flex_none().cursor_pointer().child(crate::kbd("Esc")).on_click(on_esc))
}

/// The list for `rows`, `active` the keyboard's place among the pickable
/// rows (-1: none); `pick(i)` hears a press on the i-th pickable row (an
/// item or a "Show n more"). `lead` gives an item its lead.
pub fn jump_list(rows: &[Row], active: isize, query: &str, lead: impl Fn(&Item) -> Lead, pick: Rc<dyn Fn(usize, &mut Window, &mut App)>) -> Vec<AnyElement> {
    if rows.is_empty() {
        return vec![div().px(T::S_2).py(T::S_3).text_size(T::TX).text_color(T::t2()).child(nothing(query)).into_any_element()];
    }
    let mut n = 0usize;
    rows.iter().map(|r| match r {
        Row::Head(g) => div().px(T::S_2).pt(T::S_2).pb(T::S_1).text_size(T::TX_META).text_color(T::t3()).child(SharedString::from(g.to_string())).into_any_element(),
        Row::Item(it) => {
            let i = n; n += 1;
            let p = pick.clone();
            jump_row(("jump-it", i), lead(it), it.title.clone(), it.meta.clone(), active == i as isize)
                .on_click(move |_, w, cx| p(i, w, cx)).into_any_element()
        }
        Row::More { count, .. } => {
            let i = n; n += 1;
            let p = pick.clone();
            jump_row(("jump-it", i), Lead::None, more_words(*count), "", active == i as isize)
                .on_click(move |_, w, cx| p(i, w, cx)).into_any_element()
        }
    }).collect()
}

/// The dialog: the field over the list. `scroll` keeps the keyboard's row in
/// view (the caller scrolls it to the row on a key).
pub fn jump_dialog(field: impl IntoElement, list: Vec<AnyElement>, scroll: &ScrollHandle, window: &Window) -> Div {
    let vh = window.viewport_size().height;
    div().flex().flex_col().w(T::JUMP_W).max_h(vh - T::JUMP_ROOM).p(T::S_2).rounded(T::R_CARD).border_1().border_color(T::line_2())
        .bg(T::bg2()).shadow(T::shadow_float()).text_color(T::t1())
        .child(div().flex().flex_none().items_center().gap(T::S_2).child(div().flex_1().min_w_0().child(field)))
        .child(div().id("jump-list").flex_1().min_h_0().max_h(vh * T::JUMP_LIST).mt(T::S_2).overflow_y_scroll().track_scroll(scroll)
            .flex().flex_col().children(list))
}
