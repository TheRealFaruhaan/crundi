//! One clock for everything that counts (docs/build/redesign-8-2.md 3.4; the
//! web's `elapsed` and its one shared tick): a header's "0:42", a running
//! step's time, a tree's and a stat's are one small leaf each,
//! `elapsed(id, since)`. One ticker for all of them, on the second, notifies
//! the leaves painted since its last tick and stops when there were none;
//! painting a leaf starts it again. So nothing ticks for a hidden panel, a
//! row scrolled away or a minimised window, and no area writes a timer.

use gpui::*;
use std::{cell::Cell, rc::Rc, time::Duration};

/// "0:38", "12:40", "1:52:10": the timers' words.
pub fn clock(ms: i64) -> String {
    let s = ms.max(0) / 1000;
    let (h, m, r) = (s / 3600, s % 3600 / 60, s % 60);
    if h > 0 { format!("{h}:{m:02}:{r:02}") } else { format!("{m}:{r:02}") }
}

/// Milliseconds since 1970.
pub fn now_ms() -> i64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0) }

#[derive(Default)]
struct Clock { leaves: Vec<WeakEntity<Leaf>>, ticking: bool }
impl Global for Clock {}

struct Leaf { since: i64, seen: Rc<Cell<bool>> }

impl Render for Leaf {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let seen = self.seen.clone();
        div().relative().flex_none().whitespace_nowrap().child(clock(now_ms() - self.since))
            .child(canvas(|_, _, _| {}, move |b, _, window, cx| {
                // On screen only: a row scrolled out of its list is painted
                // too, but outside what shows.
                if b.intersect(&window.visible_mask()).is_empty() { return; }
                seen.set(true);
                arm(cx);
            }).absolute().inset_0())
    }
}

/// Start the ticker, unless it runs.
fn arm(cx: &mut App) {
    if std::mem::replace(&mut cx.default_global::<Clock>().ticking, true) { return; }
    cx.spawn(async move |cx: &mut AsyncApp| {
        loop {
            // On the second, as the web's (so all of them turn together).
            let wait = 1000 - now_ms().rem_euclid(1000) + 5;
            cx.background_executor().timer(Duration::from_millis(wait as u64)).await;
            if !cx.update(tick) { return; }
        }
    }).detach();
}

/// One tick: the leaves seen since the last one count on. False: none was,
/// and the ticker has stopped.
fn tick(cx: &mut App) -> bool {
    let mut on = vec![];
    let c = cx.default_global::<Clock>();
    c.leaves.retain(|l| l.upgrade().is_some());
    let leaves = c.leaves.clone();
    for l in leaves.iter().filter_map(|l| l.upgrade()) {
        if l.read(cx).seen.replace(false) { on.push(l); }
    }
    for l in &on { l.update(cx, |_, cx| cx.notify()); }
    if on.is_empty() { cx.default_global::<Clock>().ticking = false; }
    !on.is_empty()
}

/// Is the ticker running? (The tests of an idle screen.)
pub fn ticking(cx: &App) -> bool { cx.try_global::<Clock>().is_some_and(|c| c.ticking) }

/// The time since `since` (ms since 1970), counting while it is on screen,
/// in the colour, size and font round it.
pub fn elapsed(id: impl Into<ElementId>, since: i64) -> Elapsed { Elapsed { id: id.into(), since } }

#[derive(IntoElement)]
pub struct Elapsed { id: ElementId, since: i64 }

impl RenderOnce for Elapsed {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let since = self.since;
        // Its state by the element's id, not `use_keyed_state`: that one tells
        // the view round it at each change, and a tick is the leaf's alone.
        window.with_global_id(self.id, |gid, window| window.with_element_state::<Entity<Leaf>, _>(gid, |st, _| {
            let l = st.unwrap_or_else(|| {
                let l = cx.new(|_| Leaf { since, seen: Rc::default() });
                cx.default_global::<Clock>().leaves.push(l.downgrade());
                l
            });
            if l.read(cx).since != since { l.update(cx, |l, _| l.since = since); }
            (l.clone(), l)
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use gpui::prelude::FluentBuilder as _;

    #[test]
    fn the_words() {
        for (ms, want) in [(38_900, "0:38"), (760_000, "12:40"), (6_730_000, "1:52:10"), (-5, "0:00"), (3_600_000, "1:00:00")] { assert_eq!(clock(ms), want); }
    }

    struct Host { on: bool }
    impl Render for Host {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            div().size_full().children(self.on.then(|| elapsed("t", now_ms() - 5000)))
        }
    }

    #[gpui::test]
    fn it_ticks_only_while_it_is_on_screen(cx: &mut TestAppContext) {
        let (host, cx) = cx.add_window_view(|_, _| Host { on: true });
        cx.run_until_parked();
        assert!(cx.update(|_, cx| ticking(cx)));
        // On and on, while it is drawn.
        for _ in 0..3 {
            cx.executor().advance_clock(Duration::from_millis(1100));
            cx.run_until_parked();
            assert!(cx.update(|_, cx| ticking(cx)));
        }
        host.update(cx, |h, cx| { h.on = false; cx.notify(); });
        cx.run_until_parked();
        for _ in 0..2 { cx.executor().advance_clock(Duration::from_millis(1100)); cx.run_until_parked(); }
        assert!(!cx.update(|_, cx| ticking(cx)), "no leaf left: the ticker stops");
        // Back on screen: it runs again.
        host.update(cx, |h, cx| { h.on = true; cx.notify(); });
        cx.run_until_parked();
        assert!(cx.update(|_, cx| ticking(cx)));
    }

    struct Clipped { out: bool }
    impl Render for Clipped {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            // The leaf stays in the tree; out, it lies past its box's clip.
            div().size_full().child(div().h(px(20.)).overflow_hidden().child(div().when(self.out, |d| d.mt(px(100.))).child(elapsed("t", now_ms() - 5000))))
        }
    }

    /// A leaf in the tree but painted where nothing shows (clipped out of its
    /// box) is not seen: the ticker stops, and the screen is still.
    #[gpui::test]
    fn the_ticker_stops_when_no_leaf_was_painted(cx: &mut TestAppContext) {
        let (host, cx) = cx.add_window_view(|_, _| Clipped { out: false });
        cx.run_until_parked();
        assert!(cx.update(|_, cx| ticking(cx)));
        host.update(cx, |h, cx| { h.out = true; cx.notify(); });
        cx.run_until_parked();
        for _ in 0..2 { cx.executor().advance_clock(Duration::from_millis(1100)); cx.run_until_parked(); }
        assert!(!cx.update(|_, cx| ticking(cx)), "the leaf is drawn out of sight: no tick");
        host.update(cx, |h, cx| { h.out = false; cx.notify(); });
        cx.run_until_parked();
        assert!(cx.update(|_, cx| ticking(cx)), "in sight again, it counts on");
    }
}
