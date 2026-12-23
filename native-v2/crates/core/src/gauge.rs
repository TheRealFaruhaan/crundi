//! Ports CrundiDS.gaugeModel with tokText and tokRound (app/vendor/crundi-ds.js, "Token gauge"; redesign-4.md 1.1),
//! held by scripts/fixtures/token-gauge.json, the cases the web and Android pass.
//!
//! A known window: 40 cells across it; cell i spans [i·W/40, (i+1)·W/40), is on when the tokens pass its start and
//! warn when on and its end is past 100k. No window: one cell per 10k (at least one) wrapping with no limit, warn
//! past the tenth. The ticks are shares of the cells' width, to four decimals. Nothing in it moves.

/// A conversation past this is long (the server's HEAVY_TOKENS).
pub const HEAVY_TOKENS: i64 = 100_000;
/// Cells across a known window, and the tokens a cell holds with none.
pub const CELLS: i64 = 40;
pub const FREE_CELL: i64 = 10_000;

/// JavaScript's toFixed: the decimal nearest the number's exact value, an exact half going up.
pub fn to_fixed(x: f64, digits: usize) -> String {
    let neg = x < 0.0;
    // f64's decimal expansion is finite: at 80 places it is exact for these sizes, so the digit after the cut
    // says which way to go.
    let full = format!("{:.80}", x.abs());
    let (int, frac) = full.split_once('.').unwrap_or((&full, ""));
    let mut digs: Vec<u8> = int.bytes().chain(frac.bytes().take(digits)).map(|b| b - b'0').collect();
    if frac.as_bytes().get(digits).is_some_and(|d| *d >= b'5') {
        let mut i = digs.len();
        loop {
            if i == 0 {
                digs.insert(0, 1);
                break;
            }
            i -= 1;
            if digs[i] == 9 {
                digs[i] = 0;
            } else {
                digs[i] += 1;
                break;
            }
        }
    }
    let n = digs.len() - digits;
    let s: String = digs.iter().map(|d| (b'0' + d) as char).collect();
    let body = if digits == 0 { s } else { format!("{}.{}", &s[..n], &s[n..]) };
    if neg && body.bytes().any(|b| b.is_ascii_digit() && b != b'0') { format!("-{body}") } else { body }
}

/// A count: "850", "136.0k", "1.2M".
pub fn tok_text(n: f64) -> String {
    let n = crate::pace::round_half_up(if n.is_finite() { n } else { 0.0 }).max(0);
    if n < 1000 {
        n.to_string()
    } else if n < 1_000_000 {
        format!("{}k", to_fixed(n as f64 / 1000.0, 1))
    } else {
        format!("{}M", to_fixed(n as f64 / 1_000_000.0, 1))
    }
}

/// A size or a point: "1M", "1.5M", "400k", "200k".
pub fn tok_round(n: f64) -> String {
    let n = crate::pace::round_half_up(if n.is_finite() { n } else { 0.0 }).max(0);
    if n >= 1_000_000 {
        let tenths = crate::pace::round_half_up(n as f64 / 100_000.0);
        return if tenths % 10 != 0 { format!("{}.{}M", tenths / 10, tenths % 10) } else { format!("{}M", tenths / 10) };
    }
    if n >= 1000 {
        return format!("{}k", crate::pace::round_half_up(n as f64 / 1000.0));
    }
    n.to_string()
}

/// What the gauge is given: `window` 0 is unknown, `compact_at` 0 none.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct GaugeIn {
    pub tokens: f64,
    pub window: f64,
    pub compact_at: f64,
    pub model_name: String,
}

impl GaugeIn {
    /// From `{ tokens, window, compactAt, modelName }` (a parked row's gauge, a chat's context).
    pub fn from_json(v: &serde_json::Value) -> Self {
        let n = |k: &str| v.get(k).and_then(|x| x.as_f64()).unwrap_or(0.0);
        GaugeIn { tokens: n("tokens"), window: n("window"), compact_at: n("compactAt"), model_name: v.get("modelName").and_then(|x| x.as_str()).unwrap_or("").into() }
    }
}

/// The gauge's model.
#[derive(Clone, Debug, PartialEq)]
pub struct Gauge {
    /// No window known.
    pub free: bool,
    pub cells: i64,
    /// Filled, from the first.
    pub on: i64,
    /// The last `warn` of the filled ones are warn.
    pub warn: i64,
    pub tick100: Option<f64>,
    pub tick_ac: Option<f64>,
    /// "123.9k".
    pub head: String,
    /// "of 1M, Opus 5.5", "of 1M", the name alone with no window, "".
    pub of: String,
    /// The title and label: "123.9k tokens of 1M, Opus 5.5. Long from 100k. Auto-compact at 367k".
    pub sentence: String,
}

impl Gauge {
    /// Cell `c` is warn (a known window: the last `warn` of the filled; none: those past the tenth).
    pub fn is_warn(&self, c: i64) -> bool {
        c < self.on && if self.free { c >= HEAVY_TOKENS / FREE_CELL } else { c >= self.on - self.warn }
    }
}

fn share(x: f64) -> f64 {
    crate::pace::round_half_up(x * 10_000.0) as f64 / 10_000.0
}

pub fn model(o: &GaugeIn) -> Gauge {
    let r = |v: f64| crate::pace::round_half_up(if v.is_finite() { v } else { 0.0 }).max(0);
    let (tokens, w, at) = (r(o.tokens), r(o.window), r(o.compact_at));
    let name = o.model_name.as_str();
    let mut m = Gauge { free: w <= 0, cells: 0, on: 0, warn: 0, tick100: None, tick_ac: None, head: tok_text(tokens as f64), of: String::new(), sentence: String::new() };
    if !m.free {
        m.cells = CELLS;
        for i in 0..CELLS {
            if (tokens as i128) * (CELLS as i128) > (i as i128) * (w as i128) {
                m.on += 1;
                if ((i + 1) as i128) * (w as i128) > (CELLS as i128) * (HEAVY_TOKENS as i128) {
                    m.warn += 1;
                }
            }
        }
        if HEAVY_TOKENS <= w {
            m.tick100 = Some(share(HEAVY_TOKENS as f64 / w as f64));
        }
        if at > 0 && at <= w {
            m.tick_ac = Some(share(at as f64 / w as f64));
        }
        m.of = format!("of {}{}", tok_round(w as f64), if name.is_empty() { String::new() } else { format!(", {name}") });
    } else {
        m.cells = ((tokens + FREE_CELL - 1) / FREE_CELL).max(1);
        m.on = if tokens > 0 { m.cells } else { 0 };
        m.warn = (m.on - HEAVY_TOKENS / FREE_CELL).max(0);
        m.tick100 = Some(share(HEAVY_TOKENS as f64 / FREE_CELL as f64 / CELLS as f64));
        m.of = name.into();
    }
    let first = if m.free {
        format!("{} tokens{}", m.head, if name.is_empty() { String::new() } else { format!(", {name}") })
    } else {
        format!("{} tokens {}", m.head, m.of)
    };
    let mut parts = vec![first];
    if m.tick100.is_some() {
        parts.push(format!("Long from {}", tok_round(HEAVY_TOKENS as f64)));
    }
    if m.tick_ac.is_some() {
        parts.push(format!("Auto-compact at {}", tok_round(at as f64)));
    }
    m.sentence = parts.join(". ");
    m
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::json;

    #[test]
    fn token_gauge_fixture() {
        let f = json("token-gauge.json");
        let mut wrong = Vec::new();
        for c in f["cases"].as_array().unwrap() {
            let m = model(&GaugeIn::from_json(&c["in"]));
            let o = &c["out"];
            let opt = |v: &serde_json::Value| v.as_f64();
            let got = (m.free, m.cells, m.on, m.warn, m.tick100, m.tick_ac, m.head.as_str(), m.of.as_str(), m.sentence.as_str());
            let want = (
                o["free"].as_bool().unwrap(),
                o["cells"].as_i64().unwrap(),
                o["on"].as_i64().unwrap(),
                o["warn"].as_i64().unwrap(),
                opt(&o["tick100"]),
                opt(&o["tickAc"]),
                o["head"].as_str().unwrap(),
                o["of"].as_str().unwrap(),
                o["sentence"].as_str().unwrap(),
            );
            if got != want {
                wrong.push(format!("{}: {got:?}", c["name"]));
            }
        }
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
    }

    #[test]
    fn counts_round_as_javascript() {
        // 1.15 is 1.149999… in binary: JavaScript's toFixed gives 1.1; an exact half goes up.
        assert_eq!(to_fixed(1.15, 1), "1.1");
        assert_eq!(to_fixed(42.25, 1), "42.3");
        assert_eq!(to_fixed(0.05, 1), "0.1");
        assert_eq!(to_fixed(9.96, 1), "10.0");
        assert_eq!(to_fixed(2.0, 0), "2");
        assert_eq!(tok_text(1150.0), "1.1k");
        assert_eq!(tok_text(999_999.0), "1000.0k");
        assert_eq!(tok_round(1_500_000.0), "1.5M");
        assert_eq!(tok_round(367_000.0), "367k");
        assert_eq!(tok_round(999.0), "999");
        let g = model(&GaugeIn { tokens: 123_900.0, window: 0.0, ..GaugeIn::default() });
        assert!(!g.is_warn(9) && g.is_warn(10) && g.is_warn(12) && !g.is_warn(13));
        let k = model(&GaugeIn { tokens: 123_900.0, window: 1_000_000.0, ..GaugeIn::default() });
        assert!(!k.is_warn(3) && k.is_warn(4) && !k.is_warn(5));
    }
}
