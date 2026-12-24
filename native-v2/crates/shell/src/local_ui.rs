//! Local mode's screens in the window (app/index.html): the status screen
//! (#status-screen: Mini, the name, the status dot and words, the server's
//! log, Start / Stop / Restart) while the local server is not up and signed
//! in to, and the first-run setup wizard (#setup-screen: seven steps, Back,
//! Skip on the optional tunnel step, Next / "Save & Start", "Restore from a
//! backup" instead). One cached view, shown by the sign-in view.

use crate::local::{self, Local, Setup};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

pub const SETUP_TOTAL: usize = 7;
/// The optional Cloudflare tunnel step (Skip).
pub const SETUP_SKIPPABLE: usize = 4;

pub struct LocalScreen {
    local: Entity<Local>,
    pub step: usize,
    token: Entity<w::InputState>,
    username: Entity<w::InputState>,
    projects: Entity<w::InputState>,
    tunnel_token: Entity<w::InputState>,
    tunnel_url: Entity<w::InputState>,
    single: bool,
    /// Telegram skipped on step 1: its two steps (username, Telegram login)
    /// are passed over and nothing of it is required; the server then asks
    /// for another sign-in on its first page.
    no_telegram: bool,
    auto_update: bool,
    auto_launch: bool,
    /// Step 6's DisconnectRDP task: None until asked, Some(None) nothing to
    /// set up here, Some(Some(made)); the setup running; why it failed.
    rdp: Option<Option<bool>>,
    rdp_busy: bool,
    rdp_error: Option<String>,
    /// The step whose first box takes the keys on the next frame.
    focus_step: Option<usize>,
    /// The server's log (`.ds-pre`).
    log: Entity<w::LogView>,
    _subs: Vec<Subscription>,
}

/// The status screen's log: the last lines the server wrote.
const LOG_LINES: usize = 200;

fn log_text(l: &Local) -> String {
    let n = l.logs.len().saturating_sub(LOG_LINES);
    l.logs[n..].join("\n")
}

impl LocalScreen {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let local = local::local(cx);
        let inp = |ph: &'static str, window: &mut Window, cx: &mut Context<Self>| cx.new(|cx| w::InputState::new(window, cx).placeholder(ph));
        let projects_ph = if cfg!(windows) { "C:\\Projects" } else { "/home/you/projects" };
        let first = log_text(local.read(cx));
        let log = cx.new(|cx| w::LogView::output("Server log", cx).with(&first));
        LocalScreen {
            token: inp("123456:ABC-DEF...", window, cx),
            username: inp("your_username", window, cx),
            projects: inp(projects_ph, window, cx),
            tunnel_token: inp("eyJhIjoi...", window, cx),
            tunnel_url: inp("https://crundi.yourdomain.com", window, cx),
            step: 1, single: true, no_telegram: false, auto_update: true, auto_launch: true, focus_step: Some(1),
            rdp: None, rdp_busy: false, rdp_error: None,
            _subs: vec![cx.observe(&local, |s: &mut Self, local, cx| {
                let t = log_text(local.read(cx));
                s.log.update(cx, |v, cx| v.set(&t, cx));
                cx.notify();
            })],
            log, local,
        }
    }

    fn val(e: &Entity<w::InputState>, cx: &App) -> String { e.read(cx).value().trim().to_string() }

    /// showSetupStep.
    pub fn show_step(&mut self, n: usize, cx: &mut Context<Self>) {
        self.step = n.clamp(1, SETUP_TOTAL);
        self.focus_step = Some(self.step);
        if self.step == 6 && self.rdp.is_none() { self.load_rdp(cx); }
        cx.notify();
    }

    /// Step 6 asks whether the DisconnectRDP task is made (loadRdpInto).
    fn load_rdp(&mut self, cx: &mut Context<Self>) {
        let Some(h) = local::hooks(cx) else { return };
        let me = cx.entity().downgrade();
        crate::run(cx, move || (h.rdp_status)(), move |st, cx| if let Some(me) = me.upgrade() { me.update(cx, |s, cx| { s.rdp = Some(st); cx.notify(); }) });
    }

    /// "Set up now (requires admin)": the task made through Windows' admin
    /// prompt, then asked again; a failure says why and the button comes back.
    pub fn rdp_setup(&mut self, cx: &mut Context<Self>) {
        let Some(h) = local::hooks(cx) else { return };
        if self.rdp_busy { return; }
        self.rdp_busy = true;
        self.rdp_error = None;
        cx.notify();
        let me = cx.entity().downgrade();
        crate::run(cx, move || ((h.rdp_setup)(), (h.rdp_status)()), move |(r, st), cx| if let Some(me) = me.upgrade() {
            me.update(cx, |s, cx| { s.rdp_busy = false; s.rdp = Some(st); s.rdp_error = r.err(); cx.notify(); })
        });
    }

    /// validateSetupStep: the alert's words, or None.
    fn invalid(&self, n: usize, cx: &App) -> Option<&'static str> {
        if n == 1 && !self.no_telegram && Self::val(&self.token, cx).is_empty() { return Some("Paste your Telegram bot token to continue, or press Skip Telegram."); }
        if n == 2 && !self.no_telegram && Self::val(&self.username, cx).is_empty() { return Some("Enter your Telegram username to continue."); }
        if n == 3 && self.single && Self::val(&self.projects, cx).is_empty() { return Some("Choose your projects directory (or switch to Multiple folders)."); }
        None
    }

    /// window.alert: closed, the keys go back to the step's box (the browser
    /// gives the focus back to what had it).
    fn alert(msg: &'static str, window: &mut Window, cx: &mut Context<Self>) {
        let me = cx.entity().downgrade();
        // OK alone, as window.alert (a message box with its one button: Enter and Esc both close it).
        w::ask_buttons(window, cx, "", msg, &["OK"], 0, 0, move |_, _, cx| {
            let _ = me.update(cx, |s, cx| { s.focus_step = Some(s.step); cx.notify(); });
        });
    }

    /// setupNext.
    pub fn next(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        // The alert has the keys: a step box's focus still waiting for the
        // next render (Next pressed right after the step showed) must not take
        // them from it; the alert gives them back to the box when it closes.
        if let Some(m) = self.invalid(self.step, cx) { self.focus_step = None; Self::alert(m, window, cx); return; }
        if self.step == SETUP_TOTAL { return self.save(false, window, cx); }
        self.show_step(self.after(self.step), cx);
    }

    /// The step after [n]: the Telegram steps (2, 5) are passed over when it was skipped.
    fn after(&self, n: usize) -> usize {
        let mut m = n + 1;
        while self.no_telegram && (m == 2 || m == 5) { m += 1; }
        m
    }

    /// The step before [n], the same way.
    fn before(&self, n: usize) -> usize {
        let mut m = n.saturating_sub(1).max(1);
        while self.no_telegram && (m == 2 || m == 5) && m > 1 { m -= 1; }
        m
    }

    /// Skip Telegram (step 1): set up without it; the bot can be added later in Settings.
    pub fn skip_telegram(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.no_telegram = true;
        self.token.update(cx, |i, cx| i.set_value("", window, cx));
        self.username.update(cx, |i, cx| i.set_value("", window, cx));
        self.show_step(self.after(1), cx);
    }

    /// setupPrev. Back to step 1 brings Telegram back as a choice.
    pub fn back(&mut self, cx: &mut Context<Self>) {
        if self.step > 1 {
            let to = self.before(self.step);
            if to == 1 { self.no_telegram = false; }
            self.show_step(to, cx);
        }
    }

    /// setupSkip: the tunnel dropped, on to the next step.
    pub fn skip(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.tunnel_token.update(cx, |i, cx| i.set_value("", window, cx));
        self.tunnel_url.update(cx, |i, cx| i.set_value("", window, cx));
        self.show_step(self.after(self.step), cx);
    }

    /// A click into the step's box.
    pub fn focus_box(&mut self, cx: &mut Context<Self>) { self.focus_step = Some(self.step); cx.notify(); }

    pub fn set_single(&mut self, single: bool, cx: &mut Context<Self>) { self.single = single; cx.notify(); }
    pub fn set_checks(&mut self, update: Option<bool>, launch: Option<bool>, cx: &mut Context<Self>) {
        if let Some(u) = update { self.auto_update = u; }
        if let Some(l) = launch { self.auto_launch = l; }
        cx.notify();
    }

    /// Browse (setup:browse).
    pub fn browse(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(h) = local::hooks(cx) else { return };
        if let Some(p) = (h.browse)() { self.projects.update(cx, |i, cx| i.set_value(p, window, cx)); }
    }

    /// saveSetup (or the restore link's save).
    pub fn save(&mut self, restore: bool, window: &mut Window, cx: &mut Context<Self>) {
        let setup = if restore { Setup { restore: true, auto_update: true, auto_launch: true, ..Default::default() } } else {
            let s = Setup {
                bot_token: Self::val(&self.token, cx),
                username: Self::val(&self.username, cx).trim_start_matches('@').to_string(),
                projects_dir: if self.single { Self::val(&self.projects, cx) } else { String::new() },
                tunnel_token: Self::val(&self.tunnel_token, cx),
                tunnel_url: Self::val(&self.tunnel_url, cx),
                auto_update: self.auto_update, auto_launch: self.auto_launch, restore: false,
            };
            if !self.no_telegram && (s.bot_token.is_empty() || s.username.is_empty()) { Self::alert("Bot token and username are required, or go back and press Skip Telegram.", window, cx); return; }
            if self.single && s.projects_dir.is_empty() { Self::alert("Projects directory is required for single folder mode.", window, cx); return; }
            s
        };
        local::update(cx, |l| l.wizard = false);
        if let Some(h) = local::hooks(cx) { (h.save_setup)(setup); }
    }

    /// The driver's look at the wizard.
    pub fn props(&self, cx: &App) -> serde_json::Value {
        serde_json::json!({ "step": self.step, "single": self.single, "autoUpdate": self.auto_update, "autoLaunch": self.auto_launch,
            "token": Self::val(&self.token, cx), "username": Self::val(&self.username, cx), "projects": Self::val(&self.projects, cx),
            "tunnelToken": Self::val(&self.tunnel_token, cx), "tunnelUrl": Self::val(&self.tunnel_url, cx),
            // Step 6: "checking", "elsewhere" (not Windows), "missing", "made"; the setup running; why it failed.
            "rdp": match self.rdp { None => "checking", Some(None) => "elsewhere", Some(Some(false)) => "missing", Some(Some(true)) => "made" },
            "rdpBusy": self.rdp_busy, "rdpError": self.rdp_error })
    }

    fn first_input(&self, n: usize) -> Option<Entity<w::InputState>> {
        match n { 1 => Some(self.token.clone()), 2 => Some(self.username.clone()), 3 if self.single => Some(self.projects.clone()), 4 => Some(self.tunnel_token.clone()), _ => None }
    }
}

/// A numbered how-to (the wizard's .setup-howto): 13/1.5 `t2`, the numbers `t3`.
fn howto(items: &[&str]) -> Div {
    div().flex().flex_col().gap(T::S_2).children(items.iter().enumerate().map(|(i, t)| {
        div().flex().gap(T::S_2).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t2())
            .child(div().flex_none().w(T::S_4).text_color(T::t3()).child(format!("{}.", i + 1)))
            .child(div().flex_1().min_w_0().child(t.to_string()))
    }))
}
/// A box's name (`ds-label`, 12/400 `t2`), 8 over it.
fn labelled(t: &str, e: impl IntoElement) -> Div { div().flex().flex_col().gap(T::S_2).min_w_0().child(w::field_label(t.to_string())).child(e) }
/// A line under a box or a step (`ds-help`): 12/1.5 `t3`.
fn hint(t: &str) -> Div { div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(t.to_string()) }
/// A warning (DS › Notice, warn).
fn warn(key: &'static str, t: &str) -> w::Notice { w::notice(key, w::Tone::Warn, t.to_string()) }

impl Render for LocalScreen {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("local-screen");
        if let Some(n) = self.focus_step.take() {
            if let Some(i) = self.first_input(n) { i.update(cx, |i, cx| i.focus(window, cx)); }
        }
        let l = self.local.read(cx).clone();
        // The pages before the app (around.css): the mark over one column
        // of 360, in the middle; a long step scrolls.
        let page = |mark: AnyElement, col: AnyElement| div().id("local-page").size_full().overflow_y_scroll().bg(T::bg0())
            .child(div().flex().flex_col().min_h_full().w_full().items_center().justify_center().gap(T::S_6).px(T::S_4).py(T::S_6)
                .child(mark).child(col));
        let col = || div().flex().flex_col().gap(T::S_3).w(crate::signin::AR_COL).max_w_full().min_w_0();
        if l.wizard { return page(w::sign_in_mark().into_any_element(), self.wizard(col(), cx).into_any_element()).into_any_element(); }

        // The status screen (#status-screen): the mark, moving while the
        // server starts; what it is doing; its log; Start, Restart, Stop.
        let st = l.status.as_str();
        let color = match st { "starting" => T::warn(), "running" => T::ok(), "error" => T::bad(), _ => T::t3() };
        let hooks = local::hooks(cx);
        let act = move |f: fn(local::Hooks) -> fn()| move |_: &ClickEvent, _: &mut Window, _: &mut App| if let Some(h) = hooks { f(h)() };
        let wide = crate::signin::wide;
        let body = col()
            .child(crate::signin::ar_title("This PC's server"))
            .child(div().id("local-status").flex().items_center().gap(T::S_2).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t2())
                .child(w::dot(color)).child(local::status_label(st)))
            .child(div().id("local-log").w_full().child(w::output_box(&self.log)))
            // (Electron's line under the log: where crundi.log is.)
            .child({
                let line = format!("Log file: {}", crate::lifecycle::log_path().display());
                div().id("local-logfile").relative().w_full().min_w_0().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).text_center()
                    .child(line.clone()).child(w::find::mark(line))
            })
            .child(w::disabled(wide(w::primary("local-start", "Start")), !(st == "stopped" || st == "error")).on_click(act(|h| h.start)))
            .child(w::disabled(wide(w::button("local-restart", "Restart")), st == "stopped").on_click(act(|h| h.restart)))
            .child(w::disabled(wide(w::ghost("local-stop", "Stop")), !(st == "running" || st == "starting")).on_click(act(|h| h.stop)));
        page(w::boot_mark_live(st == "starting", cx), body.into_any_element()).into_any_element()
    }
}

impl LocalScreen {
    /// The setup wizard (#setup-screen) in the column: where it is (the
    /// steps as What's new's dots: done `t3`, this one 20 wide `t1`), the
    /// restore line, the step, and its buttons: Next (or Save & Start) the
    /// one primary, as wide as the column; Skip, Skip Telegram and Back under it.
    fn wizard(&mut self, col: Div, cx: &mut Context<Self>) -> Stateful<Div> {
        let n = self.step;
        let dots = div().id("setup-dots").flex().items_center().gap(T::WN_DOT_GAP).children((1..=SETUP_TOTAL).map(|i| {
            div().h(T::WN_DOT).w(if i == n { T::WN_DOT_ON } else { T::WN_DOT }).rounded(T::WN_DOT / 2.)
                .bg(if i == n { T::t1() } else if i < n { T::t3() } else { T::bg3() })
        }));
        let restore = div().flex().flex_wrap().gap_x(T::S_1).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3())
            .child("Moving from another Crundi?")
            .child(w::link_sized("setup-restore", "Restore from a backup", T::TX_META).on_click(cx.listener(|this, _, window, cx| this.save(true, window, cx))))
            // The rest wraps inside the column (as wide as its words, else the column).
            .child(div().min_w_0().flex_shrink(1.).child("instead \u{2014} it brings back the settings, sign-in, projects and everything else."));
        let num = |t: &str| div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(t.to_string());
        let h2 = |t: &str| crate::signin::ar_title(t);
        let fld = |e: &Entity<w::InputState>| w::field(e).w_full();
        let body = match n {
            1 => div().child(num("Step 1 of 7")).child(h2("Create your Telegram bot")).child(howto(&[
                    "Open Telegram and search for @BotFather (the account with the blue checkmark).",
                    "Open the chat, press Start, then send /newbot.",
                    "Choose a name, then a username that ends in bot.",
                    "BotFather replies with a line \"Use this token to access the HTTP API:\" \u{2014} copy that token and paste it below."]))
                .child(labelled("Telegram bot token", fld(&self.token).font_family(T::MONO_DS)))
                .child(hint("Telegram is optional: press Skip Telegram to set up without it. You sign in with another method the first time Crundi opens, and you can add the bot later in Settings.")),
            2 => div().child(num("Step 2 of 7")).child(h2("Your Telegram username")).child(howto(&[
                    "In Telegram, open Settings (desktop: \u{2630} menu \u{2192} Settings; phone: Settings tab, bottom-right).",
                    "Tap Edit profile \u{2192} Username and set one if you don't have it yet.",
                    "Type it below without the leading @. Only this user may control the bot."]))
                .child(labelled("Your Telegram username", fld(&self.username))),
            3 => {
                let single = self.single;
                let radio = |id: &'static str, t: &'static str, on: bool, v: bool| div().id(id).flex().items_center().gap(T::S_2).cursor_pointer()
                    .child(w::choice_mark(false, on, false)).child(div().text_size(T::TX).text_color(T::t1()).child(t))
                    .on_click(cx.listener(move |this, _, _, cx| this.set_single(v, cx)));
                div().child(num("Step 3 of 7")).child(h2("Where are your projects?")).child(howto(&[
                        "Single folder: point Crundi at one parent folder \u{2014} every subfolder becomes a project.",
                        "Multiple folders: add projects individually (with full paths) later from the web UI.",
                        "For single folder, press Browse and pick the folder that holds your code."]))
                    .child(labelled("Project mode", div().flex().gap(T::S_4).child(radio("setup-mode-single", "Single folder", single, true)).child(radio("setup-mode-multi", "Multiple folders", !single, false))))
                    .when(single, |d| d.child(labelled("Projects directory", div().flex().gap(T::S_2)
                        .child(div().flex_1().min_w_0().child(fld(&self.projects).font_family(T::MONO_DS)))
                        .child(Styled::h(w::button("setup-browse", "Browse"), T::H_FIELD).on_click(cx.listener(|this, _, window, cx| this.browse(window, cx)))))))
                    .when(!single, |d| d.child(hint("Projects will be added individually with their full paths from the web UI.")))
            }
            4 => div().child(num("Step 4 of 7 \u{b7} optional")).child(h2("Remote access (optional)")).child(howto(&[
                    "Skip this to use a free random quick tunnel \u{2014} Crundi generates a URL each start.",
                    "For a fixed custom domain: open Cloudflare Zero Trust \u{2192} Networks \u{2192} Tunnels \u{2192} Create a tunnel \u{2192} Cloudflared.",
                    "Name it. On the \"Install and run a connector\" screen, only copy the token from the install command (the long eyJ... string) and paste it below.",
                    "Add a Public Hostname (for example crundi.yourdomain.com) with Service type HTTP and URL 127.0.0.1:8888, and enter that full address below. Write 127.0.0.1, not localhost: on Windows localhost can mean the IPv6 address, which Crundi does not listen on, and the page shows \"Bad gateway\" (502)."]))
                .child(warn("setup-warn-connector", "Don't install Cloudflare's connector. Cloudflare's page tells you to download/run cloudflared (or a .msi/service) to \"install the connector\" \u{2014} skip that entirely. Crundi already bundles and runs cloudflared itself; installing it again creates a second connector that fights ours and breaks the tunnel. You only need the token and the public hostname URL from that screen."))
                .child(labelled("Cloudflare tunnel token", fld(&self.tunnel_token).font_family(T::MONO_DS)))
                .child(labelled("Tunnel public URL", fld(&self.tunnel_url).font_family(T::MONO_DS)))
                .child(hint("Leave empty (or press Skip) to use a random quick tunnel.")),
            5 => div().child(num("Step 5 of 7")).child(h2("Enable Telegram login"))
                .child(div().child(hint("The web UI logs in with the \"Log in with Telegram\" button. Telegram only shows it on a domain you've registered for your bot.")))
                .child(howto(&[
                    "Press Save & Start below. When Crundi is running it shows your public URL (your custom domain, or the random quick-tunnel URL in the logs).",
                    "Open @BotFather \u{2192} send /setdomain (or /mybots \u{2192} your bot \u{2192} Bot Settings \u{2192} Domain).",
                    "Select your bot and send that full URL (e.g. https://crundi.yourdomain.com) as the domain."]))
                .child(warn("setup-warn-domain", "Use only the bare domain/URL \u{2014} nothing else. Don't add a path, port, or trailing text, and don't enter http://localhost; Telegram rejects those and the login button won't appear. If you use a random quick tunnel, the URL changes every launch, so you'd have to re-run /setdomain each time \u{2014} a fixed custom domain (previous step) is strongly recommended for login.")),
            6 => {
                // (rdpPanelHtml: what it is, its status, and the button while it is not made.)
                const WHAT: &str = "What this is: so Crundi can take screenshots and control the desktop even while the screen is locked, it uses a Windows scheduled task called DisconnectRDP (the tscon trick). It mainly matters when you connect to this PC over Remote Desktop. Creating the task needs administrator rights once.";
                const ELSEWHERE: &str = "Locked-screen capture uses a Windows-only trick (the DisconnectRDP scheduled task). This machine isn't Windows, so there's nothing to set up here.";
                let d = div().child(num("Step 6 of 7 \u{b7} optional")).child(h2("Locked-screen capture"));
                match self.rdp {
                    None if !cfg!(windows) => d.child(hint(ELSEWHERE)),
                    None => d.child(hint(WHAT)).child(hint("Checking\u{2026}")),
                    Some(None) => d.child(hint(ELSEWHERE)),
                    Some(Some(true)) => d.child(hint(WHAT)).child(w::notice("setup-rdp-ok", w::Tone::Done, "Configured: the DisconnectRDP task is set up. Nothing to do here.")),
                    Some(Some(false)) => {
                        let busy = self.rdp_busy;
                        let failed = self.rdp_error.as_ref().map(|e| {
                            let why = if e.trim().is_empty() { "You can retry, or run the app as administrator once.".to_string() } else { e.chars().take(200).collect() };
                            w::notice("setup-rdp-failed", w::Tone::Bad, format!("Setup didn't complete. {why}"))
                        });
                        d.child(hint(WHAT))
                            .child(warn("setup-rdp-warn", "Not set up yet. Locked-screen capture won't work until the task is created. You can ignore this and do it later."))
                            .child(w::disabled(crate::signin::wide(w::button("setup-rdp", if busy { "Waiting for Windows admin prompt\u{2026}" } else { "Set up now (requires admin)" })), busy)
                                .on_click(cx.listener(|this, _, _, cx| this.rdp_setup(cx))))
                            .children(failed)
                    }
                }
            }
            _ => {
                let (u, la) = (self.auto_update, self.auto_launch);
                let opt = |id: &'static str, on: bool, title: &'static str, sub: &'static str, which: bool| div().flex().flex_col().gap(T::S_1)
                    .child(w::check(id, title, on, cx.listener(move |this, v: &bool, _, cx| if which { this.set_checks(Some(*v), None, cx) } else { this.set_checks(None, Some(*v), cx) })))
                    .child(div().pl(T::CHECKBOX + T::CHECK_GAP).child(hint(sub)));
                div().child(num("Step 7 of 7")).child(h2("Updates & startup"))
                    .child(hint("A couple of conveniences for the desktop app. You can change both any time in Settings."))
                    .child(opt("setup-auto-update", u, "Automatically check for updates", "Checks GitHub on launch and once a day. Code\u{2011}signed; nothing installs without your confirmation.", true))
                    .child(opt("setup-auto-launch", la, "Launch Crundi when this computer starts", "Starts in the tray so your terminals and services are always reachable.", false))
            }
        };
        let last = n == SETUP_TOTAL;
        let wide = crate::signin::wide;
        col.id("setup-card").child(dots).child(restore).child(body.flex().flex_col().gap(T::S_3))
            .child(div().flex().flex_col().gap(T::S_2).pt(T::S_2)
                .child(wide(w::primary("setup-next", if last { "Save & Start" } else { "Next" })).on_click(cx.listener(|this, _, window, cx| this.next(window, cx))))
                .when(n == SETUP_SKIPPABLE, |d| d.child(wide(w::ghost("setup-skip", "Skip")).on_click(cx.listener(|this, _, window, cx| this.skip(window, cx)))))
                .when(n == 1, |d| d.child(wide(w::ghost("setup-skip-telegram", "Skip Telegram")).on_click(cx.listener(|this, _, window, cx| this.skip_telegram(window, cx)))))
                .when(n > 1, |d| d.child(wide(w::ghost("setup-back", "Back")).on_click(cx.listener(|this, _, _, cx| this.back(cx))))))
    }
}
