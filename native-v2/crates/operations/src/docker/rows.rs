//! What the lists share (`row`, `chip`): a row with its chips beside it where
//! there is room and its "…", the containers a thing is used by, a question
//! asked before something is taken away.

use super::{fmt, kit::{self, s as ss, strs}, sizes, store::{self, V}};
use crundi_core::api::{Api, ApiResult};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::Value;

/// A port, a forward, a container.
#[derive(Clone, PartialEq, Debug)]
pub struct Chip { pub text: String, pub tip: String, pub to: To }
#[derive(Clone, PartialEq, Debug)]
pub enum To { Nowhere, Url(String), Container(String) }

impl Chip {
    pub fn port(p: &Value) -> Chip { let t = fmt::port_text(p); Chip { tip: format!("Port {t}"), text: t, to: To::Nowhere } }
    pub fn forward(f: &Value) -> Chip {
        let (host, url) = (ss(f, "host"), ss(f, "url"));
        Chip { text: host, tip: format!("Forward: {url}{}", if kit::t(f, "public") { " (public)" } else { "" }), to: To::Url(url) }
    }
    pub fn container(name: &str) -> Chip { Chip { text: name.into(), tip: format!("Open {name}"), to: To::Container(name.into()) } }
}

/// The containers a thing is used by: three, then how many more.
pub fn used_by(x: &Value) -> Vec<Chip> {
    let names = strs(x, "usedBy");
    let mut out: Vec<Chip> = names.iter().take(3).map(|n| Chip::container(n)).collect();
    if names.len() > 3 { out.push(Chip { text: format!("+{}", names.len() - 3), tip: names[3..].join(", "), to: To::Nowhere }); }
    out
}

/// `back`: the row's own keys, which a page opened from the chip gives back.
pub fn chip(i: usize, c: Chip, back: Option<FocusHandle>) -> Stateful<Div> {
    let go = c.to != To::Nowhere;
    let to = c.to.clone();
    // (`.ds-tag`; "+2" never shrinks.)
    let d = div().id(("chip", i)).flex().items_center().gap(T::S_1).h(sizes::CHIP_H).max_w(sizes::CHIP_MAX_W).px(T::S_1).rounded(T::R_KEY).border_1().border_color(T::line_2()).overflow_hidden()
        .text_color(T::t2()).text_size(T::TX_SMALL).font_weight(T::W_500).font_family(T::MONO_DS).line_height(relative(1.))
        .map(|d| if c.text.starts_with('+') { d.flex_none() } else { d.flex_shrink(1.).min_w_0() });
    w::tip(d, c.tip).aria_label(c.text.clone())
        .when(matches!(c.to, To::Url(_)), |d| d.child(div().flex_none().flex().child(w::ico(Ico::ExternalLink, sizes::CHIP_ICON))))
        .child(div().min_w_0().truncate().child(c.text))
        .when(go, |d| d.cursor_pointer().tab_index(0).role(if matches!(to, To::Url(_)) { Role::Link } else { Role::Button })
            .hover(|d| d.bg(T::bg3()).text_color(T::t1())).active(|d| d.bg(T::bg3())).focus_visible(|d| d.border_color(T::accent()))
            .on_click(move |_, window, cx| {
                cx.stop_propagation();
                match &to {
                    To::Url(u) => store::open_url(u, cx),
                    To::Container(n) => { if let Some(b) = &back { b.focus(window, cx); } super::detail::open(n, window, cx) }
                    To::Nowhere => {}
                }
            }))
}

/// A row, its chips and its "…". `col`: the chips stand in the containers'
/// column, so CPU and memory line up whatever each row publishes.
pub fn line(v: V, key: &str, row: w::LRow, chips: Vec<Chip>, col: bool, m: w::RowMenu, window: &mut Window, cx: &mut App) -> AnyElement {
    crundi_core::driver::rendered("ops-row");
    let wide = store::read(cx, |s| s.wide(sizes::COLS_FROM));
    let keys = store::from(v, cx, |h| h.keys.get(key).cloned());
    let row = match &keys { Some(k) => row.keys(k), None => row };
    let has = !chips.is_empty();
    let group = div().flex().items_center().gap(T::S_1).min_w_0().children(chips.into_iter().enumerate().map(|(i, c)| chip(i, c, keys.clone())));
    let head = div().flex().items_center().gap(T::S_2).w_full().min_w_0().child(div().flex_1().min_w_0().child(row));
    let more = div().flex_none().mr(T::S_1).child(m.button(window, cx));
    // The hover's fill goes across the chips and the "…" too (the web's `.dk-row:hover`), not the name's part alone.
    let all = div().id(ElementId::Name(format!("docker-row-{key}").into())).w_full().min_w_0().rounded(T::R_CTL).hover(|s| s.bg(T::bg2()));
    let all = if wide {
        let group = if col { group.flex_none().w(sizes::CHIPS_W).justify_end() } else { group.flex_none().max_w(relative(sizes::CHIPS_SHARE)) };
        all.child(head.when(has || col, |d| d.child(group.overflow_hidden())).child(more))
    } else {
        all.child(head.child(more)).when(has, |d| d.child(group.flex_wrap().pt_0().pb(T::S_2).pl(sizes::CHIPS_IN).pr(T::S_3)))
    };
    m.on(all, window, cx).into_any_element()
}

/// A row's menu, and its "…".
pub fn menu(v: V, key: &str, name: &str, rows: impl Fn(&mut App) -> Vec<w::MenuRow> + 'static, then: impl Fn(String, &mut Window, &mut App) + 'static) -> w::RowMenu {
    w::row_menu(ElementId::Name(format!("docker-{}-{key}", v.key()).into()), name, rows, then).tip(format!("More for {name}"))
}

/// "Open <container>" for each that uses it: eight, then how many more.
pub fn open_rows(names: &[String]) -> Vec<w::MenuRow> {
    let mut out: Vec<w::MenuRow> = names.iter().take(8).map(|n| w::MenuRow::item(format!("open:{n}"), format!("Open {n}")).icon(IconName::Container)).collect();
    if names.len() > 8 { out.push(w::MenuRow::item("more", format!("and {} more", names.len() - 8)).off(true)); }
    out
}
/// A menu's "open:<container>" and "url:<address>". True when it was one.
pub fn opened(id: &str, window: &mut Window, cx: &mut App) -> bool {
    if let Some(n) = id.strip_prefix("open:") { super::detail::open(n, window, cx); return true; }
    if let Some(u) = id.strip_prefix("url:") { store::open_url(u, cx); return true; }
    false
}

/// The shared form; what had the keys has them again after it.
pub fn form(window: &mut Window, cx: &mut App, f: w::form::Form, submit: impl Fn(Vec<(String, String)>, w::form::FormReply, &mut Window, &mut App) + 'static) {
    let back = window.focused(cx);
    w::form(window, cx, f, submit, move |_, window, cx| if let Some(b) = &back { super::detail::home(b, window, cx); });
}

/// Asked first, with what it means. Refused, the question says why and stays.
pub fn ask(title: String, body: impl Into<SharedString>, ok: &'static str, window: &mut Window, cx: &mut App, work: impl Fn(&Api) -> ApiResult + Clone + Send + 'static, done: impl Fn(Value, &mut App) + Clone + 'static) {
    let f = w::form::Form { title: title.into(), intro: body.into(), ok: ok.into(), danger: true, ..Default::default() };
    form(window, cx, f, move |_, reply, _, cx| {
        let (work, done) = (work.clone(), done.clone());
        kit::go(cx, move |api| kit::meant(work(api)), move |r, cx| match r {
            Ok(v) => { kit::with_window(cx, |window, cx| reply.done(window, cx)); done(v, cx); }
            Err(e) => reply.refused(kit::why(&e), None, cx),
        });
    });
}

/// Its name as the server says it, or as it was known.
pub fn named(v: &Value, name: &str) -> String { let n = ss(v, "name"); if n.is_empty() { name.into() } else { n } }
