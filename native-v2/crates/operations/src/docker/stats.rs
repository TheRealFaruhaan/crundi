//! A container's charts.

use super::*;

pub(super) fn start_stats(cx: &mut App) {
    upd(cx, |s| if let Some(d) = s.detail.as_mut() { d.samples.clear(); d.stats_msg = None; });
    stats_tick(cx);
    let task = cx.spawn(async move |cx: &mut AsyncApp| loop {
        cx.background_executor().timer(Duration::from_millis(2000)).await;
        let _ = cx.update(|cx| stats_tick(cx));
    });
    upd(cx, |s| s.stats_timer = Some(task));
}

pub(super) fn stats_tick(cx: &mut App) {
    let Some(id) = rd(cx, |s| if s.shown { s.detail.as_ref().map(|d| d.id.clone()) } else { None }) else { return };
    let want = id.clone();
    get(cx, format!("/api/docker/containers/stats?id={}", kit::enc(&id)), move |r, cx| {
        upd(cx, |s| {
            let Some(d) = s.detail.as_mut().filter(|d| d.id == want) else { return };
            match r {
                Err(e) => d.stats_msg = Some(eo(&e, "No numbers")),
                Ok(v) if !t(&v, "running") => {
                    d.stats_msg = Some("The container is not running, so there is nothing to measure.".into());
                    d.samples.clear();
                }
                Ok(v) => {
                    d.stats_msg = None;
                    if let Some(x) = v.get("stats").filter(|x| !x.is_null()) { d.samples.push(x.clone()); if d.samples.len() > 120 { d.samples.remove(0); } }
                }
            }
        });
    });
}

/// One chart (Stats): its title, value and line under it, two series on a
/// shared scale, their legends.
#[derive(Clone, Default)]
pub(super) struct Chart { pub(super) title: String, pub(super) value: String, pub(super) sub: String, pub(super) a: Vec<f32>, pub(super) b: Vec<f32>, pub(super) max: f32, pub(super) leg1: String, pub(super) leg2: String }

pub(super) fn charts(samples: &[Value]) -> (Vec<Chart>, String) {
    let Some(last) = samples.last() else { return (vec![], String::new()) };
    let col = |k: &str| samples.iter().map(|x| num(x, k)).collect::<Vec<_>>();
    let (cpu, mem) = (col("cpuPct"), col("memory"));
    let (rx, tx, br, bw) = (fmt::rates(samples, "netRx"), fmt::rates(samples, "netTx"), fmt::rates(samples, "blkRead"), fmt::rates(samples, "blkWrite"));
    let last_of = |a: &[Option<f64>]| a.last().copied().flatten();
    let mem_limit = num(last, "memoryLimit").filter(|x| *x > 0.0);
    let mk = |title: &str, value: String, sub: String, a: &[Option<f64>], b: Option<&[Option<f64>]>, hint: f64, leg: (String, String)| Chart {
        title: title.into(), value, sub, a: fmt::series(a), b: b.map(fmt::series).unwrap_or_default(),
        max: fmt::chart_max(&[a, b.unwrap_or(&[])], hint) as f32, leg1: leg.0, leg2: leg.1,
    };
    let cpus = ss(last, "cpus");
    let list = vec![
        mk("CPU", pct(num(last, "cpuPct")), if cpus.is_empty() || cpus == "0" { String::new() } else { format!("of one core \u{b7} {cpus} available") }, &cpu, None, 100.0, Default::default()),
        mk("MEMORY", bytes(num(last, "memory")), mem_limit.map(|l| format!("of {} ({})", bytes(Some(l)), pct(num(last, "memory").map(|m| m / l * 100.0)))).unwrap_or_default(), &mem, None, 0.0, Default::default()),
        mk("NETWORK", format!("{}/s", bytes(last_of(&rx))), "in".into(), &rx, Some(&tx), 0.0,
            (format!("in {}/s \u{b7} {} total", bytes(last_of(&rx)), bytes(num(last, "netRx"))), format!("out {}/s \u{b7} {} total", bytes(last_of(&tx)), bytes(num(last, "netTx"))))),
        mk("DISK", format!("{}/s", bytes(last_of(&br))), "read".into(), &br, Some(&bw), 0.0,
            (format!("read {} total", bytes(num(last, "blkRead"))), format!("write {} total", bytes(num(last, "blkWrite"))))),
    ];
    let mins = (samples.len() as f64 * 2.0 / 60.0 * 10.0).round() / 10.0;
    (list, format!("{} processes \u{b7} a sample every 2 seconds, the last {} minutes", ss(last, "pids"), mins))
}

impl Docker {
    pub(super) fn render_stats(&self, d: &Detail) -> Div {
        let p = div().flex().flex_col().gap(T::SP_12);
        if let Some(m) = &d.stats_msg { return p.child(quiet(m.clone())); }
        if d.samples.is_empty() { return p.child(quiet("Measuring\u{2026}")); }
        let (cs, note) = charts(&d.samples);
        let inks = [(T::accent(), T::accent()), (T::green(), T::green()), (T::docker_cyan(), T::docker_magenta()), (T::amber(), T::docker_red())];
        let chart = |c: &Chart, (c1, c2): (Hsla, Hsla)| {
            let fill = |c: Hsla| Hsla { a: T::DOCKER_FILL, ..c };
            let mut series = vec![w::Series { values: c.a.clone(), max: c.max, stroke: c1, fill: fill(c1) }];
            if !c.b.is_empty() { series.push(w::Series { values: c.b.clone(), max: c.max, stroke: c2, fill: fill(c2) }); }
            let leg = |col: Hsla, text: String| div().flex().items_center().gap(T::SP_4).child(div().size(T::SP_8).rounded(T::SP_2).bg(col))
                .child(div().font_family(T::MONO).text_size(T::TEXT_11).text_color(T::text_muted()).child(text));
            div().flex().flex_col().flex_1().min_w_0().gap(T::SP_8).px(T::SP_16).py(T::SP_12).rounded(T::R_FIELD).bg(T::bg_secondary()).border_1().border_color(T::border())
                .child(div().flex().items_end().gap(T::SP_10)
                    .child(div().text_size(T::TEXT_10).text_color(T::text_muted()).child(c.title.clone()))
                    .child(div().flex_1().min_w_0())
                    .child(div().font_family(T::MONO).text_size(T::TEXT_15).text_color(T::text()).child(c.value.clone()))
                    .when(!c.sub.is_empty(), |x| x.child(div().text_size(T::TEXT_11).text_color(T::text_muted()).child(c.sub.clone()))))
                .child(div().h(T::DOCKER_CHART_H).w_full().child(w::spark(series, fmt::CHART_N, Some(T::border_subtle())).size_full()))
                .when(!c.leg1.is_empty(), |x| x.child(div().flex().gap(T::SP_12).child(leg(c1, c.leg1.clone())).child(leg(c2, c.leg2.clone()))))
        };
        p.child(div().flex().gap(T::SP_12).child(chart(&cs[0], inks[0])).child(chart(&cs[1], inks[1])))
            .child(div().flex().gap(T::SP_12).child(chart(&cs[2], inks[2])).child(chart(&cs[3], inks[3])))
            .child(quiet(note))
    }
}
