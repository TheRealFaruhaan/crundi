//! The layers over the board: the dragged card's clone, and a card's
//! attachments strip.

use super::{Drag, KStore};
use crundi_core::driver::rendered;
use crundi_theme::T;
use crundi_widgets::{self as w, IconName};
use gpui::{prelude::FluentBuilder as _, *};

pub struct Overlay { store: Entity<KStore>, drag: Entity<Drag>, focus: FocusHandle, focused_for: Option<String>, _subs: Vec<Subscription> }

impl Overlay {
    pub(super) fn new(store: Entity<KStore>, _embedded: bool, cx: &mut Context<Self>) -> Self {
        let drag = store.read(cx).drag.clone();
        let mut clip = store.read(cx).clip.clone();
        let subs = vec![
            cx.observe(&drag, |_, _, cx| cx.notify()),
            // The strip and its pictures: redrawn when they change.
            cx.observe(&store, move |_, s, cx| { let c = s.read(cx).clip.clone(); if c != clip || c.is_some() { clip = c; cx.notify(); } }),
        ];
        Overlay { store, drag, focus: cx.focus_handle(), focused_for: None, _subs: subs }
    }
}

impl Render for Overlay {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("kanban-overlay");
        let d = self.drag.read(cx);
        let held = d.press.is_some();
        let mut root = div().size_full()
            .child(canvas(|_, _, _| {}, move |_, _, window, _| {
                // While a card is held, the pointer anywhere on the window moves it (and lets go of it).
                if !held { return; }
                window.on_mouse_event(|e: &MouseMoveEvent, phase, _, cx| {
                    // The test driver's moves carry no pressed button, so the held card is ours to track.
                    if phase == DispatchPhase::Bubble && (e.pressed_button == Some(MouseButton::Left) || std::env::var("CRUNDI_TEST_PORT").is_ok()) { super::pointer_move(e.position, cx); }
                });
                window.on_mouse_event(|e: &MouseUpEvent, phase, _, cx| { if phase == DispatchPhase::Bubble && e.button == MouseButton::Left { super::pointer_up(cx); } });
            }).absolute().top_0().left_0().size_full());
        // The dragged card's clone (.drag-clone): its box and title, following the pointer.
        if let Some(d) = d.drag.as_ref() {
            root = root.child(deferred(anchored().position(point(px(d.x - d.grab.0), px(d.y - d.grab.1))).child(
                div().w(px(d.w)).h(px(d.h)).overflow_hidden().opacity(T::KANBAN_O_CLONE).p(T::SP_12).rounded(T::R_CARD).border_1().border_color(T::accent()).bg(T::bg_card())
                    .shadow_lg().text_size(T::TEXT_14).font_weight(T::W_SEMIBOLD).text_color(T::text()).child(d.title.clone()),
            )).with_priority(1));
        }
        // The strip takes the keys as it opens (its Esc closes it).
        let task = self.store.read(cx).clip.as_ref().map(|c| c.task.clone());
        if task != self.focused_for {
            self.focused_for = task.clone();
            if task.is_some() { let f = self.focus.clone(); cx.defer_in(window, move |_, window, cx| window.focus(&f, cx)); }
        }
        root.children(clip_pop(&self.store, &self.focus, window, cx))
    }
}

/// A card's attachments (.kc-media-pop): thumbnails (or "No attachments
/// yet") and the + that opens the task's media, against the paperclip (the
/// web's placePop: under it, right edges together; above it when there is no
/// room below). It blocks nothing: a press anywhere else, Esc, or the board
/// scrolling closes it (a press on the paperclip is the paperclip's toggle).
/// Where the strip goes (the web's placePop): under the paperclip, right
/// edges together; above it when there is no room below; 8 px inside the window.
pub(crate) fn pop_rect(c: &super::Clip, vp: Size<Pixels>) -> Bounds<Pixels> {
    let btn = &c.btn;
    let pw = (px(c.w) - T::SP_8).clamp(T::KANBAN_POP_MIN, T::KANBAN_POP_MAX);
    let ph = T::KANBAN_THUMB + T::SP_8 * 2. + px(2.);
    let gap = T::SP_4;
    let left = (px(btn.x + btn.w) - pw).min(vp.width - pw - T::SP_8).max(T::SP_8);
    let below = px(btn.y + btn.h) + gap;
    let top = if below + ph > vp.height - T::SP_8 { (px(btn.y) - ph - gap).max(T::SP_8) } else { below };
    Bounds { origin: point(left, top), size: size(pw, ph) }
}

pub(super) fn clip_pop(store: &Entity<KStore>, focus: &FocusHandle, window: &Window, cx: &App) -> Option<AnyElement> {
    let k = store.read(cx);
    let clip = k.clip.as_ref()?;
    let super::Clip { task, btn, .. } = clip;
    let r = pop_rect(clip, window.viewport_size());
    let (left, top, pw, ph) = (r.origin.x, r.origin.y, r.size.width, r.size.height);
    let items = k.media_task.get(task).cloned().unwrap_or_default();
    let mut strip = div().id("kanban-clip-strip").flex_1().min_w_0().overflow_x_scroll().flex().items_center().gap(T::SP_6).p(T::SP_8);
    if items.is_empty() { strip = strip.child(div().px(T::SP_4).text_size(T::TEXT_12).text_color(T::text_muted()).child("No attachments yet")); }
    for (i, it) in items.iter().enumerate() {
        let id = it.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let kind = it.get("kind").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let pic = k.thumbs.get(&id).cloned().flatten();
        let icon = match kind.as_str() { "video" => IconName::Film, "audio" => IconName::Music, "pdf" => IconName::FileText, "image" => IconName::Image, _ => IconName::File };
        strip = strip.child(div().id(("kanban-thumb", i)).flex_none().size(T::KANBAN_THUMB).rounded(T::R_CONTROL).border_1().border_color(T::border())
            .hover(|d| d.border_color(T::accent())).bg(T::bg_tertiary()).overflow_hidden().cursor_pointer().flex().items_center().justify_center()
            .text_color(T::text_secondary())
            .map(|d| match pic { Some(p) => d.child(img(ImageSource::Image(p)).size_full().object_fit(ObjectFit::Cover)), None => d.child(w::icon(icon, T::ICON_XL)) })
            .on_click(move |_, _, cx| super::open_media(&id, cx)));
    }
    let b = *btn;
    Some(deferred(anchored().position(point(left, top)).child(
        div().id("kanban-clip-pop").w(pw).h(ph).flex().rounded(T::R_FIELD).border_1().border_color(T::border())
            .bg(T::bg_secondary()).shadow_lg().overflow_hidden().occlude()
            // Esc closes it (the web's keydown on the document).
            .track_focus(focus)
            .on_key_down(|e: &KeyDownEvent, _, cx| if e.keystroke.key == "escape" { super::clip_close(cx); cx.stop_propagation(); })
            .on_mouse_down_out(move |e: &MouseDownEvent, _, cx| {
                let (x, y) = (f32::from(e.position.x), f32::from(e.position.y));
                if !b.has(x, y) { super::clip_close(cx); }
            })
            .child(strip)
            .child(div().flex_none().h_full().border_l_1().border_color(T::border_subtle()).flex().items_center().px(T::SP_4)
                .child(w::square_button("kanban-clip-add", IconName::Plus, "Attach a file", w::SquareLook::Plain, T::SP_40, T::ICON_XL)
                    .on_click({ let t = task.to_string(); move |_, _, cx| super::media_task(&t, cx) }))),
    )).with_priority(1).into_any_element())
}

