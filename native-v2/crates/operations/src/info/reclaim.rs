//! Reclaim disk space.

use super::*;

pub(super) fn load_maint(cx: &mut App) {
    crundi_shell::call(cx, |api| api.get("/api/maintenance"), |r, cx| with(cx, |s, _| match r {
        Ok(d) => { s.maint = d.get("tasks").and_then(|x| x.as_array()).cloned().unwrap_or_default(); s.maint_state = if s.maint.is_empty() { "empty".into() } else { "data".into() }; }
        Err(_) => s.maint_state = "error".into(),
    }));
}

/// A reclaim button: the first click arms it ("Clear it?"), the second runs it.
pub(super) fn maint_click(id: String, cx: &mut App) {
    let armed = ent(cx).read(cx).armed == id;
    if !armed {
        let g = with(cx, |s, _| { s.armed = id.clone(); s.arm_gen += 1; s.arm_gen });
        cx.spawn(async move |cx: &mut AsyncApp| {
            cx.background_executor().timer(ARM).await;
            cx.update(|cx| with(cx, |s, _| if s.arm_gen == g { s.armed.clear(); }));
        }).detach();
        return;
    }
    with(cx, |s, _| { s.armed.clear(); s.maint_busy = id.clone(); });
    crundi_shell::call(cx, move |api| post_raw(api, "/api/maintenance", &json!({ "id": id })), |r, cx| {
        with(cx, |s, _| s.maint_busy.clear());
        match r {
            Ok(d) if rules::ok(&d) => toast(cx, match d.get("freed").and_then(|x| x.as_f64()) { None => "Done.".to_string(), Some(f) => format!("Freed {}", rules::fmt_bytes(f)) }, w::Toast::Success),
            Ok(d) => toast(cx, rules::err_of(&d, "The command failed"), w::Toast::Error),
            Err(e) => toast(cx, e, w::Toast::Error),
        }
        load_maint(cx);
        poll(cx);
    });
}

impl InfoView {
    pub(super) fn maint_panel(&self, want: Want, _cx: &mut Context<Self>) -> Parts {
        match self.maint_state.as_str() {
            "loading" => return Parts::one(quiet("Measuring…")).wanting(want),
            "error" => return Parts::one(quiet("Could not read reclaimable space.")).wanting(want),
            "empty" => return Parts::one(quiet("Nothing on this machine to reclaim.")).wanting(want),
            _ => {}
        }
        let (head, rows) = rules::maint_rows(&self.maint, &self.maint_busy);
        let mut d = parts(px(0.)).wanting(want).part(|| div().text_size(T::TEXT_12).text_color(T::text_secondary()).child(head));
        for (i, t) in rows.into_iter().enumerate() {
            let id = t.id.clone();
            let armed = self.armed == t.id;
            let btn = if !t.busy.is_empty() { w::disabled(w::button(("maint", i), t.busy.clone()), true) }
                else if armed { w::armed(w::danger(("maint", i), t.arm.clone()), true) }
                else if t.danger { w::disabled(w::danger(("maint", i), "Remove").icon(IconName::Trash), !t.enabled) }
                else { w::disabled(w::button(("maint", i), "Clear").icon(IconName::Trash), !t.enabled) };
            d = d.part(|| div().flex().items_center().gap(T::SP_12).py(T::SP_10).when(i > 0, |d| d.border_t_1().border_color(T::border_subtle()))
                .child(div().flex().flex_col().flex_1().min_w_0().gap(T::SP_2)
                    .child(div().flex().items_center().gap(T::SP_6)
                        .child(div().text_size(T::TEXT_13).text_color(T::text()).child(t.label.clone()))
                        .when(t.root, |d| d.child(w::tag("root", "warn")))
                        .when(t.danger, |d| d.child(w::tag("destructive", "error"))))
                    .child(div().text_size(T::TEXT_12).text_color(T::text_muted()).child(t.desc.clone()))
                    .when(!t.detail.is_empty(), |d| d.child(div().font_family(T::MONO).text_size(T::TEXT_12).text_color(T::yellow()).child(t.detail.clone()))))
                .child(div().flex_none().font_family(T::MONO).text_size(T::TEXT_13).text_color(if t.none { T::text_muted() } else { T::text() }).child(t.size.clone()))
                .child(btn.on_click(on("maint-run", id))));
        }
        d
    }
}
