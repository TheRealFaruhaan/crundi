//! The client's non-UI core, with no GPUI (AREAS.md): the server's API and
//! sign-in flows, the live link, the saved login, and the rules every screen
//! uses. Ported from the Slint client (native-client/src) as it was: only
//! its ties to Slint were cut (the live link hands events to a callback; the
//! native host plugs in through `host`).

pub mod agents;
pub mod api;
pub mod attach;
pub mod capture;
pub mod chat;
pub mod drafts;
pub mod driver;
pub mod fresult;
pub mod head;
pub mod host;
pub mod live;
pub mod md;
pub mod models;
pub mod media;
pub mod mosaic;
pub mod netwatch;
pub mod outdated;
pub mod questions;
pub mod reach;
pub mod resume;
pub mod sched;
pub mod secrets;
pub mod slash;
pub mod sreq;
pub mod store;
pub mod syntax;
pub mod think;
pub mod time;
pub mod tools;
pub mod voice;
pub mod voiceio;
pub mod webmd;
/// Phase 4 (docs/build/next-4.md): worktrees under each project.
pub mod worktrees;

// Redesign phase 8: the pure rules the redesign's screens share with the web and Android, each held by the
// fixture they pass (scripts/fixtures, read through `fixtures`).
pub mod crop;
pub mod cru_forms;
pub mod cru_rings;
pub mod day;
pub mod days;
pub mod diff;
pub mod download;
pub mod files;
#[cfg(test)]
pub mod fixtures;
pub mod fit;
pub mod flow;
pub mod folds;
pub mod gauge;
pub mod git_graph;
pub mod git_lanes;
pub mod homepool;
pub mod hp_words;
pub mod json;
pub mod jump;
pub mod keep;
pub mod local_time;
pub mod nw_bind;
pub mod nw_chart;
pub mod nw_format;
pub mod nw_graph;
pub mod nw_layout;
mod nw_marks;
pub mod nw_names;
pub mod nw_view;
pub mod pace;
pub mod panel_windows;
pub mod parked;
pub mod pc_job;
pub mod plain_text;
pub mod project;
pub mod sched_words;
pub mod upload_error;
pub mod uploads;
pub mod usage_chart;
pub mod usage_sheet;
pub mod when;
pub mod workers;
