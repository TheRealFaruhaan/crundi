//! Asking again and again, only while someone looks (docs/build/redesign-8-4b.md
//! 4.4, the part of `shell::watch` that is not the shell's): `f` runs every so
//! often while its place is on the screen and the window is active and
//! visible, and at once when either comes back. One request at a time. It
//! ends with its guard.
//!
//! The place says it is on the screen by drawing `mark()` in it: what the
//! mark keeps lives exactly as long as the window's frame has it, also in a
//! cached view that is not drawn again.

use gpui::*;
use std::{cell::RefCell, rc::{Rc, Weak}, task::{Poll, Waker}, time::Duration};

type Ask = Rc<dyn Fn(Asked, &mut App)>;

/// A request that runs: kept until its answer is in, then dropped. While it
/// is kept, no other one starts.
#[derive(Clone)]
pub struct Asked(#[allow(dead_code)] Rc<Out>);

/// The request that is out; let go, it wakes who waits to ask after it.
struct Out(Next);
type Next = Rc<RefCell<Option<Waker>>>;
impl Drop for Out { fn drop(&mut self) { if let Some(w) = self.0.borrow_mut().take() { w.wake(); } } }

/// The guard: the asking ends when it is dropped.
#[derive(Clone)]
pub struct Watch(Entity<Watching>);

struct Watching { every: Duration, ask: Ask, seen: Weak<()>, busy: Weak<Out>, next: Next, _then: Option<Task<()>>, looked_at: bool, run: Option<Task<()>>, _subs: Vec<Subscription> }

/// Asks with `f` every `every`. `f` hands `Asked` to its request and lets it go with the answer.
pub fn watch(every: Duration, window: &mut Window, cx: &mut App, f: impl Fn(Asked, &mut App) + 'static) -> Watch {
    let looked_at = window.is_window_active() && window.is_visible();
    Watch(cx.new(|cx: &mut Context<Watching>| Watching {
        every, ask: Rc::new(f), seen: Weak::new(), busy: Weak::new(), next: Default::default(), _then: None, looked_at, run: None,
        _subs: vec![
            cx.observe_window_activation(window, |w, window, cx| w.look(window.is_window_active() && window.is_visible(), cx)),
            cx.observe_window_visibility(window, |w, _, window, cx| w.look(window.is_window_active() && window.is_visible(), cx)),
        ],
    }))
}

impl Watch {
    /// Drawn inside the watched place (it takes no room).
    pub fn mark(&self) -> impl IntoElement { Mark(self.0.clone()) }
    /// Ask now (what is shown was changed here), and from here every so often.
    /// While a request is out, its answer may be older than the change: it is
    /// asked again as soon as that one is let go.
    pub fn now(&self, cx: &mut App) { self.0.update(cx, |w, cx| if w.on() { w.start(cx) }) }
    /// Is it asking? (The tests of an idle screen.)
    pub fn asking(&self, cx: &App) -> bool { self.0.read(cx).run.is_some() }
}

impl Watching {
    fn on(&self) -> bool { self.looked_at && self.seen.strong_count() > 0 }

    fn look(&mut self, on: bool, cx: &mut Context<Self>) {
        if on == std::mem::replace(&mut self.looked_at, on) { return; }
        if self.on() { self.start(cx) } else { self.run = None; }
    }

    /// Asks at once, then every `every` while it is looked at.
    fn start(&mut self, cx: &mut Context<Self>) {
        if self.busy.strong_count() > 0 {
            let (busy, next) = (self.busy.clone(), self.next.clone());
            self._then = Some(cx.spawn(async move |this: WeakEntity<Self>, cx: &mut AsyncApp| {
                std::future::poll_fn(|c| if busy.strong_count() == 0 { Poll::Ready(()) } else { *next.borrow_mut() = Some(c.waker().clone()); Poll::Pending }).await;
                let _ = this.update(cx, |w, cx| if w.on() { w.start(cx) });
            }));
        }
        self.run = Some(cx.spawn(async move |this: WeakEntity<Self>, cx: &mut AsyncApp| {
            loop {
                // What to ask with; nothing while the last one still runs.
                let Ok(next) = this.update(cx, |w, _| {
                    if !w.on() { w.run = None; return None; }
                    if w.busy.strong_count() > 0 { return Some((None, w.every)); }
                    let one = Rc::new(Out(w.next.clone()));
                    w.busy = Rc::downgrade(&one);
                    Some((Some((w.ask.clone(), Asked(one))), w.every))
                }) else { return };
                let Some((ask, every)) = next else { return };
                if let Some((f, one)) = ask { cx.update(|cx| f(one, cx)); }
                cx.background_executor().timer(every).await;
            }
        }));
    }
}

struct Mark(Entity<Watching>);

impl IntoElement for Mark { type Element = Self; fn into_element(self) -> Self { self } }

impl Element for Mark {
    type RequestLayoutState = ();
    type PrepaintState = ();
    fn id(&self) -> Option<ElementId> { Some(("watch", self.0.entity_id()).into()) }
    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> { None }
    fn request_layout(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, window: &mut Window, cx: &mut App) -> (LayoutId, ()) {
        (window.request_layout(Style { position: Position::Absolute, ..Default::default() }, [], cx), ())
    }
    fn prepaint(&mut self, id: Option<&GlobalElementId>, _: Option<&InspectorElementId>, _: Bounds<Pixels>, _: &mut (), window: &mut Window, cx: &mut App) {
        let Some(id) = id else { return };
        let kept = window.with_element_state::<Rc<()>, _>(id, |s, _| { let s = s.unwrap_or_default(); (s.clone(), s) });
        let w = self.0.read(cx);
        if w.seen.upgrade().is_some_and(|s| Rc::ptr_eq(&s, &kept)) { return; }
        // It is on the screen again, or for the first time: ask, after this frame.
        self.0.update(cx, |w, _| w.seen = Rc::downgrade(&kept));
        let w = self.0.downgrade();
        cx.defer(move |cx| { let _ = w.update(cx, |w, cx| if w.on() { w.start(cx) }); });
    }
    fn paint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, _: Bounds<Pixels>, _: &mut (), _: &mut (), _: &mut Window, _: &mut App) {}
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use std::cell::{Cell, RefCell};

    struct Place { on: bool, watch: Option<Watch> }
    impl Render for Place {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().size_full().children(self.on.then(|| self.watch.as_ref().map(|w| w.mark())).flatten()) }
    }

    #[gpui::test]
    fn asks_only_while_it_is_looked_at_and_one_at_a_time(cx: &mut TestAppContext) {
        let asked = Rc::new(Cell::new(0));
        let held: Rc<RefCell<Vec<Asked>>> = Default::default();
        let keep = Rc::new(Cell::new(false));
        let (n, h, k) = (asked.clone(), held.clone(), keep.clone());
        let (v, cx) = cx.add_window_view(|window, cx| Place { on: false, watch: Some(watch(Duration::from_secs(5), window, cx, move |a, _| { n.set(n.get() + 1); if k.get() { h.borrow_mut().push(a); } })) });
        // The test's window says when it is active.
        let look = |on: bool, cx: &mut VisualTestContext| { v.update(cx, |v, cx| v.watch.as_ref().unwrap().0.update(cx, |w, cx| w.look(on, cx))); cx.run_until_parked(); };
        let show = |on: bool, cx: &mut VisualTestContext| { v.update(cx, |v, cx| { v.on = on; cx.notify(); }); cx.run_until_parked(); };
        let wait = |s: u64, cx: &mut VisualTestContext| { cx.executor().advance_clock(Duration::from_secs(s)); cx.run_until_parked(); };
        look(true, cx);
        wait(20, cx);
        assert_eq!(asked.get(), 0, "it is not on the screen");
        show(true, cx);
        assert_eq!(asked.get(), 1, "at once");
        for _ in 0..2 { wait(5, cx); }
        assert_eq!(asked.get(), 3);
        // Another drawing of the same place asks nothing.
        show(true, cx);
        assert_eq!(asked.get(), 3);
        // The window goes: nothing. It comes back: at once.
        look(false, cx);
        assert!(!v.read_with(cx, |v, cx| v.watch.as_ref().unwrap().asking(cx)));
        wait(60, cx);
        assert_eq!(asked.get(), 3);
        look(true, cx);
        assert_eq!(asked.get(), 4);
        // Another tab in its place: the next turn ends it. Back: at once.
        show(false, cx);
        wait(5, cx);
        assert!(!v.read_with(cx, |v, cx| v.watch.as_ref().unwrap().asking(cx)));
        assert_eq!(asked.get(), 4);
        show(true, cx);
        assert_eq!(asked.get(), 5);
        // A slow answer: no second request until it is in.
        keep.set(true);
        wait(5, cx);
        wait(5, cx);
        wait(5, cx);
        assert_eq!((asked.get(), held.borrow().len()), (6, 1));
        held.borrow_mut().clear();
        wait(5, cx);
        assert_eq!(asked.get(), 7);
        held.borrow_mut().clear();
        // Its guard gone, it ends.
        v.update(cx, |v, cx| { v.watch = None; cx.notify(); });
        cx.run_until_parked();
        wait(60, cx);
        assert_eq!(asked.get(), 7);
    }

    #[gpui::test]
    fn asked_while_one_is_out_it_asks_again_when_that_is_in(cx: &mut TestAppContext) {
        let held: Rc<RefCell<Vec<Asked>>> = Default::default();
        let asked = Rc::new(Cell::new(0));
        let (n, h) = (asked.clone(), held.clone());
        let (v, cx) = cx.add_window_view(|window, cx| Place { on: true, watch: Some(watch(Duration::from_secs(60), window, cx, move |a, _| { n.set(n.get() + 1); h.borrow_mut().push(a); })) });
        v.update(cx, |v, cx| v.watch.as_ref().unwrap().0.update(cx, |w, cx| w.look(true, cx)));
        cx.run_until_parked();
        assert_eq!(asked.get(), 1);
        // Two changes here while the first answer is on its way.
        for _ in 0..2 { v.update(cx, |v, cx| v.watch.as_ref().unwrap().now(cx)); cx.run_until_parked(); }
        assert_eq!(asked.get(), 1, "one at a time");
        held.borrow_mut().clear();
        cx.run_until_parked();
        assert_eq!(asked.get(), 2, "at once, not a minute later");
        // That one's answer asks nothing more until the next turn.
        held.borrow_mut().clear();
        cx.run_until_parked();
        assert_eq!(asked.get(), 2);
        cx.executor().advance_clock(Duration::from_secs(60));
        cx.run_until_parked();
        assert_eq!(asked.get(), 3);
    }
}
