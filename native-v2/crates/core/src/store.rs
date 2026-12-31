//! What the client remembers between runs: the server, the login's refresh
//! token and who signed in. The access token is never written down (it lasts
//! 15 minutes; a refresh gets a new one at start). Kept in the user's config
//! folder, readable by the user only.
//!
//!   Linux     $XDG_CONFIG_HOME/crundi-native (~/.config/crundi-native)
//!   Windows   %APPDATA%\Crundi Native
//!   macOS     ~/Library/Application Support/Crundi Native
//!   CRUNDI_CONFIG_DIR overrides all three (tests).

use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Serialize, Deserialize, Default, Clone, Debug)]
pub struct Saved {
    pub server: String,
    #[serde(default)]
    pub refresh_token: String,
    #[serde(default)]
    pub username: String,
    /// Who that login is: "owner" or "collab:<name>" ("" from an older
    /// client: the server is asked at start).
    #[serde(default)]
    pub who: String,
    /// The project and chat open when the client was closed.
    #[serde(default)]
    pub project: String,
    #[serde(default)]
    pub chat: String,
    /// The workbench layout of each project (src/mosaic.rs), as the web UI keeps
    /// it in localStorage.crundi_wb_mosaic.
    #[serde(default)]
    pub layouts: std::collections::HashMap<String, serde_json::Value>,
    /// Each chat's text size in px (the header's A- / A+), as the web UI's
    /// localStorage.crundi_term_font; and the size new chats start at
    /// (crundi_font_default.chat): every change becomes the new default.
    #[serde(default)]
    pub font: std::collections::HashMap<String, i32>,
    #[serde(default)]
    pub font_default_chat: Option<i32>,
    /// Which key sends in every chat: "newline" for Ctrl+Enter (Enter makes a
    /// newline), otherwise Enter (the web's localStorage.crundi_chat_enter).
    #[serde(default)]
    pub chat_enter: String,
    /// The terminal's newline key, on this device: "ctrl" (Ctrl+Enter makes
    /// a newline) or "" / "shift" (Shift+Enter, the default). Operations'
    /// Settings writes it, Workspace's terminals read it when Enter comes
    /// with a modifier (F147; the web's localStorage newline key).
    #[serde(default)]
    pub term_newline: String,
    /// The chats' drafts, per server (src/drafts.rs): {"<server>":
    /// {"chat:<id>": {v, t}, "project:<alias>": {v, t}}}.
    #[serde(default)]
    pub drafts: std::collections::HashMap<String, serde_json::Value>,
    /// The jump list's last five places, newest first (jump.rs ids: "p:…",
    /// "c:…", "k:…", "j:…", "t:…"; the web's localStorage.crundi_jump_recent).
    #[serde(default)]
    pub jump_recent: Vec<String>,
    /// Where the person was in each project's workbench (the web's
    /// crundi_wb_place; redesign-8-2.md 7.3): a switch, or a new start, comes
    /// back to it.
    #[serde(default)]
    pub wb_place: std::collections::HashMap<String, WbPlace>,
    /// When `project` is a worktree's alias: its project (aliases are never taken apart).
    #[serde(default)]
    pub project_home: String,
    /// The projects whose worktrees are open under them in the rail, on this device (next-4.md E).
    #[serde(default)]
    pub wt_open: Vec<String>,
}

/// One project's place in the workbench: the panel in focus, how far the
/// grid was scrolled, and a panel over the whole workbench ("" for none).
#[derive(Clone, Debug, Default, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct WbPlace {
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub focus: String,
    #[serde(default)]
    pub left: f32,
    #[serde(default)]
    pub top: f32,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub full: String,
}

pub fn config_dir() -> PathBuf {
    if let Some(d) = std::env::var_os("CRUNDI_CONFIG_DIR") {
        return d.into();
    }
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
    if cfg!(target_os = "windows") {
        std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or(home).join("Crundi Native")
    } else if cfg!(target_os = "macos") {
        home.join("Library").join("Application Support").join("Crundi Native")
    } else {
        std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).unwrap_or_else(|| home.join(".config")).join("crundi-native")
    }
}

fn file() -> PathBuf {
    config_dir().join("session.json")
}

pub fn load() -> Saved {
    std::fs::read_to_string(file()).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

pub fn save(s: &Saved) {
    let dir = config_dir();
    let _ = std::fs::create_dir_all(&dir);
    let path = file();
    let tmp = path.with_extension("tmp");
    let Ok(text) = serde_json::to_string_pretty(s) else { return };
    if std::fs::write(&tmp, text).is_err() { return; }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600));
    }
    let _ = std::fs::rename(&tmp, &path);
}

/// Change what is saved: load, edit, save.
pub fn update(f: impl FnOnce(&mut Saved)) {
    let mut s = load();
    f(&mut s);
    save(&s);
}
