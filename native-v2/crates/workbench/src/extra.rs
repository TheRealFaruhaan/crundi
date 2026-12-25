//! What a pane kind adds to its panes' heads beyond `HeadInfo` (F80, F83):
//! its icon (the drag handle), its word (`kind`), its buttons before "…"
//! (the Mind map's "?", a panel's Refresh), its rows in "…" (`more`), its
//! text size (`size`, the "Aa" menu's values), and per pane the tags (a
//! chat's plan pill; whose chat it is and a factory's Director, said in the
//! kind's word) and the "Secrets for this chat" count. Registered once per key prefix with `register_head`, beside
//! `register_kind` (which is unchanged, so every kind keeps compiling):
//!
//! ```ignore
//! crundi_workbench::register_head(cx, "panel:mindmap", KindHead::new()
//!     .icon(IconName::Network)
//!     .button(HeadButton::text("help", "?", "Mindmap shortcuts"))
//!     .button(HeadButton::icon("refresh", IconName::RefreshCw, "Refresh"))
//!     .on_action(|id, action, window, cx| …));
//! crundi_workbench::register_head(cx, "live:", KindHead::new()
//!     .extra(|key, cx| { let mut e = HeadExtra::chat_from(listed, plan_status); e.secrets = Some(n); e })
//!     .on_action(|id, action, window, cx| match action { "chat-plan" => …, "chat-secrets" => …, _ => {} }));
//! ```
//!
//! The head reads `extra` when it draws and when the kind's `watch` calls
//! `PaneHead::refresh`: it redraws only when the info or the extra changed.
//! A chat kind with no `extra` registered gets `HeadExtra::chat_from` of its
//! entry in the server's list (Projects.terminals): its plan pill (from the
//! list's planStatus / permissionMode), collaborator, factory and "chat" tags.

use crundi_theme::{Ico, IconName};
use crundi_widgets::HeadTagLook;
use gpui::*;
use serde_json::Value;
use std::rc::Rc;

/// A tag in a head's tools (before the lock and A- ↺ A+).
#[derive(Clone, PartialEq, Debug)]
pub struct HeadTag {
    pub text: SharedString,
    pub look: HeadTagLook,
    pub tip: SharedString,
    /// Clicking it runs this through the kind's `on_action` (the plan pill's
    /// "chat-plan" when there is a plan to read); None: not clickable.
    pub action: Option<&'static str>,
}

impl HeadTag {
    /// The plan pill (the web's planTagFor): a plan proposed, executing or
    /// sent back ("plan", clickable: "chat-plan"), or plan mode with nothing
    /// to read yet ("planning"); None otherwise.
    pub fn plan(plan_status: &str, permission_mode: &str) -> Option<Self> {
        let (look, label, read, tip) = match plan_status {
            "proposed" => (HeadTagLook::Proposed, "plan", true, "Plan awaiting your approval \u{2014} click to read it"),
            "executing" => (HeadTagLook::Executing, "plan", true, "Approved plan \u{2014} click to read it"),
            "rejected" => (HeadTagLook::Rejected, "plan", true, "Plan sent back for revision \u{2014} click to read it"),
            _ if permission_mode == "plan" => (HeadTagLook::Planning, "planning", false, "Plan mode \u{2014} Claude is working one out"),
            _ => return None,
        };
        Some(HeadTag { text: label.into(), look, tip: tip.into(), action: read.then_some("chat-plan") })
    }

    /// A collaborator's chat on the owner's screen: whose it is.
    pub fn collaborator(name: &str) -> Self {
        let who = if name.is_empty() { "Collaborator" } else { name };
        HeadTag { text: who.to_string().into(), look: HeadTagLook::Collab,
            tip: format!("{who}\u{2019}s chat (outside collaborator). You can type here; it runs in their sandbox and counts toward their tokens.").into(), action: None }
    }

    /// A factory run's Manager.
    pub fn factory() -> Self {
        HeadTag { text: "Factory".into(), look: HeadTagLook::Factory,
            tip: "The Manager of a factory run. It stays open while the run is going: stop the factory to close it.".into(), action: None }
    }
}

/// An extra head button (before pin): an icon or a short text, its tooltip,
/// and the action it runs through the kind's `on_action`.
#[derive(Clone, PartialEq, Debug)]
pub struct HeadButton {
    pub action: &'static str,
    pub icon: Option<IconName>,
    /// One of Crundi's own icons, where the kit's set has none (a zoom).
    pub ico: Option<Ico>,
    pub text: SharedString,
    pub tip: SharedString,
}

impl HeadButton {
    pub fn icon(action: &'static str, icon: IconName, tip: impl Into<SharedString>) -> Self { HeadButton { action, icon: Some(icon), ico: None, text: "".into(), tip: tip.into() } }
    pub fn ico(action: &'static str, ico: Ico, tip: impl Into<SharedString>) -> Self { HeadButton { action, icon: None, ico: Some(ico), text: "".into(), tip: tip.into() } }
    pub fn text(action: &'static str, text: impl Into<SharedString>, tip: impl Into<SharedString>) -> Self { HeadButton { action, icon: None, ico: None, text: text.into(), tip: tip.into() } }
}

/// A count among a head's tools (a chat's Agents and Background commands):
/// hidden at 0; the live dot after the count while one of them runs; its
/// press runs `action` with the button's bounds in `head_anchor`.
#[derive(Clone, PartialEq, Debug)]
pub struct HeadCount {
    pub action: &'static str,
    pub icon: IconName,
    pub n: usize,
    pub running: usize,
    /// Its tooltip and name ("4 agents, 2 running").
    pub tip: SharedString,
    /// Its popover is open (drawn as an open button).
    pub open: bool,
}

/// The PC a chat runs on, after the kind's word: its name, whether it is
/// away, whether changes are being brought back, its tooltip.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct HeadPc { pub name: SharedString, pub away: bool, pub busy: bool, pub tip: SharedString }

/// What one pane's head shows beyond its info (read by the head).
#[derive(Clone, Default, PartialEq, Debug)]
pub struct HeadExtra {
    /// The pane's own icon (its name in the chat icon set), in the kind's place.
    pub icon: Option<String>,
    /// What it waits on: (on you, the server's words). The state says
    /// "Needs input" (on you) or "Waiting", the words as its tooltip.
    pub waiting: Option<(bool, String)>,
    /// Counts among its tools, in this order, after the plan pill.
    pub counts: Vec<HeadCount>,
    /// The PC it runs on (its chip opens Bring changes back: "chat-pc").
    pub pc: Option<HeadPc>,
    /// In this order, before the lock (the web: plan, collaborator, factory, chat).
    pub tags: Vec<HeadTag>,
    /// Some(n): the "Secrets for this chat" lock, n secrets granted (its
    /// click runs "chat-secrets"). None: no lock (no capability, a
    /// collaborator's chat, not a chat).
    pub secrets: Option<usize>,
    /// Buttons for this pane only, after the kind's own.
    pub buttons: Vec<HeadButton>,
    /// Under this width the buttons, Pin and Full screen go into "…": the
    /// pane's own parts (`KindHead::parts`) need the room.
    pub fold: Option<f32>,
    /// Parked (the web's headHtmlParked): the kind's word (why it closed,
    /// or the pressed button's echo while it comes back, "Resuming…") and
    /// the hollow dot's tooltip (why and when); Close is "Close this pane
    /// for good".
    pub parked: Option<(String, String)>,
}

impl HeadExtra {
    /// A chat's tags from its entry in the server's list (the web's
    /// headHtmlLive / updateCellHead): the plan pill, then whose chat it is
    /// and a factory's Director, which the header says in the kind's word
    /// ("Chat, Aisha", "Director"; DS › Panel header). `plan_status`: the chat's own when it knows a newer
    /// one (the web's applyChatMeta), else "" (the list's is used).
    pub fn chat_from(listed: Option<&Value>, plan_status: &str) -> Self {
        let s = |k: &str| listed.and_then(|t| t.get(k)).and_then(|v| v.as_str()).unwrap_or("").to_string();
        let mut tags = vec![];
        let ps = if plan_status.is_empty() { s("planStatus") } else { plan_status.to_string() };
        if let Some(p) = HeadTag::plan(&ps, &s("permissionMode")) { tags.push(p); }
        if let Some(c) = listed.and_then(|t| t.get("collaborator")).filter(|c| !c.is_null()) {
            tags.push(HeadTag::collaborator(c.get("name").and_then(|n| n.as_str()).unwrap_or("")));
        }
        if listed.is_some_and(crundi_core::head::factory_manager) { tags.push(HeadTag::factory()); }
        HeadExtra { tags, pc: listed.and_then(pc_of), ..Default::default() }
    }
}

/// The PC a chat or a terminal runs on (the list's `pc` while it has a
/// `where`): "<name> · PC offline" while away, busy while a pull runs; the
/// web's tooltip.
pub fn pc_of(t: &Value) -> Option<HeadPc> {
    let pc = t.get("pc").filter(|p| p.is_object())?;
    if t.get("where").is_none_or(|w| w.is_null() || w.as_str() == Some("")) { return None; }
    let s = |k: &str| pc.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let b = |k: &str| pc.get(k).and_then(|v| v.as_bool()).unwrap_or(false);
    let name = s("name");
    let (online, pulling) = (b("online"), b("pulling"));
    let shown = if name.is_empty() { "PC".to_string() } else { name.clone() };
    let mut tip = format!("Runs on {}{}", if name.is_empty() { "a PC" } else { &name }, if online { "" } else { " (offline: what you send waits for it)" });
    tip.push_str(if pulling { ". Bringing changes back now. Click: see how far it is" } else { ". Click: see what would come back, and bring it" });
    if !s("branch").is_empty() { tip.push_str(&format!(" (branch {}{})", s("branch"), if s("worktree").is_empty() { String::new() } else { format!(" in {}", s("worktree")) })); }
    tip.push('.');
    Some(HeadPc { name: if online { shown } else { format!("{shown} \u{b7} PC offline") }.into(), away: !online, busy: pulling, tip: tip.into() })
}

pub type ExtraFn = Rc<dyn Fn(&str, &App) -> HeadExtra>;
/// What else a kind's heads observe (beside its pane's `watch`): each
/// change calls `PaneHead::refresh`, which redraws only on a change.
pub type WatchFn = Rc<dyn Fn(&str, &mut Context<crate::head::PaneHead>) -> Vec<Subscription>>;

/// Where the head's tool or "…" that ran an action was (a popover opens under it).
#[derive(Default)]
struct Anchor(Bounds<Pixels>);
impl Global for Anchor {}
pub(crate) fn set_anchor(cx: &mut App, b: Bounds<Pixels>) { cx.default_global::<Anchor>().0 = b; }
/// The bounds of what ran the last head action (a count, a tag, "…").
pub fn head_anchor(cx: &App) -> Bounds<Pixels> { cx.try_global::<Anchor>().map(|a| a.0).unwrap_or_default() }

/// The bounds a press just left (taken: read once), else None: the action
/// came another way (a key, the wait line, the driver), and its popover goes
/// under the header's end (`head_end`).
pub fn take_head_anchor(cx: &mut App) -> Option<Bounds<Pixels>> {
    let a = cx.try_global::<Anchor>().map(|a| a.0).filter(|b| b.size.width > px(0.));
    if a.is_some() { cx.set_global(Anchor(Bounds::default())); }
    a
}

/// A 1 px box at the bottom right of panel `key`'s header as last drawn (the
/// web's popover under the header's end when its button is folded).
pub fn head_end(cx: &App, key: &str) -> Bounds<Pixels> {
    crate::head::secrets_spot(cx, key).map(|(h, _)| Bounds::new(point(h.right() - px(1.) - crundi_theme::T::S_2, h.top()), size(px(1.), h.size.height))).unwrap_or_default()
}
/// What the header calls (with its key) when a tag, a button or the lock
/// is pressed: the kind's `PanelAction`, bound to the panel's id.
pub type HeadAction = Rc<dyn Fn(&str, &str, &mut Window, &mut App)>;
/// A kind's actions, told the panel's id (project and key) and the action.
pub type PanelAction = Rc<dyn Fn(&crate::PanelId, &str, &mut Window, &mut App)>;
/// A kind's own rows of its panels' "…" (after Rename); a pick runs the
/// row's id through `on_action`.
pub type MoreFn = Rc<dyn Fn(&str, &App) -> Vec<crundi_widgets::MenuRow>>;
/// A pane's own parts of its header, for a panel this wide: one in the
/// title's place (None: it stands), one before the tools. They are views
/// that draw themselves again.
pub type PartsFn = Rc<dyn Fn(f32, &mut App) -> (Option<AnyElement>, Option<AnyElement>)>;
pub type SizeFn = Rc<dyn Fn(&str, &App) -> Option<TextSize>>;

/// A panel's text size, for the "Aa" menu's values (px): now, the size
/// Reset gives, the least and the most.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct TextSize { pub now: i32, pub base: i32, pub lo: i32, pub hi: i32 }

/// A kind's head: its icon, its buttons, each pane's extra, and what a
/// tag's, a button's or the lock's click does (`on_action(key, action)`).
#[derive(Clone, Default)]
pub struct KindHead {
    pub icon: Option<IconName>,
    pub buttons: Vec<HeadButton>,
    pub extra: Option<ExtraFn>,
    /// What the header calls (set by `head_of`, from `on_panel`).
    pub on_action: Option<HeadAction>,
    /// The kind's actions (`KindHead::on_action`), told the panel's id.
    pub on_panel: Option<PanelAction>,
    /// The kind's word in the header ("Terminal", "Widget"; else by key).
    pub kind: Option<SharedString>,
    pub more: Option<MoreFn>,
    /// Its rows at the head of "…" (a chat's session row), a line under them.
    pub more_top: Option<MoreFn>,
    pub size: Option<SizeFn>,
    pub parts: Option<PartsFn>,
    pub each: Option<Rc<dyn Fn(EntityId, &mut App) -> KindHead>>,
    pub watch: Option<WatchFn>,
}

impl KindHead {
    pub fn new() -> Self { Self::default() }
    pub fn icon(mut self, i: IconName) -> Self { self.icon = Some(i); self }
    pub fn button(mut self, b: HeadButton) -> Self { self.buttons.push(b); self }
    pub fn extra(mut self, f: impl Fn(&str, &App) -> HeadExtra + 'static) -> Self { self.extra = Some(Rc::new(f)); self }
    /// What a tag's, a button's or the lock's press does, told the panel's id (project and key) and the action.
    pub fn on_action(mut self, f: impl Fn(&crate::PanelId, &str, &mut Window, &mut App) + 'static) -> Self { self.on_panel = Some(Rc::new(f)); self }
    /// The kind's word after the title (it folds under 520).
    pub fn kind(mut self, k: impl Into<SharedString>) -> Self { self.kind = Some(k.into()); self }
    /// The kind's rows in its panels' "…", after Rename.
    pub fn more(mut self, f: impl Fn(&str, &App) -> Vec<crundi_widgets::MenuRow> + 'static) -> Self { self.more = Some(Rc::new(f)); self }
    /// What the pane draws in its header itself (`PartsFn`).
    pub fn parts(mut self, f: impl Fn(f32, &mut App) -> (Option<AnyElement>, Option<AnyElement>) + 'static) -> Self { self.parts = Some(Rc::new(f)); self }
    /// Each pane has a head of its own, made with its header (its id, which
    /// the pane's `watch` had just before): two projects' panels have one key.
    pub fn each(mut self, f: impl Fn(EntityId, &mut App) -> KindHead + 'static) -> Self { self.each = Some(Rc::new(f)); self }
    /// Its rows at the head of "…", over a line.
    pub fn more_top(mut self, f: impl Fn(&str, &App) -> Vec<crundi_widgets::MenuRow> + 'static) -> Self { self.more_top = Some(Rc::new(f)); self }
    /// What else its heads observe.
    pub fn watch(mut self, f: impl Fn(&str, &mut Context<crate::head::PaneHead>) -> Vec<Subscription> + 'static) -> Self { self.watch = Some(Rc::new(f)); self }
    /// The panel's text size, for the values in its "Aa" menu.
    pub fn size(mut self, f: impl Fn(&str, &App) -> Option<TextSize> + 'static) -> Self { self.size = Some(Rc::new(f)); self }
}

#[derive(Default)]
struct Heads(Vec<(&'static str, KindHead)>);
impl Global for Heads {}

/// Register a kind's head (at start, beside `register_kind`; a second for
/// the same prefix replaces the first).
pub fn register_head(cx: &mut App, prefix: &'static str, h: KindHead) {
    let heads = cx.default_global::<Heads>();
    heads.0.retain(|(p, _)| *p != prefix);
    heads.0.push((prefix, h));
}

/// The head registered for a key (the longest matching prefix), its
/// actions bound to the panel being made (`making`), else to the key in the
/// open project. A kind's own head per pane (`each`) is bound too.
pub(crate) fn head_of(cx: &App, key: &str) -> Option<KindHead> {
    let k = cx.try_global::<Heads>().and_then(|h| h.0.iter().filter(|(p, _)| key.starts_with(p)).max_by_key(|(p, _)| p.len()).map(|(_, k)| k.clone()))?;
    let id = cx.try_global::<Making>().and_then(|m| m.0.clone()).filter(|m| m.key == key);
    Some(match k.each.clone() {
        Some(own) => KindHead { each: Some(Rc::new(move |e, cx| bind(own(e, cx), id.clone()))), ..k },
        None => bind(k, id),
    })
}

/// A head whose actions are told `id` (None: the key, in the open project).
fn bind(mut k: KindHead, id: Option<crate::PanelId>) -> KindHead {
    if let Some(f) = k.on_panel.clone() {
        k.on_action = Some(Rc::new(move |key, a, window, cx| {
            let id = id.clone().unwrap_or_else(|| crate::PanelId { project: crundi_shell::project(cx), key: key.to_string() });
            f(&id, a, window, cx)
        }));
    }
    k
}

/// The panel whose head is being made (`make_panel`).
#[derive(Default)]
struct Making(Option<crate::PanelId>);
impl Global for Making {}
pub(crate) fn making<R>(id: &crate::PanelId, cx: &mut App, f: impl FnOnce(&mut App) -> R) -> R {
    let was = cx.default_global::<Making>().0.replace(id.clone());
    let r = f(cx);
    cx.default_global::<Making>().0 = was;
    r
}

#[cfg(test)]
mod tests {
    use super::{HeadExtra, HeadTag, HeadTagLook};
    use serde_json::json;

    /// A kind's actions are told the panel's id: the one being made, also
    /// through a head of its own per pane (`each`); else the open project's.
    #[gpui::test]
    fn a_heads_actions_are_told_its_panels_id(cx: &mut gpui::TestAppContext) {
        use super::{head_of, making, register_head, KindHead};
        use crate::PanelId;
        use std::{cell::RefCell, rc::Rc};
        let said: Rc<RefCell<Vec<String>>> = Rc::default();
        let (s1, s2) = (said.clone(), said.clone());
        let cx = cx.add_empty_window();
        cx.update(|window, cx| {
            register_head(cx, "t:", KindHead::new().on_action(move |id, a, _, _| s1.borrow_mut().push(format!("{} {} {a}", id.project, id.key))));
            register_head(cx, "e:", KindHead::new().each(move |_, _| { let s = s2.clone(); KindHead::new().on_action(move |id, a, _, _| s.borrow_mut().push(format!("{} {} {a}", id.project, id.key))) }));
            let id = |p: &str, k: &str| PanelId { project: p.into(), key: k.into() };
            let k1 = making(&id("one", "t:1"), cx, |cx| head_of(cx, "t:1")).unwrap();
            let k2 = making(&id("two", "t:1"), cx, |cx| head_of(cx, "t:1")).unwrap();
            (k1.on_action.unwrap())("t:1", "go", window, cx);
            (k2.on_action.unwrap())("t:1", "go", window, cx);
            let e = making(&id("two", "e:9"), cx, |cx| head_of(cx, "e:9")).unwrap();
            let own = (e.each.unwrap())(gpui::EntityId::from(1u64), cx);
            (own.on_action.unwrap())("e:9", "refresh", window, cx);
            // Not being made (no project open here): the key, in the open project.
            (head_of(cx, "t:2").unwrap().on_action.unwrap())("t:2", "go", window, cx);
        });
        assert_eq!(*said.borrow(), ["one t:1 go", "two t:1 go", "two e:9 refresh", " t:2 go"]);
    }

    #[test]
    fn plan_pill_as_the_web() {
        assert_eq!(HeadTag::plan("proposed", "").unwrap().action, Some("chat-plan"));
        assert_eq!(HeadTag::plan("", "plan").unwrap().text.as_ref(), "planning");
        assert!(HeadTag::plan("", "plan").unwrap().action.is_none());
        assert!(HeadTag::plan("", "default").is_none());
    }

    #[test]
    fn chat_tags_in_order() {
        let t = json!({ "planStatus": "executing", "collaborator": { "name": "Ana" }, "factory": { "role": "manager" } });
        let e = HeadExtra::chat_from(Some(&t), "");
        let looks: Vec<_> = e.tags.iter().map(|t| t.look).collect();
        assert_eq!(looks, vec![HeadTagLook::Executing, HeadTagLook::Collab, HeadTagLook::Factory]);
        assert!(HeadExtra::chat_from(None, "").tags.is_empty());
    }

    #[test]
    fn the_pc_chip_as_the_web() {
        let t = json!({ "where": "pc", "pc": { "name": "Studio PC", "online": false, "branch": "pc/studio" } });
        let p = super::pc_of(&t).unwrap();
        assert_eq!(p.name.as_ref(), "Studio PC \u{b7} PC offline");
        assert!(p.away && !p.busy);
        assert_eq!(p.tip.as_ref(), "Runs on Studio PC (offline: what you send waits for it). Click: see what would come back, and bring it (branch pc/studio).");
        let t = json!({ "where": "pc", "pc": { "name": "Studio PC", "online": true, "pulling": true } });
        let p = super::pc_of(&t).unwrap();
        assert_eq!((p.name.as_ref(), p.busy), ("Studio PC", true));
        assert!(super::pc_of(&json!({ "pc": { "name": "x" } })).is_none(), "no where: on the server");
    }
}

// ─── What a chat's and a terminal's heads share (redesign-8-2.md 8.1) ───

/// The icon picker for chat or terminal `id` (the chat crate's popover,
/// registered at start: the workspace's terminal head opens it too).
type IconOpen = Rc<dyn Fn(&str, bool, &mut Window, &mut App)>;
#[derive(Default)]
struct IconHook(Option<IconOpen>);
impl Global for IconHook {}

/// The chat crate: how the picker opens (`terminal`: a terminal's icon).
pub fn on_icon_picker(cx: &mut App, f: impl Fn(&str, bool, &mut Window, &mut App) + 'static) { cx.default_global::<IconHook>().0 = Some(Rc::new(f)); }

/// Open the icon picker for `id` (nothing when no chat crate registered one).
pub fn open_icon_picker(id: &str, terminal: bool, window: &mut Window, cx: &mut App) {
    if let Some(f) = cx.try_global::<IconHook>().and_then(|h| h.0.clone()) { f(id, terminal, window, cx); }
}

/// "Let Claude name it" is offered (the web's tbyOffered): the person named
/// it (or nobody knows), not a shell, not parked, not a collaborator's.
pub fn name_offered(t: &Value, collab: bool) -> bool {
    let s = |k: &str| t.get(k).and_then(|v| v.as_str()).unwrap_or("");
    (s("titleBy") == "person" || s("titleBy") == "unknown") && !t.get("shellOnly").and_then(|v| v.as_bool()).unwrap_or(false) && s("kind") != "parked"
        && !collab && t.get("collaborator").is_none_or(|c| c.is_null())
}

/// Let Claude name it (the web's letClaudeNameIt, `POST <base>/auto-title`,
/// base `/api/ui-sessions/<id>` or `/api/terminals/<id>`): its three toasts.
pub fn name_it(base: String, cx: &mut App) {
    let path = format!("{base}/auto-title");
    let s = |v: &Value, k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    crundi_shell::call(cx, move |api| api.post(&path, &serde_json::json!({})), move |r, cx| match r {
        Ok(d) if d.get("ok").and_then(|o| o.as_bool()) == Some(true) => {
            let words = if s(&d, "when") == "now" { format!("Claude named it: {}", if s(&d, "long").is_empty() { s(&d, "title") } else { s(&d, "long") }) } else { "Claude will name it when its next turn ends".to_string() };
            crundi_shell::toast(cx, words, crundi_widgets::Toast::Success);
        }
        Ok(d) => crundi_shell::toast(cx, d.get("error").and_then(|e| e.as_str()).unwrap_or("Could not give the title back to Claude").to_string(), crundi_widgets::Toast::Error),
        Err(e) => crundi_shell::toast(cx, format!("Could not give the title back to Claude: {e}"), crundi_widgets::Toast::Error),
    });
}
