//! The factory's issues: the server's answer at its last save, in the side panel, and going to one (Panel.jsx IssuesPanel).

use super::*;

/// One issue: an error, or a warning.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Issue { pub error: bool, pub message: String, pub fix: String, pub key: String }

/// The issues that `of` takes, the errors first.
pub(super) fn issues_of(v: &Value, of: impl Fn(&Value) -> bool) -> Vec<Issue> {
    [("errors", true), ("warnings", false)].into_iter().flat_map(|(k, error)| arr(v, k).iter().map(move |i| (i, error))).filter(|(i, _)| of(i))
        .map(|(i, error)| Issue { error, message: s(i, "message"), fix: s(i, "fix"), key: key_of(i) }).collect()
}
pub(super) fn of_node(i: &Value, id: &str) -> bool { s(i, "nodeId") == id || arr(i, "nodeIds").iter().any(|x| x.as_str() == Some(id)) }
pub(super) fn of_person(i: &Value, id: &str) -> bool { s(i, "employeeId") == id }

/// Where a press on it goes: the person, the step or the connection it is about ("" nowhere).
fn key_of(i: &Value) -> String {
    let (who, one, edge) = (s(i, "employeeId"), s(i, "nodeId"), s(i, "edgeId"));
    let node = if one.is_empty() { arr(i, "nodeIds").first().and_then(Value::as_str).unwrap_or("").to_string() } else { one };
    if !who.is_empty() { format!("emp:{who}") } else if !node.is_empty() { format!("node:{node}") } else if !edge.is_empty() { format!("edge:{edge}") } else { String::new() }
}

pub(super) fn pick_issue(cx: &mut App, key: &str) {
    match key.split_once(':') {
        Some(("emp", id)) => person_sel(id, cx),
        Some(("node", id)) => { select(Some(Sel::Node(id.into())), cx); on_canvas(cx, |c, cx| c.go_to(id, cx)); }
        Some(("edge", id)) => select(Some(Sel::Edge(id.into())), cx),
        _ => {}
    }
}

fn ok(v: &Value) -> bool { v.get("ok").and_then(Value::as_bool) != Some(false) }
pub(super) fn issues_title(v: &Value) -> String { if ok(v) { "Ready to run".into() } else { format!("{} to fix", arr(v, "errors").len()) } }

pub(super) fn issues(d: &Side) -> (AnyElement, Div) {
    let (v, l) = (&*d.v, issues_of(&d.v, |_| true));
    let c = if ok(v) { T::ok() } else { T::bad() };
    let head = Head::new(if ok(v) { Ico::Check } else { Ico::AlertCircle }, issues_title(v), "").tone(c, c).no_copy().el();
    let says = if !ok(v) { "It is saved as a draft and cannot run until these are fixed. Tap one to go to it." }
        else if l.is_empty() { "Every path can finish, every loop has a limit, every answer is wired" } else { "It can run. The warnings below are worth a look." };
    let o = body().child(hint(says)).when(!l.is_empty(), |o| o.child(div().w_full().flex().flex_col().children(l.into_iter().enumerate().map(|(i, x)| row(i, x)))));
    (head, o.child(hint("Checked by the server each time the factory saves")))
}

/// One of them: what is wrong and how it is fixed, each on one line and cut as the web's list row (LRow); the
/// whole words in its tip.
fn row(i: usize, x: Issue) -> AnyElement {
    let (icon, c) = if x.error { (Ico::AlertCircle, T::bad()) } else { (Ico::AlertTriangle, T::warn()) };
    let key = x.key;
    let whole = if x.fix.is_empty() { x.message.to_string() } else { format!("{}\n{}", x.message, x.fix) };
    div().id(("ed-issue", i)).w_full().flex().items_start().gap(T::S_3).py(z::FIELD_GAP).px(T::S_2).rounded(T::R_CTL)
        .child(div().flex().flex_none().pt(T::S_05).text_color(c).child(w::ico(icon, T::IC)))
        .child(div().flex_1().min_w_0().flex().flex_col().child(div().truncate().text_size(T::TX).font_weight(T::W_500).child(x.message))
            .when(!x.fix.is_empty(), |d| d.child(div().truncate().text_size(T::TX_META).text_color(T::t2()).child(x.fix))))
        .tooltip(w::tooltip(whole))
        .when(!key.is_empty(), |d| d.cursor_pointer().tab_index(0).role(Role::Button).hover(|s| s.bg(T::bg2())).active(|s| s.bg(T::bg3())).focus_visible(|s| s.bg(T::bg3())).on_click(a("e-issue", key)))
        .into_any_element()
}
