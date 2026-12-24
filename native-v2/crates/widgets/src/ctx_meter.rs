//! DS › Context meter (`.ds-ctx`, CrundiDS.ctx): a 40 × 4 bar (48 in a sheet
//! row, `long`) on `bg3`, filled `t2` to tokens / window (`warn` past 100k), a
//! 2 × 10 `t2` tick at the auto-compact point, then the figure in mono 12
//! `t3`: "136.0k", in a sheet row "136.0k of 1M". No window known: the figure
//! alone. Its tooltip and name: "Context: 136.0k of 1M, auto-compact at 400k".
//! No tokens known: nothing is drawn. Nothing in it moves.

use crundi_core::gauge::{tok_round, tok_text, HEAVY_TOKENS};
use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};

/// What the meter is given: tokens (None: unknown, nothing drawn), the
/// model's window and the auto-compact point (0: not known).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Ctx {
    pub tokens: Option<f64>, pub window: f64, pub compact_at: f64,
    /// The window Claude Code raised it from (0: not raised): the composer's
    /// title ends ", raised by Claude Code from 200k" (claude-chat.js `paintCtx`).
    pub raised_from: f64,
}

impl Ctx {
    /// "Context: 136.0k of 1M, auto-compact at 400k" (the tooltip and the name).
    pub fn title(&self) -> String {
        let Some(t) = self.tokens else { return String::new() };
        let known = self.window > 0.;
        let marked = known && self.compact_at > 0. && self.compact_at <= self.window;
        format!("Context: {}{}{}{}", tok_text(t), if known { format!(" of {}", tok_round(self.window)) } else { String::new() },
            if marked { format!(", auto-compact at {}", tok_round(self.compact_at)) } else { String::new() },
            if self.raised_from > 0. { format!(", raised by Claude Code from {}", crundi_core::models::size_text(self.raised_from as u64)) } else { String::new() })
    }
    /// The figure: "136.0k", with `long` "136.0k of 1M".
    pub fn figure(&self, long: bool) -> String {
        let t = self.tokens.unwrap_or(0.);
        format!("{}{}", tok_text(t), if long && self.window > 0. { format!(" of {}", tok_round(self.window)) } else { String::new() })
    }
}

pub fn ctx_meter(id: impl Into<ElementId>, c: Ctx, long: bool) -> AnyElement {
    let Some(tokens) = c.tokens.filter(|t| t.is_finite()) else { return div().into_any_element() };
    let tokens = tokens.max(0.);
    let (win, at) = (c.window.max(0.), c.compact_at.max(0.));
    let known = win > 0.;
    let marked = known && at > 0. && at <= win;
    let title: SharedString = c.title().into();
    let bar_w = if long { T::CTX_BAR_W_LONG } else { T::CTX_BAR_W };
    let fill = if tokens > HEAVY_TOKENS as f64 { T::warn() } else { T::t2() };
    let r = T::CTX_BAR_H / 2.;
    div().id(id).flex().flex_none().items_center().gap(T::GAP_6).h(T::H_SM)
        .role(Role::Image).aria_label(title.clone()).tooltip(crate::tooltip(title))
        .font_family(T::MONO_DS).text_size(T::TX_META).line_height(relative(1.)).text_color(T::t3()).whitespace_nowrap()
        .when(known, |d| d.child(div().relative().flex_none().w(bar_w).h(T::CTX_BAR_H).rounded(r).bg(T::bg3())
            .child(div().absolute().top_0().bottom_0().left_0().w(relative((tokens / win).min(1.) as f32)).rounded(r).bg(fill))
            .when(marked, |d| d.child(div().absolute().top(-(T::CTX_TICK_H - T::CTX_BAR_H) / 2.).left(bar_w * (at / win) as f32 - T::TICK_W / 2.)
                .w(T::TICK_W).h(T::CTX_TICK_H).rounded(T::TICK_W / 2.).bg(T::t2())))))
        .child(c.figure(long))
        .into_any_element()
}

#[cfg(test)]
mod tests {
    use super::Ctx;

    /// The web's titles and figures (/dev/style, Context meter).
    #[test]
    fn the_words_are_the_webs() {
        let c = |t: f64, w: f64, a: f64| Ctx { tokens: Some(t), window: w, compact_at: a, raised_from: 0. };
        assert_eq!(c(84_200., 1e6, 400_000.).title(), "Context: 84.2k of 1M, auto-compact at 400k");
        assert_eq!(c(181_500., 200_000., 167_000.).title(), "Context: 181.5k of 200k, auto-compact at 167k");
        assert_eq!(c(52_300., 1e6, 0.).title(), "Context: 52.3k of 1M");
        assert_eq!(c(52_300., 0., 0.).title(), "Context: 52.3k");
        assert_eq!(c(136_000., 1e6, 400_000.).figure(true), "136.0k of 1M");
        assert_eq!(c(136_000., 1e6, 400_000.).figure(false), "136.0k");
        assert_eq!(Ctx::default().title(), "", "no tokens known: nothing");
        assert_eq!(Ctx { raised_from: 200_000., ..c(52_300., 1e6, 0.) }.title(), "Context: 52.3k of 1M, raised by Claude Code from 200k");
    }
}
