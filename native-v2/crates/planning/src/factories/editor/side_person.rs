//! The side's pane on a person, and the team (Roster).

use super::*;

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
            for t in EDIT_TOOLS { model::toggle(&mut r["tools"]["deny"], t, v != "1"); }
        }
        "pinned" => r["skills"] = json!(items(k, v)),
        "allow" | "deny" => set_in(r, &["tools", k], json!(items(k, v))),
        x if x.starts_with("p-preset:") => {
            let key = &x["p-preset:".len()..];
            if everyone.iter().any(|e| e == key) { return; }
            model::toggle(&mut r["presets"], key, v == "1");
        }
        _ => {}
    }
}

pub(super) fn team_insp(d: &Insp, p: Stateful<Div>) -> Stateful<Div> {
    let mut list = div().flex().flex_col().gap(T::SP_4);
    for (i, pp) in d.people.iter().enumerate() {
        list = list.child(w::list_row(("e-person", i), if pp.manager { IconName::Crown } else { IconName::User }, pp.name.clone(), pp.meta.clone(), "", false)
            .on_click(a("e-person", pp.id.clone())));
    }
    let mut pills = div().flex().flex_wrap().gap(T::SP_6);
    let dd = data();
    for (i, o) in d.personas.iter().enumerate() {
        // Its title: the persona it starts from.
        let persona = arr(&dd, "personas").iter().find(|p| s(p, "key") == o.id && !o.id.is_empty()).map(|p| s(p, "persona")).unwrap_or_default();
        let b2 = btn(("e-tpl", i), &o.label, Some(IconName::Plus), "", true, false);
        let b2 = if persona.is_empty() { b2 } else { b2.tooltip(persona) };
        pills = pills.child(b2.on_click(a("e-add-person", o.id.clone())));
    }
    p.child(pane_title("Team", false, false, "", "")).child(list).child(sub("ADD SOMEONE")).child(pills)
        .child(note("hint", "Templates are starting points: change the persona however you like."))
}

pub(super) fn person_insp(d: &Insp, p: Stateful<Div>, fx: &mut Draw, window: &mut Window, cx: &mut Context<parts::P>) -> Stateful<Div> {
    let more = fx.s.more_open;
    let mut p = issues(p.child(pane_title(if d.manager { "Manager" } else { "Employee" }, true, !d.manager, "Remove from the team", "e-remove-person")), &d.issues, false);
    p = p.child(field("Name", "", "", line("p-name", &d.name, "", false, fx, window, cx)))
        .child(field("Persona", "", "Who they are and how they work. They read it and act as it says. /skill-name names a skill they should use.", skill_text("persona", &d.persona, "", 9, &d.mentions_p, fx, window, cx)))
        .child(pair(field("Model", "", "", pick_text("e-model", model::model_options(&d.model), &d.model, "model")),
            field("Effort", "", "", pick_text("e-effort", model::effort_options(&d.effort), &d.effort, "effort"))));
    if !d.manager {
        p = p.child(field("Memory", "", &d.memory_hint, pick("e-memory", vec!["Keeps memory".into(), "Fresh each time".into()], d.memory_i, "memory")))
            .child(tick("e-canedit", "Can edit files", d.can_edit, true, "can-edit".into()));
    }
    p = p.child(field("Pinned skills", "", "Comma separated. Same as naming them in the persona.", line("pinned", &d.pinned, "frontend-design, run", false, fx, window, cx)));
    if d.show_presets { p = p.child(field("This person may also, without asking", "", "On top of what everyone may (factory settings).", checks("p-preset", &d.p_presets))); }
    p = p.child(w::disclosure("e-more", "More tool rules", more).on_click(a0("e-more")));
    if more {
        p = p.child(field("Always allowed (this person only)", "", "Claude Code rules, comma separated, e.g. Bash(npm test:*).", line("allow", &d.allow, "", true, fx, window, cx)))
            .child(field("Never allowed", "", "", line("deny", &d.deny, "", true, fx, window, cx)));
    }
    if !d.manager { p = p.child(note("hint", d.steps_hint.clone())); }
    p
}
