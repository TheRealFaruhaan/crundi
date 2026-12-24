//! A diff in a window of its own ("Open in a window"; the web's
//! `diffWindow`): several at once, each read again when its repository moves,
//! gone with the window or its project. The window is `wins::open_view`'s,
//! which moves, sizes and keeps it.

use super::{acts::Has, asks::{self, At}, diff::{model::Of, pane::{DiffPane, Form, Target, Wants}}, graph::Says, seen, store::{GitStore, Kind, News}};
use crundi_theme::IconName;
use gpui::*;
use std::rc::Rc;

pub struct DiffWindow { pane: Entity<DiffPane>, title: String, _subs: Vec<Subscription> }

/// The windows there are, for what one title already stands for.
#[derive(Default)]
struct Open(Vec<(String, Target, WeakEntity<DiffWindow>)>);
impl Global for Open {}

/// What a window of this diff is called: its file; where there are two of a name, its whole path.
fn title(t: &Target, taken: impl Fn(&str) -> bool) -> String {
    let of = match &t.of { Of::Work => String::new(), Of::Index => ", staged".into(), Of::Commit { hash: h, .. } | Of::Stash(h) => format!(" at {}", h.chars().take(7).collect::<String>()), o => format!(", {}", o.wire()) };
    let file = t.file.trim_end_matches('/');
    let short = format!("{}{of}", file.rsplit('/').next().unwrap_or(file));
    if !taken(&short) { return short; }
    let whole = format!("{file}{of}");
    if t.repo.is_empty() || !taken(&whole) { whole } else { format!("{}/{whole}", t.repo) }
}

pub fn diff(store: &Entity<GitStore>, t: Target, cx: &mut App) {
    let project = store.read(cx).project.clone();
    let list: Vec<(String, Target)> = {
        let l = &mut cx.default_global::<Open>().0;
        l.retain(|x| x.2.upgrade().is_some());
        l.iter().map(|x| (x.0.clone(), x.1.clone())).collect()
    };
    // The same one again comes to the front.
    let same = |a: &Target, b: &Target| (&a.repo, &a.file, &a.of) == (&b.repo, &b.file, &b.of);
    let title = list.iter().find(|x| same(&x.1, &t)).map(|x| x.0.clone()).unwrap_or_else(|| title(&t, |n| list.iter().any(|x| x.0 == n) || crate::wins::view_open(&project, n, cx).is_some()));
    let store = store.clone();
    crate::with_window(cx, move |window, cx| {
        if crate::wins::view_open(&project, &title, cx).is_some() { crate::wins::open_view(&project, &title, IconName::GitCompare, cx.new(|_| gpui::Empty), cx); return; }
        let v = cx.new(|cx: &mut Context<DiffWindow>| {
            let (me, store2, repo) = (cx.weak_entity(), store.clone(), t.repo.clone());
            let shows = Rc::new(move |_: &App| me.upgrade().is_some());
            // (What fails is said in a question of its own: no bands here. Another screen of Git is the tab's to open.)
            let at = At { store: store2, repo, place: Default::default(), under: None, pass: Rc::new(pass), failed: None, shows };
            let pane = cx.new(|cx| DiffPane::new(at.clone(), t.clone(), Form { window: true, ..Default::default() }, Has { open_file: true, show_in_files: true, pick: false }, cx));
            let subs = vec![
                cx.subscribe_in(&pane, window, move |_, _, e: &Wants, window, cx| if let Wants::Do(d) = e { let (at, d) = (at.clone(), d.clone()); window.defer(cx, move |window, cx| asks::go(d, &at, window, cx)); }),
                cx.subscribe(&store, |v: &mut DiffWindow, _, n: &News, cx| if n.kind == Kind::Moved { v.pane.update(cx, |p, cx| if p.target.repo == n.repo { p.moved(cx) }) }),
            ];
            DiffWindow { pane, title: title.clone(), _subs: subs }
        });
        cx.default_global::<Open>().0.push((title.clone(), t.clone(), v.downgrade()));
        let (me, p2) = (v.downgrade(), project.clone());
        seen::join(&store, move |cx| { me.upgrade()?; let on = crundi_shell::project(cx) == p2; Some((on, crate::window_active(cx))) }, cx);
        crate::wins::open_view(&project, &title, IconName::GitCompare, v, cx);
    });
}
/// What a diff's acts leave to the rest of Git: its tab does it.
fn pass(e: Says, window: &mut Window, cx: &mut App) {
    if let Some(g) = super::current(cx) { let r = g.read(cx).repo.clone(); let at = g.update(cx, |g, cx| g.at(&r, cx)); (at.pass)(e, window, cx); }
}

impl Render for DiffWindow {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("git-diff-window");
        div().size_full().child(AnyView::from(self.pane.clone()).cached(StyleRefinement::default().size_full()))
    }
}

/// The diffs in windows, for the driver.
pub fn props(cx: &App) -> Vec<serde_json::Value> {
    cx.try_global::<Open>().map(|o| o.0.iter().filter_map(|x| x.2.upgrade()).map(|v| { let v = v.read(cx); serde_json::json!({ "title": v.title, "diff": v.pane.read(cx).props(cx) }) }).collect()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn what_a_window_is_called() {
        let t = |file: &str, of: Of| Target { repo: "lib".into(), file: file.into(), from: String::new(), status: String::new(), of };
        assert_eq!(title(&t("src/a.js", Of::Work), |_| false), "a.js");
        assert_eq!(title(&t("src/a.js", Of::Index), |_| false), "a.js, staged");
        assert_eq!(title(&t("src/a.js", Of::Commit { hash: "1234567890".into(), parent: None }), |_| false), "a.js at 1234567");
        assert_eq!(title(&t("src/a.js", Of::Work), |n| n == "a.js"), "src/a.js");
        assert_eq!(title(&t("src/a.js", Of::Work), |n| !n.starts_with("lib")), "lib/src/a.js");
    }
}
