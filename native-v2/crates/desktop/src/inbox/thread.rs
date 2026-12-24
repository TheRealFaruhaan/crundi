//! The open conversation: its head, its messages oldest first.

use super::{message::message, *};

pub(super) struct Conversation { pub(super) copy: ConvCopy, pub(super) items: Vec<Item>, pub(super) pinned: u64, pub(super) list: ListState }

impl Conversation {
    fn item(&self, ix: usize) -> AnyElement {
        match self.items.get(ix) {
            None => div().into_any_element(),
            // (.ibx-more: a full-width text button in the accent's light tone.)
            Some(Item::Older) => div().pt(T::SP_16).px(T::SP_16).child(w::ghost("ibx-older", "Show older").w_full().text_color(T::accent_hover())
                .on_click(|_, _, _| older())).into_any_element(),
            Some(Item::Msg(m, last)) => div().w_full().px(T::SP_16).pt(if ix == 0 { T::SP_16 } else { T::SP_12 }).when(*last, |d| d.pb(T::SP_24))
                .child(message(ix, m)).into_any_element(),
        }
    }
}

impl Render for Conversation {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("inbox-conv");
        let Some(t) = self.copy.head.clone() else {
            return w::layer(empty(if self.copy.any { "Choose a conversation to read it." } else { "Nothing here yet." }).size_full()).into_any_element();
        };
        let head = div().flex().flex_none().items_center().gap(T::SP_10).px(T::SP_16).py(T::SP_12).border_b_1().border_color(T::border_subtle())
            .child(avatar(&t.kind, "", t.pic.as_ref()))
            .child(div().flex().flex_col().min_w_0()
                .child(div().truncate().font_weight(T::W_SEMIBOLD).text_size(T::TEXT_15).text_color(T::text()).child(t.title.clone()))
                .when(!t.sub.is_empty(), |d| d.child(div().truncate().text_size(T::TEXT_12).text_color(T::text_muted()).child(t.sub.clone()))))
            .child(div().flex_1())
            .when(t.chat, |d| d.child(w::button("open-chat", "Open chat").icon(IconName::MessageSquare).on_click(|_, _, _| open_chat())))
            .child(w::button("mark-read", "Mark read").icon(IconName::Check).on_click(|_, _, _| mark_read()))
            .child(w::danger("delete-thread", "Delete thread").icon(IconName::Trash).on_click(|_, _, _| delete_thread()));
        div().flex().flex_col().size_full()
            .child(w::layer(head))
            .child(div().flex_1().min_h_0().child(w::layer(list(self.list.clone(), cx.processor(|this: &mut Self, ix, _, _| this.item(ix))).size_full())))
            .into_any_element()
    }
}
