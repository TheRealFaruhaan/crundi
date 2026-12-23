//! The date and time picker (DS › Date and time; `CrundiDS.when`, DSJ 3621
//! to 3926; redesign-7c 1.4), over the pure part in `crundi_core::when`
//! (held, as the web's and Android's, by scripts/fixtures/when.json).
//!
//! The field: 32 high (`bg2`, a `line_2` edge, radius 8), a 14 calendar or
//! clock in `t3`, "Thu 24 Dec 2026" and the time in mono, "Not set" in `t3`,
//! a 12 chevron. Pressed (or ↓ on it), a popover under it like a menu's
//! card, 8 in: a calendar (the month 13/500 between two chevrons, the
//! weekdays' letters 12 `t3`, 6 weeks of 32 cells, radius 8, mono 12.5:
//! today edged `line_2`, the chosen day `t1` with `bg0` figures, other
//! months' days `t3`, days out of reach at 40%) and, for a time, a column
//! 112 wide: the time typed (HH:MM) over the hours and the minutes by five
//! (216 high, rows of 32; the chosen `bg3` and `t1`). Clear when it may be
//! empty; Done when there is a time. A day chosen with no time takes 09:00.
//!
//! Keys: ← → ↑ ↓ a day and a week, PageUp / PageDown a month, Home / End
//! the week's ends, Enter chooses, Esc closes and keeps the old value; a
//! press outside keeps what was chosen. The week starts on the locale's
//! first day. Values are text ("YYYY-MM-DD", "HH:MM", "YYYY-MM-DDTHH:MM").

use crundi_core::when::{self as wh, WhenKind};
use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::input::{InputEvent, InputState};
use std::rc::Rc;

/// The limits and whether it may be empty.
#[derive(Clone, Default, Debug)]
pub struct WhenOpts {
    /// The earliest ("" none); a datetime's may be a day alone.
    pub min: String,
    pub max: String,
    /// It may be empty: the popover has Clear.
    pub optional: bool,
}

/// The picker: `value` as text, `on_change(new)` when the popover closes
/// with another value.
pub fn when(id: impl Into<ElementId>, kind: WhenKind, value: &str, opts: WhenOpts, on_change: impl Fn(String, &mut Window, &mut App) + 'static) -> When {
    When { id: id.into(), kind, value: wh::value(kind, value), opts, on_change: Rc::new(on_change), full: false }
}

#[derive(IntoElement)]
pub struct When {
    id: ElementId,
    kind: WhenKind,
    value: String,
    opts: WhenOpts,
    on_change: Rc<dyn Fn(String, &mut Window, &mut App)>,
    full: bool,
}

impl When {
    /// As wide as its parent.
    pub fn full(mut self) -> Self { self.full = true; self }
}

/// What the open picker holds between frames (a keyed state: its changes
/// redraw the view that draws it, nothing else).
struct St {
    open: bool,
    ring: bool,
    kind: WhenKind,
    min: String,
    max: String,
    day: String,
    time: String,
    draft: String,
    cleared: bool,
    /// The day under the keys, and the month shown ("YYYY-MM").
    cur: String,
    shown: String,
    today: String,
    first: u32,
    bad: bool,
    field: FocusHandle,
    pop: FocusHandle,
    input: Entity<InputState>,
    hours: ScrollHandle,
    mins: ScrollHandle,
    anchor: crate::Anchor,
    _sub: Subscription,
}

impl St {
    fn within(&self, d: &str) -> String {
        let (lo, hi) = (&self.min[..self.min.len().min(10)], &self.max[..self.max.len().min(10)]);
        if !lo.is_empty() && d < lo { lo.to_string() } else if !hi.is_empty() && d > hi { hi.to_string() } else { d.to_string() }
    }
    /// What is chosen so far, as the web's choose().
    fn choose(&mut self) {
        if self.kind == WhenKind::DateTime {
            if self.day.is_empty() { self.day = self.within(&self.today.clone()); }
            if self.time.is_empty() { self.time = wh::DEFAULT_TIME.into(); }
        }
        let v = match self.kind { WhenKind::Date => self.day.clone(), WhenKind::Time => self.time.clone(), WhenKind::DateTime => format!("{}T{}", self.day, self.time) };
        let (lo, hi) = (wh::limit_of(self.kind, &self.min), wh::limit_of(self.kind, &self.max));
        let v = wh::clamp(self.kind, &v, &lo, &hi);
        if self.kind.has_day() && v.len() >= 10 { self.day = v[..10].to_string(); }
        if self.kind.has_time() && v.len() >= 5 { self.time = v[v.len() - 5..].to_string(); }
        self.draft = v;
    }
    fn go(&mut self, d: String) { if d.is_empty() { return; } self.cur = self.within(&d); self.shown = self.cur[..7].to_string(); self.ring = true; }
    /// Is any minute from `from` to `to` (HH:MM) to be had on the chosen day?
    fn time_off(&self, from: &str, to: &str) -> bool {
        if self.kind == WhenKind::Time { return (!self.min.is_empty() && to < self.min.as_str()) || (!self.max.is_empty() && from > self.max.as_str()); }
        if self.day.is_empty() { return false; }
        (self.min.len() > 10 && format!("{}T{to}", self.day) < self.min) || (self.max.len() > 10 && format!("{}T{from}", self.day) > self.max)
    }
}

fn key_of(id: &ElementId, part: &str) -> ElementId { ElementId::from((SharedString::from(format!("{id}:{part}")), 0usize)) }

impl RenderOnce for When {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let (kind, value, opts, on_change) = (self.kind, self.value, self.opts, self.on_change);
        let st = window.use_keyed_state(key_of(&self.id, "when"), cx, |window, cx| {
            let input = cx.new(|cx| InputState::new(window, cx).placeholder("HH:MM"));
            // Typed words are taken as they become a time of three characters or more (or with a colon).
            let sub = cx.subscribe(&input, |s: &mut St, inp, e: &InputEvent, cx| {
                if !matches!(e, InputEvent::Change) { return; }
                let raw = inp.read(cx).value().to_string();
                let v = wh::typed(&raw);
                s.bad = false;
                if v.is_empty() || (raw.trim().len() < 3 && !raw.contains(':')) { cx.notify(); return; }
                if v != s.time { s.time = v; s.choose(); }
                cx.notify();
            });
            St { open: false, ring: false, kind, min: String::new(), max: String::new(), day: String::new(), time: String::new(), draft: String::new(), cleared: false,
                cur: String::new(), shown: String::new(), today: String::new(), first: wh::first_day(&wh::system_locale()), bad: false,
                field: cx.focus_handle(), pop: cx.focus_handle(), input, hours: ScrollHandle::new(), mins: ScrollHandle::new(), anchor: crate::Anchor::default(), _sub: sub }
        });
        // The limits as given this frame (no redraw for them).
        st.update(cx, |s, _| { s.kind = kind; s.min = wh::limit_of(kind, &opts.min); s.max = wh::limit_of(kind, &opts.max); });
        let s = st.read(cx);
        let (open, field_focus, anchor) = (s.open, s.field.clone(), s.anchor.clone());
        let (day_t, time_t) = wh::text(kind, &value);
        let set = !value.is_empty();

        // Open: from the value (or today), the popover taking the keys.
        let start = {
            let (st, value) = (st.clone(), value.clone());
            Rc::new(move |keyboard: bool, window: &mut Window, cx: &mut App| {
                let today = chrono::Local::now().format("%Y-%m-%d").to_string();
                let (input, pop, hours, mins, time) = st.update(cx, |s, cx| {
                    s.open = true; s.ring = keyboard; s.cleared = false; s.draft.clear(); s.bad = false; s.today = today.clone();
                    s.day = if kind.has_day() && value.len() >= 10 { value[..10].to_string() } else { String::new() };
                    s.time = if kind.has_time() && value.len() >= 5 { value[value.len() - 5..].to_string() } else { String::new() };
                    let d = if s.day.is_empty() { today.clone() } else { s.day.clone() };
                    s.cur = s.within(&d); s.shown = s.cur[..7].to_string();
                    cx.notify();
                    (s.input.clone(), s.pop.clone(), s.hours.clone(), s.mins.clone(), s.time.clone())
                });
                input.update(cx, |i, cx| i.set_value(time.clone(), window, cx));
                // The columns at what is chosen (the hours at 09 when nothing is).
                let t = if time.is_empty() { wh::DEFAULT_TIME.to_string() } else { time };
                hours.scroll_to_item(t[..2].parse::<usize>().unwrap_or(9).saturating_sub(3));
                mins.scroll_to_item((t[3..].parse::<usize>().unwrap_or(0) / 5).saturating_sub(3));
                window.focus(&pop, cx);
            })
        };
        // Close: `keep` takes what was chosen; Esc keeps the old value.
        let take = {
            let (st, value, on_change) = (st.clone(), value.clone(), on_change.clone());
            Rc::new(move |keep: bool, window: &mut Window, cx: &mut App| {
                let raw = st.read(cx).input.read(cx).value().to_string();
                let next = st.update(cx, |s, cx| {
                    if !s.open { return None; }
                    if keep && !s.cleared && s.kind.has_time() {
                        let v = wh::typed(&raw);
                        if !raw.trim().is_empty() && v.is_empty() { s.bad = true; cx.notify(); return None; }
                        if !v.is_empty() && v != s.time { s.time = v; s.choose(); }
                    }
                    s.open = false;
                    cx.notify();
                    let field = s.field.clone();
                    Some((if !keep { value.clone() } else if s.cleared { String::new() } else if s.draft.is_empty() { value.clone() } else { s.draft.clone() }, field))
                });
                let Some((next, field)) = next else { return };
                window.focus(&field, cx);
                if next != value { on_change(next, window, cx); }
            })
        };

        let (s1, s2) = (start.clone(), start.clone());
        let t1 = take.clone();
        let field = div().id(self.id).relative().flex().flex_none().items_center().gap(T::S_2).h(T::INPUT_H).px(T::INPUT_PAD_X).rounded(T::R_CTL)
            .bg(if open { T::bg3() } else { T::bg2() }).border_1().border_color(T::line_2()).text_size(T::TX)
            .when(self.full, |d| d.w_full())
            .cursor_pointer().track_focus(&field_focus).focus_visible(|s| s.border_color(T::accent()))
            .hover(|d| d.bg(T::bg3()))
            .child(div().flex().flex_none().text_color(T::t3()).child(crate::icon(if kind == WhenKind::Time { IconName::Clock } else { IconName::Calendar }, T::IC)))
            .child(div().flex_1().min_w_0().truncate().flex().items_center()
                .child(div().text_color(if set { T::t1() } else { T::t3() }).child(if !set { "Not set".to_string() } else if !day_t.is_empty() && !time_t.is_empty() { format!("{day_t}, ") } else { day_t.clone() }))
                .when(!time_t.is_empty(), |d| d.child(div().text_color(T::t1()).font_family(T::MONO_DS).child(time_t.clone()))))
            .child(div().flex().flex_none().text_color(T::t3()).child(crate::icon(IconName::ChevronDown, T::IC_CHEV)))
            // Found by what it shows (the driver's `find`).
            .child(crate::find::mark(if !set { "Not set".to_string() } else if !day_t.is_empty() && !time_t.is_empty() { format!("{day_t}, {time_t}") } else if day_t.is_empty() { time_t.clone() } else { day_t.clone() }))
            .on_click(move |e, window, cx| if open { t1(true, window, cx) } else { s1(e.is_keyboard(), window, cx) })
            .on_key_down(move |e, window, cx| if !open && e.keystroke.key == "down" { cx.stop_propagation(); s2(true, window, cx) })
            .child(anchor.measure());
        if !open { return field.into_any_element(); }
        let pop = popover(&st, kind, opts.optional && set, take, cx);
        let at = anchor.bounds();
        div().relative().flex_none().when(self.full, |d| d.w_full()).child(field)
            .child(deferred(anchored().position(point(at.origin.x, at.origin.y + at.size.height + T::S_1)).snap_to_window_with_margin(T::S_2).child(pop)).with_priority(2))
            .into_any_element()
    }
}

type Take = Rc<dyn Fn(bool, &mut Window, &mut App)>;

fn popover(st: &Entity<St>, kind: WhenKind, clear: bool, take: Take, cx: &App) -> Stateful<Div> {
    let s = st.read(cx);
    let mut body = div().flex().items_start().justify_center().gap(T::S_3);
    if kind.has_day() { body = body.child(calendar(st, s, take.clone())); }
    if kind.has_time() { body = body.child(times(st, s)); }
    let (k1, k2, k3) = (st.clone(), take.clone(), take.clone());
    let (cl, dn) = (st.clone(), take.clone());
    div().id("when-pop").occlude().track_focus(&s.pop).flex().flex_col().p(T::S_2)
        .bg(T::bg2()).border_1().border_color(T::line_2()).rounded(T::R_CARD).shadow(T::shadow_float())
        .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
        .on_mouse_down_out(move |_, window, cx| k3(true, window, cx))
        .on_key_down(move |e, window, cx| {
            let k = e.keystroke.key.as_str();
            if k == "escape" { cx.stop_propagation(); return k2(false, window, cx); }
            let on_pop = k1.read(cx).pop.is_focused(window);
            if k == "enter" {
                cx.stop_propagation();
                if on_pop && kind.has_day() {
                    let done = k1.update(cx, |s, cx| { s.day = s.cur.clone(); s.choose(); cx.notify(); kind == WhenKind::Date });
                    if done { k2(true, window, cx); }
                } else { k2(true, window, cx); }
                return;
            }
            if !on_pop || !kind.has_day() { return; }
            let moved = k1.update(cx, |s, cx| {
                let at = s.cur.clone();
                let w = wh::day_of(&at).map(|d| (chrono::Datelike::weekday(&d).num_days_from_sunday() + 7 - s.first) % 7).unwrap_or(0) as i64;
                let to = match k { "left" => wh::shift_day(&at, -1), "right" => wh::shift_day(&at, 1), "up" => wh::shift_day(&at, -7), "down" => wh::shift_day(&at, 7),
                    "pageup" => wh::shift_month(&at, -1), "pagedown" => wh::shift_month(&at, 1), "home" => wh::shift_day(&at, -w), "end" => wh::shift_day(&at, 6 - w), _ => return false };
                s.go(to); cx.notify(); true
            });
            if moved { cx.stop_propagation(); }
        })
        .child(body)
        .when(clear || kind.has_time(), |d| d.child(div().flex().items_center().justify_between().gap(T::S_2).mt(T::S_2)
            .child(div().when(clear, |d| d.child(crate::small_button("when-clear", "Clear", None, crate::Kind::Ghost)
                .on_click(move |_, window, cx| { cl.update(cx, |s, _| { s.cleared = true; s.draft.clear(); }); dn(true, window, cx); }))))
            .when(kind.has_time(), |d| {
                let (st, take) = (st.clone(), take.clone());
                d.child(crate::small_button("when-done", "Done", None, crate::Kind::Primary).on_click(move |_, window, cx| {
                    // Done with nothing chosen takes both (when.json whenNothingIsSet).
                    st.update(cx, |s, _| if s.draft.is_empty() && s.time.is_empty() && s.day.is_empty() { s.choose(); });
                    take(true, window, cx);
                }))
            })))
}

fn calendar(st: &Entity<St>, s: &St, take: Take) -> Div {
    let y: i32 = s.shown[..4].parse().unwrap_or(2026);
    let m: u32 = s.shown[5..7].parse().unwrap_or(1);
    let days = wh::grid(y, m, s.first);
    let (lo, hi) = (s.min.clone(), s.max.clone());
    let prev_off = !lo.is_empty() && s.shown.as_str() <= &lo[..lo.len().min(7)];
    let next_off = !hi.is_empty() && s.shown.as_str() >= &hi[..hi.len().min(7)];
    let turn = |st: &Entity<St>, n: i32| { let st = st.clone(); move |_: &ClickEvent, _: &mut Window, cx: &mut App| st.update(cx, |s, cx| {
        let to = wh::shift_month(&format!("{}-01", s.shown), n);
        s.cur = s.within(&to); s.shown = to[..7].to_string(); cx.notify();
    }) };
    let head = div().flex().items_center().gap(T::S_1).h(T::H_SM).mb(T::S_1)
        .child(crate::disabled(crate::icon_button("when-prev", IconName::ChevronLeft, "Earlier month").on_click(turn(st, -1)), prev_off))
        .child(div().flex_1().min_w_0().text_center().text_size(T::TX).line_height(relative(1.5)).font_weight(T::W_500).text_color(T::t1())
            .child(format!("{} {y}", wh::MONTH_NAMES[(m - 1) as usize])))
        .child(crate::disabled(crate::icon_button("when-next", IconName::ChevronRight, "Later month").on_click(turn(st, 1)), next_off));
    let mut g = div().flex().flex_col();
    g = g.child(div().flex().children((0..7).map(|i| div().w(T::WHEN_CELL).h(T::H_PILL).flex().items_center().justify_center()
        .text_size(T::TX_META).text_color(T::t3()).child(wh::DAY_NAMES[((s.first + i) % 7) as usize][..1].to_string()))));
    for r in 0..6 {
        let mut row = div().flex();
        for c in 0..7 {
            let d = days[r * 7 + c].clone();
            let (far, today, sel, off, at) = (&d[..7] != s.shown.as_str(), d == s.today, d == s.day, wh::day_off(&d, &lo, &hi), d == s.cur);
            let (st, take, dd) = (st.clone(), take.clone(), d.clone());
            let n: u32 = d[8..].parse().unwrap_or(1);
            row = row.child(div().id(("when-day", r * 7 + c)).w(T::WHEN_CELL).h(T::WHEN_CELL).flex().items_center().justify_center().rounded(T::R_CTL)
                .border_1().border_color(if today && !sel { T::line_2() } else { transparent_black() })
                .font_family(T::MONO_DS).text_size(T::TX_DESC)
                .text_color(if sel { T::bg0() } else if far { T::t3() } else { T::t1() })
                .when(sel, |d| d.bg(T::t1()))
                .when(at && s.ring, |d| d.border_2().border_color(T::accent()))
                .when(off, |d| d.opacity(T::O_OFF))
                .when(!off, |d| d.cursor_pointer().when(!sel, |d| d.hover(|d| d.bg(T::bg3())))
                    .on_click(move |_, window, cx| {
                        let done = st.update(cx, |s, cx| { s.cur = dd.clone(); s.day = dd.clone(); s.shown = dd[..7].to_string(); s.choose(); cx.notify(); s.kind == WhenKind::Date });
                        if done { take(true, window, cx); }
                    }))
                .child(n.to_string()));
        }
        g = g.child(row);
    }
    div().flex_none().flex().flex_col().child(head).child(g)
}

fn times(st: &Entity<St>, s: &St) -> Div {
    let (hh, mm) = if s.time.len() == 5 { (s.time[..2].parse::<i32>().unwrap_or(-1), s.time[3..].parse::<i32>().unwrap_or(-1)) } else { (-1, -1) };
    let col = |id: &'static str, n: usize, step: usize, scroll: &ScrollHandle| {
        let mut c = div().id(id).flex_1().min_w_0().h_full().flex().flex_col().overflow_y_scroll().track_scroll(scroll);
        for i in 0..n {
            let v = (i * step) as i32;
            let hour = id == "when-hours";
            let on = if hour { v == hh } else { v == mm };
            let (from, to) = if hour { (format!("{v:02}:00"), format!("{v:02}:59")) } else { let at = format!("{}:{v:02}", if hh < 0 { "09".to_string() } else { format!("{hh:02}") }); (at.clone(), at) };
            let off = s.time_off(&from, &to);
            let st = st.clone();
            c = c.child(div().id((id, i)).flex_none().h(T::WHEN_CELL).flex().items_center().justify_center().rounded(T::R_CTL)
                .font_family(T::MONO_DS).text_size(T::TX_DESC).text_color(if on { T::t1() } else { T::t2() })
                .when(on, |d| d.bg(T::bg3()))
                .when(off, |d| d.opacity(T::O_OFF))
                .when(!off, |d| d.cursor_pointer().hover(|d| d.bg(T::bg3()).text_color(T::t1())).on_click(move |_, window, cx| {
                    let (inp, t) = st.update(cx, |s, cx| {
                        s.time = if hour { format!("{v:02}:{}", if s.time.len() == 5 { s.time[3..].to_string() } else { "00".into() }) }
                            else { format!("{}:{v:02}", if s.time.len() == 5 { s.time[..2].to_string() } else { "09".into() }) };
                        s.bad = false; s.choose(); cx.notify();
                        (s.input.clone(), s.time.clone())
                    });
                    inp.update(cx, |i, cx| i.set_value(t, window, cx));
                }))
                .child(format!("{v:02}")));
        }
        c
    };
    div().flex_none().w(T::WHEN_TIME_W).flex().flex_col().gap(T::S_1)
        .child(Styled::h(crate::input(&s.input), T::INPUT_H_SM).font_family(T::MONO_DS).when(s.bad, |i| i.border_color(T::bad())))
        .child(div().flex().gap(T::S_1).h(T::WHEN_COLS_H)
            .child(col("when-hours", 24, 1, &s.hours))
            .child(col("when-mins", 12, 5, &s.mins)))
}
