//! Cru pointing at something in the window (show_in_crundi): the web's
//! #cru-spot ring with its #cru-spot-note beside it (cruSpotlight,
//! src/webapp-html.js:6846-6875; its look at 3024-3027), and the chat's
//! flash (flashEl's .jump-flash, 19142-19147 and 3029-3033).
//!
//! The ring follows its target (a control found by its words, a card, an
//! idea, a chat pane) while it is on screen, still (no pulse: the web's is still), and goes after
//! 12 s, on the next press anywhere (from 300 ms on), or when the target
//! goes. One view over the window (an overlay, cached): it draws nothing
//! and asks for no frame while nothing is shown.

use crate::ctx as kit;
use crundi_theme::T;
use crundi_webview::later;
use gpui::*;
use serde_json::Value;
use std::time::{Duration, Instant};

/// What the ring is around: where it is now, looked up again while shown.
#[derive(Clone, Debug, PartialEq)]
pub enum Target {
    /// A control found by its words (`w::find`): the words again.
    Words(String),
    /// A Kanban card by its id.
    Card(String),
    /// A mind map idea by its id.
    Idea(String),
    /// A chat's pane by its pane key (live:<id>).
    Chat(String),
}

#[derive(Clone)]
struct Ring { target: Target, note: String, at: Bounds<Pixels>, win: Option<AnyWindowHandle>, until: Instant, armed_at: Instant, seq: u64 }

#[derive(Clone)]
struct Flash { at: Bounds<Pixels>, win: Option<AnyWindowHandle>, seq: u64 }

pub struct CruSpot { ring: Option<Ring>, flash: Option<Flash>, seq: u64 }

struct Handle(Entity<CruSpot>);
impl Global for Handle {}

/// Made at init, as an overlay over the whole window (over Cru's screen
/// too), and over a panel window of its own (windows spec 3.10): it draws
/// in the window its target is in (`win`, none: the main one).
pub fn init(cx: &mut App) {
    let v = cx.new(|_| CruSpot { ring: None, flash: None, seq: 0 });
    crundi_shell::register_top_overlay(cx, v.clone().into());
    crundi_shell::register_window_overlay(cx, v.clone().into());
    cx.set_global(Handle(v));
}

fn view(cx: &App) -> Option<Entity<CruSpot>> { cx.try_global::<Handle>().map(|h| h.0.clone()) }

/// Where `t` is now, and in which window (none: the main one, `window`):
/// a chat in a panel window of its own is that window's panel; words not in
/// the main window are looked for in the panel windows.
pub fn locate_any(t: &Target, window: &mut Window, cx: &mut App) -> Option<(Bounds<Pixels>, Option<AnyWindowHandle>)> {
    let here = window.window_handle().window_id();
    let out = crundi_workbench::window::all(cx);
    if let Target::Chat(key) = t {
        if let Some((_, h)) = out.iter().find(|(id, _)| &id.key == key) {
            if h.window_id() == here { return panel_box(window).map(|b| (b, None)); }
            return h.update(cx, |_, w, _| panel_box(w)).ok().flatten().map(|b| (b, Some(*h)));
        }
    }
    if let Some(b) = locate(t, window, cx) { return Some((b, None)); }
    if let Target::Words(words) = t {
        for (_, h) in out.iter().filter(|(_, h)| h.window_id() != here) {
            if let Some(b) = h.update(cx, |_, w, _| crundi_widgets::find::find(words, w)).ok().flatten() { return Some((b, Some(*h))); }
        }
    }
    None
}

/// A panel window's panel: the window less its edge (the client-drawn
/// shadow's 20 and the flash's own 3), so the flash is on it.
fn panel_box(window: &Window) -> Option<Bounds<Pixels>> {
    let inset = if window.is_maximized() { px(0.) } else { px(20.) } + px(3.);
    let vp = window.viewport_size();
    (vp.width > inset * 4. && vp.height > inset * 4.).then(|| Bounds::new(point(inset, inset), size(vp.width - inset * 2., vp.height - inset * 2.)))
}

/// Where `t` is in the window now, if it is on screen.
pub fn locate(t: &Target, window: &mut Window, cx: &mut App) -> Option<Bounds<Pixels>> {
    let b = match t {
        Target::Words(w) => crundi_widgets::find::find(w, window),
        Target::Card(id) => { let s = crundi_planning::kanban::state(&crundi_shell::stores(cx), window, cx); pick_box(s["boxes"]["cards"].as_array().and_then(|l| l.iter().find(|c| c["id"].as_str() == Some(id)))) }
        Target::Idea(id) => { let s = crundi_planning::mindmap::state(&crundi_shell::stores(cx), window, cx); pick_box(s["nodes"].as_array().and_then(|l| l.iter().find(|n| n["id"].as_str() == Some(id))).map(|n| &n["box"])) }
        Target::Chat(key) => {
            let stores = crundi_shell::stores(cx);
            let st = crundi_shell::registry::list(cx).into_iter().find(|a| a.name == "workbench").and_then(|a| a.state.clone())?;
            let s = st(&stores, window, cx);
            pick_box(s["leaves"].as_array().and_then(|l| l.iter().find(|n| n["key"].as_str() == Some(key))))
        }
    }?;
    let win = Bounds::new(Point::default(), window.viewport_size());
    let seen = b.intersect(&win);
    (f32::from(seen.size.width) >= 2. && f32::from(seen.size.height) >= 2.).then_some(b)
}

/// A box ({x, y, w, h}, window coordinates) as the areas report what they
/// lay out to the driver (the Kanban's cards, the map's ideas, the
/// Workbench's leaves).
fn pick_box(b: Option<&Value>) -> Option<Bounds<Pixels>> {
    let b = b?;
    let n = |k: &str| b[k].as_f64().map(|x| x as f32);
    Some(Bounds::new(point(px(n("x")?), px(n("y")?)), size(px(n("w")?), px(n("h")?))))
}

/// The ring around `t` with Cru's note (none: the ring alone), for 12 s.
/// False when `t` is not on screen.
pub fn spotlight(t: Target, note: &str, window: &mut Window, cx: &mut App) -> bool {
    let Some(v) = view(cx) else { return false };
    let Some((at, win)) = locate_any(&t, window, cx) else { return false };
    let now = Instant::now();
    let seq = v.update(cx, |s, cx| {
        s.seq += 1;
        s.ring = Some(Ring { target: t, note: note.to_string(), at, win, until: now + Duration::from_secs(12), armed_at: now + Duration::from_millis(300), seq: s.seq });
        cx.notify();
        s.seq
    });
    follow(seq);
    true
}

/// The chat pane's flash (flashEl: the accent ring that fades in 2.2 s).
pub fn flash(t: Target, window: &mut Window, cx: &mut App) -> bool {
    let Some(v) = view(cx) else { return false };
    let Some((at, win)) = locate_any(&t, window, cx) else { return false };
    let seq = v.update(cx, |s, cx| { s.seq += 1; s.flash = Some(Flash { at, win, seq: s.seq }); cx.notify(); s.seq });
    later(Duration::from_millis(2400), move || kit::on_app(move |_, cx| if let Some(v) = view(cx) {
        v.update(cx, |s, cx| if s.flash.as_ref().is_some_and(|f| f.seq == seq) { s.flash = None; cx.notify(); });
    }));
    true
}

/// The ring goes (cruSpotOff).
pub fn off(cx: &mut App) {
    if let Some(v) = view(cx) { v.update(cx, |s, cx| if s.ring.take().is_some() { cx.notify(); }); }
}

/// What is shown, for the driver.
pub fn state(cx: &App) -> Value {
    let Some(v) = view(cx) else { return Value::Null };
    let s = v.read(cx);
    let b = |b: &Bounds<Pixels>| serde_json::json!({ "x": f32::from(b.origin.x), "y": f32::from(b.origin.y), "w": f32::from(b.size.width), "h": f32::from(b.size.height) });
    serde_json::json!({
        // (`window`: a panel window's "<project>/<key>", where it is drawn; none: the main one.)
        "ring": s.ring.as_ref().map(|r| serde_json::json!({ "target": format!("{:?}", r.target), "note": r.note, "at": b(&r.at), "window": win_name(&r.win, cx) })),
        "flash": s.flash.as_ref().map(|f| { let mut v = b(&f.at); v["window"] = win_name(&f.win, cx); v }),
        "marks": crundi_widgets::find::live(),
    })
}

fn win_name(w: &Option<AnyWindowHandle>, cx: &App) -> Value {
    w.and_then(|h| crundi_workbench::window::name_of(cx, h.window_id())).map_or(Value::Null, |p| Value::String(format!("{}/{}", p.project, p.key)))
}

/// While the ring is up: where its target is now (it follows a scroll),
/// every 100 ms; gone when the time is up or the target went.
fn follow(seq: u64) {
    later(Duration::from_millis(100), move || kit::on_app(move |window, cx| {
        let Some(v) = view(cx) else { return };
        let Some(r) = v.read(cx).ring.clone().filter(|r| r.seq == seq) else { return };
        let at = if Instant::now() > r.until { None } else { locate_any(&r.target, window, cx) };
        v.update(cx, |s, cx| match at {
            None => { s.ring = None; cx.notify(); }
            Some((at, win)) => if let Some(r) = s.ring.as_mut().filter(|r| r.at != at || r.win != win) { r.at = at; r.win = win; cx.notify(); },
        });
        if at.is_some() { follow(seq); }
    }));
}

impl Render for CruSpot {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        // Above every dialog (F212): the web's z-order, the deferred layer over overlay.rs (1) and ask.rs (2).
        let body = self.body(window, cx);
        crate::top_layer(window, body)
    }
}

impl CruSpot {
    fn body(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        crundi_core::driver::rendered("cru-spot");
        let root = div().id("cru-spot-layer").absolute().top_0().left_0().size_full();
        let mut root = root;
        // (Drawn by every window: each shows what is in it, the main one what has no window.)
        let here = window.window_handle().window_id();
        let main = crundi_shell::main_window(cx).map(|m| m.window_id());
        let mine = |w: &Option<AnyWindowHandle>| w.map(|h| h.window_id()).or(main) == Some(here);
        if let Some(f) = self.flash.as_ref().filter(|f| mine(&f.win)) {
            // .jump-flash: 0 0 0 3px accent, 0 0 18px 4px accent-dim, held to 60%, then gone. A
            // box-shadow is drawn outside its box only: here edges around the pane, never over it (F211).
            let at = f.at;
            root = root.child(div().absolute().size_0()
                .with_animation(("cru-flash", f.seq as usize), Animation::new(Duration::from_millis(2200)).with_max_fps(T::ANIM_FPS), move |d, t| {
                    let k = if t <= 0.6 { 1.0 } else { 1.0 - (t - 0.6) / 0.4 };
                    d.child(canvas(|_, _, _| {}, move |_, _, window, _| {
                        glow(window, at, T::R_CARD, T::accent().opacity(k), 3. * k, 0.);
                        glow(window, at, T::R_CARD, T::accent_dim().opacity(k), 4. * k, 18.);
                    }).absolute().size_0())
                }));
        }
        if let Some(r) = self.ring.as_ref().filter(|r| mine(&r.win)) {
            let a = r.at;
            // #cru-spot: a 2 px accent edge 6 px out, 10 px corners, and 4 px of the accent at 20% outside it
            // (box-shadow 0 0 0 4px), still. Edges only: the target stays as it is (F211). The web's ring is
            // border-box: its box the target and 6 px, the 2 px edge inside that box, the glow outside.
            let out = a.dilate(T::CRU_SPOT_PAD);
            root = root.child(div().absolute().size_0().child(canvas(|_, _, _| {}, move |_, _, window, _| {
                band(window, out, T::CRU_SPOT_R, 0., f32::from(T::CRU_SPOT_GLOW), T::accent().opacity(T::CRU_SPOT_GLOW_O));
                band(window, out.dilate(-T::CRU_SPOT_EDGE), T::CRU_SPOT_R - T::CRU_SPOT_EDGE, 0., f32::from(T::CRU_SPOT_EDGE), T::accent());
            }).absolute().size_0()));
            if !r.note.is_empty() {
                // #cru-spot-note: under the target (12 px), above it if it would leave the window; its left
                // edge with the target's, kept 8 px inside the window.
                let vp = window.viewport_size();
                let (tw, th) = note_size(&r.note, window);
                let mut top = a.origin.y + a.size.height + T::CRU_NOTE_GAP;
                if top + th > vp.height - T::CRU_NOTE_EDGE { top = (a.origin.y - th - T::CRU_NOTE_GAP).max(T::CRU_NOTE_EDGE); }
                let left = a.origin.x.min(vp.width - tw - T::CRU_NOTE_EDGE).max(T::CRU_NOTE_EDGE);
                root = root.child(div().absolute().left(left).top(top).max_w(T::CRU_NOTE_MAX_W)
                    // (#cru-spot-note: 8 12 in, bg2, a line-2 edge, 13 at 1.5, the floating shadow; "Cru" in the accent at
                    // 500 on the first line's baseline, the note wrapping beside it.)
                    .flex().gap(T::SP_8).items_start().px(T::SP_12).py(T::SP_8).rounded(T::R_BUBBLE)
                    .bg(T::bg_card()).border_1().border_color(T::line_2()).text_color(T::text()).text_size(T::TEXT_13).line_height(relative(T::LH_CRU_NOTE))
                    .shadow(T::shadow_float())
                    .child(div().flex_none().font_weight(T::W_500).text_color(T::accent()).child("Cru"))
                    .child(div().min_w_0().child(r.note.clone())));
            }
            // Gone on the next press anywhere (from 300 ms on); the press still does what it does.
            let armed_at = r.armed_at;
            let me = cx.entity().downgrade();
            root = root.child(canvas(|_, _, _| {}, move |_, _, window, _| {
                let me = me.clone();
                window.on_mouse_event(move |_: &MouseDownEvent, phase, _, cx| {
                    if phase != DispatchPhase::Capture || Instant::now() < armed_at { return; }
                    if let Some(me) = me.upgrade() { me.update(cx, |s, cx| if s.ring.take().is_some() { cx.notify(); }); }
                });
            }).absolute().size_0());
        }
        root.into_any_element()
    }
}

/// A box-shadow without offset as CSS draws it, outside `at` only: the
/// spread solid, the blur as four fading bands across it (an edge each,
/// nothing painted inside `at`).
fn glow(window: &mut Window, at: Bounds<Pixels>, r: Pixels, color: Hsla, spread: f32, blur: f32) {
    let solid = (spread - blur / 2.).max(0.);
    band(window, at, r, 0., solid, color);
    let to = spread + blur / 2.;
    const STEPS: usize = 4;
    for i in 0..STEPS {
        let (a, b) = (solid + (to - solid) * i as f32 / STEPS as f32, solid + (to - solid) * (i + 1) as f32 / STEPS as f32);
        band(window, at, r, a, b, color.opacity(1. - (i as f32 + 0.5) / STEPS as f32));
    }
}

/// An edge from `from` to `to` px outside `at` (corners `r` grown with it).
fn band(window: &mut Window, at: Bounds<Pixels>, r: Pixels, from: f32, to: f32, color: Hsla) {
    if to - from < 0.05 || color.a <= 0. { return; }
    window.paint_quad(quad(at.dilate(px(to)), Corners::all(r + px(to)), transparent_black(), Edges::all(px(to - from)), color, BorderStyle::Solid));
}

/// The note bubble's size: "Cru", 8 px, the note at 13 px wrapped in 320 px
/// less its padding; 1.5 lines.
fn note_size(note: &str, window: &mut Window) -> (Pixels, Pixels) {
    let run = |s: &str, bold: bool| {
        let mut f = window.text_style().font();
        if bold { f.weight = T::W_500; }
        TextRun { len: s.len(), font: f, color: T::text(), background_color: None, underline: None, strikethrough: None }
    };
    let w = |s: &str, bold: bool| window.text_system().shape_line(s.to_string().into(), T::TEXT_13, &[run(s, bold)], None).width;
    let head = w("Cru", true) + T::SP_8 + T::SP_12 * 2. + T::CRU_NOTE_BORDERS;
    let text_w = w(note, false);
    let room = T::CRU_NOTE_MAX_W - head;
    let lines = (f32::from(text_w) / f32::from(room).max(40.)).ceil().max(1.);
    let tw = (head + text_w).min(T::CRU_NOTE_MAX_W);
    (tw, T::TEXT_13 * (T::LH_CRU_NOTE * lines) + T::SP_8 * 2. + T::CRU_NOTE_BORDERS)
}
