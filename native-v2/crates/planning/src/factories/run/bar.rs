//! What stands over and under the canvas of a run: the bar (9.2), the lines
//! under it, who works, and the replay. Each draws one part of the page.

use super::{page::{self, Do, Lines, Page, Replay, Top, View}, say::{self, Worker}, sizes as z};
use crate::factories::run_store::Control;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::{button::Button, Sizable as _};
use std::rc::Rc;

/// Done to the page on show, once the press is over.
pub fn to_page(f: impl Fn(&mut Page, &mut Context<Page>) + 'static) -> impl Fn(&mut Window, &mut App) + Clone + 'static {
    let f = Rc::new(f);
    move |_, cx| { let f = f.clone(); cx.defer(move |cx| super::with_page(cx, |p, cx| f(p, cx))); }
}
pub fn on(f: impl Fn(&mut Page, &mut Context<Page>) + 'static) -> impl Fn(&ClickEvent, &mut Window, &mut App) + 'static { let f = to_page(f); move |_, window, cx| f(window, cx) }

/// A small button with one of Crundi's own icons before its words.
pub fn tool(id: &'static str, words: &'static str, icon: Ico, kind: w::Kind) -> Button {
    w::small_button(id, words, None, kind).icon(w::ico(icon, T::IC)).with_size(gpui_component::Size::Size(T::IC / 0.75))
}

/// How many of the bar's words are folded at a width.
pub fn narrow(w: Pixels) -> u8 { [z::FOLD_ALL, z::FOLD_HAND, z::FOLD_META, z::COMPACT].iter().filter(|x| w < **x).count() as u8 }

/// Its name in the bar: what "Replay" stands for at a past moment.
fn here(d: &Top) -> String { if d.past || d.bar.short.is_empty() { if d.past { "Replay".into() } else { String::new() } } else { d.bar.short.clone() } }

/// The bar on top.
pub fn top_view(d: &Top, window: &mut Window, cx: &mut App) -> AnyElement {
    let b = &d.bar;
    let compact = d.narrow >= 4;
    let live = d.view == View::Live;
    let back = to_page(|_, cx| { cx.defer(crate::factories::close_sub); });
    let b2 = back.clone();
    let way = if compact { w::ico_button("run-back", Ico::ChevronLeft, "Back to the factories").on_click(move |_, window, cx| back(window, cx)).into_any_element() } else {
        let mut l = vec![w::crumb("Factories", move |window, cx| back(window, cx))];
        let short = here(d);
        if short.is_empty() { l.push(w::crumb_here(b.name.clone())); } else {
            l.push(w::crumb(b.name.clone(), move |window, cx| b2(window, cx)));
            l.push(w::crumb_here(if d.past { w::words(short) } else { w::mono(short) }));
        }
        w::crumbs("run-crumbs", Some(Ico::Factory), l).flex_shrink(1.).into_any_element()
    };
    let word = if d.past { say::replay_word(&b.short) } else { b.word.clone() };
    let state = div().id("run-state").flex().flex_none().items_center().gap(z::DOT_GAP).text_size(T::TX_META).text_color(T::t2()).whitespace_nowrap().child(w::status_dot(b.dot, b.works && !d.past)).child(word);
    let pages = w::seg_tabs("run-pages", ["Live", "Detail"].map(|l| w::SegTab { label: l.into(), ..Default::default() }).into(), usize::from(!live), |i, window, cx| to_page(move |p, cx| p.show(if i == 0 { View::Live } else { View::Detail }, cx))(window, cx));
    let folds = |id: &'static str, label: &'static str, icon: Ico, tip: &'static str, close: bool| {
        let b = if d.narrow == 0 { tool(id, label, icon, w::Kind::Ghost).tooltip(tip) } else { w::ico_button(id, icon, tip) };
        b.on_click(on(move |_, cx| cx.emit(Do::FoldAll(close))))
    };
    let mut l = w::page_bar().bg(T::bg1()).child(way)
        .when(!compact && !b.title.is_empty(), |x| x.child(w::tip(div().id("run-title"), b.title.clone()).flex_shrink(1000.).min_w_0().truncate().text_size(T::TX).text_color(T::t2()).child(b.title.clone())))
        .child(state).child(div().flex_none().child(pages)).child(w::bar_space());
    if b.departments && live && !compact {
        l = l.child(div().flex().flex_none().gap(T::S_05).child(folds("run-open-all", "Open all", Ico::Maximize, "Open every department", false)).child(folds("run-close-all", "Close all", Ico::Minimize, "Close every department", true)));
    }
    if d.narrow < 3 { l = l.child(if live { figures(d) } else { origin(d) }); }
    if !d.past {
        let off = d.busy.is_some();
        let press = |c: Control| on(move |_, cx| cx.emit(Do::Press(c)));
        let one = |id: &'static str, words: &'static str, icon: IconName, busy: &str| if d.busy == Some(busy) { w::busy(id, words, w::Kind::Default, w::Ctl::Small) } else { w::disabled(w::small_button(id, words, Some(icon), w::Kind::Default), off) };
        if b.pause { l = l.child(one("run-pause", "Pause", IconName::Pause, "pause").on_click(press(Control::Pause))); }
        if b.resume { l = l.child(one("run-resume", "Resume", IconName::Play, "resume").on_click(press(Control::Resume))); }
        if b.stop { l = l.child(if d.busy == Some("stop") { w::busy("run-stop", "Stop", w::Kind::Ghost, w::Ctl::Small) } else { w::disabled(tool("run-stop", "Stop", Ico::Stop, w::Kind::Ghost).text_color(T::bad()), off).on_click(on(|_, cx| cx.emit(Do::Stop))) }); }
    }
    if d.hidden { l = l.child(more(window, cx)); }
    l.into_any_element()
}

/// "…": what has no room in the bar, or is put away.
fn more(window: &mut Window, cx: &mut App) -> AnyElement {
    let at = w::Anchor::of(ElementId::from((SharedString::from("run-more:anchor"), 0usize)), window, cx);
    let a = at.clone();
    div().relative().flex_none().child(w::icon_button("run-more", IconName::Ellipsis, "More").on_click(move |e, _, cx| {
        let rows = vec![w::MenuRow::title("Run"), w::MenuRow::item("chat", "The Director's chat").icon(IconName::MessageSquare)];
        w::open_menu(cx, w::Placement::BelowEnd(a.bounds()), rows, w::MenuOpts { keyboard: e.is_keyboard(), opener: Some("run-more".into()), ..Default::default() }, |_, window, cx| to_page(|p, cx| p.open_chat(None, cx))(window, cx));
    })).child(at.measure()).into_any_element()
}

fn sep() -> Div { div().flex_none().w(px(1.)).h(z::SEP_H).bg(T::line()) }
fn meta() -> Div { div().flex().flex_none().items_center().gap(T::S_4).text_size(T::TX_META).text_color(T::t3()).whitespace_nowrap() }
fn fig(t: impl IntoElement) -> Div { div().font_family(T::MONO_DS).text_color(T::t1()).child(t) }

/// Time, handoffs, cost.
fn figures(d: &Top) -> AnyElement {
    let x = page::time_words(&d.time);
    let wide = d.narrow == 0;
    let of = |t: String| (wide && !t.is_empty()).then(|| t.strip_prefix("of ").map(String::from).unwrap_or(t)).map(|t| div().flex().gap(T::S_1).child("of").child(fig(t)));
    let time = match d.time.since { Some(s) => fig(w::elapsed("run-time", s)), None => fig(x.time) };
    meta().child(div().id("run-clock").flex().gap(T::S_1).child("Time").child(time).children(of(x.time_of)))
        .when(d.narrow < 2, |l| l.child(sep()).child(div().flex().gap(T::S_1).child("Handoffs").child(fig(d.bar.handoffs.to_string())).children((d.bar.max_handoffs > 0).then(|| of(d.bar.max_handoffs.to_string())).flatten())))
        .when(!d.bar.cost.is_empty(), |l| l.child(sep()).child(fig(d.bar.cost.clone()))).into_any_element()
}
/// Detail's: when it began and by what, its worktree.
fn origin(d: &Top) -> AnyElement {
    let b = &d.bar;
    meta().flex_shrink(100.).min_w_0().overflow_hidden()
        .when(!b.started.is_empty(), |l| l.child(div().flex().flex_none().gap(T::S_1).child("Started").child(fig(b.started.clone())).when(d.narrow == 0 && !b.from.is_empty(), |x| x.child(b.from.trim().to_string()))))
        .when(!b.started.is_empty() && !b.branch.is_empty(), |l| l.child(sep()))
        .when(!b.branch.is_empty(), |l| l.child(w::tip(div().id("run-tree"), b.branch.clone()).flex().min_w_0().gap(T::S_1).child(div().flex_none().child("Worktree")).child(fig(b.branch.clone()).min_w_0().truncate()))).into_any_element()
}

/// Under the bar: what was refused, what needs the person; at a past moment, what waited then.
pub fn lines_view(d: &Lines, _: &mut Window, _: &mut App) -> AnyElement {
    let mut l = div().w_full().flex().flex_col().gap(T::S_2).pt(T::S_2).px(T::S_3);
    if let Some(reset) = d.ask {
        // .ff-pause-choice: its words on a line of their own, the ways under them.
        l = l.child(div().id("run-pause-choice").w_full().min_w_0().flex().flex_col().gap(T::S_2).py(px(6.)).px(T::S_2).rounded(T::R_CTL).bg(T::bg2()).text_size(T::TX_DESC)
            .child("Pause: nobody new starts a step")
            .child(div().w_full().flex().flex_wrap().items_center().gap(T::S_2)
                .child(w::check("run-pause-reset", "Carry on by itself when usage resets", reset, |on, window, cx| { let on = *on; to_page(move |p, cx| p.ask_pause(Some(on), cx))(window, cx) }))
                .child(w::small_button("run-pause-finish", "Let current steps finish", None, w::Kind::Default).on_click(on(|p, cx| p.pause("finish", cx))))
                .child(w::small_button("run-pause-now", "Stop them now", None, w::Kind::Ghost).on_click(on(|p, cx| p.pause("now", cx))))
                .child(w::icon_button("run-pause-cancel", IconName::X, "Cancel").on_click(on(|p, cx| p.ask_pause(None, cx))))));
    }
    if !d.refused.is_empty() { l = l.child(w::notice("run-refused", w::Tone::Bad, d.refused.clone()).close(|window, cx| to_page(|p, cx| { p.refused.clear(); p.work(cx); })(window, cx))); }
    if let Some(n) = &d.need {
        // (The shared notice has no first-choice button and no figures in its words.)
        let (fill, ic, fg) = match n.tone { "bad" => (T::bad_dim(), T::bad(), T::t1()), "info" => (T::bg3(), T::t2(), T::t2()), _ => (T::warn_dim(), T::warn(), T::t1()) };
        l = l.child(div().id("run-need").w_full().min_w_0().flex().items_center().gap(T::S_2).py(px(6.)).px(T::S_2).rounded(T::R_CTL).bg(fill)
            .child(div().flex().flex_none().text_color(ic).child(w::ico(match n.tone { "info" => Ico::HelpCircle, "bad" => Ico::AlertCircle, _ => Ico::AlertTriangle }, T::IC)))
            .child(div().flex_1().min_w_0().text_size(T::TX_DESC).text_color(fg).child(w::words(&n.text).mono(&n.mono).text(&n.tail).el(None)))
            .when_some(n.act.clone(), |x, (a, words)| x.child(w::disabled(w::small_button("run-need-act", words, None, w::Kind::Primary), d.busy).on_click(on(move |p, cx| p.need(a.clone(), cx))))));
    }
    for (i, x) in d.waited.iter().enumerate() {
        l = l.child(div().id(("run-waited", i)).w_full().min_w_0().flex().items_center().gap(T::S_2).py(px(6.)).px(T::S_2).rounded(T::R_CTL).bg(T::bg3())
            .child(div().flex().flex_none().text_color(T::t2()).child(w::ico(match x.icon { "ask" => Ico::Ask, "key" => Ico::Key, _ => Ico::Shield }, T::IC)))
            .child(div().flex_1().min_w_0().text_size(T::TX_DESC).text_color(T::t2()).child(w::words(&x.head).mono(if x.mono.is_empty() { String::new() } else { format!(" {}", x.mono) }).el(Some(T::t1()))))
            .when(!x.sub.is_empty(), |r| r.child(div().flex_none().text_size(T::TX_META).text_color(T::t3()).whitespace_nowrap().child(x.sub.clone()))));
    }
    l.into_any_element()
}

/// Who works now; a press opens their transcript.
pub fn strip_view(d: &Vec<Worker>, _: &mut Window, _: &mut App) -> AnyElement {
    div().w_full().flex().flex_wrap().gap(px(6.)).py(T::S_2).px(T::S_3).border_b_1().border_color(T::line())
        .children(d.iter().map(|x| {
            let fg = if x.dot == "warn" { T::warn() } else if x.quiet { T::t3() } else { T::t2() };
            let (chat, name) = (x.chat.clone(), x.name.clone());
            w::tip(w::pill_box(SharedString::from(format!("run-at-{}", x.key))), x.tip.clone()).max_w(z::WORKER_W).min_w_0().gap(z::DOT_GAP).bg(T::bg1()).border_1().border_color(T::line_2())
                .child(w::find::mark(x.name.clone())).child(w::status_dot(x.dot, x.dot == "ok"))
                .child(div().flex_none().font_weight(T::W_500).text_color(T::t1()).child(x.name.clone())).child(div().min_w_0().truncate().text_color(fg).child(x.what.clone()))
                .when(!x.chat.is_empty(), |p| p.cursor_pointer().tab_index(0).role(Role::Button).aria_label(x.name.clone()).hover(|s| s.bg(T::bg2())).focus_visible(|s| s.border_color(T::accent())).on_click(on(move |p, cx| p.open_talk(&chat, &name, cx))))
        })).into_any_element()
}

/// The replay: back and on a line at a time, or anywhere by the slider.
pub fn replay_view(d: &Replay, window: &mut Window, cx: &mut App) -> AnyElement {
    let (n, total) = (d.n, d.total);
    let focus = window.use_keyed_state("run-slider-keys", cx, |_, cx| cx.focus_handle().tab_index(0).tab_stop(true)).read(cx).clone();
    let slide = w::range("run-slider", 1., total as f32, 1., n as f32, true, false, Some((&focus, window)), |v, window, cx| to_page(move |p, cx| p.go(v.round() as usize, cx))(window, cx));
    let label = if d.live { div().child("Live") } else { div().flex().justify_end().gap(T::S_1).font_family(T::MONO_DS).when(!d.at.is_empty(), |l| l.child(d.at.clone()).child("\u{b7}")).child(format!("{n}/{total}")) };
    div().size_full().flex().items_center().gap(T::S_2).py(T::S_2).px(T::S_3).border_t_1().border_color(T::line()).bg(T::bg1())
        .child(w::disabled(w::ico_button("run-step-back", Ico::ChevronLeft, "Step back"), n <= 1).on_click(on(move |p, cx| p.go(n.saturating_sub(1).max(1), cx))))
        .child(slide)
        .child(w::disabled(w::ico_button("run-step-on", Ico::ChevronRight, "Step forward"), d.live).on_click(on(move |p, cx| p.go(n + 1, cx))))
        .child(label.flex_none().min_w(z::REPLAY_W).text_right().text_size(T::TX_META).text_color(T::t2()).whitespace_nowrap())
        .when(!d.live, |l| l.child(w::small_button("run-live", "Back to live", None, w::Kind::Default).on_click(on(|p, cx| p.back_to_live(cx)))))
        .into_any_element()
}
