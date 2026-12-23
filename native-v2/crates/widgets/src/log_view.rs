//! DS › Output and a live log (`.ds-pre`, `CrundiDS.pre`; docker.css's
//! `.dk-log` and `.dk-logbar`): one body for both, over the lines of
//! `log_buf`.
//!
//! - `LogView`: the lines, drawn as one element: only the rows in view exist.
//!   Mono 12, rows of 18, 8 by 12 in. What went wrong is `bad`, a warning
//!   `warn`, a line of ours `t3`; a filter's words are marked. It follows its
//!   end until it is scrolled up, and again once it is back at the end (24
//!   from it is at it). Lines that pour in draw it four times a second at
//!   most, and nothing draws while none comes. It is a view of its own, so
//!   its lines draw nothing round it again.
//! - `output_box(&state)`: `bg0` in a `line` edge, radius 8, as high as its
//!   words up to 320 (`fill`: all the room it has), Copy in its corner.
//! - `log_view(&state)`: a detail page's log, which fills it.
//! - `LogPane`: the log with its bar: the filter (280), Follow the end,
//!   Times, Wrap long lines, Copy the log and Clear.
//!
//! Drag selects, twice a word, three times a line; ctrl-C or cmd-C copies.
//! With the keys in it: ↑ ↓, Page Up and Down, Home and End.

use crate::log_buf::{LineKind, LogBuf, LogLine};
use crate::part::tone;
use crate::sizes::*;
use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use std::{ops::Range, time::{Duration, Instant}};

/// Four draws a second at most while lines pour in.
const DRAW_EVERY: Duration = Duration::from_millis(250);

/// A place in the lines shown: which, and the byte in it as it is drawn.
type Place = (usize, usize);

pub struct LogView {
    buf: LogBuf,
    /// As high as its words up to `T::PRE_MAX_H`, else all the room it has.
    grows: bool,
    label: SharedString,
    wrap: bool,
    follow: bool,
    off: Point<Pixels>,
    sel: Option<(Place, Place)>,
    held: bool,
    focus: FocusHandle,
    /// Where it was drawn last.
    seen: Seen,
    drawn: Option<Instant>,
    waits: bool,
    _tick: Option<Task<()>>,
    /// The room at the right its Copy takes.
    pad_r: Pixels,
}

#[derive(Clone, Copy, Default)]
struct Seen { bounds: Bounds<Pixels>, ch: Pixels }

impl LogView {
    /// A log that fills what it is put in.
    pub fn new(label: impl Into<SharedString>, cx: &mut Context<Self>) -> Self {
        LogView { buf: LogBuf::new(), grows: false, label: label.into(), wrap: true, follow: true, off: point(px(0.), px(0.)), sel: None, held: false, focus: cx.focus_handle().tab_stop(true).tab_index(0),
            seen: Seen::default(), drawn: None, waits: false, _tick: None, pad_r: T::S_3 }
    }
    /// An output: as high as its words, up to 320.
    pub fn output(label: impl Into<SharedString>, cx: &mut Context<Self>) -> Self { LogView { grows: true, pad_r: PRE_COPY_PAD, ..Self::new(label, cx) } }
    /// With these words in it from the start.
    pub fn with(mut self, text: &str) -> Self { self.buf.append(text, LineKind::Plain); self }

    pub fn buf(&self) -> &LogBuf { &self.buf }
    pub fn focus_handle(&self) -> FocusHandle { self.focus.clone() }
    pub fn follows(&self) -> bool { self.follow }
    pub fn wraps(&self) -> bool { self.wrap }

    /// The words alone, in place of what it had (the same words change nothing).
    pub fn set(&mut self, text: &str, cx: &mut Context<Self>) {
        if self.buf.text(false) == text.strip_suffix('\n').unwrap_or(text) { return; }
        self.buf.clear();
        self.sel = None;
        self.append(text, LineKind::Plain, cx);
    }
    /// A piece of output, as it comes.
    pub fn append(&mut self, text: &str, kind: LineKind, cx: &mut Context<Self>) {
        if text.is_empty() { return; }
        let gone = self.buf.append(text, kind);
        self.gone(gone);
        self.came(cx);
    }
    /// Whole lines.
    pub fn push(&mut self, lines: impl IntoIterator<Item = LogLine>, cx: &mut Context<Self>) {
        let gone = lines.into_iter().map(|l| self.buf.push(l)).sum();
        self.gone(gone);
        self.came(cx);
    }
    pub fn clear(&mut self, cx: &mut Context<Self>) { self.buf.clear(); self.sel = None; self.off = point(px(0.), px(0.)); cx.notify(); }
    /// Only the lines with these words, each marked.
    pub fn set_find(&mut self, t: &str, cx: &mut Context<Self>) {
        let was = self.buf.find().to_string();
        self.buf.set_find(t);
        if self.buf.find() == was { return; }
        self.sel = None;
        self.follow = true;
        cx.notify();
    }
    pub fn set_wrap(&mut self, on: bool, cx: &mut Context<Self>) { self.wrap = on; self.off.x = px(0.); self.sel = None; cx.notify(); }
    pub fn set_times(&mut self, on: bool, cx: &mut Context<Self>) { self.buf.set_times(on); self.sel = None; cx.notify(); }
    /// Go to the end and stay there, or stay where it is.
    pub fn set_follow(&mut self, on: bool, cx: &mut Context<Self>) { self.follow = on; cx.notify(); }

    /// Rows that went off the top: what is in view stays where it is.
    fn gone(&mut self, rows: usize) {
        if rows == 0 { return; }
        self.sel = None;
        if !self.follow { self.off.y = (self.off.y - LOG_ROW * rows as f32).max(px(0.)); }
    }

    /// Something came: draw, but four times a second at most.
    fn came(&mut self, cx: &mut Context<Self>) {
        if self.waits { return; }
        let wait = self.drawn.map(|t| DRAW_EVERY.saturating_sub(cx.background_executor().now().duration_since(t))).unwrap_or_default();
        if wait.is_zero() { self.drawn = Some(cx.background_executor().now()); cx.notify(); return; }
        self.waits = true;
        self._tick = Some(cx.spawn(async move |me: WeakEntity<Self>, cx: &mut AsyncApp| {
            cx.background_executor().timer(wait).await;
            let _ = me.update(cx, |me, cx| { me.waits = false; me.drawn = Some(cx.background_executor().now()); cx.notify(); });
        }));
    }

    fn content(&self) -> Size<Pixels> {
        size(self.seen.ch * self.buf.widest() as f32 + T::S_3 + self.pad_r, LOG_ROW * self.buf.rows() as f32 + T::S_2 * 2.)
    }
    fn range(&self) -> Size<Pixels> {
        let (c, b) = (self.content(), self.seen.bounds.size);
        size(if self.wrap { px(0.) } else { (c.width - b.width).max(px(0.)) }, (c.height - b.height).max(px(0.)))
    }
    fn hold(&mut self) {
        let r = self.range();
        if self.follow { self.off.y = r.height; }
        self.off = point(self.off.x.clamp(px(0.), r.width), self.off.y.clamp(px(0.), r.height));
    }
    /// Move to `to`; back at the end it follows again. True when it moved.
    fn go(&mut self, to: Point<Pixels>, cx: &mut Context<Self>) -> bool {
        let (was, r) = (self.off, self.range());
        self.off = point(to.x.clamp(px(0.), r.width), to.y.clamp(px(0.), r.height));
        self.follow = r.height - self.off.y <= END_SLACK;
        if self.off == was { return false; }
        cx.notify();
        true
    }
    fn go_by(&mut self, d: Point<Pixels>, cx: &mut Context<Self>) -> bool { let to = self.off + d; self.go(to, cx) }

    /// The place under a point of the window.
    fn place(&self, p: Point<Pixels>) -> Option<Place> {
        let b = self.seen.bounds;
        let y = (p.y - b.origin.y - T::S_2 + self.off.y).max(px(0.));
        let row = ((y / LOG_ROW) as usize).min(self.buf.rows().checked_sub(1)?);
        let (k, n) = self.buf.at_row(row)?;
        let (l, _) = self.buf.shown_at(k)?;
        let t = self.buf.drawn(l);
        let seg = segment(&t, self.buf.cols(), n);
        let col = ((p.x - b.origin.x - T::S_3 + self.off.x) / self.seen.ch).max(0.).round() as usize;
        let (mut c, mut i) = (0, seg.end);
        for (at, ch) in t[seg.clone()].char_indices() { if c >= col { i = seg.start + at; break; } c += crate::log_buf::columns(&t[seg.start + at..seg.start + at + ch.len_utf8()]); }
        Some((k, i))
    }

    fn picked(&self) -> Option<(Place, Place)> { self.sel.map(|(a, b)| if a <= b { (a, b) } else { (b, a) }).filter(|(a, b)| a != b) }
    /// The words selected.
    pub fn selected(&self) -> String {
        let Some((a, b)) = self.picked() else { return String::new() };
        (a.0..=b.0).filter_map(|k| {
            let t = self.buf.drawn(self.buf.shown_at(k)?.0);
            let (from, to) = (if k == a.0 { a.1 } else { 0 }, if k == b.0 { b.1 } else { t.len() });
            t.get(from..to).map(str::to_string)
        }).collect::<Vec<_>>().join("\n")
    }

    fn key(&mut self, e: &KeyDownEvent, _: &mut Window, cx: &mut Context<Self>) {
        let (k, m) = (e.keystroke.key.as_str(), &e.keystroke.modifiers);
        let cmd = m.control || m.platform;
        if cmd && !m.alt && !m.shift {
            match k {
                "c" => { let t = self.selected(); if !t.is_empty() { cx.stop_propagation(); cx.write_to_clipboard(ClipboardItem::new_string(t)); } return; }
                "a" => {
                    if let Some(last) = self.buf.shown().checked_sub(1) { let n = self.buf.shown_at(last).map(|(l, _)| self.buf.drawn(l).len()).unwrap_or(0); self.sel = Some(((0, 0), (last, n))); cx.stop_propagation(); cx.notify(); }
                    return;
                }
                _ => {}
            }
        }
        if m.modified() { return; }
        let page = (self.seen.bounds.size.height - LOG_ROW * 2.).max(LOG_ROW);
        let by = match k { "down" => LOG_ROW, "up" => -LOG_ROW, "pagedown" | "space" => page, "pageup" => -page, "home" => -self.content().height, "end" => self.content().height, _ => return };
        cx.stop_propagation();
        self.go_by(point(px(0.), by), cx);
    }
}

/// The bytes of a line's row `n`.
fn segment(t: &str, cols: usize, n: usize) -> Range<usize> {
    let w = crate::log_buf::wraps(t, cols);
    let from = w.get(n).copied().unwrap_or(0) as usize;
    from..w.get(n + 1).map(|&x| x as usize).unwrap_or(t.len())
}

fn kind_colour(k: LineKind) -> Hsla {
    match k { LineKind::Plain => T::t1(), LineKind::Quiet => T::t3(), LineKind::Ok => tone("ok", T::t1()), LineKind::Warn => tone("warn", T::t1()), LineKind::Bad => tone("bad", T::t1()), LineKind::Accent => T::accent() }
}

impl Render for LogView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        div().id("log").role(Role::Log).aria_label(self.label.clone()).track_focus(&self.focus).relative().w_full().map(|d| if self.grows { d } else { d.h_full() })
            .rounded(T::R_CTL).bg(T::bg0()).cursor_text().focus_visible(|s| s.shadow(crate::part::ring_out(T::bg0())))
            .on_key_down(cx.listener(Self::key))
            .child(Lines { view: cx.entity(), grows: self.grows })
    }
}

/// The rows in view, the selection, the marks and the bars.
struct Lines { view: Entity<LogView>, grows: bool }

impl IntoElement for Lines { type Element = Self; fn into_element(self) -> Self { self } }

/// A `ch` of the log's font.
fn ch(window: &Window) -> Pixels {
    let ts = window.text_system();
    ts.ch_advance(ts.resolve_font(&crundi_theme::mono_font()), T::TX_META).unwrap_or(T::TX_META * CH_MONO)
}

impl Element for Lines {
    type RequestLayoutState = ();
    type PrepaintState = (Hitbox, Vec<AnyElement>);
    fn id(&self) -> Option<ElementId> { None }
    fn source_location(&self) -> Option<&'static core::panic::Location<'static>> { None }
    fn request_layout(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, window: &mut Window, cx: &mut App) -> (LayoutId, ()) {
        let mut st = Style::default();
        st.size.width = relative(1.).into();
        if !self.grows { st.size.height = relative(1.).into(); return (window.request_layout(st, None, cx), ()); }
        let view = self.view.clone();
        let id = window.request_measured_layout(st, move |known, avail, window, cx| {
            let w = known.width.unwrap_or(match avail.width { AvailableSpace::Definite(w) => w, _ => T::PAGE_COL });
            let ch = ch(window);
            view.update(cx, |v, _| {
                v.buf.set_cols(if v.wrap { cols(w, v.pad_r, ch) } else { 0 });
                size(w, (LOG_ROW * v.buf.rows() as f32 + T::S_2 * 2.).clamp(PRE_MIN_H, T::PRE_MAX_H))
            })
        });
        (id, ())
    }
    fn prepaint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, bounds: Bounds<Pixels>, _: &mut (), window: &mut Window, cx: &mut App) -> (Hitbox, Vec<AnyElement>) {
        let ch = ch(window);
        let (off, range, content) = self.view.update(cx, |v, _| {
            v.buf.set_cols(if v.wrap { cols(bounds.size.width, v.pad_r, ch) } else { 0 });
            v.seen = Seen { bounds, ch };
            v.hold();
            (v.off, v.range(), v.content())
        });
        let hit = window.insert_hitbox(bounds, HitboxBehavior::Normal);
        let mut bars = vec![];
        for vertical in [true, false] {
            if (if vertical { range.height } else { range.width }) <= px(0.) { continue; }
            let v = self.view.clone();
            let (len, all, at) = if vertical { (bounds.size.height, content.height, off.y) } else { (bounds.size.width, content.width, off.x) };
            let set = move |to: f32, _: &mut Window, cx: &mut App| v.update(cx, |v, cx| { let o = v.off; v.go(if vertical { point(o.x, px(to)) } else { point(px(to), o.y) }, cx); });
            let bar = crate::scrollbar(if vertical { "log-y" } else { "log-x" }, vertical, len.into(), all.into(), at.into(), px(0.), window, cx, set);
            if let Some(bar) = bar {
                let mut e = div().relative().w(bounds.size.width).h(bounds.size.height).child(bar).into_any_element();
                e.layout_as_root(bounds.size.map(AvailableSpace::Definite), window, cx);
                e.prepaint_at(bounds.origin, window, cx);
                bars.push(e);
            }
        }
        (hit, bars)
    }
    fn paint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, bounds: Bounds<Pixels>, _: &mut (), (hit, bars): &mut (Hitbox, Vec<AnyElement>), window: &mut Window, cx: &mut App) {
        window.with_content_mask(Some(ContentMask { bounds }), |window| {
            let rows = self.view.read(cx).rows_in(bounds, self.view.read(cx).focus.is_focused(window));
            for r in &rows.fills { window.paint_quad(quad(r.0, r.1, r.2, Edges::default(), transparent_black(), BorderStyle::Solid)); }
            for (o, text, runs) in rows.texts {
                let l = window.text_system().shape_line(text.into(), T::TX_META, &runs, None);
                let _ = l.paint(o, LOG_ROW, TextAlign::Left, None, window, cx);
            }
        });
        for b in bars { b.paint(window, cx); }
        let (v, h) = (self.view.clone(), hit.clone());
        window.on_mouse_event(move |e: &ScrollEvent, phase, window, cx| {
            if phase != DispatchPhase::Bubble || !h.should_handle_scroll(window) { return; }
            let mut d = e.delta.pixel_delta(LOG_ROW * 2.);
            if e.modifiers.shift && d.x == px(0.) { d = point(d.y, px(0.)); }
            // At its end the page round it goes on.
            if v.update(cx, |v, cx| v.go_by(point(-d.x, -d.y), cx)) { cx.stop_propagation(); }
        });
        let (v, h) = (self.view.clone(), hit.clone());
        window.on_mouse_event(move |e: &MouseDownEvent, phase, window, cx| {
            if phase != DispatchPhase::Bubble || e.button != MouseButton::Left || !h.is_hovered(window) { return; }
            v.update(cx, |v, cx| {
                let Some((k, i)) = v.place(e.position) else { return };
                let t = v.buf.shown_at(k).map(|(l, _)| v.buf.drawn(l)).unwrap_or_default();
                let r = match e.click_count { 1 => i..i, 2 => crate::sel_text::word_at(&t, i), _ => 0..t.len() };
                v.sel = Some(((k, r.start), (k, r.end)));
                v.held = true;
                cx.notify();
            });
        });
        let v = self.view.clone();
        window.on_mouse_event(move |e: &MouseMoveEvent, phase, _, cx| {
            if phase != DispatchPhase::Bubble || !v.read(cx).held || e.pressed_button != Some(MouseButton::Left) { return; }
            v.update(cx, |v, cx| {
                let Some(p) = v.place(e.position) else { return };
                if let Some(s) = v.sel.as_mut() && s.1 != p { s.1 = p; cx.notify(); }
                // Held past an edge: it goes on that way.
                let b = v.seen.bounds;
                let by = if e.position.y < b.top() { -LOG_ROW } else if e.position.y > b.bottom() { LOG_ROW } else { return };
                v.go_by(point(px(0.), by), cx);
            });
        });
        let v = self.view.clone();
        window.on_mouse_event(move |_: &MouseUpEvent, phase, _, cx| if phase == DispatchPhase::Capture && v.read(cx).held { v.update(cx, |v, _| v.held = false); });
    }
}

/// The columns a row has at a width.
fn cols(w: Pixels, pad_r: Pixels, ch: Pixels) -> usize { (((w - T::S_3 - pad_r) / ch).floor() as usize).max(8) }

#[derive(Default)]
struct Painted { fills: Vec<(Bounds<Pixels>, Pixels, Hsla)>, texts: Vec<(Point<Pixels>, String, Vec<TextRun>)> }

impl LogView {
    /// What shows of the rows in `b`.
    fn rows_in(&self, b: Bounds<Pixels>, focused: bool) -> Painted {
        let mut out = Painted::default();
        let first = ((self.off.y - T::S_2) / LOG_ROW).max(0.) as usize;
        let last = (((self.off.y + b.size.height) / LOG_ROW) as usize + 1).min(self.buf.rows());
        let (ch, x0) = (self.seen.ch, b.origin.x + T::S_3 - self.off.x);
        let sel = self.picked().filter(|_| focused);
        let find = self.buf.find();
        let mut row = first;
        while row < last {
            let Some((k, _)) = self.buf.at_row(row) else { break };
            let Some((l, from_row)) = self.buf.shown_at(k) else { break };
            let (t, at_w) = (self.buf.drawn(l), if self.buf.time_of(l) > 0 { l.at.len() + 1 } else { 0 });
            // A line's colours: its time `t3`, its own tone, its tints, the marks' `t1`.
            let base = kind_colour(l.kind);
            let mut cuts: Vec<(Range<usize>, Hsla)> = vec![];
            if at_w > 0 { cuts.push((0..at_w, T::t3())); }
            let hits: Vec<Range<usize>> = l.hits(find).into_iter().map(|r| r.start + at_w..r.end + at_w).collect();
            cuts.extend(l.tints.iter().map(|(r, k)| (r.start + at_w..r.end + at_w, kind_colour(*k))));
            let starts = crate::log_buf::wraps(&t, self.buf.cols());
            for (n, s) in starts.iter().enumerate() {
                let r = from_row + n;
                if r < row { continue; }
                if r >= last { break; }
                let seg = *s as usize..starts.get(n + 1).map(|&x| x as usize).unwrap_or(t.len());
                let y = b.origin.y + T::S_2 + LOG_ROW * r as f32 - self.off.y;
                let cx_of = |i: usize| x0 + ch * crate::log_buf::columns(&t[seg.start..i]) as f32;
                let clip = |r: &Range<usize>| { let (a, z) = (r.start.max(seg.start), r.end.min(seg.end)); (a < z).then_some(a..z) };
                for h in hits.iter().filter_map(&clip) { out.fills.push((Bounds::from_corners(point(cx_of(h.start), y), point(cx_of(h.end), y + LOG_ROW)), R_MARK, T::warn_dim())); }
                if let Some((a, z)) = sel && k >= a.0 && k <= z.0 {
                    let r = if k == a.0 { a.1 } else { 0 }..if k == z.0 { z.1 } else { t.len() };
                    if let Some(p) = clip(&r) { out.fills.push((Bounds::from_corners(point(cx_of(p.start), y), point(cx_of(p.end), y + LOG_ROW)), px(0.), T::selection())); }
                    // An empty line in the middle shows it is in it.
                    else if t.is_empty() && k != z.0 { out.fills.push((Bounds { origin: point(x0, y), size: size(ch, LOG_ROW) }, px(0.), T::selection())); }
                }
                if !t[seg.clone()].trim().is_empty() {
                    out.texts.push((point(x0, y), t[seg.clone()].to_string(), runs(&seg, base, &cuts, &hits)));
                }
            }
            row = from_row + starts.len().max(1);
        }
        out
    }
}

/// The runs of `seg`: `base`, over it the cuts, over them the marks (`t1`).
fn runs(seg: &Range<usize>, base: Hsla, cuts: &[(Range<usize>, Hsla)], hits: &[Range<usize>]) -> Vec<TextRun> {
    let mut edges: Vec<usize> = vec![seg.start, seg.end];
    for r in cuts.iter().map(|c| &c.0).chain(hits) { edges.extend([r.start, r.end].into_iter().filter(|e| seg.contains(e))); }
    edges.sort_unstable();
    edges.dedup();
    edges.windows(2).map(|w| {
        let color = if hits.iter().any(|h| h.contains(&w[0])) { T::t1() } else { cuts.iter().rev().find(|c| c.0.contains(&w[0])).map(|c| c.1).unwrap_or(base) };
        TextRun { len: w[1] - w[0], font: crundi_theme::mono_font(), color, background_color: None, underline: None, strikethrough: None }
    }).collect()
}

/// An output (`LogView::output`), its Copy in the corner.
pub fn output_box(state: &Entity<LogView>) -> OutputBox { OutputBox { state: state.clone(), fill: false, copy: true } }

#[derive(IntoElement)]
pub struct OutputBox { state: Entity<LogView>, fill: bool, copy: bool }

impl OutputBox {
    /// All the room it has (over a `LogView::new`).
    pub fn fill(mut self) -> Self { self.fill = true; self }
    pub fn no_copy(mut self) -> Self { self.copy = false; self }
}

impl RenderOnce for OutputBox {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let OutputBox { state, fill, copy } = self;
        let pad = if copy { PRE_COPY_PAD } else { T::S_3 };
        if state.read(cx).pad_r != pad { state.update(cx, |s, _| s.pad_r = pad); }
        let s = state.clone();
        div().relative().w_full().min_w_0().rounded(T::R_CTL).border_1().border_color(T::line()).bg(T::bg0()).when(fill, |d| d.flex().flex_1().min_h_0())
            .child(state.clone())
            .when(copy, |d| d.child(div().absolute().top(T::S_1).right(T::S_1).rounded(T::R_CTL).bg(T::bg0())
                .child(crate::copy_button(("pre-copy", state.entity_id()), "Copy", move |cx| s.read(cx).buf.text(false)))))
    }
}

/// A detail page's log (`LogView::new`): it fills the page, 12 over it and 16 round it.
pub fn log_view(state: &Entity<LogView>) -> Div {
    div().flex().flex_1().min_h_0().min_w_0().pt(T::S_3).px(T::S_4).pb(T::S_4).child(output_box(state).fill().no_copy())
}

/// The log with its bar.
pub struct LogPane {
    pub log: Entity<LogView>,
    find: Entity<crate::InputState>,
    times: Option<bool>,
    clears: bool,
    _find: Subscription,
    _wait: Option<Task<()>>,
    _log: Subscription,
    follow: bool,
}

/// The filter waits this long after a letter.
const FIND_WAIT: Duration = Duration::from_millis(150);

impl LogPane {
    /// `times`: the lines have one, and a button shows them. `clears`: Clear empties what is shown.
    pub fn new(label: impl Into<SharedString>, times: bool, clears: bool, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let label = label.into();
        let log = cx.new(|cx| LogView::new(label, cx));
        let find = cx.new(|cx| crate::InputState::new(window, cx).placeholder("Filter lines"));
        let sub = cx.subscribe(&find, |me: &mut Self, _, e: &crate::InputEvent, cx| if matches!(e, crate::InputEvent::Change) {
            me._wait = Some(cx.spawn(async move |me: WeakEntity<Self>, cx: &mut AsyncApp| {
                cx.background_executor().timer(FIND_WAIT).await;
                let _ = me.update(cx, |me, cx| { let t = me.find.read(cx).value().to_string(); me.log.update(cx, |l, cx| l.set_find(&t, cx)); });
            }));
        });
        // The bar draws again for Follow alone, never for a line.
        let watch = cx.observe(&log, |me: &mut Self, l, cx| { let f = l.read(cx).follow; if f != me.follow { me.follow = f; cx.notify(); } });
        LogPane { log, find, times: times.then_some(false), clears, _find: sub, _wait: None, _log: watch, follow: true }
    }
}

impl Render for LogPane {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let (wrap, find) = (self.log.read(cx).wrap, self.find.clone());
        let l = self.log.clone();
        div().size_full().min_h_0().flex().flex_col()
            .child(div().flex().flex_none().items_center().gap(T::S_1).min_w_0().pt(T::S_2).pb(T::S_2).pl(T::S_4).pr(T::S_3).border_b_1().border_color(T::line())
                // Esc takes the filter's words away before it closes anything.
                .child(div().w(LOG_FILTER_W).min_w_0().mr(T::S_1).capture_key_down(cx.listener(|me, e: &KeyDownEvent, window, cx| {
                    if e.keystroke.key != "escape" || me.find.read(cx).value().is_empty() { return; }
                    cx.stop_propagation();
                    me.find.update(cx, |f, cx| f.set_value("", window, cx));
                    me._wait = None;
                    me.log.update(cx, |l, cx| l.set_find("", cx));
                })).child(crate::input(&find).prefix(div().flex().flex_none().text_color(T::t3()).child(crate::icon(IconName::Funnel, T::IC))).cleanable(true)))
                .child(crate::icon_toggle("follow", IconName::ArrowDown, "Follow the end", self.follow).on_click(cx.listener(|me, _, _, cx| { let on = !me.follow; me.log.update(cx, |l, cx| l.set_follow(on, cx)); })))
                .when_some(self.times, |d, on| d.child(crate::icon_toggle("times", IconName::Clock, "Times", on).on_click(cx.listener(move |me, _, _, cx| { me.times = Some(!on); me.log.update(cx, |l, cx| l.set_times(!on, cx)); cx.notify(); }))))
                .child(crate::icon_toggle("wrap", IconName::CornerDownLeft, "Wrap long lines", wrap).on_click(cx.listener(move |me, _, _, cx| { me.log.update(cx, |l, cx| l.set_wrap(!wrap, cx)); cx.notify(); })))
                .child(crate::bar_space())
                .child(crate::icon_button("copy", IconName::Copy, "Copy the log").on_click(move |_, _, cx| { let t = l.read(cx).buf.text(true); crate::copy_text(t, "", cx); }))
                .when(self.clears, |d| d.child(crate::icon_button("clear", IconName::X, "Clear").on_click(cx.listener(|me, _, _, cx| me.log.update(cx, |l, cx| l.clear(cx)))))))
            .child(log_view(&self.log))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use std::{cell::RefCell, rc::Rc};

    fn put(v: &mut LogView, n: usize, cx: &mut Context<LogView>) { v.push((0..n).map(|i| LogLine::new(&format!("line {i}"), LineKind::Plain)), cx); }

    #[gpui::test]
    fn it_follows_only_from_the_end(cx: &mut TestAppContext) {
        let (v, cx) = cx.add_window_view(|_, cx| LogView::new("Log", cx));
        v.update(cx, |v, cx| { v.seen.bounds.size = size(px(400.), px(200.)); v.seen.ch = px(7.2); put(v, 100, cx); v.hold(); });
        v.update(cx, |v, cx| {
            let end = v.range().height;
            assert_eq!(v.off.y, end);
            assert!(!v.go_by(point(px(0.), px(10.)), cx), "at its end the page round it scrolls");
            assert!(v.go_by(point(px(0.), px(-300.)), cx));
            assert!(!v.follow);
            put(v, 10, cx);
            v.hold();
            assert_eq!(v.off.y, end - px(300.), "scrolled up, what is read stays");
            v.go_by(point(px(0.), px(9999.)), cx);
            assert!(v.follow, "back at the end it follows again");
        });
    }

    #[gpui::test]
    fn four_draws_a_second_while_lines_pour_in(cx: &mut TestAppContext) {
        let (v, cx) = cx.add_window_view(|_, cx| LogView::new("Log", cx));
        let n = Rc::new(RefCell::new(0));
        let k = n.clone();
        let _s = cx.update(|_, cx| cx.observe(&v, move |_, _| *k.borrow_mut() += 1));
        for _ in 0..100 {
            v.update(cx, |v, cx| put(v, 5, cx));
            cx.executor().advance_clock(Duration::from_millis(10));
            cx.run_until_parked();
        }
        let got = *n.borrow();
        assert!((3..=5).contains(&got), "{got} draws in a second");
        cx.executor().advance_clock(Duration::from_secs(5));
        cx.run_until_parked();
        assert!(*n.borrow() <= got + 1, "and none while no line comes");
    }

    #[gpui::test]
    fn what_is_selected_is_copied(cx: &mut TestAppContext) {
        let (v, cx) = cx.add_window_view(|_, cx| LogView::new("Log", cx).with("one two\n\nthree"));
        v.update(cx, |v, _| {
            v.sel = Some(((2, 3), (0, 4)));
            assert_eq!(v.selected(), "two\n\nthr");
        });
    }

    #[core::prelude::v1::test]
    fn a_rows_runs_cover_it() {
        let r = runs(&(4..20), T::t1(), &[(0..6, T::t3()), (8..10, T::bad())], &[9..12]);
        assert_eq!(r.iter().map(|r| r.len).collect::<Vec<_>>(), vec![2, 2, 1, 1, 2, 8]);
        assert_eq!(r.iter().map(|r| r.len).sum::<usize>(), 16);
        assert_eq!((r[0].color, r[2].color, r[3].color), (T::t3(), T::bad(), T::t1()));
    }
}
