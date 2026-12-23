//! The page parts' sizes that are not in the theme, read from the web's CSS
//! (src/design-system/ds.css and the areas' own files, named at each) and
//! held to `scripts/fixtures/page-components.json` and
//! `planning-components.json` by the tests here. Everything the theme has
//! (`T::PAGE_COL`, `T::KV_KEY_W`…) is taken from there.

use gpui::{Pixels, px};

/// `.ds-lrow`: 6 above and below, 8 at the sides, the lead's column of 16.
pub const ROW_PY: Pixels = px(6.);
pub const LROW_LEAD: Pixels = px(16.);
/// The bar of the chosen row (`.ds-lrow--sel::after`), 6 short at each end.
pub const SEL_W: Pixels = px(2.);
/// `.ds-row__main`'s status column.
pub const ROW2_LEAD: Pixels = px(12.);
/// `.ds-sect__tg`'s gap, `.ds-tn__nm`'s.
pub const GAP_6: Pixels = px(6.);

/// `.ds-bar__sep`: 1 by 20.
pub const BAR_SEP_H: Pixels = px(20.);
/// `.ds-stat--lg`'s figure and its line.
pub const STAT_LG: Pixels = px(18.);
pub const STAT_LG_LH: f32 = 1.4;
/// `.ds-stats`: three in a row.
pub const STAT_COLS: u16 = 3;

/// `.ds-tn`: the toggle's column, its chevron, the indent of a level, where
/// each level's guide stands, a department's tint, a row not started.
pub const TREE_TOGGLE: Pixels = px(20.);
pub const TREE_CHEV: Pixels = px(16.);
pub const TREE_INDENT: Pixels = px(16.);
pub const TREE_GUIDE: Pixels = px(9.);
pub const TREE_TINT: f32 = 0.04;
pub const TREE_IDLE: f32 = 0.55;
/// A row of the tree with a line under its name, its hairline with it (the
/// fixture's `measured.treeRow2`); with none `T::LROW_H`.
pub const TREE_ROW2: Pixels = px(46.5);

/// `.ds-mline`: 6 high, its mark 2 wide and 3 out above and below, 24 wide at least.
pub const MLINE_H: Pixels = px(6.);
pub const MLINE_R: Pixels = px(3.);
pub const MLINE_MARK_W: Pixels = px(2.);
pub const MLINE_MARK_OUT: Pixels = px(3.);
pub const MLINE_MIN_W: Pixels = px(24.);

/// `.ds-set`: a value's most, the note row's and the words' gaps.
/// A date and time field in a setting row.
pub const SET_DATE_W: Pixels = px(240.);
pub const SET_VALUE_MAX: Pixels = px(260.);
/// `.ds-set--stack`'s fields: at least this wide before they wrap.
pub const SET_STACK_W: Pixels = px(160.);

/// `.ds-card__ric`: the icons' column of a list card's rows.
pub const CARD_ICON_COL: Pixels = px(18.);

/// `.ds-empty__t`, `__s`: 46ch of Geist, whose 0 is .62 of the size.
pub const EMPTY_CH: f32 = 46.;
pub const CH_SANS: f32 = 0.62;

/// `.ds-pre`: the end it follows from (`END_SLACK`), the pieces it keeps
/// (`max`), the least it is high, the room its Copy takes at the right.
pub const END_SLACK: Pixels = px(24.);
pub const PRE_MAX: usize = 4000;
/// crundi-docker.js 225 (`MAX_LINES`): a log with its bar keeps more.
pub const LOG_MAX: usize = 5000;
pub const PRE_MIN_H: Pixels = px(36.);
pub const PRE_COPY_PAD: Pixels = px(36.);
/// `.ds-kv__r`: 32 at least.
pub const KV_MIN_H: Pixels = px(32.);

/// `.gt-band` (git.css 31): 48 at least; `.gt-band__m`: the line, 4 high and 240 wide.
pub const BAND_SLIM_H: Pixels = px(40.);
pub const BAND_LINE_W: Pixels = px(240.);
pub const BAND_LINE_H: Pixels = px(4.);
/// `.shl-colsplit` (shell.css 534): the handle between two columns.
pub const SPLIT_HANDLE: Pixels = px(6.);
/// `.gt-two` (git.css): the left side at first.
pub const SPLIT_LEFT: Pixels = px(400.);
/// The least each side of a split keeps.
pub const SPLIT_MIN: Pixels = px(240.);

/// `.gd` (git.css 379): a line, the sign's column, the numbers' in a panel.
pub const CODE_ROW: Pixels = px(20.);
pub const CODE_SIGN: Pixels = px(24.);
pub const CODE_SIGN_COMPACT: Pixels = px(16.);
pub const CODE_NO_COMPACT: Pixels = px(32.);
pub const CODE_TAB: usize = 4;
pub const CODE_LINE: f32 = 0.08;
pub const CODE_WORD: f32 = 0.32;
pub const CODE_PICK: f32 = 0.24;
/// A changed word's corners (`.gd-w`), a filter's mark (`.dk-mark`), a drop line's (`.kan-drop`).
pub const R_MARK: Pixels = px(2.);
pub const R_LINE: Pixels = px(1.);

/// `CrundiDS.zoom`: a step of the buttons and the keys, an arrow's.
pub const ZOOM_STEP: f32 = 1.5;
pub const ZOOM_PAN: f32 = 40.;
/// docker.css 112: the log's filter.
pub const LOG_FILTER_W: Pixels = px(280.);
/// `@container ds-view (max-width: 559px)`: under it a place is a narrow one
/// (the log's filter takes the bar, a bar's search folds, media is three across).
pub const SEARCH_MIN: Pixels = px(120.);
pub const NARROW: Pixels = px(560.);
/// `.ds-pre__t`: a line of 12 at 1.5.
pub const LOG_ROW: Pixels = px(18.);
/// crundi-services.js 77 (`spark`): the line beside a figure's words, and in a
/// row of facts (services.css 35).
pub const FIG_SPARK_W: Pixels = px(48.);
pub const FIG_SPARK_H: Pixels = px(12.);
/// Docker's chart: how high, how many samples across, and its middle's dashes.
pub const CHART_H: Pixels = px(60.);
pub const CHART_SAMPLES: usize = 90;
pub const CHART_DASH: [Pixels; 2] = [px(3.), px(4.)];
pub const FIG_WIDE_W: Pixels = px(160.);
pub const FIG_WIDE_H: Pixels = px(20.);
/// The room over a figure's highest (`maxOf(…) * 1.25`).
pub const FIG_HEAD: f32 = 1.25;
/// files.css 156 (`.fl-zoom__n`): the percentage's column.
pub const ZOOM_PCT_W: Pixels = px(56.);
/// `CrundiDS.zoom`: the wheel's share a pixel, with Ctrl (a pinch), a line's
/// pixels (Chromium's), the most it grows (of its own size, and at least).
pub const ZOOM_WHEEL: f32 = 0.002;
pub const ZOOM_WHEEL_CTRL: f32 = 0.01;
pub const ZOOM_LINE: f32 = 40.;
pub const ZOOM_MAX: f32 = 8.;
/// media.css 21 (`.md-grid`): a tile's least; browsers.css 24 (`.br-grid`).
pub const TILE_MIN: Pixels = px(160.);
/// Media's grid under 560: this many across.
pub const TILE_NARROW_COLS: usize = 3;
pub const TILE_WIDE_MIN: Pixels = px(300.);
pub const TILE_WIDE_MAX_W: Pixels = px(1320.);
pub const TILE_WIDE_COLS: usize = 3;

/// A CSS `ch` of Geist Mono: its 0 is .6 of the size.
pub const CH_MONO: f32 = 0.6;

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crundi_theme::T;
    use serde_json::Value;

    /// A fixture shared with the web and Android.
    pub(crate) fn fixture(name: &str) -> Value {
        let p = format!("{}/../../../scripts/fixtures/{name}.json", env!("CARGO_MANIFEST_DIR"));
        serde_json::from_str(&std::fs::read_to_string(&p).expect(&p)).expect("a fixture is JSON")
    }

    /// Each value of a fixture's group against ours.
    fn hold(group: &Value, name: &str, ours: &[(&str, f32)]) {
        for (k, v) in ours {
            let want = group[*k].as_f64().unwrap_or_else(|| panic!("{name}.{k} is not a number")) as f32;
            assert!((want - v).abs() < 0.001, "{name}.{k}: the fixture says {want}, here {v}");
        }
    }
    fn p(v: Pixels) -> f32 { f32::from(v) }

    #[core::prelude::v1::test]
    fn the_page_parts_have_the_fixtures_sizes() {
        let f = fixture("page-components");
        hold(&f["page"], "page", &[("maxW", p(T::PAGE_COL)), ("formW", p(T::PAGE_COL_FORM)), ("pad", p(T::S_4)), ("sectionGap", p(T::S_6)), ("footPadY", p(T::S_3))]);
        hold(&f["bar"], "bar", &[("h", p(T::H_ROW))]);
        hold(&f["columns"], "columns", &[("from", p(T::COLS_MIN)), ("list", p(T::COLS_LIST)), ("nav", p(T::COLS_NAV)), ("listPad", p(T::S_2))]);
        hold(&f["set"], "set", &[("minH", p(T::H_ROW)), ("padY", p(T::S_2)), ("padX", p(T::S_3)), ("stackPad", p(T::S_3)), ("gapX", p(T::S_4)), ("gapStack", p(T::S_2)),
            ("lineGap", p(T::S_05)), ("label", p(T::TX)), ("desc", p(T::TX_DESC)), ("error", p(T::TX_META)), ("value", p(T::TX)), ("chev", p(T::IC)), ("controlW", p(T::SET_CTL_W)), ("offAlpha", T::O_OFF)]);
        hold(&f["empty"], "empty", &[("icon", p(T::IC_EMPTY)), ("iconGap", p(T::S_2)), ("title", p(T::TX)), ("body", p(T::TX_DESC)), ("bodyGap", p(T::S_1)), ("actionGap", p(T::S_4)), ("pad", p(T::S_6)), ("between", p(T::S_2))]);
        hold(&f["alert"], "alert", &[("icon", p(T::IC)), ("text", p(T::TX_DESC)), ("padY", p(ROW_PY)), ("padX", p(T::S_2)), ("gap", p(T::S_2)), ("radius", p(T::R_CTL))]);
        hold(&f["output"], "output", &[("text", p(T::TX_META)), ("line", p(LOG_ROW) / p(T::TX_META)), ("padY", p(T::S_2)), ("padX", p(T::S_3)), ("maxH", p(T::PRE_MAX_H)), ("radius", p(T::R_CTL)),
            ("copy", p(T::ICON_BTN_ROW)), ("copyInset", p(T::S_1)), ("endSlack", p(END_SLACK))]);
        hold(&f["keyValue"], "keyValue", &[("minH", p(KV_MIN_H)), ("padY", p(ROW_PY)), ("padX", p(T::S_3)), ("keyW", p(T::KV_KEY_W)), ("gap", p(T::S_3)), ("key", p(T::TX_DESC)), ("value", p(T::TX_DESC)), ("copy", p(T::ICON_BTN_ROW))]);
    }

    #[core::prelude::v1::test]
    fn the_planning_parts_have_the_fixtures_sizes() {
        let f = fixture("planning-components");
        hold(&f["lrow"], "lrow", &[("lead", p(LROW_LEAD)), ("gapX", p(T::S_3)), ("padY", p(ROW_PY)), ("padX", p(T::S_2)), ("minH", p(T::LROW_H)), ("radius", p(T::R_CTL)), ("leadIcon", p(T::IC)),
            ("dot", p(T::DOT_DS)), ("idGap", p(T::S_2)), ("selBar", p(SEL_W)), ("name", p(T::TX)), ("id", p(T::TX_META)), ("sub", p(T::TX_META)), ("rt", p(T::TX_META))]);
        hold(&f["sect"], "sect", &[("h", p(T::H_CTL)), ("chev", p(T::IC_CHEV)), ("below", p(T::S_2)), ("text", p(T::TX_META))]);
        hold(&f["bar"], "bar", &[("h", p(T::H_ROW)), ("padStart", p(T::S_4)), ("padEnd", p(T::S_3)), ("gap", p(T::S_3)), ("crumbIcon", p(T::IC_TAB)), ("crumbGap", p(T::S_2)), ("crumbText", p(T::TX)),
            ("metaGap", p(T::S_4)), ("metaText", p(T::TX_META)), ("sepH", p(BAR_SEP_H))]);
        hold(&f["stat"], "stat", &[("padY", p(T::S_2)), ("padX", p(T::S_3)), ("radius", p(T::R_CTL)), ("key", p(T::TX_META)), ("value", p(T::TX)), ("valueLg", p(STAT_LG)), ("of", p(T::TX_META)), ("gap", p(T::S_2)), ("columns", STAT_COLS as f32)]);
        hold(&f["tree"], "tree", &[("rowMin", p(T::LROW_H)), ("padY", p(T::S_1)), ("padX", p(T::S_05)), ("toggle", p(TREE_TOGGLE)), ("chev", p(TREE_CHEV)), ("gap", p(T::S_2)), ("icon", p(T::IC)), ("iconGap", p(GAP_6)),
            ("kindGap", p(GAP_6)), ("name", p(T::TX)), ("kind", p(T::TX_DESC)), ("sub", p(T::TX_META)), ("rt", p(T::TX_DESC)), ("indent", p(TREE_INDENT)), ("deptTint", TREE_TINT), ("idleAlpha", TREE_IDLE)]);
        for (i, g) in f["tree"]["guides"].as_array().unwrap().iter().enumerate() { assert_eq!(g.as_f64().unwrap() as f32, p(TREE_GUIDE + TREE_INDENT * i as f32)); }
        assert_eq!(f["measured"]["treeRow2"]["desktop"].as_f64().unwrap() as f32, p(TREE_ROW2));
        hold(&f["listCard"], "listCard", &[("head", p(T::H_FIELD)), ("padX", p(T::S_3)), ("headText", p(T::TX)), ("rowMin", p(T::H_ROW)), ("rowIcon", p(CARD_ICON_COL)), ("rowGap", p(T::S_2)), ("rowPadY", p(ROW_PY))]);
        hold(&f["mline"], "mline", &[("h", p(MLINE_H)), ("radius", p(MLINE_R)), ("markW", p(MLINE_MARK_W)), ("markOut", p(MLINE_MARK_OUT)), ("segGap", p(T::S_05))]);
        hold(&f["issues"], "issues", &[("h", p(T::H_SM)), ("padX", p(T::S_2)), ("radius", p(T::R_CTL)), ("text", p(T::TX_META)), ("icon", p(T::IC_ROW)), ("groupGap", p(T::S_2)), ("partGap", p(T::S_1))]);
    }
}
