//! One place a widget is drawn at.

use super::files::{going_words, Down, DownAt};
use super::widget::{Live, State, Widget};
use crundi_core::driver::rendered;
use crundi_native_widgets::{Native, Place};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use std::{cell::Cell, rc::Rc, time::Duration};

/// How long a copy that is not drawn is kept: a tab or a pane that is back
/// within it shows what was typed, folded and picked in it.
const KEPT: Duration = Duration::from_secs(600);
/// The most that are kept; the one drawn longest ago goes first.
const MOST: usize = 24;

/// What `body` returns: its copy is found while the frame is laid out, where
/// the ids of what is round it are known.
#[derive(IntoElement)]
pub struct Body { pub project: String, pub id: String, pub place: Place }

impl RenderOnce for Body {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let Body { project, id, place } = self;
        let at = ElementId::Name(format!("nw|{project}|{id}|{place:?}").into());
        window.use_keyed_state(at, cx, |window, cx| Slot::new(&project, &id, place, window, cx)).read(cx).copy.clone()
    }
}

/// The copy while its place is drawn: gone with the frame that has it no more.
struct Slot { copy: Entity<Copy> }

impl Slot {
    fn new(project: &str, id: &str, place: Place, window: &mut Window, cx: &mut Context<Self>) -> Slot {
        let widget = super::host(project, id, cx);
        let copy = Kept::take(&widget, place, window.window_handle(), cx).unwrap_or_else(|| cx.new(|cx| Copy::new(widget, place, window, cx)));
        copy.update(cx, |c, cx| { c.drawn = true; c.look(cx); });
        cx.on_release(|s: &mut Slot, cx| {
            let copy = s.copy.clone();
            copy.update(cx, |c, cx| { c.drawn = false; c.look(cx); });
            Kept::keep(copy, cx);
        }).detach();
        Slot { copy }
    }
}

// ─── The copies that are not drawn now ───

#[derive(Default)]
struct Kept { all: Vec<(u64, Entity<Copy>)>, n: u64 }
impl Global for Kept {}

impl Kept {
    /// One of the same widget at the same place, that is not drawn now.
    fn take(widget: &Entity<Widget>, place: Place, window: AnyWindowHandle, cx: &mut App) -> Option<Entity<Copy>> {
        let all = &cx.try_global::<Kept>()?.all;
        let i = all.iter().rposition(|(_, c)| { let c = c.read(cx); c.widget == *widget && c.place == place && c.window == window })?;
        Some(cx.global_mut::<Kept>().all.remove(i).1)
    }
    fn keep(copy: Entity<Copy>, cx: &mut App) {
        if copy.read(cx).widget.read(cx).state == State::Ended { return; }
        let k = cx.default_global::<Kept>();
        k.n += 1;
        let n = k.n;
        k.all.push((n, copy));
        if k.all.len() > MOST { k.all.remove(0); }
        cx.spawn(async move |cx: &mut AsyncApp| loop {
            cx.background_executor().timer(KEPT).await;
            let done = cx.update(|cx| {
                let Some(i) = cx.global::<Kept>().all.iter().position(|(k, _)| *k == n) else { return true };
                // What still plays goes on, and what is on its way arrives.
                if cx.global::<Kept>().all[i].1.read(cx).widget.read(cx).busy() { return false; }
                drop(cx.global_mut::<Kept>().all.remove(i));
                true
            });
            if done { break; }
        }).detach();
    }
}

/// Signed out: nothing of the person's is kept.
pub fn forget_all(cx: &mut App) { if cx.has_global::<Kept>() { cx.global_mut::<Kept>().all.clear(); } }

// ─── The copy ───

pub struct Copy {
    widget: Entity<Widget>,
    place: Place,
    window: AnyWindowHandle,
    /// The view, and which reading of the widget it was made from.
    native: Option<(u64, Entity<Native>)>,
    /// Its place is drawn; it is not scrolled away; its window shows.
    drawn: bool,
    in_view: bool,
    shown: bool,
    seen: bool,
    /// Where it stood in the last frame.
    at: Rc<Cell<Bounds<Pixels>>>,
    _subs: [Subscription; 2],
}

impl Copy {
    fn new(widget: Entity<Widget>, place: Place, window: &mut Window, cx: &mut Context<Self>) -> Copy {
        let subs = [
            cx.observe(&widget, |c, _, cx| { c.follow(cx); cx.notify(); }),
            cx.observe_window_visibility(window, |c, _, window, cx| { c.shown = window.is_visible(); c.look(cx); }),
        ];
        let mut c = Copy { widget, place, window: window.window_handle(), native: None, drawn: false, in_view: false, shown: window.is_visible(), seen: false, at: Rc::default(), _subs: subs };
        c.widget.read(cx).live.brought_by(cx.weak_entity());
        c.follow(cx);
        c
    }

    /// The widget was read: a new view is a new `Native`. The one before
    /// stays until then, and saves what was typed in it as it goes.
    fn follow(&mut self, cx: &mut Context<Self>) {
        let w = self.widget.read(cx);
        if w.state != State::Ready { if w.state != State::Loading { self.native = None; } return; }
        let (made, live) = (w.made, w.live.clone());
        if self.native.as_ref().is_some_and(|n| n.0 == made) { return; }
        let n = Native::new(live.clone(), self.place, cx);
        let seen = self.seen;
        n.update(cx, |n, cx| n.set_seen(seen, cx));
        live.copy(&n);
        self.native = Some((made, n));
    }

    /// Bring what is at this place of the window into view, if it is one of this copy's.
    pub fn bring(&mut self, at: Bounds<Pixels>, cx: &mut Context<Self>) {
        if !self.seen || !self.at.get().intersects(&at) { return; }
        let w = self.widget.read(cx);
        let Some(s) = super::scroll_of(&w.project, &w.id, self.place, cx) else { return };
        let (room, mut to) = (s.bounds(), s.offset());
        let by = brings(at.top() - T::S_3, at.bottom() + T::S_3, room.top(), room.bottom());
        if by == px(0.) { return; }
        to.y = (to.y + by).clamp(-s.max_offset().y, px(0.));
        s.set_offset(to);
        // The frame that scrolls is drawn with what is in it.
        cx.notify();
    }

    /// Is it on the screen? Told once when that changes.
    fn look(&mut self, cx: &mut Context<Self>) {
        let on = self.drawn && self.in_view && self.shown;
        if on == std::mem::replace(&mut self.seen, on) { return; }
        if let Some((_, n)) = &self.native { n.update(cx, |n, cx| n.set_seen(on, cx)); }
        self.widget.update(cx, |w, cx| w.seen(on, cx));
    }
}

impl Render for Copy {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("nw:body");
        let live = self.widget.read(cx).live.clone();
        let down = live.down().map(|d| draw_down(d, live));
        let inner = match (&self.widget.read(cx).state, &self.native) {
            (State::Failed(why), _) => {
                let widget = self.widget.downgrade();
                Some(div().p(T::S_2).child(w::notice("nw-failed", w::Tone::Bad, format!("This widget could not be loaded{}", because(why)))
                    .action("Retry", Some(w::IconName::RefreshCw), move |_, cx| { widget.update(cx, |w, cx| w.load(cx)).ok(); })).into_any_element())
            }
            // The server would not have its view: its next save draws it.
            (State::Refused(why), _) => Some(div().p(T::S_2).child(w::notice("nw-refused", w::Tone::Bad, format!("This widget could not be drawn{}", because(why)))).into_any_element()),
            (_, Some((_, n))) => Some(n.clone().into_any_element()),
            _ => None,
        };
        // Laid out: is any of it inside what it is clipped to?
        let (me, was, at) = (cx.weak_entity(), self.in_view, self.at.clone());
        let eye = canvas(move |b, window, cx| {
            at.set(b);
            let (mask, w) = (window.content_mask().bounds, b.size.width > px(0.));
            let on = w && b.left() < mask.right() && b.right() > mask.left() && b.top() < mask.bottom() && b.bottom() >= mask.top();
            if on != was { cx.defer(move |cx| { me.update(cx, |c, cx| { c.in_view = on; c.look(cx); }).ok(); }); }
        }, |_, _, _, _| {}).absolute().inset_0();
        div().relative().w_full().min_w_0().flex_none().child(eye).children(inner).children(down)
    }
}

/// ": No such widget", its full stop left out as the web does.
fn because(why: &str) -> String { let w = why.trim().trim_end_matches('.'); if w.is_empty() { String::new() } else { format!(": {w}") } }

/// The line of the last download: how far it is, or where it is now.
fn draw_down(d: Down, live: Rc<Live>) -> AnyElement {
    let n = d.n;
    let line = match d.at {
        DownAt::Going(done, of) => w::notice("nw-down", w::Tone::Info, going_words(&d.name, done, of)).action("Cancel", None, move |_, cx| live.stop_down(n, cx)).into_any_element(),
        DownAt::Saved(to) => {
            let show = to.clone();
            let line = w::notice("nw-down", w::Tone::Done, format!("Saved {}", to.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()))
                .action("Open", None, move |_, cx| opened(&to, true, cx)).close(move |_, cx| live.show_down(None, cx));
            div().w_full().flex().flex_wrap().items_center().gap(T::S_2).child(div().flex_1().min_w(T::PANELS_DOWN_MIN).child(line))
                .child(w::small_button("nw-folder", "Show in folder", Some(w::IconName::Folder), w::Kind::Default).on_click(move |_, _, cx| opened(&show, false, cx))).into_any_element()
        }
    };
    div().w_full().p(T::S_2).child(line).into_any_element()
}

/// A saved file in the system's app for it, or its folder (under the test
/// driver neither).
fn opened(at: &std::path::Path, open: bool, cx: &App) {
    if crundi_core::driver::port().is_some() { return; }
    if open { cx.open_with_system(at) } else { cx.reveal_path(at) }
}

/// How far what stands between `top` and `end` has to move to be seen between
/// `from` and `to`: not at all, or as little as does it, its top first.
fn brings(top: Pixels, end: Pixels, from: Pixels, to: Pixels) -> Pixels {
    if top < from { from - top } else if end > to { (to - end).max(from - top) } else { px(0.) }
}
