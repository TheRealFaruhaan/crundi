//! A container's Overview: State and Runs side by side where there is room,
//! then its ports with their forwards, networks, mounts, environment, labels.

use super::{detail, fmt, kit::{arr, n, s as ss, t}, rows::{self, Chip}, store::{self, Held}, system::{help, section, two}};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::Value;

/// A name, its value, whether it is words (not mono), whether it is copied.
#[derive(Clone, PartialEq, Debug)]
pub struct Fact { pub k: String, pub v: String, pub words: bool, pub copy: bool }
fn mono(k: &str, v: String) -> Fact { Fact { k: k.into(), v, words: false, copy: false } }
fn words(k: &str, v: String) -> Fact { Fact { words: true, ..mono(k, v) } }
fn copied(k: &str, v: String) -> Fact { Fact { copy: true, ..mono(k, v) } }

pub fn state(o: &Value) -> Vec<Fact> {
    let (state, health, policy) = (ss(o, "state"), ss(o, "health"), ss(o, "restartPolicy"));
    let live = state == "running" || state == "paused";
    let when = |k: &str| fmt::when(&o[k]);
    [
        words("Status", if health.is_empty() { state.clone() } else { format!("{state} ({health})") }),
        words("Started", if live { when("startedAt") } else { String::new() }),
        words("Finished", if live { String::new() } else { when("finishedAt") }),
        mono("Exit code", if state == "exited" { format!("{}{}", n(o, "exitCode") as i64, if t(o, "oomKilled") { " (out of memory)" } else { "" }) } else { String::new() }),
        words("Error", ss(o, "error")),
        mono("Restarts", (n(o, "restartCount") as i64).to_string()),
        mono("Restart policy", if policy.is_empty() { "no".into() } else { policy }),
        words("Created", when("created")),
    ].into_iter().filter(|f| !f.v.is_empty()).collect()
}

pub fn runs(o: &Value) -> Vec<Fact> {
    let (project, service) = (ss(o, "project"), ss(o, "service"));
    [
        copied("Image", ss(o, "image")),
        mono("Image id", ss(o, "imageId").replace("sha256:", "").chars().take(12).collect()),
        mono("Entrypoint", ss(o, "entrypoint")),
        copied("Command", ss(o, "cmd")),
        mono("Working dir", ss(o, "workingDir")),
        mono("User", ss(o, "user")),
        mono("Hostname", ss(o, "hostname")),
        mono("Compose", if service.is_empty() || project.is_empty() { project } else { format!("{project} / {service}") }),
        copied("Id", ss(o, "id")),
    ].into_iter().filter(|f| !f.v.is_empty()).collect()
}

pub fn networks(o: &Value) -> Vec<Fact> {
    arr(o, "networks").into_iter().map(|n| {
        let (ip, gw) = (ss(n, "ip"), ss(n, "gateway"));
        mono(&ss(n, "name"), format!("{}{}", if ip.is_empty() { "no address".into() } else { ip }, if gw.is_empty() { String::new() } else { format!("  via {gw}") }))
    }).collect()
}
pub fn mounts(o: &Value) -> Vec<Fact> {
    arr(o, "mounts").into_iter().map(|m| {
        let name = ss(m, "name");
        let what = match ss(m, "type").as_str() { "volume" if name.chars().count() > 40 => format!("volume {}…", name.chars().take(12).collect::<String>()), "volume" => format!("volume {name}"), _ => ss(m, "source") };
        mono(&ss(m, "destination"), format!("{what}{}", if t(m, "rw") { "" } else { "  (read-only)" }))
    }).collect()
}
/// What looks like a secret is "hidden", in words.
pub fn env(o: &Value) -> Vec<Fact> { arr(o, "env").into_iter().map(|e| if t(e, "hidden") { words(&ss(e, "key"), "hidden".into()) } else { mono(&ss(e, "key"), ss(e, "value")) }).collect() }
pub fn labels(o: &Value) -> Vec<Fact> {
    let mut l: Vec<Fact> = o["labels"].as_object().map(|m| m.iter().map(|(k, v)| mono(k, v.as_str().unwrap_or("").into())).collect()).unwrap_or_default();
    l.sort_by(|a, b| a.k.cmp(&b.k));
    l
}

/// A port, where it is published (0: it is not), and its forwards.
pub struct Port { pub name: String, pub at: String, pub public: u16, pub fwds: Vec<Chip> }
impl Port { pub fn button(&self) -> &'static str { match (self.public, self.fwds.is_empty()) { (0, _) => "", (_, true) => "Add forward", _ => "Another" } } }
pub fn ports(o: &Value, forwards: &Held) -> Vec<Port> {
    arr(o, "ports").into_iter().map(|p| {
        let (public, ip) = (n(p, "public") as u16, ss(p, "ip"));
        Port {
            name: format!("{}/{}", ss(p, "private"), ss(p, "type")), public,
            at: if public == 0 { "Not published".into() } else { format!("{}:{public}", if ip.is_empty() { "0.0.0.0".into() } else { ip }) },
            fwds: if public == 0 { vec![] } else { store::on_port(forwards, &public.to_string()).map(Chip::forward).collect() },
        }
    }).collect()
}

fn kv(key: &'static str, facts: Vec<Fact>, none: &'static str) -> w::ListCard {
    if facts.is_empty() { return w::list_card().block(div().px(T::S_3).py(T::S_2).text_size(T::TX_DESC).line_height(relative(1.5)).text_color(T::t3()).child(none)); }
    w::list_card().block(w::kv(key, facts.into_iter().map(|f| { let r = w::kv_row(f.k, f.v); let r = if f.words { r.words() } else { r }; if f.copy { r.copy() } else { r } })))
}

/// `c`: the container's name, service and project, for a new forward.
pub fn sections(o: &Value, ports: Vec<Port>, c: (String, String, String), labels_open: bool, wide: bool) -> Vec<Div> {
    let env = env(o);
    let hides = env.iter().any(|f| f.words);
    let labels = labels(o);
    let ports = if ports.is_empty() { kv("docker-ports", vec![], "No ports.") } else {
        ports.into_iter().enumerate().fold(w::list_card(), |card, (i, p)| {
            let (words, port, c) = (p.button(), p.public, c.clone());
            let ctl = div().flex().flex_wrap().items_center().justify_end().gap(T::S_1).min_w_0().children(p.fwds.into_iter().enumerate().map(|(j, f)| rows::chip(j, f, None)))
                .child(w::small_button(("docker-port-add", i), words, Some(IconName::Plus), w::Kind::Default).on_click(move |_, window, cx| detail::add_forward(port, c.clone(), window, cx)));
            let r = w::set_row(("docker-port", i), p.name).desc(p.at);
            card.row(if port == 0 { r } else { r.control(ctl) })
        })
    };
    let mut out = vec![
        two(wide, section("docker-o-state", "State", kv("docker-state", state(o), "")), section("docker-o-runs", "Runs", kv("docker-runs", runs(o), ""))),
        section("docker-o-ports", "Ports", ports),
        section("docker-o-nets", "Networks", kv("docker-nets", networks(o), "Not on any network.")),
        section("docker-o-mounts", "Mounts", kv("docker-mounts", mounts(o), "No mounts.")),
        section("docker-o-env", "Environment", kv("docker-env", env, "None.")).when(hides, |d| d.child(help("Values that look like secrets are hidden here. Inspect shows everything.").mt(T::S_2))),
    ];
    if !labels.is_empty() {
        out.push(div().flex().flex_col().min_w_0().child(w::sect("docker-o-labels", "Labels").n(labels.len()).folds(labels_open, |_, cx| detail::toggle_labels(cx))).when(labels_open, |d| d.child(kv("docker-labels", labels, ""))));
    }
    out
}
