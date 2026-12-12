//! The link: one websocket to `{server}/api/workers/link` (spec: "The link").

use crate::chats::{ChatGate, Chats};
use crate::config::Config;
use crate::info::{self, InfoInputs};
use crate::jobs::{Gate, Jobs};
use crate::term::Terminals;
use crate::util::{PROTO, VERSION};
use futures_util::{SinkExt, StreamExt};
use rand::Rng;
use serde::Serialize;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::time::Duration;
use tokio::sync::{mpsc, watch};
use tokio::time::Instant;
use tokio_tungstenite::tungstenite::{self, client::IntoClientRequest, http::HeaderValue, Message};

/// "source-errors": this worker understands a last `*.files` / `*.bundle`
/// piece with `error` (the server could not send the code: fail now, with
/// that text) and `skipped` (files the server left out of a copy). An older
/// worker ignores both, so the server stops it another way.
///
/// "mcp-files": for a tool call of a chat here that names a file by path,
/// this worker sends the server that file when asked (`mcp.need` ->
/// `mcp.file`), so the tool gets the PC's file and not whatever is at that
/// path on the server.
///
/// "pull-preview": `chat.pull` may ask what a pull would bring instead of
/// bringing it (`preview: true` -> `chat.preview`), may say what to leave on
/// the PC (`leave`, `take`, `leaveCaches`), is told the size of what is coming
/// (`total`, `count` on each piece), and can be stopped (`chat.pullCancel`).
/// "storage": `storage.scan` answers with what Crundi keeps in the work
/// folder (`storage.report`), `storage.clean` removes copies, caches and
/// temporary files and answers item by item (storage.rs).
/// "mcp-give": the other way round: a tool's answer names a file on the
/// server (a media item, a job's artifacts), and this worker takes that file
/// when the server offers it (`mcp.give` -> `mcp.take` -> `mcp.part`... ->
/// `mcp.kept`, each piece written answered with `mcp.got`), into
/// `.crundi-chats/<chat>.files/` (give.rs).
/// "widget-files": for a widget_* call of a chat here, `mcp.need` is also
/// answered for the folder of the widget the call names
/// (`.crundi/widgets/<id>` in the project), which no argument spells out.
pub const CAPS: &[&str] = &["info", "terminal", "pause", "jobs", "chats", "chat-sync", "source-errors", "mcp-files", "pull-preview", "storage", "mcp-give", "widget-files"];

/// One storage scan or cleanup at a time (they walk the same folders).
static STORAGE_BUSY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[derive(Debug, Clone)]
pub struct LinkOptions {
    /// "tray" | "headless" | "electron" | "native"
    pub kind: String,
    /// Where settings and a forgotten key are saved; None = never save (embedded).
    pub persist: Option<PathBuf>,
    pub backoff_base: Duration,
    pub backoff_max: Duration,
    pub info_every: Duration,
    /// The link counts as dead after this long with nothing from the server
    /// (it pings every 25 s).
    pub dead_after: Duration,
    /// Shell command for terminals; None = the platform default.
    pub shell: Option<Vec<String>>,
    /// Job and chat events for the embedding app (embedded stdout, tray notifications).
    pub events: Option<mpsc::UnboundedSender<Value>>,
    /// Use exactly this program as `claude` (tests); None = find it.
    pub claude: Option<PathBuf>,
    /// Apply `welcome.update` (replace this executable and restart). Off in
    /// embedded mode: the PC client updates the worker it bundles.
    pub self_update: bool,
    /// The key update signatures are checked with (tests); None = the release key.
    pub update_key: Option<[u8; 32]>,
    /// Where the one-worker-per-PC lock lives (the config folder); None = no lock (tests).
    pub lock_dir: Option<PathBuf>,
}

impl LinkOptions {
    pub fn new(kind: &str, persist: Option<PathBuf>) -> Self {
        LinkOptions {
            kind: kind.to_string(),
            persist,
            backoff_base: Duration::from_secs(1),
            backoff_max: Duration::from_secs(60),
            info_every: Duration::from_secs(30),
            dead_after: Duration::from_secs(90),
            shell: None,
            events: None,
            claude: None,
            self_update: true,
            update_key: None,
            lock_dir: None,
        }
    }
}

/// Things the tray (or the embedding client) asks of a running link.
#[derive(Debug, Clone)]
pub enum Control {
    /// Pause/resume from this PC: `{type:"paused", paused, by:"pc"}`.
    Pause(bool),
    Quit,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum State {
    NotJoined,
    Connecting,
    Online,
    /// Lost or could not connect; retrying.
    Offline,
    /// 401: the key is bad, revoked or the worker was removed.
    Unauthorized,
    /// bye revoked/removed: the key has been forgotten.
    Removed,
    /// bye replaced: another link for this worker took over.
    Replaced,
    Stopped,
    /// Updated; restarting with the new version.
    Updating,
    /// Another worker already runs on this PC (the lock is taken); not connected.
    Conflict,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub state: State,
    pub online: bool,
    pub server: Option<String>,
    pub id: Option<String>,
    pub name: Option<String>,
    pub paused: bool,
    pub allow_chats: bool,
    pub allow_commands: bool,
    pub terminals: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub retry_in_sec: Option<u64>,
}

impl Status {
    pub fn from_config(cfg: &Config, state: State) -> Status {
        Status {
            state,
            online: state == State::Online,
            server: cfg.server.clone(),
            id: cfg.id.clone(),
            name: cfg.name.clone(),
            paused: cfg.paused,
            allow_chats: cfg.allow_chats,
            allow_commands: cfg.allow_commands,
            terminals: 0,
            error: None,
            retry_in_sec: None,
        }
    }

    /// One line of text for the tray's status item.
    pub fn line(&self) -> String {
        let name = self.name.clone().unwrap_or_default();
        match self.state {
            State::NotJoined => "Not joined to a server".into(),
            State::Connecting => format!("{name}: connecting..."),
            State::Online if self.paused => format!("{name}: online, paused"),
            State::Online => format!("{name}: online"),
            State::Offline => match self.retry_in_sec {
                Some(s) => format!("{name}: offline, retrying in {s} s"),
                None => format!("{name}: offline"),
            },
            State::Unauthorized | State::Removed => "This PC was removed from the server".into(),
            State::Replaced => "Another program took over this worker".into(),
            State::Stopped => "Stopped".into(),
            State::Updating => "Updated; restarting...".into(),
            State::Conflict => match &self.error {
                Some(e) => format!("Not connected: {e}"),
                None => "Not connected: another Crundi worker runs on this PC".into(),
            },
        }
    }
}

/// How `run` ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Outcome {
    Quit,
    NotJoined,
    /// HTTP 401 on connect.
    Unauthorized,
    /// bye revoked/removed; the key was forgotten.
    Removed(String),
    /// bye replaced.
    Replaced,
    /// The executable was replaced by a signed update: restart it.
    Updated(String),
}

enum SessionEnd {
    Quit,
    /// A verified update replaced the executable.
    Updated(String),
    Dropped(String),
    Bye(String),
}

struct Link {
    cfg: Config,
    opts: LinkOptions,
    status: watch::Sender<Status>,
    /// The person paused/resumed while offline: tell the server after welcome.
    pause_unsent: bool,
    /// Phase 2 jobs; they outlive a session (the link dropping).
    jobs: Jobs,
    /// Phase 4 chats; they outlive a session too.
    chats: Chats,
    /// An update the server offered, waiting for the PC to be idle.
    offer: Option<crate::update::Offer>,
    /// The verified file for `offer`, once downloaded.
    ready: Option<(String, Vec<u8>)>,
    /// A download is under way.
    fetching: bool,
}

/// Run the link until quit, 401, or bye. Reconnects with backoff.
pub async fn run(
    cfg: Config,
    opts: LinkOptions,
    mut ctrl: mpsc::UnboundedReceiver<Control>,
    status: watch::Sender<Status>,
) -> Outcome {
    crate::util::install_crypto();
    let _ = cfg.ensure_work_dir();
    let jobs = Jobs::new(cfg.work_dir.clone(), opts.events.clone());
    let chats = Chats::with_shell(cfg.work_dir.clone(), cfg.display_name(), opts.claude.clone(), opts.shell.clone(), opts.events.clone());
    let mut link = Link { cfg, opts, status, pause_unsent: false, jobs, chats, offer: None, ready: None, fetching: false };
    if !link.cfg.joined() {
        link.set_state(State::NotJoined, None, None);
        return Outcome::NotJoined;
    }
    let outcome = run_loop(&mut link, &mut ctrl).await;
    // Quitting or removed: running jobs and chats are stopped.
    link.jobs.kill_all();
    link.chats.kill_all();
    outcome
}

async fn run_loop(link: &mut Link, ctrl: &mut mpsc::UnboundedReceiver<Control>) -> Outcome {
    let mut attempt: u32 = 0;
    loop {
        link.set_state(State::Connecting, None, None);
        let err = match link.connect().await {
            Ok(ws) => match link.session(ws, ctrl).await {
                (SessionEnd::Quit, _) => {
                    link.set_state(State::Stopped, None, None);
                    return Outcome::Quit;
                }
                (SessionEnd::Updated(v), _) => {
                    link.set_state(State::Updating, None, None);
                    return Outcome::Updated(v);
                }
                (SessionEnd::Bye(reason), _) if reason == "replaced" => {
                    link.set_state(State::Replaced, None, None);
                    return Outcome::Replaced;
                }
                (SessionEnd::Bye(reason), _) if reason == "revoked" || reason == "removed" => {
                    link.cfg.key = None;
                    link.save();
                    link.set_state(State::Removed, Some(format!("bye: {reason}")), None);
                    return Outcome::Removed(reason);
                }
                (SessionEnd::Bye(reason), welcomed) => {
                    if welcomed {
                        attempt = 0;
                    }
                    format!("the server said bye ({reason})")
                }
                (SessionEnd::Dropped(e), welcomed) => {
                    if welcomed {
                        attempt = 0;
                    }
                    e
                }
            },
            Err(ConnectError::Unauthorized) => {
                link.set_state(State::Unauthorized, Some("the server refused this worker's key (401)".into()), None);
                return Outcome::Unauthorized;
            }
            Err(ConnectError::Other(e)) => e,
        };
        let delay = backoff(attempt, link.opts.backoff_base, link.opts.backoff_max);
        attempt = attempt.saturating_add(1);
        link.set_state(State::Offline, Some(err), Some(delay));
        let until = Instant::now() + delay;
        loop {
            tokio::select! {
                _ = tokio::time::sleep_until(until) => break,
                c = ctrl.recv() => match c {
                    None | Some(Control::Quit) => {
                        link.set_state(State::Stopped, None, None);
                        return Outcome::Quit;
                    }
                    Some(Control::Pause(p)) => {
                        if link.cfg.paused != p {
                            link.cfg.paused = p;
                            link.pause_unsent = true;
                            link.save();
                        }
                        let (e, r) = {
                            let s = link.status.borrow();
                            (s.error.clone(), s.retry_in_sec)
                        };
                        link.set_state(State::Offline, e, r.map(Duration::from_secs));
                    }
                }
            }
        }
    }
}

/// 1 s doubling to 60 s, plus up to 25 % jitter.
pub fn backoff(attempt: u32, base: Duration, max: Duration) -> Duration {
    let d = base.saturating_mul(1u32 << attempt.min(16)).min(max);
    let jitter = rand::rng().random_range(0.0..0.25);
    d + d.mul_f64(jitter)
}

enum ConnectError {
    Unauthorized,
    Other(String),
}

type Ws = tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

impl Link {
    fn save(&self) {
        if let Some(p) = &self.opts.persist {
            if let Err(e) = self.cfg.save(p) {
                eprintln!("crundi-worker: could not save the config: {e:#}");
            }
        }
    }

    fn set_state(&self, state: State, error: Option<String>, retry: Option<Duration>) {
        let mut s = Status::from_config(&self.cfg, state);
        s.error = error;
        s.retry_in_sec = retry.map(|d| d.as_secs().max(1));
        let prev_terms = self.status.borrow().terminals;
        s.terminals = if state == State::Online { prev_terms } else { 0 };
        self.status.send_replace(s);
    }

    fn set_terminals(&self, n: usize) {
        self.status.send_if_modified(|s| {
            let changed = s.terminals != n;
            s.terminals = n;
            changed
        });
    }

    fn info_inputs(&self) -> InfoInputs {
        InfoInputs {
            work_dir: self.cfg.work_dir.clone(),
            allow_chats: self.cfg.allow_chats,
            allow_commands: self.cfg.allow_commands,
            paused: self.cfg.paused,
        }
    }

    async fn connect(&self) -> Result<Ws, ConnectError> {
        let server = self.cfg.server.as_deref().unwrap_or_default();
        let key = self.cfg.key.as_deref().unwrap_or_default();
        let url = crate::util::link_url(server).map_err(|e| ConnectError::Other(e.to_string()))?;
        let mut req = url
            .as_str()
            .into_client_request()
            .map_err(|e| ConnectError::Other(format!("bad link address {url}: {e}")))?;
        let auth = HeaderValue::from_str(&format!("Bearer {key}"))
            .map_err(|_| ConnectError::Other("the key has characters a header cannot carry".into()))?;
        req.headers_mut().insert("Authorization", auth);
        req.headers_mut().insert(
            "User-Agent",
            HeaderValue::from_str(&format!("crundi-worker/{VERSION}")).unwrap(),
        );
        let fut = tokio_tungstenite::connect_async(req);
        match tokio::time::timeout(Duration::from_secs(30), fut).await {
            Err(_) => Err(ConnectError::Other("timed out connecting".into())),
            Ok(Ok((ws, _))) => Ok(ws),
            Ok(Err(tungstenite::Error::Http(resp))) if resp.status().as_u16() == 401 => {
                Err(ConnectError::Unauthorized)
            }
            Ok(Err(tungstenite::Error::Http(resp))) => {
                Err(ConnectError::Other(format!("the server answered {}", resp.status())))
            }
            Ok(Err(e)) => Err(ConnectError::Other(e.to_string())),
        }
    }

    async fn info_json(&self) -> Value {
        serde_json::to_value(info::gather(self.info_inputs()).await).unwrap_or(Value::Null)
    }

    /// One connected session. Returns how it ended and whether welcome came.
    async fn session(
        &mut self,
        mut ws: Ws,
        ctrl: &mut mpsc::UnboundedReceiver<Control>,
    ) -> (SessionEnd, bool) {
        let info = self.info_json().await;
        let mut hello = json!({
            "type": "hello",
            "proto": PROTO,
            "version": VERSION,
            "kind": self.opts.kind,
            "name": self.cfg.display_name(),
            "caps": CAPS,
            "info": info,
        });
        if let Some(d) = &self.cfg.device_id {
            hello["deviceId"] = json!(d);
        }
        // Jobs still running (or finished, not yet collected), so the server can job.attach.
        hello["jobs"] = json!(self.jobs.summary());
        // Chats still running (or ended, exit not yet sent), so the server can chat.attach.
        hello["chats"] = json!(self.chats.summary());
        if let Err(e) = ws.send(Message::Text(hello.to_string().into())).await {
            return (SessionEnd::Dropped(e.to_string()), false);
        }

        let (out_tx, mut out_rx) = mpsc::unbounded_channel::<String>();
        // Job messages: bounded, so artifact chunks are paced by the socket.
        let (job_tx, mut job_rx) = mpsc::channel::<String>(16);
        let terms = Terminals::new(out_tx.clone(), self.opts.shell.clone(), self.cfg.work_dir.clone());
        let mut welcomed = false;
        let mut info_tick = tokio::time::interval_at(Instant::now() + self.opts.info_every, self.opts.info_every);
        info_tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        let mut last_rx = Instant::now();
        // Downloaded-and-verified updates (or why not) come back here.
        self.fetching = false;
        let (upd_tx, mut upd_rx) = mpsc::unbounded_channel::<Result<(String, Vec<u8>), String>>();
        let mut idle_tick = tokio::time::interval(Duration::from_secs(5));
        idle_tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);

        let end = loop {
            let dead_at = last_rx + self.opts.dead_after;
            tokio::select! {
                m = ws.next() => {
                    last_rx = Instant::now();
                    match m {
                        None => break SessionEnd::Dropped("the server closed the link".into()),
                        Some(Err(e)) => break SessionEnd::Dropped(e.to_string()),
                        Some(Ok(Message::Close(_))) => break SessionEnd::Dropped("the server closed the link".into()),
                        Some(Ok(Message::Text(t))) => {
                            let Ok(v) = serde_json::from_str::<Value>(t.as_str()) else { continue };
                            if let Some(end) = self.handle(&v, &terms, &out_tx, &job_tx, &mut welcomed) {
                                break end;
                            }
                            self.set_terminals(terms.count());
                        }
                        // Binary frames are phase 2; ping/pong is handled by tungstenite.
                        Some(Ok(_)) => {}
                    }
                }
                s = out_rx.recv() => {
                    let Some(s) = s else { continue };
                    if let Err(e) = ws.send(Message::Text(s.into())).await {
                        break SessionEnd::Dropped(e.to_string());
                    }
                    self.set_terminals(terms.count());
                }
                s = job_rx.recv() => {
                    let Some(s) = s else { continue };
                    if let Err(e) = ws.send(Message::Text(s.into())).await {
                        break SessionEnd::Dropped(e.to_string());
                    }
                }
                r = upd_rx.recv() => {
                    self.fetching = false;
                    match r {
                        Some(Ok(ready)) => self.ready = Some(ready),
                        Some(Err(e)) => {
                            // Refused (bad signature) or failed: logged, not retried this session.
                            eprintln!("crundi-worker: update: {e}");
                            let _ = out_tx.send(json!({"type": "log", "level": "error", "text": format!("update: {e}")}).to_string());
                            self.offer = None;
                        }
                        None => {}
                    }
                    if let Some(end) = self.try_update(&upd_tx, &out_tx) {
                        break end;
                    }
                }
                _ = idle_tick.tick(), if self.offer.is_some() => {
                    if let Some(end) = self.try_update(&upd_tx, &out_tx) {
                        break end;
                    }
                }
                _ = info_tick.tick() => {
                    self.jobs.prune();
                    self.chats.prune();
                    self.send_info(&out_tx);
                }
                c = ctrl.recv() => match c {
                    None | Some(Control::Quit) => {
                        let _ = tokio::time::timeout(Duration::from_secs(2), ws.close(None)).await;
                        break SessionEnd::Quit;
                    }
                    Some(Control::Pause(p)) => {
                        if self.cfg.paused != p {
                            self.cfg.paused = p;
                            self.save();
                        }
                        if welcomed {
                            let _ = out_tx.send(json!({"type": "paused", "paused": p, "by": "pc"}).to_string());
                            self.send_info(&out_tx);
                        } else {
                            self.pause_unsent = true;
                        }
                        self.set_state(if welcomed { State::Online } else { State::Connecting }, None, None);
                    }
                },
                _ = tokio::time::sleep_until(dead_at) => {
                    break SessionEnd::Dropped("no word from the server for too long".into());
                }
            }
        };
        // The server forgets this link's terminals when it ends; so do we.
        terms.close_all();
        // Jobs keep running; their output waits in the spool for job.attach.
        self.jobs.disconnect();
        self.chats.disconnect();
        (end, welcomed)
    }

    /// Idle (no job, no chat running)?
    fn idle(&self) -> bool {
        self.jobs.running().is_none() && self.chats.running() == 0
    }

    /// Move an offered update along: when idle, download and verify it (in
    /// the background); when it is verified and still idle, put it in place
    /// and end the session so the worker restarts.
    fn try_update(
        &mut self,
        tx: &mpsc::UnboundedSender<Result<(String, Vec<u8>), String>>,
        out: &mpsc::UnboundedSender<String>,
    ) -> Option<SessionEnd> {
        let offer = self.offer.clone()?;
        if !self.idle() {
            return None;
        }
        match self.ready.take() {
            Some((version, data)) if version == offer.version => {
                let exe = match std::env::current_exe() {
                    Ok(e) => e,
                    Err(e) => {
                        self.offer = None;
                        let _ = out.send(json!({"type": "log", "level": "error", "text": format!("update: no executable path: {e}")}).to_string());
                        return None;
                    }
                };
                match crate::update::replace_exe(&exe, &data) {
                    Ok(()) => {
                        let _ = out.send(json!({"type": "log", "level": "info", "text": format!("updated to {version}; restarting")}).to_string());
                        eprintln!("crundi-worker: updated to {version}; restarting");
                        Some(SessionEnd::Updated(version))
                    }
                    Err(e) => {
                        self.offer = None;
                        let _ = out.send(json!({"type": "log", "level": "error", "text": format!("update: {e:#}")}).to_string());
                        eprintln!("crundi-worker: update: {e:#}");
                        None
                    }
                }
            }
            _ => {
                if !self.fetching {
                    self.fetching = true;
                    let key = self.opts.update_key.unwrap_or_else(crate::update::release_key);
                    let tx = tx.clone();
                    tokio::task::spawn_blocking(move || {
                        let r = crate::update::fetch_verified(&offer.url, &offer.sig_url, &key)
                            .map(|d| (offer.version.clone(), d))
                            .map_err(|e| format!("{e:#}"));
                        let _ = tx.send(r);
                    });
                }
                None
            }
        }
    }

    fn send_info(&self, out: &mpsc::UnboundedSender<String>) {
        let inp = self.info_inputs();
        let out = out.clone();
        tokio::spawn(async move {
            let info = info::gather(inp).await;
            let _ = out.send(json!({"type": "info", "info": info}).to_string());
        });
    }

    /// Apply `{ name?, allowChats?, allowCommands?, paused? }`; true when anything changed.
    fn apply_settings(&mut self, v: &Value) -> bool {
        let mut changed = false;
        if let Some(n) = v.get("name").and_then(Value::as_str) {
            if !n.is_empty() && self.cfg.name.as_deref() != Some(n) {
                self.cfg.name = Some(n.to_string());
                changed = true;
            }
        }
        for (field, slot) in [
            ("allowChats", &mut self.cfg.allow_chats),
            ("allowCommands", &mut self.cfg.allow_commands),
        ] {
            if let Some(b) = v.get(field).and_then(Value::as_bool) {
                if *slot != b {
                    *slot = b;
                    changed = true;
                }
            }
        }
        if let Some(b) = v.get("paused").and_then(Value::as_bool) {
            if self.cfg.paused != b {
                self.cfg.paused = b;
                changed = true;
            }
        }
        changed
    }

    fn handle(
        &mut self,
        v: &Value,
        terms: &Terminals,
        out: &mpsc::UnboundedSender<String>,
        job_tx: &mpsc::Sender<String>,
        welcomed: &mut bool,
    ) -> Option<SessionEnd> {
        let s = |k: &str| v.get(k).and_then(Value::as_str);
        let n = |k: &str, d: u16| v.get(k).and_then(Value::as_u64).map(|x| x.min(1000) as u16).unwrap_or(d);
        match s("type")? {
            "welcome" => {
                *welcomed = true;
                if let Some(id) = s("id") {
                    self.cfg.id = Some(id.to_string());
                }
                if let Some(name) = s("name").filter(|n| !n.is_empty()) {
                    self.cfg.name = Some(name.to_string());
                }
                let local_pause = self.cfg.paused;
                if let Some(settings) = v.get("settings") {
                    self.apply_settings(settings);
                }
                if self.pause_unsent {
                    // Paused/resumed from the tray while offline: the PC's choice wins.
                    self.pause_unsent = false;
                    self.cfg.paused = local_pause;
                    let _ = out.send(json!({"type": "paused", "paused": local_pause, "by": "pc"}).to_string());
                }
                self.save();
                let server_has = |cap: &str| {
                    v.get("caps").and_then(Value::as_array).is_some_and(|c| c.iter().any(|x| x == cap))
                };
                if server_has("jobs") {
                    self.jobs.connect(job_tx.clone());
                }
                if server_has("chats") {
                    self.chats.connect(job_tx.clone());
                }
                if self.opts.self_update {
                    self.offer = crate::update::Offer::from_welcome(v, VERSION);
                    if self.ready.as_ref().is_some_and(|(ver, _)| self.offer.as_ref().is_none_or(|o| &o.version != ver)) {
                        self.ready = None;
                    }
                }
                self.set_state(State::Online, None, None);
                self.send_info(out);
            }
            "settings" => {
                self.apply_settings(v);
                self.save();
                self.set_state(State::Online, None, None);
                self.send_info(out);
            }
            "term.open" => {
                if let Some(r) = s("ref") {
                    terms.open(r, n("cols", 80), n("rows", 24), s("cwd"));
                }
            }
            "term.input" => {
                if let (Some(r), Some(b)) = (s("ref"), s("b64")) {
                    terms.input(r, b);
                }
            }
            "term.resize" => {
                if let Some(r) = s("ref") {
                    terms.resize(r, n("cols", 80), n("rows", 24));
                }
            }
            "term.close" => {
                if let Some(r) = s("ref") {
                    terms.close(r);
                }
            }
            t if t.starts_with("job.") => {
                let gate = Gate { paused: self.cfg.paused, allow_commands: self.cfg.allow_commands };
                self.jobs.handle(v, gate);
            }
            t if t.starts_with("chat.") || t.starts_with("mcp.") => {
                let gate = ChatGate { paused: self.cfg.paused, allow_chats: self.cfg.allow_chats };
                self.chats.handle(v, gate);
            }
            // What Crundi keeps on this PC, and cleaning it up. A big tree
            // takes a while, so it runs off the link's loop, one at a time.
            t @ ("storage.scan" | "storage.clean") => {
                use std::sync::atomic::Ordering::SeqCst;
                let req = v.get("req").cloned().unwrap_or(Value::Null);
                let scan = t == "storage.scan";
                // One at a time. A second scan is told so at once; a cleanup
                // takes its turn after a scan that is running (see below).
                if scan && STORAGE_BUSY.swap(true, SeqCst) {
                    let _ = out.send(json!({"type": "storage.busy", "req": req, "asked": t}).to_string());
                    return None;
                }
                // What is in use, asked when it is needed (a cleanup asks
                // again for every copy): the chats and jobs as they are then,
                // and the terminals open now.
                let (chats, jobs, term_dirs) = (self.chats.clone(), self.jobs.clone(), terms.cwds());
                let in_use_now = move || {
                    let (c, j) = (chats.in_use(), jobs.in_use());
                    let mut dirs: Vec<std::path::PathBuf> = c.iter().chain(j.iter()).filter_map(|(_, d)| d.clone()).collect();
                    dirs.extend(term_dirs.iter().cloned());
                    crate::storage::InUse { dirs, chats: c.into_iter().map(|(id, _)| id).collect(), jobs: j.into_iter().map(|(id, _)| id).collect() }
                };
                let work_dir = self.cfg.work_dir.clone();
                let (out, v, asked) = (out.clone(), v.clone(), t.to_string());
                tokio::task::spawn_blocking(move || {
                    if scan {
                        let report = crate::storage::scan(&work_dir, &in_use_now(), &crate::storage::Limits::default());
                        let _ = out.send(json!({"type": "storage.report", "req": req, "report": report}).to_string());
                    } else {
                        // A scan is bounded (SCAN_MAX_MS), so the wait is too.
                        let wait_until = std::time::Instant::now() + std::time::Duration::from_millis(crate::storage::SCAN_MAX_MS + 10_000);
                        while STORAGE_BUSY.swap(true, SeqCst) {
                            if std::time::Instant::now() >= wait_until {
                                let _ = out.send(json!({"type": "storage.busy", "req": req, "asked": asked}).to_string());
                                return;
                            }
                            std::thread::sleep(std::time::Duration::from_millis(100));
                        }
                        let mut each = |r: &Value| {
                            let _ = out.send(json!({"type": "storage.progress", "req": req, "result": r}).to_string());
                        };
                        let done = crate::storage::clean(&work_dir, &in_use_now, &v, &mut each);
                        let _ = out.send(json!({"type": "storage.cleaned", "req": req, "results": done["results"], "freed": done["freed"], "disk": done["disk"]}).to_string());
                    }
                    STORAGE_BUSY.store(false, SeqCst);
                });
            }
            "bye" => return Some(SessionEnd::Bye(s("reason").unwrap_or("").to_string())),
            _ => {} // unknown types are ignored (newer server)
        }
        None
    }
}

/// Run a link on the current tokio runtime, with fresh channels.
pub struct LinkHandle {
    pub ctrl: mpsc::UnboundedSender<Control>,
    pub status: watch::Receiver<Status>,
    pub task: tokio::task::JoinHandle<Outcome>,
}

pub fn spawn(cfg: Config, opts: LinkOptions) -> LinkHandle {
    let (ctrl_tx, ctrl_rx) = mpsc::unbounded_channel();
    let (st_tx, st_rx) = watch::channel(Status::from_config(&cfg, State::Connecting));
    let task = tokio::spawn(run(cfg, opts, ctrl_rx, st_tx));
    LinkHandle { ctrl: ctrl_tx, status: st_rx, task }
}
