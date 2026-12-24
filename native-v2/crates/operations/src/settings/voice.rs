//! Voice assistant: Cru on this server, and on this device (docs/build/
//! redesign-8-4b.md 16.4; the web's crundi-settings-cru.js). Each row saves at
//! once; the limits and the keys have a Save of their own, since they are
//! typed. Its larger parts are entities of their own: whose voice Cru acts on
//! (speaker.rs), what wakes it (wakeups.rs), what it remembers (memory.rs).

mod memory;
mod spend;
mod voices;

use super::{frame, pages::PageView, speaker::{self, Speaker}, wakeups::{self, Wakes}};
use crate::{compat::AreaEvent, ptt, services::kit as net, skills::{kit::{self, arr, n, s, strs, t, Held, Hold}, sheet}};
use crundi_theme::{Ico, T};
use crundi_widgets::{self as w, IconName};
use gpui::{prelude::FluentBuilder as _, *};
use memory::Memory;
use serde_json::{json, Map, Value};
use voices::Voices;

const KEPT: &str = "Set. Leave empty to keep it";
/// (the server's name, whether it is set, the row's name, its line)
const KEYS: [(&str, &str, &str, &str); 3] = [
    ("anthropicKey", "anthropicKeySet", "Claude API key", ""),
    ("deepgramKey", "deepgramKeySet", "Deepgram key", "Listening and speaking."),
    ("anthropicAdminKey", "anthropicAdminKeySet", "Anthropic Admin key", "Optional: only to show what the whole account used."),
];
const HOLD_IT: &str = "Hold it anywhere in Crundi and talk.";

/// A choice of numbers: the server's name, the row's, its line, the choices, the words of one.
type Numbers = (&'static str, &'static str, &'static str, &'static [f64], fn(f64) -> String);
const IDLE: Numbers = ("cliIdleMinutes", "Stop Claude Code after", "Your next message starts it again, in the same conversation.", &[5., 10., 15., 30., 60., 120.], |v| format!("{} minutes idle", kit::num(v)));
const SPEED: Numbers = ("speechRate", "Talking speed", "", &[0.85, 1., 1.15, 1.3, 1.5], speed);
const VOLUME: Numbers = ("volume", "Volume", "On every device. Or say louder or quieter.", &[25., 40., 55., 70., 85., 100.], |v| format!("{}%", kit::num(v)));
const PAUSE: Numbers = ("pauseMs", "Pause before sending", "How long you may stop to think.", &[1500., 2000., 2500., 3000., 4000.], |v| format!("{} seconds", kit::num(v / 1000.)));
const CLOSE: Numbers = ("screenCloseSeconds", "Close the voice screen after", "Hey Cru opens it again.", &[30., 45., 60., 120., 300.], |v| format!("{} of silence", secs(v)));

pub(super) fn speed(v: f64) -> String { if (v - 1.).abs() < 0.001 { "Normal".into() } else { format!("{}x", kit::num((v * 100.).round() / 100.)) } }
fn secs(v: f64) -> String {
    let v = v.max(0.) as i64;
    if v < 60 { format!("{v} seconds") } else if v % 60 > 0 { format!("{} min {} s", v / 60, v % 60) } else { format!("{} minute{}", v / 60, if v == 60 { "" } else { "s" }) }
}
fn effort(e: &str) -> String { match e { "low" => "Low", "medium" => "Medium", "high" => "High", "xhigh" => "Extra high", "max" => "Max", e => e }.into() }

pub struct Voice {
    pub(self) hold: Hold,
    /// `/api/voice/settings`.
    pub(self) set: Value,
    /// The brains, compared.
    stats: Vec<Value>,
    pub(self) voices: Voices,
    pub(self) voices_busy: Option<SharedString>,
    /// The four boxes of the limits, what is saved of them, what is wrong with them.
    limits: [Entity<w::InputState>; 4],
    stood: [String; 4],
    wrong: [&'static str; 4],
    keys: [Entity<w::InputState>; 3],
    /// Which of them the server has, as their boxes say.
    kept: [bool; 3],
    speaker: Entity<Speaker>,
    wakes: Entity<Wakes>,
    memory: Entity<Memory>,
    /// Push to talk takes the next keys as its own.
    taking: Option<FocusHandle>,
    _subs: Vec<Subscription>,
}

thread_local! { static PAGE: std::cell::RefCell<WeakEntity<Voice>> = std::cell::RefCell::new(WeakEntity::new_invalid()); }

/// What another area draws here (`voice-device`) is not as it was.
pub fn heard(cx: &mut App) { let _ = PAGE.with(|p| p.borrow().clone()).update(cx, |_, cx| cx.notify()); }

impl Voice {
    fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let mut subs = vec![];
        let limits = std::array::from_fn(|i| {
            let e = cx.new(|cx| w::InputState::new(window, cx).placeholder(if spend::BOXES[i].2 { "" } else { "No limit" }));
            subs.push(cx.subscribe_in(&e, window, move |p: &mut Self, _, e: &w::InputEvent, window, cx| match e {
                w::InputEvent::Change => { p.wrong[i] = ""; cx.notify(); }
                w::InputEvent::PressEnter { .. } => { let me = cx.entity(); window.defer(cx, move |_, cx| save_limits(&me, cx)); }
                _ => {}
            }));
            e
        });
        let keys = std::array::from_fn(|_| {
            let e = cx.new(|cx| w::secret_state(w::InputState::new(window, cx).placeholder("Not set")));
            subs.push(cx.subscribe_in(&e, window, |_, _, e: &w::InputEvent, window, cx| match e {
                w::InputEvent::Change => cx.notify(),
                w::InputEvent::PressEnter { .. } => { let me = cx.entity(); window.defer(cx, move |_, cx| save_keys(&me, cx)); }
                _ => {}
            }));
            e
        });
        let (speaker, wakes, memory) = (cx.new(|_| Speaker::new()), cx.new(|_| Wakes::new()), cx.new(|cx| Memory::new(window, cx)));
        // A part that was not there is there now.
        subs.push(cx.observe(&speaker, |_, _, cx| cx.notify()));
        subs.push(cx.observe(&wakes, |_, _, cx| cx.notify()));
        Voice { hold: Hold::new("the voice assistant"), set: Value::Null, stats: vec![], voices: Voices::new(), voices_busy: None, limits, stood: Default::default(), wrong: [""; 4], keys, kept: [false; 3], speaker, wakes, memory, taking: None, _subs: subs }
    }

    fn take(&mut self, v: &Value) -> bool {
        let was = self.set.clone();
        match (&mut self.set, v) { (Value::Object(o), Value::Object(v)) => o.extend(v.iter().filter(|(k, _)| *k != "ok").map(|(k, v)| (k.clone(), v.clone()))), (o, v) => *o = v.clone() }
        was != self.set
    }
    /// One row of it, saved at once: `row` shows `shown` meanwhile.
    pub(self) fn put(me: &Entity<Self>, row: impl Into<SharedString>, shown: Value, body: Value, cx: &mut App) {
        let back = me.downgrade();
        kit::save(me, row, shown, move |api| api.post("/api/voice/settings", &body), move |p, v, cx| { p.take(&v); fill(&back, cx); }, cx);
    }
    fn typed(&self, cx: &App) -> [String; 4] { std::array::from_fn(|i| self.limits[i].read(cx).value().trim().to_string()) }
    fn key(&self, i: usize, cx: &App) -> String { self.keys[i].read(cx).value().trim().to_string() }
    fn away(&self) -> (bool, Vec<String>) { let a = &self.set["away"]; (self.hold.on("away", t(a, "on")), arr(&self.set, "awayClasses").iter().map(|c| s(c, "id")).filter(|id| self.hold.on(&format!("away:{id}"), strs(a, "allow").contains(id))).collect()) }
    fn dirty(&self, cx: &App) -> bool { self.speaker.read(cx).recording() || self.typing(cx) }
    fn typing(&self, cx: &App) -> bool { self.typed(cx) != self.stood || (0..3).any(|i| !self.key(i, cx).is_empty()) }
}

/// The boxes show what is saved, where nothing is typed.
fn fill(me: &WeakEntity<Voice>, cx: &mut App) {
    let me = me.clone();
    cx.defer(move |cx| kit::with_window(cx, move |window, cx| {
        let _ = me.update(cx, |p, cx| {
            let typed = p.typed(cx);
            for i in 0..4 {
                let now = spend::shown(&p.set, i);
                if typed[i] == p.stood[i] && typed[i] != now { p.limits[i].update(cx, |e, cx| e.set_value(now.clone(), window, cx)); }
                p.stood[i] = now;
            }
            for (i, k) in KEYS.iter().enumerate() { let kept = t(&p.set, k.1); if p.kept[i] != kept { p.kept[i] = kept; p.keys[i].update(cx, |e, cx| e.set_placeholder(if kept { KEPT } else { "Not set" }, window, cx)); } }
        });
    }));
}

/// What was typed goes back to what is saved.
fn forget(me: &Entity<Voice>, cx: &mut App) {
    let me = me.downgrade();
    cx.defer(move |cx| kit::with_window(cx, move |window, cx| {
        let _ = me.update(cx, |p, cx| {
            for i in 0..4 { let v = p.stood[i].clone(); p.limits[i].update(cx, |e, cx| e.set_value(v, window, cx)); }
            for e in &p.keys { e.update(cx, |e, cx| e.set_value("", window, cx)); }
            p.wrong = [""; 4];
            cx.notify();
        });
    }));
}

fn load(me: &Entity<Voice>, cx: &mut App) {
    let back = me.downgrade();
    kit::read(me, |api| api.get("/api/voice/settings"), move |p, v, cx| { let new = p.take(&v); fill(&back, cx); let me = cx.entity(); cx.defer(move |cx| voices_named(&me, cx)); new }, cx);
    compare(me, cx);
    speaker::load_into(&me.read(cx).speaker.clone(), cx);
    wakeups::load(&me.read(cx).wakes.clone(), cx);
    memory::load(&me.read(cx).memory.clone(), cx);
}

/// The voice in use, by its name.
fn voices_named(me: &Entity<Voice>, cx: &mut App) { if !s(&me.read(cx).set, "ttsVoice").is_empty() { voices::load(me, cx); } }

/// What each brain took and cost (an older server says nothing of it).
fn compare(me: &Entity<Voice>, cx: &mut App) {
    let me = me.downgrade();
    net::go(cx, |api| api.get("/api/voice/brain-stats"), move |r, cx| {
        let l: Vec<Value> = r.ok().filter(|v| v["ok"] == true).map(|v| arr(&v, "stats").into_iter().cloned().collect()).unwrap_or_default();
        let _ = me.update(cx, |p, cx| if p.stats != l { p.stats = l; cx.notify(); });
    });
}

/// Save limits: nothing goes while one of them is wrong.
fn save_limits(me: &Entity<Voice>, cx: &mut App) {
    if me.read(cx).hold.busy("save-limits") { return; }
    let typed = me.read(cx).typed(cx);
    let wrong: [&'static str; 4] = std::array::from_fn(|i| spend::wrong(i, &typed[i]));
    me.update(cx, |p, cx| if p.wrong != wrong { p.wrong = wrong; cx.notify(); });
    if wrong.iter().any(|w| !w.is_empty()) { return; }
    let (body, back) = (spend::body(&typed), me.downgrade());
    kit::save(me, "save-limits", Value::Null, move |api| api.post("/api/voice/settings", &body), move |p, v, cx| { p.take(&v); p.stood = typed; fill(&back, cx); net::ok(cx, "Limits saved"); }, cx);
}

/// Save keys: only those that were typed. The limits stay as they are, saved or being typed.
fn keys_body(keys: [String; 3]) -> Map<String, Value> { KEYS.iter().zip(keys).filter(|(_, v)| !v.is_empty()).map(|(k, v)| (k.0.to_string(), json!(v))).collect() }
fn save_keys(me: &Entity<Voice>, cx: &mut App) {
    if me.read(cx).hold.busy("save-keys") { return; }
    let p = me.read(cx);
    let body = keys_body(std::array::from_fn(|i| p.key(i, cx)));
    if body.is_empty() { return net::info(cx, "Type a key to change it"); }
    let back = me.downgrade();
    kit::save(me, "save-keys", Value::Null, move |api| api.post("/api/voice/settings", &Value::Object(body)), move |p, v, cx| {
        p.take(&v);
        p.voices.list = None;
        net::ok(cx, "Keys saved");
        let keys = p.keys.clone();
        cx.defer(move |cx| kit::with_window(cx, move |window, cx| for e in keys { e.update(cx, |e, cx| e.set_value("", window, cx)); }));
        fill(&back, cx);
    }, cx);
}

impl Held for Voice {
    fn hold(&self) -> &Hold { &self.hold }
    fn hold_mut(&mut self) -> &mut Hold { &mut self.hold }
    fn choose(me: &Entity<Self>, name: &str, v: &str, window: &mut Window, cx: &mut App) -> bool {
        if !me.read(cx).hold.ready() { return false; }
        let on = v == "true";
        match name {
            "brain" => { Voice::put(me, "brain", json!(v), json!({ "brain": v }), cx); compare(me, cx); }
            "model" | "effort" => { let mut b = Map::new(); b.insert(name.into(), json!(v)); Voice::put(me, name.to_string(), json!(v), b.into(), cx); }
            "cliIdleMinutes" | "speechRate" | "volume" | "pauseMs" | "screenCloseSeconds" => {
                let Ok(x) = v.parse::<f64>() else { return false };
                let mut b = Map::new();
                // (Whole numbers as such: the server wants an integer.)
                b.insert(name.into(), if x.fract() == 0. { json!(x as i64) } else { json!(x) });
                Voice::put(me, name.to_string(), json!(v), b.into(), cx);
            }
            "adminMode" => Voice::put(me, "adminMode", json!(on), json!({ "adminMode": on }), cx),
            _ if name == "away" || name.starts_with("away:") => {
                let (mut all, mut allow) = me.read(cx).away();
                match name.strip_prefix("away:") { None => all = on, Some(id) => { if !all { return true; } allow.retain(|x| x != id); if on { allow.push(id.into()); } } }
                Voice::put(me, name.to_string(), json!(on), json!({ "away": { "on": all, "allow": allow } }), cx);
            }
            "stop" => {
                let me = me.downgrade();
                kit::sure("Stop everything Cru does on its own?", "Its tickers, triggers and jobs pause until they are switched on again.", "Stop everything", true, |api| api.post("/api/voice/away/stop", &json!({ "everything": true })), move |d, cx| {
                    net::ok(cx, &format!("Stopped: {} wake-ups and {} jobs paused", n(&d, "wakeupsPaused"), n(&d, "jobsPaused")));
                    let wakes = me.update(cx, |p, cx| { if p.set["away"].is_object() { p.set["away"]["on"] = json!(false); } cx.notify(); p.wakes.clone() });
                    if let Ok(e) = wakes { wakeups::load(&e, cx); }
                }, window, cx);
            }
            "voices" => { me.update(cx, |p, cx| { p.voices.open = true; p.voices.scroll = ScrollHandle::new(); cx.notify(); }); frame_changed(cx); voices::load(me, cx); }
            "save-limits" => save_limits(me, cx),
            "save-keys" => save_keys(me, cx),
            "ptt" => {
                let f = cx.focus_handle();
                window.focus(&f, cx);
                me.update(cx, |p, cx| { p.taking = Some(f); cx.notify(); });
            }
            "ptt-usual" => { ptt::set(None); me.update(cx, |p, cx| { p.taking = None; cx.notify(); }); }
            _ => return voices::choose(me, name, v, cx),
        }
        true
    }
}

/// The step's name stands in the frame's bar: it draws again.
fn frame_changed(cx: &mut App) { frame::ent(cx).update(cx, |_, cx| cx.notify()); }

impl Voice {
    fn numbers(&self, cx: &Context<Self>, r: Numbers, now: f64) -> w::SetRow { kit::pick_row(self, cx, r.0, r.1, r.2, kit::numbers(r.3, now, r.4), &kit::num(now), false) }

    fn brain(&self, cx: &Context<Self>) -> kit::Part {
        let v = &self.set;
        let models = arr(v, "models");
        let (brain, model) = (s(v, "brain"), self.hold.text("model", &s(v, "model")));
        let mut card = w::list_card();
        if !brain.is_empty() { card = card.row(kit::pick_row(self, cx, "brain", "Brain", "Each keeps a conversation of its own.", vec![("api".into(), "Claude API".into()), ("claude-code".into(), "Claude Code".into())], &brain, false)); }
        card = card.row(kit::pick_row(self, cx, "model", "Model", "From the next conversation.", models.iter().map(|m| (s(m, "id"), s(m, "label").into())).collect(), &model, false));
        if !strs(v, "efforts").is_empty() && !s(v, "effort").is_empty() {
            let own = models.iter().find(|m| s(m, "id") == model).map(|m| strs(m, "efforts")).filter(|l| !l.is_empty()).unwrap_or_else(|| strs(v, "efforts"));
            card = card.row(kit::pick_row(self, cx, "effort", "Effort", "Lower is quicker and costs less. From the next answer.", own.into_iter().map(|e| { let l = effort(&e); (e, l.into()) }).collect(), &s(v, "effort"), false));
        }
        if !brain.is_empty() { card = card.row(self.numbers(cx, IDLE, n(v, "cliIdleMinutes"))); }
        let part = kit::part("st-brain", "Brain").child(card);
        if brain.is_empty() || self.stats.is_empty() { return part; }
        let mut c = w::list_card();
        for (i, g) in self.stats.iter().enumerate() { let (label, desc, value) = compared(g, &models); c = c.row(w::set_row(("brain", i), label).desc(desc).value(value)); }
        part.child(c).words("The median turn and what one costs. Claude Code\u{2019}s are list prices, to compare: your subscription pays them.")
    }

    fn talk(&self, cx: &Context<Self>) -> kit::Part {
        let v = &self.set;
        let or = |k: &str, d: f64| match n(v, k) { x if x > 0. => x, _ => d };
        let mut card = w::list_card().row(w::set_row("row-voices", "Voice").value(self.voices.named(&s(v, "ttsVoice"))).go(kit::act(cx, "voices", ""))).row(self.numbers(cx, SPEED, or("speechRate", 1.)));
        if v["volume"].is_number() { card = card.row(self.numbers(cx, VOLUME, n(v, "volume"))); }
        card = card.row(self.numbers(cx, PAUSE, or("pauseMs", 2000.)));
        if n(v, "screenCloseSeconds") > 0. { card = card.row(self.numbers(cx, CLOSE, n(v, "screenCloseSeconds"))); }
        kit::part("st-voice", "Voice").child(card)
    }

    fn may(&self, cx: &Context<Self>) -> Option<kit::Part> {
        let v = &self.set;
        let (mut card, mut any) = (w::list_card(), false);
        if !v["adminMode"].is_null() {
            any = true;
            card = card.row(kit::switch_row(self, cx, "adminMode", "Admin mode", if v["adminCapable"] == false { "Needs Sonnet or above: choose another model first." } else { "Any command on this server as the Crundi user, without asking, also on its own. Every command is logged. A spoken one only in your voice." }, t(v, "adminMode"), false));
        }
        if v["away"].is_object() && v["awayClasses"].is_array() {
            any = true;
            let (on, allow) = self.away();
            card = card.row(kit::switch_row(self, cx, "away", "On its own", "With nobody talking to it (a wake-up, a job it took on), Cru may do what is on below without asking. The rest comes to your phone.", on, false));
            for c in arr(v, "awayClasses") { let id = s(c, "id"); card = card.row(kit::In(kit::switch_row(self, cx, format!("away:{id}"), s(c, "label"), "", allow.contains(&id), !on))); }
            card = card.row(w::set_row("row-stop", "Stop everything").desc("Switches this off, pauses every ticker, trigger and job of Cru\u{2019}s, and drops its questions.").control(kit::button(self, cx, "stop", "Stop", w::Kind::Danger, false, Some(IconName::Square), false)));
        }
        any.then(|| kit::part("st-may", "What Cru may do").child(card))
    }

    fn spending(&self, cx: &Context<Self>) -> kit::Part {
        let mut card = w::list_card();
        for (i, (_, label, day)) in spend::BOXES.iter().enumerate() {
            let f = w::invalid(w::input(&self.limits[i]), !self.wrong[i].is_empty());
            let f = if *day { f } else { f.suffix(div().flex_none().text_color(T::t3()).child("$ a month")) };
            card = card.row(w::set_row(("limit", i), *label).desc(spend::line(&self.set, i)).error(self.wrong[i]).field(f));
        }
        let reached = spend::reached(&self.set);
        kit::part("st-spend", "Spending limits").some((!reached.is_empty()).then(|| w::notice("reached", w::Tone::Warn, format!("This month\u{2019}s limit of {reached} is reached"))))
            .child(card).some(said(self.hold.wrong("save-limits"))).child(kit::acts().justify_end().child(kit::button(self, cx, "save-limits", "Save limits", w::Kind::Default, false, None, false)))
    }

    fn keys(&self, cx: &Context<Self>) -> kit::Part {
        let mut card = w::list_card();
        for (i, k) in KEYS.iter().enumerate() { card = card.row(w::set_row(("key", i), k.2).desc(k.3).stack().control(w::secret_field(&self.keys[i]).font_family(T::MONO_DS))); }
        kit::part("st-keys", "Keys").child(card).some(said(self.hold.wrong("save-keys"))).child(kit::acts().justify_end().child(kit::button(self, cx, "save-keys", "Save keys", w::Kind::Default, false, None, false)))
    }

    fn here(&self, window: &mut Window, cx: &mut Context<Self>) -> kit::Part {
        let taking = self.taking.is_some();
        let row = w::set_row("row-ptt", "Push to talk").desc(if taking { "Press the keys you want. Esc keeps the old ones." } else { HOLD_IT }).value(ptt::label(&ptt::get()))
            .control(kit::ctls().child(kit::button(self, cx, "ptt", "Change", w::Kind::Default, true, None, taking)).child(w::row_icon_button("ptt-usual", IconName::RotateCcw, "Back to the usual keys").on_click(kit::press(cx, "ptt-usual", ""))));
        let card = div().w_full().when_some(self.taking.clone(), |d, f| d.track_focus(&f).on_key_down(cx.listener(|p, e: &KeyDownEvent, _, cx| {
            match ptt::capture(&e.keystroke) { ptt::Capture::Wait => {} ptt::Capture::Cancel => p.taking = None, ptt::Capture::Set(k) => { ptt::set(Some(&k)); p.taking = None; } }
            cx.stop_propagation();
            cx.notify();
        }))).child(w::list_card().row(row));
        let mut part = kit::part("st-here", "On this device").child(card);
        for e in crate::compat::settings_parts(window, cx, "voice-device") { part = part.child(e); }
        part
    }
}

/// Why a Save did not take, under what it saves.
fn said(why: SharedString) -> Option<Div> { (!why.is_empty()).then(|| kit::words(format!("Not saved: {why}")).text_color(T::bad())) }

/// A brain's row: (its name, its line, its figures).
fn compared(g: &Value, models: &[&Value]) -> (String, String, String) {
    let sec = |k: &str| format!("{:.1} s", n(g, k) / 1000.);
    let id = s(g, "model");
    let label = models.iter().find(|m| s(m, "id") == id).map(|m| s(m, "label")).unwrap_or(id);
    let (turns, failed) = (n(g, "turns") as usize, n(g, "failed"));
    (format!("{}, {}", if g["brain"] == "claude-code" { "Claude Code" } else { "Claude API" }, label.strip_prefix("Claude ").unwrap_or(&label)),
        format!("{}{}, up to {}, {}% cached", kit::many(turns, "turn", "turns"), if failed > 0. { format!(", {} failed", kit::num(failed)) } else { String::new() }, sec("p90Ms"), (n(g, "cacheReadShare") * 100.).round()),
        format!("{}, ${:.4}", sec("medianMs"), n(g, "costPerTurnUsd")))
}

impl Render for Voice {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-voice");
        if self.voices.open && self.hold.ready() { return w::view_page("settings-voice-voices").form().scroll(&self.voices.scroll).section(voices::view(self, cx)); }
        let page = w::view_page("settings-voice-page").form().scroll(&self.hold.scroll);
        let me = cx.weak_entity();
        if let Some(e) = kit::waiting(self, Ico::Mic, move |_, cx| if let Some(me) = me.upgrade() { load(&me, cx) }) { return page.section(e); }
        let mut page = page.section(self.brain(cx)).section(self.talk(cx));
        if self.speaker.read(cx).shown() { page = page.section(self.speaker.clone()); }
        if let Some(p) = self.may(cx) { page = page.section(p); }
        page = page.section(self.spending(cx)).section(self.keys(cx));
        if self.wakes.read(cx).shown() { page = page.section(self.wakes.clone()); }
        page.section(self.memory.clone()).section(self.here(window, cx))
    }
}

pub fn make(window: &mut Window, cx: &mut App) -> Box<dyn PageView> {
    let e = cx.new(|cx| Voice::new(window, cx));
    PAGE.with(|p| *p.borrow_mut() = e.downgrade());
    Box::new(View(e))
}

struct View(Entity<Voice>);

impl View {
    /// What waits or records stops.
    fn rest(&self, cx: &mut App) {
        self.0.update(cx, |p, cx| { p.voices.quiet(); if p.taking.take().is_some() { cx.notify(); } });
        self.0.read(cx).memory.clone().update(cx, |m, _| m.rest());
    }
}

impl PageView for View {
    fn view(&self) -> AnyView { self.0.clone().into() }
    fn opened(&self, cx: &mut App) { if self.0.read(cx).hold.stale() && !self.0.read(cx).dirty(cx) { load(&self.0, cx); } }
    fn dirty(&self, cx: &App) -> bool { self.0.read(cx).dirty(cx) }
    fn lost(&self, cx: &App) -> Option<SharedString> { let p = self.0.read(cx); (p.speaker.read(cx).recording() && !p.typing(cx)).then(|| "The recording is not finished.".into()) }
    fn save(&self, _: &mut Window, cx: &mut App) {
        let p = self.0.read(cx);
        let (limits, keys) = (p.typed(cx) != p.stood, (0..3).any(|i| !p.key(i, cx).is_empty()));
        if limits { save_limits(&self.0, cx); }
        if keys { save_keys(&self.0, cx); }
    }
    fn forget(&self, cx: &mut App) {
        forget(&self.0, cx);
        self.0.read(cx).speaker.clone().update(cx, |p, cx| if p.recording() { p.end("", cx) });
    }
    fn left(&self, cx: &mut App) {
        self.rest(cx);
        self.0.update(cx, |p, _| p.voices.open = false);
        self.0.read(cx).speaker.clone().update(cx, |p, cx| if p.recording() { p.end("", cx) });
    }
    fn hidden(&self, cx: &mut App) { self.rest(cx); self.0.read(cx).speaker.clone().update(cx, |p, cx| p.hidden(cx)); }
    fn step(&self, cx: &App) -> Option<SharedString> { self.0.read(cx).voices.open.then(|| "Voice".into()) }
    fn up(&self, _: &mut Window, cx: &mut App) { self.0.update(cx, |p, cx| { p.voices.open = false; p.voices.quiet(); cx.notify(); }); frame_changed(cx); }
    fn act(&self, name: &str, args: &[String], window: &mut Window, cx: &mut App) -> bool {
        let a = |i: usize| args.get(i).map(String::as_str).unwrap_or("");
        let p = self.0.read(cx);
        let (speaker, wakes, memory) = (p.speaker.clone(), p.wakes.clone(), p.memory.clone());
        match name {
            "speaker" => Speaker::choose(&speaker, a(0), a(1), window, cx),
            "wake" => Wakes::choose(&wakes, a(0), a(1), window, cx),
            "memory" => Memory::choose(&memory, a(0), a(1), window, cx),
            "form" => sheet::drive(a(0), a(1), window, cx),
            "field" => {
                let e = match spend::BOXES.iter().position(|b| b.0 == a(0)) { Some(i) => p.limits[i].clone(), None => match KEYS.iter().position(|k| k.0 == a(0)) { Some(i) => p.keys[i].clone(), None => return false } };
                let v = a(1).to_string();
                e.update(cx, |e, cx| e.set_value(v, window, cx));
                self.0.update(cx, |p, cx| { p.wrong = [""; 4]; cx.notify(); });
                true
            }
            _ => Voice::choose(&self.0, name, a(0), window, cx),
        }
    }
    fn event(&self, e: &AreaEvent, cx: &mut App) {
        match e {
            // One went off, or was changed by Cru or from another device.
            AreaEvent::Server("voice-wakeups", _) => { let w = self.0.read(cx).wakes.clone(); if w.read(cx).shown() { wakeups::load(&w, cx); } }
            // Changed elsewhere (what Cru may do on its own).
            AreaEvent::Server("voice-settings", _) if self.0.read(cx).hold.ready() => { let back = self.0.downgrade(); kit::read(&self.0, |api| api.get("/api/voice/settings"), move |p, v, cx| { let new = p.take(&v); fill(&back, cx); new }, cx); }
            _ => {}
        }
    }
    fn state(&self, cx: &App) -> Value {
        let p = self.0.read(cx);
        let v = &p.set;
        let text = |k: &str| p.hold.text(k, &if v[k].is_number() { kit::num(n(v, k)) } else { s(v, k) });
        let (away, allow) = p.away();
        json!({ "hold": p.hold.state(), "brain": text("brain"), "model": text("model"), "effort": text("effort"), "speechRate": text("speechRate"), "volume": text("volume"), "pauseMs": text("pauseMs"), "cliIdleMinutes": text("cliIdleMinutes"), "screenCloseSeconds": text("screenCloseSeconds"),
            "voice": p.voices.named(&s(v, "ttsVoice")), "voices": p.voices.state(), "stats": p.stats.len(),
            "admin": p.hold.on("adminMode", t(v, "adminMode")), "away": away, "allow": allow,
            "limits": p.typed(cx), "wrong": p.wrong, "reached": spend::reached(v), "keys": KEYS.map(|k| t(v, k.1)), "typed": (0..3).map(|i| !p.key(i, cx).is_empty()).collect::<Vec<_>>(), "dirty": p.dirty(cx),
            "ptt": ptt::label(&ptt::get()), "taking": p.taking.is_some(), "speaker": p.speaker.read(cx).state(), "wakes": p.wakes.read(cx).state(), "memory": p.memory.read(cx).state(), "form": sheet::state(cx) })
    }
}

#[cfg(test)]
#[path = "voice_tests.rs"]
mod tests;
