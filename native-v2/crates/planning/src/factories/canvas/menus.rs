//! The canvas's menus (the one menu of `crundi_widgets`): a card's, a line's and the ground's, by a right press, the
//! menu key or Shift F10. They reach by keyboard all that the pointer does here: lead an output to a step, leave a
//! note, close a department, add, delete, tidy. An item that cannot be done says why instead of leaving.

use super::edit::{self, Edit, Pick};
use super::scene::Hit;
use super::view::CanvasView;
use super::{say, CanvasEvent};
use crundi_core::flow::live::one_line;
use crundi_core::flow::tree::{self, node_type, outputs_of};
use crundi_theme::IconName;
use crundi_widgets as w;
use gpui::*;
use serde_json::Value;
use std::collections::HashMap;
use w::MenuRow;

/// What a menu's row does.
enum Do { Lead { from: String, handle: String }, Edit(Edit), Delete(Pick), Fold(String, bool), FoldAll(bool), Show(String), Open(String), Tidy, Fit, Undo, Redo }

#[derive(Default)]
struct Rows { rows: Vec<MenuRow>, acts: Vec<Do> }
impl Rows {
    fn head(&mut self, r: MenuRow) { self.rows.push(r); }
    /// A row and what it does (its id is its place in the list).
    fn item(&mut self, label: impl Into<SharedString>, act: Do, look: impl FnOnce(MenuRow) -> MenuRow) {
        self.rows.push(look(MenuRow::item(self.acts.len().to_string(), label)));
        self.acts.push(act);
    }
}

impl CanvasView {
    /// The menu of what is under the pointer, or of what is chosen (`keyboard`).
    pub(super) fn menu(&mut self, hit: Hit, at: Point<Pixels>, keyboard: bool, window: &mut Window, cx: &mut Context<Self>) {
        let Some(f) = self.source.read(cx).factory.clone() else { return };
        let world = { let s = self.stage.read(cx); s.world(f32::from(at.x - s.at.x), f32::from(at.y - s.at.y)) };
        let mut r = Rows::default();
        match &hit {
            Hit::Node(id) | Hit::Head(id) | Hit::Toggle(id) | Hit::Port { node: id, .. } => self.step_rows(&f, id, matches!(hit, Hit::Head(_) | Hit::Toggle(_)), &mut r),
            Hit::Line(id) => self.line_rows(&f, id, &mut r),
            Hit::Ground => self.ground_rows(&f, (world.x, world.y), cx, &mut r),
        }
        self.open_rows(r, at, keyboard, window, cx);
    }

    /// What the menu of `hit` offers: each row's words, and whether it can be picked (for the tests).
    #[cfg(test)]
    pub(super) fn offers(&self, hit: &Hit, cx: &App) -> Vec<(String, bool)> {
        let f = self.source.read(cx).factory.clone().unwrap_or_default();
        let mut r = Rows::default();
        match hit { Hit::Line(id) => self.line_rows(&f, id, &mut r), Hit::Ground => self.ground_rows(&f, (0.0, 0.0), cx, &mut r), h => if let Some(p) = h.pick() { self.step_rows(&f, p.id(), matches!(h, Hit::Head(_)), &mut r) } }
        r.rows.into_iter().filter(|r| !r.id.is_empty()).map(|r| (r.label.to_string(), !r.off)).collect()
    }

    fn open_rows(&mut self, r: Rows, at: Point<Pixels>, keyboard: bool, window: &mut Window, cx: &mut Context<Self>) {
        if r.acts.is_empty() { return; }
        let (me, acts, focus) = (cx.entity().downgrade(), r.acts, self.focus_handle(cx));
        let rows = r.rows;
        window.defer(cx, move |_, cx| {
            let opts = w::MenuOpts { keyboard, ..Default::default() };
            w::open_menu(cx, w::Placement::At(at), rows, opts, move |id, window, cx| {
                window.focus(&focus, cx);
                let Some(act) = id.parse::<usize>().ok().and_then(|i| acts.get(i)) else { return };
                let _ = me.update(cx, |v, cx| v.act(act, at, keyboard, window, cx));
            });
        });
    }

    fn act(&mut self, d: &Do, at: Point<Pixels>, keyboard: bool, window: &mut Window, cx: &mut Context<Self>) {
        match d {
            Do::Lead { from, handle } => self.lead_menu(from, handle, at, keyboard, window, cx),
            Do::Edit(e) => { self.edit(e.clone(), cx); }
            Do::Delete(p) => { self.delete(p.clone(), cx); }
            Do::Fold(id, close) => self.fold(std::slice::from_ref(id), *close, cx),
            Do::FoldAll(close) => self.fold_all(*close, cx),
            Do::Show(id) => self.show_step(id, cx),
            Do::Open(id) => cx.emit(CanvasEvent::Open(id.clone())),
            Do::Tidy => self.tidy(cx),
            Do::Fit => self.fit(true, cx),
            Do::Undo => self.undo(cx),
            Do::Redo => self.redo(cx),
        }
    }

    fn step_rows(&self, f: &Value, id: &str, dept: bool, r: &mut Rows) {
        let Some(n) = tree::node(f, id) else { return };
        r.head(MenuRow::title(if dept { say::dept_name(f, id) } else { say::name_of(f, id) }));
        let edits = self.mode.edits();
        if !edits { r.item("Open their work", Do::Open(id.into()), |x| x.icon(IconName::Eye)); }
        if edits {
            for h in outputs_of(n) {
                let name = handle_label(n, &h);
                let label = if name.is_empty() { "Connect to…".to_string() } else { format!("Connect \u{201c}{name}\u{201d} to…") };
                r.item(label, Do::Lead { from: id.into(), handle: h }, |x| x.icon(IconName::Link));
            }
            if edit::is_agent(n) { r.item("Leave a note for…", Do::Lead { from: id.into(), handle: "note".into() }, |x| x.icon(IconName::StickyNote).desc("A note waits in their inbox until the flow reaches them")); }
        }
        if node_type(n) == "manager" && tree::departments(f).iter().any(|d| d.id == id) {
            let closed = self.is_closed(id);
            r.item(if closed { "Open the department" } else { "Close the department" }, Do::Fold(id.into(), !closed), |x| if edits { x.sep() } else { x });
        }
        if edits {
            let p = Pick::Node(id.into());
            let why = edit::cannot_delete(f, &p);
            // (Never off without a reason: its line says it, and a press says it again.)
            r.item("Delete", Do::Delete(p), |x| { let x = x.icon(IconName::Trash).key("Del").danger().sep(); match why { Some(t) => x.off(true).desc(t), None => x } });
        }
    }

    fn line_rows(&self, f: &Value, id: &str, r: &mut Rows) {
        let Some(e) = edit::edge(f, id) else { return };
        let (a, b, h) = (tree::source(e).to_string(), tree::target(e).to_string(), if tree::edge_kind(e) == "note" { "note".to_string() } else { tree::source_handle(e).to_string() });
        let (from, to) = (say::name_of(f, &a), say::name_of(f, &b));
        r.head(MenuRow::title(format!("{from} to {to}")));
        let (at, to_at) = if from == to { (say::whereabouts(f, &a), say::whereabouts(f, &b)) } else { Default::default() };
        r.item(format!("Go to {from}"), Do::Show(a.clone()), |x| if at.is_empty() { x } else { x.desc(at) });
        r.item(format!("Go to {to}"), Do::Show(b), |x| if to_at.is_empty() { x } else { x.desc(to_at) });
        if self.mode.edits() {
            r.item("Connect somewhere else…", Do::Lead { from: a, handle: h }, |x| x.icon(IconName::Link).sep());
            let p = Pick::Edge(id.into());
            let why = edit::cannot_delete(f, &p);
            r.item("Remove", Do::Delete(p), |x| { let x = x.icon(IconName::Trash).key("Del").danger(); match why { Some(t) => x.off(true).desc(t), None => x } });
        }
    }

    fn ground_rows(&self, f: &Value, (x, y): (f64, f64), cx: &App, r: &mut Rows) {
        if self.mode.edits() {
            let add = |kind: &str| Do::Edit(Edit::Add { kind: kind.into(), x, y });
            r.head(MenuRow::title("Add here"));
            r.item("Step", add("employee:"), |m| m);
            r.item("Decision: yes or no", add("decision:yesno"), |m| m);
            r.item("Decision: pick one", add("decision:one"), |m| m);
            r.item("Decision: pick any", add("decision:many"), |m| m.desc("Runs them in parallel; comes with its Join"));
            r.item("Join", add("join"), |m| m);
            r.item("Wait", add("wait"), |m| m);
            r.item("Ask me", add("ask"), |m| m);
            let s = self.source.read(cx);
            let (back, ahead) = (s.can_undo(), s.can_redo());
            r.item("Undo", Do::Undo, |m| m.icon(IconName::Undo2).key("Ctrl Z").off(!back).sep());
            r.item("Redo", Do::Redo, |m| m.icon(IconName::Redo2).key("Ctrl Y").off(!ahead));
            r.item("Tidy the layout", Do::Tidy, |m| m);
        }
        r.item("Fit", Do::Fit, |m| if self.mode.edits() { m } else { m.icon(IconName::Maximize) });
        if !tree::departments(f).is_empty() {
            r.item("Open every department", Do::FoldAll(false), |m| m.sep());
            r.item("Close every department", Do::FoldAll(true), |m| m);
        }
    }

    fn lead_menu(&mut self, from: &str, handle: &str, at: Point<Pixels>, keyboard: bool, window: &mut Window, cx: &mut Context<Self>) {
        let (f, onward) = { let s = self.source.read(cx); let Some(f) = s.factory.clone() else { return }; (f, s.onward) };
        let mut r = Rows::default();
        lead_rows(&f, from, handle, onward, &mut r);
        self.open_rows(r, at, keyboard, window, cx);
    }
}

fn handle_label(n: &Value, h: &str) -> String { one_line(&tree::handle_label(n, h)) }

/// Where an output may lead: every step the rules allow, as a drawn line may, but for the one it leads to now. Two of
/// one name say where each is.
fn lead_rows(f: &Value, from: &str, handle: &str, onward: bool, r: &mut Rows) {
    let allowed = edit::targets(f, from, handle, onward);
    if handle == "note" { r.head(MenuRow::title("Leave a note for")); r.head(MenuRow::desc_line("A note waits in their inbox until the flow reaches them")); }
    else {
        let name = tree::node(f, from).map(|n| handle_label(n, handle)).unwrap_or_default();
        r.head(MenuRow::title(if name.is_empty() { format!("Connect {} to", say::name_of(f, from)) } else { format!("Connect \u{201c}{name}\u{201d} to") }));
    }
    let steps: Vec<(&Value, &str, String)> = tree::nodes(f).into_iter().map(|n| (n, tree::node_id(n))).filter(|(_, id)| allowed.contains(*id) && !edit::leads(f, from, handle, id)).map(|(n, id)| (n, id, say::name_of(f, id))).collect();
    let mut had: HashMap<&str, usize> = HashMap::new();
    for s in &steps { *had.entry(&s.2).or_default() += 1; }
    for (n, id, name) in &steps {
        let icon = match node_type(n) { "manager" => Some(IconName::Crown), "employee" => Some(IconName::User), "wait" => Some(IconName::Clock), "ask" => Some(IconName::MessageCircleQuestionMark), _ => None };
        let at = (had[name.as_str()] > 1).then(|| say::whereabouts(f, id));
        r.item(name.clone(), Do::Edit(Edit::Connect { source: from.into(), handle: handle.into(), target: id.to_string() }), |x| { let x = match icon { Some(i) => x.icon(i), None => x }; match at { Some(t) => x.desc(t), None => x } });
    }
    if r.acts.is_empty() {
        let none = match (handle, allowed.is_empty()) { ("note", true) => "No one else in the flow yet", ("note", false) => "Everyone else has a note already", (_, true) => "No step it may lead to", _ => "No other step it may lead to" };
        r.item(none, Do::Fit, |x| x.off(true));
    }
}

/// Each of its rows: the name, and the second line ("" none).
#[cfg(test)]
pub(super) fn lead_offers(f: &Value, from: &str, handle: &str) -> Vec<(String, String)> {
    let mut r = Rows::default();
    lead_rows(f, from, handle, true, &mut r);
    r.rows.into_iter().filter(|r| !r.id.is_empty()).map(|r| (r.label.to_string(), r.desc.to_string())).collect()
}
