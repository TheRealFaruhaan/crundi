//! DS › Project picture (ds.css `.ds-pic`): one drawing of a project
//! everywhere, its picture or its two letters in mono 500 `t2` on `bg2`.
//! Four sizes, 16, 24, 36 and 64 (radius 4, 6, 10 and 16, letters 8, 10, 11
//! and 20); a tile of letters has an inset `line` hairline, so it shows on a
//! raised surface as on the floor; a picture covers the box and has none.
//! In a rail item it is 34, radius 9, with no fill or hairline (`Pic::Rail`).

use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};

/// The picture's size.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Pic { S16, S24, S36, S64, Rail }

impl Pic {
    /// Its side, radius and letters' size.
    pub fn dims(self) -> (Pixels, Pixels, Pixels) {
        match self {
            Pic::S16 => (T::PIC_16, T::PIC_R_16, T::PIC_TX_16),
            Pic::S24 => (T::PIC_24, T::PIC_R_24, T::PIC_TX_24),
            Pic::S36 => (T::PIC_36, T::PIC_R_36, T::PIC_TX_36),
            Pic::S64 => (T::PIC_64, T::PIC_R_64, T::PIC_TX_64),
            Pic::Rail => (T::PIC_RAIL, T::PIC_R_RAIL, T::PIC_TX_36),
        }
    }
}

/// A project's two letters, as the web's projectInitials: the first letters
/// of its first two words (split on spaces, `_`, `.` and `-`), or a single
/// word's first two; letters and digits only, else its first two of those;
/// "?" when it has none; upper case. "atlas" AT, "dev-box" DB.
pub fn letters(name: &str) -> SharedString {
    let an = |s: &str| s.chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>();
    let parts: Vec<&str> = name.split(|c: char| c.is_whitespace() || c == '_' || c == '.' || c == '-').filter(|p| !p.is_empty()).collect();
    let mut ini = match parts.as_slice() {
        [a, b, ..] => an(&format!("{}{}", a.chars().next().unwrap_or_default(), b.chars().next().unwrap_or_default())),
        [a] => an(&a.chars().take(2).collect::<String>()),
        [] => String::new(),
    };
    if ini.chars().count() < 2 { let all = an(name); if !all.is_empty() { ini = all.chars().take(2).collect(); } }
    if ini.is_empty() { ini = "?".into(); }
    ini.to_uppercase().into()
}

/// The picture: `image` when the project has one, else `letters`.
pub fn project_pic(letters: impl Into<SharedString>, image: Option<ImageSource>, size: Pic) -> Div {
    let (side, r, tx) = size.dims();
    let rail = size == Pic::Rail;
    let d = div().relative().flex().flex_none().items_center().justify_center().size(side).overflow_hidden().rounded(r);
    match image {
        Some(src) => d.child(img(src).size_full().object_fit(ObjectFit::Cover)),
        None => d.when(!rail, |d| d.bg(T::bg2()).text_color(T::t2()).border_1().border_color(T::line()))
            .font_family(T::MONO_DS).font_weight(T::W_500).text_size(tx).line_height(relative(1.))
            .child(letters.into()),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn letters_are_the_first_two() {
        assert_eq!(super::letters("atlas").as_ref(), "AT");
        assert_eq!(super::letters("dev-box").as_ref(), "DB");
        assert_eq!(super::letters("Crundi redesign").as_ref(), "CR");
        assert_eq!(super::letters("x").as_ref(), "X");
        assert_eq!(super::letters("!!").as_ref(), "?");
    }
}
