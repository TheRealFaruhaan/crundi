//! A worktree's menu and its dialogs (docs/build/next-4.md E): Open, New chat, New terminal, Open in Files,
//! Merge back…, Remove…, and Open the run for a factory run's; a gone one has Clean up only. A row that cannot be
//! used says why, as Icon… does. New worktree… (the project's menu), Merge back (the Git tab of the project, its
//! compare and merge), Remove… (what it would do, from the server, then the token).
//!
//! The rules and the words are core's (`crundi_core::worktrees`); the server says what is possible.

use crate::{registry, worktrees as store, Stores};
use crundi_core::worktrees::{self as wt, Kind, Plan, Worktree};
use crundi_theme::IconName;
use crundi_widgets as w;
use gpui::*;
use serde_json::Value;
use std::{cell::RefCell, rc::Rc};

/// Merge back asked: (the project, the worktree's branch, the branch it merges into). The workspace's
/// "worktree-merge-back" opens the project's Git tab on that compare, with its Merge.
pub struct MergeBack(pub String, pub String, pub String);
impl Global for MergeBack {}
/// Open the run asked: its id. The planning's "worktree-open-run" opens it.
pub struct OpenRun(pub String);
impl Global for OpenRun {}

/// One row of a worktree's menu: its id, words, icon, and why it cannot be used ("" when it can).
#[derive(Clone, Debug, PartialEq)]
pub struct Row { pub id: &'static str, pub title: &'static str, pub icon: IconName, pub why: &'static str, pub danger: bool, pub sep: bool }

fn row(id: &'static str, title: &'static str, icon: IconName) -> Row { Row { id, title, icon, why: "", danger: false, sep: false } }

/// The menu's rows for `w` of a project on the branch `base` (its list's), as the web has them.
pub fn rows(w: &Worktree, base: Option<&str>) -> Vec<Row> {
    if w.gone {
        return vec![Row { why: "", ..row("prune", "Clean up", IconName::Trash) }];
    }
    let mut out = vec![
        row("open", "Open", IconName::Folder),
        row("chat", "New chat", IconName::MessageSquare),
        row("terminal", "New terminal", IconName::Terminal),
        row("files", "Open in Files", IconName::Folder),
        Row { why: w.merge_back(base).err().unwrap_or(""), sep: true, ..row("merge", "Merge back\u{2026}", IconName::GitMerge) },
    ];
    if w.kind == Kind::Factory && w.owner.run_id.is_some() { out.push(row("run", "Open the run", IconName::Factory)); }
    out.push(Row { danger: true, sep: true, ..row("remove", "Remove\u{2026}", IconName::Trash) });
    out
}

/// The worktree `alias` of `project`: its menu, beside its row.
pub fn open_for(stores: &Stores, project: &str, alias: &str, place: w::Placement, cx: &mut App) {
    let Some(t) = store::store(cx).read(cx).find(alias).cloned() else { return gone_said("This worktree", alias, cx) };
    let base = store::store(cx).read(cx).list(project).and_then(|l| l.branch.clone());
    let items = menu_rows(&t, base.as_deref());
    // Its rows from the store as it is: read again as it opens (F50), its line and Merge back's reason drawn again.
    let (pm, am, tm) = (project.to_string(), alias.to_string(), t.clone());
    let model: w::menu::Model = Rc::new(move |cx: &App| {
        let s = cx.try_global::<store::Handle>().map(|h| h.0.clone());
        let (t, base) = s.map(|s| { let w = s.read(cx); (w.find(&am).cloned().unwrap_or_else(|| tm.clone()), w.list(&pm).and_then(|l| l.branch.clone())) }).unwrap_or_else(|| (tm.clone(), None));
        menu_rows(&t, base.as_deref())
    });
    let (s, p, a) = (stores.clone(), project.to_string(), alias.to_string());
    let opener = opener_of(project, alias);
    w::open_menu(cx, place, items, w::MenuOpts { opener: Some(opener.into()), model: Some(model), ..Default::default() }, move |id, window, cx| {
        let now = store::store(cx).read(cx).find(&a).cloned().unwrap_or_else(|| t.clone());
        act(&s, &p, &now, &id, window, cx)
    });
    store::read_one(project, alias, cx);
}

/// A worktree's menu: its name, its line, then what it can do.
fn menu_rows(t: &Worktree, base: Option<&str>) -> Vec<w::MenuRow> {
    let mut items = vec![w::MenuRow::title(t.name.clone()), w::MenuRow::desc_line(t.line())];
    items.extend(rows(t, base).into_iter().map(|r| {
        let mut m = w::MenuRow::item(r.id, r.title).icon(r.icon).off(!r.why.is_empty());
        if !r.why.is_empty() { m = m.desc(r.why); }
        if r.danger { m = m.danger(); }
        if r.sep { m = m.sep(); }
        m
    }));
    items
}

/// `project`'s list was read again: a menu open for one of its worktrees is drawn from it again.
pub fn redraw(project: &str, cx: &mut App) {
    let head = format!("wt-menu:{project}\u{1f}");
    for o in w::menu_openers(cx).into_iter().filter(|o| o.starts_with(head.as_str())) { w::menu_refresh_of(&o, cx); }
}

thread_local! {
    /// The Remove dialogs open: (the form, project, alias, name), told when their worktree goes (F76).
    static REMOVING: RefCell<Vec<(w::FormRef, String, String, String)>> = const { RefCell::new(Vec::new()) };
}

/// The id a worktree's menu is opened under: its project and alias (the store closes it when the worktree goes, F71).
fn opener_of(project: &str, alias: &str) -> String { format!("wt-menu:{project}\u{1f}{alias}") }

/// `project`'s list was read again: a menu open for one of its worktrees that went meanwhile closes, and says so (F71;
/// Clean up's menu of a gone one stays while it is listed). `names`: the worktrees' names before the read; `said`: the
/// one open here that went, already said with the project that opened.
pub fn went(project: &str, names: &std::collections::HashMap<String, String>, said: &str, cx: &mut App) {
    let head = format!("wt-menu:{project}\u{1f}");
    for o in w::menu_openers(cx) {
        let Some(alias) = o.strip_prefix(head.as_str()) else { continue };
        let listed = store::store(cx).read(cx).list(project).map(|l| l.worktrees.iter().any(|t| t.alias == alias));
        if listed != Some(false) { continue; }
        if w::menu_close_of(&o, cx) && alias != said {
            let what = names.get(alias).map(|n| format!("The worktree {n}")).unwrap_or_else(|| "This worktree".into());
            crate::toast(cx, format!("{what} is no longer there"), w::Toast::Info);
        }
    }
    // A Remove open for one that went (and not sending now: its own remove answers for itself) says so, Close alone (F76).
    let open: Vec<(w::FormRef, String, String, String)> = REMOVING.with(|r| { let mut r = r.borrow_mut(); r.retain(|x| x.0.open(cx).is_some()); r.clone() });
    for (f, p, a, n) in open {
        if p != project || f.open(cx) != Some(false) { continue; }
        if store::store(cx).read(cx).list(project).map(|l| l.worktrees.iter().any(|t| t.alias == a)) != Some(false) { continue; }
        REMOVING.with(|r| r.borrow_mut().retain(|x| x.0 != f));
        if let Some(h) = w::win::here(cx) { let _ = h.update(cx, |_, window, cx| f.now(remove_gone_form(&n, false, ""), None, window, cx)); }
    }
}

/// Open the worktree: its folder on show, its project kept beside it. Checked against its project's list at the
/// pick (F71): one that went meanwhile (a menu or a row drawn before) is said and nothing opens. False then.
pub fn open(stores: &Stores, project: &str, alias: &str, cx: &mut App) -> bool {
    if !store::here(project, alias, cx) {
        let name = store::store(cx).read(cx).find(alias).map(|t| format!("The worktree {}", t.name)).unwrap_or_else(|| "This worktree".into());
        gone_said(&name, alias, cx);
        return false;
    }
    let (a, p) = (alias.to_string(), project.to_string());
    stores.projects.update(cx, |x, cx| x.pick_worktree(&a, &p, cx));
    stores.nav.update(cx, |n, cx| if n.tab == "inbox" { n.show_tab("workbench", cx); });
    true
}

/// `what` (its name) went: said, and when it is the one open here its project opens.
fn gone_said(what: &str, alias: &str, cx: &mut App) {
    let projects = crate::stores(cx).projects.clone();
    if projects.read(cx).open == alias { return leave_gone(alias, cx); }
    crate::toast(cx, format!("{what} is no longer there"), w::Toast::Info);
}

fn act(stores: &Stores, project: &str, t: &Worktree, id: &str, window: &mut Window, cx: &mut App) {
    // The menu was drawn before: what it was opened for may have gone since (F71). Clean up is for a gone one.
    if id != "prune" && !store::here(project, &t.alias, cx) { return gone_said(&format!("The worktree {}", t.name), &t.alias, cx); }
    match id {
        "open" => { open(stores, project, &t.alias, cx); }
        // A chat, or a shell, started in a new panel of the worktree's own workbench (once it shows the worktree).
        "chat" | "terminal" => {
            if !open(stores, project, &t.alias, cx) { return; }
            stores.nav.update(cx, |n, cx| n.show_tab("workbench", cx));
            let s = stores.clone();
            let what = if id == "chat" { "wb-new-chat" } else { "wb-new-shell" };
            window.defer(cx, move |window, cx| { registry::run_action(&s, what, window, cx); });
        }
        "files" => if open(stores, project, &t.alias, cx) { stores.nav.update(cx, |n, cx| n.show_tab("files", cx)); },
        "merge" => merge_back(stores, project, t, window, cx),
        "run" => if let Some(id) = &t.owner.run_id { cx.set_global(OpenRun(id.clone())); registry::run_action(stores, "worktree-open-run", window, cx); },
        "remove" => remove(project, &t.alias, window, cx),
        "prune" => clean_up(project, window, cx),
        _ => {}
    }
}

/// Clean up (F85, the web's cleanUp): git forgets the project's gone worktrees (a locked one stays). None alone
/// holding commits: no question. One: asked about it, as before. More: one question listing them all with what each
/// holds; Clean up and lose them forgets them too (forced: the ones listed, F58), Keep those forgets the rest only.
/// From a gone row's menu and the project's alike: it is the project's Clean up.
pub fn clean_up(project: &str, window: &mut Window, cx: &mut App) {
    fn done(r: Result<Value, (String, Value)>, cx: &mut App) {
        match r {
            Ok(v) => { let (words, all) = wt::prune_words(&v); crate::toast(cx, words, if all { w::Toast::Success } else { w::Toast::Info }) }
            Err((e, _)) => crate::toast(cx, e, w::Toast::Error),
        }
    }
    let rows = store::store(cx).read(cx).list(project).map(|l| l.worktrees.clone()).unwrap_or_default();
    let c = wt::CleanUp::of(&rows);
    let p = project.to_string();
    match c.holding.as_slice() {
        [] => store::prune(project, vec![], cx, Box::new(done)),
        [t] => {
            let a = t.alias.clone();
            let q = w::Ask { title: format!("Clean up {}?", t.name).into(), message: clean_up_words(t.loose).into(), ok: "Clean up".into(), danger: true, ..Default::default() };
            w::ask_confirm(window, cx, q, move |ok, _, cx| if ok { store::prune(&p, vec![a.clone()], cx, Box::new(done)) });
        }
        many => {
            let rows = many.iter().map(|t| w::Lose::held(t.name.clone(), t.held_words())).collect();
            let force = c.force();
            w::ask_listed(window, cx, &c.title(), &c.words(), rows, &CLEAN_UP_BUTTONS, 2, Some(0), move |i, _, cx| match i {
                0 => store::prune(&p, force.clone(), cx, Box::new(done)),
                1 => store::prune(&p, vec![], cx, Box::new(done)),
                _ => {}
            });
        }
    }
}

/// Clean up's answers when several hold commits, as the web's: the action, its other button, Cancel.
pub const CLEAN_UP_BUTTONS: [&str; 3] = ["Clean up and lose them", "Keep those", "Cancel"];

/// Clean up's question for a gone record with commits only in it: "3 commits only in it would go: nothing else holds
/// them."; unknown, "Commits that may be in no branch would go with it."
pub fn clean_up_words(loose: Option<usize>) -> String {
    match loose {
        Some(k) => format!("{} only in it would go: nothing else holds {}.", wt::loose_words(Some(k)), if k == 1 { "it" } else { "them" }),
        None => "Commits that may be in no branch would go with it.".into(),
    }
}

/// Merge back: its words first when it has uncommitted changes, then the project's Git tab on the compare, where
/// Merge is.
fn merge_back(stores: &Stores, project: &str, t: &Worktree, window: &mut Window, cx: &mut App) {
    // Into the project's own branch (the list's), never the worktree's upstream.
    let base = store::store(cx).read(cx).list(project).and_then(|l| l.branch.clone());
    if let Err(why) = t.merge_back(base.as_deref()) { return crate::toast(cx, why, w::Toast::Info); }
    let into = base.unwrap_or_default();
    let branch = t.branch.clone().unwrap_or_default();
    let go = { let (s, p) = (stores.clone(), project.to_string()); move |window: &mut Window, cx: &mut App| {
        let (p2, b, i) = (p.clone(), branch.clone(), into.clone());
        s.projects.update(cx, |x, cx| x.pick(&p2, cx));
        cx.set_global(MergeBack(p.clone(), b, i));
        registry::run_action(&s, "worktree-merge-back", window, cx);
    } };
    match t.merge_note() {
        Some(note) => w::ask_confirm(window, cx, w::Ask { title: format!("Merge {} back?", t.name).into(), message: note.into(), ok: "Merge its commits".into(), ..Default::default() }, move |ok, window, cx| if ok { go(window, cx) }),
        None => go(window, cx),
    }
}

/// New worktree… of `project`: a branch (a new one, or one that is there), from HEAD or what is typed; the folder
/// it gets is shown under it.
pub fn new_worktree(project: &str, window: &mut Window, cx: &mut App) {
    // The branches no folder has, as picks (F101): asked once as it opens, as the web does; none when that fails.
    let (p, h) = (project.to_string(), window.window_handle());
    let path = wt::refs_path(project);
    crate::call(cx, move |api| api.get(&path), move |r, cx| {
        let picks = r.map(|v| wt::free_branches(&v)).unwrap_or_default();
        let p = p.clone();
        let _ = h.update(cx, move |_, window, cx| new_worktree_with(&p, picks, window, cx));
    });
}

fn new_worktree_with(project: &str, picks: Vec<String>, window: &mut Window, cx: &mut App) {
    let list = store::store(cx).read(cx).list(project).cloned().unwrap_or_default();
    let (root, taken) = (list.root.clone(), wt::taken(&list));
    let f = w::Form {
        title: "New worktree".into(),
        intro: "A folder of its own on another branch, for work beside the project. It opens like a project.".into(),
        fields: vec![
            // Where it goes, by the folder rule, as the branch is typed.
            w::FormField::new("branch", "Branch", "").placeholder("login-page").required().mono()
                .picks(picks)
                .live(move |b| if root.is_empty() { SharedString::default() } else if b.trim().is_empty() { format!("In {}/", root.trim_end_matches('/')).into() } else { format!("In {}", wt::folder_line(&root, b, &taken)).into() }),
            w::FormField::new("from", "From", "").placeholder("HEAD").mono().desc("A branch, tag or commit; HEAD when empty"),
        ],
        ok: "Create".into(),
        ok_icon: Some(IconName::GitBranch),
        ..Default::default()
    };
    let p = project.to_string();
    w::form(window, cx, f, move |v, reply, _, cx| {
        let get = |k: &str| v.iter().find(|(n, _)| n == k).map(|(_, x)| x.trim().to_string()).unwrap_or_default();
        let (branch, from) = (get("branch"), get("from"));
        if branch.is_empty() { return reply.refused("A branch name is needed", Some("branch"), cx); }
        let reply = Rc::new(RefCell::new(Some(reply)));
        store::create(&p, &branch, (!from.is_empty()).then_some(from.as_str()), cx, Box::new(move |r, cx| {
            let Some(reply) = reply.borrow_mut().take() else { return };
            match r {
                Ok(v) => {
                    let at = v.get("worktree").and_then(|t| t.get("short").or_else(|| t.get("dir"))).and_then(Value::as_str).unwrap_or("").to_string();
                    crate::toast(cx, if at.is_empty() { "Worktree made".to_string() } else { format!("Worktree made in {at}") }, w::Toast::Success);
                    if let Some(h) = w::win::here(cx) { let _ = h.update(cx, |_, window, cx| reply.done(window, cx)); }
                }
                // Refused (a name git does not take, a branch checked out elsewhere): the server's words under the
                // field, in place of the folder line (F77).
                Err((e, _)) => reply.refused(e, Some("branch"), cx),
            }
        }));
    }, |_, _, _| {});
}

/// Remove… the worktree `alias` of `project`: what it would do is asked first, then listed; the person's answer
/// goes with the plan's token, and a plan out of date is asked again.
pub fn remove(project: &str, alias: &str, window: &mut Window, cx: &mut App) {
    let (p, a) = (project.to_string(), alias.to_string());
    let h = window.window_handle();
    store::plan(alias, cx, move |r, cx| match r {
        Err(e) => crate::toast(cx, format!("Could not tell what Remove would do: {e}"), w::Toast::Error),
        Ok(plan) => { let _ = h.update(cx, |_, window, cx| remove_dialog(&p, &a, plan, window, cx)); }
    });
}

/// The lines of what Remove would lose, for the dialog's list.
pub fn lose_rows(plan: &Plan) -> Vec<w::Lose> {
    // What would be lost (next-4.md C): the changes, what git ignores (an .env), the commits only it holds; then the build folders that go.
    let mut out: Vec<w::Lose> = plan.changes.iter().map(|c| w::Lose::file(letter(c), c.words(), 0, 0)).collect();
    out.extend(plan.ignored.iter().map(|f| w::Lose::file("!", f.clone(), 0, 0)));
    out.extend(plan.loose.iter().map(|(short, subject)| w::Lose::commit(short, subject.clone())));
    out.extend(plan.builds.iter().map(|b| w::Lose::file("", format!("{}  {}", b.0, wt::size_words(b.1)), 0, 0)));
    out
}

/// The list's one letter for a change, as git's: M, A, D, R, U (untracked), ! (an operation in progress, a conflict).
pub fn letter(c: &wt::Change) -> &'static str {
    match c.status.as_str() { "modified" => "M", "added" => "A", "deleted" => "D", "renamed" | "copied" => "R", "untracked" => "U", "type-changed" => "T", _ => "!" }
}

/// What the dialog says above the list.
pub fn remove_words(plan: &Plan, name: &str) -> String {
    if !plan.can { return wt::sentence(plan.reason.as_deref().unwrap_or("It cannot be removed")); }
    let mut p: Vec<String> = vec![];
    // What is lost, said as what it is (F75), as the web's loseWords (Director, step 3): changes in no commit, commits no branch holds, or both in one.
    let files = plan.changes.len() + plan.ignored.len();
    match wt::lose_words(files, plan.loose.len() + plan.more_loose) {
        Some(l) => p.push(l),
        None if plan.loses() => p.push(wt::lose_words(1, 0).unwrap_or_default()),
        None => {}
    }
    if !plan.loses() { p.push(format!("The folder of {name} is deleted; nothing in it is lost.")); }
    if !plan.builds.is_empty() { p.push("Build folders go with it.".into()); }
    // Closed panes of it and its stopped services go with it (what runs is a refusal, never said here).
    if plan.closed > 0 { p.push(format!("{} closed chat{} {} with it.", plan.closed, if plan.closed == 1 { "" } else { "s" }, if plan.closed == 1 { "goes" } else { "go" })); }
    match plan.services.len() { 0 => {}, 1 => p.push(format!("Its service {} is deleted.", plan.services[0])), k => p.push(format!("Its {k} services are deleted: {}.", plan.services.join(", "))) }
    p.join(" ")
}

/// Remove's dialog for `plan`: asked first, and again as it is now when the plan went out of date. Refused (F69):
/// "Remove login-page", the reason, what is in the way, and Close alone: no tick, no action.
pub fn remove_form(plan: &Plan, name: &str) -> w::Form {
    if !plan.can {
        return w::Form {
            title: format!("Remove {name}").into(),
            intro: remove_words(plan, name).into(),
            lose: plan.busy.iter().map(|b| w::Lose::words(b.clone())).collect(),
            close: true,
            wide: true,
            ..Default::default()
        };
    }
    let mut fields = vec![];
    if let Some((words, on)) = plan.branch_tick() { fields.push(w::FormField::check("branch", words, on)); }
    w::Form {
        title: format!("Remove {name}?").into(),
        intro: remove_words(plan, name).into(),
        lose: lose_rows(plan),
        more: plan.more_changes,
        fields,
        ok: if plan.loses() { "Remove and lose them".into() } else { "Remove".into() },
        ok_icon: Some(IconName::Trash),
        danger: true,
        wide: true,
        // The keys on Cancel, as the web: Enter never removes anything by accident (F102).
        focus_cancel: true,
        ..Default::default()
    }
}

/// Remove asked again after the server said it changed (F70): everything drawn as it is now, and the branch's tick
/// off whatever it was, so the next press deletes only what was looked at.
pub fn remove_form_again(plan: &Plan, name: &str) -> w::Form {
    let mut f = remove_form(plan, name);
    for x in f.fields.iter_mut().filter(|x| x.name == "branch") { x.value = "false".into(); }
    f
}

/// The dialog when the worktree went while it was open (F76): removed (no longer in the list), or its folder gone
/// (the server's words, Clean up clears it); Close alone either way.
pub fn remove_gone_form(name: &str, folder_gone: bool, said: &str) -> w::Form {
    let intro = if folder_gone { wt::sentence(said) } else { format!("{name} is no longer there: it was removed meanwhile.") };
    // Close alone: no question left, so no question mark (F89), as the refused one and Android's.
    w::Form { title: format!("Remove {name}").into(), intro: intro.into(), close: true, wide: true, ..Default::default() }
}

fn remove_dialog(project: &str, alias: &str, plan: Plan, window: &mut Window, cx: &mut App) {
    // Its name from its row, else the plan's branch; never its alias.
    let name = store::store(cx).read(cx).find(alias).map(|t| t.name.clone()).or_else(|| plan.branch.clone()).unwrap_or_else(|| "this worktree".to_string());
    let f = remove_form(&plan, &name);
    let plan = Rc::new(RefCell::new(plan));
    let (p, a, n) = (project.to_string(), alias.to_string(), name);
    let (p0, a0, n0) = (p.clone(), a.clone(), n.clone());
    let held = w::form_held(window, cx, f, move |v, reply, window, cx| {
        if !plan.borrow().can { return reply.done(window, cx); }
        // Gone since the dialog opened (removed elsewhere, F76): said at the press, nothing sent.
        if !store::here(&p, &a, cx) {
            leave_gone(&a, cx);
            return reply.now(remove_gone_form(&n, false, ""), None, window, cx);
        }
        let delete = v.iter().any(|(k, x)| k == "branch" && x == "true");
        let reply = Rc::new(RefCell::new(Some(reply)));
        let (plan2, a2, n2) = (plan.clone(), a.clone(), n.clone());
        let pl = plan.borrow().clone();
        store::remove(&p, &a, &pl, delete, cx, Box::new(move |r, cx| {
            let Some(reply) = reply.borrow_mut().take() else { return };
            match r {
                Ok(v) => {
                    // The one open here: its project opens.
                    let projects = crate::stores(cx).projects.clone();
                    let was_open = projects.read(cx).open == a2;
                    if was_open { let home = projects.read(cx).open_parent().to_string(); projects.update(cx, |x, cx| x.pick(&home, cx)); }
                    let opened = was_open.then(|| projects.read(cx).open_name());
                    let branch = v.get("branchDeleted").is_some_and(|b| b.as_bool() == Some(true) || b.as_str().is_some_and(|x| !x.is_empty()));
                    crate::toast(cx, wt::removed_words(&n2, branch, opened.as_deref()), w::Toast::Success);
                    if let Some(h) = w::win::here(cx) { let _ = h.update(cx, |_, window, cx| reply.done(window, cx)); }
                }
                // Out of date: what it would do now, asked again in place.
                Err((_, v)) if matches!(v.get("code").and_then(Value::as_str), Some("stale" | "confirm" | "unmerged")) => {
                    let then = move |np: Plan, cx: &mut App| { let now = remove_form_again(&np, &n2); *plan2.borrow_mut() = np;
                        if let Some(h) = w::win::here(cx) { let _ = h.update(cx, |_, window, cx| reply.stale_as(now, window, cx)); } };
                    match wt::stale_plan(&v) { Some(np) => then(np, cx), None => store::plan(&a2, cx, move |r, cx| match r { Ok(np) => then(np, cx), Err(e) => crate::toast(cx, e, w::Toast::Error) }) }
                }
                // Not there: removed meanwhile, or its folder gone (the list says which); Close alone.
                Err((e, v)) if v.get("code").and_then(Value::as_str) == Some("not-found") => {
                    let folder_gone = store::store(cx).read(cx).find(&a2).is_some_and(|t| t.gone);
                    if !folder_gone { leave_gone(&a2, cx); }
                    let now = remove_gone_form(&n2, folder_gone, &e);
                    if let Some(h) = w::win::here(cx) { let _ = h.update(cx, |_, window, cx| reply.now(now, None, window, cx)); }
                }
                Err((e, _)) => reply.refused(e, None, cx),
            }
        }));
    }, |_, _, _| {});
    REMOVING.with(|r| { let mut r = r.borrow_mut(); r.retain(|x| x.0.open(cx).is_some()); r.push((held, p0, a0, n0)); });
}

/// The worktree `alias` went: when it is the one open here, its project opens (the words are the toast's).
fn leave_gone(alias: &str, cx: &mut App) {
    store::gone(alias, cx);
    let projects = crate::stores(cx).projects.clone();
    if projects.read(cx).open != alias { return; }
    let home = projects.read(cx).open_parent().to_string();
    projects.update(cx, |x, cx| x.pick(&home, cx));
    let pname = projects.read(cx).open_name();
    crate::toast(cx, format!("The worktree open here is no longer there: {pname} is open"), w::Toast::Info);
}

#[cfg(test)]
mod tests {
    use super::{clean_up_words, lose_rows, remove_form, remove_form_again, remove_gone_form, remove_words, rows, Row};

    #[test]
    fn clean_up_asks_with_what_would_go() {
        assert_eq!(clean_up_words(Some(1)), "1 commit only in it would go: nothing else holds it.");
        assert_eq!(clean_up_words(Some(3)), "3 commits only in it would go: nothing else holds them.");
        assert_eq!(clean_up_words(None), "Commits that may be in no branch would go with it.");
    }
    use crundi_core::worktrees::{self as wt, Kind, Plan, Worktree};
    use serde_json::Value;

    fn fixture(name: &str) -> Value { serde_json::from_str(&std::fs::read_to_string(format!("{}/../core/fixtures/worktrees/{name}.json", env!("CARGO_MANIFEST_DIR"))).unwrap()).unwrap() }
    fn ids(r: &[Row]) -> Vec<&str> { r.iter().map(|x| x.id).collect() }

    #[test]
    fn a_worktrees_menu_as_the_web_has_it() {
        let l = fixture("list");
        let all: Vec<Worktree> = l["worktrees"].as_array().unwrap().iter().map(Worktree::read).collect();
        let by = |a: &str| all.iter().find(|t| t.alias == a).unwrap().clone();
        // A worktree of its own with commits: everything; Merge back usable.
        let one = rows(&by("crundi@upload-77e0a1"), Some("dev"));
        assert_eq!(ids(&one), ["open", "chat", "terminal", "files", "merge", "remove"]);
        assert!(one[4].why.is_empty() && one[5].danger);
        // A gone one: Clean up only.
        let gone = all.iter().find(|t| t.gone).unwrap();
        assert_eq!(ids(&rows(gone, Some("dev"))), ["prune"]);
        // A factory run's: Open the run too.
        let fx = all.iter().find(|t| t.kind == Kind::Factory && !t.gone).unwrap();
        assert!(ids(&rows(fx, Some("dev"))).contains(&"run"));
        // Nothing to merge: the row is there and says why.
        // Ahead counted against its own upstream: offered, the compare tells (F32); against the project's branch, refused.
        assert_eq!(rows(&by("crundi@login-page-3fa91c"), Some("dev"))[4].why, "");
        let even = Worktree::read(&serde_json::json!({ "alias": "a@x", "name": "x", "branch": "x", "ahead": 0, "against": "dev" }));
        assert_eq!(rows(&even, Some("dev"))[4].why, wt::MERGE_NOTHING);
    }

    #[test]
    fn what_remove_says() {
        let dirty = Plan::read(&fixture("remove-dirty"));
        let words = remove_words(&dirty, "upload");
        assert!(words.starts_with("Its changes are lost"), "{words}");
        assert!(words.contains("Build folders go with it"));
        assert!(words.contains("2 closed chats go with it.") && words.contains("Its service login-dev is deleted."), "{words}");
        // The untracked folder with its count, the nested repository, the build folder with its size.
        let lose: Vec<String> = lose_rows(&dirty).iter().map(|l| l.name.to_string()).collect();
        // One letter each, as git's (the in-progress row a "!").
        assert_eq!(lose_rows(&dirty).iter().map(|l| l.mark.to_string()).collect::<Vec<_>>(), ["!", "M", "U", "U", "U", "!", ""]);
        // What git ignores and Remove deletes (an .env) is lost too: listed, as Android's (next-4.md C).
        assert!(lose.iter().any(|l| l == ".env (ignored)"), "{lose:?}");
        // A detached one's commits that nothing else holds: listed as commits.
        let detached = lose_rows(&Plan::read(&fixture("remove-detached")));
        assert!(detached.iter().any(|l| l.commit && l.mark.as_ref() == "3f9a2c1" && l.name.as_ref() == "Try a faster parser"), "{:?}", detached.iter().map(|l| l.name.to_string()).collect::<Vec<_>>());
        assert!(lose.iter().any(|l| l.contains("assets/") && l.contains("42")), "{lose:?}");
        assert!(lose.iter().any(|l| l.contains("vendor/lib/")), "{lose:?}");
        assert!(lose.iter().any(|l| l.starts_with("node_modules") && l.contains("MB")), "{lose:?}");
        let clean = Plan::read(&fixture("remove-clean"));
        assert!(remove_words(&clean, "login-page").contains("nothing in it is lost"));
        let refused = Plan::read(&fixture("remove-refused"));
        assert!(!refused.can && !remove_words(&refused, "x").is_empty());
    }

    /// F69: a refused Remove is "Remove login-page", the reason, what is in the way, and Close alone: no tick, no OK.
    #[test]
    fn a_refused_remove_says_why_and_closes() {
        let busy = Plan::read(&serde_json::json!({ "can": false, "code": "busy", "reason": "the chat \"Chat (new)\", the terminal \"Shell\" run in it. Close them first",
            "busy": [{ "kind": "chat", "id": "c", "title": "Chat (new)" }, { "kind": "terminal", "id": "t", "title": "Shell" }], "branch": "login-page", "merged": false, "unmerged": 2, "token": "t" }));
        let f = remove_form(&busy, "login-page");
        assert_eq!(f.title.as_ref(), "Remove login-page");
        assert_eq!(f.intro.as_ref(), "The chat \"Chat (new)\", the terminal \"Shell\" run in it. Close them first.");
        assert_eq!(f.lose.iter().map(|l| (l.name.to_string(), l.words)).collect::<Vec<_>>(), [("Chat (new)".into(), true), ("Terminal Shell".into(), true)], "as the web: its kind (once), then its title, in words");
        // The server's reason now a finished sentence: no second full stop.
        assert_eq!(remove_form(&Plan { reason: Some("The terminal \"Shell\" runs in it. Close it first.".into()), ..busy.clone() }, "x").intro.as_ref(), "The terminal \"Shell\" runs in it. Close it first.");
        assert!(f.close && f.fields.is_empty() && f.ok.is_empty(), "no tick, no action");
        let locked = remove_form(&Plan::read(&fixture("remove-refused")), "x");
        assert!(locked.close && locked.fields.is_empty() && !locked.title.ends_with('?'));
    }

    /// F75: what is lost is said as what it is.
    #[test]
    fn remove_says_what_is_lost() {
        let commits = Plan { can: true, loose: vec![("3f9a2c1".into(), "Try".into())], token: "t".into(), ..Default::default() };
        assert_eq!(remove_words(&commits, "try"), "A commit no branch holds is lost with it.");
        let both = Plan { changes: vec![wt::Change { file: "a".into(), status: "modified".into(), ..Default::default() }], more_loose: 1, ..commits.clone() };
        assert_eq!(remove_words(&both, "try"), "Its changes are lost, they are in no commit, and so are 2 commits no branch holds.");
        let changes = Plan { loose: vec![], more_loose: 0, ..both };
        assert_eq!(remove_words(&changes, "try"), "Its changes are lost: they are in no commit.");
    }

    /// F102: Remove that can go starts on Cancel; refused, Close alone (which has the keys then).
    #[test]
    fn remove_starts_on_cancel() {
        let can = Plan { can: true, branch: Some("fix".into()), merged: true, into: Some("dev".into()), token: "t".into(), ..Default::default() };
        assert!(remove_form(&can, "fix").focus_cancel);
        assert!(remove_form_again(&can, "fix").focus_cancel);
        let refused = remove_form(&Plan { can: false, ..can }, "fix");
        assert!(refused.close && refused.fields.is_empty());
    }

    /// F70: asked again after a stale answer, the tick is off whatever it was; F76: gone meanwhile, Close alone.
    #[test]
    fn asked_again_with_the_tick_off_and_gone_with_close() {
        let merged = Plan { can: true, branch: Some("fix".into()), merged: true, into: Some("dev".into()), token: "t".into(), ..Default::default() };
        assert_eq!(remove_form(&merged, "fix").fields[0].value, "true", "a merged branch's tick is on at first");
        assert_eq!(remove_form_again(&merged, "fix").fields[0].value, "false");
        let g = remove_gone_form("spike", false, "");
        assert!(g.close && g.fields.is_empty() && g.intro.as_ref() == "spike is no longer there: it was removed meanwhile.");
        assert_eq!(g.title.as_ref(), "Remove spike", "Close alone: no question mark (F89)");
        let f = remove_gone_form("spike", true, "That worktree is not there (its folder may be gone: Clean up clears it)");
        assert_eq!(f.intro.as_ref(), "That worktree is not there (its folder may be gone: Clean up clears it)");
    }
}
