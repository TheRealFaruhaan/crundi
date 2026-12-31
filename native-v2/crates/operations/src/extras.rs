//! Add project, the approvals button and panel, What's new (Slint:
//! src/ops/extras.rs, ui/ops/extras*.slint, specs/ops/extras.md).
//!
//! - Add project (src/webapp-html.js showAddModal / addProject): the
//!   sidebar's "+ Add project" calls `open_add_project`. One name in the
//!   single-folder mode (GET /api/projects/config), alias + path + display
//!   name otherwise (a missing path asks to create the folder). The new
//!   project opens once the server's state lists it.
//! - Approvals (renderApprovals): the `approvals` event's items; the top
//!   bar's button (`approvals_button`, shown at one or more) toggles the
//!   panel under the bar (`approvals_panel`), which answers what it can,
//!   opens a chat or the Secrets tab for the rest, and dismisses.
//! - What's new (crundi-whatsnew.js): shown once after an install or an
//!   update (GET /api/whatsnew, 1.6 s after sign-in, never over a dialog);
//!   Skip or Done marks it seen; Settings opens it again with
//!   `open_whatsnew(true, cx)`. Each step's picture is the step's own page
//!   (its `page`: /whatsnew/<version>/<file>.html on the signed-in server,
//!   the fragment the web tour inlines) live in an off-screen CEF view of its
//!   own inside the frame (the Desktop area's browser, web.rs): only the visible step's,
//!   swapped on a change of step, closed with the tour. Display-only, as the
//!   web's stage (the animations take no input): the keys stay the tour's.

use crate::panels::{s, toast, toast_error, truthy, with_window};
use crate::compat::AreaEvent;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::time::Duration;

// ─── Pure rules ───

/// The single mode's alias from the name typed: lower case, anything but
/// a-z 0-9 _ - becomes "-", runs of "-" one, none at the ends.
pub fn alias_single(raw: &str) -> String {
    let mut out = String::new();
    for c in raw.trim().to_lowercase().chars() {
        let c = if c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' || c == '-' { c } else { '-' };
        if c == '-' && out.ends_with('-') { continue; }
        out.push(c);
    }
    out.trim_matches('-').to_string()
}

/// The multi mode's alias: lower case, anything but a-z 0-9 _ - dropped.
pub fn alias_multi(raw: &str) -> String {
    raw.trim().to_lowercase().chars().filter(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == '_' || *c == '-').collect()
}

/// An approvals item's buttons: (id, label, kind, title), Dismiss last.
pub fn acts_of(it: &Value) -> Vec<(String, String, &'static str, String)> {
    let src = s(it, "source");
    let kind = s(it, "kind");
    let host = s(it, "host");
    let a = |id: &str, label: &str, k: &'static str, tip: &str| (id.to_string(), label.to_string(), k, tip.to_string());
    let mut v = match (src.as_str(), kind.as_str()) {
        ("collab", _) if !host.is_empty() => vec![
            a("yes", "Allow once", "yes", "Only this request"),
            a("yes-session", "This session", "yes", "Until this chat closes"),
            a("yes-always", "Always", "yes", &format!("Add {host} to their allowed sites")),
            a("no", "Decline", "no", ""),
        ],
        ("collab", "command") => vec![a("yes", "Run", "yes", "Runs outside the sandbox as the server user; the output goes to their chat"), a("no", "Decline", "no", "")],
        ("collab", "tool") => vec![
            a("yes", "Allow once", "yes", "Only this request"),
            a("yes-session", "This session", "yes", "Allow this kind of request until the chat closes"),
            a("no", "Decline", "no", ""),
        ],
        ("collab", _) => vec![a("yes", "Approve", "yes", ""), a("no", "Decline", "no", "")],
        ("kid", _) | ("cru", _) => it.get("choices").and_then(|c| c.as_array()).cloned().unwrap_or_default().iter().map(|c| {
            let id = s(c, "id");
            (format!("{src}:{id}"), s(c, "label"), if id == "no" { "no" } else { "yes" }, String::new())
        }).collect(),
        ("homepool", _) => return vec![
            a("yes", "Approve", "yes", "As the chat asked: its networks, no expiry, no cap"),
            a("no", "Refuse", "no", ""),
            a("goto", "Open the chat", "dismiss", "Its card in the chat sets the networks, the expiry and a daily cap"),
        ],
        ("chat", _) => vec![a("goto", "Open the chat", "go", "")],
        _ => vec![a("secrets", "Open secrets", "go", "")],
    };
    v.push(a("dismiss", "Dismiss", "dismiss", if src == "chat" { "Hide here; still answerable in the chat" } else { "Decline and remove" }));
    v
}

/// An item's title line: "<name>: <title>" when a person asked (the web's).
pub fn title_of(it: &Value) -> String {
    let nm = s(it, "name");
    let t = s(it, "title");
    if nm.is_empty() { t } else { format!("{nm}: {t}") }
}

/// Where an item comes from, in a word (the web's SRC, the phone's Approvals.kt).
pub fn source_word(src: &str) -> String {
    match src {
        "secret" => "Secret".into(), "collab" => "Collaborator".into(), "kid" => "Kid".into(), "cru" => "Cru".into(),
        "chat" => "Chat".into(), "homepool" => "Homepool".into(),
        o => { let mut c = o.chars(); c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default() }
    }
}

/// Its detail is a command (mono), or words.
fn detail_is_code(it: &Value) -> bool { truthy(it.get("command").unwrap_or(&Value::Null)) || (s(it, "source") == "collab" && s(it, "kind") == "command") }

/// Clear all: how many would be declined (all but chat cards).
pub fn declines(items: &[Value]) -> usize { items.iter().filter(|i| s(i, "source") != "chat").count() }

/// What a decision's answer says: (toast, is an error).
pub fn decided(r: &Value, approve: bool) -> (String, bool) {
    let e = |k: &str, d: &str| { let x = r.pointer(k).and_then(|x| x.as_str()).unwrap_or(""); if x.is_empty() { d.to_string() } else { x.to_string() } };
    let okd = |k: &str| r.pointer(k).and_then(|o| o.as_bool()).unwrap_or(false);
    if !okd("/ok") { return (e("/error", "That could not be applied"), true); }
    if let Some(m) = r.get("merge").filter(|m| !m.is_null()) {
        if !okd("/merge/ok") { return (e("/merge/error", "The merge failed"), true); }
        return (format!("Merged {} into {}", s(m, "merged"), s(m, "into")), false);
    }
    if r.get("running").is_some_and(truthy) { return ("Running. The output will go to their chat.".into(), false); }
    if r.get("service").is_some_and(|x| !x.is_null()) {
        if !okd("/service/ok") { return (format!("Approved, but it could not be registered: {}", e("/service/error", "unknown error")), true); }
        return ("Service registered".into(), false);
    }
    if r.get("forward").is_some_and(|x| !x.is_null()) {
        if !okd("/forward/ok") { return (format!("Approved, but the forward could not be created: {}", e("/forward/error", "unknown error")), true); }
        return (format!("Published {}", e("/forward/forward/url", "")), false);
    }
    if r.get("tunnel").is_some_and(|x| !x.is_null()) {
        if !okd("/tunnel/ok") { return (format!("Approved, but the tunnel could not be turned on: {}", e("/tunnel/error", "unknown error")), true); }
        return ((if okd("/tunnel/running") { "Tunnel starting" } else { "Tunnel on: it starts when the service runs" }).into(), false);
    }
    ((if approve { "Approved" } else { "Declined" }).into(), false)
}

/// What's new: the step shown at `at` of `n` (the last one is the recap).
pub fn wn_step(steps: &[Value], at: usize) -> Option<&Value> { steps.get(at) }

/// What's new: the dots, one per step and the recap: "on" (this one),
/// "done" (before it), "" (still to come).
pub fn wn_dots(at: usize, k: usize) -> Vec<&'static str> {
    (0..k).map(|i| if i == at { "on" } else if i < at { "done" } else { "" }).collect()
}

/// What's new: the address of a step's page on the server at `base` (its
/// `page`, a path the server gives; empty: none, an older server).
pub fn wn_page_url(base: &str, step: &Value) -> String {
    let p = s(step, "page");
    if !p.starts_with('/') || p.starts_with("//") { return String::new(); }
    format!("{}{}", base.trim_end_matches('/'), p)
}

// ─── State ───

struct Wn { version: String, steps: Vec<Value>, at: usize, all: bool, page: Option<WnPage> }

/// The live view of the visible step's page: its frames key, the step and
/// the address it was opened at.
struct WnPage { key: String, at: usize, url: String }

#[derive(Default)]
struct St {
    single: bool,
    dir: String,
    /// A project just added: opened when the server's state lists it.
    select: Option<String>,
    items: Vec<Value>,
    appr_open: bool,
    /// Add project's form is open.
    add_open: bool,
    wn: Option<Wn>,
    wn_tries: u32,
    /// The step the driver's `extras-wn-at` opens the tour at (taken as it opens).
    wn_first: usize,
    wn_gen: u32,
    /// The tour's view (drawn again when its page paints) and each page
    /// view's number (a fresh key per view: a closing one's late callbacks
    /// never reach the next).
    wn_view: Option<WeakEntity<WhatsNew>>,
    wn_seq: u64,
    wn_look: Option<(String, (bool, bool, bool, u64))>,
    /// Every page view the tour made (the driver's count of those still held).
    wn_keys: Vec<String>,
}

// The screen's state is the area's own entity (rule 1), made in init; what
// draws it (the approvals layer, the tour) observes it, notified once per
// change (`bump`). A Global holds only the handle, for handlers.
struct StH(Entity<St>);
impl Global for StH {}

fn state(cx: &App) -> Entity<St> { cx.global::<StH>().0.clone() }
/// Change the state (bookkeeping: no redraw; `bump` redraws).
fn with<R>(cx: &mut App, f: impl FnOnce(&mut St) -> R) -> R { state(cx).update(cx, |st, _| f(st)) }
/// Read the state.
fn rd<R>(cx: &App, f: impl FnOnce(&St) -> R) -> R { f(cx.global::<StH>().0.read(cx)) }

fn bump(cx: &mut App) { state(cx).update(cx, |_, cx| cx.notify()); }

/// The approvals panel's layer over the window (a cached view; empty while closed).
pub struct ApprLayer { _sub: Subscription }
impl Render for ApprLayer {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("approvals");
        div().children(approvals_panel(window, cx))
    }
}

pub fn init(cx: &mut App) {
    let sig = cx.new(|_| St::default());
    cx.set_global(StH(sig.clone()));
    let layer = cx.new(|cx| ApprLayer { _sub: cx.observe(&sig, |_, _, cx| cx.notify()) });
    crundi_shell::register_overlay(cx, layer.into());
    crundi_shell::register_top_item(cx, "approvals", &sig, |_, cx| approvals_button(cx));
}

// ─── Add project ───
//
// The web's showAddModal (src/webapp-html.js): the shared form (DS ›
// Question and form). One folder of projects: a name is enough. Projects
// anywhere: an alias and the folder, made if it is not there.

/// What is wrong with a single mode's name (the web's check), or None.
pub fn name_wrong(t: &str) -> Option<&'static str> {
    if t.contains('/') || t.contains('\\') { Some("Its name only, not a path") } else if alias_single(t).is_empty() { Some("A name needs a letter or a number") } else { None }
}

/// What is wrong with an alias (the web's check), or None.
pub fn alias_wrong(t: &str) -> Option<&'static str> { if alias_multi(t).is_empty() { Some("An alias needs a letter or a number") } else { None } }

fn load_config(cx: &mut App) {
    crundi_shell::call(cx, |api| api.get("/api/projects/config"), |r, cx| {
        if let Ok(v) = r { with(cx, |st| { st.single = s(&v, "mode") == "single"; st.dir = s(&v, "projectsDir"); }); }
    });
}

/// The sidebar's "+ Add project": the dialog.
pub fn open_add_project(window: &mut Window, cx: &mut App) { add_form(window, cx, None); }

/// The form; `kept` the multi mode's words again (the folder was not made).
fn add_form(window: &mut Window, cx: &mut App, kept: Option<(String, String, String)>) {
    let (single, dir) = with(cx, |st| (st.single, st.dir.clone()));
    let f = if single {
        let sep = if dir.contains('/') { "/" } else { "\\" };
        w::Form { title: "Add project".into(), ok: "Add".into(), fields: vec![
            w::FormField::new("name", "Name", "").placeholder("my-project").required().desc(format!("Its folder is made in {dir}{sep}")),
        ], ..Default::default() }
    } else {
        let (a, p, n) = kept.unwrap_or_default();
        let ph = if cfg!(windows) { "C:\\Projects\\my-project" } else { "/home/me/my-project" };
        w::Form { title: "Add project".into(), ok: "Add".into(), fields: vec![
            w::FormField::new("alias", "Alias", a).placeholder("my-project").required().mono().desc("Letters, numbers, _ and -"),
            w::FormField::new("path", "Folder", p).placeholder(ph).required().mono(),
            w::FormField::new("name", "Name", n).placeholder("My project").desc("What it is called on screen. Empty: the alias."),
        ], ..Default::default() }
    };
    with(cx, |st| st.add_open = true);
    bump(cx);
    w::form(window, cx, f, move |vals, reply, _, cx| {
        let v = |k: &str| vals.iter().find(|x| x.0 == k).map(|x| x.1.clone()).unwrap_or_default();
        if single {
            let raw = v("name").trim().to_string();
            if let Some(e) = name_wrong(&raw) { return reply.refused(e, Some("name"), cx); }
            let a = alias_single(&raw);
            return register(json!({ "alias": a, "name": raw, "create": true }), "Project created", Some(reply), cx);
        }
        let (raw_alias, path, dn) = (v("alias"), v("path").trim().to_string(), v("name").trim().to_string());
        if let Some(e) = alias_wrong(&raw_alias) { return reply.refused(e, Some("alias"), cx); }
        let a = alias_multi(&raw_alias);
        let name = if dn.is_empty() { a.clone() } else { dn.clone() };
        let p = path.clone();
        crundi_shell::call(cx, move |api| api.post("/api/projects/check-path", &json!({ "path": p })), move |r, cx| {
            // Unknown: the server says it when it adds it (the web's).
            let there = r.ok().and_then(|v| v.get("exists").and_then(|e| e.as_bool())).unwrap_or(true);
            if there { return register(json!({ "alias": a, "path": path, "name": name, "create": false }), "Project added", Some(reply), cx); }
            // "Make this folder?": the shared layer has one dialog at a time,
            // so the form makes way for the question and comes back, its
            // words kept, when the answer is Cancel.
            let (body, kept) = (json!({ "alias": a, "path": path, "name": name, "create": true }), (raw_alias.clone(), path.clone(), dn.clone()));
            with_window(cx, move |window, cx| {
                reply.done(window, cx);
                let q = w::Ask { title: "Make this folder?".into(), message: format!("{} is not there yet.", s(&body, "path")).into(), ok: "Make it".into(), ..Default::default() };
                let (body, kept) = (body.clone(), kept.clone());
                w::ask_confirm(window, cx, q, move |yes, window, cx| {
                    if yes { register(body.clone(), "Project added", None, cx); } else { add_form(window, cx, Some(kept.clone())); }
                });
            });
        });
    }, |_, _, cx| { with(cx, |st| st.add_open = false); bump(cx); });
}

/// Add it; the form (when still open) closes on success, or says the server's reason.
fn register(body: Value, done: &'static str, reply: Option<w::FormReply>, cx: &mut App) {
    let alias = s(&body, "alias");
    crundi_shell::call(cx, move |api| api.post("/api/projects", &body), move |r, cx| {
        let fail = |e: String, cx: &mut App| match reply { Some(rp) => rp.refused(e, None, cx), None => toast_error(cx, e) };
        match r {
            Ok(v) if v.get("ok").and_then(|o| o.as_bool()) == Some(true) => {
                if let Some(rp) = reply { with_window(cx, move |window, cx| rp.done(window, cx)); }
                toast(cx, done, w::Toast::Success);
                // The server's state event brings the new list; the project
                // opens then (and a moment later at the latest).
                with(cx, |st| st.select = Some(alias.clone()));
                cx.spawn(async move |cx: &mut AsyncApp| {
                    cx.background_executor().timer(Duration::from_millis(2500)).await;
                    let _ = cx.update(|cx| {
                        let still = with(cx, |st| if st.select.as_deref() == Some(alias.as_str()) { st.select.take() } else { None });
                        if let Some(a) = still { crate::compat::session::select_project(cx, &a); }
                    });
                }).detach();
            }
            Ok(v) => fail({ let e = s(&v, "error"); if e.is_empty() { "Failed".into() } else { e } }, cx),
            Err(e) => fail(e, cx),
        }
    });
}

fn load_approvals(cx: &mut App) {
    if crundi_shell::api(cx).is_none() { return; }
    crundi_shell::call(cx, |api| api.get("/api/approvals"), |r, cx| {
        if let Ok(v) = r { set_items(v.get("items").and_then(|i| i.as_array()).cloned().unwrap_or_default(), cx); }
    });
}

fn set_items(items: Vec<Value>, cx: &mut App) {
    with(cx, |st| { st.items = items; if st.items.is_empty() { st.appr_open = false; } });
    bump(cx);
}

fn item(id: &str, cx: &App) -> Option<Value> { rd(cx, |st| st.items.iter().find(|i| s(i, "id") == id).cloned()) }

fn appr_toggle(cx: &mut App) { with(cx, |st| st.appr_open = !st.appr_open && !st.items.is_empty()); bump(cx); }

fn show_tab(tab: &str, cx: &mut App) {
    crate::compat::show_tab(cx, tab);
}

fn appr_act(id: &str, act: &str, cx: &mut App) {
    let Some(it) = item(id, cx) else { return };
    match act {
        "dismiss" => dismiss(vec![json!({ "id": id, "source": s(&it, "source") })], cx),
        "yes" => decide(id, true, "once", cx),
        "yes-session" => decide(id, true, "session", cx),
        "yes-always" => decide(id, true, "always", cx),
        "no" => decide(id, false, "once", cx),
        "goto" => {
            with(cx, |st| st.appr_open = false);
            // The chat is usually in another project: open that first. The
            // live chat's own project wins over the one on the card.
            // A worktree's chat opens where it is listed (worktrees::chat_home): what is open when that shows it, else
            // its project, never the folder's @ alias read as a project (F34).
            let sid = s(&it, "sessionId");
            let (open, home) = (crundi_shell::project(cx), crundi_shell::home(cx));
            let live = crate::compat::session::get(cx).terminals.iter().find(|t| s(t, "id") == sid).cloned();
            let proj = match live {
                Some(t) => crundi_core::worktrees::chat_home(&t, &open, &home),
                None => { let p = s(&it, "project"); let p = p.split_once('@').map_or(p.as_str(), |(b, _)| b).to_string(); (!p.is_empty() && !p.eq_ignore_ascii_case(&open)).then_some(p) }
            };
            if let Some(proj) = proj { crate::compat::session::select_project(cx, &proj); }
            show_tab("workbench", cx);
        }
        "secrets" => { with(cx, |st| st.appr_open = false); show_tab("secrets", cx); }
        a if a.starts_with("kid:") || a.starts_with("cru:") => {
            let path = if a.starts_with("cru:") { "/api/voice/ask" } else { "/api/voice/kid/ask" };
            let choice = a[4..].to_string();
            let body = json!({ "id": id, "choice": if choice.is_empty() { "no".to_string() } else { choice } });
            crundi_shell::call(cx, move |api| api.post(path, &body), |r, cx| match r {
                Ok(v) if v.get("ok").and_then(|o| o.as_bool()) == Some(true) => {}
                Ok(v) => toast_error(cx, { let e = s(&v, "error"); if e.is_empty() { "That could not be applied".into() } else { e } }),
                Err(_) => toast_error(cx, "That could not be applied"),
            });
        }
        _ => {}
    }
    bump(cx);
}

fn appr_clear(window: &mut Window, cx: &mut App) {
    let items = with(cx, |st| st.items.clone());
    if items.is_empty() { return; }
    let all: Vec<Value> = items.iter().map(|i| json!({ "id": s(i, "id"), "source": s(i, "source") })).collect();
    let k = declines(&items);
    if k == 0 { return dismiss(all, cx); }
    let a = w::Ask {
        title: format!("Clear all {}?", all.len()).into(),
        message: format!("{k} of them will be declined. Chat cards are only hidden and stay answerable in their chats.").into(),
        ok: "Clear all".into(), danger: true, ..Default::default()
    };
    w::ask_confirm(window, cx, a, move |yes, _, cx| if yes { dismiss(all.clone(), cx); });
}

fn dismiss(list: Vec<Value>, cx: &mut App) {
    if list.is_empty() { return; }
    // Out at once; the server's broadcast confirms it.
    let ids: Vec<String> = list.iter().map(|x| s(x, "id")).collect();
    let left: Vec<Value> = with(cx, |st| st.items.iter().filter(|i| !ids.contains(&s(i, "id"))).cloned().collect());
    set_items(left, cx);
    crundi_shell::call(cx, move |api| api.post("/api/approvals", &json!({ "action": "dismiss", "items": list })), |r, cx| match r {
        Ok(v) if v.get("ok").and_then(|o| o.as_bool()) == Some(true) => {}
        Ok(v) => toast_error(cx, { let e = s(&v, "error"); if e.is_empty() { "Could not dismiss that".into() } else { e } }),
        Err(_) => toast_error(cx, "Could not dismiss that"),
    });
}

fn decide(id: &str, approve: bool, scope: &str, cx: &mut App) {
    // A homepool request is decided by its source (the web's decideApproval).
    if item(id, cx).is_some_and(|i| s(&i, "source") == "homepool") {
        let body = json!({ "id": id, "approve": approve, "source": "homepool" });
        return crundi_shell::call(cx, move |api| api.post("/api/approvals", &body), move |r, cx| match r {
            Ok(v) if v.get("ok").and_then(|o| o.as_bool()) == Some(true) => toast(cx, if approve { "Homepool access approved" } else { "Homepool request refused" }, w::Toast::Success),
            Ok(v) => toast_error(cx, { let e = s(&v, "error"); if e.is_empty() { "That could not be applied".into() } else { e } }),
            Err(_) => toast_error(cx, "That could not be applied"),
        });
    }
    let body = json!({ "id": id, "approve": approve, "scope": scope });
    crundi_shell::call(cx, move |api| api.post("/api/approvals", &body), move |r, cx| match r {
        Ok(v) => { let (m, bad) = decided(&v, approve); if bad { toast_error(cx, m); } else { toast(cx, m, w::Toast::Success); } }
        Err(_) => toast_error(cx, "That could not be applied"),
    });
}

/// The top bar's button (#approvals-btn, `ds-ib--count` in `warn`): None
/// at zero (a permanent grey icon teaches you to stop looking at it); the
/// shield and the count otherwise. A click toggles the panel.
pub fn approvals_button(cx: &App) -> Option<AnyElement> {
    let (k, open) = rd(cx, |st| (st.items.len(), st.appr_open));
    if k == 0 { return None; }
    let tip = format!("{k} waiting on you");
    // Where it is, for the panel under it (the web's getBoundingClientRect).
    let at = canvas(|b, _, _| APPR_AT.with(|a| a.set(Some(b))), |_, _, _, _| {}).absolute().top_0().left_0().size_full();
    Some(div().relative().flex_none()
        .child(w::icon_count_toned("approvals-btn", IconName::Shield, k, tip, open, Some(T::warn())).on_click(|_, _, cx| appr_toggle(cx)))
        .child(at).into_any_element())
}

thread_local! {
    /// The button's place where it was last drawn.
    static APPR_AT: std::cell::Cell<Option<Bounds<Pixels>>> = const { std::cell::Cell::new(None) };
}

/// The panel of things waiting on you (.shl-appr-panel): a dialog under its
/// button, over the window; None while closed. Its rows: where it comes from
/// in a word, the request, the project, the detail (a command in mono), then
/// small buttons, the first yes primary.
pub fn approvals_panel(window: &mut Window, cx: &mut App) -> Option<AnyElement> {
    let (open, items) = rd(cx, |st| (st.appr_open, st.items.clone()));
    if !open { return None; }
    let vp = window.viewport_size();
    let pw = T::EXTRAS_APPR_W.min(vp.width - T::S_4);
    let mut col = div().id("appr-list").flex().flex_col().p(T::S_2).max_h(vp.height * T::EXTRAS_APPR_MAX_SHARE).overflow_y_scroll();
    if items.is_empty() {
        col = col.child(w::empty_state("Nothing is waiting").icon(crundi_theme::Ico::Shield));
    } else {
        col = col.child(div().flex().items_center().justify_between().gap(T::S_2).px(T::S_1).pb(T::S_2).border_b_1().border_color(T::line())
            .child(div().text_size(T::TX_META).text_color(T::t3()).child(format!("{} waiting", items.len())))
            .child(w::small_button("appr-clear", "Clear all", None, w::Kind::Ghost).tooltip("Dismiss everything in this list").on_click(|_, window, cx| appr_clear(window, cx))));
    }
    let n = items.len();
    for (i, it) in items.iter().enumerate() {
        let project = s(it, "project");
        let detail: String = s(it, "detail").chars().take(1200).collect();
        let code = detail_is_code(it);
        let mut acts = div().flex().flex_wrap().gap(px(6.));
        for (j, (aid, label, kind, tip)) in acts_of(it).into_iter().enumerate() {
            let id = s(it, "id");
            // The first answer primary when it is a yes (the web's).
            let k = match kind { "yes" if j == 0 => w::Kind::Primary, "dismiss" => w::Kind::Ghost, _ => w::Kind::Default };
            let b = w::small_button(("appr-act", i * 16 + j), label, None, k);
            let b = if tip.is_empty() { b } else { b.tooltip(tip) };
            acts = acts.child(b.on_click(move |_, _, cx| appr_act(&id, &aid, cx)));
        }
        let meta = |t: String| div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(t);
        col = col.child(div().flex().flex_col().gap(px(6.)).px(T::S_1).py(T::S_3).when(i + 1 < n, |d| d.border_b_1().border_color(T::line()))
            .child(div().flex().items_center().gap(T::S_2).min_w_0()
                .child(meta(source_word(&s(it, "source"))).flex_none())
                .child(div().flex_1().min_w_0().text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1()).child(title_of(it))))
            .when(!project.is_empty(), |d| d.child(meta(project)))
            .when(!detail.is_empty(), |d| d.child(div().id(("appr-detail", i)).max_h(T::EXTRAS_APPR_DETAIL_H).overflow_y_scroll().px(T::S_2).py(px(6.)).rounded(T::R_CTL).bg(T::bg1())
                .when(code, |d| d.font_family(T::MONO_DS)).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t2()).child(detail)))
            .child(acts));
    }
    // Under its button: 4 below it, its right edge at the button's, 8 from the window's at least (shlApprOpen).
    let (top, right) = match APPR_AT.with(|a| a.get()) {
        Some(b) => (b.bottom() + T::S_1, (vp.width - b.right()).max(T::S_2)),
        None => (T::TOPBAR_H - T::S_1, T::S_2),
    };
    let panel = div().id("appr-panel").occlude().absolute().top(top).right(right).w(pw)
        .rounded(T::R_PANEL).border_1().border_color(T::line_2()).bg(T::bg2()).shadow(T::shadow_float()).overflow_hidden()
        .child(col);
    Some(deferred(anchored().position(point(px(0.), px(0.))).child(div().w(vp.width).h(vp.height).child(panel))).with_priority(2).into_any_element())
}

// ─── What's new ───

pub struct WhatsNew { focus: FocusHandle, _sub: Subscription }

fn schedule_whatsnew(cx: &mut App) {
    let g = with(cx, |st| { st.wn_tries = 0; st.wn_gen += 1; st.wn_gen });
    later(cx, 1600, move |cx| maybe_show(g, cx));
}

fn later(cx: &mut App, ms: u64, f: impl FnOnce(&mut App) + 'static) {
    cx.spawn(async move |cx: &mut AsyncApp| {
        cx.background_executor().timer(Duration::from_millis(ms)).await;
        let _ = cx.update(f);
    }).detach();
}

/// Not on top of a dialog: a modal, the shared dialog, an ask.
fn maybe_show(g: u32, cx: &mut App) {
    if with(cx, |st| st.wn_gen != g || st.wn.is_some()) || crundi_shell::api(cx).is_none() { return; }
    with_window(cx, move |window, cx| {
        let busy = w::dialog_open(window, cx) || !w::ask_props(cx).is_null() || with(cx, |st| st.add_open);
        if busy {
            if with(cx, |st| { st.wn_tries += 1; st.wn_tries < 20 }) { later(cx, 1500, move |cx| maybe_show(g, cx)); }
            return;
        }
        open_whatsnew(false, cx);
    });
}

/// Open What's new: `all` is Settings' button (the latest edition again,
/// never marked seen); otherwise what this install has not been shown.
pub fn open_whatsnew(all: bool, cx: &mut App) {
    let path = if all { "/api/whatsnew?all=1" } else { "/api/whatsnew" };
    crundi_shell::call(cx, move |api| api.get(path), move |r, cx| {
        let Ok(v) = r else { return };
        let steps = v.get("steps").and_then(|x| x.as_array()).cloned().unwrap_or_default();
        if v.get("ok").and_then(|o| o.as_bool()) != Some(true) || steps.is_empty() {
            if all { toast(cx, "Nothing new to show for this version.", w::Toast::Info); }
            return;
        }
        with_window(cx, move |window, cx| {
            wn_page_close(cx);
            let sig = state(cx);
            let view = cx.new(|cx| WhatsNew { focus: cx.focus_handle(), _sub: cx.observe(&sig, |_, _, cx| cx.notify()) });
            let fh = view.read(cx).focus.clone();
            let weak = view.downgrade();
            with(cx, |st| { let at = std::mem::take(&mut st.wn_first).min(steps.len()); st.wn = Some(Wn { version: s(&v, "version"), steps, at, all, page: None }); st.wn_view = Some(weak); });
            // A full-window view: drawn by the modal host (its own card is
            // hidden under it), so it covers every tab and takes the keys.
            w::modal(window, cx, T::ASK_W, view.into(), |_, cx| { wn_finish(cx); });
            window.focus(&fh, cx);
        });
    });
}

fn wn_go(i: i64, cx: &mut App) {
    with(cx, |st| if let Some(wn) = &mut st.wn { let k = wn.steps.len() as i64 + 1; wn.at = i.clamp(0, k - 1) as usize; });
    // Another step: its page swaps in as the frame draws (wn_page_seen).
    let stale = with(cx, |st| st.wn.as_ref().is_some_and(|wn| wn.page.as_ref().is_some_and(|p| p.at != wn.at)));
    if stale { wn_page_close(cx); }
    bump(cx);
}

/// Release the page's view (another step, the recap, the tour closed).
fn wn_page_close(cx: &mut App) {
    let key = with(cx, |st| st.wn.as_mut().and_then(|wn| wn.page.take()).map(|p| p.key));
    if let (Some(k), Some(h)) = (key, crate::web::host(cx)) { h.frame_close(&k); }
}

/// The frame's stage reports where it is as it is drawn: the visible step's
/// page gets a view that size (made, swapped or resized).
fn wn_page_seen(b: Bounds<Pixels>, scale: f32, cx: &mut App) {
    let Some(web) = crate::web::host(cx).filter(|h| h.started()) else { return };
    let Some(base) = crundi_shell::api(cx).map(|a| a.base().to_string()) else { return };
    let Some((at, url, held)) = with(cx, |st| st.wn.as_ref().map(|wn| {
        let url = wn.steps.get(wn.at).map(|x| wn_page_url(&base, x)).unwrap_or_default();
        (wn.at, url, wn.page.as_ref().map(|p| (p.key.clone(), p.at, p.url.clone())))
    })) else { return };
    let (w, h) = (f32::from(b.size.width), f32::from(b.size.height));
    match held {
        Some((key, a, u)) if a == at && u == url => { web.frame_resize(&key, w, h, scale); return; }
        Some(_) => wn_page_close(cx),
        None => {}
    }
    if url.is_empty() || w < 1.0 || h < 1.0 { return; }
    let key = with(cx, |st| { st.wn_seq += 1; format!("whatsnew-{}", st.wn_seq) });
    if !web.frame_open(&key, &url, w, h, scale) { return; }
    with(cx, |st| {
        st.wn_keys.retain(|k| web.frame_exists(k));
        st.wn_keys.push(key.clone());
        if let Some(wn) = &mut st.wn { wn.page = Some(WnPage { key, at, url }); }
    });
}

/// The desktop's pump (each wake): the tour draws again when its page's
/// state moved (its first paint, a load, a failure, a crash). Its later
/// frames notify it by themselves (the page's texture knows the view that
/// draws it), so nothing ticks while the page is still.
pub fn pump(cx: &mut App) {
    let Some(key) = rd(cx, |st| st.wn.as_ref().and_then(|wn| wn.page.as_ref()).map(|p| p.key.clone())) else { return };
    let Some(web) = crate::web::host(cx) else { return };
    let look = (web.frame_painted(&key), web.frame_failed(&key), web.frame_crashed(&key), web.frame_loads(&key));
    let moved = with(cx, |st| { let now = Some((key, look)); if st.wn_look == now { false } else { st.wn_look = now; true } });
    if !moved { return; }
    if let Some(v) = rd(cx, |st| st.wn_view.clone()).and_then(|v| v.upgrade()) { v.update(cx, |_, cx| cx.notify()); }
}

/// Closed (Skip, Esc, Done): marked seen unless opened from Settings. True when it was open.
fn wn_finish(cx: &mut App) -> bool {
    wn_page_close(cx);
    let Some(wn) = with(cx, |st| { st.wn_view = None; st.wn.take() }) else { return false };
    if !wn.all { crundi_shell::call(cx, |api| api.post("/api/whatsnew/seen", &json!({})), |_, _| {}); }
    bump(cx);
    true
}

fn wn_close(window: &mut Window, cx: &mut App) {
    if wn_finish(cx) && w::modal_open(cx) { w::close_dialog(window, cx); }
}

fn wn_key(e: &KeyDownEvent, window: &mut Window, cx: &mut App) {
    let (at, last) = with(cx, |st| st.wn.as_ref().map(|wn| (wn.at as i64, wn.at == wn.steps.len())).unwrap_or((0, false)));
    match e.keystroke.key.as_str() {
        // Esc skips it (the web's close('skip'); the modal layer leaves Esc
        // to its dialogs).
        "escape" => wn_close(window, cx),
        "right" | "enter" | "pagedown" => { if last { wn_close(window, cx); } else { wn_go(at + 1, cx); } }
        "left" | "pageup" => wn_go(at - 1, cx),
        _ => {}
    }
    cx.stop_propagation();
}

/// How the tour is laid out (whatsnew.css): wide, the words at the left and
/// the art at the right; narrow (under 820), the art over the words and the
/// buttons at the foot; short (520 high at most, 600 wide at least), side by
/// side again but tight.
#[derive(Clone, Copy, PartialEq)]
enum WnFit { Wide, Narrow, Short }

impl Render for WhatsNew {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("whatsnew");
        let Some((version, steps, at, page)) = rd(cx, |st| st.wn.as_ref().map(|wn| (wn.version.clone(), wn.steps.clone(), wn.at, wn.page.as_ref().filter(|p| p.at == wn.at).map(|p| p.key.clone())))) else { return div().into_any_element() };
        let k = steps.len() + 1;
        let last = at == k - 1;
        let step = wn_step(&steps, at).cloned().unwrap_or(Value::Null);
        let vp = window.viewport_size();
        let fit = if vp.height <= T::EXTRAS_WN_SHORT && vp.width >= T::EXTRAS_WN_SHORT_MIN_W { WnFit::Short } else if vp.width <= T::EXTRAS_WN_NARROW { WnFit::Narrow } else { WnFit::Wide };
        let tag = s(&step, "tag");
        // The words (.wn-copy): the eyebrow (the tag, "new in" its version), the title, the body, the keys.
        let (title_sz, title_mb, body_sz, body_mb, krow_sz, key_w, keys_gap) = match fit {
            WnFit::Wide => (T::EXTRAS_WN_TITLE, T::S_3, T::EXTRAS_WN_BODY, T::S_5, T::EXTRAS_WN_EYEBROW, T::EXTRAS_WN_KEY_W, T::S_2),
            WnFit::Narrow => (T::EXTRAS_WN_TITLE_NARROW, T::S_2, T::EXTRAS_WN_BODY, T::S_4, T::TX_TITLE, T::EXTRAS_WN_KEY_W_NARROW, T::S_2),
            WnFit::Short => (T::EXTRAS_WN_TITLE_SHORT, T::S_1, T::EXTRAS_WN_EYEBROW, T::S_2, T::EXTRAS_WN_EYEBROW, T::EXTRAS_WN_KEY_W, T::S_1),
        };
        let mut words = div().flex().flex_col().min_w_0()
            .child(div().flex().flex_wrap().items_baseline().gap(T::S_2).mb(T::S_2).text_size(T::EXTRAS_WN_EYEBROW).line_height(relative(T::EXTRAS_WN_LH)).text_color(T::t2())
                .child(if last { "That is everything".to_string() } else if tag.is_empty() { "New".to_string() } else { tag.clone() })
                .when(!last && !s(&step, "version").is_empty(), |d| d.child(div().text_color(T::t3()).child(format!("new in {}", s(&step, "version"))))))
            .child(div().mb(title_mb).text_size(title_sz).line_height(relative(T::EXTRAS_WN_TITLE_LH)).font_weight(T::W_600).text_color(T::t1())
                .child(if last { "You are up to date".to_string() } else { s(&step, "title") }))
            .child(div().max_w(T::EXTRAS_WN_BODY_MAX).mb(body_mb).text_size(body_sz).line_height(relative(T::EXTRAS_WN_BODY_LH)).text_color(T::t2())
                .child(if last { "This shows once after each update. You can open it again any time from Settings, under What's new.".to_string() } else { s(&step, "body") }));
        let key_rows = if last { vec![] } else { step.get("keys").and_then(|x| x.as_array()).cloned().unwrap_or_default() };
        if !key_rows.is_empty() {
            let mut keys = div().flex().flex_col().gap(keys_gap);
            for kr in key_rows {
                let mut caps = div().flex().flex_none().flex_wrap().gap(T::S_1).w(key_w);
                for kk in kr.get("keys").and_then(|x| x.as_array()).cloned().unwrap_or_default() { caps = caps.child(w::kbd(kk.as_str().unwrap_or("").to_string())); }
                keys = keys.child(div().flex().items_baseline().gap(T::S_3).text_size(krow_sz).line_height(relative(T::EXTRAS_WN_LH)).text_color(T::t2())
                    .child(caps).child(div().flex_1().min_w_0().child(s(&kr, "text"))));
            }
            words = words.child(keys);
        }
        // The art (.wn-art): the frame, its bar, then the step's page live (or the recap).
        let copy_w = match fit { WnFit::Wide => T::EXTRAS_WN_COPY_MIN.max(vp.width * T::EXTRAS_WN_COPY_SHARE), WnFit::Short => vp.width * T::EXTRAS_WN_SHORT_SHARE, WnFit::Narrow => vp.width };
        let (art_w, art_h) = match fit {
            WnFit::Wide => (vp.width - copy_w - T::S_2 - T::EXTRAS_WN_OUT, vp.height - T::EXTRAS_WN_TOP - T::EXTRAS_WN_BOTTOM),
            WnFit::Short => (vp.width - copy_w - T::S_2 - T::S_4, vp.height - T::EXTRAS_WN_SHORT_TOP - T::EXTRAS_WN_SHORT_ART_BOTTOM),
            WnFit::Narrow => (vp.width - T::S_4 * 2., (vp.height * T::EXTRAS_WN_NARROW_ART).floor() - T::S_4 - T::EXTRAS_WN_FBAR_H - T::S_1),
        };
        let stage_ratio = T::EXTRAS_WN_STAGE_H / T::EXTRAS_WN_STAGE_W;
        let (frame_w, frame_h) = match fit {
            // As wide as there is room for, up to 760; as tall as its stage (640 by 400), up to the room.
            WnFit::Wide | WnFit::Short => {
                let fw = if fit == WnFit::Wide { T::EXTRAS_WN_FRAME_MAX.min(art_w) } else { art_w };
                (fw, (T::EXTRAS_WN_FBAR_H + T::S_05 + (fw - T::S_05) * stage_ratio).min(art_h))
            }
            // As tall as its room, 640 by 440 at most as wide.
            WnFit::Narrow => (art_w.min(art_h * (T::EXTRAS_WN_STAGE_W / T::EXTRAS_WN_NARROW_STAGE_H)), art_h),
        };
        let stage: AnyElement = if !last {
            // The step's page, live: its view's picture once it has painted;
            // until then a quiet spinner; the step's title when it can't load
            // (no CEF, no page from an older server, a failed load).
            let web = crate::web::host(cx).filter(|h| h.started());
            let report = canvas(|b, window, cx| wn_page_seen(b, window.scale_factor(), cx), |_, _, _, _| {}).absolute().inset_0().size_full();
            let no_page = web.is_none() || s(&step, "page").is_empty();
            let failed = no_page || page.as_ref().is_some_and(|k| web.as_ref().is_some_and(|h| h.frame_failed(k)));
            let picture = page.as_ref().filter(|k| !failed && web.as_ref().is_some_and(|h| h.frame_painted(k))).and_then(|k| web.as_ref().and_then(|h| h.frame_texture(k, window)));
            let crashed = page.as_ref().is_some_and(|k| web.as_ref().is_some_and(|h| h.frame_crashed(k)));
            let inner: AnyElement = if let (Some(k), Some(h)) = (page.as_ref().filter(|_| crashed), web.as_ref()) {
                h.crash_overlay(k)
            } else if failed {
                w::empty(s(&step, "title")).size_full().into_any_element()
            } else if let Some(t) = picture {
                gpui::page_picture(Some(t)).absolute().inset_0().size_full().into_any_element()
            } else {
                div().size_full().flex().items_center().justify_center().child(w::spinner(T::SPIN)).into_any_element()
            };
            div().id("wn-stage").relative().flex_1().min_w_0().min_h_0().overflow_hidden()
                .child(report)
                .child(inner)
                .into_any_element()
        } else {
            // The recap (.wn-recap): a row a step, a check, its title and tag, a hairline between.
            let mut rc = div().id("wn-recap").flex().flex_col().flex_1().min_h_0().overflow_y_scroll();
            for (i, st) in steps.iter().enumerate() {
                rc = rc.child(div().id(("wn-recap-item", i)).flex().flex_none().items_center().gap(T::S_3).min_h(T::H_ROW).px(T::S_4).py(T::S_2)
                    .when(i > 0, |d| d.border_t_1().border_color(T::line()))
                    .cursor_pointer().hover(|d| d.bg(T::bg2()))
                    .child(div().text_color(T::ok()).child(w::icon(IconName::Check, T::IC)))
                    .child(div().flex().flex_col().min_w_0()
                        .child(div().text_size(T::EXTRAS_WN_EYEBROW).line_height(relative(T::EXTRAS_WN_LH)).font_weight(T::W_500).text_color(T::t1()).child(s(st, "title")))
                        .child(div().text_size(T::TX_META).line_height(relative(T::EXTRAS_WN_LH)).text_color(T::t2()).child(s(st, "tag"))))
                    .on_click(move |_, _, cx| wn_go(i as i64, cx)));
            }
            rc.into_any_element()
        };
        let art_title = if last { "In this update".to_string() } else { Some(s(&step, "artTitle")).filter(|t| !t.is_empty()).unwrap_or_else(|| if tag.is_empty() { "New".to_string() } else { tag.clone() }) };
        let frame = div().flex().flex_col().flex_none().w(frame_w).h(frame_h).overflow_hidden().rounded(T::R_PANEL).border_1().border_color(T::line_2()).bg(T::bg1())
            .child(div().flex().flex_none().items_center().h(T::EXTRAS_WN_FBAR_H).px(T::S_4).border_b_1().border_color(T::line())
                .child(div().flex_1().min_w_0().truncate().text_size(T::EXTRAS_WN_EYEBROW).font_weight(T::W_500).text_color(T::t1()).child(art_title)))
            .child(stage);
        // The top (.wn-top): the brand, the version, Skip (hidden on the recap).
        let side = if fit == WnFit::Wide { T::S_6 } else { T::S_4 };
        let top = div().absolute().top_0().left_0().right_0().flex().items_center().gap(T::S_2).pt(T::S_4).px(side)
            .child(w::brand_mark(T::BRAND_HEAD))
            .when(!version.is_empty(), |d| d.child(w::tag(version.clone(), "")))
            .child(div().flex_1())
            .child(div().mr(-T::EXTRAS_WN_SKIP_PULL).when(last, |d| d.invisible())
                .child(w::small_button("wn-skip", "Skip", None, w::Kind::Ghost).on_click(|_, window, cx| wn_close(window, cx))));
        // The foot (.wn-foot): the dots, the count, the hint, Back (not on the first), Next or Done.
        let mut dots = div().flex().flex_wrap().items_center().gap(T::EXTRAS_WN_DOT);
        for (i, d) in wn_dots(at, k).into_iter().enumerate() {
            let c = match d { "on" => T::t1(), "done" => T::t3(), _ => T::bg3() };
            dots = dots.child(div().id(("wn-dot", i)).h(T::EXTRAS_WN_DOT).w(if d == "on" { T::EXTRAS_WN_DOT_ON } else { T::EXTRAS_WN_DOT }).rounded(T::EXTRAS_WN_DOT / 2.).bg(c).cursor_pointer()
                .on_click(move |_, _, cx| wn_go(i as i64, cx)));
        }
        let at_i = at as i64;
        let (btn_h, btn_tx) = match fit { WnFit::Wide => (T::H_FIELD, None), WnFit::Narrow => (T::EXTRAS_WN_BTN_NARROW, Some(T::TX_BAR)), WnFit::Short => (T::EXTRAS_WN_BTN_SHORT, Some(T::EXTRAS_WN_EYEBROW)) };
        let back = (at > 0).then(|| w::label_icon_button("wn-back", "Back", IconName::ChevronLeft, false, w::Look::Quiet, false).h(btn_h).px(T::S_4)
            .when_some(btn_tx, |b, t| b.text_size(t)).on_click(move |_, _, cx| wn_go(at_i - 1, cx)));
        let next = w::label_icon_button("wn-next", if last { "Done" } else { "Next" }, if last { IconName::Check } else { IconName::ChevronRight }, !last, w::Look::Primary, false).h(btn_h).px(T::S_4)
            .when_some(btn_tx, |b, t| b.text_size(t))
            .on_click(move |_, window, cx| if last { wn_close(window, cx) } else { wn_go(at_i + 1, cx) });
        let count = div().font_family(T::MONO_DS).text_size(T::TX_META).line_height(relative(T::EXTRAS_WN_LH)).text_color(T::t3()).child(format!("{} / {}", at + 1, k));
        let hint = div().text_size(T::TX_META).line_height(relative(T::EXTRAS_WN_LH)).text_color(T::t3()).child("Arrow keys, or swipe");
        let foot = div().absolute().left_0().right_0().bottom_0().flex().items_center().bg(T::bg0());
        let foot = match fit {
            WnFit::Wide => foot.gap(T::S_4).pt(T::S_4).pb(T::S_6).pl(T::EXTRAS_WN_IN).pr(T::EXTRAS_WN_OUT)
                .child(dots).child(count).child(div().flex_1()).child(hint)
                .when_some(back, |d, b| d.child(div().mr(-T::S_2).child(b))).child(next),
            // The dots on a row of their own, centred; Back and a wide Next under them.
            WnFit::Narrow => foot.flex_wrap().gap_x(T::S_2).gap_y(T::S_3).pt(T::S_3).pb(T::S_4).px(T::S_4)
                .child(div().w_full().flex().justify_center().child(dots))
                .when_some(back, |d, b| d.child(b)).child(div().flex_1().flex().child(next.w_full())),
            WnFit::Short => foot.gap(T::S_4).pt(T::S_2).pb(T::EXTRAS_WN_SHORT_FOOT).pl(T::S_6).pr(T::S_4)
                .child(dots).child(count).child(div().flex_1()).child(hint)
                .when_some(back, |d, b| d.child(div().mr(-T::S_2).child(b))).child(next),
        };
        // The words and the art, as the window's shape has them.
        let body = match fit {
            WnFit::Wide => div().flex().size_full()
                .child(div().flex().flex_col().justify_center().flex_none().w(copy_w).min_h_0().pt(T::EXTRAS_WN_TOP).pb(T::EXTRAS_WN_BOTTOM).pl(T::EXTRAS_WN_IN).pr(T::EXTRAS_WN_GAP).child(words))
                .child(div().flex().flex_1().min_w_0().items_center().justify_center().pt(T::EXTRAS_WN_TOP).pb(T::EXTRAS_WN_BOTTOM).pl(T::S_2).pr(T::EXTRAS_WN_OUT).child(frame)),
            WnFit::Short => div().flex().size_full()
                .child(div().id("wn-copy").flex().flex_col().flex_none().w(copy_w).min_h_0().overflow_y_scroll().pt(T::EXTRAS_WN_SHORT_TOP).pb(T::EXTRAS_WN_SHORT_BOTTOM).pl(T::S_6).pr(T::S_4).child(words))
                .child(div().flex().flex_1().min_w_0().items_center().justify_center().pt(T::EXTRAS_WN_SHORT_TOP).pb(T::EXTRAS_WN_SHORT_ART_BOTTOM).pl(T::S_2).pr(T::S_4).child(frame)),
            WnFit::Narrow => div().flex().flex_col().size_full()
                .child(div().flex().flex_none().h((vp.height * T::EXTRAS_WN_NARROW_ART).floor()).items_center().justify_center().pt(T::S_4 + T::EXTRAS_WN_FBAR_H).pb(T::S_1).px(T::S_4).child(frame))
                .child(div().id("wn-copy").flex().flex_col().flex_1().min_h_0().overflow_y_scroll().pt(T::S_4).pb(T::EXTRAS_WN_NARROW_BOTTOM).px(T::S_5).child(words)),
        };
        let full = div().id("whatsnew").occlude().track_focus(&self.focus).on_key_down(wn_key)
            .relative().w(vp.width).h(vp.height).bg(T::bg0()).text_color(T::t1()).font(crundi_theme::ui_font())
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .child(body)
            .child(top)
            .child(foot);
        div().child(deferred(anchored().position(point(px(0.), px(0.))).child(full)).with_priority(2)).into_any_element()
    }
}

// ─── The spine (lib.rs) ───

/// Not a tab: Add project, the approvals and What's new are dialogs.
pub fn view(_tab: &str, _window: &mut Window, _cx: &mut App) -> Option<AnyView> { None }

pub fn on_event(e: &AreaEvent, cx: &mut App) {
    match e {
        AreaEvent::Server("approvals", v) => set_items(v.get("items").and_then(|i| i.as_array()).cloned().unwrap_or_default(), cx),
        AreaEvent::Connected(true) => load_approvals(cx),
        AreaEvent::State(v) => {
            if let Some(alias) = with(cx, |st| st.select.clone()) {
                let listed = v.get("projects").and_then(|p| p.as_array()).is_some_and(|p| p.iter().any(|x| s(x, "alias") == alias));
                if listed { with(cx, |st| st.select = None); cx.defer(move |cx| crate::compat::session::select_project(cx, &alias)); }
            }
        }
        _ => {}
    }
}

pub fn on_project(_alias: &str, _cx: &mut App) {}

pub fn on_signed_in(cx: &mut App) {
    load_config(cx);
    load_approvals(cx);
    // What's new, 1.6 s after the app comes up. Not under the test driver
    // (it would cover every area's tests): the driver opens it on purpose.
    let driven = std::env::var("CRUNDI_TEST_PORT").is_ok_and(|p| !p.is_empty()) && std::env::var("CRUNDI_WHATSNEW").is_err();
    if !driven { schedule_whatsnew(cx); }
}

pub fn on_signed_out(cx: &mut App) {
    wn_page_close(cx);
    with(cx, |st| { st.wn_view = None; st.items.clear(); st.select = None; st.wn_gen += 1; st.appr_open = false; st.add_open = false; st.wn = None; });
    with_window(cx, |window, cx| if w::modal_open(cx) { w::close_dialog(window, cx); });
    bump(cx);
}

pub fn on_tab(_tab: &str, _cx: &mut App) {}

/// A driver action (Some(answer) for a name it knows).
pub fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    match name {
        "extras-add-open" => open_add_project(window, cx),
        "extras-appr-toggle" => appr_toggle(cx),
        "extras-appr-act" => {
            // By id, or by the item's title.
            let id = with(cx, |st| st.items.iter().find(|i| s(i, "id") == a(0) || s(i, "title") == a(0)).map(|i| s(i, "id"))).unwrap_or_default();
            appr_act(&id, &a(1), cx);
        }
        "extras-appr-clear" => appr_clear(window, cx),
        "extras-wn-open" => open_whatsnew(a(0) == "true", cx),
        "extras-wn-auto" => { let g = with(cx, |st| { st.wn_tries = 0; st.wn_gen += 1; st.wn_gen }); maybe_show(g, cx); }
        "extras-wn-go" => wn_go(a(0).parse().unwrap_or(0), cx),
        // The tour at step n (0 the first; past the steps, the recap): the
        // one open goes there, else it opens there (every step, as Settings' "What's new").
        "extras-wn-at" => {
            let n: usize = a(0).parse().unwrap_or(0);
            if with(cx, |st| st.wn.is_some()) { wn_go(n as i64, cx); } else { with(cx, |st| st.wn_first = n); open_whatsnew(true, cx); }
        }
        "extras-wn-close" => wn_close(window, cx),
        // The visible step's page path replaced (the fallback's check: a page that isn't there).
        "extras-wn-page" => {
            with(cx, |st| if let Some(wn) = &mut st.wn { let at = wn.at; if let Some(x) = wn.steps.get_mut(at) { x["page"] = json!(a(0)); } });
            bump(cx);
        }
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

/// The driver's view of this screen (the Slint client's names).
pub fn props(_window: &mut Window, cx: &mut App) -> Value {
    let (add_open, single, items, appr_open, select) = rd(cx, |st| (st.add_open, st.single, st.items.clone(), st.appr_open, st.select.clone()));
    let wn = rd(cx, |st| st.wn.as_ref().map(|wn| {
        let k = wn.steps.len() + 1;
        let step = wn.steps.get(wn.at);
        // The visible step's page view: the address the step names, the
        // view's (opened at), whether it painted or failed, its title.
        let page = wn.page.as_ref().filter(|p| p.at == wn.at).map(|p| {
            let h = crate::web::host(cx);
            let f = |g: &dyn Fn(&dyn crate::web::Host) -> Value| h.as_deref().map(g).unwrap_or(Value::Null);
            json!({ "key": p.key, "url": f(&|h| json!(h.frame_url(&p.key))), "painted": f(&|h| json!(h.frame_painted(&p.key))), "failed": f(&|h| json!(h.frame_failed(&p.key))),
                "title": f(&|h| json!(h.frame_title(&p.key))), "loads": f(&|h| json!(h.frame_loads(&p.key))) })
        });
        json!({ "version": wn.version, "at": wn.at, "n": k, "last": wn.at == k - 1,
            "title": step.map(|x| s(x, "title")).unwrap_or_else(|| "You are up to date".into()), "tag": step.map(|x| s(x, "tag")).unwrap_or_default(), "all": wn.all,
            "pagePath": step.map(|x| s(x, "page")).unwrap_or_default(), "dots": wn_dots(wn.at, k), "page": page.unwrap_or(Value::Null) })
    }));
    // The tour's page views still held (none once it closed).
    let host = crate::web::host(cx);
    let wn_views = with(cx, |st| st.wn_keys.iter().filter(|k| host.as_ref().is_some_and(|h| h.frame_exists(k))).count());
    // The form's words are the shared dialog's ("dialog" in the state).
    let add_v = add_open.then(|| json!({ "single": single }));
    json!({
        "modal": add_open || wn.is_some(),
        "add": add_v.unwrap_or(Value::Null),
        "appr": { "open": appr_open, "count": items.len(), "items": items.iter().map(|i| json!({
            "id": s(i, "id"), "source": s(i, "source"), "title": title_of(i), "project": s(i, "project"), "detail": s(i, "detail").chars().take(1200).collect::<String>(),
            "acts": acts_of(i).into_iter().map(|a| a.1).collect::<Vec<_>>(),
        })).collect::<Vec<_>>() },
        "wn": wn.unwrap_or(Value::Null),
        "wnViews": wn_views, "browser": crate::web::started(cx),
        "pendingSelect": select,
    })
}

#[cfg(test)]
mod tests {
    use super::{acts_of, alias_multi, alias_single, decided, declines, name_wrong, alias_wrong, title_of, wn_dots, wn_page_url, wn_step};
    use serde_json::json;

    #[::core::prelude::v1::test]
    fn aliases() {
        assert_eq!(alias_single("My Project!"), "my-project");
        assert_eq!(alias_single("  --a  b--  "), "a-b");
        assert_eq!(alias_single("!!!"), "");
        assert_eq!(alias_single("web_app-2"), "web_app-2");
        assert_eq!(alias_multi(" My Proj_1 "), "myproj_1");
        assert_eq!(name_wrong("a/b"), Some("Its name only, not a path"));
        assert_eq!(name_wrong("C:\\x"), Some("Its name only, not a path"));
        assert_eq!(name_wrong("!!!"), Some("A name needs a letter or a number"));
        assert_eq!(name_wrong("My Project"), None);
        assert_eq!(alias_wrong("--"), None);
        assert_eq!(alias_wrong("!!"), Some("An alias needs a letter or a number"));
    }

    #[::core::prelude::v1::test]
    fn approval_buttons() {
        let labels = |v: serde_json::Value| acts_of(&v).into_iter().map(|a| a.1).collect::<Vec<_>>();
        assert_eq!(labels(json!({ "source": "secret" })), ["Open secrets", "Dismiss"]);
        assert_eq!(labels(json!({ "source": "chat" })), ["Open the chat", "Dismiss"]);
        assert_eq!(labels(json!({ "source": "collab", "host": "x.com" })), ["Allow once", "This session", "Always", "Decline", "Dismiss"]);
        assert_eq!(labels(json!({ "source": "collab", "kind": "command" })), ["Run", "Decline", "Dismiss"]);
        assert_eq!(labels(json!({ "source": "collab", "kind": "tool" })), ["Allow once", "This session", "Decline", "Dismiss"]);
        assert_eq!(labels(json!({ "source": "collab", "kind": "merge" })), ["Approve", "Decline", "Dismiss"]);
        let kid = acts_of(&json!({ "source": "kid", "choices": [{ "id": "yes", "label": "Yes" }, { "id": "no", "label": "No" }] }));
        assert_eq!(kid[0].0, "kid:yes");
        assert_eq!(kid[1].2, "no");
        assert_eq!(acts_of(&json!({ "source": "chat" })).last().unwrap().3, "Hide here; still answerable in the chat");
        assert_eq!(title_of(&json!({ "name": "Sam", "title": "push" })), "Sam: push");
        assert_eq!(super::source_word("collab"), "Collaborator");
        assert_eq!(super::source_word("newthing"), "Newthing");
        assert_eq!(labels(json!({ "source": "homepool" })), ["Approve", "Refuse", "Open the chat"]);
        assert_eq!(declines(&[json!({ "source": "chat" }), json!({ "source": "secret" })]), 1);
    }

    #[::core::prelude::v1::test]
    fn decisions_read() {
        assert_eq!(decided(&json!({ "ok": true }), true), ("Approved".into(), false));
        assert_eq!(decided(&json!({ "ok": true }), false), ("Declined".into(), false));
        assert_eq!(decided(&json!({ "ok": false }), true), ("That could not be applied".into(), true));
        assert_eq!(decided(&json!({ "ok": true, "merge": { "ok": true, "merged": "sam", "into": "main" } }), true), ("Merged sam into main".into(), false));
        assert_eq!(decided(&json!({ "ok": true, "running": true }), true).0, "Running. The output will go to their chat.");
        assert_eq!(decided(&json!({ "ok": true, "service": { "ok": false, "error": "port" } }), true), ("Approved, but it could not be registered: port".into(), true));
        assert_eq!(decided(&json!({ "ok": true, "forward": { "ok": true, "forward": { "url": "https://a" } } }), true).0, "Published https://a");
        assert_eq!(decided(&json!({ "ok": true, "tunnel": { "ok": true, "running": false } }), true).0, "Tunnel on: it starts when the service runs");
        let steps = vec![json!({ "title": "A" })];
        assert!(wn_step(&steps, 0).is_some());
        assert!(wn_step(&steps, 1).is_none(), "the recap is past the steps");
        assert_eq!(wn_dots(1, 4), ["done", "on", "", ""]);
        assert_eq!(wn_dots(3, 4), ["done", "done", "done", "on"]);
        let page = json!({ "page": "/whatsnew/1.21.6/inbox.html" });
        assert_eq!(wn_page_url("https://dev.example.com/", &page), "https://dev.example.com/whatsnew/1.21.6/inbox.html");
        assert_eq!(wn_page_url("http://127.0.0.1:4392", &page), "http://127.0.0.1:4392/whatsnew/1.21.6/inbox.html");
        assert_eq!(wn_page_url("http://x", &json!({ "title": "an older server: no page" })), "");
        assert_eq!(wn_page_url("http://x", &json!({ "page": "//elsewhere.com/x.html" })), "", "only a path on the signed-in server");
    }
}
