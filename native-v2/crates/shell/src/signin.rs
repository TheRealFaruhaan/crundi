//! Sign-in while signed out (the web's #login-screen and #boot, the
//! Electron app's server screen), one cached view:
//! - the start-up screen while a saved login resumes (Mini, the name, "Starting
//!   your workbench" after 1.5 s): the form never flashes for a saved login;
//! - the server step (Electron's #server-screen in the client-only build:
//!   "Server", its note, the address, Save; Cancel when there is one to go back to);
//! - the login step: Mini and the name, "Claude Code terminal in your
//!   browser", the box: its prompt (initLogin's words), the providers
//!   (Telegram, Google, GitHub), OR, password and the 6-digit code, the
//!   collaborator's link and form; first run: set a password (or restore
//!   from a backup, the Operations area's layer: `slots::register_login_restore`),
//!   then the authenticator step ("One more step"); the browser's code step.
//! Enter submits every field's form.

use crate::{local, local_ui::LocalScreen, session::Step, slots, views::BarPress, Stores};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::{cell::RefCell, collections::HashMap};

// Where the server screen's card and its parts were drawn (window
// coordinates), for the driver's "signin.rects": nothing may reach past the
// card's padding, at any width. Each part notes its bounds as it is laid
// out; a render of the screen forgets the parts it no longer draws.
thread_local! { static RECTS: RefCell<HashMap<&'static str, Bounds<Pixels>>> = RefCell::default(); }

/// A recorder over its parent (absolute, inset 0): notes the parent's bounds as `name`.
fn rect(name: &'static str) -> Canvas<()> {
    canvas(move |b, _, _| RECTS.with(|r| { r.borrow_mut().insert(name, b); }), |_, _, _, _| {}).absolute().inset_0()
}

/// The server screen's parts as last drawn, for the driver.
pub(crate) fn rects() -> serde_json::Value {
    RECTS.with(|r| serde_json::Value::Object(r.borrow().iter().map(|(k, b)| (k.to_string(), serde_json::json!({ "x": f32::from(b.left()), "y": f32::from(b.top()), "w": f32::from(b.size.width), "h": f32::from(b.size.height) }))).collect()))
}

pub struct SignIn {
    stores: Stores,
    server_input: Entity<w::InputState>,
    password_input: Entity<w::InputState>,
    code_input: Entity<w::InputState>,
    collab_name: Entity<w::InputState>,
    collab_pass: Entity<w::InputState>,
    setup_pw: Entity<w::InputState>,
    /// "I have added it to my authenticator app" is ticked.
    enrol_saved: bool,
    /// The restore (Operations'): its opener and its form, read once; the
    /// link shows only with one, and the form takes the setup form's place in
    /// the box while open (the web's showLoginRestore, .login-box.restore-mode).
    restore: Option<(std::rc::Rc<dyn Fn(&mut App, &str)>, slots::Draw)>,
    /// The failed sign-ins seen (a new one clears the code, or the passcode).
    failed_seen: u64,
    press: BarPress,
    /// Local mode's status screen and setup wizard (local_ui.rs).
    pub(crate) local_screen: Entity<LocalScreen>,
    /// The server screen's choice in the all-in-one: connect to a server
    /// (else run one on this machine; Electron's #srv-remote).
    srv_remote: bool,
    /// The screen up (its first field takes the focus when it comes up).
    shown: ArView,
    /// What is not right with a field before anything is sent ("Enter the
    /// password"), by field; and the line at the top for it.
    wrong: Vec<(&'static str, String)>,
    local_say: String,
    /// The field to take the focus at the next draw.
    focus_want: Option<&'static str>,
    _subs: Vec<Subscription>,
}

/// The fields' Enter: which form it submits.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Submit { Server, Password, Collab, Setup }

impl SignIn {
    pub fn new(stores: Stores, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let server_input = cx.new(|cx| w::InputState::new(window, cx).placeholder("https://crundi.example.com"));
        // (No words in the boxes: their labels say it, as the web's.)
        let password_input = cx.new(|cx| w::secret_state(w::InputState::new(window, cx)));
        let code_input = cx.new(|cx| w::digits_state(w::InputState::new(window, cx)));
        let collab_name = cx.new(|cx| w::InputState::new(window, cx));
        let collab_pass = cx.new(|cx| w::secret_state(w::InputState::new(window, cx)));
        let setup_pw = cx.new(|cx| w::secret_state(w::InputState::new(window, cx)));
        let mut subs = vec![cx.observe_in(&stores.session, window, |this: &mut Self, s, window, cx| {
            // A failed password sign-in: the code is cleared and takes the
            // focus (codes are single-use in practice); a collaborator's: the passcode.
            let (failed, collab) = { let s = s.read(cx); (s.failed_logins, s.collab) };
            if failed != this.failed_seen {
                this.failed_seen = failed;
                let f = if collab { this.collab_pass.clone() } else { this.code_input.clone() };
                f.update(cx, |i, cx| { i.set_value("", window, cx); i.focus(window, cx); });
                // Its edge says it was the one (the web's wrong(true)), until typed in.
                let n = if collab { "collab-pass" } else { "code" };
                this.wrong.retain(|(k, _)| *k != n);
                this.wrong.push((n, String::new()));
            }
            cx.notify();
        })];
        let enter = [(&server_input, Submit::Server, "server"), (&password_input, Submit::Password, "password"), (&code_input, Submit::Password, "code"),
            (&collab_name, Submit::Collab, "collab-name"), (&collab_pass, Submit::Collab, "collab-pass"), (&setup_pw, Submit::Setup, "setup-pw")];
        for (i, what, name) in enter {
            subs.push(cx.subscribe_in(i, window, move |this: &mut Self, _, ev: &w::InputEvent, _, cx| match ev {
                w::InputEvent::PressEnter { .. } => this.submit(what, cx),
                w::InputEvent::Change => this.typed(name, cx),
                _ => {}
            }));
        }
        // Mini and the name: decoding now; drawn again once (a cached view
        // first shown before they are ready would not hear that they are).
        w::warm_marks(window, cx);
        crate::signin_marks::warm(window, cx);
        let t = cx.background_executor().timer(std::time::Duration::from_millis(500));
        cx.spawn(async move |this: WeakEntity<Self>, cx: &mut AsyncApp| { t.await; let _ = this.update(cx, |_, cx| cx.notify()); }).detach();
        // The restore's form is drawn in the box: redrawn when its state changes.
        let restore = slots::restore(cx).map(|(watch, open, draw)| {
            let me = cx.entity().downgrade();
            subs.push(watch(cx, Box::new(move |cx| { let _ = me.update(cx, |_, cx| cx.notify()); })));
            (open, draw)
        });
        let local_screen = cx.new(|cx| LocalScreen::new(window, cx));
        let lo = local::local(cx);
        subs.push(cx.observe(&lo, |_, _, cx| cx.notify()));
        let srv_remote = local::client_config(lo.read(cx).bundled).0 == "remote";
        SignIn { local_screen, srv_remote, stores, server_input, password_input, code_input, collab_name, collab_pass, setup_pw, enrol_saved: false, restore, failed_seen: 0, press: BarPress::default(),
            shown: ArView::None, wrong: vec![], local_say: String::new(), focus_want: None, _subs: subs }
    }

    fn submit(&mut self, what: Submit, cx: &mut Context<Self>) {
        if self.stores.session.read(cx).signin_busy { return; }
        let val = |e: &Entity<w::InputState>, cx: &App| e.read(cx).value().to_string();
        // What is missing is said under its field before anything is sent
        // (crundi-signin.js), and the focus goes to the first of them.
        self.local_say.clear();
        let wrong = check_fields(what, &val(&self.password_input, cx), &val(&self.code_input, cx), &val(&self.collab_name, cx), &val(&self.collab_pass, cx), &val(&self.setup_pw, cx));
        if let Some((fields, say)) = wrong {
            self.wrong = fields;
            self.local_say = say;
            let first = self.wrong.first().map(|(k, _)| *k).unwrap_or(match what { Submit::Setup => "setup-pw", _ => "" });
            self.focus_want = (!first.is_empty()).then_some(first);
            cx.notify();
            return;
        }
        self.wrong.clear();
        match what {
            Submit::Server => {
                let v = val(&self.server_input, cx);
                // A pairing link from a signed-in device signs this computer in.
                if crundi_core::api::split_pair_link(&v).is_some() {
                    self.stores.session.update(cx, |s, cx| s.sign_in_pair(&v, cx));
                    return;
                }
                // The all-in-one's choice (Electron's client:setConfig): run a
                // server here, or connect to one; either way for the next start.
                if local::local(cx).read(cx).bundled {
                    let t = v.trim().to_string();
                    let ok = !self.srv_remote || { let l = t.to_ascii_lowercase(); l.starts_with("http://") || l.starts_with("https://") };
                    if !ok {
                        self.stores.session.update(cx, |s, cx| { s.server_note = "Enter the full server address, including http:// or https://".into(); cx.notify(); });
                        return;
                    }
                    let saved = local::write_client_config(if self.srv_remote { "remote" } else { "local" }, &t);
                    if !self.srv_remote || self.stores.session.read(cx).server_over {
                        if self.srv_remote { crundi_core::store::update(|st| { let b = crundi_core::api::normalize_base(&t); if st.server != b { st.refresh_token.clear(); } st.server = b; }); }
                        let note = if saved { "Saved. Restart Crundi for it to take effect." } else { "Could not save the setting" };
                        self.stores.session.update(cx, |s, cx| { s.server_note = note.into(); cx.notify(); });
                        return;
                    }
                }
                // Over the signed-in app: kept for the next start (F131).
                if self.stores.session.read(cx).server_over { self.stores.session.update(cx, |s, cx| s.save_server_over(&v, cx)); }
                else { self.stores.session.update(cx, |s, cx| s.check_server(&v, cx)); }
            }
            Submit::Password => {
                let (p, c) = (val(&self.password_input, cx), val(&self.code_input, cx));
                self.stores.session.update(cx, |s, cx| { let srv = s.signin_server.clone(); s.sign_in_password(&srv, &p, &c, cx) });
            }
            Submit::Collab => {
                let (n, p) = (val(&self.collab_name, cx), val(&self.collab_pass, cx));
                self.stores.session.update(cx, |s, cx| s.sign_in_collab(&n, &p, cx));
            }
            Submit::Setup => {
                let p = val(&self.setup_pw, cx);
                self.stores.session.update(cx, |s, cx| s.set_up_password(&p, cx));
            }
        }
    }
}

/// What is missing before a form is sent: the fields' words, and the line at
/// the top (crundi-signin.js: the setup's is a line, the others under their field).
pub fn check_fields(what: Submit, pw: &str, code: &str, name: &str, pass: &str, setup: &str) -> Option<(Vec<(&'static str, String)>, String)> {
    let mut f = vec![];
    match what {
        Submit::Password => {
            if pw.is_empty() { f.push(("password", "Enter the password".to_string())); }
            if code.chars().filter(|c| c.is_ascii_digit()).count() < 6 { f.push(("code", "Enter the 6 digits your authenticator shows".to_string())); }
        }
        Submit::Collab => {
            if name.trim().is_empty() { f.push(("collab-name", "Enter the name you were given".to_string())); }
            if pass.is_empty() { f.push(("collab-pass", "Enter the passcode".to_string())); }
        }
        // The line says it; the field's edge marks it (the web's pw.wrong(true)).
        Submit::Setup if setup.chars().count() < 12 => return Some((vec![("setup-pw", String::new())], "The password needs at least 12 characters".into())),
        _ => {}
    }
    (!f.is_empty()).then_some((f, String::new()))
}

/// The login box's prompt (the web's initLogin; in this app Telegram is a
/// button like Google and GitHub).
pub fn prompt(setup: bool, telegram: bool, google: bool, github: bool, password: bool) -> &'static str {
    if setup { "Set up a way to sign in" }
    else if telegram || google || github { "Sign in to continue" }
    else if password { "Sign in with your password and authenticator code" }
    else { "Sign in with your Telegram account to continue" }
}

impl SignIn {
    /// The server box with the saved address (the server step over the app).
    pub(crate) fn fill_server(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let srv = crundi_core::store::load().server;
        self.server_input.update(cx, |st, cx| st.set_value(srv, window, cx));
        self.srv_remote = local::client_config(local::local(cx).read(cx).bundled).0 == "remote";
    }

    pub(crate) fn srv_remote_now(&self) -> bool { self.srv_remote }

    /// The server screen's choice (the driver's "server-mode").
    pub(crate) fn set_srv_remote(&mut self, remote: bool, cx: &mut Context<Self>) { self.srv_remote = remote; cx.notify(); }
}

/// One column of 360 in the middle (`.ar-col`, around.css). A size of the
/// pages before the app the theme does not have yet (reported to N).
pub(crate) const AR_COL: Pixels = px(360.);

/// Which screen of the pages before the app is up (the driver's "view").
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub(crate) enum ArView { #[default] None, Local, Boot, Stuck, Server, Unreachable, Load, Waiting, Enrol, Restore, Setup, Collab, SignIn }

impl ArView {
    pub(crate) fn name(self) -> &'static str {
        match self {
            ArView::None => "", ArView::Local => "local", ArView::Boot => "boot", ArView::Stuck => "stuck", ArView::Server => "server",
            ArView::Unreachable => "unreachable", ArView::Load => "load", ArView::Waiting => "waiting", ArView::Enrol => "enrol",
            ArView::Restore => "restore", ArView::Setup => "setup", ArView::Collab => "collab", ArView::SignIn => "signin",
        }
    }
}

/// What the screen up says, as last drawn, for the driver (never the
/// person's name or code: only the words of the screen).
#[derive(Clone, Default)]
struct Said { view: ArView, title: String, say: String, tone: &'static str, wrong: Vec<(&'static str, String)>, note: String, ways: Vec<&'static str> }
thread_local! { static SAID: RefCell<Said> = RefCell::default(); }

/// "Could not reach the server. Check the connection and try again.": what
/// happened is the heading, what to do is under it (crundi-signin.js silent).
pub fn silent_words(words: &str) -> (String, String) {
    match words.split_once(". ") {
        Some((head, rest)) if rest != "Try again." => (head.to_string(), rest.to_string()),
        Some((head, _)) => (head.to_string(), "It may still be starting. Wait a moment, then try again.".into()),
        None => ("The server did not answer".into(), "It may still be starting. Wait a moment, then try again.".into()),
    }
}

/// The start-up screen's line: nothing, then from 1.5 s and 6 s its words.
pub fn boot_note(slow: bool, late: bool) -> &'static str {
    if late { "The server is taking a while to answer" } else if slow { "Starting your workbench" } else { "" }
}

/// The screen's name (`.ar-t`), 15/500.
pub(crate) fn ar_title(t: &str) -> Div { div().text_size(T::TX_BAR).font_weight(T::W_500).line_height(relative(1.4)).text_color(T::t1()).child(t.to_string()) }
/// A line of words (`.ar-p`), 13/1.5 `t2`.
pub(crate) fn ar_p(t: &str) -> Div { div().text_size(T::TX).line_height(relative(T::LH)).text_color(T::t2()).child(t.to_string()) }
/// A button as wide as the column, 40 high (`.ar-col .ds-btn`).
pub(crate) fn wide(b: gpui_component::button::Button) -> gpui_component::button::Button { Styled::h(b.w_full(), T::H_FIELD) }
/// "or" between two hairlines (`.ar-or`).
fn ar_or() -> Div {
    let line = || div().flex_1().h(px(1.)).bg(T::line());
    div().flex().items_center().gap(T::S_3).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(line()).child("or").child(line())
}

impl SignIn {
    /// A named field (`.ar-f`): its label, the 40 box, what it needs, and
    /// what is not right with it.
    fn ar_field(&self, name: &'static str, label: &str, state: &Entity<w::InputState>, desc: Option<&str>) -> Div {
        let ring = self.wrong.iter().any(|(k, _)| *k == name);
        let wrong = self.wrong.iter().find(|(k, _)| *k == name).map(|(_, t)| t.clone()).filter(|t| !t.is_empty());
        // ds-label: 8 over its field; a wrong one its edge in `bad` (as the shared form's).
        div().flex().flex_col().gap(T::S_2).min_w_0()
            .child(w::field_label(label.to_string()))
            .child(if matches!(name, "password" | "collab-pass" | "setup-pw") {
                // A secret with its eye, at the column's 40.
                Styled::h(w::secret_field(state), T::H_FIELD).px(T::S_3).text_size(T::TX).w_full().when(ring, |i| i.border_color(T::bad()))
            } else { w::field(state).w_full().when(ring, |i| i.border_color(T::bad())) })
            .when_some(desc, |d, t| d.child(div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(t.to_string())))
            .when_some(wrong, |d, t| d.child(div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::bad()).child(t)))
    }

    /// A field's words changed: what was not right with it goes.
    fn typed(&mut self, name: &'static str, cx: &mut Context<Self>) {
        let n = self.wrong.len();
        self.wrong.retain(|(k, _)| *k != name);
        if n != self.wrong.len() { cx.notify(); }
    }

    /// The field that takes the focus when its screen comes up (never on a
    /// phone: there is none here, so always).
    fn first_field(&self, v: ArView) -> Option<Entity<w::InputState>> {
        match v {
            ArView::SignIn => Some(self.password_input.clone()),
            ArView::Collab => Some(self.collab_name.clone()),
            ArView::Setup => Some(self.setup_pw.clone()),
            ArView::Server => Some(self.server_input.clone()),
            _ => None,
        }
    }

    /// Esc: the step back, where there is one (what was typed stays).
    fn escape(&mut self, cx: &mut Context<Self>) {
        let session = self.stores.session.clone();
        match self.shown {
            ArView::Collab => session.update(cx, |s, cx| s.show_collab(false, cx)),
            ArView::Waiting => session.update(cx, |s, cx| s.cancel_browser(cx)),
            ArView::Server if session.read(cx).server_over => session.update(cx, |s, cx| s.show_server_over(false, cx)),
            _ => {}
        }
    }

    /// The driver's way in (test/around.mjs): `ar-type <field> <text>`,
    /// `ar-press <button>`, `ar-esc`.
    pub(crate) fn driver(&mut self, name: &str, args: &[String], window: &mut Window, cx: &mut Context<Self>) -> serde_json::Value {
        let a = |i: usize| args.get(i).cloned().unwrap_or_default();
        let field = |this: &Self, f: &str| match f {
            "password" => Some(this.password_input.clone()), "code" => Some(this.code_input.clone()), "collab-name" => Some(this.collab_name.clone()),
            "collab-pass" => Some(this.collab_pass.clone()), "setup-pw" => Some(this.setup_pw.clone()), "server" => Some(this.server_input.clone()), _ => None,
        };
        match name {
            "ar-type" => match field(self, &a(0)) {
                // (A value set in code sends no Change, as typing does: its words go here.)
                Some(f) => {
                    let t = a(1);
                    f.update(cx, |i, cx| i.set_value(t, window, cx));
                    let n: &'static str = match a(0).as_str() { "password" => "password", "code" => "code", "collab-name" => "collab-name", "collab-pass" => "collab-pass", "setup-pw" => "setup-pw", _ => "server" };
                    self.typed(n, cx);
                }
                None => return serde_json::json!({ "ok": false, "error": "no such field" }),
            },
            "ar-press" => match a(0).as_str() {
                "login-submit" => self.submit(Submit::Password, cx),
                "collab-login-submit" => self.submit(Submit::Collab, cx),
                "setup-submit" => self.submit(Submit::Setup, cx),
                "srv-save" => self.submit(Submit::Server, cx),
                "try-again" => self.stores.session.update(cx, |s, cx| s.retry_start(cx)),
                "change-server" => self.stores.session.update(cx, |s, cx| { s.unreachable.clear(); s.change_server(cx) }),
                "collab-login-link" => self.stores.session.update(cx, |s, cx| s.show_collab(true, cx)),
                "collab-login-back" => self.stores.session.update(cx, |s, cx| s.show_collab(false, cx)),
                "cancel-sign-in" => self.stores.session.update(cx, |s, cx| s.cancel_browser(cx)),
                "setup-saved" => { self.enrol_saved = !self.enrol_saved; cx.notify(); }
                p if p.starts_with("oauth-btn-") => { let k = p.trim_start_matches("oauth-btn-").to_string(); self.stores.session.update(cx, |s, cx| s.sign_in_oauth(&k, cx)) }
                _ => return serde_json::json!({ "ok": false, "error": "no such button" }),
            },
            "ar-esc" => self.escape(cx),
            _ => return serde_json::json!({ "ok": false, "error": "unknown" }),
        }
        serde_json::json!({ "ok": true })
    }
}

/// The sign-in screen as last drawn, for the driver's "signin" (the words of
/// the screen; never what was typed in it).
pub(crate) fn said() -> serde_json::Value {
    SAID.with(|s| {
        let s = s.borrow();
        serde_json::json!({ "view": s.view.name(), "title": s.title, "say": s.say, "sayTone": s.tone, "note": s.note,
            "wrong": s.wrong.iter().map(|(k, t)| serde_json::json!({ "field": k, "text": t })).collect::<Vec<_>>(), "ways": s.ways })
    })
}

impl Render for SignIn {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("sign-in");
        let s = self.stores.session.read(cx);
        let (step, err, busy, srv) = (s.step.clone(), s.signin_error.clone(), s.signin_busy, s.signin_server.clone());
        let (code, google, github, telegram, password) = (s.oauth_code.clone(), s.offer_google, s.offer_github, s.offer_telegram, s.offer_password);
        let (setup, enrol, collab, base) = (s.setup_required, s.enrol.clone(), s.collab, s.signin_base());
        let (boot_slow, boot_late, boot_stuck, unreachable, checking, slow) = (s.boot_slow, s.boot_late, s.boot_stuck, s.unreachable.clone(), s.checking, s.signin_slow);
        let (oauth_label, oauth_url) = (s.oauth_label.clone(), s.oauth_url.clone());
        let (over, note) = (s.server_over, s.server_note.clone());
        let had_server = !srv.is_empty();
        let session = self.stores.session.clone();

        // The window's own bar: drag to move; minimise, maximise, close.
        let bar = div().id("signin-bar").flex().flex_none().items_center().h(T::TOPBAR_H).px(T::SP_4).justify_end()
            .on_mouse_down(MouseButton::Left, cx.listener(|this, e: &MouseDownEvent, _, _| this.press.0 = Some(e.position)))
            .on_mouse_move(cx.listener(|this, e: &MouseMoveEvent, window, _| this.press.drag(e, window)))
            .on_mouse_up(MouseButton::Left, cx.listener(|this, _, _, _| this.press.0 = None))
            .child(w::icon_button("win-min", IconName::Minus, "Minimize").on_click(|_, window, _| window.minimize_window()))
            .child(w::icon_button("win-max", IconName::Square, "Maximize").on_click(|_, window, _| crate::winctl::toggle_maximize(window)))
            .child(w::icon_button("win-close", IconName::X, "Close").on_click(|_, window, cx| crate::close_window(window, cx)));
        // (Laid over the page: the column stands in the middle of the whole window, as the web's.)
        let bar = bar.absolute().top_0().left_0().right_0();
        let page = div().id("ar-page").relative().flex().flex_col().size_full().bg(T::bg0())
            .on_key_down(cx.listener(|this, e: &KeyDownEvent, _, cx| if e.keystroke.key == "escape" { this.escape(cx); }));

        // Which screen is up.
        let lo = local::local(cx).read(cx).clone();
        let restore_form = if setup && enrol.is_none() && code.is_empty() { self.restore.clone().and_then(|(_, draw)| draw(window, cx)) } else { None };
        let view = if lo.active && !over { ArView::Local }
            else if step == Step::Boot && boot_stuck { ArView::Stuck }
            else if step == Step::Boot { ArView::Boot }
            else if step == Step::Server || over { ArView::Server }
            else if !unreachable.is_empty() { ArView::Unreachable }
            else if checking { ArView::Load }
            else if !code.is_empty() { ArView::Waiting }
            else if enrol.is_some() { ArView::Enrol }
            else if restore_form.is_some() { ArView::Restore }
            else if setup { ArView::Setup }
            else if collab { ArView::Collab }
            else { ArView::SignIn };
        if view != self.shown {
            self.shown = view;
            self.local_say.clear();
            self.wrong.clear();
            if let Some(f) = self.first_field(view) { f.update(cx, |i, cx| i.focus(window, cx)); }
        }
        if let Some(name) = self.focus_want.take() {
            let f = match name { "password" => Some(&self.password_input), "code" => Some(&self.code_input), "collab-name" => Some(&self.collab_name), "collab-pass" => Some(&self.collab_pass), "setup-pw" => Some(&self.setup_pw), _ => None };
            if let Some(f) = f.cloned() { f.update(cx, |i, cx| i.focus(window, cx)); }
        }

        // What went wrong, or is slow, is one line at the top (`ds-alert`).
        let (say, tone) = if !self.local_say.is_empty() { (self.local_say.clone(), w::Tone::Bad) }
            else if slow { ("The server is taking a while to answer".to_string(), w::Tone::Info) }
            else if view == ArView::Server { (String::new(), w::Tone::Bad) }
            else if !err.is_empty() { (err.clone(), w::Tone::Bad) }
            else if view == ArView::SignIn && !telegram && !google && !github && !password { ("No way of signing in is turned on for this server".to_string(), w::Tone::Bad) }
            else { (String::new(), w::Tone::Bad) };
        let say_line = || (!say.is_empty()).then(|| { let n = w::notice("ar-say", tone, say.clone()); if tone == w::Tone::Info { n.icon(crundi_theme::Ico::Clock) } else { n } });
        let mut said = Said { view, say: say.clone(), tone: match tone { w::Tone::Info => "info", _ => "bad" }, wrong: self.wrong.clone(), ..Default::default() };

        // Local mode: the status screen or the setup wizard (index.html), until
        // its server is up and signed in to.
        if view == ArView::Local {
            SAID.with(|x| *x.borrow_mut() = said);
            return page.child(div().h(T::TOPBAR_H).flex_none()).child(self.local_screen.clone().cached(StyleRefinement::default().flex_1().w_full().min_h_0())).child(bar).into_any_element();
        }

        // The start-up screen (.ar-boot): the mark 88 and the name; words only when it is slow.
        if view == ArView::Boot {
            said.note = boot_note(boot_slow, boot_late).into();
            SAID.with(|x| *x.borrow_mut() = said);
            return page.child(div().flex().flex_col().flex_1().items_center().justify_center().gap(T::S_4)
                .child(w::boot_mark_live(true, cx))
                .child(div().id("boot-note").min_h(T::S_5).px(T::S_4).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t2()).text_center()
                    .child(boot_note(boot_slow, boot_late))))
                .child(bar)
                .into_any_element();
        }

        // The pages before the app: one column of 360, the mark 72 over it.
        let mut col = div().id("ar-col").relative().flex().flex_col().gap(T::S_3).w(AR_COL).max_w_full().min_w_0();
        let title = |said: &mut Said, t: &str| { said.title = t.to_string(); ar_title(t) };

        match view {
            ArView::Stuck | ArView::Unreachable => {
                let (head, line) = if view == ArView::Stuck { silent_words("") } else { silent_words(&unreachable) };
                col = col.child(title(&mut said, &head)).children(say_line()).child(ar_p(&line))
                    .child(wide(w::primary("try-again", "Try again")).on_click({ let session = session.clone(); move |_, _, cx| session.update(cx, |s, cx| s.retry_start(cx)) }))
                    .child(wide(w::ghost("change-server", "Change server")).on_click({ let session = session.clone(); move |_, _, cx| session.update(cx, |s, cx| { s.unreachable.clear(); s.change_server(cx) }) }));
            }
            ArView::Server => {
                // The server step (Electron's #server-screen, the client-only
                // build; PC only): the address, or this machine's own server.
                let noted = !note.is_empty();
                let (line, had_server) = if over { (note.clone(), true) } else if noted { (note.clone(), had_server) } else { (err.clone(), had_server) };
                let (bundled, remote) = (lo.bundled, self.srv_remote);
                said.note = line.clone();
                RECTS.with(|r| r.borrow_mut().clear());
                let (sp_card, sp_local, sp_remote, sp_input) = (rect("card"), rect("srv-local"), rect("srv-remote"), rect("input"));
                let radio = |id: &'static str, t: &'static str, sub: &'static str, on: bool, v: bool, sp: Canvas<()>| div().id(id).flex().items_start().gap(T::S_2).cursor_pointer()
                    .child(w::choice_mark(false, on, false))
                    .child(div().relative().flex().flex_col().flex_1().min_w_0().child(div().text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child(t))
                        .child(div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t2()).child(sub)).child(sp))
                    .on_click(cx.listener(move |this, _, _, cx| this.set_srv_remote(v, cx)));
                col = col.child(sp_card).child(title(&mut said, "Server")).children(say_line())
                    .child(ar_p("Crundi can run its own server on this machine, or connect to one running elsewhere \u{2014} a container on your network, for instance. Either way the browser panel opens here, in front of you."))
                    .when(bundled, |d| d
                        .child(radio("srv-local", "Run a server on this machine", "The standard setup. Everything local.", !remote, false, sp_local))
                        .child(radio("srv-remote", "Connect to a server", "Your projects and Claude live there; this app is the window onto them.", remote, true, sp_remote)))
                    .child(div().relative().when(bundled && !remote, |d| d.opacity(0.45))
                        .child(self.ar_field("server", "Address, or a pairing link", &self.server_input, None)).child(sp_input))
                    .when(!line.is_empty(), |d| d.child(if over || noted { w::notice("srv-note", w::Tone::Info, line.clone()) } else { w::notice("srv-note", w::Tone::Bad, line.clone()) }))
                    .child(if busy { wide(w::busy("srv-save", "Save", w::Kind::Primary, w::Ctl::Normal)) } else { wide(w::primary("srv-save", "Save")).on_click(cx.listener(|this, _, _, cx| this.submit(Submit::Server, cx))) })
                    .when(had_server, |d| d.child(wide(w::ghost("srv-cancel", "Cancel")).on_click({ let session = session.clone(); move |_, _, cx| {
                        // Over the app: back to it (Electron's hideServerScreen).
                        if session.read(cx).server_over { return session.update(cx, |s, cx| s.show_server_over(false, cx)); }
                        let srv = crundi_core::store::load().server;
                        session.update(cx, |s, cx| s.check_server(&srv, cx));
                    } })));
            }
            ArView::Load => { col = col.children(say_line()).child(w::loading("Loading")); }
            ArView::Waiting => {
                // Waiting for a provider, or the server's own page, in the browser.
                let t = if oauth_label.is_empty() { "Finish signing in in your browser".to_string() } else { format!("Finish signing in with {oauth_label}") };
                let u = oauth_url.clone();
                col = col.child(title(&mut said, &t)).children(say_line())
                    .child(ar_p("It is open in your browser. When it asks, check it shows this code:"))
                    .child(div().id("oauth-code").p(T::S_3).border_1().border_color(T::line()).rounded(T::R_CARD).bg(T::bg1())
                        .text_size(T::TEXT_24).font_weight(T::W_500).line_height(relative(1.3)).text_color(T::t1()).flex().justify_center()
                        // Spaced as the web's .2em (a box of its own for each character).
                        .gap(T::S_1).children(code.chars().map(|c| div().child(c.to_string()))))
                    .child(wide(w::icon_label_button("oauth-open", IconName::ExternalLink, "Open the sign-in page")).on_click(move |_, _, _| { let _ = crate::session::open_url(&u); }))
                    .child(wide(w::ghost("cancel-sign-in", "Cancel")).on_click({ let session = session.clone(); move |_, _, cx| session.update(cx, |s, cx| s.cancel_browser(cx)) }));
            }
            ArView::Enrol => {
                // Once, right after the password is set.
                let (secret, uri) = enrol.clone().unwrap_or_default();
                let saved = self.enrol_saved;
                let u = uri.clone();
                col = col.child(title(&mut said, "Add this to your authenticator app")).children(say_line())
                    .child(ar_p("Signing in needs a 6-digit code as well as the password. This is shown once: without it you will not be able to sign in again."))
                    .child(w::list_card().block(w::kv("setup-secret", [w::kv_row("Code", secret).copy()])))
                    .when(!uri.is_empty(), |d| d.child(wide(w::icon_label_button("setup-uri", IconName::ExternalLink, "Open the authenticator")).on_click(move |_, _, _| { let _ = crate::session::open_url(&u); })))
                    .child(w::check("setup-saved", "I have added it to my authenticator app", saved, cx.listener(|this, v: &bool, _, cx| { this.enrol_saved = *v; cx.notify(); })))
                    .child(wide(w::disabled(w::primary("setup-done", "Continue"), !saved)).on_click({ let session = session.clone(); move |_, _, cx| session.update(cx, |s, cx| s.finish_enrol(cx)) }));
            }
            ArView::Restore => {
                // First run, the other way: the Operations area's restore form.
                col = col.child(title(&mut said, "Restore from a backup")).children(say_line()).children(restore_form);
            }
            ArView::Setup => {
                let restore = self.restore.clone().map(|r| r.0);
                col = col.child(title(&mut said, "Set up a way to sign in")).children(say_line())
                    .child(ar_p("Nothing else on this server works until you do. Telegram, Google and GitHub can be added later, in Settings."))
                    .child(self.ar_field("setup-pw", "Password", &self.setup_pw, Some("At least 12 characters")))
                    .child(if busy { wide(w::busy("setup-submit", "Set password", w::Kind::Primary, w::Ctl::Normal)) } else { wide(w::primary("setup-submit", "Set password")).on_click(cx.listener(|this, _, _, cx| this.submit(Submit::Setup, cx))) })
                    .when_some(restore, |d, open| d.child(wide(w::ghost("setup-restore-link", "Restore from a backup instead")).on_click(move |_, _, cx| open(cx, &base))));
            }
            ArView::Collab => {
                // Instead of the owner's ways in, not under them.
                col = col.child(title(&mut said, "Invited to a project")).children(say_line())
                    .child(self.ar_field("collab-name", "Your name", &self.collab_name, None))
                    .child(self.ar_field("collab-pass", "Passcode", &self.collab_pass, None))
                    .child(if busy { wide(w::busy("collab-login-submit", "Sign in", w::Kind::Primary, w::Ctl::Normal)) } else { wide(w::primary("collab-login-submit", "Sign in")).on_click(cx.listener(|this, _, _, cx| this.submit(Submit::Collab, cx))) })
                    .child(wide(w::ghost("collab-login-back", "Back to the normal sign-in")).on_click({ let session = session.clone(); move |_, _, cx| session.update(cx, |s, cx| s.show_collab(false, cx)) }));
            }
            _ => {
                // Signing in: a button for each provider that is on, "or", the
                // password and the code, then the collaborator's way in.
                let way = |id: &'static str, label: &'static str, provider: &'static str| {
                    let session = session.clone();
                    // The provider's mark before the words (signin_marks.rs).
                    let b = w::look(gpui_component::button::Button::new(id), w::Kind::Default).children(crate::signin_marks::mark(provider));
                    wide(w::disabled(w::sized_text(b, label.into(), T::BTN_TEXT, w::Ctl::Normal), busy)).on_click(move |_, _, cx| session.update(cx, |s, cx| s.sign_in_oauth(provider, cx)))
                };
                let mut ways = div().flex().flex_col().gap(T::S_2);
                for (on, id, label, k) in [(telegram, "oauth-btn-telegram", "Sign in with Telegram", "telegram"), (google, "oauth-btn-google", "Sign in with Google", "google"), (github, "oauth-btn-github", "Sign in with GitHub", "github")] {
                    if on { ways = ways.child(way(id, label, k)); said.ways.push(k); }
                }
                let any = telegram || google || github;
                if password { said.ways.push("password"); }
                col = col.children(say_line())
                    .when(any, |d| d.child(ways))
                    .when(any && password, |d| d.child(ar_or()))
                    .when(password, |d| d
                        .child(self.ar_field("password", "Password", &self.password_input, None))
                        .child(self.ar_field("code", "6-digit code", &self.code_input, None))
                        .child(if busy { wide(w::busy("login-submit", "Sign in", w::Kind::Primary, w::Ctl::Normal)) } else { wide(w::primary("login-submit", "Sign in")).on_click(cx.listener(|this, _, _, cx| this.submit(Submit::Password, cx))) }))
                    .child(wide(w::ghost("collab-login-link", "I was invited to a project")).on_click({ let session = session.clone(); move |_, _, cx| session.update(cx, |s, cx| s.show_collab(true, cx)) }));
            }
        }
        // Which server, and the way back to the server step (this app's own: it
        // signs in to any server).
        let which = (view != ArView::Server && had_server).then(|| div().flex().items_center().gap(T::S_2).text_size(T::TX_META).text_color(T::t3())
            .child(srv.clone()).child(w::quiet_link("change-server-link", "Change").on_click({ let session = session.clone(); move |_, _, cx| session.update(cx, |s, cx| { s.unreachable.clear(); s.change_server(cx) }) })));
        SAID.with(|x| *x.borrow_mut() = said);
        page.child(div().id("login-screen").flex().flex_col().flex_1().items_center().justify_center().gap(T::S_8).overflow_y_scroll().py(T::S_6).px(T::S_4)
            .child(w::sign_in_mark())
            .child(col)
            .children(which))
            .child(bar)
            .into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::{boot_note, check_fields, prompt, silent_words, Submit};

    #[test]
    fn what_is_missing_is_said_before_anything_is_sent() {
        let (f, say) = check_fields(Submit::Password, "", "12", "", "", "").unwrap();
        assert_eq!(f, vec![("password", "Enter the password".to_string()), ("code", "Enter the 6 digits your authenticator shows".to_string())]);
        assert_eq!(say, "");
        assert!(check_fields(Submit::Password, "pw", "123456", "", "", "").is_none());
        let (f, _) = check_fields(Submit::Collab, "", "", "  ", "", "").unwrap();
        assert_eq!(f.iter().map(|x| x.1.as_str()).collect::<Vec<_>>(), ["Enter the name you were given", "Enter the passcode"]);
        assert_eq!(check_fields(Submit::Setup, "", "", "", "", "short").unwrap().1, "The password needs at least 12 characters");
        assert!(check_fields(Submit::Setup, "", "", "", "", "twelve chars").is_none());
        assert!(check_fields(Submit::Server, "", "", "", "", "").is_none());
    }

    #[test]
    fn a_server_out_of_reach_is_a_heading_and_what_to_do() {
        assert_eq!(silent_words("Could not reach the server. Check the connection and try again."), ("Could not reach the server".into(), "Check the connection and try again.".into()));
        assert_eq!(silent_words("The server did not answer. Try again."), ("The server did not answer".into(), "It may still be starting. Wait a moment, then try again.".into()));
        assert_eq!(silent_words(""), ("The server did not answer".into(), "It may still be starting. Wait a moment, then try again.".into()));
        assert_eq!(boot_note(false, false), "");
        assert_eq!(boot_note(true, false), "Starting your workbench");
        assert_eq!(boot_note(true, true), "The server is taking a while to answer");
    }

    #[test]
    fn the_prompt_follows_what_the_server_offers() {
        assert_eq!(prompt(true, true, true, true, true), "Set up a way to sign in");
        assert_eq!(prompt(false, false, true, false, true), "Sign in to continue");
        assert_eq!(prompt(false, false, false, false, true), "Sign in with your password and authenticator code");
        assert_eq!(prompt(false, false, false, false, false), "Sign in with your Telegram account to continue");
    }
}
