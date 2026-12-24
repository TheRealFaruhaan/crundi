//! The outside collaborators: what is asked of the server about them.

use super::*;

pub(super) fn load_collab(cx: &mut App) {
    crundi_shell::call(cx, |api| api.get("/api/collaborators"), |r, cx| with(cx, |s, _| {
        let d = match r { Ok(d) if rules::ok(&d) => d, _ => { s.collab_state = "error".into(); return; } };
        let list = d.get("collaborators").and_then(|x| x.as_array()).cloned().unwrap_or_default();
        let sb = d.get("sandbox").cloned().unwrap_or(json!({ "ok": false, "problems": ["Could not check the sandbox"] }));
        s.people = rules::people_of(&list, rules::now_ms());
        s.sb_ok = rules::ok(&sb);
        s.sb_problems = sb.get("problems").and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect()).unwrap_or_default();
        s.sb_fix = rules::flag(&sb, "canAutoFix");
        s.sb_supported = sb.get("supported").and_then(|v| v.as_bool()) != Some(false);
        s.collab_state = "data".into();
    }));
}

pub(super) fn collab_send(body: Value, cx: &mut App) {
    let b2 = body.clone();
    post(cx, "/api/collaborators", body, move |r, cx| {
        if !rules::ok(&r) { toast(cx, rules::err_of(&r, "That did not work"), w::Toast::Error); return; }
        let pass = rules::s(&r, "passcode");
        if !pass.is_empty() {
            let name = rules::s(&r, "name");
            show_invite("New passcode", if name.is_empty() { "them" } else { &name }, &pass, &[], "", cx);
        }
        if rules::s(&b2, "action") == "merge" { toast(cx, format!("Merged {} into {}", rules::s(&r, "merged"), rules::s(&r, "into")), w::Toast::Success); }
        else { toast(cx, "Done", w::Toast::Success); }
        load_collab(cx);
    });
}

/// Ask, and run the answer once the dialog's own press is over (`cx.defer`): it
/// may come while this screen is being changed, and it changes this screen.
pub(super) fn ask(window: &mut Window, cx: &mut App, a: w::Ask, then: impl Fn(String, &mut App) + 'static) {
    let then = Rc::new(then);
    w::ask(window, cx, a, move |r, _, cx| if let Some(r) = r { let then = then.clone(); cx.defer(move |cx| then(r, cx)); });
}

/// Merge: what it would bring and where it would conflict, then the question.
/// One that conflicts is told, with nothing to press but Close.
pub(super) fn merge_ask(id: String, window: &mut Window, cx: &mut App) {
    let (name, project) = person_of(&id, cx);
    let win = window.window_handle();
    post(cx, "/api/collaborators", json!({ "id": id, "action": "mergePreview" }), move |r, cx| {
        if !rules::ok(&r) { toast(cx, rules::err_of(&r, "Could not compare the branches"), w::Toast::Error); return; }
        let _ = win.update(cx, |_, window, cx| match rules::merge_words(&name, &project, &r) {
            rules::Merge::Nothing(t) => w::toast(window, cx, t, w::Toast::Info),
            rules::Merge::Conflicts { title, message } => w::ask_buttons(window, cx, &title, &message, &["Close"], 0, 0, |_, _, _| {}),
            rules::Merge::Ask { title, message } => ask(window, cx, w::Ask { title: title.into(), message: message.into(), ok: "Merge".into(), ..Default::default() },
                move |_, cx| collab_send(json!({ "id": id, "action": "merge" }), cx)),
        });
    });
}

/// Whose access this is (a person's id, or one grant's) and its project, by
/// its name (the web's projectName: the alias when it has none).
pub(super) fn person_of(id: &str, cx: &mut App) -> (String, String) {
    let e = ent(cx);
    let people = &e.read(cx).people;
    let found = people.iter().find_map(|p| p.rows.iter().find(|g| g.id == id).map(|g| (p.name.clone(), g.project.clone())))
        .or_else(|| people.iter().find(|p| p.id == id).map(|p| (p.name.clone(), String::new()))).unwrap_or_default();
    let project = crundi_shell::stores(cx).projects.read(cx).list.iter().find(|p| p.alias == found.1 && !p.name.is_empty()).map(|p| p.name.clone()).unwrap_or(found.1);
    let or = |s: String, d: &str| if s.is_empty() { d.to_string() } else { s };
    (or(found.0, "them"), or(project, "this project"))
}

pub(super) fn collab_action(action: &str, id: String, window: &mut Window, cx: &mut App) {
    match action {
        "collab-extend" => ask(window, cx, w::Ask {
            title: "Extend access".into(), message: "Extend access by how long? e.g. 6h, 3d, or 7 for seven days".into(),
            ok: "Extend".into(), prompt: Some("7d".into()), ..Default::default()
        }, move |raw, cx| {
            match rules::parse_extend(&raw) { Some(h) => collab_send(json!({ "id": id, "action": "update", "hours": h }), cx), None => toast(cx, "Try something like 6h or 3d", w::Toast::Error) }
        }),
        "collab-revoke" => {
            let (name, project) = person_of(&id, cx);
            ask(window, cx, w::Ask {
                title: format!("Revoke {name} in {project}?").into(),
                message: "They lose access now and their chats there close. Their working copy and branch stay, and you can restore the access.".into(),
                ok: "Revoke".into(), danger: true, ..Default::default()
            }, move |_, cx| collab_send(json!({ "id": id, "action": "revoke" }), cx))
        }
        "collab-unrevoke" => collab_send(json!({ "id": id, "action": "update", "revoked": false }), cx),
        "collab-limit" => {
            let cur = ent(cx).read(cx).people.iter().find(|p| p.id == id).map(|p| p.limit).unwrap_or(0.0);
            ask(window, cx, w::Ask {
                title: "Token limit".into(), message: "Token limit for this person, across all their projects. e.g. 2M or 500k. Leave empty for no limit.".into(),
                ok: "Save".into(), prompt: Some(if cur > 0.0 { rules::fmt_tok(cur) } else { String::new() }), ..Default::default()
            }, move |raw, cx| {
                let n = if raw.trim().is_empty() { Some(0.0) } else { rules::parse_tok(&raw).filter(|x| *x > 0.0) };
                match n { Some(n) => collab_send(json!({ "id": id, "action": "setLimit", "tokenLimit": n }), cx), None => toast(cx, "Try something like 2M or 500k", w::Toast::Error) }
            });
        }
        "collab-domain-remove" => {
            let (pid, host) = id.split_once('\n').map(|(a, b)| (a.to_string(), b.to_string())).unwrap_or_default();
            collab_send(json!({ "id": pid, "action": "removeDomain", "host": host }), cx);
        }
        "collab-reset-usage" => ask(window, cx, w::Ask { title: "Reset usage".into(), message: "Reset their token count to zero?".into(), ok: "Reset".into(), ..Default::default() },
            move |_, cx| collab_send(json!({ "id": id, "action": "resetUsage" }), cx)),
        "collab-reissue" => {
            let (name, _) = person_of(&id, cx);
            ask(window, cx, w::Ask { title: format!("Make a new passcode for {name}?").into(), message: "The one they have stops working.".into(), ok: "New passcode".into(), ..Default::default() },
                move |_, cx| collab_send(json!({ "id": id, "action": "reissue" }), cx))
        }
        "collab-merge-owner" => merge_ask(id, window, cx),
        "collab-remove" => {
            let (name, project) = person_of(&id, cx);
            ask(window, cx, w::Ask {
                title: format!("Remove {name} from {project}?").into(),
                message: "Their access ends and their working copy is deleted: what they did not commit is lost. Commits not merged yet stay on their branch.".into(),
                ok: "Remove".into(), danger: true, ..Default::default()
            }, move |_, cx| collab_send(json!({ "id": id, "action": "remove" }), cx))
        }
        _ => {}
    }
}

pub(super) fn collab_create(window: Option<&mut Window>, cx: &mut App) {
    let fail = |window: Option<&mut Window>, cx: &mut App, t: &str| match window { Some(w0) => w::toast(w0, cx, t.to_string(), w::Toast::Error), None => toast(cx, t.to_string(), w::Toast::Error) };
    let (name, tg, amount, unit, lim_raw, picked) = { let s = ent(cx).read(cx); (s.inv_name.clone(), s.inv_tg.clone(), s.inv_amount.clone(), s.inv_unit, s.inv_limit.clone(), s.picked.clone()) };
    let amount = amount.trim().parse::<f64>().ok().map(|x| x.trunc() as i64).filter(|x| *x != 0).unwrap_or(7);
    let hours = if unit == 1 { amount } else { amount * 24 };
    let chosen: Vec<String> = invite_projects(cx).into_iter().map(|(a, _)| a).filter(|a| picked.contains(a)).collect();
    if name.trim().is_empty() { return fail(window, cx, "Give them a name"); }
    if chosen.is_empty() { return fail(window, cx, "Pick at least one project"); }
    let limit = if lim_raw.trim().is_empty() { 0.0 } else { match rules::parse_tok(&lim_raw).filter(|x| *x > 0.0) { Some(n) => n, None => return fail(window, cx, "Token limit: try something like 2M or 500k") } };
    let body = json!({ "action": "create", "name": name, "telegram": tg, "hours": hours, "projects": chosen, "tokenLimit": limit });
    post(cx, "/api/collaborators", body, move |r, cx| {
        if !rules::ok(&r) {
            let needs: Vec<String> = r.get("needsGit").and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect()).unwrap_or_default();
            if needs.len() == 1 { offer_git_init(needs[0].clone(), cx); return; }
            toast(cx, rules::err_of(&r, "Could not create that"), w::Toast::Error);
            return;
        }
        let made = r.get("collaborators").and_then(|x| x.as_array()).cloned().unwrap_or_default();
        let pass = rules::s(&r, "passcode");
        if !pass.is_empty() {
            let projects: Vec<String> = made.iter().map(|x| rules::s(x, "project")).collect();
            let ends = made.first().and_then(|m| rules::ms_of(m, "expiresAt")).map(rules::ends_long).unwrap_or_default();
            show_invite(&format!("Access created for {name}"), &name, &pass, &projects, &ends, cx);
        } else if rules::flag(&r, "sharesExisting") {
            toast(cx, "Added to their existing access — their passcode is unchanged", w::Toast::Success);
        }
        let failed: Vec<String> = r.get("failed").and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect()).unwrap_or_default();
        if !failed.is_empty() { toast(cx, failed.join("; "), w::Toast::Error); }
        load_collab(cx);
    });
}

/// showInviteModal: the passcode, shown once.
pub(super) fn show_invite(title: &str, name: &str, pass: &str, projects: &[String], ends: &str, cx: &mut App) {
    let url = crundi_shell::api(cx).map(|a| a.base().to_string()).unwrap_or_default();
    let block = rules::invite_block(&url, name, pass, projects, ends);
    let c = Cred { title: title.into(), url, name: name.into(), pass: pass.into(), projects: projects.join(", "), ends: if projects.is_empty() { String::new() } else { ends.into() }, block };
    with(cx, |s, _| { s.cred = Some(c); s.copied.clear(); });
}

/// offerGitInit: what making the project a repository would commit.
pub(super) fn offer_git_init(project: String, cx: &mut App) {
    let p2 = project.clone();
    post(cx, "/api/collaborators", json!({ "action": "gitPreview", "project": project }), move |p, cx| {
        if !rules::ok(&p) { toast(cx, rules::err_of(&p, "Could not inspect that project"), w::Toast::Error); return; }
        if rules::flag(&p, "alreadyGit") { collab_create(None, cx); return; }
        let (commit, kept, risky, tail) = rules::git_words(&p);
        with(cx, |s, _| s.git = Some(Git { title: format!("{p2} is not a git repository yet"), project: p2, commit, kept, risky, tail, busy: false }));
    });
}

// ─── Drawing ───

impl InfoView {
    pub(super) fn collab_panel(&self, want: Want, cx: &mut Context<Self>) -> Parts {
        match self.collab_state.as_str() {
            "loading" => return Parts::one(quiet("Loading…")).wanting(want),
            "error" => return Parts::one(quiet("Could not load collaborators.")).wanting(want),
            _ => {}
        }
        let mut d = parts(T::SP_8).wanting(want);
        // The sandbox (.collab-sb).
        d = d.part(|| if self.sb_ok {
            note(false).child(div().text_size(T::TEXT_12).text_color(T::text_muted()).child("Sandbox ready. Collaborators\u{2019} shells are confined to their own worktree."))
        } else {
            note(true)
                .child(div().text_size(T::TEXT_12).font_weight(T::W_SEMIBOLD).text_color(T::text()).child("Sandbox not set up. Invites are disabled and collaborator chats will not start until it is."))
                .children(self.sb_problems.iter().map(|p| div().text_size(T::TEXT_12).text_color(T::text_secondary()).child(format!("•  {p}"))))
                .child(if self.sb_fix { div().flex().child(w::button("sb-setup", "Set up sandbox").on_click(on("collab-sandbox-setup", String::new()))) }
                    else if !self.sb_supported { div().text_size(T::TEXT_12).text_color(T::text_secondary()).child("Outside collaborators need Crundi running on Linux; this server cannot host them.") }
                    else { div().text_size(T::TEXT_12).text_color(T::text_secondary()).child("On the server run: sudo apt-get install -y bubblewrap socat") })
        });
        if self.people.is_empty() { d = d.part(|| quiet("Nobody outside has access right now.")); }
        for (pi, p) in self.people.iter().enumerate() {
            let mut card = note(false)
                .child(div().flex().items_center().gap(T::SP_8)
                    .child(div().text_size(T::TEXT_13).font_weight(T::W_SEMIBOLD).text_color(T::text()).child(p.name.clone()))
                    .child(div().flex_1().min_w_0().text_size(T::TEXT_11).text_color(T::text_muted()).child(p.tg.clone()))
                    .child(w::button(("reissue", pi), "New passcode").on_click(on("collab-reissue", p.id.clone()))))
                .child(div().flex().items_center().gap(T::SP_6)
                    .child(div().text_size(T::TEXT_11).text_color(if p.over { T::red() } else { T::text_muted() }).child(p.usage.clone()))
                    .children(p.meter.map(|m| div().w(T::INFO_METER_W).child(w::meter(m, if p.over { T::red() } else { T::accent() }, T::SP_4))))
                    .child(w::button(("limit", pi), p.limit_btn.clone()).on_click(on("collab-limit", p.id.clone())))
                    .when(p.can_reset, |d| d.child(w::button(("reset", pi), "Reset").on_click(on("collab-reset-usage", p.id.clone())))));
            if !p.sites.is_empty() {
                card = card.child(div().flex().flex_wrap().items_center().gap(T::SP_4)
                    .child(div().text_size(T::TEXT_11).text_color(T::text_muted()).child("Allowed sites:"))
                    .children(p.sites.iter().enumerate().map(|(si, s)| div().flex().items_center().gap(T::SP_2).pl(T::SP_6).rounded(T::R_CHIP).bg(T::bg_tertiary())
                        .child(div().text_size(T::TEXT_11).text_color(T::text_secondary()).child(s.clone()))
                        .child(w::icon_button(("site-x", pi * 1000 + si), IconName::X, "Remove").on_click(on("collab-domain-remove", format!("{}\n{s}", p.id)))))));
            }
            for (ri, r) in p.rows.iter().enumerate() {
                let k = pi * 1000 + ri;
                card = card.child(div().flex().items_center().gap(T::SP_8).when(r.gone, |d| d.opacity(T::INFO_O_SOFT))
                    .child(div().min_w(T::SP_48 + T::SP_40).text_size(T::TEXT_12).font_weight(T::W_SEMIBOLD).text_color(T::text()).child(r.project.clone()))
                    .child(div().min_w_0().truncate().font_family(T::MONO).text_size(T::TEXT_11).text_color(T::sky()).child(r.branch.clone()))
                    .child(div().flex_1().min_w_0().text_right().text_size(T::TEXT_12).text_color(T::text_muted()).child(r.exp.clone()))
                    .child(w::button(("extend", k), "Extend").on_click(on("collab-extend", r.id.clone())))
                    .child(w::button(("merge", k), "Merge").on_click(on("collab-merge-owner", r.id.clone())))
                    .child(if r.revoked { w::button(("restore", k), "Restore").on_click(on("collab-unrevoke", r.id.clone())) }
                        else { w::button(("revoke", k), "Revoke").on_click(on("collab-revoke", r.id.clone())) })
                    .child(w::danger(("remove", k), "Remove").on_click(on("collab-remove", r.id.clone()))));
            }
            d = d.part(|| card);
        }
        // Invite someone (.collab-invite).
        let me = cx.entity().downgrade();
        // Its lines are parts of their own (the line over its first).
        let mut inv = parts(T::SP_4).wanting(shift(want, d.len()))
            .part(|| div().pt(T::SP_8).border_t_1().border_color(T::border()).text_size(T::TEXT_12).font_weight(T::W_SEMIBOLD).text_color(T::text_secondary()).child("Invite someone"));
        if let Some(i) = &self.inputs {
            let mut ticks = div().flex().flex_col().gap(T::SP_4).p(T::SP_6).rounded(T::R_CONTROL).border_1().border_color(T::border()).bg(T::bg_tertiary());
            for (k, (alias, lbl)) in invite_projects(cx).into_iter().enumerate() {
                let on = self.picked.contains(&alias);
                ticks = ticks.child(w::check(("inv-proj", k), lbl, on, move |_, window, cx| act("inv-project", &alias, window, cx)));
            }
            inv = inv
                .part(|| label("Their name")).part(|| w::input(&i.name)).part(|| hint("They type this to sign in."))
                .part(|| label("Telegram username (optional)")).part(|| w::input(&i.tg)).part(|| hint("Lets them use the Telegram button instead of a passcode."))
                .part(|| label("Projects (pick one or more)")).part(|| ticks)
                .part(|| hint("Tick several for several. Each gets its own git worktree and branch."))
                .part(|| label("Access lasts"))
                .part(|| div().flex().items_center().gap(T::SP_6)
                    .child(div().w(T::SP_48 + T::SP_32).child(w::input(&i.amount)))
                    .child(w::dropdown("inv-unit", &["days", "hours"], self.inv_unit, false, move |u, _, cx| { let _ = me.update(cx, |s, cx| { s.inv_unit = u; s.stale_only("collab"); cx.notify(); }); })))
                .part(|| hint(self.expiry()))
                .part(|| label("Token limit (optional)")).part(|| w::input(&i.limit))
                .part(|| hint("Counted across all their projects. Their chat stops the moment it is reached, and you can change it later."))
                .part(|| div().flex().pt(T::SP_4).child(w::disabled(w::button("collab-create", "Create access"), !self.sb_ok).on_click(on("collab-create", String::new()))))
                .part(|| quiet("They see only the projects you pick, and nothing else on this machine."));
        }
        d.then(inv, T::SP_8)
    }
}
