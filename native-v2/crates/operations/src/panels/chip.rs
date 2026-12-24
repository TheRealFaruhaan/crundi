//! The top bar's chips, their fold and the chip's popover (redesign-8-3.md
//! 8.4; the web's paintChips, applyChipRoom, mountChipFace, openPop,
//! popShow, paintPopList; widgets.css `.wf-chip`, `.wf-card--pop`).
//!
//! A chip's value is an entity of its own (`ChipVal`) and each chip a view
//! (`ChipView`) that observes only it: a new value draws that chip again,
//! never the panels' state (the tab, the panes, the docks). The bar's item
//! observes `ChipsSig`, told only when the chips' shape changes (which are
//! chips, their words, "approve", the open popover).
//!
//! The popover is a layer of the window (`PopLayer`): it hangs at its chip
//! (or at "Widgets n"), no dark layer; Esc and a press outside close it and
//! the focus goes back to the chip.

use super::*;
use crundi_theme::{IconName, T};
use gpui::prelude::FluentBuilder as _;

/// A dotted path into a value (a chip's value).
pub fn path_get<'a>(v: &'a Value, path: &str) -> Option<&'a Value> {
    if path.is_empty() { return Some(v); }
    path.split('.').try_fold(v, |cur, p| cur.get(p))
}

/// A chip's value as text: at most 60 characters, objects as JSON.
pub fn chip_text(v: Option<&Value>) -> String {
    let t = match v { None | Some(Value::Null) => String::new(), Some(Value::String(x)) => x.clone(), Some(o) => o.to_string() };
    t.chars().take(60).collect()
}

/// A chip's tone from its value (the web's toneOf): `chip.tone` maps the
/// value at its path to a tone, else its `else`; only the design system's
/// tones count (ok, warn, bad, info a coloured dot; default, muted the plain one).
pub fn chip_tone(w: &Value, value: &Value) -> String {
    let Some(t) = w.get("chip").and_then(|c| c.get("tone")).filter(|t| t.get("map").is_some_and(|m| m.is_object())) else { return String::new() };
    let key = path_get(value, t.get("path").and_then(|p| p.as_str()).unwrap_or("")).filter(|k| !k.is_null());
    let key = key.map(|k| match k { Value::String(x) => x.clone(), o => o.to_string() });
    let tone = key.and_then(|k| t["map"].get(&k).cloned()).unwrap_or_else(|| t.get("else").cloned().unwrap_or(Value::Null));
    let tone = match tone { Value::String(x) => x, Value::Null => String::new(), o => o.to_string() };
    if ["ok", "warn", "bad", "info", "default", "muted"].contains(&tone.as_str()) { tone } else { String::new() }
}

// ─── The values, each its own entity ───

/// A chip's value as shown: its text and tone.
#[derive(Default, Clone, PartialEq)]
pub(crate) struct ChipVal { pub text: String, pub tone: String }

/// The bar's signal: the chips' shape changed.
pub(crate) struct ChipsSig;

#[derive(Default)]
struct ChipsG {
    vals: HashMap<String, Entity<ChipVal>>,
    views: HashMap<String, Entity<ChipView>>,
    sig: String,
    sig_e: Option<Entity<ChipsSig>>,
    layer: Option<Entity<PopLayer>>,
    /// Where each chip and the fold were last drawn (the popover hangs there).
    at: HashMap<String, Bounds<Pixels>>,
    fold_at: Option<Bounds<Pixels>>,
    focus: HashMap<String, FocusHandle>,
    fold_focus: Option<FocusHandle>,
    /// A native face's width when it was drawn last, for the fold's measure.
    face_w: HashMap<String, f32>,
}
impl Global for ChipsG {}

/// A chip whose face changed (a native widget read, or read anew): that
/// chip alone is drawn again.
pub(crate) fn redraw(id: &str, cx: &mut App) {
    if let Some(v) = cx.try_global::<ChipsG>().and_then(|g| g.views.get(id).cloned()) { v.update(cx, |_, cx| cx.notify()); }
}

/// At the screen's init: the bar's signal and the popover's layer.
pub(crate) fn init(cx: &mut App) {
    let sig = cx.new(|_| ChipsSig);
    let st = state(cx);
    let layer = cx.new(|cx| PopLayer { focus: cx.focus_handle(), shown: String::new(), back: None, _sub: cx.observe(&st, |_, _, cx| cx.notify()) });
    let g = cx.default_global::<ChipsG>();
    g.sig_e = Some(sig);
    g.layer = Some(layer.clone());
    crundi_shell::register_overlay(cx, layer.into());
}

/// The signal the bar's item watches.
pub(crate) fn sig(cx: &App) -> Entity<ChipsSig> { cx.global::<ChipsG>().sig_e.clone().expect("chips init") }

/// A chip's value now.
pub(crate) fn value(id: &str, cx: &App) -> ChipVal {
    cx.try_global::<ChipsG>().and_then(|g| g.vals.get(id)).map(|e| e.read(cx).clone()).unwrap_or_default()
}

/// The values the driver sees: id -> (text, tone).
pub(crate) fn values(cx: &App) -> (HashMap<String, String>, HashMap<String, String>) {
    let mut t = HashMap::new();
    let mut n = HashMap::new();
    if let Some(g) = cx.try_global::<ChipsG>() {
        for (id, e) in &g.vals { let v = e.read(cx); t.insert(id.clone(), v.text.clone()); n.insert(id.clone(), v.tone.clone()); }
    }
    (t, n)
}

/// A new value: only its chip (and the popover's list, when open) draws again.
pub(crate) fn set_value(id: &str, v: ChipVal, cx: &mut App) {
    let e = cx.try_global::<ChipsG>().and_then(|g| g.vals.get(id).cloned());
    match e {
        Some(e) => {
            if *e.read(cx) == v { return; }
            e.update(cx, |x, cx| { *x = v; cx.notify(); });
        }
        None => {
            let e = cx.new(|_| v);
            cx.default_global::<ChipsG>().vals.insert(id.to_string(), e);
            // A chip that had no value entity drew without one.
            if let Some(cv) = cx.global::<ChipsG>().views.get(id).cloned() { cv.update(cx, |_, cx| cx.notify()); }
        }
    }
    if rd(cx, |st| st.pop_list) { if let Some(l) = cx.global::<ChipsG>().layer.clone() { l.update(cx, |_, cx| cx.notify()); } }
}

/// Signed out, or another project: no values.
pub(crate) fn clear_values(cx: &mut App) {
    if cx.has_global::<ChipsG>() { let g = cx.global_mut::<ChipsG>(); g.vals.clear(); g.views.clear(); g.focus.clear(); g.at.clear(); }
}

/// The widgets in the top bar now.
pub(crate) fn chip_list(cx: &App) -> Vec<Value> {
    let (p, list) = rd(cx, |st| (st.project.clone(), st.widgets.clone()));
    let live = live_chats(&p, cx);
    list.into_iter().filter(|w| place_of(w, &live) == "chip").collect()
}

/// After every change to the state: the bar is told only when the chips'
/// shape changed (not for a value, which is the chip's own).
pub(crate) fn sync_sig(cx: &mut App) {
    if cx.try_global::<ChipsG>().is_none_or(|g| g.sig_e.is_none()) { return; }
    let list = chip_list(cx);
    let (pop, pop_list, project) = rd(cx, |st| (st.pop.clone(), st.pop_list, st.project.clone()));
    let mut sig = format!("{project}|{pop}|{pop_list}");
    for w in &list {
        let label = w.get("chip").map(|c| s(c, "label")).unwrap_or_default();
        sig.push_str(&format!("|{}:{}:{}:{}:{}:{}", s(w, "id"), s(w, "title"), label, flag(w, "needsGrant"), flag(w, "chipLive"), s(w, "kind")));
    }
    let g = cx.global::<ChipsG>();
    if g.sig == sig { return; }
    let (e, views) = (g.sig_e.clone(), g.views.values().cloned().collect::<Vec<_>>());
    cx.global_mut::<ChipsG>().sig = sig;
    if let Some(e) = e { e.update(cx, |_, cx| cx.notify()); }
    for v in views { v.update(cx, |_, cx| cx.notify()); }
}

pub(crate) fn load_chip_value(wv: &Value, cx: &mut App) {
    let Some(chip) = wv.get("chip").filter(|c| c.is_object()) else { return };
    let source = s(chip, "source");
    if source.is_empty() { return; }
    let path = s(chip, "path");
    let id = s(wv, "id");
    let p = with(cx, |st| st.project.clone());
    let q = format!("/api/widgets/data?project={}&id={}&source={}", enc(&p), enc(&id), enc(&source));
    let wv2 = wv.clone();
    crundi_shell::call(cx, move |api| api.get(&q), move |r, cx| {
        let Ok(d) = r else { return };
        let entry = if ok_of(&d) { d.get("data").and_then(|x| x.get(&source)).and_then(|e| e.get("value")) } else { None };
        let text = chip_text(entry.and_then(|v| path_get(v, &path)));
        let tone = entry.map(|v| chip_tone(&wv2, v)).unwrap_or_default();
        set_value(&id, ChipVal { text, tone }, cx);
    });
}

// ─── The popover's steps ───

/// A chip's widget in the popover.
pub(crate) fn open_pop(id: &str, cx: &mut App) { with(cx, |st| { st.pop = id.to_string(); st.pop_list = false; }); bump(cx); }
/// The list of the top bar's widgets ("Widgets n", "All top bar widgets").
pub(crate) fn open_list(cx: &mut App) { with(cx, |st| { st.pop.clear(); st.pop_list = true; }); bump(cx); }
pub(crate) fn close_pop(cx: &mut App) {
    if rd(cx, |st| st.pop.is_empty() && !st.pop_list) { return; }
    with(cx, |st| { st.pop.clear(); st.pop_list = false; });
    bump(cx);
}

// ─── A chip ───

/// What a chip shows: a status dot of its tone, the label `t3`, the value
/// mono `t1`, "approve" while it waits; or a face (a complex widget's
/// `data-chip` page, 24 high, 16 to 238 wide; a native widget's face, as
/// wide as it is: its width is given as less than 0).
fn chip_el(base: SharedString, wv: &Value, v: &ChipVal, open: bool, face: Option<(AnyElement, f32)>) -> Stateful<Div> {
    let id = s(wv, "id");
    let grant = flag(wv, "needsGrant");
    let label = wv.get("chip").map(|c| s(c, "label")).filter(|l| !l.is_empty()).unwrap_or_else(|| s(wv, "title"));
    let tip = format!("{}{}", s(wv, "title"), if grant { ", waiting for your approval" } else { "" });
    let dot = |c: Hsla| div().flex_none().size(T::CHIP_DOT).rounded_full().bg(c);
    let shown_face = face.as_ref().is_some_and(|(_, w)| *w != 0.);
    let d = div().id(base).relative().flex().flex_none().items_center().gap(T::GAP_6).max_w(T::CHIP_MAX).h(T::H_SM)
        .px(if shown_face { T::S_2 } else { T::CHIP_PX })
        .rounded(T::R_CTL).border_1().border_color(T::line()).text_size(T::TX_META).text_color(T::t2()).whitespace_nowrap().cursor_pointer()
        .role(Role::Button).aria_label(SharedString::from(tip.clone()))
        .when(open, |d| d.bg(T::bg3())).when(!open, |d| d.hover(|d| d.bg(T::bg2()).border_color(T::line_2())))
        .focus_visible(|s| s.border_color(T::accent()));
    let d = if shown_face {
        d
    } else {
        d.when(!v.tone.is_empty(), |d| d.child(dot(match v.tone.as_str() { "ok" => T::ok(), "warn" => T::warn(), "bad" => T::bad(), "info" => T::t2(), _ => T::t3() })))
            .child(div().flex_shrink(1.).min_w_0().truncate().text_color(T::t3()).child(label))
            .when(!v.text.is_empty(), |d| d.child(div().flex_shrink(1.).min_w_0().truncate().font_family(T::MONO_DS).text_color(T::t1()).child(v.text.clone())))
            .when(grant, |d| d.child(badge("approve", "warn")))
    };
    let _ = id;
    // The face: shown when it said its width; else kept out of sight, 16 wide, to say it.
    d.when_some(face, |d, (el, w)| if w < 0. {
        d.child(div().relative().flex_none().h(T::CHIP_FACE_H).max_w(T::CHIP_FACE_MAX).overflow_hidden().child(el))
    } else if w > 0. {
        d.child(div().relative().flex_none().h(T::CHIP_FACE_H).w(px(w.clamp(f32::from(T::PANELS_FACE_MIN), f32::from(T::CHIP_FACE_MAX)))).overflow_hidden().child(el))
    } else {
        d.child(div().absolute().top_0().left_0().w(T::PANELS_FACE_MIN).h(T::CHIP_FACE_H).invisible().overflow_hidden().child(el))
    }).child(w::find::label_mark(tip))
}

/// The face of a complex widget (its `data-chip` page): one of the five
/// pages, as long as it is in the bar and not folded.
fn face_of(wv: &Value, project: &str, cx: &mut App) -> Option<(AnyElement, f32)> {
    if !flag(wv, "chipLive") || flag(wv, "needsGrant") { return None; }
    let id = s(wv, "id");
    // A native widget's face (`doc.chip_view`): drawn by crundi-native-widgets
    // over the widget's one host; it takes no press, the chip does.
    if is_native(wv) {
        let face = super::host::chip_face(&alias_of(project, &id, cx), &id, cx)?;
        let i = id.clone();
        let el = div().relative().h_full().flex().items_center().child(face)
            .child(canvas(move |b, _, cx| { cx.default_global::<ChipsG>().face_w.insert(i.clone(), f32::from(b.size.width)); }, |_, _, _, _| {}).absolute().inset_0())
            .into_any_element();
        return Some((el, -1.));
    }
    let key = key_of("chip", project, &id, cx);
    let page = ensure_view(&key, cx)?;
    let w = rd(cx, |st| st.views.get(&key).map(|v| v.chip_w).unwrap_or(0.));
    let k = key.clone();
    let el = div().relative().size_full()
        .child(div().absolute().inset_0().size_full().child(page.view))
        .child(canvas(move |b, _, cx| seen_box(&k, b, cx), |_, _, _, _| {}).absolute().inset_0().size_full())
        // The press is the chip's, not the page's.
        .child(div().id(SharedString::from(format!("wg-chip-{id}-cover"))).absolute().inset_0().occlude().cursor_pointer()
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .on_click({ let id = id.clone(); move |_, _, cx| press(&id, cx) }))
        .into_any_element();
    Some((el, w))
}

fn press(id: &str, cx: &mut App) { if rd(cx, |st| st.pop == id) { close_pop(cx) } else { open_pop(id, cx) } }

/// One chip, drawn again for its own value only.
pub(crate) struct ChipView { id: String, focus: FocusHandle, _sub: Option<Subscription> }

impl ChipView {
    fn of(id: &str, cx: &mut App) -> Entity<ChipView> {
        if let Some(v) = cx.try_global::<ChipsG>().and_then(|g| g.views.get(id).cloned()) { return v; }
        let val = cx.try_global::<ChipsG>().and_then(|g| g.vals.get(id).cloned());
        let id2 = id.to_string();
        let v = cx.new(|cx| ChipView { id: id2, focus: cx.focus_handle(), _sub: val.map(|e| cx.observe(&e, |_, _, cx| cx.notify())) });
        let f = v.read(cx).focus.clone();
        let g = cx.default_global::<ChipsG>();
        g.views.insert(id.to_string(), v.clone());
        g.focus.insert(id.to_string(), f);
        v
    }
}

impl Render for ChipView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("widget-chip");
        // A value made after this view: follow it from now.
        if self._sub.is_none() {
            if let Some(e) = cx.try_global::<ChipsG>().and_then(|g| g.vals.get(&self.id).cloned()) { self._sub = Some(cx.observe(&e, |_, _, cx| cx.notify())); }
        }
        let Some(wv) = rd(cx, |st| by_id(st, &self.id)) else { return div().into_any_element() };
        let project = rd(cx, |st| st.project.clone());
        let open = rd(cx, |st| st.pop == self.id);
        let v = value(&self.id, cx);
        let face = face_of(&wv, &project, cx);
        let id = self.id.clone();
        let (i1, i2) = (id.clone(), id.clone());
        chip_el(SharedString::from(format!("wg-chip-{id}")), &wv, &v, open, face)
            .track_focus(&self.focus)
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .on_click(move |_, _, cx| press(&i1, cx))
            .on_key_down(move |e: &KeyDownEvent, _, cx| if matches!(e.keystroke.key.as_str(), "enter" | "space") { cx.stop_propagation(); press(&i2, cx) })
            .child(canvas(move |b, _, cx| { cx.default_global::<ChipsG>().at.insert(id.clone(), b); }, |_, _, _, _| {}).absolute().inset_0())
            .into_any_element()
    }
}

/// The top bar's chips (.wf-chips, the web's paintChips): one per widget
/// placed there, 28 high, a hairline, up to 260; a press opens its
/// popover. Folded by the bar's fit (step 1) into one "Widgets n" whose
/// press opens the popover at its list, with a `warn` dot while a folded
/// one waits; the folded chips draw nothing and their faces' pages go.
/// Step 1 is told what folding gives back: both forms are drawn hidden and
/// measured. None when no widget is a chip.
pub fn chips(_window: &mut Window, cx: &mut App) -> Option<AnyElement> {
    crundi_core::driver::rendered("widget-chips");
    let (p, pop, pop_list) = rd(cx, |st| (st.project.clone(), st.pop.clone(), st.pop_list));
    let chips = chip_list(cx);
    if chips.is_empty() { super::host::faces_kept(&[], cx); crundi_shell::fold_saves(1, px(0.), cx); return None; }
    let folded = crundi_shell::top_fold(cx).chips;
    // The native faces the bar shows: folded, none; the rest let go of their widgets.
    let natives: Vec<(String, String)> = if folded { vec![] } else {
        chips.iter().filter(|w| is_native(w) && flag(w, "chipLive") && !flag(w, "needsGrant")).map(|w| { let id = s(w, "id"); (alias_of(&p, &id, cx), id) }).collect()
    };
    super::host::faces_kept(&natives, cx);
    // Folded: their faces run nothing.
    if folded {
        let faces: Vec<String> = rd(cx, |st| st.views.iter().filter(|(_, v)| v.frame == "chip").map(|(k, _)| k.clone()).collect());
        if !faces.is_empty() { cx.defer(move |cx| for k in &faces { release(k, cx); with(cx, |st| st.views.remove(k)); }); }
    }
    let wait = chips.iter().any(|w| flag(w, "needsGrant"));
    let n = chips.len();
    let fold_of = |id: &'static str, open: bool| div().id(id).relative().flex().flex_none().items_center().gap(T::GAP_6).h(T::H_SM).px(T::S_3)
        .rounded(T::R_CTL).border_1().border_color(T::line()).text_size(T::TX_META).text_color(T::t3()).cursor_pointer()
        .when(open, |d| d.bg(T::bg3())).when(!open, |d| d.hover(|d| d.bg(T::bg2())))
        .when(wait, |d| d.child(w::status_dot("warn", false)))
        .child("Widgets").child(div().font_family(T::MONO_DS).text_color(T::t1()).child(n.to_string()));
    let shown: AnyElement = if folded {
        let tip = if wait { "Widgets, one waiting for your approval" } else { "Widgets" };
        let f = cx.try_global::<ChipsG>().and_then(|g| g.fold_focus.clone()).unwrap_or_else(|| { let f = cx.focus_handle(); cx.default_global::<ChipsG>().fold_focus = Some(f.clone()); f });
        let open = pop_list || !pop.is_empty();
        w::tip(fold_of("shl-chipfold", open).track_focus(&f).role(Role::Button).aria_label(SharedString::from(tip))
            .child(canvas(|b, _, cx| { cx.default_global::<ChipsG>().fold_at = Some(b); }, |_, _, _, _| {}).absolute().inset_0())
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .on_click(|_, _, cx| if rd(cx, |st| st.pop_list || !st.pop.is_empty()) { close_pop(cx) } else { open_list(cx) }), tip).into_any_element()
    } else {
        let mut row = div().flex().flex_none().items_center().gap(T::GAP_6);
        for wv in &chips { row = row.child(ChipView::of(&s(wv, "id"), cx)); }
        row.into_any_element()
    };
    // What step 1 gives back: the row less the fold, both drawn hidden
    // (items_start: a column stretches its children to the widest).
    let widths: Rc<std::cell::Cell<[f32; 2]>> = Default::default();
    let probe = |k: usize, el: AnyElement, ws: Rc<std::cell::Cell<[f32; 2]>>| div().flex().flex_none().child(el)
        .child(canvas(move |b, _, _| { let mut a = ws.get(); a[k] = f32::from(b.size.width); ws.set(a); }, |_, _, _, _| {}).absolute().inset_0());
    let mut mrow = div().flex().flex_none().items_center().gap(T::GAP_6);
    for wv in &chips {
        let id = s(wv, "id");
        let fw = if is_native(wv) { cx.try_global::<ChipsG>().and_then(|g| g.face_w.get(&id).copied()).unwrap_or(0.) }
            else { rd(cx, |st| st.views.get(&key_of("chip", &p, &id, cx)).map(|v| v.chip_w).unwrap_or(0.)) };
        let face = (flag(wv, "chipLive") && !flag(wv, "needsGrant") && fw > 0.).then(|| (div().into_any_element(), fw));
        mrow = mrow.child(chip_el(SharedString::from(format!("wg-chip-m-{id}")), wv, &value(&id, cx), false, face));
    }
    let w2 = widths.clone();
    let hidden = div().absolute().top_0().left_0().invisible().flex().flex_col().items_start()
        .child(probe(0, mrow.into_any_element(), widths.clone()))
        .child(probe(1, fold_of("shl-chipfold-m", false).into_any_element(), widths.clone()))
        .child(canvas(move |_, _, cx| { let a = w2.get(); if a[0] > 0. { crundi_shell::fold_saves(1, px((a[0] - a[1]).max(0.)), cx); } }, |_, _, _, _| {}).size_0());
    Some(div().relative().flex().flex_none().items_center().child(shown).child(hidden).into_any_element())
}

// ─── The popover ───

/// The chip's popover over the window (`.wf-card--pop`): under its chip,
/// its right edge on the chip's, 440 wide. A widget: its head (title,
/// meta, "All top bar widgets", "…", Close) over the widget, 560 high. The
/// list: every top-bar widget with its value or "approve", then All
/// widgets (the Widgets tab), as tall as its rows up to 560. And the
/// driver's look at an inline card.
pub(crate) struct PopLayer { focus: FocusHandle, shown: String, back: Option<FocusHandle>, _sub: Subscription }

impl Render for PopLayer {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let (pop, pop_list, preview, project) = rd(cx, |st| (st.pop.clone(), st.pop_list, st.preview.clone(), st.project.clone()));
        let now = if pop_list { "\u{1}list".to_string() } else { pop.clone() };
        // Opened: the keys come here; closed: back to the chip (or the fold).
        if now != self.shown {
            if now.is_empty() {
                if let Some(b) = self.back.take() { if self.focus.is_focused(window) { window.focus(&b, cx); } }
            } else {
                if self.shown.is_empty() {
                    let g = cx.try_global::<ChipsG>();
                    let folded = crundi_shell::top_fold(cx).chips;
                    self.back = g.and_then(|g| if folded { g.fold_focus.clone() } else { g.focus.get(&pop).cloned() });
                }
                window.focus(&self.focus, cx);
            }
            self.shown = now.clone();
        }
        if now.is_empty() && preview.1.is_empty() { return div().into_any_element(); }
        crundi_core::driver::rendered("widget-pop");
        let vp = window.viewport_size();
        let mut root = div().absolute().top_0().left_0().w(vp.width).h(vp.height);
        if !now.is_empty() {
            let (at, fold_at) = cx.try_global::<ChipsG>().map(|g| (g.at.get(&pop).copied(), g.fold_at)).unwrap_or((None, None));
            let folded = crundi_shell::top_fold(cx).chips;
            let trig = if folded { fold_at } else if pop_list { fold_at.or(at) } else { at };
            let pop_w = T::PANELS_POP_W.min(vp.width - T::S_3 * 2.);
            let top = trig.map(|b| b.bottom() + T::S_1).unwrap_or(T::TOPBAR_H + T::S_2);
            let pop_h = T::PANELS_POP_H.min(vp.height - top - T::S_3);
            let right = trig.map(|b| b.right()).unwrap_or(vp.width - T::S_3).min(vp.width - T::S_3).max(pop_w + T::S_3);
            let mut card = card().id("wg-pop").occlude().absolute().top(top).left(right - pop_w).w(pop_w)
                .role(Role::Dialog).border_color(T::line_2()).shadow(T::shadow_float())
                .track_focus(&self.focus)
                .on_key_down(|e: &KeyDownEvent, _, cx| if e.keystroke.key == "escape" && w::menu_opener(cx).is_none() { cx.stop_propagation(); close_pop(cx) })
                .on_mouse_down_out(move |e: &MouseDownEvent, _, cx| {
                    // A menu opened in it closes first; the trigger closes it itself.
                    if w::menu_opener(cx).is_some() || trig.is_some_and(|t| t.contains(&e.position)) { return; }
                    close_pop(cx)
                });
            match rd(cx, |st| by_id(st, &pop)).filter(|_| !pop_list) {
                Some(wv) => {
                    let id = s(&wv, "id");
                    let key = key_of("pop", &project, &id, cx);
                    let h = head_now(&key, &id, cx);
                    let tools = vec![
                        w::row_icon_button("wg-pop-back", IconName::ChevronLeft, "All top bar widgets").on_click(|_, _, cx| open_list(cx)).into_any_element(),
                        more_button("wg-pop", &id, At::Pop),
                        w::row_icon_button("wg-pop-x", IconName::X, "Close").on_click(|_, _, cx| close_pop(cx)).into_any_element(),
                    ];
                    card = card.h(pop_h).aria_label(SharedString::from(h.title.clone()))
                        .child(head("wg-pop", &h.title, h.grant, &h.meta, None, tools))
                        .child(div().flex().flex_col().flex_1().min_h_0().child(body(&project, &id, &At::Pop, pop_h - T::PANELS_HEAD_H, window, cx)));
                }
                None => {
                    let mut list = div().id("wg-pop-list").flex().flex_col().gap(T::S_05).px(T::S_1).pb(T::S_1).min_h_0().overflow_y_scroll();
                    for (i, wv) in chip_list(cx).iter().enumerate() {
                        let id = s(wv, "id");
                        let (title, label) = (s(wv, "title"), wv.get("chip").map(|c| s(c, "label")).unwrap_or_default());
                        let v = value(&id, cx);
                        let grant = flag(wv, "needsGrant");
                        let tip = format!("{title}{}", if grant { ", waiting for your approval" } else { "" });
                        list = list.child(w::pressable_row(("wg-pop-row", i), Some(IconName::LayoutGrid), title.clone(), "", "", false, false)
                            .aria_label(SharedString::from(tip))
                            .when(!v.text.is_empty(), |d| d.child(div().flex().flex_shrink(1.).min_w_0().max_w(T::PANELS_VALUE_MAX).ml_auto().truncate().font_family(T::MONO_DS).text_size(T::TX).text_color(T::t2())
                                .when(!label.is_empty() && label != title, |d| d.child(div().flex_none().font_family(T::SANS).text_color(T::t3()).child(format!("{label}\u{a0}"))))
                                .child(v.text.clone())))
                            .when(grant, |d| d.child(div().flex_none().when(v.text.is_empty(), |d| d.ml_auto()).child(badge("approve", "warn"))))
                            .on_click(move |_, _, cx| open_pop(&id, cx)));
                    }
                    list = list.child(w::pressable_row("wg-pop-all", Some(IconName::LayoutGrid), "All widgets", "", "", false, false)
                        .child(div().ml_auto().text_color(T::t3()).child(w::icon(IconName::ChevronRight, T::IC_ROW)))
                        .on_click(|_, _, cx| { close_pop(cx); crate::compat::show_tab(cx, "panels"); }));
                    card = card.max_h(pop_h).aria_label(SharedString::from("Widgets"))
                        .child(head("wg-pop", "Widgets", false, "", None, vec![w::row_icon_button("wg-pop-x", IconName::X, "Close").on_click(|_, _, cx| close_pop(cx)).into_any_element()]))
                        .child(list);
                }
            }
            root = root.child(card);
        }
        if !preview.1.is_empty() {
            let c = inline_card(&preview.0, &preview.1, &preview.2, window, cx);
            root = root.child(div().absolute().top(T::TOPBAR_H + T::SP_48).left((vp.width - T::PANELS_POP_W - T::SP_48) / 2.).w(T::PANELS_POP_W + T::SP_48)
                .p(T::SP_16).rounded(T::R_CARD).bg(T::bg1()).child(c));
        }
        deferred(anchored().position(point(px(0.), px(0.))).child(root)).with_priority(1).into_any_element()
    }
}
