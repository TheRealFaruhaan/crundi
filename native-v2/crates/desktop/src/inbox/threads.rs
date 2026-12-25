//! The bar over the tab, and the conversations at its left (`drawBar`, `drawList`).

use super::{sizes, store::{self, Store, Thread, Told}};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;

pub fn badge(n: i64) -> String { if n > 99 { "99+".into() } else { n.to_string() } }

/// A conversation's icon, where it has no project's picture.
fn icon_of(kind: &str) -> Ico { match kind { "chat" => Ico::MessageSquare, "project" => Ico::Folder, "cru" => Ico::Mic, "system" => Ico::Info, _ => Ico::Mail } }

/// The project's picture for a chat's and a project's conversation, else its icon.
pub fn lead(t: &Thread, cx: &App) -> AnyElement {
    if t.project.is_empty() || !matches!(t.kind.as_str(), "chat" | "project") { return w::ico(icon_of(&t.kind), T::IC).into_any_element(); }
    let (key, projects) = (t.project.to_lowercase(), crundi_shell::stores(cx).projects.read(cx));
    // (By its alias, or by its name, as the web's.)
    let p = projects.list.iter().find(|p| p.alias.to_lowercase() == key).or_else(|| projects.list.iter().find(|p| p.name.to_lowercase() == key));
    let name = p.map_or(t.project.as_str(), |p| if p.name.is_empty() { &p.alias } else { &p.name });
    w::project_pic(w::letters(name), p.and_then(|p| projects.icon_of(&p.alias)).map(ImageSource::from), w::Pic::S16).into_any_element()
}

// ─── The bar ───

pub struct Bar { store: Entity<Store>, _sub: Subscription }

impl Bar {
    pub fn new(store: Entity<Store>, cx: &mut Context<Self>) -> Self { Bar { _sub: cx.subscribe(&store, |_, _, t: &Told, cx| if t.has(Told::BAR) { cx.notify() }), store } }
}

impl Render for Bar {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("inbox-head");
        let s = self.store.read(cx);
        w::page_bar().text_size(T::TX).line_height(relative(T::LH))
            // It has no tab of its own that would say so.
            .child(div().flex_none().text_size(T::TX_BAR).font_weight(T::W_500).child("Inbox"))
            .when(s.unread > 0, |d| d.child(div().flex_none().text_size(T::TX_META).text_color(T::t3()).child(format!("{} unread", s.unread))))
            .child(w::bar_space())
            .when(s.unread > 0, |d| d.child(w::small_button("mark-all", "Mark all read", Some(IconName::Check), w::Kind::Ghost).on_click(|_, _, cx| store::read_all(cx))))
            .child(w::disabled(w::icon_button("inbox-refresh", IconName::RefreshCw, "Refresh"), s.refreshing).on_click(|_, _, cx| store::refresh(cx)))
    }
}

// ─── The conversations ───

pub struct Threads { store: Entity<Store>, shown: Vec<(String, String, usize)>, _subs: [Subscription; 2] }

impl Threads {
    pub fn new(store: Entity<Store>, cx: &mut Context<Self>) -> Self {
        // A project's picture or name came.
        let projects = crundi_shell::stores(cx).projects.clone();
        let shown = super::store::projects_shown(projects.read(cx));
        let seen = cx.observe(&projects, |this: &mut Self, p, cx| { let n = super::store::projects_shown(p.read(cx)); if n != this.shown { this.shown = n; cx.notify(); } });
        Threads { _subs: [cx.subscribe(&store, |_, _, t: &Told, cx| if t.has(Told::LIST) { cx.notify() }), seen], store, shown }
    }
}

/// What can be done with a conversation, from its row.
fn menu(t: &Thread) -> w::RowMenu {
    let (t, t2) = (t.clone(), t.clone());
    let named = t.title.clone();
    w::row_menu(ElementId::Name(format!("inbox-menu-{}", t.key).into()), &named, move |_| {
        let mut rows = vec![];
        if t.is_chat() { rows.push(w::MenuRow::item("chat", "Open chat").icon(IconName::MessageSquare)); }
        if t.unread > 0 { rows.push(w::MenuRow::item("read", "Mark read").icon(IconName::Check)); }
        rows.push(w::MenuRow::item("delete", "Delete").icon(IconName::Trash).danger());
        rows
    }, move |what, window, cx| match what.as_str() {
        "chat" => store::to_chat(&t2.chat, &t2.project),
        "read" => store::read_thread(&t2.key, cx),
        _ => store::ask_delete_thread(&t2.key, window, cx),
    }).tip(format!("More for {named}"))
}

fn row(s: &Store, t: &Rc<Thread>, window: &mut Window, cx: &mut App) -> AnyElement {
    let m = menu(t);
    let key = t.key.clone();
    let sel = s.beside && s.talk.as_ref().is_some_and(|o| o.key == t.key);
    // 4a: `w::lrow` keeps no room at its right and takes no picture: the "…" and the picture lie over it.
    let at = div().mr(sizes::MORE_ROOM).child(store::day(t.at)).into_any_element();
    let count = div().mr(sizes::MORE_ROOM).flex().items_center().h(sizes::COUNT_H).when(t.unread > 0, |d| d.child(w::count(badge(t.unread)))).into_any_element();
    let mut r = w::lrow("open", t.title.clone()).sub(if t.last.is_empty() { " ".to_string() } else { t.last.clone() }).quiet(t.unread == 0).sel(sel).rt(at, count).on(move |window, cx| open(&key, window, cx));
    if t.kind == "chat" { r = r.note(t.subtitle.clone()); }
    if let Some(k) = s.keys.get(&t.key) { r = r.keys(k); }
    let line = div().id(ElementId::Name(format!("inbox-thread-{}", t.key).into())).w_full().min_w_0().child(r)
        .child(div().absolute().left(T::S_2).top_0().bottom_0().w(T::PIC_16).flex().items_center().justify_center().text_color(T::t3()).child(lead(t, cx)))
        .child(div().absolute().right(sizes::MORE_R).top_0().bottom_0().flex().items_center().child(m.button(window, cx)));
    m.on(line, window, cx).into_any_element()
}

/// Its row was pressed: it opens, and the keys go into it (alone, its own page takes them).
fn open(key: &str, window: &mut Window, cx: &mut App) {
    store::open_talk(key, "", cx);
    if store::read(cx, |s| s.beside) { super::thread::take_keys(window, cx); }
}

/// In the list's place: why there is none.
fn state(s: &Store) -> Option<AnyElement> {
    if !s.threads.is_empty() { return None; }
    Some(if !s.supported {
        w::empty_state("This server does not support the inbox").icon(Ico::Mail).body("Update the server to use it.").into_any_element()
    } else if let Some(e) = &s.error {
        w::not_loaded("inbox-failed", "the inbox", e, Some(w::act(|_, cx| store::load_now(cx)))).into_any_element()
    } else if s.loaded {
        w::empty_state("Nothing here yet").icon(Ico::Mail).body("Messages, pictures and files from your chats land here, with questions, alerts and reports.").into_any_element()
    } else {
        div().flex().flex_1().items_center().justify_center().child(w::spinner(T::SPIN)).into_any_element()
    })
}

impl Render for Threads {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("inbox-threads");
        let s = self.store.read(cx);
        let root = div().relative().flex().flex_col().size_full().min_h_0().text_color(T::t1());
        if let Some(e) = state(s) { return root.p(T::S_2).child(e); }
        let (n, scroll, store) = (s.threads.len(), s.scroll.clone(), self.store.clone());
        root.child(uniform_list("inbox-list", n, move |range, window, cx| store.update(cx, |s, cx| range.filter_map(|i| s.threads.get(i).cloned()).map(|t| row(s, &t, window, cx)).collect::<Vec<_>>()))
                .track_scroll(&scroll).size_full().p(T::S_2))
            .child(w::bar_over_list("inbox-list-y", &scroll))
    }
}
