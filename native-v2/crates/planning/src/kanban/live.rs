//! The live card: the one under the pointer, or in use (one at rest is
//! card_el.rs's painted element, with the same places and looks).

use super::{act, board::{self, Card}, cols::Inputs, view::b4};
use crate::util::eid;
use crundi_theme::T;
use crundi_widgets::{self as w, IconName};
use gpui::{prelude::FluentBuilder as _, *};
use std::{cell::RefCell, rc::Rc};

/// Where a control was painted (its pop opens against it: the web's placePop).
pub(super) fn report(boxes: &Rc<RefCell<super::Boxes>>, task: &str, ctl: String) -> impl IntoElement {
    let (boxes, task) = (boxes.clone(), task.to_string());
    canvas(move |b, _, _| boxes.borrow_mut().controls.push((task, ctl, b4(b))), |_, _, _, _| {}).absolute().top_0().left_0().size_full()
}


/// The live card (the one under the pointer, or in use; one at rest is
/// card_el.rs's element).
#[allow(clippy::too_many_arguments)]
pub(super) fn card_el(cd: &Card, status: &str, dragged: bool, clip_open: bool, card_w: Pixels, inp: &Inputs, _live: bool, cx: &App) -> AnyElement {
    let fold = card_w < if cd.compact { T::KANBAN_CARD_FOLD_COMPACT } else { T::KANBAN_CARD_FOLD };
    let id = cd.id.clone();
    let sid = SharedString::from(cd.id.clone());
    let a = |name: &'static str, id: String| move |_: &ClickEvent, window: &mut Window, cx: &mut App| act(name, &id, "", window, cx);

    // The title row: title, the mind map count, the paperclip, the menu (compact).
    let mut title = div().flex().items_start().gap(T::SP_8)
        .child(div().relative().flex_1().min_w_0().text_size(T::TEXT_14).font_weight(T::W_SEMIBOLD).text_color(T::text()).child(cd.title.clone()).child(w::find::mark(cd.title.clone())));
    if cd.mm > 0 {
        title = title.child(div().id(eid("kanban-mm", &sid)).relative().flex_none().mt(T::SP_2).cursor_pointer()
            .child(w::icon_tag(IconName::Share2, cd.mm.to_string(), "accent"))
            .child(w::find::label_mark(format!("{} linked mindmap idea(s)", cd.mm)))
            .tooltip(w::tooltip(format!("{} linked mindmap idea(s)", cd.mm)))
            .on_click(a("goto-mindmap", id.clone())));
    }
    let tid = id.clone();
    // .card-clip: borderless and muted (secondary with attachments); open,
    // the tertiary fill and the border (the web's .card-clip.open).
    let clip_btn = if cd.media > 0 { w::ghost(eid("kanban-clip", &sid), cd.media.to_string()).icon(IconName::Paperclip).tooltip("Attachments") }
        else { w::icon_button(eid("kanban-clip", &sid), IconName::Paperclip, "Attachments") };
    // (The card at rest paints the same colours: card_el.rs.)
    let (bg, fg, edge) = super::card_el::clip_look(cd.media > 0, clip_open);
    let clip_btn = tinted(clip_btn, (bg, fg, edge), (T::bg_tertiary(), T::text(), T::border()), cx);
    title = title.child(div().relative().flex_none().child(clip_btn.on_click(move |_, _, cx| {
        let b = super::control_box(&tid, "clip", cx).unwrap_or_default();
        super::clip_open(&tid, b, f32::from(card_w), cx);
    })).child(report(&inp.boxes, &id, "clip".into())));
    if cd.compact { title = title.child(menu_btn(eid("kanban-menu-c", &sid), false, cd.menu_open, cx).on_click(a("card-menu", id.clone()))); }

    let mut col = div().flex().flex_col().px(T::SP_12).pt(T::SP_12).pb(T::SP_10).child(title);
    if !cd.desc.is_empty() { col = col.child(div().relative().w_full().min_w_0().text_size(T::TEXT_12).text_color(T::text_secondary()).child(cd.desc.clone()).child(w::find::mark(cd.desc.clone()))); }

    // Subtasks, the new-subtask row, and the progress line.
    if cd.total > 0 || cd.adding {
        let mut list = div().flex().flex_col().pt(T::SP_8).gap(px(1.));
        for td in cd.todos.iter() { list = list.child(todo_row(&cd.id, td, card_w, &inp.boxes)); }
        if cd.adding {
            if let Some(i) = inp.todo.clone() {
                list = list.child(div().flex().items_center().gap(T::SP_8).pl(T::SP_6).pr(T::SP_4).py(T::SP_4).rounded(T::R_CONTROL)
                    .bg(T::bg_tertiary()).border_1().border_color(T::accent_edge())
                    .capture_key_down(|e, window, cx| if e.keystroke.key == "escape" { super::cancel_line(true, window, cx); })
                    .child(w::check(eid("kanban-ghost", &sid), "", false, |_, _, _| {}))
                    .child(div().flex_1().child(w::input(&i))));
            }
        }
        col = col.child(list);
    }
    if cd.total > 0 {
        let frac = cd.done as f32 / cd.total.max(1) as f32;
        col = col.child(div().flex().items_center().gap(T::SP_8).pt(T::SP_8)
            .child(div().flex_1().h(T::SP_2 + px(1.)).rounded(T::R_PILL).bg(T::bg_tertiary()).overflow_hidden()
                .child(div().h_full().w(relative(frac)).rounded(T::R_PILL).bg(if cd.done == cd.total { T::green() } else { T::accent() })))
            .child(div().text_size(T::TEXT_11).text_color(T::text_muted()).child(format!("{} of {}", cd.done, cd.total))));
    }
    // The footer: the menu, then + Subtask (not on a compact card).
    if !cd.compact {
        col = col.child(div().flex().items_center().gap(T::SP_6).pt(T::SP_10)
            .child(menu_btn(eid("kanban-menu", &sid), true, cd.menu_open, cx).on_click(a("card-menu", id.clone())))
            .child(w::button(eid("kanban-sub", &sid), "Subtask").icon(IconName::Plus).tooltip("Add a subtask").on_click(a("add-subtask", id.clone()))));
    }
    // The card's actions, under its menu.
    if cd.menu_open {
        let edit = if fold { w::icon_button(eid("kanban-edit", &sid), IconName::Pencil, "Edit task") } else { w::button(eid("kanban-edit", &sid), "Edit").icon(IconName::Pencil).tooltip("Edit task") };
        let del = if fold { w::icon_button(eid("kanban-del", &sid), IconName::Trash, "Delete task") } else { w::ghost(eid("kanban-del", &sid), "Delete").icon(IconName::Trash).tooltip("Delete task") };
        col = col.child(div().flex().flex_col().gap(T::SP_8).pt(T::SP_8).child(w::rule())
            .child(div().flex().items_center().gap(T::SP_6)
                .when(cd.compact, |d| d.child(w::button(eid("kanban-sub2", &sid), "Subtask").icon(IconName::Plus).tooltip("Add a subtask").on_click(a("add-subtask", id.clone()))))
                .child(w::icon_button(eid("kanban-brain", &sid), IconName::Share2, "Brainstorm this task in the Mindmap").on_click(a("brainstorm", id.clone())))
                .child(edit.on_click(a("edit-task", id.clone())))
                .child(div().flex_1())
                .child(del.on_click(a("del-task", id.clone())))));
    }
    let title_text = cd.title.clone();
    let (st_, id2, boxes, b2) = (status.to_string(), cd.id.clone(), inp.boxes.clone(), inp.boxes.clone());
    div().id(eid("kanban-card", &sid)).relative().flex_none().rounded(T::R_CARD).border_1().bg(T::bg_card())
        // Dropped on a chat's box or a terminal: its task id goes in (the
        // shared drag layer; on the board the drag below moves it).
        .on_drag(w::RefDrag::new("kanban-task", &cd.id, cd.title.clone()), |_, _, _, cx| cx.new(|_| crate::util::NoGhost))
        .border_color(T::border()).hover(|d| d.border_color(T::kanban_slate_edge()))
        .when(dragged, |d| d.opacity(T::KANBAN_O_DIM))
        .cursor(if dragged { CursorStyle::ClosedHand } else { CursorStyle::OpenHand })
        // Its box, as painted (the drop target, a press's grab).
        .child(canvas(move |b, _, _| boxes.borrow_mut().cards.push((st_, id2, b4(b))), |_, _, _, _| {}).absolute().top_0().left_0().size_full())
        // A press anywhere arms a drag; past a few px it moves (mod.rs pointer_move).
        .on_mouse_down(MouseButton::Left, move |e, _, cx| {
            // A press on a subtask is the subtask's own drag (the web's interactiveSelector).
            if std::mem::take(&mut b2.borrow_mut().sub_press) { return; }
            super::press(&id, &title_text, e.position, cx)
        })
        // Its own release lets go too: a press and release in one frame
        // come before the overlay listens for the release (F213).
        .on_mouse_up(MouseButton::Left, |_, _, cx| super::pointer_up(cx))
        // Released off it (a flick onto a terminal in one frame): it lets go
        // of itself if it is the one held.
        .on_mouse_up_out(MouseButton::Left, { let id = cd.id.clone(); move |_, _, cx| super::release(&id, cx) })
        .child(col)
        .into_any_element()
}

/// One subtask row (.kanban-todo): checkbox, text, media count, "…". It is
/// a drag source of its own (a subtask id dropped on a chat or terminal).
pub(super) fn todo_row(task: &str, td: &board::Todo, card_w: Pixels, boxes: &Rc<RefCell<super::Boxes>>) -> AnyElement {
    let key = SharedString::from(format!("{task}-{}", td.id));
    let (t1, d1, done) = (task.to_string(), td.id.clone(), td.done);
    let (t2, d2) = (task.to_string(), td.id.clone());
    let (text, b1) = (td.text.clone(), boxes.clone());
    let row = div().id(eid("kanban-todo", &key)).group("kanban-todo").flex().items_start().gap(T::SP_8).pl(T::SP_6).pr(T::SP_4).py(T::SP_4)
        .rounded(T::R_CONTROL).hover(|d| d.bg(T::bg_hover()))
        .tooltip(w::tooltip("Drag onto a terminal to insert this subtask id"))
        .on_mouse_down(MouseButton::Left, move |_, _, _| b1.borrow_mut().sub_press = true)
        .child(div().pt(T::SP_2).child(w::check(eid("kanban-tick", &key), "", done, move |v, _, cx| super::toggle_todo(&t1, &d1, *v, cx))))
        .child(div().relative().flex_1().min_w_0().text_size(T::TEXT_13).text_color(if done { T::text_muted() } else { T::text() }).child(td.text.clone()).child(w::find::mark(td.text.clone())))
        .when(td.media > 0, |d| d.child(w::button(eid("kanban-tmedia", &key), td.media.to_string()).icon(IconName::Paperclip).tooltip("Subtask media").on_click({ let (t, d) = (task.to_string(), td.id.clone()); move |_, _, cx| super::media_todo(&t, &d, cx) })))
        .child(div().relative().opacity(T::KANBAN_O_CARET).group_hover("kanban-todo", |d| d.opacity(1.))
            .child(w::icon_button(eid("kanban-tmore", &key), IconName::Ellipsis, "Subtask actions").on_click(move |_, _, cx| {
                let b = super::control_box(&t2, &format!("more:{d2}"), cx).unwrap_or_default();
                super::todo_menu(&t2, &d2, b, cx);
            }))
            .child(report(boxes, task, format!("more:{}", td.id))));
    // The ghost: the row itself (the web's drag-clone of it).
    let ghost_w = card_w - T::SP_12 * 2. + T::SP_6 * 2.;
    w::drag_ref_row(row, "kanban-subtask", &td.id, text.clone(), ghost_w, move || {
        div().flex().items_start().gap(T::SP_8).pl(T::SP_6).pr(T::SP_4).py(T::SP_4).rounded(T::R_CONTROL).bg(T::bg_card()).border_1().border_color(T::border())
            .child(div().pt(T::SP_2).child(w::check("kanban-ghost-tick", "", done, |_, _, _| {})))
            .child(div().flex_1().min_w_0().text_size(T::TEXT_13).text_color(if done { T::text_muted() } else { T::text() }).child(text.clone()))
            .into_any_element()
    }).into_any_element()
}

/// The card's menu button (.kc-menu): in the footer bordered and secondary,
/// in a compact card's title borderless and muted; open, it is outlined and
/// tinted (.kanban-card.menu-open .kc-menu: the accent's edge, accent-dim,
/// its lighter text), and stays so while hovered (the open rule outranks
/// the hover one). Hovered shut: the tertiary fill, the primary text and an
/// edge (the footer's #3c3c58, the title's border).
pub(super) fn menu_btn(id: ElementId, foot: bool, open: bool, cx: &App) -> gpui_component::button::Button {
    let rest = super::card_el::menu_look(foot, open);
    let hover = if open { (T::accent_dim(), T::accent_hover(), T::accent()) }
        else { (T::bg_tertiary(), T::text(), if foot { T::kanban_btn_edge() } else { T::border() }) };
    tinted(w::icon_button(id, IconName::Menu, "Task actions"), rest, hover, cx)
}

/// A card button with its own colours at rest (background, text, edge) and
/// hovered (F215): a custom look, so the button's hover paints these and
/// keeps the 1 px edge (a ghost's hover clears the edge and fills with the
/// theme's accent).
pub(super) fn tinted(b: gpui_component::button::Button, (bg, fg, edge): (Option<Hsla>, Hsla, Hsla), (hbg, hfg, hedge): (Hsla, Hsla, Hsla), cx: &App) -> gpui_component::button::Button {
    use gpui_component::button::{ButtonCustomVariant, ButtonVariants as _};
    let v = ButtonCustomVariant::new(cx).color(hedge).foreground(hfg).hover(hbg).active(hbg);
    b.custom(v).border_1().border_color(edge).text_color(fg).bg(bg.unwrap_or(transparent_black()))
}
