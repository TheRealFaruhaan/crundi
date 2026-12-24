//! Secrets (the Secrets tab, the PC client's unlock flow; Slint: src/ops/vault.rs,
//! ui/ops/vault.slint, ui/ops/vault-parts.slint, specs/ops/vault.md; the
//! web's renderSecrets / openPinModal and app/vendor/crundi-secret-lock.js).
//!
//! - The tab: pending access requests (Approve opens the PIN modal, Deny at
//!   once), "Add a secret" (Save waits for a passphrase that meets the rule,
//!   typed twice), the list (Reveal / Copy / Hide, Edit, Delete).
//! - A value reaches the screen only through Reveal, with its lock typed in
//!   the PIN modal; leaving the tab (or signing out) forgets every value.
//! - Edit (capability `secret-edit`) and, after an old lock was accepted,
//!   the offer to set a passphrase (`secret-upgrade`), one dialog at a time.
//! - The Secrets tab's badge: the requests waiting (`badge`, live from the
//!   `secret-requests` event; the shell draws it, shared/requests.md).
//!
//! What is typed into a lock field lives in its text box and in a request's
//! body only; it is emptied when its dialog closes.
//!
//! The screen is one entity in a Global (`Vault`); every click and driver
//! action is a free function here, which updates it through `with`.

mod dock;
mod form;
mod list;
mod lock;
mod request;
mod rules;
mod store;

use crate::compat::AreaEvent;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use rules::{add_ok, ask_word, err_or, lock_of, new_lock_hint, ok, passphrase_ok, req_meta, s, tag_of, truthy, EditForm, UNSUPPORTED};
use serde_json::{json, Value};
use {form::*, list::*, lock::*, request::*, store::*};
use std::{collections::{HashMap, VecDeque}, rc::Rc};

const TAB: &str = "secrets";

// ─── State ───

enum PinJob {
    Reveal { id: String, name: String },
    Approve { req: String, secret: String, name: String, upgrade: bool },
}

/// The PIN modal (the web's openPinModal): for what, its words, its state.
struct Pin { job: PinJob, lock: String, title: String, sub: String, label: String, error: String, busy: bool }

struct EditJob { id: String, name: String, desc: String, lock: String }
struct Edit { job: EditJob, relock: bool, err: String, busy: bool }

#[derive(Clone)]
struct UpJob { id: String, name: String, lock: String, pin: String }
struct Up { job: UpJob, err: String, busy: bool }

type Line = Entity<w::InputState>;
type Area = Entity<w::TextareaState>;

/// The screen's text boxes (made once a window is at hand).
struct Inputs {
    add_name: Line, add_desc: Area, add_value: Area, add_pin: Line, add_pin2: Line,
    pin: Line,
    ed_name: Line, ed_desc: Area, ed_value: Area, ed_new: Line, ed_new2: Line, ed_cur: Line,
    up_new: Line, up_new2: Line,
    _subs: Vec<Subscription>,
}

type CapWait = (String, Box<dyn FnOnce(bool, &mut App)>);

pub struct Vault {
    secrets: Vec<Value>,
    requests: Vec<Value>,
    revealed: HashMap<String, String>,
    loaded: bool,
    error: String,
    on_tab: bool,
    pin: Option<Pin>,
    edit: Option<Edit>,
    up: Option<Up>,
    queue: VecDeque<UpJob>,
    caps: Option<Vec<String>>,
    caps_wait: Vec<CapWait>,
    add_busy: bool,
    /// The last text Copy put on the clipboard (the driver's fallback read).
    copied: String,
    inputs: Option<Inputs>,
    focus: FocusHandle,
    scroll: ScrollHandle,
}

impl Vault {
    fn new(cx: &mut Context<Self>) -> Self {
        Vault {
            secrets: vec![], requests: vec![], revealed: HashMap::new(), loaded: false, error: String::new(), on_tab: false,
            pin: None, edit: None, up: None, queue: VecDeque::new(), caps: None, caps_wait: vec![], add_busy: false,
            copied: String::new(), inputs: None, focus: cx.focus_handle(), scroll: ScrollHandle::new(),
        }
    }
    fn modal(&self) -> bool { self.pin.is_some() || self.edit.is_some() || self.up.is_some() }
    fn badge(&self) -> String { let n = self.requests.len(); if n > 0 { n.to_string() } else { String::new() } }
    fn secret(&self, id: &str) -> Option<Value> { self.secrets.iter().find(|x| s(x, "id") == id).cloned() }
    fn by_name(&self, name: &str) -> String { self.secrets.iter().find(|x| s(x, "name") == name).map(|x| s(x, "id")).unwrap_or_default() }
    fn req_by_name(&self, name: &str) -> String { self.requests.iter().find(|x| s(x, "secretName") == name).map(|x| s(x, "id")).unwrap_or_default() }
}

fn lv(e: &Line, cx: &App) -> String { e.read(cx).value().to_string() }
fn av(e: &Area, cx: &App) -> String { e.read(cx).value().to_string() }

/// The add form's typed values: name, description, value, passphrase twice.
fn add_vals(i: &Inputs, cx: &App) -> (String, String, String, String, String) {
    (lv(&i.add_name, cx), av(&i.add_desc, cx), av(&i.add_value, cx), lv(&i.add_pin, cx), lv(&i.add_pin2, cx))
}

/// Edit's form, read from its boxes.
fn ed_form<R>(v: &Vault, cx: &App, f: impl FnOnce(&EditForm, &str) -> R) -> Option<R> {
    let (e, i) = (v.edit.as_ref()?, v.inputs.as_ref()?);
    let (name, desc, value, new, new2, cur) = (lv(&i.ed_name, cx), av(&i.ed_desc, cx), av(&i.ed_value, cx), lv(&i.ed_new, cx), lv(&i.ed_new2, cx), lv(&i.ed_cur, cx));
    Some(f(&EditForm { name0: &e.job.name, desc0: &e.job.desc, lock: &e.job.lock, name: &name, desc: &desc, value: &value, relock: e.relock, new: &new, new2: &new2, cur: &cur }, &e.job.id))
}

impl Inputs {
    fn new(window: &mut Window, cx: &mut Context<Vault>) -> Inputs {
        fn line(ph: &'static str, masked: bool, window: &mut Window, cx: &mut Context<Vault>) -> Line {
            cx.new(|cx| w::InputState::new(window, cx).placeholder(ph).masked(masked))
        }
        fn area(ph: &'static str, rows: usize, window: &mut Window, cx: &mut Context<Vault>) -> Area {
            cx.new(|cx| w::TextareaState::new(window, cx).rows(rows).placeholder(ph))
        }
        let i = Inputs {
            add_name: line("Name (e.g. AWS Access Key)", false, window, cx),
            add_desc: area("Description \u{2014} Claude searches names & descriptions", 2, window, cx),
            add_value: area("Secret value", 2, window, cx),
            add_pin: line("Passphrase to encrypt this secret", true, window, cx),
            add_pin2: line("Confirm the passphrase", true, window, cx),
            pin: line("Passphrase", true, window, cx),
            ed_name: line("Name", false, window, cx),
            ed_desc: area("Description", 3, window, cx),
            ed_value: area("Leave empty to keep the value", 3, window, cx),
            ed_new: line("New passphrase", true, window, cx),
            ed_new2: line("Confirm the passphrase", true, window, cx),
            ed_cur: line("Passphrase", true, window, cx),
            up_new: line("New passphrase", true, window, cx),
            up_new2: line("Confirm the passphrase", true, window, cx),
            _subs: vec![],
        };
        let mut subs = vec![];
        // Every box redraws the screen as it is typed in (the rule lines, Save).
        for l in [&i.add_name, &i.add_pin, &i.add_pin2, &i.ed_name, &i.ed_new, &i.ed_new2, &i.up_new] {
            subs.push(cx.subscribe_in(l, window, |_, _, ev: &w::InputEvent, _, cx| if let w::InputEvent::Change = ev { cx.notify(); }));
        }
        for a in [&i.add_desc, &i.add_value, &i.ed_desc, &i.ed_value] {
            subs.push(cx.subscribe_in(a, window, |_, _, ev: &w::InputEvent, _, cx| if let w::InputEvent::Change = ev { cx.notify(); }));
        }
        // The PIN modal's field: a PIN takes 6 digits; Enter submits.
        subs.push(cx.subscribe_in(&i.pin, window, |v, st, ev: &w::InputEvent, window, cx| match ev {
            w::InputEvent::Change => {
                let lock = v.pin.as_ref().map(|p| p.lock.clone()).unwrap_or_default();
                keep_typed(st, &lock, window, cx);
                cx.notify();
            }
            w::InputEvent::PressEnter { .. } => window.defer(cx, pin_submit),
            _ => {}
        }));
        // Edit's current lock: the same rule.
        subs.push(cx.subscribe_in(&i.ed_cur, window, |v, st, ev: &w::InputEvent, window, cx| if let w::InputEvent::Change = ev {
            let lock = v.edit.as_ref().map(|e| e.job.lock.clone()).unwrap_or_default();
            keep_typed(st, &lock, window, cx);
            cx.notify();
        }));
        // The lock update's confirmation: Enter updates.
        subs.push(cx.subscribe_in(&i.up_new2, window, |_, _, ev: &w::InputEvent, window, cx| match ev {
            w::InputEvent::Change => cx.notify(),
            w::InputEvent::PressEnter { .. } => window.defer(cx, up_go),
            _ => {}
        }));
        Inputs { _subs: subs, ..i }
    }
}

/// A lock field keeps only what its lock takes (a PIN: 6 digits).
fn keep_typed(st: &Line, lock: &str, window: &mut Window, cx: &mut App) {
    let t = st.read(cx).value().to_string();
    let c = crundi_core::secrets::typed(lock, &t);
    if c != t { st.update(cx, |s, cx| s.set_value(c, window, cx)); }
}

struct Handle(Entity<Vault>);
impl Global for Handle {}

fn handle(cx: &mut App) -> Entity<Vault> {
    if let Some(h) = cx.try_global::<Handle>() { return h.0.clone(); }
    let e = cx.new(Vault::new);
    cx.set_global(Handle(e.clone()));
    e
}

/// The Secrets tab's badge in the shell's project bar (the requests waiting).
pub(crate) fn register_badge(cx: &mut App) {
    let e = handle(cx);
    crundi_shell::register_tab_badge(cx, "secrets", &e, |_, cx| { let b = badge(cx); (!b.is_empty()).then(|| w::tab_count(b).into_any_element()) });
}

/// The screen with its text boxes made (a window is at hand).
fn ready(window: &mut Window, cx: &mut App) -> Entity<Vault> {
    let e = handle(cx);
    if e.read(cx).inputs.is_none() {
        e.update(cx, |v, cx| { let i = Inputs::new(window, cx); v.inputs = Some(i); });
    }
    e
}

fn with<R>(cx: &mut App, f: impl FnOnce(&mut Vault, &mut Context<Vault>) -> R) -> R {
    let e = handle(cx);
    e.update(cx, |v, cx| { let r = f(v, cx); cx.notify(); r })
}

/// Work that needs the window, after the current update (a server's answer has none).
fn in_window(cx: &mut App, f: impl FnOnce(&mut Window, &mut App) + 'static) {
    cx.defer(move |cx| {
        if let Some(h) = cx.windows().first().copied() { let _ = cx.update_window(h, |_, window, cx| f(window, cx)); }
    });
}

fn toast(cx: &mut App, text: impl Into<String>, kind: w::Toast) {
    let text = text.into();
    in_window(cx, move |window, cx| w::toast(window, cx, text, kind));
}

/// Set some of the boxes (picked from the inputs) to text.
fn set_lines(window: &mut Window, cx: &mut App, pick: impl Fn(&Inputs) -> Vec<(Line, String)>) {
    let e = ready(window, cx);
    let todo = pick(e.read(cx).inputs.as_ref().unwrap());
    for (l, t) in todo { l.update(cx, |s, cx| s.set_value(t, window, cx)); }
}
fn set_areas(window: &mut Window, cx: &mut App, pick: impl Fn(&Inputs) -> Vec<(Area, String)>) {
    let e = ready(window, cx);
    let todo = pick(e.read(cx).inputs.as_ref().unwrap());
    for (a, t) in todo { a.update(cx, |s, cx| s.set_value(t, window, cx)); }
}

/// Focus a box (and select its text: a refusal).
fn focus_line(window: &mut Window, cx: &mut App, select: bool, pick: impl Fn(&Inputs) -> Line) {
    let e = ready(window, cx);
    let l = pick(e.read(cx).inputs.as_ref().unwrap());
    l.update(cx, |s, cx| { s.focus(window, cx); if select { s.select_all(window, cx); } });
}

// ─── The spine's hooks ───

pub fn view(tab: &str, window: &mut Window, cx: &mut App) -> Option<AnyView> {
    if tab != TAB { return None; }
    Some(ready(window, cx).into())
}

pub fn on_event(e: &AreaEvent, cx: &mut App) {
    match e {
        AreaEvent::Server("secret-requests", v) => {
            let list = v.get("requests").and_then(|r| r.as_array()).cloned().unwrap_or_default();
            with(cx, |s, _| s.requests = list);
        }
        AreaEvent::Connected(true) => load(cx),
        _ => {}
    }
}

pub fn on_project(_alias: &str, _cx: &mut App) {}

pub fn on_signed_in(cx: &mut App) {
    with(cx, |s, _| { s.caps = None; s.loaded = false; s.error.clear(); });
    load(cx);
}

pub fn on_signed_out(cx: &mut App) {
    if !cx.has_global::<Handle>() { return; }
    with(cx, |s, _| {
        s.secrets.clear(); s.requests.clear(); s.revealed.clear(); s.loaded = false; s.error.clear();
        s.pin = None; s.edit = None; s.up = None; s.queue.clear(); s.caps = None; s.caps_wait.clear(); s.add_busy = false; s.copied.clear();
    });
    clear_add(cx);
    clear_locks(cx);
}

pub fn on_tab(tab: &str, cx: &mut App) {
    let was = with(cx, |s, _| std::mem::replace(&mut s.on_tab, tab == TAB));
    if tab == TAB { load(cx); }
    // Leaving the Secrets tab: forget every revealed value.
    else if was { with(cx, |s, _| s.revealed.clear()); }
}

/// The Secrets tab's badge: the requests waiting ("" for none).
pub fn badge(cx: &App) -> String { cx.try_global::<Handle>().map(|h| h.0.read(cx).badge()).unwrap_or_default() }

impl Render for Vault {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("vault");
        let mut page = w::page("vault-page");
        if !self.error.is_empty() {
            page = page.child(w::error_state("vault-retry", format!("Failed to load: {}", self.error), |_, _, cx| load(cx)));
        } else if !self.loaded {
            page = page.child(w::loading("Loading\u{2026}"));
        } else {
            page = page
                .when(!self.requests.is_empty(), |d| d.child(self.requests_box()))
                .child(self.add_card(cx))
                .child(self.list());
        }
        div().size_full().child(page).children(self.dialog(window, cx))
    }
}

// ─── The test driver ───

/// The driver's "ops:<name>" actions this screen knows (None: not mine).
pub fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    if !name.starts_with("vault-") { return None; }
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    let e = ready(window, cx);
    let id_of = |n: &str, cx: &App| e.read(cx).by_name(n);
    match name {
        "vault-add-set" => {
            let t = a(1);
            match a(0).as_str() {
                "name" => set_lines(window, cx, |i| vec![(i.add_name.clone(), t.clone())]),
                "pin" => set_lines(window, cx, |i| vec![(i.add_pin.clone(), t.clone())]),
                "pin2" => set_lines(window, cx, |i| vec![(i.add_pin2.clone(), t.clone())]),
                "desc" => set_areas(window, cx, |i| vec![(i.add_desc.clone(), t.clone())]),
                "value" => set_areas(window, cx, |i| vec![(i.add_value.clone(), t.clone())]),
                _ => return Some(json!({ "ok": false })),
            }
        }
        "vault-add-save" => add_save(window, cx),
        "vault-reveal" => { let id = id_of(&a(0), cx); reveal(&id, window, cx) }
        "vault-hide" => { let id = id_of(&a(0), cx); hide(&id, cx) }
        "vault-copy" => { let id = id_of(&a(0), cx); copy(&id, window, cx) }
        "vault-clipboard" => {
            let t = cx.read_from_clipboard().and_then(|c| c.text()).unwrap_or_else(|| e.read(cx).copied.clone());
            return Some(json!({ "ok": true, "text": t }));
        }
        "vault-delete" => { let id = id_of(&a(0), cx); delete(&id, window, cx) }
        "vault-edit" => { let id = id_of(&a(0), cx); edit(&id, cx) }
        "vault-approve" => { let id = e.read(cx).req_by_name(&a(0)); approve(&id, window, cx) }
        "vault-deny" => { let id = e.read(cx).req_by_name(&a(0)); deny(&id, cx) }
        "vault-pin-type" => {
            let lock = e.read(cx).pin.as_ref().map(|p| p.lock.clone()).unwrap_or_default();
            let t = crundi_core::secrets::typed(&lock, &a(0));
            set_lines(window, cx, |i| vec![(i.pin.clone(), t.clone())]);
        }
        "vault-pin-submit" => pin_submit(window, cx),
        "vault-pin-cancel" => pin_close(cx),
        "vault-edit-set" => {
            let t = a(1);
            match a(0).as_str() {
                "name" => set_lines(window, cx, |i| vec![(i.ed_name.clone(), t.clone())]),
                "new" => set_lines(window, cx, |i| vec![(i.ed_new.clone(), t.clone())]),
                "new2" => set_lines(window, cx, |i| vec![(i.ed_new2.clone(), t.clone())]),
                "cur" => {
                    let lock = e.read(cx).edit.as_ref().map(|x| x.job.lock.clone()).unwrap_or_default();
                    let c = crundi_core::secrets::typed(&lock, &t);
                    set_lines(window, cx, |i| vec![(i.ed_cur.clone(), c.clone())]);
                }
                "desc" => set_areas(window, cx, |i| vec![(i.ed_desc.clone(), t.clone())]),
                "value" => set_areas(window, cx, |i| vec![(i.ed_value.clone(), t.clone())]),
                _ => return Some(json!({ "ok": false })),
            }
        }
        "vault-edit-relock" => ed_relock(a(0) != "false", cx),
        "vault-edit-save" => ed_save(cx),
        "vault-edit-cancel" => ed_close(cx),
        "vault-up-offer" => { let job = UpJob { id: id_of(&a(0), cx), name: a(0), lock: a(1), pin: a(2) }; up_show(job, cx); }
        "vault-up-set" => { let t = a(1); if a(0) == "new" { set_lines(window, cx, |i| vec![(i.up_new.clone(), t.clone())]) } else { set_lines(window, cx, |i| vec![(i.up_new2.clone(), t.clone())]) } }
        "vault-up-go" => up_go(window, cx),
        "vault-up-later" => up_close(cx),
        _ => return None,
    }
    cx.notify(e.entity_id());
    Some(json!({ "ok": true }))
}

/// The driver's view of this screen (the Slint client's names). A value is
/// in it only while revealed.
pub fn props(window: &mut Window, cx: &mut App) -> Value {
    let e = ready(window, cx);
    let v = e.read(cx);
    let i = v.inputs.as_ref().unwrap();
    let secrets: Vec<Value> = v.secrets.iter().map(|x| {
        let id = s(x, "id");
        let val = v.revealed.get(&id);
        let mut o = json!({ "name": s(x, "name"), "desc": s(x, "description"), "tag": tag_of(x).0, "revealed": val.is_some() });
        if let Some(val) = val { o["value"] = json!(val); }
        o
    }).collect();
    let (name, _, value, a, b) = add_vals(i, cx);
    let (rule, warn) = new_lock_hint(&a, &b);
    let pin = v.pin.as_ref().map(|p| json!({ "title": p.title, "sub": p.sub, "label": p.label, "lock": p.lock, "error": p.error, "typed": lv(&i.pin, cx).chars().count(), "busy": p.busy })).unwrap_or(Value::Null);
    let edit = v.edit.as_ref().map(|e| {
        let (okd, (h, warn)) = ed_form(v, cx, |f, _| (f.ok(), new_lock_hint(f.new, f.new2))).unwrap_or((false, (String::new(), false)));
        json!({ "lock": e.job.lock, "name": lv(&i.ed_name, cx), "relock": e.relock, "hint": h, "warn": warn, "ok": okd, "err": e.err, "busy": e.busy })
    }).unwrap_or(Value::Null);
    let upgrade = v.up.as_ref().map(|u| {
        let (a, b) = up_vals(v, cx);
        let (h, warn) = new_lock_hint(&a, &b);
        json!({ "name": if u.job.name.is_empty() { "This secret".to_string() } else { u.job.name.clone() }, "oldPin": u.job.lock != "passphrase", "hint": h, "warn": warn, "ok": passphrase_ok(&a) && a == b, "err": u.err })
    }).unwrap_or(Value::Null);
    json!({
        "loaded": v.loaded, "error": v.error, "badge": v.badge(), "modal": v.modal(),
        "requests": v.requests.iter().map(|r| json!({ "name": s(r, "secretName"), "meta": req_meta(r) })).collect::<Vec<_>>(),
        "secrets": secrets,
        "add": { "rule": rule, "warn": warn, "ok": add_ok(&name, &value, &a, &b), "name": name },
        "pin": pin, "edit": edit, "upgrade": upgrade,
    })
}
