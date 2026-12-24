//! The Mind map's shortcut sheet (the web's mmHelpHtml and mmDiagram): every
//! way of working the map, by section, a few with a little tree that opens
//! under them. The words are the web's. Moved over from the Slint client
//! (native-client/src/planning/mindmap_help.rs) as it was.

use super::{curves, focus_canvas, redraw, with, M};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

/// A piece of a row's keys: ("kbd" | "plus" | "or" | "word", text). A row's
/// keys are lines of these (the web's flex-wrap: the long ones break).
pub type Keys = Vec<Vec<(&'static str, String)>>;

/// A little tree: boxes (column, row, words, "" | "new" | "held"), links
/// (from, to, dashed), and the note under it.
pub struct Dia { pub boxes: Vec<(i32, i32, &'static str, &'static str)>, pub links: Vec<(usize, usize, bool)>, pub note: &'static str }

pub enum Row { Head(&'static str), Item { keys: Keys, text: &'static str, dia: Option<Dia> } }

fn key(k: &str) -> Vec<(&'static str, String)> {
    let mut out = vec![];
    for (i, p) in k.split('+').enumerate() {
        if i > 0 { out.push(("plus", "+".to_string())); }
        out.push(("kbd", p.trim().to_string()));
    }
    out
}
fn word(w: &str) -> Vec<(&'static str, String)> { vec![("word", w.to_string())] }
fn or(w: &str) -> Vec<(&'static str, String)> { vec![("or", w.to_string())] }
fn one(parts: Vec<Vec<(&'static str, String)>>) -> Keys { vec![parts.concat()] }
fn item(keys: Keys, text: &'static str, dia: Option<Dia>) -> Row { Row::Item { keys, text, dia } }

/// The sheet's rows, in the web's order.
pub fn rows() -> Vec<Row> {
    let t = |extra: Vec<(i32, i32, &'static str, &'static str)>| { let mut b = vec![(0, 1, "Trip", ""), (1, 0, "Flights", ""), (1, 1, "Hotel", "")]; b.extend(extra); b };
    vec![
        Row::Head("ADDING IDEAS"),
        item(one(vec![word("+ Add idea")]), "Start a new top-level idea, typed in place. A dashed \"add idea\" box starts one under that idea.", None),
        item(one(vec![key("Enter")]), "Save it and stop adding. The ring stays on it.", None),
        item(one(vec![key("Ctrl+Enter")]), "Save it and start the next idea at the same level.",
            Some(Dia { boxes: t(vec![(1, 2, "next idea", "new")]), links: vec![(0, 1, false), (0, 2, false), (0, 3, true)], note: "You typed \"Hotel\" and pressed Ctrl+Enter: the next box opens below it, under the same parent." })),
        item(one(vec![key("Tab")]), "Save it and start an idea nested under it.",
            Some(Dia { boxes: t(vec![(2, 1, "nested idea", "new")]), links: vec![(0, 1, false), (0, 2, false), (2, 3, true)], note: "You typed \"Hotel\" and pressed Tab: the next box opens one level in, under \"Hotel\"." })),
        item(one(vec![key("Shift+Tab")]), "Save it and start an idea one level out, beside its parent. From the top level, a new top-level idea.",
            Some(Dia { boxes: vec![(0, 0, "Trip", ""), (1, 0, "Hotel", ""), (2, 0, "Near beach", ""), (1, 1, "next idea", "new")], links: vec![(0, 1, false), (1, 2, false), (0, 3, true)], note: "You typed \"Near beach\" and pressed Shift+Tab: the next box steps back out, beside \"Hotel\"." })),
        item(one(vec![key("Shift+Enter")]), "A new line inside the idea.", None),
        item(one(vec![key("Esc")]), "Close the box without saving what is in it. Clicking elsewhere does the same.", None),
        Row::Head("EDITING"),
        item(one(vec![word("Click")]), "Edit the idea where it is. It opens to about seven lines, then scrolls.", None),
        item(one(vec![key("Enter")]), "Save the edit and stop. Clicking elsewhere saves it too.", None),
        item(one(vec![key("Ctrl+Enter")]), "Save the edit and start the next idea at the same level, as when adding.", None),
        item(one(vec![key("Esc")]), "Throw the edit away; the idea reads as it did.", None),
        item(one(vec![key("Tab"), or("or"), key("Shift+Tab")]), "Save the edit and carry on adding: nested under it, or one level out.", None),
        item(one(vec![word("Double-click")]), "Open the details: notes, a link to a task, media, delete.", None),
        Row::Head("MOVING ABOUT"),
        item(one(vec![key("Ctrl+Shift+Up / Down")]), "The idea above or below on the same level, carrying on into the next parent when one runs out.",
            Some(Dia { boxes: vec![(0, 0, "Trip", ""), (1, 0, "Hotel", "held"), (0, 1, "Work", ""), (1, 1, "Budget", "new")], links: vec![(0, 1, false), (2, 3, false)], note: "From \"Hotel\", Ctrl+Shift+Down goes to \"Budget\": the next idea on that level, though it belongs to \"Work\"." })),
        item(one(vec![key("Ctrl+Shift+Left")]), "Its parent.", None),
        item(one(vec![key("Ctrl+Shift+Right")]), "The middle idea under it (the earlier of the two middles when there is an even number).",
            Some(Dia { boxes: vec![(0, 1, "Trip", "held"), (1, 0, "Flights", ""), (1, 1, "Hotel", "new"), (1, 2, "Visa", "")], links: vec![(0, 1, false), (0, 2, false), (0, 3, false)], note: "From \"Trip\", Ctrl+Shift+Right lands on \"Hotel\", the middle of its three." })),
        item(one(vec![key("Enter")]), "With the ring on an idea: switch editing on. Enter again saves and switches it off. While editing, Ctrl+Shift and an arrow saves and takes the editing with you.", None),
        item(vec![[key("Ctrl+Enter"), or(","), key("Tab"), or(",")].concat(), key("Shift+Tab")], "With the ring on an idea and nothing being typed, these start a new idea just as they do while typing: at its level, nested under it, or one level out.", None),
        item(one(vec![key("Esc")]), "Let go of the ring. A click anywhere that is not an idea does the same.", None),
        item(one(vec![key("Delete")]), "With the ring on an idea: the ring turns amber and says what would go. Press Delete again while it is amber to delete the idea and everything under it. Any other key, a click, or a few seconds cancels.",
            Some(Dia { boxes: vec![(0, 0, "Trip", ""), (1, 0, "Hotel", "held"), (2, 0, "Near beach", ""), (1, 1, "Visa", "")], links: vec![(0, 1, false), (1, 2, false), (0, 3, false)], note: "With the ring on \"Hotel\", Delete twice removes \"Hotel\" and \"Near beach\". \"Visa\" stays." })),
        Row::Head("MOVING IDEAS"),
        item(one(vec![word("Drag onto an idea")]), "It becomes a child of that idea.",
            Some(Dia { boxes: vec![(0, 0, "Trip", ""), (1, 0, "Hotel", ""), (0, 1, "Visa", "held"), (1, 1, "Visa", "new")], links: vec![(0, 1, false), (0, 3, true)], note: "Drop \"Visa\" on the middle of \"Trip\": it moves under \"Trip\"." })),
        item(one(vec![word("Drag to the edge of an idea")]), "Dropped on the top or bottom edge of an idea, it goes just before or after it.",
            Some(Dia { boxes: vec![(0, 1, "Trip", ""), (1, 0, "Visa", "new"), (1, 1, "Flights", ""), (1, 2, "Hotel", "")], links: vec![(0, 1, true), (0, 2, false), (0, 3, false)], note: "Drop \"Visa\" on the top edge of \"Flights\": it becomes the one before it." })),
        item(one(vec![word("Drag onto a chat or terminal")]), "Puts a reference to the idea in the message.", None),
        Row::Head("LOOKING AROUND"),
        item(one(vec![key("Ctrl+Scroll"), or("or"), word("pinch")]), "Zoom, around the pointer.", None),
        item(one(vec![key("Ctrl++"), or("or"), key("Ctrl+\u{2212}")]).into_iter().map(|l| fix_plus(l)).collect(), "Zoom in or out, about the middle of the map.", None),
        item(one(vec![vec![("kbd", "+".to_string())], or("or"), vec![("kbd", "\u{2212}".to_string())]]), "With the ring on an idea: + unfolds what is under it, \u{2212} folds it away.", None),
        item(one(vec![word("\u{2212} / +")]), "The small button on an idea folds or unfolds what is under it.",
            Some(Dia { boxes: vec![(0, 0, "Trip  +", "held"), (1, 0, "Flights", ""), (1, 1, "Hotel", "")], links: vec![(0, 1, true), (0, 2, true)], note: "Folded, \"Trip\" keeps its ideas but hides them until you unfold it." })),
        item(one(vec![word("Hover")]), "Shows the whole of a long idea.", None),
        item(one(vec![word("Filter ideas")]), "Lights up the ideas that match and dims the rest.", None),
    ]
}

/// "Ctrl++" splits into Ctrl, +, "", "": put the + key back.
fn fix_plus(l: Vec<(&'static str, String)>) -> Vec<(&'static str, String)> {
    let mut out: Vec<(&'static str, String)> = vec![];
    let mut i = 0;
    while i < l.len() {
        if l[i].0 == "kbd" && l[i].1.is_empty() && i + 2 < l.len() && l[i + 2].0 == "kbd" && l[i + 2].1.is_empty() {
            out.push(("kbd", "+".to_string()));
            i += 3;
            continue;
        }
        out.push(l[i].clone());
        i += 1;
    }
    out
}

/// A tree's size and its lines, as SVG path data (solid, dashed): columns
/// `cw` apart, rows `rh`, boxes `bw` by `bh`, `pad` around.
pub fn dia_paths(d: &Dia, cw: f32, rh: f32, bw: f32, bh: f32, pad: f32) -> (f32, f32, String, String) {
    let cols = d.boxes.iter().map(|b| b.0).max().unwrap_or(0) + 1;
    let rows = d.boxes.iter().map(|b| b.1).max().unwrap_or(0) + 1;
    let w = pad * 2.0 + (cols - 1) as f32 * cw + bw;
    let h = pad * 2.0 + (rows - 1) as f32 * rh + bh;
    let (mut solid, mut dash) = (String::new(), String::new());
    for (a, b, dashed) in &d.links {
        let (a, b) = (d.boxes[*a], d.boxes[*b]);
        let (x1, y1) = (pad + a.0 as f32 * cw + bw, pad + a.1 as f32 * rh + bh / 2.0);
        let (x2, y2) = (pad + b.0 as f32 * cw, pad + b.1 as f32 * rh + bh / 2.0);
        if *dashed { dash += &super::tree::dashed_path(x1, y1, x2, y2, 3.0, 3.0); } else {
            let m = (x1 + x2) / 2.0;
            solid += &format!("M {x1:.1} {y1:.1} C {m:.1} {y1:.1} {m:.1} {y2:.1} {x2:.1} {y2:.1} ");
        }
    }
    (w, h, solid, dash)
}

/// The same lines as end points and whether dashed, for GPUI's paths.
pub fn dia_links(d: &Dia, cw: f32, rh: f32, bw: f32, bh: f32, pad: f32) -> Vec<([f32; 4], bool)> {
    d.links.iter().map(|(a, b, dashed)| {
        let (a, b) = (d.boxes[*a], d.boxes[*b]);
        ([pad + a.0 as f32 * cw + bw, pad + a.1 as f32 * rh + bh / 2.0, pad + b.0 as f32 * cw, pad + b.1 as f32 * rh + bh / 2.0], *dashed)
    }).collect()
}

pub(super) fn open_help(window: &mut Window, cx: &mut App) {
    let n = rows().len();
    let f = with(cx, |s| { if s.h_open.len() != n { s.h_open = vec![false; n]; } s.h_shown = true; s.ui.as_ref().map(|u| u.h_focus.clone()) });
    super::open_dialog(super::Dlg::Help, window, cx);
    if let Some(f) = f { f.focus(window, cx); }
    redraw(cx);
}

pub(super) fn h_toggle(i: usize, cx: &mut App) { with(cx, |s| if let Some(o) = s.h_open.get_mut(i) { *o = !*o; }); }

pub(super) fn h_act(a: &str, window: &mut Window, cx: &mut App) {
    if a == "all" {
        // Only the rows with a picture count (the others have nothing to open).
        let dias: Vec<bool> = rows().iter().map(|r| matches!(r, Row::Item { dia: Some(_), .. })).collect();
        with(cx, |s| {
            let open = s.h_open.iter().zip(&dias).any(|(o, d)| *d && !*o);
            for (o, d) in s.h_open.iter_mut().zip(&dias) { if *d { *o = open; } }
            s.h_all = open;
        });
    } else {
        let was = with(cx, |s| std::mem::replace(&mut s.h_shown, false));
        if was && w::modal_open(cx) { w::close_dialog(window, cx); }
        focus_canvas(window, cx);
    }
    redraw(cx);
}

/// A shortcut's little tree (mmDiagram): boxes in columns and rows, the lines
/// between them, and the note under it.
pub(super) fn diagram(d: &Dia) -> AnyElement {
    let (cw, rh, bw, bh, pad) = (f32::from(T::MINDMAP_DIA_COL), f32::from(T::MINDMAP_DIA_ROW), f32::from(T::MINDMAP_DIA_BOX_W), f32::from(T::MINDMAP_DIA_BOX_H), f32::from(T::SP_6));
    let (dw, dh, _, _) = dia_paths(d, cw, rh, bw, bh, pad);
    let links = dia_links(d, cw, rh, bw, bh, pad);
    let lines = canvas(|_, _, _| {}, move |b, _, window, _| {
        for dashed in [false, true] {
            let these: Vec<[f32; 4]> = links.iter().filter(|l| l.1 == dashed).map(|l| l.0).collect();
            if these.is_empty() { continue; }
            let mut pb = PathBuilder::stroke(px(1.));
            if dashed { pb = pb.dash_array(&[T::SP_2 + px(1.), T::SP_2 + px(1.)]); }
            curves(&mut pb, &these, b.origin, 1.);
            if let Ok(p) = pb.build() { window.paint_path(p, T::border()); }
        }
    }).absolute().top_0().left_0().size_full();
    let mut pic = div().relative().w(px(dw)).h(px(dh)).child(lines);
    for b in &d.boxes {
        let lit = !b.3.is_empty();
        pic = pic.child(div().absolute().left(T::SP_6 + T::MINDMAP_DIA_COL * b.0 as f32).top(T::SP_6 + T::MINDMAP_DIA_ROW * b.1 as f32)
            .w(T::MINDMAP_DIA_BOX_W).h(T::MINDMAP_DIA_BOX_H).rounded(T::R_CONTROL).flex().items_center().justify_center()
            .bg(if b.3 == "new" { T::accent_dim() } else { T::bg_card() }).border_1().border_color(if lit { T::accent() } else { T::border() })
            .when(b.3 == "held", |d| d.border_dashed())
            .text_size(T::TEXT_10).font_weight(T::W_SEMIBOLD).text_color(if lit { T::accent_hover() } else { T::text_secondary() }).child(b.2));
    }
    div().ml(T::MINDMAP_HELP_KEYS + T::SP_10).mb(T::SP_10).p(T::SP_10).flex().flex_col().gap(T::SP_8).rounded(T::R_CONTROL).border_1().border_color(T::border()).bg(T::bg())
        .child(pic)
        .child(div().text_size(T::TEXT_12).text_color(T::text_secondary()).child(d.note))
        .into_any_element()
}

/// The shortcut sheet (#mm-help-modal): every way of working the map, by
/// section; a row with a picture opens to it.
pub(super) fn help_sheet(s: &M) -> Option<AnyElement> {
    let u = s.ui.as_ref()?;
    let head = div().flex().items_center().gap(T::SP_8).px(T::SP_16).pt(T::SP_12 + T::SP_2).pb(T::SP_10).border_b_1().border_color(T::border())
        .child(div().flex_1().min_w_0().text_size(T::TEXT_16).font_weight(T::W_SEMIBOLD).text_color(T::text()).child("Mindmap shortcuts"))
        .child(w::button("mmh-all", if s.h_all { "Hide all pictures" } else { "Show all pictures" }).on_click(|_, window, cx| super::h_act("all", window, cx)))
        .child(w::icon_button("mmh-close", IconName::X, "Close").on_click(|_, window, cx| super::h_act("close", window, cx)));
    let mut body = div().flex().flex_col().px(T::SP_16).pt(T::SP_4).pb(T::SP_16);
    for (i, r) in rows().into_iter().enumerate() {
        match r {
            Row::Head(h) => body = body.child(div().pt(T::SP_16).pb(T::SP_4).text_size(T::TEXT_11).font_weight(T::W_SEMIBOLD).text_color(T::text_muted()).child(h)),
            Row::Item { keys, text, dia } => {
                let open = s.h_open.get(i).copied().unwrap_or(false);
                let mut kc = div().flex_none().w(T::MINDMAP_HELP_KEYS).flex().flex_col().gap(T::SP_4);
                for line in keys {
                    let mut l = div().flex().flex_wrap().items_center().gap(T::SP_2);
                    for (k, t) in line {
                        l = l.child(match k {
                            "kbd" => w::kbd(t).into_any_element(),
                            "word" => div().text_size(T::TEXT_12).font_weight(T::W_SEMIBOLD).text_color(T::accent_hover()).child(t).into_any_element(),
                            _ => div().text_size(T::TEXT_11).text_color(T::text_muted()).child(t).into_any_element(),
                        });
                    }
                    kc = kc.child(l);
                }
                let has = dia.is_some();
                let row = div().id(("mmh-row", i)).flex().flex_col().border_b_1().border_color(T::border_subtle())
                    .child(div().flex().items_center().gap(T::SP_10).py(T::SP_8).px(T::SP_2)
                        .child(kc)
                        .child(div().id(("mmd-text", i)).flex_1().min_w_0().text_size(T::TEXT_13).text_color(T::text_secondary()).when(has, |d| d.hover(|d| d.text_color(T::text()))).child(text))
                        .when(has, |d| d.child(div().text_color(if open { T::accent_hover() } else { T::text_muted() })
                            .child(w::icon(if open { IconName::ChevronDown } else { IconName::ChevronRight }, T::ICON_MD)))))
                    .when_some(dia.filter(|_| open), |d, dg| d.child(diagram(&dg)))
                    .when(has, |d| d.cursor_pointer().on_click(move |_, _, cx| { super::h_toggle(i, cx); super::redraw(cx); }));
                body = body.child(row);
            }
        }
    }
    Some(div().track_focus(&u.h_focus).flex().flex_col().child(head).child(body).into_any_element())
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn the_sheet_reads_as_the_web() {
        let r = rows();
        let heads: Vec<&str> = r.iter().filter_map(|x| if let Row::Head(h) = x { Some(*h) } else { None }).collect();
        assert_eq!(heads, vec!["ADDING IDEAS", "EDITING", "MOVING ABOUT", "MOVING IDEAS", "LOOKING AROUND"]);
        let dias = r.iter().filter(|x| matches!(x, Row::Item { dia: Some(_), .. })).count();
        assert_eq!(dias, 9);
        // Ctrl and +: the + key survives the split.
        let zoom = r.iter().find_map(|x| if let Row::Item { keys, text, .. } = x { text.starts_with("Zoom in").then(|| keys.clone()) } else { None }).unwrap();
        let caps: Vec<String> = zoom[0].iter().filter(|k| k.0 == "kbd").map(|k| k.1.clone()).collect();
        assert_eq!(caps, vec!["Ctrl", "+", "Ctrl", "\u{2212}"]);
        let ctrl_shift = key("Ctrl+Shift+Up / Down");
        assert_eq!(ctrl_shift.iter().filter(|k| k.0 == "kbd").count(), 3);
    }

    #[test]
    fn a_tree_has_its_size_and_lines() {
        let d = Dia { boxes: vec![(0, 1, "Trip", ""), (1, 0, "A", ""), (1, 2, "B", "new")], links: vec![(0, 1, false), (0, 2, true)], note: "" };
        let (w, h, s, dsh) = dia_paths(&d, 92.0, 30.0, 74.0, 20.0, 6.0);
        assert_eq!((w, h), (6.0 * 2.0 + 92.0 + 74.0, 6.0 * 2.0 + 60.0 + 20.0));
        assert!(s.starts_with("M 80.0 46.0 C"));
        assert!(dsh.contains('L'));
        let l = dia_links(&d, 92.0, 30.0, 74.0, 20.0, 6.0);
        assert_eq!(l[0], ([80.0, 46.0, 98.0, 16.0], false));
        assert!(l[1].1);
    }
}
