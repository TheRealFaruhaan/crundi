//! DS › Key and value (`.ds-kv`, `CrundiDS.kv`), in a list card: rows of 32
//! at least with a hairline between, 6 by 12; the key 12.5 `t2` in a column
//! of 140, the value mono 12.5 `t1`, which wraps and can be selected
//! (`words`: not a figure, an address or a path, so not mono), or a link; and
//! a 24 Copy where one would paste it.

use crate::sizes::*;
use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};

#[derive(Clone, Default)]
pub struct Kv { k: SharedString, v: SharedString, words: bool, href: SharedString, copy: Option<SharedString>, tip: SharedString }

/// `kv_row("Address", "http://localhost:3000")`.
pub fn kv_row(k: impl Into<SharedString>, v: impl Into<SharedString>) -> Kv { Kv { k: k.into(), v: v.into(), ..Default::default() } }

impl Kv {
    /// Words, not a figure: not in mono.
    pub fn words(mut self) -> Self { self.words = true; self }
    /// It opens this address in the person's browser.
    pub fn href(mut self, url: impl Into<SharedString>) -> Self { self.href = url.into(); self }
    /// Copy at its end.
    pub fn copy(mut self) -> Self { self.copy = Some("".into()); self }
    /// Copy, of something else than what is shown (all of a shortened id).
    pub fn copy_of(mut self, t: impl Into<SharedString>) -> Self { self.copy = Some(t.into()); self }
    pub fn tip(mut self, t: impl Into<SharedString>) -> Self { self.tip = t.into(); self }
}

/// The rows (in a `list_card`).
pub fn kv(key: impl Into<ElementId>, rows: impl IntoIterator<Item = Kv>) -> Stateful<Div> {
    let mut d = div().id(key).flex().flex_col().min_w_0().text_size(T::TX_DESC).line_height(relative(T::LH));
    for (i, r) in rows.into_iter().enumerate() {
        let Kv { k, v, words, href, copy, tip } = r;
        let value = if href.is_empty() {
            let t = crate::sel_text(("v", i), v.clone());
            if words { t } else { t.mono() }.into_any_element()
        } else {
            // A link: its ring 2 px out, under the words when they are pointed at.
            let to = href.clone();
            div().flex().child(div().id(("a", i)).min_w_0().rounded(T::R_KEY).role(Role::Link).aria_label(v.clone()).when(!words, |d| d.font(crundi_theme::mono_font())).text_color(T::accent())
                .cursor_pointer().tab_index(0).hover(|s| s.underline()).focus_visible(|s| crate::part::ring_on(s, T::bg2())).on_click(move |_, _, cx| cx.open_url(&to)).child(v.clone())).into_any_element()
        };
        let name = SharedString::from(format!("Copy {}", k.to_lowercase()));
        d = d.child(crate::tip(div().id(i), tip).flex().items_start().gap(T::S_3).min_h(KV_MIN_H).py(ROW_PY).px(T::S_3).when(i > 0, |d| d.border_t_1().border_color(T::line()))
            .child(div().flex_none().w(T::KV_KEY_W).text_color(T::t2()).child(k))
            .child(div().flex_1().min_w_0().child(value))
            // Its box stands in the row's padding, so it makes no row higher.
            .when_some(copy, |d, c| { let c = if c.is_empty() { v } else { c }; d.child(div().flex_none().mt(-T::S_05).mr(-T::S_1).mb(px(-3.)).child(crate::copy_button(("copy", i), name, move |_| c.to_string()))) }));
    }
    d
}
