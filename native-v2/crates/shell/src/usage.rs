//! The top bar's data (the shell's store): the account's usage and the
//! Telegram bot's status (GET /api/status every 15 s, as the web's
//! updateTgBadge; it notifies only when the status changed).
//!
//! The usage arrives live (the `usage` event, else /api/usage/latest) and
//! becomes the meters' model at once (`Meters`, DS › Usage pacing,
//! redesign-8.md 8.2): the pace of the five hours and of the week, worked
//! out with the time the sample arrived (`core::pace`), the hover sentence
//! and the label. Nothing here runs on a clock: the meters change when a
//! sample comes, and the model compares before it notifies (rule 6).

pub use crate::usage_rows::{ago, over_strength, rows, Row};
use crundi_core::pace::{self, Age, Pace, PaceIn, Side};
use gpui::*;
use serde_json::Value;
use std::time::Instant;

/// One side of the pair: its words and its model.
#[derive(Clone, Debug, PartialEq)]
pub struct Meter {
    /// "5 hours" or "Week" (the long label), "5h" or "Wk" (the stacked one).
    pub label: &'static str,
    pub short: &'static str,
    pub model: Pace,
    /// The reset is shown beside it (the week's).
    pub show_reset: bool,
}

/// The pair as the top bar draws it (`CrundiDS.meters`). A side the sample
/// does not have is None: drawn empty, read "unknown", never "0%".
#[derive(Clone, Debug, PartialEq)]
pub struct Meters {
    pub five: Option<Meter>,
    pub week: Option<Meter>,
    /// Never a sample: why ("Usage unavailable: …"); the meters are not drawn.
    pub unavailable: Option<String>,
    /// A failed refresh after a good sample: the last known one ("last known").
    pub stale: bool,
    /// The hover sentence (two lines) and the label.
    pub title: String,
    pub label: String,
}

impl Default for Meters {
    fn default() -> Self { meters(None, None, 0) }
}

/// The server's words when nothing could be fetched yet (the web's USAGE_OFFLINE).
pub const NO_SAMPLE_YET: &str = "no sample yet";

/// Where the last good sample stands: when it was taken and why it is stale.
#[derive(Clone, Debug, Default, PartialEq)]
struct Last { updated_at: i64, stale: Option<String> }

fn side(u: &Value, key: &str, label: &'static str, short: &'static str, window_ms: i64, segments: usize, show_reset: bool, now: i64) -> Option<Meter> {
    // A window the sample does not have is left out (usageWin): utilization must be a number.
    let w = u.get(key).filter(|w| w.get("utilization").is_some_and(|x| x.is_number()))?;
    let model = pace::pace(PaceIn {
        used: w.get("utilization").and_then(|x| x.as_f64()).unwrap_or(0.0),
        resets_at: w.get("resetsAt").and_then(pace::to_ms),
        window_ms, segments, now,
    });
    Some(Meter { label, short, model, show_reset })
}

/// The pair from the last good sample (`data`, `last`) or why there never was one (`never`), at `now` (ms).
fn meters(data: Option<(&Value, &Last)>, never: Option<&str>, now: i64) -> Meters {
    let Some((u, last)) = data else {
        let reason = never.unwrap_or(NO_SAMPLE_YET);
        let (title, label) = pace::meters_words(&Side { label: "5 hours", model: None }, &Side { label: "Week", model: None }, Some(Some(reason)), &Age::default());
        return Meters { five: None, week: None, unavailable: Some(reason.to_string()), stale: false, title, label };
    };
    let five = side(u, "fiveHour", "5 hours", "5h", pace::FIVE_HOURS_MS, 5, false, now);
    let week = side(u, "week", "Week", "Wk", pace::WEEK_MS, 7, true, now);
    let age = Age { updated_at: Some(last.updated_at), stale: last.stale.is_some(), error: last.stale.as_deref(), now, span: None };
    let (title, label) = pace::meters_words(
        &Side { label: "5 hours", model: five.as_ref().map(|m| &m.model) },
        &Side { label: "Week", model: week.as_ref().map(|m| &m.model) },
        None, &age);
    Meters { five, week, unavailable: None, stale: last.stale.is_some(), title, label }
}

fn now_ms() -> i64 { (crundi_core::time::now_secs() * 1000.0) as i64 }

#[derive(Default)]
pub struct Usage {
    /// The last good sample and when it came (Cru's rings read its shares).
    pub usage: Option<(Value, Instant)>,
    /// The Telegram bot: configured, connected, its @name.
    pub tg: Option<(bool, bool, String)>,
    /// The meters' model (worked out when a sample came).
    pub meters: Meters,
    last: Last,
    /// Why there was never a good sample, when there was not.
    never: Option<String>,
    /// The last answer as it came (the same one again draws nothing).
    raw: Option<Value>,
    /// The top bar's redraws held (the test driver's "usage-clock off": the
    /// server's minutely `usage` sample, so a suite's idle checks never catch
    /// it; F122). Drawn once when let go.
    held: bool,
    missed: bool,
}

impl Usage {
    /// A sample from the server (the `usage` event, /api/usage/latest): the
    /// meters at the time it came.
    pub fn set_usage(&mut self, u: Value, cx: &mut Context<Self>) { self.take(u, now_ms(), cx) }

    /// `set_usage` with the time given (the tests).
    pub fn take(&mut self, u: Value, now: i64, cx: &mut Context<Self>) {
        // The same sample again (its fetchedAt with it): nothing to draw.
        if self.raw.as_ref() == Some(&u) { return; }
        let ok = u.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
        let err = || u.get("error").and_then(|e| e.as_str()).filter(|e| !e.is_empty()).map(String::from);
        if ok {
            let at = u.get("fetchedAt").and_then(pace::to_ms).unwrap_or(now);
            self.last = Last { updated_at: at, stale: u.get("stale").and_then(|s| s.as_bool()).unwrap_or(false).then(|| err().unwrap_or_else(|| "?".into())) };
            self.never = None;
            self.usage = Some((u.clone(), Instant::now()));
        } else if self.usage.is_some() {
            // A failed refresh after a good one keeps the last sample, marked as the last known one (Q7).
            self.last.stale = Some(err().unwrap_or_else(|| "?".into()));
        } else {
            // Never having had one says why.
            self.never = Some(err().unwrap_or_else(|| "unknown".into()));
        }
        self.raw = Some(u);
        let m = meters(self.usage.as_ref().map(|(v, _)| (v, &self.last)), self.never.as_deref(), now);
        if m != self.meters { self.meters = m; self.changed(cx); }
    }

    /// Why there was never a good sample (None: there was one, or no answer yet).
    pub fn never(&self) -> Option<&str> { self.never.as_deref() }

    /// When the last good sample was taken (ms), and why it is the last known one.
    pub fn age(&self) -> (Option<i64>, Option<&str>) {
        (self.usage.as_ref().map(|_| self.last.updated_at), self.last.stale.as_deref())
    }

    /// Forget the samples, as a fresh sign-in has none (the test driver: "never a sample" after a good one).
    pub fn forget(&mut self, cx: &mut Context<Self>) {
        *self = Usage { held: self.held, tg: self.tg.take(), ..Usage::default() };
        self.changed(cx);
    }

    /// Hold the bars' redraws (the test driver), or let them go.
    pub fn hold(&mut self, on: bool, cx: &mut Context<Self>) {
        self.held = on;
        if !on && std::mem::take(&mut self.missed) { cx.notify(); }
    }

    fn changed(&mut self, cx: &mut Context<Self>) {
        if self.held { self.missed = true; } else { cx.notify(); }
    }

    pub fn set_tg(&mut self, tg: (bool, bool, String), cx: &mut Context<Self>) {
        if self.tg.as_ref() != Some(&tg) { self.tg = Some(tg); cx.notify(); }
    }

    pub fn clear(&mut self, cx: &mut Context<Self>) {
        *self = Usage { held: self.held, ..Usage::default() };
        cx.notify();
    }
}

#[cfg(test)]
mod tests {
    use super::{Usage, NO_SAMPLE_YET};
    use gpui::{AppContext as _, TestAppContext};
    use serde_json::Value;
    use serde_json::json;

    const NOW: i64 = 1_797_508_800_000; // 2026-12-17T12:00:00Z

    fn sample(fetched: &str) -> Value {
        json!({ "ok": true, "fetchedAt": fetched,
            "fiveHour": { "utilization": 40, "resetsAt": "2026-12-17T14:30:00Z" },
            "week": { "utilization": 70, "resetsAt": "2026-12-20T12:00:00Z" } })
    }

    #[gpui::test]
    fn the_meters_follow_the_samples_and_never_a_clock(cx: &mut TestAppContext) {
        let u = cx.new(|_| Usage::default());
        let notes = std::rc::Rc::new(std::cell::Cell::new(0));
        let n2 = notes.clone();
        let _sub = cx.update(|cx| cx.observe(&u, move |_, _| n2.set(n2.get() + 1)));
        // Before any answer: "Usage unavailable: no sample yet".
        u.read_with(cx, |u, _| { assert_eq!(u.meters.unavailable.as_deref(), Some(NO_SAMPLE_YET)); assert_eq!(u.meters.title, "Usage unavailable: no sample yet"); });
        // A server that cannot fetch it says why.
        u.update(cx, |u, cx| u.take(json!({ "ok": false, "error": "Not signed in to Claude (no OAuth token found)" }), NOW, cx));
        u.read_with(cx, |u, _| assert_eq!(u.meters.title, "Usage unavailable: Not signed in to Claude (no OAuth token found)"));
        // A good sample: 4 of 7 days gone, 70% used: 13 ahead; the five hours 2.5 of 5 h gone, 40% used: 10 under.
        u.update(cx, |u, cx| u.take(sample("2026-12-17T11:58:00Z"), NOW, cx));
        u.read_with(cx, |u, _| {
            let m = &u.meters;
            assert!(m.unavailable.is_none() && !m.stale);
            let w = m.week.as_ref().unwrap();
            assert_eq!((w.model.word.as_str(), w.model.reset.as_str(), w.show_reset), ("13 ahead", "3d 0h", true));
            assert_eq!(m.five.as_ref().unwrap().model.word, "10 under");
            assert_eq!(m.label, "Usage: 5 hours 40%, 10 under pace, week 70%, 13 ahead of pace");
            assert!(m.title.ends_with("Updated 2 minutes ago"), "{}", m.title);
        });
        let after_good = notes.get();
        // The same sample again draws nothing; time passing draws nothing (no timer: nothing to advance).
        u.update(cx, |u, cx| u.take(sample("2026-12-17T11:58:00Z"), NOW + 60_000, cx));
        cx.executor().advance_clock(std::time::Duration::from_secs(600));
        assert_eq!(notes.get(), after_good);
        // A failed refresh after it: the last known one, its reason in the sentence.
        u.update(cx, |u, cx| u.take(json!({ "ok": false, "error": "status 429" }), NOW, cx));
        u.read_with(cx, |u, _| {
            assert!(u.meters.stale && u.meters.label.ends_with(", last known"));
            assert!(u.meters.title.contains("Last known: the live refresh failed, status 429"), "{}", u.meters.title);
            // Cru's rings keep the last good shares.
            assert!(u.usage.is_some());
        });
        // A side the sample lacks is unknown, never 0%.
        u.update(cx, |u, cx| u.take(json!({ "ok": true, "fetchedAt": "2026-12-17T12:00:00Z", "week": { "utilization": 70, "resetsAt": "2026-12-20T12:00:00Z" } }), NOW, cx));
        u.read_with(cx, |u, _| { assert!(u.meters.five.is_none()); assert!(u.meters.label.starts_with("Usage: 5 hours unknown, week 70%")); assert!(!u.meters.stale); });
    }
}
