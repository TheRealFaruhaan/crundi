//! Connect a phone: the dialog with the picture the Crundi app scans. The
//! server is asked what became of the code only while the dialog shows; one
//! that is closed unused is taken back.

use super::kit::*;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{cell::RefCell, rc::Rc, sync::Arc, time::Duration};

const ASK: Duration = Duration::from_millis(1500);

#[derive(Clone, PartialEq, Debug)]
enum At { Getting, Shows, Expired, Not(SharedString), Done(SharedString) }

struct Pair {
    at: At,
    /// `/api/pair/start`'s answer: the code, its link, its two pictures.
    d: Value,
    qr: bool,
    pic: Option<Arc<Image>>,
    /// "14:12": until when the code is good.
    until: String,
    wait: Option<Task<()>>,
    gone: bool,
}

thread_local! { static LAST: RefCell<WeakEntity<Pair>> = RefCell::new(WeakEntity::new_invalid()); }
fn last(cx: &App) -> Option<Entity<Pair>> { LAST.with(|l| l.borrow().upgrade()).filter(|p| !p.read(cx).gone) }

/// Open it (one at a time); `paired` once a phone was connected and it closed.
pub fn open(paired: impl Fn(&mut App) + 'static, window: &mut Window, cx: &mut App) {
    if last(cx).is_some() { return; }
    let back = window.focused(cx);
    let e = cx.new(|cx| { let mut p = Pair { at: At::Getting, d: Value::Null, qr: false, pic: None, until: "".into(), wait: None, gone: false }; p.start(cx); p });
    LAST.with(|l| *l.borrow_mut() = e.downgrade());
    let (me, paired) = (e.downgrade(), Rc::new(paired));
    w::modal_pinned(window, cx, T::ASK_W, e.into(), move |window, cx| {
        let Some(p) = me.upgrade() else { return };
        let (code, done) = p.update(cx, |p, _| { p.gone = true; p.wait = None; (if p.at == At::Shows { s(&p.d, "code") } else { "".into() }, matches!(p.at, At::Done(_))) });
        // A code left on a closed dialog is a sign-in nobody is watching: it is taken back.
        if !code.is_empty() { go(cx, move |api| api.post("/api/pair/cancel", &json!({ "code": code })), |_, _| {}); }
        if let Some(b) = &back { window.focus(b, cx); }
        if done { paired(cx); }
    });
}

fn close(p: WeakEntity<Pair>, cx: &mut App) { cx.defer(move |cx| with_window(cx, move |window, cx| if p.upgrade().is_some_and(|p| !p.read(cx).gone) { w::close_dialog(window, cx); })); }
/// Signed out: it goes with the server.
pub fn shut(cx: &mut App) { if let Some(p) = last(cx) { close(p.downgrade(), cx); } }

impl Pair {
    fn start(&mut self, cx: &mut Context<Self>) {
        (self.at, self.d, self.pic, self.qr, self.wait) = (At::Getting, Value::Null, None, false, None);
        cx.notify();
        let (origin, me) = (crate::services::kit::base(cx), cx.weak_entity());
        go(cx, move |api| meant(api.post("/api/pair/start", &json!({ "origin": origin }))), move |r, cx| {
            // (Closed while it was asked for: nobody is watching this one either.)
            let gone = me.upgrade().is_none_or(|p| p.read(cx).gone);
            if gone { if let Ok(d) = r { let code = s(&d, "code"); go(cx, move |api| api.post("/api/pair/cancel", &json!({ "code": code })), |_, _| {}); } return; }
            let _ = me.update(cx, |p, cx| {
                match r {
                    Ok(d) => {
                        p.until = at_ms(chrono::Local::now().timestamp_millis() + d["expiresIn"].as_i64().unwrap_or(300) * 1000);
                        (p.d, p.at) = (d, At::Shows);
                        p.picture();
                        p.ask(cx);
                    }
                    Err(e) => { let e = match super::kit::load_error(&e) { w::LoadError::Missing => "This server does not support connecting a phone".into(), w::LoadError::Said(t) => t }; p.at = At::Not(e); }
                }
                cx.notify();
            });
        });
    }
    /// The Crundi code, or the QR code where that one cannot be, or was asked for (the server's finished SVG).
    fn picture(&mut self) {
        let mark = s(&self.d, "mark");
        let svg = if self.qr || mark.is_empty() { s(&self.d, "qr") } else { mark };
        self.pic = (!svg.is_empty()).then(|| Arc::new(Image::from_bytes(ImageFormat::Svg, svg.into_bytes())));
    }
    fn ask(&mut self, cx: &mut Context<Self>) {
        let code = s(&self.d, "code");
        self.wait = Some(cx.spawn(async move |me, cx| loop {
            cx.background_executor().timer(ASK).await;
            let Ok(Some(api)) = me.update(cx, |_, cx| crundi_shell::api(cx)) else { return };
            let body = json!({ "code": code });
            // (One that is not answered: the next will be.)
            let r = cx.background_executor().spawn(async move { meant(api.post("/api/pair/status", &body)).unwrap_or(Value::Null) }).await;
            match s(&r, "state").as_str() {
                "paired" => {
                    let name = { let n = s(&r["device"], "name"); if n.is_empty() { "Phone".into() } else { n } };
                    let Ok(ms) = me.update(cx, |p, cx| {
                        toast_ok(cx, &format!("{name} connected"));
                        (p.at, p.qr) = (At::Done(name.into()), false);
                        p.picture();
                        cx.notify();
                        p.d["doneMs"].as_u64().unwrap_or(1500)
                    }) else { return };
                    cx.background_executor().timer(Duration::from_millis(ms + 1800)).await;
                    let _ = cx.update(|cx| close(me.clone(), cx));
                    return;
                }
                "expired" => { let _ = me.update(cx, |p, cx| { (p.at, p.pic) = (At::Expired, None); cx.notify(); }); return; }
                _ => {}
            }
        }));
    }
    fn swap(&mut self, cx: &mut Context<Self>) { self.qr = !self.qr; self.picture(); cx.notify(); }
    fn copy(&mut self, cx: &mut Context<Self>) { w::copy_text(s(&self.d, "link"), "Link copied. Paste it in the app.", cx); }

    fn line(&self) -> SharedString {
        match &self.at {
            At::Getting => "Getting a code".into(),
            At::Shows => "Open the Crundi app on your phone and point it here.".into(),
            At::Expired => "That code ran out before a phone used it.".into(),
            At::Not(e) => e.clone(),
            At::Done(n) => format!("{n} connected").into(),
        }
    }
    fn small(&self) -> String {
        if self.at != At::Shows { return String::new(); }
        format!("{}{}The code is good until {}.", if s(&self.d, "mark").is_empty() { "This address is too long for the Crundi code, so this is a QR code. " } else { "" }, if t(&self.d, "insecure") { "This server is not using https. " } else { "" }, self.until)
    }
    /// What its small buttons are: the other picture, the link, a new code.
    fn acts(&self) -> Vec<(&'static str, &'static str)> {
        let shows = self.at == At::Shows;
        let mut out = vec![];
        if shows && !s(&self.d, "mark").is_empty() { out.push(("pair-swap", if self.qr { "Show the Crundi code" } else { "Show a QR code" })); }
        if shows && !s(&self.d, "link").is_empty() { out.push(("pair-copy", "Copy the pairing link")); }
        if matches!(self.at, At::Expired | At::Not(_)) { out.push(("pair-again", "New code")); }
        out
    }
    fn act(&mut self, name: &str, cx: &mut Context<Self>) -> bool {
        if !self.acts().iter().any(|a| a.0 == name) { return false; }
        match name { "pair-swap" => self.swap(cx), "pair-copy" => self.copy(cx), _ => self.start(cx) }
        true
    }
}

impl Render for Pair {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-pairing");
        let small = self.small();
        let pic = div().size(super::sizes::PAIR_PIC).max_w_full().flex().items_center().justify_center().overflow_hidden().rounded(T::R_PANEL).bg(T::bg0()).text_size(T::TX).text_color(T::t2())
            .map(|d| match (&self.pic, &self.at) {
                (Some(i), _) => d.child(img(i.clone()).size_full().object_fit(ObjectFit::Contain)),
                (None, At::Expired) => d.child("Expired"),
                _ => d.child(w::loading("Getting a code")),
            });
        let me = cx.entity();
        div().id("settings-pair").flex().flex_col().w_full().min_h_0().max_h_full().pt(T::S_3).px(T::S_2).pb(T::S_4)
            .child(div().flex_none().px(T::S_3).py(T::S_1).text_size(T::TX_TITLE).font_weight(T::W_500).text_color(T::t1()).child(w::find::mark("Connect a phone")).child("Connect a phone"))
            .child(div().id("settings-pair-body").flex().flex_col().items_center().flex_1().min_h_0().overflow_y_scroll().gap(T::S_3).px(T::S_3).pt(T::S_2).pb(T::S_3).text_center()
                // No code: only the reason and New code, not an empty square where the picture would be.
                .when(!matches!(self.at, At::Not(_)), |d| d.child(pic))
                .child(div().id("settings-pair-line").role(Role::Status).aria_label(self.line()).text_size(T::TX).line_height(relative(1.5)).text_color(T::t1()).child(self.line()))
                .when(!small.is_empty(), |d| d.child(div().text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t2()).child(small)))
                .child(div().flex().flex_wrap().items_center().justify_center().gap(T::S_2).children(self.acts().into_iter().map(|(id, label)| { let me = me.clone(); w::small_button(id, label, None, w::Kind::Default).on_click(move |_, _, cx| me.update(cx, |p, cx| { p.act(id, cx); })) }))))
            .child(div().flex().flex_none().justify_end().pt(T::S_3).px(T::S_3).child(w::button("pair-close", "Close").on_click(|_, window, cx| window.defer(cx, w::modal_leave))))
    }
}

// ─── For the driver ───

pub fn act(name: &str, window: &mut Window, cx: &mut App) -> bool {
    let Some(p) = last(cx) else { return false };
    if name == "pair-close" { w::modal_leave(window, cx); return true; }
    p.update(cx, |p, cx| p.act(name, cx))
}
pub fn props(cx: &App) -> Value {
    last(cx).map_or(Value::Null, |p| { let p = p.read(cx); json!({ "line": p.line().to_string(), "small": p.small(), "picture": p.pic.is_some(), "qr": p.qr, "acts": p.acts().iter().map(|a| a.1).collect::<Vec<_>>() }) })
}
