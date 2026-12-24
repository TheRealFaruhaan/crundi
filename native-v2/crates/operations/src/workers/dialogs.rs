//! What the tab asks. Words alone go on the shared form (`w::form`): its name,
//! its labels, its key, forgetting it. What frees space on the PC is a sheet of
//! its own, drawn from the shared parts: the shared form has no select, no
//! checks and no list with sizes (4a).
//!
//! Each says what it would free before anything goes. Refused, it stays with
//! what was typed and says why.

use super::{kit::{figures, stop}, sizes, store, term};
use crate::services::kit;
use crundi_core::workers::{self as rules, Goes, Removal};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::FocusTrapElement as _;
use serde_json::{json, Value};
use std::cell::RefCell;

/// The most rows of a list, then "and 4 more".
const LISTED: usize = 8;
const NAME_MAX: usize = 60;

/// The open PC, and its name.
fn here(cx: &mut App) -> Option<(String, String, Value)> { store::read(cx, |s| s.open().map(|w| (kit::s(w, "id"), kit::s(w, "name"), w.clone()))) }

// ─── Words alone ───

/// A form whose answer is one action; done, it says so and the list is read again.
fn ask(f: w::Form, window: &mut Window, cx: &mut App, body: impl Fn(&str) -> Result<Value, &'static str> + 'static, said: &'static str, then: impl Fn(&mut App) + 'static) {
    let then = std::rc::Rc::new(then);
    w::form(window, cx, f, move |values, reply, _, cx| {
        let typed = values.first().map(|v| v.1.clone()).unwrap_or_default();
        let body = match body(&typed) { Ok(b) => b, Err(why) => return reply.refused(why, values.first().map(|v| v.0.as_str()), cx) };
        let then = then.clone();
        store::act(body, cx, move |r, cx| match r {
            Err(no) => reply.refused(no.why, None, cx),
            Ok(_) => { kit::with_window(cx, |window, cx| reply.done(window, cx)); kit::ok(cx, said); then(cx); store::load(cx); }
        });
    }, |_, _, _| {});
}

pub fn rename(window: &mut Window, cx: &mut App) {
    let Some((id, name, _)) = here(cx) else { return };
    let f = w::Form { title: format!("Rename {name}").into(), fields: vec![w::FormField::new("name", "Name", name).required()], ok: "Rename".into(), ..Default::default() };
    ask(f, window, cx, move |v| if v.chars().count() > NAME_MAX { Err("At most 60 characters") } else { Ok(json!({ "action": "rename", "id": id, "name": v.trim() })) }, "Renamed", |_| {});
}

pub fn labels(window: &mut Window, cx: &mut App) {
    let Some((id, name, pc)) = here(cx) else { return };
    let field = w::FormField::new("labels", "Your labels, separated by commas", kit::strs(&pc, "customLabels").join(", ")).placeholder("fast, studio").mono();
    let f = w::Form { title: format!("Labels of {name}").into(), intro: "Jobs ask for labels to pick a PC by what it can do. These are yours, beside the ones made from what the PC has.".into(), fields: vec![field], ok: "Save".into(), ..Default::default() };
    ask(f, window, cx, move |v| Ok(json!({ "action": "set", "id": id, "labels": v })), "Labels saved", |_| {});
}

pub fn revoke(window: &mut Window, cx: &mut App) {
    let Some((id, name, _)) = here(cx) else { return };
    let f = w::Form { title: format!("Revoke the key of {name}?").into(), intro: "Its key stops working at once and it disconnects. It stays listed as revoked, with its history; it can join again with a new code.".into(), ok: "Revoke".into(), danger: true, ..Default::default() };
    ask(f, window, cx, move |_| Ok(json!({ "action": "revoke", "id": id })), "Revoked", term::close);
}

pub fn remove(window: &mut Window, cx: &mut App) {
    let Some((id, name, _)) = here(cx) else { return };
    let f = w::Form { title: format!("Remove {name}?").into(), intro: "Its key stops working and it is forgotten here, with its history. To use the PC again, it joins with a new code. Nothing on the PC is deleted.".into(), ok: "Remove".into(), danger: true, ..Default::default() };
    let gone = id.clone();
    ask(f, window, cx, move |_| Ok(json!({ "action": "remove", "id": id })), "Removed", move |cx| store::removed(&gone, cx));
}

// ─── What frees space ───

/// What is asked.
enum What {
    /// Finished chats' copies, by how long they were not used: the choice of `rules::FREE_DAYS`.
    Free(usize),
    /// Caches (of these copies; None: all of them), or the worker's own files.
    Goes { of: Goes, all: bool, own: bool },
    /// Copies: one with work in it has its folder's name typed, several are ticked.
    Copies { of: Removal, ticks: Vec<bool> },
}

struct Sheet {
    pc: String,
    title: String,
    what: What,
    /// What was measured when it was opened: what is asked is about that.
    report: Value,
    now: i64,
    name: Option<Entity<w::InputState>>,
    /// The select, or each tick.
    ways: Vec<FocusHandle>,
    no: FocusHandle,
    trap: FocusHandle,
    alert: SharedString,
    /// What was typed is not the folder's name.
    wrong: SharedString,
    judged: String,
    busy: bool,
    gone: bool,
    _sub: Option<Subscription>,
}

thread_local! {
    /// The one that is open, for the driver and for signing out.
    static LAST: RefCell<WeakEntity<Sheet>> = RefCell::new(WeakEntity::new_invalid());
}
fn last(cx: &App) -> Option<Entity<Sheet>> { LAST.with(|l| l.borrow().upgrade()).filter(|s| !s.read(cx).gone) }

/// The PC and what was measured on it, where something can be cleaned now.
fn measured(cx: &mut App) -> Option<(String, String, Value)> {
    let (id, name, pc) = here(cx)?;
    store::read(cx, |s| s.may_clean(&pc).then(|| s.report(&id).cloned()).flatten()).map(|r| (id, name, r))
}

pub fn free(window: &mut Window, cx: &mut App) {
    let Some((pc, name, report)) = measured(cx) else { return };
    put_up(pc, format!("Free space on {name}"), What::Free(0), report, window, cx);
}

/// The caches of these copies, or of every one.
pub fn caches(ids: Option<&[String]>, window: &mut Window, cx: &mut App) {
    let Some((pc, name, report)) = measured(cx) else { return };
    let named: Option<Vec<&str>> = ids.map(|l| l.iter().map(|c| c.as_str()).collect());
    let Some(of) = rules::ask_caches(&report, named.as_deref(), &name) else { return };
    put_up(pc, of.title.clone(), What::Goes { of, all: ids.is_none(), own: false }, report, window, cx);
}

pub fn own(window: &mut Window, cx: &mut App) {
    let Some((pc, name, report)) = measured(cx) else { return };
    let of = rules::ask_own(&report, &name);
    put_up(pc, of.title.clone(), What::Goes { of, all: false, own: true }, report, window, cx);
}

pub fn copies(ids: &[String], window: &mut Window, cx: &mut App) {
    let Some((pc, name, report)) = measured(cx) else { return };
    let of = rules::ask_remove(&report, &ids.iter().map(|c| c.as_str()).collect::<Vec<_>>(), &name);
    // None of them can go: why, and nothing to answer.
    if of.stopped() { return w::form(window, cx, w::Form { title: of.title.into(), intro: of.words.into(), ok: "OK".into(), ..Default::default() }, |_, reply, window, cx| reply.done(window, cx), |_, _, _| {}); }
    let ticks = vec![false; of.risky.len()];
    put_up(pc, of.title.clone(), What::Copies { of, ticks }, report, window, cx);
}

fn put_up(pc: String, title: String, what: What, report: Value, window: &mut Window, cx: &mut App) {
    let back = window.focused(cx);
    let sheet = cx.new(|cx| Sheet::new(pc, title, what, report, window, cx));
    LAST.with(|l| *l.borrow_mut() = sheet.downgrade());
    let s = sheet.read(cx);
    // A question is 440 wide and starts on Cancel, a form is 560 and starts in its first field.
    let width = if matches!(s.what, What::Goes { .. }) { T::ASK_W } else { T::FORM_W };
    let first = s.name.as_ref().map(|e| e.focus_handle(cx)).or_else(|| s.ways.first().cloned()).unwrap_or_else(|| s.no.clone());
    lay(sheet, width, back, window, cx);
    window.focus(&first, cx);
}

/// On the shared layer. Nothing closes one that works: a press outside puts it back.
fn lay(sheet: Entity<Sheet>, width: Pixels, back: Option<FocusHandle>, window: &mut Window, cx: &mut App) {
    let (me, d) = (sheet.downgrade(), sheet.downgrade());
    w::modal_pinned(window, cx, width, sheet.into(), move |window, cx| {
        if let Some(s) = me.upgrade().filter(|s| s.read(cx).busy && crundi_shell::api(cx).is_some()) {
            let no = s.read(cx).no.clone();
            lay(s, width, back.clone(), window, cx);
            return window.focus(&no, cx);
        }
        let _ = me.update(cx, |s, _| s.gone = true);
        if let Some(b) = &back { window.focus(b, cx); }
    });
    w::modal_asks(cx, move |cx| d.upgrade().filter(|s| !s.read(cx).busy).map(|s| s.read(cx).dirty(cx)).unwrap_or_default());
}

fn close(s: WeakEntity<Sheet>, cx: &mut App) {
    cx.defer(move |cx| kit::with_window(cx, move |window, cx| if s.update(cx, |s, _| { s.busy = false; !s.gone }).unwrap_or(false) { w::close_dialog(window, cx); }));
}

/// Signed out: a question about that server's PC is no more.
pub fn shut(cx: &mut App) { let s = LAST.with(|l| l.borrow().clone()); close(s, cx); }

impl Sheet {
    fn new(pc: String, title: String, what: What, report: Value, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let typed = match &what { What::Copies { of, .. } if of.risky.len() == 1 => Some(of.risky[0].folder.clone()), _ => None };
        let name = typed.map(|f| cx.new(|cx| w::InputState::new(window, cx).placeholder(f)));
        let sub = name.as_ref().map(|e| cx.subscribe_in(e, window, |s: &mut Sheet, _, e: &w::InputEvent, _, cx| match e {
            w::InputEvent::PressEnter { .. } => s.answer(cx),
            // (A letter's Change may be heard after the Enter that judged it.)
            w::InputEvent::Change => { if s.typed(cx) != s.judged { s.wrong = "".into(); } cx.notify() }
            _ => {}
        }));
        let n = match &what { What::Free(_) => 1, What::Copies { ticks, .. } if ticks.len() > 1 => ticks.len(), _ => 0 };
        Sheet { pc, title, what, report, now: w::elapsed::now_ms(), name, ways: (0..n).map(|_| stop(cx)).collect(), no: stop(cx), trap: cx.focus_handle(), alert: "".into(), wrong: "".into(), judged: String::new(), busy: false, gone: false, _sub: sub }
    }
    fn typed(&self, cx: &App) -> String { self.name.as_ref().map(|e| e.read(cx).value().to_string()).unwrap_or_default() }
    fn dirty(&self, cx: &App) -> w::Dirty {
        match &self.what {
            What::Free(i) => w::Dirty { changed: (*i != 0) as usize, of: 1 },
            What::Goes { .. } => w::Dirty::default(),
            What::Copies { ticks, .. } => w::Dirty { changed: ticks.iter().filter(|t| **t).count() + (!self.typed(cx).is_empty()) as usize, of: ticks.len().max(1) },
        }
    }
    fn estimate(&self, i: usize) -> rules::Estimate { rules::free_estimate(&self.report, rules::FREE_DAYS[i].0, self.now) }
    /// The yes waits for the name, where nothing else goes.
    fn waits(&self, cx: &App) -> bool { matches!(&self.what, What::Copies { of, .. } if of.safe.is_empty() && of.risky.len() == 1) && self.typed(cx).trim().is_empty() }

    fn pick(&mut self, i: usize, cx: &mut Context<Self>) { if let (What::Free(at), false) = (&mut self.what, self.busy) { *at = i.min(rules::FREE_DAYS.len() - 1); self.alert = "".into(); cx.notify(); } }
    fn tick(&mut self, i: usize, cx: &mut Context<Self>) {
        if let (What::Copies { ticks, .. }, false) = (&mut self.what, self.busy) && let Some(t) = ticks.get_mut(i) { *t = !*t; self.alert = "".into(); cx.notify(); }
    }

    /// What is sent, and what is said once the server took it. Err: why nothing is.
    fn request(&self, cx: &App) -> Result<(Value, &'static str), &'static str> {
        Ok(match &self.what {
            What::Free(i) => {
                if self.estimate(*i).n == 0 { return Err("Nothing to free with this choice."); }
                let days = rules::FREE_DAYS[*i].0;
                let mut stale = json!({ "finished": true });
                if days > 0 { stale["days"] = json!(days); }
                (json!({ "stale": stale }), "Freeing space")
            }
            What::Goes { own: true, .. } => (json!({ "caches": { "copies": [], "own": true } }), "Removing its own files"),
            What::Goes { all: true, .. } => (json!({ "caches": { "all": true } }), "Clearing caches"),
            What::Goes { of, .. } => (json!({ "caches": { "copies": of.ids } }), "Clearing caches"),
            What::Copies { of, ticks } => { let (copies, confirm) = of.answer(&self.typed(cx), ticks)?; (json!({ "copies": copies, "confirm": confirm }), "Removing") }
        })
    }

    fn answer(&mut self, cx: &mut Context<Self>) {
        if self.busy || self.gone || self.waits(cx) { return; }
        (self.alert, self.wrong, self.judged) = ("".into(), "".into(), self.typed(cx));
        let (mut body, said) = match self.request(cx) {
            Ok(x) => x,
            Err(why) => { if self.name.is_some() { self.wrong = why.into() } else { self.alert = why.into() } return cx.notify(); }
        };
        (body["action"], body["id"]) = (json!("worker-storage-clean"), json!(self.pc));
        self.busy = true;
        cx.notify();
        let (me, pc) = (cx.weak_entity(), self.pc.clone());
        cx.defer(move |cx| store::act(body, cx, move |r, cx| match r {
            Ok(v) => { store::cleaning(&pc, v.get("clean"), cx); kit::ok(cx, said); close(me, cx); }
            Err(no) => {
                let why = if kit::t(&no.answer, "busy") { rules::refusal("busy", "") } else { no.why };
                let _ = me.update(cx, |s, cx| { (s.busy, s.alert) = (false, why.into()); cx.notify(); });
            }
        }));
    }
}

// ─── How it looks ───

fn words(t: impl Into<w::Words>) -> Div { div().text_size(T::TX_DESC).line_height(relative(T::LH_DESC)).text_color(T::t2()).child(t.into().el(None)) }
fn small(t: impl Into<SharedString>, c: Hsla) -> Div { div().text_size(T::TX_META).line_height(relative(sizes::ERR_LH)).text_color(c).child(t.into()) }
fn label(t: impl Into<SharedString>) -> Div { div().mb(T::S_2).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t2()).child(t.into()) }

/// What goes, each with its size (`ds-lose` with an icon and a size).
fn listed(of: &Goes, icon: Ico) -> Div {
    let more = of.files.len().saturating_sub(LISTED);
    div().flex().flex_col().flex_none().py(T::S_1).rounded(T::R_CTL).border_1().border_color(T::line()).bg(T::bg0())
        .children(of.files.iter().take(LISTED).map(|(name, size)| div().flex().items_center().gap(T::S_2).min_h(T::H_SM).px(T::S_3).font_family(T::MONO_DS).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t1())
            .child(div().flex_none().flex().text_color(T::t3()).child(w::ico(icon, T::IC))).child(div().flex_1().min_w_0().truncate().child(name.clone())).child(div().flex_none().text_color(T::t3()).child(size.clone()))))
        .when(more > 0, |d| d.child(div().py(T::S_1).px(T::S_3).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t2()).child(format!("and {more} more"))))
}

impl Sheet {
    /// The shared select, which Tab reaches here and the arrows choose in.
    fn select(&self, on: usize, window: &Window, cx: &mut Context<Self>) -> Div {
        let me = cx.weak_entity();
        let list = w::dropdown_of("workers-free-days", rules::FREE_DAYS.iter().map(|d| d.1.into()).collect(), on, self.busy, true, move |i, _, cx| { let _ = me.update(cx, |s, cx| s.pick(i, cx)); });
        div().child(label("Which")).child(div().id("workers-free-days-at").relative().rounded(T::R_CTL).role(Role::ComboBox).aria_label("Which").track_focus(&self.ways[0])
            .on_key_down(cx.listener(move |s, e: &KeyDownEvent, _, cx| {
                let to = match e.keystroke.key.as_str() { "down" => on + 1, "up" => on.saturating_sub(1), "home" => 0, "end" => usize::MAX, "enter" => { cx.stop_propagation(); return s.answer(cx) } _ => return };
                cx.stop_propagation();
                s.pick(to, cx);
            }))
            .when(w::looks::key_focused(&self.ways[0], window), |d| d.child(w::looks::ring_box(T::R_CTL))).child(list))
    }
    /// The whole row is the control: a press, or Space on it.
    fn check(&self, i: usize, r: &rules::Risky, on: bool, window: &Window, cx: &mut Context<Self>) -> Stateful<Div> {
        let name = format!("Remove {} with what it holds", r.folder);
        div().id(("workers-tick", i)).flex().flex_col().rounded(T::R_CTL).cursor_pointer().role(Role::CheckBox).aria_label(name.clone()).aria_toggled(if on { Toggled::True } else { Toggled::False }).track_focus(&self.ways[i])
            .on_click(cx.listener(move |s, _, _, cx| s.tick(i, cx)))
            .child(div().flex().items_center().gap(T::S_2)
                .child(div().relative().flex_none().when(w::looks::key_focused(&self.ways[i], window), |d| d.child(w::looks::ring_box(T::R_KEY))).child(w::check("box", "", on, |_, _, _| {})))
                .child(w::find::mark(name.clone())).child(div().min_w_0().text_size(T::TX_DESC).line_height(relative(T::LH)).text_color(T::t2()).child(name)))
            .child(small(r.why.clone(), T::t3()).mt(T::S_2).pl(T::CHECKBOX + T::S_2))
    }
}

impl Render for Sheet {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("workers-sheet");
        let mut parts: Vec<AnyElement> = vec![];
        let (ok, icon, kind) = match &self.what {
            What::Free(i) => {
                parts.push(words("Removes the folders of chats that are over and whose work the server has. Nothing in use and nothing that holds work is touched; a chat started again later makes its folder anew.").into_any_element());
                parts.push(self.select(*i, window, cx).into_any_element());
                parts.push(div().mt(T::S_1).text_size(T::TX_DESC).line_height(relative(T::LH_DESC)).text_color(T::t2()).child(figures(&rules::free_words(&self.estimate(*i))).el(Some(T::t1()))).into_any_element());
                ("Free space", IconName::Trash, w::Kind::Primary)
            }
            What::Goes { of, own, .. } => {
                parts.push(words(of.words.clone()).into_any_element());
                parts.push(listed(of, if *own { Ico::Archive } else { Ico::Layers }).into_any_element());
                if *own { ("Remove", IconName::Trash, w::Kind::Primary) } else { ("Clear caches", IconName::Layers, w::Kind::Primary) }
            }
            What::Copies { of, ticks } => {
                parts.push(words(of.words.clone()).into_any_element());
                if let Some(e) = &self.name {
                    let wrong = self.wrong.clone();
                    parts.push(div().child(label(of.typed_label())).child(w::input(e).font_family(T::MONO_DS).when(!wrong.is_empty(), |i| i.border_color(T::bad()))).when(!wrong.is_empty(), |d| d.child(small(wrong, T::bad()).mt(T::S_2))).into_any_element());
                } else {
                    for (i, r) in of.risky.iter().enumerate() { parts.push(self.check(i, r, ticks[i], window, cx).into_any_element()); }
                }
                ("Remove", IconName::Trash, w::Kind::Danger)
            }
        };
        let yes = if self.busy { w::busy("workers-sheet-ok", ok, kind, w::Ctl::Normal) } else {
            let b = if kind == w::Kind::Danger { w::danger("workers-sheet-ok", ok) } else { w::primary("workers-sheet-ok", ok) };
            w::disabled(b.icon(gpui_component::Icon::new(icon)), self.waits(cx)).on_click(cx.listener(|s, _, _, cx| s.answer(cx)))
        };
        let foot = div().flex().flex_none().flex_wrap().justify_end().items_center().gap(T::S_2).pt(T::S_3).px(T::S_3)
            .child(w::disabled(w::button("workers-sheet-no", "Cancel"), self.busy).track_focus(&self.no).on_click(|_, window, cx| window.defer(cx, w::modal_leave))).child(yes);
        // The title and the buttons stay in view; what is between them scrolls.
        div().id("workers-sheet").flex().flex_col().w_full().min_h_0().max_h_full().pt(T::S_3).px(T::S_2).pb(T::S_4)
            .child(div().flex_none().px(T::S_3).py(T::S_1).text_size(T::TX_TITLE).font_weight(T::W_500).text_color(T::t1()).child(w::find::mark(self.title.clone())).child(self.title.clone()))
            .child(div().id("workers-sheet-body").flex().flex_col().flex_1().min_h_0().overflow_y_scroll().gap(T::S_3).px(T::S_3).py(T::S_1).when(!self.alert.is_empty(), |d| d.child(w::alert_line(self.alert.clone()))).children(parts))
            .child(foot).focus_trap("workers-sheet-trap", &self.trap)
    }
}

// ─── For the driver ───

/// The one that is open, or Null.
pub fn props(cx: &App) -> Value {
    let Some(s) = last(cx) else { return Value::Null };
    let s = s.read(cx);
    let mut v = json!({ "title": s.title, "busy": s.busy, "waits": s.waits(cx), "alert": s.alert.to_string(), "wrong": s.wrong.to_string() });
    match &s.what {
        What::Free(i) => { v["which"] = json!(rules::FREE_DAYS[*i].1); v["frees"] = json!(rules::free_words(&s.estimate(*i))); }
        What::Goes { of, .. } => { v["words"] = json!(of.words); v["files"] = json!(of.files); }
        What::Copies { of, ticks } => {
            (v["words"], v["ticks"]) = (json!(of.words), json!(of.risky.iter().zip(ticks).map(|(r, on)| json!([r.folder, r.why, on])).collect::<Vec<_>>()));
            if s.name.is_some() { (v["label"], v["typed"]) = (json!(of.typed_label()), json!(s.typed(cx))); }
        }
    }
    v
}

/// "name" types in its field, "days" and "tick" choose by number; "ok" and "cancel" press its buttons.
pub fn drive(what: &str, v: &str, window: &mut Window, cx: &mut App) {
    let Some(s) = last(cx) else { return };
    let n = v.parse().unwrap_or(0);
    match what {
        "ok" => s.update(cx, |s, cx| s.answer(cx)),
        "cancel" => w::modal_leave(window, cx),
        "days" => s.update(cx, |s, cx| s.pick(n, cx)),
        "tick" => s.update(cx, |s, cx| s.tick(n, cx)),
        "name" => if let Some(e) = s.read(cx).name.clone() { let v = v.to_string(); e.update(cx, |e, cx| e.set_value(v, window, cx)); s.update(cx, |s, cx| { s.wrong = "".into(); cx.notify() }); },
        _ => {}
    }
}
