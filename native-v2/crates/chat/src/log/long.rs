//! A long message folded (next-2.md C, the web's `.cc-user` fold): a user's
//! bubble of more than `T::LONG_OVER` drawn lines (its line breaks and its
//! wrapping at the width it has) shows its first `T::LONG_TO`, cut clean at
//! a line's foot, and its Show more / Show less (`w::fold_more`) under them,
//! inside the bubble. Everywhere a user's bubble is drawn: the log (a
//! panel's, the Director's chat, a parked pane's, a panel window's) and an
//! agent's transcript.
//!
//! `Long` is a measured leaf: it shapes the text itself, once per message,
//! width and text size (`Memo`), so the list knows the row's height when it
//! lays it out (never a frame drawn open, then folded: no jump); the text
//! and the control are then laid out as roots in its bounds. Folded, only
//! the shown lines are laid out and painted (F40): the body is made from
//! the text up to where its sixth drawn line ends at that width (kept in
//! the memo), the same bytes as the whole text's start, so its hits and a
//! selection keep their offsets; it is clipped at the fold all the same, and
//! its hits too (`Hit::clip`), so nothing past it is hovered or pressed. The
//! row's text is the whole text: a selection over it, and Copy, give all of
//! it.
//!
//! Open or folded is the chat's, on this client (`Shared::long`: every log
//! of the chat and its panel windows the same), kept while the chat is
//! open, never saved; an update of the message keeps it. Opening keeps the
//! bubble's top where it is (a log following its end stops there, and
//! follows again once read to the end); Show less brings the bubble's top
//! into view if it was above. Nothing runs while idle: the fold is decided
//! in layout, from the memo.

use super::{text::Hit, LogView};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use std::{cell::{Cell, RefCell}, rc::Rc};

/// One message's shaping, at the widths it was laid out at (a few: the
/// list's probe and its width), and the lines it drew last.
#[derive(Default)]
pub(crate) struct MemoIn { seen: RefCell<Vec<Seen>>, drawn: Cell<usize>, faded: Cell<Option<Bounds<Pixels>>> }
pub(crate) type Memo = Rc<MemoIn>;

impl MemoIn {
    /// The lines the message drew last (0: not drawn yet).
    pub(crate) fn lines(&self) -> usize { self.drawn.get() }
    /// Where the last shown line fades out (folded), as last laid out.
    #[cfg(test)]
    pub(crate) fn faded(&self) -> Option<Bounds<Pixels>> { self.faded.get() }
}

/// A shaping at one width: its drawn lines, its widest line, and where the
/// `LONG_TO`th drawn line ends (the text's length if it has no more).
#[derive(Clone)]
struct Seen { text: SharedString, wrap: Option<Pixels>, size: Pixels, lines: usize, width: Pixels, cut: usize }

/// How many widths a message keeps its shaping for.
const KEEP: usize = 4;

/// Folded: more than `LONG_OVER` lines.
pub(crate) fn folds(lines: usize) -> bool { lines > T::LONG_OVER }

/// The lines shown: the first `LONG_TO` of a folded message, else all.
pub(crate) fn shown(lines: usize, open: bool) -> usize { if folds(lines) && !open { T::LONG_TO } else { lines } }

pub(crate) struct Long {
    /// Makes the body: the text up to a byte, drawn as the log draws it.
    pub(crate) make: Make,
    /// The body made for this frame (in prepaint: whole, or only the shown lines).
    pub(crate) body: Option<AnyElement>,
    /// What the body draws, and its runs (None: one run in the inherited style).
    pub(crate) text: SharedString,
    pub(crate) runs: Option<Vec<TextRun>>,
    pub(crate) open: bool,
    pub(crate) scale: f32,
    pub(crate) more: AnyElement,
    pub(crate) memo: Memo,
    /// The log's hits, to clip the body's to what is shown.
    pub(crate) hits: Option<Rc<RefCell<Vec<Hit>>>>,
    /// The bubble's ground, which the last shown line fades into (the web's mask on .cc-fold-text).
    pub(crate) ground: Hsla,
}

/// What the layout found: the text's size and line height, the control's width.
pub(crate) struct Lay { size: Pixels, lh: Pixels, runs: Rc<Vec<TextRun>> }

fn seen(memo: &MemoIn, text: &SharedString, runs: &[TextRun], size: Pixels, lh: Pixels, wrap: Option<Pixels>, window: &mut Window) -> Seen {
    let mut all = memo.seen.borrow_mut();
    if let Some(i) = all.iter().position(|s| s.wrap == wrap && s.size == size && s.text == *text) {
        let s = all.remove(i);
        all.insert(0, s.clone());
        return s;
    }
    let lines = window.text_system().shape_text(text.clone(), size, runs, wrap, None).unwrap_or_default();
    let n = lines.iter().map(|l| l.wrap_boundaries().len() + 1).sum::<usize>().max(1);
    let width = lines.iter().fold(px(0.), |w, l| w.max(l.size(lh).width)).ceil();
    let s = Seen { text: text.clone(), wrap, size, lines: n, width, cut: cut_of(&lines, text, T::LONG_TO) };
    all.insert(0, s.clone());
    all.truncate(KEEP);
    s
}

/// Where the `keep`th drawn line of `text` (shaped as `lines`) ends: the
/// start of the next one, less the line break that ends a hard line; the
/// whole text if it has no more lines.
fn cut_of(lines: &[WrappedLine], text: &str, keep: usize) -> usize {
    let (mut start, mut n) = (0usize, 0usize);
    for l in lines {
        let lay = &l.unwrapped_layout;
        for b in l.wrap_boundaries.iter() {
            n += 1;
            if n == keep { return (start + lay.runs[b.run_ix].glyphs[b.glyph_ix].index).min(text.len()); }
        }
        n += 1;
        if n == keep { return (start + l.len()).min(text.len()); }
        start += l.len() + 1;
    }
    text.len()
}

/// The body for a text cut at a byte (`text.len()`: whole).
pub(crate) type Make = Rc<dyn Fn(usize) -> AnyElement>;

/// A plain text's body (in the inherited style), cut at a byte.
pub(crate) fn plain(text: &SharedString) -> Make {
    let t = text.clone();
    Rc::new(move |cut| if cut >= t.len() { t.clone().into_any_element() } else { SharedString::from(t[..cut].to_string()).into_any_element() })
}

impl IntoElement for Long {
    type Element = Self;
    fn into_element(self) -> Self { self }
}

impl Element for Long {
    type RequestLayoutState = Lay;
    /// Folded: the text's shown part, and where its last line fades (None: open).
    type PrepaintState = Option<(Bounds<Pixels>, Option<Bounds<Pixels>>)>;
    fn id(&self) -> Option<ElementId> { None }
    fn source_location(&self) -> Option<&'static core::panic::Location<'static>> { None }
    fn request_layout(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, window: &mut Window, _: &mut App) -> (LayoutId, Lay) {
        // As StyledText takes its size and line height (TextLayout::layout).
        let style = window.text_style();
        let size = style.font_size.to_pixels(window.rem_size());
        let lh = window.pixel_snap(style.line_height.to_pixels(size.into(), window.rem_size()));
        let runs = Rc::new(self.runs.clone().unwrap_or_else(|| vec![style.to_run(self.text.len())]));
        let more_w = w::fold_more_w(self.open, self.scale, style.font(), window);
        let (memo, text, open, r) = (self.memo.clone(), self.text.clone(), self.open, runs.clone());
        let id = window.request_measured_layout(Style::default(), move |known, avail, window, _| {
            let wrap = known.width.or(match avail.width { AvailableSpace::Definite(w) => Some(w), _ => None });
            let s = seen(&memo, &text, &r, size, lh, wrap, window);
            let mut h = lh * shown(s.lines, open) as f32;
            let mut wd = s.width;
            if folds(s.lines) { h += T::LONG_BTN_H; wd = wd.max(more_w); }
            gpui::size(wd, h)
        });
        (id, Lay { size, lh, runs })
    }
    fn prepaint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, bounds: Bounds<Pixels>, l: &mut Lay, window: &mut Window, cx: &mut App) -> Self::PrepaintState {
        let s = seen(&self.memo, &self.text, &l.runs, l.size, l.lh, Some(bounds.size.width), window);
        self.memo.drawn.set(s.lines);
        let th = l.lh * shown(s.lines, self.open) as f32;
        let tb = Bounds { origin: bounds.origin, size: gpui::size(bounds.size.width, th) };
        let from = self.hits.as_ref().map(|h| h.borrow().len());
        // Folded: only what is shown is laid out and painted (F40).
        let cut = if folds(s.lines) && !self.open { s.cut } else { self.text.len() };
        let mut body = (self.make)(cut);
        body.layout_as_root(gpui::size(AvailableSpace::Definite(bounds.size.width), AvailableSpace::MinContent), window, cx);
        window.with_content_mask(Some(ContentMask { bounds: tb }), |window| body.prepaint_at(bounds.origin, window, cx));
        self.body = Some(body);
        self.memo.faded.set(None);
        if !folds(s.lines) { return None; }
        if !self.open && let (Some(h), Some(k)) = (&self.hits, from) {
            for x in h.borrow_mut().iter_mut().skip(k) { x.clip = Some(tb); }
        }
        // Folded: its last shown line fades out (web, Android), painted once with the rest. (Kept with this
        // element: the memo is the message's, which the list's measuring of it at another width shares.)
        let fade = (!self.open).then(|| Bounds { origin: point(tb.left(), tb.bottom() - l.lh), size: gpui::size(tb.size.width, l.lh) });
        self.memo.faded.set(fade);
        self.more.layout_as_root(AvailableSpace::min_size(), window, cx);
        self.more.prepaint_at(point(bounds.left(), tb.bottom()), window, cx);
        Some((tb, fade))
    }
    fn paint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, bounds: Bounds<Pixels>, _: &mut Lay, folded: &mut Self::PrepaintState, window: &mut Window, cx: &mut App) {
        let clip = folded.map_or(bounds, |(tb, _)| tb);
        if let Some(body) = self.body.as_mut() { window.with_content_mask(Some(ContentMask { bounds: clip }), |window| body.paint(window, cx)); }
        if let Some((_, Some(f))) = *folded {
            let clear = Hsla { a: 0., ..self.ground };
            // A layer of its own: in one layer (the log draws in one, w::layer) quads go under the text, whatever
            // the order they were painted in; a layer over it comes after it.
            window.paint_layer(f, |window| window.paint_quad(fill(f, linear_gradient(180., linear_color_stop(clear, 0.), linear_color_stop(self.ground, 1.)))));
        }
        if folded.is_some() { self.more.paint(window, cx); }
    }
}

/// `body` (drawing `text`) folded if long: `key` names the message in the
/// chat (the control's id is `long-<key>`, the driver's `log-fold <key>`);
/// `ix`: its row in the log's list (None: drawn outside it).
pub(crate) fn fold(v: &LogView, key: &str, ix: Option<usize>, text: SharedString, runs: Option<Vec<TextRun>>, make: Make, fs: f32, hits: bool, cx: &mut Context<LogView>) -> AnyElement {
    let open = v.store.read(cx).log.long.contains(key);
    let memo = v.ui.long.borrow_mut().entry(key.to_string()).or_default().clone();
    let k = key.to_string();
    let more = w::fold_more(SharedString::from(format!("long-{key}")), open, fs)
        .on_click(cx.listener(move |v, _, _, cx| toggle(v, &k, ix, cx)))
        .into_any_element();
    // (Both its places draw the user's bubble on bg3: the log's and an agent's transcript.)
    Long { make, body: None, text, runs, open, scale: fs, more, memo, hits: hits.then(|| v.hits.clone()), ground: T::bg3() }.into_any_element()
}

/// Show more / Show less on the message `key` (row `ix` of the list).
pub(crate) fn toggle(v: &mut LogView, key: &str, ix: Option<usize>, cx: &mut Context<LogView>) {
    let open = !v.store.read(cx).log.long.contains(key);
    let was = ix.and_then(|i| v.list.bounds_for_item(i));
    let vb = v.list.viewport_bounds();
    let following = v.list.is_following_tail();
    let k = key.to_string();
    v.store.update(cx, |st, cx| {
        if open { st.log.long.insert(k.clone()); } else { st.log.long.remove(&k); }
        st.remeasure(&k);
        cx.notify();
    });
    if let (Some(i), Some(b)) = (ix, was) {
        let top = ListOffset { item_ix: i, offset_in_item: px(0.) };
        if open && following && b.top() >= vb.top() {
            // Its top stays where it is; the log follows again at its end.
            v.list.scroll_to(top);
            v.list.scroll_by(vb.top() - b.top());
        } else if !open && b.top() < vb.top() {
            v.list.scroll_to(top);
        }
    }
    cx.notify();
}

/// Open a folded message (a jump to it: its whole text is what is looked for).
pub(crate) fn open(v: &mut LogView, key: &str, ix: Option<usize>, cx: &mut Context<LogView>) {
    let long = v.ui.long.borrow().get(key).is_some_and(|m| folds(m.lines()));
    if long && !v.store.read(cx).log.long.contains(key) { toggle(v, key, ix, cx); }
}

/// The driver's view of a message's fold (None: not drawn yet).
pub(crate) fn state(v: &LogView, key: &str, cx: &App) -> Option<serde_json::Value> {
    let n = v.ui.long.borrow().get(key).map(|m| m.lines()).filter(|n| *n > 0)?;
    let open = v.store.read(cx).log.long.contains(key);
    Some(serde_json::json!({ "lines": n, "folded": folds(n) && !open, "long": folds(n), "open": open, "shown": shown(n, open), "control": format!("long-{key}") }))
}

#[cfg(test)]
#[allow(dead_code)]
#[path = "../../../testkit/src/overlap.rs"]
pub(super) mod overlap;

#[cfg(test)]
mod tests {
    //! next-2.md C: 10 lines stay, 11 fold; by wrapping too, and again on a
    //! resize; open stays open through an update; Copy gives all of it. By
    //! measured bounds (the texts as GPUI laid them out).
    use super::overlap::{find, texts, Laid};
    use super::{plain, Long, Memo};
    use crate::store::ChatStore;
    use crundi_theme::T;
    use crundi_widgets as w;
    use gpui::{div, prelude::*, px, relative, size, Bounds, Context, Entity, IntoElement, Pixels, Render, SharedString, TestAppContext, VisualTestContext, Window};
    use serde_json::json;
    use std::{cell::{Cell, RefCell}, rc::Rc};

    /// A user's bubble as the log draws it, its fold opened by its control.
    struct Bubble { text: SharedString, open: Rc<Cell<bool>>, memo: Memo, at: Rc<RefCell<Vec<Bounds<Pixels>>>> }
    impl Render for Bubble {
        fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            let open = self.open.get();
            let o = self.open.clone();
            let more = w::fold_more("long-u1", open, 1.).on_click(cx.listener(move |_, _, _, cx| { o.set(!o.get()); cx.notify(); })).into_any_element();
            let at = self.at.clone();
            div().size_full().p(T::S_4).flex().flex_col().text_size(T::TX).line_height(relative(T::LH)).on_children_prepainted(move |b, _, _| *at.borrow_mut() = b)
                .child(div().flex().justify_end().child(div().max_w(relative(0.85)).px(T::S_3).py(T::S_2).bg(T::bg3())
                    .text_size(T::TX).line_height(relative(T::LH))
                    .child(Long { make: plain(&self.text), body: None, text: self.text.clone(), runs: None, open, scale: 1., more, memo: self.memo.clone(), hits: None, ground: T::bg3() })))
                .child(div().child("Under the bubble"))
        }
    }

    fn lines(n: usize) -> String { (1..=n).map(|i| format!("line {i}")).collect::<Vec<_>>().join("\n") }

    fn window(cx: &mut TestAppContext, text: String, w: f32) -> (Entity<Bubble>, &mut VisualTestContext) {
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); w::init(cx); });
        let (v, vcx) = cx.add_window_view(move |_, _| Bubble { text: text.into(), open: Rc::new(Cell::new(false)), memo: Memo::default(), at: Default::default() });
        vcx.simulate_resize(size(px(w), px(900.)));
        (v, vcx)
    }

    /// The bubble's text, the control's words if any, the line under, the bubble's height.
    fn look(v: &Entity<Bubble>, cx: &mut VisualTestContext) -> (Laid, Option<Laid>, Laid, Pixels) {
        let all = texts(cx);
        let body = all.iter().find(|t| t.text.starts_with("line 1") || t.text.starts_with("word")).cloned().expect("the bubble's text");
        let more = all.iter().find(|t| t.text == "Show more" || t.text == "Show less").cloned();
        let under = find(&all, "Under the bubble").clone();
        let h = v.read_with(cx, |b, _| b.at.borrow()[0].size.height);
        (body, more, under, h)
    }

    #[gpui::test]
    fn ten_lines_stay_and_eleven_fold_to_six(cx: &mut TestAppContext) {
        let (v, vcx) = window(cx, lines(10), 800.);
        let (body, more, under, h) = look(&v, vcx);
        let lh = body.at.size.height / body.lines as f32;
        assert_eq!(body.lines, 10);
        assert!(more.is_none(), "10 lines: no Show more");
        assert_eq!(h, lh * 10. + T::S_2 * 2., "10 lines: all of them");
        assert!(under.at.top() >= body.at.bottom());
        assert!(v.read_with(vcx, |b, _| b.memo.faded()).is_none(), "10 lines: nothing fades");

        let (v, vcx) = window(&mut *vcx, lines(11), 800.);
        let (body, more, under, h) = look(&v, vcx);
        let more = more.expect("11 lines: Show more");
        assert_eq!(v.read_with(vcx, |b, _| b.memo.lines()), 11);
        // F40: folded, only the six shown lines are laid out (and painted), the text's own start.
        assert_eq!((body.lines, body.text.as_str()), (6, lines(6).as_str()), "folded: the six shown lines alone laid out");
        assert_eq!(more.text, "Show more");
        // Six lines, cut at the sixth's foot; the control under them, inside the bubble.
        assert_eq!(h, lh * 6. + T::LONG_BTN_H + T::S_2 * 2., "11 lines: six and the control");
        let cut = body.at.top() + lh * 6.;
        assert!(more.at.top() >= cut && more.at.bottom() <= cut + T::LONG_BTN_H, "the control ({:?}) in its 44 under the sixth line ({cut:?})", more.at);
        assert!(under.at.top() >= cut + T::LONG_BTN_H + T::S_2, "what is under the bubble is under it: {:?}", under.at);
        // F17: the sixth line fades out (web, Android): over it, all of it, and no more.
        let f = v.read_with(vcx, |b, _| b.memo.faded()).expect("folded: the sixth line fades");
        assert_eq!((f.top(), f.bottom(), f.left(), f.size.width), (cut - lh, cut, body.at.left(), f.size.width));
        assert!(f.size.width >= body.at.size.width, "the fade spans the line ({:?} vs {:?})", f, body.at);
    }

    #[gpui::test]
    fn wrapping_counts_and_a_resize_folds_or_opens_it(cx: &mut TestAppContext) {
        // One paragraph, no line break: a few lines wide, many narrow.
        let para = (1..=60).map(|i| format!("word{i}")).collect::<Vec<_>>().join(" ");
        let (v, vcx) = window(cx, para, 1400.);
        // (A text's `lines` are the ones it was given; its drawn ones are its
        // height over the line's, the one-line text under the bubble's.)
        let (body, more, under, h) = look(&v, vcx);
        let lh = under.at.size.height;
        let drawn = |b: &Laid| (b.at.size.height / lh).round() as usize;
        assert!(drawn(&body) > 1 && drawn(&body) <= T::LONG_OVER && more.is_none(), "wide: {} lines, not folded", drawn(&body));
        assert_eq!(h, lh * drawn(&body) as f32 + T::S_2 * 2.);
        vcx.simulate_resize(size(px(360.), px(900.)));
        let (body, more, _, h) = look(&v, vcx);
        let n = v.read_with(vcx, |b, _| b.memo.lines());
        assert!(n > T::LONG_OVER && more.is_some(), "narrow: {n} lines, folded");
        // F40: of a wrapped paragraph too, only what the six shown lines hold is laid out.
        assert_eq!(drawn(&body), 6, "narrow, folded: the body laid out is six lines ({:?})", body.at);
        assert!(body.text.len() < (1..=60).map(|i| format!("word{i}")).collect::<Vec<_>>().join(" ").len(), "…cut, not the whole paragraph");
        assert_eq!(h, lh * 6. + T::LONG_BTN_H + T::S_2 * 2.);
        vcx.simulate_resize(size(px(1400.), px(900.)));
        let (_, more, _, _) = look(&v, vcx);
        assert!(more.is_none(), "wide again: not folded");
    }

    #[gpui::test]
    fn show_more_opens_it_whole_and_an_update_keeps_it_open(cx: &mut TestAppContext) {
        let (v, vcx) = window(cx, lines(20), 800.);
        let (body, more, _, _) = look(&v, vcx);
        let lh = body.at.size.height / body.lines as f32;
        vcx.simulate_click(more.expect("folded").at.center(), Default::default());
        let (body, more, under, h) = look(&v, vcx);
        assert_eq!(more.as_ref().map(|m| m.text.as_str()), Some("Show less"));
        assert_eq!(h, lh * 20. + T::LONG_BTN_H + T::S_2 * 2., "open: all 20 lines and the control");
        assert!(more.unwrap().at.top() >= body.at.bottom() && under.at.top() >= body.at.bottom() + T::LONG_BTN_H);
        // The message changes (an update): still open.
        v.update(vcx, |b, cx| { b.text = lines(21).into(); cx.notify(); });
        let (body, more, _, _) = look(&v, vcx);
        assert_eq!((body.lines, more.map(|m| m.text)), (21, Some("Show less".to_string())));
    }

    #[gpui::test]
    fn the_chat_keeps_a_message_open_through_its_update_and_copy_gives_it_all(cx: &mut TestAppContext) {
        let store = cx.new(|cx| ChatStore::new("c1", cx));
        let long = lines(30);
        let history = json!({ "type": "ui-history", "id": "c1", "session": { "id": "c1", "state": "idle", "messages": [
            { "id": "u1", "kind": "user", "text": long },
        ] } });
        store.update(cx, |s, cx| { s.apply_batch(&[history.clone()], cx); s.log.long.insert("u1".into()); });
        // The same chat again (a reconnect's history), and the message changed.
        let again = json!({ "type": "ui-history", "id": "c1", "session": { "id": "c1", "state": "idle", "messages": [
            { "id": "u1", "kind": "user", "text": lines(31) },
        ] } });
        store.update(cx, |s, cx| s.apply_batch(&[again], cx));
        store.read_with(cx, |s, _| {
            assert!(s.log.long.contains("u1"), "still open");
            let n = s.rows[0].text.len();
            assert_eq!(super::super::selected_text(&s.rows, (0, 0, 0), (0, 0, n)), lines(31), "Copy: the whole text, past the fold");
        });
    }
}
