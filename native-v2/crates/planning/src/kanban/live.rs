//! The live card: the one under the pointer, or in use (one at rest is
//! card_el.rs's painted element). It is the same drawing with the real
//! controls in the places it laid out.

use super::{board::{self, Card}, card_el::{laid, tell, Key, Laid}, cols::Inputs, sizes::*, Here};
use crate::util::eid;
use crundi_theme::T;
use crundi_widgets::{self as w, IconName};
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;

/// The drawing of a live card, and what it tells (its words, its boxes): over
/// the card's edge too (an absolute child stands inside it).
fn drawing(l: Rc<Laid>, card: Rc<Card>, col: String, here: Here) -> impl IntoElement {
    let l2 = l.clone();
    canvas(move |b, window, _| tell(&l, &card, &col, &here, b, window), move |b, _, window, cx| crate::paint::paint_draw(&l2.draw, b.origin, window, cx)).absolute().top(px(-1.)).left(px(-1.)).right(px(-1.)).bottom(px(-1.))
}

/// A box of the card's, against its edge (an absolute child stands inside
/// the 1 px edge).
fn place(b: &Bounds<Pixels>) -> Div { div().absolute().left(b.origin.x - px(1.)).top(b.origin.y - px(1.)).w(b.size.width).h(b.size.height) }

/// The card's own little controls (`.kan-meta__b`, `.kan-run`): their words
/// are the drawing's; here is their fill, their tip and their press.
fn over(id: ElementId, at: &Bounds<Pixels>, name: &str, tip: String, open: bool, card: &str, inp: &Inputs, press: impl Fn(&mut Window, &mut App) + 'static) -> Stateful<Div> {
    let (key, hover, view) = ((card.to_string(), name.to_string()), inp.lit.clone(), inp.view);
    place(at).id(id).rounded(T::R_CTL).cursor_pointer().hover(|d| d.bg(T::bg3()))
        .tab_index(0).focus_visible(|d| d.border_2().border_color(T::accent()))
        .aria_label(SharedString::from(tip.clone())).role(Role::Button)
        // (None while what it opens is open: it would lie over it.)
        .map(|d| if open { d.bg(T::bg3()) } else { d.tooltip(w::tooltip(tip)) })
        .on_hover(move |on, _, cx| { let mut h = hover.borrow_mut(); if *on { *h = Some(key.clone()) } else if h.as_ref() == Some(&key) { *h = None } drop(h); cx.notify(view); })
        .on_click(move |_, window, cx| press(window, cx))
}

/// A row "…" (`w::row_icon_button`), lit while its menu is open; its
/// menu opens by a press.
fn more(id: ElementId, at: &Bounds<Pixels>, tip: &'static str, open: bool, press: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Div {
    let b = w::row_icon_button(id, IconName::Ellipsis, tip);
    place(at).child(if open { w::look(b, w::Kind::IconOn).bg(T::bg3()) } else { b }.on_click(press))
}

/// The live card. `keys`: the keys are in it (every subtask's "…" shows).
#[allow(clippy::too_many_arguments)]
pub(super) fn card_el(card: &Rc<Card>, col: &str, dragged: bool, open: &str, card_w: Pixels, inp: &Inputs, keys: bool, window: &mut Window, cx: &mut App) -> AnyElement {
    let cd = card.clone();
    let here = inp.here.clone();
    let id = SharedString::from(cd.id.clone());
    let lit = inp.lit.borrow().as_ref().filter(|(c, _)| *c == cd.id).map(|(_, n)| n.clone());
    let l = laid(Key { card: cd.clone(), dragged: false, width: card_w, live: true, lit }, &inp.live, window, cx);
    let click = |ctl: String| { let (here, id) = (here.clone(), cd.id.clone()); move |kb: bool, window: &mut Window, cx: &mut App| {
        let b = super::control_box(&here, &id, &ctl).unwrap_or_default();
        super::click_control(&here, &id, &ctl, b, kb, window, cx);
    } };

    let mut el = div().id(eid("kanban-card", &id)).relative().w_full().h(l.draw.h).flex_none().rounded(T::R_CARD).border_1().border_color(T::line()).bg(T::bg2()).hover(|d| d.bg(T::bg3()))
        // Dropped on a chat's box or a terminal: its task id goes in (the
        // shared drag layer; on the board the drag of drag.rs moves it).
        .on_drag(w::RefDrag::new("kanban-task", &cd.id, cd.title.clone()), |_, _, _, cx| cx.new(|_| crate::util::NoGhost))
        .when(dragged, |d| d.opacity(O_DRAGGED))
        .cursor(if dragged { CursorStyle::ClosedHand } else { CursorStyle::OpenHand })
        // A press anywhere but on a control arms a drag; past a few px it moves.
        .on_mouse_down(MouseButton::Left, { let (here, cd) = (here.clone(), cd.clone()); move |e, _, cx| super::press(&here, &cd.id, &cd.title, e.position, cx) })
        // Its own release lets go too: a press and release in one frame
        // come before the overlay listens for the release (F213).
        .on_mouse_up(MouseButton::Left, { let here = here.clone(); move |_, _, cx| super::pointer_up(&here, cx) })
        // Released off it (a flick onto a terminal in one frame): it lets go
        // of itself if it is the one held.
        .on_mouse_up_out(MouseButton::Left, { let (here, id) = (here.clone(), cd.id.clone()); move |_, _, cx| super::release(&here, &id, cx) });
    // The subtasks' rows go under the drawing (they drag, light their "…"
    // and say what they are for), the controls over it.
    for (b, i) in &l.rows { el = el.child(sub_row(&cd, *i, b, card_w, &l, open, keys, inp)); }
    el = el.child(drawing(l.clone(), cd.clone(), col.to_string(), here.clone()));
    for (b, name) in &l.draw.hits {
        let go = click(name.clone());
        let cid = |p: &str| eid(p, &id);
        match name.split_once(':').map(|x| x.0).unwrap_or(name) {
            "menu" => el = el.child(more(cid("kanban-menu"), b, "Task actions", open == "menu", move |e, window, cx| go(e.is_keyboard(), window, cx))),
            "sub" => el = el.child(place(b).child(w::small_button(cid("kanban-sub"), "Subtask", Some(IconName::Plus), w::Kind::Ghost).on_click(move |e, window, cx| go(e.is_keyboard(), window, cx)))),
            "clip" => el = el.child({ let on = open == "clip"; over(cid("kanban-clip"), b, name, "Attachments".into(), on, &id, inp, move |window, cx| go(false, window, cx)) }),
            "mm" => el = el.child(over(cid("kanban-mm"), b, name, "Linked ideas in the Mind map".into(), false, &id, inp, move |window, cx| go(false, window, cx))),
            "run" => {
                let line = cd.run.as_ref().map(|r| r.line.clone()).unwrap_or_default();
                el = el.child(if inp.guest {
                    // A collaborator reads it: a run is the owner's.
                    place(b).id(cid("kanban-run")).when(!line.is_empty(), |d| d.tooltip(w::tooltip(line))).into_any_element()
                } else {
                    let tip = if line.is_empty() { "Open the run".to_string() } else { format!("Open the run: {line}") };
                    over(cid("kanban-run"), b, name, tip, false, &id, inp, move |window, cx| go(false, window, cx)).into_any_element()
                });
            }
            _ => {}
        }
    }
    if let (Some(b), Some(i)) = (&l.new_sub, inp.todo.as_ref().filter(|_| cd.adding)) {
        el = el.child(place(b).flex().items_center().capture_key_down({ let st = here.st.clone(); move |e, window, cx| if e.keystroke.key == "escape" { super::cancel_line(&st, true, window, cx); cx.stop_propagation(); } })
            .child(bare(i, T::TX_DESC, T::W_400, T::LH)));
    }
    el.into_any_element()
}

/// The bare line the blank card and the new subtask are typed on: no box of
/// its own (`.kan-new__in`, `.kan-sub__in`).
pub(super) fn bare(i: &Entity<w::InputState>, size: Pixels, weight: FontWeight, lh: f32) -> impl IntoElement {
    div().w_full().text_size(size).font_weight(weight).text_color(T::t1())
        .child(Styled::h(gpui_component::input::Input::new(i).appearance(false).bordered(false).focus_bordered(false), size * lh).p_0().text_size(size).line_height(relative(lh)))
}

/// One subtask row (`.kan-sub`): it is a drag source of its own (a subtask
/// id dropped on a chat or terminal); its tick, its count and its "…" are
/// the row's, so the "…" shows with the row's hover.
#[allow(clippy::too_many_arguments)]
fn sub_row(cd: &Rc<Card>, i: usize, b: &Bounds<Pixels>, card_w: Pixels, l: &Laid, open: &str, keys: bool, inp: &Inputs) -> AnyElement {
    let td: &board::Todo = &cd.todos[i];
    let (task, id, done, text) = (cd.id.clone(), td.id.clone(), td.done, td.text.clone());
    let key = SharedString::from(format!("{task}-{id}"));
    let group = SharedString::from(format!("kan-sub-{key}"));
    let here = inp.here.clone();
    // A control's box, against the row's.
    let at = |name: &str| l.draw.hits.iter().find(|(_, n)| n == name).map(|(h, _)| Bounds { origin: h.origin - b.origin + point(px(1.), px(1.)), size: h.size });
    let mut row = place(b).id(eid("kanban-todo", &key)).group(group.clone()).cursor(CursorStyle::OpenHand)
        .tooltip(w::tooltip("Drag onto a chat or terminal to insert this subtask id"));
    if let Some(h) = at(&format!("tick:{id}:{done}")) {
        let toggle = { let (st, task, id) = (here.st.clone(), task.clone(), id.clone()); move |cx: &mut App| super::toggle_todo(&st, &task, &id, !done, cx) };
        let (by_key, menu) = (toggle.clone(), super::menus::todo_keys(&here, &task, &id));
        row = row.child(place(&h).id(eid("kanban-tick-k", &key)).rounded(T::R_KEY).tab_index(0).focus_visible(|d| d.shadow(w::looks::ring(T::bg2())))
            .role(Role::CheckBox).aria_label(SharedString::from(format!("Done: {text}")))
            .on_key_down(move |e: &KeyDownEvent, window, cx| {
                if matches!(e.keystroke.key.as_str(), "space" | "enter") && !e.is_held { cx.stop_propagation(); by_key(cx); } else { menu(e, window, cx); }
            })
            .child(w::check(eid("kanban-tick", &key), "", done, move |_, _, cx| toggle(cx))));
    }
    if let Some(h) = at(&format!("tmedia:{id}")) {
        let (st, t, d) = (here.st.clone(), task.clone(), id.clone());
        row = row.child(over(eid("kanban-tmedia", &key), &h, &format!("tmedia:{id}"), "Subtask media".into(), false, &task, inp, move |_, cx| super::media_todo(&st, &t, &d, cx)));
    }
    if let Some(h) = at(&format!("more:{id}")) {
        let name = format!("more:{id}");
        let on = open == name;
        let (h2, t2) = (here.clone(), task.clone());
        row = row.child(more(eid("kanban-tmore", &key), &h, "Subtask actions", on, move |e, window, cx| {
            let b = super::control_box(&h2, &t2, &name).unwrap_or_default();
            super::click_control(&h2, &t2, &name, b, e.is_keyboard(), window, cx);
        }).when(!on && !keys, |d| d.opacity(0.).group_hover(group, |d| d.opacity(1.))));
    }
    // The ghost: the row itself (the web's drag-clone of it).
    let ghost_w = card_w - T::S_3 * 2. - px(2.);
    w::drag_ref_row(row, "kanban-subtask", &id, text.clone(), ghost_w, move || {
        div().flex().items_start().gap(T::S_2).p(T::S_1).rounded(T::R_ITEM).bg(T::bg3()).border_1().border_color(T::line_2())
            .child(div().pt(CHECK_DOWN).child(w::check("kanban-ghost-tick", "", done, |_, _, _| {})))
            .child(div().flex_1().min_w_0().text_size(T::TX_DESC).line_height(relative(T::LH)).text_color(if done { T::t3() } else { T::t2() }).child(text.clone()))
            .into_any_element()
    }).into_any_element()
}
