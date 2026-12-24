//! The drawer's panels (VD openPanel): History, Clear browsing data, Saved
//! passwords, Homepool for this browser, a module each, and the annotation
//! bar. `DrawerBody`, a cached leaf, shows the open panel or the empty state.

mod annotate;
mod clear;
mod history;
mod homepool;
mod passwords;

pub(crate) use annotate::{AnnBar, AnnCopy};

use crate::{drawer, passwords as pw, ui::set_copy};
use crundi_core::driver::rendered;
use crundi_theme::{IconName, Ico, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

/// A panel's foot (.brd-pf): its buttons at the end, over a hairline.
pub(super) fn foot() -> Div { div().flex().flex_none().justify_end().gap(T::SP_8).px(T::SP_12).py(T::SP_10).border_t_1().border_color(T::border()) }

/// A panel's scrolling body.
fn scroll(body: AnyElement) -> AnyElement { div().id("drawer-panel").flex_1().min_h_0().overflow_y_scroll().child(body).into_any_element() }

/// A row (.brd-chk): its mark, its label and the line under it; the whole row takes the click.
pub(super) fn row(id: impl Into<ElementId>, multi: bool, on: bool, label: impl Into<SharedString>, sub: impl Into<SharedString>, f: impl Fn(bool) + 'static) -> Stateful<Div> {
    chk_row(id, multi, on, false, label, sub, T::text_muted(), f)
}

/// A row that may be off (a network this PC is a node of), its line in a tone of its own.
#[allow(clippy::too_many_arguments)]
pub(super) fn chk_row(id: impl Into<ElementId>, multi: bool, on: bool, off: bool, label: impl Into<SharedString>, sub: impl Into<SharedString>, sub_tone: Hsla, f: impl Fn(bool) + 'static) -> Stateful<Div> {
    let sub: SharedString = sub.into();
    let label: SharedString = label.into();
    // (Its mark: found by its words, as the shared controls are.)
    div().id(id).relative().flex().items_start().gap(T::SP_10).py(T::SP_8).px(T::SP_2).child(w::find::mark(label.clone()))
        .when(!off, |d| d.cursor_pointer().on_click(move |_, _, _| f(if multi { !on } else { true })))
        .when(off, |d| d.opacity(0.5))
        .child(w::choice_mark(multi, on, false))
        .child(div().flex().flex_col().min_w_0().text_size(T::TEXT_13).text_color(T::text()).child(label)
            .when(!sub.is_empty(), |d| d.child(div().pt(T::SP_2).text_size(T::TEXT_12).text_color(sub_tone).child(sub))))
}

#[derive(Clone, PartialEq, Default)]
pub(crate) struct BodyCopy {
    panel: String,
    has_tab: bool,
    /// History: (url, title, how long ago), and its empty line.
    hist: Vec<(String, String, String)>,
    hist_empty: &'static str,
    clr: drawer::Clear,
    /// Passwords: kept here, why not; (id, username, host); the sites never
    /// offered; the login waiting for the PIN; the shown passwords.
    pw_ok: bool,
    pw_reason: String,
    pw_rows: Vec<(String, String, String)>,
    pw_never: Vec<String>,
    pin_for: Option<String>,
    revealed: Vec<(String, String)>,
    /// Homepool for this browser.
    hp: crate::hpdrawer::PanelCopy,
}

impl BodyCopy {
    pub(crate) fn take(panel: &str, has_tab: bool) -> Self {
        let mut c = BodyCopy { panel: panel.to_string(), has_tab, ..Default::default() };
        match panel {
            "history" => { let (rows, empty) = drawer::history_rows(); c.hist = rows; c.hist_empty = empty; }
            "clear" => c.clr = drawer::with(|d| d.clr.clone()),
            "homepool" => c.hp = crate::hpdrawer::panel(),
            "passwords" => {
                (c.pw_ok, c.pw_reason) = pw::status();
                (c.pw_rows, c.pw_never) = pw::panel_rows();
                c.pin_for = pw::pin_for();
                c.revealed = pw::revealed_all();
            }
            _ => {}
        }
        c
    }
}

pub(crate) struct DrawerBody {
    c: BodyCopy,
    hist: Entity<w::InputState>,
    site: Entity<w::InputState>,
    pin: Entity<w::InputState>,
    /// The open panel's own focus: Esc closes it from anywhere in it (BD5).
    focus: FocusHandle,
    _subs: Vec<Subscription>,
}

impl DrawerBody {
    pub(crate) fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let hist = cx.new(|cx| w::InputState::new(window, cx).placeholder("Search history"));
        let site = cx.new(|cx| w::InputState::new(window, cx).placeholder("example.com"));
        let pin = cx.new(|cx| w::InputState::new(window, cx).placeholder("PIN").masked(true));
        let mut subs = vec![
            cx.subscribe_in(&hist, window, |_, st, ev: &w::InputEvent, _, cx| if let w::InputEvent::Change = ev { drawer::history_query(&st.read(cx).value()); }),
            cx.subscribe_in(&pin, window, |_, st, ev: &w::InputEvent, window, cx| if let w::InputEvent::PressEnter { .. } = ev {
                let p = st.read(cx).value().to_string();
                st.update(cx, |s, cx| s.set_value("", window, cx));
                pw::unlock(&p);
            }),
            cx.subscribe_in(&site, window, |_, st, ev: &w::InputEvent, _, cx| if let w::InputEvent::Change = ev {
                let v = st.read(cx).value().to_string();
                drawer::with(|d| d.clr.site = v);
            }),
        ];
        for e in [&hist, &site, &pin] { let f = e.read(cx).focus_handle(cx); subs.extend(w::watch_focus(&f, window, cx)); }
        DrawerBody { c: BodyCopy::default(), hist, site, pin, focus: cx.focus_handle(), _subs: subs }
    }

    pub(crate) fn set(&mut self, c: BodyCopy, window: &mut Window, cx: &mut Context<Self>) {
        if c.panel == "clear" && self.site.read(cx).value() != c.clr.site.as_str() {
            let s = c.clr.site.clone();
            self.site.update(cx, |st, cx| st.set_value(s, window, cx));
        }
        // History opens with its search empty and focused (showHistory: hq.focus());
        // another panel takes the focus itself, so Esc closes it at once.
        if c.panel == "history" && self.c.panel != "history" {
            self.hist.update(cx, |st, cx| st.set_value("", window, cx));
            let f = self.hist.read(cx).focus_handle(cx);
            window.focus(&f, cx);
        } else if !c.panel.is_empty() && c.panel != self.c.panel {
            window.focus(&self.focus, cx);
        }
        set_copy(&mut self.c, c, cx);
    }

    fn panel_el(&self, cx: &mut Context<Self>) -> AnyElement {
        let which = self.c.panel.as_str();
        let head = w::toolbar()
            .child(div().flex_1().text_size(T::TEXT_13).font_weight(T::W_SEMIBOLD).text_color(T::text())
                .child(match which { "history" => "History", "clear" => "Clear browsing data", "passwords" => "Saved passwords", _ => "Homepool for this browser" }))
            .child(w::icon_button("panel-close", IconName::X, "Close").on_click(|_, _, _| drawer::panel_close()));
        let body: AnyElement = match which {
            // The history: up to 200 rows, only those on screen drawn.
            "history" => history::body(self, cx),
            "clear" => clear::body(self, cx),
            "passwords" => passwords::body(self, cx),
            "homepool" => homepool::body(self, cx),
            _ => w::empty("Homepool is not available on this server.").into_any_element(),
        };
        div().flex().flex_col().size_full().min_h_0().bg(T::bg_secondary()).track_focus(&self.focus)
            .on_key_down(|e: &KeyDownEvent, _, cx| if e.keystroke.key == "escape" { drawer::panel_close(); cx.stop_propagation(); })
            .child(head).child(body).into_any_element()
    }
}

impl Render for DrawerBody {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("drawer-body");
        let el: AnyElement = if !self.c.panel.is_empty() {
            self.panel_el(cx)
        } else {
            // BD13: as the web's (DS.empty: globe, the words, Open a tab).
            div().size_full().flex().flex_col().child(
                w::empty_state("No browser tabs in this project yet").icon(Ico::Globe)
                    .action(w::primary_icon("open", IconName::Plus, "Open a tab").on_click(|_, _, _| {
                        match drawer::new_tab(&crate::ctx::project(), drawer::START, "client", true, true) { Ok(_) => drawer::show_active(), Err(e) => crate::ctx::toast_error(&e) }
                    })))
                .into_any_element()
        };
        // In one layer unless one of its text boxes has the focus (its caret).
        let typing = [&self.hist, &self.site, &self.pin].iter().any(|e| e.read(cx).focus_handle(cx).contains_focused(window, cx));
        let root = div().size_full().child(el);
        if typing { root.into_any_element() } else { w::layer(root).into_any_element() }
    }
}
