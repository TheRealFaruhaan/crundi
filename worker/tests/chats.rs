//! Phase 4 chats against an in-test websocket server, with a fake `claude`
//! (a shell script that echoes its stdin lines). Unix only (sh scripts).
#![cfg(unix)]

use base64::Engine;
use crundi_worker::config::Config;
use crundi_worker::link::{self, LinkHandle, LinkOptions, Outcome};
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use std::io::Read;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::WebSocketStream;

type Ws = WebSocketStream<TcpStream>;
const KEY: &str = "cw_w0123456789.c2VjcmV0c2VjcmV0";
const B64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;

/// Echoes stdin lines; a SIGINT ends it with 130.
const FAKE_CLAUDE: &str = r#"#!/bin/sh
trap 'echo interrupted; exit 130' INT
echo "fake-claude starting" 1>&2
echo "args: $*"
echo "cwd: $(pwd)"
while IFS= read -r line; do
  echo "got: $line"
done
echo bye
"#;

/// Ignores SIGTERM, so a close has to kill it.
const STUBBORN_CLAUDE: &str = r#"#!/bin/sh
trap '' TERM
echo ready
while true; do sleep 1; done
"#;

fn tmp(name: &str) -> PathBuf {
    let p = std::env::temp_dir().join(format!("cw-chats-{name}-{}", crundi_worker::util::random_hex(6)));
    std::fs::create_dir_all(&p).unwrap();
    p
}

fn script(dir: &Path, name: &str, body: &str) -> PathBuf {
    let bin = dir.join("bin");
    std::fs::create_dir_all(&bin).unwrap();
    let p = bin.join(name);
    std::fs::write(&p, body).unwrap();
    std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
    p
}

async fn server() -> (String, mpsc::UnboundedReceiver<Ws>) {
    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://127.0.0.1:{}", l.local_addr().unwrap().port());
    let (tx, rx) = mpsc::unbounded_channel();
    tokio::spawn(async move {
        while let Ok((s, _)) = l.accept().await {
            let tx = tx.clone();
            tokio::spawn(async move {
                if let Ok(ws) = tokio_tungstenite::accept_async(s).await {
                    let _ = tx.send(ws);
                }
            });
        }
    });
    (url, rx)
}

struct T {
    dir: PathBuf,
    links: mpsc::UnboundedReceiver<Ws>,
    events: mpsc::UnboundedReceiver<Value>,
    h: LinkHandle,
}

/// `claude`: the fake script's body, or None for "not installed".
async fn start(name: &str, claude: Option<&str>) -> T {
    start_with(name, claude, None).await
}

/// `shell`: the program for `command: "shell"` chats.
async fn start_with(name: &str, claude: Option<&str>, shell: Option<Vec<String>>) -> T {
    let dir = tmp(name);
    let (url, links) = server().await;
    let cfg = Config {
        server: Some(url),
        id: Some("w0123456789".into()),
        key: Some(KEY.into()),
        name: Some("pc".into()),
        work_dir: dir.join("work"),
        ..Config::default()
    };
    let mut o = LinkOptions::new("headless", Some(dir.join("config.json")));
    o.backoff_base = Duration::from_millis(50);
    o.backoff_max = Duration::from_millis(200);
    o.shell = shell;
    o.claude = Some(match claude {
        Some(body) => script(&dir, "claude", body),
        None => dir.join("bin/no-claude-here"),
    });
    let (ev_tx, events) = mpsc::unbounded_channel();
    o.events = Some(ev_tx);
    T { dir, links, events, h: link::spawn(cfg, o) }
}

impl T {
    async fn connect(&mut self, settings: Value) -> (Ws, Value) {
        let mut ws = tokio::time::timeout(Duration::from_secs(20), self.links.recv()).await.unwrap().unwrap();
        let hello = recv_type(&mut ws, "hello").await;
        assert!(hello["caps"].as_array().unwrap().iter().any(|c| c == "chats"));
        send(&mut ws, json!({"type": "welcome", "proto": 1, "id": "w0123456789", "name": "pc",
            "server": {"version": "9"}, "caps": ["terminal", "pause", "rename", "jobs", "chats"], "settings": settings})).await;
        (ws, hello)
    }

    async fn quit(self) {
        self.h.ctrl.send(link::Control::Quit).unwrap();
        assert_eq!(self.h.task.await.unwrap(), Outcome::Quit);
        std::fs::remove_dir_all(&self.dir).ok();
    }
}

fn ok_settings() -> Value {
    json!({"allowChats": true, "allowCommands": true, "paused": false})
}

async fn recv(ws: &mut Ws) -> Value {
    loop {
        let m = tokio::time::timeout(Duration::from_secs(30), ws.next())
            .await
            .expect("timed out waiting for a frame")
            .expect("link closed")
            .unwrap();
        if let Message::Text(t) = m {
            return serde_json::from_str(t.as_str()).unwrap();
        }
    }
}

async fn recv_type(ws: &mut Ws, ty: &str) -> Value {
    loop {
        let v = recv(ws).await;
        if v["type"] == ty {
            return v;
        }
        assert_ne!(v["type"], "chat.refused", "refused: {v}");
    }
}

async fn send(ws: &mut Ws, v: Value) {
    ws.send(Message::Text(v.to_string().into())).await.unwrap();
}

fn spawn_msg(chat: &str, extra: Value) -> Value {
    let mut v = json!({"type": "chat.spawn", "chat": chat, "project": "proj",
        "args": ["-p", "--output-format", "stream-json", "--mcp-config", "/server/only.json"],
        "source": "none", "env": {"GREETING": "hi"}});
    for (k, x) in extra.as_object().unwrap() {
        v[k] = x.clone();
    }
    v
}

fn chat_in(chat: &str, text: &str) -> Value {
    json!({"type": "chat.in", "chat": chat, "b64": B64.encode(text)})
}

/// Gather the chat's stdout (by offset) until it contains `needle`; returns
/// the chat.exit if it came first.
async fn stdout_until(ws: &mut Ws, chat: &str, out: &mut Vec<u8>, needle: &str) -> Option<Value> {
    while !String::from_utf8_lossy(out).contains(needle) {
        let v = recv(ws).await;
        if v["chat"] != chat {
            continue;
        }
        match v["type"].as_str().unwrap() {
            "chat.out" if v["stream"] == "stdout" => {
                let off = v["off"].as_u64().unwrap() as usize;
                out.truncate(off.min(out.len()));
                out.resize(off, 0);
                out.extend(B64.decode(v["b64"].as_str().unwrap()).unwrap());
            }
            "chat.exit" => return Some(v),
            "chat.refused" => panic!("refused: {v}"),
            _ => {}
        }
    }
    None
}

async fn exit_of(ws: &mut Ws, chat: &str) -> Value {
    loop {
        let v = recv_type(ws, "chat.exit").await;
        if v["chat"] == chat {
            return v;
        }
    }
}

#[tokio::test]
async fn chat_pipes_kill_and_events() {
    let mut t = start("pipes", Some(FAKE_CLAUDE)).await;
    let (mut ws, hello) = t.connect(ok_settings()).await;
    assert_eq!(hello["chats"], json!([]));
    send(&mut ws, spawn_msg("c1", json!({}))).await;
    let started = recv_type(&mut ws, "chat.started").await;
    assert_eq!(started["chat"], "c1");
    assert!(started["pid"].as_u64().unwrap() > 0);
    let ev = t.events.recv().await.unwrap();
    assert_eq!(ev, json!({"event": "chat", "state": "started", "chat": "c1", "project": "proj"}));

    // stderr comes as it is, stdout by offset.
    let err = recv_type(&mut ws, "chat.out").await;
    let mut out = Vec::new();
    if err["stream"] == "stderr" {
        assert!(String::from_utf8_lossy(&B64.decode(err["b64"].as_str().unwrap()).unwrap()).contains("fake-claude starting"));
    } else {
        out.extend(B64.decode(err["b64"].as_str().unwrap()).unwrap());
    }
    assert!(stdout_until(&mut ws, "c1", &mut out, "cwd: ").await.is_none());
    let text = String::from_utf8_lossy(&out).into_owned();
    // The server's --mcp-config is dropped and ours goes last.
    let mcp = t.dir.join("work/.crundi-chats/c1.mcp.json");
    assert!(text.contains(&format!("args: -p --output-format stream-json --mcp-config {}", mcp.display())), "{text}");
    let cfg: Value = serde_json::from_slice(&std::fs::read(&mcp).unwrap()).unwrap();
    let srv = &cfg["mcpServers"]["crundi"];
    assert_eq!(srv["command"], std::env::current_exe().unwrap().to_string_lossy().as_ref());
    let args: Vec<&str> = srv["args"].as_array().unwrap().iter().map(|a| a.as_str().unwrap()).collect();
    assert_eq!(&args[..3], ["mcp", "--chat", "c1"]);
    assert_eq!(args[3], "--port");
    assert!(args[4].parse::<u16>().unwrap() > 0);
    assert_eq!(args[5], "--token");
    assert_eq!(args[6].len(), 32);

    send(&mut ws, chat_in("c1", "hello there\n")).await;
    assert!(stdout_until(&mut ws, "c1", &mut out, "got: hello there\n").await.is_none());
    assert!(t.dir.join("work/.crundi-chats/c1.out").exists(), "stdout is spooled");

    // A second spawn of a running chat is refused.
    send(&mut ws, spawn_msg("c1", json!({}))).await;
    let r = recv_type(&mut ws, "chat.refused").await;
    assert!(r["error"].as_str().unwrap().contains("already running"), "{r}");

    // close: SIGTERM.
    send(&mut ws, json!({"type": "chat.kill", "chat": "c1"})).await;
    let exit = exit_of(&mut ws, "c1").await;
    assert_eq!(exit["signal"], "SIGTERM", "{exit}");
    assert_eq!(exit["code"], 143);
    let ev = t.events.recv().await.unwrap();
    assert_eq!(ev["state"], "ended");
    // Collected: the spool and the MCP config are gone.
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert!(!t.dir.join("work/.crundi-chats/c1.out").exists());
    assert!(!mcp.exists());
    t.quit().await;
}

#[tokio::test]
async fn chat_survives_a_reconnect_and_attach_resends() {
    let mut t = start("attach", Some(FAKE_CLAUDE)).await;
    let (mut ws, _) = t.connect(ok_settings()).await;
    send(&mut ws, spawn_msg("c2", json!({}))).await;
    recv_type(&mut ws, "chat.started").await;
    send(&mut ws, chat_in("c2", "one\n")).await;
    let mut out = Vec::new();
    stdout_until(&mut ws, "c2", &mut out, "got: one\n").await;
    drop(ws); // the link drops; claude keeps running

    let (mut ws, hello) = t.connect(ok_settings()).await;
    let chats = hello["chats"].as_array().unwrap();
    assert_eq!(chats.len(), 1, "{hello}");
    assert_eq!(chats[0]["chat"], "c2");
    assert_eq!(chats[0]["running"], true);
    assert!(chats[0]["outBytes"].as_u64().unwrap() >= out.len() as u64);
    // stdin delivered on reconnect, then attach from 5.
    send(&mut ws, chat_in("c2", "two\n")).await;
    send(&mut ws, json!({"type": "chat.attach", "chat": "c2", "from": 5})).await;
    let first = loop {
        let v = recv_type(&mut ws, "chat.out").await;
        if v["stream"] == "stdout" {
            break v;
        }
    };
    assert_eq!(first["off"], 5);
    let mut again = out[..5].to_vec();
    again.extend(B64.decode(first["b64"].as_str().unwrap()).unwrap());
    stdout_until(&mut ws, "c2", &mut again, "got: two\n").await;
    let text = String::from_utf8_lossy(&again).into_owned();
    assert!(text.starts_with("args: ") && text.contains("got: one\n"), "{text}");

    // interrupt: SIGINT (the script traps it and exits 130).
    send(&mut ws, json!({"type": "chat.kill", "chat": "c2", "signal": "SIGINT"})).await;
    let exit = exit_of(&mut ws, "c2").await;
    assert_eq!(exit["code"], 130, "{exit}");

    // Gone: hello lists nothing; attach says unknown.
    drop(ws);
    let (mut ws, hello) = t.connect(ok_settings()).await;
    assert_eq!(hello["chats"], json!([]));
    send(&mut ws, json!({"type": "chat.attach", "chat": "c2", "from": 0})).await;
    let e = exit_of(&mut ws, "c2").await;
    assert_eq!(e["unknown"], true);
    t.quit().await;
}

#[tokio::test]
async fn close_kills_a_claude_that_ignores_sigterm() {
    let mut t = start("stubborn", Some(STUBBORN_CLAUDE)).await;
    let (mut ws, _) = t.connect(ok_settings()).await;
    send(&mut ws, spawn_msg("c3", json!({}))).await;
    recv_type(&mut ws, "chat.started").await;
    let mut out = Vec::new();
    stdout_until(&mut ws, "c3", &mut out, "ready").await;
    let at = Instant::now();
    send(&mut ws, json!({"type": "chat.kill", "chat": "c3", "signal": "SIGTERM"})).await;
    let exit = exit_of(&mut ws, "c3").await;
    assert_eq!(exit["signal"], "SIGKILL", "{exit}");
    let took = at.elapsed();
    assert!(took >= Duration::from_secs(4) && took < Duration::from_secs(60), "{took:?}");
    t.quit().await;
}

#[tokio::test]
async fn refused_without_claude_or_when_not_allowed() {
    let mut t = start("missing", None).await;
    let (mut ws, _) = t.connect(ok_settings()).await;
    send(&mut ws, spawn_msg("c4", json!({}))).await;
    let r = recv_type(&mut ws, "chat.refused").await;
    let e = r["error"].as_str().unwrap();
    assert!(e.starts_with("Install Claude Code on pc: curl -fsSL https://claude.ai/install.sh | bash"), "{e}");
    assert!(e.contains("irm https://claude.ai/install.ps1 | iex") && e.contains("sign in"), "{e}");
    send(&mut ws, json!({"type": "settings", "allowChats": false})).await;
    send(&mut ws, spawn_msg("c5", json!({}))).await;
    let r = recv_type(&mut ws, "chat.refused").await;
    assert!(r["error"].as_str().unwrap().contains("not allowed"), "{r}");
    send(&mut ws, json!({"type": "settings", "allowChats": true, "paused": true})).await;
    send(&mut ws, spawn_msg("c6", json!({}))).await;
    let r = recv_type(&mut ws, "chat.refused").await;
    assert!(r["error"].as_str().unwrap().contains("paused"), "{r}");
    t.quit().await;
}

#[test]
fn claude_is_found_on_path_or_where_it_installs() {
    use crundi_worker::chats::find_claude_in;
    let d = tmp("find");
    let p = script(&d, "claude", "#!/bin/sh\n");
    let path = std::env::join_paths([d.join("nothing"), d.join("bin")]).unwrap();
    assert_eq!(find_claude_in(Some(&path), None, None), Some(p.clone()));
    // Not on PATH: ~/.local/bin/claude.
    let home = d.join("home");
    std::fs::create_dir_all(home.join(".local/bin")).unwrap();
    let local = home.join(".local/bin/claude");
    std::fs::copy(&p, &local).unwrap();
    std::fs::set_permissions(&local, std::fs::Permissions::from_mode(0o755)).unwrap();
    let empty = std::ffi::OsString::from(d.join("nothing"));
    assert_eq!(find_claude_in(Some(&empty), Some(&home), None), Some(local));
    if !Path::new("/usr/local/bin/claude").exists() && !Path::new("/opt/homebrew/bin/claude").exists() {
        assert_eq!(find_claude_in(Some(&empty), Some(&d.join("nohome")), None), None);
    }
    std::fs::remove_dir_all(&d).ok();
}

fn git(dir: &Path, args: &[&str]) -> String {
    let out = std::process::Command::new("git")
        .args(["-c", "user.name=t", "-c", "user.email=t@t", "-c", "init.defaultBranch=main", "-c", "core.autocrlf=false"])
        .args(args)
        .current_dir(dir)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

struct Pulled {
    bundle: Vec<u8>,
    head: String,
    patch: Vec<u8>,
}

async fn pull_git(ws: &mut Ws, chat: &str, req: &str, base: &str) -> Pulled {
    send(ws, json!({"type": "chat.pull", "chat": chat, "req": req, "base": base})).await;
    let mut p = Pulled { bundle: Vec::new(), head: String::new(), patch: Vec::new() };
    let mut seq = 0;
    loop {
        let v = recv_type(ws, "chat.bundle").await;
        assert_eq!(v["req"], req);
        assert!(v.get("error").is_none(), "{v}");
        assert_eq!(v["seq"], seq);
        seq += 1;
        p.bundle.extend(B64.decode(v["b64"].as_str().unwrap()).unwrap());
        if v["last"] == true {
            p.head = v["head"].as_str().unwrap().to_string();
            break;
        }
    }
    let v = recv_type(ws, "chat.patch").await;
    assert_eq!(v["req"], req);
    assert!(v.get("error").is_none(), "{v}");
    p.patch = B64.decode(v["b64"].as_str().unwrap()).unwrap();
    p
}

#[tokio::test]
async fn git_chat_pull_gives_a_bundle_and_a_patch() {
    let mut t = start("gitpull", Some(FAKE_CLAUDE)).await;
    let bare = t.dir.join("origin.git");
    let srv = t.dir.join("srv");
    std::fs::create_dir_all(&bare).unwrap();
    std::fs::create_dir_all(&srv).unwrap();
    git(&bare, &["init", "--bare", "-q"]);
    git(&srv, &["init", "-q", "-b", "main"]);
    std::fs::write(srv.join("a.txt"), "one\n").unwrap();
    git(&srv, &["add", "."]);
    git(&srv, &["commit", "-q", "-m", "c1"]);
    let c1 = git(&srv, &["rev-parse", "HEAD"]);
    git(&srv, &["remote", "add", "origin", bare.to_str().unwrap()]);
    git(&srv, &["push", "-q", "origin", "main"]);
    let url = format!("file://{}", bare.display());
    let gitspec = json!({"source": "git", "git": {"url": url, "branch": "main", "commit": c1}});

    let (mut ws, _) = t.connect(ok_settings()).await;
    send(&mut ws, spawn_msg("g1", gitspec.clone())).await;
    recv_type(&mut ws, "chat.started").await;
    let mut out = Vec::new();
    stdout_until(&mut ws, "g1", &mut out, "proj@g1\n").await;
    let wt = t.dir.join("work/proj@g1");
    // macOS reports the temp folder as /private/var/... : compare real paths.
    let canon = std::fs::canonicalize(&wt).unwrap_or_else(|_| wt.clone());
    let said = String::from_utf8_lossy(&out).to_string();
    assert!(said.contains(&format!("cwd: {}", wt.display())) || said.contains(&format!("cwd: {}", canon.display())), "{said}");
    assert_eq!(git(&wt, &["rev-parse", "--abbrev-ref", "HEAD"]), "pc/g1");

    // Claude's work: a commit, a changed tracked file, a new untracked file (binary).
    std::fs::write(wt.join("b.txt"), "committed on the pc\n").unwrap();
    git(&wt, &["add", "b.txt"]);
    git(&wt, &["commit", "-q", "-m", "pc work"]);
    let pc_head = git(&wt, &["rev-parse", "HEAD"]);
    std::fs::write(wt.join("a.txt"), "one\nchanged\n").unwrap();
    std::fs::write(wt.join("new.bin"), [0u8, 1, 2, 255, 0, 10]).unwrap();
    let status_before = git(&wt, &["status", "--porcelain"]);

    let p = pull_git(&mut ws, "g1", "r1", &c1).await;
    assert_eq!(p.head, pc_head);
    assert!(!p.bundle.is_empty());
    // The PC's index is as it was (new.bin still untracked).
    assert_eq!(git(&wt, &["status", "--porcelain"]), status_before);
    assert!(status_before.contains("?? new.bin"), "{status_before}");

    // Apply on a clone of the server's repo at base.
    let check = t.dir.join("check");
    git(&t.dir, &["clone", "-q", srv.to_str().unwrap(), check.to_str().unwrap()]);
    let bundle = t.dir.join("pull.bundle");
    std::fs::write(&bundle, &p.bundle).unwrap();
    git(&check, &["bundle", "verify", "-q", bundle.to_str().unwrap()]);
    git(&check, &["fetch", "-q", bundle.to_str().unwrap(), "refs/heads/pc/g1:refs/heads/from-pc"]);
    assert_eq!(git(&check, &["rev-parse", "from-pc"]), pc_head);
    git(&check, &["checkout", "-q", "from-pc"]);
    let patch = t.dir.join("pull.patch");
    std::fs::write(&patch, &p.patch).unwrap();
    git(&check, &["apply", patch.to_str().unwrap()]);
    assert_eq!(std::fs::read_to_string(check.join("a.txt")).unwrap(), "one\nchanged\n");
    assert_eq!(std::fs::read_to_string(check.join("b.txt")).unwrap(), "committed on the pc\n");
    assert_eq!(std::fs::read(check.join("new.bin")).unwrap(), [0u8, 1, 2, 255, 0, 10]);

    // Nothing new since head: one empty last chunk with head == base.
    let p2 = pull_git(&mut ws, "g1", "r2", &pc_head).await;
    assert!(p2.bundle.is_empty());
    assert_eq!(p2.head, pc_head);
    assert!(!p2.patch.is_empty(), "the uncommitted work is still there");

    // Close and resume: the same folder, branch and uncommitted work.
    send(&mut ws, json!({"type": "chat.kill", "chat": "g1"})).await;
    exit_of(&mut ws, "g1").await;
    send(&mut ws, spawn_msg("g1", gitspec)).await;
    recv_type(&mut ws, "chat.started").await;
    assert_eq!(git(&wt, &["rev-parse", "HEAD"]), pc_head);
    assert_eq!(std::fs::read_to_string(wt.join("a.txt")).unwrap(), "one\nchanged\n");
    send(&mut ws, json!({"type": "chat.kill", "chat": "g1"})).await;
    exit_of(&mut ws, "g1").await;

    // A newer server asks for the patch in pieces (chunks): a big binary the
    // server's old 4 MB message limit could not take comes in several, in order.
    // Incompressible (xorshift), like a screenshot.
    let mut x: u64 = 0x9E37_79B9_7F4A_7C15;
    let big: Vec<u8> = (0..1_500_000)
        .map(|_| {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            (x >> 24) as u8
        })
        .collect();
    std::fs::write(wt.join("shot.png"), &big).unwrap();
    send(&mut ws, json!({"type": "chat.pull", "chat": "g1", "req": "r4", "base": c1, "have": [pc_head], "chunks": true})).await;
    let b = recv_type(&mut ws, "chat.bundle").await;
    // The server said it has pc_head: no commits to send.
    assert_eq!(b["last"], true);
    assert_eq!(b["b64"], "");
    assert_eq!(b["head"], pc_head.as_str());
    let mut patch4 = Vec::new();
    let mut seq = 0;
    loop {
        let v = recv_type(&mut ws, "chat.patch").await;
        assert_eq!(v["req"], "r4");
        assert!(v.get("error").is_none(), "{v}");
        assert_eq!(v["seq"], seq);
        seq += 1;
        patch4.extend(B64.decode(v["b64"].as_str().unwrap()).unwrap());
        if v["last"] == true {
            break;
        }
    }
    assert!(seq >= 3, "the big patch came in {seq} pieces");
    git(&check, &["checkout", "-q", "--", "."]);
    git(&check, &["clean", "-fdq"]);
    std::fs::write(&patch, &patch4).unwrap();
    git(&check, &["apply", "--binary", patch.to_str().unwrap()]);
    assert_eq!(std::fs::read(check.join("shot.png")).unwrap(), big);
    std::fs::remove_file(wt.join("shot.png")).unwrap();

    // Only the commits the server lacks: with pc_head in `have`, a new commit
    // comes in a bundle that needs pc_head and carries just itself.
    std::fs::write(wt.join("c.txt"), "third\n").unwrap();
    git(&wt, &["add", "c.txt"]);
    git(&wt, &["commit", "-q", "-m", "more pc work"]);
    let pc_head2 = git(&wt, &["rev-parse", "HEAD"]);
    send(&mut ws, json!({"type": "chat.pull", "chat": "g1", "req": "r5", "base": c1, "have": [pc_head, "not-a-sha"], "chunks": true})).await;
    let mut bundle5 = Vec::new();
    loop {
        let v = recv_type(&mut ws, "chat.bundle").await;
        bundle5.extend(B64.decode(v["b64"].as_str().unwrap()).unwrap());
        if v["last"] == true {
            assert_eq!(v["head"], pc_head2.as_str());
            break;
        }
    }
    let v = recv_type(&mut ws, "chat.patch").await;
    assert_eq!(v["req"], "r5");
    let b5 = t.dir.join("pull5.bundle");
    std::fs::write(&b5, &bundle5).unwrap();
    let heads = String::from_utf8_lossy(&std::process::Command::new("git").args(["bundle", "verify", b5.to_str().unwrap()]).current_dir(&check).output().unwrap().stderr).to_string()
        + &String::from_utf8_lossy(&std::process::Command::new("git").args(["bundle", "verify", b5.to_str().unwrap()]).current_dir(&check).output().unwrap().stdout);
    assert!(heads.contains(&pc_head), "the bundle needs pc_head (it is not in it): {heads}");
    git(&check, &["fetch", "-q", b5.to_str().unwrap(), "refs/heads/pc/g1:refs/heads/from-pc2"]);
    assert_eq!(git(&check, &["rev-list", "--count", &format!("{pc_head}..from-pc2")]), "1");

    // An unknown chat's pull says so.
    send(&mut ws, json!({"type": "chat.pull", "chat": "nope", "req": "r3", "base": ""})).await;
    let e = recv_type(&mut ws, "chat.patch").await;
    assert!(e["error"].as_str().unwrap().contains("does not know"), "{e}");
    t.quit().await;
}

fn tar_of(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut b = tar::Builder::new(Vec::new());
    for (p, data) in files {
        let mut h = tar::Header::new_gnu();
        h.set_size(data.len() as u64);
        h.set_mode(0o644);
        h.set_cksum();
        b.append_data(&mut h, p, *data).unwrap();
    }
    b.into_inner().unwrap()
}

#[tokio::test]
async fn copy_chat_pull_sends_changed_files_and_removals() {
    let mut t = start("copypull", Some(FAKE_CLAUDE)).await;
    let (mut ws, _) = t.connect(ok_settings()).await;
    send(&mut ws, spawn_msg("k1", json!({"source": "copy"}))).await;
    let m = recv_type(&mut ws, "chat.manifest").await;
    assert_eq!(m["chat"], "k1");
    assert_eq!(m["files"], json!({}));
    let tar = tar_of(&[("a.txt", b"A\n"), ("b.txt", b"B\n"), ("keep.txt", b"K\n")]);
    send(&mut ws, json!({"type": "chat.files", "chat": "k1", "seq": 0, "b64": B64.encode(&tar), "last": true, "removed": []})).await;
    recv_type(&mut ws, "chat.started").await;
    // Each copy chat has its own folder.
    let copy = t.dir.join("work/proj@copy-k1");
    assert_eq!(std::fs::read_to_string(copy.join("a.txt")).unwrap(), "A\n");
    assert!(!t.dir.join("work/proj@copy").exists());

    std::fs::write(copy.join("a.txt"), "A2\n").unwrap();
    std::fs::remove_file(copy.join("b.txt")).unwrap();
    std::fs::create_dir_all(copy.join("sub")).unwrap();
    std::fs::write(copy.join("sub/c.txt"), "C\n").unwrap();
    std::fs::create_dir_all(copy.join("node_modules")).unwrap();
    std::fs::write(copy.join("node_modules/x.js"), "x").unwrap();

    send(&mut ws, json!({"type": "chat.pull", "chat": "k1", "req": "p1", "base": ""})).await;
    let mut data = Vec::new();
    let removed = loop {
        let v = recv_type(&mut ws, "chat.files").await;
        assert_eq!(v["req"], "p1");
        assert!(v.get("error").is_none(), "{v}");
        data.extend(B64.decode(v["b64"].as_str().unwrap()).unwrap());
        if v["last"] == true {
            break v["removed"].clone();
        }
    };
    assert_eq!(removed, json!(["b.txt"]));
    let mut ar = tar::Archive::new(&data[..]);
    let mut got: Vec<(String, String)> = ar
        .entries()
        .unwrap()
        .map(|e| {
            let mut e = e.unwrap();
            let p = e.path().unwrap().to_string_lossy().into_owned();
            let mut s = String::new();
            e.read_to_string(&mut s).unwrap();
            (p, s)
        })
        .collect();
    got.sort();
    assert_eq!(got, [("a.txt".to_string(), "A2\n".to_string()), ("sub/c.txt".to_string(), "C\n".to_string())]);

    // Resumed: the copy is not synced again (the chat's edits stay).
    send(&mut ws, json!({"type": "chat.kill", "chat": "k1"})).await;
    exit_of(&mut ws, "k1").await;
    send(&mut ws, spawn_msg("k1", json!({"source": "copy"}))).await;
    recv_type(&mut ws, "chat.started").await;
    assert_eq!(std::fs::read_to_string(copy.join("a.txt")).unwrap(), "A2\n");
    t.quit().await;
}

// ---- MCP ----

struct Mcp {
    child: tokio::process::Child,
    stdin: tokio::process::ChildStdin,
    out: tokio::io::Lines<tokio::io::BufReader<tokio::process::ChildStdout>>,
}

impl Mcp {
    fn spawn(args: &[String]) -> Mcp {
        let mut child = tokio::process::Command::new(env!("CARGO_BIN_EXE_crundi-worker"))
            .args(args)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        let stdin = child.stdin.take().unwrap();
        let out = tokio::io::BufReader::new(child.stdout.take().unwrap()).lines();
        Mcp { child, stdin, out }
    }

    async fn send(&mut self, v: Value) {
        self.stdin.write_all(format!("{v}\n").as_bytes()).await.unwrap();
    }

    async fn reply(&mut self) -> Value {
        let l = tokio::time::timeout(Duration::from_secs(30), self.out.next_line()).await.expect("no MCP reply").unwrap().unwrap();
        serde_json::from_str(&l).unwrap()
    }

    async fn call(&mut self, id: u64, method: &str, params: Value) -> Value {
        self.send(json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params})).await;
        let r = self.reply().await;
        assert_eq!(r["id"], id, "{r}");
        r
    }
}

/// A fake worker relay: checks the token, answers list and call.
async fn fake_relay(token: &'static str) -> u16 {
    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = l.local_addr().unwrap().port();
    tokio::spawn(async move {
        while let Ok((s, _)) = l.accept().await {
            tokio::spawn(async move {
                let (r, mut w) = s.into_split();
                let mut lines = tokio::io::BufReader::new(r).lines();
                let hello: Value = serde_json::from_str(&lines.next_line().await.unwrap().unwrap()).unwrap();
                if hello["token"] != token {
                    w.write_all(b"{\"ok\":false,\"error\":\"bad token\"}\n").await.unwrap();
                    return;
                }
                assert_eq!(hello["chat"], "c9");
                w.write_all(b"{\"ok\":true}\n").await.unwrap();
                while let Ok(Some(l)) = lines.next_line().await {
                    let v: Value = serde_json::from_str(&l).unwrap();
                    let result = match (v["op"].as_str().unwrap(), v["tool"].as_str().unwrap_or("")) {
                        ("list", _) => json!({"tools": [{"name": "show_image", "inputSchema": {"type": "object"}}]}),
                        (_, "browser_screenshot") => json!({"ok": true, "data": "iVBORw0KGgo="}),
                        (_, "fails") => json!({"ok": false, "error": "no such thing"}),
                        (_, "mixed") => json!({"ok": true, "content": [{"type": "text", "text": "hi"}, {"type": "image", "data": "AAAA", "mimeType": "image/jpeg"}]}),
                        (_, t) => json!({"ok": true, "echo": {"tool": t, "args": v["args"]}}),
                    };
                    w.write_all(format!("{}\n", json!({"id": v["id"], "result": result})).as_bytes()).await.unwrap();
                }
            });
        }
    });
    port
}

#[tokio::test]
async fn mcp_subcommand_against_a_fake_relay() {
    let port = fake_relay("tok").await;
    let args: Vec<String> = ["mcp", "--chat", "c9", "--port", &port.to_string(), "--token", "tok"].iter().map(|s| s.to_string()).collect();
    let mut m = Mcp::spawn(&args);
    let r = m.call(1, "initialize", json!({"protocolVersion": "2024-11-05", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}})).await;
    assert_eq!(r["jsonrpc"], "2.0");
    assert_eq!(r["result"]["protocolVersion"], "2024-11-05");
    assert_eq!(r["result"]["capabilities"], json!({"tools": {}}));
    assert_eq!(r["result"]["serverInfo"]["name"], "crundi");
    m.send(json!({"jsonrpc": "2.0", "method": "notifications/initialized"})).await; // no answer
    let r = m.call(2, "ping", json!({})).await;
    assert_eq!(r["result"], json!({}));
    let r = m.call(3, "tools/list", json!({})).await;
    assert_eq!(r["result"]["tools"][0]["name"], "show_image");
    let r = m.call(4, "tools/call", json!({"name": "browser_screenshot", "arguments": {"key": "k"}})).await;
    assert_eq!(r["result"], json!({"content": [{"type": "image", "data": "iVBORw0KGgo=", "mimeType": "image/png"}]}));
    let r = m.call(5, "tools/call", json!({"name": "fails", "arguments": {}})).await;
    assert_eq!(r["result"], json!({"content": [{"type": "text", "text": "Error: no such thing"}], "isError": true}));
    let r = m.call(6, "tools/call", json!({"name": "mixed"})).await;
    assert_eq!(r["result"]["content"][1]["mimeType"], "image/jpeg");
    let r = m.call(7, "tools/call", json!({"name": "kanban_list", "arguments": {"a": 1}})).await;
    let text = r["result"]["content"][0]["text"].as_str().unwrap();
    assert_eq!(serde_json::from_str::<Value>(text).unwrap(), json!({"ok": true, "echo": {"tool": "kanban_list", "args": {"a": 1}}}));
    assert!(text.starts_with("{\n  \"ok\": true,"), "pretty JSON in insertion order: {text}");
    assert!(r["result"].get("isError").is_none());
    let r = m.call(8, "resources/list", json!({})).await;
    assert_eq!(r["error"]["code"], -32601);
    drop(m.stdin);
    let st = tokio::time::timeout(Duration::from_secs(10), m.child.wait()).await.unwrap().unwrap();
    assert!(st.success());

    // A wrong token: calls fail as MCP errors, not a crash.
    let args: Vec<String> = ["mcp", "--chat", "c9", "--port", &port.to_string(), "--token", "wrong"].iter().map(|s| s.to_string()).collect();
    let mut m = Mcp::spawn(&args);
    let r = m.call(1, "tools/call", json!({"name": "x"})).await;
    assert_eq!(r["result"]["isError"], true);
    assert!(r["result"]["content"][0]["text"].as_str().unwrap().contains("bad token"), "{r}");
}

#[tokio::test]
async fn mcp_relay_end_to_end_survives_a_reconnect() {
    let mut t = start("relay", Some(FAKE_CLAUDE)).await;
    let (mut ws, _) = t.connect(ok_settings()).await;
    send(&mut ws, spawn_msg("m1", json!({}))).await;
    recv_type(&mut ws, "chat.started").await;
    let cfg: Value = serde_json::from_slice(&std::fs::read(t.dir.join("work/.crundi-chats/m1.mcp.json")).unwrap()).unwrap();
    let args: Vec<String> = cfg["mcpServers"]["crundi"]["args"].as_array().unwrap().iter().map(|a| a.as_str().unwrap().to_string()).collect();
    // claude would start the worker binary with these args.
    let mut m = Mcp::spawn(&args);
    let r = m.call(1, "initialize", json!({})).await;
    assert_eq!(r["result"]["serverInfo"]["name"], "crundi");

    m.send(json!({"jsonrpc": "2.0", "id": 2, "method": "tools/list"})).await;
    let list = recv_type(&mut ws, "mcp.list").await;
    assert_eq!(list["chat"], "m1");
    send(&mut ws, json!({"type": "mcp.tools", "req": list["req"], "tools": [{"name": "kanban_list"}]})).await;
    let r = m.reply().await;
    assert_eq!(r["result"]["tools"], json!([{"name": "kanban_list"}]));

    m.send(json!({"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "browser_screenshot", "arguments": {"key": "k1"}}})).await;
    let call = recv_type(&mut ws, "mcp.call").await;
    assert_eq!(call["chat"], "m1");
    assert_eq!(call["tool"], "browser_screenshot");
    assert_eq!(call["args"], json!({"key": "k1"}));
    // The link drops before the answer: the call waits and is sent again.
    drop(ws);
    let (mut ws, _) = t.connect(ok_settings()).await;
    let again = recv_type(&mut ws, "mcp.call").await;
    assert_eq!(again["req"], call["req"]);
    send(&mut ws, json!({"type": "mcp.result", "req": again["req"], "result": {"ok": true, "data": "QUJD"}})).await;
    let r = m.reply().await;
    assert_eq!(r["id"], 3);
    assert_eq!(r["result"]["content"][0], json!({"type": "image", "data": "QUJD", "mimeType": "image/png"}));

    // A wrong token is refused by the relay.
    let mut bad = args.clone();
    *bad.last_mut().unwrap() = "0".repeat(32);
    let mut m2 = Mcp::spawn(&bad);
    let r = m2.call(1, "tools/list", json!({})).await;
    assert!(r["error"]["message"].as_str().unwrap().contains("bad token"), "{r}");
    // Output (and the exit) flow again once the server attaches.
    send(&mut ws, json!({"type": "chat.attach", "chat": "m1", "from": 0})).await;
    send(&mut ws, json!({"type": "chat.kill", "chat": "m1"})).await;
    exit_of(&mut ws, "m1").await;
    t.quit().await;
}

// ---- "bring changes back": what a pull would bring, what stays behind, calling it off ----

/// Everything a pull sends (asked with pieces, as a newer server does):
/// (bundle, patch, files tar, the last message, every `total`/`count` seen).
async fn pull_pieces(ws: &mut Ws, msg: Value) -> (Vec<u8>, Vec<u8>, Vec<u8>, Value, Vec<(u64, u64)>) {
    let req = msg["req"].clone();
    send(ws, msg).await;
    let (mut bundle, mut patch, mut files, mut said) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    loop {
        let v = recv(ws).await;
        let ty = v["type"].as_str().unwrap_or("").to_string();
        if !["chat.bundle", "chat.patch", "chat.files"].contains(&ty.as_str()) || v["req"] != req {
            continue;
        }
        assert!(v.get("error").is_none(), "{v}");
        said.push((v["total"].as_u64().unwrap(), v["count"].as_u64().unwrap()));
        let b = B64.decode(v["b64"].as_str().unwrap()).unwrap();
        match ty.as_str() {
            "chat.bundle" => bundle.extend(b),
            "chat.patch" => patch.extend(b),
            _ => files.extend(b),
        }
        if v["last"] == true && ty != "chat.bundle" {
            return (bundle, patch, files, v, said);
        }
    }
}

fn row<'a>(preview: &'a Value, path: &str) -> &'a Value {
    preview["rows"].as_array().unwrap().iter().find(|r| r["path"] == path).unwrap_or(&Value::Null)
}

#[tokio::test]
async fn a_git_pull_can_be_previewed_and_leave_files_behind() {
    let mut t = start("bringgit", Some(FAKE_CLAUDE)).await;
    let o = origin(&t);
    let (mut ws, hello) = t.connect(ok_settings()).await;
    assert!(hello["caps"].as_array().unwrap().iter().any(|c| c == "pull-preview"), "{hello}");
    let wt = git_chat(&t, &mut ws, &o, "b1").await;

    // Claude's work: a commit, a changed tracked file, new files, a big one, a cache folder.
    std::fs::write(wt.join("b.txt"), "committed on the pc\n").unwrap();
    git(&wt, &["add", "b.txt"]);
    git(&wt, &["commit", "-q", "-m", "pc work"]);
    let pc_head = git(&wt, &["rev-parse", "HEAD"]);
    std::fs::write(wt.join("a.txt"), "one\nchanged\n").unwrap();
    std::fs::write(wt.join("notes.txt"), "new notes\n").unwrap();
    // "100 MB": its size, none of it on the disk.
    std::fs::File::create(wt.join("setup.deb")).unwrap().set_len(100 * 1024 * 1024).unwrap();
    std::fs::create_dir_all(wt.join("web/node_modules/left-pad")).unwrap();
    std::fs::write(wt.join("web/node_modules/left-pad/index.js"), "module.exports = 1;\n").unwrap();
    std::fs::write(wt.join("web/node_modules/left-pad/package.json"), "{}\n").unwrap();
    let status_before = git(&wt, &["status", "--porcelain"]);

    // The preview: nothing is sent, everything is listed.
    send(&mut ws, json!({"type": "chat.pull", "chat": "b1", "req": "pv1", "base": o.c1, "have": [o.c1], "chunks": true, "preview": true})).await;
    let pv = recv_type(&mut ws, "chat.preview").await;
    assert_eq!((pv["req"].as_str(), pv["source"].as_str(), pv["head"].as_str()), (Some("pv1"), Some("git"), Some(pc_head.as_str())), "{pv}");
    assert_eq!(pv["commits"]["count"], 1, "{pv}");
    assert!(pv["commits"]["bytes"].is_null() || pv["commits"]["bytes"].as_u64().unwrap() > 0, "{pv}");
    assert_eq!(row(&pv, "a.txt"), &json!({"path": "a.txt", "size": 12, "status": "changed"}), "{pv}");
    assert_eq!(row(&pv, "notes.txt"), &json!({"path": "notes.txt", "size": 10, "status": "added"}));
    assert_eq!(row(&pv, "setup.deb"), &json!({"path": "setup.deb", "size": 104_857_600u64, "status": "added"}));
    assert_eq!(
        row(&pv, "web/node_modules/"),
        &json!({"path": "web/node_modules/", "dir": true, "cache": true, "files": 2, "size": 23, "status": "added"}),
        "a cache folder is one row: {pv}"
    );
    assert_eq!(pv["rows"].as_array().unwrap().len(), 4, "{pv}");
    assert_eq!((pv["files"].as_u64(), pv["bytes"].as_u64()), (Some(5), Some(104_857_600 + 12 + 10 + 23)), "{pv}");
    assert!(pv["more"].is_null());
    assert_eq!(git(&wt, &["status", "--porcelain"]), status_before, "a preview changes nothing on the PC");

    // The pull, leaving the big file and the caches behind.
    let (bundle, patch, _, _, said) = pull_pieces(&mut ws, json!({"type": "chat.pull", "chat": "b1", "req": "pl1", "base": o.c1, "have": [o.c1],
        "chunks": true, "leave": ["setup.deb"], "leaveCaches": true})).await;
    let text = String::from_utf8_lossy(&patch).into_owned();
    assert!(!bundle.is_empty(), "the commit comes whole");
    assert!(text.contains("notes.txt") && text.contains("+changed"), "{text}");
    assert!(!text.contains("setup.deb") && !text.contains("node_modules"), "what was left behind is not in the patch: {text}");
    assert!(patch.len() < 4096, "and none of the 100 MB travelled ({} bytes)", patch.len());
    // Every piece says how much is coming, and how many files.
    assert!(said.iter().all(|(total, count)| *total == (bundle.len() + patch.len()) as u64 && *count == 2), "{said:?}");
    // It is all still there on the PC, as it was: it shows again next time.
    assert_eq!(git(&wt, &["status", "--porcelain"]), status_before);
    assert_eq!(std::fs::metadata(wt.join("setup.deb")).unwrap().len(), 100 * 1024 * 1024);

    // A cache that was asked for comes; a changed tracked file can stay too.
    let (_, patch, _, _, said) = pull_pieces(&mut ws, json!({"type": "chat.pull", "chat": "b1", "req": "pl2", "base": o.c1, "have": [pc_head],
        "chunks": true, "leave": ["setup.deb", "a.txt"], "leaveCaches": true, "take": ["web/node_modules/"]})).await;
    let text = String::from_utf8_lossy(&patch).into_owned();
    assert!(text.contains("web/node_modules/left-pad/index.js") && text.contains("notes.txt"), "{text}");
    assert!(!text.contains("a.txt") && !text.contains("setup.deb"), "{text}");
    assert_eq!(said.last().unwrap().1, 3, "{said:?}");
    assert_eq!(git(&wt, &["status", "--porcelain"]), status_before);

    send(&mut ws, json!({"type": "chat.kill", "chat": "b1"})).await;
    exit_of(&mut ws, "b1").await;
    t.quit().await;
}

// Seen with a real worker: build/installer.nsh and dist/bundle.js, both tracked
// and edited on the PC, were shown as one "cache" row and left there by every
// automatic pull. And 1,500 files in a node_modules git did not ignore made a
// `git diff` of 106,987 characters, more than Windows takes on a command line.
#[tokio::test]
async fn an_edit_to_a_tracked_file_comes_whatever_its_folder_is_called() {
    let mut t = start("bringtracked", Some(FAKE_CLAUDE)).await;
    let o = origin(&t);
    let (mut ws, _) = t.connect(ok_settings()).await;
    let wt = git_chat(&t, &mut ws, &o, "k1").await;

    // The project tracks files in build/ and dist/ (committed here, so they are tracked on the PC).
    for (p, text) in [("build/installer.nsh", "!define NAME app\n"), ("dist/bundle.js", "v1\n")] {
        std::fs::create_dir_all(wt.join(p).parent().unwrap()).unwrap();
        std::fs::write(wt.join(p), text).unwrap();
    }
    git(&wt, &["add", "-f", "build/installer.nsh", "dist/bundle.js"]);
    git(&wt, &["commit", "-q", "-m", "tracked build files"]);
    let head = git(&wt, &["rev-parse", "HEAD"]);
    // Claude edits both, and a build puts its output beside them; a node_modules nobody ignored.
    std::fs::write(wt.join("build/installer.nsh"), "!define NAME app\n!define EDITED yes\n").unwrap();
    std::fs::write(wt.join("dist/bundle.js"), "v2 edited on the pc\n").unwrap();
    std::fs::write(wt.join("dist/bundle.js.map"), "{}\n").unwrap();
    std::fs::write(wt.join("build/app.exe"), "MZ\n").unwrap();
    for i in 0..1500 {
        let d = wt.join(format!("web/node_modules/some-package-{i:04}/lib"));
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("index.js"), "1;\n").unwrap();
    }
    let status_before = git(&wt, &["status", "--porcelain"]);

    send(&mut ws, json!({"type": "chat.pull", "chat": "k1", "req": "pv", "base": o.c1, "have": [head], "chunks": true, "preview": true})).await;
    let pv = recv_type(&mut ws, "chat.preview").await;
    assert_eq!(row(&pv, "build/installer.nsh"), &json!({"path": "build/installer.nsh", "size": 36, "status": "changed"}), "a tracked file is a row of its own, not a cache: {pv}");
    assert_eq!(row(&pv, "dist/bundle.js")["status"], "changed", "{pv}");
    assert!(row(&pv, "dist/bundle.js").get("cache").is_none());
    assert_eq!(row(&pv, "build/"), &json!({"path": "build/", "dir": true, "cache": true, "files": 1, "size": 3, "status": "added"}), "the cache row holds only what the PC made: {pv}");
    assert_eq!(row(&pv, "dist/")["files"], 1);
    assert_eq!(row(&pv, "web/node_modules/")["files"], 1500);
    assert_eq!(pv["rows"].as_array().unwrap().len(), 5, "{pv}");

    // The automatic pull: caches left, nothing unticked. Both edits come.
    let (_, patch, _, _, said) = pull_pieces(&mut ws, json!({"type": "chat.pull", "chat": "k1", "req": "auto", "base": o.c1, "have": [head],
        "chunks": true, "leave": [], "take": [], "leaveCaches": true})).await;
    let text = String::from_utf8_lossy(&patch).into_owned();
    assert!(text.contains("+!define EDITED yes") && text.contains("+v2 edited on the pc"), "the edits to tracked files come: {text}");
    assert!(!text.contains("bundle.js.map") && !text.contains("app.exe") && !text.contains("node_modules"), "the build output and the dependencies stay: {text}");
    assert_eq!(said.last().unwrap().1, 2, "{said:?}");
    assert_eq!(git(&wt, &["status", "--porcelain"]), status_before, "the PC's index is as it was");

    // Unticked, a tracked file stays like any other (and is the one thing excluded from the diff).
    let (_, patch, _, _, _) = pull_pieces(&mut ws, json!({"type": "chat.pull", "chat": "k1", "req": "left", "base": o.c1, "have": [head],
        "chunks": true, "leave": ["dist/bundle.js"], "take": [], "leaveCaches": true})).await;
    let text = String::from_utf8_lossy(&patch).into_owned();
    assert!(text.contains("installer.nsh") && !text.contains("bundle.js"), "{text}");
    assert_eq!(git(&wt, &["status", "--porcelain"]), status_before);

    send(&mut ws, json!({"type": "chat.kill", "chat": "k1"})).await;
    exit_of(&mut ws, "k1").await;
    t.quit().await;
}

// Seen: an unticked "removed on <PC>" row was removed on the server anyway,
// while the result said it was left.
#[tokio::test]
async fn a_copy_pull_leaves_an_unticked_removal_and_brings_edits_to_the_projects_own_files() {
    let mut t = start("bringremoved", Some(FAKE_CLAUDE)).await;
    let (mut ws, _) = t.connect(ok_settings()).await;
    send(&mut ws, spawn_msg("r1", json!({"source": "copy"}))).await;
    recv_type(&mut ws, "chat.manifest").await;
    // The project itself has a file in a folder named like a cache.
    let tar = tar_of(&[("keep.txt", b"K\n"), ("old.txt", b"O\n"), ("gone.txt", b"G\n"), (".cache/settings.json", b"{}\n")]);
    send(&mut ws, json!({"type": "chat.files", "chat": "r1", "seq": 0, "b64": B64.encode(&tar), "last": true, "removed": []})).await;
    recv_type(&mut ws, "chat.started").await;
    let dir = t.dir.join("work/proj@copy-r1");
    std::fs::remove_file(dir.join("old.txt")).unwrap();
    std::fs::remove_file(dir.join("gone.txt")).unwrap();
    std::fs::write(dir.join(".cache/settings.json"), "{\"edited\": true}\n").unwrap();
    std::fs::write(dir.join(".cache/tmp.bin"), "t\n").unwrap();

    send(&mut ws, json!({"type": "chat.pull", "chat": "r1", "req": "pv", "preview": true})).await;
    let pv = recv_type(&mut ws, "chat.preview").await;
    assert_eq!(row(&pv, ".cache/settings.json"), &json!({"path": ".cache/settings.json", "size": 17, "status": "changed"}), "a file that came with the copy is no cache: {pv}");
    assert_eq!(row(&pv, ".cache/"), &json!({"path": ".cache/", "dir": true, "cache": true, "files": 1, "size": 2, "status": "added"}), "{pv}");
    assert_eq!(row(&pv, "old.txt")["status"], "removed");

    // One removal unticked: it is not sent; the other is. The edit to the project's own file comes.
    let (_, _, files, last, said) = pull_pieces(&mut ws, json!({"type": "chat.pull", "chat": "r1", "req": "p1", "leave": ["old.txt"], "take": [], "leaveCaches": true})).await;
    assert_eq!(last["removed"], json!(["gone.txt"]), "{last}");
    let names: Vec<String> = tar::Archive::new(&files[..]).entries().unwrap().map(|e| e.unwrap().path().unwrap().to_string_lossy().into_owned()).collect();
    assert_eq!(names, [".cache/settings.json"]);
    assert_eq!(said.last().unwrap().1, 1, "{said:?}");
    // A folder unticked covers the removals in it; nothing said, they all come.
    let (_, _, _, last, _) = pull_pieces(&mut ws, json!({"type": "chat.pull", "chat": "r1", "req": "p2", "leaveCaches": true})).await;
    assert_eq!(last["removed"], json!(["gone.txt", "old.txt"]), "{last}");
    // And it shows again in the next preview: it is still removed here.
    send(&mut ws, json!({"type": "chat.pull", "chat": "r1", "req": "pv2", "preview": true})).await;
    assert_eq!(row(&recv_type(&mut ws, "chat.preview").await, "old.txt")["status"], "removed");

    send(&mut ws, json!({"type": "chat.kill", "chat": "r1"})).await;
    exit_of(&mut ws, "r1").await;
    t.quit().await;
}

#[tokio::test]
async fn a_copy_pull_can_be_previewed_leave_files_behind_and_be_called_off() {
    let mut t = start("bringcopy", Some(FAKE_CLAUDE)).await;
    let (mut ws, _) = t.connect(ok_settings()).await;
    send(&mut ws, spawn_msg("c1", json!({"source": "copy"}))).await;
    recv_type(&mut ws, "chat.manifest").await;
    let tar = tar_of(&[("keep.txt", b"K\n"), ("old.txt", b"O\n"), ("edit.txt", b"E\n")]);
    send(&mut ws, json!({"type": "chat.files", "chat": "c1", "seq": 0, "b64": B64.encode(&tar), "last": true, "removed": []})).await;
    recv_type(&mut ws, "chat.started").await;
    let dir = t.dir.join("work/proj@copy-c1");

    // Nothing changed yet: a preview with nothing in it.
    send(&mut ws, json!({"type": "chat.pull", "chat": "c1", "req": "pv0", "preview": true})).await;
    let pv = recv_type(&mut ws, "chat.preview").await;
    assert_eq!((pv["rows"].as_array().unwrap().len(), pv["files"].as_u64(), pv["source"].as_str()), (0, Some(0), Some("copy")), "{pv}");
    assert!(pv["commits"].is_null());

    // Work on the PC: a file edited, one removed, one new, a big one, a cache folder.
    std::fs::write(dir.join("edit.txt"), "E, edited\n").unwrap();
    std::fs::remove_file(dir.join("old.txt")).unwrap();
    std::fs::write(dir.join("new.txt"), "N\n").unwrap();
    std::fs::File::create(dir.join("setup.deb")).unwrap().set_len(100 * 1024 * 1024).unwrap();
    std::fs::create_dir_all(dir.join(".venv/bin")).unwrap();
    std::fs::write(dir.join(".venv/bin/python"), "#!/bin/sh\n").unwrap();
    std::fs::write(dir.join(".venv/pyvenv.cfg"), "home = /usr\n").unwrap();

    send(&mut ws, json!({"type": "chat.pull", "chat": "c1", "req": "pv1", "preview": true})).await;
    let pv = recv_type(&mut ws, "chat.preview").await;
    assert_eq!(row(&pv, "edit.txt"), &json!({"path": "edit.txt", "size": 10, "status": "changed"}), "{pv}");
    assert_eq!(row(&pv, "new.txt"), &json!({"path": "new.txt", "size": 2, "status": "added"}));
    assert_eq!(row(&pv, "old.txt"), &json!({"path": "old.txt", "size": 0, "status": "removed"}));
    assert_eq!(row(&pv, "setup.deb")["size"], 104_857_600u64);
    assert_eq!(row(&pv, ".venv/"), &json!({"path": ".venv/", "dir": true, "cache": true, "files": 2, "size": 22, "status": "added"}), "{pv}");
    assert!(row(&pv, "keep.txt").is_null(), "an unchanged file is not listed");
    assert_eq!((pv["files"].as_u64(), pv["bytes"].as_u64()), (Some(5), Some(104_857_600 + 10 + 2 + 22)), "{pv}");

    // The pull without the big file and the caches: a small tar of the rest.
    let (_, _, files, last, said) = pull_pieces(&mut ws, json!({"type": "chat.pull", "chat": "c1", "req": "pl1", "leave": ["setup.deb"], "leaveCaches": true})).await;
    let mut names: Vec<String> = tar::Archive::new(&files[..]).entries().unwrap().map(|e| e.unwrap().path().unwrap().to_string_lossy().into_owned()).collect();
    names.sort();
    assert_eq!(names, ["edit.txt", "new.txt"]);
    assert_eq!(last["removed"], json!(["old.txt"]));
    assert!(files.len() < 8192 && said.iter().all(|(total, count)| *total == files.len() as u64 && *count == 2), "{said:?}");
    assert!(dir.join("setup.deb").exists() && dir.join(".venv/pyvenv.cfg").exists(), "what stays behind is untouched");
    // Left behind is still changed: it shows again.
    send(&mut ws, json!({"type": "chat.pull", "chat": "c1", "req": "pv2", "preview": true})).await;
    let pv = recv_type(&mut ws, "chat.preview").await;
    assert!(!row(&pv, "setup.deb").is_null() && !row(&pv, ".venv/").is_null(), "{pv}");

    // Called off partway: the PC stops sending. (20 MB of real bytes: more
    // pieces than the link queues. A file of holes packs into a tar of nothing.)
    std::fs::remove_file(dir.join("setup.deb")).unwrap();
    std::fs::write(dir.join("render.bin"), vec![7u8; 20 * 1024 * 1024]).unwrap();
    send(&mut ws, json!({"type": "chat.pull", "chat": "c1", "req": "pl2", "leaveCaches": true})).await;
    let first = recv_type(&mut ws, "chat.files").await;
    assert_eq!((first["seq"].as_u64(), first["last"].as_bool()), (Some(0), Some(false)), "{first}");
    send(&mut ws, json!({"type": "chat.pullCancel", "chat": "c1", "req": "pl2"})).await;
    let (mut pieces, mut ended) = (1, false);
    while let Ok(Some(Ok(m))) = tokio::time::timeout(Duration::from_millis(800), ws.next()).await {
        if let Message::Text(txt) = m {
            let v: Value = serde_json::from_str(txt.as_str()).unwrap();
            if v["type"] == "chat.files" && v["req"] == "pl2" {
                pieces += 1;
                ended |= v["last"] == true;
            }
        }
    }
    assert!(!ended && pieces < 41, "a pull that was called off stops: {pieces} of 41 pieces came, last piece: {ended}");
    let left: Vec<String> = std::fs::read_dir(t.dir.join("work/.crundi-chats")).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).filter(|n| n.ends_with(".tar")).collect();
    assert!(left.is_empty(), "and its tar is removed: {left:?}");
    // The next pull works as ever.
    std::fs::remove_file(dir.join("render.bin")).unwrap();
    let (_, _, files, _, _) = pull_pieces(&mut ws, json!({"type": "chat.pull", "chat": "c1", "req": "pl3", "leaveCaches": true})).await;
    assert_eq!(tar::Archive::new(&files[..]).entries().unwrap().count(), 2);

    send(&mut ws, json!({"type": "chat.kill", "chat": "c1"})).await;
    exit_of(&mut ws, "c1").await;
    t.quit().await;
}

// ---- a tool call names files on this PC: sent when the server asks, and only then ----

/// Ask for one path of a call (`mcp.need`) and collect what comes back: the
/// bytes, every piece's offset, and the last message (or the error message).
async fn need(ws: &mut Ws, req: &Value, id: u64, path: &str, from: u64, max: u64, extra: Value) -> (Vec<u8>, Vec<u64>, Value) {
    let mut m = json!({"type": "mcp.need", "req": req, "chat": "f1", "id": id, "path": path, "from": from, "max": max});
    for (k, x) in extra.as_object().unwrap() {
        m[k] = x.clone();
    }
    send(ws, m).await;
    let (mut bytes, mut offs) = (Vec::new(), Vec::new());
    loop {
        let v = recv_type(ws, "mcp.file").await;
        assert_eq!(v["req"], *req, "{v}");
        if v["id"] != id {
            continue;
        }
        if !v["error"].is_null() {
            return (bytes, offs, v);
        }
        offs.push(v["off"].as_u64().unwrap());
        bytes.extend(B64.decode(v["b64"].as_str().unwrap()).unwrap());
        if v["last"] == true {
            return (bytes, offs, v);
        }
    }
}

#[tokio::test]
async fn files_a_tool_call_names_are_sent_when_the_server_asks() {
    let mut t = start("mcpfiles", Some(FAKE_CLAUDE)).await;
    let (mut ws, hello) = t.connect(ok_settings()).await;
    assert!(hello["caps"].as_array().unwrap().iter().any(|c| c == "mcp-files"), "{hello}");
    // The chat's folder on this PC, with a file made in it; and one elsewhere.
    let proj = t.dir.join("work/proj");
    std::fs::create_dir_all(proj.join("out")).unwrap();
    let data: Vec<u8> = (0..700_000u32).map(|i| (i % 251) as u8).collect();
    std::fs::write(proj.join("out/pic.bin"), &data).unwrap();
    let elsewhere = t.dir.join("elsewhere.txt");
    std::fs::write(&elsewhere, "made on the PC\n").unwrap();
    std::fs::write(proj.join("secret.bin"), "s").unwrap();
    std::fs::set_permissions(proj.join("secret.bin"), std::fs::Permissions::from_mode(0o000)).unwrap();
    let abs = elsewhere.to_str().unwrap().to_string();

    send(&mut ws, spawn_msg("f1", json!({}))).await;
    recv_type(&mut ws, "chat.started").await;
    let cfg: Value = serde_json::from_slice(&std::fs::read(t.dir.join("work/.crundi-chats/f1.mcp.json")).unwrap()).unwrap();
    let args: Vec<String> = cfg["mcpServers"]["crundi"]["args"].as_array().unwrap().iter().map(|a| a.as_str().unwrap().to_string()).collect();
    let mut m = Mcp::spawn(&args);
    m.call(1, "initialize", json!({})).await;
    // What claude would call: a tool, with paths as it knows them here.
    m.send(json!({"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "show_file",
        "arguments": {"path": "out/pic.bin", "paths": [{"path": abs, "caption": "c"}, "missing.bin", "secret.bin", "out"]}}})).await;
    let call = recv_type(&mut ws, "mcp.call").await;
    assert_eq!(call["tool"], "show_file");
    let req = call["req"].clone();
    const MAX: u64 = 1_000_000;

    // A relative path is in the chat's folder; it comes in pieces, in order, under its own name.
    let (bytes, offs, last) = need(&mut ws, &req, 0, "out/pic.bin", 0, MAX, json!({})).await;
    assert_eq!(bytes, data);
    assert_eq!(offs, [0, 262_144, 524_288]);
    assert_eq!((last["size"].as_u64(), last["name"].as_str()), (Some(700_000), Some("pic.bin")), "{last}");
    assert!(last["resolved"].as_str().unwrap().ends_with("work/proj/out/pic.bin"), "{last}");
    // From the byte the server already has (a dropped link costs one piece, not the file).
    let (bytes, offs, _) = need(&mut ws, &req, 0, "out/pic.bin", 262_144, MAX, json!({})).await;
    assert_eq!(bytes, data[262_144..]);
    assert_eq!(offs, [262_144, 524_288]);
    // An absolute path is that path.
    let (bytes, _, last) = need(&mut ws, &req, 1, &abs, 0, MAX, json!({})).await;
    assert_eq!(bytes, b"made on the PC\n");
    assert_eq!(last["name"], "elsewhere.txt");

    // Over the tool's limit: refused HERE, with the size, and not a byte sent.
    let (bytes, _, no) = need(&mut ws, &req, 0, "out/pic.bin", 0, 699_999, json!({})).await;
    assert!(bytes.is_empty());
    assert_eq!((no["error"].as_str(), no["size"].as_u64()), (Some("too-large"), Some(700_000)), "{no}");
    // Not there; not readable.
    let (_, _, no) = need(&mut ws, &req, 2, "missing.bin", 0, MAX, json!({})).await;
    assert_eq!(no["error"], "missing", "{no}");
    assert!(no["resolved"].as_str().unwrap().ends_with("work/proj/missing.bin"), "{no}");
    if unsafe { libc::geteuid() } != 0 {
        let (_, _, no) = need(&mut ws, &req, 3, "secret.bin", 0, MAX, json!({})).await;
        assert_eq!((no["error"].as_str(), no["detail"].as_str()), (Some("unreadable"), Some("permission denied")), "{no}");
    }
    // A folder: only when the server says one will do, and then as a tar of what is in it.
    let (_, _, no) = need(&mut ws, &req, 4, "out", 0, MAX, json!({})).await;
    assert_eq!(no["error"], "folder", "{no}");
    let (tar, _, last) = need(&mut ws, &req, 4, "out", 0, MAX, json!({"folder": true, "folderMax": MAX})).await;
    assert_eq!((last["folder"].as_bool(), last["name"].as_str()), (Some(true), Some("out")), "{last}");
    let names: Vec<String> = tar::Archive::new(&tar[..]).entries().unwrap().map(|e| e.unwrap().path().unwrap().to_string_lossy().into_owned()).collect();
    assert_eq!(names, ["pic.bin"]);
    let (_, _, no) = need(&mut ws, &req, 4, "out", 0, MAX, json!({"folder": true, "folderMax": 100})).await;
    assert_eq!((no["error"].as_str(), no["folder"].as_bool(), no["size"].as_u64()), (Some("too-large"), Some(true), Some(700_000)), "{no}");

    // A path this call does not name is never sent, whatever asks for it.
    std::fs::write(t.dir.join("private.txt"), "not for the server").unwrap();
    let private = t.dir.join("private.txt").to_str().unwrap().to_string();
    let (bytes, _, no) = need(&mut ws, &req, 9, &private, 0, MAX, json!({})).await;
    assert!(bytes.is_empty());
    assert_eq!(no["error"], "not-named", "{no}");

    // The link drops while a file is on its way: the call is sent again on
    // the new link, and the file carries on from where the server has it.
    send(&mut ws, json!({"type": "mcp.need", "req": req, "chat": "f1", "id": 0, "path": "out/pic.bin", "from": 0, "max": MAX})).await;
    let first = recv_type(&mut ws, "mcp.file").await;
    assert_eq!(first["off"], 0);
    let mut have = B64.decode(first["b64"].as_str().unwrap()).unwrap();
    drop(ws);
    let (mut ws, _) = t.connect(ok_settings()).await;
    let again = recv_type(&mut ws, "mcp.call").await;
    assert_eq!(again["req"], req, "the same call, not a second one");
    let (rest, offs, _) = need(&mut ws, &req, 0, "out/pic.bin", have.len() as u64, MAX, json!({})).await;
    assert_eq!(offs[0], have.len() as u64);
    have.extend(rest);
    assert_eq!(have, data, "the pieces before and after the drop make the file");

    // The answer ends the call, once; after it nothing is sent for it any more.
    send(&mut ws, json!({"type": "mcp.result", "req": req, "result": {"ok": true, "shown": 2}})).await;
    let r = m.reply().await;
    assert_eq!(r["id"], 2);
    assert!(r["result"]["content"][0]["text"].as_str().unwrap().contains("\"shown\": 2"), "{r}");
    let (bytes, _, no) = need(&mut ws, &req, 0, "out/pic.bin", 0, MAX, json!({})).await;
    assert!(bytes.is_empty());
    assert_eq!(no["error"], "not-named", "a call that is over names nothing: {no}");

    std::fs::set_permissions(proj.join("secret.bin"), std::fs::Permissions::from_mode(0o644)).unwrap();
    // Output (and the exit) flow again once the server attaches after the reconnect.
    send(&mut ws, json!({"type": "chat.attach", "chat": "f1", "from": 0})).await;
    send(&mut ws, json!({"type": "chat.kill", "chat": "f1"})).await;
    exit_of(&mut ws, "f1").await;
    t.quit().await;
}

// ---- the server could not send the project: the chat is refused at once, with its reason ----

#[tokio::test]
async fn a_copy_the_server_could_not_send_refuses_the_chat_at_once() {
    let mut t = start("copyerr", Some(FAKE_CLAUDE)).await;
    let (mut ws, _) = t.connect(ok_settings()).await;
    send(&mut ws, spawn_msg("e1", json!({"source": "copy"}))).await;
    recv_type(&mut ws, "chat.manifest").await;
    let tar = tar_of(&[("a.txt", b"A\n")]);
    let began = std::time::Instant::now();
    send(&mut ws, json!({"type": "chat.files", "chat": "e1", "seq": 0, "b64": B64.encode(&tar[..512]), "last": false})).await;
    send(&mut ws, json!({"type": "chat.files", "chat": "e1", "seq": 1, "b64": "", "last": true,
        "error": "Could not copy the project to this PC: data/db.sqlite: permission denied"})).await;
    let r = recv_type(&mut ws, "chat.refused").await;
    assert_eq!(r["chat"], "e1");
    let error = r["error"].as_str().unwrap_or("");
    assert!(
        error.starts_with("preparing the folder failed: ") && error.contains("Could not copy the project to this PC: data/db.sqlite: permission denied"),
        "the server's reason, naming the file: {error}"
    );
    assert!(began.elapsed() < Duration::from_secs(120), "at once, not after the 10-minute wait: {:?}", began.elapsed());
    assert!(!t.dir.join("work/proj@copy-e1/a.txt").exists(), "a broken stream is not unpacked");

    // A copy that left files out still starts the chat.
    send(&mut ws, spawn_msg("e2", json!({"source": "copy"}))).await;
    recv_type(&mut ws, "chat.manifest").await;
    send(&mut ws, json!({"type": "chat.files", "chat": "e2", "seq": 0, "b64": B64.encode(&tar), "last": true, "removed": [],
        "skipped": [{"path": "secret.toml", "reason": "permission denied"}], "skippedCount": 1})).await;
    recv_type(&mut ws, "chat.started").await;
    assert_eq!(std::fs::read_to_string(t.dir.join("work/proj@copy-e2/a.txt")).unwrap(), "A\n");
    send(&mut ws, json!({"type": "chat.kill", "chat": "e2"})).await;
    exit_of(&mut ws, "e2").await;
    t.quit().await;
}

// ---- copy chats get their own folder, seeded from the jobs' copy ----

#[tokio::test]
async fn a_copy_chat_is_seeded_from_the_shared_copy() {
    let mut t = start("seed", Some(FAKE_CLAUDE)).await;
    let shared = t.dir.join("work/proj@copy");
    std::fs::create_dir_all(shared.join("src")).unwrap();
    std::fs::write(shared.join("src/lib.txt"), "shared\n").unwrap();
    std::fs::create_dir_all(shared.join("node_modules")).unwrap();
    std::fs::write(shared.join("node_modules/big.js"), "x").unwrap();
    let (mut ws, _) = t.connect(ok_settings()).await;
    send(&mut ws, spawn_msg("s1", json!({"source": "copy"}))).await;
    let m = recv_type(&mut ws, "chat.manifest").await;
    // What the shared copy had is already there: the server sends only changes.
    let files = m["files"].as_object().unwrap();
    assert_eq!(files.keys().collect::<Vec<_>>(), ["src/lib.txt"], "{m}");
    let tar = tar_of(&[("new.txt", b"N\n")]);
    send(&mut ws, json!({"type": "chat.files", "chat": "s1", "seq": 0, "b64": B64.encode(&tar), "last": true, "removed": []})).await;
    recv_type(&mut ws, "chat.started").await;
    let own = t.dir.join("work/proj@copy-s1");
    assert_eq!(std::fs::read_to_string(own.join("src/lib.txt")).unwrap(), "shared\n");
    assert_eq!(std::fs::read_to_string(own.join("new.txt")).unwrap(), "N\n");
    assert!(!own.join("node_modules").exists(), "build folders are not seeded");
    assert!(!shared.join("new.txt").exists(), "the shared copy is untouched");
    let mut out = Vec::new();
    stdout_until(&mut ws, "s1", &mut out, "proj@copy-s1").await;
    send(&mut ws, json!({"type": "chat.kill", "chat": "s1"})).await;
    exit_of(&mut ws, "s1").await;
    t.quit().await;
}

// ---- terminal mode ----

/// Reports the terminal's size; echoes lines with the size at that moment.
const TTY_CLAUDE: &str = r#"#!/bin/sh
echo "args: $*"
echo "size: $(stty size)"
echo "term: $TERM greeting: $GREETING"
while IFS= read -r line; do
  echo "got: $line size: $(stty size)"
done
"#;

#[tokio::test]
async fn terminal_mode_runs_claude_in_a_pty() {
    let mut t = start("pty", Some(TTY_CLAUDE)).await;
    let (mut ws, _) = t.connect(ok_settings()).await;
    send(&mut ws, spawn_msg("p1", json!({"pty": {"cols": 100, "rows": 30}}))).await;
    let started = recv_type(&mut ws, "chat.started").await;
    assert_eq!(started["terminal"], true);
    let ev = t.events.recv().await.unwrap();
    assert_eq!(ev, json!({"event": "chat", "state": "started", "chat": "p1", "project": "proj", "mode": "terminal"}));
    let mut out = Vec::new();
    assert!(stdout_until(&mut ws, "p1", &mut out, "greeting: hi").await.is_none());
    let text = String::from_utf8_lossy(&out).into_owned();
    assert!(text.contains("size: 30 100"), "{text}");
    assert!(text.contains("term: xterm-256color"), "{text}");
    assert!(text.contains("--mcp-config"), "the MCP config is given: {text}");
    assert!(t.dir.join("work/.crundi-chats/p1.mcp.json").exists());

    send(&mut ws, json!({"type": "chat.resize", "chat": "p1", "cols": 120, "rows": 40})).await;
    tokio::time::sleep(Duration::from_millis(200)).await;
    send(&mut ws, chat_in("p1", "again\r")).await;
    assert!(stdout_until(&mut ws, "p1", &mut out, "got: again size: 40 120").await.is_none());

    // The hello after a reconnect lists it as a terminal.
    drop(ws);
    let (mut ws, hello) = t.connect(ok_settings()).await;
    assert_eq!(hello["chats"][0]["terminal"], true, "{hello}");
    send(&mut ws, json!({"type": "chat.attach", "chat": "p1", "from": 0})).await;
    send(&mut ws, json!({"type": "chat.kill", "chat": "p1"})).await;
    let exit = exit_of(&mut ws, "p1").await;
    assert_eq!(exit["signal"], "SIGTERM", "{exit}");
    assert_eq!(exit["code"], 143);
    let ev = t.events.recv().await.unwrap();
    assert_eq!(ev["state"], "ended");
    assert_eq!(ev["mode"], "terminal");
    t.quit().await;
}

#[tokio::test]
async fn shell_command_runs_the_shell_in_the_project_folder() {
    let mut t = start_with("shell", None, Some(vec!["/bin/sh".into()])).await;
    let (mut ws, _) = t.connect(ok_settings()).await;
    std::fs::create_dir_all(t.dir.join("work/proj")).unwrap();
    // No claude on this PC: a shell needs none.
    send(&mut ws, spawn_msg("sh1", json!({"command": "shell", "pty": {"cols": 80, "rows": 24}}))).await;
    let started = recv_type(&mut ws, "chat.started").await;
    assert_eq!(started["shell"], true);
    let ev = t.events.recv().await.unwrap();
    assert_eq!(ev["mode"], "shell");
    assert!(!t.dir.join("work/.crundi-chats/sh1.mcp.json").exists(), "no MCP config for a shell");
    let mut out = Vec::new();
    send(&mut ws, chat_in("sh1", "echo sum-$((1+2)) $GREETING; pwd\r")).await;
    assert!(stdout_until(&mut ws, "sh1", &mut out, "sum-3 hi").await.is_none());
    let wd = t.dir.join("work/proj");
    let canon = std::fs::canonicalize(&wd).unwrap();
    assert!(stdout_until(&mut ws, "sh1", &mut out, "/work/proj").await.is_none());
    let text = String::from_utf8_lossy(&out).into_owned();
    assert!(text.contains(&wd.display().to_string()) || text.contains(&canon.display().to_string()), "{text}");
    send(&mut ws, chat_in("sh1", "exit 7\r")).await;
    let exit = exit_of(&mut ws, "sh1").await;
    assert_eq!(exit["code"], 7, "{exit}");
    t.quit().await;
}

// ---- resuming a conversation the PC does not have ----

#[test]
fn claude_folder_names() {
    use crundi_worker::chats::{claude_project_dir_name, drop_resume};
    assert_eq!(claude_project_dir_name(Path::new("/home/a/my proj.x")), "-home-a-my-proj-x");
    assert_eq!(claude_project_dir_name(Path::new("C:\\Users\\a_b\\w@c")), "C--Users-a-b-w-c");
    let a = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    assert_eq!(drop_resume(a(&["-p", "--resume", "abc", "--fork-session", "-c", "--model", "x"])), a(&["-p", "--model", "x"]));
    assert_eq!(drop_resume(a(&["--resume=abc", "-r", "--verbose"])), a(&["--verbose"]));
}

#[tokio::test]
async fn resume_without_a_transcript_starts_fresh_and_says_so() {
    let mut t = start("resume", Some(FAKE_CLAUDE)).await;
    let home = t.dir.join("claude-home");
    let (mut ws, _) = t.connect(ok_settings()).await;
    let spec = |chat: &str| {
        let mut v = spawn_msg(chat, json!({"resumeSessionId": "sess-1"}));
        v["args"] = json!(["-p", "--resume", "sess-1", "--verbose"]);
        v["env"]["CLAUDE_CONFIG_DIR"] = json!(home.to_string_lossy());
        v
    };
    send(&mut ws, spec("r1")).await;
    let n = recv_type(&mut ws, "chat.notice").await;
    assert_eq!(n["chat"], "r1");
    assert!(n["text"].as_str().unwrap().contains("sess-1"), "{n}");
    recv_type(&mut ws, "chat.started").await;
    let mut out = Vec::new();
    stdout_until(&mut ws, "r1", &mut out, "cwd: ").await;
    let text = String::from_utf8_lossy(&out).into_owned();
    assert!(text.contains("args: -p --verbose --mcp-config"), "{text}");
    send(&mut ws, json!({"type": "chat.kill", "chat": "r1"})).await;
    exit_of(&mut ws, "r1").await;

    // With the transcript where Claude keeps it: resumed as asked.
    let wd = t.dir.join("work");
    let proj = home.join("projects").join(crundi_worker::chats::claude_project_dir_name(&wd));
    std::fs::create_dir_all(&proj).unwrap();
    std::fs::write(proj.join("sess-1.jsonl"), "{}\n").unwrap();
    send(&mut ws, spec("r2")).await;
    let mut out = Vec::new();
    loop {
        let v = recv(&mut ws).await;
        assert_ne!(v["type"], "chat.notice", "{v}");
        if v["type"] == "chat.out" && v["stream"] == "stdout" && v["chat"] == "r2" {
            out.extend(B64.decode(v["b64"].as_str().unwrap()).unwrap());
            if String::from_utf8_lossy(&out).contains("cwd: ") {
                break;
            }
        }
    }
    let text = String::from_utf8_lossy(&out).into_owned();
    assert!(text.contains("args: -p --resume sess-1 --verbose --mcp-config"), "{text}");
    send(&mut ws, json!({"type": "chat.kill", "chat": "r2"})).await;
    exit_of(&mut ws, "r2").await;
    t.quit().await;
}

// ---- chat.sync: a live chat's folder brought up to a new commit in place ----

struct Origin {
    srv: PathBuf,
    url: String,
    c1: String,
}

/// A bare origin and the "server's" repo pushing to it (c1: a.txt, a .gitignore).
fn origin(t: &T) -> Origin {
    let bare = t.dir.join("origin.git");
    let srv = t.dir.join("srv");
    std::fs::create_dir_all(&bare).unwrap();
    std::fs::create_dir_all(&srv).unwrap();
    git(&bare, &["init", "--bare", "-q"]);
    git(&srv, &["init", "-q", "-b", "main"]);
    git(&srv, &["config", "core.autocrlf", "false"]);
    std::fs::write(srv.join("a.txt"), "one\n").unwrap();
    std::fs::write(srv.join(".gitignore"), "target/\n*.log\n").unwrap();
    git(&srv, &["add", "."]);
    git(&srv, &["commit", "-q", "-m", "c1"]);
    let c1 = git(&srv, &["rev-parse", "HEAD"]);
    git(&srv, &["remote", "add", "origin", bare.to_str().unwrap()]);
    git(&srv, &["push", "-q", "origin", "main"]);
    Origin { srv, url: format!("file://{}", bare.display()), c1 }
}

impl Origin {
    /// A new commit on the server's main; pushed to origin when `push`.
    fn commit(&self, file: &str, text: &str, push: bool) -> String {
        std::fs::write(self.srv.join(file), text).unwrap();
        git(&self.srv, &["add", "."]);
        git(&self.srv, &["commit", "-q", "-m", file]);
        if push {
            git(&self.srv, &["push", "-q", "origin", "main"]);
        }
        git(&self.srv, &["rev-parse", "HEAD"])
    }

    fn git(&self, commit: &str) -> Value {
        json!({"url": self.url, "branch": "main", "commit": commit})
    }
}

/// Start git chat `chat` at c1 and wait for its claude to be up; returns its folder.
async fn git_chat(t: &T, ws: &mut Ws, o: &Origin, chat: &str) -> PathBuf {
    send(ws, spawn_msg(chat, json!({"source": "git", "git": o.git(&o.c1)}))).await;
    recv_type(ws, "chat.started").await;
    let mut out = Vec::new();
    stdout_until(ws, chat, &mut out, &format!("proj@{chat}\n")).await;
    let wt = t.dir.join(format!("work/proj@{chat}"));
    git(&wt, &["config", "core.autocrlf", "false"]);
    wt
}

async fn synced(ws: &mut Ws, chat: &str, req: &str) -> Value {
    loop {
        let v = recv_type(ws, "chat.synced").await;
        if v["req"] == req {
            assert_eq!(v["chat"], chat, "{v}");
            return v;
        }
    }
}

async fn sync(ws: &mut Ws, chat: &str, req: &str, gitv: Value) -> Value {
    send(ws, json!({"type": "chat.sync", "chat": chat, "req": req, "git": gitv})).await;
    synced(ws, chat, req).await
}

/// claude still answers on its stdin.
async fn still_running(ws: &mut Ws, chat: &str, word: &str) {
    send(ws, chat_in(chat, &format!("{word}\n"))).await;
    let mut out = Vec::new();
    let line = format!("got: {word}\n");
    assert!(stdout_until(ws, chat, &mut out, &line).await.is_none(), "claude ended");
}

#[tokio::test]
async fn sync_fast_forwards_keeps_caches_and_fetches_a_bundle() {
    let mut t = start("syncff", Some(FAKE_CLAUDE)).await;
    let (mut ws, hello) = t.connect(ok_settings()).await;
    assert!(hello["caps"].as_array().unwrap().iter().any(|c| c == "chat-sync"), "{hello}");
    let o = origin(&t);
    let wt = git_chat(&t, &mut ws, &o, "y1").await;
    // Build caches: ignored, untracked.
    std::fs::create_dir_all(wt.join("target/debug")).unwrap();
    std::fs::write(wt.join("target/debug/cache.bin"), [1u8, 2, 3]).unwrap();
    std::fs::write(wt.join("build.log"), "log\n").unwrap();

    // A new commit on origin; the chat is clean: a fast-forward.
    let c2 = o.commit("b.txt", "two\n", true);
    let r = sync(&mut ws, "y1", "s1", o.git(&c2)).await;
    assert_eq!(r, json!({"type": "chat.synced", "chat": "y1", "req": "s1", "ok": true, "head": c2, "ffwd": true, "stashed": false}));
    assert_eq!(git(&wt, &["rev-parse", "HEAD"]), c2);
    assert_eq!(git(&wt, &["rev-parse", "refs/heads/pc/y1"]), c2);
    assert_eq!(git(&wt, &["rev-parse", "--abbrev-ref", "HEAD"]), "pc/y1");
    assert_eq!(std::fs::read_to_string(wt.join("b.txt")).unwrap(), "two\n");
    assert_eq!(std::fs::read(wt.join("target/debug/cache.bin")).unwrap(), [1u8, 2, 3]);
    assert_eq!(std::fs::read_to_string(wt.join("build.log")).unwrap(), "log\n");
    loop {
        let ev = tokio::time::timeout(Duration::from_secs(10), t.events.recv()).await.unwrap().unwrap();
        if ev["event"] == "log" {
            assert_eq!(ev["text"], format!("synced y1 to {}", &c2[..7]));
            break;
        }
    }
    still_running(&mut ws, "y1", "after-ff").await;

    // Already there: nothing.
    let r = sync(&mut ws, "y1", "s2", o.git(&c2)).await;
    assert_eq!(r["ok"], true, "{r}");
    assert_eq!(r["ffwd"], false);
    assert_eq!(r["head"], c2);

    // Only the server has the commit: chat.need, then a bundle (no req).
    let c3 = o.commit("c.txt", "three\n", false);
    send(&mut ws, json!({"type": "chat.sync", "chat": "y1", "req": "s3", "git": o.git(&c3)})).await;
    let need = recv_type(&mut ws, "chat.need").await;
    assert_eq!(need["chat"], "y1");
    assert_eq!(need["kind"], "bundle");
    assert_eq!(need["have"], c2);
    let bundle = t.dir.join("s3.bundle");
    git(&o.srv, &["bundle", "create", "-q", bundle.to_str().unwrap(), "main", &format!("^{c2}")]);
    let data = std::fs::read(&bundle).unwrap();
    let half = data.len() / 2;
    send(&mut ws, json!({"type": "chat.bundle", "chat": "y1", "seq": 0, "b64": B64.encode(&data[..half]), "last": false})).await;
    send(&mut ws, json!({"type": "chat.bundle", "chat": "y1", "seq": 1, "b64": B64.encode(&data[half..]), "last": true})).await;
    let r = synced(&mut ws, "y1", "s3").await;
    assert_eq!(r["ok"], true, "{r}");
    assert_eq!(r["ffwd"], true);
    assert_eq!(r["head"], c3);
    assert_eq!(std::fs::read_to_string(wt.join("c.txt")).unwrap(), "three\n");
    assert!(wt.join("target/debug/cache.bin").exists());
    still_running(&mut ws, "y1", "after-bundle").await;

    send(&mut ws, json!({"type": "chat.kill", "chat": "y1"})).await;
    exit_of(&mut ws, "y1").await;
    t.quit().await;
}

#[tokio::test]
async fn sync_stashes_dirty_work_and_resets_a_diverged_branch() {
    let mut t = start("syncreset", Some(FAKE_CLAUDE)).await;
    let (mut ws, _) = t.connect(ok_settings()).await;
    let o = origin(&t);
    let wt = git_chat(&t, &mut ws, &o, "y2").await;
    std::fs::create_dir_all(wt.join("target")).unwrap();
    std::fs::write(wt.join("target/out.o"), "obj").unwrap();

    // Uncommitted work (a change and a new file): stashed, then reset.
    std::fs::write(wt.join("a.txt"), "one\nwip\n").unwrap();
    std::fs::write(wt.join("new.txt"), "new work\n").unwrap();
    let c2 = o.commit("b.txt", "two\n", true);
    let r = sync(&mut ws, "y2", "d1", o.git(&c2)).await;
    assert_eq!(r, json!({"type": "chat.synced", "chat": "y2", "req": "d1", "ok": true, "head": c2, "ffwd": false, "stashed": true}));
    assert_eq!(git(&wt, &["rev-parse", "HEAD"]), c2);
    assert_eq!(git(&wt, &["rev-parse", "refs/heads/pc/y2"]), c2);
    assert_eq!(std::fs::read_to_string(wt.join("a.txt")).unwrap(), "one\n");
    assert!(!wt.join("new.txt").exists());
    assert_eq!(git(&wt, &["status", "--porcelain"]), "");
    assert_eq!(std::fs::read_to_string(wt.join("target/out.o")).unwrap(), "obj");
    let list = git(&wt, &["stash", "list"]);
    assert!(list.contains("crundi-sync d1"), "{list}");
    let diff = git(&wt, &["stash", "show", "-p", "stash@{0}"]);
    assert!(diff.contains("+wip"), "{diff}");
    let untracked = git(&wt, &["show", "stash@{0}^3:new.txt"]);
    assert_eq!(untracked, "new work");
    still_running(&mut ws, "y2", "after-stash").await;

    // A PC commit the new commit does not hold, tree clean: reset onto it.
    std::fs::write(wt.join("pc.txt"), "pc\n").unwrap();
    git(&wt, &["add", "pc.txt"]);
    git(&wt, &["commit", "-q", "-m", "pc work"]);
    let c3 = o.commit("c.txt", "three\n", true);
    let r = sync(&mut ws, "y2", "d2", o.git(&c3)).await;
    assert_eq!(r, json!({"type": "chat.synced", "chat": "y2", "req": "d2", "ok": true, "head": c3, "ffwd": false, "stashed": false}));
    assert_eq!(git(&wt, &["rev-parse", "refs/heads/pc/y2"]), c3);
    assert!(!wt.join("pc.txt").exists());
    assert!(wt.join("target/out.o").exists());
    still_running(&mut ws, "y2", "after-reset").await;

    // A commit nobody has: the bundle does not give it, nor does the full one
    // the worker asks for next; the chat is untouched, and the error is git's.
    send(&mut ws, json!({"type": "chat.sync", "chat": "y2", "req": "d3", "git": o.git(&"0".repeat(40))})).await;
    let need = recv_type(&mut ws, "chat.need").await;
    assert!(need["haves"].as_array().is_some_and(|a| a.iter().any(|x| x == c3.as_str())) && need.get("full").is_none(), "{need}");
    send(&mut ws, json!({"type": "chat.bundle", "chat": "y2", "seq": 0, "b64": "", "last": true})).await;
    let again = recv_type(&mut ws, "chat.need").await;
    assert_eq!(again["full"], true, "{again}");
    send(&mut ws, json!({"type": "chat.bundle", "chat": "y2", "seq": 0, "b64": "", "last": true})).await;
    let r = synced(&mut ws, "y2", "d3").await;
    assert_eq!(r["ok"], false, "{r}");
    let error = r["error"].as_str().unwrap();
    assert!(error.contains("did not give commit 000000000000") && error.contains("git said:"), "{r}");
    assert_eq!(r["head"], c3);
    still_running(&mut ws, "y2", "after-failure").await;

    send(&mut ws, json!({"type": "chat.kill", "chat": "y2"})).await;
    exit_of(&mut ws, "y2").await;
    t.quit().await;
}

#[tokio::test]
async fn sync_of_an_unknown_or_copy_chat_says_so() {
    let mut t = start("syncerr", Some(FAKE_CLAUDE)).await;
    let (mut ws, _) = t.connect(ok_settings()).await;
    let g = json!({"url": "file:///nowhere", "branch": "main", "commit": "abc"});
    let r = sync(&mut ws, "nope", "e1", g.clone()).await;
    assert_eq!(r["ok"], false, "{r}");
    assert!(r["error"].as_str().unwrap().contains("does not know"), "{r}");

    send(&mut ws, spawn_msg("k2", json!({"source": "copy"}))).await;
    recv_type(&mut ws, "chat.manifest").await;
    let tar = tar_of(&[("a.txt", b"A\n")]);
    send(&mut ws, json!({"type": "chat.files", "chat": "k2", "seq": 0, "b64": B64.encode(&tar), "last": true, "removed": []})).await;
    recv_type(&mut ws, "chat.started").await;
    let r = sync(&mut ws, "k2", "e2", g).await;
    assert_eq!(r, json!({"type": "chat.synced", "chat": "k2", "req": "e2", "ok": false, "head": "", "ffwd": false, "stashed": false, "error": "not a git chat"}));
    still_running(&mut ws, "k2", "after-refusal").await;
    send(&mut ws, json!({"type": "chat.kill", "chat": "k2"})).await;
    exit_of(&mut ws, "k2").await;
    t.quit().await;
}

// ---- a file a tool's answer names is given to this PC: mcp.give -> mcp.take -> mcp.part -> mcp.kept ----

/// The next `mcp.take` or `mcp.kept` for `req`.
async fn give_answer(ws: &mut Ws, req: &Value) -> Value {
    loop {
        let v = recv(ws).await;
        if (v["type"] == "mcp.take" || v["type"] == "mcp.kept") && v["req"] == *req {
            return v;
        }
    }
}

fn part(req: &Value, id: u64, data: &[u8], off: usize, len: usize) -> Value {
    let end = (off + len).min(data.len());
    json!({"type": "mcp.part", "req": req, "id": id, "off": off, "b64": B64.encode(&data[off..end]), "last": end == data.len()})
}

#[tokio::test]
async fn a_file_the_server_gives_a_call_is_kept_beside_the_chats_folder() {
    let mut t = start("mcpgive", Some(FAKE_CLAUDE)).await;
    let (mut ws, hello) = t.connect(ok_settings()).await;
    for cap in ["mcp-give", "widget-files"] {
        assert!(hello["caps"].as_array().unwrap().iter().any(|c| c == cap), "{cap}: {hello}");
    }
    send(&mut ws, spawn_msg("f1", json!({}))).await;
    recv_type(&mut ws, "chat.started").await;
    let cfg: Value = serde_json::from_slice(&std::fs::read(t.dir.join("work/.crundi-chats/f1.mcp.json")).unwrap()).unwrap();
    let args: Vec<String> = cfg["mcpServers"]["crundi"]["args"].as_array().unwrap().iter().map(|a| a.as_str().unwrap().to_string()).collect();
    let mut m = Mcp::spawn(&args);
    m.call(1, "initialize", json!({})).await;
    let files = t.dir.join("work/.crundi-chats/f1.files");

    // Nothing is taken on a bare offer: no call of this chat is waiting on that req.
    send(&mut ws, json!({"type": "mcp.give", "req": "nobody", "chat": "f1", "id": 0, "slot": "0011223344556677", "name": "x.bin", "size": 3})).await;
    let no = give_answer(&mut ws, &json!("nobody")).await;
    assert_eq!((no["type"].as_str(), no["error"].as_str()), (Some("mcp.take"), Some("not-waiting")), "{no}");
    assert!(!files.exists(), "nothing was made for it");

    // What claude would call: a tool whose answer is a file on the server.
    m.send(json!({"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "media_get", "arguments": {"id": "m1"}}})).await;
    let call = recv_type(&mut ws, "mcp.call").await;
    assert_eq!(call["tool"], "media_get");
    let req = call["req"].clone();
    let data: Vec<u8> = (0..700_000u32).map(|i| (i % 249) as u8).collect();
    let slot = "00aa11bb22cc33dd";
    // The name the server gives is not trusted to be a name: it cannot leave the slot.
    let offer = json!({"type": "mcp.give", "req": req, "chat": "f1", "id": 0, "slot": slot, "name": "../../../etc/report final.pdf", "size": data.len()});

    // Another chat's name on the offer: not this call's.
    let mut other = offer.clone();
    other["chat"] = json!("someone-else");
    send(&mut ws, other).await;
    assert_eq!(give_answer(&mut ws, &req).await["error"], "not-waiting");

    send(&mut ws, offer.clone()).await;
    let take = give_answer(&mut ws, &req).await;
    assert_eq!((take["type"].as_str(), take["from"].as_u64(), take["id"].as_u64()), (Some("mcp.take"), Some(0), Some(0)), "{take}");
    let dir = files.join(slot);
    assert!(dir.join("report final.pdf.part").is_file() && !dir.join("report final.pdf").exists());
    assert!(!t.dir.join("etc").exists() && !t.dir.join("work/etc").exists(), "the name did not leave its folder");

    // Pieces, in order; one from further on is answered with where this side is; one sent twice is dropped.
    const PIECE: usize = 262_144;
    send(&mut ws, part(&req, 0, &data, 0, PIECE)).await;
    // Every piece written is told, so the server sends no further ahead than this disk writes.
    let got = recv_type(&mut ws, "mcp.got").await;
    assert_eq!((got["req"].clone(), got["id"].as_u64(), got["received"].as_u64()), (req.clone(), Some(0), Some(PIECE as u64)), "{got}");
    send(&mut ws, part(&req, 0, &data, 2 * PIECE, PIECE)).await;
    let gap = give_answer(&mut ws, &req).await;
    assert_eq!((gap["type"].as_str(), gap["from"].as_u64()), (Some("mcp.take"), Some(PIECE as u64)), "{gap}");
    send(&mut ws, part(&req, 0, &data, 0, PIECE)).await;

    // The link drops while the file is on its way: the call is sent again on
    // the new link, the same file is offered again, and this side says from
    // which byte it wants it.
    drop(ws);
    let (mut ws, _) = t.connect(ok_settings()).await;
    let again = recv_type(&mut ws, "mcp.call").await;
    assert_eq!(again["req"], req, "the same call, not a second one");
    send(&mut ws, offer.clone()).await;
    let take = give_answer(&mut ws, &req).await;
    assert_eq!((take["type"].as_str(), take["from"].as_u64()), (Some("mcp.take"), Some(PIECE as u64)), "a drop costs one piece, not the file: {take}");
    send(&mut ws, part(&req, 0, &data, PIECE, PIECE)).await;
    send(&mut ws, part(&req, 0, &data, 2 * PIECE, PIECE)).await;
    let kept = give_answer(&mut ws, &req).await;
    assert_eq!(kept["type"], "mcp.kept", "{kept}");
    let path = PathBuf::from(kept["path"].as_str().unwrap());
    assert_eq!(path, dir.join("report final.pdf"), "where it is on this PC: beside the chat's folder, under its own name");
    assert!(path.is_absolute());
    assert_eq!(std::fs::read(&path).unwrap(), data, "the pieces before and after the drop make the file");
    assert!(!dir.join("report final.pdf.part").exists());
    // Not in the chat's folder: it is not the chat's work.
    assert!(!path.starts_with(t.dir.join("work/proj")));
    // Offered once more (the server did not hear the answer): it is here, nothing is sent again.
    send(&mut ws, offer.clone()).await;
    let kept2 = give_answer(&mut ws, &req).await;
    assert_eq!((kept2["type"].as_str(), kept2["path"].as_str()), (Some("mcp.kept"), kept["path"].as_str()), "{kept2}");

    // A second file for the same call. Too large for this PC: refused before a byte, nothing made.
    send(&mut ws, json!({"type": "mcp.give", "req": req, "chat": "f1", "id": 1, "slot": "ffeeddccbbaa9988", "name": "huge.bin", "size": 5u64 << 30})).await;
    let no = give_answer(&mut ws, &req).await;
    assert_eq!((no["type"].as_str(), no["error"].as_str(), no["id"].as_u64()), (Some("mcp.take"), Some("too-large"), Some(1)), "{no}");
    assert!(!files.join("ffeeddccbbaa9988").exists());
    // A slot that is not a slot (a path): refused.
    send(&mut ws, json!({"type": "mcp.give", "req": req, "chat": "f1", "id": 2, "slot": "../../../../tmp/x", "name": "a.txt", "size": 1})).await;
    assert_eq!(give_answer(&mut ws, &req).await["error"], "bad-name");
    // One that ends shorter than was said: not kept, and nothing of it stays.
    send(&mut ws, json!({"type": "mcp.give", "req": req, "chat": "f1", "id": 3, "slot": "1122334455667788", "name": "short.bin", "size": 10})).await;
    assert_eq!(give_answer(&mut ws, &req).await["from"], 0);
    send(&mut ws, json!({"type": "mcp.part", "req": req, "id": 3, "off": 0, "b64": B64.encode(b"12345"), "last": true})).await;
    let bad = give_answer(&mut ws, &req).await;
    assert_eq!((bad["type"].as_str(), bad["error"].as_str()), (Some("mcp.kept"), Some("incomplete")), "{bad}");
    assert!(!files.join("1122334455667788").exists(), "the part and its slot are gone");
    // One that is still arriving when the call is answered: the part does not stay.
    send(&mut ws, json!({"type": "mcp.give", "req": req, "chat": "f1", "id": 4, "slot": "99aabbccddeeff00", "name": "half.bin", "size": 10})).await;
    assert_eq!(give_answer(&mut ws, &req).await["from"], 0);
    send(&mut ws, json!({"type": "mcp.part", "req": req, "id": 4, "off": 0, "b64": B64.encode(b"12345"), "last": false})).await;

    // The answer ends the call; it names the file where it is HERE.
    send(&mut ws, json!({"type": "mcp.result", "req": req, "result": {"ok": true, "item": {"id": "m1", "path": kept["path"]}}})).await;
    let r = m.reply().await;
    assert_eq!(r["id"], 2);
    assert!(r["result"]["content"][0]["text"].as_str().unwrap().contains("f1.files"), "{r}");
    for _ in 0..100 {
        if !files.join("99aabbccddeeff00").exists() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert!(!files.join("99aabbccddeeff00").exists(), "a file that was not whole when the call was answered is removed");
    assert_eq!(std::fs::read(&path).unwrap(), data, "the whole one stays after the call");
    // After it, nothing more is taken for that call.
    send(&mut ws, json!({"type": "mcp.give", "req": req, "chat": "f1", "id": 5, "slot": "0123456789abcdef", "name": "late.bin", "size": 1})).await;
    assert_eq!(give_answer(&mut ws, &req).await["error"], "not-waiting");

    // A later call is answered with the same file. The server offers it to the
    // slot it went to: it is still here, whole, so nothing is sent again.
    m.send(json!({"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "media_get", "arguments": {"id": "m1"}}})).await;
    let call = recv_type(&mut ws, "mcp.call").await;
    let req2 = call["req"].clone();
    assert_ne!(req2, req);
    let mut offer2 = offer.clone();
    offer2["req"] = req2.clone();
    send(&mut ws, offer2.clone()).await;
    let here = give_answer(&mut ws, &req2).await;
    assert_eq!((here["type"].as_str(), here["path"].as_str()), (Some("mcp.kept"), kept["path"].as_str()), "it has the file: {here}");
    // Another length under that name is not that file: it is wanted from the start.
    let mut other_len = offer2.clone();
    other_len["size"] = json!(data.len() - 1);
    other_len["id"] = json!(7);
    send(&mut ws, other_len).await;
    let want = give_answer(&mut ws, &req2).await;
    assert_eq!((want["type"].as_str(), want["from"].as_u64(), want["id"].as_u64()), (Some("mcp.take"), Some(0), Some(7)), "{want}");
    // The file is removed here (by hand, or with the chat's folder): offered
    // again, it is not "kept" on anyone's word: it is wanted, and comes anew.
    std::fs::remove_file(&path).unwrap();
    send(&mut ws, offer2.clone()).await;
    let want = give_answer(&mut ws, &req2).await;
    assert_eq!((want["type"].as_str(), want["from"].as_u64(), want["id"].as_u64()), (Some("mcp.take"), Some(0), Some(0)), "gone here, so it is sent again: {want}");
    for off in [0, PIECE, 2 * PIECE] {
        let mut p = part(&req, 0, &data, off, PIECE);
        p["req"] = req2.clone();
        send(&mut ws, p).await;
    }
    let again = give_answer(&mut ws, &req2).await;
    assert_eq!((again["type"].as_str(), again["path"].as_str()), (Some("mcp.kept"), kept["path"].as_str()), "{again}");
    assert_eq!(std::fs::read(&path).unwrap(), data);
    send(&mut ws, json!({"type": "mcp.result", "req": req2, "result": {"ok": true}})).await;
    assert_eq!(m.reply().await["id"], 3);

    send(&mut ws, json!({"type": "chat.attach", "chat": "f1", "from": 0})).await;
    send(&mut ws, json!({"type": "chat.kill", "chat": "f1"})).await;
    exit_of(&mut ws, "f1").await;
    t.quit().await;
}

#[tokio::test]
async fn the_folder_of_the_widget_a_widget_call_names_is_sent_and_nothing_else() {
    use crundi_worker::chats::{lexical, names_widget_folder};
    // The rule, by itself.
    assert!(names_widget_folder("widget_render", &json!({"id": "build-status"}), ".crundi/widgets/build-status"));
    assert!(names_widget_folder("widget_open", &json!({"id": "Build-Status"}), "../../.crundi/widgets/build-status"));
    for (tool, args, path) in [
        ("show_file", json!({"id": "build-status"}), ".crundi/widgets/build-status"),
        ("widget_render", json!({"id": "build-status"}), ".crundi/widgets/other"),
        ("widget_render", json!({"id": "build-status"}), ".crundi/widgets"),
        ("widget_render", json!({"id": "build-status"}), ".crundi/widgets/build-status/../../../.ssh"),
        ("widget_render", json!({"id": "build-status"}), "/etc/.crundi/widgets/build-status"),
        ("widget_render", json!({"id": "../../x"}), ".crundi/widgets/../../x"),
        ("widget_render", json!({"id": ""}), ".crundi/widgets/"),
        ("widget_render", json!({}), ".crundi/widgets/build-status"),
    ] {
        assert!(!names_widget_folder(tool, &args, path), "{tool} {args} {path}");
    }
    assert_eq!(lexical(Path::new("/a/b/../../c/./d")), PathBuf::from("/c/d"));

    let mut t = start("widgetfiles", Some(FAKE_CLAUDE)).await;
    let (mut ws, _) = t.connect(ok_settings()).await;
    let proj = t.dir.join("work/proj");
    std::fs::create_dir_all(proj.join(".crundi/widgets/build-status/fixtures")).unwrap();
    std::fs::write(proj.join(".crundi/widgets/build-status/index.html"), "<b>made on the PC</b>").unwrap();
    std::fs::write(proj.join(".crundi/widgets/build-status/fixtures/empty.json"), "{}").unwrap();
    std::fs::create_dir_all(proj.join(".crundi/widgets/other")).unwrap();
    std::fs::write(proj.join(".crundi/widgets/other/index.html"), "another widget").unwrap();
    std::fs::write(proj.join("notes.txt"), "the chat's own").unwrap();
    send(&mut ws, spawn_msg("f1", json!({}))).await;
    recv_type(&mut ws, "chat.started").await;
    let cfg: Value = serde_json::from_slice(&std::fs::read(t.dir.join("work/.crundi-chats/f1.mcp.json")).unwrap()).unwrap();
    let args: Vec<String> = cfg["mcpServers"]["crundi"]["args"].as_array().unwrap().iter().map(|a| a.as_str().unwrap().to_string()).collect();
    let mut m = Mcp::spawn(&args);
    m.call(1, "initialize", json!({})).await;
    m.send(json!({"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "widget_render", "arguments": {"id": "build-status"}}})).await;
    let call = recv_type(&mut ws, "mcp.call").await;
    let req = call["req"].clone();
    const MAX: u64 = 1_000_000;
    // The widget's own folder: sent, as a tar of what is in it.
    let (tar, _, last) = need(&mut ws, &req, 0, ".crundi/widgets/build-status", 0, MAX, json!({"folder": true, "folderMax": MAX})).await;
    assert_eq!((last["folder"].as_bool(), last["name"].as_str()), (Some(true), Some("build-status")), "{last}");
    let mut names: Vec<String> = tar::Archive::new(&tar[..]).entries().unwrap().map(|e| e.unwrap().path().unwrap().to_string_lossy().into_owned()).collect();
    names.sort();
    assert_eq!(names, ["fixtures/empty.json", "index.html"]);
    // Another widget's folder, the folder above, a file of the chat's, and a way out of the work folder: never.
    for path in [".crundi/widgets/other", ".crundi/widgets", ".crundi", "notes.txt", "../../../../../../.crundi/widgets/build-status"] {
        let (bytes, _, no) = need(&mut ws, &req, 1, path, 0, MAX, json!({"folder": true, "folderMax": MAX})).await;
        assert!(bytes.is_empty());
        assert_eq!(no["error"], "not-named", "{path}: {no}");
    }
    // A widget that has no folder here: said so (the server then knows there is nothing to bring).
    send(&mut ws, json!({"type": "mcp.result", "req": req, "result": {"ok": true}})).await;
    m.reply().await;
    m.send(json!({"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "widget_open", "arguments": {"id": "brand-new"}}})).await;
    let call = recv_type(&mut ws, "mcp.call").await;
    let req = call["req"].clone();
    let (_, _, no) = need(&mut ws, &req, 0, ".crundi/widgets/brand-new", 0, MAX, json!({"folder": true, "folderMax": MAX})).await;
    assert_eq!(no["error"], "missing", "{no}");
    send(&mut ws, json!({"type": "mcp.result", "req": req, "result": {"ok": true}})).await;
    m.reply().await;

    send(&mut ws, json!({"type": "chat.attach", "chat": "f1", "from": 0})).await;
    send(&mut ws, json!({"type": "chat.kill", "chat": "f1"})).await;
    exit_of(&mut ws, "f1").await;
    t.quit().await;
}
