//! The pure rules of Cru's page (the web's showVoiceServer and its helpers,
//! turned into plain values): unit-tested below. The other pages have theirs
//! in their own files.

use serde_json::Value;

fn st(v: &Value, k: &str) -> String {
    match v.get(k) {
        Some(Value::String(x)) => x.clone(),
        Some(Value::Null) | None => String::new(),
        Some(o) => o.to_string(),
    }
}
fn b(v: &Value, k: &str) -> bool {
    match v.get(k) {
        Some(Value::Bool(x)) => *x,
        Some(Value::String(x)) => !x.is_empty(),
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0) != 0.0,
        Some(Value::Null) | None => false,
        Some(_) => true,
    }
}
fn num(v: &Value, k: &str) -> Option<f64> {
    v.get(k).and_then(|x| x.as_f64().or_else(|| x.as_str().and_then(|s| s.parse().ok())))
}

// ─── Cru (showVoiceServer) ───

/// The list with the current value added when missing, sorted.
pub fn choices(list: &[f64], cur: f64) -> Vec<f64> {
    let mut l = list.to_vec();
    if !l.iter().any(|x| (x - cur).abs() < 1e-9) { l.push(cur); }
    l.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    l
}

pub fn index_of(list: &[f64], cur: f64) -> i32 {
    list.iter().position(|x| (x - cur).abs() < 1e-9).map(|i| i as i32).unwrap_or(-1)
}

/// A number as JavaScript prints it (1.5, 2, 0.85).
pub fn js_num(n: f64) -> String {
    if n.fract() == 0.0 { format!("{}", n as i64) } else { let s = format!("{n}"); s }
}

pub fn rate_label(r: f64) -> String {
    if (r - 1.0).abs() < 0.001 { "Normal".into() } else { format!("{}x", js_num((r * 100.0).round() / 100.0)) }
}

pub fn sec_label(n: i64) -> String {
    if n < 60 { format!("{n} seconds") }
    else if n % 60 != 0 { format!("{} min {} s", n / 60, n % 60) }
    else { format!("{}{}", n / 60, if n == 60 { " minute" } else { " minutes" }) }
}

pub fn effort_label(e: &str) -> String {
    match e { "low" => "Low (quickest)", "medium" => "Medium", "high" => "High", "xhigh" => "Extra high", "max" => "Max (most thorough)", _ => e }.to_string()
}

/// The thinking effort's hint for the chosen model.
pub fn effort_hint(model: &Value) -> String {
    let label = st(model, "label");
    let label = if label.is_empty() { "This model".to_string() } else { label };
    let def = st(model, "apiDefaultEffort");
    format!("How hard Cru thinks before it answers: lower is faster and cheaper, higher is more thorough. {label} takes every level{}. You can also ask Cru to change it. It applies from the next answer.",
        if def.is_empty() { String::new() } else { format!(" (its own default is {def}; Cru runs at low unless you choose)") })
}

/// The Spending line.
pub fn spend_line(s: &Value) -> String {
    let sp = s.get("spend").cloned().unwrap_or(Value::Null);
    let money = |k: &str| format!("{:.2}", num(&sp, k).unwrap_or(0.0));
    format!("Claude API: ${} of ${}, {} requests, restarts {}{}. Deepgram: ${} of ${}, restarts {}{}.",
        money("claudeUsd"), js_num(num(s, "monthlyLimitUsd").unwrap_or(0.0)), num(&sp, "turns").unwrap_or(0.0) as i64,
        st(s, "nextReset"), if b(s, "limitReached") { " (limit reached)" } else { "" },
        money("deepgramUsd"), js_num(num(s, "deepgramLimitUsd").unwrap_or(0.0)), st(s, "deepgramNextReset"),
        if b(s, "deepgramLimitReached") { " (limit reached)" } else { "" })
}

pub fn admin_hint(s: &Value) -> String {
    format!("Cru can run any command on this server as the Crundi user, with no confirmation, including on its own (the heartbeat, its tickers and triggers) to look after the server while you are away, every command logged. A spoken request is obeyed only in your voice. On its own it never restarts Crundi.{}",
        if s.get("adminCapable") == Some(&Value::Bool(false)) { " It needs Sonnet or above: choose another model first." } else { "" })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[::core::prelude::v1::test]
    fn cru_choices_and_labels() {
        let c = choices(&[5.0, 10.0, 30.0], 20.0);
        assert_eq!(c, vec![5.0, 10.0, 20.0, 30.0]);
        assert_eq!(index_of(&c, 20.0), 2);
        assert_eq!(rate_label(1.0), "Normal");
        assert_eq!(rate_label(1.15), "1.15x");
        assert_eq!(js_num(1.5), "1.5");
        assert_eq!(js_num(2.0), "2");
        assert_eq!(sec_label(45), "45 seconds");
        assert_eq!(sec_label(60), "1 minute");
        assert_eq!(sec_label(90), "1 min 30 s");
        assert_eq!(sec_label(300), "5 minutes");
        let s = json!({ "spend": { "claudeUsd": 1.234, "turns": 3 }, "monthlyLimitUsd": 50, "nextReset": "2026-12-01", "deepgramLimitUsd": 200, "deepgramNextReset": "2026-12-01" });
        assert_eq!(spend_line(&s), "Claude API: $1.23 of $50, 3 requests, restarts 2026-12-01. Deepgram: $0.00 of $200, restarts 2026-12-01.");
        assert!(admin_hint(&json!({ "adminCapable": false })).ends_with("choose another model first."));
    }
}
