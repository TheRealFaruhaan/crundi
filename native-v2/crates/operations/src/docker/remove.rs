//! "Remove web-1?": a question with two choices in it, "Also its anonymous
//! volumes" and "Stop it first" (`removeForm`). Refused, it stays and says
//! why. 4a: goes to `w::form` once that one takes checks.

use super::{detail, kit::{self, s as ss}, rows, sizes, store};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::FocusTrapElement as _;
use serde_json::{json, Value};
use std::cell::RefCell;

struct Sheet { id: String, name: String, live: bool, volumes: bool, force: bool, busy: bool, gone: bool, alert: SharedString, at: [FocusHandle; 2], no: FocusHandle, trap: FocusHandle }

thread_local! {
    /// The one that is open, for the driver.
    static LAST: RefCell<WeakEntity<Sheet>> = RefCell::new(WeakEntity::new_invalid());
}
fn last(cx: &App) -> Option<Entity<Sheet>> { LAST.with(|l| l.borrow().upgrade()).filter(|s| !s.read(cx).gone) }

pub fn ask(c: &Value, window: &mut Window, cx: &mut App) {
    let back = window.focused(cx);
    let live = matches!(ss(c, "state").as_str(), "running" | "paused");
    let sheet = cx.new(|cx| {
        let stop = || cx.focus_handle().tab_index(0).tab_stop(true);
        Sheet { id: ss(c, "id"), name: ss(c, "name"), live, volumes: false, force: live, busy: false, gone: false, alert: "".into(), at: [stop(), stop()], no: stop(), trap: stop().tab_stop(false) }
    });
    LAST.with(|l| *l.borrow_mut() = sheet.downgrade());
    // It starts on Cancel: Enter never takes anything away.
    let no = sheet.read(cx).no.clone();
    lay(sheet, back, window, cx);
    window.focus(&no, cx);
}

/// On the shared layer. Nothing closes one that works: a press outside puts it back.
fn lay(sheet: Entity<Sheet>, back: Option<FocusHandle>, window: &mut Window, cx: &mut App) {
    let (me, seen) = (sheet.downgrade(), sheet.downgrade());
    w::modal_pinned(window, cx, T::ASK_W, sheet.into(), move |window, cx| {
        if let Some(s) = me.upgrade().filter(|s| s.read(cx).busy && crundi_shell::api(cx).is_some()) { return lay(s, back.clone(), window, cx); }
        let _ = me.update(cx, |s, _| s.gone = true);
        if let Some(b) = &back { window.focus(b, cx); }
    });
    w::modal_asks(cx, move |cx| seen.upgrade().map(|s| { let s = s.read(cx); w::Dirty { changed: s.volumes as usize + (s.live && !s.force) as usize, of: 2 } }).unwrap_or_default());
}

impl Sheet {
    fn flip(&mut self, i: usize, cx: &mut Context<Self>) { if !self.busy { if i == 0 { self.volumes = !self.volumes } else { self.force = !self.force } cx.notify(); } }

    fn answer(&mut self, cx: &mut Context<Self>) {
        if self.busy || self.gone { return; }
        (self.busy, self.alert) = (true, "".into());
        cx.notify();
        let (me, id, name) = (cx.weak_entity(), self.id.clone(), self.name.clone());
        let body = json!({ "id": id, "volumes": self.volumes, "force": self.force });
        cx.defer(move |cx| kit::go(cx, move |api| kit::meant(api.post("/api/docker/containers/remove", &body)), move |r, cx| {
            let open = me.update(cx, |s, cx| { s.busy = false; if let Err(e) = &r { s.alert = kit::why(e).into(); } cx.notify(); !s.gone }).unwrap_or(false);
            let Ok(v) = r else { return };
            if open { kit::with_window(cx, w::close_dialog); }
            kit::ok(cx, &format!("Removed {}", rows::named(&v, &name)));
            if detail::container(cx).is_some_and(|c| ss(&c, "id") == id) { detail::close(cx); }
            store::reload(cx);
        }));
    }

    /// The whole row is the control: a press, or Space on it.
    fn check(&self, i: usize, label: &'static str, desc: &'static str, on: bool, window: &Window, cx: &mut Context<Self>) -> Stateful<Div> {
        let at = &self.at[i];
        div().id(label).relative().flex().flex_col().rounded(T::R_CTL).cursor_pointer().role(Role::CheckBox).aria_label(label).aria_toggled(if on { Toggled::True } else { Toggled::False }).track_focus(at)
            .on_click(cx.listener(move |s, _, _, cx| s.flip(i, cx)))
            .when(w::looks::key_focused(at, window), |d| d.child(div().absolute().top(-sizes::RING).left(-sizes::RING).right(-sizes::RING).bottom(-sizes::RING).rounded(T::R_CTL).border_2().border_color(T::accent())))
            .child(div().flex().items_center().gap(sizes::CHECK_GAP).child(w::check((label, 1usize), "", on, |_, _, _| {})).child(w::find::mark(label))
                .child(div().min_w_0().text_size(T::TX_DESC).line_height(relative(1.5)).text_color(T::t2()).child(label)))
            .when(!desc.is_empty(), |d| d.child(div().mt(T::S_2).pl(T::CHECKBOX + sizes::CHECK_GAP).text_size(T::TX_META).line_height(relative(1.45)).text_color(T::t3()).child(desc)))
    }
}

impl Render for Sheet {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("docker-remove");
        let title: SharedString = format!("Remove {}?", self.name).into();
        let ok = if self.busy { w::busy("docker-remove-ok", "Remove", w::Kind::Danger, w::Ctl::Normal) } else { w::danger("docker-remove-ok", "Remove").on_click(cx.listener(|s, _, _, cx| s.answer(cx))) };
        div().id("docker-remove").flex().flex_col().w_full().pt(T::S_3).px(T::S_2).pb(T::S_4)
            .child(div().px(T::S_3).py(T::S_1).text_size(T::TX_TITLE).font_weight(T::W_500).text_color(T::t1()).child(w::find::mark(title.clone())).child(title))
            .child(div().flex().flex_col().gap(T::S_3).px(T::S_3).py(T::S_1)
                .when(!self.alert.is_empty(), |d| d.child(w::alert_line(self.alert.clone())))
                .child(div().text_size(T::TX_DESC).line_height(relative(T::LH_DESC)).text_color(T::t2()).child("This cannot be undone."))
                .child(self.check(0, "Also its anonymous volumes", "", self.volumes, window, cx))
                .when(self.live, |d| d.child(self.check(1, "Stop it first", "It is running: without this the engine refuses.", self.force, window, cx))))
            .child(div().flex().flex_wrap().justify_end().items_center().gap(T::S_2).pt(T::S_3).px(T::S_3)
                .child(w::disabled(w::button("docker-remove-no", "Cancel"), self.busy).track_focus(&self.no).on_click(|_, window, cx| window.defer(cx, w::modal_leave))).child(ok))
            .focus_trap("docker-remove-trap", &self.trap)
    }
}

/// Signed out: a question about that server is no more.
pub fn shut(cx: &mut App) { if let Some(s) = last(cx) { s.update(cx, |s, _| s.busy = false); cx.defer(|cx| kit::with_window(cx, w::close_dialog)); } }

/// The driver's: its two choices, then Remove.
pub fn drive(volumes: bool, force: bool, cx: &mut App) { if let Some(s) = last(cx) { s.update(cx, |s, cx| { s.volumes = volumes; s.force = force && s.live; s.answer(cx) }); } }
pub fn props(cx: &App) -> Value {
    last(cx).map_or(Value::Null, |s| { let s = s.read(cx); json!({ "title": format!("Remove {}?", s.name), "volumes": s.volumes, "force": s.force, "asksForce": s.live, "busy": s.busy, "alert": s.alert.to_string() }) })
}
