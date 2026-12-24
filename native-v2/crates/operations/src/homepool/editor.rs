//! The dialogs: add a node, give or change access, and their drawing.

use super::*;

pub(super) fn set_dlg(h: &mut Hp, d: Dlg, title: &str, ok: &str) {
    h.dlg = d;
    h.dlg_n += 1;
    h.dlg_title = title.into();
    h.dlg_label = ok.into();
    h.scroll = ScrollHandle::new();
}

pub(super) fn close_dlg(cx: &mut App) {
    with(cx, |h, _| set_dlg(h, Dlg::None, "", ""));
    // What waited for it, now.
    if let Some(l) = with(cx, |h, _| h.later.pop_front()) { show_later(l, cx); }
}

/// Show it now, or once the dialog on show is closed.
pub(super) fn show_later(l: Later, cx: &mut App) {
    if handle(cx).read(cx).dlg != Dlg::None { with(cx, |h, _| h.later.push_back(l)); return; }
    match l {
        Later::Node(node, title) => show_node_setup(&node, &title, cx),
        Later::Secret(r, name) => show_secret(&r, &name, cx),
    }
}

/// A dialog's OK is sent: `Some(n)`, the dialog's number, or None while an
/// earlier press of it waits for its answer.
pub(super) fn start_busy(cx: &mut App) -> Option<u64> {
    with(cx, |h, cx| { if h.busy == Some(h.dlg_n) { return None; } h.busy = Some(h.dlg_n); cx.notify(); Some(h.dlg_n) })
}

/// Its answer: whether that dialog is still the one open.
pub(super) fn end_busy(n: u64, cx: &mut App) -> bool {
    with(cx, |h, cx| { if h.busy == Some(n) { h.busy = None; cx.notify(); } h.dlg_n == n })
}

pub(super) fn open_node_dialog(window: &mut Window, cx: &mut App) {
    let nets = home_nets(&data(cx));
    let sel = nets.iter().position(|n| ss(n, "id") == "home").map(|i| i + 1).unwrap_or(0);
    set_input(window, cx, |i| &i.n_name, "");
    let fh = with(cx, |h, _| {
        h.n_nets = std::iter::once("No network yet".to_string()).chain(nets.iter().map(|n| ss(n, "name"))).collect();
        h.n_net_ids = std::iter::once(String::new()).chain(nets.iter().map(|n| ss(n, "id"))).collect();
        h.n_net = sel;
        set_dlg(h, Dlg::Node, "Add a node", "Make node");
        h.inputs.as_ref().unwrap().n_name.clone()
    });
    fh.update(cx, |s, cx| s.focus(window, cx));
}

pub(super) fn open_key_dialog(k: Option<Value>, request: Option<String>, window: &mut Window, cx: &mut App) {
    let edit = k.as_ref().filter(|k| !ss(k, "id").is_empty() && request.is_none()).map(|k| ss(k, "id"));
    let k = k.unwrap_or_else(|| json!({ "kind": "software", "networks": ["server"], "slots": 8 }));
    let kind_key = ss(&k, "kind");
    let kind = KINDS.iter().position(|x| *x == kind_key);
    let projects = session::get(cx).projects.clone();
    let labels: Vec<String> = std::iter::once("\u{2014}".to_string()).chain(projects.iter().map(|p| { let n = ss(p, "name"); if n.is_empty() { ss(p, "alias") } else { n } })).collect();
    let pids: Vec<String> = std::iter::once(String::new()).chain(projects.iter().map(|p| ss(p, "alias"))).collect();
    let psel = pids.iter().position(|a| !a.is_empty() && *a == ss(&k, "project")).unwrap_or(0);
    let d = data(cx);
    let nets: Vec<String> = arr(&d, "networks").into_iter().map(|n| ss(n, "id")).collect();
    let want: Vec<String> = arr(&k, "networks").into_iter().map(|x| x.as_str().unwrap_or("").to_string()).collect();
    let slots = match k.get("slots") { Some(Value::Null) | None => "8".to_string(), Some(x) => x.to_string() };
    let from = { let a: Vec<String> = arr(&k, "allowFrom").into_iter().map(|x| x.as_str().unwrap_or("").to_string()).collect(); if a.is_empty() { "homepool".to_string() } else { a.join(", ") } };
    set_input(window, cx, |i| &i.k_name, &ss(&k, "name"));
    set_input(window, cx, |i| &i.k_chat, &ss(&k, "chatId"));
    set_input(window, cx, |i| &i.k_exp, &k.get("expiresAt").and_then(|x| x.as_f64()).map(rules::show_local).unwrap_or_default());
    set_input(window, cx, |i| &i.k_cap, &format!("{}", rules::n(&k, "dailyCapMb") as i64));
    set_input(window, cx, |i| &i.k_slots, &slots);
    set_input(window, cx, |i| &i.k_from, &from);
    let (title, ok) = if edit.is_some() { (format!("Change access \"{}\"", ss(&k, "name")), "Save") } else if request.is_some() { ("Approve with changes".to_string(), "Approve") } else { ("Give access".to_string(), "Give access") };
    with(cx, |h, cx| {
        h.k_kind = kind.unwrap_or(KINDS.len());
        h.k_kind_other = if kind.is_some() { String::new() } else { match kind_key.as_str() { "" => "Other", "browser" => "PC browser", x => x }.to_string() };
        h.k_kind_locked = edit.is_some() || kind.is_none();
        h.k_projects = labels;
        h.k_project_ids = pids;
        h.k_project = psel;
        h.k_project_locked = edit.is_some() || request.is_some();
        h.k_nets_on = nets.iter().map(|n| want.contains(n)).collect();
        h.k_net_ids = nets;
        h.k_fb = t(&k, "fallbackToServer");
        h.k_block = t(&k, "portBlock");
        h.k_was = h.typed(cx);
        h.k_errs = Default::default();
        set_dlg(h, Dlg::Key { edit, request }, &title, ok);
    });
}

/// readKey(): the access dialog as the server takes it, or what cannot be read
/// in it. A key being changed has its kind and whose it is for good, so they
/// are not sent (nor is what the dialog does not show): the server keeps what
/// is left out, a browsing key's lists among it.
pub(super) fn read_key(h: &Hp, cx: &App) -> Result<Value, TypedErrs> {
    let Dlg::Key { edit, request } = &h.dlg else { return Ok(Value::Null) };
    let edit = edit.is_some();
    let kind = KINDS.get(h.k_kind).copied();
    let software = kind == Some("software") && request.is_none();
    let mut out = rules::read_typed(&h.typed(cx), edit.then_some(&h.k_was), now_ms(), software)?;
    let mut set = |k: &str, v: Value| { out.insert(k.into(), v); };
    set("networks", json!(h.k_net_ids.iter().zip(&h.k_nets_on).filter(|(_, on)| **on).map(|(id, _)| id.clone()).collect::<Vec<_>>()));
    set("fallbackToServer", json!(h.k_fb));
    let name = h.val(|i| &i.k_name, cx).trim().to_string();
    if !name.is_empty() { set("name", json!(name)); }
    if let Some(kind) = kind.filter(|_| !edit) {
        set("kind", json!(kind));
        set("project", json!(h.k_project_ids.get(h.k_project).cloned().unwrap_or_default()));
        set("chatId", json!(h.val(|i| &i.k_chat, cx).trim()));
    }
    if kind == Some("software") {
        set("portBlock", json!(h.k_block));
        set("allowFrom", json!(h.val(|i| &i.k_from, cx).split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect::<Vec<_>>()));
    }
    Ok(Value::Object(out))
}

pub(super) fn dlg_ok(cx: &mut App) {
    let e = handle(cx);
    let dlg = e.read(cx).dlg.clone();
    match dlg {
        Dlg::Node => {
            let (name, net) = { let h = e.read(cx); (h.val(|i| &i.n_name, cx).trim().to_string(), h.n_net_ids.get(h.n_net).cloned().unwrap_or_default()) };
            if name.is_empty() { toast(cx, "Give the node a name", w::Toast::Error); return; }
            let Some(n) = start_busy(cx) else { return };
            act(cx, json!({ "action": "node-add", "name": name, "network": net }), "", move |r, cx| {
                let mine = end_busy(n, cx);
                let Some(r) = r else { return };
                if mine { close_dlg(cx); }
                // Its code is shown this once: after the dialog on show, if another is.
                show_later(Later::Node(r["node"].clone(), format!("Node \"{name}\" is ready")), cx);
            });
        }
        Dlg::Key { edit, request } => {
            let read = read_key(e.read(cx), cx);
            let typed = e.read(cx).typed(cx);
            let key = match read {
                Ok(k) => k,
                Err(errs) => { with(cx, |h, _| h.k_errs = (typed, errs)); return; }
            };
            if arr(&key, "networks").is_empty() { toast(cx, "Pick at least one network", w::Toast::Error); return; }
            let Some(n) = start_busy(cx) else { return };
            let close = move |r: Option<Value>, cx: &mut App| { if end_busy(n, cx) && r.is_some() { close_dlg(cx); } };
            if let Some(req) = request {
                act(cx, json!({ "action": "request-decide", "id": req, "approve": true, "changes": key }), "Approved", close);
            } else if let Some(id) = edit {
                act(cx, json!({ "action": "key-update", "id": id, "key": key }), "Saved", close);
            } else {
                let name = { let n = ss(&key, "name"); if n.is_empty() { "Access".to_string() } else { n } };
                act(cx, json!({ "action": "key-add", "key": key }), "", move |r, cx| {
                    let mine = end_busy(n, cx);
                    let Some(r) = r else { return };
                    if mine { close_dlg(cx); }
                    // The secret is shown this once: after the dialog on show, if another is.
                    if !ss(&r, "secret").is_empty() { show_later(Later::Secret(r, name), cx); }
                });
            }
        }
        _ => close_dlg(cx),
    }
}

pub(super) fn field_err(d: Div, err: &str) -> Div {
    d.when(!err.is_empty(), |d| d.child(div().text_size(T::TEXT_12).text_color(T::red()).child(err.to_string())))
}

/// A field: its label over the control (and a hint under it).
pub(super) fn field(label: &str, control: impl IntoElement, hint: &str) -> Div {
    div().flex().flex_col().gap(T::SP_4).child(w::field_label(label.to_string())).child(control).when(!hint.is_empty(), |d| d.child(meta(hint.to_string())))
}

impl Hp {
    pub(super) fn dialog_body(&self, cx: &App) -> Vec<AnyElement> {
        let Some(i) = &self.inputs else { return vec![] };
        let mut out: Vec<AnyElement> = vec![];
        match &self.dlg {
            Dlg::Node => {
                out.push(field("NAME", w::input(&i.n_name), "").into_any_element());
                let nets = interned(&self.n_nets);
                out.push(field("NETWORK", div().flex().child(w::dropdown("hp-n-net", &nets, self.n_net, false, |i, _, cx| with(cx, |h, _| h.n_net = i))),
                    "A friend\u{2019}s line is a network of its own: make one first if it does not exist (Network button).").into_any_element());
            }
            Dlg::Key { .. } => {
                let errs = self.errs(cx);
                let mut kinds = vec!["Software", "Project", "Chat"];
                if !self.k_kind_other.is_empty() { kinds.push(intern(&self.k_kind_other)); }
                out.push(field("FOR", div().flex().child(w::dropdown("hp-k-kind", &kinds, self.k_kind, self.k_kind_locked, |i, _, cx| with(cx, |h, _| h.k_kind = i))),
                    "Software: a scraper, script or container, with a login of its own. Project: every chat of a project. Chat: one chat.").into_any_element());
                if self.k_kind == 0 || self.k_kind >= KINDS.len() { out.push(field_err(field("NAME", w::input(&i.k_name), ""), &errs.name).into_any_element()); }
                if self.k_kind == 1 || self.k_kind == 2 {
                    let projects = interned(&self.k_projects);
                    out.push(field("PROJECT", div().flex().child(w::dropdown("hp-k-project", &projects, self.k_project, self.k_project_locked, |i, _, cx| with(cx, |h, _| h.k_project = i))), "").into_any_element());
                }
                if self.k_kind == 2 { out.push(field("CHAT ID", w::input(&i.k_chat).disabled(self.k_project_locked), "Easier: let the chat ask with homepool_request, then approve it.").into_any_element()); }
                let d = self.data.clone().unwrap_or_default();
                let checks = div().flex().flex_wrap().gap(T::SP_12).children(self.k_net_ids.iter().zip(&self.k_nets_on).enumerate().map(|(n, (id, on))| {
                    w::check(eid("k-net", id), rules::net_name(&d, id), *on, move |on, _, cx| { let on = *on; with(cx, |h, _| if let Some(x) = h.k_nets_on.get_mut(n) { *x = on; }) })
                }));
                out.push(field("NETWORKS IT MAY USE", checks, "With more than one, its slots spread over all of them and each slot stays on one exit, as the standalone homepool does. A login can pin one with user@network.").into_any_element());
                out.push(div().flex().flex_col().gap(T::SP_4)
                    .child(w::check("hp-k-fb", "Fall back to the server when none of them is up", self.k_fb, |on, _, cx| { let on = *on; with(cx, |h, _| h.k_fb = on) }))
                    .child(meta("Off: with no exit up, connections are refused rather than quietly leaving from the server.")).into_any_element());
                out.push(field_err(field("EXPIRES", w::input(&i.k_exp), "Empty: until you revoke it."), &errs.expires).into_any_element());
                out.push(div().flex().gap(T::SP_12)
                    .child(field_err(field("DATA CAP PER DAY (MB, 0 = NONE)", w::input(&i.k_cap), ""), &errs.cap).flex_1().min_w_0())
                    .child(field_err(field("SLOTS", w::input(&i.k_slots), ""), &errs.slots).flex_1().min_w_0()).into_any_element());
                out.push(meta("Slots: identities that should each keep one exit (one per account).").into_any_element());
                if self.k_kind == 0 {
                    out.push(div().flex().flex_col().gap(T::SP_6)
                        .child(w::check("hp-k-block", "Port block, for software that cannot send a proxy login (Chromium with SOCKS)", self.k_block, |on, _, cx| { let on = *on; with(cx, |h, _| h.k_block = on) }))
                        .child(w::input(&i.k_from))
                        .child(meta("Who may use the ports: Docker network names, loopback, or address ranges. Nothing else can.")).into_any_element());
                }
            }
            Dlg::Show => {
                if !self.show_warn.is_empty() { out.push(use_el("warn".into(), &use_line("", "warn", &self.show_warn)).into_any_element()); }
                if let Some((runs, n)) = self.qr.clone() {
                    out.push(div().flex().child(div().size(T::HOMEPOOL_QR).p(T::SP_8).rounded(T::R_FIELD).bg(T::white())
                        .child(canvas(|_, _, _| (), move |b, _, window, _| {
                            let m = b.size.width / n;
                            for (x, y, w) in &runs {
                                window.paint_quad(fill(Bounds::new(point(b.origin.x + m * *x, b.origin.y + m * *y), size(m * *w, m)), T::bg()));
                            }
                        }).size_full())).into_any_element());
                }
                out.push(div().flex().flex_col().gap(T::SP_10).children(self.show_items.iter().enumerate().map(|(n, u)| use_el(format!("show-{n}"), u))).into_any_element());
                if !self.show_warn2.is_empty() { out.push(use_el("warn2".into(), &use_line("", "warn", &self.show_warn2)).into_any_element()); }
            }
            Dlg::None => {}
        }
        out
    }

    pub(super) fn dialog(&self, window: &Window, cx: &App) -> AnyElement {
        let mut acts = div().flex().justify_end().gap(T::SP_8).pt(T::SP_12).px(T::SP_8).pb(T::SP_4);
        if self.dlg_label.is_empty() {
            acts = acts.child(w::primary("hp-dlg-done", "Done").on_click(|_, _, cx| close_dlg(cx)));
        } else {
            acts = acts.child(w::button("hp-dlg-cancel", "Cancel").on_click(|_, _, cx| close_dlg(cx)))
                .child(w::disabled(w::primary("hp-dlg-ok", self.dlg_label.clone()), self.busy == Some(self.dlg_n)).on_click(|_, _, cx| dlg_ok(cx)));
        }
        let children = vec![
            // .hp-dlg h3: the title alone (no ×: Cancel / Done, Esc and the scrim close it).
            div().px(T::SP_8).pt(T::SP_8).pb(T::SP_10).text_size(T::TEXT_16).font_weight(T::W_BOLD).text_color(T::text()).child(self.dlg_title.clone()).into_any_element(),
            div().flex().flex_col().gap(T::SP_12).px(T::SP_8).children(self.dialog_body(cx)).into_any_element(),
            acts.into_any_element(),
        ];
        let m = w::Modal {
            id: "hp-dlg", width: T::HOMEPOOL_DLG_W, focus: self.focus.clone(), scroll: self.scroll.clone(),
            on_close: Rc::new(|_, cx| close_dlg(cx)),
            on_key: Rc::new(|e, _, cx| if e.keystroke.key == "escape" { close_dlg(cx) }),
        };
        w::overlay_modal(m, window, children).into_any_element()
    }
}
