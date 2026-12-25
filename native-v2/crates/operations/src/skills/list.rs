//! Settings, Skills: the list, by where each skill is.

use super::{kit::{self, arr, n, s, t}, page::{Id, Skills}};
use crundi_theme::Ico;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

const ABOUT: &str = "A skill tells Claude how to do one kind of task. A chat loads its skills when it starts: one already running keeps those it has.";

/// "included with Crundi, from GitHub", or how many files it has.
fn tag(sk: &Value) -> String {
    let own = match sk["origin"].as_str() { Some("bundled") => "included with Crundi", Some("linked") => "a link", _ => "" };
    let l: Vec<&str> = [own, if sk["source"].is_object() { "from GitHub" } else { "" }].into_iter().filter(|t| !t.is_empty()).collect();
    if !l.is_empty() { return l.join(", "); }
    let files = n(sk, "files") as usize;
    if t(sk, "more") { format!("over {files} files") } else { kit::many(files, "file", "files") }
}

/// What is wrong with it, then what it is for.
fn about(sk: &Value) -> String {
    let (problem, desc) = (s(sk, "problem"), s(sk, "description"));
    let first = if problem.is_empty() { String::new() } else { format!("{problem}. ") };
    format!("{first}{}", if !desc.is_empty() { desc } else if problem.is_empty() { "No description".into() } else { String::new() }).trim_end().into()
}

fn here<'a>(p: &'a Skills, scope: &str) -> Vec<&'a Value> { arr(&p.data, "skills").into_iter().filter(|x| s(x, "scope") == scope).collect() }

fn card(l: &[&Value], cx: &Context<Skills>) -> w::ListCard {
    l.iter().fold(w::list_card(), |c, sk| {
        let id = Id::of(sk);
        let key = format!("{}\n{}", id.scope, id.name);
        c.row(w::set_row(kit::row_id(&key), id.name).desc(about(sk)).note(tag(sk)).clip().go(kit::act(cx, "skill", key)))
    })
}

pub fn view(p: &Skills, mut page: w::ViewPage, cx: &Context<Skills>) -> w::ViewPage {
    for (i, sc) in arr(&p.data, "scopes").into_iter().enumerate() {
        let (id, l) = (s(sc, "id"), here(p, &s(sc, "id")));
        if i > 0 && l.is_empty() { continue; }
        let part = kit::part(kit::row_id(&format!("scope-{id}")), if i > 0 { s(sc, "label") } else { "All projects".into() }).tip(s(sc, "path"));
        page = page.section(if l.is_empty() { part.child(w::empty_state("No skills yet").icon(Ico::Book)) } else { part.child(card(&l, cx)) });
    }
    let l = here(p, "synced");
    if !l.is_empty() {
        let part = kit::part("st-synced", "From your Claude account").n(l.len()).folds(p.synced, kit::act(cx, "synced", ""));
        page = page.section(if p.synced { part.child(card(&l, cx)) } else { part });
    }
    page.section(kit::words(ABOUT))
}

/// For the driver.
pub fn rows(p: &Skills) -> Vec<Value> { arr(&p.data, "skills").into_iter().map(|x| json!({ "scope": x["scope"], "name": x["name"], "tag": tag(x), "about": about(x) })).collect() }

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn a_skills_words() {
        assert_eq!(tag(&json!({ "origin": "bundled", "files": 3 })), "included with Crundi");
        assert_eq!(tag(&json!({ "origin": "linked", "source": { "repo": "a/b" } })), "a link, from GitHub");
        assert_eq!((tag(&json!({ "files": 1 })), tag(&json!({ "files": 400, "more": true }))), ("1 file".into(), "over 400 files".into()));
        assert_eq!((about(&json!({})), about(&json!({ "problem": "No SKILL.md" })), about(&json!({ "problem": "Its name differs", "description": "Tides" }))), ("No description".into(), "No SKILL.md.".into(), "Its name differs. Tides".into()));
    }
}
