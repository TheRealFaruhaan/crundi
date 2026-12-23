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
use gpui::*;
use gpui_component::button::{Button, ButtonCustomVariant, ButtonVariants as _};

/// Which look.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind { Default, Primary, Ghost, Danger, Icon, IconOn, Open, Armed }

#[derive(Clone, Copy)]
struct Looks { default: ButtonCustomVariant, primary: ButtonCustomVariant, ghost: ButtonCustomVariant, danger: ButtonCustomVariant, icon: ButtonCustomVariant, on: ButtonCustomVariant, open: ButtonCustomVariant, armed: ButtonCustomVariant }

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
    };
    LOOKS.with(|c| c.set(Some(l)));
}

/// `b` in look `k` (its fill, text, hover, press and edge). Disabled, the
/// kit dims its words; `crate::disabled` dims the whole button to 40%.
pub fn look(b: Button, k: Kind) -> Button {
    let Some(l) = LOOKS.with(|c| c.get()) else { return b };
    let v = match k {
        Kind::Default => l.default, Kind::Primary => l.primary, Kind::Ghost => l.ghost, Kind::Danger => l.danger,
        Kind::Icon => l.icon, Kind::IconOn => l.on, Kind::Open => l.open, Kind::Armed => l.armed,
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
    }
}

/// The keyboard's focus ring (DS: a 2 px `accent` ring 2 px away) as a
/// shadow round a box on `ground`; shown only after a key, never for a pointer.
/// GPUI draws a shadow under the whole box, so this is for a filled control
/// only: one with no fill (ghost, icon) takes `ring_box`.
pub fn ring(ground: Hsla) -> Vec<BoxShadow> {
    vec![
        BoxShadow { color: ground, offset: point(px(0.), px(0.)), blur_radius: px(0.), spread_radius: T::S_05, inset: false },
        BoxShadow { color: T::accent(), offset: point(px(0.), px(0.)), blur_radius: px(0.), spread_radius: T::S_1, inset: false },
    ]
}

/// The focus ring as an outline: a child laid over its parent (which it
/// takes the size of), 2 px out from it with a 2 px `accent` edge, `radius`
/// the parent's. For any control, filled or not; the parent must not clip.
pub fn ring_box(radius: Pixels) -> Div {
    let out = T::S_1;
    div().absolute().top(-out).left(-out).right(-out).bottom(-out).rounded(radius + out).border_2().border_color(T::accent())
}
