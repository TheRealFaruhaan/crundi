//! The Docker tab's pure rules (app/vendor/crundi-docker.js): numbers, times,
//! states, ports, the filter, a log line's time, the charts' series, what a
//! clean-up is called and what the groups of forwards are. Unit-tested.

use crundi_core::day::{date_text, DateOpts};
use serde_json::Value;

/// bytes(): "—" for nothing, "512 B", "1.5 KB", "24 MB", "120 MB".
pub fn bytes(n: Option<f64>) -> String {
    let Some(n) = n.filter(|x| x.is_finite()) else { return "—".into() };
    if n < 1024.0 { return format!("{} B", n.round() as i64); }
    let u = ["KB", "MB", "GB", "TB"];
    let (mut v, mut i) = (n / 1024.0, 0);
    while v >= 1024.0 && i < u.len() - 1 { v /= 1024.0; i += 1; }
    let t = if v >= 100.0 { format!("{}", v.round()) } else { format!("{:.1}", (v * 10.0).round() / 10.0) };
    format!("{} {}", t.strip_suffix(".0").unwrap_or(&t), u[i])
}

/// pct(): "—", "3.4%", "120%".
pub fn pct(n: Option<f64>) -> String {
    let Some(n) = n.filter(|x| x.is_finite()) else { return "—".into() };
    if n >= 100.0 { format!("{}%", n.round() as i64) } else { format!("{:.1}%", n) }
}

/// A JSON number as Some, null or missing as None.
pub fn num(v: &Value, k: &str) -> Option<f64> {
    v.get(k).and_then(|x| x.as_f64())
}

/// Milliseconds since 1970 from a unix-seconds number or an ISO string.
pub fn ms_of(t: &Value) -> Option<f64> {
    match t {
        Value::Number(n) => n.as_f64().map(|s| s * 1000.0),
        Value::String(s) => chrono::DateTime::parse_from_rfc3339(s).ok().map(|d| d.timestamp_millis() as f64),
        _ => None,
    }
}

pub fn now_ms() -> f64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as f64).unwrap_or(0.0)
}

/// ago(): "just now", "5 min ago", "3 h ago", "4 days ago", "2 months ago", "3 years ago"; "" for no time.
pub fn ago_at(now: f64, t: &Value) -> String {
    let Some(ms) = ms_of(t).filter(|m| *m > 0.0) else { return String::new() };
    let s = ((now - ms) / 1000.0).max(0.0).floor() as i64;
    if s < 60 { return "just now".into(); }
    let m = s / 60; if m < 60 { return format!("{m} min ago"); }
    let h = m / 60; if h < 48 { return format!("{h} h ago"); }
    let d = h / 24; if d < 60 { return format!("{d} days ago"); }
    let mo = d / 30; if mo < 24 { return format!("{mo} months ago"); }
    format!("{} years ago", d / 365)
}

pub fn ago(t: &Value) -> String { ago_at(now_ms(), t) }

/// when(): "24 Oct, 14:05 (3 days ago)", as every date in Crundi; "" for Docker's zero time.
pub fn when(iso: &Value) -> String {
    let Some(ms) = ms_of(iso).filter(|m| *m >= 86400000.0) else { return String::new() };
    format!("{} ({})", date_text(&chrono::Local, ms as i64, now_ms() as i64, DateOpts { today: true, ..Default::default() }), ago(iso))
}

/// stateKey(): unhealthy when a running container fails its check, else its state.
pub fn state_key(c: &Value) -> String {
    let st = c.get("state").and_then(|x| x.as_str()).unwrap_or("");
    if c.get("health").and_then(|x| x.as_str()) == Some("unhealthy") && st == "running" { return "unhealthy".into(); }
    if st.is_empty() { "exited".into() } else { st.into() }
}

/// The dot of a container's state, and the tone of its line: the status is always in words beside it.
pub fn dot_of(c: &Value) -> &'static str {
    match state_key(c).as_str() { "running" => "ok", "paused" | "restarting" | "unhealthy" => "warn", "dead" => "bad", _ => "idle" }
}

/// portText(): "8080/tcp" unpublished; "127.0.0.1:80→8080", "80→53/udp".
pub fn port_text(p: &Value) -> String {
    let private = crate::services::kit::s(p, "private");
    let ty = crate::services::kit::s(p, "type");
    let public = crate::services::kit::s(p, "public");
    if public.is_empty() || public == "0" { return format!("{private}/{ty}"); }
    let ip = crate::services::kit::s(p, "ip");
    let ip = if !ip.is_empty() && ip != "0.0.0.0" && ip != "::" { format!("{ip}:") } else { String::new() };
    format!("{ip}{public}→{private}{}", if ty != "tcp" { format!("/{ty}") } else { String::new() })
}

/// matches(): every word of the filter is somewhere in the parts (any case).
pub fn matches(filter: &str, parts: &[String]) -> bool {
    if filter.trim().is_empty() { return true; }
    let hay = parts.join(" ").to_lowercase();
    filter.to_lowercase().split_whitespace().all(|w| hay.contains(w))
}

/// plural(): "1 stack", "2 stacks".
pub fn plural(n: usize, one: &str) -> String { if n == 1 { format!("1 {one}") } else { format!("{n} {one}s") } }

// ─── What is cleaned, and what is behind a forward ───

/// A clean-up: its name for the server, in the menu, and its question.
pub struct Prune { pub kind: &'static str, pub label: &'static str, pub title: &'static str, pub body: &'static str, pub ok: &'static str }
pub const PRUNES: [Prune; 6] = [
    Prune { kind: "containers", label: "Remove stopped containers…", title: "Remove every stopped container?", body: "Their writable layers go; running ones are kept. A stopped container may be one someone means to start again.", ok: "Remove" },
    Prune { kind: "images", label: "Clean untagged images…", title: "Remove untagged images?", body: "Images with no tag (left behind by builds and pulls) are removed.", ok: "Remove" },
    Prune { kind: "images-all", label: "Clean unused images…", title: "Remove every unused image?", body: "Every image no container uses is removed, tagged or not. It is pulled or built again when it is next needed.", ok: "Remove" },
    Prune { kind: "volumes", label: "Clean unused volumes…", title: "Delete every unused volume and its data?", body: "Data in volumes no container uses is deleted for good, named volumes too.", ok: "Delete" },
    Prune { kind: "networks", label: "Clean unused networks…", title: "Remove unused networks?", body: "Networks no container is on are removed. Docker’s own stay.", ok: "Remove" },
    Prune { kind: "build", label: "Clear the build cache…", title: "Clear the whole build cache?", body: "It is made again by the next build, which is slower for it.", ok: "Clear" },
];

/// The forwards by what is behind each (`crundi-forward-form.js`, GROUPS): one list for Docker, Info and Android.
pub struct Group { pub state: &'static str, pub title: &'static str, pub help: &'static str, pub dot: &'static str }
pub const GROUPS: [Group; 4] = [
    Group { state: "orphaned", title: "Nothing behind it", help: "No container publishes this port and nothing answers on it. Left over from something that is gone, most likely.", dot: "warn" },
    Group { state: "stopped", title: "Container stopped", help: "The container that publishes this port is not running.", dot: "bad" },
    Group { state: "container", title: "Running container", help: "", dot: "ok" },
    Group { state: "other", title: "Another program", help: "Something on this machine answers on the port, but not a container.", dot: "idle" },
];

// ─── A log line ───

/// The web's log record: a leading Docker timestamp split off.
pub fn split_ts(line: &str) -> (String, String) {
    let b = line.as_bytes();
    // 2026-11-15T10:20:30.123456789Z
    if b.len() > 20 && b[4] == b'-' && b[7] == b'-' && b[10] == b'T' && b[..4].iter().all(|c| c.is_ascii_digit()) {
        if let Some(z) = line[11..].find('Z') {
            let end = 11 + z;
            if line[11..end].chars().all(|c| c.is_ascii_digit() || c == ':' || c == '.') {
                let ts = line[..=end].to_string();
                let mut rest = &line[end + 1..];
                if let Some(r) = rest.strip_prefix(' ') { rest = r; }
                return (ts, rest.to_string());
            }
        }
    }
    (String::new(), line.to_string())
}

/// A timestamp as the log shows it: "2026-11-15 10:20:30.123".
pub fn ts_show(ts: &str) -> String {
    ts.replacen('T', " ", 1).chars().take(23).collect()
}

// ─── Charts ───

/// How many samples a chart holds across its width (the web's chartSvg: 90).
pub const CHART_N: usize = 90;

/// A series for the chart: its last CHART_N values, a missing one as 0.
pub fn series(values: &[Option<f64>]) -> Vec<f32> {
    values.iter().rev().take(CHART_N).rev().map(|v| v.unwrap_or(0.0) as f32).collect()
}

/// The largest value of a few series, and `hint` at least.
pub fn chart_max(series: &[&[Option<f64>]], hint: f64) -> f64 {
    let mut m = hint;
    for s in series { for v in s.iter().flatten() { if *v > m { m = *v; } } }
    if m > 0.0 { m } else { 1.0 }
}

/// rates(): a counter's per-second rate between samples.
pub fn rates(samples: &[Value], key: &str) -> Vec<Option<f64>> {
    let mut out = Vec::new();
    for i in 1..samples.len() {
        let dt = (crate::services::kit::n(&samples[i], "at") - crate::services::kit::n(&samples[i - 1], "at")) / 1000.0;
        out.push(Some(if dt > 0.0 { ((crate::services::kit::n(&samples[i], key) - crate::services::kit::n(&samples[i - 1], key)) / dt).max(0.0) } else { 0.0 }));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[::core::prelude::v1::test]
    fn numbers() {
        assert_eq!(bytes(None), "—");
        assert_eq!(bytes(Some(512.0)), "512 B");
        assert_eq!(bytes(Some(1536.0)), "1.5 KB");
        assert_eq!(bytes(Some(25165824.0)), "24 MB");
        assert_eq!(bytes(Some(163762176.0)), "156 MB");
        assert_eq!(bytes(Some(12541480960.0)), "11.7 GB");
        assert_eq!(pct(Some(3.456)), "3.5%");
        assert_eq!(pct(Some(123.4)), "123%");
        assert_eq!(pct(None), "—");
    }

    #[::core::prelude::v1::test]
    fn times() {
        let now = 1_000_000_000_000.0;
        assert_eq!(ago_at(now, &json!(now / 1000.0 - 30.0)), "just now");
        assert_eq!(ago_at(now, &json!(now / 1000.0 - 600.0)), "10 min ago");
        assert_eq!(ago_at(now, &json!(now / 1000.0 - 5.0 * 86400.0)), "5 days ago");
        assert_eq!(ago_at(now, &json!(now / 1000.0 - 90.0 * 86400.0)), "3 months ago");
        assert_eq!(ago_at(now, &json!("not a date")), "");
        assert_eq!(when(&json!("0001-01-01T00:00:00Z")), "");
        // No slashes, no seconds.
        assert_eq!(when(&json!("2020-06-15T12:00:00Z")).split(", ").next(), Some("15 Jun 2020"));
        assert_eq!((plural(1, "stack"), plural(0, "stack")), ("1 stack".into(), "0 stacks".into()));
    }

    #[::core::prelude::v1::test]
    fn states_and_ports() {
        assert_eq!(state_key(&json!({ "state": "running", "health": "unhealthy" })), "unhealthy");
        assert_eq!(state_key(&json!({ "state": "paused" })), "paused");
        assert_eq!(state_key(&json!({})), "exited");
        assert_eq!(port_text(&json!({ "ip": "127.0.0.1", "public": 7800, "private": 8080, "type": "tcp" })), "127.0.0.1:7800→8080");
        assert_eq!(port_text(&json!({ "ip": "0.0.0.0", "public": 53, "private": 53, "type": "udp" })), "53→53/udp");
        assert_eq!(port_text(&json!({ "private": 5010, "type": "tcp" })), "5010/tcp");
    }

    #[::core::prelude::v1::test]
    fn the_filter() {
        let parts = vec!["homepool-chisel".to_string(), "jpillora/chisel".to_string()];
        assert!(matches("", &parts));
        assert!(matches("CHISEL home", &parts));
        assert!(!matches("chisel redis", &parts));
    }

    #[::core::prelude::v1::test]
    fn timestamps() {
        assert_eq!(split_ts("2026-11-15T10:20:30.123456789Z hello"), ("2026-11-15T10:20:30.123456789Z".into(), "hello".into()));
        assert_eq!(split_ts("plain line"), (String::new(), "plain line".into()));
        assert_eq!(ts_show("2026-11-15T10:20:30.123456789Z"), "2026-11-15 10:20:30.123");
    }

    #[::core::prelude::v1::test]
    fn charts() {
        assert_eq!(series(&[Some(1.0), None]), vec![1.0, 0.0]);
        assert_eq!(series(&vec![Some(1.0); 100]).len(), CHART_N);
        let s = vec![json!({ "at": 0, "netRx": 0 }), json!({ "at": 2000, "netRx": 1000 }), json!({ "at": 4000, "netRx": 500 })];
        assert_eq!(rates(&s, "netRx"), vec![Some(500.0), Some(0.0)]);
        assert_eq!(chart_max(&[&[Some(3.0), None], &[Some(7.0)]], 0.0), 7.0);
    }
}
