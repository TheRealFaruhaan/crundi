//! The Info tab (`crundi-info.js`, info.css): the machine now, this server,
//! what can be reclaimed, who else has access, the forwards, the server's log.
//!
//! `store` holds and asks; `rules` has the pure rules and the words; a module
//! a part draws it and does what its buttons do. Each part is a view of its
//! own that is drawn again only when what it shows changed (`crate::rows`),
//! so the machine's figures, every 2 s while someone looks, draw no list again.
//!
//! What is stood on elsewhere: the forms and what is shown once are
//! Homepool's (`sheet`, `once`), the forward's form is Services'.

mod card;
mod forwards;
mod invite;
mod now;
mod people;
mod reclaim;
mod rules;
mod sizes;
mod store;
#[cfg(test)]
mod tests;

use crate::{compat::AreaEvent, homepool::{once, sheet}, rows::Rows, services::kit};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{cell::Cell, rc::Rc};
use store::{Part, Store, PARTS};

const STEM: &str = "info";

/// The tab as it stands.
struct Screen {
    store: Entity<Store>,
    /// A view for each of `PARTS`.
    parts: Rows,
    /// How wide the page was drawn (two columns from `sizes::TWO_FROM`).
    wide: Rc<Cell<Pixels>>,
    _sub: Subscription,
}

impl Screen {
    fn new(store: Entity<Store>, window: &Window, cx: &mut Context<Self>) -> Self {
        let sub = cx.subscribe(&store, |s: &mut Screen, _, of: &Part, cx| match PARTS.iter().position(|p| p == of) { Some(i) => s.parts.changed_one(i, cx), None => cx.notify() });
        let st = store.clone();
        let parts = Rows::new(PARTS.len(), move |i, window, cx| st.update(cx, |s, cx| part(PARTS[i], s, window, cx)), cx);
        Screen { store, parts, wide: Rc::new(Cell::new(window.viewport_size().width)), _sub: sub }
    }
}

/// A small tag after a name.
fn tag(t: impl Into<SharedString>) -> Div { w::tag(t, "") }
fn ghost(id: &'static str, label: &'static str, f: impl Fn(&mut Window, &mut App) + 'static) -> gpui_component::button::Button { w::small_button(id, label, None, w::Kind::Ghost).on_click(move |_, window, cx| f(window, cx)) }

/// One part: its head and what is in it.
fn part(p: Part, s: &Store, window: &mut Window, cx: &mut Context<Store>) -> AnyElement {
    let (key, title) = match p { Part::Now => ("info-now", "Now"), Part::Server => ("info-server", "This server"), Part::Reclaim => ("info-reclaim", "Reclaim space"), Part::People => ("info-people", "Collaborators"), Part::Forwards => ("info-forwards", "Forwards"), Part::Log => ("info-log", "Log"), Part::Page => return div().into_any_element() };
    crundi_core::driver::rendered("info");
    let head = w::sect(key, title);
    let head = match p {
        Part::Reclaim => match &s.tasks.is { Some((total, _)) if !total.is_empty() => head.right(total.clone()), _ => head },
        Part::People => {
            let ok = s.people.is.as_ref().is_some_and(|p| p.1.ok);
            let b = w::disabled(ghost("info-invite", "Invite someone", invite::open), !ok);
            head.right(w::tip(div().id("invite"), if ok || s.people.is.is_none() { "" } else { "Set up the sandbox first" }).child(b))
        }
        Part::Forwards => head.right(ghost("info-forward-add", "Add", forwards::add)),
        Part::Log => head.right(ghost("info-log-open", "Open", |window, cx| store::full(true, window, cx)).track_focus(&s.open_log)),
        _ => head,
    };
    let waits = |none: bool, why: bool| (none && !why).then(|| div().flex().justify_center().py(T::S_6).child(w::spinner(T::SPIN)).into_any_element());
    let body: Vec<AnyElement> = match p {
        Part::Now => vec![now::view(s)],
        Part::Server => vec![w::list_card().block(w::kv("info-facts", s.facts.iter().map(fact))).into_any_element()],
        Part::Reclaim => waits(s.tasks.is.is_none(), s.tasks.why.is_some()).into_iter().chain(reclaim::view(s)).collect(),
        Part::People => waits(s.people.is.is_none(), s.people.why.is_some()).into_iter().chain(people::view(s, window, cx)).collect(),
        Part::Forwards => waits(s.forwards.is.is_none(), s.forwards.why.is_some()).into_iter().chain(forwards::view(s, window, cx)).collect(),
        _ => vec![w::output_box(&s.log).into_any_element()],
    };
    div().w_full().min_w_0().flex().flex_col().child(head).child(div().flex().flex_col().gap(T::S_2).min_w_0().children(body)).into_any_element()
}

fn fact(f: &rules::Fact) -> w::kv::Kv {
    let r = w::kv_row(f.k.clone(), f.v.clone()).tip(f.tip);
    let r = if f.words { r.words() } else { r };
    let r = if f.link { r.href(f.v.clone()) } else { r };
    match &f.copy { Some(c) => r.copy_of(c.clone()), None => r }
}

impl Render for Screen {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("info");
        let _ = self.parts.take_grew();
        let s = self.store.read(cx);
        let page = if let Some(log) = &s.wide {
            let back = |window: &mut Window, cx: &mut App| store::full(false, window, cx);
            w::view_page("info-log-page").bar(w::page_bar().child(w::crumbs("info-crumbs", None, vec![w::crumb("Info", back).tip("Back to Info"), w::crumb_here("Server log")]))).back(back).alone(true)
                .body(div().flex().flex_1().min_w_0().min_h_0().p(T::S_3).child(w::output_box(log).fill()))
        } else {
            let el = |p: Part| self.parts.el(PARTS.iter().position(|x| *x == p).unwrap_or(0));
            let side = |l: &[Part]| div().flex().flex_col().flex_1().min_w_0().gap(T::S_6).children(l.iter().map(|p| el(*p)));
            // One column as wide as the page (the web's .ds-page--wide lifts .inf-col's 880); two at most WIDE together.
            let two = self.wide.get() >= sizes::TWO_FROM;
            let col = if two { div().flex().items_start().gap(T::S_6).max_w(sizes::WIDE).child(side(&[Part::Now, Part::Log])).child(side(&[Part::Server, Part::Reclaim, Part::People, Part::Forwards])) } else { div().flex().child(side(&PARTS)) };
            let page = w::view_page("info-page").wide().scroll(&s.scroll).bar(w::page_bar().child(w::bar_meta(vec![vec![s.up.as_str().into()]]))).section(col.w_full().mx_auto());
            if s.online { page } else { page.notice(w::failed("info-offline", "Not connected to the server: these figures may be out of date.", Some(w::act(|_, cx| store::load(cx))))) }
        };
        let (was, me) = (self.wide.clone(), cx.entity_id());
        div().relative().size_full().when_some(s.watch.as_ref(), |d, w| d.child(w.mark()))
            .child(canvas(move |b, _, cx| { let two = |w: Pixels| w >= sizes::TWO_FROM; if two(was.replace(b.size.width)) != two(b.size.width) { cx.defer(move |cx| cx.notify(me)); } }, |_, _, _, _| {}).absolute().inset_0())
            .child(page)
    }
}

/// A question. `names`: what goes with it, listed.
struct Ask { title: String, words: String, names: Vec<String>, ok: &'static str, danger: bool }
type Answer = Box<dyn FnOnce(Result<Value, String>, &mut App)>;
/// Asked; its yes does `work`, and the question stays and says why when that is refused.
fn ask(q: Ask, work: impl Fn(&mut App, Answer) + 'static, then: impl Fn(&Value, &mut App) + 'static, window: &mut Window, cx: &mut App) {
    let f = w::form::Form { title: q.title.into(), intro: q.words.into(), ok: q.ok.into(), danger: q.danger, lose: q.names.into_iter().map(|n| w::form::Lose::file("", n, 0, 0)).collect(), ..Default::default() };
    let then = Rc::new(then);
    w::form(window, cx, f, move |_, reply, _, cx| {
        let then = then.clone();
        work(cx, Box::new(move |r, cx| match r { Ok(v) => { kit::with_window(cx, |window, cx| reply.done(window, cx)); then(&v, cx); } Err(e) => reply.refused(e, None, cx) }));
    }, |_, _, _| {});
}

// ─── The registry ───

pub fn view(tab: &str, window: &mut Window, cx: &mut App) -> Option<AnyView> {
    if tab != STEM { return None; }
    let e = store::ent(cx);
    let watch = w::watch(store::EVERY, window, cx, |asked, cx| store::poll(Some(asked), cx));
    store::quiet(cx, |s| s.watch = Some(watch));
    Some(cx.new(|cx| Screen::new(e, window, cx)).into())
}

pub fn on_event(e: &AreaEvent, cx: &mut App) {
    match e {
        AreaEvent::State(v) => match v.get("services").and_then(Value::as_array) { Some(l) => store::services(l.clone(), cx), None => store::sync(cx) },
        AreaEvent::Ws("server-log", m) => store::line(m, cx),
        AreaEvent::Connected(on) => { store::sync(cx); if *on && store::read(cx, |s| s.shown) { store::load(cx); } }
        _ => {}
    }
}
pub fn on_project(_alias: &str, cx: &mut App) { store::sync(cx); }
pub fn on_signed_in(cx: &mut App) { store::sync(cx); if store::read(cx, |s| s.shown) { store::load(cx); } }
pub fn on_signed_out(cx: &mut App) { store::forget(cx); once::shut(cx); sheet::shut(cx); }
pub fn on_tab(tab: &str, cx: &mut App) { store::show(tab == STEM, cx); }

// ─── The driver ───

fn act(action: &str, arg: &str, window: &mut Window, cx: &mut App) {
    match action {
        "load" => store::load(cx),
        "open-url" => { kit::open_url(cx, arg); }
        "copy-logs" => { let t = store::read(cx, |s| s.log.clone()).read(cx).buf().text(false); w::copy_text(t, "", cx) }
        "log-open" => store::full(true, window, cx),
        "log-back" => store::full(false, window, cx),
        "maint-run" => reclaim::clear(arg, window, cx),
        "inv-open" => invite::open(window, cx),
        // A project of the open form, chosen or not.
        "inv-project" => { let mut on = sheet::picked(sheet::props(cx)["values"]["projects"].as_str().unwrap_or("")); if let Some(i) = on.iter().position(|x| x == arg) { on.remove(i); } else { on.push(arg.into()); } sheet::drive("projects", &on.join("\n"), window, cx); }
        // The form's Create access, and the Git question's two buttons.
        "collab-create" => { sheet::drive("ok", "", window, cx); }
        "git-go" | "git-cancel" => { w::ask_answer(action == "git-go", None, window, cx); }
        "collab-sandbox-setup" => people::set_up(window, cx),
        "collab-domain-remove" => if let Some((id, host)) = arg.split_once('\n') { people::drop_site(id, host, cx) },
        "collab-unrevoke" => people::do_it(arg, "restore", window, cx),
        "collab-merge-owner" => people::do_it(arg, "merge", window, cx),
        "collab-reset-usage" => people::do_it(arg, "reset", window, cx),
        // collab-{reissue,limit,extend,revoke,remove} <a grant's id>.
        a if a.starts_with("collab-") => people::do_it(arg, &a["collab-".len()..], window, cx),
        "forward-add" => forwards::add(window, cx),
        // forward-{open,copy,watch,project,remove} <its name>.
        a if a.starts_with("forward-") => forwards::do_it(arg, &a["forward-".len()..], window, cx),
        // "copy" for all of it, or a row's name.
        "cred-copy" => { once::drive(if arg == "all" { "copy" } else { arg }, window, cx); }
        "cred-close" => { once::drive("done", window, cx); }
        _ => {}
    }
}

pub fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let a = |i: usize| args.get(i).map(|s| s.as_str()).unwrap_or("");
    match name.strip_prefix("info-")? {
        // An action and what it is about: a press on its button.
        "act" => act(a(0), a(1), window, cx),
        // A field of the open form and what goes in it; ok, cancel.
        "field" => return Some(json!({ "ok": sheet::drive(a(0), a(1), window, cx) })),
        // A line of the log, as the server sends one: its words, its level.
        "log" => store::line(&json!({ "time": rules::now_ms(), "level": if a(1).is_empty() { "info" } else { a(1) }, "text": a(0) }), cx),
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

/// The driver's view of this screen.
pub fn props(_window: &mut Window, cx: &mut App) -> Value {
    let (sheet, cred) = (sheet::props(cx), once::props(cx));
    let modal = !sheet.is_null() || !cred.is_null();
    let e = store::ent(cx);
    let s = e.read(cx);
    fn state<T>(g: &store::Got<T>) -> &'static str { match (&g.is, &g.why) { (Some(_), _) => "data", (_, None) => "loading", (_, Some(w::LoadError::Missing)) => "missing", _ => "error" } }
    let (tasks, people, groups) = (s.tasks.is.as_ref(), s.people.is.as_ref(), s.forwards.is.as_ref());
    json!({
        "shown": s.shown, "polling": s.shown && s.watch.is_some(), "online": s.online, "up": s.up,
        "project": s.project.as_ref().map(|p| json!({ "alias": p.alias, "name": p.name, "path": p.path })),
        "sys": { "ready": s.ready(), "tiles": s.tiles.iter().map(|t| json!({ "key": t.key, "label": t.label, "value": t.value, "of": t.of, "cores": t.cores.len(),
            "chart": match &t.chart { rules::Chart::Meter(x, tone) => json!([x, tone]), rules::Chart::Lines(l) => json!(l.iter().map(|l| l.values.len()).collect::<Vec<_>>()) } })).collect::<Vec<_>>() },
        "facts": s.facts.iter().map(|f| json!([f.k, f.v, f.copy])).collect::<Vec<_>>(), "tunnel": !s.no_tunnel(),
        "maint": { "state": state(&s.tasks), "total": tasks.map(|t| &t.0), "tasks": tasks.map(|t| t.1.iter().map(|t| json!({ "id": t.id, "label": t.label, "size": t.size, "enabled": t.has, "under": t.under, "root": t.root })).collect::<Vec<_>>()) },
        "collab": { "state": state(&s.people), "sandboxOk": people.is_some_and(|p| p.1.ok), "sandbox": people.map(|p| &p.1.words), "people": people.map(|p| p.0.iter().map(|p| json!({ "id": p.id, "name": p.name, "sub": p.sub, "sites": p.sites,
            "grants": p.grants.iter().map(|g| json!({ "id": g.id, "project": s.project_name(&g.project), "branch": g.branch, "left": g.left, "revoked": g.revoked })).collect::<Vec<_>>() })).collect::<Vec<_>>()) },
        "forwards": { "state": state(&s.forwards), "groups": groups.map(|g| g.iter().map(|g| json!({ "title": g.title, "rows": g.rows.iter().map(|f| json!({ "host": f.host, "url": f.url, "dot": f.dot, "sub": f.sub(&if f.project.is_empty() { String::new() } else { s.project_name(&f.project) }), "public": f.public, "watch": f.watch, "ctr": f.ctr })).collect::<Vec<_>>() })).collect::<Vec<_>>()) },
        "logs": s.lines.len(), "lastLog": s.lines.last().map(|l| &l.0), "logsLoading": !s.log_read, "full": s.wide.is_some(), "wide": s.scroll.bounds().size.width >= sizes::TWO_FROM,
        "sheet": sheet, "cred": cred, "modal": modal,
    })
}
