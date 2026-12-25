//! Settings, Backup and restore (docs/build/redesign-8-4b.md 16.3; the web's
//! crundi-settings-store.js, `id: 'backup'`): the last and the next backup, a
//! run as it goes, the storage, the passphrase and the schedule, which stand
//! until Save, and what is in the storage once it is asked for.
//!
//! What the server says of its backups is one thing (`Known`), read at the
//! sign-in and brought up to date by its events. The page draws again only
//! when a word of it changed, a run's bar by itself (`Run`), and "A backup is
//! due", in the notices' place under the tab bar, when it comes or goes (`Due`).

use super::{common as c, kit::{self, arr, n, num, s, t, Held, Hold}, page::frame_changed, sheet::{self, Field, Kind, Spec}, sizes};
use crate::{services::kit as net, settings::{frame, pages::PageView}};
use crundi_theme::{Ico, T};
use crundi_widgets::{self as w, IconName};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};

const DAYS: [&str; 7] = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const OFTEN: [&str; 3] = ["daily", "weekly", "hours"];
const KEPT: &str = "Set. Leave empty to keep it";
const RESTORE: &str = "Settings, sign-in, projects, layouts, Kanban, notes, mindmap, media, schedules and services here are replaced with the backup\u{2019}s. Its Claude transcripts and global skills are added where they are missing. What is replaced is kept in a pre-restore folder. Crundi restarts to finish.";

// ─── What is known ───

struct Known { d: Value, due: Entity<Due>, page: WeakEntity<Backup> }
struct KnownH(Entity<Known>);
impl Global for KnownH {}

fn known(cx: &mut App) -> Entity<Known> {
    if let Some(h) = cx.try_global::<KnownH>() { return h.0.clone(); }
    let due = cx.new(|_| Due { slot: None, closed: None, busy: false });
    let e = cx.new(|_| Known { d: Value::Null, due, page: WeakEntity::new_invalid() });
    cx.set_global(KnownH(e.clone()));
    e
}
/// "A backup is due" stands with the shell's notices, under kid mode's card,
/// but not over the page that says the same.
pub fn init(cx: &mut App) {
    let due = known(cx).read(cx).due.clone();
    let view = due.clone();
    crundi_shell::notices::provide(cx, "backup", 20, &view, move |cx| due.read(cx).shows() && crundi_shell::notices::page(cx) != "backup");
    let f = frame::ent(cx);
    cx.observe(&f, |_, cx| fit(cx)).detach();
}

/// The notices' place knows which page is open under it (the web's `noticesFit`).
pub fn fit(cx: &mut App) {
    let on = crundi_shell::try_stores(cx).is_some_and(|s| s.nav.read(cx).tab == "settings");
    let page = if on { frame::on_show(cx).unwrap_or("") } else { "" };
    crundi_shell::notices::set_page(cx, page);
}

fn merge(to: &mut Value, v: &Value) {
    match (to, v) { (Value::Object(o), Value::Object(v)) => o.extend(v.iter().filter(|(k, _)| *k != "ok").map(|(k, v)| (k.clone(), v.clone()))), (o, v) => *o = v.clone() }
}

/// More of it is known.
fn learn(v: &Value, cx: &mut App) {
    let e = known(cx);
    let (d, page) = e.update(cx, |k, _| { merge(&mut k.d, v); (k.d.clone(), k.page.clone()) });
    due(cx);
    if let Some(page) = page.upgrade() { take(&page, d, cx); }
}
/// The notice comes, or goes.
fn due(cx: &mut App) {
    let e = known(cx);
    let (slot, due) = { let k = e.read(cx); (k.d["waiting"].is_object().then(|| n(&k.d["waiting"], "slot")), k.due.clone()) };
    due.update(cx, |p, cx| if p.slot != slot { p.slot = slot; cx.notify(); });
}

/// Read what there is to know: at the sign-in, and on every reconnect.
pub fn refresh(cx: &mut App) { net::go(cx, |api| api.get("/api/backup"), |r, cx| if let Ok(d) = net::meant(r) { learn(&d, cx) }); }
pub fn signed_out(cx: &mut App) {
    let e = known(cx);
    let due = e.update(cx, |k, _| { k.d = Value::Null; k.due.clone() });
    due.update(cx, |p, cx| { *p = Due { slot: None, closed: None, busy: false }; cx.notify(); });
}

/// What the server says as it changes, with what is said of it anywhere.
pub fn on_status(cx: &mut App, v: &Value) {
    if !v.is_object() { return; }
    let was = known(cx).read(cx).d["running"].clone();
    learn(v, cx);
    if was.is_object() && !v["running"].is_object() {
        let (restore, last, a) = (s(&was, "reason") == "restore", &v["last"], &v["restoreAttempt"]);
        if !restore && last.is_object() { if last["ok"] == true { net::ok(cx, "Backup uploaded"); } else { net::err(cx, &format!("Backup failed: {}", s(last, "error"))); } }
        if restore && a.is_object() && a["ok"] != true { net::err(cx, &format!("Restore failed: {}", s(a, "error"))); }
    }
    if t(v, "restarting") { net::info(cx, "Restore ready. Crundi is restarting\u{2026}"); }
}

// ─── A backup is due (`.st-due`) ───

/// The card in the notices' place, over every tab, until it is run, skipped,
/// or closed for this once. One line where there is room.
struct Due { slot: Option<f64>, closed: Option<f64>, busy: bool }

fn due_act(e: &Entity<Due>, path: &'static str, said: &'static str, cx: &mut App) {
    e.update(cx, |p, cx| { p.busy = true; cx.notify(); });
    let e = e.downgrade();
    net::go(cx, move |api| api.post(path, &json!({})), move |r, cx| {
        let _ = e.update(cx, |p, cx| { p.busy = false; cx.notify(); });
        match net::meant(r) { Ok(_) => if !said.is_empty() { net::info(cx, said) }, Err(e) => net::err(cx, &kit::why(&e)) }
        refresh(cx);
    });
}

impl Due { fn shows(&self) -> bool { self.slot.is_some() && self.slot != self.closed } }

impl Render for Due {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("backup-notice");
        let act = |id: &'static str, label: &'static str, path: &'static str, said: &'static str| w::disabled(w::small_button(id, label, None, w::Kind::Default), self.busy).on_click({ let me = cx.weak_entity(); move |_, _, cx| if let Some(me) = me.upgrade() { due_act(&me, path, said, cx) } });
        if !self.shows() { return div().into_any_element(); }
        let wide = crundi_shell::notices::wide(cx);
        let close = w::row_icon_button("due-close", IconName::X, "Close").on_click(cx.listener(|p, _, _, cx| { p.closed = p.slot; cx.notify(); }));
        let title = div().flex_none().text_size(T::TX).line_height(relative(T::LH)).font_weight(T::W_500).text_color(T::t1()).child("A backup is due");
        let words = kit::words("It starts once you have left Crundi, so it does not slow your work.");
        let acts = kit::acts().child(act("due-run", "Run now", "/api/backup/run", "")).child(act("due-skip", "Skip", "/api/backup/skip", SKIPPED));
        let card = div().id("st-due").relative().w_full().max_w(crundi_shell::notices::max_w(cx)).mx_auto().flex().gap(T::S_2).bg(T::bg2()).rounded(T::R_CARD).border_1().border_color(T::line_2());
        if wide {
            card.items_center().p(T::S_2).pl(T::S_3).child(title).child(words.flex_1()).child(acts.w_auto().flex_none().flex_nowrap()).child(close)
        } else {
            card.flex_col().p(T::S_3).child(div().flex().items_center().min_h(T::H_PILL).pr(T::S_8).child(title)).child(words).child(acts)
                .child(div().absolute().top(T::S_3).right(T::S_3).child(close))
        }.into_any_element()
    }
}
const SKIPPED: &str = "Skipped. The next one runs on schedule.";

/// The driver's: `run`, `skip`, `close`.
pub fn due_press(what: &str, cx: &mut App) -> bool {
    let e = known(cx).read(cx).due.clone();
    if !due_shows(cx) { return false; }
    match what {
        "run" => due_act(&e, "/api/backup/run", "", cx),
        "skip" => due_act(&e, "/api/backup/skip", SKIPPED, cx),
        "close" => e.update(cx, |p, cx| { p.closed = p.slot; cx.notify(); }),
        _ => return false,
    }
    true
}
pub fn due_shows(cx: &App) -> bool { crundi_shell::notices::shown(cx).contains(&"backup") }

// ─── A run, as it goes (`.st-run`) ───

/// Its words: "uploading, 65%".
pub fn phase(r: &Value) -> String {
    let total = n(r, "total");
    let pct = if total > 0. { format!(", {}%", (100. * n(r, "done") / total).round() as i64) } else { String::new() };
    match r["phase"].as_str().unwrap_or("") {
        "collecting" => "gathering files".into(),
        "packing" => format!("packing and encrypting{pct}"),
        "uploading" => format!("uploading{pct}"),
        "tidying" => "removing old backups".into(),
        "downloading" => format!("downloading{pct}"),
        "unpacking" => "decrypting and unpacking".into(),
        _ => "working".into(),
    }
}

/// What it says, and how much is done in hundredths (None: it cannot be known).
#[derive(Default, PartialEq)]
struct Run { text: String, part: Option<i64> }
impl Run {
    fn of(r: &Value) -> Run {
        let part = (n(r, "total") > 0. && !matches!(r["phase"].as_str(), Some("unpacking" | "collecting" | "tidying"))).then(|| ((100. * n(r, "done") / n(r, "total")).round() as i64).clamp(0, 100));
        Run { text: format!("{}: {}", if s(r, "reason") == "restore" { "Restoring" } else { "Backing up" }, phase(r)), part }
    }
}
impl Render for Run {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-backup-run");
        div().w_full().flex().items_center().gap(T::S_2).p(T::S_3).border_1().border_color(T::line()).rounded(T::R_CARD)
            .when(self.part.is_none(), |d| d.child(w::spinner(T::IC)))
            .child(div().min_w_0().text_size(T::TX_DESC).line_height(relative(T::LH)).text_color(T::t1()).child(self.text.clone()))
            .children(self.part.map(|p| div().flex_1().min_w(sizes::RUN_BAR).child(w::meter_line(p as f32 / 100., None, ""))))
    }
}

// ─── The page ───

/// Its boxes: (the driver's name, what an empty one shows).
const BOXES: [(&str, &str); 10] = [("endpoint", "https://ACCOUNT.r2.cloudflarestorage.com"), ("bucket", ""), ("region", "auto"), ("prefix", "crundi/"), ("id", ""), ("secret", ""), ("pass", ""), ("pass2", ""), ("hours", ""), ("keep", "")];
const SECRET: usize = 5;
const PASS: usize = 6;
const PASS2: usize = 7;
const HOURS: usize = 8;
const KEEP: usize = 9;

/// The form: its boxes and its other controls.
#[derive(Clone, Default, PartialEq, Debug)]
struct Form { boxes: [String; 10], set: Set }
#[derive(Clone, Default, PartialEq, Debug)]
struct Set { vhost: bool, on: bool, often: usize, day: usize, time: String }

/// What is saved, as the form shows it.
fn saved(d: &Value) -> Form {
    let (st, sch) = (&d["storage"], &d["schedule"]);
    let text = |k: &str| s(st, k);
    let or = |v: String, or: &str| if v.is_empty() { or.to_string() } else { v };
    let hours = if sch["everyHours"].is_null() { 6. } else { n(sch, "everyHours") };
    Form {
        boxes: [text("endpoint"), text("bucket"), text("region"), text("prefix"), text("accessKeyId"), String::new(), String::new(), String::new(), num(hours), if d["keep"].is_null() { String::new() } else { num(n(d, "keep")) }],
        set: Set { vhost: st["pathStyle"] == false, on: t(sch, "enabled"), often: OFTEN.iter().position(|o| sch["frequency"] == *o).unwrap_or(0), day: (n(sch, "weekday") as usize).min(6), time: or(s(sch, "time"), "03:00") },
    }
}
/// What is wrong with a box of a number (the design system's words); empty is not.
fn wrong_number(v: &str, from: f64, to: f64) -> String {
    if v.is_empty() { return String::new(); }
    match v.parse::<f64>() {
        Ok(x) if x.is_finite() => if x.fract() != 0. { "Enter a whole number".into() } else if x < from || x > to { format!("From {} to {}", num(from), num(to)) } else { String::new() },
        _ => "Enter a number".into(),
    }
}
impl Form {
    fn storage(&self) -> Value {
        let b = &self.boxes;
        json!({ "endpoint": b[0], "bucket": b[1], "region": if b[2].is_empty() { "auto" } else { &b[2] }, "prefix": b[3], "accessKeyId": b[4], "secretAccessKey": b[SECRET], "pathStyle": !self.set.vhost })
    }
    /// (row, what is wrong) of all that keeps it from being saved.
    fn wrong(&self) -> Vec<(&'static str, String)> {
        let b = &self.boxes;
        let hours = if self.set.often == 2 { wrong_number(&b[HOURS], 1., 168.) } else { String::new() };
        [("pass2", if b[PASS] == b[PASS2] { String::new() } else { "The two are not the same".into() }), ("hours", hours), ("keep", wrong_number(&b[KEEP], 0., 1000.))].into_iter().filter(|x| !x.1.is_empty()).collect()
    }
    fn body(&self) -> Value {
        let (b, set) = (&self.boxes, &self.set);
        let whole = |v: &str, or: i64| v.parse::<f64>().ok().map(|x| x as i64).filter(|x| *x != 0).unwrap_or(or);
        // (Hours that are wrong and not asked for go as what they fall back to.)
        let hours = if wrong_number(&b[HOURS], 1., 168.).is_empty() { whole(&b[HOURS], 6) } else { 6 };
        json!({ "storage": self.storage(), "passphrase": b[PASS], "schedule": { "enabled": set.on, "frequency": OFTEN[set.often], "time": set.time, "weekday": set.day, "everyHours": hours }, "keep": whole(&b[KEEP], 0) })
    }
}

/// The rows of "Backups", with `at` for the moments.
fn rows(d: &Value, now: f64, at: &dyn Fn(&Value) -> String) -> Vec<(&'static str, String)> {
    let (l, r) = (&d["last"], &d["restored"]);
    let last = if !l.is_object() { "None yet".into() }
        else if l["ok"] == true { format!("{}, {}, {} files, {}", at(&l["at"]), kit::bytes(n(l, "size")), num(n(l, "files")), how(l)) }
        else { format!("Failed {}: {}", at(&l["at"]), s(l, "error")) };
    let zone = s(d, "timezone");
    let next = if t(d, "nextAt") { format!("{}{}", at(&d["nextAt"]), if zone.is_empty() { String::new() } else { format!(", {zone} time") }) } else if t(d, "configured") { "Off".into() } else { "Set up the storage and a passphrase below".into() };
    let mut out = vec![("Last", last), ("Next", next)];
    if r.is_object() && now - n(r, "at") < 7. * 86_400_000. {
        let host = s(r, "fromHost");
        out.push(("Restored", format!("{} from the backup of {}{}. What it replaced is in {}.", at(&r["at"]), at(&r["backupCreatedAt"]), if host.is_empty() { String::new() } else { format!(" on {host}") }, s(r, "safetyCopy"))));
    }
    out
}
fn how(v: &Value) -> &'static str { if v["reason"] == "scheduled" { "by schedule" } else { "by hand" } }
fn failed(d: &Value) -> String { let a = &d["restoreAttempt"]; if a.is_object() && a["ok"] != true { s(a, "error") } else { String::new() } }
/// All that is drawn of what is known, but for a run's bar and the form.
fn look(d: &Value) -> Value {
    json!([rows(d, c::now_ms(), &kit::at), d["running"].is_object(), d["waiting"]["slot"], t(d, "staged"), t(d, "restartMode"), failed(d), t(d, "configured"), t(d, "hasPassphrase"), t(&d["storage"], "hasSecret"), d["timezone"]])
}

pub struct Backup {
    hold: Hold,
    d: Value,
    run: Entity<Run>,
    boxes: [Entity<w::InputState>; 10],
    set: Set,
    /// The form as it is saved.
    stood: Form,
    test: Option<Result<(), String>>,
    /// What is in the storage, once it was asked for.
    items: Option<Result<Vec<Value>, w::LoadError>>,
    _subs: Vec<Subscription>,
}

impl Backup {
    fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let mut subs = vec![];
        let boxes = std::array::from_fn(|i| {
            let e = cx.new(|cx| { let e = w::InputState::new(window, cx).placeholder(BOXES[i].1); if (SECRET..=PASS2).contains(&i) { w::secret_state(e) } else { e } });
            subs.push(cx.subscribe(&e, move |p: &mut Self, _, e: &w::InputEvent, cx| if matches!(e, w::InputEvent::Change) { p.hold.say(if i == PASS { "pass2" } else { BOXES[i].0 }, ""); cx.notify(); }));
            e
        });
        Backup { hold: Hold::new("the backup settings"), d: Value::Null, run: cx.new(|_| Run::default()), boxes, set: Set::default(), stood: Form::default(), test: None, items: None, _subs: subs }
    }
    fn typed(&self, cx: &App) -> Form {
        Form { boxes: std::array::from_fn(|i| { let v = self.boxes[i].read(cx).value(); if i == PASS || i == PASS2 { v.to_string() } else { v.trim().to_string() } }), set: self.set.clone() }
    }
    fn dirty(&self, cx: &App) -> bool { self.hold.ready() && self.typed(cx) != self.stood }
    fn can_run(&self) -> bool { t(&self.d, "configured") && !self.d["running"].is_object() && !self.d["waiting"].is_object() }
}

/// More is known: the page draws again only where a word of it is another one.
fn take(me: &Entity<Backup>, d: Value, cx: &mut App) {
    let ended = me.update(cx, |p, cx| {
        let (was, ran) = (look(&p.d), p.d["running"].is_object());
        p.d = d;
        if was != look(&p.d) { cx.notify(); }
        let runs = p.d["running"].is_object();
        if runs { let now = Run::of(&p.d["running"]); p.run.update(cx, |r, cx| if *r != now { *r = now; cx.notify(); }); }
        ran && !runs && p.items.is_some()
    });
    fill(me, cx);
    if ended { list(me, cx); }
}

/// The form shows what is saved, where nothing was typed.
fn fill(me: &Entity<Backup>, cx: &mut App) {
    let same = { let p = me.read(cx); saved(&p.d) == p.stood };
    if same { return; }
    let me = me.downgrade();
    cx.defer(move |cx| kit::with_window(cx, move |window, cx| {
        let _ = me.update(cx, |p, cx| {
            let (typed, now) = (p.typed(cx), saved(&p.d));
            for i in 0..BOXES.len() { if typed.boxes[i] == p.stood.boxes[i] && typed.boxes[i] != now.boxes[i] { p.boxes[i].update(cx, |e, cx| e.set_value(now.boxes[i].clone(), window, cx)); } }
            if typed.set == p.stood.set { p.set = now.set.clone(); }
            for (i, there, or) in [(SECRET, t(&p.d["storage"], "hasSecret"), ""), (PASS, t(&p.d, "hasPassphrase"), "At least 8 characters")] { p.boxes[i].update(cx, |e, cx| e.set_placeholder(if there { KEPT } else { or }, window, cx)); }
            p.stood = now;
            cx.notify();
        });
        frame_changed(cx);
    }));
}

fn load(me: &Entity<Backup>, cx: &mut App) {
    kit::read(me, |api| api.get("/api/backup"), |_, v, cx| { cx.defer(move |cx| learn(&v, cx)); frame_changed(cx); false }, cx);
}
/// A button's work, then what became of it.
fn act(me: &Entity<Backup>, name: &'static str, path: &'static str, said: &'static str, cx: &mut App) {
    kit::work(me, name, move |api| api.post(path, &json!({})), move |_, r, cx| match r {
        Ok(_) => { if !said.is_empty() { net::ok(cx, said); } refresh(cx); }
        Err(e) => net::err(cx, &kit::why(&e)),
    }, cx);
}
fn list(me: &Entity<Backup>, cx: &mut App) {
    kit::work(me, "show", |api| api.get("/api/backup/list"), |me, r, cx| me.update(cx, |p, cx| {
        p.items = Some(r.map(|d| arr(&d, "items").into_iter().cloned().collect()).map_err(|e| kit::load_error(&e)));
        cx.notify();
    }), cx);
}
fn test(me: &Entity<Backup>, cx: &mut App) {
    let body = json!({ "storage": me.read(cx).typed(cx).storage() });
    me.update(cx, |p, _| p.test = None);
    kit::work(me, "test", move |api| api.post("/api/backup/test", &body), |me, r, cx| me.update(cx, |p, cx| { p.test = Some(r.map(|_| ()).map_err(|e| kit::why(&e))); cx.notify(); }), cx);
}
fn save(me: &Entity<Backup>, window: &mut Window, cx: &mut App) {
    let p = me.read(cx);
    if p.hold.busy("save") { return; }
    let form = p.typed(cx);
    let wrong = form.wrong();
    me.update(cx, |p, cx| { for row in ["pass2", "hours", "keep"] { p.hold.say(row, ""); } for (row, why) in &wrong { p.hold.say(*row, why.clone()); } cx.notify(); });
    if let Some(i) = wrong.first().and_then(|x| BOXES.iter().position(|b| b.0 == x.0)) { let e = me.read(cx).boxes[i].clone(); e.update(cx, |e, cx| e.focus(window, cx)); return; }
    let body = form.body();
    kit::work(me, "save", move |api| api.post("/api/backup/settings", &body), move |me, r, cx| {
        frame_changed(cx);
        match r {
            Ok(d) => {
                // What was sent stands, but for the hidden ones: those are kept there, and typed anew.
                me.update(cx, |p, _| p.stood = form);
                net::ok(cx, "Saved");
                learn(&d["config"], cx);
                refresh(cx);
            }
            Err(e) => net::err(cx, &format!("Not saved: {}", kit::why(&e))),
        }
    }, cx);
    frame_changed(cx);
}

fn restore(me: &Entity<Backup>, it: &Value, window: &mut Window, cx: &mut App) {
    let has = t(&me.read(cx).d, "hasPassphrase");
    let key = s(it, "key");
    let spec = Spec { title: format!("Restore the backup of {}?", kit::at(&it["at"])).into(), intro: RESTORE.into(), ok: "Restore and restart", danger: true, icon: Some(IconName::RotateCcw),
        fields: vec![Field::new("passphrase", Kind::Secret, "Passphrase", "").hint(if has { "Empty: the saved one" } else { "" })], ..Default::default() };
    sheet::open(spec, move |v, reply, cx| {
        let body = json!({ "key": key, "passphrase": v.get("passphrase").cloned().unwrap_or_default() });
        net::go(cx, move |api| api.post("/api/backup/restore", &body), move |r, cx| match net::meant(r) {
            Ok(_) => { reply.done(cx); net::info(cx, "Restoring. Crundi restarts when it is unpacked."); refresh(cx); }
            Err(e) => reply.refused(kit::why(&e), cx),
        });
    }, window, cx);
}
fn delete(me: &Entity<Backup>, it: &Value, window: &mut Window, cx: &mut App) {
    let (me, body) = (me.downgrade(), json!({ "key": it["key"] }));
    kit::sure(format!("Delete the backup of {}?", kit::at(&it["at"])), "It is deleted from the storage. This cannot be undone.", "Delete", true, move |api| api.post("/api/backup/delete", &body),
        move |_, cx| if let Some(me) = me.upgrade() { list(&me, cx) }, window, cx);
}

impl Held for Backup {
    fn hold(&self) -> &Hold { &self.hold }
    fn hold_mut(&mut self) -> &mut Hold { &mut self.hold }
    /// `run`, `run-now`, `skip`, `restart`, `cancel-restore`, `test`, `show`, `save`, `restore <key>`, `delete <key>`;
    /// of the form `vhost true`, `on true`, `often daily|weekly|hours`, `day 0..6`, `time 03:00`.
    fn choose(me: &Entity<Self>, name: &str, v: &str, window: &mut Window, cx: &mut App) -> bool {
        let p = me.read(cx);
        if !p.hold.ready() { return false; }
        let item = || match &p.items { Some(Ok(l)) => l.iter().find(|x| s(x, "key") == v).cloned(), _ => None };
        match name {
            "run" if p.can_run() => act(me, "run", "/api/backup/run", "", cx),
            "run-now" if p.d["waiting"].is_object() => act(me, "run-now", "/api/backup/run", "", cx),
            "skip" if p.d["waiting"].is_object() => act(me, "skip", "/api/backup/skip", SKIPPED, cx),
            "restart" if t(&p.d, "staged") => act(me, "restart", "/api/backup/restart", "Restarting to finish the restore", cx),
            "cancel-restore" if t(&p.d, "staged") => act(me, "cancel-restore", "/api/backup/cancel-restore", "", cx),
            "test" => test(me, cx),
            "show" => list(me, cx),
            "save" => save(me, window, cx),
            "restore" => { let Some(it) = item() else { return false }; restore(me, &it, window, cx); }
            "delete" => { let Some(it) = item() else { return false }; delete(me, &it, window, cx); }
            _ => {
                let mut set = p.set.clone();
                match name {
                    "vhost" => set.vhost = v == "true",
                    "on" => set.on = v == "true",
                    "often" => set.often = match OFTEN.iter().position(|o| *o == v) { Some(i) => i, None => return false },
                    "day" => set.day = match v.parse::<usize>() { Ok(i) if i < 7 => i, _ => return false },
                    "time" => set.time = v.into(),
                    _ => return false,
                }
                me.update(cx, |p, cx| { p.set = set; cx.notify(); });
            }
        }
        true
    }
}

impl Backup {
    fn box_(&self, i: usize, cx: &App) -> w::InFocus<w::Input> {
        let e = &self.boxes[i];
        let f = if (SECRET..=PASS2).contains(&i) { w::secret_field(e) } else { w::input(e) };
        // (Words in an empty one are words: `.is-words`; a number is in the UI's face.)
        let words = i >= HOURS || (SECRET..=PASS).contains(&i) && e.read(cx).value().is_empty();
        w::invalid(f, !self.hold.wrong(BOXES[i].0).is_empty()).when(!words, |f| f.font_family(T::MONO_DS))
    }
    fn row(&self, cx: &App, i: usize, label: &'static str) -> w::SetRow { w::set_row(kit::row_id(BOXES[i].0), label).error(self.hold.wrong(BOXES[i].0)).field(self.box_(i, cx)) }
    fn number(&self, cx: &App, i: usize, label: &'static str, unit: &'static str) -> w::SetRow {
        w::set_row(kit::row_id(BOXES[i].0), label).error(self.hold.wrong(BOXES[i].0)).field(self.box_(i, cx).suffix(div().flex_none().text_color(T::t3()).child(unit)))
    }
    /// A control of two or three words.
    fn seg(&self, cx: &Context<Self>, name: &'static str, words: &[&'static str], ids: &'static [&'static str], on: usize) -> Div {
        let me = cx.weak_entity();
        w::segmented(name, words, on, move |i, window, cx| { let (me, i) = (me.clone(), *i); window.defer(cx, move |window, cx| if let Some(me) = me.upgrade() { Backup::choose(&me, name, ids[i], window, cx); }); })
    }
    /// The run, or what waits for a word of the person's.
    fn news(&self, cx: &Context<Self>) -> Vec<AnyElement> {
        let d = &self.d;
        if d["running"].is_object() { return vec![self.run.clone().into_any_element()]; }
        let b = |name, label: &'static str| kit::button(self, cx, name, label, w::Kind::Default, false, None, false);
        let mut out = vec![];
        if d["waiting"].is_object() {
            out.push(w::notice("backup-due", w::Tone::Info, "A backup is due. It starts once you have left Crundi.").icon(Ico::Clock).into_any_element());
            out.push(kit::acts().child(b("run-now", "Run now")).child(b("skip", "Skip")).into_any_element());
        }
        if t(d, "staged") {
            let own = t(d, "restartMode");
            out.push(w::notice("backup-staged", w::Tone::Warn, format!("A restore is ready. It finishes when Crundi restarts{}", if own { "." } else { ": restart it the way you started it." })).into_any_element());
            out.push(kit::acts().when(own, |a| a.child(b("restart", "Restart now"))).child(b("cancel-restore", "Cancel the restore")).into_any_element());
        }
        if !failed(d).is_empty() { out.push(w::notice("backup-failed", w::Tone::Bad, format!("The restore failed: {}", failed(d))).into_any_element()); }
        out
    }
    fn stored(&self, cx: &Context<Self>) -> Option<AnyElement> {
        Some(match self.items.as_ref()? {
            Err(e) => w::not_loaded("backups-not-loaded", "the backups", e, Some(w::act(kit::act(cx, "show", "")))).into_any_element(),
            Ok(l) if l.is_empty() => w::empty_state("No backups in this folder yet").icon(Ico::Archive).into_any_element(),
            Ok(l) => l.iter().enumerate().fold(w::list_card(), |card, (i, it)| {
                let key = s(it, "key");
                let desc = [kit::bytes(n(it, "size")), how(it).into(), s(it, "host")].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(", ");
                card.row(w::set_row(("backup", i), kit::at(&it["at"])).desc(desc).control(kit::ctls()
                    .child(w::small_button(("restore", i), "Restore", None, w::Kind::Default).on_click(kit::press(cx, "restore", key.clone())))
                    .child(w::icon_button(("delete", i), IconName::Trash, "Delete this backup").on_click(kit::press(cx, "delete", key)))))
            }).into_any_element(),
        })
    }
}

impl Render for Backup {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-backup");
        let page = w::view_page("settings-backup").form().scroll(&self.hold.scroll);
        let me = cx.weak_entity();
        if let Some(e) = kit::waiting(self, Ico::Archive, move |_, cx| if let Some(me) = me.upgrade() { load(&me, cx) }) { return page.section(e); }
        let (d, set) = (&self.d, &self.set);
        let news = self.news(cx);
        let page = if news.is_empty() { page } else { page.section(kit::part("st-backup-news", "").children(news)) };
        let kv = w::kv("backup-kv", rows(d, c::now_ms(), &kit::at).into_iter().map(|(k, v)| w::kv_row(k, v).words()).collect::<Vec<_>>());
        let now = kit::button(self, cx, "run", "Back up now", w::Kind::Default, false, Some(IconName::Upload), !self.can_run());
        let mut tried = w::set_row("row-test", "Test the connection").control(kit::button(self, cx, "test", "Test", w::Kind::Default, false, None, false));
        match &self.test { Some(Ok(())) => tried = tried.desc("Connected: the bucket can be listed"), Some(Err(e)) => tried = tried.error(e.clone()), None => {} }
        let storage = w::list_card()
            .row(self.row(cx, 0, "Endpoint").desc("Any S3-compatible storage: Cloudflare R2, AWS S3, Backblaze B2, MinIO, Wasabi.").stack())
            .row(self.row(cx, 1, "Bucket")).row(self.row(cx, 2, "Region").desc("R2 uses auto. AWS needs the bucket\u{2019}s.")).row(self.row(cx, 3, "Folder"))
            .row(w::set_row("row-vhost", "Addresses").control(self.seg(cx, "vhost", &["Path", "Virtual-hosted"], &["false", "true"], set.vhost as usize)))
            .row(self.row(cx, 4, "Access key ID").stack()).row(self.row(cx, SECRET, "Secret access key").stack()).row(tried);
        let pass = w::list_card().row(self.row(cx, PASS, if t(d, "hasPassphrase") { "New passphrase" } else { "Passphrase" }).stack()).row(self.row(cx, PASS2, "Again").stack());
        let mut sched = w::list_card().row(kit::switch_row(self, cx, "on", "Back up by itself", "If you are using Crundi when one is due, it waits until you have left.", set.on, false));
        if set.on {
            sched = sched.row(w::set_row("row-often", "How often").control(self.seg(cx, "often", &["Daily", "Weekly", "By hours"], &OFTEN, set.often)));
            let me = cx.weak_entity();
            let pick = move |name: &'static str| { let me = me.clone(); move |v: String, window: &mut Window, cx: &mut App| { let me = me.clone(); window.defer(cx, move |window, cx| if let Some(me) = me.upgrade() { Backup::choose(&me, name, &v, window, cx); }); } };
            if set.often == 1 { let day = pick("day"); sched = sched.row(w::set_row("row-day", "On").field(w::dropdown_of("day", DAYS.map(SharedString::from).to_vec(), set.day, false, true, move |i, window, cx| day(i.to_string(), window, cx)))); }
            if set.often == 2 { sched = sched.row(self.number(cx, HOURS, "Every", "hours")); }
            let zone = s(d, "timezone");
            sched = sched.row(w::set_row("row-time", if set.often == 2 { "Counted from" } else { "At" }).desc(if zone.is_empty() { zone } else { format!("{zone} time") })
                .field(w::when("time", w::WhenKind::Time, &set.time, w::WhenOpts::default(), pick("time")).full()));
        }
        sched = sched.row(self.number(cx, KEEP, "Keep the last", "backups").desc("Older scheduled ones are deleted after each new one. 0 keeps them all. Those made by hand stay until you delete them."));
        let show = kit::button(self, cx, "show", if self.items.is_some() { "Refresh" } else { "Show" }, w::Kind::Default, true, None, false);
        page.section(kit::part("st-backups", "Backups").right(now).child(w::list_card().block(kv)))
            .section(kit::part("st-storage", "Storage").child(storage))
            .section(kit::part("st-pass", "Passphrase").child(pass).words("A backup holds your sign-in and settings, so it is encrypted with this. Without it a backup cannot be opened: keep it somewhere other than this server."))
            .section(kit::part("st-schedule", "Schedule").child(sched))
            .section(kit::part("st-stored", "In storage").right(show).some(self.stored(cx)))
    }
}

pub fn make(window: &mut Window, cx: &mut App) -> Box<dyn PageView> {
    let e = cx.new(|cx| Backup::new(window, cx));
    let page = e.downgrade();
    known(cx).update(cx, |k, _| k.page = page);
    Box::new(View(e))
}

struct View(Entity<Backup>);
impl PageView for View {
    fn view(&self) -> AnyView { self.0.clone().into() }
    fn opened(&self, cx: &mut App) {
        let p = self.0.read(cx);
        if p.hold.stale() && !p.dirty(cx) { load(&self.0, cx); }
    }
    fn dirty(&self, cx: &App) -> bool { self.0.read(cx).dirty(cx) }
    fn save(&self, window: &mut Window, cx: &mut App) { save(&self.0, window, cx); }
    fn forget(&self, cx: &mut App) {
        let me = self.0.downgrade();
        cx.defer(move |cx| kit::with_window(cx, move |window, cx| { let _ = me.update(cx, |p, cx| {
            for i in 0..BOXES.len() { let v = p.stood.boxes[i].clone(); p.boxes[i].update(cx, |e, cx| e.set_value(v, window, cx)); p.hold.say(BOXES[i].0, ""); }
            p.set = p.stood.set.clone();
            cx.notify();
        }); }));
    }
    fn stale(&self, cx: &mut App) { self.0.update(cx, |p, _| p.hold.old()); }
    fn foot(&self, _: &mut Window, cx: &mut App) -> Vec<AnyElement> {
        let p = self.0.read(cx);
        if !p.hold.ready() { return vec![]; }
        let me = self.0.clone();
        vec![if p.hold.busy("save") { w::busy("backup-save", "Save", w::Kind::Primary, w::Ctl::Normal).into_any_element() }
            else { w::primary("backup-save", "Save").on_click(move |_, window, cx| { let me = me.clone(); window.defer(cx, move |window, cx| save(&me, window, cx)); }).into_any_element() }]
    }
    fn act(&self, name: &str, args: &[String], window: &mut Window, cx: &mut App) -> bool {
        let a = |i: usize| args.get(i).map(String::as_str).unwrap_or("");
        match name {
            "form" => sheet::drive(a(0), a(1), window, cx),
            "field" => {
                let Some(e) = BOXES.iter().position(|b| b.0 == a(0)).map(|i| self.0.read(cx).boxes[i].clone()) else { return false };
                let v = a(1).to_string();
                e.update(cx, |e, cx| e.set_value(v, window, cx));
                self.0.update(cx, |_, cx| cx.notify());
                true
            }
            _ => Backup::choose(&self.0, name, a(0), window, cx),
        }
    }
    fn state(&self, cx: &App) -> Value {
        let p = self.0.read(cx);
        let f = p.typed(cx);
        let run = p.run.read(cx);
        // (What is hidden is not in the driver's state.)
        let boxes: serde_json::Map<_, _> = BOXES.iter().enumerate().map(|(i, b)| (b.0.to_string(), if (SECRET..=PASS2).contains(&i) { json!(!f.boxes[i].is_empty()) } else { json!(f.boxes[i]) })).collect();
        json!({ "state": p.hold.word(), "hold": p.hold.state(), "rows": rows(&p.d, c::now_ms(), &kit::at), "canRun": p.can_run(), "running": p.d["running"].is_object().then(|| json!({ "text": run.text, "part": run.part })),
            "waiting": p.d["waiting"].is_object(), "staged": t(&p.d, "staged"), "failed": failed(&p.d), "boxes": boxes, "set": { "vhost": p.set.vhost, "on": p.set.on, "often": OFTEN[p.set.often], "day": p.set.day, "time": p.set.time },
            "hasPassphrase": t(&p.d, "hasPassphrase"), "dirty": p.dirty(cx), "test": match &p.test { None => String::new(), Some(Ok(())) => "ok".into(), Some(Err(e)) => e.clone() },
            "items": match &p.items { None => Value::Null, Some(Ok(l)) => json!(l), Some(Err(e)) => json!({ "error": format!("{e:?}") }) }, "form": sheet::state(cx) })
    }
}

#[cfg(test)]
#[path = "backup_tests.rs"]
mod tests;
