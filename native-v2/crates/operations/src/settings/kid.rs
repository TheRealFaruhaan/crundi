//! Kid mode's page (docs/build/redesign-8-4b.md 16.4; the web's
//! crundi-settings-cru.js, `id: 'kid'`): start it here, how kid Cru talks, the
//! games made overnight, and what Cru keeps of the child. While it runs, its
//! note stands first (note.rs) and what the server then refuses is off. What
//! the child learns and the games are entities of their own (progress.rs,
//! games.rs). The PIN is on "PIN and PC lock".

mod games;
mod note;
mod progress;
mod sizes;

use super::{frame, pages::PageView};
use crate::{compat::AreaEvent, services::kit as net, skills::{kit::{self, n, s, Held, Hold}, sheet::{self, Field, Kind, Spec}}};
use crundi_theme::Ico;
use crundi_widgets as w;
use games::Games;
use gpui::*;
use note::Note;
use progress::Progress;
use serde_json::{json, Map, Value};

const ABOUT: &str = "A locked full screen where Cru is your child\u{2019}s friend: learning games, chats and stories, and only the YouTube channels you approve. It has its own conversation and never sees your work. If your child says something worrying, Cru answers kindly, sends them to a grown-up they trust, and sends you a short note. Nothing is recorded. Cru can also start it when you ask.";
const RUNS: &str = "Kid mode is on: end it to change these";
const NIGHT: &str = "Your own Claude Code improves a game or two and makes a new one, from what your child played. Each change is checked for safety before it is used; one that fails stays off.";
const VOICES: [(&str, &str); 6] = [("flux-gemma-en", "Gemma, lively"), ("flux-heather-en", "Heather"), ("flux-brooke-en", "Brooke"), ("flux-meghan-en", "Meghan"), ("flux-cole-en", "Cole"), ("", "Same as Cru")];

/// Where the server has kid mode.
pub fn when(cx: &App) -> bool { frame::know(cx, |k| k.kid.is_object()) }
pub fn news(cx: &App) -> Option<SharedString> { on(cx).then(|| "On now".into()) }
pub(self) fn on(cx: &App) -> bool { frame::know(cx, |k| k.kid["on"] == true) }

pub struct Kid {
    hold: Hold,
    /// `/api/voice/settings` (Null: an older server, or it could not be read).
    set: Value,
    /// What your child calls you, and your instructions: not told while it runs.
    name: String,
    /// It is on: what the page was last drawn for.
    ran: bool,
    note: Entity<Note>,
    progress: Entity<Progress>,
    games: Entity<Games>,
    remembers: Entity<w::LogView>,
    told: Entity<w::LogView>,
    _sub: Subscription,
}

impl Kid {
    fn new(cx: &mut Context<Self>) -> Self {
        let know = frame::know_ent(cx);
        let box_ = |cx: &mut Context<Self>, label: &'static str| cx.new(|cx| { let mut l = w::LogView::output(label, cx); l.set_follow(false, cx); l });
        let _sub = cx.observe(&know, |_, _, cx| cx.notify());
        Kid { hold: Hold::new("kid mode"), set: Value::Null, name: String::new(), ran: false, note: cx.new(Note::new), progress: cx.new(|_| Progress::new()), games: cx.new(|_| Games::new()),
            remembers: box_(cx, "What kid Cru remembers"), told: box_(cx, "Your instructions for kid Cru"), _sub }
    }
    fn take(&mut self, v: &Value, cx: &mut Context<Self>) -> bool {
        let was = (self.set.clone(), self.name.clone());
        let kid = v["kid"].clone();
        if v["set"]["ok"] == true { self.set = v["set"].clone(); }
        // While it runs the server keeps these to itself: what was read before stays.
        if kid["on"] != true || self.told.read(cx).buf().is_empty() {
            self.name = s(&kid, "parentName");
            say(&self.told, &s(&kid, "instructions"), "None yet", cx);
            say(&self.remembers, &s(&v["friend"], "text"), "Nothing yet", cx);
        }
        self.ran = kid["on"] == true;
        cx.defer(move |cx| frame::learn(cx, |k| k.kid = kid));
        was != (self.set.clone(), self.name.clone())
    }
    /// The night's three, with one of them changed: the server takes them whole.
    fn night(&self) -> (bool, String, String) {
        let g = &self.set["kidGames"];
        let or = |k: &str, d: &str| Some(s(g, k)).filter(|t| !t.is_empty()).unwrap_or_else(|| d.into());
        (self.hold.on("improve", g["improve"] != false), self.hold.text("from", &or("from", "01:00")), self.hold.text("to", &or("to", "05:00")))
    }
}

fn say(e: &Entity<w::LogView>, text: &str, none: &str, cx: &mut Context<Kid>) {
    let text = if text.trim().is_empty() { none } else { text.trim_end() }.to_string();
    e.update(cx, |e, cx| e.set(&text, cx));
}

fn load(me: &Entity<Kid>, cx: &mut App) {
    kit::read(me, |api| {
        let kid = api.get("/api/voice/kid")?;
        if kid["ok"] != true { return Ok(kid); }
        let or = |path: &str| api.get(path).unwrap_or(Value::Null);
        Ok(json!({ "ok": true, "kid": kid, "set": or("/api/voice/settings"), "friend": or("/api/voice/kid/friend") }))
    }, |p, v, cx| p.take(&v, cx), cx);
    let p = me.read(cx);
    let (progress, games) = (p.progress.clone(), p.games.clone());
    progress::load(&progress, cx);
    games::load(&games, true, cx);
}

/// "What your child calls you".
fn name(me: &Entity<Kid>, window: &mut Window, cx: &mut App) {
    if on(cx) { return net::info(cx, "End kid mode first"); }
    let (now, me) = (me.read(cx).name.clone(), me.downgrade());
    let field = Field::new("name", Kind::Text, "", now).hint("Daddy, Mummy, Baba").check(|v| if v.trim().chars().count() > 60 { "At most 60 letters".into() } else { String::new() });
    sheet::open(Spec { title: "What your child calls you".into(), ok: "Save".into(), fields: vec![field], ..Default::default() }, move |vals, reply, cx| {
        let body = json!({ "name": vals.get("name").map(|v| v.trim()).unwrap_or("") });
        let me = me.clone();
        net::go(cx, move |api| api.post("/api/voice/kid/parent-name", &body), move |r, cx| match net::meant(r) {
            Ok(v) => {
                reply.done(cx);
                // (The server's own: it leaves out what a name has not.) The line is one of the instructions: they are read again.
                if let Some(me) = me.upgrade() { me.update(cx, |p, cx| { p.name = s(&v, "parent"); cx.notify(); }); load(&me, cx); }
            }
            Err(e) => reply.refused(kit::why(&e), cx),
        });
    }, window, cx);
}

impl Held for Kid {
    fn hold(&self) -> &Hold { &self.hold }
    fn hold_mut(&mut self) -> &mut Hold { &mut self.hold }
    fn choose(me: &Entity<Self>, name_: &str, v: &str, window: &mut Window, cx: &mut App) -> bool {
        if !me.read(cx).hold.ready() { return false; }
        let running = on(cx);
        match name_ {
            "start" => {
                if running || me.read(cx).hold.busy("start") || frame::know(cx, |k| k.kid["pinSet"] != true) { return true; }
                kit::save(me, "start", Value::Null, |api| api.post("/api/voice/kid/start", &json!({ "by": "settings", "page": crundi_core::api::page_id() })), |_, v, cx| cx.defer(move |cx| {
                    frame::learn(cx, |k| if let (Some(k), Some(v)) = (k.kid.as_object_mut(), v.as_object()) { k.extend(v.clone()); });
                    // The kid screen opens on the PC it was started on: Desktop's.
                    let Some(stores) = crundi_shell::try_stores(cx) else { return };
                    kit::with_window(cx, move |window, cx| { crundi_shell::run_action(&stores, "kid-here", window, cx); });
                }), cx);
            }
            "pin" => { super::open("pin", cx); }
            "name" => name(me, window, cx),
            "clear" => {
                if running { return true; }
                let me = me.downgrade();
                kit::sure("Clear what kid Cru remembers?", "It starts again with your child, as if they had just met.", "Clear", true, |api| api.delete("/api/voice/kid/friend"), move |_, cx| {
                    let _ = me.update(cx, |p, cx| { let e = p.remembers.clone(); say(&e, "", "Nothing yet", cx); });
                }, window, cx);
            }
            "kidChattiness" | "kidVoice" | "kidPauseMs" | "kidReflex" => {
                if running { return true; }
                let (shown, sent) = match name_ {
                    "kidReflex" => (json!(v == "true"), json!(v == "true")),
                    "kidPauseMs" => { let Ok(x) = v.parse::<f64>() else { return false }; (json!(v), json!(x as i64)) }
                    _ => (json!(v), json!(v)),
                };
                put(me, name_, shown, name_, sent, cx);
            }
            "improve" | "from" | "to" => {
                if running { return true; }
                let (mut improve, mut from, mut to) = me.read(cx).night();
                let shown = match name_ { "improve" => { improve = v == "true"; json!(improve) } "from" => { from = v.into(); json!(v) } _ => { to = v.into(); json!(v) } };
                put(me, name_, shown, "kidGames", json!({ "improve": improve, "from": from, "to": to }), cx);
            }
            _ => return false,
        }
        true
    }
}

/// One of the voice settings, saved at once.
fn put(me: &Entity<Kid>, row: &str, shown: Value, key: &str, sent: Value, cx: &mut App) {
    let mut body = Map::new();
    body.insert(key.into(), sent);
    kit::save(me, row.to_string(), shown, move |api| api.post("/api/voice/settings", &Value::Object(body)), |p, v, _| p.set = v, cx);
}

impl Kid {
    fn talks(&self, cx: &Context<Self>, off: bool) -> kit::Part {
        let v = &self.set;
        let own = |l: &[(&str, &str)]| l.iter().map(|(a, b)| (a.to_string(), SharedString::from(b.to_string()))).collect::<Vec<_>>();
        let pause = Some(n(v, "kidPauseMs")).filter(|x| *x > 0.).unwrap_or(3200.);
        let card = w::list_card()
            .row(kit::pick_row(self, cx, "kidChattiness", "Chattiness", "", own(&[("quiet", "Quiet"), ("normal", "Normal"), ("chatty", "Chatty")]), &s(v, "kidChattiness"), off))
            .row(kit::pick_row(self, cx, "kidVoice", "Voice", "", own(&VOICES), &s(v, "kidVoice"), off))
            .row(kit::pick_row(self, cx, "kidPauseMs", "Wait before answering", "Small children pause longer.", kit::numbers(&[2500., 3200., 4000., 5000.], pause, |x| format!("{} seconds", kit::num(x / 1000.))), &kit::num(pause), off))
            .row(kit::switch_row(self, cx, "kidReflex", "Instant cheers in games", "A quick line the moment something goes right, or is tried again.", v["kidReflex"] != false, off));
        kit::part("st-kid-talks", "How kid Cru talks").child(card).words(if off { RUNS } else { "" })
    }

    fn overnight(&self, cx: &Context<Self>, off: bool) -> kit::Part {
        let (improve, from, to) = self.night();
        let time = |row: &'static str, label: &'static str, now: String| {
            let r = w::set_row(kit::row_id(row), label).error(self.hold.wrong(row)).off(off);
            // (The picker has no off of its own.)
            if off { return r.field(w::dropdown_of(row, vec![now.into()], 0, true, true, |_, _, _| {})); }
            let me = cx.weak_entity();
            r.field(w::when(row, w::WhenKind::Time, &now, w::WhenOpts::default(), move |v, window, cx| { let me = me.clone(); window.defer(cx, move |window, cx| if let Some(me) = me.upgrade() { Kid::choose(&me, row, &v, window, cx); }); }).full())
        };
        let card = w::list_card().row(kit::switch_row(self, cx, "improve", "On a night after it was used", "", improve, off)).row(time("from", "From", from)).row(time("to", "To", to));
        kit::part("st-kid-night", "Improve games overnight").child(card).words(NIGHT)
    }
}

impl Render for Kid {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-kid");
        let page = w::view_page("settings-kid-page").form().scroll(&self.hold.scroll);
        let me = cx.weak_entity();
        if let Some(e) = kit::waiting(self, Ico::Smile, move |_, cx| if let Some(me) = me.upgrade() { load(&me, cx) }) { return page.section(e); }
        let (off, pin, since) = frame::know(cx, |k| (k.kid["on"] == true, k.kid["pinSet"] == true, kit::at(&k.kid["since"])));
        let mut page = page;
        if off {
            page = page.section(kit::part("st-kid-on", "").child(self.note.clone()).words(format!("{}On its own screen only the PIN ends it.", if since.is_empty() { String::new() } else { format!("Since {since}. ") })));
        }
        let start = w::set_row("row-start", "Start kid mode here").desc(if pin { "" } else { "Set a PIN first: it is the only way out." }).error(self.hold.wrong("start")).off(off || !pin)
            .control(kit::button(self, cx, "start", "Start", w::Kind::Primary, false, None, off || !pin));
        let uses = w::set_row("row-uses", "Uses your PIN").value(if pin { "Set" } else { "Not set" }).go(kit::act(cx, "pin", ""));
        page = page.section(kit::part("st-kid-start", "").child(w::list_card().row(start).row(uses)).words(ABOUT));
        if self.set.is_object() { page = page.section(self.talks(cx, off)).section(self.overnight(cx, off)); }
        page = page.section(self.progress.clone());
        if self.games.read(cx).shown() { page = page.section(self.games.clone()); }
        let name = w::set_row("row-name", "What your child calls you").desc("\u{201c}Let me ask Daddy!\u{201d} Empty: your grown-up.").value(if self.name.is_empty() { "Not set".to_string() } else { self.name.clone() }).go(kit::act(cx, "name", ""));
        page.section(w::list_card().row(name))
            .section(kit::part("st-kid-remembers", "What kid Cru remembers").right(kit::button(self, cx, "clear", "Clear", w::Kind::Default, true, None, off)).child(w::output_box(&self.remembers)).words("A first name and likes only, never an address, a school or anything private."))
            .section(kit::part("st-kid-told", "Your instructions for kid Cru").child(w::output_box(&self.told)).words("Tell Cru outside kid mode (\u{201c}the kid\u{2019}s name is Sara\u{201d}, \u{201c}no videos after 7 pm\u{201d}), or edit kid-mode.md in its notebook. Kid mode can only read it."))
    }
}

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> {
    let e = cx.new(Kid::new);
    // The games come after the page: it draws again with them.
    let games = e.read(cx).games.clone();
    e.update(cx, |_, cx| cx.observe(&games, |_, _, cx| cx.notify()).detach());
    Box::new(View(e))
}

struct View(Entity<Kid>);
impl PageView for View {
    fn view(&self) -> AnyView { self.0.clone().into() }
    fn opened(&self, cx: &mut App) { if self.0.read(cx).hold.stale() { load(&self.0, cx); } }
    fn stale(&self, cx: &mut App) { self.0.update(cx, |p, _| p.hold.old()); }
    fn dirty(&self, _: &App) -> bool { false }
    fn save(&self, _: &mut Window, _: &mut App) {}
    fn act(&self, name: &str, args: &[String], window: &mut Window, cx: &mut App) -> bool {
        let a = |i: usize| args.get(i).map(String::as_str).unwrap_or("");
        let p = self.0.read(cx);
        let (note, progress, games) = (p.note.clone(), p.progress.clone(), p.games.clone());
        match name {
            "form" => sheet::drive(a(0), a(1), window, cx),
            "note" => Note::press(&note, a(0), window, cx),
            "progress" => Progress::choose(&progress, a(0), a(1), window, cx),
            "game" => Games::choose(&games, a(0), a(1), window, cx),
            _ => Kid::choose(&self.0, name, a(0), window, cx),
        }
    }
    fn event(&self, e: &AreaEvent, cx: &mut App) {
        let p = self.0.read(cx);
        match e {
            AreaEvent::Server("voice-kid", v) if p.hold.ready() && (v["on"] == true) != p.ran => load(&self.0, cx),
            // Made or improved overnight, or switched from another device.
            AreaEvent::Server("voice-kid-games", _) if p.games.read(cx).shown() => { let g = p.games.clone(); games::load(&g, false, cx); }
            AreaEvent::Server("voice-settings", _) if p.hold.ready() => load(&self.0, cx),
            _ => {}
        }
    }
    fn state(&self, cx: &App) -> Value {
        let p = self.0.read(cx);
        let v = &p.set;
        let (improve, from, to) = p.night();
        let words = |e: &Entity<w::LogView>| e.read(cx).buf().text(false);
        json!({ "state": p.hold.word(), "hold": p.hold.state(), "on": on(cx), "pinSet": frame::know(cx, |k| k.kid["pinSet"] == true), "chattiness": p.hold.text("kidChattiness", &s(v, "kidChattiness")), "voice": p.hold.text("kidVoice", &s(v, "kidVoice")),
            "pause": p.hold.text("kidPauseMs", &kit::num(n(v, "kidPauseMs"))), "reflex": p.hold.on("kidReflex", v["kidReflex"] != false), "improve": improve, "from": from, "to": to, "name": p.name,
            "remembers": words(&p.remembers), "told": words(&p.told), "note": p.note.read(cx).state(cx), "progress": p.progress.read(cx).state(), "games": p.games.read(cx).state(), "form": sheet::state(cx) })
    }
}

#[cfg(test)]
#[path = "kid_tests.rs"]
mod tests;
