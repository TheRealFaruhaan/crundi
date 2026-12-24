//! What compose and pull say while they run.

use super::*;

pub(super) fn watch_job(id: &str, title: &str, cx: &mut App) {
    upd(cx, |s| s.job = Some(Job { id: id.into(), title: title.into(), ..Default::default() }));
    poll_job(id.to_string(), cx);
}

pub(super) fn poll_job(id: String, cx: &mut App) {
    let next = rd(cx, |s| s.job.as_ref().filter(|j| j.id == id && !j.done).map(|j| j.next));
    let Some(from) = next else { return };
    let jid = id.clone();
    get(cx, format!("/api/docker/job?id={}&from={from}", kit::enc(&id)), move |r, cx| {
        if !rd(cx, |s| s.job.as_ref().is_some_and(|j| j.id == jid)) { return; }
        let finished = upd(cx, |s| {
            let j = s.job.as_mut().unwrap();
            match &r {
                Err(_) => { j.done = true; j.code = -1; j.text.push_str("\n(lost track of this job)"); }
                Ok(d) => {
                    j.text.push_str(&ss(d, "text"));
                    j.next = kit::n(d, "next") as i64;
                    j.done = t(d, "done");
                    j.code = kit::n(d, "code") as i64;
                    if j.text.len() > 400_000 { let mut c = j.text.len() - 300_000; while !j.text.is_char_boundary(c) { c += 1; } j.text.drain(..c); }
                }
            }
            s.job_scroll.scroll_to_bottom();
            let j = s.job.as_ref().unwrap();
            j.done.then(|| (j.title.clone(), j.code))
        });
        match finished {
            Some((title, code)) => {
                if code == 0 { kit::ok(cx, &format!("{title} finished")); } else { kit::err(cx, &format!("{title} failed (exit {code})")); }
                load(false, cx);
            }
            None => after(cx, 700, move |cx| poll_job(jid, cx)).detach(),
        }
    });
}
