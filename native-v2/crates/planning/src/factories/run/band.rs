//! The factory's cards over the Director's message box, wherever its chat is
//! open: docked in the run's screen, in a pane of the workbench (the chat's
//! `band`; 10.3). The chat asks who stands there; the state's list of runs
//! says which run a Director's chat is of.

use crate::factories::{answers::s, cards::Cards, panel::fit, run_store::{self, Run}, seen, store::with};
use crundi_chat::band;
use crundi_core::flow::live;
use gpui::*;
use serde_json::Value;
use std::rc::Rc;

/// The cards of a run over its Director's box.
struct Band { run: Entity<Run>, cards: Entity<Cards>, shows: bool, scroll: ScrollHandle, safety: crundi_widgets::Watch, _sub: Subscription }

/// The ones there are, for a card that takes the keys, and the chats the state knew last.
#[derive(Default)]
struct Bands { all: Vec<WeakEntity<Band>>, chats: Vec<(String, String)> }
impl Global for Bands {}

fn any(run: &Entity<Run>, cx: &App) -> bool { let w = run.read(cx).parts.waiting.read(cx).get(); !live::band_items(&w.items).is_empty() }

pub fn init(cx: &mut App) { band::provide(cx, make); }

/// The run a Director's chat is of: its id and project.
fn of_chat(chat: &str, cx: &mut App) -> Option<(String, String)> {
    if let Some(p) = super::page(cx) { let p = p.read(cx); if s(&p.value(cx), "managerChatId") == chat { return Some((p.id.clone(), p.run.read(cx).project.clone())); } }
    with(cx, |f| f.state_runs.iter().find(|r| s(r, "managerChatId") == chat).map(|r| (s(r, "id"), s(r, "project"))))
}

fn make(chat: &str, window: &mut Window, cx: &mut App) -> Option<band::Over> {
    let (id, project) = of_chat(chat, cx)?;
    let run = run_store::open(&id, &project, cx);
    let (cards, waiting, chat) = (Cards::new(&run, cx), run.read(cx).parts.waiting.clone(), chat.to_string());
    let (shows, safety) = (any(&run, cx), run_store::safety(&run, window, cx));
    let v = cx.new(|cx| Band { _sub: cx.observe(&waiting, move |b: &mut Band, _, cx| {
        let now = any(&b.run, cx);
        if std::mem::replace(&mut b.shows, now) != now { let chat = chat.clone(); cx.defer(move |cx| band::shown(cx, &chat)); }
    }), run: run.clone(), cards, shows, scroll: ScrollHandle::new(), safety });
    let all = &mut cx.default_global::<Bands>().all;
    all.retain(|b| b.upgrade().is_some());
    all.push(v.downgrade());
    // (In the tab the run's screen says so; in the workbench this does, while the band is there.)
    let there = v.downgrade();
    run.update(cx, |r, _| r.shown_at(&format!("chat:{id}"), move |cx| there.upgrade().is_some() && seen::front(cx).0 && with(cx, |s| s.cur_tab == "workbench")));
    if !run.read(cx).came() { cx.defer(move |cx| run_store::read(&run, false, cx)); }
    let me = v.downgrade();
    Some(band::Over { view: v.into(), shows: Rc::new(move |cx| me.upgrade().is_some_and(|b| b.read(cx).shows)) })
}

impl Render for Band {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let live = self.run.read(cx).live();
        div().relative().w_full().min_w_0()
            .child(div().id("factory-band").w_full().min_w_0().max_h(window.viewport_size().height * MOST).overflow_y_scroll().track_scroll(&self.scroll).child(fit::place(&self.cards, cx)))
            .children(live.then(|| self.safety.mark()))
    }
}

/// The band takes no more of the window's height (chat-composer.css: 65% of the chat's column, with the box).
const MOST: f32 = 0.45;

/// The state's runs: a chat that is a Director's now, or of another run, has another band.
pub fn runs(list: &[Value], cx: &mut App) {
    let mut now: Vec<(String, String)> = list.iter().map(|r| (s(r, "managerChatId"), s(r, "id"))).filter(|x| !x.0.is_empty()).collect();
    now.sort();
    let was = std::mem::replace(&mut cx.default_global::<Bands>().chats, now.clone());
    if was == now { return; }
    let mut chats: Vec<String> = was.iter().filter(|x| !now.contains(x)).chain(now.iter().filter(|x| !was.contains(x))).map(|x| x.0.clone()).collect();
    chats.dedup();
    for c in chats { band::changed(cx, Some(&c)); }
}
/// The run on show came with its Director's chat (the state may not name it: it is over).
pub fn came(chat: &str, cx: &mut App) { if !chat.is_empty() { band::changed(cx, Some(chat)); } }

/// The keys go to a run's cards, once they are there.
pub fn take_keys(run: &Entity<Run>, key: &str, window: &mut Window, cx: &mut App) {
    let all: Vec<Entity<Band>> = cx.default_global::<Bands>().all.iter().filter_map(|b| b.upgrade()).collect();
    let mine: Vec<Entity<Band>> = all.into_iter().filter(|b| b.read(cx).run == *run).collect();
    for b in mine { let (c, scroll) = (b.read(cx).cards.clone(), b.read(cx).scroll.clone()); c.update(cx, |c, cx| c.show(key, &scroll, window, cx)); }
}

