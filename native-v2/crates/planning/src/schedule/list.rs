//! The list: its loads, what can be done with a row, and how it is drawn.

use super::{draft::*, rules, toast_err, in_view, Sched};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};

pub(super) fn enc(v: &str) -> String {
    v.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// The web's "last run …" (toLocaleString).
pub(super) fn last_run(iso: &str) -> String {
    if iso.is_empty() { return String::new(); }
    let t = crundi_core::sched::when_label(&json!({ "trigger": { "type": "time", "at": iso } }));
    format!("last run {}", if t.is_empty() { iso.to_string() } else { t })
}

impl Sched {
    /// GET /api/schedules (this project's, or all).
    pub(super) fn load(&mut self, cx: &mut Context<Self>) {
        let p = crundi_shell::project(cx);
        let proj = if !self.all && !p.is_empty() { p } else { String::new() };
        self.load_gen += 1;
        let generation = self.load_gen;
        let path = if proj.is_empty() { "/api/schedules".to_string() } else { format!("/api/schedules?project={}", enc(&proj)) };
        let me = cx.entity().downgrade();
        crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| {
            let _ = me.update(cx, |s, cx| {
                if s.load_gen != generation { return; }
                match r {
                    Err(e) => { s.error = format!("Error: {e}"); s.state = "error"; }
                    Ok(v) if !truthy(&v["ok"]) => { let e = ss(&v, "error"); s.error = if e.is_empty() { "Failed".into() } else { e }; s.state = "error"; }
                    Ok(v) => {
                        s.schedules = v["schedules"].as_array().cloned().unwrap_or_default();
                        let n = s.schedules.len();
                        s.list.reset(n);
                        s.services = v["services"].as_array().cloned().unwrap_or_default();
                        s.state = "ok";
                    }
                }
                cx.notify();
            });
        });
    }

    /// POST /api/schedules (schedPost): a refusal in a toast, then the list again.
    pub(super) fn post(&mut self, body: Value, cx: &mut Context<Self>, then: impl FnOnce(Value, &mut Sched, &mut Window, &mut Context<Sched>) + 'static) {
        crundi_shell::call(cx, move |api| api.post("/api/schedules", &body), move |r, cx| {
            in_view(cx, move |s, window, cx| {
                let v = match r {
                    Ok(v) => { if !truthy(&v["ok"]) { let e = ss(&v, "error"); toast_err(window, cx, if e.is_empty() { "Failed" } else { &e }); } v }
                    Err(e) => { toast_err(window, cx, &format!("Error: {e}")); json!({ "ok": false }) }
                };
                s.load(cx);
                then(v, s, window, cx);
            });
        });
    }

    pub(super) fn act(&mut self, a: &str, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        match a {
            "add" => self.open(None, cx),
            "edit" => self.open(Some(id.to_string()), cx),
            "filter" => { self.all = !self.all; self.load(cx); cx.notify(); }
            "delete" => {
                let Some(name) = self.schedules.iter().find(|x| ss(x, "id") == id).map(|x| ss(x, "name")) else { return };
                let id = id.to_string();
                let me = cx.entity().downgrade();
                w::ask_confirm(window, cx, w::Ask { title: format!("Delete schedule \"{name}\"?").into(), ok: "Delete".into(), danger: true, ..Default::default() }, move |ok, _, cx| {
                    if !ok { return; }
                    // (Deferred: the answer may come from inside this screen's own update.)
                    let (id, me) = (id.clone(), me.clone());
                    cx.defer(move |cx| { let _ = me.update(cx, |s, cx| s.post(json!({ "action": "delete", "id": id }), cx, |_, _, _, _| {})); });
                });
            }
            "enable" => {
                let Some(on) = self.schedules.iter().find(|x| ss(x, "id") == id).map(|x| truthy(&x["enabled"])) else { return };
                self.post(json!({ "action": "enable", "id": id, "enabled": !on }), cx, |_, _, _, _| {});
            }
            _ => {}
        }
    }

    pub(super) fn render_list(&mut self, cx: &mut Context<Self>) -> AnyElement {
        let has_project = !crundi_shell::project(cx).is_empty();
        let filter = !self.all;
        let tb = w::toolbar().px(T::SP_12).py(T::SP_10).gap(T::SP_8)
            .child(w::primary("sched-add", "+ Add schedule").on_click(cx.listener(|s, _, window, cx| s.act("add", "", window, cx))))
            .child(div().flex_1())
            .when(has_project, |d| d.child(w::toggled("sched-filter", if filter { "This project" } else { "All projects" }, filter)
                .on_click(cx.listener(|s, _, window, cx| s.act("filter", "", window, cx)))));
        // The project on each row when the filter is off (the web's !scheduleFilter).
        let show_proj = !filter;
        let body = if self.schedules.is_empty() {
            w::empty_icon(IconName::Clock, if filter && has_project { "No scheduled tasks for this project" } else { "No scheduled tasks" }).into_any_element()
        } else {
            // A virtualised list (only the schedules on screen are drawn): the
            // list's padding (sp-12 across, sp-10 down) and its gap (sp-8) per row.
            if self.list.item_count() != self.schedules.len() { self.list.reset(self.schedules.len()); }
            let n = self.schedules.len();
            list(self.list.clone(), cx.processor(move |s: &mut Sched, i: usize, _, cx| {
                let Some(x) = s.schedules.get(i).cloned() else { return div().into_any_element() };
                div().w_full().px(T::SP_12).pt(if i == 0 { T::SP_10 } else { T::SP_8 }).when(i + 1 == n, |d| d.pb(T::SP_10))
                    .child(s.item(i, &x, show_proj, cx)).into_any_element()
            })).flex_1().min_h_0().into_any_element()
        };
        div().flex().flex_col().size_full().child(tb).child(body).into_any_element()
    }

    /// One schedule (.sched-item): the switch, the body (a click edits), Edit and Delete.
    pub(super) fn item(&self, i: usize, x: &Value, show_proj: bool, cx: &mut Context<Self>) -> AnyElement {
        let id = ss(x, "id");
        let on = truthy(&x["enabled"]);
        let summary = rules::action_summary(&x["action"], &self.services);
        let when = rules::when_summary(rules::effective_when(x).as_ref());
        let conds: Vec<String> = x["conditions"].as_array().map(|a| a.iter().filter(|c| ss(c, "type") != "time").map(rules::cond_summary).collect()).unwrap_or_default();
        let last = last_run(&ss(x, "lastRun"));
        let me = cx.entity().downgrade();
        let (id1, id2, id3, id4) = (id.clone(), id.clone(), id.clone(), id.clone());
        let power = w::tip(div().id(("sched-pow-tip", i)).pt(T::SP_2).flex_none()
            .child(w::switch(("sched-pow", i), on, move |_, window, cx| { let id = id1.clone(); let _ = me.update(cx, |s, cx| s.act("enable", &id, window, cx)); })),
            if on { "Enabled — click to disable" } else { "Disabled — click to enable" });
        let mut chips = div().flex().flex_wrap().min_w_0().gap(T::SP_4).pt(T::SP_6).child(w::tag(when, "").max_w_full().truncate());
        for c in conds { chips = chips.child(w::tag(c, "").max_w_full().truncate()); }
        let body = div().id(("sched-body", i)).flex().flex_col().flex_1().min_w_0().gap(T::SP_2).cursor_pointer()
            .on_click(cx.listener(move |s, _, window, cx| s.act("edit", &id2, window, cx)))
            .child(div().flex().items_center().gap(T::SP_6).min_w_0()
                .child(div().min_w_0().text_size(T::TEXT_14).font_weight(T::W_SEMIBOLD).text_color(T::text()).child(ss(x, "name")))
                .when(show_proj, |d| d.child(w::badge(ss(x, "project")))))
            .when(!summary.is_empty(), |d| d.child(div().min_w_0().text_size(T::TEXT_13).text_color(T::text_secondary()).child(summary)))
            .child(chips)
            .when(!last.is_empty(), |d| d.child(div().pt(T::SP_4).text_size(T::TEXT_10).text_color(T::text_muted()).child(last)));
        // The row (.sched-item): the shared card.
        w::card().flex_row().items_start().gap(T::SP_10).px(T::SP_12).py(T::SP_10)
            .when(!on, |d| d.opacity(T::SCHED_O_OFF))
            .child(power)
            .child(body)
            .child(div().flex().flex_none().gap(T::SP_2)
                .child(w::icon_button(("sched-edit", i), IconName::Pencil, "Edit").on_click(cx.listener(move |s, _, window, cx| s.act("edit", &id3, window, cx))))
                .child(w::icon_button(("sched-del", i), IconName::Trash, "Delete").on_click(cx.listener(move |s, _, window, cx| s.act("delete", &id4, window, cx)))))
            .into_any_element()
    }
}
