//! An item in words: its name, its kind, where it is linked (the web's
//! `CrundiMedia.words`), and which items a filter leaves.

use super::*;

/// The kinds of the bar: how the driver and the server's items name them, and their words.
pub const TYPES: [(&str, &str); 5] = [("all", "All"), ("image", "Pictures"), ("video", "Videos"), ("audio", "Audio"), ("files", "Files")];
/// What it is linked to, in the bar's "…".
pub const LINKS: [(&str, &str); 4] = [("all", "Everything"), ("kanban", "On cards"), ("mindmap", "On ideas"), ("unlinked", "Not linked")];

pub fn name_of(it: &Value) -> String { [s(it, "originalName"), s(it, "name")].into_iter().find(|n| !n.is_empty()).unwrap_or_else(|| "Untitled".into()) }

/// Its ending, without the dot.
pub fn ext_of(it: &Value) -> String {
    let e = s(it, "ext").trim_start_matches('.').to_lowercase();
    if e.is_empty() && s(it, "kind") == "pdf" { "pdf".into() } else { e }
}

/// Its kind in the bar: a PDF and anything else are files.
pub fn type_of(it: &Value) -> &'static str { match s(it, "kind").as_str() { "image" => "image", "video" => "video", "audio" => "audio", _ => "files" } }

pub fn size_of(it: &Value) -> Option<i64> { it.get("size").and_then(|v| v.as_i64().or_else(|| v.as_f64().map(|f| f as i64))).filter(|n| *n >= 0) }

/// Where an item is linked.
#[derive(Clone, PartialEq, Debug)]
pub struct LinkOf {
    /// "card", "subtask" or "idea".
    pub what: &'static str,
    /// What it was linked to is no more.
    pub gone: bool,
    /// "Card: Ship 1.23", or "Its card was deleted".
    pub text: String,
}

impl LinkOf {
    pub fn idea(&self) -> bool { self.what == "idea" }
    pub fn go(&self) -> &'static str { if self.idea() { "Go to the idea" } else { "Go to the card" } }
    pub fn icon(&self) -> Ico { if self.idea() { Ico::Mindmap } else { Ico::Kanban } }
    pub fn menu_icon(&self) -> IconName { if self.idea() { IconName::Share2 } else { IconName::SquareKanban } }
}

pub fn link_of(it: &Value) -> Option<LinkOf> {
    let kind = it.get("link").map(|l| s(l, "type")).filter(|t| !t.is_empty())?;
    let (what, head) = match kind.as_str() { "node" => ("idea", "Idea"), "todo" => ("subtask", "Subtask"), _ => ("card", "Card") };
    let gone = s(it, "linkStatus") == "deleted";
    let label = s(it, "linkLabel");
    let text = if gone { format!("Its {what} was deleted") } else { format!("{head}: {}", if label.is_empty() { "untitled" } else { &label }) };
    Some(LinkOf { what, gone, text })
}

fn link_kind(it: &Value) -> &'static str { match it.get("link").map(|l| s(l, "type")).unwrap_or_default().as_str() { "" => "unlinked", "node" => "mindmap", _ => "kanban" } }

/// The search: name, link label, project, ending, kind.
pub fn matches(it: &Value, q: &str) -> bool {
    let q = q.trim().to_lowercase();
    q.is_empty() || name_of(it).to_lowercase().contains(&q) || ["linkLabel", "projectName", "ext", "kind"].iter().any(|k| s(it, k).to_lowercase().contains(&q))
}

/// The items the kind, the link and the search leave.
pub fn shown(items: &[Value], kind: &str, link: &str, q: &str) -> Vec<Value> {
    items.iter().filter(|it| (kind == "all" || type_of(it) == kind) && (link == "all" || link_kind(it) == link) && matches(it, q)).cloned().collect()
}

/// Nothing is left: why ("No pictures on cards").
pub fn none_left(kind: &str, link: &str) -> String {
    let what = match kind { "image" => "pictures", "video" => "videos", "audio" => "audio", "files" => "files", _ => "media" };
    format!("No {what}{}", match link { "kanban" => " on cards", "mindmap" => " on ideas", "unlinked" => " that is not linked", _ => " here" })
}

pub fn plural(n: usize, one: &str) -> String { format!("{n} {one}{}", if n == 1 { "" } else { "s" }) }

/// The list's address: a project's (with what has no project), all of it, or
/// what one card, subtask or idea has.
pub fn list_url(project: &str, link: Option<&Value>) -> String {
    let mut p: Vec<String> = vec![];
    if !project.is_empty() { p.push(format!("project={}", crate::enc(project))); p.push("includeGeneral=1".into()); }
    if let Some(l) = link {
        p.push(format!("linkType={}", crate::enc(&s(l, "type"))));
        for k in ["taskId", "todoId", "nodeId"] { let v = s(l, k); if !v.is_empty() { p.push(format!("{k}={}", crate::enc(&v))); } }
    }
    format!("/api/media/list{}{}", if p.is_empty() { "" } else { "?" }, p.join("&"))
}

pub fn raw_path(id: &str) -> String { format!("/api/media/raw/{}", crate::enc(id)) }

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn a_list_s_address() {
        assert_eq!(list_url("a b", None), "/api/media/list?project=a%20b&includeGeneral=1");
        assert_eq!(list_url("", None), "/api/media/list");
        let t = json!({ "type": "todo", "taskId": "t1", "todoId": "d2" });
        assert_eq!(list_url("demo", Some(&t)), "/api/media/list?project=demo&includeGeneral=1&linkType=todo&taskId=t1&todoId=d2");
    }

    #[test]
    fn kinds_and_links() {
        let it = |n: &str, kind: &str, link: Value| json!({ "originalName": n, "kind": kind, "link": link });
        let all = [it("a.png", "image", json!({ "type": "node" })), it("b.pdf", "pdf", json!({ "type": "task" })), it("c.zip", "other", Value::Null), it("d.mp4", "video", json!({ "type": "todo" })), it("e.mp3", "audio", Value::Null)];
        let of = |kind, link, q| shown(&all, kind, link, q).iter().map(|i| s(i, "originalName")).collect::<Vec<_>>().join(" ");
        assert_eq!(of("all", "all", ""), "a.png b.pdf c.zip d.mp4 e.mp3");
        assert_eq!((of("image", "all", ""), of("video", "all", ""), of("audio", "all", "")), ("a.png".into(), "d.mp4".into(), "e.mp3".into()));
        assert_eq!(of("files", "all", ""), "b.pdf c.zip", "a PDF is a file");
        assert_eq!((of("all", "kanban", ""), of("all", "mindmap", ""), of("all", "unlinked", "")), ("b.pdf d.mp4".into(), "a.png".into(), "c.zip e.mp3".into()));
        assert_eq!((of("files", "kanban", ""), of("image", "kanban", "")), ("b.pdf".into(), "".into()));
        assert_eq!((of("all", "all", " MP "), of("files", "all", "zip")), ("d.mp4 e.mp3".into(), "c.zip".into()));
        assert_eq!((none_left("image", "kanban"), none_left("all", "unlinked"), none_left("files", "all")), ("No pictures on cards".into(), "No media that is not linked".into(), "No files here".into()));
    }

    #[test]
    fn where_it_is_linked() {
        let l = |t: &str, status: &str, label: &str| link_of(&json!({ "link": { "type": t }, "linkStatus": status, "linkLabel": label })).map(|l| (l.text.clone(), l.go(), l.gone));
        assert_eq!(l("task", "ok", "Ship 1.23"), Some(("Card: Ship 1.23".into(), "Go to the card", false)));
        assert_eq!(l("node", "ok", ""), Some(("Idea: untitled".into(), "Go to the idea", false)));
        assert_eq!(l("todo", "deleted", "x"), Some(("Its subtask was deleted".into(), "Go to the card", true)));
        assert_eq!(link_of(&json!({ "link": null })), None);
    }
}
