//! What the app and the browser host share that needs no CEF: the devices a
//! page can emulate, the cache folders, the clock.

/// A device the panel can emulate. Index 0 is "Responsive" (no emulation: the
/// page is the panel's own size).
pub struct Device {
    pub name: &'static str,
    pub w: i32,
    pub h: i32,
    pub dpr: f32,
    pub mobile: bool,
    pub ua: &'static str,
}

/// The drawer's devices (app/vendor/crundi-browser-drawer.js DEVICES), in its order.
pub const DEVICES: &[Device] = &[
    Device { name: "Responsive", w: 0, h: 0, dpr: 1.0, mobile: false, ua: "" },
    Device { name: "iPhone SE", w: 375, h: 667, dpr: 2.0, mobile: true, ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1" },
    Device { name: "iPhone 12 Pro", w: 390, h: 844, dpr: 3.0, mobile: true, ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1" },
    Device { name: "iPhone 15 Pro", w: 393, h: 852, dpr: 3.0, mobile: true, ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" },
    Device { name: "iPhone 16 Pro", w: 393, h: 852, dpr: 3.0, mobile: true, ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" },
    Device { name: "iPhone 16 Pro Max", w: 430, h: 932, dpr: 3.0, mobile: true, ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" },
    Device { name: "iPad Mini", w: 768, h: 1024, dpr: 2.0, mobile: true, ua: "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" },
    Device { name: "iPad Air", w: 820, h: 1180, dpr: 2.0, mobile: true, ua: "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" },
    Device { name: "iPad Pro", w: 1024, h: 1366, dpr: 2.0, mobile: true, ua: "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" },
    Device { name: "Pixel 5", w: 393, h: 851, dpr: 2.75, mobile: true, ua: "Mozilla/5.0 (Linux; Android 11; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/90.0.4430.91 Mobile Safari/537.36" },
    Device { name: "Pixel 7", w: 412, h: 915, dpr: 2.625, mobile: true, ua: "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36" },
    Device { name: "Pixel 8 Pro", w: 430, h: 932, dpr: 2.625, mobile: true, ua: "Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36" },
    Device { name: "Galaxy S22", w: 360, h: 800, dpr: 3.0, mobile: true, ua: "Mozilla/5.0 (Linux; Android 13; SM-S901B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36" },
    Device { name: "Galaxy S24 Ultra", w: 412, h: 915, dpr: 2.625, mobile: true, ua: "Mozilla/5.0 (Linux; Android 14; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36" },
    Device { name: "Galaxy Z Fold 5", w: 344, h: 882, dpr: 2.8, mobile: true, ua: "Mozilla/5.0 (Linux; Android 13; SM-F946B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Mobile Safari/537.36" },
    Device { name: "Galaxy Z Flip 5", w: 264, h: 844, dpr: 2.8, mobile: true, ua: "Mozilla/5.0 (Linux; Android 13; SM-F731B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Mobile Safari/537.36" },
    Device { name: "Surface Pro 9", w: 1200, h: 1800, dpr: 2.0, mobile: true, ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" },
    Device { name: "Desktop 1280", w: 1280, h: 800, dpr: 1.0, mobile: false, ua: "" },
    Device { name: "Full HD 1920", w: 1920, h: 1080, dpr: 1.0, mobile: false, ua: "" },
];

impl Device {
    /// The menu's label: "Responsive", or "iPhone SE  375x667".
    pub fn label(&self) -> String { if self.w == 0 { self.name.to_string() } else { format!("{}  {}x{}", self.name, self.w, self.h) } }
}

/// The CEF profile folder of a network ("" for this PC's: CEF's global one).
pub fn profile_dir(network: &str) -> String {
    match network {
        "client" | "" => String::new(),
        "server" => "drawer-srv".into(),
        n if n.starts_with("mem:") => String::new(),
        n => format!("drawer-hp-{}", n.trim_start_matches("hp:")),
    }
}

/// CEF's root cache folder (a network's profile must be inside it);
/// CRUNDI_CEF_CACHE gives each client running at once a profile of its own.
/// Under the test driver without one, the profile is in the run's own config
/// folder (CRUNDI_CONFIG_DIR/cef, as test/lib.mjs gives it): never the one
/// the person's own client and every other run on this PC share, which CEF
/// would not open a second time ("Opening in existing browser session").
pub fn cef_root() -> std::path::PathBuf {
    let var = |k: &str| std::env::var_os(k).filter(|v| !v.is_empty());
    if let Some(c) = test_root(var("CRUNDI_CEF_CACHE"), var("CRUNDI_TEST_PORT").is_some(), var("CRUNDI_CONFIG_DIR")) { return c; }
    let cache: std::path::PathBuf = std::env::var_os("XDG_CACHE_HOME").map(Into::into)
        .or_else(|| std::env::var_os("LOCALAPPDATA").map(Into::into))
        .or_else(|| std::env::var_os("HOME").map(|h| std::path::PathBuf::from(h).join(".cache")))
        .unwrap_or_else(std::env::temp_dir);
    cache.join("crundi-v2")
}

/// A profile of the run's own: the one asked for, or the test run's.
fn test_root(asked: Option<std::ffi::OsString>, driver: bool, config: Option<std::ffi::OsString>) -> Option<std::path::PathBuf> {
    asked.map(Into::into).or_else(|| config.filter(|_| driver).map(|c| std::path::PathBuf::from(c).join("cef")))
}

/// The proxy preference a network's profile gets (Chrome's "proxy"): every
/// request through the app's proxy on `port` (net.rs), loopback included
/// (`<-loopback>`: the server's localhost is reached through it, not this
/// PC's).
pub fn proxy_pref(port: u16) -> serde_json::Value {
    serde_json::json!({ "mode": "fixed_servers", "server": format!("http://127.0.0.1:{port}"), "bypass_list": "<-loopback>" })
}

/// What a tab on `network` says when its proxy could not be set, so it did
/// not load (and never went out on this PC's own network instead).
pub fn network_failed(network: &str, why: &str) -> String {
    let name = match network {
        "server" => "the Server network".to_string(),
        n => match n.strip_prefix("hp:") { Some(h) => format!("the homepool network {h}"), None => format!("the {n} network") },
    };
    format!("This page was not loaded: {name} could not be set up ({why}). It was not opened on this PC's own network instead.")
}

/// A page made here, with nothing to fetch (a blocked network still shows it).
pub fn local_page(url: &str) -> bool {
    let u = url.trim_start().to_ascii_lowercase();
    u.starts_with("data:") || u.starts_with("about:") || u.starts_with("devtools:") || u.starts_with("chrome-error:")
}

/// One DevTools message as the host reads it. CEF's own split of a message
/// into a method result or an event can hand its callback a size it never
/// set (the host aborted in cef-rs's from_raw_parts once a page ran on a
/// proxied profile), so the host reads the raw message itself.
#[derive(Debug, PartialEq)]
pub enum Devtools {
    /// A reply to call `call`: its "result", or its "error" when it failed.
    Result { call: i32, ok: bool, result: serde_json::Value },
    /// An event: its method and params.
    Event { method: String, params: serde_json::Value },
    /// Not JSON, or neither.
    Other,
}

pub fn devtools_message(raw: &[u8]) -> Devtools {
    let Ok(serde_json::Value::Object(mut m)) = serde_json::from_slice::<serde_json::Value>(raw) else { return Devtools::Other };
    if let Some(call) = m.get("id").and_then(|v| v.as_i64()) {
        let (ok, result) = match m.remove("error") {
            Some(e) => (false, e),
            None => (true, m.remove("result").unwrap_or(serde_json::Value::Null)),
        };
        return Devtools::Result { call: call as i32, ok, result };
    }
    match m.remove("method") {
        Some(serde_json::Value::String(method)) => Devtools::Event { method, params: m.remove("params").unwrap_or(serde_json::Value::Null) },
        _ => Devtools::Other,
    }
}

pub fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// CEF's cursor kinds folded into the ones a view shows (the host sends
/// these numbers; view.rs `cursor_style` maps them to GPUI's).
pub mod cursor {
    pub const ARROW: i32 = 0;
    pub const HAND: i32 = 1;
    pub const IBEAM: i32 = 2;
    pub const CROSS: i32 = 3;
    pub const MOVE: i32 = 4;
    pub const WAIT: i32 = 5;
    pub const NOT_ALLOWED: i32 = 6;
    pub const EW: i32 = 7;
    pub const NS: i32 = 8;
    pub const NESW: i32 = 9;
    pub const NWSE: i32 = 10;
    pub const GRAB: i32 = 11;
    pub const GRABBING: i32 = 12;
    pub const HELP: i32 = 13;
    pub const NONE: i32 = 14;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_test_run_has_a_profile_of_its_own() {
        let o = |s: &str| Some(std::ffi::OsString::from(s));
        assert_eq!(test_root(o("/x/cef"), true, o("/run")), Some("/x/cef".into()), "the one asked for");
        assert_eq!(test_root(None, true, o("/run")), Some(std::path::Path::new("/run").join("cef")), "under the driver: the run's config folder");
        assert_eq!(test_root(None, false, o("/run")), None, "the person's own: the shared one");
        assert_eq!(test_root(None, true, None), None);
    }

    #[test]
    fn devtools_messages_split() {
        use serde_json::json;
        assert_eq!(devtools_message(br#"{"id":7,"result":{"a":1}}"#), Devtools::Result { call: 7, ok: true, result: json!({"a":1}) });
        assert_eq!(devtools_message(br#"{"id":8,"error":{"code":-32000,"message":"no"}}"#), Devtools::Result { call: 8, ok: false, result: json!({"code":-32000,"message":"no"}) });
        assert_eq!(devtools_message(br#"{"id":9}"#), Devtools::Result { call: 9, ok: true, result: serde_json::Value::Null });
        assert_eq!(devtools_message(br#"{"method":"Network.requestWillBeSent","params":{"requestId":"1"}}"#), Devtools::Event { method: "Network.requestWillBeSent".into(), params: json!({"requestId":"1"}) });
        assert_eq!(devtools_message(b"not json"), Devtools::Other);
        assert_eq!(devtools_message(b"[1]"), Devtools::Other);
    }

    #[test]
    fn proxy_pref_sends_loopback_through() {
        let p = proxy_pref(4123);
        assert_eq!(p["mode"], "fixed_servers");
        assert_eq!(p["server"], "http://127.0.0.1:4123");
        assert_eq!(p["bypass_list"], "<-loopback>");
    }

    #[test]
    fn a_failed_network_says_so() {
        let t = network_failed("server", "refused");
        assert!(t.contains("the Server network could not be set up (refused)"), "{t}");
        assert!(t.contains("not opened on this PC's own network"), "{t}");
        assert!(network_failed("hp:abc", "x").contains("the homepool network abc"));
    }

    #[test]
    fn only_local_pages_pass_a_blocked_network() {
        for u in ["data:text/html,x", "about:blank", " About:blank", "chrome-error://chromewebdata/"] { assert!(local_page(u), "{u}"); }
        for u in ["http://127.0.0.1:4800/", "https://ifconfig.me", "ws://x", "blob:https://a/b", ""] { assert!(!local_page(u), "{u}"); }
    }

    #[test]
    fn profiles_by_network() {
        assert_eq!(profile_dir("client"), "");
        assert_eq!(profile_dir("server"), "drawer-srv");
        assert_eq!(profile_dir("hp:n1"), "drawer-hp-n1");
        assert_eq!(profile_dir("mem:x"), "");
    }
}
