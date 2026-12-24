//! Saving the factory, leaving it, and a sign-in that ends: one save at a time,
//! 1.2 s after the last change; nothing typed is lost without a question.

use super::*;

pub(super) fn schedule_save(cx: &mut App) {
    let gn = with(cx, |e| { e.save_gen += 1; e.save_gen });
    parts::after(cx, 1200, move |cx| { if with(cx, |e| e.save_gen == gn) { save_now(cx, |_, _| {}); } });
}

/// What a save sends: the factory as it stands, whatever is in it.
pub(super) fn save_body(id: &str, f: Value, version: i64) -> Value { json!({ "action": "save", "id": id, "definition": f, "baseVersion": version }) }

/// doSave(): `then` hears whether everything is saved (nothing to save: it
/// is). One save at a time: asked while one is out, what changed meanwhile
/// goes after it, on the version its answer gave, and `then` runs after that.
pub(super) fn save_now(cx: &mut App, then: impl FnOnce(bool, &mut App) + 'static) {
    enum Now { Send, Wait, Is(bool) }
    let mut then: Option<Then> = Some(Box::new(then));
    let now = with(cx, |e| {
        e.save_gen += 1;
        if !e.open { return Now::Is(true); }
        if e.saving { e.waits.extend(then.take()); return Now::Wait; }
        // Until it is reloaded: what is here is made of a version that is gone.
        if e.conflict() { return Now::Is(false); }
        if !e.dirty { return Now::Is(true); }
        e.waits.extend(then.take());
        Now::Send
    });
    match now {
        Now::Send => { let gn = with(cx, |e| e.gn); send(gn, cx); }
        Now::Wait => {}
        Now::Is(saved) => if let Some(then) = then { then(saved, cx) },
    }
}

/// The factory as it stands goes to the server: the one open, or one kept
/// from a sign-in that ended.
pub(super) fn send(gn: u64, cx: &mut App) {
    let api = crundi_shell::api(cx);
    let Some((api, body, flight)) = at(cx, gn, |e| {
        e.saving = true; e.dirty = false; e.save = "saving".into(); e.flight += 1;
        let own = e.me.as_ref().map(|m| m.1.clone());
        (if e.kept { own } else { api.or(own) }, save_body(&e.id, e.f.clone(), e.version), e.flight)
    }) else { return };
    push_ed(cx);
    let work = move || api.map_or(Err(ApiError::SignedOut), |a| a.post("/api/factories", &body));
    crundi_shell::run(cx, work, move |r, cx| { answered(gn, flight, r, cx); crate::factories::publish(cx); });
}

/// The server's answer to one save. More waits: the next one goes; else
/// whoever waited is told.
pub(super) fn answered(gn: u64, flight: u64, r: Result<Value, ApiError>, cx: &mut App) {
    let ended = matches!(r, Err(ApiError::SignedOut));
    let r = r.unwrap_or_else(|e| json!({ "ok": false, "error": e.to_string() }));
    let Some((saved, more, waits)) = at(cx, gn, |e| {
        if e.flight != flight { return None; }
        e.saving = false;
        let saved = b(&r, "ok");
        if saved {
            e.version = n(&r["factory"], "version") as i64;
            if r.get("validation").is_some() { e.validation = r["validation"].clone(); }
            e.save = if e.dirty { "dirty".into() } else { "saved".into() };
            e.why.clear();
        } else {
            e.dirty = true;
            e.save = if b(&r, "conflict") { "conflict".into() } else { "error".into() };
            e.why = s(&r, "error");
        }
        let more = saved && e.dirty && (e.kept || !e.waits.is_empty());
        Some((saved, more, if more { vec![] } else { std::mem::take(&mut e.waits) }))
    }).flatten() else { return };
    if more { send(gn, cx); return; }
    if with(cx, |e| e.gn != gn) { kept_answer(gn, saved, cx); return; }
    // (Whoever is leaving reads the reason in the question.)
    let why = with(cx, |e| if e.leaving || e.conflict() { String::new() } else { e.why.clone() });
    if !saved && !why.is_empty() { flash(&why, cx); }
    render_model(cx);
    for then in waits { then(saved, cx); }
    if ended && crundi_shell::api(cx).is_some() { crundi_shell::stores(cx).session.update(cx, |s, cx| s.sign_out("Your sign-in ended. Sign in again.", cx)); }
}

/// A factory whose last changes the server does not have, and whose they are.
#[derive(Clone, Debug, PartialEq)]
pub struct Unsaved {
    pub factory: String,
    /// "" the person signed in; else who made them ("Ann", "the owner", "someone else").
    pub who: String,
}

impl Unsaved {
    fn of(e: &E, me: &str) -> Unsaved {
        let whose = e.me.as_ref().map_or("", |m| m.0.as_str());
        let who = match whose.split_once('\n').map_or("", |x| x.1) {
            _ if whose == me && !me.is_empty() => "",
            "owner" => "the owner",
            w => w.strip_prefix("collab:").unwrap_or("someone else"),
        };
        Unsaved { factory: named(&e.f), who: who.into() }
    }
    /// What would be lost, as the leaving question's sentence.
    pub fn words(&self) -> String {
        let by = if self.who.is_empty() { String::new() } else { format!(", changed by {},", self.who) };
        format!("{}{by} is not on the server yet.", self.factory)
    }
}

/// The factory's name as a sentence has it.
pub(super) fn named(f: &Value) -> String { let x = s(f, "name"); if x.is_empty() { "this factory".into() } else { format!("\u{201c}{x}\u{201d}") } }

/// The person signed in has something the server does not have: in the factory
/// open, or in one kept from a sign-in of theirs that ended. For their sign-out.
pub fn unsaved(cx: &mut App) -> bool {
    let who = person(cx);
    with(cx, |e| e.unsaved()) || (!who.is_empty() && kept(cx, |k| k.iter().any(|e| e.of(&who))))
}

/// Everybody's: what quitting would lose, and whose it is.
pub fn unsaved_all(cx: &mut App) -> Vec<Unsaved> {
    let who = person(cx);
    let open = with(cx, |e| e.unsaved().then(|| Unsaved { who: String::new(), ..Unsaved::of(e, &who) }));
    open.into_iter().chain(kept(cx, |k| k.iter().map(|e| Unsaved::of(e, &who)).collect::<Vec<_>>())).collect()
}

/// Save it now, for whoever quits or signs out (while the sign-in still
/// holds): `then` hears whether all this person has is with the server.
/// Nothing is asked: false is the caller's to ask about.
pub fn save(cx: &mut App, then: impl FnOnce(bool, &mut App) + 'static) { save_now(cx, move |saved, cx| { let all = saved && !unsaved(cx); then(all, cx); }); }

pub(super) const LEAVE: &str = "Leave without saving?";

/// Before the editor closes or shows something else: what is unsaved is
/// saved, then `to`. It could not be: the person is told why, and stays or
/// lets it go. Asked again meanwhile, or with the question up, only the place
/// changes: the last one asked for is where it goes.
pub fn leave(cx: &mut App, to: impl FnOnce(&mut App) + 'static) {
    if !with(cx, |e| e.unsaved()) { to(cx); return; }
    // (Another dialog may have taken the question's place: then it is asked again.)
    let up = s(&w::ask_props(cx), "title") == LEAVE;
    if with(cx, |e| {
        e.to = Some(Box::new(to));
        if up && e.asking.is_some() { return true; }
        e.asking = None;
        std::mem::replace(&mut e.leaving, true)
    }) { return; }
    save_now(cx, |saved, cx| {
        let to = with(cx, |e| { e.leaving = false; if saved { e.to.take() } else { None } });
        if let Some(to) = to { to(cx); } else if !saved { ask_leave(cx); }
    });
}

/// Why the last changes of the open factory are not with the server.
pub(super) fn leave_words(e: &E) -> String {
    let name = named(&e.f);
    if e.conflict() { format!("{name} was changed elsewhere, so your last changes are not saved. Stay to look at them; Reload then shows the other version.") }
    else { format!("Your last changes to {name} are not saved. {}", if e.why.is_empty() { "The server could not be reached.".into() } else { live::sentence(&e.why) }) }
}

/// What a sign-out would lose of this person's, or (`everybody`) quitting of
/// anybody's, as the question at leaving says it.
pub fn left_words(everybody: bool, cx: &mut App) -> Option<String> {
    let me = person(cx);
    let open = with(cx, |e| e.unsaved().then(|| leave_words(e)));
    let rest = kept(cx, |k| k.iter().filter(|e| everybody || (!me.is_empty() && e.of(&me))).map(|e| Unsaved::of(e, &me).words()).collect::<Vec<_>>());
    let all: Vec<String> = open.into_iter().chain(rest).collect();
    (!all.is_empty()).then(|| all.join(" "))
}

pub(super) fn ask_leave(cx: &mut App) {
    static N: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
    // The sign-in ended: it is kept (on_signed_out), nobody is asked. (Nor with no window to ask in.)
    if crundi_shell::api(cx).is_none() || cx.windows().is_empty() { with(cx, |e| e.to = None); return; }
    let q = N.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let words = with(cx, |e| {
        e.asking = Some(q);
        leave_words(e)
    });
    let f = w::Form { title: LEAVE.into(), intro: words.into(), ok: "Leave without saving".into(), danger: true, cancel: "Stay".into(), ..Default::default() };
    parts::with_window(cx, move |window, cx| {
        if with(cx, |e| e.asking != Some(q)) { return; }
        w::form(window, cx, f, |_, reply, w, cx| reply.done(w, cx), move |left, _, cx| {
            let to = with(cx, |e| {
                // (Not this question's any more: it was asked anew, or the editor has something else.)
                if e.asking != Some(q) { return None; }
                e.asking = None;
                let to = e.to.take().filter(|_| left);
                if to.is_some() { e.let_go(); }
                to
            });
            if let Some(to) = to { to(cx); }
            crate::factories::publish(cx);
        });
    });
}

/// Factories whose last changes could not be saved when their person was
/// signed out: they are here again when the same person signs in.
#[derive(Default)]
pub(super) struct Kept(Vec<E>);

impl Global for Kept {}

pub(super) fn kept<R>(cx: &mut App, f: impl FnOnce(&mut Vec<E>) -> R) -> R { f(&mut cx.default_global::<Kept>().0) }

/// The factory open, or one that is kept, by its number.
pub(super) fn at<R>(cx: &mut App, gn: u64, f: impl FnOnce(&mut E) -> R) -> Option<R> {
    if with(cx, |e| e.gn == gn) { return Some(with(cx, f)); }
    kept(cx, |k| k.iter_mut().find(|e| e.gn == gn).map(f))
}

/// Who is signed in, as the shell knows them ("" nobody): the server and the person there.
pub(super) fn person(cx: &App) -> String { crundi_shell::stores(cx).session.read(cx).person() }

pub(super) fn me(cx: &App) -> Option<(String, Api)> { Some((person(cx), crundi_shell::api(cx)?)).filter(|m| !m.0.is_empty()) }

/// Signed out: what is unsaved goes with the sign-in that just ended (the
/// shell took its own away before it told us), and is kept until it is there.
/// Whoever waited for a save (a sign-out, a quit) is told that it is not.
pub fn on_signed_out(cx: &mut App) {
    let gn = with(cx, |e| e.unsaved().then(|| {
        let next = E { gn: e.gn, ..blank() };
        let old = std::mem::replace(e, next);
        (old, e.gn)
    }));
    let gn = gn.map(|(mut e, gn)| {
        e.kept = true; e.leaving = false; e.asking = None; e.to = None; e.drag = None; e.conn = None;
        let waits = std::mem::take(&mut e.waits);
        let idle = !e.saving && !e.conflict();
        kept(cx, |k| k.push(e));
        (gn, idle, waits)
    });
    reset_quiet(cx);
    let Some((gn, idle, waits)) = gn else { return };
    if idle { send(gn, cx); }
    for then in waits { then(false, cx); }
}

/// The last answer for a kept one: it is saved and goes, or it waits for its person.
pub(super) fn kept_answer(gn: u64, saved: bool, cx: &mut App) {
    if saved { kept(cx, |k| k.retain(|e| e.gn != gn)); } else { on_signed_in(cx); }
}

/// Signed in: what this person could not save is in the editor again, and is
/// saved. The factory open meanwhile goes first; while it does not, the other stays kept.
pub fn on_signed_in(cx: &mut App) {
    let who = person(cx);
    if who.is_empty() { return; }
    let gn = kept(cx, |k| k.iter().find(|e| !e.saving && e.of(&who)).map(|e| e.gn));
    if let Some(gn) = gn { leave(cx, move |cx| { show_kept(gn, cx); }); }
}

/// The kept factory of this number goes back into the editor of its person.
pub(super) fn show_kept(gn: u64, cx: &mut App) {
    let Some(me) = me(cx) else { return };
    let Some(mut e) = kept(cx, |k| k.iter().position(|e| e.gn == gn && !e.saving && e.of(&me.0)).map(|i| k.remove(i))) else { return };
    let (cw, ch, gn) = with(cx, |e| (e.cw, e.ch, e.gn + 1));
    e.kept = false; e.gn = gn; e.cw = cw; e.ch = ch; e.me = Some(me);
    let id = e.id.clone();
    show_edit(e, cx);
    parts::pwith(cx, |p| parts::forget(p, "ed|"));
    crate::factories::list::show_editor(&id, cx);
    render_model(cx);
    save_now(cx, |_, _| {});
    crate::factories::publish(cx);
}

/// The factory as the server has it, in place of what is here (Changed elsewhere).
pub(super) fn reload(cx: &mut App) {
    end_drag(cx);
    let (id, gn) = with(cx, |e| (e.id.clone(), e.gn));
    parts::get(cx, format!("/api/factories/get?id={}", parts::enc(&id)), move |j, cx| {
        if with(cx, |e| e.gn != gn) { return; }
        if !b(&j, "ok") { parts::toast_error(cx, &format!("Could not reload it: {}", parts::err_text(&j, "the server did not answer"))); return; }
        // A step taken up meanwhile is of the old one.
        end_drag(cx);
        let waits = with(cx, |e| {
            e.let_go();
            e.f = j["factory"].clone(); e.version = n(&j["factory"], "version") as i64; e.validation = j["validation"].clone();
            e.past.clear(); e.future.clear(); e.last_key.clear();
            std::mem::take(&mut e.waits)
        });
        render_model(cx);
        for then in waits { then(true, cx); }
    });
}

/// Whatever the pointer holds is put down where it is.
pub(super) fn end_drag(cx: &mut App) {
    parts::end_drag(cx, "e");
    if let Some(id) = with(cx, |e| { e.conn = None; e.drag.as_ref().map(|d| d.0.clone()) }) { node_up(&id, true, cx); }
}
