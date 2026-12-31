//! DS › Panel frame and header (ds.css `.ds-pn`, `.ds-ph`): one header for
//! every panel kind, 40 high, 12 in on the left and 4 on the right, a `line`
//! under it. In order: the kind's icon 15 `t3` (the drag handle), the title
//! 13/500 `t1` (a button: Rename; truncates first), the "You named this"
//! pencil 12 `t3`, the kind 12 `t3`, the state 12 `t2` after its dot; then
//! the tools, 2 apart, in a fixed order: the panel's own, "…", pin, full
//! screen, close. Close asks once ("Sure?" in `bad` on `bad_dim`); in full
//! screen Full screen is Leave full screen and there is no Close.
//!
//! It folds by the panel's width: under 520 the kind goes, under 360 every
//! tool but "…" and Close goes (the panel lists them in its "…" menu:
//! `folds` says which). The frame (`panel_frame`): a `line` edge, radius 12,
//! `bg1`; focused `line_2`; full screen no edge, square, on `bg0`.
//!
//! In a window of its own (`window`, DS › Panels in their own window) the
//! header is the window's title bar: no pin and no Full screen; after "…"
//! the window's minimise, maximise and close from the top bar's set
//! (`win_button`), 4 after the tools.

use crate::{icon_button, icon_toggle, ico_button, looks::{self, Kind}};
use crundi_theme::{Ico, IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::button::Button;
use std::rc::Rc;

type Click = Rc<dyn Fn(&ClickEvent, &mut Window, &mut App)>;

/// What a header at `width` hides: (the kind, the tools).
pub fn folds(width: Pixels) -> (bool, bool) { (width < T::PH_FOLD_KIND, width < T::PH_FOLD_TOOLS) }

/// The panel's frame; its header and body go in it.
pub fn panel_frame(focused: bool, full: bool) -> Div {
    let d = div().flex().flex_col().min_w_0().min_h_0().overflow_hidden();
    if full { d.bg(T::bg0()) } else { d.rounded(T::R_PANEL).border_1().border_color(if focused { T::line_2() } else { T::line() }).bg(T::bg1()) }
}

/// A header: `id` names its parts (title, more, pin, full, close).
pub fn panel_head(id: impl Into<ElementId>, icon: IconName, title: impl Into<SharedString>) -> PanelHead {
    PanelHead {
        id: id.into(), icon, title: title.into(), mark: false, kind: None, state: None, tools: Vec::new(), width: None,
        full: false, armed: false, pinned: false, title_focus: None, title_ring: false, on_title: None, on_more: None, on_pin: None,
        on_full: None, on_close: None, on_icon_down: None, more_open: false, more_at: None,
        title_el: None, fold: None, since: None, live: false, icon_tip: None, icon_el: None, chip: None, tag: None, state_tip: None, close_tip: None,
        window: None,
    }
}

#[derive(IntoElement)]
pub struct PanelHead {
    id: ElementId,
    icon: IconName,
    title: SharedString,
    mark: bool,
    kind: Option<SharedString>,
    state: Option<(SharedString, SharedString)>,
    tools: Vec<AnyElement>,
    width: Option<Pixels>,
    full: bool,
    armed: bool,
    pinned: bool,
    title_focus: Option<FocusHandle>,
    title_ring: bool,
    on_title: Option<Click>,
    on_more: Option<Click>,
    on_pin: Option<Click>,
    on_full: Option<Click>,
    on_close: Option<Click>,
    on_icon_down: Option<Rc<dyn Fn(&MouseDownEvent, &mut Window, &mut App)>>,
    more_open: bool,
    /// Where its "…" is drawn, kept as it is drawn (its menu's right edge goes on it).
    more_at: Option<crate::Anchor>,
    title_el: Option<AnyElement>,
    fold: Option<(bool, bool)>,
    since: Option<i64>,
    live: bool,
    icon_tip: Option<SharedString>,
    icon_el: Option<AnyElement>,
    chip: Option<AnyElement>,
    /// A tag beside the title that stays at every width, cut before the title is (a worktree's branch).
    tag: Option<AnyElement>,
    state_tip: Option<SharedString>,
    close_tip: Option<SharedString>,
    /// In a window of its own: minimise's and maximise's presses.
    window: Option<(Click, Click)>,
}

impl PanelHead {
    /// In the icon's place: the panel's own (a chat's chosen icon at 15).
    pub fn icon_el(mut self, e: impl IntoElement) -> Self { self.icon_el = Some(e.into_any_element()); self }
    /// After the kind's word (a chat's PC chip); it folds with the kind.
    pub fn chip(mut self, e: impl IntoElement) -> Self { self.chip = Some(e.into_any_element()); self }
    /// A tag beside the title kept at every width (it shrinks and cuts its words; the kind and chips fold first).
    pub fn tag(mut self, e: impl IntoElement) -> Self { self.tag = Some(e.into_any_element()); self }
    /// The state's tooltip (what a chat waits on, in the server's words).
    pub fn state_tip(mut self, t: impl Into<SharedString>) -> Self { self.state_tip = Some(t.into()); self }
    /// Close's tooltip when it is not "Close" (a parked pane's "Close this pane for good").
    pub fn close_tip(mut self, t: impl Into<SharedString>) -> Self { self.close_tip = Some(t.into()); self }
    /// In the title's place (a rename's field).
    pub fn title_el(mut self, e: impl IntoElement) -> Self { self.title_el = Some(e.into_any_element()); self }
    /// The folds as the caller worked them out (a chat's own steps, its
    /// width set by its host): (the kind goes, Pin and Full screen go). The
    /// tools given are then drawn as given (the caller left out what folded).
    pub fn fold(mut self, kind: bool, controls: bool) -> Self { self.fold = Some((kind, controls)); self }
    /// A working state's clock after its word ("Working 0:42", mono), since
    /// this time (ms since 1970): the one shared clock (`elapsed`).
    pub fn since(mut self, ms: i64) -> Self { self.since = Some(ms); self }
    /// The state's dot breathes (a chat at work).
    pub fn live(mut self, on: bool) -> Self { self.live = on; self }
    /// The icon's tooltip ("Drag to move").
    pub fn icon_tip(mut self, t: impl Into<SharedString>) -> Self { self.icon_tip = Some(t.into()); self }
    /// The "You named this" pencil after the title.
    pub fn mark(mut self, on: bool) -> Self { self.mark = on; self }
    /// The kind ("Chat", "Terminal"; folds under 520).
    pub fn kind(mut self, k: impl Into<SharedString>) -> Self { self.kind = Some(k.into()); self }
    /// The state after its dot: a tone ("ok", "warn", "bad", "idle",
    /// "parked") and its word ("Working").
    pub fn state(mut self, tone: impl Into<SharedString>, word: impl Into<SharedString>) -> Self { self.state = Some((tone.into(), word.into())); self }
    /// The panel's own tools (a plan pill, Secrets, Text size, Refresh), in
    /// order, before "…"; they fold under 360.
    pub fn tool(mut self, t: impl IntoElement) -> Self { self.tools.push(t.into_any_element()); self }
    /// The panel's width, for the folds, when the caller knows it; without
    /// it the header folds by its own bounds, as last laid out (a panel's
    /// width is its header's and its two 1 px edges).
    pub fn width(mut self, w: Pixels) -> Self { self.width = Some(w); self }
    /// Full screen: Leave full screen and no Close.
    pub fn full(mut self, on: bool) -> Self { self.full = on; self }
    /// Close armed: "Sure?" waiting for its second press.
    pub fn armed(mut self, on: bool) -> Self { self.armed = on; self }
    /// Pin size and position, on.
    pub fn pinned(mut self, on: bool) -> Self { self.pinned = on; self }
    /// The "…" menu is open.
    pub fn more_open(mut self, on: bool) -> Self { self.more_open = on; self }
    /// Keep where "…" is drawn in `a` (as it is drawn: nothing drawn again for it).
    pub fn more_at(mut self, a: crate::Anchor) -> Self { self.more_at = Some(a); self }
    /// The title's focus, for the ring after a key.
    pub fn title_focus(mut self, f: FocusHandle) -> Self { self.title_focus = Some(f); self }
    /// The title's ring drawn still (a picture of its focus: the gallery).
    pub fn title_ring(mut self, on: bool) -> Self { self.title_ring = on; self }
    pub fn on_title(mut self, f: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Self { self.on_title = Some(Rc::new(f)); self }
    pub fn on_more(mut self, f: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Self { self.on_more = Some(Rc::new(f)); self }
    pub fn on_pin(mut self, f: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Self { self.on_pin = Some(Rc::new(f)); self }
    pub fn on_full(mut self, f: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Self { self.on_full = Some(Rc::new(f)); self }
    pub fn on_close(mut self, f: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Self { self.on_close = Some(Rc::new(f)); self }
    /// In a window of its own: the window's minimise and maximise (close is
    /// `on_close`), no pin and no Full screen.
    pub fn window(mut self, on_min: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static, on_max: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Self {
        self.window = Some((Rc::new(on_min), Rc::new(on_max))); self
    }
    /// A press on the icon (the drag handle: "Drag to move").
    pub fn on_icon_down(mut self, f: impl Fn(&MouseDownEvent, &mut Window, &mut App) + 'static) -> Self { self.on_icon_down = Some(Rc::new(f)); self }
}

fn sub(id: &ElementId, part: &'static str) -> ElementId { ElementId::Name(format!("{id}-{part}").into()) }

fn with(b: Button, f: &Option<Click>) -> Button {
    match f.clone() { Some(f) => b.on_click(move |e, w, cx| f(e, w, cx)), None => b }
}

impl RenderOnce for PanelHead {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let id = self.id.clone();
        // Its own width, measured as it is laid out: a change draws its view
        // once more (only when the width changes: nothing at rest).
        let seen = window.use_keyed_state(sub(&id, "width"), cx, |_, _| None::<Pixels>);
        let own = *seen.read(cx);
        let (kind_gone, tools_gone) = self.width.or(own.map(|w| w + px(2.))).map(folds).unwrap_or((false, false));
        // The caller's own folds: its tools as given, Pin and Full by its word.
        let (kind_gone, tools_gone, controls_gone) = match self.fold { Some((k, c)) => (k, false, c), None => (kind_gone, tools_gone, tools_gone) };
        let measure = (self.width.is_none()).then(|| { let seen = seen.clone(); canvas(move |b, window, cx| {
            if *seen.read(cx) != Some(b.size.width) { seen.update(cx, |w, _| *w = Some(b.size.width)); let v = window.current_view(); cx.notify(v); }
        }, |_, _, _, _| {}).absolute().inset_0() });
        let title_ring = self.title_ring || self.title_focus.as_ref().is_some_and(|f| looks::key_focused(f, window));
        let title_el = self.title_el;
        let title = div().id(sub(&id, "title")).relative().flex_initial().min_w_0().rounded(T::R_KEY).cursor_pointer()
            .text_size(T::TX).font_weight(T::W_500).text_color(T::t1())
            .when_some(self.title_focus.clone(), |d, f| d.track_focus(&f))
            .child(div().truncate().child(self.title.clone()))
            .child(crate::find::mark(self.title.clone()))
            .when(title_ring, |d| d.child(looks::ring_box(T::R_KEY)))
            .when_some(self.on_title.clone(), |d, f| d.on_click(move |e, w, cx| f(e, w, cx)));
        let icon = div().id(sub(&id, "icon")).flex().flex_none().text_color(T::t3())
            .map(|d| match self.icon_el { Some(e) => d.child(e), None => d.child(crate::icon(self.icon, T::IC_TAB)) })
            .when_some(self.on_icon_down.clone(), |d, f| d.cursor(CursorStyle::OpenHand).on_mouse_down(MouseButton::Left, move |e, w, cx| f(e, w, cx)))
            .when_some(self.icon_tip.clone(), |d, t| d.tooltip(crate::tooltip(t)));
        let more = with(icon_button(sub(&id, "more"), IconName::Ellipsis, "More"), &self.on_more);
        let more = if self.more_open { looks::look(more, Kind::Open) } else { more };
        let more = div().relative().flex().child(more).children(self.more_at.as_ref().map(|a| a.measure()));
        let pin = with(icon_toggle(sub(&id, "pin"), IconName::Pin, "Pin size and position", self.pinned), &self.on_pin);
        let full = with(if self.full { ico_button(sub(&id, "full"), Ico::Minimize, "Leave full screen") } else { icon_button(sub(&id, "full"), IconName::Maximize, "Full screen") }, &self.on_full);
        let close = if self.armed {
            looks::look(Button::new(sub(&id, "close")), Kind::Armed).h(T::H_SM).px(T::S_2).rounded(T::R_CTL)
                .child(div().text_size(T::TX_META).font_weight(T::W_500).child("Sure?")).child(crate::find::label_mark("Close"))
                .tooltip("Close: press again to close")
        } else { icon_button(sub(&id, "close"), IconName::X, self.close_tip.clone().unwrap_or_else(|| "Close".into())) };
        let close = with(close, &self.on_close);
        // A window's own buttons, as the top bar's.
        let win = self.window.clone().map(|(min, max)| {
            let b = |part: &'static str, icon: Ico, tip: &'static str, close: bool, f: Option<Click>| crate::win_button(sub(&id, part), icon, tip, close)
                .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                .when_some(f, |d, f| d.on_click(move |e, w, cx| f(e, w, cx)));
            crate::win_row()
                .child(b("win-min", Ico::Minus, "Minimize", false, Some(min)))
                .child(b("win-max", Ico::Square, "Maximize", false, Some(max)))
                .child(b("win-close", Ico::X, "Back to the workbench", true, self.on_close.clone()))
        });
        let windowed = win.is_some();
        div().relative().flex().flex_none().items_center().gap(T::S_2).h(T::PH_H).min_w_0().pl(T::S_3).pr(T::S_1)
            .border_b_1().border_color(T::line()).text_color(T::t1())
            .child(icon)
            .map(|d| match title_el { Some(e) => d.child(e), None => d.child(title) })
            .when(self.mark, |d| d.child(div().id(sub(&id, "mark")).flex().flex_none().text_color(T::t3()).child(crate::icon(IconName::Pencil, T::PH_MARK)).tooltip(crate::tooltip("You named this. Claude will not rename it."))))
            .when_some(self.kind.filter(|_| !kind_gone), |d, k| d.child(div().flex_none().text_size(T::TX_META).text_color(T::t3()).whitespace_nowrap().child(k)))
            .when_some(self.tag, |d, t| d.child(t))
            .when_some(self.chip.filter(|_| !kind_gone), |d, c| d.child(c))
            // The state: its dot, its word (it folds first), the time it has
            // worked (it stays when the word folds), what it waits on as its tooltip.
            .when_some(self.state, |d, (tone, word)| { let shown = !word.is_empty(); let tip = self.state_tip.clone();
                d.child(div().id(sub(&id, "state")).flex().flex_none().items_center().gap(T::S_15).text_size(T::TX_META).text_color(T::t2()).whitespace_nowrap()
                .child(crate::status_dot(&tone, self.live)).when(shown, |d| d.child(word))
                .when_some(self.since, |d, ms| d.child(div().font_family(T::MONO_DS).child(crate::elapsed(sub(&id, "since"), ms))))
                .when_some(tip.filter(|t| !t.is_empty()), |d, t| d.tooltip(crate::tooltip(t)))) })
            .child(div().flex_1().min_w_0())
            .child(div().flex().flex_none().items_center().gap(T::S_05)
                .when(!tools_gone, |d| d.children(self.tools))
                .child(more)
                .when(!controls_gone && !windowed, |d| d.child(pin).child(full))
                .when(!self.full && !windowed, |d| d.child(close))
                .children(win))
            .children(measure)
    }
}
