//! `draw`: a pad to draw on, by mouse or pen. Its strokes are lines, kept as
//! parts of the pad, so another width shows them again. Those there are and
//! the one under the pen are views of their own: a move draws only that one.
//! A moment after the last stroke the drawing is made as a PNG, twice the
//! pad's size on its ground, and handed to the host.
//!
//! One rule holds the pad and its key together: the pad shows what the key
//! holds. A drawing kept before lies under the strokes; one of its own is
//! its strokes, which can still be undone; another value empties it.

use super::{keep_late, kept, kept_of, ref_of};
use crate::draw::{arc, paint, polygon, to_svg, Mark, Op, Pen};
use crate::eval::s;
use crate::host::{Done, Host, Upload};
use crate::inputs::{segments, swatch, FieldM, How};
use crate::keys::Group;
use crate::leaf::Leaf;
use crate::sizes::{PAD_MOST, SWATCH};
use crundi_core::driver::rendered;
use crundi_theme::{Ico, T};
use crundi_widgets::{Ctl, Kind};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::Value;
use std::cell::Cell;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

/// How long after the last stroke it is kept.
const AFTER: Duration = Duration::from_millis(1200);
const PENS: [(f32, &str); 2] = [(2., "Thin"), (4., "Thick")];
const INKS: [&str; 9] = ["t1", "series-1", "series-2", "series-3", "series-4", "series-5", "series-6", "series-7", "series-8"];
const NAME: &str = "drawing.png";
const PNG: &str = "image/png";

/// A line, its points as parts of the pad (0 to 1).
#[derive(Clone, Debug, PartialEq)]
pub struct Stroke { w: f32, ink: usize, pts: Vec<(f32, f32)> }

fn marks(all: &[Stroke], w: f32, h: f32) -> Vec<Mark> {
    all.iter().map(|s| {
        let color = crate::chart::spark::colour(INKS[s.ink]);
        let pts: Vec<(f32, f32)> = s.pts.iter().map(|p| (p.0 * w, p.1 * h)).collect();
        if let [(x, y)] = pts[..] {
            let mut ops = vec![Op::M(x + s.w / 2., y)];
            ops.extend(arc(x, y, s.w / 2., s.w / 2., 0., 0., std::f32::consts::TAU));
            ops.push(Op::Z);
            return Mark::shape(ops, color);
        }
        Mark::Path { ops: polygon(&pts, false), fill: None, holes: false, pen: Some(Pen { round: true, ..Pen::new(color, s.w) }) }
    }).collect()
}

/// Strokes, drawn when they change. `on`: where the part and its pad stand,
/// for the one under the pen, which lies over the part (`Leaf::over`).
pub struct Ink { all: Vec<Stroke>, on: Option<(Rc<Cell<Bounds<Pixels>>>, Rc<Cell<Bounds<Pixels>>>)> }
impl Render for Ink {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        rendered(if self.on.is_some() { "nw:stroke" } else { "nw:ink" });
        let all = self.all.clone();
        let ink = canvas(|_, _, _| {}, move |b, _, window, cx| paint(&marks(&all, b.size.width.into(), b.size.height.into()), b.origin, window, cx)).size_full();
        match &self.on {
            None => div().size_full().child(ink),
            Some(_) if self.all.is_empty() => div().size_full(),
            Some((part, pad)) => {
                let (part, pad) = (part.get(), pad.get());
                div().size_full().child(div().absolute().left(pad.left() - part.left()).top(pad.top() - part.top()).w(pad.size.width).h(pad.size.height).overflow_hidden().child(ink))
            }
        }
    }
}

pub struct Pad {
    pen: usize,
    ink: usize,
    kept: Entity<Ink>,
    live: Entity<Ink>,
    /// The pen is down.
    down: Rc<Cell<bool>>,
    /// Where it stands, and its size as last drawn.
    at: Rc<Cell<Bounds<Pixels>>>,
    size: (f32, f32),
    /// The drawing under the strokes, and it as read. `lost`: it cannot be.
    base: Option<String>,
    picture: Option<Arc<RenderImage>>,
    lost: bool,
    /// What its key holds, as the pad knows it.
    holds: Option<String>,
    /// Its strokes are not in what was made of them last.
    unsaved: bool,
    /// Which picture of it is being made now, and how many were; `due`: as
    /// soon as the drawing under it is read.
    making: Option<u64>,
    count: u64,
    due: bool,
    timer: Option<Task<()>>,
    pens: Group,
    inks: Group,
}

impl Pad {
    /// `part`: where the leaf stands.
    pub fn new(m: &FieldM, part: Rc<Cell<Bounds<Pixels>>>, cx: &mut App) -> Pad {
        let at = Rc::<Cell<Bounds<Pixels>>>::default();
        let holds = held(&m.value);
        Pad {
            pen: 0, ink: 0, kept: cx.new(|_| Ink { all: vec![], on: None }), live: { let at = at.clone(); cx.new(|_| Ink { all: vec![], on: Some((part, at)) }) }, down: Rc::default(), at, size: (0., 0.),
            base: holds.clone(), picture: None, lost: false, holds, unsaved: false, making: None, count: 0, due: false, timer: None, pens: Group::default(), inks: Group::default(),
        }
    }
    pub fn live(&self) -> AnyView { self.live.clone().into() }
    /// Something drawn is not with the host yet.
    pub fn moves(&self) -> bool { self.down.get() || self.unsaved || self.making.is_some() || self.due }
    fn now_holds(&mut self, r: Option<String>) { self.holds = r; }
    /// Nothing drawn on it, `r` under it.
    fn show(&mut self, r: Option<String>, cx: &mut App) {
        for i in [&self.kept, &self.live] { i.update(cx, |i, cx| if !i.all.is_empty() { i.all.clear(); cx.notify(); }); }
        self.down.set(false);
        (self.base, self.holds, self.picture, self.lost) = (r.clone(), r, None, false);
        (self.unsaved, self.due, self.timer, self.making) = (false, false, None, None);
    }
    /// Its picture as a file of its own, to be made off the frame. None: there is nothing on it.
    fn make(&self, m: &FieldM, cx: &App) -> Option<impl FnOnce() -> Option<Vec<u8>> + Send + 'static> {
        let mut all = self.kept.read(cx).all.clone();
        all.extend(self.live.read(cx).all.iter().cloned());
        let (w, h) = self.size;
        if (all.is_empty() && self.base.is_none()) || w < 1. { return None; }
        // The strokes alone where a drawing lies under them.
        let under = self.picture.clone();
        let ground = ground(m);
        let svg = to_svg(&marks(&all, w, h), w, h, if under.is_some() { transparent_black() } else { ground });
        let drawer = cx.svg_renderer();
        Some(move || compose(&drawer, &svg, under, ground))
    }
}

fn held(v: &Value) -> Option<String> { kept_of(v).first().map(|f| ref_of(f).to_string()) }
fn ground(m: &FieldM) -> Hsla { if s(&m.p, "background") == Some("bg2") { T::bg2() } else { T::bg0() } }
/// "4:3" as height over width; 4:3 without one.
fn ratio(m: &FieldM) -> f32 {
    let part = |t: &str| t.parse::<f32>().ok().filter(|x| x.is_finite() && *x > 0. && t.starts_with(|c: char| c.is_ascii_digit()));
    s(&m.p, "ratio").and_then(|r| r.split_once(':')).and_then(|(a, b)| Some(part(b)? / part(a)?)).unwrap_or(0.75).clamp(0.05, 20.)
}

/// The strokes over the drawing before them, over the ground, as a PNG.
fn compose(r: &SvgRenderer, svg: &str, under: Option<Arc<RenderImage>>, ground: Hsla) -> Option<Vec<u8>> {
    let Some(under) = under else { return crate::download::png(r, svg) };
    // GPUI keeps blue first, and a colour apart from how much of it there is.
    let read = |i: &RenderImage| {
        let size = i.size(0);
        let mut px = i.as_bytes(0)?.to_vec();
        px.as_chunks_mut::<4>().0.iter_mut().for_each(|p| p.swap(0, 2));
        image::RgbaImage::from_raw(size.width.0 as u32, size.height.0 as u32, px)
    };
    let top = read(&*r.render_single_frame(svg.as_bytes(), 1.).ok()?)?;
    let (w, h) = top.dimensions();
    let g = Rgba::from(ground);
    let b = |x: f32| (x * 255.).round() as u8;
    let mut out = image::RgbaImage::from_pixel(w, h, image::Rgba([b(g.r), b(g.g), b(g.b), 255]));
    let under = read(&under)?;
    let under = if under.dimensions() == (w, h) { under } else { image::imageops::resize(&under, w, h, image::imageops::FilterType::Triangle) };
    image::imageops::overlay(&mut out, &under, 0, 0);
    image::imageops::overlay(&mut out, &top, 0, 0);
    let mut file = std::io::Cursor::new(vec![]);
    out.write_to(&mut file, image::ImageFormat::Png).ok()?;
    Some(file.into_inner())
}

/// Hand a drawing over whose field is gone.
fn give_late(host: Rc<dyn Host>, path: String, bytes: Vec<u8>, cx: &mut App) {
    let size = bytes.len();
    let to = host.clone();
    let done: Done = Box::new(move |out, cx| cx.defer(move |cx| match kept(out, NAME, PNG, size) { Ok(f) => keep_late(&to, &path, false, f, cx), Err(e) => log::warn!("{NAME} not kept: {e}") }));
    host.upload(Upload { name: NAME.into(), mime: PNG.into(), bytes: Rc::new(bytes), progress: Box::new(|_, _| {}), done }, cx);
}

impl Leaf {
    fn pad(&mut self) -> Option<&mut Pad> { self.cap()?.pad.as_mut() }

    // ─── What the person does ───

    fn pen_down(&mut self, p: (f32, f32), cx: &mut Context<Self>) {
        let Some(d) = self.pad() else { return };
        (d.timer, d.due) = (None, false);
        d.down.set(true);
        let s = Stroke { w: PENS[d.pen].0, ink: d.ink, pts: vec![p] };
        d.live.update(cx, |i, cx| { i.all = vec![s]; cx.notify(); });
        // What was said of it before is over.
        let Some(f) = self.field.as_mut() else { return };
        let mut said = f.error.is_some() || !f.status.is_empty();
        if let Some(c) = f.cap.as_mut() { said |= !c.refused.is_empty(); c.refused.clear(); }
        (f.error, f.status) = (None, "");
        if said { self.changed(cx); }
    }
    fn pen_on(&mut self, p: (f32, f32), cx: &mut Context<Self>) {
        let Some(d) = self.pad().filter(|d| d.down.get()) else { return };
        let (w, h) = d.size;
        d.live.update(cx, |i, cx| {
            let Some(s) = i.all.last_mut() else { return };
            // Less than half a pixel is the same place.
            if s.pts.last().is_some_and(|l| (l.0 - p.0).abs() * w < 0.5 && (l.1 - p.1).abs() * h < 0.5) { return; }
            s.pts.push(p);
            cx.notify();
        });
    }
    fn pen_up(&mut self, cx: &mut Context<Self>) {
        let Some(d) = self.pad().filter(|d| d.down.get()) else { return };
        d.down.set(false);
        let s = d.live.update(cx, |i, cx| { cx.notify(); std::mem::take(&mut i.all) });
        d.kept.update(cx, |i, cx| { i.all.extend(s); cx.notify(); });
        self.drawn_on(cx);
    }
    /// Its strokes are others: kept in a moment.
    fn drawn_on(&mut self, cx: &mut Context<Self>) {
        let timer = cx.spawn(async move |me, cx| { cx.background_executor().timer(AFTER).await; me.update(cx, |me, cx| me.keep_drawing(cx)).ok(); });
        if let Some(d) = self.pad() { (d.unsaved, d.timer) = (true, Some(timer)); }
    }
    fn undo(&mut self, cx: &mut Context<Self>) {
        let Some(d) = self.pad().filter(|d| !d.down.get()) else { return };
        if d.kept.update(cx, |i, cx| { let s = i.all.pop(); if s.is_some() { cx.notify(); } s }).is_some() { self.drawn_on(cx); }
    }
    /// Nothing on it, and nothing in its key.
    fn wipe(&mut self, cx: &mut Context<Self>) {
        self.stop_all(cx);
        let Some(c) = self.cap() else { return };
        c.refused.clear();
        if let Some(d) = c.pad.as_mut() { d.show(None, cx); }
        if self.field.as_ref().is_some_and(|f| !f.value.is_null()) { self.changes(Value::Null, How::Now, cx) } else { self.changed(cx) }
        self.all_there(cx);
    }

    // ─── Keeping it ───

    /// Make its picture and hand it over, now.
    pub(super) fn keep_drawing(&mut self, cx: &mut Context<Self>) {
        let Some(m) = self.meta() else { return };
        let Some(d) = self.pad().filter(|d| d.unsaved && !d.down.get()) else { return };
        d.timer = None;
        // Not over a drawing that is still to be read: it would be lost.
        if d.base.is_some() && d.picture.is_none() && !d.lost { d.due = true; return cx.notify(); }
        (d.unsaved, d.due) = (false, false);
        let Some(make) = d.make(&m, cx) else {
            // All of it was undone.
            d.now_holds(None);
            self.stop_all(cx);
            if self.field.as_ref().is_some_and(|f| !f.value.is_null()) { self.changes(Value::Null, How::Now, cx); }
            return self.all_there(cx);
        };
        d.count += 1;
        let mine = d.count;
        d.making = Some(mine);
        let (host, late) = (self.host(), m.path.clone().filter(|p| self.env.form.is_none() && p.starts_with("store.")));
        let made = cx.background_spawn(async move { make() });
        cx.spawn(async move |me, cx| {
            let made = made.await;
            let bytes = made.clone();
            let there = me.update(cx, |me, cx| {
                // Emptied meanwhile, or a later one is being made already.
                let Some(d) = me.pad().filter(|d| d.making == Some(mine)) else { return };
                d.making = None;
                match bytes {
                    Some(b) => me.give(NAME.into(), PNG.into(), b, cx),
                    None => { me.refuse(vec![(NAME.into(), "the picture could not be made".into())], cx); me.tell(false, cx); }
                }
            });
            if there.is_err() && let (Some(b), Some(p)) = (made, late) { cx.update(|cx| give_late(host, p, b, cx)); }
        }).detach();
    }

    /// Its key holds another file than the pad knows of: that is what it shows.
    pub(crate) fn pad_follows(&mut self, cx: &mut Context<Self>) {
        let Some(f) = self.field.as_ref() else { return };
        let now = held(&f.value);
        if !self.pad().is_some_and(|d| d.holds != now) { return; }
        self.stop_all(cx);
        if let Some(d) = self.pad() { d.show(now, cx); }
    }
    /// The file its own strokes came to: they stay.
    pub(super) fn pad_kept(&mut self, file: &Value) { let r = ref_of(file).to_string(); if let Some(d) = self.pad() { d.now_holds(Some(r)); } }
    /// Nothing of before is on it.
    pub(super) fn pad_empty(&mut self, cx: &mut Context<Self>) {
        let now = self.field.as_ref().and_then(|f| held(&f.value));
        if let Some(d) = self.pad() { d.show(now, cx); }
    }
    /// The field goes with something on its pad that nobody has yet.
    pub(super) fn pad_gone(&mut self, path: &str, cx: &mut App) {
        let (Some(m), host) = (self.meta(), self.host()) else { return };
        let Some(d) = self.pad().filter(|d| d.unsaved || d.down.get()) else { return };
        if d.base.is_some() && d.picture.is_none() && !d.lost { return log::warn!("{NAME} not kept: the drawing under it was not read"); }
        let Some(make) = d.make(&m, cx) else { return keep_late(&host, path, false, Value::Null, cx) };
        let made = cx.background_spawn(async move { make() });
        let path = path.to_string();
        cx.spawn(async move |cx| if let Some(b) = made.await { cx.update(|cx| give_late(host, path, b, cx)); }).detach();
    }

    /// The drawing under the strokes, as it is read.
    fn read_base(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Option<ImageSource> {
        let host = self.host();
        let d = self.pad()?;
        let src = host.file(d.base.as_deref()?).image;
        if d.picture.is_none() && !d.lost {
            let got = match &src {
                None => Some(Err(())),
                Some(ImageSource::Render(i)) => Some(Ok(i.clone())),
                Some(ImageSource::Resource(r)) => window.use_asset::<ImgResourceLoader>(r, cx).map(|r| r.map_err(|_| ())),
                Some(ImageSource::Custom(f)) => f(window, cx).map(|r| r.map_err(|_| ())),
                // It says when it is read, not when it cannot be: read here.
                Some(ImageSource::Image(i)) => match i.clone().use_render_image(window, cx) { Some(i) => Some(Ok(i)), None if d.due => Some(i.to_image_data(cx.svg_renderer()).map_err(|_| ())), None => None },
            };
            match got { Some(Ok(i)) => d.picture = Some(i), Some(Err(())) => d.lost = true, None => {} }
            if d.due && (d.picture.is_some() || d.lost) { d.due = false; let me = cx.weak_entity(); cx.defer(move |cx| { me.update(cx, |me, cx| me.keep_drawing(cx)).ok(); }); }
        }
        src
    }

    // ─── How it is drawn ───

    pub(super) fn draw_pad(&mut self, m: &Rc<FieldM>, wide: f32, bad: bool, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let base = self.read_base(window, cx);
        let w = wide.min(PAD_MOST.into()).max(1.);
        let h = (w * ratio(m)).round();
        let (off, focus) = (m.off, self.field.as_ref().map(|f| f.focus.clone()));
        let me = cx.weak_entity();
        let Some(d) = self.pad() else { return div().into_any_element() };
        d.size = (w, h);
        let (pen, ink, at, down, kept, pens, inks) = (d.pen, d.ink, d.at.clone(), d.down.clone(), d.kept.clone(), d.pens.clone(), d.inks.clone());
        let hear = canvas(move |b, window, _| { at.set(b); (b, window.insert_hitbox(b, HitboxBehavior::Normal)) }, move |_, (b, hit), window, _| {
            if off { return; }
            let part = move |p: Point<Pixels>| ((f32::from(p.x - b.left()) / f32::from(b.size.width).max(1.)).clamp(0., 1.), (f32::from(p.y - b.top()) / f32::from(b.size.height).max(1.)).clamp(0., 1.));
            let to = me.clone();
            window.on_mouse_event(move |e: &MouseDownEvent, phase, window, cx| if phase.bubble() && e.button == MouseButton::Left && hit.is_hovered(window) { to.update(cx, |me, cx| me.pen_down(part(e.position), cx)).ok(); });
            let (to, is) = (me.clone(), down.clone());
            window.on_mouse_event(move |e: &MouseMoveEvent, phase, _, cx| {
                if !phase.bubble() || !is.get() { return; }
                // Let go where the window did not hear it.
                to.update(cx, |me, cx| if e.pressed_button == Some(MouseButton::Left) { me.pen_on(part(e.position), cx) } else { me.pen_up(cx) }).ok();
            });
            window.on_mouse_event(move |_: &MouseUpEvent, phase, _, cx| if phase.bubble() && down.get() { me.update(cx, |me, cx| me.pen_up(cx)).ok(); });
        }).absolute().inset_0();
        let pad = div().id("pad").relative().w(px(w)).h(px(h)).flex_none().border_1().border_color(if bad { T::bad() } else { T::line_2() }).rounded(T::R_CTL).bg(ground(m)).overflow_hidden()
            .when_some(focus, |d, f| d.track_focus(&f.tab_stop(false))).when(!off, |d| d.cursor(CursorStyle::Crosshair))
            .children(base.map(|i| img(i).absolute().inset_0().size_full().object_fit(ObjectFit::Fill)))
            .child(AnyView::from(kept).cached(StyleRefinement::default().absolute().inset_0().size_full()))
            .child(hear);
        let stop = |g: &Group, on: usize, window: &Window| (!off).then(|| g.stop(on, window));
        let me = cx.weak_entity();
        let thick = segments("pen", PENS.iter().map(|p| (None, p.1.into(), SharedString::default())).collect(), Some(pen), bad, &pens, stop(&pens, pen, window), move |i, _, cx| { me.update(cx, |me, cx| { if let Some(d) = me.pad() { d.pen = i; } cx.notify(); }).ok(); }, cx);
        let n = INKS.len();
        let at = stop(&inks, ink, window);
        let colours = div().flex().flex_wrap().items_center().gap(T::S_2).max_w(SWATCH * n as f32 + T::S_2 * (n - 1) as f32).children(INKS.iter().enumerate().map(|(i, c)| {
            swatch(inks.item(div().id(("ink", i)), i, n, at, cx), &inks.at(i, cx), i == ink, crate::chart::spark::colour(c), window)
                .when(!off, |d| d.cursor_pointer().on_click(cx.listener(move |me, _: &ClickEvent, _, cx| { if let Some(d) = me.pad() { d.ink = i; } cx.notify(); })))
        }).collect::<Vec<_>>());
        let act = |id: &'static str, label: &str, ic: &str| crate::button::face(id, &label.to_string().into(), Ico::from_name(ic), Kind::Default, Ctl::Small, false, off);
        let acts = div().flex_none().flex().items_center().gap(T::S_2)
            .child(act("undo", "Undo", "rotate-ccw").on_click(cx.listener(|me, _: &ClickEvent, _, cx| me.undo(cx))))
            .child(act("clear", "Clear", "trash").on_click(cx.listener(|me, _: &ClickEvent, _, cx| me.wipe(cx))));
        let tools = div().w_full().max_w(PAD_MOST).flex().flex_wrap().items_center().gap(T::S_2).child(thick).child(colours).child(div().flex_1()).child(acts);
        let files = self.files(off, cx);
        div().w_full().flex().flex_col().gap(T::S_2).child(pad).child(tools).children(files).into_any_element()
    }

    #[cfg(test)]
    pub(crate) fn strokes(&self, cx: &App) -> (usize, Option<String>) { let d = self.field.as_ref().unwrap().cap.as_ref().unwrap().pad.as_ref().unwrap(); (d.kept.read(cx).all.len(), d.base.clone()) }
    #[cfg(test)]
    pub(crate) fn pad_at(&self) -> Bounds<Pixels> { self.field.as_ref().unwrap().cap.as_ref().unwrap().pad.as_ref().unwrap().at.get() }
}
