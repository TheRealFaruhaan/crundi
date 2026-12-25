//! What a widget does by itself when its data turns so (`when`: `[{ if, do }]`,
//! the web's `whenTriggers`): a sound or a sentence as a condition becomes
//! true, never at the first values, and once for all copies of the widget
//! that hear the same change. The host plays it, or not (muted).

use crate::actions::{self, heard};
use crate::eval::{s, Eval};
use crate::host::{Action, Host};
use crate::runtime::Native;
use crundi_core::nw_view::sources_read;
use gpui::{App, Context};
use serde_json::Value;
use std::cell::{Cell, RefCell};
use std::collections::{BTreeMap, HashMap};
use std::rc::{Rc, Weak};
use std::time::{Duration, Instant};

/// Sources and their revisions.
type Revs = BTreeMap<String, u64>;
/// Whether one of `a` is older than `b` has it.
fn below(a: &Revs, b: &Revs) -> bool { a.iter().any(|(k, v)| b.get(k).is_some_and(|b| v < b)) }

struct Rule {
    cond: Value,
    /// It among the widget's: its place and what it asks.
    key: String,
    /// The sources it asks.
    reads: Vec<String>,
    /// Its sounds and its sentences: nothing else is done unasked.
    steps: Vec<Value>,
    was: bool,
}
/// A copy's rules, how each stood when last looked at, and whether they were.
pub struct Rules {
    all: Vec<Rule>,
    known: bool,
    /// The sources' revisions this copy was told of, and those it had when
    /// its rules were last looked at.
    revs: Revs,
    then: Revs,
    widget: String,
    heard: Rc<Heard>,
    me: u64,
}

/// The time in which the same rule of another copy is the same turn, where
/// nothing in the data is newer.
const SAME: Duration = Duration::from_secs(2);

/// What has played, kept for the widget and not for a copy; the last copy
/// takes it along.
#[derive(Default)]
struct Heard { rules: RefCell<HashMap<String, Played>> }
/// The rule stands true as far as was heard; the revisions it played at, the
/// copy that played it and when.
struct Played { on: bool, at: Revs, by: u64, t: Instant }
thread_local! {
    static HEARD: RefCell<HashMap<String, Weak<Heard>>> = RefCell::default();
    static COPIES: Cell<u64> = const { Cell::new(0) };
}

impl Heard {
    fn of(widget: &str) -> Rc<Heard> {
        if widget.is_empty() { return Rc::default(); }
        HEARD.with_borrow_mut(|h| h.get(widget).and_then(Weak::upgrade).unwrap_or_else(|| {
            let new = Rc::<Heard>::default();
            h.insert(widget.into(), Rc::downgrade(&new));
            new
        }))
    }
    /// The copy `me` heard a rule turn true or false: whether it plays now
    /// (scripts/fixtures/native-widgets/when.json, the web's `playsNow`). It
    /// plays again once a copy heard it turn false, or was itself still
    /// false at a later revision (`then`); an older revision than it played
    /// at counts for nothing.
    fn plays(&self, rule: &Rule, me: u64, revs: &Revs, then: &Revs, on: bool, now: Instant) -> bool {
        let mut all = self.rules.borrow_mut();
        if let Some(p) = all.get_mut(&rule.key) {
            if below(revs, &p.at) { return false; }
            if !on { p.on = false; return false; }
            let same = if p.on { !below(&p.at, then) } else { p.by != me && !below(&p.at, revs) && now.saturating_duration_since(p.t) < SAME };
            if same { return false; }
        }
        if !on { return false; }
        let at = rule.reads.iter().filter_map(|n| Some((n.clone(), *revs.get(n)?))).collect();
        all.insert(rule.key.clone(), Played { on: true, at, by: me, t: now });
        true
    }
}

impl Rules {
    pub fn read(when: &Value, widget: &str) -> Rules {
        let all: Vec<Rule> = actions::list(Some(when)).into_iter().enumerate().map(|(i, w)| {
            let cond = w.get("if").cloned().unwrap_or_default();
            Rule {
                key: format!("{i}#{cond}"), reads: sources_read([&cond]).into_iter().collect(), cond, was: false,
                steps: actions::list(w.get("do")).into_iter().filter(|a| matches!(s(a, "kind"), Some("sound" | "speak"))).collect(),
            }
        }).collect();
        // One without rules is no copy to them.
        let heard = if all.is_empty() { Rc::default() } else { Heard::of(widget) };
        Rules { all, known: false, revs: Revs::new(), then: Revs::new(), widget: widget.into(), heard, me: COPIES.with(|c| { c.set(c.get() + 1); c.get() }) }
    }
    /// The copy is told of a source: its revision is this now.
    pub fn told(&mut self, source: &str, host: &dyn Host) {
        if self.all.is_empty() { return; }
        let Some(rev) = host.rev(source) else { return };
        // A server that began again counts from the start.
        if self.revs.insert(source.into(), rev).is_some_and(|was| rev < was) {
            for p in self.heard.rules.borrow_mut().values_mut() { p.at.remove(source); }
        }
    }
    /// Told, but its value is the one it had.
    pub fn the_same(&mut self) { if !self.all.is_empty() { self.then = self.revs.clone(); } }
}
impl Drop for Rules {
    fn drop(&mut self) {
        for p in self.heard.rules.borrow_mut().values_mut() { if p.by == self.me { p.on = false; } }
        if Rc::strong_count(&self.heard) == 1 { HEARD.try_with(|h| if let Ok(mut h) = h.try_borrow_mut() && h.get(&self.widget).is_some_and(|w| w.ptr_eq(&Rc::downgrade(&self.heard))) { h.remove(&self.widget); }).ok(); }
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
        let now = cx.background_executor().now();
        let mut out = vec![];
        let Rules { all, revs, then, heard: played, me, .. } = &mut self.rules;
        for r in all.iter_mut() {
            let on = ev.cond(&r.cond);
            if std::mem::replace(&mut r.was, on) == on || !play || !played.plays(r, *me, revs, then, on, now) { continue; }
            // Its words are those of now.
            out.extend(r.steps.iter().filter_map(|a| heard(a, &ev)));
        }
        then.clone_from(revs);
        // The host may be telling its copies just now.
        if !out.is_empty() { cx.defer(move |cx: &mut App| for what in out { host.act(Action { what, press: false, done: Box::new(|_, _| {}) }, cx) }); }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::host::{Doc, Do, Place};
    use crate::samples::{self, Memory};
    use crate::tests::{alone, init};
    use core::prelude::v1::test;
    use gpui::TestAppContext;
    use serde_json::json;

    #[test]
    fn only_what_is_heard_and_kept_by_the_copies() {
        let of = |w: &str| Rules::read(&json!([{ "if": "a.b", "do": [{ "kind": "sound", "sound": "error" }, { "kind": "emit", "name": "x" }, { "kind": "speak", "text": "y" }] }, "x", { "if": true, "do": { "kind": "run", "name": "z" } }]), w);
        let (a, b, c) = (of("t/kept"), of("t/kept"), of(""));
        assert_eq!(a.all.iter().map(|r| r.steps.len()).collect::<Vec<_>>(), [2, 0]);
        assert_eq!(a.all[0].reads, ["a"]);
        assert!(Rc::ptr_eq(&a.heard, &b.heard) && !Rc::ptr_eq(&a.heard, &c.heard));
        let kept = || HEARD.with_borrow(|h| h.contains_key("t/kept"));
        drop(a);
        assert!(kept());
        drop(b);
        assert!(!kept(), "the last copy takes it along");
    }

    /// How often a rule has played after each step, for copies opened,
    /// closed and told in any order, as the web's and Android's.
    #[gpui::test]
    fn the_shared_cases(cx: &mut TestAppContext) {
        let _g = alone();
        init(cx);
        let mut wrong = vec![];
        for c in samples::read("when").unwrap()["cases"].as_array().unwrap() {
            // Each copy has a host of its own, so that one can be told late.
            let mut on: HashMap<String, (Rc<Memory>, gpui::Entity<Native>)> = HashMap::new();
            let mut said = 0;
            for (i, st) in c["steps"].as_array().unwrap().iter().enumerate() {
                let who = st["copy"].as_str().unwrap().to_string();
                if let Some(o) = st.get("open") {
                    let given = o["data"].as_object().unwrap();
                    let data: serde_json::Map<String, Value> = given.iter().map(|(k, v)| (k.clone(), v["value"].clone())).collect();
                    let sources: serde_json::Map<String, Value> = given.keys().map(|k| (k.clone(), json!({}))).collect();
                    let doc = Doc::of_manifest(format!("when/{}", c["name"]), &json!({ "sources": sources, "view": { "type": "text", "text": "x" }, "when": [{ "if": c["if"], "do": { "kind": "speak", "text": "On" } }] }));
                    let host = Memory::new(doc, data.into(), o.get("store").cloned().unwrap_or_else(|| json!({})));
                    for (k, v) in given { if let Some(r) = v["rev"].as_u64() { host.counts.set(true); host.at_rev(k, r); } }
                    let n = cx.update(|cx| host.mount(Place::Tab, cx));
                    on.insert(who, (host, n));
                } else if st.get("close").is_some() {
                    said += on.remove(&who).map_or(0, |x| count(&x.0));
                    cx.run_until_parked();
                    cx.update(|_| {});
                } else if let Some(d) = st.get("data") {
                    let (host, _) = &on[&who];
                    let name = d["name"].as_str().unwrap();
                    cx.update(|cx| host.push_at(name, d["value"].clone(), d["rev"].as_u64(), cx));
                } else {
                    let (host, _) = &on[&who];
                    for (k, v) in st["store"].as_object().unwrap() { cx.update(|cx| host.set(k, v.clone(), cx)); }
                }
                cx.run_until_parked();
                said += on.values().map(|x| count(&x.0)).sum::<u64>();
                if Some(said) != st["plays"].as_u64() { wrong.push(format!("{} step {i}: {said}, not {}", c["name"], st["plays"])); }
            }
        }
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
    }
    fn count(host: &Memory) -> u64 { host.asked.borrow_mut().drain(..).filter(|d| matches!(d, Do::Speak { .. })).count() as u64 }
}
