//! The Crundi server's HTTP API, as the PC client uses it.
//!
//! Access tokens last 15 minutes and refresh tokens 30 days; a refresh hands
//! back a new pair and spends the old refresh token, and spending one twice
//! (outside a short grace) signs the whole login out. So refreshes are one at
//! a time ([Api::refresh_after]) and every 401 is answered by exactly one
//! refresh and one retry, as the web UI does. Blocking calls: run them off the
//! UI thread.

use serde_json::{json, Value};
use std::{
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};

/// The User-Agent: it stays as it was. The server knows the PC app by its
/// tag (`client_tag`), not by this.
pub const USER_AGENT: &str = concat!("CrundiNative/", env!("CARGO_PKG_VERSION"));

/// This build's version as the server is told it: the desktop's own (shell
/// lifecycle::version, the staged release's), set at its start; before
/// that, the one given at build time (tools/build.sh: the root package.json's).
static VERSION: OnceLock<String> = OnceLock::new();

/// The desktop's version, once at start (`client_tag` follows it).
pub fn set_version(v: &str) { let _ = VERSION.set(v.trim().trim_start_matches('v').to_string()); }

fn version() -> String {
    VERSION.get().cloned().unwrap_or_else(|| option_env!("CRUNDI_VERSION").unwrap_or(env!("CARGO_PKG_VERSION")).trim().trim_start_matches('v').to_string())
}

/// How the server knows this client is the PC app (src/client-version.js
/// parseClientTag, D11): "desktop/<version>", on every request as
/// X-Crundi-Client and on /ws and /api/voice/listen as `client=`. With it the
/// server hands the PC Cru's messages while she is closed, says "PC app" for
/// a turn from here, and applies its minimum version. A development build
/// (a version starting "0.") sends none: MIN_CLIENT would turn it away.
pub fn client_tag() -> Option<String> { tag_for(&version()) }

fn tag_for(v: &str) -> Option<String> {
    let ok = !v.is_empty() && v.len() <= 40 && !v.starts_with("0.") && v.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '+' | '-'));
    ok.then(|| format!("desktop/{v}"))
}

/// The tag for a socket's address: "&client=desktop/1.21.10", or nothing.
pub fn client_param() -> String { client_tag().map(|t| format!("&client={t}")).unwrap_or_default() }

/// This window's own id ("pg…", made once a run), as the web's
/// crundiPageId: sent with each of Cru's turns (she moves only the page the
/// owner talked from) and on /ws (`&page=`), so the server knows which PC
/// client is which (the kid screen goes to one: capability
/// `voice-kid-screen`). A test may name it: CRUNDI_TEST_PAGE_ID (with the
/// test driver on), else it is made once per run.
pub fn page_id() -> &'static str {
    static ID: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    ID.get_or_init(|| {
        if std::env::var_os("CRUNDI_TEST_PORT").is_some() && let Ok(id) = std::env::var("CRUNDI_TEST_PAGE_ID") && !id.trim().is_empty() { return id.trim().to_string(); }
        let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
        let r = std::collections::hash_map::RandomState::new();
        let n = { use std::hash::{BuildHasher, Hasher}; let mut h = r.build_hasher(); h.write_u128(t); h.finish() };
        let tail = radix36(n);
        format!("pg{}{}", radix36(t as u64), &tail[..6.min(tail.len())])
    })
}

/// The /ws query after the token: the client's tag, this window's page,
/// and the PC's name, which the parent's kid card shows ("On the PC,
/// farhan-RP-15"; capability `voice-kid-screen`, F20).
fn ws_query(page: &str, device: &str) -> String { format!("{}&page={}&device={}", client_param(), query_escape(page), query_escape(device.trim())) }

/// A value for a URL's query: what is not a letter, a figure or `-._~`, as %XX.
fn query_escape(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-._~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

fn radix36(mut n: u64) -> String {
    const D: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    if n == 0 { return "0".into(); }
    let mut v = vec![];
    while n > 0 { v.push(D[(n % 36) as usize]); n /= 36; }
    v.reverse();
    String::from_utf8(v).unwrap_or_default()
}

/// Every request says it is the PC app (`client_tag`).
fn tagged(mut req: ureq::http::Request<ureq::SendBody>, next: ureq::middleware::MiddlewareNext) -> Result<ureq::http::Response<ureq::Body>, ureq::Error> {
    if let Some(v) = client_tag().and_then(|t| ureq::http::HeaderValue::from_str(&t).ok()) { req.headers_mut().insert("X-Crundi-Client", v); }
    next.handle(req)
}

#[derive(Debug)]
pub enum ApiError {
    /// The login is gone (refresh refused): sign in again.
    SignedOut,
    /// The server answered with an error: its status and words.
    Status(u16, String),
    /// Could not reach the server.
    Net(String),
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ApiError::SignedOut => write!(f, "Signed out: sign in again"),
            ApiError::Status(404, _) => write!(f, "Not supported by this server"),
            ApiError::Status(code, msg) if msg.is_empty() => write!(f, "The server answered {code}"),
            ApiError::Status(_, msg) => write!(f, "{msg}"),
            ApiError::Net(_) => f.write_str(crate::reach::CANNOT_REACH),
        }
    }
}

pub type ApiResult<T = Value> = Result<T, ApiError>;

#[derive(Clone, Debug)]
pub struct Tokens {
    pub access: String,
    pub refresh: String,
    pub expires_at: Instant,
}

impl Tokens {
    /// From a login or refresh answer: {token, refreshToken, expiresIn (s)}.
    pub fn from_answer(v: &Value) -> Option<Tokens> {
        let access = v.get("token")?.as_str()?.to_string();
        let refresh = v.get("refreshToken")?.as_str()?.to_string();
        let secs = v.get("expiresIn").and_then(|e| e.as_u64()).unwrap_or(900);
        Some(Tokens { access, refresh, expires_at: Instant::now() + Duration::from_secs(secs) })
    }
}

fn agent(timeout: Option<Duration>) -> ureq::Agent {
    ureq::Agent::config_builder()
        .http_status_as_error(false)
        .timeout_global(timeout)
        .user_agent(USER_AGENT)
        .middleware(tagged)
        .build()
        .into()
}

/// For what may take long: a file up or down, speech as it is made. The
/// connect and the answer's head are bounded, the bytes are not cut at a
/// minute (an hour bounds a link that died in the middle).
fn long_agent() -> ureq::Agent {
    ureq::Agent::config_builder().http_status_as_error(false).user_agent(USER_AGENT).middleware(tagged)
        .timeout_global(Some(Duration::from_secs(3600)))
        .timeout_connect(Some(Duration::from_secs(10))).timeout_recv_response(Some(Duration::from_secs(120))).build().into()
}

/// The server's base URL, tidied: a scheme, no trailing slash, no path.
pub fn normalize_base(input: &str) -> String {
    let t = input.trim().trim_end_matches('/');
    let with_scheme = if t.contains("://") { t.to_string() } else if t.starts_with("localhost") || t.starts_with("127.") { format!("http://{t}") } else { format!("https://{t}") };
    // Keep scheme://host[:port] only.
    match with_scheme.find("://").map(|i| i + 3) {
        Some(start) => match with_scheme[start..].find('/') {
            Some(slash) => with_scheme[..start + slash].to_string(),
            None => with_scheme,
        },
        None => with_scheme,
    }
}

/// An answer's body as JSON (crate::json: half an emoji in it is U+FFFD,
/// not the whole answer lost); Null when it is none.
fn body_json(body: &str) -> Value { crate::json::parse(body.as_bytes()).unwrap_or(Value::Null) }

fn read(resp: Result<ureq::http::Response<ureq::Body>, ureq::Error>) -> (u16, ApiResult) {
    match resp {
        Ok(mut r) => {
            let status = r.status().as_u16();
            let body = r.body_mut().with_config().limit(256 * 1024 * 1024).read_to_string().unwrap_or_default();
            let v = body_json(&body);
            if (200..300).contains(&status) {
                (status, Ok(v))
            } else {
                // This client too old for the server: the window is covered (outdated.rs).
                if crate::outdated::is_refusal(status, &v) { crate::outdated::seen(&v); }
                let msg = v.get("error").and_then(|e| e.as_str()).unwrap_or("").to_string();
                (status, Err(ApiError::Status(status, msg)))
            }
        }
        Err(e) => (0, Err(crate::reach::net(e))),
    }
}

/// Unauthenticated: GET or POST on a server with no session.
pub fn open_call(base: &str, method: &str, path: &str, body: Option<&Value>) -> ApiResult {
    let a = agent(Some(Duration::from_secs(20)));
    let url = format!("{base}{path}");
    let r = match (method, body) {
        ("GET", _) => a.get(&url).call(),
        (_, Some(b)) => a.post(&url).header("Content-Type", "application/json").send(b.to_string()),
        (_, None) => a.post(&url).send_empty(),
    };
    read(r).1
}

// ─── Signing in ───

/// What the server offers: {telegram, password, google, github, setupRequired}.
pub fn methods(base: &str) -> ApiResult {
    open_call(base, "GET", "/api/auth/methods", None)
}

/// The server's version and what it can do (no auth).
pub fn handshake(base: &str) -> ApiResult {
    open_call(base, "GET", "/api/handshake", None)
}

pub struct SignedIn {
    pub base: String,
    pub tokens: Tokens,
    pub username: String,
    /// Who signed in: "owner", "collab:<name>", or "" when the way in does
    /// not say (the server is asked: `who_of`).
    pub who: String,
}

/// Who a session is, from the server (GET /api/collab/me): "collab:<name>"
/// for a collaborator, "owner" for anyone else (an owner's session is
/// refused there; an older server has no collaborators), "" with no answer.
pub fn who_of(base: &str, access: &str) -> String {
    let a = agent(Some(Duration::from_secs(10)));
    let r = a.get(&format!("{base}/api/collab/me")).header("Authorization", &format!("Bearer {access}")).call();
    who_from(read(r))
}

fn who_from(r: (u16, ApiResult)) -> String {
    match r {
        (_, Ok(v)) => match v.get("name").and_then(|n| n.as_str()).filter(|n| !n.is_empty()) {
            Some(n) if v.get("ok").and_then(|o| o.as_bool()) == Some(true) => format!("collab:{n}"),
            _ => String::new(),
        },
        (400, _) | (404, _) => "owner".into(),
        _ => String::new(),
    }
}

/// Password and the authenticator's 6-digit code.
pub fn password_login(base: &str, password: &str, code: &str) -> ApiResult<SignedIn> {
    let v = open_call(base, "POST", "/api/auth/password", Some(&json!({ "password": password, "code": code.trim() })))?;
    let tokens = Tokens::from_answer(&v).ok_or(ApiError::Status(0, "The server sent no session".into()))?;
    Ok(SignedIn { base: base.to_string(), tokens, username: String::new(), who: "owner".into() })
}

/// A pairing link from a signed-in device: "<server>/pair#<code>". Claims it
/// for this computer and returns its own login (the "page" session).
pub fn pair_claim(link: &str) -> ApiResult<SignedIn> {
    let (base, code) = split_pair_link(link).ok_or(ApiError::Status(0, "That is not a pairing link (it looks like https://…/pair#…)".into()))?;
    let name = gethostname::gethostname().to_string_lossy().to_string();
    let v = open_call(&base, "POST", "/api/pair/claim", Some(&json!({ "code": code, "device": { "name": name, "platform": "desktop" } })))?;
    let tokens = v.pointer("/sessions/page").and_then(Tokens::from_answer).ok_or(ApiError::Status(0, "The server sent no session".into()))?;
    let username = v.get("username").and_then(|u| u.as_str()).unwrap_or("").to_string();
    Ok(SignedIn { base, tokens, username, who: String::new() })
}

pub fn split_pair_link(link: &str) -> Option<(String, String)> {
    let link = link.trim();
    let (url, code) = link.split_once('#')?;
    let code = code.trim().to_string();
    let base = url.trim_end_matches('/').strip_suffix("/pair")?;
    if code.len() < 8 { return None; }
    Some((normalize_base(base), code))
}

/// Google or GitHub, in the system browser: start it, then [oauth_poll] until done.
/// Answers {url, pollId, confirmCode}: the browser page asks the person to
/// check that code matches the one this client shows.
pub fn oauth_start(base: &str, provider: &str) -> ApiResult {
    open_call(base, "POST", "/api/auth/oauth/start", Some(&json!({ "provider": provider, "origin": base, "desktop": true })))
}

/// {status: waiting|confirm|failed|expired} or {status: done, token, refreshToken, expiresIn}.
pub fn oauth_poll(base: &str, poll_id: &str) -> ApiResult {
    open_call(base, "POST", "/api/auth/oauth/poll", Some(&json!({ "pollId": poll_id })))
}

/// Signing in through the browser (the server's src/app-login.js): a
/// pending login for this computer. Answers {url, pollId, confirmCode}: open
/// url in the browser, where the person signs in with any method the server
/// offers and allows this app; then [app_login_poll] collects the login.
pub fn app_login_start(base: &str) -> ApiResult {
    let name = gethostname::gethostname().to_string_lossy().to_string();
    open_call(base, "POST", "/api/auth/app/start", Some(&json!({ "origin": base, "device": { "name": name, "platform": "desktop" } })))
}

/// {status: waiting|denied|expired}, or {status: approved, username, sessions: {page, background}}.
pub fn app_login_poll(base: &str, poll_id: &str) -> ApiResult {
    open_call(base, "POST", "/api/auth/app/poll", Some(&json!({ "pollId": poll_id })))
}

/// A saved login: a new access token (and refresh token) from the refresh token.
pub fn refresh(base: &str, refresh_token: &str) -> ApiResult<Tokens> {
    match open_call(base, "POST", "/api/auth/refresh", Some(&json!({ "refreshToken": refresh_token }))) {
        Ok(v) => Tokens::from_answer(&v).ok_or(ApiError::SignedOut),
        Err(ApiError::Status(401, _)) | Err(ApiError::Status(403, _)) => Err(ApiError::SignedOut),
        Err(e) => Err(e),
    }
}

/// A body that tells how much of it has been read (sent).
struct Counting<'a> {
    data: &'a [u8],
    at: usize,
    progress: &'a (dyn Fn(u64, u64) + Send + Sync),
}

impl std::io::Read for Counting<'_> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        // In slices, so the bar moves as the body goes out.
        let n = (self.data.len() - self.at).min(buf.len()).min(64 * 1024);
        buf[..n].copy_from_slice(&self.data[self.at..self.at + n]);
        self.at += n;
        (self.progress)(self.at as u64, self.data.len() as u64);
        Ok(n)
    }
}

// ─── A signed-in session ───

struct Inner {
    base: String,
    agent: ureq::Agent,
    /// Files and speech (`long_agent`).
    long: ureq::Agent,
    tokens: Mutex<Tokens>,
    /// One refresh at a time (a refresh token is spent by its use).
    refresh_lock: Mutex<()>,
    /// Told about every new pair of tokens (to save the refresh token).
    on_tokens: Box<dyn Fn(&Tokens) + Send + Sync>,
    /// keep_fresh's thread runs (one for each Api).
    kept_fresh: std::sync::atomic::AtomicBool,
}

#[derive(Clone)]
pub struct Api(Arc<Inner>);

/// How long before its end the access token is refreshed (keep_fresh).
const REFRESH_AHEAD: Duration = Duration::from_secs(300);

/// How long before its end a token with `left` to live is refreshed: five minutes, half its life for a shorter one.
fn refresh_ahead(left: Duration) -> Duration { REFRESH_AHEAD.min(left / 2) }

impl Api {
    pub fn new(base: &str, tokens: Tokens, on_tokens: impl Fn(&Tokens) + Send + Sync + 'static) -> Api {
        Api(Arc::new(Inner {
            base: base.to_string(),
            agent: agent(Some(Duration::from_secs(60))),
            long: long_agent(),
            tokens: Mutex::new(tokens),
            refresh_lock: Mutex::new(()),
            on_tokens: Box::new(on_tokens),
            kept_fresh: std::sync::atomic::AtomicBool::new(false),
        }))
    }

    pub fn base(&self) -> &str {
        &self.0.base
    }

    pub fn access(&self) -> String {
        self.0.tokens.lock().unwrap().access.clone()
    }

    /// The access token refreshed ahead of its end (5.4 step 5), on a thread
    /// that sleeps until five minutes before then: a socket about to connect
    /// (Cru waking) never waits for a refresh. It ends with the Api, or when
    /// the login is gone; a failed refresh (offline) is tried again in 30 s.
    pub fn keep_fresh(&self) {
        if self.0.kept_fresh.swap(true, std::sync::atomic::Ordering::Relaxed) { return; }
        let weak = Arc::downgrade(&self.0);
        std::thread::spawn(move || { let (mut seen, mut ahead): (Option<String>, Duration) = (None, REFRESH_AHEAD); loop {
            let Some(inner) = weak.upgrade() else { return };
            let (access, left) = {
                let t = inner.tokens.lock().unwrap_or_else(|p| p.into_inner());
                (t.access.clone(), t.expires_at.saturating_duration_since(Instant::now()))
            };
            // How far ahead, once per token: five minutes, or half its life for a shorter one (never a refresh loop).
            if seen.as_ref() != Some(&access) { seen = Some(access.clone()); ahead = refresh_ahead(left); }
            if left > ahead { drop(inner); std::thread::sleep(left - ahead); continue; }
            match Api(inner).refresh_after(&access) {
                Ok(()) => {}
                Err(ApiError::SignedOut) => return,
                Err(_) => std::thread::sleep(Duration::from_secs(30)),
            }
        } });
    }

    /// A fresh access token if this one is near its end (for a socket about to connect).
    pub fn fresh_access(&self) -> ApiResult<String> {
        let (access, near_end) = {
            let t = self.0.tokens.lock().unwrap();
            (t.access.clone(), t.expires_at.saturating_duration_since(Instant::now()) < Duration::from_secs(120))
        };
        if near_end { self.refresh_after(&access)?; }
        Ok(self.access())
    }

    /// Refresh, unless someone already did since [used] was handed out.
    pub fn refresh_after(&self, used: &str) -> ApiResult<()> {
        let _one_at_a_time = self.0.refresh_lock.lock().unwrap();
        let refresh_token = {
            let t = self.0.tokens.lock().unwrap();
            if t.access != used { return Ok(()); }
            t.refresh.clone()
        };
        let fresh = refresh(&self.0.base, &refresh_token)?;
        *self.0.tokens.lock().unwrap() = fresh.clone();
        (self.0.on_tokens)(&fresh);
        Ok(())
    }

    fn call(&self, method: &str, path: &str, body: Option<&Value>) -> ApiResult {
        let url = format!("{}{}", self.0.base, path);
        let mut access = self.access();
        for attempt in 0..2 {
            let req = |token: &str| {
                let auth = format!("Bearer {token}");
                match (method, body) {
                    ("GET", _) => self.0.agent.get(&url).header("Authorization", &auth).call(),
                    ("DELETE", None) => self.0.agent.delete(&url).header("Authorization", &auth).call(),
                    ("DELETE", Some(b)) => self.0.agent.delete(&url).header("Authorization", &auth).header("Content-Type", "application/json").force_send_body().send(b.to_string()),
                    ("PUT", Some(b)) => self.0.agent.put(&url).header("Authorization", &auth).header("Content-Type", "application/json").send(b.to_string()),
                    ("PUT", None) => self.0.agent.put(&url).header("Authorization", &auth).send_empty(),
                    ("PATCH", Some(b)) => self.0.agent.patch(&url).header("Authorization", &auth).header("Content-Type", "application/json").send(b.to_string()),
                    ("PATCH", None) => self.0.agent.patch(&url).header("Authorization", &auth).send_empty(),
                    (_, Some(b)) => self.0.agent.post(&url).header("Authorization", &auth).header("Content-Type", "application/json").send(b.to_string()),
                    (_, None) => self.0.agent.post(&url).header("Authorization", &auth).send_empty(),
                }
            };
            let (status, result) = read(req(&access));
            if status == 401 && attempt == 0 {
                self.refresh_after(&access)?;
                access = self.access();
                continue;
            }
            if status == 401 { return Err(ApiError::SignedOut); }
            return result;
        }
        unreachable!()
    }

    pub fn get(&self, path: &str) -> ApiResult {
        self.call("GET", path, None)
    }

    pub fn delete(&self, path: &str) -> ApiResult {
        self.call("DELETE", path, None)
    }

    pub fn post(&self, path: &str, body: &Value) -> ApiResult {
        self.call("POST", path, Some(body))
    }

    pub fn patch(&self, path: &str, body: &Value) -> ApiResult {
        self.call("PATCH", path, Some(body))
    }

    /// POST a JSON body, telling `progress(sent, total)` as it goes out (the
    /// upload bar); the answer raw, as (status, body), for the caller to read
    /// (a proxy's HTML is an answer too). Status 0: no answer at all.
    pub fn post_with_progress(&self, path: &str, body: &[u8], progress: &(dyn Fn(u64, u64) + Send + Sync)) -> ApiResult<(u16, String)> {
        let url = format!("{}{}", self.0.base, path);
        let mut access = self.access();
        for attempt in 0..2 {
            let mut reader = Counting { data: body, at: 0, progress };
            let r = self.0.long.post(&url)
                .header("Authorization", &format!("Bearer {access}"))
                .header("Content-Type", "application/json")
                .header("Content-Length", &body.len().to_string())
                .send(ureq::SendBody::from_reader(&mut reader));
            let (status, text) = match r {
                Ok(mut resp) => (resp.status().as_u16(), resp.body_mut().with_config().limit(16 * 1024 * 1024).read_to_string().unwrap_or_default()),
                Err(_) => (0, String::new()),
            };
            if status == 401 && attempt == 0 {
                self.refresh_after(&access)?;
                access = self.access();
                continue;
            }
            if status == 401 { return Err(ApiError::SignedOut); }
            return Ok((status, text));
        }
        unreachable!()
    }

    /// A request with a raw body of `content_type` (a picture: PUT
    /// /api/project-icon/own), or none (an empty DELETE); the answer raw, as
    /// (status, body), for the caller to read: an older server's 404 or 405
    /// is an answer too. Status 0: no answer at all.
    pub fn send_raw(&self, method: &str, path: &str, content_type: &str, body: &[u8]) -> ApiResult<(u16, String)> {
        let url = format!("{}{}", self.0.base, path);
        let mut access = self.access();
        for attempt in 0..2 {
            let auth = format!("Bearer {access}");
            let r = match method {
                "DELETE" => self.0.agent.delete(&url).header("Authorization", &auth).call(),
                "POST" => self.0.long.post(&url).header("Authorization", &auth).header("Content-Type", content_type).send(body),
                _ => self.0.long.put(&url).header("Authorization", &auth).header("Content-Type", content_type).send(body),
            };
            let (status, text) = match r {
                Ok(mut resp) => (resp.status().as_u16(), resp.body_mut().with_config().limit(16 * 1024 * 1024).read_to_string().unwrap_or_default()),
                Err(_) => (0, String::new()),
            };
            if status == 401 && attempt == 0 {
                self.refresh_after(&access)?;
                access = self.access();
                continue;
            }
            if status == 401 { return Err(ApiError::SignedOut); }
            return Ok((status, text));
        }
        unreachable!()
    }

    /// A GET whose body is streamed to `sink` (bytes, and the total when
    /// the server says it); `sink` returns false to stop (a cancel). An
    /// answer other than 200 is read as text instead: (status, text).
    pub fn get_stream(&self, path: &str, sink: &mut dyn FnMut(&[u8], u64) -> bool) -> ApiResult<(u16, String)> {
        use std::io::Read;
        let url = format!("{}{}", self.0.base, path);
        let mut access = self.access();
        for attempt in 0..2 {
            let r = self.0.long.get(&url).header("Authorization", &format!("Bearer {access}")).call();
            let mut resp = match r { Ok(resp) => resp, Err(e) => return Err(crate::reach::net(e)) };
            let status = resp.status().as_u16();
            if status == 401 && attempt == 0 { self.refresh_after(&access)?; access = self.access(); continue; }
            if status == 401 { return Err(ApiError::SignedOut); }
            if status != 200 { return Ok((status, resp.body_mut().read_to_string().unwrap_or_default())); }
            let total = resp.headers().get("content-length").and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
            let mut rd = resp.body_mut().with_config().limit(u64::MAX).reader();
            let mut buf = vec![0u8; 64 * 1024];
            loop {
                let n = rd.read(&mut buf).map_err(|e| crate::reach::net(e))?;
                if n == 0 { break; }
                if !sink(&buf[..n], total) { return Ok((499, String::new())); }
            }
            return Ok((200, String::new()));
        }
        unreachable!()
    }

    /// POST a JSON body and read the answer as it streams (Claude's voice,
    /// 2.24): `head(content type, X-Sample-Rate)` first, then `sink(bytes)`
    /// (false stops). An answer other than 200 comes back as (status, text).
    pub fn post_stream(&self, path: &str, body: &Value, accept: &str, head: &mut dyn FnMut(&str, Option<&str>), sink: &mut dyn FnMut(&[u8]) -> bool) -> ApiResult<(u16, String)> {
        use std::io::Read;
        let url = format!("{}{}", self.0.base, path);
        let bytes = serde_json::to_vec(body).unwrap_or_default();
        let mut access = self.access();
        for attempt in 0..2 {
            let r = self.0.long.post(&url)
                .header("Authorization", &format!("Bearer {access}"))
                .header("Content-Type", "application/json")
                .header("Accept", accept)
                .send(&bytes[..]);
            let mut resp = match r { Ok(resp) => resp, Err(e) => return Err(crate::reach::net(e)) };
            let status = resp.status().as_u16();
            if status == 401 && attempt == 0 { self.refresh_after(&access)?; access = self.access(); continue; }
            if status == 401 { return Err(ApiError::SignedOut); }
            if status != 200 { return Ok((status, resp.body_mut().read_to_string().unwrap_or_default())); }
            let ct = resp.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
            let xr = resp.headers().get("x-sample-rate").and_then(|v| v.to_str().ok()).map(str::to_string);
            head(&ct, xr.as_deref());
            let mut rd = resp.body_mut().with_config().limit(u64::MAX).reader();
            let mut buf = vec![0u8; 16 * 1024];
            loop {
                let n = rd.read(&mut buf).map_err(|e| crate::reach::net(e))?;
                if n == 0 { break; }
                if !sink(&buf[..n]) { return Ok((499, String::new())); }
            }
            return Ok((200, ct));
        }
        unreachable!()
    }

    /// A GET's bytes (a picture, a poster): (status, bytes or the error text).
    pub fn get_bytes(&self, path: &str) -> ApiResult<(u16, Vec<u8>)> {
        let mut out = Vec::new();
        let (st, text) = self.get_stream(path, &mut |b, _| { out.extend_from_slice(b); true })?;
        Ok(if st == 200 { (st, out) } else { (st, text.into_bytes()) })
    }

    /// The URL of the server's /ws, with a fresh access token.
    pub fn ws_url(&self) -> ApiResult<String> {
        let token = self.fresh_access()?;
        let ws_base = self.0.base.replacen("https://", "wss://", 1).replacen("http://", "ws://", 1);
        Ok(format!("{ws_base}/ws?token={token}{}", ws_query(page_id(), &gethostname::gethostname().to_string_lossy())))
    }

    /// The server's event stream (/api/events): calls [on_event](name, data)
    /// for each event until the stream ends or fails, or `on_event` answers
    /// false (a newer stream took over). Blocks.
    pub fn events(&self, mut on_event: impl FnMut(&str, &str) -> bool) -> ApiResult<()> {
        use std::io::BufRead;
        let token = self.fresh_access()?;
        let url = format!("{}/api/events?token={}{}", self.0.base, token, client_param());
        // No global timeout (the stream stays open), but the connect and the
        // response's head are bounded: a restarting server never holds it (T14).
        let a: ureq::Agent = ureq::Agent::config_builder().http_status_as_error(false).user_agent(USER_AGENT).middleware(tagged)
            .timeout_connect(Some(Duration::from_secs(10))).timeout_recv_response(Some(Duration::from_secs(30))).build().into();
        let resp = a.get(&url).header("Accept", "text/event-stream").call().map_err(|e| crate::reach::net(e))?;
        let status = resp.status().as_u16();
        if status == 401 {
            self.refresh_after(&token)?;
            return Err(ApiError::Status(401, String::new()));
        }
        if status != 200 { return Err(ApiError::Status(status, String::new())); }
        let reader = std::io::BufReader::new(resp.into_body().into_reader());
        let (mut name, mut data) = (String::new(), String::new());
        for line in reader.lines() {
            let line = line.map_err(|e| crate::reach::net(e))?;
            if line.is_empty() {
                if !data.is_empty() && !on_event(if name.is_empty() { "message" } else { &name }, &data) { return Ok(()); }
                name.clear();
                data.clear();
            } else if let Some(v) = line.strip_prefix("event:") {
                name = v.trim().to_string();
            } else if let Some(v) = line.strip_prefix("data:") {
                if !data.is_empty() { data.push('\n'); }
                data.push_str(v.strip_prefix(' ').unwrap_or(v));
            }
            // ":" lines (padding, keep-alives) are ignored.
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_socket_says_its_page_and_the_pcs_name() {
        // F20: the parent's card can name the PC ("On the PC, Farhan's PC"); a name of any letters goes whole.
        let q = super::ws_query("pgabc123", " Farhan's PC/den ");
        assert!(q.ends_with("&page=pgabc123&device=Farhan%27s%20PC%2Fden"), "{q}");
        assert!(super::ws_query("pg1", "").ends_with("&page=pg1&device="));
        assert_eq!(super::query_escape("ü&="), "%C3%BC%26%3D");
    }

    #[test]
    fn a_token_is_refreshed_ahead_and_a_short_one_never_in_a_loop() {
        use super::refresh_ahead;
        use std::time::Duration;
        let s = Duration::from_secs;
        assert_eq!(refresh_ahead(s(900)), s(300));
        // A two-minute token: at half its life, so the next one is not refreshed at once.
        assert_eq!(refresh_ahead(s(120)), s(60));
        assert_eq!(refresh_ahead(s(0)), s(0));
    }

    #[test]
    fn the_client_says_it_is_the_pc_app_but_a_development_build_does_not() {
        use super::tag_for;
        assert_eq!(tag_for("1.21.10").as_deref(), Some("desktop/1.21.10"));
        assert_eq!(tag_for("1.22.0-beta.1").as_deref(), Some("desktop/1.22.0-beta.1"));
        // A development build calls itself 0.1.0: the server's MIN_CLIENT would refuse it.
        assert_eq!(tag_for("0.1.0"), None);
        assert_eq!(tag_for(""), None);
        assert_eq!(tag_for("1.2 3"), None);
        assert_eq!(tag_for(&"9".repeat(41)), None);
    }

    use super::*;

    /// Job K: an answer with half an emoji is read, the half as U+FFFD.
    #[test]
    fn an_answer_with_half_an_emoji_is_not_lost() {
        assert_eq!(body_json(r#"{"ok":true,"title":"cut \ud83d"}"#)["title"], "cut \u{fffd}");
        assert_eq!(body_json(r#"{"ok":true}"#)["ok"], true);
        assert_eq!(body_json("<html>"), Value::Null);
    }

    /// A1: who a session is, from /api/collab/me.
    #[test]
    fn who_a_session_is() {
        assert_eq!(who_from((200, Ok(json!({ "ok": true, "name": "Sam" })))), "collab:Sam");
        assert_eq!(who_from((400, Err(ApiError::Status(400, "Not a collaborator session".into())))), "owner");
        assert_eq!(who_from((404, Err(ApiError::Status(404, String::new())))), "owner");
        assert_eq!(who_from((0, Err(ApiError::Net("down".into())))), "");
        assert_eq!(who_from((500, Err(ApiError::Status(500, String::new())))), "");
        assert_eq!(who_from((200, Ok(json!({ "ok": true })))), "");
    }

    #[test]
    fn bases_and_pair_links() {
        assert_eq!(normalize_base("dev.faruhaan.com/"), "https://dev.faruhaan.com");
        assert_eq!(normalize_base("localhost:8889"), "http://localhost:8889");
        assert_eq!(normalize_base("https://x.y/some/path"), "https://x.y");
        let (b, c) = split_pair_link("https://dev.faruhaan.com/pair#0123456789abcdef01234567").unwrap();
        assert_eq!((b.as_str(), c.as_str()), ("https://dev.faruhaan.com", "0123456789abcdef01234567"));
        assert!(split_pair_link("https://x/notpair#abc").is_none());
    }
}
