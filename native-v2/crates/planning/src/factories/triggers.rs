//! What starts a factory by itself: a trigger's row and its dialog (kanban,
//! schedule, webhook with its security, sample preview, URL, key or secret,
//! history) (10.1).

use super::model::{self, arr, b, n, s};
use super::parts::{self, btn, field, note, Line, RunRow, Sec, P};
use super::start::{modal, pair, sel, set, with, MERGE};
use super::store;
use super::{act as fact, with as fwith};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{collections::HashMap, fmt};

pub(super) const BUSY: [&str; 3] = ["manager", "queue", "skip"];
pub(super) const KINDS: [&str; 3] = ["kanban", "schedule", "webhook"];

#[derive(Default)]
pub struct Tr {
    pub(super) open: bool,
    pub(super) loading: bool,
    pub(super) empty: bool,
    pub(super) title: String,
    pub(super) project: String,
    pub(super) saved: Option<Value>,
    pub(super) factories: Vec<Value>,
    pub(super) cur: Value,
    pub(super) sections: HashMap<String, String>,
    pub(super) rows: Vec<Sec>,
    pub(super) preview: Vec<Line>,
    pub(super) history: Vec<String>,
    pub(super) sample_open: bool,
    pub(super) history_open: bool,
    pub(super) hook: Option<Hook>,
    pub(super) gn: u64,
}

#[derive(Default, Clone, PartialEq)]
pub struct Hook { pub(super) url: String, pub(super) signed: bool, pub(super) secret: String, pub(super) hint: String, pub(super) curl: String, pub(super) seen: String }
/// (The address holds its key, the example the secret: neither is ever written out. The same below for a PIN and a passphrase.)
impl fmt::Debug for Hook { fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result { f.debug_struct("Hook").field("signed", &self.signed).field("hint", &self.hint).field("seen", &self.seen).finish_non_exhaustive() } }

/// A trigger's row, with its times as of `now`.
pub(super) fn trigger_row(t: &Value, now: f64) -> RunRow {
    let q = arr(t, "queue").len();
    RunRow {
        id: s(t, "id"), name: s(t, "name"), task: model::trigger_when(t), meta: model::trigger_last(t, now), off: !b(t, "enabled"),
        tag1: if b(t, "enabled") { String::new() } else { "off".into() }, tag2: if q > 0 { format!("{q} waiting") } else { String::new() }, ..Default::default()
    }
}

// ─── A trigger ───

/// A project's trigger, by its id ("": a new one).
pub(super) fn open(project: &str, id: &str, cx: &mut App) {
    let of = { let p = fwith(cx, |f| f.panel.project.clone()); store::handles(cx).lists.read(cx).of(&p) };
    let saved = of.triggers.iter().find(|t| s(t, "id") == id && !id.is_empty()).cloned();
    parts::pwith(cx, |p| parts::forget(p, "trig|"));
    let gn = with(cx, |d| { let g2 = d.tr.gn + 1; d.tr = Tr { open: true, loading: true, title: if saved.is_some() { "Trigger".into() } else { "New trigger".into() }, project: project.to_string(), saved: saved.clone(), gn: g2, ..Default::default() }; g2 });
    parts::get(cx, "/api/factories".into(), move |lib, cx| {
        if with(cx, |d| d.tr.gn != gn) { return; }
        let saved = with(cx, |d| d.tr.saved.clone());
        let list: Vec<Value> = arr(&lib, "factories").iter().filter(|f| b(f, "runnable") || saved.as_ref().map(|t| s(t, "factoryId") == s(f, "id")).unwrap_or(false)).cloned().collect();
        if list.is_empty() { with(cx, |d| { d.tr.loading = false; d.tr.empty = true; }); return; }
        let cur = saved.clone().unwrap_or_else(|| json!({ "name": "", "enabled": true, "kind": "kanban", "factoryId": s(&list[0], "id"), "schedule": { "at": "09:00", "days": [] }, "kanban": { "status": "todo" }, "cr": { "title": "", "sections": {} }, "mergeMode": "", "ifBusy": "queue" }));
        with(cx, |d| { d.tr.factories = list.clone(); d.tr.cur = cur; });
        render_kind(cx, true);
        render_hook(saved.as_ref(), cx);
        render_history(cx, saved.as_ref());
        with(cx, |d| d.tr.loading = false);
    });
}

fn tr_get(cx: &mut App, k: &str) -> String { with(cx, |d| s(&d.tr.cur, k)) }

/// renderKind(): a new webhook tells the Manager; then the CR.
fn render_kind(cx: &mut App, first: bool) {
    let new = with(cx, |d| d.tr.saved.is_none());
    if !first && tr_get(cx, "kind") == "webhook" && new && tr_get(cx, "ifBusy") == "queue" { with(cx, |d| d.tr.cur["ifBusy"] = json!("manager")); }
    render_cr(cx);
}

/// renderCr(): the change request box, keeping what was typed by section.
fn render_cr(cx: &mut App) {
    let (cur, factories, saved_none) = with(cx, |d| (d.tr.cur.clone(), d.tr.factories.clone(), d.tr.saved.is_none()));
    let kind = s(&cur, "kind");
    let f = factories.iter().find(|x| s(x, "id") == s(&cur, "factoryId")).cloned().unwrap_or(Value::Null);
    let tpl = arr(&f, "crTemplate").to_vec();
    let mut keep = with(cx, |d| d.tr.sections.clone());
    let first = keep.is_empty();
    let mut title = s(&cur["cr"], "title");
    if kind != "kanban" {
        for v in keep.values_mut() { if v.contains("{{card.") || v.contains("{{ card.") { v.clear(); } }
        if title.contains("{{card.") || title.contains("{{ card.") { title.clear(); }
    }
    if title.is_empty() && kind == "kanban" { title = "{{card.title}}".into(); }
    let mut sections: HashMap<String, String> = HashMap::new();
    let rows: Vec<Sec> = tpl.iter().map(|sec| {
        let id = s(sec, "id");
        let v = if !first && keep.contains_key(&id) { keep[&id].clone() } else {
            let saved_v = s(&cur["cr"]["sections"], &id);
            if !saved_v.is_empty() { saved_v } else if kind == "kanban" && saved_none { match id.as_str() { "goal" => "{{card.description}}".into(), "done" => "{{card.todos}}".into(), _ => String::new() } } else { String::new() }
        };
        sections.insert(id.clone(), v.clone());
        Sec { id, label: s(sec, "label"), hint: s(sec, "hint"), required: false, rows: 2, value: v, bad: false }
    }).collect();
    with(cx, |d| { d.tr.sections = sections; d.tr.cur["cr"]["title"] = json!(title); d.tr.rows = rows; });
}

fn render_hook(tr: Option<&Value>, cx: &mut App) {
    let Some(tr) = tr.filter(|t| s(t, "kind") == "webhook") else { with(cx, |d| d.tr.hook = None); return };
    let wh = &tr["webhook"];
    let signed = s(wh, "auth") == "signature";
    let u = format!("{}/api/factory-hook/trigger/{}{}", parts::base(cx), s(tr, "id"), if signed { String::new() } else { format!("?key={}", s(wh, "key")) });
    let ts = s(wh, "timestampHeader");
    let sh = s(wh, "signatureHeader");
    let secret = s(wh, "secret");
    let hint = if signed { format!("Send the signature in {sh} as hex (or sha256=<hex>){}. Grafana: in the webhook contact point set HMAC Signature with this secret{}.", if ts.is_empty() { String::new() } else { format!(", and the time in {ts}; sign \"<time>:<body>\"") }, if ts.is_empty() { "" } else { " and this timestamp header" }) } else { String::new() };
    let curl = if signed {
        if ts.is_empty() { format!("body='{{\"messageId\": \"a1\", \"message\": \"test\"}}'; sig=$(printf '%s' \"$body\" | openssl dgst -sha256 -hmac '{secret}' -hex | sed 's/.* //'); curl -X POST -H 'Content-Type: application/json' -H \"{sh}: $sig\" -d \"$body\" '{u}'") } else { String::new() }
    } else { format!("curl -X POST -H 'Content-Type: application/json' -d '{{\"messageId\": \"a1\", \"message\": \"test\"}}' '{u}'") };
    let seen = n(tr, "seenCount") as i64;
    let h = Hook { url: u, signed, secret, hint, curl, seen: if seen > 0 { format!("{seen} idempotency key{} remembered (30 days).", if seen == 1 { "" } else { "s" }) } else { String::new() } };
    with(cx, |d| d.tr.hook = Some(h));
}

fn render_history(cx: &mut App, tr: Option<&Value>) {
    let now = model::now_ms();
    let lines: Vec<String> = tr.map(|t| arr(t, "history").iter().map(|h| model::trigger_history_line(h, now)).collect()).unwrap_or_default();
    with(cx, |d| d.tr.history = lines);
}

fn collect(cx: &mut App) -> Value {
    with(cx, |d| {
        let c = &d.tr.cur;
        let sections: serde_json::Map<String, Value> = d.tr.sections.iter().filter(|(_, v)| !v.trim().is_empty()).map(|(k, v)| (k.clone(), json!(v))).collect();
        let wh = &c["webhook"];
        let at = { let a = s(&c["schedule"], "at"); if a.is_empty() { "09:00".to_string() } else { a } };
        let status = { let st = s(&c["kanban"], "status"); if st.is_empty() { "todo".to_string() } else { st } };
        let sig: String = { let x = s(wh, "signatureHeader"); if x.is_empty() { "x-crundi-signature".into() } else { x } };
        let auth = if s(wh, "auth") == "signature" { "signature" } else { "key" };
        let enabled = c.get("enabled").map(|x| x != &json!(false)).unwrap_or(true);
        let mut t = json!({ "name": s(c, "name"), "enabled": enabled, "project": d.tr.project, "factoryId": s(c, "factoryId"), "kind": s(c, "kind"),
            "schedule": { "at": at, "days": c["schedule"]["days"].clone() },
            "kanban": { "status": status }, "cr": { "title": s(&c["cr"], "title"), "sections": sections },
            "mergeMode": s(c, "mergeMode"), "ifBusy": s(c, "ifBusy"), "needsCards": s(c, "needsCards"),
            "webhook": { "auth": auth, "signatureHeader": sig, "timestampHeader": s(wh, "timestampHeader"), "idempotency": s(wh, "idempotency") } });
        if let Some(sv) = &d.tr.saved { t["id"] = json!(s(sv, "id")); }
        if !t["schedule"]["days"].is_array() { t["schedule"]["days"] = json!([]); }
        t
    })
}

fn preview(cx: &mut App) {
    let sample = tr_get(cx, "_sample");
    let set_preview = |cx: &mut App, lines: Vec<(String, String)>| with(cx, |d| d.tr.preview = lines.into_iter().map(|(k, t)| Line { kind: k, text: t, id: String::new() }).collect());
    let body: Value = if sample.trim().is_empty() { json!({}) } else {
        match serde_json::from_str(&sample) { Ok(v) => v, Err(e) => { set_preview(cx, vec![("note".into(), format!("That is not valid JSON: {e}"))]); return; } }
    };
    let idem_typed = !with(cx, |d| s(&d.tr.cur["webhook"], "idempotency")).trim().is_empty();
    let trigger = collect(cx);
    parts::post(cx, "/api/factory-triggers", json!({ "action": "preview", "trigger": trigger, "sample": { "body": body } }), move |r, cx| {
        if !b(&r, "ok") || !r["cr"].is_object() { set_preview(cx, vec![("note".into(), parts::err_text(&r, "No preview."))]); return; }
        let c = &r["cr"];
        let mut lines = vec![("b".to_string(), s(c, "title"))];
        if let Some(o) = c["sections"].as_object() { for (k, v) in o { lines.push(("meta".into(), format!("{k}: {}", v.as_str().map(String::from).unwrap_or_else(|| v.to_string())))); } }
        let idem = s(c, "idem");
        lines.push(("meta".into(), format!("Idempotency key: {}", if idem.is_empty() { format!("none in this call{}", if idem_typed { ", so repeats cannot be told apart" } else { "" }) } else { idem })));
        let miss: Vec<String> = arr(c, "missing").iter().chain(arr(c, "idemMissing").iter()).filter_map(|x| x.as_str()).map(|m| format!("{{{{{m}}}}}")).collect();
        if !miss.is_empty() { lines.push(("meta".into(), format!("Not in this payload (left empty, never an error): {}", miss.join(" ")))); }
        lines.push(("meta".into(), "The Manager also gets the whole request (headers, query, body) as a file.".into()));
        set_preview(cx, lines);
    });
}

fn close_trigger(cx: &mut App) { with(cx, |d| { d.tr.open = false; d.tr.gn += 1; }); }

fn save_trigger(cx: &mut App) {
    let trigger = collect(cx);
    parts::post(cx, "/api/factory-triggers", json!({ "action": "save", "trigger": trigger }), |r, cx| {
        if !b(&r, "ok") { parts::toast_error(cx, &parts::err_text(&r, "Could not save.")); return; }
        let t = r["trigger"].clone();
        with(cx, |d| d.tr.saved = Some(t.clone()));
        parts::toast_ok(cx, "Saved.");
        super::panel::show_triggers(cx);
        super::panel_load(cx);
        if s(&t, "kind") == "webhook" { render_hook(Some(&t), cx); with(cx, |d| d.tr.title = "Trigger".into()); } else { close_trigger(cx); }
    });
}

// ─── The buttons and fields ───

pub(super) fn on_act(a: &str, x: &str, _y: &str, cx: &mut App) -> bool {
    match a {
        "trigger" => { let p = fwith(cx, |s| s.panel.project.clone()); open(&p, x, cx); }
        "tr-close" => close_trigger(cx),
        "tr-save" => save_trigger(cx),
        "tr-preview" => preview(cx),
        "tr-sample" => with(cx, |d| d.tr.sample_open = !d.tr.sample_open),
        "tr-history" => with(cx, |d| d.tr.history_open = !d.tr.history_open),
        "tr-delete" => {
            let Some(id) = with(cx, |d| d.tr.saved.as_ref().map(|t| s(t, "id"))) else { return true };
            parts::confirm(cx, "Delete", "Delete this trigger?", "Delete", true, move |ok, cx| {
                if !ok { return; }
                parts::post(cx, "/api/factory-triggers", json!({ "action": "delete", "id": id }), |r, cx| { if b(&r, "ok") { close_trigger(cx); super::panel_load(cx); } else { parts::toast_error(cx, &parts::err_text(&r, "That did not work.")); } });
            });
        }
        "tr-run" => {
            let Some(id) = with(cx, |d| d.tr.saved.as_ref().map(|t| s(t, "id"))) else { return true };
            parts::post(cx, "/api/factory-triggers", json!({ "action": "run", "id": id }), |r, cx| {
                if b(&r, "ok") { parts::toast_ok(cx, if b(&r, "queued") { "Queued: a run is going in this project." } else { "Started." }); } else { parts::toast_error(cx, &parts::err_text(&r, "It could not start.")); }
                super::panel_load(cx);
            });
        }
        "tr-rotate" => {
            let Some(t) = with(cx, |d| d.tr.saved.clone()) else { return true };
            let signed = s(&t["webhook"], "auth") == "signature";
            let msg = if signed { "Calls signed with the old secret stop working. Make a new one?" } else { "The old URL stops working. Make a new key?" };
            parts::confirm(cx, if signed { "New secret" } else { "New key" }, msg, "OK", false, move |ok, cx| {
                if !ok { return; }
                parts::post(cx, "/api/factory-triggers", json!({ "action": "rotate", "id": s(&t, "id"), "which": if signed { "secret" } else { "key" } }), |r, cx| {
                    if b(&r, "ok") { let t2 = r["trigger"].clone(); with(cx, |d| d.tr.saved = Some(t2.clone())); render_hook(Some(&t2), cx); }
                });
            });
        }
        _ => return a.starts_with("tr-"),
    }
    true
}

pub(super) fn on_edit(form: &str, k: &str, v: &str, cx: &mut App) -> bool {
    if form != "trig" { return false; }
    let i: usize = v.parse().unwrap_or(0);
    let mut rerender = false;
    with(cx, |d| {
        let c = &mut d.tr.cur;
        match k {
            "name" => c["name"] = json!(v),
            "factory" => { c["factoryId"] = json!(d.tr.factories.get(i).map(|f| s(f, "id")).unwrap_or_default()); rerender = true; }
            "kind" => { c["kind"] = json!(KINDS[i.min(2)]); rerender = true; }
            "at" => c["schedule"]["at"] = json!(v),
            "day" => {
                let mut days: Vec<i64> = arr(&c["schedule"], "days").iter().filter_map(|x| x.as_i64()).collect();
                let dd = i as i64;
                if let Some(p) = days.iter().position(|x| *x == dd) { days.remove(p); } else { days.push(dd); }
                c["schedule"]["days"] = json!(days);
            }
            "column" => c["kanban"]["status"] = json!(model::COLUMNS[i.min(3)].0),
            "title" => c["cr"]["title"] = json!(v),
            "merge" => c["mergeMode"] = json!(MERGE[i.min(2)]),
            "busy" => c["ifBusy"] = json!(BUSY[i.min(2)]),
            "needs" => c["needsCards"] = json!(if i == 0 { "" } else { model::COLUMNS[(i - 1).min(3)].0 }),
            "enabled" => c["enabled"] = json!(v == "1"),
            "auth" => c["webhook"]["auth"] = json!(if i == 1 { "signature" } else { "key" }),
            "sig-h" => c["webhook"]["signatureHeader"] = json!(v),
            "ts-h" => c["webhook"]["timestampHeader"] = json!(v),
            "idem" => c["webhook"]["idempotency"] = json!(v),
            "sample" => c["_sample"] = json!(v),
            x if x.starts_with("sec:") => { d.tr.sections.insert(x[4..].to_string(), v.to_string()); if let Some(r) = d.tr.rows.iter_mut().find(|r| r.id == x[4..]) { r.value = v.to_string(); } }
            _ => {}
        }
    });
    if rerender { if k == "kind" { render_kind(cx, false); } else { render_cr(cx); } }
    true
}

/// Its own "factories-<name>" driver actions: none (its buttons and fields are `factories-act` and `factories-edit`).
pub(super) fn test_ui(_: &str, _: &[String], _: &mut Window, _: &mut App) -> Option<Value> { None }

/// Its part of the area's state: today's dialog is under `dialogs` (start.rs).
pub(super) fn state(_: &mut Value, _: &mut App) {}

// ─── Drawing ───

/// A trigger, as it stands.
#[derive(Clone, Default, PartialEq)]
pub struct TriggerForm {
    pub(super) loading: bool, pub(super) empty: bool, pub(super) title: String, pub(super) cur: Value, pub(super) factories: Vec<Value>, pub(super) rows: Vec<Sec>, pub(super) preview: Vec<Line>, pub(super) history: Vec<String>,
    pub(super) sample_open: bool, pub(super) history_open: bool, pub(super) hook: Option<Hook>, pub(super) editing: bool,
}
/// (`cur` has the webhook's key and secret.)
impl fmt::Debug for TriggerForm {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("TriggerForm").field("title", &self.title).field("loading", &self.loading).field("empty", &self.empty).field("editing", &self.editing)
            .field("sample_open", &self.sample_open).field("history_open", &self.history_open).field("hook", &self.hook).finish_non_exhaustive()
    }
}
pub(super) fn trigger_dialog(x: &TriggerForm, p: &mut P, window: &mut Window, cx: &mut Context<P>) -> AnyElement {
    let TriggerForm { loading, empty, title, cur, factories, rows, preview, history, sample_open, history_open, hook, editing } = x.clone();
    let stack = window.viewport_size().width < T::FACTORIES_PAIR_STACK;
    let mut body: Vec<AnyElement> = vec![];
    if loading { body.push(note("note", "Loading…").into_any_element()); return modal("fx-trig", T::FACTORIES_MODAL_WIDE, "tr-close", &title, body, p, window, cx); }
    if empty {
        body.push(note("note", "There are no runnable factories yet. Create one in the Factories tab first.").into_any_element());
        body.push(div().child(btn("tr-close-e", "Close", None, "ghost", true, false).on_click(|_, _, cx| fact("tr-close", "", "", cx))).into_any_element());
        return modal("fx-trig", T::FACTORIES_MODAL_WIDE, "tr-close", &title, body, p, window, cx);
    }
    let kind = KINDS.iter().position(|k| *k == s(&cur, "kind")).unwrap_or(0);
    let tline = |k: &'static str, v: &str, ph: &str, mono: bool, p: &mut P, window: &mut Window, cx: &mut App| parts::line(p, &format!("trig|{k}"), v, ph, mono, false, parts::Commit::Change, window, cx, move |t, cx| set("trig", k, &t, cx));
    let fi = factories.iter().position(|x| s(x, "id") == s(&cur, "factoryId")).unwrap_or(0);
    body.push(pair(stack, field("Name", "", "", tline("name", &s(&cur, "name"), "Cards to the team", false, p, window, cx)),
        field("Factory", "", "", sel("tr-factory", "trig", "factory", factories.iter().map(|f| s(f, "name")).collect(), fi))).into_any_element());
    body.push(field("Start when", "", "", sel("tr-kind", "trig", "kind", vec!["A kanban card enters a column".into(), "A time of day".into(), "A webhook is called".into()], kind)).into_any_element());
    if kind == 1 {
        body.push(field("At (this server's time)", "", "", tline("at", &{ let a = s(&cur["schedule"], "at"); if a.is_empty() { "09:00".into() } else { a } }, "09:00", false, p, window, cx)).into_any_element());
        let days: Vec<i64> = arr(&cur["schedule"], "days").iter().filter_map(|x| x.as_i64()).collect();
        let mut row = div().flex().gap(T::SP_4);
        for (i, dn) in model::DAYS.iter().enumerate() {
            let on = days.contains(&(i as i64));
            let is = i.to_string();
            row = row.child(w::toggle(("tr-day", i), *dn, on).on_click(move |_, _, cx| set("trig", "day", &is, cx)));
        }
        body.push(field("On (none = every day)", "", "", row).into_any_element());
    }
    if kind == 0 {
        let ci = model::COLUMNS.iter().position(|c| c.0 == s(&cur["kanban"], "status")).unwrap_or(1);
        body.push(field("Column", "", "", sel("tr-column", "trig", "column", model::COLUMNS.iter().map(|c| c.1.to_string()).collect(), ci)).into_any_element());
    }
    let mut cr = div().flex().flex_col().gap(T::SP_10).p(T::SP_12).rounded(T::R_CARD).border_1().border_color(T::border()).bg(T::bg())
        .child(div().flex().flex_col().gap(T::SP_2)
            .child(div().text_size(T::TEXT_13).font_weight(T::W_BOLD).child("Change request"))
            .child(div().text_size(T::TEXT_12).text_color(T::text_secondary()).child(model::trigger_cr_head(&s(&cur, "kind")))))
        .child(field("Title", "required", "", tline("title", &s(&cur["cr"], "title"), "", false, p, window, cx)));
    for sec in &rows {
        let k = format!("sec:{}", sec.id);
        cr = cr.child(field(&sec.label, "", "", parts::area(p, &format!("trig|{k}"), &sec.value, &sec.hint, sec.rows as usize, false, window, cx, move |v, cx| set("trig", &k, &v, cx))));
    }
    body.push(cr.into_any_element());
    body.push(pair(stack,
        field("When the work is done", "", "", sel("tr-merge", "trig", "merge", vec!["As the factory says".into(), "Show me first, I decide".into(), "Merge automatically (with Undo)".into()], MERGE.iter().position(|m| *m == s(&cur, "mergeMode")).unwrap_or(0))),
        field("If a run is already going", "", "", sel("tr-busy", "trig", "busy", vec!["Tell its Manager (a run of the same factory)".into(), "Wait its turn, then start".into(), "Skip it".into()], BUSY.iter().position(|m| *m == s(&cur, "ifBusy")).unwrap_or(1)))).into_any_element());
    body.push(field("Start a run", "", "", sel("tr-needs", "trig", "needs", vec!["Always".into(), "Only if Backlog has a card".into(), "Only if To do has a card".into(), "Only if In progress has a card".into(), "Only if Done has a card".into()],
        model::COLUMNS.iter().position(|c| c.0 == s(&cur, "needsCards")).map(|i| i + 1).unwrap_or(0))).into_any_element());
    let enabled = cur.get("enabled").map(|x| x != &json!(false)).unwrap_or(true);
    body.push(w::check("tr-enabled", "On", enabled, |v, _, cx| set("trig", "enabled", if *v { "1" } else { "0" }, cx)).into_any_element());
    if kind == 2 {
        let wh = &cur["webhook"];
        let auth_i = (s(wh, "auth") == "signature") as usize;
        let mut c = div().flex().flex_col().gap(T::SP_10)
            .child(div().flex().flex_col().gap(T::SP_2)
                .child(div().text_size(T::TEXT_13).font_weight(T::W_BOLD).child("Webhook"))
                .child(div().text_size(T::TEXT_12).text_color(T::text_secondary()).child("Public URL, so every call must prove it is from you: the key, or a signature made with the secret. Calls are answered at once; the change request above is filled from the call's JSON.")))
            .child(field("Security", "", "", sel("tr-auth", "trig", "auth", vec!["A key in the URL (or X-Crundi-Key / Bearer header)".into(), "Signed with a secret (HMAC-SHA256)".into()], auth_i)));
        if auth_i == 1 {
            c = c.child(pair(stack, field("Signature header", "", "", tline("sig-h", &{ let x = s(wh, "signatureHeader"); if x.is_empty() { "x-crundi-signature".into() } else { x } }, "x-crundi-signature", true, p, window, cx)),
                field("Timestamp header (optional)", "", "", tline("ts-h", &s(wh, "timestampHeader"), "None (Grafana: X-Grafana-Alerting-Signature-Timestamp)", true, p, window, cx))));
        }
        c = c.child(field("Idempotency key", "a call with a key already seen is not processed again", "", tline("idem", &s(wh, "idempotency"), "{{payload.messageId}}", true, p, window, cx)))
            .child(w::disclosure("tr-sample", "Try it with a sample payload", sample_open).on_click(|_, _, cx| fact("tr-sample", "", "", cx)));
        if sample_open {
            let mut sp = div().flex().flex_col().gap(T::SP_8)
                .child(parts::area(p, "trig|sample", &s(&cur, "_sample"), "{\"messageId\": \"a1\", \"message\": \"CPU above 90% on web-1\"}", 4, true, window, cx, |v, cx| set("trig", "sample", &v, cx)))
                .child(div().child(btn("tr-preview", "Preview", None, "ghost", true, false).on_click(|_, _, cx| fact("tr-preview", "", "", cx))));
            for l in &preview { sp = sp.child(note(&l.kind, l.text.clone())); }
            c = c.child(sp);
        }
        body.push(c.into_any_element());
    }
    if let Some(h) = hook {
        let mut c = div().flex().flex_col().gap(T::SP_8)
            .child(field("Webhook URL (POST, JSON body)", "", "", parts::line(p, "trig|hook-url", &h.url, "", true, false, parts::Commit::Leave, window, cx, |_, _| {})));
        if h.signed { c = c.child(field("Secret (sign the raw body with HMAC-SHA256)", "", "", parts::line(p, "trig|hook-secret", &h.secret, "", true, false, parts::Commit::Leave, window, cx, |_, _| {}))); }
        if !h.hint.is_empty() { c = c.child(note("meta", h.hint.clone())); }
        if !h.curl.is_empty() { c = c.child(div().font_family(T::MONO).text_size(T::TEXT_11).text_color(T::text_muted()).child(h.curl.clone())); }
        if !h.seen.is_empty() { c = c.child(note("meta", h.seen.clone())); }
        c = c.child(div().child(btn("tr-rotate", if h.signed { "New secret" } else { "New key" }, None, "ghost", true, false).on_click(|_, _, cx| fact("tr-rotate", "", "", cx))));
        body.push(c.into_any_element());
    }
    if !history.is_empty() {
        body.push(w::disclosure("tr-history", format!("What it did ({})", history.len()), history_open).on_click(|_, _, cx| fact("tr-history", "", "", cx)).into_any_element());
        if history_open { let mut l = div().flex().flex_col().gap(T::SP_4); for h in &history { l = l.child(note("meta", h.clone())); } body.push(l.into_any_element()); }
    }
    body.push(div().flex().items_center().gap(T::SP_8)
        .when(editing, |d| d.child(btn("tr-delete", "Delete", Some(IconName::Trash), "ghost", true, false).on_click(|_, _, cx| fact("tr-delete", "", "", cx)))
            .child(btn("tr-run", "Run now", Some(IconName::Play), "", true, false).on_click(|_, _, cx| fact("tr-run", "", "", cx))))
        .child(div().flex_1())
        .child(btn("tr-close", "Close", None, "ghost", true, false).on_click(|_, _, cx| fact("tr-close", "", "", cx)))
        .child(btn("tr-save", "Save", Some(IconName::Check), "primary", true, false).on_click(|_, _, cx| fact("tr-save", "", "", cx))).into_any_element());
    modal("fx-trig", T::FACTORIES_MODAL_WIDE, "tr-close", &title, body, p, window, cx)
}
