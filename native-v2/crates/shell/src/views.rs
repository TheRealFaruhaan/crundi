//! The window's views (ARCHITECTURE.md, "The view tree"). The Shell is
//! layout only: its children (the top bar's leaves, Sidebar, ProjectBar,
//! each tab's body, the drawer) are cached views side by side, each
//! observing only what it shows. Layout and wording are the PC client's (the
//! web's #topbar, #sidebar, .tab-bar; native-gpui's shell where it matches).
//!
//! The top bar is a body of the Shell (no view of its own), its leaves side
//! by side (top.rs): Cru's mark, TopBar (the project, the jump search, a
//! panel's chips), TopRight (Telegram, a collaborator's Push / Ask to
//! merge), approvals, the meters, ConnBadge, WinButtons, and ReconnLine
//! along its bottom edge. What moves (the line's sweep) redraws only its
//! own leaf (rules 3 and 6). The
//! sidebar is rail.rs, the tabs tabs.rs.

use crate::{conn, rail::Sidebar, registry, signin::SignIn, slots, tabs::ProjectBar, top::*, Stores};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};
use std::{collections::HashMap, time::Instant};

/// The browser drawer's view (Desktop's: `Shell::set_drawer_view`) and
/// which side it sits on.
#[derive(Clone)]
pub struct Drawer { pub view: AnyView, pub left: bool }

/// Where a window bar was pressed: the window moves only once the mouse
/// moves from there, so a click on a bar's button is a click (on X11 the
/// move takes the pointer until release, eating the click).
#[derive(Default)]
pub(crate) struct BarPress(pub Option<Point<Pixels>>);

impl BarPress {
    pub(crate) fn drag(&mut self, e: &MouseMoveEvent, window: &mut Window) {
        let Some(from) = self.0 else { return };
        if e.pressed_button != Some(MouseButton::Left) { self.0 = None; return; }
        let d = e.position - from;
        if f32::from(d.x).abs() + f32::from(d.y).abs() >= 4. {
            self.0 = None;
            crate::winctl::start_move(window);
        }
    }
}

// ─── The Shell ───

/// The top bar's leaves.
struct Top { bar: Entity<TopBar>, meters: Entity<MetersLeaf>, right: Entity<TopRight>, cru: Entity<CruButton>, appr: Entity<Approvals>, conn: Entity<conn::ConnBadge>, win: Entity<WinButtons>, line: Entity<conn::ReconnLine> }

pub struct Shell {
    stores: Stores,
    top: Top,
    press: BarPress,
    side: Entity<Sidebar>,
    bar: Entity<ProjectBar>,
    pub(crate) sign_in: Entity<SignIn>,
    widths: Entity<slots::Widths>,
    /// Each tab's body, made the first time it is shown.
    tabs: HashMap<String, AnyView>,
    missing: HashMap<String, Entity<NotBuilt>>,
    drawer: Option<Drawer>,
    modal: Entity<w::ModalLayer>,
    ask: AnyView,
    dragging: bool,
    /// Cru's docked column (slots::CruCol): what it shows, its splitter's drag (from the pointer's x and the width then)
    /// and its focus (a separator in the tab order: the arrow keys move it).
    cru_col: Entity<slots::CruCol>,
    cru_drag: Option<(Pixels, Pixels)>,
    cru_split_focus: FocusHandle,
    /// Where the split's drag started: the pointer's x and the drawer's width
    /// then. The drag moves the width by the pointer's travel, never from the
    /// window's edge: a window with client-side decorations (GNOME) has an
    /// inset at each side that the viewport counts, so `width − x` was off by it.
    drag_from: (Pixels, Pixels),
    /// The areas' layers over the window (`register_overlay`), read once here.
    overlays: Vec<AnyView>,
    /// The layers over the dialogs (`register_top_overlay`), read once here.
    top_overlays: Vec<AnyView>,
    /// The notices' layer (notices.rs, P1b's).
    notices: AnyView,
    /// The jump list (Ctrl K), over the panels.
    jump: Entity<crate::jump::JumpView>,
    root_focus: FocusHandle,
    /// Cru's push to talk is held (its shortcut, ptt.rs).
    ptt_held: bool,
    /// The element that had the keys at the last render (F137: see render).
    seen_focus: Option<FocusHandle>,
    /// What the Shell lays out, copied from Session, Nav and the top bar's
    /// widths when they change (it never reads them while rendering: a
    /// notify on either that changes none of this draws no frame;
    /// ARCHITECTURE.md, rule 1).
    lay: ShellLayout,
    _subs: Vec<Subscription>,
}

/// The Shell's layout inputs: signed in, the tab, the fold, the drawer, the
/// top bar's measured leaves (usage badge, right buttons, connection, window buttons).
#[derive(Clone, PartialEq)]
struct ShellLayout { signed_in: bool, server_over: bool, tab: String, folded: bool, fold_from: Option<(Pixels, Instant)>, drawer_open: bool, drawer_w: Pixels, tw: [Pixels; 6], cru_w: Option<Pixels> }

impl ShellLayout {
    fn of(stores: &Stores, widths: &Entity<slots::Widths>, cru: &Entity<slots::CruCol>, cx: &App) -> Self {
        let n = stores.nav.read(cx);
        let wd = &widths.read(cx).0;
        // At least 1: a cached leaf 0 wide lies wholly outside its clip and is
        // skipped (vendor/gpui view.rs), dirty or not, so a leaf that starts
        // empty (Telegram, things waiting) would never draw or measure itself.
        let g = |k| wd.get(k).copied().unwrap_or(px(0.)).max(px(1.));
        ShellLayout { signed_in: stores.session.read(cx).signed_in(), server_over: stores.session.read(cx).server_over, tab: n.tab.clone(), folded: n.folded, fold_from: n.fold_from, drawer_open: n.drawer_open, drawer_w: n.drawer_w,
            tw: [g("meters"), g("right"), g("cru"), g("appr"), g("conn"), g("win")], cru_w: cru.read(cx).0.as_ref().map(|c| c.width) }
    }
}

impl Shell {
    pub fn new(stores: Stores, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let c = conn::conn(cx);
        let stores2 = stores.clone();
        let top = Top {
            bar: cx.new(|cx| TopBar::new(stores.clone(), cx)),
            meters: cx.new(|cx| MetersLeaf::new(stores.clone(), cx)),
            right: cx.new(|cx| TopRight::new(stores.clone(), cx)),
            cru: cx.new(|cx| CruButton::new(stores.clone(), cx)),
            appr: cx.new(|cx| Approvals::new(stores.clone(), cx)),
            conn: cx.new(|cx| conn::ConnBadge::new(c.clone(), cx)),
            win: cx.new(|_| WinButtons),
            line: cx.new(|cx| conn::ReconnLine::new(c.clone(), cx)),
        };
        let side = cx.new(|cx| Sidebar::new(stores.clone(), cx));
        let bar = cx.new(|cx| ProjectBar::new(stores.clone(), cx));
        let sign_in = cx.new(|cx| SignIn::new(stores.clone(), window, cx));
        let widths = slots::widths(cx);
        // The Shell re-renders only when its layout changes: signed in or out
        // (the session's event, not its every notify), the tab, the fold, the
        // drawer, a top bar leaf's width.
        let cru_col = slots::cru_col(cx);
        let relay = |this: &mut Self, cx: &mut Context<Self>| { let l = ShellLayout::of(&this.stores, &this.widths, &this.cru_col, cx); if l != this.lay { this.lay = l; cx.notify(); } };
        let mut subs = vec![
            cx.subscribe(&stores.session, move |this, _, _: &crate::SessionEvent, cx| relay(this, cx)),
            cx.observe(&stores.nav, move |this, _, cx| relay(this, cx)),
            cx.observe(&widths, move |this, _, cx| relay(this, cx)),
            // Cru docked or not, its width; a new column (another view) is drawn too.
            cx.observe(&cru_col, move |this, _, cx| { relay(this, cx); cx.notify(); }),
        ];
        let lay = ShellLayout::of(&stores, &widths, &cru_col, cx);
        let modal = w::modal_layer(cx);
        let ask = w::ask_layer(cx);
        // A focused element gone (a closed drawer's field, Cru's screen): the focus goes to its
        // nearest focusable ancestor still drawn, else to the window's root, never to nothing
        // (GPUI sends keys along the focused element's path only: with none, the window's own
        // shortcuts, Cru's push to talk, would hear no key). As native-gpui's Shell.
        subs.push(cx.on_focus_lost(window, |this: &mut Self, window, cx| {
            let to = window.focus_lost_restore_target(cx).unwrap_or_else(|| this.root_focus.clone());
            window.focus(&to, cx);
        }));
        // Somebody is there: the window's focus (presence.rs).
        subs.push(cx.observe_window_activation(window, |_, window, cx| crate::presence::set_focused(window.is_window_active(), cx)));
        crate::presence::set_focused(window.is_window_active(), cx);
        cx.set_global(ShellHandle(cx.entity().downgrade()));
        Shell { stores, top, side, bar, sign_in, widths, tabs: HashMap::new(), missing: HashMap::new(), drawer: None, modal, ask, dragging: false, cru_col, cru_drag: None, cru_split_focus: cx.focus_handle().tab_index(0).tab_stop(true), drag_from: (px(0.), px(0.)), press: BarPress::default(), overlays: cx.try_global::<crate::Overlays>().map(|o| o.0.clone()).unwrap_or_default(), top_overlays: cx.try_global::<crate::TopOverlays>().map(|o| o.0.clone()).unwrap_or_default(), notices: crate::notices::layer(cx), jump: cx.new(|cx| crate::jump::JumpView::new(stores2.clone(), cx)), root_focus: cx.focus_handle(), ptt_held: false, seen_focus: None, lay, _subs: subs }
    }

    /// The browser drawer's view (Desktop registers it).
    pub fn set_drawer_view(&mut self, d: Option<Drawer>, cx: &mut Context<Self>) { self.drawer = d; cx.notify(); }

    /// A tab's body: the registered area's view, made once.
    fn body(&mut self, tab: &str, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        if !self.tabs.contains_key(tab) {
            if let Some(make) = registry::tab_maker(cx, tab) {
                let v = make(&self.stores, window, cx);
                self.tabs.insert(tab.to_string(), v);
            }
        }
        // Cached here (rule 3): with GPUI patch (a) a cached view that renders
        // again keeps its clean cached leaves, so a tab's notify (the
        // Workbench's, on every pane's change) no longer renders the Shell,
        // and a Shell change (the top bar, an overlay) no longer renders the tab.
        if let Some(v) = self.tabs.get(tab) { return v.clone().cached(StyleRefinement::default().size_full()).into_any_element(); }
        let t = tab.to_string();
        let v = self.missing.entry(t.clone()).or_insert_with(|| cx.new(|_| NotBuilt(t))).clone();
        v.cached(StyleRefinement::default().size_full()).into_any_element()
    }

    /// The top bar: its leaves side by side (a body, no view of its own:
    /// a cached view around cached leaves would re-render them all with any
    /// one of them, rule 3).
    fn top_bar(&self, cx: &mut Context<Self>) -> Stateful<Div> {
        let s = || StyleRefinement::default();
        let [wp, wr, wm, wa, wc, ww] = self.lay.tw;
        let t = &self.top;
        div().id("topbar").relative().flex().flex_none().w_full().h(T::SHL_TOP).bg(T::bg0()).border_b_1().border_color(T::line())
            .on_mouse_down(MouseButton::Left, cx.listener(|this, e: &MouseDownEvent, _, _| this.press.0 = (e.click_count == 1).then_some(e.position)))
            .on_mouse_move(cx.listener(|this, e: &MouseMoveEvent, window, _| this.press.drag(e, window)))
            .on_mouse_up(MouseButton::Left, cx.listener(|this, _, _, _| this.press.0 = None))
            .on_click(|e, window, _| if e.click_count() == 2 { crate::winctl::toggle_maximize(window); })
            // The mark, Cru's way in, at the bar's left (8.1).
            .child(t.cru.clone().cached(s().flex_none().h_full().w(wm)))
            .child(t.bar.clone().cached(s().flex_1().min_w_0().h_full()))
            // Push, Ask to merge, Telegram offline; things waiting; the meters' place; a line; the connection.
            .child(t.right.clone().cached(s().flex_none().h_full().w(wr)))
            .child(t.appr.clone().cached(s().flex_none().h_full().w(wa)))
            .child(t.meters.clone().cached(s().flex_none().h_full().w(wp)))
            .child(div().flex_none().self_center().ml(T::S_2).w(px(1.)).h(T::S_4).bg(T::line()))
            .child(t.conn.clone().cached(s().flex_none().h_full().w(wc)))
            .child(t.win.clone().cached(s().flex_none().h_full().w(ww)))
            .child(t.line.clone().cached(s().absolute().left_0().right_0().bottom_0().h(T::SP_2)))
    }
}

/// What the window keeps beside Cru's column, for the form rule (crundi_core::cru_forms): its width, the rail as laid
/// out (56 under 1024 with the names over the workbench), the browser drawer open and how wide. `dock` and `cru` are the
/// caller's (the choice and the width stored).
pub fn cru_room(window: &Window, cx: &App) -> crundi_core::cru_forms::FormIn {
    let n = crate::stores(cx).nav.read(cx);
    let width = window.viewport_size().width;
    let rail = if !n.folded && width < T::RAIL_OVER_BELOW { T::SHL_RAIL } else { crate::nav::sidebar_width(n.folded, n.fold_from).0 };
    crundi_core::cru_forms::FormIn { width: f32::from(width) as f64, drawer_open: n.drawer_open, rail: f32::from(rail) as f64, browser: Some(f32::from(n.drawer_w) as f64), ..Default::default() }
}

impl Shell {
    /// The docked column's width as the splitter moves it (`clamp_width`: 320 to 560, the workbench keeping 420).
    fn cru_set_w(&mut self, w: Pixels, keep: bool, window: &Window, cx: &mut Context<Self>) {
        let w = px(crundi_core::cru_forms::clamp_width(f32::from(w).round() as f64, &cru_room(window, cx)) as f32);
        let kept = self.cru_col.update(cx, |c, cx| {
            let col = c.0.as_mut()?;
            if col.width != w { col.width = w; cx.notify(); }
            Some(col.kept.clone())
        });
        if keep && let Some(k) = kept { k(w, cx); }
    }
}

struct ShellHandle(WeakEntity<Shell>);
impl Global for ShellHandle {}

/// The window's Shell (None before the window opens). For handlers only.
pub fn shell(cx: &App) -> Option<Entity<Shell>> { cx.try_global::<ShellHandle>().and_then(|h| h.0.upgrade()) }

/// More's menu, as a press on More opens it (the driver's "tab-more").
/// The switcher as a press on `Project ▾` opens it: under the button, the button open (the driver).
pub(crate) fn open_switcher(cx: &mut App) {
    let Some(sh) = shell(cx) else { return };
    let bar = sh.read(cx).top.bar.clone();
    bar.update(cx, |b, cx| b.press_switcher(cx));
}

pub(crate) fn open_more(cx: &mut App) {
    let Some(sh) = shell(cx) else { return };
    let bar = sh.read(cx).bar.clone();
    bar.update(cx, |b, cx| b.open_more(cx));
}

impl Render for Shell {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        if window.focused(cx).is_none() { window.focus(&self.root_focus, cx); }
        // F137: GPUI runs focus listeners (on_focus, on_blur, on_focus_in/out,
        // an input's Focus and Blur) inside the draw, after paint, where a
        // notify marks the view dirty but asks for no frame: the view would
        // stay stale (a blurred box's caret, its layer) until something else
        // draws, an idle frame much later. Every focus change goes through
        // window.focus or blur, which re-render the whole window, the Shell
        // with it: so when the keys moved, one more frame is asked for, and it
        // draws what those listeners changed (nothing else is dirty).
        let now = window.focused(cx);
        if now != self.seen_focus {
            self.seen_focus = now;
            let me = cx.entity().entity_id();
            window.on_next_frame(move |_, cx| cx.notify(me));
        }
        let root = div().key_context("CrundiWindow").relative().flex().flex_col().size_full().bg(T::bg()).text_color(T::text()).text_size(T::TEXT_13).font(crundi_theme::ui_font())
            .child(div().absolute().size_0().track_focus(&self.root_focus))
            // Every move of the pointer, for the tips: one pressed stays away
            // until the pointer has left its element (w::tip, F213).
            .child(canvas(|_, _, _| {}, |_, _, window, _| {
                window.on_mouse_event(|_: &MouseMoveEvent, phase, _, cx| if phase == DispatchPhase::Capture { w::tip::pointer_moved(); crate::presence::note_input(cx); });
                // Somebody is there (presence.rs): a press or the wheel, noted as a time.
                window.on_mouse_event(|_: &MouseDownEvent, phase, _, cx| if phase == DispatchPhase::Capture { crate::presence::note_input(cx); });
                window.on_mouse_event(|_: &ScrollEvent, phase, _, cx| if phase == DispatchPhase::Capture { crate::presence::note_input(cx); });
            }).absolute().size_0());
        let l = self.lay.clone();
        if !l.signed_in || l.server_over {
            return root.child(self.sign_in.clone().cached(StyleRefinement::default().size_full()))
                .child(self.notices.clone().cached(StyleRefinement::default().absolute().top_0().left_0().size_full()))
                .child(self.modal.clone())
                .child(self.ask.clone())
                .into_any_element();
        }
        let (tab, drawer_open, drawer_w) = (l.tab, l.drawer_open, l.drawer_w);
        let (sw, easing) = crate::nav::sidebar_width(l.folded, l.fold_from);
        // The fold's ease: frames only while it runs (rule 6).
        if easing { window.request_animation_frame(); }
        let body = self.body(&tab, window, cx);
        let project = div().flex().flex_col().flex_1().min_w_0().min_h_0()
            .child(self.bar.clone().cached(StyleRefinement::default().w_full().h(T::SHL_TABS).flex_none()))
            // Not cached: a cached view is laid out at the style it is given, and the strip is as high as its notice, or nothing.
            .child(crate::notices::strip(cx))
            .child(div().flex().flex_col().flex_1().min_h_0().child(body));
        let drawer = self.drawer.clone().filter(|_| drawer_open);
        let left = drawer.as_ref().is_some_and(|d| d.left);
        let split = w::col_split("drawer-split", self.dragging)
            .tooltip(w::tooltip("Drag to resize; double-click to reset"))
            .on_mouse_down(MouseButton::Left, cx.listener(|this, e: &MouseDownEvent, _, cx| {
                if e.click_count >= 2 { this.stores.nav.update(cx, |n, cx| { n.drawer_w = T::DRAWER_W; cx.notify(); }); this.dragging = false; } else { this.dragging = true; this.drag_from = (e.position.x, this.stores.nav.read(cx).drawer_w); }
                cx.notify();
            }));
        // Cru docked (slots::CruCol): her splitter and column at the window's right edge, after the drawer (the web's
        // order). The splitter: a drag, a double-click back to 380, and in the tab order Left widens her by 16, Right
        // narrows, Home resets (redesign-8-3.md 6.1).
        let cru = l.cru_w.zip(self.cru_col.read(cx).0.as_ref().map(|c| c.view.clone())).map(|(cw, v)| {
            let on = self.cru_drag.is_some() || self.cru_split_focus.is_focused(window);
            let split = w::col_split("cru-split", on)
                .track_focus(&self.cru_split_focus)
                .tooltip(w::tooltip("Drag to resize; double-click to reset"))
                .child(w::find::label_mark("Resize Cru"))
                .on_mouse_down(MouseButton::Left, cx.listener(|this, e: &MouseDownEvent, window, cx| {
                    if e.click_count >= 2 { this.cru_drag = None; this.cru_set_w(px(crundi_core::cru_forms::DOCK_W as f32), true, window, cx); }
                    else if let Some(w0) = crate::cru_column_width(cx) { this.cru_drag = Some((e.position.x, w0)); }
                    cx.notify();
                }))
                .on_key_down(cx.listener(|this, e: &KeyDownEvent, window, cx| {
                    let Some(w0) = crate::cru_column_width(cx) else { return };
                    let step = px(crundi_core::cru_forms::KEY_STEP as f32);
                    let w = match e.keystroke.key.as_str() { "left" => w0 + step, "right" => w0 - step, "home" => px(crundi_core::cru_forms::DOCK_W as f32), _ => return };
                    if e.keystroke.modifiers.modified() { return; }
                    cx.stop_propagation();
                    this.cru_set_w(w, true, window, cx);
                }));
            let col = div().id("cru-dock").flex_none().w(cw).h_full().min_w_0().min_h_0().overflow_hidden().border_l_1().border_color(T::line()).bg(T::bg1())
                .child(v.cached(StyleRefinement::default().size_full()));
            (split, col)
        });
        // The drawer's layout (Desktop's), cached here (F151): a notify of
        // another view under the Shell (a chat's log, the workbench) replays
        // it. Its bars and page are its own cached leaves, kept when a page's
        // frame redraws the layout (vendor/gpui/PATCH.md (a)).
        let dview = drawer.map(|d| div().flex_none().w(drawer_w).h_full().min_h_0().child(d.view.cached(StyleRefinement::default().size_full())));
        // Under 1024 the names list lies over the workbench, the rail's 56 kept
        // in the layout (F224): opening it lays the panels out not at all.
        let over = !l.folded && window.viewport_size().width < T::RAIL_OVER_BELOW;
        let main = if over { div().relative().flex().flex_1().min_h_0().child(div().flex_none().w(T::SHL_RAIL).h_full()) }
            else { div().relative().flex().flex_1().min_h_0().child(self.side.clone().cached(StyleRefinement::default().w(sw).h_full().flex_none())) };
        let main = match dview {
            Some(v) if left => main.child(v).child(split).child(project),
            Some(v) => main.child(project).child(split).child(v),
            None => main.child(project),
        };
        let main = match cru { Some((split, col)) => main.child(split).child(col), None => main };
        let main = if over { main.child(self.side.clone().cached(StyleRefinement::default().absolute().top_0().left_0().bottom_0().w(sw))) } else { main };
        let top = self.top_bar(cx);
        root
            .on_mouse_move(cx.listener(|this, e: &MouseMoveEvent, window, cx| {
                // Cru's splitter: her column at the right widens as the pointer goes left.
                if let Some((x0, w0)) = this.cru_drag {
                    if e.pressed_button != Some(MouseButton::Left) { this.cru_drag = None; this.cru_set_w(w0 + (x0 - e.position.x), true, window, cx); cx.notify(); return; }
                    this.cru_set_w(w0 + (x0 - e.position.x), false, window, cx);
                    return;
                }
                if !this.dragging { return; }
                if e.pressed_button != Some(MouseButton::Left) { this.dragging = false; cx.notify(); return; }
                let total = window.viewport_size().width;
                let left = this.drawer.as_ref().is_some_and(|d| d.left);
                let (x0, w0) = this.drag_from;
                let wd = if left { w0 + (e.position.x - x0) } else { w0 + (x0 - e.position.x) };
                // The workbench keeps 420 beside the drawer and Cru's docked column with its splitter.
                let cru = crate::cru_column_width(cx).map(|w| w + T::SHL_SPLIT).unwrap_or(px(0.));
                let wd = wd.clamp(T::DRAWER_MIN, (total - T::DRAWER_RESERVE - cru).max(T::DRAWER_MIN));
                this.stores.nav.update(cx, |n, cx| { n.drawer_w = wd; cx.notify(); });
            }))
            .on_mouse_up(MouseButton::Left, cx.listener(|this, _, window, cx| {
                if this.dragging { this.dragging = false; cx.notify(); }
                // Let go: the width is kept (the web's on pointerup).
                if this.cru_drag.take().is_some() { let w = crate::cru_column_width(cx).unwrap_or(px(crundi_core::cru_forms::DOCK_W as f32)); this.cru_set_w(w, true, window, cx); cx.notify(); }
            }))
            // Cru's push to talk (the web's default, Ctrl+Space; per device, ptt.rs): held, Cru
            // opens listening (or stops talking); let go, what was heard goes (Desktop's actions).
            // Settings may be waiting for the next key to become the shortcut.
            .capture_key_down(cx.listener(|this, e: &KeyDownEvent, window, cx| {
                crate::presence::note_input(cx);
                if crate::ptt::capture(cx, &e.keystroke) { cx.stop_propagation(); return; }
                if crate::ptt::matches(&crate::ptt::get(), &e.keystroke) {
                    cx.stop_propagation();
                    if !this.ptt_held && !e.is_held { this.ptt_held = true; registry::run_action(&this.stores.clone(), "cru-ptt", window, cx); }
                }
            }))
            // Ctrl K: the jump list, from anywhere that let the key through
            // (a page in the drawer, a terminal's own screen keep it), not over a dialog.
            .on_key_down(cx.listener(|this, e: &KeyDownEvent, window, cx| {
                if crate::jump::is_ctrl_k(&e.keystroke) && crate::jump::keys_free(window, cx) { cx.stop_propagation(); crate::jump::toggle(&this.stores, cx); return; }
                // Escape after a press on the page: what floats over it closes (crate::esc_anywhere),
                // unless a field, a kit popover or sheet has the keys, or a menu or dialog is open (they take their own Escape).
                let typing = window.context_stack().iter().any(|c| ["Input", "Popover", "PopoverContent", "Select", "Sheet"].iter().any(|k| c.contains(k)));
                if e.keystroke.key == "escape" && !e.keystroke.modifiers.modified() && !typing && crundi_widgets::menu_opener(cx).is_none()
                    && crate::jump::keys_free(window, cx) && crate::esc_anywhere(window, cx) { cx.stop_propagation(); }
            }))
            .capture_key_up(cx.listener(|this, e: &KeyUpEvent, window, cx| {
                if this.ptt_held && crate::ptt::releases(&crate::ptt::get(), &e.keystroke.key) { this.ptt_held = false; registry::run_action(&this.stores.clone(), "cru-ptt-up", window, cx); }
            }))
            .child(top)
            .child(main)
            .children(self.overlays.iter().map(|v| v.clone().cached(StyleRefinement::default().absolute().top_0().left_0().size_full())))
            .child(self.notices.clone().cached(StyleRefinement::default().absolute().top_0().left_0().size_full()))
            .child(self.jump.clone().cached(StyleRefinement::default().absolute().top_0().left_0().size_full()))
            .child(self.modal.clone())
            .child(self.ask.clone())
            .children(self.top_overlays.iter().map(|v| v.clone().cached(StyleRefinement::default().absolute().top_0().left_0().size_full())))
            .into_any_element()
    }
}

/// A tab no area draws yet.
pub struct NotBuilt(String);
impl Render for NotBuilt {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        w::empty(format!("{} is not built yet in the v2 client.", registry::tab_label(&self.0)))
    }
}
/// The driver's look at the shell's own parts (merged into "state").
pub fn driver_state(stores: &Stores, cx: &App) -> Value {
    let c = conn::conn_read(cx);
    let p = stores.projects.read(cx);
    let s = stores.session.read(cx);
    let u = stores.usage.read(cx);
    json!({
        "conn": c.map(|c| { let (label, _, tip) = c.badge_look(); let host = s.api.as_ref().map(|a| host_of(a.base())).unwrap_or_default();
            json!({ "badge": label, "tip": tip, "line": format!("{:?}", c.line), "word": c.word().0, "tone": c.word().1, "dotTip": c.tip(&host), "pop": c.pop_rows(&host, u.tg.as_ref(), p.collaborator()) }) }),
        // The meters' model (8.2): the pair, its sentence and label.
        "meters": meters_props(&u.meters),
        "presence": crate::presence::props(cx),
        // Cru's docked column: its width, null while she is not docked.
        "cruColumn": crate::cru_column_width(cx).map(f32::from),
        "jump": crate::jump::props(cx),
        "railNames": !stores.nav.read(cx).folded,
        "railRows": crate::rail::rows_props(),
        "tabsFold": crate::tabs::fold_props(),
        // The top bar's fold by fit (8.1): its step, what it needs and has.
        "topFit": cx.try_global::<crate::top::TopFitH>().map(|h| h.0.read(cx).props()),
        // A new message's line in the project name's place (3.5 s), null when none.
        "nameFlash": crate::top::flash_props(cx),
        // Icon… open: its step, the source line, busy, the error (null when closed).
        "iconDlg": crate::icon_dlg::driver_state(cx),
        // An open context menu (the project's, the switcher, More).
        "shellMenu": w::menu_props(cx),
        "tgBadge": tg_badge(&u.tg).map(|t| t.0),
        "projectName": if p.open.is_empty() { "No project".to_string() } else { p.open_name() },
        "role": p.role, "mode": p.mode,
        "rows": p.list.iter().map(|x| json!({ "alias": x.alias, "heart": x.heart.map(|h| json!([h.0, h.1])), "heartTip": x.heart_tip(), "sched": x.sched, "factory": x.factory_tip() })).collect::<Vec<_>>(),
        // The rail's items as project::facts says them: the dot and the whole line (its tooltip).
        "rail": p.list.iter().map(|x| json!({ "alias": x.alias, "dot": x.dot, "line": x.line() })).collect::<Vec<_>>(),
        "signin": { "setupRequired": s.setup_required, "enrol": s.enrol.is_some(), "enrolSecret": s.enrol.as_ref().map(|e| e.0.clone()), "collab": s.collab, "bootSlow": s.boot_slow, "serverOver": s.server_over, "serverNote": s.server_note,
            "rects": crate::signin::rects(),
            "prompt": crate::signin::prompt(s.setup_required, s.offer_telegram, s.offer_google, s.offer_github, s.offer_password), "screen": crate::signin::said() },
        "localScreen": local_props(cx),
    })
}

fn meters_props(m: &crate::usage::Meters) -> Value {
    let side = |x: &Option<crate::usage::Meter>| x.as_ref().map(|x| json!({ "label": x.label, "used": x.model.used, "word": x.model.word, "reset": x.model.reset, "ahead": x.model.ahead, "known": x.model.known }));
    json!({ "five": side(&m.five), "week": side(&m.week), "unavailable": m.unavailable, "stale": m.stale, "title": m.title, "label": m.label })
}

/// "crundi.example:4000" from "https://crundi.example:4000/" (the web's location.host).
pub(crate) fn host_of(base: &str) -> String {
    let rest = base.split_once("://").map(|(_, r)| r).unwrap_or(base);
    rest.split('/').next().unwrap_or("").to_string()
}

/// Local mode's screens, for the driver: what the window shows of it.
fn local_props(cx: &App) -> Value {
    let l = cx.try_global::<crate::local::LocalHandleRead>().map(|h| h.0.read(cx).clone()).unwrap_or_default();
    let si = shell(cx).map(|sh| sh.read(cx).sign_in.clone());
    let wiz = si.as_ref().map(|si| si.read(cx).local_screen.read(cx).props(cx));
    let remote = si.as_ref().map(|si| si.read(cx).srv_remote_now());
    json!({ "bundled": l.bundled, "active": l.active, "status": l.status, "label": crate::local::status_label(&l.status), "logs": l.logs.len(), "lastLog": l.logs.last(), "wizard": l.wizard, "setup": wiz, "serverRemote": remote })
}

