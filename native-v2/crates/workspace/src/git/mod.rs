//! Git (docs/build/redesign-8-4a.md section 11): its tab and its panel.
//!
//!   store.rs     what is known of a project's git; poll.rs: when it is asked
//!   acts.rs      what can be done, and why not; asks.rs: doing it, and its questions
//!   menus.rs     the menus of a file, a commit, a branch, a tag, and "…"
//!   graph.rs, commit_view.rs, branches.rs, stashes.rs  the graph and what opens from it
//!   diff/        a file's diff
//!   old.rs       the tab and the panel of today

mod old;
mod poll;
pub mod diff;
pub mod acts;
pub mod asks;
pub mod branches;
pub mod changes;
pub mod commit;
pub mod commit_view;
pub mod keep;
pub mod graph;
pub mod menus;
pub mod sizes;
pub mod stashes;
pub mod store;

pub use old::*;

use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::button::Button;
use std::{cell::Cell, rc::Rc};

/// Where a button stands, for the menu that opens under it.
pub type Spot = Rc<Cell<Bounds<Pixels>>>;
pub fn spot(at: &Spot, b: impl IntoElement) -> Div {
    let at = at.clone();
    div().relative().flex_none().child(b).child(canvas(move |b, _, _| at.set(b), |_, _, _, _| {}).absolute().inset_0())
}

/// A small button with one of Crundi's own icons (`.ds-btn--sm`): its words, cut short where they are too long, a
/// figure after them, and a chevron where a menu opens.
#[derive(Default)]
pub struct Face { pub icon: Option<Ico>, pub words: SharedString, pub mono: bool, pub n: usize, pub chevron: bool, pub max: Option<Pixels> }
pub fn button(id: impl Into<ElementId>, f: Face, kind: w::Kind) -> Button {
    w::look(Button::new(id), kind).h(T::BTN_H_SM).px(T::BTN_PAD_X_SM).gap(T::BTN_GAP).rounded(T::BTN_RADIUS).flex_none().when_some(f.max, |b, m| b.max_w(m)).child(w::find::mark(f.words.clone()))
        .when_some(f.icon, |b, i| b.child(w::ico(i, T::BTN_ICON)))
        .when(!f.words.is_empty(), |b| b.child(div().min_w_0().truncate().text_size(T::BTN_TEXT_SM).font_weight(T::W_500).when(f.mono, |d| d.font_family(T::MONO_DS)).child(f.words)))
        .when(f.n > 0, |b| b.child(div().flex_none().text_size(T::TX_META).font_family(T::MONO_DS).text_color(T::t3()).child(f.n.to_string())))
        .when(f.chevron, |b| b.child(div().flex_none().text_color(T::t3()).child(w::ico(Ico::ChevronDown, T::IC_CHEV))))
}
