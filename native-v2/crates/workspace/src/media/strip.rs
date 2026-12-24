//! An idea's or a card's media in its details: squares of 56 that wrap, then
//! Attach (the web's `CrundiMedia.strip`). It reads its own list and hears
//! the media event as the tab does.

use super::*;

pub struct Strip { store: Entity<Store>, items: Vec<Value>, tiles: Tiles, seen: Seen, attach: w::Act, shows: Option<Subscription>, _subs: Vec<Subscription> }

/// The strip of what `link` has (`{ type: "node", nodeId }`, `{ type: "task",
/// taskId }`). Attach opens its media in the dialog; `on_attach` for another way.
pub fn strip(link: Value, cx: &mut App) -> Entity<Strip> {
    let st = store::store(list_url("", Some(&link)), cx);
    let v = cx.new(|cx| {
        let subs = vec![cx.observe(&st, |m: &mut Strip, _, cx| m.derive(cx)), cx.subscribe(&st, |m, st, _: &store::Moved, cx| if m.seen.now() && st.read(cx).stale { st.update(cx, |s, cx| s.load(cx)); })];
        let title = match link.get("type").and_then(|t| t.as_str()) { Some("node") => "Idea media", Some("todo") => "Subtask media", _ => "Card media" };
        let attach = w::act(move |_, cx| dialog::open(title, dialog::About { target: Some(link.clone()), upload_link: Some(link.clone()), ..Default::default() }, None, None, cx));
        let mut m = Strip { store: st, items: vec![], tiles: Tiles::default(), seen: Seen::default(), attach, shows: None, _subs: subs };
        m.derive(cx);
        m
    });
    v.update(cx, |m, cx| m.store.update(cx, |s, cx| s.load(cx)));
    v
}

impl Strip {
    pub fn on_attach(&mut self, f: impl Fn(&mut Window, &mut App) + 'static) { self.attach = w::act(f); }

    /// (What it showed stays when a load fails: the details have no room for more.)
    fn derive(&mut self, cx: &mut Context<Self>) {
        if let Some(i) = self.store.read(cx).items.clone() { if *i != self.items { self.items = (*i).clone(); self.tiles.put(&self.items, false, cx); cx.notify(); } }
    }

    pub fn open(&mut self, id: &str, cx: &mut Context<Self>) {
        let at = self.items.iter().position(|i| s(i, "id") == id).unwrap_or(0);
        viewer::open(self.items.iter().map(|i| look_at(i, None)).collect(), at, None, cx);
    }

    pub fn names(&self) -> Vec<String> { self.items.iter().map(name_of).collect() }
}

impl Render for Strip {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("media-strip");
        self.seen.here(window, cx);
        if self.shows.is_none() { self.shows = Some(cx.observe_window_visibility(window, |m, v, _, cx| { m.seen.window(v.is_visible()); if m.seen.now() && m.store.read(cx).stale { m.store.update(cx, |s, cx| s.load(cx)); } })); }
        if self.store.read(cx).stale { let st = self.store.clone(); cx.defer(move |cx| st.update(cx, |s, cx| if s.stale { s.load(cx) })); }
        let whose = Whose::Strip(cx.entity().downgrade());
        let tiles: Vec<AnyElement> = self.items.iter().map(|it| self.tiles.view(it, whose.clone(), false, false, false, window, cx).cached(StyleRefinement::default().flex_none().size(SQUARE)).into_any_element()).collect();
        let attach = self.attach.clone();
        div().id("media-strip").w_full().min_w_0().flex().flex_wrap().items_center().gap(T::S_2).role(Role::List).aria_label("Media").children(tiles)
            .child(w::tip(div().id("media-attach-tip").flex_none().child(attach_button(attach)), "Attach files"))
    }
}

/// Crundi's paperclip is no `IconName` of the kit: it is the button's own child.
fn attach_button(attach: w::Act) -> impl IntoElement { w::small_button("media-attach", "Attach", Some(IconName::Paperclip), w::Kind::Default).on_click(move |_, window, cx| attach(window, cx)) }
