//! The PIN pad, once (redesign-8-3.md 7.1 and 7.3): a box with a filled dot
//! for each digit typed, the keypad (1 to 9, the left key, 0, the right key)
//! and the words under it. The PC lock's (crundi-kid.js `lock`: a chevron and
//! a check), its strip while the screen stays visible (the box and Unlock)
//! and the kid screen's (crundi-voice.js `pinPad`: "←" and "OK").
//!
//! - Digits, Backspace and Enter work without a click while the pad has the
//!   keys; a press of a key or of the box gives it them. Every other key ends
//!   here: Tab does not leave the pad, and no shortcut runs under it.
//! - Eight digits at most, as the server takes them.
//! - Enter hands the PIN to the owner of the pad (`PinEvent::Enter`) and the
//!   pad takes nothing more until it is answered: `say` (the PIN was wrong,
//!   in the server's words), `dead_for` (too many tries: the pad is dead for
//!   that long, by one timer) or `clear`.
//! - The digits stay in here: no state, log or `Debug` shows them, nothing
//!   can be copied out of the box, and `Pin` is let go once it is sent.
//! - The lock's box and its strip's have the web's eye at the end (DS ›
//!   Text field, `kind: 'secret'`, `.ds-field__eye`): Show draws the digits,
//!   Hide the dots again. It is hidden again when the PIN is sent, refused or
//!   cleared (the lock came back), and when the lock changes its form. The
//!   kid screen's box has none, as the web's (crundi-voice.js `pinPad`).
//!   Shown or not, the box's name stays "PIN" and the eye's "Show" or "Hide".
//!
//! Nothing moves: a change draws once, and at rest nothing is drawn.

use crate::looks::{colours, ring_box, Kind};
use crundi_theme::{mono_font, IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::Disableable as _;
use std::{ops::Range, time::Duration};

/// The keys, in rows of three, as `press` takes them.
pub const KEYS: [&str; 12] = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "Back", "0", "OK"];
/// The longest PIN the server takes.
pub const MAX: usize = 8;

/// A PIN as typed. `Debug` says nothing of it.
#[derive(Clone, Default, PartialEq, Eq)]
pub struct Pin(String);
impl Pin {
    pub fn digits(&self) -> &str { &self.0 }
}
impl std::fmt::Debug for Pin {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result { f.write_str("Pin(…)") }
}

/// What the pad tells its owner.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PinEvent {
    /// Enter or the right key, with something typed.
    Enter(Pin),
    /// A digit more or less (the words under it are gone).
    Typed,
    /// The dead time is over.
    Alive,
}

/// Where the pad stands: its sizes, its keys' faces.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum PinLook {
    /// The full lock: the box 208, keys 64 x 48 (40 on a short window) with a chevron and a check.
    Lock,
    /// The visible lock's strip: the box 176 and Unlock beside it, no keypad.
    Strip,
    /// The kid screen's: big, "←" and "OK".
    Kid,
}

/// The digits and the time the pad is dead, apart from the drawing.
#[derive(Default)]
struct Typed { digits: String, busy: bool, dead: bool }

impl Typed {
    /// One key. True where something changed; `Some(pin)` for the right key with something typed.
    fn key(&mut self, key: &str) -> (bool, Option<Pin>) {
        if self.dead || self.busy { return (false, None); }
        match key {
            "Back" => (self.digits.pop().is_some(), None),
            "OK" => {
                if self.digits.is_empty() { return (false, None); }
                self.busy = true;
                (true, Some(Pin(self.digits.clone())))
            }
            d if d.len() == 1 && d.as_bytes()[0].is_ascii_digit() => {
                let room = self.digits.len() < MAX;
                if room { self.digits.push_str(d); }
                (room, None)
            }
            _ => (false, None),
        }
    }
}

/// The key of the pad a keystroke is: a digit (as typed, so a layout that has
/// them on Shift works), Backspace, Enter. None: not the pad's.
fn key_of(k: &Keystroke) -> Option<&'static str> {
    if k.modifiers.control || k.modifiers.alt || k.modifiers.platform || k.modifiers.function { return None; }
    match k.key.as_str() {
        "backspace" => Some("Back"),
        "enter" => Some("OK"),
        key => {
            let c = k.key_char.as_deref().unwrap_or(key);
            KEYS.iter().find(|x| x.len() == 1 && **x == c).copied()
        }
    }
}

pub struct PinPad {
    look: PinLook,
    typed: Typed,
    words: SharedString,
    focus: FocusHandle,
    /// The dead time that runs (one started before it ends for nothing).
    dead_n: u64,
    /// The eye shows the digits (the lock's and the strip's box only).
    shown: bool,
    _keys: Subscription,
}

impl EventEmitter<PinEvent> for PinPad {}
impl Focusable for PinPad { fn focus_handle(&self, _: &App) -> FocusHandle { self.focus.clone() } }

impl PinPad {
    pub fn new(look: PinLook, cx: &mut Context<Self>) -> Self {
        let focus = cx.focus_handle().tab_stop(false);
        // Before every binding and every other box's own keys: what is not the pad's ends here.
        let f = focus.clone();
        let keys = cx.intercept_keystrokes(move |ev, window, cx| if f.is_focused(window) && key_of(&ev.keystroke).is_none() { cx.stop_propagation(); });
        PinPad { look, typed: Typed::default(), words: SharedString::default(), focus, dead_n: 0, shown: false, _keys: keys }
    }

    /// The keys come to it.
    pub fn take_keys(&self, window: &mut Window, cx: &mut App) { window.focus(&self.focus, cx); }

    /// The other form (the lock went from full to visible): what is typed stays.
    pub fn set_look(&mut self, look: PinLook, cx: &mut Context<Self>) { if self.look != look { self.look = look; self.shown = false; cx.notify(); } }

    /// The eye: the digits drawn or the dots (a box with an eye only).
    pub fn show(&mut self, on: bool, cx: &mut Context<Self>) { let on = on && self.has_eye(); if self.shown != on { self.shown = on; cx.notify(); } }
    pub fn is_shown(&self) -> bool { self.shown }
    fn has_eye(&self) -> bool { self.look != PinLook::Kid }

    /// How many digits stand in it.
    pub fn len(&self) -> usize { self.typed.digits.len() }
    pub fn is_empty(&self) -> bool { self.typed.digits.is_empty() }
    pub fn is_dead(&self) -> bool { self.typed.dead }
    pub fn words(&self) -> &str { &self.words }

    /// One key: a digit, "Back" or "OK" (`KEYS`).
    pub fn press(&mut self, key: &str, cx: &mut Context<Self>) {
        let (moved, enter) = self.typed.key(key);
        if let Some(pin) = enter { self.shown = false; cx.emit(PinEvent::Enter(pin)); cx.notify(); return; }
        // A key takes the words of the last try away, as the web's does (not the dead time's).
        let said = !self.typed.dead && !self.typed.busy && !self.words.is_empty();
        if said { self.words = SharedString::default(); }
        if moved || said { cx.emit(PinEvent::Typed); cx.notify(); }
    }

    /// A key that came while something else had the focus (the lock's screen, which gives it back):
    /// the pad's own are pressed, any other is nobody's.
    pub fn stroke(&mut self, k: &Keystroke, cx: &mut Context<Self>) { if let Some(k) = key_of(k) { self.press(k, cx); } }

    /// It was not the PIN: the words under it, and an empty box.
    pub fn say(&mut self, words: impl Into<SharedString>, cx: &mut Context<Self>) {
        self.typed = Typed { dead: self.typed.dead, ..Typed::default() };
        self.words = words.into();
        self.shown = false;
        cx.notify();
    }

    /// Too many tries: the words, and a pad that takes nothing for `long`.
    pub fn dead_for(&mut self, long: Duration, words: impl Into<SharedString>, cx: &mut Context<Self>) {
        self.typed = Typed { dead: true, ..Typed::default() };
        self.words = words.into();
        self.shown = false;
        self.dead_n += 1;
        let n = self.dead_n;
        cx.spawn(async move |this, cx| {
            cx.background_executor().timer(long).await;
            let _ = this.update(cx, |p, cx| if p.dead_n == n { p.clear(cx); cx.emit(PinEvent::Alive); });
        }).detach();
        cx.notify();
    }

    /// Empty and alive, with nothing said.
    pub fn clear(&mut self, cx: &mut Context<Self>) {
        self.typed = Typed::default();
        self.words = SharedString::default();
        self.shown = false;
        self.dead_n += 1;
        cx.notify();
    }

    fn off(&self) -> bool { self.typed.dead }

    /// The box: a dot for each digit (the digits while the eye shows them), or "PIN" (the lock's),
    /// the eye at its end (`.ds-field--32`: padding 12 before, 8 after), and the ring while it has the keys.
    fn field(&self, window: &Window, cx: &mut Context<Self>) -> Stateful<Div> {
        let kid = self.look == PinLook::Kid;
        let (w, h) = match self.look { PinLook::Lock => (T::PIN_FIELD_W, T::H_CTL), PinLook::Strip => (T::PIN_STRIP_W, T::H_CTL), PinLook::Kid => (T::KID_PIN_IN_W, T::KID_PIN_IN_H) };
        let (dot, gap) = if kid { (T::KID_PIN_DOT, T::KID_PIN_DOT_GAP) } else { (T::PIN_DOT, T::PIN_DOT_GAP) };
        let me = cx.entity();
        let focus = self.focus.clone();
        let on = self.focus.is_focused(window);
        let eye = self.has_eye();
        let shown = self.shown && !self.is_empty();
        div().id("pin-field").relative().flex().flex_none().items_center().w(w).h(h).px(T::S_3).gap(gap)
            .when(eye, |d| d.pr(T::S_2))
            .when(kid, |d| d.justify_center())
            .rounded(T::R_CTL).border_1().border_color(T::line_2()).bg(if self.look == PinLook::Strip { T::bg0() } else { T::bg2() })
            .role(Role::PasswordInput).aria_label("PIN")
            .when(self.off(), |d| d.opacity(T::O_OFF))
            .when(!shown, |d| d.children((0..self.len()).map(|_| div().flex_none().size(dot).rounded_full().bg(T::t1()))))
            .when(shown, |d| d.child(div().font(mono_font()).text_size(T::TX).text_color(T::t1()).child(SharedString::from(self.typed.digits.clone()))))
            .when(self.is_empty() && !kid, |d| d.child(div().font(mono_font()).text_size(T::TX).text_color(T::t3()).child("PIN")))
            // An input method that writes the digits itself (no key of its own comes then).
            .child(canvas(|_, _, _| (), move |b, _, window, cx| window.handle_input(&focus, ElementInputHandler::new(b, me), cx)).absolute().inset_0())
            .when(on, |d| d.child(ring_box(T::R_CTL)))
            .when(eye, |d| d.child(div().flex_1()).child(self.eye(cx)))
    }

    /// The eye (`.ds-field__eye`: a row icon button, 24 square): Show, or Hide while the digits are drawn.
    /// A press puts the keys back in the pad, as the web's puts the focus back in its box.
    fn eye(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let (icon, name) = if self.shown { (IconName::EyeOff, "Hide") } else { (IconName::Eye, "Show") };
        crate::row_icon_button("pin-eye", icon, name).tab_stop(false).disabled(self.off())
            .on_click(cx.listener(|p, _, window, cx| { cx.stop_propagation(); window.focus(&p.focus, cx); let on = !p.shown; p.show(on, cx); }))
    }

    fn key(&self, key: &'static str, low: bool, cx: &mut Context<Self>) -> Stateful<Div> {
        let kid = self.look == PinLook::Kid;
        let (fill, fg, hover, edge) = colours(Kind::Default);
        let off = self.off();
        let h = if kid { T::KID_PIN_KEY_H } else if low { T::H_FIELD } else { T::PIN_KEY_H };
        let face: AnyElement = match (key, kid) {
            ("Back", false) => crate::icon(IconName::ChevronLeft, T::PIN_KEY_IC).into_any_element(),
            ("OK", false) => crate::icon(IconName::Check, T::PIN_KEY_IC).into_any_element(),
            ("Back", true) => "\u{2190}".into_any_element(),
            (k, _) => k.into_any_element(),
        };
        let name = match key { "Back" => "Delete the last digit", "OK" if kid => "Leave kid mode", "OK" => "Unlock", k => k };
        div().id(key).flex().flex_none().items_center().justify_center().w(T::KID_KEY).h(h)
            .rounded(if kid { T::R_CARD } else { T::R_CTL }).border_1().border_color(edge).bg(fill).text_color(fg)
            .when(kid, |d| d.font(mono_font()).text_size(T::KID_PIN_KEY_TX)).when(!kid, |d| d.text_size(T::PIN_KEY_TX).font_weight(T::W_500))
            .role(Role::Button).aria_label(name)
            .when(off, |d| d.opacity(T::O_OFF))
            .when(!off, |d| d.cursor_pointer().hover(move |s| s.bg(hover)).active(move |s| s.bg(hover)))
            .on_click(cx.listener(move |p, _, window, cx| { cx.stop_propagation(); window.focus(&p.focus, cx); p.press(key, cx); }))
            .child(crate::find::label_mark(key)).child(face)
    }

    fn words_line(&self) -> Stateful<Div> {
        div().id("pin-words").role(Role::Alert).aria_label(self.words.clone()).text_size(T::TX_DESC).line_height(relative(T::LH)).text_color(T::bad()).child(self.words.clone())
    }
}

impl Render for PinPad {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("pin-pad");
        let field = self.field(window, cx);
        let root = div().id("pin-pad").track_focus(&self.focus).flex().items_center()
            .on_key_down(cx.listener(|p, ev: &KeyDownEvent, _, cx| if let Some(k) = key_of(&ev.keystroke) { cx.stop_propagation(); p.press(k, cx); }))
            // A press in it gives it the keys, and is nobody's under it.
            .on_mouse_down(MouseButton::Left, cx.listener(|p, _, window, cx| { cx.stop_propagation(); window.focus(&p.focus, cx); }));
        if self.look == PinLook::Strip {
            let go = crate::looks::div_look(div().id("OK"), Kind::Default).flex().flex_none().items_center().h(T::H_CTL).px(T::S_3).rounded(T::R_CTL)
                .text_size(T::TX).font_weight(T::W_500).role(Role::Button).aria_label("Unlock")
                .when(self.off(), |d| d.opacity(T::O_OFF)).when(!self.off(), |d| d.cursor_pointer())
                .on_click(cx.listener(|p, _, window, cx| { cx.stop_propagation(); window.focus(&p.focus, cx); p.press("OK", cx); }))
                .child("Unlock");
            return root.gap(T::S_3).child(field).child(go).when(!self.words.is_empty(), |d| d.child(self.words_line()));
        }
        let kid = self.look == PinLook::Kid;
        let low = window.viewport_size().height <= T::PIN_LOW;
        let gap = if kid { T::KID_PIN_GAP } else { T::S_2 };
        let mut pad = div().flex().flex_col().gap(gap);
        for row in KEYS.chunks(3) {
            pad = pad.child(div().flex().gap(gap).children(row.iter().map(|&k| self.key(k, low, cx))));
        }
        root.flex_col().gap(T::S_3).child(field).child(pad)
            .child(self.words_line().flex().items_center().min_h(T::PIN_WORDS_H).when(kid, |d| d.text_size(T::TX)))
    }
}

/// The digits an input method writes; it is told nothing of what stands in the box.
impl EntityInputHandler for PinPad {
    fn text_for_range(&mut self, _: Range<usize>, _: &mut Option<Range<usize>>, _: &mut Window, _: &mut Context<Self>) -> Option<String> { None }
    fn selected_text_range(&mut self, _: bool, _: &mut Window, _: &mut Context<Self>) -> Option<UTF16Selection> { None }
    fn marked_text_range(&self, _: &mut Window, _: &mut Context<Self>) -> Option<Range<usize>> { None }
    fn unmark_text(&mut self, _: &mut Window, _: &mut Context<Self>) {}
    fn replace_text_in_range(&mut self, _: Option<Range<usize>>, text: &str, _: &mut Window, cx: &mut Context<Self>) {
        // One character is a key typed; more is a paste, which the PIN never takes.
        if text.chars().count() == 1 && text.as_bytes()[0].is_ascii_digit() { self.press(text, cx); }
    }
    fn replace_and_mark_text_in_range(&mut self, _: Option<Range<usize>>, _: &str, _: Option<Range<usize>>, _: &mut Window, _: &mut Context<Self>) {}
    fn bounds_for_range(&mut self, _: Range<usize>, b: Bounds<Pixels>, _: &mut Window, _: &mut Context<Self>) -> Option<Bounds<Pixels>> { Some(b) }
    fn character_index_for_point(&mut self, _: Point<Pixels>, _: &mut Window, _: &mut Context<Self>) -> Option<usize> { None }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use std::{cell::RefCell, rc::Rc};

    fn stroke(key: &str, ch: Option<&str>, modifiers: Modifiers) -> Keystroke { Keystroke { key: key.into(), key_char: ch.map(Into::into), modifiers } }

    #[test]
    fn typing_and_too_many_digits() {
        let mut t = Typed::default();
        assert_eq!(t.key("OK"), (false, None), "nothing typed: nothing to try");
        assert_eq!(t.key("Back"), (false, None));
        for d in ["1", "2", "3", "4", "5", "6", "7", "8"] { assert_eq!(t.key(d), (true, None)); }
        assert_eq!(t.key("9"), (false, None), "a ninth digit does not go in");
        assert_eq!(t.digits.len(), MAX);
        assert_eq!(t.key("Back"), (true, None));
        for bad in ["x", "", "12", "-", "٣"] { assert_eq!(t.key(bad), (false, None), "{bad:?}"); }
        assert_eq!(t.key("OK"), (true, Some(Pin("1234567".into()))));
        assert_eq!(t.key("1"), (false, None), "nothing goes in while it is being tried");
        assert_eq!(t.key("OK"), (false, None), "nor is it tried twice");
    }

    #[test]
    fn a_dead_pad_takes_nothing() {
        let mut t = Typed { dead: true, ..Typed::default() };
        for k in KEYS { assert_eq!(t.key(k), (false, None)); }
        assert!(t.digits.is_empty());
    }

    #[test]
    fn which_keys_are_the_pads() {
        let none = Modifiers::default();
        assert_eq!(key_of(&stroke("7", Some("7"), none)), Some("7"));
        assert_eq!(key_of(&stroke("7", None, none)), Some("7"));
        // A French keyboard has the digits on Shift.
        assert_eq!(key_of(&stroke("&", Some("1"), Modifiers::shift())), Some("1"));
        assert_eq!(key_of(&stroke("1", Some("!"), Modifiers::shift())), None);
        assert_eq!(key_of(&stroke("backspace", None, none)), Some("Back"));
        assert_eq!(key_of(&stroke("enter", None, none)), Some("OK"));
        for k in ["tab", "escape", "a", "space", "f4", "delete"] { assert_eq!(key_of(&stroke(k, None, none)), None, "{k}"); }
        assert_eq!(key_of(&stroke("1", None, Modifiers { control: true, ..none })), None);
        assert_eq!(key_of(&stroke("enter", None, Modifiers { alt: true, ..none })), None);
    }

    #[test]
    fn a_pin_is_never_written_out() {
        assert_eq!(format!("{:?}", PinEvent::Enter(Pin("2468".into()))), "Enter(Pin(…))");
    }

    /// A box beside the pad that Tab would reach, under the kit's root (it binds Tab).
    struct Beside { pad: Entity<PinPad>, other: FocusHandle }
    impl Render for Beside {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            div().size_full().child(self.pad.clone()).child(div().id("other").track_focus(&self.other).size(px(20.)))
        }
    }

    type Heard = Rc<RefCell<Vec<PinEvent>>>;
    fn window(cx: &mut TestAppContext) -> (Entity<PinPad>, Heard, &mut VisualTestContext) {
        cx.update(gpui_component::init);
        let heard: Heard = Rc::default();
        let (h, out) = (heard.clone(), Rc::new(RefCell::new(None)));
        let o = out.clone();
        let (_, cx) = cx.add_window_view(move |window, cx| {
            let pad = cx.new(|cx| PinPad::new(PinLook::Lock, cx));
            cx.subscribe(&pad, move |_, _, ev: &PinEvent, _| h.borrow_mut().push(ev.clone())).detach();
            *o.borrow_mut() = Some(pad.clone());
            let beside = cx.new(|cx| Beside { pad: pad.clone(), other: cx.focus_handle().tab_index(0).tab_stop(true) });
            let f = pad.read(cx).focus.clone();
            window.focus(&f, cx);
            gpui_component::Root::new(beside, window, cx)
        });
        let pad = out.borrow_mut().take().unwrap();
        cx.run_until_parked();
        (pad, heard, cx)
    }

    #[gpui::test]
    fn the_keyboard_types_without_a_click_and_tab_stays(cx: &mut TestAppContext) {
        let (pad, heard, cx) = window(cx);
        cx.simulate_keystrokes("2 4 6 x backspace");
        assert_eq!(pad.read_with(cx, |p, _| p.len()), 2);
        for k in ["tab", "shift-tab", "escape", "ctrl-k"] {
            cx.simulate_keystrokes(k);
            assert!(pad.update_in(cx, |p, window, _| p.focus.is_focused(window)), "{k} leaves the keys in the pad");
        }
        cx.simulate_keystrokes("6 8 enter 1");
        assert_eq!(heard.borrow().last(), Some(&PinEvent::Enter(Pin("2468".into()))));
        assert_eq!(pad.read_with(cx, |p, _| p.len()), 4, "nothing goes in while it is being tried");
        pad.update(cx, |p, cx| p.say("That is not the PIN", cx));
        pad.read_with(cx, |p, _| { assert!(p.is_empty()); assert_eq!(p.words(), "That is not the PIN"); });
        cx.simulate_keystrokes("1");
        pad.read_with(cx, |p, _| { assert_eq!(p.len(), 1); assert_eq!(p.words(), "", "a key takes the words away"); });
    }

    #[gpui::test]
    fn the_eye_is_shut_again_when_the_pin_goes(cx: &mut TestAppContext) {
        let (pad, _, cx) = window(cx);
        cx.simulate_keystrokes("1 3 5");
        pad.update(cx, |p, cx| p.show(true, cx));
        assert!(pad.read_with(cx, |p, _| p.is_shown()));
        cx.simulate_keystrokes("enter");
        assert!(!pad.read_with(cx, |p, _| p.is_shown()), "sent: hidden again");
        pad.update(cx, |p, cx| { p.say("That is not the PIN", cx); p.show(true, cx); });
        pad.update(cx, |p, cx| p.say("That is not the PIN", cx));
        assert!(!pad.read_with(cx, |p, _| p.is_shown()), "refused: hidden again");
        pad.update(cx, |p, cx| { p.show(true, cx); p.clear(cx); });
        assert!(!pad.read_with(cx, |p, _| p.is_shown()), "the lock came back: hidden again");
        pad.update(cx, |p, cx| { p.show(true, cx); p.set_look(PinLook::Strip, cx); });
        assert!(!pad.read_with(cx, |p, _| p.is_shown()), "another form: hidden again");
        pad.update(cx, |p, cx| { p.set_look(PinLook::Kid, cx); p.show(true, cx); });
        assert!(!pad.read_with(cx, |p, _| p.is_shown()), "the kid screen's box has no eye");
    }

    #[gpui::test]
    fn dead_for_its_time_by_one_timer(cx: &mut TestAppContext) {
        let (pad, heard, cx) = window(cx);
        cx.simulate_keystrokes("1 1");
        pad.update(cx, |p, cx| p.dead_for(Duration::from_secs(28), "Too many tries. Try again in 28 seconds.", cx));
        heard.borrow_mut().clear();
        cx.simulate_keystrokes("1 2 3 4 enter backspace");
        pad.update(cx, |p, cx| p.press("5", cx));
        cx.executor().advance_clock(Duration::from_secs(27));
        cx.run_until_parked();
        pad.read_with(cx, |p, _| { assert!(p.is_dead() && p.is_empty()); assert!(p.words().starts_with("Too many tries")); });
        assert!(heard.borrow().is_empty(), "a dead pad tries nothing");
        cx.executor().advance_clock(Duration::from_secs(2));
        cx.run_until_parked();
        pad.read_with(cx, |p, _| { assert!(!p.is_dead()); assert_eq!(p.words(), ""); });
        assert_eq!(*heard.borrow(), vec![PinEvent::Alive]);
        // Dead twice over: the first time's end is not the second's.
        pad.update(cx, |p, cx| p.dead_for(Duration::from_secs(5), "a", cx));
        pad.update(cx, |p, cx| p.dead_for(Duration::from_secs(60), "b", cx));
        cx.executor().advance_clock(Duration::from_secs(10));
        cx.run_until_parked();
        assert!(pad.read_with(cx, |p, _| p.is_dead()));
    }
}
