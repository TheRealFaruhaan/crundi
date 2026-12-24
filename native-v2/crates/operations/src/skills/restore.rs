//! "Restore from a backup instead", at the first sign-in (the web's
//! crundi-signin.js `restore()`): the storage, the backups found in it, the
//! passphrase, and how far it is until the server is back. The sign-in page
//! draws it in its own box (`crundi_shell::register_login_restore`).

use super::{common::{self as c, ok}, get, upd, Sk};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};

#[derive(Default)]
pub(crate) struct Lr {
    lr_base: String, lr_items: Vec<Value>, lr_since: f64,
    lr_open: bool, lr_list: String, lr_error: String, lr_progress: bool, lr_going: bool, lr_finding: bool,
    pub(crate) lr_picked: usize, lr_phase: String, lr_frac: f32, pub(crate) lr_vhost: bool, lr_epoch: u64,
    lr_found_for: Value, lr_pass_wrong: bool, lr_focused: u64,
}

impl Lr {
    pub(crate) fn signed_out(&mut self) {
        let was = std::mem::take(self);
        *self = Lr { lr_base: was.lr_base, lr_open: was.lr_open, lr_items: was.lr_items, lr_epoch: was.lr_epoch, ..Default::default() };
    }
}

/// bkPhaseText.
pub fn phase_text(r: &Value) -> String {
    let total = c::n(r, "total");
    let pct = if total > 0.0 { format!(" {}%", (100.0 * c::n(r, "done") / total).round() as i64) } else { String::new() };
    match c::s(r, "phase").as_str() {
        "collecting" => "Gathering files…".into(),
        "packing" => format!("Packing and encrypting…{pct}"),
        "uploading" => format!("Uploading…{pct}"),
        "tidying" => "Removing old backups…".into(),
        "downloading" => format!("Downloading…{pct}"),
        "unpacking" => "Decrypting and unpacking…".into(),
        _ => "Working…".into(),
    }
}

/// bkBar: the share done, or -1 when the phase can't say.
pub fn bar_frac(r: Option<&Value>) -> f32 {
    let Some(r) = r else { return 0.0 };
    let total = c::n(r, "total");
    let ph = c::s(r, "phase");
    if total > 0.0 && ph != "unpacking" && ph != "collecting" && ph != "tidying" { (c::n(r, "done") / total).min(1.0) as f32 } else { -1.0 }
}

/// Open "Restore from a backup" over the sign-in page, for `server` (its base URL).
pub fn open_login_restore(cx: &mut App, server: &str) {
    let base = server.trim_end_matches('/').to_string();
    upd(cx, |s| {
        let b = &mut s.b;
        b.lr_base = base; b.lr_items.clear(); b.lr_list.clear(); b.lr_error.clear(); b.lr_progress = false; b.lr_going = false;
        b.lr_finding = false; b.lr_picked = 0; b.lr_open = true; b.lr_epoch += 1;
        s.f.set("lr-pass", "");
        // The folder starts as the web's (value="crundi/").
        if s.f.get("lr-prefix").is_empty() { s.f.set("lr-prefix", "crundi/"); }
    });
}

fn lr_storage(s: &Sk) -> Value {
    let region = s.f.trim("lr-region");
    json!({
        "endpoint": s.f.trim("lr-endpoint"), "bucket": s.f.trim("lr-bucket"),
        "region": if region.is_empty() { "auto".to_string() } else { region },
        "prefix": s.f.trim("lr-prefix"), "accessKeyId": s.f.trim("lr-key"), "secretAccessKey": s.f.trim("lr-secret"),
        "pathStyle": !s.b.lr_vhost,
    })
}

/// An unauthenticated call to the server being restored, off the UI thread.
fn open(cx: &mut App, method: &'static str, path: &'static str, body: Option<Value>, done: impl FnOnce(Result<Value, String>, &mut App) + 'static) {
    let base = get(cx, |s| s.b.lr_base.clone());
    crundi_shell::run(cx, move || crundi_core::api::open_call(&base, method, path, body.as_ref()).map_err(|e| crundi_core::reach::says(&e)), done);
}

pub fn lr_act(cx: &mut App, action: &str) {
    match action {
        "lr-back" => upd(cx, |s| { s.b.lr_open = false; s.b.lr_epoch += 1; }),
        "lr-find" => {
            let st = upd(cx, |s| { s.b.lr_error.clear(); s.b.lr_pass_wrong = false; s.b.lr_finding = true; lr_storage(s) });
            open(cx, "POST", "/api/backup/setup/list", Some(json!({ "storage": st })), |r, cx| upd(cx, |s| {
                s.b.lr_finding = false;
                let d = match r { Ok(d) => d, Err(e) => { s.b.lr_error = e; return; } };
                if !ok(&d) { s.b.lr_error = c::err_of(&d, "Could not list the bucket"); return; }
                s.b.lr_found_for = lr_storage(s);
                let items = d.get("items").and_then(|x| x.as_array()).cloned().unwrap_or_default();
                s.b.lr_list = if items.is_empty() { "empty" } else { "data" }.into();
                if items.is_empty() { s.b.lr_error = LR_EMPTY.into(); }
                s.b.lr_items = items;
                s.b.lr_picked = 0;
            }));
        }
        "lr-go" => {
            let key = get(cx, |s| s.b.lr_items.get(s.b.lr_picked).map(|x| c::s(x, "key")));
            let Some(key) = key else { upd(cx, |s| s.b.lr_error = "Choose a backup".into()); return };
            let pass = get(cx, |s| s.f.get("lr-pass"));
            if pass.is_empty() { upd(cx, |s| { s.b.lr_error.clear(); s.b.lr_pass_wrong = true; }); return; }
            let (st, epoch) = upd(cx, |s| { s.b.lr_error.clear(); s.b.lr_pass_wrong = false; s.b.lr_going = true; (lr_storage(s), s.b.lr_epoch) });
            open(cx, "POST", "/api/backup/setup/restore", Some(json!({ "storage": st, "key": key, "passphrase": pass })), move |r, cx| {
                let d = match r { Ok(d) => d, Err(e) => { upd(cx, |s| { s.b.lr_error = e; s.b.lr_going = false; }); return; } };
                if !ok(&d) { upd(cx, |s| { s.b.lr_error = c::err_of(&d, "Could not start the restore"); s.b.lr_going = false; }); return; }
                upd(cx, |s| { s.b.lr_progress = true; s.b.lr_phase.clear(); s.b.lr_frac = -1.0; });
                lr_poll(cx, c::t(&d, "restartMode"), epoch);
            });
        }
        _ => {}
    }
}

fn lr_live(cx: &mut App, epoch: u64) -> bool { get(cx, |s| s.b.lr_open && s.b.lr_epoch == epoch) }

fn lr_poll(cx: &mut App, mode: bool, epoch: u64) {
    open(cx, "GET", "/api/backup/setup/status", None, move |r, cx| {
        if !lr_live(cx, epoch) { return; }
        let d = r.ok();
        if let Some(run) = d.as_ref().and_then(|d| d.get("running")).filter(|x| x.is_object()) {
            let (p, f) = (phase_text(run), bar_frac(Some(run)));
            upd(cx, |s| { s.b.lr_phase = p; s.b.lr_frac = f; });
            c::after(cx, 800, move |cx| lr_poll(cx, mode, epoch));
            return;
        }
        if let Some(a) = d.as_ref().and_then(|d| d.get("restoreAttempt")).filter(|x| x.is_object()) {
            if !ok(a) { let e = c::s(a, "error"); upd(cx, |s| { s.b.lr_progress = false; s.b.lr_error = e; s.b.lr_going = false; }); return; }
            if !mode { upd(cx, |s| { s.b.lr_phase = "The backup is ready. Restart Crundi to finish restoring it.".into(); s.b.lr_frac = 0.0; }); return; }
            upd(cx, |s| { s.b.lr_phase = "Restored. Crundi is restarting; sign in with the backup’s password when it is back.".into(); s.b.lr_frac = 0.0; s.b.lr_since = c::now_ms(); });
            lr_wait_back(cx, epoch);
            return;
        }
        // Not started yet, or the server is already restarting.
        c::after(cx, 800, move |cx| lr_poll(cx, mode, epoch));
    });
}

fn lr_wait_back(cx: &mut App, epoch: u64) {
    c::after(cx, 2500, move |cx| {
        if !lr_live(cx, epoch) { return; }
        open(cx, "GET", "/api/auth/methods", None, move |r, cx| {
            if let Ok(m) = r { if ok(&m) && !c::t(&m, "setupRequired") {
                // Back: the sign-in page asks the server again (the web reloads the page).
                let base = upd(cx, |s| { s.b.lr_open = false; s.b.lr_base.clone() });
                crate::compat::session::check_server(cx, &base);
                return;
            } }
            if c::now_ms() - get(cx, |s| s.b.lr_since) < 180000.0 { lr_wait_back(cx, epoch); }
            else { upd(cx, |s| s.b.lr_phase = "Crundi has not come back yet. Reload this page in a moment.".into()); }
        });
    });
}

fn col(gap: Pixels) -> Div { div().flex().flex_col().gap(gap) }
fn restore_key(k: &'static str, arg: &str, cx: &mut App) {
    if c::key_arg(arg).1 { return; }
    match k {
        "lr-pass" => lr_act(cx, "lr-go"),
        // Enter in the storage's boxes looks for the backups (the web form's submit).
        "lr-endpoint" | "lr-bucket" | "lr-region" | "lr-prefix" | "lr-key" | "lr-secret" => lr_act(cx, "lr-find"),
        _ => {}
    }
}

/// "Restore from a backup" (#login-restore): the form the sign-in box shows
/// in the setup form's place while open (the Shell titles the box).
pub fn lr_render(window: &mut Window, cx: &mut App) -> Option<AnyElement> {
    if !get(cx, |s| s.b.lr_open) { return None; }
    // The sign-in page's restore form (crundi-signin.js restore()), in its 360
    // column: labelled 40 fields, the storage's in mono, as the web's.
    let ln = |window: &mut Window, cx: &mut App, k: &'static str, ph: &str, masked: bool| c::line::<Sk>(window, cx, k, ph, masked, Some(restore_key));
    let ep = ln(window, cx, "lr-endpoint", "https://ACCOUNT.r2.cloudflarestorage.com", false);
    let bu = ln(window, cx, "lr-bucket", "", false);
    let rg = ln(window, cx, "lr-region", "auto", false);
    let pf = ln(window, cx, "lr-prefix", "", false);
    let ky = ln(window, cx, "lr-key", "", false);
    let se = ln(window, cx, "lr-secret", "", true);
    let ps = ln(window, cx, "lr-pass", "", true);
    // Opened: the keyboard in the first box, once (as the web's show()).
    if super::quiet(cx, |s| { let f = s.b.lr_focused != s.b.lr_epoch; s.b.lr_focused = s.b.lr_epoch; f }) { ep.update(cx, |i, cx| i.focus(window, cx)); }
    let s = super::st(cx);
    let b = &s.b;
    // Another storage is another list: what was found goes, and Find backups is the thing to press again.
    let found = b.lr_list == "data" && lr_storage(s) == b.lr_found_for;
    let busy = b.lr_progress;
    let mut card = col(T::S_3).id("login-restore").w_full().min_w_0()
        .when(!b.lr_error.is_empty(), |d| d.child(w::notice("lr-say", if b.lr_list == "empty" && b.lr_error == LR_EMPTY { w::Tone::Warn } else { w::Tone::Bad }, b.lr_error.clone())))
        .when(!busy, |d| d.child(div().text_size(T::TX).line_height(relative(T::LH)).text_color(T::t2())
            .child("The storage your backups are in. The settings and the sign-in they were made with come back.")));
    if !busy {
        card = card
            .child(lr_field("Endpoint", lr_box(&ep, true, false)))
            .child(div().flex().gap(T::S_2).min_w_0()
                .child(lr_field("Bucket", lr_box(&bu, true, false)).flex_1())
                .child(lr_field("Region", lr_box(&rg, true, false)).flex_none().w(T::SP_48 + T::SP_48 + T::SP_24)))
            .child(lr_field("Folder", lr_box(&pf, true, false)))
            .child(lr_field("Access key ID", lr_box(&ky, true, false)))
            .child(lr_field("Secret access key", lr_box(&se, true, true)))
            .child(w::check("lr-vhost", "Virtual-hosted addresses (bucket in the hostname)", b.lr_vhost, |v, _, cx| upd(cx, |s| s.b.lr_vhost = *v)))
            .child(lr_wide(if b.lr_finding { w::busy("lr-find", "Find backups", if found { w::Kind::Default } else { w::Kind::Primary }, w::Ctl::Normal) }
                else if found { w::button("lr-find", "Find backups").on_click(|_, _, cx| lr_act(cx, "lr-find")) }
                else { w::primary("lr-find", "Find backups").on_click(|_, _, cx| lr_act(cx, "lr-find")) }));
    }
    if found && !busy {
        // The backups as options (DS › Options, a radio group): when, then where from and how big.
        let mut list = col(T::S_2).child(w::field_label("Backups"));
        for (i, it) in b.lr_items.iter().enumerate() {
            let desc = [c::s(it, "host"), c::fmt_bytes(c::n(it, "size"))].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" · ");
            list = list.child(w::choice_card(("lr-item", i), i == b.lr_picked)
                .child(div().pt(T::S_05).child(w::choice_mark(false, i == b.lr_picked, false)))
                .child(div().flex().flex_col().min_w_0()
                    .child(div().text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1()).child(c::ms_of(it, "at").map(c::medium_short).unwrap_or_default()))
                    .child(div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(desc)))
                .on_click(move |_, _, cx| upd(cx, |s| s.b.lr_picked = i)));
        }
        card = card.child(list)
            .child(lr_field("Backup passphrase", lr_box(&ps, false, true))
                .when(b.lr_pass_wrong, |d| d.child(div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::bad()).child(LR_PASS))))
            .child(lr_wide(if b.lr_going { w::busy("lr-go", "Restore", w::Kind::Primary, w::Ctl::Normal) } else { w::primary("lr-go", "Restore").on_click(|_, _, cx| lr_act(cx, "lr-go")) }));
    }
    if busy {
        // How far it is, or the spinner where that cannot be known (.ar-run).
        let known = b.lr_frac >= 0.0;
        card = card.child(col(T::S_2)
            .child(div().flex().items_center().gap(T::S_2).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t2())
                .when(!known, |d| d.child(w::spinner(T::IC)))
                .child(if b.lr_phase.is_empty() { "Starting".to_string() } else { b.lr_phase.clone() }))
            .when(known && b.lr_frac > 0.0, |d| d.child(w::meter_line(b.lr_frac, None, ""))));
    } else {
        card = card.child(lr_wide(w::ghost("lr-back", "Set up a new password instead").on_click(|_, _, cx| lr_act(cx, "lr-back"))));
    }
    Some(card.into_any_element())
}

const LR_EMPTY: &str = "No backups in this folder. Check its name.";
const LR_PASS: &str = "Enter the passphrase the backup was made with";
/// A labelled field of the restore form (the sign-in column's `.ar-field`).
fn lr_field(label: &str, input: impl IntoElement) -> Div {
    div().flex().flex_col().gap(T::S_2).min_w_0().child(w::field_label(label.to_string())).child(input)
}
/// The column's 40 box: the storage's words in mono; a secret with its eye.
fn lr_box(state: &Entity<w::InputState>, mono: bool, secret: bool) -> AnyElement {
    let i = if secret { Styled::h(w::secret_field(state), T::H_FIELD).px(T::S_3).text_size(T::TX).rounded(T::R_CTL) } else { w::field(state) };
    i.w_full().when(mono, |i| i.font_family(T::MONO)).into_any_element()
}
/// A button as wide as the column, 40 high.
fn lr_wide(b: gpui_component::button::Button) -> gpui_component::button::Button { Styled::h(b.w_full(), T::H_FIELD) }

/// For the driver.
pub fn props(cx: &App) -> Value {
    let b = &super::st(cx).b;
    json!({ "open": b.lr_open, "list": b.lr_list, "error": b.lr_error, "finding": b.lr_finding, "progress": b.lr_progress, "phase": b.lr_phase })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[::core::prelude::v1::test]
    fn phases() {
        assert_eq!(phase_text(&json!({ "phase": "uploading", "done": 1, "total": 4 })), "Uploading… 25%");
        assert_eq!(phase_text(&json!({ "phase": "collecting" })), "Gathering files…");
        assert_eq!(phase_text(&json!({})), "Working…");
        assert_eq!(bar_frac(Some(&json!({ "phase": "uploading", "done": 1, "total": 4 }))), 0.25);
        assert_eq!(bar_frac(Some(&json!({ "phase": "unpacking", "done": 1, "total": 4 }))), -1.0);
    }
}
