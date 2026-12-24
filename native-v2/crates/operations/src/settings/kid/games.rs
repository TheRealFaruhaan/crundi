//! Kid mode's page, Games: each on or off, one changed overnight rolled back,
//! and what the last night's work was.

use crate::{services::kit as net, skills::kit::{self, arr, n, s, strs, Held, Hold}};
use crundi_theme::Ico;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

pub struct Games { hold: Hold, got: Value, turn: u64 }

impl Games {
    pub fn new() -> Self { Games { hold: Hold::new("the games"), got: Value::Null, turn: 0 } }
    pub fn shown(&self) -> bool { self.got.is_object() }
    fn find(&self, id: &str) -> Option<&Value> { arr(&self.got, "games").into_iter().find(|g| s(g, "id") == id) }
    pub fn state(&self) -> Value {
        json!({ "shown": self.shown(), "hold": self.hold.state(), "night": night(&self.got),
            "rows": arr(&self.got, "games").iter().map(|g| json!({ "id": g["id"], "name": called(g), "desc": about(g), "on": self.hold.on(&s(g, "id"), g["enabled"] != false), "back": g["hasPrev"] == true })).collect::<Vec<_>>() })
    }
}

/// `seen`: the page was opened, so what is new now is no longer new the next time.
pub fn load(me: &Entity<Games>, seen: bool, cx: &mut App) {
    let turn = me.update(cx, |p, _| { p.turn += 1; p.turn });
    let me = me.downgrade();
    net::go(cx, |api| api.get("/api/voice/kid/games"), move |r, cx| {
        // (An older server or a failure: what is shown stays.)
        let Some(v) = r.ok().filter(|v| v["ok"] == true) else { return };
        let new = arr(&v, "games").iter().any(|g| g["isNew"] == true);
        let _ = me.update(cx, |p, cx| if p.turn == turn && p.got != v { p.got = v; cx.notify(); });
        if seen && new && !super::on(cx) { net::go(cx, |api| api.post("/api/voice/kid/games", &json!({ "action": "seen", "id": "" })), |_, _| {}); }
    });
}

fn called(g: &Value) -> String { format!("{}{}{}", s(g, "title"), if g["isNew"] == true { ", new" } else { "" }, if g["changedByWorkshop"] == true { format!(", version {}", kit::num(n(g, "version"))) } else { String::new() }) }
fn about(g: &Value) -> String {
    let ages = Some(s(g, "ageRange")).filter(|a| !a.is_empty()).map(|a| format!("ages {a}")).unwrap_or_default();
    [strs(g, "skills").join(", "), ages, if g["createdBy"] == "workshop" { "made overnight".into() } else { String::new() }].into_iter().filter(|t| !t.is_empty()).collect::<Vec<_>>().join(" \u{b7} ")
}
/// "Last night's work, 02:10: 1 new, 2 improved, 0 refused by the checks. …" ("" for none)
fn night(v: &Value) -> String {
    let run = &v["workshop"]["runs"][0];
    if !run.is_object() { return String::new(); }
    let of = |k: &str| arr(run, k).len();
    let sum: String = s(run, "summary").chars().take(300).collect();
    format!("Last night\u{2019}s work, {}: {} new, {} improved, {} refused by the checks.{}{sum}", kit::at(&run["at"]), of("created"), of("updated"), of("failed"), if sum.is_empty() { "" } else { " " })
}

impl Held for Games {
    fn hold(&self) -> &Hold { &self.hold }
    fn hold_mut(&mut self) -> &mut Hold { &mut self.hold }
    /// `id`; "true", "false" or "back".
    fn choose(me: &Entity<Self>, id: &str, v: &str, window: &mut Window, cx: &mut App) -> bool {
        let Some(g) = me.read(cx).find(id) else { return false };
        if super::on(cx) { return true; }
        let (id, title) = (id.to_string(), s(g, "title"));
        if v == "back" {
            if g["hasPrev"] != true { return false; }
            let me = me.downgrade();
            kit::sure(format!("Roll back {title}?"), "The version before the last overnight change comes back.", "Roll back", false, move |api| api.post("/api/voice/kid/games", &json!({ "id": id, "action": "rollback" })), move |_, cx| if let Some(me) = me.upgrade() { load(&me, false, cx) }, window, cx);
            return true;
        }
        let on = v == "true";
        let body = json!({ "id": id, "action": if on { "enable" } else { "disable" } });
        me.update(cx, |p, _| p.turn += 1);
        // (Its answer is the list, without the night's work.)
        kit::save(me, id, json!(on), move |api| api.post("/api/voice/kid/games", &body), |p, v, _| if v["games"].is_array() { p.got["games"] = v["games"].clone(); }, cx);
        true
    }
}

impl Render for Games {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-kid-games");
        let off = super::on(cx);
        let all = arr(&self.got, "games");
        let part = kit::part("st-kid-games", "Games");
        if all.is_empty() { return part.child(w::empty_state("No games yet").icon(Ico::Gamepad)).words(night(&self.got)); }
        let mut card = w::list_card();
        for g in all {
            let (id, on) = (s(g, "id"), g["enabled"] != false);
            let back = (g["hasPrev"] == true).then(|| {
                let b = w::small_button(ElementId::Name(format!("back-{id}").into()), "Roll back", None, w::Kind::Default);
                if off { w::disabled(b, true) } else { b.on_click(kit::press(cx, id.clone(), "back")) }
            });
            let now = self.hold.on(&id, on);
            let row = w::set_row(kit::row_id(&id), called(g)).desc(about(g)).clip().error(self.hold.wrong(&id)).control(kit::ctls().children(back).child(kit::switch(self, cx, id.clone(), on, off)));
            card = card.row(if off { row } else { row.press(kit::act(cx, id, (!now).to_string())) });
        }
        part.child(card).words(night(&self.got))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn a_games_words() {
        let g = json!({ "title": "Boats", "isNew": true, "changedByWorkshop": true, "version": 3, "skills": ["counting", "letters"], "ageRange": "3-5", "createdBy": "workshop" });
        assert_eq!((called(&g).as_str(), about(&g).as_str()), ("Boats, new, version 3", "counting, letters \u{b7} ages 3-5 \u{b7} made overnight"));
        assert_eq!(night(&json!({ "workshop": { "runs": [] } })), "");
        assert!(night(&json!({ "workshop": { "runs": [{ "at": 1, "created": ["a"], "failed": [], "summary": "More boats." }] } })).ends_with(": 1 new, 0 improved, 0 refused by the checks. More boats."));
    }
}
