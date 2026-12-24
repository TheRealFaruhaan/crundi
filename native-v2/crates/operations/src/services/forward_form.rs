//! The one add-forward form (`crundi-forward-form.js`), for Services, Docker,
//! Info and Homepool: the port, a name checked as it is typed, the address it
//! will have, the project, Public (asked about) and "Warn me if it goes down".
//! Refused, it stays with what was typed and says why.
//!
//! Drawn here from the shared parts: `w::form` has fields of words alone.
//! 4a: it moves there once that one takes tiles, a select and checks.

use super::{kit, reach::{self, Sent, Standing}, rules::*, sizes, store};
use crundi_core::api::ApiError;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::FocusTrapElement as _;
use serde_json::{json, Value};
use std::{cell::RefCell, rc::Rc};

const INTRO: &str = "A forward reaches a port on this machine by name, through Crundi.";
const NOT_PUBLISHED: &str = "Not published. Untick Public to add it for signed-in people only.";
const NO_PORT: &str = "Give the port to forward, 1 to 65535";

/// Whose address it is: the port is its own, and a change keeps the one it has
/// until the new one is there.
#[derive(Clone, Debug)]
pub(crate) struct Service { pub key: String, pub mode: &'static str }
/// A container's port. Its project is not asked for.
#[derive(Clone, Debug)]
#[allow(dead_code)] // Docker opens it so (job R).
pub(crate) struct Container { pub name: String, pub service: String }

#[derive(Clone, Debug, Default)]
pub(crate) struct Opts {
    /// 0: it is asked for.
    pub port: u16,
    pub service: Option<Service>,
    pub container: Option<Container>,
    /// The project it serves at first ("" for none).
    pub project: String,
}

/// What came of it: it is there, at `url`, or it waits for the owner.
#[derive(Clone, Debug, Default)]
pub(crate) struct Added { pub pending: bool, pub host: String, pub url: String, pub mode: String, pub port: i64, /** The old address put back while the owner is asked (an older server). */ pub kept: Option<String> }
pub(crate) type Done = Rc<dyn Fn(&Added, &mut App)>;

/// Open it. `done` once the forward is there, or sent to the owner.
pub(crate) fn open(opts: Opts, done: Done, window: &mut Window, cx: &mut App) {
    // What this server can make: asked for once.
    if store::read(cx, |s| s.options.is_some()) { return show(opts, done, window, cx); }
    kit::go(cx, |api| Ok(kit::meant(api.get("/api/forwards/options"))), move |r, cx| {
        // (None: a path is offered, and a name of its own says what it needs.)
        if let Ok(Ok(v)) = r { store::quiet(cx, |s| s.options = Some(v)); }
        kit::with_window(cx, |window, cx| show(opts, done, window, cx));
    });
}

fn show(o: Opts, done: Done, window: &mut Window, cx: &mut App) {
    let (sub, projects) = store::read(cx, |s| (subdomain(s.options.as_ref()), s.projects.clone()));
    let mut f = Shape { ok: "Add", icon: Some(IconName::Plus), title: if o.port != 0 { format!("Add a forward to port {}", o.port) } else { "Add a forward".into() }, port: o.port, project: o.project.clone(), watch_too: true, ..Default::default() };
    let mut mode = "subdomain";
    if let Some(x) = o.service.as_ref().and_then(|v| store::read(cx, |s| s.svc(&v.key).map(|x| (x.clone(), reach(x, &s.forwards), v.mode)))) {
        let (x, now, m) = x;
        (f.ok, f.icon, f.title, f.watch_too, f.required, mode) = ("Save", Some(IconName::Check), format!("The address of {}", x.name), false, true, m);
        f.name = now.fwd.as_ref().map_or_else(|| x.default_name(), |f| f.host.clone());
        f.public = now.fwd.is_some_and(|f| f.public);
        f.project = x.key.split(':').next().unwrap_or("").into();
        f.key = x.key;
    } else if let Some(c) = &o.container {
        f.name = host_name(if c.service.is_empty() { &c.name } else { &c.service });
        f.description = format!("Container {}", c.name);
    } else { f.projects = projects; }
    f.mode = if mode == "path" || !sub.ok { "path" } else { "subdomain" };
    f.sub = sub;
    put_up(f, Then::Add(done), window, cx);
}

/// The answer a picked project's caller gives back.
#[derive(Clone)]
pub(crate) struct Reply(WeakEntity<Sheet>);
impl Reply {
    pub fn done(&self, cx: &mut App) { close(self.0.clone(), cx); }
    pub fn refused(&self, why: String, field: &str, cx: &mut App) { let f = Id::of(field); let _ = self.0.update(cx, |s, cx| s.refuse(why, f, cx)); }
}
type Picked = Rc<dyn Fn(&str, Reply, &mut App)>;

/// Which project a forward serves: None, or one of them.
pub(crate) fn pick_project(title: String, intro: &'static str, now: &str, submit: impl Fn(&str, Reply, &mut App) + 'static, window: &mut Window, cx: &mut App) {
    let mut projects = store::read(cx, |s| s.projects.clone());
    // One that is not known here is kept as it is.
    if !now.is_empty() && !projects.iter().any(|p| p.0 == now) { projects.push((now.into(), now.into())); }
    put_up(Shape { title, intro: Some(intro), ok: "Save", icon: Some(IconName::Check), project: now.into(), projects, alone: true, ..Default::default() }, Then::Pick(Rc::new(submit)), window, cx);
}

// ─── Its words ───

/// "myapp.dev.example.com" or "/tunnel/myapp/": where the address will be.
fn address(mode: &str, name: &str, domain: &str) -> String {
    let n = name.trim().to_lowercase();
    let n = if n.is_empty() { "myapp" } else { &n };
    if mode == "subdomain" { format!("{n}.{domain}") } else { format!("/tunnel/{n}/") }
}

/// What is wrong with a name as typed ("" when nothing is).
fn name_why(v: &str, required: bool) -> &'static str {
    let n = v.trim().to_lowercase();
    if n.is_empty() { return if required { "A name is required" } else { "" }; }
    let end = |c: Option<char>| c.is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit());
    let fits = n.len() <= 32 && end(n.chars().next()) && end(n.chars().last()) && n.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    if fits { "" } else { "Small letters, digits and hyphens, at most 32" }
}

/// The field a refusal is about, by its words.
fn about(why: &str, asks_port: bool) -> Option<Id> {
    let w = why.to_lowercase();
    if w.contains("name") || w.contains("reserved") { Some(Id::Name) } else if w.contains("port") && asks_port { Some(Id::Port) } else { None }
}

// ─── The dialog ───

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Id { Port, Name, Mode, Project, Public, Watch }
impl Id {
    fn of(w: &str) -> Option<Id> { Some(match w { "port" => Id::Port, "name" => Id::Name, "mode" => Id::Mode, "project" => Id::Project, "public" => Id::Public, "watch" => Id::Watch, _ => return None }) }
}

enum Then { Add(Done), Pick(Picked) }

/// What it is made of, and what it holds at first.
#[derive(Clone, Default)]
struct Shape {
    title: String,
    intro: Option<&'static str>,
    ok: &'static str,
    icon: Option<IconName>,
    /// The service it is for ("" for none).
    key: String,
    port: u16,
    name: String,
    required: bool,
    mode: &'static str,
    sub: Sub,
    project: String,
    /// None: no project is asked for.
    projects: Vec<(String, String)>,
    public: bool,
    watch: bool,
    watch_too: bool,
    description: String,
    /// The project alone is asked for.
    alone: bool,
}

struct Sheet {
    /// What was there at first, and what is now.
    first: Shape,
    is: Shape,
    then: Then,
    port: Entity<w::InputState>,
    name: Entity<w::InputState>,
    mode_at: FocusHandle,
    project_at: FocusHandle,
    public_at: FocusHandle,
    watch_at: FocusHandle,
    no: FocusHandle,
    trap: FocusHandle,
    alert: SharedString,
    /// A refusal under its field, while that holds the same.
    wrong: Option<(Id, String)>,
    busy: bool,
    gone: bool,
    _subs: Vec<Subscription>,
}

thread_local! {
    /// The one that is open, for the driver.
    static LAST: RefCell<WeakEntity<Sheet>> = RefCell::new(WeakEntity::new_invalid());
}

fn put_up(f: Shape, then: Then, window: &mut Window, cx: &mut App) {
    let back = window.focused(cx);
    let sheet = cx.new(|cx| Sheet::new(f, then, window, cx));
    LAST.with(|l| *l.borrow_mut() = sheet.downgrade());
    let (s, width) = (sheet.read(cx), if sheet.read(cx).is.alone { T::ASK_W } else { T::FORM_W });
    let boxed = if s.is.alone { None } else if s.is.port == 0 { Some(s.port.clone()) } else { Some(s.name.clone()) };
    let first = boxed.as_ref().map_or_else(|| s.project_at.clone(), |e| e.focus_handle(cx));
    lay(sheet, width, back, window, cx);
    window.focus(&first, cx);
    // What the first field holds is chosen: a letter takes its place.
    if let Some(e) = boxed { e.update(cx, |e, cx| e.select_all(window, cx)); }
}

/// On the shared layer. Nothing closes one that works: a press outside puts it back.
fn lay(sheet: Entity<Sheet>, width: Pixels, back: Option<FocusHandle>, window: &mut Window, cx: &mut App) {
    let (me, d) = (sheet.downgrade(), sheet.downgrade());
    w::modal_pinned(window, cx, width, sheet.into(), move |window, cx| {
        if let Some(s) = me.upgrade().filter(|s| s.read(cx).busy && crundi_shell::api(cx).is_some()) {
            let no = s.read(cx).no.clone();
            lay(s, width, back.clone(), window, cx);
            return window.focus(&no, cx);
        }
        let _ = me.update(cx, |s, _| s.gone = true);
        if let Some(b) = &back { window.focus(b, cx); }
    });
    w::modal_asks(cx, move |cx| d.upgrade().filter(|s| !s.read(cx).busy).map(|s| s.read(cx).dirty(cx)).unwrap_or_default());
}

fn close(s: WeakEntity<Sheet>, cx: &mut App) {
    cx.defer(move |cx| kit::with_window(cx, move |window, cx| if s.update(cx, |s, _| { s.busy = false; !s.gone }).unwrap_or(false) { w::close_dialog(window, cx); }));
}

/// Signed out: a form for that server is no more.
pub(super) fn shut(cx: &mut App) { let s = LAST.with(|l| l.borrow().clone()); close(s, cx); }

impl Sheet {
    fn new(f: Shape, then: Then, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let port = cx.new(|cx| w::InputState::new(window, cx).placeholder("3000"));
        let name = cx.new(|cx| w::InputState::new(window, cx).placeholder("myapp").default_value(f.name.clone()));
        let subs = [(&port, Id::Port), (&name, Id::Name)].map(|(e, id)| cx.subscribe_in(e, window, move |s: &mut Sheet, _, e: &w::InputEvent, window, cx| match e {
            w::InputEvent::PressEnter { .. } => s.answer(window, cx),
            w::InputEvent::Change => { s.forget(id); cx.notify() }
            _ => {}
        })).into();
        let stop = || cx.focus_handle().tab_index(0).tab_stop(true);
        Sheet { first: f.clone(), is: f, then, port, name, mode_at: stop(), project_at: stop(), public_at: stop(), watch_at: stop(), no: stop(), trap: stop().tab_stop(false), alert: "".into(), wrong: None, busy: false, gone: false, _subs: subs }
    }
    /// Its field changed: what was wrong with it is no longer so.
    fn forget(&mut self, id: Id) { if self.wrong.as_ref().is_some_and(|w| w.0 == id) { self.wrong = None; } }
    fn typed(&self, cx: &App) -> String { self.name.read(cx).value().trim().to_lowercase() }
    fn why(&self, id: Id, cx: &App) -> String {
        if let Some(w) = self.wrong.as_ref().filter(|w| w.0 == id) { return w.1.clone(); }
        match id { Id::Name => { let v = self.typed(cx); if v.is_empty() { "".into() } else { name_why(&v, false).into() } } _ => String::new() }
    }
    /// The yes waits for a name that will do.
    fn waits(&self, cx: &App) -> bool { !self.is.alone && !name_why(&self.typed(cx), self.is.required).is_empty() }
    fn dirty(&self, cx: &App) -> w::Dirty {
        let (a, b) = (&self.first, &self.is);
        if b.alone { return w::Dirty { changed: (a.project != b.project) as usize, of: 1 }; }
        let mut n = vec![self.name.read(cx).value().as_ref() != a.name, a.mode != b.mode, a.public != b.public];
        if a.port == 0 { n.push(!self.port.read(cx).value().is_empty()); }
        if !a.projects.is_empty() { n.push(a.project != b.project); }
        if a.watch_too { n.push(a.watch != b.watch); }
        w::Dirty { changed: n.iter().filter(|c| **c).count(), of: n.len() }
    }
    fn set(&mut self, id: Id, v: &str, cx: &mut Context<Self>) {
        if self.busy { return; }
        match id {
            Id::Mode => self.is.mode = if v == "subdomain" && self.is.sub.ok { "subdomain" } else { "path" },
            Id::Project => self.is.project = v.into(),
            Id::Public => self.is.public = v == "true",
            Id::Watch => self.is.watch = v == "true",
            Id::Port | Id::Name => return,
        }
        self.forget(id);
        cx.notify();
    }
    fn refuse(&mut self, why: String, field: Option<Id>, cx: &mut Context<Self>) {
        self.busy = false;
        match field { Some(id) => self.wrong = Some((id, why)), None => self.alert = why.into() }
        // Its field has the keys, to be put right.
        let at = match field { Some(Id::Name) => Some(self.name.focus_handle(cx)), Some(Id::Port) => Some(self.port.focus_handle(cx)), Some(Id::Public) => Some(self.public_at.clone()), _ => None };
        if let Some(f) = at.filter(|_| !self.gone) { cx.defer(move |cx| kit::with_window(cx, move |window, cx| window.focus(&f, cx))); }
        cx.notify();
    }

    /// Add, or Save.
    fn answer(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.busy || self.gone || self.waits(cx) { return; }
        (self.alert, self.wrong) = ("".into(), None);
        let me = cx.weak_entity();
        if let Then::Pick(f) = &self.then {
            self.busy = true;
            let (f, to) = (f.clone(), self.is.project.clone());
            cx.notify();
            return cx.defer(move |cx| f(&to, Reply(me), cx));
        }
        if self.is.port == 0 && !matches!(super::register::port(&self.port.read(cx).value()), Some(1..)) { return self.refuse(NO_PORT.into(), Some(Id::Port), cx); }
        self.busy = true;
        cx.notify();
        if !self.is.public { return cx.defer(move |cx| send(me, cx)); }
        let name = self.typed(cx);
        let f = w::form::Form {
            title: format!("Publish {}?", if name.is_empty() { "it" } else { &name }).into(),
            intro: "Anyone who knows the address reaches it without signing in to Crundi. Only do this for something that has its own sign-in.".into(),
            ok: "Publish".into(), danger: true, ..Default::default()
        };
        let f = super::kit::with_icon(f, crundi_theme::IconName::Globe);
        window.defer(cx, move |window, cx| w::form(window, cx, f, |_, reply, window, cx| reply.done(window, cx), move |yes, _, cx| {
            if yes { return send(me.clone(), cx); }
            // Not published: the form stays as it was, and says why nothing happened.
            let _ = me.update(cx, |s, cx| s.refuse(NOT_PUBLISHED.into(), Some(Id::Public), cx));
        }));
    }

    fn body(&self, cx: &App) -> Value {
        let port = if self.is.port != 0 { self.is.port } else { super::register::port(&self.port.read(cx).value()).unwrap_or(0) };
        let mut b = json!({ "name": self.typed(cx), "port": port, "mode": self.is.mode, "public": self.is.public, "project": self.is.project });
        if !self.is.description.is_empty() { b["description"] = json!(self.is.description); }
        b
    }
}

/// To the server: nothing of what was there goes before it says yes.
fn send(me: WeakEntity<Sheet>, cx: &mut App) {
    let Some(s) = me.upgrade() else { return };
    let (body, watch, key, asks_port) = { let s = s.read(cx); (s.body(cx), s.is.watch, s.is.key.clone(), s.is.port == 0) };
    let at = if key.is_empty() { None } else { store::read(cx, |s| Standing::of(s, &key)) };
    // Not known whether the server can (it could not be asked): replace too, as the
    // web's does; an older server then only says that the name is in use.
    let how = reach::How { replace: crundi_shell::caps::has(cx, "forward-replace") != Some(false), guest: store::read(cx, |s| s.guest) };
    let (mode, port) = (kit::s(&body, "mode"), kit::n(&body, "port") as i64);
    kit::go(cx, move |api| reach::send(api, at.as_ref(), &body, watch, how), move |r, cx| {
        let sent = r.unwrap_or_else(|e: ApiError| Sent { refused: Some(kit::why(&e)), ..Default::default() });
        for words in &sent.said { kit::err(cx, words); }
        if let Some(why) = sent.refused {
            let id = about(&why, asks_port);
            let _ = me.update(cx, |s, cx| s.refuse(why, id, cx));
            // Its name may have been given back: the list is as the server has it.
            return store::load(cx);
        }
        let f = sent.answer.get("forward").map(Fwd::of).unwrap_or_default();
        let host = if f.host.is_empty() { me.upgrade().map(|s| s.read(cx).typed(cx)).unwrap_or_default() } else { f.host };
        let done = me.upgrade().and_then(|s| match &s.read(cx).then { Then::Add(d) => Some(d.clone()), _ => None });
        close(me, cx);
        if let Some(d) = done { d(&Added { pending: kit::waits(&sent.answer), host, url: f.url, mode, port, kept: sent.kept.clone() }, cx); }
    });
}

// ─── How it looks ───

fn small(t: impl Into<SharedString>, c: Hsla) -> Div { div().text_size(T::TX_META).line_height(relative(1.45)).text_color(c).child(t.into()) }
fn words(t: impl Into<SharedString>) -> Div { div().text_size(T::TX_DESC).line_height(relative(T::LH_DESC)).text_color(T::t2()).child(t.into()) }
fn labelled(t: &'static str, d: impl IntoElement) -> Div { div().flex().flex_col().min_w_0().child(div().mb(T::S_2).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t2()).child(t)).child(d) }
fn ring(radius: Pixels, gap: Pixels) -> Div { let o = -sizes::RING - gap; div().absolute().top(o).left(o).right(o).bottom(o).rounded(radius - o).border_2().border_color(T::accent()) }

impl Sheet {
    fn text(&self, id: Id, label: &'static str, e: &Entity<w::InputState>, cx: &App) -> Div {
        let why = self.why(id, cx);
        labelled(label, w::input(e).when(id == Id::Name, |i| i.font_family(T::MONO_DS)).when(!why.is_empty(), |i| i.border_color(T::bad())))
            .when(!why.is_empty(), |d| d.child(small(why, T::bad()).mt(T::S_2)))
    }
    fn tiles(&self, window: &Window, cx: &mut Context<Self>) -> Div {
        let (name, sub) = (self.typed(cx), &self.is.sub);
        let opts = [
            ("subdomain", "A name of its own", if sub.ok { format!("{}. Anything works there.", address("subdomain", &name, &sub.domain)) } else { sub.why.clone() }, !sub.ok),
            ("path", "A path here", format!("{}. For APIs and simple servers; a dev server may not load.", address("path", &name, "")), false),
        ];
        let keyed = w::looks::key_focused(&self.mode_at, window);
        labelled("Address", div().id("fwd-form-mode").flex().flex_col().gap(T::S_2).role(Role::RadioGroup).aria_label("Address").track_focus(&self.mode_at)
            .on_key_down(cx.listener(|s, e: &KeyDownEvent, window, cx| {
                let to = match e.keystroke.key.as_str() { "up" | "left" | "down" | "right" => if s.is.mode == "path" { "subdomain" } else { "path" }, "enter" => { cx.stop_propagation(); return s.answer(window, cx) } _ => return };
                cx.stop_propagation();
                s.set(Id::Mode, to, cx);
            }))
            .children(opts.into_iter().map(|(mode, title, desc, off)| {
                let on = self.is.mode == mode;
                div().id(mode).relative().min_w_0().flex().flex_col().justify_center().gap(T::S_05).min_h(sizes::TILE_MIN_H).py(T::S_2).px(T::S_3).rounded(T::R_CTL).border_1().role(Role::RadioButton).aria_label(title).aria_selected(on)
                    .border_color(if on { T::accent() } else { T::line_2() }).bg(if on { T::bg3() } else { T::bg2() })
                    .map(|d| if off { d.opacity(T::O_OFF) } else { d.cursor_pointer().hover(|d| d.bg(T::bg3())).on_click(cx.listener(move |s, _, _, cx| s.set(Id::Mode, mode, cx))) })
                    .when(keyed && on, |d| d.child(ring(T::R_CTL, px(0.))))
                    .child(w::find::mark(title)).child(div().text_size(T::TX).line_height(relative(1.3)).font_weight(T::W_500).text_color(T::t1()).child(title))
                    .child(div().text_size(T::TX_META).line_height(relative(1.4)).text_color(T::t2()).child(desc))
            })))
    }
    /// The shared select, which Tab reaches here and the arrows choose in.
    fn select(&self, window: &Window, cx: &mut Context<Self>) -> Stateful<Div> {
        let ids: Rc<Vec<String>> = Rc::new([String::new()].into_iter().chain(self.is.projects.iter().map(|p| p.0.clone())).collect());
        let labels = [SharedString::from("None")].into_iter().chain(self.is.projects.iter().map(|p| if p.1.is_empty() { p.0.clone() } else { p.1.clone() }.into())).collect();
        let on = ids.iter().position(|i| *i == self.is.project).unwrap_or(0);
        let (me, keys) = (cx.weak_entity(), ids.clone());
        let list = w::dropdown_of("fwd-form-project", labels, on, self.busy, true, move |i, _, cx| if let Some(v) = ids.get(i) { let _ = me.update(cx, |s, cx| s.set(Id::Project, v, cx)); });
        div().id("fwd-form-project-at").relative().role(Role::ComboBox).aria_label("Project").track_focus(&self.project_at)
            .on_key_down(cx.listener(move |s, e: &KeyDownEvent, window, cx| {
                let to = match e.keystroke.key.as_str() { "down" => (on + 1).min(keys.len() - 1), "up" => on.saturating_sub(1), "home" => 0, "end" => keys.len() - 1, "enter" => { cx.stop_propagation(); return s.answer(window, cx) } _ => return };
                cx.stop_propagation();
                s.set(Id::Project, &keys[to], cx);
            }))
            .when(w::looks::key_focused(&self.project_at, window), |d| d.child(ring(T::R_CTL, px(0.)))).child(list)
    }
    /// The whole row is the control: a press, or Space on it.
    fn check(&self, id: Id, name: &'static str, label: &'static str, desc: &'static str, on: bool, at: &FocusHandle, window: &Window, cx: &mut Context<Self>) -> Stateful<Div> {
        let why = self.why(id, cx);
        div().id(name).relative().flex().flex_col().rounded(T::R_CTL).cursor_pointer().role(Role::CheckBox).aria_label(label).aria_toggled(if on { Toggled::True } else { Toggled::False }).track_focus(at)
            .on_click(cx.listener(move |s, _, _, cx| s.set(id, if on { "false" } else { "true" }, cx)))
            .child(div().flex().items_center().gap(T::S_2)
                .child(div().relative().flex_none().when(w::looks::key_focused(at, window), |d| d.child(ring(T::R_KEY, sizes::RING))).child(w::check((name, 1usize), "", on, |_, _, _| {})))
                .child(w::find::mark(label)).child(div().min_w_0().text_size(T::TX_DESC).line_height(relative(1.5)).text_color(T::t2()).child(label)))
            // (Its reason takes the place of its line.)
            .map(|d| if !why.is_empty() { d.child(small(why, T::bad()).mt(T::S_2)) } else if desc.is_empty() { d } else { d.child(small(desc, T::t3()).mt(T::S_2).pl(T::CHECKBOX + T::S_2)) })
    }
}

impl Render for Sheet {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("services-forward-form");
        let f = &self.is;
        let mut parts: Vec<AnyElement> = vec![words(f.intro.unwrap_or(INTRO)).into_any_element()];
        if !f.alone {
            parts.push(if f.port != 0 { words(format!("Port on this machine: {}", f.port)).into_any_element() } else { self.text(Id::Port, "Port on this machine", &self.port, cx).into_any_element() });
            parts.push(self.text(Id::Name, if f.required { "Name" } else { "Name (optional)" }, &self.name, cx).into_any_element());
            parts.push(self.tiles(window, cx).into_any_element());
        }
        if f.alone || !f.projects.is_empty() {
            parts.push(labelled("Project", self.select(window, cx)).when(!f.alone, |d| d.child(small("Its outside collaborators can open it.", T::t3()).mt(T::S_2))).into_any_element());
        }
        if !f.alone {
            parts.push(self.check(Id::Public, "fwd-form-public", "Public", "Anyone with the address can open it, without signing in to Crundi.", f.public, &self.public_at, window, cx).into_any_element());
            if f.watch_too { parts.push(self.check(Id::Watch, "fwd-form-watch", "Warn me if it goes down", "", f.watch, &self.watch_at, window, cx).into_any_element()); }
        }
        let ok = if self.busy { w::busy("fwd-form-ok", f.ok, w::Kind::Primary, w::Ctl::Normal) } else {
            w::disabled(w::primary("fwd-form-ok", f.ok).when_some(f.icon.clone(), |b, i| b.icon(gpui_component::Icon::new(i))), self.waits(cx)).on_click(cx.listener(|s, _, window, cx| s.answer(window, cx)))
        };
        let foot = div().flex().flex_none().flex_wrap().justify_end().items_center().gap(T::S_2).pt(T::S_3).px(T::S_3)
            .child(w::disabled(w::button("fwd-form-no", "Cancel"), self.busy).track_focus(&self.no).on_click(|_, window, cx| window.defer(cx, w::modal_leave))).child(ok);
        // The title and the buttons stay in view; the fields between them scroll.
        div().id("fwd-form").flex().flex_col().w_full().min_h_0().max_h_full().pt(T::S_3).px(T::S_2).pb(T::S_4)
            .child(div().flex_none().px(T::S_3).py(T::S_1).text_size(T::TX_TITLE).font_weight(T::W_500).text_color(T::t1()).child(w::find::mark(f.title.clone())).child(f.title.clone()))
            .child(div().id("fwd-form-body").flex().flex_col().flex_1().min_h_0().overflow_y_scroll().gap(T::S_3).px(T::S_3).py(T::S_1).when(!self.alert.is_empty(), |d| d.child(w::alert_line(self.alert.clone()))).children(parts))
            .child(foot).focus_trap("fwd-form-trap", &self.trap)
    }
}

// ─── For the driver ───

/// The one that is open, or Null.
pub(super) fn props(cx: &App) -> Value {
    let Some(s) = LAST.with(|l| l.borrow().upgrade()).filter(|s| !s.read(cx).gone) else { return Value::Null };
    let s = s.read(cx);
    let id = |i: Id| s.why(i, cx);
    json!({ "title": s.is.title, "ok": s.is.ok, "busy": s.busy, "waits": s.waits(cx), "alert": s.alert.to_string(), "name": s.name.read(cx).value().to_string(), "port": if s.is.port != 0 { s.is.port.to_string() } else { s.port.read(cx).value().to_string() },
        "mode": s.is.mode, "address": address(s.is.mode, &s.typed(cx), &s.is.sub.domain), "public": s.is.public, "watch": s.is.watch, "project": s.is.project, "only": s.is.alone,
        "errors": { "name": id(Id::Name), "port": id(Id::Port), "public": id(Id::Public), "project": id(Id::Project) } })
}

/// Put `v` in one of its fields; "save" and "cancel" press its buttons.
pub(super) fn drive(what: &str, v: &str, window: &mut Window, cx: &mut App) {
    let Some(s) = LAST.with(|l| l.borrow().upgrade()).filter(|s| !s.read(cx).gone) else { return };
    match (what, Id::of(what)) {
        ("save", _) => s.update(cx, |s, cx| s.answer(window, cx)),
        ("cancel", _) => w::modal_leave(window, cx),
        (_, Some(id @ (Id::Name | Id::Port))) => {
            let e = if id == Id::Name { s.read(cx).name.clone() } else { s.read(cx).port.clone() };
            let v = v.to_string();
            e.update(cx, |e, cx| e.set_value(v, window, cx));
            s.update(cx, |s, cx| { s.forget(id); cx.notify() });
        }
        (_, Some(id)) => s.update(cx, |s, cx| s.set(id, v, cx)),
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[::core::prelude::v1::test]
    fn a_name_and_its_address() {
        assert_eq!((name_why("", false), name_why(" ", true)), ("", "A name is required"));
        for ok in ["a", "my-app1", " Shop ", &"a".repeat(32)] { assert_eq!(name_why(ok, true), "", "{ok}"); }
        for no in ["-app", "app-", "my app", "a_b", "é", &"a".repeat(33)] { assert!(!name_why(no, false).is_empty(), "{no}"); }
        assert_eq!(address("subdomain", " Shop", "example.com"), "shop.example.com");
        assert_eq!((address("path", "", ""), address("path", "shop", "")), ("/tunnel/myapp/".into(), "/tunnel/shop/".into()));
    }

    #[::core::prelude::v1::test]
    fn which_field_a_refusal_is_about() {
        assert_eq!(about("That name is taken", false), Some(Id::Name));
        assert_eq!(about("Port 80 is reserved", true), Some(Id::Name));
        assert_eq!((about("Bad port", true), about("Bad port", false), about("No", true)), (Some(Id::Port), None, None));
    }
}
