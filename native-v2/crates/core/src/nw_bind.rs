//! Ports the native widgets' binding: parsePath, step, readPath, renderTemplate, isDateLiteral, evalValue,
//! evalLiteral, evalPayloadText, evalText, isEmptyValue, truthy, same, evalCond, resolveTone and tone
//! (app/vendor/crundi-native-widgets.js, "Binding (4.3)"; redesign-6.md 4.3, redesign-8-3.md 9.2), held by
//! scripts/fixtures/native-widgets/bind.json, the cases the server, the web and Android pass.
//!
//! Paths, templates, values, conditions, tones and literals against a view's context. A missing or null value is
//! "–" for display only: in an action's payload (a literal) a {{path}} alone keeps its value's type and is null when
//! missing, {{ }} inside other words fill it with ""; in a payload's words it is "". Templates are text, never
//! markup. Only a value's own keys are read. `now` and the time zone are in the context.

use std::borrow::Cow;

use chrono::TimeZone;
use serde_json::{Map, Value};

use crate::nw_format::{format_or, stringify, to_number, to_text, DASH};

static NULL: Value = Value::Null;

/// What a view's paths read: data is { <source>: { value, error } }; a store key never saved reads its default.
pub struct Ctx<'a, Tz: TimeZone> {
    pub data: &'a Value,
    pub store: &'a Value,
    pub store_defaults: &'a Value,
    pub state: &'a Value,
    /// The row and its index inside an `each`, a list or a table.
    pub row: Option<&'a Value>,
    pub index: Option<i64>,
    /// When the view was drawn (epoch ms; never ticking), and the zone times are shown in.
    pub now: i64,
    pub zone: Tz,
}

/// One part of a path: a key, or an index (negative from the end).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Part {
    Key(String),
    Index(i64),
}

impl Part {
    fn key(&self) -> String {
        match self {
            Part::Key(k) => k.clone(),
            Part::Index(i) => i.to_string(),
        }
    }
}

fn word(c: u8) -> bool {
    c.is_ascii_alphanumeric() || c == b'_' || c == b'$' || c == b'-'
}

/// A path's parts: "a.b[0].c" is a, b, 0, c (a part of digits after the first is an index); None when it is not a
/// path (parsePath).
pub fn parse_path(p: &str) -> Option<Vec<Part>> {
    let b = p.as_bytes();
    // PATH_RE: ^[A-Za-z_$][\w$-]*(?:\.[\w$-]+|\[-?\d+\])*$
    if !b.first().is_some_and(|c| c.is_ascii_alphabetic() || *c == b'_' || *c == b'$') {
        return None;
    }
    let mut i = 1 + b[1..].iter().take_while(|c| word(**c)).count();
    while i < b.len() {
        if b[i] == b'.' {
            let n = b[i + 1..].iter().take_while(|c| word(**c)).count();
            if n == 0 {
                return None;
            }
            i += 1 + n;
        } else if b[i] == b'[' {
            let j = i + 1 + usize::from(b.get(i + 1) == Some(&b'-'));
            let n = b[j..].iter().take_while(|c| c.is_ascii_digit()).count();
            if n == 0 || b.get(j + n) != Some(&b']') {
                return None;
            }
            i = j + n + 1;
        } else {
            return None;
        }
    }
    // The parts: /([A-Za-z_$\d][\w$-]*)|\[(-?\d+)\]/g, skipping what matches neither.
    let mut out = Vec::new();
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'[' {
            let end = i + p[i..].find(']')?;
            out.push(Part::Index(p[i + 1..end].parse().unwrap_or(i64::MAX)));
            i = end + 1;
        } else if b[i].is_ascii_alphanumeric() || b[i] == b'_' || b[i] == b'$' {
            let n = 1 + b[i + 1..].iter().take_while(|c| word(**c)).count();
            let s = &p[i..i + n];
            let digits = s.bytes().all(|c| c.is_ascii_digit());
            out.push(if digits && !out.is_empty() { Part::Index(s.parse().unwrap_or(i64::MAX)) } else { Part::Key(s.into()) });
            i += n;
        } else {
            i += 1;
        }
    }
    Some(out)
}

fn own<'v>(o: &'v Value, k: &str) -> Option<&'v Value> {
    o.as_object().and_then(|m| m.get(k))
}

/// One step into a value: an own key, a list's index (negative from the end), a list's or a text's length.
fn step<'v>(base: &'v Value, key: &Part) -> Option<Cow<'v, Value>> {
    match (base, key) {
        (Value::Array(a), Part::Index(i)) => {
            let i = if *i < 0 { a.len() as i64 + i } else { *i };
            usize::try_from(i).ok().and_then(|i| a.get(i)).map(Cow::Borrowed)
        }
        (Value::Object(_), Part::Index(_)) => own(base, &key.key()).map(Cow::Borrowed),
        (Value::Array(a), Part::Key(k)) if k == "length" => Some(Cow::Owned(Value::from(a.len()))),
        (Value::String(s), Part::Key(k)) if k == "length" => Some(Cow::Owned(Value::from(s.encode_utf16().count()))),
        (Value::Object(_), Part::Key(k)) => own(base, k).map(Cow::Borrowed),
        _ => None,
    }
}

fn walk<'v>(mut base: Option<Cow<'v, Value>>, rest: &[Part]) -> Option<Cow<'v, Value>> {
    for key in rest {
        base = match base? {
            Cow::Borrowed(b) => step(b, key),
            Cow::Owned(o) => step(&o, key).map(|c| Cow::Owned(c.into_owned())),
        };
    }
    base
}

/// JavaScript's String(x) of a JSON value.
fn js_string(v: &Value) -> String {
    match v {
        Value::Null => "null".into(),
        Value::String(s) => s.clone(),
        Value::Number(n) => crate::nw_format::js_number(n.as_f64().unwrap_or(f64::NAN)),
        Value::Bool(b) => b.to_string(),
        Value::Array(a) => a.iter().map(|x| if x.is_null() { String::new() } else { js_string(x) }).collect::<Vec<_>>().join(","),
        Value::Object(_) => "[object Object]".into(),
    }
}

/// JavaScript's truthiness of a value that is there (Boolean(v)): an empty list or object is true.
fn js_bool(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|x| x != 0.0 && !x.is_nan()),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}

/// What a path reads in the context (readPath): None when it reads nothing; now, index, row.…, state.…,
/// store.<key>.… (its default when never saved), error.<source> and <source>.….
pub fn read_path<'a, Tz: TimeZone>(p: &str, ctx: &Ctx<'a, Tz>) -> Option<Cow<'a, Value>> {
    let parts = parse_path(p)?;
    let (root, rest) = parts.split_first()?;
    let root = root.key();
    let base = match root.as_str() {
        "now" => return rest.is_empty().then(|| Cow::Owned(Value::from(ctx.now))),
        "index" => return ctx.index.filter(|_| rest.is_empty()).map(|i| Cow::Owned(Value::from(i))),
        "row" => ctx.row.map(Cow::Borrowed),
        "state" => Some(Cow::Borrowed(ctx.state)),
        "store" => {
            let (k, rest) = rest.split_first()?;
            let k = k.key();
            let base = own(ctx.store, &k).or_else(|| own(ctx.store_defaults, &k)).map(Cow::Borrowed);
            return walk(base, rest);
        }
        "error" => {
            let [src] = rest else { return None };
            let e = own(ctx.data, &src.key()).and_then(|d| own(d, "error")).filter(|e| js_bool(e))?;
            return Some(Cow::Owned(Value::String(js_string(e))));
        }
        _ => own(ctx.data, &root).and_then(|d| own(d, "value")).map(Cow::Borrowed),
    };
    walk(base, rest)
}

/// One {{path|format}} at byte `i` of `s` (TEMPLATE_RE): where it ends, its path and its format.
fn tag_at(s: &str, i: usize) -> Option<(usize, &str, &str)> {
    let rest = s.get(i..)?.strip_prefix("{{")?;
    let body = rest.find(['{', '}', '|'])?;
    let path = rest[..body].trim();
    let mut after = &rest[body..];
    let mut fmt = "";
    if let Some(r) = after.strip_prefix('|') {
        let r = r.trim_start();
        let n = r.find(|c: char| !c.is_ascii_alphanumeric()).unwrap_or(r.len());
        fmt = &r[..n];
        after = r[n..].trim_start();
    }
    let after = after.strip_prefix("}}")?;
    Some((s.len() - after.len(), path, fmt))
}

/// The {{path|format}} parts a template names, in order, as `fill` reads them (what a component built from it is
/// bound to).
pub fn template_paths(s: &str) -> Vec<(&str, &str)> {
    let (mut out, mut i) = (Vec::new(), 0);
    while let Some(k) = s[i..].find("{{") {
        i += k;
        match tag_at(s, i) {
            Some((end, p, f)) => {
                out.push((p, f));
                i = end;
            }
            None => i += 1,
        }
    }
    out
}

/// A template's {{ }} filled as text, a missing value as `empty`.
fn fill<Tz: TimeZone>(s: &str, ctx: &Ctx<'_, Tz>, empty: &str) -> String {
    let (mut out, mut i, mut last) = (String::new(), 0, 0);
    while let Some(k) = s[i..].find("{{") {
        i += k;
        match tag_at(s, i) {
            Some((end, p, f)) => {
                out.push_str(&s[last..i]);
                out.push_str(&format_or(read_path(p, ctx).as_deref().unwrap_or(&NULL), f, ctx.now, &ctx.zone, empty));
                (i, last) = (end, end);
            }
            None => i += 1,
        }
    }
    out + &s[last..]
}

/// A template's {{path|format}} parts filled as text (never markup), a missing value as "–" (renderTemplate).
pub fn render_template<Tz: TimeZone>(s: &str, ctx: &Ctx<'_, Tz>) -> String {
    fill(s, ctx, DASH)
}

/// A date or a month ("2026-12", "2026-12-19", "2026-12-19T14:00:00Z") is itself, never a path (isDateLiteral).
pub fn is_date_literal(s: &str) -> bool {
    crate::nw_format::iso(s).is_some_and(|m| m.off.is_none() || m.has_time)
}

/// A "value" field (evalValue): a literal (a number, true, false, null, a date), a path, a template (text) or
/// { bind }. None when it reads nothing.
pub fn eval_value<Tz: TimeZone>(v: &Value, ctx: &Ctx<'_, Tz>) -> Option<Value> {
    match v {
        Value::Null | Value::Number(_) | Value::Bool(_) => Some(v.clone()),
        Value::String(s) if s.contains("{{") => Some(Value::String(render_template(s, ctx))),
        Value::String(s) if is_date_literal(s) => Some(v.clone()),
        Value::String(s) => read_path(s, ctx).map(Cow::into_owned),
        Value::Object(o) => match o.get("bind") {
            Some(Value::String(b)) => read_path(b, ctx).map(Cow::into_owned),
            _ => None,
        },
        Value::Array(_) => None,
    }
}

/// A "literal" (set's value, emit's payload, run's params, a write's values) with its {{ }} strings filled
/// (evalLiteral): a {{path}} alone keeps its value's type, null when missing; other words fill a missing one with "".
pub fn eval_literal<Tz: TimeZone>(v: &Value, ctx: &Ctx<'_, Tz>) -> Value {
    match v {
        Value::String(s) if s.contains("{{") => match tag_at(s, 0).filter(|t| t.0 == s.len()) {
            Some((_, p, f)) => match read_path(p, ctx) {
                None => Value::Null,
                Some(got) if got.is_null() => Value::Null,
                Some(got) if !f.is_empty() => Value::String(format_or(&got, f, ctx.now, &ctx.zone, "")),
                Some(got) => got.into_owned(),
            },
            None => Value::String(fill(s, ctx, "")),
        },
        Value::Array(a) => Value::Array(a.iter().map(|x| eval_literal(x, ctx)).collect()),
        Value::Object(o) => Value::Object(o.iter().map(|(k, x)| (k.clone(), eval_literal(x, ctx))).collect::<Map<_, _>>()),
        _ => v.clone(),
    }
}

/// The words an action sends (a prompt's text, a command's or a line's words): {{ }} filled, a missing value as ""
/// (evalPayloadText). `v` null is "".
pub fn eval_payload_text<Tz: TimeZone>(v: &Value, ctx: &Ctx<'_, Tz>) -> String {
    match v {
        Value::String(s) if s.contains("{{") => fill(s, ctx, ""),
        _ => to_text(v, ""),
    }
}

/// A "text" field as the words shown (evalText): a template, a number or true/false, or { bind, format, empty }.
pub fn eval_text<Tz: TimeZone>(v: &Value, ctx: &Ctx<'_, Tz>) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) => render_template(s, ctx),
        Value::Number(_) | Value::Bool(_) => to_text(v, DASH),
        Value::Object(o) => match o.get("bind") {
            Some(Value::String(b)) => {
                let fmt = o.get("format").and_then(Value::as_str).unwrap_or("");
                let empty = o.get("empty").map_or_else(|| DASH.to_string(), js_string);
                format_or(read_path(b, ctx).as_deref().unwrap_or(&NULL), fmt, ctx.now, &ctx.zone, &empty)
            }
            _ => String::new(),
        },
        Value::Array(_) => String::new(),
    }
}

/// Nothing there: missing, null, "", an empty list or an empty object (isEmptyValue).
pub fn is_empty_value(x: Option<&Value>) -> bool {
    match x {
        None | Some(Value::Null) => true,
        Some(Value::String(s)) => s.is_empty(),
        Some(Value::Array(a)) => a.is_empty(),
        Some(Value::Object(o)) => o.is_empty(),
        _ => false,
    }
}

/// Anything but missing, null, false, 0, "" and an empty list (truthy).
pub fn truthy(x: Option<&Value>) -> bool {
    match x {
        None => false,
        Some(Value::Array(a)) => !a.is_empty(),
        Some(v) => js_bool(v),
    }
}

/// The same value (same): numbers by value, lists and objects by their JSON; missing is only missing.
pub fn same(a: Option<&Value>, b: Option<&Value>) -> bool {
    match (a, b) {
        (None, None) => true,
        (Some(Value::Number(x)), Some(Value::Number(y))) => x.as_f64() == y.as_f64(),
        (Some(x @ (Value::Array(_) | Value::Object(_))), Some(y @ (Value::Array(_) | Value::Object(_)))) => stringify(x) == stringify(y),
        (Some(x @ (Value::Null | Value::Bool(_) | Value::String(_))), Some(y)) => x == y,
        _ => false,
    }
}

const COND_OPS: [&str; 8] = ["eq", "ne", "gt", "gte", "lt", "lte", "in", "empty"];

/// A condition (evalCond): true or false, a path (truthy), { not }, { all }, { any }, or { path, <op>: value } with
/// eq, ne, gt, gte, lt, lte (numbers, a numeric string counting), in and empty; a value with {{ }} is filled first.
pub fn eval_cond<Tz: TimeZone>(c: &Value, ctx: &Ctx<'_, Tz>) -> bool {
    let o = match c {
        Value::Bool(b) => return *b,
        Value::String(p) => return truthy(read_path(p, ctx).as_deref()),
        Value::Object(o) => o,
        _ => return false,
    };
    if let Some(n) = o.get("not") {
        return !eval_cond(n, ctx);
    }
    if let Some(all) = o.get("all") {
        return all.as_array().is_some_and(|a| a.iter().all(|x| eval_cond(x, ctx)));
    }
    if let Some(any) = o.get("any") {
        return any.as_array().is_some_and(|a| a.iter().any(|x| eval_cond(x, ctx)));
    }
    let x = o.get("path").and_then(Value::as_str).and_then(|p| read_path(p, ctx));
    let x = x.as_deref();
    let Some((op, raw)) = COND_OPS.iter().find_map(|k| o.get(*k).map(|v| (*k, v))) else { return truthy(x) };
    let filled;
    let v = match raw {
        Value::String(s) if s.contains("{{") => {
            filled = Value::String(render_template(s, ctx));
            &filled
        }
        _ => raw,
    };
    let (nx, nv) = (x.and_then(to_number), to_number(v));
    let cmp = |f: fn(f64, f64) -> bool| matches!((nx, nv), (Some(a), Some(b)) if f(a, b));
    match op {
        "eq" => same(x, Some(v)),
        "ne" => !same(x, Some(v)),
        "gt" => cmp(|a, b| a > b),
        "gte" => cmp(|a, b| a >= b),
        "lt" => cmp(|a, b| a < b),
        "lte" => cmp(|a, b| a <= b),
        "in" => v.as_array().is_some_and(|a| a.iter().any(|y| same(x, Some(y)))),
        _ => is_empty_value(x) == js_bool(v),
    }
}

/// A tone field's name (resolveTone): a name as written, or { path, map, else } with the map's keys compared with
/// the value as text; `fallback` when nothing matches.
pub fn resolve_tone<Tz: TimeZone>(t: &Value, ctx: &Ctx<'_, Tz>, fallback: &str) -> String {
    let o = match t {
        Value::String(s) => return s.clone(),
        Value::Object(o) => o,
        _ => return fallback.into(),
    };
    let Some(Value::String(p)) = o.get("path") else { return fallback.into() };
    let key = match read_path(p, ctx).as_deref() {
        None | Some(Value::Null) => String::new(),
        Some(x @ (Value::Array(_) | Value::Object(_))) => stringify(x),
        Some(x) => to_text(x, DASH),
    };
    if let Some(m) = o.get("map").and_then(Value::as_object).and_then(|m| m.get(&key)) {
        return js_string(m);
    }
    o.get("else").and_then(Value::as_str).unwrap_or(fallback).into()
}

/// The tones a component is drawn in (TONES); anything else is Default.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tone {
    Ok,
    Warn,
    Bad,
    Info,
    Muted,
    Meta,
    Default,
}

/// A tone's name as a tone, Default for any other (tone).
pub fn tone(t: &str) -> Tone {
    match t {
        "ok" => Tone::Ok,
        "warn" => Tone::Warn,
        "bad" => Tone::Bad,
        "info" => Tone::Info,
        "muted" => Tone::Muted,
        "meta" => Tone::Meta,
        _ => Tone::Default,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::json;

    #[test]
    fn nw_bind_fixture() {
        let f = json("native-widgets/bind.json");
        assert_eq!(f["zone"], "UTC");
        let c = &f["context"];
        let ctx = Ctx {
            data: &c["data"],
            store: &c["store"],
            store_defaults: &c["storeDefaults"],
            state: &c["state"],
            row: Some(&c["row"]),
            index: c["index"].as_i64(),
            now: chrono::DateTime::parse_from_rfc3339(f["now"].as_str().unwrap()).unwrap().timestamp_millis(),
            zone: chrono::Utc,
        };
        let (mut wrong, mut n) = (Vec::new(), 0);
        let mut check = |what: &str, case: &Value, ok: bool, got: String| {
            n += 1;
            if !ok {
                wrong.push(format!("{what} {case}: got {got}"));
            }
        };
        let cases = |k: &str| f[k].as_array().unwrap().clone();
        for c in cases("paths") {
            let got = read_path(c["path"].as_str().unwrap(), &ctx);
            let ok = if c["missing"] == true { got.as_deref().is_none_or(Value::is_null) } else { same(Some(&c["expect"]), got.as_deref()) };
            check("path", &c, ok, format!("{got:?}"));
        }
        for c in cases("templates") {
            let got = render_template(c["template"].as_str().unwrap(), &ctx);
            check("template", &c, got == c["expect"], got);
        }
        for c in cases("values") {
            if c["asText"] == true {
                let got = eval_text(&c["value"], &ctx);
                check("value as text", &c, got == c["expect"], got);
            } else {
                let got = eval_value(&c["value"], &ctx);
                check("value", &c, same(Some(&c["expect"]), got.as_ref()), format!("{got:?}"));
            }
        }
        for c in cases("conds") {
            let got = eval_cond(&c["cond"], &ctx);
            check("cond", &c, c["expect"] == got, got.to_string());
        }
        for c in cases("tones") {
            let got = resolve_tone(&c["tone"], &ctx, "default");
            check("tone", &c, got == c["expect"], got);
        }
        for c in cases("literals") {
            let got = eval_literal(&c["literal"], &ctx);
            check("literal", &c, same(Some(&c["expect"]), Some(&got)), got.to_string());
        }
        for c in cases("payloadTexts") {
            let got = eval_payload_text(&c["text"], &ctx);
            check("payload text", &c, got == c["expect"], got);
        }
        let total: usize = ["paths", "templates", "values", "conds", "tones", "literals", "payloadTexts"].iter().map(|k| f[*k].as_array().unwrap().len()).sum();
        assert!(wrong.is_empty(), "{} of {n} cases wrong:\n{}", wrong.len(), wrong.join("\n"));
        assert_eq!(n, total);
    }

    #[test]
    fn nw_paths_and_tones() {
        assert_eq!(parse_path("a.b[0].c.1"), Some(vec![Part::Key("a".into()), Part::Key("b".into()), Part::Index(0), Part::Key("c".into()), Part::Index(1)]));
        assert_eq!(parse_path("a..b"), None);
        assert_eq!(parse_path("1a"), None);
        assert!(is_date_literal("2026-12-19T14:00:00Z") && !is_date_literal("2026-12-19Z") && !is_date_literal("2026"));
        assert_eq!((tone("warn"), tone("purple")), (Tone::Warn, Tone::Default));
    }
}
