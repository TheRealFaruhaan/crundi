//! The side's panel on a person: the Director, a manager or an employee (Panel.jsx PersonPanel); and who does a step.

use super::*;

/// Whether a key is a person's, and whether it is typed (its words are one step to undo).
pub(super) fn person_key(k: &str) -> bool { person_typed(k) || matches!(k, "model" | "effort" | "memory" | "can-edit" | "bash" | "autocompact") || k.starts_with("p-preset:") }
pub(super) fn person_typed(k: &str) -> bool { matches!(k, "p-name" | "persona" | "department" | "runs-on" | "pinned" | "allow" | "deny") }

/// A name of a PC or a department, as long as the server keeps it.
pub(super) fn cut(v: &str) -> String { v.chars().take(80).collect() }

/// A field of a person.
pub(super) fn set_person(f: &mut Value, pid: &str, k: &str, v: &str) {
    let everyone: Vec<String> = str_list(&f["settings"]["presets"]);
    let Some(r) = f["roster"].as_array_mut().and_then(|a| a.iter_mut().find(|r| s(r, "id") == pid)) else { return };
    match k {
        "p-name" => r["name"] = json!(v),
        "persona" => r["persona"] = json!(v),
        "model" => r["model"] = json!(v),
        "effort" => r["effort"] = json!(v),
        "memory" => r["memory"] = json!(if v == "1" { "fresh" } else { "keep" }),
        "can-edit" => {
            if !r["tools"]["deny"].is_array() { set_in(r, &["tools", "deny"], json!([])); }
            for t in EDIT_TOOLS { toggle(&mut r["tools"]["deny"], t, v != "1"); }
        }
        "pinned" => r["skills"] = json!(items(k, v)),
        "allow" | "deny" => set_in(r, &["tools", k], json!(items(k, v))),
        // (Kept as numbers and as "auto": the web's own forms.)
        "autocompact" => r["autocompact"] = v.parse::<i64>().map_or(json!("auto"), |n| json!(n)),
        "department" => r["department"] = json!(cut(v)),
        "runs-on" => r["runsOn"] = json!(cut(v)),
        "bash" => {
            if !r["tools"]["deny"].is_array() { set_in(r, &["tools", "deny"], json!([])); }
            toggle(&mut r["tools"]["deny"], "Bash", v != "1");
        }
        x if x.starts_with("p-preset:") => {
            let key = &x["p-preset:".len()..];
            if everyone.iter().any(|e| e == key) { return; }
            toggle(&mut r["presets"], key, v == "1");
        }
        _ => {}
    }
}


/// Who they are in the team, in words.
pub(super) fn role_words(f: &Value, id: &str) -> String {
    let r = tree::person(f, id);
    if id == DIRECTOR { "Director".into() }
    else if manages(r) { format!("Manager of {}", dept_of(r)) }
    else if team::home_of_person(f, id).dept.is_none() { "Employee, not in the flow".into() }
    else { "Employee".into() }
}
fn manages(r: Option<&Value>) -> bool { r.is_some_and(|r| s(r, "role") == "manager") }
/// The department a manager runs.
fn dept_of(r: Option<&Value>) -> String {
    let d = r.map(|r| s(r, "department")).unwrap_or_default();
    if !d.is_empty() { return d; }
    let n = tree::shown_name(r);
    if n.is_empty() { "Department".into() } else { n }
}

pub(super) fn person_side(d: &Side, id: &str, node: &str, p: &mut Fields, window: &mut Window, cx: &mut App) -> (AnyElement, Div) {
    let f = &*d.f;
    let Some(r) = tree::person(f, id) else { return (Head::new(Ico::User, "", "").no_copy().el(), body()) };
    let (director, manager, step) = (id == DIRECTOR, id != DIRECTOR && manages(Some(r)), tree::node(f, node));
    let name = tree::shown_name(Some(r));
    let home = team::home_of_person(f, id);
    let parent = tree::node(f, &home.parent);
    // (Reports to: the panel it opens takes the keys, at the same field or at the name.)
    let reports = p.reports.get_or_insert_with(|| cx.focus_handle().tab_index(0).tab_stop(true)).clone();
    if std::mem::take(&mut p.jumped) { if parent.is_some() && !director { let h = reports.clone(); window.defer(cx, move |w, cx| w.focus(&h, cx)); } else { p.want("p-name"); } }

    let why_not = if manager { team::cannot_unmanage(f, id) } else { None };
    let (tone, role_tone) = if director { (T::warn(), T::warn()) } else if manager { (T::accent(), T::accent()) } else { (T::t3(), T::t3()) };
    let head = Head::new(if director || manager { Ico::Crown } else { Ico::User }, if name.is_empty() { "Unnamed".to_string() } else { name.clone() }, role_words(f, id)).tone(tone, role_tone);
    let head = if director { head } else { head.delete("Remove from the team", "e-remove-person", id) };

    let mut o = body().children(alerts(issues_of(&d.v, |i| of_person(i, id) || step.is_some() && of_node(i, node))))
        .child(field("Name", line(p, "p-name", &name, "", PLAIN, window, cx), ""));
    if let Some(n) = step {
        let own = if tree::label(n).is_empty() { String::new() } else { tree::shown_label(Some(n)) };
        let ph = if director { "Director" } else if name.is_empty() { "Manager" } else { &name };
        o = o.child(field("Label", line(p, "label", &own, ph, PLAIN, window, cx), "Shown on the canvas; also how the team refers to this step"));
    }
    if !director && d.can.branch() {
        let dept = dept_of(Some(r));
        let explains = match (&why_not, manager) {
            (Some(w), _) => format!("Has its own department and branches. Switching back is refused while {dept} holds any: {w}."),
            (None, true) => "Has its own department and branches".into(),
            _ => "A manager runs a department: branches that start at its node and come back to it".into(),
        };
        o = o.child(field("Role", hold_seg("ed-role-held", w::segmented_opts("ed-role", &[w::SegOpt::new("Employee").icon(Ico::User), w::SegOpt::new("Manager").icon(Ico::Crown)], manager as usize, true, |i, _, cx| fact("e-role", if *i == 1 { "manager" } else { "employee" }, "", cx))), explains));
    }
    if !d.can.branch() && manager { o = o.child(warn("ed-no-branches", NO_BRANCHES)); }
    if !director {
        let dept = if manager { line(p, "department", &s(r, "department"), if name.is_empty() { "Department" } else { &name }, PLAIN, window, cx) }
            else { line(p, "home", &home_name(f, &home), "", Look { off: true, ..PLAIN }, window, cx) };
        let chief = parent.map(|n| if tree::is_manager_node(Some(n)) { team::step_name(f, Some(n)) } else { "Director".into() });
        o = o.child(pair(field("Department", dept, ""),
            field("Reports to", jump_field("ed-reports", chief.clone().unwrap_or("Nobody yet".into()), chief.is_some().then_some(Ico::Crown), chief.is_none(), &reports, |cx| fact("e-reports", "", "", cx)), "")));
    }
    let persona = tree::shown_persona(&s(r, "persona"));
    o = o.child(field("Persona", skill_text(d, p, "persona", &persona, 4, "", window, cx), "Who they are and how they work. They read it and act as it says. /skill-name names a skill they should use."));

    // The model, with the effort in the same menu.
    let (model, effort) = (s(r, "model"), s(r, "effort"));
    let mut l = vec![w::MenuRow::title("Model")];
    l.extend(team::model_options(&model).into_iter().map(|(v, t)| { let x = w::MenuRow::item(format!("m:{v}"), t).on(v == model); if v.is_empty() { x.desc("The machine's default model") } else { x } }));
    l.extend(team::effort_options(&effort).into_iter().enumerate().map(|(i, (v, t))| { let x = w::MenuRow::item(format!("e:{v}"), t).on(v == effort); if i == 0 { x.sep() } else { x } }));
    let models = field("Model", menu_field("ed-model", team::model_label(&model, &effort), false, false, l, |id, _, cx| if let Some((k, v)) = id.split_once(':') { set(if k == "m" { "model" } else { "effort" }, v, cx) }, window, cx), "");
    if director { o = o.child(models); } else {
        let fresh = s(r, "memory") == "fresh";
        o = o.child(pair(models, field("Memory", hold_seg("ed-memory-held", w::segmented_full("ed-memory", &["Keep", "Fresh"], fresh as usize, |i, _, cx| set("memory", &i.to_string(), cx))), "")))
            .child(hint(if manager { "Keep is recommended for managers: it holds the context of the department" } else if fresh { "A new session each time: useful for reviewers, who should look with fresh eyes" } else { "One session for the whole run: they remember earlier steps" }).mt(z::TIGHT));
    }
    // Auto-compact, once the server is known to have it.
    let at = team::autocompact_of(r);
    let mut l = vec![w::MenuRow::title("Auto-compact"), w::MenuRow::desc_line("For this person's chats in this factory"), w::MenuRow::item("auto", "Auto").desc("Claude Code's own setting").on(at.is_none())];
    l.extend(team::compact_sizes(&d.sizes, &d.windows, &model, at).into_iter().map(|n| w::MenuRow::item(n.to_string(), team::tokens_short(Some(n))).value(format!("{} tokens", team::tokens_long(n))).on(at == Some(n))));
    l.push(w::MenuRow::note("Applies from this person's next start in a run"));
    let explains = if d.can.compact == Some(false) { "This server does not support it".to_string() } else { format!("When this person's chat compacts its conversation. Auto uses Claude Code's setting for {}.", if model.is_empty() { "the default model".into() } else { team::model_label(&model, "") }) };
    o = o.child(field("Auto-compact", menu_field("ed-autocompact", team::tokens_short(at), at.is_some(), d.can.compact != Some(true), l, |id, _, cx| set("autocompact", &id, cx), window, cx), explains));
    if !director { o = o.child(field("Tools", tools(f, r, window, cx), "")); }
    if let Some(n) = step {
        if d.can.branch() { o = o.child(branches(d, n, p, window, cx)); }
        if manager && d.can.onward == Some(true) { o = o.child(finish_row(f, node, window, cx)); }
    }
    let more = d.is_open("more");
    o = o.child(div().child(w::sect("ed-more", "More").folds(more, |_, cx| fact("e-more", "", "", cx))).when(more, |x| x.child(self::more(d, r, step, p, window, cx))));
    (head.el(), o)
}

pub(super) const NO_BRANCHES: &str = "This server does not support managers and branches";

/// Where a person works, as Department shows it.
fn home_name(f: &Value, h: &team::Home) -> String {
    match h.dept.as_deref() { None => "Not in the flow".into(), Some("") => team::DIRECTORS.into(), Some(n) => tree::dept_name(f, n) }
}

/// The tools as chips: what they may do, and Add.
fn tools(f: &Value, r: &Value, window: &mut Window, cx: &mut App) -> Div {
    let deny = str_list(&r["tools"]["deny"]);
    let (files, run) = (!EDIT_TOOLS.iter().any(|t| deny.iter().any(|d| d == t)), !deny.iter().any(|d| d == "Bash"));
    let st = &f["settings"];
    let (own, everyone, bypass, secrets) = (str_list(&r["presets"]), str_list(&st["presets"]), s(st, "teamMode") == "bypass", !arr(st, "secrets").is_empty());
    let flip = |k: &'static str, on: bool| move |_: &ClickEvent, _: &mut Window, cx: &mut App| set(k, if on { "0" } else { "1" }, cx);
    let mut o = div().flex().flex_wrap().gap(z::FIELD_GAP)
        .child(pressed(chip("ed-files", Some(Ico::File), "Files", !files, if files { "Can edit files. Tap to take it away." } else { "Cannot edit files. Tap to allow it." }), flip("can-edit", files)))
        .child(pressed(chip("ed-run", Some(Ico::Terminal), "Commands", !run, if run { "Can run commands (each asks unless a rule allows it). Tap to take it away." } else { "Cannot run commands. Tap to allow it." }), flip("bash", run)))
        .child(chip("ed-secrets", Some(Ico::Key), "Secrets", !secrets, if secrets { "The run's secrets: this person asks the Director first. Chosen in the factory's settings." } else { "No secrets given to this factory (its settings)" }));
    let presets: Vec<(String, String)> = presets_of(&data());
    if !bypass {
        for (i, (k, label)) in presets.iter().enumerate() {
            let all = everyone.contains(k);
            if !all && !own.contains(k) { continue; }
            let c = chip(("ed-preset", i), Some(Ico::Shield), label.clone(), false, if all { "Everyone has this (the factory's settings)" } else { "Tap to take it away" });
            let k = format!("p-preset:{k}");
            o = o.child(if all { c } else { pressed(c.child(div().flex().text_color(T::t3()).child(w::ico(Ico::X, z::CHIP_X))), move |_, _, cx| set(&k, "0", cx)) });
        }
    }
    let mut l = vec![w::MenuRow::title("Add a tool"), w::MenuRow::desc_line("What this person may also do without asking")];
    if !files { l.push(w::MenuRow::item("can-edit", "Files").desc("Can edit files").icon(IconName::File)); }
    if !run { l.push(w::MenuRow::item("bash", "Commands").desc("Can run commands (each one still asks, unless a rule allows it)").icon(IconName::SquareTerminal)); }
    if !bypass { l.extend(presets.iter().filter(|(k, _)| !own.contains(k) && !everyone.contains(k)).map(|(k, t)| w::MenuRow::item(format!("p-preset:{k}"), t.clone()).icon(IconName::Shield))); }
    let last = w::MenuRow::item("more", "More tool rules").desc("Claude Code rules this person is always or never allowed").icon(IconName::Settings);
    l.push(if l.len() > 2 { last.sep() } else { last });
    let m = opener("ed-add-tool", l, false, |id, _, cx| if id == "more" { if !with(cx, |e| e.sects.contains("more")) { fact("e-more", "", "", cx) } } else { set(&id, "1", cx) }, window, cx);
    let go = m.go;
    o.child(pressed(chip("ed-add-tool", Some(Ico::Plus), "Add", false, "Add a tool, a permission or a rule").bg(transparent_black()).border_dashed().border_color(T::accent().opacity(z::DASH)), move |e, _, cx| go(e.is_keyboard(), cx)).relative().child(m.at.measure()))
}
/// The permissions a factory offers: (key, words).
pub(super) fn presets_of(d: &Value) -> Vec<(String, String)> { arr(d, "presets").iter().map(|p| (s(p, "key"), s(p, "label"))).collect() }

/// A manager's branches: rows with their people and loop limit; rename, remove, add.
fn branches(d: &Side, n: &Value, p: &mut Fields, window: &mut Window, cx: &mut App) -> Div {
    let l = team::branch_rows(&d.f, tree::node_id(n), &d.v);
    let mut o = div().w_full().flex().flex_col().gap(z::FIELD_GAP)
        .child(div().flex().items_center().gap(T::S_1).pb(T::S_2).child(w::field_label("Branches").line_height(relative(T::LH))).child(div().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(l.len().to_string())));
    if l.is_empty() { o = o.child(hint("None: this node has one way out. Add branches to run several lines of work at the same time, each coming back here.")); }
    let mut list = div().w_full().flex().flex_col().when(!l.is_empty(), |d| d.border_t_1().border_color(T::line()));
    for (i, b) in l.iter().enumerate() {
        let name = if d.renaming == b.id {
            let key = format!("branch-name:{}", b.id);
            div().flex_1().min_w_0().child(line(p, &key, &b.name, "", PLAIN, window, cx)).into_any_element()
        } else {
            let edge = b.edge.clone();
            let t = w::tip(div().id(("ed-branch", i)).flex_shrink(1.).min_w_0().truncate().text_size(T::TX_DESC).font_weight(T::W_500).text_color(T::t1()), "Select the branch's first connection");
            t.cursor_pointer().tab_index(0).role(Role::Button).focus_visible(|s| s.text_color(T::accent())).on_click(move |_, _, cx| fact("e-branch-pick", &edge, "", cx))
                .child(if b.name.is_empty() { "Branch".to_string() } else { b.name.clone() }).into_any_element()
        };
        list = list.child(div().w_full().min_w_0().flex().items_center().gap(T::S_2).h(T::H_CTL).border_b_1().border_color(T::line())
            .child(div().flex().flex_none().text_color(T::t3()).child(w::ico(Ico::Branch, z::ROW_ICON))).child(name)
            .child(div().flex_1().min_w_0().truncate().text_right().text_size(T::TX_META).text_color(if b.bad { T::bad() } else { T::t3() }).child(b.words.clone()))
            .child(hold(w::row_icon_button(("ed-branch-name", i), IconName::Pencil, "Rename"), false, a("e-branch-rename", b.id.clone())))
            .child(hold(w::row_icon_button(("ed-branch-x", i), IconName::X, "Remove the branch"), false, a("e-branch-remove", b.id.clone()))));
    }
    if !l.is_empty() {
        let end = if tree::is_manager_node(Some(n)) { "only this node's Finish leaves the department." } else { "the Director's Finish ends the run." };
        o = o.child(list).child(hint(format!("Each branch is an output of this node: connect it to the branch's first step, and the last step back to this node. Branches run at the same time, each its own loop; {end}")));
    }
    o.child(div().child(hold(w::small_button("ed-branch-add", "Add a branch", Some(IconName::Plus), w::Kind::Ghost), false, a("e-branch-add", ""))))
}

/// Where a manager's Finish leads, and a step added after it.
fn finish_row(f: &Value, at: &str, window: &mut Window, cx: &mut App) -> Div {
    let now = team::finish_words(f, at);
    let to = rules::finish_targets(f, at, true);
    let mut l = vec![w::MenuRow::title("Finish goes to"), w::MenuRow::desc_line("Its parent, or a step of the parent's branch")];
    l.extend(tree::nodes(f).into_iter().filter(|n| to.contains(tree::node_id(n))).map(|n| {
        let r = w::MenuRow::item(tree::node_id(n), if tree::is_director_node(Some(n)) { "Director".into() } else { team::step_name(f, Some(n)) }).on(now.target == tree::node_id(n));
        match tree::node_type(n) { "manager" => r.icon(IconName::Crown), "employee" => r.icon(IconName::User), _ => r }
    }));
    l.push(w::MenuRow::item("+", "Add a step after the Finish").icon(IconName::Plus).sep());
    field("Finish goes to", menu_field("ed-finish", now.text, false, false, l, |id, _, cx| fact("e-finish-to", &id, "", cx), window, cx), "The branch carries on after the Finish and still ends at the Director")
}

/// More: where they run, their skills, their own rules.
fn more(d: &Side, r: &Value, step: Option<&Value>, p: &mut Fields, window: &mut Window, cx: &mut App) -> Div {
    let (f, id) = (&*d.f, tree::node_id(r));
    let director = id == DIRECTOR;
    let mut o = body().pt(T::S_2).child(runs_on(d, p, "runs-on", "Runs on", &s(r, "runsOn"), "This server",
        if director { "Empty: this server. On a PC, the run pauses while that PC is offline." } else { "Empty: this server. On a PC, their steps wait while it is offline; a step can name its own." }, window, cx));
    if let Some(n) = step { o = o.child(step_runs_on(d, n, "This step runs on", "Leave empty to run where the person runs (above). A worker PC's name runs this step there.", p, window, cx)); }
    o = o.child(field("Pinned skills", list_box(p, "pinned", &r["skills"], 0, "frontend-design, run", PLAIN, window, cx), "Comma separated. Same as naming them in the persona."));
    if !director {
        o = o.child(field("Always allowed (this person only)", list_box(p, "allow", &r["tools"]["allow"], 0, "", MONO, window, cx), "Claude Code rules, comma separated, e.g. Bash(npm test:*)"))
            .child(field("Never allowed", list_box(p, "deny", &r["tools"]["deny"], 0, "", MONO, window, cx), ""));
    }
    if let Some(n) = step.filter(|n| tree::is_manager_node(Some(n))) { o = o.child(seat_field(f, n)); }
    let n = team::steps_of(f, id);
    o.child(hint(if director { "The Director runs the whole factory".to_string() } else { format!("In {n} {} of the flow", if n == 1 { "step" } else { "steps" }) }))
}

/// Where this step runs, when not where its person does.
pub(super) fn step_runs_on(d: &Side, n: &Value, label: &'static str, explains: &str, p: &mut Fields, window: &mut Window, cx: &mut App) -> Div {
    let own = tree::person(&d.f, &tree::roster_of_node(Some(n))).map(|r| s(r, "runsOn")).filter(|x| !x.is_empty()).unwrap_or("this server".into());
    runs_on(d, p, "step-runs-on", label, &s(n, "runsOn"), &format!("As the person: {own}"), explains, window, cx)
}

/// Who sits on a manager's node.
pub(super) fn seat_field(f: &Value, n: &Value) -> Div {
    let l = team::manager_choices(f, tree::node_id(n)).into_iter().map(|r| (tree::node_id(r).to_string(), format!("{}{}", team::name_of(Some(r)), if manages(Some(r)) { "" } else { " (becomes a manager)" }))).collect();
    field("Who manages here", pick("seat", l, tree::employee_id(n)), "A manager sits on one node; its branches start here and come back here")
}

// ─── What its buttons do ───

/// A manager, or an employee again.
pub(super) fn role(manager: bool, cx: &mut App) {
    let Some((id, now, why)) = with(cx, |e| e.person().map(|id| { let (now, why) = (manages(tree::person(&e.f, &id)), team::cannot_unmanage(&e.f, &id)); (id, now, why) })) else { return };
    if id == DIRECTOR || now == manager { return; }
    if !manager && let Some(why) = why { flash(&format!("To switch the manager role off: {why}"), cx); return; }
    let who = id.clone();
    mutate("", cx, move |f| if manager { team::make_manager(f, &who, "") } else { team::unmake_manager(f, &who) });
    person_sel(&id, cx);
}

/// The panel of the one they report to.
pub(super) fn reports(cx: &mut App) {
    let to = with(cx, |e| { let id = e.person()?; let h = team::home_of_person(&e.f, &id); Some(tree::roster_of_node(Some(tree::node(&e.f, &h.parent)?))) });
    if let Some(to) = to { of(cx, |p| p.jumped = true); person_sel(&to, cx); }
}

/// Another branch of the step chosen.
pub(super) fn branch_add(cx: &mut App) {
    if !Can::now(cx).branch() { return; }
    let Some(at) = with(cx, |e| e.node().filter(|n| tree::node(&e.f, n).is_some_and(|n| tree::node_type(n) == "manager")).map(String::from)) else { return };
    mutate("", cx, move |f| { team::add_branch(f, &at); });
}

/// Where the chosen manager's Finish goes: a step, or "+" a new one after it.
pub(super) fn finish(to: &str, cx: &mut App) {
    let Some(at) = with(cx, |e| e.node().map(String::from)) else { return };
    if to != "+" { let to = to.to_string(); mutate("", cx, move |f| team::finish_to(f, &at, &to)); return; }
    let made = Rc::new(std::cell::RefCell::new(None));
    let m = made.clone();
    mutate("", cx, move |f| *m.borrow_mut() = team::add_after_finish(f, &at));
    let made = made.borrow_mut().take();
    if let Some(id) = made { select(Some(Sel::Node(id)), cx); }
}

// ─── Who does a step (4a G20), and the team ───

/// The people, and the templates a new one starts from; `to`: the step that waits for one.
pub(super) fn who(d: &Side, to: Option<&str>) -> (AnyElement, Div) {
    let f = &*d.f;
    // (Picked for a step, a person is seated there: a change. Else it opens them.)
    let seats = to.is_some();
    let mut l = div().w_full().flex().flex_col();
    for (i, r) in tree::roster(f).into_iter().enumerate() {
        let id = tree::node_id(r).to_string();
        if to.is_some() && id == DIRECTOR { continue; }
        l = l.child(w::lrow(("ed-who", i), team::name_of(Some(r))).icon(if id == DIRECTOR || manages(Some(r)) { Ico::Crown } else { Ico::User }).sub(role_words(f, &id)).off(seats && held()).tip(if seats && held() { HELD } else { "" }).on(move |_, cx| fact("e-seat", &id, "", cx)));
    }
    let mut t = div().w_full().flex().flex_col();
    for (i, (key, name, desc)) in templates().into_iter().enumerate() {
        t = t.child(w::lrow(("ed-tpl", i), name).icon(if key.is_empty() { Ico::Plus } else { Ico::User }).sub(desc.clone()).off(held()).tip(if held() { HELD.to_string() } else { desc }).on(move |_, cx| fact("e-add-person", &key, "", cx)));
    }
    let head = Head::new(Ico::User, if to.is_some() { "Who does this step" } else { "Team" }, "").no_copy().el();
    let o = body().gap(T::S_2).child(l).child(w::sect("ed-new-person", "Someone new")).child(t).child(hint(if to.is_some() { "They do this step. Templates are starting points: change the persona however you like." } else { TEMPLATES }));
    (head, o)
}

/// Someone of the team picked there: they do the step that waits, or their panel opens.
pub(super) fn seat(id: &str, cx: &mut App) {
    if !with(cx, |e| tree::person(&e.f, id).is_some()) { return; }
    let Some(at) = with(cx, |e| if e.side == InSide::Team { e.add_to.clone() } else { None }) else { person_sel(id, cx); return };
    let (at2, who) = (at.clone(), id.to_string());
    mutate("", cx, move |f| if let Some(n) = node_mut(f, &at2) { n["employeeId"] = json!(who); });
    select(Some(Sel::Node(at)), cx);
}
