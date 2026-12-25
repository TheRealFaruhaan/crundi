//! A block's words as they are drawn: its source read into text, how each
//! stretch of it looks and its links, once per change; the same looks for the
//! text box, so that the words stand still when the caret goes in.

use super::doc;
use crundi_theme::T;
use crundi_widgets::TextareaState;
use gpui::*;
use std::ops::Range;

/// A block's formatted text, parsed once per source: the text, its styles,
/// its links.
pub(super) struct Rich { pub(super) text: SharedString, pub(super) hl: Marks, pub(super) links: Vec<(Range<usize>, String)> }

/// Stretches of the text and how each looks.
pub(super) type Marks = Vec<(Range<usize>, HighlightStyle)>;

/// A code block's text as it is, coloured by its language (`core::syntax`).
pub(super) fn parse_code(src: &str, lang: &str) -> Rich {
    use crundi_core::syntax::{highlight, Syn};
    // As the web's, signs ("=>") and a name being given a value have the
    // words' own colour.
    let plain = |r: &Range<usize>, k: &Syn| match k {
        Syn::Keyword => !src[r.clone()].contains(char::is_alphabetic),
        Syn::Function => { let after = src[r.end..].trim_start(); after.starts_with('=') || after.starts_with(':') }
        _ => false,
    };
    let hl = highlight(lang, src).into_iter().filter(|(r, k)| !plain(r, k)).map(|(r, k)| {
        // (The web's code colours: `codeLook`.)
        let c = match k {
            Syn::Comment => T::t3(), Syn::Function => T::series(0), Syn::Number => T::series(1), Syn::Type => T::series(2),
            Syn::Keyword => T::series(4), Syn::Attribute => T::series(5), Syn::String => T::series(6), Syn::Tag => T::series(7),
        };
        (r, HighlightStyle { color: Some(c), ..Default::default() })
    }).collect();
    let text: SharedString = if src.is_empty() { "\u{a0}".into() } else { src.to_string().into() };
    Rich { text, hl, links: vec![] }
}

pub(super) fn parse_rich(src: &str, done: bool) -> Rich {
    let runs = doc::src_to_runs(src);
    let mut text = String::new();
    let mut hl: Vec<(Range<usize>, HighlightStyle)> = vec![];
    let mut links: Vec<(Range<usize>, String)> = vec![];
    for r in &runs {
        let a = text.len();
        text.push_str(&r.text);
        let b = text.len();
        if a == b { continue; }
        let st = &r.st;
        let mut h = HighlightStyle::default();
        if st.b { h.font_weight = Some(T::W_600); }
        if st.i { h.font_style = Some(FontStyle::Italic); }
        // A link is the words' own colour, its line `t3`.
        if st.u || st.href.is_some() { h.underline = Some(UnderlineStyle { thickness: px(1.), color: st.href.is_some().then(T::t3), wavy: false }); }
        if st.s || done { h.strikethrough = Some(StrikethroughStyle { thickness: px(1.), color: None }); }
        // Inline code in the code font on `bg2` (the web's `code`).
        if st.code { h.background_color = Some(T::bg2()); h.font_family = Some(T::MONO_DS); }
        if let Some(href) = &st.href { h.color = Some(T::t1()); links.push((a..b, href.clone())); }
        if h != HighlightStyle::default() { hl.push((a..b, h)); }
    }
    if done && runs.is_empty() { hl.clear(); }
    if text.is_empty() { text.push('\u{a0}'); }
    Rich { text: text.into(), hl, links }
}

/// The box's formatting for a block's source: the runs' styles, or a code
/// block's colours (`lang`: the highlighter's language).
pub(super) fn decorations(src: &str, lang: Option<&str>, done: bool) -> Vec<gpui_component::input::TextDecoration> {
    if src.is_empty() { return vec![]; }
    let rich = match lang { Some(l) => parse_code(src, l), None => parse_rich(src, done) };
    rich.hl.iter().map(|(r, h)| gpui_component::input::TextDecoration::new(r.clone(), *h)).collect()
}

/// A code block's language for the highlighter.
pub(super) fn code_lang(b: &doc::Block) -> String {
    let hl = doc::hl_name(&doc::norm_lang(&b.lang));
    if hl == "Dockerfile" { return hl; }
    hl.rsplit('.').next().unwrap_or("").to_string()
}

/// The words' highlights with a selection's range laid over them (split
/// where they meet: gpui wants them sorted and apart).
pub(super) fn with_sel(hl: &[(Range<usize>, HighlightStyle)], sel: Range<usize>, len: usize) -> Marks {
    let mut cuts: Vec<usize> = vec![0, len, sel.start.min(len), sel.end.min(len)];
    for (r, _) in hl { cuts.push(r.start); cuts.push(r.end); }
    cuts.sort_unstable(); cuts.dedup();
    let mut out = vec![];
    for w in cuts.windows(2) {
        let (a, b) = (w[0], w[1]);
        if a >= b { continue; }
        let base = hl.iter().find(|(r, _)| r.start <= a && b <= r.end).map(|(_, h)| *h);
        let on = sel.start <= a && b <= sel.end;
        match (base, on) {
            (Some(h), false) => out.push((a..b, h)),
            (h, true) => out.push((a..b, HighlightStyle { background_color: Some(T::accent().opacity(super::sizes::O_SEL)), ..h.unwrap_or_default() })),
            (None, false) => {}
        }
    }
    out
}

/// The text box's offset nearest a point (its caret's spots, from the box's
/// last layout: on the pointer's line, the closest across it).
pub(super) fn caret_near(st: &TextareaState, p: Point<Pixels>) -> Option<usize> {
    let v = st.value().to_string();
    let mut best: Option<(f32, f32, usize)> = None;
    for (i, _) in v.char_indices().map(|(i, ch)| (i, ch)).chain(std::iter::once((v.len(), ' '))) {
        let Some(b) = st.range_to_bounds(&(i..i)) else { continue };
        let (top, bot) = (f32::from(b.origin.y), f32::from(b.origin.y + b.size.height));
        let dy = if f32::from(p.y) < top { top - f32::from(p.y) } else if f32::from(p.y) > bot { f32::from(p.y) - bot } else { 0. };
        let dx = (f32::from(b.origin.x) - f32::from(p.x)).abs();
        if best.is_none_or(|(by, bx, _)| dy < by || (dy == by && dx < bx)) { best = Some((dy, dx, i)); }
    }
    best.map(|b| b.2)
}
