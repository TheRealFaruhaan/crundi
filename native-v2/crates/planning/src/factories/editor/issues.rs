//! The factory's issues: their rows, the list, and going to one.

use super::*;

pub(super) fn issue_rows(list: &[model::Issue]) -> Vec<Issue> {
    list.iter().map(|(lv, m, fix, raw)| {
        let key = { let e = s(raw, "employeeId"); if !e.is_empty() { format!("emp:{e}") } else { let nid = { let x = s(raw, "nodeId"); if !x.is_empty() { x } else { arr(raw, "nodeIds").first().and_then(|v| v.as_str()).unwrap_or("").to_string() } }; if !nid.is_empty() { format!("node:{nid}") } else { let ed = s(raw, "edgeId"); if ed.is_empty() { String::new() } else { format!("edge:{ed}") } } } };
        Issue { level: lv.clone(), message: m.clone(), fix: fix.clone(), key }
    }).collect()
}

pub(super) fn pick_issue(cx: &mut App, key: &str) {
    if let Some(id) = key.strip_prefix("emp:") { with(cx, |e| { e.roster_sel = Some(id.to_string()); e.tab = "team".into(); }); render_model(cx); return; }
    if let Some(id) = key.strip_prefix("node:") {
        select(cx, "node", id);
        with(cx, |e| if let Some(r) = e.rects.get(id).copied() { let z = e.z.max(0.9); e.z = z; e.px = e.cw / 2.0 - (r.x + r.w / 2.0) * z; e.py = e.ch / 2.0 - (r.y + 40.0) * z; });
        push_ed(cx);
        return;
    }
    if let Some(id) = key.strip_prefix("edge:") { select(cx, "edge", id); }
}

pub(super) fn issues(d: Stateful<Div>, list: &[Issue], pick: bool) -> Stateful<Div> {
    let mut d = d;
    for (i, it) in list.iter().enumerate() {
        let k = it.key.clone();
        let el = parts::issue(("e-issue", i), &it.level, &it.message, &it.fix);
        d = d.child(if pick && !k.is_empty() { el.cursor_pointer().on_click(a("e-issue", k)) } else { el });
    }
    d
}

pub(super) fn issues_insp(d: &Insp, p: Stateful<Div>) -> Stateful<Div> {
    let mut p = p.child(pane_title(&d.issues_title, false, false, "", ""));
    if d.ok && d.issues.is_empty() {
        p = p.child(div().flex().items_center().gap(T::SP_6).text_color(T::green()).text_size(T::TEXT_13)
            .child(w::icon(IconName::Check, T::ICON_MD)).child("Every path can finish, every loop has a limit, every answer is wired."));
    }
    if !d.issues_hint.is_empty() { p = p.child(note("hint", d.issues_hint.clone())); }
    issues(p, &d.issues, true)
}
