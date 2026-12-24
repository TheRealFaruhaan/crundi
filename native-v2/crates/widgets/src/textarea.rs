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
        .text_size(T::TEXT_13 * scale).line_height(gpui::relative(T::LH)).min_h(T::CONTROL).max_h(T::COMPOSER_MAX), state)
}

/// A source file's editor: line numbers and syntax highlighting by the
/// file's extension (rs, js, ts, py, json, md…; unknown ones show plain).
pub fn code_state(file: &str, window: &mut Window, cx: &mut Context<EditorState>) -> EditorState {
    let ext = std::path::Path::new(file).extension().and_then(|e| e.to_str()).unwrap_or("text").to_string();
    EditorState::new(window, cx).language(ext)
}

/// The editor over a code_state.
pub fn code_editor(state: &Entity<EditorState>) -> Editor {
    use crundi_theme::T;
    Editor::new(state).bordered(false).text_size(T::TEXT_13)
}
