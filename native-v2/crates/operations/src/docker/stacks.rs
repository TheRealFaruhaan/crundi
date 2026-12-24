//! The Compose stacks view.

use super::*;

pub(super) fn stack_action(name: &str, action: &str, cx: &mut App) {
    let title = format!("{name}: compose {action}");
    post(cx, "/api/docker/stacks/action", json!({ "name": name, "action": action }), move |r, cx| match r {
        Err(e) => kit::err(cx, &eo(&e, "Could not run it")),
        Ok(d) => watch_job(&ss(&d, "job"), &title, cx),
    });
}

pub(super) struct Svc { pub(super) id: String, pub(super) state: String, pub(super) name: String, pub(super) sub: String, pub(super) img: String, pub(super) status: String }
pub(super) struct Stack { pub(super) name: String, pub(super) chip: String, pub(super) tone: &'static str, pub(super) place: String, pub(super) files: bool, pub(super) live: bool, pub(super) svcs: Vec<Svc> }

impl Docker {
    /// Stacks: (empty, the stacks, nothing matching).
    pub(super) fn stacks(&self) -> (bool, Vec<Stack>, bool) {
        let list = self.list("stacks");
        let full = list.first().is_some_and(|x| x.get("containers").is_some());
        if list.is_empty() || !full { return (true, vec![], false); }
        let f = self.cur_filter();
        let shown: Vec<&Value> = list.iter().filter(|st| {
            let mut parts = vec![ss(st, "name"), ss(st, "directory")];
            parts.extend(arr(st, "containers").iter().map(|c| format!("{} {}", ss(c, "service"), ss(c, "name"))));
            fmt::matches(&f, &parts)
        }).collect();
        let rows: Vec<Stack> = shown.iter().map(|st| {
            let (live, total) = (kit::n(st, "live") as i64, kit::n(st, "total") as i64);
            let files = strs(st, "files");
            let present = t(st, "filesPresent");
            let mut place = if files.is_empty() { "compose file unknown".to_string() } else { files.join(", ") };
            if !files.is_empty() && !present { place.push_str("  (not found on this machine)"); }
            let svcs = arr(st, "containers").iter().map(|c| {
                let pubs: Vec<String> = arr(c, "ports").into_iter().filter(|p| kit::n(p, "public") > 0.0).take(2).map(fmt::port_text).collect();
                let svc = ss(c, "service");
                Svc { id: ss(c, "id"), state: fmt::state_key(c), name: if svc.is_empty() { ss(c, "name") } else { svc }, sub: ss(c, "name"),
                    img: format!("{}{}", ss(c, "image"), if pubs.is_empty() { String::new() } else { format!(" \u{b7} {}", pubs.join("  ")) }), status: ss(c, "status") }
            }).collect();
            Stack { name: ss(st, "name"), chip: format!("{live}/{total} running"), tone: if live == total { "ok" } else if live == 0 { "" } else { "warn" }, place, files: present, live: live > 0, svcs }
        }).collect();
        let nomatch = rows.is_empty();
        (false, rows, nomatch)
    }

    pub(super) fn render_stacks(&self) -> Div {
        let (empty, stacks, nomatch) = self.stacks();
        let p = div().flex().flex_col().gap(T::SP_12);
        if empty { return p.child(dk_empty(IconName::Layers, "No Compose projects", "Projects started with docker compose show here, with their services.")); }
        if nomatch { return p.child(quiet("Nothing matches the filter.")); }
        p.children(stacks.into_iter().enumerate().map(|(i, st)| {
            let n = st.name.clone();
            let a = move |act: &'static str| { let n = n.clone(); move |_: &mut Window, cx: &mut App| stack_action(&n, act, cx) };
            let mut head = div().flex().items_center().gap(T::SP_12).px(T::SP_16).py(T::SP_12)
                .child(div().flex().flex_col().flex_1().min_w_0().gap(T::SP_4)
                    .child(div().flex().items_center().gap(T::SP_8)
                        .child(div().text_size(T::TEXT_15).font_weight(T::W_SEMIBOLD).text_color(T::text()).child(st.name.clone()))
                        .child(w::tag(st.chip.clone(), match st.tone { "ok" => "ok", "warn" => "warn", _ => "" })))
                    .child(mono_sub(st.place.clone())))
                .child(w::arm_button(("dk-st-up", i), "Up", Some(IconName::ArrowUp), "", a("up")).look("primary").disabled(!st.files))
                .child(w::arm_button(("dk-st-pull", i), "Pull", Some(IconName::Download), "", a("pull")).disabled(!st.files));
            if st.live {
                head = head.child(w::arm_button(("dk-st-restart", i), "Restart", Some(IconName::RotateCcw), "", a("restart")))
                    .child(w::arm_button(("dk-st-stop", i), "Stop", Some(IconName::Square), format!("Stop {}?", st.name), a("stop")).look("danger"));
            } else {
                head = head.child(w::arm_button(("dk-st-start", i), "Start", Some(IconName::Play), "", a("start")));
            }
            head = head.child(w::arm_button(("dk-st-down", i), "Down", Some(IconName::Trash), "Down: remove its containers?", a("down")).look("danger"));
            let mut l = dk_list().child(head).child(w::rule());
            for (j, c) in st.svcs.iter().enumerate() {
                if j > 0 { l = l.child(w::rule()); }
                let id = c.id.clone();
                l = l.child(row_frame(("dk-st-svc", i * 1000 + j)).cursor_pointer().hover(|d| d.bg(T::bg_hover())).on_click(move |_, _, cx| open_detail(&id, cx))
                    .child(dk_dot(&c.state))
                    .child(div().flex().flex_col().flex_1().min_w_0().child(div().truncate().text_size(T::TEXT_13).text_color(T::text()).child(c.name.clone())).child(mono_sub(c.sub.clone())))
                    .child(mono_sub(c.img.clone()).flex_1().min_w_0())
                    .child(mono_sub(c.status.clone()).flex_none()));
            }
            l
        }))
    }
}
