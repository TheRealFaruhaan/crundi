//! This machine: its figures every 2 s, and their drawing.

use super::*;

/// The machine's numbers every 2 s while Info is on show (ensureStatsPolling).
pub(super) fn poll_start(cx: &mut App) {
    let task = cx.spawn(async move |cx: &mut AsyncApp| loop {
        cx.background_executor().timer(Duration::from_secs(2)).await;
        cx.update(|cx| poll(cx));
    });
    hush(cx, |s| s.poll = Some(task));
}

pub(super) fn poll(cx: &mut App) {
    crundi_shell::call(cx, |api| api.get("/api/stats"), |r, cx| {
        let Ok(d) = r else { return };
        let Some(sys) = d.get("system").filter(|x| x.is_object()).cloned() else { return };
        let cpu = sys.get("cpu").cloned().unwrap_or_default();
        let overall = cpu.get("overall").and_then(|x| x.as_f64());
        let cores: Vec<f64> = cpu.get("cores").and_then(|x| x.as_array()).map(|a| a.iter().map(|x| x.as_f64().unwrap_or(0.0)).collect()).unwrap_or_default();
        let hist: Vec<f64> = sys.pointer("/history/cpu").and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|x| x.as_f64()).collect()).unwrap_or_default();
        let s2 = Sys { cpu: rules::fmt_pct(overall), overall: overall.unwrap_or(0.0), cores, hist: rules::spark(&hist, 100.0), rows: rules::sys_rows(&sys) };
        // The same figures draw nothing.
        if ent(cx).read(cx).sys.as_ref() == Some(&s2) { return; }
        with_only(cx, "machine", |s, _| s.sys = Some(s2));
    });
}

pub(super) fn level_color(pct: f64) -> Hsla { match rules::level(pct) { 2 => T::red(), 1 => T::yellow(), _ => T::green() } }
pub(super) fn level_dim(pct: f64) -> Hsla { match rules::level(pct) { 2 => T::red_dim(), 1 => T::yellow_dim(), _ => T::green_dim() } }

impl InfoView {
    pub(super) fn sys_panel(&self, want: Want) -> Parts {
        let Some(sys) = &self.sys else { return Parts::one(quiet("Reading the machine…")).wanting(want) };
        let mut d = parts(T::SP_6).wanting(want).part(|| sys_line("CPU", sys.cpu.clone()));
        if !sys.cores.is_empty() {
            d = d.part(|| div().flex().h(T::SP_24 + T::SP_4).gap(T::SP_2).children(sys.cores.iter().map(|c| {
                let c = c.clamp(0.0, 100.0);
                div().flex_1().min_w_0().h_full().flex().flex_col().justify_end().rounded(T::SP_2).bg(T::bg_tertiary()).overflow_hidden()
                    .child(div().w_full().h(relative((c / 100.0) as f32)).bg(level_color(c)))
            })));
        }
        // The CPU history (sparkSvg): the area faint, the line over it.
        let pts = sys.hist.clone();
        let (fill, line) = (level_dim(sys.overall), level_color(sys.overall));
        d = d.part(|| div().w_full().h(T::SP_40).child(canvas(|_, _, _| (), move |b, _, window, _| {
            if pts.len() < 2 { return; }
            let at = |(x, y): (f32, f32)| point(b.origin.x + b.size.width * (x / 100.), b.origin.y + b.size.height * (y / 20.));
            let mut area = PathBuilder::fill();
            area.move_to(at(pts[0]));
            for p in &pts[1..] { area.line_to(at(*p)); }
            area.line_to(at((100., 20.)));
            area.line_to(at((0., 20.)));
            area.close();
            if let Ok(p) = area.build() { window.paint_path(p, fill); }
            let mut stroke = PathBuilder::stroke(px(1.));
            stroke.move_to(at(pts[0]));
            for p in &pts[1..] { stroke.line_to(at(*p)); }
            if let Ok(p) = stroke.build() { window.paint_path(p, line); }
        }).size_full()));
        for r in &sys.rows {
            d = d.part(|| match r {
                // .sys-block + .sys-block: 14 px between blocks (6 + 2 + 6).
                SysRow::Gap => div().h(T::SP_2),
                SysRow::Line(k, v) => sys_line(k.clone(), v.clone()),
                SysRow::Bar(p) => w::meter((*p / 100.0) as f32, level_color(*p), T::SP_6),
            });
        }
        d
    }
}
