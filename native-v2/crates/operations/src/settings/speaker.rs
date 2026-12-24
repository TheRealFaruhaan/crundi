//! Cru's page, "Your voice" (the web's `speaker()` in crundi-settings-cru.js;
//! capability 'voice-speaker'): whose voice Cru acts on. The owner's voice is
//! enrolled with this PC's microphone, one phrase at a time, each checked by
//! the server; then, if the server can, the short replies (a bare yes or no).
//! An older server has none: the part stays away.
//!
//! The microphone is let go of when the page or the tab is left. Only its
//! level moves while it records, in a leaf of its own.

use crate::skills::kit::{self, arr, n, s, strs, t, Held, Hold};
use crundi_core::capture::{wav16, Recorder};
use crundi_theme::T;
use crundi_widgets::{self as w, IconName};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::time::Duration;

/// A recording stops by itself at this length.
const MAX_S: f64 = 15.0;
/// How often its level is looked at.
const LOOK: Duration = Duration::from_millis(60);

#[derive(Clone, Default)]
struct Got { n: usize, accepted: bool, seconds: f64, like: Option<f64>, sayings: f64, problem: String }

/// How loud it is (the web's `level()`), drawn alone.
struct Level(f32);
impl Render for Level {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { crundi_core::driver::rendered("settings-voice-level"); w::meter_line(self.0, None, "") }
}
fn loud(rms: f32) -> f32 { (rms.sqrt() * 2.5).min(1.) }

pub struct Speaker {
    hold: Hold,
    /// `/api/voice/speaker` (Null: not told of).
    told: Value,
    on: bool, words: bool, pos: usize, got: Vec<Got>,
    rec: Option<(Recorder, Entity<Level>)>,
    busy: bool, msg: SharedString, bad: bool,
    /// What came of a recording or a level's look that is over is dropped.
    turn: u64,
}

impl Speaker {
    pub fn new() -> Self { Speaker { hold: Hold::new("your voice"), told: Value::Null, on: false, words: false, pos: 0, got: vec![], rec: None, busy: false, msg: "".into(), bad: false, turn: 0 } }
    pub fn shown(&self) -> bool { self.told.is_object() }
    /// Something is recorded that would be lost.
    pub fn recording(&self) -> bool { self.on }
    fn say(&mut self, msg: impl Into<SharedString>, bad: bool) { self.msg = msg.into(); self.bad = bad; }
    /// The microphone is let go of.
    fn drop_mic(&mut self) { self.turn += 1; if let Some((r, _)) = self.rec.take() { std::thread::spawn(move || r.stop()); } }
    fn start(&mut self, words: bool, msg: &str, cx: &mut Context<Self>) {
        self.drop_mic();
        (self.on, self.words, self.pos, self.busy) = (true, words, 0, false);
        self.got.clear();
        self.say(msg.to_string(), false);
        cx.notify();
    }
    pub fn end(&mut self, msg: &str, cx: &mut Context<Self>) {
        self.drop_mic();
        (self.on, self.busy) = (false, false);
        self.say(msg.to_string(), false);
        cx.notify();
    }
    /// Another tab is in front: what was read stays, and Record goes on from there.
    pub fn hidden(&mut self, cx: &mut Context<Self>) { if self.rec.is_some() { self.drop_mic(); self.say("", false); cx.notify(); } }
    fn list(&self) -> Vec<String> { strs(&self.told, if self.words { "wordPrompts" } else { "prompts" }) }
    fn least(&self) -> usize { match n(&self.told, if self.words { "minWords" } else { "minPhrases" }) as usize { 0 => 5, m => m } }
    fn kept(&self) -> usize { self.got.iter().filter(|g| g.accepted).count() }
    fn merge(&mut self, v: &Value) { if let (Some(o), Some(v)) = (self.told.as_object_mut(), v.as_object()) { o.extend(v.clone()); } }

    fn record(&mut self, cx: &mut Context<Self>) {
        if self.busy || self.rec.is_some() || !self.on || self.pos >= self.list().len() { return; }
        self.busy = true;
        self.turn += 1;
        let turn = self.turn;
        self.say("", false);
        cx.notify();
        // (Opening it can take a while: not on this thread.)
        cx.spawn(async move |me, cx| {
            let r = cx.background_executor().spawn(async { Recorder::start() }).await;
            let _ = me.update(cx, |p, cx| {
                if p.turn != turn { return; }
                p.busy = false;
                match r {
                    Ok(r) => { let l = cx.new(|_| Level(0.)); p.rec = Some((r, l)); p.look(turn, cx); }
                    Err(e) => p.say(format!("Could not open the microphone: {e}"), true),
                }
                cx.notify();
            });
        }).detach();
    }
    fn look(&self, turn: u64, cx: &mut Context<Self>) {
        cx.spawn(async move |me, cx| loop {
            cx.background_executor().timer(LOOK).await;
            let go = me.update(cx, |p, cx| {
                let Some((r, l)) = p.rec.as_ref().filter(|_| p.turn == turn) else { return false };
                if r.seconds() >= MAX_S { p.stop(cx); return false; }
                let now = loud(r.level());
                l.update(cx, |l, cx| if (l.0 - now).abs() > 0.005 { l.0 = now; cx.notify(); });
                true
            });
            if !matches!(go, Ok(true)) { return; }
        }).detach();
    }
    fn stop(&mut self, cx: &mut Context<Self>) {
        let Some((r, _)) = self.rec.take() else { return };
        self.turn += 1;
        let turn = self.turn;
        let (first, words, pos) = (self.kept() == 0, self.words, self.pos);
        self.busy = true;
        self.say("Checking", false);
        cx.notify();
        let url = if words { format!("/api/voice/speaker/words?word={pos}{}", if first { "&restart=1" } else { "" }) } else { format!("/api/voice/speaker/enrol{}", if first { "?restart=1" } else { "" }) };
        let me = cx.weak_entity();
        crate::services::kit::go(cx, move |api| api.post_with_progress(&url, &wav16(&r.stop()), &|_, _| {}).map(|(_, t)| serde_json::from_str::<Value>(&t).unwrap_or(Value::Null)), move |d, cx| {
            let _ = me.update(cx, |p, cx| if p.turn == turn { p.heard(d.unwrap_or(Value::Null)); cx.notify(); });
        });
    }
    /// What the server says to one recording.
    fn heard(&mut self, d: Value) {
        self.busy = false;
        if d["ok"] != true { let e = s(&d, "error"); return self.say(if e.is_empty() { "Could not reach the server".into() } else { e }, true); }
        let (accepted, problem) = (t(&d, "accepted"), s(&d, "problem"));
        self.got.push(Got { n: self.pos, accepted, seconds: n(&d, "seconds"), like: d["consistency"].as_f64(), sayings: n(&d, "sayings"), problem: problem.clone() });
        if accepted { self.pos += 1; self.say("", false); } else { self.say(if problem.is_empty() { "Try that one again".into() } else { problem }, true); }
    }
    fn finish(&mut self, cx: &mut Context<Self>) {
        if self.busy || !self.on || self.kept() < self.least() { return; }
        self.busy = true;
        self.turn += 1;
        let (turn, words, me) = (self.turn, self.words, cx.weak_entity());
        cx.notify();
        crate::services::kit::go(cx, move |api| api.post(if words { "/api/voice/speaker/words/finish" } else { "/api/voice/speaker/finish" }, &json!({})), move |r, cx| {
            let _ = me.update(cx, |p, cx| if p.turn == turn {
                p.busy = false;
                match crate::services::kit::meant(r) {
                    Ok(d) => {
                        p.merge(&d);
                        if words { p.end("Cru knows your short replies now", cx) }
                        else if p.told["shortWords"].is_object() && !strs(&p.told, "wordPrompts").is_empty() { p.start(true, "Cru knows your voice now. Next, if you like, the short replies: a bare yes or no is then known to be you.", cx) }
                        else { p.end("Cru knows your voice now", cx) }
                    }
                    Err(e) => p.say(kit::why(&e), true),
                }
                cx.notify();
            });
        });
    }
    pub fn state(&self) -> Value {
        json!({ "shown": self.shown(), "hold": self.hold.state(), "available": self.told["available"], "enrolled": self.told["enrolled"], "ownerOnly": self.hold.on("ownerOnly", t(&self.told, "ownerOnly")),
            "on": self.on, "words": self.words, "pos": self.pos, "of": if self.on { self.list().len() } else { 0 }, "recording": self.rec.is_some(), "busy": self.busy, "msg": self.msg.to_string(), "bad": self.bad,
            "got": self.got.iter().map(|g| json!({ "n": g.n, "accepted": g.accepted, "line": self.line(g) })).collect::<Vec<_>>() })
    }
    fn line(&self, g: &Got) -> String {
        let problem = if g.problem.is_empty() { String::new() } else { format!(": {}", g.problem) };
        if self.words { return format!("{}{}{problem}", self.list().get(g.n).cloned().unwrap_or_default(), if g.accepted { format!(", learnt from {}", kit::many(g.sayings as usize, "saying", "sayings")) } else { String::new() }); }
        format!("Phrase {}, {} s{}{problem}", g.n + 1, kit::num(g.seconds), g.like.map(|l| format!(", {}% like the others", (l * 100.).round() as i64)).unwrap_or_default())
    }
}

/// Read it (an older server or a failure: the part stays as it is).
pub fn load_into(me: &Entity<Speaker>, cx: &mut App) {
    if crundi_shell::caps::has(cx, "voice-speaker") == Some(false) || me.read(cx).on { return; }
    let me = me.downgrade();
    crate::services::kit::go(cx, |api| api.get("/api/voice/speaker"), move |r, cx| {
        let Some(v) = r.ok().filter(|v| v["ok"] == true) else { return };
        let _ = me.update(cx, |p, cx| if !p.on && p.told != v { p.told = v; cx.notify(); });
    });
}

impl Held for Speaker {
    fn hold(&self) -> &Hold { &self.hold }
    fn hold_mut(&mut self) -> &mut Hold { &mut self.hold }
    fn choose(me: &Entity<Self>, name: &str, v: &str, window: &mut Window, cx: &mut App) -> bool {
        let p = me.read(cx);
        if !p.shown() { return false; }
        let enrolled = t(&p.told, "enrolled");
        match name {
            "enrol" if !p.on => me.update(cx, |p, cx| p.start(false, "", cx)),
            "teach" if !p.on && enrolled => me.update(cx, |p, cx| p.start(true, "", cx)),
            "again" if p.on => me.update(cx, |p, cx| { let words = p.words; p.start(words, "", cx) }),
            "record" => me.update(cx, |p, cx| if p.rec.is_some() { p.stop(cx) } else { p.record(cx) }),
            "skip" if p.words && p.rec.is_none() && !p.busy && p.pos < p.list().len() => me.update(cx, |p, cx| { p.pos += 1; p.say("", false); cx.notify(); }),
            "finish" => me.update(cx, |p, cx| p.finish(cx)),
            "cancel" if p.on => me.update(cx, |p, cx| p.end("", cx)),
            "ownerOnly" if enrolled => {
                let on = v == "true";
                kit::save(me, "ownerOnly", json!(on), move |api| api.post("/api/voice/settings", &json!({ "ownerOnly": on })), move |p, _, _| p.told["ownerOnly"] = json!(on), cx);
            }
            "forget" if enrolled => {
                let me = me.downgrade();
                kit::sure("Forget your voice?", "Cru acts on any voice again, and admin mode no longer checks who is speaking.", "Forget it", true, |api| api.delete("/api/voice/speaker"),
                    move |v, cx| { let _ = me.update(cx, |p, cx| { p.merge(&v); p.end("", cx); }); }, window, cx);
            }
            _ => return false,
        }
        true
    }
}

impl Render for Speaker {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-speaker");
        let part = kit::part("st-voice-you", "Your voice");
        if self.on { return part.child(self.training(cx)); }
        let st = &self.told;
        if !t(st, "available") { return part.words("The voice check needs onnxruntime-node, which is not installed on this server."); }
        let enrolled = t(st, "enrolled");
        let small = |name, label: &'static str| kit::button(self, cx, name, label, w::Kind::Default, true, None, false);
        let day = kit::day(&st["enrolledAt"]);
        let mut card = w::list_card().row(w::set_row("row-enrol", if !enrolled { "Not enrolled".to_string() } else { format!("Enrolled {day}").trim_end().to_string() })
            .desc(if enrolled { format!("{} phrases, {} s of speech", s(st, "phrases"), s(st, "seconds")) } else { "Cru acts on any voice. Read a few short phrases so it knows yours: about a minute.".into() })
            .control(kit::ctls().child(small("enrol", if enrolled { "Enrol again" } else { "Enrol" })).when(enrolled, |d| d.child(w::row_icon_button("forget", IconName::Trash, "Forget my voice").on_click(kit::press(cx, "forget", ""))))));
        if enrolled && let Some(sw) = st.get("shortWords").filter(|v| v.is_object()) {
            let taught = t(sw, "trained");
            card = card.row(w::set_row("row-teach", "Short replies").desc(if taught { format!("{} of {} taught", s(sw, "words"), arr(st, "wordPrompts").len()) } else { "Not taught: a bare yes or no is too short to tell".into() }).control(small("teach", if taught { "Teach again" } else { "Teach" })));
        }
        card = card.row(kit::switch_row(self, cx, "ownerOnly", "Only act on my voice", "Anyone may ask Cru things. Only your voice, or typing, changes anything.", t(st, "ownerOnly"), !enrolled));
        part.child(card).some((!self.msg.is_empty()).then(|| said(self.msg.clone(), self.bad)))
    }
}

/// `.st-words`, in its tone.
fn said(t: SharedString, bad: bool) -> Div { kit::words(t).when(bad, |d| d.text_color(T::bad())) }

impl Speaker {
    /// `.st-train`: one phrase, its Record, what came of those before.
    fn training(&self, cx: &Context<Self>) -> Div {
        let (list, kept, least, words, rec) = (self.list(), self.kept(), self.least(), self.words, self.rec.as_ref());
        let small = |t: String| div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(t);
        let button = |name, label: &'static str, kind, icon, off| kit::button(self, cx, name, label, kind, false, icon, off);
        let mut acts = kit::acts();
        let mut card = div().flex().flex_col().gap(T::S_3).p(T::S_4).rounded(T::R_CARD).border_1().border_color(T::line()).bg(T::bg2());
        if let Some(phrase) = list.get(self.pos) {
            let times = match n(&self.told, "wordRepeats") as usize { 0 => 3, t => t };
            card = card.child(small(format!("{} of {}{}", self.pos + 1, list.len(), if words { format!(", say it {times} times with a short pause between") } else { String::new() })))
                .child(div().text_size(T::TEXT_18).line_height(relative(1.45)).font_weight(T::W_500).text_color(T::t1()).child(phrase.clone()));
            acts = acts.child(if rec.is_some() { button("record", "Stop", w::Kind::Primary, Some(IconName::Square), false) } else { button("record", "Record", w::Kind::Primary, Some(IconName::Mic), self.busy) })
                // (As wide as the card: what follows is on a line of its own, as the web's.)
                .child(div().w_full().child(match rec { Some((_, l)) => l.clone().into_any_element(), None => w::meter_line(0., None, "").into_any_element() }))
                .when(words && rec.is_none(), |d| d.child(button("skip", "Skip", w::Kind::Default, None, self.busy)))
                .when(kept >= least && rec.is_none(), |d| d.child(button("finish", "Finish now", w::Kind::Default, None, self.busy)));
        } else if kept >= least {
            card = card.child(small(if words { "All short replies said" } else { "All phrases read" }.into()));
            acts = acts.child(button("finish", "Finish", w::Kind::Primary, None, self.busy));
        } else {
            card = card.child(small(format!("At least {least} are needed, {kept} so far")));
            acts = acts.child(button("again", "Start over", w::Kind::Primary, None, false));
        }
        let taught = self.told.get("shortWords").is_some_and(|x| t(x, "trained"));
        acts = acts.child(button("cancel", if words && !taught { "Not now" } else { "Cancel" }, w::Kind::Default, None, false));
        card.child(acts)
            .children(if rec.is_some() { Some(said("Listening".into(), false)) } else { (!self.msg.is_empty()).then(|| said(self.msg.clone(), self.bad)) })
            .children(self.got.iter().map(|g| div().flex().items_center().gap(T::S_2).text_size(T::TX_DESC).line_height(relative(T::LH)).text_color(T::t2())
                .child(div().flex().flex_none().text_color(if g.accepted { T::ok() } else { T::bad() }).child(w::icon(if g.accepted { IconName::Check } else { IconName::X }, T::IC_ROW)))
                .child(div().min_w_0().child(self.line(g)))))
    }
}

// 4a: these three go with legacy.rs's own Cru section, which nothing shows any more.
pub fn load(_: &mut App) {}
pub fn part() -> Option<Div> { None }
pub fn state() -> Value { Value::Null }

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    fn made(cx: &mut TestAppContext) -> Entity<Speaker> {
        cx.update(|cx| cx.new(|_| { let mut p = Speaker::new(); p.told = json!({ "ok": true, "available": true, "prompts": ["One", "Two", "Three"], "wordPrompts": ["yes", "no"], "minPhrases": 2, "minWords": 1, "shortWords": { "trained": false } }); p }))
    }

    /// A phrase that was refused is read again; enough of them can be finished.
    #[gpui::test]
    fn one_phrase_after_the_other(cx: &mut TestAppContext) {
        let e = made(cx);
        e.update(cx, |p, cx| {
            p.start(false, "", cx);
            p.heard(json!({ "ok": true, "accepted": true, "seconds": 2.4 }));
            p.heard(json!({ "ok": true, "accepted": false, "seconds": 0.4, "problem": "Too short" }));
            assert_eq!((p.pos, p.msg.as_ref(), p.bad, p.kept() < p.least()), (1, "Too short", true, true));
            p.heard(json!({ "ok": true, "accepted": true, "seconds": 3, "consistency": 0.914 }));
            assert_eq!((p.pos, p.kept() >= p.least()), (2, true));
            assert_eq!(p.got.iter().map(|g| p.line(g)).collect::<Vec<_>>(), ["Phrase 1, 2.4 s", "Phrase 2, 0.4 s: Too short", "Phrase 2, 3 s, 91% like the others"]);
            p.heard(Value::Null);
            assert_eq!(p.msg.as_ref(), "Could not reach the server");
            p.end("", cx);
            assert!(!p.recording());
        });
    }

    /// Without the capability's answer the part is not there.
    #[gpui::test]
    fn hidden_until_told(cx: &mut TestAppContext) {
        assert!(!Speaker::new().shown());
        assert!(made(cx).read_with(cx, |p, _| p.shown()));
    }
}
