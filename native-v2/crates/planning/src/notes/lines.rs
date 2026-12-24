//! The lines of saves at work: save.rs decides what is sent and what an answer
//! means; this sends it, tells the page, tries again, and holds a quit.

use super::*;

// ─── The lines of saves (save.rs decides) ───

/// The place whose editor is on this page.
pub(super) fn place_at(at: &save::Key, cx: &App) -> Option<String> {
    rd(cx, |s| s.places.iter().find(|p| p.ed.as_ref().is_some_and(|e| e.loaded && e.at == *at)).map(|p| p.key.clone()))
}

/// The save state shown on the page, drawn only when it is another. More
/// typed since is still being edited, not saved.
pub(super) fn tell(at: &save::Key, state: &str, text: &str, cx: &mut App) {
    let Some(k) = place_at(at, cx) else { return };
    let changed = with(cx, |s| ed_mut(s, &k, |e| {
        if e.dirty && state != "err" { return false; }
        // Trying again takes nothing away: why it was refused goes with the next answer.
        let told = state != "busy" && e.refused.take().is_some();
        let c = told || e.save_state != state || e.save_text != text;
        set_save(e, state, text);
        c
    }).unwrap_or(false));
    if changed { render_state(&k, cx); }
}

/// One request to the server, on a background thread.
pub(super) fn send(api: &Api, client: &str, mut body: Value) -> Result<save::Answer, ApiError> {
    if body["action"] == "find" { return find_copy(api, &body); }
    body["clientId"] = json!(client);
    match api.post("/api/notes", &body) {
        Ok(v) => Ok(save::Answer::read(&v)),
        Err(ApiError::SignedOut) => Err(ApiError::SignedOut),
        // Not reached, or only something in front of it was.
        Err(ApiError::Net(_) | ApiError::Status(408 | 429 | 502..=504, _)) => Ok(save::Answer::Offline),
        Err(e) => Ok(save::Answer::Refused(e.to_string())),
    }
}

/// A copy whose making was not answered (B2): among the project's pages,
/// one with its title and just its blocks (the newest few looked at).
pub(super) fn find_copy(api: &Api, body: &Value) -> Result<save::Answer, ApiError> {
    let read = |r: Result<Value, ApiError>| match r {
        Ok(v) => Ok(Some(v)),
        Err(ApiError::SignedOut) => Err(ApiError::SignedOut),
        Err(ApiError::Net(_) | ApiError::Status(408 | 429 | 502..=504, _)) => Ok(None),
        Err(_) => Ok(Some(Value::Null)),
    };
    let project = jstr(body, "project");
    let Some(list) = read(api.get(&format!("/api/notes?project={}", enc(&project))))? else { return Ok(save::Answer::Offline) };
    let title = jstr(body, "title");
    let named: Vec<String> = list["pages"].as_array().into_iter().flatten().filter(|p| jstr(p, "title") == title).map(s_id).take(5).collect();
    for id in named {
        let Some(v) = read(api.get(&format!("/api/notes/page?project={}&id={}", enc(&project), enc(&id))))? else { return Ok(save::Answer::Offline) };
        if v["page"]["blocks"] == body["blocks"] { return Ok(save::Answer::Found(v["page"].clone())); }
    }
    Ok(save::Answer::Found(Value::Null))
}

/// Send a line's next request, if there is one to send now. `quiet`: tried
/// again by itself, nothing on the page changes until it is saved.
pub(super) fn pump(at: &save::Key, quiet: bool, cx: &mut App) {
    let next = with(cx, |s| {
        // Another person's words are never sent with this sign-in.
        let api = s.me.as_ref().filter(|m| m.0 == at.who)?.1.clone();
        let body = s.lines.get_mut(at)?.next()?;
        Some((api, body, s.client_id.clone()))
    });
    let Some((api, body, client)) = next else { waited(at, cx); return };
    if !quiet { tell(at, "busy", "Saving…", cx); }
    let (tx, rx) = std::sync::mpsc::channel();
    with(cx, |s| s.flying.insert(at.clone(), rx));
    let at = at.clone();
    crundi_shell::run(cx, move || {
        let r = send(&api, &client, body);
        let (a, out) = match r { Ok(a) => (a, None), Err(_) => (save::Answer::Offline, Some(api)) };
        let _ = tx.send(a.clone());
        (a, out)
    }, move |(a, out), cx| {
        on_answer(&at, a, cx);
        // This sign-in ended (not one made since).
        if let Some(old) = out {
            if crundi_shell::api(cx).is_some_and(|now| now.access() == old.access()) {
                let s = crundi_shell::stores(cx);
                s.session.update(cx, |s, cx| s.sign_out("Your sign-in ended. Sign in again.", cx));
            }
        }
    });
}

pub(super) fn on_answer(at: &save::Key, a: save::Answer, cx: &mut App) {
    // What was typed up to now goes into the copy too, before theirs is shown.
    if rd(cx, |s| s.lines.get(at).is_some_and(|l| l.copies(&a))) { if let Some(k) = place_at(at, cx) { hand_over(&k, cx); } }
    let (out, name, gone) = with(cx, |s| { s.flying.remove(at); let l = s.lines.line(at); let gone = l.gone(); let o = l.answer(a); (o, l.held().map(|w| w.title.clone()).unwrap_or_default(), gone) });
    let open = place_at(at, cx);
    match out {
        save::Out::More => { pump(at, false, cx); return; }
        save::Out::Saved => tell(at, "ok", "Saved", cx),
        save::Out::Offline => { tell(at, "err", "Offline, kept here", cx); retry_later(at, cx); }
        save::Out::Kept(e) => {
            // On the page: why, over it, with Retry. Left: a toast.
            if let Some(k) = &open { with(cx, |s| ed_mut(s, k, |ed| { set_save(ed, "err", "Not saved"); ed.refused = Some(e); })); render_state(k, cx); }
            else { toast_error(cx, &format!("Could not save \u{201c}{}\u{201d}: {e}. What you wrote is kept: {}", named(&name), if gone { "it is tried again when the notes are read next" } else { "open the page to try again" })); }
        }
        // Someone else saved this page since it was read. Nothing is thrown
        // away: what was typed here is a page of its own by now, and only so
        // does this place show theirs.
        save::Out::Copied { title, theirs } => {
            toast_error(cx, &format!("This page was changed elsewhere. Your version was saved as \u{201c}{title}\u{201d}."));
            if let Some(k) = &open { show_page(k, &theirs, cx); }
        }
        // Deleted for good elsewhere (B4): the words are a page of their own,
        // shown where the old one was.
        save::Out::Rehomed { title, id } => {
            toast_error(cx, &format!("This page was deleted elsewhere. What you wrote is a page again: \u{201c}{}\u{201d}.", named(&title)));
            if let Some(k) = &open { open_editor(k, &id, false, cx); }
            if rd(cx, |s| s.tab.project == at.project) { tab_reload(cx); }
        }
    }
    with(cx, |s| if !s.places.iter().any(|p| p.ed.as_ref().is_some_and(|e| e.at == *at)) { s.lines.leave(at); });
    waited(at, cx);
}

/// The page is on screen now: the Notes tab's, or a pane's with the
/// workbench on show, in a window that is shown (not minimised, not hidden
/// to the tray, not closed to it: 6.2).
pub(super) fn on_screen(at: &save::Key, cx: &mut App) -> bool {
    place_at(at, cx).is_some_and(|k| util::current_tab(cx) == if k.is_empty() { "notes" } else { "workbench" }) && window_shown(cx)
}

/// A window is shown. One that is being updated (its own event asks) is
/// taken as shown; none at all (closed to the tray) is not, but for a
/// client that never had one (the unit tests).
pub(super) fn window_shown(cx: &mut App) -> bool {
    let ws = cx.windows();
    if ws.is_empty() { return !rd(cx, |s| s.had_window); }
    with(cx, |s| s.had_window = true);
    ws.iter().any(|h| cx.update_window(*h, |_, w, _| w.is_visible()).unwrap_or(true))
}

/// Offline: once more after a while, soon only while the page is on screen.
/// Nothing is drawn for it.
pub(super) fn retry_later(at: &save::Key, cx: &mut App) {
    let Some(turn) = rd(cx, |s| s.lines.get(at).filter(|l| l.offline() && !l.resting()).map(|l| l.turn())) else { return };
    let shown = on_screen(at, cx);
    let at = at.clone();
    let meant = move |at: &save::Key, cx: &App| rd(cx, |s| s.lines.get(at).is_some_and(|l| l.offline() && l.turn() == turn));
    let (soon, seldom) = (save::retry_ms(true), save::retry_ms(false));
    after(cx, if shown { soon } else { seldom }, move |cx| {
        if !meant(&at, cx) { return; }
        // Left meanwhile: it waits on, as one that is not on screen.
        if shown && !on_screen(&at, cx) { after(cx, seldom - soon, move |cx| if meant(&at, cx) { retry(&at, cx); }); return; }
        retry(&at, cx);
    });
}

pub(super) fn retry(at: &save::Key, cx: &mut App) {
    with(cx, |s| if let Some(l) = s.lines.get_mut(at) { l.again(); });
    pump(at, true, cx);
}

/// Retry over a page the server refused to save.
pub(super) fn save_again(key: &str, cx: &mut App) {
    hand_over(key, cx);
    let Some(at) = with(cx, |s| ed_mut(s, key, |e| e.at.clone())) else { return };
    with(cx, |s| if let Some(l) = s.lines.get_mut(&at) { l.again(); });
    pump(&at, false, cx);
}

/// The server is back, or the page is: every line that waits for it tries
/// now (one it refused waits for the person).
pub(super) fn retry_offline(cx: &mut App) {
    let keys: Vec<save::Key> = rd(cx, |s| s.me.as_ref().map(|m| s.lines.unsaved(&m.0).iter().filter(|l| !l.busy() && !matches!(l.stuck(), Some(save::Stuck::Refused(_)))).map(|l| l.key.clone()).collect()).unwrap_or_default());
    for k in keys { retry(&k, cx); }
}

/// Run `then` once the page's words are with the server, or cannot be now
/// (false). With nothing to save, at once.
pub(super) fn settled(at: &save::Key, cx: &mut App, then: impl FnOnce(bool, &mut App) + 'static) {
    if let Some(k) = place_at(at, cx) { hand_over(&k, cx); }
    with(cx, |s| {
        if let Some(l) = s.lines.get_mut(at) { if !l.busy() { l.again(); } }
        s.waits.push((at.clone(), Box::new(then)));
    });
    pump(at, false, cx);
}

/// Tell who waits for this line, when nothing of it is on its way.
pub(super) fn waited(at: &save::Key, cx: &mut App) {
    let (ok, ws) = with(cx, |s| {
        let l = s.lines.get(at);
        if l.is_some_and(|l| l.busy()) { return (false, vec![]); }
        let ok = !l.is_some_and(|l| l.unsaved());
        let (mine, rest) = std::mem::take(&mut s.waits).into_iter().partition::<Vec<_>, _>(|w| w.0 == *at);
        s.waits = rest;
        (ok, mine)
    });
    for (_, f) in ws { f(ok, cx); }
}

// ─── Quitting (B12) ───

/// How long quitting waits for the server.
pub(super) const QUIT_WAIT: Duration = Duration::from_secs(2);

/// Hand over what is typed on every page; the pages the server does not have.
pub(super) fn hand_all(cx: &mut App) -> Vec<save::Key> {
    let keys: Vec<String> = rd(cx, |s| s.places.iter().map(|p| p.key.clone()).collect());
    for k in &keys { hand_over(k, cx); }
    rd(cx, |s| s.me.as_ref().map(|m| s.lines.unsaved(&m.0).iter().map(|l| l.key.clone()).collect()).unwrap_or_default())
}

/// Notes' keeper for leaving (crundi_shell::session, B12): every page's
/// typed words are handed over; done once the server has them or cannot
/// take them; what is left in quit_words.
pub(super) fn keeper() -> crundi_shell::session::Keeper {
    crundi_shell::session::Keeper {
        send: Rc::new(|cx, done| {
            let keys = hand_all(cx);
            if keys.is_empty() { return false; }
            let left = Rc::new(std::cell::Cell::new(keys.len()));
            for k in keys {
                let (left, done) = (left.clone(), done.clone());
                settled(&k, cx, move |_, cx| { left.set(left.get() - 1); if left.get() == 0 { done(cx); } });
            }
            true
        }),
        left: Rc::new(|cx| rd(cx, |s| s.me.as_ref().and_then(|m| save::quit_words(&s.lines.unsaved(&m.0))))),
    }
}

/// Before the client quits (the shell's one gate, which every way of
/// quitting goes through): sends, waits 2 s at most, asks once. For the
/// test driver; `then` quits.
pub fn before_quit(cx: &mut App, then: impl Fn(&mut App) + 'static) {
    crundi_shell::session::before_leaving(cx, "Quit without saving?", "Quit", then);
}

/// The client is quitting: the window is going and nothing more is drawn. What
/// is not saved is sent, each page's line on a thread, for 2 s at most.
pub(super) fn quit_send(cx: &mut App) {
    if crundi_shell::session::let_go(cx) { return; }
    let keys = hand_all(cx);
    let jobs = with(cx, |s| {
        let Some((_, api)) = s.me.clone() else { return vec![] };
        keys.iter().filter_map(|k| Some((s.lines.get(k)?.clone(), s.flying.remove(k), api.clone(), s.client_id.clone()))).collect()
    });
    let (tx, rx) = std::sync::mpsc::channel();
    let n = jobs.len();
    for (line, flying, api, client) in jobs {
        let tx = tx.clone();
        std::thread::spawn(move || {
            let first = flying.and_then(|f| f.recv_timeout(QUIT_WAIT).ok());
            save::finish(line, first, |b| send(&api, &client, b).unwrap_or(save::Answer::Offline));
            let _ = tx.send(());
        });
    }
    let end = Instant::now() + QUIT_WAIT;
    for _ in 0..n { if rx.recv_timeout(end.saturating_duration_since(Instant::now())).is_err() { break; } }
}
