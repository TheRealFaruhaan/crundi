//! Info's pure rules, in the web's words (`crundi-info.js`): its figures, the
//! tiles of "Now", the rows of "This server", what can be reclaimed, the
//! people and their access, the forwards by what is behind them.

use crate::homepool::sheet::Values;
use crate::services::kit::{arr, n, s, strs, t};
use chrono::{Datelike, Local, NaiveDateTime, TimeZone, Timelike};
use serde_json::Value;
use std::collections::HashMap;

pub fn now_ms() -> f64 { crundi_widgets::elapsed::now_ms() as f64 }
fn num(v: &Value, k: &str) -> Option<f64> { v.get(k).and_then(Value::as_f64).filter(|x| x.is_finite()) }

/// A time field as ms: a number (ms) or an ISO date.
fn ms_of(v: &Value, k: &str) -> f64 {
    match v.get(k) {
        Some(Value::String(t)) => t.parse::<f64>().ok().or_else(|| crundi_core::time::parse_iso(t).map(|x| x * 1000.)).unwrap_or(0.),
        _ => n(v, k),
    }
}

// ─── Words ───

/// "512 B", "1.5 KB", "120 MB".
pub fn bytes(x: Option<f64>) -> String {
    let Some(x) = x else { return String::new() };
    if x < 1024. { return format!("{} B", x.round()); }
    let u = ["KB", "MB", "GB", "TB"];
    let (mut v, mut i) = (x / 1024., 0);
    while v >= 1024. && i < u.len() - 1 { v /= 1024.; i += 1; }
    if v >= 100. { format!("{} {}", v.round(), u[i]) } else { format!("{v:.1} {}", u[i]) }
}

/// "2 d 3 h", "4 h 5 min", "6 min".
pub fn lasts(sec: Option<f64>) -> String {
    let Some(x) = sec else { return String::new() };
    let (d, h, m) = ((x / 86400.).floor(), (x % 86400. / 3600.).floor(), (x % 3600. / 60.).floor());
    if d > 0. { format!("{d} d {h} h") } else if h > 0. { format!("{h} h {m} min") } else { format!("{m} min") }
}

/// Past a limit only: under it a meter and a line are the plain grey.
pub fn tone(pct: f64) -> &'static str { if pct >= 85. { "bad" } else if pct >= 60. { "warn" } else { "" } }
pub fn count(n: f64, one: &str) -> String { format!("{n} {one}{}", if n == 1. { "" } else { "s" }) }

fn system(h: &Value) -> String {
    let p = s(h, "platform");
    let p = match p.as_str() { "linux" => "Linux".into(), "win32" => "Windows".into(), "darwin" => "macOS".into(), _ => p };
    [p, s(h, "release"), s(h, "arch")].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" ")
}

/// How long they still have. Under an hour in minutes, never rounded up to an
/// hour: someone is about to be locked out.
pub fn left(ms: f64, now: f64) -> String {
    let x = ms - now;
    let (d, h) = ((x / 86400000.).floor(), (x / 3600000.).floor());
    if x <= 0. { return "Ended".into(); }
    format!("{} left", if d >= 1. { count(d, "day") } else if h >= 1. { count(h, "hour") } else { count((x / 60000.).round().max(1.), "minute") })
}

/// 2M, 500k, 950.
pub fn tokens(x: f64) -> String {
    if x >= 1e6 { format!("{}M", (x / 1e5).round() / 10.) } else if x >= 1e3 { format!("{}k", (x / 1e3).round()) } else { format!("{x}") }
}

/// "2M", "500k", "1,500,000" as a number.
pub fn parse_tokens(raw: &str) -> Option<f64> {
    let t = raw.trim().to_lowercase().replace(',', "");
    let (x, mul) = if let Some(x) = t.strip_suffix('m') { (x.trim(), 1e6) } else if let Some(x) = t.strip_suffix('k') { (x.trim(), 1e3) } else { (t.as_str(), 1.) };
    if x.is_empty() || !x.chars().all(|c| c.is_ascii_digit() || c == '.') || x.matches('.').count() > 1 || x.starts_with('.') || x.ends_with('.') { return None; }
    x.parse::<f64>().ok().map(|v| (v * mul).round())
}
/// What is wrong with a limit as it is typed (none is no limit).
pub fn limit_why(v: &Values) -> String { if parse_tokens(&v["limit"]).is_some_and(|x| x > 0.) { String::new() } else { "Try something like 2M or 500k".into() } }
pub fn limit_of(v: &Values) -> f64 { parse_tokens(&v["limit"]).unwrap_or(0.) }

// ─── How long access lasts ───

/// The most: 365 days.
const YEAR: f64 = 8760.;
pub fn hours_of(v: &Values) -> f64 { v["amount"].trim().parse::<f64>().unwrap_or(0.) * if v["unit"] == "hours" { 1. } else { 24. } }
pub fn lasts_why(v: &Values) -> String { if hours_of(v) > YEAR { "At most 365 days".into() } else { String::new() } }
/// The day it ends, not only how many days: it follows what is typed.
pub fn until(v: &Values) -> String { until_at(v, now_ms(), &ends) }
fn until_at(v: &Values, now: f64, ends: &dyn Fn(f64) -> String) -> String {
    let h = hours_of(v);
    if (1. ..=YEAR).contains(&h) { format!("Ends {}. You can extend or revoke it at any time.", ends(now + h * 3600000.)) } else { String::new() }
}

const MON: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
fn local(ms: f64) -> Option<NaiveDateTime> { Local.timestamp_millis_opt(ms as i64).single().map(|d| d.naive_local()) }
fn ends_at(t: &NaiveDateTime) -> String { format!("{} {} {}, {:02}:{:02}", DAY[t.weekday().num_days_from_sunday() as usize], t.day(), MON[t.month0() as usize], t.hour(), t.minute()) }
/// "Sat 26 Dec, 10:00".
pub fn ends(ms: f64) -> String { local(ms).map(|t| ends_at(&t)).unwrap_or_default() }

// ─── Now ───

/// One line of a tile's chart: how it is coloured ("", "warn", "bad", "in", "out").
#[derive(Clone, Debug, PartialEq)]
pub struct Trace { pub values: Vec<f32>, pub max: f32, pub look: &'static str }
#[derive(Clone, Debug, PartialEq)]
pub enum Chart { Lines(Vec<Trace>), Meter(f32, &'static str) }
#[derive(Clone, Debug, PartialEq)]
pub struct Tile { pub key: &'static str, pub label: &'static str, pub value: String, pub of: String, pub tip: &'static str, /** Each core, in percent. */ pub cores: Vec<u8>, pub chart: Chart }

fn values(v: &Value, k: &str) -> Vec<f32> { arr(v, k).into_iter().map(|x| x.as_f64().unwrap_or(0.) as f32).collect() }

/// The machine as tiles. What it has no figures for has none (Windows has no
/// load and no traffic): not a 0 that looks measured.
pub fn tiles(sys: &Value, net: &[(f64, f64)]) -> Vec<Tile> {
    let (cpu, mem, disk, h) = (&sys["cpu"], &sys["mem"], &sys["disk"], &sys["history"]);
    let share = |a: Option<f64>, b: Option<f64>| match (a, b) { (Some(a), Some(b)) if b > 0. => a / b * 100., _ => 0. };
    let cores = values(cpu, "cores");
    let line = |k: &str, pct: f64| Chart::Lines(vec![Trace { values: values(h, k), max: 100., look: tone(pct) }]);
    let meter = |pct: f64| { let p = pct.clamp(0., 100.); Chart::Meter((p / 100.) as f32, tone(p)) };
    let tile = |key, label, value, of, chart| Tile { key, label, value, of, tip: "", cores: vec![], chart };
    let full = |v: &Value, k: &str| format!("of {}", bytes(num(v, k)));
    let overall = num(cpu, "overall");
    let mut out = vec![
        Tile { cores: cores.iter().map(|c| c.round().clamp(0., 100.) as u8).collect(), ..tile("cpu", "CPU", overall.map_or("\u{2026}".into(), |x| format!("{}%", x.round())), if cores.is_empty() { String::new() } else { format!("of {}", count(cores.len() as f64, "core")) }, line("cpu", overall.unwrap_or(0.))) },
        tile("mem", "Memory", bytes(num(mem, "used")), full(mem, "total"), line("mem", share(num(mem, "used"), num(mem, "total")))),
        tile("disk", "Disk", bytes(num(disk, "used")), full(disk, "total"), meter(share(num(disk, "used"), num(disk, "total")))),
    ];
    if n(mem, "swapTotal") > 0. { out.push(tile("swap", "Swap", bytes(num(mem, "swapUsed")), full(mem, "swapTotal"), meter(share(num(mem, "swapUsed"), num(mem, "swapTotal"))))); }
    if let Some(l) = sys.get("load").filter(|l| l.is_object()) {
        let per = if cores.is_empty() { n(&sys["host"], "cores").max(1.) } else { cores.len() as f64 };
        out.push(Tile { tip: "Over 1, 5 and 15 minutes", ..tile("load", "Load", format!("{:.2}", n(l, "one")), format!("{:.2} and {:.2}", n(l, "five"), n(l, "fifteen")), meter(n(l, "one") / per * 100.)) });
    }
    if let Some((rx, tx)) = traffic(sys) {
        let top = net.iter().fold(1024f64, |m, x| m.max(x.0).max(x.1)) as f32;
        let trace = |f: fn(&(f64, f64)) -> f64, look| Trace { values: net.iter().map(|x| f(x) as f32).collect(), max: top, look };
        out.push(tile("net", "Traffic", format!("{}/s", bytes(Some(rx))), format!("in, {}/s out", bytes(Some(tx))), Chart::Lines(vec![trace(|x| x.0, "in"), trace(|x| x.1, "out")])));
    }
    out
}
/// What goes in and out, in bytes a second.
pub fn traffic(sys: &Value) -> Option<(f64, f64)> { let x = sys.get("net")?; Some((num(x, "rxPerSec")?, num(x, "txPerSec").unwrap_or(0.))) }

// ─── This server ───

/// The open project and what runs in it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Project { pub alias: String, pub name: String, pub path: String, pub chats: usize, pub services: usize, pub running: usize }

/// One of its rows. `copy`: what its Copy copies.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Fact { pub k: String, pub v: String, pub words: bool, pub link: bool, pub copy: Option<String>, pub tip: &'static str }

pub fn facts(p: Option<&Project>, tunnel: Option<&Value>, sys: Option<&Value>) -> Vec<Fact> {
    let mono = |k: &str, v: String| Fact { k: k.into(), v, ..Default::default() };
    let words = |k: &str, v: String| Fact { words: true, ..mono(k, v) };
    let copied = |k: &str, v: String| Fact { copy: Some(v.clone()), ..mono(k, v) };
    let mut out = vec![];
    if let Some(p) = p {
        out.extend([words("Project", p.name.clone()), mono("Alias", p.alias.clone()), copied("Path", p.path.clone()),
            words("Claude", if p.chats > 0 { count(p.chats as f64, "chat") } else { "Not started".into() }),
            words("Services", if p.services > 0 { format!("{} of {} running", p.running, p.services) } else { "None".into() })]);
    }
    if let Some(v) = tunnel {
        let all: Vec<&Value> = v.get("tunnels").and_then(Value::as_object).map(|m| m.values().collect()).unwrap_or_default();
        out.push(words("Tunnel", if all.iter().any(|x| s(x, "status") == "active") { "Connected" } else if all.is_empty() { "Not set up" } else { "Connecting" }.into()));
        let (url, target) = (s(v, "tunnelUrl"), s(v, "target"));
        if !url.is_empty() { out.push(Fact { link: true, ..copied("Address", url) }); }
        // Set in Cloudflare, not here, and it has to be this port: what a "Bad gateway" is checked against.
        if t(v, "named") && !target.is_empty() {
            out.push(Fact { copy: Some(target.clone()), tip: "In Cloudflare: Zero Trust, Networks, Tunnels, this tunnel, Public Hostname. Use 127.0.0.1, not localhost.", ..mono("Cloudflare service", format!("HTTP \u{2192} {target}")) });
        }
    }
    let Some(sys) = sys else { return out };
    for i in arr(sys, "interfaces") {
        let a: Vec<String> = arr(i, "addresses").into_iter().map(|x| s(x, "address")).collect();
        out.push(Fact { copy: a.first().cloned(), ..mono(&format!("Network {}", s(i, "name")), a.join(" ")) });  // one space: the web's two collapse to one on its page
    }
    let h = &sys["host"];
    if !s(h, "hostname").is_empty() {
        let cores = n(h, "cores");
        out.extend([copied("Host", s(h, "hostname")), words("System", system(h)),
            words("Processor", [if cores > 0. { count(cores, "core") } else { String::new() }, s(h, "cpuModel")].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(", ")),
            words("Crundi", format!("Up {}, {}", lasts(num(sys, "processUptimeSec")), bytes(num(sys, "processRssBytes"))))]);
    }
    out
}
pub fn up(sys: &Value) -> String { format!("Up {}", lasts(num(sys, "uptimeSec"))) }

// ─── Reclaim space ───

/// `under`: what it takes, or why it takes nothing.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Task { pub id: String, pub label: String, pub desc: String, pub root: bool, pub danger: bool, pub size: String, pub names: Vec<String>, pub has: bool, pub under: String }

/// What can go in all ("" when nothing can), and each.
pub fn tasks(list: &[&Value]) -> (String, Vec<Task>) {
    let total: f64 = list.iter().filter(|x| t(x, "available")).map(|x| n(x, "bytes")).sum();
    let rows = list.iter().map(|x| {
        let (names, there) = (strs(x, "details"), t(x, "available"));
        // Removing containers can free almost nothing and still be worth doing, so names count as much as bytes.
        let has = there && (n(x, "bytes") > 0. || !names.is_empty());
        let under = if !names.is_empty() { format!("Will remove: {}", names.join(", ")) } else if has { String::new() } else if there { "Nothing to remove".into() } else { Some(s(x, "reason")).filter(|r| !r.is_empty()).unwrap_or("It cannot run here".into()) };
        Task { id: s(x, "id"), label: s(x, "label"), desc: s(x, "description"), root: t(x, "elevated"), danger: t(x, "danger"), size: if there { bytes(Some(n(x, "bytes"))) } else { String::new() }, names, has, under }
    }).collect();
    (if total > 0. { format!("{} can go", bytes(Some(total))) } else { String::new() }, rows)
}
impl Task {
    pub fn verb(&self) -> &'static str { if self.danger { "Remove" } else { "Clear" } }
    pub fn ask(&self) -> String { let mut c = self.label.chars(); format!("{} {}?", self.verb(), c.next().map(|x| x.to_lowercase().collect::<String>() + c.as_str()).unwrap_or_default()) }
}

// ─── Collaborators ───

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Grant { pub id: String, pub project: String, pub branch: String, pub left: String, /** Revoked, or its time is over. */ pub off: bool, pub revoked: bool }
/// Someone, with what they may see. `id`: a grant of theirs, by which the
/// server knows them.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Person { pub id: String, pub name: String, pub sub: String, pub used: f64, pub limit: f64, pub sites: Vec<String>, pub grants: Vec<Grant>, pub ends: f64 }
impl Person {
    pub fn full(&self) -> bool { self.limit > 0. && self.used >= self.limit }
    pub fn share(&self) -> Option<f32> { (self.limit > 0.).then(|| (self.used / self.limit).min(1.) as f32) }
}

/// One of each person (by Telegram name, else by name), their grants under.
pub fn people(list: &[&Value], now: f64) -> Vec<Person> {
    let mut by: Vec<(String, Vec<&Value>)> = vec![];
    for x in list {
        let tg = s(x, "telegram");
        let k = if tg.is_empty() { format!("pc:{}", s(x, "name").to_lowercase()) } else { format!("tg:{tg}") };
        match by.iter_mut().find(|b| b.0 == k) { Some(b) => b.1.push(x), None => by.push((k, vec![x])) }
    }
    by.into_iter().map(|(_, rows)| {
        let (first, tg) = (rows[0], s(rows[0], "telegram"));
        let used: f64 = rows.iter().map(|r| n(r, "tokensUsed")).sum();
        let limit = rows.iter().map(|r| n(r, "tokenLimit")).fold(0., f64::max);
        let mut sites: Vec<String> = rows.iter().flat_map(|r| strs(r, "allowedDomains")).collect();
        sites.sort();
        sites.dedup();
        let of = if limit > 0. { format!(" of {}", tokens(limit)) } else { String::new() };
        let sub = format!("{} \u{b7} {}{of} tokens{}", if tg.is_empty() { "Passcode only".into() } else { format!("@{tg}") }, tokens(used), if limit > 0. && used >= limit { ", limit reached" } else { "" });
        let grants = rows.iter().map(|r| { let revoked = t(r, "revoked"); Grant { id: s(r, "id"), project: s(r, "project"), branch: s(r, "branch"), left: if revoked { "Revoked".into() } else { left(ms_of(r, "expiresAt"), now) }, off: revoked || t(r, "expired"), revoked } }).collect();
        Person { id: s(first, "id"), name: s(first, "name"), sub, used, limit, sites, grants, ends: ms_of(first, "expiresAt") }
    }).collect()
}

/// What stands in the way of inviting ("" for nothing), and whether the server can put it right.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Sandbox { pub ok: bool, pub words: String, pub fix: bool }
pub fn sandbox(v: Option<&Value>) -> Sandbox {
    let (ok, fix, problems, linux) = match v.filter(|v| v.is_object()) {
        Some(v) => (t(v, "ok"), t(v, "canAutoFix"), strs(v, "problems"), v.get("supported") != Some(&Value::Bool(false))),
        None => (false, false, vec!["The sandbox could not be checked".into()], true),
    };
    if ok { return Sandbox { ok, ..Default::default() }; }
    let how = if fix { "" } else if linux { " On the server run: sudo apt-get install -y bubblewrap socat" } else { " Collaborators need Crundi on Linux." };
    Sandbox { ok, fix, words: format!("The sandbox is not set up, so nobody can be invited and collaborators\u{2019} chats do not start. {}{}{how}", problems.join(". "), if problems.is_empty() { "" } else { "." }) }
}

/// What pressing Merge says, from the server's preview.
#[derive(Clone, Debug, PartialEq)]
pub enum Merge { Nothing(String), Ask(String, String), Conflicts(String, String) }
pub fn merge_words(name: &str, project: &str, p: &Value) -> Merge {
    let (commits, target) = (n(p, "commits"), s(p, "target"));
    if t(p, "clean") && commits == 0. { return Merge::Nothing(format!("{name} has no new commits to merge")); }
    let branch = Some(s(p, "branch")).filter(|b| !b.is_empty()).unwrap_or("their branch".into());
    let title = format!("Merge {name} into {target}?");
    let what = format!("{} from {branch} in {project}.", count(commits, "commit"));
    if t(p, "clean") { return Merge::Ask(title, what); }
    let files = strs(p, "conflicts");
    let more = files.len().saturating_sub(CONFLICTS);
    let mut list = files.into_iter().take(CONFLICTS).collect::<Vec<_>>().join("\n");
    if more > 0 { list += &format!("\nand {more} more"); }
    let gap = if list.is_empty() { "" } else { "\n\nThese files will conflict:\n" };
    Merge::Conflicts(title, format!("{what}{gap}{list}\n\nIt cannot be merged yet. Ask them to rebase onto {target} and settle these first."))
}
/// Conflicting files named in the question; the rest are counted.
const CONFLICTS: usize = 12;

/// All of an invitation, to send.
pub fn invite_block(url: &str, name: &str, pass: &str, projects: &str, ends: &str) -> String {
    let mut b = vec![format!("Crundi access for {name}"), String::new(), format!("Sign in: {url}"), format!("Name: {name}"), format!("Passcode: {pass}")];
    if !projects.is_empty() { b.push(format!("Projects: {projects}")); }
    if !ends.is_empty() { b.push(format!("Access ends: {ends}")); }
    b.extend([String::new(), "Open the link, choose \"I was invited to a project\", and use the name and passcode above.".into()]);
    b.join("\n")
}

/// What setting up Git would commit, and the files in it that look private (with why).
pub fn git_words(p: &Value) -> (String, Vec<String>) {
    let of = |x: &Value| format!("{} ({})", s(x, "path"), s(x, "why"));
    let risky: Vec<String> = arr(p, "risky").into_iter().map(of).collect();
    let (out, ign) = (arr(p, "excluded").into_iter().map(of).collect::<Vec<_>>(), strs(p, "ignoring"));
    let mut w = vec![format!("A collaborator works on a branch of their own, so the project needs Git. The first commit has what is in the folder now: {}, {}.", if t(p, "truncated") { "over 20,000 files".into() } else { count(n(p, "files"), "file") }, bytes(Some(n(p, "bytes"))))];
    if !out.is_empty() { w.push(format!("Kept out of Git: {}.", out.join(", "))); }
    if !ign.is_empty() { w.push(format!("Folders left out: {}.", ign.join(", "))); }
    w.push(if t(p, "wouldWriteIgnore") { "A .gitignore is written first, so dependencies, build output and secrets stay out." } else { "It has a .gitignore, so Git decides what goes in." }.into());
    if !risky.is_empty() { w.push("These look private and would be committed. Move or delete them first if you do not want that:".into()); }
    (w.join(" "), risky)
}

// ─── Forwards ───

/// A forward, and the container behind it: its name, and what is wrong with it ("" for nothing).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Forward { pub host: String, pub url: String, pub port: u16, pub path: bool, pub public: bool, pub project: String, pub about: String, pub watch: bool, pub ctr: Option<(String, &'static str)>, pub dot: &'static str }
impl Forward {
    /// Its address as it is read.
    pub fn shown(&self) -> &str { self.url.strip_prefix("https://").or_else(|| self.url.strip_prefix("http://")).unwrap_or(&self.url) }
    pub fn sub(&self, project: &str) -> String {
        [format!("port {}", self.port), if self.path { "path" } else { "subdomain" }.into(), project.into(), self.about.clone()].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" \u{b7} ")
    }
}
/// Those of one kind, by what is behind them. No title: one plain list.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Group { pub title: &'static str, pub help: &'static str, pub rows: Vec<Forward> }

/// The kinds, in their order: the state, its title, what it means, its dot (`crundi-forward-form.js`).
const GROUPS: [(&str, &str, &str, &str); 4] = [
    ("orphaned", "Nothing behind it", "No container publishes this port and nothing answers on it. Left over from something that is gone, most likely.", "warn"),
    ("stopped", "Container stopped", "The container that publishes this port is not running.", "bad"),
    ("container", "Running container", "", "ok"),
    ("other", "Another program", "Something on this machine answers on the port, but not a container.", "idle"),
];

/// Grouped by what Docker says is behind each, when Docker answers; without it one plain list.
pub fn forwards(list: &[&Value], docker: Option<&Value>) -> Vec<Group> {
    let behind: HashMap<String, &Value> = docker.map(|d| arr(d, "forwards").into_iter().map(|x| (s(x, "host"), x)).collect()).unwrap_or_default();
    let mut lists: Vec<Vec<Forward>> = vec![vec![]; GROUPS.len() + 1];
    for f in list {
        let b = behind.get(&s(f, "host"));
        let at = b.and_then(|b| GROUPS.iter().position(|g| s(b, "state") == g.0)).unwrap_or(GROUPS.len());
        let ctr = b.and_then(|b| b.get("container")).filter(|c| c.is_object());
        let sick = ctr.is_some_and(|c| s(c, "health") == "unhealthy");
        lists[at].push(Forward {
            host: s(f, "host"), url: s(f, "url"), port: n(f, "port") as u16, path: s(f, "mode") == "path", public: t(f, "public"), project: s(f, "project"), about: s(f, "description"), watch: t(f, "watch"),
            ctr: ctr.map(|c| (s(c, "name"), if sick { "unhealthy" } else if t(c, "running") { "" } else { "stopped" })),
            dot: if sick { "warn" } else { GROUPS.get(at).map_or("idle", |g| g.3) },
        });
    }
    let alone = lists[..GROUPS.len()].iter().all(Vec::is_empty);
    lists.into_iter().enumerate().filter(|(_, r)| !r.is_empty()).map(|(i, rows)| {
        let g = GROUPS.get(i);
        Group { title: g.map_or(if alone { "" } else { "Forwards" }, |g| g.1), help: g.map_or("", |g| g.2), rows }
    }).collect()
}

// ─── The log ───

/// "HH:MM:SS  text", and its level.
pub fn log_line(l: &Value) -> (String, String) {
    let at = local(ms_of(l, "time")).map(|t| format!("{:02}:{:02}:{:02}", t.hour(), t.minute(), t.second())).unwrap_or_default();
    (format!("{at}  {}", s(l, "text")), s(l, "level"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn typed(amount: &str, unit: &str, limit: &str) -> Values { [("amount", amount), ("unit", unit), ("limit", limit)].into_iter().map(|(k, v)| (k, v.to_string())).collect() }

    #[::core::prelude::v1::test]
    fn figures_in_words() {
        assert_eq!([Some(512.), Some(1536.), Some(120. * 1048576.), None].map(bytes), ["512 B", "1.5 KB", "120 MB", ""]);
        assert_eq!([2. * 86400. + 3. * 3600., 3700., 59.].map(|x| lasts(Some(x))), ["2 d 3 h", "1 h 1 min", "0 min"]);
        assert_eq!([2_000_000., 2_840_000., 500_000., 950.].map(tokens), ["2M", "2.8M", "500k", "950"]);
        assert_eq!(["2M", "1,500", "500k", "x", "1.2.3", ""].map(parse_tokens), [Some(2e6), Some(1500.), Some(5e5), None, None, None]);
        assert_eq!([10., 60., 85.].map(tone), ["", "warn", "bad"]);
        assert_eq!((limit_why(&typed("", "", "0")), limit_why(&typed("", "", "2M"))), ("Try something like 2M or 500k".into(), String::new()));
    }

    #[::core::prelude::v1::test]
    fn how_long_and_until_when() {
        let now = 1_000_000_000.;
        assert_eq!([-1., 2.5 * 86400000., 1.5 * 3600000., 1000., 3599000.].map(|x| left(now + x, now)), ["Ended", "2 days left", "1 hour left", "1 minute left", "60 minutes left"]);
        let ends = |ms: f64| format!("{ms}");
        assert_eq!(until_at(&typed("4", "hours", ""), 0., &ends), "Ends 14400000. You can extend or revoke it at any time.");
        assert_eq!(until_at(&typed("7", "days", ""), 0., &ends), "Ends 604800000. You can extend or revoke it at any time.");
        assert_eq!((until_at(&typed("0", "days", ""), 0., &ends), until_at(&typed("400", "days", ""), 0., &ends)), (String::new(), String::new()));
        assert_eq!((lasts_why(&typed("366", "days", "")), lasts_why(&typed("8760", "hours", ""))), ("At most 365 days".into(), String::new()));
        assert_eq!(ends_at(&NaiveDateTime::parse_from_str("2026-12-26 09:05", "%Y-%m-%d %H:%M").unwrap()), "Sat 26 Dec, 09:05");
    }

    #[::core::prelude::v1::test]
    fn the_machine_as_tiles() {
        let sys = json!({ "cpu": { "overall": 33.6, "cores": [3, 97.4] }, "history": { "cpu": [1, 2], "mem": [50, 90] }, "mem": { "used": 1900, "total": 2048, "swapTotal": 0 }, "disk": { "used": 1, "total": 4 },
            "load": { "one": 1.2, "five": 1, "fifteen": 0.5 }, "net": { "rxPerSec": 2048, "txPerSec": 10 } });
        let all = tiles(&sys, &[(1., 1.), (4096., 2.)]);
        assert_eq!(all.iter().map(|t| t.key).collect::<Vec<_>>(), ["cpu", "mem", "disk", "load", "net"], "no swap: no tile");
        assert_eq!((all[0].value.as_str(), all[0].of.as_str(), all[0].cores.as_slice()), ("34%", "of 2 cores", &[3u8, 97][..]));
        assert_eq!(all[1].chart, Chart::Lines(vec![Trace { values: vec![50., 90.], max: 100., look: "bad" }]));
        assert_eq!(all[2].chart, Chart::Meter(0.25, ""));
        assert_eq!((all[3].of.as_str(), &all[3].chart), ("1.00 and 0.50", &Chart::Meter(0.6, "warn")));
        assert_eq!((all[4].value.as_str(), all[4].of.as_str()), ("2.0 KB/s", "in, 10 B/s out"));
        let Chart::Lines(l) = &all[4].chart else { panic!("two lines") };
        assert_eq!((l[0].max, l[0].look, l[1].look), (4096., "in", "out"));
        let bare = tiles(&json!({ "cpu": { "overall": null }, "net": { "rxPerSec": null } }), &[]);
        assert_eq!((bare.len(), bare[0].value.as_str()), (3, "\u{2026}"), "no load and no traffic: no tile, not a 0");
    }

    #[::core::prelude::v1::test]
    fn this_server_in_rows() {
        let p = Project { alias: "demo".into(), name: "Demo".into(), path: "/srv/demo".into(), chats: 1, services: 4, running: 2 };
        let sys = json!({ "interfaces": [{ "name": "eth0", "addresses": [{ "address": "192.0.2.4" }, { "address": "2001:db8::4" }] }], "host": { "hostname": "box", "platform": "linux", "release": "6.8", "arch": "x64", "cores": 4, "cpuModel": "X" }, "processUptimeSec": 3700, "processRssBytes": 1048576 });
        let tunnel = json!({ "tunnelUrl": "https://box.example.com", "named": true, "target": "127.0.0.1:8080", "tunnels": { "a": { "status": "active" } } });
        let all = facts(Some(&p), Some(&tunnel), Some(&sys));
        let of = |k: &str| all.iter().find(|f| f.k == k).map(|f| (f.v.as_str(), f.copy.as_deref())).unwrap_or_default();
        assert_eq!((of("Claude"), of("Services"), of("Path")), (("1 chat", None), ("2 of 4 running", None), ("/srv/demo", Some("/srv/demo"))));
        assert_eq!((of("Tunnel").0, of("Address").1, of("Cloudflare service")), ("Connected", Some("https://box.example.com"), ("HTTP \u{2192} 127.0.0.1:8080", Some("127.0.0.1:8080"))));
        assert_eq!((of("Network eth0"), of("System").0, of("Processor").0, of("Crundi").0), (("192.0.2.4 2001:db8::4", Some("192.0.2.4")), "Linux 6.8 x64", "4 cores, X", "Up 1 h 1 min, 1.0 MB"));
        let none = facts(None, Some(&json!({})), None);
        assert_eq!((none.len(), none[0].v.as_str()), (1, "Not set up"));
    }

    #[::core::prelude::v1::test]
    fn what_can_go() {
        let l = [json!({ "id": "a", "label": "Cache", "available": true, "bytes": 2048, "description": "d" }), json!({ "id": "b", "label": "Containers", "available": true, "bytes": 0, "danger": true, "details": ["x", "y"] }),
            json!({ "id": "c", "label": "Gone", "available": false, "bytes": 9999, "reason": "No Docker here" }), json!({ "id": "e", "label": "E", "available": true })];
        let (total, rows) = tasks(&l.iter().collect::<Vec<_>>());
        assert_eq!(total, "2.0 KB can go");
        assert_eq!(rows.iter().map(|r| (r.has, r.under.as_str())).collect::<Vec<_>>(), [(true, ""), (true, "Will remove: x, y"), (false, "No Docker here"), (false, "Nothing to remove")]);
        assert_eq!((rows[0].ask(), rows[1].ask()), ("Clear cache?".into(), "Remove containers?".into()));
        assert_eq!(tasks(&[]).0, "");
    }

    #[::core::prelude::v1::test]
    fn people_with_their_grants() {
        let now = 1_000_000_000.;
        let l = [json!({ "id": "1", "name": "Sam", "project": "a", "expiresAt": now + 86400000. * 3., "tokensUsed": 600000, "tokenLimit": 500000, "allowedDomains": ["b.example", "a.example"] }),
            json!({ "id": "2", "name": "sam", "project": "b", "revoked": true, "allowedDomains": ["a.example"] }), json!({ "id": "3", "name": "Ann", "telegram": "ann", "project": "a" })];
        let p = people(&l.iter().collect::<Vec<_>>(), now);
        assert_eq!(p.iter().map(|p| p.sub.as_str()).collect::<Vec<_>>(), ["Passcode only \u{b7} 600k of 500k tokens, limit reached", "@ann \u{b7} 0 tokens"]);
        assert!(p[0].full() && p[0].share() == Some(1.) && p[1].share().is_none());
        assert_eq!(p[0].sites, ["a.example", "b.example"]);
        assert_eq!(p[0].grants.iter().map(|g| (g.left.as_str(), g.off)).collect::<Vec<_>>(), [("3 days left", false), ("Revoked", true)]);
    }

    #[::core::prelude::v1::test]
    fn the_sandbox_in_the_way() {
        assert_eq!(sandbox(Some(&json!({ "ok": true }))), Sandbox { ok: true, ..Default::default() });
        let w = |v: Value| sandbox(Some(&v)).words;
        assert!(w(json!({ "ok": false, "problems": ["a", "b"] })).ends_with("do not start. a. b. On the server run: sudo apt-get install -y bubblewrap socat"));
        assert!(w(json!({ "ok": false, "supported": false })).ends_with("Collaborators need Crundi on Linux."));
        assert!(w(json!({ "ok": false, "canAutoFix": true, "problems": ["a"] })).ends_with("do not start. a."));
        assert!(!sandbox(None).ok);
    }

    #[::core::prelude::v1::test]
    fn merging() {
        let p = |clean: bool, commits: i64, files: usize| json!({ "clean": clean, "commits": commits, "target": "main", "branch": "b", "conflicts": (0..files).map(|i| format!("f{i}")).collect::<Vec<_>>() });
        assert_eq!(merge_words("Ali", "demo", &p(true, 0, 0)), Merge::Nothing("Ali has no new commits to merge".into()));
        assert_eq!(merge_words("Ali", "demo", &p(true, 1, 0)), Merge::Ask("Merge Ali into main?".into(), "1 commit from b in demo.".into()));
        let Merge::Conflicts(_, message) = merge_words("Ali", "demo", &p(false, 2, 14)) else { panic!("it conflicts") };
        assert!(message.contains("\nf11\nand 2 more") && !message.contains("f12"), "{message}");
    }

    #[::core::prelude::v1::test]
    fn an_invitation_and_git() {
        let (w, risky) = git_words(&json!({ "files": 12, "bytes": 1048576, "excluded": [{ "path": ".env", "why": "secrets" }], "wouldWriteIgnore": true }));
        assert!(w.contains("12 files, 1.0 MB. Kept out of Git: .env (secrets). A .gitignore is written first") && risky.is_empty(), "{w}");
        let (w, risky) = git_words(&json!({ "files": 1, "risky": [{ "path": "id_rsa", "why": "a key" }], "truncated": true }));
        assert!(w.contains("over 20,000 files") && w.ends_with("do not want that:") && risky == ["id_rsa (a key)"], "{w}");
        let b = invite_block("https://x", "Sam", "p1", "A, B", "");
        assert!(b.contains("\nPasscode: p1\nProjects: A, B\n\nOpen the link") && !b.contains("Access ends"), "{b}");
    }

    #[::core::prelude::v1::test]
    fn forwards_by_what_is_behind_them() {
        let l: Vec<Value> = ["a", "b", "c", "d", "e"].iter().map(|h| json!({ "host": h, "url": format!("https://{h}.example.com"), "port": 3000, "mode": "path", "project": "p", "description": "About" })).collect();
        let l: Vec<&Value> = l.iter().collect();
        let docker = json!({ "forwards": [{ "host": "a", "state": "other" }, { "host": "b", "state": "container", "container": { "name": "b-1", "running": true, "health": "unhealthy" } }, { "host": "c", "state": "orphaned" }, { "host": "d", "state": "stopped", "container": { "name": "d-1", "running": false } }] });
        let g = forwards(&l, Some(&docker));
        assert_eq!(g.iter().map(|g| (g.title, g.rows[0].host.as_str(), g.rows[0].dot)).collect::<Vec<_>>(), [("Nothing behind it", "c", "warn"), ("Container stopped", "d", "bad"), ("Running container", "b", "warn"), ("Another program", "a", "idle"), ("Forwards", "e", "idle")]);
        assert_eq!((g[1].rows[0].ctr.clone(), g[2].rows[0].ctr.clone()), (Some(("d-1".into(), "stopped")), Some(("b-1".into(), "unhealthy"))));
        assert_eq!((g[3].rows[0].shown(), g[3].rows[0].sub("Pier")), ("a.example.com", "port 3000 \u{b7} path \u{b7} Pier \u{b7} About".into()));
        let plain = forwards(&l, None);
        assert_eq!((plain.len(), plain[0].title, plain[0].rows.len()), (1, "", 5), "without Docker one plain list, with no head");
    }
}
