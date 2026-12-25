//! 8.3: a homepool request answered in the chat (capability
//! homepool-in-chat; the web's CrundiChatCards.homepool,
//! app/vendor/crundi-chat-homepool.js; redesign-3.md 3.14).
//!
//! Pending, a card (`.ds-card.cc-hp`): "Homepool" over the title by kind,
//! the reason, then the limits the owner sets before approving (networks,
//! Expires, a daily cap in MB, Fall back to the server; for the browser
//! kind, This chat or The whole project), then Approve and Refuse, with why
//! Approve is held back or the server's refusal beside them. Answered (here
//! or elsewhere), one line with the homepool icon. What the owner set is
//! kept by its request while the app runs (a Global), so the card may be
//! drawn again, in another pane too, without losing it. The words and the
//! body sent are crundi_core::homepool's (held to homepool-card.json).
//! A server without the capability: the web's stand-in line.

use super::{kit, LogView};
use crate::store::Row;
use crundi_core::homepool::{self as hp, Draft, EXPIRY};
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::rc::Rc;

/// One request's card: what the owner set, the action under way
/// ("approve" | "refuse" | ""), the server's refusal.
#[derive(Clone, Debug)]
pub struct Hp { pub draft: Draft, pub busy: String, pub error: String }

/// Every pending request's card, by request id (the web's `drafts`).
#[derive(Default)]
struct Cards(HashMap<String, Hp>);
impl Global for Cards {}

/// Each log's daily cap boxes, by request id.
#[derive(Default)]
pub struct View { cap: HashMap<String, (Entity<w::InputState>, Subscription)> }

fn s(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }
fn now_ms() -> i64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0) }

fn card_of(e: &Value, cx: &mut App) -> Hp {
    let id = s(e, "requestId");
    cx.default_global::<Cards>().0.entry(id).or_insert_with(|| Hp { draft: Draft::of(e), busy: String::new(), error: String::new() }).clone()
}

fn edit(id: &str, cx: &mut App, f: impl FnOnce(&mut Hp)) {
    if let Some(c) = cx.default_global::<Cards>().0.get_mut(id) { f(c); }
}

/// The chat's logs draw again (and measure the row again: the card's height changes).
fn redraw(chat: &str, entry: &str, cx: &mut App) {
    if let Some(st) = crate::find(cx, chat) {
        let e = entry.to_string();
        st.update(cx, |st, cx| { st.remeasure(&e); cx.notify(); });
    }
}

fn cap_box(v: &mut LogView, req: &str, chat: &str, entry: &str, start: &str, window: &mut Window, cx: &mut Context<LogView>) -> Entity<w::InputState> {
    if let Some((st, _)) = v.ui.hp.cap.get(req) { return st.clone(); }
    let st = cx.new(|cx| { let mut i = w::InputState::new(window, cx).placeholder("None"); i.set_value(start.to_string(), window, cx); i });
    let (r, c, e) = (req.to_string(), chat.to_string(), entry.to_string());
    let sub = cx.subscribe_in(&st, window, move |_: &mut LogView, st, ev: &w::InputEvent, _, cx| {
        if let w::InputEvent::Change = ev {
            let t = st.read(cx).value().to_string();
            edit(&r, cx, |k| k.draft.cap = t);
            redraw(&c, &e, cx);
        }
    });
    v.ui.hp.cap.insert(req.to_string(), (st.clone(), sub));
    st
}

/// The card of a homepool entry.
pub fn card(v: &mut LogView, r: &Row, fs: f32, window: &mut Window, cx: &mut Context<LogView>) -> AnyElement {
    let e = r.shown.raw.clone();
    let req_id = s(&e, "requestId");
    let status = s(&e, "status");
    if crundi_shell::caps::has(cx, "homepool-in-chat") == Some(false) {
        return div().w_full().text_size(T::TX_DESC * fs).line_height(relative(T::LH)).text_color(T::t3()).flex().justify_center().child(r.shown.text.clone()).into_any_element();
    }
    if !status.is_empty() && status != "pending" {
        cx.default_global::<Cards>().0.remove(&req_id);
        v.ui.hp.cap.remove(&req_id);
        let line = hp::answered(&e, now_ms(), &chrono::Local);
        return div().w_full().flex().items_start().gap(T::S_15).text_size(T::TX_DESC * fs).line_height(relative(T::LH)).text_color(T::t2())
            .child(div().flex_none().h(T::TX_DESC * fs * T::LH).flex().items_center().text_color(T::t3()).child(w::ico(Ico::Homepool, T::IC_ROW)))
            .child(div().flex_1().min_w_0().child(line))
            .into_any_element();
    }
    let k = card_of(&e, cx);
    let chat = v.chat(cx);
    let entry = r.shown.id.clone();
    let req = e.get("req").cloned().unwrap_or(Value::Null);
    let browser = s(&req, "kind") == "browser";
    let reason = s(&req, "reason");
    let label = |t: &'static str| div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(t);
    let lim = || div().flex().flex_col().items_start().gap(T::S_1).min_w_0().max_w_full();
    let mut lims = div().flex().flex_col().gap(T::S_2);
    if browser {
        let (r2, c2, e2) = (req_id.clone(), chat.clone(), entry.clone());
        let pick = move |i: &usize, _: &mut Window, cx: &mut App| { let sc = if *i == 1 { "project" } else { "chat" }; edit(&r2, cx, |k| k.draft.scope = sc.into()); redraw(&c2, &e2, cx); };
        let on = if k.draft.scope == "project" { 1 } else { 0 };
        lims = lims.child(lim().child(label("For")).child(w::segmented("hp-scope", &["This chat", "The whole project"], on, pick)));
    } else {
        // Networks: each on or off by itself.
        let nets: Vec<(String, String)> = e.get("networks").and_then(|n| n.as_array()).map(|a| a.iter().map(|n| { let id = s(n, "id"); let name = s(n, "name"); (id.clone(), if name.is_empty() { id } else { name }) }).collect()).unwrap_or_default();
        let group: SharedString = format!("hp-nets-{req_id}").into();
        let n = nets.len();
        let ids: Rc<Vec<String>> = Rc::new(nets.iter().map(|x| x.0.clone()).collect());
        let (r2, c2, e2) = (req_id.clone(), chat.clone(), entry.clone());
        let flip: Rc<dyn Fn(&usize, &mut Window, &mut App)> = Rc::new(move |i: &usize, _, cx: &mut App| {
            if let Some(id) = ids.get(*i) { let id = id.clone(); edit(&r2, cx, |k| { k.draft.toggle(&id); k.error.clear(); }); redraw(&c2, &e2, cx); }
        });
        let mut track = w::seg::track().flex_wrap().max_w_full();
        for (i, (id, name)) in nets.iter().enumerate() {
            let on = k.draft.networks.contains(id);
            track = track.child(w::seg::keys(w::seg::item((group.clone(), i), on, flip.clone(), i, n).child(name.clone()), group.clone(), i, n, true, flip.clone()));
        }
        lims = lims.child(lim().child(label("Networks")).child(track));
        // Expires: a select pill and its menu.
        let anchor = w::Anchor::of(SharedString::from(format!("hp-exp-a-{req_id}")), window, cx);
        let a = anchor.clone();
        let (r3, c3, e3) = (req_id.clone(), chat.clone(), entry.clone());
        let cur = k.draft.expiry.clone();
        let opener: SharedString = format!("hp-exp-{req_id}").into();
        let op2 = opener.clone();
        let pill = w::select_pill(opener, None, k.draft.expiry_words(), false).child(anchor.measure())
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .on_click(move |_, _, cx| {
                let mut rows = vec![w::MenuRow::title("Expires")];
                rows.extend(EXPIRY.iter().map(|x| w::MenuRow::item(x.0, if x.0 == "never" { "Never".to_string() } else { format!("In {}", x.1) }).on(x.0 == cur)));
                let opts = w::MenuOpts { opener: Some(op2.clone()), ..Default::default() };
                let (r4, c4, e4) = (r3.clone(), c3.clone(), e3.clone());
                w::open_menu(cx, w::Placement::Below(a.bounds()), rows, opts, move |id, _, cx| { edit(&r4, cx, |k| k.draft.expiry = id); redraw(&c4, &e4, cx); });
            });
        lims = lims.child(lim().child(label("Expires")).child(pill));
        // The daily cap, in MB.
        let cap = cap_box(v, &req_id, &chat, &entry, &k.draft.cap, window, cx);
        let bad = !hp::cap_valid(&k.draft.cap);
        let field = w::field(&cap).suffix(div().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child("MB"));
        lims = lims.child(lim().child(label("Daily cap")).child(div().w_full().max_w(T::HP_CAP_W).on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .when(bad, |d| d.rounded(T::R_CTL).border_1().border_color(T::bad())).child(field)));
        // Fall back to the server: the row is the switch.
        let (r5, c5, e5) = (req_id.clone(), chat.clone(), entry.clone());
        let fb = k.draft.fallback;
        lims = lims.child(div().id(SharedString::from(format!("hp-fb-{req_id}"))).flex().items_center().gap(T::S_2).w_full().min_h(T::H_CTL).cursor_pointer()
            .text_size(T::TX).text_color(T::t1())
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .on_click(move |_, _, cx| { edit(&r5, cx, |k| k.draft.fallback = !k.draft.fallback); redraw(&c5, &e5, cx); })
            .child(div().flex_1().min_w_0().child("Fall back to the server"))
            .child(w::switch_face(fb, false)));
    }
    let why = k.draft.why_not(browser);
    let busy = k.busy.clone();
    let btn = |key: &'static str, words: &'static str, kind: w::Kind, off: bool| -> AnyElement {
        let id = SharedString::from(format!("hp-{key}-{req_id}"));
        if busy == key { return w::busy(id, words, kind, w::Ctl::Small).into_any_element(); }
        let (r7, c7, e7, ev) = (req_id.clone(), chat.clone(), entry.clone(), e.clone());
        let b = w::small_button(id, words, None, kind);
        w::disabled(b, off).on_click(move |_, _, cx| decide(&ev, &r7, &c7, &e7, key == "approve", cx)).into_any_element()
    };
    let mut acts = kit::acts().mt(T::S_1)
        .child(btn("approve", "Approve", w::Kind::Primary, why.is_some() || (!busy.is_empty() && busy != "approve")))
        .child(btn("refuse", "Refuse", w::Kind::Default, !busy.is_empty() && busy != "refuse"));
    if !k.error.is_empty() { acts = acts.child(div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::bad()).child(k.error.clone())); }
    else if let Some(why) = why { acts = acts.child(div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(why)); }
    kit::card().gap(T::S_2)
        .child(div().flex().items_center().gap(T::S_15).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(w::ico(Ico::Homepool, T::IC_ROW)).child("Homepool"))
        .child(kit::title(hp::title(&req), fs))
        .when(!reason.is_empty(), |d| d.child(div().text_size(T::TX_DESC * fs).line_height(relative(T::LH)).text_color(T::t2()).child(reason.clone())))
        .child(lims)
        .child(acts)
        .into_any_element()
}

/// Approve or Refuse: `POST /api/homepool {action: "request-decide"}`. The
/// server's patch answers it everywhere; the card takes the answer at once.
fn decide(e: &Value, req_id: &str, chat: &str, entry: &str, approve: bool, cx: &mut App) {
    let Some(k) = cx.default_global::<Cards>().0.get(req_id).cloned() else { return };
    if !k.busy.is_empty() { return; }
    let browser = e.pointer("/req/kind").and_then(|x| x.as_str()) == Some("browser");
    let body = k.draft.decide_body(req_id, approve, browser, now_ms());
    edit(req_id, cx, |k| { k.busy = if approve { "approve".into() } else { "refuse".into() }; k.error.clear(); });
    redraw(chat, entry, cx);
    let (r, c, en) = (req_id.to_string(), chat.to_string(), entry.to_string());
    let changes = body["changes"].clone();
    crundi_shell::call(cx, move |api| match api.post("/api/homepool", &body) {
        Err(crundi_core::api::ApiError::Status(code, _)) if [403, 404, 405].contains(&code) => Ok(json!({ "__status": code })),
        r => r,
    }, move |res, cx| {
        let err = match &res {
            Ok(v) => match v.get("__status").and_then(|x| x.as_u64()) { Some(code) => hp::decide_error(code as u16, None), None => hp::decide_error(200, Some(v)) },
            Err(e) if e == crundi_core::reach::CANNOT_REACH => Some("The server cannot be reached. Check the connection and try again".into()),
            Err(e) => Some(e.clone()),
        };
        edit(&r, cx, |k| k.busy.clear());
        if let Some(err) = err { edit(&r, cx, |k| k.error = err); redraw(&c, &en, cx); return; }
        let st = res.ok().and_then(|v| v.pointer("/request/status").and_then(|x| x.as_str()).map(str::to_string)).unwrap_or_else(|| if approve { "approved".into() } else { "refused".into() });
        let key = if approve && !browser { json!({ "networks": changes["networks"], "expiresAt": if changes["expiresAt"].is_null() { json!(0) } else { changes["expiresAt"].clone() }, "dailyCapMb": changes["dailyCapMb"], "fallbackToServer": changes["fallbackToServer"] }) } else { Value::Null };
        if let Some(store) = crate::find(cx, &c) {
            super::shared::local(&store, json!({ "type": "patch", "id": en, "patch": { "status": st, "decided": { "by": "chat", "key": key } } }), cx);
        }
    });
}

/// The driver's actions on the newest pending homepool card: hp-net <i>,
/// hp-scope <chat|project>, hp-expiry <key>, hp-cap <text>, hp-fallback,
/// hp-approve, hp-refuse.
pub fn act(name: &str, args: &[String], v: &mut LogView, window: &mut Window, cx: &mut Context<LogView>) -> Option<Value> {
    let what = name.strip_prefix("hp-")?;
    if !["net", "scope", "expiry", "cap", "fallback", "approve", "refuse"].contains(&what) { return None; }
    let e = v.store.read(cx).conv.entries.iter().rev().find(|e| s(e, "kind") == "homepool" && s(e, "status") == "pending").cloned();
    let Some(e) = e else { return Some(json!({ "ok": false, "error": "no pending homepool request" })) };
    let (req, chat, entry) = (s(&e, "requestId"), v.chat(cx), s(&e, "id"));
    let _ = card_of(&e, cx);
    let a = args.first().cloned().unwrap_or_default();
    match what {
        "net" => {
            let id = e.get("networks").and_then(|n| n.as_array()).and_then(|n| n.get(a.parse::<usize>().unwrap_or(0))).map(|n| s(n, "id")).unwrap_or_default();
            edit(&req, cx, |k| { k.draft.toggle(&id); k.error.clear(); });
        }
        "scope" => edit(&req, cx, |k| k.draft.scope = if a == "project" { "project".into() } else { "chat".into() }),
        "expiry" => edit(&req, cx, |k| k.draft.expiry = a),
        "cap" => {
            if let Some((st, _)) = v.ui.hp.cap.get(&req).map(|x| (x.0.clone(), ())) { let t = a.clone(); st.update(cx, |s, cx| s.set_value(t, window, cx)); }
            edit(&req, cx, |k| k.draft.cap = a);
        }
        "fallback" => edit(&req, cx, |k| k.draft.fallback = !k.draft.fallback),
        _ => { decide(&e, &req, &chat, &entry, what == "approve", cx); return Some(json!({ "ok": true })); }
    }
    redraw(&chat, &entry, cx);
    Some(json!({ "ok": true }))
}

/// The driver's view of the newest homepool card.
pub fn state(_v: &LogView, store: &crate::store::ChatStore, cx: &App) -> Value {
    let Some(e) = store.conv.entries.iter().rev().find(|e| s(e, "kind") == "homepool") else { return Value::Null };
    let req = s(e, "requestId");
    let status = s(e, "status");
    let browser = e.pointer("/req/kind").and_then(|x| x.as_str()) == Some("browser");
    let k = cx.try_global::<Cards>().and_then(|c| c.0.get(&req)).cloned();
    json!({
        "entry": s(e, "id"), "status": status, "title": hp::title(e.get("req").unwrap_or(&Value::Null)),
        "answered": if status != "pending" && !status.is_empty() { hp::answered(e, now_ms(), &chrono::Local) } else { String::new() },
        "networks": k.as_ref().map(|k| json!(k.draft.networks)).unwrap_or(Value::Null),
        "expiry": k.as_ref().map(|k| k.draft.expiry_words()), "cap": k.as_ref().map(|k| k.draft.cap.clone()),
        "fallback": k.as_ref().map(|k| k.draft.fallback), "scope": k.as_ref().map(|k| k.draft.scope.clone()),
        "why": k.as_ref().and_then(|k| k.draft.why_not(browser)), "busy": k.as_ref().map(|k| k.busy.clone()), "error": k.as_ref().map(|k| k.error.clone()),
    })
}
