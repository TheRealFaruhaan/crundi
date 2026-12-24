//! What a widget does by itself when its data turns so (`when`: `[{ if, do }]`,
//! the web's `whenTriggers`): a sound or a sentence as a condition becomes
//! true, never at the first values, and once for all copies of the widget
//! that hear the same change. The host plays it, or not (muted).

use crate::actions::{self, heard};
use crate::eval::{s, Eval};
use crate::host::{Action, Host};
use crate::runtime::Native;
use gpui::{App, Context};
use serde_json::Value;
use std::cell::{Cell, RefCell};
use std::collections::VecDeque;
use std::hash::{Hash as _, Hasher as _};
use std::time::{Duration, Instant};

struct Rule {
    cond: Value,
    /// Its sounds and its sentences: nothing else is done unasked.
    steps: Vec<Value>,
    was: bool,
    /// The change it last turned true at, and how often it did so at that one.
    at: String,
    turns: usize,
}
/// A copy's rules, how each stood when last looked at, and whether they were.
#[derive(Default)]
pub struct Rules { all: Vec<Rule>, known: bool }

impl Rules {
    pub fn read(when: &Value) -> Rules {
        let all = actions::list(Some(when)).into_iter().map(|w| Rule {
            cond: w.get("if").cloned().unwrap_or_default(),
            steps: actions::list(w.get("do")).into_iter().filter(|a| matches!(s(a, "kind"), Some("sound" | "speak"))).collect(),
            was: false, at: String::new(), turns: 0,
        }).collect();
        Rules { all, known: false }
    }
}

/// The time in which the same rule of another copy is the same change, where
/// the sources have no revisions.
const SAME: Duration = Duration::from_secs(2);
/// How many are remembered.
const MOST: usize = 200;
thread_local! {
    /// What has played: the widget, the rule and the change.
    static PLAYED: RefCell<VecDeque<(String, Instant)>> = const { RefCell::new(VecDeque::new()) };
}
/// Whether no copy has played this yet; it has from now on.
fn first(key: String, by_time: bool, now: Instant) -> bool {
    PLAYED.with_borrow_mut(|p| {
        if let Some(i) = p.iter().position(|x| x.0 == key) {
            if !by_time || now.saturating_duration_since(p[i].1) < SAME { return false; }
            p.remove(i);
        }
        p.push_back((key, now));
        if p.len() > MOST { p.pop_front(); }
        true
    })
}

/// The same for the same value, however its keys stand.
fn mark(v: &Value, h: &mut std::hash::DefaultHasher) {
    match v {
        Value::Null => 0u8.hash(h),
        Value::Bool(b) => (1u8, b).hash(h),
        Value::Number(n) => (2u8, n.as_f64().unwrap_or_default().to_bits()).hash(h),
        Value::String(t) => (3u8, t).hash(h),
        Value::Array(a) => { (4u8, a.len()).hash(h); a.iter().for_each(|v| mark(v, h)); }
        Value::Object(o) => {
            (5u8, o.len()).hash(h);
            let mut keys: Vec<_> = o.iter().collect();
            keys.sort_by_key(|k| k.0);
            for (k, v) in keys { k.hash(h); mark(v, h); }
        }
    }
}

impl Native {
    /// Look at the rules: those that turned true play. What there is at
    /// first, or until the widget's own values have come, only tells how
    /// they stand.
    pub(crate) fn look_at_rules(&mut self, cx: &mut Context<Self>) {
        if self.rules.all.is_empty() { return; }
        let host = self.host.clone();
        let world = self.world.clone();
        let next = Cell::new(None);
        let ev = Eval::new(&world, None, &next);
        let play = std::mem::replace(&mut self.rules.known, true) && host.loaded();
        // The change is known by the sources' revisions and what is saved.
        let mut change = None;
        let mut out = vec![];
        for (i, r) in self.rules.all.iter_mut().enumerate() {
            let now = ev.cond(&r.cond);
            let turned = now && !r.was;
            r.was = now;
            if !turned || !play { continue; }
            let at = change.get_or_insert_with(|| changed_at(&*host, world.data.as_object().into_iter().flat_map(|o| o.keys()), &world.store)).clone();
            // At one change it can turn more than once: copies count alike.
            if r.at != at { (r.at, r.turns) = (at.clone(), 0); }
            r.turns += 1;
            let key = if at.is_empty() { format!("{}#{i}", self.doc.widget) } else { format!("{}#{i}#{at}#{}", self.doc.widget, r.turns) };
            if !self.doc.widget.is_empty() && !first(key, at.is_empty(), cx.background_executor().now()) { continue; }
            // Its words are those of now.
            out.extend(r.steps.iter().filter_map(|a| heard(a, &ev)));
        }
        // The host may be telling its copies just now.
        if !out.is_empty() { cx.defer(move |cx: &mut App| for what in out { host.act(Action { what, press: false, done: Box::new(|_, _| {}) }, cx) }); }
    }
}

/// "" where no source has a revision.
fn changed_at<'a>(host: &dyn Host, names: impl Iterator<Item = &'a String>, store: &Value) -> String {
    let mut revs: Vec<(&String, u64)> = names.filter_map(|n| Some((n, host.rev(n)?))).collect();
    if revs.is_empty() { return String::new(); }
    revs.sort();
    let mut h = std::hash::DefaultHasher::new();
    revs.hash(&mut h);
    mark(store, &mut h);
    format!("{:x}", h.finish())
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use serde_json::json;

    #[test]
    fn only_what_is_heard_and_once() {
        let r = Rules::read(&json!([{ "if": "a.b", "do": [{ "kind": "sound", "sound": "error" }, { "kind": "emit", "name": "x" }, { "kind": "speak", "text": "y" }] }, "x", { "if": true, "do": { "kind": "run", "name": "z" } }]));
        assert_eq!(r.all.iter().map(|r| r.steps.len()).collect::<Vec<_>>(), [2, 0]);
        let t = Instant::now();
        assert!(first("w#0#a#1".into(), false, t) && !first("w#0#a#1".into(), false, t + SAME * 9));
        assert!(first("w#0".into(), true, t) && !first("w#0".into(), true, t + SAME / 2) && first("w#0".into(), true, t + SAME));
        for i in 0..MOST { first(format!("n{i}"), false, t); }
        assert_eq!(PLAYED.with_borrow(|p| p.len()), MOST);
    }

    #[test]
    fn a_store_is_known_by_what_it_holds() {
        let of = |v: Value| { let mut h = std::hash::DefaultHasher::new(); mark(&v, &mut h); h.finish() };
        assert_eq!(of(json!({ "a": 1, "b": [true, null] })), of(json!({ "b": [true, null], "a": 1.0 })));
        assert_ne!(of(json!({ "a": 1 })), of(json!({ "a": 2 })));
        assert_ne!(of(json!([[1], [2]])), of(json!([[1, 2], []])));
    }
}
