//! The commit box (G4; the web's `CommitBox` and `commitNow`): the message,
//! kept on this device for each repository until it is committed; Amend, which
//! brings the last commit's message in; and why Commit is off, beside it.
//!
//! - During a merge it holds the message git will use, and Continue sends it.
//! - The text goes only when the commit is there: one that a hook refuses, or
//!   that was cancelled, leaves it as it was.

use super::{
    acts::plural,
    asks::{self, At, Held},
    keep, sizes as S,
    store::{Fail, GitStore, Kind, News},
};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::Sizable as _;
use serde_json::{json, Value};
use std::{collections::HashSet, rc::Rc};

pub struct CommitBox {
    at: At,
    input: Entity<w::TextareaState>,
    text: String,
    amend: bool,
    /// The commit whose message was asked for when Amend was ticked: another one meanwhile is refused.
    amends: String,
    /// The message Amend, or the merge, filled in: it goes again while it is as it was.
    filled: Option<String>,
    merge: Option<String>,
    busy: bool,
    /// In the block of one of several repositories.
    pub in_block: bool,
    width: Pixels,
    _subs: Vec<Subscription>,
}

/// What the button is, and why it is off.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct State { pub label: &'static str, pub n: usize, pub off: bool, pub why: &'static str, /** Said in the place of the button, while something is under way. */ pub said: String, pub can_amend: bool }

/// The files staged: a file counts once, one in conflict not at all.
pub fn staged(info: Option<&Value>) -> usize {
    let mut seen = HashSet::new();
    info.and_then(|v| v["files"].as_array()).into_iter().flatten().filter(|f| f["staged"] == true && f["status"] != "conflicted" && seen.insert(f["file"].as_str().unwrap_or(""))).count()
}

pub fn state(s: &GitStore, repo: &str, text: &str, amend: bool, busy: bool) -> State {
    let Some(r) = s.repo(repo) else { return State::default() };
    if let Some(d) = r.doing.as_ref().filter(|d| d.kind != "conflicts") {
        // (A collaborator has no Continue: nothing is said of it.)
        return State { said: if s.collab { String::new() } else if d.kind == "merge" { "Continue commits this".into() } else { format!("Continue goes on with the {}", d.kind) }, ..Default::default() };
    }
    let n = staged(s.info(repo).map(|v| &**v));
    let (runs, empty) = (s.running(repo).is_some(), text.trim().is_empty());
    let why = if busy { "" } else if runs { "Another git operation is running here" } else if amend { "" } else if n == 0 { "Nothing is staged" } else if empty { "Write a message first" } else { "" };
    State { label: match (busy, amend) { (true, true) => "Amending…", (true, _) => "Committing…", (_, true) => "Amend", _ => "Commit" }, n, off: busy || !why.is_empty(), why, said: String::new(), can_amend: !r.head.unborn && !s.older() && !s.collab }
}

impl CommitBox {
    pub fn new(at: At, in_block: bool, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let (project, repo) = (at.store.read(cx).project.clone(), at.repo.clone());
        let text = keep::message(&project, &repo, cx);
        let t = text.clone();
        let input = cx.new(|cx| w::TextareaState::new(window, cx).auto_grow(1, 8).placeholder("Commit message").default_value(t));
        let subs = vec![
            cx.subscribe_in(&input, window, |b: &mut CommitBox, input, e: &w::InputEvent, window, cx| match e {
                w::InputEvent::Change => { let t = input.read(cx).value().to_string(); b.typed(t, cx) }
                w::InputEvent::PressEnter { secondary: true, .. } => b.commit(window, cx),
                w::InputEvent::Focus | w::InputEvent::Blur => cx.notify(),
                _ => {}
            }),
            cx.subscribe_in(&at.store.clone(), window, |b: &mut CommitBox, _, n: &News, window, cx| if n.repo == b.at.repo && matches!(n.kind, Kind::Changes | Kind::Ops) || n.kind == Kind::Repos { b.merging(window, cx); b.last_moved(cx); cx.notify() }),
        ];
        let mut b = CommitBox { at, input, text, amend: false, amends: String::new(), filled: None, merge: None, busy: false, in_block, width: px(0.), _subs: subs };
        b.merging(window, cx);
        b
    }
    fn typed(&mut self, t: String, cx: &mut Context<Self>) {
        if t == self.text { return; }
        self.text = t;
        let (project, repo, t) = (self.at.store.read(cx).project.clone(), self.at.repo.clone(), self.text.clone());
        keep::set_message(&project, &repo, &t, cx);
        cx.notify();
    }
    pub fn text(&self) -> &str { &self.text }
    pub fn set_text(&mut self, t: &str, window: &mut Window, cx: &mut Context<Self>) {
        self.input.update(cx, |i, cx| i.set_value(t.to_string(), window, cx));
        self.typed(t.into(), cx);
    }
    fn state(&self, cx: &App) -> State { state(self.at.store.read(cx), &self.at.repo, &self.text, self.amend, self.busy) }

    /// A merge's own message, while the box is empty; it goes with the merge unless it was changed.
    fn merging(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let doing = self.at.store.read(cx).repo(&self.at.repo).map(|r| r.doing.clone());
        let Some(doing) = doing else { return };
        match doing.filter(|d| d.kind == "merge") {
            Some(d) => if !d.message.is_empty() && self.text.trim().is_empty() && self.merge.as_ref() != Some(&d.message) { self.merge = Some(d.message.clone()); self.set_text(&d.message, window, cx); },
            None => if let Some(m) = self.merge.take() && self.text == m { self.set_text("", window, cx) },
        }
    }

    pub fn set_amend(&mut self, on: bool, window: &mut Window, cx: &mut Context<Self>) {
        if self.amend == on { return; }
        self.amend = on;
        cx.notify();
        if !on {
            if self.filled.take().is_some_and(|f| f == self.text) { self.set_text("", window, cx); }
            self.amends.clear();
            return;
        }
        self.read_last(cx);
    }
    /// The last commit became another one while Amend is ticked and nobody wrote here (a commit just made, whose
    /// reading was still on its way): its message is the one to show. With words of the person's own the old one stays
    /// expected, and the server says that it changed.
    fn last_moved(&mut self, cx: &mut Context<Self>) {
        if !self.amend || self.busy || !self.untouched() { return; }
        let now = self.at.store.read(cx).repo(&self.at.repo).map(|r| r.head.hash.clone()).unwrap_or_default();
        if !now.is_empty() && now != self.amends { self.read_last(cx); }
    }
    fn untouched(&self) -> bool { self.text.trim().is_empty() || self.filled.as_ref() == Some(&self.text) }
    /// The last commit's message, for Amend.
    fn read_last(&mut self, cx: &mut Context<Self>) {
        let s = self.at.store.read(cx);
        self.amends = s.repo(&self.at.repo).map(|r| r.head.hash.clone()).unwrap_or_default();
        if self.amends.is_empty() || !self.untouched() { return; }
        let path = s.route("show", &self.at.repo, &[("hash", self.amends.clone()), ("parts", "1".into())]);
        let (me, of) = (cx.weak_entity(), self.amends.clone());
        GitStore::get(&self.at.store, path, cx, move |r, cx| {
            let Ok(v) = r else { return };
            let c = if v["commit"].is_object() { &v["commit"] } else { &v };
            let (subject, body) = (c["subject"].as_str().unwrap_or(""), c["body"].as_str().unwrap_or("").trim_end());
            if subject.is_empty() { return; }
            let t = if body.is_empty() { subject.to_string() } else { format!("{subject}\n\n{body}") };
            crate::with_window(cx, move |window, cx| { let _ = me.update(cx, |b, cx| if b.amend && b.amends == of && b.untouched() { b.filled = Some(t.clone()); b.set_text(&t, window, cx); }); });
        });
    }

    pub fn commit(&mut self, _: &mut Window, cx: &mut Context<Self>) {
        let st = self.state(cx);
        if st.off || !st.said.is_empty() || st.label.is_empty() { return; }
        let (msg, amend) = (self.text.trim().to_string(), self.amend);
        self.busy = true;
        cx.notify();
        let mut args = serde_json::Map::new();
        if !msg.is_empty() { args.insert("message".into(), json!(msg)); }
        if amend && !self.amends.is_empty() { args.insert("expect".into(), json!(self.amends)); }
        let (at, me, sent) = (self.at.clone(), cx.weak_entity(), msg.clone());
        let project = at.store.read(cx).project.clone();
        // It ended, one way or the other. The text that was committed goes, wherever the person is by now.
        let done = move |ok: bool, at: &At, cx: &mut App| {
            let (me, sent, project, repo) = (me.clone(), sent.clone(), project.clone(), at.repo.clone());
            if ok && keep::message(&project, &repo, cx).trim() == sent { keep::set_message(&project, &repo, "", cx); }
            crate::with_window(cx, move |window, cx| {
                let _ = me.update(cx, |b, cx| {
                    b.busy = false;
                    if ok { b.amend = false; b.amends.clear(); b.filled = None; if b.text.trim() == sent { b.set_text("", window, cx); } }
                    cx.notify();
                });
            });
        };
        // (A collaborator's commit is her own route, never the owner's act.)
        let act = amend || at.store.read(cx).caps.is_some_and(|c| c.commit_act) && !at.store.read(cx).collab;
        // (After this one's own update: what it stands in may be asked meanwhile.)
        cx.defer(move |cx| {
            if act {
                let a2 = at.clone();
                return asks::run_then(&at, if amend { "amend" } else { "commit" }, Value::Object(args), Some(Rc::new(move |r, cx| done(r.is_ok(), &a2, cx))), cx);
            }
            plain(at, msg, Rc::new(done), cx)
        });
    }
}
type Ended = Rc<dyn Fn(bool, &At, &mut App)>;

/// Today's route. A hook may go on after its answer: it is followed like every operation.
fn plain(at: At, msg: String, done: Ended, cx: &mut App) {
    let Some(held) = Held::take(asks::key("commit", &at, cx)) else { return };
    let me = at.clone();
    let redo: asks::Redo = { let (at, msg, done) = (at.clone(), msg.clone(), done.clone()); Rc::new(move |_, cx| plain(at.clone(), msg.clone(), done.clone(), cx)) };
    GitStore::commit(&at.store, &at.repo, &msg, cx, move |r, cx| {
        drop(held);
        let r = r.map(|mut v| { if v["said"].is_null() && v["op"]["said"].as_str().unwrap_or("").is_empty() { v["said"] = json!("Committed"); } v })
            .map_err(|f| if f.error.is_empty() || f.error == "Git could not do it" { Fail { error: "Git could not commit".into(), ..f } } else { f });
        let a = me.clone();
        asks::settle(&me, "commit", r, Some(redo), Some(Rc::new(move |r, cx| done(r.is_ok(), &a, cx))), cx);
    });
}

impl Render for CommitBox {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("git-commit-box");
        let st = self.state(cx);
        let focus = self.input.read(cx).focus_handle(cx);
        let on = focus.is_focused(window);
        let narrow = self.width < S::BOX_NARROW;
        let me = cx.weak_entity();
        let measure = canvas(move |b, _, cx| { let me = me.clone(); cx.defer(move |cx| { let _ = me.update(cx, |v, cx| if v.width != b.size.width { let was = v.width < S::BOX_NARROW; v.width = b.size.width; if was != (v.width < S::BOX_NARROW) { cx.notify(); } }); }); }, |_, _, _, _| {}).absolute().inset_0();
        let why = |d: Div| d.text_size(T::TX_META).text_color(T::t3()).child(st.why);
        let has_why = !st.why.is_empty() && st.off;
        let bar = div().flex().items_center().gap(T::S_2);
        let bar = if !st.said.is_empty() { bar.min_h(T::H_CTL).child(div().py(T::S_1).text_size(T::TX_META).text_color(T::t3()).child(st.said.clone())) } else if st.label.is_empty() { bar.min_h(T::H_CTL) } else {
            let me = cx.weak_entity();
            let button = if self.busy { w::busy("git-commit-go", st.label, w::Kind::Primary, w::Ctl::Small) } else {
                let tip = if has_why { st.why.to_string() } else if self.amend { "Amend the last commit".into() } else { format!("Commit {}", plural(st.n, "staged file")) };
                w::disabled(super::button("git-commit-go", super::Face { words: st.label.into(), n: st.n, ..Default::default() }, w::Kind::Primary), st.off).tooltip(tip).on_click(cx.listener(|b, _, window, cx| b.commit(window, cx)))
            };
            bar.when(st.can_amend, |d| d.child(div().flex_none().text_size(T::TX_META).child(w::check("git-amend", "Amend the last commit", self.amend, move |on, window, cx| { let on = *on; let _ = me.update(cx, |b, cx| b.set_amend(on, window, cx)); }))))
                .child(div().flex_1())
                .when(has_why && !narrow, |d| d.child(why(div().min_w_0().truncate())))
                .child(button)
        };
        // A press anywhere in the box goes to its text.
        let f = focus.clone();
        div().id("git-commit-box").relative().flex().flex_col().flex_none().map(|d| if self.in_block { d.mt(T::S_1).mx(T::S_1).mb(T::S_3) } else { d.mx(T::S_3).mb(T::S_3) })
            .pt(S::BOX_PT).pr(S::BOX_P).pb(S::BOX_P).pl(T::S_3).rounded(T::R_CARD).border_1().border_color(T::line_2()).bg(T::bg2())
            .on_mouse_down(MouseButton::Left, move |_, window, cx| window.focus(&f, cx)).child(measure)
            .when(on, |d| d.child(w::looks::ring_box(T::R_CARD)))
            // (The kit's smallest text keeps 4 at its sides.)
            .child(div().mx(-T::S_1).min_h(S::BOX_TEXT).child(w::message_box(&self.input, 1.).with_size(gpui_component::Size::XSmall).appearance(false).bg(transparent_black()).min_h(S::BOX_TEXT).p_0().items_start().text_size(T::TX)))
            .when(has_why && narrow, |d| d.child(why(div().pb(T::S_1))))
            .child(bar)
    }
}

#[cfg(test)]
mod tests {
    use super::{super::store::{tests::filled, Op}, *};
    use core::prelude::v1::test;

    #[test]
    fn why_a_commit_is_off() {
        let mut s = filled(json!([]), |_| {});
        let info = json!({ "ok": true, "files": [{ "file": "a", "staged": true, "status": "modified" }, { "file": "a", "staged": false, "status": "modified" }, { "file": "b", "staged": true, "status": "conflicted" }] });
        assert_eq!(staged(Some(&info)), 1);
        s.set_info_for_tests("", json!({ "ok": true, "files": [] }));
        let of = |s: &GitStore, t: &str, amend, busy| { let x = state(s, "", t, amend, busy); (x.label, x.off, x.why) };
        assert_eq!(of(&s, "", false, false), ("Commit", true, "Nothing is staged"));
        assert_eq!(of(&s, "", true, false), ("Amend", false, ""));
        s.set_info_for_tests("", info);
        assert_eq!(of(&s, " \n", false, false), ("Commit", true, "Write a message first"));
        assert_eq!(of(&s, "x", false, false), ("Commit", false, ""));
        assert_eq!(of(&s, "x", false, true), ("Committing…", true, ""));
        s.track(Op::read(&json!({ "id": "o", "act": "push", "state": "running" }), ""));
        assert_eq!(of(&s, "x", true, false), ("Amend", true, "Another git operation is running here"));
    }
}
