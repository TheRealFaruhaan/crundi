//! The run's changes: the files of its diff at the left, the one chosen in
//! Git's own view (`DiffView`: unified or side by side, colours, find). It
//! stands over Detail in the tab, or in a window of its own.
//!
//! The server gives one text (`/api/factory-runs/diff`, git's own format);
//! `files` reads it on the background executor.

use super::{hint, sizes as z};
use crate::factories::{answers::{b, s}, run::{self, page::Page}};
use crate::util::enc;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use crundi_workspace::{git::diff::{model::DiffFile, view::DiffView}, wins};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};

const TITLE: &str = "The run\u{2019}s changes";

#[derive(Default)]
enum Got { #[default] Reading, Failed(String), Here { files: Vec<(DiffFile, SharedString)>, cut: bool } }

pub struct DiffPage {
    id: String,
    project: String,
    short: String,
    branch: String,
    got: Got,
    on: usize,
    view: Option<Entity<DiffView>>,
    list: UniformListScrollHandle,
    focus: FocusHandle,
    /// In a window of its own: no way back over it.
    own: bool,
    narrow: bool,
    /// Counts the reads: an older one's answer is let go.
    gn: u64,
}

/// Open the changes of the run on show, over its Detail; the window of the same comes to the front instead.
pub fn open(page: &Entity<Page>, cx: &mut App) {
    let (id, project) = { let p = page.read(cx); (p.id.clone(), p.run.read(cx).project.clone()) };
    let v = page.read(cx).value(cx);
    let short = crundi_core::flow::live::short(&v);
    if wins::view_open(&project, &title(&short), cx).is_some() { wins::open_view(&project, &title(&short), IconName::GitBranch, cx.new(|_| gpui::Empty), cx); return; }
    let branch = s(&v, "branch");
    let d = cx.new(|cx| DiffPage { id, project, short, branch, got: Got::Reading, on: 0, view: None, list: UniformListScrollHandle::new(), focus: cx.focus_handle().tab_index(0).tab_stop(true), own: false, narrow: false, gn: 0 });
    d.update(cx, |d, cx| d.read(cx));
    page.update(cx, |p, cx| p.set_diff(Some(d), cx));
}
fn title(short: &str) -> String { if short.is_empty() { TITLE.into() } else { format!("{TITLE}, {short}") } }

impl DiffPage {
    fn read(&mut self, cx: &mut Context<Self>) {
        self.gn += 1;
        let (gn, path, me) = (self.gn, format!("/api/factory-runs/diff?id={}", enc(&self.id)), cx.weak_entity());
        self.got = Got::Reading;
        cx.notify();
        cx.defer(move |cx| crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| {
            let (text, cut) = match r {
                Ok(v) if b(&v, "ok") => (s(&v, "diff"), b(&v, "truncated")),
                Ok(v) => return failed(&me, gn, s(&v, "error"), cx),
                Err(e) => return failed(&me, gn, e, cx),
            };
            cx.spawn(async move |cx: &mut AsyncApp| {
                let files = cx.background_executor().spawn(async move { files(&text) }).await;
                let _ = me.update(cx, |d, cx| if d.gn == gn {
                    d.got = Got::Here { files: files.into_iter().map(|f| { let name = named(&f); (f, name) }).collect(), cut };
                    d.choose(0, cx);
                });
            }).detach();
        }));
    }
    fn choose(&mut self, i: usize, cx: &mut Context<Self>) {
        let Got::Here { files, .. } = &self.got else { return };
        self.on = i;
        let (f, narrow) = (files.get(i).map(|f| f.0.clone()), self.narrow);
        self.view = f.map(|f| cx.new(|cx| DiffView::new(f, &[], false, narrow, cx)));
        self.list.scroll_to_item(i, ScrollStrategy::Nearest);
        cx.notify();
    }
    fn step(&mut self, by: isize, cx: &mut Context<Self>) {
        let Got::Here { files, .. } = &self.got else { return };
        let to = (self.on as isize + by).clamp(0, files.len().saturating_sub(1) as isize) as usize;
        if to != self.on { self.choose(to, cx); }
    }
    /// Out of the tab, into a window of its own.
    fn out(me: &Entity<Self>, cx: &mut App) {
        let (project, short) = me.update(cx, |d, cx| { d.own = true; cx.notify(); (d.project.clone(), d.short.clone()) });
        if wins::open_view(&project, &title(&short), IconName::GitBranch, me.clone(), cx).is_none() { return me.update(cx, |d, _| d.own = false); }
        run::with_page(cx, |p, cx| p.set_diff(None, cx));
    }
    pub fn state(&self) -> Value {
        match &self.got {
            Got::Reading => json!({ "reading": true }),
            Got::Failed(why) => json!({ "error": why }),
            Got::Here { files, cut } => json!({ "files": files.iter().map(|f| f.1.to_string()).collect::<Vec<_>>(), "on": self.on, "cut": cut, "window": self.own, "lines": self.view.is_some() }),
        }
    }
}
fn failed(me: &WeakEntity<DiffPage>, gn: u64, why: String, cx: &mut App) {
    let _ = me.update(cx, |d, cx| if d.gn == gn { d.got = Got::Failed(if why.is_empty() { "The diff could not be read".into() } else { why }); cx.notify(); });
}

impl Focusable for DiffPage { fn focus_handle(&self, _: &App) -> FocusHandle { self.focus.clone() } }

impl Render for DiffPage {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("fx-run-diff");
        let (me, was) = (cx.entity().downgrade(), self.narrow);
        let probe = canvas(move |b, _, cx| { let n = b.size.width < z::DIFF_WIDE; if n != was { let me = me.clone(); cx.defer(move |cx| { let _ = me.update(cx, |d, cx| { d.narrow = n; if let Some(v) = &d.view { v.update(cx, |v, cx| v.set_compact(n, cx)); } cx.notify(); }); }); } }, |_, _, _, _| {}).absolute().top_0().left_0().size_full();
        let head = (!self.own).then(|| {
            let me = cx.entity();
            div().flex().flex_none().items_center().gap(T::S_2).w_full().h(T::PH_H).px(T::S_3).border_b_1().border_color(T::line()).bg(T::bg1())
                .child(w::small_button("run-diff-back", "Detail", Some(IconName::ChevronLeft), w::Kind::Ghost).on_click(|_, _, cx| cx.defer(|cx| run::with_page(cx, |p, cx| p.set_diff(None, cx)))))
                .child(div().flex_none().text_size(T::TX).font_weight(T::W_500).child(TITLE))
                .child(div().flex_1().min_w_0().flex().items_center().gap(T::S_1).text_color(T::t3()).when(!self.branch.is_empty(), |d| d.child(w::ico(Ico::Branch, T::IC)).child(div().min_w_0().truncate().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t2()).child(self.branch.clone()))))
                .child(w::ico_button("run-diff-out", Ico::Window, "Open in a window").on_click(move |_, _, cx| { let me = me.clone(); cx.defer(move |cx| DiffPage::out(&me, cx)); }))
        });
        let mid = |t: AnyElement| div().flex_1().w_full().min_h_0().flex().items_center().justify_center().p(T::S_4).child(t).into_any_element();
        let body = match &self.got {
            Got::Reading => mid(hint("Reading the diff").into_any_element()),
            Got::Failed(why) => mid(w::failed("run-diff-failed", why.clone(), Some(w::act({ let me = cx.entity(); move |_, cx| { let me = me.clone(); cx.defer(move |cx| me.update(cx, |d, cx| d.read(cx))); } }))).into_any_element()),
            Got::Here { files, .. } if files.is_empty() => mid(hint("No changes").into_any_element()),
            Got::Here { files, cut } => {
                let me = cx.entity();
                let n = files.len();
                let names = uniform_list("run-diff-files", n, move |range, _, cx| {
                    let d = me.read(cx);
                    let Got::Here { files, .. } = &d.got else { return vec![] };
                    let on = d.on;
                    range.filter_map(|i| files.get(i).map(|f| file_row(i, &f.0, f.1.clone(), i == on, &me))).collect()
                }).track_scroll(&self.list).size_full().py(T::S_1);
                let names = div().id("run-diff-names").role(Role::List).aria_label("Changed files").track_focus(&self.focus)
                    .on_key_down(cx.listener(|d, e: &KeyDownEvent, _, cx| match e.keystroke.key.as_str() { "down" => { d.step(1, cx); cx.stop_propagation(); } "up" => { d.step(-1, cx); cx.stop_propagation(); } _ => {} })).child(names);
                let col = self.narrow;
                div().flex_1().min_h_0().w_full().flex().when(col, |d| d.flex_col())
                    .child(names.flex_none().map(|d| if col { d.w_full().h(z::DIFF_ROW_H * (n.min(z::DIFF_FEW) as f32) + T::S_2).border_b_1() } else { d.h_full().w(z::DIFF_NAMES_W).border_r_1() }).border_color(T::line()).bg(T::bg1()))
                    .child(div().flex_1().min_w_0().min_h_0().flex().flex_col()
                        .when(*cut, |d| d.child(div().flex_none().p(T::S_2).child(w::notice("run-diff-cut", w::Tone::Warn, "The diff is long; this is the start of it"))))
                        .child(div().flex_1().min_h_0().w_full().children(self.view.clone())))
                    .into_any_element()
            }
        };
        div().relative().size_full().min_h_0().flex().flex_col().bg(T::bg0()).text_color(T::t1()).child(probe).children(head).child(body)
    }
}

/// A file: its name with where it is before it, what was added and taken out.
fn file_row(i: usize, f: &DiffFile, name: SharedString, on: bool, me: &Entity<DiffPage>) -> AnyElement {
    let me = me.downgrade();
    let (dir, base) = match f.file.rfind('/') { Some(at) => (&f.file[..at + 1], &f.file[at + 1..]), None => ("", f.file.as_str()) };
    let num = |t: String, c: Hsla| div().flex_none().font_family(T::MONO_DS).text_size(T::TX_META).text_color(c).child(t);
    w::tip(div().id(("run-diff-file", i)).role(Role::ListItem).aria_label(name.clone()), name).aria_selected(on).w_full().h(z::DIFF_ROW_H).px(T::S_2).child(
        div().size_full().px(T::S_2).flex().items_center().gap(T::S_2).rounded(T::R_ITEM).cursor_pointer().when(on, |d| d.bg(T::bg3())).when(!on, |d| d.hover(|d| d.bg(T::bg2())))
            .child(div().flex_1().min_w_0().flex().text_size(T::TX_DESC).overflow_hidden().whitespace_nowrap().child(div().flex_none().max_w_full().truncate().child(base.to_string())).child(div().flex_1().min_w_0().pl(T::S_2).truncate().text_color(T::t3()).text_size(T::TX_META).child(dir.trim_end_matches('/').to_string())))
            .when(f.add > 0, |d| d.child(num(format!("+{}", f.add), T::ok()))).when(f.del > 0, |d| d.child(num(format!("\u{2212}{}", f.del), T::bad()))))
        .on_click(move |_, _, cx| { let me = me.clone(); cx.defer(move |cx| { let _ = me.update(cx, |d, cx| d.choose(i, cx)); }); }).into_any_element()
}
fn named(f: &DiffFile) -> SharedString { match &f.from { Some(from) => format!("{from} \u{2192} {}", f.file), None => f.file.clone() }.into() }

// ─── Git's text ───

/// The files of a diff in git's own format.
pub fn files(text: &str) -> Vec<DiffFile> {
    let mut out = vec![];
    let mut lines = text.lines().peekable();
    while let Some(l) = lines.next() {
        let Some(names) = l.strip_prefix("diff --git ") else { continue };
        let mut f = One { file: second(names), status: "modified", ..Default::default() };
        // Its head, to the first change or the next file.
        while let Some(l) = lines.next_if(|l| !l.starts_with("diff --git ") && !l.starts_with("@@")) {
            let path = |p: &str| -> Option<String> { let p = unquoted(p.split('\t').next().unwrap_or(p)); (p != "/dev/null").then(|| p.get(2..).unwrap_or(&p).to_string()) };
            if l.starts_with("new file") { f.status = "added"; }
            else if l.starts_with("deleted file") { f.status = "deleted"; }
            else if let Some(p) = l.strip_prefix("rename from ") { (f.status, f.from) = ("renamed", Some(unquoted(p))); }
            else if let Some(p) = l.strip_prefix("rename to ") { f.file = unquoted(p); }
            else if let Some(p) = l.strip_prefix("--- ") { if let Some(p) = path(p) { f.old = p; } }
            else if let Some(p) = l.strip_prefix("+++ ") { if let Some(p) = path(p) { f.file = p; } }
            else if l.starts_with("Binary files ") || l.starts_with("GIT binary patch") { f.binary = true; }
        }
        if f.status == "deleted" && !f.old.is_empty() { f.file = f.old.clone(); }
        while let Some(head) = lines.next_if(|l| l.starts_with("@@")) {
            let Some((mut o, mut n, sizes)) = at(head) else { continue };
            let (start_o, start_n) = (o, n);
            let (mut left_o, mut left_n) = sizes;
            let mut rows = vec![];
            while let Some(l) = lines.next_if(|l| left_o > 0 || left_n > 0 || l.starts_with('\\')) {
                let (k, t) = l.split_at_checked(1).unwrap_or(("", ""));
                match k {
                    "-" => { rows.push(json!({ "k": "-", "t": t, "o": o })); (o, left_o) = (o + 1, left_o.saturating_sub(1)); f.del += 1; }
                    "+" => { rows.push(json!({ "k": "+", "t": t, "n": n })); (n, left_n) = (n + 1, left_n.saturating_sub(1)); f.add += 1; }
                    "\\" => rows.push(json!({ "k": "\\", "t": l })),
                    _ => { rows.push(json!({ "k": " ", "t": t, "o": o, "n": n })); (o, n, left_o, left_n) = (o + 1, n + 1, left_o.saturating_sub(1), left_n.saturating_sub(1)); }
                }
            }
            f.hunks.push(json!({ "id": f.hunks.len(), "oldStart": start_o, "oldLines": sizes.0, "newStart": start_n, "newLines": sizes.1, "head": head.get(2..).and_then(|h| h.split_once("@@")).map_or("", |h| h.1.trim()), "lines": rows }));
        }
        let v = json!({ "ok": true, "file": f.file, "from": f.from, "status": f.status, "binary": f.binary, "eol": "lf", "add": f.add, "del": f.del, "hunks": f.hunks });
        if let Ok(d) = DiffFile::read(&v) { out.push(d); }
    }
    out
}
#[derive(Default)]
struct One { file: String, old: String, from: Option<String>, status: &'static str, binary: bool, add: u32, del: u32, hunks: Vec<Value> }

/// "@@ -12,7 +12,9 @@ fn …": where it starts in each, and how many lines.
fn at(head: &str) -> Option<(u32, u32, (u32, u32))> {
    let mut p = head.trim_start_matches('@').split_whitespace();
    let mut side = |sign: char| -> Option<(u32, u32)> { let t = p.next()?.strip_prefix(sign)?; let (a, b) = t.split_once(',').unwrap_or((t, "1")); Some((a.parse().ok()?, b.parse().ok()?)) };
    let ((o, ol), (n, nl)) = (side('-')?, side('+')?);
    Some((o, n, (ol, nl)))
}
/// "a/x b/x": the second name (for a file with no lines of its own: a mode, an empty one).
fn second(names: &str) -> String {
    if let Some(q) = names.strip_suffix('"').and_then(|n| n.rfind(" \"").map(|i| &names[i + 1..])) { return unquoted(q).get(2..).unwrap_or("").to_string(); }
    // (The same name twice, as a rule: "a/" and "b/" before it.)
    let half = names.len() / 2;
    if names.is_char_boundary(half) && names.get(half..half + 3) == Some(" b/") { return names[half + 3..].to_string(); }
    names.rsplit_once(" b/").map(|x| x.1).unwrap_or(names).to_string()
}
/// Git's quotes around a name with other letters: "\303\251" is é.
fn unquoted(p: &str) -> String {
    let Some(p) = p.trim_end().strip_prefix('"').and_then(|p| p.strip_suffix('"')) else { return p.trim_end().to_string() };
    let (b, mut out, mut i) = (p.as_bytes(), vec![], 0);
    while i < b.len() {
        if b[i] != b'\\' { out.push(b[i]); i += 1; continue; }
        match b.get(i + 1) {
            Some(c @ b'0'..=b'7') => { let n = b[i + 1..].iter().take(3).take_while(|x| (b'0'..=b'7').contains(x)).fold(0u32, |n, x| n * 8 + u32::from(x - b'0')); let _ = c; out.push(n as u8); i += 1 + b[i + 1..].iter().take(3).take_while(|x| (b'0'..=b'7').contains(x)).count(); }
            Some(b'n') => { out.push(b'\n'); i += 2; }
            Some(b't') => { out.push(b'\t'); i += 2; }
            Some(c) => { out.push(*c); i += 2; }
            None => { i += 1; }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    const TEXT: &str = "diff --git a/src/kiosk.js b/src/kiosk.js\nindex 1..2 100644\n--- a/src/kiosk.js\n+++ b/src/kiosk.js\n@@ -1,3 +1,4 @@ top\n one\n-two\n+2\n+2b\n three\n@@ -10 +11 @@\n-ten\n+10\n\\ No newline at end of file\ndiff --git a/new name.txt b/new name.txt\nnew file mode 100644\n--- /dev/null\n+++ b/new name.txt\n@@ -0,0 +1,2 @@\n+--- not a head\n+diff --git x\ndiff --git a/gone.md b/gone.md\ndeleted file mode 100644\n--- a/gone.md\n+++ /dev/null\n@@ -1 +0,0 @@\n-bye\ndiff --git a/old.rs b/fresh.rs\nsimilarity index 100%\nrename from old.rs\nrename to fresh.rs\ndiff --git a/logo.png b/logo.png\nindex 1..2\nBinary files a/logo.png and b/logo.png differ\ndiff --git \"a/caf\\303\\251.md\" \"b/caf\\303\\251.md\"\nold mode 100644\nnew mode 100755\n";

    #[test]
    fn gits_text_is_read_into_files() {
        let f = files(TEXT);
        let short: Vec<_> = f.iter().map(|f| (f.file.as_str(), f.status.as_str(), f.add, f.del, f.hunks.len())).collect();
        assert_eq!(short, [("src/kiosk.js", "modified", 3, 2, 2), ("new name.txt", "added", 2, 0, 1), ("gone.md", "deleted", 0, 1, 1), ("fresh.rs", "renamed", 0, 0, 0), ("logo.png", "modified", 0, 0, 0), ("caf\u{e9}.md", "modified", 0, 0, 0)]);
        // The numbers of the lines, and lines that look like heads.
        let h = &f[0].hunks[0];
        assert_eq!(h.lines.iter().map(|l| (l.old, l.new)).collect::<Vec<_>>(), [(Some(1), Some(1)), (Some(2), None), (None, Some(2)), (None, Some(3)), (Some(3), Some(4))]);
        assert_eq!((f[0].hunks[1].old_start, f[0].hunks[1].new_start, f[0].hunks[1].lines.len()), (10, 11, 3));
        assert_eq!(f[1].hunks[0].lines[0].text.to_string(), "--- not a head");
        // (The place is said once, then git's function.)
        assert_eq!((h.words(false).as_str(), f[0].hunks[1].words(false).as_str()), ("@@ -1,3 +1,4 @@ top", "@@ -10,1 +11,1 @@"));
        assert!(f[4].binary);
        assert_eq!(named(&f[3]).to_string(), "old.rs \u{2192} fresh.rs");
        assert!(files("").is_empty());
    }

    #[test]
    fn a_cut_diff_ends_where_it_was_cut() {
        let f = files(&TEXT[..TEXT.find("+2b").unwrap()]);
        assert_eq!((f.len(), f[0].hunks[0].lines.len()), (1, 3));
    }
}
