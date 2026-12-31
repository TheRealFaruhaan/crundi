//! What goes on in the repository, over its changes (G10, G15; the web's
//! `drawBands`): git at work, with how far it is and Cancel; a merge or a
//! rebase that waits, with its ways on; what failed, with git's own words and
//! what can be done about it. An operation is the store's, not a screen's: it
//! goes on, and is said here again, whichever screen it was started from.

use super::{asks::{self, Failure}, diff::view::danger_ghost, sizes as S, store::{GitStore, Kind, News, Op}};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::rc::Rc;

/// At most so many failures at once, the newest.
const MOST: usize = 3;
/// What only told how the repository stood: gone once that changed.
const OF_STATE: [&str; 7] = ["markers", "unresolved", "empty", "in-progress", "nothing-in-progress", "no-upstream", "no-remote"];

struct Failed { id: u64, f: Failure, words: bool }

/// `Act`: abort or skip.
pub enum Say { Act(&'static str), Continue }

pub struct Bands {
    store: Entity<GitStore>,
    repo: String,
    fails: Vec<Failed>,
    last: u64,
    width: Pixels,
    /// How each repository stood: what is under way, what is in conflict, what it follows.
    stood: Vec<(String, String)>,
    _sub: Subscription,
}
impl EventEmitter<Say> for Bands {}

impl Bands {
    pub fn new(store: Entity<GitStore>, repo: &str, cx: &mut Context<Self>) -> Self {
        let sub = cx.subscribe(&store, |b: &mut Bands, _, n: &News, cx| b.heard(n, cx));
        let mut b = Bands { store, repo: repo.into(), fails: vec![], last: 0, width: px(0.), stood: vec![], _sub: sub };
        b.stands(cx);
        b
    }
    pub fn set(&mut self, repo: &str, width: Pixels, cx: &mut Context<Self>) {
        if self.repo == repo && self.width == width { return; }
        self.repo = repo.into();
        self.width = width;
        cx.notify();
    }
    /// One band for one thing: the same words of the same repository are said once, the newest.
    pub fn fail(&mut self, f: Failure, cx: &mut Context<Self>) {
        self.last += 1;
        self.fails.retain(|x| x.f.repo != f.repo || x.f.fail.error != f.fail.error);
        self.fails.push(Failed { id: self.last, f, words: false });
        if self.fails.len() > MOST { self.fails.remove(0); }
        cx.notify();
    }
    /// What this screen has nothing to say of but its own reads is quiet: a failure goes with the next act of its
    /// repository, when what it told of is over, or when the server is there again.
    fn heard(&mut self, n: &News, cx: &mut Context<Self>) {
        let count = self.fails.len();
        match n.kind {
            Kind::Began => self.fails.retain(|x| x.f.repo != n.repo),
            Kind::Repos => {
                let moved = self.stands(cx);
                let on = self.store.read(cx).error.is_none() && self.store.read(cx).stale.is_none();
                self.fails.retain(|x| !(moved.contains(&x.f.repo) && OF_STATE.contains(&&*x.f.fail.code)) && !(on && x.f.fail.code == "offline"));
                cx.notify();
            }
            Kind::Changes | Kind::Ops if n.repo == self.repo => cx.notify(),
            _ => {}
        }
        if self.fails.len() != count { cx.notify(); }
    }
    /// How the repositories stand now; which ones stood otherwise.
    fn stands(&mut self, cx: &App) -> Vec<String> {
        let now: Vec<(String, String)> = self.store.read(cx).list.iter().flat_map(|l| &l.repos).map(|r| (r.repo.clone(), format!("{:?} {} {:?}", r.doing, r.counts.conflicted, r.upstream))).collect();
        let moved = now.iter().filter(|x| self.stood.iter().any(|y| y.0 == x.0 && y.1 != x.1)).map(|x| x.0.clone()).collect();
        self.stood = now;
        moved
    }
    fn drop_one(&mut self, id: u64, cx: &mut Context<Self>) -> Option<Failure> {
        let i = self.fails.iter().position(|f| f.id == id)?;
        cx.notify();
        Some(self.fails.remove(i).f)
    }

    fn running(&self, o: &Op, narrow: bool) -> AnyElement {
        let sub = match (o.pct, o.line.is_empty()) { (Some(p), true) => format!("{p}%"), (Some(p), false) => format!("{p}%, {}", o.line), _ => o.line.clone() };
        let (store, id) = (self.store.clone(), o.id.clone());
        w::foot_band("git-band-run", Ico::Refresh, if o.title.is_empty() { "Working".to_string() } else { o.title.clone() }).words(sub).busy(true).narrow(narrow)
            .map(|b| match o.pct { Some(p) => b.at(p as f32 / 100.), None => b })
            .map(|b| if !o.can_cancel { b } else { b.action(w::small_button("git-cancel", "Cancel", None, w::Kind::Ghost).on_click(move |_, _, cx| {
                GitStore::cancel(&store, &id, cx, |r, cx| if let Err(f) = r { crate::toast(cx, if f.error.is_empty() { "It cannot be stopped now".into() } else { f.error }, w::Toast::Error) })
            })) }).into_any_element()
    }

    fn doing(&self, narrow: bool, cx: &mut Context<Self>) -> Option<AnyElement> {
        let s = self.store.read(cx);
        let r = s.repo(&self.repo)?;
        let d = r.doing.as_ref()?;
        let cf = s.conflicts(&self.repo);
        let left = cf.map_or(r.counts.conflicted as usize, |c| c.files.len());
        if d.kind == "conflicts" {
            let title = match left { 0 => "Every conflict is resolved".into(), 1 => "1 file is in conflict".into(), n => format!("{n} files are in conflict") };
            return Some(w::foot_band("git-band-doing", Ico::AlertTriangle, title).tone("warn").narrow(narrow).words(if left > 0 { "Choose what to keep in each, then commit" } else { "Commit when ready" }).into_any_element());
        }
        let icon = match &*d.kind { "merge" => Ico::GitMerge, "rebase" => Ico::GitRebase, "cherry-pick" => Ico::GitCherryPick, _ => Ico::Undo };
        let title = format!("{}{}", if d.label.is_empty() { format!("A {} is under way", d.kind) } else { d.label.clone() }, if d.of > 0 { format!(", {} of {}", d.step.max(1), d.of) } else { String::new() });
        let sub = match left { 0 => w::words("Every conflict is resolved"), n => w::mono(n.to_string()).text(if n == 1 { " file still conflicts" } else { " files still conflict" }) };
        let off = left > 0 || cf.is_some_and(|c| c.can_continue == Some(false));
        let skip = d.can_skip;
        if s.collab {
            // Hers to ask for, not to do: the owner continues or aborts (the web's doingBandHtml).
            return Some(w::foot_band("git-band-doing", icon, title).tone("warn").narrow(narrow).words(sub)
                .action(div().text_size(T::TX_META).text_color(T::t2()).whitespace_nowrap().child("Ask the owner to finish it")).into_any_element());
        }
        let go = w::disabled(w::small_button("git-continue", "Continue", None, w::Kind::Primary), off).on_click(cx.listener(|_, _, _, cx| cx.emit(Say::Continue)));
        Some(w::foot_band("git-band-doing", icon, title).tone("warn").narrow(narrow).words(sub)
            .action(danger_ghost("git-abort", "Abort…", None).on_click(cx.listener(|_, _, _, cx| cx.emit(Say::Act("abort")))))
            .map(|b| if skip { b.action(w::small_button("git-skip", "Skip this commit…", None, w::Kind::Ghost).on_click(cx.listener(|_, _, _, cx| cx.emit(Say::Act("skip"))))) } else { b })
            .action(if left > 0 { go.tooltip("Every conflicted file needs a choice first") } else { go }).into_any_element())
    }

    fn failed(&self, x: &Failed, narrow: bool, cx: &mut Context<Self>) -> AnyElement {
        let s = self.store.read(cx);
        let act = asks::act_words(x.f.act);
        let many = s.list.as_ref().is_some_and(|l| l.repos.len() > 1);
        let name = s.repo(&x.f.repo).map(|r| r.name.clone()).filter(|n| !n.is_empty()).unwrap_or_else(|| if x.f.repo.is_empty() { s.project.clone() } else { x.f.repo.clone() });
        let sub = match (act.is_empty(), many) { (_, false) => act.to_string(), (true, _) => format!("In {name}"), _ => format!("{act}, in {name}") };
        let id = x.id;
        let key = |k: &str| SharedString::from(format!("git-fail-{k}-{id}"));
        let mut b = w::foot_band(key("band"), Ico::AlertCircle, x.f.fail.error.clone()).tone("bad").narrow(narrow).words(sub);
        for (i, way) in x.f.ways.iter().enumerate() {
            let go = way.go.clone();
            b = b.action(w::small_button(key(&format!("way{i}")), way.label.clone(), None, w::Kind::Default).when(way.danger, |b| b.text_color(T::bad()))
                .on_click(cx.listener(move |b, _, _, cx| { b.drop_one(id, cx); let go = go.clone(); cx.defer(move |cx| go(cx)); })));
        }
        let detail = !x.f.fail.detail.is_empty();
        if detail { b = b.action(w::small_button(key("words"), if x.words { "Hide details" } else { "Details" }, None, w::Kind::Ghost).on_click(cx.listener(move |b, _, _, cx| { if let Some(f) = b.fails.iter_mut().find(|f| f.id == id) { f.words = !f.words; } cx.notify(); }))); }
        let b = b.action(w::row_icon_button(key("x"), IconName::X, "Dismiss").on_click(cx.listener(move |b, _, _, cx| { b.drop_one(id, cx); })));
        // The files it names (`overlap`'s: their staged and unstaged changes on the same lines), as a question lists them.
        let rows = asks::file_rows(&x.f.fail.answer["files"]);
        // (Git's own words, all of them, to be scrolled when they are many.)
        div().w_full().flex().flex_col().child(b)
            .when(!rows.is_empty(), |d| d.child(div().id(key("files")).w_full().py(T::S_2).pr(T::S_4).pl(if narrow { T::S_3 } else { S::WORDS_PL }).border_b_1().border_color(T::line()).child(w::lose_list(&rows, 0))))
            .when(detail && x.words, |d| d.child(div().id(key("text")).w_full().max_h(S::WORDS_MAX).overflow_y_scroll().py(T::S_3).pr(T::S_4).pl(if narrow { T::S_3 } else { S::WORDS_PL }).border_b_1().border_color(T::line())
            .text_size(T::TX_META).font_family(T::MONO_DS).text_color(T::t2()).child(x.f.fail.detail.clone()))).into_any_element()
    }

    pub fn props(&self, cx: &App) -> Value {
        let s = self.store.read(cx);
        json!({ "run": s.running(&self.repo).map(|o| json!({ "act": o.act, "title": o.title, "pct": o.pct, "line": o.line, "cancel": o.can_cancel })), "doing": s.repo(&self.repo).and_then(|r| r.doing.as_ref().map(|d| (r, d))).map(|(r, d)| {
                // What the band's Continue says: the files still in conflict, and whether it is on.
                let cf = s.conflicts(&self.repo);
                let left = cf.map_or(r.counts.conflicted as usize, |c| c.files.len());
                json!({ "kind": d.kind, "label": d.label, "left": left, "go": left == 0 && !cf.is_some_and(|c| c.can_continue == Some(false)) })
            }),
            "stale": s.stale.as_ref().map(|f| f.error.clone()), "fails": self.fails.iter().map(|x| json!({ "error": x.f.fail.error, "act": x.f.act, "repo": x.f.repo, "code": x.f.fail.code, "ways": x.f.ways.iter().map(|w| w.label.clone()).collect::<Vec<_>>(), "words": x.words, "detail": x.f.fail.detail, "files": asks::file_rows(&x.f.fail.answer["files"]).iter().map(|l| l.name.to_string()).collect::<Vec<_>>() })).collect::<Vec<_>>() })
    }
    /// For the driver: a failure's way on, by its words.
    pub fn press(&mut self, label: &str, cx: &mut Context<Self>) {
        let Some((id, go)) = self.fails.iter().rev().find_map(|x| x.f.ways.iter().find(|w| w.label.starts_with(label)).map(|w| (x.id, w.go.clone()))) else { return };
        self.drop_one(id, cx);
        cx.defer(move |cx| go(cx));
    }
}

impl Render for Bands {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("git-bands");
        let narrow = w::foot_band::band_narrow(self.width);
        let s = self.store.read(cx);
        let (stale, run) = (s.stale.clone(), s.running(&self.repo).cloned());
        let store = self.store.clone();
        let retry: w::part::Act = Rc::new(move |_, cx| GitStore::run(&store, cx, |s| s.refresh(true)));
        div().w_full().flex().flex_col()
            .when_some(stale, |d, f| d.child(div().px(T::S_3).py(T::S_2).child(w::failed("git-stale", format!("Could not refresh the repository: {}", if f.error.is_empty() { "Git could not do it" } else { &f.error }), Some(retry)))))
            .children(match &run { Some(o) => Some(self.running(o, narrow)), None => self.doing(narrow, cx) })
            .children(self.fails.iter().map(|x| self.failed(x, narrow, cx)).collect::<Vec<_>>())
    }
}
