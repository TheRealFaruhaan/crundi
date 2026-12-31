//! A file's diff with its head (G5; the web's `DiffPane`): reads it, keeps it
//! as it is while the file moves, and says what is wanted of the rest of Git.
//!
//! - One read at a time counts: an answer of an earlier one is dropped.
//! - A quiet read (the repository moved) draws nothing when the lines are the
//!   same, and never takes away lines that are chosen.
//! - The head folds by its own width: its tools into "…" first, Stage and
//!   Discard last.

use super::{
    legacy,
    model::{query, DiffFile, Of, Refused},
    rows::Layout,
    select::{self, Act},
    view::{danger_ghost, DiffView, Says},
};
use crate::git::{
    acts::{Do, File, Has, Now, What},
    asks::{self, At},
    branches, graph::failed, keep, sizes as S, spot, Spot,
    store::{Answer, Fail, GitStore},
};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};

/// Which diff: a file, and what it is of.
#[derive(Clone, Debug, PartialEq)]
pub struct Target { pub repo: String, pub file: String, pub from: String, pub status: String, pub of: Of }
impl Target {
    pub fn of(repo: &str, f: &File) -> Target { Target { repo: repo.into(), file: f.file.clone(), from: f.from.clone(), status: f.status.clone(), of: if f.staged { Of::Index } else { Of::Work } } }
    pub fn staged(&self) -> bool { self.of == Of::Index }
    /// A commit's, a comparison's: nothing of it is staged or thrown away.
    pub fn fixed(&self) -> bool { !matches!(self.of, Of::Work | Of::Index) }
    pub fn as_file(&self) -> File { File { file: self.file.clone(), from: self.from.clone(), status: self.status.clone(), staged: self.staged() } }
    fn name(&self) -> &str { self.file.trim_end_matches('/').rsplit('/').next().unwrap_or(&self.file) }
    fn place(&self) -> String { if self.from.is_empty() { self.file.trim_end_matches('/').rsplit_once('/').map(|p| p.0.to_string()).unwrap_or_default() } else { format!("was {}", self.from) } }
}

/// What it leaves to whoever has it.
#[derive(Clone, Debug, PartialEq)]
pub enum Wants { Do(Do), Back, Full, Window }

/// Where it stands.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Form {
    /// Under a bar with a way back.
    pub narrow: bool,
    /// One column of numbers and broken lines, however wide it is.
    pub compact: bool,
    /// In a window of its own: its title names the file.
    pub window: bool,
    /// Full screen: Some(is it).
    pub full: Option<bool>,
    /// In a comparison or a file's history: no way to another one.
    pub tool: bool,
}

pub struct DiffPane {
    store: Entity<GitStore>,
    pub target: Target,
    form: Form,
    has: Has,
    at: At,
    view: Option<Entity<DiffView>>,
    error: Option<Fail>,
    load: u64,
    whole: bool,
    /// All of a diff that was cut.
    full_text: bool,
    width: Pixels,
    more: Spot,
    pub focus: FocusHandle,
    subs: Vec<Subscription>,
    _keep: Subscription,
}
impl EventEmitter<Wants> for DiffPane {}
impl Focusable for DiffPane { fn focus_handle(&self, _: &App) -> FocusHandle { self.focus.clone() } }

impl DiffPane {
    pub fn new(at: At, target: Target, form: Form, has: Has, cx: &mut Context<Self>) -> Self {
        let kept = keep::entity(cx);
        let whole = kept.read(cx).whole;
        let mut p = DiffPane {
            store: at.store.clone(), target, form, has, at, view: None, error: None, load: 0, whole, full_text: false, width: px(0.), more: Default::default(), focus: branches::stop(cx), subs: vec![],
            _keep: cx.observe(&kept, |p: &mut DiffPane, k, cx| { let w = k.read(cx).whole; if w != p.whole { p.whole = w; p.read(false, cx); } cx.notify(); }),
        };
        p.read(false, cx);
        p
    }
    pub fn view(&self) -> Option<&Entity<DiffView>> { self.view.as_ref() }
    pub fn set_form(&mut self, f: Form, cx: &mut Context<Self>) {
        if self.form == f { return; }
        self.form = f;
        if let Some(v) = &self.view { v.update(cx, |v, cx| v.set_compact(f.compact, cx)); }
        cx.notify();
    }
    /// Another file, or the same one from another list.
    pub fn open(&mut self, t: Target, cx: &mut Context<Self>) {
        let same = (&self.target.repo, &self.target.file, &self.target.of) == (&t.repo, &t.file, &t.of);
        let shown = self.target != t;
        self.target = t;
        self.at.repo = self.target.repo.clone();
        if !same { self.full_text = false; self.read(false, cx); } else if shown { cx.notify(); }
    }
    /// The repository moved: read again, with nothing said of it.
    pub fn moved(&mut self, cx: &mut Context<Self>) { if !self.target.fixed() && (self.view.is_some() || self.error.is_some()) { self.read(self.error.is_none(), cx); } }

    pub fn read(&mut self, quiet: bool, cx: &mut Context<Self>) {
        self.load += 1;
        let load = self.load;
        if !quiet { self.view = None; self.subs.clear(); self.error = None; cx.notify(); }
        let (s, me, t, whole, full) = (self.store.clone(), cx.weak_entity(), self.target.clone(), self.whole, self.full_text);
        // (Not inside this one's own update: a store that knows what its server can do answers at once.)
        cx.defer(move |cx| GitStore::known(&s.clone(), cx, move |ok, cx| {
            if !ok { return; }
            let st = s.read(cx);
            let old = !st.has_graph();
            if old && (t.fixed() || !t.repo.is_empty() && st.caps.is_some_and(|c| !c.repos)) {
                let _ = me.update(cx, |p, cx| if p.load == load { p.failed(Fail::older(), cx) });
                return;
            }
            let q = if old { vec![("file", t.file.clone()), ("cached", if t.staged() { "1" } else { "0" }.into())] } else { query(&t.file, Some(&t.from), &t.of, whole, full) };
            let path = st.route("diff", &t.repo, &q);
            GitStore::get(&s, path, cx, move |r: Answer, cx| {
                // Read and laid out off the UI thread: a long file's answer is large.
                let work = cx.background_executor().spawn(async move {
                    let r = r?;
                    let f = if old { legacy::read(&r, &t.file, &t.status, whole) } else { DiffFile::read(&r) };
                    f.map_err(|Refused { code, error, detail }| Fail { code, error, detail, ..Default::default() })
                });
                cx.spawn(async move |cx: &mut AsyncApp| {
                    let r = work.await;
                    let _ = me.update(cx, |p, cx| if p.load == load { match r { Ok(f) => p.took(f, cx), Err(f) => p.failed(f, cx) } });
                }).detach();
            });
        }));
    }
    fn failed(&mut self, f: Fail, cx: &mut Context<Self>) { self.view = None; self.subs.clear(); self.error = Some(f); cx.notify(); }
    fn took(&mut self, f: DiffFile, cx: &mut Context<Self>) {
        self.error = None;
        if let Some(v) = &self.view { return v.update(cx, |v, cx| v.fresh(f, cx)); }
        // (Nothing of a diff is staged or thrown away from here by a collaborator: the web's `actions`.)
        let acts = if self.target.fixed() || self.store.read(cx).collab { &[][..] } else { Act::offered(&self.target.of, self.store.read(cx).older()) };
        let (whole, compact) = (self.whole, self.form.compact);
        let v = cx.new(|cx| DiffView::new(f, acts, whole, compact, cx));
        self.subs = vec![cx.subscribe(&v, |p: &mut DiffPane, _, e: &Says, cx| p.said(e.clone(), cx))];
        self.view = Some(v);
        cx.notify();
    }

    fn said(&mut self, e: Says, cx: &mut Context<Self>) {
        match e {
            Says::Moved => cx.notify(),
            Says::Reload => self.read(false, cx),
            Says::All => { self.full_text = true; self.read(false, cx) }
            Says::Do { act, picks, .. } => {
                let Some(v) = self.view.clone() else { return };
                v.update(cx, |v, cx| v.set_busy(true, cx));
                let f = v.read(cx).file().clone();
                let (me, v) = (cx.weak_entity(), v.downgrade());
                let done = move |ok: bool, cx: &mut App| {
                    let _ = v.update(cx, |v, cx| { v.set_busy(false, cx); if ok { v.choose_none(cx); } });
                    // (Its lines moved on the server; the store tells of it too, in its own time.)
                    if ok { let _ = me.update(cx, |p, cx| p.read(true, cx)); }
                };
                if f.older {
                    let Some(patch) = legacy::patch_for(&f, &picks) else { return done(false, cx) };
                    return GitStore::stage_patch(&self.store, patch, cx, move |r, cx| {
                        done(r.is_ok(), cx);
                        match r { Ok(_) => crate::toast(cx, "Staged".into(), w::Toast::Success), Err(e) if e.code == "signed-out" => {} Err(e) => crate::toast(cx, if e.detail.is_empty() { e.error } else { e.detail }, w::Toast::Error) }
                    });
                }
                let at = self.at.clone();
                let done = std::rc::Rc::new(done);
                let asked = select::request(&f, &self.target.of, act, &picks);
                cx.defer(move |cx| {
                    let d = done.clone();
                    // A question it asks first may be left alone: then nobody is told, and its buttons are to work again.
                    asks::run_then(&at, "lines", asked, Some(std::rc::Rc::new(move |r, cx| d(r.is_ok(), cx))), cx);
                    if act == Act::Discard { done(false, cx); }
                });
            }
        }
    }

    fn do_file(&self, d: Do, cx: &mut Context<Self>) { cx.emit(Wants::Do(d)) }
    pub fn set_whole(&mut self, on: bool, cx: &mut Context<Self>) { cx.defer(move |cx| keep::set_whole(on, cx)); }

    /// "…": what does not fit in the head, in a file's order and words (4.3).
    /// For the driver: its "…" menu, as a press on it opens it.
    pub fn open_menu(&self, cx: &mut Context<Self>) { self.menu(self.more.get(), false, cx) }
    fn menu(&self, place: Bounds<Pixels>, keyboard: bool, cx: &mut Context<Self>) {
        let (t, whole) = (self.target.clone(), self.whole);
        let n = Now::of(self.store.read(cx), &t.repo);
        let one = vec![t.file.clone()];
        let graph = n.off(What::Graph);
        const NEW: &str = "Git has no history for a new file yet";
        let (fresh, gone) = (t.status == "untracked", t.status == "deleted");
        let mut rows: Vec<w::MenuRow> = vec![w::MenuRow::title(t.name().to_string())];
        let mut group = |l: Vec<Option<w::MenuRow>>| { let first = rows.len() == 1; for (i, r) in l.into_iter().flatten().enumerate() { rows.push(if i == 0 && !first { r.sep() } else { r }); } };
        let it = |id: &str, icon: IconName, l: &str| w::MenuRow::item(id, l.to_string()).icon(icon);
        let why = |r: w::MenuRow, off: Option<String>| match off { Some(o) => r.unavailable(o), None => r };
        group(vec![
            Some(it("whole", IconName::FileText, if whole { "Show the changed parts" } else { "Show the whole file" })),
            (self.has.open_file && !t.fixed() && !gone).then(|| it("open", IconName::File, "Open the file")),
            (self.has.show_in_files && !t.fixed()).then(|| it("files", IconName::Folder, "Show in Files")),
        ]);
        if !t.fixed() { group(vec![Some(if t.staged() { it("unstage", IconName::Minus, "Unstage file") } else { it("stage", IconName::Plus, "Stage file") })]); }
        if !self.form.tool {
            group(vec![
                Some(why(it("history", IconName::RotateCcwClock, "File history"), graph.clone().or(fresh.then(|| NEW.into())))),
                Some(why(it("blame", IconName::User, "Blame"), graph.or(gone.then(|| "The file is deleted".into())).or(fresh.then(|| NEW.into())))),
            ]);
        }
        group(vec![Some(it("copy", IconName::Copy, "Copy the path"))]);
        // Stash this file, of the part it shows (`git-stash-parts`), before Discard….
        if !t.fixed() { group(vec![self.stashable(&n, cx).then(|| why(it("stash", IconName::Archive, "Stash this file"), n.stash_off())), (!t.staged()).then(|| it("discard", IconName::RotateCcw, "Discard…").danger())]); }
        let me = cx.weak_entity();
        let path = if n.repo.dir.is_empty() { t.file.clone() } else { format!("{}/{}", n.repo.dir, t.file) };
        cx.defer(move |cx| w::open_menu(cx, w::Placement::BelowEnd(place), rows, w::MenuOpts { keyboard, ..Default::default() }, move |id, _, cx| {
            let _ = me.update(cx, |p, cx| p.do_file(match id.as_str() {
                "whole" => return p.set_whole(!whole, cx),
                "open" => Do::OpenFile(t.as_file()), "files" => Do::ShowInFiles(t.as_file()), "stage" => Do::Stage(one.clone()), "unstage" => Do::Unstage(one.clone()), "discard" => Do::Discard(one.clone()),
                "stash" => Do::StashPart { staged: t.staged(), files: one.clone() },
                "history" => Do::History(t.file.clone()), "blame" => Do::Blame(t.file.clone()), _ => Do::Copy { text: path.clone(), said: "Copied the path" },
            }, cx));
        }));
    }
    /// "Stash this file" is offered (`git-stash-parts`): a file's own part, not a commit's or a stash's,
    /// not a conflicted file, not a submodule's own changes.
    fn stashable(&self, n: &Now, cx: &App) -> bool {
        let t = &self.target;
        let sub = self.view.as_ref().is_some_and(|v| v.read(cx).file().submodule);
        n.parts && !t.fixed() && t.status != "conflicted" && !(sub && !t.staged())
    }
    fn more(&self, cx: &mut Context<Self>) -> impl IntoElement {
        spot(&self.more, w::icon_button("diff-more", IconName::Ellipsis, "More").on_click(cx.listener(|p, _: &ClickEvent, window, cx| p.menu(p.more.get(), window.last_input_was_keyboard(), cx))))
    }

    fn head(&self, cx: &mut Context<Self>) -> Div {
        let t = &self.target;
        let v = self.view.as_ref().map(|v| v.read(cx));
        let (add, del) = v.map_or((0, 0), |v| (v.file().add, v.file().del));
        let text = v.is_none_or(|v| v.file().has_layout());
        let place = v.filter(|_| text).and_then(|v| v.place());
        let roomy = v.is_some_and(|v| v.wide());
        let split = v.is_some_and(|v| v.props()["layout"] == "split");
        let step = |id: &'static str, icon: IconName, tip: &'static str, on: bool, cx: &mut Context<Self>| w::row_icon_button(id, icon, tip).on_click(cx.listener(move |p, _, _, cx| if let Some(v) = p.view.clone() { v.update(cx, |v, cx| v.step(on, cx)) }));
        let nav = place.map(|(a, n)| div().flex().flex_none().items_center().gap(T::S_1)
            .child(step("diff-prev", IconName::ChevronUp, "Previous change", false, cx))
            .child(div().text_size(T::TX_META).font_family(T::MONO_DS).text_color(T::t2()).child(format!("{a}/{n}")).child(w::find::mark("change")))
            .child(step("diff-next", IconName::ChevronDown, "Next change", true, cx)));
        if self.form.narrow {
            return div().flex().flex_none().items_center().gap(T::S_2).h(S::TOP).px(T::S_2).border_b_1().border_color(T::line())
                .child(w::icon_button("diff-back", IconName::ArrowLeft, "Back").on_click(cx.listener(|_, _, _, cx| cx.emit(Wants::Back))))
                .child(div().flex_1().min_w_0().flex().flex_col()
                    .child(div().truncate().text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child(t.name().to_string()))
                    .when(!t.place().is_empty(), |d| d.child(div().truncate().text_size(T::TX_META).text_color(T::t3()).child(t.place()))))
                .children(nav).child(self.more(cx));
        }
        let wd = self.width;
        let (folded, words) = (wd <= S::HEAD_FOLD, wd > S::HEAD_WORDS);
        let n = Now::of(self.store.read(cx), &t.repo);
        let history = !self.form.tool && !t.fixed() && !self.form.window && !n.older;
        let (fresh, gone) = (t.status == "untracked", t.status == "deleted");
        const NEW: &str = "Git has no history for a new file yet";
        let tool = |id: &'static str, icon: Ico, tip: &str, off: bool, on: bool| { w::disabled(w::ico_toggle(id, icon, tip.to_string(), on), off) };
        let say = |d: Do, cx: &mut Context<Self>| { let me = cx.weak_entity(); move |_: &ClickEvent, _: &mut Window, cx: &mut App| { let _ = me.update(cx, |p, cx| p.do_file(d.clone(), cx)); } };
        let one = vec![t.file.clone()];
        div().flex().flex_none().items_center().gap(T::S_2).h(S::SUB).pl(T::S_4).pr(T::S_2).border_b_1().border_color(T::line()).text_size(T::TX).overflow_hidden()
            .when(!self.form.window, |d| d.child(div().flex_none().max_w(relative(0.5)).truncate().font_weight(T::W_500).text_color(T::t1()).child(t.name().to_string())))
            .when((words || self.form.window) && !t.place().is_empty(), |d| d.child(div().flex_initial().min_w_0().truncate().text_size(T::TX_META).text_color(T::t3()).child(t.place())))
            .child(crate::git::commit_view::plus(add, del))
            .child(div().flex_1().min_w_0())
            .children(nav)
            .when(text && roomy && wd > S::HEAD_SEG, |d| d.child(w::segmented("diff-layout", &["Side by side", "Unified"], if split { 0 } else { 1 }, |i, _, cx| keep::set_layout(if *i == 0 { Layout::Split } else { Layout::Unified }, cx))))
            .when(!folded, |d| d
                .when(text, |d| d.child(tool("diff-whole", Ico::FileText, if self.whole { "Show the changed parts" } else { "Show the whole file" }, false, self.whole).on_click(cx.listener(|p, _, _, cx| { let on = !p.whole; p.set_whole(on, cx) }))))
                .when(history, |d| d
                    .child(tool("diff-history", Ico::History, if fresh { NEW } else { "File history" }, fresh, false).on_click(say(Do::History(t.file.clone()), cx)))
                    .child(tool("diff-blame", Ico::User, if fresh { NEW } else if gone { "The file is deleted" } else { "Blame" }, fresh || gone, false).on_click(say(Do::Blame(t.file.clone()), cx))))
                .when(self.has.open_file && !t.fixed() && !gone, |d| d.child(tool("diff-open", Ico::File, "Open the file", false, false).on_click(say(Do::OpenFile(t.as_file()), cx))))
                .when(self.stashable(&n, cx), |d| { let off = n.stash_off(); let b = tool("diff-stash", Ico::Archive, off.as_deref().unwrap_or("Stash this file"), off.is_some(), false); d.child(b.on_click(say(Do::StashPart { staged: t.staged(), files: one.clone() }, cx))) }))
            .when(!self.form.window, |d| d.child(tool("diff-window", Ico::Window, "Open in a window", false, false).on_click(cx.listener(|_, _, _, cx| cx.emit(Wants::Window)))))
            .when_some(self.form.full, |d, on| d.child(tool("diff-full", if on { Ico::Minimize } else { Ico::Maximize }, if on { "Back beside the list" } else { "Full screen" }, false, on).on_click(cx.listener(|_, _, _, cx| cx.emit(Wants::Full)))))
            .when(folded, |d| d.child(self.more(cx)))
            .when(!t.fixed(), |d| {
                let (label, icon, act) = if t.staged() { ("Unstage file", IconName::Minus, Do::Unstage(one.clone())) } else { ("Stage file", IconName::Plus, Do::Stage(one.clone())) };
                let b = if wd > S::HEAD_STAGE { w::small_button("diff-stage-file", label, Some(icon), w::Kind::Default) } else { w::icon_button("diff-stage-file", icon, label) };
                let b = w::disabled(b, n.busy).on_click(say(act, cx));
                let d = d.child(b);
                if t.staged() { return d; }
                let x = if words { danger_ghost("diff-discard-file", "Discard…", Some(IconName::RotateCcw)) } else { w::icon_button("diff-discard-file", IconName::RotateCcw, "Discard…") };
                d.child(w::disabled(x, n.busy).on_click(say(Do::Discard(one.clone()), cx)))
            })
    }

    pub fn props(&self, cx: &App) -> Value {
        json!({ "file": self.target.file, "of": self.target.of.wire(), "repo": self.target.repo, "error": self.error.as_ref().map(|e| e.error.clone()), "reading": self.view.is_none() && self.error.is_none(), "width": f32::from(self.width), "view": self.view.as_ref().map(|v| v.read(cx).props()) })
    }
}

impl Render for DiffPane {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("git-diff-pane");
        let me = cx.weak_entity();
        let measure = canvas(move |b, _, cx| { let me = me.clone(); cx.defer(move |cx| { let _ = me.update(cx, |p, cx| if p.width != b.size.width { p.width = b.size.width; cx.notify(); }); }); }, |_, _, _, _| {}).absolute().inset_0();
        let body: AnyElement = match (&self.error, &self.view) {
            (Some(f), _) => failed("diff-retry", "the diff", f, cx.listener(|p, _, _, cx| p.read(false, cx))),
            (_, None) => branches::reading("Reading the diff").into_any_element(),
            (_, Some(v)) => AnyView::from(v.clone()).cached(StyleRefinement::default().size_full()).into_any_element(),
        };
        div().id("git-diff-pane").track_focus(&self.focus).relative().size_full().min_w_0().flex().flex_col().child(measure).child(self.head(cx)).children(self.at.under.clone().filter(|_| self.form.narrow)).child(div().flex_1().min_h_0().w_full().flex().flex_col().child(body))
    }
}
