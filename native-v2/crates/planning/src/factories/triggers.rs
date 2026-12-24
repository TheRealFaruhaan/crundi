//! What starts a factory by itself (10.1): the trigger's form over the window
//! (`openTrigger`): a card that enters a column, a time of day, or a webhook
//! with its security, a preview from a sample call, its address, key or
//! secret, and what it did. `look.rs` draws it.

mod look;

use super::list::{self, answered, ask};
use super::model::{self, arr, b, n, s, COLUMNS};
use super::parts::RunRow;
use super::start::{self, put_up, Boxes, Sheet, Typed, MERGE};
use super::store::{self, did, send, Said, Shared};
use super::with as fwith;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Map, Value};
use std::fmt;

/// "If a run is already going", as the server names it.
const BUSY: [&str; 3] = ["manager", "queue", "skip"];
const KINDS: [&str; 3] = ["kanban", "schedule", "webhook"];
const AT: &str = "/api/factory-triggers";

/// A trigger's row in today's panel, with its times as of `now`.
pub(super) fn trigger_row(t: &Value, now: f64) -> RunRow {
    let q = arr(t, "queue").len();
    RunRow {
        id: s(t, "id"), name: s(t, "name"), task: model::trigger_when(t), meta: model::trigger_last(t, now), off: !b(t, "enabled"),
        tag1: if b(t, "enabled") { String::new() } else { "off".into() }, tag2: if q > 0 { format!("{q} waiting") } else { String::new() }, ..Default::default()
    }
}

// ─── Its words ───

/// What stands over the change request: the placeholders of its kind.
fn placeholders(kind: &str) -> String {
    let of = match kind {
        "kanban" => "{{card.title}}, {{card.description}}, {{card.todos}} (one per line), {{date}}",
        "webhook" => "{{payload.some.field}}, {{payload.alerts.0.labels.alertname}} (arrays by index), {{payload}} (all of it), {{headers.name}}, {{date}}",
        _ => "{{date}}, {{time}}",
    };
    format!("Filled in when it fires. Placeholders: {of}. {}", if kind == "webhook" { "Anything a call does not have comes out empty and never stops it; the Director gets the full request as well." } else { "Only the title has to come out filled; the Director asks you about anything missing." })
}
/// It asks for a card, which only a kanban trigger has.
fn of_card(t: &str) -> bool { t.match_indices("{{").any(|(i, _)| t[i + 2..].trim_start().starts_with("card.")) }
/// What a new kanban trigger has in a section.
fn from_card(section: &str) -> &'static str { match section { "goal" => "{{card.description}}", "done" => "{{card.todos}}", _ => "" } }

/// A webhook's address and how to call it. (It holds the key, or the secret: never written out.)
#[derive(Default, Clone, PartialEq)]
struct Hook { url: String, masked_url: String, signed: bool, secret: String, hint: String, seen: String, curl: [String; 2] }
impl fmt::Debug for Hook { fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result { f.debug_struct("Hook").field("url", &self.masked_url).field("signed", &self.signed).field("hint", &self.hint).field("seen", &self.seen).finish_non_exhaustive() } }

const DOTS: &str = "••••••••";
fn hook_of(t: &Value, base: &str) -> Option<Hook> {
    if s(t, "kind") != "webhook" || s(t, "id").is_empty() { return None; }
    let wh = &t["webhook"];
    let signed = s(wh, "auth") == "signature";
    let at = format!("{base}/api/factory-hook/trigger/{}", s(t, "id"));
    let (key, secret, ts, sh) = (s(wh, "key"), s(wh, "secret"), s(wh, "timestampHeader"), s(wh, "signatureHeader"));
    let (url, masked_url) = if signed { (at.clone(), at.clone()) } else { (format!("{at}?key={key}"), format!("{at}?key={DOTS}")) };
    let hint = if signed { format!("Send the signature in {sh} as hex (or sha256=<hex>){}. Grafana: in the webhook contact point set HMAC Signature with this secret{}.", if ts.is_empty() { String::new() } else { format!(", and the time in {ts}; sign \"<time>:<body>\"") }, if ts.is_empty() { "" } else { " and this timestamp header" }) } else { String::new() };
    let call = |secret: &str, url: &str| if !signed { format!("curl -X POST -H 'Content-Type: application/json' -d '{{\"messageId\": \"a1\", \"message\": \"test\"}}' '{url}'") } else if ts.is_empty() {
        format!("body='{{\"messageId\": \"a1\", \"message\": \"test\"}}'; sig=$(printf '%s' \"$body\" | openssl dgst -sha256 -hmac '{secret}' -hex | sed 's/.* //'); curl -X POST -H 'Content-Type: application/json' -H \"{sh}: $sig\" -d \"$body\" '{at}'")
    } else { String::new() };
    let curl = [call("<secret>", &format!("{at}?key=<key>")), call(&secret, &url)];
    let k = n(t, "seenCount") as u64;
    Some(Hook { url, masked_url, signed, secret, hint, curl, seen: if k > 0 { format!("{} remembered (30 days)", super::words::plural(k, "idempotency key", "idempotency keys")) } else { String::new() } })
}

/// What a sample call would fill in.
#[derive(Clone, PartialEq, Debug)]
enum Preview { Wrong(w::Tone, String), Is { title: String, sections: Vec<(String, String)>, idem: String, none: &'static str, missing: Vec<String> } }
fn preview_of(r: Said, idem_typed: bool) -> Preview {
    let v = match r { Said::Ok(v) if v["cr"].is_object() => v, Said::No(why, _) if !why.is_empty() => return Preview::Wrong(w::Tone::Warn, why), _ => return Preview::Wrong(w::Tone::Warn, "No preview".into()) };
    let c = &v["cr"];
    let text = |v: &Value| v.as_str().map(String::from).unwrap_or_else(|| v.to_string());
    Preview::Is {
        title: s(c, "title"), sections: c["sections"].as_object().map(|o| o.iter().map(|(k, v)| (k.clone(), text(v))).collect()).unwrap_or_default(),
        idem: s(c, "idem"), none: if idem_typed { "none in this call, so repeats cannot be told apart" } else { "none in this call" },
        missing: arr(c, "missing").iter().chain(arr(c, "idemMissing")).filter_map(|x| x.as_str()).map(|m| format!("{{{{{m}}}}}")).collect(),
    }
}

/// What it did, once: when, and what came of it.
fn did_what(h: &Value) -> String {
    let more = |before: &str, k: &str, after: &str| { let t = s(h, k); if t.is_empty() { t } else { format!("{before}{t}{after}") } };
    format!("{}{}{}{}", s(h, "outcome"), more(", ", "source", ""), more(": ", "title", ""), more(" (", "note", ")"))
}

// ─── The form ───

pub struct Form {
    /// As the server has it (none: a new one), and as it was when it was opened.
    saved: Option<Value>,
    first: Value,
    project: String,
    projects: Vec<(String, String)>,
    /// The ones that can run, and its own. None: not read yet.
    factories: Option<Shared<Vec<Value>>>,
    failed: String,
    /// The list was read since it was opened: one that is not in it is gone.
    fresh: bool,
    factory: String,
    kind: usize,
    at: String,
    days: Vec<i64>,
    column: usize,
    merge: usize,
    busy: usize,
    /// "Only if … has a card": 0 always, then the columns.
    needs: usize,
    on: bool,
    signed: bool,
    boxes: Boxes,
    /// Its factory's sections that are drawn.
    sections: Vec<Value>,
    /// The key or the secret is shown.
    shown: bool,
    sample_open: bool,
    history_open: bool,
    preview: Option<Preview>,
    /// "save", "preview" or "run" is on its way.
    work: &'static str,
    wrong: bool,
    trap: FocusHandle,
    scroll: ScrollHandle,
}
/// (Its keys and secrets are in none of its words.)
impl fmt::Debug for Form { fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result { f.debug_struct("Trigger").field("factory", &self.factory).field("kind", &KINDS[self.kind]).field("work", &self.work).finish_non_exhaustive() } }

impl Typed for Form {
    fn boxes(&mut self) -> &mut Boxes { &mut self.boxes }
    fn typed(&mut self, _: &str, _: &mut Context<Self>) {}
}
impl Sheet for Form {
    fn keys(&self) -> FocusHandle { self.trap.clone() }
    fn busy(&self) -> bool { self.work == "save" }
    /// What was changed, by the fields as they are sent.
    fn dirty(&self, cx: &App) -> w::Dirty {
        let (a, b) = (&self.first, self.collect(cx));
        let of = b.as_object().map(|o| o.len()).unwrap_or(0);
        w::Dirty { changed: b.as_object().map(|o| o.iter().filter(|(k, v)| a.get(k.as_str()) != Some(v)).count()).unwrap_or(0), of }
    }
    fn gone(&mut self, cx: &mut Context<Self>) { let me = cx.entity(); cx.defer(move |cx| start::forms(cx, |d| if d.trigger.as_ref() == Some(&me) { d.trigger = None })); }
}

/// A project's trigger, by its id ("": a new one).
pub(super) fn open(project: &str, id: &str, cx: &mut App) {
    let saved = {
        let p = fwith(cx, |f| f.panel.project.clone());
        let l = store::handles(cx).lists.read(cx);
        let of = l.of(&p).triggers;
        l.triggers.iter().flat_map(|t| t.iter()).chain(of.iter()).find(|t| s(t, "id") == id && !id.is_empty()).cloned()
    };
    if saved.is_none() && !id.is_empty() { return store::toast(cx, "This trigger is no longer there", w::Toast::Error); }
    let f = cx.new(|cx| Form::new(project, saved, cx));
    start::forms(cx, |d| d.trigger = Some(f.clone()));
    // Read again: only then is a factory that is not in the list gone.
    list::load(cx);
    store::window(cx, move |window, cx| { let back = window.focused(cx); put_up(&f, T::FORM_W_WIDE, back, window, cx); });
}

/// The lists were read again: a form that is open follows.
pub(super) fn lists_came(cx: &mut App) { if let Some(f) = start::forms(cx, |d| d.trigger.clone()) { f.update(cx, |f, cx| { f.fresh = true; f.take_lists(cx); cx.notify(); }); } }

impl Form {
    fn new(project: &str, saved: Option<Value>, cx: &mut Context<Self>) -> Form {
        let projects: Vec<(String, String)> = crundi_shell::try_stores(cx).map(|s| s.projects.read(cx).list.iter().map(|p| (p.alias.clone(), if p.name.is_empty() { p.alias.clone() } else { p.name.clone() })).collect()).unwrap_or_default();
        let is = [saved.as_ref().map(|t| s(t, "project")).unwrap_or_default(), project.to_string(), crundi_shell::project(cx), projects.first().map(|p| p.0.clone()).unwrap_or_default()].into_iter().find(|p| !p.is_empty()).unwrap_or_default();
        let t = saved.clone().unwrap_or_else(|| json!({ "enabled": true, "kind": "kanban", "ifBusy": "queue", "kanban": { "status": "todo" } }));
        let of = |list: &[&str], v: String, or: usize| list.iter().position(|x| *x == v).unwrap_or(or);
        let cols = COLUMNS.map(|c| c.0);
        let wh = &t["webhook"];
        let mut f = Form {
            project: is, projects, factories: None, failed: String::new(), fresh: false, factory: s(&t, "factoryId"), kind: of(&KINDS, s(&t, "kind"), 0),
            at: Some(s(&t["schedule"], "at")).filter(|a| !a.is_empty()).unwrap_or_else(|| "09:00".into()), days: arr(&t["schedule"], "days").iter().filter_map(|d| d.as_i64()).collect(), column: of(&cols, s(&t["kanban"], "status"), 1),
            merge: of(&MERGE, s(&t, "mergeMode"), 0), busy: of(&BUSY, s(&t, "ifBusy"), 1), needs: cols.iter().position(|c| *c == s(&t, "needsCards")).map(|i| i + 1).unwrap_or(0), on: t.get("enabled").is_none_or(model::truthy), signed: s(wh, "auth") == "signature",
            boxes: Boxes::default(), sections: vec![], shown: false, sample_open: false, history_open: false, preview: None, work: "", wrong: false, trap: cx.focus_handle(), scroll: ScrollHandle::new(), first: Value::Null, saved,
        };
        for (k, v) in [("name", s(&t, "name")), ("title", s(&t["cr"], "title")), ("sig-h", Some(s(wh, "signatureHeader")).filter(|h| !h.is_empty()).unwrap_or_else(|| "x-crundi-signature".into())), ("ts-h", s(wh, "timestampHeader")), ("idem", s(wh, "idempotency"))] { f.boxes.put(k, v, cx); }
        if f.saved.is_none() { f.boxes.focus("name"); }
        f.take_lists(cx);
        f
    }

    fn take_lists(&mut self, cx: &mut Context<Self>) {
        let (list, now) = { let l = store::handles(cx).lists.read(cx); (l.factories.clone(), l.triggers.clone()) };
        // (What it did since, as the server keeps it; its fields stay the person's.)
        if let Some(t) = &mut self.saved { if let Some(is) = now.iter().flat_map(|l| l.iter()).find(|x| s(x, "id") == s(t, "id")) { for k in ["history", "lastFired", "queue"] { t[k] = is[k].clone(); } } }
        self.failed = if list.is_none() { fwith(cx, |f| f.tab.failed.factories.clone()) } else { String::new() };
        let Some(list) = list else { return };
        let was = self.factories.is_none();
        self.factories = Some(list.iter().filter(|f| b(f, "runnable") || s(f, "id") == self.factory).cloned().collect::<Vec<_>>().into());
        if self.factory.is_empty() { self.factory = self.factories.iter().flat_map(|l| l.iter()).next().map(|f| s(f, "id")).unwrap_or_default(); }
        self.request(cx);
        if was { self.first = self.collect(cx); }
    }
    fn has(&self) -> bool { self.factories.iter().flat_map(|l| l.iter()).any(|f| s(f, "id") == self.factory) }
    /// Its factory is not there any more.
    fn lost(&self) -> bool { self.fresh && self.factories.is_some() && !self.has() }

    /// The change request's boxes: the factory's sections, keeping what was typed by section (`renderCr`).
    fn request(&mut self, cx: &mut Context<Self>) {
        let kind = KINDS[self.kind];
        let now: Vec<Value> = self.factories.iter().flat_map(|l| l.iter()).find(|f| s(f, "id") == self.factory).map(|f| arr(f, "crTemplate").to_vec()).unwrap_or_default();
        let had: Vec<String> = self.sections.iter().map(|x| s(x, "id")).collect();
        for id in &had { let k = format!("sec:{id}"); if kind != "kanban" && of_card(&self.boxes.text(&k, cx)) { self.boxes.put(&k, "", cx); } }
        if kind != "kanban" && of_card(&self.boxes.text("title", cx)) { self.boxes.put("title", "", cx); }
        if kind == "kanban" && self.boxes.text("title", cx).is_empty() { self.boxes.put("title", "{{card.title}}", cx); }
        for sec in &now {
            let id = s(sec, "id");
            if had.contains(&id) { continue; }
            let v = self.saved.as_ref().map(|t| s(&t["cr"]["sections"], &id)).unwrap_or_else(|| if kind == "kanban" { from_card(&id).into() } else { String::new() });
            self.boxes.put(&format!("sec:{id}"), v, cx);
        }
        // (Another factory's box has another hint.)
        for old in &self.sections { let id = s(old, "id"); if !now.iter().any(|x| s(x, "id") == id && x.get("hint") == old.get("hint")) { let k = format!("sec:{id}"); let v = self.boxes.text(&k, cx); self.boxes.forget(&k); if now.iter().any(|x| s(x, "id") == id) { self.boxes.put(&k, v, cx); } } }
        self.sections = now;
    }

    fn pick_kind(&mut self, i: usize, cx: &mut Context<Self>) {
        self.kind = i.min(2);
        // A new webhook tells the run that is going, unless the person chose.
        if self.kind == 2 && self.saved.is_none() && self.busy == 1 { self.busy = 0; }
        self.request(cx);
        cx.notify();
    }
    fn pick_factory(&mut self, id: String, cx: &mut Context<Self>) { (self.factory, self.wrong) = (id, false); self.request(cx); cx.notify(); }
    fn flip_day(&mut self, d: i64, cx: &mut Context<Self>) { match self.days.iter().position(|x| *x == d) { Some(i) => { self.days.remove(i); } None => self.days.push(d) } cx.notify(); }
    fn hook(&self, cx: &App) -> Option<Hook> { hook_of(self.saved.as_ref()?, &crundi_shell::api(cx).map(|a| a.base().trim_end_matches('/').to_string()).unwrap_or_default()) }

    /// The trigger as it is sent.
    fn collect(&self, cx: &App) -> Value {
        let text = |k: &str| self.boxes.text(k, cx);
        let sections: Map<String, Value> = self.sections.iter().map(|x| s(x, "id")).map(|id| (id.clone(), text(&format!("sec:{id}")))).filter(|(_, v)| !v.trim().is_empty()).map(|(k, v)| (k, json!(v))).collect();
        let mut t = json!({ "name": text("name"), "enabled": self.on, "project": self.saved.as_ref().map(|t| s(t, "project")).filter(|p| !p.is_empty()).unwrap_or_else(|| self.project.clone()), "factoryId": self.factory, "kind": KINDS[self.kind],
            "schedule": { "at": self.at, "days": self.days }, "kanban": { "status": COLUMNS[self.column].0 }, "cr": { "title": text("title"), "sections": sections },
            "mergeMode": MERGE[self.merge], "ifBusy": BUSY[self.busy], "needsCards": if self.needs == 0 { "" } else { COLUMNS[self.needs - 1].0 },
            "webhook": { "auth": if self.signed { "signature" } else { "key" }, "signatureHeader": text("sig-h"), "timestampHeader": text("ts-h"), "idempotency": text("idem") } });
        if let Some(sv) = &self.saved { t["id"] = json!(s(sv, "id")); }
        t
    }

    // ─── Its buttons ───

    fn save(&mut self, cx: &mut Context<Self>) {
        if !self.work.is_empty() || self.factories.is_none() { return; }
        if !self.has() { self.wrong = true; self.scroll.set_offset(point(px(0.), px(0.))); store::toast(cx, "This factory is no longer there: pick another", w::Toast::Error); return cx.notify(); }
        self.work = "save";
        cx.notify();
        let (me, body) = (cx.weak_entity(), json!({ "action": "save", "trigger": self.collect(cx) }));
        send(cx, AT, body, move |r, cx| {
            let v = did(r, "Could not save", cx);
            let close = me.update(cx, |f, cx| {
                f.work = "";
                cx.notify();
                let Some(v) = &v else { return false };
                let t = v["trigger"].clone();
                let stays = s(&t, "kind") == "webhook";
                f.saved = Some(t);
                f.first = f.collect(cx);
                !stays
            }).unwrap_or(false);
            if v.is_none() { return; }
            store::toast(cx, "Saved", w::Toast::Success);
            super::panel::show_triggers(cx);
            read_again(cx);
            if close { start::close_layer(cx); }
        });
    }
    fn delete(&mut self, cx: &mut Context<Self>) {
        let Some(t) = self.saved.clone() else { return };
        let (id, name) = (s(&t, "id"), s(&t, "name"));
        cx.defer(move |cx| ask(cx, format!("Delete \"{}\"?", if name.is_empty() { "this trigger" } else { &name }), "It stops starting runs. Runs it already started are not touched.", "Delete", true, move |reply, cx| {
            send(cx, AT, json!({ "action": "delete", "id": id }), move |r, cx| answered(reply, r, "Could not delete it", cx, |_, cx| {
                // (What was typed goes with it: nothing to ask.)
                if let Some(f) = start::forms(cx, |d| d.trigger.clone()) { f.update(cx, |f, cx| f.first = f.collect(cx)); start::close_layer(cx); }
                read_again(cx);
            }));
        }));
    }
    fn run(&mut self, cx: &mut Context<Self>) {
        let Some(id) = self.saved.as_ref().map(|t| s(t, "id")).filter(|_| self.work.is_empty()) else { return };
        self.work = "run";
        cx.notify();
        let me = cx.weak_entity();
        send(cx, AT, json!({ "action": "run", "id": id }), move |r, cx| {
            let _ = me.update(cx, |f, cx| { f.work = ""; cx.notify(); });
            if let Some(v) = did(r, "It could not start", cx) { store::toast(cx, if b(&v, "queued") { "Queued: a run is going in this project" } else { "Started" }, w::Toast::Success); }
            read_again(cx);
        });
    }
    /// A new key, or a new secret: the old one stops working at once.
    fn rotate(&mut self, cx: &mut Context<Self>) {
        let Some(t) = self.saved.clone() else { return };
        let (id, signed, me) = (s(&t, "id"), s(&t["webhook"], "auth") == "signature", cx.weak_entity());
        let (title, body, yes, which) = if signed { ("Make a new secret?", "Calls signed with the old secret stop working", "New secret", "secret") } else { ("Make a new key?", "The old address stops working", "New key", "key") };
        cx.defer(move |cx| ask(cx, title.into(), body, yes, false, move |reply, cx| {
            let me = me.clone();
            send(cx, AT, json!({ "action": "rotate", "id": id, "which": which }), move |r, cx| answered(reply, r, "Could not change it", cx, move |v, cx| { let _ = me.update(cx, |f, cx| { f.saved = Some(v["trigger"].clone()); cx.notify(); }); }));
        }));
    }
    fn show_preview(&mut self, cx: &mut Context<Self>) {
        let sample = self.boxes.text("sample", cx);
        let body: Value = if sample.trim().is_empty() { json!({}) } else { match serde_json::from_str(&sample) { Ok(v) => v, Err(e) => { self.preview = Some(Preview::Wrong(w::Tone::Bad, format!("That is not valid JSON: {e}"))); return cx.notify(); } } };
        let (me, typed, t) = (cx.weak_entity(), !self.boxes.text("idem", cx).trim().is_empty(), self.collect(cx));
        send(cx, AT, json!({ "action": "preview", "trigger": t, "sample": { "body": body } }), move |r, cx| { let _ = me.update(cx, |f, cx| { f.preview = Some(preview_of(r, typed)); cx.notify(); }); });
    }
}

/// The tab's lists and the panel's have it as it is now.
fn read_again(cx: &mut App) { list::load(cx); super::panel_load(cx); }

// ─── The buttons and fields, for the driver ───

pub(super) fn on_act(a: &str, x: &str, _y: &str, cx: &mut App) -> bool {
    if a == "trigger" { let p = fwith(cx, |s| s.panel.project.clone()); open(&p, x, cx); return true; }
    if !a.starts_with("tr-") { return false; }
    let Some(f) = start::forms(cx, |d| d.trigger.clone()) else { return true };
    match a {
        "tr-close" => start::close_layer(cx),
        "tr-save" => f.update(cx, |f, cx| f.save(cx)),
        "tr-preview" => f.update(cx, |f, cx| f.show_preview(cx)),
        "tr-sample" => f.update(cx, |f, cx| { f.sample_open = !f.sample_open; cx.notify(); }),
        "tr-history" => f.update(cx, |f, cx| { f.history_open = !f.history_open; cx.notify(); }),
        "tr-delete" => f.update(cx, |f, cx| f.delete(cx)),
        "tr-run" => f.update(cx, |f, cx| f.run(cx)),
        "tr-rotate" => f.update(cx, |f, cx| f.rotate(cx)),
        _ => {}
    }
    true
}

pub(super) fn on_edit(form: &str, k: &str, v: &str, cx: &mut App) -> bool {
    if form != "trig" { return false; }
    let Some(f) = start::forms(cx, |d| d.trigger.clone()) else { return true };
    let i: usize = v.parse().unwrap_or(0);
    f.update(cx, |f, cx| {
        match k {
            "factory" => { let id = f.factories.as_ref().and_then(|l| l.get(i)).map(|x| s(x, "id")).unwrap_or_default(); f.pick_factory(id, cx) }
            "kind" => f.pick_kind(i, cx),
            "at" => f.at = v.into(),
            "day" => f.flip_day(i as i64, cx),
            "column" => f.column = i.min(3),
            "merge" => f.merge = i.min(2),
            "busy" => f.busy = i.min(2),
            "needs" => f.needs = i.min(4),
            "enabled" => f.on = v == "1",
            "auth" => f.signed = i == 1,
            "project" => if let Some(p) = f.projects.get(i) { f.project = p.0.clone() },
            _ => f.boxes.put(k, v, cx),
        }
        cx.notify();
    });
    true
}

/// Its own "factories-<name>" driver actions: none (its buttons and fields are `factories-act` and `factories-edit`).
pub(super) fn test_ui(_: &str, _: &[String], _: &mut Window, _: &mut App) -> Option<Value> { None }

/// The form that is open (its key and its secret are never in it).
pub(super) fn state(out: &mut Value, cx: &mut App) {
    let f = start::forms(cx, |d| d.trigger.clone());
    out["dialogs"]["trigger"] = f.map(|f| f.read(cx).props(cx)).unwrap_or(json!({ "open": false, "loading": false, "sections": [] }));
}

impl Form {
    fn title(&self) -> &'static str { if self.saved.is_some() { "Trigger" } else { "New trigger" } }
    fn props(&self, cx: &App) -> Value {
        let hook = self.hook(cx);
        let preview = match &self.preview { None => vec![], Some(Preview::Wrong(_, t)) => vec![t.clone()], Some(Preview::Is { title, sections, idem, none, missing }) => {
            let mut l = vec![title.clone()];
            l.extend(sections.iter().map(|(k, v)| format!("{k}: {v}")));
            l.push(format!("Idempotency key: {}", if idem.is_empty() { none } else { idem.as_str() }));
            if !missing.is_empty() { l.push(format!("Not in this payload: {}", missing.join(" "))); }
            l
        } };
        json!({ "open": true, "loading": self.factories.is_none() && self.failed.is_empty(), "failed": self.failed, "empty": self.factories.as_ref().is_some_and(|l| l.is_empty()) && !self.lost(), "title": self.title(), "editing": self.saved.is_some(), "lost": self.lost(), "wrong": self.wrong,
            "name": self.boxes.text("name", cx), "factoryId": self.factory, "factories": self.factories.iter().flat_map(|l| l.iter()).map(|f| s(f, "name")).collect::<Vec<_>>(), "project": self.project, "kind": self.kind, "at": self.at, "days": self.days, "column": self.column,
            "crTitle": self.boxes.text("title", cx), "crHead": placeholders(KINDS[self.kind]), "busy": self.busy, "needs": self.needs, "merge": self.merge, "enabled": self.on, "auth": if self.signed { "signature" } else { "key" },
            "hook": hook.is_some(), "hookUrl": hook.map(|h| h.masked_url).unwrap_or_default(), "sections": self.sections.iter().map(|x| { let id = s(x, "id"); json!({ "id": id, "value": self.boxes.text(&format!("sec:{id}"), cx) }) }).collect::<Vec<_>>(),
            "preview": preview, "history": self.saved.as_ref().map(|t| arr(t, "history").len()).unwrap_or(0), "work": self.work })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn a_hooks_words_never_have_its_key() {
        let k = "k3y-never-shown";
        let h = hook_of(&json!({ "id": "trg_1", "kind": "webhook", "seenCount": 1, "webhook": { "auth": "key", "key": k } }), "http://x").unwrap();
        assert_eq!((h.url.as_str(), h.masked_url.as_str(), h.seen.as_str()), ("http://x/api/factory-hook/trigger/trg_1?key=k3y-never-shown", "http://x/api/factory-hook/trigger/trg_1?key=••••••••", "1 idempotency key remembered (30 days)"));
        assert!(h.curl[0].contains("key=<key>") && h.curl[1].contains(k) && !format!("{h:?}").contains(k));
        let h = hook_of(&json!({ "id": "trg_1", "kind": "webhook", "webhook": { "auth": "signature", "secret": k, "signatureHeader": "x-sig" } }), "http://x").unwrap();
        assert!(h.curl[0].contains("'<secret>'") && h.curl[1].contains(k) && !format!("{h:?}").contains(k) && !h.url.contains("key="));
        assert_eq!(h.hint, "Send the signature in x-sig as hex (or sha256=<hex>). Grafana: in the webhook contact point set HMAC Signature with this secret.");
        // Signed with a time: no example, the hint says how.
        let h = hook_of(&json!({ "id": "trg_1", "kind": "webhook", "webhook": { "auth": "signature", "secret": k, "signatureHeader": "x-sig", "timestampHeader": "x-time" } }), "http://x").unwrap();
        assert!(h.curl[1].is_empty() && h.hint.contains("and the time in x-time; sign \"<time>:<body>\"") && h.hint.ends_with("and this timestamp header."));
        assert!(hook_of(&json!({ "id": "trg_1", "kind": "kanban" }), "").is_none());
    }

    #[test]
    fn what_asks_for_a_card() {
        assert!(of_card("{{card.title}}") && of_card("New: {{ card.title }}") && !of_card("card.title") && !of_card("{{date}} card."));
        assert_eq!((from_card("goal"), from_card("done"), from_card("scope")), ("{{card.description}}", "{{card.todos}}", ""));
        assert!(placeholders("webhook").ends_with("the Director gets the full request as well.") && placeholders("schedule").contains("{{date}}, {{time}}."));
    }

    #[test]
    fn a_preview_and_what_it_did() {
        let v = json!({ "ok": true, "cr": { "title": "CPU", "sections": { "goal": "Look" }, "idem": "", "missing": ["payload.x"], "idemMissing": ["payload.id"] } });
        assert_eq!(preview_of(Said::Ok(v), true), Preview::Is { title: "CPU".into(), sections: vec![("goal".into(), "Look".into())], idem: "".into(), none: "none in this call, so repeats cannot be told apart", missing: vec!["{{payload.x}}".into(), "{{payload.id}}".into()] });
        assert_eq!(preview_of(Said::Ok(json!({ "ok": true })), false), Preview::Wrong(w::Tone::Warn, "No preview".into()));
        assert_eq!(did_what(&json!({ "outcome": "started", "source": "card", "title": "Buy string", "note": "run r5" })), "started, card: Buy string (run r5)");
        assert_eq!(did_what(&json!({ "outcome": "skipped" })), "skipped");
    }

    fn open_on(saved: Option<Value>, cx: &mut gpui::TestAppContext) -> Entity<Form> {
        let goal = json!([{ "id": "goal", "label": "Goal", "hint": "Why" }]);
        cx.update(|cx| {
            super::super::list::put(&json!({ "factories": [{ "id": "f1", "name": "Pair", "runnable": true, "crTemplate": goal }, { "id": "f2", "name": "Solo", "runnable": true, "crTemplate": goal }], "runs": [], "triggers": [] }), cx);
            cx.new(|cx| Form::new("demo", saved, cx))
        })
    }

    #[gpui::test]
    fn a_factory_that_is_gone_is_never_another_one(cx: &mut gpui::TestAppContext) {
        let f = open_on(Some(json!({ "id": "t1", "name": "Mondays", "project": "demo", "enabled": true, "factoryId": "gone", "kind": "schedule", "schedule": { "at": "07:30", "days": [1] }, "cr": { "title": "Prices" } })), cx);
        // Not said before the list was read again.
        assert!(f.read_with(cx, |f, _| !f.lost()));
        f.update(cx, |f, cx| { f.fresh = true; f.take_lists(cx); f.save(cx); });
        f.read_with(cx, |f, cx| assert!(f.lost() && f.wrong && f.work.is_empty() && f.factory == "gone" && f.collect(cx)["factoryId"] == "gone"));
        f.update(cx, |f, cx| f.pick_factory("f2".into(), cx));
        f.read_with(cx, |f, cx| { let t = f.collect(cx); assert!(!f.wrong && t["id"] == "t1" && t["factoryId"] == "f2" && t["schedule"] == json!({ "at": "07:30", "days": [1] }) && t["cr"]["title"] == "Prices", "{t}"); });
    }

    #[gpui::test]
    fn a_new_one_is_filled_in_from_the_card(cx: &mut gpui::TestAppContext) {
        let f = open_on(None, cx);
        f.read_with(cx, |f, cx| {
            let t = f.collect(cx);
            assert_eq!((t["kind"].as_str(), t["kanban"]["status"].as_str(), t["ifBusy"].as_str(), t["cr"].clone()), (Some("kanban"), Some("todo"), Some("queue"), json!({ "title": "{{card.title}}", "sections": { "goal": "{{card.description}}" } })));
            assert_eq!(f.dirty(cx).changed, 0);
        });
        // A webhook has no card, and tells the run that is going.
        f.update(cx, |f, cx| f.pick_kind(2, cx));
        f.read_with(cx, |f, cx| { let t = f.collect(cx); assert_eq!((t["ifBusy"].as_str(), t["cr"].clone()), (Some("manager"), json!({ "title": "", "sections": {} }))); });
        f.update(cx, |f, cx| f.pick_kind(0, cx));
        f.read_with(cx, |f, cx| assert_eq!(f.collect(cx)["cr"]["title"], "{{card.title}}"));
    }
}
