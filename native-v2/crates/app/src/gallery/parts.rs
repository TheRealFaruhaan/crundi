//! The gallery's page parts (docs/build/redesign-8.md 6.3, redesign-8-4a.md
//! 4, redesign-8-4b.md 4), in every state, with the words of `/dev/style`'s
//! blocks where the web has one. What the web draws by a forced class
//! (`is-hover`) is held here by the part itself (`w::Show`).

use super::{block, grid, live, row_of, Gallery};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets::{self as w, mono, words, Kind, MenuRow, Show, Tone, TreeKind};
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::{date_picker::DatePickerState, Disableable as _};
use std::{rc::Rc, sync::Arc, time::Duration};

/// (key, the block's title, its id on /dev/style; "" where the web has none).
pub const SECTIONS: &[(&str, &str, &str)] = &[
    ("lrow", "List row, two lines", "p-lrow"),
    ("row2", "Two-line row", "c-row2"),
    ("sect", "Section head", "p-sect"),
    ("bar", "Screen bar and breadcrumb", "p-bar"),
    ("stat", "Stat tile", "p-stat"),
    ("tree", "Tree", "p-tree"),
    ("listcard", "Card with a head and rows", "p-card"),
    ("mline", "Meter line", "p-tag"),
    ("issues", "Issues pill", "p-issues"),
    ("notice", "Notices", "pg-notice"),
    ("empty", "Nothing here", "pg-empty"),
    ("set", "A page of settings", "pg-set"),
    ("setstates", "Setting row, its states", "pg-set-states"),
    ("output", "Output", "pg-pre"),
    ("kv", "Keys and values", "pg-kv"),
    ("cols", "A list and its detail", "pg-cols"),
    ("drop", "Drop mark", ""),
    ("band", "Band", ""),
    ("splitpane", "Two panes and their handle", ""),
    ("codeview", "Code, to read and to edit", ""),
    ("coderow", "A line of code", ""),
    ("zoom", "A picture, zoomed", ""),
    ("log", "A log with its bar", ""),
    ("tiles", "Tiles", ""),
    ("figure", "A figure and its line", ""),
    ("rowmenu", "A row's menu", ""),
    ("live", "Time that counts, and asking again", ""),
    ("leaving", "A form with changes in it", ""),
    ("pin", "PIN pad", ""),
];

/// Those with something moving while they show: a live dot, a count.
pub const MOVING: &[&str] = &["tree", "live", "zoom", "band"];

/// A part's own form in a dialog.
struct ServiceForm([Entity<w::InputState>; 3]);
impl Render for ServiceForm {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().flex().flex_col().gap(T::S_4).child(div().font_weight(T::W_600).child("Edit the service"))
            .children(self.0.iter().zip(["Command", "Port", "Environment"]).map(|(f, l)| div().flex().flex_col().gap(T::S_1).child(w::field_label(l)).child(w::input(f))))
            .child(div().flex().justify_end().gap(T::S_2).child(w::ghost("gp-lv3", "Cancel").on_click(|_, wn, cx| wn.defer(cx, w::modal_leave))).child(w::primary("gp-lv4", "Save").on_click(|_, wn, cx| wn.defer(cx, |wn, cx| { w::close_dialog(wn, cx); }))))
    }
}

/// What the parts with a state of their own keep.
pub(super) struct Parts {
    tree: Entity<w::Tree>, lit: Entity<w::Tree>, deep: Entity<w::Tree>, stacks: Entity<w::Tree>, low: ScrollHandle,
    outs: [Entity<w::LogView>; 3], log: Entity<w::LogPane>,
    code: [Entity<w::EditorState>; 2], tints: Rc<Vec<w::CodeTint>>,
    diff: Vec<Rc<w::CodeLine>>, sides: [Vec<Rc<w::CodeLine>>; 2], areas: [w::CodeArea; 3], picked: Option<(usize, usize)>,
    zoom: Entity<w::ZoomView>, small: Entity<w::ZoomView>,
    split: Pixels, folds: [bool; 2], open: Option<usize>, scroll: [ScrollHandle; 2], tiles: [UniformListScrollHandle; 2], long: UniformListScrollHandle,
    figs: [Entity<w::Figure>; 2], step: usize, watch: Option<w::Watch>, asked: usize, since: i64,
    keep: [Entity<w::InputState>; 2], warm: bool, ends: Entity<DatePickerState>,
    row: FocusHandle, search: [Entity<w::BarSearch>; 2], near: Pixels, last: usize, moving: Entity<w::ZoomView>, jobs: usize,
    /// The PIN pads: typed in, refused, dead, the visible lock's strip, the kid screen's; the last takes any PIN.
    pins: [Entity<w::PinPad>; 5],
}

const W400: Pixels = px(400.);
const W640: Pixels = px(640.);

/// The picture the zoom is tried on, drawn here so the gallery needs no file.
const DECK: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000" viewBox="0 0 1600 1000"><rect width="1600" height="1000" fill="#1b1b1b"/><g fill="none" stroke="#8a8a8a" stroke-width="4"><rect x="80" y="80" width="1440" height="840" rx="60"/><path d="M80 500h1440"/></g><g fill="#d6d6d6"><rect x="160" y="160" width="120" height="120" rx="16"/><rect x="340" y="160" width="120" height="120" rx="16"/><rect x="520" y="160" width="120" height="120" rx="16"/><rect x="700" y="160" width="120" height="120" rx="16"/><rect x="160" y="720" width="120" height="120" rx="16"/><rect x="340" y="720" width="120" height="120" rx="16"/><rect x="520" y="720" width="120" height="120" rx="16"/></g><circle cx="1300" cy="300" r="90" fill="#6d9eff"/></svg>"##;

/// A GIF of six frames, 200 ms each: a square that walks along a line.
const WALK: &[u8] = &[71, 73, 70, 56, 57, 97, 96, 0, 64, 0, 241, 0, 0, 27, 27, 27, 109, 158, 255, 138, 138, 138, 0, 0, 0, 33, 255, 11, 78, 69, 84, 83, 67, 65, 80, 69, 50, 46, 48, 3, 1, 0, 0, 0, 33, 249, 4, 4, 20, 0, 0, 0, 33, 255, 11, 73, 109, 97, 103, 101, 77, 97, 103, 105, 99, 107, 14, 103, 97, 109, 109, 97, 61, 48, 46, 52, 53, 52, 53, 52, 53, 0, 44, 0, 0, 0, 0, 96, 0, 64, 0, 0, 2, 161, 132, 143, 169, 203, 237, 15, 163, 156, 180, 218, 139, 179, 222, 188, 251, 15, 134, 226, 72, 150, 230, 137, 166, 234, 202, 182, 238, 11, 199, 242, 76, 215, 246, 141, 231, 250, 206, 247, 254, 15, 12, 166, 2, 196, 162, 241, 40, 188, 28, 151, 198, 164, 133, 9, 117, 86, 160, 76, 41, 133, 186, 180, 78, 176, 72, 109, 132, 219, 244, 66, 192, 69, 241, 152, 28, 48, 63, 208, 105, 117, 131, 45, 136, 203, 231, 244, 186, 253, 142, 207, 235, 183, 104, 189, 255, 15, 24, 40, 192, 71, 38, 104, 120, 24, 72, 8, 134, 200, 216, 88, 167, 200, 229, 246, 134, 38, 201, 192, 86, 185, 112, 137, 153, 160, 185, 121, 208, 233, 9, 0, 234, 57, 186, 89, 138, 121, 26, 170, 186, 202, 218, 234, 250, 10, 27, 43, 59, 75, 91, 107, 123, 139, 155, 171, 187, 203, 219, 235, 187, 82, 0, 0, 33, 249, 4, 5, 20, 0, 3, 0, 33, 255, 11, 73, 109, 97, 103, 101, 77, 97, 103, 105, 99, 107, 14, 103, 97, 109, 109, 97, 61, 48, 46, 52, 53, 52, 53, 52, 53, 0, 44, 8, 0, 20, 0, 28, 0, 24, 0, 0, 2, 75, 132, 143, 55, 19, 237, 239, 146, 52, 11, 218, 54, 101, 189, 48, 167, 205, 69, 158, 194, 132, 226, 8, 128, 38, 74, 149, 102, 192, 166, 238, 202, 170, 97, 108, 115, 194, 206, 247, 124, 126, 241, 9, 119, 64, 203, 80, 88, 132, 28, 125, 201, 7, 110, 118, 171, 65, 57, 207, 23, 70, 106, 133, 97, 173, 85, 238, 246, 213, 5, 127, 105, 168, 166, 163, 0, 0, 33, 249, 4, 5, 20, 0, 3, 0, 33, 255, 11, 73, 109, 97, 103, 101, 77, 97, 103, 105, 99, 107, 14, 103, 97, 109, 109, 97, 61, 48, 46, 52, 53, 52, 53, 52, 53, 0, 44, 21, 0, 20, 0, 28, 0, 24, 0, 0, 2, 75, 132, 143, 55, 19, 237, 239, 146, 52, 11, 218, 54, 101, 189, 48, 167, 205, 69, 158, 194, 132, 226, 8, 128, 38, 74, 149, 102, 192, 166, 238, 202, 170, 97, 108, 115, 194, 206, 247, 124, 126, 241, 9, 119, 64, 203, 80, 88, 132, 28, 125, 201, 7, 110, 118, 171, 65, 57, 207, 23, 70, 106, 133, 97, 173, 85, 238, 246, 213, 5, 127, 105, 168, 166, 163, 0, 0, 33, 249, 4, 5, 20, 0, 3, 0, 33, 255, 11, 73, 109, 97, 103, 101, 77, 97, 103, 105, 99, 107, 14, 103, 97, 109, 109, 97, 61, 48, 46, 52, 53, 52, 53, 52, 53, 0, 44, 34, 0, 20, 0, 28, 0, 24, 0, 0, 2, 75, 132, 143, 55, 19, 237, 239, 146, 52, 11, 218, 54, 101, 189, 48, 167, 205, 69, 158, 194, 132, 226, 8, 128, 38, 74, 149, 102, 192, 166, 238, 202, 170, 97, 108, 115, 194, 206, 247, 124, 126, 241, 9, 119, 64, 203, 80, 88, 132, 28, 125, 201, 7, 110, 118, 171, 65, 57, 207, 23, 70, 106, 133, 97, 173, 85, 238, 246, 213, 5, 127, 105, 168, 166, 163, 0, 0, 33, 249, 4, 5, 20, 0, 3, 0, 33, 255, 11, 73, 109, 97, 103, 101, 77, 97, 103, 105, 99, 107, 14, 103, 97, 109, 109, 97, 61, 48, 46, 52, 53, 52, 53, 52, 53, 0, 44, 47, 0, 20, 0, 28, 0, 24, 0, 0, 2, 75, 132, 143, 55, 19, 237, 239, 146, 52, 11, 218, 54, 101, 189, 48, 167, 205, 69, 158, 194, 132, 226, 8, 128, 38, 74, 149, 102, 192, 166, 238, 202, 170, 97, 108, 115, 194, 206, 247, 124, 126, 241, 9, 119, 64, 203, 80, 88, 132, 28, 125, 201, 7, 110, 118, 171, 65, 57, 207, 23, 70, 106, 133, 97, 173, 85, 238, 246, 213, 5, 127, 105, 168, 166, 163, 0, 0, 33, 249, 4, 5, 20, 0, 3, 0, 33, 255, 11, 73, 109, 97, 103, 101, 77, 97, 103, 105, 99, 107, 14, 103, 97, 109, 109, 97, 61, 48, 46, 52, 53, 52, 53, 52, 53, 0, 44, 60, 0, 20, 0, 28, 0, 24, 0, 0, 2, 75, 132, 143, 55, 19, 237, 239, 146, 52, 11, 218, 54, 101, 189, 48, 167, 205, 69, 158, 194, 132, 226, 8, 128, 38, 74, 149, 102, 192, 166, 238, 202, 170, 97, 108, 115, 194, 206, 247, 124, 126, 241, 9, 119, 64, 203, 80, 88, 132, 28, 125, 201, 7, 110, 118, 171, 65, 57, 207, 23, 70, 106, 133, 97, 173, 85, 238, 246, 213, 5, 127, 105, 168, 166, 163, 0, 0, 59];

const LOG: &str = "09:12:04 listening on http://127.0.0.1:4310\n09:12:31 GET /seats 200 14 ms\n09:12:32 GET /seats/lower 200 9 ms\n";

fn log_text(l: &mut w::LogView, cx: &mut Context<w::LogView>) {
    l.append(LOG, w::LineKind::Plain, cx);
    l.append("09:13:02 seat 14C: hold expired twice\n", w::LineKind::Bad, cx);
    l.append("09:13:04 seat 14C: slow answer, 2.1 s\n", w::LineKind::Warn, cx);
    l.append("09:13:05 GET /pay 200 41 ms\n", w::LineKind::Plain, cx);
}

/// The run's people of `/dev/style`.
fn run_rows() -> Vec<w::TreeRow> {
    use TreeKind::*;
    let r = w::tree_row;
    // So long ago.
    let at = |s: i64| w::elapsed::now_ms() - s * 1000;
    vec![
        r("dir", "Director", 0, Director).sub("Reading Design system's Finish").dot("live").since(at(38)),
        r("spec", "Spec", 1, Branch).under("dir").sub("Back 20:31, read").tick(),
        r("owner", "Owner", 1, Ask).under("dir").icon(Ico::Branch).sub("Ask me waits for your answer").sub_tone("warn").dot("warn").since(at(1085)),
        r("dept:ds", "Design system", 1, Department).under("dir").sub("Finished 21:02").tick().folded(),
        r("ds:lead", "Design lead", 2, Manager).under("dept:ds").k("manager").sub("Finished").tick(),
        r("dept:web", "Web shell", 1, Department).under("dir").sub("2 of 3 out, 1 to read").dot("live"),
        r("web:lead", "Web lead", 2, Manager).under("dept:web").k("manager").sub("Mid-turn; Tokens back is queued").dot("live").since(at(66)),
        r("web:shell", "Shell", 2, Branch).under("dept:web").k(words("round ").mono("2").text(" of ").mono("3")).sub("Web reviewer, reviewing").dot("live").since(at(252)).tag("2 / 3"),
        r("web:screens", "Screens", 2, Branch).under("dept:web").k(words("round ").mono("1")).sub("Screen dev waits for a permission").sub_tone("warn").dot("warn").since(at(760)),
        r("web:tokens", "Tokens", 2, Branch).under("dept:web").k("back").sub("Queued for Web lead").dot("unread"),
        r("dept:uat", "UAT", 1, Department).under("dir").sub("Reviews phase 1 after Web shell").dot("idle").folded().idle(),
        r("uat:lead", "UAT lead", 2, Manager).under("dept:uat").k("manager").sub("Not started").dot("idle").idle(),
    ]
}

fn people_rows() -> Vec<w::TreeRow> {
    use TreeKind::*;
    let r = w::tree_row;
    vec![
        r("d", "Director", 0, Director).sub("Crundi redesign, 6 departments"),
        r("w", "Web shell", 1, Department).under("d").sub("Web lead, 3 branches, 5 people"),
        r("wl", "Web lead", 2, Manager).under("w").k("manager").sub("Opus 5.5, high effort"),
        r("wp", "Screens", 3, Branch).under("wl").sub("Screen dev, then Web reviewer"),
        r("wpd", "Screen dev", 4, Step).under("wp").sub("No persona yet").sub_tone("bad").target(),
    ]
}

/// Docker's stacks: a row's menu, and more rows than their place holds.
fn stack_rows(said: Rc<dyn Fn(String, &mut Window, &mut App)>) -> Vec<w::TreeRow> {
    let menu = |r: w::TreeRow| { let (said, n) = (said.clone(), r.name.clone()); r.menu(|_| vec![MenuRow::item("logs", "Logs").icon(IconName::FileText), MenuRow::item("restart", "Restart").icon(IconName::RefreshCw), MenuRow::item("stop", "Stop").icon(IconName::Square)], move |id, w, cx| said(format!("{id} {n}"), w, cx)) };
    (0..4).flat_map(|i| {
        let id = format!("s{i}");
        let one = |k: &str, sub: &str| w::tree_row(format!("{id}{k}"), format!("{}-{k}-1", ["harbour", "fares", "docs", "mail"][i]), 1, TreeKind::Step).icon(Ico::Server).under(id.clone()).sub(mono(sub)).dot("ok");
        vec![w::tree_row(id.clone(), ["harbour", "fares", "docs", "mail"][i], 0, TreeKind::Step).icon(Ico::Archive).says("2 running"), one("web", "node:22-alpine, 0.0.0.0:4310->4310/tcp, 0.0.0.0:4311->4311/tcp, up 3 days"), one("db", "postgres:17, 5432/tcp")]
    }).map(menu).collect()
}

/// A change to a file: its lines, coloured as the highlighter colours them.
fn change() -> (Vec<Rc<w::CodeLine>>, [Vec<Rc<w::CodeLine>>; 2]) {
    use w::{CodeKind::*, CodeLine as L};
    let at = |t: &str, find: &str| { let i = t.find(find).expect("its word"); i..i + find.len() };
    let line = |k, a: Option<u32>, b: Option<u32>, t: &str, kw: &[&str], ch: &[&str]| {
        let l = L::new(k, vec![a, b], t).words(ch.iter().map(|c| at(t, c)).collect());
        l.colors(kw.iter().map(|c| (at(t, c), if c.starts_with(|c: char| c.is_ascii_digit()) { T::syn_number() } else { T::syn_keyword() })).collect())
    };
    let long = "\tthrow new Error('seat ' + seat.id + ' is held by ' + seat.heldBy + ' until ' + new Date(seat.until).toISOString() + ', ask again after that');";
    let all = vec![
        line(Same, Some(12), Some(12), "export function hold(seat, by) {", &["export", "function"], &[]),
        line(Del, Some(13), None, "\tconst until = now() + 5 * MINUTE;", &["const", "5"], &["5"]),
        line(Add, None, Some(13), "\tconst until = now() + 10 * MINUTE;", &["const", "10"], &["10"]),
        line(Same, Some(14), Some(14), "\tif (seat.heldBy && seat.heldBy !== by)", &["if"], &[]),
        line(Add, None, Some(15), long, &["throw", "new"], &[]),
        line(Same, Some(15), Some(16), "}", &[], &[]),
        line(Note, None, None, "No newline at the end of the file", &[], &[]),
    ];
    let side = |keep: w::CodeKind, n: usize| all.iter().filter_map(|l| {
        let one = |k| Some(Rc::new(L { kind: k, numbers: vec![l.numbers[n]], ..l.clone() }));
        match l.kind { Same => one(Same), k if k == keep => one(k), _ => None }
    }).collect::<Vec<_>>();
    let (mut a, b) = (side(Del, 0), side(Add, 1));
    // What the right has and the left has not: the hatched filler.
    a.insert(3, Rc::new(L::new(Gap, vec![None], "")));
    (all.into_iter().map(Rc::new).collect(), [a, b])
}

impl Parts {
    pub(super) fn new(window: &mut Window, cx: &mut Context<Gallery>) -> Self {
        let low = ScrollHandle::new();
        let tree = |rows: Vec<w::TreeRow>, name: &'static str, cx: &mut Context<Gallery>| {
            let said = Gallery::said(cx);
            let into = low.clone();
            cx.new(|cx| { let mut t = w::Tree::new(name, cx).in_scroll(&into).on_pick(move |r, w, cx| said(format!("opened {}", r.name), w, cx)); t.set_rows(rows, cx); t })
        };
        let out = |cx: &mut Context<Gallery>| cx.new(|cx| { let mut l = w::LogView::output("Log", cx); log_text(&mut l, cx); l });
        let conflict = "function hold(seat, by) {\n<<<<<<< fares\n  const until = now() + 10 * MINUTE;\n=======\n  const until = now() + settings.holdMinutes * MINUTE; // what the owner of the bus chose for it, ten minutes unless they changed it\n>>>>>>> main\n  return { seat, by, until };\n}\n";
        let (diff, sides) = change();
        let deck = Arc::new(Image::from_bytes(ImageFormat::Svg, DECK.as_bytes().to_vec())).to_image_data(cx.svg_renderer()).ok();
        let zoom = |bar: bool, cx: &mut Context<Gallery>| { let pic = deck.clone(); cx.new(|cx| { let mut z = w::ZoomView::new(cx); if !bar { z = z.no_bar(); } z.set(pic, "lower-deck.svg", cx); z.own_size(Some((1600., 1000.)), cx); z }) };
        let walk = Arc::new(Image::from_bytes(ImageFormat::Gif, WALK.to_vec())).to_image_data(cx.svg_renderer()).ok();
        let moving = cx.new(|cx| { let mut z = w::ZoomView::new(cx).no_bar(); z.set(walk, "walk.gif", cx); z });
        let field = |v: &str, window: &mut Window, cx: &mut Context<Gallery>| { let v = v.to_string(); cx.new(|cx| { let mut s = w::InputState::new(window, cx); s.set_value(v, window, cx); s }) };
        let log = cx.new(|cx| w::LogPane::new("Log", true, true, window, cx));
        log.update(cx, |p, cx| p.log.update(cx, |l, cx| l.push((0..400).map(|i| {
            let (h, m) = (9 + i / 60, i % 60);
            let kind = match i % 23 { 7 => w::LineKind::Bad, 11 => w::LineKind::Warn, _ => w::LineKind::Plain };
            w::LogLine::timed(&format!("{h:02}:{m:02}:04"), match kind { w::LineKind::Bad => "seat 14C: hold expired twice", w::LineKind::Warn => "seat 14C: slow answer, 2.1 s", _ => "GET /seats/lower 200 9 ms" }, kind)
        }), cx)));
        let pin = |look: w::PinLook, keys: &[&str], cx: &mut Context<Gallery>| cx.new(|cx| { let mut p = w::PinPad::new(look, cx); for k in keys { p.press(k, cx); } p });
        let pins = [pin(w::PinLook::Lock, &["1", "2", "3"], cx), pin(w::PinLook::Lock, &[], cx), pin(w::PinLook::Lock, &[], cx), pin(w::PinLook::Strip, &["1", "2"], cx), pin(w::PinLook::Kid, &["1", "2"], cx)];
        pins[1].update(cx, |p, cx| p.say("That is not the PIN", cx));
        pins[2].update(cx, |p, cx| p.dead_for(Duration::from_secs(3600), "Too many tries. Try again in 28 seconds.", cx));
        for p in &pins { let said = Gallery::said(cx); cx.subscribe_in(p, window, move |_, p, ev: &w::PinEvent, wn, cx| if let w::PinEvent::Enter(_) = ev { said("a PIN to try".into(), wn, cx); p.update(cx, |p, cx| p.say("That is not the PIN", cx)); }).detach(); }
        Parts {
            pins,
            tree: tree(run_rows(), "Departments and branches", cx), lit: tree(run_rows(), "Departments and branches, with the keys", cx), deep: tree(people_rows(), "People", cx), stacks: tree(stack_rows(Gallery::said(cx)), "Stacks", cx), low,
            outs: [out(cx), out(cx), cx.new(|cx| w::LogView::output("Log", cx).with("\u{1b}[32mok\u{1b}[0m 14 tests\n\u{1b}[31mfailed\u{1b}[0m seats/hold.test.js\n"))], log,
            code: [
                cx.new(|cx| w::code_text("hold.js", "// A seat is held for ten minutes, then it goes.\nexport function hold(seat, by) {\n  const until = now() + 10 * MINUTE;\n  if (seat.heldBy && seat.heldBy !== by) throw new Error('held');\n  return { ...seat, heldBy: by, until };\n}\n", false, window, cx)),
                cx.new(|cx| w::code_text("hold.js", conflict, true, window, cx)),
            ],
            tints: Rc::new(vec![
                w::CodeTint { lines: 1..2, color: T::accent().opacity(0.24) }, w::CodeTint { lines: 2..3, color: T::accent().opacity(0.08) },
                w::CodeTint { lines: 4..5, color: T::ok().opacity(0.08) }, w::CodeTint { lines: 5..6, color: T::ok().opacity(0.24) },
            ]),
            diff, sides, areas: std::array::from_fn(|_| w::CodeArea::new(cx)), picked: Some((3, 3)),
            zoom: zoom(true, cx), small: zoom(false, cx),
            split: W400, folds: [true, false], open: Some(0), scroll: Default::default(), tiles: Default::default(), long: Default::default(),
            figs: [cx.new(|_| w::Figure::new(true)), cx.new(|_| w::Figure::new(true))], step: 0, watch: None, asked: 0, since: w::elapsed::now_ms() - 38_000,
            keep: [field("400", window, cx), field("Harbour", window, cx)], warm: true, ends: w::datetime_state(window, cx, "2026-12-31T23:59"),
            row: cx.focus_handle(), search: [cx.new(|cx| w::BarSearch::new("Search services", window, cx)), cx.new(|cx| w::BarSearch::with("Search services", "har", window, cx))], near: W400, last: 0, moving, jobs: 2,
        }
    }

    /// The driver's part: what the pieces that keep a state are at.
    pub(super) fn state(&self, cx: &App) -> serde_json::Value {
        let z = self.zoom.read(cx);
        serde_json::json!({ "split": f32::from(self.split), "zoom": z.zoom().k, "percent": z.percent_words(), "picked": self.picked, "asked": self.asked, "open": self.open, "tree": self.tree.read(cx).ids().len(), "folds": self.folds })
    }
}

fn cap(t: &str) -> Div { div().pt(T::S_2).text_size(T::TX_META).text_color(T::t3()).child(w::find::mark(t.to_string())).child(t.to_string()) }
/// A place of its own, as high as `h`, on the page's ground.
fn place(h: Pixels) -> Div { div().flex().flex_col().w_full().h(h).overflow_hidden().border_1().border_color(T::line()).rounded(T::R_CTL).bg(T::bg0()) }
fn col400() -> Div { div().flex().flex_col().w(W400) }
fn code_ground() -> Div { div().w_full().py(T::S_2).border_1().border_color(T::line()).rounded(T::R_CTL).bg(T::bg0()).overflow_hidden() }

const SVC: [(&str, &str, &str, &str, &str); 4] = [("ok", "Harbour web", "npm run dev", "3%", "142 MB"), ("warn", "Harbour jobs", "node jobs.js", "", "Starting"), ("bad", "Seat importer", "python import.py", "", "Stopped: exit 1"), ("idle", "Docs preview", "npx serve docs", "", "Stopped")];

fn svc(i: usize, key: (&'static str, usize)) -> w::LRow {
    let (d, name, cmd, cpu, mem) = SVC[i];
    let r = w::lrow(key, name).dot(d, false).sub(mono(cmd));
    if cpu.is_empty() { r.rt(mem, "") } else { r.rt(mono(cpu), mono(mem)) }
}

fn facts() -> Vec<w::Kv> {
    vec![w::kv_row("Address", "https://harbour.example.com").href("https://harbour.example.com").copy(), w::kv_row("Folder", "/home/dev/projects/harbour/apps/web").copy(), w::kv_row("Port", "4310"), w::kv_row("Id", "").copy(), w::kv_row("Added by", "Ana, 14 Dec").words()]
}

impl Gallery {
    /// A callback that changes the parts and draws the gallery again.
    fn part_set(cx: &Context<Self>, f: impl Fn(&mut Parts) + 'static) -> impl Fn(&mut Window, &mut App) + 'static {
        let e = cx.entity().downgrade();
        move |_, cx| { let _ = e.update(cx, |g, cx| { f(&mut g.parts); cx.notify(); }); }
    }
    fn part_said(cx: &Context<Self>, t: impl Into<String>) -> impl Fn(&mut Window, &mut App) + 'static {
        let (said, t) = (Self::said(cx), t.into());
        move |w, cx| said(t.clone(), w, cx)
    }

    pub(super) fn part_body(&mut self, key: &str, title: &str, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        match key {
            "lrow" => self.p_lrow(title, cx),
            "row2" => self.p_row2(title, cx),
            "sect" => self.p_sect(title, cx),
            "bar" => self.p_bar(title, cx),
            "stat" => self.p_stat(title),
            "tree" => self.p_tree(title),
            "listcard" => self.p_card(title, cx),
            "mline" => block(title, "6 high, radius 3, the fill t2, a 2 wide t1 mark 3 above and below; in steps for a loop of n rounds, 2 apart. A tone only when the value is a status.",
                col400().gap(T::S_4).child(w::meter_line(0.23, None, "")).child(w::meter_line(0.62, Some(0.8), "")).child(w::meter_line(0.96, Some(0.8), "warn")).child(w::meter_line(1., None, "bad")).child(w::meter_line(1., None, "ok"))
                    .child(w::meter_steps(3, 1, true, "")).child(w::meter_steps(3, 3, false, "ok")).child(w::meter_steps(5, 2, false, "bad"))).into_any_element(),
            "issues" => {
                let p = |n: usize, b, wn, s| w::issues_pill(("gp-iss", n), b, wn, s, None).map_or(div().into_any_element(), |d| d.into_any_element());
                block(title, "28 high, an edge, no fill. Two groups 8 apart, one when the other is 0, nothing when both are.", grid(&["Rest", "Hover", "Focus", "Pressed"], T::S_8 * 7., vec![
                    ("Both", vec![p(0, 2, 1, Show::Live), p(1, 2, 1, Show::Hover), p(2, 2, 1, Show::Focus), p(3, 2, 1, Show::Press)]),
                    ("One kind", vec![p(4, 1, 0, Show::Live), p(5, 0, 3, Show::Live)]),
                ]).child(live("Live", row_of(w::issues_pill("gp-iss-l", 2, 1, Show::Live, Some(w::act(Self::part_said(cx, "issues")))).map(|d| d.into_any_element()).into_iter().collect())))).into_any_element()
            }
            "notice" => self.p_notice(title, cx),
            "empty" => {
                let at = |e: w::EmptyState| div().flex_1().min_w_0().border_1().border_color(T::line()).rounded(T::R_CTL).bg(T::bg0()).child(e);
                block(title, "An icon 20 t3, a title, at most one line and the button that fills it. The same for a search that finds nothing, and for a server that does not support it.",
                    div().flex().items_start().gap(T::S_4)
                        .child(at(w::empty_state("No services yet").icon(Ico::Server).body("A dev server or a bot that keeps running, with its log").action(w::looks::look(w::icon_label_button("gp-add", IconName::Plus, "Add"), Kind::Primary).on_click({ let f = Self::part_said(cx, "add"); move |_, w, cx| f(w, cx) }))))
                        .child(at(w::empty_state("Nothing matches “harb”").icon(Ico::Search)))
                        .child(div().flex_1().min_w_0().border_1().border_color(T::line()).rounded(T::R_CTL).bg(T::bg0()).child(w::not_loaded("gp-miss", "the services", &w::LoadError::Missing, None).name("services").icon(Ico::Server)))).into_any_element()
            }
            "set" => self.p_set(title, cx),
            "setstates" => {
                let r = |i: usize, l: &'static str, s: Show| w::list_card().row(w::set_row(("gp-ss", i), l).value("Not set").show(s).go(|_, _| {}));
                block(title, "Only a row that opens something answers to the pointer.", div().flex().flex_col().gap(T::S_2)
                    .child(r(0, "Default", Show::Live)).child(r(1, "Hover", Show::Hover)).child(r(2, "Pressed", Show::Press)).child(r(3, "Focus", Show::Focus))
                    .child(w::list_card().row(w::set_row("gp-ss-off", "Disabled").value("Not set").off(true).go(|_, _| {})))).into_any_element()
            }
            "output" => block(title, "Mono 12/1.5 on bg0, at most 320 high, or the whole of a detail page. It follows its end until it is scrolled up. Copy in its corner; its lines can be selected.",
                div().flex().flex_col().gap(T::S_3).child(w::output_box(&self.parts.outs[0])).child(cap("With a program's own colours, and no Copy")).child(w::output_box(&self.parts.outs[2]).no_copy())
                    .child(cap("A log that is the whole page"))
                    .child(place(px(260.)).child(w::view_page("gp-logp").bar(w::page_bar().child(div().font_weight(T::W_500).child("Log"))).wide().body(div().flex().flex_col().size_full().p(T::S_4).child(w::output_box(&self.parts.outs[1]).fill()))))).into_any_element(),
            "kv" => block(title, "In a list card: 32 a row, the key 12.5 t2 in a column of 140, the value mono 12.5, which wraps and can be selected. Copy where one would paste it; an address of the web can be a link. A value that is empty has no Copy.", w::list_card().block(w::kv("gp-kv", facts()))).into_any_element(),
            "cols" => self.p_cols(title, cx),
            "drop" => self.p_drop(title),
            "band" => self.p_band(title, cx),
            "splitpane" => {
                let moved = { let e = cx.entity().downgrade(); move |to: Pixels, _: &mut Window, cx: &mut App| { let _ = e.update(cx, |g, cx| { g.parts.split = to; cx.notify(); }); } };
                let side = |t: &'static str| move |_: &mut Window, _: &mut App| div().size_full().p(T::S_4).bg(T::bg0()).text_color(T::t2()).child(t);
                let near = { let e = cx.entity().downgrade(); move |to: Pixels, _: &mut Window, cx: &mut App| { let _ = e.update(cx, |g, cx| { g.parts.near = to; cx.notify(); }); } };
                block(title, "The handle is 6, its line 2 in the accent under the pointer, while it is dragged and when the keys are on it. The arrows move it by 16; a double click puts it back at 400. Each side keeps 240 of the place's own width.",
                    div().flex().flex_col().gap(T::S_3).child(place(px(240.)).child(w::split_pane("gp-split", self.parts.split, side("The list keeps its width"), side("The rest"), moved).name("Resize the list")))
                    .child(cap("The right one held, as a commit beside its graph")).child(place(px(240.)).child(w::split_pane("gp-split2", self.parts.near, side("The rest"), side("The detail keeps its width"), near).held(w::SplitSide::Right).name("Resize the detail")))).into_any_element()
            }
            "codeview" => block(title, "Geist Mono 12 in rows of 20, a caret that stands still. In a conflict long lines break and the sides' colours fill their whole rows.",
                div().flex().flex_col().gap(T::S_3).child(place(px(200.)).child(w::code_view(&self.parts.code[0]).label("hold.js"))).child(cap("A conflict, to edit"))
                    .child(div().flex().gap(T::S_4).child(place(px(260.)).w(px(720.)).child(w::code_view(&self.parts.code[1]).tints(self.parts.tints.clone()).label("hold.js, in conflict"))))).into_any_element(),
            "coderow" => self.p_code(title, cx),
            "zoom" => block(title, "Fitted, never larger than its own size. The wheel, a pinch, + and - and a double click zoom about the point; a drag or the arrows move it while it is zoomed; 0 fits it.",
                div().flex().gap(T::S_4).child(place(px(420.)).flex_1().child(self.parts.zoom.clone())).child(div().flex().flex_col().gap(T::S_3).w(px(300.)).flex_none().child(place(px(200.)).child(self.parts.small.clone())).child(cap("A GIF moves while it shows")).child(place(px(160.)).child(self.parts.moving.clone())))).into_any_element(),
            "log" => block(title, "Only the lines on the screen are made. A filter that marks what it finds, Follow (which lets go when it is scrolled up), wrap, times, Clear and Copy.", place(px(420.)).child(self.parts.log.clone())).into_any_element(),
            "tiles" => self.p_tiles(title, window, cx),
            "figure" => self.p_figure(title, cx),
            "pin" => {
                let one = |i: usize, words: &str| div().flex().flex_col().items_center().gap(T::S_3).child(cap(words)).child(self.parts.pins[i].clone());
                block(title, "A dot for each digit, eight at most; Backspace, Enter and the digits work while it has the keys, and Tab stays in it. The words under it are the server's; after too many tries it is dead until the server takes a PIN again. The digits are in it and nowhere else.", div().flex().flex_col().gap(T::S_6)
                    .child(div().flex().items_start().gap(T::S_8).child(one(0, "The lock's, three typed")).child(one(1, "Refused")).child(one(2, "Too many tries")).child(one(4, "The kid screen's")))
                    .child(div().flex().child(one(3, "The visible lock's strip")))).into_any_element()
            }
            "rowmenu" => self.p_menu(title, window, cx),
            "live" => self.p_live(title, window, cx),
            "leaving" => {
                let (said, said2) = (Self::said(cx), Self::said(cx));
                let form = move |_: &ClickEvent, wn: &mut Window, cx: &mut App| {
                    let s = said.clone();
                    let fields = [("name", "Name", "Night build"), ("at", "Time", "02:00"), ("dir", "Folder", "harbour"), ("say", "What to run", "npm test")].map(|(k, l, v)| w::FormField::new(k, l, v)).to_vec();
                    w::form(wn, cx, w::Form { title: "Edit the schedule".into(), ok: "Save".into(), fields, ..Default::default() }, |_, reply, wn, cx| reply.done(wn, cx), move |ok, wn, cx| s(if ok { "saved".into() } else { "form closed".into() }, wn, cx));
                };
                let modal = move |_: &ClickEvent, wn: &mut Window, cx: &mut App| {
                    let (s, body) = (said2.clone(), cx.new(|cx| ServiceForm(["npm run dev", "4310", "production"].map(|v| cx.new(|cx| w::InputState::new(wn, cx).default_value(v))))));
                    let (f, of) = (body.read(cx).0.clone(), ["npm run dev", "4310", "production"]);
                    w::modal(wn, cx, T::FORM_W, body.into(), move |wn, cx| s("dialog closed".into(), wn, cx));
                    f[0].update(cx, |f, cx| f.focus(wn, cx));
                    w::modal_asks(cx, move |cx| w::Dirty { changed: f.iter().zip(of).filter(|(f, v)| f.read(cx).value().as_ref() != *v).count(), of: f.len() });
                };
                block(title, "Three fields changed, or any in a form of five or more: Esc, a press outside and Cancel ask first. With less changed it closes at once. Stay brings it back as it was.",
                    live("Live", row_of(vec![w::button("gp-lv1", "Edit the schedule").on_click(form).into_any_element(), w::button("gp-lv2", "Edit the service").on_click(modal).into_any_element()])).child(w::modal_layer(cx))).into_any_element()
            }
            _ => div().into_any_element(),
        }
    }

    fn p_lrow(&self, title: &str, cx: &Context<Self>) -> AnyElement {
        let factory = |k: usize| w::lrow(("gp-lr", k), "Crundi redesign (Director)").icon(Ico::Crown).sub("6 departments, 18 people").rt(words("Running, ").mono("r7"), mono("1:52").text(" of 8:00"));
        let run = |k: usize| w::lrow(("gp-lr", k), "Crundi redesign").id("r7").dot("ok", false).sub("2 waiting on you, Web shell out").sub_tone("warn").rt(mono("21 Dec"), mono("19:42").text(" · ").mono("$18.40"));
        let done = |k: usize, name: &'static str| w::lrow(("gp-lr", k), name).dot("idle", false).rt(mono("13 Dec"), mono("3:12:40").text(" · ").mono("$41.10"));
        let first = col400()
            .child(cap("Selected (the factory whose detail is open)")).child(factory(0).sel(true))
            .child(cap("Rest, hover, focus, pressed")).child(factory(1)).child(factory(2).show(Show::Hover)).child(factory(3).show(Show::Focus)).child(factory(4).show(Show::Press))
            .child(cap("Live")).child(factory(5).on(Self::part_said(cx, "opened the factory")));
        let second = col400()
            .child(cap("Runs: live, over, failed; a quiet line; off")).child(run(6)).child(done(7, "Android parity").id("r6").sub("Merged into dev"))
            .child(w::lrow(("gp-lr", 8usize), "Native client").id("r5").dot("bad", false).sub("Stopped: a test failed three rounds").sub_tone("bad").rt(mono("9 Dec"), mono("58:02").text(" · ").mono("$7.95")))
            .child(done(9, "Android parity").id("r6").sub("Merged into dev").quiet(true))
            .child(w::lrow(("gp-lr", 12usize), "Seat importer").id("r4").dot("idle", false).sub("Stopped: a test failed three rounds").sub_tone("bad").quiet(true).rt(mono("2 Dec"), mono("12:30"))).child(done(10, "Old triggers").id("r2").sub("Factory deleted").off(true))
            .child(cap("A run with its change request's title as a note")).child(run(11).note("Kanban and Factory"))
            .child(cap("Figures with their lines at the right; a cut line says all of it under the pointer"))
            .child(w::lrow(("gp-lr", 13usize), "Harbour web").tip("Running since 09:12").dot("ok", false).sub(mono("npm run dev -- --host 127.0.0.1 --port 4310 --config apps/web/vite.config.js"))
                .rt(w::figure(&w::Fig::new("3%", vec![2., 3., 2., 5., 3., 3.]).floor(100.), true).into_any_element(), w::figure(&w::Fig::new("142 MB", vec![120., 124., 131., 140., 142.]), true).into_any_element()));
        block(title, "16, the words, the rest; 12 apart, padding 6 8, at least 44, radius 8. Selected where its detail shows beside it: bg2 and a 2 px accent bar inside the left edge.", div().flex().items_start().gap(T::S_8).child(first).child(second)).into_any_element()
    }

    fn p_row2(&self, title: &str, cx: &Context<Self>) -> AnyElement {
        let at = |e: w::Row2| div().w(T::S_8 * 7.).child(e).into_any_element();
        let x = |k: usize| w::row_icon_button(("gp-r2x", k), IconName::X, "Dismiss").px_0();
        let r = |k: usize, s: Show| w::row2(("gp-r2", k), "Read the seat map").sub("Reading src/seats/map.js").dot("ok", false).time("1:06").show(s).act(x(k));
        block(title, "One button opens it, its own Dismiss sits beside it. 48 high; only the open part hovers.", grid(&["Rest", "Hover", "Focus", "Pressed"], T::S_8 * 7., vec![
            ("Running", vec![at(r(0, Show::Live).on(Self::part_said(cx, "opened"))), at(r(1, Show::Hover)), at(r(2, Show::Focus)), at(r(3, Show::Press))]),
            ("Finished", vec![at(w::row2("gp-r2f", "Check the fares").sub("Finished").dot("idle", false).time("4:12").act(x(4)))]),
            ("Failed", vec![at(w::row2("gp-r2b", "Run the tests").sub("Stopped: exit 1").dot("bad", false).time("0:38").act(x(5)))]),
            ("No action", vec![at(w::row2("gp-r2n", "Check the fares").sub("Finished").dot("idle", false).time("4:12"))]),
            // Its own actions, more than one: a running command's Stop, then Dismiss.
            ("Two actions", vec![at(w::row2("gp-r2t", "npm run build -- --watch").sub("Building the web app").dot("ok", false).time("2:31")
                .act(w::row_icon_button("gp-r2s", IconName::Square, "Stop").px_0()).act(x(6)))]),
        ])).into_any_element()
    }

    fn p_sect(&self, title: &str, cx: &Context<Self>) -> AnyElement {
        let [a, b] = self.parts.folds;
        let tools = || div().flex().child(w::row_icon_button("gp-max", IconName::Plus, "Open all")).child(w::row_icon_button("gp-min", IconName::Minus, "Close all"));
        let held = |k: usize, s: Show| w::sect(("gp-sh", k), "Triggers").n(2).folds(true, |_, _| {}).show(s);
        block(title, "32 high, 12 t2, the count mono t3, a 12 chevron that points right when folded, a right slot.", col400()
            .child(cap("Live: with tools, and folded")).child(w::sect("gp-s0", "Departments and branches").n(6).folds(a, Self::part_set(cx, |p| p.folds[0] = !p.folds[0])).right(tools()))
            .child(w::sect("gp-s1", "Earlier runs").n(12).folds(b, Self::part_set(cx, |p| p.folds[1] = !p.folds[1])))
            .child(cap("Hover, focus, pressed")).child(held(0, Show::Hover)).child(held(1, Show::Focus)).child(held(2, Show::Press))
            .child(cap("A word at the right; a head that does not fold")).child(w::sect("gp-s2", "Handoffs").n(34).folds(true, |_, _| {}).right("Needs you")).child(w::sect("gp-s3", "Rounds").n(3))).into_any_element()
    }

    fn p_bar(&self, title: &str, cx: &Context<Self>) -> AnyElement {
        let go = |t: &str| Self::part_said(cx, t.to_string());
        let bar = w::page_bar()
            .child(w::crumbs("gp-cr", Some(Ico::Factory), vec![w::crumb("Factories", go("Factories")), w::crumb("Crundi redesign", go("Crundi redesign")), w::crumb_here(words("Run ").mono("r7"))]))
            .child(w::bar_space())
            .child(w::bar_meta(vec![vec![words("Time ").mono("1:52").text(" of 8:00")], vec![words("Handoffs ").mono("34").text(" of 200")], vec![words("Cost ").mono("$18.40")]]))
            .child(w::segmented("gp-bseg", &["Live", "Detail"], 0, |_, _, _| {}))
            .child(w::small_button("gp-bp", "Pause", Some(IconName::Pause), Kind::Default)).child(w::small_button("gp-bs", "Stop", Some(IconName::Square), Kind::Ghost).text_color(T::bad()));
        let step = |k: usize, s: Show| w::crumbs(("gp-cs", k), Some(Ico::Factory), vec![w::crumb("Factories", |_, _| {}).show(s), w::crumb_here("Crundi redesign")]).into_any_element();
        block(title, "48, padding 12 and 16, 12 apart, a hairline under. Earlier steps are buttons, an id is mono.", div().flex().flex_col().gap(T::S_4)
            .child(div().border_1().border_color(T::line()).bg(T::bg0()).child(bar))
            .child(grid(&["Rest", "Hover", "Focus", "Pressed"], T::S_8 * 7., vec![("An earlier step", vec![step(0, Show::Live), step(1, Show::Hover), step(2, Show::Focus), step(3, Show::Press)])]))).into_any_element()
    }

    fn p_stat(&self, title: &str) -> AnyElement {
        let s = w::stat;
        block(title, "8 by 12, radius 8, a hairline, no fill. The label 12 t3 over a mono 13/500 figure, 18 when large. Three in a row, 8 apart.", col400().gap(T::S_3)
            .child(w::stats([s("Time", "1:52").of("of 8:00"), s("Handoffs", "34").of("of 200"), s("Cost", "$18.40")]))
            .child(w::stats([s("Branches out", "2").of("of 3").lg().bare(), s("To read", "1").lg().bare(), s("Cost", "$5.80").lg().bare()]))
            .child(w::stats([s("Time", "3:12:40").lg(), s("Handoffs", "120").of("of 200").lg(), s("Cost", "$41.10").lg()]))
            .child(w::stats([s("Time", "0:07:38").of("of 8:00:00").stack(), s("Handoffs", "5").of("of 200").stack(), s("Cost", "$0.00").stack()]))).into_any_element()
    }

    fn p_tree(&self, title: &str) -> AnyElement {
        block(title, "Rows at least 44 between hairlines, a 20 toggle column; 16 of indent a level with a guide. A department's name is the accent and the rows inside an open one sit on 4% of it; not started at 55%. Left and Right fold, Up and Down move.",
            div().flex().items_start().gap(T::S_8).child(col400().child(self.parts.tree.clone()))
                .child(col400().child(cap("Press here, then use the arrows")).child(self.parts.lit.clone()).child(cap("A factory's people: four levels, a row that opens its person")).child(self.parts.deep.clone())
                    .child(cap("Each row with its menu, in a low place: the arrows bring their row into view")).child(place(px(200.)).relative().child(div().id("gp-low").size_full().overflow_y_scroll().track_scroll(&self.parts.low).child(self.parts.stacks.clone())).child(w::bar_over("gp-low-y", &self.parts.low))))).into_any_element()
    }

    fn p_card(&self, title: &str, cx: &Context<Self>) -> AnyElement {
        let ask = |k: usize, s: Show| w::card_row(("gp-ca", k), Ico::Ask, "Which goes first in phase 2?").sub("Ask me, Owner branch").act(w::ico(Ico::ChevronRight, T::IC)).show(s);
        block(title, "The head 40, 13/500 with a mono count; rows at least 48: an 18 icon column, the title over a 12 t2 line, an action at the right. Waiting: the edge warn at 35% and the head warn.",
            div().flex().items_start().gap(T::S_8)
                .child(div().w(W400).child(w::list_card().warn().head("Waiting for you", "2")
                    .row(w::card_row("gp-c0", Ico::Shield, words("Allow ").mono("pnpm build")).sub("Screen dev, Web shell").act(w::small_button("gp-allow", "Allow once", None, Kind::Default).on_click({ let f = Self::part_said(cx, "allowed"); move |_, w, cx| f(w, cx) })))
                    .row(ask(0, Show::Live).on(Self::part_said(cx, "asked")))))
                .child(col400().child(cap("A row that opens something: hover, focus, pressed")).child(w::list_card().row(ask(1, Show::Hover)).row(ask(2, Show::Focus)).row(ask(3, Show::Press))))).into_any_element()
    }

    fn p_notice(&self, title: &str, cx: &Context<Self>) -> AnyElement {
        let n = |k: usize, t: Tone, s: &'static str| w::notice(("gp-n", k), t, s);
        block(title, "One line at the top of the column with its action, all of its words shown. What was loaded before stays under it.", div().flex().flex_col().gap(T::S_2)
            .child(w::failed("gp-f", "Could not read the services: the server did not answer", Some(w::act(Self::part_said(cx, "retry")))))
            .child(n(0, Tone::Warn, "1.22.1 is available").action("Update", None, Self::part_said(cx, "update")))
            .child(n(1, Tone::Info, "Sent to the owner. It starts when they allow it")).child(n(2, Tone::Done, "Restored 412 files from 14 Dec"))
            .child(cap("Closed by its cross; while its action runs; a list that did not come, and one that did not come again"))
            .child(n(3, Tone::Bad, "The message did not go: the server cannot be reached").close(Self::part_said(cx, "closed")))
            .child(w::not_loaded("gp-nl", "the notes", &w::LoadError::Said("the server had a problem (520)".into()), Some(w::act(|_, _| {}))))
            .child(w::not_loaded("gp-nl2", "the notes", &w::LoadError::Said("the server cannot be reached".into()), Some(w::act(|_, _| {}))).again(true))
            .child(cap("Two lines at most, over the message box"))
            .child(div().w(W400).child(n(4, Tone::Bad, "Could not upload Screenshot from the phone, 16 December 2026 at 09.41.22.jpg: the server cannot be reached. Check the connection and try again").brief().action("Retry", None, |_, _| {}).close(|_, _| {})))).into_any_element()
    }

    fn p_set(&mut self, title: &str, cx: &mut Context<Self>) -> AnyElement {
        let bad = |v: &str| if v.trim().parse::<u32>().is_ok_and(|n| (1..=60).contains(&n)) { "" } else { "From 1 to 60" };
        let (keep, name) = (self.parts.keep[0].clone(), self.parts.keep[1].clone());
        let (n, nm) = (keep.read(cx).value(), name.read(cx).value());
        // What the page had when it opened, against what is typed.
        let dirty = w::Dirty::of([("14", n.as_ref()), ("Harbour", nm.as_ref())]);
        let warm = self.parts.warm;
        let flip = { let e = cx.entity().downgrade(); move |on: &bool, _: &mut Window, cx: &mut App| { let on = *on; let _ = e.update(cx, |g, cx| { g.parts.warm = on; cx.notify(); }); } };
        let gone = Self::said(cx);
        let page = w::view_page("gp-setp").form()
            .section(div().child(w::sect("gp-se0", "New chats")).child(w::list_card()
                .row(w::set_row("gp-st0", "Permission mode").field(w::select("gp-mode", vec!["Ask".into(), "Auto".into()], Some(0), "", false, |_, _, _| {})))
                .row(w::set_row("gp-st1", "Keep the 5-hour window warm").desc("Sends one short message when a window ends, so the next one starts at once").control(w::switch("gp-sw1", warm, flip)))
                .row(w::set_row("gp-st2", "Close idle panes").desc("Only where chats have panes").off(true).control(w::switch("gp-sw2", false, |_, _, _| {}).disabled(true)))
                .row(w::set_row("gp-st7", "Ends").field_datetime(w::datetime_input(&self.parts.ends)))
                .row(w::set_row("gp-st3", "PIN").value("Set").go(Self::part_said(cx, "PIN")))))
            .section(div().child(w::sect("gp-se1", "Skills")).child(w::list_card().row(w::set_row("gp-st4", "release-notes").note("included with Crundi").clip()
                .desc("Write the release notes from the pull requests merged since the last tag, grouped by what they change for the person who reads them. Use when a version is about to be published, when somebody asks what changed since a date, or when a tag has no notes yet and its page would be empty.").go(Self::part_said(cx, "release-notes")))))
            .section(div().child(w::sect("gp-se2", "Backup")).child(w::list_card()
                .row(w::set_row("gp-st5", "Name").desc("Without it a backup cannot be told from another").stack().field(w::Input::new(&name)))
                .row(w::set_row("gp-st6", "How many are kept").error(bad(n.as_ref())).field(w::Input::new(&keep)))))
            .foot(w::button("gp-cancel", "Cancel").on_click(move |_, window, cx| { let g = gone.clone(); w::leave_if(dirty.changed > 0, window, cx, w::act(move |w, cx| g("left the page".into(), w, cx))) }))
            .foot(w::primary("gp-save", "Save")).dirty(dirty.changed > 0);
        block(title, "The label 13/500, a line under it only where the label does not say enough, the control at the right. A value with a chevron makes the row a button. What is wrong is said under the row. The page is 720 wide and its buttons stay in view; Cancel asks first while something is not saved.",
            place(px(640.)).child(w::page_bar().child(div().font_weight(T::W_500).child("Backup and restore"))).child(w::cols("gp-setc", true, &self.parts.scroll[1], |_, _, _| div().flex().flex_col()
                .child(w::row("gp-nav0", Some(IconName::Server), "Updates", "", "", false, false)).child(w::row("gp-nav1", Some(IconName::Settings), "Configuration", "", "", false, false)).child(w::row("gp-nav2", Some(IconName::Archive), "Backup and restore", "", "", true, false)), move |_, _, _| page).nav())).into_any_element()
    }

    fn p_cols(&mut self, title: &str, cx: &mut Context<Self>) -> AnyElement {
        let open = self.parts.open;
        let page = |key: &'static str, beside: bool, i: usize, out: Option<Entity<w::LogView>>, back: w::Act| {
            let mut bar = w::page_bar();
            if !beside { let b = back.clone(); bar = bar.child(w::icon_button("back", IconName::ArrowLeft, "Back").on_click(move |_, w, cx| b(w, cx))); }
            bar = bar.child(w::crumbs("cr", None, vec![w::crumb_here(SVC[i].1)])).child(w::bar_space()).child(w::icon_button("restart", IconName::RefreshCw, "Restart")).child(w::icon_button("more", IconName::Ellipsis, "More")).child(w::small_button("stop", "Stop", Some(IconName::Square), Kind::Default));
            let mut p = w::view_page(key).bar(bar).section(w::notice("n", Tone::Warn, "The port changed: restart it to use 4311").action("Restart", Some(IconName::RefreshCw), |_, _| {}))
                .section(div().child(w::sect("s1", "Service")).child(w::list_card().block(w::kv("kv", facts()))));
            if let Some(o) = &out { p = p.section(div().child(w::sect("s2", "Log")).child(w::output_box(o))); }
            if !beside { p = p.alone(true).back(move |w, cx| back(w, cx)); }
            p
        };
        let close = w::act(Self::part_set(cx, |p| p.open = None));
        let list = |key: &'static str, open: Option<usize>, cx: &Context<Self>| {
            let (row, last) = (self.parts.row.clone(), self.parts.last);
            let picks: Vec<w::Act> = (0..SVC.len()).map(|i| w::act(Self::part_set(cx, move |p| { p.open = Some(i); p.last = i; }))).collect();
            move |beside: bool, _: &mut Window, _: &mut App| div().flex().flex_col().children(picks.into_iter().enumerate().map(|(i, f)| { let r = svc(i, (key, i)).sel(beside && open == Some(i)).on(move |w, cx| f(w, cx)); if last == i { r.keys(&row) } else { r } }))
        };
        let out = self.parts.outs[0].clone();
        let (c1, c2) = (close.clone(), close);
        let bar = |key: &'static str, n: usize, narrow: bool| w::search_bar(w::page_bar().child(div().flex_none().text_size(T::TX_META).text_color(T::t3()).child(mono("1").text(" of ").mono("4").text(" running").el(None))).child(w::bar_space())
            .child(w::bar_search(&self.parts.search[n], narrow)).child(w::small_button(key, "Add", Some(IconName::Plus), Kind::Primary)), &self.parts.search[n], narrow);
        let wide = place(px(560.)).flex_1().child(w::cols("gp-cols", open.is_some(), &self.parts.scroll[0], list("gp-cl", open, cx), move |beside, _, _| match open { Some(i) => page("gp-cp", beside, i, Some(out), c1).into_any_element(), None => w::empty_state("Choose a service").into_any_element() })
            .bar(bar("gp-cadd", 0, false)));
        let narrow = place(px(560.)).w(px(340.)).flex_none().child(w::cols("gp-cols2", open.is_some(), &self.parts.scroll[1], list("gp-cn", open, cx), move |beside, _, _| match open { Some(i) => page("gp-cq", beside, i, None, c2).into_any_element(), None => div().into_any_element() })
            .bar(bar("gp-cadd2", 1, true)).back_to(&self.parts.row));
        // Five hundred rows: only those on the screen are made.
        let (said, long) = (Self::said(cx), self.parts.long.clone());
        let many = place(px(260.)).child(w::cols("gp-cols3", false, &self.parts.scroll[0], move |_, _, _| div().relative().size_full().child(uniform_list("rows", 500, move |r, _, _| r.map(|i| { let said = said.clone(); div().px(T::S_2).child(w::lrow(("gp-many", i), format!("Image {:03}", i + 1)).sub(mono("node:22-alpine")).on(move |w, cx| said(format!("opened image {}", i + 1), w, cx))) }).collect()).track_scroll(&long).size_full()).child(w::bar_over_list("gp-many-y", &long)),
            |_, _, _| w::empty_state("Choose an image")).list_scrolls());
        block(title, "The list 300, a hairline, the detail, by the place's own width: from 760 both, under it one at a time with Back in the bar. Esc in the detail goes back, and the keys to its row. The view's own bar stands back for the detail's. In a narrow one the search is a button that opens a row under the bar.", div().flex().flex_col().gap(T::S_4).child(div().flex().gap(T::S_4).child(wide).child(narrow)).child(cap("A list that scrolls itself: 500 rows")).child(many)).into_any_element()
    }

    fn p_drop(&self, title: &str) -> AnyElement {
        let row = |k: usize, d: Option<w::Drop>| div().relative().child(svc(k, ("gp-dr", k))).children(d.map(|d| w::drop_mark(d, T::S_2, T::R_CTL)));
        block(title, "The line where it will land, 2 px in the accent in the middle of the gap, and the edge of what takes it in. Nothing moves to make room.", div().flex().items_start().gap(T::S_8)
            .child(col400().gap(T::S_2).child(cap("Between two rows")).child(row(0, None)).child(row(1, Some(w::Drop::Before))).child(row(2, None)))
            .child(col400().gap(T::S_2).child(cap("After the last; into one"))
                .child(row(3, Some(w::Drop::After)))
                .child(w::drop_into(div().flex().items_center().gap(T::S_2).h(T::H_CTL).px(T::S_2), T::R_CTL).child(w::ico(Ico::Folder, T::IC)).child("src/seats")))).into_any_element()
    }

    fn p_band(&self, title: &str, cx: &Context<Self>) -> AnyElement {
        let b = |k: &'static str, l: &'static str| w::small_button(k, l, None, Kind::Default);
        let on = |k: &'static str, l: &'static str| b(k, l).on_click({ let f = Self::part_said(cx, l); move |_, w, cx| f(w, cx) });
        let at = |narrow: bool| div().flex().flex_col().border_1().border_color(T::line()).children([
            w::foot_band("merge", Ico::GitMerge, "Merging fares into main").tone("warn").words("2 of 5 files settled").at(0.4).action(b("gp-b0", "Abort")).action(b("gp-b1", "Continue")).narrow(narrow),
            w::foot_band("rebase", Ico::GitMerge, format!("Rebasing fares, {} of 5", self.parts.jobs)).busy(true).at(self.parts.jobs as f32 / 5.).action(b("gp-b6", "Next").on_click({ let f = Self::part_set(cx, |p| p.jobs = p.jobs % 5 + 1); move |_, w, cx| f(w, cx) })).action(on("gp-b7", "Stop")).narrow(narrow),
            w::foot_band("refused", Ico::AlertCircle, "The push was refused").tone("bad").words("main has 3 commits you do not have").action(on("gp-b3", "Pull")).action(b("gp-b8", "Push over it")).action(b("gp-b9", "Details")).action(on("gp-b4", "Dismiss")).narrow(narrow),
            w::foot_band("upload", Ico::Upload, "Uploading 12 files").words(words("lower-deck.svg, ").mono("41%")).slim().action(w::row_icon_button("gp-b2", IconName::X, "Stop the upload").px_0().on_click({ let f = Self::part_said(cx, "stopped"); move |_, w, cx| f(w, cx) })).narrow(narrow),
            w::foot_band("picked", Ico::Archive, "3 files selected").action(b("gp-b5", "Move")).foot().narrow(narrow),
        ].into_iter().enumerate().map(|(i, e)| div().id(("gp-band", i)).child(e)));
        block(title, "48 across the screen: the icon, the words, a line of 240 by 4 with how far it is, all of its buttons; the spinner while it runs. Files' own is 40. In a narrow place they stand under each other.", div().flex().flex_col().gap(T::S_4).child(div().id("w").child(at(false))).child(div().id("n").w(W400).child(at(true)))).into_any_element()
    }

    fn p_code(&self, title: &str, cx: &Context<Self>) -> AnyElement {
        let p = &self.parts;
        let (all, [a, b]) = (&p.diff, &p.sides);
        let look = w::CodeLook { digits: 2, pane: false, compact: false };
        let row = |side: usize, i: usize, l: &Rc<w::CodeLine>, look: w::CodeLook, area: &w::CodeArea| {
            let r = w::code_row(i, l.clone(), look, area).side(side);
            if side > 0 || look.pane || l.numbers.iter().all(|n| n.is_none()) { return r; }
            let e = cx.entity().downgrade();
            r.picked(p.picked.is_some_and(|(a, b)| (a.min(b)..=a.max(b)).contains(&i))).on_number(move |ev, _, cx| {
                let _ = e.update(cx, |g, cx| {
                    g.parts.picked = match (ev, g.parts.picked) {
                        (w::NumberPress::Up, p) => p,
                        (w::NumberPress::Over, Some((a, _))) => Some((a, i)),
                        (w::NumberPress::Down { modifiers, .. }, Some((a, _))) if modifiers.shift => Some((a, i)),
                        (_, Some((a, b))) if a == i && b == i => None,
                        _ => Some((i, i)),
                    };
                    cx.notify();
                });
            })
        };
        let list = |area: &w::CodeArea, look: w::CodeLook, sides: Vec<Vec<Rc<w::CodeLine>>>| {
            let rows: Vec<AnyElement> = (0..sides[0].len()).map(|i| div().flex().w_full().children(sides.iter().enumerate().map(|(s, l)| {
                div().flex_1().min_w_0().when(s + 1 < sides.len(), |d| d.border_r_1().border_color(T::line())).child(row(s, i, &l[i], look, area))
            })).into_any_element()).collect();
            let (n, longest) = (sides[0].len(), sides.iter().flatten().map(|l| l.text.chars().count()).max().unwrap_or(0));
            w::code_area(area, n, move |s, k| sides.get(s)?.get(k).cloned()).longest(look, longest).child(div().children(rows))
        };
        block(title, "Rows of 20: the numbers, the sign, the text with its colours, the changed words at 32% on the line's 8%. A press on a number picks its line, held or with Shift up to it. The words can be selected and copied, without the numbers.", div().flex().flex_col().gap(T::S_3)
            .child(cap("In one pane; a long line's text moves under the still numbers")).child(code_ground().child(list(&p.areas[0], look, vec![all.clone()])))
            .child(cap("In two panes, which move together; what one side has not is hatched")).child(code_ground().w(W640).child(list(&p.areas[1], w::CodeLook { pane: true, ..look }, vec![a.clone(), b.clone()])))
            .child(cap("In a panel; a long line breaks")).child(code_ground().w(W400).child(list(&p.areas[2], w::CodeLook { compact: true, ..look }, vec![all.clone()])))).into_any_element()
    }

    fn p_tiles(&self, title: &str, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        const KIND: [(&str, Ico, &str, &str); 5] = [("lower-deck", Ico::Image, "svg", "18 KB"), ("boarding", Ico::Music, "mp3", "2.4 MB"), ("walkthrough", Ico::Film, "mp4", "31 MB"), ("fares-2026", Ico::FileText, "pdf", "412 KB"), ("seats", Ico::Archive, "zip", "9.1 MB")];
        let name = |i: usize| format!("{}-{:03}.{}", KIND[i % 5].0, i + 1, KIND[i % 5].2);
        let said = Self::said(cx);
        let menu = move |i: usize| { let s = said.clone(); let n = name(i); w::row_menu(("gp-tm", i), n.clone(), |_| vec![MenuRow::item("open", "Open").icon(IconName::Eye), MenuRow::item("rename", "Rename").icon(IconName::Pencil), MenuRow::item("delete", "Delete").icon(IconName::Trash).danger().sep()], move |id, w, cx| s(format!("{id} {n}"), w, cx)) };
        let (said, m2) = (Self::said(cx), menu.clone());
        let grid = |key: &'static str, scroll: &UniformListScrollHandle| {
            let (said, menu, m2, s2) = (said.clone(), menu.clone(), m2.clone(), said.clone());
            w::tile_grid(key, 500, move |i| name(i).into(), w::TileLook::media(), scroll, w::tile_h, move |i, at, ring, window, cx| {
                let (_, icon, ext, size) = KIND[i % 5];
                let (m, s) = (menu(i), said.clone());
                let t = w::tile((key, i), name(i), mono(size)).face(icon, ext).ring(ring).narrow(at.narrow).more(m.button(window, cx)).on(w::act(move |w, cx| s(format!("opened {}", name(i)), w, cx)));
                m.on(div().id(("gp-tw", i)), window, cx).child(t)
            }).pad(T::S_4).name("Media").open(move |i, w, cx| s2(format!("opened {}", name(i)), w, cx)).menu(move |i, at, _, cx| m2(i).open(w::Placement::Below(at), true, cx))
        };
        let one = |k: usize, s: Show| div().w(px(160.)).child(w::tile(("gp-ts", k), "lower-deck.svg", mono("18 KB")).face(Ico::Image, "svg").show(s)).into_any_element();
        let _ = window;
        block(title, "160 at least and as many as fit, 12 apart, 16 from row to row; only the rows on the screen are made (these are 500). The arrows go over them, Enter opens one; they go on from the one last pressed. Under 560 three across, 8 apart.",
            div().flex().flex_col().gap(T::S_3).child(row_of(vec![one(0, Show::Live), one(1, Show::Hover), one(2, Show::Focus)]))
                .child(div().flex().items_start().gap(T::S_4).child(place(px(480.)).flex_1().min_w_0().child(grid("gp-tiles", &self.parts.tiles[0]))).child(place(px(480.)).w(W400).flex_none().child(grid("gp-tiles2", &self.parts.tiles[1]))))).into_any_element()
    }

    fn p_figure(&mut self, title: &str, cx: &mut Context<Self>) -> AnyElement {
        let line = |k: usize| (0..24).map(|i| { let x = (i + k) as f32; 40. + 30. * (x * 0.7).sin() + 10. * (x * 1.9).cos() }).collect::<Vec<_>>();
        let fig = |k: usize| { let l = line(k); let now = *l.last().unwrap(); w::Fig::new(format!("{now:.0}%"), l).floor(100.).limit(now, 70.) };
        let step = self.parts.step;
        for (i, f) in self.parts.figs.iter().enumerate() { f.update(cx, |v, cx| v.set(fig(step + i * 5), cx)); }
        let hot = w::Fig::new("93%", vec![40., 44., 60., 71., 88., 93.]).floor(100.).limit(93., 80.);
        block(title, "The words in mono and the last minutes as a 1.5 line of 48 by 12, grey, red once past its limit, or amber (Docker's, over 90%). A leaf: its own number draws it again and nothing round it.", div().flex().flex_col().gap(T::S_3)
            .child(row_of(vec![w::figure(&w::Fig::new("3%", vec![2., 3., 2., 5., 3., 3.]).floor(100.), true).into_any_element(), w::figure(&w::Fig::new("142 MB", vec![120., 124., 131., 140., 142.]), true).into_any_element(), w::figure(&hot, true).into_any_element(), w::figure(&hot, false).into_any_element(), w::figure(&hot.clone().warns(), true).into_any_element(), w::figure(&w::Fig::new("—", vec![]), true).into_any_element()]))
            .child(cap("In a row of facts")).child(div().w(W400).child(row_of(vec![div().w(T::S_8 * 3.).child("Memory").into_any_element(), w::figure_line(&w::Fig::new("142 MB", vec![120., 124., 131., 140., 142.])).map_or(div().into_any_element(), |d| d.into_any_element())])))
            .child(cap("Docker's: 60 high, the last 90 samples from the right, two series, over its limit in amber"))
            .child(div().flex().gap(T::S_4).child(place(px(92.)).w(px(332.)).p(T::S_4).child(w::chart(line(0), vec![], 100., false))).child(place(px(92.)).w(px(332.)).p(T::S_4).child(w::chart((0..5).flat_map(line).collect(), (3..8).flat_map(line).map(|v| v * 0.4).collect(), 90., false))).child(place(px(92.)).flex_1().p(T::S_4).child(w::chart((0..5).flat_map(line).collect(), vec![], 80., true))))
            .child(live("Live", row_of(vec![self.parts.figs[0].clone().into_any_element(), self.parts.figs[1].clone().into_any_element(), w::small_button("gp-fs", "Next sample", None, Kind::Default).on_click({ let f = Self::part_set(cx, |p| p.step += 1); move |_, w, cx| f(w, cx) }).into_any_element()])))).into_any_element()
    }

    fn p_menu(&self, title: &str, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let mut list = div().flex().flex_col().w(W400);
        for i in 0..SVC.len() {
            let said = Self::said(cx);
            let runs = i < 2;
            let m = w::row_menu(("gp-rm", i), SVC[i].1, move |_| {
                let stop = MenuRow::item("stop", "Stop").icon(IconName::Square);
                vec![MenuRow::item("logs", "Logs").icon(IconName::FileText), MenuRow::item("restart", "Restart").icon(IconName::RefreshCw), if runs { stop } else { w::cannot(stop, "It is not running") }, MenuRow::item("remove", "Remove").icon(IconName::Trash).danger().sep()]
            }, move |id, w, cx| said(format!("{id} {}", SVC[i].1), w, cx));
            let row = div().id(("gp-rmr", i)).flex().items_center().gap(T::S_05).rounded(T::R_CTL).pr(T::S_1).when(m.is_open(cx), |d| d.bg(T::bg2()))
                .child(div().flex_1().min_w_0().child(svc(i, ("gp-rml", i)).on(Self::part_said(cx, format!("opened {}", SVC[i].1))))).child(m.button(window, cx));
            list = list.child(m.on(row, window, cx));
        }
        block(title, "The \"…\", a right click, Shift F10 and the Menu key open the same rows. What can't be done now is greyed and says why.", list).into_any_element()
    }

    fn p_live(&mut self, title: &str, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        if self.parts.watch.is_none() {
            let e = cx.entity().downgrade();
            self.parts.watch = Some(w::watch(Duration::from_secs(2), window, cx, move |one, cx| { let _ = e.update(cx, |g, cx| { g.parts.asked += 1; cx.notify(); }); drop(one); }));
        }
        let since = self.parts.since;
        block(title, "One clock for all that count, a second at a time, and only those on the screen. Asking runs while its place shows and the window is active, at once when it comes back.", div().flex().flex_col().gap(T::S_3)
            .children(self.parts.watch.as_ref().map(|w| w.mark()))
            .child(row_of(vec![div().flex().gap(T::S_2).child("Running").child(div().font_family(T::MONO_DS).text_color(T::t2()).child(w::elapsed("gp-el", since))).into_any_element()]))
            .child(div().w(W400).child(w::row2("gp-lr2", "Read the seat map").sub("Reading src/seats/map.js").dot("ok", false).since(since)))
            .child(div().w(W400).child(w::lrow("gp-lr3", "Crundi redesign").id("r7").dot("ok", false).sub("Web shell out").rt(w::RtLine::since(since), mono("$18.40"))))
            .child(div().w(W400).child(w::stats([w::stat("Time", "").since(since).of("of 8:00")])))
            .child(format!("Asked {} times", self.parts.asked))).into_any_element()
    }
}

