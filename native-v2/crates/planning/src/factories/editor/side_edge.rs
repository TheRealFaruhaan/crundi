//! The side's pane on a connection (Inspector.jsx EdgeInspector).

use super::*;

/// A field of a connection.
pub(super) fn set_edge(f: &mut Value, id: &str, k: &str, v: &str) {
    let Some(e) = f["edges"].as_array_mut().and_then(|a| a.iter_mut().find(|e| s(e, "id") == id)) else { return };
    match k { "note-label" => e["noteLabel"] = json!(v), "rounds" => e["maxRounds"] = json!(number(k, v)), "require-note" => e["requireNote"] = json!(v == "1"), _ => {} }
}

pub(super) fn edge_insp(d: &Insp, p: Stateful<Div>, fx: &mut Draw, window: &mut Window, cx: &mut Context<parts::P>) -> Stateful<Div> {
    let mut p = p.child(pane_title(if d.note { "Note" } else { "Connection" }, false, d.can_delete, "Delete", "e-delete")).child(note("hint", d.edge_desc.clone()));
    p = issues(p, &d.issues, false);
    if d.note {
        p = p.child(note("hint", d.label.clone())).child(field("What the note is for", "", "", line("note-label", &d.note_label, "Instructions for reviewers", false, fx, window, cx)));
    } else {
        p = p.child(field("Round limit", "", "Set it on the connection that goes back round a loop. When it runs out, the Manager takes over. Empty means no limit.", line("rounds", &d.rounds, "No limit", false, fx, window, cx)))
            .child(tick("e-reqnote", "Require a note on this route", d.require_note, true, "require-note".into()));
        if d.require_note { p = p.child(field("What the note says", "", "", line("note-label", &d.note_label, "What to change", false, fx, window, cx))); }
    }
    p
}
