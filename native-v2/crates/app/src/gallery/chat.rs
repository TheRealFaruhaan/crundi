//! The gallery's chat controls of delivery 2 (redesign-8-2.md 3.6), each in
//! every state, with the words of `/dev/style`'s block of the same name.

use super::{block, grid, live, row_of, Gallery};
use crundi_core::diff::line_diff;
use crundi_core::gauge::{model as gauge_model, GaugeIn};
use crundi_core::parked::{self as pk, Act as PkAct, Kind as PkKind, Parked};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets::{self as w, mono, words, Kind, MenuOpts, MenuRow, Placement, Show};
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;

/// (key, the block's title, its id on /dev/style; "" where the web has none).
pub const SECTIONS: &[(&str, &str, &str)] = &[
    ("ctx", "Context meter", "c-ctx"),
    ("gauge", "Token gauge", "c-gauge"),
    ("parked", "Parked chat", "c-parked"),
    ("pkstrip", "Peek strip", "c-pkstrip"),
    ("wait", "What it waits on", "c-wait"),
    ("alert", "Alert line", "c-alert"),
    ("rec", "Recorder", "c-rec"),
    ("pop", "Popover", "c-pop"),
    ("chic", "Chat icons", "c-chic"),
    ("chatrows", "The rows of a turn", ""),
    ("submenu", "A menu's submenu", ""),
];

/// Those with something moving while they show: the spinners, the clocks.
pub const MOVING: &[&str] = &["chatrows", "alert", "parked"];

/// What the chat controls keep between frames.
pub(super) struct Chat { pop_open: bool, pop_focus: FocusHandle, effort: usize, think: bool, alert_gone: bool }

impl Chat {
    /// For the driver: the live popover open, the menu's switch and effort.
    pub(super) fn state(&self) -> serde_json::Value { serde_json::json!({ "pop": self.pop_open, "think": self.think, "effort": EFFORTS[self.effort] }) }
    pub(super) fn new(cx: &mut App) -> Self { Chat { pop_open: false, pop_focus: cx.focus_handle(), effort: 2, think: true, alert_gone: false } }
}

const EFFORTS: [&str; 4] = ["Low", "Medium", "High", "Max"];

fn gin(tokens: f64, window: f64, at: f64, name: &str) -> GaugeIn { GaugeIn { tokens, window, compact_at: at, model_name: name.into() } }

/// A parked card's model as `parked::model` makes it from a row (the
/// gallery has no clock: the when is given).
fn parked(kind: PkKind, reason: &str, when: &str, conv: bool, gauge: Option<GaugeIn>) -> Parked {
    let long = conv && gauge.as_ref().is_some_and(|g| g.tokens > crundi_core::gauge::HEAVY_TOKENS as f64);
    let (actions, peek, primary) = match (conv, kind) {
        (true, PkKind::Chat) => (vec![PkAct::Resume, PkAct::Compact, PkAct::New], true, if long { PkAct::Compact } else { PkAct::Resume }),
        (true, _) => (vec![PkAct::Resume, PkAct::New], false, PkAct::Resume),
        _ => (vec![PkAct::Resume], false, PkAct::Resume),
    };
    let what = match (kind, conv) {
        (PkKind::Chat, true) => "Resume picks up this conversation",
        (PkKind::Chat, false) => "Resume starts a new conversation",
        (PkKind::Shell, _) => "Resume opens a new shell in the same folder",
        (PkKind::Terminal, true) => "Resume picks up this conversation in the terminal",
        (PkKind::Terminal, false) => "Resume starts a new Claude session",
    };
    let why = pk::why(reason).to_string();
    Parked {
        kind, strip: if when.is_empty() { why.clone() } else { format!("{why} \u{b7} {when}") }, why, when: when.into(), what: what.into(), gauge: gauge.filter(|_| conv), long,
        lead: if long { pk::LEAD.into() } else { String::new() },
        note: if !long { String::new() } else if kind == PkKind::Chat { pk::NOTE_CHAT.into() } else { pk::NOTE_TERM.into() },
        primary, actions, peek,
    }
}

/// Two side by side, their tops level.
fn pair(a: impl IntoElement, b: impl IntoElement) -> Div { div().flex().items_start().gap(T::S_3).child(a).child(b) }
fn cap(t: &str) -> Div { div().text_size(T::TX_META).text_color(T::t3()).child(t.to_string()) }
fn col(wd: Pixels) -> Div { div().flex().flex_col().gap(T::S_3).w(wd) }

impl Gallery {
    fn chat_set(cx: &Context<Self>, f: impl Fn(&mut Chat) + 'static) -> impl Fn(&mut Window, &mut App) + 'static {
        let e = cx.entity().downgrade();
        move |_, cx| { let _ = e.update(cx, |g, cx| { f(&mut g.chat); cx.notify(); }); }
    }

    pub(super) fn chat_body(&mut self, key: &str, title: &str, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        match key {
            "ctx" => self.c_ctx(title),
            "gauge" => self.c_gauge(title),
            "parked" => self.c_parked(title, cx),
            "pkstrip" => self.c_pkstrip(title, cx),
            "wait" => self.c_wait(title, cx),
            "alert" => self.c_alert(title, cx),
            "rec" => self.c_rec(title, cx),
            "pop" => self.c_pop(title, window, cx),
            "chic" => self.c_chic(title),
            "chatrows" => self.c_rows(title, cx),
            "submenu" => self.c_submenu(title, window, cx),
            _ => div().into_any_element(),
        }
    }

    fn c_ctx(&self, title: &str) -> AnyElement {
        let c = |t: Option<f64>, win: f64, at: f64| w::Ctx { tokens: t, window: win, compact_at: at, raised_from: 0. };
        let m = |n: usize, x: w::Ctx, long: bool| w::ctx_meter(("gc-ctx", n), x, long);
        block(title, "A 40 by 4 bar (48 in a sheet row) on --bg3, filled --t2 (--warn past 100k), a 2 by 10 tick at the auto-compact point, the figure mono 12 --t3. No window known: the figure alone. Nothing in it moves.",
            grid(&["In the bar", "In a sheet row"], T::S_8 * 6., vec![
                ("Opus 5.5, 1M", vec![m(0, c(Some(84_200.), 1_000_000., 400_000.), false), m(1, c(Some(84_200.), 1_000_000., 400_000.), true)]),
                ("Haiku, 200k, past 100k", vec![m(2, c(Some(181_500.), 200_000., 167_000.), false), m(3, c(Some(181_500.), 200_000., 167_000.), true)]),
                ("No compact point", vec![m(4, c(Some(52_300.), 1_000_000., 0.), false), m(5, c(Some(52_300.), 1_000_000., 0.), true)]),
                ("No window known", vec![m(6, c(Some(52_300.), 0., 0.), false), m(7, c(Some(52_300.), 0., 0.), true)]),
                ("Not known", vec![m(8, c(None, 1_000_000., 0.), false), cap("(nothing drawn)").into_any_element()]),
            ])).into_any_element()
    }

    fn c_gauge(&self, title: &str) -> AnyElement {
        let g = |n: usize, i: GaugeIn, row: bool| div().w(T::S_8 * 11.).child(w::gauge(("gc-g", n), &gauge_model(&i), row)).into_any_element();
        let opus = |t: f64| gin(t, 1_000_000., 367_000., "Opus 5.5");
        block(title, "The count mono 13/600, tokens 12 --t3, the window and the model right. 40 cells 10 high, 2 apart: --bg3 empty, --t3 filled, --warn past 100k; ticks at 100k (--t2) and the auto-compact point (--t1). No window known: a cell per 10k.",
            div().flex().flex_col().gap(T::S_4)
                .child(grid(&["The card's gauge"], T::S_8 * 11., vec![
                    ("Empty", vec![g(0, opus(0.), false)]),
                    ("Short", vec![g(1, opus(42_300.), false)]),
                    ("Exactly 100k", vec![g(2, opus(100_000.), false)]),
                    ("Long", vec![g(3, opus(123_900.), false)]),
                    ("Small window", vec![g(4, gin(181_500., 200_000., 167_000., "Haiku 4.5"), false)]),
                    ("Over the window", vec![g(5, gin(1_240_000., 1_000_000., 967_000., "Opus 5.5"), false)]),
                    ("No point known", vec![g(6, gin(52_300., 1_000_000., 0., "Sonnet 5.5"), false)]),
                    ("Unknown model, 9k", vec![g(7, gin(9_000., 0., 0., ""), false)]),
                    ("Unknown model, 123.9k", vec![g(8, gin(123_900., 0., 0., ""), false)]),
                    ("Unknown model, 1.2M", vec![g(9, gin(1_200_000., 0., 0., ""), false)]),
                    ("Row form", vec![g(10, opus(123_900.), true)]),
                ]))).into_any_element()
    }

    fn c_parked(&self, title: &str, cx: &Context<Self>) -> AnyElement {
        let s = Self::said(cx);
        let act = move |a: PkAct, wn: &mut Window, cx: &mut App| s(a.key().to_string(), wn, cx);
        let opus = |t: f64| Some(gin(t, 1_000_000., 367_000., "Opus 5.5"));
        let short = parked(PkKind::Chat, "idle", "3 hours ago", true, opus(42_300.));
        let long = parked(PkKind::Chat, "restart", "yesterday", true, opus(123_900.));
        let unknown = parked(PkKind::Chat, "restart", "3 days ago", true, Some(gin(123_900., 0., 0., "")));
        let term = parked(PkKind::Terminal, "manual", "5 minutes ago", true, Some(gin(181_500., 200_000., 167_000., "Haiku 4.5")));
        let shell = parked(PkKind::Shell, "idle", "3 hours ago", false, None);
        let fresh = parked(PkKind::Chat, "manual", "just now", false, None);
        let card = |n: usize, p: &Parked, h: f32| w::parked_card(("gc-pk", n), p).height(h).on_act(act.clone()).on_peek(|_, _| {}).on_dismiss(|_, _| {});
        let pane = |h: f32, wd: Pixels, c: w::ParkedCard| div().flex().flex_col().justify_end().h(px(h)).w(wd).p(T::S_2).bg(T::bg0()).border_1().border_color(T::line()).rounded(T::R_CARD).child(c).into_any_element();
        block(title, "In the pane's place while it is parked: the hollow dot, why and when, Peek; what Resume does; the gauge; the long conversation's note; the actions; why one failed. Short of height, the what, the note and the labels go.",
            div().flex().flex_col().gap(T::S_4)
                .child(cap("A short chat: Resume primary; a long chat: Compact and resume primary, the note"))
                .child(pair(div().w(px(440.)).child(card(0, &short, 0.)), div().w(px(440.)).child(card(1, &long, 0.))))
                .child(cap("In a pane 300 high (the what and the note's rest go), 190 high (the gauge's cells, New session its plus), and 150 wide by 360"))
                .child(div().flex().items_end().gap(T::S_3)
                    .child(pane(300., px(440.), card(8, &long, 300.)))
                    .child(pane(190., px(440.), card(9, &long, 190.)))
                    .child(pane(360., px(150.), card(10, &long, 360.))))
                .child(cap("Unknown model: one cell per 10k, no \"of\"; a Claude terminal, Haiku 4.5's 200k window"))
                .child(pair(div().w(px(440.)).child(card(2, &unknown, 0.)), div().w(px(440.)).child(card(3, &term, 0.))))
                .child(cap("A shell; a chat with no conversation: Resume alone"))
                .child(pair(div().w(px(440.)).child(card(4, &shell, 0.)), div().w(px(440.)).child(card(5, &fresh, 0.))))
                .child(cap("Resuming (the others off); it failed"))
                .child(pair(div().w(px(440.)).child(card(6, &long, 0.).busy(Some(PkAct::Compact))),
                    div().w(px(440.)).child(card(7, &short, 0.).error(Some("Could not resume: the conversation file is gone")))))).into_any_element()
    }

    fn c_pkstrip(&self, title: &str, cx: &Context<Self>) -> AnyElement {
        let p = parked(PkKind::Chat, "idle", "3 hours ago", true, None);
        let r = parked(PkKind::Chat, "restart", "yesterday", true, None);
        let s = Self::said(cx);
        let strip = |n: usize, p: &Parked, wd: f32| { let s = s.clone(); div().w(px(wd)).bg(T::bg1()).child(w::peek_strip(("gc-ps", n), p).on_hide(move |wn, cx| s("hide".into(), wn, cx))).into_any_element() };
        block(title, "While peeking, over the composer: 32 high, the hollow dot, why and when, Sending resumes it, and Hide. Short of room the hint gives way first and whole.",
            div().flex().flex_col().gap(T::S_3)
                .child(cap("Wide")).child(strip(0, &p, 640.))
                .child(cap("Narrow: the hint gives way")).child(strip(1, &r, 340.))
                .child(cap("Narrower: the words are cut")).child(strip(2, &r, 240.))).into_any_element()
    }

    fn c_wait(&self, title: &str, cx: &Context<Self>) -> AnyElement {
        let s = Self::said(cx);
        let wl = |n: usize, t: w::Words, st: Show| { let s = s.clone(); div().w(px(320.)).child(w::wait_line(("gc-w", n), t).show(st).on(move |wn, cx| s("wait".into(), wn, cx))).into_any_element() };
        let perm = || words("Waiting for you: allow ").mono("npm test");
        block(title, "Above the field: the --warn dot in its ring, what it waits on 14/500 --warn on one line, a command mono 13. It goes to the thing itself; hover and press underline the words.",
            grid(&["Rest", "Hover", "Focus"], px(336.), vec![
                ("Permission", vec![wl(0, perm(), Show::Live), wl(1, perm(), Show::Hover), wl(2, perm(), Show::Focus)]),
                ("Question", vec![wl(3, words("Waiting for your answer: Which should I do first?"), Show::Live)]),
                ("And more", vec![wl(4, words("Waiting for you to approve the plan and 2 more"), Show::Live)]),
                ("Too long", vec![wl(5, words("Waiting for a background task: ").mono("npm run build -- --watch --mode production"), Show::Live)]),
                ("Limit", vec![wl(6, words("Waiting for the usage limit: resumes at ").mono("14:00"), Show::Live)]),
            ])).into_any_element()
    }

    fn c_alert(&self, title: &str, cx: &Context<Self>) -> AnyElement {
        let at = |e: w::AlertLine| div().w(px(400.)).child(e).into_any_element();
        let gone = self.chat.alert_gone;
        block(title, "One row above the field: an upload that failed (with Retry), a message that did not go. Two lines at most. Dismiss puts it away.",
            col(px(400.))
                .child(at(w::alert("gc-a0", "Could not upload Screenshot.jpg: the server had a problem (520). Try again").act("Retry", |_, _| {}).dismiss(|_, _| {})))
                .child(at(w::alert("gc-a1", "The message did not go: the server cannot be reached").dismiss(|_, _| {})))
                .child(at(w::alert("gc-a2", "Could not upload Screenshot from the phone, 16 December 2026 at 09.41.22.jpg: the server cannot be reached. Check the connection and try again").act("Retry", |_, _| {}).dismiss(|_, _| {})))
                .child(cap("Retrying"))
                .child(at(w::alert("gc-a3", "Could not upload Screenshot.jpg: the server had a problem (520). Try again").act("Retry", |_, _| {}).busy("Retrying…").dismiss(|_, _| {})))
                .child(live("Live: Dismiss", if gone {
                    w::small_button("gc-a-back", "Show it again", None, Kind::Ghost).on_click({ let f = Self::chat_set(cx, |c| c.alert_gone = false); move |_, wn, cx| f(wn, cx) }).into_any_element()
                } else {
                    at(w::alert("gc-a4", "Could not upload notes.txt: you are signed out. Sign in again").dismiss(Self::chat_set(cx, |c| c.alert_gone = true)))
                }))).into_any_element()
    }

    fn c_rec(&self, title: &str, _cx: &Context<Self>) -> AnyElement {
        // In the composer's box, where it stands in for the field.
        let at = |e: w::Recorder| div().w(px(400.)).px(T::S_3).rounded(T::R_CARD).border_1().border_color(T::line_2()).bg(T::bg2()).child(e).into_any_element();
        block(title, "The field while voice listens: a still red dot, the time, five bars moved by the level (only when it changes), what was heard so far with its end in view, Cancel and Done. Done leaves the words in the field.",
            col(px(400.))
                .child(at(w::recorder("gc-r0", 0).still(9_000).levels([0.5, 0.9, 1., 0.7, 0.4]).words("Open the parked chat and")))
                .child(at(w::recorder("gc-r1", 0).still(31_000).levels([0.25; 5])))
                .child(at(w::recorder("gc-r2", 0).still(64_000).levels([0.4, 0.6, 0.8, 0.6, 0.3]).words("and when it opens again it should pick the same chat as before, not the first one in the list")))
                .child(cap("Speaking; silent (the bars rest at 4); a long take, its end in view."))).into_any_element()
    }

    fn agents_pop(&self, id: &'static str, live_pop: Option<Bounds<Pixels>>, cx: &Context<Self>) -> w::Pop {
        let x = |k: usize| w::row_icon_button(("gc-px", k), IconName::X, "Dismiss").px_0();
        let r = |k: usize, name: &str, sub: &str, tone: &'static str, time: &str| w::row2(("gc-pr", k), name.to_string()).sub(sub.to_string()).dot(tone, false).time(time.to_string()).act(x(k));
        let p = w::pop(id).title("Agents").desc("2 running, 2 finished")
            .head_act(w::small_button("gc-pall", "Dismiss all", None, Kind::Ghost))
            .row(r(0, "Read the seat map", "Reading src/seats/map.js", "ok", "1:06"))
            .row(r(1, "Find the fare rules", "Searching for fare_class", "ok", "0:41"))
            .row(r(2, "Check the fares", "Finished", "idle", "4:12"))
            .row(r(3, "Run the tests", "Stopped: exit 1", "bad", "0:38"))
            .sep()
            .note("A finished agent leaves this list after 5 minutes. Its transcript stays on its Agent row in the chat.");
        if let Some(b) = live_pop { p.trigger(b).focus(&self.chat.pop_focus).on_close(Self::chat_set(cx, |c| c.pop_open = false)) } else { p }
    }

    fn c_pop(&self, title: &str, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let open = self.chat.pop_open;
        let anchor = w::Anchor::of("gc-pop-anchor", window, cx);
        let a = anchor.clone();
        let focus = self.chat.pop_focus.clone();
        let toggle = { let e = cx.entity().downgrade(); move |_: &ClickEvent, wn: &mut Window, cx: &mut App| {
            let _ = e.update(cx, |g, cx| { g.chat.pop_open = !g.chat.pop_open; cx.notify(); });
            wn.focus(&focus, cx);
        } };
        let button = div().relative().flex_none().child(w::icon_count("gc-agents", IconName::Network, 4, "Agents: 4, 2 running", open)).child(anchor.measure())
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .child(div().id("gc-agents-hit").absolute().inset_0().on_click(toggle));
        let b = a.bounds();
        block(title, "A dialog with the menu's surface, for a list of buttons (Agents, Commands, Secrets for this chat). Esc or a press outside closes it and focus goes back to the button.",
            div().flex().flex_col().gap(T::S_4)
                .child(div().flex().items_start().gap(T::S_4).child(self.agents_pop("gc-pop0", None, cx)))
                .child(live("Live: the header's Agents button opens it", div().child(button)
                    .when(open, |d| d.child(deferred(anchored().position(point(b.left(), b.bottom() + T::S_1)).snap_to_window_with_margin(T::S_2).child(self.agents_pop("gc-pop1", Some(b), cx))).with_priority(2)))))).into_any_element()
    }

    fn c_chic(&self, title: &str) -> AnyElement {
        let names = ["message-square", "terminal", "code", "rocket", "bug", "git-branch", "database", "globe"];
        let tints = ["indigo", "sky", "violet", "teal", "rose", "slate"];
        let row = |size: u8| row_of(names.iter().map(|n| w::chat_icon(n, "", size)).collect());
        block(title, "A chat's own icon, in the words' colour or the tint chosen for it. 13 in a strip chip and the jump list, 15 in a panel header, 20 in the picker.",
            div().flex().flex_col().gap(T::S_3)
                .child(cap("13")).child(row(13)).child(cap("15")).child(row(15)).child(cap("20")).child(row(20))
                .child(cap("Tints, only if colours are chosen (O8)"))
                .child(row_of(tints.iter().map(|c| div().flex().items_center().gap(T::S_2).text_size(T::TX_META).text_color(T::t2()).child(w::chat_icon("rocket", c, 20)).child(c.to_string()).into_any_element()).collect()))
                .child(cap("A name the set does not draw: nothing")).child(div().h(T::CHIC_20).child(w::chat_icon("no-such-icon", "", 20)))).into_any_element()
    }

    fn c_rows(&self, title: &str, cx: &Context<Self>) -> AnyElement {
        let s = Self::said(cx);
        let tr = |n: usize, i: Ico, verb: &str| { let s = s.clone(); w::tool_row(("gc-t", n), i, verb.to_string()).on(move |wn, cx| s("tool".into(), wn, cx)) };
        let at = |e: w::ToolRow| div().w(px(360.)).px(T::S_2).child(e).into_any_element();
        let small = line_diff("let seats = map.seats;\nfor s in seats {\n    draw(s);\n}\n", "let seats = map.seats();\nfor s in &seats {\n    draw(s);\n    label(s);\n}\n", None);
        let big_a: String = (0..700).map(|i| format!("row {i}\n")).collect();
        let big_b: String = (0..1204).map(|i| if i % 3 == 0 { format!("row {i} changed\n") } else { format!("row {i}\n") }).collect();
        let big = line_diff(&big_a, &big_b, None);
        let now = w::elapsed::now_ms();
        block(title, "A tool's row is 28 high: its icon, the verb, what it was given in mono, what came back. A running one is on --bg2 with its spinner and time; a failed one's result is --bad. A diff: --bg0, radius 10, a 12 gutter, added and removed on 8% of their colour.",
            div().flex().flex_col().gap(T::S_4)
                .child(grid(&["Rest", "Hover", "Focus"], px(376.), vec![
                    ("Done", vec![at(tr(0, Ico::FileText, "Read").arg(mono("src/seats/map.js")).result("212 lines", None)), at(tr(1, Ico::FileText, "Read").arg(mono("src/seats/map.js")).result("212 lines", None).show(Show::Hover)), at(tr(2, Ico::FileText, "Read").arg(mono("src/seats/map.js")).result("212 lines", None).show(Show::Focus))]),
                    ("Edited", vec![at(tr(3, Ico::Pencil, "Edit").arg(mono("src/seats/map.js")).result(small.counts(), None))]),
                    ("Running", vec![at(tr(4, Ico::Terminal, "Bash").arg(mono("npm test")).running(now - 12_000))]),
                    ("Failed", vec![at(tr(5, Ico::Terminal, "Bash").arg(mono("npm run lint")).result("exit 1", Some(Ico::AlertCircle)).failed(true))]),
                    ("A group, folded", vec![at(tr(6, Ico::FileText, "Read 4 files").group(false))]),
                    ("A group, open", vec![at(tr(7, Ico::FileText, "Read 4 files").group(true))]),
                ]))
                .child(cap("A diff"))
                .child(div().w(px(520.)).child(w::diff_view("gc-d0", "src/seats/map.js", &small)))
                .child(cap("Over 400 lines"))
                .child(div().w(px(520.)).child(w::diff_view("gc-d1", "src/fares/table.rs", &big).on_all(|_, _| {})))
                .child(cap("A day between messages"))
                .child(div().w(px(520.)).child(w::day_label("Yesterday")))
                .child(cap("An upload; a scheduled message"))
                .child(div().w(px(520.)).flex().flex_col().gap(T::S_2)
                    .child(w::upload_row("gc-u0", "Screenshot from the phone, 16 December 2026.jpg", 0.42))
                    .child(w::upload_row("gc-u1", "notes.txt", 1.))
                    .child(w::sched_row("gc-s0", "Tonight 22:00", "Run the full suite again and tell me what failed").on_edit(|_, _| {}).on_cancel(|_, _| {}))
                    .child(w::sched_row("gc-s1", "Tomorrow 09:00", "Merge the branch").on_edit(|_, _| {}).on_cancel(|_, _| {}))
                    .child(w::sched_more("gc-s-more", "2 more", |_, _| {})))).into_any_element()
    }

    /// The rows the live menu shows, from the gallery's own state (the
    /// menu's model: a kept row's switch and the submenu's tick follow it).
    fn model_menu(c: &Chat) -> Vec<MenuRow> {
        vec![
            MenuRow::title("Model"),
            MenuRow::item("opus", "Opus 5.5").desc("For complex work and everyday tasks").on(true),
            MenuRow::item("sonnet", "Sonnet 5.5").desc("Fast, for most tasks"),
            MenuRow::item("effort", "Effort").value(EFFORTS[c.effort]).sep().more(
                std::iter::once(MenuRow::title("Effort")).chain(std::iter::once(MenuRow::desc_line("How hard it thinks before it answers")))
                    .chain(EFFORTS.iter().enumerate().map(|(i, e)| MenuRow::item(format!("effort-{i}"), *e).on(i == c.effort))).collect()),
            MenuRow::item("think", "Extended thinking").switch(c.think),
            MenuRow::item("fast", "Fast mode").unavailable("This server cannot switch to it in a running chat"),
            MenuRow::note("A change applies from the next message."),
        ]
    }

    fn c_submenu(&self, title: &str, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let top = Self::model_menu(&self.chat);
        let still = |id: &'static str, rows: &[MenuRow], hi: Option<usize>| w::still_menu(id, rows, hi, false).shadow(vec![]).into_any_element();
        let sub = w::sub_rows(&top, "effort").unwrap_or_default();
        let anchor = w::Anchor::of("gc-sm-anchor", window, cx);
        let a = anchor.clone();
        let e = cx.entity().downgrade();
        let said = Self::said(cx);
        let open = move |_: &ClickEvent, _: &mut Window, cx: &mut App| {
            let e2 = e.clone();
            let model: w::menu::Model = Rc::new(move |cx: &App| e2.upgrade().map(|g| Gallery::model_menu(&g.read(cx).chat)).unwrap_or_default());
            let rows = model(cx);
            let opts = MenuOpts { opener: Some("gc-sm".into()), model: Some(model), ..Default::default() };
            let (e3, s) = (e.clone(), said.clone());
            w::open_menu(cx, Placement::Below(a.bounds()), rows, opts, move |id, wn, cx| {
                let _ = e3.update(cx, |g, cx| {
                    if id == "think" { g.chat.think = !g.chat.think; }
                    if let Some(i) = id.strip_prefix("effort-").and_then(|i| i.parse::<usize>().ok()) { g.chat.effort = i.min(EFFORTS.len() - 1); }
                    cx.notify();
                });
                s(id, wn, cx);
            });
        };
        block(title, "A row with more opens its rows in the menu's place, with a way back (its first row, Left or Backspace). A kept row (a switch) stays open as it changes. An unavailable row says why, and cannot be picked.",
            div().flex().flex_col().gap(T::S_4)
                .child(div().flex().items_start().gap(T::S_4)
                    .child(div().flex().flex_col().gap(T::S_2).child(cap("The menu")).child(still("gc-sm0", &top, Some(3))))
                    .child(div().flex().flex_col().gap(T::S_2).child(cap("Its Effort row opened in place")).child(still("gc-sm1", &sub, Some(0))))
                    .child(div().flex().flex_col().gap(T::S_2).child(cap("The kept row, focused")).child(still("gc-sm2", &top, Some(4)))))
                .child(live("Live: the model menu, Effort opens in place, Extended thinking stays open as it changes", div().relative()
                    .child(w::small_button("gc-sm", "Opus 5.5", Some(IconName::ChevronDown), Kind::Default).on_click(open)).child(anchor.measure())))).into_any_element()
    }
}
