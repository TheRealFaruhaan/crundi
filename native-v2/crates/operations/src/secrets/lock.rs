//! The lock of a secret: asked for, and offered anew where it is old.

use super::*;

// ─── The PIN modal ───

pub(super) fn pin_open(job: PinJob, lock: &str, title: &str, sub: String, label: &str, window: &mut Window, cx: &mut App) {
    let e = ready(window, cx);
    let pin = e.read(cx).inputs.as_ref().unwrap().pin.clone();
    let ph = if lock == "passphrase" { "Passphrase" } else { "\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}" };
    pin.update(cx, |s, cx| { s.set_value("", window, cx); s.set_placeholder(ph, window, cx); });
    with(cx, |s, _| s.pin = Some(Pin { job, lock: lock.into(), title: title.into(), sub, label: label.into(), error: String::new(), busy: false }));
    focus_line(window, cx, false, |i| i.pin.clone());
}

pub(super) fn pin_close(cx: &mut App) {
    with(cx, |s, _| s.pin = None);
    in_window(cx, |window, cx| set_lines(window, cx, |i| vec![(i.pin.clone(), String::new())]));
}

pub(super) fn pin_submit(window: &mut Window, cx: &mut App) {
    let e = ready(window, cx);
    let Some((lock, body)) = ({
        let v = e.read(cx);
        v.pin.as_ref().filter(|p| !p.busy).map(|p| {
            let raw = lv(&v.inputs.as_ref().unwrap().pin, cx);
            let pin = if p.lock == "passphrase" { raw } else { raw.trim().to_string() };
            (p.lock.clone(), match &p.job {
                PinJob::Reveal { id, .. } => json!({ "action": "reveal", "id": id, "pin": pin }),
                PinJob::Approve { req, .. } => json!({ "action": "approve", "reqId": req, "pin": pin }),
            })
        })
    }) else { return };
    let pin = s(&body, "pin");
    if let Err(m) = crundi_core::sreq::check(&lock, &pin) { with(cx, |s, _| if let Some(p) = &mut s.pin { p.error = m.into(); }); return; }
    with(cx, |s, _| if let Some(p) = &mut s.pin { p.busy = true; });
    post(cx, body, move |d, cx| {
        if !ok(&d) {
            // A refusal keeps the modal; the field selects its text.
            with(cx, |s, _| if let Some(p) = &mut s.pin { p.busy = false; p.error = err_or(&d, "Failed"); });
            in_window(cx, |window, cx| focus_line(window, cx, true, |i| i.pin.clone()));
            return;
        }
        let job = with(cx, |s, _| s.pin.take()).map(|p| p.job);
        pin_close(cx);
        let needs = truthy(&d, "needsUpgrade");
        match job {
            Some(PinJob::Reveal { id, name }) => {
                let value = s(&d, "value");
                with(cx, |s, _| { s.revealed.insert(id.clone(), value); });
                if needs { upgrade(&id, &name, &lock, &pin, cx); }
            }
            Some(PinJob::Approve { secret, name, upgrade: old, .. }) => {
                toast(cx, "Approved", w::Toast::Success);
                load(cx);
                if needs || old { upgrade(&secret, &name, &lock, &pin, cx); }
            }
            None => {}
        }
    });
}

// ─── Update this secret's lock ───

/// After an old lock was accepted: offer to set a passphrase now, with the
/// lock just typed (kept in this offer only). Asked only when the server
/// lists `secret-upgrade`; one dialog at a time (the others wait).
pub fn upgrade(id: &str, name: &str, lock: &str, pin: &str, cx: &mut App) {
    if id.is_empty() || pin.is_empty() { return; }
    let job = UpJob { id: id.into(), name: name.into(), lock: lock.into(), pin: pin.into() };
    supports(cx, "secret-upgrade", move |yes, cx| {
        if !yes { return; }
        let busy = handle(cx).read(cx).up.is_some() || handle(cx).read(cx).edit.is_some();
        if busy { with(cx, |s, _| s.queue.push_back(job)); } else { up_show(job, cx); }
    });
}

pub(super) fn up_show(job: UpJob, cx: &mut App) {
    with(cx, |s, _| s.up = Some(Up { job, err: String::new(), busy: false }));
    in_window(cx, |window, cx| {
        set_lines(window, cx, |i| vec![(i.up_new.clone(), String::new()), (i.up_new2.clone(), String::new())]);
        focus_line(window, cx, false, |i| i.up_new.clone());
    });
}

pub(super) fn up_close(cx: &mut App) {
    let had = with(cx, |s, _| s.up.take().is_some());
    in_window(cx, |window, cx| set_lines(window, cx, |i| vec![(i.up_new.clone(), String::new()), (i.up_new2.clone(), String::new())]));
    if had { next_up(cx); }
}

pub(super) fn next_up(cx: &mut App) {
    let next = with(cx, |s, _| if s.up.is_none() && s.edit.is_none() { s.queue.pop_front() } else { None });
    if let Some(j) = next { up_show(j, cx); }
}

pub(super) fn up_vals(v: &Vault, cx: &App) -> (String, String) {
    v.inputs.as_ref().map(|i| (lv(&i.up_new, cx), lv(&i.up_new2, cx))).unwrap_or_default()
}

pub(super) fn up_go(_window: &mut Window, cx: &mut App) {
    let e = handle(cx);
    let (a, b) = up_vals(e.read(cx), cx);
    let Some(job) = e.read(cx).up.as_ref().filter(|u| !u.busy).map(|u| u.job.clone()) else { return };
    if !(passphrase_ok(&a) && a == b) { return; }
    with(cx, |s, _| if let Some(u) = &mut s.up { u.busy = true; u.err.clear(); });
    let id = job.id.clone();
    post(cx, json!({ "action": "edit", "id": job.id, "pin": job.pin, "newPin": a }), move |d, cx| {
        if handle(cx).read(cx).up.as_ref().is_none_or(|u| u.job.id != id) { return; }
        if ok(&d) {
            toast(cx, "Lock updated", w::Toast::Success);
            up_close(cx);
            load(cx);
            return;
        }
        with(cx, |s, _| if let Some(u) = &mut s.up { u.busy = false; u.err = err_or(&d, "Could not update it."); });
    });
}

/// Every lock box emptied (signing out).
pub(super) fn clear_locks(cx: &mut App) {
    in_window(cx, |window, cx| set_lines(window, cx, |i| vec![
        (i.pin.clone(), String::new()), (i.ed_cur.clone(), String::new()), (i.ed_new.clone(), String::new()), (i.ed_new2.clone(), String::new()),
        (i.up_new.clone(), String::new()), (i.up_new2.clone(), String::new()),
    ]));
}

// ─── Drawing ───

/// A section's title (.secrets-section-title).
pub(super) fn sec_title(text: impl Into<SharedString>) -> Div {
    div().text_size(T::TEXT_13).font_weight(T::W_SEMIBOLD).text_color(T::text_secondary()).child(text.into())
}

/// A dialog's small upper-case label (.csl-sec).
pub(super) fn sec_label(text: &'static str) -> Div {
    div().text_size(T::TEXT_11).font_weight(T::W_SEMIBOLD).text_color(T::text_secondary()).child(text)
}

/// A hint line (.csl-hint): yellow when it warns.
pub(super) fn hint(text: impl Into<SharedString>, warn: bool) -> Div {
    div().text_size(T::TEXT_12).text_color(if warn { T::yellow() } else { T::text_secondary() }).child(text.into())
}

/// A lock dialog's head (.csl-head): the lock in accent, the title.
pub(super) fn lock_head(title: &'static str) -> Div {
    div().flex().items_center().gap(T::SP_8)
        .child(div().text_color(T::accent_hover()).child(w::icon(IconName::Lock, T::ICON_MD)))
        .child(div().flex_1().min_w_0().text_size(T::TEXT_15).font_weight(T::W_SEMIBOLD).text_color(T::text()).child(title))
}

/// A lock field: a PIN mono and centred, a passphrase plain (both hidden).
/// In the PIN dialog (`big`, .pin-modal input) the text is centred: a PIN
/// mono at 1.4rem, a passphrase (.pass) in the plain face at 0.95rem; the
/// placeholder takes the same size.
pub(super) fn lock_field(l: &Line, lock: &str, big: bool) -> Div {
    let pin = lock != "passphrase";
    let i = w::input(l).when(pin, |d| d.font_family(T::MONO))
        .when(big, |d| d.text_align(TextAlign::Center).text_size(if pin { T::VAULT_PIN_TEXT } else { T::TEXT_15 }).when(pin, |d| d.h(T::INPUT_H + T::SP_12)));
    div().w_full().child(i)
}

/// A multi-line field with the inputs' text size and padding (the web's
/// `.secrets-add textarea`: 0.85rem, 8px 10px, like its inputs).
pub(super) fn field_area(state: &Entity<w::TextareaState>) -> w::Textarea {
    w::textarea(state).text_size(T::INPUT_TEXT).px(T::INPUT_PAD_X).py(T::SP_8)
}

pub(super) fn error_line(text: &str) -> Option<Div> {
    (!text.is_empty()).then(|| div().text_size(T::TEXT_12).text_color(T::red()).child(text.to_string()))
}

impl Vault {
    /// The open dialog over the window (one at a time: PIN, Edit, the lock update).
    pub(super) fn dialog(&self, window: &mut Window, cx: &App) -> Option<AnyElement> {
        let i = self.inputs.as_ref()?;
        let (width, children, esc): (Pixels, Vec<AnyElement>, fn(&mut App)) = if let Some(p) = &self.pin {
            let label = p.label.clone();
            let kids = vec![div().flex().flex_col().gap(T::SP_6).p(T::SP_16)
                .child(div().flex().justify_center().text_size(T::TEXT_16).font_weight(T::W_SEMIBOLD).text_color(T::text()).child(p.title.clone()))
                .child(div().flex().justify_center().text_size(T::TEXT_13).text_color(T::text_secondary()).child(p.sub.clone()))
                .child(div().h(T::SP_6))
                .child(lock_field(&i.pin, &p.lock, true))
                .child(div().flex().justify_center().min_h(T::SP_16).text_size(T::TEXT_12).text_color(T::red()).child(p.error.clone()))
                .child(div().flex().gap(T::SP_10)
                    .child(div().flex_1().min_w_0().child(w::button("vault-pin-cancel", "Cancel").w_full().on_click(|_, _, cx| pin_close(cx))))
                    .child(div().flex_1().min_w_0().child(w::disabled(w::primary("vault-pin-ok", label), p.busy).w_full().on_click(|_, window, cx| pin_submit(window, cx)))))
                .into_any_element()];
            (T::VAULT_PIN_W, kids, pin_close)
        } else if let Some(e) = &self.edit {
            let (okd, (h, warn)) = ed_form(self, cx, |f, _| (f.ok(), new_lock_hint(f.new, f.new2))).unwrap_or((false, (String::new(), false)));
            let pass = e.job.lock == "passphrase";
            let relock = e.relock;
            let kids = vec![div().flex().flex_col().gap(T::SP_8).p(T::SP_12)
                .child(lock_head("Edit secret"))
                .child(sec_label("NAME AND DESCRIPTION"))
                .child(w::input(&i.ed_name))
                .child(field_area(&i.ed_desc))
                .child(sec_label("NEW VALUE"))
                .child(div().font_family(T::MONO).child(field_area(&i.ed_value)))
                .child(sec_label("NEW PASSPHRASE"))
                .child(w::check("vault-ed-relock", if pass { "Change the passphrase" } else { "Replace the 6-digit PIN with a passphrase" }, relock, |on, _, cx| ed_relock(*on, cx)))
                .when(relock, |d| d.child(lock_field(&i.ed_new, "passphrase", false)).child(lock_field(&i.ed_new2, "passphrase", false)).child(hint(h, warn)))
                .child(sec_label(if pass { "CURRENT PASSPHRASE" } else { "CURRENT PIN" }))
                .child(lock_field(&i.ed_cur, &e.job.lock, false))
                .child(hint("Needed for any change to the value or the lock. It is never stored.", false))
                .children(error_line(&e.err))
                .child(div().flex().justify_end().gap(T::SP_8).pt(T::SP_4)
                    .child(w::button("vault-ed-cancel", "Cancel").on_click(|_, _, cx| ed_close(cx)))
                    .child(w::disabled(w::primary("vault-ed-save", if e.busy { "Saving\u{2026}" } else { "Save" }), !okd || e.busy).on_click(|_, _, cx| ed_save(cx))))
                .into_any_element()];
            (T::VAULT_LOCK_W, kids, ed_close)
        } else if let Some(u) = &self.up {
            let (a, b) = up_vals(self, cx);
            let (h, warn) = new_lock_hint(&a, &b);
            let okd = passphrase_ok(&a) && a == b;
            let name = if u.job.name.is_empty() { "This secret".to_string() } else { u.job.name.clone() };
            let old = u.job.lock != "passphrase";
            let kids = vec![div().flex().flex_col().gap(T::SP_8).p(T::SP_12)
                .child(lock_head("Update this secret\u{2019}s lock"))
                .child(div().font_family(T::MONO).text_size(T::TEXT_13).text_color(T::accent_hover()).child(name))
                .child(div().text_size(T::TEXT_13).text_color(T::text()).child(if old {
                    "This secret uses an old 6-digit PIN. Set a new passphrase (8+ characters)."
                } else {
                    "This secret uses an older, weaker lock. Set a passphrase (8+ characters) to seal it again; it may be the same one."
                }))
                .child(lock_field(&i.up_new, "passphrase", false))
                .child(lock_field(&i.up_new2, "passphrase", false))
                .child(hint(h, warn))
                .children(error_line(&u.err))
                .child(div().flex().justify_end().gap(T::SP_8).pt(T::SP_4)
                    .child(w::disabled(w::button("vault-up-later", "Not now"), u.busy).on_click(|_, _, cx| up_close(cx)))
                    .child(w::disabled(w::primary("vault-up-go", if u.busy { "Updating\u{2026}" } else { "Update" }), !okd || u.busy).on_click(|_, window, cx| up_go(window, cx))))
                .into_any_element()];
            (T::VAULT_LOCK_W, kids, up_close)
        } else { return None };
        let m = w::Modal {
            id: "vault-dlg", width, focus: self.focus.clone(), scroll: self.scroll.clone(),
            // The scrim does nothing (as the web's); Esc closes.
            on_close: Rc::new(|_, _| {}),
            on_key: Rc::new(move |e, _, cx| if e.keystroke.key == "escape" { esc(cx) }),
        };
        Some(w::overlay_modal(m, window, children).into_any_element())
    }
}
