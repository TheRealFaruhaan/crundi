//! The layers over the board: the dragged card's clone, and a card's
//! attachments.

use super::{board::Box4, sizes::*, Clip, Here};
use crate::util::s;
use crundi_core::driver::rendered;
use crundi_theme::T;
use crundi_widgets::{self as w, IconName};
use gpui::{prelude::FluentBuilder as _, *};

pub struct Overlay { here: Here, clip: Option<Clip>, focus: FocusHandle, focused_for: Option<String>, _subs: Vec<Subscription> }

impl Overlay {
    pub(super) fn new(here: Here, cx: &mut Context<Self>) -> Self {
        let subs = vec![
            cx.observe(&here.drag, |_, _, cx| cx.notify()),
            // The attachments and their pictures: redrawn when they change.
            cx.observe(&here.st, move |this: &mut Self, s, cx| {
                let c = s.read(cx).clip.clone().filter(|c| c.host == this.here.drag.entity_id());
                if c.is_some() || c != this.clip { this.clip = c; cx.notify(); }
            }),
        ];
        Overlay { here, clip: None, focus: cx.focus_handle(), focused_for: None, _subs: subs }
    }
}

impl Render for Overlay {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("kanban-overlay");
        let d = self.here.drag.read(cx);
        let held = d.press.is_some();
        let (here, win) = (self.here.clone(), window.window_handle());
        let mut root = div().size_full()
            .child(canvas(|_, _, _| {}, move |_, _, window, _| {
                here.boxes.borrow_mut().window = Some(win);
                // While a card is held, the pointer anywhere on the window moves it (and lets go of it).
                if !held { return; }
                let h = here.clone();
                window.on_mouse_event(move |e: &MouseMoveEvent, phase, _, cx| {
                    // The test driver's moves carry no pressed button, so the held card is ours to track.
                    if phase == DispatchPhase::Bubble && (e.pressed_button == Some(MouseButton::Left) || std::env::var("CRUNDI_TEST_PORT").is_ok()) { super::pointer_move(&h, e.position, cx); }
                });
                window.on_mouse_event(move |e: &MouseUpEvent, phase, _, cx| { if phase == DispatchPhase::Bubble && e.button == MouseButton::Left { super::pointer_up(&here, cx); } });
            }).absolute().top_0().left_0().size_full());
        // The dragged card's clone (.drag-clone): its box and title, following the pointer.
        if let Some(d) = d.drag.as_ref() {
            root = root.child(deferred(anchored().position(point(px(d.x - d.grab.0), px(d.y - d.grab.1))).child(
                div().w(px(d.w)).h(px(d.h)).overflow_hidden().opacity(O_CLONE).p(T::S_3).rounded(T::R_CARD).border_1().border_color(T::line_2()).bg(T::bg3())
                    .shadow(T::shadow_float()).text_size(T::TX).line_height(relative(TITLE_LH)).font_weight(T::W_500).text_color(T::t1()).child(d.title.clone()),
            )).with_priority(1));
        }
        // The attachments take the keys as they open (Esc closes them).
        let task = self.clip.as_ref().map(|c| c.task.clone());
        if task != self.focused_for {
            self.focused_for = task.clone();
            if task.is_some() { let f = self.focus.clone(); cx.defer_in(window, move |_, window, cx| window.focus(&f, cx)); }
        }
        root.children(self.clip.clone().map(|c| self.attachments(&c, window, cx)))
    }
}

/// Where the attachments go (`CrundiDS.openPop`, `align: 'end'`): under the
/// paperclip, right edges together; above it when there is no room below;
/// 8 inside the window. `n`: how many there are.
pub(crate) fn pop_rect(btn: &Box4, n: usize, vp: Size<Pixels>) -> Bounds<Pixels> {
    // Its title, then rows of squares with "+" the last.
    let room = CLIP_W - (T::GAP_6 + px(1.) + T::S_2) * 2.;
    let per = ((room + T::S_2) / (THUMB + T::S_2)).floor().max(1.);
    let rows = ((n + 1) as f32 / per).ceil();
    let head = GAP_6 + T::TX * T::LH + T::S_05;
    let ph = (T::GAP_6 + px(1.)) * 2. + head + T::S_1 + T::S_2 + THUMB * rows + T::S_2 * (rows - 1.);
    let left = (px(btn.x + btn.w) - CLIP_W).min(vp.width - CLIP_W - T::S_2).max(T::S_2);
    let below = px(btn.y + btn.h) + T::S_1;
    let top = if below + ph > vp.height - T::S_2 { (px(btn.y) - ph - T::S_1).max(T::S_2) } else { below };
    Bounds { origin: point(left, top), size: size(CLIP_W, ph) }
}

/// A square of the attachments (`.kan-thumb`).
fn square(id: impl Into<ElementId>, name: String) -> Stateful<Div> {
    div().id(id).flex_none().size(THUMB).rounded(T::R_CTL).border_1().overflow_hidden().cursor_pointer().flex().items_center().justify_center()
        .text_color(T::t3()).hover(|d| d.border_color(T::line_2()).text_color(T::t1()))
        .tab_index(0).focus_visible(|d| d.border_2().border_color(T::accent())).role(Role::Button).aria_label(SharedString::from(name.clone())).tooltip(w::tooltip(name))
}

impl Overlay {
    /// A card's attachments (`.kan-clip`): 56 squares that open the viewer,
    /// then "+" to attach more. A press anywhere else, Esc, or the board
    /// scrolling closes it (a press on the paperclip is its toggle).
    fn attachments(&self, c: &Clip, window: &Window, cx: &App) -> AnyElement {
        let k = self.here.st.read(cx);
        let items = k.media_task.get(&c.task).cloned().unwrap_or_default();
        let r = pop_rect(&c.btn, items.len(), window.viewport_size());
        let mut grid = div().flex().flex_wrap().gap(T::S_2).pt(T::S_1).px(T::S_2).pb(T::S_2);
        for (i, it) in items.iter().enumerate() {
            let id = s(it, "id");
            let pic = k.thumbs.get(&id).cloned().flatten();
            let icon = match s(it, "kind").as_str() { "video" => IconName::Film, "audio" => IconName::Music, "pdf" => IconName::FileText, "image" => IconName::Image, _ => IconName::File };
            let st = self.here.st.clone();
            grid = grid.child(square(("kanban-thumb", i), s(it, "originalName")).border_color(T::line()).bg(T::bg3())
                .map(|d| match pic { Some(p) => d.child(img(ImageSource::Image(p)).size_full().rounded(T::R_CTL - px(1.)).object_fit(ObjectFit::Cover)), None => d.child(w::icon(icon, THUMB_IC)) })
                .on_click(move |_, _, cx| super::open_media(&st, &id, cx)));
        }
        let (st, st2, task) = (self.here.st.clone(), self.here.st.clone(), c.task.clone());
        grid = grid.child(square("kanban-clip-add", "Attach".into()).border_dashed().border_color(T::line_2()).child(w::icon(IconName::Plus, THUMB_IC)).on_click(move |_, _, cx| super::media_task(&st, &task, cx)));
        let btn = Bounds { origin: point(px(c.btn.x), px(c.btn.y)), size: size(px(c.btn.w), px(c.btn.h)) };
        deferred(anchored().position(r.origin).child(div().w(CLIP_W).child(
            w::pop("kanban-clip-pop").title("Attachments").focus(&self.focus).trigger(btn)
                .on_close(move |_, cx| super::clip_close(&st2, cx)).row(grid),
        ))).with_priority(1).into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn the_attachments_stand_under_their_button() {
        let vp = size(px(1200.), px(800.));
        let btn = Box4 { x: 600., y: 300., w: 32., h: 24. };
        let r = pop_rect(&btn, 2, vp);
        assert_eq!((r.right(), r.top()), (px(632.), px(328.)));
        // Four squares a row: the third row's top is two squares and gaps lower.
        assert_eq!(pop_rect(&btn, 8, vp).size.height - r.size.height, px(128.));
        // No room below: above. At the left edge: 8 inside.
        assert_eq!(pop_rect(&Box4 { y: 760., ..btn }, 2, vp).bottom(), px(756.));
        assert_eq!(pop_rect(&Box4 { x: 20., ..btn }, 2, vp).left(), px(8.));
    }
}
