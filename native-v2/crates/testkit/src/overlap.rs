//! For tests (next-2.md, E): no text drawn over another. Draws a view and
//! reads what GPUI laid out (vendor/gpui PATCH.md (m): every text with its
//! bounds and lines), so a test measures where words went, by their bounds.

use gpui::{Bounds, Pixels, VisualTestContext};

/// One text as it was laid out: `drawn`, what it draws (a text cut to its
/// width ends with its ellipsis); `lines`, the lines it was given (its line
/// breaks and one; its wrapping is in its height).
#[derive(Clone, Debug)]
pub struct Laid { pub text: String, pub drawn: String, pub at: Bounds<Pixels>, pub lines: usize }

/// The texts one frame lays out (a test's views are not cached: all of them).
pub fn texts(cx: &mut VisualTestContext) -> Vec<Laid> {
    cx.run_until_parked();
    gpui::crundi_texts::start();
    cx.update(|window, cx| window.draw(cx).clear(cx));
    gpui::crundi_texts::take().into_iter().map(|(text, drawn, at, lines)| Laid { text, drawn, at, lines }).collect()
}

/// The first text holding `words`.
pub fn find<'a>(all: &'a [Laid], words: &str) -> &'a Laid {
    all.iter().find(|t| t.text.contains(words)).unwrap_or_else(|| panic!("no text with {words:?} in {:?}", all.iter().map(|t| &t.text).collect::<Vec<_>>()))
}

/// Two texts share some of the window (their boxes cross, by more than a
/// rounding's half pixel).
pub fn over(a: &Laid, b: &Laid) -> bool {
    let e = gpui::px(0.5);
    a.at.left() + e < b.at.right() && b.at.left() + e < a.at.right() && a.at.top() + e < b.at.bottom() && b.at.top() + e < a.at.bottom()
}

/// Every pair of texts that cross: none, or what crossed (for the message).
pub fn crossing(all: &[Laid]) -> Vec<(String, String)> {
    let mut out = vec![];
    for (i, a) in all.iter().enumerate() {
        for b in &all[i + 1..] { if over(a, b) { out.push((short(&a.text), short(&b.text))); } }
    }
    out
}

fn short(t: &str) -> String { let t = t.replace('\n', "⏎"); if t.chars().count() > 40 { format!("{}…", t.chars().take(40).collect::<String>()) } else { t } }
