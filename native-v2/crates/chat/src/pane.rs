//! A chat pane (ARCHITECTURE.md, "The view tree"): ChatPane is layout only
//! (log over composer), and so not a view: its `body` is built inside the
//! Workbench's render, the LogView and the Composer placed there as cached
//! leaves. A log's notify then re-renders the Workbench (an ancestor) and
//! that log, never another pane's parts nor its own composer.
//! The LogView observes the chat's store (its rows); the Composer observes
//! only the chat's meta (state, model, cost, mode…), so a streamed delta
//! never redraws the box.

pub use crate::composer::Composer;
pub use crate::log::LogView;
use crate::store::ChatStore;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

#[derive(Clone)]
pub struct ChatPane {
    pub store: Entity<ChatStore>,
    pub log: Entity<LogView>,
    pub composer: Entity<Composer>,
    /// The widgets docked to the chat (widgets.rs): none on a transcript
    /// placed elsewhere (`plain`).
    pub dock: Option<Entity<crate::widgets::DockView>>,
}

impl ChatPane {
    pub fn new(store: Entity<ChatStore>, window: &mut Window, cx: &mut App) -> Self { Self::make(store, true, window, cx) }

    fn make(store: Entity<ChatStore>, docked: bool, window: &mut Window, cx: &mut App) -> Self {
        let log = cx.new(|cx| LogView::new(store.clone(), cx));
        let composer = cx.new(|cx| Composer::new(store.clone(), window, cx));
        // The streaming reply's last block draws itself (log/tail.rs).
        crate::log::tail::watch(&log, window, cx);
        let chat = store.read(cx).id.clone();
        let dock = docked.then(|| cx.new(|cx| crate::widgets::DockView::new(chat, cx)));
        ChatPane { store, log, composer, dock }
    }

    /// A chat's log and message box on a store of the caller's (F169: the
    /// factory panel's transcript over its graph): the same log (its
    /// streaming tail and activity row included) and box, nothing attached
    /// to the chat's id. Placed with `body`.
    pub fn plain(store: Entity<ChatStore>, window: &mut Window, cx: &mut App) -> Self { Self::make(store, false, window, cx) }

    /// The pane's body (the workbench's PaneParts::body).
    pub fn body(&self, cx: &App) -> AnyElement {
        // The composer is cached at the height it measured itself (it grows
        // with its text: a change of height notifies it, and so the
        // Workbench, its ancestor).
        let h = self.composer.read(cx).height;
        // A parked chat shows no composer unless peeked at (2.23).
        let parked = self.log.read(cx).hides_composer();
        // The streaming tail at the log's foot (log/tail.rs), over the list's
        // room for it: its own cached view, so a delta redraws it alone.
        let tail = self.log.read(cx).tail_place(cx).map(|(v, th, gap)| {
            let foot = if parked { px(0.) } else { h };
            v.cached(StyleRefinement::default().absolute().left_0().right_0().bottom(foot + gap).h(th))
        });
        // The activity row while a turn runs (log/activity.rs), likewise
        // its own view at the log's foot, over the dock's room.
        let act = self.log.read(cx).activity_place(cx).map(|(v, ah, dock)| {
            let foot = if parked { px(0.) } else { h };
            v.cached(StyleRefinement::default().absolute().left_0().right_0().bottom(foot + dock).h(ah))
        });
        // The whole chat takes a drop (the web's cc-root): files from the
        // system (the dashed outline) and a reference dragged from another
        // panel (w::ref_target); either goes in at the box's caret (2.7).
        let (c1, c2) = (self.composer.clone(), self.composer.clone());
        // The panel's height, for the field's cap (40% of it, 9.1): told to
        // the composer only when it changes.
        let (c3, ph) = (self.composer.downgrade(), self.composer.read(cx).panel_h);
        let measure = canvas(move |b, window, cx| if (b.size.height - ph).abs() > px(0.5) {
            let c3 = c3.clone();
            window.defer(cx, move |_, cx| { let _ = c3.update(cx, |c, cx| { c.panel_h = b.size.height; cx.notify(); }); });
        }, |_, _, _, _| {}).absolute().size_full();
        let body = div().id(("chat-body", self.store.entity_id().as_u64() as usize)).relative().flex().flex_col().size_full().min_h_0()
            .child(self.log.clone().cached(StyleRefinement::default().w_full().flex_1().min_h_0()))
            .children(tail)
            .children(act)
            .when(!parked, |d| d.child(self.composer.clone().cached(StyleRefinement::default().w_full().h(h).flex_none())))
            .child(measure)
            .drag_over::<ExternalPaths>(|s, _, _, _| s.border_2().border_dashed().border_color(T::accent()))
            // (Deferred, as the reference below: the composer's box is
            // reached through the window, which a drop's handler is inside.)
            .on_drop(move |p: &ExternalPaths, _, cx| { let (c1, p) = (c1.clone(), p.paths().to_vec()); cx.defer(move |cx| crate::composer::os_drop(&c1, p, cx)); cx.stop_propagation(); });
        let chat = w::ref_target(body, move |text, _, cx| { let (c2, t) = (c2.clone(), text.to_string()); cx.defer(move |cx| crate::composer::ref_drop(&c2, &t, cx)) }).into_any_element();
        // The dock (the web's wf-docked): above the chat, or beside it on the
        // right in a body 900 or wider; its own cached view, told the body's
        // size when it changes.
        let Some(dock) = &self.dock else { return chat };
        let d = dock.read(cx);
        let (shown, dh, side, area) = (d.shown, d.h, d.beside(cx), d.area);
        let dm = dock.downgrade();
        let sized = canvas(move |b, window, cx| if (b.size.width - area.width).abs() > px(0.5) || (b.size.height - area.height).abs() > px(0.5) {
            let dm = dm.clone();
            window.defer(cx, move |_, cx| { let _ = dm.update(cx, |d, cx| { d.area = b.size; cx.notify(); }); });
        }, |_, _, _, _| {}).absolute().size_full();
        let dv = dock.clone();
        let outer = div().relative().flex().size_full().min_w_0().min_h_0().child(sized);
        match (shown, side) {
            (true, Some(w)) => outer.flex_row()
                .child(div().flex_1().min_w_0().h_full().child(chat))
                .child(dv.cached(StyleRefinement::default().flex_none().w(w).h_full())),
            _ => outer.flex_col()
                .child(dv.cached(StyleRefinement::default().flex_none().w_full().h(if shown { dh } else { px(0.) })))
                .child(div().flex_1().min_h_0().w_full().child(chat)),
        }.into_any_element()
    }
}
