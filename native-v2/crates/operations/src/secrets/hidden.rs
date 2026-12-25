//! A hidden box of several lines (a value: a key file has lines), with the eye
//! that shows it: each character a disc, where the character is, so the caret
//! and what is chosen stand right. A leaf: a letter typed draws this alone.
//!
//! 4a: it goes once `w::secret_field` takes lines. (The kit hides one line only.)

use super::sizes;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

pub struct Hidden { pub state: Entity<w::TextareaState>, shown: bool, _sub: Subscription }

impl Hidden {
    pub fn new(placeholder: &'static str, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let state = cx.new(|cx| w::TextareaState::new(window, cx).rows(sizes::VALUE_ROWS).placeholder(placeholder));
        Hidden { _sub: cx.observe(&state, |_, _, cx| cx.notify()), state, shown: false }
    }
}

/// The discs over the characters that are in view.
fn discs(state: Entity<w::TextareaState>) -> impl IntoElement {
    canvas(|_, _, _| {}, move |at, _, window, cx| {
        let s = state.read(cx);
        let text = s.value();
        // (A character's room: the face is a mono one.)
        let font = window.text_system().resolve_font(&font(T::MONO_DS));
        let room = window.text_system().ch_advance(font, T::TX_DESC).unwrap_or(sizes::DISC);
        let mut dots = vec![];
        for (i, c) in text.char_indices() {
            if c == '\n' || c == '\r' { continue; }
            let Some(b) = s.range_to_bounds(&(i..i)) else { continue };
            let mid = b.origin + point(room / 2., b.size.height / 2.);
            if mid.y > at.bottom() { break; }
            if at.contains(&mid) { dots.push(Bounds::centered_at(mid, size(sizes::DISC, sizes::DISC))); }
        }
        window.with_content_mask(Some(ContentMask { bounds: at }), |window| for b in dots { window.paint_quad(fill(b, T::t1()).corner_radii(sizes::DISC / 2.)); });
    }).absolute().inset_0()
}

impl Render for Hidden {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("vault-value");
        let (icon, tip) = if self.shown { (IconName::EyeOff, "Hide") } else { (IconName::Eye, "Show") };
        let typed = !self.state.read(cx).value().is_empty();
        div().relative().w_full().min_w_0()
            .child(w::textarea(&self.state).when(typed, |a| a.font_family(T::MONO_DS)).px(sizes::AREA_PX).py(sizes::AREA_PY).pr(sizes::EYE_PAD).when(!self.shown, |a| a.text_color(transparent_black())))
            .when(!self.shown, |d| d.child(discs(self.state.clone())))
            .child(div().absolute().top(sizes::EYE_IN).right(sizes::EYE_IN).child(w::row_icon_button("eye", icon, tip).on_click(cx.listener(|s, _, _, cx| { s.shown = !s.shown; cx.notify(); }))))
    }
}
