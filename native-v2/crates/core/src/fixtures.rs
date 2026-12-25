//! The shared fixtures of scripts/fixtures/ (the ones the web's scripts/test-*.mjs and Android pass), read for
//! core's tests with their line endings normalised, so a Windows checkout (CRLF) passes as Linux does.

use chrono::Offset;
use std::path::PathBuf;

/// The repository's scripts/fixtures folder.
pub fn dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../scripts/fixtures")
}

/// One fixture's text, "\r\n" made "\n". `name` is relative to scripts/fixtures ("usage-pace.json", "git/x.json").
pub fn text(name: &str) -> String {
    let p = dir().join(name);
    std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("fixture {}: {e}", p.display())).replace("\r\n", "\n")
}

/// One fixture parsed as JSON.
pub fn json(name: &str) -> serde_json::Value {
    serde_json::from_str(&text(name)).unwrap_or_else(|e| panic!("fixture {name}: {e}"))
}

/// Numbers compared as the fixtures' notes say: to 4 decimals.
pub fn near(a: f64, b: f64) -> bool {
    (a - b).abs() < 1e-4
}

/// A fixture's local time, "YYYY-MM-DD HH:MM" or "… HH:MM:SS", in `tz`, as ms since 1970 (the fixtures' local
/// times hold in every zone the test runs in).
pub fn local<Tz: chrono::TimeZone>(tz: &Tz, s: &str) -> i64 {
    let fmt = if s.len() > 16 { "%Y-%m-%d %H:%M:%S" } else { "%Y-%m-%d %H:%M" };
    let n = chrono::NaiveDateTime::parse_from_str(s, fmt).unwrap_or_else(|e| panic!("local time {s}: {e}"));
    tz.from_local_datetime(&n).earliest().unwrap().timestamp_millis()
}

/// The zones every local-time fixture is run in: this machine's, UTC, and two far apart.
pub fn zones() -> Vec<chrono::FixedOffset> {
    let here = chrono::Local::now().offset().fix();
    [here.local_minus_utc(), 0, 5 * 3600, -8 * 3600 - 30 * 60].iter().map(|s| chrono::FixedOffset::east_opt(*s).unwrap()).collect()
}

/// One of Android's API fixtures (android/app/src/test/resources/api/<name>, made by android/tools/gen-factory-data.mjs
/// and its kin; nobody edits them), "\r\n" made "\n", parsed as JSON. `name` without the folder ("factory-canvas.json").
pub fn android(name: &str) -> serde_json::Value {
    let p = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../android/app/src/test/resources/api").join(name);
    let t = std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("fixture {}: {e}", p.display())).replace("\r\n", "\n");
    serde_json::from_str(&t).unwrap_or_else(|e| panic!("fixture {name}: {e}"))
}
