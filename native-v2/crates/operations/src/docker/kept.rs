//! What this PC remembers of the tab (redesign-8-4b.md 3.5): which stacks are
//! folded, and each view's filter.

use serde::{Deserialize, Serialize};
use std::{collections::HashMap, path::PathBuf};

#[derive(Clone, Default, PartialEq, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Kept {
    /// A stack's name, and whether it is open.
    pub folds: HashMap<String, bool>,
    /// A view's name, and its words.
    pub filter: HashMap<String, String>,
}

fn path() -> PathBuf { crundi_core::store::config_dir().join("docker.json") }

pub fn load() -> Kept { std::fs::read_to_string(path()).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default() }

/// (On a thread of its own: `store::keep` calls it.)
pub fn save(k: &Kept) { if let Ok(s) = serde_json::to_string(k) { let _ = std::fs::write(path(), s); } }

#[cfg(test)]
mod tests {
    use super::*;

    #[::core::prelude::v1::test]
    fn what_is_written_is_read() {
        let k = Kept { folds: [("atlas".to_string(), false)].into(), filter: [("images".to_string(), "nginx".to_string())].into() };
        assert_eq!(serde_json::from_str::<Kept>(&serde_json::to_string(&k).unwrap()).unwrap(), k);
        assert_eq!(serde_json::from_str::<Kept>("{}").unwrap(), Kept::default());
    }
}
