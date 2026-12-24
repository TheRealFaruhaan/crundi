//! Adding a secret, and changing one.

use super::*;

// ─── Add a secret ───

pub(super) fn clear_add(cx: &mut App) {
    in_window(cx, |window, cx| {
        set_lines(window, cx, |i| vec![(i.add_name.clone(), String::new()), (i.add_pin.clone(), String::new()), (i.add_pin2.clone(), String::new())]);
        set_areas(window, cx, |i| vec![(i.add_desc.clone(), String::new()), (i.add_value.clone(), String::new())]);
    });
}

pub(super) fn add_save(window: &mut Window, cx: &mut App) {
    let e = ready(window, cx);
    if e.read(cx).add_busy { return; }
    let (name, desc, value, pin, pin2) = add_vals(e.read(cx).inputs.as_ref().unwrap(), cx);
    let name = name.trim().to_string();
    if name.is_empty() { w::toast(window, cx, "Name is required", w::Toast::Error); return; }
    if value.is_empty() { w::toast(window, cx, "Value is required", w::Toast::Error); return; }
    if !passphrase_ok(&pin) { w::toast(window, cx, "Passphrase: at least 8 characters, and not only digits", w::Toast::Error); return; }
    if pin != pin2 { w::toast(window, cx, "The two passphrases do not match", w::Toast::Error); return; }
    with(cx, |s, _| s.add_busy = true);
    post(cx, json!({ "action": "add", "name": name, "description": desc, "value": value, "pin": pin }), |d, cx| {
        with(cx, |s, _| s.add_busy = false);
        if ok(&d) {
            toast(cx, "Secret saved", w::Toast::Success);
            // The web draws the tab again: the form comes back empty.
            clear_add(cx);
            load(cx);
        } else { toast(cx, err_or(&d, "Failed to save"), w::Toast::Error); }
    });
}

impl Vault {
    pub(super) fn add_card(&self, cx: &App) -> Div {
        let i = self.inputs.as_ref().unwrap();
        let (name, _, value, a, b) = add_vals(i, cx);
        let (rule, warn) = new_lock_hint(&a, &b);
        let can = add_ok(&name, &value, &a, &b) && !self.add_busy;
        div().flex().flex_col().gap(T::SP_8).p(T::SP_16).rounded(T::R_CARD).bg(T::bg_secondary()).border_1().border_color(T::border())
            .child(sec_title("ADD A SECRET"))
            .child(w::input(&i.add_name))
            .child(field_area(&i.add_desc))
            .child(field_area(&i.add_value))
            .child(w::input(&i.add_pin))
            .child(w::input(&i.add_pin2))
            .child(div().text_size(T::TEXT_12).text_color(if warn { T::yellow() } else { T::text_muted() }).child(rule))
            .child(div().text_size(T::TEXT_12).text_color(T::text_muted()).child("The passphrase is never stored. If you lose it, this secret can only be deleted & recreated."))
            .child(div().flex().child(w::disabled(w::primary("vault-add-save", "Save secret"), !can).on_click(|_, window, cx| add_save(window, cx))))
    }
}

// ─── Edit secret ───

pub(super) fn edit(id: &str, cx: &mut App) {
    let Some(sec) = handle(cx).read(cx).secret(id) else { return };
    supports(cx, "secret-edit", move |yes, cx| {
        if !yes { toast(cx, UNSUPPORTED, w::Toast::Error); return; }
        in_window(cx, move |window, cx| {
            let job = EditJob { id: s(&sec, "id"), name: s(&sec, "name"), desc: s(&sec, "description"), lock: lock_of(&sec).into() };
            let ph = if job.lock == "passphrase" { "Passphrase" } else { "PIN" };
            let (n, d) = (job.name.clone(), job.desc.clone());
            set_lines(window, cx, |i| vec![(i.ed_name.clone(), n.clone()), (i.ed_new.clone(), String::new()), (i.ed_new2.clone(), String::new()), (i.ed_cur.clone(), String::new())]);
            set_areas(window, cx, |i| vec![(i.ed_desc.clone(), d.clone()), (i.ed_value.clone(), String::new())]);
            let cur = ready(window, cx).read(cx).inputs.as_ref().unwrap().ed_cur.clone();
            cur.update(cx, |s, cx| s.set_placeholder(ph, window, cx));
            with(cx, |s, _| s.edit = Some(Edit { job, relock: false, err: String::new(), busy: false }));
            focus_line(window, cx, false, |i| i.ed_name.clone());
        });
    });
}

pub(super) fn ed_relock(on: bool, cx: &mut App) {
    with(cx, |s, _| if let Some(e) = &mut s.edit { e.relock = on; });
    if !on { in_window(cx, |window, cx| set_lines(window, cx, |i| vec![(i.ed_new.clone(), String::new()), (i.ed_new2.clone(), String::new())])); }
    else { in_window(cx, |window, cx| focus_line(window, cx, false, |i| i.ed_new.clone())); }
}

pub(super) fn ed_close(cx: &mut App) {
    let had = with(cx, |s, _| s.edit.take().is_some());
    in_window(cx, |window, cx| {
        set_lines(window, cx, |i| vec![(i.ed_cur.clone(), String::new()), (i.ed_new.clone(), String::new()), (i.ed_new2.clone(), String::new())]);
        set_areas(window, cx, |i| vec![(i.ed_value.clone(), String::new())]);
    });
    if had { next_up(cx); }
}

pub(super) fn ed_save(cx: &mut App) {
    let e = handle(cx);
    if e.read(cx).edit.as_ref().is_none_or(|x| x.busy) { return; }
    let Some(Some(body)) = ed_form(e.read(cx), cx, |f, id| f.ok().then(|| f.body(id))) else { return };
    let id = s(&body, "id");
    with(cx, |s, _| if let Some(e) = &mut s.edit { e.busy = true; e.err.clear(); });
    post(cx, body, move |d, cx| {
        if handle(cx).read(cx).edit.as_ref().is_none_or(|e| e.job.id != id) { return; }
        if ok(&d) {
            toast(cx, "Secret saved", w::Toast::Success);
            with(cx, |s, _| { s.revealed.remove(&id); });
            ed_close(cx);
            load(cx);
            return;
        }
        let err = err_or(&d, "Could not save it.");
        let again = rules::lockish(&err);
        with(cx, |s, _| if let Some(e) = &mut s.edit { e.busy = false; e.err = err; });
        if again { in_window(cx, |window, cx| focus_line(window, cx, true, |i| i.ed_cur.clone())); }
    });
}
