//! "Collaborators": who else has access, to what and for how long, and what
//! is done with it. Inviting someone is `invite`.

use super::{ask, card, invite, rules::{self, Grant, Merge, Person}, sizes, store::{self, Store}, Ask};
use crate::{homepool::sheet::{self, Field, Kind}, services::kit};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::json;

pub fn view(s: &Store, window: &mut Window, cx: &mut App) -> Vec<AnyElement> {
    let mut out: Vec<AnyElement> = vec![];
    if let Some(e) = &s.people.why { out.push(w::not_loaded("info-people-why", "the collaborators", e, Some(w::act(|_, cx| store::load_people(cx)))).name("collaborators").icon(Ico::Server).again(s.people.is.is_some()).into_any_element()); }
    let Some((list, sb)) = &s.people.is else { return out };
    if !sb.ok {
        // Without it a collaborator's shell reaches the whole machine, so nothing is handed out.
        let n = w::notice("info-sandbox", w::Tone::Warn, sb.words.clone());
        out.push(if sb.fix { n.action("Set up", None, set_up) } else { n }.into_any_element());
    } else if list.is_empty() {
        out.push(card::empty(w::empty_state("Nobody else has access").icon(Ico::UserPlus).body("Someone you invite sees only the projects you choose, in a working copy of their own.")));
    }
    out.extend(list.iter().map(|p| person(s, p, window, cx)));
    out
}

fn person(s: &Store, p: &Person, window: &mut Window, cx: &mut App) -> AnyElement {
    let menu = {
        let (id, id2) = (p.id.clone(), p.id.clone());
        w::row_menu(ElementId::Name(format!("info-person-{}", p.id).into()), &p.name, move |cx| store::read(cx, |s| s.person(&id).map(|p| {
            let mut m = vec![w::MenuRow::item("reissue", "New passcode").icon(IconName::Key), w::MenuRow::item("limit", if p.limit > 0. { "Change the limit" } else { "Set a limit" }).icon(IconName::ChartBar)];
            if p.used > 0. { m.push(w::MenuRow::item("reset", "Reset the count").icon(IconName::RotateCcw)); }
            m
        }).unwrap_or_default()), move |what, window, cx| do_it(&id2, &what, window, cx)).tip(format!("More for {}", p.name))
    };
    let head = div().id("head").flex().items_center().gap(T::S_2).py(T::S_2).px(T::S_3)
        .child(div().flex().flex_col().flex_1().min_w_0().line_height(relative(T::LH)).child(w::find::mark(p.name.clone()))
            .child(div().text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child(p.name.clone()))
            .child(div().text_size(T::TX_META).text_color(T::t2()).child(p.sub.clone())))
        .child(menu.button(window, cx));
    let head = div().child(menu.on(head, window, cx))
        .when_some(p.share(), |d, x| d.child(div().px(T::S_3).pb(T::S_3).child(w::meter_line(x, None, if p.full() { "bad" } else { "" }))));
    let mut c = w::list_card().block(head);
    for g in &p.grants { c = c.block(grant(s, p, g, window, cx)); }
    if !p.sites.is_empty() { c = c.block(sites(s, p)); }
    c.into_any_element()
}

fn grant(s: &Store, p: &Person, g: &Grant, window: &mut Window, cx: &mut App) -> AnyElement {
    let name = s.project_name(&g.project);
    let (id, id2) = (g.id.clone(), g.id.clone());
    let menu = w::row_menu(ElementId::Name(format!("info-grant-{}", g.id).into()), format!("{} in {name}", p.name), move |cx| store::read(cx, |s| s.grant(&id).map(|(_, g)| vec![
        w::MenuRow::item("extend", "Extend").icon(IconName::Clock),
        w::MenuRow::item("merge", "Merge").icon(IconName::GitMerge),
        if g.revoked { w::MenuRow::item("restore", "Restore").icon(IconName::RotateCcw) } else { w::MenuRow::item("revoke", "Revoke").icon(IconName::Slash) },
        w::MenuRow::item("remove", "Remove").icon(IconName::Trash).danger().sep(),
    ]).unwrap_or_default()), move |what, window, cx| do_it(&id2, &what, window, cx)).tip(format!("More for {} in {name}", p.name));
    let line = div().id(ElementId::Name(format!("info-grant-row-{}", g.id).into())).flex().items_center().gap(T::S_2).min_h(T::H_ROW - px(1.)).py(sizes::ROW_PY).px(T::S_3).text_size(T::TX).line_height(relative(T::LH))
        .child(div().flex().flex_col().flex_1().min_w_0().child(div().truncate().font_weight(T::W_500).text_color(T::t1()).child(name))
            .child(w::tip(div().id("branch"), "Their branch").font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t2()).child(g.branch.clone())))
        .child(card::end(g.left.clone(), g.off))
        .child(menu.button(window, cx));
    menu.on(line, window, cx).into_any_element()
}

/// The sites their chats may reach, each taken away by its ×.
fn sites(s: &Store, p: &Person) -> AnyElement {
    let who = p.id.clone();
    div().flex().flex_wrap().items_center().gap_x(T::S_2).gap_y(T::S_1).py(T::S_2).px(T::S_3).text_size(T::TX_META).line_height(relative(1.5))
        .child(div().text_color(T::t3()).child("Allowed sites"))
        .children(p.sites.iter().enumerate().map(|(i, x)| {
            let (id, host) = (who.clone(), x.clone());
            div().flex().items_center().gap(T::S_05).max_w_full().pl(T::S_2).rounded(T::R_CTL).border_1().border_color(T::line_2()).text_color(T::t2())
                .child(div().min_w_0().truncate().font_family(T::MONO_DS).child(x.clone()))
                .child(w::disabled(w::row_icon_button(("info-site", i), IconName::X, "Remove, from their next chat on"), s.busy.contains(&format!("{who} {x}"))).px_0().on_click(move |_, _, cx| drop_site(&id, &host, cx)))
        })).into_any_element()
}

pub fn drop_site(id: &str, host: &str, cx: &mut App) {
    let k = format!("{id} {host}");
    if store::read(cx, |s| s.busy.contains(&k)) { return; }
    store::upd(cx, store::Part::People, |s| s.busy.push(k.clone()));
    store::team_now(json!({ "action": "removeDomain", "id": id, "host": host }), format!("{host} removed. Their next chat asks for it again"), cx, move |cx| { store::upd(cx, store::Part::People, |s| s.busy.retain(|b| *b != k)); });
}

// ─── What is done with them ───

/// Their own (reissue | limit | reset) or one project's (extend | merge | restore | revoke | remove), by a grant's id.
pub fn do_it(id: &str, what: &str, window: &mut Window, cx: &mut App) {
    let Some((name, project, p)) = store::read(cx, |s| s.grant(id).map(|(p, g)| (p.name.clone(), s.project_name(&g.project), p.clone()))) else { return };
    let act = |action: &str| json!({ "action": action, "id": id });
    let q = |title: String, words: &str, ok: &'static str, danger: bool, window: &mut Window, cx: &mut App, body: serde_json::Value| ask(Ask { title, words: words.into(), ok, danger, names: vec![] }, move |cx, done| store::team(body.clone(), cx, done), |_, cx| store::load_people(cx), window, cx);
    match what {
        "reissue" => invite::reissue(id, p, window, cx),
        "limit" => limit(id, &p, window, cx),
        "reset" => q(format!("Reset the count for {name}?"), "Their tokens are counted from 0 again.", "Reset", false, window, cx, act("resetUsage")),
        "extend" => extend(id, format!("Extend {name} in {project}"), window, cx),
        "merge" => merge(id, name, project, cx),
        "restore" => store::team_now(json!({ "action": "update", "id": id, "revoked": false }), format!("{name} has access to {project} again"), cx, |_| {}),
        "revoke" => q(format!("Revoke {name} in {project}?"), "They lose access now and their chats there close. Their working copy and branch stay, and you can restore the access.", "Revoke", true, window, cx, act("revoke")),
        "remove" => q(format!("Remove {name} from {project}?"), "Their access ends and their working copy is deleted: what they did not commit is lost. Commits not merged yet stay on their branch.", "Remove", true, window, cx, act("remove")),
        _ => {}
    }
}

/// How long access lasts: a number of days or hours, and the day it ends right under them.
pub fn lasts_fields(amount: &str, unit: &str) -> Vec<Field> {
    let units = [("days", "Days"), ("hours", "Hours")].map(|(a, b)| (a.to_string(), b.to_string())).to_vec();
    vec![Field::new("amount", "Access lasts", Kind::Number { min: 1., max: 8760. }, amount).required().check(rules::lasts_why), Field::new("unit", "Days or hours", Kind::Select(units), unit).beside(), Field::new("until", "", Kind::Line(rules::until), "")]
}
pub const LIMIT_HINT: &str = "2M or 500k";

fn sheet(title: String, ok: &'static str, fields: Vec<Field>, body: impl Fn(&sheet::Values) -> serde_json::Value + 'static, window: &mut Window, cx: &mut App) {
    sheet::open(sheet::Opts { title, intro: "", ok, icon: None, fields, alert: String::new() }, move |v, reply, _, cx| store::team(body(v), cx, move |r, cx| match r {
        Ok(_) => { reply.done(cx, |_, _| {}); store::load_people(cx); }
        Err(e) => reply.refused(e, cx),
    }), window, cx);
}
fn extend(id: &str, title: String, window: &mut Window, cx: &mut App) {
    let id = id.to_string();
    sheet(title, "Extend", lasts_fields("7", "days"), move |v| json!({ "action": "update", "id": id, "hours": rules::hours_of(v) }), window, cx);
}
fn limit(id: &str, p: &Person, window: &mut Window, cx: &mut App) {
    let id = id.to_string();
    let now = if p.limit > 0. { rules::tokens(p.limit) } else { String::new() };
    sheet(format!("Token limit for {}", p.name), "Save", vec![Field::new("limit", "Tokens", Kind::Words { hint: LIMIT_HINT }, now).check(rules::limit_why).desc("Over all their projects. Empty: no limit.")],
        move |v| json!({ "action": "setLimit", "id": id, "tokenLimit": rules::limit_of(v) }), window, cx);
}

/// What their branch brings, and what conflicts, before anything is merged.
fn merge(id: &str, name: String, project: String, cx: &mut App) {
    let id = id.to_string();
    store::team(json!({ "action": "mergePreview", "id": id }), cx, move |r, cx| {
        let p = match r { Ok(p) => p, Err(e) => return kit::err(cx, &e) };
        match rules::merge_words(&name, &project, &p) {
            Merge::Nothing(t) => kit::info(cx, &t),
            Merge::Conflicts(title, words) => kit::with_window(cx, |window, cx| w::ask_buttons(window, cx, &title, &words, &["Close"], 0, 0, |_, _, _| {})),
            Merge::Ask(title, words) => kit::with_window(cx, |window, cx| ask(Ask { title, words, ok: "Merge", danger: false, names: vec![] }, move |cx, done| store::team(json!({ "action": "merge", "id": id }), cx, done), |v, cx| {
                kit::ok(cx, &format!("Merged {} into {}", kit::s(v, "merged"), kit::s(v, "into")));
                store::load_people(cx);
            }, window, cx)),
        }
    });
}

pub fn set_up(window: &mut Window, cx: &mut App) {
    ask(Ask { title: "Set up the sandbox?".into(), words: "It installs bubblewrap and socat on this server with sudo, and adds an AppArmor profile that lets bubblewrap make sandboxes. Collaborators\u{2019} shells then stay in their own working copy.".into(), ok: "Set up", danger: false, names: vec![] },
        |cx, done| store::team(json!({ "action": "sandboxSetup" }), cx, done), |_, cx| { kit::ok(cx, "The sandbox is ready"); store::load_people(cx); }, window, cx);
}
