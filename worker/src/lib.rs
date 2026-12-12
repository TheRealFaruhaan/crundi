//! crundi-worker: joins a PC to a Crundi server and keeps a link to it.
//! The contract is `specs/workers-protocol.md` (phase 1: join, the link,
//! info and labels, pause, the PC terminal; phase 2: jobs; phase 4: chats).

pub mod app;
pub mod bring;
pub mod chats;
pub mod config;
pub mod give;
pub mod info;
pub mod jobfiles;
pub mod jobs;
pub mod join;
pub mod link;
pub mod lock;
pub mod mcp;
pub mod service;
pub mod setup;
pub mod storage;
pub mod term;
pub mod update;
pub mod util;

#[cfg(feature = "tray")]
pub mod tray;
