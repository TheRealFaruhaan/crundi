//! What the app and its browser host share, and nothing that needs CEF or
//! GPUI: the app links this without libcef; the host (crates/browser-host)
//! links it with libcef.
//!
//! - `ipc`: the link's protocol (commands, events) and its two ends;
//! - `shm`: a view's frame segment (shared memory), and `halves`: the host's
//!   bookkeeping of its two halves;
//! - `proc`: starting the host so that it dies with the app, its PID file,
//!   reaping what a crashed run left;
//! - `common`: devices, cache folders, cursor kinds;
//! - `gpu`: the GPU path (CRUNDI_BROWSER_GPU): its modes, the app's GPU,
//!   slots and their checks, and reading CEF's shared texture back
//!   (Windows, macOS);
//! - `mach` (macOS): how a slot's surface crosses, a mach port sent to the
//!   app's bootstrap service.

pub mod common;
pub mod gpu;
pub mod halves;
pub mod ipc;
#[cfg(target_os = "macos")]
pub mod mach;
pub mod proc;
pub mod shm;
