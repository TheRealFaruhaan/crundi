//! Homepool (the Homepool tab; Slint: src/ops/homepool.rs, ui/ops/homepool.slint,
//! specs/ops/homepool.md; the web's app/vendor/crundi-homepool.js and
//! loadHomepoolTab): networks and their nodes, access keys, the chats'
//! requests, the activity log, the summary, and the dialogs (add a node,
//! give or change access, a node's code and a key's secret shown once).
//! GET /api/homepool every 3 s while the tab is on show (not while a dialog
//! is open), POST /api/homepool {action} for changes. Confirms and prompts
//! are the shared ones (crundi_widgets::ask).
//!
//! The web's "This PC" card (the desktop app lending its connection) is the
//! desktop area's homepool node; it is not drawn here (PLAN.md).
//!
//! The screen is one entity in a Global (`Hp`); every click and driver
//! action is a free function here, which updates it through `with`.

mod access;
mod activity;
mod editor;
mod networks;
pub mod node;
mod once;
mod requests;
mod rules;
mod store;
#[cfg(test)]
pub(crate) mod testkit;

pub use node::{node_host, set_node_host, NodeHost};
use {access::*, activity::*, editor::*, networks::*, once::*, requests::*, store::*};

use crate::compat::{session, AreaEvent};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use rules::{arr, home_nets, ss, t, use_line, Model, Typed, TypedErrs, Use};
use serde_json::{json, Value};
use std::{cell::RefCell, collections::HashSet, rc::Rc, time::Duration};

const STEM: &str = "homepool";

/// The kinds of access the dialog can give, in the order of its dropdown. A key
/// of another kind (the PC browser's, or one this client does not know) is
/// shown after them, under its own name, and cannot become one of these.
const KINDS: [&str; 3] = ["software", "project", "chat"];

/// What the open dialog is for.
#[derive(Clone, Debug, Default, PartialEq)]
enum Dlg {
    #[default]
    None,
    Node,
    /// Give access (both None), change a key (edit), or approve a request with changes.
    Key { edit: Option<String>, request: Option<String> },
    Show,
}

/// What is shown once and must not be missed (a node's code, a key's
/// secret): an answer that comes while another dialog is open waits for it
/// to close.
enum Later { Node(Value, String), Secret(Value, String) }

/// The dialogs' text boxes (made once a window is at hand).
struct Inputs {
    n_name: Entity<w::InputState>,
    k_name: Entity<w::InputState>,
    k_chat: Entity<w::InputState>,
    k_exp: Entity<w::InputState>,
    k_cap: Entity<w::InputState>,
    k_slots: Entity<w::InputState>,
    k_from: Entity<w::InputState>,
}

pub struct Hp {
    shown: bool,
    data: Option<Value>,
    error: String,
    tab: String,
    open_key: String,
    dlg: Dlg,
    dlg_title: String,
    dlg_label: String,
    /// The open dialog's number (each opening has its own): an answer for
    /// one that was left changes nothing on screen.
    dlg_n: u64,
    /// The dialog whose OK is waiting for the server (a second press does nothing).
    busy: Option<u64>,
    later: std::collections::VecDeque<Later>,
    inputs: Option<Inputs>,
    // The node dialog: the network select's labels and ids.
    n_net: usize,
    n_nets: Vec<String>,
    n_net_ids: Vec<String>,
    // The access dialog.
    k_kind: usize,
    k_kind_locked: bool,
    /// The name of a kind that is not of KINDS ("" for none), and then k_kind is past them.
    k_kind_other: String,
    k_project: usize,
    k_projects: Vec<String>,
    k_project_ids: Vec<String>,
    k_project_locked: bool,
    k_net_ids: Vec<String>,
    k_nets_on: Vec<bool>,
    k_fb: bool,
    k_block: bool,
    /// What the boxes of a key being changed opened with, and what was wrong
    /// with them at the last press (with what they held then).
    k_was: Typed,
    k_errs: (Typed, TypedErrs),
    // The show dialog.
    show_warn: String,
    show_items: Vec<Use>,
    qr: Option<(Vec<(f32, f32, f32)>, f32)>,
    show_warn2: String,
    copied: String,
    poll: Option<Task<()>>,
    focus: FocusHandle,
    scroll: ScrollHandle,
    page_scroll: ScrollHandle,
}

impl Hp {
    fn new(cx: &mut Context<Self>) -> Self {
        Hp {
            shown: false, data: None, error: String::new(), tab: "networks".into(), open_key: String::new(),
            dlg: Dlg::None, dlg_title: String::new(), dlg_label: String::new(), dlg_n: 0, busy: None, later: Default::default(), inputs: None,
            n_net: 0, n_nets: vec![], n_net_ids: vec![],
            k_kind: 0, k_kind_locked: false, k_kind_other: String::new(), k_project: 0, k_projects: vec![], k_project_ids: vec![], k_project_locked: false,
            k_net_ids: vec![], k_nets_on: vec![], k_fb: false, k_block: false, k_was: Typed::default(), k_errs: Default::default(),
            show_warn: String::new(), show_items: vec![], qr: None, show_warn2: String::new(), copied: String::new(),
            poll: None, focus: cx.focus_handle(), scroll: ScrollHandle::new(), page_scroll: ScrollHandle::new(),
        }
    }
    fn model(&self) -> Option<Model> { self.data.as_ref().map(|d| rules::model(d, now_ms(), &self.open_key)) }
    fn val(&self, f: impl Fn(&Inputs) -> &Entity<w::InputState>, cx: &App) -> String {
        self.inputs.as_ref().map(|i| f(i).read(cx).value().to_string()).unwrap_or_default()
    }
    fn typed(&self, cx: &App) -> Typed { Typed { expires: self.val(|i| &i.k_exp, cx), cap: self.val(|i| &i.k_cap, cx), slots: self.val(|i| &i.k_slots, cx), name: self.val(|i| &i.k_name, cx) } }
    /// The line under each box: what was wrong with it, until it is written again.
    fn errs(&self, cx: &App) -> TypedErrs {
        let (now, (at, e)) = (self.typed(cx), &self.k_errs);
        let keep = |now: &str, at: &str, e: &str| if now == at { e.to_string() } else { String::new() };
        Typed { expires: keep(&now.expires, &at.expires, &e.expires), cap: keep(&now.cap, &at.cap, &e.cap), slots: keep(&now.slots, &at.slots, &e.slots), name: keep(&now.name, &at.name, &e.name) }
    }
}

struct Handle(Entity<Hp>);
impl Global for Handle {}

fn handle(cx: &mut App) -> Entity<Hp> {
    if let Some(h) = cx.try_global::<Handle>() { return h.0.clone(); }
    let e = cx.new(Hp::new);
    cx.set_global(Handle(e.clone()));
    e
}

/// The screen with its text boxes made (a window is at hand).
fn ready(window: &mut Window, cx: &mut App) -> Entity<Hp> {
    let e = handle(cx);
    if e.read(cx).inputs.is_none() {
        let mk = |ph: &'static str, window: &mut Window, cx: &mut App| cx.new(|cx| w::InputState::new(window, cx).placeholder(ph));
        let inputs = Inputs {
            n_name: mk("e.g. Ali\u{2019}s PC", window, cx),
            k_name: mk("e.g. insta-scraper", window, cx),
            k_chat: mk("the chat\u{2019}s id", window, cx),
            k_exp: mk("YYYY-MM-DD HH:MM", window, cx),
            k_cap: mk("", window, cx),
            k_slots: mk("", window, cx),
            k_from: mk("homepool, loopback, 172.21.0.0/16", window, cx),
        };
        e.update(cx, |h, _| h.inputs = Some(inputs));
    }
    e
}

fn with<R>(cx: &mut App, f: impl FnOnce(&mut Hp, &mut Context<Hp>) -> R) -> R {
    let e = handle(cx);
    e.update(cx, |h, cx| { let r = f(h, cx); cx.notify(); r })
}

fn set_input(window: &mut Window, cx: &mut App, pick: impl Fn(&Inputs) -> &Entity<w::InputState>, v: &str) {
    let e = ready(window, cx);
    let i = pick(e.read(cx).inputs.as_ref().unwrap()).clone();
    let v = v.to_string();
    i.update(cx, |s, cx| s.set_value(v, window, cx));
}

fn now_ms() -> f64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as f64).unwrap_or(0.0) }

/// A dropdown's labels live as long as the program (the widget takes
/// &'static str): each distinct one is kept once.
fn intern(s: &str) -> &'static str {
    thread_local! { static SEEN: RefCell<HashSet<&'static str>> = RefCell::new(HashSet::new()); }
    SEEN.with(|seen| {
        let mut seen = seen.borrow_mut();
        if let Some(x) = seen.get(s) { return *x; }
        let x: &'static str = Box::leak(s.to_string().into_boxed_str());
        seen.insert(x);
        x
    })
}
fn interned(v: &[String]) -> Vec<&'static str> { v.iter().map(|s| intern(s)).collect() }

/// A toast from anywhere (after the current update, on the window).
fn toast(cx: &mut App, text: &str, kind: w::Toast) {
    let text = text.to_string();
    cx.defer(move |cx| {
        if let Some(h) = cx.windows().first().copied() { let _ = cx.update_window(h, |_, window, cx| w::toast(window, cx, text, kind)); }
    });
}

// ─── The spine's hooks ───

pub fn view(tab: &str, window: &mut Window, cx: &mut App) -> Option<AnyView> {
    if tab != STEM { return None; }
    Some(ready(window, cx).into())
}

pub fn on_event(_e: &AreaEvent, _cx: &mut App) {}
pub fn on_project(_alias: &str, _cx: &mut App) {}
pub fn on_signed_in(_cx: &mut App) {}

pub fn on_signed_out(cx: &mut App) {
    if !cx.has_global::<Handle>() { return; }
    with(cx, |h, _| {
        h.shown = false; h.poll = None; h.data = None; h.error.clear(); h.tab = "networks".into(); h.open_key.clear();
        h.dlg = Dlg::None; h.dlg_title.clear(); h.dlg_label.clear();
    });
}

pub fn on_tab(tab: &str, cx: &mut App) {
    let was = handle(cx).read(cx).shown;
    if tab == STEM && !was {
        let poll = cx.spawn(async move |cx: &mut AsyncApp| loop {
            cx.background_executor().timer(Duration::from_millis(3000)).await;
            // Live while open; a dialog being filled in is left alone.
            let go = cx.update(|cx| { let h = handle(cx); let h = h.read(cx); h.shown && h.dlg == Dlg::None });
            if go { cx.update(load); }
        });
        with(cx, |h, _| { h.shown = true; h.poll = Some(poll); });
        load(cx);
    } else if tab != STEM && was {
        with(cx, |h, _| { h.shown = false; h.poll = None; });
    }
}

/// A field whose value could not be read: the reason under it. // 4a: the shared field's error line.

impl Render for Hp {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("homepool");
        let Some(m) = self.model() else {
            let text = if self.error.is_empty() { "Loading\u{2026}".to_string() } else { self.error.clone() };
            return div().size_full().bg(T::bg()).child(w::page("hp-page").child(meta(text))).into_any_element();
        };
        let on = m.tabs.iter().position(|t| t.key == self.tab).unwrap_or(0);
        let keys: Vec<&'static str> = m.tabs.iter().map(|t| t.key).collect();
        let tabs = m.tabs.iter().map(|t| w::SegTab { icon: None, label: t.label.into(), count: t.count.clone().into(), alert: t.alert }).collect();
        let mut bar = div().flex().flex_none().items_center().gap(T::SP_8).px(T::SP_16).py(T::SP_10).border_b_1().border_color(T::border())
            .child(w::seg_tabs("hp-tabs", tabs, on, move |i, _, cx| set_tab(keys[i], cx)))
            .child(div().flex_1().min_w_0());
        match self.tab.as_str() {
            "networks" => {
                bar = bar.child(w::button("hp-net-add", "Network").icon(IconName::Plus).on_click(|_, window, cx| action("net-add", "", window, cx)))
                    .child(w::primary("hp-node-add", "Node").icon(IconName::Plus).on_click(|_, window, cx| action("node-add", "", window, cx)));
            }
            "access" => { bar = bar.child(w::primary("hp-key-add", "Access").icon(IconName::Plus).on_click(|_, window, cx| action("key-add", "", window, cx))); }
            _ => {}
        }
        let sum = div().flex().flex_none().gap(T::SP_20).children(m.sum.iter().map(|(v, l)| div().flex().flex_col()
            .child(div().font_family(T::MONO).text_size(T::TEXT_16).text_color(T::text()).child(v.clone()))
            .child(div().text_size(T::TEXT_10).text_color(T::text_muted()).child(l.clone()))));
        let body = match self.tab.as_str() { "access" => access(&m), "requests" => requests(&m), "activity" => activity(&m), _ => networks(&m) };
        div().size_full().flex().flex_col().bg(T::bg())
            .child(bar)
            .child(w::page("hp-page").track_scroll(&self.page_scroll).child(sum).children(body))
            .when(self.dlg != Dlg::None, |d| d.child(self.dialog(window, cx)))
            .into_any_element()
    }
}

// ─── The test driver ───

fn arg(a: &[String], i: usize) -> &str { a.get(i).map(|s| s.as_str()).unwrap_or("") }

/// The driver's "ops:<name>" actions this screen knows (None: not mine).
pub fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    if !name.starts_with("homepool-") { return None; }
    let e = ready(window, cx);
    let ok = Some(json!({ "ok": true }));
    match name {
        "homepool-load" => { load(cx); ok }
        "homepool-tab" => { set_tab(arg(args, 0), cx); ok }
        "homepool-act" => { action(arg(args, 0), arg(args, 1), window, cx); ok }
        "homepool-move" => { node_move(arg(args, 0), arg(args, 1).parse().unwrap_or(0), cx); ok }
        "homepool-toggle" => { toggle(arg(args, 0), arg(args, 1), arg(args, 2) == "true", cx); ok }
        "homepool-copy" => { copy(arg(args, 0), cx); Some(json!({ "ok": true, "text": e.read(cx).copied.clone() })) }
        // The node dialog: name, network index.
        "homepool-node-fill" => {
            set_input(window, cx, |i| &i.n_name, arg(args, 0));
            let n = arg(args, 1).parse().unwrap_or(0);
            with(cx, |h, _| h.n_net = n);
            ok
        }
        // The access dialog: kind index, name, network ids (comma), fallback, cap, slots, expires, project index, chat id.
        "homepool-key-fill" => {
            let want: Vec<String> = arg(args, 2).split(',').filter(|x| !x.is_empty()).map(String::from).collect();
            let (kind, fb, project) = (arg(args, 0).parse().unwrap_or(0), arg(args, 3) == "true", arg(args, 7).parse().unwrap_or(0));
            let locked = with(cx, |h, _| {
                if !h.k_kind_locked { h.k_kind = kind; }
                h.k_nets_on = h.k_net_ids.iter().map(|id| want.contains(id)).collect();
                h.k_fb = fb;
                if !h.k_project_locked { h.k_project = project; }
                h.k_project_locked
            });
            set_input(window, cx, |i| &i.k_name, arg(args, 1));
            set_input(window, cx, |i| &i.k_cap, arg(args, 4));
            set_input(window, cx, |i| &i.k_slots, arg(args, 5));
            set_input(window, cx, |i| &i.k_exp, arg(args, 6));
            if !locked { set_input(window, cx, |i| &i.k_chat, arg(args, 8)); }
            ok
        }
        "homepool-dlg-ok" => { dlg_ok(cx); ok }
        "homepool-dlg-close" => { close_dlg(cx); ok }
        _ => None,
    }
}

/// The driver's view of this screen (the Slint client's props).
pub fn props(_window: &mut Window, cx: &mut App) -> Value {
    let e = handle(cx);
    let h = e.read(cx);
    let m = h.model();
    let state = if m.is_some() { "data" } else if h.error.is_empty() { "loading" } else { "error" };
    let m = m.unwrap_or_default();
    let errs = { let e = h.errs(cx); json!({ "expires": e.expires, "cap": e.cap, "slots": e.slots, "name": e.name }) };
    let node = |n: &rules::Node| json!({ "id": n.id, "name": n.name, "state": n.state, "meta": n.meta, "net": n.net, "on": n.on });
    let d = h.data.clone().unwrap_or_default();
    let dlg = match h.dlg { Dlg::None => "", Dlg::Node => "node", Dlg::Key { .. } => "key", Dlg::Show => "show" };
    json!({
        "shown": h.shown, "polling": h.poll.is_some(),
        "state": state, "error": h.error, "tab": h.tab,
        "tabs": m.tabs.iter().map(|t| json!([t.label, t.count, t.alert])).collect::<Vec<_>>(),
        "sum": m.sum.iter().map(|(v, l)| json!([v, l])).collect::<Vec<_>>(),
        "nets": m.nets.iter().map(|n| json!({ "id": n.id, "name": n.name, "kind": n.kind, "chip": n.chip, "on": n.on, "body": n.body, "nodes": n.nodes.iter().map(node).collect::<Vec<_>>() })).collect::<Vec<_>>(),
        "loose": m.loose.iter().map(node).collect::<Vec<_>>(),
        "moveOpts": m.move_opts,
        "keys": m.keys.iter().map(|k| json!({ "id": k.id, "name": k.name, "state": k.state, "on": k.on, "meta": k.meta, "open": k.open, "nets": k.nets, "uses": k.uses.iter().map(|u| u.text.clone()).collect::<Vec<_>>() })).collect::<Vec<_>>(),
        "reqs": m.reqs.iter().map(|r| json!({ "id": r.id, "title": r.title, "status": r.status, "pending": r.pending, "meta": r.meta })).collect::<Vec<_>>(),
        "log": m.log.iter().map(|e| format!("{} {}", e.what, e.subj)).collect::<Vec<_>>(),
        "dlg": dlg, "dlgTitle": h.dlg_title, "dlgOk": h.dlg_label, "modal": dlg != "", "busy": h.busy.is_some_and(|n| n == h.dlg_n),
        "kNets": h.k_net_ids.iter().zip(&h.k_nets_on).map(|(id, on)| json!([rules::net_name(&d, id), on])).collect::<Vec<_>>(),
        "kKind": h.k_kind, "kKindLocked": h.k_kind_locked, "kName": h.val(|i| &i.k_name, cx),
        "kErrs": errs,
        "show": h.show_items.iter().map(|u| json!([u.label, u.text])).collect::<Vec<_>>(),
        "showWarn": h.show_warn, "qr": h.qr.is_some(), "qrN": h.qr.as_ref().map(|q| q.1).unwrap_or(0.0),
    })
}

#[cfg(test)]
mod tests {
    use super::{action, close_dlg, data, dlg_ok, load, props, ready, set_input, testkit, with};
    use crundi_widgets as w;
    use serde_json::{json, Value};

    /// Homepool as the server tells it: a browsing key with its lists, one of
    /// a program, and a chat's request.
    fn overview() -> Value {
        json!({
            "ok": true,
            "networks": [{ "id": "server", "name": "Server" }, { "id": "home", "name": "Home" }],
            "nodes": [],
            "keys": [
                { "id": "b1", "name": "PC browser", "kind": "browser", "networks": ["home"], "slots": 8, "browserChats": ["c1"], "browserProjects": ["demo"] },
                { "id": "s1", "name": "scraper", "kind": "software", "networks": ["server"], "slots": 4, "dailyCapMb": 0.5, "expiresAt": 1893553445678i64 }
            ],
            "requests": [{ "id": "r1", "kind": "software", "name": "bot", "status": "pending", "chatId": "abcdef123456", "networks": ["home"] }],
        })
    }
    fn fake() -> testkit::Fake { testkit::Fake::start(|_, _| overview()) }
    /// The keys sent to be changed, in order.
    fn changes(f: &testkit::Fake) -> Vec<Value> {
        f.posts("/api/homepool").into_iter().filter(|b| b["action"] == "key-update").map(|b| b["key"].clone()).collect()
    }

    // H5
    #[gpui::test]
    fn a_change_of_a_key_keeps_its_kind_and_its_lists(cx: &mut gpui::TestAppContext) {
        let f = fake();
        let cx = testkit::window(cx, &f);
        cx.update(|_, cx| load(cx));
        cx.run_until_parked();
        cx.update(|window, cx| {
            assert_eq!(data(cx)["keys"].as_array().map(|k| k.len()), Some(2));
            action("key-edit", "b1", window, cx);
            with(cx, |h, _| h.k_fb = true);
            dlg_ok(cx);
        });
        cx.run_until_parked();
        let sent = changes(&f);
        assert_eq!(sent.len(), 1);
        for k in ["kind", "project", "chatId", "portBlock", "allowFrom", "browserChats", "browserProjects"] { assert!(sent[0].get(k).is_none(), "{k} is not the dialog's to send: {}", sent[0]); }
        assert_eq!((&sent[0]["fallbackToServer"], &sent[0]["networks"]), (&json!(true), &json!(["home"])));
    }

    // H5: what the boxes cannot hold exactly (half a MB, the seconds) is not sent back rounded.
    #[gpui::test]
    fn what_was_not_changed_in_a_key_is_not_sent(cx: &mut gpui::TestAppContext) {
        let f = fake();
        let cx = testkit::window(cx, &f);
        cx.update(|_, cx| load(cx));
        cx.run_until_parked();
        cx.update(|window, cx| {
            action("key-edit", "s1", window, cx);
            set_input(window, cx, |i| &i.k_name, "scraper two");
            dlg_ok(cx);
        });
        cx.run_until_parked();
        let sent = changes(&f);
        assert_eq!(sent[0]["name"], "scraper two");
        for k in ["kind", "expiresAt", "dailyCapMb", "slots"] { assert!(sent[0].get(k).is_none(), "{k}: {}", sent[0]); }
    }

    // H6
    #[gpui::test]
    fn an_expiry_or_a_cap_that_cannot_be_read_is_an_error_under_its_field(cx: &mut gpui::TestAppContext) {
        let f = fake();
        let cx = testkit::window(cx, &f);
        cx.update(|_, cx| load(cx));
        cx.run_until_parked();
        cx.update(|window, cx| {
            action("key-edit", "s1", window, cx);
            set_input(window, cx, |i| &i.k_exp, "next friday");
            set_input(window, cx, |i| &i.k_cap, "1 GB");
            dlg_ok(cx);
        });
        cx.run_until_parked();
        assert!(changes(&f).is_empty(), "nothing is sent");
        let hp = cx.update(|window, cx| props(window, cx));
        assert_eq!(hp["dlg"], "key", "the dialog stays");
        assert!(hp["kErrs"]["expires"].as_str().is_some_and(|e| !e.is_empty()));
        assert!(hp["kErrs"]["cap"].as_str().is_some_and(|e| !e.is_empty()));
        assert_eq!(hp["kErrs"]["slots"], "");
        // It is drawn, and goes once the field is written again.
        let view = cx.update(|window, cx| ready(window, cx));
        testkit::show(cx, view.into());
        cx.update(|window, cx| {
            set_input(window, cx, |i| &i.k_exp, "");
            set_input(window, cx, |i| &i.k_cap, "200");
            assert_eq!(props(window, cx)["kErrs"], json!({ "expires": "", "cap": "", "slots": "", "name": "" }));
            dlg_ok(cx);
        });
        cx.run_until_parked();
        let sent = changes(&f);
        assert_eq!((&sent[0]["expiresAt"], &sent[0]["dailyCapMb"]), (&Value::Null, &json!(200.0)));
        assert!(sent[0].as_object().unwrap().contains_key("expiresAt"), "never is said, not left out");
    }

    // H8
    #[gpui::test]
    fn refuse_asks_first(cx: &mut gpui::TestAppContext) {
        let f = fake();
        let cx = testkit::window(cx, &f);
        cx.update(|_, cx| load(cx));
        cx.run_until_parked();
        for yes in [false, true] {
            cx.update(|window, cx| action("req-refuse", "r1", window, cx));
            cx.run_until_parked();
            assert!(f.posts("/api/homepool").is_empty(), "nothing is sent before the answer");
            assert_eq!(cx.update(|_, cx| w::ask_props(cx))["title"], "Refuse this request?");
            // The answer comes while the screen itself is being changed.
            cx.update(|window, cx| with(cx, |_, cx| { w::ask_answer(yes, None, window, cx); }));
            cx.run_until_parked();
        }
        assert_eq!(f.posts("/api/homepool"), [json!({ "action": "request-decide", "id": "r1", "approve": false })]);
    }

    /// The server of `fake`, and a key-add's answer with its secret.
    fn giving() -> testkit::Fake {
        testkit::Fake::start(|_, b| if b["action"] == "key-add" {
            json!({ "ok": true, "key": { "id": "k9", "name": "bot" }, "secret": "s3cret", "overview": overview() })
        } else { overview() })
    }

    // A3: Give access pressed twice gives one key, and its secret is the one shown.
    #[gpui::test]
    fn a_second_press_while_the_first_waits_does_nothing(cx: &mut gpui::TestAppContext) {
        let f = giving();
        let cx = testkit::window(cx, &f);
        cx.update(|_, cx| load(cx));
        cx.run_until_parked();
        cx.update(|window, cx| {
            action("key-add", "", window, cx);
            set_input(window, cx, |i| &i.k_name, "bot");
            dlg_ok(cx);
            assert_eq!(props(window, cx)["busy"], true);
            dlg_ok(cx);
        });
        cx.run_until_parked();
        let adds = f.posts("/api/homepool").into_iter().filter(|b| b["action"] == "key-add").count();
        assert_eq!(adds, 1);
        let hp = cx.update(|window, cx| props(window, cx));
        assert_eq!((&hp["dlg"], &hp["busy"]), (&json!("show"), &json!(false)));
        assert!(hp["show"][0][1].as_str().is_some_and(|t| t.contains("s3cret")), "{}", hp["show"]);
    }

    // A3: an answer for a dialog that was left changes nothing on screen; a
    // secret, shown once, waits for the dialog on show to close.
    #[gpui::test]
    fn a_late_answer_leaves_the_open_dialog_alone(cx: &mut gpui::TestAppContext) {
        let f = giving();
        let cx = testkit::window(cx, &f);
        cx.update(|_, cx| load(cx));
        cx.run_until_parked();
        cx.update(|window, cx| {
            action("key-edit", "s1", window, cx);
            set_input(window, cx, |i| &i.k_name, "scraper two");
            dlg_ok(cx);
            close_dlg(cx);
            action("node-add", "", window, cx);
            set_input(window, cx, |i| &i.n_name, "typed meanwhile");
        });
        cx.run_until_parked();
        assert_eq!(changes(&f).len(), 1);
        let hp = cx.update(|window, cx| props(window, cx));
        assert_eq!((&hp["dlg"], &hp["busy"]), (&json!("node"), &json!(false)), "the node dialog stays open");
        cx.update(|window, cx| {
            close_dlg(cx);
            action("key-add", "", window, cx);
            set_input(window, cx, |i| &i.k_name, "bot");
            dlg_ok(cx);
            close_dlg(cx);
            action("node-add", "", window, cx);
        });
        cx.run_until_parked();
        assert_eq!(cx.update(|window, cx| props(window, cx))["dlg"], "node");
        cx.update(|_, cx| close_dlg(cx));
        let hp = cx.update(|window, cx| props(window, cx));
        assert_eq!(hp["dlg"], "show", "the secret, once the dialog is closed");
        assert!(hp["show"][0][1].as_str().is_some_and(|t| t.contains("s3cret")));
    }

    // A5: a software key needs a name, on a change too.
    #[gpui::test]
    fn a_software_key_without_a_name_is_an_error_under_it(cx: &mut gpui::TestAppContext) {
        let f = fake();
        let cx = testkit::window(cx, &f);
        cx.update(|_, cx| load(cx));
        cx.run_until_parked();
        cx.update(|window, cx| {
            action("key-edit", "s1", window, cx);
            set_input(window, cx, |i| &i.k_name, " ");
            dlg_ok(cx);
        });
        cx.run_until_parked();
        assert!(changes(&f).is_empty());
        assert_eq!(cx.update(|window, cx| props(window, cx))["kErrs"]["name"], "Give it a name: the software it is for");
    }
}
