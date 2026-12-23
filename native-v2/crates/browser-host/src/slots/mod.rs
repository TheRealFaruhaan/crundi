//! The GPU path in the host (docs/build/redesign-8-gpu.md section 3): the mode this host
//! runs in and why, and on Linux each view's three slots.
//!
//! A frame of CEF's (`on_accelerated_paint`) is waited for (its fence), and copied on the
//! GPU into a slot the app has given back, only the part that slot is behind by; the copy is
//! waited for (CEF takes its texture back when the callback returns), then `Ev::Frame` names
//! the slot. Slots are made three at a time, at multiples of 64 px, each set with an epoch of
//! the view's (shared with its segments, so a `Release` names one or the other); a frame of
//! a size the set does not hold makes a new set, `Ev::Slot` for each, then the frame. A set
//! the app still holds a slot of is kept until that slot comes back.
//!
//! What fails, and what follows (3.6, 3.8): a view's first frame that cannot be opened makes
//! its browser again without shared textures (nothing was shown yet; every later view is made
//! so too); a slot that cannot be made or copied into, or that the app could not take
//! (`Cmd::SlotFailed`), gives the view new slots once, then the host reads frames back into
//! the segment (`Mode::Readback`); a lost device is made again once, then the same. A page a
//! person has seen is never reloaded for any of it.

#[cfg(target_os = "linux")]
pub mod linux;

use crate::gpu::{self, Mode};
use crate::host::emit;
use crate::ipc::Ev;
use std::cell::RefCell;

/// The host's GPU path, as it stands.
pub struct State {
    pub mode: Mode,
    pub why: String,
    /// The app's GPU (`Hello`).
    pub app: Option<gpu::GpuIdentity>,
    /// The host's device on it.
    #[cfg(target_os = "linux")]
    pub gpu: Option<std::rc::Rc<linux::Gpu>>,
    /// Browsers are made without shared textures from now on (3.6: a view's first frame
    /// could not be opened).
    pub no_shared: bool,
    /// The host's device was made again once (3.8): another loss means readback.
    pub renewed: bool,
    /// GPU frames sent (the test points count them).
    pub frames: u64,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::new(State {
        mode: Mode::Cpu, why: String::new(), app: None,
        #[cfg(target_os = "linux")]
        gpu: None,
        no_shared: false, renewed: false, frames: 0,
    });
}

pub fn with<R>(f: impl FnOnce(&mut State) -> R) -> R { STATE.with(|s| f(&mut s.borrow_mut())) }

pub fn mode() -> Mode { with(|s| s.mode) }

/// Browsers get shared textures (Chromium hands frames to `on_accelerated_paint`).
pub fn shared_textures() -> bool { with(|s| s.mode != Mode::Cpu && !s.no_shared) }

/// The mode now, and why: to the app (`Ev::Mode`) and the log.
pub fn set_mode(mode: Mode, why: &str) {
    let changed = with(|s| {
        let changed = s.mode != mode || s.why != why;
        s.mode = mode;
        s.why = why.to_string();
        changed
    });
    if changed {
        eprintln!("[browser host] pages: {} ({why})", gpu::name(mode));
        emit(&Ev::Mode { mode: gpu::name(mode).into(), why: why.into() });
    }
}

/// The mode's name and why, for the counters.
pub fn words() -> (String, String) { with(|s| (gpu::name(s.mode).to_string(), s.why.clone())) }

/// Where the test driver makes the GPU path fail (CRUNDI_TEST_GPU_FAIL, only with the
/// driver on: CRUNDI_TEST_PORT): the host's points are `open` (CEF's texture at a view's
/// first frame), `late` (one copy into a slot after ten frames) and `died` (the host ends
/// after five GPU frames); the app has `check`, `crash`, `import` and `lost`.
pub fn test_fail() -> &'static str {
    static F: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    F.get_or_init(|| if std::env::var_os("CRUNDI_TEST_PORT").is_some() { std::env::var("CRUNDI_TEST_GPU_FAIL").unwrap_or_default() } else { String::new() })
}

/// CEF's version, for the app's browser-gpu.json.
pub fn cef_version() -> String {
    String::from_utf8_lossy(cef::sys::CEF_VERSION).trim_end_matches('\0').to_string()
}

#[cfg(target_os = "linux")]
pub use view::*;

#[cfg(target_os = "linux")]
mod view {
    use super::*;
    use crate::halves::{Halves, R};
    use crate::host::emit_fd;
    use linux::{CefFrame, Gpu, Imported, Slot, Staging};
    use std::collections::HashMap;
    use std::rc::Rc;

    /// One view's slots (3.2).
    pub struct ViewSlots {
        pub epoch: u32,
        /// The set's size and byte order.
        alloc: (u32, u32, bool),
        slots: Vec<Slot>,
        /// Which the app holds, what each is behind by (sized to the frame).
        pub halves: Halves,
        /// CEF's buffers imported, by (device, inode, size, modifier).
        imports: HashMap<(u64, u64, u32, u32, u64), Imported>,
        /// Older sets' slots the app still holds, by (epoch, slot): freed when they come back.
        retired: Vec<(u32, u32, Slot)>,
        /// New slots were made once after a failure: another means readback.
        pub renewed: bool,
        /// The readback's buffer.
        staging: Option<Staging>,
    }

    impl Default for ViewSlots {
        fn default() -> Self {
            ViewSlots { epoch: 0, alloc: (0, 0, true), slots: Vec::new(), halves: Halves::of(3, 0, 0), imports: HashMap::new(), retired: Vec::new(), renewed: false, staging: None }
        }
    }

    /// What became of a frame.
    pub enum Outcome {
        /// Copied: `Ev::Frame` was sent.
        Sent,
        /// No slot free: noted, a repaint asked on the next release.
        Noted,
        /// Scaled by the capturer at a resize: not shown.
        Scaled,
        /// Given up (counted); the reason.
        Failed(String),
        /// CEF's texture could not be opened at the view's first frame.
        OpenFailed(String),
    }

    fn device() -> Option<Rc<Gpu>> { with(|s| s.gpu.clone()) }

    impl ViewSlots {
        /// Slot `slot` of `epoch` given back. True: a frame was noted meanwhile (ask CEF for one).
        pub fn release(&mut self, epoch: u32, slot: u32) -> bool {
            if epoch == self.epoch { return self.halves.release(slot as usize); }
            self.retired.retain(|(e, s, _)| !(*e == epoch && *s == slot));
            false
        }

        /// Every slot and import let go (hidden for 10 s, readback from now on); the app's
        /// held slots are kept until they come back. The next frame makes a new set.
        pub fn free(&mut self) -> Option<u32> {
            let had = (!self.slots.is_empty()).then_some(self.epoch);
            for (i, s) in std::mem::take(&mut self.slots).into_iter().enumerate() {
                if self.halves.taken(i) { self.retired.push((self.epoch, i as u32, s)); }
            }
            self.imports.clear();
            self.staging = None;
            self.alloc = (0, 0, true);
            had
        }

        /// A new set for frames of `w` x `h`: three slots, each sent with its fd.
        fn new_set(&mut self, id: u64, next_epoch: &mut u32, gpu: &Rc<Gpu>, w: u32, h: u32, bgra: bool) -> Result<(), linux::Fault> {
            self.free();
            *next_epoch += 1;
            self.epoch = *next_epoch;
            let (sw, sh) = gpu::slot_size(w, h);
            let app = with(|s| s.app.as_ref().map(|a| a.modifiers.clone()).unwrap_or_default());
            let layout = gpu.pick_layout(&app, bgra).ok_or_else(|| linux::Fault { why: "no slot layout both sides can use".into(), lost: false })?;
            let mut made = Vec::new();
            for i in 0..3u32 {
                let (slot, fd) = gpu.slot(sw, sh, bgra, layout)?;
                made.push((slot, fd, i));
            }
            for (slot, fd, i) in made {
                emit_fd(&Ev::Slot { id, epoch: self.epoch, slot: i, desc: slot.desc.clone() }, Some(fd));
                self.slots.push(slot);
            }
            self.alloc = (sw, sh, bgra);
            self.halves = Halves::of(3, w, h);
            Ok(())
        }

        /// One frame of CEF's (its fence already waited for) into a free slot, `Ev::Frame`.
        /// `first`: no frame of this view was sent yet (an import failing then is 3.6's
        /// "cannot open CEF's texture at a view's first frame").
        pub fn frame(&mut self, id: u64, next_epoch: &mut u32, f: &CefFrame, first: bool) -> Outcome {
            let Some(gpu) = device() else { return Outcome::Failed("no host device".into()) };
            if f.scaled() { return Outcome::Scaled; }
            let (w, h) = f.size();
            if w == 0 || h == 0 || w > crate::ipc::MAX_SIDE || h > crate::ipc::MAX_SIDE { return Outcome::Failed(format!("a frame of {w}x{h}")); }
            let (sw, sh) = gpu::slot_size(w, h);
            // A set of another size or format, or of a device since replaced: a new one.
            if self.slots.is_empty() || self.alloc != (sw, sh, f.bgra) || !self.slots[0].of(&gpu) {
                if let Err(e) = self.new_set(id, next_epoch, &gpu, w, h, f.bgra) { return self.failed(e); }
            } else if self.halves.size() != (w, h) {
                self.halves.resize(w, h);
            }
            let dmg = f.damage.map(|(x, y, dw, dh)| R { x0: x, y0: y, x1: x.saturating_add(dw), y1: y.saturating_add(dh) }).and_then(|r| r.clip(w, h)).unwrap_or(R::whole(w, h));
            self.halves.changed(&[dmg]);
            let Some(t) = self.halves.pick() else { self.halves.want = true; return Outcome::Noted };
            // CEF's buffer on our device (once per buffer).
            let key = (f.key.0, f.key.1, f.coded.0, f.coded.1, f.modifier);
            if !self.imports.contains_key(&key) {
                let opened = if first && test_fail() == "open" { Err(linux::Fault { why: "refused for the test (CRUNDI_TEST_GPU_FAIL=open)".into(), lost: false }) } else { gpu.import(f) };
                match opened {
                    Ok(x) => {
                        if self.imports.len() >= 8 { self.imports.clear(); }
                        self.imports.insert(key, x);
                    }
                    Err(e) if first => return Outcome::OpenFailed(e.why),
                    Err(e) => return Outcome::Failed(format!("CEF's texture did not open: {}", e.why)),
                }
            }
            let src = &self.imports[&key];
            let r = R::around(&self.halves.write(t)).unwrap_or(R::whole(w, h));
            let late = test_fail() == "late" && with(|s| s.frames) == 10 && !self.renewed;
            let copied = if late { Err(linux::Fault { why: "refused for the test (CRUNDI_TEST_GPU_FAIL=late)".into(), lost: false }) }
                else { gpu.copy(src, f.at(), &mut self.slots[t], (r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0)) };
            if let Err(e) = copied {
                // The slot's content is not known now: behind by everything, and not the app's.
                self.halves.all();
                self.halves.release(t);
                return self.failed(e);
            }
            emit(&Ev::Frame { id, epoch: self.epoch, slot: t as u32, w, h, rect: r.xywh() });
            let n = with(|s| { s.frames += 1; s.frames });
            if test_fail() == "died" && n >= 5 { eprintln!("[browser host] ending for the test (CRUNDI_TEST_GPU_FAIL=died)"); std::process::abort(); }
            Outcome::Sent
        }

        /// A slot could not be made or copied into: new slots once, then readback. A lost
        /// device: a new one once, then readback.
        fn failed(&mut self, e: linux::Fault) -> Outcome {
            if e.lost {
                let again = with(|s| std::mem::replace(&mut s.renewed, true));
                self.free();
                if again { set_mode(Mode::Readback, &format!("the host's GPU device was lost twice: {}", e.why)); return Outcome::Failed(e.why); }
                let node = with(|s| s.app.as_ref().map(|a| a.render_node.clone()).unwrap_or_default());
                match linux::open(&node) {
                    Ok(g) => { eprintln!("[browser host] the GPU device was lost; a new one on {}", g.words); with(|s| s.gpu = Some(g)); }
                    Err(why) => set_mode(Mode::Readback, &format!("the host's GPU device was lost and not made again: {why}")),
                }
                return Outcome::Failed(e.why);
            }
            self.renew(&e.why);
            Outcome::Failed(e.why)
        }

        /// The view's slots failed (here or in the app): new ones once, then readback.
        pub fn renew(&mut self, why: &str) {
            if self.renewed {
                set_mode(Mode::Readback, &format!("slots kept failing: {why}"));
            } else {
                eprintln!("[browser host] slots failed ({why}): new ones");
                self.renewed = true;
            }
            self.free();
        }

        /// The readback fallback: CEF's frame copied whole into `out` (the segment's half).
        pub fn read_back(&mut self, f: &CefFrame, out: &mut [u8]) -> Result<(), String> {
            let gpu = device().ok_or("no host device")?;
            let key = (f.key.0, f.key.1, f.coded.0, f.coded.1, f.modifier);
            if !self.imports.contains_key(&key) {
                let x = gpu.import(f).map_err(|e| e.why)?;
                if self.imports.len() >= 8 { self.imports.clear(); }
                self.imports.insert(key, x);
            }
            let (w, h) = f.size();
            gpu.readback(&self.imports[&key], f.at(), w, h, &mut self.staging, out).map_err(|e| e.why)
        }
    }
}
