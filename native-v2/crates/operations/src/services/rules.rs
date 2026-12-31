//! The tab's words and numbers, with nothing drawn (the pure part of
//! `app/vendor/crundi-services.js`): a service, a forward, how a service is
//! reached, what its figures say.

use super::kit::{self, n, s, t};
use serde_json::Value;

/// CPU past this (of one core) is the one figure in colour.
pub const HOT: f32 = 85.;

/// A service as the server lists it, and as its state says it is.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Svc {
    pub key: String,
    pub name: String,
    /// Its project.
    pub alias: String,
    pub command: String,
    pub folder: String,
    pub status: String,
    pub pid: String,
    pub port: i64,
    pub tunnel: bool,
    pub tunnel_status: String,
    pub tunnel_url: String,
    /// Registered by an outside collaborator, and who that is (the owner is
    /// told), or by the one who looks (a collaborator is told).
    pub by_collaborator: bool,
    pub by_name: String,
    pub mine: bool,
}

impl Svc {
    pub fn of(v: &Value) -> Svc {
        let (key, name) = (s(v, "key"), s(v, "name"));
        Svc {
            name: if name.is_empty() { key.clone() } else { name },
            key,
            // A worktree's service keeps its project's alias with the worktree beside it: listed in that folder.
            alias: v.get("worktree").and_then(|w| w.get("alias")).and_then(|a| a.as_str()).filter(|a| !a.is_empty()).map(String::from).unwrap_or_else(|| s(v, "alias")),
            command: s(v, "command"),
            folder: s(v, "projectPath"),
            status: s(v, "status"),
            pid: s(v, "pid"),
            port: n(v, "tunnelPort") as i64,
            tunnel: t(v, "tunnelEnabled"),
            tunnel_status: s(v, "tunnelStatus"),
            tunnel_url: s(v, "tunnelUrl"),
            by_collaborator: t(v, "byCollaborator"),
            by_name: s(v, "createdByName"),
            mine: t(v, "mine"),
        }
    }
    pub fn running(&self) -> bool { self.status == "running" }
    pub fn failed(&self) -> bool { matches!(self.status.as_str(), "crashed" | "error") }
    /// Its default address: "playground:Test App" cannot be a host name.
    pub fn default_name(&self) -> String { host_name(&self.name) }
}

/// Words as a host name: lowercase letters, digits and hyphens, at most 32.
pub fn host_name(words: &str) -> String {
    let raw = words.rsplit(':').next().unwrap_or("").to_lowercase();
    let mut out = String::new();
    let mut dash = false;
    for c in raw.chars() {
        let ok = c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-';
        if ok { out.push(c) } else if !dash { out.push('-') }
        dash = !ok;
    }
    let out: String = out.trim_matches('-').chars().take(32).collect();
    if out.is_empty() { "app".into() } else { out }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Act { Start, Stop, Restart }

impl Act {
    pub fn of(w: &str) -> Option<Act> { Some(match w { "start" => Act::Start, "stop" => Act::Stop, "restart" => Act::Restart, _ => return None }) }
    pub fn word(self) -> &'static str { match self { Act::Start => "start", Act::Stop => "stop", Act::Restart => "restart" } }
}

/// Its dot and its word. `busy`: what was just asked of it.
pub fn state_of(x: &Svc, busy: Option<Act>) -> (&'static str, &'static str) {
    match busy {
        Some(Act::Start) => ("warn", "Starting"),
        Some(Act::Restart) => ("warn", "Restarting"),
        Some(Act::Stop) => ("warn", "Stopping"),
        None if x.running() => ("ok", "Running"),
        None if x.failed() => ("bad", "Failed"),
        None => ("idle", "Stopped"),
    }
}

/// "2h 3m", "3m 12s", "5s" (the server's `formatUptime`) in seconds, and
/// whether it is as fine as that: from an hour on it leaves the seconds out.
pub fn uptime(words: &str) -> Option<(i64, bool)> {
    let (mut secs, mut any, mut fine) = (0, false, true);
    for p in words.split_whitespace() {
        let v: i64 = p.get(..p.len().checked_sub(1)?)?.parse().ok()?;
        secs += v * match p.as_bytes()[p.len() - 1] { b'h' => { fine = false; 3600 } b'm' => 60, b's' => 1, _ => return None };
        any = true;
    }
    any.then_some((secs, fine))
}

/// The words for how long it has been up, as the server's `formatUptime`
/// (the web shows those): "5s", "3m 12s", from an hour on "2h 3m".
pub fn up_words(ms: i64) -> String {
    let s = ms.max(0) / 1000;
    if s < 60 { return format!("{s}s"); }
    if s < 3600 { return format!("{}m {}s", s / 60, s % 60); }
    format!("{}h {}m", s / 3600, s % 3600 / 60)
}

/// When it started (ms), from what was held and an uptime told at `now`. The
/// words are cut down to a whole second or minute, so the earliest told is the
/// nearest to the truth; one that is clearly later is another start.
pub fn since(held: Option<i64>, words: &str, now: i64) -> Option<i64> {
    let (secs, fine) = uptime(words)?;
    let told = now - secs * 1000;
    let grain = if fine { 1000 } else { 60_000 };
    // Two seconds for the way here.
    Some(match held { Some(h) if told >= h - 1500 && told <= h + grain + 2000 => h, _ => told })
}

fn tenth(v: f64) -> f64 { if v >= 100. { v.round() } else { (v * 10.).round() / 10. } }

/// "240 MB", "" for nothing known.
pub fn bytes(n: Option<f64>) -> String {
    let Some(n) = n.filter(|n| n.is_finite()) else { return String::new() };
    if n < 1024. { return format!("{} B", n.round()); }
    let (u, mut v, mut i) = (["KB", "MB", "GB", "TB"], n / 1024., 0);
    while v >= 1024. && i < u.len() - 1 { v /= 1024.; i += 1; }
    format!("{} {}", tenth(v), u[i])
}

/// "12.5%", "91%", "" for nothing known.
pub fn pct(n: Option<f64>) -> String { n.filter(|n| n.is_finite()).map(|n| format!("{}%", tenth(n))).unwrap_or_default() }

/// How many of these run, and how many there are.
pub fn count<'a>(list: impl Iterator<Item = &'a Svc>) -> (usize, usize) { list.fold((0, 0), |(on, all), x| (on + x.running() as usize, all + 1)) }

/// What is known of a service's use of the machine.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Usage { pub cpu: Option<f64>, pub mem: Option<f64>, pub cpu_h: Vec<f32>, pub mem_h: Vec<f32>, pub pid: String, pub ctrs: Option<Vec<Ctr>> }
/// A container its numbers came from: its name and "80% · 477 MB".
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Ctr { pub name: String, pub words: String }

fn num(v: &Value, k: &str) -> Option<f64> { v.get(k).and_then(Value::as_f64) }
fn line(v: &Value, k: &str) -> Vec<f32> { kit::arr(v, k).iter().map(|x| x.as_f64().unwrap_or(0.) as f32).collect() }

/// What /api/stats says of it, over what the list said.
pub fn usage(listed: Option<&Value>, stats: Option<&Value>) -> Usage {
    let (l, x) = (listed.unwrap_or(&Value::Null), stats.unwrap_or(&Value::Null));
    let pid = s(x, "pid");
    let ctrs = [x, l].iter().find_map(|v| v.get("containers").and_then(Value::as_array)).map(|a| a.iter().map(|c| {
        let name = s(c, "name");
        Ctr { name: if name.is_empty() { s(c, "id") } else { name }, words: [pct(num(c, "cpuPct")), bytes(num(c, "memory"))].into_iter().filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" \u{b7} ") }
    }).collect());
    Usage {
        cpu: num(x, "cpuPct").or_else(|| num(l, "cpuPct")), mem: num(x, "memory").or_else(|| num(l, "memory")),
        cpu_h: line(x, "cpuHistory"), mem_h: line(x, "memHistory"), pid: if pid.is_empty() { s(l, "pid") } else { pid }, ctrs,
    }
}

impl Usage {
    /// "2 containers", "No container is up", "pid 42"; "" for nothing known.
    pub fn measured(&self) -> String {
        match &self.ctrs {
            Some(c) if c.is_empty() => "No container is up".into(),
            Some(c) => format!("{} container{}", c.len(), if c.len() == 1 { "" } else { "s" }),
            None if !self.pid.is_empty() => format!("pid {}", self.pid),
            None => String::new(),
        }
    }
}

/// A forward: a port of the server's machine, reached by name.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Fwd { pub host: String, pub url: String, pub port: i64, pub mode: String, pub public: bool, pub project: String, pub description: String, pub watch: bool }

impl Fwd {
    pub fn of(v: &Value) -> Fwd {
        Fwd { host: s(v, "host"), url: s(v, "url"), port: n(v, "port") as i64, mode: s(v, "mode"), public: t(v, "public"), project: s(v, "project"), description: s(v, "description"), watch: t(v, "watch") }
    }
}

pub const MODES: [&str; 4] = ["off", "tunnel", "subdomain", "path"];

/// How a service is reached from outside.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Reach {
    /// "", or one of `MODES`.
    pub mode: &'static str,
    pub url: String,
    /// In the address' place, while there is none.
    pub words: &'static str,
    pub public: bool,
    pub fwd: Option<Fwd>,
}

pub fn reach(x: &Svc, forwards: &[Fwd]) -> Reach {
    if let Some(f) = forwards.iter().find(|f| x.port != 0 && f.port == x.port) {
        return Reach { mode: if f.mode == "path" { "path" } else { "subdomain" }, url: f.url.clone(), words: "", public: f.public, fwd: Some(f.clone()) };
    }
    if !x.tunnel { return Reach { words: if x.port != 0 { "Not reachable from outside" } else { "" }, ..Default::default() }; }
    let (url, words) = match x.tunnel_status.as_str() {
        "active" if !x.tunnel_url.is_empty() => (x.tunnel_url.clone(), ""),
        "connecting" => (String::new(), "The tunnel is starting"),
        "error" => (String::new(), "The tunnel failed. Choose Tunnel again to retry."),
        _ => (String::new(), "The tunnel starts with the service"),
    };
    Reach { mode: "tunnel", url, words, public: true, fwd: None }
}

/// The forwards no service shows (none has their port), in this project or in none.
pub fn loose(forwards: &[Fwd], services: &[Svc], project: &str) -> Vec<Fwd> {
    forwards.iter().filter(|f| !services.iter().any(|x| x.port != 0 && x.port == f.port) && (project.is_empty() || f.project.is_empty() || f.project == project)).cloned().collect()
}

/// A log's line, and whether it is from stderr.
pub fn log_line(l: &str) -> (&str, bool) { l.strip_prefix("[err] ").map_or((l, false), |l| (l, true)) }

/// What the server says of a name of its own on its domain.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Sub { pub ok: bool, pub domain: String, pub why: String }

pub fn subdomain(options: Option<&Value>) -> Sub {
    let null = Value::Null;
    let o = options.unwrap_or(&null);
    let sub = kit::arr(o, "choices").into_iter().find(|c| s(c, "id") == "subdomain").unwrap_or(&null);
    let ok = t(sub, "available");
    let or = |a: String, b: String| if a.is_empty() { b } else { a };
    Sub { ok, domain: or(s(sub, "suggestedDomain"), s(o, "domain")), why: if ok { String::new() } else { or(s(sub, "setup"), "Needs a domain: set TLS_DOMAIN or FORWARD_DOMAIN.".into()) } }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use serde_json::json;

    fn svc(v: Value) -> Svc { Svc::of(&v) }

    #[test]
    fn numbers_as_the_web_writes_them() {
        let b = |n: f64| bytes(Some(n));
        assert_eq!((bytes(None), b(512.), b(2048.), b(251658240.), b(1.55e9)), ("".into(), "512 B".into(), "2 KB".into(), "240 MB".into(), "1.4 GB".into()));
        let p = |n: f64| pct(Some(n));
        assert_eq!((pct(None), p(0.), p(3.14159), p(12.5), p(91.), p(201.4)), ("".into(), "0%".into(), "3.1%".into(), "12.5%".into(), "91%".into(), "201%".into()));
    }

    /// A crash is said, and what was asked is said until it is so.
    #[test]
    fn its_state() {
        let of = |st: &str, b| state_of(&svc(json!({ "status": st })), b);
        assert_eq!([of("running", None), of("crashed", None), of("error", None), of("stopped", None)], [("ok", "Running"), ("bad", "Failed"), ("bad", "Failed"), ("idle", "Stopped")]);
        assert_eq!([of("stopped", Some(Act::Start)), of("running", Some(Act::Restart)), of("running", Some(Act::Stop))], [("warn", "Starting"), ("warn", "Restarting"), ("warn", "Stopping")]);
    }

    #[test]
    fn a_forwards_name() {
        for (from, to) in [("playground:Test App", "test-app"), ("!!!", "app"), ("demo:web_dev", "web-dev"), ("a -- b", "a----b"), ("", "app")] { assert_eq!(host_name(from), to, "{from}"); }
        assert_eq!(svc(json!({ "key": "demo:Web" })).default_name(), "web");
    }

    #[test]
    fn when_it_started() {
        assert_eq!([up_words(5_400), up_words(192_000), up_words(7_380_000), up_words(7_439_999), up_words(-1)], ["5s", "3m 12s", "2h 3m", "2h 3m", "0s"]);
        assert_eq!(uptime(&up_words(7_380_000)), Some((7380, false)), "read back as the server's");
        assert_eq!([uptime("5s"), uptime("3m 12s"), uptime("2h 3m"), uptime(""), uptime("soon")], [Some((5, true)), Some((192, true)), Some((7380, false)), None, None]);
        // Up 5 s at 100 s, told again later: the same start.
        assert_eq!(since(None, "5s", 100_000), Some(95_000));
        assert_eq!(since(Some(95_000), "7s", 102_800), Some(95_000));
        // A minute's words move it nearer to the truth, never away from it.
        assert_eq!(since(Some(0), "2h 3m", 7_380_000 + 59_000), Some(0));
        assert_eq!(since(Some(50_000), "2h 3m", 7_380_000), Some(0));
        // Started again.
        assert_eq!(since(Some(0), "1s", 7_400_000), Some(7_399_000));
    }

    #[test]
    fn how_it_is_reached() {
        let fwds = [Fwd::of(&json!({ "host": "web", "port": 4561, "mode": "path", "url": "/tunnel/web/", "public": true }))];
        let of = |v: Value| { let r = reach(&svc(v), &fwds); (r.mode, r.url, r.words, r.public, r.fwd.map(|f| f.host)) };
        assert_eq!(of(json!({ "tunnelPort": 4561 })), ("path", "/tunnel/web/".into(), "", true, Some("web".into())));
        assert_eq!(of(json!({ "tunnelPort": 3000 })), ("", "".into(), "Not reachable from outside", false, None));
        assert_eq!(of(json!({})), ("", "".into(), "", false, None));
        let tunnel = |st: &str, url: &str| { let r = of(json!({ "tunnelPort": 3000, "tunnelEnabled": true, "tunnelStatus": st, "tunnelUrl": url })); assert_eq!((r.0, r.3), ("tunnel", true)); (r.1, r.2) };
        assert_eq!(tunnel("active", "https://x.example.com"), ("https://x.example.com".into(), ""));
        assert_eq!([tunnel("connecting", "").1, tunnel("error", "").1, tunnel("", "").1], ["The tunnel is starting", "The tunnel failed. Choose Tunnel again to retry.", "The tunnel starts with the service"]);
    }

    #[test]
    fn forwards_no_service_shows() {
        let svcs = [svc(json!({ "tunnelPort": 3000 }))];
        let f: Vec<Fwd> = [json!({ "host": "a", "port": 3000 }), json!({ "host": "b", "port": 4000, "project": "other" }), json!({ "host": "c", "port": 5000 })].iter().map(Fwd::of).collect();
        let hosts = |p: &str| loose(&f, &svcs, p).into_iter().map(|f| f.host).collect::<Vec<_>>();
        assert_eq!((hosts(""), hosts("demo")), (vec!["b".to_string(), "c".into()], vec!["c".to_string()]));
    }

    #[test]
    fn what_was_measured() {
        let u = |l: Value, x: Value| usage(Some(&l), Some(&x));
        assert_eq!(u(json!({ "pid": 42, "cpuPct": 1.5 }), Value::Null).measured(), "pid 42");
        assert_eq!(u(json!({ "pid": 42, "containers": [] }), Value::Null).measured(), "No container is up");
        let two = u(json!({ "containers": [] , "cpuPct": 1 }), json!({ "containers": [{ "name": "a", "cpuPct": 80, "memory": 5e8 }, { "id": "b" }], "cpuPct": 70, "cpuHistory": [1, 2, 3] }));
        assert_eq!((two.measured().as_str(), two.cpu, two.cpu_h.len()), ("2 containers", Some(70.), 3));
        assert_eq!(two.ctrs.unwrap(), [Ctr { name: "a".into(), words: "80% \u{b7} 477 MB".into() }, Ctr { name: "b".into(), words: "".into() }]);
    }

    #[test]
    fn a_name_of_its_own_needs_a_domain() {
        assert_eq!(subdomain(None).why, "Needs a domain: set TLS_DOMAIN or FORWARD_DOMAIN.");
        let no = subdomain(Some(&json!({ "domain": "example.com", "choices": [{ "id": "subdomain", "available": false, "setup": "Ask the owner" }] })));
        assert_eq!((no.ok, no.domain.as_str(), no.why.as_str()), (false, "example.com", "Ask the owner"));
        let yes = subdomain(Some(&json!({ "domain": "example.com", "choices": [{ "id": "subdomain", "available": true, "suggestedDomain": "dev.example.com" }] })));
        assert_eq!((yes.ok, yes.domain.as_str(), yes.why.as_str()), (true, "dev.example.com", ""));
    }

    #[test]
    fn a_line_of_the_log() { assert_eq!((log_line("[err] no"), log_line("up [err] ")), (("no", true), ("up [err] ", false))); }
}
