//! The texts of files not saved, kept on this PC over a restart
//! (docs/build/redesign-8-4a.md 3.3; the web's `crundi_files_unsaved`): one
//! file in the client's own folder, readable by the user only, a list per
//! server and person, so nobody else who signs in here is shown it. A text
//! leaves it when it is saved or discarded. No GPUI here.

use serde_json::{json, Map, Value};
use std::{collections::BTreeMap, io, path::{Path, PathBuf}, sync::Mutex};

/// One file's text, and the one on disk it was typed over.
#[derive(Clone, Debug, PartialEq)]
pub struct Kept { pub project: String, pub path: String, pub source: bool, pub disk: String, pub rev: String, pub text: String }

impl Kept {
    fn to_json(&self) -> Value { json!({ "project": self.project, "path": self.path, "asSource": self.source, "disk": self.disk, "rev": self.rev, "text": self.text }) }
    fn of(v: &Value) -> Option<Kept> {
        let s = |k: &str| v.get(k).and_then(|x| x.as_str()).map(String::from);
        Some(Kept { project: s("project")?, path: s("path")?, source: v.get("asSource").and_then(|b| b.as_bool()).unwrap_or(false), disk: s("disk")?, rev: s("rev").unwrap_or_default(), text: s("text")? })
    }
}

pub fn file() -> PathBuf { crundi_core::store::config_dir().join("files-unsaved.json") }

/// Whose they are: the server's address and who signed in.
pub fn owner(base: &str, user: &str) -> String { format!("{base} {user}") }

fn all(at: &Path) -> Map<String, Value> {
    std::fs::read_to_string(at).ok().and_then(|s| serde_json::from_str::<Value>(&s).ok()).and_then(|v| v.as_object().cloned()).unwrap_or_default()
}

pub fn load(at: &Path, who: &str) -> Vec<Kept> {
    all(at).get(who).and_then(|l| l.as_array()).map(|l| l.iter().filter_map(Kept::of).collect()).unwrap_or_default()
}

/// The turn of each file's last write: one that was slower to start never puts older texts over newer ones.
static LAST: Mutex<BTreeMap<PathBuf, u64>> = Mutex::new(BTreeMap::new());

/// `who`'s texts, all of them, in place of what was kept (the others' stay). `turn` grows with every call.
pub fn save(at: &Path, who: &str, list: &[Kept], turn: u64) -> io::Result<()> {
    let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
    if last.get(at).is_some_and(|t| turn <= *t) { return Ok(()); }
    let mut m = all(at);
    if list.is_empty() { m.remove(who); } else { m.insert(who.into(), json!(list.iter().map(Kept::to_json).collect::<Vec<_>>())); }
    if m.is_empty() {
        match std::fs::remove_file(at) { Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e), _ => {} }
    } else {
        write(at, &Value::Object(m).to_string())?;
    }
    last.insert(at.into(), turn);
    Ok(())
}

/// Whole or not at all, and the user's alone from the start.
fn write(at: &Path, text: &str) -> io::Result<()> {
    use std::io::Write;
    if let Some(d) = at.parent() { std::fs::create_dir_all(d)?; }
    let tmp = at.with_extension("tmp");
    let _ = std::fs::remove_file(&tmp);
    let mut o = std::fs::OpenOptions::new();
    o.write(true).create_new(true);
    #[cfg(unix)]
    { use std::os::unix::fs::OpenOptionsExt; o.mode(0o600); }
    let mut f = o.open(&tmp)?;
    f.write_all(text.as_bytes())?;
    f.sync_all()?;
    drop(f);
    std::fs::rename(&tmp, at)
}

/// What the project says once they are open again.
pub fn said(names: &[String]) -> String {
    let who = if names.len() == 1 { format!("{} is", names[0]) } else { format!("{} files are", names.len()) };
    format!("{who} open again in Files, with what you had not saved")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kept_over_a_restart_and_apart() {
        let dir = std::env::temp_dir().join(format!("crundi-kept-{}", std::process::id()));
        let at = dir.join("files-unsaved.json");
        let k = |p: &str, t: &str| Kept { project: "a".into(), path: p.into(), source: false, disk: "one\r\n".into(), rev: "r".into(), text: t.into() };
        let (me, other) = (owner("https://x", "me"), owner("https://x", "other"));
        assert!(load(&at, &me).is_empty());
        let t = 5;
        save(&at, &me, &[k("/p/a.md", "mine é"), k("C:\\p\\b.md", "b")], t).unwrap();
        save(&at, &other, &[k("/p/a.md", "theirs")], t + 1).unwrap();
        assert_eq!(load(&at, &me), [k("/p/a.md", "mine é"), k("C:\\p\\b.md", "b")]);
        assert_eq!(load(&at, &other).len(), 1);
        #[cfg(unix)]
        { use std::os::unix::fs::PermissionsExt; assert_eq!(std::fs::metadata(&at).unwrap().permissions().mode() & 0o777, 0o600); }
        // An older write that comes late changes nothing.
        save(&at, &me, &[], t).unwrap();
        assert_eq!(load(&at, &me).len(), 2);
        save(&at, &me, &[], t + 2).unwrap();
        assert!(load(&at, &me).is_empty() && load(&at, &other).len() == 1);
        save(&at, &other, &[], t + 3).unwrap();
        assert!(!at.exists(), "nothing kept, no file");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn words() {
        assert_eq!(said(&["a.md".into()]), "a.md is open again in Files, with what you had not saved");
        assert_eq!(said(&["a".into(), "b".into()]), "2 files are open again in Files, with what you had not saved");
    }
}
