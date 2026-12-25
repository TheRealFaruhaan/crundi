//! The open conversation: its bar, and its messages, oldest first (`drawHead`, `drawConv`).

use super::{message::message, sizes, store::{self, Row, Store, Talk, Told}, threads::lead};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

pub struct Conversation { store: Entity<Store>, shown: Vec<(String, String, usize)>, _subs: [Subscription; 2] }

impl Conversation {
    pub fn new(store: Entity<Store>, cx: &mut Context<Self>) -> Self {
        let projects = crundi_shell::stores(cx).projects.clone();
        let shown = super::store::projects_shown(projects.read(cx));
        let seen = cx.observe(&projects, |this: &mut Self, p, cx| { let n = super::store::projects_shown(p.read(cx)); if n != this.shown { this.shown = n; cx.notify(); } });
        Conversation { _subs: [cx.subscribe(&store, |_, _, t: &Told, cx| if t.has(Told::TALK) { cx.notify() }), seen], store, shown }
    }
}

struct Keys(FocusHandle);
impl Global for Keys {}
fn keys(cx: &mut App) -> FocusHandle {
    if !cx.has_global::<Keys>() { let f = cx.focus_handle(); cx.set_global(Keys(f)); }
    cx.global::<Keys>().0.clone()
}
/// The keys go to the messages: the arrows, a page and the ends move them.
pub fn take_keys(window: &mut Window, cx: &mut App) { let f = keys(cx); window.defer(cx, move |window, cx| f.focus(window, cx)); }

/// How far a key moves them; None: it is not one of theirs.
fn by_key(k: &Keystroke, page: Pixels) -> Option<Pixels> {
    if k.modifiers.modified() { return None; }
    Some(match k.key.as_str() { "down" => sizes::ARROW, "up" => -sizes::ARROW, "pagedown" => page * 0.9, "pageup" => -page * 0.9, "home" | "end" => px(0.), _ => return None })
}

/// Its bar. Alone it has Back, and its buttons keep only their icons.
fn head(s: &Store, t: &store::Thread, cx: &App) -> Div {
    let (alone, chat) = (!s.beside, t.is_chat());
    let button = |id: &'static str, label: &'static str, icon: IconName| if alone { w::icon_button(id, icon, label) } else { w::small_button(id, label, Some(icon), w::Kind::Ghost) };
    let (k, k2, c, p) = (t.key.clone(), t.key.clone(), t.chat.clone(), t.project.clone());
    w::page_bar().gap(T::S_2).text_size(T::TX).line_height(relative(T::LH))
        .when(alone, |d| d.child(w::icon_button("inbox-back", IconName::ArrowLeft, "Back").ml(-T::S_2).on_click(|_, _, cx| { store::back_to_list(cx); })))
        .child(div().flex_none().text_color(T::t3()).child(lead(t, cx)))
        .child(div().flex().items_baseline().gap(T::S_2).min_w_0().flex_shrink(1.)
            .child(div().min_w_0().flex_shrink(1.).truncate().font_weight(T::W_500).child(t.title.clone()))
            .when(t.kind == "chat" && !t.subtitle.is_empty(), |d| d.child(div().min_w_0().flex_shrink(1000.).truncate().text_size(T::TX_META).text_color(T::t3()).child(t.subtitle.clone()))))
        .child(w::bar_space())
        .when(chat, |d| d.child(button("open-chat", "Open chat", IconName::MessageSquare).on_click(move |_, _, _| store::to_chat(&c, &p))))
        .when(t.unread > 0, |d| d.child(button("mark-read", "Mark read", IconName::Check).on_click(move |_, _, cx| store::read_thread(&k, cx))))
        .child(button("delete-thread", "Delete", IconName::Trash).text_color(T::bad()).on_click(move |_, window, cx| store::ask_delete_thread(&k2, window, cx)))
}

/// The thumb of the messages, and what is still to be put in its place once they are laid out.
fn over(list: &ListState, store: Entity<Store>) -> impl IntoElement {
    let l = list.clone();
    canvas(move |b, window, cx| {
        let me = window.current_view();
        if store.update(cx, |s, _| s.talk.as_mut().is_some_and(Talk::settle)) { cx.defer(move |cx| cx.notify(me)); }
        let (len, more, at) = (b.size.height, l.max_offset_for_scrollbar().y, -l.scroll_px_offset_for_scrollbar().y);
        let to = l.clone();
        let mut bar = w::scrollbar("inbox-talk-y", true, len.into(), (len + more).into(), at.into(), px(0.), window, cx, move |y, _, cx| { to.set_offset_from_scrollbar(point(px(0.), -px(y))); cx.notify(me); })?;
        bar.prepaint_as_root(b.origin, b.size.into(), window, cx);
        Some(bar)
    }, |_, bar, window, cx| if let Some(mut bar) = bar { bar.paint(window, cx) }).absolute().inset_0()
}

fn body(store: &Entity<Store>, t: &store::Thread, talk: &Talk) -> AnyElement {
    let whole = |e: AnyElement| div().flex().flex_col().flex_1().min_h_0().p(T::S_4).child(e).into_any_element();
    if let Some(e) = &talk.error {
        let (k, m) = (t.key.clone(), talk.mark.clone());
        return whole(w::not_loaded("inbox-talk-failed", "this conversation", e, Some(w::act(move |_, cx| store::open_talk(&k, &m, cx)))).into_any_element());
    }
    if !talk.got || talk.seeking { return whole(div().flex().flex_1().items_center().justify_center().child(w::spinner(T::SPIN)).into_any_element()); }
    let (from, list_) = (store.clone(), talk.list.clone());
    div().relative().flex_1().w_full().min_h_0()
        .child(list(list_.clone(), move |i, window, cx| from.update(cx, |s, cx| {
            let (Some(t), Some(talk)) = (s.open().cloned(), s.talk.as_ref()) else { return div().into_any_element() };
            let n = talk.rows.len();
            let e = match talk.rows.get(i) {
                None => return div().into_any_element(),
                Some(Row::Older) => div().flex().justify_center().child(w::disabled(w::small_button("inbox-older", "Show older", Some(IconName::ChevronUp), w::Kind::Ghost), talk.older).on_click(|_, _, cx| store::older_now(cx))).into_any_element(),
                Some(Row::Msg(m)) => message(m, &t, talk.fresh.contains(&m.id), talk.mark == m.id, &s.pics, window, cx),
            };
            div().w_full().px(T::S_4).pt(if i == 0 { T::S_4 } else { T::S_3 }).when(i + 1 == n, |d| d.pb(T::S_4)).child(e).into_any_element()
        })).size_full())
        .child(over(&list_, store.clone())).into_any_element()
}

impl Render for Conversation {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("inbox-conv");
        let keys = keys(cx);
        let s = self.store.read(cx);
        let (Some(t), Some(talk)) = (s.open(), s.talk.as_ref()) else {
            return div().flex().size_full().when(!s.threads.is_empty(), |d| d.child(w::empty_state("Choose a conversation to read it").icon(Ico::Mail))).into_any_element();
        };
        let list = talk.list.clone();
        let mut page = w::view_page(ElementId::Name(format!("inbox-talk-{}", t.key).into())).alone(!s.beside).bar(head(s, t, cx)).body(body(&self.store, t, talk));
        if !s.beside { page = page.back(|_, cx| { store::back_to_list(cx); }); }
        div().size_full().track_focus(&keys).on_key_down(cx.listener(move |_, e: &KeyDownEvent, _, cx| {
            let Some(by) = by_key(&e.keystroke, list.viewport_bounds().size.height) else { return };
            cx.stop_propagation();
            match e.keystroke.key.as_str() {
                "end" => list.set_follow_mode(FollowMode::Tail),
                "home" => list.scroll_to(ListOffset::default()),
                _ => list.scroll_by(by),
            }
            cx.notify();
        })).child(page).into_any_element()
    }
}
