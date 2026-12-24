//! The drawer's view (app/vendor/crundi-browser-drawer.js, the Slint
//! client's ui/browser.slint): the tabs row (a tab per page of this
//! project, its network badge, ×; New tab, the "…" menu, Hide, Close all),
//! the address bar (back, forward, reload, the address with the history's
//! suggestions, Network, Device, Annotate, DevTools), the password bar, the
//! annotation bar while annotating, then the page (or a panel: History,
//! Clear browsing data, Passwords), with a mark's note field over it.
//!
//! **How it is built (ARCHITECTURE.md rules 1 to 3).** `BrowserDrawer` is a
//! layout view (the shell places it uncached): no text, only boxes and its
//! leaves, each a cached view of its own: the tabs row, the address bar
//! (with the page's load error under it), the password bar, the annotation
//! bar, the body (a panel, or the empty state), the page (`PageView`), the
//! note field and the address's suggestions. Every leaf renders from its own
//! copy (`#[derive(Clone, PartialEq)]`), which `BrowserDrawer::pump` takes
//! from the logic (drawer.rs, passwords.rs, the engine) only when it said
//! something changed, and a leaf notifies itself only when its copy moved.
//! So a page's new frame re-renders the page alone (and this layout view,
//! its ancestor, which is a few boxes); the bars are replayed from their
//! caches. The bars paint in one layer each (`w::layer`), a text box only
//! while it is not focused (`w::text_box`, `w::watch_focus`).
//!
//! Every control is the widgets crate's.

use crate::{drawer, passwords, rules};
use crate::panels::{AnnBar, AnnCopy, BodyCopy, DrawerBody};
use crundi_core::driver::rendered;
use crundi_theme::{IconName, T};
use crundi_webview::{engine as browser, PageView};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::button::{Button, ButtonVariants as _};

pub(crate) fn sr() -> StyleRefinement { StyleRefinement::default() }

/// A leaf whose height is its content's: it measures itself after layout
/// and the drawer places it at that height (a cached view is laid out from
/// its style alone).
pub(crate) trait Measured: 'static + Sized {
    fn height(&self) -> Pixels;
    fn set_height(&mut self, h: Pixels);
}

pub(crate) fn measure<V: Measured>(me: Entity<V>) -> impl IntoElement {
    canvas(move |b, _, cx| {
        let h = b.size.height;
        // (After the frame: a notify while drawing would not draw again.)
        if (me.read(cx).height() - h).abs() > px(0.5) { let me = me.clone(); cx.defer(move |cx| me.update(cx, |v, cx| { v.set_height(h); cx.notify(); })); }
    }, |_, _, _, _| {}).absolute().size_full()
}

/// Set a leaf's copy; a notify only when it changed.
pub(crate) fn set_copy<C: PartialEq, V: 'static>(slot: &mut C, new: C, cx: &mut Context<V>) {
    if *slot != new { *slot = new; cx.notify(); }
}

// ─── The drawer (layout) ───

/// What the layout shows (which leaves, where).
#[derive(Clone, PartialEq, Default)]
struct Lay { has_tab: bool, panel: bool, pw: bool, ann: bool, note_at: Option<(f32, f32)>, suggest: bool, left: bool, boot: Option<crundi_webview::Boot> }

pub struct BrowserDrawer {
    page: Entity<PageView>,
    tabs: Entity<TabsBar>,
    addr: Entity<AddressBar>,
    pw: Entity<PwBar>,
    ann: Entity<AnnBar>,
    body: Entity<DrawerBody>,
    note: Entity<NoteBox>,
    suggest: Entity<SuggestList>,
    addr_focus: FocusHandle,
    lay: Lay,
    /// The shell (to move the drawer to the other side).
    shell: Option<WeakEntity<crundi_shell::Shell>>,
    /// The address field taking or losing the keys redraws this layout (its
    /// suggestions show only while it has them): the Shell caches it (F151).
    _focus: Vec<Subscription>,
}

impl BrowserDrawer {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let page = cx.new(PageView::new);
        let page_focus = page.read(cx).focus_handle().clone();
        let addr = cx.new(|cx| AddressBar::new(page_focus, window, cx));
        let addr_focus = addr.read(cx).address.read(cx).focus_handle(cx);
        let _focus = vec![
            cx.on_focus_in(&addr_focus, window, |_, _, cx| cx.notify()),
            cx.on_focus_out(&addr_focus, window, |_, _, _, cx| cx.notify()),
        ];
        BrowserDrawer {
            page,
            tabs: cx.new(|cx| TabsBar { c: TabsCopy::default(), focus: cx.focus_handle() }),
            addr,
            pw: cx.new(|cx| PwBar::new(window, cx)),
            ann: cx.new(|_| AnnBar { c: AnnCopy::default(), height: T::DRAWER_BARS_H - T::TABBAR_H }),
            body: cx.new(|cx| DrawerBody::new(window, cx)),
            note: cx.new(|cx| NoteBox::new(window, cx)),
            suggest: cx.new(|_| SuggestList { rows: vec![], height: T::CONTROL }),
            addr_focus,
            lay: Lay { left: drawer::with(|d| d.side == "left"), ..Lay::default() },
            shell: None,
            _focus,
        }
    }

    /// The shell, to move the drawer when its side changes (lib.rs, once).
    pub fn set_shell(&mut self, shell: WeakEntity<crundi_shell::Shell>) { self.shell = Some(shell); }

    /// The address field takes the keys (the test driver: a drawer holding the focus as it closes).
    /// The page's view (the driver's presses on it).
    pub fn page(&self) -> &Entity<PageView> { &self.page }

    pub fn focus_address(&self, window: &mut Window, cx: &mut Context<Self>) -> bool {
        self.addr.update(cx, |a, cx| a.address.update(cx, |s, cx| s.focus(window, cx)));
        self.addr_focus.is_focused(window)
    }

    /// Each pump: the page shown and its frame (the page's own notify), the
    /// sleep rule's turn; when the logic changed (`dirty`) or a page's state
    /// did, every leaf's copy (each notifies only if its copy moved).
    pub fn pump(&mut self, dirty: bool, window: &mut Window, cx: &mut Context<Self>) {
        drawer::rest_check(dirty);
        let (open, annotating) = drawer::with(|d| (d.open, d.annotating));
        let act = drawer::active_tab();
        let panel = act.as_ref().and_then(|t| t.panel).filter(|_| open);
        self.page.update(cx, |p, cx| {
            p.set_annotating(annotating, cx);
            p.set_panel(panel, cx);
            p.pump(window, cx);
        });
        let changed = !browser::take_changed().is_empty();
        // The browser itself starting (or failed to start): the booting overlay over the whole drawer.
        let boot = crundi_webview::boot().filter(|_| open && act.is_some());
        if boot != self.lay.boot && !(dirty || changed) { let mut l = self.lay.clone(); l.boot = boot.clone(); set_copy(&mut self.lay, l, cx); }
        if !(dirty || changed) { return; }

        let has = act.is_some();
        // The tabs row.
        let tabs = TabsCopy { tabs: drawer::tab_views(), left: drawer::with(|d| d.side == "left") };
        self.tabs.update(cx, |v, cx| set_copy(&mut v.c, tabs, cx));
        // The address bar; the address follows the page while not typed in.
        let (back, fwd, loading) = act.as_ref().and_then(|t| t.panel).map(|i| browser::with(|st| st.panels.get(i).map(|p| (p.can_back, p.can_fwd, p.loading)).unwrap_or_default())).unwrap_or_default();
        let (net_tip, tone, dev_tip, dev_on) = drawer::bar_state();
        let a = AddrCopy {
            has, back, fwd, loading, net_tip, tone, dev_tip, dev_on, annotating,
            logins: act.as_ref().map(|t| passwords::count_for(&t.url)).unwrap_or(0),
        };
        let url = act.as_ref().map(|t| if t.url == "about:blank" { String::new() } else { t.url.clone() }).unwrap_or_default();
        self.addr.update(cx, |v, cx| { v.follow(url, window, cx); set_copy(&mut v.c, a, cx); });
        // The annotation bar.
        let ann = (annotating && has).then(|| {
            let (count, (css_ok, css_tip), (shot_ok, shot_tip)) = drawer::ann_bar();
            let (tool, chats, chat_on) = drawer::with(|d| (d.tool.clone(), d.chats.iter().map(|x| x.1.clone()).collect::<Vec<_>>(), d.chat.as_ref().and_then(|c| d.chats.iter().position(|x| &x.0 == c))));
            AnnCopy { tool, count, css_ok, css_tip, shot_ok, shot_tip, chats, chat_on }
        });
        if let Some(c) = ann.clone() { self.ann.update(cx, |v, cx| set_copy(&mut v.c, c, cx)); }
        // The password bar.
        let bar = act.as_ref().and_then(|t| passwords::bar(&t.id).map(|b| (t.id.clone(), b)));
        let has_bar = bar.is_some();
        self.pw.update(cx, |v, cx| v.set(bar, window, cx));
        // The body: a panel, or the empty state.
        let panel_name = drawer::with(|d| d.panel.clone());
        let body = BodyCopy::take(&panel_name, has);
        self.body.update(cx, |v, cx| v.set(body, window, cx));
        // The note field, the suggestions.
        let note_at = if panel_name.is_empty() && has { drawer::note_at() } else { None };
        let note_open = drawer::with(|d| d.note.is_some());
        self.note.update(cx, |v, cx| v.set_open(note_open, window, cx));
        let suggest = drawer::with(|d| d.suggest.clone());
        let any = !suggest.is_empty();
        self.suggest.update(cx, |v, cx| set_copy(&mut v.rows, suggest, cx));

        let lay = Lay { has_tab: has, panel: !panel_name.is_empty(), pw: has_bar, ann: ann.is_some(), note_at, suggest: any, left: drawer::with(|d| d.side == "left"), boot };
        if lay.left != self.lay.left {
            if let Some(s) = self.shell.as_ref().and_then(|s| s.upgrade()) {
                let view: AnyView = cx.entity().into();
                let left = lay.left;
                s.update(cx, |s, cx| s.set_drawer_view(Some(crundi_shell::Drawer { view, left }), cx));
            }
        }
        set_copy(&mut self.lay, lay, cx);
    }
}

impl Render for BrowserDrawer {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("drawer");
        let l = self.lay.clone();
        let (addr_h, pw_h, ann_h, note_h, sug_h) = (self.addr.read(cx).height, self.pw.read(cx).height, self.ann.read(cx).height, self.note.read(cx).height, self.suggest.read(cx).height);
        // A panel lies over the page, under the bars (BD5): the page is a
        // texture, so it keeps its size and is not told; the panel takes
        // every press over it.
        let body: AnyElement = if !l.has_tab {
            self.body.clone().cached(sr().w_full().flex_1().min_h_0()).into_any_element()
        } else {
            div().relative().w_full().flex_1().min_h_0()
                .child(self.page.clone().cached(sr().size_full()))
                .when_some(l.note_at.filter(|_| !l.panel), |d, (x, y)| d.child(self.note.clone().cached(sr().absolute().left(px(x)).top(px(y) + T::SP_4).w(T::DRAWER_NOTE_W).h(note_h))))
                .when(l.panel, |d| d.child(div().id("drawer-panel-over").absolute().top_0().left_0().size_full().occlude().child(self.body.clone().cached(sr().size_full()))))
                .into_any_element()
        };
        // The browser starting: over the page's place only (the tabs, address bar and close stay usable), until it is up.
        let body: AnyElement = match boot_shown(l.boot.clone()) {
            None => body,
            Some(b) => {
                let (slow, err) = match b { crundi_webview::Boot::Starting { slow } => (slow, None), crundi_webview::Boot::Failed(e) => (false, Some(SharedString::from(e))) };
                div().relative().w_full().flex_1().min_h_0().flex().flex_col().child(body)
                    .child(w::browser_booting(T::bg_secondary(), slow, err, |_, _, _| browser::defer(|| {
                        crundi_webview::retry_host();
                        if let Some(i) = drawer::active_tab().and_then(|t| t.panel) { browser::reload(i); }
                        drawer::render();
                    })))
                    .into_any_element()
            }
        };
        let focused = self.addr_focus.contains_focused(window, cx);
        div().relative().flex().flex_col().size_full().min_h_0().min_w_0().bg(T::bg_secondary()).overflow_hidden()
            .child(canvas(|b, _, _| drawer::set_root(b), |_, _, _, _| {}).absolute().top_0().left_0().size_full())
            .child(self.tabs.clone().cached(sr().w_full().h(T::TABBAR_H).flex_none()))
            .child(self.addr.clone().cached(sr().w_full().h(addr_h).flex_none()))
            .when(l.pw && l.has_tab, |d| d.child(self.pw.clone().cached(sr().w_full().h(pw_h).flex_none())))
            .when(l.ann, |d| d.child(self.ann.clone().cached(sr().w_full().h(ann_h).flex_none())))
            .child(body)
            // The address field's suggestions, under it.
            .when(focused && l.suggest, |d| d.child(self.suggest.clone().cached(sr().absolute().top(T::TABBAR_H + addr_h).left(T::DRAWER_NAV_W).right(T::DRAWER_TOOLS_W).h(sug_h))))
    }
}

thread_local! {
    /// What the drawer drew of the booting overlay last ("starting", "slow", "failed"; "" none): the driver's look.
    static BOOT_SHOWN: std::cell::RefCell<&'static str> = const { std::cell::RefCell::new("") };
}
fn boot_shown(b: Option<crundi_webview::Boot>) -> Option<crundi_webview::Boot> {
    let n = match &b { Some(crundi_webview::Boot::Starting { slow: false }) => "starting", Some(crundi_webview::Boot::Starting { slow: true }) => "slow", Some(crundi_webview::Boot::Failed(_)) => "failed", None => "" };
    BOOT_SHOWN.with(|s| *s.borrow_mut() = n);
    b
}
/// The booting overlay as last drawn (drawer props "boot").
pub fn boot_drawn() -> &'static str { BOOT_SHOWN.with(|s| *s.borrow()) }

// ─── The tabs row ───

#[derive(Clone, PartialEq, Default)]
struct TabsCopy { tabs: Vec<drawer::TabView>, left: bool }

/// The tabs row. A press on a tab gives the row the keys (BD2, the web's
/// tablist): Left and Right to the tab beside, Home and End to the first and
/// last, Delete closes the active one.
struct TabsBar { c: TabsCopy, focus: FocusHandle }

impl TabsBar {
    fn key(&mut self, e: &KeyDownEvent, _: &mut Window, cx: &mut Context<Self>) {
        let ids: Vec<String> = self.c.tabs.iter().map(|t| t.id.clone()).collect();
        let Some(i) = self.c.tabs.iter().position(|t| t.active) else { return };
        if e.keystroke.key == "delete" {
            let id = ids[i].clone();
            browser::defer(move || drawer::close_tab(&id));
            return cx.stop_propagation();
        }
        if let Some(to) = tab_key(&e.keystroke.key, i, ids.len()) {
            let id = ids[to].clone();
            browser::defer(move || drawer::activate(&id));
            cx.stop_propagation();
        }
    }
}

/// Where a key moves from tab `i` of `n` (the web's: no wrap at the ends).
pub(crate) fn tab_key(key: &str, i: usize, n: usize) -> Option<usize> {
    let to = match key { "right" => i + 1, "left" => i.checked_sub(1)?, "home" => 0, "end" => n.checked_sub(1)?, _ => return None };
    (to < n && to != i).then_some(to)
}

impl Render for TabsBar {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("drawer-tabs");
        // (w_full: the row spans the drawer, so New tab sits after the tabs and the rest at the right.)
        let mut row = w::tab_row().w_full();
        for (n, t) in self.c.tabs.iter().enumerate() {
            let (id, id2, id3) = (t.id.clone(), t.id.clone(), t.id.clone());
            // The network's badge before the title (.brd-net-dot), the title dimmed while asleep.
            let lead = (!t.badge.is_empty()).then(|| w::tag(t.badge, if t.bad { "error" } else if t.badge == "HP" { "ok" } else { "accent" }).into_any_element());
            let tab = w::tab_with(lead, t.title.clone(), t.active, t.sleeping)
                .child(w::icon_button(("tab-x", n), IconName::X, "Close tab").on_click(move |_, _, _| { let id = id2.clone(); browser::defer(move || drawer::close_tab(&id)); }));
            // The tip stays away after a press until the pointer leaves (w::tip, F213).
            row = row.child(w::tip(div().id(("tab", n)).min_w_0().cursor_pointer().rounded_t(T::R_CONTROL)
                .when(!t.active, |d| d.hover(|s| s.bg(T::bg_tertiary())))
                .child(tab), t.tip.clone())
                .on_mouse_down(MouseButton::Left, cx.listener(|this, _, window, cx| window.focus(&this.focus, cx)))
                .on_click(move |_, _, _| { let id = id.clone(); browser::defer(move || drawer::activate(&id)); })
                // A middle click closes it (the tabs' auxclick).
                .on_mouse_up(MouseButton::Middle, move |_, _, _| { let id = id3.clone(); browser::defer(move || drawer::close_tab(&id)); }));
        }
        let hide_icon = if self.c.left { IconName::ChevronLeft } else { IconName::ChevronRight };
        let row = row.track_focus(&self.focus).on_key_down(cx.listener(Self::key));
        w::layer(row.child(w::icon_button("new", IconName::Plus, "New tab").on_click(|_, _, _| {
                let net = drawer::active_tab().map(|t| t.network).unwrap_or_else(|| "client".into());
                match drawer::new_tab(&crate::ctx::project(), drawer::START, &net, true, false) { Ok(_) => drawer::show_active(), Err(e) => crate::ctx::toast_error(&e) }
            }))
            .child(div().flex_1())
            .child(spot("menu", w::pick_menu_open("menu", IconName::Ellipsis, "History and browsing data", "", || pick_items("menu"), |id, _, _| pick("menu", id), |on, _, _| popped("menu", on))))
            .child(w::icon_button("hide", hide_icon, "Hide the browser (pages keep running)").on_click(|_, _, _| drawer::close()))
            .child(w::icon_button("closeall", IconName::X, "Close the browser: every tab in this project").on_click(|_, _, _| browser::defer(drawer::close_all))))
    }
}

// ─── The address bar (and the page's load error under it) ───

#[derive(Clone, PartialEq, Default)]
struct AddrCopy {
    has: bool, back: bool, fwd: bool, loading: bool,
    net_tip: String, tone: &'static str, dev_tip: String, dev_on: bool,
    annotating: bool, logins: usize,
}

struct AddressBar {
    c: AddrCopy,
    address: Entity<w::InputState>,
    page_focus: FocusHandle,
    shown_url: String,
    height: Pixels,
    _subs: Vec<Subscription>,
}

impl Measured for AddressBar { fn height(&self) -> Pixels { self.height } fn set_height(&mut self, h: Pixels) { self.height = h; } }

impl AddressBar {
    fn new(page_focus: FocusHandle, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let address = cx.new(|cx| w::InputState::new(window, cx).placeholder("Enter URL or search"));
        let pf = page_focus.clone();
        let mut subs = vec![cx.subscribe_in(&address, window, move |_, st, ev: &w::InputEvent, window, cx| match ev {
            w::InputEvent::PressEnter { .. } => {
                let typed = st.read(cx).value().trim().to_string();
                drawer::with(|d| d.suggest.clear());
                browser::defer(move || drawer::go(&typed));
                window.focus(&page_focus, cx);
            }
            w::InputEvent::Change => drawer::url_typed(&st.read(cx).value()),
            // (The address follows the page again; the suggestions go.)
            w::InputEvent::Blur => { drawer::with(|d| d.suggest.clear()); drawer::render(); }
            _ => {}
        })];
        let f = address.read(cx).focus_handle(cx);
        subs.extend(w::watch_focus(&f, window, cx));
        AddressBar { c: AddrCopy::default(), address, page_focus: pf, shown_url: String::new(), height: T::DRAWER_BARS_H - T::TABBAR_H, _subs: subs }
    }

    /// The address follows the page, unless the person is typing in it.
    fn follow(&mut self, url: String, window: &mut Window, cx: &mut Context<Self>) {
        if url == self.shown_url || self.address.read(cx).focus_handle(cx).is_focused(window) { return; }
        self.shown_url = url.clone();
        self.address.update(cx, |st, cx| st.set_value(url, window, cx));
    }

    /// Esc in the address: what was typed goes, the page's address comes
    /// back, and the field lets go (VD urlEl keydown Escape: blur, renderBar).
    fn escape(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let url = drawer::active_tab().map(|t| if t.url == "about:blank" { String::new() } else { t.url }).unwrap_or_default();
        self.shown_url = url.clone();
        self.address.update(cx, |st, cx| st.set_value(url, window, cx));
        drawer::with(|d| d.suggest.clear());
        window.focus(&self.page_focus, cx);
        drawer::render();
    }
}

impl Render for AddressBar {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("drawer-address");
        let c = &self.c;
        // The Network button keeps its icon and takes the tab's tone; Device
        // is lit while a device is set (renderBar: .brd-netbtn.server/.hp/.bad,
        // .brd-devbtn.on); both are off with no tab.
        let net_tone = match c.tone { "server" => Some(T::accent()), "hp" => Some(T::green()), "bad" => Some(T::red()), _ => None };
        let hist = |h: i32| move |_: &ClickEvent, _: &mut Window, _: &mut App| { if let Some(i) = drawer::active_tab().and_then(|t| t.panel) { browser::defer(move || browser::history(i, h)); } };
        let logins = c.logins;
        // Reload: its arrow turns while the page loads (.brd-loading), still Reload.
        let reload = if c.loading {
            w::sized(Button::new("reload").ghost(), None, None, false, w::Ctl::Normal).tooltip("Reload")
                .child(w::spinner(T::ICON_BTN_ICON).icon(IconName::RefreshCw).color(T::text_secondary()))
        } else { w::icon_button("reload", IconName::RefreshCw, "Reload") };
        let bar = w::toolbar()
            .child(w::disabled(w::icon_button("back", IconName::ChevronLeft, "Back"), !c.back).on_click(hist(-1)))
            .child(w::disabled(w::icon_button("forward", IconName::ChevronRight, "Forward"), !c.fwd).on_click(hist(1)))
            .child(w::disabled(reload, !c.has).on_click(hist(0)))
            .child(div().flex_1().min_w_0().child(w::input(&self.address)))
            .when(logins > 0, |d| d.child(w::icon_button("pw-lock", IconName::Lock, if logins == 1 { "A saved login for this site".to_string() } else { format!("{logins} saved logins for this site") })
                .on_click(|_, _, _| passwords::site_menu())))
            .child(spot("net", bar_menu("net", IconName::Network, c.net_tip.clone().into(), net_tone, !c.has, window, cx)))
            .child(spot("device", bar_menu("device", IconName::Smartphone, c.dev_tip.clone().into(), c.dev_on.then(T::accent), !c.has, window, cx)))
            .child(w::disabled(w::icon_toggle("annotate", IconName::MessageSquare, "Annotate the page", c.annotating), !c.has).on_click(|_, _, _| { let on = !drawer::with(|d| d.annotating); drawer::annotate(on); }))
            .child(w::disabled(w::icon_button("devtools", IconName::Terminal, "DevTools"), !c.has).on_click(|_, _, _| browser::defer(|| if let Some(i) = drawer::active_tab().and_then(|t| t.panel) { browser::devtools(i); })));
        let root = div().relative().w_full().flex().flex_col().child(bar)
            .capture_key_down(cx.listener(|this, e: &KeyDownEvent, window, cx| {
                if e.keystroke.key == "escape" && this.address.read(cx).focus_handle(cx).is_focused(window) { this.escape(window, cx); cx.stop_propagation(); }
            }))
            .child(measure(cx.entity()));
        let f = self.address.read(cx).focus_handle(cx);
        w::text_box(&f, root, window, cx)
    }
}

// ─── The password bar (renderPw): save, update or fill ───

struct PwBar {
    c: Option<(String, passwords::Bar)>,
    pw_user: Entity<w::InputState>,
    /// The login picked in a fill bar's menu.
    fill_sel: Option<String>,
    shown_bar: String,
    height: Pixels,
    _subs: Vec<Subscription>,
}

impl Measured for PwBar { fn height(&self) -> Pixels { self.height } fn set_height(&mut self, h: Pixels) { self.height = h; } }

impl PwBar {
    fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let pw_user = cx.new(|cx| w::InputState::new(window, cx).placeholder("Username"));
        let mut subs = vec![cx.subscribe_in(&pw_user, window, |_, st, ev: &w::InputEvent, _, cx| if let w::InputEvent::PressEnter { .. } = ev {
            let u = st.read(cx).value().to_string();
            if let Some(t) = drawer::active_tab() { passwords::save(&t.id, &u); }
        })];
        let f = pw_user.read(cx).focus_handle(cx);
        subs.extend(w::watch_focus(&f, window, cx));
        PwBar { c: None, pw_user, fill_sel: None, shown_bar: String::new(), height: T::DRAWER_BARS_H - T::TABBAR_H, _subs: subs }
    }

    /// A new save offer puts its username in the bar's field.
    fn set(&mut self, bar: Option<(String, passwords::Bar)>, window: &mut Window, cx: &mut Context<Self>) {
        let key = match &bar { Some((t, passwords::Bar::Save { offer, .. })) => format!("{t}:{offer}"), Some((t, _)) => format!("{t}:fill"), None => String::new() };
        if key != self.shown_bar {
            self.shown_bar = key;
            self.fill_sel = None;
            if let Some((_, passwords::Bar::Save { username, .. })) = &bar { let u = username.clone(); self.pw_user.update(cx, |st, cx| st.set_value(u, window, cx)); }
            cx.notify();
        }
        set_copy(&mut self.c, bar, cx);
    }
}

impl Render for PwBar {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("drawer-pw");
        let host = |o: &str| o.split("://").nth(1).unwrap_or(o).to_string();
        let row = div().flex().flex_none().items_center().gap(T::SP_6).px(T::SP_8).py(T::SP_6).bg(T::bg_tertiary()).border_b_1().border_color(T::border())
            .child(div().text_size(T::ICON_SM).text_color(T::accent()).child(IconName::Lock));
        let Some((tab, b)) = self.c.clone() else { return div().into_any_element() };
        let (t1, t2, t3) = (tab.clone(), tab.clone(), tab);
        let row = match b {
            passwords::Bar::Save { origin, update: false, .. } => {
                let user = self.pw_user.clone();
                // (.brd-pwmsg grows from 160 px; the username field up to 180 px, never cut.)
                row.child(div().flex_1().min_w(px(160.)).text_size(T::TEXT_12).text_color(T::text()).child(format!("Save the password for {}?", host(&origin))))
                    .child(div().flex_none().w(px(180.)).child(w::input(&self.pw_user)))
                    .child(w::primary("pw-save", "Save").on_click(move |_, _, cx| passwords::save(&t1, &user.read(cx).value())))
                    .child(w::button("pw-never", "Never").tooltip("Never offer to save passwords for this site").on_click(move |_, _, _| passwords::never(&t2)))
                    .child(w::icon_button("pw-x", IconName::X, "Not now").on_click(move |_, _, _| passwords::dismiss(&t3)))
            }
            passwords::Bar::Save { origin, username, update: true, .. } => {
                row.child(div().flex_1().min_w_0().text_size(T::TEXT_12).text_color(T::text()).flex().gap(T::SP_4)
                        .child("Update the saved password for").child(div().font_weight(T::W_BOLD).child(if username.is_empty() { "this login".to_string() } else { username }))
                        .child(format!("on {}?", host(&origin))))
                    .child(w::primary("pw-save", "Update").on_click(move |_, _, _| passwords::save(&t1, "")))
                    .child(w::icon_button("pw-x", IconName::X, "Not now").on_click(move |_, _, _| passwords::dismiss(&t3)))
            }
            passwords::Bar::Fill { origin, logins } => {
                let sel = self.fill_sel.clone().filter(|s| logins.iter().any(|l| &l.0 == s)).unwrap_or_else(|| logins[0].0.clone());
                let name = logins.iter().find(|l| l.0 == sel).map(|l| if l.1.is_empty() { "(no username)".to_string() } else { l.1.clone() }).unwrap_or_default();
                let labels: Vec<SharedString> = logins.iter().map(|l| if l.1.is_empty() { "(no username)".into() } else { l.1.clone().into() }).collect();
                let on = logins.iter().position(|l| l.0 == sel).unwrap_or(0);
                let ids: Vec<String> = logins.iter().map(|l| l.0.clone()).collect();
                let several = logins.len() > 1;
                let me = cx.entity().downgrade();
                // Several logins: a select of them (.brd-pwpick); one: its name in bold.
                row.child(div().flex_1().min_w(px(160.)).text_size(T::TEXT_12).text_color(T::text()).child(format!("Fill your saved login for {}?", host(&origin))))
                    .when(several, |d| d.child(div().flex_none().max_w(px(180.)).child(w::dropdown_of("pw-pick", labels.clone(), on, false, false,
                        move |i, _, cx| { let id = ids.get(i).cloned(); let _ = me.update(cx, |b, cx| { b.fill_sel = id; cx.notify(); }); }))))
                    .when(!several, |d| d.child(div().flex_none().text_size(T::TEXT_12).font_weight(T::W_BOLD).text_color(T::text()).child(name)))
                    .child(w::primary("pw-fill", "Fill").on_click(move |_, _, _| passwords::fill(&t1, &sel)))
                    .child(w::icon_button("pw-x", IconName::X, "Not for this site (until the app restarts)").on_click(move |_, _, _| passwords::dismiss(&t3)))
            }
        };
        let f = self.pw_user.read(cx).focus_handle(cx);
        w::text_box(&f, div().relative().w_full().child(row).child(measure(cx.entity())), window, cx)
    }
}

// ─── A mark's note field ───

struct NoteBox { note: Entity<w::InputState>, open: bool, height: Pixels, _subs: Vec<Subscription> }

impl Measured for NoteBox { fn height(&self) -> Pixels { self.height } fn set_height(&mut self, h: Pixels) { self.height = h; } }

impl NoteBox {
    fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let note = cx.new(|cx| w::InputState::new(window, cx).placeholder("Note (Enter to keep, Esc to skip)"));
        // Enter keeps the note; a click elsewhere keeps what was typed too
        // (VD askNote: blur keeps a non-empty note, then the field goes).
        let mut subs = vec![cx.subscribe_in(&note, window, |_, st, ev: &w::InputEvent, _, cx| match ev {
            w::InputEvent::PressEnter { .. } | w::InputEvent::Blur => { let t = st.read(cx).value().to_string(); drawer::note(&t, true); }
            _ => {}
        })];
        let f = note.read(cx).focus_handle(cx);
        subs.extend(w::watch_focus(&f, window, cx));
        NoteBox { note, open: false, height: T::CONTROL + T::SP_12, _subs: subs }
    }

    /// A mark's note opened (empty, with the keys) or closed.
    fn set_open(&mut self, open: bool, window: &mut Window, cx: &mut Context<Self>) {
        if open == self.open { return; }
        self.open = open;
        self.note.update(cx, |st, cx| st.set_value("", window, cx));
        if open { self.note.update(cx, |st, cx| st.focus(window, cx)); }
    }
}

impl Render for NoteBox {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("drawer-note");
        let el = div().relative().w_full().p(T::SP_6).rounded(T::R_CONTROL).bg(T::bg_secondary()).border_1().border_color(T::border())
            .on_key_down(|e: &KeyDownEvent, _, _| if e.keystroke.key == "escape" { drawer::note("", false); })
            .child(w::input(&self.note))
            .child(measure(cx.entity()));
        let f = self.note.read(cx).focus_handle(cx);
        w::text_box(&f, el, window, cx)
    }
}

// ─── The address field's suggestions ───

struct SuggestList { rows: Vec<rules::Visit>, height: Pixels }

impl Measured for SuggestList { fn height(&self) -> Pixels { self.height } fn set_height(&mut self, h: Pixels) { self.height = h; } }

impl Render for SuggestList {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("drawer-suggest");
        let mut list = w::card().relative().w_full().p(T::SP_4).bg(T::bg_secondary());
        for (n, h) in self.rows.iter().enumerate() {
            let u = h.url.clone();
            list = list.child(w::address_row(("sug", n), if h.title.is_empty() { h.url.clone() } else { h.title.clone() }, h.url.clone(), "")
                .on_mouse_down(MouseButton::Left, move |_, _, _| { let u = u.clone(); drawer::with(|d| d.suggest.clear()); drawer::render(); browser::defer(move || drawer::go(&u)); }));
        }
        w::layer(list.child(measure(cx.entity())))
    }
}

/// The Network and Device buttons (BD3, BD4; renderBar's .brd-netbtn and
/// .brd-devbtn): the icon in the tab's tone, off with no tab, drawn open
/// while its menu shows. The one menu opens under the button's right edge
/// (netMenu, devMenu: align end), its rows from the drawer (`bar_rows`) as
/// a model, so an answer that comes while it is open shows in it. The
/// Network menu opens once the server has said where each network goes out,
/// and only if the same tab is still the active one.
fn bar_menu(id: &'static str, icon: IconName, tip: SharedString, tone: Option<Hsla>, off: bool, window: &mut Window, cx: &mut App) -> Div {
    let anchor = w::Anchor::of(ElementId::from((SharedString::from(format!("{id}:anchor")), 0usize)), window, cx);
    let mut b = w::disabled(w::icon_button(id, icon, tip), off);
    if w::menu_opener(cx).as_ref().is_some_and(|o| o.as_ref() == id) { b = w::look(b, w::Kind::Open); }
    if let Some(c) = tone { b = b.text_color(c).border_color(c); }
    let a = anchor.clone();
    let b = b.on_click(move |e, _, cx| {
        // A press on the button while its menu was open only closed it (the menu's opener rule).
        if BAR_SHUT.with(|s| s.get()).is_some_and(|(o, at)| o == id && at.elapsed() < std::time::Duration::from_millis(300)) { return; }
        let (a, keyboard) = (a.clone(), e.is_keyboard());
        if id != "net" { return open_bar_menu(id, a.bounds(), keyboard, cx); }
        let tab = drawer::active_tab().map(|t| t.id);
        crate::hpdrawer::refresh_then(move |cx| {
            if drawer::with(|d| d.open) && drawer::active_tab().map(|t| t.id) == tab { open_bar_menu(id, a.bounds(), keyboard, cx); }
        });
    });
    div().relative().flex_none().child(b).child(anchor.measure())
}

thread_local! {
    /// The bar menu that closed last, and when.
    static BAR_SHUT: std::cell::Cell<Option<(&'static str, std::time::Instant)>> = const { std::cell::Cell::new(None) };
}

fn open_bar_menu(id: &'static str, at: Bounds<Pixels>, keyboard: bool, cx: &mut App) {
    let which = if id == "device" { "dev" } else { id };
    let model: std::rc::Rc<dyn Fn(&App) -> Vec<w::MenuRow>> = std::rc::Rc::new(move |_| bar_rows(which));
    let closed = std::rc::Rc::new(move |_: &mut Window, _: &mut App| { BAR_SHUT.with(|s| s.set(Some((id, std::time::Instant::now())))); popped(id, false); });
    w::open_menu(cx, w::Placement::BelowEnd(at), vec![], w::MenuOpts { keyboard, opener: Some(id.into()), closed: Some(closed), model: Some(model), ..Default::default() },
        move |pid, _, _| pick(which, &pid));
    popped(id, true);
}

/// A bar menu's rows in the one menu's terms: each row with its second line
/// (a network's way out) and its value at the right (a size), ticked, and a
/// line before a row that follows an empty group. No title row: the web's
/// names the menu for a screen reader only (menuAt's label).
pub(crate) fn bar_rows(which: &str) -> Vec<w::MenuRow> {
    let (_, items) = drawer::pop_items(which);
    let mut rows = vec![];
    let mut sep = false;
    for p in items {
        match p.kind {
            "group" if p.label.is_empty() => sep = true,
            "group" => { rows.push(w::MenuRow::group(p.label)); sep = false; }
            "note" => { rows.push(w::MenuRow::note(p.label)); sep = false; }
            _ => {
                let mut r = w::MenuRow::item(p.id, p.label).on(p.on).desc(p.desc).value(p.value);
                r.icon = p.icon;
                if std::mem::take(&mut sep) { r = r.sep(); }
                rows.push(r);
            }
        }
    }
    rows
}

/// A popover's rows as the widgets crate's pick menu takes them (made when it opens).
fn pick_items(which: &str) -> Vec<w::PickItem> {
    drawer::pop_items(which).1.into_iter().map(|p| w::PickItem { id: p.id, label: p.label.into(), kind: p.kind, on: p.on, icon: p.icon }).collect()
}

/// A row picked in a popover (the drawer's pop_pick, as its popovers do).
pub(crate) fn pick(which: &str, id: &str) {
    drawer::with(|d| d.pop = which.to_string());
    let id = id.to_string();
    browser::defer(move || drawer::pop_pick(&id));
}

/// A popover opened or closed (by a click on its button, a pick, Esc or a
/// click outside): which one is open, for the driver's state.
fn popped(which: &'static str, open: bool) {
    let which = if which == "device" { "dev" } else { which };
    drawer::with(|d| if open { d.pop = which.to_string() } else if d.pop == which { d.pop.clear() });
    if open && which == "chat" { drawer::fill_chats(); }
}

/// A control whose place the driver reports (`spots` in the drawer's
/// state: the suite clicks the real button, as a person does).
fn spot(name: &'static str, el: impl IntoElement) -> Div {
    div().relative().flex_none().child(el).child(canvas(move |b, _, _| drawer::set_spot(name, b), |_, _, _, _| {}).absolute().top_0().left_0().size_full())
}

#[cfg(test)]
mod tests {
    use super::tab_key;

    #[test]
    fn the_tab_keys_move_as_the_webs_and_stop_at_the_ends() {
        assert_eq!(tab_key("right", 0, 3), Some(1));
        assert_eq!(tab_key("right", 2, 3), None);
        assert_eq!(tab_key("left", 0, 3), None);
        assert_eq!(tab_key("left", 2, 3), Some(1));
        assert_eq!(tab_key("home", 2, 3), Some(0));
        assert_eq!(tab_key("end", 0, 3), Some(2));
        assert_eq!(tab_key("home", 0, 3), None);
        assert_eq!(tab_key("a", 0, 3), None);
    }
}
