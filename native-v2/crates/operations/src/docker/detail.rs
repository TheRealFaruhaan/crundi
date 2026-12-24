//! One container's detail.

use super::*;

pub(super) fn open_detail(id: &str, cx: &mut App) {
    if id.is_empty() { return; }
    close_detail(cx);
    upd(cx, |s| { s.form = None; s.labels_open = false; s.detail = Some(Detail { id: id.into(), tab: "overview".into(), ..Default::default() }); });
    let want = id.to_string();
    get(cx, format!("/api/docker/containers/detail?id={}", kit::enc(id)), move |r, cx| {
        if !rd(cx, |s| s.detail.as_ref().is_some_and(|d| d.id == want && !d.loaded)) { return; }
        upd(cx, |s| {
            let dt = s.detail.as_mut().unwrap();
            match r {
                Err(e) => dt.error = eo(&e, "Could not open it"),
                Ok(d) => { dt.id = ss(&d["container"], "id"); dt.data = d; dt.loaded = true; }
            }
        });
        if rd(cx, |s| s.detail.as_ref().is_some_and(|d| d.loaded)) {
            let tab = rd(cx, |s| s.detail.as_ref().map(|d| d.tab.clone()).unwrap_or_default());
            select_tab(&tab, cx);
            load_forwards(false, cx);
        }
        schedule(cx);
    });
}

pub(super) fn close_detail(cx: &mut App) {
    if rd(cx, |s| s.detail.is_none()) { return; }
    stop_logs(cx);
    close_shell(cx);
    upd(cx, |s| { s.stats_timer = None; s.detail = None; });
}

pub(super) fn back(window: &mut Window, cx: &mut App) {
    let v = rd(cx, |s| s.view.clone());
    set_view(&v, window, cx);
}

pub(super) fn select_tab(tab: &str, cx: &mut App) {
    let Some((log_ref, shell_ref)) = upd(cx, |s| s.detail.as_mut().map(|d| { d.tab = tab.to_string(); (d.log_ref.is_some(), d.shell_ref.is_some()) })) else { return };
    if tab == "logs" && !log_ref { follow_logs(cx); }
    if tab == "stats" { start_stats(cx); } else { upd(cx, |s| s.stats_timer = None); }
    if tab == "shell" && !shell_ref { open_shell(cx); }
}

pub(super) fn refresh_head(force: bool, cx: &mut App) { refresh_head_then(force, cx, |_| {}); }
pub(super) fn refresh_head_then(force: bool, cx: &mut App, then: impl FnOnce(&mut App) + 'static) {
    if !rd(cx, |s| s.detail.as_ref().is_some_and(|d| d.loaded && (force || d.prompt.is_empty()))) { return; }
    let id = rd(cx, |s| s.detail.as_ref().unwrap().id.clone());
    get(cx, "/api/docker/containers".into(), move |r, cx| {
        let Ok(d) = r else { return };
        if rd(cx, |s| !s.detail.as_ref().is_some_and(|x| x.id == id)) { return; }
        let c = arr(&d, "containers").into_iter().find(|x| ss(x, "id") == id || ss(x, "fullId") == id).cloned();
        let Some(c) = c else {
            let name = rd(cx, |s| ss(&s.detail.as_ref().unwrap().data["container"], "name"));
            kit::info(cx, &format!("{} is gone", if name.is_empty() { "The container".into() } else { name }));
            kit::with_window(cx, |window, cx| set_view("containers", window, cx));
            return;
        };
        let now = running(&c);
        let (was, tab, shell) = upd(cx, |s| {
            let dt = s.detail.as_mut().unwrap();
            let was = running(&dt.data["container"]);
            dt.data["container"] = c;
            (was, dt.tab.clone(), dt.shell_ref.is_some())
        });
        if !was && now && tab == "shell" && !shell { open_shell(cx); }
        then(cx);
    });
}

pub(super) fn open_prompt(kind: &str, window: &mut Window, cx: &mut App) {
    let (name, input) = upd(cx, |s| {
        let name = match s.detail.as_mut() { Some(d) => { d.prompt = kind.to_string(); ss(&d.data["container"], "name") } None => String::new() };
        if kind == "remove" { s.rmvol = false; s.rmforce = true; }
        (name, s.inputs.as_ref().map(|i| i.newname.clone()))
    });
    if kind == "rename" {
        kit::set_value(&input, &name, window, cx);
        if let Some(i) = input { i.update(cx, |s, cx| { s.focus(window, cx); s.select_all(window, cx); }); }
    }
}

pub(super) fn rename_do(cx: &mut App) {
    let input = rd(cx, |s| s.inputs.as_ref().map(|i| i.newname.clone()));
    let name = kit::value(&input, cx).trim().to_string();
    let Some(id) = rd(cx, |s| s.detail.as_ref().map(|d| d.id.clone())) else { return };
    post(cx, "/api/docker/containers/rename", json!({ "id": id, "name": name }), |r, cx| match r {
        Err(e) => kit::err(cx, &eo(&e, "Could not rename it")),
        Ok(d) => {
            kit::ok(cx, &format!("Renamed to {}", ss(&d, "name")));
            upd(cx, |s| if let Some(d) = s.detail.as_mut() { d.prompt.clear(); });
            refresh_head(true, cx);
        }
    });
}

pub(super) fn remove_do(cx: &mut App) {
    let Some((id, live, vol, force)) = rd(cx, |s| s.detail.as_ref().map(|d| { let c = &d.data["container"]; (d.id.clone(), running(c) || ss(c, "state") == "paused", s.rmvol, s.rmforce) })) else { return };
    post(cx, "/api/docker/containers/remove", json!({ "id": id, "volumes": vol, "force": live && force }), |r, cx| match r {
        Err(e) => kit::err(cx, &eo(&e, "Could not remove it")),
        Ok(d) => { kit::ok(cx, &format!("Removed {}", ss(&d, "name"))); kit::with_window(cx, |window, cx| set_view("containers", window, cx)); }
    });
}

pub(super) struct Act { pub(super) verb: &'static str, pub(super) label: &'static str, pub(super) arm: String, pub(super) kind: &'static str }
pub(super) struct Port { pub(super) port: String, pub(super) k: String, pub(super) v: String, pub(super) fwds: Vec<Chip>, pub(super) btn: &'static str }
pub(super) fn detail_acts(c: &Value) -> Vec<Act> {
    let a = |verb, label, arm: String, kind| Act { verb, label, arm, kind };
    let name = ss(c, "name");
    match ss(c, "state").as_str() {
        "running" => vec![a("stop", "Stop", format!("Stop {name}?"), "danger"), a("restart", "Restart", String::new(), ""), a("pause", "Pause", String::new(), ""), a("kill", "Kill", "Kill it now?".into(), "danger")],
        "paused" => vec![a("unpause", "Resume", String::new(), ""), a("stop", "Stop", format!("Stop {name}?"), "danger")],
        _ => vec![a("start", "Start", String::new(), "primary")],
    }
}

/// The overview's sections: state, runs, networks, mounts, environment (with hidden), labels.
pub(super) fn overview_rows(o: &Value) -> [Vec<(String, String, bool)>; 6] {
    let rows = |r: Vec<(&str, String)>| r.into_iter().filter(|(_, v)| !v.is_empty()).map(|(k, v)| (k.to_string(), v, false)).collect::<Vec<_>>();
    let state = ss(o, "state");
    let live = state == "running" || state == "paused";
    let health = ss(o, "health");
    let (project, service) = (ss(o, "project"), ss(o, "service"));
    let rp = ss(o, "restartPolicy");
    let st = rows(vec![
        ("Status", format!("{state}{}", if health.is_empty() { String::new() } else { format!(" ({health})") })),
        ("Started", if live { fmt::when(o.get("startedAt").unwrap_or(&Value::Null)) } else { String::new() }),
        ("Finished", if !live { fmt::when(o.get("finishedAt").unwrap_or(&Value::Null)) } else { String::new() }),
        ("Exit code", if state == "exited" { format!("{}{}", ss(o, "exitCode"), if t(o, "oomKilled") { " (out of memory)" } else { "" }) } else { String::new() }),
        ("Error", ss(o, "error")),
        ("Restarts", ss(o, "restartCount")),
        ("Restart policy", if rp.is_empty() { "no".into() } else { rp }),
        ("Created", fmt::when(o.get("created").unwrap_or(&Value::Null))),
    ]);
    let runs = rows(vec![
        ("Image", ss(o, "image")),
        ("Image id", ss(o, "imageId").replace("sha256:", "").chars().take(12).collect()),
        ("Entrypoint", ss(o, "entrypoint")), ("Command", ss(o, "cmd")), ("Working dir", ss(o, "workingDir")),
        ("User", ss(o, "user")), ("Hostname", ss(o, "hostname")),
        ("Compose", if project.is_empty() { String::new() } else { format!("{project}{}", if service.is_empty() { String::new() } else { format!(" / {service}") }) }),
        ("Id", ss(o, "id")),
    ]);
    let nets = arr(o, "networks").iter().map(|n| { let ip = ss(n, "ip"); let gw = ss(n, "gateway"); (ss(n, "name"), format!("{}{}", if ip.is_empty() { "no address".into() } else { ip }, if gw.is_empty() { String::new() } else { format!("  via {gw}") }), false) }).collect();
    let mounts = arr(o, "mounts").iter().map(|m| {
        let name = ss(m, "name");
        let what = if ss(m, "type") == "volume" { format!("volume {}", if name.chars().count() > 40 { format!("{}\u{2026}", name.chars().take(12).collect::<String>()) } else { name }) } else { ss(m, "source") };
        (ss(m, "destination"), format!("{what}{}", if t(m, "rw") { "" } else { "  (read-only)" }), false)
    }).collect();
    let env = arr(o, "env").iter().map(|e| { let hid = t(e, "hidden"); (ss(e, "key"), if hid { "hidden".into() } else { ss(e, "value") }, hid) }).collect();
    let mut labels: Vec<(String, String, bool)> = o.get("labels").and_then(|l| l.as_object()).map(|m| m.iter().map(|(k, v)| (k.clone(), v.as_str().unwrap_or("").to_string(), false)).collect()).unwrap_or_default();
    labels.sort();
    [st, runs, nets, mounts, env, labels]
}

pub(super) fn ports(ov: &Value, fwd_list: Option<&Vec<Value>>) -> Vec<Port> {
    arr(ov, "ports").iter().map(|pt| {
        let public = ss(pt, "public");
        let has = !public.is_empty() && public != "0";
        let ip = ss(pt, "ip");
        let fwds: Vec<Chip> = if has { fwd_list.map(|l| l.iter().filter(|f| ss(f, "port") == public).map(fwd_chip).collect()).unwrap_or_default() } else { vec![] };
        Port {
            port: if has { public.clone() } else { "x".into() },
            k: format!("{}/{}", ss(pt, "private"), ss(pt, "type")),
            v: if has { format!("{}:{public}", if ip.is_empty() { "0.0.0.0".into() } else { ip }) } else { "not published".into() },
            btn: if has { if fwds.is_empty() { "Add forward" } else { "Another" } } else { "" },
            fwds,
        }
    }).collect()
}

pub(super) fn inspect_text(cx: &mut App) -> String {
    rd(cx, |s| s.detail.as_ref().map(|d| serde_json::to_string_pretty(&d.data["inspect"]).unwrap_or_default()).unwrap_or_default())
}

impl Docker {
    pub(super) fn render_overview(&self, d: &Detail) -> Div {
        let ov = &d.data["overview"];
        let [st, runs, nets, mounts, env, labels] = overview_rows(ov);
        let sec = |title: &str, rows: &[(String, String, bool)], none: &'static str| {
            let s = dk_sec(title).flex_1().min_w_0();
            if rows.is_empty() && !none.is_empty() { s.child(quiet(none)) } else { s.children(rows.iter().map(|(k, v, h)| dk_kv(k, v, *h))) }
        };
        let mut ports_sec = dk_sec("PORTS").flex_1().min_w_0();
        let ps = ports(ov, self.fwd_list.as_ref());
        if ps.is_empty() { ports_sec = ports_sec.child(quiet("No ports.")); }
        for (i, p) in ps.iter().enumerate() {
            if i > 0 { ports_sec = ports_sec.child(w::rule()); }
            let port = p.port.clone();
            ports_sec = ports_sec.child(div().flex().items_center().gap(T::SP_10)
                .child(div().flex_none().w(T::SP_48 + T::SP_40).text_size(T::TEXT_12).text_color(T::text_muted()).child(p.k.clone()))
                .child(div().flex_1().min_w_0().truncate().font_family(T::MONO).text_size(T::TEXT_12).text_color(T::text()).child(p.v.clone()))
                .children(p.fwds.iter().enumerate().map(|(j, c)| chip_el(("dk-port-fwd", i * 16 + j), c)))
                .when(!p.btn.is_empty(), |x| x.child(w::button(("dk-port-add", i), p.btn).icon(IconName::Plus).on_click(move |_, window, cx| open_form(&port, window, cx)))));
            if self.form.as_deref() == Some(p.port.as_str()) { ports_sec = ports_sec.child(self.render_form(false)); }
        }
        let has_hidden = env.iter().any(|x| x.2);
        let mut page = div().flex().flex_col().gap(T::SP_12)
            .child(div().flex().gap(T::SP_12).child(sec("STATE", &st, "")).child(sec("RUNS", &runs, "")))
            .child(div().flex().gap(T::SP_12).child(ports_sec).child(sec("NETWORKS", &nets, "Not on any network.")))
            .child(sec("MOUNTS", &mounts, "No mounts."))
            .child(sec("ENVIRONMENT", &env, "None.").when(has_hidden, |x| x.child(quiet("Values that look like secrets are hidden here. Inspect shows everything."))));
        if !labels.is_empty() {
            let open = self.labels_open;
            page = page.child(dk_sec("")
                .child(div().id("dk-labels").flex().items_center().gap(T::SP_6).cursor_pointer().text_size(T::TEXT_12).text_color(T::text_secondary())
                    .child(w::icon(if open { IconName::ChevronDown } else { IconName::ChevronRight }, T::ICON_SM))
                    .child(format!("Labels ({})", labels.len()))
                    .on_click(|_, _, cx| upd(cx, |s| s.labels_open = !s.labels_open)))
                .when(open, |x| x.children(labels.iter().map(|(k, v, _)| dk_kv(k, v, false)))));
        }
        page
    }

    pub(super) fn render_detail(&mut self, cx: &mut Context<Self>) -> Div {
        let Some(d) = &self.detail else { return div() };
        let c = d.data["container"].clone();
        let (state, name, sub, dot) = if !d.loaded {
            (if d.error.is_empty() { "loading" } else { "error" }, d.id.clone(), String::new(), String::new())
        } else {
            let p = ss(&c, "project");
            ("data", ss(&c, "name"), format!("{} \u{b7} {}{}", ss(&c, "image"), ss(&c, "status"), if p.is_empty() { String::new() } else { format!(" \u{b7} {p}") }), fmt::state_key(&c))
        };
        let mut head = div().flex().flex_none().items_center().gap(T::SP_10).px(T::SP_16).py(T::SP_8).min_h(T::CONTROL + T::SP_16).border_b_1().border_color(T::border())
            .child(w::icon_button("dk-back", IconName::ChevronLeft, "Back").on_click(|_, window, cx| back(window, cx)))
            .child(div().flex().flex_col().flex_1().min_w_0().gap(T::SP_2)
                .child(div().flex().items_center().gap(T::SP_8).when(!dot.is_empty(), |x| x.child(dk_dot(&dot)))
                    .child(div().truncate().text_size(T::TEXT_16).font_weight(T::W_SEMIBOLD).text_color(T::text()).child(name.clone())))
                .when(!sub.is_empty(), |x| x.child(mono_sub(sub))));
        if state == "data" {
            for (i, a) in detail_acts(&c).into_iter().enumerate() {
                let verb = a.verb;
                let icon = match verb { "stop" => IconName::Square, "restart" => IconName::RotateCcw, "pause" => IconName::Pause, "kill" => IconName::Zap, _ => IconName::Play };
                head = head.child(w::arm_button(("dk-act", i), a.label, Some(icon), a.arm, move |_, cx| container_verb("", verb, cx)).look(a.kind));
            }
            head = head.child(w::button("dk-rename", "Rename").icon(IconName::Pencil).on_click(|_, window, cx| open_prompt("rename", window, cx)))
                .child(w::danger("dk-remove", "Remove").icon(IconName::Trash).on_click(|_, window, cx| open_prompt("remove", window, cx)));
        }
        let mut out = div().flex().flex_col().flex_1().min_w_0().min_h_0().child(head);
        if state == "loading" { return out.child(div().p(T::SP_16).child(quiet("Loading\u{2026}"))); }
        if state == "error" { return out.child(div().p(T::SP_16).child(quiet(d.error.clone()))); }
        // Rename / remove: inline under the head (.dk-prompt).
        if !d.prompt.is_empty() {
            let mut pr = div().flex().flex_none().items_center().gap(T::SP_8).px(T::SP_16).py(T::SP_8).bg(T::bg_secondary()).border_b_1().border_color(T::border())
                .on_key_down(|e: &KeyDownEvent, window, cx| if e.keystroke.key == "escape" { open_prompt("", window, cx); });
            if d.prompt == "rename" {
                pr = pr.child(div().text_size(T::TEXT_13).text_color(T::text()).child("New name"))
                    .children(self.inputs.as_ref().map(|i| div().flex_1().min_w_0().child(w::input(&i.newname))))
                    .child(w::primary("dk-rename-do", "Rename").on_click(|_, _, cx| rename_do(cx)));
            } else {
                let force_shown = running(&c) || ss(&c, "state") == "paused";
                pr = pr.child(div().text_size(T::TEXT_13).text_color(T::text()).child(format!("Remove {name}? This cannot be undone.")))
                    .child(w::check("dk-rmvol", "Also its anonymous volumes", self.rmvol, |on, _, cx| { let on = *on; upd(cx, |s| s.rmvol = on); }))
                    .when(force_shown, |x| x.child(w::check("dk-rmforce", "Stop it first", self.rmforce, |on, _, cx| { let on = *on; upd(cx, |s| s.rmforce = on); })))
                    .child(div().flex_1().min_w_0())
                    .child(w::danger("dk-remove-do", "Remove").icon(IconName::Trash).on_click(|_, _, cx| remove_do(cx)));
            }
            out = out.child(pr.child(w::button("dk-prompt-cancel", "Cancel").on_click(|_, window, cx| open_prompt("", window, cx))));
        }
        let tab = d.tab.clone();
        out = out.child(div().flex().flex_none().items_end().gap(T::SP_2).pl(T::SP_10).h(T::CONTROL + T::SP_4).border_b_1().border_color(T::border())
            .children(TABS.iter().map(|(k, l)| {
                let on = tab == *k;
                let k = *k;
                div().id(SharedString::from(format!("dk-tab-{k}"))).flex().items_center().h_full().px(T::SP_12).cursor_pointer().text_size(T::TEXT_13)
                    .text_color(if on { T::text() } else { T::text_secondary() }).hover(|d| d.text_color(T::text()))
                    .border_b_2().border_color(if on { T::accent() } else { gpui::transparent_black() })
                    .child(*l).on_click(move |_, _, cx| select_tab(k, cx))
            })));
        let body = match tab.as_str() {
            "logs" => self.render_logs(cx),
            _ => {
                let d = self.detail.as_ref().unwrap();
                match tab.as_str() {
                    "stats" => div().id("dk-stats").flex_1().min_w_0().min_h_0().overflow_y_scroll().p(T::SP_16).child(self.render_stats(d)).into_any_element().into_div(),
                    "shell" => self.render_shell(d),
                    "inspect" => {
                        let text = serde_json::to_string_pretty(&d.data["inspect"]).unwrap_or_default();
                        div().flex().flex_col().flex_1().min_w_0().min_h_0()
                            .child(div().flex().flex_none().justify_end().items_center().px(T::SP_12).h(T::CONTROL + T::SP_8).border_b_1().border_color(T::border_subtle())
                                .child(w::button("dk-inspect-copy", "Copy JSON").icon(IconName::Copy).on_click(|_, _, cx| { let t = inspect_text(cx); copy(cx, &t); })))
                            .child(div().id("dk-inspect").flex_1().min_w_0().min_h_0().overflow_scroll().bg(T::bg()).px(T::SP_16).py(T::SP_12)
                                .font_family(T::MONO).text_size(T::TEXT_12).text_color(T::text_secondary()).whitespace_nowrap().child(text))
                    }
                    _ => div().id("dk-overview").flex_1().min_w_0().min_h_0().overflow_y_scroll().p(T::SP_16).child(self.render_overview(d)).into_any_element().into_div(),
                }
            }
        };
        out.child(body)
    }
}
