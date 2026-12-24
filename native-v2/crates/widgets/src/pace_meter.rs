//! DS › Pacing meter (ds.css `.ds-meters`, `.ds-meter`; CrundiDS.meter and
//! meters in app/vendor/crundi-ds.js): drawn from `crundi_core::pace`'s
//! model, never by hand. A track of 7 segments (the week, 112 wide) or 5
//! (five hours, 80), 6 high, radius 2, 2 apart, on `bg3`; the fill is usage
//! in `t2`; only the stretch past the tick takes the over-pace colour (a mix
//! from the theme's "just ahead" to `bad`, by `Pace::over_mix`); the tick is
//! 2 × 12 on its point. The two meters are one button, `pace_meters`, 28
//! high: hover and press `bg2` (never `bg3`: the empty segments are `bg3`),
//! open `bg2` with an inset `line_2` ring. On the phone (`Meters::compact`)
//! the two stack in 44: short mono labels, 72-wide tracks, 5-high segments, a
//! 9-high tick, the figure alone (in the over colour when ahead), and a stale
//! pair has a 6 `t3` dot at its top right. Nothing here runs by a clock: a
//! meter is drawn again only when a sample comes.

use crundi_core::pace::{pace, Pace, PaceIn};
use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};

/// The over-pace colour at `mix` (0 just ahead, 1 at 25 points and past):
/// `pace_amber` to `bad`, channel by channel, as the web's mixHex.
pub fn over_colour(mix: f64) -> Hsla {
    let (a, b) = (Rgba::from(T::pace_amber()), Rgba::from(T::bad()));
    let t = mix.clamp(0.0, 1.0) as f32;
    let ch = |x: f32, y: f32| ((x + (y - x) * t) * 255.0).round() / 255.0;
    Hsla::from(Rgba { r: ch(a.r, b.r), g: ch(a.g, b.g), b: ch(a.b, b.b), a: 1.0 })
}

/// An empty model of `n` segments: a side the sample does not have.
pub fn no_sample(n: usize) -> Pace { pace(PaceIn { used: 0.0, resets_at: None, window_ms: 0, segments: n, now: 0 }) }

/// The track alone: its segments, their fill and over-pace stretch, the tick.
pub fn meter_track(m: &Pace) -> Div { track(m, false) }

fn track(m: &Pace, compact: bool) -> Div {
    let n = m.segs.len().max(1);
    let w = if compact { T::METER_C_W } else if n == 5 { T::METER_W5 } else { T::METER_W7 };
    let (h, seg_h) = if compact { (T::METER_C_TRACK_H, T::METER_C_SEG_H) } else { (T::METER_TRACK_H, T::METER_SEG_H) };
    let over = m.over_mix.map(over_colour).unwrap_or(T::pace_amber());
    let gap = T::S_05;
    let seg_w = (w - gap * (n as f32 - 1.0)) / n as f32;
    div().relative().flex().flex_none().items_center().gap(gap).w(w).h(h)
        .children(m.segs.iter().map(|s| {
            div().relative().flex_1().min_w_0().h(seg_h).overflow_hidden().rounded(T::METER_SEG_R).bg(T::bg3())
                .child(div().absolute().top_0().bottom_0().left_0().w(relative(s.fill as f32)).bg(T::t2()))
                .when(s.over > 0.0, |d| d.child(div().absolute().top_0().bottom_0().left(relative(s.fill as f32)).w(relative(s.over as f32)).bg(over)))
        }))
        .when_some(m.tick.as_ref(), |d, t| {
            let left = seg_w * (t.seg as f32 + t.at as f32) + gap * t.seg as f32 - T::METER_TICK_W / 2.0;
            d.child(div().absolute().top_0().left(left).w(T::METER_TICK_W).h(h).rounded(T::METER_TICK_W / 2.0).bg(T::t1()))
        })
}

/// One meter (`.ds-meter`): its label, the track, the figure, the pace word
/// (the over colour when ahead) and, with `show_reset`, the time to reset.
/// `empty`: no sample, so no figure and no word (unknown is not 0%).
pub fn pace_meter(label: impl Into<SharedString>, m: &Pace, empty: bool, show_reset: bool) -> Div { meter_of(label.into(), None, m, empty, show_reset) }

/// One meter of a list whose tracks start in one line (the usage history's,
/// `.shl-um`): its label `label_w` wide, no time to reset beside it.
pub fn pace_meter_in(label: impl Into<SharedString>, label_w: Pixels, m: &Pace, empty: bool) -> Div { meter_of(label.into(), Some(label_w), m, empty, false) }

fn meter_of(label: SharedString, label_w: Option<Pixels>, m: &Pace, empty: bool, show_reset: bool) -> Div {
    let over = m.over_mix.map(over_colour).unwrap_or(T::pace_amber());
    let word: SharedString = if empty { SharedString::default() } else { m.word.clone().into() };
    div().flex().flex_none().items_center().gap(T::S_2).whitespace_nowrap()
        .child(div().text_color(T::t3()).when_some(label_w, |d, w| d.flex_none().w(w)).child(label))
        .child(meter_track(m))
        .child(div().min_w(T::METER_V_W).font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t1())
            .child(if empty { SharedString::default() } else { format!("{}%", crundi_core::pace::round_half_up(m.used)).into() }))
        .when(!word.is_empty(), |d| d.child(div().text_color(if m.ahead { over } else { T::t3() }).child(word)))
        .when(show_reset && !m.reset.is_empty(), |d| d.child(div().font_family(T::MONO_DS).text_color(T::t3()).child(m.reset.clone())))
}

/// One meter of the phone's pair: the short label ("5h", "Wk"), the track,
/// the figure (the over colour when ahead; the word and reset are left out).
pub fn pace_meter_compact(short: impl Into<SharedString>, m: &Pace, empty: bool) -> Div {
    let over = m.over_mix.map(over_colour).unwrap_or(T::pace_amber());
    div().flex().flex_none().items_center().gap(T::METER_C_GAP).h(T::METER_C_ROW).text_size(T::TX_SMALL).whitespace_nowrap()
        .child(div().w(T::METER_C_S_W).font_family(T::MONO_DS).font_weight(T::W_500).text_size(T::METER_C_TX).text_color(T::t3()).child(short.into()))
        .child(track(m, true))
        .child(div().min_w(T::METER_C_V_W).flex().justify_end().font_family(T::MONO_DS).text_size(T::METER_C_TX)
            .text_color(if m.ahead && !empty { over } else { T::t1() })
            .child(if empty { SharedString::default() } else { format!("{}%", crundi_core::pace::round_half_up(m.used)).into() }))
}

/// What the pair shows.
#[derive(Clone, Copy, Default)]
pub struct Meters<'a> {
    /// The two sides; None: the sample does not have it.
    pub five: Option<&'a Pace>,
    pub week: Option<&'a Pace>,
    /// The sample is old: "last known" after the week.
    pub stale: bool,
    /// Never a sample: "Usage unavailable" in place of both.
    pub unavailable: bool,
    /// Its popover is open.
    pub open: bool,
    /// The phone's form: the two stacked in 44.
    pub compact: bool,
}

/// The pair, one button (`.ds-meters`): five hours, then the week (with
/// its time to reset, as the web's: five hours' is left out). The
/// caller adds the click, the tooltip (`core::pace::meters_words`' title)
/// and, for the keyboard, `looks::key_focus`.
pub fn pace_meters(id: impl Into<ElementId>, m: Meters) -> Stateful<Div> {
    let (e5, e7) = (no_sample(5), no_sample(7));
    if m.compact { return compact(id, m, &e5, &e7); }
    let d = div().id(id).relative().flex().flex_none().items_center().gap(T::S_4).h(T::H_SM).px(T::S_2).rounded(T::R_CTL)
        .text_size(T::TX_META).text_color(T::t3()).whitespace_nowrap().cursor_pointer()
        .hover(|s| s.bg(T::bg2())).active(|s| s.bg(T::bg2()))
        .when(m.open, |d| d.bg(T::bg2()).child(div().absolute().inset_0().rounded(T::R_CTL).border_1().border_color(T::line_2())));
    if m.unavailable { return d.child("Usage unavailable"); }
    d.child(match m.five { Some(p) => pace_meter("5 hours", p, false, false), None => pace_meter("5 hours", &e5, true, false) })
        .child(match m.week { Some(p) => pace_meter("Week", p, false, true), None => pace_meter("Week", &e7, true, true) })
        .when(m.stale, |d| d.child("last known"))
}

fn compact(id: impl Into<ElementId>, m: Meters, e5: &Pace, e7: &Pace) -> Stateful<Div> {
    // Never a sample: the two empty tracks (the phone has no room for the words).
    let (five, week) = if m.unavailable { (None, None) } else { (m.five, m.week) };
    div().id(id).relative().flex().flex_col().flex_none().items_end().justify_center().gap(T::S_05).h(T::METER_C_H).px(T::S_1)
        .when(m.stale, |d| d.pr(T::S_3)).rounded(T::R_CTL).cursor_pointer()
        .hover(|s| s.bg(T::bg2())).active(|s| s.bg(T::bg2()))
        .when(m.open, |d| d.bg(T::bg2()).child(div().absolute().inset_0().rounded(T::R_CTL).border_1().border_color(T::line_2())))
        .child(match five { Some(p) => pace_meter_compact("5h", p, false), None => pace_meter_compact("5h", e5, true) })
        .child(match week { Some(p) => pace_meter_compact("Wk", p, false), None => pace_meter_compact("Wk", e7, true) })
        .when(m.stale, |d| d.child(div().absolute().top(T::METER_C_GAP).right(T::S_05).size(T::METER_C_STALE).rounded_full().bg(T::t3())))
}

#[cfg(test)]
mod tests {
    use super::over_colour;
    use crundi_theme::T;
    use gpui::Rgba;

    /// The over colour's ends are the theme's two colours, and its middle is
    /// the web's mixHex of them (#f59e0b to #d0736c at .5: #e3893c).
    #[test]
    fn over_colour_mixes_like_the_web() {
        let hex = |c: gpui::Hsla| { let r = Rgba::from(c); ((r.r * 255.).round() as u32) << 16 | ((r.g * 255.).round() as u32) << 8 | (r.b * 255.).round() as u32 };
        assert_eq!(hex(over_colour(0.0)), hex(T::pace_amber()));
        assert_eq!(hex(over_colour(1.0)), hex(T::bad()));
        let want = u32::from_str_radix(crundi_core::pace::mix_hex(hex(T::pace_amber()), hex(T::bad()), 0.5).trim_start_matches('#'), 16).unwrap();
        let got = hex(over_colour(0.5));
        for s in [16, 8, 0] { assert!((((got >> s) & 0xff) as i32 - ((want >> s) & 0xff) as i32).abs() <= 1, "{got:06x} vs {want:06x}"); }
    }
}
