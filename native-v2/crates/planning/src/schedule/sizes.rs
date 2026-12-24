//! Sizes of this tab that are not tokens, read from the web's CSS (the rule
//! each is from is named).

use gpui::{px, Pixels};

/// The project filter in the bar (schedule.css `.sch-filter`: `flex: 0 1 220px`).
pub const FILTER_W: Pixels = px(220.);
/// A row's project (schedule.css `.sch-tag`: `max-width: 120px`).
pub const TAG_MAX_W: Pixels = px(120.);
/// A condition's name (schedule.css `.sch-cond__t`: `flex: 0 0 112px`).
pub const COND_NAME_W: Pixels = px(112.);
/// Its fields wrap under the name from here (`.sch-cond__c`: `flex: 1 1 240px`).
pub const COND_BOX_W: Pixels = px(240.);
/// A select in it (`.sch-cond__c > .ds-field--select`: `min-width: 120px`),
/// the card's (`.sch-wide`: `flex: 1 1 160px`), the number's (`.sch-num`).
pub const COND_SELECT_W: Pixels = px(120.);
pub const COND_CARD_W: Pixels = px(160.);
pub const COND_NUM_W: Pixels = px(96.);
/// The prompt's lines (`rows="4"`), and how many it grows to where the web's
/// is dragged larger.
pub const PROMPT_ROWS: (usize, usize) = (4, 10);
/// How far past its end the list is drawn ahead.
pub const OVERDRAW: Pixels = px(200.);
