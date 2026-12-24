//! Kanban's toolbar: + Add task; Board, Trash (n), History, Media. It folds
//! in a narrow host.

use super::{act, KStore};
use crundi_core::driver::rendered;
use crundi_theme::T;
use crundi_widgets::{self as w, IconName};
use gpui::*;

pub struct Toolbar { store: Entity<KStore>, view: String, trash: usize, fold: bool, pub height: Pixels, _sub: Subscription }

impl Toolbar {
    pub(super) fn new(store: Entity<KStore>, cx: &mut Context<Self>) -> Self {
        let sub = cx.observe(&store, |this: &mut Self, s, cx| {
            let k = s.read(cx);
            let (v, n) = (k.view.clone(), k.trash.0.len());
            if v != this.view || n != this.trash { this.view = v; this.trash = n; cx.notify(); }
        });
        Toolbar { store, view: "board".into(), trash: 0, fold: false, height: T::BTN_H + T::SP_10 * 2. + px(1.), _sub: sub }
    }
    pub(super) fn set_fold(&mut self, f: bool, cx: &mut Context<Self>) { if f != self.fold { self.fold = f; cx.notify(); } }
}

impl Render for Toolbar {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("kanban-toolbar");
        let _ = &self.store;
        let (fold, view) = (self.fold, self.view.clone());
        let vb = |id: &'static str, label: String, on: bool| w::toggled(id, label, on).on_click(move |_, window, cx| act(id, "", "", window, cx));
        let media = if fold { w::icon_button("kanban-media", IconName::Images, "Media") } else { w::button("kanban-media", "Media").icon(IconName::Images) };
        let me = cx.entity().downgrade();
        let bar = div().flex().flex_none().items_center()
            .gap(if fold { T::SP_4 } else { T::SP_8 })
            .px(if fold { T::SP_8 } else { T::SP_12 }).py(if fold { T::SP_6 } else { T::SP_10 })
            .border_b_1().border_color(T::border())
            .child(w::primary("kanban-add", "+ Add task").on_click(|_, window, cx| act("add-task", "", "", window, cx)))
            .child(div().flex_1())
            .child(vb("view-board", "Board".into(), view == "board"))
            .child(vb("view-trash", format!("Trash ({})", self.trash), view == "trash"))
            .child(vb("view-history", "History".into(), view == "history"))
            .child(media.on_click(|_, window, cx| act("media", "", "", window, cx)))
            // Cached at the height it laid out at (a fold changes it).
            .child(canvas(move |b, _, cx| {
                let h = b.size.height;
                if let Some(me) = me.upgrade() { if (me.read(cx).height - h).abs() > px(0.5) { cx.defer(move |cx| me.update(cx, |t, cx| { t.height = h; cx.notify(); })); } }
            }, |_, _, _, _| {}).absolute().top_0().left_0().size_full());
        // One paint layer (w::layer): the bar is replayed every frame.
        w::layer(div().w_full().child(bar.relative()))
    }
}

