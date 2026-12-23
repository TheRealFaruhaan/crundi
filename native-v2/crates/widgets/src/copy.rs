//! To the clipboard, with the short message "Copied" (`CrundiDS.copy`), and
//! the 24 button that does it beside a value (`rowTool(…, 'copy', …)`).

use crate::Toast;
use crundi_theme::IconName;
use gpui::*;
use gpui_component::button::Button;

/// `text` to the clipboard, and `said` ("" says "Copied"). Nothing for no words.
pub fn copy_text(text: impl Into<String>, said: &str, cx: &mut App) {
    let text = text.into();
    if text.is_empty() { return; }
    cx.write_to_clipboard(ClipboardItem::new_string(text));
    let said = if said.is_empty() { "Copied" } else { said };
    crate::toast::show(cx, said.to_string().into(), Toast::Info);
}

/// The 24 copy button: `what` as in "Copy the address"; `text` is read when it is pressed.
pub fn copy_button(key: impl Into<ElementId>, what: impl Into<SharedString>, text: impl Fn(&App) -> String + 'static) -> Button {
    crate::row_icon_button(key, IconName::Copy, what).on_click(move |_, _, cx| { let t = text(cx); copy_text(t, "", cx); })
}
