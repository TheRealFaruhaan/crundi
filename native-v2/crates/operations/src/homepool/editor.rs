//! Access as a page: give it, change it, or approve a request with changes.
//! What a key was made for is fixed; what was not touched is not sent.

use super::{once, rules::{self, Typed, TypedErrs}, sheet, sizes, store::{self, View}};
use crate::services::kit::{self, n, s, strs, t};
use crundi_core::hp_words as hp;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};

/// What it was opened for.
#[derive(Clone, Debug, PartialEq)]
pub enum For { New, Key(String), Request(String) }

const KINDS: [(&str, &str); 3] = [("software", "Software"), ("project", "Project"), ("chat", "Chat")];
const QUICK: [(i64, &str); 4] = [(1, "1 day"), (7, "7 days"), (30, "30 days"), (0, "Never")];
const DAY: i64 = 86_400_000;

/// The boxes of words, in the page's order.
#[derive(Clone, Copy, PartialEq, Eq)]
enum In { Name, Chat, Cap, Slots, From }

pub struct Editor {
    of: For,
    title: String,
    /// The key or the request as it was opened.
    base: Value,
    kind: String,
    project: String,
    projects: Vec<sheet::Choice>,
    nets: Vec<(String, String, bool)>,
    fb: bool,
    block: bool,
    expires: String,
    /// The quick end that stands ("Never" when none was set).
    quick: Option<usize>,
    boxes: [Entity<w::InputState>; 5],
    kind_at: FocusHandle,
    project_at: FocusHandle,
    was: Typed,
    first: String,
    errs: TypedErrs,
    no_net: bool,
    alert: String,
    busy: bool,
    scroll: ScrollHandle,
    _subs: Vec<Subscription>,
}

pub fn open(of: For, window: &mut Window, cx: &mut App) {
    let Some(base) = store::read(cx, |s| match &of {
        For::New => Some(json!({ "kind": "software", "networks": ["server"], "slots": 8 })),
        For::Key(id) => s.one("keys", id).cloned(),
        For::Request(id) => s.one("requests", id).map(|r| {
            let mut b = json!({ "slots": 8 });
            for k in ["kind", "name", "project", "chatId", "chatTitle", "networks"] { if let Some(v) = r.get(k).filter(|v| !v.is_null()) { b[k] = v.clone(); } }
            if b["networks"].is_null() { b["networks"] = json!(["server"]); }
            b
        }),
    }) else { return };
    let (nets, projects) = store::read(cx, |s| (kit::arr(s.d(), "networks").into_iter().map(|x| (kit::s(x, "id"), kit::s(x, "name"))).collect(), s.projects.clone()));
    let e = cx.new(|cx| Editor::new(of, base, nets, projects, window, cx));
    if e.read(cx).shows_name() { let i = e.read(cx).at(In::Name).clone(); window.defer(cx, move |window, cx| i.update(cx, |i, cx| i.focus(window, cx))); }
    store::upd(cx, |s| {
        s.from_key = if let View::Key(id) = &s.view { Some(id.clone()) } else { None };
        (s.view, s.edit) = (View::Edit, Some(e));
    });
}

/// The way back to what it was opened from, asked about first when something would be lost.
pub fn leave(window: &mut Window, cx: &mut App) {
    let Some(e) = store::read(cx, |s| s.edit.clone()) else { return };
    let dirty = e.read(cx).dirty(cx);
    w::leave_if(dirty, window, cx, w::act(|_, cx| close(cx)));
}
fn close(cx: &mut App) {
    store::upd(cx, |s| { s.edit = None; s.view = s.from_key.take().map_or(View::List, View::Key); });
}

impl Editor {
    fn new(of: For, base: Value, nets: Vec<(String, String)>, projects: Vec<(String, String)>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let want = strs(&base, "networks");
        let from = strs(&base, "allowFrom");
        let slots = if base["slots"].is_null() { "8".into() } else { n(&base, "slots").to_string() };
        let expires = base["expiresAt"].as_f64().map(rules::show_local).unwrap_or_default();
        let first = [s(&base, "name"), s(&base, "chatId"), n(&base, "dailyCapMb").to_string(), slots, if from.is_empty() { "homepool".into() } else { from.join(", ") }];
        let hints = ["e.g. insta-scraper", "the chat\u{2019}s id", "", "", "homepool, loopback, 172.21.0.0/16"];
        let boxes: [Entity<w::InputState>; 5] = std::array::from_fn(|i| cx.new(|cx| w::InputState::new(window, cx).placeholder(hints[i]).default_value(first[i].clone())));
        let subs = boxes.iter().enumerate().map(|(i, b)| cx.subscribe_in(b, window, move |e: &mut Self, _, ev: &w::InputEvent, window, cx| match ev {
            w::InputEvent::Change => { match i { 0 => e.errs.name.clear(), 2 => e.errs.cap.clear(), 3 => e.errs.slots.clear(), _ => {} } cx.notify() }
            w::InputEvent::PressEnter { .. } => e.answer(window, cx),
            _ => {}
        })).collect();
        let (kind, project) = (s(&base, "kind"), s(&base, "project"));
        let mut list: Vec<sheet::Choice> = std::iter::once((String::new(), "\u{2014}".to_string())).chain(projects.into_iter().map(|(a, n)| { let n = if n.is_empty() { a.clone() } else { n }; (a, n) })).collect();
        if !project.is_empty() && !list.iter().any(|p| p.0 == project) { list.push((project.clone(), project.clone())); }
        let stop = || cx.focus_handle().tab_index(0).tab_stop(true);
        let mut e = Editor {
            title: match &of { For::New => "Give access".into(), For::Key(_) => format!("Change {}", rules::name_of(&base)), For::Request(_) => "Approve with changes".into() },
            nets: nets.into_iter().map(|(id, name)| { let on = want.contains(&id); (id, name, on) }).collect(),
            fb: t(&base, "fallbackToServer"), block: t(&base, "portBlock"), quick: expires.is_empty().then_some(3), expires, projects: list, kind, project, boxes,
            kind_at: stop(), project_at: stop(), was: Typed::default(), first: String::new(), errs: TypedErrs::default(), no_net: false, alert: String::new(), busy: false,
            scroll: ScrollHandle::new(), _subs: subs, of, base,
        };
        e.was = e.typed(cx);
        e.first = e.sig(cx);
        e
    }
    fn at(&self, b: In) -> &Entity<w::InputState> { &self.boxes[b as usize] }
    fn val(&self, b: In, cx: &App) -> String { self.at(b).read(cx).value().to_string() }
    fn typed(&self, cx: &App) -> Typed { Typed { expires: self.expires.clone(), cap: self.val(In::Cap, cx), slots: self.val(In::Slots, cx), name: self.val(In::Name, cx) } }
    /// Everything it holds, to tell whether something was changed.
    fn sig(&self, cx: &App) -> String {
        let on: Vec<&str> = self.nets.iter().filter(|n| n.2).map(|n| n.0.as_str()).collect();
        json!([self.kind, self.project, on, self.fb, self.block, self.expires, self.boxes.iter().map(|b| b.read(cx).value().to_string()).collect::<Vec<_>>()]).to_string()
    }
    pub fn dirty(&self, cx: &App) -> bool { !self.busy && self.sig(cx) != self.first }
    /// What it is for was settled when the key was made, or asked for.
    fn locked(&self) -> bool { self.of != For::New }
    fn software(&self) -> bool { self.kind == "software" }
    /// A project's or a chat's key is named by whose it is; any other (the PC browser's too) by hand.
    fn shows_name(&self) -> bool { !matches!(self.kind.as_str(), "project" | "chat") }

    /// The key as the server takes it, or what cannot be read in it. One that
    /// is changed has its kind and whose it is for good, so they are not sent
    /// (nor is what the page does not show): the server keeps what is left
    /// out, a browsing key's lists among it.
    fn key(&self, cx: &App) -> Result<Value, TypedErrs> {
        let edit = matches!(self.of, For::Key(_));
        let named = self.software() && !matches!(self.of, For::Request(_));
        let mut out = rules::read_typed(&self.typed(cx), edit.then_some(&self.was), rules::now_ms() as f64, named)?;
        let mut set = |k: &str, v: Value| { out.insert(k.into(), v); };
        set("networks", json!(self.nets.iter().filter(|n| n.2).map(|n| &n.0).collect::<Vec<_>>()));
        set("fallbackToServer", json!(self.fb));
        let name = self.val(In::Name, cx).trim().to_string();
        if !name.is_empty() { set("name", json!(name)); }
        if !edit {
            set("kind", json!(self.kind));
            set("project", json!(self.project));
            set("chatId", json!(self.val(In::Chat, cx).trim()));
        }
        if self.software() {
            set("portBlock", json!(self.block));
            set("allowFrom", json!(self.val(In::From, cx).split(',').map(str::trim).filter(|s| !s.is_empty()).collect::<Vec<_>>()));
        }
        Ok(Value::Object(out))
    }

    fn answer(&mut self, _: &mut Window, cx: &mut Context<Self>) {
        if self.busy { return; }
        self.no_net = !self.nets.iter().any(|n| n.2);
        let read = self.key(cx);
        self.errs = read.as_ref().err().cloned().unwrap_or_default();
        cx.notify();
        let (Ok(key), false) = (read, self.no_net) else { return };
        (self.busy, self.alert) = (true, String::new());
        let (payload, words) = match &self.of {
            For::New => (json!({ "action": "key-add", "key": key }), "Access given"),
            For::Key(id) => (json!({ "action": "key-update", "id": id, "key": key }), "Saved"),
            For::Request(id) => (json!({ "action": "request-decide", "id": id, "approve": true, "changes": key }), "Approved"),
        };
        let (me, new, name) = (cx.entity(), self.of == For::New, s(&key, "name"));
        cx.defer(move |cx| store::send(payload, cx, move |r, cx| {
            // An answer for a page that was left (and maybe another opened) changes nothing on screen.
            let mine = store::read(cx, |s| s.edit.as_ref() == Some(&me));
            let v = match r {
                Err(e) if mine => return me.update(cx, |x, cx| { (x.busy, x.alert) = (false, e); cx.notify(); }),
                Err(e) => return kit::err(cx, &e),
                Ok(v) => v,
            };
            if mine { close(cx); if new { store::set_tab(rules::Tab::Access, cx); } }
            store::said(&v, words, cx);
            // The secret is shown this once, also when its page was left meanwhile.
            if new { once::secret(&v, &[name, s(&v["key"], "name"), "Access".into()].into_iter().find(|n| !n.is_empty()).unwrap(), cx); }
        }));
    }

    fn set_quick(&mut self, i: usize, cx: &mut Context<Self>) {
        let days = QUICK[i].0;
        self.expires = if days == 0 { String::new() } else { rules::show_local((rules::now_ms() + days * DAY) as f64) };
        self.quick = Some(i);
        self.errs.expires.clear();
        cx.notify();
    }
    fn set_when(&mut self, v: String, cx: &mut Context<Self>) {
        self.quick = v.is_empty().then_some(3);
        self.expires = v;
        self.errs.expires.clear();
        cx.notify();
    }
    fn set_net(&mut self, i: usize, on: bool, cx: &mut Context<Self>) { if let Some(n) = self.nets.get_mut(i) { n.2 = on; } if on { self.no_net = false; } cx.notify(); }

    fn card(&self, window: &Window, cx: &mut Context<Self>) -> w::list_card::ListCard {
        let me = cx.weak_entity();
        let put = |f: fn(&mut Self, String)| { let me = me.clone(); move |v: &str, _: &mut Window, cx: &mut App| { let v = v.to_string(); let _ = me.update(cx, |e, cx| { f(e, v); cx.notify(); }); } };
        let off = self.busy;
        let word = |k: &str| rules::kind_word(k);
        let kinds: Vec<sheet::Choice> = KINDS.iter().map(|k| (k.0.to_string(), k.1.to_string())).collect();
        let mut card = w::list_card().row(if self.locked() { w::set_row("hp-e-kind", "For").value(word(&self.kind)).desc("Fixed once made") } else {
            w::set_row("hp-e-kind", "For").desc("Software: a scraper, script or container, with a login of its own. Project: every chat of a project. Chat: one chat.")
                .field(sheet::select("hp-e-kind-pick", "For", &kinds, &self.kind, off, &self.kind_at, put(|e, v| e.kind = v), window))
        });
        if self.shows_name() { card = card.row(w::set_row("hp-e-name", "Name").stack().error(self.errs.name.clone()).control(w::invalid(w::input(self.at(In::Name)).disabled(off), !self.errs.name.is_empty()))); }
        else {
            let named = self.projects.iter().find(|p| p.0 == self.project).map_or("\u{2014}", |p| &p.1).to_string();
            card = card.row(if self.locked() { w::set_row("hp-e-project", "Project").value(named) } else {
                w::set_row("hp-e-project", "Project").field(sheet::select("hp-e-project-pick", "Project", &self.projects, &self.project, off, &self.project_at, put(|e, v| e.project = v), window))
            });
        }
        if self.kind == "chat" {
            card = card.row(if self.locked() { w::set_row("hp-e-chat", "Chat").value(hp::chat_name(&self.base, true)) } else {
                w::set_row("hp-e-chat", "Chat id").stack().desc("Easier: let the chat ask with homepool_request, then approve it.").control(w::input(self.at(In::Chat)).disabled(off).font_family(T::MONO_DS))
            });
        }
        let checks = div().flex().flex_wrap().gap_x(T::S_4).gap_y(T::S_2).children(self.nets.iter().enumerate().map(|(i, (_, name, on))| w::check(("hp-e-net", i), name.clone(), *on, cx.listener(move |e, on: &bool, _, cx| e.set_net(i, *on, cx)))));
        card = card.row(w::set_row("hp-e-nets", "Networks it may use").stack().error(if self.no_net { "Pick at least one network" } else { "" }).control(checks)
                .desc("With more than one, its slots spread over all of them and each slot stays on one exit, as the standalone homepool does. A login can pin one with user@network."))
            .row(w::set_row("hp-e-fb", "Fall back to the server").desc("When none of its networks is up. Off: with no exit up, connections are refused rather than quietly leaving from the server.")
                .control(w::switch("hp-e-fb-on", self.fb, cx.listener(|e, on: &bool, _, cx| { e.fb = *on; cx.notify(); }))));
        let when = { let me = me.clone(); w::when("hp-e-when", w::WhenKind::DateTime, &self.expires, w::WhenOpts { optional: true, ..Default::default() }, move |v, _, cx| { let _ = me.update(cx, |e, cx| e.set_when(v, cx)); }).full() };
        let quick = w::segmented("hp-e-quick", &QUICK.map(|q| q.1), self.quick.unwrap_or(usize::MAX), cx.listener(|e, i: &usize, _, cx| e.set_quick(*i, cx)));
        card = card.row(w::set_row("hp-e-exp", "Expires").stack().error(self.errs.expires.clone()).desc(if t(&self.base, "expiresAt") { "" } else { "Never: until you revoke it." })
                .control(div().flex().flex_wrap().items_center().gap(T::S_2).w_full().child(div().flex_none().child(quick)).child(div().flex_1().flex_basis(sizes::WHEN_MIN_W).min_w_0().child(when))))
            .row(w::set_row("hp-e-cap", "Data cap per day").desc("0: no cap").error(self.errs.cap.clone())
                .field(w::invalid(w::input(self.at(In::Cap)).disabled(off).suffix(div().text_size(T::TX_META).text_color(T::t3()).child("MB a day")), !self.errs.cap.is_empty())))
            .row(w::set_row("hp-e-slots", "Slots").desc("Identities that should each keep one exit (one per account), from 0 to 32").error(self.errs.slots.clone())
                .field(w::invalid(w::input(self.at(In::Slots)).disabled(off), !self.errs.slots.is_empty())));
        if self.software() {
            card = card.row(w::set_row("hp-e-block", "Port block").desc("For software that cannot send a proxy login (Chromium with SOCKS): ports of its own, with no login.")
                .control(w::switch("hp-e-block-on", self.block, cx.listener(|e, on: &bool, _, cx| { e.block = *on; cx.notify(); }))));
            if self.block { card = card.row(w::set_row("hp-e-from", "Who may use the ports").stack().desc("Docker network names, loopback, or address ranges. Nothing else can.").control(w::input(self.at(In::From)).disabled(off).font_family(T::MONO_DS))); }
        }
        card
    }

    fn ok(&self) -> (&'static str, Option<IconName>) { match self.of { For::New => ("Give access", Some(IconName::Key)), For::Key(_) => ("Save", None), For::Request(_) => ("Approve", Some(IconName::Check)) } }

    // ─── For the driver ───

    pub fn props(&self, cx: &App) -> Value {
        json!({
            "title": self.title, "ok": self.ok().0, "kind": self.kind, "locked": self.locked(), "project": self.project, "nets": self.nets.iter().map(|n| json!([n.1, n.2])).collect::<Vec<_>>(),
            "name": self.val(In::Name, cx), "chat": self.val(In::Chat, cx), "cap": self.val(In::Cap, cx), "slots": self.val(In::Slots, cx), "from": self.val(In::From, cx),
            "fb": self.fb, "block": self.block, "expires": self.expires, "quick": self.quick.map(|q| QUICK[q].1), "busy": self.busy, "alert": self.alert, "dirty": self.dirty(cx),
            "errs": { "name": self.errs.name, "cap": self.errs.cap, "slots": self.errs.slots, "expires": self.errs.expires, "nets": if self.no_net { "Pick at least one network" } else { "" } },
        })
    }
    pub fn drive(&mut self, what: &str, v: &str, window: &mut Window, cx: &mut Context<Self>) {
        let mut put = |b: In, cx: &mut Context<Self>| { let v = v.to_string(); self.at(b).clone().update(cx, |i, cx| i.set_value(v, window, cx)); };
        match what {
            "name" => { put(In::Name, cx); self.errs.name.clear() }
            "chat" => put(In::Chat, cx),
            "cap" => { put(In::Cap, cx); self.errs.cap.clear() }
            "slots" => { put(In::Slots, cx); self.errs.slots.clear() }
            "from" => put(In::From, cx),
            "kind" if !self.locked() => self.kind = v.into(),
            "project" if !self.locked() => self.project = v.into(),
            "nets" => { let want: Vec<&str> = v.split(',').collect(); for n in &mut self.nets { n.2 = want.contains(&n.0.as_str()); } self.no_net = false; }
            "fb" => self.fb = v == "true",
            "block" => self.block = v == "true",
            "expires" => self.set_when(v.into(), cx),
            "quick" => if let Some(i) = QUICK.iter().position(|q| q.1 == v) { self.set_quick(i, cx) },
            "ok" => self.answer(window, cx),
            _ => {}
        }
        cx.notify();
    }
}

impl Render for Editor {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("homepool-editor");
        let from = if matches!(self.of, For::Request(_)) { "Requests" } else { "Access" };
        let bar = w::page_bar().child(div().min_w_0().child(w::crumbs("hp-here", None, vec![w::crumb(from, leave), w::crumb_here(self.title.clone())]))).child(w::bar_space());
        let (ok, icon) = self.ok();
        let ok = if self.busy { w::busy("hp-e-ok", ok, w::Kind::Primary, w::Ctl::Normal) } else { w::primary("hp-e-ok", ok).when_some(icon, |b, i| b.icon(gpui_component::Icon::new(i))).on_click(cx.listener(|e, _, window, cx| e.answer(window, cx))) };
        // (The page is given how it stands: the dirty question is asked where it is left.)
        w::view_page("hp-edit").form().bar(bar).scroll(&self.scroll).alone(!self.shows_name()).back(leave)
            .section(div().flex().flex_col().gap(T::S_3).min_w_0().child(self.card(window, cx)).when(!self.alert.is_empty(), |d| d.child(w::notice("hp-e-said", w::Tone::Bad, self.alert.clone()))))
            .foot(w::button("hp-e-no", "Cancel").on_click(|_, window, cx| leave(window, cx))).foot(ok)
    }
}
