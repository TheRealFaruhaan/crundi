//! The one media viewer (docs/build/redesign-8-4b.md 10.3; the web's
//! `CrundiMedia.view`, app/vendor/crundi-media.js): the whole window on
//! `bg0`, over the dialogs. Its bar has the name, the size and where the
//! thing is linked, Previous, "2 of 6", Next, Download and Close; under it
//! the thing itself. A picture is a `w::ZoomView`; a PDF, a video and a
//! sound are pages of the browser host (`set_page_host`), made when they are
//! shown and let go when they are passed; a sound is first its card, when
//! one is set (`set_sound_host`: Media's, the web's `soundCard`), and its
//! page only when this PC cannot play it; anything else says that it cannot
//! be shown here.
//!
//! Who opens it gives the list, and how each picture is read (`Item::load`):
//! the viewer never asks for a list of its own. Left and Right go through
//! the list, round its ends. Esc closes the viewer alone, and the keys go
//! back to where they were; then `back` runs.
//!
//! It is one entity, drawn by the shell over everything but the PC lock and
//! Cru (`register_top_overlay`); opening it draws nothing under it.

use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::FocusTrapElement as _;
use serde_json::{json, Value};
use std::{rc::Rc, sync::Arc, time::Duration};

pub use crundi_widgets::Act;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind { Picture, Video, Sound, Pdf, Other }

impl Kind {
    /// As the server's items name it.
    pub fn of(kind: &str) -> Kind { match kind { "image" => Kind::Picture, "video" => Kind::Video, "audio" => Kind::Sound, "pdf" => Kind::Pdf, _ => Kind::Other } }
    pub fn icon(self) -> Ico { match self { Kind::Picture => Ico::Image, Kind::Video => Ico::Film, Kind::Sound => Ico::Music, Kind::Pdf => Ico::FileText, Kind::Other => Ico::File } }
    fn page(self) -> bool { matches!(self, Kind::Video | Kind::Sound | Kind::Pdf) }
}

/// A picture as it is drawn. `own`: its size where that is not its pixels'
/// (a vector picture is drawn at more than it says).
#[derive(Clone)]
pub struct Pic { pub image: Arc<RenderImage>, pub own: Option<(f32, f32)> }

/// What a picture's reader is handed: call it once, with the picture or None.
pub type Done = Box<dyn FnOnce(Option<Pic>, &mut App)>;
pub type Load = Rc<dyn Fn(Done, &mut App)>;

/// Where a thing is linked: "Card: Ship 1.23", and going there (its tip, and
/// how); None: what it was linked to is gone.
#[derive(Clone)]
pub struct Linked { pub icon: Ico, pub text: SharedString, pub go: Option<(SharedString, Act)> }

/// One thing to look at.
#[derive(Clone)]
pub struct Item {
    /// Names it among the others: a page's frame is kept by it.
    pub key: SharedString,
    pub kind: Kind,
    pub name: SharedString,
    /// Its ending, without the dot ("zip"; "" for none).
    pub ext: SharedString,
    /// In bytes; None: not known.
    pub size: Option<i64>,
    pub linked: Option<Linked>,
    /// Reads a picture.
    pub load: Option<Load>,
    /// A page's address (a PDF, a video, a sound), asked as it is shown: it carries the sign-in of that moment.
    pub url: Option<Rc<dyn Fn(&App) -> String>>,
    /// Download; None: no button.
    pub save: Option<Act>,
    /// Open in the system's program (downloads::open: no sign-in in any
    /// address), where nothing here shows it; None: no button.
    pub open: Option<Act>,
}

impl Item {
    fn size_words(&self) -> String { self.size.map(crundi_core::files::size).unwrap_or_default() }
    /// Can it be shown at all?
    fn shows(&self) -> bool { match self.kind { Kind::Picture => self.load.is_some(), Kind::Other => false, _ => self.url.is_some() } }
}

/// Reads a picture off the server, away from the UI.
pub fn from_server(path: String, ext: String) -> Load {
    Rc::new(move |done, cx| {
        let Some(api) = crate::api(cx) else { return done(None, cx) };
        let (path, ext, svg) = (path.clone(), ext.clone(), cx.svg_renderer());
        crate::run(cx, move || match api.get_bytes(&path) { Ok((200, b)) => decode(b, &ext, svg), _ => None }, done);
    })
}

/// What a picture file is, by its first bytes, or its ending where they do not say.
pub fn format_of(b: &[u8], ext: &str) -> Option<ImageFormat> {
    Some(match b {
        [0x89, b'P', b'N', b'G', ..] => ImageFormat::Png,
        [0xff, 0xd8, ..] => ImageFormat::Jpeg,
        [b'G', b'I', b'F', b'8', ..] => ImageFormat::Gif,
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => ImageFormat::Webp,
        [b'B', b'M', ..] => ImageFormat::Bmp,
        [0, 0, 1, 0, ..] => ImageFormat::Ico,
        _ if ext.trim_start_matches('.').eq_ignore_ascii_case("svg") => ImageFormat::Svg,
        _ => return None,
    })
}

/// A picture file, whole (every frame of a moving one). Slow: off the UI thread.
pub fn decode(b: Vec<u8>, ext: &str, svg: SvgRenderer) -> Option<Pic> {
    let f = format_of(&b, ext)?;
    let image = Image::from_bytes(f, b).to_image_data(svg).ok()?;
    let own = (f == ImageFormat::Svg).then(|| { let s = image.size(0); (i32::from(s.width) as f32 / SMOOTH_SVG_SCALE_FACTOR, i32::from(s.height) as f32 / SMOOTH_SVG_SCALE_FACTOR) });
    Some(Pic { image, own })
}

// ─── The pages' host ───

type PageHost = Rc<dyn Fn(&str, &str, &mut Window, &mut App) -> AnyElement>;
struct Pages(PageHost);
impl Global for Pages {}

/// Who draws a page: `f(key, url)` fills the box it is put in, keeps its
/// view by `key` while it is drawn, and lets it go when it no longer is.
pub fn set_page_host(cx: &mut App, f: impl Fn(&str, &str, &mut Window, &mut App) -> AnyElement + 'static) { cx.set_global(Pages(Rc::new(f))); }

struct PagesLive(fn(&App) -> bool);
impl Global for PagesLive {}

/// Whether the page host can draw a page now (the browser built in and
/// able to start). Not live: a PDF, a video or a sound says it cannot be
/// shown here, with Open and Download, from the first one on. Not set: live.
pub fn set_pages_live(cx: &mut App, f: fn(&App) -> bool) { cx.set_global(PagesLive(f)); }
fn pages_live(cx: &App) -> bool { cx.try_global::<PagesLive>().is_none_or(|l| (l.0)(cx)) }

// ─── The sounds' host ───

/// What the sound host made of a sound: its card, its page (this PC cannot
/// play it), or neither (no page either: it says so, with Download).
pub enum Sounded { Card(AnyElement), Page, Cannot }

type SoundHost = Rc<dyn Fn(&Item, &mut Window, &mut App) -> Sounded>;
struct Sounds(SoundHost, Rc<dyn Fn(&mut App)>);
impl Global for Sounds {}

/// Who plays a sound: `draw(item)` gives its card (kept by the item's key
/// while it is drawn), and `let_go` stops and drops it when the viewer passes
/// it or closes.
pub fn set_sound_host(cx: &mut App, draw: impl Fn(&Item, &mut Window, &mut App) -> Sounded + 'static, let_go: impl Fn(&mut App) + 'static) {
    cx.set_global(Sounds(Rc::new(draw), Rc::new(let_go)));
}

// ─── The viewer ───

/// What the stage has of a picture.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Stage { Wait, Slow, Here, Cannot }

/// How long a picture may take before the spinner shows.
const SLOW: Duration = Duration::from_millis(200);

pub struct Viewer {
    list: Vec<Item>,
    at: usize,
    open: bool,
    stage: Stage,
    /// Each showing's number: a picture that comes after another was gone to is dropped.
    turn: u64,
    /// The page's address, for as long as it is shown.
    url: String,
    /// Where the keys were, and what else to do when it closes.
    from: Option<FocusHandle>,
    back: Option<Act>,
    focus: FocusHandle,
    /// Round the thing itself: a page has the keys when this has them.
    stage_focus: FocusHandle,
    zoom: Entity<w::ZoomView>,
    slow: Option<Task<()>>,
    /// The sound host drew its card on the last frame (the driver's "card").
    card: std::cell::Cell<bool>,
}

struct Handle(Entity<Viewer>);
impl Global for Handle {}

/// The viewer, once `init` made it.
pub fn viewer(cx: &App) -> Option<Entity<Viewer>> { cx.try_global::<Handle>().map(|h| h.0.clone()) }

/// Its layer over the window. The shell takes its layers when it is made, so
/// this belongs in an area's init; a second call changes nothing.
pub fn init(cx: &mut App) {
    if cx.has_global::<Handle>() { return; }
    let v = cx.new(|cx| Viewer { list: vec![], at: 0, open: false, stage: Stage::Wait, turn: 0, url: String::new(), from: None, back: None,
        focus: cx.focus_handle(), stage_focus: cx.focus_handle(), zoom: cx.new(w::ZoomView::new), slow: None, card: Default::default() });
    cx.set_global(Handle(v.clone()));
    crate::register_top_overlay(cx, v.into());
}

/// Show `items[at]`. `back` runs once it is closed, after the keys went back
/// to where they were. Opened again while it is open, it shows the new list.
pub fn open(items: Vec<Item>, at: usize, back: Option<Act>, cx: &mut App) {
    let Some(v) = viewer(cx).filter(|_| !items.is_empty()) else { return };
    v.update(cx, |v, cx| {
        v.at = at.min(items.len() - 1);
        (v.list, v.back) = (items, back);
        let first = !std::mem::replace(&mut v.open, true);
        v.show(cx);
        cx.defer(move |cx| in_window(cx, move |window, cx| {
            let Some(v) = viewer(cx).filter(|v| v.read(cx).open) else { return };
            if first { let from = window.focused(cx); v.update(cx, |v, _| v.from = from); }
            v.update(cx, |v, cx| v.take_keys(window, cx));
        }));
    });
}

pub fn is_open(cx: &App) -> bool { viewer(cx).is_some_and(|v| v.read(cx).open) }

/// Close it, as Esc does.
pub fn close(window: &mut Window, cx: &mut App) {
    let Some(v) = viewer(cx).filter(|v| v.read(cx).open) else { return };
    let (from, back) = v.update(cx, |v, cx| { v.shut(cx); (v.from.take(), v.back.take()) });
    if let (Some(f), false) = (from, w::keys_held()) { f.focus(window, cx); }
    if let Some(b) = back { b(window, cx); }
}

/// Close it with nothing after it (the sign-in ended).
pub fn drop_it(cx: &mut App) {
    if let Some(v) = viewer(cx).filter(|v| v.read(cx).open) { v.update(cx, |v, cx| { v.shut(cx); (v.from, v.back) = (None, None); }); }
}

fn in_window(cx: &mut App, f: impl FnOnce(&mut Window, &mut App) + 'static) {
    let Some(win) = cx.active_window().or_else(|| cx.windows().first().copied()) else { return };
    let _ = win.update(cx, move |_, window, cx| f(window, cx));
}

/// The driver's: what it shows (null when closed).
pub fn props(cx: &App) -> Value {
    let Some(v) = viewer(cx).filter(|v| v.read(cx).open) else { return Value::Null };
    let v = v.read(cx);
    let Some(it) = v.list.get(v.at) else { return Value::Null };
    json!({ "at": v.at, "of": v.list.len(), "name": it.name, "kind": format!("{:?}", it.kind).to_lowercase(), "size": it.size_words(), "linked": it.linked.as_ref().map(|l| l.text.to_string()),
        "stage": if it.shows() && it.kind == Kind::Sound && v.card.get() { "card" } else if it.shows() { if it.kind.page() { if pages_live(cx) { "page" } else { "none" } } else { match v.stage { Stage::Here => "picture", Stage::Cannot => "none", _ => "loading" } } } else { "none" },
        "open": it.open.is_some() })
}

/// The driver's presses: "next", "previous", "download", "open", "link", "close".
pub fn act(name: &str, window: &mut Window, cx: &mut App) -> bool {
    let Some(v) = viewer(cx).filter(|v| v.read(cx).open) else { return false };
    match name {
        "next" => v.update(cx, |v, cx| v.step(1, window, cx)),
        "previous" => v.update(cx, |v, cx| v.step(-1, window, cx)),
        "download" => { let save = v.read(cx).now().and_then(|i| i.save.clone()); if let Some(f) = save { f(window, cx) } }
        "open" => { let open = v.read(cx).now().and_then(|i| i.open.clone()); if let Some(f) = open { f(window, cx) } }
        "link" => follow(window, cx),
        "close" => close(window, cx),
        _ => return false,
    }
    true
}

/// The link in the bar: the viewer closes, then the client goes there.
fn follow(window: &mut Window, cx: &mut App) {
    let Some(go) = viewer(cx).and_then(|v| v.read(cx).now().and_then(|i| i.linked.as_ref()?.go.clone())) else { return };
    close(window, cx);
    (go.1)(window, cx);
}

impl Viewer {
    fn now(&self) -> Option<&Item> { self.list.get(self.at).filter(|_| self.open) }

    /// The one before or after, round the ends.
    fn step(&mut self, by: isize, window: &mut Window, cx: &mut Context<Self>) {
        let n = self.list.len() as isize;
        if n < 2 { return; }
        self.at = (self.at as isize + by).rem_euclid(n) as usize;
        // The keys stay on a button that has them, and go with the thing otherwise.
        let on_a_button = self.focus.contains_focused(window, cx) && !self.focus.is_focused(window) && !self.stage_focus.contains_focused(window, cx);
        self.show(cx);
        if !on_a_button { self.take_keys(window, cx); }
    }

    fn take_keys(&self, window: &mut Window, cx: &mut App) {
        if w::keys_held() { return; }
        // A picture is zoomed and moved by the keys; anything else leaves them to Left and Right.
        if self.now().is_some_and(|i| i.kind == Kind::Picture && i.shows()) && self.stage != Stage::Cannot { self.zoom.clone().update(cx, |z, cx| z.focus(window, cx)) } else { self.focus.focus(window, cx) }
    }

    /// The item at `at` on the stage: what was there goes (a page with its sound).
    fn show(&mut self, cx: &mut Context<Self>) {
        cx.notify();
        if let Some(go) = cx.try_global::<Sounds>().map(|s| s.1.clone()) { go(cx); }
        self.turn += 1;
        self.slow = None;
        self.url.clear();
        self.zoom.update(cx, |z, cx| { z.set(None, "", cx); z.own_size(None, cx); });
        let Some(it) = self.now().cloned() else { return };
        self.stage = Stage::Wait;
        if it.kind.page() { self.url = it.url.as_ref().map(|f| f(cx)).unwrap_or_default(); }
        let (Kind::Picture, Some(load)) = (it.kind, it.load) else { return };
        let (me, turn, name) = (cx.weak_entity(), self.turn, it.name);
        self.slow = Some(cx.spawn(async move |me: WeakEntity<Self>, cx: &mut AsyncApp| {
            cx.background_executor().timer(SLOW).await;
            let _ = me.update(cx, |v, cx| if v.stage == Stage::Wait { v.stage = Stage::Slow; cx.notify(); });
        }));
        cx.defer(move |cx| load(Box::new(move |pic, cx| { let _ = me.update(cx, |v, cx| {
            if v.turn != turn { return; }
            v.slow = None;
            v.stage = if pic.is_some() { Stage::Here } else { Stage::Cannot };
            if let Some(p) = pic { v.zoom.update(cx, |z, cx| { z.set(Some(p.image), name, cx); z.own_size(p.own, cx); }); }
            cx.notify();
        }); }), cx));
    }

    fn shut(&mut self, cx: &mut Context<Self>) {
        self.open = false;
        self.show(cx);
        self.list.clear();
    }

    /// Before anything in it hears a key: Esc closes; Left and Right go on
    /// from a PDF, whose page would keep them. A video's and a sound's own
    /// Left and Right seek, so they stay with the page that has the keys.
    fn first(&mut self, e: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        if w::keys_held() || e.keystroke.modifiers.modified() { return; }
        match e.keystroke.key.as_str() {
            "escape" => { cx.stop_propagation(); window.defer(cx, close); }
            k @ ("left" | "right") if self.now().is_some_and(|i| i.kind == Kind::Pdf) => { cx.stop_propagation(); self.step(if k == "left" { -1 } else { 1 }, window, cx); }
            _ => {}
        }
    }

    /// Left and Right that nothing in it took (a zoomed picture moves by them).
    fn last(&mut self, e: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        if w::keys_held() || e.keystroke.modifiers.modified() { return; }
        let plays = self.now().is_some_and(|i| matches!(i.kind, Kind::Video | Kind::Sound)) && self.stage_focus.contains_focused(window, cx);
        let by = match e.keystroke.key.as_str() { "left" => -1, "right" => 1, _ => return };
        if !plays { cx.stop_propagation(); self.step(by, window, cx); }
    }

    fn bar(&self, it: &Item, cx: &mut Context<Self>) -> Div {
        let (size, many) = (it.size_words(), self.list.len() > 1);
        let line = div().flex().items_center().gap(T::S_2).min_w_0().text_size(T::TX_META).line_height(relative(LH_BAR)).text_color(T::t3()).whitespace_nowrap();
        let line = line.when(!size.is_empty(), |d| d.child(div().flex_none().font_family(T::MONO_DS).child(size.clone())))
            .when(!size.is_empty() && it.linked.is_some(), |d| d.child("\u{b7}"))
            .when_some(it.linked.clone(), |d, l| {
                let words = |d: Stateful<Div>| d.flex().items_center().gap(T::S_1).min_w_0().child(div().flex().flex_none().child(w::ico(l.icon, T::IC_CHEV))).child(w::find::mark(l.text.clone())).child(div().min_w_0().truncate().child(l.text.clone()));
                match l.go.clone() {
                    None => d.child(words(div().id("viewer-link"))),
                    Some((tip, _)) => d.child(w::tip(words(div().id("viewer-link")).relative().rounded(T::R_KEY).text_color(T::t2()).cursor_pointer().tab_index(0).role(Role::Button).aria_label(l.text.clone())
                        .hover(|s| s.text_color(T::t1())).focus_visible(|s| s.text_color(T::t1()).underline())
                        .on_click(|_, window, cx| window.defer(cx, follow)), tip)),
                }
            });
        w::page_bar().gap(T::S_2).pr(T::S_2)
            .child(div().flex().flex_col().flex_1().min_w_0()
                .child(div().relative().truncate().text_size(T::TX).line_height(relative(LH_BAR)).font_weight(T::W_500).text_color(T::t1()).child(w::find::mark(it.name.clone())).child(it.name.clone()))
                .child(line))
            .when(many, |d| d.child(div().flex().flex_none().items_center().gap(T::S_05)
                .child(w::icon_button("viewer-previous", IconName::ChevronLeft, "Previous").on_click(cx.listener(|v, _, window, cx| v.step(-1, window, cx))))
                .child(div().min_w(COUNT_W).text_align(TextAlign::Center).font_family(T::MONO_DS).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).whitespace_nowrap().child(format!("{} of {}", self.at + 1, self.list.len())))
                .child(w::icon_button("viewer-next", IconName::ChevronRight, "Next").on_click(cx.listener(|v, _, window, cx| v.step(1, window, cx))))))
            .when_some(it.save.clone(), |d, save| d.child(w::small_button("viewer-download", "Download", Some(IconName::Download), w::Kind::Default).on_click(move |_, window, cx| save(window, cx))))
            .child(w::icon_button("viewer-close", IconName::X, "Close").on_click(|_, window, cx| window.defer(cx, close)))
    }

    fn body(&self, it: &Item, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        if it.shows() && it.kind == Kind::Picture && self.stage != Stage::Cannot {
            return div().size_full().flex().child(self.zoom.clone())
                .when(self.stage == Stage::Slow, |d| d.child(div().absolute().inset_0().flex().items_center().justify_center().child(w::spinner(T::SPINNER)))).into_any_element();
        }
        // A sound's card (`.md-v__aud`), when this PC plays it.
        let sounded = cx.try_global::<Sounds>().map(|s| s.0.clone()).filter(|_| it.kind == Kind::Sound && it.shows()).map(|f| f(it, window, cx));
        self.card.set(matches!(sounded, Some(Sounded::Card(_))));
        if let Some(Sounded::Card(card)) = sounded {
            return div().w(SOUND_W).max_w_full().mx(T::S_4).flex().flex_col().items_center().child(card).into_any_element();
        }
        let no_page = matches!(sounded, Some(Sounded::Cannot));
        if let Some(host) = cx.try_global::<Pages>().map(|p| p.0.clone()).filter(|_| it.shows() && it.kind.page() && !no_page && pages_live(cx)) {
            let page = host(&format!("viewer-{}", it.key), &self.url, window, cx);
            let area = div().relative().overflow_hidden();
            return match it.kind {
                Kind::Pdf => area.size_full(),
                Kind::Sound => area.w(SOUND_W).max_w_full().mx(T::S_4).h(T::WS_ML_AUDIO_H).rounded(T::R_CTL),
                _ => return div().size_full().p(T::S_6).child(area.size_full().rounded(T::R_CTL).child(page)).into_any_element(),
            }.child(page).into_any_element();
        }
        // Nothing here draws it.
        let why = if it.kind == Kind::Picture && it.shows() { "It is not a picture this client can draw" } else if it.kind.page() && it.shows() { "It opens in the system's program" } else { "" };
        let bits: Vec<String> = [why.to_string(), it.ext.to_string(), it.size_words()].into_iter().filter(|b| !b.is_empty()).collect();
        let e = w::empty_state("This file cannot be shown here").icon(it.kind.icon()).body(bits.join(", "));
        let e = match it.open.clone() { Some(open) => e.action(w::button("viewer-open", "Open").icon(IconName::ExternalLink).on_click(move |_, window, cx| open(window, cx))), None => e };
        match it.save.clone() { Some(save) => e.action(w::button("viewer-get", "Download").icon(IconName::Download).on_click(move |_, window, cx| save(window, cx))), None => e }.into_any_element()
    }
}

/// The bar's two lines (`.md-v__n`, `.md-v__s`), its count (`.md-v__c`), and a sound's box (`.md-v__aud`).
const LH_BAR: f32 = 1.4;
const COUNT_W: Pixels = px(52.);
const SOUND_W: Pixels = px(480.);

impl Render for Viewer {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("viewer");
        let Some(it) = self.now().cloned() else { return div().into_any_element() };
        let vp = window.viewport_size();
        let root = div().id("viewer").occlude().w(vp.width).h(vp.height).flex().flex_col().bg(T::bg0()).text_color(T::t1()).font(crundi_theme::ui_font())
            .role(Role::Dialog).aria_label(it.name.clone())
            .capture_key_down(cx.listener(Self::first)).on_key_down(cx.listener(Self::last))
            // What is under it is out of sight.
            .child(w::find::cover())
            .child(self.bar(&it, cx))
            .child(div().relative().flex().flex_1().items_center().justify_center().min_w_0().min_h_0().overflow_hidden().track_focus(&self.stage_focus).child(self.body(&it, window, cx)))
            // Tab goes round in it; it takes the keys itself too.
            .focus_trap("viewer-trap", &self.focus);
        // Over the dialogs (overlay.rs, 1) and their questions (2, drawn before it); the PC lock and Cru are 3.
        deferred(anchored().position(point(px(0.), px(0.))).child(root)).with_priority(2).into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use std::cell::RefCell;

    /// A window with something that has the keys, and the viewer over it as the shell draws it.
    struct Under { focus: FocusHandle, keys: Rc<RefCell<Vec<String>>> }
    impl Render for Under {
        fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            let keys = self.keys.clone();
            div().size_full().track_focus(&self.focus).on_key_down(move |e, _, _| keys.borrow_mut().push(e.keystroke.key.clone())).children(viewer(cx))
        }
    }

    type Waiting = Rc<RefCell<Vec<(SharedString, Done)>>>;
    fn item(name: &str, kind: Kind, wait: &Waiting) -> Item {
        let (name, wait) = (SharedString::from(name.to_string()), wait.clone());
        Item { key: name.clone(), kind, name: name.clone(), ext: "".into(), size: Some(2048), linked: None, load: Some(Rc::new(move |done, _| wait.borrow_mut().push((name.clone(), done)))), url: Some(Rc::new(|_| "http://127.0.0.1/x".into())), save: None, open: None }
    }
    fn a_pic() -> Option<Pic> { Some(Pic { image: Arc::new(RenderImage::new(vec![image::Frame::new(image::RgbaImage::new(2, 2))])), own: None }) }

    fn start(cx: &mut TestAppContext) -> (Entity<Under>, Waiting, &mut VisualTestContext) {
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crundi_widgets::init(cx); init(cx); });
        let (u, cx) = cx.add_window_view(|window, cx| { let focus = cx.focus_handle(); focus.focus(window, cx); Under { focus, keys: Rc::default() } });
        (u, Rc::default(), cx)
    }
    fn at(cx: &mut VisualTestContext) -> (Option<u64>, String) { cx.update(|_, cx| { let p = props(cx); (p["at"].as_u64(), p["stage"].as_str().unwrap_or("").to_string()) }) }

    #[gpui::test]
    fn left_and_right_go_round_and_esc_closes_it_alone(cx: &mut TestAppContext) {
        let (u, wait, cx) = start(cx);
        let backs = Rc::new(RefCell::new(0));
        let (b, w2) = (backs.clone(), wait.clone());
        cx.update(|_, cx| open(vec![item("a.png", Kind::Picture, &w2), item("b.zip", Kind::Other, &w2), item("c.png", Kind::Picture, &w2)], 0, Some(w::act(move |_, _| *b.borrow_mut() += 1)), cx));
        cx.run_until_parked();
        assert_eq!(at(cx), (Some(0), "loading".into()));
        cx.simulate_keystrokes("left");
        assert_eq!(at(cx), (Some(2), "loading".into()));
        // The first one's picture comes only now: it is not shown in the place of the third.
        let (name, done) = wait.borrow_mut().remove(0);
        assert_eq!(name, "a.png");
        cx.update(|_, cx| done(a_pic(), cx));
        assert_eq!(at(cx), (Some(2), "loading".into()));
        let (_, done) = wait.borrow_mut().remove(0);
        cx.update(|_, cx| done(a_pic(), cx));
        cx.run_until_parked();
        assert_eq!(at(cx), (Some(2), "picture".into()));
        cx.simulate_keystrokes("right right");
        assert_eq!(at(cx), (Some(1), "none".into()), "a file it cannot show");
        assert!(u.read_with(cx, |u, _| u.keys.borrow().is_empty()), "nothing under it heard a key");
        cx.simulate_keystrokes("escape");
        cx.run_until_parked();
        assert_eq!((at(cx).0, *backs.borrow()), (None, 1));
        cx.simulate_keystrokes("x");
        assert_eq!(*u.read_with(cx, |u, _| u.keys.clone()).borrow(), ["x"], "the keys are back, and Esc went no further");
    }

    #[gpui::test]
    fn a_picture_that_is_none_says_so_and_a_page_is_let_go(cx: &mut TestAppContext) {
        let (_u, wait, cx) = start(cx);
        let drawn: Rc<RefCell<Vec<String>>> = Rc::default();
        let d = drawn.clone();
        cx.update(|_, cx| set_page_host(cx, move |key, _, _, _| { d.borrow_mut().push(key.to_string()); div().into_any_element() }));
        let w2 = wait.clone();
        cx.update(|_, cx| open(vec![item("film.mp4", Kind::Video, &w2), item("not.png", Kind::Picture, &w2)], 0, None, cx));
        cx.run_until_parked();
        assert_eq!((at(cx), drawn.borrow().last().cloned()), ((Some(0), "page".into()), Some("viewer-film.mp4".into())));
        cx.simulate_keystrokes("right");
        cx.run_until_parked();
        drawn.borrow_mut().clear();
        let (_, done) = wait.borrow_mut().remove(0);
        cx.update(|_, cx| done(None, cx));
        cx.run_until_parked();
        assert_eq!((at(cx), drawn.borrow().len()), ((Some(1), "none".into()), 0), "the film is drawn no more");
    }

    /// With no browser to draw it, a PDF says so with Open from the first
    /// one on: no page is made for it.
    #[gpui::test]
    fn with_no_browser_a_page_says_so_with_open_at_once(cx: &mut TestAppContext) {
        let (_u, wait, cx) = start(cx);
        let drawn: Rc<RefCell<Vec<String>>> = Rc::default();
        let (d, opened) = (drawn.clone(), Rc::new(RefCell::new(0)));
        cx.update(|_, cx| { set_page_host(cx, move |key, _, _, _| { d.borrow_mut().push(key.to_string()); div().into_any_element() }); set_pages_live(cx, |_| false); });
        let (w2, o) = (wait.clone(), opened.clone());
        let mut pdf = item("a.pdf", Kind::Pdf, &w2);
        pdf.open = Some(w::act(move |_, _| *o.borrow_mut() += 1));
        cx.update(|_, cx| open(vec![pdf], 0, None, cx));
        cx.run_until_parked();
        assert_eq!((at(cx), drawn.borrow().len()), ((Some(0), "none".into()), 0));
        assert!(cx.update(|window, _| crundi_widgets::find::find("Open", window).is_some()), "Open is there on the first one");
        cx.update(|window, cx| { act("open", window, cx); });
        assert_eq!(*opened.borrow(), 1);
    }
}
