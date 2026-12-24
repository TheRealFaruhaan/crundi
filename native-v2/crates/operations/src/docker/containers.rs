//! The containers view.

use super::*;

pub(super) fn container_verb(id: &str, verb: &str, cx: &mut App) {
    let id = if id.is_empty() { rd(cx, |s| s.detail.as_ref().map(|d| d.id.clone()).unwrap_or_default()) } else { id.to_string() };
    let verb = verb.to_string();
    post(cx, "/api/docker/containers/action", json!({ "id": id, "action": verb }), move |r, cx| {
        match &r {
            Err(e) => kit::err(cx, &eo(e, &format!("Could not {verb} it"))),
            Ok(d) => {
                let w = match verb.as_str() { "start" => "Started ", "stop" => "Stopped ", "restart" => "Restarted ", "pause" => "Paused ", "unpause" => "Resumed ", _ => "Killed " };
                kit::ok(cx, &format!("{w}{}", ss(d, "name")));
            }
        }
        if rd(cx, |s| s.detail.as_ref().is_some_and(|d| d.id == id)) {
            let v = verb.clone();
            refresh_head_then(true, cx, move |cx| {
                if v == "start" || v == "restart" || v == "unpause" {
                    follow_logs(cx);
                    if rd(cx, |s| s.detail.as_ref().is_some_and(|d| d.tab == "shell")) { open_shell(cx); }
                }
            });
        } else {
            load(false, cx);
        }
    });
}

pub(super) struct Ctr { pub(super) id: String, pub(super) name: String, pub(super) sub: String, pub(super) state: String, pub(super) chips: Vec<Chip>, pub(super) cpu: String, pub(super) mem: String, pub(super) act: &'static str }
pub(super) struct Bay { pub(super) id: String, pub(super) state: String, pub(super) tip: String }

impl Docker {
    /// Containers: the summary, the bay, the rows, nothing matching.
    pub(super) fn containers(&self) -> (Vec<(String, String)>, Vec<Bay>, Vec<Ctr>, bool) {
        let list = self.list("containers");
        let f = self.cur_filter();
        let (mut run, mut paused, mut stopped, mut cpu, mut mem) = (0, 0, 0, 0.0, 0.0);
        for c in &list {
            match ss(c, "state").as_str() { "running" => run += 1, "paused" => paused += 1, _ => stopped += 1 }
            if let Some(x) = c.get("stats").filter(|x| x.is_object()) { cpu += num(x, "cpuPct").unwrap_or(0.0); mem += num(x, "memory").unwrap_or(0.0); }
        }
        let stats = vec![kv(&run.to_string(), "RUNNING"), kv(&paused.to_string(), "PAUSED"), kv(&stopped.to_string(), "STOPPED"), kv(&pct(Some(cpu)), "CPU, OF ONE CORE"), kv(&bytes(Some(mem)), "MEMORY")];
        let bay = list.iter().map(|c| Bay { id: ss(c, "id"), state: fmt::state_key(c), tip: format!("{} \u{2014} {}", ss(c, "name"), ss(c, "status")) }).collect();
        let shown: Vec<&Value> = list.iter().filter(|c| fmt::matches(&f, &[ss(c, "name"), ss(c, "image"), ss(c, "project"), ss(c, "service"), ss(c, "status"), ss(c, "state"), ss(c, "id")])).collect();
        let nomatch = !list.is_empty() && shown.is_empty();
        let rows = shown.iter().map(|c| {
            let mut chips = Vec::new();
            let p = ss(c, "project");
            if !p.is_empty() { chips.push(chip(&p, "", "", "")); }
            for port in arr(c, "ports").into_iter().filter(|p| kit::n(p, "public") > 0.0).take(3) {
                chips.push(chip(&fmt::port_text(port), "", "", ""));
                if let Some(l) = &self.fwd_list { for fw in l.iter().filter(|fw| ss(fw, "port") == ss(port, "public")) { chips.push(fwd_chip(fw)); } }
            }
            let h = ss(c, "health");
            if !h.is_empty() { chips.push(chip(&h, if h == "healthy" { "ok" } else if h == "unhealthy" { "bad" } else { "warn" }, "", "")); }
            let stt = c.get("stats").filter(|x| x.is_object());
            Ctr {
                id: ss(c, "id"), name: ss(c, "name"), sub: format!("{} \u{b7} {}", ss(c, "image"), ss(c, "status")), state: fmt::state_key(c), chips,
                cpu: stt.map(|x| pct(num(x, "cpuPct"))).unwrap_or_default(), mem: stt.map(|x| bytes(num(x, "memory"))).unwrap_or_default(),
                act: if running(c) { "stop" } else if ss(c, "state") == "paused" { "unpause" } else { "start" },
            }
        }).collect();
        (stats, bay, rows, nomatch)
    }

    /// The containers view's top: the counts and the bay plan.
    pub(super) fn ctr_head(stats: Vec<(String, String)>, bay: Vec<Bay>) -> Div {
        div().flex().flex_col().gap(T::SP_12)
            .child(div().flex().gap(T::SP_20).children(stats.into_iter().map(|(v, l)| div().flex().flex_col()
                .child(div().font_family(T::MONO).text_size(T::TEXT_16).text_color(T::text()).child(v))
                .child(div().text_size(T::TEXT_10).text_color(T::text_muted()).child(l)))))
            // The bay plan: every container at a glance, by state.
            .child(div().flex().flex_wrap().gap(T::SP_4).p(T::SP_10).rounded(T::R_CONTROL).bg(T::bg_secondary()).border_1().border_color(T::border_subtle())
                .children(bay.into_iter().enumerate().map(|(i, b)| {
                    let id = b.id.clone();
                    w::tip(div().id(("dk-bay", i)).size(T::DOCKER_BAY).rounded(T::SP_2).bg(state_ink(&b.state)).cursor_pointer().hover(|d| d.opacity(0.6))
                        .on_click(move |_, _, cx| open_detail(&id, cx)), b.tip)
                })))
    }

    /// A container's row.
    pub(super) fn ctr_row(i: usize, c: &Ctr) -> Stateful<Div> {
        let (id, id2, act) = (c.id.clone(), c.id.clone(), c.act);
        let btn = match act {
            "stop" => w::arm_button(("dk-ctr-act", i), "", Some(IconName::Square), "Stop?", move |_, cx| container_verb(&id2, "stop", cx)).into_any_element(),
            _ => w::arm_button(("dk-ctr-act", i), "", Some(IconName::Play), "", move |_, cx| container_verb(&id2, act, cx)).into_any_element(),
        };
        row_frame(("dk-ctr", i)).cursor_pointer().hover(|d| d.bg(T::bg_hover())).on_click(move |_, _, cx| open_detail(&id, cx))
            .child(dk_dot(&c.state))
            .child(div().flex().flex_col().flex_grow(16.).flex_basis(relative(0.)).min_w_0().gap(T::SP_2)
                .child(div().truncate().text_size(T::TEXT_13).text_color(T::text()).child(c.name.clone()))
                .child(mono_sub(c.sub.clone())))
            .child(chips_el("dk-ctr-chip", i, &c.chips).flex_grow(10.).flex_basis(relative(0.)).min_w_0())
            .child(num_col(T::DOCKER_NUM_W, c.cpu.clone(), "CPU"))
            .child(num_col(T::DOCKER_MEM_W, c.mem.clone(), "MEM"))
            .child(div().flex_none().on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation()).child(btn))
    }

    /// The containers view when it has no rows to list (empty, or nothing matches).
    pub(super) fn render_containers(&self) -> Div {
        let (stats, bay, _, nomatch) = self.containers();
        let p = div().flex().flex_col().gap(T::SP_12);
        if self.list("containers").is_empty() { return p.child(dk_empty(IconName::Hexagon, "No containers", "Nothing has been created on this machine yet.")); }
        let p = p.child(Self::ctr_head(stats, bay));
        if nomatch { return p.child(quiet("Nothing matches the filter.")); }
        p
    }
}
