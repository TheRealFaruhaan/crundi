//! What the tests of several screens start from: a small factory, a run of it,
//! and which parts told their views.

use super::answers;
use gpui::{Entity, TestAppContext};
use serde_json::{json, Value};
use std::{cell::RefCell, collections::BTreeMap, rc::Rc};

/// How often each part told its view.
#[derive(Clone, Default)]
pub(super) struct Told(Rc<RefCell<BTreeMap<&'static str, usize>>>);
impl Told {
    pub(super) fn watch<T: 'static>(&self, name: &'static str, part: &Entity<T>, cx: &mut TestAppContext) {
        let to = self.0.clone();
        cx.update(|cx| cx.observe(part, move |_, _| *to.borrow_mut().entry(name).or_default() += 1).detach());
    }
    /// The parts that told since the last look, by name.
    pub(super) fn take(&self, cx: &mut TestAppContext) -> Vec<&'static str> { cx.run_until_parked(); std::mem::take(&mut *self.0.borrow_mut()).into_keys().collect() }
}

pub(super) fn factory() -> Value {
    json!({ "id": "f1", "name": "Pair", "version": 3, "roster": [{ "id": "manager", "name": "Manager" }, { "id": "e1", "name": "Ada" }],
        "nodes": [
            { "id": "s", "type": "start", "position": { "x": 0, "y": 0 } },
            { "id": "m", "type": "manager", "position": { "x": 0, "y": 200 } },
            { "id": "w", "type": "employee", "employeeId": "e1", "position": { "x": 0, "y": 400 } },
            { "id": "z", "type": "end", "position": { "x": 400, "y": 400 } }],
        "edges": [
            { "id": "a", "kind": "flow", "source": "s", "sourceHandle": "out", "target": "m" },
            { "id": "b", "kind": "flow", "source": "m", "sourceHandle": "out", "target": "w" },
            { "id": "c", "kind": "flow", "source": "w", "sourceHandle": "out", "target": "m" },
            { "id": "d", "kind": "flow", "source": "m", "sourceHandle": "finish", "target": "z" }],
        "settings": {} })
}

/// A run going, started a minute and a bit ago.
pub(super) fn a_run() -> Value {
    let at = chrono::DateTime::from_timestamp_millis(answers::now_ms() as i64 - 65_000).unwrap().to_rfc3339();
    json!({ "id": "r1", "project": "demo", "status": "running", "task": "Do it", "createdAt": at, "handoffs": 1, "snapshot": factory(),
        "history": [{ "type": "handoff", "nodeId": "m", "by": "manager", "summary": "Go" }],
        "tokens": [{ "id": "t1", "nodeId": "w", "status": "work", "employeeId": "e1", "employee": "Ada" }],
        "employees": { "e1": { "chatId": "c1", "activity": { "text": "Reading", "state": "working" } } },
        "usage": { "turns": 2, "costUsd": 0.5, "chats": 1 }, "view": { "tree": [{ "id": "m" }], "figures": { "elapsedMs": 65_000, "since": answers::now_ms() as i64 - 65_000 } } })
}
