//! Inviting someone: the form, Git for a project that has none yet, and the
//! passcode, shown once (homepool's `once`). Refused, the form comes back
//! with what was typed in it and says why.

use super::{people::{lasts_fields, LIMIT_HINT}, rules::{self, Person}, store};
use crate::{homepool::{once, sheet::{self, Field, Kind, Values}}, services::kit};
use crundi_core::api::{Api, ApiError, ApiResult};
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

pub fn open(window: &mut Window, cx: &mut App) { form(None, String::new(), window, cx); }

/// The form, with what was typed before and why it was refused.
fn form(was: Option<Values>, why: String, window: &mut Window, cx: &mut App) {
    let of = |k: &str, or: &str| was.as_ref().and_then(|v| v.get(k)).cloned().unwrap_or(or.into());
    let projects = store::read(cx, |s| s.choices());
    let mut fields = vec![
        Field::new("name", "Their name", Kind::Words { hint: "" }, of("name", "")).required().desc("They type this to sign in."),
        Field::new("telegram", "Telegram username (optional)", Kind::Words { hint: "" }, of("telegram", "")).desc("With it they can sign in with Telegram instead of a passcode."),
    ];
    fields.extend(lasts_fields(&of("amount", "7"), &of("unit", "days")));
    fields.push(Field::new("limit", "Token limit (optional)", Kind::Words { hint: LIMIT_HINT }, of("limit", "")).check(rules::limit_why).desc("Over all their projects. Their chat stops when it is reached; you can change it later."));
    fields.push(Field::new("projects", "Projects", Kind::Checks(projects), of("projects", "")).desc("Each has a working copy and a branch of its own."));
    sheet::open(sheet::Opts { title: "Invite someone".into(), intro: "", ok: "Create access", icon: None, fields, alert: why }, |v, reply, _, cx| {
        if sheet::picked(&v["projects"]).is_empty() { return reply.refused("Choose at least one project", cx); }
        let v = v.clone();
        create(v.clone(), cx, move |r, cx| match r {
            Ok(d) => { reply.done(cx, |_, _| {}); made(&v, &d, cx); }
            // One project that is no repository yet: it is offered, not only refused.
            Err((_, needs)) if needs.len() == 1 => reply.done(cx, move |_, cx| set_up_git(v, needs[0].clone(), cx)),
            Err((why, _)) => reply.refused(why, cx),
        });
    }, window, cx);
}

/// Refused: why, and the projects that are no repository yet.
type Made = Result<Value, (String, Vec<String>)>;
fn create(v: Values, cx: &mut App, done: impl FnOnce(Made, &mut App) + 'static) {
    let body = json!({ "action": "create", "name": v["name"].trim(), "telegram": v["telegram"].trim(), "hours": rules::hours_of(&v), "projects": sheet::picked(&v["projects"]), "tokenLimit": rules::limit_of(&v) });
    kit::go(cx, move |api| whole(api, &body), move |r, cx| done(match r {
        Ok(d) if d.get("ok") != Some(&Value::Bool(false)) => Ok(d),
        Ok(d) => Err((Some(kit::s(&d, "error")).filter(|e| !e.is_empty()).unwrap_or("That did not work".into()), kit::strs(&d, "needsGit"))),
        Err(ApiError::Status(..)) => Err((kit::TOO_OLD.into(), vec![])),
        Err(_) => Err(("Could not reach the server".into(), vec![])),
    }, cx));
}
/// The answer whole, whatever its status: a refusal says more than its words.
fn whole(api: &Api, body: &Value) -> ApiResult {
    let (st, text) = api.post_with_progress("/api/collaborators", body.to_string().as_bytes(), &|_, _| {})?;
    let d: Option<Value> = serde_json::from_str(&text).ok().filter(Value::is_object);
    match (st, d) {
        (0, _) => Err(ApiError::Net("no answer".into())),
        (404, d) if d.as_ref().is_none_or(|d| ["", "Not found"].contains(&kit::s(d, "error").as_str())) => Err(ApiError::Status(404, String::new())),
        (_, Some(mut d)) => { if st >= 400 { d["ok"] = json!(false); } Ok(d) }
        (st, None) => Ok(json!({ "ok": false, "error": format!("The server answered {st}") })),
    }
}

fn made(v: &Values, d: &Value, cx: &mut App) {
    let rows = kit::arr(d, "collaborators");
    let failed = kit::strs(d, "failed");
    store::load_people(cx);
    if !failed.is_empty() { kit::err(cx, &failed.join("; ")); }
    let (name, code) = (v["name"].trim(), kit::s(d, "passcode"));
    if !code.is_empty() {
        let ends = rows.first().map(|r| rules::people(&[*r], 0.)[0].ends).unwrap_or(0.);
        shown(format!("Access for {name}"), name, code, rows.iter().map(|r| kit::s(r, "project")).collect(), ends, cx);
    } else if kit::t(d, "sharesExisting") { kit::ok(cx, "Added to the access they have. Their passcode is unchanged"); }
}

/// The one time it is seen: it is stored hashed.
fn shown(title: String, name: &str, code: String, projects: Vec<String>, ends: f64, cx: &mut App) {
    let projects = store::read(cx, |s| projects.iter().map(|p| s.project_name(p)).collect::<Vec<_>>()).join(", ");
    let (url, ends) = (kit::base(cx), if ends > 0. { rules::ends(ends) } else { String::new() });
    let all = rules::invite_block(&url, name, &code, &projects, &ends);
    once::passcode(title, [url, name.into(), code, projects, ends], all, cx);
}

/// What the first commit would have in it, asked before it is made; then the access is made as it was typed.
fn set_up_git(v: Values, alias: String, cx: &mut App) {
    store::team(json!({ "action": "gitPreview", "project": alias }), cx, move |r, cx| {
        let p = match r { Ok(p) => p, Err(e) => return kit::with_window(cx, |window, cx| form(Some(v), e, window, cx)) };
        if kit::t(&p, "alreadyGit") { return again(v, cx); }
        let (words, risky) = rules::git_words(&p);
        let title = store::read(cx, |s| format!("Set up Git in {}?", s.project_name(&alias)));
        let f = w::form::Form { title: title.into(), intro: words.into(), ok: "Set up Git and share".into(), lose: risky.into_iter().map(|f| w::form::Lose::file("!", f, 0, 0)).collect(), ..Default::default() };
        kit::with_window(cx, move |window, cx| w::form(window, cx, f, move |_, reply, _, cx| {
            store::team(json!({ "action": "initGit", "project": alias }), cx, move |r, cx| match r { Ok(_) => kit::with_window(cx, |window, cx| reply.done(window, cx)), Err(e) => reply.refused(e, None, cx) });
        }, move |yes, window, cx| if yes { again(v.clone(), cx) } else { form(Some(v.clone()), String::new(), window, cx) }));
    });
}
fn again(v: Values, cx: &mut App) {
    create(v.clone(), cx, move |r, cx| match r { Ok(d) => made(&v, &d, cx), Err((why, _)) => kit::with_window(cx, |window, cx| form(Some(v), why, window, cx)) });
}

pub fn reissue(id: &str, p: Person, window: &mut Window, cx: &mut App) {
    let body = json!({ "action": "reissue", "id": id });
    super::ask(super::Ask { title: format!("Make a new passcode for {}?", p.name), words: "The one they have stops working.".into(), ok: "New passcode", danger: false, names: vec![] }, move |cx, done| store::team(body.clone(), cx, done), move |d, cx| {
        store::load_people(cx);
        let (name, code) = (Some(kit::s(d, "name")).filter(|n| !n.is_empty()).unwrap_or(p.name.clone()), kit::s(d, "passcode"));
        // Their projects and when their access ends, as a new invite says them.
        if !code.is_empty() { shown(format!("New passcode for {}", p.name), &name, code, p.grants.iter().filter(|g| !g.revoked).map(|g| g.project.clone()).collect(), p.ends, cx); }
    }, window, cx);
}
