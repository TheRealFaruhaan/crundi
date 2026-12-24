//! An idea as a drawing (F38, MM8): its box, its words cut at three lines,
//! its tags, its fold; laid out once per content and zoom into a
//! `paint::Draw`, and one element (`MapEl`) paints all of those in view at
//! their places. A pan only paints them. The idea under the pointer is the
//! same drawing with all its words, painted over the others; so is the one
//! in the hand. Where its tags and its fold are is kept for the hit test.

use super::{layout::*, sizes::*, At};
use crate::paint::{r, Draw, Txt, PHI};
use crundi_theme::{Ico, T};
use gpui::*;
use std::{cell::RefCell, collections::HashMap, rc::Rc};

fn b(x: Pixels, y: Pixels, w: Pixels, h: Pixels) -> Bounds<Pixels> { Bounds { origin: point(x, y), size: size(w, h) } }

/// How an idea is drawn: cut at three lines; under the pointer, all of it;
/// in the hand.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Look { Rest, Open, Hand }

/// What a drawing is made from: the row without its place, the zoom, the
/// look, the pointer on its fold.
#[derive(Clone, PartialEq)]
pub(super) struct Key { row: Row, z: u32, look: Look, fold: bool }

/// A drawing: Crundi's own icons (`Draw` takes only the kit's names), its
/// words for Cru's highlight (F202), its tags with their tips, its fold; all
/// from its top left.
#[derive(Default)]
pub(super) struct Laid { d: Draw, icons: Vec<(Ico, Bounds<Pixels>, Hsla)>, marks: crundi_widgets::find::Words, pub(super) tags: Vec<(Bounds<Pixels>, SharedString)>, pub(super) fold: Option<Bounds<Pixels>>, pub(super) w: Pixels, pub(super) h: Pixels }

pub(super) type Cache = Rc<RefCell<HashMap<String, (Key, Rc<Laid>)>>>;
/// The idea drawn open under the pointer, for the hit test: it covers others.
pub(super) type Opened = Rc<RefCell<Option<(String, Rc<Laid>)>>>;

impl Laid {
    fn icon(&mut self, i: Ico, at: Bounds<Pixels>, color: Hsla) { let c = self.d.fade(color); self.icons.push((i, at, c)); }
    fn words(&mut self, t: Rc<Txt>, text: &str, at: Point<Pixels>, w: Pixels) {
        Rc::make_mut(&mut self.marks).push((Bounds { origin: at, size: size(w, t.h) }, SharedString::from(text.to_string()), false));
        self.d.text(t, at);
    }
    /// A rounded box's edge, `out` past `at` on each side.
    fn edge(&mut self, at: Bounds<Pixels>, out: Pixels, radius: Pixels, w: Pixels, color: Hsla) { self.d.border(at.dilate(out), radius + out, w, color); }
}

/// The drawing of `row`, from the cache when it is the same as last time.
pub(super) fn laid(cache: &Cache, row: &Row, z: f32, look: Look, fold: bool, window: &mut Window, cx: &App) -> Rc<Laid> {
    let k = Key { row: Row { x: 0., y: 0., h: 0., ..row.clone() }, z: z.to_bits(), look, fold };
    if let Some((_, l)) = cache.borrow().get(&row.id).filter(|(was, _)| *was == k) { return l.clone(); }
    let l = Rc::new(idea(row, z, look, fold, window, cx));
    if look == Look::Rest { cache.borrow_mut().insert(row.id.clone(), (k, l.clone())); }
    l
}

/// A tag at (x, y), at most `room` wide; its box.
#[allow(clippy::too_many_arguments)]
fn tag(l: &mut Laid, x: Pixels, y: Pixels, t: &Tag, room: Pixels, z: f32, window: &mut Window, cx: &App) -> Bounds<Pixels> {
    let s = |v: f32| r(px(v * z));
    let fg = match t.tone { Tone::Bad => T::bad(), Tone::Above => T::t3(), _ => T::t2() };
    let bw = line(EDGE, z);
    let (padx, pady, gap, ic) = (s(TAG_X), s(TAG_Y), s(TAG_GAP), s(TAG_IC));
    let rest = bw * 2. + padx * 2. + ic + gap;
    let face = if t.press { T::SANS } else { T::MONO_DS };
    let mut txt = Txt::shape_in(face, &t.text, px(TAG_TEXT * z), T::W_500, l.d.fade(fg), 1., None, None, window, cx);
    let cut = rest + txt.w > room;
    if cut { txt = Txt::shape_in(face, &t.text, px(TAG_TEXT * z), T::W_500, l.d.fade(fg), 1., Some((room - rest).max(px(1.))), Some(1), window, cx); }
    let inner = ic.max(txt.h);
    // Cut short, it takes the whole row (the web's max-width: 100% with an ellipsis), not only what its words kept.
    let bb = b(x, y, if cut { room } else { rest + txt.w }, bw * 2. + pady * 2. + inner);
    let top = y + bw + pady;
    l.icon(t.icon, b(x + bw + padx, top + r((inner - ic) / 2.), ic, ic), if t.tone == Tone::Link { T::ok() } else { fg });
    let (w, h) = (txt.w, txt.h);
    l.words(Rc::new(txt), &t.text, point(x + bw + padx + ic + gap, top + r((inner - h) / 2.)), w);
    // "Not saved" is a press, and has no edge (the web's `.mm-unsaved`).
    if !t.press { l.d.border(bb, s(TAG_R), bw, T::line_2()); }
    l.tags.push((bb, t.tip.clone().into()));
    bb
}

/// A line's width at a zoom: never under a pixel.
pub(super) fn line(w: f32, z: f32) -> Pixels { r(px(w * z)).max(px(1.)) }

fn idea(row: &Row, z: f32, look: Look, hot_fold: bool, window: &mut Window, cx: &App) -> Laid {
    let s = |v: f32| r(px(v * z));
    let mut l = Laid::default();
    let faint = if look == Look::Hand { O_CLONE } else { [(row.lifted, O_LIFTED), (row.dim, O_DIM), (row.sending, O_SENDING)].iter().filter(|x| x.0).map(|x| x.1).fold(1., f32::min) };
    if faint < 1. { l.d.opacity = Some(faint); }
    let (w, bw, radius) = (s(NODE), line(EDGE, z), s(R));
    let (padx, pady, gap) = (s(IN_X), s(IN_Y), s(TAG_SP));
    let tw = (w - bw * 2. - padx * 2.).max(px(1.));
    let words = Rc::new(Txt::shape(&row.text, px(TEXT * z), if row.root { T::W_500 } else { T::W_400 }, l.d.fade(if row.done { T::t2() } else { T::t1() }), LH, Some(tw), (look != Look::Open).then_some(LINES), window, cx));
    let ground = l.d.ops.len();
    l.d.bg(b(px(0.), px(0.), w, px(0.)), radius, T::bg2());
    let (x0, mut y) = (bw + padx, bw + pady);
    let wh = words.h;
    l.words(words, &row.text, point(x0, y), tw);
    y += wh;
    // Its tags, in rows.
    let (mut x, mut row_h) = (x0, px(0.));
    if !row.tags.is_empty() { y += gap; }
    for t in &row.tags {
        let (ops, icons, marks, tags) = (l.d.ops.len(), l.icons.len(), l.marks.len(), l.tags.len());
        let mut bb = tag(&mut l, x, y, t, tw, z, window, cx);
        if x > x0 && bb.right() > x0 + tw {
            l.d.ops.truncate(ops); l.icons.truncate(icons); Rc::make_mut(&mut l.marks).truncate(marks); l.tags.truncate(tags);
            (x, y, row_h) = (x0, y + row_h + gap, px(0.));
            bb = tag(&mut l, x, y, t, tw, z, window, cx);
        }
        x = bb.right() + gap;
        row_h = row_h.max(bb.size.height);
    }
    let h = y + row_h + pady + bw;
    if let Some(crate::paint::Op::Bg { b: at, .. }) = l.d.ops.get_mut(ground) { at.size.height = h; }
    let whole = b(px(0.), px(0.), w, h);
    let edge = if row.target || look == Look::Hand { T::accent() } else if row.del { T::bad() } else if row.hit || row.flash { T::accent() } else if row.sel || row.open || look == Look::Open { T::line_2() } else { T::line() };
    // Where a dragged idea would go under: the edge twice as thick, inwards.
    l.d.border(whole, radius, if row.target { bw * 2. } else { bw }, edge);
    if look != Look::Hand && (row.sel || row.flash) { l.edge(whole, s(RING_OUT) + s(RING), radius, line(RING, z), if row.del { T::bad() } else { T::accent() }); }
    // Its fold, over its right edge in the middle; folded, how many are in it.
    if row.kids > 0 && look != Look::Hand {
        let fg = if hot_fold { T::t1() } else { T::t2() };
        let fh = s(FOLD);
        let txt = row.collapsed.then(|| Rc::new(Txt::shape_in(T::MONO_DS, &row.kids.to_string(), px(FOLD_TEXT * z), T::W_400, l.d.fade(fg), 1., None, None, window, cx)));
        let fw = txt.as_ref().map(|t| t.w + (s(FOLD_X) + bw) * 2.).unwrap_or(fh).max(fh);
        let at = b(w - bw + fh / 2. - fw, r((h - fh) / 2.), fw, fh);
        l.d.bg(at, fh / 2., T::bg3());
        l.d.border(at, fh / 2., bw, T::line_2());
        match txt {
            Some(t) => { let (tw, th) = (t.w, t.h); l.words(t, &row.kids.to_string(), at.origin + point(r((fw - tw) / 2.), r((fh - th) / 2.)), tw); }
            None => { let ic = s(FOLD_IC); l.icon(Ico::Minus, Bounds { origin: at.origin + point(r((fw - ic) / 2.), r((fh - ic) / 2.)), size: size(ic, ic) }, fg); }
        }
        l.fold = Some(at);
    }
    (l.w, l.h) = (w, h);
    l
}

/// The dashed "add idea" box: how faint, or none under the pointer.
pub(super) fn add_box(z: f32, faint: Option<f32>, window: &mut Window, cx: &App) -> Laid {
    let s = |v: f32| r(px(v * z));
    let mut l = Laid::default();
    l.d.opacity = faint;
    let fg = if faint.is_none() { T::t1() } else { T::t3() };
    let (bw, ic, h) = (line(EDGE, z), s(ADD_IC), s(ADD_H));
    let t = Rc::new(Txt::shape("add idea", px(ADD_TEXT * z), T::W_400, l.d.fade(fg), PHI, None, None, window, cx));
    let x = bw + s(ADD_X);
    let (tw, th) = (t.w, t.h);
    l.icon(Ico::Plus, b(x, r((h - ic) / 2.), ic, ic), fg);
    l.words(t, "add idea", point(x + ic + s(ADD_GAP), r((h - th) / 2.)), tw);
    let w = x * 2. + ic + s(ADD_GAP) + tw;
    l.d.dashed(b(px(0.), px(0.), w, h), s(R), bw, T::line_2());
    (l.w, l.h) = (w, h);
    l
}

/// One thing the map paints, at its place (its left and top, scaled); an
/// idea at rest tells the layout how high it came out.
pub(super) struct Item { pub(super) id: String, pub(super) at: Point<Pixels>, pub(super) laid: Rc<Laid>, pub(super) tells: bool }

/// Ideas and "add idea" boxes, one element over the map's content.
pub(super) struct MapEl { pub(super) place: At, pub(super) items: Vec<Item>, pub(super) z: f32 }

impl IntoElement for MapEl {
    type Element = Self;
    fn into_element(self) -> Self { self }
}

impl Element for MapEl {
    type RequestLayoutState = ();
    type PrepaintState = ();
    fn id(&self) -> Option<ElementId> { None }
    fn source_location(&self) -> Option<&'static core::panic::Location<'static>> { None }
    fn request_layout(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, window: &mut Window, cx: &mut App) -> (LayoutId, ()) {
        let mut st = Style::default();
        st.position = Position::Absolute;
        st.inset.top = px(0.).into();
        st.inset.left = px(0.).into();
        st.size.width = relative(1.).into();
        st.size.height = relative(1.).into();
        (window.request_layout(st, None, cx), ())
    }
    fn prepaint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, bounds: Bounds<Pixels>, _: &mut (), window: &mut Window, cx: &mut App) {
        // Each idea's height as drawn, unscaled: a change lays the map out again.
        for it in self.items.iter().filter(|it| it.tells) { measured(&self.place, &it.id, f32::from(it.laid.h) / self.z.max(0.01), cx); }
        // The words on them, for Cru's highlight (F202).
        crundi_widgets::find::words_at("mm-words", self.items.iter().map(|it| (&it.laid.marks, bounds.origin + it.at)), window);
    }
    fn paint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, bounds: Bounds<Pixels>, _: &mut (), _: &mut (), window: &mut Window, cx: &mut App) {
        for it in &self.items {
            let o = window.pixel_snap_point(bounds.origin + it.at);
            crate::paint::paint_draw(&it.laid.d, o, window, cx);
            for (i, at, color) in &it.laid.icons { let _ = window.paint_svg(Bounds { origin: at.origin + o, size: at.size }, SharedString::from(format!("{}{}.svg", crundi_theme::ICO_DIR, i.name())), None, TransformationMatrix::unit(), *color, cx); }
        }
    }
}
