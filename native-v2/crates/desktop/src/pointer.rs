//! browser_mouse and browser_touch as real input (app/browser-pointer.js,
//! main.js browserTouch): CDP Input.dispatchMouseEvent / dispatchTouchEvent,
//! hit-tested like a person's pointer. The pointer remembers where it is and
//! the button held, per page; on a drawer tab the chat's cursor is drawn
//! over the page before each step. browser_scroll's wheel too (`wheel`:
//! browserWheel, the server's ticks as trusted mouseWheel events).

use crundi_webview::{engine as browser, later};
use serde_json::{json, Value};
use std::time::{Duration, Instant};

pub const ACTIONS: [&str; 6] = ["move", "click", "double_click", "down", "up", "drag"];
const MAX_MS: f64 = 10000.0;

fn bit(b: &str) -> u32 { match b { "left" => 1, "right" => 2, "middle" => 4, _ => 0 } }

fn num(v: Option<&Value>) -> Option<f64> {
    match v? { Value::Number(n) => n.as_f64(), Value::String(s) if !s.trim().is_empty() => s.trim().parse().ok(), _ => None }
}

/// A request's problem, or None (browser-pointer.js mouseError).
pub fn mouse_error(m: &Value) -> Option<String> {
    let action = m.get("action").and_then(|a| a.as_str()).unwrap_or("click");
    if !ACTIONS.contains(&action) { return Some(format!("action must be one of {}", ACTIONS.join(", "))); }
    if let Some(b) = m.get("button").filter(|b| !b.is_null()) { if bit(b.as_str().unwrap_or("")) == 0 { return Some("button must be \"left\", \"right\" or \"middle\"".into()); } }
    let (x, y) = (num(m.get("x")), num(m.get("y")));
    if action != "up" && (x.is_none() || y.is_none()) { return Some(format!("{action} needs x and y")); }
    if action == "up" && x.is_none() != y.is_none() { return Some("up takes both x and y, or neither".into()); }
    if action == "drag" && (num(m.get("toX")).is_none() || num(m.get("toY")).is_none()) { return Some("drag needs toX and toY (where to release)".into()); }
    if let Some(d) = m.get("duration").filter(|d| !d.is_null()) { if num(Some(d)).is_none_or(|d| d < 0.0) { return Some("duration must be a number of milliseconds".into()); } }
    None
}

/// How long the cursor takes between two points.
pub fn glide_ms(from: Option<(f64, f64)>, to: (f64, f64)) -> f64 {
    let Some(f) = from else { return 0.0 };
    let d = ((to.0 - f.0).powi(2) + (to.1 - f.1).powi(2)).sqrt();
    if d < 1.0 { return 0.0; }
    (140.0 + d * 0.45).clamp(140.0, 480.0).round()
}

#[derive(Debug, Clone, PartialEq)]
pub enum Step {
    /// The chat's cursor at (x, y), then wait ms.
    Cursor { x: f64, y: f64, pressed: bool, ms: f64, end: bool, click: bool },
    /// A mouse event: type, x, y, button, buttons, clickCount.
    Ev(&'static str, f64, f64, String, u32, u32),
    Sleep(f64),
}

/// The pointer's state per page: where, and the button held.
#[derive(Debug, Clone, Default)]
pub struct Ptr { pub x: Option<f64>, pub y: Option<f64>, pub down: Option<String> }

/// The steps of one request (runMouse), and the pointer after them.
pub fn plan(m: &Value, st: &mut Ptr) -> Result<Vec<Step>, String> {
    if let Some(e) = mouse_error(m) { return Err(e); }
    let action = m.get("action").and_then(|a| a.as_str()).unwrap_or("click");
    let button = m.get("button").and_then(|b| b.as_str()).unwrap_or("left").to_string();
    let (x, y) = (num(m.get("x")), num(m.get("y")));
    let dur = num(m.get("duration"));
    let mut v = vec![];
    let held = |st: &Ptr| st.down.as_ref().map(|b| (b.clone(), bit(b))).unwrap_or(("none".into(), 0));
    let travel = |v: &mut Vec<Step>, st: &mut Ptr, tx: f64, ty: f64, ms: Option<f64>| {
        let from = st.x.zip(st.y);
        let ms = ms.unwrap_or_else(|| glide_ms(from, (tx, ty))).clamp(0.0, MAX_MS).round();
        if st.down.is_none() {
            v.push(Step::Cursor { x: tx, y: ty, pressed: false, ms, end: false, click: false });
            let (b, bs) = held(st);
            v.push(Step::Ev("mouseMoved", tx, ty, b, bs, 0));
        } else {
            let f = from.unwrap_or((tx, ty));
            let n = (ms / 16.0).round().clamp(2.0, 120.0) as usize;
            v.push(Step::Cursor { x: tx, y: ty, pressed: true, ms: 0.0, end: false, click: false });
            for i in 1..=n {
                let (b, bs) = held(st);
                v.push(Step::Ev("mouseMoved", f.0 + (tx - f.0) * i as f64 / n as f64, f.1 + (ty - f.1) * i as f64 / n as f64, b, bs, 0));
                v.push(Step::Sleep(ms / n as f64));
            }
        }
        st.x = Some(tx); st.y = Some(ty);
    };
    let press = |v: &mut Vec<Step>, st: &mut Ptr, count: u32| {
        st.down = Some(button.clone());
        let (px, py) = (st.x.unwrap_or(0.0), st.y.unwrap_or(0.0));
        v.push(Step::Cursor { x: px, y: py, pressed: true, ms: 0.0, end: false, click: true });
        v.push(Step::Ev("mousePressed", px, py, button.clone(), bit(&button), count));
    };
    let release = |v: &mut Vec<Step>, st: &mut Ptr, count: u32| {
        let b = st.down.take().unwrap_or_else(|| button.clone());
        let (px, py) = (st.x.unwrap_or(0.0), st.y.unwrap_or(0.0));
        v.push(Step::Ev("mouseReleased", px, py, b, 0, count));
        v.push(Step::Cursor { x: px, y: py, pressed: false, ms: 0.0, end: false, click: false });
    };
    match action {
        "move" => travel(&mut v, st, x.unwrap(), y.unwrap(), dur),
        "click" | "double_click" => {
            if st.down.is_some() { release(&mut v, st, 1); }
            travel(&mut v, st, x.unwrap(), y.unwrap(), dur);
            press(&mut v, st, 1); release(&mut v, st, 1);
            if action == "double_click" { v.push(Step::Sleep(60.0)); press(&mut v, st, 2); release(&mut v, st, 2); }
        }
        "down" => {
            if st.down.is_some() { release(&mut v, st, 1); }
            travel(&mut v, st, x.unwrap(), y.unwrap(), dur);
            press(&mut v, st, 1);
        }
        "up" => {
            if let (Some(x), Some(y)) = (x, y) { travel(&mut v, st, x, y, dur); }
            if st.x.is_none() { return Err("up needs x and y: the pointer has not been anywhere yet".into()); }
            if st.down.is_some() { release(&mut v, st, 1); }
        }
        _ => {
            if st.down.is_some() { release(&mut v, st, 1); }
            travel(&mut v, st, x.unwrap(), y.unwrap(), None);
            press(&mut v, st, 1);
            travel(&mut v, st, num(m.get("toX")).unwrap(), num(m.get("toY")).unwrap(), Some(dur.unwrap_or(500.0)));
            release(&mut v, st, 1);
        }
    }
    if let (Some(x), Some(y)) = (st.x, st.y) { v.push(Step::Cursor { x, y, pressed: st.down.is_some(), ms: 0.0, end: true, click: false }); }
    Ok(v)
}

/// Run the steps in order; then done.
fn run(i: usize, drawer: bool, mut steps: std::collections::VecDeque<Step>, done: Box<dyn FnOnce()>) {
    let Some(step) = steps.pop_front() else { return done() };
    match step {
        Step::Ev(t, x, y, b, bs, c) => {
            let mut p = json!({ "type": t, "x": x, "y": y, "button": b, "buttons": bs });
            if c > 0 { p["clickCount"] = json!(c); }
            browser::cdp(i, "Input.dispatchMouseEvent", p, Box::new(move |_, _| run(i, drawer, steps, done)));
        }
        Step::Sleep(ms) => later(Duration::from_millis(ms.max(0.0) as u64), move || run(i, drawer, steps, done)),
        Step::Cursor { x, y, ms, end, click, .. } => {
            if drawer {
                // A press: a ripple where it lands (VD cursorRipple, a.click).
                browser::with(|st| { let p = &mut st.panels[i]; p.cursor_at = Some((x as f32, y as f32, std::time::Instant::now())); p.cursor_ms = ms as f32; if click { p.ripples += 1; } });
                browser::sync(i);
                if end { cursor_fade(i); }
            }
            if drawer && ms > 0.0 { later(Duration::from_millis(ms as u64), move || run(i, drawer, steps, done)); }
            else { run(i, drawer, steps, done) }
        }
    }
}

/// The chat's cursor goes 1.8 s after it last moved (VD idle fade).
fn cursor_fade(i: usize) {
    later(Duration::from_millis(1800), move || {
        let gone = browser::with(|st| st.panels.get_mut(i).is_some_and(|p| {
            let old = p.cursor_at.is_some_and(|(_, _, t)| t.elapsed() >= Duration::from_millis(1700)) && p.mouse_down.is_none();
            if old { p.cursor_at = None; }
            old
        }));
        if gone { browser::sync(i); }
    });
}

/// browserMouse.
pub fn mouse(i: usize, key: &str, m: &Value, reply: Box<dyn FnOnce(Value)>) {
    let mut st = browser::with(|s| { let p = &s.panels[i]; Ptr { x: p.mouse_at.map(|m| m.0 as f64), y: p.mouse_at.map(|m| m.1 as f64), down: p.mouse_down.clone() } });
    let steps = match plan(m, &mut st) { Ok(s) => s, Err(e) => return reply(json!({ "ok": false, "error": e })) };
    browser::with(|s| { let p = &mut s.panels[i]; p.mouse_at = st.x.zip(st.y).map(|(x, y)| (x as f32, y as f32)); p.mouse_down = st.down.clone(); });
    let drawer = key.starts_with("drawer:");
    run(i, drawer, steps.into(), Box::new(move || {
        let url = browser::with(|s| s.panels[i].url.clone());
        reply(json!({ "ok": true, "url": url, "x": st.x, "y": st.y, "held": st.down }))
    }));
}

/// browserTouch: touch emulation on, then each step's touch event and wait.
pub fn touch(i: usize, m: &Value, reply: Box<dyn FnOnce(Value)>) {
    let steps: Vec<Value> = m.get("steps").and_then(|s| s.as_array()).cloned().unwrap_or_default();
    let first = browser::with(|s| !std::mem::replace(&mut s.panels[i].touch_on, true));
    // listenersAt: the listeners at that point first, as main.js lists them before the steps.
    let at = m.get("listenersAt").and_then(|a| Some((num(a.get("x"))?, num(a.get("y"))?)));
    let go = move || {
        let run = move |listeners: Option<Value>| touch_steps(i, steps.into(), Box::new(move || {
            let url = browser::with(|s| s.panels[i].url.clone());
            let mut r = json!({ "ok": true, "url": url });
            if let Some(l) = listeners { r["listeners"] = l; }
            reply(r)
        }));
        match at { Some((x, y)) => listeners_at(i, x, y, Box::new(move |l| run(Some(l)))), None => run(None) }
    };
    if first {
        browser::cdp(i, "Emulation.setTouchEmulationEnabled", json!({ "enabled": true, "maxTouchPoints": 5 }), Box::new(move |_, _| go()));
    } else { go(); }
}

/// Touch, pointer and mouse listeners on the element under (x, y) and every
/// ancestor up to window (app/main.js touchListenersAt, kept identical):
/// only DevTools can list them, so CDP, one element after another.
fn listeners_at(i: usize, x: f64, y: f64, done: Box<dyn FnOnce(Value)>) {
    let expr = format!("(function(){{var a=[],el=document.elementFromPoint({},{});\
        while(el){{a.push(el);el=el.parentElement||(el.getRootNode&&el.getRootNode().host)||null;}}\
        a.push(document,window);return a;}})()", x.round(), y.round());
    let finish = move |v: Value, done: Box<dyn FnOnce(Value)>| {
        browser::cdp(i, "Runtime.releaseObjectGroup", json!({ "objectGroup": LISTENERS_GROUP }), Box::new(|_, _| {}));
        done(v)
    };
    browser::cdp(i, "Runtime.evaluate", json!({ "objectGroup": LISTENERS_GROUP, "returnByValue": false, "expression": expr }), Box::new(move |ok, r| {
        let Some(arr) = r.pointer("/result/objectId").and_then(|o| o.as_str()).filter(|_| ok).map(str::to_string) else { return finish(json!([]), done) };
        browser::cdp(i, "Runtime.getProperties", json!({ "objectId": arr, "ownProperties": true }), Box::new(move |ok, r| {
            if !ok { return finish(json!([{ "error": format!("listeners unavailable: {}", err_text(&r)) }]), done); }
            let mut items: Vec<(u64, String, String)> = r.get("result").and_then(|x| x.as_array()).cloned().unwrap_or_default().iter().filter_map(|p| {
                let n: u64 = p.get("name")?.as_str()?.parse().ok()?;
                let v = p.get("value")?;
                let id = v.get("objectId")?.as_str()?.to_string();
                let el = v.get("description").and_then(|d| d.as_str()).or_else(|| v.get("className").and_then(|d| d.as_str())).unwrap_or("?").to_string();
                Some((n, id, el))
            }).collect();
            items.sort_by_key(|x| x.0);
            each_listeners(i, items.into(), Vec::new(), Box::new(move |out| finish(Value::Array(out), done)));
        }));
    }));
}

const LISTENERS_GROUP: &str = "crundi-touch";

fn err_text(r: &Value) -> String { r.get("message").and_then(|m| m.as_str()).unwrap_or("CDP error").to_string() }

fn each_listeners(i: usize, mut items: std::collections::VecDeque<(u64, String, String)>, mut out: Vec<Value>, done: Box<dyn FnOnce(Vec<Value>)>) {
    let Some((_, id, el)) = items.pop_front() else { return done(out) };
    browser::cdp(i, "DOMDebugger.getEventListeners", json!({ "objectId": id }), Box::new(move |ok, r| {
        if !ok { out.push(json!({ "error": format!("listeners unavailable: {}", err_text(&r)) })); return done(out); }
        let ls = listener_rows(&r);
        if !ls.is_empty() { out.push(json!({ "el": el, "listeners": ls })); }
        each_listeners(i, items, out, done)
    }));
}

/// The gesture listeners of one getEventListeners answer (not our own probe's, named crundiTouch*).
fn listener_rows(r: &Value) -> Vec<Value> {
    const TYPES: [&str; 9] = ["touch", "pointer", "mouse", "click", "dblclick", "contextmenu", "wheel", "gesture", "drag"];
    r.get("listeners").and_then(|l| l.as_array()).cloned().unwrap_or_default().iter().filter_map(|l| {
        let ty = l.get("type")?.as_str()?;
        let handler = l.pointer("/handler/description").and_then(|d| d.as_str()).unwrap_or("");
        if !TYPES.iter().any(|t| ty.starts_with(t)) || handler.contains("crundiTouch") { return None; }
        let mut row = json!({ "type": ty });
        if l.get("useCapture").and_then(|c| c.as_bool()) == Some(true) { row["capture"] = json!(true); }
        if l.get("passive").and_then(|c| c.as_bool()) == Some(true) { row["passive"] = json!(true); }
        row["handler"] = json!(handler.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(120).collect::<String>());
        Some(row)
    }).collect()
}

fn touch_steps(i: usize, mut steps: std::collections::VecDeque<Value>, done: Box<dyn FnOnce()>) {
    let Some(s) = steps.pop_front() else { return done() };
    let ty = s.get("type").and_then(|t| t.as_str()).unwrap_or("touchStart").to_string();
    let points: Vec<Value> = s.get("points").and_then(|p| p.as_array()).cloned().unwrap_or_default().iter()
        .map(|p| json!({ "x": num(p.get("x")).unwrap_or(0.0), "y": num(p.get("y")).unwrap_or(0.0), "id": num(p.get("id")).unwrap_or(0.0) })).collect();
    let wait = num(s.get("wait")).unwrap_or(0.0).clamp(0.0, MAX_MS) as u64;
    browser::cdp(i, "Input.dispatchTouchEvent", json!({ "type": ty, "touchPoints": points }), Box::new(move |_, _| {
        if wait > 0 { later(Duration::from_millis(wait), move || touch_steps(i, steps, done)); } else { touch_steps(i, steps, done); }
    }));
}

// ─── browserWheel (app/browser-pointer.js runWheel, vetWheelPoints) ───
//
// browser_scroll's ticks, planned by the server (src/browser-scroll.js), as
// a person's wheel: CDP mouseWheel at a point, hit-tested by the browser so
// the scroller under the pointer takes it. Before each tick the page's
// `aim` (x, y) says where to send it now (what is under the pointer moves as
// the page does); its `vet` asks the host to look at what is at some points
// (only the debugger lists listeners) before it asks again.

const WHEEL_MAX_TICKS: usize = 60;
const WHEEL_MAX_WAIT_MS: f64 = 500.0;
const WHEEL_VET_ROUNDS: usize = 8;
const WHEEL_VET_POINTS: usize = 300;
const WHEEL_GROUP: &str = "crundi-wheel";

/// One tick: its deltas and the wait after it.
#[derive(Debug, Clone, PartialEq)]
pub struct Tick { pub dx: f64, pub dy: f64, pub wait: f64 }

/// The ticks of a browserWheel (at most 60; a delta that is not a number is 0).
pub fn wheel_ticks(m: &Value) -> Vec<Tick> {
    m.get("ticks").and_then(|t| t.as_array()).map(|a| a.iter().take(WHEEL_MAX_TICKS).map(|t| Tick {
        dx: num(t.get("dx")).unwrap_or(0.0), dy: num(t.get("dy")).unwrap_or(0.0), wait: num(t.get("wait")).unwrap_or(0.0).clamp(0.0, WHEEL_MAX_WAIT_MS),
    }).collect()).unwrap_or_default()
}

/// What the page's aim said.
#[derive(Debug, Clone, PartialEq)]
pub enum Aim {
    /// The page navigated: nothing more is sent.
    Gone,
    /// Nowhere to aim: the wheel stops there.
    Stop,
    /// The tick goes to (x, y); `at`: where the page says its scroller is;
    /// `vet`: points to look at first.
    At { x: f64, y: f64, at: Option<Value>, vet: Option<Vec<Value>> },
}

/// The aim's answer (a JSON text or a value).
pub fn aim_answer(v: &Value) -> Aim {
    let p = match v { Value::String(t) => serde_json::from_str(t).unwrap_or(Value::Null), x => x.clone() };
    if !p.is_object() { return Aim::Stop; }
    if p.get("gone").and_then(|g| g.as_bool()) == Some(true) { return Aim::Gone; }
    let vet = p.get("vet").and_then(|v| v.as_array()).cloned();
    match (num(p.get("x")), num(p.get("y"))) {
        (Some(x), Some(y)) => Aim::At { x, y, at: p.get("at").filter(|a| a.is_object()).cloned(), vet },
        // (An answer with only points to look at is asked again once they are.)
        _ if vet.is_some() => Aim::At { x: f64::NAN, y: f64::NAN, at: None, vet },
        _ => Aim::Stop,
    }
}

/// One element's wheel listeners that could cancel, as a text ('' for none):
/// where they are in the page's scripts (vetWheelPoints' sigs).
pub fn wheel_sig(r: &Value) -> String {
    let mut v: Vec<String> = r.get("listeners").and_then(|l| l.as_array()).cloned().unwrap_or_default().iter().filter(|l| {
        let ty = l.get("type").and_then(|t| t.as_str()).unwrap_or("");
        matches!(ty, "wheel" | "mousewheel" | "DOMMouseScroll") && l.get("passive").and_then(|p| p.as_bool()) != Some(true)
    }).map(|l| {
        let f = |k: &str| match l.get(k) { Some(Value::Number(n)) => n.to_string(), Some(Value::String(s)) => s.clone(), _ => String::new() };
        format!("{}:{}:{}", f("scriptId"), f("lineNumber"), f("columnNumber"))
    }).collect();
    v.sort();
    v.join("|")
}

/// The points to look at (whole numbers, at most 300).
pub fn vet_points(points: &[Value]) -> Vec<(i64, i64)> {
    points.iter().take(WHEEL_VET_POINTS).filter_map(|p| {
        let (x, y) = (num(p.get(0))?, num(p.get(1))?);
        (x.is_finite() && y.is_finite()).then(|| (x.round() as i64, y.round() as i64))
    }).collect()
}

struct Wheel {
    i: usize,
    drawer: bool,
    x: f64,
    y: f64,
    ticks: std::collections::VecDeque<Tick>,
    aim: String,
    vet: Option<(String, String)>,
    sent: u32,
    stopped: bool,
    gone: bool,
    at: Option<Value>,
    there: bool,
    last_at: Option<Instant>,
    gap: f64,
    aim_cost: f64,
    reply: Box<dyn FnOnce(Value)>,
}

impl Wheel {
    /// ms until `gap` after the last tick (0 when that is past).
    fn until_due(&self, less: f64) -> u64 {
        let Some(t) = self.last_at else { return 0 };
        (self.gap - t.elapsed().as_secs_f64() * 1000.0 - less).max(0.0) as u64
    }
}

fn after(ms: u64, f: impl FnOnce() + 'static) { if ms == 0 { f() } else { later(Duration::from_millis(ms), f) } }

/// browserWheel.
pub fn wheel(i: usize, key: &str, m: &Value, reply: Box<dyn FnOnce(Value)>) {
    let (Some(x), Some(y)) = (num(m.get("x")), num(m.get("y"))) else { return reply(json!({ "ok": false, "error": "wheel needs x and y (where the pointer is)" })) };
    let vet = m.get("vet").and_then(|v| Some((v.get("stack")?.as_str()?.to_string(), v.get("mark")?.as_str()?.to_string())));
    let w = Wheel { i, drawer: key.starts_with("drawer:"), x, y, ticks: wheel_ticks(m).into(), aim: m.get("aim").and_then(|a| a.as_str()).unwrap_or("").to_string(), vet,
        sent: 0, stopped: false, gone: false, at: None, there: false, last_at: None, gap: 0.0, aim_cost: 0.0, reply };
    wheel_next(w);
}

fn wheel_next(mut w: Wheel) {
    let Some(t) = w.ticks.pop_front() else { return wheel_end(w) };
    if t.dx == 0.0 && t.dy == 0.0 { w.gap = t.wait; return wheel_next(w); }
    // The wait comes BEFORE the aim, by about what an aim takes: a point
    // aimed at and sent to 30 ms later may be on another page by then.
    after(w.until_due(w.aim_cost), move || {
        let aimed = Instant::now();
        if w.aim.is_empty() { wheel_send(w, t, aimed) } else { wheel_aim(w, t, aimed, 0) }
    });
}

fn wheel_aim(w: Wheel, t: Tick, aimed: Instant, round: usize) {
    let code = format!("({})({},{}{})", w.aim, w.x, w.y, if round > 0 { ",true" } else { "" });
    browser::eval(w.i, &code, Box::new(move |r| {
        let a = r.map(|v| aim_answer(&v)).unwrap_or(Aim::Stop);
        let mut w = w;
        match a {
            Aim::Gone => { w.gone = true; wheel_end(w) }
            Aim::Stop => { w.stopped = true; wheel_end(w) }
            Aim::At { x, y, at, vet } => {
                if let (Some(pts), Some((stack, mark))) = (vet.as_ref(), w.vet.clone()) {
                    if round < WHEEL_VET_ROUNDS {
                        let pts = vet_points(pts);
                        let i = w.i;
                        // A look that fails: the tick goes to the point this answer gave.
                        return wheel_vet(i, pts, stack, mark, Box::new(move |ok| {
                            if ok { wheel_aim(w, t, aimed, round + 1) } else { wheel_aimed(w, t, aimed, x, y, at) }
                        }));
                    }
                }
                wheel_aimed(w, t, aimed, x, y, at)
            }
        }
    }));
}

fn wheel_aimed(mut w: Wheel, t: Tick, aimed: Instant, x: f64, y: f64, at: Option<Value>) {
    if !x.is_finite() || !y.is_finite() { w.stopped = true; return wheel_end(w); }
    if at.is_some() { w.at = at; }
    if x != w.x || y != w.y { w.x = x; w.y = y; w.there = false; }
    wheel_send(w, t, aimed)
}

/// The pointer there (the cursor glides on a drawer tab), then the tick at its time.
fn wheel_send(mut w: Wheel, t: Tick, aimed: Instant) {
    if !w.there {
        w.there = true;
        let (i, drawer) = (w.i, w.drawer);
        let st = held_ptr(i);
        let from = st.x.zip(st.y);
        let (b, bs) = st.down.as_ref().map(|b| (b.clone(), bit(b))).unwrap_or(("none".into(), 0));
        let steps = vec![
            Step::Cursor { x: w.x, y: w.y, pressed: st.down.is_some(), ms: glide_ms(from, (w.x, w.y)), end: false, click: false },
            Step::Ev("mouseMoved", w.x, w.y, b, bs, 0),
        ];
        browser::with(|s| s.panels[i].mouse_at = Some((w.x as f32, w.y as f32)));
        return run(i, drawer, steps.into(), Box::new(move || wheel_send(w, t, aimed)));
    }
    w.aim_cost = (200f64).min(((w.aim_cost + aimed.elapsed().as_secs_f64() * 1000.0) / 2.0).round());
    after(w.until_due(0.0), move || {
        let st = held_ptr(w.i);
        let (b, bs) = st.down.as_ref().map(|b| (b.clone(), bit(b))).unwrap_or(("none".into(), 0));
        let p = json!({ "type": "mouseWheel", "x": w.x, "y": w.y, "deltaX": t.dx, "deltaY": t.dy, "button": b, "buttons": bs });
        let i = w.i;
        browser::cdp(i, "Input.dispatchMouseEvent", p, Box::new(move |_, _| {
            let mut w = w;
            w.last_at = Some(Instant::now());
            w.sent += 1;
            w.gap = t.wait;
            wheel_next(w)
        }));
    });
}

fn wheel_end(w: Wheel) {
    let wait = if w.sent > 0 { w.until_due(0.0) } else { 0 };
    after(wait, move || {
        let i = w.i;
        let fin = move || {
            let url = browser::with(|s| s.panels.get(i).map(|p| p.url.clone()).unwrap_or_default());
            let mut r = json!({ "ok": true, "url": url, "x": w.x, "y": w.y, "ticks": w.sent });
            if w.stopped || w.gone { r["stopped"] = json!(true); }
            if w.gone { r["gone"] = json!(true); }
            if let Some(a) = w.at { r["at"] = a; }
            (w.reply)(r)
        };
        if w.there {
            let down = held_ptr(i).down.is_some();
            run(i, w.drawer, vec![Step::Cursor { x: w.x, y: w.y, pressed: down, ms: 0.0, end: true, click: false }].into(), Box::new(fin));
        } else { fin() }
    });
}

fn held_ptr(i: usize) -> Ptr {
    browser::with(|s| s.panels.get(i).map(|p| Ptr { x: p.mouse_at.map(|m| m.0 as f64), y: p.mouse_at.map(|m| m.1 as f64), down: p.mouse_down.clone() }).unwrap_or_default())
}

/// vetWheelPoints: the elements at `pts` from the page (`stack`), each one's
/// wheel listeners that could cancel, told to the page (`mark`). `done(false)`:
/// the look could not be done.
fn wheel_vet(i: usize, pts: Vec<(i64, i64)>, stack: String, mark: String, done: Box<dyn FnOnce(bool)>) {
    if pts.is_empty() { return done(true); }
    let finish = move |ok: bool, done: Box<dyn FnOnce(bool)>| {
        browser::cdp(i, "Runtime.releaseObjectGroup", json!({ "objectGroup": WHEEL_GROUP }), Box::new(|_, _| {}));
        done(ok)
    };
    let list: Vec<Value> = pts.iter().map(|(x, y)| json!([x, y])).collect();
    let expr = format!("{stack}({})", Value::Array(list));
    browser::cdp(i, "Runtime.evaluate", json!({ "objectGroup": WHEEL_GROUP, "returnByValue": false, "expression": expr }), Box::new(move |ok, r| {
        let Some(arr) = r.pointer("/result/objectId").and_then(|o| o.as_str()).filter(|_| ok).map(str::to_string) else { return finish(false, done) };
        browser::cdp(i, "Runtime.getProperties", json!({ "objectId": arr, "ownProperties": true }), Box::new(move |ok, r| {
            if !ok { return finish(false, done); }
            let mut items: Vec<(u64, String)> = r.get("result").and_then(|x| x.as_array()).cloned().unwrap_or_default().iter().filter_map(|p| {
                let n: u64 = p.get("name")?.as_str()?.parse().ok()?;
                Some((n, p.get("value")?.get("objectId")?.as_str()?.to_string()))
            }).collect();
            items.sort_by_key(|x| x.0);
            wheel_sigs(i, items.into_iter().map(|x| x.1).collect(), Vec::new(), Box::new(move |sigs| {
                browser::cdp(i, "Runtime.callFunctionOn", json!({ "objectId": arr, "functionDeclaration": mark, "arguments": [{ "value": sigs }], "returnByValue": true }),
                    Box::new(move |ok, _| finish(ok, done)));
            }));
        }));
    }));
}

fn wheel_sigs(i: usize, mut ids: std::collections::VecDeque<String>, mut out: Vec<String>, done: Box<dyn FnOnce(Vec<String>)>) {
    let Some(id) = ids.pop_front() else { return done(out) };
    browser::cdp(i, "DOMDebugger.getEventListeners", json!({ "objectId": id }), Box::new(move |ok, r| {
        out.push(if ok { wheel_sig(&r) } else { String::new() });
        wheel_sigs(i, ids, out, done)
    }));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn listener_rows_keep_gestures_only() {
        let r = json!({ "listeners": [
            { "type": "touchstart", "passive": true, "handler": { "description": "function (e) {\n  go(e)\n}" } },
            { "type": "pointerdown", "useCapture": true, "handler": { "description": "f" } },
            { "type": "keydown", "handler": { "description": "k" } },
            { "type": "touchmove", "handler": { "description": "function crundiTouchProbe(){}" } },
        ] });
        let rows = listener_rows(&r);
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0], json!({ "type": "touchstart", "passive": true, "handler": "function (e) { go(e) }" }));
        assert_eq!(rows[1], json!({ "type": "pointerdown", "capture": true, "handler": "f" }));
    }

    #[test]
    fn wheel_ticks_and_aims() {
        let m = json!({ "ticks": [{ "dx": 0, "dy": 100, "wait": 30 }, { "dx": "5", "dy": null, "wait": 9000 }] });
        assert_eq!(wheel_ticks(&m), vec![Tick { dx: 0.0, dy: 100.0, wait: 30.0 }, Tick { dx: 5.0, dy: 0.0, wait: 500.0 }]);
        let many = json!({ "ticks": (0..100).map(|_| json!({ "dy": 1 })).collect::<Vec<_>>() });
        assert_eq!(wheel_ticks(&many).len(), 60);
        assert_eq!(aim_answer(&json!("{\"gone\":true}")), Aim::Gone);
        assert_eq!(aim_answer(&Value::Null), Aim::Stop);
        assert_eq!(aim_answer(&json!({ "x": "nope" })), Aim::Stop);
        assert_eq!(aim_answer(&json!({ "x": 3, "y": 4, "at": { "top": 0 } })), Aim::At { x: 3.0, y: 4.0, at: Some(json!({ "top": 0 })), vet: None });
        match aim_answer(&json!("{\"x\":1,\"y\":2,\"vet\":[[1.4,2.6],[\"a\",1]]}")) {
            Aim::At { x, vet: Some(v), .. } => { assert_eq!(x, 1.0); assert_eq!(vet_points(&v), vec![(1, 3)]); }
            a => panic!("{a:?}"),
        }
    }

    #[test]
    fn wheel_sigs_name_cancelling_listeners() {
        let r = json!({ "listeners": [
            { "type": "wheel", "passive": false, "scriptId": "12", "lineNumber": 4, "columnNumber": 9 },
            { "type": "wheel", "passive": true, "scriptId": "13", "lineNumber": 1, "columnNumber": 1 },
            { "type": "mousewheel", "scriptId": "2", "lineNumber": 0, "columnNumber": 3 },
            { "type": "scroll", "scriptId": "9", "lineNumber": 0, "columnNumber": 0 },
        ] });
        assert_eq!(wheel_sig(&r), "12:4:9|2:0:3");
        assert_eq!(wheel_sig(&json!({ "listeners": [] })), "");
    }

    #[test]
    fn errors() {
        assert_eq!(mouse_error(&json!({ "action": "fly", "x": 1, "y": 1 })).unwrap(), "action must be one of move, click, double_click, down, up, drag");
        assert_eq!(mouse_error(&json!({ "action": "click" })).unwrap(), "click needs x and y");
        assert_eq!(mouse_error(&json!({ "action": "drag", "x": 1, "y": 1 })).unwrap(), "drag needs toX and toY (where to release)");
        assert_eq!(mouse_error(&json!({ "action": "up", "x": 1 })).unwrap(), "up takes both x and y, or neither");
        assert_eq!(mouse_error(&json!({ "x": 1, "y": 2, "button": "side" })).unwrap(), "button must be \"left\", \"right\" or \"middle\"");
        assert!(mouse_error(&json!({ "x": "3", "y": 4 })).is_none());
    }

    #[test]
    fn plans() {
        let mut st = Ptr::default();
        let s = plan(&json!({ "x": 10, "y": 20 }), &mut st).unwrap();
        let evs: Vec<_> = s.iter().filter_map(|x| if let Step::Ev(t, _, _, _, _, c) = x { Some((*t, *c)) } else { None }).collect();
        assert_eq!(evs, vec![("mouseMoved", 0), ("mousePressed", 1), ("mouseReleased", 1)]);
        assert_eq!((st.x, st.y, st.down.clone()), (Some(10.0), Some(20.0), None));
        // Down, then move while held: the path in steps.
        plan(&json!({ "action": "down", "x": 0, "y": 0 }), &mut st).unwrap();
        assert_eq!(st.down.as_deref(), Some("left"));
        let s = plan(&json!({ "action": "move", "x": 100, "y": 0, "duration": 160 }), &mut st).unwrap();
        assert_eq!(s.iter().filter(|x| matches!(x, Step::Ev("mouseMoved", ..))).count(), 10);
        let s = plan(&json!({ "action": "up" }), &mut st).unwrap();
        assert!(s.iter().any(|x| matches!(x, Step::Ev("mouseReleased", ..))));
        assert!(st.down.is_none());
        let s = plan(&json!({ "action": "double_click", "x": 5, "y": 5 }), &mut st).unwrap();
        assert!(s.iter().any(|x| matches!(x, Step::Ev("mousePressed", _, _, _, _, 2))));
        assert_eq!(glide_ms(Some((0.0, 0.0)), (0.0, 0.5)), 0.0);
        assert_eq!(glide_ms(Some((0.0, 0.0)), (1000.0, 0.0)), 480.0);
        let mut fresh = Ptr::default();
        assert!(plan(&json!({ "action": "up" }), &mut fresh).is_err());
    }
}
