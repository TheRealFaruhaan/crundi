//! Usage and idle panes: the 5-hour window kept warm, and when idle panes close.

use super::{kit::*, pages::PageView};
use crundi_widgets::{self as w, InputEvent, InputState};
use gpui::*;
use serde_json::{json, Value};

pub fn make(window: &mut Window, cx: &mut App) -> Box<dyn PageView> {
    let mins = w::number_state(window, cx, "", Some(0.), None, 5.);
    held(cx, |cx| {
        cx.subscribe(&mins, |p: &mut General, _, e: &InputEvent, cx| if matches!(e, InputEvent::Blur | InputEvent::PressEnter { .. }) { p.commit(cx) }).detach();
        General { base: Base::new(), at: Typed::line(mins.clone(), cx), mins, d: Value::Null }
    })
}

struct General { base: Base, mins: Entity<InputState>, at: Typed, d: Value }

/// The words under the switch: how the last one went, and the window's end.
fn warm_words(v: &Value, now: i64) -> String {
    let (last, reset) = (at(&v["lastWarmAt"]), at(&v["lastKnownReset"]));
    let mut out = if last.is_empty() { String::new() } else { let r = s(v, "lastWarmResult"); format!("Last: {}, {last}. ", if r.is_empty() { "no answer" } else { &r }) };
    let ends = v["lastKnownReset"].as_str().and_then(|t| chrono::DateTime::parse_from_rfc3339(t).ok()).map(|t| t.timestamp_millis()).or(v["lastKnownReset"].as_i64());
    if !reset.is_empty() { out += &format!("{} {reset}.", if ends.is_some_and(|e| e > now) { "The window open now resets" } else { "No window is open. The last one ended" }); }
    out.trim_end().into()
}

/// The minutes as typed, or what is wrong with them: 0, or `min` and more.
fn minutes(v: &str, min: i64) -> Result<i64, String> {
    v.trim().parse::<i64>().ok().filter(|n| *n == 0 || *n >= min).ok_or_else(|| format!("0, or {min} minutes or more"))
}

impl General {
    fn min(&self) -> i64 { self.d["autoParkMin"].as_i64().filter(|n| *n > 0).unwrap_or(10) }
    /// The minutes, when the box is left or Enter is pressed.
    fn commit(&mut self, cx: &mut Context<Self>) {
        let v = self.at.value(cx);
        let n = match minutes(&v, self.min()) { Ok(n) => n, Err(e) => { self.base.say("autopark", e); return cx.notify(); } };
        self.base.say("autopark", "");
        if !self.at.touched(cx) { return cx.notify(); }
        let to = v.clone();
        save(self, cx, "autopark", &to, move |api| api.post("/api/settings", &json!({ "autoParkMinutes": n })), move |p, _, cx| {
            p.at.saved(&v);
            toast_ok(cx, &if n > 0 { format!("Idle panes close after {n} minutes") } else { "Idle panes stay open".into() });
        });
    }
    fn warm(&mut self, on: bool, window: &mut Window, cx: &mut Context<Self>) {
        let me = cx.weak_entity();
        if on { return self.warm_now(true, cx); }
        // The warm-up is what notices the reset: messages waiting for it go with it. Asked now, not from when the page was drawn.
        let win = window.window_handle();
        go(cx, |api| Ok(api.get("/api/settings").map(|d| d["queuedLimitReset"].as_i64().unwrap_or(0)).unwrap_or(0)), move |r, cx| {
            let (n, me1) = (r.unwrap_or(0), me.clone());
            if n == 0 { let _ = me.update(cx, |p, cx| p.warm_now(false, cx)); return; }
            let (many, them) = if n == 1 { ("1 scheduled message is".to_string(), "it") } else { (format!("{n} scheduled messages are"), "them") };
            let _ = win.update(cx, |_, window, cx| ask(window, cx, "Stop keeping the window warm?", format!("{many} waiting to be sent when the limit resets. This is what notices the reset, so stopping it clears {them}."), "Stop it", true,
                move |reply, window, cx| { reply.done(window, cx); let _ = me1.update(cx, |p, cx| p.warm_now(false, cx)); }));
        });
    }
    fn warm_now(&mut self, on: bool, cx: &mut Context<Self>) {
        save(self, cx, "warm", if on { "true" } else { "false" }, move |api| api.post("/api/settings", &json!({ "limitWarmup": on })), move |p, v, cx| {
            p.d["limitWarmup"]["enabled"] = on.into();
            let gone = v["clearedLimitReset"].as_i64().unwrap_or(0);
            toast_ok(cx, &if on { "Crundi keeps the 5-hour window warm".into() } else if gone > 0 { format!("Stopped, and {gone} waiting message{} cleared", if gone == 1 { "" } else { "s" }) } else { "Stopped".to_string() });
        });
    }
}

impl Body for General {
    fn base(&self) -> &Base { &self.base }
    fn base_mut(&mut self) -> &mut Base { &mut self.base }
    fn load(&mut self, cx: &mut Context<Self>) {
        read(self, cx, |api| meant(api.get("/api/settings")), |p, d, cx| {
            p.d = json!({ "limitWarmup": if d["limitWarmup"].is_object() { d["limitWarmup"].clone() } else { json!({}) }, "autoParkMin": d["autoParkMin"] });
            p.at.fill(&d["autoParkMinutes"].as_i64().unwrap_or(60).to_string(), cx);
        });
    }
    fn dirty(&self, cx: &App) -> bool { self.at.touched(cx) && !self.base.busy("autopark") }
    fn forget(&mut self, cx: &mut Context<Self>) { self.at.back(cx); self.base.say("autopark", ""); }
    fn save(&mut self, _: &mut Window, cx: &mut Context<Self>) { self.commit(cx) }
    fn act(&mut self, name: &str, args: &[String], window: &mut Window, cx: &mut Context<Self>) -> bool {
        match (name, args) {
            ("field", [k, v, ..]) if k == "autopark" => { self.at.set(v, window, cx); cx.notify(); }
            ("autopark-commit", _) => self.commit(cx),
            ("warm-toggle", [on, ..]) => self.warm(on == "true", window, cx),
            _ => return false,
        }
        true
    }
    fn state(&self, cx: &App) -> Value {
        let v = &self.d["limitWarmup"];
        json!({ "warm": self.base.on("warm", t(v, "enabled")), "warmWords": warm_words(v, now()), "warmWhy": self.base.why("warm").to_string(), "autopark": self.at.value(cx), "min": self.min(), "autoparkWhy": self.base.why("autopark").to_string() })
    }
}

fn now() -> i64 { chrono::Local::now().timestamp_millis() }

impl Render for General {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-general");
        page(self, "settings-general-col", "usage and idle panes", || {
            let v = &self.d["limitWarmup"];
            let (on, me, me1, mins) = (self.base.on("warm", t(v, "enabled")), cx.entity(), cx.entity(), self.mins.clone());
            let why = self.base.why("autopark");
            vec![
                part("settings-usage", "Usage", w::list_card().row(w::set_row("settings-warm", "Keep the 5-hour window warm").desc(warm_words(v, now())).error(self.base.why("warm"))
                    .control(w::switch("settings-warm-on", on, move |on, window, cx| me.update(cx, |p, cx| p.warm(*on, window, cx)))).press(move |window, cx| me1.update(cx, |p, cx| p.warm(!on, window, cx)))),
                    "Claude\u{2019}s 5-hour allowance starts with your first message and can run out in the middle of your work. When the last window has ended while you were away, Crundi sends one word to open the next. Never while a session is working.").into_any_element(),
                part("settings-idle", "Idle panes", w::list_card().row(w::set_row("settings-autopark", "Close idle panes after").desc(format!("At least {}. 0 never closes them.", self.min())).error(why.clone())
                    .field(w::invalid(w::number_input(&self.mins).suffix(div().text_size(crundi_theme::T::TX_META).text_color(crundi_theme::T::t3()).child("minutes")), !why.is_empty()))
                    .press(move |window, cx| mins.update(cx, |m, cx| m.focus(window, cx)))),
                    "A chat or a Claude terminal with nothing going on closes once you have been away this long too. It keeps its place, and Resume picks the conversation up. Shells are never closed. After a restart, the panes that were open come back the same way.").into_any_element(),
            ]
        }, cx)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ::core::prelude::v1::test;

    #[test]
    fn the_minutes() {
        assert_eq!((minutes(" 0 ", 10), minutes("10", 10)), (Ok(0), Ok(10)));
        for v in ["", "9", "-1", "x", "1.5"] { assert_eq!(minutes(v, 10), Err("0, or 10 minutes or more".into()), "{v}"); }
    }

    #[test]
    fn how_the_warming_goes() {
        assert_eq!(warm_words(&json!({ "enabled": false }), 0), "");
        let v = json!({ "lastWarmAt": 1000, "lastWarmResult": "", "lastKnownReset": 5000 });
        let w = warm_words(&v, 4000);
        assert!(w.starts_with("Last: no answer, ") && w.contains(" The window open now resets "), "{w}");
        assert!(warm_words(&v, 6000).contains("No window is open. The last one ended "));
    }
}
