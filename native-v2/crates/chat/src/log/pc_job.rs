//! 8.3: a command on one of the owner's PCs (worker_run; the web's
//! workerJobNode, `.cc-card.cc-wj`): "On <PC>" and the state's pill (a dot
//! and its word: starting, running, PC away, done, failed (exit n), lost),
//! the command in mono, the meta line (branch or source, files sent, how
//! long, files back), the server's error, the output's tail following its
//! end, where the files back were saved, and Cancel while it runs
//! (`POST /api/workers {action: "job-cancel"}`). The words are
//! crundi_core::pc_job's. The server patches the entry as output arrives;
//! nothing here runs on a clock (the live dot is the pill's own, drawn only
//! while the job runs and the card is on screen).

use super::{kit, LogView};
use crate::store::Row;
use crundi_core::pc_job as pj;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use serde_json::json;
use std::collections::{HashMap, HashSet};

/// Each card's output box (its scroll, and the tail it last followed) and
/// the Cancels pressed and waiting on the server.
#[derive(Default)]
pub struct View { scroll: HashMap<String, (ScrollHandle, usize)>, cancelling: HashSet<String> }

fn s(v: &serde_json::Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }

pub fn card(v: &mut LogView, r: &Row, fs: f32, cx: &mut Context<LogView>) -> AnyElement {
    let e = &r.shown.raw;
    let id = r.shown.id.clone();
    let tail = pj::tail(e);
    // The box follows its end: scrolled to the foot whenever the tail grows.
    let (sh, seen) = v.ui.pc.scroll.entry(id.clone()).or_insert_with(|| (ScrollHandle::new(), usize::MAX));
    if *seen != tail.len() { *seen = tail.len(); sh.scroll_to_bottom(); }
    let sh = sh.clone();
    let (tone, live) = pj::dot(e);
    let word = pj::word(e);
    let meta = pj::meta(e);
    let err = s(e, "error");
    let mut c = kit::card()
        .child(kit::kicker().child(format!("On {}", pj::pc(e)))
            .child(div().ml_auto().child(w::pill_box(SharedString::from(format!("wj-st-{id}"))).gap(T::S_15).child(w::status_dot(tone, live)).child(word))))
        .child(div().mt(T::S_1).font_family(T::MONO_DS).text_size(T::TX_META * fs).line_height(relative(T::LH)).text_color(T::t1()).child(s(e, "command")));
    c = kit::opt(c, !meta.is_empty(), || kit::meta(meta.clone()));
    c = kit::opt(c, !err.is_empty(), || kit::error(err.clone(), fs));
    c = c.child(kit::pre(SharedString::from(format!("wj-log-{id}")), tail, fs, Some(T::WJ_LOG_H)).track_scroll(&sh));
    if let Some(path) = pj::saved_at(e) {
        let hl = HighlightStyle { color: Some(T::t1()), ..Default::default() };
        let lead = "Saved on the server: ";
        c = c.child(kit::desc("", fs).child(StyledText::new(format!("{lead}{path}")).with_highlights(vec![(lead.len()..lead.len() + path.len(), hl)])));
    }
    if pj::can_cancel(e) {
        let job = s(e, "job");
        let busy = v.ui.pc.cancelling.contains(&job);
        let b = w::small_button(SharedString::from(format!("wj-cancel-{id}")), "Cancel", None, w::Kind::Default);
        let b = w::disabled(b, busy).on_click(cx.listener(move |this, _, _, cx| cancel(this, job.clone(), cx)));
        c = c.child(kit::acts().child(b));
    }
    c.into_any_element()
}

/// Cancel: pressed once (off until the server answers; back on if it failed).
pub fn cancel(v: &mut LogView, job: String, cx: &mut Context<LogView>) {
    if job.is_empty() || !v.ui.pc.cancelling.insert(job.clone()) { return; }
    cx.notify();
    let me = cx.entity().downgrade();
    let body = json!({ "action": "job-cancel", "job": job });
    crundi_shell::call(cx, move |api| api.post("/api/workers", &body), move |r, cx| {
        let failed = !matches!(&r, Ok(x) if x.get("ok").and_then(|o| o.as_bool()) != Some(false));
        if failed { let _ = me.update(cx, |this, cx| { this.ui.pc.cancelling.remove(&job); cx.notify(); }); }
    });
}

/// The driver's view of the newest PC command card.
pub fn state(v: &LogView, cx: &App) -> serde_json::Value {
    let st = v.store.read(cx);
    let Some(e) = st.conv.entries.iter().rev().find(|e| s(e, "kind") == "worker-job") else { return serde_json::Value::Null };
    let (tone, live) = pj::dot(e);
    json!({ "entry": s(e, "id"), "word": pj::word(e), "dot": tone, "live": live, "meta": pj::meta(e), "tail": pj::tail(e), "cancel": pj::can_cancel(e), "cancelling": v.ui.pc.cancelling.contains(&s(e, "job")), "saved": pj::saved_at(e) })
}
