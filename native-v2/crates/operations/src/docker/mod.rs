//! The Docker tab (`crundi-docker.js`, docker.css; Android: `Docker.kt`,
//! `DockerContainer.kt`): what runs on this machine, its Compose stacks,
//! images, volumes, networks and Crundi's forwards, the engine with its disk
//! use, a container's page, and the output of a pull or a compose command.
//!
//! `store` holds and asks: a store for each view, which tells its page alone,
//! and nobody of an answer that says the same. `fmt` has the pure rules.
//! `pages` draws the views, `containers`, `stacks`, `things` and `forwards`
//! their rows and what is done with them, `system` the engine and the
//! clean-ups; `detail` a container's page (`overview`, `logs`, `stats`,
//! `shell`), `jobs` the drawer. `kept` is what this PC remembers.

mod bar;
mod containers;
mod detail;
mod fmt;
mod forwards;
mod jobs;
mod kept;
mod logs;
mod overview;
mod pages;
mod remove;
mod rows;
mod seg;
mod shell;
mod sizes;
mod stacks;
mod stats;
mod store;
mod system;
#[cfg(test)]
mod tests;
mod things;

use crate::{compat::AreaEvent, services::kit::{self, arr, s as ss}};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use store::{Docker, Gate, V};

/// The tab as it stands: the bar over a view, or a container's page over
/// both, and the drawer of a job at the foot.
struct Screen { hub: Entity<Docker>, bar: Entity<bar::Bar>, search: Entity<w::BarSearch>, pages: [Entity<pages::Page>; 7], drawer: Entity<jobs::Drawer>, _subs: [Subscription; 2] }

impl Screen {
    fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let hub = store::ent(cx);
        shell::make(&hub, window, cx);
        let bar = cx.new(|cx| bar::Bar::new(hub.clone(), window, cx));
        let search = bar.read(cx).search.clone();
        Screen {
            pages: V::ALL.map(|v| cx.new(|cx| pages::Page::new(hub.clone(), v, window, cx))),
            drawer: cx.new(|cx| jobs::Drawer::new(hub.clone(), window, cx)),
            _subs: [cx.observe(&hub, |_, _, cx| cx.notify()), cx.observe(&search, |_, _, cx| cx.notify())],
            hub, bar, search,
        }
    }

    /// What stands in the tab's place while Docker is not to be had.
    fn gate(g: Gate) -> Option<AnyElement> {
        let again = || w::act(|_, cx| store::ask_status(true, cx));
        Some(match g {
            Gate::Open => return None,
            Gate::Asking => w::loading("Asking Docker").into_any_element(),
            Gate::Missing => w::empty_state("This server does not support the Docker tab").icon(Ico::Docker).body("Update the server to use it.").into_any_element(),
            Gate::Failed(why) => return Some(div().p(T::S_4).child(w::failed("docker-gate", if why.is_empty() { "Could not ask the server about Docker".into() } else { why }, Some(again()))).into_any_element()),
            Gate::Absent => w::empty_state("Docker is not installed").icon(Ico::Docker).body("Install Docker Engine on this machine and this tab will manage it.").into_any_element(),
            Gate::Unreachable(why) => w::empty_state("Docker is installed, but Crundi cannot reach it").icon(Ico::Docker).body(why)
                .action(w::button("docker-again", "Try again").icon(IconName::RefreshCw).on_click(|_, _, cx| store::ask_status(true, cx))).into_any_element(),
        })
    }
}

impl Render for Screen {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("docker");
        let s = self.hub.read(cx);
        let full = || StyleRefinement::default().size_full();
        // (The web's stands at the tab's top.)
        let gate = |e: AnyElement| div().flex().flex_col().flex_1().min_w_0().min_h_0().pt(T::S_4).child(e);
        let place = |e: AnyElement| div().flex().flex_col().flex_1().min_w_0().min_h_0().justify_center().child(e);
        let root = div().relative().flex().flex_col().size_full().bg(T::bg0())
            // How wide it stands, told once it is laid out.
            .child(canvas(|b, _, cx| { let px = b.size.width; cx.defer(move |cx| store::set_width(px, cx)); }, |_, _, _, _| {}).absolute().size_full());
        let root = if let Some(e) = Self::gate(s.gate()) {
            root.child(gate(e))
        } else if let Some(p) = &s.page {
            root.child(place(p.clone().cached(full()).into_any_element()))
        } else {
            let two = s.view != V::System && bar::narrow(s.step) && self.search.read(cx).is_open();
            root.child(AnyView::from(self.bar.clone()).cached(StyleRefinement::default().flex_none().w_full().h(if two { T::H_ROW * 2. } else { T::H_ROW })))
                .child(place(AnyView::from(self.pages[s.view as usize].clone()).cached(full()).into_any_element()))
        };
        root.when(s.job.is_some(), |d| d.child(self.drawer.clone()))
    }
}

// ─── The registry ───

pub fn view(tab: &str, window: &mut Window, cx: &mut App) -> Option<AnyView> { (tab == "docker").then(|| cx.new(|cx| Screen::new(window, cx)).into()) }

pub fn on_event(e: &AreaEvent, cx: &mut App) {
    match e {
        AreaEvent::Connected(on) => { store::quiet(cx, |s| s.connected = *on); if *on { store::linked(cx); } }
        AreaEvent::State(_) => store::sync_projects(cx),
        AreaEvent::Ws(ty, m) if ty.starts_with("docker-") => {
            // Into the emulator, or the log: they draw, the tab does not.
            if let Some(t) = store::read(cx, |s| s.shell.clone()) && t.update(cx, |t, cx| t.take(ty, m, cx)) { return; }
            logs::take(ty, m, cx);
        }
        _ => {}
    }
}
pub fn on_project(_alias: &str, cx: &mut App) { store::sync_projects(cx); }
pub fn on_signed_in(cx: &mut App) { store::sync_projects(cx); }
pub fn on_signed_out(cx: &mut App) { store::forget(cx); remove::shut(cx); }
pub fn on_tab(tab: &str, cx: &mut App) { store::show(tab == "docker", cx); }

// ─── The driver ───

fn arg(a: &[String], i: usize) -> &str { a.get(i).map(|s| s.as_str()).unwrap_or("") }

/// The driver's "ops:<name>" actions this screen knows (None: not mine).
/// What asks first is answered by the shared dialog's own actions.
pub fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let (a, b) = (arg(args, 0), arg(args, 1));
    let here = |cx: &mut App| detail::current(cx).map(|o| o.read(cx).id.clone()).unwrap_or_default();
    match name.strip_prefix("docker-")? {
        "view" => { if detail::current(cx).is_some() { detail::close(cx); } store::set_view(V::of(a)?, cx) }
        "filter" => { let v = store::read(cx, |s| s.view); store::set_filter(v, a, cx); }
        "refresh" => store::refresh(cx),
        "recheck" => store::ask_status(true, cx),
        // An item of the bar's "…", or of a container page's.
        "more" => bar::menu_pick(a, window, cx),
        "page-more" => detail::page_pick(a, window, cx),
        // A container, by its id or its name.
        "open" => detail::open(a, window, cx),
        "back" => detail::back(cx),
        "tab" => detail::select(detail::Tab::of(a)?, cx),
        // id ("" the open one), start | stop | restart | pause | unpause | kill | rename | remove.
        "ctr" => { let id = if a.is_empty() { here(cx) } else { a.into() }; containers::do_it(&id, b, window, cx) }
        // Its anonymous volumes too, stop it first: then Remove.
        "remove" => remove::drive(a == "true", b != "false", cx),
        "log-filter" => { let l = detail::current(cx)?.read(cx).log.read(cx).log.clone(); l.update(cx, |l, cx| l.set_find(a, cx)); }
        "log-option" => {
            let (l, on) = (detail::current(cx)?.read(cx).log.read(cx).log.clone(), b == "true");
            l.update(cx, |l, cx| match a { "follow" => l.set_follow(on, cx), "ts" => l.set_times(on, cx), _ => l.set_wrap(on, cx) });
        }
        "log-copy" => { let t = detail::current(cx)?.read(cx).log.read(cx).log.read(cx).buf().text(false); w::copy_text(t.clone(), "", cx); return Some(json!({ "ok": true, "text": t })); }
        "log-clear" => { let l = detail::current(cx)?.read(cx).log.read(cx).log.clone(); l.update(cx, |l, cx| l.clear(cx)); }
        "inspect-copy" => { let t = detail::current(cx)?.read(cx).inspect.read(cx).buf().text(false); w::copy_text(t.clone(), "", cx); return Some(json!({ "ok": true, "text": t })); }
        "labels" => detail::toggle_labels(cx),
        "shell-send" => shell::input(&format!("{a}\r"), cx),
        "shell-key" => shell::key(a, cx),
        "shell-again" => shell::open(cx),
        // name, up | pull | start | stop | restart | down.
        "stack" => stacks::do_it(a, b, window, cx),
        // The form, with a name in it.
        "pull" => things::ask_pull(a, window, cx),
        "prune" => system::ask_prune(a, window, cx),
        // images | volumes | networks, its key.
        "rm" => things::do_it(V::of(a)?, b, "remove", window, cx),
        // open | url, a container or an address.
        "chip" => { rows::opened(&format!("{a}:{b}"), window, cx); }
        // The form of a forward: a published port of the open container, or any (0).
        "fwd-add" => {
            let c = detail::container(cx).map(|c| (ss(&c, "name"), ss(&c, "service"), ss(&c, "project")));
            match (a.parse::<u16>().unwrap_or(0), c) { (0, _) | (_, None) => forwards::ask_add(0, None, String::new(), window, cx), (port, Some(c)) => detail::add_forward(port, c, window, cx) }
        }
        "fwd-watch" => forwards::set_watch(a, b == "true", cx),
        // host, watch | project | remove.
        "fwd-act" => forwards::do_it(a, b, window, cx),
        "rm-fwd" => forwards::do_it(a, "remove", window, cx),
        "rm-orphans" => forwards::ask_remove_orphans(window, cx),
        "job-fold" => jobs::fold(cx),
        "job-close" => jobs::close(cx),
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

fn tail(s: &str, n: usize) -> String { let c: Vec<char> = s.chars().collect(); c[c.len().saturating_sub(n)..].iter().collect() }
fn texts(c: &[rows::Chip]) -> Vec<&str> { c.iter().map(|c| c.text.as_str()).collect() }
fn facts(f: Vec<overview::Fact>) -> Vec<Value> { f.into_iter().map(|f| json!([f.k, f.v])).collect() }
fn labels(m: Vec<w::MenuRow>) -> Vec<Value> { m.into_iter().map(|r| json!({ "id": r.id, "label": r.label.to_string(), "desc": r.desc.to_string(), "value": r.value.to_string(), "off": r.off })).collect() }

/// The driver's view of a container's page.
fn page_props(cx: &mut App) -> Value {
    let Some(e) = detail::current(cx) else { return Value::Null };
    let shell = store::read(cx, |s| s.shell.clone());
    let menu = labels(detail::page_menu(cx));
    let hub = store::ent(cx);
    let o = e.read(cx);
    let c = o.c.clone().unwrap_or_default();
    let ov = o.data.as_ref().map(|d| d["overview"].clone()).unwrap_or_default();
    let ports = overview::ports(&ov, hub.read(cx).at(V::Forwards).read(cx));
    let (bar, btn) = shell::bar(o.shell_said.as_deref(), detail::running(&c), &ss(&c, "name"));
    let log = o.log.read(cx).log.read(cx);
    let buf = log.buf();
    let lines: Vec<String> = (buf.len().saturating_sub(20)..buf.len()).filter_map(|i| buf.line(i)).map(|l| l.text.clone()).collect();
    let numbers = hub.read(cx).numbers.get(&o.id).map(|n| n.read(cx));
    let (charts, note) = numbers.map(|n| stats::charts(&n.samples)).unwrap_or_default();
    json!({
        "state": if o.data.is_some() { "data" } else if o.err.is_some() { "error" } else { "loading" }, "error": o.err.as_ref().map(|e| format!("{e:?}")),
        "id": o.id, "name": ss(&c, "name"), "status": ss(&c, "status"), "is": fmt::state_key(&c), "tab": o.tab.key(), "acts": containers::verbs(&c).iter().map(|v| v.1).collect::<Vec<_>>(), "menu": menu,
        "ovState": facts(overview::state(&ov)), "ovRuns": facts(overview::runs(&ov)), "ovNets": facts(overview::networks(&ov)), "ovMounts": facts(overview::mounts(&ov)), "ovEnv": facts(overview::env(&ov)), "ovLabels": overview::labels(&ov).len(), "labelsOpen": o.labels_open,
        "ports": ports.iter().map(|p| json!({ "name": p.name, "at": p.at, "port": p.public, "btn": p.button(), "fwds": texts(&p.fwds) })).collect::<Vec<_>>(),
        "lines": buf.len(), "logRows": buf.shown(), "tail": lines, "logFollow": log.follows(), "logWrap": log.wraps(), "logLive": o.log_ref.is_some(),
        "statsState": numbers.map(|n| format!("{:?}", n.state)), "samples": numbers.map(|n| n.samples.len()), "statsNote": note,
        "charts": charts.iter().map(|c| json!({ "title": c.title, "value": c.value, "of": c.of, "line": c.a.len() > 1, "over": c.over, "legend": c.legend })).collect::<Vec<_>>(),
        "shellBar": bar, "shellBtn": btn, "shellLive": shell.as_ref().is_some_and(|t| t.read(cx).is_open()), "shellText": shell.map(|t| tail(&t.read(cx).text(), 2000)),
        "inspect": o.inspect.read(cx).buf().len(),
    })
}

/// The driver's view of this screen.
pub fn props(_window: &mut Window, cx: &mut App) -> Value {
    let (page, more, ask) = (page_props(cx), labels(bar::menu_rows(cx)), remove::props(cx));
    let (hub, orphans) = (store::ent(cx), forwards::orphans(cx));
    let v = hub.read(cx).view;
    let rows: Vec<Value> = store::from(v, cx, |h| h.shown_rows().cloned().collect());
    let rows: Vec<Value> = rows.iter().map(|x| {
        let chips = match v { V::Containers => containers::chips(x, cx), V::Forwards | V::System | V::Stacks => vec![], _ => rows::used_by(x) };
        json!({ "key": store::key_of(v, x), "name": if v == V::Forwards { ss(x, "host") } else { ss(x, "name") }, "state": if v == V::Containers { fmt::state_key(x) } else { ss(x, "state") }, "chips": texts(&chips),
            "sub": if v == V::Forwards { forwards::says(x, cx) } else { things::says(v, x) }, "cannot": things::held_by(v, x), "watch": kit::t(x, "watch"), "container": ss(&x["container"], "name") })
    }).collect();
    let s = hub.read(cx);
    let h = s.at(v).read(cx);
    let (gate, why) = match s.gate() { Gate::Asking => ("asking", String::new()), Gate::Missing => ("missing", String::new()), Gate::Failed(e) => ("failed", e), Gate::Absent => ("absent", String::new()), Gate::Unreachable(e) => ("unreachable", e), Gate::Open => ("ok", String::new()) };
    let n = s.counts(cx);
    let sum: Vec<(String, String)> = match v { V::Containers => containers::sum(h), V::Stacks => stacks::sum(h), V::Forwards => forwards::sum(h), V::System => vec![], _ => things::sum(h) };
    json!({
        "shown": s.shown, "gate": gate, "gateError": why, "view": v.key(), "loaded": h.rows.is_some(), "error": h.err.as_ref().map(|e| format!("{e:?}")), "step": s.step,
        "segs": V::ALL.iter().map(|v| json!({ "key": v.key(), "label": v.label(), "count": n[*v as usize] })).collect::<Vec<_>>(), "engineVersion": s.engine(),
        "filter": h.filter, "count": h.n(), "nomatch": h.n().unwrap_or(0) > 0 && h.shown.is_empty(), "sum": sum.iter().map(|(n, w)| format!("{n} {w}").trim().to_string()).collect::<Vec<_>>().join(" · "),
        "rows": rows, "more": more,
        "stacks": s.at(V::Stacks).read(cx).shown_rows().map(|x| json!({ "name": ss(x, "name"), "live": kit::n(x, "live"), "total": kit::n(x, "total"), "services": arr(x, "containers").len() })).collect::<Vec<_>>(), "folds": s.kept.folds,
        "groups": forwards::groups(s.at(V::Forwards).read(cx)).iter().map(|g| json!({ "title": g.0.title, "state": g.0.state, "n": g.1.len() })).collect::<Vec<_>>(), "orphans": orphans,
        "system": system::props(s.at(V::System).read(cx).all().next(), s.disk.as_ref()),
        "page": page, "remove": ask,
        "job": s.job.as_ref().map(|j| { let j = j.read(cx); json!({ "title": j.title, "word": j.word().0, "done": j.done, "ok": j.code == 0, "code": j.code, "folded": j.folded, "tip": j.fold_tip(), "text": tail(&j.log.read(cx).buf().text(false), 1000) }) }),
        "lastUrl": s.last_url,
    })
}
