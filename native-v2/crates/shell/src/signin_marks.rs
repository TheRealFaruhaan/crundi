//! The sign-in providers' marks on their buttons (crundi-signin.js
//! PROVIDERS: Telegram and Google in a box of 24, GitHub in 16; one path
//! each), no Lucide, no emoji. Drawn in the default button's text colour
//! (`t1`, the web's currentColor) at the button's icon size, as SVG images
//! made once (the icon catalog's asset source is the theme's; Crundi's own
//! marks are drawn this way too: widgets::brand_mark). Keep the paths in
//! step with crundi-signin.js.

use crundi_theme::T;
use gpui::*;
use std::{cell::RefCell, sync::Arc};

/// Pixels per point, so they stay sharp on HiDPI screens.
const OVERSAMPLE: f32 = 3.0;

/// (provider, box, path) as crundi-signin.js has them.
const MARKS: [(&str, u32, &str); 3] = [
    ("telegram", 24, "M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"),
    ("google", 24, "M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"),
    ("github", 16, "M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"),
];

/// A colour as the SVG's fill ("#rrggbb").
fn hex(c: Hsla) -> String {
    let c: Rgba = c.into();
    let b = |v: f32| (v.clamp(0., 1.) * 255.).round() as u8;
    format!("#{:02x}{:02x}{:02x}", b(c.r), b(c.g), b(c.b))
}

/// The SVG of a provider's mark, `px` square, in `fill` (None: no such provider).
pub fn svg(provider: &str, px: f32, fill: &str) -> Option<String> {
    let (_, vb, d) = MARKS.iter().find(|m| m.0 == provider)?;
    Some(format!("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {vb} {vb}\" width=\"{s}\" height=\"{s}\"><path fill=\"{fill}\" d=\"{d}\"/></svg>", s = px.round()))
}

// Made once per colour: a light theme's text colour is another picture.
thread_local! { static PICS: RefCell<Vec<(&'static str, String, Arc<Image>)>> = const { RefCell::new(Vec::new()) }; }

fn pic(provider: &'static str) -> Option<Arc<Image>> {
    let fill = hex(T::t1());
    PICS.with(|p| {
        let mut p = p.borrow_mut();
        if let Some((_, _, i)) = p.iter().find(|x| x.0 == provider && x.1 == fill) { return Some(i.clone()); }
        let i = Arc::new(Image::from_bytes(ImageFormat::Svg, svg(provider, f32::from(T::IC) * OVERSAMPLE, &fill)?.into_bytes()));
        p.retain(|x| x.0 != provider);
        p.push((provider, fill, i.clone()));
        Some(i)
    })
}

/// The mark of `provider` ("telegram", "google", "github") at the button's icon size.
pub fn mark(provider: &'static str) -> Option<Img> { pic(provider).map(|i| img(i).size(T::IC).flex_none()) }

/// Decode them before the screen first shows (a cached view would not hear when they are ready).
pub fn warm(window: &mut Window, cx: &mut App) {
    for (k, _, _) in MARKS { if let Some(i) = pic(k) { let _ = i.get_render_image(window, cx); } }
}

#[cfg(test)]
mod tests {
    #[test]
    fn one_path_each_in_its_own_box() {
        let g = super::svg("github", 42., "#e6e8ee").unwrap();
        assert!(g.contains("viewBox=\"0 0 16 16\"") && g.contains("width=\"42\"") && g.contains("fill=\"#e6e8ee\""));
        assert!(super::svg("google", 14., "#fff").unwrap().contains("viewBox=\"0 0 24 24\""));
        assert!(super::svg("telegram", 14., "#fff").is_some());
        assert!(super::svg("apple", 14., "#fff").is_none());
        assert_eq!(super::hex(gpui::rgb(0x0e0f11).into()), "#0e0f11");
    }
}
