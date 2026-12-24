//! What Crundi keeps on a PC (`drawStorage`): in one of eight states; the
//! disk, what can be freed at once, each project's copies with their boxes and
//! menus, the bar of those chosen, and the worker's own files.

use super::{clean, dialogs, in_view::in_view, kit::{acts, amount, meta}, sizes, store::{self, Store}};
use crate::services::kit;
use crundi_core::workers::{self as rules, StorageState};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{cell::Cell, rc::Rc};

/// Where the bar of what is chosen stands in the page, and where its section
/// ends: scrolled past, the bar is held at the top, as long as the section is there.
#[derive(Clone, Default)]
pub struct Chosen { at: Rc<Cell<Option<(Pixels, Pixels)>>>, end: Rc<Cell<Pixels>> }

impl Chosen {
    /// How far under the page's top it is held (None: it is in its own place).
    fn held(&self, s: &Store) -> Option<Pixels> {
        let (at, h) = self.at.get()?;
        let y = s.page_scroll.offset().y;
        (at + y < sizes::CHOSEN_TOP).then(|| sizes::CHOSEN_TOP.min(self.end.get() + y - h))
    }
}

/// Tells where it is laid out, in the page: over all of its box, or at its end.
fn placed(s: &Store, page: WeakEntity<super::page::Page>, set: impl Fn(Bounds<Pixels>) -> bool + 'static) -> impl IntoElement {
    let scroll = s.page_scroll.clone();
    canvas(move |b, _, cx| {
        let in_page = Bounds { origin: point(b.left(), b.top() - scroll.bounds().top() - scroll.offset().y), size: b.size };
        if set(in_page) { cx.defer(move |cx| { let _ = page.update(cx, |_, cx| cx.notify()); }); }
    }, |_, _, _, _| {}).absolute().size_full()
}

// ─── The disk ───

fn disk(storage: &Value, report: &Value) -> Option<Div> {
    let d = rules::storage_disk(storage)?;
    let (total, free, crundi) = (kit::n(d, "total"), kit::n(d, "free"), kit::n(report, "total"));
    if total <= 0. { return None; }
    let used = ((total - free).max(0.) / total).min(1.);
    let ours = (crundi / total).min(used);
    let said = format!("{} free of {}, Crundi keeps {}", rules::size(free), rules::size(total), rules::size(crundi));
    let bar = |share: f64, c: Hsla| div().absolute().top_0().bottom_0().left_0().w(relative(share as f32)).rounded(sizes::LINE_R).bg(c);
    let square = |c: Hsla, t: &'static str| div().flex().items_center().gap(sizes::PAD_6).child(div().flex_none().size(sizes::SWATCH).rounded(sizes::SWATCH_R).bg(c)).child(t);
    Some(div().mt(T::S_1).mb(T::S_1)
        .child(div().flex().flex_wrap().items_baseline().justify_between().gap_x(T::S_3).gap_y(T::S_1)
            .child(div().child(w::mono(rules::size(free)).text(" free of ").mono(rules::size(total)).el(None)))
            .child(div().text_size(T::TX_META).text_color(T::t3()).child(w::words("Crundi keeps ").mono(rules::size(crundi)).text(format!(" ({}%)", (ours * 100.).round())).el(Some(T::t1())))))
        .child(div().id("workers-disk").role(Role::Image).aria_label(said).relative().mt(T::S_2).mb(sizes::PAD_6).w_full().h(sizes::LINE_H).rounded(sizes::LINE_R).bg(T::bg3()).overflow_hidden().child(bar(used, T::t2())).child(bar(ours, T::t1())))
        .child(div().flex().flex_wrap().gap_x(T::S_4).gap_y(T::S_1).text_size(T::TX_META).text_color(T::t3()).child(square(T::t1(), "Crundi")).child(square(T::t2(), "Everything else")).child(square(T::bg3(), "Free"))))
}

// ─── The chosen ───

fn chosen_bar(key: &'static str, s: &Store, id: &str, report: &Value) -> Div {
    let ticked = s.ticked(id);
    let ids: Vec<&str> = ticked.iter().map(|c| c.as_str()).collect();
    let caches = rules::cache_estimate(report, Some(&ids));
    let bytes: f64 = kit::arr(report, "copies").iter().filter(|c| ticked.contains(&kit::s(c, "id"))).map(|c| kit::n(c, "bytes")).sum();
    let (a, b, none) = (ticked.clone(), ticked.clone(), id.to_string());
    let clear = amount("workers-chosen-caches", "Clear caches", caches.bytes, IconName::Layers, w::Kind::Ghost);
    div().w_full().relative().child(div().id(key).role(Role::Group).aria_label("Chosen copies").flex().flex_wrap().items_center().gap(T::S_2).min_h(sizes::CHOSEN_H).p(T::S_1).pl(T::S_3).rounded(T::R_CTL).border_1().border_color(T::line_2()).bg(T::bg2())
        .child(div().text_size(T::TX_DESC).text_color(T::t2()).child(w::mono(ticked.len().to_string()).text(" chosen \u{b7} ").mono(rules::size(bytes)).el(Some(T::t1()))))
        .child(w::bar_space())
        .child(if caches.n == 0 { w::disabled(clear, true) } else { clear.on_click(move |_, window, cx| dialogs::caches(Some(&a), window, cx)) })
        .child(w::small_button("workers-chosen-remove", "Remove", Some(IconName::Trash), w::Kind::Ghost).text_color(T::bad()).on_click(move |_, window, cx| dialogs::copies(&b, window, cx)))
        .child(w::row_icon_button("workers-choose-none", IconName::X, "Choose none").on_click(move |_, _, cx| store::choose_none(&none, cx))))
}

/// The bar while its own place is scrolled past: over the page, under its bar.
pub fn held(s: &Store, pc: &Value, chosen: &Chosen) -> Option<Div> {
    let id = kit::s(pc, "id");
    if !s.may_clean(pc) || s.ticked(&id).is_empty() { return None; }
    let y = chosen.held(s)?;
    let report = s.report(&id)?;
    Some(div().absolute().top(T::H_ROW).left_0().right_0().bottom_0().overflow_hidden()
        .child(div().absolute().top(y).left_0().right_0().px(T::S_4).child(div().w_full().max_w(T::PAGE_COL).mx_auto().occlude().child(chosen_bar("workers-chosen-held", s, &id, report)))))
}

// ─── A copy ───

/// Its menu, opened by a press on its row, "…", a right click and the keys.
fn menu(pc: &str, c: &Value) -> w::RowMenu {
    let (pc, copy, name) = (pc.to_string(), kit::s(c, "id"), rules::copy_name(c));
    let (of, id, title) = (pc.clone(), copy.clone(), name.clone());
    w::row_menu(ElementId::Name(format!("workers-copy-{copy}").into()), name, move |cx| {
        let mut rows = vec![w::MenuRow::title(title.clone())];
        rows.extend(store::read(cx, |s| menu_rows(s, &of, &id)));
        if rows.len() > 1 { rows } else { vec![] }
    }, move |what, window, cx| {
        let one = std::slice::from_ref(&copy);
        match what.as_str() {
            "caches" => dialogs::caches(Some(one), window, cx),
            "remove" => dialogs::copies(one, window, cx),
            "choose" => { let on = store::read(cx, |s| s.ticked(&pc).contains(&copy)); store::choose(&pc, &copy, !on, cx) }
            _ => {}
        }
    }).tip("What to do with it")
}

pub fn menu_rows(s: &Store, pc: &str, id: &str) -> Vec<w::MenuRow> {
    let (Some(w0), Some(report)) = (s.pc(pc), s.report(pc)) else { return vec![] };
    let Some(c) = kit::arr(report, "copies").into_iter().find(|c| kit::s(c, "id") == id) else { return vec![] };
    let can = s.may_clean(w0);
    let k = rules::remove_check(c, report, Some(&[id]));
    let (cache, used, safe) = (kit::n(c, "cacheBytes"), kit::t(c, "inUse"), kit::s(c, "work") == "no");
    let why = kit::s(c, "why");
    let item = |id: &str, label: &str, icon: IconName, off: bool, desc: String| w::MenuRow::item(id, label.to_string()).icon(icon).off(off).desc(desc);
    let not = |t: String| if can { t } else { "Not now".into() };
    let caches = not(if cache <= 0. { "It has none".into() } else if used { rules::use_word(c) } else { kit::strs(c, "caches").into_iter().take(3).collect::<Vec<_>>().join(", ") });
    let removes = not(match k.how { rules::How::Blocked => k.why.clone(), rules::How::Confirm => "Asks for its folder\u{2019}s name".into(), _ => String::new() });
    let mut clear = item("caches", "Clear its caches", IconName::Layers, !can || cache <= 0. || used, caches).sep();
    if cache > 0. { clear = clear.value(rules::size(cache)); }
    vec![
        item("work", rules::work_word(c), if safe { IconName::Check } else { IconName::TriangleAlert }, true, if !why.is_empty() { why } else if safe { "The server has what it holds".into() } else { String::new() }),
        clear,
        item("remove", "Remove\u{2026}", IconName::Trash, !can || k.how == rules::How::Blocked, removes).value(rules::size(kit::n(c, "bytes"))).danger(),
        item("choose", if s.ticked(pc).iter().any(|x| x == id) { "Leave it out of the chosen" } else { "Choose it" }, IconName::SquareCheck, !can, String::new()),
    ]
}

/// What a copy's row shows: all of it, so it is told when it is another.
struct Line { copy: Value, name: String, folder: String, work: &'static str, warn: bool, sub: String, bytes: String, cache: String, on: bool, chat: bool }

fn line(c: &Value, ticked: &[String], now: i64) -> Line {
    let (id, folder, cache) = (kit::s(c, "id"), kit::s(c, "folder"), kit::n(c, "cacheBytes"));
    Line {
        name: rules::copy_name(c), work: rules::work_word(c), warn: rules::work_warn(c), sub: rules::copy_sub(c, now), bytes: rules::size(kit::n(c, "bytes")), cache: if cache > 0. { rules::size(cache) } else { String::new() },
        on: ticked.contains(&id), chat: kit::s(c, "kind") == "chat", folder: if folder.is_empty() { id } else { folder }, copy: c.clone(),
    }
}

/// A row's name over its words, and its figures at the end.
fn row_body(d: Stateful<Div>, lead: impl IntoElement, name: impl IntoElement, sub: impl IntoElement, bytes: String, cache: String) -> Stateful<Div> {
    d.w_full().h(sizes::COPY_H).flex().items_center().gap(T::S_3).py(sizes::PAD_6).pr(T::S_1).pl(T::S_2).rounded(T::R_CTL).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1())
        .child(div().flex_none().w(sizes::COPY_LEAD).flex().justify_center().text_color(T::t3()).child(lead))
        .child(div().flex_1().min_w_0().flex().flex_col().justify_center().child(name).child(sub))
        .child(div().flex_none().flex().flex_col().items_end().text_size(T::TX_META).text_color(T::t3()).whitespace_nowrap()
            .child(div().font_family(T::MONO_DS).text_color(T::t1()).child(bytes)).when(!cache.is_empty(), |d| d.child(w::words("cache ").mono(cache).el(None))))
}

fn copy_row(pc: &str, l: &Line, act: bool, window: &mut Window, cx: &mut App) -> AnyElement {
    let id = kit::s(&l.copy, "id");
    let menu = menu(pc, &l.copy);
    let why = kit::s(&l.copy, "why");
    let tip = if why.is_empty() { l.sub.clone() } else { format!("{}. {why}", l.sub) };
    let lead = if act {
        let (pc, copy, on) = (pc.to_string(), id.clone(), l.on);
        let ground = if on { T::bg2() } else { T::bg0() };
        w::inner(div().id("box")).tab_index(0).rounded(T::R_KEY).role(Role::CheckBox).aria_label(format!("Choose {}", l.name)).aria_toggled(if on { Toggled::True } else { Toggled::False }).cursor_pointer()
            .focus_visible(move |s| s.bg(ground).shadow(w::looks::ring(ground)))
            .on_click(move |_, _, cx| { cx.stop_propagation(); store::choose(&pc, &copy, !on, cx) }).child(w::check("check", "", on, |_, _, _| {})).into_any_element()
    } else { w::ico(if l.chat { Ico::MessageSquare } else { Ico::Folder }, T::IC).into_any_element() };
    let name = div().flex().items_baseline().min_w_0().child(w::find::mark(l.name.clone()))
        .child(div().min_w_0().truncate().font_weight(T::W_500).child(l.name.clone())).child(div().flex_1().flex_basis(px(0.)).min_w_0().ml(T::S_2).truncate().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(l.folder.clone()));
    let work = l.work;
    let words = StyledText::new(format!("{work} \u{b7} {}", l.sub)).with_highlights(l.warn.then(|| (0..work.len(), HighlightStyle { color: Some(T::warn()), ..Default::default() })));
    let sub = w::tip(div().id("sub"), tip).truncate().text_size(T::TX_META).text_color(T::t2()).child(words);
    let by_press = menu.clone();
    let row = row_body(div().id(ElementId::Name(format!("workers-copy-row-{id}").into())), lead, name, sub, l.bytes.clone(), l.cache.clone())
        .role(Role::ListItem).cursor_pointer().when(l.on, |d| d.bg(T::bg2())).hover(|d| d.bg(T::bg2()))
        .on_click(move |e, _, cx| by_press.open(w::Placement::At(e.position()), false, cx));
    let row = if act { let b = menu.button(window, cx); row.child(b) } else { row.child(div().flex_none().w(T::H_PILL)) };
    menu.on(row, window, cx).into_any_element()
}

fn group(key: ElementId, name: &str, bytes: i64, n: usize) -> Div {
    super::kit::section(w::sect(key, name.to_string()).n(n).right(div().font_family(T::MONO_DS).child(rules::size(bytes as f64)))).mt(T::S_4)
}

// ─── The report ───

fn report_of(s: &Store, pc: &Value, storage: &Value, report: &Value, act: bool, chosen: &Chosen, page: WeakEntity<super::page::Page>) -> Div {
    let id = kit::s(pc, "id");
    let t = rules::totals(report);
    let ticked = s.ticked(&id);
    // (Its parts are words and figures in turn.)
    let said = rules::measured_parts(storage, report, s.now).iter().enumerate().fold(w::words(""), |t, (i, p)| if i % 2 == 1 { t.mono(p) } else { t.text(p) });
    let mut d = div().flex().flex_col().min_w_0().children(disk(storage, report)).child(meta(said));
    if kit::t(report, "partial") { d = d.child(div().mt(T::S_2).child(w::notice("workers-partial", w::Tone::Warn, "The scan stopped at its limit (400,000 files or 20 seconds), so some sizes are short and the copies it could not finish may hold work. Measure again to try once more."))); }
    if act {
        let (free, caches) = (rules::free_estimate(report, 0, s.now), rules::cache_estimate(report, None));
        let button = |b: gpui_component::button::Button, off: bool, why: &'static str, on: fn(&mut Window, &mut App)| if off { w::disabled(b, true).tooltip(why) } else { b.on_click(move |_, window, cx| on(window, cx)) };
        d = d.child(acts()
            .child(button(amount("workers-free", "Free space", free.bytes, IconName::Trash, w::Kind::Default), free.n == 0, "No finished chat\u{2019}s copy can go now", dialogs::free))
            .child(button(amount("workers-caches", "Clear caches", caches.bytes, IconName::Layers, w::Kind::Default), caches.n == 0, "No cache that is not in use", |window, cx| dialogs::caches(None, window, cx)))
            .child(button(amount("workers-own", "Remove its own files", t.own, IconName::Archive, w::Kind::Default), t.own == 0, "None", dialogs::own)));
        if !ticked.is_empty() {
            let away = chosen.held(s).and(chosen.at.get()).map(|a| a.1);
            let was = chosen.clone();
            let place = placed(s, page.clone(), move |b| { let now = Some((b.top(), b.size.height)); was.at.replace(now) != now });
            // Held at the top of the page, its own place stays as high as it was.
            d = d.child(div().relative().mt(T::S_2).map(|d| match away { Some(h) => d.h(h), None => d.child(chosen_bar("workers-chosen", s, &id, report)) }).child(place));
        } else { chosen.at.set(None); }
    } else { chosen.at.set(None); }
    for (i, g) in rules::groups(report).into_iter().enumerate() {
        let lines: Rc<Vec<Line>> = Rc::new(g.copies.iter().map(|c| line(c, &ticked, s.now)).collect());
        let (n, pc) = (lines.len(), id.clone());
        d = d.child(group(("workers-group", i).into(), if g.project.is_empty() { "No project" } else { &g.project }, g.bytes, n)
            .child(div().id(("workers-copies", i)).mt(T::S_1).role(Role::List).child(in_view(("rows", i), n, sizes::COPY_H, move |i, window, cx| copy_row(&pc, &lines[i], act, window, cx)))));
    }
    let own = kit::arr(report, "temp");
    if !own.is_empty() {
        d = d.child(group("workers-own-files".into(), "The worker\u{2019}s own files", t.own, own.len()).child(div().mt(T::S_1).children(own.iter().enumerate().map(|(i, x)| {
            let (name, files) = (rules::own_name(x), kit::n(x, "files") as i64);
            row_body(div().id(("workers-own-file", i)), w::ico(Ico::Archive, T::IC), div().truncate().font_weight(T::W_500).child(name), div().text_size(T::TX_META).text_color(T::t2()).child(format!("{files} {}", if files == 1 { "file" } else { "files" })), rules::size(kit::n(x, "bytes")), String::new()).pr(T::S_2)
        }))));
    }
    if own.is_empty() && kit::arr(report, "copies").is_empty() { d = d.child(meta("Crundi keeps nothing on this PC.")); }
    d
}

/// The section, in the state it is in.
pub fn section(s: &Store, pc: &Value, chosen: &Chosen, page: WeakEntity<super::page::Page>) -> Div {
    let (id, name, state) = (kit::s(pc, "id"), kit::s(pc, "name"), s.state(pc));
    let null = Value::Null;
    let storage = s.storage.get(&id).unwrap_or(&null);
    let report = s.report(&id);
    let (scanning, cleaning) = (rules::scanning(storage), s.cleaning(&id));
    let mut head = w::sect("workers-storage", "Storage");
    let again = |id: &str| { let id = id.to_string(); move |_: &ClickEvent, _: &mut Window, cx: &mut App| store::measure(&id, cx) };
    if state == StorageState::Report {
        head = head.right(if scanning || cleaning { w::busy("workers-measure", if scanning { "Measuring\u{2026}" } else { "Measure again" }, w::Kind::Ghost, w::Ctl::Small) } else { w::small_button("workers-measure", "Measure again", Some(IconName::RefreshCw), w::Kind::Ghost).on_click(again(&id)) });
    }
    let d = super::kit::section(head).relative();
    match state {
        StorageState::NoServer => return d.child(meta("Not supported by this version of the server. Update Crundi on the server to see and clean up what Crundi keeps on this PC.")),
        StorageState::Loading => return d.child(div().flex().justify_center().py(T::S_6).child(w::spinner(T::SPIN))),
        StorageState::Revoked => return d.child(meta("Its key was revoked, so nothing can be measured or removed on it. What it holds stays on the PC.")),
        _ => {}
    }
    let can = matches!(state, StorageState::Report | StorageState::Empty);
    let mut d = d;
    match state {
        StorageState::NeedsUpdate => d = d.child(meta(format!("Not supported by this version of the PC app on {name}. Update it there to see and clean up what Crundi keeps on it."))),
        StorageState::Offline => d = d.child(meta(format!("{name} is offline: nothing can be measured or removed until it is back.{}", if report.is_some() { format!(" This is what it held when it was last measured, {}.", rules::ago(rules::time_of(storage, "reportAt"), s.now)) } else { " It was never measured.".into() }))),
        StorageState::Error => { let id = id.clone(); d = d.child(div().mt(T::S_2).child(w::failed("workers-storage-failed", kit::s(storage, "error"), Some(w::act(move |_, cx| store::storage_again(&id, cx)))))) }
        _ => {}
    }
    let scan = storage.get("scan").unwrap_or(&null);
    let why = kit::s(scan, "error");
    if can && kit::s(scan, "state") == "failed" && !why.is_empty() { d = d.child(div().mt(T::S_2).child(w::failed("workers-scan-failed", format!("The last measure did not finish: {why}"), None))); }
    if state == StorageState::Empty {
        d = d.child(meta(if scanning { format!("Measuring what Crundi keeps on {name}\u{2026}") } else { "Not measured yet.".into() }))
            .when(!scanning, |d| d.child(acts().child(w::small_button("workers-measure", "Measure", Some(IconName::RefreshCw), w::Kind::Default).on_click(again(&id)))));
    }
    d = d.children(clean::card(s, storage));
    if let Some(r) = report { d = d.child(report_of(s, pc, storage, r, can && !cleaning, chosen, page.clone())); }
    let end = chosen.end.clone();
    d.child(placed(s, page, move |b| { let now = b.bottom(); end.replace(now) != now }))
}

/// For the driver.
pub fn props(s: &Store, pc: &Value) -> Value {
    let id = kit::s(pc, "id");
    let null = Value::Null;
    let storage = s.storage.get(&id).unwrap_or(&null);
    let report = s.report(&id);
    let act = s.may_clean(pc);
    let ticked = s.ticked(&id);
    json!({
        "state": s.state(pc).key(), "scanning": rules::scanning(storage), "act": act, "clean": clean::props(s, storage), "chosen": ticked,
        "measured": report.map(|r| rules::measured_parts(storage, r, s.now).concat()), "partial": report.is_some_and(|r| kit::t(r, "partial")),
        "groups": report.map(|r| rules::groups(r).into_iter().map(|g| json!({ "project": g.project, "size": rules::size(g.bytes as f64), "copies": g.copies.iter().map(|c| json!({ "id": kit::s(c, "id"), "name": rules::copy_name(c), "folder": kit::s(c, "folder"), "work": rules::work_word(c), "sub": rules::copy_sub(c, s.now) })).collect::<Vec<_>>() })).collect::<Vec<_>>()),
        "own": report.map(|r| kit::arr(r, "temp").iter().map(|x| json!([rules::own_name(x), rules::size(kit::n(x, "bytes"))])).collect::<Vec<_>>()),
    })
}
