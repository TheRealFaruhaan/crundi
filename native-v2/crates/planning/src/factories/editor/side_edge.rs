//! The side's panel on a connection (Inspector.jsx EdgeInspector).

use super::*;

/// A field of a connection.
pub(super) fn set_edge(f: &mut Value, id: &str, k: &str, v: &str) {
    let Some(e) = f["edges"].as_array_mut().and_then(|a| a.iter_mut().find(|e| s(e, "id") == id)) else { return };
    match k { "note-label" => e["noteLabel"] = json!(v), "rounds" => e["maxRounds"] = json!(number(k, v)), "require-note" => e["requireNote"] = json!(v == "1"), _ => {} }
}

/// What a connection is called.
pub(super) fn edge_name(e: &Value) -> &'static str { if tree::edge_kind(e) == "note" { "Note" } else if tree::source_handle(e) == "finish" { "Finish" } else { "Connection" } }
/// "Review (No) → Developer".
pub(super) fn edge_words(f: &Value, e: &Value) -> String {
    let (from, h) = (tree::node(f, tree::source(e)), tree::source_handle(e));
    let out = match from { Some(n) if h != "out" && tree::edge_kind(e) != "note" => format!(" ({})", tree::handle_label(n, h)), _ => String::new() };
    format!("{}{out} \u{2192} {}", end_name(f, tree::source(e)), end_name(f, tree::target(e)))
}
fn end_name(f: &Value, id: &str) -> String {
    let Some(n) = tree::node(f, id) else { return "?".into() };
    let t = team::step_name(f, Some(n));
    if t.is_empty() { kind_label(n).into() } else { t }
}

pub(super) fn edge(d: &Side, id: &str, p: &mut Fields, window: &mut Window, cx: &mut App) -> (AnyElement, Div) {
    let f = &*d.f;
    let Some(e) = rules::edge(f, id) else { return (Head::new(Ico::ArrowDown, "", "").no_copy().el(), body()) };
    let (note, finish) = (tree::edge_kind(e) == "note", tree::source_handle(e) == "finish");
    let head = Head::new(if note { Ico::Note } else if finish { Ico::Flag } else { Ico::ArrowDown }, edge_name(e), if note { "a message, not control" } else { "" }).tone(T::t3(), T::t3());
    let head = if finish { head } else { head.delete("Delete", "e-delete", "") };
    let mut o = body().child(hint(edge_words(f, e))).children(alerts(issues_of(&d.v, |i| s(i, "edgeId") == id)));
    if note {
        o = o.child(hint(format!("A note carries a message, not control: it waits in {}'s inbox until the flow reaches them", end_name(f, tree::target(e)))))
            .child(field("What the note is for", line(p, "note-label", tree::note_label(e), "Instructions for reviewers", PLAIN, window, cx), ""));
    } else {
        o = o.child(field("Round limit", num(p, "rounds", tree::max_rounds(e), "No limit", window, cx), "Set it on the connection that goes back round a loop. When it runs out, the Director takes over. Empty means no limit."))
            .child(tick("require-note", "Require a note on this route", tree::require_note(e)));
        if tree::require_note(e) { o = o.child(field("What the note says", line(p, "note-label", tree::note_label(e), "What to change", PLAIN, window, cx), "")); }
    }
    (head.el(), o)
}
