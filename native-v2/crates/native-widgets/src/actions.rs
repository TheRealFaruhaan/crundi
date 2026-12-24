//! A press's actions (the web's runActions): one after the other, stopping
//! at the first that fails, its failure said with what was done before it.

use crate::eval::{s, Eval, Row};
use crate::host::{Action, Do, Done, Host};
use crate::runtime::Native;
use crundi_core::nw_bind::{self, Part};
use gpui::{App, ClipboardItem, Context, SharedString, WeakEntity};
use serde_json::{json, Value};
use std::rc::Rc;

/// The words of a failure: the reason, and the whole line when earlier
/// steps did their part.
#[derive(Debug, PartialEq)]
pub struct Fail { pub error: String, pub line: Option<String> }
impl Fail {
    /// Its line under what was pressed.
    pub fn said(self, could_not: &str) -> SharedString { self.line.unwrap_or_else(|| format!("Could not {could_not}: {}", self.error)).into() }
}

/// What a run of actions ends with.
pub type End = Box<dyn FnOnce(Result<(), Fail>, &mut App)>;

/// Actions for one press; `at`: the rows it was in, where what it names is
/// looked for first; `form`: the form it was in, which a save saves.
pub struct Run { pub steps: Vec<Value>, pub row: Option<Row>, pub at: String, pub press: bool, pub done: Vec<String>, pub form: Option<SharedString> }

/// A field's actions, one or a list.
pub fn list(v: Option<&Value>) -> Vec<Value> {
    match v { Some(Value::Array(a)) => a.iter().filter(|x| x.is_object()).cloned().collect(), Some(v @ Value::Object(_)) => vec![v.clone()], _ => vec![] }
}

/// An action's words: what it did, and what it could not do. Only what
/// keeps or sends something says what it did.
fn step_words(a: &Value) -> (String, String) {
    let nm = s(a, "name").filter(|n| !n.is_empty());
    let two = |a: &str, b: &str| (a.to_string(), b.to_string());
    match s(a, "kind").unwrap_or_default() {
        "save" | "set" | "toggle" => two("saved", "save"),
        "run" => match nm { Some(n) => (format!("ran {n}"), format!("run {n}")), None => two("ran the action", "run the action") },
        "emit" => two("told Claude", "tell Claude"),
        "prompt" => two("told the chat", "tell the chat"),
        "download" => two("downloaded it", "download it"),
        "copy" => two("", "copy it"),
        "link" => two("", "open the link"),
        _ => two("", "do that"),
    }
}
/// "Saved", "Saved and ran note", "Saved, ran note and told Claude".
fn steps_done(done: &[String]) -> String {
    let t = match done { [] => return String::new(), [one] => one.clone(), [all @ .., last] => format!("{} and {last}", all.join(", ")) };
    let mut c = t.chars();
    c.next().map_or(String::new(), |f| f.to_uppercase().collect::<String>() + c.as_str())
}

/// Run them from the first; `end` once the last is done or one failed.
pub fn run(native: WeakEntity<Native>, mut r: Run, end: End, cx: &mut App) {
    if r.steps.is_empty() { return end(Ok(()), cx); }
    let a = r.steps.remove(0);
    let (row, at, press, form) = (r.row.clone(), r.at.clone(), r.press, r.form.clone());
    let (next, step) = (native.clone(), a.clone());
    // What comes back is handled once whoever told us is done.
    let done: Done = Box::new(move |out, cx| cx.defer(move |cx| match out {
        Ok(_) => {
            let did = step_words(&step).0;
            if !did.is_empty() && !r.done.contains(&did) { r.done.push(did); }
            run(next, r, end, cx);
        }
        Err(error) => {
            let line = (!r.done.is_empty()).then(|| format!("{}, but could not {}: {error}", steps_done(&r.done), step_words(&step).1));
            end(Err(Fail { error, line }), cx);
        }
    }));
    native.update(cx, |n, cx| n.act(&a, row.as_ref(), &at, press, form, done, cx)).ok();
}

/// A toast that needs no answer.
pub fn say(host: &Rc<dyn Host>, text: &str, cx: &mut App) { host.act(Action { what: Do::Toast { text: text.into() }, press: true, done: Box::new(|_, _| {}) }, cx); }

/// `value` put at `path` inside `base` (the web's setIn): objects made where there are none.
pub fn set_in(base: Option<&Value>, path: &[Part], value: Value) -> Value {
    let Some((first, rest)) = path.split_first() else { return value };
    let inner = |b: Option<&Value>| set_in(b, rest, value.clone());
    match (first, base) {
        (Part::Index(i), Some(Value::Array(a))) => {
            let mut a = a.clone();
            let i = *i as usize;
            while a.len() <= i { a.push(Value::Null); }
            a[i] = inner(Some(&a[i]).filter(|v| !v.is_null()));
            Value::Array(a)
        }
        _ => {
            let k = match first { Part::Key(k) => k.clone(), Part::Index(i) => i.to_string() };
            let mut o = base.and_then(Value::as_object).cloned().unwrap_or_default();
            let v = inner(o.get(&k));
            o.insert(k, v);
            Value::Object(o)
        }
    }
}

/// Only http and https open.
pub fn safe_link(u: &str) -> bool {
    let low = u.to_lowercase();
    ["http://", "https://"].iter().any(|p| low.strip_prefix(p).is_some_and(|r| !r.is_empty() && !r.starts_with('/'))) && !u.contains(|c: char| c.is_whitespace() || c.is_control())
}

/// The files a prompt takes along: the refs its paths hold.
fn refs(v: Option<&Value>, ev: &Eval) -> Vec<String> {
    let paths: Vec<&str> = match v { Some(Value::Array(a)) => a.iter().filter_map(Value::as_str).collect(), Some(Value::String(p)) => vec![p], _ => vec![] };
    let mut out = vec![];
    for p in paths {
        let one = |v: &Value| v.get("ref").and_then(Value::as_str).map(str::to_string);
        match ev.path(p) { Some(Value::Array(a)) => out.extend(a.iter().filter_map(one)), Some(v) => out.extend(one(&v)), None => {} }
    }
    out
}

/// A `sound` or a `speak` as the host is asked for it. None: it names nothing.
pub fn heard(a: &Value, ev: &Eval) -> Option<Do> {
    if s(a, "kind") == Some("speak") { return Some(Do::Speak { text: ev.text(a.get("text")).chars().take(300).collect() }); }
    let (name, file) = (s(a, "sound").map(str::to_string), crate::eval::src(a.get("src"), ev));
    let seconds = a.get("maxSeconds").and_then(Value::as_f64).filter(|n| *n != 0.).unwrap_or(10.).clamp(0.1, 10.);
    (name.is_some() || !file.is_empty()).then_some(Do::Sound { name, file, seconds })
}

impl Native {
    /// One action.
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn act(&mut self, a: &Value, row: Option<&Row>, at: &str, press: bool, form: Option<SharedString>, done: Done, cx: &mut Context<Self>) {
        let world = self.world.clone();
        let next = std::cell::Cell::new(None);
        let ev = Eval::new(&world, row, &next);
        let host = self.host.clone();
        let ask = |what: Do, done: Done, cx: &mut Context<Self>| host.act(Action { what, press, done }, cx);
        let word = |k: &str| s(a, k).unwrap_or_default().to_string();
        match s(a, "kind").unwrap_or_default() {
            // Text sent on: a missing value is empty here ("–" is for display only).
            "prompt" => ask(Do::Prompt { text: a.get("text").map(|t| nw_bind::eval_payload_text(t, &ev.ctx())).unwrap_or_default(), attach: refs(a.get("attach"), &ev) }, done, cx),
            "link" => {
                let url = ev.text(a.get("url")).trim().to_string();
                if safe_link(&url) { ask(Do::Open { url }, done, cx) } else { done(Err("only http and https addresses open".into()), cx) }
            }
            "set" => { let v = a.get("value").map_or(Value::Null, |v| nw_bind::eval_literal(v, &ev.ctx())); self.set_key(&word("key"), v, done, cx); self.overrule(&word("key"), cx) }
            "toggle" => { let on = nw_bind::truthy(ev.path(&word("key")).as_ref()); self.set_key(&word("key"), Value::Bool(!on), done, cx); self.overrule(&word("key"), cx) }
            "save" => self.save(a, at, form, done, cx),
            "copy" => {
                cx.write_to_clipboard(ClipboardItem::new_string(ev.text(a.get("text")).to_string()));
                say(&host, "Copied", cx);
                done(Ok(Value::Null), cx)
            }
            "sort" => {
                if let Some(l) = self.leaf_of(&word("table"), at) { let (by, order) = (word("by"), s(a, "order").unwrap_or("toggle").to_string()); l.update(cx, |l, cx| l.sort(&by, &order, cx)); }
                done(Ok(Value::Null), cx)
            }
            "filter" => {
                if let Some(l) = self.leaf_of(&word("table"), at) { let q = ev.text(a.get("value")).to_string(); l.update(cx, |l, cx| l.filter(q, cx)); }
                done(Ok(Value::Null), cx)
            }
            "emit" => ask(Do::Event { name: word("name"), payload: a.get("payload").map_or_else(|| json!({}), |p| nw_bind::eval_literal(p, &ev.ctx())) }, done, cx),
            "run" => ask(Do::Run { name: word("name"), params: a.get("params").map_or_else(|| json!({}), |p| nw_bind::eval_literal(p, &ev.ctx())) }, done, cx),
            "download" => self.download(a, row, at, press, done, cx),
            // The host plays it, or not (muted, no device): never a failure of the press.
            "sound" | "speak" => {
                if let Some(what) = heard(a, &ev) { ask(what, Box::new(|_, _| {}), cx); }
                done(Ok(Value::Null), cx)
            }
            k => done(Err(format!("this action is not known here: {k}")), cx),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn says_what_was_done() {
        let d = |x: &[&str]| steps_done(&x.iter().map(|s| s.to_string()).collect::<Vec<_>>());
        assert_eq!(d(&["saved"]), "Saved");
        assert_eq!(d(&["saved", "ran note", "told Claude"]), "Saved, ran note and told Claude");
        assert_eq!(step_words(&json!({ "kind": "run", "name": "note" })).1, "run note");
    }

    #[test]
    fn sets_deep_inside() {
        let p = nw_bind::parse_path("store.a.b[1].c").unwrap();
        assert_eq!(set_in(Some(&json!({ "b": [1], "x": 2 })), &p[2..], json!(9)), json!({ "b": [1, { "c": 9 }], "x": 2 }));
        assert_eq!(set_in(None, &p[2..3], json!(9)), json!({ "b": 9 }));
        assert_eq!(set_in(None, &[], json!(9)), json!(9));
    }

    #[test]
    fn only_web_links() {
        assert!(safe_link("https://a.b/c?d"));
        for bad in ["javascript:alert(1)", "file:///etc/passwd", "https://", "https:///x", "http://a b", ""] { assert!(!safe_link(bad), "{bad}"); }
    }
}
