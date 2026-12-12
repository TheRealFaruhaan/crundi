//! Phase 4: whole chats on a PC (spec: "Phase 4: whole chats on a PC").
//!
//! `chat.spawn` prepares the folder the way a job does (git: the project's
//! clone plus a worktree `<project>@<chat>` on branch `pc/<chat>`, made once
//! and kept; copy: `<project>@copy`), writes an MCP config naming this
//! executable (`crundi-worker mcp ...`) and starts the PC's own `claude` with
//! its three pipes. stdout is spooled to `<workDir>/.crundi-chats/<chat>.out`
//! so a chat outlives the link and `chat.attach {from}` resends it; stderr is
//! sent as it comes. Each chat has a loopback relay (127.0.0.1:0, a token)
//! the `mcp` subcommand talks to; its requests go over the link as
//! `mcp.list` / `mcp.call` and wait up to 10 minutes for the server.
//!
//! Terminal mode (`chat.spawn {pty: {cols, rows}}`): the same, but claude
//! runs in a pseudo-terminal; its bytes are the chat's stdout, `chat.in` is
//! keystrokes, `chat.resize` resizes it.
//!
//! A copy-source chat has its own folder `<project>@copy-<chat>`, seeded
//! from the jobs' `<project>@copy` when there is one.
//!
//! Resuming (`resumeSessionId`) a conversation this PC has no transcript of
//! starts fresh instead (`--resume`/`--continue` dropped) and says so with
//! `chat.notice`.
//!
//! `chat.sync {chat, req, git}` (cap "chat-sync") brings a live git chat's
//! folder up to a new commit in place, claude still running: fetch (else a
//! bundle via `chat.need`), then fast-forward when clean and behind, or stash
//! (kept) and `reset --hard`. Never a clean or a new worktree: build caches
//! stay. Answers `chat.synced {chat, req, ok, head, ffwd, stashed, error?}`.

use crate::jobfiles;
use crate::jobs::{self, emit, ensure_commit, git_raw, prepare_copy, valid_name, Events, Outbox, Prep, CHUNK};
use crate::util::{find_in_path, is_executable, random_hex};
use anyhow::{anyhow, bail, Context, Result};
use base64::Engine;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt};
use tokio::sync::{mpsc, oneshot, watch};

const OUT_CHUNK: usize = 64 * 1024;
const COALESCE: Duration = Duration::from_millis(20);
/// A finished chat whose exit the server never collected is forgotten after an hour.
const KEEP_FINISHED: Duration = Duration::from_secs(3600);
/// close: SIGTERM, then a kill this long after.
const KILL_GRACE: Duration = Duration::from_secs(5);
const DRAIN_AFTER_EXIT: Duration = Duration::from_secs(2);
/// An MCP request waits this long for the server (across reconnects).
pub const WAIT_MCP: Duration = Duration::from_secs(600);
pub const NOT_REACHABLE: &str = "the server is not reachable";

const B64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;

/// The refusal when this PC has no Claude Code (spec text).
pub fn install_text(pc: &str) -> String {
    format!(
        "Install Claude Code on {pc}: curl -fsSL https://claude.ai/install.sh | bash \
         (Windows: irm https://claude.ai/install.ps1 | iex), then run claude once to sign in"
    )
}

/// Where `claude` may be: PATH, then the usual install places.
pub fn claude_candidates(home: Option<&Path>, appdata: Option<&Path>) -> Vec<PathBuf> {
    let mut v = Vec::new();
    if let Some(h) = home {
        if cfg!(windows) {
            v.push(h.join(".local").join("bin").join("claude.exe"));
            v.push(h.join(".claude").join("local").join("claude.exe"));
        } else {
            v.push(h.join(".local/bin/claude"));
            v.push(h.join(".claude/local/claude"));
            v.push(h.join(".npm-global/bin/claude"));
            v.push(h.join(".bun/bin/claude"));
        }
    }
    if cfg!(windows) {
        if let Some(a) = appdata {
            v.push(a.join("npm").join("claude.cmd"));
        }
    } else {
        v.push(PathBuf::from("/usr/local/bin/claude"));
        v.push(PathBuf::from("/opt/homebrew/bin/claude"));
    }
    v
}

/// Resolve `claude` from a PATH value and a home folder (testable).
pub fn find_claude_in(path: Option<&std::ffi::OsStr>, home: Option<&Path>, appdata: Option<&Path>) -> Option<PathBuf> {
    if let Some(p) = path.and_then(|p| find_in_path("claude", p)) {
        return Some(p);
    }
    claude_candidates(home, appdata).into_iter().find(|p| is_executable(p))
}

/// Resolve `claude` on this PC.
pub fn find_claude() -> Option<PathBuf> {
    let path = std::env::var_os("PATH");
    let appdata = std::env::var_os("APPDATA").map(PathBuf::from);
    find_claude_in(path.as_deref(), dirs::home_dir().as_deref(), appdata.as_deref())
}

#[derive(Debug, Clone, Copy)]
pub struct ChatGate {
    pub paused: bool,
    pub allow_chats: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kill {
    Interrupt,
    Terminate,
    Kill,
}

struct ChatSt {
    out_bytes: u64,
    attached: bool,
    sent_off: u64,
    gen: u64,
    /// The `chat.exit` message, once the process has ended.
    exit: Option<Value>,
    exited_at: Option<Instant>,
    /// A newer spawn of the same chat took over: this one's streamer stops.
    superseded: bool,
}

struct ChatCell {
    id: String,
    project: String,
    out_path: PathBuf,
    mcp_path: PathBuf,
    spool: Mutex<Option<std::fs::File>>,
    st: Mutex<ChatSt>,
    tick: watch::Sender<u64>,
    /// Bytes for claude's stdin; None closes it.
    stdin: mpsc::UnboundedSender<Option<Vec<u8>>>,
    kill: mpsc::UnboundedSender<Kill>,
    /// `chat.bundle` / `chat.files` from the server while preparing.
    inbox: mpsc::UnboundedSender<Value>,
    pid: AtomicU32,
    stderr_off: AtomicU64,
    relay: Mutex<Option<tokio::task::JoinHandle<()>>>,
    /// What preparing printed (kept for a refusal's error).
    prep_log: Mutex<Vec<u8>>,
    /// The folder claude runs in, once it is ready: a relative path a tool
    /// call names is a path in here.
    dir: Mutex<Option<PathBuf>>,
    /// Terminal mode: claude runs in a pseudo-terminal.
    terminal: bool,
    /// `command: "shell"`: the login shell instead of claude (always a terminal).
    shell: bool,
    /// The pty's master side while it runs (resize; dropped after exit).
    pty: Mutex<Option<Box<dyn MasterPty + Send>>>,
}

impl ChatCell {
    fn bump(&self) {
        self.tick.send_modify(|v| *v = v.wrapping_add(1));
    }

    fn append(&self, data: &[u8]) {
        if data.is_empty() {
            return;
        }
        let mut f = self.spool.lock().unwrap();
        if let Some(f) = f.as_mut() {
            if f.write_all(data).is_ok() {
                self.st.lock().unwrap().out_bytes += data.len() as u64;
            }
        }
        drop(f);
        self.bump();
    }

    fn running(&self) -> bool {
        self.st.lock().unwrap().exit.is_none()
    }
}

struct Pending {
    msg: Value,
    tx: oneshot::Sender<Value>,
    /// When a piece of a file this call names last left for the server
    /// (unix ms; 0 = never): a call that is still sending is not timed out.
    active: Arc<AtomicU64>,
}

struct Inner {
    work_dir: PathBuf,
    pc_name: String,
    /// Tests: use exactly this program as claude (missing file = not installed).
    claude: Option<PathBuf>,
    /// The login shell for `command: "shell"` (program and args).
    shell: Vec<String>,
    events: Events,
    chats: Mutex<HashMap<String, Arc<ChatCell>>>,
    out: Outbox,
    pending: Mutex<HashMap<String, Pending>>,
    /// Files being sent for a call (`mcp.need`), by req: the newest request's
    /// number. An older sender for the same call stops when it sees a newer one.
    sending: Mutex<HashMap<String, u64>>,
    /// Files the server is giving a call (`mcp.give`), by req: where its
    /// messages go, in the order they came. Dropped when the call is answered.
    receiving: Mutex<HashMap<String, mpsc::UnboundedSender<Value>>>,
    /// A `chat.sync` running, by chat: where its `chat.bundle` (no `req`) goes.
    syncs: Mutex<HashMap<String, mpsc::UnboundedSender<Value>>>,
    /// Pulls the server called off (`chat.pullCancel`), by req: a pull that
    /// finds its own here stops sending.
    pull_cancelled: Mutex<std::collections::HashSet<String>>,
    /// Pulls that were sent and that the server has not yet said it took in
    /// (`chat.pulled`), by req: the chat and the state of its folder when
    /// the pull began. Only then is that state noted as "the server has it".
    pull_sent: Mutex<HashMap<String, (String, Value)>>,
    /// Chats with a pull running: their folder is in use (storage.rs).
    pulling: Mutex<Vec<String>>,
}

#[derive(Clone)]
pub struct Chats {
    inner: Arc<Inner>,
}

fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}

impl Chats {
    pub fn new(work_dir: PathBuf, pc_name: String, claude: Option<PathBuf>, events: Events) -> Chats {
        Chats::with_shell(work_dir, pc_name, claude, None, events)
    }

    /// `shell`: the program (and args) for `command: "shell"`; None = the login shell.
    pub fn with_shell(work_dir: PathBuf, pc_name: String, claude: Option<PathBuf>, shell: Option<Vec<String>>, events: Events) -> Chats {
        Chats {
            inner: Arc::new(Inner {
                work_dir,
                pc_name,
                claude,
                shell: shell.filter(|s| !s.is_empty()).unwrap_or_else(crate::term::default_shell),
                events,
                chats: Default::default(),
                out: Outbox::default(),
                pending: Default::default(),
                sending: Default::default(),
                receiving: Default::default(),
                syncs: Default::default(),
                pull_cancelled: Default::default(),
                pull_sent: Default::default(),
                pulling: Default::default(),
            }),
        }
    }

    pub fn chats_dir(&self) -> PathBuf {
        self.inner.work_dir.join(".crundi-chats")
    }

    /// A link whose server lists "chats" was welcomed. MCP requests still
    /// waiting (their link dropped) are sent again on it.
    pub fn connect(&self, tx: mpsc::Sender<String>) {
        self.inner.out.set(Some(tx));
        let msgs: Vec<Value> = self.inner.pending.lock().unwrap().values().map(|p| p.msg.clone()).collect();
        let out = self.inner.out.clone();
        tokio::spawn(async move {
            for m in msgs {
                out.send(m).await;
            }
        });
    }

    pub fn disconnect(&self) {
        self.inner.out.set(None);
        for c in self.inner.chats.lock().unwrap().values() {
            let mut st = c.st.lock().unwrap();
            st.attached = false;
            st.gen += 1;
            drop(st);
            c.bump();
        }
    }

    /// For hello: `[{ chat, running, outBytes }]`.
    pub fn summary(&self) -> Vec<Value> {
        self.prune();
        let chats = self.inner.chats.lock().unwrap();
        let mut v: Vec<Value> = chats
            .values()
            .map(|c| {
                let st = c.st.lock().unwrap();
                let mut v = json!({"chat": c.id, "running": st.exit.is_none(), "outBytes": st.out_bytes});
                if c.terminal {
                    v["terminal"] = json!(true);
                }
                v
            })
            .collect();
        v.sort_by(|a, b| a["chat"].as_str().cmp(&b["chat"].as_str()));
        v
    }

    pub fn prune(&self) {
        let gone: Vec<Arc<ChatCell>> = {
            let chats = self.inner.chats.lock().unwrap();
            chats
                .values()
                .filter(|c| c.st.lock().unwrap().exited_at.is_some_and(|t| t.elapsed() >= KEEP_FINISHED))
                .cloned()
                .collect()
        };
        for c in gone {
            forget(&self.inner, &c);
        }
    }

    /// Chats (and PC terminals of claude) that are being prepared or run,
    /// each with the folder it runs in once that is known.
    pub fn in_use(&self) -> Vec<(String, Option<PathBuf>)> {
        let mut out: Vec<(String, Option<PathBuf>)> =
            self.inner.chats.lock().unwrap().values().filter(|c| c.running()).map(|c| (c.id.clone(), c.dir.lock().unwrap().clone())).collect();
        // A pull that is being sent reads the folder of a chat that may be over.
        out.extend(self.inner.pulling.lock().unwrap().iter().map(|c| (c.clone(), None)));
        out
    }

    /// How many chats (and PC terminals of claude) are running.
    pub fn running(&self) -> usize {
        self.inner.chats.lock().unwrap().values().filter(|c| c.running()).count()
    }

    /// The worker is quitting: stop every chat's claude.
    pub fn kill_all(&self) {
        for c in self.inner.chats.lock().unwrap().values() {
            let pid = c.pid.load(Ordering::SeqCst);
            if pid != 0 && c.running() {
                signal(pid, Kill::Terminate);
            }
        }
    }

    pub fn handle(&self, v: &Value, gate: ChatGate) {
        let chat = s(v, "chat").to_string();
        let cell = || self.inner.chats.lock().unwrap().get(&chat).cloned();
        match s(v, "type") {
            "chat.spawn" => self.spawn(v, gate),
            "chat.in" => {
                if let Some(c) = cell() {
                    if let Ok(b) = B64.decode(s(v, "b64")) {
                        if !b.is_empty() {
                            let _ = c.stdin.send(Some(b));
                        }
                    }
                    // A terminal has no stdin to close (None stops its writer).
                    if v.get("eof").and_then(Value::as_bool) == Some(true) && !c.terminal {
                        let _ = c.stdin.send(None);
                    }
                }
            }
            "chat.resize" => {
                if let Some(c) = cell() {
                    let n = |k: &str, d: u16| v.get(k).and_then(Value::as_u64).map(|x| x.min(1000) as u16).unwrap_or(d);
                    if let Some(m) = c.pty.lock().unwrap().as_ref() {
                        let _ = m.resize(pty_size(n("cols", 80), n("rows", 24)));
                    }
                }
            }
            "chat.kill" => {
                if let Some(c) = cell() {
                    let k = match s(v, "signal").to_ascii_uppercase().as_str() {
                        "SIGINT" | "INT" | "INTERRUPT" => Kill::Interrupt,
                        "SIGKILL" | "KILL" => Kill::Kill,
                        _ => Kill::Terminate,
                    };
                    let _ = c.kill.send(k);
                }
            }
            "chat.attach" => {
                let from = v.get("from").and_then(Value::as_u64).unwrap_or(0);
                match cell() {
                    Some(c) => {
                        let mut st = c.st.lock().unwrap();
                        st.sent_off = from.min(st.out_bytes);
                        st.attached = true;
                        st.gen += 1;
                        drop(st);
                        c.bump();
                    }
                    None => self.inner.out.send_now(json!({"type": "chat.exit", "chat": chat, "code": -1, "unknown": true})),
                }
            }
            "chat.bundle" | "chat.files" => {
                // A bundle the server sends for a chat.sync (asked with chat.need).
                if s(v, "type") == "chat.bundle" && v.get("req").is_none() {
                    let tx = self.inner.syncs.lock().unwrap().get(&chat).cloned();
                    if let Some(tx) = tx {
                        let _ = tx.send(v.clone());
                        return;
                    }
                }
                if let Some(c) = cell() {
                    let _ = c.inbox.send(v.clone());
                }
            }
            "chat.pull" => {
                let inner = self.inner.clone();
                let v = v.clone();
                tokio::spawn(async move { pull(&inner, &v).await });
            }
            // The server has taken that pull in (it is in a worktree or a
            // folder there): the state the folder had when the pull began is
            // noted as brought back. A pull the server could not put in
            // place, or called off, is never noted.
            "chat.pulled" => {
                let req = req_key(v.get("req").unwrap_or(&Value::Null));
                let sent = self.inner.pull_sent.lock().unwrap().remove(&req);
                if let Some((chat, note)) = sent {
                    if chat == s(v, "chat") && valid_name(&chat) {
                        let _ = std::fs::write(crate::storage::pulled_path(&self.inner.work_dir, &chat), note.to_string());
                    }
                }
            }
            // The person called a pull off: stop sending its pieces.
            "chat.pullCancel" => {
                let req = req_key(v.get("req").unwrap_or(&Value::Null));
                if !req.is_empty() {
                    let mut c = self.inner.pull_cancelled.lock().unwrap();
                    // (Never many: a pull removes its own when it ends.)
                    if c.len() > 1000 {
                        c.clear();
                    }
                    c.insert(req);
                }
            }
            "chat.sync" => {
                let inner = self.inner.clone();
                let v = v.clone();
                tokio::spawn(async move { sync(&inner, &v).await });
            }
            // The server wants a file one of this PC's own tool calls names.
            "mcp.need" => {
                let inner = self.inner.clone();
                let v = v.clone();
                tokio::spawn(async move { send_named_file(inner, v).await });
            }
            // The server gives a file one of this PC's own tool calls is
            // about to be answered with (give.rs). One task per call takes its
            // messages in order.
            "mcp.give" | "mcp.part" => {
                let req = s(v, "req").to_string();
                let tx = {
                    let mut g = self.inner.receiving.lock().unwrap();
                    match g.get(&req) {
                        Some(tx) if !tx.is_closed() => Some(tx.clone()),
                        _ if s(v, "type") == "mcp.give" => {
                            let (tx, rx) = mpsc::unbounded_channel();
                            g.insert(req.clone(), tx.clone());
                            tokio::spawn(receive_given(self.inner.clone(), req.clone(), rx));
                            Some(tx)
                        }
                        _ => None,
                    }
                };
                if let Some(tx) = tx {
                    let _ = tx.send(v.clone());
                }
            }
            "mcp.tools" | "mcp.result" => {
                let req = s(v, "req");
                let p = self.inner.pending.lock().unwrap().remove(req);
                self.inner.sending.lock().unwrap().remove(req);
                self.inner.receiving.lock().unwrap().remove(req);
                if let Some(p) = p {
                    let answer = if s(v, "type") == "mcp.tools" {
                        json!({"tools": v.get("tools").cloned().unwrap_or(json!([]))})
                    } else {
                        match v.get("result") {
                            Some(r) if !r.is_null() => r.clone(),
                            _ => json!({"ok": false, "error": v.get("error").cloned().unwrap_or(json!("no result"))}),
                        }
                    };
                    let _ = p.tx.send(answer);
                }
            }
            _ => {}
        }
    }

    fn find_claude(&self) -> Option<PathBuf> {
        match &self.inner.claude {
            Some(p) => p.is_file().then(|| p.clone()),
            None => find_claude(),
        }
    }

    fn spawn(&self, v: &Value, gate: ChatGate) {
        let chat = s(v, "chat").to_string();
        let out = self.inner.out.clone();
        let refuse = |e: &str| out.send_now(json!({"type": "chat.refused", "chat": chat, "error": e}));
        if !valid_name(&chat) {
            return refuse("bad chat id");
        }
        let project = s(v, "project");
        if !project.is_empty() && !valid_name(project) {
            return refuse("bad project name");
        }
        if gate.paused {
            return refuse("this PC is paused");
        }
        if !gate.allow_chats {
            return refuse("chats are not allowed on this PC");
        }
        let old = self.inner.chats.lock().unwrap().get(&chat).cloned();
        if let Some(old) = old {
            if old.running() {
                return refuse("this chat is already running on this PC");
            }
            old.st.lock().unwrap().superseded = true;
            old.bump();
            self.inner.chats.lock().unwrap().remove(&chat);
        }
        // `command: "shell"`: the login shell in a terminal, not claude.
        let shell = s(v, "command") == "shell";
        let program: Vec<String> = if shell {
            self.inner.shell.clone()
        } else {
            let Some(claude) = self.find_claude() else {
                return refuse(&install_text(&self.inner.pc_name));
            };
            vec![claude.to_string_lossy().into_owned()]
        };
        let dir = self.chats_dir();
        if let Err(e) = std::fs::create_dir_all(&dir) {
            return refuse(&format!("cannot create {}: {e}", dir.display()));
        }
        let out_path = dir.join(format!("{chat}.out"));
        let spool = match std::fs::File::create(&out_path) {
            Ok(f) => f,
            Err(e) => return refuse(&format!("cannot create the output spool: {e}")),
        };
        let (stdin_tx, stdin_rx) = mpsc::unbounded_channel();
        let (kill_tx, kill_rx) = mpsc::unbounded_channel();
        let (inbox_tx, inbox_rx) = mpsc::unbounded_channel();
        let cell = Arc::new(ChatCell {
            id: chat.clone(),
            project: project.to_string(),
            out_path,
            mcp_path: dir.join(format!("{chat}.mcp.json")),
            spool: Mutex::new(Some(spool)),
            st: Mutex::new(ChatSt { out_bytes: 0, attached: true, sent_off: 0, gen: 0, exit: None, exited_at: None, superseded: false }),
            tick: watch::channel(0).0,
            stdin: stdin_tx,
            kill: kill_tx,
            inbox: inbox_tx,
            pid: AtomicU32::new(0),
            stderr_off: AtomicU64::new(0),
            relay: Mutex::new(None),
            prep_log: Mutex::new(Vec::new()),
            dir: Mutex::new(None),
            terminal: shell || v.get("pty").is_some_and(Value::is_object),
            shell,
            pty: Mutex::new(None),
        });
        self.inner.chats.lock().unwrap().insert(chat.clone(), cell.clone());
        // A cleanup is removing this chat's folder right now. Asked after the
        // chat is known (so the cleanup, which marks first and then asks what
        // is in use, cannot miss it): nothing starts in a folder that is going.
        if crate::storage::is_removing(&self.inner.work_dir, &chat) {
            forget(&self.inner, &cell);
            return refuse("this chat's folder on this PC is being removed by a cleanup; start it again in a moment");
        }
        let inner = self.inner.clone();
        let spec = v.clone();
        tokio::spawn(run_chat(inner, cell, spec, program, inbox_rx, stdin_rx, kill_rx));
    }
}

/// Drop a chat: its record, spool, MCP config and relay (meta files stay for pulls).
fn forget(inner: &Inner, c: &Arc<ChatCell>) {
    {
        let mut chats = inner.chats.lock().unwrap();
        if chats.get(&c.id).is_some_and(|x| Arc::ptr_eq(x, c)) {
            chats.remove(&c.id);
        }
    }
    if let Some(h) = c.relay.lock().unwrap().take() {
        h.abort();
    }
    if !c.st.lock().unwrap().superseded {
        let _ = std::fs::remove_file(&c.out_path);
        let _ = std::fs::remove_file(&c.mcp_path);
    }
}

async fn send_if(inner: &Inner, cell: &ChatCell, gen: u64, v: Value) -> bool {
    {
        let st = cell.st.lock().unwrap();
        if !st.attached || st.gen != gen || st.superseded {
            return false;
        }
    }
    if inner.out.send(v).await {
        return true;
    }
    let mut st = cell.st.lock().unwrap();
    if st.gen == gen {
        st.attached = false;
    }
    false
}

/// The per-chat streamer: stdout from `sent_off`, then `chat.exit`.
async fn stream(inner: Arc<Inner>, cell: Arc<ChatCell>) {
    let mut rx = cell.tick.subscribe();
    loop {
        rx.borrow_and_update();
        let (attached, gen, off, out_bytes, exit, superseded) = {
            let st = cell.st.lock().unwrap();
            (st.attached, st.gen, st.sent_off, st.out_bytes, st.exit.clone(), st.superseded)
        };
        if superseded {
            return;
        }
        if !attached {
            if rx.changed().await.is_err() {
                return;
            }
            continue;
        }
        if off < out_bytes {
            let len = ((out_bytes - off) as usize).min(OUT_CHUNK);
            let Ok(data) = jobs::read_at(&cell.out_path, off, len) else { return };
            if data.is_empty() {
                continue;
            }
            let n = data.len() as u64;
            let msg = json!({"type": "chat.out", "chat": cell.id, "stream": "stdout", "off": off, "b64": B64.encode(&data)});
            if send_if(&inner, &cell, gen, msg).await {
                let mut st = cell.st.lock().unwrap();
                if st.gen == gen {
                    st.sent_off = off + n;
                }
            }
            continue;
        }
        if let Some(exit) = exit {
            if send_if(&inner, &cell, gen, exit).await {
                forget(&inner, &cell);
                return;
            }
            continue;
        }
        if rx.changed().await.is_err() {
            return;
        }
        tokio::time::sleep(COALESCE).await;
    }
}

fn signal_name(sig: i32) -> String {
    match sig {
        1 => "SIGHUP".into(),
        2 => "SIGINT".into(),
        3 => "SIGQUIT".into(),
        6 => "SIGABRT".into(),
        9 => "SIGKILL".into(),
        11 => "SIGSEGV".into(),
        13 => "SIGPIPE".into(),
        15 => "SIGTERM".into(),
        n => format!("SIG{n}"),
    }
}

#[cfg(windows)]
mod win {
    #[link(name = "kernel32")]
    extern "system" {
        pub fn GenerateConsoleCtrlEvent(event: u32, group: u32) -> i32;
    }
}

/// Signal claude: interrupt = SIGINT (Windows: CTRL_BREAK to its group, else
/// it is stopped); terminate = SIGTERM (Windows: taskkill); kill = the tree.
fn signal(pid: u32, k: Kill) {
    #[cfg(unix)]
    unsafe {
        match k {
            Kill::Interrupt => {
                libc::kill(pid as i32, libc::SIGINT);
            }
            Kill::Terminate => {
                libc::kill(pid as i32, libc::SIGTERM);
            }
            Kill::Kill => jobs::kill_tree(pid),
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        match k {
            Kill::Interrupt => {
                // Only reaches a process on our console; failing that, stop it
                // (what Node's kill('SIGINT') does on Windows).
                if unsafe { win::GenerateConsoleCtrlEvent(1, pid) } == 0 {
                    jobs::kill_tree(pid);
                }
            }
            Kill::Terminate => {
                let _ = std::process::Command::new("taskkill")
                    .args(["/T", "/PID", &pid.to_string()])
                    .stdout(std::process::Stdio::null())
                    .stderr(std::process::Stdio::null())
                    .creation_flags(0x0800_0000)
                    .status();
            }
            Kill::Kill => jobs::kill_tree(pid),
        }
    }
}

fn meta_path(inner: &Inner, chat: &str) -> PathBuf {
    inner.work_dir.join(".crundi-chats").join(format!("{chat}.json"))
}

fn base_manifest_path(inner: &Inner, chat: &str) -> PathBuf {
    inner.work_dir.join(".crundi-chats").join(format!("{chat}.base.json"))
}

fn write_meta(inner: &Inner, chat: &str, meta: Value) -> Result<()> {
    let p = meta_path(inner, chat);
    std::fs::write(&p, serde_json::to_vec_pretty(&meta)?).with_context(|| format!("writing {}", p.display()))
}

/// Prepare the chat's folder; returns it.
/// A chat's folder was just made from what the server has: its state is
/// noted, so the storage report can say later whether anything was made in
/// it since (storage.rs). Nothing is noted when the folder is too big to
/// walk within the scan's bounds; it then counts as "may hold work".
async fn note_start(inner: &Inner, chat: &str) {
    let (wd, id) = (inner.work_dir.clone(), chat.to_string());
    let state = tokio::task::spawn_blocking(move || crate::storage::state_of(&wd, &id)).await.ok().flatten();
    let path = crate::storage::pulled_path(&inner.work_dir, chat);
    match state {
        Some((print, head)) => {
            let _ = std::fs::write(path, json!({"at": now_ms(), "head": head, "left": 0, "print": print, "start": true}).to_string());
        }
        None => {
            let _ = std::fs::remove_file(path);
        }
    }
}

async fn prepare_chat(inner: &Inner, cell: &ChatCell, spec: &Value, inbox: &mut mpsc::UnboundedReceiver<Value>) -> Result<PathBuf> {
    let wd = &inner.work_dir;
    std::fs::create_dir_all(wd)?;
    let source = match s(spec, "source") {
        "" => "none",
        x => x,
    };
    let project = cell.project.as_str();
    let chat = cell.id.as_str();
    let log = |b: &[u8]| {
        let mut l = cell.prep_log.lock().unwrap();
        l.extend_from_slice(b);
        if l.len() > 16 * 1024 {
            let cut = l.len() - 16 * 1024;
            l.drain(..cut);
        }
    };
    let p = Prep { log: &log, out: &inner.out, kind: "chat", id: chat, tmp_dir: wd.join(".crundi-chats") };
    match source {
        "git" => {
            if project.is_empty() {
                bail!("a git chat needs a project");
            }
            let clone = wd.join(project);
            let wt = wd.join(format!("{project}@{chat}"));
            let branch = format!("pc/{chat}");
            if wt.join(".git").exists() {
                // Resumed: the chat's folder and branch as it left them.
                if !meta_path(inner, chat).exists() {
                    write_meta(inner, chat, json!({"project": project, "source": "git", "dir": wt, "branch": branch}))?;
                }
                return Ok(wt);
            }
            let commit = ensure_commit(&p, spec, &clone, inbox).await?;
            let _ = jobs::git(&p, &clone, &["worktree", "prune"], true).await;
            let wts = wt.to_string_lossy().into_owned();
            let have_branch = jobs::git(&p, &clone, &["rev-parse", "--verify", "-q", &format!("refs/heads/{branch}")], true)
                .await
                .is_ok_and(|(ok, _)| ok);
            let (ok, _) = if have_branch {
                jobs::git(&p, &clone, &["worktree", "add", &wts, &branch], false).await?
            } else {
                jobs::git(&p, &clone, &["worktree", "add", "-b", &branch, &wts, &commit], false).await?
            };
            if !ok {
                bail!("git worktree add failed");
            }
            write_meta(inner, chat, json!({"project": project, "source": "git", "dir": wt, "branch": branch, "base": commit}))?;
            // A branch that was already there may carry commits of an earlier
            // life that were never brought back: only a folder made new from
            // the server's commit is noted as holding nothing.
            if !have_branch {
                note_start(inner, chat).await;
            }
            Ok(wt)
        }
        "copy" => {
            if project.is_empty() {
                bail!("a copy chat needs a project");
            }
            // Its own folder, so jobs and other chats never touch its work.
            let dir = wd.join(format!("{project}@copy-{chat}"));
            let base = base_manifest_path(inner, chat);
            if !base.exists() {
                let shared = wd.join(format!("{project}@copy"));
                if !dir.exists() && shared.is_dir() {
                    // Start from the jobs' copy: only what changed since comes over.
                    let (from, to) = (shared.clone(), dir.clone());
                    match tokio::task::spawn_blocking(move || jobfiles::seed_copy(&from, &to)).await? {
                        Ok(n) => p.note(&format!("seeded {n} files from {}", shared.display())),
                        Err(e) => p.note(&format!("could not seed from {}: {e:#}", shared.display())),
                    }
                }
                prepare_copy(&p, &dir, inbox).await?;
                // What the copy held when the chat began: pulls send what changed since.
                let d = dir.clone();
                let m = tokio::task::spawn_blocking(move || jobfiles::manifest(&d)).await??;
                std::fs::write(&base, serde_json::to_vec(&m)?)?;
                note_start(inner, chat).await;
            }
            write_meta(inner, chat, json!({"project": project, "source": "copy", "dir": dir}))?;
            Ok(dir)
        }
        "none" => {
            let dir = if project.is_empty() { wd.clone() } else { wd.join(project) };
            let dir = if dir.is_dir() { dir } else { wd.clone() };
            write_meta(inner, chat, json!({"project": project, "source": "none", "dir": dir}))?;
            Ok(dir)
        }
        other => bail!("unknown source {other}"),
    }
}

/// Drop any `--mcp-config <x>` the server put in (its paths mean nothing here).
fn claude_args(spec: &Value, mcp: &Path) -> Vec<String> {
    let raw: Vec<String> = spec
        .get("args")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect())
        .unwrap_or_default();
    let mut out = Vec::new();
    let mut it = raw.into_iter();
    while let Some(a) = it.next() {
        if a == "--mcp-config" {
            it.next();
            continue;
        }
        if a.starts_with("--mcp-config=") {
            continue;
        }
        out.push(a);
    }
    // Last, since --mcp-config takes several values.
    out.push("--mcp-config".into());
    out.push(mcp.to_string_lossy().into_owned());
    out
}

fn mcp_config(chat: &str, port: u16, token: &str) -> Value {
    let exe = std::env::current_exe().map(|p| p.to_string_lossy().into_owned()).unwrap_or_else(|_| "crundi-worker".into());
    json!({"mcpServers": {"crundi": {"command": exe,
        "args": ["mcp", "--chat", chat, "--port", port.to_string(), "--token", token]}}})
}

async fn run_chat(
    inner: Arc<Inner>,
    cell: Arc<ChatCell>,
    spec: Value,
    program: Vec<String>,
    mut inbox: mpsc::UnboundedReceiver<Value>,
    stdin_rx: mpsc::UnboundedReceiver<Option<Vec<u8>>>,
    mut kill_rx: mpsc::UnboundedReceiver<Kill>,
) {
    let refuse = |error: String| {
        let inner = inner.clone();
        let cell = cell.clone();
        async move {
            inner.out.send(json!({"type": "chat.refused", "chat": cell.id, "error": error})).await;
            // No streamer runs yet: just drop the record and its files.
            forget(&inner, &cell);
        }
    };
    let prepared = tokio::select! {
        r = prepare_chat(&inner, &cell, &spec, &mut inbox) => r,
        _ = kill_rx.recv() => Err(anyhow!("closed while preparing")),
    };
    let dir = match prepared.and_then(|d| jobs::resolve_cwd(&d, &spec)) {
        Ok(d) => d,
        Err(e) => {
            let log = String::from_utf8_lossy(&cell.prep_log.lock().unwrap()).into_owned();
            let tail: String = log.chars().rev().take(1500).collect::<Vec<_>>().into_iter().rev().collect();
            let mut msg = format!("preparing the folder failed: {e:#}");
            if !tail.trim().is_empty() {
                msg.push_str(&format!("\n{}", tail.trim_end()));
            }
            return refuse(msg).await;
        }
    };
    *cell.dir.lock().unwrap() = Some(dir.clone());

    let claude = PathBuf::from(&program[0]);
    let mut args: Vec<String> = program[1..].to_vec();
    if !cell.shell {
        // The MCP relay for this chat, then the config naming it.
        let listener = match tokio::net::TcpListener::bind(("127.0.0.1", 0)).await {
            Ok(l) => l,
            Err(e) => return refuse(format!("cannot open the MCP relay: {e}")).await,
        };
        let port = listener.local_addr().map(|a| a.port()).unwrap_or(0);
        let token = random_hex(16);
        *cell.relay.lock().unwrap() = Some(tokio::spawn(relay(inner.clone(), cell.id.clone(), token.clone(), listener)));
        let cfg = mcp_config(&cell.id, port, &token);
        if let Err(e) = std::fs::write(&cell.mcp_path, cfg.to_string()) {
            return refuse(format!("cannot write the MCP config: {e}")).await;
        }

        // Resuming a conversation this PC never had: start fresh, and say so.
        args = claude_args(&spec, &cell.mcp_path);
        let resume = s(&spec, "resumeSessionId");
        if !resume.is_empty() {
            let home = claude_home(&spec);
            if !home.as_deref().is_some_and(|h| has_transcript(h, &dir, resume)) {
                args = drop_resume(args);
                inner
                    .out
                    .send(json!({"type": "chat.notice", "chat": cell.id, "text": format!(
                        "{} has no transcript of conversation {resume}, so Claude starts a new conversation there \
                         (earlier messages are not in its context).",
                        inner.pc_name
                    )}))
                    .await;
            }
        }
    }

    let ran = if cell.terminal {
        let pty = spec.get("pty").cloned().unwrap_or(Value::Null);
        let n = |k: &str, d: u16| pty.get(k).and_then(Value::as_u64).map(|x| x.min(1000) as u16).unwrap_or(d);
        run_in_pty(&inner, &cell, &spec, &claude, args, &dir, pty_size(n("cols", 80), n("rows", 24)), stdin_rx, kill_rx).await
    } else {
        run_in_pipes(&inner, &cell, &spec, &claude, args, &dir, stdin_rx, kill_rx).await
    };
    let exit = match ran {
        Ok(exit) => exit,
        Err(e) => return refuse(e).await,
    };
    *cell.spool.lock().unwrap() = None;
    // Dropping the master closes the pty (ends its reader on Windows).
    cell.pty.lock().unwrap().take();
    let _ = cell.stdin.send(None);
    if let Some(h) = cell.relay.lock().unwrap().take() {
        h.abort();
    }
    {
        let mut st = cell.st.lock().unwrap();
        st.exit = Some(exit);
        st.exited_at = Some(Instant::now());
    }
    emit(&inner.events, chat_event(&cell, "ended"));
    cell.bump();
}

/// `{"event":"chat","state":..,"chat","project"}`, plus `"mode":"terminal"` for a terminal.
fn chat_event(cell: &ChatCell, state: &str) -> Value {
    let mut v = json!({"event": "chat", "state": state, "chat": cell.id, "project": cell.project});
    if cell.terminal {
        v["mode"] = json!(if cell.shell { "shell" } else { "terminal" });
    }
    v
}

/// claude has started: tell the server and the app, start streaming.
async fn started(inner: &Arc<Inner>, cell: &Arc<ChatCell>, pid: u32) {
    cell.pid.store(pid, Ordering::SeqCst);
    let mut m = json!({"type": "chat.started", "chat": cell.id, "pid": pid});
    if cell.terminal {
        m["terminal"] = json!(true);
    }
    if cell.shell {
        m["shell"] = json!(true);
    }
    inner.out.send(m).await;
    emit(&inner.events, chat_event(cell, "started"));
    tokio::spawn(stream(inner.clone(), cell.clone()));
}

fn apply_env(spec: &Value, mut set: impl FnMut(&str, &str)) {
    if let Some(env) = spec.get("env").and_then(Value::as_object) {
        for (k, v) in env {
            if let Some(v) = v.as_str() {
                if !k.is_empty() && !k.contains('=') {
                    set(k, v);
                }
            }
        }
    }
}

/// Wait for claude to end, acting on `chat.kill` meanwhile; a terminate is
/// followed by a kill after KILL_GRACE. `interrupt` handles an interrupt.
async fn wait_killing<T>(
    pid: u32,
    kill_rx: &mut mpsc::UnboundedReceiver<Kill>,
    wait: impl std::future::Future<Output = T>,
    interrupt: impl Fn(),
    hard_kill: impl Fn(),
) -> T {
    tokio::pin!(wait);
    let mut kill_at: Option<tokio::time::Instant> = None;
    loop {
        let deadline = kill_at;
        tokio::select! {
            st = &mut wait => return st,
            k = kill_rx.recv() => {
                let Some(k) = k else { continue };
                match k {
                    Kill::Interrupt => interrupt(),
                    Kill::Kill => { signal(pid, k); hard_kill(); }
                    Kill::Terminate => signal(pid, k),
                }
                if k == Kill::Terminate && kill_at.is_none() {
                    kill_at = Some(tokio::time::Instant::now() + KILL_GRACE);
                }
            }
            _ = async { tokio::time::sleep_until(deadline.unwrap()).await }, if deadline.is_some() => {
                signal(pid, Kill::Kill);
                hard_kill();
                kill_at = None;
            }
        }
    }
}

/// claude with its three pipes. Err = it could not start (a refusal).
#[allow(clippy::too_many_arguments)]
async fn run_in_pipes(
    inner: &Arc<Inner>,
    cell: &Arc<ChatCell>,
    spec: &Value,
    claude: &Path,
    args: Vec<String>,
    dir: &Path,
    mut stdin_rx: mpsc::UnboundedReceiver<Option<Vec<u8>>>,
    mut kill_rx: mpsc::UnboundedReceiver<Kill>,
) -> Result<Value, String> {
    let mut c = crate::util::tokio_command(claude);
    c.args(args)
        .current_dir(dir)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    apply_env(spec, |k, v| {
        c.env(k, v);
    });
    #[cfg(unix)]
    c.process_group(0);
    #[cfg(windows)]
    c.creation_flags(0x0800_0000 | 0x0000_0200); // CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP
    let mut child = c.spawn().map_err(|e| format!("could not start {}: {e}", claude.display()))?;
    let pid = child.id().unwrap_or(0);
    started(inner, cell, pid).await;

    // stdout -> spool
    let mut stdout = child.stdout.take().unwrap();
    let (eof_tx, eof_rx) = oneshot::channel::<()>();
    let ocell = cell.clone();
    tokio::spawn(async move {
        let mut buf = vec![0u8; 64 * 1024];
        loop {
            match stdout.read(&mut buf).await {
                Ok(0) | Err(_) => break,
                Ok(n) => ocell.append(&buf[..n]),
            }
        }
        let _ = eof_tx.send(());
    });
    // stderr -> sent as it comes
    let mut stderr = child.stderr.take().unwrap();
    let (ecell, einner) = (cell.clone(), inner.clone());
    tokio::spawn(async move {
        let mut buf = vec![0u8; 64 * 1024];
        loop {
            match stderr.read(&mut buf).await {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let off = ecell.stderr_off.fetch_add(n as u64, Ordering::SeqCst);
                    einner
                        .out
                        .send(json!({"type": "chat.out", "chat": ecell.id, "stream": "stderr", "off": off, "b64": B64.encode(&buf[..n])}))
                        .await;
                }
            }
        }
    });
    // chat.in -> stdin
    let mut stdin = child.stdin.take().unwrap();
    tokio::spawn(async move {
        while let Some(m) = stdin_rx.recv().await {
            let Some(b) = m else { break };
            if stdin.write_all(&b).await.is_err() || stdin.flush().await.is_err() {
                break;
            }
        }
    });

    let status = wait_killing(pid, &mut kill_rx, child.wait(), || signal(pid, Kill::Interrupt), || {}).await;
    let _ = tokio::time::timeout(DRAIN_AFTER_EXIT, eof_rx).await;
    let mut exit = json!({"type": "chat.exit", "chat": cell.id});
    match status {
        Ok(st) => {
            #[cfg(unix)]
            let sig = std::os::unix::process::ExitStatusExt::signal(&st);
            #[cfg(not(unix))]
            let sig: Option<i32> = None;
            let code = match (st.code(), sig) {
                (Some(c), _) => c as i64,
                (None, Some(s)) => 128 + s as i64,
                _ => -1,
            };
            exit["code"] = json!(code);
            if let Some(s) = sig {
                exit["signal"] = json!(signal_name(s));
            }
        }
        Err(e) => {
            exit["code"] = json!(-1);
            exit["error"] = json!(e.to_string());
        }
    }
    Ok(exit)
}

pub(crate) fn pty_size(cols: u16, rows: u16) -> PtySize {
    PtySize { rows: rows.clamp(2, 1000), cols: cols.clamp(2, 1000), pixel_width: 0, pixel_height: 0 }
}

/// A pty command for a found program (Windows: `.cmd`/`.bat` through cmd /C).
fn pty_command(program: &Path) -> CommandBuilder {
    let ext = program.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
    if cfg!(windows) && (ext == "cmd" || ext == "bat") {
        let mut c = CommandBuilder::new("cmd.exe");
        c.arg("/C");
        c.arg(program);
        c
    } else {
        CommandBuilder::new(program)
    }
}

/// A signal number from portable-pty's description of it (strsignal text,
/// "Terminated" on Linux, "Terminated: 15" on macOS).
fn signal_number(desc: &str) -> Option<i32> {
    if let Some(n) = desc.rsplit(|c: char| !c.is_ascii_digit()).next().and_then(|d| d.parse().ok()) {
        return Some(n);
    }
    let d = desc.to_ascii_lowercase();
    [("hangup", 1), ("interrupt", 2), ("quit", 3), ("abort", 6), ("killed", 9), ("segmentation", 11), ("broken pipe", 13), ("terminated", 15)]
        .iter()
        .find(|(name, _)| d.starts_with(name))
        .map(|(_, n)| *n)
}

/// Terminal mode: claude in a pseudo-terminal. Err = it could not start.
#[allow(clippy::too_many_arguments)]
async fn run_in_pty(
    inner: &Arc<Inner>,
    cell: &Arc<ChatCell>,
    spec: &Value,
    claude: &Path,
    args: Vec<String>,
    dir: &Path,
    size: PtySize,
    mut stdin_rx: mpsc::UnboundedReceiver<Option<Vec<u8>>>,
    mut kill_rx: mpsc::UnboundedReceiver<Kill>,
) -> Result<Value, String> {
    let fail = |e: &dyn std::fmt::Display| format!("could not start {} in a terminal: {e}", claude.display());
    let pair = native_pty_system().openpty(size).map_err(|e| fail(&e))?;
    let mut cmd = pty_command(claude);
    cmd.args(&args);
    cmd.cwd(dir);
    if !cfg!(windows) {
        cmd.env("TERM", "xterm-256color");
    }
    apply_env(spec, |k, v| cmd.env(k, v));
    let mut child = pair.slave.spawn_command(cmd).map_err(|e| fail(&e))?;
    drop(pair.slave);
    let pid = child.process_id().unwrap_or(0);
    let killer = Mutex::new(child.clone_killer());
    let mut reader = pair.master.try_clone_reader().map_err(|e| fail(&e))?;
    let mut writer = pair.master.take_writer().map_err(|e| fail(&e))?;
    *cell.pty.lock().unwrap() = Some(pair.master);

    // Keystrokes: a thread owns the writer, so a full pty never blocks the link.
    std::thread::spawn(move || {
        while let Some(Some(b)) = stdin_rx.blocking_recv() {
            if writer.write_all(&b).and_then(|_| writer.flush()).is_err() {
                break;
            }
        }
    });
    // The terminal's bytes -> spool.
    let (eof_tx, eof_rx) = oneshot::channel::<()>();
    let ocell = cell.clone();
    std::thread::spawn(move || {
        let mut buf = vec![0u8; 64 * 1024];
        loop {
            match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => ocell.append(&buf[..n]),
            }
        }
        let _ = eof_tx.send(());
    });
    let (exit_tx, exit_rx) = oneshot::channel();
    std::thread::spawn(move || {
        let _ = exit_tx.send(child.wait());
    });
    started(inner, cell, pid).await;

    let icell = cell.clone();
    let status = wait_killing(
        pid,
        &mut kill_rx,
        exit_rx,
        // Interrupt in a terminal is Ctrl-C, as a person would press it.
        move || {
            let _ = icell.stdin.send(Some(vec![3]));
        },
        || {
            let _ = killer.lock().unwrap().kill();
        },
    )
    .await;
    let _ = tokio::time::timeout(DRAIN_AFTER_EXIT, eof_rx).await;
    let mut exit = json!({"type": "chat.exit", "chat": cell.id});
    match status {
        Ok(Ok(st)) => {
            let sig = st.signal().map(|d| (d.to_string(), signal_number(d)));
            match &sig {
                Some((_, Some(n))) => {
                    exit["code"] = json!(128 + *n as i64);
                    exit["signal"] = json!(signal_name(*n));
                }
                Some((d, None)) => {
                    exit["code"] = json!(st.exit_code() as i64);
                    exit["signal"] = json!(d);
                }
                None => exit["code"] = json!(st.exit_code() as i32 as i64),
            }
        }
        Ok(Err(e)) => {
            exit["code"] = json!(-1);
            exit["error"] = json!(e.to_string());
        }
        Err(_) => {
            exit["code"] = json!(-1);
            exit["error"] = json!("lost track of the process");
        }
    }
    Ok(exit)
}

// ---- resuming a conversation ----

/// The folder name Claude Code keeps a project's transcripts under
/// (`~/.claude/projects/<name>`): every character that is not an ASCII
/// letter or digit becomes '-'.
pub fn claude_project_dir_name(path: &Path) -> String {
    path.to_string_lossy().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect()
}

/// Claude Code's home: CLAUDE_CONFIG_DIR (the chat's env, else ours), else ~/.claude.
fn claude_home(spec: &Value) -> Option<PathBuf> {
    let from_spec = spec.get("env").and_then(|e| e.get("CLAUDE_CONFIG_DIR")).and_then(Value::as_str).filter(|s| !s.is_empty());
    if let Some(d) = from_spec {
        return Some(PathBuf::from(d));
    }
    if let Some(d) = std::env::var_os("CLAUDE_CONFIG_DIR").filter(|d| !d.is_empty()) {
        return Some(PathBuf::from(d));
    }
    dirs::home_dir().map(|h| h.join(".claude"))
}

/// Does Claude Code under `home` have the transcript of `session` for a
/// conversation run in `cwd`? (The folder as given and its real path, since
/// Claude names it after the real one on macOS.)
pub fn has_transcript(home: &Path, cwd: &Path, session: &str) -> bool {
    if session.is_empty() || !session.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return false;
    }
    let projects = home.join("projects");
    let file = format!("{session}.jsonl");
    let mut names = vec![claude_project_dir_name(cwd)];
    if let Ok(real) = std::fs::canonicalize(cwd) {
        let r = real.to_string_lossy().into_owned();
        let r = r.strip_prefix(r"\\?\").unwrap_or(&r).to_string();
        names.push(claude_project_dir_name(Path::new(&r)));
    }
    for name in &names {
        if projects.join(name).join(&file).is_file() {
            return true;
        }
        // Long paths: Claude cuts the name and adds a hash.
        if name.len() > 200 {
            let prefix = &name[..200];
            if let Ok(rd) = std::fs::read_dir(&projects) {
                for e in rd.flatten() {
                    if e.file_name().to_string_lossy().starts_with(prefix) && e.path().join(&file).is_file() {
                        return true;
                    }
                }
            }
        }
    }
    false
}

/// claude's args without `--resume [id]`, `-r [id]`, `--continue`, `-c`, `--fork-session`.
pub fn drop_resume(args: Vec<String>) -> Vec<String> {
    let mut out = Vec::new();
    let mut it = args.into_iter().peekable();
    while let Some(a) = it.next() {
        match a.as_str() {
            "--resume" | "-r" => {
                if it.peek().is_some_and(|n| !n.starts_with('-')) {
                    it.next();
                }
            }
            "--continue" | "-c" | "--fork-session" => {}
            x if x.starts_with("--resume=") => {}
            _ => out.push(a),
        }
    }
    out
}

// ---- the MCP relay (worker side) ----

/// One MCP request over the link; waits (across reconnects) up to WAIT_MCP.
async fn mcp_request(inner: &Inner, mut msg: Value) -> Result<Value, String> {
    let req = format!("m{}", random_hex(8));
    msg["req"] = json!(req);
    let (tx, mut rx) = oneshot::channel();
    let active = Arc::new(AtomicU64::new(0));
    inner.pending.lock().unwrap().insert(req.clone(), Pending { msg: msg.clone(), tx, active: active.clone() });
    if inner.out.connected() {
        inner.out.send(msg).await;
    }
    loop {
        match tokio::time::timeout(WAIT_MCP, &mut rx).await {
            Ok(Ok(v)) => return Ok(v),
            // No answer in all that time, but a file the call names was still
            // on its way within it (a large one takes long): keep waiting.
            Err(_) if now_ms().saturating_sub(active.load(Ordering::SeqCst)) < WAIT_MCP.as_millis() as u64 => continue,
            _ => break,
        }
    }
    inner.pending.lock().unwrap().remove(&req);
    inner.sending.lock().unwrap().remove(&req);
    inner.receiving.lock().unwrap().remove(&req);
    Err(NOT_REACHABLE.into())
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

// ---- files a tool call names: mcp.need -> mcp.file ----
//
// A chat here gives a tool a path (show_image, show_file, ...). The file is
// on this PC, the tool runs on the server, so the server asks for it:
// `mcp.need {req, chat, id, path, from, max, folder?, folderMax?}`. Which tools
// and which arguments is the server's to know; this side only decides whether
// to answer, and it answers for ONE thing only: a path that a call this
// worker's own relay is making right now names in its arguments. Never on a
// bare request.
//
// Answered with `mcp.file {req, id, off, b64, last, size, name, resolved,
// folder?}` pieces, or `mcp.file {req, id, error, ...}`: "missing",
// "unreadable" (detail), "folder", "too-large" (size) or "not-named". The
// size is checked against `max` BEFORE anything is sent. A folder (only when
// the server says one will do) goes as a tar of what is in it. `from` is the
// byte the server already has: after a dropped link it asks again from there.

/// Bytes of a file per `mcp.file` piece.
const FILE_PIECE: usize = 256 * 1024;
/// More files than a folder a tool takes whole would have.
const FOLDER_MAX_FILES: usize = 5000;

/// Do a call's arguments name exactly this path (a string anywhere in them)?
pub fn args_name_path(args: &Value, path: &str) -> bool {
    match args {
        Value::String(x) => !path.is_empty() && x == path,
        Value::Array(a) => a.iter().any(|x| args_name_path(x, path)),
        Value::Object(o) => o.values().any(|x| args_name_path(x, path)),
        _ => false,
    }
}

/// Is this the folder of the widget a `widget_*` call names? No argument
/// spells that folder out: the call gives the widget's id, and its files are
/// in `.crundi/widgets/<id>` at the top of the project, which is the folder
/// claude runs in or some levels above it (`../`, when the chat runs in a
/// sub-folder of the project). Nothing else is ever sent for such a call.
pub fn names_widget_folder(tool: &str, args: &Value, path: &str) -> bool {
    if !tool.starts_with("widget_") {
        return false;
    }
    let Some(id) = args.get("id").and_then(Value::as_str) else { return false };
    let id = id.to_ascii_lowercase();
    let plain = !id.is_empty() && id.len() <= 40 && !id.starts_with('-') && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if !plain {
        return false;
    }
    let mut rest = path;
    while let Some(r) = rest.strip_prefix("../") {
        rest = r;
    }
    rest == format!(".crundi/widgets/{id}")
}

/// A path with its `.` and `..` parts worked out, without asking the disk.
pub fn lexical(p: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for c in p.components() {
        match c {
            std::path::Component::ParentDir => {
                out.pop();
            }
            std::path::Component::CurDir => {}
            other => out.push(other.as_os_str()),
        }
    }
    out
}

/// Where a path a chat named is on this PC: as given when absolute, else in the chat's folder.
pub fn resolve_named(dir: &Path, path: &str) -> PathBuf {
    let p = Path::new(path);
    if p.is_absolute() {
        p.to_path_buf()
    } else {
        dir.join(p)
    }
}

/// Why a named file is not sent.
#[derive(Debug, PartialEq, Eq)]
pub enum FileNo {
    Missing,
    Unreadable(String),
    Folder,
    TooLarge { size: u64, folder: bool },
}

/// What will be sent for a named path.
#[derive(Debug)]
pub struct FilePlan {
    /// The file to read: the named one, or the tar made of a folder.
    pub read: PathBuf,
    pub size: u64,
    /// The name it has on this PC (the folder's, for a folder).
    pub name: String,
    pub folder: bool,
}

fn io_words(e: &std::io::Error) -> String {
    match e.kind() {
        std::io::ErrorKind::PermissionDenied => "permission denied".into(),
        std::io::ErrorKind::NotFound => "no such file".into(),
        _ => e.to_string(),
    }
}

/// The regular files under a folder (relative, `/` between parts, sorted) and their total size.
fn folder_files(dir: &Path) -> std::io::Result<(Vec<String>, u64)> {
    fn walk(base: &Path, rel: &str, out: &mut Vec<String>, total: &mut u64) -> std::io::Result<()> {
        let here = if rel.is_empty() { base.to_path_buf() } else { base.join(rel) };
        let mut names: Vec<_> = std::fs::read_dir(&here)?.collect::<std::io::Result<Vec<_>>>()?;
        names.sort_by_key(|e| e.file_name());
        for e in names {
            let name = e.file_name().to_string_lossy().into_owned();
            let r = if rel.is_empty() { name } else { format!("{rel}/{name}") };
            let t = e.file_type()?;
            if t.is_dir() {
                walk(base, &r, out, total)?;
            } else if t.is_file() {
                *total += e.metadata()?.len();
                out.push(r);
                if out.len() > FOLDER_MAX_FILES {
                    return Err(std::io::Error::other(format!("more than {FOLDER_MAX_FILES} files")));
                }
            }
        }
        Ok(())
    }
    let (mut out, mut total) = (Vec::new(), 0);
    walk(dir, "", &mut out, &mut total)?;
    Ok((out, total))
}

/// Look at what a call named, before a byte of it is sent: there, readable,
/// and within the tool's limit. A folder (when one will do) is packed as a
/// tar at `tar_at`.
pub fn plan_file(abs: &Path, max: u64, folder_ok: bool, folder_max: u64, tar_at: &Path) -> std::result::Result<FilePlan, FileNo> {
    let md = match std::fs::metadata(abs) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Err(FileNo::Missing),
        Err(e) => return Err(FileNo::Unreadable(io_words(&e))),
    };
    let name = abs.file_name().map(|n| n.to_string_lossy().into_owned()).filter(|n| !n.is_empty()).unwrap_or_else(|| "file".into());
    if md.is_dir() {
        if !folder_ok {
            return Err(FileNo::Folder);
        }
        let (files, total) = folder_files(abs).map_err(|e| FileNo::Unreadable(io_words(&e)))?;
        if total > folder_max {
            return Err(FileNo::TooLarge { size: total, folder: true });
        }
        jobfiles::pack_tar(abs, &files, tar_at).map_err(|e| FileNo::Unreadable(format!("{e:#}")))?;
        let size = std::fs::metadata(tar_at).map_err(|e| FileNo::Unreadable(io_words(&e)))?.len();
        return Ok(FilePlan { read: tar_at.to_path_buf(), size, name, folder: true });
    }
    if !md.is_file() {
        return Err(FileNo::Unreadable("not a regular file".into()));
    }
    if md.len() > max {
        return Err(FileNo::TooLarge { size: md.len(), folder: false });
    }
    // Opened here so "permission denied" is said before the first piece, not instead of it.
    std::fs::File::open(abs).map_err(|e| FileNo::Unreadable(io_words(&e)))?;
    Ok(FilePlan { read: abs.to_path_buf(), size: md.len(), name, folder: false })
}

async fn send_named_file(inner: Arc<Inner>, v: Value) {
    let (req, chat, path) = (s(&v, "req").to_string(), s(&v, "chat").to_string(), s(&v, "path").to_string());
    let id = v.get("id").cloned().unwrap_or(Value::Null);
    let from = v.get("from").and_then(Value::as_u64).unwrap_or(0);
    let max = v.get("max").and_then(Value::as_u64).unwrap_or(0);
    let folder_ok = v.get("folder").and_then(Value::as_bool).unwrap_or(false);
    let folder_max = v.get("folderMax").and_then(Value::as_u64).unwrap_or(max);
    let base = json!({"type": "mcp.file", "req": req, "id": id});
    let with = |extra: Value| {
        let mut m = base.clone();
        for (k, x) in extra.as_object().into_iter().flatten() {
            m[k] = x.clone();
        }
        m
    };
    // Only for a call this worker's own relay is making for that chat right
    // now, and only a path that call names: in its arguments, or (a widget
    // tool) the folder of the widget it is about.
    let (active, widget) = {
        let p = inner.pending.lock().unwrap();
        match p.get(&req).filter(|p| s(&p.msg, "type") == "mcp.call" && s(&p.msg, "chat") == chat) {
            Some(p) => {
                let args = p.msg.get("args").unwrap_or(&Value::Null);
                let widget = !args_name_path(args, &path) && names_widget_folder(s(&p.msg, "tool"), args, &path);
                ((args_name_path(args, &path) || widget).then(|| p.active.clone()), widget)
            }
            None => (None, false),
        }
    };
    let Some(active) = active else {
        inner.out.send(with(json!({"error": "not-named"}))).await;
        return;
    };
    // The newest request for this call is the one that sends.
    let turn = {
        let mut g = inner.sending.lock().unwrap();
        let n = g.entry(req.clone()).or_insert(0);
        *n += 1;
        *n
    };
    let mine = |inner: &Inner| inner.sending.lock().unwrap().get(&req).copied() == Some(turn) && inner.pending.lock().unwrap().contains_key(&req);
    let dir = inner.chats.lock().unwrap().get(&chat).and_then(|c| c.dir.lock().unwrap().clone()).unwrap_or_else(|| inner.work_dir.clone());
    let abs = resolve_named(&dir, &path);
    // A widget's folder is found from the chat's folder, upwards: never out
    // of the work folder, however many `..` the server wrote.
    let abs = if widget { lexical(&abs) } else { abs };
    if widget && !abs.starts_with(lexical(&inner.work_dir)) {
        inner.out.send(with(json!({"error": "not-named"}))).await;
        return;
    }
    let resolved = abs.to_string_lossy().into_owned();
    let tar_at = inner.work_dir.join(".crundi-chats").join(format!("up-{}.tar", random_hex(8)));
    active.store(now_ms(), Ordering::SeqCst);
    let (a, t) = (abs.clone(), tar_at.clone());
    let plan = match tokio::task::spawn_blocking(move || plan_file(&a, max, folder_ok, folder_max, &t)).await {
        Ok(Ok(p)) => p,
        Ok(Err(no)) => {
            let _ = std::fs::remove_file(&tar_at);
            let m = match no {
                FileNo::Missing => json!({"error": "missing", "resolved": resolved}),
                FileNo::Unreadable(d) => json!({"error": "unreadable", "detail": d, "resolved": resolved}),
                FileNo::Folder => json!({"error": "folder", "resolved": resolved}),
                FileNo::TooLarge { size, folder } => json!({"error": "too-large", "size": size, "folder": folder, "resolved": resolved,
                    "name": abs.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()}),
            };
            inner.out.send(with(m)).await;
            return;
        }
        Err(e) => {
            inner.out.send(with(json!({"error": "unreadable", "detail": e.to_string(), "resolved": resolved}))).await;
            return;
        }
    };
    let sent = async {
        let mut off = from.min(plan.size);
        loop {
            if !mine(&inner) {
                return Ok(());
            }
            let want = FILE_PIECE.min((plan.size - off) as usize);
            let (read, at) = (plan.read.clone(), off);
            // One piece, read off the async threads.
            let buf = tokio::task::spawn_blocking(move || -> std::io::Result<Vec<u8>> {
                use std::io::{Seek, SeekFrom};
                let mut f = std::fs::File::open(&read)?;
                f.seek(SeekFrom::Start(at))?;
                let mut buf = vec![0u8; want];
                let mut got = 0;
                while got < want {
                    let n = f.read(&mut buf[got..])?;
                    if n == 0 {
                        break;
                    }
                    got += n;
                }
                buf.truncate(got);
                Ok(buf)
            })
            .await
            .map_err(std::io::Error::other)??;
            let got = buf.len();
            // The end, or the file is shorter than it was (the server sees the sizes differ).
            let last = off + got as u64 >= plan.size || got < want;
            let mut m = with(json!({"off": off, "b64": B64.encode(&buf), "last": last, "size": plan.size, "name": plan.name, "resolved": resolved}));
            if plan.folder {
                m["folder"] = json!(true);
            }
            active.store(now_ms(), Ordering::SeqCst);
            // No link: the call is sent again on the next one, and the server asks from where it is.
            if !inner.out.send(m).await || last {
                return Ok::<(), std::io::Error>(());
            }
            off += got as u64;
        }
    }
    .await;
    if plan.folder {
        let _ = std::fs::remove_file(&tar_at);
    }
    if let Err(e) = sent {
        if mine(&inner) {
            inner.out.send(with(json!({"error": "unreadable", "detail": io_words(&e), "resolved": resolved}))).await;
        }
    }
}

// ---- a file a tool's answer names: mcp.give -> mcp.take -> mcp.part -> mcp.kept ----
//
// The other way round (give.rs): the file is on the server, and the chat here
// is about to be told of it. `mcp.give {req, chat, id, slot, name, size}`
// offers it; this side answers `mcp.take {req, id, from}` (the byte it has:
// 0, or more when the same file is offered again after a dropped link) or
// `mcp.take {req, id, error, detail}`: "not-waiting" (no call of that chat is
// waiting on this req), "too-large", "no-room", "bad-name", "unwritable".
// Then `mcp.part {req, id, off, b64, last}` pieces, in order; a piece from
// further on than the next byte is answered with `mcp.take` again. When the
// last is in and the length is what was said: `mcp.kept {req, id, path}`
// (where it is on this PC), else `mcp.kept {req, id, error, detail}`.
// A file that is not whole when the call is answered is removed.
//
// Every piece written is told: `mcp.got {req, id, received}`. The server
// sends no more than a few megabytes past that, so what waits here (the
// pieces queue for this task, and are written off the async threads) is
// bounded by this disk's pace, not by the link's.
//
// A file the slot already holds whole (same name, same length: the server
// offers one it brought before to the slot it went to) is answered with
// `mcp.kept` at once, and nothing is sent.

async fn receive_given(inner: Arc<Inner>, req: String, mut rx: mpsc::UnboundedReceiver<Value>) {
    let mut recv: Option<(Value, crate::give::Recv)> = None;
    while let Some(v) = rx.recv().await {
        let id = v.get("id").cloned().unwrap_or(Value::Null);
        let chat = s(&v, "chat").to_string();
        let say = |kind: &str, extra: Value| {
            let mut m = json!({"type": kind, "req": req, "id": id});
            for (k, x) in extra.as_object().into_iter().flatten() {
                m[k] = x.clone();
            }
            m
        };
        // Only for a call this worker's own relay is waiting on right now
        // (of that chat, when the message says which).
        let active = {
            let p = inner.pending.lock().unwrap();
            p.get(&req).filter(|p| s(&p.msg, "type") == "mcp.call" && (chat.is_empty() || s(&p.msg, "chat") == chat)).map(|p| (p.active.clone(), s(&p.msg, "chat").to_string()))
        };
        let Some((active, call_chat)) = active else {
            if s(&v, "type") == "mcp.give" {
                inner.out.send(say("mcp.take", json!({"error": "not-waiting"}))).await;
            }
            continue;
        };
        // A call that is being given a file is not timed out meanwhile.
        active.store(now_ms(), Ordering::SeqCst);
        if s(&v, "type") == "mcp.give" {
            let (slot, name) = (s(&v, "slot").to_string(), s(&v, "name").to_string());
            let size = v.get("size").and_then(Value::as_u64).unwrap_or(0);
            // The same file again (the link dropped): from the byte this side has.
            if let Some((had_id, r)) = recv.as_ref() {
                if *had_id == id && r.same(&slot, &name, size) {
                    let m = if r.whole() { say("mcp.kept", json!({"path": r.path().to_string_lossy()})) } else { say("mcp.take", json!({"from": r.received})) };
                    inner.out.send(m).await;
                    continue;
                }
            }
            if let Some((_, mut old)) = recv.take() {
                old.abandon();
            }
            // Brought before, and still here: nothing to send.
            if let Some(p) = crate::give::have(&inner.work_dir, &call_chat, &slot, &name, size) {
                inner.out.send(say("mcp.kept", json!({"path": p.to_string_lossy()}))).await;
                continue;
            }
            // (A disk whose room cannot be told is not held against the file.)
            let free = match crate::info::disk_bytes(&inner.work_dir) {
                (0, 0) => u64::MAX,
                (free, _) => free,
            };
            match crate::give::Recv::begin(&inner.work_dir, &call_chat, &slot, &name, size, free) {
                Ok(r) => {
                    recv = Some((id.clone(), r));
                    inner.out.send(say("mcp.take", json!({"from": 0}))).await;
                }
                Err(no) => {
                    let (word, detail) = no.words();
                    inner.out.send(say("mcp.take", json!({"error": word, "detail": detail}))).await;
                }
            }
            continue;
        }
        // A piece.
        if recv.as_ref().map(|(had_id, _)| *had_id != id).unwrap_or(true) {
            continue;
        }
        let Some((had_id, mut r)) = recv.take() else { continue };
        let off = v.get("off").and_then(Value::as_u64).unwrap_or(u64::MAX);
        let last = v.get("last").and_then(Value::as_bool).unwrap_or(false);
        let b64 = s(&v, "b64").to_string();
        // Decoded and written off the async threads (a slow disk must not hold the link's loop up).
        let (mut r, done) = match tokio::task::spawn_blocking(move || {
            let done = match B64.decode(&b64) {
                Ok(data) => r.piece(off, &data, last),
                Err(e) => Err(crate::give::GiveNo::Unwritable(format!("a piece that is not base64: {e}"))),
            };
            (r, done)
        })
        .await
        {
            Ok(x) => x,
            // (The writing task itself failed: the file is given up, the call still gets its answer.)
            Err(e) => {
                inner.out.send(say("mcp.kept", json!({"error": "unwritable", "detail": e.to_string()}))).await;
                continue;
            }
        };
        match done {
            Ok(crate::give::Piece::More) => {
                inner.out.send(say("mcp.got", json!({"received": r.received}))).await;
                recv = Some((had_id, r));
            }
            Ok(crate::give::Piece::Had) => {
                recv = Some((had_id, r));
            }
            Ok(crate::give::Piece::Gap) => {
                inner.out.send(say("mcp.take", json!({"from": r.received}))).await;
                recv = Some((had_id, r));
            }
            Ok(crate::give::Piece::Whole) => {
                inner.out.send(say("mcp.kept", json!({"path": r.path().to_string_lossy()}))).await;
                recv = Some((had_id, r));
            }
            Err(no) => {
                let (word, detail) = no.words();
                r.abandon();
                inner.out.send(say("mcp.kept", json!({"error": word, "detail": detail}))).await;
            }
        }
    }
    // The call is answered (or given up): what is not whole does not stay.
    if let Some((_, mut r)) = recv {
        r.abandon();
    }
}

async fn relay(inner: Arc<Inner>, chat: String, token: String, listener: tokio::net::TcpListener) {
    loop {
        let Ok((sock, addr)) = listener.accept().await else { return };
        if !addr.ip().is_loopback() {
            continue;
        }
        tokio::spawn(relay_conn(inner.clone(), chat.clone(), token.clone(), sock));
    }
}

async fn relay_conn(inner: Arc<Inner>, chat: String, token: String, sock: tokio::net::TcpStream) {
    let (r, mut w) = sock.into_split();
    let mut lines = tokio::io::BufReader::new(r).lines();
    let first = match tokio::time::timeout(Duration::from_secs(10), lines.next_line()).await {
        Ok(Ok(Some(l))) => serde_json::from_str::<Value>(&l).unwrap_or(Value::Null),
        _ => return,
    };
    if s(&first, "token") != token || token.is_empty() {
        let _ = w.write_all(b"{\"ok\":false,\"error\":\"bad token\"}\n").await;
        return;
    }
    if w.write_all(b"{\"ok\":true}\n").await.is_err() {
        return;
    }
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    tokio::spawn(async move {
        while let Some(l) = rx.recv().await {
            if w.write_all(format!("{l}\n").as_bytes()).await.is_err() {
                break;
            }
        }
    });
    while let Ok(Some(line)) = lines.next_line().await {
        let Ok(v) = serde_json::from_str::<Value>(&line) else { continue };
        let (inner, chat, tx) = (inner.clone(), chat.clone(), tx.clone());
        tokio::spawn(async move {
            let id = v.get("id").cloned().unwrap_or(Value::Null);
            let msg = match s(&v, "op") {
                "list" => json!({"type": "mcp.list", "chat": chat}),
                "call" => json!({"type": "mcp.call", "chat": chat, "tool": s(&v, "tool"),
                    "args": v.get("args").cloned().filter(|a| a.is_object()).unwrap_or(json!({}))}),
                op => {
                    let _ = tx.send(json!({"id": id, "error": format!("unknown op {op}")}).to_string());
                    return;
                }
            };
            let reply = match mcp_request(&inner, msg).await {
                Ok(r) => json!({"id": id, "result": r}),
                Err(e) => json!({"id": id, "error": e}),
            };
            let _ = tx.send(reply.to_string());
        });
    }
}

// ---- chat.pull ----
//
// `chat.pull {chat, req, base, have, chunks}` sends the chat's work: for a git
// chat a bundle of its commits and a patch of what is uncommitted, for a copy
// chat a tar of the files it changed.
//
// With cap "pull-preview" the server may also say (all optional):
//   preview: true        do not send anything; answer `chat.preview` with
//                        what a pull would bring (bring.rs fold_rows)
//   leave: [paths]       stay on the PC (a folder has a trailing "/")
//   leaveCaches: true    so do cache folders (bring.rs CACHE_DIRS) ...
//   take: [paths]        ... except these
// and every piece then carries `total` (bytes of everything this pull sends)
// and `count` (its files), so the server can show how far it is.
// `chat.pullCancel {chat, req}` stops a pull that is being sent.

/// A req as the key pulls are known by (it is a string; anything else has none).
fn req_key(req: &Value) -> String {
    req.as_str().unwrap_or("").to_string()
}

fn pull_is_cancelled(inner: &Inner, req: &Value) -> bool {
    let k = req_key(req);
    !k.is_empty() && inner.pull_cancelled.lock().unwrap().contains(&k)
}

async fn pull(inner: &Inner, v: &Value) {
    let chat = s(v, "chat").to_string();
    let req = v.get("req").cloned().unwrap_or(Value::Null);
    let base = s(v, "base").to_string();
    let meta: Option<Value> = valid_name(&chat)
        .then(|| std::fs::read(meta_path(inner, &chat)).ok())
        .flatten()
        .and_then(|b| serde_json::from_slice(&b).ok());
    let source = meta.as_ref().map(|m| s(m, "source").to_string()).unwrap_or_default();
    let dir = meta.as_ref().map(|m| PathBuf::from(s(m, "dir"))).unwrap_or_default();
    // Commits the server already has (newer servers): left out of the bundle.
    let have: Vec<String> = v
        .get("have")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).filter(|x| is_sha(x)).take(16).map(str::to_string).collect())
        .unwrap_or_default();
    // The server takes the patch in numbered pieces (newer servers ask; an
    // older one gets it as one message, as before).
    let chunks = v.get("chunks").and_then(Value::as_bool) == Some(true);
    let leave = crate::bring::Leave::from_msg(v);
    if v.get("preview").and_then(Value::as_bool) == Some(true) {
        let res = match source.as_str() {
            "git" => preview_git(&chat, &base, &have, &dir).await,
            "copy" => preview_copy(inner, &chat, &dir).await,
            "" => Err(anyhow!("this PC does not know chat {chat}")),
            other => Err(anyhow!("a chat with source {other} has nothing to pull")),
        };
        let mut m = match res {
            Ok(m) => m,
            Err(e) => json!({"error": format!("{e:#}")}),
        };
        m["type"] = json!("chat.preview");
        m["chat"] = json!(chat);
        m["req"] = req;
        m["source"] = json!(source);
        inner.out.send(m).await;
        return;
    }
    // Known as a pull before the folder is touched, and never in a folder a
    // cleanup is removing (storage.rs REMOVING: one of the two sees the other).
    struct Pulling<'a>(&'a Inner, String);
    impl Drop for Pulling<'_> {
        fn drop(&mut self) {
            let mut p = self.0.pulling.lock().unwrap();
            if let Some(i) = p.iter().position(|c| c == &self.1) {
                p.remove(i);
            }
        }
    }
    inner.pulling.lock().unwrap().push(chat.clone());
    let _pulling = Pulling(inner, chat.clone());
    // The state of the folder before anything is read: what this pull
    // sends is that state (a file written while it runs makes the folder
    // differ from it afterwards, and so count as work again).
    let began = now_ms();
    let state = if !crate::storage::is_removing(&inner.work_dir, &chat) && valid_name(&chat) && matches!(source.as_str(), "git" | "copy") {
        let (wd, id) = (inner.work_dir.clone(), chat.clone());
        tokio::task::spawn_blocking(move || crate::storage::state_of(&wd, &id)).await.ok().flatten()
    } else {
        None
    };
    // Kept until the server says it has taken this pull in (`chat.pulled`),
    // and only then written as the chat's note: "sent" is not "brought back".
    // In place before the first piece leaves, so the answer cannot overtake it.
    if let (Some((print, head)), false) = (state, req_key(&req).is_empty()) {
        let mut sent = inner.pull_sent.lock().unwrap();
        // (Never many: an answered, failed or cancelled pull removes its own.)
        if sent.len() > 500 {
            sent.clear();
        }
        sent.insert(req_key(&req), (chat.clone(), json!({"at": began, "head": head, "left": leave.leave.len(), "print": print})));
    }
    let res = if crate::storage::is_removing(&inner.work_dir, &chat) {
        Err(anyhow!("this chat's folder is being removed by a cleanup"))
    } else {
        match source.as_str() {
        "git" => pull_git(inner, &chat, &req, &base, &have, chunks, &dir, &leave).await,
        "copy" => pull_copy(inner, &chat, &req, &dir, &leave).await,
        "" => Err(anyhow!("this PC does not know chat {chat}")),
        other => Err(anyhow!("a chat with source {other} has nothing to pull")),
        }
    };
    let cancelled = pull_is_cancelled(inner, &req);
    inner.pull_cancelled.lock().unwrap().remove(&req_key(&req));
    if cancelled {
        // Called off: the server is not waiting for an answer, and takes nothing in.
        inner.pull_sent.lock().unwrap().remove(&req_key(&req));
        return;
    }
    if res.is_err() {
        // Nothing complete was sent: there is nothing for the server to take in.
        inner.pull_sent.lock().unwrap().remove(&req_key(&req));
    }
    if let Err(e) = res {
        let error = format!("{e:#}");
        if source == "copy" {
            inner.out.send(json!({"type": "chat.files", "chat": chat, "req": req, "seq": 0, "b64": "", "last": true, "removed": [], "error": error})).await;
        } else {
            inner.out.send(json!({"type": "chat.patch", "chat": chat, "req": req, "b64": "", "error": error})).await;
        }
    }
}

async fn git_ok(dir: &Path, args: &[&str]) -> Result<Vec<u8>> {
    let (ok, out, err) = git_raw(dir, args).await?;
    if !ok {
        bail!("git {}: {}", args.join(" "), String::from_utf8_lossy(&err).trim());
    }
    Ok(out)
}

/// A full commit id (40 hex digits).
fn is_sha(s: &str) -> bool {
    s.len() == 40 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Send a file as numbered chunks; `extra` goes into every chunk, `last_extra` into the last.
async fn send_chunks(inner: &Inner, path: Option<&Path>, base: Value, last_extra: Value) -> Result<()> {
    let data = match path {
        Some(p) => std::fs::read(p)?,
        None => Vec::new(),
    };
    send_bytes(inner, &data, base, last_extra).await
}

/// Send bytes as numbered chunks of `CHUNK` (one empty chunk when there are none).
/// Stops between chunks when the server has called the pull off.
async fn send_bytes(inner: &Inner, data: &[u8], base: Value, last_extra: Value) -> Result<()> {
    let chunks: Vec<&[u8]> = if data.is_empty() { vec![&[][..]] } else { data.chunks(CHUNK).collect() };
    let n = chunks.len();
    let req = base.get("req").cloned().unwrap_or(Value::Null);
    for (i, c) in chunks.into_iter().enumerate() {
        if pull_is_cancelled(inner, &req) {
            bail!("cancelled");
        }
        let mut m = base.clone();
        m["seq"] = json!(i);
        m["b64"] = json!(B64.encode(c));
        m["last"] = json!(i + 1 == n);
        if i + 1 == n {
            if let Some(o) = last_extra.as_object() {
                for (k, x) in o {
                    m[k] = x.clone();
                }
            }
        }
        if !inner.out.send(m).await {
            bail!("the link dropped while sending");
        }
    }
    Ok(())
}

/// The commits a git pull sends: the branch, and what the server has (`^sha`).
async fn pull_range(dir: &Path, chat: &str, base: &str, have: &[String]) -> Result<(String, String, Vec<String>)> {
    let branch = format!("refs/heads/pc/{chat}");
    let head = String::from_utf8_lossy(&git_ok(dir, &["rev-parse", "--verify", &format!("{branch}^{{commit}}")]).await?)
        .trim()
        .to_string();
    let base_known = !base.is_empty()
        && !base.starts_with('-')
        && git_raw(dir, &["cat-file", "-e", &format!("{base}^{{commit}}")]).await.is_ok_and(|r| r.0);
    // Only what the server lacks: every commit it says it has (and this PC
    // knows) is left out, like the bundle the server sends the other way.
    let mut negs: Vec<String> = Vec::new();
    if base_known {
        negs.push(format!("^{base}"));
    }
    for h in have {
        if h != base && git_raw(dir, &["cat-file", "-e", &format!("{h}^{{commit}}")]).await.is_ok_and(|r| r.0) {
            negs.push(format!("^{h}"));
        }
    }
    Ok((branch, head, negs))
}

/// What is uncommitted in a git chat's folder, with each file's size now.
async fn git_changes(dir: &Path) -> Result<Vec<crate::bring::Entry>> {
    let out = git_ok(dir, &["status", "--porcelain=v1", "-z", "--untracked-files=all"]).await?;
    let mut entries = crate::bring::parse_status(&out);
    for e in entries.iter_mut() {
        if e.status != "removed" {
            e.size = std::fs::symlink_metadata(dir.join(&e.path)).map(|m| m.len()).unwrap_or(0);
        }
    }
    Ok(entries)
}

/// `chat.preview` for a git chat: its commits as one figure, its uncommitted
/// and untracked files one by one.
async fn preview_git(chat: &str, base: &str, have: &[String], dir: &Path) -> Result<Value> {
    let (branch, head, negs) = pull_range(dir, chat, base, have).await?;
    let mut commits = json!({"count": 0, "bytes": Value::Null});
    if head != base && !have.iter().any(|h| *h == head) {
        let mut args = vec!["rev-list", "--count", branch.as_str()];
        args.extend(negs.iter().map(String::as_str));
        let count: u64 = String::from_utf8_lossy(&git_ok(dir, &args).await?).trim().parse().unwrap_or(0);
        commits["count"] = json!(count);
        if count > 0 {
            // About what the bundle will weigh, where this git can say (2.31 and later).
            let mut a = vec!["rev-list", "--objects", "--disk-usage", branch.as_str()];
            a.extend(negs.iter().map(String::as_str));
            if let Ok((true, out, _)) = git_raw(dir, &a).await {
                if let Ok(n) = String::from_utf8_lossy(&out).trim().parse::<u64>() {
                    commits["bytes"] = json!(n);
                }
            }
        }
    }
    let entries = git_changes(dir).await?;
    let (rows, more) = crate::bring::fold_rows(&entries, crate::bring::PREVIEW_ROWS);
    Ok(json!({"head": head, "commits": commits, "rows": rows, "more": more,
        "files": entries.len(), "bytes": entries.iter().map(|e| e.size).sum::<u64>()}))
}

/// What a copy chat changed against what it started from.
async fn copy_changes(inner: &Inner, chat: &str, dir: &Path) -> Result<(Vec<crate::bring::Entry>, Vec<String>)> {
    let base: BTreeMap<String, (u64, String)> = std::fs::read(base_manifest_path(inner, chat))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    let d = dir.to_path_buf();
    let now = tokio::task::spawn_blocking(move || jobfiles::manifest(&d)).await??;
    let changed: Vec<crate::bring::Entry> = now
        .iter()
        .filter(|(k, v)| base.get(*k) != Some(v))
        // A file that came with the copy is the project's (never a cache); one made here is not.
        .map(|(k, v)| crate::bring::Entry { path: k.clone(), size: v.0, status: if base.contains_key(k) { "changed" } else { "added" }, tracked: base.contains_key(k) })
        .collect();
    let removed: Vec<String> = base.keys().filter(|k| !now.contains_key(*k)).cloned().collect();
    Ok((changed, removed))
}

/// `chat.preview` for a copy chat: the files it changed, and those it removed.
async fn preview_copy(inner: &Inner, chat: &str, dir: &Path) -> Result<Value> {
    let (mut entries, removed) = copy_changes(inner, chat, dir).await?;
    let (files, bytes) = (entries.len(), entries.iter().map(|e| e.size).sum::<u64>());
    entries.extend(removed.into_iter().map(|path| crate::bring::Entry { path, size: 0, status: "removed", tracked: true }));
    let (rows, more) = crate::bring::fold_rows(&entries, crate::bring::PREVIEW_ROWS);
    Ok(json!({"commits": Value::Null, "rows": rows, "more": more, "files": files, "bytes": bytes}))
}

#[allow(clippy::too_many_arguments)]
async fn pull_git(inner: &Inner, chat: &str, req: &Value, base: &str, have: &[String], chunks: bool, dir: &Path, leave: &crate::bring::Leave) -> Result<()> {
    let (branch, head, negs) = pull_range(dir, chat, base, have).await?;
    let tmp = inner.work_dir.join(".crundi-chats").join(format!("{chat}-{}.bundle", random_hex(4)));
    // The bundle, made before anything is sent, so the first piece can say how much is coming.
    let mut bundle: Option<&Path> = None;
    if head != base && !have.iter().any(|h| *h == head) {
        let t = tmp.to_string_lossy().into_owned();
        let mut args = vec!["bundle", "create", t.as_str(), branch.as_str()];
        args.extend(negs.iter().map(String::as_str));
        match git_ok(dir, &args).await {
            Ok(_) => bundle = Some(tmp.as_path()),
            // git refuses an empty bundle: one empty last chunk, head == base.
            Err(e) if e.to_string().contains("empty bundle") => {}
            Err(e) => return Err(e),
        }
    }

    // Uncommitted work, new files included: intent-to-add them for the diff,
    // then take that back so the PC's index is as it was. What stays behind
    // is left out of both: an untracked file is not added (so the diff never
    // sees it, and it needs no exclude), a tracked one is excluded from the
    // diff. Only a file git does not track can stay for being in a cache
    // folder; an edit to a tracked file comes wherever it lies.
    let diff = async {
        let untracked = git_ok(dir, &["ls-files", "-z", "-o", "--exclude-standard"]).await?;
        let kept: Vec<u8> = if leave.is_empty() {
            untracked
        } else {
            untracked
                .split(|b| *b == 0)
                .filter(|p| !p.is_empty() && !leave.skips(&String::from_utf8_lossy(p), false))
                .flat_map(|p| p.iter().copied().chain(std::iter::once(0)))
                .collect()
        };
        let (come, left) = crate::bring::split_changes(&git_changes(dir).await?, leave);
        let count = come.len();
        // One call as a rule; several, naming the files that come, when the
        // tracked files left behind would not fit a command line (Windows: 32,767 characters).
        let calls = crate::bring::diff_pathspecs(&come, &left, crate::bring::PATHSPEC_BUDGET);
        let spec_file = inner.work_dir.join(".crundi-chats").join(format!("{chat}-{}.paths", random_hex(4)));
        let added = !kept.is_empty();
        if added {
            std::fs::write(&spec_file, &kept)?;
        }
        let sf = format!("--pathspec-from-file={}", spec_file.to_string_lossy());
        let out = async {
            if added {
                git_ok(dir, &["add", "-N", &sf, "--pathspec-file-nul"]).await?;
            }
            let mut patch: Vec<u8> = Vec::new();
            for specs in &calls {
                let mut args: Vec<&str> = vec!["diff", "--binary", "HEAD"];
                if !specs.is_empty() {
                    args.push("--");
                    args.extend(specs.iter().map(String::as_str));
                }
                patch.extend(git_ok(dir, &args).await?);
            }
            Ok::<Vec<u8>, anyhow::Error>(patch)
        }
        .await;
        if added {
            let _ = git_raw(dir, &["reset", "-q", &sf, "--pathspec-file-nul"]).await;
            let _ = std::fs::remove_file(&spec_file);
        }
        Ok::<(Vec<u8>, usize), anyhow::Error>((out?, count))
    }
    .await;
    let (diff, count) = match diff {
        Ok(d) => d,
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            return Err(e);
        }
    };
    let bundle_bytes = bundle.and_then(|p| std::fs::metadata(p).ok()).map(|m| m.len()).unwrap_or(0);
    let total = bundle_bytes + diff.len() as u64;
    let r = send_chunks(inner, bundle, json!({"type": "chat.bundle", "chat": chat, "req": req, "head": head, "total": total, "count": count}), json!({})).await;
    let _ = std::fs::remove_file(&tmp);
    r?;
    if chunks {
        // In pieces: a big patch (screenshots, binaries) as one message went
        // over the server's message limit and closed the link on every try.
        return send_bytes(inner, &diff, json!({"type": "chat.patch", "chat": chat, "req": req, "total": total, "count": count}), json!({})).await;
    }
    if !inner.out.send(json!({"type": "chat.patch", "chat": chat, "req": req, "b64": B64.encode(&diff)})).await {
        bail!("the link dropped while sending");
    }
    Ok(())
}

async fn pull_copy(inner: &Inner, chat: &str, req: &Value, dir: &Path, leave: &crate::bring::Leave) -> Result<()> {
    let (entries, removed) = copy_changes(inner, chat, dir).await?;
    // What stays behind is simply not packed: it is still changed here, and shows again next time.
    let changed: Vec<String> = entries.into_iter().filter(|e| !leave.skips(&e.path, e.tracked)).map(|e| e.path).collect();
    // A removal that was unticked stays behind too: the server keeps its file, and the row shows again.
    let removed: Vec<String> = removed.into_iter().filter(|p| !leave.skips(p, true)).collect();
    let count = changed.len();
    let tmp = inner.work_dir.join(".crundi-chats").join(format!("{chat}-{}.tar", random_hex(4)));
    let path = if changed.is_empty() {
        None
    } else {
        let (d, t) = (dir.to_path_buf(), tmp.clone());
        tokio::task::spawn_blocking(move || jobfiles::pack_tar(&d, &changed, &t)).await??;
        Some(tmp.as_path())
    };
    let total = path.and_then(|p| std::fs::metadata(p).ok()).map(|m| m.len()).unwrap_or(0);
    let r = send_chunks(inner, path, json!({"type": "chat.files", "chat": chat, "req": req, "total": total, "count": count}), json!({"removed": removed})).await;
    let _ = std::fs::remove_file(&tmp);
    r
}

// ---- chat.sync ----

/// Drops a chat.sync's inbox from `Inner::syncs` when the sync ends.
struct SyncGuard<'a> {
    inner: &'a Inner,
    chat: String,
}

impl Drop for SyncGuard<'_> {
    fn drop(&mut self) {
        self.inner.syncs.lock().unwrap().remove(&self.chat);
    }
}

/// `chat.sync {chat, req, git}`: bring a git chat's folder up to `git.commit`
/// in place (claude may keep running in it). Answers `chat.synced`.
async fn sync(inner: &Inner, v: &Value) {
    let chat = s(v, "chat").to_string();
    let req = v.get("req").cloned().unwrap_or(Value::Null);
    let mut stashed = false;
    let res = sync_git(inner, &chat, &req, v, &mut stashed).await;
    let msg = match res {
        Ok((head, ffwd)) => {
            let short: String = head.chars().take(7).collect();
            emit(&inner.events, json!({"event": "log", "text": format!("synced {chat} to {short}")}));
            json!({"type": "chat.synced", "chat": chat, "req": req, "ok": true, "head": head, "ffwd": ffwd, "stashed": stashed})
        }
        Err((head, e)) => json!({"type": "chat.synced", "chat": chat, "req": req, "ok": false, "head": head,
            "ffwd": false, "stashed": stashed, "error": format!("{e:#}")}),
    };
    inner.out.send(msg).await;
}

async fn head_of(dir: &Path) -> String {
    match git_ok(dir, &["rev-parse", "HEAD"]).await {
        Ok(o) => String::from_utf8_lossy(&o).trim().to_string(),
        Err(_) => String::new(),
    }
}

/// Ok((head, ffwd)); Err((head as it is, why)).
async fn sync_git(inner: &Inner, chat: &str, req: &Value, v: &Value, stashed: &mut bool) -> Result<(String, bool), (String, anyhow::Error)> {
    let fail = |e: anyhow::Error| (String::new(), e);
    let meta: Option<Value> = valid_name(chat)
        .then(|| std::fs::read(meta_path(inner, chat)).ok())
        .flatten()
        .and_then(|b| serde_json::from_slice(&b).ok());
    let Some(meta) = meta else {
        return Err(fail(anyhow!("this PC does not know chat {chat}")));
    };
    if s(&meta, "source") != "git" {
        return Err(fail(anyhow!("not a git chat")));
    }
    let dir = PathBuf::from(s(&meta, "dir"));
    let project = s(&meta, "project").to_string();
    if project.is_empty() || !valid_name(&project) || !dir.join(".git").exists() {
        return Err(fail(anyhow!("the folder of chat {chat} is gone")));
    }
    let clone = inner.work_dir.join(&project);
    let (tx, mut rx) = mpsc::unbounded_channel();
    {
        let mut syncs = inner.syncs.lock().unwrap();
        if syncs.contains_key(chat) {
            return Err(fail(anyhow!("a sync of chat {chat} is already running")));
        }
        syncs.insert(chat.to_string(), tx);
    }
    let _guard = SyncGuard { inner, chat: chat.to_string() };
    let log_buf = Mutex::new(Vec::<u8>::new());
    let log = |b: &[u8]| {
        let mut l = log_buf.lock().unwrap();
        l.extend_from_slice(b);
        if l.len() > 16 * 1024 {
            let cut = l.len() - 16 * 1024;
            l.drain(..cut);
        }
    };
    let p = Prep { log: &log, out: &inner.out, kind: "chat", id: chat, tmp_dir: inner.work_dir.join(".crundi-chats") };
    // The commit into the shared clone (the worktree sees its objects).
    let commit = match ensure_commit(&p, v, &clone, &mut rx).await {
        Ok(c) => c,
        Err(e) => return Err((head_of(&dir).await, e)),
    };
    let r = sync_to(&dir, chat, req, &commit, stashed).await;
    let head = head_of(&dir).await;
    match r {
        Ok(ffwd) => {
            if let Ok(mut m) = serde_json::from_value::<serde_json::Map<String, Value>>(meta) {
                m.insert("base".into(), json!(commit));
                let _ = write_meta(inner, chat, Value::Object(m));
            }
            Ok((head, ffwd))
        }
        Err(e) => Err((head, e)),
    }
}

/// Move the worktree (and its branch `pc/<chat>`) to `commit`: a fast-forward
/// when clean and behind; else stash any work (kept, a backup) and reset.
/// Ignored files (build outputs) are never touched. Returns ffwd.
async fn sync_to(dir: &Path, chat: &str, req: &Value, commit: &str, stashed: &mut bool) -> Result<bool> {
    let branch = format!("pc/{chat}");
    let on_branch = git_raw(dir, &["symbolic-ref", "-q", "HEAD"])
        .await
        .is_ok_and(|(ok, out, _)| ok && String::from_utf8_lossy(&out).trim() == format!("refs/heads/{branch}"));
    let head = head_of(dir).await;
    let dirty = !git_ok(dir, &["status", "--porcelain"]).await?.is_empty();
    if on_branch && head == commit {
        return Ok(false);
    }
    if on_branch && !dirty && !head.is_empty() {
        let ancestor = git_raw(dir, &["merge-base", "--is-ancestor", &head, commit]).await.is_ok_and(|r| r.0);
        if ancestor {
            git_ok(dir, &["merge", "--ff-only", "-q", commit]).await?;
            return Ok(true);
        }
    }
    if dirty {
        let label = format!("crundi-sync {}", req.as_str().map(str::to_string).unwrap_or_else(|| req.to_string()));
        // A stash is a commit: name someone when this PC's git has nobody set.
        let named = git_raw(dir, &["config", "user.email"]).await.is_ok_and(|(ok, out, _)| ok && !out.trim_ascii().is_empty());
        let mut args: Vec<&str> = Vec::new();
        if !named {
            args.extend(["-c", "user.name=Crundi worker", "-c", "user.email=worker@crundi.invalid"]);
        }
        args.extend(["stash", "push", "--include-untracked", "-m", &label]);
        git_ok(dir, &args).await?;
        *stashed = true;
    }
    if on_branch {
        git_ok(dir, &["reset", "-q", "--hard", commit]).await?;
    } else {
        git_ok(dir, &["checkout", "-q", "-B", &branch, commit]).await?;
    }
    Ok(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_path_is_named_only_when_the_call_gives_it() {
        let args = json!({"path": "out/a.png", "caption": "x", "paths": ["b.png", {"path": "/abs/c.png", "caption": "y"}], "n": 3});
        assert!(args_name_path(&args, "out/a.png"));
        assert!(args_name_path(&args, "b.png"));
        assert!(args_name_path(&args, "/abs/c.png"));
        assert!(!args_name_path(&args, "/etc/passwd"));
        assert!(!args_name_path(&args, "a.png"), "the whole string, not a part of one");
        assert!(!args_name_path(&args, ""), "an empty path names nothing");
        assert!(!args_name_path(&json!({}), "x"));
    }

    #[test]
    fn a_relative_path_is_in_the_chat_folder() {
        let dir = Path::new("/work/proj@c1");
        assert_eq!(resolve_named(dir, "out/a.png"), PathBuf::from("/work/proj@c1/out/a.png"));
        assert_eq!(resolve_named(dir, "/tmp/a.png"), PathBuf::from("/tmp/a.png"));
    }

    #[test]
    fn a_file_is_checked_before_anything_is_sent() {
        let d = std::env::temp_dir().join(format!("crundi-plan-{}", random_hex(6)));
        std::fs::create_dir_all(d.join("skill/ref")).unwrap();
        let tar = d.join("t.tar");
        std::fs::write(d.join("a.bin"), vec![1u8; 1000]).unwrap();
        // Within the limit.
        let p = plan_file(&d.join("a.bin"), 1000, false, 0, &tar).unwrap();
        assert_eq!((p.size, p.name.as_str(), p.folder), (1000, "a.bin", false));
        assert_eq!(p.read, d.join("a.bin"));
        // One byte over: refused here, with its size, nothing read.
        assert_eq!(plan_file(&d.join("a.bin"), 999, false, 0, &tar).unwrap_err(), FileNo::TooLarge { size: 1000, folder: false });
        // A sparse 3 GB file is refused by its size alone.
        let big = std::fs::File::create(d.join("big.bin")).unwrap();
        big.set_len(3 * 1024 * 1024 * 1024).unwrap();
        assert_eq!(plan_file(&d.join("big.bin"), 2 * 1024 * 1024 * 1024, false, 0, &tar).unwrap_err(), FileNo::TooLarge { size: 3 * 1024 * 1024 * 1024, folder: false });
        assert_eq!(plan_file(&d.join("nope.bin"), 10, false, 0, &tar).unwrap_err(), FileNo::Missing);
        // A folder where a file is wanted; and where one will do.
        std::fs::write(d.join("skill/SKILL.md"), "---\nname: s\n---\n").unwrap();
        std::fs::write(d.join("skill/ref/notes.md"), "notes").unwrap();
        assert_eq!(plan_file(&d.join("skill"), 10_000, false, 0, &tar).unwrap_err(), FileNo::Folder);
        assert_eq!(plan_file(&d.join("skill"), 10_000, true, 10, &tar).unwrap_err(), FileNo::TooLarge { size: 21, folder: true });
        let p = plan_file(&d.join("skill"), 10_000, true, 10_000, &tar).unwrap();
        assert!(p.folder && p.name == "skill" && p.read == tar && p.size > 0, "{p:?}");
        let mut names: Vec<String> = tar::Archive::new(std::fs::File::open(&tar).unwrap())
            .entries()
            .unwrap()
            .map(|e| e.unwrap().path().unwrap().to_string_lossy().into_owned())
            .collect();
        names.sort();
        assert_eq!(names, ["SKILL.md", "ref/notes.md"], "the folder's contents, by their paths inside it");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            // Not as root: root reads anything.
            if unsafe { libc::geteuid() } != 0 {
                std::fs::write(d.join("secret.bin"), "s").unwrap();
                std::fs::set_permissions(d.join("secret.bin"), std::fs::Permissions::from_mode(0o000)).unwrap();
                assert_eq!(plan_file(&d.join("secret.bin"), 10, false, 0, &tar).unwrap_err(), FileNo::Unreadable("permission denied".into()));
                std::fs::set_permissions(d.join("secret.bin"), std::fs::Permissions::from_mode(0o644)).unwrap();
            }
        }
        std::fs::remove_dir_all(&d).unwrap();
    }
}
