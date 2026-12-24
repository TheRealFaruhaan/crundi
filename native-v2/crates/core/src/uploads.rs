//! The composer's uploads as data (redesign-8-2.md 9.4; the web's
//! claude-chat.js `uploadRow`, `uploadProgress`, `uploadGone`, `uploadFile`):
//! one row per file, keyed by its own id; "N%" and then "saving" (100% while
//! the server still stores it would read as finished); a failure takes the
//! row away and puts `upload_error::line` in the chat's alert line, whose
//! Retry keeps that file's bytes only while the line shows. The words of a
//! failure are `upload_error`'s (held by upload-error.json).

/// One upload in progress.
#[derive(Debug, Clone, PartialEq)]
pub struct Up {
    pub id: String,
    pub name: String,
    /// Whole percent drawn last (-1 before the first).
    pub at: i32,
    /// Finished: kept a moment (`LINGER_MS`) so a fast upload does not only flicker.
    pub done: bool,
}

impl Up {
    /// "37%", or "saving" once all is sent.
    pub fn label(&self) -> String { if self.at >= 100 { "saving".into() } else { format!("{}%", self.at.max(0)) } }
    pub fn frac(&self) -> f32 { (self.at.max(0) as f32 / 100.0).min(1.0) }
}

/// How long a finished row stays.
pub const LINGER_MS: u64 = 400;

/// The rows, oldest first, and a file's bytes kept for Retry.
#[derive(Debug, Default)]
pub struct Uploads<B> {
    pub rows: Vec<Up>,
    seq: u64,
    /// (id, name, bytes) of the failed file the alert line offers to retry.
    held: Option<(String, String, B)>,
}

impl<B> Uploads<B> {
    pub fn new() -> Self { Uploads { rows: vec![], seq: 0, held: None } }

    /// A new row for `name`; its id.
    pub fn start(&mut self, name: &str) -> String {
        self.seq += 1;
        let id = format!("u{}", self.seq);
        self.rows.push(Up { id: id.clone(), name: name.to_string(), at: -1, done: false });
        self.progress(&id, 0.0);
        id
    }

    /// The share sent (0..1): true when what is drawn changed (whole percents only).
    pub fn progress(&mut self, id: &str, p: f64) -> bool {
        let Some(u) = self.rows.iter_mut().find(|u| u.id == id) else { return false };
        let at = (p.clamp(0.0, 1.0) * 100.0).round() as i32;
        if at == u.at { return false; }
        u.at = at;
        true
    }

    /// Finished well: the row stays `LINGER_MS`, then `gone`.
    pub fn finished(&mut self, id: &str) { if let Some(u) = self.rows.iter_mut().find(|u| u.id == id) { u.done = true; } }

    /// The row goes (true when there was one).
    pub fn gone(&mut self, id: &str) -> bool {
        let n = self.rows.len();
        self.rows.retain(|u| u.id != id);
        n != self.rows.len()
    }

    /// Failed: the row goes at once (both on screen would read as still
    /// saving) and the bytes are held for the alert line's Retry, in place
    /// of any held before (one line, one Retry).
    pub fn failed(&mut self, id: &str, bytes: B) {
        let name = self.rows.iter().find(|u| u.id == id).map(|u| u.name.clone()).unwrap_or_default();
        self.gone(id);
        self.held = Some((id.to_string(), name, bytes));
    }

    /// A file failed before it had a row (no project): held all the same.
    pub fn failed_early(&mut self, name: &str, bytes: B) -> String {
        self.seq += 1;
        let id = format!("u{}", self.seq);
        self.held = Some((id.clone(), name.to_string(), bytes));
        id
    }

    /// The alert line now shows Retry for `retry_id` (None: no upload's
    /// Retry, or no line): the bytes of any other file are let go.
    pub fn line_shows(&mut self, retry_id: Option<&str>) {
        if self.held.as_ref().is_some_and(|(id, _, _)| Some(id.as_str()) != retry_id) { self.held = None; }
    }

    /// Retry pressed: the file's name and bytes, taken (a new upload follows).
    pub fn take(&mut self, id: &str) -> Option<(String, B)> {
        if self.held.as_ref().is_some_and(|(h, _, _)| h == id) { self.held.take().map(|(_, n, b)| (n, b)) } else { None }
    }

    /// Whether bytes are held (the driver's state).
    pub fn holding(&self) -> Option<&str> { self.held.as_ref().map(|(id, _, _)| id.as_str()) }

    /// How many are still sending (the attach button stays usable: the web's does).
    pub fn active(&self) -> usize { self.rows.iter().filter(|u| !u.done).count() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_rows_by_their_own_ids() {
        let mut u: Uploads<Vec<u8>> = Uploads::new();
        let a = u.start("a.png");
        let b = u.start("b.txt");
        assert_ne!(a, b);
        assert_eq!(u.rows.iter().map(|r| r.label()).collect::<Vec<_>>(), ["0%", "0%"]);
        assert!(u.progress(&b, 0.371));
        assert!(!u.progress(&b, 0.372), "the same whole percent draws nothing");
        assert_eq!(u.rows[1].label(), "37%");
        assert!(u.progress(&a, 1.0));
        assert_eq!(u.rows[0].label(), "saving");
        u.finished(&a);
        assert_eq!(u.active(), 1);
        assert!(u.gone(&a));
        assert_eq!(u.rows.len(), 1);
        assert!(!u.progress("u99", 0.5));
    }

    #[test]
    fn a_failure_holds_the_bytes_only_while_the_line_shows() {
        let mut u: Uploads<Vec<u8>> = Uploads::new();
        let a = u.start("a.png");
        u.failed(&a, vec![1, 2, 3]);
        assert!(u.rows.is_empty(), "the row goes at once");
        u.line_shows(Some(&a));
        assert_eq!(u.holding(), Some(a.as_str()));
        // Another line (a refused send) in its place: the bytes go.
        u.line_shows(None);
        assert_eq!(u.holding(), None);
        assert!(u.take(&a).is_none());
        let b = u.start("b.png");
        u.failed(&b, vec![9]);
        u.line_shows(Some(&b));
        assert_eq!(u.take(&b), Some(("b.png".into(), vec![9])));
        assert_eq!(u.holding(), None, "taken once: Retry starts a new upload");
        let c = u.failed_early("c.txt", vec![]);
        assert_eq!(u.holding(), Some(c.as_str()));
    }
}
