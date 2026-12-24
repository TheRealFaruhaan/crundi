//! The screen: a card for every service, the forwards under them.

use super::*;

/// One card, everything worded (the Slint OpsSvcCard).
#[derive(Clone, Debug, Default, PartialEq)]
pub(super) struct Card {
    pub(super) key: String, pub(super) name: String, pub(super) status: String, pub(super) tone: String, pub(super) running: bool, pub(super) command: String, pub(super) uptime: String,
    pub(super) stats: bool, pub(super) cpu: String, pub(super) cpu_tone: String, pub(super) cpu_hist: Vec<f64>, pub(super) cpu_max: f64, pub(super) mem: String, pub(super) mem_hist: Vec<f64>, pub(super) mem_max: f64, pub(super) badge: String,
    pub(super) tunnel_btn: bool, pub(super) expose: bool, pub(super) port_label: String, pub(super) mode: usize,
    pub(super) link: String, pub(super) public: bool, pub(super) state_word: String, pub(super) state_tone: String, pub(super) fwd_host: String,
    pub(super) editing: bool, pub(super) edit_prefix: String, pub(super) edit_suffix: String, pub(super) edit_public: bool,
    pub(super) logs_open: bool, pub(super) logs: String,
}

pub(super) fn card(x: &Value, forwards: &[Value], opts: Option<&Value>, stats: Option<&Value>, edit: Option<&Edit>, logs: Option<&String>) -> Card {
    let key = s(x, "key");
    let status = s(x, "status");
    let running = status == "running";
    let tone = if running { "running" } else if status == "error" { "error" } else { "" };
    let t_port = port_of(x, "tunnelPort");
    let t_enabled = t(x, "tunnelEnabled");
    let t_status = s(x, "tunnelStatus");
    let fwd = forward_for(forwards, t_port);
    let mode = fwd.map(|f| s(f, "mode")).unwrap_or_else(|| if t_enabled { "tunnel".into() } else { String::new() });
    let mut c = Card {
        key: key.clone(),
        name: { let n = s(x, "name"); if n.is_empty() { key.clone() } else { n } },
        status: status.to_uppercase(),
        tone: tone.into(),
        running,
        command: s(x, "command"),
        uptime: { let u = s(x, "uptime"); if u.is_empty() { String::new() } else { format!("\u{b7} up {u}") } },
        tunnel_btn: !(t_port > 0 || t_enabled),
        expose: t_port > 0 || t_enabled || fwd.is_some(),
        port_label: if t_port > 0 { format!("Port {t_port}") } else { "Set port".into() },
        mode: mode_index(&mode),
        ..Default::default()
    };
    // The usage strip: the listing's numbers, the poll's where it has the service.
    if running {
        let mut st = json!({ "cpuPct": x.get("cpuPct"), "memory": x.get("memory"), "pid": x.get("pid"), "containers": x.get("containers") });
        if let Some(p) = stats.and_then(|m| m.get(&key)).and_then(|p| p.as_object()) {
            for (k, v) in p { st[k] = v.clone(); }
        }
        let cpu = opt_num(&st, "cpuPct");
        c.stats = true;
        c.cpu_hist = nums(st.get("cpuHistory"));
        c.cpu_max = max_of(&c.cpu_hist, 100.0);
        c.mem_hist = nums(st.get("memHistory"));
        c.mem_max = max_of(&c.mem_hist, 0.0) * 1.25;
        c.cpu = fmt_pct(cpu);
        c.cpu_tone = level(cpu.unwrap_or(0.0)).into();
        c.mem = fmt_bytes(opt_num(&st, "memory"));
        c.badge = match st.get("containers").and_then(|x| x.as_array()) {
            Some(a) if a.is_empty() => "no containers".into(),
            Some(a) => format!("{} {}", a.len(), if a.len() == 1 { "container" } else { "containers" }),
            None if t(&st, "pid") => format!("pid {}", s(&st, "pid")),
            None => String::new(),
        };
    }
    // The exposure row's address or state word.
    if let Some(f) = fwd {
        c.link = s(f, "url");
        c.public = t(f, "public");
        c.fwd_host = s(f, "host");
    } else if t_enabled && t_status == "active" && !s(x, "tunnelUrl").is_empty() {
        c.link = s(x, "tunnelUrl");
    } else {
        let (w, tn) = if t_enabled && t_status == "connecting" { ("starting…", "warn") }
            else if t_enabled && t_status == "error" { ("error", "error") }
            else if t_enabled { ("idle", "") } else { ("off", "") };
        c.state_word = w.into();
        c.state_tone = tn.into();
    }
    if let Some(e) = edit.filter(|e| e.key == key && c.expose) {
        let (_, dom) = sub_domain(opts);
        c.editing = true;
        c.edit_prefix = if e.mode == "path" { "/tunnel/" } else { "" }.into();
        c.edit_suffix = if e.mode == "subdomain" { format!(".{dom}") } else { "/".into() };
        c.edit_public = e.public;
    }
    if let Some(l) = logs { c.logs_open = true; c.logs = l.clone(); }
    c
}

impl Services {
    pub(super) fn ensure_inputs(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.edit_name.is_some() { return; }
        let ph = ["Service name", "Command (e.g. npm run dev)", "Working directory (optional)", "Stop command (optional, e.g. docker compose down)", "Tunnel port (optional) \u{2014} expose via Cloudflare"];
        for (i, p) in ph.iter().enumerate() { self.reg[i] = Some(kit::input(window, cx, p)); }
        // (The web's name box has no keys of its own: Save and Cancel only.)
        self.edit_name = Some(kit::input(window, cx, "name"));
    }

    pub(super) fn project_services(&self, project: &str) -> Vec<&Value> {
        self.services.iter().filter(|x| project.is_empty() || s(x, "alias") == project).collect()
    }

    pub(super) fn cards(&self, project: &str) -> Vec<Card> {
        self.project_services(project).into_iter().map(|x| {
            let key = s(x, "key");
            card(x, &self.forwards, self.opts.as_ref(), self.stats.as_ref(), self.edit.as_ref(), self.logs.get(&key))
        }).collect()
    }
}

// ─── Drawing ───

pub(super) fn tone_fg(t: &str) -> Hsla { match t { "ok" | "running" => T::green(), "warn" => T::yellow(), "error" => T::red(), _ => T::text_muted() } }
pub(super) fn tone_bg(t: &str) -> Hsla { match t { "ok" | "running" => T::green_dim(), "warn" => T::yellow_dim(), "error" => T::red_dim(), _ => T::bg_tertiary() } }

pub(super) fn mono_muted(text: impl Into<SharedString>) -> Div {
    div().flex_none().font_family(T::MONO).text_size(T::TEXT_11).text_color(T::text_muted()).child(text.into())
}

/// An address that opens in the browser (.tunnel-link).
pub(super) fn link(id: impl Into<ElementId>, url: String) -> Stateful<Div> {
    let u = url.clone();
    div().id(id).min_w(T::SP_48).truncate().text_size(T::TEXT_12).text_color(T::accent()).cursor_pointer()
        .hover(|d| d.text_color(T::accent_hover()))
        .child(url)
        .on_click(move |_, _, cx| open_url(&u, cx))
}

/// One readout of the usage strip (.stat-cell): the label, the value, the sparkline.
pub(super) fn stat_cell(label: &'static str, value: String, vals: &[f64], max: f64, stroke: Hsla, fill: Hsla) -> Div {
    div().flex().flex_1().min_w_0().items_center().gap(T::SP_8)
        .child(div().text_size(T::TEXT_10).font_weight(T::W_BOLD).text_color(T::text_muted()).child(label))
        .child(div().min_w(T::SERVICES_VALUE_W).font_family(T::MONO).text_size(T::TEXT_12).text_color(T::text()).child(value))
        .child(div().flex_1().min_w_0().min_w(T::SP_32 + T::SP_4).h(T::SERVICES_SPARK_H)
            .child(w::spark(vec![w::Series { values: vals.iter().map(|v| *v as f32).collect(), max: max as f32, stroke, fill }], 0, None).size_full()))
}

pub(super) fn card_view(i: usize, c: &Card, edit_input: Option<&Entity<w::InputState>>, scroll: Option<ScrollHandle>) -> AnyElement {
    let key = c.key.clone();
    let k = |s: &str| (SharedString::from(format!("svc-{s}-{}", c.key)), i);
    let mut body = w::card().id(("svc-card", i)).p(T::SP_12).gap(T::SP_8)
        // The head.
        .child(div().flex().items_center().gap(T::SP_8)
            .child(w::dot(match c.tone.as_str() { "running" => T::green(), "error" => T::red(), _ => T::text_muted() }))
            .child(div().flex_1().min_w_0().truncate().text_size(T::TEXT_14).font_weight(T::W_SEMIBOLD).text_color(T::text()).child(c.name.clone()))
            .child(w::tag(c.status.clone(), &c.tone)))
        // The command and uptime.
        .child(div().flex().gap(T::SP_4).font_family(T::MONO).text_size(T::TEXT_12)
            .child(div().min_w_0().truncate().text_color(T::text_muted()).child(c.command.clone()))
            .when(!c.uptime.is_empty(), |d| d.child(div().flex_none().text_color(T::text_secondary()).child(c.uptime.clone()))));
    if c.stats {
        body = body.child(div().flex().items_center().gap(T::SP_16).px(T::SP_10).py(T::SP_8).rounded(T::R_CONTROL)
            .bg(T::bg()).border_1().border_color(T::border_subtle())
            .child(stat_cell("CPU", c.cpu.clone(), &c.cpu_hist, c.cpu_max, tone_fg(&c.cpu_tone), tone_bg(&c.cpu_tone)))
            .child(stat_cell("MEMORY", c.mem.clone(), &c.mem_hist, c.mem_max, T::sky(), T::sky_dim()))
            .when(!c.badge.is_empty(), |d| d.child(mono_muted(c.badge.clone()))));
    }
    // The actions.
    let a = |verb: &'static str| { let key = key.clone(); move |_: &ClickEvent, window: &mut Window, cx: &mut App| act(&key, verb, window, cx) };
    let mut row = div().flex().items_center().gap(T::SP_6);
    if c.running {
        row = row.child(w::button(k("stop"), "Stop").icon(IconName::Square).on_click(a("stop")))
            .child(w::button(k("restart"), "Restart").icon(IconName::RefreshCw).on_click(a("restart")));
    } else {
        row = row.child(w::primary(k("start"), "Start").icon(IconName::Play).on_click(a("start")));
    }
    row = row.child(w::button(k("logs"), "Logs").icon(IconName::FileText).on_click(a("logs")));
    if c.tunnel_btn { row = row.child(w::button(k("tunnel"), "Tunnel").icon(IconName::Globe).on_click(a("port"))); }
    row = row.child(w::danger(k("delete"), "Delete").icon(IconName::Trash).on_click(a("delete")));
    body = body.child(row);
    // The exposure row and the naming form.
    if c.expose {
        let kk = key.clone();
        let mut ex = div().flex().items_center().gap(T::SP_6)
            .child(div().flex_none().text_color(T::text_muted()).child(w::icon(IconName::Globe, T::ICON_MD)))
            .child(w::button(k("port"), c.port_label.clone()).on_click(a("port")))
            .child(w::segmented("svc-expose", &["Off", "Tunnel", "Subdomain", "Path"], c.mode, move |i, window, cx| expose(&kk, *i, window, cx)));
        if !c.link.is_empty() {
            ex = ex.child(link(k("link"), c.link.clone()).flex_shrink_1());
            if c.public { ex = ex.child(w::tag("PUBLIC", "warn")); }
        } else {
            ex = ex.child(mono_muted(c.state_word.clone()).text_color(if c.state_tone.is_empty() { T::text_muted() } else { tone_fg(&c.state_tone) }));
        }
        if !c.fwd_host.is_empty() {
            let h = c.fwd_host.clone();
            ex = ex.child(w::icon_button(k("fwd-rm"), IconName::Trash, "Remove this forward").on_click(move |_, _, cx| remove_forward(&h, cx)));
        }
        body = body.child(w::rule()).child(ex);
        if let (true, Some(input)) = (c.editing, edit_input) {
            let (sk, pk) = (key.clone(), key.clone());
            body = body.child(div().flex().flex_col().gap(T::SP_8)
                .child(div().flex_none().h(px(1.)).w_full().bg(T::border()))
                .child(div().flex().items_center().gap(T::SP_8)
                    .when(!c.edit_prefix.is_empty(), |d| d.child(mono_muted(c.edit_prefix.clone())))
                    .child(div().flex_1().min_w_0().min_w(T::SP_48 + T::SP_40).child(w::input(input)))
                    .child(mono_muted(c.edit_suffix.clone()))
                    .child(w::primary(k("save"), "Save").icon(IconName::Check).on_click(move |_, window, cx| save_expose(&sk, window, cx)))
                    .child(w::button(k("cancel"), "Cancel").on_click(|_, _, cx| { upd(cx, |st, _| st.edit = None); })))
                .child(w::check(k("public"), "Public \u{2014} reachable without signing in to Crundi", c.edit_public, move |on, _, cx| {
                    let on = *on;
                    upd(cx, |st, _| if let Some(e) = st.edit.as_mut().filter(|e| e.key == pk) { e.public = on; });
                })));
        }
    }
    if c.logs_open {
        let sh = scroll.unwrap_or_default();
        body = body.child(div().id(k("logs")).max_h(T::SERVICES_LOGS_H).overflow_y_scroll().track_scroll(&sh)
            .p(T::SP_10).rounded(T::R_CONTROL).bg(T::bg()).border_1().border_color(T::border())
            .font_family(T::MONO).text_size(T::TEXT_11).text_color(T::text_muted())
            .child(c.logs.clone()));
    }
    body.into_any_element()
}

impl Render for Services {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("services");
        self.ensure_inputs(window, cx);
        let project = self.project.clone();
        let cards = self.cards(&project);
        let mut page = w::page("services-page")
            .child(w::title_bar(if project.is_empty() { "Services \u{b7} all projects" } else { "Services" })
                .child(w::primary("svc-register", "Register service").icon(IconName::Plus).on_click(|_, window, cx| register_open(window, cx))));
        if self.reg_open {
            let mut form = w::card().p(T::SP_12).gap(T::SP_8)
                .child(div().text_size(T::TEXT_13).font_weight(T::W_SEMIBOLD).text_color(T::text()).child("Register a service"));
            for i in self.reg.iter().flatten() { form = form.child(w::input(i).font_family(T::MONO)); }  // .svc-reg-input: mono
            form = form.child(div().flex().gap(T::SP_6)
                .child(w::primary("svc-reg-ok", "Register").icon(IconName::Check).on_click(|_, _, cx| register_submit(cx)))
                .child(w::button("svc-reg-cancel", "Cancel").on_click(|_, _, cx| register_cancel(cx))));
            page = page.child(form);
        }
        // A failed load never reads as "nothing registered": the error with Retry instead.
        if !self.error.is_empty() && (!self.loaded || cards.is_empty()) {
            page = page.child(w::error_state("svc-retry", self.error.clone(), |_, _, cx| load(cx)));
        } else if self.loading && !self.loaded {
            page = page.child(w::loading("Loading\u{2026}"));
        } else if self.loaded && cards.is_empty() {
            // .services-empty: centred in the page, the icon faint and large.
            page = page.child(w::empty_icon(IconName::Server, if project.is_empty() { "No services registered" } else { "No services registered for this project" }));
        }
        for (i, c) in cards.iter().enumerate() {
            page = page.child(card_view(i, c, self.edit_name.as_ref(), self.log_scroll.get(&c.key).cloned()));
        }
        let others = other_forwards(&self.services, &self.forwards, &project);
        if !others.is_empty() {
            let al = self.aliases.clone();
            let mut items: Vec<SharedString> = vec!["No project".into()];
            items.extend(al.iter().map(|a| SharedString::from(a.clone())));
            let mut b = div().flex().flex_col().gap(T::SP_4).px(T::SP_10).py(T::SP_8).rounded(T::R_CONTROL).border_1().border_color(T::border())
                .child(div().text_size(T::TEXT_12).font_weight(T::W_SEMIBOLD).text_color(T::text_secondary()).child("Other forwards"))
                .child(div().text_size(T::TEXT_11).text_color(T::text_muted()).child("Not linked to a service. Pick the project each one serves: outside collaborators on that project can open it."));
            for (i, f) in others.iter().enumerate() {
                let host = s(f, "host");
                let url = { let u = s(f, "url"); if u.is_empty() { host.clone() } else { u } };
                let p = s(f, "project");
                let on = al.iter().position(|a| *a == p).map(|i| i + 1).unwrap_or(0);
                let (h1, h2, al2) = (host.clone(), host.clone(), al.clone());
                b = b.child(w::rule()).child(div().id(("svc-other", i)).flex().items_center().gap(T::SP_6)
                    .child(link(("svc-other-link", i), url).flex_1().min_w_0())
                    .when(t(f, "public"), |d| d.child(w::tag("PUBLIC", "warn")))
                    .child(mono_muted(format!("port {}", s(f, "port"))))
                    .child(w::select(("svc-other-proj", i), items.clone(), Some(on), "No project", false, move |i, _, cx| {
                        let a = if i == 0 { String::new() } else { al2.get(i - 1).cloned().unwrap_or_default() };
                        set_forward_project(&h1, &a, cx);
                    }))
                    .child(w::icon_button(("svc-other-rm", i), IconName::Trash, "Remove this forward").on_click(move |_, _, cx| remove_forward(&h2, cx))));
            }
            page = page.child(b);
        }
        page
    }
}
