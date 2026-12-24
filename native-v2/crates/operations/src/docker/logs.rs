//! A container's log.

use super::*;

pub(super) fn next_ref(p: &str, cx: &mut App) -> String { upd(cx, |s| { s.refs += 1; format!("{p}{}", s.refs) }) }
pub(super) fn follow_logs(cx: &mut App) {
    let Some(id) = rd(cx, |s| s.detail.as_ref().map(|d| d.id.clone())) else { return };
    stop_logs(cx);
    upd(cx, |s| { let d = s.detail.as_mut().unwrap(); d.lines.clear(); d.partial = Default::default(); });
    if rd(cx, |s| s.connected) {
        let r = next_ref("l", cx);
        upd(cx, |s| s.detail.as_mut().unwrap().log_ref = Some(r.clone()));
        crundi_shell::ws_send(cx, &json!({ "type": "docker-logs-follow", "ref": r, "id": id, "tail": 500 }));
    } else {
        // No live socket: a one-off read so the tab is not blank.
        let want = id.clone();
        get(cx, format!("/api/docker/containers/logs?id={}&tail=500", kit::enc(&id)), move |r, cx| {
            if rd(cx, |s| !s.detail.as_ref().is_some_and(|d| d.id == want)) { return; }
            match r {
                Err(e) => sys_line(&eo(&e, "Could not read the log"), cx),
                Ok(d) => { add_frames(&[json!({ "stream": "stdout", "text": ss(&d, "text") })], cx); sys_line("Not live: the connection to the server is down.", cx); }
            }
        });
    }
}

pub(super) fn stop_logs(cx: &mut App) {
    let r = upd(cx, |s| s.detail.as_mut().and_then(|d| d.log_ref.take()));
    if let Some(r) = r { crundi_shell::ws_send(cx, &json!({ "type": "docker-logs-stop", "ref": r })); }
}

pub(super) fn add_frames(frames: &[Value], cx: &mut App) {
    upd(cx, |s| {
        let Some(d) = s.detail.as_mut() else { return };
        for f in frames {
            let k = if ss(f, "stream") == "stderr" { 1 } else { 0 };
            let text = format!("{}{}", d.partial[k], ss(f, "text"));
            let mut parts: Vec<&str> = text.split('\n').collect();
            d.partial[k] = parts.pop().unwrap_or("").to_string();
            for line in parts {
                let line = line.strip_suffix('\r').unwrap_or(line);
                let (ts, text) = fmt::split_ts(line);
                d.lines.push(LogRec { ts, text, err: k == 1, sys: false });
            }
        }
        if d.lines.len() > MAX_LINES { let cut = d.lines.len() - MAX_LINES; d.lines.drain(..cut); s.log_key.1 = usize::MAX; }
    });
}

pub(super) fn sys_line(text: &str, cx: &mut App) {
    let rec = LogRec { text: format!("\u{2014} {text}"), sys: true, ..Default::default() };
    upd(cx, |s| if let Some(d) = s.detail.as_mut() { d.lines.push(rec); });
}

pub(super) fn flush_partial(cx: &mut App) {
    let rest = upd(cx, |s| {
        let mut out = Vec::new();
        if let Some(d) = s.detail.as_mut() {
            for (k, stream) in [(0, "stdout"), (1, "stderr")] {
                if !d.partial[k].is_empty() { out.push(json!({ "stream": stream, "text": format!("{}\n", d.partial[k]) })); d.partial[k].clear(); }
            }
        }
        out
    });
    if !rest.is_empty() { add_frames(&rest, cx); }
}

pub(super) fn log_filter_text(s: &Docker, cx: &App) -> String {
    s.inputs.as_ref().map(|i| i.log_filter.read(cx).value().trim().to_string()).unwrap_or_default()
}

/// The lines the log shows (the filter's; system lines always).
pub(super) fn shown_lines(d: &Detail, filter: &str) -> Vec<usize> {
    let f = filter.to_lowercase();
    d.lines.iter().enumerate().filter(|(_, r)| r.sys || f.is_empty() || fmt::strip_ansi(&r.text).to_lowercase().contains(&f)).map(|(i, _)| i).collect()
}

pub(super) fn log_copy(cx: &mut App) {
    let text = rd(cx, |s| s.detail.as_ref().map(|d| d.lines.iter().map(|l| format!("{}{}", if s.log_ts && !l.ts.is_empty() { format!("{} ", l.ts) } else { String::new() }, fmt::strip_ansi(&l.text))).collect::<Vec<_>>().join("\n")).unwrap_or_default());
    copy(cx, &text);
}

pub(super) fn log_option(k: &str, on: bool, cx: &mut App) {
    upd(cx, |s| match k {
        // Follow ticked: to the end at once (box.scrollTop = scrollHeight).
        "follow" => { s.log_follow = on; let n = s.log_rows.len(); if on && n > 0 { s.log_list.scroll_to_reveal_item(n - 1); } }
        "ts" => s.log_ts = on,
        _ => s.log_wrap = on,
    });
}

pub(super) fn ansi_ink(c: u8) -> Hsla {
    match c { 30 => T::text_muted(), 31 => T::docker_red(), 32 => T::green(), 33 => T::amber(), 34 => T::accent_hover(), 35 => T::docker_magenta(), 36 => T::docker_cyan(), _ => T::text() }
}

/// A log line: its time (Times), its pieces in their colours, the matches marked.
pub(super) fn log_line(rec: &LogRec, filter: &str, ts: bool, wrap: bool) -> AnyElement {
    let base = if rec.err { T::error_text() } else { T::text_secondary() };
    let mut text = String::new();
    let mut hl: Vec<(std::ops::Range<usize>, HighlightStyle)> = vec![];
    if rec.sys {
        text = rec.text.clone();
        hl.push((0..text.len(), HighlightStyle { color: Some(T::text_muted()), font_style: Some(FontStyle::Italic), ..Default::default() }));
    } else {
        if ts && !rec.ts.is_empty() {
            let t = format!("{}  ", fmt::ts_show(&rec.ts));
            hl.push((0..t.len(), HighlightStyle { color: Some(T::text_muted()), ..Default::default() }));
            text.push_str(&t);
        }
        for p in fmt::pieces(&rec.text, filter) {
            let at = text.len();
            text.push_str(&p.text);
            let mut st = HighlightStyle::default();
            if p.color >= 30 { st.color = Some(ansi_ink(p.color)); }
            if p.bold { st.font_weight = Some(T::W_BOLD); }
            if p.marked { st.color = Some(T::text()); st.background_color = Some(T::accent_edge()); }
            if st != HighlightStyle::default() { hl.push((at..text.len(), st)); }
        }
    }
    if text.is_empty() { text.push(' '); }
    div().px(T::SP_12).pb(T::SP_2).font_family(T::MONO).text_size(T::TEXT_12).text_color(base)
        .when(!wrap, |d| d.whitespace_nowrap().overflow_hidden())
        .child(StyledText::new(text).with_highlights(hl))
        .into_any_element()
}

impl Docker {
    pub(super) fn render_logs(&mut self, cx: &mut Context<Self>) -> Div {
        let filter = log_filter_text(self, cx);
        let (rows, n) = match &self.detail { Some(d) => (shown_lines(d, &filter), d.lines.len()), None => (vec![], 0) };
        // The list follows the rows: appended ones are spliced in, anything else resets it.
        let old = self.log_rows.len();
        let same = self.log_key.0 == filter && self.log_key.1 <= n && rows.len() >= old && rows[..old] == self.log_rows[..];
        if !same { self.log_list.reset(rows.len()); } else if rows.len() > old { self.log_list.splice(old..old, rows.len() - old); }
        if self.log_follow && rows.len() != old && !rows.is_empty() { self.log_list.scroll_to_reveal_item(rows.len() - 1); }
        self.log_key = (filter.clone(), n);
        self.log_rows = Rc::new(rows);
        let (me, idx, ts, wrap) = (cx.entity().downgrade(), self.log_rows.clone(), self.log_ts, self.log_wrap);
        let list = list(self.log_list.clone(), move |ix, _, cx| {
            let Some(me) = me.upgrade() else { return div().into_any_element() };
            let s = me.read(cx);
            match (s.detail.as_ref(), idx.get(ix)) {
                (Some(d), Some(i)) if *i < d.lines.len() => log_line(&d.lines[*i], &filter, ts, wrap),
                _ => div().into_any_element(),
            }
        }).size_full();
        div().flex().flex_col().flex_1().min_w_0().min_h_0()
            .child(div().flex().flex_none().items_center().gap(T::SP_8).px(T::SP_12).py(T::SP_4).border_b_1().border_color(T::border_subtle())
                .children(self.inputs.as_ref().map(|i| div().w(T::DOCKER_LOG_FILTER_W).child(w::input(&i.log_filter))))
                .child(w::check("dk-log-follow", "Follow", self.log_follow, |on, _, cx| log_option("follow", *on, cx)))
                .child(w::check("dk-log-ts", "Times", self.log_ts, |on, _, cx| log_option("ts", *on, cx)))
                .child(w::check("dk-log-wrap", "Wrap", self.log_wrap, |on, _, cx| log_option("wrap", *on, cx)))
                .child(div().flex_1().min_w_0())
                .child(w::icon_button("dk-log-copy", IconName::Copy, "Copy").on_click(|_, _, cx| log_copy(cx)))
                .child(w::icon_button("dk-log-clear", IconName::X, "Clear").on_click(|_, _, cx| upd(cx, |s| if let Some(d) = s.detail.as_mut() { d.lines.clear(); }))))
            .child(div().flex_1().min_w_0().min_h_0().bg(T::bg()).pt(T::SP_6).child(list))
    }
}
