//! The side's pane on the factory itself: its settings.

use super::*;

pub(super) fn edit_settings(k: &str, v: &str, cx: &mut App) {
    let v2 = v.to_string();
    let k2 = k.to_string();
    let texty = ["name", "description", "rules", "setup", "max-handoffs", "max-minutes", "tick", "l5h", "lweek", "lpar", "lone"].contains(&k) || k.starts_with("cr-label:") || k.starts_with("cr-hint:");
    mutate(if texty { k } else { "" }, cx, move |f| {
        set_setting(f, &k2, &v2);
    });
}

/// A field of the factory itself.
pub(super) fn set_setting(f: &mut Value, k: &str, v: &str) {
    if k == "name" || k == "description" { f[k] = json!(v); return; }
    let st = &mut f["settings"];
    let i_of = |x: &str| x.rsplit(':').next().and_then(|n2| n2.parse::<usize>().ok()).unwrap_or(0);
    match k {
        "mmode" => st["managerMode"] = json!(if v == "1" { "bypass" } else { "normal" }),
        "tmode" => st["teamMode"] = json!(if v == "1" { "bypass" } else { "ask" }),
        "rules" => st["rules"] = json!(items(k, v)),
        "manager-rules" => st["managerRules"] = json!(v == "1"),
        "gatekeeper" => set_in(st, &["gatekeeper", "enabled"], json!(v == "1")),
        "gk" => set_in(st, &["gatekeeper", "model"], json!(v)),
        "merge" => st["mergeMode"] = json!(if v == "1" { "auto" } else { "ask" }),
        "auto-recover" => st["autoRecover"] = json!(v == "1"),
        "setup" => st["setupCommand"] = json!(v),
        "tick" => st["tickMinutes"] = json!(number(k, v)),
        "max-handoffs" => set_in(st, &["caps", "maxHandoffs"], json!(number(k, v))),
        "max-minutes" => set_in(st, &["caps", "maxMinutes"], json!(number(k, v))),
        "l5h" => set_in(st, &["limits", "pauseAt5h"], json!(number(k, v))),
        "lweek" => set_in(st, &["limits", "pauseAtWeek"], json!(number(k, v))),
        "lpar" => set_in(st, &["limits", "maxParallel"], json!(number(k, v))),
        "lone" => set_in(st, &["limits", "oneAtATimeAbove"], json!(number(k, v))),
        x if x.starts_with("preset:") => model::toggle(&mut st["presets"], &x["preset:".len()..], v == "1"),
        x if x.starts_with("secret:") => model::toggle(&mut st["secrets"], &x["secret:".len()..], v == "1"),
        x if x.starts_with("cr-") => {
            let mut t = arr(st, "crTemplate").to_vec();
            let lim = n(&data()["crLimits"], "label").max(1.0) as usize;
            let hlim = n(&data()["crLimits"], "hint").max(1.0) as usize;
            if x.starts_with("cr-label:") { let i = i_of(x); if let Some(sc) = t.get_mut(i) { sc["label"] = json!(v.chars().take(lim).collect::<String>()); } }
            else if x.starts_with("cr-hint:") { let i = i_of(x); if let Some(sc) = t.get_mut(i) { sc["hint"] = json!(v.chars().take(hlim).collect::<String>()); } }
            else if x.starts_with("cr-required:") { let i = i_of(x); if let Some(sc) = t.get_mut(i) { sc["required"] = json!(v == "1"); } }
            else if x.starts_with("cr-list:") { let i = i_of(x); if let Some(sc) = t.get_mut(i) { sc["list"] = json!(v == "1"); } }
            else if x == "cr-up" { let i: usize = v.parse().unwrap_or(0); if i > 0 && i < t.len() { t.swap(i, i - 1); } }
            else if x == "cr-down" { let i: usize = v.parse().unwrap_or(0); if i + 1 < t.len() { t.swap(i, i + 1); } }
            else if x == "cr-remove" { let i: usize = v.parse().unwrap_or(0); if t.len() > 1 && i < t.len() { t.remove(i); } }
            else if x == "cr-add" { t.push(json!({ "id": rules::gen_id("s"), "label": "New section", "hint": "", "required": false, "list": false })); }
            else if x == "cr-default" { t = arr(&data(), "crTemplate").to_vec(); }
            st["crTemplate"] = Value::Array(t);
        }
        _ => {}
    }
}

pub(super) fn pair(a: impl IntoElement, b: impl IntoElement) -> Div { div().flex().gap(T::SP_8).child(div().flex_1().min_w_0().child(a)).child(div().flex_1().min_w_0().child(b)) }

pub(super) fn settings_insp(d: &Insp, p: Stateful<Div>, fx: &mut Draw, window: &mut Window, cx: &mut Context<parts::P>) -> Stateful<Div> {
    let cr_open = fx.s.cr_open;
    let mut p = p.child(pane_title("Factory", false, false, "", ""))
        .child(field("Name", "", "", line("name", &d.name, "", false, fx, window, cx)))
        .child(field("Description", "", "What this factory is for. /skill-name works here too.", skill_text("description", &d.description, "", 3, &d.mentions_d, fx, window, cx)))
        .child(w::disclosure("e-cr-open", "Change request form", cr_open).on_click(a0("e-cr-open")));
    if cr_open {
        let mut c = div().flex().flex_col().gap(T::SP_8).child(note("hint", "What the person fills in to start a run. The Manager gets all of it; every step gets the title, the goal and the \"done\" checks. The title and attachments are always there."));
        let total = d.cr.len();
        for (i, sec) in d.cr.iter().enumerate() {
            let is = i.to_string();
            let (i1, i2, i3) = (is.clone(), is.clone(), is.clone());
            c = c.child(div().flex().flex_col().gap(T::SP_6).p(T::SP_8).rounded(T::R_FIELD).border_1().border_color(T::border()).bg(T::bg_card())
                .child(div().flex().items_center().gap(T::SP_4)
                    .child(div().flex_1().min_w_0().child(line(&format!("cr-label:{i}"), &sec.label, "Section name", false, fx, window, cx)))
                    .child(w::disabled(w::icon_button(("e-cr-up", i), IconName::ChevronUp, "Move up"), i == 0).on_click(move |_, _, cx| set("cr-up", &i1, cx)))
                    .child(w::disabled(w::icon_button(("e-cr-down", i), IconName::ChevronDown, "Move down"), i + 1 >= total).on_click(move |_, _, cx| set("cr-down", &i2, cx)))
                    .child(w::disabled(w::icon_button(("e-cr-rm", i), IconName::Trash, "Remove"), total <= 1).on_click(move |_, _, cx| set("cr-remove", &i3, cx))))
                .child(line(&format!("cr-hint:{i}"), &sec.hint, "Hint: what to write here", false, fx, window, cx))
                .child(div().flex().gap(T::SP_16)
                    .child(tick(("e-cr-req", i), "Required", sec.required, true, format!("cr-required:{i}")))
                    .child(tick(("e-cr-list", i), "A list", sec.list, true, format!("cr-list:{i}")))));
        }
        c = c.child(div().flex().gap(T::SP_6)
            .child(btn("e-cr-add", "Add a section", Some(IconName::Plus), "", !d.cr_full, false).on_click(|_, _, cx| set("cr-add", "", cx)))
            .when(!d.cr_default, |x| x.child(btn("e-cr-default", "Back to the default", None, "ghost", true, false).on_click(|_, _, cx| set("cr-default", "", cx)))));
        p = p.child(c);
    }
    p = p.child(field("Manager's permissions", "", &d.mmode_hint, pick("e-mmode", vec!["Normal: ask me for the Manager's own actions".into(), "Bypass: I trust the Manager".into()], d.mmode_i, "mmode")))
        .child(field("The team's permissions", "", &d.tmode_hint, pick("e-tmode", vec![if d.gatekeeper { "Ask the Manager (through the Gatekeeper)".into() } else { "Ask the Manager".into() }, "Bypass too".into()], d.tmode_i, "tmode")));
    if d.bypass_warn {
        p = p.child(div().flex().gap(T::SP_8).p(T::SP_8).rounded(T::R_CONTROL).bg(T::yellow_dim())
            .child(div().pt(T::SP_2).text_color(T::yellow()).child(w::icon(IconName::TriangleAlert, T::ICON_MD)))
            .child(div().flex().flex_col().flex_1().gap(T::SP_6)
                .child(div().text_size(T::TEXT_12).text_color(T::yellow()).child("You trust the Manager with bypass, and it would approve most of its team's requests anyway. Giving the team bypass too saves every one of those round trips."))
                .child(div().child(btn("e-bypass-too", "Give the team bypass too", None, "", true, false).on_click(|_, _, cx| set("tmode", "1", cx))))));
    }
    if d.tmode_i == 0 {
        p = p.child(field("Everyone may, without asking", "", "Each person can have more in the Team panel.", checks("preset", &d.presets)))
            .child(field("More rules for everyone", "", "One per line, Claude Code style: Bash(docker compose up:*), WebFetch(domain:docs.example.com). Too broad or forbidden rules are ignored.", area("rules", &d.rules, "", 3, true, fx, window, cx)))
            .child(tick("e-mrules", "The Manager may set standing rules", d.manager_rules, true, "manager-rules".into()))
            .child(note("hint", d.mrules_hint.clone()))
            .child(tick("e-gk", "A Gatekeeper answers requests first", d.gatekeeper, true, "gatekeeper".into()));
        if d.gatekeeper { p = p.child(field("Gatekeeper model", "", "A small, cheap model is enough: it follows the Manager's policy and passes the unclear requests on, so the Manager's own conversation stays on the work.", pick_text("e-gkm", model::gatekeeper_options(&d.gk), &d.gk, "gk"))); }
    }
    if d.secrets_on {
        let mut c = div().flex().flex_col().gap(T::SP_6);
        if d.secrets.is_empty() { c = c.child(note("hint", "No secrets on this machine yet. Add them under Secrets.")); }
        c = c.child(checks("secret", &d.secrets));
        for (i, g) in d.secrets_gone.iter().enumerate() {
            let k = format!("secret:{g}");
            c = c.child(div().flex().flex_col().gap(T::SP_6).p(T::SP_8).rounded(T::R_CONTROL).bg(T::yellow_dim())
                .child(div().text_size(T::TEXT_12).text_color(T::yellow()).child("A secret this factory lists no longer exists."))
                .child(div().child(btn(("e-secret-gone", i), "Remove it", None, "", true, false).on_click(move |_, _, cx| set(&k, "0", cx)))));
        }
        p = p.child(field("Secrets the run may use", "", "Their PINs are asked when you start a run and kept in memory for that run only, so it does not stop at every use. Values are never shown. The Manager and the Gatekeeper use them directly; anyone else asks them first. Any other secret asks you each time.", c));
    }
    p.child(field("When the work is done", "", "Either way it is a single squash commit, and nothing is ever pushed.", pick("e-merge", vec!["Show me first, I decide".into(), "Merge automatically (with Undo)".into()], d.merge_i, "merge")))
        .child(tick("e-autorec", "Recover by itself after a crash", d.auto_recover, true, "auto-recover".into()))
        .child(field("Setup command", "", "Runs in each new worktree before the team starts, e.g. npm ci.", line("setup", &d.setup, "npm ci", true, fx, window, cx)))
        .child(pair(field("Max handoffs", "", "", line("max-handoffs", &d.max_handoffs, "", false, fx, window, cx)), field("Max minutes", "", "", line("max-minutes", &d.max_minutes, "", false, fx, window, cx))))
        .child(note("hint", "When a limit is reached the run waits for you; you can let it carry on."))
        .child(field("Manager check-in every (minutes)", "", &d.tick_hint, line("tick", &d.tick, "The Manager chooses", false, fx, window, cx)))
        .child(sub("USAGE"))
        .child(note("hint", "Your Claude usage is shared with your own chats. These keep a run inside what you choose; each can also be changed on a running run."))
        .child(pair(field("5-hour, pause at %", "", "", line("l5h", &d.l5h, "", false, fx, window, cx)), field("Weekly, pause at %", "", "", line("lweek", &d.lweek, "", false, fx, window, cx))))
        .child(note("hint", d.lim_hint.clone()))
        .child(pair(field("People at once", "", "0: no limit", line("lpar", &d.lpar, "", false, fx, window, cx)), field("One at a time above %", "", "Of the 5-hour. 0: off", line("lone", &d.lone, "", false, fx, window, cx))))
        .child(note("hint", "Parallel steps beyond the limit wait their turn instead of all running together, which spreads the load. Each person's model is in the Team panel: a cheaper model for routine roles stretches usage too."))
}
