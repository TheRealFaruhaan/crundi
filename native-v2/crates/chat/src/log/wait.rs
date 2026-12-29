//! The wait line (docs/build/redesign-8-2.md 8.2; the web's setWaitingOn,
//! waitGo in CC, chatWaitOpen in W): what the chat waits on, in the
//! server's words (the head's `waiting_on`; an older server sends none and
//! the line never shows), "and 2 more", the command in mono where the words
//! end with it. It has no fill and stays in the flow under the log, just
//! over the composer's field, 8 in (`.cc-wait`). A view of its own that
//! observes the head alone: a wait coming or going redraws this line and
//! nothing of the log.
//!
//! A press goes to what it waits on (`go`): the plan panel for a plan, else
//! the entry in this log (brought into view, its card flashing once,
//! 600 ms), else the host's place: a background command's list (`task`),
//! the usage history (`limit`), the Workers tab (`pc`), the run's screen
//! (`factory`; through the hook the planning area registers, the Factories
//! tab without one).

use super::LogView;
use crate::store::ChatStore;
use crundi_core::chat::WaitingOn;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use std::{rc::Rc, time::Duration};

pub struct WaitLine {
    pub store: Entity<ChatStore>,
    shown: Option<WaitingOn>,
    _sub: Subscription,
}

impl WaitLine {
    pub fn new(store: Entity<ChatStore>, cx: &mut Context<Self>) -> Self {
        let head = store.read(cx).head.clone();
        let shown = head.read(cx).0.waiting_on.clone();
        let _sub = cx.observe(&head, |this: &mut Self, h, cx| {
            let w = h.read(cx).0.waiting_on.clone();
            if w != this.shown { this.shown = w; cx.notify(); }
        });
        WaitLine { store, shown, _sub }
    }
}

/// The line's words: the server's, its trailing command in mono, "and N more".
pub fn words_of(w: &WaitingOn) -> w::Words {
    let mut out = w::Words::default();
    if !w.code.is_empty() && w.words.ends_with(&w.code) {
        out = out.text(&w.words[..w.words.len() - w.code.len()]).mono(&w.code);
    } else {
        out = out.text(&w.words);
    }
    if w.more > 0 { out = out.text(format!(" and {} more", w.more)); }
    out
}

/// Its tooltip: the words in full.
pub fn tip_of(w: &WaitingOn) -> String { if w.more > 0 { format!("{} and {} more", w.words, w.more) } else { w.words.clone() } }

impl Render for WaitLine {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let Some(wt) = self.shown.clone() else { return div().into_any_element() };
        let store = self.store.clone();
        div().id("wait").w_full().max_w(T::FULL_CHAT_W + T::S_2 * 2.).mx_auto().flex_none().px(T::S_2)
            .tooltip(w::tooltip(tip_of(&wt)))
            // (The chat's code in it is 12, `.cc-wait .ds-wait__words code`;
            // its room 8 each side, `.cc-wait`'s, over the DS's 4: F37.)
            .child(w::wait_line("wait-line", words_of(&wt)).code(T::TX_META).inset(T::S_2).on(move |window, cx| go(&store, window, cx)))
            .into_any_element()
    }
}

/// The run's screen for a factory's wait (registered by the planning area,
/// which this crate does not depend on).
type FactoryOpen = Rc<dyn Fn(&WaitingOn, &mut Window, &mut App)>;
#[derive(Default)]
struct FactoryHook(Option<FactoryOpen>);
impl Global for FactoryHook {}

/// The planning area: open a run at an item (`target.runId`, `target.id`).
pub fn on_factory_open(cx: &mut App, f: impl Fn(&WaitingOn, &mut Window, &mut App) + 'static) {
    cx.default_global::<FactoryHook>().0 = Some(Rc::new(f));
}

fn target_s(w: &WaitingOn, k: &str) -> String { w.target.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }

/// Go to what the chat waits on (the web's waitGo, then chatWaitOpen).
pub fn go(store: &Entity<ChatStore>, window: &mut Window, cx: &mut App) {
    let Some(wt) = store.read(cx).head.read(cx).0.waiting_on.clone() else { return };
    let id = store.read(cx).id.clone();
    let log = crate::log_of(cx, &id);
    // A plan wait opens the plan panel; its card is where the plan is read.
    let plan = wt.target.get("plan").is_some_and(|p| !p.is_null() && p != &serde_json::Value::Bool(false));
    let has_plan = store.read(cx).conv.plan.as_ref().and_then(|p| p.get("text")).and_then(|t| t.as_str()).is_some_and(|t| !t.is_empty());
    if plan && has_plan {
        if let Some(log) = &log { log.update(cx, |v, cx| { v.ui.goal.plan_open = true; cx.notify(); }); }
        return;
    }
    let entry = target_s(&wt, "entryId");
    if !entry.is_empty() {
        if let Some(log) = &log { if log.update(cx, |v, cx| reveal(v, &entry, cx)) { return; } }
    }
    let collaborator = crundi_shell::stores(cx).projects.read(cx).collaborator();
    match wt.kind.as_str() {
        "task" => crate::head::open_agents(&id, true, None, Some(window), cx),
        "limit" => crundi_shell::usage_dlg::open(window, cx),
        "pc" => show_tab(cx, "workers"),
        "factory" if !target_s(&wt, "runId").is_empty() && !collaborator => {
            match cx.try_global::<FactoryHook>().and_then(|h| h.0.clone()) { Some(f) => f(&wt, window, cx), None => show_tab(cx, "factories") }
        }
        _ => {}
    }
}

fn show_tab(cx: &mut App, tab: &'static str) {
    cx.defer(move |cx| { let s = crundi_shell::stores(cx); s.nav.update(cx, |n, cx| n.show_tab(tab, cx)); });
}

/// Bring an entry into view and flash its card once (600 ms). False when it
/// has no row in this log (hidden, or not here).
pub fn reveal(v: &mut LogView, entry: &str, cx: &mut Context<LogView>) -> bool {
    let Some(ix) = v.store.read(cx).rows.iter().position(|r| r.id == entry) else { return false };
    // A folded message opens: what is looked for may be past its fold.
    super::long::open(v, entry, Some(ix), cx);
    v.list.set_follow_mode(FollowMode::Normal);
    v.list.scroll_to_reveal_item(ix);
    v.ui.flash = Some(entry.to_string());
    v.ui.flash_off = Some(cx.spawn(async move |this: WeakEntity<LogView>, cx: &mut AsyncApp| {
        cx.background_executor().timer(Duration::from_millis(600)).await;
        let _ = this.update(cx, |v, cx| { v.ui.flash = None; v.ui.flash_off = None; cx.notify(); });
    }));
    cx.notify();
    true
}

/// The flash over a revealed entry's first row: an accent edge on its card
/// (in the row's 16 px sides; nothing laid out again).
pub fn flash_over(v: &LogView, id: &str, first_row: bool) -> Option<AnyElement> {
    (first_row && v.ui.flash.as_deref() == Some(id)).then(|| div().absolute().top_0().bottom_0().left(T::S_4).right(T::S_4)
        .rounded(T::R_CARD).border_1().border_color(T::accent()).into_any_element())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn wo(words: &str, code: &str, more: u64) -> WaitingOn { WaitingOn { kind: "permission".into(), words: words.into(), code: code.into(), target: json!({}), more } }

    #[::core::prelude::v1::test]
    fn wait_words() {
        let w = wo("Waiting for you: allow ls", "ls", 2);
        assert_eq!(words_of(&w).plain().as_ref(), "Waiting for you: allow ls and 2 more");
        assert_eq!(words_of(&w), w::Words::default().text("Waiting for you: allow ").mono("ls").text(" and 2 more"));
        assert_eq!(tip_of(&w), "Waiting for you: allow ls and 2 more");
        // A code that is not at the end stays in the words, not mono.
        let w = wo("Waiting on a PC", "pc-1", 0);
        assert_eq!(words_of(&w), w::Words::default().text("Waiting on a PC"));
        assert_eq!(tip_of(&w), "Waiting on a PC");
    }
}

#[cfg(test)]
mod log_tests {
    use super::LogView;
    use crate::store::ChatStore;
    use crundi_core::chat::WaitingOn;
    use crundi_theme::T;
    use crundi_widgets as w;
    use serde_json::json;

    fn wo(words: &str, code: &str, more: u64) -> WaitingOn { WaitingOn { kind: "permission".into(), words: words.into(), code: code.into(), target: json!({}), more } }

    /// F37: the approval's wait line as the log draws it (the log's own
    /// `WaitLine`, under the log, at the log's width in a 1440 and a 1024
    /// window: the chat panel's 1384 and 968, the rail's 56 off): the command,
    /// lines and all, cut with "…" inside the column; the code at 12; the
    /// ring 8 into the column, as `.cc-wait` (the composer's box edge + 8).
    #[gpui::test]
    fn the_logs_wait_line_ends_in_an_ellipsis_its_code_at_12_and_8_in(cx: &mut gpui::TestAppContext) {
        use super::super::long::overlap::{find, texts};
        use gpui::{px, size, AppContext as _};
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); w::init(cx); crundi_shell::init(cx); });
        let cmd = "set -e\nscp dist/lane-1.json deploy@tides.example.com:/srv/market/lanes/lane-1.json\nscp dist/lane-2.json deploy@tides.example.com:/srv/market/lanes/lane-2.json\nscp dist/lane-3.json deploy@tides.example.com:/srv/market/lanes/lane-3.json";
        for width in [1384., 968.] {
            let store = cx.new(|cx| ChatStore::new("c1", cx));
            let history = json!({ "type": "ui-history", "id": "c1", "session": { "id": "c1", "state": "waiting", "messages": [ { "id": "u1", "kind": "user", "text": "Deploy the lanes" } ] } });
            store.update(cx, |s, cx| s.apply_batch(&[history], cx));
            let head = store.read_with(cx, |s, _| s.head.clone());
            head.update(cx, |h, cx| { h.0.waiting_on = Some(wo(&format!("Waiting for you: allow {cmd}"), cmd, 0)); cx.notify(); });
            let (_, vcx) = cx.add_window_view(|_, cx| LogView::new(store.clone(), cx));
            vcx.simulate_resize(size(px(width), px(700.)));
            let all = texts(vcx);
            let (line, code) = (find(&all, "Waiting for you"), find(&all, "set -e"));
            // The column the wait line and the composer share: 820 and 8 each side, centred.
            let col = (px(width) - (T::FULL_CHAT_W + T::S_2 * 2.)) / 2. + T::S_2;
            let ring = col + T::S_2;
            assert!((line.at.left() - (ring + T::WAIT_RING + T::S_2)).abs() <= px(0.5), "{width}: the ring 8 into the column (at {ring:?}), the words after it and 8: the words at {:?}", line.at);
            assert!(code.drawn.ends_with('\u{2026}'), "{width}: the command is cut with an ellipsis, it draws {:?}", code.drawn);
            assert!(code.at.right() <= col + T::FULL_CHAT_W - T::S_2 + px(0.5), "{width}: the command ends inside the column ({:?}, column {col:?} + 820)", code.at);
            assert_eq!(code.at.size.height, (T::TX_META * T::LH).round(), "{width}: the command at 12 ({:?})", code.at);
            assert_eq!(line.at.size.height, (T::TX_TITLE * T::LH).round(), "{width}: the words at 14 ({:?})", line.at);
            assert!(code.at.left() >= line.at.right() - px(0.5), "{width}: the command after the words ({:?}, {:?})", line.at, code.at);
        }
    }
}
