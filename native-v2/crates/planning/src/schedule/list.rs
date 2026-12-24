//! The bar and the list: a row for each schedule, with when it runs, what it
//! does, its switch and "…" (`drawBar`, `rowEl`). Only the rows on the
//! screen are made.

use super::{draft::ss, rules, sizes, store::{self, titled, Sched}};
use crundi_core::{day::{date_text, DateOpts}, pace, sched_words as words};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::rc::Rc;

// ─── Its words ───

/// When, and on which conditions: "Mon, Sat at 07:30, if 5h usage below 60%".
pub fn when_line(x: &Value, now: i64) -> String {
    let when = words::when_words(&chrono::Local, &rules::when_of(x), now);
    let conds: Vec<String> = rules::conditions(x).iter().map(|c| words::cond_words(c, Some(&rules::label))).filter(|c| !c.is_empty()).collect();
    if conds.is_empty() { when } else { format!("{when}, if {}", conds.join(" and ")) }
}

/// What it does, and the first line of its prompt.
pub fn does_line(x: &Value, services: &Value) -> String {
    let a = &x["action"];
    let does = words::does_words(a, services);
    let prompt = ss(a, "prompt");
    let first = prompt.lines().map(str::trim).find(|l| !l.is_empty()).filter(|_| a["kind"] == "agent" || a["kind"] == "chat");
    match first { Some(l) if does.is_empty() => l.into(), Some(l) => format!("{does} · {l}"), None => does }
}

/// "Ran 07:05" today, "Ran yesterday", "Ran 20 Dec".
pub fn ran(at: &Value, now: i64) -> w::Words {
    use chrono::TimeZone as _;
    let day = |ms: i64| chrono::Local.timestamp_millis_opt(ms).single().map(|t| t.date_naive());
    let (Some(ms), Some(today)) = (pace::to_ms(at).filter(|_| words::js_truthy(Some(at))), day(now)) else { return w::Words::default() };
    if day(ms) == Some(today) { return w::words("Ran ").mono(date_text(&chrono::Local, ms, now, DateOpts::default())); }
    if day(ms) == today.pred_opt() { return w::words("Ran yesterday"); }
    w::words(format!("Ran {}", date_text(&chrono::Local, ms, now, DateOpts { clock: false, ..Default::default() })))
}

pub fn now() -> i64 { chrono::Utc::now().timestamp_millis() }

// ─── The bar ───

pub struct Bar { store: Entity<Sched>, _sub: Subscription }

impl Bar {
    pub fn new(store: Entity<Sched>, cx: &mut Context<Self>) -> Self { Bar { _sub: cx.observe(&store, |_, _, cx| cx.notify()), store } }
}

impl Render for Bar {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("schedule-bar");
        let s = self.store.read(cx);
        let filter = (!s.project.is_empty()).then(|| {
            let names = vec![s.lists().project_name(&s.project).into(), "All projects".into()];
            div().flex_shrink(1.).w(sizes::FILTER_W).min_w_0().child(w::dropdown_of("sched-filter", names, s.all as usize, false, true, |i, _, cx| { store::upd(cx, |s, cx| s.set_all(i == 1, cx)); }))
        });
        w::page_bar().children(filter).child(w::bar_space())
            .child(w::small_button("sched-add", "Add", Some(IconName::Plus), w::Kind::Primary).on_click(|_, window, cx| store::open(None, window, cx)))
    }
}

// ─── The menu ───

/// What can be done with a schedule, from its row and from its page.
fn menu_rows(x: &Value, on_page: bool) -> Vec<w::MenuRow> {
    let mut rows = vec![w::MenuRow::title(titled(&ss(x, "name")).to_string())];
    if !on_page { rows.push(w::MenuRow::item("edit", "Edit").icon(IconName::Pencil)); }
    if !rules::hook_url("", x).is_empty() && rules::when_of(x)["mode"] == "webhook" { rows.push(w::MenuRow::item("copy", "Copy the address").icon(IconName::Copy)); }
    let sep = rows.len() > 1;
    let gone = w::MenuRow::item("delete", "Delete").icon(IconName::Trash).danger();
    rows.push(if sep { gone.sep() } else { gone });
    rows
}

pub fn menu(x: &Value, on_page: bool) -> w::RowMenu {
    let (id, name, x) = (ss(x, "id"), ss(x, "name"), Rc::new(x.clone()));
    let named = if name.is_empty() { "this schedule".to_string() } else { name.clone() };
    let x2 = x.clone();
    w::row_menu(ElementId::Name(format!("sched-menu-{}-{id}", if on_page { "page" } else { "row" }).into()), &named, move |_| menu_rows(&x, on_page), move |what, window, cx| match what.as_str() {
        "edit" => store::open(Some(&id), window, cx),
        "copy" => store::copy_address(&x2, cx),
        "delete" => store::ask_delete(&id, &name, window, cx),
        _ => {}
    }).tip(if on_page { "More for this schedule".to_string() } else { format!("More for {named}") })
}

// ─── The list ───

pub struct List { store: Entity<Sched>, _sub: Subscription }

impl List {
    pub fn new(store: Entity<Sched>, cx: &mut Context<Self>) -> Self { List { _sub: cx.observe(&store, |_, _, cx| cx.notify()), store } }
}

/// The kit's switch with the keys: Tab reaches it, Space and Enter turn it.
pub fn switch(id: ElementId, on: bool, says: String, keys: &FocusHandle, window: &Window, flip: w::Act) -> Stateful<Div> {
    let (f, g) = (flip.clone(), flip);
    w::looks::key_focus(div().id(ElementId::from((id.clone(), "keys"))), keys, T::R_PANEL, window).flex_none().rounded(T::R_PANEL).role(Role::Switch).aria_label(says.clone())
        .on_key_down(move |e, window, cx| if matches!(e.keystroke.key.as_str(), "space" | "enter") && !e.is_held && !e.keystroke.modifiers.modified() { cx.stop_propagation(); f(window, cx); })
        .child(w::tip(div().id("tip"), says).child(w::switch(id, on, move |_, window, cx| g(window, cx))))
}

fn row(s: &Sched, x: &Value, now: i64, services: &Value, window: &mut Window, cx: &mut App) -> AnyElement {
    let id = ss(x, "id");
    let name = titled(&ss(x, "name")).to_string();
    let on = s.is_on(x);
    let (when, does) = (when_line(x, now), does_line(x, services));
    let live = on && !words::past(&chrono::Local, &rules::when_of(x), now);
    let (open, turn) = (id.clone(), id.clone());
    let m = menu(x, false);
    let mut r = w::lrow(ElementId::Name(format!("sched-open-{id}").into()), name.clone()).dot(if live { "ok" } else { "idle" }, false).note(when.clone()).sub(does.clone())
        .rt(ran(&x["lastRun"], now), w::Words::default()).off(!on).tip(format!("{name}\n{when}\n{does}")).on(move |window, cx| store::open(Some(&open), window, cx));
    let keys = s.keys.get(&id);
    if let Some(k) = keys { r = r.keys(&k.row); }
    let project = s.shows_all().then(|| { let p = s.lists().project_name(&ss(x, "project")); w::tip(div().id("project").flex_none().max_w(sizes::TAG_MAX_W), format!("Project: {p}")).child(w::tag(p, "").max_w_full().truncate()) });
    let line = div().id(ElementId::Name(format!("sched-row-{id}").into())).flex().items_center().gap(T::S_2).w_full().max_w(T::PAGE_COL).min_w_0().pr(T::S_2).rounded(T::R_CTL)
        .role(Role::ListItem).hover(|d| d.bg(T::bg2()))
        .when_some(keys, |d, k| d.track_focus(&k.line))
        .child(div().flex_1().min_w_0().child(r))
        .children(project)
        .when_some(keys, |d, k| d.child(switch(ElementId::Name(format!("sched-pow-{id}").into()), on, format!("{name}: {}", if on { "on, switch off" } else { "off, switch on" }), &k.switch, window, w::act(move |_, cx| { store::upd(cx, |s, cx| s.turn(&turn, cx)); }))))
        .child(m.button(window, cx));
    m.on(line, window, cx).into_any_element()
}

/// In the list's place: why there is none.
fn state(s: &Sched) -> Option<AnyElement> {
    let whole = |e: AnyElement| Some(div().flex().flex_col().flex_1().min_h_0().w_full().max_w(T::PAGE_COL).mx_auto().p(T::S_4).child(e).into_any_element());
    let Some(rows) = &s.rows else {
        if let Some(e) = &s.err { return whole(w::not_loaded("sched-failed", "the schedules", e, Some(w::act(|_, cx| { store::upd(cx, |s, cx| s.load(cx)); }))).name("schedules").icon(Ico::Clock).into_any_element()); }
        return whole(div().id("sched-loading").flex().flex_1().items_center().justify_center().when(s.slow, |d| d.role(Role::Status).aria_label("Loading schedules").child(w::spinner(T::SPIN))).into_any_element());
    };
    if !rows.is_empty() { return None; }
    whole(w::empty_state(if s.shows_all() { "No scheduled tasks" } else { "No scheduled tasks for this project" }).icon(Ico::Clock)
        .body("Run an agent, a background chat, a command or a service at a time you set, or when an address is called.")
        .action(w::small_button("sched-add-first", "Add schedule", Some(IconName::Plus), w::Kind::Primary).on_click(|_, window, cx| store::open(None, window, cx))).into_any_element())
}

/// The thumb of a list that is longer than its room.
fn thumb(list: &ListState) -> impl IntoElement {
    let l = list.clone();
    canvas(move |b, window, cx| {
        let (len, more, at, me) = (b.size.height, l.max_offset_for_scrollbar().y, -l.scroll_px_offset_for_scrollbar().y, window.current_view());
        let to = l.clone();
        let mut bar = w::scrollbar("sched-list-y", true, len.into(), (len + more).into(), at.into(), px(0.), window, cx, move |y, _, cx| { to.set_offset_from_scrollbar(point(px(0.), -px(y))); cx.notify(me); })?;
        bar.prepaint_as_root(b.origin, b.size.into(), window, cx);
        Some(bar)
    }, |_, bar, window, cx| if let Some(mut bar) = bar { bar.paint(window, cx) }).absolute().inset_0()
}

impl Render for List {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("schedule");
        let s = self.store.read(cx);
        let root = div().relative().flex().flex_col().size_full().min_h_0().text_color(T::t1());
        if let Some(e) = state(s) { return root.child(e); }
        let (n, store, scroll, now) = (s.list.item_count(), self.store.clone(), s.list.clone(), now());
        let services = Rc::new(json!(s.services.as_deref()));
        // (It is there, and only not refreshed.)
        let failed = s.err.as_ref().map(|e| {
            let e = if let w::LoadError::Missing = e { &w::LoadError::Said("Not found".into()) } else { e };
            w::not_loaded("sched-failed", "the schedules", e, Some(w::act(|_, cx| { store::upd(cx, |s, cx| s.load(cx)); }))).again(true)
        });
        root.children(failed.map(|e| div().flex_none().w_full().px(T::S_4).pt(T::S_3).child(div().w_full().max_w(T::PAGE_COL).mx_auto().child(e))))
            .child(div().relative().flex().flex_col().flex_1().w_full().min_h_0()
                .child(list(scroll.clone(), move |i, window, cx| store.update(cx, |s, cx| {
                    let Some(x) = s.rows.as_ref().and_then(|r| r.get(i)).cloned() else { return div().into_any_element() };
                    div().w_full().px(T::S_4).when(i == 0, |d| d.pt(T::S_4)).when(i + 1 == n, |d| d.pb(T::S_4)).flex().justify_center().child(row(s, &x, now, &services, window, cx)).into_any_element()
                })).size_full())
                .child(thumb(&scroll)))
    }
}

#[cfg(test)]
mod tests {
    use super::{does_line, ran, when_line};
    use serde_json::{json, Value};

    #[test]
    fn a_rows_words() {
        let x = json!({ "when": { "mode": "recurring", "time": "07:30", "days": [1, 6] }, "conditions": [{ "type": "usage", "metric": "5h", "op": "below", "value": 60 }, { "type": "kanban", "taskId": "t", "status": "in_progress" }, { "type": "moon" }],
            "action": { "kind": "chat", "model": "sonnet", "prompt": "\n  Read the wind\nand more" } });
        assert_eq!(when_line(&x, 0), "Mon, Sat at 07:30, if 5h usage below 60% and a card is in progress");
        assert_eq!(does_line(&x, &json!([])), "Background chat · sonnet · Read the wind");
        assert_eq!(does_line(&json!({ "action": { "kind": "command", "command": "npm test", "prompt": "left over" } }), &json!([])), "Runs npm test");
        // One this client does not know says nothing, and stands.
        assert_eq!((does_line(&json!({ "action": { "kind": "moon" } }), &json!([])), when_line(&json!({}), 0)), (String::new(), "No time set".into()));
    }

    #[test]
    fn when_it_ran() {
        use chrono::{Duration, Local, TimeZone as _};
        let noon = Local.with_ymd_and_hms(2026, 12, 24, 12, 0, 0).unwrap();
        let at = |t: chrono::DateTime<Local>| ran(&json!(t.to_rfc3339()), noon.timestamp_millis()).plain().to_string();
        assert_eq!(at(noon - Duration::minutes(295)), "Ran 07:05");
        assert_eq!(at(noon - Duration::days(1)), "Ran yesterday");
        assert_eq!(at(noon - Duration::days(4)), "Ran 20 Dec");
        assert!(ran(&Value::Null, 0).is_empty() && ran(&json!(""), 0).is_empty());
    }
}
