//! The words, marks and colours every component is drawn with
//! (docs/design-system.md, "Native widgets"), from the theme's tokens.

use crate::host::Place;
use crundi_core::nw_bind::Tone;
use crundi_theme::{Ico, T};
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::Icon;
use std::cell::Cell;
use std::hash::{Hash as _, Hasher as _};

/// A box for words of a size and a colour (1.5), its words put in by hand.
pub fn face(size: Pixels, color: Hsla) -> Div { div().text_size(size).line_height(relative(T::LH)).text_color(color) }
/// The most characters drawn of one part's words: data may hold any number.
pub const MOST_WORDS: usize = 20_000;
/// These words, "…" after the most there may be.
pub fn cut(t: impl Into<SharedString>) -> SharedString {
    let t = t.into();
    if t.len() <= MOST_WORDS { return t; }
    match t.char_indices().nth(MOST_WORDS) { Some((i, _)) => format!("{}…", &t[..i]).into(), None => t }
}
/// Words of a size, a line height and a colour.
pub fn words(text: impl Into<SharedString>, size: Pixels, lh: f32, color: Hsla) -> Div {
    div().text_size(size).line_height(relative(lh)).text_color(color).child(cut(text))
}
/// 12 / 1.5, the small words.
pub fn small(text: impl Into<SharedString>, color: Hsla) -> Div { words(text, T::TX_META, T::LH, color) }
/// 13 / 1.5, the body's.
pub fn body(text: impl Into<SharedString>, color: Hsla) -> Div { words(text, T::TX, T::LH, color) }
/// 12 mono, the figures.
pub fn mono(text: impl Into<SharedString>, color: Hsla) -> Div { small(text, color).font_family(T::MONO_DS) }

/// An icon of the one set by the name a widget gives; an unknown one keeps
/// its room, as the web's.
pub fn icon(name: &str, size: Pixels, color: Hsla) -> AnyElement {
    match Ico::from_name(name) {
        Some(i) => Icon::new(i).size(size).flex_none().text_color(color).into_any_element(),
        None => div().flex_none().size(size).into_any_element(),
    }
}

/// A tone's words, its dot, and its fill (`.wv-tone--`, `.wv-dot--`, `.wv-fill--`).
pub fn tone_text(t: Tone) -> Hsla {
    match t { Tone::Ok => T::ok(), Tone::Warn => T::warn(), Tone::Bad => T::bad(), Tone::Muted | Tone::Info => T::t2(), Tone::Meta => T::t3(), Tone::Default => T::t1() }
}
pub fn tone_dot(t: Tone) -> Hsla { match t { Tone::Ok => T::ok(), Tone::Warn => T::warn(), Tone::Bad => T::bad(), _ => T::t3() } }
pub fn tone_fill(t: Tone) -> Hsla { match t { Tone::Ok => T::ok(), Tone::Warn => T::warn(), Tone::Bad => T::bad(), _ => T::t2() } }

/// The ground a copy stands on (`--wv-surface`).
pub fn ground(p: Place) -> Hsla {
    match p { Place::Dock | Place::Inline | Place::Pop => T::bg2(), Place::Cell | Place::Render => T::bg1(), Place::Tab => T::bg0() }
}
/// A card's fill there: `bg2`, none on `bg2` and inside another card.
pub fn card_fill(p: Place, nested: bool) -> Hsla {
    if nested || matches!(p, Place::Dock | Place::Inline | Place::Pop) { transparent_black() } else { T::bg2() }
}

/// The keyboard's ring just inside a box (`outline-offset: -2px`), for a row
/// or a cell whose neighbours touch it.
pub fn inner_ring() -> Vec<BoxShadow> {
    vec![BoxShadow { color: T::accent(), offset: point(px(0.), px(0.)), blur_radius: px(0.), spread_radius: T::S_05, inset: true }]
}

/// A box the person can press, by pointer and by Tab with Enter or Space.
pub fn press(d: Stateful<Div>) -> Stateful<Div> { own(bare(d)) }
fn bare(d: Stateful<Div>) -> Stateful<Div> { d.cursor_pointer().focusable().tab_stop(true).focus_visible(|s| s.shadow(inner_ring())) }

// ─── Whose press it is ───

thread_local! {
    /// What the last press of the mouse went down on: the innermost of what
    /// can be pressed there.
    static DOWN_ON: Cell<u64> = const { Cell::new(0) };
}

/// A control: a press that begins on it is not one of the card or the row
/// round it (the web asks `closest("button, a, input…, label")`). Nothing is
/// stopped, so a panel still learns that it was pressed.
pub fn own<E: InteractiveElement>(e: E) -> E { e.capture_any_mouse_down(|_, _, _| DOWN_ON.set(0)) }

/// A card, or a row, that is one press as a whole.
#[derive(Clone, Copy, PartialEq)]
pub struct Owner(u64);
impl Owner {
    pub fn of<T>(copy: &WeakEntity<T>, key: &str) -> Owner {
        let mut h = std::hash::DefaultHasher::new();
        (copy.entity_id(), key).hash(&mut h);
        Owner(h.finish() | 1)
    }
    /// Whether a click is its own: one by keys always is.
    pub fn began(self, e: &ClickEvent) -> bool { !matches!(e, ClickEvent::Mouse(_)) || DOWN_ON.get() == self.0 }
}
/// Going down, the outer is told before the inner, so the innermost is what stays.
pub fn press_of(d: Stateful<Div>, me: Owner) -> Stateful<Div> { bare(d).capture_any_mouse_down(move |_, _, _| DOWN_ON.set(me.0)) }

/// The alert line (`ds-alert` with `wv-alert--<tone>`): all its words, never cut.
pub fn alert(tone: Tone, text: impl Into<SharedString>, act: Option<AnyElement>) -> Div {
    let (ic, fg, words_fg, bg) = match tone {
        Tone::Bad => ("alert-triangle", T::bad(), T::t1(), T::bad_dim()),
        Tone::Warn => ("alert-triangle", T::warn(), T::t1(), T::warn_dim()),
        _ => ("info", T::t2(), T::t2(), T::bg3()),
    };
    div().flex().items_center().gap(T::S_2).py(crate::sizes::GAP_6).px(T::S_2).rounded(T::R_CTL).bg(bg)
        .child(icon(ic, T::IC, fg))
        .child(words(text, T::TX_DESC, 1.45, words_fg).flex_1().min_w_0())
        .children(act)
}

/// "Nothing to show".
pub fn none(text: impl Into<SharedString>) -> Div { words(text, T::TX_DESC, T::LH_DESC, T::t2()).py(T::S_2) }

/// `b` mixed over `a`: `k` of it (the web's color-mix in srgb).
pub fn mix(a: Hsla, b: Hsla, k: f32) -> Hsla {
    let (a, b): (Rgba, Rgba) = (a.into(), b.into());
    let m = |x: f32, y: f32| x + (y - x) * k;
    Rgba { r: m(a.r, b.r), g: m(a.g, b.g), b: m(a.b, b.b), a: 1. }.into()
}

/// A line through these points, relative to `o`; `round`: with round ends
/// (the web's `stroke-linecap: round`; GPUI's stroke has square ones).
pub fn stroke(window: &mut Window, o: Point<Pixels>, pts: &[(f32, f32)], w: f32, color: Hsla, round: bool) {
    dashed(window, o, pts, w, color, &[]);
    if round && pts.len() > 1 { for (x, y) in [pts[0], pts[pts.len() - 1]] { disc(window, o, x, y, w / 2., color); } }
}
/// The same, in dashes (none: whole).
pub fn dashed(window: &mut Window, o: Point<Pixels>, pts: &[(f32, f32)], w: f32, color: Hsla, dash: &[f32]) {
    if pts.len() < 2 { return; }
    let mut pb = PathBuilder::stroke(px(w));
    if !dash.is_empty() { pb = pb.dash_array(&dash.iter().map(|d| px(*d)).collect::<Vec<_>>()); }
    pb.move_to(point(o.x + px(pts[0].0), o.y + px(pts[0].1)));
    for (x, y) in &pts[1..] { pb.line_to(point(o.x + px(*x), o.y + px(*y))); }
    if let Ok(p) = pb.build() { window.paint_path(p, color); }
}

/// A filled circle.
pub fn disc(window: &mut Window, o: Point<Pixels>, x: f32, y: f32, r: f32, color: Hsla) {
    let b = Bounds::new(point(o.x + px(x - r), o.y + px(y - r)), size(px(2. * r), px(2. * r)));
    window.paint_quad(fill(b, color).corner_radii(px(r)));
}

/// An arc of a circle from `a0`, `sweep` round (radians, 0 at the right,
/// growing clockwise as the screen's y does), as a line of short legs.
pub fn arc_points(cx: f32, cy: f32, r: f32, a0: f32, sweep: f32) -> Vec<(f32, f32)> {
    let n = ((sweep.abs() * r / 1.5).ceil() as usize).clamp(2, 256);
    (0..=n).map(|i| { let a = a0 + sweep * i as f32 / n as f32; (cx + r * a.cos(), cy + r * a.sin()) }).collect()
}

/// A dot of 6.
pub fn dot(c: Hsla) -> Div { div().flex_none().size(T::DOT_DS).rounded_full().bg(c) }

/// The chevron of a head that opens: down when open, else turned.
pub fn chevron(open: bool, shut: &'static str) -> AnyElement { icon(if open { "chevron-down" } else { shut }, T::IC_ROW, T::t3()) }

/// Words on the end of the line when `end`, in the middle when `mid`.
pub fn aligned(d: Div, align: &str) -> Div { d.when(align == "center", |d| d.text_center()).when(align == "end", |d| d.text_right()) }
