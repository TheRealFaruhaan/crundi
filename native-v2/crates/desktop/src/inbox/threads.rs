//! The conversations of the Inbox, on the left.

use super::*;

pub(super) struct Threads { pub(super) rows: Vec<ThreadRow>, pub(super) loading: bool, pub(super) list: ListState }

impl Threads {
    fn row(&self, ix: usize) -> AnyElement {
        let Some(t) = self.rows.get(ix) else { return div().into_any_element() };
        let key = t.key.clone();
        let u = t.unread;
        div().id(("ibx-thread", ix)).w_full().flex().items_start().gap(T::SP_10).px(T::SP_16).py(T::SP_12).cursor_pointer()
            .border_b_1().border_color(T::border_subtle())
            .when(t.active, |d| d.bg(T::accent_dim())).when(!t.active, |d| d.hover(|d| d.bg(T::bg_hover())))
            .child(avatar(&t.kind, &t.badge, t.pic.as_ref()))
            .child(div().flex().flex_col().flex_1().min_w_0().gap(T::SP_2)
                .child(div().truncate().text_size(T::TEXT_14).text_color(T::text()).when(u > 0, |d| d.font_weight(T::W_SEMIBOLD)).child(t.title.clone()))
                .when(!t.sub.is_empty(), |d| d.child(div().truncate().text_size(T::TEXT_11).text_color(T::text_muted()).child(t.sub.clone())))
                .child(div().truncate().mt(T::SP_2).text_size(T::TEXT_12).text_color(if u > 0 { T::text_secondary() } else { T::text_muted() }).child(t.last.clone())))
            .child(div().flex().flex_none().flex_col().items_end().gap(T::SP_6).text_size(T::TEXT_11).text_color(T::text_muted())
                .child(t.when.clone())
                .when(u > 0, |d| d.child(w::count_badge(badge(u)))))
            .on_click(move |_, _, _| open_thread(&key))
            .into_any_element()
    }
}

impl Render for Threads {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("inbox-threads");
        let body = if self.rows.is_empty() {
            // (The web draws the empty list while the first load runs.)
            w::layer(empty("Nothing here yet. Messages, pictures and files from your chats land here, with questions, alerts and reports.").size_full()).into_any_element()
        } else {
            w::layer(list(self.list.clone(), cx.processor(|this: &mut Self, ix, _, _| this.row(ix))).size_full()).into_any_element()
        };
        div().size_full().border_r_1().border_color(T::border_subtle()).child(body)
    }
}
