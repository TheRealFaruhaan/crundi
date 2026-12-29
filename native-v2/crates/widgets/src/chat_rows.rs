//! DS › Chat panel: the rows of a turn and of the composer's top
//! (chat-log.css, chat-composer.css). Each takes finished values.
//!
//! - `tool_row` (`.cc-trow`): 28 high, the width of its column and 8 out on
//!   each side, radius 8: the tool's icon 13 `t3` (a group's chevron, down
//!   while open), the verb 13/500 `t1` (at most 45%), what it was given mono
//!   12 `t2`, the result mono 12 `t3` (its own icon 13 before it); `bg2` on
//!   hover and while it runs (a spinner and the time it has run, the one
//!   clock), the result `bad` when it failed. The ring inside for the keys.
//!   What it was given is one line, its line breaks spaces (GPUI PATCH.md
//!   (m)); at a chat text over 18 px the row is as high as its line.
//! - `diff_view` (`.cc-diff`): `bg0`, a `line` edge, radius 10, 12 mono: the
//!   head (the path, cut at its end, and "+N −M" in `ok` and `bad`) over the
//!   lines, at most 420 high, scrolling both ways; each line a 12 gutter (the
//!   sign) and its text kept as it is, added on `ok` at 8% in `ok`, removed
//!   on `bad` at 8% in `bad`. Over 400 lines, "Show all 1,204 lines".
//! - `day_label` (`.cc-day`): mono 11/500 `t3`, centred, 12 above and under.
//! - `upload_row` (`.cc-up`): 24 high, 12 in: the name 12 `t2`, the bar (4
//!   high, at least 40, `bg3`, its fill `t2`; twice the name's share of the
//!   room) and the share mono 12 `t3`, "saving" once it is all sent.
//! - `sched_row` (`.cc-srow`): 32 high, a dashed `line_2` edge, radius 8, 12
//!   in at the start and 4 at the end: the clock 13 `t3`, when 12 `t2` (its
//!   times mono, `when_mono`), the
//!   message 12.5 `t2` cut at its end, then Edit and Cancel (24 row icon
//!   buttons). `sched_more` ("2 more"): 12 `t2`, 24 high, under the rows.

use crate::part::{act, ico, pressed, Act, Feel, Show, Words};
use crate::{IconName, Kind};
use crundi_core::diff::{Diff, Kind as DKind};
use crundi_theme::{Ico, T};
use gpui::{prelude::FluentBuilder as _, *};

// ─── Tool row ───

pub fn tool_row(id: impl Into<ElementId>, icon: Ico, verb: impl Into<SharedString>) -> ToolRow {
    ToolRow { id: id.into(), icon, verb: verb.into(), arg: Words::default(), res: SharedString::default(), res_icon: None, runs: Vec::new(), go: None, since: None, busy: false, failed: false, group: None, sans: false, fs: 1., show: Show::Live, on: None }
}

#[derive(IntoElement)]
pub struct ToolRow {
    id: ElementId, icon: Ico, verb: SharedString, arg: Words, res: SharedString, res_icon: Option<Ico>,
    runs: Vec<(SharedString, Hsla)>, go: Option<SharedString>, since: Option<i64>, busy: bool, failed: bool, group: Option<bool>, sans: bool, fs: f32, show: Show, on: Option<Act>,
}

impl ToolRow {
    /// What it was given (a path, a command), mono.
    pub fn arg(mut self, a: impl Into<Words>) -> Self { self.arg = a.into(); self }
    /// What came back ("+18 −4", "12 lines"), with its own icon.
    pub fn result(mut self, r: impl Into<SharedString>, icon: Option<Ico>) -> Self { self.res = r.into(); self.res_icon = icon; self }
    /// It runs, since this time (ms): `bg2`, a spinner and its time.
    pub fn running(mut self, since: i64) -> Self { self.since = Some(since); self }
    /// Something under it runs (a group): `bg2`, a spinner in the icon's place, the result kept.
    pub fn busy(mut self, on: bool) -> Self { self.busy = on; self }
    /// The result in coloured pieces ("+18" `ok`, "−4" `bad`; "2 failed" `bad`, " · 6 tools"), mono 12.
    pub fn result_runs(mut self, runs: Vec<(SharedString, Hsla)>) -> Self { self.runs = runs; self }
    /// A way somewhere at the right (an agent's "Transcript ›"): 13 `t2`, its chevron after.
    pub fn go(mut self, label: impl Into<SharedString>) -> Self { self.go = Some(label.into()); self }
    /// What it was given in the text's own face (a group's summary), not mono.
    pub fn sans(mut self) -> Self { self.sans = true; self }
    /// The chat's text scale (its Aa).
    pub fn fs(mut self, f: f32) -> Self { self.fs = f; self }
    pub fn failed(mut self, on: bool) -> Self { self.failed = on; self }
    /// A group's row: its chevron in the icon's place, open or not.
    pub fn group(mut self, open: bool) -> Self { self.group = Some(open); self }
    pub fn show(mut self, s: Show) -> Self { self.show = s; self }
    /// Opens its detail (or the group).
    pub fn on(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.on = Some(act(f)); self }
}

impl RenderOnce for ToolRow {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let ToolRow { id, icon, verb, arg, res, res_icon, runs, go, since, busy, failed, group, sans, fs, show, on } = self;
        let words = [verb.to_string(), arg.plain().to_string()].into_iter().filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ");
        let name: SharedString = words.into();
        let running = since.is_some();
        let icon = match group { Some(true) => Ico::ChevronDown, Some(false) => Ico::ChevronRight, None => icon };
        let res_c = if failed { T::bad() } else { T::t3() };
        let (tx, meta) = (T::TX * fs, T::TX_META * fs);
        let mono = |d: Div| d.font_family(T::MONO_DS).text_size(meta);
        // (28 high, as the web's; at a large chat text the row is as high as
        // its line, so a row's words never reach into the next row's: E.)
        let d = div().id(id).flex().items_center().gap(T::S_2).min_w_0().h(T::H_SM.max((tx * T::LH).ceil())).mx(-T::S_2).px(T::S_2).rounded(T::R_CTL)
            .text_size(tx).line_height(relative(T::LH)).text_color(T::t1())
            .when(running || busy, |d| d.bg(T::bg2()))
            .aria_label(name.clone()).when_some(group, |d, open| d.aria_expanded(open))
            .child(crate::find::mark(name))
            .child(div().flex().flex_none().items_center().justify_center().size(T::IC_ROW).text_color(if failed && group.is_none() { T::bad() } else { T::t3() })
                .child(if running || busy { crate::spinner(T::SPIN).into_any_element() } else { ico(icon, T::IC_ROW).into_any_element() }))
            .when(!verb.is_empty(), |d| d.child(div().flex_none().max_w(relative(0.45)).truncate().font_weight(T::W_500).child(verb)))
            .child(div().flex_1().min_w_0().truncate().text_color(T::t2()).map(|d| if sans { d } else { mono(d) }).child(arg.plain()))
            .when(running, |d| d.child(mono(div()).flex_none().text_color(T::t3()).child(crate::elapsed("t", since.unwrap_or(0)))))
            .when(!running && !runs.is_empty(), |d| d.child(mono(div()).flex().flex_none().whitespace_nowrap().text_color(T::t3())
                .children(runs.into_iter().map(|(t, c)| div().text_color(c).child(t)))))
            .when(!running && (!res.is_empty() || res_icon.is_some()), |d| d.child(mono(div()).flex().flex_none().items_center().gap(T::S_1).whitespace_nowrap().text_color(res_c)
                .when_some(res_icon, |d, i| d.child(ico(i, T::IC_ROW))).child(res)))
            .when_some(go, |d, g| d.child(div().flex().flex_none().items_center().gap(T::S_1).whitespace_nowrap().text_color(T::t2()).child(g).child(ico(Ico::ChevronRight, T::IC_ROW))));
        pressed(d, Feel { hover: T::bg2(), press: T::bg2(), show, lit: None }, on)
    }
}

// ─── Diff ───

/// "1,204": a count with its thousands apart, as the web's toLocaleString.
pub fn thousands(n: usize) -> String {
    let s = n.to_string();
    let mut out = String::new();
    for (i, c) in s.chars().enumerate() { if i > 0 && (s.len() - i) % 3 == 0 { out.push(','); } out.push(c); }
    out
}

pub fn diff_view(id: impl Into<ElementId>, path: impl Into<SharedString>, d: &Diff) -> DiffView {
    DiffView { id: id.into(), path: path.into(), d: d.clone(), on_all: None }
}

#[derive(IntoElement)]
pub struct DiffView { id: ElementId, path: SharedString, d: Diff, on_all: Option<Act> }

impl DiffView {
    /// "Show all N lines": the caller makes the diff again with no limit.
    pub fn on_all(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.on_all = Some(act(f)); self }
}

impl RenderOnce for DiffView {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let DiffView { id, path, d, on_all } = self;
        let line = |k: DKind, t: String| {
            let (sign, ground, ink, gut) = match k {
                DKind::Add => ("+", Some(T::ok_8()), T::ok(), T::ok()),
                DKind::Del => ("\u{2212}", Some(T::bad_8()), T::bad(), T::bad()),
                DKind::Same => ("", None, T::t2(), T::t3()),
            };
            div().flex().pr(T::S_3).whitespace_nowrap().text_color(ink).when_some(ground, |d, g| d.bg(g))
                .child(div().flex_none().w(T::DIFF_GUTTER).ml(T::S_2).mr(T::S_1).flex().justify_center().text_color(gut).child(sign))
                // A line kept as it is (`white-space: pre`): an empty one keeps its height.
                .child(div().flex_none().child(if t.is_empty() { " ".to_string() } else { t }))
        };
        let more = d.more > 0;
        div().id(id).flex().flex_col().min_w_0().rounded(T::R_DIFF).border_1().border_color(T::line()).bg(T::bg0()).overflow_hidden()
            .font_family(T::MONO_DS).text_size(T::TX_META).line_height(relative(T::LH))
            .aria_label(format!("{path}: {}", d.counts()))
            .child(div().flex().items_center().gap(T::S_2).py(T::S_1).px(T::S_3).border_b_1().border_color(T::line()).text_color(T::t3())
                .child(div().flex_1().min_w_0().truncate().child(path.clone()))
                // Nothing removed: "+N" alone, never a red "−0" (the web's countsHtml).
                .child(div().flex().flex_none().gap(T::S_1)
                    .child(div().text_color(T::ok()).child(format!("+{}", d.add)))
                    .when(d.del > 0, |e| e.child(div().text_color(T::bad()).child(format!("\u{2212}{}", d.del))))))
            .child(div().id("b").flex().max_h(T::DIFF_MAX_H).overflow_scroll().py(T::S_1)
                .child(div().flex_none().min_w_full().flex().flex_col().children(d.lines.into_iter().map(|l| line(l.kind, l.text)))))
            .when(more, |el| el.child(div().flex().mx(T::S_3).mt(T::S_1).mb(T::S_2).child(
                crate::small_button("all", format!("Show all {} lines", thousands(d.total)), None, Kind::Ghost)
                    .when_some(on_all, |b, f| b.on_click(move |_, w, cx| f(w, cx))))))
    }
}

// ─── Day label ───

pub fn day_label(text: impl Into<SharedString>) -> Div {
    div().my(T::S_3).flex().justify_center().whitespace_nowrap().font_family(T::MONO_DS).text_size(T::TX_SMALL).font_weight(T::W_500)
        .line_height(relative(T::LH)).text_color(T::t3()).child(text.into())
}

// ─── Upload row ───

/// `share`: 0 to 1.
pub fn upload_row(id: impl Into<ElementId>, name: impl Into<SharedString>, share: f32) -> Stateful<Div> {
    let s = if share.is_finite() { share.clamp(0., 1.) } else { 0. };
    let name: SharedString = name.into();
    // All of it sent, the server is saving it (the web's `p >= 1 ? 'saving'`).
    let pct = if s >= 1. { "saving".to_string() } else { format!("{}%", (s * 100.).round() as i32) };
    div().id(id).flex().items_center().gap(T::S_2).min_w_0().h(T::UP_ROW_H).px(T::S_3)
        .role(Role::ProgressIndicator).aria_label(format!("{name}, {pct}"))
        // The name `flex: 1 1 auto`, the bar `2 1 0` (chat-composer.css): what
        // is left past the name's words goes a third to it, two to the bar.
        .child(div().flex_auto().min_w_0().truncate().text_size(T::TX_META).text_color(T::t2()).child(name))
        .child(div().relative().flex_basis(px(0.)).flex_shrink_1().map(|mut d| { d.style().flex_grow = Some(2.); d }).min_w(T::UP_BAR_MIN).h(T::CTX_BAR_H).rounded(T::CTX_BAR_H / 2.).bg(T::bg3()).overflow_hidden()
            .child(div().absolute().top_0().bottom_0().left_0().w(relative(s)).rounded(T::CTX_BAR_H / 2.).bg(T::t2())))
        .child(div().flex_none().min_w(T::MONO_4CH).flex().justify_end().font_family(T::MONO_DS).text_size(T::TX_META).line_height(relative(1.)).text_color(T::t3()).child(pct))
}

// ─── Scheduled message row ───

pub fn sched_row(id: impl Into<ElementId>, when: impl Into<SharedString>, text: impl Into<SharedString>) -> SchedRow {
    SchedRow { id: id.into(), when: when.into(), text: text.into(), edit: None, cancel: None }
}

#[derive(IntoElement)]
pub struct SchedRow { id: ElementId, when: SharedString, text: SharedString, edit: Option<Act>, cancel: Option<Act> }

impl SchedRow {
    pub fn on_edit(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.edit = Some(act(f)); self }
    pub fn on_cancel(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.cancel = Some(act(f)); self }
}

impl RenderOnce for SchedRow {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let SchedRow { id, when, text, edit, cancel } = self;
        let tool = |key: &'static str, i: IconName, tip: &'static str, f: Option<Act>| div().flex_none().text_color(T::t2())
            .child(crate::part::row_ib(key, i, tip).when_some(f, |b, f| b.on_click(move |_, w, cx| f(w, cx))));
        div().id(id).flex().items_center().gap(T::S_2).min_w_0().h(T::PK_STRIP_H).pl(T::S_3).pr(T::S_1)
            .border_1().border_dashed().border_color(T::line_2()).rounded(T::R_CTL).text_color(T::t2())
            .aria_label(format!("Scheduled {when}: {text}"))
            .child(div().flex().flex_none().text_color(T::t3()).child(ico(Ico::Clock, T::IC_ROW)))
            .child(when_mono(&when).text_size(T::TX_META))
            .child(div().flex_1().min_w_0().truncate().text_size(T::TX_DESC).child(text))
            .child(tool("edit", IconName::Pencil, "Edit", edit))
            .child(tool("cancel", IconName::X, "Cancel", cancel))
    }
}

/// When a scheduled message goes, "tomorrow 09:00": its times mono (the
/// web's `whenHtml`), the words in the UI face, on one line.
pub fn when_mono(when: &str) -> Div {
    let mut d = div().flex().flex_none().items_baseline().whitespace_nowrap();
    for (i, part) in when.split(' ').enumerate() {
        let mono = part.len() >= 4 && part.contains(':') && part.chars().all(|c| c.is_ascii_digit() || c == ':');
        if i > 0 { d = d.child(" "); }
        d = d.child(if mono { div().font_family(T::MONO_DS).child(part.to_string()) } else { div().child(part.to_string()) });
    }
    d
}

/// "2 more" under the scheduled rows.
pub fn sched_more(id: impl Into<ElementId>, label: impl Into<SharedString>, f: impl Fn(&mut Window, &mut App) + 'static) -> Stateful<Div> {
    let on = act(f);
    let d = div().id(id).flex_none().self_start().ml(T::S_2).px(T::S_1).rounded(T::R_CTL).text_size(T::TX_META).line_height(T::UP_ROW_H).text_color(T::t2()).child(label.into());
    pressed(d, Feel { hover: T::bg2(), press: T::bg3(), show: Show::Live, lit: Some(T::t1()) }, Some(on))
}

#[cfg(test)]
#[path = "../../testkit/src/overlap.rs"]
mod overlap;

#[cfg(test)]
mod tests {
    use super::thousands;
    use super::overlap::{crossing, find, texts};
    use crundi_theme::{Ico, T};
    use gpui::{div, prelude::*, px, size, Context, IntoElement, Render, TestAppContext, Window};

    /// A Bash call's folded row with a 20-line command (a heredoc), and a row under it.
    struct Rows { fs: f32 }
    impl Render for Rows {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            let cmd = format!("cat > notes.txt <<'EOF'\n{}\nEOF", (1..=20).map(|i| format!("line {i} of the note")).collect::<Vec<_>>().join("\n"));
            div().size_full().p(px(16.)).flex().flex_col()
                .child(super::tool_row("a", Ico::Terminal, "Bash").arg(cmd).result_runs(vec![("12 lines".into(), T::t3())]).fs(self.fs))
                .child(super::tool_row("b", Ico::Terminal, "Bash").arg("ls -la").fs(self.fs))
        }
    }

    #[gpui::test]
    fn a_folded_rows_command_is_one_line_however_many_it_has(cx: &mut TestAppContext) {
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crate::init(cx); });
        for fs in [1., 24. / 13.] {
            for w in [360., 1200.] {
                let (_, vcx) = cx.add_window_view(|_, _| Rows { fs });
                vcx.simulate_resize(size(px(w), px(400.)));
                let all = texts(vcx);
                let (cmd, under) = (find(&all, "line 1 of"), find(&all, "ls -la"));
                assert_eq!(cmd.lines, 1, "{w} wide at {fs}: the command in one line, not {}", cmd.lines);
                assert!(cmd.at.bottom() <= under.at.top(), "{w} at {fs}: the command ends ({:?}) above the row under it ({:?})", cmd.at, under.at);
                assert_eq!(crossing(&all), vec![], "{w} at {fs}: no text over another");
            }
        }
    }

    /// The approval's wait line, its command longer than the line (next-2.md E).
    struct Wait { w: f32 }
    impl Render for Wait {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            // (As the server words it: the command, lines and all, after "allow ".)
            let cmd = "set -e\nscp dist/lane-1.json deploy@tides.example.com:/srv/market/lanes/lane-1.json\nscp dist/lane-2.json deploy@tides.example.com:/srv/market/lanes/lane-2.json";
            let words = crate::words("Waiting for you: allow ").mono(cmd);
            // (Where the chat puts it: under the log, in its column, 8 in.)
            div().size_full().p(px(16.)).flex().flex_col()
                .child(div().w_full().max_w(px(self.w)).flex_none().px(px(8.)).child(crate::wait_line("wait-line", words).code(T::TX_META)))
        }
    }

    #[gpui::test]
    fn a_wait_line_too_long_for_its_width_ends_with_an_ellipsis(cx: &mut TestAppContext) {
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crate::init(cx); });
        for w in [420., 836.] {
            let (_, vcx) = cx.add_window_view(|_, _| Wait { w });
            vcx.simulate_resize(size(px(1440.), px(300.)));
            let all = texts(vcx);
            let (line, cmd) = (find(&all, "Waiting for you"), find(&all, "set -e"));
            assert!(cmd.drawn.ends_with('\u{2026}'), "{w} wide: the line is cut with an ellipsis, it draws {:?}", cmd.drawn);
            assert!(cmd.at.right() <= px(16. + w - 8. + 0.5) && cmd.at.left() >= line.at.right() - px(0.5), "{w} wide: the command after the words, inside the line ({:?}, {:?})", line.at, cmd.at);
            // F18: the code at the chat's 12 (the web's `.cc-wait .ds-wait__words code`), the words at 14, on one line.
            assert_eq!(cmd.at.size.height, (T::TX_META * T::LH).round(), "{w} wide: the command drawn at 12 ({:?})", cmd.at);
            assert_eq!(line.at.size.height, (T::TX_TITLE * T::LH).round(), "{w} wide: the words at 14 ({:?})", line.at);
            assert!((cmd.at.center().y - line.at.center().y).abs() <= px(0.5), "{w} wide: the command on the words' line ({:?}, {:?})", line.at, cmd.at);
        }
    }

    /// A cut text's line breaks as one space each (vendor/gpui PATCH.md (m), F41): `\r\n` one
    /// (a no-break space, byte for byte), `\r` and `\n` one each; a highlight that ends between
    /// the `\r` and the `\n` (a run's end inside the pair) still draws, on one line.
    struct Breaks;
    impl Render for Breaks {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            let t = "one\r\ntwo\rthree\nfour";
            let hl = gpui::HighlightStyle { color: Some(T::bad()), ..Default::default() };
            div().size_full().p(px(16.)).flex().flex_col()
                .child(div().w(px(600.)).truncate().child(gpui::StyledText::new(t).with_highlights([(0..4, hl)])))
                .child(div().w(px(600.)).child("under"))
        }
    }

    #[gpui::test]
    fn a_cut_texts_line_breaks_draw_as_one_space_each(cx: &mut TestAppContext) {
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crate::init(cx); });
        let (_, vcx) = cx.add_window_view(|_, _| Breaks);
        vcx.simulate_resize(size(px(900.), px(300.)));
        let all = texts(vcx);
        let t = find(&all, "one");
        assert_eq!(t.drawn, "one\u{a0}two three four", "one space a break, \\r\\n one");
        assert_eq!((t.lines, t.text.len()), (1, "one\r\ntwo\rthree\nfour".len()), "one line, byte for byte");
        assert_eq!(crossing(&all), vec![], "nothing drawn over the line under it");
    }

    /// F58: runs whose ends fall inside two `\r\n` pairs, one emptied on the way: each end moves
    /// past its pair once, and no run ends inside a character.
    #[test]
    fn runs_ending_inside_two_line_break_pairs_end_after_them() {
        let style = gpui::TextStyle { white_space: gpui::WhiteSpace::Nowrap, text_overflow: Some(gpui::TextOverflow::Truncate("\u{2026}".into())), ..Default::default() };
        let run = |len| style.to_run(len);
        let mut runs = vec![run(2), run(1), run(2), run(2)];
        let text = gpui::crundi_one_line("a\r\nb\r\nc".into(), &style, &mut runs);
        assert_eq!(text.as_ref(), "a\u{a0}b\u{a0}c");
        assert_eq!(runs.iter().map(|r| r.len).collect::<Vec<_>>(), [3, 3, 1]);
        assert!(runs.iter().scan(0, |at, r| { *at += r.len; Some(*at) }).all(|at| text.is_char_boundary(at)));
    }

    #[test]
    fn counts_read_with_their_thousands_apart() {
        assert_eq!([thousands(0), thousands(400), thousands(1204), thousands(1_000_000)], ["0", "400", "1,204", "1,000,000"]);
    }
}
