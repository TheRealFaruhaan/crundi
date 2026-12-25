//! A container's log: followed over the socket while its tab is looked at,
//! 5,000 lines at most (`w::LogPane` keeps the place and the filter).

use super::{detail::{self, Open}, fmt, kit::{self, arr, enc, s as ss}, store};
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

const TAIL: u32 = 500;

fn view(o: &Entity<Open>, cx: &App) -> Entity<w::LogView> { o.read(cx).log.read(cx).log.clone() }

/// From its start again: the last 500 lines, then what comes.
pub fn follow(cx: &mut App) {
    let Some(o) = detail::current(cx) else { return };
    stop(cx);
    let (r, on) = store::quiet(cx, |s| { s.refs += 1; (format!("l{}", s.refs), s.connected) });
    let id = o.update(cx, |o, _| { o.part = Default::default(); o.log_started = true; o.log_ref = on.then(|| r.clone()); o.id.clone() });
    view(&o, cx).update(cx, |l, cx| l.clear(cx));
    if on { return crundi_shell::ws_send(cx, &json!({ "type": "docker-logs-follow", "ref": r, "id": id, "tail": TAIL })); }
    // No live socket: the log read once, so the page is not blank.
    kit::go(cx, move |api| kit::meant(api.get(&format!("/api/docker/containers/logs?id={}&tail={TAIL}", enc(&id)))), move |r, cx| {
        if !detail::here(&o, cx) || o.read(cx).log_ref.is_some() { return; }
        match r {
            Err(e) if kit::missing(&e) => say(&o, "This server does not support reading a log here.", cx),
            Err(e) => say(&o, &kit::why(&e), cx),
            Ok(d) => {
                add(&o, &[json!({ "stream": "stdout", "text": ss(&d, "text") })], cx);
                flush(&o, cx);
                say(&o, "Not live: the connection to the server is down. This is the log as it was read once.", cx);
            }
        }
    });
}

fn stop(cx: &mut App) {
    let r = detail::current(cx).and_then(|o| o.update(cx, |o, _| o.log_ref.take()));
    if let Some(r) = r { crundi_shell::ws_send(cx, &json!({ "type": "docker-logs-stop", "ref": r })); }
}
/// Nobody looks: it is not followed, and begins anew when it shows again.
pub fn rest(cx: &mut App) {
    stop(cx);
    if let Some(o) = detail::current(cx) { o.update(cx, |o, _| o.log_started = false); }
}
/// The socket is back: what followed over the old one, or was read once.
pub fn again(cx: &mut App) {
    let Some(o) = detail::current(cx) else { return };
    let was = o.update(cx, |o, _| { o.log_ref = None; std::mem::take(&mut o.log_started) });
    if was && o.read(cx).tab == detail::Tab::Logs && store::read(cx, |s| s.shown) { follow(cx); }
}

/// A line of ours: "— The log stream ended."
fn say(o: &Entity<Open>, text: &str, cx: &mut App) { let l = w::LogLine::new(&format!("— {text}"), w::LineKind::Quiet); view(o, cx).update(cx, |v, cx| v.push([l], cx)); }

/// Whole lines go to the log; the rest of each stream waits for its end.
fn add(o: &Entity<Open>, frames: &[Value], cx: &mut App) {
    let fresh = o.update(cx, |o, _| {
        let mut out = vec![];
        for f in frames {
            let bad = ss(f, "stream") == "stderr";
            let text = std::mem::take(&mut o.part[bad as usize]) + &ss(f, "text");
            let (whole, rest) = text.rsplit_once('\n').map_or(("", text.as_str()), |(a, b)| (a, b));
            if text.contains('\n') { out.extend(whole.split('\n').map(|l| { let (ts, l) = fmt::split_ts(l); w::LogLine::timed(&fmt::ts_show(&ts), &l, if bad { w::LineKind::Bad } else { w::LineKind::Plain }) })); }
            o.part[bad as usize] = rest.to_string();
        }
        out
    });
    if !fresh.is_empty() { view(o, cx).update(cx, |v, cx| v.push(fresh, cx)); }
}
fn flush(o: &Entity<Open>, cx: &mut App) {
    let rest: Vec<Value> = o.read(cx).part.iter().zip(["stdout", "stderr"]).filter(|(p, _)| !p.is_empty()).map(|(_, s)| json!({ "stream": s, "text": "\n" })).collect();
    add(o, &rest, cx);
}

/// A message of the socket. True when it was the log's.
pub fn take(ty: &str, m: &Value, cx: &mut App) -> bool {
    if !ty.starts_with("docker-logs") { return false; }
    let Some(o) = detail::current(cx).filter(|o| o.read(cx).log_ref.as_deref() == Some(&ss(m, "ref"))) else { return true };
    match ty {
        "docker-logs" => { let f: Vec<Value> = arr(m, "frames").into_iter().cloned().collect(); add(&o, &f, cx); }
        "docker-logs-end" => {
            o.update(cx, |o, _| o.log_ref = None);
            flush(&o, cx);
            let live = o.read(cx).c.as_ref().is_some_and(detail::running);
            say(&o, if live { "The log stream ended." } else { "The container stopped. Start it to follow the log again." }, cx);
        }
        "docker-logs-error" => {
            o.update(cx, |o, _| o.log_ref = None);
            let e = ss(m, "error");
            say(&o, if e.is_empty() { "Could not follow the log" } else { &e }, cx);
        }
        _ => {}
    }
    true
}
