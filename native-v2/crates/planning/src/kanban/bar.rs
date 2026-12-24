//! Kanban's toolbar: Add task, then Trash with its count, History and Media,
//! then Board | List at the right. It folds by its own width and never cuts
//! Board | List: under 480 the three are icon buttons with their counts,
//! under 360 Board | List is its two icons, under 300 Add task is its plus.

use super::{act, sizes::*, Here};
use crundi_core::driver::rendered;
use crundi_theme::{Ico, T};
use crundi_widgets::{self as w, IconName, Kind};
use gpui::{prelude::FluentBuilder as _, *};

pub struct Toolbar { here: Here, shows: String, trash: usize, width: Pixels, _sub: Subscription }

/// How far it is folded at a width: (the three as icons, Board | List as
/// icons, Add task as its plus).
pub(super) fn folds(w: Pixels) -> (bool, bool, bool) { (w < BAR_ICONS, w < BAR_SEG, w < BAR_PLUS) }

impl Toolbar {
    pub(super) fn new(here: Here, cx: &mut Context<Self>) -> Self {
        let sub = cx.observe(&here.st, |this: &mut Self, s, cx| {
            let k = s.read(cx);
            let (v, n) = (k.shows().to_string(), k.trash.0.len());
            if v != this.shows || n != this.trash { this.shows = v; this.trash = n; cx.notify(); }
        });
        let (shows, trash) = { let k = here.st.read(cx); (k.shows().to_string(), k.trash.0.len()) };
        Toolbar { here, shows, trash, width: px(0.), _sub: sub }
    }
    pub(super) fn set_width(&mut self, w: Pixels, cx: &mut Context<Self>) { let was = folds(self.width); self.width = w; if folds(w) != was { cx.notify(); } }
}

impl Render for Toolbar {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        rendered("kanban-toolbar");
        let (icons, seg_icons, plus) = folds(self.width);
        let (trash, history) = (self.shows == "trash", self.shows == "history");
        let go = |a: &'static str| { let h = self.here.clone(); move |_: &ClickEvent, window: &mut Window, cx: &mut App| act(&h, a, "", "", window, cx) };
        // Trash and History pressed again go back to the board.
        let page = |a: &'static str, on: bool| go(if on { "view-board" } else { a });
        let ghost = |on: bool| if on { Kind::Open } else { Kind::Ghost };
        let lit = |b: gpui_component::button::Button, on: bool| if on { b.bg(T::bg3()) } else { b };
        let add = if plus {
            // (Its label stays for a screen reader: the tip.)
            w::sized(w::look(gpui_component::button::Button::new("kanban-add"), Kind::Primary), None, Some(IconName::Plus), false, w::Ctl::Small).tooltip("Add task")
        } else { w::small_button("kanban-add", "Add task", Some(IconName::Plus), Kind::Primary) };
        let tools = if icons {
            vec![
                lit(w::icon_count("view-trash", IconName::Trash, self.trash, "Trash", trash), trash).on_click(page("view-trash", trash)),
                lit(w::ico_button("view-history", Ico::History, "History"), history).on_click(page("view-history", history)),
                w::icon_button("kanban-media", IconName::Image, "Media").on_click(go("media")),
            ]
        } else {
            let n = self.trash;
            vec![
                w::small_button("view-trash", "Trash", Some(IconName::Trash), ghost(trash))
                    .when(n > 0, |b| b.child(div().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(n.to_string()))).on_click(page("view-trash", trash)),
                // (Its icon is Crundi's own: no IconName has it, so it goes
                // in before the label by hand.)
                w::look(gpui_component::button::Button::new("view-history"), ghost(history)).h(T::BTN_H_SM).px(T::BTN_PAD_X_SM).gap(T::BTN_GAP).rounded(T::BTN_RADIUS).flex_none()
                    .child(w::find::mark("History")).child(w::ico(Ico::History, T::BTN_ICON)).child(div().whitespace_nowrap().text_size(T::BTN_TEXT_SM).font_weight(T::BTN_WEIGHT).child("History")).on_click(page("view-history", history)),
                w::small_button("kanban-media", "Media", Some(IconName::Image), Kind::Ghost).on_click(go("media")),
            ]
        };
        // On Trash and History neither is chosen.
        let on = match self.shows.as_str() { "board" => 0, "list" => 1, _ => usize::MAX };
        let h = self.here.clone();
        let pick = move |i: &usize, window: &mut Window, cx: &mut App| act(&h, "layout", "", if *i == 1 { "list" } else { "board" }, window, cx);
        let seg = if seg_icons { w::segmented_icons("kanban-layout", &[&[IconName::Kanban], &[IconName::List]], on, pick) } else { w::segmented("kanban-layout", &["Board", "List"], on, pick) };
        // One paint layer (w::layer): the bar is replayed every frame.
        w::layer(div().w_full().p(T::S_3).child(div().w_full().h(T::H_SM).flex().items_center().gap(T::S_2).min_w_0()
            .child(add.on_click(go("add-task"))).children(tools).child(div().flex_1().min_w_0()).child(seg)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn folds_as_the_webs_container_queries() {
        assert_eq!(folds(px(480.)), (false, false, false));
        assert_eq!(folds(px(479.)), (true, false, false));
        assert_eq!(folds(px(360.)), (true, false, false));
        assert_eq!(folds(px(359.)), (true, true, false));
        assert_eq!(folds(px(299.)), (true, true, true));
    }
}
