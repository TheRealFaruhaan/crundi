//! 2.17: the suggestion (`.cc-sug`: "Suggested, tap to send"; a click sends
//! it as it is, its × dismisses it) and the recap (`.cc-recap`: "While you
//! were away", or "Where this chat stands" for a resumed chat; its ×). Both
//! are the conversation's (`conv.suggestion`, `conv.recap`) and lie in the
//! band over the log's foot (band.rs): the recap first, the suggestion last.

use super::LogView;
use crate::store::ChatStore;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::*;
use serde_json::json;

/// The recap's caption.
pub fn recap_caption(why: &str) -> &'static str { if why == "resumed" { "Where this chat stands" } else { "While you were away" } }

/// The suggestion shows only while the chat is idle.
pub fn shown(st: &ChatStore) -> bool { !st.conv.suggestion.is_empty() && (st.conv.state.is_empty() || st.conv.state == "idle") }

/// POST …/send, a refusal shown as the chat's error (the composer's path;
/// the box untouched).
pub fn post_send(store: &Entity<ChatStore>, text: String, cx: &mut App) {
    let path = format!("/api/ui-sessions/{}/send", store.read(cx).id);
    let store = store.clone();
    let again = text.clone();
    crundi_shell::call(cx, move |api| api.post(&path, &json!({ "text": text })), move |r, cx| {
        let err = match r {
            Err(e) => Some(e),
            Ok(v) if v.get("ok").and_then(|o| o.as_bool()) == Some(false) => Some(v.get("error").and_then(|e| e.as_str()).unwrap_or("Failed to send").to_string()),
            Ok(_) => None,
        };
        if let Some(e) = err { store.update(cx, |s, cx| s.alert(e, Some(crate::store::Retry::Send(again)), cx)); }
    });
}

/// The suggestion clicked: sent as it is (the web's sendSuggestion); the log follows its end.
pub fn send(v: &mut LogView, cx: &mut Context<LogView>) {
    let text = v.store.read(cx).conv.suggestion.clone();
    if text.is_empty() { return; }
    // (The web sets the chat working at once: a working chat shows no suggestion.)
    super::shared::local(&v.store, json!({ "type": "state", "state": "working" }), cx);
    v.list.set_follow_mode(FollowMode::Tail);
    post_send(&v.store, text, cx);
    cx.notify();
}

/// The suggestion's ×: gone at once, then POST …/dismiss-suggestion (errors ignored).
pub fn dismiss(store: &Entity<ChatStore>, cx: &mut App) {
    super::shared::local(store, json!({ "type": "suggestion", "suggestion": null }), cx);
    let id = store.read(cx).id.clone();
    crundi_shell::call(cx, move |api| api.post(&format!("/api/ui-sessions/{id}/dismiss-suggestion"), &json!({})), |_, _| {});
}

/// The recap's × (and a side question asked): gone at once, then POST …/dismiss-recap when there was one.
pub fn recap_dismiss(store: &Entity<ChatStore>, cx: &mut App) {
    if store.read(cx).conv.recap.is_none() { return; }
    super::shared::local(store, json!({ "type": "recap", "recap": null }), cx);
    let id = store.read(cx).id.clone();
    crundi_shell::call(cx, move |api| api.post(&format!("/api/ui-sessions/{id}/dismiss-recap"), &json!({})), |_, _| {});
}

/// The recap's card (`ds-card cc-recap`: 8 x 12 in; its head a clock 13,
/// the caption 12 `t3` and its ×; the words 12.5 `t2`, 120 at most and
/// scrolling). None: no recap.
pub fn recap(v: &mut LogView, cx: &mut Context<LogView>) -> Option<AnyElement> {
    let fs = v.fs();
    let (text, why) = v.store.read(cx).conv.recap.clone()?;
    let store = v.store.clone();
    Some(div().id("recap").occlude().flex().flex_col().w_full().px(T::S_3).py(T::S_2)
        .rounded(T::R_CARD).border_1().border_color(T::line()).bg(T::bg2())
        .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
        .child(div().flex().items_center().gap(T::S_2).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3())
            .child(w::icon(IconName::Clock, T::IC_ROW))
            .child(div().flex_1().min_w_0().child(recap_caption(&why)))
            .child(w::row_icon_button("recap-x", IconName::X, "Dismiss").on_click(move |_, _, cx| { cx.stop_propagation(); recap_dismiss(&store, cx); })))
        .child(div().id("recap-t").mt(T::S_05).max_h(px(120.)).overflow_y_scroll()
            .text_size(T::TX_DESC * fs).line_height(relative(T::LH)).text_color(T::t2()).whitespace_normal().child(text))
        .into_any_element())
}

/// The suggestion (`.cc-sug-row`: its caption 12 `t3` over a box at the
/// right, 8 x 12 in and 32 at the right for its ×, `line`, radius 8, `bg2`,
/// hover `bg3`). None: none, or the chat is not idle.
pub fn suggestion(v: &mut LogView, cx: &mut Context<LogView>) -> Option<AnyElement> {
    let fs = v.fs();
    let st = v.store.read(cx);
    let text = shown(st).then(|| st.conv.suggestion.clone())?;
    let store = v.store.clone();
    Some(div().flex().flex_col().items_end().gap(T::S_05).w_full().min_w_0()
        .child(w::suggest_caption(fs))
        .child(w::suggest_bubble("sug", fs)
            .tooltip(w::tooltip("Tap to send"))
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .child(text)
            .on_click(cx.listener(|v, _, _, cx| send(v, cx)))
            .child(div().absolute().top(T::S_1).right(T::S_1)
                .child(w::row_icon_button("sug-x", IconName::X, "Dismiss suggestion").on_click(move |_, _, cx| { cx.stop_propagation(); dismiss(&store, cx); }))))
        .into_any_element())
}

#[cfg(test)]
mod tests {
    #[::core::prelude::v1::test]
    fn captions() {
        assert_eq!(super::recap_caption("resumed"), "Where this chat stands");
        assert_eq!(super::recap_caption("idle"), "While you were away");
    }
}
