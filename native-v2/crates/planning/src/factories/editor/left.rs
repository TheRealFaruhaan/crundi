//! The left column: the people and the steps to add.

use super::*;

pub(super) fn remove_person(cx: &mut App) {
    let Some(id) = with(cx, |e| e.roster_sel.clone()) else { return };
    let (name, steps) = with(cx, |e| (arr(&e.f, "roster").iter().find(|r| s(r, "id") == id).map(|r| s(r, "name")).filter(|x| !x.is_empty()).unwrap_or_else(|| "this person".into()), model::steps_of(&e.f, &id)));
    let msg = format!("Remove {name} from the team{}?", if steps > 0 { format!(" and their {steps} step{} from the flow", if steps == 1 { "" } else { "s" }) } else { String::new() });
    parts::confirm(cx, "Remove", &msg, "Remove", true, move |ok, cx| {
        if !ok { return; }
        let id2 = id.clone();
        mutate("", cx, move |f| {
            let gone: Vec<String> = arr(f, "nodes").iter().filter(|x| s(x, "type") == "employee" && s(x, "employeeId") == id2).map(|x| s(x, "id")).collect();
            let set: HashSet<String> = gone.iter().cloned().collect();
            let nodes: Vec<Value> = arr(f, "nodes").iter().filter(|x| !set.contains(&s(x, "id"))).cloned().map(|mut x| { if s(&x, "type") == "decision" && s(&x["decision"], "answeredBy") == id2 { x["decision"]["answeredBy"] = Value::Null; } x }).collect();
            let edges: Vec<Value> = arr(f, "edges").iter().filter(|e| !set.contains(&s(e, "source")) && !set.contains(&s(e, "target"))).cloned().collect();
            let roster: Vec<Value> = arr(f, "roster").iter().filter(|r| s(r, "id") != id2).cloned().collect();
            f["nodes"] = Value::Array(nodes); f["edges"] = Value::Array(edges); f["roster"] = Value::Array(roster);
        });
        with(cx, |e| e.roster_sel = None);
        render_model(cx);
    });
}

pub(super) fn add_person(key: &str, cx: &mut App) {
    let dd = data();
    let tpl = arr(&dd, "personas").iter().find(|p| s(p, "key") == key).cloned();
    let skills: Vec<String> = with(cx, |e| e.known.iter().map(|x| x.0.clone()).collect());
    let emp = with(cx, |e| model::new_employee(tpl.as_ref(), &e.f, if skills.is_empty() { None } else { Some(skills.as_slice()) }));
    let id = s(&emp, "id");
    let add_to = with(cx, |e| e.roster_add_to.clone());
    let id2 = id.clone();
    mutate("", cx, move |f| {
        let mut r = arr(f, "roster").to_vec(); r.push(emp); f["roster"] = Value::Array(r);
        // The step it was added for now names them.
        if let Some(nid) = add_to { if let Some(nd) = node_mut(f, &nid) { nd["employeeId"] = json!(id2); } }
    });
    with(cx, |e| e.roster_sel = Some(id));
    render_model(cx);
}

/// A palette item (.ff-pal-item): a click adds it in the middle of the view; dragged onto the canvas, where it is let go.
#[derive(Clone)]
pub(super) struct PalDrag { pub(super) kind: String, label: String }

pub(super) struct PalGhost(String);

impl Render for PalGhost {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().px(T::SP_10).h(T::CONTROL_SM).flex().items_center().rounded(T::R_FIELD).bg(T::bg_card()).border_1().border_color(T::accent()).text_size(T::TEXT_12).child(self.0.clone())
    }
}

pub(super) fn pal_item(i: usize, label: &str, icon: IconName, ghost: bool, kind: String, hint: &str) -> Stateful<Div> {
    let k2 = kind.clone();
    let el = div().id(("e-pal", i)).flex().items_center().gap(T::SP_8).px(T::SP_8).h(T::CONTROL_SM + T::SP_2).rounded(T::R_FIELD).border_1().border_color(T::border())
        .when(!ghost, |d| d.bg(T::bg_card())).hover(|d| d.border_color(T::accent())).cursor_grab()
        .text_color(if ghost { T::text_secondary() } else { T::text() })
        .child(w::icon(icon, T::ICON_MD)).child(div().flex_1().min_w_0().truncate().text_size(T::TEXT_12).child(label.to_string()))
        .on_click(move |_, _, cx| fact("e-add", &k2, "", cx))
        .on_drag(PalDrag { kind, label: label.to_string() }, |d, _, _, cx| cx.new(|_| PalGhost(d.label.clone())));
    w::tip(el, hint.to_string())
}

/// The Palette (.ff-palette): the people, someone new, the flow's steps.
pub(super) fn palette(people: &[Opt]) -> Vec<AnyElement> {
    let mut out = vec![sub("PEOPLE").into_any_element()];
    let mut i = 0;
    for p in people { out.push(pal_item(i, &p.label, IconName::User, false, format!("employee:{}", p.id), "").into_any_element()); i += 1; }
    out.push(pal_item(i, "Someone new", IconName::Plus, true, "employee:".into(), "").into_any_element());
    out.push(sub("FLOW").into_any_element());
    for (label, icon, kind, hint) in [("Yes / no question", IconName::GitBranch, "decision:yesno", ""), ("Pick one", IconName::GitBranch, "decision:one", ""), ("Pick any (parallel)", IconName::GitBranch, "decision:many", "Comes with its Join"),
        ("Join", IconName::GitMerge, "join", ""), ("Ask me", IconName::MessageCircleQuestionMark, "ask", ""), ("Wait", IconName::Clock, "wait", "A time, a command, a signal")] {
        i += 1;
        out.push(pal_item(i, label, icon, false, kind.into(), hint).into_any_element());
    }
    out.push(note("hint", "Drag onto the canvas, or tap to add. Connect an output (bottom) to a step's top. Drag from the side dot of a person to leave a note.").into_any_element());
    out
}

pub(super) fn palette_view(people: &Shared<Vec<Opt>>, _: &mut parts::P, _: &mut Window, _: &mut Context<parts::P>) -> AnyElement {
    div().id("e-palette").flex().flex_col().size_full().bg(T::bg_secondary()).border_r_1().border_color(T::border()).overflow_y_scroll().p(T::SP_12).gap(T::SP_10)
        .children(palette(people)).into_any_element()
}
