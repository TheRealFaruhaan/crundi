//! The small pieces every section of a PC's page is made of.

use super::sizes;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::*;
use gpui_component::button::Button;

/// Words under a section's name, 12 `t3` (`.wk-meta`).
pub fn meta(t: impl Into<w::Words>) -> Div { meta_box().child(t.into().el(None)) }
pub fn meta_box() -> Div { div().mt(T::S_1).min_w_0().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()) }
/// A paragraph of the join card, 12.5 `t2` (`.wk-p`).
pub fn para(t: impl Into<SharedString>) -> Div { div().mt(sizes::PAD_6).text_size(T::TX_DESC).line_height(relative(T::LH_DESC)).text_color(T::t2()).child(t.into()) }
/// A section under its name; what comes first in it keeps its own 4 or 8 over it (`.wk-sect`: 4, which a larger margin takes in).
pub fn section(name: impl IntoElement) -> Div { div().flex().flex_col().min_w_0().child(div().mb(-T::S_2).child(name)) }
/// Its buttons in a row (`.wk-acts`).
pub fn acts() -> Div { div().mt(T::S_2).flex().flex_wrap().items_center().gap(T::S_2) }
/// A command in mono with its Copy (`.wk-cmd`).
pub fn command(key: &'static str, line: String) -> Div {
    div().mt(T::S_2).flex().items_center().gap(T::S_2).p(T::S_1).pl(T::S_3).rounded(T::R_CTL).border_1().border_color(T::line()).bg(T::bg0()).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t1())
        .child(div().flex_1().min_w_0().child(w::sel_text((key, 0usize), line.clone()).mono()))
        .child(div().flex_none().child(w::copy_button((key, 1usize), "Copy the command", move |_| line.clone())))
}
/// A small button with how much it is about after its words (`.wk-amt`: mono 12, 400, `t2`).
pub fn amount(key: &'static str, label: &'static str, bytes: i64, icon: IconName, kind: w::Kind) -> Button {
    let b = w::small_button(key, label, Some(icon), kind);
    if bytes <= 0 { return b; }
    b.child(div().flex_none().font_family(T::MONO_DS).font_weight(T::W_400).text_size(T::TX_META).text_color(T::t2()).child(crundi_core::workers::size(bytes as f64)))
}
/// "120 GB free", "Crundi 12.9 GB": the figure in mono.
pub fn figure(t: &str) -> w::Words {
    let from = t.find(|c: char| c.is_ascii_digit()).unwrap_or(t.len());
    // (The figure is a number and its unit.)
    let to = t[from..].match_indices(' ').nth(1).map_or(t.len(), |(i, _)| from + i);
    w::words(&t[..from]).mono(&t[from..to]).text(&t[to..])
}
/// A small button with one of Crundi's own icons (`w::small_button` takes the lucide names alone: 4a).
pub fn small_ico(key: &'static str, label: &'static str, icon: Ico, kind: w::Kind) -> Button {
    w::look(Button::new(key), kind).rounded(T::R_CTL).flex_none().h(T::H_SM).px(sizes::BTN_PAD).gap(T::S_2)
        .child(w::find::mark(label)).child(w::ico(icon, T::IC)).child(div().whitespace_nowrap().text_size(T::TX_META).font_weight(T::W_500).child(label))
}
/// Every figure with its unit in mono: "Copies 13.4 GB, of which caches 10.2 GB".
pub fn figures(t: &str) -> w::Words {
    let mut out = w::words("");
    let mut rest = t;
    while let Some(at) = rest.find(|c: char| c.is_ascii_digit()) {
        let tail = &rest[at..];
        let n = tail.find(|c: char| !(c.is_ascii_digit() || c == '.' || c == ',')).unwrap_or(tail.len());
        let unit = [" KB", " MB", " GB", " TB", " B", " s"].iter().find(|u| tail[n..].starts_with(**u) && !tail[n + u.len()..].starts_with(|c: char| c.is_alphanumeric()));
        let end = unit.map_or(n, |u| n + u.len());
        out = if unit.is_some() { out.text(&rest[..at]).mono(&tail[..end]) } else { out.text(&rest[..at + end]) };
        rest = &tail[end..];
    }
    out.text(rest)
}
/// A place the keys stop at, as one row or one control that is pressed.
pub fn stop(cx: &App) -> FocusHandle { cx.focus_handle().tab_index(0).tab_stop(true) }

#[cfg(test)]
mod tests {
    use super::*;

    #[::core::prelude::v1::test]
    fn figures_keep_their_words() {
        for t in ["Measured 3 min ago, in 2.1 s. Copies 13.4 GB, of which caches 0 B.", "Windows 11, 32 threads", "", "9 GB"] { assert_eq!(figures(t).plain().as_ref(), t); }
        assert_eq!(figures("in 2.1 s, 3 sheets"), w::words("in ").mono("2.1 s").text(", 3").text(" sheets"));
        assert_eq!(figure("Crundi 12.9 GB"), w::words("Crundi ").mono("12.9 GB"));
        assert_eq!(figure("120 GB free"), w::mono("120 GB").text(" free"));
    }
}
