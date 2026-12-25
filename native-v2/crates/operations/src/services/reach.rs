//! How a service is reached from outside: its port, and one of four ways, off,
//! a tunnel, a name of its own or a path here. The new address is there before
//! the old one goes (H12): refused, the service keeps the one it has.

use super::{choice::{choice, Item}, forward_form, forwards::{ask_remove, drop_it, watch_it}, kit, rules::*, store::{self, Store, Until}};
use crundi_core::api::{Api, ApiError, ApiResult};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};

pub const NO_PORT: &str = "Give a port, 1 to 65535";
const TUNNEL_ASKED: &str = "Sent to the owner to approve: a tunnel is public, so it needs their OK.";

fn tunnel_path(key: &str) -> String { format!("/api/services/{}/tunnel", kit::enc(key)) }

// ─── One way for another, off the UI thread ───

/// How a service is reached now: what a change must take down, or put back.
#[derive(Clone, Debug, Default)]
pub struct Standing { pub key: String, pub port: i64, pub tunnel: bool, pub fwd: Option<Fwd> }

impl Standing {
    pub fn of(s: &Store, key: &str) -> Option<Standing> { s.svc(key).map(|x| Standing { key: x.key.clone(), port: x.port, tunnel: x.tunnel, fwd: reach(x, &s.forwards).fwd }) }
}

/// A forward asked for: the server's answer, or why not; and what went wrong
/// beside it, to be said too.
#[derive(Debug, Default)]
pub struct Sent { pub answer: Value, pub refused: Option<String>, pub said: Vec<String>, /** Waiting for the owner, the old address that was put back (an older server). */ pub kept: Option<String> }

/// The ways that are, taken down (`clearRoutes`).
fn clear(api: &Api, at: &Standing, fwd: Option<&Fwd>) -> ApiResult<()> {
    if let Some(f) = fwd { drop_it(api, &f.host)?; }
    if at.tunnel { kit::meant(api.post(&tunnel_path(&at.key), &json!({ "enabled": false, "port": at.port })))?; }
    Ok(())
}

/// The forward that was, made again after a refused change: its name, its way,
/// who may open it, and its watch.
fn put_back(api: &Api, f: &Fwd) -> ApiResult<()> {
    kit::meant(api.post("/api/forwards", &json!({ "name": f.host, "port": f.port, "mode": f.mode, "public": f.public, "project": f.project, "description": f.description })))?;
    if f.watch { watch_it(api, &f.host)?; }
    Ok(())
}

/// What the server and the one who asks allow a move: the server changes an
/// address of the same name in one step (`forward-replace`), and whether an
/// outside collaborator asks (a public address waits for the owner).
#[derive(Clone, Copy, Debug, Default)]
pub struct How { pub replace: bool, pub guest: bool }

/// The words when an older server would have to take a public address down
/// while the owner decides on its new one.
pub fn would_drop(name: &str) -> String { format!("This server would take {name} down until the owner answers. Give the new address another name.") }

/// A forward, made; a service's takes the place of the way it has. A working
/// address is never taken down for the new one: of the same name, a server
/// with `forward-replace` changes it in one step (`replace`), and refused or
/// waiting for the owner the old one still stands; another name is made
/// first and the old one goes after. An older server holds one of a name, so
/// there it goes first and comes back when the new one is refused or waits;
/// a collaborator's public address, there, is not taken down at all.
pub fn send(api: &Api, at: Option<&Standing>, body: &Value, watch: bool, how: How) -> ApiResult<Sent> {
    let name = kit::s(body, "name");
    let had = at.and_then(|a| a.fwd.as_ref());
    let same = had.filter(|f| f.host == name);
    let mut out = Sent::default();
    let ended = |e: ApiError| if matches!(e, ApiError::SignedOut) { Err(e) } else { Ok(kit::why(&e)) };
    let mut body = body.clone();
    if let Some(f) = had.filter(|f| !f.description.is_empty() && body.get("description").is_none()) { body["description"] = json!(f.description); }
    // Taken down first only on an older server, and never where it would stay down.
    let first = same.filter(|_| !how.replace);
    if let Some(f) = first && how.guest && f.public && kit::t(&body, "public") { out.refused = Some(would_drop(&f.host)); return Ok(out); }
    if same.is_some() && how.replace { body["replace"] = json!(true); }
    if let Some(f) = first && let Err(e) = drop_it(api, &f.host) { out.refused = Some(ended(e)?); return Ok(out); }
    match kit::meant(api.post("/api/forwards", &body)) {
        Err(e) => {
            out.refused = Some(ended(e)?);
            if let Some(f) = first && let Err(e) = put_back(api, f) { out.said.push(format!("Could not put {} back: {}", f.host, ended(e)?)); }
            return Ok(out);
        }
        Ok(v) => out.answer = v,
    }
    if kit::waits(&out.answer) {
        // Waiting for the owner: the old one stands meanwhile (put back on an older server).
        if let Some(f) = first {
            match put_back(api, f) { Ok(()) => out.kept = Some(f.host.clone()), Err(e) => out.said.push(format!("Could not put {} back: {}", f.host, ended(e)?)) }
        }
        return Ok(out);
    }
    let host = out.answer.pointer("/forward/host").and_then(Value::as_str).unwrap_or(&name).to_string();
    if let Some(at) = at && let Err(e) = clear(api, at, had.filter(|f| f.host != host)) { out.said.push(ended(e)?); }
    // A watch that was on the old one goes with it to the new.
    if (watch || had.is_some_and(|f| f.watch)) && !host.is_empty() && let Err(e) = watch_it(api, &host) {
        out.said.push(format!("Added, but it could not be watched: {}. Try \"Warn me if it goes down\" in its menu.", ended(e)?));
    }
    Ok(out)
}

// ─── A choice of the four ───

/// Off asks when it takes a forward; a tunnel is asked for at once; a name of
/// its own and a path are given their name first. Nothing happens to the one
/// that is on, but a tunnel that failed is started again.
pub fn expose(key: &str, mode: &str, window: &mut Window, cx: &mut App) {
    let Some((x, now, at)) = store::read(cx, |s| s.svc(key).filter(|x| s.may_edit(x)).map(|x| (x.clone(), reach(x, &s.forwards), Standing::of(s, key).unwrap_or_default()))) else { return };
    if x.port == 0 { return kit::err(cx, "Set a port first"); }
    let mode = MODES.iter().copied().find(|m| *m == mode).unwrap_or("off");
    match mode {
        "subdomain" | "path" => forward_form::open(forward_form::Opts { port: x.port as u16, service: Some(forward_form::Service { key: key.into(), mode }), ..Default::default() }, done(key), window, cx),
        "off" if now.mode.is_empty() => {}
        "off" => match &now.fwd {
            Some(f) => ask_remove(&f.host, window, cx),
            None => run(cx, move |api| clear(api, &at, None).map(|_| Value::Null), |_, cx| kit::ok(cx, "No longer reachable from outside")),
        },
        _ if now.mode == "tunnel" && x.tunnel_status != "error" => {}
        _ => {
            let key = key.to_string();
            run(cx, move |api| {
                let v = kit::meant(api.post(&tunnel_path(&at.key), &json!({ "enabled": true, "port": at.port })))?;
                if let Some(f) = at.fwd.as_ref().filter(|_| !kit::waits(&v)) { drop_it(api, &f.host)?; }
                Ok(v)
            }, move |v, cx| if kit::waits(&v) { store::note(TUNNEL_ASKED, Until::Tunnel { key }, cx) } else { kit::ok(cx, "Starting a tunnel") });
        }
    }
}

/// One change, then the list again.
fn run(cx: &mut App, work: impl FnOnce(&Api) -> ApiResult + Send + 'static, done: impl FnOnce(Value, &mut App) + 'static) {
    kit::go(cx, work, move |r, cx| {
        match r { Ok(v) => done(v, cx), Err(e) => kit::err(cx, &kit::why(&e)) }
        store::load(cx);
    });
}

/// The line while the owner is asked for a public address; `kept`: the old
/// one an older server had to take down and was given back.
pub fn owner_asked(kept: Option<&str>) -> String {
    match kept {
        Some(old) => format!("Sent to the owner to approve. {old} stays as it is; if this server then says the name is in use, ask again with another name."),
        None => "Sent to the owner to approve: a public address needs their OK.".into(),
    }
}

/// A service's address was named: said, or a line until the owner answers.
fn done(_key: &str) -> forward_form::Done {
    std::rc::Rc::new(move |d, cx| {
        if d.pending { store::note(owner_asked(d.kept.as_deref()), Until::Public { host: d.host.clone(), mode: d.mode.clone(), port: d.port }, cx); }
        else { kit::ok(cx, &format!("Reachable at {}", d.url)); }
        store::load(cx);
    })
}

// ─── The port ───

pub fn ask_port(key: &str, window: &mut Window, cx: &mut App) {
    let Some(x) = store::read(cx, |s| s.svc(key).cloned()) else { return };
    let f = w::form::Form {
        title: format!("Port of {}", x.name).into(),
        intro: "The local port it listens on, to reach it from outside. Leave it empty to clear it, which also takes the tunnel down.".into(),
        fields: vec![w::form::FormField::new("port", "Port", if x.port != 0 { x.port.to_string() } else { String::new() })],
        ok: "Save".into(),
        ..Default::default()
    };
    let key = x.key;
    w::form(window, cx, f, move |v, reply, _, cx| {
        let Some(port) = super::register::port(v.first().map_or("", |v| &v.1)) else { return reply.refused(NO_PORT, Some("port"), cx) };
        let (path, key) = (tunnel_path(&key), key.clone());
        kit::go(cx, move |api| kit::meant(api.post(&path, &json!({ "port": port }))), move |r, cx| {
            match r {
                Err(e) => return reply.refused(kit::why(&e), None, cx),
                // Another port for a tunnel that is on is the owner's to allow.
                Ok(v) if kit::waits(&v) => store::note(TUNNEL_ASKED, Until::Port { key, port: port as i64 }, cx),
                Ok(_) => kit::ok(cx, &if port > 0 { format!("Port set to {port}") } else { "Port cleared".into() }),
            }
            kit::with_window(cx, |window, cx| reply.done(window, cx));
            store::load(cx);
        });
    }, |_, _, _| {});
}

// ─── On the page ───

const NEEDS_DOMAIN: &str = "Needs a domain: set TLS_DOMAIN or FORWARD_DOMAIN";

fn what_it_is(mode: &str, sub: &Sub) -> String {
    let words = match mode {
        "tunnel" => "A cloudflared process with a random trycloudflare.com address.".into(),
        "subdomain" => format!("name.{}, served by this server on its own certificate.", if sub.domain.is_empty() { "your domain" } else { &sub.domain }),
        "path" => "A path on this server: /tunnel/name/.".into(),
        _ => "Not reachable from outside.".to_string(),
    };
    if sub.ok { words } else { format!("{words} Subdomain needs a domain: set TLS_DOMAIN or FORWARD_DOMAIN.") }
}

/// "Reach it from outside": the port, the four ways with a line of what the
/// chosen one is, and the address.
pub fn section(s: &Store, x: &Svc, keys: &[FocusHandle], window: &Window) -> AnyElement {
    let (now, may, sub) = (reach(x, &s.forwards), s.may_edit(x), subdomain(s.options.as_ref()));
    let k = x.key.clone();
    let mut port = w::set_row("services-port", "Port");
    if x.port == 0 { port = port.desc("The local port it listens on. Set it to reach the service from outside."); }
    let set = may.then(|| w::small_button("services-port-set", if x.port != 0 { "Change" } else { "Set port" }, None, w::Kind::Default).on_click(move |_, window, cx| ask_port(&k, window, cx)));
    // (The row's own value is not mono.)
    port = port.control(div().flex().items_center().gap(T::S_2).when(x.port != 0, |d| d.child(div().font_family(T::MONO_DS).text_color(T::t2()).child(x.port.to_string()))).children(set));
    let mut card = w::list_card().row(port);
    if x.port != 0 && (may || !now.mode.is_empty()) {
        let on = MODES.iter().position(|m| *m == now.mode).unwrap_or(0);
        let items = ["Off", "Tunnel", "Subdomain", "Path"].into_iter().enumerate().map(|(i, l)| Item { label: l.into(), off: !may || (i == 2 && !sub.ok), tip: if i == 2 && !sub.ok { NEEDS_DOMAIN.into() } else { "".into() } }).collect();
        let k = x.key.clone();
        card = card.row(w::set_row("services-how", "How").desc(what_it_is(now.mode, &sub)).stack()
            .control(choice("services-expose", "How", items, on, keys, move |i, window, cx| expose(&k, MODES[i], window, cx), window)));
    }
    if !now.url.is_empty() { card = card.block(address(&now, may)); }
    else if !now.words.is_empty() && x.port != 0 { card = card.block(super::page::fact("services-address", "Address", div().text_color(T::t3()).child(now.words), None, "")); }
    super::page::titled(w::sect("services-reach", "Reach it from outside"), card).into_any_element()
}

/// The address: a link in the person's browser, "public", Copy and its end.
fn address(now: &Reach, may: bool) -> AnyElement {
    let (url, u2) = (now.url.clone(), now.url.clone());
    let link = div().id("services-link").min_w_0().rounded(T::R_KEY).role(Role::Link).aria_label(url.clone()).font_family(T::MONO_DS).text_color(T::t1()).border_b_1().border_color(T::line_2())
        .cursor_pointer().tab_index(0).hover(|s| s.border_color(T::t2())).focus_visible(|s| s.bg(T::bg2()).shadow(w::looks::ring(T::bg2())))
        .on_click(move |_, _, cx| store::open_url(&url, cx)).child(w::find::mark(now.url.clone())).child(now.url.clone());
    let value = div().flex().flex_wrap().items_center().gap(T::S_2).child(link)
        .when(now.public, |d| d.child(w::tip(div().id("services-public").ml(T::S_1).child(w::tag("public", "").font_family(T::SANS)), "Reachable without signing in to Crundi")));
    let gone = now.fwd.as_ref().filter(|_| may).map(|f| { let h = f.host.clone(); w::row_icon_button("services-fwd-rm", IconName::Trash, "Remove this forward").on_click(move |_, window, cx| ask_remove(&h, window, cx)) });
    let tools = div().flex().items_center().gap(T::S_05).child(w::copy_button("services-copy-url", "Copy the address", move |cx| kit::full_url(cx, &u2))).children(gone);
    super::page::fact("services-address", "Address", value, Some(tools.into_any_element()), "").into_any_element()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[::core::prelude::v1::test]
    fn a_line_of_what_each_is() {
        let no = Sub::default();
        let yes = Sub { ok: true, domain: "example.com".into(), why: String::new() };
        assert_eq!(what_it_is("", &yes), "Not reachable from outside.");
        assert_eq!(what_it_is("subdomain", &yes), "name.example.com, served by this server on its own certificate.");
        assert_eq!(what_it_is("path", &no), "A path on this server: /tunnel/name/. Subdomain needs a domain: set TLS_DOMAIN or FORWARD_DOMAIN.");
    }
}
