//! Send later (redesign-8-2.md 9.3; the web's `laterMenu`, `openPick`,
//! `scheduleField`, `editScheduled`, `paintSchedRows`, `openScheduled`; R3
//! 3.5). Today's "Schedule a message" panel goes.
//!
//! - The menu from Send's chevron: In 1 hour, Tonight, Tomorrow morning
//!   (times in mono), Pick a date and time…, When this turn ends, When the
//!   usage limit resets; each unavailable with its reason
//!   (`crundi_core::sched::later_menu`). A choice schedules the field
//!   (POST /api/chat-schedule, bound to this chat) and empties it.
//! - "Pick a date and time…": a dialog with the shared picker (w::when),
//!   half an hour ahead to the next five minutes, Schedule.
//! - This chat's waiting messages above the field, dashed rows (clock, when,
//!   text, Edit, Cancel), at most three and "and 2 more" (the project's list).
//! - Edit puts the text in the field alone (the draft aside) and opens the
//!   menu; a plain Send then sends it and cancels the old copy, a new time
//!   replaces it, emptying the field drops the edit (`sched::edit_end`):
//!   never sent twice.
//! - The rows are asked for again on the chat's `schedule` event, the
//!   server's `chat-schedule`, a turn's end, and once at the next timed
//!   message's moment: one timer, never a poll.

use super::Composer;
use crundi_core::models::{Act, Menu};
use crundi_core::sched::{self as rules, Edit, EditEnd, Later};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::time::Duration;

/// A composer's Send later.
#[derive(Default)]
pub struct State {
    /// This chat's waiting messages, next first.
    pub items: Vec<Value>,
    /// The limit warmer is on (None until the server says).
    pub warm: Option<bool>,
    pub editing: Option<Edit>,
    /// The one timer: the rows again at the next timed message's moment.
    wake: Option<Task<()>>,
    seq: u64,
    /// The project's list while it is shown: its rows, or the words in its place.
    pub list: Option<Result<Vec<Value>, String>>,
    pub list_open: bool,
    /// The chevron's bounds (the menu opens over it, from its start, as the web's).
    pub at: Bounds<Pixels>,
    pub menu_open: bool,
    /// The menu's generation: a menu replaced or reopened is closed late
    /// (its `closed` runs after the new one opened), and must not shut the new one.
    menu_gen: u64,
    /// Where "and N more" is drawn: the list opens over it, as the web's.
    pub more_at: w::Anchor,
}

fn s(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }

fn enc(v: &str) -> String {
    v.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// The chat's project (its alias), as the server keys scheduled messages.
fn project_of(c: &Composer, cx: &App) -> String {
    let p = super::drafts::alias_of(cx, &c.id);
    if p.is_empty() { crundi_shell::project(cx) } else { p }
}

// ─── Hearing about changes ───

/// The changes heard (chats and projects of the last event), counted: every
/// composer observes it and asks again when it is concerned.
#[derive(Default)]
pub struct Pings { pub seq: u64, pub chats: Vec<String>, pub projects: Vec<String> }
struct PingHandle(Entity<Pings>);
impl Global for PingHandle {}

pub fn pings(cx: &mut App) -> Entity<Pings> {
    if let Some(h) = cx.try_global::<PingHandle>() { return h.0.clone(); }
    let e = cx.new(|_| Pings::default());
    cx.set_global(PingHandle(e.clone()));
    e
}

fn ping(cx: &mut App, chats: Vec<String>, projects: Vec<String>) {
    let p = pings(cx);
    p.update(cx, |p, cx| { p.seq += 1; p.chats = chats; p.projects = projects.into_iter().map(|x| x.to_lowercase()).collect(); cx.notify(); });
}

/// The area that hears them: a chat's `schedule` event, the server's `chat-schedule`.
pub fn init(cx: &mut App) {
    use crundi_core::live::Event;
    crundi_shell::register(cx, crundi_shell::Area::new("chat-later").on_batch(|_, batch, cx| for e in batch {
        match e {
            Event::Chat(m) if m.pointer("/event/type").and_then(|t| t.as_str()) == Some("schedule") => {
                ping(cx, vec![s(m, "id")], vec![]);
            }
            Event::Server(name, d) if name == "chat-schedule" => {
                let l = |k: &str| d.get(k).and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
                ping(cx, l("chats"), l("projects"));
            }
            _ => {}
        }
    }));
}

/// A ping that concerns this composer: its rows (and an open list) again.
pub fn pinged(c: &mut Composer, p: &Pings, cx: &mut Context<Composer>) {
    let proj = project_of(c, cx).to_lowercase();
    if p.chats.iter().any(|x| *x == c.id) || (!proj.is_empty() && p.projects.contains(&proj)) {
        load_rows(c, cx);
        if c.later.list_open { load_list(c, cx); }
    }
}

// ─── The rows ───

/// Ask for this chat's waiting messages (the last ask wins).
pub fn load_rows(c: &mut Composer, cx: &mut Context<Composer>) {
    let project = project_of(c, cx);
    if project.is_empty() { return; }
    c.later.seq += 1;
    let seq = c.later.seq;
    let path = format!("/api/chat-schedule?project={}&chat={}", enc(&project), enc(&c.id));
    let me = cx.entity().downgrade();
    crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| {
        let _ = me.update(cx, |c, cx| {
            let Ok(d) = r else { return };
            if let Some(w) = d.get("limitWarmup").and_then(|x| x.as_bool()) {
                let was = c.later.warm.replace(w);
                if was != Some(w) && c.later.menu_open { show_menu(c, cx); }
            }
            if seq != c.later.seq { return; }
            let Some(items) = d.get("items").and_then(|x| x.as_array()) else { return };
            // Bound to this chat; a message for the whole project shows in its list.
            let mine: Vec<Value> = items.iter().filter(|it| it.get("chat").is_some_and(|ch| !ch.is_null() && ch != &Value::Bool(false))).cloned().collect();
            wake_at_next(c, &mine, cx);
            if mine != c.later.items { c.later.items = mine; cx.notify(); }
        });
    });
}

/// The one timer for the next timed message (it is sent then, and its row goes).
fn wake_at_next(c: &mut Composer, items: &[Value], cx: &mut Context<Composer>) {
    c.later.wake = rules::next_wake(items, chrono::Utc::now().timestamp_millis()).map(|ms| cx.spawn(async move |this: WeakEntity<Composer>, cx: &mut AsyncApp| {
        cx.background_executor().timer(Duration::from_millis(ms)).await;
        let _ = this.update(cx, |c, cx| load_rows(c, cx));
    }));
}

/// The rows above the field: at most three, then "and N more".
pub fn rows(c: &mut Composer, window: &mut Window, cx: &mut Context<Composer>) -> Option<AnyElement> {
    if c.later.items.is_empty() { return None; }
    let now = chrono::Local::now();
    let (shown, more) = rules::rows(&c.later.items);
    let mut col = div().flex().flex_col().gap(T::S_1).min_w_0();
    for (i, it) in shown.iter().enumerate() {
        let when = rules::when_words(it, &now);
        let text = s(it, "text");
        let (a, b) = (it.clone(), it.clone());
        col = col.child(w::tip(div().id(("cc-srow", i)).flex().items_center().gap(T::S_2).min_w_0().h(T::H_CTL).pl(T::S_3).pr(T::S_1)
            .border_1().border_dashed().border_color(T::line_2()).rounded(T::R_CTL).text_color(T::t2())
            .child(div().flex_none().text_color(T::t3()).child(w::icon(IconName::Clock, T::IC_ROW)))
            .child(when_text(&when))
            .child(div().flex_1().min_w_0().truncate().text_size(T::TX_DESC).child(text.clone()))
            .child(w::row_icon_button(("cc-srow-edit", i), IconName::Pencil, "Edit this scheduled message").on_click(cx.listener(move |this, _, window, cx| edit(this, &a, window, cx))))
            .child(w::row_icon_button(("cc-srow-x", i), IconName::X, "Cancel this scheduled message").on_click(cx.listener(move |this, _, _, cx| cancel(this, &b, false, cx)))),
            format!("Sends {when}: {text}")).into_any_element());
    }
    if more > 0 {
        let more_a = w::Anchor::of("cc-srow-more-a", window, cx);
        c.later.more_at = more_a.clone();
        col = col.child(div().id("cc-srow-more").relative().child(more_a.measure()).self_start().ml(T::S_2).px(T::S_1).rounded(T::R_CTL).text_size(T::TX_META).line_height(px(24.)).text_color(T::t2()).cursor_pointer()
            .hover(|d| d.text_color(T::t1())).child(rules::more_words(more))
            .on_click(cx.listener(|this, _, _, cx| open_list(this, cx))));
    }
    Some(col.into_any_element())
}

/// "16:42", "tomorrow 09:00": the figures in mono, the words in the UI face.
fn when_text(when: &str) -> Div {
    let mut d = div().flex().flex_none().items_baseline().text_size(T::TX_META).text_color(T::t2()).whitespace_nowrap();
    for (i, part) in when.split(' ').enumerate() {
        let mono = part.len() >= 4 && part.contains(':') && part.chars().all(|c| c.is_ascii_digit() || c == ':');
        if i > 0 { d = d.child(" "); }
        d = d.child(if mono { div().font_family(T::MONO_DS).child(part.to_string()) } else { div().child(part.to_string()) });
    }
    d
}

/// Cancel one (DELETE /api/chat-schedule/:id); `quiet`: an edit's old copy.
pub fn cancel(c: &mut Composer, it: &Value, quiet: bool, cx: &mut Context<Composer>) {
    let id = s(it, "id");
    if id.is_empty() { return; }
    let me = cx.entity().downgrade();
    let store = c.store.downgrade();
    crundi_shell::call(cx, move |api| api.delete(&format!("/api/chat-schedule/{}", enc(&id))), move |r, cx| {
        if let Err(e) = &r { if !quiet && !e.contains("Not supported") { let e = format!("Could not cancel it: {}", e.trim_end_matches('.')); let _ = store.update(cx, |s, cx| s.alert(e, None, cx)); } }
        let _ = me.update(cx, |c, cx| { load_rows(c, cx); if c.later.list_open { load_list(c, cx); } });
    });
}

// ─── Edit ───

fn edit(c: &mut Composer, it: &Value, window: &mut Window, cx: &mut Context<Composer>) {
    let field = c.text(cx);
    let (text, e) = rules::edit_begin(&field, c.later.editing.as_ref(), &s(it, "id"), &s(it, "text"));
    c.later.editing = Some(e);
    c.set_text(&text, window, cx);
    c.focus_box(window, cx);
    open_menu(c, window, cx);
}

/// The field changed: emptied while editing drops the edit (the old copy stays).
pub fn text_changed(c: &mut Composer, text: &str, window: &mut Window, cx: &mut Context<Composer>) {
    if c.later.editing.is_some() && text.trim().is_empty() { end_edit(c, EditEnd::Emptied, window, cx); }
}

/// The edit is over: the old copy cancelled when it was sent or replaced,
/// the draft back once the field is empty.
pub fn end_edit(c: &mut Composer, how: EditEnd, window: &mut Window, cx: &mut Context<Composer>) {
    let Some(e) = c.later.editing.take() else { return };
    let empty = c.text(cx).trim().is_empty();
    let (cancel_id, restore) = rules::edit_end(&e, how, empty || how == EditEnd::Sent);
    if let Some(id) = cancel_id { cancel(c, &json!({ "id": id }), true, cx); }
    if let Some(d) = restore { let me = cx.entity(); window.defer(cx, move |window, cx| me.update(cx, |c, cx| if c.text(cx).trim().is_empty() { c.set_text(&d, window, cx); })); }
    cx.notify();
}

// ─── The menu, the picker, scheduling ───

/// What the menu shows now.
pub fn menu(c: &Composer, cx: &App) -> Menu {
    let live = c.meta.running && !c.exited;
    rules::later_menu(&chrono::Local::now(), &Later { empty: c.text(cx).trim().is_empty(), live, warm: c.later.warm, editing: c.later.editing.is_some() })
}

/// Send's chevron: the menu over it; the warmer asked as it opens.
pub fn open_menu(c: &mut Composer, _window: &mut Window, cx: &mut Context<Composer>) {
    load_rows(c, cx);
    show_menu(c, cx);
}

/// The menu, with what is known now (again when the warmer's answer comes while it is open).
fn show_menu(c: &mut Composer, cx: &mut Context<Composer>) {
    let m = menu(c, cx);
    let items: Vec<crundi_core::models::Item> = m.items().into_iter().cloned().collect();
    c.later.menu_open = true;
    c.later.menu_gen += 1;
    let this_gen = c.later.menu_gen;
    cx.notify();
    let me = cx.entity().downgrade();
    let me2 = me.clone();
    // (Opened by a click: the chevron's bounds; by the driver: Send's, whose end is the chevron's.)
    // (Send's arrow is as wide as it is high: the chevron is the rest.)
    let send = c.anchors[2].bounds();
    let chevron = Bounds::new(point(send.origin.x + send.size.height, send.origin.y), size((send.size.width - send.size.height).max(px(1.)), send.size.height));
    let at = if c.later.at.size.width > px(0.) { c.later.at } else if send.size.width > px(0.) { chevron } else { Bounds::new(point(px(800.), px(800.)), size(px(50.), px(28.))) };
    let opts = w::MenuOpts { opener: Some("cc-send".into()), closed: Some(std::rc::Rc::new(move |_, cx| { let _ = me2.update(cx, |c, cx| if c.later.menu_open && c.later.menu_gen == this_gen { c.later.menu_open = false; cx.notify(); }); })), ..Default::default() };
    w::open_menu(cx, w::Placement::Above(at), super::menus::rows_of(&m), opts, move |id, window, cx| {
        let Some(it) = id.parse::<usize>().ok().and_then(|i| items.get(i).cloned()) else { return };
        if it.off { return; }
        let _ = me.update(cx, |c, cx| match it.act {
            Act::Later(tr) => schedule(c, tr, window, cx),
            Act::Pick => { let me = cx.entity(); window.defer(cx, move |window, cx| open_pick(me, window, cx)); }
            _ => {}
        });
    });
}

/// Schedule what is in the field with `trigger`.
pub fn schedule(c: &mut Composer, trigger: Value, _window: &mut Window, cx: &mut Context<Composer>) {
    let text = c.text(cx);
    let project = project_of(c, cx);
    let body = match rules::schedule_body(&text, &project, &c.id, &trigger) {
        Ok(b) => b,
        Err(e) => { c.store.update(cx, |s, cx| s.alert(e, None, cx)); return; }
    };
    let sent = text.trim_end().to_string();
    let had_edit = c.later.editing.clone();
    let me = cx.entity().downgrade();
    crundi_shell::call(cx, move |api| api.post("/api/chat-schedule", &body), move |r, cx| {
        let _ = me.update(cx, |c, cx| match r {
            Ok(v) if v.get("ok").and_then(|o| o.as_bool()) != Some(false) => {
                c.store.update(cx, |s, cx| s.clear_alert(cx));
                // It waits above the field now: left in the field it invites sending it twice.
                let me = cx.entity();
                cx.defer(move |cx| super::in_window(cx, move |window, cx| me.update(cx, |c, cx| {
                    if c.text(cx).trim_end() == sent { c.set_text("", window, cx); }
                    if c.later.editing == had_edit && had_edit.is_some() { end_edit(c, EditEnd::Scheduled, window, cx); } else { load_rows(c, cx); }
                })));
            }
            Ok(v) => { let e = format!("Could not schedule it: {}", Some(s(&v, "error")).filter(|e| !e.is_empty()).unwrap_or_else(|| "the server refused it".into())); c.store.update(cx, |s, cx| s.alert(e, None, cx)); }
            Err(e) => { let e = format!("Could not schedule it: {}", e.trim_end_matches('.')); c.store.update(cx, |s, cx| s.alert(e, None, cx)); }
        });
    });
}

/// The picker's dialog (DS › Dialog with the shared Date and time field).
pub struct Pick {
    composer: WeakEntity<Composer>,
    value: String,
    min: String,
    focus: FocusHandle,
    error: String,
}

fn open_pick(me: Entity<Composer>, window: &mut Window, cx: &mut App) {
    let (value, min) = rules::pick_default(&chrono::Local::now());
    let v = cx.new(|cx| Pick { composer: me.downgrade(), value, min, error: String::new(), focus: cx.focus_handle() });
    // It takes the keys (Esc closes it, Enter schedules), as the web's form does.
    let f = v.read(cx).focus.clone();
    w::modal_pinned(window, cx, px(400.), v.into(), |_, _| {});
    window.focus(&f, cx);
}

impl Pick {
    fn ok(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        match rules::pick_check(&self.value, &chrono::Local::now()) {
            Err(e) => { self.error = e.into(); cx.notify(); }
            Ok(tr) => {
                w::close_dialog(window, cx);
                let _ = self.composer.update(cx, |c, cx| schedule(c, tr, window, cx));
            }
        }
    }
}

impl Render for Pick {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let me = cx.entity().downgrade();
        let field = w::when("cc-pick-at", w::WhenKind::DateTime, &self.value, w::WhenOpts { min: self.min.clone(), ..Default::default() },
            move |t, _, cx| { let _ = me.update(cx, |p, cx| { p.value = t; p.error.clear(); cx.notify(); }); }).full();
        let body = div().flex().flex_col().gap(T::S_2).px(T::S_4).py(T::S_2)
            .child(div().text_size(T::TX_META).font_weight(T::W_500).text_color(T::t2()).child("Date and time"))
            .child(field)
            .when(!self.error.is_empty(), |d| d.child(div().text_size(T::TX_META).text_color(T::bad()).child(self.error.clone())));
        let foot = w::modal_foot()
            .child(w::button("cc-pick-cancel", "Cancel").on_click(|_, window, cx| w::close_dialog(window, cx)))
            .child(w::primary("cc-pick-ok", "Schedule").on_click(cx.listener(|this, _, window, cx| this.ok(window, cx))));
        div().track_focus(&self.focus).flex().flex_col().min_h_0()
            .on_key_down(cx.listener(|this, e: &KeyDownEvent, window, cx| match e.keystroke.key.as_str() {
                "escape" if !e.keystroke.modifiers.modified() => { cx.stop_propagation(); w::close_dialog(window, cx); }
                "enter" if !e.keystroke.modifiers.modified() => { cx.stop_propagation(); this.ok(window, cx); }
                _ => {}
            }))
            .child(w::dialog("cc-pick", w::modal_head("cc-pick-x", "Send later", false, |_, window, cx| w::close_dialog(window, cx)), body, Some(foot.into_any_element())))
    }
}

// ─── The project's list ───

/// "and 2 more" (and the panel's "…"): the project's scheduled messages.
pub fn open_list(c: &mut Composer, cx: &mut Context<Composer>) {
    c.later.list_open = true;
    c.later.list = None;
    load_list(c, cx);
    cx.notify();
}

pub fn close_list(c: &mut Composer, cx: &mut Context<Composer>) { if c.later.list_open { c.later.list_open = false; c.later.list = None; cx.notify(); } }

fn load_list(c: &mut Composer, cx: &mut Context<Composer>) {
    let project = project_of(c, cx);
    let path = format!("/api/chat-schedule?project={}", enc(&project));
    let me = cx.entity().downgrade();
    crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| {
        let _ = me.update(cx, |c, cx| {
            if !c.later.list_open { return; }
            c.later.list = Some(match r.ok().and_then(|d| d.get("items").and_then(|x| x.as_array()).cloned()) {
                Some(items) if items.is_empty() => Err("Nothing scheduled for this project.".into()),
                Some(items) => Ok(items),
                None => Err("Could not load the scheduled messages.".into()),
            });
            cx.notify();
        });
    });
}

/// The list, over the composer's foot (its own card; Esc or × closes it):
/// "Scheduled messages", "For this project", a two-line row each with Cancel.
pub fn list(c: &Composer, cx: &mut Context<Composer>) -> Option<AnyElement> {
    if !c.later.list_open { return None; }
    let now = chrono::Local::now();
    let body: AnyElement = match &c.later.list {
        None => div().px(T::S_2).py(T::S_1).text_size(T::TX_META).text_color(T::t2()).child("Loading\u{2026}").into_any_element(),
        Some(Err(e)) => div().px(T::S_2).pt(px(6.)).pb(T::S_1).text_size(T::TX_META).text_color(T::t2()).child(e.clone()).into_any_element(),
        Some(Ok(items)) => div().flex().flex_col().children(items.iter().enumerate().map(|(i, it)| {
            let it2 = it.clone();
            div().flex().items_center().gap(T::S_2).p(T::S_2).rounded(T::R_ITEM)
                .child(div().flex_none().self_start().mt(T::S_05).text_color(T::t3()).child(w::icon(IconName::Clock, T::IC_ROW)))
                .child(div().flex_1().min_w_0().flex().flex_col()
                    .child(div().truncate().text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child(s(it, "text")))
                    .child(div().truncate().text_size(T::TX_META).text_color(T::t2()).child(rules::list_sub(i, it))))
                .child(when_text(&rules::when_words(it, &now)))
                .child(w::row_icon_button(("cc-slist-x", i), IconName::X, "Cancel this scheduled message").on_click(cx.listener(move |this, _, _, cx| cancel(this, &it2, false, cx))))
        })).into_any_element(),
    };
    // (A press outside or Esc closes it, as the web's popover: no ×.)
    Some(div().id("cc-slist").occlude().on_mouse_down_out(cx.listener(|this, _, _, cx| close_list(this, cx))).flex().flex_col().p(px(6.)).max_h(px(420.)).overflow_y_scroll()
        .bg(T::bg2()).border_1().border_color(T::line_2()).rounded(T::R_CARD).shadow(T::shadow_float())
        .child(div().flex().items_start().gap(T::S_2).pt(px(6.)).px(T::S_2).pb(T::S_2)
            .child(div().flex_1().flex().flex_col()
                .child(div().text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child("Scheduled messages"))
                .child(div().text_size(T::TX_META).text_color(T::t2()).child("For this project")))
)
        .child(body)
        .into_any_element())
}

// ─── The driver ───

pub fn test_ui(c: &mut Composer, name: &str, args: &[String], window: &mut Window, cx: &mut Context<Composer>) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    match name {
        "later-open" => open_menu(c, window, cx),
        "later-reload" => load_rows(c, cx),
        "later-pick" => { let me = cx.entity(); window.defer(cx, move |window, cx| open_pick(me, window, cx)); }
        "later-edit" => { let i: usize = a(0).parse().unwrap_or(0); if let Some(it) = c.later.items.get(i).cloned() { edit(c, &it, window, cx); } }
        "later-cancel" => { let i: usize = a(0).parse().unwrap_or(0); if let Some(it) = c.later.items.get(i).cloned() { cancel(c, &it, false, cx); } }
        "later-list" => open_list(c, cx),
        "later-list-close" => close_list(c, cx),
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

pub fn state(c: &Composer, cx: &App) -> Value {
    let now = chrono::Local::now();
    let rows = |m: Menu| m.items().iter().map(|i| json!({ "title": i.title, "value": i.value, "off": i.off, "desc": i.desc })).collect::<Vec<_>>();
    json!({ "later": {
        "rows": c.later.items.iter().take(3).map(|it| json!({ "id": s(it, "id"), "text": s(it, "text"), "when": rules::when_words(it, &now) })).collect::<Vec<_>>(),
        "more": rules::rows(&c.later.items).1, "warm": c.later.warm,
        "editing": c.later.editing.as_ref().map(|e| json!({ "id": e.id, "draft": e.draft })),
        "menu": rows(menu(c, cx)), "menuOpen": c.later.menu_open, "pickOpen": w::modal_open(cx),
        "list": if !c.later.list_open { Value::Null } else { match &c.later.list {
            None => json!("loading"), Some(Err(e)) => json!(e), Some(Ok(items)) => json!(items.iter().enumerate().map(|(i, it)| json!({ "text": s(it, "text"), "sub": rules::list_sub(i, it) })).collect::<Vec<_>>()),
        } },
    } })
}
