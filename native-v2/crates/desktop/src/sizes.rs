//! The desktop area's own sizes that the theme has no name for yet, each as
//! the design system gives it (docs/design-system.md). The sweep moves them
//! into the theme; until then they are named here, once.

/// The browser drawer's width as a number for the saved settings: the
/// theme's T::DRAWER_W (DS › Side panels: "browser drawer (480 default)";
/// the web's DEFAULT_W), checked equal below; and the least it can be (MIN_W).
pub const DRAWER_W: f32 = 480.0;
pub const DRAWER_MIN_W: f32 = 320.0;

/// The width every client kept before the drawer took the design system's:
/// one saved without a choice of his is this, and gives way to DRAWER_W.
pub const DRAWER_W_BEFORE: f32 = 560.0;

#[cfg(test)]
mod tests {
    #[test]
    fn one_drawer_width_everywhere() { assert_eq!(super::DRAWER_W, f32::from(crundi_theme::T::DRAWER_W)); }
}
