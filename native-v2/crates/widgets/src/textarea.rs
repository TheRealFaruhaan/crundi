//! A multi-line text box (gpui-component's Textarea, wrapped once): the
//! composer's message box and the schedule panel's message.

use gpui::*;
pub use gpui_component::input::{Editor, EditorState, TextareaState};
use gpui_component::input::Textarea as KitTextarea;

/// The text area, with the one focus ring and the caret for a press
/// anywhere in it (`in_focus`).
pub type Textarea = crate::InFocus<KitTextarea>;

/// A multi-line box over a TextareaState (create it once and keep it in the view).
/// DS › Text area: `bg2`, a `line_2` edge, radius 12, 12 in, 12.5/1.6. The
/// edge is drawn here, not by the kit, whose edge comes with its own ring.
pub fn textarea(state: &Entity<TextareaState>) -> Textarea {
    use crundi_theme::T;
    crate::in_focus(KitTextarea::new(state).bordered(false).border_1().bg(T::bg2()).border_color(T::line_2()).rounded(T::R_CARD).p(T::S_3).text_size(T::TX_DESC).line_height(gpui::relative(1.6)), state)
}

/// The composer's message box: grows from the control height to
/// composer-max, then scrolls; `scale` is the pane's text scale. Its lines
/// 1.5 high (the web's 13/1.5: 19.5), set here: the kit's box takes no
/// line height from around it.
/// The edge is drawn here and the ring is the one of `in_focus`, as the
/// text area's (the kit's edge comes with the kit's ring).
pub fn message_box(state: &Entity<TextareaState>, scale: f32) -> Textarea {
    use crundi_theme::T;
    crate::in_focus(KitTextarea::new(state).bordered(false).border_1().bg(T::bg2()).border_color(T::line_2()).rounded(T::R_CARD)
        .text_size(T::TX * scale).line_height(gpui::relative(T::LH)).min_h(T::H_CTL).max_h(T::COMPOSER_MAX), state)
}

/// A message box inside a box its caller draws (the chat's composer card,
/// Cru's typing box): no frame, ground or padding of its own, and what to
/// put it in. The kit pads a multi-line text by its size (gpui-component's
/// Medium: 12 at the sides, 8 over and under) and centres a short text in a
/// taller box; the wrapper takes that padding back but `keep_y` over and
/// under the words, and is at least `min_text` high inside those, so one
/// line stands in its middle and a grown text has as much room over it as
/// under it (next-2.md, F). The caller adds its own handlers to both.
pub fn framed_message_box(state: &Entity<TextareaState>, scale: f32, min_text: Pixels, keep_y: Pixels) -> (Textarea, Div) {
    use crundi_theme::T;
    use gpui::{prelude::*, *};
    let (fx, fy) = (gpui_component::Size::Medium.input_px(), gpui_component::Size::Medium.input_py());
    let field = message_box(state, scale).appearance(false).bg(transparent_black()).border_0().rounded_none().p_0()
        .line_height(relative(T::LH)).min_h(px(0.));
    (field, div().flex_1().min_w_0().min_h(min_text + fy * 2.).mx(-fx).my(keep_y - fy))
}

/// A source file's editor: line numbers and syntax highlighting by the
/// file's extension (rs, js, ts, py, json, md…; unknown ones show plain).
pub fn code_state(file: &str, window: &mut Window, cx: &mut Context<EditorState>) -> EditorState {
    let ext = std::path::Path::new(file).extension().and_then(|e| e.to_str()).unwrap_or("text").to_string();
    EditorState::new(window, cx).language(ext)
}
