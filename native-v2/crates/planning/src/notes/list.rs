//! The lists of pages: the tab's, its trash and a pane's chooser, and what is
//! done to a page from them.

use super::*;

// ─── Lists ───

/// The pages of project `p`.
pub(super) fn fetch_pages(p: &str, include_deleted: bool, cx: &mut App, done: impl FnOnce(Result<Vec<Value>, String>, &mut App) + 'static) {
    let path = format!("/api/notes?project={}{}", enc(p), if include_deleted { "&includeDeleted=1" } else { "" });
    crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| {
        let r = match r {
            Err(e) => Err(e),
            Ok(v) if truthy(&v["ok"]) => Ok(v.get("pages").and_then(|x| x.as_array()).cloned().unwrap_or_default()),
            Ok(v) => Err({ let e = jstr(&v, "error"); if e.is_empty() { NO_REASON.into() } else { e } }),
        };
        done(r, cx);
    });
}

/// The web's words where the server gave none.
pub(super) const NO_REASON: &str = "the server did not say why";

pub(super) fn reload_picker(key: &str, cx: &mut App) {
    let Some(p) = rd(cx, |s| idx(s, key).map(|i| s.places[i].project.clone())).filter(|p| !p.is_empty()) else { return };
    let k = key.to_string();
    fetch_pages(&p.clone(), false, cx, move |r, cx| {
        with(cx, |s| if let Some(i) = idx(s, &k).filter(|i| s.places[*i].project == p) { let pl = &mut s.places[i]; match r { Ok(ps) => { pl.pages = ps; pl.read = true; pl.list_err.clear(); } Err(e) => pl.list_err = e } });
        render(&k, cx);
    });
}

pub(super) fn search(key: &str, q: &str, cx: &mut App) {
    if key.is_empty() { with(cx, |s| s.tab.search = q.to_string()); render("", cx); return; }
    with(cx, |s| if let Some(i) = idx(s, key) { s.places[i].search = q.to_string(); });
    render(key, cx);
}

/// POST /api/notes for project `p`, with our client id (a page's saves go
/// through its line: `pump`).
pub(super) fn post(p: &str, mut body: Value, cx: &mut App, then: impl FnOnce(Value, &mut App) + 'static) {
    body["project"] = json!(p);
    body["clientId"] = json!(with(cx, |s| s.client_id.clone()));
    crundi_shell::call(cx, move |api| api.post("/api/notes", &body), move |r, cx| then(r.unwrap_or_else(|e| json!({ "ok": false, "error": e })), cx));
}

pub(super) fn new_page(key: &str, cx: &mut App) {
    let k = key.to_string();
    let busy = with(cx, |s| if k.is_empty() { let b = s.tab.new_busy; s.tab.new_busy = true; b } else { idx(s, &k).map(|i| { let b = s.places[i].new_busy; s.places[i].new_busy = true; b }).unwrap_or(true) });
    if busy { return; }
    render(&k, cx);
    // (Its place's project: the tab's, or the one the pane was made for.)
    let p = rd(cx, |s| if k.is_empty() { s.tab.project.clone() } else { idx(s, &k).map(|i| s.places[i].project.clone()).unwrap_or_default() });
    post(&p.clone(), json!({ "action": "create", "title": "" }), cx, move |d, cx| {
        let ok = truthy(&d["ok"]);
        with(cx, |s| if k.is_empty() { s.tab.new_busy = false; } else if let Some(i) = idx(s, &k) { s.places[i].new_busy = false; });
        if !ok {
            let e = jstr(&d, "error");
            toast_error(cx, if e.is_empty() { "Could not create a page" } else { &e });
            render(&k, cx);
            return;
        }
        // Another project by now, or the tab was left: the page is in its list.
        if !rd(cx, |s| if k.is_empty() { s.tab.open && s.tab.project == p } else { idx(s, &k).is_some_and(|i| s.places[i].project == p) }) { return; }
        let page = d["page"].clone();
        let id = jstr(&page, "id");
        if k.is_empty() {
            with(cx, |s| { show_pages(&mut s.tab); s.tab.pages.insert(0, json!({ "id": id, "title": "", "preview": "", "updatedAt": s_at(&page) })); });
            tab_open(&id, true, cx);
        } else {
            on_pick(&k, &id, "", true, cx);
        }
    });
}

pub(super) fn s_at(page: &Value) -> String { jstr(page, "updatedAt") }

/// The picker's choice (or the tab's list).
pub(super) fn pick(key: &str, id: &str, cx: &mut App) {
    // (The page on show again: only one that could not be read.)
    if key.is_empty() {
        let (pages, same) = with(cx, |s| (s.tab.view == "pages", s.tab.current.as_deref() == Some(id) && !ed_mut(s, "", |e| !e.loaded && e.save_state == "err").unwrap_or(false)));
        if !pages { return; }
        if same { set_open(true, cx); } else { tab_open(id, false, cx); }
        return;
    }
    if busy_ids(key, true, cx).contains(id) { toast_error(cx, ONE_PANE); return; }
    let title = with(cx, |s| idx(s, key).and_then(|i| s.places[i].pages.iter().find(|p| s_id(p) == id).map(|p| jstr(p, "title")))).unwrap_or_default();
    on_pick(key, id, &title, false, cx);
}

pub(super) const ONE_PANE: &str = "That page is open in a workbench pane. One page, one pane.";

pub(super) fn on_pick(key: &str, id: &str, title: &str, fresh: bool, cx: &mut App) {
    if busy_ids(key, true, cx).contains(id) { toast_error(cx, ONE_PANE); return; }
    with(cx, |s| if let Some(i) = idx(s, key) { s.places[i].page = Some(id.to_string()); s.places[i].title = title.to_string(); });
    save_pane(key, Some((id, title)), cx);
    open_editor(key, id, fresh, cx);
    refresh_pickers(cx);
}

/// "Pages" in a pane's header: back to the picker (the page stays as it is).
pub fn switch_to_picker(key: &str, cx: &mut App) {
    if key.is_empty() { return; }
    flush(key, cx);
    close_float_of(key, cx);
    drop_ed(key, cx);
    with(cx, |s| if let Some(i) = idx(s, key) { let p = &mut s.places[i]; p.page = None; p.title.clear(); p.mode = "picker".into(); p.say = Say::Nothing; p.search.clear(); });
    save_pane(key, None, cx);
    reload_picker(key, cx);
    refresh_pickers(cx);
}

// ─── The tab (mountManager) ───

pub(super) fn load_tab(cx: &mut App) {
    let p = project(cx);
    if p.is_empty() {
        close_tab(cx);
        with(cx, |s| s.tab_project = false);
        frame_changed(cx);
        return;
    }
    with(cx, |s| s.tab_project = true);
    frame_changed(cx);
    if with(cx, |s| s.tab.open && s.tab.project == p) { return; }
    close_tab(cx);
    let last = prefs::get(&format!("crundi_notes_last_{p}"));
    let initial = (!last.is_empty() && !busy_ids("", false, cx).contains(&last)).then_some(last);
    with(cx, |s| { s.tab.open = true; s.tab.project = p.clone(); s.tab.current = None; s.tab.pages.clear(); s.tab.read = false; s.tab.list_err.clear(); });
    match initial {
        Some(id) => tab_open(&id, false, cx),
        None => { with(cx, |s| { s.tab.page_open = false; say(s, "", "empty", Say::Loading); }); frame_changed(cx); render("", cx); }
    }
    tab_reload(cx);
    refresh_pickers(cx);
}

/// Leaving the tab closes its page (saving it first), so the tab never holds
/// a page out of a workbench pane while it is not even on screen.
pub(super) fn close_tab(cx: &mut App) {
    if !with(cx, |s| s.tab.open) { return; }
    flush("", cx);
    close_float_of("", cx);
    drop_ed("", cx);
    with(cx, |s| {
        s.tab.open = false;
        s.tab.current = None;
        say(s, "", "empty", Say::Nothing);
    });
    refresh_pickers(cx);
}

/// The page takes the list's place, or gives it back (where only one of the
/// two has room).
pub(super) fn set_open(on: bool, cx: &mut App) {
    if with(cx, |s| std::mem::replace(&mut s.tab.page_open, on)) == on { return; }
    if !on { close_float_of("", cx); }
    frame_changed(cx);
}

/// The tab was drawn at another width.
pub(super) fn set_shape(wide: bool, small: bool, cx: &mut App) {
    if with(cx, |s| { let new = (s.tab.wide, s.tab.small) != (wide, small); s.tab.wide = wide; s.tab.small = small; new }) { render("", cx); }
}

pub(super) fn tab_open(id: &str, focus: bool, cx: &mut App) {
    if busy_ids("", false, cx).contains(id) { toast_error(cx, ONE_PANE); return; }
    flush("", cx);
    close_float_of("", cx);
    with(cx, |s| { s.tab.current = Some(id.to_string()); s.tab.arrived = None; });
    prefs::set(&format!("crundi_notes_last_{}", rd(cx, |s| s.tab.project.clone())), id);
    set_open(true, cx);
    open_editor("", id, focus, cx);
    refresh_pickers(cx);
}

pub(super) fn tab_reload(cx: &mut App) {
    let (gen_n, p) = with(cx, |s| { s.tab.list_gen += 1; (s.tab.list_gen, s.tab.project.clone()) });
    fetch_pages(&p.clone(), true, cx, move |r, cx| {
        if !with(cx, |s| s.tab.open && s.tab.project == p) { return; }
        // Every answer counts, as the web's reload: an older one (a page that
        // arrived first) still opens a page when none is open; only the
        // newest replaces the list.
        let newest = with(cx, |s| s.tab.list_gen == gen_n);
        match r {
            Ok(ps) => {
                if newest { with(cx, |s| { s.tab.pages = ps.clone(); s.tab.read = true; s.tab.list_err.clear(); }); rescue(&p, &ps, cx); tab_let_go(&p, &ps, cx); render("", cx); }
                if with(cx, |s| s.tab.current.is_none()) {
                    let busy = busy_ids("", false, cx);
                    let (first, any) = {
                        let live: Vec<&Value> = ps.iter().filter(|p| !p.get("deleted").and_then(|d| d.as_bool()).unwrap_or(false)).collect();
                        let arrived = with(cx, |s| s.tab.arrived.take()).filter(|a| live.iter().any(|p| s_id(p) == *a) && !busy.contains(a));
                        (arrived.or_else(|| live.iter().map(|p| s_id(p)).find(|id| !busy.contains(id))), !live.is_empty())
                    };
                    match first {
                        // Side by side, the first page opens beside the list; one at a time, the list stays.
                        Some(id) => { tab_open(&id, false, cx); if !rd(cx, |s| s.tab.wide) { set_open(false, cx); } }
                        None => tab_empty(if any { Say::AllBusy } else { Say::NoPages }, cx),
                    }
                }
            }
            Err(e) => if newest {
                // Nothing read yet: the page's side does not say "Loading…"
                // for ever beside the reason (the web's reload).
                with(cx, |s| {
                    s.tab.list_err = e;
                    if s.tab.current.is_none() && idx(s, "").is_some_and(|i| s.places[i].mode == "empty") { say(s, "", "empty", Say::Nothing); }
                });
                render("", cx);
            },
        }
    });
}

/// The tab's page went to the trash elsewhere: the tab goes on to the first
/// page, as when it is trashed here. Its unsaved words stay for when it is restored.
fn tab_let_go(p: &str, pages: &[Value], cx: &mut App) {
    let Some(id) = rd(cx, |s| s.tab.current.clone()) else { return };
    if !pages.iter().any(|x| s_id(x) == id && truthy(&x["deleted"])) { return; }
    hand_over("", cx);
    let at = at_page(p, &id, cx);
    with(cx, |s| { if let Some(l) = s.lines.get_mut(&at) { l.rest(); } s.tab.current = None; });
    tab_empty(Say::Loading, cx);
    set_open(false, cx);
}

/// Retry on a list that could not be read: the tab's ("") or a pane's picker.
pub(crate) fn retry_list(key: &str, cx: &mut App) {
    if key.is_empty() { tab_reload(cx) } else { reload_picker(key, cx) }
}

/// Words that wait for a page nobody can open any more (it is not in the
/// project, nor in its trash) go now: they become a page of their own.
pub(super) fn rescue(p: &str, pages: &[Value], cx: &mut App) {
    let there: HashSet<String> = pages.iter().map(s_id).collect();
    let lost: Vec<save::Key> = rd(cx, |s| s.me.as_ref().map(|m| s.lines.waiting(&m.0, p)).unwrap_or_default()).into_iter().filter(|k| !there.contains(&k.page)).collect();
    // (One with a page open here is that page's own.)
    for k in lost { if place_at(&k, cx).is_none() { with(cx, |s| if let Some(l) = s.lines.get_mut(&k) { l.join(); }); pump(&k, false, cx); } }
}

/// The error of a read, for `w::not_loaded` (a server without notes answers
/// 404, which `ApiError` puts in these words).
pub(super) fn load_err(why: &str) -> w::LoadError {
    if why == "Not supported by this server" { w::LoadError::Missing } else { w::LoadError::Said(crundi_core::reach::reason_of(why).into()) }
}

/// What `w::not_loaded` says for it, "" for no error (the driver).
pub(super) fn failed_words(what: &str, why: &str, again: bool) -> String {
    if why.is_empty() { return String::new(); }
    match load_err(why) { w::LoadError::Missing => "This server does not support notes".into(), w::LoadError::Said(e) => crundi_widgets::notice::not_loaded_words(what, &e, again) }
}

/// What the list that could not be read says ("" when it was read).
pub(crate) fn list_err_words(why: &str, again: bool) -> String { failed_words("the notes", why, again) }

/// The tab's list could not be read: why, and whether it was once.
pub(crate) fn tab_err(s: &S) -> (String, bool) { (s.tab.list_err.clone(), s.tab.read) }

pub(super) fn tab_empty(what: Say, cx: &mut App) {
    flush("", cx);
    drop_ed("", cx);
    with(cx, |s| say(s, "", "empty", what));
    render("", cx);
}

/// The tab's list as drawn: its rows, or why there are none. The trash by
/// when each page went there, the newest first.
pub(crate) fn tab_list(s: &S) -> (Vec<Item>, Option<Bare>) {
    let busy = busy_ids_in(s, "", false);
    let trash = s.tab.view == "trash";
    let mut shown = doc::filter(&s.tab.pages, Some(trash), &s.tab.search);
    if trash { shown.sort_by_key(|v| std::cmp::Reverse(trashed_at(v))); }
    let items: Vec<Item> = shown.iter().map(|v| {
        let id = s_id(v);
        let cur = !trash && s.tab.current.as_deref() == Some(id.as_str());
        Item { waits: s.tab.restoring.contains(&id), ..item_of(v, busy.contains(&id) && !cur, cur) }
    }).collect();
    let bare = bare_of(s.tab.read, !s.tab.list_err.is_empty(), items.len(), trash, &s.tab.search);
    (items, bare)
}

fn trashed_at(v: &Value) -> String { let d = jstr(v, "deletedAt"); if d.is_empty() { jstr(v, "updatedAt") } else { d } }

/// How many pages the trash has.
pub(crate) fn trash_count(s: &S) -> usize { s.tab.pages.iter().filter(|p| truthy(&p["deleted"])).count() }


/// Another view starts with its whole list: what was searched for is taken away.
fn show_view(t: &mut Tab, v: &str) {
    if t.view == v { return; }
    t.view = v.to_string();
    t.search.clear();
    t.search_gen += 1;
}
pub(super) fn show_pages(t: &mut Tab) { show_view(t, "pages") }
pub(super) fn set_view(v: &str, cx: &mut App) { with(cx, |s| show_view(&mut s.tab, v)); render("", cx); }

/// A page's own place in the workbench: a new pane that shows it. The tab
/// lets it go first (one page, one pane).
pub(super) fn open_in_pane(id: &str, cx: &mut App) {
    if busy_ids("", false, cx).contains(id) { toast_error(cx, ONE_PANE); return; }
    let Some(key) = next_pane(cx) else { return };
    let (p, title) = rd(cx, |s| (s.tab.project.clone(), s.tab.pages.iter().find(|p| s_id(p) == id).map(|p| jstr(p, "title")).unwrap_or_default()));
    if rd(cx, |s| s.tab.current.as_deref() == Some(id)) {
        flush("", cx);
        close_float_of("", cx);
        drop_ed("", cx);
        with(cx, |s| { s.tab.current = None; say(s, "", "empty", Say::Loading); });
        set_open(false, cx);
    }
    // The pane finds its page as one that was kept with the layout does.
    with(cx, |s| if idx(s, &key).is_none() { s.places.push(place_new(&key, &p)); });
    save_pane(&key, Some((id, &title)), cx);
    with(cx, |s| s.places.retain(|p| p.key != key));
    crate::place(cx, &key);
    util::show_tab(cx, "workbench");
}

/// What can be done with a page from its row in the tab's list.
pub(super) fn item_rows(id: &str, cx: &App) -> Vec<w::MenuRow> {
    use crundi_theme::IconName as I;
    let (busy, title) = rd(cx, |s| (busy_ids_in(s, "", false).contains(id), s.tab.pages.iter().find(|p| s_id(p) == id).map(|p| named(&jstr(p, "title")))));
    let Some(title) = title else { return vec![] };
    let guard = |r: w::MenuRow| if busy { w::cannot(r, "It is open in a workbench pane") } else { r };
    vec![
        w::MenuRow::title(title),
        guard(w::MenuRow::item("open", "Open").icon(I::FileText)),
        guard(w::MenuRow::item("pane", "Open in a workbench pane").icon(I::SquareTerminal)),
        w::MenuRow::item("trash", "Move to trash").icon(I::Trash).danger().sep(),
    ]
}

pub(super) fn item_do(id: &str, what: &str, cx: &mut App) {
    match what {
        "open" => pick("", id, cx),
        "pane" => open_in_pane(id, cx),
        "trash" => { let p = rd(cx, |s| s.tab.project.clone()); trash_page(&p, id, cx); }
        _ => {}
    }
}

/// The row's menu at a point (the driver; the list's rows open their own).
pub(super) fn item_menu(id: &str, x: f32, y: f32, cx: &mut App) {
    if rd(cx, |s| s.tab.view == "trash") { return; }
    close_float(cx);
    let (id, rows) = (id.to_string(), item_rows(id, cx));
    w::open_menu(cx, w::Placement::At(point(px(x), px(y))), rows, Default::default(), move |what, _, cx| item_do(&id, &what, cx));
}

pub(super) fn page_act(p: &str, action: &str, id: &str, cx: &mut App, then: impl FnOnce(Value, &mut App) + 'static) {
    post(p, json!({ "action": action, "id": id }), cx, move |d, cx| {
        if !truthy(&d["ok"]) { let e = jstr(&d, "error"); toast_error(cx, if e.is_empty() { "That did not work" } else { &e }); }
        then(d, cx);
    });
}

/// A page out of the trash; its row waits meanwhile.
pub(super) fn restore(id: &str, cx: &mut App) {
    let id = id.to_string();
    let p = rd(cx, |s| s.tab.project.clone());
    if !with(cx, |s| s.tab.restoring.insert(id.clone())) { return; }
    render("", cx);
    let at = at_page(&p, &id, cx);
    page_act(&p, "restore", &id.clone(), cx, move |d, cx| {
        with(cx, |s| s.tab.restoring.remove(&id));
        if truthy(&d["ok"]) { restored(&at, cx); }
        render("", cx);
        tab_reload(cx);
    })
}

/// "Delete for good" asks, and the question stays until the server has
/// deleted it, or says why it did not.
pub(super) fn ask_purge(id: &str, window: &mut Window, cx: &mut App) {
    let id = id.to_string();
    let (p, title) = rd(cx, |s| (s.tab.project.clone(), s.tab.pages.iter().find(|p| s_id(p) == id).map(|p| jstr(p, "title")).unwrap_or_default()));
    let f = w::Form { title: format!("Delete \u{201c}{}\u{201d} for good?", named(&title)).into(), intro: "It cannot be brought back.".into(), ok: "Delete for good".into(), danger: true, ..Default::default() };
    w::form(window, cx, f, move |_, reply, window, cx| {
        let at = at_page(&p, &id, cx);
        let win = window.window_handle();
        post(&p, json!({ "action": "purge", "id": id }), cx, move |d, cx| {
            if truthy(&d["ok"]) {
                // Deleted here on purpose: words a refused save kept go with it.
                with(cx, |s| s.lines.drop(&at));
                let _ = win.update(cx, |_, window, cx| reply.done(window, cx));
                tab_reload(cx);
            } else {
                let e = jstr(&d, "error");
                reply.refused(if e.is_empty() { "That did not work".to_string() } else { e }, None, cx);
            }
        });
    }, |_, _, _| {});
}

/// Move a page to the trash. What was typed on it is saved first, or that
/// save would come after it and be refused.
pub(super) fn trash_page(p: &str, id: &str, cx: &mut App) {
    let at = at_page(p, id, cx);
    let (p, id) = (p.to_string(), id.to_string());
    settled(&at.clone(), cx, move |_, cx| {
        page_act(&p, "delete", &id.clone(), cx, move |d, cx| {
            if truthy(&d["ok"]) {
                toast(cx, "Moved to the trash");
                // What a refused save kept stays for when it is restored.
                if let Some(k) = place_at(&at, cx) { hand_over(&k, cx); }
                with(cx, |s| if let Some(l) = s.lines.get_mut(&at) { l.rest(); });
                if with(cx, |s| s.tab.project == at.project && s.tab.current.as_deref() == Some(id.as_str())) {
                    // The next page opens beside the list when that is read; alone, the list is back.
                    with(cx, |s| s.tab.current = None);
                    tab_empty(Say::Loading, cx);
                    set_open(false, cx);
                }
                // Open in a pane: the pane says where it went.
                else if let Some(k) = place_at(&at, cx) { no_page(&k, "In the trash", Say::Trashed, cx); }
            }
            if rd(cx, |s| s.tab.open && s.tab.project == at.project) { tab_reload(cx); }
        });
    });
}

/// A page back from the trash (here or elsewhere, A7): every place on it
/// opens it again, with the words it held.
pub(super) fn restored(at: &save::Key, cx: &mut App) {
    let keys: Vec<String> = rd(cx, |s| s.places.iter().filter(|p| p.ed.as_ref().is_some_and(|e| e.at == *at)).map(|p| p.key.clone()).collect());
    for k in keys { open_editor(&k, &at.page, false, cx); }
}
