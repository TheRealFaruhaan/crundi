//! Crundi's forwards, matched to containers.

use super::*;

pub(super) fn take_forwards(list: Vec<Value>, cx: &mut App) {
    let same = rd(cx, |s| s.fwd_list.as_ref() == Some(&list));
    if same { hush(cx, |s| s.fwd_at = fmt::now_ms()); } else { upd(cx, |s| { s.fwd_list = Some(list); s.fwd_at = fmt::now_ms(); }); }
}

pub(super) fn load_forwards(force: bool, cx: &mut App) {
    let skip = hush(cx, |s| {
        if !force && s.fwd_list.is_some() && fmt::now_ms() - s.fwd_at < 15000.0 { return true; }
        s.fwd_at = fmt::now_ms();
        false
    });
    if skip { return; }
    get(cx, "/api/docker/forwards".into(), |r, cx| {
        if let Ok(d) = r { take_forwards(arr(&d, "forwards").into_iter().cloned().collect(), cx); }
    });
}

pub(super) fn open_form(port: &str, window: &mut Window, cx: &mut App) {
    let blind = port == "any";
    if !blind && rd(cx, |s| s.detail.is_none()) { return; }
    if rd(cx, |s| s.fwd_opts.is_none()) {
        let port = port.to_string();
        get(cx, "/api/forwards/options".into(), move |r, cx| {
            upd(cx, |s| s.fwd_opts = Some(r.unwrap_or_else(|_| json!({ "choices": [] }))));
            kit::with_window(cx, move |window, cx| open_form(&port, window, cx));
        });
        return;
    }
    let (opts, name) = rd(cx, |s| {
        let name = if blind { String::new() } else {
            let c = s.detail.as_ref().map(|d| d.data.get("container").cloned().unwrap_or_default()).unwrap_or_default();
            let n = ss(&c, "service");
            fmt::slug(&if n.is_empty() { ss(&c, "name") } else { n })
        };
        (s.fwd_opts.clone().unwrap_or_default(), name)
    });
    let sub = arr(&opts, "choices").into_iter().find(|c| ss(c, "id") == "subdomain" && t(c, "available")).cloned();
    let (mut labels, mut values) = (Vec::new(), Vec::new());
    if let Some(sub) = &sub {
        let dom = { let d = ss(sub, "suggestedDomain"); if d.is_empty() { ss(&opts, "domain") } else { d } };
        labels.push(format!("name.{dom}")); values.push("subdomain".to_string());
    }
    labels.push("/tunnel/name/ on this server".into()); values.push("path".into());
    let help = if blind { "Forwards 127.0.0.1 on the port you give: a container\u{2019}s published port, a dev server, anything listening on this machine.".to_string() } else { format!("Forwards 127.0.0.1:{port}.") }
        + " Private unless Public is ticked: only people signed in to Crundi can open it.";
    let inputs = upd(cx, |s| {
        s.form = Some(port.to_string()); s.form_values = values; s.form_labels = labels;
        s.form_mode = 0; s.form_public = false; s.form_watch = false; s.form_help = help;
        s.inputs.as_ref().map(|i| (i.form_name.clone(), i.form_target.clone()))
    });
    if let Some((n, tg)) = inputs {
        kit::set_value(&Some(n.clone()), &name, window, cx);
        kit::set_value(&Some(tg.clone()), "", window, cx);
        let f = if blind { tg } else { n };
        f.update(cx, |s, cx| s.focus(window, cx));
    }
}

/// Create: a Public one asks first, and the form stays as it is on Cancel.
pub(super) fn create_forward(window: &mut Window, cx: &mut App) {
    let Some(port) = rd(cx, |s| s.form.clone()) else { return };
    let blind = port == "any";
    let (name, target_txt) = { let e = ent(cx); let s = e.read(cx); s.inputs.as_ref().map(|i| (i.form_name.read(cx).value().to_string(), i.form_target.read(cx).value().to_string())).unwrap_or_default() };
    let target: i64 = if blind { target_txt.trim().parse().unwrap_or(0) } else { port.parse().unwrap_or(0) };
    if !(1..=65535).contains(&target) { kit::err(cx, "Give the port to forward, 1 to 65535"); return; }
    let (mode, public, watch, project, desc) = rd(cx, |s| {
        let (p, d) = match (&s.detail, blind) {
            (Some(d), false) => (ss(&d.data["overview"], "project"), format!("Container {}", ss(&d.data["container"], "name"))),
            _ => (String::new(), String::new()),
        };
        (s.form_values.get(s.form_mode).cloned().unwrap_or_else(|| "path".into()), s.form_public, s.form_watch, p, d)
    });
    let body = json!({ "name": name.trim(), "port": target, "mode": mode, "public": public, "project": project, "description": desc });
    if !public { send_forward(body, blind, watch, cx); return; }
    let what = match name.trim() { "" => "it".to_string(), n => n.to_lowercase() };
    w::ask_confirm(window, cx, w::Ask {
        title: format!("Publish {what}?").into(),
        message: "Anyone who knows the address reaches it without signing in to Crundi. Only do this for something that has its own sign-in.".into(),
        ok: "Publish".into(), danger: true, ..Default::default()
    }, move |yes, _, cx| {
        let body = body.clone();
        if yes { cx.defer(move |cx| send_forward(body, blind, watch, cx)); }
    });
}

pub(super) fn send_forward(body: Value, blind: bool, watch: bool, cx: &mut App) {
    post(cx, "/api/forwards", body, move |r, cx| match r {
        Err(e) => kit::err(cx, &eo(&e, "Could not create the forward")),
        Ok(d) => {
            let f = d.get("forward").cloned().unwrap_or_default();
            let host = ss(&f, "host");
            let done = move |cx: &mut App| {
                kit::ok(cx, &format!("Forward ready: {}", ss(&f, "url")));
                upd(cx, |s| s.form = None);
                load_forwards(true, cx);
                if blind && rd(cx, |s| s.view == "forwards" && s.detail.is_none()) { load(true, cx); }
            };
            if watch && !host.is_empty() { set_forward_watch(&host, true, true, cx, move |_, cx| done(cx)); } else { done(cx); }
        }
    });
}

pub(super) fn remove_forward(host: &str, quiet: bool, cx: &mut App, then: impl FnOnce(bool, &mut App) + 'static) {
    let path = format!("/api/forwards/{}", kit::enc(host));
    let host = host.to_string();
    crundi_shell::call(cx, move |api| api.delete(&path), move |r, cx| {
        let r = answer(r);
        if let Err(e) = &r { if !quiet { kit::err(cx, &eo(e, &format!("Could not remove {host}"))); } }
        then(r.is_ok(), cx);
    });
}

pub(super) fn set_forward_watch(host: &str, on: bool, quiet: bool, cx: &mut App, then: impl FnOnce(bool, &mut App) + 'static) {
    let path = format!("/api/forwards/{}", kit::enc(host));
    let host = host.to_string();
    crundi_shell::call(cx, move |api| api.patch(&path, &json!({ "watch": on })), move |r, cx| {
        let r = answer(r);
        match &r {
            Err(e) => kit::err(cx, &eo(e, "Could not change that")),
            Ok(_) if !quiet => kit::ok(cx, &if on { format!("You will be warned when {host} goes down") } else { format!("No longer watching {host}") }),
            _ => {}
        }
        then(r.is_ok(), cx);
    });
}

pub(super) fn fwd_watch(host: &str, on: bool, cx: &mut App) {
    set_forward_watch(host, on, false, cx, |_, cx| { upd(cx, |s| s.fwd_at = 0.0); load(true, cx); });
}

pub(super) fn rm_fwd(host: &str, cx: &mut App) {
    let h = host.to_string();
    remove_forward(host, false, cx, move |ok, cx| { if ok { kit::ok(cx, &format!("Removed {h}")); } upd(cx, |s| s.fwd_at = 0.0); load(true, cx); });
}

pub(super) fn remove_orphans(cx: &mut App) {
    let orphans: Vec<String> = rd(cx, |s| s.fwd_list.clone().unwrap_or_default()).iter().filter(|f| ss(f, "state") == "orphaned").map(|f| ss(f, "host")).collect();
    fn next(mut left: Vec<String>, n: usize, cx: &mut App) {
        let Some(h) = left.pop() else {
            kit::ok(cx, &format!("Removed {n} orphaned forward{}", if n == 1 { "" } else { "s" }));
            upd(cx, |s| s.fwd_at = 0.0);
            load(true, cx);
            return;
        };
        remove_forward(&h, true, cx, move |ok, cx| next(left, n + ok as usize, cx));
    }
    next(orphans, 0, cx);
}

pub(super) struct Fwd { pub(super) host: String, pub(super) sub: String, pub(super) tags: Vec<Chip>, pub(super) chips: Vec<Chip>, pub(super) watch: bool }
pub(super) struct Group { pub(super) title: String, pub(super) help: &'static str, pub(super) rows: Vec<Fwd> }

impl Docker {
    /// Forwards: (the count line, empty, orphans, the groups, nothing matching).
    pub(super) fn forwards(&self) -> (String, bool, usize, Vec<Group>, bool) {
        const GROUPS: [(&str, &str, &str); 4] = [
            ("orphaned", "Nothing behind it", "No container publishes this port and nothing answers on it. Left over from something that is gone, most likely."),
            ("stopped", "Container stopped", "The container that publishes this port is not running."),
            ("container", "Running container", ""),
            ("other", "Another program", "Something on this machine answers on the port, but not a container."),
        ];
        let list = self.fwd_list.clone().unwrap_or_default();
        let f = self.cur_filter();
        let orphans = list.iter().filter(|x| ss(x, "state") == "orphaned").count();
        let head = format!("{} forwards{}", list.len(), if orphans > 0 { format!(", {orphans} with nothing behind them") } else { String::new() });
        let shown: Vec<&Value> = list.iter().filter(|fw| {
            let c = fw.get("container").map(|c| ss(c, "name")).unwrap_or_default();
            fmt::matches(&f, &[ss(fw, "host"), ss(fw, "url"), ss(fw, "port"), ss(fw, "project"), c, ss(fw, "state")])
        }).collect();
        let nomatch = !list.is_empty() && shown.is_empty();
        let groups = GROUPS.iter().filter_map(|(state, title, help)| {
            let rows: Vec<Fwd> = shown.iter().filter(|fw| ss(fw, "state") == *state).map(|fw| {
                let mut tags = Vec::new();
                if t(fw, "public") { tags.push(chip("public", "warn", "", "")); }
                let watch = t(fw, "watch");
                if watch { tags.push(Chip { tip: "You are warned when this goes down".into(), ..chip("watched", "ok", "watch", "") }); }
                let mut chips = Vec::new();
                if let Some(c) = fw.get("container").filter(|c| c.is_object()) {
                    let live = running(c);
                    let h = ss(c, "health");
                    let tone = if h == "unhealthy" { "bad" } else if live { "ok" } else { "" };
                    let mut ch = chip(&format!("{}{}", ss(c, "name"), if h == "unhealthy" { " \u{b7} unhealthy" } else { "" }), tone, "open", &ss(c, "name"));
                    ch.tip = if live { format!("Running{}", if h.is_empty() { String::new() } else { format!(", {h}") }) } else { "Stopped".into() };
                    chips.push(ch);
                }
                chips.push(chip("Open", "fwd", "url", &ss(fw, "url")));
                let (p, d) = (ss(fw, "project"), ss(fw, "description"));
                Fwd {
                    host: ss(fw, "host"),
                    sub: format!("port {} \u{b7} {}{}{}", ss(fw, "port"), if ss(fw, "mode") == "path" { "path" } else { "subdomain" }, if p.is_empty() { String::new() } else { format!(" \u{b7} {p}") }, if d.is_empty() { String::new() } else { format!(" \u{b7} {d}") }),
                    tags, chips, watch,
                }
            }).collect();
            if rows.is_empty() { None } else { Some(Group { title: format!("{} \u{b7} {}", title.to_uppercase(), rows.len()), help, rows }) }
        }).collect();
        (head, list.is_empty(), orphans, groups, nomatch)
    }

    pub(super) fn render_form(&self, blind: bool) -> Div {
        let Some(i) = &self.inputs else { return div() };
        let labels: Vec<SharedString> = self.form_labels.iter().map(|l| SharedString::from(l.clone())).collect();
        div().flex().flex_col().gap(T::SP_6)
            .child(div().flex().flex_wrap().items_center().gap(T::SP_8).p(T::SP_10).rounded(T::R_CONTROL).bg(T::bg_tertiary()).border_1().border_color(T::border())
                .when(blind, |d| d.child(div().w(T::SP_48 + T::SP_40).child(w::input(&i.form_target))))
                .child(div().flex_1().min_w_0().min_w(T::SP_48 + T::SP_48).child(w::input(&i.form_name)))
                .child(w::select("dk-form-mode", labels, Some(self.form_mode), "", false, |m, _, cx| upd(cx, |s| s.form_mode = m)))
                .child(w::check("dk-form-public", "Public", self.form_public, |on, _, cx| { let on = *on; upd(cx, |s| s.form_public = on); }))
                .child(w::check("dk-form-watch", "Warn if it goes down", self.form_watch, |on, _, cx| { let on = *on; upd(cx, |s| s.form_watch = on); }))
                .child(w::primary("dk-form-create", "Create").icon(IconName::Check).on_click(|_, window, cx| create_forward(window, cx)))
                .child(w::button("dk-form-cancel", "Cancel").on_click(|_, _, cx| upd(cx, |s| s.form = None))))
            .child(div().text_size(T::TEXT_12).text_color(T::text_muted()).child(self.form_help.clone()))
    }

    pub(super) fn render_forwards(&self) -> Div {
        let (head, empty, orphans, groups, nomatch) = self.forwards();
        let blind = self.form.as_deref() == Some("any");
        let mut p = div().flex().flex_col().gap(T::SP_12);
        if empty {
            let mut e = dk_empty(IconName::Globe, "No forwards", "A forward reaches a port on this machine through Crundi, by name: for a container, or for anything else listening here.");
            e = if blind { e.child(self.render_form(true)) } else { e.child(w::primary("dk-fwd-add-empty", "Add forward").icon(IconName::Plus).on_click(|_, window, cx| open_form("any", window, cx))) };
            return p.child(e);
        }
        p = p.child(div().flex().items_center().gap(T::SP_8).child(quiet(head)).child(div().flex_1().min_w_0())
            .child(w::primary("dk-fwd-add", "Add forward").icon(IconName::Plus).on_click(|_, window, cx| open_form("any", window, cx)))
            .when(orphans > 0, |d| d.child(w::arm_button("dk-rm-orphans", "Remove orphaned", Some(IconName::Trash), format!("Remove {orphans} orphaned?"), |_, cx| remove_orphans(cx)).look("danger"))));
        if blind { p = p.child(self.render_form(true)); }
        for (gi, g) in groups.iter().enumerate() {
            let mut l = dk_list();
            for (i, f) in g.rows.iter().enumerate() {
                if i > 0 { l = l.child(w::rule()); }
                let k = gi * 1000 + i;
                let (h1, h2, watch) = (f.host.clone(), f.host.clone(), f.watch);
                l = l.child(row_frame(("dk-fwd", k))
                    .child(div().flex().flex_col().flex_grow(16.).flex_basis(relative(0.)).min_w_0().gap(T::SP_2)
                        .child(div().flex().items_center().gap(T::SP_6).child(div().truncate().text_size(T::TEXT_13).text_color(T::text()).child(f.host.clone()))
                            .children(f.tags.iter().enumerate().map(|(j, c)| chip_el(("dk-fwd-tag", k * 8 + j), c))))
                        .child(mono_sub(f.sub.clone())))
                    .child(chips_el("dk-fwd-chip", k, &f.chips).flex_grow(10.).flex_basis(relative(0.)).min_w_0())
                    .child(w::icon_toggle(("dk-fwd-watch", k), IconName::Bell, "Warn if it goes down", watch).on_click(move |_, _, cx| fwd_watch(&h1, !watch, cx)))
                    .child(w::arm_button(("dk-fwd-rm", k), "", Some(IconName::Trash), "Remove?", move |_, cx| rm_fwd(&h2, cx)).look("danger")));
            }
            p = p.child(div().flex().flex_col().gap(T::SP_6).child(group_title(g.title.clone()))
                .when(!g.help.is_empty(), |d| d.child(quiet(g.help)))
                .child(l));
        }
        if nomatch { p = p.child(quiet("Nothing matches the filter.")); }
        p
    }
}
