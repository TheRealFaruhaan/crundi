//! The engine and its disk use.

use super::*;

pub(super) fn load_disk(cx: &mut App) {
    if upd(cx, |s| std::mem::replace(&mut s.disk_loading, true)) { return; }
    get(cx, "/api/docker/system/df".into(), |r, cx| {
        upd(cx, |s| {
            s.disk_loading = false;
            s.disk = Some(match r { Ok(d) => d.get("disk").cloned().unwrap_or(Value::Null), Err(e) => json!({ "error": eo(&e, "Could not measure") }) });
        });
    });
}

pub(super) struct Disk { pub(super) label: &'static str, pub(super) note: String, pub(super) count: String, pub(super) size: String, pub(super) reclaim: String, pub(super) kind: &'static str, pub(super) arm: &'static str, pub(super) enabled: bool }

impl Docker {
    /// System: the engine, the contents, the warnings, the disk's state and rows.
    pub(super) fn system(&self) -> (Vec<(String, String)>, Vec<(String, String)>, Vec<String>, (&'static str, String), Vec<Disk>) {
        let Some(e) = self.data.get("system").filter(|e| e.is_object()) else { return (vec![], vec![], vec![], ("measuring", String::new()), vec![]) };
        let compose = ss(e, "compose");
        let engine = [
            ("Docker", format!("{} (API {})", ss(e, "version"), ss(e, "apiVersion"))),
            ("Compose", if compose.is_empty() { "not installed".into() } else { compose }),
            ("System", ss(e, "os")), ("Kernel", ss(e, "kernel")),
            ("Machine", format!("{} CPUs \u{b7} {} \u{b7} {}", ss(e, "cpus"), bytes(num(e, "memory")), ss(e, "arch"))),
            ("Storage", ss(e, "storageDriver")), ("Cgroups", ss(e, "cgroup")), ("Data", ss(e, "rootDir")),
        ].into_iter().filter(|(_, v)| !v.is_empty()).map(|(k, v)| kv(k, &v)).collect();
        let contents = vec![
            kv("Containers", &format!("{} ({} running, {} paused, {} stopped)", ss(e, "containers"), ss(e, "running"), ss(e, "paused"), ss(e, "stopped"))),
            kv("Images", &ss(e, "images")),
        ];
        let (state, rows) = match &self.disk {
            None => (("measuring", String::new()), vec![]),
            Some(k) if k.get("error").is_some() => (("error", ss(k, "error")), vec![]),
            Some(k) => {
                let row = |label: &'static str, key: &str, kind: &'static str, arm: &'static str, note: &str| -> Option<Disk> {
                    let x = k.get(key).filter(|x| x.is_object())?;
                    if x.get("error").is_some() {
                        return Some(Disk { label, note: ss(x, "error"), count: "\u{2014}".into(), size: "\u{2014}".into(), reclaim: "\u{2014}".into(), kind, arm, enabled: true });
                    }
                    Some(Disk { label, note: note.into(), count: ss(x, "count"), size: bytes(num(x, "size")), reclaim: bytes(num(x, "reclaimable")), kind, arm, enabled: kit::n(x, "reclaimable") > 0.0 || kind == "containers" })
                };
                (("data", String::new()), [
                    row("Images", "images", "images-all", "Remove every image no container uses?", "Cleaning removes every image no container uses"),
                    row("Stopped containers", "containers", "containers", "Remove every stopped container?", "Their writable layers; running ones are kept"),
                    row("Volumes", "volumes", "volumes", "Delete every unused volume and its data?", "Data in volumes no container uses. Deleted for good."),
                    row("Build cache", "build", "build", "Clear the whole build cache?", "Rebuilt on the next build"),
                ].into_iter().flatten().collect())
            }
        };
        (engine, contents, strs(e, "warnings"), state, rows)
    }

    pub(super) fn render_system(&self) -> Div {
        let (engine, contents, warnings, (dstate, derr), disk) = self.system();
        let p = div().flex().flex_col().gap(T::SP_12);
        if engine.is_empty() { return p.child(quiet("Loading\u{2026}")); }
        let mut d = dk_sec("DISK USE");
        match dstate {
            "measuring" => d = d.child(quiet("Measuring\u{2026} Docker walks every layer for this, which can take a while.")),
            "error" => d = d.child(quiet(derr)),
            _ => {
                let cols = |a: Div, b: Div, c: Div, e: Div, f: AnyElement| div().flex().items_center().gap(T::SP_8).px(T::SP_8)
                    .child(a.flex_1().min_w_0()).child(b.w(T::DOCKER_NUM_W).flex().justify_end()).child(c.w(T::DOCKER_MEM_W + T::SP_12).flex().justify_end())
                    .child(e.w(T::DOCKER_MEM_W + T::SP_24).flex().justify_end()).child(div().w(T::DOCKER_MEM_W).flex().justify_end().child(f));
                d = d.child(cols(group_title("WHAT"), group_title("COUNT"), group_title("SIZE"), group_title("RECLAIMABLE"), div().into_any_element()).pb(T::SP_6))
                    .child(div().h(px(1.)).w_full().bg(T::border()));
                let num = |v: String| div().font_family(T::MONO).text_size(T::TEXT_12).text_color(T::text_secondary()).child(v);
                for (i, r) in disk.into_iter().enumerate() {
                    if i > 0 { d = d.child(w::rule()); }
                    let kind = r.kind;
                    d = d.child(cols(div().flex().flex_col().child(div().text_size(T::TEXT_13).text_color(T::text()).child(r.label))
                            .when(!r.note.is_empty(), |x| x.child(div().font_family(T::MONO).text_size(T::TEXT_11).text_color(T::text_muted()).child(r.note.clone()))),
                        num(r.count), num(r.size), num(r.reclaim),
                        w::arm_button(("dk-disk-clean", i), "Clean", Some(IconName::Trash), r.arm, move |_, cx| prune(kind, cx)).look("danger").disabled(!r.enabled).into_any_element()).py(T::SP_8));
                }
                d = d.child(quiet("Docker is shared by every project on this machine. A stopped container may be one someone means to start again."));
            }
        }
        p.child(div().flex().gap(T::SP_12)
                .child(dk_sec("ENGINE").flex_1().min_w_0().children(engine.iter().map(|(k, v)| dk_kv(k, v, false))))
                .child(dk_sec("CONTENTS").flex_1().min_w_0().children(contents.iter().map(|(k, v)| dk_kv(k, v, false)))
                    .children(warnings.into_iter().map(|w| div().font_family(T::MONO).text_size(T::TEXT_12).text_color(T::yellow()).child(w)))))
            .child(d)
    }
}
