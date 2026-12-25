//! The left column (3.3.2): what can be added to the flow, then the team by department.

use super::*;

/// Over the palette while a dry run is on (the web's ff-left__why).
const ADD_HELD: &str = "Nothing can be added during a dry run. End it first.";

pub(super) const TEMPLATES: &str = "Templates are starting points: change the persona however you like";

/// A person of the team.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Mate { pub id: String, pub name: String, pub role: team::Role, pub error: bool, pub kind: Option<String> }

/// The left column. `branch`, `note`: why the row is off ("" it is not); `others`: who a note can be left for.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct LeftCol {
    pub branch: &'static str, pub note: &'static str, pub others: Vec<(String, String, bool)>, pub dry: bool, pub sel: String, pub total: usize,
    pub groups: Vec<(String, String, Vec<Mate>)>, pub shut: Shared<BTreeSet<String>>,
}

impl LeftCol {
    pub fn of(e: &E, f: &Value, can: &Can) -> LeftCol {
        let node = e.node().and_then(|n| tree::node(f, n));
        let agent = node.filter(|n| rules::is_agent(n));
        let bad: HashSet<String> = arr(&e.validation, "errors").iter().map(|i| s(i, "employeeId")).filter(|x| !x.is_empty()).collect();
        LeftCol {
            branch: if !can.branch() { NO_BRANCHES } else if node.is_some_and(|n| tree::node_type(n) == "manager") { "" } else { "Select a manager or the Director first" },
            note: if agent.is_some() { "" } else { "Select a person's step first: the note starts there" },
            others: agent.map(|me| tree::nodes(f).into_iter().filter(|n| rules::is_agent(n) && tree::node_id(n) != tree::node_id(me)).map(|n| (tree::node_id(n).to_string(), team::step_name(f, Some(n)), tree::node_type(n) == "manager")).collect()).unwrap_or_default(),
            dry: e.dry.is_some(), sel: e.person().filter(|_| e.side == InSide::None).unwrap_or_default(), total: tree::roster(f).len(), shut: e.shut.clone(),
            groups: team::team_groups(f).into_iter().map(|g| (g.id, g.name, g.people.into_iter().map(|p| Mate { error: bad.contains(&p.id), kind: team::person_kind(f, &p.id), id: p.id, name: p.name, role: p.role }).collect())).collect(),
        }
    }
}

/// What is dragged onto the canvas: a step of a kind.
#[derive(Clone)]
pub(super) struct PalDrag { pub(super) kind: String, label: String }

struct Ghost(String);
impl Render for Ghost {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().flex().items_center().h(T::H_SM).px(T::S_2).rounded(T::R_ITEM).bg(T::bg3()).border_1().border_color(T::accent()).text_size(T::TX_DESC).text_color(T::t1()).child(self.0.clone())
    }
}
fn dragged(d: Stateful<Div>, kind: Option<String>, label: &str) -> Stateful<Div> {
    match kind { Some(kind) => d.on_drag(PalDrag { kind, label: label.to_string() }, |d, _, _, cx| cx.new(|_| Ghost(d.label.clone()))), None => d }
}

/// A row of the column: 6 round, its own ring inside.
fn col_row(id: impl Into<ElementId>) -> Stateful<Div> {
    div().id(id).relative().w_full().flex().flex_none().items_center().gap(T::S_2).px(T::S_2).rounded(T::R_ITEM).border_1().border_color(transparent_black())
}
fn live(d: Stateful<Div>, on: bool) -> Stateful<Div> {
    d.cursor_pointer().tab_index(0).role(Role::Button).when(!on, |d| d.hover(|s| s.bg(T::bg2()))).active(|s| s.bg(T::bg3())).focus_visible(|s| s.border_color(T::accent()))
}

const ROWS: [(&str, Ico, &str); 7] = [("employee:", Ico::User, "Step"), ("decision", Ico::Decide, "Decision"), ("branch", Ico::Branch, "Branch"), ("join", Ico::Join, "Join"), ("wait", Ico::Wait, "Wait"), ("ask", Ico::Ask, "Ask me"), ("note", Ico::Note, "Note")];

pub(super) fn left_view(d: &LeftCol, _: &mut Fields, window: &mut Window, cx: &mut Context<Fields>) -> AnyElement {
    let shut = |k: &str| d.shut.contains(k);
    let fold = |k: &'static str| move |_: &mut Window, cx: &mut App| fact("e-shut", k, "", cx);
    let mut o = div().id("ed-left").size_full().flex().flex_col().overflow_y_scroll().bg(T::bg1()).border_r_1().border_color(T::line()).text_color(T::t1()).line_height(relative(T::LH)).pt(T::S_2).px(T::S_2).pb(T::S_4)
        // (A dry run: nothing is added until it ends; the web's .ff-hint .ff-left__why.)
        .when(d.dry, |o| o.child(div().id("ed-dry-why").w_full().flex_none().pt(T::S_1).px(T::S_2).pb(T::S_2).role(Role::Status).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3())
            .child(w::find::mark(ADD_HELD)).child(ADD_HELD)))
        .child(div().w_full().flex_none().px(T::S_2).child(w::sect("ed-add-head", "Add to the flow").folds(!shut("add"), fold("add"))));
    if !shut("add") { for (kind, icon, label) in ROWS { o = o.child(add_row(d, kind, icon, label, window, cx)); } }
    o = o.child(div().w_full().flex_none().mt(T::S_4).px(T::S_2).child(w::sect("ed-team-head", "Team").n(d.total).folds(!shut("team"), fold("team"))));
    if shut("team") { return o.into_any_element(); }
    for (g, name, people) in &d.groups {
        let key = format!("d:{g}");
        let closed = shut(&key);
        let k = key.clone();
        o = o.child(live(col_row(SharedString::from(format!("ed-{key}"))), false).h(T::H_SM).text_size(T::TX_META).text_color(T::t2()).aria_expanded(!closed).on_click(move |_, _, cx| fact("e-shut", &k, "", cx))
            .child(div().flex().flex_none().text_color(T::t3()).child(w::ico(if closed { Ico::ChevronRight } else { Ico::ChevronDown }, T::IC_CHEV)))
            .child(div().flex_1().min_w_0().truncate().child(name.clone()))
            .child(div().flex_none().font_family(T::MONO_DS).text_size(T::TX_SMALL).text_color(T::t3()).child(people.len().to_string())));
        if !closed { o = o.children(people.iter().map(|m| mate(d, m))); }
    }
    let m = opener("ed-add-person", template_rows(), false, |id, _, cx| { with(cx, |e| e.add_to = None); fact("e-add-person", &id, "", cx) }, window, cx);
    let go = m.go;
    // A dry run: off, its tip says why (a person still opens).
    let add = w::small_button("ed-add-person", "Add a person", Some(IconName::Plus), w::Kind::Ghost);
    let add = if d.dry { w::disabled(add, true).tooltip("End the dry run first") } else { add.on_click(move |e, _, cx| go(e.is_keyboard(), cx)) };
    o.child(div().relative().flex_none().self_start().mt(T::S_2).ml(T::S_1).child(add).child(m.at.measure())).into_any_element()
}

fn add_row(d: &LeftCol, kind: &'static str, icon: Ico, label: &'static str, window: &mut Window, cx: &mut App) -> AnyElement {
    let why = match kind { _ if d.dry => "End the dry run first", "branch" => d.branch, "note" => d.note, _ => "" };
    let off = !why.is_empty();
    let drags = !off && !matches!(kind, "branch" | "note");
    let id = SharedString::from(format!("ed-add-{}", kind.trim_end_matches(':')));
    let menu = match kind {
        "decision" => Some(vec![w::MenuRow::title("Decision"), w::MenuRow::item("decision:yesno", "Yes or no"), w::MenuRow::item("decision:one", "Pick one"), w::MenuRow::item("decision:many", "Pick any").desc("Runs them in parallel; comes with its Join")]),
        "note" => {
            let mut l = vec![w::MenuRow::title("Leave a note for"), w::MenuRow::desc_line("A note waits in their inbox until the flow reaches them")];
            l.extend(d.others.iter().map(|(id, name, crown)| w::MenuRow::item(id.clone(), name.clone()).icon(if *crown { IconName::Crown } else { IconName::User })));
            if d.others.is_empty() { l.push(w::MenuRow::item("", "No one else in the flow yet").off(true)); }
            Some(l)
        }
        _ => None,
    };
    let row = w::tip(col_row(id.clone()), if off { why } else if drags { "Drag onto the canvas, or tap to add" } else { "" }).h(T::H_CTL).text_size(T::TX_DESC)
        .child(div().flex().flex_none().text_color(T::t3()).child(w::ico(icon, z::ADD_ICON))).child(div().flex_1().min_w_0().truncate().child(label))
        .when(kind == "branch", |d| d.child(div().flex_none().text_size(T::TX_META).text_color(T::t3()).child("Manager only")));
    // (Off, the keys still come to it, and its tip says why.)
    if off { return row.text_color(T::t3()).tab_index(0).aria_label(format!("{label}: {why}")).focus_visible(|s| s.border_color(T::accent())).into_any_element(); }
    let row = dragged(live(row, false), drags.then(|| if kind == "decision" { "decision:yesno".to_string() } else { kind.to_string() }), label);
    match menu {
        Some(l) => {
            let m = opener(id, l, false, move |x, _, cx| if !x.is_empty() { fact(if kind == "note" { "e-note" } else { "e-add" }, &x, "", cx) }, window, cx);
            let go = m.go;
            row.on_click(move |e, _, cx| go(e.is_keyboard(), cx)).child(m.at.measure()).into_any_element()
        }
        None => row.on_click(move |_, _, cx| if kind == "branch" { fact("e-branch-add", "", "", cx) } else { fact("e-add", kind, "", cx) }).into_any_element(),
    }
}

fn mate(d: &LeftCol, m: &Mate) -> AnyElement {
    let (on, id) = (d.sel == m.id, m.id.clone());
    let (icon, c) = match m.role { team::Role::Director => (Ico::Crown, T::warn()), team::Role::Manager => (Ico::Crown, T::accent()), _ => (Ico::User, T::t3()) };
    let kind = m.kind.clone().filter(|_| !d.dry);
    let row = w::tip(col_row(SharedString::from(format!("ed-mate-{id}"))), if kind.is_some() { "Tap to open; drag onto the canvas to add a step for them" } else { "" }).h(T::H_SM).pl(z::PERSON_LEFT).text_size(T::TX_DESC).when(on, |d| d.bg(T::bg3()).aria_selected(true))
        .child(div().flex().flex_none().text_color(c).child(w::ico(icon, z::CHIP_ICON))).child(div().flex_1().min_w_0().truncate().child(m.name.clone()))
        .when(m.error, |d| d.child(div().id("err").flex_none().size(z::ERR_DOT).rounded_full().bg(T::bad()).aria_label("Has an error")));
    dragged(live(row, on), kind, &m.name).on_click(move |_, _, cx| fact("e-person", &id, "", cx)).into_any_element()
}

// ─── The team ───

/// The persona templates and Blank: (key, name, the persona's first words).
pub(super) fn templates() -> Vec<(String, String, String)> {
    let short = |t: String| if t.chars().count() > 90 { t.chars().take(90).collect::<String>() + "\u{2026}" } else { t };
    arr(&data(), "personas").iter().map(|p| (s(p, "key"), s(p, "name"), short(tree::shown_persona(&s(p, "persona"))))).chain([(String::new(), "Blank".to_string(), String::new())]).collect()
}
fn template_rows() -> Vec<w::MenuRow> {
    let mut l = vec![w::MenuRow::title("Add a person"), w::MenuRow::desc_line(TEMPLATES)];
    l.extend(templates().into_iter().map(|(k, n, t)| if k.is_empty() { w::MenuRow::item("", n).icon(IconName::Plus).sep() } else { w::MenuRow::item(k, n).desc(t).icon(IconName::User) }));
    l
}

/// Someone new, from a template ("" a blank one): their panel opens, and the step that waited for them has them.
pub(super) fn add_person(key: &str, cx: &mut App) {
    let dd = data();
    let tpl = arr(&dd, "personas").iter().find(|p| s(p, "key") == key && !key.is_empty()).cloned();
    let (who, at) = with(cx, |e| {
        let skills: HashSet<String> = e.known.iter().map(|x| x.0.clone()).collect();
        (team::new_person(tpl.as_ref(), &e.f, (!skills.is_empty()).then_some(&skills)), e.add_to.clone())
    });
    let id = s(&who, "id");
    let id2 = id.clone();
    mutate("", cx, move |f| {
        if !f["roster"].is_array() { f["roster"] = json!([]); }
        if let Some(l) = f["roster"].as_array_mut() { l.push(who); }
        if let Some(n) = at.and_then(|at| node_mut(f, &at)) && tree::employee_id(n).is_empty() { n["employeeId"] = json!(id2); }
    });
    if with(cx, |e| tree::person(&e.f, &id).is_some()) { person_sel(&id, cx); }
}

/// Out of the team, and their steps out of the flow; a manager whose department holds something stays.
pub(super) fn remove_person(id: &str, cx: &mut App) {
    let Some(id) = with(cx, |e| if id.is_empty() { e.person() } else { Some(id.to_string()) }).filter(|i| i != DIRECTOR) else { return };
    let Some((name, steps, why)) = with(cx, |e| tree::person(&e.f, &id).map(|r| (s(r, "name"), team::steps_of(&e.f, &id), team::cannot_unmanage(&e.f, &id)))) else { return };
    if let Some(why) = why {
        confirm(format!("{} runs a department and cannot be removed yet", if name.is_empty() { "This person" } else { &name }), &why, "OK", false, cx, |_| {});
        return;
    }
    let says = match steps { 0 => String::new(), 1 => "Their 1 step goes from the flow too".into(), n => format!("Their {n} steps go from the flow too") };
    let gn = with(cx, |e| e.gn);
    confirm(format!("Remove {} from the team?", if name.is_empty() { "this person" } else { &name }), &says, "Remove", true, cx, move |cx| {
        if with(cx, |e| e.gn != gn) { return; }
        mutate("", cx, move |f| team::remove_person(f, &id));
        select(None, cx);
    });
}
