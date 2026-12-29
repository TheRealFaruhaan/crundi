//! Claude's markdown drawn outside the log's list (the plan panel, a side
//! question's answer, an agent's summary and transcript, a factory card's
//! summary): core::webmd's blocks, cut once per text and kept (`Memo`, by
//! the text's key and length: a text that does not change is never cut
//! again; render only lays out what is cut), drawn as the log draws them,
//! with the web's margins, not selectable.

use super::text::{heading_size, margins, runs, Look};
use crundi_core::webmd::{self, Block, Kind};
use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};
use std::{collections::HashMap, rc::Rc};

/// Cut texts by their key (the text's length and a hash of it with it).
#[derive(Default)]
pub struct Memo(HashMap<String, (u64, Rc<Vec<Block>>)>);

fn hash(t: &str) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    t.hash(&mut h);
    h.finish()
}

impl Memo {
    /// The blocks of `text` under `key` (cut now only when it changed).
    pub fn blocks(&mut self, key: &str, text: &str) -> Rc<Vec<Block>> {
        let h = hash(text);
        if let Some((k, b)) = self.0.get(key) { if *k == h { return b.clone(); } }
        let b = Rc::new(webmd::split(text).blocks);
        if self.0.len() > 256 { self.0.clear(); }
        self.0.insert(key.to_string(), (h, b.clone()));
        b
    }
}

fn base(c: Hsla) -> Look { Look { color: c, mono: false, bold: false, head: false, link: Some(T::accent()) } }

fn styled(inl: &webmd::Inline, look: Look) -> StyledText { StyledText::new(inl.text.clone()).with_runs(runs(inl, look, None)) }

/// The blocks as elements, their margins collapsed as the browser does (the
/// last one's bottom margin dropped), at text scale `fs` in colour `color`.
pub fn draw(blocks: &[Block], fs: f32, color: Hsla) -> Vec<AnyElement> { draw_in(blocks, fs, color, false) }

/// The same, its paragraphs' and items' code spans on chips as the log's
/// prose draws them (`.cc-assistant code`: a padded `bg3` box, radius 4;
/// the log's own `BlockEl`), for a card in the log (a factory's summary, F44).
pub fn draw_chips(blocks: &[Block], fs: f32, color: Hsla) -> Vec<AnyElement> { draw_in(blocks, fs, color, true) }

/// One paragraph's text as the log draws it, code spans on their chips.
fn chip_text(b: &Block, look: Look, fs: f32) -> AnyElement {
    let Some(inl) = b.parts.first() else { return div().into_any_element() };
    super::text::BlockEl { slot: Default::default(), blk: Rc::new(b.clone()), text: SharedString::from(inl.text.clone()), look, sel: None, fs,
        font_size: T::TX * fs, pad: (px(0.), px(0.)), left: px(0.), edge: px(0.), bar: false, rule: false,
        marker: None, marker_right: px(0.), row: 0, hits: Default::default(), hot: None, caret: None }.into_any_element()
}

fn draw_in(blocks: &[Block], fs: f32, color: Hsla, chips: bool) -> Vec<AnyElement> {
    let n = blocks.len();
    let body = T::TX * fs;
    let lh = relative(T::LH);
    blocks.iter().enumerate().map(|(i, b)| {
        let (top, _) = margins(&b.kind, fs);
        let above = if i == 0 { 0. } else { margins(&blocks[i - 1].kind, fs).1.max(top) };
        let p0 = |look: Look| b.parts.first().map(|x| styled(x, look).into_any_element()).unwrap_or_else(|| div().into_any_element());
        let p1 = |look: Look| if chips { chip_text(b, look, fs) } else { p0(look) };
        let el = match &b.kind {
            Kind::Para => div().text_size(body).line_height(lh).child(p1(base(color))),
            Kind::Heading(lv) => div().text_size(heading_size(*lv, fs)).line_height(lh).child(p0(Look { bold: true, ..base(color) })),
            Kind::Quote => div().text_size(body).line_height(lh).child(div().pl(T::S_3).border_l_1().border_color(T::line_2()).child(p0(base(T::t2())))),
            Kind::Item { ordered, n, .. } => div().flex().text_size(body).line_height(lh)
                .child(div().flex_none().w(T::MD_LIST_INDENT).flex().justify_end().pr(T::MD_MARKER_GAP * fs).text_color(color)
                    .child(if *ordered { SharedString::from(format!("{n}.")) } else { SharedString::from("\u{2022}") }))
                .child(div().flex_1().min_w_0().child(p1(base(color)))),
            Kind::Code => div().child(div().id(SharedString::from(format!("mdc-{i}-{}", b.parts.first().map_or(0, |p| p.text.len())))).w_full().flex().rounded(T::R_CTL).bg(T::bg0())
                .px(T::S_3).py(T::S_2).overflow_x_scroll()
                .child(div().flex_none().text_size(T::TX_META * fs).line_height(relative(T::LH)).whitespace_nowrap().child(p0(Look { mono: true, ..base(color) })))),
            Kind::Rule => div().child(div().w_full().h(px(1.)).bg(T::line())),
            Kind::Table { cols, rows } => {
                let mut t = div().w_full().flex().flex_col().border_1().border_color(T::line()).overflow_hidden().text_size(T::TX_DESC * fs).line_height(lh);
                for y in 0..*rows {
                    let mut line = div().w_full().flex().when(y > 0, |d| d.border_t_1().border_color(T::line()));
                    for x in 0..*cols {
                        let k = y * cols + x;
                        let cell = b.parts.get(k).map(|i| styled(i, Look { head: y == 0, ..base(color) }).into_any_element()).unwrap_or_else(|| div().into_any_element());
                        line = line.child(div().flex_1().min_w_0().px(T::S_2).py(T::S_1).when(x > 0, |d| d.border_l_1().border_color(T::line())).child(cell));
                    }
                    t = t.child(line);
                }
                div().child(t)
            }
        };
        let _ = n;
        el.w_full().pt(px(above)).into_any_element()
    }).collect()
}
