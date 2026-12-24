//! The one constant theme: the design system's tokens (docs/design-system.md,
//! "Foundations" and "Tokens and migration"; the web's one :root block in
//! src/webapp-html.js, Android's DsColors / DsType / DsDimens), as named
//! values on `T`. Screens never type a number; they take it from here. The
//! same tokens reach gpui-component's own controls as a registered theme
//! (`init`), for light and dark alike, so no library default shows.
//!
//! The names of before (bg, border, text_muted, red, R_CONTROL…) are aliases
//! of the new values, marked OLD, so every screen still compiles and already
//! wears the new palette; they go in phase 8's last delivery.
//!
//! Also here: Geist and Geist Mono (bundled), and Crundi's icon set (`Ico`,
//! generated from the web's ICON_PATHS by tools/gen-icons.mjs; the lucide
//! IconNames the screens use are drawn as their Crundi twins).
//!
//! An area adds a named structural size in its own section at the end of `T`
//! (AREAS.md).

use gpui::{hsla, px, rgb, rgba, App, FontWeight, Hsla, Pixels};

pub use gpui_kit_assets::IconName;

mod icons;
pub use icons::{Ico, ICO_DIR, LUCIDE, LUCIDE_KEPT};

impl gpui_kit_assets::IconNamed for Ico {
    fn path(self) -> gpui::SharedString { format!("{ICO_DIR}{}.svg", self.name()).into() }
}

// `.child(Ico::Check)`, as IconName: the text's size and colour.
impl gpui::RenderOnce for Ico {
    fn render(self, window: &mut gpui::Window, _: &mut App) -> impl gpui::IntoElement {
        use gpui::Styled as _;
        let ts = window.text_style();
        gpui::svg().path(gpui_kit_assets::IconNamed::path(self)).flex_shrink_0().size(ts.font_size.to_pixels(window.rem_size())).text_color(ts.color)
    }
}

/// The SVG served at an asset path: a Crundi icon by its own path, or in place
/// of the lucide one a screen asks for (`LUCIDE`).
fn crundi_svg(path: &str) -> Option<&'static str> {
    if let Some(name) = path.strip_prefix(ICO_DIR).and_then(|p| p.strip_suffix(".svg")) { return Ico::from_name(name).map(Ico::svg); }
    LUCIDE.iter().find(|(p, _)| *p == path).map(|(_, i)| i.svg())
}

/// The client's asset source: the icon catalog, and the two fonts gpui's SVG
/// renderer asks for by path (IBM Plex Sans and Lilex, OFL, as Zed ships
/// them). They are compiled in, so every package (the .deb, the Windows
/// installer) carries them and an SVG's text never logs "could not find asset".
pub struct AllAssets;

/// The fonts gpui's SVG renderer loads through the asset source.
pub const SVG_FONTS: &[(&str, &[u8])] = &[
    ("fonts/ibm-plex-sans/IBMPlexSans-Regular.ttf", include_bytes!("../assets/fonts/ibm-plex-sans/IBMPlexSans-Regular.ttf")),
    ("fonts/lilex/Lilex-Regular.ttf", include_bytes!("../assets/fonts/lilex/Lilex-Regular.ttf")),
];

impl gpui::AssetSource for AllAssets {
    fn load(&self, path: &str) -> gpui::Result<Option<std::borrow::Cow<'static, [u8]>>> {
        if let Some((_, data)) = SVG_FONTS.iter().find(|(p, _)| *p == path) {
            return Ok(Some(std::borrow::Cow::Borrowed(*data)));
        }
        if let Some(svg) = crundi_svg(path) { return Ok(Some(std::borrow::Cow::Borrowed(svg.as_bytes()))); }
        gpui_kit_assets::AllAssets.load(path)
    }

    fn list(&self, path: &str) -> gpui::Result<Vec<gpui::SharedString>> {
        let mut all = gpui_kit_assets::AllAssets.list(path)?;
        all.extend(SVG_FONTS.iter().filter(|(p, _)| p.starts_with(path)).map(|(p, _)| (*p).into()));
        all.extend(Ico::ALL.iter().map(|i| gpui::SharedString::from(format!("{ICO_DIR}{}.svg", i.name()))).filter(|p| p.starts_with(path)));
        Ok(all)
    }
}

/// The tokens.
pub struct T;

#[allow(dead_code)]
impl T {
    // ═══ The design system (docs/design-system.md, "Tokens and migration";
    // the web's one :root block in src/webapp-html.js). New code takes these. ═══

    // ─── Colour ───
    /// App floor, full-screen chat, diff background.
    pub fn bg0() -> Hsla { rgb(0x0e0f11).into() }
    /// Panels, the rail, docked side panels.
    pub fn bg1() -> Hsla { rgb(0x141518).into() }
    /// Raised: cards, inputs, the parked card, menus.
    pub fn bg2() -> Hsla { rgb(0x1a1b1f).into() }
    /// Hover, active tab, selected menu item, your message bubble.
    pub fn bg3() -> Hsla { rgb(0x212226).into() }
    /// Hairline borders and dividers (rgba(230,232,238,.07)).
    pub fn line() -> Hsla { rgba(0xe6e8ee12).into() }
    /// Borders on controls and the focused panel (rgba(230,232,238,.12)).
    pub fn line_2() -> Hsla { rgba(0xe6e8ee1f).into() }
    /// Primary text, and the primary button's fill.
    pub fn t1() -> Hsla { rgb(0xe7e8eb).into() }
    /// Secondary text, descriptions.
    pub fn t2() -> Hsla { rgb(0xa2a4ac).into() }
    /// Muted: meta, counts, idle icons, placeholders.
    pub fn t3() -> Hsla { rgb(0x6b6e77).into() }
    /// Focus ring, the current selection, selected text (at 30%). Never a button fill.
    pub fn accent() -> Hsla { rgb(0x8b8ef5).into() }
    /// Running, passed, added lines.
    pub fn ok() -> Hsla { rgb(0x5fb98a).into() }
    /// Waiting, a long conversation.
    pub fn warn() -> Hsla { rgb(0xd6a24a).into() }
    /// Failed, removed lines, recording, destructive actions.
    pub fn bad() -> Hsla { rgb(0xd0736c).into() }
    pub fn ok_dim() -> Hsla { rgba(0x5fb98a24).into() }
    pub fn warn_dim() -> Hsla { rgba(0xd6a24a24).into() }
    pub fn bad_dim() -> Hsla { rgba(0xd0736c24).into() }
    /// The mark only.
    pub fn brand_1() -> Hsla { rgb(0x818cf8).into() }
    pub fn brand_2() -> Hsla { rgb(0x4f46e5).into() }
    pub fn brand_warm() -> Hsla { rgb(0xfbbf24).into() }
    /// Cru's field and the mark; cru_listen is also the plan pill's planning dot.
    pub fn cru_listen() -> Hsla { rgb(0x38bdf8).into() }
    pub fn cru_think() -> Hsla { rgb(0xc084fc).into() }
    pub fn cru_speak() -> Hsla { rgb(0x10b981).into() }
    /// Chart series and pie slices, the Git graph's lanes, an open file's
    /// code, in this order; nowhere else (never chrome, never a status).
    pub const SERIES: [u32; 8] = [0x68b2ef, 0xe5955d, 0x52bfb9, 0xe38ab5, 0xb699eb, 0xc0aa54, 0x7dbd7f, 0xe39096];
    /// Series `i` (0-based, wrapping).
    pub fn series(i: usize) -> Hsla { rgb(Self::SERIES[i % 8]).into() }
    /// Under a phone sheet and a dialog (rgba(0,0,0,.55)).
    /// The primary button's hover (#fff).
    pub fn white() -> Hsla { rgb(0xffffff).into() }
    /// Selected text: the accent at 30% behind the characters.
    /// A floating layer's shadow (0 12px 32px rgba(0,0,0,.45)): menus, toasts, dialogs.
    pub fn shadow_float() -> Vec<gpui::BoxShadow> {
        vec![gpui::BoxShadow { color: gpui::hsla(0., 0., 0., 0.45), offset: gpui::point(px(0.), px(12.)), blur_radius: px(32.), spread_radius: px(0.), inset: false }]
    }
    /// Cru floating: the one large shadow (0 18px 60px rgba(0,0,0,.6)).
    pub fn shadow_cru() -> Vec<gpui::BoxShadow> {
        vec![gpui::BoxShadow { color: gpui::hsla(0., 0., 0., 0.6), offset: gpui::point(px(0.), px(18.)), blur_radius: px(60.), spread_radius: px(0.), inset: false }]
    }
    /// The over-pace colour's two ends (Usage pacing: amber just ahead, `bad` at 25 points).
    pub fn pace_amber() -> Hsla { rgb(0xf59e0b).into() }

    // ─── Spacing: the 4 px grid (2 inside small controls) ───
    pub const S_05: Pixels = px(2.);
    pub const S_1: Pixels = px(4.);
    pub const S_2: Pixels = px(8.);
    pub const S_3: Pixels = px(12.);
    pub const S_4: Pixels = px(16.);
    pub const S_5: Pixels = px(20.);
    pub const S_6: Pixels = px(24.);
    pub const S_8: Pixels = px(32.);

    // ─── The five control heights ───
    /// A pill, a segment, a row's icon button.
    pub const H_PILL: Pixels = px(24.);
    /// A small button, an icon button, a tab, the side panel's field.
    pub const H_SM: Pixels = px(28.);
    /// A button, a form's field, a select, a row.
    pub const H_CTL: Pixels = px(32.);
    /// The text field and the composer.
    pub const H_FIELD: Pixels = px(40.);
    /// A bar, a setting row, a phone row.
    pub const H_ROW: Pixels = px(48.);

    // ─── Radii: inner = outer − padding, never under 4 ───
    pub const R_CTL: Pixels = px(8.);
    pub const R_CARD: Pixels = px(12.);
    pub const R_PANEL: Pixels = px(12.);
    pub const R_SHEET: Pixels = px(16.);
    /// A pill, a segment's item, a menu's item (12 less its 6 padding).
    pub const R_ITEM: Pixels = px(6.);
    /// A keycap, a tag, a checkbox.
    pub const R_KEY: Pixels = px(4.);

    // ─── Type: Geist and Geist Mono (bundled) ───
    /// Body, labels, buttons (13 / 1.5; 500 for names and buttons).
    pub const TX: Pixels = px(13.);
    pub const LH: f32 = 1.5;
    /// Descriptions, card text (12.5 / 1.55).
    pub const TX_DESC: Pixels = px(12.5);
    pub const LH_DESC: f32 = 1.55;
    /// Meta, counts, hints (12 / 1.5).
    pub const TX_META: Pixels = px(12.);
    /// Small meta (day markers, keycaps): mono 11 / 1, 500.
    pub const TX_SMALL: Pixels = px(11.);
    /// A dialog's title (14 / 500), the phone's body.
    pub const TX_TITLE: Pixels = px(14.);
    /// The phone bar's title (15 / 500).
    pub const TX_BAR: Pixels = px(15.);
    /// The count badge's figures (mono 10).
    pub const TX_COUNT: Pixels = px(10.);
    pub const W_400: FontWeight = FontWeight(400.);
    pub const W_500: FontWeight = FontWeight(500.);
    /// Rare.
    pub const W_600: FontWeight = FontWeight(600.);
    pub const SANS: &'static str = "Geist";
    pub const MONO_DS: &'static str = "Geist Mono";

    // ─── Icons: 14 in buttons, 15 in tabs, 13 in rows, 20 for an empty state ───
    pub const IC: Pixels = px(14.);
    pub const IC_TAB: Pixels = px(15.);
    pub const IC_ROW: Pixels = px(13.);
    pub const IC_CHEV: Pixels = px(12.);
    pub const IC_EMPTY: Pixels = px(20.);

    // ─── Motion: one curve, 120 ms feedback, 180 ms entering ───
    pub const FAST: std::time::Duration = std::time::Duration::from_millis(120);
    pub const ENTER: std::time::Duration = std::time::Duration::from_millis(180);
    /// The one curve's control points: cubic-bezier(.2,.7,.2,1).
    pub const EASE: [f32; 4] = [0.2, 0.7, 0.2, 1.0];
    /// The one curve at `t` in 0..1 (an Animation's easing: `.with_easing(T::ease)`).
    pub fn ease(t: f32) -> f32 { let [a, b, c, d] = Self::EASE; cubic_bezier(a, b, c, d, t) }

    // ─── Floating layers and the page frame ───
    /// A menu: at least this wide; a select's list at most this high.
    pub const MENU_W: Pixels = px(240.);
    pub const MENU_MAX_H: Pixels = px(320.);
    /// A question dialog, a form dialog, a wide one.
    pub const ASK_W: Pixels = px(440.);
    pub const FORM_W: Pixels = px(560.);
    pub const FORM_W_WIDE: Pixels = px(680.);
    /// The page's column: at most 880 (a form 720).
    pub const PAGE_COL: Pixels = px(880.);
    pub const PAGE_COL_FORM: Pixels = px(720.);
    /// Two columns: the list 300 (a page's own navigation 240), both from 760 of their own width.
    pub const COLS_LIST: Pixels = px(300.);
    pub const COLS_NAV: Pixels = px(240.);
    /// A wider list (Services', Workers': `flex-basis: 340px`).
    pub const COLS_WIDE: Pixels = px(340.);
    pub const COLS_MIN: Pixels = px(760.);
    /// A list row (44), a setting row's select (200), the search in a bar (220).
    pub const LROW_H: Pixels = px(44.);
    pub const SET_CTL_W: Pixels = px(200.);
    pub const SEARCH_W: Pixels = px(220.);
    /// The key and value list's key column.
    pub const KV_KEY_W: Pixels = px(140.);
    /// Output at most 320 high.
    pub const PRE_MAX_H: Pixels = px(320.);
    /// The switch (36 × 22, knob 16).
    pub const SWITCH_W: Pixels = px(36.);
    pub const SWITCH_H: Pixels = px(22.);
    pub const SWITCH_KNOB: Pixels = px(16.);
    /// The checkbox (16, its tick 12).
    pub const CHECKBOX: Pixels = px(16.);
    /// The status dot (6; 8 with its ring on the rail), the count badge (16).
    pub const DOT_DS: Pixels = px(6.);
    pub const DOT_RAIL: Pixels = px(8.);
    pub const COUNT: Pixels = px(16.);
    /// The split button's halves (Send 28 + the chevron 22).
    pub const SPLIT_MORE: Pixels = px(22.);
    /// The date picker's cells (32), the time picker's column (112) and its height (216).
    pub const WHEN_CELL: Pixels = px(32.);
    pub const WHEN_TIME_W: Pixels = px(112.);
    pub const WHEN_COLS_H: Pixels = px(216.);
    /// The spinner (12, a 1.5 ring), turning once in 0.9 s.
    pub const SPIN: Pixels = px(12.);
    /// The live dot's slow pulse (1.6 s).
    pub const LIVE_MS: u64 = 1600;
    /// Pressed buttons scale to this.
    pub const PRESS_SCALE: f32 = 0.98;
    /// Disabled controls at this.
    pub const O_OFF: f32 = 0.4;

    // ─── The shell's controls (docs/build/redesign-8.md 6.3; ds.css) ───
    /// The pacing meter: the week's track 112 (7 segments), five hours' 80
    /// (5), 12 high; a segment 6 high, radius 2, 2 apart; the tick 2 × 12;
    /// the figure at least 4ch of the mono 12 (Geist Mono's 0.6 em: 29).
    pub const METER_W7: Pixels = px(112.);
    pub const METER_W5: Pixels = px(80.);
    pub const METER_TRACK_H: Pixels = px(12.);
    pub const METER_SEG_H: Pixels = px(6.);
    pub const METER_SEG_R: Pixels = px(2.);
    pub const METER_TICK_W: Pixels = px(2.);
    pub const METER_V_W: Pixels = px(29.);
    /// The phone's pair (ds-meters--compact): the two stacked in 44, each row
    /// 16 high and 6 apart inside, a 16 mono label, a 72 track 9 high with
    /// 5-high segments, the figure 24 at least.
    pub const METER_C_H: Pixels = px(44.);
    pub const METER_C_ROW: Pixels = px(16.);
    pub const METER_C_GAP: Pixels = px(6.);
    pub const METER_C_S_W: Pixels = px(16.);
    pub const METER_C_W: Pixels = px(72.);
    pub const METER_C_TRACK_H: Pixels = px(9.);
    pub const METER_C_SEG_H: Pixels = px(5.);
    pub const METER_C_V_W: Pixels = px(24.);
    pub const METER_C_STALE: Pixels = px(6.);
    /// The phone pair's label and figure: mono 10.
    pub const METER_C_TX: Pixels = px(10.);
    /// The project picture: 16, 24, 36 and 64, radius 4, 6, 10 and 16, its
    /// letters mono 8, 10, 11 and 20; in a rail item 34, radius 9.
    pub const PIC_16: Pixels = px(16.);
    pub const PIC_24: Pixels = px(24.);
    pub const PIC_36: Pixels = px(36.);
    pub const PIC_64: Pixels = px(64.);
    pub const PIC_R_16: Pixels = px(4.);
    pub const PIC_R_24: Pixels = px(6.);
    pub const PIC_R_36: Pixels = px(10.);
    pub const PIC_R_64: Pixels = px(16.);
    pub const PIC_TX_16: Pixels = px(8.);
    pub const PIC_TX_24: Pixels = px(10.);
    pub const PIC_TX_36: Pixels = px(11.);
    pub const PIC_TX_64: Pixels = px(20.);
    pub const PIC_RAIL: Pixels = px(34.);
    pub const PIC_R_RAIL: Pixels = px(9.);
    /// The rail: 56 wide, its items 36 (radius 10), 4 apart, 8 in at the
    /// ends; the selected bar 2 × 20, 10 left of the item, 7 down; the foot's
    /// icons 18, the add icon 16.
    pub const RAIL_W: Pixels = px(56.);
    /// 1 in at its left, so the 36 squares sit at 10 as the web rounds 9.5 (rail_item::rail).
    pub const RAIL_PL: Pixels = px(1.);
    pub const RAIL_IT: Pixels = px(36.);
    pub const RAIL_R: Pixels = px(10.);
    pub const RAIL_BAR_W: Pixels = px(2.);
    pub const RAIL_BAR_H: Pixels = px(20.);
    pub const RAIL_BAR_X: Pixels = px(10.);
    pub const RAIL_BAR_Y: Pixels = px(7.);
    pub const RAIL_FOOT_IC: Pixels = px(18.);
    pub const RAIL_ADD_IC: Pixels = px(16.);
    /// The panel header: 40 high, 12 in on the left, 4 on the right; its
    /// mark 12. It folds by the panel's width: the kind under 520, every
    /// tool but "…" and Close under 360.
    pub const PH_H: Pixels = px(40.);
    pub const PH_MARK: Pixels = px(12.);
    pub const PH_FOLD_KIND: Pixels = px(520.);
    pub const PH_FOLD_TOOLS: Pixels = px(360.);
    /// A chat's own folds (Web chat, Q13): Text size, Pin and Full screen
    /// under 591, the kind under 531, the state's word under 496, Secrets
    /// under 439.
    pub const PH_CHAT_FOLD_SIZE: f32 = 591.;
    pub const PH_CHAT_FOLD_KIND: f32 = 531.;
    pub const PH_CHAT_FOLD_WORD: f32 = 496.;
    pub const PH_CHAT_FOLD_SECRETS: f32 = 439.;
    /// Full screen: a chat's column at most 820, centred (Panels).
    pub const FULL_CHAT_W: Pixels = px(820.);
    /// The log's column (the web's `.cc-log` rows): 820 of text and the
    /// rows' 16 either side, centred in a wider pane.
    pub const LOG_COL_W: Pixels = px(852.);
    /// A question's card (`.cc-q`): 20 in, radius 16; its title 20/600 at
    /// 1.3; a choice's row 56 high, its key 32 square (14 mono); the label
    /// 16/500 at 1.4, its words 14 at 1.45; a preview and a note 44 in.
    pub const Q_PAD: Pixels = px(20.);
    pub const Q_TITLE: Pixels = px(20.);
    pub const Q_ROW_H: Pixels = px(56.);
    pub const Q_KEY: Pixels = px(32.);
    pub const Q_LABEL: Pixels = px(16.);
    pub const Q_DESC: Pixels = px(14.);
    pub const Q_INDENT: Pixels = px(44.);
    /// A PC command's output (`.cc-wj__log`): at most 220 high, following its end.
    pub const WJ_LOG_H: Pixels = px(220.);
    /// A card's output box (`.cc-card__pre`): twelve lines of 1.5 and its 8 above and below.
    pub const CARD_PRE_LINES: f32 = 12.;
    /// The homepool card's daily cap field (`.cc-hp__cap`): at most 240.
    pub const HP_CAP_W: Pixels = px(240.);
    /// Inline code in Claude's text (`.cc-assistant code`): 1 above and below, 4 either side (radius `R_KEY`).
    pub const CODE_PAD_Y: Pixels = px(1.);
    pub const CODE_PAD_X: Pixels = px(2.);
    /// The pages before the app (sign-in, around.css `ar-`): a column 360 wide.
    pub const AR_COL: Pixels = px(360.);

    // ─── The chat panel's controls (redesign-8-2.md 3.6, N3; ds.css phase 3 and 4) ───
    /// Context meter (`.ds-ctx`): a 40 × 4 bar (48 in a sheet row), radius 2;
    /// the auto-compact tick 2 × 10, 3 over the bar; 6 to its figure.
    pub const CTX_BAR_W: Pixels = px(40.);
    pub const CTX_BAR_W_LONG: Pixels = px(48.);
    pub const CTX_BAR_H: Pixels = px(4.);
    pub const CTX_TICK_H: Pixels = px(10.);
    pub const GAP_6: Pixels = px(6.);
    /// A tick's width, both meters'.
    pub const TICK_W: Pixels = px(2.);
    /// Token gauge (`.ds-gauge`): cells 10 high, 2 apart, radius 1.5; ticks
    /// 2 × 14, 2 over and under the cells.
    pub const GAUGE_CELL_H: Pixels = px(10.);
    pub const GAUGE_CELL_R: Pixels = px(1.5);
    pub const GAUGE_TICK_H: Pixels = px(14.);
    /// Wait line (`.ds-wait`): the dot in a 16 ring, 1.5 wide, `warn` at 40%.
    pub const WAIT_RING: Pixels = px(16.);
    pub const WAIT_RING_W: Pixels = px(1.5);
    /// Recorder (`.ds-rec`): 40 high, an 8 dot, five bars 2 wide, 4 to 16 high.
    pub const REC_DOT: Pixels = px(8.);
    pub const REC_BAR_W: Pixels = px(2.);
    pub const REC_BAR_H: Pixels = px(16.);
    /// Popover (`.ds-pop`): 240 to 392 wide, 6 in.
    pub const POP_MAX_W: Pixels = px(392.);
    pub const POP_MIN_W: Pixels = px(240.);
    /// Four figures of mono 12 (`min-width: 4ch`): an upload's share, the recorder's time.
    pub const MONO_4CH: Pixels = px(29.);
    /// Chat icon (`.ds-chic`): 13 (a chip, the jump list), 15 (a header), 20.
    pub const CHIC_13: Pixels = px(13.);
    pub const CHIC_15: Pixels = px(15.);
    pub const CHIC_20: Pixels = px(20.);
    /// Diff (`.cc-diff`): radius 10, its body at most 420 high, the gutter 12;
    /// over 400 lines "Show all".
    pub const R_DIFF: Pixels = px(10.);
    pub const DIFF_MAX_H: Pixels = px(420.);
    /// An opened step's input and its result scroll past this (.cc-tdetail__in/out max-height).
    pub const TDETAIL_MAX_H: Pixels = px(340.);
    /// An opened thought scrolls past this (`.cc-think-body` max-height).
    pub const THINK_MAX_H: Pixels = px(320.);
    pub const DIFF_GUTTER: Pixels = px(12.);
    /// Upload row (`.cc-up`): 24 high, its bar at least 40, 4 high.
    pub const UP_ROW_H: Pixels = px(24.);
    pub const UP_BAR_MIN: Pixels = px(40.);
    /// Parked card and peek strip: the column at most 820, the strip 32 high;
    /// the card folds under 330 and 210 of the pane's height.
    pub const PK_STRIP_H: Pixels = px(32.);
    /// The parked card's folds: a pane at most this high (the web's
    /// `@container ds-pk (max-height: 329px)` and `209px`).
    pub const PK_FOLD_SHORT: f32 = 329.;
    pub const PK_FOLD_TINY: f32 = 209.;
    /// The card's and the strip's widest (`max-width: 820px`).
    pub const PK_MAX_W: Pixels = px(820.);
    /// A line that shows whole or not at all (the when, the hint): 18.
    pub const PK_LINE_H: Pixels = px(18.);
    /// What is behind a parked card (`.ds-pk-log`): at 45%, its last 48
    /// fading to the panel's ground.
    pub const PK_BEHIND: f32 = 0.45;
    pub const PK_FADE_H: Pixels = px(48.);
    /// The still ghost lines until it is there (`.pk-ghost`): 10 high, round 5,
    /// 92%, 64% and 78% wide.
    pub const PK_GHOST_H: Pixels = px(10.);
    pub const PK_GHOST_R: Pixels = px(5.);
    /// The resume chooser's rows (`.shl-cr__row`): the icon 14 in a 16 slot.
    pub const CR_LEAD: Pixels = px(16.);
    pub const CR_IC: Pixels = px(14.);
    /// The chooser's dialog: 560 wide.
    pub const CR_W: Pixels = px(560.);
    /// The resume chooser's top, a share of the window down (the web's 15vh).
    pub const CR_TOP: f32 = 0.15;
    /// A parked terminal's last screen: the terminal's lines (1.2).
    pub const PK_SCREEN_LH: f32 = 1.2;
    /// The six chat icon tints, for a colour the person chose (O8).
    pub fn tint(name: &str) -> Option<Hsla> {
        let c = match name.to_ascii_lowercase().as_str() {
            "indigo" | "#8b8ef5" => 0x8b8ef5, "sky" | "#38bdf8" => 0x38bdf8, "violet" | "#c084fc" => 0xc084fc,
            "teal" | "#2dd4bf" => 0x2dd4bf, "rose" | "#f472b6" => 0xf472b6, "slate" | "#a2a4ac" => 0xa2a4ac,
            _ => return None,
        };
        Some(rgb(c).into())
    }
    /// A diff's added and removed lines' ground: `ok` and `bad` at 8%.
    pub fn ok_8() -> Hsla { Self::ok().opacity(0.08) }
    pub fn bad_8() -> Hsla { Self::bad().opacity(0.08) }
    /// The wait line's ring: `warn` at 40%.
    pub fn warn_40() -> Hsla { Self::warn().opacity(0.4) }
    /// The split button's line between its halves (`rgba(0,0,0,.15)`).
    pub fn split_line() -> Hsla { hsla(0., 0., 0., 0.15) }
    /// The jump list: 560 wide, 56 from the window's top, 80 less than the
    /// window at most; its list at most 60% of the window; a row's lead in a
    /// 16 box; the meta at most 45% of the row.
    pub const JUMP_W: Pixels = px(560.);
    pub const JUMP_TOP: Pixels = px(56.);
    pub const JUMP_ROOM: Pixels = px(80.);
    pub const JUMP_LIST: f32 = 0.6;
    pub const JUMP_LEAD: Pixels = px(16.);
    pub const JUMP_META: f32 = 0.45;
    /// The crop view: the stage 240, the frame 16 in; the range's track 4,
    /// its knob 16.
    pub const CROP_STAGE: Pixels = px(240.);
    pub const CROP_FRAME_IN: Pixels = px(16.);
    pub const RANGE_TRACK: Pixels = px(4.);
    pub const RANGE_KNOB: Pixels = px(16.);
    /// The crop's hint led by the move icon (Icon…'s .shl-icon__hint): the icon 13, 6 before the words.
    pub const CROP_HINT_IC: Pixels = px(13.);
    pub const CROP_HINT_GAP: Pixels = px(6.);
    /// Icon… (.shl-sheet--dialog): 400 wide, padded 8 at the top and sides and 16 below.
    pub const ICON_DLG_W: Pixels = px(400.);
    /// The reconnect line: 2 high; the busy sweep (30% wide) crosses in
    /// 1.4 s while it lasts; back, it fades once in 1.6 s.
    pub const RECONN_H: Pixels = px(2.);
    pub const RECONN_SWEEP: f32 = 0.3;
    pub const RECONN_SWEEP_MS: u64 = 1400;
    pub const RECONN_BACK_MS: u64 = 1600;
    /// The Cru mark's button: a 36 square, radius 10, the head 26; its unheard
    /// dot 6, 4 in from the top right, ringed 2.
    pub const MARK_BTN: Pixels = px(36.);
    pub const MARK_HEAD: Pixels = px(26.);
    /// The shell's sizes (shell.css, the custom properties on .shl-app): the
    /// top bar 44 (48 on the phone), the rail 56, the tab strip 40, a panel's
    /// header 40, the phone's strip 44 and its nav 60.
    pub const SHL_TOP: Pixels = px(44.);
    pub const SHL_TOP_PHONE: Pixels = px(48.);
    pub const SHL_RAIL: Pixels = Self::RAIL_W;
    pub const SHL_TABS: Pixels = px(40.);
    /// The notices' strip (.shl-notices): one line from 720 wide, at most that wide.
    pub const SHL_NOTICE_W: Pixels = px(720.);
    /// What's new's dots (whatsnew.css .wn-dot): 6 round, 6 apart, this one 20 wide;
    /// the setup wizard shows its steps with them.
    pub const WN_DOT: Pixels = px(6.);
    pub const WN_DOT_ON: Pixels = px(20.);
    pub const WN_DOT_GAP: Pixels = px(6.);
    pub const SHL_PH: Pixels = Self::PH_H;
    pub const SHL_STRIP: Pixels = px(44.);
    pub const SHL_NAV: Pixels = px(60.);
    /// The window's own buttons (.shl-win): 36 wide, 2 apart, 4 after the bar.
    pub const SHL_WIN_W: Pixels = px(36.);
    /// A side column's splitter (.shl-colsplit): 6 on bg0, its line 2 wide, 2 in.
    pub const SHL_SPLIT: Pixels = px(6.);
    pub const SHL_SPLIT_LINE: Pixels = px(2.);
    /// Cru docked: 380, from 320 to 560 (double-click goes back to 380).
    pub const SHL_CRU_W: Pixels = px(380.);
    pub const SHL_CRU_MIN: Pixels = px(320.);
    pub const SHL_CRU_MAX: Pixels = px(560.);
    /// The shell's menus (.shl-menu): 240 to 360 wide, at most 560 high.
    pub const SHL_MENU_MIN: Pixels = px(240.);
    pub const SHL_MENU_MAX: Pixels = px(360.);
    pub const SHL_MENU_MAX_H: Pixels = px(560.);
    /// The rail with its names (.shl-rail--wide): 240; under 1024 it lies
    /// over the workbench. Its marks (.shl-mk): icons 13, 6 apart.
    pub const SHL_RAIL_WIDE: Pixels = px(240.);
    pub const RAIL_OVER_BELOW: Pixels = px(1024.);
    pub const IC_MK: Pixels = px(13.);
    pub const MK_GAP: Pixels = px(6.);
    /// The tab strip (.shl-tabs): 12 in; the group's word 12 in after its edge, 6 before the tabs.
    pub const SHL_TABS_PAD: Pixels = Self::S_3;
    pub const TAB_IC: Pixels = px(15.);
    /// A widget chip in the top bar (.wf-chip): up to 260, padded 10, its tone dot 6.
    pub const CHIP_MAX: Pixels = px(260.);
    pub const CHIP_PX: Pixels = px(10.);
    pub const CHIP_DOT: Pixels = px(6.);
    /// A chip's face (.wv-chip, a page's data-chip): 24 high, at most 238 wide.
    pub const CHIP_FACE_H: Pixels = px(24.);
    pub const CHIP_FACE_MAX: Pixels = px(238.);
    pub const MARK_UNREAD_IN: Pixels = px(4.);

    // ═══ The names of before: aliases of the system's values so every
    // screen still compiles. OLD: each goes in the last delivery of phase 8,
    // when the screens have moved to the names above. ═══
    /// OLD: bg0.
    pub fn bg() -> Hsla { Self::bg0() }
    /// OLD: bg1.
    pub fn bg_secondary() -> Hsla { Self::bg1() }
    /// OLD: bg2.
    pub fn bg_tertiary() -> Hsla { Self::bg2() }
    /// OLD: bg3.
    pub fn bg_hover() -> Hsla { Self::bg3() }
    /// OLD: bg2.
    pub fn bg_card() -> Hsla { Self::bg2() }
    /// OLD: line_2.
    pub fn border() -> Hsla { Self::line_2() }
    /// OLD: line.
    pub fn border_subtle() -> Hsla { Self::line() }
    /// OLD: t1.
    pub fn text() -> Hsla { Self::t1() }
    /// OLD: t2.
    pub fn text_secondary() -> Hsla { Self::t2() }
    /// OLD: t3.
    pub fn text_muted() -> Hsla { Self::t3() }
    /// OLD: removed with no successor: t1 as text (nothing stays indigo but focus and selection).
    pub fn accent_hover() -> Hsla { Self::t1() }
    /// OLD: brand_2 (the mark only).
    pub fn accent_deep() -> Hsla { Self::brand_2() }
    /// OLD: removed with no successor: bg3 as a fill (the accent is no longer a fill).
    pub fn accent_dim() -> Hsla { Self::bg3() }
    /// OLD: bg3.
    pub fn accent_dim_on_secondary() -> Hsla { Self::bg3() }
    /// OLD: bg3.
    pub fn accent_dim_on_bg() -> Hsla { Self::bg3() }
    /// OLD: line_2.
    pub fn accent_edge() -> Hsla { Self::line_2() }
    /// OLD: brand_warm (the mark only).
    pub fn amber() -> Hsla { Self::brand_warm() }
    /// OLD: ok.
    pub fn green() -> Hsla { Self::ok() }
    /// OLD: ok_dim.
    pub fn green_dim() -> Hsla { Self::ok_dim() }
    /// OLD: bad.
    pub fn red() -> Hsla { Self::bad() }
    /// OLD: bad_dim.
    pub fn red_dim() -> Hsla { Self::bad_dim() }
    /// OLD: warn.
    pub fn yellow() -> Hsla { Self::warn() }
    /// OLD: warn_dim.
    pub fn yellow_dim() -> Hsla { Self::warn_dim() }
    /// OLD: cru_listen.
    pub fn sky() -> Hsla { Self::cru_listen() }
    /// OLD: cru_listen at 16%.
    pub fn sky_dim() -> Hsla { rgba(0x38bdf829).into() }
    /// OLD: bad.
    pub fn error_text() -> Hsla { Self::bad() }
    /// OLD: bad at 40%.
    pub fn error_edge() -> Hsla { rgba(0xd0736c66).into() }
    /// OLD: t3.
    pub fn placeholder() -> Hsla { Self::t3() }
    /// OLD: bg0.
    pub fn frame_bg() -> Hsla { Self::bg0() }
    pub fn annotate() -> Hsla { rgb(0xea580c).into() }
    // Kid mode's palette (desktop's; crundi-voice.js .cv-ov.kid): the sky
    // to the sun, the deep-indigo type, the white bubbles, the button indigo,
    // the "Wait for me!" amber, what the child said.
    pub fn kid_sky() -> Hsla { rgb(0xbae6fd).into() }
    pub fn kid_sun() -> Hsla { rgb(0xfef9c3).into() }
    pub fn kid_text() -> Hsla { rgb(0x312e81).into() }
    pub fn kid_button() -> Hsla { rgb(0x4f46e5).into() }
    /// The kid screen's buttons' flat shadow (rgba(49,46,129,.18)), and mute while on (#fee2e2 / #b91c1c).
    pub fn kid_btn_shadow() -> Hsla { rgba(0x312e812e).into() }
    pub fn kid_mute_on() -> Hsla { rgb(0xfee2e2).into() }
    pub fn kid_mute_on_fg() -> Hsla { rgb(0xb91c1c).into() }
    pub fn kid_wait() -> Hsla { rgb(0xb45309).into() }
    pub fn kid_heard_bg() -> Hsla { rgb(0xdbeafe).into() }
    pub fn kid_heard() -> Hsla { rgb(0x1e3a8a).into() }
    /// The break's and the PIN pad's veil over the kid screen: `bg0` at 92% and 94%.
    pub fn kid_break() -> Hsla { Self::bg0().opacity(0.92) }
    pub fn kid_break_text() -> Hsla { rgb(0xfde68a).into() }
    /// KID_PALETTE's first colours (crundi-voice.js:64): the mic's top layer
    /// while listening, thinking, speaking and waking.
    pub fn kid_listen() -> Hsla { rgb(0xfacc15).into() }
    pub fn kid_think() -> Hsla { rgb(0xa3e635).into() }
    pub fn kid_speak() -> Hsla { rgb(0xf472b6).into() }
    pub fn kid_start() -> Hsla { rgb(0x22d3ee).into() }
    /// Waking's second colour (--crv-b; the others' are among the four above).
    pub fn kid_start_2() -> Hsla { rgb(0xa78bfa).into() }
    /// The sky's middle (45%), the four soft circles in it (amber, pink, green, violet), the
    /// grown-ups' lock and the thinking dots, the bubbles' flat drops.
    pub fn kid_sky_2() -> Hsla { rgb(0xe0f2fe).into() }
    pub fn kid_spots() -> [Hsla; 4] { [rgba(0xfbbf2473).into(), rgba(0xf472b661).into(), rgba(0x34d39966).into(), rgba(0xa78bfa66).into()] }
    pub fn kid_lock() -> Hsla { rgb(0x6366f1).into() }
    pub fn kid_heard_drop() -> Hsla { rgba(0x1e3a8a1f).into() }
    pub fn kid_reply_drop() -> Hsla { rgba(0x312e8126).into() }
    pub fn kid_reply_shadow() -> Hsla { rgba(0x312e811f).into() }
    /// What went wrong or what to know, on the kid screen (.cv-ov.kid .cv-note).
    pub fn kid_note() -> Hsla { rgb(0xb45309).into() }
    /// The kid typing box's edge (.cv-ov.kid.kb .cv-type: 3px solid #a5b4fc).
    pub fn kid_type_border() -> Hsla { rgb(0xa5b4fc).into() }
    /// "Talk to Cru" over a video (.cv-talk: #f59e0b, #111 text, 0 6px 0 rgba(0,0,0,.3)).
    pub fn kid_talk() -> Hsla { rgb(0xf59e0b).into() }
    pub fn kid_talk_text() -> Hsla { rgb(0x111111).into() }
    pub fn kid_talk_drop() -> Hsla { rgba(0x0000004d).into() }
    /// An attachment chip's error edge (.cv-chip.bad) and a sent message's
    /// attachment tag (.cv-m .att: rgba(255,255,255,.08)).
    pub fn cru_att_bad() -> Hsla { rgb(0xf87171).into() }
    pub fn cru_att_tag() -> Hsla { rgba(0xffffff14).into() }
    /// Selected text: the accent at 30% behind the characters.
    pub fn selection() -> Hsla { rgba(0x8b8ef54d).into() }
    /// Under a phone sheet and a dialog (rgba(0,0,0,.55)).
    pub fn scrim() -> Hsla { rgba(0x0000008c).into() }
    pub fn backdrop() -> Hsla { rgba(0x000000db).into() }
    pub fn usage_used() -> Hsla { rgba(0x6366f138).into() }
    pub fn usage_time() -> Hsla { rgba(0x7daaff29).into() }

    // ─── Spacing: 2 4 6 8 10 12 16 20 24 32 40 48 ───
    pub const SP_2: Pixels = px(2.);
    pub const SP_4: Pixels = px(4.);
    pub const SP_6: Pixels = px(6.);
    pub const SP_8: Pixels = px(8.);
    pub const SP_10: Pixels = px(10.);
    pub const SP_12: Pixels = px(12.);
    pub const SP_16: Pixels = px(16.);
    pub const SP_20: Pixels = px(20.);
    pub const SP_24: Pixels = px(24.);
    pub const SP_32: Pixels = px(32.);
    pub const SP_40: Pixels = px(40.);
    pub const SP_48: Pixels = px(48.);

    // ─── Radius: chip, control, field, card / pane, bubble, pill ───
    pub const R_CHIP: Pixels = px(4.);
    /// OLD: R_CTL.
    pub const R_CONTROL: Pixels = Self::R_CTL;
    /// OLD: R_CTL.
    pub const R_FIELD: Pixels = Self::R_CTL;
    pub const R_BUBBLE: Pixels = px(12.);
    pub const R_PILL: Pixels = px(999.);

    // ─── Font sizes: 10 11 12 13 14 15 16 20 26 ───
    /// The top bar's usage labels only (the web's .ublabel, 0.56rem).
    pub const TEXT_9: Pixels = px(9.);
    pub const TEXT_10: Pixels = px(10.);
    pub const TEXT_11: Pixels = px(11.);
    pub const TEXT_12: Pixels = px(12.);
    pub const TEXT_13: Pixels = px(13.);
    pub const TEXT_14: Pixels = px(14.);
    pub const TEXT_15: Pixels = px(15.);
    pub const TEXT_16: Pixels = px(16.);
    pub const TEXT_20: Pixels = px(20.);
    pub const TEXT_26: Pixels = px(26.);

    // ─── Weights ───
    pub const W_REGULAR: FontWeight = FontWeight(400.);
    pub const W_MEDIUM: FontWeight = FontWeight(500.);
    pub const W_SEMIBOLD: FontWeight = FontWeight(600.);
    pub const W_BOLD: FontWeight = FontWeight(700.);

    // ─── Line heights (factors): chat 1.55, UI 1.3, composer 1.45 ───
    pub const LH_CHAT: f32 = 1.55;
    pub const LH_UI: f32 = 1.3;
    pub const LH_COMPOSER: f32 = 1.45;
    /// The browser's `line-height: normal` (the toast's lines; F123).
    pub const LH_NORMAL: f32 = 1.2;

    // ─── Letter spacing: tight and wide (em) ───
    pub const TRACK_TIGHT: f32 = -0.01;
    pub const TRACK_WIDE: f32 = 0.05;

    // ─── Named sizes, only for structure ───
    /// The test harness's window (every screen in screens/ is taken at it).
    pub const WINDOW_W: Pixels = px(1400.);
    pub const WINDOW_H: Pixels = px(860.);
    /// The app's window at launch and its least size: Electron's (app/main.js createWindow).
    pub const APP_W: Pixels = px(1100.);
    pub const APP_H: Pixels = px(750.);
    pub const WINDOW_MIN_W: Pixels = px(800.);
    pub const WINDOW_MIN_H: Pixels = px(500.);
    pub const TOPBAR_H: Pixels = px(48.);
    pub const TABBAR_H: Pixels = px(36.);
    pub const SIDEBAR_W: Pixels = px(240.);
    pub const SIDEBAR_FOLDED: Pixels = px(60.);
    pub const PANE_HEAD: Pixels = px(28.);
    pub const PANE_HEAD_NARROW: Pixels = px(26.);
    pub const PANE_MIN: Pixels = px(340.);
    pub const PANE_FOLD: Pixels = px(560.);
    pub const GUTTER: Pixels = px(7.);
    /// An empty pane (the web's .mosaic-empty): its inset, its chips' row
    /// width, a chip's padding (5 / 10) and 11.5px text, an action's
    /// sideways padding (9), and both their 13px icons.
    pub const LEAF_INSET: Pixels = px(3.);
    pub const LEAF_CHIPS_W: Pixels = px(300.);
    pub const LEAF_CHIP_PY: Pixels = px(5.);
    pub const LEAF_CHIP_GAP: Pixels = px(5.);
    pub const LEAF_CHIP_TEXT: Pixels = px(11.5);
    pub const LEAF_ACT_PX: Pixels = px(9.);
    pub const LEAF_ICON: Pixels = px(13.);
    /// A new pane's launcher (the web's .term-launch): its ">_" (2.4rem),
    /// buttons 9 px tall padding, Empty Shell at least 190 wide, the rows
    /// 300 wide, a shield 44 (172 open), a label 8 from its icon (UI Mode's
    /// caret 9), the Claude box's padding 16 / 20.
    pub const LAUNCH_MARK: Pixels = px(38.4);
    pub const LAUNCH_PY: Pixels = px(9.);
    pub const LAUNCH_MIN_W: Pixels = px(190.);
    pub const LAUNCH_ROW_W: Pixels = px(300.);
    pub const LAUNCH_SHIELD: Pixels = px(44.);
    pub const LAUNCH_SHIELD_OPEN: Pixels = px(172.);
    pub const LAUNCH_GAP: Pixels = px(8.);
    pub const LAUNCH_CHAT_GAP: Pixels = px(9.);
    pub const LAUNCH_BOX_PY: Pixels = px(16.);
    pub const LAUNCH_BOX_PX: Pixels = px(20.);
    pub const LAUNCH_LABEL: Pixels = px(11.52);
    pub fn launch_chat_edge() -> Hsla { rgba(0x818cf8d9).into() }
    /// UI Mode's gradient (the web's .btn-chat): its edge, middle and peak
    /// stops (#4338ca, #6366f1, #a5b4fc; the image is edge, middle, peak,
    /// middle, edge).
    pub fn launch_chat_stops() -> [Hsla; 3] { [rgb(0x4338ca).into(), rgb(0x6366f1).into(), rgb(0xa5b4fc).into()] }
    pub fn launch_normal_bg() -> Hsla { rgba(0x6366f11a).into() }
    pub const TITLE_CAP: Pixels = px(160.);
    pub const COMPOSER_STACK: Pixels = px(520.);
    pub const COMPOSER_MAX: Pixels = px(150.);
    /// The slash list's most (`.cc-slash`: 240).
    pub const SLASH_MAX: Pixels = px(240.);
    /// The composer's field at its least (`.cc-input`, min-height 36: one line of 13/1.5 and room).
    pub const COMPOSER_TEXT_MIN: Pixels = px(36.);
    /// The browser drawer's width (DS › Side panels: "browser drawer (480 default)"; the web's DEFAULT_W).
    pub const DRAWER_W: Pixels = px(480.);
    pub const DRAWER_MIN: Pixels = px(320.);
    pub const DRAWER_RESERVE: Pixels = px(420.);
    pub const DIVIDER: Pixels = px(5.);
    /// OLD: ASK_W (a question).
    pub const DIALOG_W: Pixels = Self::ASK_W;
    /// OLD: ASK_W.
    pub const DIALOG_W_LG: Pixels = Self::ASK_W;
    /// OLD: FORM_W (a form).
    pub const DIALOG_W_XL: Pixels = Self::FORM_W;
    pub const DIALOG_MAX_H: Pixels = px(560.);
    /// A dragged row's ghost (the web's drag-clone opacity).
    pub const DRAG_GHOST_O: f32 = 0.92;
    /// The toast (the web's .toast: at most 420 px, 0.85rem).
    pub const TOAST_MAX_W: Pixels = px(420.);
    pub const TOAST_TEXT: Pixels = Self::TX;
    /// OLD: H_SM.
    pub const CONTROL_SM: Pixels = Self::H_SM;
    /// The kid screen's grown-ups' lock (.cv-lock: 30px).
    pub const KID_LOCK: Pixels = px(30.);
    /// OLD: H_CTL.
    pub const CONTROL: Pixels = Self::H_CTL;
    pub const CONTROL_LG: Pixels = px(36.);
    /// The Schedule dialog's weekday button (the web's .sm-day, 34x32).
    pub const DAY_W: Pixels = px(34.);
    pub const DAY_H: Pixels = Self::SP_32;
    pub const ICON_SM: Pixels = px(12.);
    pub const ICON_MD: Pixels = px(14.);
    pub const ICON_LG: Pixels = px(16.);
    pub const ICON_XL: Pixels = px(20.);
    pub const DOT: Pixels = Self::DOT_DS;
    pub const MENU_MIN_W: Pixels = Self::MENU_W;

    // ─── Controls: every control's dimensions (the owner, 16 Nov: "buttons
    // and such dimensions on the theme"). The widgets crate sets each control
    // from these, overriding gpui-component's own presets; no part sizes a
    // control. ───
    /// A button (text, icon and text, a dropdown, an armed button): its
    /// height, side padding, the gap between icon and label, the icon, the
    /// label's size and weight, the radius (the web's .svc-btn).
    pub const BTN_H: Pixels = Self::H_CTL;
    pub const BTN_PAD_X: Pixels = Self::S_3;
    pub const BTN_GAP: Pixels = Self::S_2;
    pub const BTN_ICON: Pixels = Self::IC;
    /// The small button (toolbars, menus, cards): 28, 10 padding, 12 / 500.
    pub const BTN_H_SM: Pixels = Self::H_SM;
    pub const BTN_PAD_X_SM: Pixels = Self::SP_10;
    pub const BTN_TEXT_SM: Pixels = Self::TX_META;
    /// A button's label: the theme's base size (gpui-component draws it at
    /// 1 rem, and the registered theme's font size is this token).
    pub const BTN_TEXT: Pixels = Self::TX;
    pub const BTN_WEIGHT: FontWeight = Self::W_500;
    pub const BTN_RADIUS: Pixels = Self::R_CTL;
    /// The big button (Send, a form's main action): the control height.
    pub const BTN_H_LG: Pixels = Self::H_FIELD;
    pub const BTN_PAD_X_LG: Pixels = Self::S_4;
    pub const BTN_WEIGHT_LG: FontWeight = Self::W_500;
    /// An icon-only button: a square of BTN_H, its icon.
    pub const ICON_BTN: Pixels = Self::H_SM;
    pub const ICON_BTN_ICON: Pixels = Self::IC;
    /// The row's icon button (24, its icon 13).
    pub const ICON_BTN_ROW: Pixels = Self::H_PILL;
    /// A text box: its height, side padding and text size.
    /// A form's field is 32 (ds-field--32); the lone text field 40 (INPUT_H_LG); the side panel's 28.
    pub const INPUT_H: Pixels = Self::H_CTL;
    pub const INPUT_H_LG: Pixels = Self::H_FIELD;
    pub const INPUT_H_SM: Pixels = Self::H_SM;
    pub const INPUT_PAD_X: Pixels = Self::S_3;
    pub const INPUT_TEXT: Pixels = Self::TX;
    /// A switch (the web's .toggle): its track, the thumb, the inset between them (F69).
    pub const TOGGLE_W: Pixels = Self::SWITCH_W;
    pub const TOGGLE_H: Pixels = Self::SWITCH_H;
    pub const TOGGLE_THUMB: Pixels = Self::SWITCH_KNOB;
    pub const TOGGLE_INSET: Pixels = px(3.);
    /// A checkbox's box and the gap to its label (F69).
    pub const CHECK_BOX: Pixels = Self::CHECKBOX;
    pub const CHECK_GAP: Pixels = Self::SP_8;
    pub const CHECK_TEXT: Pixels = Self::TEXT_13;
    /// The loading spinner (F69).
    pub const SPINNER: Pixels = Self::SPIN;
    /// The most frames a second a decorative animation (a spinner, a live
    /// label's pulse) asks for. Each of its frames draws its pane again; at
    /// the display's rate a running tool's spinner kept the window busy
    /// (the owner's PC, 19 Nov: ~13 fps while any chat worked).
    pub const ANIM_FPS: f32 = 24.0;

    // ─── Type ───
    pub const UI_FONT: &'static str = Self::SANS;
    pub const MONO: &'static str = Self::MONO_DS;

    // ─── The areas' named sizes (AREAS.md): each only in its own section ───
    // ── workspace ──
    /// An empty pane's chip: its icon and padding, and a character of its label.
    pub const WS_CHIP_BASE: Pixels = px(42.);
    pub const WS_CHIP_CHAR: f32 = 6.6;
    /// The diff window (feOpenDiff): its size, and the side-by-side's colours.
    pub const WS_DIFF_W: Pixels = px(1100.);
    pub const WS_DIFF_H: Pixels = px(620.);
    /// Media's cards (.media-card), their thumbnail, the search box.
    pub const WS_MEDIA_CARD: Pixels = px(150.);
    pub const WS_MEDIA_THUMB: Pixels = px(110.);
    /// A card's kind badge: the scrim at this.
    pub const WS_MEDIA_BADGE_O: f32 = 0.63;
    /// The lightbox's audio player's height.
    pub const WS_ML_AUDIO_H: Pixels = px(64.);
    pub const WS_MEDIA_SEARCH: Pixels = px(220.);
    /// A file row that is cut (waiting to be pasted).
    pub const WS_O_CUT: f32 = 0.45;
    /// The path bar's "/" between folders.
    pub const WS_CRUMB_SEP_O: f32 = 0.6;
    /// A diff row's line-number gutter.
    pub const WS_DIFF_LN: Pixels = px(44.);
    pub fn ws_diff_del() -> Hsla { rgb(0x2d1215).into() }
    pub fn ws_diff_add() -> Hsla { rgb(0x0f291a).into() }
    pub fn ws_diff_del_pad() -> Hsla { rgb(0x1a1215).into() }
    pub fn ws_diff_add_pad() -> Hsla { rgb(0x0f1a15).into() }
    pub fn ws_diff_del_text() -> Hsla { rgb(0xf87171).into() }
    pub fn ws_diff_add_text() -> Hsla { rgb(0x34d399).into() }
    pub fn ws_diff_chunk() -> Hsla { rgb(0x1e293b).into() }
    /// A replaced line's changed words (the web's wordDiffHtml backgrounds).
    pub fn ws_diff_del_word() -> Hsla { rgb(0x5c2020).into() }
    pub fn ws_diff_add_word() -> Hsla { rgb(0x1a4a2a).into() }
    /// The Claude terminal panels (3.2): the palette's colours beyond the
    /// theme's own (the web's TERM_THEME), the selection, a cell's line
    /// height (of its font size), the input box at its tallest, the cursor's
    /// blink (each half), and how many lines a wheel notch scrolls.
    pub fn ws_term_magenta() -> Hsla { rgb(0xa855f7).into() }
    pub fn ws_term_magenta_hi() -> Hsla { rgb(0xc084fc).into() }
    pub fn ws_term_cyan() -> Hsla { rgb(0x06b6d4).into() }
    pub fn ws_term_cyan_hi() -> Hsla { rgb(0x22d3ee).into() }
    pub fn ws_term_sel() -> Hsla { rgba(0x6366f14d).into() }
    pub const WS_TERM_LH: f32 = 1.2;
    pub const WS_TERM_INPUT_MAX: Pixels = px(120.);
    pub const WS_TERM_BLINK_MS: u64 = 500;
    pub const WS_TERM_WHEEL: i32 = 3;
    /// The key tools' buttons (.term-tool-btn min-width), and the d-pad's columns.
    pub const WS_TERM_TOOL_W: Pixels = px(40.);
    pub const WS_TERM_NAV_W: Pixels = px(52.);
    /// Dim (SGR 2) text: its colour at this opacity.
    pub const WS_TERM_DIM: f32 = 0.5;
    /// The media lightbox (.media-lightbox): its scrim, its buttons' fill
    /// (rest, hovered: white at these), the picture's share of the window.
    pub fn ws_ml_scrim() -> Hsla { rgba(0x000000db).into() }
    pub const WS_ML_BTN_O: f32 = 0.12;
    pub const WS_ML_BTN_HOVER_O: f32 = 0.25;
    pub const WS_ML_W: f32 = 0.9;
    pub const WS_ML_H: f32 = 0.82;
    /// The file windows (.fe-window): the top they keep under (the top bar),
    /// their least size, the snap zone, the resize handles (edge, corner),
    /// the Arrange bar's top, how long it lingers after a drag (ms), and
    /// after the pointer leaves it.
    pub const WS_WIN_TOP: f32 = 48.0;
    pub const WS_WIN_MIN_W: f32 = 360.0;
    pub const WS_WIN_MIN_H: f32 = 200.0;
    pub const WS_WIN_ZONE: f32 = 36.0;
    pub const WS_WIN_EDGE: Pixels = px(8.);
    pub const WS_WIN_CORNER: Pixels = px(16.);
    pub const WS_WIN_ARRANGE_TOP: Pixels = px(54.);
    pub const WS_WIN_ARRANGE_MS: u64 = 3500;
    pub const WS_WIN_ARRANGE_LEAVE_MS: u64 = 1200;
    /// The file list's marks (fileIcon): each kind's colour.
    pub fn ws_ft(kind: &str) -> Hsla {
        rgb(match kind {
            "docker" => 0x2496ed, "git" => 0xf1502f, "npm" => 0xcb3837, "env" | "lock" => 0xecd53f,
            "js" => 0xf7df1e, "ts" => 0x3178c6, "jsx" => 0x61dafb, "json" => 0xa8a8a2, "html" => 0xe34c26,
            "css" => 0x264de4, "scss" => 0xcd6799, "py" => 0x3776ab, "go" => 0x00add8, "rs" => 0xdea584,
            "java" => 0xf89820, "c" => 0x555555, "cpp" => 0x659ad2, "sh" => 0x4eaa25, "ps1" => 0x012456,
            "sql" => 0xe38c00, "md" => 0x519aba, "yaml" => 0xcb171e, "xml" => 0xe37933, "svg" => 0xffb13b,
            "pdf" => 0xe5252a, "vue" => 0x42b883, "svelte" => 0xff3e00,
            _ => 0x6b7280,
        }).into()
    }
    /// The Browser button's running dot (.brd-running::after): 7 px, a 2 px
    /// ring of the bar's colour round it (drawn as its border: the box is
    /// 11), 1 px after the label (the ring's 2 px reach back over it).
    pub const WS_BRD_DOT: Pixels = px(7.);
    pub const WS_BRD_DOT_RING: Pixels = px(2.);
    pub const WS_BRD_DOT_GAP: Pixels = px(1.);
    // ── end workspace ──
    // ── planning ──
    /// secrets (9.5): the popover's pick list stops here and scrolls.
    pub const SEC_PICK_MAX_H: Pixels = px(240.);
    /// secrets (9.5): the popover's width (`.cc-sec-pop`, min(340px, 100vw - 16px)).
    pub const SEC_POP_W: Pixels = px(340.);
    /// secrets (2.12b): a request card's command box stops here and scrolls.
    pub const SREQ_CMD_MAX_H: Pixels = px(140.);
    /// media (2.7, 2.24): the faded look (attach while uploading; the Slint o-soft).
    pub const MEDIA_O_SOFT: f32 = 0.6;
    /// media (2.24): the recording dot's off half of a blink (the Slint o-dim).
    pub const MEDIA_O_DIM: f32 = 0.4;
    // The composer (2.5-2.11; colours named here by the composer, for the
    // Lead to review, shared/requests.md): the queue drawers' fills and
    // edges (slate at 9% / 45%, accent at 10%), Plan mode's sky edge.
    pub fn composer_slate_haze() -> Hsla { rgba(0x94a3b817).into() }
    pub fn composer_slate_edge() -> Hsla { rgba(0x94a3b873).into() }
    pub fn composer_accent_haze() -> Hsla { rgba(0x6366f11a).into() }
    pub fn composer_sky_edge() -> Hsla { rgba(0x38bdf866).into() }
    // The Mind map (4.3; the Slint client's mindmap-* and its o-* opacities).
    /// The map's columns (one per depth) and an idea's width.
    pub const MINDMAP_COL: Pixels = px(235.);
    pub const MINDMAP_NODE: Pixels = px(180.);
    /// The canvas's dot grid (the web's background-size).
    pub const MINDMAP_DOTS: Pixels = px(22.);
    /// How far from the canvas's edge an idea the keyboard goes to is kept.
    pub const MINDMAP_SCROLL_MARGIN: Pixels = px(70.);
    /// The toolbar folds to its narrow look below this width.
    pub const MINDMAP_FOLD: Pixels = px(480.);
    /// The idea dialog and the link picker; the picker's list at its tallest.
    pub const MINDMAP_DIALOG_W: Pixels = px(520.);
    pub const MINDMAP_LIST_MAX_H: Pixels = px(320.);
    /// The shortcut sheet: its keys column, its little trees' grid and boxes.
    pub const MINDMAP_HELP_KEYS: Pixels = px(176.);
    pub const MINDMAP_DIA_COL: Pixels = px(92.);
    pub const MINDMAP_DIA_ROW: Pixels = px(30.);
    pub const MINDMAP_DIA_BOX_W: Pixels = px(74.);
    pub const MINDMAP_DIA_BOX_H: Pixels = px(20.);
    /// Faded (held in a drag, dimmed by the filter), half seen (an "add
    /// idea" box), a project chip turned off, the idea in hand.
    pub const MINDMAP_O_FAINT: f32 = 0.3;
    pub const MINDMAP_O_DIM: f32 = 0.4;
    pub const MINDMAP_O_OFF: f32 = 0.7;
    pub const MINDMAP_O_CLONE: f32 = 0.92;
    /// schedule (4.5): a switched-off schedule's faded row (the web's .sched-item.off).
    pub const SCHED_O_OFF: f32 = 0.55;
    /// The Media modal (#media-modal .im-box: max-width 780px).
    pub const MEDIA_MODAL_W: Pixels = px(780.);
    // Kanban (4.1): a column's narrowest and widest (.kanban-col), the panel
    // width under which columns stack (@container 700px), the width under
    // which the toolbar folds (480), a card under which its action labels
    // fold (220; 320 compact), the attachments strip's bounds and thumbs,
    // the dragged card's look (o-dim), its clone (o-clone), Trash's faded
    // cards (o-soft), a subtask's resting "…" (o-caret), the slate edge,
    // a footer button's hovered edge.
    pub const KANBAN_COL_MIN: Pixels = px(220.);
    pub const KANBAN_COL_MAX: Pixels = px(360.);
    pub const KANBAN_STACK: Pixels = px(700.);
    pub const KANBAN_FOLD: Pixels = px(480.);
    pub const KANBAN_CARD_FOLD: Pixels = px(220.);
    pub const KANBAN_CARD_FOLD_COMPACT: Pixels = px(320.);
    pub const KANBAN_POP_MIN: Pixels = px(220.);
    pub const KANBAN_POP_MAX: Pixels = px(360.);
    pub const KANBAN_THUMB: Pixels = px(48.);
    pub const KANBAN_O_DIM: f32 = 0.4;
    pub const KANBAN_O_CLONE: f32 = 0.92;
    pub const KANBAN_O_SOFT: f32 = 0.6;
    pub const KANBAN_O_CARET: f32 = 0.55;
    pub fn kanban_slate_edge() -> Hsla { rgba(0x94a3b873).into() }
    /// A card's footer button hovered (.kanban-card .card-foot button:hover's edge).
    pub fn kanban_btn_edge() -> Hsla { rgb(0x3c3c58).into() }
    // Notes (4.4): the tab's page list (.nt-side), the width under which the
    // list goes over the page and the page's margins shrink, the page's
    // widest, the room under the last block, the picker's widest, a menu's
    // width and tallest, the link box; the list's share of the height when
    // stacked; a busy page in a list (o-soft), a dragged block's label (o-clone).
    pub const NOTES_SIDE_W: Pixels = px(280.);
    pub const NOTES_STACK: Pixels = px(700.);
    pub const NOTES_PAGE_MAX: Pixels = px(680.);
    pub const NOTES_PAGE_TAIL: Pixels = px(160.);
    pub const NOTES_PICK_MAX: Pixels = px(520.);
    pub const NOTES_MENU_W: Pixels = px(220.);
    pub const NOTES_MENU_MAX_H: Pixels = px(320.);
    pub const NOTES_LINK_W: Pixels = px(220.);
    pub const NOTES_SIDE_SHARE: f32 = 0.4;
    pub const NOTES_O_SOFT: f32 = 0.6;
    pub const NOTES_O_CLONE: f32 = 0.92;
    // factories (4.7, 4.8): a Library card at least (280), the editor's
    // palette (190) and the side (340), the dialogs (560, wide 680), the
    // PIN card (340), the transcript sheet (560), the width under which the
    // graph's bar keeps only icons (560) and a tab goes narrow (the web's
    // 640), the minimap (200 x 150), the Cleanup days box (80), the width
    // under which a dialog's pairs stack (520), an attachment chip (220);
    // the canvas's share of a narrow tab (52%), the panel's Details drawer at
    // most (92%); the faded looks (0.6, 0.4, 0.3); and the graph's rings and
    // edges (the Slint theme's green-ring, accent-ring, yellow-edge, slate-edge).
    pub const FACTORIES_CARD_MIN: Pixels = px(280.);
    pub const FACTORIES_LEFT: Pixels = px(190.);
    pub const FACTORIES_RIGHT: Pixels = px(340.);
    pub const FACTORIES_MODAL_W: Pixels = px(560.);
    pub const FACTORIES_MODAL_WIDE: Pixels = px(680.);
    pub const FACTORIES_PIN_W: Pixels = px(340.);
    pub const FACTORIES_SHEET_W: Pixels = px(560.);
    pub const FACTORIES_COMPACT: Pixels = px(560.);
    pub const FACTORIES_NARROW: Pixels = px(640.);
    pub const FACTORIES_MINI_W: Pixels = px(200.);
    pub const FACTORIES_MINI_H: Pixels = px(150.);
    pub const FACTORIES_DAYS_W: Pixels = px(80.);
    pub const FACTORIES_PAIR_STACK: Pixels = px(520.);
    pub const FACTORIES_CHIP_MAX: Pixels = px(220.);
    pub const FACTORIES_CANVAS_SHARE: f32 = 0.52;
    pub const FACTORIES_DRAWER_SHARE: f32 = 0.92;
    pub const FACTORIES_O_SOFT: f32 = 0.6;
    pub const FACTORIES_O_DIM: f32 = 0.4;
    pub const FACTORIES_O_FAINT: f32 = 0.3;
    pub fn factories_green_ring() -> Hsla { rgba(0x10b98134).into() }
    pub fn factories_accent_ring() -> Hsla { rgba(0x6366f147).into() }
    pub fn factories_yellow_edge() -> Hsla { rgba(0xf59e0b59).into() }
    pub fn factories_slate_edge() -> Hsla { rgba(0x94a3b873).into() }
    // ── end planning ──
    // ── operations ──
    /// A parked pane's card, at most (the web's .pk-card 330; 2.23).
    pub const PARK_CARD_W: Pixels = px(330.);
    /// homepool: its dialogs (.hp-dlg 560) and the node code's QR (180).
    pub const HOMEPOOL_DLG_W: Pixels = px(560.);
    pub const HOMEPOOL_QR: Pixels = px(180.);
    /// homepool: a decided request's card (the Slint o-soft).
    pub const HOMEPOOL_O_SOFT: f32 = 0.6;
    /// info: the server log's box (#server-logs-area max-height 300).
    pub const INFO_LOGS_H: Pixels = px(300.);
    /// info: a row's value takes at most this share of the row (.info-row).
    pub const INFO_VALUE_SHARE: f32 = 0.6;
    /// info: a person's token meter, at most (.collab-meter 160).
    pub const INFO_METER_W: Pixels = px(160.);
    /// info: an expired grant's row (the Slint o-soft).
    pub const INFO_O_SOFT: f32 = 0.6;
    /// info: the yellow edge of a warning note (.collab-sb.warn).
    pub fn info_yellow_edge() -> Hsla { rgba(0xf59e0b59).into() }
    /// services / docker: a chart's line (the widgets' spark; the Slint spin-stroke).
    pub const CHART_STROKE: Pixels = px(1.5);
    /// services: the inline logs' box, at its tallest (.svc-logs max-height).
    pub const SERVICES_LOGS_H: Pixels = px(200.);
    /// services: the usage strip's sparkline box (.stat-spark) and a value's width.
    pub const SERVICES_SPARK_H: Pixels = px(20.);
    pub const SERVICES_VALUE_W: Pixels = px(64.);
    /// docker: the rows' CPU and MEM columns, the filter, the pull field,
    /// the log filter, a key's column, a chart's height (.dk-*).
    pub const DOCKER_NUM_W: Pixels = px(64.);
    pub const DOCKER_MEM_W: Pixels = px(76.);
    pub const DOCKER_FILTER_W: Pixels = px(180.);
    pub const DOCKER_PULL_W: Pixels = px(300.);
    pub const DOCKER_LOG_FILTER_W: Pixels = px(280.);
    pub const DOCKER_KV_W: Pixels = px(160.);
    pub const DOCKER_CHART_H: Pixels = px(84.);
    /// docker: a bay-plan square (.dk-bay i 14).
    pub const DOCKER_BAY: Pixels = px(14.);
    /// docker: the job drawer's share of the tab's height.
    pub const DOCKER_JOB_SHARE: f32 = 0.46;
    /// docker: the log's ANSI colours the palette lacks, and a chart's fill.
    pub fn docker_red() -> Hsla { rgb(0xf87171).into() }
    pub fn docker_magenta() -> Hsla { rgb(0xc084fc).into() }
    pub fn docker_cyan() -> Hsla { rgb(0x22d3ee).into() }
    pub const DOCKER_FILL: f32 = 0.13;
    /// panels: the tab's list (.wg-tab-list), a row, the slot select, a
    /// frame's least / first / inline-most height, a chip's popover, a chip's
    /// text and face at most, the checks' shot height, a greyed row.
    pub const PANELS_LIST_W: Pixels = px(232.);
    pub const PANELS_ITEM_H: Pixels = px(40.);
    pub const PANELS_SELECT_W: Pixels = px(132.);
    pub const PANELS_FRAME_MIN: Pixels = px(36.);
    pub const PANELS_FRAME_START: Pixels = px(80.);
    pub const PANELS_INLINE_MAX: Pixels = px(460.);
    pub const PANELS_POP_W: Pixels = px(440.);
    pub const PANELS_POP_H: Pixels = px(560.);
    pub const PANELS_CHIP_MAX: Pixels = px(220.);
    pub const PANELS_SHOT_H: Pixels = px(150.);
    pub const PANELS_O_SOFT: f32 = 0.6;
    /// panels' frames (widgets.css): a card's head (.wf-head 36), a badge
    /// (.wf-badge 20 high, 6 in); a chat's dock beside the messages from a
    /// body 900 wide, 400 wide and at most 42% of it, above them at most
    /// 44% and at least 120 for its frame; the Widgets tab's bar (.wf-tab__bar
    /// 40) and its Checks and History at most 920 (.wf-tab__side); a native
    /// face at least 16 wide; a download's line at least 200, a value in the
    /// chips' list at most 200.
    pub const PANELS_HEAD_H: Pixels = px(36.);
    pub const PANELS_BADGE_H: Pixels = px(20.);
    pub const PANELS_BADGE_PX: Pixels = px(6.);
    pub const PANELS_DOCK_SIDE_AT: Pixels = px(900.);
    pub const PANELS_DOCK_SIDE_W: Pixels = px(400.);
    pub const PANELS_DOCK_SIDE_SHARE: f32 = 0.42;
    pub const PANELS_DOCK_SHARE: f32 = 0.44;
    pub const PANELS_DOCK_MIN: Pixels = px(120.);
    pub const PANELS_BAR_H: Pixels = px(40.);
    pub const PANELS_SIDE_MAX: Pixels = px(920.);
    pub const PANELS_FACE_MIN: Pixels = px(16.);
    pub const PANELS_VALUE_MAX: Pixels = px(200.);
    /// extras: the approvals panel (.appr-panel 420, its share of the window,
    /// a detail's box 140), Add project (400), What's new (the copy's least
    /// width and share, the stage 640x400, the frame at most, the title, a key column).
    pub const EXTRAS_APPR_W: Pixels = px(360.);
    pub const EXTRAS_APPR_MAX_SHARE: f32 = 0.7;
    pub const EXTRAS_APPR_DETAIL_H: Pixels = px(140.);
    pub const EXTRAS_ADD_W: Pixels = px(400.);
    pub const EXTRAS_WN_COPY_MIN: Pixels = px(340.);
    pub const EXTRAS_WN_COPY_SHARE: f32 = 0.42;
    pub const EXTRAS_WN_STAGE_W: f32 = 640.;
    pub const EXTRAS_WN_STAGE_H: f32 = 400.;
    pub const EXTRAS_WN_FRAME_MAX: Pixels = px(760.);
    /// What's new (whatsnew.css): the title 28/1.2 (22 narrow, 20 short), the body 15/1.55 up to 34em,
    /// the eyebrow 13/1.5, a key column 144 (128 narrow), the frame's bar 40, the dots 6 (the step's 20),
    /// narrow under 820, short at 520 and under (at least 600 wide).
    pub const EXTRAS_WN_TITLE: Pixels = px(28.);
    pub const EXTRAS_WN_TITLE_NARROW: Pixels = px(22.);
    pub const EXTRAS_WN_TITLE_SHORT: Pixels = px(20.);
    pub const EXTRAS_WN_TITLE_LH: f32 = 1.2;
    pub const EXTRAS_WN_BODY: Pixels = px(15.);
    pub const EXTRAS_WN_BODY_LH: f32 = 1.55;
    pub const EXTRAS_WN_BODY_MAX: Pixels = px(510.);
    pub const EXTRAS_WN_EYEBROW: Pixels = px(13.);
    pub const EXTRAS_WN_LH: f32 = 1.5;
    pub const EXTRAS_WN_KEY_W: Pixels = px(144.);
    pub const EXTRAS_WN_KEY_W_NARROW: Pixels = px(128.);
    pub const EXTRAS_WN_FBAR_H: Pixels = px(40.);
    pub const EXTRAS_WN_DOT: Pixels = px(6.);
    pub const EXTRAS_WN_DOT_ON: Pixels = px(20.);
    pub const EXTRAS_WN_NARROW: Pixels = px(820.);
    pub const EXTRAS_WN_SHORT: Pixels = px(520.);
    /// The copy's and the art's room round them, wide: 80 above, 104 below (the foot), 64 and 40 at the copy's sides, 8 and 56 at the art's.
    pub const EXTRAS_WN_TOP: Pixels = px(80.);
    pub const EXTRAS_WN_BOTTOM: Pixels = px(104.);
    pub const EXTRAS_WN_IN: Pixels = px(64.);
    pub const EXTRAS_WN_GAP: Pixels = px(40.);
    pub const EXTRAS_WN_OUT: Pixels = px(56.);
    /// Skip's word ends where the card under it does (.wn-skip: 10 into the room at the right).
    pub const EXTRAS_WN_SKIP_PULL: Pixels = px(10.);
    /// Narrow: the art takes 43% of the height, its stage 640 by 440; the words 120 above the foot; the buttons 44.
    pub const EXTRAS_WN_NARROW_ART: f32 = 0.43;
    pub const EXTRAS_WN_NARROW_STAGE_H: f32 = 440.;
    pub const EXTRAS_WN_NARROW_BOTTOM: Pixels = px(120.);
    pub const EXTRAS_WN_BTN_NARROW: Pixels = px(44.);
    /// Short (a phone held sideways, 600 wide at least): the words 46%, 52 from the top, 76 (the art 68) from the foot,
    /// the foot 10 from the edge, the buttons 36.
    pub const EXTRAS_WN_SHORT_MIN_W: Pixels = px(600.);
    pub const EXTRAS_WN_SHORT_SHARE: f32 = 0.46;
    pub const EXTRAS_WN_SHORT_TOP: Pixels = px(52.);
    pub const EXTRAS_WN_SHORT_BOTTOM: Pixels = px(76.);
    pub const EXTRAS_WN_SHORT_ART_BOTTOM: Pixels = px(68.);
    pub const EXTRAS_WN_SHORT_FOOT: Pixels = px(10.);
    pub const EXTRAS_WN_BTN_SHORT: Pixels = px(36.);
    /// settings: Cru's selects and fields, the Telegram chat id, a matrix column, the idle-minutes box, the pairing picture.
    pub const SETTINGS_SELECT_W: Pixels = px(340.);
    pub const SETTINGS_CHAT_W: Pixels = px(260.);
    pub const SETTINGS_NTF_COL: Pixels = px(62.);
    pub const SETTINGS_NUM_W: Pixels = px(110.);
    pub const SETTINGS_PAIR_PIC: Pixels = px(300.);
    /// settings: a locked switch, the classes while "on its own" is off (the Slint o-dim).
    pub const SETTINGS_O_DIM: f32 = 0.5;
    /// skills: the backup status's key column, the sign-in restore's card, the editor's rows' height.
    pub const SKILLS_KEY_W: Pixels = px(92.);
    pub const SKILLS_RESTORE_W: Pixels = px(340.);
    /// vault: the PIN modal (.pin-box 320) and the lock dialogs (.csl-card 420).
    pub const VAULT_PIN_W: Pixels = px(320.);
    pub const VAULT_LOCK_W: Pixels = px(420.);
    /// vault: the PIN dialog's PIN (.pin-modal input: 1.4rem, mono, centred).
    pub const VAULT_PIN_TEXT: Pixels = px(22.4);
    /// vault: a request's separator (.secret-request rgba(245,158,11,0.25)).
    pub fn vault_yellow_edge() -> Hsla { rgba(0xf59e0b40).into() }
    // ── end operations ──
    // ── desktop ──
    /// Cru's mark (app/vendor/crundi-voice.js cruIcon): the stroke's gradient,
    /// sky to indigo to violet to pink, at these offsets; the dark layer
    /// behind it; its height in the top bar (its width is 150/90 of it).
    pub const CRU_MARK: [(f32, u32); 4] = [(0.0, 0x38bdf8), (0.4, 0x6366f1), (0.72, 0xa78bfa), (1.0, 0xe879f9)];
    pub const CRU_MARK_DARK: [(f32, u32); 3] = [(0.0, 0x0c4a6e), (0.45, 0x312e81), (1.0, 0x701a75)];
    pub const CRU_MARK_H: Pixels = px(24.);
    /// Crundi's mark (widgets::brand_mark): the head in the top bar (the web's 24),
    /// larger on the sign-in screen; the name 15/24 of the head's height, 8/24 apart.
    pub const BRAND_HEAD: Pixels = px(24.);
    /// Layout movement (panes moving or resizing, the sidebar folding): the web's 220 ms.
    pub const LAYOUT_EASE: std::time::Duration = std::time::Duration::from_millis(220);
    /// A project's icon in the sidebar row and the top bar (the web's 18).
    pub const PROJECT_ICON: Pixels = px(18.);
    /// A chat log's list builds this much beyond its view, above and below
    /// (no rows popping in while scrolling).
    pub const LOG_OVERDRAW: Pixels = px(800.);
    // Chat markdown (the web's `.cc-assistant` CSS): a list's indent (ul/ol
    // padding-left 20) and its marker's gap, a code block's padding (9 11)
    // and line height (1.5).
    pub const MD_LIST_INDENT: Pixels = px(20.);
    pub const MD_MARKER_GAP: Pixels = px(5.);
    pub const MD_CODE_PX: Pixels = px(11.);
    pub const MD_CODE_PY: Pixels = px(9.);
    pub const LH_CODE: f32 = 1.5;
    /// The browser's `hr` (a 1 px inset border, gray), as Chromium draws it
    /// on the web: its top line and its bottom line.
    pub fn md_rule_dark() -> Hsla { rgb(0x9a9a9a).into() }
    pub fn md_rule() -> Hsla { rgb(0xeeeeee).into() }
    /// Code colours: the web's (`codeLook` in app/vendor/crundi-ds.js, the
    /// series tokens; names, operators and punctuation `t1`, comments `t3`).
    pub fn syn_keyword() -> Hsla { Self::series(4) }
    pub fn syn_string() -> Hsla { Self::series(6) }
    pub fn syn_number() -> Hsla { Self::series(1) }
    pub fn syn_comment() -> Hsla { Self::t3() }
    pub fn syn_type() -> Hsla { Self::series(2) }
    pub fn syn_function() -> Hsla { Self::series(0) }
    /// Tags, deleted lines, headings.
    pub fn syn_tag() -> Hsla { Self::series(7) }
    /// Attribute names.
    pub fn syn_attr() -> Hsla { Self::series(5) }
    /// Names, properties, operators, punctuation.
    pub fn syn_text() -> Hsla { Self::t1() }
    pub fn syn_link() -> Hsla { Self::series(0) }
    pub fn syn_invalid() -> Hsla { Self::bad() }
    pub const BRAND_HEAD_LG: Pixels = px(40.);
    pub const BRAND_WORD_OF_HEAD: f32 = 15.0 / 24.0;
    pub const BRAND_GAP_OF_HEAD: f32 = 8.0 / 24.0;
    /// A tooltip is never narrower than this: with less room right of the
    /// pointer it goes to the pointer's left instead.
    pub const TIP_MIN_W: Pixels = px(160.);
    /// Hovering Cru's mark opens it only on a window at least this wide.
    pub const CRU_HOVER_MIN_W: Pixels = px(900.);
    /// An annotation stroke on a page.
    pub const ANNOTATE_STROKE: Pixels = px(3.);
    /// The marks' colours as bytes, for pictures drawn off screen (a page's
    /// screenshot with its marks): the person's (annotate) and a chat's (accent).
    pub const ANNOTATE_RGB: [u8; 3] = [0xea, 0x58, 0x0c];
    pub const ACCENT_RGB: [u8; 3] = [0x63, 0x66, 0xf1];
    /// A mark's numbered disc: its radius and width.
    pub const MARK_R: Pixels = px(11.);
    pub const MARK_D: Pixels = px(22.);
    /// An arrow mark's head: each stroke's angle from the shaft (radians).
    pub const ARROW_SPREAD: f32 = 0.45;
    /// Where the address suggestions sit: under the two bars, between the
    /// back/forward/reload buttons and the Network..DevTools ones.
    pub const DRAWER_BARS_H: Pixels = px(76.);
    pub const DRAWER_NAV_W: Pixels = px(96.);
    pub const DRAWER_TOOLS_W: Pixels = px(136.);
    /// The chat's cursor on a page.
    pub const PAGE_CURSOR: Pixels = px(18.);
    /// A drawer tab's widest, the address suggestions' and a popover's width.
    pub const DRAWER_TAB_MAX: Pixels = px(200.);
    pub const DRAWER_POP_W: Pixels = px(240.);
    pub const DRAWER_NOTE_W: Pixels = px(240.);
    /// A hidden browser's screenshot on the Browsers tab, at its tallest.
    pub const SHOT_H: Pixels = px(150.);
    /// The Inbox: the threads' width, a message's widest, a picture's tallest,
    /// and how strong a thread's colour is behind its glyph.
    pub const INBOX_LIST_W: Pixels = px(400.);
    /// The threads take at most this share of the Inbox (`min(400px, 42%)`).
    pub const INBOX_LIST_SHARE: f32 = 0.42;
    pub const INBOX_MSG_W: Pixels = px(760.);
    pub const INBOX_PIC_H: Pixels = px(240.);
    pub const INBOX_TINT: f32 = 0.3;
    /// Cru as the design system draws her (src/design-system/cru.css; redesign-8-3.md 6). Floating: 10 in from
    /// the left, 52 down, 400 x min(600, 100vh - 60); 580 x 760 with a live screen; Full view min(1000, 100vw - 20).
    pub const CRV_FLOAT_X: Pixels = px(10.);
    pub const CRV_FLOAT_Y: Pixels = px(52.);
    pub const CRV_ROOM_Y: Pixels = px(60.);
    pub const CRV_ROOM_X: Pixels = px(20.);
    pub const CRV_W: Pixels = px(400.);
    pub const CRV_H: Pixels = px(600.);
    pub const CRV_W_SCR: Pixels = px(580.);
    pub const CRV_H_SCR: Pixels = px(760.);
    pub const CRV_W_FULL: Pixels = px(1000.);
    /// The kit's text area wraps 10 short of its box (gpui-base's RIGHT_MARGIN); a box that must wrap where the web's
    /// textarea does gives it back at its right.
    pub const TEXTAREA_WRAP_ROOM: Pixels = px(10.);
    /// Docked, a live screen above the conversation (.crv--dock.has-scr .crv-scr: 300 high).
    pub const CRV_DOCK_SCR_H: Pixels = px(300.);
    /// The chat's scrollbar (the web's ::-webkit-scrollbar in .crv-chat): 6 wide, 2 in from the edge.
    pub const CRV_BAR_W: Pixels = px(6.);
    pub const CRV_BAR_EDGE: Pixels = px(2.);
    /// The header (48; 12 16 0 16): the mark 20, "Cru" 13/500, the state's dot 6 and word 12 `t2`.
    pub const CRV_HEAD_H: Pixels = px(48.);
    pub const CRV_MARK: Pixels = px(20.);
    /// The field's least height; in the chat view under a live screen it is not there.
    pub const CRV_FIELD_MIN: Pixels = px(220.);
    /// The disc's head; a cell (28 x 20, radius 6, mono 10).
    pub const CRU_DISC_MARK: Pixels = px(48.);
    pub const CRU_CELL_W: Pixels = px(28.);
    pub const CRU_CELL_H: Pixels = px(20.);
    pub const CRV_CELL_R: Pixels = px(6.);
    pub const CRU_CELL_TEXT: Pixels = px(10.);
    /// The mic: 56 round, its icon 22, two soft rings 6 and 12 out.
    pub const CRV_MIC: Pixels = px(56.);
    pub const CRV_MIC_ICON: Pixels = px(22.);
    pub const CRV_MIC_R1: Pixels = px(6.);
    pub const CRV_MIC_R2: Pixels = px(12.);
    /// The words: at most 40% of Cru's height; the reply 16 at 1.5, four lines.
    pub const CRV_WORDS_SHARE: f32 = 0.4;
    pub const CRV_REPLY: Pixels = px(16.);
    pub const CRV_REPLY_LINES: usize = 4;
    /// Hold the mic: 350 ms to hold, 80 px away to cancel, sent 700 ms after the last sound.
    pub const CRV_HOLD_MS: u64 = 350;
    pub const CRV_SLIDE: Pixels = px(80.);
    pub const CRV_HOLD_SEND_MS: u64 = 700;
    /// Cru's screen (crundi-voice.js .cv-ov on a wide window): 400 by 600
    /// under the top bar's mark, 580 by 760 with Cru's live screen up; the
    /// room it leaves under the window (100vh - 70); the field's least height.
    pub const CRU_W: Pixels = px(400.);
    pub const CRU_H: Pixels = px(600.);
    pub const CRU_W_SCR: Pixels = px(580.);
    pub const CRU_W_FULL: Pixels = px(1000.);
    pub const CRU_H_SCR: Pixels = px(760.);
    pub const CRU_ROOM: Pixels = px(70.);
    pub const CRU_FIELD_MIN: Pixels = px(230.);
    /// The field's share of the room against the words' (.cv-field flex 1.5, .cv-words flex 1).
    pub const CRU_FIELD_GROW: f32 = 1.5;
    /// The round buttons (.cv-x), the ⋯ menu's least width, a bubble's
    /// sharp corner (.cv-m border-bottom radius 5), the say-it button's room.
    pub const CRU_BTN: Pixels = px(34.);
    pub const CRU_BTN_ICON: Pixels = px(16.);
    pub const CRU_MENU_W: Pixels = px(220.);
    pub const CRU_BUBBLE_R: Pixels = px(16.);
    /// A card in a reply (.cv-card): 560px at most, 14px corners.
    pub const CRU_CARD_MAX_W: Pixels = px(560.);
    pub const CRU_CARD_R: Pixels = px(14.);
    pub const CRU_BUBBLE_TAIL: Pixels = px(5.);
    pub const CRU_SAY_ROOM: Pixels = px(40.);
    /// The × by his words (.cv-cx 26) and on a faded bubble (.cv-drop 28).
    pub const CRU_CX: Pixels = px(26.);
    pub const CRU_DROP_BTN: Pixels = px(28.);
    /// A bubble's widest share of the chat (.cv-m max-width 82%).
    pub const CRU_BUBBLE_SHARE: f32 = 0.82;
    /// The liquid mic (.cv-mic): its box (112, 64 in the chat view), the
    /// canvas around it (272 by 152), the sphere's radius.
    pub const CRU_MIC: Pixels = px(112.);
    pub const CRU_MIC_CHAT: Pixels = px(64.);
    pub const CRU_MIC_CANVAS_W: Pixels = px(272.);
    pub const CRU_MIC_CANVAS_H: Pixels = px(152.);
    pub const CRU_MIC_R: Pixels = px(30.);
    /// The field (drawField): the head's largest size unit (L), a cell's
    /// radius (idle, busy), the strands' and the drops' widths, the cells'
    /// ring from the field's edge, a cell's name under it.
    pub const CRU_HEAD_L: Pixels = px(38.);
    pub const CRU_CELL_R: Pixels = px(17.);
    pub const CRU_CELL_R_IDLE: Pixels = px(13.);
    pub const CRU_CELL_INSET_X: Pixels = px(46.);
    pub const CRU_CELL_INSET_Y: Pixels = px(34.);
    pub const CRU_STRAND: Pixels = px(4.);
    pub const CRU_DROP: Pixels = px(2.2);
    pub const CRU_CELL_NAME: Pixels = px(10.5);
    /// Cru's own colours (crundi-voice.js C, KIND, PALETTE, MIC_COLORS):
    /// violet (ask), fuchsia (wait), orange and soft red (the mic's offline
    /// and problem), the mic's dark layers, the disc, the cells' names, the
    /// mic's ripples and drops, the owner's bubble.
    pub fn cru_violet() -> Hsla { rgb(0xc084fc).into() }
    pub fn cru_fuchsia() -> Hsla { rgb(0xd946ef).into() }
    pub fn cru_orange() -> Hsla { rgb(0xfb923c).into() }
    pub fn cru_red_soft() -> Hsla { rgb(0xf87171).into() }
    pub fn cru_deep_blue() -> Hsla { rgb(0x1e3a8a).into() }
    pub fn cru_deep_indigo() -> Hsla { rgb(0x312e81).into() }
    pub fn cru_deep_violet() -> Hsla { rgb(0x4c1d95).into() }
    pub fn cru_disc() -> Hsla { rgb(0x05050a).into() }
    pub fn cru_label() -> Hsla { rgb(0xb8b8d0).into() }
    pub fn cru_drop() -> Hsla { rgb(0x7dd3fc).into() }
    pub fn cru_me() -> Hsla { rgb(0x2b2b55).into() }
    /// Cru's live screen: the panel's frame height, the full view's least
    /// window width, a chip's edge and fill strength.
    pub const CRU_SCREEN_H: Pixels = px(300.);
    /// The live screen's head buttons (.cv-scr-h .cv-x 28), Cru's words under its full view (66).
    pub const CRU_SCR_BTN: Pixels = px(28.);
    pub const CRU_FULL_WORDS_H: Pixels = px(66.);
    pub const CRU_FULL_MIN_W: Pixels = px(900.);
    pub const CHIP_EDGE: f32 = 0.45;
    pub const CHIP_FILL: f32 = 0.12;
    /// Kid mode (crundi-voice.js .cv-ov.kid): the type, the big mic, the
    /// round buttons and the PIN pad's keys and width.
    pub const KID_HEADING: Pixels = px(30.);
    /// The kid screen's friendly face ("Comic Sans MS", "Chalkboard SE", system-ui).
    pub const KID_FONT: &'static str = "Comic Sans MS";
    /// The kid typing box (.cv-type): 22px bold text, 28px corners, 14px 20px padding.
    pub const KID_TYPE_TEXT: Pixels = px(22.);
    pub const KID_TYPE_R: Pixels = px(28.);
    pub const KID_TYPE_PAD_X: Pixels = px(20.);
    pub const KID_TYPE_PAD_Y: Pixels = px(14.);
    /// "Talk to Cru" (.cv-talk): 14px 26px padding, 20px bold, its drop 6px down, 14px from the bottom.
    pub const KID_TALK_PAD_X: Pixels = px(26.);
    pub const KID_TALK_PAD_Y: Pixels = px(14.);
    pub const KID_TALK_TEXT: Pixels = px(20.);
    pub const KID_TALK_DROP: Pixels = px(6.);
    pub const KID_TALK_BOTTOM: Pixels = px(14.);
    /// An attachment chip (.cv-chip): at most 220px, 12px corners, a 28px
    /// thumbnail with 6px corners; the sent tag (.cv-m .att) 10px corners, 3px 8px.
    pub const CRU_ATT_MAX_W: Pixels = px(220.);
    pub const CRU_ATT_R: Pixels = px(12.);
    pub const CRU_ATT_THUMB: Pixels = px(28.);
    pub const CRU_ATT_THUMB_R: Pixels = px(6.);
    pub const CRU_ATT_TAG_R: Pixels = px(10.);
    pub const CRU_ATT_TAG_PAD_Y: Pixels = px(3.);
    pub const CRU_ATT_UP_O: f32 = 0.6;
    pub const KID_TEXT: Pixels = px(22.);
    pub const KID_REPLY: Pixels = px(28.);
    pub const KID_HEARD: Pixels = px(20.);
    pub const KID_MIC: Pixels = px(150.);
    /// The kid mic's largest size (clamp(110px, 15vmin, 170px)).
    pub const KID_MIC_MAX: Pixels = px(170.);
    pub const KID_MIC_ICON: Pixels = px(56.);
    pub const KID_BTN: Pixels = px(64.);
    pub const KID_KEY: Pixels = px(64.);
    pub const KID_PAD_W: Pixels = px(300.);
    pub const KID_BUBBLE_W: Pixels = px(900.);
    pub const KID_REPLY_R: Pixels = px(28.);
    /// The kid screen's head (.crv-head: 18 28 0; the mark 44, "Cru" 24), the grown-ups' lock's icon.
    pub const KID_HEAD_X: Pixels = px(28.);
    pub const KID_HEAD_Y: Pixels = px(18.);
    pub const KID_MARK: Pixels = px(44.);
    pub const KID_NAME: Pixels = px(24.);
    pub const KID_LOCK_O: f32 = 0.5;
    pub const KID_LOCK_O_HOVER: f32 = 0.9;
    /// Its words (.crv-words): at most 1100 and 92% of the window, 4 24 18 round them; what the child
    /// said 17 to 26 (2% of the window's shorter side), radius 24, 10 20 round it, 4 of drop; Cru's
    /// words 20 to 34 (2.4%), 16 26 round them, 6 of drop, a tail of 14; "Wait for me!" .6 of them.
    pub const KID_WORDS_W: Pixels = px(1100.);
    pub const KID_WORDS_VW: f32 = 0.92;
    pub const KID_HEARD_TX: (f32, f32, f32) = (17., 0.02, 26.);
    pub const KID_HEARD_R: Pixels = px(24.);
    /// The line kept for what is heard while there is none (.crv-heard).
    pub const KID_HEARD_LINE: Pixels = px(19.5);
    pub const KID_HEARD_PAD: (Pixels, Pixels) = (px(20.), px(10.));
    pub const KID_HEARD_DROP: Pixels = px(4.);
    pub const KID_REPLY_TX: (f32, f32, f32) = (20., 0.024, 34.);
    pub const KID_REPLY_PAD: (Pixels, Pixels) = (px(26.), px(16.));
    pub const KID_REPLY_DROP: Pixels = px(6.);
    pub const KID_REPLY_BLUR: Pixels = px(30.);
    pub const KID_REPLY_Y: Pixels = px(10.);
    pub const KID_TAIL: Pixels = px(14.);
    pub const KID_WAIT_EM: f32 = 0.6;
    pub const LH_KID: f32 = 1.3;
    pub const KID_NOTE_TX: Pixels = px(16.);
    /// Its mic (110 to 170, 15% of the shorter side; the icon 44; muted .35), the row under it (6 24 20),
    /// the typing box's edge and Send, the live screen's room at the sides (2% of the width), the break.
    pub const KID_MIC_SIZE: (f32, f32, f32) = (110., 0.15, 170.);
    pub const KID_MIC_IC: Pixels = px(44.);
    pub const KID_MIC_OFF: f32 = 0.35;
    pub const KID_SEND: Pixels = px(48.);
    pub const KID_SCR_VW: f32 = 0.02;
    pub const KID_BREAK_TX: Pixels = px(26.);
    pub const KID_FACE: (Pixels, Pixels) = (px(160.), px(120.));
    /// The wake word training's level meter.
    pub const WAKE_METER_W: Pixels = px(160.);
    /// The kid screen's PIN pad (.cv-pin, .cv-pin-k button, .cv-pin-in).
    pub const KID_PIN_KEY_H: Pixels = px(56.);
    pub const KID_PIN_IN_W: Pixels = px(220.);
    /// Its box's height (26 mono, 8 round it), its keys' words and the space between them, its dots.
    pub const KID_PIN_IN_H: Pixels = px(54.);
    pub const KID_PIN_KEY_TX: Pixels = px(20.);
    pub const KID_PIN_GAP: Pixels = px(10.);
    pub const KID_PIN_DOT: Pixels = px(7.);
    pub const KID_PIN_DOT_GAP: Pixels = px(19.);
    /// The PIN pad on the lock (kid.css .kid-lock > .ds-field, .kid-pad, .kid-strip): the box and the
    /// strip's, the keys (64 wide, KID_KEY), their words and icons, the dots, the line under it, and
    /// the window's height from which the keys are low.
    pub const PIN_FIELD_W: Pixels = px(208.);
    pub const PIN_STRIP_W: Pixels = px(176.);
    pub const PIN_KEY_H: Pixels = px(48.);
    pub const PIN_KEY_TX: Pixels = px(17.);
    pub const PIN_KEY_IC: Pixels = px(18.);
    pub const PIN_DOT: Pixels = px(4.);
    pub const PIN_DOT_GAP: Pixels = px(4.);
    pub const PIN_WORDS_H: Pixels = px(19.);
    pub const PIN_LOW: Pixels = px(560.);
    /// The lock's clock (.kid-clock): 64 light, 40 on a window that low.
    pub const PCL_CLOCK: Pixels = px(64.);
    pub const PCL_CLOCK_LOW: Pixels = px(40.);
    pub const PCL_CLOCK_LH: f32 = 1.1;
    pub const PCL_CLOCK_W: FontWeight = FontWeight(300.);
    /// The "…" while Cru thinks (min width), the kid buttons' icon, the typing row's top,
    /// the buttons' flat drop (0 5px 0).
    pub const KID_DOTS_W: Pixels = px(72.);
    pub const KID_BTN_ICON: Pixels = px(28.);
    pub const KID_TYPE_TOP: Pixels = px(6.);
    pub const KID_BTN_DROP: Pixels = px(5.);
    pub fn kid_pin_scrim() -> Hsla { Self::bg0().opacity(0.94) }
    pub fn kid_pin_key() -> Hsla { rgb(0x1a1a28).into() }
    /// The PC lock (src/webapp-html.js #pc-lock): the badge, the clock, the
    /// PIN box and its keypad, the full screen's night and the visible
    /// lock's see-through veil and ring.
    pub const PCL_TOP: Pixels = px(18.);
    pub const PCL_TIME: Pixels = px(140.);
    pub const PCL_DATE: Pixels = px(28.);
    pub const PCL_KEY_W: Pixels = px(64.);
    pub const PCL_KEY_H: Pixels = px(52.);
    pub const PCL_KEY_R: Pixels = px(12.);
    pub const PCL_BOX_R: Pixels = px(18.);
    pub const PCL_IN_W: Pixels = px(220.);
    pub const PCL_IN_W_VIS: Pixels = px(160.);
    /// .pcl-in's height: 24px text, 10px padding and a 1px edge (18px, 8px when visible).
    pub const PCL_IN_H: Pixels = px(52.);
    pub const PCL_IN_H_VIS: Pixels = px(40.);
    pub const PCL_IN_R: Pixels = px(10.);
    pub const PCL_ERR_H: Pixels = px(18.);
    pub const PCL_HINT: f32 = 0.7;
    pub const SP_14: Pixels = px(14.);
    pub const SP_22: Pixels = px(22.);
    pub const TEXT_18: Pixels = px(18.);
    pub const TEXT_24: Pixels = px(24.);
    pub fn pcl_full() -> Hsla { rgb(0x0b1022).into() }
    pub fn pcl_glow_a() -> Hsla { rgb(0x3b3f8f).into() }
    pub fn pcl_glow_b() -> Hsla { rgb(0x0e7490).into() }
    pub fn pcl_vis() -> Hsla { rgba(0x08_0a_18_61).into() }
    pub fn pcl_vis_ring() -> Hsla { rgba(0xa5b4fc8c).into() }
    pub fn pcl_badge() -> Hsla { rgba(0x00000073).into() }
    pub fn pcl_badge_edge() -> Hsla { rgba(0xffffff40).into() }
    pub fn pcl_box() -> Hsla { rgba(0x0f1228b8).into() }
    pub fn pcl_box_edge() -> Hsla { rgba(0xffffff24).into() }
    pub fn pcl_key() -> Hsla { rgba(0xffffff14).into() }
    pub fn pcl_key_hover() -> Hsla { rgba(0xffffff29).into() }
    pub fn pcl_key_edge() -> Hsla { rgba(0xffffff2e).into() }
    /// .pcl-in's edge (white at .3).
    pub fn pcl_in_edge() -> Hsla { rgba(0xffffff4d).into() }
    pub fn pcl_err() -> Hsla { rgb(0xfca5a5).into() }
    /// Cru's ring (#cru-spot): 6 px out from its target, a 2 px edge; its note
    /// (#cru-spot-note) at most 320 wide, 12 px from the target, its shadow
    /// 0 10px 30px rgba(0,0,0,.45).
    pub const CRU_SPOT_PAD: Pixels = px(6.);
    pub const CRU_SPOT_EDGE: Pixels = px(2.);
    pub const CRU_NOTE_MAX_W: Pixels = px(320.);
    pub const CRU_NOTE_GAP: Pixels = px(12.);
    pub const CRU_NOTE_SHADOW_Y: Pixels = px(10.);
    pub const CRU_NOTE_SHADOW_BLUR: Pixels = px(30.);
    /// #cru-spot-note: kept this far inside the window; its line height; its 1 px edges, both sides.
    pub const CRU_NOTE_EDGE: Pixels = px(8.);
    pub const LH_CRU_NOTE: f32 = 1.4;
    pub const CRU_NOTE_BORDERS: Pixels = px(2.);
    /// The kid screen's thinking dots (.kid-dots: 14 px dots, 10 px apart, an 18 px row).
    pub const KID_DOT: Pixels = px(14.);
    pub const KID_DOTS_GAP: Pixels = px(10.);
    pub const KID_DOTS_H: Pixels = px(18.);
    /// How far they bob up (cvkdots: translateY(-5px) at the top).
    pub const KID_DOTS_RISE: f32 = 5.;
    /// Cru's reply line under the screen (20 px lines).
    pub const CRU_REPLY_LH: Pixels = px(20.);
    pub fn cru_note_shadow() -> Hsla { rgba(0x00000073).into() }
    // ── end desktop ──
    // ── chat ──
    /// The chat log (claude-chat.js's CSS): "Go to the newest message" (38
    /// round, its arrow 18, its dot 10), the copy button on code and links
    /// (24 x 22, its icon 13), an open thinking block's height before it
    /// scrolls (260), the floating dock's widest (the web's 420).
    pub const LOG_JUMP: Pixels = px(32.);
    pub const LOG_JUMP_ICON: Pixels = px(14.);
    pub const LOG_COPY_W: Pixels = px(24.);
    pub const LOG_COPY_H: Pixels = px(24.);
    pub const LOG_COPY_ICON: Pixels = px(13.);
    pub const LOG_THINK_MAX: Pixels = px(260.);
    pub const LOG_DOCK_MAX_W: Pixels = px(420.);
    // ── end chat ──
    // ── usage history (shell.css `shl-usage`, info.css `inf-uc`) ──
    /// The meters' names in the usage history are one width, so their tracks start in one line (.shl-um 84).
    pub const USAGE_METER_L_W: Pixels = px(84.);
    /// The dialog's heading, "Usage": 15/500 on a 1.4 line (.shl-usage__h).
    pub const USAGE_H_LH: f32 = 1.4;
    /// The chart: 300 high, its plot inside pads of 40 left (the % labels), 58 right (the line's name), 16 above
    /// and 28 below (the time ticks); a day's tick takes 48 at least.
    pub const UC_H: Pixels = px(300.);
    pub const UC_PAD_L: f32 = 40.;
    pub const UC_PAD_R: f32 = 58.;
    pub const UC_PAD_T: f32 = 16.;
    pub const UC_PAD_B: f32 = 28.;
    pub const UC_TICK_MIN: f32 = 48.;
    /// A target line's dashes (5 4) and its opacity; the "now" mark's and the pointer's guide's dashes (3 3).
    pub const UC_DASH_TARGET: [f32; 2] = [5., 4.];
    pub const UC_TARGET_O: f32 = 0.6;
    pub const UC_DASH_MARK: [f32; 2] = [3., 3.];
    /// The bands' gradients, top to bottom: under pace `ok` at 40% to 6%, over pace the ramp's far end at 50% to
    /// its near end at 10%; the legend's under-pace swatch `ok` at 30%.
    pub const UC_UNDER_A: [f32; 2] = [0.40, 0.06];
    pub const UC_OVER_A: [f32; 2] = [0.5, 0.1];
    pub const UC_UNDER_SWATCH_A: f32 = 0.30;
    /// The legend's line swatch, 16 × 2 (a band's is 16 × 8).
    pub const UC_SWATCH_W: Pixels = px(16.);
    pub const UC_SWATCH_H: Pixels = px(2.);
    /// The target's swatch is two dashes of 6, 4 apart, as a browser draws a 16-wide 2 px dashed edge.
    pub const UC_SWATCH_DASH: Pixels = px(6.);
    /// The read-out under the pointer: 220 wide, 10 right of the guide and 10 down, kept 6 inside the chart.
    pub const UC_TIP_W: Pixels = px(220.);
    pub const UC_TIP_OFF: f32 = 10.;
    pub const UC_TIP_IN: f32 = 6.;
    /// The "now" word's baseline under the plot's top (padT + 9), the % labels' gap to the plot (6) and their
    /// baseline under a grid line (3), the ticks' baseline above the chart's bottom (8).
    pub const UC_NOW_DY: f32 = 9.;
    pub const UC_AXIS_GAP: f32 = 6.;
    pub const UC_AXIS_DY: f32 = 3.;
    pub const UC_TICK_DY: f32 = 8.;
    /// The chart's lines draw in over this, once, when it opens or its range changes (ds.css `ds-draw`).
    pub const UC_DRAW_MS: u64 = 600;
    // ── end usage history ──
}

/// The bundled fonts (DejaVu, as the Slint client), so the look is the same
/// on every machine (a Linux without desktop fonts has no ".SystemUIFont").
const FONTS: &[&[u8]] = &[
    // The design system's faces (Geist, Geist Mono: assets/fonts/geist), first.
    include_bytes!("../assets/fonts/geist/geist_regular.ttf"),
    include_bytes!("../assets/fonts/geist/geist_medium.ttf"),
    include_bytes!("../assets/fonts/geist/geist_semibold.ttf"),
    include_bytes!("../assets/fonts/geist/geist_mono_regular.ttf"),
    include_bytes!("../assets/fonts/geist/geist_mono_medium.ttf"),
    // DejaVu: the fallback for what Geist does not draw (box drawing, arrows,
    // symbols in content), never chosen by name.
    include_bytes!("../assets/fonts/DejaVuSans.ttf"),
    include_bytes!("../assets/fonts/DejaVuSans-Bold.ttf"),
    include_bytes!("../assets/fonts/DejaVuSans-Oblique.ttf"),
    include_bytes!("../assets/fonts/DejaVuSans-BoldOblique.ttf"),
    include_bytes!("../assets/fonts/DejaVuSansMono.ttf"),
    include_bytes!("../assets/fonts/DejaVuSansMono-Bold.ttf"),
    // Emoji and symbols in content (a chat, a file): a Linux may have no
    // emoji font, so it shows boxes. Noto Emoji (OFL, monochrome) is the
    // fallback. The no-emoji rule is for our own UI only.
    include_bytes!("../assets/fonts/NotoEmoji.ttf"),
];

pub const EMOJI_FONT: &str = "Noto Emoji";
/// What Geist lacks falls back to these, in order.
pub const FALLBACK_FONT: &str = "DejaVu Sans";
pub const FALLBACK_MONO: &str = "DejaVu Sans Mono";

/// The window's face: Geist, then DejaVu, then the emoji.
pub fn ui_font() -> gpui::Font {
    gpui::Font {
        family: T::UI_FONT.into(),
        features: Default::default(),
        fallbacks: Some(gpui::FontFallbacks::from_fonts(vec![FALLBACK_FONT.to_string(), EMOJI_FONT.to_string()])),
        weight: Default::default(),
        style: Default::default(),
    }
}

/// The mono face (figures, paths, commands, timers): Geist Mono with tabular
/// figures, then DejaVu Sans Mono, then the emoji.
pub fn mono_font() -> gpui::Font {
    gpui::Font {
        family: T::MONO.into(),
        features: gpui::FontFeatures(std::sync::Arc::new(vec![("tnum".into(), 1)])),
        fallbacks: Some(gpui::FontFallbacks::from_fonts(vec![FALLBACK_MONO.to_string(), EMOJI_FONT.to_string()])),
        weight: Default::default(),
        style: Default::default(),
    }
}

/// gpui-component's own theme, every colour from the tokens (so no library
/// default ever shows): its buttons, inputs, menus, lists, popovers, switches,
/// tabs, tables, scrollbars, notifications.
pub fn theme_config(mode: &str) -> serde_json::Value {
    let hex = |c: Hsla| {
        let r = c.to_rgb();
        format!("#{:02x}{:02x}{:02x}{:02x}", (r.r * 255.).round() as u8, (r.g * 255.).round() as u8, (r.b * 255.).round() as u8, (r.a * 255.).round() as u8)
    };
    let (bg0, bg1, bg2, bg3) = (hex(T::bg0()), hex(T::bg1()), hex(T::bg2()), hex(T::bg3()));
    let (line, line2, t1, t2, t3) = (hex(T::line()), hex(T::line_2()), hex(T::t1()), hex(T::t2()), hex(T::t3()));
    let (accent, ok, warn, bad, white) = (hex(T::accent()), hex(T::ok()), hex(T::warn()), hex(T::bad()), hex(T::white()));
    let (okd, warnd, badd) = (hex(T::ok_dim()), hex(T::warn_dim()), hex(T::bad_dim()));
    let s = |i: usize| hex(T::series(i));
    let colors: Vec<(&str, String)> = vec![
        ("background", bg0.clone()),
        ("foreground", t1.clone()),
        ("border", line2.clone()),
        ("input.border", line2.clone()),
        ("ring", accent.clone()),
        ("caret", t1.clone()),
        ("selection.background", hex(T::selection())),
        ("link", accent.clone()),
        ("link.hover", accent.clone()),
        ("link.active", accent.clone()),
        ("overlay", hex(T::scrim())),
        ("window.border", line.clone()),
        ("button.background", bg2.clone()),
        ("button.foreground", t1.clone()),
        ("button.hover.background", bg3.clone()),
        ("button.active.background", bg3.clone()),
        ("button.primary.background", t1.clone()),
        ("button.primary.foreground", bg0.clone()),
        ("button.primary.hover.background", white.clone()),
        ("button.primary.active.background", white.clone()),
        ("button.secondary.background", bg2.clone()),
        ("button.secondary.foreground", t1.clone()),
        ("button.secondary.hover.background", bg3.clone()),
        ("button.secondary.active.background", bg3.clone()),
        ("button.danger.background", bg2.clone()),
        ("button.danger.foreground", bad.clone()),
        ("button.danger.hover.background", bg3.clone()),
        ("button.danger.active.background", bg3.clone()),
        ("button.success.background", bg2.clone()),
        ("button.success.foreground", ok.clone()),
        ("button.success.hover.background", bg3.clone()),
        ("button.success.active.background", bg3.clone()),
        ("button.warning.background", bg2.clone()),
        ("button.warning.foreground", warn.clone()),
        ("button.warning.hover.background", bg3.clone()),
        ("button.warning.active.background", bg3.clone()),
        ("button.info.background", bg2.clone()),
        ("button.info.foreground", t1.clone()),
        ("button.info.hover.background", bg3.clone()),
        ("button.info.active.background", bg3.clone()),
        ("primary.background", t1.clone()),
        ("primary.foreground", bg0.clone()),
        ("primary.hover.background", white.clone()),
        ("primary.active.background", white.clone()),
        ("secondary.background", bg2.clone()),
        ("secondary.foreground", t1.clone()),
        ("secondary.hover.background", bg3.clone()),
        ("secondary.active.background", bg3.clone()),
        ("danger.background", badd.clone()),
        ("danger.foreground", bad.clone()),
        ("danger.hover.background", badd.clone()),
        ("danger.active.background", badd.clone()),
        ("success.background", okd.clone()),
        ("success.foreground", ok.clone()),
        ("success.hover.background", okd.clone()),
        ("success.active.background", okd.clone()),
        ("warning.background", warnd.clone()),
        ("warning.foreground", warn.clone()),
        ("warning.hover.background", warnd.clone()),
        ("warning.active.background", warnd.clone()),
        ("info.background", bg3.clone()),
        ("info.foreground", t2.clone()),
        ("info.hover.background", bg3.clone()),
        ("info.active.background", bg3.clone()),
        ("muted.background", bg2.clone()),
        ("muted.foreground", t3.clone()),
        ("accent.background", bg3.clone()),
        ("accent.foreground", t1.clone()),
        ("popover.background", bg2.clone()),
        ("popover.foreground", t1.clone()),
        ("list.background", bg1.clone()),
        ("list.active.background", bg3.clone()),
        ("list.active.border", line2.clone()),
        ("list.hover.background", bg3.clone()),
        ("list.even.background", bg1.clone()),
        ("list.head.background", bg1.clone()),
        ("list.highlight.foreground", t1.clone()),
        ("table.background", bg1.clone()),
        ("table.active.background", bg3.clone()),
        ("table.active.border", line2.clone()),
        ("table.even.background", bg1.clone()),
        ("table.head.background", bg1.clone()),
        ("table.head.foreground", t2.clone()),
        ("table.hover.background", bg2.clone()),
        ("table.row.border", line.clone()),
        ("table.foot.background", bg1.clone()),
        ("table.foot.foreground", t2.clone()),
        ("tab.background", "#00000000".to_string()),
        ("tab.active.background", bg3.clone()),
        ("tab.active.foreground", t1.clone()),
        ("tab.foreground", t2.clone()),
        ("tab_bar.background", bg1.clone()),
        ("tab_bar.segmented.background", bg0.clone()),
        ("switch.background", bg3.clone()),
        ("switch.thumb.background", t3.clone()),
        ("slider.background", t2.clone()),
        ("slider.thumb.background", t1.clone()),
        ("progress.bar.background", t2.clone()),
        ("scrollbar.background", "#00000000".to_string()),
        ("scrollbar.thumb.background", line2.clone()),
        ("scrollbar.thumb.hover.background", t3.clone()),
        ("sidebar.background", bg1.clone()),
        ("sidebar.foreground", t2.clone()),
        ("sidebar.border", line.clone()),
        ("sidebar.accent.background", bg3.clone()),
        ("sidebar.accent.foreground", t1.clone()),
        ("sidebar.primary.background", t1.clone()),
        ("sidebar.primary.foreground", bg0.clone()),
        ("title_bar.background", bg1.clone()),
        ("title_bar.border", line.clone()),
        ("status_bar.background", bg1.clone()),
        ("status_bar.border", line.clone()),
        ("group_box.background", bg2.clone()),
        ("group_box.foreground", t1.clone()),
        ("group_box.title.foreground", t2.clone()),
        ("description_list.label.background", bg2.clone()),
        ("description_list.label.foreground", t2.clone()),
        ("accordion.background", bg1.clone()),
        ("skeleton.background", bg3.clone()),
        ("drag.border", accent.clone()),
        ("drop_target.background", bg3.clone()),
        ("chart.1", s(0)),
        ("chart.2", s(1)),
        ("chart.3", s(2)),
        ("chart.4", s(3)),
        ("chart.5", s(4)),
        ("chart.bullish", ok.clone()),
        ("chart.bearish", bad.clone()),
        ("chart.grid", line.clone()),
        ("base.blue", s(0)),
        ("base.blue.light", s(0)),
        ("base.cyan", s(2)),
        ("base.cyan.light", s(2)),
        ("base.green", ok.clone()),
        ("base.green.light", ok.clone()),
        ("base.magenta", s(4)),
        ("base.magenta.light", s(4)),
        ("base.red", bad.clone()),
        ("base.red.light", bad.clone()),
        ("base.yellow", warn.clone()),
        ("base.yellow.light", warn.clone()),
    ];
    serde_json::json!({
        "name": "Crundi", "mode": mode,
        "font.family": T::UI_FONT, "font.size": f32::from(T::BTN_TEXT),
        "mono_font.family": T::MONO, "mono_font.size": f32::from(T::TX_META),
        "radius": f32::from(T::R_CTL) as usize, "radius.lg": f32::from(T::R_CARD) as usize,
        "shadow": false,
        "colors": serde_json::Value::Object(colors.into_iter().map(|(k, v)| (k.to_string(), serde_json::Value::String(v))).collect())
    })
}

/// The code editor's colours: the kit's dark highlight with the web's
/// `codeLook` laid over it (the series tokens, `t1` names, `t3` comments).
pub fn code_look() -> std::sync::Arc<gpui_component::highlighter::HighlightTheme> {
    use gpui_component::highlighter::HighlightTheme;
    let base = HighlightTheme::default_dark();
    let Ok(mut v) = serde_json::to_value(&*base) else { return base };
    let hex = |c: Hsla| { let r = gpui::Rgba::from(c); format!("#{:02x}{:02x}{:02x}", (r.r * 255.).round() as u8, (r.g * 255.).round() as u8, (r.b * 255.).round() as u8) };
    let s = |i: usize| hex(T::series(i));
    let (t1, t3, bad) = (hex(T::t1()), hex(T::t3()), hex(T::bad()));
    let look: [(&str, String); 28] = [
        ("keyword", s(4)), ("boolean", s(4)), ("string", s(6)), ("string.regex", s(6)), ("string.special", s(6)), ("string.escape", s(1)),
        ("number", s(1)), ("constant", s(1)), ("function", s(0)), ("label", s(0)), ("type", s(2)), ("enum", s(2)), ("constructor", s(2)),
        ("tag", s(7)), ("title", t1.clone()), ("attribute", s(5)), ("property", t1.clone()), ("variable", t1.clone()), ("variable.special", t1.clone()),
        ("operator", t1.clone()), ("punctuation", t1.clone()), ("punctuation.bracket", t1.clone()), ("punctuation.delimiter", t1),
        ("comment", t3.clone()), ("comment.doc", t3.clone()), ("link_uri", s(0)),
        // A Markdown heading's "#" and a list's mark, as the web's processing marks.
        ("punctuation.special", t3.clone()), ("punctuation.list_marker", t3),
    ];
    let syn = &mut v["style"]["syntax"];
    if !syn.is_object() { *syn = serde_json::json!({}); }
    for (k, c) in look { syn[k] = serde_json::json!({ "color": c }); }
    syn["link_text"] = serde_json::json!({ "color": s(0) });
    // A Markdown heading as the web's Files shows it: its words white and bold.
    syn["title"]["font_weight"] = serde_json::json!(T::W_BOLD.0 as u16);
    let _ = bad;
    serde_json::from_value::<HighlightTheme>(v).map(std::sync::Arc::new).unwrap_or(base)
}

pub fn init(cx: &mut App) {
    let _ = cx.text_system().add_fonts(FONTS.iter().map(|f| std::borrow::Cow::Borrowed(*f)).collect());
    let dark = serde_json::from_value::<gpui_component::ThemeConfig>(theme_config("dark"));
    let light = serde_json::from_value::<gpui_component::ThemeConfig>(theme_config("light"));
    let (Ok(dark), Ok(light)) = (dark, light) else { eprintln!("[gpui] the theme did not parse"); return };
    let (dark, light) = (std::rc::Rc::new(dark), std::rc::Rc::new(light));
    let t = gpui_component::Theme::global_mut(cx);
    t.dark_theme = dark.clone();
    t.light_theme = light;
    t.apply_config(&dark);
    gpui_component::Theme::change(gpui_component::ThemeMode::Dark, None, cx);
    // The code editor's highlighting for a dark ground (the config has no
    // highlight of its own, so it kept the light one: dark blue on dark).
    gpui_component::Theme::global_mut(cx).highlight_theme = code_look();
    // The carets stand still: `crundi_widgets::init` says so for every field.
    // The toast where the web puts it: under the top bar, at the right edge
    // (top: the bar's height and sp-10; right sp-16), at most a dialog's width wide.
    let n = &mut gpui_component::Theme::global_mut(cx).notification;
    n.margins.top = T::TOPBAR_H + T::SP_10;
    n.margins.right = T::SP_16;
    n.width = T::DIALOG_W_LG;
    // What was written through global_mut reaches the base layer only when
    // pushed down (F109).
    gpui_component::Theme::sync_base(cx);
}

/// A CSS cubic-bezier(x1, y1, x2, y2) at progress `t` (0..1): the curve's y
/// where its x is `t` (Newton's method, then bisection, as browsers do).
pub fn cubic_bezier(x1: f32, y1: f32, x2: f32, y2: f32, t: f32) -> f32 {
    let t = t.clamp(0., 1.);
    let bx = |u: f32| 3. * x1 * u * (1. - u) * (1. - u) + 3. * x2 * u * u * (1. - u) + u * u * u;
    let by = |u: f32| 3. * y1 * u * (1. - u) * (1. - u) + 3. * y2 * u * u * (1. - u) + u * u * u;
    let dx = |u: f32| 3. * x1 * (1. - u) * (1. - u) + 6. * (x2 - x1) * u * (1. - u) + 3. * (1. - x2) * u * u;
    let mut u = t;
    for _ in 0..8 {
        let e = bx(u) - t;
        if e.abs() < 1e-5 { return by(u); }
        let d = dx(u);
        if d.abs() < 1e-6 { break; }
        u = (u - e / d).clamp(0., 1.);
    }
    let (mut lo, mut hi) = (0f32, 1f32);
    u = t;
    for _ in 0..30 {
        let x = bx(u);
        if (x - t).abs() < 1e-5 { break; }
        if x < t { lo = u } else { hi = u }
        u = (lo + hi) / 2.;
    }
    by(u)
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_theme_parses_in_both_modes() {
        for m in ["dark", "light"] {
            assert!(serde_json::from_value::<gpui_component::ThemeConfig>(super::theme_config(m)).is_ok(), "{m}");
        }
    }

    /// The code editor's highlight is the web's codeLook.
    #[test]
    fn the_code_editor_takes_the_webs_code_colours() {
        use super::{code_look, T};
        let t = code_look();
        let v = serde_json::to_value(&*t).unwrap();
        let k = serde_json::to_value(T::syn_keyword()).unwrap();
        assert_eq!(v["style"]["syntax"]["keyword"]["color"], k, "keywords are series-5");
        assert_eq!(v["style"]["syntax"]["comment"]["color"], serde_json::to_value(T::t3()).unwrap());
    }

    /// T2: the paths gpui's SVG renderer loads (vendor/gpui/src/svg_renderer.rs
    /// load_bundled_fonts) are served, and the icons still are.
    #[test]
    fn the_tokens_are_the_design_systems() {
        use super::T;
        let hex = |c: gpui::Hsla| { let r = c.to_rgb(); ((r.r * 255.).round() as u32) << 24 | ((r.g * 255.).round() as u32) << 16 | ((r.b * 255.).round() as u32) << 8 | (r.a * 255.).round() as u32 };
        // docs/design-system.md, "Tokens and migration" (alpha: .07 -> 0x12, .12 -> 0x1f, .14 -> 0x24, .55 -> 0x8c).
        for (c, v) in [(T::bg0(), 0x0e0f11ff), (T::bg1(), 0x141518ff), (T::bg2(), 0x1a1b1fff), (T::bg3(), 0x212226ff),
            (T::line(), 0xe6e8ee12), (T::line_2(), 0xe6e8ee1f), (T::t1(), 0xe7e8ebff), (T::t2(), 0xa2a4acff), (T::t3(), 0x6b6e77ff),
            (T::accent(), 0x8b8ef5ff), (T::ok(), 0x5fb98aff), (T::warn(), 0xd6a24aff), (T::bad(), 0xd0736cff),
            (T::ok_dim(), 0x5fb98a24), (T::warn_dim(), 0xd6a24a24), (T::bad_dim(), 0xd0736c24), (T::scrim(), 0x0000008c),
            (T::series(0), 0x68b2efff), (T::series(7), 0xe39096ff)] {
            assert!(hex(c).abs_diff(v) <= 0x01010101, "{:08x} != {v:08x}", hex(c));
        }
        // The old names are the new values.
        assert_eq!(T::bg(), T::bg0()); assert_eq!(T::border(), T::line_2()); assert_eq!(T::text_muted(), T::t3()); assert_eq!(T::red(), T::bad());
        assert_eq!((T::H_PILL, T::H_SM, T::H_CTL, T::H_FIELD, T::H_ROW), (gpui::px(24.), gpui::px(28.), gpui::px(32.), gpui::px(40.), gpui::px(48.)));
        assert_eq!((T::R_CTL, T::R_CARD, T::R_SHEET), (gpui::px(8.), gpui::px(12.), gpui::px(16.)));
        assert_eq!((T::FAST.as_millis(), T::ENTER.as_millis()), (120, 180));
    }

    /// The web's `:root` (src/webapp-html.js), read from the file: every
    /// colour, size and radius the client shares with it is the same.
    #[test]
    fn the_tokens_are_the_webs_root() {
        use super::T;
        let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../src/webapp-html.js");
        let src = std::fs::read_to_string(p).unwrap().replace("\r\n", "\n");
        let a = src.find(":root {").unwrap();
        let root = &src[a..a + src[a..].find('}').unwrap()];
        let var = |name: &str| -> String {
            let k = format!("--{name}:");
            let i = root.find(&k).unwrap_or_else(|| panic!("no --{name}")) + k.len();
            root[i..].split(';').next().unwrap().trim().to_string()
        };
        // "#rrggbb" or "rgba(r,g,b,a)" as 0xRRGGBBAA.
        let css = |v: &str| -> u32 {
            if let Some(h) = v.strip_prefix('#') { return u32::from_str_radix(h, 16).unwrap() << 8 | 0xff; }
            let n: Vec<f32> = v.trim_start_matches("rgba(").trim_end_matches(')').split(',').map(|x| x.trim().parse().unwrap()).collect();
            (n[0] as u32) << 24 | (n[1] as u32) << 16 | (n[2] as u32) << 8 | (n[3] * 255.).round() as u32
        };
        let hex = |c: gpui::Hsla| { let r = c.to_rgb(); ((r.r * 255.).round() as u32) << 24 | ((r.g * 255.).round() as u32) << 16 | ((r.b * 255.).round() as u32) << 8 | (r.a * 255.).round() as u32 };
        let colours = [("bg0", T::bg0()), ("bg1", T::bg1()), ("bg2", T::bg2()), ("bg3", T::bg3()), ("line", T::line()), ("line-2", T::line_2()),
            ("t1", T::t1()), ("t2", T::t2()), ("t3", T::t3()), ("accent", T::accent()), ("ok", T::ok()), ("warn", T::warn()), ("bad", T::bad()),
            ("ok-dim", T::ok_dim()), ("warn-dim", T::warn_dim()), ("bad-dim", T::bad_dim()), ("brand-1", T::brand_1()), ("brand-2", T::brand_2()),
            ("brand-warm", T::brand_warm()), ("cru-listen", T::cru_listen()), ("cru-think", T::cru_think()), ("cru-speak", T::cru_speak()), ("scrim", T::scrim())];
        for (n, c) in colours { assert!(hex(c).abs_diff(css(&var(n))) <= 0x01010101, "--{n}: {:08x} != {}", hex(c), var(n)); }
        for i in 0..8 { let n = format!("series-{}", i + 1); assert!(hex(T::series(i)).abs_diff(css(&var(&n))) <= 0x01010101, "--{n}"); }
        let px = |n: &str| -> f32 { var(n).trim_end_matches("px").parse().unwrap() };
        for (n, v) in [("s-05", T::S_05), ("s-1", T::S_1), ("s-2", T::S_2), ("s-3", T::S_3), ("s-4", T::S_4), ("s-5", T::S_5), ("s-6", T::S_6), ("s-8", T::S_8),
            ("h-pill", T::H_PILL), ("h-sm", T::H_SM), ("h-ctl", T::H_CTL), ("h-field", T::H_FIELD), ("h-row", T::H_ROW),
            ("r-ctl", T::R_CTL), ("r-card", T::R_CARD), ("r-panel", T::R_PANEL), ("r-sheet", T::R_SHEET)] {
            assert_eq!(f32::from(v), px(n), "--{n}");
        }
        assert_eq!(format!("{}ms", T::FAST.as_millis()), var("t-fast"));
        assert_eq!(format!("{}ms", T::ENTER.as_millis()), var("t-enter"));
        assert!(var("sans").starts_with(&format!("\"{}\"", T::SANS)) && var("mono").starts_with(&format!("\"{}\"", T::MONO_DS)));
    }

    /// The secondary words stay readable on a card: t2 on bg2 at least 4.5:1 (WCAG AA).
    #[test]
    fn t2_reads_on_bg2() {
        use super::T;
        let lum = |c: gpui::Hsla| { let r = c.to_rgb(); let f = |v: f32| if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }; 0.2126 * f(r.r) + 0.7152 * f(r.g) + 0.0722 * f(r.b) };
        let ratio = (lum(T::t2()) + 0.05) / (lum(T::bg2()) + 0.05);
        assert!(ratio >= 4.5, "{ratio}");
    }

    #[test]
    fn the_one_curve() {
        let e = super::T::ease;
        assert!(e(0.).abs() < 1e-4 && (e(1.) - 1.).abs() < 1e-4);
        // cubic-bezier(.2,.7,.2,1) rises fast: past 0.8 at half way, and never falls.
        assert!(e(0.5) > 0.8 && e(0.5) < 0.95, "{}", e(0.5));
        let mut last = 0.;
        for i in 0..=100 { let v = e(i as f32 / 100.); assert!(v + 1e-4 >= last); last = v; }
    }

    #[test]
    fn serves_crundis_icons() {
        use gpui::AssetSource;
        let a = super::AllAssets;
        // Its own path, and in place of the lucide one a screen asks for.
        let own = a.load("crundi-icons/check.svg").unwrap().unwrap();
        assert!(std::str::from_utf8(&own).unwrap().contains("stroke-width=\"1.5\""));
        assert_eq!(a.load("icons/check.svg").unwrap().unwrap(), own);
        // A kept lucide name still comes from the catalog.
        assert!(!std::str::from_utf8(&a.load("icons/bot.svg").unwrap().unwrap()).unwrap().contains("stroke-width=\"1.5\""));
        assert!(a.list("crundi-icons/").unwrap().len() >= 167);
        for i in super::Ico::ALL { assert!(i.svg().starts_with("<svg") && i.svg().ends_with("</svg>"), "{}", i.name()); }
    }

    #[test]
    fn bundles_geist() {
        for f in super::FONTS.iter().take(5) { assert!(f.len() > 100_000 && f[..4] == [0, 1, 0, 0]); }
    }

    #[test]
    fn serves_the_svg_renderer_fonts() {
        use gpui::AssetSource;
        for p in ["fonts/ibm-plex-sans/IBMPlexSans-Regular.ttf", "fonts/lilex/Lilex-Regular.ttf"] {
            let d = super::AllAssets.load(p).expect(p).expect(p);
            assert!(d.len() > 100_000 && d[..4] == [0, 1, 0, 0], "{p}");
        }
        assert!(super::AllAssets.list("icons/").unwrap().len() > 100);
    }
}
