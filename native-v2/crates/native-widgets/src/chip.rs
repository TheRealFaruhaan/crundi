//! The chip's face (docs/build/redesign-8-3.md 9.10): a widget's own words in
//! the top bar, one line of 24, at most 200 wide. It has no inputs and takes
//! no press: the button it stands in is the bar's. It is a view of its own,
//! so a value draws the chip again and not the bar.

use crate::host::{Doc, Host};
use crate::eval::{Eval, World};
use crate::model::{self, Env, Model};
use crate::runtime::{now_ms, source, world_of};
use crate::sizes::GAP_6;
use crundi_core::driver::rendered;
use crundi_core::nw_view::View;
use crundi_theme::T;
use gpui::*;
use serde_json::{json, Value};
use std::cell::Cell;
use std::rc::Rc;
use std::time::Duration;

/// `.wv-chip`.
const HIGH: Pixels = px(24.);
const MOST: Pixels = px(200.);

pub struct ChipFace {
    host: Rc<dyn Host>,
    doc: Rc<Doc>,
    view: View,
    world: World,
    parts: Vec<Model>,
    timer: Option<Task<()>>,
    seen: bool,
}

/// A widget's face in the top bar. One without (`doc.chip_view` is empty)
/// draws nothing: the bar shows its label and value.
pub fn chip_face(host: Rc<dyn Host>, cx: &mut App) -> Entity<ChipFace> {
    let doc = host.doc();
    let sources: serde_json::Map<String, Value> = doc.sources.iter().map(|n| (n.clone(), Value::Null)).collect();
    let view = View::parse(&json!({ "sources": sources, "view": doc.chip_view }));
    let world = world_of(&*host, &doc);
    cx.new(|cx| {
        let mut c = ChipFace { host, doc, view, world, parts: vec![], timer: None, seen: true };
        c.work_out(cx);
        c
    })
}

impl ChipFace {
    /// A source has another value (or fails, or works again).
    pub fn data_changed(&mut self, name: &str, cx: &mut Context<Self>) {
        let v = source(&*self.host, name);
        if self.world.data.get(name) == Some(&v) { return; }
        self.world.data[name] = v;
        self.work_out(cx);
    }
    /// A key was saved.
    pub fn store_changed(&mut self, key: &str, cx: &mut Context<Self>) {
        let v = self.host.data("store").and_then(|s| s.get(key).cloned());
        let store = self.world.store.as_object_mut().expect("an object");
        match v { Some(v) => { store.insert(key.into(), v); } None => { store.remove(key); } }
        self.work_out(cx);
    }
    /// Folded into "Widgets n", nothing of it ticks.
    pub fn set_seen(&mut self, on: bool, cx: &mut Context<Self>) {
        if self.seen == on { return; }
        self.seen = on;
        if on { self.work_out(cx); } else { self.timer = None; }
    }

    /// A chip has a few parts: all are read, and it is drawn again only when
    /// one came out different.
    fn work_out(&mut self, cx: &mut Context<Self>) {
        if !self.world.fixed { self.world.now = now_ms(); }
        let next = Cell::new(None);
        let ev = Eval::new(&self.world, None, &next);
        let parts: Vec<Model> = self.view.view.iter().filter(|id| model::shown(&self.view, **id, &ev)).map(|id| model::read(&self.view, *id, &ev, Env::default(), "")).collect();
        if parts != self.parts { self.parts = parts; cx.notify(); }
        self.timer = next.get().filter(|_| self.seen && !self.world.fixed).map(|at| {
            let wait = Duration::from_millis((at - now_ms()).max(20) as u64);
            cx.spawn(async move |me, cx| {
                cx.background_executor().timer(wait).await;
                me.update(cx, |me, cx| me.work_out(cx)).ok();
            })
        });
    }
}

impl Render for ChipFace {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        rendered("nw:chip");
        div().h(HIGH).max_w(MOST).min_w_0().overflow_hidden().flex().items_center().gap(GAP_6).font_family(T::SANS).children(self.parts.iter().filter_map(|m| {
            Some(match m {
                Model::Text(t) => t.chip().into_any_element(),
                Model::Icon(i) => i.chip(),
                Model::Badge(b) => b.chip().into_any_element(),
                Model::Progress(p) => p.chip().into_any_element(),
                Model::Spark(s) => s.chip().into_any_element(),
                // The schema allows nothing else here.
                _ => return None,
            })
        }))
    }
}
