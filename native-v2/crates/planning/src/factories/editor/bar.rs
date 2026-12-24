//! The bar on top (3.3.1): where one is, the save's state, the issues, undo, More, Save, Start; and the lines under it.

use super::*;

/// The bar on top.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Top {
    pub name: String, pub save: String, pub saved_at: String, pub why: String, pub draft: bool, pub can_undo: bool, pub can_redo: bool, pub dry: bool, pub ready: bool,
    pub bad: usize, pub warn: usize, pub depts: bool, pub runs: Option<usize>, pub issues: bool, pub narrow: u8,
}

impl Top {
    pub fn of(e: &E, can_undo: bool, can_redo: bool) -> Top {
        let dry = e.dry.is_some();
        Top { name: s(&e.f, "name"), save: e.save.clone(), saved_at: time_of(&e.saved_at), why: e.why.clone(), draft: e.draft(), can_undo: can_undo && !dry, can_redo: can_redo && !dry, dry, ready: e.state == "ok",
            bad: arr(&e.validation, "errors").len(), warn: arr(&e.validation, "warnings").len(), depts: !tree::departments(&e.f).is_empty(), runs: e.runs, issues: e.side == InSide::Issues, narrow: e.narrow }
    }
    /// The save's state, as the driver reads it.
    pub fn words(&self) -> &'static str { match self.save.as_str() { "dirty" => "Unsaved", "saving" => "Saving\u{2026}", "conflict" => "Changed elsewhere", "error" => "Not saved", _ => "Saved" } }
}

/// An ISO time on this PC's clock ("21:14").
fn time_of(iso: &str) -> String { chrono::DateTime::parse_from_rfc3339(iso).map(|t| t.with_timezone(&chrono::Local).format("%H:%M").to_string()).unwrap_or_default() }

pub(super) fn top_view(d: &Top, _: &mut Fields, window: &mut Window, cx: &mut Context<Fields>) -> AnyElement {
    let untitled = if d.name.is_empty() { "Untitled factory".to_string() } else { d.name.clone() };
    let failed = matches!(d.save.as_str(), "conflict" | "error");
    let tip = if d.save == "error" && !d.why.is_empty() { d.why.clone() } else if d.draft { "Saved as a draft: fix the problems to run it".into() } else { String::new() };
    let state = (d.ready && (failed || d.narrow < 3)).then(|| w::tip(div().id("ed-save-state"), tip).flex().flex_none().items_center().gap(T::S_2).text_size(T::TX_META).text_color(if failed { T::bad() } else { T::t3() }).whitespace_nowrap()
        .child(div().flex().gap(T::S_1).child(d.words()).when(d.save == "saved" && !d.saved_at.is_empty(), |x| x.child(div().font_family(T::MONO_DS).child(d.saved_at.clone()))).when(d.draft, |x| x.child("\u{b7} draft")))
        .when(d.save == "conflict", |x| x.child(w::small_button("ed-reload", "Reload", None, w::Kind::Default).on_click(a("e-reload", ""))))
        .when(d.save == "error", |x| x.child(w::small_button("ed-retry", "Retry", None, w::Kind::Default).on_click(a("e-save", "")))));
    let folds = |id: &'static str, label: &'static str, icon: Ico, tip: &'static str, how: &'static str| {
        let b = if d.narrow == 0 { w::small_button(id, label, Some(if how == "close" { IconName::Minus } else { IconName::Maximize }), w::Kind::Ghost).tooltip(tip) } else { w::ico_button(id, icon, tip) };
        b.on_click(a("e-fold-all", how))
    };
    let mut l = vec![w::MenuRow::title(untitled.clone()), { let t = w::MenuRow::item("e-tidy", "Tidy the layout").icon(IconName::LayoutDashboard); if d.dry { t.unavailable(HELD) } else { t } }, w::MenuRow::item("cv-fit", "Fit to screen").icon(IconName::Maximize),
        w::MenuRow::item("e-settings", "Settings").icon(IconName::Settings), w::MenuRow::item("dry", "Dry run").icon(IconName::Route)];
    l.extend([w::MenuRow::item("e-export", "Export").icon(IconName::Download).sep(), w::MenuRow::item("e-copy", "Duplicate").icon(IconName::Copy), w::MenuRow::item("e-delete-factory", "Delete").icon(IconName::Trash).danger()]);
    let m = opener("ed-more-menu", l, true, |id, _, cx| match id.as_str() { "dry" => fact("e-tab", "dry", "", cx), "cv-fit" => fact("cv-fit", "e", "", cx), id => fact(id, "", "", cx) }, window, cx);
    let go = m.go;
    let runs = match d.runs { Some(n) => n.to_string(), None => String::new() };
    let pages = w::seg_tabs("ed-pages", vec![w::SegTab { label: "Editor".into(), ..Default::default() }, w::SegTab { label: "Runs".into(), count: runs.into(), ..Default::default() }], 0, |i, _, cx| if i == 1 { fact("e-runs", "", "", cx) });
    let pill = w::issues_pill("ed-issues", d.bad, d.warn, w::Show::Live, Some(w::act(|_, cx| fact("e-tab", "issues", "toggle", cx))));
    w::page_bar().bg(T::bg1())
        .child(w::crumbs("ed-crumbs", Some(Ico::Factory), vec![w::crumb("Factories", |_, cx| fact("e-back", "", "", cx)), w::crumb_here(untitled)]))
        .when(d.ready, |x| x.child(w::tip(div().id("ed-pages-tip"), "This factory's runs").flex_none().child(pages)))
        .children(state).child(w::bar_space())
        .when(d.ready, |x| x
            .when(d.depts, |x| x.child(div().flex().flex_none().gap(T::S_05).child(folds("ed-open-all", "Open all", Ico::Maximize, "Open every department", "open")).child(folds("ed-close-all", "Close all", Ico::Minimize, "Close every department", "close"))))
            .children(pill)
            .child(div().flex().flex_none().items_center().gap(T::S_05)
                .child(if d.dry { w::disabled(w::ico_button("ed-undo", Ico::Undo, HELD), true) } else { w::disabled(w::ico_button("ed-undo", Ico::Undo, "Undo (Ctrl+Z)"), !d.can_undo).on_click(a("e-undo", "")) })
                .child(if d.dry { w::disabled(w::ico_button("ed-redo", Ico::Redo, HELD), true) } else { w::disabled(w::ico_button("ed-redo", Ico::Redo, "Redo (Ctrl+Shift+Z)"), !d.can_redo).on_click(a("e-redo", "")) })
                .child(div().relative().child(w::icon_button("ed-more-menu", IconName::Ellipsis, "More: Tidy, Fit, Settings, Dry run, Export, Duplicate, Delete").on_click(move |e, _, cx| go(e.is_keyboard(), cx))).child(m.at.measure())))
            .child(w::disabled(w::small_button("ed-save", "Save", None, w::Kind::Default).tooltip("Save now (Ctrl+S)"), d.save == "saving").on_click(a("e-save", "")))
            .child({
                let b = if d.narrow >= 3 { w::small_button("ed-start", "Start", Some(IconName::Play), w::Kind::Primary) } else { w::small_button("ed-start", "Start a factory", Some(IconName::Play), w::Kind::Primary) };
                w::disabled(b.tooltip(if d.draft { "Fix the problems first" } else { "Start a factory" }), d.draft).on_click(a("e-start", ""))
            }))
        .into_any_element()
}

/// The lines under the bar: the server's reason for a refused save, and why a change was not made.
pub(super) fn notes_view(d: &Notes, _: &mut Fields, _: &mut Window, _: &mut Context<Fields>) -> AnyElement {
    div().w_full().flex().flex_col().gap(T::S_2).pt(T::S_2).px(T::S_3)
        .when(!d.why.is_empty(), |x| x.child(w::notice("ed-why", w::Tone::Bad, d.why.clone()).icon(Ico::AlertCircle)))
        .when(!d.refused.is_empty(), |x| x.child(w::notice("ed-refused", w::Tone::Warn, d.refused.clone()).close(|_, cx| fact("e-refused-x", "", "", cx))))
        .into_any_element()
}

// ─── What More and Start do ───

/// Once the server has everything: what it copies, gives out or starts is what it has. Else why not.
fn settled(not: &'static str, cx: &mut App, then: impl FnOnce(String, &mut App) + 'static) {
    let id = with(cx, |e| e.id.clone());
    save_now(cx, move |saved, cx| {
        if saved { then(id, cx); return; }
        let why = with(cx, |e| if e.conflict() { "this factory was changed elsewhere, reload it first".into() } else if e.why.is_empty() { "the last changes are not saved".to_string() } else { e.why.clone() });
        flash_bad(&format!("{not}: {why}"), cx);
    });
}

pub(super) fn start(cx: &mut App) {
    if with(cx, |e| e.draft()) { return; }
    settled("Not started", cx, |id, cx| if with(cx, |e| !e.draft()) { fact("start-one", &id, "", cx) } else { flash_bad("Fix the problems first", cx) });
}

/// "Ship it!" is "ship-it-.factory.json", as the web names it.
fn export_name(name: &str) -> String {
    let mut o = String::new();
    for c in (if name.is_empty() { "factory" } else { name }).chars() { if c.is_ascii_alphanumeric() || c == '-' { o.push(c.to_ascii_lowercase()); } else if !o.ends_with('\u{1}') { o.push('\u{1}'); } }
    format!("{}.factory.json", o.replace('\u{1}', "-"))
}

pub(super) fn export(cx: &mut App) {
    settled("Not exported", cx, |id, cx| {
        let file = export_name(&with(cx, |e| s(&e.f, "name")));
        get(cx, format!("/api/factories/export?id={}", enc(&id)), move |r, cx| {
            if !b(&r, "ok") { flash_bad(&format!("Could not export it: {}", said(&r, "the server gave no reason")), cx); return; }
            let text = serde_json::to_string_pretty(&r["data"]).unwrap_or_default();
            crundi_shell::run(cx, move || {
                let to = crundi_core::driver::take_pick().or_else(|| rfd::FileDialog::new().set_title(format!("Save {file}")).set_file_name(&file).save_file());
                to.map(|p| std::fs::write(&p, text).map(|_| p.display().to_string()).map_err(|e| e.to_string()))
            }, |r, cx| match r { Some(Ok(p)) => crate::util::toast(cx, &format!("Saved {p}"), w::Toast::Success), Some(Err(e)) => flash_bad(&format!("Could not export it: {e}"), cx), None => {} });
        });
    });
}

pub(super) fn duplicate(cx: &mut App) {
    settled("Not copied", cx, |id, cx| post(cx, "/api/factories", json!({ "action": "duplicate", "id": id }), |r, cx| {
        if !b(&r, "ok") { flash_bad(&format!("Could not copy it: {}", said(&r, "the server gave no reason")), cx); return; }
        let name = s(&r["factory"], "name");
        flash(&format!("Copied as \u{201c}{}\u{201d}. It is in the Factories list.", if name.is_empty() { "a copy" } else { &name }), cx);
    }));
}

pub(super) fn delete_factory(cx: &mut App) {
    let (id, gn, name) = with(cx, |e| (e.id.clone(), e.gn, s(&e.f, "name")));
    let title = format!("Delete \u{201c}{}\u{201d}?", if name.is_empty() { "Untitled factory" } else { &name });
    confirm(title, "Runs that already started keep their own copy", "Delete", true, cx, move |cx| post(cx, "/api/factories", json!({ "action": "delete", "id": id }), move |r, cx| {
        if !b(&r, "ok") { flash_bad(&format!("Could not delete it: {}", said(&r, "the server gave no reason")), cx); return; }
        // (What was typed since goes with it.)
        if with(cx, |e| { if e.gn == gn { e.let_go(); } e.gn == gn }) { crate::factories::close_sub(cx); }
    }));
}

#[cfg(test)]
mod tests {
    use super::export_name;
    #[test]
    fn a_file_is_named_as_the_web_names_it() {
        assert_eq!((export_name("Ship it!  Now"), export_name(""), export_name("a--b")), ("ship-it-now.factory.json".into(), "factory.factory.json".into(), "a--b.factory.json".into()));
    }
}
