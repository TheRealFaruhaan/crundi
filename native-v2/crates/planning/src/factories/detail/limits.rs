//! What a run may use: its time, handoffs, loops and usage as bars; Change
//! opens the fields of this run's own; whose actions ask first.

use super::{block, cols, hint, meter, say::{self, Limits}, sizes as z, Lims};
use crate::factories::{run::{bar::to_page, page::{time_words, Page}}, store::Part};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};

/// The usage limits' fields: their name at the server, their words, the least and the most.
const USAGE: [(&str, &str, f64, f64); 4] = [("pauseAt5h", "5-hour, pause at %", 50., 100.), ("pauseAtWeek", "Weekly, pause at %", 50., 100.), ("maxParallel", "People at once (0: any)", 0., 20.), ("oneAtATimeAbove", "One at a time above %", 0., 100.)];
const PACE: [(&str, &str, f64, f64); 2] = [("paceCeiling", "Always pause at %", 50., 100.), ("paceResumeBehind", "Resume when behind pace by (0: at reset)", 0., 50.)];

struct Field { key: String, words: String, lo: f64, hi: f64, box_: Entity<w::InputState> }
/// What is being changed: the limits as they were when Change was pressed, and the boxes.
struct Edit { was: Limits, usage: Vec<Field>, pace: bool, own: Vec<Field> }

pub struct LimitsView { page: Entity<Page>, part: Entity<Part<Lims>>, edit: Option<Edit>, _sub: Subscription }

impl LimitsView {
    pub fn new(page: &Entity<Page>, part: &Entity<Part<Lims>>, window: &mut Window, cx: &mut App) -> Entity<LimitsView> {
        let (page, part) = (page.clone(), part.clone());
        cx.new(|cx| { let mut v = LimitsView { page, edit: None, _sub: cx.observe_in(&part, window, |v: &mut LimitsView, _, window, cx| { v.fit(window, cx); cx.notify(); }), part }; v.fit(window, cx); v })
    }
    /// The boxes come with Change, holding what is saved, and go with Done. What is typed stays over every answer.
    fn fit(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let d = self.part.read(cx).get();
        if !d.change { self.edit = None; return; }
        if self.edit.is_some() { return; }
        let mut make = |key: String, words: String, lo: f64, hi: f64, now: f64| Field { box_: w::number_state(window, cx, &now.to_string(), Some(lo), Some(hi), 1.), key, words, lo, hi };
        let l = &d.l;
        let saved = |k: &str| l.usage[k].as_f64().unwrap_or(if k == "paceCeiling" { 100. } else { 0. });
        let usage = if l.usage.is_object() { USAGE.iter().chain(&PACE).map(|(k, words, lo, hi)| make((*k).into(), (*words).into(), *lo, *hi, saved(k))).collect() } else { vec![] };
        let mut own: Vec<Field> = vec![];
        if d.own {
            own.extend(l.loops.iter().map(|x| make(x.edge.clone(), say::loop_words(x), if x.max > 0 || x.used > 0 { x.used as f64 } else { 0. }, 1000., x.max as f64)));
            own.push(make("minutes".into(), format!("Time limit, minutes ({} used)", l.used_minutes), (l.used_minutes + 1) as f64, 10080., l.minutes as f64));
            own.push(make("handoffs".into(), format!("Handoff limit ({} made)", l.handoffs), (l.handoffs + 1) as f64, 10000., l.max_handoffs as f64));
        }
        self.edit = Some(Edit { was: l.clone(), usage, pace: l.usage["paceOnly"] == Value::Bool(true), own });
    }
    /// The number typed in a box; one that says none, or that its limits do not take, as the web's.
    fn typed(f: &Field, was: f64, cx: &App) -> f64 {
        let t = f.box_.read(cx).value().to_string();
        if t.trim() == was.to_string() { was } else { say::number(&t, f.lo, f.hi) }
    }
    /// What Apply sends: `what` "usage" or "run".
    fn body(&self, what: &str, cx: &App) -> Option<(&'static str, Value)> {
        let e = self.edit.as_ref()?;
        if what == "usage" {
            if e.usage.is_empty() { return None; }
            let fields: Vec<(&str, f64)> = e.usage.iter().filter(|f| e.pace || !PACE.iter().any(|p| p.0 == f.key)).map(|f| (f.key.as_str(), Self::typed(f, e.was.usage[&f.key].as_f64().unwrap_or(-1.), cx))).collect();
            return Some(("ctl:limits", say::usage_body(&e.was.usage, &fields, e.pace)));
        }
        let n = e.own.len().checked_sub(2)?;
        let of = |i: usize, was: i64| Self::typed(&e.own[i], was as f64, cx) as i64;
        let loops: Vec<i64> = e.was.loops.iter().enumerate().map(|(i, l)| of(i, l.max)).collect();
        let mut body = say::run_body(&e.was, &loops, of(n, e.was.minutes), of(n + 1, e.was.max_handoffs));
        body["action"] = json!("runLimits");
        Some(("ctl:runLimits", body))
    }
    pub fn apply(&mut self, what: &str, cx: &mut Context<Self>) -> bool {
        let Some((key, body)) = self.body(what, cx) else { return false };
        let page = self.page.clone();
        cx.defer(move |cx| page.update(cx, |p, cx| p.act(key, body, cx)));
        true
    }
    /// For the driver: a value in a field ("pace": "true").
    pub fn put(&mut self, key: &str, value: &str, window: &mut Window, cx: &mut Context<Self>) -> bool {
        let Some(e) = &mut self.edit else { return false };
        if key == "pace" { e.pace = value == "true"; cx.notify(); return true; }
        let Some(f) = e.usage.iter().chain(&e.own).find(|f| f.key == key) else { return false };
        let (b, v) = (f.box_.clone(), value.to_string());
        b.update(cx, |b, cx| b.set_value(v, window, cx));
        true
    }
    pub fn state(&self, cx: &App) -> Value {
        json!({ "fields": self.edit.iter().flat_map(|e| e.usage.iter().chain(&e.own)).map(|f| json!({ "key": f.key, "words": f.words, "value": f.box_.read(cx).value().to_string() })).collect::<Vec<_>>(), "pace": self.edit.as_ref().is_some_and(|e| e.pace),
            "usage": self.body("usage", cx).map(|b| b.1), "run": self.body("run", cx).map(|b| b.1) })
    }
    #[cfg(test)]
    pub fn boxes(&self) -> Vec<(String, Entity<w::InputState>)> { self.edit.iter().flat_map(|e| e.usage.iter().chain(&e.own)).map(|f| (f.key.clone(), f.box_.clone())).collect() }

    fn fields(&self, e: &Edit, busy: bool, cx: &mut Context<Self>) -> Div {
        let field = |f: &Field| div().flex_1().min_w_0().flex().flex_col().gap(z::HEAD_GAP).child(div().text_size(T::TX_META).text_color(T::t2()).child(f.words.clone())).child(w::number_input(&f.box_));
        let two = |fs: &[Field]| div().w_full().flex().flex_col().gap(T::S_2).children(fs.chunks(2).map(|p| div().w_full().flex().items_end().gap(T::S_2).children(p.iter().map(field)).when(p.len() == 1, |d| d.child(div().flex_1()))));
        let title = |t: String| div().text_size(T::TX_META).font_weight(T::W_500).text_color(T::t2()).child(t);
        let apply = |id: &'static str, what: &'static str, cx: &mut Context<Self>| div().flex().child(w::disabled(w::small_button(id, "Apply to this run", None, w::Kind::Primary), busy).on_click(cx.listener(move |v, _, _, cx| { v.apply(what, cx); })));
        let part = || div().w_full().min_w_0().flex().flex_col().gap(T::S_2).pt(T::S_2).border_t_1().border_color(T::line());
        let mut d = div().w_full().min_w_0().flex().flex_col().gap(T::S_3);
        if !e.usage.is_empty() {
            let me = cx.entity().downgrade();
            d = d.child(part().child(title(format!("Usage limits: {}", say::usage_words(&e.was.usage)))).child(two(&e.usage[..USAGE.len()]))
                .child(w::check("run-pace", "Pause only when ahead of pace", e.pace, move |on, _, cx| { let on = *on; let _ = me.update(cx, |v, cx| { if let Some(e) = &mut v.edit { e.pace = on; } cx.notify(); }); }))
                .when(e.pace, |d| d.child(two(&e.usage[USAGE.len()..])))
                .child(apply("run-limits-apply", "usage", cx)));
        }
        if let Some(n) = e.own.len().checked_sub(2) {
            d = d.child(part().child(title(format!("Run limits: {}", say::run_words(&e.was)))).children(e.own[..n].iter().map(|f| div().w_full().flex().child(field(f)))).child(two(&e.own[n..]))
                .child(hint("For this run only; the factory keeps its own. The Director is told, and a run stopped at a limit carries on once the new one leaves room.")).child(apply("run-own-apply", "run", cx)));
        }
        d
    }
}

/// One of two ways, with what it means under it (`.ds-opt`).
fn way(id: &'static str, title: &'static str, desc: &'static str, on: bool, off: bool, director: bool, bypass: bool) -> impl IntoElement {
    div().id(id).role(Role::RadioButton).aria_label(format!("{title}: {desc}")).aria_selected(on).flex_1().min_w_0().min_h(z::OPT_H).flex().flex_col().justify_center().gap(T::S_05).py(T::S_2).px(T::S_3).rounded(T::R_CTL).border_1()
        .border_color(if on { T::accent() } else { T::line_2() }).bg(if on { T::bg3() } else { T::bg2() })
        .child(div().w_full().truncate().text_size(T::TX).font_weight(T::W_500).line_height(relative(1.3)).child(title)).child(div().w_full().text_size(T::TX_META).line_height(relative(1.4)).text_color(T::t2()).child(desc))
        .map(|d| if off { d.opacity(T::O_OFF) } else { d.cursor_pointer().tab_index(0).hover(|d| d.bg(T::bg3())).focus_visible(|d| d.border_color(T::accent()).shadow(w::looks::ring(T::bg1()))).when(!on, |d| d.on_click(move |_, window, cx| to_page(move |p, cx| p.mode(director, bypass, cx))(window, cx))) })
}

impl Render for LimitsView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("fx-run-limits");
        let d = self.part.read(cx).get();
        let l = &d.l;
        let mut head = w::sect("run-limits", "Run limits").folds(d.open, to_page(|p, cx| p.fold("limits", cx)));
        if l.alive && (d.own || l.usage.is_object()) {
            let on = d.change;
            head = head.right(w::small_button("run-limits-change", if on { "Done" } else { "Change" }, None, w::Kind::Ghost).on_click(move |_, window, cx| to_page(move |p, cx| p.change(!on, cx))(window, cx)));
        }
        if !d.open { return block(head); }
        // (The clock's room is of its widest words, so it moves nothing as it counts.)
        let time = time_words(&d.time);
        let of = if time.time_of.is_empty() { String::new() } else { format!("\u{a0}{}", time.time_of) };
        let whole = format!("{}{of}", time.time);
        let usage = l.pause_at.map(|p| format!("pause at {p}%"));
        let names = (l.minutes > 0).then_some(("Time", whole.as_str())).into_iter().chain(l.rows.iter().map(|r| (r.name.as_str(), r.words.as_str()))).chain(usage.as_deref().map(|u| ("Usage", u)));
        let room = cols(names, window);
        let clock = match d.time.since { Some(at) => div().flex().child(w::elapsed("run-limit-time", at)).child(of.clone()).into_any_element(), None => whole.clone().into_any_element() };
        let off = !l.alive || d.busy;
        let label = |t: &'static str| div().pb(T::S_2).text_size(T::TX_META).text_color(T::t2()).child(t);
        block(head)
            .when(l.minutes > 0, |b| b.child(meter("Time", room, w::meter_line(d.elapsed as f32 / (l.minutes * 60_000) as f32, None, ""), clock)))
            .children(l.rows.iter().map(|r| {
                let bar = if r.segments { w::meter_steps(r.of as usize, r.used.min(r.of).max(0) as usize, r.used < r.of, if r.used >= r.of { "warn" } else { "" }) } else { w::meter_line(if r.of > 0 { r.used as f32 / r.of as f32 } else { 0. }, None, "") };
                meter(r.name.clone(), room, bar, r.words.clone())
            }))
            .children(l.pause_at.zip(usage).map(|(p, words)| meter("Usage", room, w::meter_line(0., Some(p as f32 / 100.), ""), words)))
            .children(self.edit.as_ref().map(|e| self.fields(e, d.busy, cx)))
            .child(div().w_full().flex().flex_col().gap(T::S_2).pt(T::S_2)
                .child(label("The Director\u{2019}s own actions"))
                .child(div().id("run-mode-director").role(Role::RadioGroup).aria_label("The Director\u{2019}s own actions").w_full().flex().gap(T::S_2).child(way("run-ask-me", "Ask me", "It asks before it acts", !l.trusts, off, true, false)).child(way("run-trust", "I trust the Director", "It acts without asking", l.trusts, off, true, true)))
                .child(label("The team\u{2019}s actions"))
                .child(div().id("run-mode-team").role(Role::RadioGroup).aria_label("The team\u{2019}s actions").w_full().flex().gap(T::S_2).child(way("run-ask-director", "Ask the Director", "Requests go up to it", !l.team_bypass, off, false, false)).child(way("run-bypass", "Bypass too", "The team acts without asking", l.team_bypass, off, false, true))))
    }
}
