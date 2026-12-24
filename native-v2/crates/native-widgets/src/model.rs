//! What a component shows, worked out once per change from its fields and the
//! widget's data, off the frame. Two models that are equal draw the same, so
//! the same value again redraws nothing.

use crate::eval::{Eval, Row};
use crate::{button, calendar, chart, content, download, graph, inputs, list, player, svg, table};
use crundi_core::nw_view::{Kind, NodeId, View};
use gpui::SharedString;
use std::rc::Rc;

/// What a component stands in, which its look depends on.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Env {
    /// A grid's child (a metric is smaller in a narrow one).
    pub in_grid: bool,
    /// In the head of a section or a card: its buttons are small ghosts.
    pub quiet: bool,
    /// Inside a card: a card in it has no fill.
    pub card: bool,
    /// `density: compact`, the view's or the nearest card's.
    pub compact: bool,
    /// In a dense list's row: a row in it is low too.
    pub low: bool,
    /// The form it is in.
    pub form: Option<NodeId>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Model {
    Text(content::Text),
    Heading(content::Heading),
    Icon(content::Mark),
    Badge(content::Badge),
    Alert(content::Alert),
    Empty(content::Empty),
    Metric(content::Metric),
    Kv(content::Kv),
    Progress(content::Progress),
    Countdown(content::Countdown),
    Log(content::Log),
    Code(content::Code),
    Image(content::Picture),
    List(list::List),
    Checklist(list::Checklist),
    Timeline(list::Timeline),
    Table(Rc<table::Table>),
    Calendar(calendar::Calendar),
    Heatmap(chart::heatmap::Heat),
    Spark(chart::spark::Spark),
    Chart(Rc<chart::plot::Chart>),
    Graph(graph::Graph),
    Svg(svg::Svg),
    Button(button::Btn),
    Download(download::Dl),
    Audio(player::Audio),
    Field(Rc<inputs::FieldM>),
    Divider,
    /// A stack or a row inside a cell, its pieces drawn where they stand.
    Pile { across: bool, gap: u32 },
    /// Drawn by a view of its own (a component with a state inside a cell).
    Sub,
    /// Nothing (see `landed`).
    Nothing,
}

/// A component inside a table's cell, drawn by the table itself.
#[derive(Clone, Debug, PartialEq)]
pub struct Piece {
    pub node: NodeId,
    pub key: SharedString,
    pub show: bool,
    pub model: Model,
    pub kids: Vec<Piece>,
}

impl Piece {
    /// It and all in it.
    pub fn walk(&self, f: &mut impl FnMut(&Piece)) { f(self); for k in &self.kids { k.walk(f); } }
}

/// Whether this client draws it. One it does not know, and the ones still to
/// come (the camera, the microphone), are left out, named once in the log.
pub fn landed(k: Kind) -> bool { !matches!(k, Kind::Unknown | Kind::Draw | Kind::Camera | Kind::Mic) }

/// Whether a component is drawn at all now (`show`, `hide`). A log's own
/// `show` is how many lines it shows, not a condition.
pub fn shown(view: &View, id: NodeId, ev: &Eval) -> bool {
    let p = &view.nodes[id].props;
    let when = p.get("show").filter(|_| view.nodes[id].kind != Kind::Log);
    landed(view.nodes[id].kind) && when.is_none_or(|c| ev.cond(c)) && !p.get("hide").is_some_and(|c| ev.cond(c))
}

/// A component's key: its place in the view and the row it is drawn for.
pub fn key_of(id: NodeId, path: &str) -> SharedString { if path.is_empty() { id.to_string().into() } else { format!("{id}@{path}").into() } }

/// The kinds that are layout: drawn by the copy itself, never a view of their own.
pub fn is_box(k: Kind) -> bool {
    matches!(k, Kind::Stack | Kind::Row | Kind::Grid | Kind::Split | Kind::Section | Kind::Tabs | Kind::Accordion | Kind::Card | Kind::Form)
}

/// A component's model.
pub fn read(view: &View, id: NodeId, ev: &Eval, env: Env, path: &str) -> Model {
    let node = &view.nodes[id];
    let p = &node.props;
    match node.kind {
        Kind::Text => Model::Text(content::Text::read(p, ev)),
        Kind::Heading => Model::Heading(content::Heading::read(p, ev)),
        Kind::Icon => Model::Icon(content::Mark::read(p, ev)),
        Kind::Badge => Model::Badge(content::Badge::read(p, ev)),
        Kind::Alert => Model::Alert(content::Alert::read(p, ev)),
        Kind::Empty => Model::Empty(content::Empty::read(p, ev)),
        Kind::Metric => Model::Metric(content::Metric::read(p, ev, env)),
        Kind::Kv => Model::Kv(content::Kv::read(p, ev)),
        Kind::Progress => Model::Progress(content::Progress::read(p, ev)),
        Kind::Countdown => Model::Countdown(content::Countdown::read(p, ev)),
        Kind::Log => Model::Log(content::Log::read(p, ev)),
        Kind::Code => Model::Code(content::Code::read(p, ev)),
        Kind::Image => Model::Image(content::Picture::read(p, ev)),
        Kind::List => Model::List(list::List::read(p, ev)),
        Kind::Checklist => Model::Checklist(list::Checklist::read(p, ev)),
        Kind::Timeline => Model::Timeline(list::Timeline::read(p, ev)),
        Kind::Table => Model::Table(Rc::new(table::Table::read(view, id, ev, env, path))),
        Kind::Calendar => Model::Calendar(calendar::Calendar::read(p, ev)),
        Kind::Heatmap => Model::Heatmap(chart::heatmap::Heat::read(p, ev)),
        Kind::Chart if p.get("kind").is_some_and(|k| k == "spark") => Model::Spark(chart::spark::Spark::read(p, ev)),
        Kind::Chart => Model::Chart(Rc::new(chart::plot::Chart::read(p, ev))),
        Kind::Graph => Model::Graph(graph::Graph::read(p, ev)),
        Kind::Svg => Model::Svg(svg::Svg::read(p, ev)),
        Kind::Button => Model::Button(button::Btn::read(p, ev, env)),
        Kind::Download => Model::Download(download::Dl::read(p, ev, env)),
        Kind::Audio => Model::Audio(player::Audio::read(p, ev)),
        Kind::Divider => Model::Divider,
        k if inputs::is_field(k) => Model::Field(Rc::new(inputs::FieldM::read(view, k, p, ev, env))),
        _ => Model::Nothing,
    }
}

/// A cell's component, with what is inside it. One that keeps a state of its
/// own (a choice, a list…) becomes a view: `subs` names it. `on`: what it is
/// in shows.
#[allow(clippy::too_many_arguments)]
pub fn piece(view: &View, id: NodeId, row: &Row, ev: &Eval, env: Env, path: &str, on: bool, subs: &mut Vec<(NodeId, Row, bool)>) -> Piece {
    let node = &view.nodes[id];
    let show = shown(view, id, ev);
    let on = on && show;
    let mut kids = vec![];
    let model = match node.kind {
        Kind::Stack | Kind::Row => {
            let across = node.kind == Kind::Row;
            for k in node.slots.iter().flat_map(|s| s.kids.iter()) { kids.push(piece(view, *k, row, ev, env, path, on, subs)); }
            let d = if across { 8 } else { 12 };
            Model::Pile { across, gap: crundi_core::nw_layout::gap(node.props.get("gap"), crundi_core::nw_layout::WidthClass::Narrow, d) }
        }
        Kind::Text | Kind::Heading | Kind::Icon | Kind::Badge | Kind::Alert | Kind::Empty | Kind::Metric | Kind::Progress | Kind::Button | Kind::Divider | Kind::Kv => read(view, id, ev, env, path),
        Kind::Chart if node.props.get("kind").is_some_and(|k| k == "spark") => read(view, id, ev, env, path),
        // A layout in a cell is its parts one under the other.
        k if is_box(k) => {
            for k in node.slots.iter().flat_map(|s| s.kids.iter()) { kids.push(piece(view, *k, row, ev, env, path, on, subs)); }
            Model::Pile { across: false, gap: 8 }
        }
        _ => { subs.push((id, row.clone(), on)); Model::Sub }
    };
    Piece { node: id, key: key_of(id, path), show, model, kids }
}
