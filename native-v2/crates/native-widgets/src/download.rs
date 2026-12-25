//! Downloads (docs/design-system.md, "Downloads"): the `download` button or
//! row, and what a download is made of. A file is the host's to hand over;
//! a table, a value and a chart are written here from the widget's own data.

use crate::eval::{s, Eval, Row, Zone};
use crate::host::{Action, Do, Done, Export};
use crate::leaf::Hand;
use crate::model::Env;
use crate::look::{self, body, icon, mono};
use crate::runtime::Native;
use crate::sizes::ROW_2;
use crundi_core::nw_format::to_text;
use crundi_core::nw_names::safe_name;
use crundi_theme::{Ico, T};
use crundi_widgets::{self as w, Ctl, Kind};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::rc::Rc;

/// The most that is made here.
const MOST: usize = 20 * 1024 * 1024;

#[derive(Clone, Debug, PartialEq)]
pub struct Dl { label: SharedString, row: bool, low: bool,
    /// In a dense list's row (`Env::low`, not a compact view's).
    dense: bool, web: bool, name: SharedString, size: Option<u64>,
    /// Its file, whose size the host knows.
    pub file: Option<String>,
}

impl Dl {
    pub fn read(p: &Value, ev: &Eval, env: Env) -> Dl {
        let from = p.get("from").cloned().unwrap_or_default();
        let kept = s(&from, "draw").or(s(&from, "file")).and_then(|c| ev.path(c)).map(|v| match v { Value::Array(a) => a.first().cloned().unwrap_or_default(), v => v });
        Dl {
            label: ev.text(p.get("label")), row: s(p, "style") == Some("row"), low: env.low || env.compact, dense: env.low, web: from.get("url").is_some(), name: name(&from, p.get("name"), ev, "").into(), size: kept.and_then(|k| k.get("size")?.as_u64()),
            file: from.get("path").map(|t| ev.text(Some(t)).trim().to_string()).filter(|p| !p.is_empty() && !elsewhere(p)),
        }
    }
    /// The row's second line: the name, when it is not the label, and the size.
    fn sub(&self, size: Option<u64>) -> String {
        let size = self.size.or(size).map(|n| crundi_core::nw_format::format(&json!(n), "bytes", 0, &Zone::utc()));
        [Some(self.name.to_string()).filter(|n| !n.is_empty() && *n != self.label.as_ref()), size].into_iter().flatten().collect::<Vec<_>>().join(" · ")
    }
    /// `size`: what the host knows of its file; `saved`: just handed over.
    pub fn draw(&self, hand: &Hand, size: Option<u64>, saved: bool) -> Div {
        let busy = hand.busy(None);
        let failed = hand.failed().map(|t| look::alert(crundi_core::nw_bind::Tone::Bad, t, Some(crate::button::face("retry", &"Retry".into(), Ico::from_name("refresh"), Kind::Default, Ctl::Small, false, false).on_click(hand.press(None)).into_any_element())).w_full());
        let col = div().w_full().flex().flex_col().items_start().gap(T::S_2);
        if !self.row {
            let words = if saved { "Saved".into() } else { self.label.clone() };
            let b = if busy { w::busy("go", "Preparing…", Kind::Default, Ctl::Small) } else { crate::button::face("go", &words, Ico::from_name("download"), Kind::Default, Ctl::Small, false, false).on_click(hand.press(None)) };
            return col.child(b.max_w_full()).children(failed);
        }
        let sub = self.sub(size);
        let row = crate::list::li("go", if !sub.is_empty() { ROW_2 } else if self.low { T::H_SM } else { T::H_CTL }, true, false, None)
            // In a dense list a row with a second line is as tall as its two
            // lines (the web's `.wv-list--dense .wv-li` over `.wv-li--2`).
            .when(self.dense && !sub.is_empty(), |d| d.h_auto().min_h(T::H_SM))
            .child(icon(if self.web { "globe" } else { "file" }, T::IC_ROW, T::t3()))
            .child(div().flex_1().min_w_0().flex().flex_col().child(body(self.label.clone(), T::t1()).truncate()).when(!sub.is_empty(), |d| d.child(mono(sub, T::t2()).truncate())))
            .child(if busy { w::spinner(T::SPIN).into_any_element() } else { div().w(px(16.)).flex().justify_center().child(icon("download", T::IC_ROW, T::t3())).into_any_element() })
            .map(|d| look::press(d).hover(|s| s.bg(T::bg3()))).when(!busy, |d| d.on_click(hand.press(None)));
        col.child(row).children(failed)
    }
}

/// An address and not a file ("https:", "\\server").
pub fn elsewhere(p: &str) -> bool {
    p.starts_with("//") || p.starts_with("\\\\") || p.starts_with("/\\") || p.starts_with("\\/")
        || p.split_once(':').is_some_and(|(a, _)| a.starts_with(|c: char| c.is_ascii_alphabetic()) && a.chars().all(|c| c.is_ascii_alphanumeric() || "+.-".contains(c)))
}

/// The last part of a path or an address, its %20 read.
fn base(p: &str) -> String {
    let t = p.split(['?', '#']).next().unwrap_or_default().rsplit(['/', '\\']).next().unwrap_or_default();
    let mut out = vec![];
    let mut b = t.bytes();
    while let Some(c) = b.next() {
        if c != b'%' { out.push(c); continue; }
        match (b.next(), b.next()) {
            (Some(x), Some(y)) if x.is_ascii_hexdigit() && y.is_ascii_hexdigit() => out.push(u8::from_str_radix(std::str::from_utf8(&[x, y]).unwrap_or("3f"), 16).unwrap_or(b'?')),
            // Not written as an address writes it: the words as they are.
            _ => return t.into(),
        }
    }
    String::from_utf8(out).unwrap_or_else(|_| t.into())
}

/// The file's name: the widget's own, else its path's, its address's, the
/// table's or the chart's; `none` with nothing to go by.
pub fn name(from: &Value, name: Option<&Value>, ev: &Eval, none: &str) -> String {
    let or = |t: String| if t.is_empty() { none.to_string() } else { t };
    if let Some(n) = name.map(|n| ev.text(Some(n))).filter(|n| !n.is_empty()) { return n.to_string(); }
    if let Some(p) = from.get("path") { return or(base(&ev.text(Some(p)))); }
    if let Some(u) = from.get("url") { let u = ev.text(Some(u)); return or(base(u.split_once("://").map_or(u.as_ref(), |(_, r)| r.split_once('/').map_or("", |x| x.1)))); }
    let is = |w: &str| s(from, "as") == Some(w);
    if let Some(t) = s(from, "table") { return format!("{t}.{}", if is("json") { "json" } else { "csv" }); }
    if let Some(c) = s(from, "chart") { return format!("{c}.{}", if is("svg") { "svg" } else { "png" }); }
    if let Some(d) = s(from, "data") { return format!("{}.json", d.split('.').next().unwrap_or_default()); }
    let kept = s(from, "draw").or(s(from, "file")).and_then(|c| ev.path(c)).map(|v| match v { Value::Array(a) => a.first().cloned().unwrap_or_default(), v => v });
    kept.and_then(|k| k.get("name").map(|n| to_text(n, ""))).filter(|n| !n.is_empty()).unwrap_or_else(|| none.into())
}

/// A picture as PNG, off the frame: twice its size, as the web makes it.
pub fn png(r: &SvgRenderer, svg: &str) -> Option<Vec<u8>> {
    let pic = r.render_single_frame(svg.as_bytes(), 1.).ok()?;
    let size = pic.size(0);
    let mut px = pic.as_bytes(0)?.to_vec();
    px.as_chunks_mut::<4>().0.iter_mut().for_each(|p| p.swap(0, 2));
    let mut out = std::io::Cursor::new(vec![]);
    image::write_buffer_with_format(&mut out, &px, size.width.0 as u32, size.height.0 as u32, image::ExtendedColorType::Rgba8, image::ImageFormat::Png).ok()?;
    Some(out.into_inner())
}

impl Native {
    /// Make what a download names and hand it to the host.
    pub(crate) fn download(&self, a: &Value, row: Option<&Row>, at: &str, press: bool, done: Done, cx: &mut Context<Self>) {
        let next = std::cell::Cell::new(None);
        let world = self.world.clone();
        let ev = Eval::new(&world, row, &next);
        let Some(from) = a.get("from").filter(|f| f.is_object()) else { return done(Err("nothing to download".into()), cx) };
        let host = self.host.clone();
        // The row shows the name as it is; the file saved takes the safe form.
        let name = safe_name(&name(from, a.get("name"), &ev, "download"));
        let file = { let (host, name) = (host.clone(), name.clone()); move |f: String, done: Done, cx: &mut App| host.act(Action { what: Do::Download { name, from: Export::File(f) }, press, done }, cx) };
        let give = move |bytes: Vec<u8>, done: Done, cx: &mut App| {
            if bytes.len() > MOST { return done(Err("Too large to make here (over 20 MB)".into()), cx); }
            host.act(Action { what: Do::Download { name, from: Export::Made(Rc::new(bytes)) }, press, done }, cx)
        };
        if let Some(u) = from.get("url") {
            let url = ev.text(Some(u)).trim().to_string();
            if !crate::actions::safe_link(&url) { return done(Err("only http and https addresses open".into()), cx); }
            return self.host.act(Action { what: Do::Open { url }, press, done }, cx);
        }
        if let Some(p) = from.get("path") {
            let p = ev.text(Some(p)).trim().to_string();
            return if elsewhere(&p) { done(Err("a download names a file of the widget or its project, not a web address".into()), cx) } else { file(p, done, cx) };
        }
        if let Some(c) = s(from, "draw").or(s(from, "file")) {
            let kept = ev.path(c).map(|v| match v { Value::Array(a) => a.first().cloned().unwrap_or_default(), v => v });
            let at = kept.and_then(|k| k.as_str().or(k.get("ref").and_then(Value::as_str)).map(str::to_string)).filter(|r| !r.is_empty());
            return match at { Some(r) => file(r, done, cx), None => done(Err("there is nothing saved yet".into()), cx) };
        }
        let is = |w: &str| s(from, "as") == Some(w);
        if let Some(t) = s(from, "table") {
            return match self.leaf_of(t, at).and_then(|l| l.read(cx).export(is("json"))) { Some(t) => give(t.into_bytes(), done, cx), None => done(Err(format!("no table \"{t}\"")), cx) };
        }
        if let Some(d) = s(from, "data") {
            return give(serde_json::to_vec_pretty(&ev.path(d).unwrap_or_default()).unwrap_or_default(), done, cx);
        }
        let Some(c) = s(from, "chart") else { return done(Err("nothing to download".into()), cx) };
        let Some(svg) = self.leaf_of(c, at).and_then(|l| l.read(cx).chart_svg()) else { return done(Err(format!("no chart \"{c}\"")), cx) };
        if is("svg") { return give(svg.into_bytes(), done, cx); }
        // The fonts are read and the picture drawn beside the window's own thread.
        let drawer = cx.svg_renderer();
        let made = cx.background_spawn(async move { png(&drawer, &svg) });
        cx.spawn(async move |_, cx| {
            let made = made.await;
            cx.update(|cx| match made { Some(b) => give(b, done, cx), None => done(Err("the picture could not be made".into()), cx) });
        }).detach();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn names_from_where_it_is() {
        assert_eq!(base("./out/build%20log.txt?x=1#y"), "build log.txt");
        assert_eq!(base("C:\\a\\100%.csv"), "100%.csv");
        assert!(elsewhere("https://a.b/c") && elsewhere("//server/x") && elsewhere("\\\\server\\x"));
        assert!(!elsewhere("./build.log") && !elsewhere("logs/a:b.txt"));
    }
}
