//! The design system's button looks (docs/design-system.md, Components:
//! Button, Small button, Icon button), made once from the tokens at start
//! (`init`) as gpui-component custom variants, so every `Button` the widgets
//! hand out wears one of them and no library default shows:
//!
//! - default: `bg2` with a `line_2` edge, hover and press `bg3`;
//! - primary: the `t1` fill with `bg0` text, hover and press white;
//! - ghost: no fill, `t2`, hover `bg3` and `t1`;
//! - danger: the default button with a `bad` label and icon (never a red
//!   fill); armed (its second press waiting): `bad` on `bad_dim`;
//! - icon: no fill, `t3`, hover `bg3` and `t1`; on: `t1`; open: `bg3`.
//!
//! Pressed scales to .98 on the web; GPUI has no transform on a box, so the
//! press is the `bg3` fill alone here.

use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::button::{Button, ButtonCustomVariant, ButtonVariants as _};

/// Which look.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind { Default, Primary, Ghost, Danger, Icon, IconOn, Open, Armed,
    /// The DS's `ds-btn--ghost ds-btn--danger`: no fill or edge, `bad` words, `bg3` on hover (a bar's Delete).
    GhostDanger }

#[derive(Clone, Copy)]
struct Looks { default: ButtonCustomVariant, primary: ButtonCustomVariant, ghost: ButtonCustomVariant, danger: ButtonCustomVariant, icon: ButtonCustomVariant, on: ButtonCustomVariant, open: ButtonCustomVariant, armed: ButtonCustomVariant, ghost_danger: ButtonCustomVariant }

thread_local! { static LOOKS: std::cell::Cell<Option<Looks>> = const { std::cell::Cell::new(None) }; }

/// Make the looks (once, after crundi_theme::init). The kit fills a custom
/// variant at rest with its colour at 20% (`mix_oklab(transparent, .2)`), so
/// `look` lays the rest fill on itself; the variant gives hover and press.
/// Ghost and icon buttons light their words to `t1` on hover: the variant's
/// foreground is `t1`, their rest colour laid on by `look`.
pub(crate) fn init(cx: &mut App) {
    let v = |k: Kind, cx: &mut App| {
        let (fill, fg, hover, _) = colours(k);
        let fg = if matches!(k, Kind::Ghost | Kind::Icon) { T::t1() } else { fg };
        ButtonCustomVariant::new(cx).color(fill).foreground(fg).hover(hover).active(hover).shadow(false)
    };
    let l = Looks {
        default: v(Kind::Default, cx), primary: v(Kind::Primary, cx), ghost: v(Kind::Ghost, cx), danger: v(Kind::Danger, cx),
        icon: v(Kind::Icon, cx), on: v(Kind::IconOn, cx), open: v(Kind::Open, cx), armed: v(Kind::Armed, cx),
        ghost_danger: v(Kind::GhostDanger, cx),
    };
    LOOKS.with(|c| c.set(Some(l)));
}

/// `b` in look `k` (its fill, text, hover, press and edge). Disabled, the
/// kit dims its words; `crate::disabled` dims the whole button to 40%.
pub fn look(b: Button, k: Kind) -> Button {
    let Some(l) = LOOKS.with(|c| c.get()) else { return b };
    let v = match k {
        Kind::Default => l.default, Kind::Primary => l.primary, Kind::Ghost => l.ghost, Kind::Danger => l.danger,
        Kind::Icon => l.icon, Kind::IconOn => l.on, Kind::Open => l.open, Kind::Armed => l.armed, Kind::GhostDanger => l.ghost_danger,
    };
    let (fill, fg, _, edge) = colours(k);
    // The words' colour on the instance too: the kit's disabled state would
    // take its own (a disabled primary lost its words), and the hover layer
    // still lights a ghost's or an icon's to the variant's `t1`.
    b.custom(v).bg(fill).border_1().border_color(edge).text_color(fg)
}

/// The same look on a box drawn as a `Div` (the older square and tone
/// buttons, the split button's halves): one look for every button-like box.
pub fn div_look<E: Styled + InteractiveElement + StatefulInteractiveElement>(d: E, k: Kind) -> E {
    let (fill, fg, hover, edge) = colours(k);
    let d = d.bg(fill).text_color(fg).border_1().border_color(edge);
    match k {
        Kind::Primary => d.hover(|s| s.bg(T::white())),
        Kind::Armed => d,
        Kind::Ghost | Kind::Icon => d.hover(move |s| s.bg(hover).text_color(T::t1())),
        _ => d.hover(move |s| s.bg(hover)),
    }
}

/// A look's fill, text, hover and edge.
pub fn colours(k: Kind) -> (Hsla, Hsla, Hsla, Hsla) {
    let none = transparent_black();
    match k {
        Kind::Default => (T::bg2(), T::t1(), T::bg3(), T::line_2()),
        Kind::Primary => (T::t1(), T::bg0(), T::white(), none),
        Kind::Ghost => (none, T::t2(), T::bg3(), none),
        Kind::Danger => (T::bg2(), T::bad(), T::bg3(), T::line_2()),
        Kind::Icon => (none, T::t3(), T::bg3(), none),
        Kind::IconOn => (none, T::t1(), T::bg3(), none),
        Kind::Open => (T::bg3(), T::t1(), T::bg3(), none),
        Kind::Armed => (T::bad_dim(), T::bad(), T::bad_dim(), none),
        Kind::GhostDanger => (none, T::bad(), T::bg3(), none),
    }
}

/// A colour of a box the web fades as one (`opacity`), worked out flat for
/// GPUI, which fades layer by layer (a disabled primary's words at 40% over
/// its fill at 40% were dimmed twice). The web's faded group lands at
/// `o·c' + (1−o)·ground`, `c'` the colour laid on what is under it inside
/// the box (`under`: the box's own fill for its words and edge, the ground
/// for the fill). `ground`: the card's (`bg1`); the others differ from it
/// by too little to show through 40%. Opaque, so it is drawn at full
/// strength, with no fade of its own.
pub fn faded(c: Hsla, under: Hsla, ground: Hsla, o: f32) -> Hsla {
    let (g, u) = (Rgba::from(ground), Rgba::from(under));
    let u = Rgba { r: u.a * u.r + (1. - u.a) * g.r, g: u.a * u.g + (1. - u.a) * g.g, b: u.a * u.b + (1. - u.a) * g.b, a: 1. };
    let c = Rgba::from(c);
    let on = |cc: f32, uu: f32| cc * c.a + uu * (1. - c.a);
    Hsla::from(Rgba { r: o * on(c.r, u.r) + (1. - o) * g.r, g: o * on(c.g, u.g) + (1. - o) * g.g, b: o * on(c.b, u.b) + (1. - o) * g.b, a: 1. })
}

/// The keyboard's focus ring (DS: a 2 px `accent` ring 2 px away) as a
/// shadow round a box on `ground`; shown only after a key, never for a pointer.
/// GPUI draws a shadow under the whole box, so this is for a filled control
/// only: one with no fill (ghost, icon) takes `ring_box`.
///
/// GPUI paints a box's shadows in their order, the later over the earlier
/// (CSS lays the first on top): the 4 px `accent` goes first and the 2 px
/// `ground` over it, so the gap shows. In the other order the accent covered
/// its own gap and the ring came out a solid 4 px. Every outer ring
/// (`part::ring_out` too) is this one.
pub fn ring(ground: Hsla) -> Vec<BoxShadow> {
    let s = |color: Hsla, spread: Pixels| BoxShadow { color, offset: point(px(0.), px(0.)), blur_radius: px(0.), spread_radius: spread, inset: false };
    vec![s(T::accent(), T::S_1), s(ground, T::S_05)]
}

/// The focus ring as an outline: a child laid over its parent (which it
/// takes the size of), 2 px out from it with a 2 px `accent` edge, `radius`
/// the parent's. For any control, filled or not; the parent must not clip.
pub fn ring_box(radius: Pixels) -> Div {
    let out = T::S_1;
    div().absolute().top(-out).left(-out).right(-out).bottom(-out).rounded(radius + out).border_2().border_color(T::accent())
}

/// Whether `f` has the focus and the last input was a key: the focus ring
/// shows then only (DS: "focus ring only after a key"), never for a pointer.
pub fn key_focused(f: &FocusHandle, window: &Window) -> bool { f.is_focused(window) && window.last_input_was_keyboard() }

/// A box that takes the keyboard's focus by `f`, with the ring (`ring_box`,
/// at `radius`) while it has it after a key.
pub fn key_focus(d: Stateful<Div>, f: &FocusHandle, radius: Pixels, window: &Window) -> Stateful<Div> {
    let on = key_focused(f, window);
    d.relative().track_focus(f).when(on, |d| d.child(ring_box(radius)))
}

#[cfg(test)]
mod tests {
    use super::faded;
    use gpui::{rgb, rgba, Hsla, Rgba};

    fn hex(c: Hsla) -> u32 { let r = Rgba::from(c); ((r.r * 255.).round() as u32) << 16 | ((r.g * 255.).round() as u32) << 8 | (r.b * 255.).round() as u32 }

    /// A disabled primary as the web draws it: bg0 words on the t1 fill, the
    /// box at 40% on bg1. Worked out per channel: the fill lands at
    /// .4·t1 + .6·bg1, the words at .4·bg0 + .6·bg1 (they cover the fill
    /// inside the box), never the fill's mix again.
    #[test]
    fn a_faded_box_lands_where_the_webs_does() {
        let (bg0, bg1, t1): (Hsla, Hsla, Hsla) = (rgb(0x0e0f11).into(), rgb(0x141518).into(), rgb(0xe7e8eb).into());
        let mix = |a: u32, b: u32, t: f32| { let ch = |s: u32| ((((a >> s) & 0xff) as f32) * t + (((b >> s) & 0xff) as f32) * (1. - t)).round() as u32; ch(16) << 16 | ch(8) << 8 | ch(0) };
        let fill = faded(t1, bg1, bg1, 0.4);
        assert_eq!(hex(fill), mix(0xe7e8eb, 0x141518, 0.4));
        assert_eq!(hex(faded(bg0, t1, bg1, 0.4)), mix(0x0e0f11, 0x141518, 0.4));
        // A see-through fill (Armed's bad_dim) is laid on the ground first.
        let dim: Hsla = rgba(0xd0736c24).into();
        let laid = 0x24 as f32 / 255.;
        let want = |s: u32| { let (c, g) = (((0xd0736c >> s) & 0xff) as f32, ((0x141518 >> s) & 0xff) as f32); (0.4 * (laid * c + (1. - laid) * g) + 0.6 * g).round() as u32 };
        assert_eq!(hex(faded(dim, bg1, bg1, 0.4)), want(16) << 16 | want(8) << 8 | want(0));
    }
}
