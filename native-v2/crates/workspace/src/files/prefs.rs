//! What Files remembers on this PC, under the web's own names: `crundi_files_view` ("tree" or "list").

use gpui::App;
use serde_json::{json, Value};
use std::path::PathBuf;

const VIEW: &str = "crundi_files_view";

fn path() -> PathBuf { crundi_core::store::config_dir().join("files.json") }
fn all() -> Value { std::fs::read_to_string(path()).ok().and_then(|s| serde_json::from_str(&s).ok()).filter(Value::is_object).unwrap_or(json!({})) }

pub fn view() -> String { all().get(VIEW).and_then(|v| v.as_str()).unwrap_or("tree").to_string() }

/// Off the screen's thread: it is one small file.
pub fn set_view(v: &str, cx: &mut App) {
    let v = v.to_string();
    crundi_shell::run(cx, move || { let mut a = all(); a[VIEW] = json!(v); std::fs::write(path(), a.to_string()) }, |r, _| if let Err(e) = r { log::warn!("files: the view was not kept: {e}") });
}
