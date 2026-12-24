//! Images, volumes and networks.

use super::*;

pub(super) fn pull(window: &mut Window, cx: &mut App) {
    let input = rd(cx, |s| s.inputs.as_ref().map(|i| i.pull.clone()));
    let r = kit::value(&input, cx).trim().to_string();
    if r.is_empty() { return; }
    kit::set_value(&input, "", window, cx);
    post(cx, "/api/docker/images/pull", json!({ "reference": r }), move |res, cx| match res {
        Err(e) => kit::err(cx, &eo(&e, "Could not pull it")),
        Ok(d) => watch_job(&ss(&d, "job"), &format!("Pull {r}"), cx),
    });
}

pub(super) fn prune(kind: &str, cx: &mut App) {
    post(cx, "/api/docker/prune", json!({ "kind": kind }), |r, cx| match r {
        Err(e) => kit::err(cx, &eo(&e, "Clean-up failed")),
        Ok(d) => {
            let freed = num(&d, "reclaimed").filter(|x| *x > 0.0).map(|x| format!(", freed {}", bytes(Some(x)))).unwrap_or_default();
            kit::ok(cx, &format!("Removed {}{freed}", ss(&d, "removed")));
            upd(cx, |s| s.disk = None);
            load(true, cx);
        }
    });
}

pub(super) fn remove_thing(kind: &str, key: &str, cx: &mut App) {
    let (path, body, what) = match kind {
        "images" => ("/api/docker/images/remove", json!({ "id": key }), "image"),
        "volumes" => ("/api/docker/volumes/remove", json!({ "name": key }), "volume"),
        _ => ("/api/docker/networks/remove", json!({ "id": key }), "network"),
    };
    post(cx, path, body, move |r, cx| {
        match r {
            Err(e) => kit::err(cx, &eo(&e, &format!("Could not remove the {what}"))),
            Ok(d) => kit::ok(cx, &format!("Removed {}", ss(&d, "name"))),
        }
        load(false, cx);
    });
}

pub(super) struct Row { pub(super) key: String, pub(super) name: String, pub(super) tip: String, pub(super) tags: Vec<Chip>, pub(super) sub: String, pub(super) chips: Vec<Chip>, pub(super) can_rm: bool, pub(super) arm: &'static str }

impl Docker {
    /// Images, volumes, networks: (the count line, empty, the rows, nothing matching).
    pub(super) fn things(&self) -> (String, bool, Vec<Row>, bool) {
        let list = self.list(&self.view);
        let f = self.cur_filter();
        let used = |x: &Value| strs(x, "usedBy");
        let open_chips = |names: &[String], most: usize| {
            let mut c: Vec<Chip> = names.iter().take(most).map(|n| chip(n, "ok", "open", n)).collect();
            if names.len() > most { c.push(chip(&format!("+{}", names.len() - most), "", "", "")); }
            c
        };
        let (head, rows): (String, Vec<Row>) = match self.view.as_str() {
            "images" => {
                let in_use = list.iter().filter(|i| !used(i).is_empty()).count();
                let total: f64 = list.iter().map(|i| kit::n(i, "size")).sum();
                let rows = list.iter().filter(|i| fmt::matches(&f, &[ss(i, "name"), strs(i, "tags").join(" "), ss(i, "id"), used(i).join(" ")])).map(|i| {
                    let u = used(i);
                    let extra: Vec<String> = strs(i, "tags").into_iter().skip(1).collect();
                    let chips = if !u.is_empty() { open_chips(&u, 4) } else if t(i, "dangling") { vec![chip("untagged", "warn", "", "")] } else { vec![chip("unused", "", "", "")] };
                    Row { key: ss(i, "fullId"), name: ss(i, "name"), tip: String::new(), tags: vec![],
                        sub: format!("{} \u{b7} {} \u{b7} {}{}", ss(i, "id"), bytes(num(i, "size")), fmt::ago(i.get("created").unwrap_or(&Value::Null)), if extra.is_empty() { String::new() } else { format!(" \u{b7} also {}", extra.join(", ")) }),
                        chips, can_rm: u.is_empty(), arm: if u.is_empty() { "Remove?" } else { "" } }
                }).collect();
                (format!("{} images, {in_use} in use \u{b7} {}", list.len(), bytes(Some(total))), rows)
            }
            "volumes" => {
                let unused = list.iter().filter(|v| used(v).is_empty()).count();
                let rows = list.iter().filter(|v| fmt::matches(&f, &[ss(v, "name"), ss(v, "project"), ss(v, "driver"), used(v).join(" ")])).map(|v| {
                    let u = used(v);
                    let name = ss(v, "name");
                    let shown = if t(v, "anonymous") { format!("anonymous {}", name.chars().take(12).collect::<String>()) } else { name.clone() };
                    let p = ss(v, "project");
                    Row { key: name.clone(), name: shown, tip: name, tags: vec![],
                        sub: format!("{}{} \u{b7} {}", ss(v, "driver"), if p.is_empty() { String::new() } else { format!(" \u{b7} {p}") }, fmt::ago(v.get("created").unwrap_or(&Value::Null))),
                        chips: if u.is_empty() { vec![chip("unused", "", "", "")] } else { open_chips(&u, usize::MAX) },
                        can_rm: u.is_empty(), arm: if u.is_empty() { "Delete its data?" } else { "" } }
                }).collect();
                (format!("{} volumes, {unused} not used by any container. Sizes are under System.", list.len()), rows)
            }
            _ => {
                let rows = list.iter().filter(|n| fmt::matches(&f, &[ss(n, "name"), ss(n, "driver"), ss(n, "subnet"), ss(n, "project"), used(n).join(" ")])).map(|n| {
                    let u = used(n);
                    let builtin = t(n, "builtin");
                    let mut tags = Vec::new();
                    if builtin { tags.push(chip("built in", "", "", "")); }
                    if t(n, "internal") { tags.push(chip("internal", "", "", "")); }
                    let (sub, gw) = (ss(n, "subnet"), ss(n, "gateway"));
                    let can = !builtin && u.is_empty();
                    Row { key: ss(n, "fullId"), name: ss(n, "name"), tip: String::new(), tags,
                        sub: format!("{} \u{b7} {}{}{}", ss(n, "driver"), ss(n, "scope"), if sub.is_empty() { String::new() } else { format!(" \u{b7} {sub}") }, if gw.is_empty() { String::new() } else { format!(" via {gw}") }),
                        chips: open_chips(&u, 6), can_rm: can, arm: if can { "Remove?" } else { "" } }
                }).collect();
                (format!("{} networks", list.len()), rows)
            }
        };
        let empty = list.is_empty() && self.view != "networks";
        let nomatch = rows.is_empty() && (!list.is_empty() || self.view == "networks");
        (head, empty, rows, nomatch)
    }

    /// Images, volumes and networks: the bar (Pull, the counts, the cleans).
    pub(super) fn things_head(&self, head: String) -> Div {
        let view = self.view.clone();
        let mut bar = div().flex().items_center().gap(T::SP_8);
        if view == "images" {
            if let Some(i) = &self.inputs { bar = bar.child(div().w(T::DOCKER_PULL_W).child(w::input(&i.pull))); }
            bar = bar.child(w::primary("dk-pull", "Pull").icon(IconName::Download).on_click(|_, window, cx| pull(window, cx)));
        } else {
            bar = bar.child(quiet(head.clone()));
        }
        bar = bar.child(div().flex_1().min_w_0());
        match view.as_str() {
            "images" => {
                bar = bar.child(w::arm_button("dk-prune-untagged", "Clean untagged", Some(IconName::Trash), "Remove untagged images?", |_, cx| prune("images", cx)).look("danger"))
                    .child(w::arm_button("dk-prune-images", "Clean unused", Some(IconName::Trash), "Remove every unused image?", |_, cx| prune("images-all", cx)).look("danger"));
            }
            "volumes" => bar = bar.child(w::arm_button("dk-prune-vol", "Clean unused", Some(IconName::Trash), "Delete every unused volume and its data?", |_, cx| prune("volumes", cx)).look("danger")),
            _ => bar = bar.child(w::arm_button("dk-prune-net", "Clean unused", Some(IconName::Trash), "Remove unused networks?", |_, cx| prune("networks", cx)).look("danger")),
        }
        let p = div().flex().flex_col().gap(T::SP_12).child(bar);
        if view == "images" { p.child(quiet(head)) } else { p }
    }

    /// An image's, volume's or network's row.
    pub(super) fn thing_row(view: &str, i: usize, r: &Row) -> Stateful<Div> {
        let (kind, key) = (view.to_string(), r.key.clone());
        row_frame(("dk-row", i))
            .child(div().flex().flex_col().flex_grow(16.).flex_basis(relative(0.)).min_w_0().gap(T::SP_2)
                .child(div().flex().items_center().gap(T::SP_6)
                    .child(w::tip(div().id(("dk-row-name", i)).truncate().text_size(T::TEXT_13).text_color(T::text()).child(r.name.clone()), r.tip.clone()))
                    .children(r.tags.iter().enumerate().map(|(j, c)| chip_el(("dk-row-tag", i * 16 + j), c))))
                .child(mono_sub(r.sub.clone())))
            .child(chips_el("dk-row-chip", i, &r.chips).flex_grow(10.).flex_basis(relative(0.)).min_w_0())
            .child(w::arm_button(("dk-row-rm", i), "", Some(IconName::Trash), r.arm, move |_, cx| remove_thing(&kind, &key, cx)).look(if r.can_rm { "danger" } else { "" }).disabled(!r.can_rm))
    }

    /// Images, volumes or networks with no rows to list (empty, or nothing matches).
    pub(super) fn render_things(&self) -> Div {
        let (head, empty, _, _) = self.things();
        let view = self.view.clone();
        let p = self.things_head(head);
        if empty {
            return p.child(if view == "images" { dk_empty(IconName::Archive, "No images", "") } else { dk_empty(IconName::HardDrive, "No volumes", "") });
        }
        p.child(quiet("Nothing matches the filter."))
    }
}
