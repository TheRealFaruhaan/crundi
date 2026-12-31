//! A parked pane (docs/build/redesign-8-2.md 10; the web's mountParked,
//! parkedDraw, parkedResume): what is behind it, its card (core::parked),
//! Resume, and the swap to the live pane. In workbench so chats and
//! terminals both use it: the chat's log draws its own card around its
//! transcript (chat/src/log/parked.rs) and resumes through `resume` here;
//! a parked terminal is a pane of its own here ("park:<id>"), the
//! terminal's last screen behind its card.
//!
//! Its place: the web keeps the cell where it was, parked and live again.
//! So a terminal parked takes its live pane's leaf ("term:<id>" becomes
//! "park:<id>"), and Resume gives it back ("term:<the id it came back
//! under>"); a chat keeps "live:<id>" while parked, and only an id that
//! changed moves it to the new one's key. `sync` runs before the terminals'
//! own (the workbench's area is registered first), so the leaf is never
//! closed in between.
//!
//! Nothing here ticks: the card's "when" is worked out when it is drawn.

use crate::{HeadInfo, KindHead, PaneHead, PaneKind, PaneParts};
use crundi_core::parked::{self as pk, Act};
use crundi_shell::Stores;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};
use std::{collections::HashMap, rc::Rc};

pub fn key_of(id: &str) -> String { format!("park:{id}") }

/// What a drop on a parked pane says (the web's DROP_PARKED_SAYS): it runs nothing, the thing stays where it was.
pub const DROP_PARKED: &str = "Resume this pane first, then drop it in";

fn s(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }
fn now_ms() -> i64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0) }

/// The card's model for a parked row, now, in the local time zone.
pub fn model(row: &Value) -> pk::Parked { pk::model(row, now_ms(), &chrono::Local) }

/// A row of the state's terminals that is a parked pane, by id.
pub fn row(cx: &App, id: &str) -> Option<Value> {
    crundi_shell::stores(cx).projects.read(cx).terminals.iter()
        .find(|t| t.get("id").and_then(|i| i.as_str()) == Some(id) && t.get("kind").and_then(|k| k.as_str()) == Some("parked")).cloned()
}

/// A parked row that was a terminal or a shell (a chat's is drawn by its log).
fn is_term(t: &Value) -> bool { s(t, "kind") == "parked" && t.get("paneKind").and_then(|k| k.as_str()).unwrap_or("ui") != "ui" }

/// A parked pane's header words (the web's parkedHeadWord and parkedWhy):
/// the kind's word, why it closed or, while it comes back, the pressed
/// button's echo ("Resuming…"); and the hollow dot's tooltip, why and when.
pub fn head_words(row: &Value, busy: &str) -> (String, String) {
    let why = pk::why(&s(row, "reason")).to_string();
    let word = act_of(busy).map(|a| a.busy().to_string()).unwrap_or_else(|| why.clone());
    let tip = pk::why_title(&model(row));
    (word, if tip.is_empty() { why } else { tip })
}

/// A pressed button's action by its mode ("resume", "compact", "new").
pub fn act_of(mode: &str) -> Option<Act> {
    match mode { "resume" => Some(Act::Resume), "compact" => Some(Act::Compact), "new" => Some(Act::New), _ => None }
}

// ─── Resume ───

/// The words of a refused resume (None: it went through), as the web's
/// parkedResume: the server's own, or why it could not be asked.
pub fn refusal(r: &Result<Value, String>) -> Option<String> {
    match r {
        Ok(v) if v.get("ok").and_then(|o| o.as_bool()) == Some(true) => None,
        Ok(v) => Some(Some(s(v, "error")).filter(|e| !e.is_empty()).unwrap_or_else(|| "Could not resume".into())),
        Err(e) if e == "Not supported by this server" || e == "The server answered 405" => Some("This server does not support it".into()),
        Err(e) if e == crundi_core::reach::CANNOT_REACH => Some("Could not resume: the server cannot be reached. Check the connection and try again".into()),
        Err(e) => Some(e.clone()),
    }
}

/// Resume parked pane `id`: mode "resume", "compact" or "new". `done` hears
/// the id it is live under, or the refusal's words. An id that changed
/// moves the pane to the new one's key in the same place first.
pub fn resume(id: &str, mode: &str, cx: &mut App, done: impl FnOnce(Result<String, String>, &mut App) + 'static) {
    let path = format!("/api/panes/{id}/resume");
    let body = json!({ "mode": mode });
    let (old, chat) = (id.to_string(), row(cx, id).is_none_or(|t| !is_term(&t)));
    // (The driver's scripted answer, for a refusal in the suites.)
    let stub = crundi_core::driver::take_stub("resume");
    crundi_shell::call(cx, move |api| match stub { Some(v) => Ok(v), None => api.post(&path, &body) }, move |r, cx| {
        if let Some(e) = refusal(&r) { return done(Err(e), cx); }
        let new = r.ok().map(|v| s(&v, "id")).filter(|n| !n.is_empty()).unwrap_or_else(|| old.clone());
        if chat {
            if new != old { if let Some(wb) = crate::workbench(cx) { wb.update(cx, |w, cx| w.replace(&format!("live:{old}"), &format!("live:{new}"), cx)); } }
        } else {
            cx.default_global::<Swaps>().0.insert(old.clone(), new.clone());
            if let Some(wb) = crate::workbench(cx) { wb.update(cx, |w, cx| w.replace(&key_of(&old), &format!("term:{new}"), cx)); }
        }
        done(Ok(new), cx);
    });
}

/// The server's state now, taken as the event stream's would be: whatever a
/// resume's answer was (done, refused as "not parked", no answer), the pane
/// follows what the server holds, never a stale card (3eff8fe8). An older
/// server or no answer leaves it to the next state push.
pub fn reconcile(cx: &mut App, then: impl FnOnce(&mut App) + 'static) {
    crundi_shell::call(cx, |api| api.get("/api/state"), move |r, cx| {
        if let Some(v) = r.ok().filter(|v| v.get("terminals").and_then(|t| t.as_array()).is_some()) {
            let stores = crundi_shell::stores(cx);
            stores.projects.update(cx, |p, cx| p.apply_state(&v, cx));
            sync(&stores, cx);
        }
        then(cx);
    });
}

/// The resumed terminals' new ids, by the old (the swap, when the state
/// lists them live).
#[derive(Default)]
struct Swaps(HashMap<String, String>);
impl Global for Swaps {}

// ─── The parked terminal's pane ───

/// What draws a terminal's last screen behind its card (the workspace
/// registers it: the terminal's own emulator, read only). None: the ghost
/// lines stay.
pub type Screen = Rc<dyn Fn(&str, &mut Window, &mut App) -> AnyView>;
struct ScreenMaker(Screen);
impl Global for ScreenMaker {}
pub fn set_screen(cx: &mut App, f: Screen) { cx.set_global(ScreenMaker(f)); }

pub struct ParkedPane {
    pub key: String,
    id: String,
    /// What was there before it was parked (drawn behind at 45%).
    pub behind: Option<AnyView>,
    /// Its row as last drawn (a push with the same row draws nothing).
    row: Value,
    busy: Option<Act>,
    error: Option<String>,
    /// The pane's height (the card's folds).
    h: f32,
    _subs: Vec<Subscription>,
}

impl ParkedPane {
    pub fn new(key: &str, behind: Option<AnyView>) -> Self {
        let id = key.strip_prefix("park:").unwrap_or(key).to_string();
        ParkedPane { key: key.to_string(), id, behind, row: Value::Null, busy: None, error: None, h: 0., _subs: vec![] }
    }

    fn make(key: &str, stores: &Stores, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let mut p = Self::new(key, None);
        p.row = row(cx, &p.id).unwrap_or(Value::Null);
        p._subs.push(cx.observe(&stores.projects, |p: &mut Self, _, cx| {
            let r = row(cx, &p.id).unwrap_or(Value::Null);
            if r.is_null() || r == p.row { return; }
            // Parked again: it starts clean (a resume of its last time is over).
            p.row = r;
            p.busy = None;
            cx.notify();
        }));
        p.load(window, cx);
        p
    }

    /// Its last screen (once): the server's copy, behind the card.
    fn load(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let path = format!("/api/panes/{}/preview", self.id);
        let me = cx.entity().downgrade();
        let h = window.window_handle();
        crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| {
            let Some(screen) = r.ok().filter(|v| v.get("ok").and_then(|o| o.as_bool()) == Some(true)).map(|v| s(&v, "screen")).filter(|x| !x.is_empty()) else { return };
            let Some(f) = cx.try_global::<ScreenMaker>().map(|m| m.0.clone()) else { return };
            let _ = h.update(cx, |_, window, cx| {
                let v = f(&screen, window, cx);
                let _ = me.update(cx, |p, cx| { p.behind = Some(v); cx.notify(); });
            });
        });
    }

    fn go(&mut self, a: Act, cx: &mut Context<Self>) {
        if self.busy.is_some() { return; }
        self.busy = Some(a);
        self.error = None;
        cx.notify();
        let me = cx.entity().downgrade();
        let id = self.id.clone();
        resume(&id, a.key(), cx, move |r, cx| {
            let err = r.err();
            // Refused because it is live already: the state says so, and the pane follows it with no words.
            reconcile(cx, move |cx| {
                let _ = me.update(cx, |p, cx| {
                    p.busy = None;
                    if let Some(e) = err.filter(|e| !(e.contains("not parked") && row(cx, &p.id).is_none())) { p.error = Some(e); }
                    cx.notify();
                });
            });
        });
    }

    fn props(&self) -> Value {
        let m = model(&self.row);
        json!({ "key": self.key, "why": m.why, "when": m.when, "what": m.what, "long": m.long, "primary": m.primary.key(),
            "actions": m.actions.iter().map(|a| a.key()).collect::<Vec<_>>(), "busy": self.busy.map(|a| a.key()).unwrap_or(""),
            "error": self.error.clone().unwrap_or_default(), "fold": w::parked_card::fold(self.h), "screen": self.behind.is_some() })
    }
}

impl Render for ParkedPane {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let m = model(&self.row);
        // Its ground (the panel's bg1, full screen bg0): the fade over what was there ends in it.
        // (Going full screen moves the pane, which draws it again.)
        let full = crate::workbench(cx).is_some_and(|w| w.read(cx).full() == Some(self.key.as_str()));
        let ground = if full { T::bg0() } else { T::bg1() };
        let me = cx.entity().downgrade();
        let measure = canvas(move |b, _, cx| {
            let h = f32::from(b.size.height);
            let me = me.clone();
            cx.defer(move |cx| { let _ = me.update(cx, |p, cx| if (p.h - h).abs() > 0.5 { p.h = h; cx.notify(); }); });
        }, |_, _, _, _| {}).absolute().size_full();
        let (a, d) = (cx.entity().downgrade(), cx.entity().downgrade());
        let card = w::parked_card(("pk-card", 0usize), &m).height(self.h).busy(self.busy).error(self.error.clone())
            .on_act(move |act, _, cx| { let _ = a.update(cx, |p, cx| p.go(act, cx)); })
            .on_dismiss(move |_, cx| { let _ = d.update(cx, |p, cx| { p.error = None; cx.notify(); }); });
        let body = div().id("pk-pane").relative().size_full().min_h_0().flex().flex_col().bg(ground)
            .on_drop(|_: &ExternalPaths, window, cx| { w::toast(window, cx, DROP_PARKED, w::Toast::Info); cx.stop_propagation(); })
            .child(measure)
            .child(w::parked_behind("pk-behind", self.behind.clone().map(|v| v.into_any_element()), ground))
            .child(div().flex_none().w_full().px(T::S_2).pb(T::S_2).child(card));
        w::ref_target(body, |_, window, cx| w::toast(window, cx, DROP_PARKED, w::Toast::Info))
    }
}

#[derive(Default)]
struct Panes(HashMap<String, Entity<ParkedPane>>);
impl Global for Panes {}

fn pane(key: &str, stores: &Stores, window: &mut Window, cx: &mut App) -> Entity<ParkedPane> {
    if let Some(p) = cx.default_global::<Panes>().0.get(key) { return p.clone(); }
    let k = key.to_string();
    let p = cx.new(|cx| ParkedPane::make(&k, stores, window, cx));
    cx.default_global::<Panes>().0.insert(key.to_string(), p.clone());
    p
}

/// The open project's parked terminals: a pane each, in its live pane's
/// place; one resumed takes its live pane's key again; the others go.
pub fn sync(stores: &Stores, cx: &mut App) {
    let (parked, live) = {
        let p = stores.projects.read(cx);
        if p.open.is_empty() { return; }
        // Its own: a worktree's in the worktree, never in its project (a terminal shows in its folder alone).
        let here = |t: &&Value| crundi_core::worktrees::listed_in(t, &p.open, p.open_parent(), false);
        let parked: Vec<String> = p.terminals.iter().filter(here).filter(|t| is_term(t)).map(|t| s(t, "id")).collect();
        let live: Vec<String> = p.terminals.iter().filter(here).filter(|t| s(t, "kind") == "terminal").map(|t| s(t, "id")).collect();
        (parked, live)
    };
    let Some(wb) = crate::workbench(cx) else { return };
    let mut swaps = std::mem::take(&mut cx.default_global::<Swaps>().0);
    wb.update(cx, |w, cx| {
        for k in w.keys() {
            if let Some(id) = k.strip_prefix("term:").filter(|id| parked.iter().any(|p| p == id)) { w.replace(&k, &key_of(id), cx); continue; }
            let Some(id) = k.strip_prefix("park:") else { continue };
            if parked.iter().any(|p| p == id) { continue; }
            let new = swaps.remove(id).or_else(|| live.iter().any(|l| l == id).then(|| id.to_string()));
            if let Some(n) = new { w.replace(&k, &format!("term:{n}"), cx); }
        }
        let keep = parked.clone();
        w.retain(move |k| k.strip_prefix("park:").is_none_or(|id| keep.iter().any(|p| p == id)), cx);
        for id in &parked { w.place(&key_of(id), cx); }
    });
    // A swap the state does not show yet waits for the next push (for a while).
    swaps.retain(|old, _| !parked.iter().any(|p| p == old));
    cx.default_global::<Swaps>().0.extend(swaps);
    let keys = wb.update(cx, |w, _| w.keys());
    cx.default_global::<Panes>().0.retain(|k, _| keys.contains(k));
}

/// The parked terminals' kind and head, and their sync (the workbench's init,
/// after its own area: before the terminals' and the chats').
pub fn init(cx: &mut App) {
    crate::register_kind(cx, PaneKind {
        prefix: "park:",
        chat: false,
        make: Rc::new(|pid, stores, window, cx| { let key = pid.key.as_str();
            let v = pane(key, stores, window, cx);
            let (v2, v3, projects) = (v.clone(), v.clone(), stores.projects.clone());
            PaneParts {
                body: Rc::new(move |_| v.clone().cached(StyleRefinement::default().size_full()).into_any_element()),
                info: Rc::new(move |cx| {
                    let r = &v2.read(cx).row;
                    let title = Some(s(r, "title")).filter(|t| !t.is_empty()).unwrap_or_else(|| "Terminal".into());
                    HeadInfo { title, long: s(r, "longTitle"), state: "parked".into() }
                }),
                // (The pane too: its pressed button's echo is the header's kind.)
                watch: Box::new(move |cx| vec![cx.observe(&projects, |h: &mut PaneHead, _, cx| h.refresh(cx)), cx.observe(&v3, |h: &mut PaneHead, _, cx| h.refresh(cx))]),
            }
        }),
        // × on a parked pane closes it for good (the web's closeTerminal: /discard).
        close: Some(Rc::new(|key, cx, done| {
            let path = format!("/api/panes/{}/discard", key.strip_prefix("park:").unwrap_or(key));
            crundi_shell::call(cx, move |api| api.post(&path, &json!({})), move |r, cx| match r {
                Ok(v) if v.get("ok").and_then(|o| o.as_bool()) == Some(false) => { ::log::warn!("discard refused: {}", s(&v, "error")); done(false, cx) }
                Ok(_) => done(true, cx),
                Err(e) => { ::log::warn!("discard failed: {e}"); done(false, cx) }
            });
        })),
        zoom: None,
    });
    // Its header as a parked chat's: its own icon, why (or "Resuming…") as
    // the kind, the hollow dot, "Close this pane for good".
    crate::register_head(cx, "park:", KindHead::new().icon(IconName::Terminal).kind("Terminal").extra(|key, cx| {
        let id = key.strip_prefix("park:").unwrap_or(key);
        let mut e = crate::HeadExtra::default();
        if let Some(r) = row(cx, id) {
            let busy = cx.try_global::<Panes>().and_then(|p| p.0.get(key)).map(|p| p.read(cx).busy.map(|a| a.key()).unwrap_or("")).unwrap_or("");
            e.parked = Some(head_words(&r, busy));
            e.icon = crundi_core::chat::listed_icon(&r).map(|i| i.0);
        }
        e
    }));
    crundi_shell::register(cx, crundi_shell::Area::new("parked")
        .on_batch(|stores, batch, cx| if batch.iter().any(|e| matches!(e, crundi_core::live::Event::State(_))) { sync(stores, cx) })
        .on_project(|stores, _, cx| sync(stores, cx))
        .on_signed_out(|_, cx| { cx.default_global::<Panes>().0.clear(); cx.default_global::<Swaps>().0.clear(); })
        .test_ui(|_, name, args, _, cx| {
            let a = |i: usize| args.get(i).cloned().unwrap_or_default();
            match name {
                // The parked terminal's card: `park-term <id> <resume|compact|new>`.
                "park-term" => {
                    let Some(p) = cx.default_global::<Panes>().0.get(&key_of(&a(0))).cloned() else { return Some(json!({ "ok": false, "error": "no parked pane" })) };
                    let Some(act) = act_of(&a(1)) else { return Some(json!({ "ok": false, "error": "no such action" })) };
                    p.update(cx, |p, cx| p.go(act, cx));
                    Some(json!({ "ok": true }))
                }
                _ => None,
            }
        })
        .state(|_, _, cx| {
            let panes: Vec<Value> = cx.try_global::<Panes>().map(|p| p.0.values().map(|v| v.read(cx).props()).collect()).unwrap_or_default();
            json!({ "parkedPanes": panes })
        }));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[::core::prelude::v1::test]
    fn refusals_in_the_webs_words() {
        assert_eq!(refusal(&Ok(json!({ "ok": true, "id": "a" }))), None);
        assert_eq!(refusal(&Ok(json!({ "ok": false, "error": "Project \"x\" no longer exists" }))).as_deref(), Some("Project \"x\" no longer exists"));
        assert_eq!(refusal(&Ok(json!({ "ok": false }))).as_deref(), Some("Could not resume"));
        assert_eq!(refusal(&Err("Not supported by this server".into())).as_deref(), Some("This server does not support it"));
        assert_eq!(refusal(&Err("The server answered 405".into())).as_deref(), Some("This server does not support it"));
        assert_eq!(refusal(&Err(crundi_core::reach::CANNOT_REACH.into())).as_deref(), Some("Could not resume: the server cannot be reached. Check the connection and try again"));
    }

    #[::core::prelude::v1::test]
    fn only_terminals_and_shells_are_its_panes() {
        assert!(is_term(&json!({ "kind": "parked", "paneKind": "terminal" })));
        assert!(!is_term(&json!({ "kind": "parked", "paneKind": "ui" })));
        assert!(!is_term(&json!({ "kind": "parked" })), "no paneKind: a chat, as chat/src/lib.rs reads it");
        assert!(!is_term(&json!({ "kind": "terminal" })));
        assert_eq!([act_of("resume"), act_of("compact"), act_of("new"), act_of("x")], [Some(Act::Resume), Some(Act::Compact), Some(Act::New), None]);
    }
}
