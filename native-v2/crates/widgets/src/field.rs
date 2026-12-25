//! DS › Text field's two kinds that carry a part of their own (`.ds-field`
//! with its icon or its eye), on the one text box (`w::input`):
//!
//! - `search_field`: a 14 search icon in `t3` first, the words, and a 24 ×
//!   to empty it while it has words (the side panels' and lists' search);
//! - `secret_field`: hidden words (a token, a password) with the eye to
//!   show them; the state is made masked (`secret_state`).

use crate::{input, Input, InputState};
use crundi_theme::{IconName, T};
use gpui::*;

/// A search box over `state` (`InputState::new(..).placeholder("Search")`).
pub fn search_field(state: &Entity<InputState>) -> crate::InFocus<Input> {
    input(state).prefix(div().flex().flex_none().text_color(T::t3()).child(crate::icon(IconName::Search, T::IC))).cleanable(true)
}

/// A hidden box's state (the words drawn as dots until the eye shows them).
pub fn secret_state(state: InputState) -> InputState { state.masked(true) }

/// A hidden box over a `secret_state`, its eye at the end.
pub fn secret_field(state: &Entity<InputState>) -> crate::InFocus<Input> { input(state).mask_toggle() }
