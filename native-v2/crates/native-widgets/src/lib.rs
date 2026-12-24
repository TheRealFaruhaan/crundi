//! Native widgets, drawn by the client (docs/build/redesign-8-3.md 3.4 and
//! 9; docs/design-system.md, "Native widgets: the components"): a widget
//! whose view is data, components the client draws itself from the design
//! system, as the web's app/vendor/crundi-native-widgets.js and Android do.
//!
//! - `Host` (`host.rs`): what a widget gives and takes, made by Operations,
//!   one per widget. This crate makes no request itself.
//! - `Native` (`runtime.rs`): one copy of the widget. It reads the view once,
//!   keeps every component's worked-out model, and on a change works out
//!   only what is bound to it.
//! - `layout.rs` turns the ported layout module into elements: every
//!   component is told its width by its parent.
//! - `leaf.rs`: a component that is not a layout is a view of its own,
//!   cached at its measured size, so a changed value draws that one again.
//! - `rows.rs`: of long rows only those that show are built.
//! - The components: `content.rs`, `list.rs`, `table.rs`, `calendar.rs`,
//!   `inputs.rs` (each field's draft, check and saving), `chart/`,
//!   `graph.rs` and `svg.rs` (marks of `draw.rs`).
//! - `player.rs`: the `audio` row; the host plays (`Host::play`).
//! - `when.rs`: the sound or the sentence when the data turns so.
//! - `capture/`: the fields that give a file, up to the host's `upload`.
//! - `download.rs`: files made here (a table, a value, a chart) or the host's.
//! - `chip.rs`: the widget's own face in the top bar.
//!
//! The rules (paths, formats, layout, chart scales, graph places) are
//! `crundi_core::nw_*`, held by scripts/fixtures/native-widgets.

mod actions;
mod button;
mod calendar;
mod capture;
mod chart;
mod chip;
mod content;
mod download;
mod draw;
mod eval;
mod graph;
pub mod host;
mod inputs;
mod keys;
mod layout;
mod leaf;
mod list;
mod look;
mod model;
mod player;
mod rows;
mod runtime;
pub mod samples;
mod sizes;
mod svg;
mod table;
mod when;

pub use chip::{chip_face, ChipFace};
pub use host::{Action, Cam, Camera, CameraAsk, Doc, Do, Done, Export, FileRef, Host, Pick, Place, Play, Played, Player, Track, Upload, UploadId};
pub use runtime::Native;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod repairs;
#[cfg(test)]
mod sounds;
#[cfg(test)]
mod files;
