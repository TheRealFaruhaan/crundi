//! A parked terminal's last screen, behind its card (redesign-8-2.md 10;
//! the web's mountParked: an xterm fed the server's copy, no input, its
//! last lines in view). Read only: the terminal's own emulator fed once,
//! its colours as the live screen's, no cursor, no input, nothing sent.
//! Registered as the workbench's parked screen (`parked::set_screen`).

use crate::{terms, vt};
use crundi_theme::T;
use gpui::*;
use std::rc::Rc;

/// The emulator's size: wider and taller than any screen it was drawn for,
/// so nothing wraps that did not; the lines that fit show, the last at the foot.
const COLS: usize = 240;
const ROWS: usize = 60;

/// Each line's text and its runs' colours (byte ranges), the blank ones at the end dropped.
pub fn lines(screen: &str) -> Vec<(String, Vec<(std::ops::Range<usize>, HighlightStyle)>)> {
    let mut t = vt::Term::new(COLS, ROWS);
    t.feed(screen);
    let named = terms::named();
    let mut out: Vec<_> = t.view(0).into_iter().map(|l| {
        let (mut text, mut hl, mut col) = (String::new(), vec![], 0usize);
        for r in terms::split_runs(&l[..]) {
            while col < r.col { text.push(' '); col += 1; }
            let (fg, bg) = terms::run_colors(&r.st, &named);
            let at = text.len();
            text.push_str(&r.text);
            col = r.col + r.cells;
            hl.push((at..text.len(), HighlightStyle { color: Some(fg), background_color: bg, font_weight: r.st.bold.then_some(FontWeight::BOLD),
                font_style: r.st.italic.then_some(FontStyle::Italic), underline: r.st.underline.then(|| UnderlineStyle { thickness: px(1.), color: Some(fg), wavy: false }), ..Default::default() }));
        }
        (text, hl)
    }).collect();
    while out.last().is_some_and(|(t, _)| t.trim().is_empty()) { out.pop(); }
    out
}

pub struct Screen { lines: Rc<Vec<(SharedString, Vec<(std::ops::Range<usize>, HighlightStyle)>)>> }

impl Screen {
    pub fn new(screen: &str) -> Self { Screen { lines: Rc::new(lines(screen).into_iter().map(|(t, h)| (t.into(), h)).collect()) } }
}

impl Render for Screen {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        // The web's `.pk-view .xterm`: 4 down, 6 across; at its foot, as the web scrolls it.
        div().size_full().flex().flex_col().justify_end().overflow_hidden().py(T::S_1).px(T::GAP_6)
            .font_family(T::MONO_DS).text_size(T::TX).line_height(relative(T::PK_SCREEN_LH)).text_color(T::t1())
            .children(self.lines.iter().map(|(t, h)| div().flex_none().whitespace_nowrap().overflow_hidden().child(StyledText::new(t.clone()).with_highlights(h.clone()))))
    }
}

pub fn init(cx: &mut App) {
    crundi_workbench::parked::set_screen(cx, Rc::new(|screen, _, cx| cx.new(|_| Screen::new(screen)).into()));
}

#[cfg(test)]
mod tests {
    #[test]
    fn its_last_lines_with_their_colours() {
        let l = super::lines("one\r\n\x1b[31mred\x1b[0m two\r\n\r\n\r\n");
        assert_eq!(l.iter().map(|(t, _)| t.trim_end()).collect::<Vec<_>>(), ["one", "red two"], "the blank ones at the end dropped");
        assert_eq!(l[1].1[0].0, 0..3, "red is a run of its own");
        assert_ne!(l[1].1[0].1.color, l[1].1[1].1.color);
    }
}
