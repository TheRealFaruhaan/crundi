//! The Browsers tab (app/vendor/crundi-browsers.js, `browsers.css`; R7c 3.10;
//! DS › Browsers): the hidden browsers a project has, on this server or on a
//! desktop app, that chats open with browser_open (GET /api/browsers, not the
//! drawer's tabs).
//!
//! The bar is the form: the address (Enter opens it), where it runs (only
//! when there are two places), the device, Open. Under it cards, three, two
//! or one across (`tile_grid`): a picture at 16:10, taken when it is pressed
//! and kept with its time (dim while the next is taken), the name, the place,
//! the address, then the project, the size and the console lines. "…", a
//! right click, Shift F10 and the Menu key have Go to, Screenshot, Open in the
//! drawer and Close, which asks. A list that did not load says why
//! (`not_loaded`), an older server that it does not support browsers.
//!
//! Loaded when the tab comes on show and after what it does; no clock and no
//! polling (as the web). Pictures of browsers that went are let go; a picture
//! is decoded beside the drawing thread.

use crate::ctx as kit;
use crundi_core::api::{Api, ApiError, ApiResult};
use crundi_theme::{IconName, Ico, T};
use crundi_widgets::{self as w, LoadError, MenuRow};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{cell::RefCell, collections::HashMap, sync::Arc};

/// The web's devices for this tab (crundi-browsers.js DEVICES): name, width, height.
pub const DEVICES: &[(&str, i32, i32)] = &[
    ("Desktop", 1280, 720), ("Full HD", 1920, 1080),
    ("iPhone SE", 375, 667), ("iPhone X", 375, 812), ("iPhone 12 Pro", 390, 844), ("iPhone 14 Pro", 393, 852), ("iPhone 15 Pro", 393, 852),
    ("iPhone 16 Pro", 393, 852), ("iPhone 16 Pro Max", 430, 932), ("iPad Air", 820, 1180), ("iPad Pro", 1024, 1366),
    ("Pixel 7", 412, 915), ("Pixel 9 Pro", 430, 932), ("Galaxy S24 Ultra", 412, 915), ("Galaxy Z Fold 5", 344, 882), ("Surface Pro 9", 1200, 1800),
];
/// The device chosen at first, and the address the field starts with.
const FIRST: &str = "iPhone 16 Pro";
const START: &str = "http://localhost:3000";
/// Where it runs: the server's word for each, and what the select says.
const PLACES: &[(&str, &str)] = &[("", "Runs anywhere"), ("server", "This server"), ("desktop", "Desktop app")];

/// A picture of one browser: being taken, why there is none, the last one and its time.
#[derive(Clone, Default)]
struct Shot { busy: bool, err: String, image: Option<Arc<RenderImage>>, at: String }

impl PartialEq for Shot {
    fn eq(&self, o: &Self) -> bool {
        self.busy == o.busy && self.err == o.err && self.at == o.at && match (&self.image, &o.image) { (Some(a), Some(b)) => Arc::ptr_eq(a, b), (None, None) => true, _ => false }
    }
}

struct St {
    list: Vec<Value>,
    /// The server and a desktop app can both run one: the select shows.
    two: bool,
    loaded: bool,
    err: Option<LoadError>,
    /// Each load's number, and the project it was for: a late answer is dropped.
    seq: u64,
    project: String,
    shots: HashMap<String, Shot>,
    device: usize,
    place: usize,
    opening: bool,
    /// Open was pressed with no address: the field is marked.
    bad_url: bool,
}

thread_local! {
    static S: RefCell<St> = RefCell::new(St {
        list: vec![], two: false, loaded: false, err: None, seq: 0, project: String::new(), shots: HashMap::new(),
        device: DEVICES.iter().position(|d| d.0 == FIRST).unwrap_or(0), place: 0, opening: false, bad_url: false,
    });
}

fn with<R>(f: impl FnOnce(&mut St) -> R) -> R { S.with(|s| f(&mut s.borrow_mut())) }

/// A call whose failure keeps its status: a route the server does not have
/// is told from a refusal (`LoadError::of`, the web's `answer`).
fn fetch(work: impl FnOnce(&Api) -> ApiResult + Send + 'static, done: impl FnOnce(Result<Value, LoadError>) + 'static) {
    kit::call(move |api| match work(api) {
        Ok(v) => Ok(json!({ "v": v })),
        Err(ApiError::Status(status, error)) => Ok(json!({ "status": status, "error": error })),
        Err(e) => Err(e),
    }, move |r| done(match r {
        Ok(w) if w.get("status").is_some() => Err(LoadError::of(w["status"].as_u64().unwrap_or(0) as u16, w["error"].as_str().unwrap_or(""))),
        Ok(w) if w["v"]["ok"] == false => Err(LoadError::Said(Some(kit::s(&w["v"], "error")).filter(|e| !e.is_empty()).unwrap_or_else(|| "it was refused".into()).into())),
        Ok(w) => Ok(w["v"].clone()),
        Err(e) => Err(LoadError::Said(e.into())),
    }));
}

fn why(e: &LoadError) -> String { match e { LoadError::Missing => "This server does not support browsers".into(), LoadError::Said(s) => s.to_string() } }

/// The list, again (the tab shown, after an open, a Go or a close).
pub fn load() {
    let alias = kit::project();
    let seq = with(|s| {
        s.seq += 1;
        if s.project != alias { s.project = alias.clone(); s.loaded = false; s.list.clear(); s.err = None; s.shots.clear(); }
        s.seq
    });
    kit::dirty();
    fetch(move |api| api.get(&format!("/api/browsers?alias={}", kit::enc(&alias))), move |r| {
        with(|s| {
            if s.seq != seq { return; }
            match r {
                Ok(v) => {
                    s.list = v.get("browsers").and_then(|b| b.as_array()).cloned().unwrap_or_default();
                    s.two = kit::truthy(&v["places"]["server"]) && kit::truthy(&v["places"]["desktop"]);
                    s.loaded = true;
                    s.err = None;
                    // The pictures of browsers that went are let go (BR7).
                    let keys: Vec<String> = s.list.iter().map(|b| kit::s(b, "key")).collect();
                    s.shots.retain(|k, _| keys.contains(k));
                    if !s.two { s.place = 0; }
                }
                Err(e) => s.err = Some(e),
            }
        });
        kit::dirty();
    });
}

/// A hidden browser opened or closed elsewhere (the host's hidden list):
/// the list again, when the tab shows.
pub fn reload_soon() { if kit::get().tab == "browsers" { load(); } }

/// Open: a browser at the address, at the device's size, where chosen.
pub fn open(typed: &str) {
    let url = crate::rules::address(typed);
    if url.is_empty() { with(|s| s.bad_url = true); kit::dirty(); return; }
    let (dev, place, busy) = with(|s| (s.device, s.place, std::mem::replace(&mut s.opening, true)));
    if busy { return; }
    with(|s| s.bad_url = false);
    kit::dirty();
    let (_, pw, ph) = DEVICES[dev.min(DEVICES.len() - 1)];
    let mut body = json!({ "alias": kit::project(), "name": format!("browser-{}", crundi_webview::engine::now_ms()), "url": url, "width": pw, "height": ph });
    if !PLACES[place].0.is_empty() { body["on"] = json!(PLACES[place].0); }
    fetch(move |api| api.post("/api/browsers/open", &body), |r| {
        if let Err(e) = r { kit::toast_error(&format!("Could not open it: {}", why(&e))); }
        with(|s| s.opening = false);
        load();
    });
}

/// Go: the browser to an address (the "Go to" form's answer, and the driver's).
fn navigate(key: &str, typed: &str, done: impl FnOnce(Result<(), String>) + 'static) {
    let url = crate::rules::address(typed);
    let path = format!("/api/browsers/{}/navigate", kit::enc(key));
    fetch(move |api| api.post(&path, &json!({ "url": url })), move |r| done(r.map(|_| ()).map_err(|e| why(&e))));
}

/// The driver's Go: as the form's OK, with no form.
pub fn go(key: &str, url: &str) {
    let k = key.to_string();
    navigate(key, url, move |r| { if let Err(e) = r { kit::toast_error(&e); } after_go(&k); });
}

/// After a Go: the list again, and a new picture if there was one.
fn after_go(key: &str) {
    load();
    if with(|s| s.shots.get(key).is_some_and(|x| x.image.is_some())) { shot(key); }
}

/// Take a picture (Screenshot, or a press on the box with none).
pub fn shot(key: &str) {
    let k = key.to_string();
    let started = with(|s| {
        let x = s.shots.entry(k.clone()).or_default();
        if x.busy { return false; }
        x.busy = true; x.err.clear();
        true
    });
    if !started { return; }
    kit::dirty();
    let path = format!("/api/browsers/{}/screenshot", kit::enc(key));
    fetch(move |api| api.get(&path), move |r| {
        let data = match r {
            Ok(v) => kit::s(&v, "data"),
            Err(e) => { let e = why(&e); return set_shot(&k, move |x| x.err = e); }
        };
        if data.is_empty() { return set_shot(&k, |x| x.err = "it sent no picture".into()); }
        // Decoded beside the drawing thread (BR7).
        kit::on_app(move |_, cx| crundi_shell::run(cx, move || decode(&data), move |img, _| match img {
            Some(img) => {
                let at = chrono::Local::now().format("%H:%M").to_string();
                set_shot(&k, move |x| { x.image = Some(img); x.at = at; });
            }
            None => set_shot(&k, |x| x.err = "the picture could not be read".into()),
        }));
    });
}

/// A picture's answer: set, no longer busy (gone with its browser: dropped).
fn set_shot(key: &str, f: impl FnOnce(&mut Shot)) {
    with(|s| if let Some(x) = s.shots.get_mut(key) { f(x); x.busy = false; });
    kit::dirty();
}

/// A PNG in base64 as a picture GPUI draws (BGRA).
fn decode(b64: &str) -> Option<Arc<RenderImage>> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64).ok()?;
    let mut b = image::load_from_memory(&bytes).ok()?.to_rgba8();
    for px in b.chunks_exact_mut(4) { px.swap(0, 2); }
    Some(Arc::new(RenderImage::new([image::Frame::new(b)])))
}

/// A press on the picture: a kept one is shown large, else one is taken.
fn press_shot(key: &str) {
    let kept = with(|s| s.shots.get(key).is_some_and(|x| x.image.is_some() && !x.busy && x.err.is_empty()));
    if kept { enlarge(key) } else { shot(key) }
}

/// The seam for BR3's viewer: the one viewer comes with Media (P1h,
/// `shell::viewer::open`); until it is there, a kept picture is taken again.
fn enlarge(key: &str) { shot(key) }

/// Close, once asked (the menu's Close).
fn ask_close(key: &str, title: &str, window: &mut Window, cx: &mut App) {
    let k = key.to_string();
    w::ask(window, cx, w::Ask { title: "Close this browser?".into(), message: format!("{title}. A chat that is using it loses it.").into(), ok: "Close".into(), danger: true, ..Default::default() }, move |r, _, _| {
        if r.is_some() { close(&k); }
    });
}

/// Close it (asked first, or the driver's).
pub fn close(key: &str) {
    let k = key.to_string();
    let path = format!("/api/browsers/{}/close", kit::enc(key));
    fetch(move |api| api.post(&path, &json!({})), move |r| {
        if let Err(e) = r { kit::toast_error(&format!("Could not close it: {}", why(&e))); }
        with(|s| { s.shots.remove(&k); });
        load();
    });
}

/// "Go to": a form with its address; refused, it stays open and says why.
fn ask_go(key: &str, url: &str, window: &mut Window, cx: &mut App) {
    let k = key.to_string();
    let f = w::Form { title: "Go to".into(), ok: "Go".into(), fields: vec![w::FormField::new("url", "Address", url).placeholder("https://example.com").mono().required()], ..Default::default() };
    w::form(window, cx, f, move |v, reply, _, _| {
        let typed = v.iter().find(|(n, _)| n == "url").map(|x| x.1.clone()).unwrap_or_default();
        let k = k.clone();
        navigate(&k.clone(), &typed, move |r| kit::on_app(move |window, cx| match r {
            Ok(()) => { reply.done(window, cx); after_go(&k); }
            Err(e) => reply.refused(e, Some("url"), cx),
        }));
    }, |_, _, _| {});
}

/// Open in the drawer: a tab of this project at its address, on the server's
/// network when it runs on the server.
fn to_drawer(url: &str, on: &str) {
    let net = if on == "server" { "server" } else { "client" };
    let url = url.to_string();
    crundi_webview::engine::defer(move || match crate::drawer::new_tab(&kit::project(), &url, net, true, true) {
        Ok(_) => { crate::drawer::open(); crate::drawer::show_active(); }
        Err(e) => kit::toast_error(&e),
    });
}

/// A card's menu: its four rows, the same from "…", a right click and the keys (BR5).
fn card_menu(key: &str, title: &str, url: &str, on: &str) -> w::RowMenu {
    let (k, t, u, o) = (key.to_string(), title.to_string(), url.to_string(), on.to_string());
    w::row_menu(ElementId::Name(format!("br-menu-{key}").into()), format!("More for {title}"), |_| vec![
        MenuRow::item("go", "Go to").icon(IconName::Globe),
        MenuRow::item("shot", "Screenshot").icon(IconName::Image),
        MenuRow::item("drawer", "Open in the drawer").icon(IconName::ExternalLink),
        MenuRow::item("close", "Close").icon(IconName::X).danger().sep(),
    ], move |id, window, cx| match id.as_str() {
        "go" => ask_go(&k, &u, window, cx),
        "shot" => shot(&k),
        "drawer" => to_drawer(&u, &o),
        "close" => ask_close(&k, &t, window, cx),
        _ => {}
    })
}

/// The driver's press on a card's menu row, by its id (as the person picks it).
pub fn menu_pick(key: &str, id: &str, window: &mut Window, cx: &mut App) -> bool {
    let Some(b) = with(|s| s.list.iter().find(|b| kit::s(b, "key") == key).cloned()) else { return false };
    let (t, u, o) = (title(&b), kit::s(&b, "url"), kit::s(&b, "on"));
    match id {
        "go" => ask_go(key, &u, window, cx),
        "shot" => shot(key),
        "drawer" => to_drawer(&u, &o),
        "close" => ask_close(key, &t, window, cx),
        _ => return false,
    }
    true
}

pub fn props() -> Value {
    with(|s| json!({
        "loaded": s.loaded, "error": s.err.as_ref().map(why), "missing": s.err == Some(LoadError::Missing), "opening": s.opening, "badUrl": s.bad_url,
        "list": s.list.iter().map(|b| json!({ "key": b["key"], "url": b["url"], "on": b["on"], "title": title(b), "place": place(b), "meta": meta(b) })).collect::<Vec<_>>(),
        "shots": s.shots.iter().map(|(k, v)| (k.clone(), json!(if v.busy { "loading" } else if !v.err.is_empty() { "error" } else if v.image.is_some() { "ok" } else { "" }))).collect::<serde_json::Map<_, _>>(),
        "shotAt": s.shots.iter().map(|(k, v)| (k.clone(), json!(v.at))).collect::<serde_json::Map<_, _>>(),
    }))
}

// ─── What a card says ───

fn host_of(u: &str) -> String {
    let rest = u.split("://").nth(1).unwrap_or(u);
    rest.split(['/', '?', '#']).next().unwrap_or("").to_string()
}

/// Its name: the site's when the chat gave none of its own (crundi-browsers.js `title`).
fn title(b: &Value) -> String {
    let name = kit::s(b, "name");
    let generated = name.strip_prefix("browser-").is_some_and(|d| !d.is_empty() && d.chars().all(|c| c.is_ascii_digit()));
    if generated || name.is_empty() || name == "default" { Some(host_of(&kit::s(b, "url"))).filter(|h| !h.is_empty()).unwrap_or_else(|| "Browser".into()) } else { name }
}

/// Where it runs: the PC's name, else "This server" or "Desktop app".
fn place(b: &Value) -> String {
    let h = kit::s(b, "hostName");
    if !h.is_empty() { return h; }
    match kit::s(b, "on").as_str() { "server" => "This server".into(), "desktop" => "Desktop app".into(), _ => String::new() }
}

/// The project, the size, the console lines.
fn meta(b: &Value) -> String {
    let alias = kit::s(b, "alias");
    let n = kit::n(b, "consoleLogCount") as u64;
    let (bw, bh) = (kit::n(b, "width") as i64, kit::n(b, "height") as i64);
    [
        (!alias.is_empty()).then(|| kit::project_name(&alias)),
        (bw > 0).then(|| format!("{bw}\u{d7}{bh}")),
        (n > 0).then(|| format!("{n} console line{}", if n == 1 { "" } else { "s" })),
    ].into_iter().flatten().collect::<Vec<_>>().join(" \u{b7} ")
}

// ─── The page ───

/// One browser's card as drawn (a copy).
#[derive(Clone, PartialEq)]
struct Card { key: String, title: String, place: String, url: String, meta: String, on: String, shot: Shot }

/// What the page draws (a copy, taken when the logic changed).
#[derive(Clone, PartialEq, Default)]
struct Copy { cards: Vec<Card>, loaded: bool, err: Option<LoadError>, device: usize, place: usize, two: bool, opening: bool, bad_url: bool }

impl Copy {
    fn take() -> Copy {
        with(|s| Copy {
            cards: s.list.iter().map(|b| {
                let key = kit::s(b, "key");
                Card { title: title(b), place: place(b), url: kit::s(b, "url"), meta: meta(b), on: kit::s(b, "on"), shot: s.shots.get(&key).cloned().unwrap_or_default(), key }
            }).collect(),
            loaded: s.loaded, err: s.err.clone(), device: s.device, place: s.place, two: s.two, opening: s.opening, bad_url: s.bad_url,
        })
    }
}

/// The Browsers tab's root (layout: the shell places a tab's view uncached):
/// its one leaf, the page. It loads the list each time the tab comes on show.
pub struct BrowsersPage {
    page: Entity<BrowsersList>,
    on_show: bool,
    _sub: Subscription,
}

impl BrowsersPage {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let page = cx.new(|cx| BrowsersList::new(window, cx));
        let nav = crundi_shell::stores(cx).nav.clone();
        let sub = cx.observe(&nav, |this: &mut Self, nav, cx| {
            let on = nav.read(cx).tab == "browsers";
            if on && !this.on_show { load(); }
            this.on_show = on;
        });
        BrowsersPage { page, on_show: false, _sub: sub }
    }

    /// The logic changed (lib.rs `pump`): the page takes its copy.
    pub fn pump(&mut self, _: &mut Window, cx: &mut Context<Self>) {
        self.page.update(cx, |p, cx| p.refresh(cx));
    }
}

impl Render for BrowsersPage {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.page.clone().cached(StyleRefinement::default().size_full()))
    }
}

/// The page itself (a cached leaf): the bar, then the cards or what is said
/// instead. Only the rows of cards on the screen are made.
struct BrowsersList {
    c: Copy,
    url: Entity<w::InputState>,
    scroll: UniformListScrollHandle,
    _subs: Vec<Subscription>,
}

impl BrowsersList {
    fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let url = cx.new(|cx| { let mut s = w::InputState::new(window, cx).placeholder("https://example.com"); s.set_value(START, window, cx); s });
        let mut subs = vec![cx.subscribe_in(&url, window, |_, st, ev: &w::InputEvent, _, cx| match ev {
            // The bar is a form: Enter opens.
            w::InputEvent::PressEnter { .. } => open(&st.read(cx).value()),
            w::InputEvent::Change => if with(|s| std::mem::take(&mut s.bad_url)) { kit::dirty(); },
            _ => {}
        })];
        let f = url.read(cx).focus_handle(cx);
        subs.extend(w::watch_focus(&f, window, cx));
        BrowsersList { c: Copy::default(), url, scroll: UniformListScrollHandle::new(), _subs: subs }
    }

    fn refresh(&mut self, cx: &mut Context<Self>) {
        let c = Copy::take();
        if c != self.c { self.c = c; cx.notify(); }
    }

    fn bar(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let c = &self.c;
        let devices: Vec<SharedString> = DEVICES.iter().map(|(n, dw, dh)| SharedString::from(format!("{n} {dw}\u{d7}{dh}"))).collect();
        let open_btn = if c.opening { w::busy("br-open", "Open", w::Kind::Primary, w::Ctl::Small).into_any_element() }
            else { w::small_button("br-open", "Open", Some(IconName::Plus), w::Kind::Primary).on_click(cx.listener(|this, _, _, cx| open(&this.url.read(cx).value()))).into_any_element() };
        // (No name before the address: the web's .ds-bar__t shows only on a phone, as on every tab.)
        w::page_bar().gap(T::S_2)
            .child(div().flex_1().min_w(px(120.)).child(w::invalid(w::input(&self.url).h(T::H_SM).font_family(T::MONO_DS), c.bad_url)))
            .when(c.two, |d| d.child(w::tip(div().id("br-on").flex_none().w(px(140.)).child(w::select("br-place", PLACES.iter().map(|p| SharedString::from(p.1)).collect(), Some(c.place), "Runs anywhere", false, |i, _, _| { with(|s| s.place = i); kit::dirty(); })),
                "This server reaches its own localhost, the desktop app reaches your network")))
            .child(div().flex_none().w(px(256.)).child(w::select("br-dev", devices, Some(c.device), "Device", false, |i, _, _| { with(|s| s.device = i); kit::dirty(); })))
            .child(open_btn)
    }

    fn card(c: &Card, at: w::TileAt, window: &mut Window, cx: &mut App) -> AnyElement {
        let menu = card_menu(&c.key, &c.title, &c.url, &c.on);
        let k = c.key.clone();
        let s = &c.shot;
        let label = if s.image.is_some() && s.err.is_empty() { format!("Enlarge the picture of {}, taken {}", c.title, s.at) } else { format!("Take a picture of {}", c.title) };
        let corner = || div().absolute().right(T::S_2).bottom(T::S_2).px(T::S_1).rounded(T::R_KEY).bg(T::bg2());
        let shot_box = div().id(ElementId::Name(format!("br-shot-{}", c.key).into())).relative().flex().flex_col().items_center().justify_center().gap(T::S_2).w_full().h(at.w * 10. / 16.).flex_none()
            .border_b_1().border_color(T::line()).bg(T::bg0()).text_size(T::TX_META).text_color(T::t3()).overflow_hidden().cursor_pointer()
            .hover(|d| d.text_color(T::t1())).role(Role::Button).aria_label(SharedString::from(label))
            .on_click(move |_, _, _| press_shot(&k))
            .when_some(s.image.clone(), |d, img| d.child(gpui::img(ImageSource::Render(img)).absolute().top_0().left_0().size_full().object_fit(ObjectFit::Contain).when(s.busy, |i| i.opacity(0.4))))
            .map(|d| if s.busy { d.child(w::spinner(T::IC)) }
                else if !s.err.is_empty() {
                    let words = format!("No picture: {}", s.err);
                    if s.image.is_some() { d.child(w::layer(corner().text_color(T::bad()).child(words))) } else { d.child(div().px(T::S_4).text_color(T::bad()).text_center().child(words)) }
                }
                // Over the picture: a layer of its own (the page is one layer, where a picture draws over every fill and word).
                else if s.image.is_some() { d.child(w::layer(corner().font_family(T::MONO_DS).child(s.at.clone()))) }
                else { d.child(w::icon(IconName::Image, T::IC_EMPTY)).child("Take a picture") });
        let body = div().flex().flex_col().pt(T::S_2).pr(T::S_2).pb(T::S_3).pl(T::S_3)
            .child(div().flex().items_center().gap(T::S_2).min_h(T::H_SM)
                .child(div().flex_1().min_w_0().truncate().text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child(c.title.clone()))
                .when(!c.place.is_empty(), |d| d.child(w::tag(c.place.clone(), "")))
                .child(menu.button(window, cx)))
            .child(div().truncate().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t2()).child(c.url.clone()))
            .when(!c.meta.is_empty(), |d| d.child(div().mt(T::S_1).truncate().text_size(T::TX_META).text_color(T::t3()).child(c.meta.clone())));
        menu.on(div().id(ElementId::Name(format!("br-card-{}", c.key).into())).size_full(), window, cx)
            .child(w::card().size_full().overflow_hidden().child(shot_box).child(body)).into_any_element()
    }
}

/// How high a card is at its width: the picture at 16:10 and its line, then
/// the words: the name's row, the address, the facts, and their room.
fn card_h(at: w::TileAt) -> Pixels {
    at.w * 10. / 16. + px(1.) + T::S_2 + T::H_SM + T::TX_META * T::LH * 2. + T::S_1 + T::S_3 + px(2.)
}

impl Render for BrowsersList {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("browsers");
        let c = &self.c;
        let said: Option<AnyElement> = match (&c.err, c.loaded, c.cards.is_empty()) {
            (Some(e), loaded, _) => Some(w::not_loaded("br-err", "the browsers", e, Some(w::act(|_, _| load()))).name("browsers").icon(Ico::Globe).again(loaded).into_any_element()),
            (None, false, _) => Some(div().flex().justify_center().py(T::S_8).child(w::spinner(T::IC)).into_any_element()),
            (None, true, true) => Some(w::empty_state("No browsers open").icon(Ico::Globe).body("Open one at a device\u{2019}s size, or ask Claude to look at a page.").into_any_element()),
            _ => None,
        };
        let cards = c.cards.clone();
        let n = cards.len();
        let ids: Vec<SharedString> = cards.iter().map(|x| SharedString::from(x.key.clone())).collect();
        let (on_open, on_menu) = (cards.clone(), cards.clone());
        let grid = (n > 0).then(|| w::tile_grid("br-grid", n, move |i| ids.get(i).cloned().unwrap_or_default(), w::TileLook::wide(), &self.scroll, card_h,
            move |i, at, _, window, cx| cards.get(i).map(|x| Self::card(x, at, window, cx)).unwrap_or_else(|| div().into_any_element()))
            .pad(T::S_4).name("Browsers")
            .open(move |i, _, _| if let Some(x) = on_open.get(i) { press_shot(&x.key) })
            .menu(move |i, at, _, cx| if let Some(x) = on_menu.get(i) { card_menu(&x.key, &x.title, &x.url, &x.on).open(w::Placement::Below(at), true, cx) }));
        let typing = self.url.read(cx).focus_handle(cx).is_focused(window);
        let page = div().flex().flex_col().size_full().bg(T::bg1())
            .child(self.bar(cx))
            .child(div().flex().flex_col().flex_1().min_h_0()
                .when_some(said, |d, s| d.child(div().flex_none().px(T::S_4).pt(T::S_4).child(s)))
                .when_some(grid, |d, g| d.child(div().flex_1().min_h_0().child(g))));
        if typing { page.into_any_element() } else { w::layer(page).into_any_element() }
    }
}

#[cfg(test)]
mod tests {
    use super::{meta, place, title, DEVICES, FIRST};
    use serde_json::{json, Value};

    #[test]
    fn a_card_says_the_sites_name_and_where_it_runs() {
        let b: Value = serde_json::from_str(r#"{ "name": "browser-1766550000000", "url": "https://docs.example.com/a?b", "on": "server", "width": 393, "height": 852, "consoleLogCount": 1 }"#).unwrap();
        assert_eq!(title(&b), "docs.example.com");
        assert_eq!(place(&b), "This server");
        assert_eq!(meta(&b), "393\u{d7}852 \u{b7} 1 console line");
        assert_eq!(title(&json!({ "name": "checkout", "url": "https://a.b" })), "checkout");
        assert_eq!(title(&json!({ "name": "default", "url": "" })), "Browser");
        assert_eq!(place(&json!({ "on": "desktop", "hostName": "" })), "Desktop app");
        assert_eq!(place(&json!({ "on": "desktop", "hostName": "farhan-RP-15" })), "farhan-RP-15");
        assert_eq!(meta(&json!({ "consoleLogCount": 3 })), "3 console lines");
    }

    #[test]
    fn the_devices_are_the_webs_and_the_first_is_iphone_16_pro() {
        assert_eq!(DEVICES.len(), 16);
        assert_eq!(DEVICES[DEVICES.iter().position(|d| d.0 == FIRST).unwrap()], ("iPhone 16 Pro", 393, 852));
    }
}
