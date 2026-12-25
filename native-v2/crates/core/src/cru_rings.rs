//! Ports CrundiDS.cruRings (app/vendor/crundi-ds.js; redesign-5.md 1.2) as Android's CruRings (voice/CruRings.kt),
//! held by scripts/fixtures/cru-rings.json, the cases the web and Android pass.
//!
//! The field's two segmented usage rings on the pace model (`pace`): the week outer in 7 segments, the five hours
//! inner in 5, clockwise from 12 o'clock with 6 degrees between segments. Each segment has its track, the usage up to
//! the pace point from its start, then only the stretch ahead of pace in the over colour; a tick at the pace point.
//! No reset known: no tick and no over stretch; no sample: the tracks alone. Nothing here re-derives pace, and no
//! colour lives here: an arc carries its kind (track `--bg3`, fill `--t2`) and the over stretch its `over_mix`, the
//! theme's mix from "just ahead" to `bad`. Pure: `now` is the sample's arrival, so the rings are worked out on new
//! usage only and are always still.
//!
//! Left to the caller: an arc under 0.05 degrees is not drawn.

use crate::pace::{self, Age, Pace, PaceIn};

pub const WEEK_SEGMENTS: usize = 7;
pub const FIVE_SEGMENTS: usize = 5;
/// Each segment gives up this much at each end: 6 degrees between neighbours.
pub const HALF_GAP: f64 = 3.0;

/// One window's sample: `used` 0 to 100, `resets_at` ms since 1970 (None: not known).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Window {
    pub used: f64,
    pub resets_at: Option<i64>,
}

/// What an arc is: its track, the fill up to pace, or the stretch over pace.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Track,
    Fill,
    /// Drawn in the theme's over colour at this mix (0 just ahead, 1 `bad`).
    Over(f64),
}

impl Kind {
    /// The web's word: "track", "fill", "over".
    pub fn key(self) -> &'static str {
        match self {
            Kind::Track => "track",
            Kind::Fill => "fill",
            Kind::Over(_) => "over",
        }
    }
}

/// One arc, in degrees clockwise from 12 o'clock, to 2 decimals.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Arc {
    pub a0: f64,
    pub a1: f64,
    pub kind: Kind,
}

/// One ring: its arcs in drawing order, and the pace tick's angle (None: no reset known, or no sample).
#[derive(Clone, Debug, PartialEq)]
pub struct Ring {
    pub arcs: Vec<Arc>,
    pub tick: Option<f64>,
}

/// Both rings and their words: the two pace sentences, the week's first, joined by ". " (the rings' label and
/// tooltip), then once, at the end, when the sample was taken and why it is stale.
#[derive(Clone, Debug, PartialEq)]
pub struct Rings {
    pub week: Ring,
    pub five: Ring,
    pub label: String,
}

/// What the rings are given: the two samples (None: the server sent none), the sample's arrival, when it was taken,
/// and whether it is the last known one and why.
#[derive(Clone, Copy, Debug, Default)]
pub struct RingsIn<'a> {
    pub five: Option<Window>,
    pub week: Option<Window>,
    pub now: i64,
    pub updated_at: Option<i64>,
    pub stale: bool,
    pub error: Option<&'a str>,
}

/// JavaScript's Math.round(x * 100) / 100.
fn deg2(x: f64) -> f64 {
    pace::round_half_up(x * 100.0) as f64 / 100.0
}

fn ring(side: Option<Window>, n: usize, now: i64) -> (Ring, Option<Pace>) {
    let model = side.filter(|s| s.used.is_finite()).map(|s| {
        let window_ms = if n == WEEK_SEGMENTS { pace::WEEK_MS } else { pace::FIVE_HOURS_MS };
        pace::pace(PaceIn { used: s.used, resets_at: s.resets_at, window_ms, segments: n, now })
    });
    let step = 360.0 / n as f64;
    let mut arcs = Vec::with_capacity(n * 3);
    for i in 0..n {
        let (a0, a1) = (i as f64 * step + HALF_GAP, (i + 1) as f64 * step - HALF_GAP);
        let span = a1 - a0;
        arcs.push(Arc { a0: deg2(a0), a1: deg2(a1), kind: Kind::Track });
        let Some(m) = &model else { continue };
        let sg = m.segs[i];
        if sg.fill > 0.0 {
            arcs.push(Arc { a0: deg2(a0), a1: deg2(a0 + sg.fill * span), kind: Kind::Fill });
        }
        if let (true, Some(mix)) = (sg.over > 0.0, m.over_mix) {
            arcs.push(Arc { a0: deg2(a0 + sg.fill * span), a1: deg2(a0 + (sg.fill + sg.over) * span), kind: Kind::Over(mix) });
        }
    }
    let tick = model.as_ref().and_then(|m| m.tick).map(|t| deg2(t.seg as f64 * step + HALF_GAP + t.at * (step - 2.0 * HALF_GAP)));
    (Ring { arcs, tick }, model)
}

/// Both rings and their label (`cruRings`).
pub fn cru_rings(o: &RingsIn) -> Rings {
    let (week, wm) = ring(o.week, WEEK_SEGMENTS, o.now);
    let (five, fm) = ring(o.five, FIVE_SEGMENTS, o.now);
    let at_now = Age { now: o.now, ..Default::default() };
    let mut parts = vec![
        wm.map_or_else(|| "Week: not known yet".into(), |m| pace::pace_sentence("Week", &m, &at_now)),
        fm.map_or_else(|| "5 hours: not known yet".into(), |m| pace::pace_sentence("5 hours", &m, &at_now)),
    ];
    // When the sample was taken and why it is stale come once, after the last sentence (design system).
    if let Some(at) = o.updated_at {
        parts.push(pace::ago_text(o.now - at));
    }
    if o.stale {
        let why = pace::plain_reason(o.error);
        parts.push(if why.is_empty() { "Last known: the live refresh failed".into() } else { format!("Last known: the live refresh failed, {why}") });
    }
    Rings { week, five, label: parts.join(". ") }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::{json, near};
    use serde_json::Value;

    const JUST_AHEAD: u32 = 0xf59e0b;
    const BAD: u32 = 0xd0736c;

    fn window(v: &Value) -> Option<Window> {
        v.is_object().then(|| Window { used: v["used"].as_f64().unwrap(), resets_at: v["resetsAt"].as_i64() })
    }

    fn color(k: Kind) -> String {
        match k {
            Kind::Track => "--bg3".into(),
            Kind::Fill => "--t2".into(),
            Kind::Over(t) => pace::mix_hex(JUST_AHEAD, BAD, t),
        }
    }

    #[test]
    fn cru_rings_fixture() {
        let f = json("cru-rings.json");
        let cases = f["cases"].as_array().unwrap();
        let mut wrong = Vec::new();
        let mut arcs_seen = 0;
        for c in cases {
            let name = c["name"].as_str().unwrap();
            let i = &c["input"];
            let m = cru_rings(&RingsIn {
                five: window(&i["five"]),
                week: window(&i["week"]),
                now: i["now"].as_i64().unwrap_or_else(|| f["now"].as_i64().unwrap()),
                updated_at: i["updatedAt"].as_i64(),
                stale: i["stale"].as_bool().unwrap_or(false),
                error: i["error"].as_str(),
            });
            let e = &c["expect"];
            for (key, r) in [("week", &m.week), ("five", &m.five)] {
                let want = e[key]["arcs"].as_array().unwrap();
                if want.len() != r.arcs.len() {
                    wrong.push(format!("{name} {key}: {} arcs, got {}", want.len(), r.arcs.len()));
                    continue;
                }
                for (k, (w, g)) in want.iter().zip(&r.arcs).enumerate() {
                    arcs_seen += 1;
                    let same = near(w["a0"].as_f64().unwrap(), g.a0)
                        && near(w["a1"].as_f64().unwrap(), g.a1)
                        && w["kind"] == g.kind.key()
                        && w["color"] == color(g.kind).as_str();
                    if !same {
                        wrong.push(format!("{name} {key} arc {k}: want {w}, got {g:?} {}", color(g.kind)));
                    }
                }
                let tick = e[key]["tick"]["a"].as_f64();
                if tick.is_some() != r.tick.is_some() || tick.zip(r.tick).is_some_and(|(a, b)| !near(a, b)) {
                    wrong.push(format!("{name} {key}: tick {tick:?}, got {:?}", r.tick));
                }
            }
            if e["label"] != m.label.as_str() {
                wrong.push(format!("{name}: label\n  want {}\n  got  {}", e["label"], m.label));
            }
        }
        assert!(cases.len() >= 12 && arcs_seen > 100, "{} cases, {arcs_seen} arcs", cases.len());
        assert!(wrong.is_empty(), "{} differ:\n{}", wrong.len(), wrong.join("\n"));
    }

    /// UAT F82: when the sample was taken and why it is stale come once, after the last sentence, never per window.
    #[test]
    fn the_freshness_is_said_once_at_the_end() {
        let at = 1_797_249_600_000;
        let m = cru_rings(&RingsIn {
            week: Some(Window { used: 70.0, resets_at: Some(at + 296_352_000) }),
            five: Some(Window { used: 3.0, resets_at: Some(at + 4 * 3_600_000) }),
            now: at,
            updated_at: Some(at - 120_000),
            stale: true,
            error: Some("429"),
        });
        assert_eq!(m.label.matches("Updated ").count(), 1);
        assert_eq!(m.label.matches("Last known").count(), 1);
        assert!(m.label.ends_with("Resets in 4h 0m. Updated 2 minutes ago. Last known: the live refresh failed, status 429"), "{}", m.label);
        assert!(m.week.arcs.iter().any(|a| matches!(a.kind, Kind::Over(_))), "over pace has its stretch");
    }

    #[test]
    fn the_segments_leave_six_degree_gaps_from_twelve_o_clock() {
        let m = cru_rings(&RingsIn::default());
        assert_eq!((m.week.arcs.len(), m.five.arcs.len()), (7, 5));
        assert_eq!(m.week.arcs[0].a0, 3.0);
        assert!(near(m.week.arcs[0].a1, deg2(360.0 / 7.0 - 3.0)));
        assert!(near(m.week.arcs[1].a0, deg2(360.0 / 7.0 + 3.0)));
        assert!(m.week.arcs.iter().chain(&m.five.arcs).all(|a| a.kind == Kind::Track), "no sample: tracks only");
        assert_eq!((m.week.tick, m.five.tick), (None, None));
        assert_eq!(m.label, "Week: not known yet. 5 hours: not known yet");
    }
}
