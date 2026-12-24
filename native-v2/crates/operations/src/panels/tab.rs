//! The Widgets tab: the list, the bar, the stage, Checks, History, and the
//! pane chooser; their actions.

use super::*;
use crundi_theme::{IconName, T};
use gpui::prelude::FluentBuilder as _;

/// A tab row's line: "closed", or its slot's first word ("docked",
/// "workbench", "panels", "inline", "top").
pub fn item_sub(w: &Value) -> String {
    if s(w, "state") != "open" { return "closed".into(); }
    slot_label(&s(w, "slot")).split(' ').next().unwrap_or("").to_lowercase()
}

/// A tab row's badge and its tone: waiting for approval, or faulted.
pub fn item_badge(w: &Value) -> (&'static str, &'static str) {
    if flag(w, "needsGrant") { ("approve", "warn") } else if n(w, "faults") > 0.0 { ("error", "error") } else { ("", "") }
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

/// The chooser's line for a panel.
pub fn pick_status(w: &Value, place: &str) -> &'static str {
    if s(w, "state") != "open" { "closed" } else { match place { "cell" => "already open", "dock" => "docked to a chat", "chip" => "top bar", _ => "Widgets tab" } }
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

/// A version's time as the web's toLocaleString.
pub(crate) fn when(ms: f64) -> String {
    use chrono::TimeZone;
    chrono::Local.timestamp_millis_opt(ms as i64).single().map(|t| t.format("%d/%m/%Y, %H:%M:%S").to_string()).unwrap_or_default()
}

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
    w::ask_confirm(window, cx, w::Ask { title: title.into(), message: "Its source files go too. This cannot be undone.".into(), ok: "Delete".into(), danger: true, ..Default::default() }, move |ok, _, cx| {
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

/// The Panels tab's view (a cached leaf): redrawn when the panels change.
pub struct Screen { _sub: Subscription }
impl Render for Screen {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("panels");
        tab(window, cx)
    }
}

/// This screen's tab ("" for none): its page.
pub fn view(tab: &str, _window: &mut Window, cx: &mut App) -> Option<AnyView> {
    if tab != "panels" { return None; }
    let sig = state(cx);
    Some(cx.new(|cx| Screen { _sub: cx.observe(&sig, |_, _, cx| cx.notify()) }).into())
}

pub(crate) fn msg(title: &'static str, strong: bool, hint: &'static str) -> Div {
    div().flex().flex_col().flex_1().min_w_0().size_full().items_center().justify_center().gap(T::SP_6).p(T::SP_24)
        .child(div().text_size(T::TEXT_26).text_color(T::text_secondary()).opacity(T::PANELS_O_SOFT).child(w::icon(IconName::LayoutDashboard, T::TEXT_26)))
        .child(div().text_size(T::TEXT_13).font_weight(if strong { T::W_BOLD } else { T::W_REGULAR }).text_color(if strong { T::text() } else { T::text_secondary() }).child(title))
        .when(!hint.is_empty(), |d| d.child(div().max_w(T::DIALOG_W).text_center().text_size(T::TEXT_12).text_color(T::text_secondary()).child(hint)))
}

pub(crate) fn tone(t: &str) -> &'static str { match t { "warn" => "warn", "error" => "error", _ => "" } }

/// The tab's state: "loading", "error", "empty", "empty-global", "list".
pub(crate) fn tab_state(cx: &App) -> &'static str {
    rd(cx, |st| {
        if !st.error.is_empty() && (!st.loaded || st.widgets.is_empty()) { "error" }
        else if !st.loaded { "loading" }
        else if st.widgets.is_empty() { if st.project.is_empty() { "empty-global" } else { "empty" } }
        else { "list" }
    })
}

/// The Panels tab (.wg-tab): the list on the left, the selected panel's bar
/// and stage on the right; this screen's overlays (a chip's popover, the
/// driver's inline card) over it.
pub(crate) fn tab(window: &mut Window, cx: &mut App) -> AnyElement {
    let body: AnyElement = match tab_state(cx) {
        "loading" => w::loading("Loading widgets…").size_full().into_any_element(),
        "error" => w::error_state("wg-retry", rd(cx, |st| st.error.clone()), |_, _, cx| retry(cx)).size_full().into_any_element(),
        "empty-global" => msg("No global widgets yet", false, "Select a project to see its widgets. Any of them can be made global from here, to show in every project.").into_any_element(),
        "empty" => msg("No widgets yet", true, "Claude builds these when something is better seen than read: progress on a long task, a table from a database, a build board. Ask for one, or let it decide.").into_any_element(),
        _ => tab_list(window, cx),
    };
    div().size_full().flex().flex_col().min_h_0().bg(T::bg()).child(body).children(overlay(window, cx)).into_any_element()
}

pub(crate) fn tab_list(window: &mut Window, cx: &mut App) -> AnyElement {
    let (list, selected, pane, project) = rd(cx, |st| (tab_order(&st.widgets), st.selected.clone(), st.pane.clone(), st.project.clone()));
    let mut col = div().id("wg-list").flex().flex_col().gap(T::SP_4).p(T::SP_8).size_full().overflow_y_scroll();
    for (i, wv) in list.iter().enumerate() {
        let id = s(wv, "id");
        let (badge, tn) = item_badge(wv);
        let closed = s(wv, "state") != "open";
        let row = w::list_row(("wg-item", i), IconName::LayoutDashboard, s(wv, "title"), "", if badge.is_empty() { item_sub(wv) } else { String::new() }, id == selected)
            .min_h(T::PANELS_ITEM_H)
            .when(closed, |d| d.opacity(T::PANELS_O_SOFT))
            .when(flag(wv, "global"), |d| d.child(w::tag("GLOBAL", "")))
            .when(!badge.is_empty(), |d| d.child(w::tag(badge.to_uppercase(), tone(tn))))
            .on_click(move |_, _, cx| select(&id, cx));
        col = col.child(row);
    }
    let sel = list.iter().find(|w| s(w, "id") == selected).cloned();
    let mut main = div().flex().flex_col().flex_1().min_w_0().min_h_0();
    if let Some(sv) = sel {
        main = main.child(bar(&sv, &pane, &project));
        let id = s(&sv, "id");
        let stage: AnyElement = if pane == "checks" { checks(cx).into_any_element() }
            else if pane == "history" { history(&id, cx).into_any_element() }
            else if s(&sv, "state") != "open" { msg("This widget is closed", false, "Reopen it to see it here and wherever it was placed.").into_any_element() }
            else { body(&project, &id, &At::Tab, T::PANELS_INLINE_MAX, window, cx) };
        main = main.child(div().flex().flex_col().flex_1().min_w_0().min_h_0().child(stage));
    }
    div().flex().flex_1().min_w_0().size_full().min_h_0()
        .child(div().flex_none().w(T::PANELS_LIST_W).h_full().bg(T::bg_secondary()).border_r_1().border_color(T::border()).child(col))
        .child(main)
        .into_any_element()
}

/// The place select of the bar (Move to in turn 5).
pub(crate) fn slot_select(eid: impl Into<SharedString>, wv: &Value) -> impl IntoElement {
    let (labels, values, cur) = slot_options(wv);
    let id = s(wv, "id");
    let eid: SharedString = eid.into();
    div().flex_none().w(T::PANELS_SELECT_W).child(w::dropdown(ElementId::Name(eid), &labels, cur, false, move |i, _, cx| {
        if i != cur { if let Some(v) = values.get(i) { slot(&id, v, cx); } }
    }))
}

/// The tab's bar (.wg-tab-bar) for the selected panel.
pub(crate) fn bar(sv: &Value, pane: &str, project: &str) -> impl IntoElement {
    let id = s(sv, "id");
    let open = s(sv, "state") == "open";
    let pinned = s(sv, "lifecycle") == "pinned";
    let scope = scope_of(sv, project);
    let (i1, i2, i3, i4, i5, i6, i7) = (id.clone(), id.clone(), id.clone(), id.clone(), id.clone(), id.clone(), id);
    let (pc, ph) = (pane == "checks", pane == "history");
    w::toolbar().px(T::SP_10).bg(T::bg_secondary())
        .child(div().flex_1().min_w_0().truncate().text_size(T::TEXT_13).font_weight(T::W_SEMIBOLD).text_color(T::text()).child(s(sv, "title")))
        .when(open, |d| d.child(slot_select("wg-slot", sv)))
        .child(w::button("wg-pin", if pinned { "Kept" } else { "Keep" }).icon(IconName::Star).on_click(move |_, _, cx| keep(&i1, cx)))
        .when(scope == "local", |d| d.child(w::button("wg-global", "Make global").icon(IconName::Globe).on_click(move |_, _, cx| set_scope(&i2, true, cx))))
        .when(scope == "global", |d| d.child(w::primary("wg-global", "Global").icon(IconName::Globe).on_click(move |_, _, cx| set_scope(&i3, false, cx))))
        .when(scope == "other", |d| d.child(w::tag(format!("GLOBAL · FROM {}", s(sv, "home").to_uppercase()), "")))
        .child(w::icon_button("wg-reload", IconName::RefreshCw, "Reload").on_click(move |_, _, cx| { show_pane("", cx); reload_id(&i4, cx); }))
        .child(w::toggle("wg-checks", "Checks", pc).icon(IconName::Eye).on_click(move |_, _, cx| show_pane(if pc { "" } else { "checks" }, cx)))
        .child(w::toggle("wg-history", "History", ph).icon(IconName::RotateCcw).on_click(move |_, _, cx| show_pane(if ph { "" } else { "history" }, cx)))
        .when(open, |d| d.child(w::button("wg-close", "Close").on_click(move |_, _, cx| close(&i5, cx))))
        .when(!open, |d| d.child(w::primary("wg-reopen", "Reopen").on_click(move |_, _, cx| reopen(&i6, cx))))
        .child(w::danger("wg-delete", "").icon(IconName::Trash).tooltip("Delete this widget and its files").on_click(move |_, window, cx| delete(&i7, window, cx)))
}

/// "Checks": the screenshots from Claude's last check of the panel.
pub(crate) fn checks(cx: &App) -> impl IntoElement {
    let (state, shots) = rd(cx, |st| (st.checks_state.clone(), st.shots.clone()));
    let mut row = div().id("wg-shots").flex().gap(T::SP_8).pt(T::SP_8).pb(T::SP_4).overflow_x_scroll();
    for (cap, img) in shots {
        let pic: AnyElement = match img {
            Some((im, iw, ih)) => div().h(T::PANELS_SHOT_H).w(T::PANELS_SHOT_H * (iw / ih)).rounded(T::R_CONTROL).border_1().border_color(T::border()).overflow_hidden()
                .child(img_el(im)).into_any_element(),
            None => div().size(T::PANELS_SHOT_H).rounded(T::R_CONTROL).border_1().border_color(T::border()).bg(T::bg()).flex().items_center().justify_center().child(w::spinner(T::ICON_LG)).into_any_element(),
        };
        row = row.child(div().flex().flex_col().flex_none().gap(T::SP_4).child(pic).child(div().font_family(T::MONO).text_size(T::TEXT_11).text_color(T::text_muted()).child(cap)));
    }
    div().id("wg-checks-pane").flex().flex_col().gap(T::SP_10).p(T::SP_12).size_full().overflow_y_scroll()
        .child(div().text_size(T::TEXT_13).font_weight(T::W_BOLD).text_color(T::text()).child("What Claude saw when it last checked this widget"))
        .when(state == "loading", |d| d.child(w::loading("Loading…")))
        .when(state == "list", |d| d.child(row))
        .when(state == "none", |d| d.child(div().text_size(T::TEXT_13).text_color(T::text_muted()).child("No check has been run yet. Claude renders a widget with widget_render before calling it done.")))
}

pub(crate) fn img_el(im: Arc<Image>) -> Img { img(im).size_full().object_fit(ObjectFit::Contain) }

/// "History": earlier versions, the newest first; Restore on all but it.
pub(crate) fn history(id: &str, cx: &App) -> impl IntoElement {
    let (state, versions) = rd(cx, |st| (st.versions_state.clone(), st.versions.clone()));
    let mut col = div().id("wg-history-pane").flex().flex_col().gap(T::SP_10).p(T::SP_12).size_full().overflow_y_scroll()
        .when(state == "loading", |d| d.child(w::loading("Loading versions…")))
        .when(state == "empty", |d| d.child(div().text_size(T::TEXT_13).text_color(T::text_secondary()).child("No versions yet.")));
    for (i, v) in versions.iter().enumerate() {
        let ver = s(v, "version");
        let (id2, ver2) = (id.to_string(), ver.clone());
        col = col.child(div().flex().flex_none().items_center().gap(T::SP_10).px(T::SP_10).py(T::SP_8).rounded(T::R_CONTROL).border_1().border_color(T::border())
            .child(div().text_size(T::TEXT_12).font_weight(T::W_BOLD).text_color(T::text()).child(format!("v{ver}")))
            .child(div().flex_1().min_w_0().text_size(T::TEXT_12).text_color(T::text_secondary()).child(when(n(v, "at"))))
            .when(i == 0, |d| d.child(w::tag("CURRENT", "")))
            .when(i > 0, |d| d.child(w::button(("wg-restore", i), "Restore").on_click(move |_, _, cx| restore(&id2, &ver2, cx)))));
    }
    col
}

/// The chooser in a "Panel" pane (the web's mountPicker): every panel of
/// the project, the newest first; one already in the workbench is greyed.
pub(crate) fn picker(key: &str, cx: &App) -> AnyElement {
    let (p, mut list) = rd(cx, |st| (st.project.clone(), st.widgets.clone()));
    if list.is_empty() {
        return msg("No widgets in this project yet", true, "Ask Claude for one in a chat: \u{201c}make a widget showing…\u{201d}, or \u{201c}show me a live widget of this task\u{201d}.").into_any_element();
    }
    list.sort_by(|a, b| n(b, "updatedAt").total_cmp(&n(a, "updatedAt")));
    let live = live_chats(&p, cx);
    let mut col = div().id("wg-picker").flex().flex_col().gap(T::SP_4).p(T::SP_10).size_full().overflow_y_scroll()
        .child(div().pb(T::SP_4).text_size(T::TEXT_11).font_weight(T::W_BOLD).text_color(T::text_secondary()).child("Choose a widget to open here"));
    for (i, wv) in list.iter().enumerate() {
        let place = place_of(wv, &live);
        let here = place == "cell";
        let (k, id) = (key.to_string(), s(wv, "id"));
        col = col.child(w::list_row(("wg-pick", i), IconName::LayoutDashboard, s(wv, "title"), "", pick_status(wv, place), false)
            .min_h(T::PANELS_ITEM_H)
            .when(here, |d| d.opacity(T::PANELS_O_SOFT).cursor_default())
            .when(!here, |d| d.on_click(move |_, _, cx| pick(&k, &id, cx))));
    }
    col.into_any_element()
}
