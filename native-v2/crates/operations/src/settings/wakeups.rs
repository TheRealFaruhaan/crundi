//! Tickers and triggers: what wakes Cru by itself (docs/build/redesign-8-4b.md
//! 16.4; the web's `wakes()` in crundi-settings-cru.js). A part of Cru's page,
//! there once the server has given a good answer; the server says in its own
//! words when each one is due (`summary`).

use crate::skills::kit::{self, arr, n, s, t, Held, Hold};
use crundi_theme::Ico;
use crundi_widgets::{self as w, IconName};
use gpui::*;
use gpui_component::Disableable as _;
use serde_json::{json, Value};

pub struct Wakes { hold: Hold, told: Value, turn: u64 }

impl Wakes {
    pub fn new() -> Self { Wakes { hold: Hold::new("the tickers and triggers"), told: Value::Null, turn: 0 } }
    pub fn shown(&self) -> bool { self.told.is_object() }
    /// Tickers before triggers.
    fn all(&self) -> Vec<&Value> { arr(&self.told, "tickers").into_iter().chain(arr(&self.told, "triggers")).collect() }
    fn find(&self, id: &str) -> Option<&Value> { self.all().into_iter().find(|x| s(x, "id") == id) }
    fn take(&mut self, v: Value) -> bool {
        let v = json!({ "tickers": v["tickers"], "triggers": v["triggers"], "limits": v["limits"] });
        std::mem::replace(&mut self.told, v.clone()) != v
    }
    pub fn state(&self) -> Value {
        json!({ "shown": self.shown(), "hold": self.hold.state(), "words": words(&self.told["limits"]),
            "rows": self.all().iter().map(|x| json!({ "id": x["id"], "name": x["name"], "on": self.hold.on(&s(x, "id"), x["enabled"] == true), "desc": line(x), "bin": x["builtin"] != true })).collect::<Vec<_>>() })
    }
}

/// Read them (an older server or a failure: the part stays as it is).
pub fn load(me: &Entity<Wakes>, cx: &mut App) {
    if crundi_shell::caps::has(cx, "voice-wakeups") == Some(false) { return; }
    let turn = me.update(cx, |p, _| { p.turn += 1; p.turn });
    let me = me.downgrade();
    crate::services::kit::go(cx, |api| api.get("/api/voice/wakeups"), move |r, cx| {
        let Ok(v) = r else { return };
        let _ = me.update(cx, |p, cx| if v["ok"] == true && p.turn == turn && p.take(v) { cx.notify(); });
    });
}

/// "Every weekday at 07:30 · A morning briefing · Last woke Cru 14:02, 3 in all. Made by you."
fn line(x: &Value) -> String {
    let last = if t(x, "lastFiredAt") { kit::at(&x["lastFiredAt"]) } else { String::new() };
    let fires = n(x, "fires");
    let woke = format!("Last woke Cru {}{}. Made by {}", if last.is_empty() { "never" } else { &last }, if fires > 0. { format!(", {} in all", kit::num(fires)) } else { String::new() }, if x["createdBy"] == "owner" { "you." } else { "Cru." });
    [s(x, "summary"), s(x, "purpose"), woke].into_iter().filter(|t| !t.is_empty()).collect::<Vec<_>>().join(" \u{b7} ")
}

fn words(l: &Value) -> String {
    let most = n(l, "perHour");
    format!("A ticker repeats on a schedule, a trigger fires when something happens. Ask Cru to add one. At most {} an hour ({} in the last one), and none once a spending limit is reached.", kit::num(if most > 0. { most } else { 12. }), kit::num(n(l, "firedLastHour")))
}

impl Held for Wakes {
    fn hold(&self) -> &Hold { &self.hold }
    fn hold_mut(&mut self) -> &mut Hold { &mut self.hold }
    /// `name` is its id; "true", "false" or "delete".
    fn choose(me: &Entity<Self>, id: &str, v: &str, window: &mut Window, cx: &mut App) -> bool {
        let Some(x) = me.read(cx).find(id) else { return false };
        let (id, name, builtin) = (id.to_string(), s(x, "name"), x["builtin"] == true);
        if v != "delete" {
            let (on, body) = (v == "true", json!({ "id": id, "action": if v == "true" { "enable" } else { "disable" } }));
            // Its answer is the whole list; one asked for before it is older.
            me.update(cx, |p, _| p.turn += 1);
            kit::save(me, id, json!(on), move |api| api.post("/api/voice/wakeups", &body), |p, v, _| { p.take(v); }, cx);
            return true;
        }
        if builtin { return false; }
        let (me, body) = (me.downgrade(), json!({ "id": id, "action": "delete" }));
        kit::sure(format!("Delete {name}?"), "Cru can make it again if you ask.", "Delete", true, move |api| api.post("/api/voice/wakeups", &body),
            move |v, cx| { let _ = me.update(cx, |p, cx| { p.turn += 1; if p.take(v) { cx.notify(); } }); }, window, cx);
        true
    }
}

impl Render for Wakes {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-wakeups");
        let all = self.all();
        let empty = all.is_empty();
        let mut card = w::list_card();
        for x in all {
            let (id, name, on) = (s(x, "id"), s(x, "name"), x["enabled"] == true);
            let bin = (x["builtin"] != true).then(|| w::row_icon_button(ElementId::Name(format!("bin-{id}").into()), IconName::Trash, format!("Delete {name}")).disabled(self.hold.busy(&id)).on_click(kit::press(cx, id.clone(), "delete")));
            let now = self.hold.on(&id, on);
            card = card.row(w::set_row(kit::row_id(&id), name).desc(line(x)).error(self.hold.wrong(&id)).press(kit::act(cx, id.clone(), (!now).to_string()))
                .control(kit::ctls().children(bin).child(kit::switch(self, cx, id, on, false))));
        }
        let part = kit::part("st-wakeups", "Tickers and triggers");
        let part = if empty { part.child(w::empty_state("Nothing wakes Cru by itself").icon(Ico::Zap).body("Try: Cru, wake me with a briefing at half seven on weekdays.")) } else { part.child(card) };
        part.words(words(&self.told["limits"]))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    fn some() -> Value {
        json!({ "ok": true, "limits": { "perHour": 12, "firedLastHour": 2 },
            "tickers": [{ "id": "heartbeat", "name": "Heartbeat", "builtin": true, "enabled": true, "summary": "every 30 minutes", "purpose": "", "fires": 0, "lastFiredAt": 0 },
                { "id": "tk1", "name": "Morning", "enabled": true, "summary": "at 07:30 on weekdays", "purpose": "A briefing", "createdBy": "owner", "fires": 3 }],
            "triggers": [{ "id": "tr1", "name": "Tides down", "enabled": false, "summary": "when tides stops", "purpose": "Tell me", "createdBy": "cru", "fires": 1 }] })
    }

    /// Its line is the server's `summary` as sent; the built-in heartbeat has no bin.
    #[test]
    fn a_tickers_row() {
        let mut p = Wakes::new();
        assert!(!p.shown());
        assert!(p.take(some()) && !p.take(some()));
        let st = p.state();
        assert_eq!(st["rows"][0]["desc"], "every 30 minutes \u{b7} Last woke Cru never. Made by Cru.");
        assert_eq!(st["rows"][1]["desc"], "at 07:30 on weekdays \u{b7} A briefing \u{b7} Last woke Cru never, 3 in all. Made by you.");
        assert_eq!((&st["rows"][0]["bin"], &st["rows"][1]["bin"], &st["rows"][2]["id"], &st["rows"][2]["on"]), (&json!(false), &json!(true), &json!("tr1"), &json!(false)));
        assert!(st["words"].as_str().unwrap().contains("At most 12 an hour (2 in the last one)"));
    }

    #[gpui::test]
    fn the_heartbeat_is_not_deleted(cx: &mut TestAppContext) {
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crundi_widgets::init(cx); });
        let (e, cx) = cx.add_window_view(|_, _| { let mut p = Wakes::new(); p.take(some()); p });
        assert!(!cx.update(|window, cx| Wakes::choose(&e, "heartbeat", "delete", window, cx)));
        assert!(!cx.update(|window, cx| Wakes::choose(&e, "gone", "true", window, cx)));
        assert!(cx.update(|window, cx| Wakes::choose(&e, "tk1", "delete", window, cx)));
        assert!(cx.update(|window, cx| w::ask_answer(false, None, window, cx)), "it asks");
    }
}
