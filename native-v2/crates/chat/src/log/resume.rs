//! The resume chooser (redesign-8-2.md 10, R4 3.4; the web's
//! openSessionChooser, crDraw, crSessionRow, crDrawLong, crWhen): before
//! the launcher starts Claude, which conversation. A dialog of 560: "Open
//! Chat" or "Open Terminal", its line, New session, then "Earlier in this
//! project", a two-line row per conversation (its icon, the last title over
//! "1a2b3c4d · 3h ago · Opus 5.5", "Open elsewhere, opens a copy", the
//! context meter or the size right). A long conversation in a chat goes to
//! the long step first: Back, the title, its gauge, the parked card's note,
//! Compact and resume (primary), Resume. A terminal resumes at once (the
//! CLI asks its own question).
//!
//! Shown only when the list is slow to come (250 ms: then the rows' place
//! says it is loading); a list that failed says why under New session;
//! nothing earlier launches at once, with no dialog. Up and Down move,
//! Enter opens, Esc and × close. Registered as the launcher's chooser
//! (`crundi_workbench::launcher::set_chooser`, F76) at the log's init; drawn
//! in the one modal layer (`w::modal`).

use chrono::{Datelike, TimeZone};
use crundi_core::{gauge::GaugeIn, parked as pkw};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{rc::Rc, time::Duration};

/// The answer: "new" | "resume" | "compact", and the conversation.
#[derive(Clone, Debug, PartialEq)]
pub struct Choice { pub mode: &'static str, pub resume_id: String }

type Done = Rc<dyn Fn(Choice, &mut App)>;

actions!(resume_picker, [PickerTab, PickerBacktab]);

/// The rows the web shows at most.
const MOST: usize = 30;
/// Shown while loading only after this.
const SLOW: Duration = Duration::from_millis(250);

#[derive(Clone, Copy, PartialEq, Debug)]
enum Load { Loading, Failed, Ready }

/// `keyed`: the focus came by the keyboard, and its ring shows (a press or
/// a click shows none, as the web's focusVisible).
struct Dlg { term: bool, list: Vec<Value>, load: Load, error: String, step: Option<usize>, focus: usize, keyed: bool, done: Done }

pub struct Picker { dlg: Option<Dlg>, opening: bool, shown: bool, scroll: ScrollHandle, focus: FocusHandle, last: Option<Choice> }

struct PickerHandle(Entity<Picker>);
impl Global for PickerHandle {}

fn picker(cx: &mut App) -> Entity<Picker> {
    if let Some(h) = cx.try_global::<PickerHandle>() { return h.0.clone(); }
    let p = cx.new(|cx| Picker { dlg: None, opening: false, shown: false, scroll: ScrollHandle::new(), focus: cx.focus_handle(), last: None });
    cx.set_global(PickerHandle(p.clone()));
    p
}

fn s(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }
fn n(v: &Value, k: &str) -> f64 { v.get(k).and_then(|x| x.as_f64()).filter(|f| f.is_finite()).unwrap_or(0.) }
fn now_ms() -> i64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0) }

fn enc(v: &str) -> String { v.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect() }

// ─── The rows' words (pure) ───

/// A row's when, as every client writes it: "just now", "5m ago", "3h ago",
/// then calendar days ("1d ago" is yesterday) up to six, then "11 Dec"
/// ("11 Dec 2025" another year); "" when not known.
pub fn when<Tz: TimeZone>(tz: &Tz, at: i64, now: i64) -> String {
    if at <= 0 { return String::new(); }
    let secs = ((now - at) as f64 / 1000.).max(0.);
    if secs < 60. { return "just now".into(); }
    if secs < 3600. { return format!("{}m ago", (secs / 60.) as i64); }
    if secs < 86400. { return format!("{}h ago", (secs / 3600.) as i64); }
    let (Some(a), Some(t)) = (tz.timestamp_millis_opt(at).earliest(), tz.timestamp_millis_opt(now).earliest()) else { return String::new() };
    let days = t.date_naive().signed_duration_since(a.date_naive()).num_days();
    if days < 7 { return format!("{}d ago", days.max(1)); }
    let m = crundi_core::days::MONTHS[a.month0() as usize];
    if a.year() != t.year() { format!("{} {m} {}", a.day(), a.year()) } else { format!("{} {m}", a.day()) }
}

/// Long (the long step): by the server's `long`, else over 100k tokens.
pub fn is_long(r: &Value) -> bool {
    match r.get("long") { Some(l) if l.is_object() => l.get("tokens").is_some_and(|t| !t.is_null() && t.as_bool() != Some(false) && t.as_f64() != Some(0.)), _ => n(r, "tokens") > 100_000. }
}

/// The row's second line: "1a2b3c4d · 3h ago · Opus 5.5" (the id mono), and whether it says it is open elsewhere.
pub fn sub(r: &Value, now: i64) -> (String, String, bool) {
    let at = [s(r, "updatedAt"), s(r, "lastUsedAt")].iter().find_map(|t| crundi_core::time::parse_iso(t)).map(|t| (t * 1000.) as i64).unwrap_or(0);
    let model = s(r, "modelName");
    let rest = format!(" \u{b7} {}{}", when(&chrono::Local, at, now), if model.is_empty() { String::new() } else { format!(" \u{b7} {model}") });
    (s(r, "id").chars().take(8).collect(), rest, r.get("inUse").and_then(|x| x.as_bool()).unwrap_or(false))
}

/// The row's right: the context meter with tokens, else its size ("12 KB", at least 1).
pub fn size(r: &Value) -> String { format!("{} KB", ((n(r, "sizeBytes") / 1024.).round() as i64).max(1)) }

fn title(r: &Value) -> String { Some(s(r, "title")).filter(|t| !t.is_empty()).unwrap_or_else(|| "Untitled conversation".into()) }

/// The fetch's outcome: the list, or why it failed. A 404 (a server without
/// the list) is nothing earlier, as before.
fn outcome(r: Result<Value, String>) -> (Vec<Value>, String) {
    match r {
        Ok(v) => match v.get("sessions").and_then(|x| x.as_array()) {
            Some(l) => (l.clone(), String::new()),
            None => (vec![], Some(s(&v, "error")).filter(|e| !e.is_empty()).unwrap_or_else(|| "the server answered with no list".into())),
        },
        Err(e) if e == "Not supported by this server" => (vec![], String::new()),
        Err(e) => (vec![], crundi_core::resume::list_error(&e)),
    }
}

/// Register the picker as the launcher's chooser (the log's init).
pub fn init(cx: &mut App) {
    cx.bind_keys([KeyBinding::new("tab", PickerTab, Some("ResumePicker")), KeyBinding::new("shift-tab", PickerBacktab, Some("ResumePicker"))]);
    crundi_workbench::launcher::set_chooser(cx, Rc::new(|project, _skip, term, cx, go| {
        choose(project, term, cx, move |c, cx| go(c.mode, c.resume_id.clone(), cx));
    }));
}

/// A launcher's Chat (or Terminal): which conversation first. False when
/// ignored (loading, or already open). `done` is never called on Cancel.
pub fn choose(project: &str, term: bool, cx: &mut App, done: impl Fn(Choice, &mut App) + 'static) -> bool {
    if project.is_empty() { return false; }
    let p = picker(cx);
    if p.read(cx).opening || p.read(cx).dlg.is_some() { return false; }
    let done: Done = Rc::new(done);
    p.update(cx, |p, _| { p.opening = true; p.shown = false; p.dlg = Some(Dlg { term, list: vec![], load: Load::Loading, error: String::new(), step: None, focus: 0, keyed: false, done }); });
    // Slow to come: the dialog now, its rows' place loading.
    let slow = p.downgrade();
    cx.spawn(async move |cx: &mut AsyncApp| {
        cx.background_executor().timer(SLOW).await;
        let _ = cx.update(|cx| { if slow.upgrade().is_some_and(|p| p.read(cx).opening && !p.read(cx).shown) { show(cx); } });
    }).detach();
    let path = format!("/api/ui-sessions/resumable?project={}", enc(project));
    crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| {
        let p = picker(cx);
        let (list, error) = outcome(r);
        let (shown, gone) = { let p = p.read(cx); (p.shown, p.dlg.is_none()) };
        p.update(cx, |p, _| p.opening = false);
        // Closed while it loaded: nothing more to do.
        if gone { return; }
        // Nothing earlier to pick: the dialog would hold a single button.
        if list.is_empty() && error.is_empty() {
            let c = Choice { mode: "new", resume_id: String::new() };
            let d = p.update(cx, |p, cx| { p.last = Some(c.clone()); cx.notify(); p.dlg.take() });
            if shown { if let Some(win) = cx.active_window().or_else(|| cx.windows().first().copied()) { let _ = win.update(cx, |_, window, cx| w::close_dialog(window, cx)); } }
            if let Some(d) = d { (d.done)(c, cx); }
            return;
        }
        p.update(cx, |p, cx| { if let Some(d) = p.dlg.as_mut() { d.list = list.into_iter().take(MOST).collect(); d.error = error.clone(); d.load = if error.is_empty() { Load::Ready } else { Load::Failed }; } cx.notify(); });
        if !shown { show(cx); }
    });
    true
}

/// The dialog up, the keys in it.
fn show(cx: &mut App) {
    let p = picker(cx);
    p.update(cx, |p, _| { p.shown = true; p.scroll.set_offset(point(px(0.), px(0.))); });
    let Some(win) = cx.active_window().or_else(|| cx.windows().first().copied()) else { return };
    let _ = win.update(cx, |_, window, cx| {
        let fh = p.read(cx).focus.clone();
        let pc = p.clone();
        w::modal_top(window, cx, T::CR_W, T::CR_TOP, p.clone().into(), move |_, cx| { let pc = pc.clone(); cx.defer(move |cx| pc.update(cx, |p, cx| { p.dlg = None; p.shown = false; cx.notify(); })); });
        window.focus(&fh, cx);
    });
}

impl Picker {
    /// The choices in order: New session and the rows; on the long step Back, Compact and resume, Resume.
    fn count(&self) -> usize { match &self.dlg { Some(d) if d.step.is_some() => 3, Some(d) => 1 + if d.load == Load::Ready { d.list.len() } else { 0 }, None => 0 } }

    fn answer(&mut self, c: Choice, window: &mut Window, cx: &mut Context<Self>) {
        let Some(d) = self.dlg.take() else { return };
        self.last = Some(c.clone());
        self.shown = false;
        w::close_dialog(window, cx);
        cx.notify();
        (d.done)(c, cx);
    }

    fn new_session(&mut self, window: &mut Window, cx: &mut Context<Self>) { self.answer(Choice { mode: "new", resume_id: String::new() }, window, cx); }

    /// A row: a long one in a chat goes to the long step.
    fn pick(&mut self, i: usize, window: &mut Window, cx: &mut Context<Self>) {
        let Some(d) = self.dlg.as_mut() else { return };
        let Some(r) = d.list.get(i) else { return };
        if is_long(r) && !d.term { d.step = Some(i); d.focus = 1; cx.notify(); return; }
        let id = s(r, "id");
        self.answer(Choice { mode: "resume", resume_id: id }, window, cx);
    }

    fn long(&mut self, mode: &'static str, window: &mut Window, cx: &mut Context<Self>) {
        let Some(id) = self.dlg.as_ref().and_then(|d| d.step.and_then(|i| d.list.get(i)).map(|r| s(r, "id"))) else { return };
        self.answer(Choice { mode, resume_id: id }, window, cx);
    }

    fn back(&mut self, cx: &mut Context<Self>) {
        if let Some(d) = self.dlg.as_mut() { if let Some(i) = d.step.take() { d.focus = i + 1; } }
        cx.notify();
    }

    fn cancel(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.dlg.take().is_some() && self.shown { w::close_dialog(window, cx); }
        self.shown = false;
        cx.notify();
    }

    fn press(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(d) = self.dlg.as_mut() else { return };
        d.keyed = true;
        let f = d.focus;
        if d.step.is_some() { match f { 0 => self.back(cx), 1 => self.long("compact", window, cx), _ => self.long("resume", window, cx) } }
        else if f == 0 { self.new_session(window, cx) }
        else { self.pick(f - 1, window, cx) }
    }

    /// ↓/↑ and Tab / Shift+Tab, round (the web's crKeys and the sheet's Tab).
    fn step(&mut self, by: i32, cx: &mut Context<Self>) {
        let count = self.count() as i32;
        let Some(d) = self.dlg.as_mut() else { return };
        if count == 0 { return; }
        d.focus = (d.focus as i32 + by).rem_euclid(count) as usize;
        d.keyed = true;
        if d.step.is_none() { self.scroll.scroll_to_item(d.focus); }
        cx.notify();
    }

    fn key(&mut self, ev: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        match ev.keystroke.key.as_str() {
            "down" => self.step(1, cx),
            "up" => self.step(-1, cx),
            "enter" | "space" => self.press(window, cx),
            "escape" => self.cancel(window, cx),
            _ => return,
        }
        cx.stop_propagation();
    }

    fn props(&self) -> Value {
        let Some(d) = &self.dlg else { return Value::Null };
        let now = now_ms();
        let step = d.step.and_then(|i| d.list.get(i));
        json!({ "heading": heading(d.term), "shown": self.shown, "loading": d.load == Load::Loading, "error": d.error, "long": step.is_some(), "focus": d.focus, "keyed": d.keyed,
            "longTitle": step.map(title).unwrap_or_default(),
            "rows": if step.is_some() || d.load != Load::Ready { vec![] } else { d.list.iter().map(|r| { let (id, rest, copy) = sub(r, now);
                json!({ "title": title(r), "sub": format!("{id}{rest}"), "long": is_long(r), "inUse": copy, "right": if n(r, "tokens") > 0. { "meter".to_string() } else { size(r) } }) }).collect::<Vec<_>>() } })
    }
}

fn heading(term: bool) -> &'static str { if term { "Open Terminal" } else { "Open Chat" } }

/// The row's icon in its 16 slot: the chat's own, else the kind's (14, `t2`).
fn row_icon(r: Option<&Value>, fallback: IconName) -> AnyElement {
    let ic = r.and_then(|r| r.get("icon")).filter(|i| i.get("name").and_then(|n| n.as_str()).is_some_and(|n| !n.is_empty()));
    let inner = match ic {
        Some(i) => w::chat_icon(&s(i, "name"), &s(i, "color"), 13),
        None => div().text_color(T::t2()).child(w::icon(fallback, T::CR_IC)).into_any_element(),
    };
    div().flex_none().w(T::CR_LEAD).flex().justify_center().child(inner).into_any_element()
}

/// A chooser row (`.shl-cr__row`, a two-line row that grows with a long title).
fn row(id: SharedString, focused: bool, icon: AnyElement, name: String, second: AnyElement, right: Option<AnyElement>, on: impl Fn(&mut Picker, &mut Window, &mut Context<Picker>) + 'static, cx: &mut Context<Picker>) -> AnyElement {
    // (Its ring drawn over it, inside: no room taken from the row's 48.)
    div().id(id).relative().flex().flex_none().items_center().gap(T::S_2).w_full().min_h(T::H_ROW).px(T::S_2).py(T::GAP_6).rounded(T::R_ITEM).cursor_pointer()
        .when(focused, |d| d.child(div().absolute().inset_0().rounded(T::R_ITEM).border_2().border_color(T::accent())))
        .hover(|d| d.bg(T::bg3())).active(|d| d.bg(T::bg3()))
        .child(icon)
        .child(div().flex_1().min_w_0().flex().flex_col()
            .child(div().text_size(T::TX).line_height(relative(T::LH)).font_weight(T::W_500).text_color(T::t1()).child(name))
            .child(second))
        .children(right.map(|r| div().flex_none().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t2()).child(r)))
        .on_click(cx.listener(move |p, _, window, cx| on(p, window, cx)))
        .into_any_element()
}

impl Render for Picker {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let Some(d) = &self.dlg else { return div().into_any_element() };
        let (term, focus, load) = (d.term, if d.keyed { d.focus } else { usize::MAX }, d.load);
        let now = now_ms();
        let x = w::icon_button("cr-x", IconName::X, "Close").on_click(cx.listener(|p, _, w, cx| p.cancel(w, cx)));
        let body = match d.step.and_then(|i| d.list.get(i).cloned()) {
            // The long step: the same choices as the parked card, in the card's words.
            Some(r) => {
                let g = GaugeIn { tokens: n(&r, "tokens"), window: n(&r, "window"), compact_at: n(&r, "compactAt"), model_name: s(&r, "modelName") };
                // (The DS ring, round the button and outside it: nothing moves when it shows.)
                let ring = |i: usize, b: AnyElement| div().relative().child(b).when(focus == i, |d| d.child(w::looks::ring_box(T::R_CTL)));
                let copy = r.get("inUse").and_then(|x| x.as_bool()).unwrap_or(false);
                div().flex().flex_col().px(T::S_3).pb(T::S_1)
                    .child(div().flex().child(ring(0, w::small_button("cr-back", "Back to the list", Some(IconName::ArrowLeft), w::Kind::Ghost).tooltip("Back to the list")
                        .on_click(cx.listener(|p, _, _, cx| p.back(cx))).into_any_element())).ml(-T::S_2))
                    .child(div().flex().items_center().gap(T::GAP_6).mt(T::S_2).text_size(T::TX).line_height(relative(T::LH)).font_weight(T::W_500).text_color(T::t1())
                        .children(r.get("icon").filter(|i| i.get("name").is_some()).map(|i| w::chat_icon(&s(i, "name"), &s(i, "color"), 13)))
                        .child(div().min_w_0().child(title(&r))))
                    .child(div().mt(T::S_3).child(w::gauge("cr-gauge", &crundi_core::gauge::model(&g), false)))
                    .child(div().mt(T::S_2).text_size(T::TX_DESC).line_height(relative(1.45)).text_color(T::t2())
                        .child(StyledText::new(format!("{}{}", pkw::LEAD, pkw::NOTE_CHAT)).with_highlights([(0..pkw::LEAD.len(), HighlightStyle { color: Some(T::warn()), ..Default::default() })])))
                    .when(copy, |d| d.child(div().mt(T::S_2).text_size(T::TX_DESC).line_height(relative(1.45)).text_color(T::t2()).child("Open elsewhere, opens a copy")))
                    .child(div().flex().flex_wrap().gap(T::S_2).mt(T::S_3)
                        .child(ring(1, w::small_button("cr-compact", pkw::Act::Compact.label(), None, w::Kind::Primary).on_click(cx.listener(|p, _, w, cx| p.long("compact", w, cx))).into_any_element()))
                        .child(ring(2, w::small_button("cr-resume", pkw::Act::Resume.label(), Some(IconName::Play), w::Kind::Default).on_click(cx.listener(|p, _, w, cx| p.long("resume", w, cx))).into_any_element())))
                    .into_any_element()
            }
            None => {
                let mut list = div().id("cr-list").flex().flex_col().overflow_y_scroll().track_scroll(&self.scroll).px(T::S_1)
                    .child(row("cr-new".into(), focus == 0, row_icon(None, IconName::Plus), "New session".into(),
                        div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t2()).child("Start a fresh conversation").into_any_element(), None, |p, w, cx| p.new_session(w, cx), cx));
                let wait = |d: Stateful<Div>| d.flex().items_center().gap(T::S_2).p(T::S_3).text_size(T::TX_DESC).line_height(relative(1.45)).text_color(T::t2());
                match load {
                    Load::Loading => list = list.child(wait(div().id("cr-wait")).role(Role::Status).child(w::spinner(T::SPIN)).child("Loading earlier conversations")),
                    Load::Failed => list = list.child(wait(div().id("cr-wait")).role(Role::Alert).child(format!("Could not load earlier conversations: {}", d.error))),
                    Load::Ready => {
                        list = list.child(div().px(T::S_3).pt(T::S_3).pb(T::S_1).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child("Earlier in this project"));
                        for (i, r) in d.list.clone().into_iter().enumerate() {
                            let (id, rest, copy) = sub(&r, now);
                            // The id in mono, then the rest (`.ds-mono` in the web's line).
                            let second = div().flex().flex_wrap().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t2())
                                .child(div().font_family(T::MONO_DS).child(id))
                                .child(div().whitespace_nowrap().child(rest))
                                .when(copy, |d| d.child(div().whitespace_nowrap().child(" \u{b7} Open elsewhere, opens a copy")));
                            let right = if n(&r, "tokens") > 0. {
                                w::ctx_meter(("cr-ctx", i), w::Ctx { tokens: Some(n(&r, "tokens")), window: n(&r, "window"), compact_at: n(&r, "compactAt"), raised_from: 0. }, false)
                            } else { div().child(size(&r)).into_any_element() };
                            list = list.child(row(SharedString::from(format!("cr-{i}")), focus == i + 1, row_icon(Some(&r), IconName::MessageSquare), title(&r), second.into_any_element(), Some(right), move |p, w, cx| p.pick(i, w, cx), cx));
                        }
                    }
                }
                div().flex().flex_col().min_h_0()
                    .child(div().px(T::S_3).pb(T::S_2).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t2()).child("A new conversation, or an earlier one from this project"))
                    .child(list)
                    .into_any_element()
            }
        };
        div().track_focus(&self.focus).key_context("ResumePicker").capture_key_down(cx.listener(|p, ev, w, cx| p.key(ev, w, cx)))
            .on_action(cx.listener(|p, _: &PickerTab, _, cx| p.step(1, cx)))
            .on_action(cx.listener(|p, _: &PickerBacktab, _, cx| p.step(-1, cx)))
            .relative().flex().flex_col().w_full()
            .child(div().pl(T::S_3).pr(T::S_8 + T::S_2).pt(T::S_05).pb(T::S_1).text_size(T::TX).line_height(relative(T::LH)).font_weight(T::W_500).text_color(T::t1()).child(heading(term)))
            .child(div().absolute().top(-T::S_1).right_0().child(x)) // (8 from the dialog's edges, as the web's .shl-cr__x: in the card's 12 and 8.)
            .child(body)
            .into_any_element()
    }
}

/// The driver: the picker's buttons, and `resume-open [skip] [term]` (as a launcher would open it).
pub fn act(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let p = picker(cx);
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    match name {
        "resume-open" => {
            let project = crundi_shell::project(cx);
            let ok = choose(&project, a(1) == "term", cx, |_, _| {});
            return Some(json!({ "ok": ok }));
        }
        "resume-new" => p.update(cx, |p, cx| p.new_session(window, cx)),
        "resume-pick" => { let i = a(0).parse().unwrap_or(0); p.update(cx, |p, cx| p.pick(i, window, cx)) }
        "resume-compact" => p.update(cx, |p, cx| p.long("compact", window, cx)),
        "resume-full" => p.update(cx, |p, cx| p.long("resume", window, cx)),
        "resume-back" => p.update(cx, |p, cx| p.back(cx)),
        "resume-cancel" => p.update(cx, |p, cx| p.cancel(window, cx)),
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

/// The picker's state (Null while closed) and the last answer.
pub fn state(cx: &App) -> Value {
    match cx.try_global::<PickerHandle>() {
        Some(h) => { let p = h.0.read(cx); json!({ "picker": p.props(), "chosen": p.last.as_ref().map(|c| json!({ "mode": c.mode, "resumeId": c.resume_id })) }) }
        None => json!({ "picker": Value::Null, "chosen": Value::Null }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[::core::prelude::v1::test]
    fn the_fetch_outcome() {
        let v = json!({ "ok": true, "sessions": [{ "id": "aaaa1111-x", "title": "Docs", "updatedAt": "2026-01-01T00:00:00Z", "tokens": 38100 }] });
        assert_eq!(outcome(Ok(v)).0.len(), 1);
        let (l, e) = outcome(Err("Not supported by this server".into()));
        assert!(l.is_empty() && e.is_empty(), "a server without the list: nothing earlier");
        let (l, e) = outcome(Ok(json!({ "ok": false, "error": "No such project" })));
        assert!(l.is_empty() && e == "No such project", "a refusal is the failed state, never nothing earlier");
        assert_eq!((heading(false), heading(true)), ("Open Chat", "Open Terminal"));
    }

    #[::core::prelude::v1::test]
    fn when_words_as_every_clients() {
        let tz = chrono::FixedOffset::east_opt(0).unwrap();
        let now = tz.with_ymd_and_hms(2026, 12, 24, 12, 0, 0).unwrap().timestamp_millis();
        let ago = |ms: i64| when(&tz, now - ms, now);
        assert_eq!([ago(30_000), ago(5 * 60_000), ago(3 * 3_600_000)], ["just now", "5m ago", "3h ago"]);
        // Calendar days: 13 hours back over midnight is "1d ago".
        assert_eq!(when(&tz, tz.with_ymd_and_hms(2026, 12, 23, 23, 0, 0).unwrap().timestamp_millis(), tz.with_ymd_and_hms(2026, 12, 24, 1, 0, 0).unwrap().timestamp_millis()), "2h ago", "under a day: hours, over midnight too");
        assert_eq!(when(&tz, tz.with_ymd_and_hms(2026, 12, 23, 11, 0, 0).unwrap().timestamp_millis(), now), "1d ago");
        assert_eq!(when(&tz, tz.with_ymd_and_hms(2026, 12, 18, 12, 0, 0).unwrap().timestamp_millis(), now), "6d ago");
        assert_eq!(when(&tz, tz.with_ymd_and_hms(2026, 12, 11, 9, 0, 0).unwrap().timestamp_millis(), now), "11 Dec");
        assert_eq!(when(&tz, tz.with_ymd_and_hms(2025, 12, 11, 9, 0, 0).unwrap().timestamp_millis(), now), "11 Dec 2025");
        assert_eq!(when(&tz, 0, now), "");
    }

    #[::core::prelude::v1::test]
    fn rows_words_long_and_size() {
        assert!(is_long(&json!({ "tokens": 123_900 })));
        assert!(!is_long(&json!({ "tokens": 42_000 })));
        assert!(is_long(&json!({ "tokens": 10, "long": { "tokens": true } })), "the server's word wins");
        assert!(!is_long(&json!({ "tokens": 200_000, "long": { "tokens": false } })));
        assert_eq!([size(&json!({ "sizeBytes": 12_800 })), size(&json!({}))], ["13 KB", "1 KB"]);
        let (id, rest, copy) = sub(&json!({ "id": "1a2b3c4d-9", "modelName": "Opus 5.5", "inUse": true }), 0);
        assert_eq!((id.as_str(), rest.as_str(), copy), ("1a2b3c4d", " \u{b7}  \u{b7} Opus 5.5", true));
        assert_eq!(title(&json!({})), "Untitled conversation");
    }
}
