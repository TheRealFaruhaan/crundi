//! The run screen's own sizes: the web's numbers that no token has
//! (tools/factory-flow/src/styles.css, src/design-system/factory.css `.fac-run`).

use gpui::{px, Pixels};

/// The bar folds under these widths of it (its container steps): Open all's and Close all's words with "of …", the
/// handoffs, the figures, and the crumbs (a back arrow in their place).
pub const FOLD_ALL: Pixels = px(1240.);
pub const FOLD_HAND: Pixels = px(1040.);
pub const FOLD_META: Pixels = px(860.);
pub const COMPACT: Pixels = px(560.);
/// The hairline between two figures.
pub const SEP_H: Pixels = px(20.);
/// Between a dot and its word.
pub const DOT_GAP: Pixels = px(6.);
/// .ff-worker.
pub const WORKER_W: Pixels = px(300.);
/// .ff-stepcard.
pub const STEP_W: Pixels = px(380.);
/// .ff-replay-label.
pub const REPLAY_W: Pixels = px(92.);
/// The Director's chat at the right: as it opens, the least, and the most of the screen's width.
pub const CHAT_W: Pixels = px(420.);
pub const CHAT_MIN: Pixels = px(320.);
pub const CHAT_MOST: f32 = 0.6;
/// A line of what a step's card says.
pub const LINE_H: f32 = 1.5;
/// The pill of a skill.
pub const SKILL_TX: Pixels = px(11.);
