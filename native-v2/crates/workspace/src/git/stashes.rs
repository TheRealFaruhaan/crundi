//! The stashes (G9; the web's `stashesPop`): put away what is not committed;
//! look at one, apply it, pop it, drop it. Dropping one asks first, in the
//! server's words.

use super::{
    acts::{self, plural, Do, Now, What},
    asks::{self, At},
    branches::{pop, pop_close, reading, sep, words},
    graph::Says,
    sizes as S,
    store::{GitStore, Kind, News, Stash},
};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::ops::Range;

pub struct Stashes { at: At, name: Entity<w::InputState>, untracked: bool, focus: FocusHandle, _subs: Vec<Subscription> }

/// The stashes, under `at.place`.
pub fn open(at: &At, window: &mut Window, cx: &mut App) {
    let (at, place) = (at.clone(), at.place);
    { let r = at.repo.clone(); GitStore::run(&at.store, cx, |s| s.read_stashes(&r)); }
    let v = cx.new(|cx| {
        let name = cx.new(|cx| w::InputState::new(window, cx).placeholder("A name for it"));
        let subs = vec![
            cx.subscribe(&at.store, |v: &mut Stashes, _, n: &News, cx| if n.repo == v.at.repo && matches!(n.kind, Kind::Stashes | Kind::Repos | Kind::Ops) || n.repo.is_empty() && n.kind == Kind::Repos { cx.notify() }),
            cx.subscribe(&name, |v: &mut Stashes, _, e: &w::InputEvent, cx| if matches!(e, w::InputEvent::PressEnter { .. }) { v.save(cx) }),
        ];
        Stashes { at, name, untracked: true, focus: super::branches::stop(cx), _subs: subs }
    });
    let f = v.read(cx).name.focus_handle(cx);
    pop(place, v.into(), &f, window, cx);
}

/// What a stash says under its name.
fn about(s: &Stash) -> String { format!("On {}, {}, {}", if s.branch.is_empty() { "?" } else { &s.branch }, acts::ago(&s.date), plural(s.files, "file")) }
fn name_of(s: &Stash) -> String { if s.message.is_empty() { "A stash".into() } else { s.message.clone() } }

impl Stashes {
    fn now(&self, cx: &App) -> Now { self.at.now(cx) }
    /// There is something to put away, and now is a time for it.
    fn can_save(&self, n: &Now) -> bool { n.repo.counts.files > 0 && n.can(What::Checkout) }

    fn save(&mut self, cx: &mut Context<Self>) {
        let n = self.now(cx);
        if !self.can_save(&n) { return; }
        let msg = self.name.read(cx).value().trim().to_string();
        let args = json!({ "message": Some(msg).filter(|m| !m.is_empty()), "untracked": self.untracked && n.repo.counts.untracked > 0 });
        pop_close(cx);
        let at = self.at.clone();
        cx.defer(move |cx| asks::run(&at, "stash-save", args, cx));
    }
    fn act(&mut self, d: Do, cx: &mut Context<Self>) {
        pop_close(cx);
        let at = self.at.clone();
        crate::with_window(cx, move |window, cx| asks::go(d, &at, window, cx));
    }

    fn row(&self, i: usize, s: &Stash, n: &Now, cx: &mut Context<Self>) -> AnyElement {
        let off = n.off(What::Checkout);
        let (a, p, d, o) = (s.hash.clone(), s.hash.clone(), s.hash.clone(), s.clone());
        let button = |id: &'static str, label: &'static str, tip: &'static str| {
            let b = w::disabled(w::small_button((id, i), label, None, w::Kind::Ghost).px(T::S_2), off.is_some());
            match off.clone().filter(|o| !o.is_empty()) { Some(o) => b.tooltip(o), None if !tip.is_empty() => b.tooltip(tip), None => b }
        };
        div().w_full().h(S::STASH_ROW).flex().items_center().gap(T::S_05).pl(T::S_2).pr(T::S_1).rounded(S::POP_PAD).hover(|d| d.bg(T::bg3()))
            .child(div().id(("git-stash", i)).flex_1().min_w_0().h_full().flex().flex_col().justify_center().cursor_pointer().tab_index(0).rounded(S::POP_PAD).border_1().border_color(transparent_black()).focus_visible(|d| d.border_color(T::accent()))
                .on_click(cx.listener(move |v, _, window, cx| { pop_close(cx); (v.at.pass.clone())(Says::Stash(o.clone()), window, cx) }))
                .child(div().truncate().text_size(T::TX).line_height(relative(1.45)).font_weight(T::W_500).text_color(T::t1()).child(name_of(s)))
                .child(div().truncate().text_size(T::TX_META).line_height(relative(1.45)).text_color(T::t2()).child(about(s))))
            .child(button("git-stash-apply", "Apply", "").on_click(cx.listener(move |v, _, _, cx| v.act(Do::StashApply(a.clone()), cx))))
            .child(button("git-stash-pop", "Pop", "Apply it, then remove it from the list").on_click(cx.listener(move |v, _, _, cx| v.act(Do::StashPop(p.clone()), cx))))
            .child(w::disabled(super::branches::row_ib(("git-stash-drop", i), IconName::Trash, "Drop…"), off.is_some()).on_click(cx.listener(move |v, _, _, cx| v.act(Do::StashDrop(d.clone()), cx))))
            .into_any_element()
    }

    /// For the driver.
    pub fn props(&self, cx: &App) -> Value {
        let l = self.at.store.read(cx).stashes(&self.at.repo).cloned().unwrap_or_default();
        json!({ "untracked": self.untracked, "can": self.can_save(&self.now(cx)), "stashes": l.held.iter().flat_map(|l| l.iter()).map(|s| json!([s.message, about(s)])).collect::<Vec<_>>(), "error": l.error.map(|e| e.error) })
    }
}

impl Render for Stashes {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("git-stashes");
        let n = self.now(cx);
        let l = self.at.store.read(cx).stashes(&self.at.repo).cloned().unwrap_or_default();
        let untracked = n.repo.counts.untracked;
        let on = self.untracked;
        let why = if n.repo.counts.files == 0 { "Nothing has changed".to_string() } else { n.why(What::Checkout) };
        let can = self.can_save(&n);
        let ring = self.focus.is_focused(window) && window.last_input_was_keyboard();
        let list = match (&l.held, &l.error) {
            (None, Some(f)) => words(if f.error.is_empty() { "Git could not do it".to_string() } else { f.error.clone() }).into_any_element(),
            (None, None) => reading("Reading the stashes").into_any_element(),
            (Some(h), _) if h.is_empty() => words("No stashes").into_any_element(),
            (Some(h), _) => {
                let height = (S::STASH_ROW * h.len() as f32).min(S::POP_LIST.min(window.viewport_size().height * 0.6));
                uniform_list("git-stash-list", h.len(), cx.processor(|v, r: Range<usize>, _, cx| {
                    let n = v.now(cx);
                    let l = v.at.store.read(cx).stashes(&v.at.repo).and_then(|l| l.held.clone()).unwrap_or_default();
                    r.filter_map(|i| l.get(i).map(|s| v.row(i, s, &n, cx))).collect::<Vec<_>>()
                })).h(height).w_full().into_any_element()
            }
        };
        div().flex().flex_col().w_full()
            .child(div().pt(S::POP_PAD).px(T::S_2).pb(T::S_1).text_size(T::TX).font_weight(T::W_500).child("Put away what is not committed"))
            .child(div().flex().items_center().gap(T::S_2).pt(T::S_1).px(T::S_1).pb(T::S_2)
                .child(div().flex_1().min_w_0().child(w::input(&self.name)))
                .child(w::disabled(w::button("git-stash-save", "Stash"), !can).when(!can && !why.is_empty(), |b| b.tooltip(why)).on_click(cx.listener(|v, _, _, cx| v.save(cx)))))
            .when(untracked > 0, |d| d.child(div().id("git-stash-untracked").relative().track_focus(&self.focus).tab_index(0).rounded(T::R_CTL).pt(T::S_1).px(T::S_2).pb(T::S_2).cursor_pointer()
                .on_click(cx.listener(|v, _, _, cx| { v.untracked = !v.untracked; cx.notify() }))
                .when(ring, |d| d.child(div().absolute().inset_0().rounded(T::R_CTL).border_2().border_color(T::accent())))
                .child(w::check("git-stash-untracked-box", format!("With the {} git does not track yet", plural(untracked, "file")), on, |_, _, _| {}))))
            .child(sep())
            .child(div().px(T::S_1).pb(T::S_1).child(list))
    }
}
