//! The kid screen (crundi-voice.js KID_CSS, `render` with S.kid; redesign-8-3.md 7.1): over the whole window, its own
//! bright palette outside the design system: the sky-to-sun ground with four soft circles, the mark and "Cru", the
//! grown-ups' lock at the right, Cru's field or her live screen, the words big in the middle in bubbles, the big mic
//! with the keyboard and mute beside it, the break, and the grown-ups' PIN pad (`w::PinPad`). Kid mode's phases and
//! words stay in cru.rs and cru_kid.rs; this reads them.
//!
//! **What moves.** The field and the mic's two rings, by the one gate (`cru_field::moving`) and in leaves of their own
//! (`KidField`, `KidMic`, stepped by `KidMove`, at most `cru_field::FPS` a second); the three dots, only while she
//! thinks. On a break, with the pad open, in a hidden window and in silence nothing is drawn; the break's face is
//! still. "Wait for me!" goes by one timer.
//!
//! **The keys.** While kid mode is on no key leaves this screen: Tab is nobody's, and a key pressed with the focus
//! anywhere else brings the focus back and goes nowhere. On a break only the PIN pad takes keys.

use crate::cru_field::{self, FieldState, Gate};
use crate::cru_ui::{paste_files, CruScreen};
use crate::{cru, cru_kid};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::cell::RefCell;
use std::sync::Arc;
use std::time::{Duration, Instant};

/// The kid screen's own state.
#[derive(Clone, PartialEq, Default)]
pub(crate) struct Kid { pub paused: bool, pub muted: bool, pub pin: bool, pub pin_len: usize, pub pin_err: String }

/// "Wait for me!" stays this long (kidWait: 2.5 s).
const WAIT: Duration = Duration::from_millis(2500);

/// The state's two colours (.crv.kid[data-st]: --crv-a, --crv-b).
fn colors(phase: &str) -> (Hsla, Hsla) {
    match phase {
        "think" => (T::kid_think(), T::kid_start()),
        "speak" => (T::kid_speak(), T::kid_listen()),
        "waking" => (T::kid_start(), T::kid_start_2()),
        _ => (T::kid_listen(), T::kid_speak()),
    }
}

fn mix(a: Hsla, b: Hsla, k: f32) -> Hsla {
    let (x, y) = (a.to_rgb(), b.to_rgb());
    Rgba { r: x.r + (y.r - x.r) * k, g: x.g + (y.g - x.g) * k, b: x.b + (y.b - x.b) * k, a: 1. }.into()
}
fn hex(c: Hsla) -> String { let c = c.to_rgb(); format!("#{:02x}{:02x}{:02x}", (c.r * 255.).round() as u8, (c.g * 255.).round() as u8, (c.b * 255.).round() as u8) }
/// A size that follows the window's shorter side: at least, the share, at most.
fn clamp((lo, share, hi): (f32, f32, f32), vmin: f32) -> Pixels { px((vmin * share).clamp(lo, hi)) }

// ─── What moves ───

/// What the field and the mic show (told by `view` when it changed).
#[derive(Clone, Default, PartialEq, Debug)]
struct Shown { phase: String, muted: bool, off: bool, live: bool, field: bool }

/// The level and the turn the field and the mic's rings move by: one loop, asked for by the one gate.
struct KidMove { inp: Shown, st: FieldState, last: Option<Instant>, due: bool }

impl KidMove {
    fn gate(&self, cx: &App) -> Gate<'_> {
        let mic = if self.inp.phase == "listen" && !self.inp.muted { cru::with(|c| c.level) } else { 0. };
        // A live screen in the field's place: the mic's rings are all that moves, as in the grown-ups' chat view.
        Gate { shown: self.inp.live && !crate::ctx::hidden(), chat: !self.inp.field, still: cx.reduce_motion(), phase: &self.inp.phase,
            speaking: self.inp.phase == "speak", mic, lvl: self.st.lvl, fading: false }
    }
    fn set(&mut self, inp: Shown, cx: &mut Context<Self>) { if inp != self.inp { self.inp = inp; cx.notify(); } self.wake(cx); }
    fn wake(&mut self, cx: &mut Context<Self>) {
        if self.due || cru_field::frozen().is_some() || !cru_field::moving(&self.gate(cx)) { self.last = self.last.filter(|_| self.due); return; }
        self.due = true;
        cx.spawn(async move |this, cx| {
            cx.background_executor().timer(Duration::from_secs_f32(1. / cru_field::FPS)).await;
            let _ = this.update(cx, |m, cx| {
                m.due = false;
                let now = Instant::now();
                let dt = m.last.map(|l| (now - l).as_secs_f32()).unwrap_or(1. / cru_field::FPS);
                m.last = Some(now);
                let mut st = m.st.clone();
                st.step(dt, &m.gate(cx));
                if st != m.st { m.st = st; cx.notify(); }
                m.wake(cx);
            });
        }).detach();
    }
    /// The level and the turn drawn (held still for a picture: `cru_field::freeze`).
    fn shown(&self) -> FieldState {
        let mut st = self.st.clone();
        if let Some((lvl, spin)) = cru_field::frozen() { (st.lvl, st.spin, st.t) = (lvl, spin, 0.); }
        st
    }
}

/// Cru's field on the kid screen: the contour rings in its colours and the disc, no cells.
struct KidField(Entity<KidMove>);
impl Render for KidField {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("kid-field");
        let m = self.0.read(cx);
        let (cols, st) = (colors(&m.inp.phase), m.shown());
        div().relative().size_full()
            .child(canvas(|_, _, _| {}, move |b, _, window, _| contours(b, &st, cols, window)).absolute().inset_0())
            .child(div().absolute().inset_0().flex().items_center().justify_center().child(cru_field::disc(None)))
    }
}

/// The contour rings (cru_field.rs `paint`, drawField): circles at level 0, bent by the level, turning while she thinks.
fn contours(b: Bounds<Pixels>, st: &FieldState, (ca, cb): (Hsla, Hsla), window: &mut Window) {
    let (w0, h0) = (f32::from(b.size.width), f32::from(b.size.height));
    if w0 < 40. || h0 < 40. { return; }
    let c = b.center();
    let (gap, n) = (cru_field::ring_gap(w0, h0), cru_field::contour_count(h0));
    for k in 0..n {
        let fr = k as f32 / (n - 1) as f32;
        let (base, amp) = (cru_field::DISC_R + 6. + k as f32 * gap, st.lvl * (3. + fr * fr * 22.));
        let pts: Vec<Point<Pixels>> = (0..=96).map(|s| {
            let an = s as f32 / 96. * std::f32::consts::TAU;
            let sh = if amp < 0.05 { 0. } else { 0.55 * (an * 3. + st.t * 0.9 + fr * 1.2 + st.spin).sin() + 0.3 * (an * 5. - st.t * 0.7 + fr * 2.1 - st.spin).sin() + 0.15 * (an * 2. + st.t * 1.1).sin() };
            let r = base + amp * sh;
            point(c.x + px(an.sin() * r), c.y - px(an.cos() * r))
        }).collect();
        let mut pb = PathBuilder::stroke(px(1.));
        pb.add_polygon(&pts, true);
        if let Ok(p) = pb.build() { window.paint_path(p, mix(ca, cb, fr).opacity(0.55 - 0.43 * fr)); }
    }
}

/// The big mic: its round face in the state's two colours, and two soft rings that follow the level.
struct KidMic { mv: Entity<KidMove>, size: Pixels, drawn: Option<(Shown, FieldState, Pixels)> }

/// The rings: 6 and 12 out, at 12% and 7%, up to 18% and 32% larger with the level (.crv-mic__r1, __r2; micRings).
const MIC_RINGS: [(Pixels, f32, f32); 2] = [(T::CRV_MIC_R2, 0.32, 0.07), (T::CRV_MIC_R1, 0.18, 0.12)];
/// The room the mic's leaf takes, its widest ring included.
fn mic_room(size: Pixels) -> Pixels { (size + T::CRV_MIC_R2 * 2.) * (1. + MIC_RINGS[0].1) }

impl Render for KidMic {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("kid-mic");
        let (inp, st) = { let m = self.mv.read(cx); (m.inp.clone(), m.shown()) };
        self.drawn = Some((inp.clone(), st.clone(), self.size));
        let m = self.size;
        let l = if inp.phase == "listen" || inp.phase == "speak" { st.lvl } else { 0. };
        let cols = colors(&inp.phase);
        let tip = if inp.phase == "speak" { "Stop talking" } else if inp.phase == "ended" && !inp.muted { "Wake Cru" } else { "Talk" };
        let ring = |(out, k, a): (Pixels, f32, f32)| {
            let s = (m + out * 2.) * if l > 0.004 { 1. + l * k } else { 1. };
            div().absolute().left((m - s) / 2.).top((m - s) / 2.).size(s).rounded_full().bg(cols.0.opacity(a))
        };
        // Muted, the web's is grey (grayscale(1)) at .35.
        let face = if inp.muted { let g = |c: Hsla| Hsla { s: 0., ..c }; (g(cols.0), g(cols.1)) } else { cols };
        let mic = div().id("kid-mic").relative().flex_none().size(m).cursor_pointer()
            .when(inp.muted, |d| d.opacity(T::KID_MIC_OFF)).when(inp.off, |d| d.opacity(T::O_OFF))
            // (The rings lie on the face, as the web's do.)
            .child(img(mic_face(face)).absolute().inset_0().size(m)).children(MIC_RINGS.map(ring))
            .child(div().absolute().inset_0().flex().items_center().justify_center().text_color(T::white()).child(w::icon(IconName::Mic, T::KID_MIC_IC)))
            .child(w::find::label_mark(tip)).tooltip(w::tooltip(tip))
            .on_click(|_, _, cx| { cx.stop_propagation(); cru::mic() });
        div().size_full().flex().items_center().justify_center().child(mic)
    }
}

// ─── Pictures ───

thread_local! { static PICS: RefCell<Vec<(String, Arc<Image>)>> = const { RefCell::new(Vec::new()) }; }
/// An SVG as a picture, made once.
fn picture(svg: String) -> Arc<Image> {
    PICS.with(|p| {
        let mut p = p.borrow_mut();
        if let Some((_, i)) = p.iter().find(|(s, _)| *s == svg) { return i.clone(); }
        let i = Arc::new(Image::from_bytes(ImageFormat::Svg, svg.clone().into_bytes()));
        p.push((svg, i.clone()));
        i
    })
}

/// The mic's face (.crv-mic): a light from the top left, `a` under a fifth of white, to `b` at 72% of the way across.
fn mic_face((a, b): (Hsla, Hsla)) -> Arc<Image> {
    let hi = mix(T::white(), a, 0.78);
    picture(format!("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"340\" height=\"340\" viewBox=\"0 0 100 100\"><defs><radialGradient id=\"g\" gradientUnits=\"userSpaceOnUse\" cx=\"34\" cy=\"28\" r=\"97.7\"><stop offset=\"0\" stop-color=\"{}\"/><stop offset=\".72\" stop-color=\"{}\"/></radialGradient></defs><circle cx=\"50\" cy=\"50\" r=\"50\" fill=\"url(#g)\"/></svg>", hex(hi), hex(b)))
}

/// The break's face (kidPaused): asleep and smiling. Still.
fn break_face() -> Arc<Image> {
    let ink = hex(T::kid_talk_text());
    picture(format!("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"320\" height=\"240\" viewBox=\"0 0 160 120\"><circle cx=\"80\" cy=\"60\" r=\"36\" fill=\"{}\"/><path d=\"M66 56q4-4 8 0M86 56q4-4 8 0M68 70q12 8 24 0\" stroke=\"{ink}\" stroke-width=\"3\" fill=\"none\" stroke-linecap=\"round\"/></svg>", hex(T::kid_listen())))
}

/// The ground (.crv.kid's background): the sky to the sun, and four soft circles.
fn ground(vp: Size<Pixels>) -> Div {
    // Where each stands (a share of the window) and how large it is (a share of the way to its farthest corner).
    const AT: [(f32, f32, f32); 4] = [(0.10, 0.16, 0.08), (0.90, 0.22, 0.06), (0.82, 0.88, 0.07), (0.16, 0.86, 0.055)];
    let (vw, vh) = (f32::from(vp.width), f32::from(vp.height));
    let sun = T::kid_sun();
    div().absolute().inset_0().overflow_hidden()
        .child(div().absolute().inset_0().bg(linear_gradient(175., linear_color_stop(T::kid_sky(), 0.), linear_color_stop(T::kid_sky_2(), 0.45))))
        .child(div().absolute().inset_0().bg(linear_gradient(175., linear_color_stop(sun.opacity(0.), 0.45), linear_color_stop(sun, 1.))))
        .children(AT.iter().zip(T::kid_spots()).map(|(&(x, y, r), c)| {
            let far = ((vw * x.max(1. - x)).powi(2) + (vh * y.max(1. - y)).powi(2)).sqrt();
            // Its edge fades over half a percent of that way (the blur is the bell's width, two and a half to a fade).
            let (r, soft) = (far * (r + 0.0025), far * 0.002);
            div().absolute().left(px(vw * x - r)).top(px(vh * y - r)).size(px(2. * r)).rounded_full()
                .shadow(vec![BoxShadow { color: c, offset: point(px(0.), px(0.)), blur_radius: px(soft), spread_radius: px(0.), inset: false }])
        }))
}

// ─── What the screen keeps ───

/// The leaves, the PIN pad and the keys' watch: made with the kid screen, gone with it.
struct Parts { mv: Entity<KidMove>, field: Entity<KidField>, mic: Entity<KidMic>, pad: Entity<w::PinPad>,
    /// The screen's own focus (everything on it is under it): the keys come back to it.
    home: Option<FocusHandle>,
    /// How many of the child's words waited last, and "Wait for me!" until then.
    pending: usize, wait: Option<Instant>, _subs: Vec<Subscription> }
impl Global for Parts {}

fn ready(cx: &mut App) {
    if cx.has_global::<Parts>() { return; }
    let mv = cx.new(|_| KidMove { inp: Shown::default(), st: FieldState::default(), last: None, due: false });
    let field = cx.new(|cx| { cx.observe(&mv, |_, m, cx| if m.read(cx).inp.field { cx.notify(); }).detach(); KidField(mv.clone()) });
    let mic = cx.new(|cx| {
        // A step that changes nothing of the mic's (she thinks: only the field turns) draws nothing here.
        cx.observe(&mv, |k: &mut KidMic, m, cx| {
            let now = { let m = m.read(cx); (m.inp.clone(), m.shown()) };
            if k.drawn.as_ref().is_none_or(|(i, s, _)| *i != now.0 || ((now.0.phase == "listen" || now.0.phase == "speak") && s.lvl != now.1.lvl)) { cx.notify(); }
        }).detach();
        KidMic { mv: mv.clone(), size: px(0.), drawn: None }
    });
    let pad = cx.new(|cx| w::PinPad::new(w::PinLook::Kid, cx));
    let said = cx.subscribe(&pad, |pad, ev: &w::PinEvent, cx| { let n = pad.read(cx).len(); cru_kid::pad_event(ev, n); });
    let keys = cx.intercept_keystrokes(|ev, window, cx| {
        if !cru_kid::on() || !cru::with(|c| c.open) { return; }
        let Some((pad, home)) = cx.try_global::<Parts>().and_then(|p| Some((p.pad.clone(), p.home.clone()?))) else { return };
        let pin = cru_kid::pin_shown();
        // The pad has them: it takes its own and swallows the rest.
        if pin && pad.read(cx).focus_handle(cx).is_focused(window) { return; }
        if !pin && !cru_kid::with(|k| k.paused) && ev.keystroke.key != "tab" && home.contains_focused(window, cx) { if !crate::pclock::hers(&ev.keystroke) { cx.stop_propagation(); } return; }
        cx.stop_propagation();
        if pin { pad.update(cx, |p, cx| { p.take_keys(window, cx); p.stroke(&ev.keystroke, cx); }); } else if !home.contains_focused(window, cx) { window.focus(&home, cx); }
    });
    cx.set_global(Parts { mv, field, mic, pad, home: None, pending: 0, wait: None, _subs: vec![said, keys] });
}

/// The grown-ups' PIN pad.
pub fn pad(cx: &mut App) -> Entity<w::PinPad> { ready(cx); cx.global::<Parts>().pad.clone() }

/// The keys come back to the kid screen (the pad closed, a break began).
pub fn keys_back(window: &mut Window, cx: &mut App) {
    if !cru_kid::on() { return; }
    if let Some(home) = cx.try_global::<Parts>().and_then(|p| p.home.clone()) { window.focus(&home, cx); }
}

/// Kid mode is over: the leaves, the pad and the keys' watch go.
pub fn let_go(cx: &mut App) { if !cru_kid::on() && cx.has_global::<Parts>() { cx.remove_global::<Parts>(); } }

/// The child spoke while Cru talks: "Wait for me!" from now (kidWait), and once more drawn when it is over.
fn waiting(pending: usize, phase: &str, cx: &mut Context<CruScreen>) -> bool {
    let p = cx.global_mut::<Parts>();
    if pending > p.pending && phase == "speak" {
        p.wait = Some(Instant::now() + WAIT);
        cx.spawn(async move |this, cx| { cx.background_executor().timer(WAIT).await; let _ = this.update(cx, |_, cx| cx.notify()); }).detach();
    }
    let p = cx.global_mut::<Parts>();
    p.pending = pending;
    phase == "speak" && p.wait.is_some_and(|t| t > Instant::now())
}

/// What cru_ui.rs still keeps for this screen as it was (its frames, its liquid mic): nothing here takes them any
/// more, and they go with their fields there.
#[allow(dead_code)]
fn of_before(s: &mut CruScreen, window: &mut Window, cx: &mut Context<CruScreen>) -> (Instant, bool) { s.liquid = Default::default(); s.next_frame(window, cx); (s.start, s.level > 0.) }

// ─── The screen ───

/// Cru thinking: three dots that rise and fall together, once a second (.crv-reply.think::after, crv-kdots).
fn dots(moves: bool, line: Pixels) -> AnyElement {
    let row = || div().flex().gap(T::KID_DOTS_GAP).h(T::KID_DOTS_H).items_center().justify_center().children((0..3).map(|_| div().flex_none().size(T::KID_DOT).rounded_full().bg(T::kid_lock())));
    let row = if moves {
        row().with_animation("kid-dots", Animation::new(Duration::from_secs(1)).repeat().with_max_fps(T::ANIM_FPS),
            |d, t| { let k = (1. - (std::f32::consts::TAU * t).cos()) / 2.; d.opacity(0.35 + 0.65 * k).relative().top(px(-T::KID_DOTS_RISE * k)) }).into_any_element()
    } else { row().into_any_element() };
    div().id("kid-dots").flex().items_center().justify_center().w(T::KID_DOTS_W).h(line).child(row).into_any_element()
}

/// A flat drop under a box (0 `y` 0).
fn drop(y: Pixels, color: Hsla) -> BoxShadow { BoxShadow { color, offset: point(px(0.), y), blur_radius: px(0.), spread_radius: px(0.), inset: false } }

/// The kid screen's family: Comic Sans, else Chalkboard, else the app's own (the first the PC has, looked for
/// once; a family it lacks would come out in whichever face the system gives, and thin).
fn family(cx: &App) -> SharedString {
    static FAMILY: std::sync::OnceLock<SharedString> = std::sync::OnceLock::new();
    FAMILY.get_or_init(|| {
        let has = cx.text_system().all_font_names();
        [T::KID_FONT, "Chalkboard SE"].into_iter().find(|f| has.iter().any(|n| n.eq_ignore_ascii_case(f))).unwrap_or(T::SANS).into()
    }).clone()
}
fn face(cx: &App) -> Font { Font { family: family(cx), features: Default::default(), fallbacks: Some(FontFallbacks::from_fonts(vec![T::SANS.into()])), weight: T::W_BOLD, style: FontStyle::Normal } }

/// The grown-ups' lock (.crv-lock): calm until it is pointed at. Over a break too: the PIN is the grown-ups' way out.
// (Its own, not w::icon_button: the kid screen's palette and an opacity hover, .crv-lock.)
fn lock() -> Stateful<Div> {
    div().id("kid-lock").flex().flex_none().items_center().justify_center().size(T::H_SM).rounded(T::R_CTL).cursor_pointer()
        .text_color(T::kid_lock()).opacity(T::KID_LOCK_O).hover(|s| s.opacity(T::KID_LOCK_O_HOVER))
        .child(w::icon(IconName::Lock, T::IC_TAB)).child(w::find::label_mark("Grown-ups")).tooltip(w::tooltip("Grown-ups"))
        .on_click(|_, _, cx| { cx.stop_propagation(); cru_kid::pin_open() })
}

/// The kid screen, drawn by Cru's screen while kid mode is on.
pub fn view(this: &mut CruScreen, window: &mut Window, cx: &mut Context<CruScreen>) -> AnyElement {
    crundi_core::driver::rendered("kid-screen");
    ready(cx);
    // Cru's screen's own PIN box is not this screen's any more: the pad keeps the digits and the keys.
    this.pin_in = None;
    let c = this.copy.clone();
    let Kid { paused, muted, pin, .. } = c.kid.clone().unwrap_or_default();
    let (phase, kb, un) = (c.phase.clone(), c.keyboard, !c.unavailable.is_empty());
    let screen = this.screen_panel(false, true, false, window, cx);
    let has_screen = screen.is_some();
    let vp = window.viewport_size();
    let vmin = f32::from(vp.width.min(vp.height));
    let wait = waiting(c.pending_len, &phase, cx);

    // The leaves are told what they show, after this picture (it tells them only of a change).
    let shown = Shown { phase: phase.clone(), muted, off: un, live: !paused && !pin && !un, field: !has_screen };
    let mic_size = clamp(T::KID_MIC_SIZE, vmin);
    let (mv, field, mic, pad) = { let p = cx.global_mut::<Parts>(); p.home = Some(this.focus.clone()); (p.mv.clone(), p.field.clone(), p.mic.clone(), p.pad.clone()) };
    let (moved, sized) = (mv.read(cx).inp != shown, mic.read(cx).size != mic_size);
    if moved || sized {
        let mic = mic.clone();
        cx.defer(move |cx| {
            if sized { mic.update(cx, |m, cx| { m.size = mic_size; cx.notify(); }); }
            mv.update(cx, |m, cx| m.set(shown, cx));
        });
    } else if !mv.read(cx).due { cx.defer(move |cx| mv.update(cx, |m, cx| m.wake(cx))); }

    let head = div().flex().flex_none().items_center().gap(T::S_2).px(T::KID_HEAD_X).pt(T::KID_HEAD_Y)
        .child(div().id("kid-mark").child(w::brand_head(T::KID_MARK)))
        .child(div().text_size(T::KID_NAME).line_height(relative(1.)).child("Cru"))
        .child(div().flex_1())
        .when(!paused, |d| d.child(lock()));

    // The words, in the middle: what the child says (while she thinks, only what was added), her answer or the dots, what to know.
    let mut words = div().flex().flex_none().flex_col().items_center().w_full().max_w(T::KID_WORDS_W.min(vp.width * T::KID_WORDS_VW)).mx_auto().px(T::S_6).pt(T::S_1).pb(T::KID_HEAD_Y).text_center();
    let heard = match phase.as_str() { "speak" => String::new(), "think" => cru::with(|c| c.pending.clone()), _ if c.interim.is_empty() => c.heard.clone(), _ => c.interim.clone() };
    if !heard.is_empty() {
        let (x, y) = T::KID_HEARD_PAD;
        words = words.child(div().id("kid-heard").max_w_full().px(x).py(y).rounded(T::KID_HEARD_R).bg(T::kid_heard_bg()).text_color(T::kid_heard())
            .shadow(vec![drop(T::KID_HEARD_DROP, T::kid_heard_drop())]).text_size(clamp(T::KID_HEARD_TX, vmin)).line_height(relative(T::LH_KID)).child(heard));
    }
    else { words = words.child(div().flex_none().h(T::KID_HEARD_LINE)); }
    let think = phase == "think";
    if think || !c.reply.is_empty() {
        let (x, y) = T::KID_REPLY_PAD;
        let size = clamp(T::KID_REPLY_TX, vmin);
        let tail = canvas(|_, _, _| {}, |b, _, window, _| {
            let mut p = PathBuilder::fill();
            p.add_polygon(&[b.origin, b.top_right(), point(b.center().x, b.bottom())], true);
            if let Ok(p) = p.build() { window.paint_path(p, T::white()); }
        }).absolute().bottom(-T::KID_TAIL).left(relative(0.5)).ml(-T::KID_TAIL).w(T::KID_TAIL * 2.).h(T::KID_TAIL);
        words = words.child(div().id("kid-reply").relative().max_w_full().mt(T::GAP_6).px(x).py(y).rounded(T::KID_REPLY_R).bg(T::white()).text_color(T::kid_text())
            .shadow(vec![BoxShadow { color: T::kid_reply_shadow(), offset: point(px(0.), T::KID_REPLY_Y), blur_radius: T::KID_REPLY_BLUR, spread_radius: px(0.), inset: false }, drop(T::KID_REPLY_DROP, T::kid_reply_drop())])
            .text_size(size).line_height(relative(T::LH_KID))
            .when(wait, |d| d.child(div().mb(T::S_1).text_size(size * T::KID_WAIT_EM).text_color(T::kid_wait()).child("Wait for me!")))
            .child(if think { dots(!paused && !pin && !crate::ctx::hidden() && !cx.reduce_motion(), size * T::LH_KID) } else { div().child(c.reply.clone()).into_any_element() })
            .when(!think, |d| d.child(tail)));
    }
    let note = if un { c.unavailable.clone() } else { c.notice.clone() };
    if !note.is_empty() {
        words = words.child(div().id("kid-note").mt(T::S_3).max_w_full().text_size(T::KID_NOTE_TX).line_height(relative(1.4)).text_color(T::kid_note()).child(note));
    }

    // The keyboard and the microphone's own button: white and round, the icon in the kid's indigo, a flat drop.
    let side = |id: &'static str, icon: IconName, on: Option<(Hsla, Hsla)>, tip: &'static str| {
        let (bg, fg) = on.unwrap_or((T::white(), T::kid_button()));
        w::round_solid(id, icon, T::KID_BTN, T::KID_BTN_ICON, bg, fg, Some(drop(T::KID_BTN_DROP, T::kid_btn_shadow()))).child(w::find::label_mark(tip)).tooltip(w::tooltip(tip))
    };
    let kbb = side("kid-kb", IconName::Keyboard, kb.then(|| (T::kid_button(), T::white())), if kb { "Back to voice" } else { "Type to Cru" })
        .on_click(cx.listener(move |this, _, window, cx| { cru::kid_keyboard(!kb); if !kb { this.focus_box(window, cx); } else { window.focus(&this.focus, cx); } }));
    let bottom = div().relative().flex().flex_none().items_center().px(T::S_6).pt(T::GAP_6).pb(T::S_5);
    let bottom = if kb {
        let send = w::round_solid("kid-send", IconName::Send, T::KID_SEND, T::KID_BTN_ICON, T::kid_button(), T::white(), None).child(w::find::label_mark("Send")).tooltip(w::tooltip("Send"))
            .on_click(cx.listener(|this, _, window, cx| {
                let Some(input) = this.input.clone() else { return };
                let t = input.read(cx).value().to_string();
                input.update(cx, |s, cx| s.set_value("", window, cx));
                cru::utter(&t, true);
                this.focus_box(window, cx);
            }));
        let words = this.input.as_ref().map(|i| {
            let fh = i.read(cx).focus_handle(cx);
            w::text_box(&fh, w::message_box(i, 1.).appearance(false).bg(transparent_black()).border_0().rounded_none().text_color(T::kid_text()).text_size(T::KID_TYPE_TEXT)
                .font_weight(T::W_BOLD).font_family(family(cx)).on_paste(paste_files), window, cx)
        });
        bottom.gap(T::S_3).child(kbb).child(div().id("kid-type").flex().flex_1().min_w_0().items_center().gap(T::S_2).pl(T::S_2).pr(T::S_2).py(T::S_2)
            .rounded(T::KID_TYPE_R).bg(T::white()).border_3().border_color(T::kid_type_border()).child(div().flex_1().min_w_0().children(words)).child(send))
    } else {
        let mute = side("kid-mute", if muted { IconName::MicOff } else { IconName::Mic }, muted.then(|| (T::kid_mute_on(), T::kid_mute_on_fg())), if muted { "Turn the microphone back on" } else { "Mute the microphone" })
            .on_click(|_, _, _| cru_kid::mute());
        let room = mic_room(mic_size);
        bottom.justify_between().child(kbb)
            .child(div().relative().flex_none().size(mic_size).child(div().absolute().left((mic_size - room) / 2.).top((mic_size - room) / 2.).size(room)
                .child(mic.cached(StyleRefinement::default().size_full()))))
            .child(mute)
    };

    // The middle: Cru's live screen (a game, a page, a video with "Talk to Cru" over it), or her field.
    let middle = match screen {
        Some(s) => div().relative().flex().flex_col().flex_1().min_h_0().px(vp.width * T::KID_SCR_VW).child(s)
            .when(c.video, |d| d.child(div().absolute().left_0().right_0().bottom(T::KID_TALK_BOTTOM).flex().justify_center()
                .child(w::kid_pill("kid-talk", "Talk to Cru").on_click(|_, _, cx| { cx.stop_propagation(); crate::cru_screen::talk_over_video(); })))),
        None => div().flex_1().min_h_0().child(field.cached(StyleRefinement::default().size_full())),
    };

    let mut root = div().id("kid-screen").absolute().inset_0().occlude().flex().flex_col().font(face(cx)).text_color(T::kid_text())
        .track_focus(&this.focus)
        .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
        .child(ground(vp))
        .child(div().relative().flex().flex_col().size_full().child(head).child(middle).child(words).child(bottom));
    if paused {
        // The break: nothing under it can be pressed; the grown-ups' lock stays, over it.
        root = root.child(div().id("kid-break").absolute().inset_0().occlude().flex().flex_col().items_center().justify_center().gap(T::S_3).bg(T::kid_break())
            .text_color(T::kid_break_text()).text_size(T::KID_BREAK_TX).line_height(relative(T::LH))
            .child(img(break_face()).w(T::KID_FACE.0).h(T::KID_FACE.1)).child("Break time! See you soon.")
            .child(div().absolute().right(T::KID_HEAD_X).top(T::KID_HEAD_Y + (T::KID_MARK - T::H_SM) / 2.).child(lock())));
    }
    if pin {
        // Over the kid screen; a press beside the pad closes it, Esc does nothing.
        root = root.child(div().id("kid-pin").absolute().inset_0().occlude().flex().items_center().justify_center().bg(T::kid_pin_scrim()).font_family(T::SANS).font_weight(T::W_400)
            .on_click(|_, _, _| cru_kid::pin_close())
            .child(div().id("kid-pin-box").flex().flex_col().gap(T::S_3).items_center().on_click(|_, _, cx| cx.stop_propagation())
                .child(div().text_size(T::TX_TITLE).line_height(relative(T::LH)).text_color(T::t2()).child("Grown-ups: enter the PIN to leave kid mode"))
                .child(pad)));
    }
    root.into_any_element()
}
