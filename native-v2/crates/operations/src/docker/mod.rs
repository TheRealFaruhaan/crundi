//! Docker (the Docker tab; app/vendor/crundi-docker.js, loadDockerTab and
//! checkDockerPresence in src/webapp-html.js; Slint: native-client/src/ops/docker.rs,
//! ui/ops/docker.slint, specs/ops/docker.md): the status gate, containers
//! (summary, bay plan, rows, actions), a container's detail (overview with
//! its ports' forwards, live logs over /ws, stats charts, a shell over /ws,
//! inspect; rename and remove), Compose stacks, images (pull, clean),
//! volumes, networks, Crundi's forwards matched to containers, the engine
//! and its disk use, and the job drawer for compose and pull output.
//! Pure rules: docker/fmt.rs.

mod bar;
mod containers;
mod detail;
mod fmt;
mod forwards;
mod jobs;
mod logs;
mod shell;
mod stacks;
mod stats;
mod store;
mod system;
mod things;

use crate::services::kit::{self, arr, s as ss, strs, t};
use crate::compat::AreaEvent;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use fmt::{bytes, num, pct};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{collections::HashMap, rc::Rc, time::Duration};
use {bar::*, containers::*, detail::*, forwards::*, jobs::*, logs::*, shell::*, stacks::*, stats::*, store::*, system::*, things::*};

const VIEWS: [(&str, &str, IconName); 7] = [
    ("containers", "Containers", IconName::Hexagon), ("stacks", "Stacks", IconName::Layers), ("images", "Images", IconName::Archive),
    ("volumes", "Volumes", IconName::HardDrive), ("networks", "Networks", IconName::Network), ("forwards", "Forwards", IconName::Globe),
    ("system", "System", IconName::Server),
];

const TABS: [(&str, &str); 5] = [("overview", "Overview"), ("logs", "Logs"), ("stats", "Stats"), ("shell", "Shell"), ("inspect", "Inspect")];
const MAX_LINES: usize = 5000;
pub fn view(tab: &str, window: &mut Window, cx: &mut App) -> Option<AnyView> {
    if tab != "docker" { return None; }
    let e = ent(cx);
    e.update(cx, |s, cx| s.ensure_inputs(window, cx));
    Some(e.into())
}

pub fn on_event(e: &AreaEvent, cx: &mut App) {
    match e {
        AreaEvent::Connected(on) => {
            upd(cx, |s| s.connected = *on);
            if *on { on_reconnect(cx); }
        }
        AreaEvent::Ws(ty, m) if ty.starts_with("docker-") => on_message(ty, m, cx),
        _ => {}
    }
}

pub fn on_project(_alias: &str, _cx: &mut App) {}
pub fn on_signed_in(_cx: &mut App) {}
pub fn on_signed_out(cx: &mut App) {
    hide(cx);
    upd(cx, |s| {
        let (inputs, subs) = (s.inputs.take(), std::mem::take(&mut s.subs));
        *s = Docker::default();
        s.inputs = inputs;
        s.subs = subs;
    });
}

pub fn on_tab(tab: &str, cx: &mut App) {
    let was = rd(cx, |s| s.shown);
    if tab == "docker" && !was { show(cx); } else if tab != "docker" && was { hide(cx); }
}

fn on_message(ty: &str, m: &Value, cx: &mut App) {
    let r = ss(m, "ref");
    let (log_ref, shell_ref) = rd(cx, |s| s.detail.as_ref().map(|d| (d.log_ref.clone(), d.shell_ref.clone())).unwrap_or_default());
    match ty {
        "docker-logs" if log_ref.as_deref() == Some(&r) => add_frames(&arr(m, "frames").into_iter().cloned().collect::<Vec<_>>(), cx),
        "docker-logs-end" if log_ref.as_deref() == Some(&r) => {
            let live = upd(cx, |s| { let d = s.detail.as_mut().unwrap(); d.log_ref = None; running(&d.data["container"]) });
            flush_partial(cx);
            sys_line(if live { "The log stream ended." } else { "The container stopped. Start it to follow the log again." }, cx);
        }
        "docker-logs-error" if log_ref.as_deref() == Some(&r) => {
            upd(cx, |s| s.detail.as_mut().unwrap().log_ref = None);
            sys_line(&eo(&ss(m, "error"), "Could not follow the log"), cx);
        }
        "docker-shell-data" if shell_ref.as_deref() == Some(&r) => {
            // Into the emulator alone: the screen redraws, the tab does not.
            let t = shell_term(cx);
            let data = ss(m, "data");
            t.update(cx, |t, cx| t.output(&data, cx));
        }
        "docker-shell-exit" if shell_ref.as_deref() == Some(&r) => {
            let code = ss(m, "code");
            let msg = if code == "126" || code == "127" { format!("This image may not include a shell (exit {code}).") } else { format!("The shell ended (exit {code}).") };
            shell_ended(msg, cx);
        }
        "docker-shell-error" if shell_ref.as_deref() == Some(&r) => {
            shell_ended(eo(&ss(m, "error"), "Could not open a shell"), cx);
        }
        _ => {}
    }
}

impl Render for Docker {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("docker");
        self.ensure_inputs(window, cx);
        let mut root = div().relative().flex().flex_col().size_full().bg(T::bg());
        match self.gate() {
            "loading" => return root.child(dk_empty(IconName::Hexagon, "Loading\u{2026}", "")),
            "absent" => return root.child(dk_empty(IconName::Hexagon, "Docker is not installed", "Install Docker Engine on this machine and this tab will manage it.")),
            "unreachable" => {
                let e = self.status.as_ref().map(|x| ss(x, "error")).unwrap_or_default();
                return root.child(dk_empty(IconName::Hexagon, "Docker is installed, but Crundi cannot reach it", e)
                    .child(w::button("dk-recheck", "Try again").icon(IconName::RefreshCw).on_click(|_, _, cx| recheck(cx))));
            }
            _ => {}
        }
        root = root.child(self.render_nav(cx));
        if self.detail.is_some() {
            root = root.child(self.render_detail(cx));
        } else if let Some(rows) = (self.state() == "data").then(|| self.page_rows()).flatten() {
            // A list to show: a virtual list, drawn only where on screen (rule
            // 4); its rows made once per change (this render), measured again.
            let n = rows.len() + 1;
            let (old_view, old) = self.page_key.clone();
            if old_view != self.view { self.page_list.reset(n); }
            else {
                if n > old { self.page_list.splice(old..old, n - old); } else if n < old { self.page_list.splice(n..old, 0); }
                self.page_list.remeasure();
            }
            self.page_key = (self.view.clone(), n);
            self.page_rows = Rc::new(Some(rows));
            let (me, rows) = (cx.entity().downgrade(), self.page_rows.clone());
            let l = list(self.page_list.clone(), move |ix, _, cx| {
                let (Some(me), Some(r)) = (me.upgrade(), rows.as_ref().as_ref()) else { return div().into_any_element() };
                me.read(cx).page_item(ix, r)
            }).size_full();
            root = root.child(div().id("dk-page").flex_1().min_w_0().min_h_0().child(l));
        } else {
            self.page_key = (String::new(), usize::MAX);
            self.page_rows = Rc::new(None);
            let body = match self.state() {
                "loading" => quiet("Loading\u{2026}"),
                "error" => { let (t, e) = self.error.clone().unwrap_or_default(); dk_empty(IconName::Hexagon, t, e) }
                _ => match self.view.as_str() {
                    "containers" => self.render_containers(),
                    "stacks" => self.render_stacks(),
                    "images" | "volumes" | "networks" => self.render_things(),
                    "forwards" => self.render_forwards(),
                    _ => self.render_system(),
                },
            };
            root = root.child(div().id("dk-page").flex_1().min_w_0().min_h_0().overflow_y_scroll().p(T::SP_16).child(body));
        }
        // The job drawer (.dk-job): compose and pull output, over the bottom.
        if let Some(j) = &self.job {
            root = root.child(div().absolute().left(T::SP_12).right(T::SP_12).bottom(T::SP_12).h(relative(T::DOCKER_JOB_SHARE))
                .flex().flex_col().rounded(T::R_CARD).bg(T::bg_secondary()).border_1().border_color(T::border()).occlude()
                .child(div().flex().flex_none().items_center().gap(T::SP_10).pl(T::SP_12).pr(T::SP_8).h(T::CONTROL + T::SP_4).border_b_1().border_color(T::border_subtle())
                    .child(w::icon(IconName::Terminal, T::ICON_MD))
                    .child(div().flex_1().min_w_0().truncate().text_size(T::TEXT_13).font_weight(T::W_SEMIBOLD).text_color(T::text()).child(j.title.clone()))
                    .child(if j.done { w::tag(if j.code == 0 { "done".to_string() } else { format!("exit {}", j.code) }, if j.code == 0 { "ok" } else { "error" }).into_any_element() } else { w::spinner(T::ICON_MD).into_any_element() })
                    .child(w::icon_button("dk-job-close", IconName::X, "Hide").on_click(|_, _, cx| upd(cx, |s| s.job = None))))
                .child(div().id("dk-job-out").flex_1().min_w_0().min_h_0().overflow_y_scroll().track_scroll(&self.job_scroll).px(T::SP_12).py(T::SP_8)
                    .font_family(T::MONO).text_size(T::TEXT_12).text_color(T::text_secondary()).child(j.text.clone())));
        }
        root
    }
}

fn arg(a: &[String], i: usize) -> &str { a.get(i).map(|s| s.as_str()).unwrap_or("") }
pub fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    if !name.starts_with("docker-") { return None; }
    ent(cx).update(cx, |s, cx| s.ensure_inputs(window, cx));
    let input = |cx: &mut App, f: fn(&Inputs) -> Entity<w::InputState>| rd(cx, |s| s.inputs.as_ref().map(f));
    match name {
        "docker-view" => set_view(arg(args, 0), window, cx),
        "docker-filter" => {
            let v = arg(args, 0).to_string();
            let i = input(cx, |i| i.filter.clone());
            kit::set_value(&i, &v, window, cx);
            upd(cx, |s| { let k = s.view.clone(); s.filter.insert(k, v); });
        }
        "docker-refresh" => refresh(cx),
        "docker-recheck" => recheck(cx),
        "docker-open" => open_detail(arg(args, 0), cx),
        "docker-back" => back(window, cx),
        "docker-tab" => select_tab(arg(args, 0), cx),
        "docker-ctr" => container_verb(arg(args, 0), arg(args, 1), cx),
        "docker-prompt" => open_prompt(arg(args, 0), window, cx),
        "docker-rename" => { let i = input(cx, |i| i.newname.clone()); kit::set_value(&i, arg(args, 0), window, cx); rename_do(cx); }
        "docker-remove" => { let (v, f) = (arg(args, 0) == "true", arg(args, 1) != "false"); upd(cx, |s| { s.rmvol = v; s.rmforce = f; }); remove_do(cx); }
        "docker-log-filter" => { let i = input(cx, |i| i.log_filter.clone()); kit::set_value(&i, arg(args, 0), window, cx); }
        "docker-log-option" => log_option(arg(args, 0), arg(args, 1) == "true", cx),
        "docker-log-copy" => { log_copy(cx); return Some(json!({ "ok": true, "text": rd(cx, |s| s.copied.clone()) })); }
        "docker-log-clear" => upd(cx, |s| if let Some(d) = s.detail.as_mut() { d.lines.clear(); }),
        "docker-inspect-copy" => { let t = inspect_text(cx); copy(cx, &t); return Some(json!({ "ok": true, "text": rd(cx, |s| s.copied.clone()) })); }
        "docker-shell-send" => shell_input(&format!("{}\r", arg(args, 0)), cx),
        "docker-shell-key" => shell_key(arg(args, 0), cx),
        "docker-shell-again" => open_shell(cx),
        "docker-stack" => stack_action(arg(args, 0), arg(args, 1), cx),
        "docker-pull" => { let i = input(cx, |i| i.pull.clone()); kit::set_value(&i, arg(args, 0), window, cx); pull(window, cx); }
        "docker-prune" => prune(arg(args, 0), cx),
        "docker-rm" => remove_thing(arg(args, 0), arg(args, 1), cx),
        "docker-chip" => { let a = match arg(args, 0) { "open" => "open", "url" => "url", _ => "" }; chip_act(a, arg(args, 1), cx); }
        "docker-fwd-add" => open_form(arg(args, 0), window, cx),
        // name, mode index, public, watch, port (the Forwards view's).
        "docker-fwd-fill" => {
            let (n, tg) = (input(cx, |i| i.form_name.clone()), input(cx, |i| i.form_target.clone()));
            kit::set_value(&n, arg(args, 0), window, cx);
            kit::set_value(&tg, arg(args, 4), window, cx);
            let (m, p, w) = (arg(args, 1).parse().unwrap_or(0), arg(args, 2) == "true", arg(args, 3) == "true");
            upd(cx, |s| { s.form_mode = m; s.form_public = p; s.form_watch = w; });
        }
        "docker-fwd-create" => create_forward(window, cx),
        "docker-fwd-cancel" => upd(cx, |s| s.form = None),
        "docker-fwd-watch" => fwd_watch(arg(args, 0), arg(args, 1) == "true", cx),
        "docker-rm-fwd" => rm_fwd(arg(args, 0), cx),
        "docker-rm-orphans" => remove_orphans(cx),
        "docker-job-close" => upd(cx, |s| s.job = None),
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

fn chip_texts(c: &[Chip]) -> Vec<String> { c.iter().map(|c| c.text.clone()).collect() }
fn pairs(v: &[(String, String)]) -> Vec<Value> { v.iter().map(|(k, x)| json!([k, x])).collect() }
fn pairs3(v: &[(String, String, bool)]) -> Vec<Value> { v.iter().map(|(k, x, _)| json!([k, x])).collect() }
fn tail(s: &str, n: usize) -> String { let c: Vec<char> = s.chars().collect(); c[c.len().saturating_sub(n)..].iter().collect() }
/// The driver's view of this screen (the Slint client's names).
pub fn props(_window: &mut Window, cx: &mut App) -> Value {
    let e = ent(cx);
    let s = e.read(cx);
    let filter = s.inputs.as_ref().map(|i| i.filter.read(cx).value().to_string()).unwrap_or_default();
    let log_filter = log_filter_text(s, cx);
    let newname = s.inputs.as_ref().map(|i| i.newname.read(cx).value().to_string()).unwrap_or_default();
    let form_name = s.inputs.as_ref().map(|i| i.form_name.read(cx).value().to_string()).unwrap_or_default();
    let (stats, bay, ctrs, c_nomatch) = s.containers();
    let (stacks_empty, stacks, s_nomatch) = s.stacks();
    let (thead, list_empty, rows, t_nomatch) = s.things();
    let (fhead, fwd_empty, orphans, groups, f_nomatch) = s.forwards();
    let (engine, contents, _, (disk_state, _), disk) = s.system();
    let nomatch = match s.view.as_str() { "containers" => c_nomatch, "stacks" => s_nomatch, "images" | "volumes" | "networks" => t_nomatch, "forwards" => f_nomatch, _ => false };
    let list_head = match s.view.as_str() { "forwards" => fhead, "images" | "volumes" | "networks" => thead, _ => String::new() };
    let detail = s.detail.as_ref().map(|d| {
        let c = &d.data["container"];
        let ov = &d.data["overview"];
        let [st, runs, nets, mounts, env, labels] = overview_rows(ov);
        let lines: Vec<String> = d.lines.iter().map(|l| fmt::strip_ansi(&l.text)).collect();
        let (bar, btn) = shell_bar(d);
        let (cs, note) = charts(&d.samples);
        let state = if d.loaded { "data" } else if d.error.is_empty() { "loading" } else { "error" };
        json!({
            "state": state, "error": d.error, "name": if d.loaded { ss(c, "name") } else { d.id.clone() }, "tab": d.tab,
            "sub": if d.loaded { format!("{} \u{b7} {}", ss(c, "image"), ss(c, "status")) } else { String::new() },
            "dot": if d.loaded { fmt::state_key(c) } else { String::new() }, "prompt": d.prompt, "newname": newname,
            "rmforceShown": running(c) || ss(c, "state") == "paused",
            "acts": if d.loaded { detail_acts(c).iter().map(|a| a.label).collect::<Vec<_>>() } else { vec![] },
            "ovState": pairs3(&st), "ovRuns": pairs3(&runs), "ovNets": pairs3(&nets), "ovMounts": pairs3(&mounts), "ovEnv": env.len(), "ovLabels": labels.len(),
            "ports": ports(ov, s.fwd_list.as_ref()).iter().map(|p| json!({ "port": p.port, "k": p.k, "v": p.v, "btn": p.btn, "fwds": chip_texts(&p.fwds) })).collect::<Vec<_>>(),
            "logRows": shown_lines(d, &log_filter).len(), "lines": lines.len(), "tail": lines.iter().rev().take(20).rev().cloned().collect::<Vec<_>>(),
            "logFollow": s.log_follow, "logTs": s.log_ts, "logWrap": s.log_wrap,
            "statsState": if d.stats_msg.is_some() { "msg" } else if d.samples.is_empty() { "measuring" } else { "data" },
            "statsMsg": d.stats_msg.clone().unwrap_or_default(),
            "charts": cs.iter().map(|c| json!({ "title": c.title, "value": c.value, "line": c.a.len() >= 2 })).collect::<Vec<_>>(), "statsNote": note,
            "shellBar": bar, "shellBtn": btn, "shellLive": d.shell_ref.is_some(), "shellText": tail(&s.shell.as_ref().map(|t| t.read(cx).text()).unwrap_or_default(), 2000),
            "inspect": serde_json::to_string_pretty(&d.data["inspect"]).map(|x| x.len()).unwrap_or(0),
        })
    });
    json!({
        "shown": s.shown,
        "gate": s.gate(), "gateError": s.status.as_ref().map(|x| ss(x, "error")).unwrap_or_default(),
        "view": s.view, "state": s.state(),
        "errTitle": s.error.as_ref().map(|e| e.0.clone()).unwrap_or_default(), "errText": s.error.as_ref().map(|e| e.1.clone()).unwrap_or_default(),
        "segs": VIEWS.iter().map(|(k, l, _)| json!({ "key": k, "label": l, "count": s.count(k) })).collect::<Vec<_>>(),
        "filter": filter, "nomatch": nomatch,
        "ctrEmpty": s.list("containers").is_empty(),
        "stats": pairs(&stats), "bay": bay.len(),
        "ctrs": ctrs.iter().map(|c| json!({ "id": c.id, "name": c.name, "state": c.state, "act": c.act, "chips": chip_texts(&c.chips), "cpu": c.cpu })).collect::<Vec<_>>(),
        "stacksEmpty": stacks_empty,
        "stacks": stacks.iter().map(|x| json!({ "name": x.name, "chip": x.chip, "svcs": x.svcs.len() })).collect::<Vec<_>>(),
        "listHead": list_head, "listEmpty": list_empty,
        "rows": rows.iter().map(|r| json!({ "key": r.key, "name": r.name, "sub": r.sub, "chips": chip_texts(&r.chips), "tags": chip_texts(&r.tags), "canRm": r.can_rm })).collect::<Vec<_>>(),
        "fwdEmpty": fwd_empty, "orphans": orphans,
        "groups": groups.iter().map(|g| json!({ "title": g.title, "rows": g.rows.iter().map(|f| json!({ "host": f.host, "sub": f.sub, "watch": f.watch, "tags": chip_texts(&f.tags), "chips": chip_texts(&f.chips) })).collect::<Vec<_>>() })).collect::<Vec<_>>(),
        "form": s.form.clone().unwrap_or_default(), "formName": form_name, "formModes": s.form_labels, "formHelp": s.form_help,
        "engine": pairs(&engine), "contents": pairs(&contents),
        "diskState": disk_state, "disk": disk.iter().map(|d| json!({ "label": d.label, "size": d.size, "enabled": d.enabled })).collect::<Vec<_>>(),
        "detail": detail.unwrap_or(Value::Null),
        "job": s.job.as_ref().map(|j| json!({ "title": j.title, "done": j.done, "ok": j.code == 0, "code": j.code.to_string(), "text": tail(&j.text, 1000) })).unwrap_or(Value::Null),
        "lastUrl": s.last_url,
    })
}

impl Docker {
    pub(super) fn ensure_inputs(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.inputs.is_some() { return; }
        let i = Inputs {
            filter: kit::input(window, cx, "Filter"),
            pull: kit::input(window, cx, "Pull an image, e.g. nginx:alpine"),
            form_name: kit::input(window, cx, "name"),
            form_target: kit::input(window, cx, "Port"),
            newname: kit::input(window, cx, ""),
            log_filter: kit::input(window, cx, "Filter lines"),
        };
        self.subs.push(cx.subscribe_in(&i.filter, window, |this, inp, ev: &w::InputEvent, _, cx| {
            if let w::InputEvent::Change = ev { let v = inp.read(cx).value().to_string(); let k = this.view.clone(); this.filter.insert(k, v); cx.notify(); }
        }));
        self.subs.push(cx.subscribe_in(&i.log_filter, window, |_, _, ev: &w::InputEvent, _, cx| { if let w::InputEvent::Change = ev { cx.notify(); } }));
        let enter = |f: fn(&mut Window, &mut App)| move |_: &mut Docker, _: &Entity<w::InputState>, ev: &w::InputEvent, window: &mut Window, cx: &mut Context<Docker>| {
            if let w::InputEvent::PressEnter { .. } = ev { window.defer(cx, f); }
        };
        self.subs.push(cx.subscribe_in(&i.pull, window, enter(|w, cx| pull(w, cx))));
        self.subs.push(cx.subscribe_in(&i.form_name, window, enter(create_forward)));
        self.subs.push(cx.subscribe_in(&i.form_target, window, enter(create_forward)));
        self.subs.push(cx.subscribe_in(&i.newname, window, enter(|_, cx| rename_do(cx))));
        if self.shell_views.is_none() {
            let t = self.shell.get_or_insert_with(|| cx.new(|_| shell::ShellTerm::new())).clone();
            self.shell_views = Some(shell::views(&t, window, cx));
        }
        self.inputs = Some(i);
    }

    /// The rows the page lists (rule 4: a virtual list draws only those on
    /// screen), made once per render; None when the view has nothing to list.
    pub(super) fn page_rows(&self) -> Option<PageRows> {
        match self.view.as_str() {
            "containers" => {
                if self.list("containers").is_empty() { return None; }
                let (_, _, rows, nomatch) = self.containers();
                (!nomatch && !rows.is_empty()).then(|| PageRows::Ctr(rows))
            }
            "images" | "volumes" | "networks" => {
                let (_, empty, rows, nomatch) = self.things();
                (!empty && !nomatch && !rows.is_empty()).then(|| PageRows::Things(self.view.clone(), rows))
            }
            _ => None,
        }
    }

    /// One item of the virtual page: 0 the view's top, then a row each, in
    /// the list's frame (.dk-list: one border, rounded at its ends, a rule
    /// between rows).
    pub(super) fn page_item(&self, ix: usize, rows: &PageRows) -> AnyElement {
        let n = rows.len();
        if ix == 0 {
            let top = match rows {
                PageRows::Ctr(_) => { let (stats, bay, _, _) = self.containers(); Self::ctr_head(stats, bay) }
                PageRows::Things(_, _) => { let (head, _, _, _) = self.things(); self.things_head(head) }
            };
            return div().px(T::SP_16).pt(T::SP_16).pb(T::SP_12).child(top).into_any_element();
        }
        let i = ix - 1;
        let row = match rows {
            PageRows::Ctr(r) => Self::ctr_row(i, &r[i]),
            PageRows::Things(v, r) => Self::thing_row(v, i, &r[i]),
        };
        let (first, last) = (i == 0, i + 1 == n);
        let frame = div().flex().flex_col().overflow_hidden().bg(T::bg_card()).border_l_1().border_r_1().border_color(T::border())
            .when(first, |d| d.border_t_1().rounded_t(T::R_FIELD))
            .when(last, |d| d.border_b_1().rounded_b(T::R_FIELD))
            .when(!first, |d| d.child(w::rule()))
            .child(row);
        div().px(T::SP_16).when(last, |d| d.pb(T::SP_16)).child(frame).into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[::core::prelude::v1::test]
    fn acts_by_state() {
        let l = |c: Value| detail_acts(&c).iter().map(|a| a.label).collect::<Vec<_>>().join(",");
        assert_eq!(l(json!({ "state": "running", "name": "x" })), "Stop,Restart,Pause,Kill");
        assert_eq!(l(json!({ "state": "paused" })), "Resume,Stop");
        assert_eq!(l(json!({ "state": "exited" })), "Start");
    }

    #[::core::prelude::v1::test]
    fn port_rows() {
        let ov = json!({ "ports": [{ "private": 80, "type": "tcp", "public": 8080, "ip": "127.0.0.1" }, { "private": 53, "type": "udp" }] });
        let fw = vec![json!({ "host": "web", "port": 8080, "url": "/tunnel/web/" })];
        let p = ports(&ov, Some(&fw));
        assert_eq!((p[0].port.as_str(), p[0].v.as_str(), p[0].btn, p[0].fwds.len()), ("8080", "127.0.0.1:8080", "Another", 1));
        assert_eq!((p[1].port.as_str(), p[1].v.as_str(), p[1].btn), ("x", "not published", ""));
        assert_eq!(ports(&ov, None)[0].btn, "Add forward");
    }

    #[::core::prelude::v1::test]
    fn overview() {
        let o = json!({ "state": "exited", "exitCode": 1, "oomKilled": true, "env": [{ "key": "A", "value": "1" }, { "key": "T", "value": "x", "hidden": true }], "labels": { "b": "2", "a": "1" } });
        let [st, _, _, _, env, labels] = overview_rows(&o);
        assert!(st.iter().any(|r| r.0 == "Exit code" && r.1 == "1 (out of memory)"));
        assert_eq!(env[1].1, "hidden");
        assert_eq!(labels[0].0, "a");
    }

    #[::core::prelude::v1::test]
    fn log_lines() {
        let d = Detail { lines: vec![LogRec { text: "tick 1".into(), ..Default::default() }, LogRec { text: "tock".into(), ..Default::default() }, LogRec { text: "\u{2014} ended".into(), sys: true, ..Default::default() }], ..Default::default() };
        assert_eq!(shown_lines(&d, ""), vec![0, 1, 2]);
        assert_eq!(shown_lines(&d, "TICK"), vec![0, 2]);
    }

    #[::core::prelude::v1::test]
    fn shell_words() {
        let mut d = Detail { data: json!({ "container": { "running": true, "name": "c" } }), ..Default::default() };
        assert_eq!(shell_bar(&d).1, "New shell");
        d.shell_msg = Some("The shell ended (exit 0).".into());
        assert_eq!(shell_bar(&d), ("The shell ended (exit 0).".into(), "Open again"));
        d.data["container"]["running"] = json!(false);
        d.shell_msg = None;
        assert_eq!(shell_bar(&d).0, "Start the container to open a shell in it.");
    }

    #[::core::prelude::v1::test]
    fn stats_charts() {
        let s = vec![json!({ "at": 0, "cpuPct": 1.0, "memory": 100, "netRx": 0, "pids": 3 }), json!({ "at": 2000, "cpuPct": 2.0, "memory": 200, "netRx": 2000, "pids": 3 })];
        let (c, note) = charts(&s);
        assert_eq!(c.iter().map(|x| x.title.as_str()).collect::<Vec<_>>(), vec!["CPU", "MEMORY", "NETWORK", "DISK"]);
        assert_eq!(c[0].a.len(), 2);
        assert!(note.starts_with("3 processes"));
    }
}

#[cfg(test)]
mod gpui_tests {
    use super::{ent, open_form, rd, test_ui};
    use crundi_widgets as w;
    use serde_json::json;

    // H8
    #[gpui::test]
    fn a_public_forward_asks_first(cx: &mut gpui::TestAppContext) {
        let f = crate::homepool::testkit::Fake::start(|_, _| json!({ "ok": true, "forward": { "host": "web", "url": "https://web.example.com" } }));
        let cx = crate::homepool::testkit::window(cx, &f);
        let go = |public: &str, cx: &mut gpui::VisualTestContext| {
            cx.update(|window, cx| {
                ent(cx).update(cx, |s, cx| s.ensure_inputs(window, cx));
                open_form("any", window, cx);
            });
            cx.run_until_parked();
            cx.update(|window, cx| {
                for (name, args) in [("docker-fwd-fill", vec!["web", "0", public, "false", "3000"]), ("docker-fwd-create", vec![])] {
                    test_ui(name, &args.iter().map(|a| a.to_string()).collect::<Vec<_>>(), window, cx);
                }
            });
            cx.run_until_parked();
        };
        go("true", cx);
        assert!(f.posts("/api/forwards").is_empty(), "nothing is made before the answer");
        let ask = cx.update(|_, cx| w::ask_props(cx));
        assert_eq!((&ask["title"], &ask["ok"], &ask["danger"]), (&json!("Publish web?"), &json!("Publish"), &json!(true)));
        // The answer comes while the screen itself is being changed.
        let answer = |yes: bool, cx: &mut gpui::VisualTestContext| {
            cx.update(|window, cx| ent(cx).update(cx, |_, cx| { w::ask_answer(yes, None, window, cx); }));
            cx.run_until_parked();
        };
        answer(false, cx);
        assert!(f.posts("/api/forwards").is_empty());
        assert_eq!(cx.update(|_, cx| rd(cx, |s| s.form.clone())), Some("any".into()), "the form stays");
        go("true", cx);
        answer(true, cx);
        assert_eq!(f.posts("/api/forwards").len(), 1);
        assert_eq!(f.posts("/api/forwards")[0]["public"], true);
        // A private one is made at once.
        go("false", cx);
        assert_eq!(f.posts("/api/forwards").len(), 2);
    }
}
