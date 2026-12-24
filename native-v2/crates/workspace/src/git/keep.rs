//! What Git remembers on this device (the web's localStorage): how a diff is
//! shown, and the commit message typed for each repository, until it is
//! committed. A file of its own beside session.json, written when something
//! in it changed, off the UI thread.

use super::diff::rows::Layout;
use gpui::*;
use serde_json::{json, Map, Value};

const FILE: &str = "git.json";
/// Messages kept: the oldest go first.
const MOST: usize = 60;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Keep {
    /// None: by the width.
    pub layout: Option<Layout>,
    pub whole: bool,
    /// How wide the changes are: of one repository, and of several.
    lists: [Option<f32>; 2],
    /// By "project:repository", the one written last at the end.
    messages: Vec<(String, String)>,
    /// What was folded or opened in the changes, by "project:what".
    folds: Vec<(String, bool)>,
}
struct Held(Entity<Keep>);
impl Global for Held {}

impl Keep {
    fn read(v: &Value) -> Keep {
        Keep {
            layout: match v["layout"].as_str() { Some("split") => Some(Layout::Split), Some("unified") => Some(Layout::Unified), _ => None },
            whole: v["whole"].as_bool().unwrap_or(false),
            lists: [v["list"].as_f64().map(|x| x as f32), v["lists"].as_f64().map(|x| x as f32)],
            messages: v["messages"].as_array().into_iter().flatten().filter_map(|m| Some((m[0].as_str()?.to_string(), m[1].as_str()?.to_string()))).collect(),
            folds: v["folds"].as_array().into_iter().flatten().filter_map(|m| Some((m[0].as_str()?.to_string(), m[1].as_bool()?))).collect(),
        }
    }
    fn write(&self) -> Value {
        let mut m = Map::new();
        if let Some(l) = self.layout { m.insert("layout".into(), json!(if l == Layout::Split { "split" } else { "unified" })); }
        m.insert("whole".into(), json!(self.whole));
        for (k, x) in ["list", "lists"].into_iter().zip(self.lists) { if let Some(x) = x { m.insert(k.into(), json!(x)); } }
        m.insert("messages".into(), json!(self.messages.iter().map(|(k, t)| json!([k, t])).collect::<Vec<_>>()));
        m.insert("folds".into(), json!(self.folds.iter().map(|(k, on)| json!([k, on])).collect::<Vec<_>>()));
        Value::Object(m)
    }
    pub fn list(&self, several: bool) -> Option<Pixels> { self.lists[several as usize].map(px) }
    fn put(&mut self, key: &str, text: &str) -> bool {
        let at = self.messages.iter().position(|(k, _)| k == key);
        if at.map_or(text.is_empty(), |i| self.messages[i].1 == text) { return false; }
        if let Some(i) = at { self.messages.remove(i); }
        if !text.is_empty() { self.messages.push((key.into(), text.into())); }
        if self.messages.len() > MOST { self.messages.remove(0); }
        true
    }
}

/// Observe it to hear another layout.
pub fn entity(cx: &mut App) -> Entity<Keep> {
    if let Some(h) = cx.try_global::<Held>() { return h.0.clone(); }
    let k = if cfg!(test) { Keep::default() } else { std::fs::read(crundi_core::store::config_dir().join(FILE)).ok().and_then(|b| serde_json::from_slice(&b).ok()).map(|v| Keep::read(&v)).unwrap_or_default() };
    let e = cx.new(|_| k);
    cx.set_global(Held(e.clone()));
    e
}
fn save(k: &Keep, cx: &App) {
    if cfg!(test) { return; }
    let text = k.write().to_string();
    // (One after the other, the last one last.)
    static ORDER: std::sync::Mutex<u64> = std::sync::Mutex::new(0);
    static LAST: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let n = LAST.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
    cx.background_executor().spawn(async move {
        let mut done = ORDER.lock().unwrap_or_else(|e| e.into_inner());
        if *done > n { return; }
        *done = n;
        let dir = crundi_core::store::config_dir();
        let (to, new) = (dir.join(FILE), dir.join("git.json.new"));
        let _ = std::fs::create_dir_all(&dir);
        if std::fs::write(&new, text).is_ok() { let _ = std::fs::rename(new, to); }
    }).detach();
}

pub fn set_layout(l: Layout, cx: &mut App) { entity(cx).update(cx, |k, cx| if k.layout != Some(l) { k.layout = Some(l); save(k, cx); cx.notify(); }); }
pub fn set_whole(on: bool, cx: &mut App) { entity(cx).update(cx, |k, cx| if k.whole != on { k.whole = on; save(k, cx); cx.notify(); }); }

pub fn set_list(several: bool, x: Pixels, cx: &mut App) { entity(cx).update(cx, |k, cx| if k.lists[several as usize] != Some(f32::from(x)) { k.lists[several as usize] = Some(f32::from(x)); save(k, cx); }); }

fn key(project: &str, repo: &str) -> String { format!("{project}:{repo}") }
/// The message typed for this repository.
pub fn message(project: &str, repo: &str, cx: &mut App) -> String {
    let k = key(project, repo);
    entity(cx).read(cx).messages.iter().find(|m| m.0 == k).map(|m| m.1.clone()).unwrap_or_default()
}
pub fn set_message(project: &str, repo: &str, text: &str, cx: &mut App) {
    let k = key(project, repo);
    entity(cx).update(cx, |e, cx| if e.put(&k, text) { save(e, cx); });
}

/// Whether this part of the changes was left open; None: as it is by itself.
pub fn fold(project: &str, what: &str, cx: &mut App) -> Option<bool> { let k = key(project, what); entity(cx).read(cx).folds.iter().find(|f| f.0 == k).map(|f| f.1) }
pub fn set_fold(project: &str, what: &str, open: bool, cx: &mut App) {
    let k = key(project, what);
    entity(cx).update(cx, |e, cx| {
        e.folds.retain(|f| f.0 != k);
        e.folds.push((k, open));
        if e.folds.len() > MOST { e.folds.remove(0); }
        save(e, cx);
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn messages_are_kept_by_repository() {
        let mut k = Keep::default();
        assert!(k.put("a:", "one") && k.put("a:sub", "two") && !k.put("a:", "one") && !k.put("b:", ""));
        assert!(k.put("a:", "three"));
        assert_eq!(Keep::read(&k.write()), k);
        assert!(k.put("a:sub", ""));
        assert_eq!(k.messages, [("a:".to_string(), "three".to_string())]);
        for i in 0..100 { k.put(&format!("p{i}:"), "x"); }
        assert_eq!((k.messages.len(), k.messages[0].0.as_str()), (MOST, "p40:"));
        k.layout = Some(Layout::Split);
        assert_eq!(Keep::read(&k.write()).layout, Some(Layout::Split));
    }
}
