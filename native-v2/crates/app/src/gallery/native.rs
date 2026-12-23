//! Native widgets (docs/build/redesign-8-3.md 9.12): the samples every
//! client draws (scripts/fixtures/native-widgets), each at 360, 560 and 960
//! wide, to lay beside the web's /dev/style#native-widgets. Their host is
//! kept in memory: nothing is saved and no server is asked.
//!
//!   ui gallery native            the first group
//!   ui gallery native:lists      a group (GROUPS' keys)
//!   ui gallery native:table      one sample
//!   ui gallery native:table/560  the same at one width

use crundi_native_widgets::{chip_face, ChipFace, samples::{self, Memory}, Native, Place};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use std::rc::Rc;

/// The page's groups, in its order.
const GROUPS: &[(&str, &str, &[&str])] = &[
    ("layout", "Layout", &["stack", "row", "grid", "split", "section", "tabs", "accordion", "card", "divider"]),
    ("content", "Content", &["text", "heading", "icon", "badge", "alert", "empty", "metric", "kv", "progress", "countdown", "log", "code", "image"]),
    ("lists", "Lists", &["list", "table", "checklist", "timeline", "calendar", "heatmap"]),
    ("inputs", "Inputs", &["input", "choice", "date", "slider", "switch", "stepper", "rating", "color", "button", "download", "form"]),
    ("charts", "Charts", &["chart", "graph", "svg"]),
    ("examples", "Whole widgets", &["dashboard-sidebar", "one-line-status", "release-builds", "task-progress"]),
];
const WIDTHS: [u32; 3] = [360, 560, 960];

pub struct Samples { at: String, wide: Option<u32>, shown: Vec<Shown> }
/// A sample: its copies at their widths, and its chip's face when it has one.
struct Shown { name: String, copies: Vec<(u32, Entity<Native>, Rc<Memory>)>, chip: Option<Entity<ChipFace>> }

impl Samples {
    pub fn new() -> Self { Samples { at: String::new(), wide: None, shown: vec![] } }

    /// Opened by hand: the first group.
    pub fn first(&mut self, cx: &mut Context<Self>) { if self.at.is_empty() { self.show("", cx); } }

    /// A group or a sample, at one width or all three.
    pub fn show(&mut self, what: &str, cx: &mut Context<Self>) {
        let (at, wide) = what.split_once('/').map_or((what, None), |(a, w)| (a, w.parse().ok()));
        let at = if at.is_empty() { GROUPS[0].0 } else { at };
        if self.at == at && self.wide == wide { return; }
        (self.at, self.wide) = (at.to_string(), wide);
        let names: Vec<&str> = GROUPS.iter().find(|g| g.0 == at).map_or_else(|| vec![at], |g| g.2.to_vec());
        self.shown = names.into_iter().filter_map(|n| {
            let example = samples::EXAMPLES.contains(&n);
            let file = samples::read(&format!("{}/{n}", if example { "examples" } else { "components" }))?;
            // An example stands where its manifest says; the rest on the page.
            let place = match file["manifest"]["slot"].as_str().filter(|_| example) { Some("inline") => Place::Inline, Some("cell") => Place::Cell, Some("dock") => Place::Dock, Some("chip") => Place::Pop, _ => Place::Cell };
            let copies = WIDTHS.into_iter().filter(|w| wide.is_none_or(|x| x == *w)).map(|w| { let host = Memory::sample(n, &file); (w, host.mount(place, cx), host) }).collect();
            let chip = file["manifest"]["chip"]["view"].is_array().then(|| chip_face(Memory::sample(n, &file), cx));
            Some(Shown { name: n.to_string(), copies, chip })
        }).collect();
        cx.notify();
    }
}

impl Render for Samples {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let pick = div().flex().flex_wrap().gap(T::S_1).children(GROUPS.iter().map(|(key, title, _)| {
            w::toggle(*key, *title, self.at == *key).on_click(cx.listener(move |me, _: &ClickEvent, _, cx| me.show(key, cx)))
        }));
        div().w_full().flex().flex_col().gap(T::S_5).child(pick).children(self.shown.iter().map(|Shown { name, copies, chip }| {
            div().id(SharedString::from(name.clone())).w_full().flex().flex_col().gap(T::S_2)
                .child(div().text_size(T::TX_META).font_family(T::MONO_DS).text_color(T::t3()).child(name.clone()))
                .child(div().w_full().flex().flex_wrap().items_start().gap(T::S_5).children(copies.iter().map(|(wide, n, _)| {
                    div().flex_none().w(px(*wide as f32)).bg(T::bg1()).child(n.clone())
                })))
                // In the button the bar has for it.
                .children(chip.clone().map(|c| div().flex().child(div().flex_none().h(T::H_SM).px(T::S_2).flex().items_center().rounded(T::R_CTL).bg(T::bg2()).child(c))))
        }))
    }
}
