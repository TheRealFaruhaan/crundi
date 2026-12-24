//! The side's panel on the factory itself: its settings (Inspector.jsx FactorySettings), and the change request form
//! (CrTemplate.jsx).

use super::*;

pub(super) fn setting_typed(k: &str) -> bool {
    matches!(k, "name" | "description" | "rules" | "setup" | "max-handoffs" | "max-minutes" | "tick" | "l5h" | "lweek" | "lpar" | "lone" | "pc-away" | "pace-ceiling" | "pace-behind") || k.starts_with("cr-label:") || k.starts_with("cr-hint:")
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
        "pc-away" => st["workerOfflineMinutes"] = json!(number(k, v)),
        "pace" => set_in(st, &["limits", "paceOnly"], json!(v == "1")),
        "pace-ceiling" => set_in(st, &["limits", "paceCeiling"], json!(number(k, v))),
        "pace-behind" => set_in(st, &["limits", "paceResumeBehind"], json!(number(k, v))),
        x if x.starts_with("preset:") => toggle(&mut st["presets"], &x["preset:".len()..], v == "1"),
        x if x.starts_with("secret:") => toggle(&mut st["secrets"], &x["secret:".len()..], v == "1"),
        x if x.starts_with("cr-") => {
            let mut t = arr(st, "crTemplate").to_vec();
            let lim = int(&data()["crLimits"], "label").max(1) as usize;
            let hlim = int(&data()["crLimits"], "hint").max(1) as usize;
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

/// A limit as it stands; `none` when the factory does not say.
fn lim(v: &Value, k: &str, none: i64) -> i64 { v.get(k).and_then(Value::as_f64).map_or(none, |x| x as i64) }

pub(super) fn settings(d: &Side, p: &mut Fields, window: &mut Window, cx: &mut App) -> (AnyElement, Div) {
    let f = &*d.f;
    let (st, name) = (&f["settings"], s(f, "name"));
    let head = Head::new(Ico::Factory, if name.is_empty() { "Untitled factory".to_string() } else { name.clone() }, "Factory settings").tone(T::t3(), T::t3()).stays().el();
    let bypass = s(st, "teamMode") == "bypass";
    let mut o = body();
    let mut first = true;
    // Each section folds; what is closed is not drawn.
    let mut sect = |o: Div, id: &'static str, title: &'static str, n: usize, inside: &mut dyn FnMut() -> Div| -> Div {
        let open = d.is_open(id);
        let h = w::sect(SharedString::from(format!("ed-sect-{id}")), title).folds(open, move |_, cx| fact("e-sect", id, "", cx));
        let h = if n > 0 { h.n(n) } else { h };
        let up = !std::mem::replace(&mut first, false);
        // (The head keeps 8 under it, which is the open part's own room above.)
        o.child(div().w_full().when(up, |d| d.mt(z::SECT_UP)).child(h).when(open, |d| d.child(inside().pb(T::S_4))))
    };
    o = sect(o, "general", "General", 0, &mut || body()
        .child(field("Name", line(p, "name", &name, "", PLAIN, window, cx), ""))
        .child(field("Description", skill_text(d, p, "description", &s(f, "description"), 3, "", window, cx), "What this factory is for. /skill-name works here too."))
        .child(field("Setup command", line(p, "setup", &s(st, "setupCommand"), "npm ci", MONO, window, cx), "Runs in each new worktree before the team starts, e.g. npm ci")));
    o = sect(o, "cr", "Change request form", 0, &mut || cr_form(st, p, window, cx));
    o = sect(o, "perm", "Permissions", 0, &mut || permissions(st, bypass));
    if !bypass {
        let may = b(st, "managerRules");
        o = sect(o, "rules", "Rules", 0, &mut || body()
            .child(field("More rules for everyone", list_box(p, "rules", &st["rules"], 3, "", MONO, window, cx), "One per line, Claude Code style: Bash(docker compose up:*), WebFetch(domain:docs.example.com). Too broad or forbidden rules are ignored."))
            .child(tick("manager-rules", "The Director may set standing rules", may))
            .child(hint(if may { "So it is not asked the same thing again and again: a rule it grants applies to that person (or everyone, if it says so) for the rest of the run" } else { "It answers every request on its own" })));
    }
    if let Some(l) = &d.secrets { o = sect(o, "secrets", "Secrets", arr(st, "secrets").len(), &mut || secrets_of(st, l)); }
    o = sect(o, "done", "When done", 0, &mut || body()
        .child(field("When the work is done", pick("merge", rows(&[("0", "Show me first, I decide"), ("1", "Merge automatically (with Undo)")]), if s(st, "mergeMode") == "auto" { "1" } else { "0" }), "Either way it is a single squash commit, and nothing is ever pushed"))
        .child(tick("auto-recover", "Recover by itself after a crash", b(st, "autoRecover"))));
    let (caps, tick_m, away) = (&st["caps"], int(st, "tickMinutes"), lim(st, "workerOfflineMinutes", 30));
    o = sect(o, "limits", "Limits", 0, &mut || body()
        .child(pair(field("Max handoffs", num(p, "max-handoffs", int(caps, "maxHandoffs"), "", window, cx), ""), field("Max minutes", num(p, "max-minutes", int(caps, "maxMinutes"), "", window, cx), "")))
        .child(hint("When a limit is reached the run waits for you; you can let it carry on"))
        .child(field("Director check-in every (minutes)", num(p, "tick", tick_m, "The Director chooses", window, cx),
            if tick_m > 0 { format!("A wake-up every {tick_m} minutes, only while the Director is idle; skipped otherwise. Each one is a short Director turn.") } else { "Blank: the Director chooses at the start of each run (5 minutes to 24 hours). A wake-up only while it is idle, so it can check on things.".into() }))
        .child(field("PC offline: offer to move to this server after (minutes)", num(p, "pc-away", away, "", window, cx),
            if away == 0 { "0: steps on a PC that goes offline wait for it however long it takes".into() } else { format!("When a PC holding steps has been offline {away} minutes, you are told and can move its steps to this server (the run's Details). Only matters for people who run on a PC.") })));
    let l = &st["limits"];
    let (h5, week, pace) = (lim(l, "pauseAt5h", 100), lim(l, "pauseAtWeek", 100), b(l, "paceOnly"));
    o = sect(o, "usage", "Usage", 0, &mut || {
        let mut u = body().child(hint("Your Claude usage is shared with your own chats. These keep a run inside what you choose; each can also be changed on a running run."))
            .child(pair(field("5-hour, pause at %", num(p, "l5h", h5, "", window, cx), ""), field("Weekly, pause at %", num(p, "lweek", week, "", window, cx), "")))
            .child(tick("pace", "Pause only when ahead of pace", pace));
        if pace {
            u = u.child(pair(field("Always pause at %", num(p, "pace-ceiling", lim(l, "paceCeiling", 100), "", window, cx), "The hard ceiling, whatever the pace"), field("Resume when behind pace by", num(p, "pace-behind", int(l, "paceResumeBehind"), "", window, cx), "Points. 0: wait for the reset")))
                .child(hint("Past the line above, it keeps going while the window's use is behind the time passed in it (say 85% used with 90% of the 5 hours gone), and pauses once it gets ahead. Paused that way, it carries on at the reset, or sooner once it is as many points behind pace as you set."));
        }
        u.child(hint(if h5 < 100 || week < 100 { "It pauses there and carries on by itself after the window resets, leaving the rest for you" } else { "At 100% it pauses only when a window is full, and carries on by itself after the reset" }))
            .child(pair(field("People at once", num(p, "lpar", int(l, "maxParallel"), "", window, cx), "0: no limit"), field("One at a time above %", num(p, "lone", int(l, "oneAtATimeAbove"), "", window, cx), "Of the 5-hour. 0: off")))
            .child(hint("Parallel steps beyond the limit wait their turn instead of all running together, which spreads the load. Each person's model is in the Team panel: a cheaper model for routine roles stretches usage too."))
    });
    (head, o)
}

fn permissions(st: &Value, team: bool) -> Div {
    let (own, gk) = (s(st, "managerMode") == "bypass", b(&st["gatekeeper"], "enabled"));
    let mut o = body()
        .child(field("Director's permissions", pick("mmode", rows(&[("0", "Normal: ask me for the Director's own actions"), ("1", "Bypass: I trust the Director")]), if own { "1" } else { "0" }),
            if own { "The Director runs unchecked and approves its team's requests itself. Choose this only if you trust it. Some things stay refused: sudo, restarting Crundi, pushing, the server's ports." } else { "The Director's own actions ask you. It still decides its team's permission requests." }))
        .child(field("The team's permissions", pick("tmode", rows(&[("0", if gk { "Ask the Director (through the Gatekeeper)" } else { "Ask the Director" }), ("1", "Bypass too")]), if team { "1" } else { "0" }),
            if team { "The team runs unchecked too: nobody asks for anything, which is fastest. The fixed refusals still apply, but nothing stops them writing outside their worktree, so only for projects you trust them with." }
            else if gk { "Requests go to the Gatekeeper, which passes the unclear ones to the Director" } else { "Requests go to the Director, whose decision is final" }));
    if own && !team {
        o = o.child(warn("ed-bypass", "You trust the Director with bypass, and it would approve most of its team's requests anyway. Giving the team bypass too saves every one of those round trips.").action("Give the team bypass too", None, |_, cx| set("tmode", "1", cx)));
    }
    if team { return o; }
    let on = str_list(&st["presets"]);
    let model = s(&st["gatekeeper"], "model");
    o = o.child(field("Everyone may, without asking", div().flex().flex_col().gap(T::S_2).children(presets_of(&data()).into_iter().map(|(k, t)| tick(format!("preset:{k}"), t, on.contains(&k)))), "Each person can have more in the Team panel"))
        .child(tick("gatekeeper", "A Gatekeeper answers requests first", gk));
    if gk { o = o.child(field("Gatekeeper model", pick("gk", team::gatekeeper_options(&model), &model), "A small, cheap model is enough: it follows the Director's policy and passes the unclear requests on, so the Director's own conversation stays on the work")); }
    o
}

/// The secrets a run may use: chosen by name, kept as ids; their values are never fetched.
fn secrets_of(st: &Value, l: &[Value]) -> Div {
    let on = str_list(&st["secrets"]);
    let mut c = div().w_full().flex().flex_col().gap(T::S_2);
    if l.is_empty() { c = c.child(hint("No secrets on this machine yet. Add them under Secrets.")); }
    c = c.children(l.iter().map(|x| {
        let (id, about) = (s(x, "id"), s(x, "description"));
        tick(format!("secret:{id}"), if about.is_empty() { s(x, "name") } else { format!("{} \u{b7} {about}", s(x, "name")) }, on.contains(&id))
    }));
    c = c.children(on.iter().filter(|id| !l.iter().any(|x| s(x, "id") == **id)).enumerate().map(|(i, id)| {
        let k = format!("secret:{id}");
        w::notice(("ed-secret-gone", i), w::Tone::Warn, "A secret this factory lists no longer exists").action("Remove it", None, move |_, cx| set(&k, "0", cx))
    }));
    field("Secrets the run may use", c, "Their PINs are asked when you start a run and kept in memory for that run only, so it does not stop at every use. Values are never shown. The Director and the Gatekeeper use them directly; anyone else asks them first. Any other secret asks you each time.")
}

/// The change request form a run starts from: the sections after the title, which is always there.
fn cr_form(st: &Value, p: &mut Fields, window: &mut Window, cx: &mut App) -> Div {
    let (l, dd) = (arr(st, "crTemplate"), data());
    let is_default = l.len() == arr(&dd, "crTemplate").len() && l.iter().zip(arr(&dd, "crTemplate")).all(|(a, x)| ["id", "label", "hint"].iter().all(|k| s(a, k) == s(x, k)) && ["required", "list"].iter().all(|k| b(a, k) == b(x, k)));
    let mut c = div().w_full().flex().flex_col().gap(T::S_3).child(hint("What the person fills in to start a run. The Director gets all of it; every step gets the title, the goal and the \"done\" checks. The title and attachments are always there."));
    let mut list = div().w_full().flex().flex_col().gap(T::S_2);
    let ib = |key: &'static str, i: usize, icon: IconName, tip: &'static str, off: bool| w::disabled(w::row_icon_button((SharedString::from(format!("ed-{key}")), i), icon, tip), off).on_click(move |_, _, cx| set(key, &i.to_string(), cx));
    for (i, x) in l.iter().enumerate() {
        list = list.child(div().w_full().flex().flex_col().gap(T::S_2).p(T::S_2).rounded(T::R_CTL).border_1().border_color(T::line()).bg(T::bg2())
            .child(div().w_full().flex().items_center().gap(T::S_1)
                .child(div().flex_1().min_w_0().child(line(p, &format!("cr-label:{i}"), &s(x, "label"), "Section name", PLAIN, window, cx)))
                .child(ib("cr-up", i, IconName::ChevronUp, "Move up", i == 0)).child(ib("cr-down", i, IconName::ChevronDown, "Move down", i + 1 >= l.len())).child(ib("cr-remove", i, IconName::Trash, "Remove", l.len() <= 1)))
            .child(line(p, &format!("cr-hint:{i}"), &s(x, "hint"), "Hint: what to write here", PLAIN, window, cx))
            .child(div().flex().flex_wrap().gap(T::S_3).child(tick(format!("cr-required:{i}"), "Required", b(x, "required"))).child(tick(format!("cr-list:{i}"), "A list", b(x, "list")))));
    }
    c = c.child(list);
    c.child(div().flex().gap(T::S_2)
        .child(w::disabled(w::small_button("ed-cr-add", "Add a section", Some(IconName::Plus), w::Kind::Default), l.len() as i64 >= int(&dd["crLimits"], "sections")).on_click(|_, _, cx| set("cr-add", "", cx)))
        .when(!is_default, |d| d.child(w::small_button("ed-cr-default", "Back to the default", None, w::Kind::Ghost).on_click(|_, _, cx| set("cr-default", "", cx)))))
}
