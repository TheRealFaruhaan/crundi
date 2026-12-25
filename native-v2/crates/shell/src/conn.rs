//! The connection badge and the reconnecting line (the web's #conn-badge,
//! #reconn-line, reconnShow / reconnHide / reconnPaint): a dropped link
//! that comes straight back shows nothing; after 1.2 s the badge says
//! "reconnecting" (yellow, its dot blinking) with the tooltip
//! "Reconnecting" and an amber line sweeps along the top bar's bottom edge;
//! after 9 s more the tooltip says it is the network or the server. Back,
//! the badge says "connected" (no tooltip) and the line is green for a
//! moment (1.6 s, fading in its second half). Before the first connection
//! it says "disconnected". While it is shown and this device has no network
//! (P2a's network signal, `Event::Network`), it says "This device is offline."
//! and the line stands still in red (the web's reconnPaint, `is-off`).
//!
//! `Conn` is the state (the shell's store, driven by the session's
//! `online`); `ConnBadge` and `ReconnLine` are cached leaves of their own
//! beside the top bar (ARCHITECTURE.md rule 3): the blink and the sweep
//! redraw only them, and only while they show (rule 6). Timers run only
//! while a drop is pending or shown.

use crate::slots::measured;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use std::time::Duration;

pub const SHOW_AFTER: Duration = Duration::from_millis(1200);
pub const SLOW_AFTER: Duration = Duration::from_millis(9000);
pub const BACK_FOR: Duration = Duration::from_millis(1700);

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Badge { #[default] Disconnected, Connected, Reconnecting, Slow, Offline }

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Line { #[default] Off, On, Back, Offline }

#[derive(Default)]
pub struct Conn {
    pub badge: Badge,
    pub line: Line,
    /// The link was up once this session (the web's appReady + a socket).
    up_once: bool,
    online: bool,
    /// This device has no network (P2a's network signal).
    device_offline: bool,
    /// Bumped on every change of the link: a pending timer of an older one does nothing.
    epoch: u64,
}

impl Conn {
    fn set(&mut self, badge: Badge, line: Line, cx: &mut Context<Self>) {
        if self.badge != badge || self.line != line { self.badge = badge; self.line = line; cx.notify(); }
    }

    fn after(&mut self, d: Duration, cx: &mut Context<Self>, f: impl FnOnce(&mut Self, &mut Context<Self>) + 'static) {
        let epoch = self.epoch;
        let t = cx.background_executor().timer(d);
        cx.spawn(async move |this: WeakEntity<Self>, cx: &mut AsyncApp| {
            t.await;
            let _ = this.update(cx, |c, cx| if c.epoch == epoch { f(c, cx) });
        }).detach();
    }

    /// The live link went up or down (the session's `online`).
    pub fn link(&mut self, on: bool, cx: &mut Context<Self>) {
        if on == self.online { return; }
        self.online = on;
        self.epoch += 1;
        if on {
            self.up_once = true;
            let shown = matches!(self.badge, Badge::Reconnecting | Badge::Slow);
            if shown {
                self.set(Badge::Connected, Line::Back, cx);
                self.after(BACK_FOR, cx, |c, cx| { let b = c.badge; c.set(b, Line::Off, cx) });
            } else {
                let l = self.line;
                self.set(Badge::Connected, if l == Line::Back { Line::Back } else { Line::Off }, cx);
            }
        } else if self.up_once {
            self.after(SHOW_AFTER, cx, |c, cx| {
                c.paint(false, cx);
                c.after(SLOW_AFTER, cx, |c, cx| c.paint(true, cx));
            });
        }
    }

    /// The drop shown (reconnPaint): offline first, else trying, else slow.
    fn paint(&mut self, slow: bool, cx: &mut Context<Self>) {
        if self.device_offline { self.set(Badge::Offline, Line::Offline, cx) }
        else if slow { self.set(Badge::Slow, Line::On, cx) }
        else { self.set(Badge::Reconnecting, Line::On, cx) }
    }

    /// This device's network went or came back: a drop that is shown says so.
    pub fn set_offline(&mut self, offline: bool, cx: &mut Context<Self>) {
        if self.device_offline == offline { return; }
        self.device_offline = offline;
        match self.badge {
            Badge::Reconnecting | Badge::Offline => self.paint(false, cx),
            Badge::Slow if offline => self.paint(true, cx),
            _ => {}
        }
    }

    /// Signed out: as at start.
    pub fn reset(&mut self, cx: &mut Context<Self>) {
        self.epoch += 1;
        self.up_once = false;
        self.online = false;
        self.set(Badge::Disconnected, Line::Off, cx);
    }

    /// The dot's word and tone (the web's shlSetConn: "Connected", "Reconnecting", "Offline").
    pub fn word(&self) -> (&'static str, &'static str) {
        match self.badge {
            Badge::Connected => ("Connected", "ok"),
            Badge::Reconnecting | Badge::Slow => ("Reconnecting", "warn"),
            Badge::Offline | Badge::Disconnected => ("Offline", "bad"),
        }
    }

    /// The dot's tooltip: "Connected to <host>" when up, else what the line says.
    pub fn tip(&self, host: &str) -> String {
        match self.badge {
            Badge::Connected => format!("Connected to {host}"),
            Badge::Reconnecting => "Reconnecting".into(),
            Badge::Slow => "Still trying. Crundi may be restarting, or the network may be down.".into(),
            Badge::Offline => "This device is offline.".into(),
            Badge::Disconnected => format!("Not connected to {host}"),
        }
    }

    /// What the connection's popover says (shlConnRows): the server, then
    /// Telegram's state where a bot is set up (not to a collaborator).
    pub fn pop_rows(&self, host: &str, tg: Option<&(bool, bool, String)>, collab: bool) -> Vec<String> {
        let (word, _) = self.word();
        let mut rows = vec![format!("{}{host}", match word { "Connected" => "Connected to ", "Reconnecting" => "Reconnecting to ", _ => "Not connected to " })];
        if let Some((configured, connected, name)) = tg.filter(|_| !collab) {
            if *configured { rows.push(if *connected { format!("Telegram: @{}", if name.is_empty() { "bot" } else { name }) } else { "Telegram: offline".into() }); }
        }
        rows
    }

    /// The badge's text, tone and tooltip.
    pub fn badge_look(&self) -> (&'static str, w::PillTone, &'static str) {
        match self.badge {
            Badge::Disconnected => ("disconnected", w::PillTone::Disconnected, ""),
            Badge::Connected => ("connected", w::PillTone::Connected, ""),
            Badge::Reconnecting => ("reconnecting", w::PillTone::Reconnecting, "Reconnecting"),
            Badge::Slow => ("reconnecting", w::PillTone::Reconnecting, "Still trying. Crundi may be restarting, or the network may be down."),
            Badge::Offline => ("offline", w::PillTone::Disconnected, "This device is offline."),
        }
    }
}

struct ConnHandle(Entity<Conn>);
impl Global for ConnHandle {}

/// The connection's state (made on first use; the shell's init drives it).
pub fn conn(cx: &mut App) -> Entity<Conn> {
    if let Some(h) = cx.try_global::<ConnHandle>() { return h.0.clone(); }
    let e = cx.new(|_| Conn::default());
    cx.set_global(ConnHandle(e.clone()));
    e
}

/// For the driver: the state, if made.
pub fn conn_read(cx: &App) -> Option<&Conn> { cx.try_global::<ConnHandle>().map(|h| h.0.read(cx)) }

/// The badge: a leaf of its own (its dot blinks while reconnecting). A
/// click opens its popover (conn_pop, the web's shlConnRows): the server
/// it is connected to and Telegram's state.
pub struct ConnBadge { conn: Entity<Conn>, at: std::rc::Rc<std::cell::Cell<Option<Bounds<Pixels>>>>, word: bool, open: bool, _subs: Vec<Subscription> }

impl ConnBadge {
    pub fn new(conn: Entity<Conn>, cx: &mut Context<Self>) -> Self {
        let fit = crate::top_fit(cx);
        let _subs = vec![
            cx.observe(&conn, |_, _, cx| cx.notify()),
            // Step 4 of the bar's fold: the word goes, the dot stays.
            cx.observe(&fit, |this: &mut Self, f, cx| { let w = !f.read(cx).fold().conn_word; if w != this.word { this.word = w; cx.notify(); } }),
        ];
        ConnBadge { conn, at: Default::default(), word: true, open: false, _subs }
    }
}

/// The DS dot's state for the badge, and where it is (its tooltip).
fn dot_of(b: Badge) -> w::Conn {
    match b { Badge::Connected => w::Conn::Connected, Badge::Reconnecting | Badge::Slow => w::Conn::Reconnecting, Badge::Disconnected | Badge::Offline => w::Conn::Offline }
}

/// The connection's popover under `at` (its rows say, they do nothing).
pub fn open_pop(place: w::Placement, cx: &mut App) { open_pop_then(place, None, cx); }

thread_local! { static BADGE_AT: std::cell::Cell<Option<Bounds<Pixels>>> = const { std::cell::Cell::new(None) }; }

/// The popover under the dot where it was last drawn (the test driver's
/// press on it); at `or` before it was drawn.
pub fn open_pop_at_badge(or: Point<Pixels>, cx: &mut App) {
    let place = BADGE_AT.with(|a| a.get()).map(w::Placement::BelowEnd).unwrap_or(w::Placement::At(or));
    open_pop(place, cx);
}

/// The same, telling `closed` when it closes (the dot draws itself open meanwhile).
fn open_pop_then(place: w::Placement, closed: Option<std::rc::Rc<dyn Fn(&mut Window, &mut App)>>, cx: &mut App) {
    let s = crate::stores(cx);
    let host = s.session.read(cx).api.as_ref().map(|a| crate::views::host_of(a.base())).unwrap_or_default();
    let tg = s.usage.read(cx).tg.clone();
    let collab = s.projects.read(cx).collaborator();
    let rows = conn(cx).read(cx).pop_rows(&host, tg.as_ref(), collab);
    // "Connection", then lines of words (the web's info rows): nothing to pick.
    let rows = std::iter::once(w::MenuRow::title("Connection")).chain(rows.into_iter().map(w::MenuRow::desc_line)).collect();
    w::open_menu(cx, place, rows, w::MenuOpts { opener: Some("conn-pop".into()), closed, ..Default::default() }, |_, _, _| {});
}

impl Render for ConnBadge {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("conn-badge");
        let c = self.conn.read(cx);
        let (_, _, why) = c.badge_look();
        let dot = dot_of(c.badge);
        let host = crate::stores(cx).session.read(cx).api.as_ref().map(|a| crate::views::host_of(a.base())).unwrap_or_default();
        // Where (the web's title): "Connected to <host>", and what a long wait means.
        let place = match dot { w::Conn::Connected => format!("Connected to {host}"), w::Conn::Reconnecting => format!("Reconnecting to {host}"), w::Conn::Offline => format!("Not connected to {host}") };
        let tip = if why.is_empty() || why == "Reconnecting" { place } else { format!("{place}. {why}") };
        let (at, at2) = (self.at.clone(), self.at.clone());
        let me = cx.entity().downgrade();
        // What step 4 gives back: the word's room, from a hidden copy with it.
        let probe = |word: bool, k: usize, ws: std::rc::Rc<std::cell::Cell<[f32; 2]>>| div().flex().flex_none().child(w::conn_dot(("conn-m", k), dot, word, false))
            .child(canvas(move |b, _, _| { let mut a = ws.get(); a[k] = f32::from(b.size.width); ws.set(a); }, |_, _, _, _| {}).absolute().inset_0());
        let ws: std::rc::Rc<std::cell::Cell<[f32; 2]>> = Default::default();
        let w2 = ws.clone();
        // (items_start: a column stretches its children to the widest, and every copy would measure the same.)
        let hidden = div().absolute().top_0().left_0().invisible().flex().flex_col().items_start()
            .child(probe(true, 0, ws.clone())).child(probe(false, 1, ws.clone()))
            .child(canvas(move |_, _, cx| { let a = w2.get(); if a[0] > 0. { crate::fold_saves(4, px((a[0] - a[1]).max(0.)), cx); } }, |_, _, _, _| {}).size_0());
        // (pl: the top bar's gap before it, part of the measured width.)
        measured("conn", div().relative().pl(T::S_2).child(w::conn_dot("conn-pop", dot, self.word, self.open)
            .tooltip(w::tooltip(tip))
            .child(canvas(move |b, _, _| { at.set(Some(b)); BADGE_AT.with(|a| a.set(Some(b))); }, |_, _, _, _| {}).absolute().inset_0())
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .on_click(move |_, _, cx| {
                let Some(b) = at2.get() else { return };
                let _ = me.update(cx, |t, cx| { t.open = true; cx.notify(); });
                let me2 = me.clone();
                let closed: std::rc::Rc<dyn Fn(&mut Window, &mut App)> = std::rc::Rc::new(move |_, cx| { let _ = me2.update(cx, |t, cx| if t.open { t.open = false; cx.notify(); }); });
                open_pop_then(w::Placement::BelowEnd(b), Some(closed), cx);
            })).child(hidden))
    }
}

/// The line along the top bar's bottom edge (2 px): amber, sweeping while
/// it tries; green for a moment when it is back; nothing otherwise.
pub struct ReconnLine { conn: Entity<Conn>, backs: usize, last: Line, _sub: Subscription }

impl ReconnLine {
    pub fn new(conn: Entity<Conn>, cx: &mut Context<Self>) -> Self {
        let _sub = cx.observe(&conn, |_, _, cx| cx.notify());
        ReconnLine { conn, backs: 0, last: Line::Off, _sub }
    }
}

impl Render for ReconnLine {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("reconn-line");
        let line = self.conn.read(cx).line;
        // Each return of the connection fades once: a new id when it turns back.
        if line == Line::Back && self.last != Line::Back { self.backs += 1; }
        self.last = line;
        let root = div().id("reconn-line").relative().size_full();
        // DS › Reconnect line: the sweep only while reconnecting; back fades once (a new id each time).
        match line {
            Line::Off => root.into_any_element(),
            Line::On => root.child(w::reconn_line("reconn-busy", w::Reconn::Busy)).into_any_element(),
            Line::Offline => root.child(w::reconn_line("reconn-off", w::Reconn::Off)).into_any_element(),
            Line::Back => { root.child(w::reconn_line(("reconn-back", self.backs), w::Reconn::Back)).into_any_element() }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{Badge, Conn, Line, BACK_FOR, SHOW_AFTER, SLOW_AFTER};
    use gpui::{AppContext as _, TestAppContext};

    #[gpui::test]
    fn a_drop_shows_after_a_moment_and_says_more_later(cx: &mut TestAppContext) {
        let c = cx.new(|_| Conn::default());
        c.update(cx, |c, cx| c.link(true, cx));
        assert_eq!(c.read_with(cx, |c, _| c.badge), Badge::Connected);
        // A blink of a drop that comes straight back shows nothing.
        c.update(cx, |c, cx| { c.link(false, cx); c.link(true, cx); });
        cx.executor().advance_clock(SHOW_AFTER * 2);
        assert_eq!(c.read_with(cx, |c, _| (c.badge, c.line)), (Badge::Connected, Line::Off));
        // A real one: still "connected" for 1.2 s, then reconnecting, then slow.
        c.update(cx, |c, cx| c.link(false, cx));
        cx.executor().advance_clock(SHOW_AFTER / 2);
        assert_eq!(c.read_with(cx, |c, _| c.badge), Badge::Connected);
        cx.executor().advance_clock(SHOW_AFTER);
        assert_eq!(c.read_with(cx, |c, _| (c.badge, c.line)), (Badge::Reconnecting, Line::On));
        cx.executor().advance_clock(SLOW_AFTER);
        assert_eq!(c.read_with(cx, |c, _| c.badge), Badge::Slow);
        // Back: green for a moment, then nothing.
        c.update(cx, |c, cx| c.link(true, cx));
        assert_eq!(c.read_with(cx, |c, _| (c.badge, c.line)), (Badge::Connected, Line::Back));
        cx.executor().advance_clock(BACK_FOR * 2);
        assert_eq!(c.read_with(cx, |c, _| c.line), Line::Off);
    }

    #[gpui::test]
    fn this_device_offline_is_said_and_the_line_stands_still(cx: &mut TestAppContext) {
        let c = cx.new(|_| Conn::default());
        c.update(cx, |c, cx| c.link(true, cx));
        assert_eq!(c.read_with(cx, |c, _| (c.word(), c.tip("crundi.example"))), (("Connected", "ok"), "Connected to crundi.example".to_string()));
        // Offline while connected changes nothing yet; the drop then says offline, not reconnecting.
        c.update(cx, |c, cx| { c.set_offline(true, cx); c.link(false, cx); });
        assert_eq!(c.read_with(cx, |c, _| c.badge), Badge::Connected);
        cx.executor().advance_clock(SHOW_AFTER * 2);
        assert_eq!(c.read_with(cx, |c, _| (c.badge, c.line, c.word().0)), (Badge::Offline, Line::Offline, "Offline"));
        assert_eq!(c.read_with(cx, |c, _| c.tip("h")), "This device is offline.");
        cx.executor().advance_clock(SLOW_AFTER);
        assert_eq!(c.read_with(cx, |c, _| c.badge), Badge::Offline);
        // The network back: still trying, the sweep again.
        c.update(cx, |c, cx| c.set_offline(false, cx));
        assert_eq!(c.read_with(cx, |c, _| (c.badge, c.line)), (Badge::Reconnecting, Line::On));
        assert_eq!(c.read_with(cx, |c, _| c.pop_rows("h", Some(&(true, false, String::new())), false)), vec!["Reconnecting to h".to_string(), "Telegram: offline".into()]);
        assert_eq!(c.read_with(cx, |c, _| c.pop_rows("h", Some(&(true, true, "bot1".into())), true)), vec!["Reconnecting to h".to_string()]);
        c.update(cx, |c, cx| c.link(true, cx));
        assert_eq!(c.read_with(cx, |c, _| c.pop_rows("h", Some(&(true, true, "bot1".into())), false)), vec!["Connected to h".to_string(), "Telegram: @bot1".into()]);
    }

    #[gpui::test]
    fn before_the_first_connection_it_says_disconnected(cx: &mut TestAppContext) {
        let c = cx.new(|_| Conn::default());
        c.update(cx, |c, cx| c.link(false, cx));
        cx.executor().advance_clock(SHOW_AFTER * 2);
        assert_eq!(c.read_with(cx, |c, _| c.badge), Badge::Disconnected);
    }
}
