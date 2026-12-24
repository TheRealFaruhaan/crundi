//! A stand-in for cloud job AL's host of the native widgets
//! (`redesign-8-cloud.md`, job AL, 4): the one door the frames call to draw
//! a native widget at a place. Until his file takes this one's place at
//! joining, a native body says nothing, as a frame that is still loading.

use gpui::*;

pub use crundi_native_widgets::host::Place;

/// A native widget's body at a place (its first loading, "could not be
/// loaded" and `set_seen` are the host's).
pub fn body(project: &str, id: &str, place: Place, window: &mut Window, cx: &mut App) -> AnyElement {
    let _ = (project, id, place, window, cx);
    div().into_any_element()
}
