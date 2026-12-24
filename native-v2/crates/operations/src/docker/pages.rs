//! A view's page: its count line, then its rows in a virtual list (the
//! stacks in a tree, the engine in sections). Each is made once and kept, so
//! a view keeps its place; it asks the server only while it is drawn.

use super::{containers, fmt::Group, forwards, sizes, stacks, store::{self, Docker, Held, V}, system, things};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;

/// One item of the list.
#[derive(Clone)]
enum Item { Sum, Row(usize), Group(&'static Group, usize), End }

pub struct Page {
    hub: Entity<Docker>,
    held: Entity<Held>,
    v: V,
    list: ListState,
    items: Rc<Vec<Item>>,
    /// What each item is of: a changed list keeps the place of those it still has.
    keys: Vec<String>,
    scroll: ScrollHandle,
    tree: Option<Entity<w::Tree>>,
    watch: Option<w::Watch>,
    _subs: Vec<Subscription>,
}

impl Page {
    pub fn new(hub: Entity<Docker>, v: V, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let held = hub.read(cx).at(v).clone();
        let scroll = ScrollHandle::new();
        let mut subs = vec![cx.observe(&held, |p: &mut Page, _, cx| p.told(cx)), cx.observe(&hub, |_, _, cx| cx.notify())];
        // The forwards are on the containers' rows.
        if v == V::Containers { let f = hub.read(cx).at(V::Forwards).clone(); subs.push(cx.observe(&f, |_, _, cx| cx.notify())); }
        let tree = (v == V::Stacks).then(|| {
            let folds = hub.read(cx).kept.folds.iter().map(|(k, on)| (SharedString::from(format!("s:{k}")), *on)).collect();
            cx.new(|cx| {
                let mut t = w::Tree::new("Compose stacks", cx).in_scroll(&scroll)
                    .on_fold(|id, open, _, cx| { let k = id.trim_start_matches("s:").to_string(); store::keep(cx, |kept| { kept.folds.insert(k, open); }); })
                    .on_pick(|r, window, cx| if let Some(id) = r.id.strip_prefix("c:") { super::detail::open(id, window, cx); });
                t.set_folds(folds, cx);
                t
            })
        });
        let watch = v.every().map(|every| w::watch(every, window, cx, move |one, cx| store::load(v, Some(one), cx)));
        let mut p = Page { list: ListState::new(0, ListAlignment::Top, sizes::OVERDRAW), items: Rc::new(vec![]), keys: vec![], hub, held, v, scroll, tree, watch, _subs: subs };
        p.told(cx);
        p
    }

    fn told(&mut self, cx: &mut Context<Self>) {
        cx.notify();
        if let Some(t) = &self.tree { let rows = stacks::tree(self.held.read(cx)); return t.update(cx, |t, cx| t.set_rows(rows, cx)); }
        let h = self.held.read(cx);
        let mut items = vec![];
        if !h.shown.is_empty() {
            items.push(Item::Sum);
            if h.v == V::Forwards { for (g, at) in forwards::groups(h) { items.push(Item::Group(g, at.len())); items.extend(at.into_iter().map(Item::Row)); } }
            else { items.extend(h.shown.iter().copied().map(Item::Row)); }
            items.push(Item::End);
        }
        let rows = h.rows.as_deref().unwrap_or_default();
        let keys: Vec<String> = items.iter().map(|i| match i { Item::Sum => "sum".into(), Item::End => "end".into(), Item::Group(g, _) => format!("group:{}", g.state), Item::Row(i) => format!("row:{}", store::key_of(h.v, &rows[*i])) }).collect();
        // Only what came or went is laid out again.
        let (a, b) = (&self.keys, &keys);
        let head = a.iter().zip(b).take_while(|(x, y)| x == y).count();
        let tail = a[head..].iter().rev().zip(b[head..].iter().rev()).take_while(|(x, y)| x == y).count();
        if a.len() != b.len() || head < a.len() { self.list.splice(head..a.len() - tail, b.len() - tail - head); }
        (self.items, self.keys) = (Rc::new(items), keys);
    }

    /// Says that nothing is there, or that nothing matches ("" for a list with rows).
    fn nothing(h: &Held) -> Option<w::EmptyState> {
        if h.n()? > 0 { return h.shown.is_empty().then(|| w::empty_state(format!("Nothing matches “{}”", h.filter)).icon(Ico::Search)); }
        let e = |title: &str, body: &str| w::empty_state(title.to_string()).body(body.to_string());
        Some(match h.v {
            V::Containers => e("No containers", "Nothing has been created on this machine yet.").icon(Ico::Docker),
            V::Stacks => e("No Compose projects", "Projects started with docker compose show here, with their services.").icon(Ico::Layers),
            V::Images => e("No images", "Pull one, or build one, and it shows here.").icon(Ico::Archive)
                .action(w::primary("docker-pull", "Pull an image").icon(IconName::Download).on_click(|_, window, cx| things::ask_pull("", window, cx))),
            V::Volumes => e("No volumes", "").icon(Ico::HardDrive),
            V::Networks => e("No networks", "").icon(Ico::Network),
            V::Forwards => e("No forwards", "A forward reaches a port on this machine through Crundi, by name: for a container, or for anything else listening here.").icon(Ico::Globe)
                .action(w::primary("docker-add", "Add forward").icon(IconName::Plus).on_click(|_, window, cx| forwards::ask_add(0, None, String::new(), window, cx))),
            V::System => return None,
        })
    }
}

/// "7 containers · 3 running": the figures in `t1`.
fn sum_line(h: &Held) -> Option<Div> {
    let parts = match h.v { V::Containers => containers::sum(h), V::Stacks => stacks::sum(h), V::Forwards => forwards::sum(h), _ => things::sum(h) };
    let mut line = w::words("");
    for (i, (n, words)) in parts.iter().enumerate() {
        if i > 0 { line = line.text(" · "); }
        if !n.is_empty() { line = line.mono(n.clone()); }
        if !words.is_empty() { line = line.text(if n.is_empty() { words.clone() } else { format!(" {words}") }); }
    }
    (!parts.is_empty()).then(|| div().text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t3()).child(line.el(Some(T::t1()))))
}

fn group(g: &'static Group, n: usize, first: bool) -> Div {
    let s = w::sect(g.state, g.title).n(n);
    let s = if g.state == "orphaned" { s.right(w::small_button("docker-orphans", "Remove all", Some(IconName::Trash), w::Kind::Ghost).text_color(T::bad()).on_click(|_, window, cx| forwards::ask_remove_orphans(window, cx))) } else { s };
    // (`.dk-group`: 4 under the head, whose own margin is 8.)
    div().when(!first, |d| d.pt(T::S_4)).child(div().mb(-T::S_1).child(s))
        .when(!g.help.is_empty(), |d| d.child(div().mb(T::S_1).text_size(T::TX_DESC).line_height(relative(1.5)).text_color(T::t2()).child(g.help)))
}

/// The page's column, in the middle.
fn column(e: impl IntoElement) -> Div { div().flex().justify_center().w_full().px(T::S_4).child(div().w_full().max_w(T::PAGE_COL).min_w_0().child(e)) }

impl Render for Page {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("docker-list");
        let v = self.v;
        let h = self.held.read(cx);
        let (err, there) = (h.err.clone(), h.rows.is_some());
        let mark = self.watch.as_ref().map(|w| w.mark().into_any_element());
        let retry = Some(w::act(move |_: &mut Window, cx: &mut App| store::load(v, None, cx)));
        let mut page = w::view_page(v.key()).scroll(&self.scroll);
        // A read that failed leaves what was there, and says so over it.
        if let Some(e) = &err {
            let n = w::not_loaded("docker-err", v.label().to_lowercase(), e, retry).name(v.what()).icon(icon(v)).again(there);
            if there || matches!(e, w::LoadError::Said(_)) { page = page.notice(n) } else { page = page.body(full(n)) }
        }
        if !there {
            if err.is_none() { page = page.body(full(w::loading(format!("Loading the {}", if v == V::System { "engine".into() } else { v.label().to_lowercase() })))); }
        } else if let Some(e) = Self::nothing(h) {
            page = page.body(full(e));
        } else if let Some(t) = &self.tree {
            page = page.section(div().flex().flex_col().gap(T::S_2).children(sum_line(h)).child(t.clone()));
        } else if v == V::System {
            let s = self.hub.read(cx);
            for e in system::sections(h.all().next(), s.disk.as_ref(), s.wide(sizes::COLS_FROM)) { page = page.section(e); }
        } else {
            let (held, items) = (self.held.clone(), self.items.clone());
            let l = list(self.list.clone(), move |i, window, cx| {
                let Some(item) = items.get(i) else { return div().into_any_element() };
                match item {
                    Item::Sum => column(div().pt(T::S_4).pb(T::S_2).children(sum_line(held.read(cx)))).into_any_element(),
                    Item::Group(g, n) => column(group(g, *n, i == 1)).into_any_element(),
                    Item::End => div().h(T::S_4).into_any_element(),
                    Item::Row(at) => {
                        let Some(x) = held.read(cx).rows.as_ref().and_then(|r| r.get(*at)).cloned() else { return div().into_any_element() };
                        column(match v { V::Containers => containers::row(&x, window, cx), V::Forwards => forwards::row(&x, window, cx), _ => things::row(v, &x, window, cx) }).into_any_element()
                    }
                }
            });
            page = page.body(div().relative().flex_1().min_w_0().min_h_0().child(l.size_full()).children(bar_of(v, &self.list, window, cx)));
        }
        div().relative().size_full().children(mark).child(page)
    }
}

/// The thumb over a list longer than its room.
fn bar_of(v: V, l: &ListState, window: &mut Window, cx: &mut App) -> Option<AnyElement> {
    let (view, max, at) = (l.viewport_bounds().size.height, l.max_offset_for_scrollbar().y, -l.scroll_px_offset_for_scrollbar().y);
    let (me, to) = (window.current_view(), l.clone());
    w::scrollbar(v.key(), true, view.into(), (view + max).into(), at.into(), px(0.), window, cx, move |y, _, cx| {
        to.set_offset_from_scrollbar(point(px(0.), -px(y).clamp(px(0.), max)));
        cx.notify(me);
    })
}

/// In the page's place, filling it.
fn full(e: impl IntoElement) -> Div { div().flex().flex_col().flex_1().min_h_0().min_w_0().justify_center().child(e) }

fn icon(v: V) -> Ico { [Ico::Docker, Ico::Layers, Ico::Archive, Ico::HardDrive, Ico::Network, Ico::Globe, Ico::Server][v as usize] }
