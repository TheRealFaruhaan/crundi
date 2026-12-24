//! One frame of a widget, the same card at every place (`redesign-8-3.md`
//! 8.1 to 8.3; the web's `headParts`, `createView`, `syncDock`, `inlineNode`;
//! DS › Widgets, Slot frames; `src/design-system/widgets.css`).
//!
//! The card (dock, inline, the chip's popover): `bg2` under a `line` edge,
//! radius 12. Its head, 36: the grid icon 14 `t3`, the title 13/500 `t1`
//! (a button when it folds the card), "approve" while it waits, the meta 12
//! mono `t3` (it gives way first), then row icon buttons ("…", the place's
//! own, Close). Its body: a native widget (the host's `body`), or the
//! widget's web page, or one of its states:
//!
//! - loading: nothing; the body keeps its last height;
//! - wants more: the warn line (what it asks for, Approve, Not now) over the
//!   widget, which goes on with what it may do;
//! - failed: "This widget could not be loaded: …" and Retry;
//! - did not start (a web page that never said ready in 8 s): the web's
//!   words and Retry, said once, not a clock.
//!
//! The workbench pane has the panel header (the workbench's) and this body;
//! the tab its own bar (tab.rs). "…" by place, in the web's order, through
//! `more_rows`; a pick goes to the server as the web's (`/api/widgets/user`).

use super::*;
use crundi_theme::{IconName, T};
use gpui::prelude::FluentBuilder as _;

// ─── widgets.css sizes the theme has no name for yet (N moves them into the
// theme with the PANELS_* ones, redesign-8-3.md 12, turn 9) ───

/// `.wf-head`: the card's head.
pub(crate) const HEAD_H: Pixels = px(36.);
/// `.wf-badge`: 20 high, 6 in, radius 6.
pub(crate) const BADGE_H: Pixels = px(20.);
pub(crate) const BADGE_PX: Pixels = px(6.);
/// A chat body this wide or wider has its dock beside the messages.
pub(crate) const DOCK_SIDE_AT: Pixels = px(900.);
/// Beside the messages: 400 wide, at most 42% of the body.
pub(crate) const DOCK_SIDE_W: Pixels = px(400.);
pub(crate) const DOCK_SIDE_SHARE: f32 = 0.42;
/// Above the messages: at most 44% of the body (`.wf-dock`).
pub(crate) const DOCK_SHARE: f32 = 0.44;
/// The least a dock's frame is given (the web's maxHeight floor).
pub(crate) const DOCK_MIN: Pixels = px(120.);
/// `.wf-tab__bar`: the Widgets tab's bar.
pub(crate) const BAR_H: Pixels = px(40.);
/// `.wf-tab__side`: Checks and History, at most this wide.
pub(crate) const SIDE_MAX: Pixels = px(920.);
/// A web page that has not said ready in this long did not start.
pub const STALL: Duration = Duration::from_secs(8);

// ─── Where a frame is ───

/// Where a frame is drawn: its copy's key, the native host's place, and the
/// place's "…".
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum At { Tab, Cell, Dock(String), Inline(String), Pop }

impl At {
    /// The copy's frame in its key ("tab", "cell", "dock:<chat>", "inline:<chat>", "pop").
    pub fn frame(&self) -> String {
        match self { At::Tab => "tab".into(), At::Cell => "cell".into(), At::Dock(c) => format!("dock:{c}"), At::Inline(c) => format!("inline:{c}"), At::Pop => "pop".into() }
    }
    /// The place's word for its menu ("tab", "cell", "dock", "inline", "pop").
    pub fn word(&self) -> &'static str {
        match self { At::Tab => "tab", At::Cell => "cell", At::Dock(_) => "dock", At::Inline(_) => "inline", At::Pop => "pop" }
    }
    pub fn place(&self) -> host::Place {
        match self { At::Tab => host::Place::Tab, At::Cell => host::Place::Cell, At::Dock(_) => host::Place::Dock, At::Inline(_) => host::Place::Inline, At::Pop => host::Place::Pop }
    }
    /// As tall as its content (a dock, an inline card).
    fn auto(&self) -> bool { matches!(self, At::Dock(_) | At::Inline(_)) }
    fn tag(&self) -> String { self.frame().replace(':', "-") }
}

// ─── Pure rules (unit-tested) ───

/// Kept after the task (the stored word stays "pinned").
pub fn kept(w: &Value) -> bool { s(w, "lifecycle") == "pinned" }

/// A native widget (drawn by the host, no web page).
pub fn is_native(w: &Value) -> bool { s(w, "kind") == "native" }

/// Move to's rows: the places it can sit, the current one ticked (the web's
/// moveRows): dock only for a widget with a chat; a place not movable
/// (inline) first. Ids "slot:<place>".
pub fn move_rows(w: &Value) -> Vec<w::MenuRow> {
    let (labels, values, cur) = slot_options(w);
    labels.iter().zip(values.iter()).enumerate().map(|(i, (l, v))| w::MenuRow::item(format!("slot:{v}"), *l).on(i == cur)).collect()
}

/// A frame's "…" by place, in the web's order (redesign-8-3.md 8.2): Move
/// to (its places in place), Collapse or Expand (dock), Open as a pane
/// (inline), Open in the Widgets tab, Keep (not inline: it is part of the
/// transcript), Mute sounds (native only). The cell's are the same rows,
/// at the head of the panel's own.
pub fn more_rows(w: &Value, at: &str, muted: bool) -> Vec<w::MenuRow> {
    let mut rows = vec![w::MenuRow::item("move", "Move to…").icon(IconName::MoveHorizontal).more(
        std::iter::once(w::MenuRow::title("Move to")).chain(move_rows(w)).collect())];
    if at == "dock" {
        let folded = flag(w, "collapsed");
        rows.push(w::MenuRow::item("fold", if folded { "Expand" } else { "Collapse" }).icon(if folded { IconName::ChevronDown } else { IconName::ChevronUp }));
    }
    if at == "inline" { rows.push(w::MenuRow::item("pane", "Open as a pane").icon(IconName::Maximize2)); }
    rows.push(w::MenuRow::item("tab", "Open in the Widgets tab").icon(IconName::LayoutGrid));
    if at != "inline" { rows.push(w::MenuRow::item("keep", "Keep").icon(IconName::Star).desc("Keep after the task").switch(kept(w))); }
    if is_native(w) { rows.push(w::MenuRow::item("mute", "Mute sounds").icon(IconName::VolumeX).switch(muted)); }
    rows
}

/// A value at a dotted path of the data the frame has ("source.path"): the
/// first part names the source.
fn read_path<'a>(data: &'a Value, path: &str) -> Option<&'a Value> {
    let path = path.trim();
    let (src, rest) = path.split_once('.').unwrap_or((path, ""));
    let e = data.get(src)?;
    path_get(e.get("value")?, rest)
}

/// The meta beside a widget's title, from the data its frame has (the web's
/// metaFrom): a template ("{{task.done|int}} of {{task.total}}") or
/// `{ source, path, format }`; "" while nothing it names is there. One line,
/// at most 80 characters.
pub fn meta_from(w: &Value, data: &Value, now: i64) -> String {
    let fmt = |v: &Value, f: &str| crundi_core::nw_format::format(v, f, now, &chrono::Local);
    let out = match w.get("meta") {
        Some(Value::String(m)) => {
            let (mut out, mut any, mut rest) = (String::new(), false, m.as_str());
            while let Some(a) = rest.find("{{") {
                let Some(b) = rest[a..].find("}}") else { break };
                out.push_str(&rest[..a]);
                let inner = &rest[a + 2..a + b];
                let (p, f) = inner.split_once('|').map(|(p, f)| (p.trim(), f.trim())).unwrap_or((inner.trim(), ""));
                if let Some(v) = read_path(data, p).filter(|v| !v.is_null()) { any = true; out.push_str(&fmt(v, f)); }
                rest = &rest[a + b + 2..];
            }
            out.push_str(rest);
            if !any && m.contains("{{") { return String::new(); }
            out
        }
        Some(m @ Value::Object(_)) if !s(m, "source").is_empty() => {
            let Some(v) = data.get(s(m, "source")).and_then(|e| e.get("value")).and_then(|v| path_get(v, &s(m, "path"))).filter(|v| !v.is_null()) else { return String::new() };
            fmt(v, &s(m, "format"))
        }
        _ => return String::new(),
    };
    out.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(80).collect()
}

/// The dock's place in a chat body this wide: beside the messages from 900.
pub fn dock_beside(body_w: Pixels) -> bool { body_w >= DOCK_SIDE_AT }

/// The dock's width beside the messages: 400, at most 42% of the body.
pub fn dock_side_width(body_w: Pixels) -> Pixels { DOCK_SIDE_W.min(body_w * DOCK_SIDE_SHARE) }

/// A docked frame's most: above the messages 44% of the body, beside them
/// the column (less its card head and insets), never under 120.
pub fn dock_max(body_h: Pixels, beside: bool) -> Pixels {
    let h = if beside { body_h } else { body_h * DOCK_SHARE };
    (h - HEAD_H - T::S_2 * 2.).max(DOCK_MIN)
}

// ─── The parts ───

/// `.wf-badge`: "approve" (warn), "error" (bad), "global".
pub(crate) fn badge(text: impl Into<SharedString>, tone: &str) -> Div {
    let (bg, fg) = match tone { "warn" => (T::warn_dim(), T::warn()), "bad" => (T::bad_dim(), T::bad()), _ => (T::bg3(), T::t2()) };
    div().flex().flex_none().items_center().h(BADGE_H).px(BADGE_PX).rounded(T::R_ITEM).bg(bg).text_color(fg)
        .text_size(T::TX_META).line_height(relative(1.)).whitespace_nowrap().child(text.into())
}

/// `.wf-alert`: a failure (`bad`, the warning icon) or what a widget asks
/// for (`warn`, the shield): the words, then a list, then small buttons.
pub(crate) fn alert(id: impl Into<ElementId>, warn: bool, text: impl Into<SharedString>, list: Vec<(String, String)>, acts: Vec<AnyElement>) -> Stateful<Div> {
    let text: SharedString = text.into();
    let mut main = div().flex().flex_col().flex_1().min_w_0()
        .child(div().text_color(T::t1()).child(text.clone()));
    if !list.is_empty() {
        let mut l = div().flex().flex_col().gap(T::S_1).mt(T::GAP_6);
        for (what, detail) in list {
            l = l.child(div().flex().flex_col().gap(T::S_05).min_w_0()
                .child(div().text_size(T::TX_META).text_color(T::t2()).child(what))
                .when(!detail.is_empty(), |d| d.child(div().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t1()).child(detail))));
        }
        main = main.child(l);
    }
    if !acts.is_empty() { main = main.child(div().flex().flex_wrap().items_center().gap(T::S_2).mt(T::S_2).children(acts)); }
    div().id(id.into()).role(if warn { Role::Status } else { Role::Alert }).aria_label(text)
        .flex().flex_none().items_start().gap(T::S_2).min_w_0().mx(T::S_3).my(T::S_2).p(T::S_2).rounded(T::R_CTL)
        .bg(if warn { T::warn_dim() } else { T::bad_dim() }).text_size(T::TX_DESC).line_height(relative(1.45))
        .child(div().flex_none().mt(T::S_05).text_color(if warn { T::warn() } else { T::bad() })
            .child(w::icon(if warn { IconName::Shield } else { IconName::TriangleAlert }, T::ICON_MD)))
        .child(main)
}

/// The card head (`.wf-head`). `fold`: the title folds the card (a dock).
pub(crate) fn head(base: &str, title: &str, grant: bool, meta: &str, fold: Option<Rc<dyn Fn(&mut Window, &mut App)>>, tools: Vec<AnyElement>) -> Div {
    let title = SharedString::from(if title.is_empty() { "Widget".to_string() } else { title.to_string() });
    let t = div().id(SharedString::from(format!("{base}-t"))).flex_shrink(1.).min_w_0().truncate()
        .text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child(title.clone());
    let t = match fold.clone() { Some(f) => t.cursor_pointer().rounded(T::R_KEY).on_click(move |_, w, cx| f(w, cx)).into_any_element(), None => t.into_any_element() };
    // "approve" brings the approval line into view: a folded card opens first.
    let unfold = fold.clone();
    div().flex().flex_none().items_center().gap(T::S_2).h(HEAD_H).min_w_0().pl(T::S_3).pr(T::S_1).text_color(T::t1())
        .child(div().flex_none().text_color(T::t3()).child(w::icon(IconName::LayoutGrid, T::ICON_MD)))
        .child(t)
        .when(grant, |d| d.child(w::tip(div().id(SharedString::from(format!("{base}-grant"))).cursor_pointer().child(badge("approve", "warn"))
            .on_click(move |_, w, cx| { if let Some(f) = &unfold { f(w, cx); } }), "Waiting for your approval: show what it asks for")))
        .when(!meta.is_empty(), |d| d.child(div().min_w_0().truncate().flex_shrink(1000.)
            .font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(meta.to_string())))
        .child(div().flex().flex_none().items_center().gap(T::S_05).ml_auto().children(tools))
}

/// The card (`.wf-card`): `bg2` under a `line` edge, radius 12.
pub(crate) fn card() -> Div {
    div().relative().flex().flex_col().min_w_0().min_h_0().overflow_hidden().rounded(T::R_CARD).border_1().border_color(T::line()).bg(T::bg2()).text_color(T::t1())
}

// ─── The body ───

/// What a frame's head says of its widget now: its title, "approve", meta.
pub(crate) struct HeadNow { pub title: String, pub grant: bool, pub meta: String }

pub(crate) fn head_now(key: &str, id: &str, cx: &App) -> HeadNow {
    let wv = rd(cx, |st| by_id(st, id));
    let f = frame_info(key, cx);
    let title = wv.as_ref().map(|w| s(w, "title")).filter(|t| !t.is_empty()).or_else(|| Some(f.title.clone()).filter(|t| !t.is_empty())).unwrap_or_else(|| "Widget".into());
    let meta = if !f.own_meta.is_empty() { f.own_meta.clone() } else { wv.as_ref().map(|w| meta_of(w, key, cx)).unwrap_or_default() };
    HeadNow { title, grant: wv.as_ref().is_some_and(|w| flag(w, "needsGrant")), meta }
}

/// The meta of a widget from the data its frames have.
pub(crate) fn meta_of(w: &Value, key: &str, cx: &App) -> String {
    if w.get("meta").is_none_or(|m| m.is_null()) { return String::new(); }
    let id = s(w, "id");
    rd(cx, |st| {
        // This frame's data, or another copy's of the same widget.
        let data = st.views.get(key).map(|v| &v.data).filter(|d| d.is_object())
            .or_else(|| st.views.values().find(|v| v.id == id && v.data.is_object()).map(|v| &v.data))
            .or_else(|| st.native_data.get(&id));
        data.map(|d| meta_from(w, d, chrono::Utc::now().timestamp_millis())).unwrap_or_default()
    })
}

/// What a place puts round a widget's own content, as the web's .wv-root:
/// the tab's stage --s-4, a cell --s-3, a card 0 --s-3 --s-3 under its head.
fn padded(at: &At, el: AnyElement) -> AnyElement {
    div().flex().flex_col().w_full().min_w_0().map(|d| match at {
        At::Tab => d.p(T::S_4),
        At::Cell => d.p(T::S_3),
        At::Dock(_) | At::Inline(_) | At::Pop => d.px(T::S_3).pb(T::S_3),
    }).child(el).into_any_element()
}

/// "This widget could not be loaded" with the server's words and Retry
/// (which reads it again; a native's host reads it again too).
fn failed_alert(key: &str, tag: &str, error: &str) -> AnyElement {
    let why = error.trim_end_matches('.').to_string();
    let words = if why.is_empty() { "This widget could not be loaded".to_string() } else { format!("This widget could not be loaded: {why}") };
    let k = key.to_string();
    alert(SharedString::from(format!("wg-{tag}-failed")), false, words, vec![],
        vec![w::small_button(SharedString::from(format!("wg-{tag}-retry")), "Retry", Some(IconName::RefreshCw), w::Kind::Default).on_click(move |_, _, cx| retry_copy(&k, cx)).into_any_element()]).into_any_element()
}

/// Retry: the copy reads its doc again, and a native's host its widget.
fn retry_copy(key: &str, cx: &mut App) {
    load(key, cx);
    if let Some((_, alias, id)) = parse_key(key) { if rd(cx, |st| st.views.get(key).is_some_and(|v| v.light)) { host::reload(&alias, &id, cx); } }
}

/// The approval line over a widget (a page's or a native's): what it asks
/// for with Approve and Not now, or "Approved" until it loads again.
fn grant_line(key: &str, tag: &str, f: &FrameInfo) -> Option<AnyElement> {
    if f.approved { return Some(alert(SharedString::from(format!("wg-{tag}-grant")), true, "Approved", vec![], vec![]).into_any_element()); }
    let items = f.grant.clone()?;
    let (k1, k2) = (key.to_string(), key.to_string());
    let yes = w::small_button(SharedString::from(format!("wg-{tag}-approve")), "Approve", Some(IconName::Shield), w::Kind::Primary).on_click(move |_, _, cx| approve(&k1, cx));
    let yes = w::disabled(yes, f.approving);
    let no = w::small_button(SharedString::from(format!("wg-{tag}-not-now")), "Not now", None, w::Kind::Ghost).on_click(move |_, _, cx| not_now(&k2, cx));
    Some(alert(SharedString::from(format!("wg-{tag}-grant")), true,
        "This widget is asking for more than it gets by default. It keeps doing these after the chat that built it is gone.", items, vec![yes.into_any_element(), no.into_any_element()]).into_any_element())
}

/// The body of a frame: a native widget (the host's), the widget's page, or
/// one of its states. `max_h`: an auto frame's most (a dock, an inline card).
pub(crate) fn body(project: &str, id: &str, at: &At, max_h: Pixels, window: &mut Window, cx: &mut App) -> AnyElement {
    let key = key_of(&at.frame(), project, id, cx);
    let native = rd(cx, |st| by_id(st, id).is_some_and(|w| is_native(&w)) || st.views.get(&key).is_some_and(|v| v.native));
    if native {
        let alias = alias_of(project, id, cx);
        // Its scroller, made once and told to the host (a form sent with a wrong field scrolls to it).
        let (sh, new) = with(cx, |st| match st.native_scrolls.get(&key) { Some(h) => (h.clone(), false), None => { let h = gpui::ScrollHandle::new(); st.native_scrolls.insert(key.clone(), h.clone()); (h, true) } });
        if new { host::scrolls(&alias, id, at.place(), &sh, cx); }
        // Its light copy: the doc's approval line and data, no page.
        view::ensure_light(&key, cx);
        let f = frame_info(&key, cx);
        if f.state == "error" { return padded(at, failed_alert(&key, &at.tag(), &f.error)); }
        let grant = grant_line(&key, &at.tag(), &f).map(|g| div().w_full().map(|d| match at { At::Tab => d.p(T::S_4).pb_0(), _ => d.px(T::S_3).pb(T::S_2) }).child(g));
        let el = host::body(&alias, id, at.place(), window, cx);
        // Padded by place as the web's .wv-root: the tab's stage --s-4, a cell
        // --s-3, a card (dock, inline, popover) 0 --s-3 --s-3 under its head.
        let inner = padded(at, el);
        return div().id(SharedString::from(format!("wg-scroll-{key}"))).flex().flex_col().w_full().min_w_0()
            .map(|d| if at.auto() { d.flex_none().max_h(max_h) } else { d.flex_1().min_h_0() })
            .overflow_y_scroll().track_scroll(&sh).children(grant).child(inner).into_any_element();
    }
    let page = ensure_view(&key, cx);
    let f = frame_info(&key, cx);
    let tag = at.tag();
    let retry = { let k = key.clone(); move |_: &mut Window, cx: &mut App| load(&k, cx) };
    let mut col = div().flex().flex_col().w_full().min_w_0().map(|d| if at.auto() { d.flex_none() } else { d.flex_1().size_full().min_h_0() });
    if f.state == "error" { return padded(at, failed_alert(&key, &tag, &f.error)); }
    if f.stalled {
        let r = retry.clone();
        col = col.child(alert(SharedString::from(format!("wg-{tag}-stall")), false, "This widget did not start", vec![],
            vec![w::small_button(SharedString::from(format!("wg-{tag}-retry")), "Retry", Some(IconName::RefreshCw), w::Kind::Default).on_click(move |_, w, cx| r(w, cx)).into_any_element()]));
    }
    if let Some(g) = grant_line(&key, &tag, &f) { col = col.child(g); }
    // Loading draws nothing: the body keeps its last height (a row scrolled
    // away and back keeps its place).
    let body_h = f.height.map(px).unwrap_or(T::PANELS_FRAME_START).min(max_h).max(T::PANELS_FRAME_MIN);
    let k = key.clone();
    col.child(div().relative().w_full().overflow_hidden()
        .map(|d| if at.auto() { d.flex_none().h(body_h) } else { d.flex_1().min_w_0().min_h_0() })
        .children(page.map(|p| div().absolute().inset_0().size_full().child(p.view)))
        .child(canvas(move |b, _, cx| seen_box(&k, b, cx), |_, _, _, _| {}).absolute().inset_0().size_full()))
        .into_any_element()
}

// ─── "…" ───

/// Open a frame's "…" under `b` (its button).
pub(crate) fn open_more(id: &str, at: At, b: Bounds<Pixels>, cx: &mut App) {
    let Some(wv) = rd(cx, |st| by_id(st, id)) else { return };
    let project = rd(cx, |st| st.project.clone());
    let rows = std::iter::once(w::MenuRow::title(s(&wv, "title"))).chain(more_rows(&wv, at.word(), prefs::muted(&project, id, cx))).collect();
    let (id, opener) = (id.to_string(), SharedString::from(format!("wg-{}-{id}-more", at.tag())));
    w::open_menu(cx, w::Placement::BelowEnd(b), rows, w::MenuOpts { opener: Some(opener), ..Default::default() }, move |row, window, cx| pick_more(&id, &at, &row, window, cx));
}

/// A row of a frame's "…" (or of a pane header's, by the same ids).
pub(crate) fn pick_more(id: &str, at: &At, row: &str, _window: &mut Window, cx: &mut App) {
    if let Some(slot) = row.strip_prefix("slot:") {
        let (cur, in_pop) = rd(cx, |st| (by_id(st, id).map(|w| s(&w, "slot")).unwrap_or_default(), *at == At::Pop));
        if slot == cur { return; }
        user_patch(id, json!({ "slot": slot, "closed": false }), cx, move |ok, cx| if ok && in_pop { close_pop(cx); });
        return;
    }
    match row {
        "fold" => { let c = rd(cx, |st| by_id(st, id).is_some_and(|w| flag(&w, "collapsed"))); collapse(id, !c, cx); }
        "pane" => open_as_pane(id, cx),
        "tab" => { if *at == At::Pop { close_pop(cx); } open_tab(id, cx); }
        "keep" => keep(id, cx),
        "mute" => { let p = rd(cx, |st| st.project.clone()); prefs::toggle_mute(&p, id, cx); }
        _ => {}
    }
}

/// An icon button of a head that opens "…" at itself.
pub(crate) fn more_button(base: &str, id: &str, at: At) -> AnyElement {
    let spot: Rc<std::cell::Cell<Bounds<Pixels>>> = Rc::default();
    let s2 = spot.clone();
    let id = id.to_string();
    div().relative().flex_none()
        .child(w::row_icon_button(SharedString::from(format!("{base}-more")), IconName::Ellipsis, "More").on_click(move |_, _, cx| open_more(&id, at.clone(), spot.get(), cx)))
        .child(canvas(move |b, _, _| s2.set(b), |_, _, _, _| {}).absolute().inset_0())
        .into_any_element()
}

// ─── Inline (in the transcript) ───

/// Open as a pane: the widget moves to the workbench (beside the chat, as
/// the workbench places it), and its card is a line in its place at once.
pub(crate) fn open_as_pane(id: &str, cx: &mut App) {
    with(cx, |st| if let Some(w) = st.widgets.iter_mut().find(|w| s(w, "id") == id) { w["slot"] = json!("cell"); w["state"] = json!("open"); });
    sync_cells(cx);
    bump(cx);
    user_patch(id, json!({ "slot": "cell", "closed": false }), cx, |ok, cx| if !ok { refresh(cx); });
}

/// Go to pane: the workbench, the widget's pane focused.
pub(crate) fn go_to_pane(id: &str, cx: &mut App) {
    crate::compat::show_tab(cx, "workbench");
    let k = format!("{AUTO}{id}");
    if let Some(wb) = crundi_workbench::workbench(cx) { wb.update(cx, |w, cx| w.focus_key(&k, cx)); }
}

/// The inline card under a widget_open call (`.wf-card--inline`), up to 460
/// wide: head (title, meta, "…", Open as a pane) over the widget as tall as
/// its content, at most 460. While it is a pane, the card is its head only:
/// "In a pane" and Go to pane; its page is let go, so it never runs twice.
/// For the chat log: the chat's project, the call's input id, the chat.
pub fn inline_card(project: &str, id: &str, chat: &str, window: &mut Window, cx: &mut App) -> AnyElement {
    let at = At::Inline(chat.to_string());
    let key = key_of(&at.frame(), project, id, cx);
    let here = rd(cx, |st| pkey(&st.project) == pkey(project));
    let in_pane = here && rd(cx, |st| by_id(st, id).is_some_and(|w| s(&w, "state") == "open" && s(&w, "slot") == "cell"));
    let h = head_now(&key, id, cx);
    let base = format!("wg-inline-{chat}-{id}");
    let id2 = id.to_string();
    let go = if in_pane {
        w::row_icon_button(SharedString::from(format!("{base}-go")), IconName::LayoutPanelLeft, "Go to pane").on_click(move |_, _, cx| go_to_pane(&id2, cx)).into_any_element()
    } else {
        w::row_icon_button(SharedString::from(format!("{base}-pane")), IconName::Maximize2, "Open as a pane").on_click(move |_, _, cx| open_as_pane(&id2, cx)).into_any_element()
    };
    let tools = vec![more_button(&base, id, at.clone()), go];
    let meta = if in_pane { "In a pane".to_string() } else { h.meta };
    let mut c = card().w_full().max_w(T::PANELS_INLINE_MAX).child(head(&base, &h.title, h.grant, &meta, None, tools));
    if !in_pane { c = c.child(div().flex().flex_col().pb(T::S_05).child(body(project, id, &at, T::PANELS_INLINE_MAX, window, cx))); }
    c.into_any_element()
}

// ─── Dock (in a chat's body) ───

/// The widgets docked to a chat.
pub(crate) fn docks(chat: &str, cx: &App) -> Vec<Value> {
    let (p, list) = rd(cx, |st| (st.project.clone(), st.widgets.clone()));
    let mut live = live_chats(&p, cx);
    // The chat asking is on screen, whatever the last state said.
    if !live.iter().any(|c| c == chat) { live.push(chat.to_string()); }
    let mut v: Vec<Value> = list.into_iter().filter(|w| s(w, "chat") == chat && place_of(w, &live) == "dock").collect();
    // One waiting for approval goes first, so its line shows.
    v.sort_by_key(|w| !flag(w, "needsGrant"));
    v
}

pub(crate) fn collapse(id: &str, c: bool, cx: &mut App) {
    with(cx, |st| if let Some(w) = st.widgets.iter_mut().find(|w| s(w, "id") == id) { w["collapsed"] = Value::Bool(c); });
    bump(cx);
    user_patch(id, json!({ "collapsed": c }), cx, |_, _| {});
}

/// The widgets docked to a chat (`.wf-dock`), for a chat body of `area`'s
/// size: a column of cards, inset 8, each a head (its title folds it, meta,
/// "…", Close) over its widget as tall as its content. Above the messages
/// (at most 44% of the body, then the column scrolls, a hairline under it)
/// or, in a body 900 or wider (`dock_beside`), beside them, `dock_side_width`
/// wide with a line at its left, a lone card filling its height. None when
/// none is docked. The chat lays it out: above, or beside on the right.
pub fn dock(chat: &str, area: Size<Pixels>, window: &mut Window, cx: &mut App) -> Option<AnyElement> {
    let list = docks(chat, cx);
    if list.is_empty() { return None; }
    let project = rd(cx, |st| st.project.clone());
    let beside = dock_beside(area.width);
    let open = list.iter().filter(|w| !flag(w, "collapsed")).count();
    let lone = beside && list.len() == 1 && open == 1;
    let max_h = dock_max(area.height, beside);
    let mut col = div().id(SharedString::from(format!("wg-dock-{chat}"))).flex().flex_col().gap(T::S_2).p(T::S_2).min_h_0().overflow_y_scroll();
    col = if beside { col.flex_none().w(dock_side_width(area.width)).h_full().pl(px(0.)).border_l_1().border_color(T::line()) }
        else { col.flex_none().w_full().max_h(area.height * DOCK_SHARE).border_b_1().border_color(T::line()) };
    for wv in list.iter() {
        let id = s(wv, "id");
        let at = At::Dock(chat.to_string());
        let key = key_of(&at.frame(), &project, &id, cx);
        let folded = flag(wv, "collapsed");
        let h = head_now(&key, &id, cx);
        let base = format!("wg-dock-{chat}-{id}");
        let (i1, i2) = (id.clone(), id.clone());
        let fold: Rc<dyn Fn(&mut Window, &mut App)> = Rc::new(move |_, cx| collapse(&i1, !folded, cx));
        let tools = vec![more_button(&base, &id, at.clone()),
            w::row_icon_button(SharedString::from(format!("{base}-x")), IconName::X, "Close widget").on_click(move |_, _, cx| close(&i2, cx)).into_any_element()];
        let mut c = card().flex_none().child(head(&base, &h.title, h.grant, &h.meta, Some(fold), tools));
        if lone { c = c.flex_1(); }
        if !folded {
            let b = body(&project, &id, &at, if lone { area.height - HEAD_H - T::S_2 * 2. } else { max_h }, window, cx);
            c = c.child(div().flex().flex_col().min_h_0().when(lone, |d| d.flex_1()).child(b));
        }
        col = col.child(c);
    }
    Some(col.into_any_element())
}

// ─── The workbench pane ───

/// A workbench pane (kind "panel:widget"): "panel:widget:@<id>" that
/// widget, filling the panel's body; a chooser (the "+" menu's Widget)
/// until one is picked in it.
pub(crate) fn pane(key: &str, window: &mut Window, cx: &mut App) -> AnyElement {
    let id = picked_of(key, cx);
    let project = rd(cx, |st| st.project.clone());
    if !id.is_empty() { return div().flex().flex_col().size_full().bg(T::bg1()).child(body(&project, &id, &At::Cell, T::PANELS_INLINE_MAX, window, cx)).into_any_element(); }
    // A workbench pane is replayed on every frame another pane draws: its
    // chooser (text over backgrounds only) paints in one layer.
    w::layer(picker(key, cx)).into_any_element()
}

/// Whose header is being made, from the pane's `watch` to `KindHead::each`.
#[derive(Default)]
struct Making(HashMap<EntityId, String>);
impl Global for Making {}
pub(crate) fn making(head: EntityId, key: &str, cx: &mut App) { cx.default_global::<Making>().0.insert(head, key.to_string()); }

/// The workbench header of a widget's pane: the widget's title, "approve"
/// and meta in the title's place, Refresh, and at the head of "…" the
/// frame's rows for a pane (Move to opens its places under "…").
pub(crate) fn register_cell_head(cx: &mut App) {
    crundi_workbench::register_head(cx, "panel:widget", crundi_workbench::KindHead::new()
        .each(|head, cx| match cx.default_global::<Making>().0.remove(&head) { Some(k) => cell_head(&k, cx), None => crundi_workbench::KindHead::new() }));
}

/// The rows a pane's "…" begins with: the frame's for a cell, Move to
/// without its places in place (they open under "…").
pub(crate) fn cell_rows(key: &str, cx: &App) -> Vec<w::MenuRow> {
    let id = picked_of(key, cx);
    let Some(wv) = rd(cx, |st| by_id(st, &id)) else { return vec![] };
    let project = rd(cx, |st| st.project.clone());
    let mut rows = more_rows(&wv, "cell", prefs::muted(&project, &id, cx));
    if let Some(m) = rows.first_mut() { m.kids.clear(); }
    rows
}

fn cell_head(key: &str, cx: &mut App) -> crundi_workbench::KindHead {
    use crundi_workbench::{HeadButton, HeadExtra, KindHead};
    let title = CellTitle::new(key, cx);
    KindHead::new()
        .icon(IconName::LayoutGrid)
        .extra(|key, cx| if picked_of(key, cx).is_empty() { HeadExtra::default() } else {
            HeadExtra { buttons: vec![HeadButton::icon("widget-reload", IconName::RefreshCw, "Refresh")], ..Default::default() }
        })
        .more_top(|key, cx| cell_rows(key, cx))
        .on_action(|pid, a, window, cx| { let key = pid.key.as_str();
            let id = picked_of(key, cx);
            if id.is_empty() { return; }
            match a {
                "widget-reload" => reload_id(&id, cx),
                "move" => {
                    let Some(wv) = rd(cx, |st| by_id(st, &id)) else { return };
                    let b = crundi_workbench::take_head_anchor(cx).unwrap_or_else(|| crundi_workbench::head_end(cx, key));
                    let rows = std::iter::once(w::MenuRow::title("Move to")).chain(move_rows(&wv)).collect();
                    let (k, id) = (key.to_string(), id.clone());
                    cx.defer(move |cx| w::open_menu(cx, w::Placement::BelowEnd(b), rows, w::MenuOpts { opener: Some(SharedString::from(format!("ph-{k}-more"))), ..Default::default() },
                        move |row, window, cx| pick_more(&id, &At::Cell, &row, window, cx)));
                }
                other => pick_more(&id, &At::Cell, other, window, cx),
            }
        })
        .parts(move |_, _| (Some(title.clone().into_any_element()), None))
}

/// The pane header's parts (the workbench draws the rest): the title, then
/// "approve" and the meta, as the web's cell head.
pub(crate) struct CellTitle { key: String, _sub: Subscription }

impl CellTitle {
    pub(crate) fn new(key: &str, cx: &mut App) -> Entity<CellTitle> {
        let sig = state(cx);
        let key = key.to_string();
        cx.new(|cx| CellTitle { key, _sub: cx.observe(&sig, |_, _, cx| cx.notify()) })
    }
}

impl Render for CellTitle {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let id = picked_of(&self.key, cx);
        let project = rd(cx, |st| st.project.clone());
        let ck = key_of("cell", &project, &id, cx);
        let h = if id.is_empty() { HeadNow { title: "Choose a widget".into(), grant: false, meta: String::new() } } else { head_now(&ck, &id, cx) };
        let k = ck.clone();
        div().flex().flex_1().min_w_0().items_center().gap(T::S_2)
            .child(div().flex_shrink(1.).min_w_0().truncate().text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child(h.title))
            .when(h.grant, |d| d.child(w::tip(div().id("wg-cell-grant").cursor_pointer().child(badge("approve", "warn"))
                .on_click(move |_, _, cx| show_grant(&k, cx)), "Waiting for your approval")))
            .when(!h.meta.is_empty(), |d| d.child(div().min_w_0().truncate().flex_shrink(1000.)
                .font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(h.meta)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ids(rows: &[w::MenuRow]) -> Vec<String> { rows.iter().map(|r| r.id.clone()).collect() }

    #[::core::prelude::v1::test]
    fn menu_rows_by_place_in_the_webs_order() {
        let wv = json!({ "id": "b", "slot": "dock", "chat": "c1", "lifecycle": "pinned" });
        assert_eq!(ids(&more_rows(&wv, "dock", false)), vec!["move", "fold", "tab", "keep"]);
        assert_eq!(ids(&more_rows(&wv, "inline", false)), vec!["move", "pane", "tab"]);
        assert_eq!(ids(&more_rows(&wv, "pop", false)), vec!["move", "tab", "keep"]);
        assert_eq!(ids(&more_rows(&wv, "cell", false)), vec!["move", "tab", "keep"]);
        // Keep is a switch, on when kept; Collapse or Expand by the fold.
        let r = more_rows(&wv, "dock", false);
        assert_eq!(r[3].switch, Some(true));
        assert_eq!(r[1].label.as_ref(), "Collapse");
        assert_eq!(more_rows(&json!({ "slot": "dock", "chat": "c", "collapsed": true }), "dock", false)[1].label.as_ref(), "Expand");
        // A native widget has Mute sounds, ticked when on.
        let n = json!({ "id": "n", "slot": "chip", "kind": "native" });
        let r = more_rows(&n, "pop", true);
        assert_eq!(ids(&r), vec!["move", "tab", "keep", "mute"]);
        assert_eq!(r[3].switch, Some(true));
        // Move to: the places in place, the current one ticked; dock only with a chat.
        let m = &more_rows(&json!({ "slot": "cell", "chat": "" }), "cell", false)[0].kids;
        assert_eq!(m.iter().filter(|r| r.kind == w::RowKind::Item).map(|r| r.id.as_str()).collect::<Vec<_>>(), vec!["slot:cell", "slot:tab", "slot:chip"]);
        assert!(m.iter().any(|r| r.id == "slot:cell" && r.on));
        let m = move_rows(&json!({ "slot": "inline", "chat": "c" }));
        assert_eq!(m[0].id, "slot:inline");
        assert_eq!(m[0].label.as_ref(), "Inline in chat");
    }

    #[::core::prelude::v1::test]
    fn meta_as_the_web() {
        let data = json!({ "task": { "value": { "done": 3, "total": 8 } }, "pct": { "value": 0.5 } });
        assert_eq!(meta_from(&json!({ "meta": "{{task.done}} of {{ task.total }}" }), &data, 0), "3 of 8");
        assert_eq!(meta_from(&json!({ "meta": "{{task.done|int}} done" }), &data, 0), "3 done");
        // Nothing it names is there yet: no meta.
        assert_eq!(meta_from(&json!({ "meta": "{{nope.x}} left" }), &data, 0), "");
        assert_eq!(meta_from(&json!({ "meta": "plain words" }), &data, 0), "plain words");
        assert_eq!(meta_from(&json!({ "meta": { "source": "task", "path": "total" } }), &data, 0), "8");
        assert_eq!(meta_from(&json!({ "meta": { "source": "task", "path": "none" } }), &data, 0), "");
        assert_eq!(meta_from(&json!({}), &data, 0), "");
        // One line, at most 80.
        let long = json!({ "meta": format!("a\n  b {}", "x".repeat(100)) });
        let m = meta_from(&long, &data, 0);
        assert!(m.starts_with("a b ") && m.chars().count() == 80);
    }

    #[::core::prelude::v1::test]
    fn the_dock_beside_from_900() {
        assert!(!dock_beside(px(899.)));
        assert!(dock_beside(px(900.)));
        assert_eq!(dock_side_width(px(1200.)), px(400.));
        assert_eq!(dock_side_width(px(900.)), px(378.));
        // Above: 44% of the body less its head and insets; never under 120.
        assert_eq!(dock_max(px(1000.), false), px(440.) - HEAD_H - px(16.));
        assert_eq!(dock_max(px(200.), false), DOCK_MIN);
        assert_eq!(dock_max(px(800.), true), px(800.) - HEAD_H - px(16.));
    }
}
