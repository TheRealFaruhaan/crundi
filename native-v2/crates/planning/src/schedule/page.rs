//! A schedule's page over the list ("Schedule / Morning review"): its text
//! boxes, what is picked on it, its board, its save. What is typed goes into
//! the draft as it is typed; `fields` draws it, `called` a called one's part.

use super::{called, draft::{ss, Board, Draft, Field, Lists}, net, rules, store::{self, titled, Loaded, Sched}};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{cell::Cell, collections::HashMap, rc::Rc};

/// Its text boxes. The address and the secret are only read.
pub struct Texts {
    pub name: Entity<w::InputState>,
    pub session: Entity<w::InputState>,
    pub cwd: Entity<w::InputState>,
    pub command: Entity<w::InputState>,
    pub sig: Entity<w::InputState>,
    pub ts: Entity<w::InputState>,
    pub idem: Entity<w::InputState>,
    pub address: Entity<w::InputState>,
    pub secret: Entity<w::InputState>,
    pub prompt: Entity<w::TextareaState>,
}

/// A condition's row: a name of its own (rows go, and the rest keep their
/// place), and its number's box.
pub struct CondRow { pub no: usize, pub number: Option<Entity<w::InputState>>, _sub: Option<Subscription> }

/// Where a field stands, and what takes the keys to its control.
#[derive(Clone)]
pub struct Spot { pub keys: FocusHandle, at: Rc<Cell<Bounds<Pixels>>> }

pub struct Page {
    pub no: u64,
    pub d: Draft,
    pub lists: Lists,
    pub board: Board,
    /// The board asked for last (an answer for the one before is old news).
    board_no: u64,
    pub t: Texts,
    pub conds: Vec<CondRow>,
    next_cond: usize,
    pub errs: Vec<(Field, &'static str)>,
    /// What its Save says while it is on its way.
    pub saving: Option<&'static str>,
    pub refused: Option<SharedString>,
    pub said: Option<(w::Tone, SharedString)>,
    /// The list came back without it.
    pub lost: bool,
    pub spots: HashMap<Field, Spot>,
    /// The field to bring in view once it is laid out with its reason.
    reveal: Rc<Cell<Option<Field>>>,
    /// The refusal has just come: the form moves up by its height, once.
    rise: Rc<Cell<bool>>,
    pub on_keys: FocusHandle,
    /// Before "Add a condition", which has the keys' place of its own.
    pub add_keys: FocusHandle,
    pub scroll: ScrollHandle,
    _subs: Vec<Subscription>,
}

impl Page {
    pub fn new(no: u64, d: Draft, lists: Lists, store: &Entity<Sched>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let mut subs = vec![
            cx.observe(store, |p: &mut Page, s, cx| { let l = s.read(cx).lists(); if l != p.lists { p.lists = l; cx.notify(); } }),
            cx.subscribe(store, |p: &mut Page, s, _: &Loaded, cx| p.heard(s, cx)),
        ];
        let mut text = |field: &'static str, value: String, placeholder: &'static str, cx: &mut Context<Self>| {
            let e = cx.new(|cx| w::InputState::new(window, cx).placeholder(placeholder).default_value(value));
            subs.push(cx.subscribe_in(&e, window, move |p: &mut Page, e, ev: &w::InputEvent, window, cx| match ev {
                w::InputEvent::Change => { let v = e.read(cx).value().to_string(); p.typed(field, &v, cx); }
                w::InputEvent::PressEnter { secondary: true, .. } => p.save(window, cx),
                _ => {}
            }));
            e
        };
        let sig = { let h = d.hook("signatureHeader"); if h.is_empty() { "x-crundi-signature".into() } else { h } };
        let (name, session, cwd, command) = (text("name", d.name(), "My scheduled task", cx), text("session-id", d.action("sessionId"), "8441d374-fd1a-…", cx), text("cwd", d.action("cwd"), "/absolute/path", cx), text("command", d.action("command"), "npm run build", cx));
        let (sig, ts, idem) = (text("sig-header", sig, "", cx), text("ts-header", d.hook("timestampHeader"), "X-Grafana-Alerting-Signature-Timestamp", cx), text("idem", d.hook("idempotency"), "{{payload.messageId}}", cx));
        let prompt = cx.new(|cx| w::TextareaState::new(window, cx).auto_grow(super::sizes::PROMPT_ROWS.0, super::sizes::PROMPT_ROWS.1).default_value(d.action("prompt")));
        subs.push(cx.subscribe_in(&prompt, window, |p: &mut Page, e, ev: &w::InputEvent, window, cx| match ev {
            w::InputEvent::Change => { let v = e.read(cx).value().to_string(); p.typed("prompt", &v, cx); }
            w::InputEvent::PressEnter { secondary: true, .. } => p.save(window, cx),
            _ => {}
        }));
        let [address, secret] = [(); 2].map(|_| cx.new(|cx| w::secret_state(w::InputState::new(window, cx))));
        let fresh = d.id().is_empty();
        let mut p = Page {
            no, d, lists, board: Board::default(), board_no: 0, t: Texts { name, session, cwd, command, sig, ts, idem, address, secret, prompt }, conds: vec![], next_cond: 0,
            errs: vec![], saving: None, refused: None, said: None, lost: false, spots: HashMap::new(), reveal: Rc::default(), rise: Rc::default(),
            on_keys: cx.focus_handle().tab_index(0).tab_stop(true), add_keys: cx.focus_handle(), scroll: ScrollHandle::new(), _subs: subs,
        };
        for c in p.d.conds().to_vec() { p.cond_row(&c, window, cx); }
        p.keyed(window, cx);
        p.load_board(cx);
        p.placeholders(window, cx);
        // A new one starts with its name.
        if fresh { p.t.name.update(cx, |s, cx| s.focus(window, cx)); }
        p
    }

    // ─── What it hears ───

    /// The list came back. Is it still there, in a list that would have it?
    fn heard(&mut self, s: Entity<Sched>, cx: &mut Context<Self>) {
        let id = self.d.id();
        if id.is_empty() || self.saving.is_some() { return; }
        let s = s.read(cx);
        let covers = s.shows_all() || s.project.eq_ignore_ascii_case(&self.d.first_project());
        let lost = covers && s.row(&id).is_none();
        if lost != self.lost { self.lost = lost; cx.notify(); }
    }

    /// Its project's board, for its conditions; the page is there before it.
    pub fn load_board(&mut self, cx: &mut Context<Self>) {
        let project = self.d.project();
        self.board = Board::Loading;
        self.board_no += 1;
        cx.notify();
        if project.is_empty() { return; }
        let (asked, me) = (self.board_no, cx.entity().downgrade());
        let path = format!("/api/kanban?project={}", net::enc(&project));
        net::go(cx, move |api| api.get(&path), move |r, cx| {
            let _ = me.update(cx, |p, cx| {
                if p.board_no != asked { return; }
                p.board = match r {
                    Ok(v) if v["board"].is_object() => Board::Here(v["board"].clone()),
                    Ok(_) => Board::Failed("The server did not say why".into()),
                    Err(e) => Board::Failed(net::why(&e, "The server did not say why")),
                };
                cx.notify();
            });
        });
    }

    // ─── Its boxes ───

    pub fn typed(&mut self, field: &'static str, v: &str, cx: &mut Context<Self>) {
        self.d.type_in(field, v);
        match field { "name" => self.fix(Field::Name), "prompt" => self.fix(Field::Prompt), "command" => self.fix(Field::Command), _ => {} }
        cx.notify();
    }

    /// A change in a field takes its reason away.
    fn fix(&mut self, f: Field) { self.errs.retain(|e| e.0 != f); }
    pub fn err(&self, f: Field) -> Option<&'static str> { self.errs.iter().find(|e| e.0 == f).map(|e| e.1) }

    fn cond_row(&mut self, c: &Value, window: &mut Window, cx: &mut Context<Self>) {
        let no = self.next_cond;
        self.next_cond += 1;
        let usage = c["type"] == "usage";
        let number = (usage || c["type"] == "terminals").then(|| {
            // One without a number shows the usual one; it is not put in.
            let v = if c["value"].is_null() { if usage { "50".into() } else { "1".into() } } else { ss(c, "value") };
            w::number_state(window, cx, &v, Some(0.), usage.then_some(100.), 1.)
        });
        let sub = number.as_ref().map(|e| cx.subscribe_in(e, window, move |p: &mut Page, e, ev: &w::InputEvent, window, cx| match ev {
            w::InputEvent::Change => {
                let Some(i) = p.conds.iter().position(|c| c.no == no) else { return };
                let v = e.read(cx).value().to_string();
                p.numbered(i, &v, cx);
            }
            w::InputEvent::PressEnter { secondary: true, .. } => p.save(window, cx),
            _ => {}
        }));
        self.conds.push(CondRow { no, number, _sub: sub });
    }

    pub fn numbered(&mut self, i: usize, v: &str, cx: &mut Context<Self>) { self.d.cond_number(i, v); self.fix(Field::Cond(i)); cx.notify(); }

    /// Its address and its secret, in their boxes.
    fn keyed(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let url = rules::hook_url(&store::base(cx), &self.d.v);
        for (e, v) in [(&self.t.address, url), (&self.t.secret, self.d.hook("secret"))] {
            e.update(cx, |s, cx| if s.value().as_ref() != v { s.set_value(v, window, cx) });
        }
    }

    /// The folder's and the prompt's go by the project and by what it does.
    fn placeholders(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let folder = self.folder().unwrap_or_else(|| "/absolute/path".into());
        self.t.cwd.update(cx, |s, cx| s.set_placeholder(folder, window, cx));
        let prompt = match (self.d.action("kind").as_str(), self.d.called()) { ("chat", true) => "Look into this alert: {{payload.message}}", ("chat", _) => "What should it do each time?", _ => "What should the agent do?" };
        self.t.prompt.update(cx, |s, cx| s.set_placeholder(prompt, window, cx));
    }

    /// Its project's folder.
    pub fn folder(&self) -> Option<String> { self.lists.project(&self.d.project()).map(|p| ss(p, "path")).filter(|p| !p.is_empty()) }

    // ─── What is picked on it ───

    pub fn seg(&mut self, group: &str, v: &str, window: &mut Window, cx: &mut Context<Self>) {
        self.d.seg(group, v, &self.lists);
        match group {
            "whenmode" => { for f in [Field::Days, Field::Date, Field::Time] { self.fix(f); } }
            "kind" => { for f in [Field::Prompt, Field::Command, Field::Service] { self.fix(f); } }
            "hookauth" => self.keyed(window, cx),
            _ => {}
        }
        self.placeholders(window, cx);
        cx.notify();
    }

    pub fn day(&mut self, d: i64, cx: &mut Context<Self>) { self.d.day(d); self.fix(Field::Days); cx.notify(); }

    pub fn set_when(&mut self, field: &'static str, v: &str, cx: &mut Context<Self>) {
        self.d.type_in(field, v);
        self.fix(if field == "date" { Field::Date } else { Field::Time });
        cx.notify();
    }

    pub fn pick(&mut self, field: &str, v: &str, window: &mut Window, cx: &mut Context<Self>) {
        match field {
            "project" => {
                if v.eq_ignore_ascii_case(&self.d.project()) { return; }
                self.d.set_project(v, &self.lists);
                self.fix(Field::Project);
                self.fix(Field::Service);
                self.load_board(cx);
                self.placeholders(window, cx);
            }
            "service" => { self.d.v["action"]["serviceKey"] = json!(v); self.fix(Field::Service); }
            _ => self.d.v["action"][field] = json!(v),
        }
        cx.notify();
    }

    pub fn cond_pick(&mut self, i: usize, field: &str, v: &str, cx: &mut Context<Self>) {
        self.d.cond_pick(i, field, v, &self.board);
        if field != "status" { self.fix(Field::Cond(i)); }
        cx.notify();
    }

    pub fn add_cond(&mut self, kind: &str, window: &mut Window, cx: &mut Context<Self>) {
        self.d.add_cond(kind, &self.board);
        if let Some(c) = self.d.conds().last().cloned() { self.cond_row(&c, window, cx); }
        // (A board that failed is asked for again with the row that needs it.)
        if kind == "kanban" && matches!(self.board, Board::Failed(_)) { self.load_board(cx); }
        cx.notify();
    }

    /// It goes, and the keys go to "Add a condition".
    pub fn remove_cond(&mut self, i: usize, window: &mut Window, cx: &mut Context<Self>) {
        if i >= self.conds.len() { return; }
        self.d.remove_cond(i);
        self.conds.remove(i);
        self.errs.retain(|e| !matches!(e.0, Field::Cond(_)));
        self.add_keys.clone().focus(window, cx);
        window.focus_next(cx);
        cx.notify();
    }

    pub fn set_on(&mut self, on: bool, cx: &mut Context<Self>) { self.d.v["enabled"] = json!(on); cx.notify(); }
    pub fn set_fresh(&mut self, on: bool, cx: &mut Context<Self>) { self.d.fresh = on; cx.notify(); }

    // ─── Leaving and saving ───

    /// Back to the list, asking first when something is changed; not while it saves.
    pub fn leave(&self, window: &mut Window, cx: &mut App) {
        if self.saving.is_none() { w::leave_if(self.d.dirty(), window, cx, w::act(store::close)); }
    }

    pub fn save(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.saving.is_some() { return; }
        (self.refused, self.said) = (None, None);
        self.errs = self.d.check(&self.lists, &self.board, &chrono::Local, super::list::now());
        cx.notify();
        if let Some((first, _)) = self.errs.first() { return self.go_to(*first, window, cx); }
        self.saving = Some("Saving…");
        let (id, sent) = (self.d.id(), self.d.v.clone());
        let (new, chat, called) = (id.is_empty(), self.d.needs_chat(), self.d.called());
        let payload = self.d.payload(&rules::local_tz());
        let body = if new { json!({ "action": "add", "schedule": payload }) } else { json!({ "action": "update", "id": id, "schedule": payload }) };
        let me = cx.entity().downgrade();
        net::post(body, cx, move |r, cx| {
            // The list has it now, whatever became of its page.
            if r.is_ok() { store::upd(cx, |s, cx| s.load(cx)); }
            with(&me, cx, move |p, window, cx| match r {
                Err(e) => p.refuse(net::why(&e, "The server did not save it"), cx),
                Ok(v) if net::waits(&v) => { p.saving = None; p.d.handed_over(sent); p.said = Some((w::Tone::Info, net::TO_OWNER.into())); cx.notify(); }
                Ok(v) => {
                    p.d.saved(sent, &v["schedule"]);
                    p.lost = false;
                    p.keyed(window, cx);
                    if chat { p.start_chat(new && called, cx) } else { p.done(new && called, window, cx) }
                }
            });
        });
    }

    /// One ongoing chat: the server opens it, and keeps it for every run.
    fn start_chat(&mut self, stays: bool, cx: &mut Context<Self>) {
        self.saving = Some("Starting its conversation…");
        cx.notify();
        let me = cx.entity().downgrade();
        net::post(json!({ "action": "provisionChat", "id": self.d.id() }), cx, move |r, cx| {
            if r.is_ok() { store::upd(cx, |s, cx| s.load(cx)); }
            with(&me, cx, move |p, window, cx| match r {
                Err(e) => p.refuse(format!("Saved, but its conversation did not start: {}", net::why(&e, "no answer")), cx),
                Ok(v) => {
                    let id = ss(&v, "sessionId");
                    p.d.provisioned(&id);
                    p.t.session.update(cx, |s, cx| s.set_value(id, window, cx));
                    w::toast(window, cx, "Conversation started", w::Toast::Success);
                    p.done(stays, window, cx);
                }
            });
        });
    }

    /// Saved. A new called one stays, for its address exists only now; and
    /// so does what was typed while it was on its way.
    fn done(&mut self, stays: bool, window: &mut Window, cx: &mut Context<Self>) {
        self.saving = None;
        let said = match (self.d.dirty(), stays) {
            (true, _) => "Saved. What you changed since is not saved yet.",
            // (Saved from down at the prompt: the notice and the address are at the top.)
            (_, true) => { self.scroll.set_offset(point(px(0.), px(0.))); "Saved. Its address is below." }
            _ => return window.defer(cx, store::close),
        };
        self.said = Some((w::Tone::Done, said.into()));
        cx.notify();
    }

    fn refuse(&mut self, why: String, cx: &mut Context<Self>) {
        self.saving = None;
        self.refused = Some(why.into());
        self.rise.set(true);
        cx.notify();
    }

    /// "New key" and "New secret": asked first, then the server makes one.
    pub fn rotate(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let id = self.d.id();
        if id.is_empty() { return; }
        called::ask_new(self.d.signed(), window, cx, move |which, reply, me, cx| {
            net::post(json!({ "action": "rotateHook", "id": id, "which": which }), cx, move |r, cx| match r {
                Err(e) => reply.refused(net::why(&e, "Could not make a new one"), None, cx),
                Ok(v) => {
                    // (A page that is gone, or is another's by now, takes nothing.)
                    if !net::waits(&v) { with(&me, cx, { let v = v.clone(); move |p, window, cx| { p.d.keyed(&v["schedule"]["webhook"]); p.keyed(window, cx); cx.notify(); } }); }
                    cx.defer(move |cx| crate::util::in_window(cx, move |window, cx| { reply.done(window, cx); if net::waits(&v) { w::toast(window, cx, net::TO_OWNER, w::Toast::Info); } }));
                }
            });
        });
    }

    // ─── The keys and the place ───

    /// The keys to a field's control, and the field in view with its reason.
    fn go_to(&mut self, f: Field, window: &mut Window, cx: &mut Context<Self>) {
        self.reveal.set(Some(f));
        let text = match f {
            Field::Name => Some(self.t.name.focus_handle(cx)),
            Field::Prompt => Some(self.t.prompt.focus_handle(cx)),
            Field::Command => Some(self.t.command.focus_handle(cx)),
            Field::Cond(i) => self.conds.get(i).and_then(|c| c.number.as_ref()).map(|n| n.focus_handle(cx)),
            _ => None,
        };
        if let Some(t) = text { return t.focus(window, cx); }
        // Another's control has its own: the first after the field's start.
        if let Some(s) = self.spots.get(&f) { s.keys.clone().focus(window, cx); window.focus_next(cx); }
    }

    /// A field's box, measured, and where its keys start.
    pub fn spot(&mut self, f: Field, body: Div, cx: &mut Context<Self>) -> Div {
        let s = self.spots.entry(f).or_insert_with(|| Spot { keys: cx.focus_handle(), at: Rc::default() }).clone();
        let (reveal, scroll, me, at) = (self.reveal.clone(), self.scroll.clone(), cx.entity().downgrade(), s.at);
        body.relative().track_focus(&s.keys).child(canvas(move |b, _, cx| {
            at.set(b);
            if reveal.get() != Some(f) { return; }
            reveal.set(None);
            let (v, mut o) = (scroll.bounds(), scroll.offset());
            if b.top() < v.top() + T::S_4 { o.y += v.top() + T::S_4 - b.top(); } else if b.bottom() > v.bottom() - T::S_4 { o.y -= b.bottom() - v.bottom() + T::S_4; } else { return; }
            scroll.set_offset(o);
            cx.defer(move |cx| { let _ = me.update(cx, |_, cx| cx.notify()); });
        }, |_, _, _, _| {}).absolute().inset_0())
    }
}

/// A page and its window, from an answer; nothing when the page is gone.
fn with(me: &WeakEntity<Page>, cx: &mut App, f: impl FnOnce(&mut Page, &mut Window, &mut Context<Page>) + 'static) {
    let me = me.clone();
    cx.defer(move |cx| crate::util::in_window(cx, move |window, cx| { let _ = me.update(cx, |p, cx| f(p, window, cx)); }));
}

/// What a press does to the page it is on.
pub fn act(cx: &Context<Page>, f: impl Fn(&mut Page, &mut Window, &mut Context<Page>) + 'static) -> w::Act {
    let me = cx.entity().downgrade();
    w::act(move |window, cx| { let _ = me.update(cx, |p, cx| f(p, window, cx)); })
}

impl Render for Page {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("schedule-page");
        let (new, name) = (self.d.id().is_empty(), self.d.name());
        let leave = { let f = act(cx, |p, window, cx| p.leave(window, cx)); move |window: &mut Window, cx: &mut App| f(window, cx) };
        let here = if new && name.is_empty() { "New schedule".to_string() } else { titled(&name).to_string() };
        let menu = (!new).then(|| super::list::menu(&self.d.v, true));
        let bar = w::page_bar().child(w::crumbs("sched-crumbs", None, vec![w::crumb("Schedule", leave.clone()), w::crumb_here(here)])).child(w::bar_space()).children(menu.map(|m| m.button(window, cx).into_any_element()));
        let notice = if self.lost { Some((w::Tone::Warn, "This schedule is gone. It may have been deleted elsewhere.".into())) } else { self.said.clone() };
        let save = if let Some(words) = self.saving { w::busy("sched-save", words, w::Kind::Primary, w::Ctl::Small) }
            else { w::small_button("sched-save", "Save", None, w::Kind::Primary).on_click({ let f = act(cx, |p, window, cx| p.save(window, cx)); move |_, window, cx| f(window, cx) }) };
        // The reason is a row of its own over the foot; the form gives it the room and moves up by it.
        let refusal = self.refused.clone().map(|why| {
            let (rise, scroll, me) = (self.rise.clone(), self.scroll.clone(), cx.entity().downgrade());
            div().relative().flex_none().w_full().px(T::S_4).py(T::S_2).border_t_1().border_color(T::line())
                .child(canvas(move |b, _, cx| if rise.replace(false) {
                    let o = scroll.offset();
                    scroll.set_offset(point(o.x, o.y - b.size.height));
                    cx.defer(move |cx| { let _ = me.update(cx, |_, cx| cx.notify()); });
                }, |_, _, _, _| {}).absolute().inset_0())
                .child(div().w_full().max_w(T::PAGE_COL_FORM).mx_auto().child(w::notice("sched-refused", w::Tone::Bad, why)))
        });
        let form = div().flex().flex_col().flex_none().gap(T::S_6).w_full().min_w_0().max_w(T::PAGE_COL_FORM).mx_auto()
            .when_some(notice, |d, (tone, words)| d.child(w::notice("sched-said", tone, words)))
            .children(self.parts(window, cx));
        let body = div().flex().flex_col().flex_1().min_w_0().min_h_0()
            .child(div().relative().flex().flex_col().flex_1().min_h_0()
                .child(div().id("sched-form").flex().flex_col().flex_1().min_w_0().min_h_0().overflow_y_scroll().track_scroll(&self.scroll).p(T::S_4).child(form))
                .child(w::bar_over("sched-form-y", &self.scroll)))
            .children(refusal);
        div().size_full().on_key_down(cx.listener(|p, e: &KeyDownEvent, window, cx| {
            let k = &e.keystroke;
            if k.key == "enter" && k.modifiers.secondary(cx) && !e.is_held { cx.stop_propagation(); p.save(window, cx); }
        })).child(w::view_page(("sched-page", self.no as usize)).bar(bar).body(body).foot(save).back(leave).alone(!new))
    }
}
