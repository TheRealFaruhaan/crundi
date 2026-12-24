//! The Widgets tab: the list, the bar, the stage, Checks, History, and the
//! pane chooser; their actions.

use super::*;
use crundi_theme::{IconName, T};
use gpui::prelude::FluentBuilder as _;

/// The list's word for a widget's slot (the web's WHERE_WORD).
pub fn slot_word(slot: &str) -> &str {
    match slot { "dock" => "docked", "cell" => "pane", "tab" => "tab", "inline" => "inline", "chip" => "top bar", o => o }
}

/// What a list row says at its right: a badge ("approve" warn, "error"
/// bad, "global"), or its place's word ("closed", "docked", …); nothing in
/// the top bar's group, where its place goes without saying.
#[derive(Debug, PartialEq, Eq)]
pub enum Right { Badge(&'static str, &'static str), Word(String), None }

pub fn right_of(w: &Value, in_top: bool, failed: bool) -> Right {
    if flag(w, "needsGrant") { return Right::Badge("approve", "warn"); }
    if n(w, "faults") > 0.0 || failed { return Right::Badge("error", "bad"); }
    if flag(w, "global") { return Right::Badge("global", ""); }
    if in_top { return Right::None; }
    Right::Word(if s(w, "state") != "open" { "closed".into() } else { slot_word(&s(w, "slot")).to_string() })
}

/// A row's status dot (the web's statusDot) and its words (statusWord).
pub fn status_of(w: &Value, failed: bool) -> (&'static str, &'static str) {
    if flag(w, "needsGrant") { return ("warn", "Waiting for your approval"); }
    if failed { return ("bad", "It could not be loaded"); }
    if n(w, "faults") > 0.0 { return ("bad", "It reported an error"); }
    if s(w, "state") == "open" { ("ok", "Open") } else { ("parked", "Closed") }
}

/// The tab's order: open first, then the newest.
pub fn tab_order(list: &[Value]) -> Vec<Value> {
    let mut v = list.to_vec();
    v.sort_by(|a, b| {
        let oa = (s(a, "state") != "open") as u8;
        let ob = (s(b, "state") != "open") as u8;
        oa.cmp(&ob).then(n(b, "updatedAt").total_cmp(&n(a, "updatedAt")))
    });
    v
}

/// The list's two groups: the top bar's, then the rest, each in the tab's order.
pub fn tab_groups(list: &[Value], live: &[String]) -> (Vec<Value>, Vec<Value>) {
    tab_order(list).into_iter().partition(|w| place_of(w, live) == "chip")
}

/// The chooser's word for a widget (the web's whereWord).
pub fn where_word(w: &Value, place: &str) -> &'static str {
    if s(w, "state") != "open" { return "closed"; }
    match place { "cell" => "already open", "dock" => "docked to a chat", "chip" => "in the top bar", _ => "in the Widgets tab" }
}

/// How many of the bar's buttons fit (the web's foldTabBar): the title
/// keeps up to 120 of its width; the ones that do not fit go into "…" from
/// the end, and "…" then takes its room too.
pub fn bar_fit(avail: f32, title_w: f32, widths: &[f32], gap: f32, more_w: f32) -> usize {
    let need = |k: usize| title_w.min(120.) + widths[..k].iter().sum::<f32>() + gap * k as f32 + if k < widths.len() { more_w + gap } else { 0. };
    let mut k = widths.len();
    while k > 0 && need(k) > avail + 1. { k -= 1; }
    k
}

/// The tab bar's scope control: "local" (Make global), "global" (Global:
/// back to this project), "other" (a badge: from another project).
pub fn scope_of(w: &Value, project: &str) -> &'static str {
    if !flag(w, "global") { return "local"; }
    let home = s(w, "home");
    if home.is_empty() || home == pkey(project) { "global" } else { "other" }
}

/// A picture's size from its header (PNG; anything else 16:10).
pub fn image_size(b: &[u8]) -> (f32, f32) {
    if b.len() >= 24 && &b[1..4] == b"PNG" {
        let w = u32::from_be_bytes([b[16], b[17], b[18], b[19]]) as f32;
        let h = u32::from_be_bytes([b[20], b[21], b[22], b[23]]) as f32;
        if w > 0.0 && h > 0.0 { return (w, h); }
    }
    (16.0, 10.0)
}

/// A time as the design system says it (CrundiDS.dateText): "14:02"
/// today, else "20 Dec, 14:02", with the year when it is not this one.
pub fn date_text(ms: f64, now_ms: f64) -> String {
    use chrono::{Datelike, TimeZone};
    let (Some(d), Some(n)) = (chrono::Local.timestamp_millis_opt(ms as i64).single(), chrono::Local.timestamp_millis_opt(now_ms as i64).single()) else { return String::new() };
    let clock = d.format("%H:%M").to_string();
    if d.date_naive() == n.date_naive() { return clock; }
    let year = if d.year() == n.year() { String::new() } else { format!(" {}", d.year()) };
    format!("{} {}{year}, {clock}", d.day(), d.format("%b"))
}

pub(crate) fn when(ms: f64) -> String { date_text(ms, chrono::Utc::now().timestamp_millis() as f64) }

pub(crate) fn select(id: &str, cx: &mut App) {
    with(cx, |st| { st.selected = id.to_string(); st.pane.clear(); });
    bump(cx);
}

pub(crate) fn show_pane(pane: &str, cx: &mut App) {
    let (p, id) = with(cx, |st| { st.pane = pane.to_string(); (st.project.clone(), st.selected.clone()) });
    if pane == "history" {
        with(cx, |st| { st.versions.clear(); st.versions_state = "loading".into(); });
        let q = format!("/api/widgets/versions?project={}&id={}", enc(&p), enc(&id));
        crundi_shell::call(cx, move |api| api.get(&q), move |r, cx| {
            let list = r.ok().filter(ok_of).and_then(|d| d.get("versions").and_then(|x| x.as_array()).cloned()).unwrap_or_default();
            with(cx, |st| { st.versions_state = if list.is_empty() { "empty".into() } else { "list".into() }; st.versions = list; });
            bump(cx);
        });
    }
    if pane == "checks" { load_shots(cx); }
    bump(cx);
}

/// The screenshots of Claude's last check (the web's shotsNode).
pub(crate) fn load_shots(cx: &mut App) {
    let (p, id, seq) = with(cx, |st| { st.checks_seq += 1; st.shots.clear(); st.checks_state = "loading".into(); (st.project.clone(), st.selected.clone(), st.checks_seq) });
    let q = format!("/api/widgets/renders?project={}&id={}", enc(&p), enc(&id));
    crundi_shell::call(cx, move |api| api.get(&q), move |r, cx| {
        if with(cx, |st| st.checks_seq != seq) { return; }
        let renders = r.ok().filter(ok_of).and_then(|d| d.get("renders").cloned()).unwrap_or(Value::Null);
        let shots = renders.get("shots").and_then(|x| x.as_array()).cloned().unwrap_or_default();
        let at = s(&renders, "at");
        with(cx, |st| {
            st.checks_state = if shots.is_empty() { "none".into() } else { "list".into() };
            st.shot_paths = shots.iter().map(|sh| format!("/api/widgets/render-image?project={}&id={}&name={}&t={}", enc(&p), enc(&id), enc(&format!("{}--{}", s(sh, "frame"), s(sh, "state"))), enc(&at))).collect();
            st.shots = shots.iter().map(|sh| {
                let (f, stt) = (s(sh, "frame"), s(sh, "state"));
                (if stt != "live" { format!("{f} · {stt}") } else { f }, None)
            }).collect();
        });
        bump(cx);
        let Some(api) = crundi_shell::api(cx) else { return };
        for (i, sh) in shots.iter().enumerate() {
            let name = format!("{}--{}", s(sh, "frame"), s(sh, "state"));
            let path = format!("/api/widgets/render-image?project={}&id={}&name={}&t={}", enc(&p), enc(&id), enc(&name), enc(&at));
            let api = api.clone();
            crundi_shell::run(cx, move || api.get_bytes(&path).ok().filter(|(st, b)| *st == 200 && !b.is_empty()).map(|(_, b)| b), move |b, cx| {
                let Some(b) = b else { return };
                if with(cx, |st| st.checks_seq != seq) { return; }
                let (w0, h0) = image_size(&b);
                let fmt = if b.starts_with(b"\x89PNG") { ImageFormat::Png } else if b.starts_with(b"RIFF") { ImageFormat::Webp } else { ImageFormat::Jpeg };
                let img = Arc::new(Image::from_bytes(fmt, b));
                with(cx, |st| if let Some(x) = st.shots.get_mut(i) { x.1 = Some((img, w0, h0)); });
                bump(cx);
            });
        }
    });
}

pub(crate) fn set_scope(id: &str, global: bool, cx: &mut App) {
    let p = with(cx, |st| st.project.clone());
    let body = json!({ "project": p, "id": id, "global": global });
    crundi_shell::call(cx, move |api| api.post("/api/widgets/scope", &body), move |r, cx| {
        let v = match r { Ok(v) => v, Err(e) => return toast_error(cx, e) };
        if !ok_of(&v) { return toast_error(cx, err_or(&v, if global { "Could not make it global" } else { "Could not change it" })); }
        if global {
            let k = v.get("inPlace").and_then(|x| x.as_array()).map(|a| a.len()).unwrap_or(0);
            toast(cx, format!("Now global: shown in every project{}", if k > 0 { format!(". It still reads {k} file{} from this project", if k == 1 { "" } else { "s" }) } else { String::new() }), w::Toast::Info);
        } else {
            toast(cx, "Back in this project only", w::Toast::Info);
        }
    });
}

pub(crate) fn delete(id: &str, window: &mut Window, cx: &mut App) {
    let Some(wv) = with(cx, |st| by_id(st, id)) else { return };
    let (p, id) = (with(cx, |st| st.project.clone()), id.to_string());
    let title = format!("Delete \u{201c}{}\u{201d}?", Some(s(&wv, "title")).filter(|t| !t.is_empty()).unwrap_or_else(|| id.clone()));
    w::ask_confirm(window, cx, w::Ask { title: title.into(), message: "Its source files go too. This cannot be undone.".into(), ok: "Delete".into(), ok_icon: Some(IconName::Trash), danger: true, shared: true, ..Default::default() }, move |ok, _, cx| {
        if !ok { return; }
        let body = json!({ "project": p, "id": id });
        crundi_shell::call(cx, move |api| api.post("/api/widgets/delete", &body), |r, cx| match r {
            Ok(v) if !ok_of(&v) => toast_error(cx, err_or(&v, "Could not delete")),
            Err(e) => toast_error(cx, e),
            _ => {}
        });
    });
}

pub(crate) fn restore(id: &str, version: &str, cx: &mut App) {
    let p = with(cx, |st| st.project.clone());
    let ver: Value = version.parse::<u64>().map(Value::from).unwrap_or_else(|_| Value::from(version));
    let body = json!({ "project": p, "id": id, "version": ver });
    let version = version.to_string();
    crundi_shell::call(cx, move |api| api.post("/api/widgets/rollback", &body), move |r, cx| match r {
        Ok(v) if ok_of(&v) => { toast(cx, format!("Restored v{version}"), w::Toast::Info); show_pane("", cx); }
        Ok(v) => toast_error(cx, err_or(&v, "Could not restore")),
        Err(e) => toast_error(cx, e),
    });
}

pub(crate) fn keep(id: &str, cx: &mut App) {
    let pinned = with(cx, |st| by_id(st, id).is_some_and(|w| s(&w, "lifecycle") == "pinned"));
    user_patch(id, json!({ "pinned": !pinned }), cx, |_, _| {});
}

pub(crate) fn reopen(id: &str, cx: &mut App) { user_patch(id, json!({ "closed": false }), cx, |_, _| {}); }

pub(crate) fn retry(cx: &mut App) { with(cx, |st| st.error.clear()); bump(cx); refresh(cx); }

pub(crate) fn open_tab(id: &str, cx: &mut App) {
    with(cx, |st| { st.selected = id.to_string(); st.pane.clear(); });
    crate::compat::show_tab(cx, "panels");
    bump(cx);
}

pub(crate) fn pick(key: &str, id: &str, cx: &mut App) {
    with(cx, |st| st.picked.insert(key.to_string(), (id.to_string(), Instant::now())));
    bump(cx);
    let (k, i) = (key.to_string(), id.to_string());
    user_patch(id, json!({ "closed": false, "slot": "cell" }), cx, move |ok, cx| {
        if !ok { with(cx, |st| if st.picked.get(&k).is_some_and(|x| x.0 == i) { st.picked.remove(&k); }); bump(cx); }
    });
}

/// The Widgets tab's view (a cached leaf): drawn again when the widgets
/// change, or when its bar's room changed (`BarFit`).
pub struct Screen { _subs: Vec<Subscription> }
impl Render for Screen {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("panels");
        tab(window, cx)
    }
}

/// This screen's tab ("" for none): its page.
pub fn view(tab: &str, _window: &mut Window, cx: &mut App) -> Option<AnyView> {
    if tab != "panels" { return None; }
    let (sig, fit) = (state(cx), bar_sig(cx));
    Some(cx.new(|cx| Screen { _subs: vec![cx.observe(&sig, |_, _, cx| cx.notify()), cx.observe(&fit, |_, _, cx| cx.notify())] }).into())
}

/// The tab's state: "loading", "error", "empty", "empty-global", "list".
pub(crate) fn tab_state(cx: &App) -> &'static str {
    rd(cx, |st| {
        if !st.error.is_empty() && (!st.loaded || st.widgets.is_empty()) { "error" }
        else if !st.loaded { "loading" }
        else if st.widgets.is_empty() { if st.project.is_empty() { "empty-global" } else { "empty" } }
        else { "list" }
    })
}

/// Nothing to show (`.wf-empty`): its title and words, centred.
pub(crate) fn empty(title: &'static str, desc: &'static str) -> w::EmptyState { w::empty_state(title).body(desc) }

/// The list could not be read and there is none to show: centred, as the
/// web's (`.wf-empty` round its alert).
pub(crate) fn not_loaded(cx: &App) -> AnyElement {
    let err = rd(cx, |st| st.error.clone());
    div().size_full().flex().items_center().justify_center().p(T::S_4).child(w::not_loaded("wg-retry", "the widgets", &w::LoadError::Said(err.into()), Some(w::act(|_, cx| retry(cx)))).name("widgets").icon(crundi_theme::Ico::Grid).fit())
        .into_any_element()
}

/// The Widgets tab (.wf-tab): the list on the left, the selected widget's
/// bar and stage on the right.
pub(crate) fn tab(window: &mut Window, cx: &mut App) -> AnyElement {
    let body: AnyElement = match tab_state(cx) {
        "loading" => w::loading("Loading widgets…").size_full().into_any_element(),
        "error" => not_loaded(cx),
        "empty-global" => empty("No global widgets yet", "Select a project to see its widgets. Any of them can be made global from here, to show in every project.").into_any_element(),
        "empty" => empty("No widgets yet", "Claude builds these when something is better seen than read: progress on a long task, a table from a database, a build board. Ask for one, or let it decide.").into_any_element(),
        _ => tab_list(window, cx),
    };
    div().size_full().flex().flex_col().min_h_0().bg(T::bg()).child(body).into_any_element()
}

/// Has the tab's copy of a widget failed (could not be loaded, did not start)?
fn failed_in_tab(id: &str, project: &str, cx: &App) -> bool {
    let key = key_of("tab", project, id, cx);
    rd(cx, |st| st.views.get(&key).is_some_and(|v| v.state == "error" || v.stalled))
}

/// The list's virtualised form beyond this many rows.
const VIRTUAL_OVER: usize = 50;

/// A list row (`.ds-row--click`): the status dot, the title, its right part.
fn list_row(i: usize, wv: &Value, in_top: bool, on: bool, failed: bool) -> AnyElement {
    let id = s(wv, "id");
    let (dot, word) = status_of(wv, failed);
    let title = s(wv, "title");
    let right = right_of(wv, in_top, failed);
    div().id(("wg-item", i)).flex().flex_none().items_center().gap(T::S_2).h(T::H_CTL).px(T::S_2).rounded(T::R_CTL).text_size(T::TX).cursor_pointer()
        .role(Role::ListBoxOption).aria_selected(on).aria_label(SharedString::from(title.clone()))
        .when(on, |d| d.bg(T::bg3())).when(!on, |d| d.hover(|d| d.bg(T::bg2())))
        .child(w::tip(div().id(("wg-item-dot", i)).flex_none().child(w::status_dot(dot, false)), word))
        .child(div().flex_shrink(1.).min_w_0().truncate().text_color(T::t1()).child(title))
        .map(|d| match right {
            Right::Badge(b, tone) => d.child(div().flex_none().ml_auto().map(|d| if b == "global" { w::tip(d.id(("wg-item-g", i)).child(badge(b, tone)), "Shown in every project").into_any_element() } else { d.child(badge(b, tone)).into_any_element() })),
            Right::Word(x) => d.child(div().flex_none().ml_auto().text_size(T::TX_META).text_color(T::t3()).child(x)),
            Right::None => d,
        })
        .on_click(move |_, _, cx| select(&id, cx))
        .into_any_element()
}

/// A group's head in the list ("In the top bar", "Widgets").
fn group_head(text: &'static str, first: bool) -> AnyElement {
    div().flex_none().px(T::S_2).pt(if first { T::S_1 } else { T::S_2 }).pb(T::S_1).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t3()).child(text).into_any_element()
}

pub(crate) fn tab_list(window: &mut Window, cx: &mut App) -> AnyElement {
    let (selected, pane, project) = rd(cx, |st| (st.selected.clone(), st.pane.clone(), st.project.clone()));
    let live = live_chats(&project, cx);
    let (top, rest) = rd(cx, |st| tab_groups(&st.widgets, &live));
    // One entry per line: group heads and rows, in the list's order.
    enum Line { Head(&'static str, bool), Row(Value, bool) }
    let mut lines: Vec<Line> = vec![];
    if !top.is_empty() {
        lines.push(Line::Head("In the top bar", true));
        lines.extend(top.iter().cloned().map(|w| Line::Row(w, true)));
        lines.push(Line::Head("Widgets", false));
    }
    lines.extend(rest.iter().cloned().map(|w| Line::Row(w, false)));
    let failed: Rc<HashMap<String, bool>> = Rc::new(top.iter().chain(rest.iter()).map(|w| { let id = s(w, "id"); let f = failed_in_tab(&id, &project, cx); (id, f) }).collect());
    let (sel2, failed2) = (selected.clone(), failed.clone());
    let draw = move |i: usize, l: &Line| match l {
        Line::Head(t, first) => group_head(t, *first),
        Line::Row(wv, in_top) => { let id = s(wv, "id"); list_row(i, wv, *in_top, id == sel2, failed2.get(&id).copied().unwrap_or(false)) }
    };
    let rows = top.len() + rest.len();
    let list: AnyElement = if rows > VIRTUAL_OVER {
        // Many: only the lines in sight are made (a head as tall as a row).
        let lines = Rc::new(lines);
        uniform_list("wg-list", lines.len(), move |range, _, _| range.map(|i| div().h(T::H_CTL + T::S_05).flex().flex_col().justify_end().child(draw(i, &lines[i])).into_any_element()).collect())
            .size_full().p(T::S_2).into_any_element()
    } else {
        div().id("wg-list").flex().flex_col().gap(T::S_05).p(T::S_2).size_full().overflow_y_scroll()
            .children(lines.iter().enumerate().map(|(i, l)| draw(i, l))).into_any_element()
    };
    let sel = top.iter().chain(rest.iter()).find(|w| s(w, "id") == selected).cloned();
    let mut main = div().flex().flex_col().flex_1().min_w_0().min_h_0();
    if let Some(sv) = sel {
        main = main.child(bar(&sv, &pane, &project, cx));
        let id = s(&sv, "id");
        let stage: AnyElement = if pane == "checks" { checks(cx).into_any_element() }
            else if pane == "history" { history(&id, cx).into_any_element() }
            else if s(&sv, "state") != "open" {
                let i2 = id.clone();
                empty("This widget is closed", "Reopen it to see it here and wherever it was placed.")
                    .action(w::small_button("wg-closed-reopen", "Reopen", Some(IconName::RotateCcw), w::Kind::Primary).on_click(move |_, _, cx| reopen(&i2, cx))).into_any_element()
            }
            else { body(&project, &id, &At::Tab, T::PANELS_INLINE_MAX, window, cx) };
        main = main.child(div().relative().flex().flex_col().flex_1().min_w_0().min_h_0().bg(T::bg()).child(stage));
    }
    div().flex().flex_1().min_w_0().size_full().min_h_0().bg(T::bg())
        .child(div().flex_none().w(T::PANELS_LIST_W).h_full().bg(T::bg1()).border_r_1().border_color(T::line()).child(div().id("wg-listbox").size_full().role(Role::ListBox).aria_label("Widgets").child(list)))
        .child(main)
        .into_any_element()
}

// ─── The bar ───

/// One of the bar's actions (the web's tabActions): a ghost small button,
/// pressed while on; or a note ("global · from …").
pub(crate) struct Act {
    pub id: &'static str, pub label: String, pub icon: IconName, pub tip: String,
    pub pressed: Option<bool>, pub danger: bool, pub note: bool,
}

/// The bar's actions for a widget, in the web's order.
pub fn tab_acts(wv: &Value, project: &str, pane: &str, muted: bool) -> Vec<Act> {
    let a = |id: &'static str, label: &str, icon: IconName, tip: &str| Act { id, label: label.into(), icon, tip: tip.into(), pressed: None, danger: false, note: false };
    let open = s(wv, "state") == "open";
    let k = kept(wv);
    let mut v = vec![];
    if open { v.push(a("wg-move", "Move to", IconName::MoveHorizontal, "Where this widget sits")); }
    v.push(Act { pressed: Some(k), ..a("wg-keep", if k { "Kept" } else { "Keep" }, IconName::Star, if k { "Kept after the task. Click to let it go with the task." } else { "Keep this widget after the task is done" }) });
    match scope_of(wv, project) {
        "local" => v.push(a("wg-global", "Make global", IconName::Globe, "Show this widget in every project. As a top bar chip it then stays there across projects and chats.")),
        "global" => v.push(Act { pressed: Some(true), ..a("wg-global", "Global", IconName::Globe, "Global: shown in every project. Click to keep it in this project only.") }),
        _ => v.push(Act { note: true, ..a("wg-global-note", &format!("global · from {}", s(wv, "home")), IconName::Globe, "A global widget. Open the project it came from to make it project-only again.") }),
    }
    if is_native(wv) {
        v.push(Act { pressed: Some(muted), ..a("wg-mute", "Mute sounds", IconName::VolumeX, if muted { "Its sounds are muted on this device. Click to hear them again." } else { "Mute this widget\u{2019}s sounds and speech on this device" }) });
    }
    v.push(a("wg-reload", "Refresh", IconName::RefreshCw, "Load it again"));
    v.push(Act { pressed: Some(pane == "checks"), ..a("wg-checks", "Checks", IconName::Eye, "The screenshots from Claude\u{2019}s last check of this widget") });
    v.push(Act { pressed: Some(pane == "history"), ..a("wg-history", "History", IconName::ClockArrowLeft, "Earlier versions") });
    if open { v.push(a("wg-close", "Close", IconName::X, "Close this widget (it can be reopened)")); }
    else { v.push(a("wg-reopen", "Reopen", IconName::RotateCcw, "Show this widget again")); }
    v.push(Act { danger: true, ..a("wg-delete", "Delete", IconName::Trash, "Delete this widget and its files") });
    v
}

/// An action pressed (`at`: its button, for Move to's menu).
pub(crate) fn run_act(act: &str, id: &str, at: Bounds<Pixels>, window: &mut Window, cx: &mut App) {
    let (pane, project) = rd(cx, |st| (st.pane.clone(), st.project.clone()));
    match act {
        "wg-move" => {
            let Some(wv) = rd(cx, |st| by_id(st, id)) else { return };
            let rows = std::iter::once(w::MenuRow::title("Move to")).chain(move_rows(&wv)).collect();
            let id = id.to_string();
            w::open_menu(cx, w::Placement::BelowEnd(at), rows, w::MenuOpts { opener: Some("wg-move".into()), ..Default::default() }, move |row, window, cx| pick_more(&id, &At::Tab, &row, window, cx));
        }
        "wg-keep" => keep(id, cx),
        "wg-global" => { let g = rd(cx, |st| by_id(st, id)).is_some_and(|w| flag(&w, "global")); set_scope(id, !g, cx); }
        "wg-mute" => prefs::toggle_mute(&project, id, cx),
        "wg-reload" => { show_pane("", cx); reload_id(id, cx); }
        "wg-checks" => show_pane(if pane == "checks" { "" } else { "checks" }, cx),
        "wg-history" => show_pane(if pane == "history" { "" } else { "history" }, cx),
        "wg-close" => close(id, cx),
        "wg-reopen" => reopen(id, cx),
        "wg-delete" => delete(id, window, cx),
        _ => {}
    }
}

/// The bar's room, measured after a draw: the bar, the title, each action,
/// "…". Told to the tab (`BarSig`) only when what fits changed.
#[derive(Default)]
struct BarFit { avail: f32, title: f32, widths: Vec<f32>, more: f32, sig: String, e: Option<Entity<BarSig>> }
impl Global for BarFit {}
pub(crate) struct BarSig;

fn bar_sig(cx: &mut App) -> Entity<BarSig> {
    if let Some(e) = cx.default_global::<BarFit>().e.clone() { return e; }
    let e = cx.new(|_| BarSig);
    cx.global_mut::<BarFit>().e = Some(e.clone());
    e
}

/// How many actions show now (all until measured).
fn shown_acts(n: usize, sig: &str, cx: &App) -> usize {
    let Some(f) = cx.try_global::<BarFit>() else { return n };
    if f.sig != sig || f.widths.len() != n || f.avail <= 0. { return n; }
    bar_fit(f.avail, f.title, &f.widths, f32::from(T::S_05), f.more)
}

/// A measure came in: kept, and the tab drawn again when the fit changed.
fn measured(sig: String, avail: f32, title: f32, widths: Vec<f32>, more: f32, cx: &mut App) {
    let f = cx.default_global::<BarFit>();
    let gap = f32::from(T::S_05);
    let before = if f.sig == sig && f.widths.len() == widths.len() && f.avail > 0. { Some(bar_fit(f.avail, f.title, &f.widths, gap, f.more)) } else { None };
    let after = bar_fit(avail, title, &widths, gap, more);
    let same = (f.avail - avail).abs() < 0.5 && (f.title - title).abs() < 0.5 && f.widths.len() == widths.len() && f.widths.iter().zip(&widths).all(|(a, b)| (a - b).abs() < 0.5) && (f.more - more).abs() < 0.5 && f.sig == sig;
    if same { return; }
    *f = BarFit { avail, title, widths, more, sig, e: f.e.take() };
    if before != Some(after) {
        if let Some(e) = cx.global::<BarFit>().e.clone() { cx.defer(move |cx| e.update(cx, |_, cx| cx.notify())); }
    }
}

fn act_button(a: &Act, id: &str, at: Rc<std::cell::Cell<Bounds<Pixels>>>) -> AnyElement {
    if a.note { return w::tip(div().id(a.id).flex_none().child(badge(a.label.clone(), "")), a.tip.clone()).into_any_element(); }
    let kind = if a.danger { w::Kind::GhostDanger } else if a.pressed == Some(true) { w::Kind::Open } else { w::Kind::Ghost };
    let (act, wid) = (a.id, id.to_string());
    let at2 = at.clone();
    div().relative().flex_none()
        .child(w::small_button(a.id, a.label.clone(), Some(a.icon), kind).tooltip(a.tip.clone()).on_click(move |_, window, cx| run_act(act, &wid, at.get(), window, cx)))
        .child(canvas(move |b, _, _| at2.set(b), |_, _, _, _| {}).absolute().inset_0())
        .into_any_element()
}

/// The tab's bar (`.wf-tab__bar`, 40): the title, the meta, then the
/// actions as ghost small buttons, the ones that do not fit in "…" from
/// the end, in the bar's order.
pub(crate) fn bar(sv: &Value, pane: &str, project: &str, cx: &mut App) -> impl IntoElement {
    let id = s(sv, "id");
    let acts = tab_acts(sv, project, pane, prefs::muted(project, &id, cx));
    let key = key_of("tab", project, &id, cx);
    let h = head_now(&key, &id, cx);
    let sig = format!("{id}|{}|{}", h.title, acts.iter().map(|a| a.label.as_str()).collect::<Vec<_>>().join(","));
    let k = shown_acts(acts.len(), &sig, cx);
    let gap = T::S_05;
    // "…": the actions that did not fit, Move to with its places beside it.
    let more_at: Rc<std::cell::Cell<Bounds<Pixels>>> = Rc::default();
    let more = (k < acts.len()).then(|| {
        let folded: Vec<(String, String, IconName, Option<bool>, bool, bool)> = acts[k..].iter().map(|a| (a.id.to_string(), a.label.clone(), a.icon, a.pressed, a.danger, a.note)).collect();
        let (wid, at, at2) = (id.clone(), more_at.clone(), more_at.clone());
        let title = h.title.clone();
        div().relative().flex_none()
            .child(w::row_icon_button("wg-tab-more", IconName::Ellipsis, "More").on_click(move |_, _, cx| {
                let Some(wv) = rd(cx, |st| by_id(st, &wid)) else { return };
                let mut rows = vec![w::MenuRow::title(title.clone())];
                for (aid, label, icon, pressed, danger, note) in &folded {
                    let r = if aid == "wg-move" { w::MenuRow::item("wg-move", "Move to…").icon(*icon).sub(std::iter::once(w::MenuRow::title("Move to")).chain(move_rows(&wv)).collect()) }
                        else if *note { w::MenuRow::item(aid.clone(), label.clone()).icon(*icon).off(true) }
                        else if aid == "wg-keep" { w::MenuRow::item(aid.clone(), "Keep").icon(*icon).desc("Keep after the task").switch(pressed.unwrap_or(false)) }
                        else if aid == "wg-mute" { w::MenuRow::item(aid.clone(), label.clone()).icon(*icon).desc("On this device").switch(pressed.unwrap_or(false)) }
                        else { let r = w::MenuRow::item(aid.clone(), label.clone()).icon(*icon); if *danger { r.danger() } else { r } };
                    rows.push(r);
                }
                let (wid, b) = (wid.clone(), at.get());
                w::open_menu(cx, w::Placement::BelowEnd(b), rows, w::MenuOpts { opener: Some("wg-tab-more".into()), ..Default::default() }, move |row, window, cx| {
                    if row.starts_with("slot:") { pick_more(&wid, &At::Tab, &row, window, cx) } else { run_act(&row, &wid, b, window, cx) }
                });
            }))
            .child(canvas(move |b, _, _| at2.set(b), |_, _, _, _| {}).absolute().inset_0())
    });
    let shown: Vec<AnyElement> = acts[..k].iter().map(|a| act_button(a, &id, Rc::default())).collect();
    // Measured, out of sight: the title's own width, each action's, "…".
    let ws: Rc<std::cell::RefCell<(f32, f32, Vec<f32>, f32)>> = Rc::new(std::cell::RefCell::new((0., 0., vec![0.; acts.len()], 0.)));
    let probe = |el: AnyElement, set: Box<dyn Fn(f32)>| div().relative().flex_none().child(el).child(canvas(move |b, _, _| set(f32::from(b.size.width)), |_, _, _, _| {}).absolute().inset_0());
    let mut hidden = div().absolute().top_0().left_0().invisible().flex().items_center();
    { let w2 = ws.clone(); hidden = hidden.child(probe(div().whitespace_nowrap().text_size(T::TX).font_weight(T::W_500).child(h.title.clone()).into_any_element(), Box::new(move |x| w2.borrow_mut().1 = x))); }
    for (i, a) in acts.iter().enumerate() {
        let w2 = ws.clone();
        let el = if a.note { badge(a.label.clone(), "").into_any_element() } else { w::small_button(SharedString::from(format!("{}-m", a.id)), a.label.clone(), Some(a.icon), w::Kind::Ghost).into_any_element() };
        hidden = hidden.child(probe(el, Box::new(move |x| w2.borrow_mut().2[i] = x)));
    }
    { let w2 = ws.clone(); hidden = hidden.child(probe(w::row_icon_button("wg-tab-more-m", IconName::Ellipsis, "More").into_any_element(), Box::new(move |x| w2.borrow_mut().3 = x))); }
    let pad = f32::from(T::S_3 + T::S_2);
    let w3 = ws.clone();
    let meter = canvas(move |b, _, cx| {
        let (_, t, widths, m) = w3.borrow().clone();
        measured(sig.clone(), f32::from(b.size.width) - pad - f32::from(T::S_1), t, widths, m, cx);
    }, |_, _, _, _| {}).absolute().inset_0();
    div().id("wg-tab-bar").relative().flex().flex_none().items_center().gap(T::S_1).h(T::PANELS_BAR_H).min_w_0().pl(T::S_3).pr(T::S_2)
        .border_b_1().border_color(T::line()).overflow_hidden()
        .child(div().flex_shrink(1.).min_w_0().truncate().text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child(h.title.clone()))
        .when(!h.meta.is_empty(), |d| d.child(div().min_w_0().truncate().flex_shrink(1000.).font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(h.meta.clone())))
        .child(div().flex().flex_none().items_center().gap(gap).ml_auto().children(shown).children(more))
        .child(hidden)
        .child(meter)
}

// ─── Checks and History ───

/// "Checks" (`.wf-tab__side`, a ds-card): the pictures of Claude's last
/// check of the widget, each 150 high under its frame's words; a press
/// opens it large in the media viewer.
pub(crate) fn checks(cx: &App) -> impl IntoElement {
    let (state, shots, paths) = rd(cx, |st| (st.checks_state.clone(), st.shots.clone(), st.shot_paths.clone()));
    let mut row = div().id("wg-shots").flex().gap(T::S_2).pt(T::S_2).px(T::S_05).pb(T::S_1).overflow_x_scroll();
    let items: Vec<crundi_shell::viewer::Item> = shots.iter().zip(paths.iter()).map(|((cap, _), p)| crundi_shell::viewer::Item {
        key: SharedString::from(p.clone()), kind: crundi_shell::viewer::Kind::Picture, name: SharedString::from(cap.clone()), ext: "png".into(), size: None, linked: None,
        load: Some(crundi_shell::viewer::from_server(p.clone(), "png".into())), url: None, save: None, open: None,
    }).collect();
    let items = Rc::new(items);
    for (i, (cap, img)) in shots.into_iter().enumerate() {
        let pic: AnyElement = match img {
            Some((im, iw, ih)) => div().h(T::PANELS_SHOT_H).w(T::PANELS_SHOT_H * (iw / ih)).rounded(T::R_CTL).border_1().border_color(T::line()).bg(T::bg()).overflow_hidden()
                .child(img_el(im)).into_any_element(),
            // Not here yet: its place, nothing more.
            None => div().h(T::PANELS_SHOT_H).w(T::PANELS_SHOT_H * 1.6).rounded(T::R_CTL).border_1().border_color(T::line()).bg(T::bg()).into_any_element(),
        };
        let it = items.clone();
        row = row.child(w::tip(div().id(("wg-shot", i)).flex().flex_col().flex_none().items_start().gap(T::S_1).cursor_pointer().rounded(T::R_CTL)
            .aria_label(SharedString::from(format!("Render: {cap}, open it large")))
            .child(pic).child(div().max_w_full().truncate().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(cap.clone()))
            .on_click(move |_, _, cx| crundi_shell::viewer::open((*it).clone(), i, None, cx)), format!("Open {cap} large")));
    }
    let mut card = w::card().p(T::S_3).gap(T::S_2)
        .child(div().text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child("What Claude saw when it last checked this widget"));
    if state == "none" { card = card.child(div().text_size(T::TX_DESC).text_color(T::t2()).child("No check has been run yet. Claude renders a widget with widget_render before calling it done.")); }
    if state == "list" { card = card.child(row); }
    div().id("wg-checks-pane").flex().flex_col().gap(T::S_3).max_w(T::PANELS_SIDE_MAX).p(T::S_3).size_full().overflow_y_scroll().child(card)
}

pub(crate) fn img_el(im: Arc<Image>) -> Img { img(im).size_full().object_fit(ObjectFit::Contain) }

/// "History" (a ds-card): earlier versions, the newest first ("current"),
/// Restore on the others; their times as "20 Dec, 14:02".
pub(crate) fn history(id: &str, cx: &App) -> impl IntoElement {
    let (state, versions) = rd(cx, |st| (st.versions_state.clone(), st.versions.clone()));
    let mut card = w::card().p(T::S_3).gap(T::S_2)
        .child(div().text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child("Earlier versions"));
    if state == "empty" { card = card.child(div().text_size(T::TX_DESC).text_color(T::t2()).child("No versions yet")); }
    for (i, v) in versions.iter().enumerate() {
        let ver = s(v, "version");
        let (id2, ver2) = (id.to_string(), ver.clone());
        card = card.child(div().flex().flex_none().items_center().gap(T::S_2).h(T::H_CTL).px(T::S_2).rounded(T::R_CTL).text_size(T::TX)
            .child(div().flex_none().font_family(T::MONO_DS).text_color(T::t1()).child(format!("v{ver}")))
            .child(div().flex_1().min_w_0().truncate().text_size(T::TX_META).text_color(T::t2()).child(when(n(v, "at"))))
            .when(i == 0, |d| d.child(div().flex_none().ml_auto().text_size(T::TX_META).text_color(T::t3()).child("current")))
            .when(i > 0, |d| d.child(w::small_button(("wg-restore", i), "Restore", None, w::Kind::Default).on_click(move |_, _, cx| restore(&id2, &ver2, cx)))));
    }
    div().id("wg-history-pane").flex().flex_col().gap(T::S_3).max_w(T::PANELS_SIDE_MAX).p(T::S_3).size_full().overflow_y_scroll().child(card)
}

// ─── The chooser ───

/// The chooser in a new widget pane (the web's paintPicker): every widget
/// of the project, the newest first, "approve" when it waits and its place
/// on the right; one already open as a pane is greyed, its word saying why.
pub(crate) fn picker(key: &str, cx: &App) -> AnyElement {
    let (p, mut list, err) = rd(cx, |st| (st.project.clone(), st.widgets.clone(), st.error.clone()));
    if list.is_empty() {
        if !err.is_empty() { return not_loaded(cx); }
        return div().size_full().bg(T::bg1()).child(empty("No widgets in this project yet", "Ask Claude for one in a chat: \u{201c}make a widget showing…\u{201d}, or \u{201c}show me a live widget of this task\u{201d}.")).into_any_element();
    }
    list.sort_by(|a, b| n(b, "updatedAt").total_cmp(&n(a, "updatedAt")));
    let live = live_chats(&p, cx);
    let mut col = div().id("wg-picker").flex().flex_col().gap(T::S_05).p(T::S_3).size_full().bg(T::bg1()).overflow_y_scroll()
        .child(group_head("Choose a widget to open here", true));
    for (i, wv) in list.iter().enumerate() {
        let place = place_of(wv, &live);
        let here = place == "cell";
        let (k, id) = (key.to_string(), s(wv, "id"));
        let grant = flag(wv, "needsGrant");
        let row = div().id(("wg-pick", i)).flex().flex_none().items_center().gap(T::S_2).h(T::H_CTL).px(T::S_2).rounded(T::R_CTL).text_size(T::TX)
            .aria_label(SharedString::from(format!("{}, {}", s(wv, "title"), where_word(wv, place))))
            .child(div().flex().text_color(T::t3()).child(w::icon(IconName::LayoutGrid, T::IC_ROW)))
            .child(div().flex_shrink(1.).min_w_0().truncate().text_color(if here { T::t3() } else { T::t1() }).child(s(wv, "title")))
            .when(grant, |d| d.child(div().flex_none().ml_auto().child(badge("approve", "warn"))))
            .child(div().flex_none().when(!grant, |d| d.ml_auto()).text_size(T::TX_META).text_color(T::t3()).child(where_word(wv, place)))
            .when(here, |d| d.cursor_default())
            .when(!here, |d| d.cursor_pointer().hover(|d| d.bg(T::bg2())).on_click(move |_, _, cx| pick(&k, &id, cx)));
        col = col.child(row);
    }
    col.into_any_element()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[::core::prelude::v1::test]
    fn the_lists_words_and_dots_as_the_webs() {
        // One word at the right: a badge first, else its place; none in the top bar's group.
        assert_eq!(right_of(&json!({ "needsGrant": true, "faults": 2 }), false, false), Right::Badge("approve", "warn"));
        assert_eq!(right_of(&json!({ "faults": 2 }), false, false), Right::Badge("error", "bad"));
        assert_eq!(right_of(&json!({ "state": "open" }), false, true), Right::Badge("error", "bad"));
        assert_eq!(right_of(&json!({ "global": true }), true, false), Right::Badge("global", ""));
        assert_eq!(right_of(&json!({ "state": "open", "slot": "dock" }), false, false), Right::Word("docked".into()));
        assert_eq!(right_of(&json!({ "state": "open", "slot": "chip" }), false, false), Right::Word("top bar".into()));
        assert_eq!(right_of(&json!({ "state": "closed", "slot": "chip" }), false, false), Right::Word("closed".into()));
        assert_eq!(right_of(&json!({ "state": "open", "slot": "chip" }), true, false), Right::None);
        assert_eq!(status_of(&json!({ "needsGrant": true }), true), ("warn", "Waiting for your approval"));
        assert_eq!(status_of(&json!({ "state": "open" }), true), ("bad", "It could not be loaded"));
        assert_eq!(status_of(&json!({ "state": "open", "faults": 1 }), false), ("bad", "It reported an error"));
        assert_eq!(status_of(&json!({ "state": "open" }), false), ("ok", "Open"));
        assert_eq!(status_of(&json!({ "state": "closed" }), false), ("parked", "Closed"));
    }

    #[::core::prelude::v1::test]
    fn where_word_as_the_webs() {
        let w = |state: &str| json!({ "state": state });
        assert_eq!(where_word(&w("open"), "cell"), "already open");
        assert_eq!(where_word(&w("open"), "dock"), "docked to a chat");
        assert_eq!(where_word(&w("open"), "chip"), "in the top bar");
        assert_eq!(where_word(&w("open"), "none"), "in the Widgets tab");
        assert_eq!(where_word(&w("closed"), "cell"), "closed");
    }

    #[::core::prelude::v1::test]
    fn the_top_bars_group_first() {
        let list = vec![
            json!({ "id": "a", "state": "open", "slot": "tab", "updatedAt": 30 }),
            json!({ "id": "b", "state": "open", "slot": "chip", "updatedAt": 10 }),
            json!({ "id": "c", "state": "closed", "slot": "chip", "updatedAt": 40 }),
        ];
        let (top, rest) = tab_groups(&list, &[]);
        assert_eq!(top.iter().map(|w| s(w, "id")).collect::<Vec<_>>(), vec!["b"]);
        assert_eq!(rest.iter().map(|w| s(w, "id")).collect::<Vec<_>>(), vec!["a", "c"]);
    }

    #[::core::prelude::v1::test]
    fn the_bar_folds_from_the_end() {
        let ws = [80., 60., 90., 70.];
        // All fit: no "…".
        assert_eq!(bar_fit(500., 100., &ws, 2., 24.), 4);
        // The last ones go, "…" takes its room; the title keeps up to 120.
        assert_eq!(bar_fit(300., 200., &ws, 2., 24.), 2);
        assert_eq!(bar_fit(250., 200., &ws, 2., 24.), 1);
        assert_eq!(bar_fit(330., 100., &ws, 2., 24.), 2);
        assert_eq!(bar_fit(10., 100., &ws, 2., 24.), 0);
    }

    #[::core::prelude::v1::test]
    fn dates_as_the_design_system_says() {
        use chrono::TimeZone;
        let at = |y, mo, d, h, mi| chrono::Local.with_ymd_and_hms(y, mo, d, h, mi, 0).single().unwrap().timestamp_millis() as f64;
        let now = at(2026, 12, 24, 15, 0);
        assert_eq!(date_text(at(2026, 12, 24, 9, 5), now), "09:05");
        assert_eq!(date_text(at(2026, 12, 20, 14, 2), now), "20 Dec, 14:02");
        assert_eq!(date_text(at(2025, 3, 1, 8, 0), now), "1 Mar 2025, 08:00");
    }

    #[::core::prelude::v1::test]
    fn the_bars_actions_in_the_webs_order() {
        let ids = |v: Vec<Act>| v.into_iter().map(|a| a.id).collect::<Vec<_>>();
        let w = json!({ "id": "a", "state": "open" });
        assert_eq!(ids(tab_acts(&w, "demo", "", false)), vec!["wg-move", "wg-keep", "wg-global", "wg-reload", "wg-checks", "wg-history", "wg-close", "wg-delete"]);
        let n = json!({ "id": "n", "state": "closed", "kind": "native", "global": true, "home": "other", "lifecycle": "pinned" });
        let a = tab_acts(&n, "demo", "checks", true);
        assert_eq!(a.iter().map(|a| a.id).collect::<Vec<_>>(), vec!["wg-keep", "wg-global-note", "wg-mute", "wg-reload", "wg-checks", "wg-history", "wg-reopen", "wg-delete"]);
        assert_eq!(a[0].label, "Kept");
        assert_eq!(a[1].label, "global · from other");
        assert_eq!(a[2].pressed, Some(true));
        assert_eq!(a[4].pressed, Some(true));
    }
}
