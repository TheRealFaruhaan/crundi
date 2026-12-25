//! The graph (docs/design-system.md, "Native widgets: the components"):
//! boxes and arrows at the ported layout's places (`core::nw_graph`). Its
//! lines are one drawing; a box is an element, a button when it does
//! something. Wider than its room, it scrolls sideways.

use crate::draw::{self, polygon, Mark, Op, Pen, Words};
use crate::eval::{s, Eval, Row};
use crate::leaf::Hand;
use crate::look::{self, body, small};
use crundi_core::nw_bind::{self, Tone};
use crundi_core::nw_graph::{self, GraphEdge, GraphLayout, GraphNode};
use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::Value;
use std::rc::Rc;

/// The most of each that is drawn.
const NODES: usize = 60;
const EDGES: usize = 120;
/// Room round it, so an edge at the rim is whole.
const PAD: f32 = 2.;

#[derive(Clone, Debug, PartialEq)]
struct Node { row: Row, title: SharedString, sub: SharedString, tone: Option<Tone>, act: bool }
#[derive(Clone, Debug, PartialEq)]
pub struct Graph { nodes: Rc<Vec<Node>>, at: Rc<GraphLayout> }

impl Graph {
    pub fn read(p: &Value, ev: &Eval) -> Graph {
        let nodes: Vec<Row> = ev.rows(p.get("nodes"), Some("id"), false).into_iter().filter(|r| r.v.is_object()).take(NODES).collect();
        let edges = ev.rows(p.get("edges"), None, false);
        let id = |v: Option<&Value>| v.map_or(String::new(), |v| crundi_core::nw_format::to_text(v, ""));
        let act = p.get("action").is_some();
        let nodes: Vec<Node> = nodes.into_iter().map(|row| {
            let on = ev.on(&row);
            let tone = row.v.get("tone").map(|t| on.tone_word(Some(t), "default")).filter(|t| t != "default").map(|t| nw_bind::tone(&t));
            Node { title: on.text(row.v.get("title")), sub: on.text(row.v.get("sub")), tone, act: act || row.v.get("action").is_some(), row: row.clone() }
        }).collect();
        let given: Vec<GraphNode> = nodes.iter().map(|n| GraphNode { id: id(n.row.v.get("id")), title: n.title.to_string(), sub: n.sub.to_string(), tone: None }).collect();
        let edges: Vec<GraphEdge> = edges.iter().filter(|e| e.v.is_object()).take(EDGES).map(|e| GraphEdge { from: id(e.v.get("from")), to: id(e.v.get("to")), label: e.v.get("label").map(|l| ev.text(Some(l)).to_string()) }).collect();
        Graph { nodes: Rc::new(nodes), at: Rc::new(nw_graph::layout_graph(&given, &edges, if s(p, "direction") == Some("tb") { "tb" } else { "lr" })) }
    }

    pub fn draw(&self, hand: &Hand, window: &mut Window) -> Div {
        if self.at.nodes.is_empty() { return look::none("Nothing to show"); }
        let ground = look::ground(hand.place);
        let mut marks = vec![];
        for e in &self.at.edges {
            let pts: Vec<(f32, f32)> = e.points.iter().map(|p| (p.0 as f32 + PAD, p.1 as f32 + PAD)).collect();
            marks.push(Mark::Path { ops: polygon(&pts, false), fill: None, holes: false, pen: Some(Pen::new(T::line_2(), 1.5)) });
            marks.extend(head(&pts));
            if let Some(l) = e.label.as_ref().filter(|l| !l.is_empty()) {
                let mut w = Words { x: 0., y: 0., text: l.clone().into(), size: 11., mono: false, weight: 400., color: T::t3(), end: 0.5 };
                let wide = draw::width_of(&w, window).ceil() + 4.;
                let at = nw_graph::label_at(&e.points, wide as f64);
                (w.x, w.y) = (at.0 as f32 + PAD, at.1 as f32 + PAD + 4.);
                marks.push(Mark::quad(w.x - wide / 2., w.y - 12., wide, 16., 4., ground));
                marks.push(Mark::Words(w));
            }
        }
        let (w, h) = (self.at.width as f32 + 2. * PAD, self.at.height as f32 + 2. * PAD);
        let fill = if ground == T::bg2() { T::bg3() } else { T::bg2() };
        // A node is known by its place in the list, a doubled id too.
        let boxes = self.at.nodes.iter().filter_map(|at| {
            let (i, n) = self.nodes.iter().enumerate().find(|(_, n)| n.row.v.get("id").map_or(String::new(), |v| crundi_core::nw_format::to_text(v, "")) == at.id)?;
            let dot = n.tone.map(|t| div().flex_none().size(T::DOT_DS).rounded_full().bg(look::tone_dot(t)));
            let two = !n.sub.is_empty();
            Some(div().id(("node", i)).absolute().left(px(at.x as f32 + PAD)).top(px(at.y as f32 + PAD)).w(px(at.w as f32)).h(px(at.h as f32)).rounded(T::R_CTL).border_1().border_color(T::line_2()).bg(fill)
                .px(px(11.)).flex().items_center().gap(T::S_2)
                .when(n.act, |d| look::press(d).hover(|s| s.bg(T::bg3())).on_click(hand.press(Some(n.row.clone()))))
                .children(dot.map(|d| if two { d.mb(px(18.)) } else { d }))
                .child(div().min_w_0().flex().flex_col().child(body(n.title.clone(), T::t1()).font_weight(T::W_500).whitespace_nowrap()).when(two, |d| d.child(small(n.sub.clone(), T::t2()).whitespace_nowrap()))))
        });
        // Each says which of them it was.
        let failed = hand.failed_rows(self.rows()).into_iter().map(|(i, words)| {
            let of = &self.nodes[i].title;
            look::alert(Tone::Bad, if of.is_empty() { words } else { format!("{of}: {words}").into() }, None).mt(T::S_2)
        });
        div().w_full().child(div().id("graph").w_full().overflow_x_scroll().restrict_scroll_to_axis().child(div().relative().w(px(w)).h(px(h)).child(draw::drawing(Rc::new(marks), w, h)).children(boxes))).children(failed)
    }
    pub fn rows(&self) -> impl Iterator<Item = &Row> { self.nodes.iter().map(|n| &n.row) }
}

/// The arrow at the end of a line, 9 long and 9 wide.
fn head(p: &[(f32, f32)]) -> Option<Mark> {
    let (a, b) = (p.get(p.len().checked_sub(2)?)?, p.last()?);
    let d = (b.0 - a.0).hypot(b.1 - a.1);
    if d == 0. { return None; }
    let (ux, uy) = ((b.0 - a.0) / d, (b.1 - a.1) / d);
    // The web's marker: 8 by 8 drawn at 6 strokes of 1.5, its point 7 of 8 along.
    let k = 9. / 8.;
    let at = |x: f32, y: f32| (b.0 + (x - 7.) * k * ux - (y - 4.) * k * uy, b.1 + (x - 7.) * k * uy + (y - 4.) * k * ux);
    let t = [at(0., 0.), at(8., 4.), at(0., 8.)];
    Some(Mark::shape(vec![Op::M(t[0].0, t[0].1), Op::L(t[1].0, t[1].1), Op::L(t[2].0, t[2].1), Op::Z], T::t3()))
}
