//! This PC as a node of a homepool network, as the "This PC" card asks for it
//! (docs/build/redesign-8-4b.md 3.3 and 15.3). The node itself is the desktop
//! area's (`desktop/src/homepool.rs`), which knows this crate and not the
//! other way round: it gives a `NodeHost` at start. A build without it has
//! none, and no card. The card (homepool/this_pc.rs) comes with the Homepool
//! job: nobody calls any of this yet.

use gpui::{App, Global};
use serde_json::Value;
use std::rc::Rc;

/// What the card asks of the node on this PC. An `Err` is the reason, as the
/// card says it.
pub trait NodeHost {
    /// Whether this PC is shared, with which server, its state and its figures
    /// (the web's `homepool.status()`: `configured`, `enabled`, `server`,
    /// `state`, `connectedAt`, `streams`, `bytesUp`…).
    fn status(&self) -> Value;
    /// Share this PC with `server` by the node's `key`, and start.
    fn share(&self, server: &str, key: &str) -> Result<(), String>;
    /// The switch: on.
    fn start(&self) -> Result<(), String>;
    /// The switch: off. What was set up stays.
    fn stop(&self) -> Result<(), String>;
    /// Stop sharing: the server and the key are forgotten.
    fn forget(&self) -> Result<(), String>;
    /// "Move to…": into another of the server's networks, by its id.
    fn move_to(&self, network: &str) -> Result<(), String>;
    /// Its last lines, the oldest first.
    fn log(&self) -> Vec<String>;
}

struct Host(Rc<dyn NodeHost>);
impl Global for Host {}

/// The desktop area gives its node (at start).
pub fn set_node_host(cx: &mut App, host: Rc<dyn NodeHost>) { cx.set_global(Host(host)); }

/// The node of this PC; None: this build has none.
pub fn node_host(cx: &App) -> Option<Rc<dyn NodeHost>> { cx.try_global::<Host>().map(|h| h.0.clone()) }
