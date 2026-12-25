//! A throttled animation (`with_max_fps`, as every spinner's) keeps drawing
//! with no input, in a real window on the OS's own platform. Card 69a19e4d:
//! on Windows the spinners showed but did not turn, because the vsync thread
//! waited in DwmFlush until something on the desktop changed
//! (vendor/gpui-windows/PATCH.md, patch (w)).
//!
//! It runs on Windows always (CI's unit tests, .github/workflows/native-v2.yml).
//! Elsewhere it needs a display, so it runs only when asked:
//!
//!   CRUNDI_WINDOW_TESTS=1 xvfb-run -a cargo test -p crundi-chat --test throttled_animation
//!
//! No harness (Cargo.toml): the platform's event loop runs on the main thread.

use gpui::prelude::*;
use gpui::{div, px, rgb, Animation, AnimationExt as _, App, AsyncApp, QuitMode, Window, WindowOptions};
use std::{cell::Cell, rc::Rc, time::Duration};

/// The spinner's rate (crundi_theme::T::ANIM_FPS).
const FPS: f32 = 24.0;

struct Spin {
    frames: Rc<Cell<usize>>,
}

impl Render for Spin {
    fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
        let frames = self.frames.clone();
        div().size_full().child(
            div().size(px(24.)).bg(rgb(0x3366cc)).with_animation(
                "spin",
                Animation::new(Duration::from_millis(1000)).repeat().with_max_fps(FPS),
                move |d, t| {
                    frames.set(frames.get() + 1);
                    d.opacity(0.3 + 0.7 * t)
                },
            ),
        )
    }
}

fn main() {
    if !cfg!(windows) && std::env::var_os("CRUNDI_WINDOW_TESTS").is_none() {
        println!("throttled_animation: skipped (needs a display; CRUNDI_WINDOW_TESTS=1 runs it)");
        return;
    }
    let frames = Rc::new(Cell::new(0usize));
    let f = frames.clone();
    gpui_platform::application().with_quit_mode(QuitMode::Explicit).run(move |cx: &mut App| {
        let ff = f.clone();
        cx.open_window(WindowOptions::default(), move |_, cx| cx.new(|_| Spin { frames: ff }))
            .expect("a window");
        cx.spawn(async move |cx: &mut AsyncApp| {
            // The first frames (opening, sizing) are not the animation's own.
            cx.background_executor().timer(Duration::from_millis(700)).await;
            let from = f.get();
            let span = Duration::from_millis(2000);
            cx.background_executor().timer(span).await;
            let drawn = f.get() - from;
            // At its cap it draws 48 in 2 s; each frame also waits for its
            // draw and the next vsync tick (up to two refresh intervals while
            // DWM is idle), so at least a third of that, and never more than
            // the cap allows (with room for timer slack). The bug drew none.
            let want = (FPS * span.as_secs_f32()) as usize;
            let ok = drawn >= want / 3 && drawn <= want + want / 4;
            println!(
                "throttled_animation: {drawn} frames in {span:?} with no input (cap {want}): {}",
                if ok { "ok" } else { "FAIL" }
            );
            std::process::exit(if ok { 0 } else { 1 });
        })
        .detach();
    });
}
