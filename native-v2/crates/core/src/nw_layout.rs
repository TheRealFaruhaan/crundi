//! Ports the native widgets' layout (redesign-6.md 4.2; redesign-8-3.md 9.3) from app/vendor/crundi-native-widgets.js:
//! widthClass, resolveResponsive, gridColumns, splitStacked, tableAsList, chartHeight and metricSize (Android's
//! NativeLayout.kt), held by scripts/fixtures/native-widgets/layout.json, every case. With them the rules the web's
//! B.grid, B.row, B.split, B.tabs and decorate turn into classes: a grid's spans and its placement (Android's NGrid),
//! a row child's width, stackBelow, a split's sidebar, the gaps, and when tabs become a segmented control.
//!
//! Widths are the component's own container's, in px (the web's CSS px, Android's dp), never the window's.
//!
//! Left to the caller (the web does it, nothing here does):
//! - a grid's `min` is held to 80 to 480 (140 with none) before it is given to [`grid_columns`];
//! - a grid's hidden children are not in the `count` given to [`grid_columns`], nor among the cells of [`grid_place`].

use serde_json::Value;

/// The width at which a container is medium, and wide.
pub const MEDIUM: f64 = 480.0;
pub const WIDE: f64 = 900.0;
/// A split stacks under this with no stackBelow.
pub const SPLIT_STACK_BELOW: f64 = 600.0;
/// A grid's auto-fit columns are at least this wide, this far apart, with none given.
pub const GRID_MIN: f64 = 140.0;
pub const GRID_GAP: f64 = 8.0;
/// The gaps the format allows.
pub const GAPS: [u32; 8] = [0, 4, 8, 12, 16, 20, 24, 32];

/// A container's width class.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum WidthClass {
    Narrow,
    Medium,
    Wide,
}

const CLASSES: [WidthClass; 3] = [WidthClass::Narrow, WidthClass::Medium, WidthClass::Wide];

impl WidthClass {
    /// The format's name: "narrow", "medium", "wide".
    pub fn key(self) -> &'static str {
        match self {
            WidthClass::Narrow => "narrow",
            WidthClass::Medium => "medium",
            WidthClass::Wide => "wide",
        }
    }
    /// From the format's name.
    pub fn from_key(k: &str) -> Option<Self> {
        CLASSES.into_iter().find(|c| c.key() == k)
    }
}

/// The width class of a container this wide: narrow under 480, medium to 899, wide from 900.
pub fn width_class(w: f64) -> WidthClass {
    if w < MEDIUM {
        WidthClass::Narrow
    } else if w < WIDE {
        WidthClass::Medium
    } else {
        WidthClass::Wide
    }
}

/// A value given per class: an object, not empty, whose keys are all class names.
pub fn is_responsive(v: &Value) -> bool {
    v.as_object().is_some_and(|o| !o.is_empty() && o.keys().all(|k| WidthClass::from_key(k).is_some()))
}

/// A responsive value for a class (resolveResponsive): its own, else the next wider one given, else the next
/// narrower; a value not given per class is itself.
pub fn resolve(v: Option<&Value>, cls: WidthClass) -> Option<&Value> {
    let v = v?;
    if !is_responsive(v) {
        return Some(v);
    }
    let i = cls as usize;
    let at = |j: usize| v.get(CLASSES[j].key());
    (i..3).find_map(at).or_else(|| (0..i).rev().find_map(at))
}

/// [`resolve`], when it is a number.
pub fn resolve_number(v: Option<&Value>, cls: WidthClass) -> Option<f64> {
    resolve(v, cls).and_then(Value::as_f64)
}

/// [`resolve`], when it is a string.
pub fn resolve_str(v: Option<&Value>, cls: WidthClass) -> Option<&str> {
    resolve(v, cls).and_then(Value::as_str)
}

/// JavaScript's Math.round: halves go up.
fn round(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// How many columns a grid this wide has (gridColumns): its `columns` for the class (1 to 6), else auto-fit
/// floor((width + gap) / (min + gap)), at least 1, at most `count` children. Columns given per class with none for
/// narrow auto-fit when narrow (the web's B.grid and Android, owner 20 Dec).
///
/// Not as the web shows it when no `columns` are given and children have spans (row 6 of redesign-8-3-ports.md): the
/// web's CSS makes as many columns as fit, however few the children, so two of `span: 2` stand side by side at 800.
/// Here, as in the web's own gridColumns and on Android, there are no more columns than children, so the two stack,
/// each the whole row ([`grid_span`]). It stays so: the web is put right later.
pub fn grid_columns(width: f64, columns: Option<&Value>, min: f64, gap: Option<&Value>, count: Option<usize>) -> usize {
    let cls = width_class(width);
    let no_narrow = cls == WidthClass::Narrow && columns.is_some_and(|c| c.is_object() && c.get("narrow").is_none());
    let g = resolve_number(gap, cls).unwrap_or(GRID_GAP);
    if !no_narrow {
        if let Some(c) = resolve_number(columns, cls) {
            return round(c).clamp(1.0, 6.0) as usize;
        }
    }
    let mut n = ((width + g) / (min + g)).floor().max(1.0) as usize;
    if let Some(k) = count.filter(|k| *k > 0) {
        n = n.min(k);
    }
    n
}

/// A split (or a row with stackBelow) this wide is a stack (splitStacked).
pub fn split_stacked(width: f64, stack_below: f64) -> bool {
    width < stack_below
}

/// The width under which a row or a split stacks (the web's stackRule): its `stackBelow` for the class, rounded
/// and held to 200 to 1200 (600 when it is not a number); none given: a split's 600, a row never.
pub fn stack_below(v: Option<&Value>, cls: WidthClass, split: bool) -> Option<f64> {
    match resolve(v, cls) {
        None | Some(Value::Null) => split.then_some(SPLIT_STACK_BELOW),
        Some(x) => Some(x.as_f64().map_or(SPLIT_STACK_BELOW, |n| round(n).clamp(200.0, 1200.0))),
    }
}

/// A table this wide, showing this many columns, is drawn as a list (tableAsList); `narrow_as` defaults to "list".
pub fn table_as_list(width: f64, columns_shown: usize, narrow_as: &str) -> bool {
    narrow_as == "list" && width_class(width) == WidthClass::Narrow && columns_shown > 3
}

/// A chart's height (chartHeight): sm 96, md 140 (120 under 480), lg 220, or the figure; none given is sm under 360.
pub fn chart_height(width: f64, height: Option<&Value>) -> f64 {
    let h = resolve(height, width_class(width));
    if let Some(n) = h.and_then(Value::as_f64) {
        return n;
    }
    let k = h.and_then(Value::as_str).filter(|s| !s.is_empty()).unwrap_or(if width < 360.0 { "sm" } else { "md" });
    match k {
        "sm" => 96.0,
        "lg" => 220.0,
        _ if width < MEDIUM => 120.0,
        _ => 140.0,
    }
}

/// A metric's size (metricSize): its own for the class, else sm in a narrow grid, else md.
pub fn metric_size(size: Option<&Value>, width: f64, in_grid: bool) -> String {
    let cls = width_class(width);
    match resolve_str(size, cls).filter(|s| !s.is_empty()) {
        Some(s) => s.to_string(),
        None if in_grid && cls == WidthClass::Narrow => "sm".into(),
        None => "md".into(),
    }
}

/// A gap option for the class: one of [`GAPS`], else `default` (the web's gaps).
pub fn gap(v: Option<&Value>, cls: WidthClass, default: u32) -> u32 {
    match resolve_number(v, cls) {
        Some(n) => GAPS.into_iter().find(|g| *g as f64 == n).unwrap_or(default),
        None => default,
    }
}

/// A split's sidebar width for the class: 200, 240, 280 or 320, else 240 (the web's B.split).
pub fn sidebar_width(v: Option<&Value>, cls: WidthClass) -> f64 {
    resolve_number(v, cls).filter(|n| [200.0, 240.0, 280.0, 320.0].contains(n)).unwrap_or(240.0)
}

/// The columns a grid child takes among `columns`: "full" the row, else its `span` (1 to 6, default 1), at most
/// the row (the web's decorate, Android's NGrid).
///
/// Not as the web shows it when the span is more than the class's columns (row 5 of redesign-8-3-ports.md): there
/// `span: 2` in the one column of a narrow grid makes a second column, and the items are a few px wide. This is the
/// right one, as on Android: the web is put right later.
pub fn grid_span(v: Option<&Value>, cls: WidthClass, columns: usize) -> usize {
    let columns = columns.max(1);
    match resolve(v, cls) {
        Some(Value::String(s)) if s == "full" => columns,
        x => (round(x.and_then(Value::as_f64).filter(|n| *n != 0.0).unwrap_or(1.0)).clamp(1.0, 6.0) as usize).min(columns),
    }
}

/// The rows a grid child takes: its `rowSpan` for the class, 1 to 6, default 1.
pub fn row_span(v: Option<&Value>, cls: WidthClass) -> usize {
    round(resolve_number(v, cls).filter(|n| *n != 0.0).unwrap_or(1.0)).clamp(1.0, 6.0) as usize
}

/// Where each child of a grid sits, as CSS grid places them in order (Android's NGrid): `cells` are each child's
/// (columns, rows) taken; each goes to the first free run at or after the one before it. Returns (row, column) per
/// child and the rows used.
pub fn grid_place(columns: usize, cells: &[(usize, usize)]) -> (Vec<(usize, usize)>, usize) {
    let n = columns.max(1);
    let mut taken: Vec<Vec<bool>> = Vec::new();
    let mut out = Vec::with_capacity(cells.len());
    let (mut cr, mut cc) = (0usize, 0usize);
    for &(span, rows) in cells {
        let span = span.clamp(1, n);
        let rows = rows.max(1);
        let (mut r, mut col) = (cr, cc);
        loop {
            if col + span > n {
                r += 1;
                col = 0;
                continue;
            }
            while taken.len() < r + rows {
                taken.push(vec![false; n]);
            }
            if (r..r + rows).all(|rr| (col..col + span).all(|c| !taken[rr][c])) {
                break;
            }
            col += 1;
        }
        for row in taken.iter_mut().skip(r).take(rows) {
            for c in row.iter_mut().skip(col).take(span) {
                *c = true;
            }
        }
        out.push((r, col));
        cr = r;
        cc = col + span;
    }
    let used = taken.iter().rposition(|row| row.iter().any(|c| *c)).map_or(0, |i| i + 1);
    (out, used)
}

/// A row child's width (the web's decorate, `width`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum RowWidth {
    /// No `width` for the class: a card, a section, a layout, a chart, a table and a field take a share of the room
    /// left, as `Share(1)`; anything else keeps its own width (widget-native.css, `.wv-row > .wv-card` and its line).
    Unset,
    /// "auto", as it is written: its own width, whatever it is (flex 0 1 auto).
    Auto,
    /// A share of the room left: "fill" and "1fr" are 1, "2fr" to "6fr" their number (flex n 1 0).
    Share(u8),
    /// A width, 24 to 960.
    Px(f64),
}

/// A row child's `width` for the class: a number is a width (24 to 960), "auto", "fill", "1fr" to "6fr", another word
/// auto; none, or null, is [`RowWidth::Unset`].
pub fn row_width(v: Option<&Value>, cls: WidthClass) -> RowWidth {
    match resolve(v, cls) {
        Some(Value::Number(n)) => RowWidth::Px(n.as_f64().unwrap_or(24.0).clamp(24.0, 960.0)),
        Some(Value::String(s)) => match s.as_str() {
            "fill" | "1fr" => RowWidth::Share(1),
            "2fr" => RowWidth::Share(2),
            "3fr" => RowWidth::Share(3),
            "4fr" => RowWidth::Share(4),
            "5fr" => RowWidth::Share(5),
            "6fr" => RowWidth::Share(6),
            _ => RowWidth::Auto,
        },
        None | Some(Value::Null) => RowWidth::Unset,
        Some(_) => RowWidth::Auto,
    }
}

/// A row child's `minWidth` for the class, 0 to 960.
pub fn min_width(v: Option<&Value>, cls: WidthClass) -> Option<f64> {
    resolve_number(v, cls).map(|n| n.clamp(0.0, 960.0))
}

/// The tabs' labels fit a segmented control (the web's B.tabs): each label's characters × 7 + 22, and 4, at most
/// 340. The web counts the label as written (a template's own characters), 0 for one that is not a string.
pub fn tabs_fit(labels: &[&str]) -> bool {
    labels.iter().map(|l| l.chars().count() * 7 + 22).sum::<usize>() + 4 <= 340
}

/// Tabs this wide are a segmented control: narrow and the labels fit; else tabs that scroll sideways.
pub fn tabs_as_segments(width: f64, labels: &[&str]) -> bool {
    width_class(width) == WidthClass::Narrow && tabs_fit(labels)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::json;
    use serde_json::json;

    #[test]
    fn layout_fixture() {
        let f = json("native-widgets/layout.json");
        let cases = |k: &str| f[k].as_array().unwrap().clone();
        let w = |c: &Value| c["width"].as_f64().unwrap();
        let mut wrong = Vec::new();
        let mut n = 0;
        for c in cases("widthClass") {
            n += 1;
            let got = width_class(w(&c)).key();
            if got != c["expect"] {
                wrong.push(format!("widthClass {c}: {got}"));
            }
        }
        for c in cases("resolve") {
            n += 1;
            let cls = WidthClass::from_key(c["class"].as_str().unwrap()).unwrap();
            let got = resolve(c.get("value"), cls);
            if got != Some(&c["expect"]) {
                wrong.push(format!("resolve {c}: {got:?}"));
            }
        }
        for c in cases("gridColumns") {
            n += 1;
            let got = grid_columns(w(&c), c.get("columns"), c["min"].as_f64().unwrap_or(GRID_MIN), c.get("gap"), c["count"].as_u64().map(|k| k as usize));
            if got as u64 != c["expect"].as_u64().unwrap() {
                wrong.push(format!("gridColumns {c}: {got}"));
            }
        }
        for c in cases("splitStacked") {
            n += 1;
            let got = split_stacked(w(&c), c["stackBelow"].as_f64().unwrap_or(SPLIT_STACK_BELOW));
            if got != c["expect"].as_bool().unwrap() {
                wrong.push(format!("splitStacked {c}: {got}"));
            }
        }
        for c in cases("tableAsList") {
            n += 1;
            let got = table_as_list(w(&c), c["columnsShown"].as_u64().unwrap() as usize, c["narrowAs"].as_str().unwrap_or("list"));
            if got != c["expect"].as_bool().unwrap() {
                wrong.push(format!("tableAsList {c}: {got}"));
            }
        }
        for c in cases("chartHeight") {
            n += 1;
            let got = chart_height(w(&c), c.get("height"));
            if !crate::fixtures::near(got, c["expect"].as_f64().unwrap()) {
                wrong.push(format!("chartHeight {c}: {got}"));
            }
        }
        for c in cases("metricSize") {
            n += 1;
            let got = metric_size(c.get("size"), w(&c), c["inGrid"].as_bool().unwrap_or(false));
            if got != c["expect"] {
                wrong.push(format!("metricSize {c}: {got}"));
            }
        }
        assert!(wrong.is_empty(), "{} of {n} wrong:\n{}", wrong.len(), wrong.join("\n"));
        assert_eq!(n, 60);
    }

    #[test]
    fn rows_splits_and_gaps() {
        let n = WidthClass::Narrow;
        assert_eq!(stack_below(None, n, true), Some(600.0));
        assert_eq!(stack_below(None, n, false), None);
        assert_eq!(stack_below(Some(&json!(480)), n, false), Some(480.0));
        assert_eq!(stack_below(Some(&json!(90)), n, false), Some(200.0));
        assert_eq!(stack_below(Some(&json!({"wide": 720})), n, true), Some(720.0));
        assert_eq!(gap(Some(&json!(10)), n, 12), 12);
        assert_eq!(gap(Some(&json!({"narrow": 4, "wide": 24})), WidthClass::Wide, 8), 24);
        assert_eq!(sidebar_width(Some(&json!({"wide": 280, "medium": 240})), n), 240.0);
        assert_eq!(sidebar_width(Some(&json!(250)), n), 240.0);
        assert_eq!(row_width(Some(&json!("fill")), n), RowWidth::Share(1));
        assert_eq!(row_width(Some(&json!({"narrow": 12, "wide": "3fr"})), n), RowWidth::Px(24.0));
        assert_eq!(row_width(Some(&json!({"narrow": 12, "wide": "3fr"})), WidthClass::Medium), RowWidth::Share(3));
        assert_eq!(row_width(Some(&json!("wide")), n), RowWidth::Auto);
        assert_eq!(min_width(Some(&json!(2000)), n), Some(960.0));
    }

    /// The web's classes for each width of a row's child, in each class.
    #[test]
    fn a_row_childs_width_as_the_webs_classes() {
        let f = json("port-repairs.json");
        let cases = f["rowWidths"].as_array().unwrap();
        assert_eq!(cases.len(), 10);
        for c in cases {
            let names: Vec<&str> = c["classes"].as_array().unwrap().iter().filter_map(Value::as_str).collect();
            for cls in CLASSES {
                let k = &cls.key()[..1];
                let has = |p: String| names.iter().find_map(|n| n.strip_prefix(p.as_str()));
                let want = match has(format!("wv-w-{k}")) {
                    None => RowWidth::Unset,
                    Some("auto") => RowWidth::Auto,
                    Some("px") => RowWidth::Px(has(format!("--wv-w-{k}: ")).unwrap().trim_end_matches("px").parse().unwrap()),
                    Some("fill") => RowWidth::Share(1),
                    Some(n) => RowWidth::Share(n.trim_end_matches("fr").parse().unwrap()),
                };
                assert_eq!(row_width(c["props"].get("width"), cls), want, "{} {}", c["props"], cls.key());
            }
        }
    }

    /// Row 5 of redesign-8-3-ports.md: a span never makes a column. On purpose not as the web, which is put right later.
    #[test]
    fn a_span_is_held_to_the_columns_there_are() {
        let columns = json!({"wide": 4, "medium": 2, "narrow": 1});
        let cls = width_class(400.0);
        let n = grid_columns(400.0, Some(&columns), GRID_MIN, None, Some(3));
        assert_eq!((n, grid_span(Some(&json!(2)), cls, n)), (1, 1));
        assert_eq!(grid_place(n, &[(1, 1), (1, 1), (1, 1)]).0, vec![(0, 0), (1, 0), (2, 0)]);
    }

    /// Row 6 of the same: with no `columns`, two of `span: 2` stack. On purpose not as the web, which is put right later.
    #[test]
    fn spans_without_columns_stack() {
        let n = grid_columns(800.0, None, GRID_MIN, None, Some(2));
        let span = grid_span(Some(&json!(2)), width_class(800.0), n);
        assert_eq!((n, span), (2, 2));
        assert_eq!(grid_place(n, &[(span, 1), (span, 1)]).0, vec![(0, 0), (1, 0)]);
    }

    #[test]
    fn grid_spans_and_places() {
        let n = WidthClass::Narrow;
        // The grid sample: columns { wide 4, medium 2, narrow 2 }, the third spanning { wide 2, narrow full }.
        let span = json!({"wide": 2, "narrow": "full"});
        assert_eq!(grid_span(Some(&span), n, 2), 2);
        assert_eq!(grid_span(Some(&span), WidthClass::Medium, 2), 2);
        assert_eq!(grid_span(Some(&json!(5)), n, 3), 3);
        assert_eq!(grid_span(None, n, 3), 1);
        assert_eq!(row_span(Some(&json!(9)), n), 6);
        assert_eq!(grid_place(4, &[(1, 1), (1, 1), (2, 1)]), (vec![(0, 0), (0, 1), (0, 2)], 1));
        assert_eq!(grid_place(2, &[(1, 1), (1, 1), (2, 1)]), (vec![(0, 0), (0, 1), (1, 0)], 2));
        // A tall one leaves room beside it; the cursor never goes back to fill a hole before it.
        assert_eq!(grid_place(3, &[(1, 2), (2, 1), (3, 1), (1, 1)]), (vec![(0, 0), (0, 1), (2, 0), (3, 0)], 4));
        assert_eq!(grid_place(3, &[(2, 1), (2, 1)]), (vec![(0, 0), (1, 0)], 2));
        // Columns per class with none for narrow: a narrow grid auto-fits.
        assert_eq!(grid_columns(390.0, Some(&json!({"wide": 4, "medium": 2})), GRID_MIN, None, Some(6)), 2);
        assert_eq!(grid_columns(560.0, Some(&json!({"wide": 4, "medium": 2})), GRID_MIN, None, Some(6)), 2);
    }

    #[test]
    fn tabs_become_segments() {
        let short = ["Open", "Done", "All"];
        assert!(tabs_fit(&short));
        assert!(tabs_as_segments(390.0, &short));
        assert!(!tabs_as_segments(480.0, &short));
        // 5 × (10 × 7 + 22) + 4 = 464.
        let long = ["Everything", "Everything", "Everything", "Everything", "Everything"];
        assert!(!tabs_as_segments(390.0, &long));
    }
}
