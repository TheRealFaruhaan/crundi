//! What is shown once: a node's code, a key's secret, and Info's passcode of
//! a collaborator. It waits for the dialog on show to close, and never
//! outlives the sign-in.

use super::{networks as net, rules, sizes};
use crate::services::kit::{self, s, strs};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{collections::VecDeque, rc::Rc};

/// One thing to show: its warning, its rows, what is copied as a whole.
#[derive(Clone, Default)]
struct Shown { title: String, warn: &'static str, qr: Option<(Rc<Vec<(f32, f32, f32)>>, f32)>, rows: Vec<(&'static str, String)>, /** Words under the rows, not copied one by one. */ facts: Vec<(&'static str, String)>, compose: String, note: &'static str, said: &'static str, copy: &'static str, all: String }

#[derive(Default)]
struct Queue { wait: VecDeque<Shown>, open: Option<Entity<Once>> }
impl Global for Queue {}

struct Once { x: Shown, lines: Entity<w::LogView>, done: FocusHandle, scroll: ScrollHandle }

/// How soon it looks again for its turn.
const AGAIN: std::time::Duration = std::time::Duration::from_millis(250);

const SETUP: &str = "Copy the setup";

fn opt(name: &'static str, v: String) -> Option<(&'static str, String)> { (!v.is_empty()).then_some((name, v)) }

/// A node's code: its QR, the code, the Docker line.
pub fn node(n: &Value, title: &str, name: &str, cx: &mut App) {
    if !n.is_object() { return; }
    let (code, docker) = (s(n, "code"), s(n, "docker"));
    let first = if code.is_empty() { ("Node key", s(n, "key")) } else { ("Code", code) };
    let mut all = format!("Homepool node \u{201c}{name}\u{201d}\n{}: {}", first.0, first.1);
    if !docker.is_empty() { all += &format!("\nWith Docker: {docker}"); }
    push(Shown {
        title: title.into(), all, copy: SETUP, rows: [Some(first), opt("With Docker", docker)].into_iter().flatten().collect(),
        qr: rules::qr_runs(&s(n, "qr")).map(|(r, m)| (Rc::new(r), m)),
        warn: "The key is shown this once. Whoever has it can lend their connection to this server as this node, and nothing else. Give it only to the person running the node.",
        note: if s(n, "server").is_empty() { "This server has no public address set, so the code has none. Set one (a TLS domain or a tunnel) for nodes outside this machine." } else { "" },
        ..Default::default()
    }, cx);
}

/// A key's secret: the user and the password, each with its own Copy.
pub fn secret(r: &Value, name: &str, cx: &mut App) {
    let (u, user, pass) = (&r["use"], s(&r["key"], "id"), s(r, "secret"));
    if pass.is_empty() { return; }
    let (socks, http, status) = (s(u, "socks"), s(u, "http"), s(u, "status"));
    let compose = strs(&u["block"], "compose").join("\n");
    let mut all = vec![format!("Homepool access \u{201c}{name}\u{201d}"), format!("user: {user}"), format!("password: {pass}")];
    for (k, v) in [("SOCKS5: ", &socks), ("HTTP proxy: ", &http), ("Status: ", &status), ("", &compose)] { if !v.is_empty() { all.push(format!("{k}{v}")); } }
    push(Shown {
        title: format!("Access \u{201c}{name}\u{201d}"), all: all.join("\n"), compose, copy: SETUP,
        rows: [Some(("User", user)), Some(("Password", pass)), opt("SOCKS5", socks), opt("HTTP proxy", http), opt("Status", status)].into_iter().flatten().collect(),
        warn: "The secret is shown this once. Keep it with the software (its .env or a Crundi secret), never in a file you commit.",
        ..Default::default()
    }, cx);
}

/// A collaborator's passcode, with where it is typed and what it opens; `all` copied as a whole.
pub(crate) fn passcode(title: String, [url, name, code, projects, ends]: [String; 5], all: String, cx: &mut App) {
    push(Shown {
        title, all, copy: "Copy everything", rows: vec![("Sign in at", url), ("Name", name), ("Passcode", code)], facts: [opt("Projects", projects), opt("Ends", ends)].into_iter().flatten().collect(),
        said: "The passcode is shown only now. It cannot be looked up later, only replaced with a new one.", ..Default::default()
    }, cx);
}

fn push(x: Shown, cx: &mut App) {
    cx.default_global::<Queue>().wait.push_back(x);
    later(cx);
}
/// A form or a question is open.
pub fn busy(cx: &App) -> bool { w::modal_open(cx) || !w::ask_props(cx).is_null() }
fn later(cx: &mut App) { cx.defer(|cx| kit::with_window(cx, |window, cx| window.defer(cx, pump))); }

fn pump(window: &mut Window, cx: &mut App) {
    if cx.global::<Queue>().open.is_some() || cx.global::<Queue>().wait.is_empty() { return; }
    if busy(cx) {
        // Looked at again while it waits, and only then: the layers tell no one when they close.
        return cx.spawn(async move |cx: &mut AsyncApp| { cx.background_executor().timer(AGAIN).await; cx.update(later); }).detach();
    }
    let Some(x) = cx.global_mut::<Queue>().wait.pop_front() else { return };
    let back = window.focused(cx);
    let compose = x.compose.clone();
    let wide = if x.warn.is_empty() { T::FORM_W } else { T::FORM_W_WIDE };
    let e = cx.new(|cx| Once { lines: cx.new(|cx| w::LogView::output("Compose lines", cx).with(&compose)), done: cx.focus_handle().tab_index(0).tab_stop(true), scroll: ScrollHandle::new(), x });
    let done = e.read(cx).done.clone();
    cx.global_mut::<Queue>().open = Some(e.clone());
    w::modal_pinned(window, cx, wide, e.into(), move |window, cx| {
        cx.global_mut::<Queue>().open = None;
        if let Some(b) = &back { window.focus(b, cx); }
        later(cx);
    });
    window.focus(&done, cx);
}

/// Signed out: nothing of it stays.
pub fn shut(cx: &mut App) {
    if !cx.has_global::<Queue>() { return; }
    let q = cx.global_mut::<Queue>();
    q.wait.clear();
    if q.open.is_some() { cx.defer(|cx| kit::with_window(cx, |window, cx| if cx.global::<Queue>().open.is_some() { w::close_dialog(window, cx) })); }
}

impl Render for Once {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("homepool-once");
        let (x, all) = (self.x.clone(), self.x.all.clone());
        let body = div().id("hp-once-body").track_scroll(&self.scroll).flex().flex_col().flex_1().min_h_0().overflow_y_scroll().gap(T::S_3).px(T::S_3).py(T::S_1)
            .when(!x.warn.is_empty(), |d| d.child(w::notice("hp-once-warn", w::Tone::Warn, x.warn)))
            .when_some(x.qr, |d, (runs, n)| d.child(qr(runs, n)))
            .child(w::list_card().block(w::kv("hp-once-rows", x.rows.into_iter().map(|(k, v)| w::kv_row(k, v).copy()).chain(x.facts.into_iter().map(|(k, v)| w::kv_row(k, v).words())))))
            .when(!x.said.is_empty(), |d| d.child(net::para(x.said)))
            .when(!x.compose.is_empty(), |d| d.child(net::para("Port block, no login:")).child(w::output_box(&self.lines)))
            .when(!x.note.is_empty(), |d| d.child(w::notice("hp-once-note", w::Tone::Info, x.note)))
            .child(div().flex().child(if x.warn.is_empty() { w::button("hp-once-all", x.copy).icon(IconName::Copy) } else { w::small_button("hp-once-all", x.copy, Some(IconName::Copy), w::Kind::Default) }.on_click(move |_, _, cx| w::copy_text(all.clone(), "", cx))));
        div().flex().flex_col().w_full().min_h_0().max_h_full().pt(T::S_3).px(T::S_2).pb(T::S_4)
            .child(div().flex_none().px(T::S_3).py(T::S_1).text_size(T::TX_TITLE).font_weight(T::W_500).text_color(T::t1()).child(w::find::mark(x.title.clone())).child(x.title))
            .child(body)
            .child(div().flex().flex_none().justify_end().pt(T::S_3).px(T::S_3).child(w::button("hp-once-done", "Done").track_focus(&self.done).on_click(|_, window, cx| w::close_dialog(window, cx))))
    }
}

/// The code to scan: dark on white in either theme, as a camera needs it.
fn qr(runs: Rc<Vec<(f32, f32, f32)>>, n: f32) -> Div {
    div().flex().justify_center().child(div().id("hp-qr").role(Role::Image).aria_label("The node\u{2019}s code as a QR code").flex_none().size(sizes::QR).rounded(T::R_CTL).overflow_hidden().bg(gpui::white())
        .child(canvas(|_, _, _| (), move |b, _, window, _| {
            let m = b.size.width / n;
            for (x, y, w) in runs.iter() { window.paint_quad(fill(Bounds::new(point(b.origin.x + m * *x, b.origin.y + m * *y), size(m * *w, m)), gpui::black())); }
        }).size_full()))
}

// ─── For the driver ───

pub fn props(cx: &App) -> Value {
    let Some(q) = cx.try_global::<Queue>() else { return Value::Null };
    let Some(e) = &q.open else { return Value::Null };
    let x = &e.read(cx).x;
    json!({ "title": x.title, "warn": x.warn, "note": x.note, "rows": x.rows, "facts": x.facts, "compose": x.compose, "all": x.all, "qr": x.qr.as_ref().map(|q| q.1), "waiting": q.wait.len() })
}
/// "done", "copy", or the name of a row to copy.
pub fn drive(what: &str, window: &mut Window, cx: &mut App) -> Option<String> {
    let x = cx.try_global::<Queue>()?.open.clone()?.read(cx).x.clone();
    if what == "done" { w::close_dialog(window, cx); return Some(String::new()); }
    let t = if what == "copy" { x.all } else { x.rows.iter().find(|r| r.0 == what)?.1.clone() };
    w::copy_text(t.clone(), "", cx);
    Some(t)
}
