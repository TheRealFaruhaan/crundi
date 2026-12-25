//! What chats ran on a PC (`drawJobs`): the newest fifteen, and the one that is
//! open with what it printed.

use super::{kit::{acts, meta, small_ico}, store::{self, Store}};
use crate::services::kit;
use crundi_core::workers as rules;
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};

/// Older ones are not listed.
const MOST: usize = 15;

fn body(s: &Store, j: &rules::Job, output: &Entity<w::LogView>) -> Div {
    let id = j.id.clone();
    let said = |t: String, bad: bool| (!t.is_empty()).then(|| meta(t).when(bad, |d| d.text_color(T::bad())));
    // Under its words, past its dot.
    div().pr(T::S_2).pb(T::S_2).pl(T::S_2 + T::S_4 + T::S_3).flex().flex_col()
        .when(j.running, |d| d.child(acts().child(small_ico("workers-job-cancel", "Cancel", Ico::Stop, w::Kind::Danger).on_click(move |_, _, cx| store::cancel_job(&id, cx)))))
        .map(|d| match &s.output {
            Some(v) => {
                let (error, notes) = (kit::s(v, "error"), kit::strs(v, "notes").join("\n"));
                // (Right under its words; 8 under the button where it has none.)
                let bare = error.is_empty() && notes.is_empty();
                d.children(said(error, true)).children(said(notes, false)).child(div().when(bare, |d| d.mt(T::S_2)).child(w::output_box(output)))
            }
            None => d.child(div().flex().justify_center().py(T::S_6).child(w::spinner(T::SPIN))),
        })
}

pub fn section(s: &Store, pc: &Value, output: &Entity<w::LogView>) -> Div {
    let list = s.jobs.get(&kit::s(pc, "id"));
    let n = list.map_or(0, Vec::len);
    let mut name = w::sect("workers-jobs", "Jobs");
    if n > 0 { name = name.n(n); }
    let old = kit::t(pc, "online") && !kit::t(pc, "canRunJobs");
    let d = super::kit::section(name).child(meta(if old { "This worker is too old to run commands. Update it on the PC." } else { "Commands chats ran here (worker_run)." }));
    let Some(list) = list else { return d.child(div().flex().justify_center().py(T::S_6).child(w::spinner(T::SPIN))) };
    if n == 0 { return d.child(meta("None yet. A chat runs one with worker_run, a release build for example.")); }
    d.child(div().mt(T::S_1).flex().flex_col().children(list.iter().take(MOST).map(|j| {
        let j = rules::job(j, s.now);
        // (Its dot stands still: nothing here pulses.)
        let (id, open) = (j.id.clone(), s.job.as_ref() == Some(&j.id));
        div().flex().flex_col().child(w::lrow(ElementId::Name(format!("workers-job-{id}").into()), j.command.clone()).mono(true).dot(j.dot.key(), false).sub(j.sub.clone()).rt(w::mono(&j.took), j.ago.clone()).on(move |_, cx| store::open_job(&id, cx)))
            .when(open, |d| d.child(body(s, &j, output)))
    })))
}

pub fn props(s: &Store, pc: &Value) -> Value {
    json!({
        "list": s.jobs.get(&kit::s(pc, "id")).map(|l| l.iter().take(MOST).map(|j| { let j = rules::job(j, s.now); json!({ "id": j.id, "dot": j.dot.key(), "running": j.running, "command": j.command, "sub": j.sub, "took": j.took }) }).collect::<Vec<_>>()),
        "open": s.job, "output": s.output.as_ref().map(|v| kit::s(v, "tail")),
    })
}
