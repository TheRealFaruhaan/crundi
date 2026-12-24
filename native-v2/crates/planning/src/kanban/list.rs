//! The List's rows: a card in two lines, its press the edit form, "…" its
//! menu; it drags within its section, to another and onto a chat, as a card
//! does.

use super::{act, board::list_sub, cols::{flash, focus_of, on_card, Inputs, Spot}, sizes::O_DRAGGED, view::b4};
use crate::util::eid;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

pub(super) fn row(s: &Spot, inp: &Inputs, _: &mut Window) -> impl IntoElement {
    Li { s: s.clone(), inp: inp.clone() }
}

#[derive(IntoElement)]
struct Li { s: Spot, inp: Inputs }

impl RenderOnce for Li {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let Li { s, inp } = self;
        let (cd, here) = (s.card.clone(), inp.here.clone());
        let id = cd.id.clone();
        let f = focus_of(&inp.focus, &id, cx);
        let tone = cd.run.as_ref().map(|r| r.line_tone()).unwrap_or("");
        let (h1, id1) = (here.clone(), id.clone());
        let line = w::lrow(eid("kanban-li", &id), cd.title.clone()).icon(Ico::Kanban).sub(list_sub(&cd)).sub_tone(tone).keys(&f)
            .on(move |window, cx| {
                // The click a drag ends with opens nothing.
                if h1.boxes.borrow().drag_ended.is_some_and(|t| t.elapsed() < std::time::Duration::from_millis(350)) { return; }
                act(&h1, "edit-task", &id1, "", window, cx)
            });
        let more = w::row_icon_button(eid("kanban-li-more", &id), IconName::Ellipsis, "Task actions");
        let more = if s.open == "menu" { w::look(more, w::Kind::IconOn).bg(T::bg3()) } else { more };
        let (h2, id2) = (here.clone(), id.clone());
        let more = more.on_click(move |e, window, cx| {
            let b = super::control_box(&h2, &id2, "menu").unwrap_or_default();
            super::click_control(&h2, &id2, "menu", b, e.is_keyboard(), window, cx);
        });
        let tell = |what: &'static str| { let (boxes, id, col) = (here.boxes.clone(), id.clone(), s.col.clone()); canvas(move |b, _, _| {
            let mut bx = boxes.borrow_mut();
            if what.is_empty() { bx.cards.push((col, id, b4(b))); } else { bx.controls.retain(|c| c.0 != id); bx.controls.push((id, what.into(), b4(b))); }
        }, |_, _, _, _| {}).absolute().top_0().left_0().size_full() };
        on_card(div().relative().w_full().flex().items_center().gap(T::S_1).min_w_0().rounded(T::R_CTL), &s, None, &inp)
            .on_drag(w::RefDrag::new("kanban-task", &id, cd.title.clone()), |_, _, _, cx| cx.new(|_| crate::util::NoGhost))
            .when(s.dragged, |d| d.opacity(O_DRAGGED))
            .on_mouse_down(MouseButton::Left, { let (h, cd) = (here.clone(), cd.clone()); move |e, _, cx| super::press(&h, &cd.id, &cd.title, e.position, cx) })
            .on_mouse_up(MouseButton::Left, { let h = here.clone(); move |_, _, cx| super::pointer_up(&h, cx) })
            .on_mouse_up_out(MouseButton::Left, { let (h, id) = (here.clone(), id.clone()); move |_, _, cx| super::release(&h, &id, cx) })
            .child(tell(""))
            .child(div().flex_1().min_w_0().child(line))
            .child(div().relative().flex_none().child(more).child(tell("menu")))
            .children(flash(s.flash, T::R_CTL))
            .when(s.line, |d| d.child(w::drop_mark(w::Drop::Before, px(0.), T::R_CTL)))
            .when(s.after, |d| d.child(w::drop_mark(w::Drop::After, px(0.), T::R_CTL)))
    }
}
