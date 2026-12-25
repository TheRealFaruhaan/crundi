//! The map's shortcuts (MM19): every way of working it, by group, as the
//! web's `helpRows`, Touch last. One table: the sheet is drawn from it, and
//! the test drives the keys it names.

use super::{sizes::*, *};
use crundi_core::driver::rendered;
use crundi_theme::T;
use crundi_widgets::{self as w, IconName, Kind};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::collections::HashSet;
use Mark::*;

/// Keys as "Ctrl+Enter", a thing done in quotes; "|" between the ways.
pub(super) struct Row { pub(super) keys: &'static str, pub(super) does: &'static str, pub(super) pic: Option<Pic> }
pub(super) struct Group { pub(super) name: &'static str, pub(super) rows: &'static [Row] }

/// A box of a picture: there; the one it comes to; the one held.
#[derive(Clone, Copy, PartialEq)]
pub(super) enum Mark { Plain, New, Held }
/// A little tree: boxes (column, row, words), the lines between them (from,
/// to, dashed), and what it says.
pub(super) struct Pic { boxes: &'static [(u8, u8, &'static str, Mark)], links: &'static [(usize, usize, bool)], note: &'static str }

pub(super) const TABLE: &[Group] = &[
    Group { name: "Adding ideas", rows: &[
        Row { keys: "\"Add idea\"", does: "Start a new top-level idea, typed in place. A dashed \"add idea\" box starts one under that idea.", pic: None },
        Row { keys: "Enter", does: "Save it and stop adding. The idea stays selected.", pic: None },
        Row { keys: "Ctrl+Enter", does: "Save it and start the next idea at the same level.", pic: Some(Pic {
            boxes: &[(0, 1, "Trip", Plain), (1, 0, "Flights", Plain), (1, 1, "Hotel", Plain), (1, 2, "next idea", New)],
            links: &[(0, 1, false), (0, 2, false), (0, 3, true)],
            note: "You typed \"Hotel\" and pressed Ctrl+Enter: the next box opens below it, under the same parent." }) },
        Row { keys: "Tab", does: "Save it and start an idea nested under it.", pic: Some(Pic {
            boxes: &[(0, 1, "Trip", Plain), (1, 0, "Flights", Plain), (1, 1, "Hotel", Plain), (2, 1, "nested idea", New)],
            links: &[(0, 1, false), (0, 2, false), (2, 3, true)],
            note: "You typed \"Hotel\" and pressed Tab: the next box opens one level in, under \"Hotel\"." }) },
        Row { keys: "Shift+Tab", does: "Save it and start an idea one level out, beside its parent. From the top level, a new top-level idea.", pic: Some(Pic {
            boxes: &[(0, 0, "Trip", Plain), (1, 0, "Hotel", Plain), (2, 0, "Near beach", Plain), (1, 1, "next idea", New)],
            links: &[(0, 1, false), (1, 2, false), (0, 3, true)],
            note: "You typed \"Near beach\" and pressed Shift+Tab: the next box steps back out, beside \"Hotel\"." }) },
        Row { keys: "Shift+Enter", does: "A new line inside the idea.", pic: None },
        Row { keys: "Esc", does: "Close the box without saving what is in it. Clicking elsewhere does the same.", pic: None },
    ] },
    Group { name: "Editing", rows: &[
        Row { keys: "\"Click\"", does: "Edit the idea where it is. It opens to about seven lines, then scrolls.", pic: None },
        Row { keys: "Enter", does: "Save the edit and stop. Clicking elsewhere saves it too.", pic: None },
        Row { keys: "Ctrl+Enter", does: "Save the edit and start the next idea at the same level, as when adding.", pic: None },
        Row { keys: "Esc", does: "Throw the edit away; the idea reads as it did.", pic: None },
        Row { keys: "Tab|Shift+Tab", does: "Save the edit and carry on adding: nested under it, or one level out.", pic: None },
        Row { keys: "\"Double-click\"", does: "Open the details beside the map: notes, the link to a task, media, move, delete.", pic: None },
    ] },
    Group { name: "Moving about", rows: &[
        Row { keys: "Ctrl+Shift+Up|Ctrl+Shift+Down", does: "The idea above or below on the same level, carrying on into the next parent when one runs out.", pic: Some(Pic {
            boxes: &[(0, 0, "Trip", Plain), (1, 0, "Hotel", Held), (0, 1, "Work", Plain), (1, 1, "Budget", New)],
            links: &[(0, 1, false), (2, 3, false)],
            note: "From \"Hotel\", Ctrl+Shift+Down goes to \"Budget\": the next idea on that level, though it belongs to \"Work\"." }) },
        Row { keys: "Ctrl+Shift+Left", does: "Its parent.", pic: None },
        Row { keys: "Ctrl+Shift+Right", does: "The middle idea under it (the earlier of the two middles when there is an even number); a folded idea unfolds.", pic: Some(Pic {
            boxes: &[(0, 1, "Trip", Held), (1, 0, "Flights", Plain), (1, 1, "Hotel", New), (1, 2, "Visa", Plain)],
            links: &[(0, 1, false), (0, 2, false), (0, 3, false)],
            note: "From \"Trip\", Ctrl+Shift+Right lands on \"Hotel\", the middle of its three." }) },
        Row { keys: "Enter", does: "With an idea selected: edit it. Enter again saves. While editing, Ctrl+Shift and an arrow saves and takes the editing with you.", pic: None },
        Row { keys: "Ctrl+Enter|Tab|Shift+Tab", does: "With an idea selected and nothing being typed, these start a new idea as they do while typing: at its level, nested under it, or one level out.", pic: None },
        Row { keys: "Esc", does: "Let go of the selection. A click anywhere that is not an idea does the same.", pic: None },
        Row { keys: "Delete", does: "With an idea selected: its edge turns red and says what would go. Press Delete again within 3 seconds to delete the idea and everything under it. Any other key or a click cancels.", pic: Some(Pic {
            boxes: &[(0, 0, "Trip", Plain), (1, 0, "Hotel", Held), (2, 0, "Near beach", Plain), (1, 1, "Visa", Plain)],
            links: &[(0, 1, false), (1, 2, false), (0, 3, false)],
            note: "With \"Hotel\" selected, Delete twice removes \"Hotel\" and \"Near beach\". \"Visa\" stays." }) },
    ] },
    Group { name: "Moving ideas", rows: &[
        Row { keys: "\"Drag onto an idea\"", does: "It becomes a child of that idea.", pic: Some(Pic {
            boxes: &[(0, 0, "Trip", Plain), (1, 0, "Hotel", Plain), (0, 1, "Visa", Held), (1, 1, "Visa", New)],
            links: &[(0, 1, false), (0, 3, true)],
            note: "Drop \"Visa\" on the middle of \"Trip\": it moves under \"Trip\"." }) },
        Row { keys: "\"Drag to the edge of an idea\"", does: "Dropped on the top or bottom edge of an idea, it goes just before or after it. A gap opens where it will land.", pic: Some(Pic {
            boxes: &[(0, 1, "Trip", Plain), (1, 0, "Visa", New), (1, 1, "Flights", Plain), (1, 2, "Hotel", Plain)],
            links: &[(0, 1, true), (0, 2, false), (0, 3, false)],
            note: "Drop \"Visa\" on the top edge of \"Flights\": it becomes the one before it." }) },
        Row { keys: "\"Drag onto empty map\"", does: "It becomes a top-level idea.", pic: None },
        Row { keys: "\"Drag onto a chat or terminal\"", does: "Puts a reference to the idea in the message.", pic: None },
        Row { keys: "\"Move\"", does: "In the details: move it up or down, make it a top-level idea, or put it under another idea.", pic: None },
    ] },
    Group { name: "Looking around", rows: &[
        Row { keys: "Ctrl+Scroll|\"pinch\"", does: "Zoom, around the pointer.", pic: None },
        Row { keys: "Ctrl++|Ctrl+\u{2212}", does: "Zoom in or out, about the middle of the map (also while typing).", pic: None },
        Row { keys: "\"Fit\"", does: "Zoom so the whole map is in view.", pic: None },
        Row { keys: "+|\u{2212}", does: "With an idea selected: + unfolds what is under it, \u{2212} folds it away.", pic: None },
        Row { keys: "\"Fold button\"", does: "The small button on an idea folds or unfolds what is under it; folded, it says how many are under it.", pic: Some(Pic {
            boxes: &[(0, 0, "Trip  2", Held), (1, 0, "Flights", Plain), (1, 1, "Hotel", Plain)],
            links: &[(0, 1, true), (0, 2, true)],
            note: "Folded, \"Trip\" keeps its ideas but hides them until you unfold it." }) },
        Row { keys: "\"Hover\"", does: "Shows the whole of a long idea.", pic: None },
        Row { keys: "\"Filter ideas\"", does: "Lights up the ideas that match (their text, notes or linked task) and dims the rest; the count says how many.", pic: None },
        Row { keys: "\"Projects\"", does: "Hide the ideas of a project (and everything under them); \"N hidden\" says how many are out of view, Show all brings them back.", pic: None },
        Row { keys: "\"Show finished\"", does: "Off: ideas linked to a card in Done, or to a ticked subtask, are hidden with what is under them.", pic: None },
    ] },
    Group { name: "Touch", rows: &[
        Row { keys: "\"Tap\"", does: "Select an idea: its actions show in the bar at the foot (Edit, Add under it, Details, Fold, Move, Delete).", pic: None },
        Row { keys: "\"Tap again\"", does: "Edit the selected idea where it is. Tap elsewhere to save.", pic: None },
        Row { keys: "\"Hold, then drag\"", does: "Move an idea: onto another to put it under it, onto an edge to put it before or after, onto empty map for the top level, onto a chat or terminal for its reference.", pic: None },
        Row { keys: "\"Pinch\"", does: "Zoom around your fingers. The buttons at the corner zoom in, out, and fit the whole map.", pic: None },
        Row { keys: "\"add idea\"", does: "The dashed box under an idea starts a new idea under it. While typing, the two buttons in the box save and start the next one at its level, or one under it.", pic: None },
    ] },
];

/// One way of a row: caps, or a thing done.
#[derive(Debug, PartialEq)]
pub(super) enum Way { Keys(Vec<&'static str>), Word(&'static str) }

pub(super) fn ways(keys: &'static str) -> Vec<Way> {
    keys.split('|').map(|one| match one.strip_prefix('"') {
        Some(word) => Way::Word(word.trim_end_matches('"')),
        None if one == "+" => Way::Keys(vec!["+"]),
        None => match one.strip_suffix("++") { Some(k) => Way::Keys(vec![k, "+"]), None => Way::Keys(one.split('+').collect()) },
    }).collect()
}

fn rows() -> impl Iterator<Item = &'static Row> { TABLE.iter().flat_map(|g| g.rows) }

pub struct Sheet { open: HashSet<usize>, scroll: FocusHandle }

pub(super) fn open_help(window: &mut Window, cx: &mut App) {
    let v = cx.new(|cx| Sheet { open: HashSet::new(), scroll: cx.focus_handle() });
    let f = v.read(cx).scroll.clone();
    let at = places(cx).into_iter().find(|at| on_show(at, cx));
    open_dialog(Dlg::Help(v), at, window, cx);
    f.focus(window, cx);
}

impl Sheet {
    fn all(&self) -> bool { rows().enumerate().all(|(i, r)| r.pic.is_none() || self.open.contains(&i)) }
    pub(super) fn toggle(&mut self, i: usize, cx: &mut Context<Self>) { if rows().nth(i).is_some_and(|r| r.pic.is_some()) { if !self.open.remove(&i) { self.open.insert(i); } cx.notify(); } }
    pub(super) fn toggle_all(&mut self, cx: &mut Context<Self>) {
        self.open = if self.all() { HashSet::new() } else { rows().enumerate().filter(|(_, r)| r.pic.is_some()).map(|(i, _)| i).collect() };
        cx.notify();
    }
    pub(super) fn state(&self) -> Value {
        let mut out = vec![];
        for g in TABLE {
            out.push(json!({ "head": g.name, "keys": "", "text": "", "dia": false, "open": false }));
            for r in g.rows { let i = out.iter().filter(|v| v["head"] == "").count(); out.push(json!({ "head": "", "keys": r.keys, "text": r.does, "dia": r.pic.is_some(), "open": self.open.contains(&i) })); }
        }
        json!({ "all": self.all(), "rows": out })
    }
}

/// The keys of a row, in their column.
fn caps(keys: &'static str) -> Div {
    let small = |t: &'static str| div().text_size(T::TX_SMALL).text_color(T::t3()).child(t);
    let mut col = div().flex().flex_wrap().items_center().flex_none().gap(T::S_1).w(KEYS_W);
    for (i, way) in ways(keys).into_iter().enumerate() {
        if i > 0 { col = col.child(small("or")); }
        col = col.child(match way {
            Way::Word(t) => div().px(T::S_2).py(KEY_WORD).rounded(T::S_1).bg(T::bg2()).text_size(T::TX_META).text_color(T::t1()).whitespace_nowrap().child(t),
            Way::Keys(k) => {
                let mut d = div().flex().items_center().gap(KEY_GAP);
                for (i, k) in k.into_iter().enumerate() { if i > 0 { d = d.child(small("+")); } d = d.child(w::kbd(k)); }
                d
            }
        });
    }
    col
}

fn picture(p: &'static Pic) -> Div {
    let (cols, rows) = p.boxes.iter().fold((0, 0), |(c, r), b| (c.max(b.0), r.max(b.1)));
    let (x, y) = (|c: u8| DIA_PAD + c as f32 * DIA_COL, |r: u8| DIA_PAD + r as f32 * DIA_ROW);
    let lines = canvas(|_, _, _| {}, move |b, _, window, _| for dashed in [false, true] {
        let mut pb = PathBuilder::stroke(px(DIA_LINE));
        if dashed { pb = pb.dash_array(&[px(3.), px(3.)]); }
        let these: Vec<[f32; 4]> = p.links.iter().filter(|l| l.2 == dashed).map(|l| { let (a, b) = (p.boxes[l.0], p.boxes[l.1]); [x(a.0) + DIA_W, y(a.1) + DIA_H / 2., x(b.0), y(b.1) + DIA_H / 2.] }).collect();
        for l in &these { curve(&mut pb, l, 1.); }
        if these.is_empty() { continue; }
        pb.translate(b.origin);
        if let Ok(path) = pb.build() { window.paint_path(path, T::line_2()); }
    }).absolute().inset_0().size_full();
    let mut pic = div().relative().w(px(x(cols) + DIA_W + DIA_PAD)).h(px(y(rows) + DIA_H + DIA_PAD)).child(lines);
    for (c, r, t, m) in p.boxes {
        pic = pic.child(div().absolute().left(px(x(*c))).top(px(y(*r))).w(px(DIA_W)).h(px(DIA_H)).rounded(T::R_CTL).flex().items_center().justify_center()
            .bg(if *m == New { T::bg3() } else { T::bg2() }).border_1().border_color(if *m == Plain { T::line_2() } else { T::accent() }).when(*m == Held, |d| d.border_dashed())
            .text_size(DIA_TEXT).font_weight(T::W_600).text_color(if *m == Plain { T::t2() } else { T::t1() }).child(*t));
    }
    div().flex().flex_col().gap(T::S_1).pt(T::S_1).pb(T::S_3).pl(DIA_LEFT).child(pic).child(div().text_size(T::TX_META).line_height(relative(LINK_LH)).text_color(T::t3()).child(p.note))
}

impl Render for Sheet {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("mindmap-help");
        // (The web's dialog body keeps 12 between its groups, and a group after another 16 more.)
        let mut body = div().flex().flex_col().gap(T::S_3).px(T::S_5).py(T::S_1);
        let mut i = 0;
        for (gi, g) in TABLE.iter().enumerate() {
            let mut group = div().flex().flex_col().gap(T::S_05).when(gi > 0, |d| d.mt(T::S_4)).child(w::field_label(g.name).mb(T::S_2));
            for r in g.rows {
                let (n, open) = (i, self.open.contains(&i));
                i += 1;
                let line = div().id(("mmh-row", n)).flex().items_start().gap(T::S_3).py(T::S_1).child(caps(r.keys))
                    .child(div().flex_1().min_w_0().text_size(T::TX).line_height(relative(T::LH)).text_color(T::t2()).child(r.does));
                group = group.child(match &r.pic {
                    None => line.into_any_element(),
                    Some(p) => div().flex().flex_col()
                        .child(line.role(Role::Button).aria_label(r.does).tab_index(0).cursor_pointer().rounded(T::R_CTL).focus_visible(|d| d.bg(T::bg3()))
                            .child(div().flex_none().mt(MORE_TOP).text_color(T::t3()).child(w::icon(if open { IconName::ChevronDown } else { IconName::ChevronRight }, T::IC)))
                            .on_click(cx.listener(move |s, _, _, cx| s.toggle(n, cx))))
                        .when(open, |d| d.child(picture(p))).into_any_element(),
                });
            }
            body = body.child(group);
        }
        let all = w::small_button("mmh-all", if self.all() { "Hide all pictures" } else { "Show all pictures" }, None, Kind::Ghost).on_click(cx.listener(|s, _, _, cx| s.toggle_all(cx)));
        let foot = dialog_foot().child(w::button("mmh-close", "Close").on_click(|_, window, cx| close_dialog(window, cx)));
        div().track_focus(&self.scroll).flex().flex_col().w_full().min_h_0().max_h_full().child(w::dialog("mmh-body", dialog_head("Mindmap shortcuts", Some(all.into_any_element())), body, Some(foot.into_any_element())))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn the_sheet_reads_as_the_web() {
        assert_eq!(TABLE.iter().map(|g| g.name).collect::<Vec<_>>(), ["Adding ideas", "Editing", "Moving about", "Moving ideas", "Looking around", "Touch"]);
        // Word for word the web's own table (its keys, its words, its pictures' notes).
        let web = include_str!("../../../../../app/vendor/crundi-mindmap.js");
        let web = &web[web.find("function helpRows()").unwrap()..web.find("function keysHtml").unwrap()];
        for r in rows() {
            assert!(web.contains(&format!("['{}',", r.keys)), "{}", r.keys);
            assert!(web.contains(r.does), "{}", r.does);
            if let Some(p) = &r.pic { assert!(web.contains(p.note), "{}", p.note); }
        }
        assert_eq!((rows().count(), rows().filter(|r| r.pic.is_some()).count()), (web.matches("\n        ['").count(), web.matches("diagram(").count()));
    }

    #[test]
    fn keys_are_taken_apart() {
        assert_eq!(ways("Ctrl++|Ctrl+\u{2212}"), [Way::Keys(vec!["Ctrl", "+"]), Way::Keys(vec!["Ctrl", "\u{2212}"])]);
        assert_eq!(ways("+|\u{2212}"), [Way::Keys(vec!["+"]), Way::Keys(vec!["\u{2212}"])]);
        assert_eq!(ways("Ctrl+Scroll|\"pinch\""), [Way::Keys(vec!["Ctrl", "Scroll"]), Way::Word("pinch")]);
        assert_eq!(ways("Ctrl+Shift+Up").len(), 1);
    }

    #[test]
    fn every_line_of_a_picture_joins_two_boxes() {
        for p in rows().filter_map(|r| r.pic.as_ref()) { for l in p.links { assert!(l.0 < p.boxes.len() && l.1 < p.boxes.len() && p.boxes[l.0].0 < p.boxes[l.1].0, "{}", p.note); } }
    }
}
