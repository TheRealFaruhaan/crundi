//! Settings › Claude › New chats (docs/build/redesign-8-2.md 9.8; the web's
//! crundi-settings.js page "chats", R3 3.12 as built, R4 3.5 and O6): what a
//! new chat starts with. "Permission mode" on `/api/chat-defaults`; then
//! "Auto-compact": with `claude-autocompact-settings` Claude Code's own
//! window, a row per model on `/api/claude-autocompact`, else today's one row
//! on `/api/chat-defaults`. A pick shows at once and saves (a toast says so);
//! refused, the row goes back and says why under it. Every unavailable state
//! keeps the row and names the reason. Changes made elsewhere (another client,
//! a chat's model menu) arrive as the `chat-defaults` and
//! `claude-autocompact` events. Drawn by Settings through its "chats"
//! slot (Desktop registers `part`, as the chat crate does not know Settings).

use crate::composer::menus;
use crundi_core::models::{self as m, Defaults};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

/// The modes in the web's order: value, name.
const MODES: [(&str, &str); 7] = [
    ("", "Claude Code\u{2019}s"), ("default", "Manual"), ("acceptEdits", "Accept edits"), ("plan", "Plan"),
    ("auto", "Auto"), ("dontAsk", "Don\u{2019}t ask"), ("bypassPermissions", "Bypass checks"),
];
/// The sizes offered when the server names none (D13).
const SIZES: [u64; 6] = [200_000, 300_000, 400_000, 600_000, 800_000, 1_000_000];

/// What new chats start with, as asked.
#[derive(Clone, PartialEq, Debug)]
enum Got {
    Loading,
    Ok { mode: String, ac: String },
    /// Known not to be settable here: the words (no route, a collaborator).
    Off(String),
    /// Asked and not answered: why ("" for no words).
    Lost(String),
}

/// Claude Code's own window per model.
#[derive(Clone, PartialEq, Debug)]
enum Ac { Idle, Loading, Ok(Value), No(String), Retry(String) }

pub struct NewChats {
    got: Got,
    ac: Ac,
    /// The pick being saved, shown at once: (row, value).
    trying: Option<(String, String)>,
    /// A refusal under its row: (row, words).
    refused: Option<(String, String)>,
}

struct Held(Entity<NewChats>);
impl Global for Held {}

fn held(cx: &mut App) -> Entity<NewChats> {
    if let Some(h) = cx.try_global::<Held>() { return h.0.clone(); }
    let e = cx.new(|_| NewChats { got: Got::Loading, ac: Ac::Idle, trying: None, refused: None });
    cx.set_global(Held(e.clone()));
    load(&e, cx);
    e
}

/// The live events, once at start.
pub fn register(cx: &mut App) {
    use crundi_core::live::Event;
    crundi_shell::register(cx, crundi_shell::Area::new("chat-settings").on_batch(|_, batch, cx| for e in batch {
        let Event::Server(name, d) = e else { continue };
        match name.as_str() {
            "chat-defaults" => {
                let d = Defaults { permission_mode: s(d, "permissionMode"), autocompact: s(d, "autocompact") };
                let sh = menus::shared(cx);
                sh.update(cx, |x, cx| if x.defaults.as_ref() != Some(&d) { x.defaults = Some(d.clone()); cx.notify(); });
                if let Some(h) = cx.try_global::<Held>().map(|h| h.0.clone()) {
                    h.update(cx, |n, cx| { let g = Got::Ok { mode: d.permission_mode, ac: d.autocompact }; if n.got != g { n.got = g; cx.notify(); } });
                }
            }
            "claude-autocompact" => {
                let Some(h) = cx.try_global::<Held>().map(|h| h.0.clone()) else { continue };
                if d.get("models").is_some_and(|x| x.is_array()) { let v = d.clone(); h.update(cx, |n, cx| { n.ac = Ac::Ok(v); cx.notify(); }); } else { load_ac(&h, cx); }
            }
            _ => {}
        }
    }));
}

/// Settings' slot: the page's rows, a view of their own (a save or an event
/// draws them again, not the page).
pub fn part(_: &mut Window, cx: &mut App) -> AnyElement {
    let e = held(cx);
    if crundi_shell::caps::has(cx, "claude-autocompact-settings") == Some(true) && e.read(cx).ac == Ac::Idle { load_ac(&e, cx); }
    e.into_any_element()
}

fn s(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str().map(String::from).or_else(|| x.as_u64().map(|n| n.to_string()))).unwrap_or_default() }

fn load(e: &Entity<NewChats>, cx: &mut App) {
    let e = e.downgrade();
    menus::raw(cx, "GET", "/api/chat-defaults".into(), Value::Null, move |r, cx| {
        let g = got_of(&r);
        if let Got::Ok { mode, ac } = &g {
            let d = Defaults { permission_mode: mode.clone(), autocompact: ac.clone() };
            let sh = menus::shared(cx);
            sh.update(cx, |x, cx| if x.defaults.as_ref() != Some(&d) { x.defaults = Some(d); cx.notify(); });
        }
        let _ = e.update(cx, |n, cx| { n.got = g; cx.notify(); });
    });
}

/// The web's chatDefaultsGet, with a collaborator's refusal kept as the
/// row's reason (the web hides the page from a collaborator instead).
fn got_of(r: &Result<Value, (u16, String)>) -> Got {
    match r {
        Ok(v) if v.get("ok").and_then(|o| o.as_bool()) != Some(false) => Got::Ok { mode: s(v, "permissionMode"), ac: s(v, "autocompact") },
        Ok(v) => Got::Lost(s(v, "error")),
        Err((404 | 405, _)) => Got::Off(m::NOT_SUPPORTED.into()),
        Err((403, _)) => Got::Off("Only the owner can set this".into()),
        Err((0, _)) => Got::Lost(String::new()),
        Err((_, e)) => Got::Lost(e.clone()),
    }
}

fn load_ac(e: &Entity<NewChats>, cx: &mut App) {
    e.update(cx, |n, cx| { if n.ac == Ac::Idle { n.ac = Ac::Loading; cx.notify(); } });
    let e = e.downgrade();
    menus::raw(cx, "GET", "/api/claude-autocompact".into(), Value::Null, move |r, cx| {
        let a = ac_of(&r);
        let _ = e.update(cx, |n, cx| { n.ac = a; cx.notify(); });
    });
}

/// The web's read(): an answer, or the words of why not and whether Retry can help.
fn ac_of(r: &Result<Value, (u16, String)>) -> Ac {
    let said = |v: &Value| s(v, "error");
    match r {
        Err((404 | 405, _)) => Ac::No(m::NOT_SUPPORTED.into()),
        Err((403, _)) => Ac::No("Only the owner can set this".into()),
        Err((_, e)) if e.to_lowercase().contains("not valid json") => Ac::No(INVALID.into()),
        Err((409, e)) if !e.is_empty() => Ac::No(e.clone()),
        Err((0, _)) => Ac::Retry(String::new()),
        Err((_, e)) => Ac::Retry(e.clone()),
        Ok(v) if v.get("invalid").and_then(|x| x.as_bool()) == Some(true) || said(v).to_lowercase().contains("not valid json") => Ac::No(INVALID.into()),
        Ok(v) if v.get("ok").and_then(|x| x.as_bool()) == Some(false) => Ac::Retry(said(v)),
        Ok(v) => Ac::Ok(v.clone()),
    }
}

const INVALID: &str = "Claude Code\u{2019}s settings file is not valid JSON. Fix it on the server first.";

/// "Auto", or the size as the menus write it ("300k", "1M").
fn size(v: &str) -> String { match v.parse::<u64>() { Ok(n) if n > 0 => m::size_text(n), _ => "Auto".into() } }

impl NewChats {
    /// The value a row shows: the pick being saved, else what was saved.
    fn shown(&self, row: &str, saved: &str) -> String {
        match &self.trying { Some((r, v)) if r == row => v.clone(), _ => saved.to_string() }
    }

    fn error(&self, row: &str) -> String {
        match &self.refused { Some((r, e)) if r == row => e.clone(), _ => String::new() }
    }

    fn pick_mode(&mut self, v: &str, cx: &mut Context<Self>) {
        let name = MODES.iter().find(|(k, _)| *k == v).map(|(_, n)| *n).unwrap_or("");
        let said = if v.is_empty() { "New chats start with Claude Code\u{2019}s own setting".to_string() } else { format!("New chats start in {name}") };
        self.save_default("mode", v.to_string(), json!({ "permissionMode": v }), said, cx);
    }

    fn pick_ac_default(&mut self, v: &str, cx: &mut Context<Self>) {
        let body = match v.parse::<u64>() { Ok(n) => json!({ "autocompact": n }), _ => json!({ "autocompact": "" }) };
        self.save_default("ac", v.to_string(), body, format!("New chats: auto-compact {}", size(v)), cx);
    }

    fn save_default(&mut self, row: &'static str, v: String, body: Value, said: String, cx: &mut Context<Self>) {
        self.trying = Some((row.into(), v));
        self.refused = None;
        cx.notify();
        let me = cx.entity().downgrade();
        menus::raw(cx, "POST", "/api/chat-defaults".into(), body, move |r, cx| {
            let no = menus::refusal(&r, "Not saved");
            let _ = me.update(cx, |n, cx| {
                n.trying = None;
                match &no {
                    None => if let Ok(v) = &r { if v.get("permissionMode").is_some() || v.get("autocompact").is_some() { n.got = Got::Ok { mode: s(v, "permissionMode"), ac: s(v, "autocompact") }; } },
                    Some(e) => n.refused = Some((row.into(), e.clone())),
                }
                cx.notify();
            });
            if no.is_none() {
                if let Some(h) = cx.try_global::<Held>().map(|h| h.0.clone()) { load(&h, cx); }
                crate::composer::toast(cx, &said, false);
            }
        });
    }

    fn pick_ac_model(&mut self, id: String, name: String, v: String, cx: &mut Context<Self>) {
        let row = format!("m:{id}");
        self.trying = Some((row.clone(), v.clone()));
        self.refused = None;
        cx.notify();
        let me = cx.entity().downgrade();
        let value = match v.parse::<u64>() { Ok(n) => json!(n), _ => json!("auto") };
        menus::raw(cx, "POST", "/api/claude-autocompact".into(), json!({ "model": id, "value": value }), move |r, cx| {
            let a = ac_of(&r);
            let ok = matches!(a, Ac::Ok(_));
            let _ = me.update(cx, |n, cx| {
                n.trying = None;
                match a {
                    Ac::Ok(x) => n.ac = Ac::Ok(x),
                    Ac::No(e) | Ac::Retry(e) => n.refused = Some((row, if e.is_empty() { "That did not work".into() } else { e })),
                    _ => {}
                }
                cx.notify();
            });
            if ok { crate::composer::toast(cx, &format!("{name}: auto-compact {}", if v == "auto" { "Auto".to_string() } else { format!("at {}", size(&v)) }), false); }
        });
    }

    fn again(&mut self, cx: &mut Context<Self>) {
        self.got = Got::Loading;
        cx.notify();
        let e = cx.entity();
        load(&e, cx);
    }

    fn ac_again(&mut self, cx: &mut Context<Self>) {
        self.ac = Ac::Idle;
        let e = cx.entity();
        load_ac(&e, cx);
    }

    /// The mode row and, without Claude Code's own setting, today's auto-compact row.
    fn defaults_card(&self, own: bool, cx: &mut Context<Self>) -> Option<AnyElement> {
        let (mode, ac, off) = match &self.got {
            Got::Ok { mode, ac } => (mode.clone(), ac.clone(), None),
            Got::Off(e) => (String::new(), String::new(), Some(e.clone())),
            _ => return None,
        };
        let me = cx.entity().downgrade();
        let names: Vec<SharedString> = MODES.iter().map(|(_, n)| SharedString::from(*n)).collect();
        let now = self.shown("mode", &mode);
        let at = MODES.iter().position(|(k, _)| *k == now).unwrap_or(0);
        let me2 = me.clone();
        let mode_row = w::set_row("nc-mode", "Permission mode")
            .desc(off.clone().unwrap_or_else(|| "A chat can still change its own in its mode menu.".into()))
            .error(self.error("mode"))
            .off(off.is_some())
            .field(w::dropdown_of("nc-mode-pick", names, at, off.is_some() || self.trying.is_some(), false, move |i, _, cx| {
                let v = MODES[i].0;
                let _ = me2.update(cx, |n, cx| n.pick_mode(v, cx));
            }));
        let mut card = w::list_card().row(mode_row);
        if !own {
            let mut vals = vec![String::new()];
            vals.extend(SIZES.iter().map(|n| n.to_string()));
            let cur = self.shown("ac", if ac == "auto" { "" } else { &ac });
            if !cur.is_empty() && !vals.contains(&cur) { vals.push(cur.clone()); vals[1..].sort_by_key(|x| x.parse::<u64>().unwrap_or(0)); }
            let at = vals.iter().position(|x| *x == cur).unwrap_or(0);
            let words: Vec<SharedString> = vals.iter().map(|v| size(v).into()).collect();
            card = card.row(w::set_row("nc-ac", "Auto-compact")
                .desc(off.clone().unwrap_or_else(|| "How full the context gets before Claude Code compacts it, from the chat\u{2019}s next start.".into()))
                .error(self.error("ac"))
                .off(off.is_some())
                .field(w::dropdown_of("nc-ac-pick", words, at, off.is_some() || self.trying.is_some(), false, move |i, _, cx| {
                    let v = vals[i].clone();
                    let _ = me.update(cx, |n, cx| n.pick_ac_default(&v, cx));
                })));
        }
        Some(card.into_any_element())
    }

    /// Claude Code's own window, a row per model.
    fn models_part(&self, cx: &mut Context<Self>) -> AnyElement {
        let me = cx.entity().downgrade();
        let body: AnyElement = match &self.ac {
            Ac::Idle | Ac::Loading => div().into_any_element(),
            Ac::Retry(e) => w::not_loaded("nc-ac-lost", "auto-compact", &w::LoadError::Said(e.clone().into()), Some(w::act({ let me = me.clone(); move |_, cx| { let _ = me.update(cx, |n, cx| n.ac_again(cx)); } }))).into_any_element(),
            Ac::No(e) => w::notice("nc-ac-no", w::Tone::Warn, e.clone()).into_any_element(),
            Ac::Ok(x) if x.get("env").is_some_and(|e| !e.is_null()) => w::notice("nc-ac-no", w::Tone::Warn, "Set on the server by CLAUDE_CODE_AUTO_COMPACT_WINDOW").into_any_element(),
            Ac::Ok(x) => {
                let sizes: Vec<u64> = x.get("sizes").and_then(|a| a.as_array()).map(|a| a.iter().filter_map(|n| n.as_u64()).collect()).filter(|l: &Vec<u64>| !l.is_empty()).unwrap_or_else(|| SIZES.to_vec());
                let mut card = w::list_card();
                for (i, md) in x.get("models").and_then(|a| a.as_array()).cloned().unwrap_or_default().iter().enumerate() {
                    let id = Some(s(md, "full")).filter(|f| !f.is_empty()).unwrap_or_else(|| s(md, "id"));
                    let name = Some(s(md, "name")).filter(|f| !f.is_empty()).unwrap_or_else(|| id.clone());
                    let win = md.get("window").and_then(|n| n.as_u64()).unwrap_or(0);
                    let saved = Some(s(md, "value")).filter(|v| !v.is_empty()).unwrap_or_else(|| "auto".into());
                    let mut list: Vec<u64> = sizes.iter().copied().filter(|n| win == 0 || *n <= win).collect();
                    if let Ok(n) = saved.parse::<u64>() { if !list.contains(&n) { list.push(n); list.sort(); } }
                    let mut vals = vec!["auto".to_string()];
                    vals.extend(list.iter().map(|n| n.to_string()));
                    let row = format!("m:{id}");
                    let cur = self.shown(&row, &saved);
                    let at = vals.iter().position(|v| *v == cur).unwrap_or(0);
                    let words: Vec<SharedString> = vals.iter().map(|v| size(v).into()).collect();
                    let (me, id2, name2) = (me.clone(), id.clone(), name.clone());
                    card = card.row(w::set_row(("nc-model", i), name.clone()).error(self.error(&row))
                        .field(w::dropdown_of(("nc-model-pick", i), words, at, self.trying.is_some(), false, move |k, _, cx| {
                            let v = vals[k].clone();
                            let _ = me.update(cx, |n, cx| n.pick_ac_model(id2.clone(), name2.clone(), v, cx));
                        })));
                }
                card.into_any_element()
            }
        };
        // `.st-part` (Settings' kit::part): the head right over the card
        // (its own 8 under it taken back), the words 8 under.
        div().flex().flex_col().min_w_0()
            .child(div().mb(-T::S_2).child(w::sect("nc-ac-sect", "Auto-compact")))
            .child(body)
            .child(div().mt(T::S_2).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t2()).child("How full the context gets before Claude Code compacts it. Kept in Claude Code\u{2019}s own settings: every chat and terminal of that model uses it, and a running chat can change it at once in its model menu."))
            .into_any_element()
    }

    /// For the tests (the Settings page's state under "newChats").
    pub fn state(&self) -> Value {
        let (got, mode, ac) = match &self.got {
            Got::Loading => ("loading", String::new(), String::new()),
            Got::Ok { mode, ac } => ("ok", mode.clone(), ac.clone()),
            Got::Off(e) => ("off", e.clone(), String::new()),
            Got::Lost(e) => ("lost", e.clone(), String::new()),
        };
        let ac_state = match &self.ac { Ac::Idle => json!("idle"), Ac::Loading => json!("loading"), Ac::Ok(v) => v.clone(), Ac::No(e) => json!({ "no": e }), Ac::Retry(e) => json!({ "retry": e }) };
        json!({ "got": got, "mode": mode, "autocompact": ac, "models": ac_state, "refused": self.refused.as_ref().map(|(r, e)| json!({ "row": r, "words": e })), "trying": self.trying.is_some() })
    }
}

/// The page's state for the tests (null before Settings drew it).
pub fn state(cx: &App) -> Value { cx.try_global::<Held>().map(|h| h.0.read(cx).state()).unwrap_or(Value::Null) }

impl Render for NewChats {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("new-chats");
        let own = crundi_shell::caps::has(cx, "claude-autocompact-settings") == Some(true);
        let me = cx.entity().downgrade();
        let lost = match &self.got {
            Got::Lost(e) => Some(w::not_loaded("nc-lost", "what new chats start with", &w::LoadError::Said(if e == "Could not load it" { "".into() } else { e.clone().into() }),
                Some(w::act(move |_, cx| { let _ = me.update(cx, |n, cx| n.again(cx)); }))).into_any_element()),
            _ => None,
        };
        let card = self.defaults_card(own, cx);
        let models = if own { Some(self.models_part(cx)) } else { None };
        // (Two parts of the page, as far apart as the page's sections: view_page's 24.)
        div().id("new-chats").flex().flex_col().gap(T::S_6)
            .children(lost)
            .children(card)
            .children(models)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[::core::prelude::v1::test]
    fn what_a_load_says() {
        assert_eq!(got_of(&Ok(json!({ "ok": true, "permissionMode": "plan", "autocompact": 300000 }))), Got::Ok { mode: "plan".into(), ac: "300000".into() });
        assert_eq!(got_of(&Err((404, String::new()))), Got::Off(m::NOT_SUPPORTED.into()));
        assert_eq!(got_of(&Err((403, "Only the owner can change this".into()))), Got::Off("Only the owner can set this".into()));
        assert_eq!(got_of(&Err((0, "down".into()))), Got::Lost(String::new()));
        assert_eq!(got_of(&Err((500, "Disk full".into()))), Got::Lost("Disk full".into()));
        assert_eq!(ac_of(&Err((409, "Claude Code's settings file is not valid JSON".into()))), Ac::No(INVALID.into()));
        assert_eq!(ac_of(&Ok(json!({ "ok": false, "invalid": true, "error": "x" }))), Ac::No(INVALID.into()));
        assert_eq!(ac_of(&Err((409, "Set on the server by CLAUDE_CODE_AUTO_COMPACT_WINDOW".into()))), Ac::No("Set on the server by CLAUDE_CODE_AUTO_COMPACT_WINDOW".into()));
        assert_eq!(ac_of(&Err((405, String::new()))), Ac::No(m::NOT_SUPPORTED.into()));
        assert_eq!(ac_of(&Err((502, "Bad gateway".into()))), Ac::Retry("Bad gateway".into()));
        assert_eq!(size(""), "Auto");
        assert_eq!(size("auto"), "Auto");
        assert_eq!(size("400000"), "400k");
        assert_eq!(size("1000000"), "1M");
    }
}
