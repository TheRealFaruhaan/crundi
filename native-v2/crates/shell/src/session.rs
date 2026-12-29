//! The session store (an entity, the shell's): the server, the API, the
//! live link, the connection, and sign-in's own state. Sign-in, resume and
//! sign-out follow native-gpui's session.rs (the Slint client's app.rs);
//! server calls run off the UI thread. It notifies only itself; the views
//! that show it observe it (ARCHITECTURE.md rules 1-2). Signing in or out is
//! also an event (`SessionEvent`), which the shell's init turns into the
//! live hub, the projects and the areas' hooks.

use crundi_core::{api::{self, Api, ApiError, SignedIn}, live::{self, Event, Live, Stats}, store};
use gpui::*;
use serde_json::Value;
use std::sync::{atomic::{AtomicBool, Ordering}, Arc};

/// Where sign-in is: which server, then signing in to it; `Boot` while a
/// saved login is being resumed (the web's start-up screen, #boot: the
/// sign-in form never flashes for a saved login).
#[derive(Clone, Default, PartialEq, Debug)]
pub enum Step { #[default] Server, Login, Boot }

#[derive(Default)]
pub struct Session {
    pub api: Option<Api>,
    live: Option<Live>,
    pub online: bool,
    pub server: String,
    pub username: String,
    // Sign-in.
    pub step: Step,
    pub signin_server: String,
    pub signin_error: String,
    pub signin_busy: bool,
    pub offer_password: bool,
    pub offer_google: bool,
    pub offer_github: bool,
    pub offer_telegram: bool,
    pub app_login: bool,
    /// Signing in through the browser: the code to compare with the page's ("" none).
    pub oauth_code: String,
    oauth_cancel: Option<Arc<AtomicBool>>,
    /// Open while this sign-in is the current one: its Api stores the
    /// tokens it renews only through it (shut at sign-out, so a late renewal
    /// never writes over the next person's).
    tokens_gate: Option<TokenGate>,
    /// The project to open after sign-in (the saved one).
    pub want_project: String,
    /// The start-up screen has been up a while: its note says so (1.5 s).
    pub boot_slow: bool,
    /// The server has no sign-in set up yet (methods' setupRequired): the
    /// first-run form (set a password, or restore from a backup).
    pub setup_required: bool,
    /// The password was just set: the authenticator's secret and its
    /// otpauth address, shown once ("One more step"); the session waits in
    /// `pending` until Continue.
    pub enrol: Option<(String, String)>,
    pending: Option<SignedIn>,
    /// The person's sign-out has been through `before_leaving`.
    leave_ok: bool,
    /// Who is signed in: "owner", "collab:<name>" or "unknown:<n>" (the
    /// server could not say: nobody else). "" signed out.
    pub who: String,
    /// The collaborator's way in is shown instead of the owner's ("I was
    /// invited to a project").
    pub collab: bool,
    /// The server step shown over the signed-in app (the tray's "Server…",
    /// Electron's showServerScreen; F131): Cancel goes back, Save keeps the
    /// address for the next start.
    pub server_over: bool,
    /// The server step's note while over the app (Electron's #srv-note).
    pub server_note: String,
    /// Failed password sign-ins (and collaborator ones): the view clears the code (or passcode).
    pub failed_logins: u64,
    /// Local mode runs this install's own server (crundi_shell::local): the
    /// saved login is not resumed at start; the server's key signs in once
    /// it is ready (`sign_in_local`).
    pub hold: bool,
    /// The live link's channel, until the hub takes it.
    events: Option<futures::channel::mpsc::UnboundedReceiver<Event>>,
    // ─── The pages before the app (P1b, design-system.md "Around the tabs") ───
    /// A sign-in call has been out 6 s: "The server is taking a while to answer".
    pub signin_slow: bool,
    busy_gen: u64,
    /// The start-up screen at 6 s ("The server is taking a while to
    /// answer"), and from 12 s standing still with Try again.
    pub boot_late: bool,
    pub boot_stuck: bool,
    boot_gen: u64,
    /// The server could not be reached before there was anything to sign in
    /// to: a screen of its own, these words (what happened. What to do.).
    pub unreachable: String,
    /// Asking the server how it is signed in to (the web's "Loading").
    pub checking: bool,
    /// Waiting for a provider in the browser: its name ("" the server's own
    /// page) and the page to open again.
    pub oauth_label: String,
    pub oauth_url: String,
    /// The saved login not reached this many times in a row (the asking again of `retry_while`).
    unreached: u32,
    /// The server answered and no login stands: none saved, the saved one
    /// refused (signed out elsewhere, a new password), or a sign-in that
    /// ended by itself. Only signing in goes on from here (the kid screen
    /// steps aside for it, F36). Not while the server is not reached.
    pub needs_sign_in: bool,
}

thread_local! { static HELD: std::cell::Cell<Option<fn(&App) -> bool>> = const { std::cell::Cell::new(None) }; }
/// While `held` says so, nobody can press the start-up screen's Try again
/// (the kid screen holds the window, up again after a restart, F16): a
/// saved login the server did not answer is asked again by itself, after
/// 2 s, then 4, 8, 16 and every 30 s, until it is answered.
pub fn retry_while(held: fn(&App) -> bool) { HELD.with(|h| h.set(Some(held))); }

/// Signed in (the live link's channel waits in `take_events`) or out.
pub enum SessionEvent { SignedIn, SignedOut, ServerScreen }
impl EventEmitter<SessionEvent> for Session {}

impl Session {
    pub fn signed_in(&self) -> bool { self.api.is_some() }

    /// The live link's counters (None while signed out).
    pub fn stats(&self) -> Option<Arc<Stats>> { self.live.as_ref().map(|l| l.stats.clone()) }

    pub fn live(&self) -> Option<&Live> { self.live.as_ref() }

    /// The live link's channel (once per sign-in: the hub's).
    pub fn take_events(&mut self) -> Option<futures::channel::mpsc::UnboundedReceiver<Event>> { self.events.take() }

    /// The saved login, picked up (called once, at start).
    pub fn start(&mut self, cx: &mut Context<Self>) {
        if self.hold { return; }
        let saved = store::load();
        self.signin_server = host_of(&saved.server);
        if saved.server.is_empty() {
            self.step = Step::Server;
            self.needs_sign_in = true;
        } else if !saved.refresh_token.is_empty() {
            self.resume(saved, cx);
        } else {
            let s = saved.server.clone();
            self.step = Step::Login;
            self.needs_sign_in = true;
            self.check_server(&s, cx);
        }
        cx.notify();
    }

    fn busy(&mut self, on: bool, error: &str, cx: &mut Context<Self>) {
        self.signin_busy = on;
        self.signin_error = error.to_string();
        // A call out 6 s says so (crundi-signin.js SLOW): one timer, which
        // ends; a newer call or its answer makes it nothing.
        self.busy_gen += 1;
        self.signin_slow = false;
        if on {
            let g = self.busy_gen;
            let t = cx.background_executor().timer(SLOW);
            cx.spawn(async move |this: WeakEntity<Self>, cx: &mut AsyncApp| {
                t.await;
                let _ = this.update(cx, |s, cx| if s.busy_gen == g && s.signin_busy { s.signin_slow = true; cx.notify(); });
            }).detach();
        }
        cx.notify();
    }

    /// Try again on the start-up screen that stood still, or on a server
    /// that could not be reached: the saved login, or the server, asked again.
    pub fn retry_start(&mut self, cx: &mut Context<Self>) {
        self.unreachable.clear();
        self.boot_stuck = false;
        let saved = store::load();
        if !saved.refresh_token.is_empty() { return self.resume(saved, cx); }
        let srv = if saved.server.is_empty() { self.signin_base() } else { saved.server };
        self.check_server(&srv, cx);
    }

    /// Blocking work off the UI thread, then `done` on it with this store.
    fn run<T: Send + 'static>(cx: &mut Context<Self>, work: impl FnOnce() -> T + Send + 'static, done: impl FnOnce(&mut Self, T, &mut Context<Self>) + 'static) {
        let task = cx.background_spawn(async move { work() });
        cx.spawn(async move |this: WeakEntity<Self>, cx: &mut AsyncApp| {
            let r = task.await;
            let _ = this.update(cx, |s, cx| done(s, r, cx));
        }).detach();
    }

    fn resume(&mut self, saved: store::Saved, cx: &mut Context<Self>) {
        // The start-up screen until it is known which to show; slow, it says so.
        self.step = Step::Boot;
        (self.boot_slow, self.boot_late, self.boot_stuck) = (false, false, false);
        self.boot_gen += 1;
        let g = self.boot_gen;
        // Words only when it is slow: 1.5 s, 6 s, then from 12 s it stands
        // still with Try again (design-system.md "Start-up"). Three timers
        // that end; an answer or a Try again makes them nothing.
        for (ms, k) in [(1500u64, 0u8), (6000, 1), (12000, 2)] {
            let t = cx.background_executor().timer(std::time::Duration::from_millis(ms));
            cx.spawn(async move |this: WeakEntity<Self>, cx: &mut AsyncApp| {
                t.await;
                let _ = this.update(cx, |s, cx| if s.step == Step::Boot && s.boot_gen == g {
                    match k { 0 => s.boot_slow = true, 1 => s.boot_late = true, _ => s.boot_stuck = true }
                    cx.notify();
                });
            }).detach();
        }
        self.busy(true, "", cx);
        // (The saved name and who it is hold for the saved login alone.)
        let (base, token, username, who) = (saved.server.clone(), saved.refresh_token.clone(), saved.username.clone(), saved.who.clone());
        Self::run(cx, move || api::refresh(&base, &token).map(|tokens| SignedIn { base, tokens, username, who }), move |s, r, cx| if s.boot_gen == g { match r {
            Ok(si) => { s.unreached = 0; s.busy(false, "", cx); s.start_session(si, cx); }
            // Not reached: the login stays for the next try (the screen
            // that could not reach the server says so, with Try again).
            Err(ApiError::Net(raw)) => {
                s.busy(false, "", cx);
                s.boot_stuck = false;
                s.step = Step::Login;
                s.unreachable = net_words(&raw);
                s.unreached += 1;
                if HELD.with(|h| h.get()).is_some_and(|held| held(cx)) {
                    let wait = std::time::Duration::from_secs((1u64 << s.unreached.min(5)).min(30));
                    let t = cx.background_executor().timer(wait);
                    cx.spawn(async move |this: WeakEntity<Self>, cx: &mut AsyncApp| {
                        t.await;
                        // Still not reached, and nothing else asked meanwhile (a Try again, a sign-in).
                        let _ = this.update(cx, |s, cx| if s.boot_gen == g && s.step == Step::Login && !s.unreachable.is_empty() { s.retry_start(cx) });
                    }).detach();
                }
                cx.notify();
            }
            Err(_) => {
                store::update(|s| s.refresh_token.clear());
                s.busy(false, "", cx);
                let srv = store::load().server;
                s.step = Step::Login;
                s.needs_sign_in = true;
                s.check_server(&srv, cx);
            }
        } });
    }

    /// The server step: what this server offers for signing in.
    pub fn check_server(&mut self, input: &str, cx: &mut Context<Self>) {
        let base = api::normalize_base(input);
        let saved = store::load();
        if saved.server == base && !saved.refresh_token.is_empty() { return self.resume(saved, cx); }
        self.busy(true, "", cx);
        self.checking = true;
        self.unreachable.clear();
        Self::run(cx, move || {
            let m = api::methods(&base)?;
            let caps = api::handshake(&base).ok().and_then(|h| h.pointer("/server/capabilities").cloned()).unwrap_or(Value::Null);
            let app_login = caps.as_array().map(|c| c.iter().any(|x| x == "app-login")).unwrap_or(false);
            Ok::<_, ApiError>((base, m, app_login))
        }, |s, r, cx| {
            s.busy(false, "", cx);
            s.checking = false;
            match r {
                Ok((base, m, app_login)) => {
                    let on = |k: &str| m.get(k).and_then(|v| v.as_bool()).unwrap_or(false);
                    s.app_login = app_login;
                    s.offer_telegram = on("telegram");
                    s.signin_server = host_of(&base);
                    s.offer_password = on("password");
                    s.offer_google = on("google");
                    s.offer_github = on("github");
                    s.setup_required = on("setupRequired");
                    s.step = Step::Login;
                    s.collab = false;
                    s.enrol = None;
                    store::update(|st| { if st.server != base { st.refresh_token.clear(); } st.server = base.clone(); });
                }
                // Out of reach before there is anything to sign in to: a
                // screen of its own with Try again (the server step, where
                // the address was typed, says it under the address).
                Err(ApiError::Net(raw)) if s.step != Step::Server => { s.step = Step::Login; s.unreachable = net_words(&raw); }
                Err(e) => {
                    if s.step == Step::Boot { s.step = Step::Server; }
                    s.signin_error = web_error(e, "Could not reach the server");
                }
            }
            cx.notify();
        });
    }

    /// The server step over the signed-in app, or back to the app (F131).
    pub fn show_server_over(&mut self, on: bool, cx: &mut Context<Self>) {
        if !self.signed_in() && on { return self.change_server(cx); }
        self.server_over = on;
        self.server_note = if on && self.online { "Connected \u{2014} the browser panel is being served from this machine.".into() } else if on { "Not currently connected.".into() } else { String::new() };
        cx.emit(SessionEvent::ServerScreen);
        cx.notify();
    }

    /// Save, over the app: the address is kept for the next start (Electron's
    /// client:setConfig: the window keeps what it is connected to until then).
    pub fn save_server_over(&mut self, input: &str, cx: &mut Context<Self>) {
        let t = input.trim();
        let lower = t.to_ascii_lowercase();
        if !(lower.starts_with("http://") || lower.starts_with("https://")) {
            self.server_note = "Enter the full server address, including http:// or https://".into();
        } else {
            let base = api::normalize_base(t);
            store::update(|st| { if st.server != base { st.refresh_token.clear(); } st.server = base.clone(); });
            self.server_note = "Saved. Restart Crundi for it to take effect.".into();
        }
        cx.notify();
    }

    /// The local server is ready (Electron's load of
    /// `http://localhost:<port>?key=…`): its key for a session, as the web's
    /// tryLocalAuth (POST /api/auth/local).
    pub fn sign_in_local(&mut self, base: String, key: String, cx: &mut Context<Self>) {
        self.busy(true, "", cx);
        Self::run(cx, move || {
            let v = api::open_call(&base, "POST", "/api/auth/local", Some(&serde_json::json!({ "key": key })))?;
            let tokens = api::Tokens::from_answer(&v).ok_or(ApiError::Status(0, "The server sent no session".into()))?;
            Ok(SignedIn { base, tokens, username: String::new(), who: "owner".into() })
        }, |s, r, cx| s.finish_sign_in(r, cx));
    }

    /// The local server stopped (Electron's loadFile(index.html)): out of the
    /// app, quietly (no logout: the server is gone), to the status screen.
    pub fn end_local(&mut self, cx: &mut Context<Self>) {
        if self.api.is_none() { return; }
        self.sign_out("The server stopped", cx);
        self.signin_error.clear();
        cx.notify();
    }

    /// Back to the server step (the login step's "Change").
    pub fn change_server(&mut self, cx: &mut Context<Self>) {
        self.step = Step::Server;
        self.signin_error.clear();
        cx.notify();
    }

    /// Sign in with the password and the authenticator's code.
    pub fn sign_in_password(&mut self, server: &str, password: &str, code: &str, cx: &mut Context<Self>) {
        let (base, password, code) = (api::normalize_base(server), password.to_string(), code.to_string());
        self.busy(true, "", cx);
        Self::run(cx, move || api::password_login(&base, &password, &code), |s, r, cx| {
            // Codes are single-use in practice: a failed one is cleared (the view).
            if r.is_err() { s.failed_logins += 1; }
            s.finish_sign_in(r, cx)
        });
    }

    /// A pairing link from a signed-in device ("<server>/pair#<code>", the
    /// web's Settings, Connect a device), pasted in the server step: this
    /// computer is signed in to that server with it.
    pub fn sign_in_pair(&mut self, link: &str, cx: &mut Context<Self>) {
        let link = link.trim().to_string();
        if let Some((base, _)) = api::split_pair_link(&link) { self.signin_server = host_of(&base); }
        self.busy(true, "", cx);
        Self::run(cx, move || api::pair_claim(&link), |s, r, cx| s.finish_sign_in(r, cx));
    }

    /// The server being signed in to (its base URL).
    pub fn signin_base(&self) -> String { api::normalize_base(&self.signin_server) }

    /// The collaborator's way in, or back to the owner's.
    pub fn show_collab(&mut self, on: bool, cx: &mut Context<Self>) {
        if self.collab != on { self.collab = on; self.signin_error.clear(); cx.notify(); }
    }

    /// Sign in as an invited collaborator (POST /api/auth/collab: name and passcode).
    pub fn sign_in_collab(&mut self, name: &str, passcode: &str, cx: &mut Context<Self>) {
        let base = self.signin_base();
        let body = serde_json::json!({ "name": name.trim(), "passcode": passcode });
        self.busy(true, "", cx);
        Self::run(cx, move || {
            let v = api::open_call(&base, "POST", "/api/auth/collab", Some(&body)).map_err(|e| web_error(e, "Sign-in failed"))?;
            let tokens = api::Tokens::from_answer(&v).ok_or_else(|| "Sign-in failed".to_string())?;
            Ok(SignedIn { base, tokens, username: String::new(), who: collab_who(&v) })
        }, |s, r: Result<SignedIn, String>, cx| match r {
            Ok(si) => { s.busy(false, "", cx); s.start_session(si, cx); }
            Err(e) => { s.failed_logins += 1; s.busy(false, &e, cx) }
        });
    }

    /// First run: set the password (POST /api/auth/setup). The server signs
    /// this app in with it; the authenticator's secret is shown before the
    /// app opens (`enrol`, then `finish_enrol`).
    pub fn set_up_password(&mut self, password: &str, cx: &mut Context<Self>) {
        let base = self.signin_base();
        let body = serde_json::json!({ "method": "password", "password": password });
        self.busy(true, "", cx);
        Self::run(cx, move || {
            let v = api::open_call(&base, "POST", "/api/auth/setup", Some(&body)).map_err(|e| web_error(e, "Could not set that"))?;
            if v.get("ok").and_then(|o| o.as_bool()) == Some(false) { let e = st(&v, "error"); return Err(if e.is_empty() { "Could not set that".to_string() } else { e }); }
            let tokens = api::Tokens::from_answer(&v).ok_or_else(|| "Could not set that".to_string())?;
            Ok((SignedIn { base, tokens, username: String::new(), who: "owner".into() }, st(&v, "totpSecret"), st(&v, "uri")))
        }, |s, r: Result<(SignedIn, String, String), String>, cx| match r {
            Ok((si, secret, uri)) => { s.pending = Some(si); s.enrol = Some((secret, uri)); s.setup_required = false; s.busy(false, "", cx); }
            Err(e) => s.busy(false, &e, cx),
        });
    }

    /// "I have added it": into the app with the session the setup made.
    pub fn finish_enrol(&mut self, cx: &mut Context<Self>) {
        self.enrol = None;
        if let Some(si) = self.pending.take() { self.start_session(si, cx); }
        cx.notify();
    }

    /// Sign in with Google, GitHub or Telegram (the login step's buttons):
    /// through the server's own page when it signs apps in (app-login), else
    /// its OAuth flow.
    pub fn sign_in_oauth(&mut self, provider: &str, cx: &mut Context<Self>) {
        let base = api::normalize_base(&self.signin_server);
        if provider == "telegram" && !self.app_login {
            return self.busy(false, "This server can't sign this app in with Telegram yet: it needs a newer Crundi (one with app sign-in). Sign in with a password, Google or GitHub, or pair this app from the web.", cx);
        }
        if self.app_login || provider == "telegram" { return self.sign_in_browser(base, cx); }
        self.busy(true, "", cx);
        let cancel = self.new_cancel();
        let provider = provider.to_string();
        let label = match provider.as_str() { "google" => "Google", "github" => "GitHub", _ => "Telegram" }.to_string();
        Self::run(cx, move || api::oauth_start(&base, &provider).map(|v| (base, v)), move |s, r, cx| {
            let (base, v) = match r { Ok(x) => x, Err(e) => return s.busy(false, &web_error(e, "Could not start the sign-in"), cx) };
            let (url, poll_id, code) = (st(&v, "url"), st(&v, "pollId"), st(&v, "confirmCode"));
            if url.is_empty() || poll_id.is_empty() { return s.busy(false, "The server did not start the sign-in", cx); }
            if let Err(e) = open_url(&url) { return s.busy(false, &format!("Could not open the browser: {e}"), cx); }
            s.oauth_code = if code.is_empty() { "…".into() } else { code };
            s.oauth_label = label;
            s.oauth_url = url;
            s.signin_busy = false;
            cx.notify();
            Self::run(cx, move || {
                for _ in 0..300 {
                    if cancel.load(Ordering::Relaxed) { return Err(ApiError::Status(0, String::new())); }
                    std::thread::sleep(std::time::Duration::from_secs(2));
                    match api::oauth_poll(&base, &poll_id) {
                        Ok(v) => match st(&v, "status").as_str() {
                            "done" => return api::Tokens::from_answer(&v).map(|t| SignedIn { base: base.clone(), tokens: t, username: String::new(), who: String::new() }).ok_or(ApiError::Status(0, "The server sent no session".into())),
                            "failed" | "expired" => return Err(ApiError::Status(0, format!("Sign-in {}", st(&v, "status")))),
                            _ => {}
                        },
                        Err(ApiError::Net(_)) => {}
                        Err(e) => return Err(e),
                    }
                }
                Err(ApiError::Status(0, "Sign-in timed out".into()))
            }, Self::browser_done);
        });
    }

    /// Through the browser: the server's own web page, where the person signs
    /// in with any method it offers and allows this computer.
    fn sign_in_browser(&mut self, base: String, cx: &mut Context<Self>) {
        self.busy(true, "", cx);
        let cancel = self.new_cancel();
        Self::run(cx, move || api::app_login_start(&base).map(|v| (base, v)), move |s, r, cx| {
            let (base, v) = match r { Ok(x) => x, Err(e) => return s.busy(false, &web_error(e, "Could not start the sign-in"), cx) };
            let (url, poll_id, code) = (st(&v, "url"), st(&v, "pollId"), st(&v, "confirmCode"));
            if url.is_empty() || poll_id.is_empty() { return s.busy(false, "The server did not start the sign-in", cx); }
            if let Err(e) = open_url(&url) { return s.busy(false, &format!("Could not open the browser: {e}"), cx); }
            s.oauth_code = code;
            s.oauth_label.clear();
            s.oauth_url = url;
            s.signin_busy = false;
            cx.notify();
            Self::run(cx, move || {
                for _ in 0..300 {
                    if cancel.load(Ordering::Relaxed) { return Err(ApiError::Status(0, String::new())); }
                    std::thread::sleep(std::time::Duration::from_secs(2));
                    match api::app_login_poll(&base, &poll_id) {
                        Ok(v) => match st(&v, "status").as_str() {
                            "approved" => {
                                let tokens = v.pointer("/sessions/page").and_then(api::Tokens::from_answer).ok_or(ApiError::Status(0, "The server sent no session".into()))?;
                                return Ok(SignedIn { base: base.clone(), tokens, username: st(&v, "username"), who: String::new() });
                            }
                            "denied" => return Err(ApiError::Status(0, "The sign-in was denied in the browser.".into())),
                            "expired" => return Err(ApiError::Status(0, "The sign-in request expired. Try again.".into())),
                            _ => {}
                        },
                        Err(ApiError::Net(_)) => {}
                        Err(e) => return Err(e),
                    }
                }
                Err(ApiError::Status(0, "The sign-in request expired. Try again.".into()))
            }, Self::browser_done);
        });
    }

    /// Stop waiting for the browser (Cancel on the code step).
    pub fn cancel_browser(&mut self, cx: &mut Context<Self>) {
        if let Some(c) = self.oauth_cancel.take() { c.store(true, Ordering::Relaxed); }
        self.oauth_code.clear();
        self.oauth_url.clear();
        self.signin_busy = false;
        cx.notify();
    }

    fn new_cancel(&mut self) -> Arc<AtomicBool> {
        let c = Arc::new(AtomicBool::new(false));
        if let Some(old) = self.oauth_cancel.replace(c.clone()) { old.store(true, Ordering::Relaxed); }
        c
    }

    fn browser_done(&mut self, r: Result<SignedIn, ApiError>, cx: &mut Context<Self>) {
        self.oauth_code.clear();
        self.oauth_url.clear();
        self.oauth_cancel = None;
        match r {
            Err(ApiError::Status(0, m)) if m.is_empty() => self.busy(false, "", cx),
            r => self.finish_sign_in(r, cx),
        }
    }

    fn finish_sign_in(&mut self, r: Result<SignedIn, ApiError>, cx: &mut Context<Self>) {
        match r {
            Ok(si) => { self.busy(false, "", cx); self.start_session(si, cx); }
            Err(e) => self.busy(false, &web_error(e, "Sign-in failed"), cx),
        }
    }

    fn start_session(&mut self, si: SignedIn, cx: &mut Context<Self>) {
        // A way in that does not say who: the server is asked first.
        if si.who.is_empty() {
            let (base, access) = (si.base.clone(), si.tokens.access.clone());
            self.busy(true, "", cx);
            return Self::run(cx, move || api::who_of(&base, &access), move |s, who, cx| {
                s.busy(false, "", cx);
                // Still not known: someone of his own (nobody else's words are his).
                let who = if who.is_empty() { format!("unknown:{}", unique()) } else { who };
                s.start_session(SignedIn { who, ..si }, cx);
            });
        }
        let SignedIn { base, tokens, username, who } = si;
        let saved = store::load();
        let username = name_for(username, &saved, &base, &who);
        let keep = if who.starts_with("unknown:") { String::new() } else { who.clone() };
        store::update(|s| {
            if s.server != base { s.project.clear(); s.layouts.clear(); }
            s.server = base.clone();
            s.refresh_token = tokens.refresh.clone();
            s.username = username.clone();
            s.who = keep.clone();
        });
        self.who = who;
        self.needs_sign_in = false;
        let gate = TokenGate::default();
        let api = Api::new(&base, tokens, gate.writer(|t| store::update(|s| s.refresh_token = t.refresh.clone())));
        if let Some(old) = self.tokens_gate.replace(gate) { old.shut(); }
        // The live link's one channel to the UI thread (the hub takes what is
        // waiting once per frame).
        let (tx, rx) = futures::channel::mpsc::unbounded();
        let live = live::start(api.clone(), move |e| { let _ = tx.unbounded_send(e); });
        if let Some(old) = self.live.replace(live) { old.stop(); }
        self.api = Some(api);
        self.server = host_of(&base);
        self.username = username;
        self.want_project = saved.project;
        self.events = Some(rx);
        cx.emit(SessionEvent::SignedIn);
        cx.notify();
    }

    /// Sign out (why: "" for the person's own choice, which also tells the
    /// server). His own choice sends what is typed first and asks if some
    /// of it is still not kept (B12); a sign-in that ended by itself (a why)
    /// is not held up.
    pub fn sign_out(&mut self, why: &str, cx: &mut Context<Self>) {
        if self.api.is_none() { return; }
        if why.is_empty() && !std::mem::take(&mut self.leave_ok) {
            let me = cx.entity().downgrade();
            cx.defer(move |cx| before_leaving(cx, "Sign out without saving?", "Sign out", move |cx| {
                let _ = me.update(cx, |s, cx| { s.leave_ok = true; s.sign_out("", cx); });
            }));
            return;
        }
        let (api, live) = (self.api.take(), self.live.take());
        if let Some(g) = self.tokens_gate.take() { g.shut(); }
        if let Some(l) = live { l.stop(); }
        self.events = None;
        if let (Some(api), true) = (api, why.is_empty()) {
            std::thread::spawn(move || { let _ = api.post("/api/auth/logout", &serde_json::json!({})); });
        }
        store::update(|s| s.refresh_token.clear());
        self.who.clear();
        self.online = false;
        self.signin_error = why.to_string();
        self.step = Step::Login;
        self.needs_sign_in = true;
        self.collab = false;
        self.enrol = None;
        // What the server offers now (the web asks again on its login page:
        // a first-run server has a password by now).
        let base = self.signin_base();
        Self::run(cx, move || api::methods(&base), |s, r, cx| if let Ok(m) = r {
            let on = |k: &str| m.get(k).and_then(|v| v.as_bool()).unwrap_or(false);
            (s.offer_telegram, s.offer_password, s.offer_google, s.offer_github, s.setup_required) = (on("telegram"), on("password"), on("google"), on("github"), on("setupRequired"));
            cx.notify();
        });
        cx.emit(SessionEvent::SignedOut);
        cx.notify();
    }

    /// The live link is up or down (the connection badge).
    pub fn set_online(&mut self, on: bool, cx: &mut Context<Self>) {
        if self.online != on { self.online = on; cx.notify(); }
    }
}

// ─── Leaving: quitting and signing out wait for what is typed (B12) ───
//
// One place every way of quitting goes through (the tray's Quit, the
// window's × with no tray, an update that restarts the client) and the
// person's own sign-out: each area that holds words the server may not
// have yet adds a keeper; leaving sends through every keeper, waits until
// they settle or 2 s, and asks once if something is still not kept.
// A shutdown of the PC does not come here and does not wait.

/// How long leaving waits for the server.
pub const LEAVE_WAIT: std::time::Duration = std::time::Duration::from_secs(2);

/// An area's words that the server (or the disk) may not have yet.
#[derive(Clone)]
pub struct Keeper {
    /// Send what is not kept; call `done` once it is kept or cannot be.
    /// False: nothing to send (done is never called).
    pub send: std::rc::Rc<dyn Fn(&mut App, std::rc::Rc<dyn Fn(&mut App)>) -> bool>,
    /// What would be lost now, as the question's sentence ("Plan is not on
    /// the server yet."); None when nothing would be.
    pub left: std::rc::Rc<dyn Fn(&mut App) -> Option<String>>,
}

#[derive(Default)]
struct Leaving {
    keepers: Vec<Keeper>,
    /// A leave is under way (a second one while it waits or asks is dropped).
    busy: bool,
    /// This leave quits the client (else it signs out).
    quitting: bool,
    /// The person let go of what was left ("Quit" pressed): the areas'
    /// last sends on the way out stand down.
    let_go: bool,
    /// Shows the window to ask in (the tray's Quit with the window hidden
    /// or closed to the tray).
    opener: Option<std::rc::Rc<dyn Fn(&mut App)>>,
}
impl Global for Leaving {}

fn leaving(cx: &mut App) -> &mut Leaving {
    if !cx.has_global::<Leaving>() { cx.set_global(Leaving::default()); }
    cx.global_mut::<Leaving>()
}

/// An area's keeper (at start).
pub fn add_keeper(cx: &mut App, k: Keeper) { leaving(cx).keepers.push(k); }

/// The desktop's way to show the window (or open it again) when the
/// question needs it.
pub fn set_window_opener(cx: &mut App, f: impl Fn(&mut App) + 'static) { leaving(cx).opener = Some(std::rc::Rc::new(f)); }

/// The person chose to quit without what was left: the areas' own last
/// sends on the way out (on_app_quit) skip it.
pub fn let_go(cx: &App) -> bool { cx.try_global::<Leaving>().is_some_and(|l| l.let_go) }

/// The leave under way quits the client: what is kept of people who signed
/// out goes too, not only this person's.
pub fn quitting(cx: &App) -> bool { cx.try_global::<Leaving>().is_some_and(|l| l.quitting) }

/// What would be lost now, every keeper's sentence in turn (None: nothing).
pub fn left_words(cx: &mut App) -> Option<String> {
    let ks = leaving(cx).keepers.clone();
    let words: Vec<String> = ks.iter().filter_map(|k| (k.left)(cx)).collect();
    if words.is_empty() { None } else { Some(words.join(" ")) }
}

/// Before leaving: send, wait 2 s at most, then ask once ("<title>", what
/// is left, `ok` and Stay) if something is still not kept. `then` leaves;
/// with nothing left it runs at once.
pub fn before_leaving(cx: &mut App, title: &str, ok: &str, then: impl Fn(&mut App) + 'static) {
    if std::mem::replace(&mut leaving(cx).busy, true) { return; }
    leaving(cx).quitting = ok == "Quit";
    let then: std::rc::Rc<dyn Fn(&mut App)> = std::rc::Rc::new(then);
    let (title, ok) = (title.to_string(), ok.to_string());
    let asked = std::rc::Rc::new(std::cell::Cell::new(false));
    let ask: std::rc::Rc<dyn Fn(&mut App)> = std::rc::Rc::new({
        let asked = asked.clone();
        move |cx| {
            if asked.replace(true) { return; }
            leaving(cx).busy = false;
            let Some(words) = left_words(cx) else { then(cx); return };
            // (Hidden to the tray or closed to it: shown first, to be asked in.)
            if let Some(f) = leaving(cx).opener.clone() { f(cx); }
            let (then, title, ok) = (then.clone(), title.clone(), ok.clone());
            cx.defer(move |cx| {
                let Some(h) = crundi_widgets::win::here(cx) else { return };
                let _ = cx.update_window(h, |_, window, cx| {
                    crundi_widgets::ask_buttons(window, cx, &title, &words, &[&ok, "Stay"], 0, 1, move |i, _, cx| {
                        if i != 0 { return; }
                        let then = then.clone();
                        // (An answer runs after the dialog's own update.)
                        cx.defer(move |cx| then(cx));
                    });
                });
            });
        }
    });
    let ks = leaving(cx).keepers.clone();
    // (One for the loop itself, so an answer at once does not ask before
    // the other keepers have sent.)
    let left = std::rc::Rc::new(std::cell::Cell::new(1usize));
    let one_less: std::rc::Rc<dyn Fn(&mut App)> = std::rc::Rc::new({
        let (left, ask) = (left.clone(), ask.clone());
        move |cx| { left.set(left.get().saturating_sub(1)); if left.get() == 0 { ask(cx); } }
    });
    for k in &ks {
        left.set(left.get() + 1);
        let once = std::rc::Rc::new(std::cell::Cell::new(false));
        let o = one_less.clone();
        let done: std::rc::Rc<dyn Fn(&mut App)> = std::rc::Rc::new(move |cx| if !once.replace(true) { o(cx) });
        if !(k.send)(cx, done) { left.set(left.get() - 1); }
    }
    one_less(cx);
    if asked.get() { return; }
    cx.spawn(async move |cx: &mut AsyncApp| {
        cx.background_executor().timer(LEAVE_WAIT).await;
        let _ = cx.update(|cx| ask(cx));
    }).detach();
}

/// Quit the client, every way of quitting: what is typed goes first (B12).
pub fn quit(cx: &mut App) { quit_then(cx, |cx| cx.quit()); }

/// `quit` with its last step given (the tests' instead of cx.quit()).
pub fn quit_then(cx: &mut App, then: impl Fn(&mut App) + 'static) {
    before_leaving(cx, "Quit without saving?", "Quit", move |cx| { leaving(cx).let_go = true; then(cx) });
}

/// Who a collaborator's sign-in is: the server's own name for him (the
/// answer's collaborator.name; "" without: the server is asked).
fn collab_who(v: &Value) -> String {
    v.pointer("/collaborator/name").and_then(|n| n.as_str()).filter(|n| !n.is_empty()).map(|n| format!("collab:{n}")).unwrap_or_default()
}

/// The name to show: the saved one only for the same person on the same
/// server (another person, or one not known, is not given it).
fn name_for(username: String, saved: &store::Saved, base: &str, who: &str) -> String {
    if username.is_empty() && saved.server == base && saved.who == who && !who.starts_with("unknown:") { saved.username.clone() } else { username }
}

/// Different every call in this run (an unknown person's own key).
fn unique() -> String {
    static N: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    format!("{t:x}.{}", N.fetch_add(1, Ordering::Relaxed))
}

impl Session {
    /// The key of the person signed in, for what is kept for him (Notes'
    /// lines, Files' texts, the mind map's ideas): the server and who he is.
    /// "" signed out.
    pub fn person(&self) -> String {
        match &self.api { Some(a) if !self.who.is_empty() => format!("{}\n{}", a.base(), self.who), _ => String::new() }
    }
}

pub fn host_of(base: &str) -> String { base.split("://").nth(1).unwrap_or(base).to_string() }

/// Open the browser at a page; tests (no desktop browser) get the address
/// in CRUNDI_OPEN_URL_FILE instead.
pub fn open_url(url: &str) -> Result<(), String> {
    match std::env::var_os("CRUNDI_OPEN_URL_FILE") {
        Some(f) => std::fs::write(f, url).map_err(|e| e.to_string()),
        None => open::that(url).map_err(|e| e.to_string()),
    }
}

/// The pages before the app: a call that got no answer in time, or none at
/// all (crundi-signin.js send). The raw text went to the log (reach::net).
fn net_words(raw: &str) -> String {
    let r = raw.to_ascii_lowercase();
    if r.contains("timed out") || r.contains("timeout") { "The server did not answer. Try again.".into() } else { crundi_core::reach::SIGN_IN.into() }
}

/// A call out this long says so (crundi-signin.js SLOW).
const SLOW: std::time::Duration = std::time::Duration::from_secs(6);

/// One sign-in's say over the stored tokens: open until it ends. The
/// check and the write are one step under its lock, so a renewal that is
/// writing finishes before a sign-out goes on, and none starts after.
#[derive(Clone)]
struct TokenGate(Arc<std::sync::Mutex<bool>>);
impl Default for TokenGate { fn default() -> Self { TokenGate(Arc::new(std::sync::Mutex::new(true))) } }
impl TokenGate {
    fn writer(&self, write: impl Fn(&api::Tokens) + Send + Sync + 'static) -> impl Fn(&api::Tokens) + Send + Sync + 'static {
        let g = self.0.clone();
        move |t| { let open = g.lock().unwrap_or_else(|p| p.into_inner()); if *open { write(t); } }
    }
    fn shut(&self) { *self.0.lock().unwrap_or_else(|p| p.into_inner()) = false; }
}

/// A sign-in call's failure in the web's words.
fn web_error(e: ApiError, fallback: &str) -> String {
    match e {
        ApiError::Net(raw) => net_words(&raw),
        ApiError::Status(_, m) if !m.is_empty() => m,
        _ => fallback.to_string(),
    }
}

fn st(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }

#[cfg(test)]
mod tests {
    use super::{add_keeper, api, collab_who, let_go, name_for, net_words, quit_then, store, Api, Keeper, Session, TokenGate, LEAVE_WAIT};

    #[test]
    fn no_answer_and_no_server_in_the_web_words() {
        assert_eq!(net_words("io: Connection refused (os error 111)"), "Could not reach the server. Check the connection and try again.");
        assert_eq!(net_words("timeout: global"), "The server did not answer. Try again.");
    }
    use gpui::{App, AppContext as _, TestAppContext};
    use serde_json::Value;
    use std::{cell::Cell, rc::Rc};

    #[test]
    fn who_signed_in() {
        assert_eq!(collab_who(&serde_json::json!({ "collaborator": { "name": "Ann" } })), "collab:Ann");
        assert_eq!(collab_who(&serde_json::json!({ "ok": true })), "");
        let saved = store::Saved { server: "https://a".into(), username: "farhan".into(), who: "owner".into(), ..Default::default() };
        assert_eq!(name_for(String::new(), &saved, "https://a", "owner"), "farhan");
        assert_eq!(name_for(String::new(), &saved, "https://a", "collab:Ann"), "", "another person");
        assert_eq!(name_for(String::new(), &saved, "https://b", "owner"), "", "another server");
        assert_eq!(name_for("sam".into(), &saved, "https://a", "owner"), "sam");
        let old = store::Saved { who: String::new(), ..saved.clone() };
        assert_eq!(name_for(String::new(), &old, "https://a", "unknown:1"), "");
    }

    struct Fake { sent: Rc<Cell<u32>>, answer: Rc<Cell<bool>>, left: Rc<Cell<bool>> }

    /// A keeper that holds one sentence while `left`; answers its send at
    /// once when `answer`, else never.
    fn fake(cx: &mut App) -> Fake {
        let f = Fake { sent: Rc::default(), answer: Rc::default(), left: Rc::default() };
        let (sent, answer, left, left2) = (f.sent.clone(), f.answer.clone(), f.left.clone(), f.left.clone());
        add_keeper(cx, Keeper {
            send: Rc::new(move |cx, done| {
                if !left.get() { return false; }
                sent.set(sent.get() + 1);
                if answer.get() { left.set(false); done(cx); }
                true
            }),
            left: Rc::new(move |_| left2.get().then(|| "Plan is not on the server yet.".to_string())),
        });
        f
    }

    fn open(cx: &mut TestAppContext) -> Fake {
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crundi_widgets::init(cx); });
        cx.add_empty_window();
        cx.update(fake)
    }

    fn dialog(cx: &mut TestAppContext) -> Value { cx.update(|cx| crundi_widgets::ask_props(cx)) }

    fn press(cx: &mut TestAppContext, label: &str) {
        let label = label.to_string();
        cx.update(|cx| { let h = cx.windows()[0]; let _ = cx.update_window(h, |_, w, cx| assert!(crundi_widgets::ask_pick(&label, w, cx))); });
        cx.run_until_parked();
    }

    /// B12: nothing left: at once; sent and kept: at once; never answered:
    /// asked after 2 s, once; Stay stays, Quit goes and lets go.
    #[gpui::test]
    fn leaving_sends_waits_and_asks_once(cx: &mut TestAppContext) {
        let f = open(cx);
        assert!(!cx.update(|cx| let_go(cx)));
        let went = Rc::new(Cell::new(0));
        let go = |cx: &mut TestAppContext| { let w = went.clone(); cx.update(|cx| quit_then(cx, move |_| w.set(w.get() + 1))); cx.run_until_parked(); };
        go(cx);
        assert_eq!((went.get(), f.sent.get()), (1, 0), "nothing to keep");
        f.left.set(true); f.answer.set(true);
        go(cx);
        assert_eq!((went.get(), f.sent.get()), (2, 1), "sent, then gone");
        f.left.set(true); f.answer.set(false);
        go(cx);
        assert!(dialog(cx).is_null(), "it waits first");
        go(cx);
        assert_eq!(f.sent.get(), 2, "a second quit while it waits is the same one");
        cx.executor().advance_clock(LEAVE_WAIT);
        cx.run_until_parked();
        let d = dialog(cx);
        assert_eq!((d["title"].as_str(), d["message"].as_str()), (Some("Quit without saving?"), Some("Plan is not on the server yet.")), "{d}");
        assert_eq!(d["buttons"], serde_json::json!(["Quit", "Stay"]));
        assert_eq!(d["cancel"], "Stay");
        press(cx, "Stay");
        assert_eq!(went.get(), 2);
        go(cx);
        cx.executor().advance_clock(LEAVE_WAIT);
        cx.run_until_parked();
        press(cx, "Quit");
        assert_eq!(went.get(), 3);
        assert!(cx.update(|cx| let_go(cx)), "the areas' last sends stand down");
    }

    /// 1b: his own sign-out waits and asks; a sign-in that ended does not.
    #[gpui::test]
    fn his_own_sign_out_asks_first(cx: &mut TestAppContext) {
        let dir = std::env::temp_dir().join(format!("crundi-session-test-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        let _one = crate::local::CONFIG_DIR.lock().unwrap_or_else(|e| e.into_inner());
        unsafe { std::env::set_var("CRUNDI_CONFIG_DIR", &dir) };
        let f = open(cx);
        // (No server: the logout call and the methods fail quietly off the UI thread.)
        let api = || Api::new("http://127.0.0.1:9", api::Tokens { access: "a".into(), refresh: "r".into(), expires_at: std::time::Instant::now() + std::time::Duration::from_secs(999) }, |_| {});
        let s = cx.update(|cx| cx.new(|_| Session { api: Some(api()), who: "owner".into(), hold: true, ..Default::default() }));
        f.left.set(true);
        cx.update(|cx| s.update(cx, |s, cx| s.sign_out("", cx)));
        cx.run_until_parked();
        cx.executor().advance_clock(LEAVE_WAIT);
        cx.run_until_parked();
        assert!(cx.update(|cx| s.read(cx).signed_in()), "still in while it asks");
        let d = dialog(cx);
        assert_eq!((d["title"].as_str(), d["buttons"].clone()), (Some("Sign out without saving?"), serde_json::json!(["Sign out", "Stay"])), "{d}");
        press(cx, "Stay");
        assert!(cx.update(|cx| s.read(cx).signed_in()));
        cx.update(|cx| s.update(cx, |s, cx| s.sign_out("", cx)));
        cx.run_until_parked();
        cx.executor().advance_clock(LEAVE_WAIT);
        cx.run_until_parked();
        press(cx, "Sign out");
        assert!(!cx.update(|cx| s.read(cx).signed_in()));
        assert_eq!(cx.update(|cx| s.read(cx).person()), "");
        // A sign-in that ended by itself goes at once.
        cx.update(|cx| s.update(cx, |s, _| { s.api = Some(api()); s.who = "owner".into(); }));
        cx.update(|cx| s.update(cx, |s, cx| s.sign_out("Your sign-in ended. Sign in again.", cx)));
        assert!(!cx.update(|cx| s.read(cx).signed_in()));
        assert!(dialog(cx).is_null());
    }

    /// A signed-out Api stores no tokens: a renewal that comes after the
    /// sign-out (the logout call's own, a request still out) cannot write
    /// its refresh token over the stored one, the next person's maybe.
    #[gpui::test]
    fn a_signed_out_api_stores_no_tokens(cx: &mut TestAppContext) {
        use std::sync::{Arc, Mutex};
        let tok = |r: &str| api::Tokens { access: "a".into(), refresh: r.into(), expires_at: std::time::Instant::now() };
        let stored: Arc<Mutex<Vec<String>>> = Arc::default();
        let gate = TokenGate::default();
        let w = { let st = stored.clone(); gate.writer(move |t| st.lock().unwrap().push(t.refresh.clone())) };
        w(&tok("r1"));
        let s = cx.update(|cx| cx.new(|_| Session { api: Some(Api::new("http://127.0.0.1:9", tok("r0"), |_| {})), who: "owner".into(), tokens_gate: Some(gate.clone()), hold: true, ..Default::default() }));
        cx.update(|cx| s.update(cx, |s, cx| s.sign_out("Your sign-in ended. Sign in again.", cx)));
        assert!(!cx.update(|cx| s.read(cx).signed_in()));
        w(&tok("r2"));
        assert_eq!(*stored.lock().unwrap(), vec!["r1".to_string()], "after the sign-out the old sign-in writes nothing");
        let next = TokenGate::default();
        let w2 = { let st = stored.clone(); next.writer(move |t| st.lock().unwrap().push(t.refresh.clone())) };
        w2(&tok("n1"));
        assert_eq!(stored.lock().unwrap().last().map(String::as_str), Some("n1"), "the next sign-in's own renewals are stored");
    }
}
