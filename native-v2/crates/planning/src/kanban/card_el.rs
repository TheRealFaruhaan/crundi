//! A Kanban card's drawing (F38): laid out once per card and width into a
//! `paint::Draw`, then only painted while its column scrolls. At rest the
//! card is that one element (`CardEl`), its controls painted as they look at
//! rest. Under the pointer, or with the keys, it is live.rs's: the same
//! drawing without the controls, and the real controls in the places this
//! lays out (`Laid::draw`'s hits), so the two are one picture
//! (test/planning/kanban-look.mjs checks it pixel for pixel).

use super::{board::{Box4, Card}, sizes::*};
use crate::paint::{r, Draw, Marks, Op, Txt};
use crundi_theme::{IconName, T};
use crundi_widgets::paint::check_at;
use gpui::*;
use std::{cell::RefCell, collections::HashMap, rc::Rc};

/// What a card is drawn from (a change of any of it lays it out again).
/// `live`: without its controls, its box and its edge (live.rs has them);
/// `lit`: the live card's control under the pointer, whose words are `t1`.
#[derive(Clone, PartialEq)]
pub(crate) struct Key { pub card: Rc<Card>, pub dragged: bool, pub width: Pixels, pub live: bool, pub lit: Option<String> }

/// A card laid out: its drawing (its controls are its hits), its words where
/// they are (Cru's highlight), each subtask's row, the line a new one is
/// typed on.
#[derive(Default)]
pub(crate) struct Laid { pub draw: Draw, pub marks: Rc<Marks>, pub rows: Vec<(Bounds<Pixels>, usize)>, pub new_sub: Option<Bounds<Pixels>> }

/// The laid out cards of a view (by card id): kept while only the scroll moves.
pub(crate) type Cache = Rc<RefCell<HashMap<String, (Key, Rc<Laid>)>>>;

pub(crate) fn laid(k: Key, cache: &Cache, window: &mut Window, cx: &App) -> Rc<Laid> {
    if let Some((was, l)) = cache.borrow().get(&k.card.id) { if *was == k { return l.clone(); } }
    let l = Rc::new(lay(&k, window, cx));
    cache.borrow_mut().insert(k.card.id.clone(), (k, l.clone()));
    l
}

fn b(x: Pixels, y: Pixels, w: Pixels, h: Pixels) -> Bounds<Pixels> { Bounds { origin: point(x, y), size: size(w, h) } }
/// Where something `h` high stands in the middle of a row.
fn mid(y: Pixels, row: Pixels, h: Pixels) -> Pixels { y + r((row - h) / 2.) }

/// The room a button has around what is in it: its padding and its clear edge.
fn small_pad() -> Pixels { PAD_SM + px(1.) }

/// Between its icon and its label: the kit's own 0.5 rem, which
/// `w::small_button` cannot change from outside (the design has `BTN_GAP`).
fn small_gap(window: &Window) -> Pixels { rems(0.5).to_pixels(window.rem_size()).floor() }

struct Pen<'a> { l: Laid, marks: Marks, live: bool, lit: Option<&'a str>, window: &'a mut Window, cx: &'a App }

impl Pen<'_> {
    fn text(&mut self, t: &str, size: Pixels, weight: FontWeight, color: Hsla, lh: f32, wrap: Option<Pixels>, clamp: Option<usize>) -> Rc<Txt> {
        Rc::new(Txt::shape(t, size, weight, self.l.draw.fade(color), lh, wrap, clamp, self.window, self.cx))
    }
    fn mono(&mut self, t: &str, color: Hsla) -> Rc<Txt> {
        Rc::new(Txt::shape_in(T::MONO_DS, t, T::TX_META, T::W_400, self.l.draw.fade(color), T::LH, None, None, self.window, self.cx))
    }
    fn hit(&mut self, at: Bounds<Pixels>, name: String, tip: &str) {
        self.marks.push((at, SharedString::from(tip.to_string()), true));
        self.l.draw.hits.push((at, name));
    }
    fn fg(&self, name: &str, rest: Hsla) -> Hsla { if self.lit == Some(name) { T::t1() } else { rest } }

    /// `w::row_icon_button`'s "…" at rest.
    fn more(&mut self, x: Pixels, y: Pixels, name: String, tip: &str, shown: bool) {
        let s = T::H_PILL;
        if !self.live && shown { let o = px(1.) + r((s - px(2.) - T::IC_ROW) / 2.); self.l.draw.icon(IconName::Ellipsis, b(x + o, y + o, T::IC_ROW, T::IC_ROW), T::t3()); }
        self.hit(b(x, y, s, s), name, tip);
    }

    /// An icon and a count (`.kan-meta__b`): its width, laid out with `at`.
    fn count(&mut self, at: Option<Point<Pixels>>, icon: IconName, n: usize, name: &str, tip: &str) -> Pixels {
        let fg = self.fg(name, T::t3());
        let t = self.mono(&n.to_string(), fg);
        let w = T::S_1 * 3. + T::IC_ROW + t.w;
        if let Some(p) = at {
            let h = T::H_PILL;
            self.l.draw.icon(icon, b(p.x + T::S_1, mid(p.y, h, T::IC_ROW), T::IC_ROW, T::IC_ROW), fg);
            let th = t.h;
            self.l.draw.text(t, point(p.x + T::S_1 * 2. + T::IC_ROW, mid(p.y, h, th)));
            self.hit(b(p.x, p.y, w, h), name.to_string(), tip);
        }
        w
    }
}

/// Lay a card out at `width` (its box's width).
pub(crate) fn lay(k: &Key, window: &mut Window, cx: &App) -> Laid {
    let cd = &k.card;
    let mut p = Pen { l: Laid::default(), marks: Marks::new(), live: k.live, lit: k.lit.as_deref(), window, cx };
    let cw = k.width;
    let (x0, iw) = (px(1.) + T::S_3, (cw - px(2.) - T::S_3 * 2.).max(px(0.)));
    let mut y = px(1.) + T::S_3;
    if k.dragged { p.l.draw.opacity = Some(O_DRAGGED); }
    if !k.live { p.l.draw.bg(b(px(0.), px(0.), cw, px(0.)), T::R_CARD, T::bg2()); }

    // The title; with no subtask "…" stands beside it, 2 up.
    let tw = if cd.compact { (iw - T::S_2 - T::H_PILL).max(px(0.)) } else { iw };
    let title = p.text(&cd.title, T::TX, T::W_500, T::t1(), TITLE_LH, Some(tw), None);
    let th = title.h;
    p.marks.push((b(x0, y, tw, th), SharedString::from(cd.title.clone()), false));
    p.l.draw.text(title, point(x0, y));
    if cd.compact { p.more(x0 + tw + T::S_2, y - MORE_UP, "menu".into(), "Task actions", true); }
    y += if cd.compact { th.max(T::H_PILL - MORE_UP) } else { th };

    if !cd.desc.is_empty() {
        let t = p.text(&cd.desc, T::TX_DESC, T::W_400, T::t2(), 1.55, Some(iw), Some(BODY_LINES));
        let h = t.h;
        p.marks.push((b(x0, y, iw, h), SharedString::from(cd.desc.clone()), false));
        p.l.draw.text(t, point(x0, y));
        y += h;
    }

    // The subtasks, under a hairline.
    if cd.total > 0 || cd.adding {
        y += T::S_3;
        p.l.draw.bg(b(x0, y, iw, px(1.)), px(0.), T::line());
        y += px(1.) + T::S_2;
        for (i, td) in cd.todos.iter().enumerate() {
            let ry = y + T::S_05;
            let clip = format!("tmedia:{}", td.id);
            let mw = if td.media > 0 { p.count(None, IconName::Paperclip, td.media, &clip, "") + T::S_2 } else { px(0.) };
            let tw = (iw - T::CHECKBOX - T::H_PILL - T::S_2 * 2. - mw).max(px(0.));
            let t = p.text(&td.text, T::TX_DESC, T::W_400, if td.done { T::t3() } else { T::t2() }, T::LH, Some(tw), None);
            let inner = t.h.max(T::H_PILL);
            let at = point(x0, ry + CHECK_DOWN);
            let cb = if p.live { b(at.x, at.y, T::CHECKBOX, T::CHECKBOX) } else { check_at(&mut p.l.draw, at, td.done) };
            p.l.draw.hits.push((cb, format!("tick:{}:{}", td.id, td.done)));
            let tx = x0 + T::CHECKBOX + T::S_2;
            p.marks.push((b(tx, ry, tw, t.h), SharedString::from(td.text.clone()), false));
            p.l.draw.text(t, point(tx, ry));
            if td.media > 0 { p.count(Some(point(tx + tw + T::S_2, ry)), IconName::Paperclip, td.media, &clip, "Subtask media"); }
            // (It shows with the row's hover only.)
            p.more(x0 + iw - T::H_PILL, ry, format!("more:{}", td.id), "Subtask actions", false);
            p.l.rows.push((b(x0, y, iw, inner + T::S_05 * 2.), i));
            y += inner + T::S_05 * 2.;
        }
        if cd.adding {
            let ry = y + T::S_05;
            p.l.draw.dashed(b(x0, mid(ry, NEW_SUB_H, T::CHECKBOX), T::CHECKBOX, T::CHECKBOX), T::R_KEY, px(1.), T::line_2());
            let tx = x0 + T::CHECKBOX + T::S_2;
            p.l.new_sub = Some(b(tx, ry, x0 + iw - tx, NEW_SUB_H));
            y += NEW_SUB_H + T::S_05 * 2.;
        }
    }

    y = meta(&mut p, cd, x0, y + T::S_3, iw);
    let h = y + T::S_3 + px(1.);
    let mut l = p.l;
    if !k.live {
        if let Op::Bg { b: bb, .. } = &mut l.draw.ops[0] { bb.size.height = h; }
        l.draw.border(b(px(0.), px(0.), cw, h), T::R_CARD, px(1.), T::line());
    }
    l.draw.h = h;
    l.marks = Rc::new(p.marks);
    l
}

/// The meta row: the done count, the progress line, attachments, the Mind
/// map link, the run, then "…" or "+ Subtask" at the end. One row always:
/// the run's line gives way first. Returns where it ends.
fn meta(p: &mut Pen, cd: &Card, x0: Pixels, y: Pixels, iw: Pixels) -> Pixels {
    let row = if cd.compact { T::H_SM } else { T::H_PILL };
    let py = mid(y, row, T::H_PILL);
    let narrow = iw <= META_NARROW;
    let counts = (cd.media > 0) as usize + (cd.mm > 0) as usize;
    let run = cd.run.as_ref();
    // On a narrow card with both counts and a run, the line and the run's
    // words give their room (its dot has their tone, its tip has them).
    let tight = narrow && counts == 2 && run.is_some();
    let gap = T::S_3;
    // What is in from the end: "…", or "+ Subtask".
    let label = p.text("Subtask", T::TX_META, T::W_500, T::t2(), 1.25, None, None);
    let sg = small_gap(p.window);
    let end = if cd.compact { small_pad() * 2. + T::IC + sg + label.w } else { T::H_PILL };
    let mut x = x0;
    let stat = (cd.total > 0).then(|| p.mono(&format!("{}/{}", cd.done, cd.total), T::t3()));
    let clip_w = if cd.media > 0 { p.count(None, IconName::Paperclip, cd.media, "clip", "") } else { px(0.) };
    let mm_w = if cd.mm > 0 { p.count(None, IconName::Network, cd.mm, "mm", "") } else { px(0.) };
    // Before a run on a narrow card the counts stand 4 closer on both sides.
    let pull = if narrow && run.is_some() { T::S_1 } else { px(0.) };
    let has_line = cd.total > 0 && !tight;

    let words = run.map(|r| {
        let (t1, t2) = (p.text("Factory ", T::TX_META, T::W_400, T::t2(), T::LH, None, None), p.mono(&r.short, T::t2()));
        let line = if tight { String::new() } else { r.line.lines().next().unwrap_or("").to_string() };
        let fg = match r.line_tone() { "warn" => T::warn(), "bad" => T::bad(), _ => T::t2() };
        let l = (!line.is_empty()).then(|| p.text(&line, T::TX_META, T::W_400, fg, T::LH, None, None).w);
        let base = T::S_1 * 2. + T::DOT_DS + GAP_6 + t1.w + t2.w;
        (t1, t2, line, fg, base, base + l.map(|w| w + GAP_6).unwrap_or(px(0.)))
    });
    // The fixed parts and the gaps; what is left goes to the line and the run.
    let mut fixed = end;
    let mut n = 1;
    if let Some(s) = &stat { fixed += T::IC_ROW + T::S_1 + s.w; n += 1; }
    if cd.media > 0 { fixed += clip_w - pull * 2.; n += 1; }
    if cd.mm > 0 { fixed += mm_w - pull * 2.; n += 1; }
    if has_line || cd.total == 0 { n += 1; }
    if run.is_some() { n += 1; if counts > 0 { fixed -= pull; } }
    let left = (iw - fixed - gap * (n - 1) as f32).max(px(0.));
    let full = words.as_ref().map(|w| w.5).unwrap_or(px(0.));
    let line_w = if !has_line { px(0.) } else if LINE_W + full <= left { left - full } else {
        let over = f32::from(LINE_W + full - left);
        (LINE_W - px(over * f32::from(LINE_W) / f32::from(LINE_W + full))).max(LINE_MIN).round()
    };
    let run_w = full.min((left - line_w).max(px(0.)));

    if let Some(s) = stat {
        p.l.draw.icon(IconName::Check, b(x, mid(y, row, T::IC_ROW), T::IC_ROW, T::IC_ROW), T::t3());
        let (w, h) = (s.w, s.h);
        p.l.draw.text(s, point(x + T::IC_ROW + T::S_1, mid(y, row, h)));
        p.marks.push((b(x, y, T::IC_ROW + T::S_1 + w, row), SharedString::from(format!("{} of {} done", cd.done, cd.total)), true));
        x += T::IC_ROW + T::S_1 + w + gap;
        if has_line {
            let ly = mid(y, row, LINE_H);
            p.l.draw.bg(b(x, ly, line_w, LINE_H), LINE_R, T::bg3());
            let fill = r(line_w * (cd.done as f32 / cd.total.max(1) as f32));
            if fill > px(0.) { p.l.draw.bg(b(x, ly, fill, LINE_H), LINE_R, if cd.done == cd.total { T::ok() } else { T::t2() }); }
            x += line_w + gap;
        }
    }
    if cd.media > 0 { p.count(Some(point(x - pull, py)), IconName::Paperclip, cd.media, "clip", "Attachments"); x += clip_w - pull * 2. + gap; }
    if cd.mm > 0 { p.count(Some(point(x - pull, py)), IconName::Network, cd.mm, "mm", "Linked ideas in the Mind map"); x += mm_w - pull * 2. + gap; }
    if let (Some((t1, t2, line, fg, base, _)), Some(run)) = (words, run) {
        if counts > 0 { x -= pull; }
        let tone = match run.dot() { "warn" => T::warn(), "bad" => T::bad(), "idle" => T::t3(), _ => T::ok() };
        p.l.draw.bg(b(x + T::S_1, mid(py, T::H_PILL, T::DOT_DS), T::DOT_DS, T::DOT_DS), T::DOT_DS / 2., tone);
        let mut tx = x + T::S_1 + T::DOT_DS + GAP_6;
        if run_w >= base {
            let (w1, w2, h1, h2) = (t1.w, t2.w, t1.h, t2.h);
            p.l.draw.text(t1, point(tx, mid(py, T::H_PILL, h1)));
            p.l.draw.text(t2, point(tx + w1, mid(py, T::H_PILL, h2)));
            tx += w1 + w2 + GAP_6;
            let lw = run_w - base - GAP_6;
            if !line.is_empty() && lw >= RUN_LINE_MIN {
                let t = p.text(&line, T::TX_META, T::W_400, fg, T::LH, Some(lw.ceil() + px(0.5)), Some(1));
                let h = t.h;
                p.l.draw.text(t, point(tx, mid(py, T::H_PILL, h)));
            }
        } else {
            // Not even its name fits: cut.
            let lw = run_w - (tx - x) - T::S_1;
            if lw >= RUN_LINE_MIN { let t = p.text(&format!("Factory {}", run.short), T::TX_META, T::W_400, T::t2(), T::LH, Some(lw), Some(1)); let h = t.h; p.l.draw.text(t, point(tx, mid(py, T::H_PILL, h))); }
        }
        let tip = if run.line.is_empty() { "Open the run".to_string() } else { format!("Open the run: {}", run.line) };
        p.hit(b(x, py, run_w, T::H_PILL), "run".into(), &tip);
    }
    let ex = x0 + iw - end;
    if cd.compact {
        if !p.live {
            p.l.draw.icon(IconName::Plus, b(ex + small_pad(), mid(y, row, T::IC), T::IC, T::IC), T::t2());
            let h = label.h;
            p.l.draw.text(label, point(ex + small_pad() + T::IC + sg, mid(y, row, h)));
        }
        p.hit(b(ex, y, end, row), "sub".into(), "Subtask");
    } else { p.more(ex, y, "menu".into(), "Task actions", true); }
    y + row
}

/// A box on the window, from one of the card's.
pub(crate) fn on_window(o: Point<Pixels>, hb: &Bounds<Pixels>) -> Box4 {
    Box4 { x: f32::from(o.x + hb.origin.x), y: f32::from(o.y + hb.origin.y), w: f32::from(hb.size.width), h: f32::from(hb.size.height) }
}

/// The card at rest, one element: a measured leaf (its height from its
/// layout), painted from the cache; a press on it arms a drag (drag.rs), a
/// click on a control does what the live one does.
pub(crate) struct CardEl { pub key: Key, pub cache: Cache, pub col: String, pub here: super::Here }

impl IntoElement for CardEl {
    type Element = Self;
    fn into_element(self) -> Self { self }
}

impl CardEl {
    fn at(&self, width: Pixels, window: &mut Window, cx: &App) -> Rc<Laid> { laid(Key { width, ..self.key.clone() }, &self.cache, window, cx) }
}

/// What a card tells as it paints: its words (Cru's highlight), its box and
/// its controls' (the drop target, the menus, the driver).
pub(crate) fn tell(l: &Laid, card: &Card, col: &str, here: &super::Here, at: Bounds<Pixels>, window: &mut Window) {
    // (Under the card's own id, hashed: no string made per frame.)
    let ns = { use std::hash::{Hash, Hasher}; let mut h = std::collections::hash_map::DefaultHasher::new(); card.id.hash(&mut h); h.finish() };
    window.with_element_namespace(ElementId::Integer(ns), |window| crundi_widgets::find::words_at("card-words", [(&l.marks, at.origin)], window));
    let mut bx = here.boxes.borrow_mut();
    bx.cards.push((col.to_string(), card.id.clone(), super::view::b4(at)));
    bx.controls.retain(|c| c.0 != card.id);
    for (hb, n) in &l.draw.hits { bx.controls.push((card.id.clone(), n.clone(), on_window(at.origin, hb))); }
    for (rb, i) in &l.rows { bx.controls.push((card.id.clone(), format!("row:{}", card.todos[*i].id), on_window(at.origin, rb))); }
}

impl Element for CardEl {
    type RequestLayoutState = ();
    type PrepaintState = Option<(Rc<Laid>, Hitbox)>;
    fn id(&self) -> Option<ElementId> { None }
    fn source_location(&self) -> Option<&'static core::panic::Location<'static>> { None }
    fn request_layout(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, window: &mut Window, _: &mut App) -> (LayoutId, ()) {
        let me = CardEl { key: self.key.clone(), cache: self.cache.clone(), col: self.col.clone(), here: self.here.clone() };
        let id = window.request_measured_layout(Style::default(), move |known, avail, window, cx| {
            let w = known.width.or(match avail.width { AvailableSpace::Definite(w) => Some(w), _ => None }).unwrap_or(px(0.));
            size(w, me.at(w, window, cx).draw.h)
        });
        (id, ())
    }
    fn prepaint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, bounds: Bounds<Pixels>, _: &mut (), window: &mut Window, cx: &mut App) -> Option<(Rc<Laid>, Hitbox)> {
        let l = self.at(bounds.size.width, window, cx);
        tell(&l, &self.key.card, &self.col, &self.here, bounds, window);
        Some((l, window.insert_hitbox(bounds, HitboxBehavior::Normal)))
    }
    fn paint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, bounds: Bounds<Pixels>, _: &mut (), st: &mut Option<(Rc<Laid>, Hitbox)>, window: &mut Window, cx: &mut App) {
        let Some((l, hit)) = st.take() else { return };
        window.set_cursor_style(if self.key.dragged { CursorStyle::ClosedHand } else { CursorStyle::OpenHand }, &hit);
        let card = self.key.card.clone();
        // A press on a control at rest: its click (down and up on the same
        // control) does what the live control does (a click right after a
        // scroll, before the pointer moved and made this card live). The
        // control pressed is kept in the board's boxes: a frame drawn before
        // the release paints this card again, with new handlers.
        let origin = bounds.origin;
        let at = move |p: Point<Pixels>, l: &Laid| l.draw.hits.iter().find(|(bb, _)| bb.contains(&(p - origin))).map(|(_, n)| n.clone());
        let (l1, h1, here, cd) = (l.clone(), hit.clone(), self.here.clone(), card.clone());
        window.on_mouse_event(move |e: &MouseDownEvent, phase, window, cx| {
            if phase != DispatchPhase::Bubble || e.button != MouseButton::Left || !h1.is_hovered(window) { return; }
            let ctl = at(e.position, &l1);
            // A press on a control does not take the focus, as the live
            // control's (a `Button` prevents the default): the card's
            // `track_focus` would focus the card, which draws it live in the
            // next frame, and the release would find no card at rest to
            // click (the lost first click).
            if ctl.is_some() { window.prevent_default(); }
            super::press(&here, &cd.id, &cd.title, e.position, cx);
            let mut b = here.boxes.borrow_mut();
            b.rest_press = ctl.map(|c| (cd.id.clone(), c));
            b.pressing = true;
        });
        let (l2, h2, here) = (l.clone(), hit.clone(), self.here.clone());
        window.on_mouse_event(move |e: &MouseUpEvent, phase, window, cx| {
            if phase != DispatchPhase::Bubble || e.button != MouseButton::Left { return; }
            // (Every card at rest hears the release: the one pressed takes it.)
            let was = { let mut b = here.boxes.borrow_mut(); b.pressing = false; if b.rest_press.as_ref().is_some_and(|p| p.0 == card.id) { b.rest_press.take().map(|p| p.1) } else { None } };
            // Its own release lets go of the card: a press and release in one
            // frame come before the overlay listens for the release (F213).
            // Released off it, it lets go of itself if it is the one held.
            if h2.is_hovered(window) { super::pointer_up(&here, cx); } else { super::release(&here, &card.id, cx); }
            let Some(was) = was else { return };
            if !h2.is_hovered(window) || at(e.position, &l2).as_deref() != Some(was.as_str()) { return; }
            let Some((hb, _)) = l2.draw.hits.iter().find(|(_, n)| *n == was) else { return };
            super::click_control(&here, &card.id, &was, on_window(origin, hb), false, window, cx);
        });
        crate::paint::paint_draw(&l.draw, bounds.origin, window, cx);
    }
}
