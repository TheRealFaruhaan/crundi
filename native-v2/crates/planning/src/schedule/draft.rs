//! A schedule as the editor holds it: the server's object with its changes on
//! it, and what Save sends of it. It stays JSON, as the web's.

use super::rules;
use serde_json::{json, Value};

pub(super) fn ss(v: &Value, k: &str) -> String {
    match v.get(k) {
        Some(Value::String(x)) => x.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

pub(super) fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64() != Some(0.0),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}

pub(super) fn merge(base: Value, over: Option<&Value>) -> Value {
    let mut b = base;
    if let (Some(bo), Some(Value::Object(o))) = (b.as_object_mut(), over) {
        for (k, v) in o { bo.insert(k.clone(), v.clone()); }
    }
    b
}

/// The web's time and date inputs only ever hold a valid value or nothing.
pub(super) fn normed(d: &mut Value) {
    d["when"]["time"] = json!(rules::norm_time(&ss(&d["when"], "time")));
    d["when"]["date"] = json!(rules::norm_date(&ss(&d["when"], "date")));
}

/// What Save sends of a draft.
pub(super) fn payload(d: &Value) -> Value {
    json!({ "name": d["name"], "project": d["project"], "enabled": d["enabled"], "tz": rules::local_tz(), "action": d["action"], "when": d["when"], "conditions": d["conditions"], "webhook": d["webhook"] })
}
pub(super) fn strip_tz(mut v: Value) -> Value { if let Some(o) = v.as_object_mut() { o.remove("tz"); } v }
