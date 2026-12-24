//! The mode and model pills and their menus (redesign-8-2.md 9.2; the web's
//! `modeMenu`, `useAsDefault`, `modelMenu`, `effortMenu`, `compactMenu`,
//! `setAutocompactLive`, `chooseModel`, `setEffort`, `setUltracode`). The
//! rows, words, ticks and reasons are `crundi_core::models`'; this file
//! draws the pills, opens the one menu over them, and sends a choice.
//!
//! A choice shows at once and is taken back with the server's words in the
//! chat's alert line when refused (a route an older server lacks: "This
//! server does not support it"). Rows that keep the menu open (Use as
//! default, Ultracode, the submenu rows) and the Effort and Auto-compact
//! submenus in place open it again over the same pill with the new rows.
//!
//! The server's lists are shared by every composer (`Shared`): the models
//! (`/api/chat-models`, when the server has `chat-models`) and the defaults
//! for new chats (`/api/chat-defaults`; 403: a collaborator, `confined`).
//! Asked once a chat is running and again when a menu opens (the models at
//! most once a minute), never on a clock.

use super::Composer;
use crate::store::ChatStore;
use crundi_core::models::{self as m, Act, Defaults, Facts, Menu, ModelInfo, Row, Win};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};
use std::time::{Duration, Instant};

/// The server's lists every composer reads.
#[derive(Default)]
pub struct Shared {
    pub models: Vec<ModelInfo>,
    pub defaults: Option<Defaults>,
    pub confined: bool,
    models_at: Option<Instant>,
    asked: bool,
}

struct Handle(Entity<Shared>);
impl Global for Handle {}

/// The shared lists' entity (every composer observes it).
pub fn shared(cx: &mut App) -> Entity<Shared> {
    if let Some(h) = cx.try_global::<Handle>() { return h.0.clone(); }
    let e = cx.new(|_| Shared::default());
    cx.set_global(Handle(e.clone()));
    e
}

/// Ask the server for its lists: once (`fresh` false) or again (a menu opens).
pub fn load(cx: &mut App, fresh: bool) {
    let sh = shared(cx);
    let (asked, at) = { let s = sh.read(cx); (s.asked, s.models_at) };
    if asked && !fresh { return; }
    sh.update(cx, |s, _| s.asked = true);
    if crundi_shell::caps::has(cx, "chat-models") != Some(false) && at.is_none_or(|t| !fresh || t.elapsed() > Duration::from_secs(60)) {
        let sh2 = sh.clone();
        crundi_shell::call(cx, |api| api.get("/api/chat-models"), move |r, cx| {
            let l = r.map(|v| m::parse_models(&v)).unwrap_or_default();
            if l.is_empty() { return; }
            sh2.update(cx, |s, cx| { s.models_at = Some(Instant::now()); if s.models != l { s.models = l; cx.notify(); } });
        });
    }
    let sh2 = sh.clone();
    post_raw(cx, "GET", "/api/chat-defaults".into(), Value::Null, move |r, cx| {
        let (confined, d) = match r {
            Ok(v) if v.get("ok").and_then(|o| o.as_bool()) != Some(false) => (false, Some(Defaults { permission_mode: s(&v, "permissionMode"), autocompact: s(&v, "autocompact") })),
            Err((403, _)) => (true, None),
            _ => (false, None),
        };
        sh2.update(cx, |s, cx| if s.confined != confined || s.defaults != d { s.confined = confined; s.defaults = d; cx.notify(); });
    });
}

/// After a sign-out or another server: asked again.
pub fn forget(cx: &mut App) { let sh = shared(cx); sh.update(cx, |s, cx| { *s = Shared::default(); cx.notify(); }); }

fn s(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }

/// A call whose refusal keeps its status (404 and 405: the server lacks the
/// route). `done` gets the answer, or (status, words); 0 when not reached.
fn post_raw(cx: &mut App, method: &'static str, path: String, body: Value, done: impl FnOnce(Result<Value, (u16, String)>, &mut App) + 'static) {
    use crundi_core::api::ApiError;
    let Some(api) = crundi_shell::api(cx) else { return };
    crundi_shell::run(cx, move || match method { "GET" => api.get(&path), "DELETE" => api.delete(&path), _ => api.post(&path, &body) }, move |r, cx| match r {
        Err(ApiError::SignedOut) => { let st = crundi_shell::stores(cx); st.session.update(cx, |s, cx| s.sign_out("Your sign-in ended. Sign in again.", cx)); }
        Err(ApiError::Status(code, msg)) => done(Err((code, msg)), cx),
        Err(e @ ApiError::Net(_)) => done(Err((0, e.to_string())), cx),
        Ok(v) => done(Ok(v), cx),
    });
}

/// The same for the chat crate's other parts (Settings › New chats).
pub(crate) fn raw(cx: &mut App, method: &'static str, path: String, body: Value, done: impl FnOnce(Result<Value, (u16, String)>, &mut App) + 'static) { post_raw(cx, method, path, body, done) }

/// A chat route's answer as the alert line words it: None when it went
/// through, else the server's words (or `what` and why).
pub(crate) fn refusal(r: &Result<Value, (u16, String)>, what: &str) -> Option<String> {
    match r {
        Ok(v) if v.get("ok").and_then(|o| o.as_bool()) == Some(false) => Some(Some(s(v, "error")).filter(|e| !e.is_empty()).unwrap_or_else(|| what.to_string())),
        Ok(_) => None,
        Err((404 | 405, _)) => Some(m::NOT_SUPPORTED.into()),
        Err((0, e)) => Some(format!("{what}: {}", plain(e))),
        Err((code, e)) => Some(if e.is_empty() { format!("{what}: the server answered {code}") } else { e.clone() }),
    }
}

/// The web's plainErr: a lost connection in words, no closing stop.
pub(crate) fn plain(e: &str) -> String {
    let l = e.to_lowercase();
    if l.contains("cannot be reached") || l.contains("failed to fetch") || l.contains("network") { return "the server cannot be reached".into(); }
    e.trim_end_matches('.').to_string()
}

/// A POST to this chat's route, refused words to its alert line (the
/// choice taken back by `undo`), cleared when it goes through; `ok` reads the answer.
pub(crate) fn post_chat(store: &Entity<ChatStore>, route: &str, body: Value, what: &'static str, undo: impl FnOnce(&mut ChatStore, &mut Context<ChatStore>) + 'static,
    ok: impl FnOnce(&Value, &mut ChatStore, &mut Context<ChatStore>) + 'static, cx: &mut App) {
    let id = store.read(cx).id.clone();
    let st = store.downgrade();
    let route = route.to_string();
    // Parked (a choice in Peek: the model menu, the mode…): resumed first,
    // then the choice goes to the chat it is live as (the web's peekFetch);
    // refused, the card says why and the choice is taken back.
    crate::log::parked::live_then(&id, cx, move |live, cx| {
        let Some(live) = live else { let _ = st.update(cx, |s, cx| { undo(s, cx); cx.notify(); }); return };
        post_raw(cx, "POST", format!("/api/ui-sessions/{live}/{route}"), body, move |r, cx| {
            let _ = st.update(cx, |s, cx| match refusal(&r, what) {
                None => { s.clear_alert(cx); if let Ok(v) = &r { ok(v, s, cx); } }
                Some(e) => { undo(s, cx); s.alert(e, None, cx); }
            });
        });
    });
}

// ─── What the menus read ───

/// The composer's facts, with the shared lists and the server's capabilities.
pub fn with_facts<R>(c: &Composer, cx: &App, f: impl FnOnce(&Facts) -> R) -> R {
    let sh = cx.try_global::<Handle>().map(|h| h.0.read(cx));
    let none: Vec<ModelInfo> = vec![];
    let caps = |n: &str| crundi_shell::caps::has(cx, n);
    let cm = &c.meta;
    let st = c.state_now();
    let mode = m::norm_mode(&cm.mode);
    let facts = Facts {
        mode, skip: cm.skip, bypass: cm.bypass.as_ref(), confined: sh.is_some_and(|s| s.confined), live: cm.running && !c.exited,
        working: matches!(st.as_str(), "working" | "needs-input"), caps: &caps,
        models: sh.map(|s| s.models.as_slice()).unwrap_or(&none), model_id: cm.model_id.as_deref().filter(|m| !m.is_empty()).unwrap_or(if cm.model.is_empty() { c.pk_model.as_str() } else { "" }),
        model: if cm.model.is_empty() { &c.pk_model } else { &cm.model },
        effort: cm.effort.as_deref().unwrap_or(""), per_turn_effort: cm.per_turn_effort, ultracode: cm.ultracode.unwrap_or(false),
        ultracode_available: cm.ultracode_available, context: cm.context.as_ref(), autocompact: cm.autocompact.as_deref().unwrap_or(""),
        ac_pending: c.ac_pending, defaults: sh.and_then(|s| s.defaults.as_ref()),
    };
    f(&facts)
}

// ─── The pills ───

fn lead_icon(name: &str) -> IconName {
    match name {
        "shield" => IconName::Shield,
        "pencil" => IconName::Pencil,
        "list" => IconName::List,
        "zap" => IconName::Zap,
        "slash" => IconName::Slash,
        "shield-alert" => IconName::ShieldAlert,
        "star" => IconName::Star,
        "chevron-left" => IconName::ChevronLeft,
        _ => IconName::Circle,
    }
}

/// The mode pill: its icon and name ("Accept edits"), the short word under
/// 483 of the bar ("Edits"), the icon alone under 326.
pub fn mode_pill(c: &mut Composer, window: &mut Window, cx: &mut Context<Composer>) -> AnyElement {
    let md = m::mode_of(m::norm_mode(&c.meta.mode));
    let bar = c.width - T::S_4 - px(2.);
    let label = if bar > px(0.) && bar <= px(326.) { "" } else if bar > px(0.) && bar <= px(483.) { md.short } else { md.name };
    let anchor = w::Anchor::of("cc-mode-a", window, cx);
    let a = anchor.clone();
    c.anchors[0] = anchor.clone();
    let open = c.menu.as_deref() == Some("mode");
    w::tip(w::select_pill("cc-mode", Some(lead_icon(md.icon)), label, open).child(anchor.measure())
        .on_click(cx.listener(move |this, _, window, cx| open_menu(this, "mode", a.bounds(), window, cx))),
        format!("Permission mode: {}. Change", md.name)).into_any_element()
}

/// The model pill: the family, its version ("Opus 5.5"); the family alone
/// under 348, no chevron under 299 (the bar's content width).
pub fn model_pill(c: &mut Composer, window: &mut Window, cx: &mut Context<Composer>) -> AnyElement {
    let (fam, ver, tip) = with_facts(c, cx, |f| { let (a, b) = m::pill_words(f); let n = f.name(); (a, b, if n.is_empty() { "Model".to_string() } else { m::now_line(f) }) });
    let bar = c.width - T::S_4 - px(2.);
    let label = if bar > px(0.) && bar <= px(348.) { fam } else { format!("{fam}{ver}") };
    let anchor = w::Anchor::of("cc-model-a", window, cx);
    let a = anchor.clone();
    c.anchors[1] = anchor.clone();
    let open = c.menu.as_deref() == Some("model");
    w::tip(w::select_pill("cc-model", None, label, open).min_w(px(36.)).child(anchor.measure())
        .on_click(cx.listener(move |this, _, window, cx| open_menu(this, "model", a.bounds(), window, cx))), tip).into_any_element()
}

// ─── The menus ───

/// The menu's rows for the one menu. A row's id is its item's index
/// (`sub:index` for a submenu's); a row that opens a submenu in place is
/// named by it ("effort", "compact"). A submenu's own way back is the menu's
/// (menu.rs draws it), so the model's back row is left out.
pub(crate) fn rows_of(menu: &Menu) -> Vec<w::MenuRow> { rows_in(menu, "") }

fn rows_in(menu: &Menu, sub: &str) -> Vec<w::MenuRow> {
    let mut out = vec![w::MenuRow::title(menu.title.clone())];
    if !menu.desc.is_empty() { out.push(w::MenuRow::desc_line(menu.desc.clone())); }
    let (mut sep, mut back, mut n) = (false, false, 0usize);
    for r in &menu.rows {
        // The item's index in `menu.items()`, as the pick finds it.
        let ix = n;
        if matches!(r, Row::Item(_)) { n += 1; }
        match r {
            Row::Sep => { if back { back = false; } else { sep = true; } }
            Row::Note(t) => { out.push(w::MenuRow::note(t.clone())); sep = false; }
            Row::Item(i) if i.act == Act::Open("") => back = true,
            Row::Item(i) => {
                back = false;
                let id = match &i.act { Act::Open(s) => s.to_string(), _ if sub.is_empty() => ix.to_string(), _ => format!("{sub}:{ix}") };
                let mut row = w::MenuRow::item(id, i.title.clone()).on(i.checked && !i.switch);
                row = if i.off { row.unavailable(i.desc.clone()) } else { row.desc(i.desc.clone()) };
                if let Some(l) = i.lead { row = row.icon(lead_icon(l)); }
                if let Some(k) = &i.key { row = row.key(k.clone()); }
                if let Some(v) = &i.value { row = row.value(v.clone()); }
                if i.switch { row = row.switch(i.checked); }
                if i.keep { row = row.keep(); }
                if sep { row = row.sep(); sep = false; }
                out.push(row);
            }
        }
    }
    out
}

/// The menu for a pill ("mode", "model" or one of its submenus).
fn menu_for(c: &Composer, which: &str, sub: &str, cx: &App) -> Menu {
    with_facts(c, cx, |f| if which == "mode" { m::mode_menu(f) } else { m::model_menu(f, sub) })
}

/// A pill's rows as the menu draws them: the model menu's Effort and
/// Auto-compact carry their rows, opened in place.
fn pill_rows(c: &Composer, which: &str, cx: &App) -> Vec<w::MenuRow> {
    let mut rows = rows_of(&menu_for(c, which, "", cx));
    if which == "model" {
        for sub in ["effort", "compact"] {
            let kids = rows_in(&menu_for(c, which, sub, cx), sub);
            if let Some(r) = rows.iter_mut().find(|r| r.id == sub && !r.off) { *r = std::mem::take(r).more(kids); }
        }
    }
    rows
}

/// Open a pill's menu over it.
pub fn open_menu(c: &mut Composer, which: &'static str, at: Bounds<Pixels>, _window: &mut Window, cx: &mut Context<Composer>) {
    load(cx, true);
    *c.menu_rows.borrow_mut() = pill_rows(c, which, cx);
    c.menu = Some(which.to_string());
    c.menu_gen += 1;
    let this_gen = c.menu_gen;
    cx.notify();
    let me = cx.entity().downgrade();
    let me2 = me.clone();
    let cell = c.menu_rows.clone();
    let opts = w::MenuOpts {
        opener: Some(format!("cc-{which}").into()),
        closed: Some(std::rc::Rc::new(move |_, cx| { let _ = me2.update(cx, |c, cx| if c.menu.is_some() && c.menu_gen == this_gen { c.menu = None; cx.notify(); }); })),
        // What it shows follows the chat: `follow` puts the rows here and asks for them.
        model: Some(std::rc::Rc::new(move |_| cell.borrow().clone())),
        ..Default::default()
    };
    w::open_menu(cx, w::Placement::Above(at), Vec::new(), opts, move |id, window, cx| {
        let (sub, ix) = id.split_once(':').unwrap_or(("", id.as_str()));
        let Ok(ix) = ix.parse::<usize>() else { return };
        let sub = sub.to_string();
        let _ = me.update(cx, |c, cx| {
            // The item as it is now (the rows follow the chat while the menu is open).
            let it = menu_for(c, which, &sub, cx).items().get(ix).map(|i| (*i).clone());
            if let Some(it) = it { act(c, &it, window, cx); }
        });
    });
}

/// The open pill menu follows what the chat shows now (a `meta`, the
/// shared lists, a choice made): its rows again, the keys on their row.
pub(crate) fn follow(c: &mut Composer, cx: &mut Context<Composer>) {
    let Some(which) = c.menu.clone() else { return };
    *c.menu_rows.borrow_mut() = pill_rows(c, &which, cx);
    cx.defer(w::menu_refresh);
}

/// A row chosen (one that keeps the menu open is redrawn by `follow`).
fn act(c: &mut Composer, it: &m::Item, _window: &mut Window, cx: &mut Context<Composer>) {
    if it.off { return; }
    match &it.act {
        Act::Mode(id) => choose_mode(c, id, cx),
        Act::UseDefault => use_as_default(c, cx),
        Act::Model(id) => choose_model(c, id, cx),
        Act::Effort(e) => set_effort(c, e, cx),
        Act::Ultracode(on) => set_ultracode(c, *on, cx),
        Act::Compact(v) => set_autocompact(c, *v, cx),
        Act::CompactLive(v) => set_autocompact_live(c, *v, cx),
        _ => {}
    }
    follow(c, cx);
}

/// Each of these edits the chat's store at once and sends it; refused, it is taken back.
fn choose_mode(c: &mut Composer, id: &str, cx: &mut Context<Composer>) {
    let was = c.meta.mode.clone();
    if m::norm_mode(&was) == id { return; }
    let id = id.to_string();
    let i2 = id.clone();
    c.store.update(cx, |s, cx| s.edit_conv(|v| v.mode = i2, cx));
    post_chat(&c.store, "permission-mode", json!({ "mode": id }), "Could not change the permission mode",
        move |s, cx| s.edit_conv(|v| v.mode = was, cx), |_, _, _| {}, cx);
}

fn use_as_default(c: &mut Composer, cx: &mut Context<Composer>) {
    let want = with_facts(c, cx, m::use_default_value);
    let sh = shared(cx);
    let before = sh.read(cx).defaults.clone();
    sh.update(cx, |s, cx| { s.defaults = Some(Defaults { permission_mode: want.clone(), autocompact: before.as_ref().map(|d| d.autocompact.clone()).unwrap_or_default() }); cx.notify(); });
    let st = c.store.downgrade();
    post_raw(cx, "POST", "/api/chat-defaults".into(), json!({ "permissionMode": want }), move |r, cx| {
        let sh = shared(cx);
        match refusal(&r, "Could not save the default") {
            None => if let Ok(v) = r { sh.update(cx, |sh, cx| { sh.defaults = Some(Defaults { permission_mode: s(&v, "permissionMode"), autocompact: s(&v, "autocompact") }); cx.notify(); }); },
            Some(e) => { sh.update(cx, |sh, cx| { sh.defaults = before; cx.notify(); }); let _ = st.update(cx, |s, cx| s.alert(e, None, cx)); }
        }
    });
}

fn choose_model(c: &mut Composer, id: &str, cx: &mut Context<Composer>) {
    let full = with_facts(c, cx, |f| {
        let l = f.list();
        let cur = m::current_model(&l, f.model_id, f.model).map(|x| x.id.clone());
        if cur.as_deref() == Some(id) { None } else { Some(l.iter().find(|x| x.id == id).map(|x| x.full.clone()).unwrap_or_default()) }
    });
    let Some(full) = full else { return };
    let (was_model, was_id) = (c.meta.model.clone(), c.meta.model_id.clone());
    let (id, id2) = (id.to_string(), id.to_string());
    c.store.update(cx, |s, cx| s.edit_conv(|v| { v.model = id2; if !full.is_empty() { v.info.model_id = Some(full); } }, cx));
    post_chat(&c.store, "model", json!({ "model": id }), "Could not change the model",
        move |s, cx| s.edit_conv(|v| { v.model = was_model; v.info.model_id = was_id; }, cx), |_, _, _| {}, cx);
}

fn set_effort(c: &mut Composer, e: &str, cx: &mut Context<Composer>) {
    let before = c.meta.effort.clone();
    if before.as_deref() == Some(e) { return; }
    let (e, e2) = (e.to_string(), e.to_string());
    c.store.update(cx, |s, cx| s.edit_conv(|v| v.info.effort = Some(e2), cx));
    post_chat(&c.store, "effort", json!({ "effort": e }), "Could not change the effort",
        move |s, cx| s.edit_conv(|v| v.info.effort = before, cx),
        |v, s, cx| if let Some(x) = v.get("effort").and_then(|x| x.as_str()) { let x = x.to_string(); s.edit_conv(|c| c.info.effort = Some(x), cx); }, cx);
}

fn set_ultracode(c: &mut Composer, on: bool, cx: &mut Context<Composer>) {
    let before = c.meta.ultracode;
    c.store.update(cx, |s, cx| s.edit_conv(|v| v.info.ultracode = Some(on), cx));
    post_chat(&c.store, "ultracode", json!({ "on": on }), "Could not switch Ultracode",
        move |s, cx| s.edit_conv(|v| v.info.ultracode = before, cx),
        |v, s, cx| {
            let uc = v.get("ultracode").and_then(|x| x.as_bool());
            let ua = v.get("ultracodeAvailable").and_then(|x| x.as_bool());
            if uc.is_some() || ua.is_some() { s.edit_conv(|c| { if uc.is_some() { c.info.ultracode = uc; } if ua.is_some() { c.info.ultracode_available = ua; } }, cx); }
        }, cx);
}

/// An older server's Auto-compact: stored for the next start.
fn set_autocompact(c: &mut Composer, v: Win, cx: &mut Context<Composer>) {
    let before = c.meta.autocompact.clone();
    let val = match v { Win::Auto => "auto".to_string(), Win::Size(n) => n.to_string() };
    c.store.update(cx, |s, cx| s.edit_conv(|x| x.info.autocompact = Some(val), cx));
    post_chat(&c.store, "autocompact", json!({ "window": v.json() }), "Could not change auto-compact",
        move |s, cx| s.edit_conv(|x| x.info.autocompact = before, cx),
        |r, s, cx| if let Some(a) = r.get("autocompact") { let a = match a { Value::String(t) => t.clone(), Value::Null => String::new(), o => o.to_string() }; s.edit_conv(|x| x.info.autocompact = Some(a), cx); }, cx);
}

/// Claude Code's own setting, now (or from the turn's end, held as the value).
fn set_autocompact_live(c: &mut Composer, v: Win, cx: &mut Context<Composer>) {
    let (off, pick) = with_facts(c, cx, |f| (!m::ac_unavailable(f).is_empty(), m::ac_pick(f)));
    if off || pick == Some(v) { return; }
    let me = cx.entity().downgrade();
    let st = c.store.clone();
    post_chat(&st, "autocompact", json!({ "window": v.json(), "live": true }), "Could not change auto-compact", |_, _| {}, move |r, s, cx| {
        if s_of(r, "from") == "turn-end" {
            let _ = me.update(cx, |c, cx| { c.ac_pending = Some(v); follow(c, cx); cx.notify(); });
            super::toast(cx, &format!("Auto-compact {} from the end of this turn", v.words()), false);
            return;
        }
        let _ = me.update(cx, |c, cx| { c.ac_pending = None; follow(c, cx); cx.notify(); });
        if let Some(ctx) = r.get("context").filter(|x| x.is_object()) {
            let mut conv = crundi_core::chat::Conversation::default();
            conv.apply(&json!({ "type": "meta", "context": ctx }));
            let ctx = conv.info.context.clone();
            s.edit_conv(|x| x.info.context = ctx, cx);
        }
        let said = s_of(r, "said");
        if !said.is_empty() { super::toast(cx, said.lines().next().unwrap_or(""), false); }
    }, cx);
}

fn s_of(v: &Value, k: &str) -> String { s(v, k) }

// ─── The driver ───

pub fn test_ui(c: &mut Composer, name: &str, args: &[String], window: &mut Window, cx: &mut Context<Composer>) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    match name {
        // Opens a pill's menu as a click would ("mode" | "model", and a submenu).
        "composer-menu" => {
            let which: &'static str = if a(0) == "mode" { "mode" } else { "model" };
            let pill = c.anchors[if which == "mode" { 0 } else { 1 }].bounds();
            let at = if pill.size.width > px(0.) { pill } else { Bounds::new(point(px(200.), px(800.)), size(px(80.), px(24.))) };
            open_menu(c, which, at, window, cx);
            // A submenu, opened in place as its row would.
            if !a(1).is_empty() { w::menu_pick(&a(1), window, cx); }
        }
        "composer-shared-load" => load(cx, true),
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

pub fn state(c: &Composer, cx: &App) -> Value {
    let md = m::mode_of(m::norm_mode(&c.meta.mode));
    let (fam, ver) = with_facts(c, cx, m::pill_words);
    let meter = m::meter(c.meta.context.as_ref());
    let rows = |menu: Menu| menu.rows.iter().map(|r| match r {
        Row::Item(i) => json!({ "title": i.title, "desc": i.desc, "checked": i.checked, "off": i.off, "value": i.value, "key": i.key, "keep": i.keep, "switch": i.switch }),
        Row::Sep => json!("sep"),
        Row::Note(t) => json!({ "note": t }),
    }).collect::<Vec<_>>();
    json!({
        "modeKey": md.id, "mode": md.name, "modeShort": md.short, "modelPill": format!("{fam}{ver}"),
        "menu": c.menu.as_ref().map(|k| json!({ "which": k, "sub": w::menu_props(cx).get("sub").cloned().unwrap_or(Value::Null) })),
        "modeMenu": rows(menu_for(c, "mode", "", cx)),
        "modelMenu": rows(menu_for(c, "model", "", cx)),
        "acPending": c.ac_pending.map(|w| w.words()),
        "meter": meter.map(|m| json!({ "text": m.text, "warn": m.warn, "title": m.title, "fill": m.fill })),
        "planning": md.id == "plan" && !c.meta.has_plan,
        "newChats": crate::settings::state(cx),
    })
}
