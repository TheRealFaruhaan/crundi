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
            Ok(v) => Err({ let e = jstr(&v, "error"); if e.is_empty() { "Could not list pages".into() } else { e } }),
        };
        done(r, cx);
    });
}

pub(super) fn reload_picker(key: &str, cx: &mut App) {
    let p = project(cx);
    if p.is_empty() { return; }
    let k = key.to_string();
    fetch_pages(&p.clone(), false, cx, move |r, cx| {
        with(cx, |s| if let Some(i) = idx(s, &k).filter(|i| s.places[*i].project == p) { match r { Ok(ps) => { s.places[i].pages = ps; s.places[i].list_msg.clear(); } Err(e) => s.places[i].list_msg = e } });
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
    let p = project(cx);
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
            with(cx, |s| { s.tab.view = "pages".into(); s.tab.pages.insert(0, json!({ "id": id, "title": "", "preview": "", "updatedAt": s_at(&page) })); });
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
    if key.is_empty() { if with(cx, |s| (s.tab.current.as_deref() != Some(id) || ed_mut(s, "", |e| !e.loaded && e.save_state == "err").unwrap_or(false)) && s.tab.view == "pages") { tab_open(id, false, cx); } return; }
    if busy_ids(key, true, cx).contains(id) { toast_error(cx, "That page is open in another pane"); return; }
    let title = with(cx, |s| idx(s, key).and_then(|i| s.places[i].pages.iter().find(|p| s_id(p) == id).map(|p| jstr(p, "title")))).unwrap_or_default();
    on_pick(key, id, &title, false, cx);
}

pub(super) fn on_pick(key: &str, id: &str, title: &str, fresh: bool, cx: &mut App) {
    if busy_ids(key, true, cx).contains(id) { toast_error(cx, "That page is open in another pane"); return; }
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
    with(cx, |s| if let Some(i) = idx(s, key) { let p = &mut s.places[i]; p.page = None; p.title.clear(); p.mode = "picker".into(); p.search.clear(); });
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
        return;
    }
    with(cx, |s| s.tab_project = true);
    if with(cx, |s| s.tab.open && s.tab.project == p) { return; }
    close_tab(cx);
    let last = prefs::get(&format!("crundi_notes_last_{p}"));
    let initial = (!last.is_empty() && !busy_ids("", false, cx).contains(&last)).then_some(last);
    with(cx, |s| { s.tab.open = true; s.tab.project = p.clone(); s.tab.current = None; s.tab.pages.clear(); s.tab.list_msg.clear(); });
    match initial {
        Some(id) => tab_open(&id, false, cx),
        None => { with(cx, |s| if let Some(i) = idx(s, "") { s.places[i].mode = "empty".into(); s.places[i].msg = "Loading…".into(); }); render("", cx); }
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
        if let Some(i) = idx(s, "") { let p = &mut s.places[i]; p.mode = "empty".into(); p.msg.clear(); }
    });
    refresh_pickers(cx);
}

pub(super) fn tab_open(id: &str, focus: bool, cx: &mut App) {
    if busy_ids("", false, cx).contains(id) { toast_error(cx, "That page is open in a workbench pane. One page, one pane."); return; }
    flush("", cx);
    close_float_of("", cx);
    with(cx, |s| { s.tab.current = Some(id.to_string()); s.tab.arrived = None; });
    prefs::set(&format!("crundi_notes_last_{}", project(cx)), id);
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
                if newest { with(cx, |s| { s.tab.pages = ps.clone(); s.tab.list_msg.clear(); }); render("", cx); }
                let (cur, view) = with(cx, |s| (s.tab.current.clone(), s.tab.view.clone()));
                if cur.is_none() && view == "pages" {
                    let busy = busy_ids("", false, cx);
                    let (first, any) = {
                        let live: Vec<&Value> = ps.iter().filter(|p| !p.get("deleted").and_then(|d| d.as_bool()).unwrap_or(false)).collect();
                        let arrived = with(cx, |s| s.tab.arrived.take()).filter(|a| live.iter().any(|p| s_id(p) == *a) && !busy.contains(a));
                        (arrived.or_else(|| live.iter().map(|p| s_id(p)).find(|id| !busy.contains(id))), !live.is_empty())
                    };
                    match first {
                        Some(id) => tab_open(&id, false, cx),
                        None => tab_empty(if any { "Every page is open in a workbench pane." } else { "No pages yet. Start one with New page." }, cx),
                    }
                }
            }
            Err(e) => if newest {
                // Nothing read yet: the page's side does not say "Loading…"
                // for ever beside the reason (the web's reload).
                with(cx, |s| {
                    s.tab.list_msg = e;
                    if s.tab.current.is_none() { if let Some(i) = idx(s, "") { let p = &mut s.places[i]; if p.mode == "empty" { p.msg.clear(); } } }
                });
                render("", cx);
            },
        }
    });
}

/// Retry on a list that could not be read: the tab's ("") or a pane's picker.
pub(crate) fn retry_list(key: &str, cx: &mut App) {
    if key.is_empty() { tab_reload(cx) } else { reload_picker(key, cx) }
}

/// What the list that could not be read says ("" when it was read), as
/// view.rs's list_failed draws it.
pub(crate) fn list_err_words(why: &str, again: bool) -> String {
    if why.is_empty() { String::new() }
    else if why == "Not supported by this server" { "This server does not support the notes".into() }
    else { crundi_widgets::notice::not_loaded_words("the notes", &crundi_core::reach::reason_of(why), again) }
}

/// The tab's list could not be read: why, and whether some of it is shown.
pub(crate) fn tab_err(s: &S) -> (String, bool) { (s.tab.list_msg.clone(), !s.tab.pages.is_empty()) }

pub(super) fn tab_empty(msg: &str, cx: &mut App) {
    flush("", cx);
    drop_ed("", cx);
    with(cx, |s| if let Some(i) = idx(s, "") { let p = &mut s.places[i]; p.mode = "empty".into(); p.msg = msg.into(); });
    render("", cx);
}

/// The tab's list as drawn (draw_tab_list): its items and its line.
pub(crate) fn tab_list(s: &S) -> (Vec<Item>, String) {
    {
        let busy = busy_ids_in(s, "", false);
        let trash = s.tab.view == "trash";
        let shown = doc::filter(&s.tab.pages, Some(trash), &s.tab.search);
        let now = now();
        let items: Vec<Item> = shown.iter().map(|v| {
            let id = s_id(v);
            let cur = !trash && s.tab.current.as_deref() == Some(id.as_str());
            item_of(v, busy.contains(&id) && !cur, cur, now)
        }).collect();
        let msg = if !s.tab.list_msg.is_empty() { String::new() } else if items.is_empty() {
            if trash { "The trash is empty.".into() } else if s.tab.pages.iter().any(|p| !p.get("deleted").and_then(|d| d.as_bool()).unwrap_or(false)) { "No page matches.".into() } else { "No pages yet. Start one with New page.".into() }
        } else { String::new() };
        (items, msg)
    }
}

/// What the tab bar and list are told (project, view, search, busy).
pub(crate) fn tab_state(s: &S) -> (bool, String, String, bool) { (s.tab_project, s.tab.view.clone(), s.tab.search.clone(), s.tab.new_busy) }

pub(super) fn set_view(v: &str, cx: &mut App) { with(cx, |s| s.tab.view = v.to_string()); render("", cx); }

pub(super) fn item_menu(id: &str, x: f32, y: f32, cx: &mut App) {
    if with(cx, |s| s.tab.view == "trash") { return; }
    close_float(cx);
    with(cx, |s| { s.float = Some(Float::Item { id: id.to_string() }); s.menu_ids = vec!["trash".into()]; });
    show_menu(x, y, "", vec![mi("trash", "\u{2715}", "Move to trash", "", false, true, false)], -1, false, "", "", cx);
}

pub(super) fn page_act(p: &str, action: &str, id: &str, cx: &mut App, then: impl FnOnce(Value, &mut App) + 'static) {
    post(p, json!({ "action": action, "id": id }), cx, move |d, cx| {
        if !truthy(&d["ok"]) { let e = jstr(&d, "error"); toast_error(cx, if e.is_empty() { "Failed" } else { &e }); }
        then(d, cx);
    });
}

pub(super) fn trash_act(a: &str, id: &str, cx: &mut App) {
    let id = id.to_string();
    let p = rd(cx, |s| s.tab.project.clone());
    match a {
        "restore" => {
            let at = at_page(&p, &id, cx);
            page_act(&p, "restore", &id, cx, move |d, cx| { if truthy(&d["ok"]) { restored(&at, cx); } tab_reload(cx); })
        }
        "purge" => {
            let title = with(cx, |s| s.tab.pages.iter().find(|p| s_id(p) == id).map(|p| jstr(p, "title"))).unwrap_or_default();
            let msg = format!("Delete \u{201c}{}\u{201d} for good? This cannot be undone.", if title.is_empty() { "Untitled" } else { &title });
            confirm(cx, "Delete for good", &msg, "Delete for good", true, move |cx| {
                let at = at_page(&p, &id, cx);
                page_act(&p, "purge", &id, cx, move |d, cx| { if truthy(&d["ok"]) { with(cx, |s| s.lines.drop(&at)); } tab_reload(cx); });
            });
        }
        _ => {}
    }
}

/// Move a page to the trash. What was typed on it is saved first, or that
/// save would come after it and be refused.
pub(super) fn trash_page(p: &str, id: &str, cx: &mut App) {
    let at = at_page(p, id, cx);
    let (p, id) = (p.to_string(), id.to_string());
    settled(&at.clone(), cx, move |_, cx| {
        page_act(&p, "delete", &id.clone(), cx, move |d, cx| {
            if truthy(&d["ok"]) {
                // What a refused save kept stays for when it is restored.
                if let Some(k) = place_at(&at, cx) { hand_over(&k, cx); }
                with(cx, |s| if let Some(l) = s.lines.get_mut(&at) { l.rest(); });
                if with(cx, |s| s.tab.project == at.project && s.tab.current.as_deref() == Some(id.as_str())) {
                    with(cx, |s| s.tab.current = None);
                    tab_empty("Moved to the trash. Pick a page, or start a new one.", cx);
                }
                // Open in a pane: the pane says where it went.
                else if let Some(k) = place_at(&at, cx) { no_page(&k, "In the trash", IN_TRASH, cx); }
            }
            tab_reload(cx);
        });
    });
}

/// A page back from the trash (here or elsewhere, A7): every place on it
/// opens it again, with the words it held.
pub(super) fn restored(at: &save::Key, cx: &mut App) {
    let keys: Vec<String> = rd(cx, |s| s.places.iter().filter(|p| p.ed.as_ref().is_some_and(|e| e.at == *at)).map(|p| p.key.clone()).collect());
    for k in keys { open_editor(&k, &at.page, false, cx); }
}

pub(super) const IN_TRASH: &str = "This page is in the trash. Restore it from the Notes tab to edit it.";
pub(super) const NOT_LOADED: &str = "Could not load";
