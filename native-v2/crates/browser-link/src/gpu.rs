//! The GPU path (docs/build/redesign-8-gpu.md section 3): Chromium draws on
//! the GPU and its frames reach the app without going through the processor.
//!
//! - **Linux** (step 4): the host copies each frame of CEF's (a dma-buf, in
//!   `on_accelerated_paint`) on the GPU into one of a view's three slots,
//!   exportable images of its own whose fds went to the app once
//!   (`Ev::Slot`); the app copies the slot into the page's texture on its
//!   own GPU and gives it back (`Release`) when that copy is done. Before
//!   CEF starts, one picture decides whether that works on this machine
//!   (3.6: `Ev::Probe`, `Cmd::Frames`); anything that fails later falls back
//!   (new slots once, then `Mode::Readback`), and a page a person has seen
//!   is never reloaded for it.
//! - **Windows** (step 5): the same with Direct3D 11. The host's device is
//!   on the app's adapter (its LUID, which Chromium gets too:
//!   `use-adapter-luid`); CEF's texture is opened (`OpenSharedResource1`)
//!   inside the callback and copied into a slot, a texture shared by an NT
//!   handle that was duplicated into the app (`duplicate_into`). Each wait
//!   is an event query, 100 ms at most.
//! - **macOS** (step 6): the slots are IOSurfaces made by the host, which
//!   cross by a mach port the app registered and named in `Hello` (3.4).
//!
//! `CRUNDI_BROWSER_GPU`: `0` always the CPU path, `1` the GPU path (the
//! check still decides), unset `DEFAULT_ON`: off on Linux (the numbers of
//! 7.3, perf/pages-2026-12-24.md, did not meet its rule at the drawer's
//! size), on on Windows (D13: the sharing test of 7.1 runs in CI), off on
//! macOS (O5: nobody has seen it draw). The driver's `browserHost.gpu` says
//! the mode and why. With the GPU path wanted and no GPU named by the app,
//! Windows and macOS still put Chromium on the GPU and read each frame back
//! (`Mode::Readback`) when it was asked for by `1`; Linux takes the CPU path.

use serde::{Deserialize, Serialize};

/// The GPU path when CRUNDI_BROWSER_GPU is unset, per system: Linux off (7.3's
/// rule not met at the drawer's size), Windows on (D13, behind the check of
/// 3.6 and its sharing test in CI), macOS and the rest off (O5).
pub const DEFAULT_ON: bool = cfg!(windows);

/// The key under which the check's slot travels where a slot crosses apart
/// from its message (macOS: by the mach port, mach.rs): no view, set or slot.
pub const PROBE_KEY: (u64, u32, u32) = (0, 0, u32::MAX);

/// CRUNDI_BROWSER_GPU as set: `Some(true)` for 1, `Some(false)` for 0, None unset.
pub fn asked() -> Option<bool> {
    asked_from(std::env::var("CRUNDI_BROWSER_GPU").ok().as_deref())
}

fn asked_from(v: Option<&str>) -> Option<bool> {
    match v?.trim().to_ascii_lowercase().as_str() {
        "1" | "on" | "true" | "gpu" => Some(true),
        "0" | "off" | "false" | "cpu" => Some(false),
        _ => None,
    }
}

/// Is the GPU path wanted this run (the check of 3.6 still decides)?
pub fn wanted() -> bool { asked().unwrap_or(DEFAULT_ON) }

/// How a host draws its pages.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub enum Mode {
    /// Software compositing, frames to the segment (section 4).
    Cpu,
    /// Chromium on the GPU, frames through slots to the app's GPU.
    Gpu,
    /// Chromium on the GPU, each frame read back into the segment by the host.
    Readback,
}

pub fn name(m: Mode) -> &'static str {
    match m { Mode::Cpu => "cpu", Mode::Gpu => "gpu", Mode::Readback => "readback" }
}

/// Which GPU the app's window draws with (gpui's `GpuIdentity`, as `Hello` carries it).
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq, Default)]
pub struct GpuIdentity {
    /// Linux: the render node (`/dev/dri/renderD128`).
    #[serde(default)]
    pub render_node: String,
    /// The driver's name and version.
    #[serde(default)]
    pub driver: String,
    /// Linux: the dma-buf modifiers the app can import (BGRA), best first.
    #[serde(default)]
    pub modifiers: Vec<u64>,
    /// Windows: the adapter's LUID; macOS: the device's registry id.
    #[serde(default)]
    pub adapter: u64,
}

/// A slot as the host describes it (`Ev::Slot`, `Ev::Probe`): its size, the
/// byte order, and on Linux the dma-buf's layout (its fd comes with the message).
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
pub struct SlotDesc {
    pub w: u32,
    pub h: u32,
    /// "bgra" or "rgba".
    pub format: String,
    pub stride: u32,
    pub offset: u32,
    pub modifier: u64,
    /// Windows' handle (step 5); 0 on Linux.
    #[serde(default)]
    pub handle: u64,
}

impl SlotDesc {
    pub fn bgra(&self) -> bool { self.format == "bgra" }
}

/// DRM_FORMAT_MOD_LINEAR and DRM_FORMAT_MOD_INVALID (no modifier named: an implicit layout).
pub const MOD_LINEAR: u64 = 0;
pub const MOD_INVALID: u64 = 0x00ff_ffff_ffff_ffff;

/// What the app checks of a slot before it imports it (the host runs web
/// pages' browser process, so it is trusted less than the app): sizes 1 to
/// MAX_SIDE, a known format, a modifier the app named (or linear, which
/// any import takes), and stride and offset inside the buffer's real size.
pub fn check_slot(s: &SlotDesc, buffer: u64, importable: &[u64]) -> Result<(), String> {
    let max = crate::ipc::MAX_SIDE;
    if s.w == 0 || s.h == 0 || s.w > max || s.h > max { return Err(format!("a slot of {}x{}", s.w, s.h)); }
    if s.format != "bgra" && s.format != "rgba" { return Err(format!("a slot in {:?}", s.format)); }
    if (s.stride as u64) < s.w as u64 * 4 { return Err(format!("a stride of {} for {} px", s.stride, s.w)); }
    let end = s.offset as u64 + s.stride as u64 * s.h as u64;
    if end > buffer { return Err(format!("{}x{} at stride {} offset {} is past the buffer's {buffer} bytes", s.w, s.h, s.stride, s.offset)); }
    if s.modifier != MOD_LINEAR && !importable.contains(&s.modifier) { return Err(format!("the modifier 0x{:016x} is not one the app named", s.modifier)); }
    if !uncompressed(s.modifier) { return Err(format!("the modifier 0x{:016x} is compressed", s.modifier)); }
    Ok(())
}

/// What the app checks of a GPU frame against its slot: the frame's size
/// inside the slot's, the rectangle non-empty and inside the frame.
pub fn check_frame(slot_w: u32, slot_h: u32, w: u32, h: u32, rect: [u32; 4]) -> Result<(), String> {
    if w == 0 || h == 0 || w > slot_w || h > slot_h { return Err(format!("a frame of {w}x{h} in a slot of {slot_w}x{slot_h}")); }
    let [x, y, rw, rh] = rect;
    if rw == 0 || rh == 0 || x.checked_add(rw).is_none_or(|r| r > w) || y.checked_add(rh).is_none_or(|b| b > h) {
        return Err(format!("the rectangle {x},{y} {rw}x{rh} is outside {w}x{h}"));
    }
    Ok(())
}

/// Slots are made at multiples of this (3.7), so most steps of a drag reuse them.
pub const SLOT_STEP: u32 = 64;

/// A slot's size for frames of `w` x `h`.
pub fn slot_size(w: u32, h: u32) -> (u32, u32) {
    let up = |v: u32| v.max(1).div_ceil(SLOT_STEP) * SLOT_STEP;
    (up(w).min(crate::ipc::MAX_SIDE), up(h).min(crate::ipc::MAX_SIDE))
}

/// Is a dma-buf layout uncompressed (a slot never is: the app's import of
/// another vendor's compression is not to be trusted)? Linear always is;
/// AMD without DCC; Intel's X, Y, Yf and 4 tilings without CCS; NVIDIA's
/// block-linear without its compression bits. Any other vendor's: no.
pub fn uncompressed(m: u64) -> bool {
    if m == MOD_LINEAR { return true; }
    let low = m & 0x00ff_ffff_ffff_ffff;
    match m >> 56 {
        // AMD_FMT_MOD_DCC is bit 13.
        0x02 => m & (1 << 13) == 0,
        // I915_FORMAT_MOD_X_TILED 1, Y_TILED 2, Yf_TILED 3, 4_TILED 9; the rest are CCS.
        0x01 => matches!(low, 1 | 2 | 3 | 9),
        // DRM_FORMAT_MOD_NVIDIA_BLOCK_LINEAR_2D: compression in bits 23 to 25.
        0x03 => low & (1 << 4) != 0 && (m >> 23) & 7 == 0,
        _ => false,
    }
}

/// The check's picture (3.6): `w` x `h` BGRA, four colours in its quarters
/// and a gradient over them, so a wrong stride, offset or tiling shows.
pub fn probe_pixels(w: u32, h: u32) -> Vec<u8> {
    const Q: [[u8; 3]; 4] = [[220, 40, 40], [40, 180, 60], [40, 80, 220], [230, 200, 40]];
    let mut out = Vec::with_capacity((w * h * 4) as usize);
    for y in 0..h {
        for x in 0..w {
            let q = Q[((y >= h / 2) as usize) * 2 + (x >= w / 2) as usize];
            let (gx, gy) = ((x * 255 / w.max(2).saturating_sub(1).max(1)) as u8, (y * 255 / h.max(2).saturating_sub(1).max(1)) as u8);
            // BGRA: the gradient over red by x and over green by y.
            out.extend_from_slice(&[q[2], q[1] ^ gy, q[0] ^ gx, 255]);
        }
    }
    out
}

/// The check's size.
pub const PROBE_SIDE: u32 = 64;

/// Copy `h` rows of `row` bytes from `src` (rows `pitch` apart) into `dst`
/// (packed).
pub fn copy_rows(src: *const u8, pitch: usize, row: usize, h: usize, dst: &mut [u8]) {
    if dst.len() < row * h || src.is_null() { return; }
    for y in 0..h {
        let s = unsafe { std::slice::from_raw_parts(src.add(y * pitch), row) };
        dst[y * row..(y + 1) * row].copy_from_slice(s);
    }
}

#[cfg(windows)]
pub use win::{duplicate_into, Reader};

#[cfg(target_os = "macos")]
pub use mac::Reader;

#[cfg(windows)]
mod win {
    use std::ffi::c_void;
    use windows::core::Interface;
    use windows::Win32::Foundation::{HANDLE, HMODULE};
    use windows::Win32::Graphics::Direct3D::{D3D_DRIVER_TYPE_HARDWARE, D3D_FEATURE_LEVEL_10_1, D3D_FEATURE_LEVEL_11_0, D3D_FEATURE_LEVEL_11_1};
    use windows::Win32::Graphics::Direct3D11::*;

    fn device() -> Result<(ID3D11Device1, ID3D11DeviceContext), String> {
        let mut dev: Option<ID3D11Device> = None;
        let mut ctx: Option<ID3D11DeviceContext> = None;
        unsafe {
            D3D11CreateDevice(
                None, D3D_DRIVER_TYPE_HARDWARE, HMODULE::default(), D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                Some(&[D3D_FEATURE_LEVEL_11_1, D3D_FEATURE_LEVEL_11_0, D3D_FEATURE_LEVEL_10_1]),
                D3D11_SDK_VERSION, Some(&mut dev), None, Some(&mut ctx),
            ).map_err(|e| format!("no D3D11 device: {e}"))?;
        }
        let dev = dev.ok_or("no D3D11 device")?;
        let ctx = ctx.ok_or("no D3D11 context")?;
        let dev1: ID3D11Device1 = dev.cast().map_err(|e| format!("no ID3D11Device1: {e}"))?;
        Ok((dev1, ctx))
    }

    fn desc(t: &ID3D11Texture2D) -> D3D11_TEXTURE2D_DESC {
        let mut d = D3D11_TEXTURE2D_DESC::default();
        unsafe { t.GetDesc(&mut d) };
        d
    }

    /// The host's reader of CEF's shared textures: a D3D11 device and a
    /// staging texture kept per size.
    pub struct Reader {
        dev: Option<(ID3D11Device1, ID3D11DeviceContext)>,
        staging: Option<(ID3D11Texture2D, u32, u32)>,
        pub error: String,
    }

    impl Default for Reader { fn default() -> Self { Self::new() } }

    impl Reader {
        pub fn new() -> Reader { Reader { dev: None, staging: None, error: String::new() } }

        fn open(&mut self, handle: *mut c_void) -> Result<ID3D11Texture2D, String> {
            if self.dev.is_none() { self.dev = Some(device()?); }
            let (dev, _) = self.dev.as_ref().unwrap();
            unsafe { dev.OpenSharedResource1::<ID3D11Texture2D>(HANDLE(handle)) }.map_err(|e| format!("OpenSharedResource1: {e}"))
        }

        /// The frame's size, then its pixels (BGRA, packed) into what
        /// `place(w, h)` gives (None: skip it). Only inside CEF's callback:
        /// the handle is CEF's, valid until it returns.
        ///
        /// # Safety
        /// `handle` is CEF's shared texture handle for this callback.
        pub unsafe fn read(&mut self, handle: *mut c_void, place: &mut dyn FnMut(u32, u32) -> Option<*mut [u8]>) -> Result<(u32, u32), String> {
            let tex = self.open(handle)?;
            let d = desc(&tex);
            let (w, h) = (d.Width, d.Height);
            let Some(dst) = place(w, h) else { return Ok((w, h)) };
            let (dev, ctx) = self.dev.as_ref().unwrap();
            if self.staging.as_ref().is_none_or(|s| s.1 != w || s.2 != h) {
                let sd = D3D11_TEXTURE2D_DESC {
                    Width: w, Height: h, MipLevels: 1, ArraySize: 1, Format: d.Format,
                    SampleDesc: d.SampleDesc, Usage: D3D11_USAGE_STAGING, BindFlags: 0,
                    CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32, MiscFlags: 0,
                };
                let mut st: Option<ID3D11Texture2D> = None;
                unsafe { dev.CreateTexture2D(&sd, None, Some(&mut st)) }.map_err(|e| format!("staging texture: {e}"))?;
                self.staging = Some((st.ok_or("no staging texture")?, w, h));
            }
            let st = &self.staging.as_ref().unwrap().0;
            unsafe {
                ctx.CopyResource(st, &tex);
                let mut m = D3D11_MAPPED_SUBRESOURCE::default();
                ctx.Map(st, 0, D3D11_MAP_READ, 0, Some(&mut m)).map_err(|e| format!("Map: {e}"))?;
                let dst = &mut *dst;
                super::copy_rows(m.pData as *const u8, m.RowPitch as usize, w as usize * 4, h as usize, dst);
                ctx.Unmap(st, 0);
            }
            Ok((w, h))
        }
    }

    /// CEF's handle duplicated into process `pid` (the app): the value it
    /// has there. The app closes it.
    ///
    /// # Safety
    /// `handle` is a live handle of this process.
    pub unsafe fn duplicate_into(pid: u32, handle: *mut c_void) -> Result<u64, String> {
        use windows_sys::Win32::{Foundation::{CloseHandle, DuplicateHandle, DUPLICATE_SAME_ACCESS}, System::Threading::{GetCurrentProcess, OpenProcess, PROCESS_DUP_HANDLE}};
        unsafe {
            let target = OpenProcess(PROCESS_DUP_HANDLE, 0, pid);
            if target.is_null() { return Err(format!("OpenProcess: {}", std::io::Error::last_os_error())); }
            let mut out: windows_sys::Win32::Foundation::HANDLE = std::ptr::null_mut();
            let ok = DuplicateHandle(GetCurrentProcess(), handle as _, target, &mut out, 0, 0, DUPLICATE_SAME_ACCESS);
            let e = std::io::Error::last_os_error();
            CloseHandle(target);
            if ok == 0 { return Err(format!("DuplicateHandle: {e}")); }
            Ok(out as usize as u64)
        }
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use std::ffi::c_void;

    #[link(name = "IOSurface", kind = "framework")]
    unsafe extern "C" {
        fn IOSurfaceGetWidth(s: *const c_void) -> usize;
        fn IOSurfaceGetHeight(s: *const c_void) -> usize;
        fn IOSurfaceGetBytesPerRow(s: *const c_void) -> usize;
        fn IOSurfaceGetBaseAddress(s: *const c_void) -> *mut c_void;
        fn IOSurfaceLock(s: *const c_void, options: u32, seed: *mut u32) -> i32;
        fn IOSurfaceUnlock(s: *const c_void, options: u32, seed: *mut u32) -> i32;
    }
    const READ_ONLY: u32 = 1;

    /// The host's reader of CEF's IOSurfaces (BGRA).
    #[derive(Default)]
    pub struct Reader { pub error: String }

    impl Reader {
        pub fn new() -> Reader { Reader::default() }

        /// As Windows' `Reader::read`.
        ///
        /// # Safety
        /// `surface` is CEF's IOSurfaceRef for this callback.
        pub unsafe fn read(&mut self, surface: *mut c_void, place: &mut dyn FnMut(u32, u32) -> Option<*mut [u8]>) -> Result<(u32, u32), String> {
            if surface.is_null() { return Err("no IOSurface".into()); }
            unsafe {
                let (w, h) = (IOSurfaceGetWidth(surface) as u32, IOSurfaceGetHeight(surface) as u32);
                let Some(dst) = place(w, h) else { return Ok((w, h)) };
                let mut seed = 0u32;
                if IOSurfaceLock(surface, READ_ONLY, &mut seed) != 0 { return Err("IOSurfaceLock failed".into()); }
                let base = IOSurfaceGetBaseAddress(surface) as *const u8;
                super::copy_rows(base, IOSurfaceGetBytesPerRow(surface), w as usize * 4, h as usize, &mut *dst);
                IOSurfaceUnlock(surface, READ_ONLY, &mut seed);
                Ok((w, h))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rows_are_packed() {
        // Two rows of 2 px (8 bytes) in rows 12 bytes apart.
        let src: Vec<u8> = (0..24).collect();
        let mut dst = vec![0u8; 16];
        copy_rows(src.as_ptr(), 12, 8, 2, &mut dst);
        assert_eq!(&dst[..8], &src[..8]);
        assert_eq!(&dst[8..], &src[12..20]);
    }

    #[test]
    fn the_variable_says_on_off_or_nothing() {
        assert_eq!(asked_from(Some("1")), Some(true));
        assert_eq!(asked_from(Some(" GPU ")), Some(true));
        assert_eq!(asked_from(Some("0")), Some(false));
        assert_eq!(asked_from(Some("texture")), None, "texture went with Mode::Texture");
        assert_eq!(asked_from(None), None);
    }

    fn slot() -> SlotDesc { SlotDesc { w: 128, h: 64, format: "bgra".into(), stride: 512, offset: 0, modifier: 0x0200_0000_0040_1a01, handle: 0 } }

    #[test]
    fn a_slot_is_checked_before_it_is_imported() {
        let mods = [0x0200_0000_0040_1a01u64];
        assert!(check_slot(&slot(), 512 * 64, &mods).is_ok());
        assert!(check_slot(&SlotDesc { modifier: 0, ..slot() }, 512 * 64, &[]).is_ok(), "linear needs no naming");
        // Sizes, format, stride, the buffer's end, the modifier.
        assert!(check_slot(&SlotDesc { w: 0, ..slot() }, u64::MAX, &mods).is_err());
        assert!(check_slot(&SlotDesc { h: 16385, ..slot() }, u64::MAX, &mods).is_err());
        assert!(check_slot(&SlotDesc { format: "nv12".into(), ..slot() }, u64::MAX, &mods).is_err());
        assert!(check_slot(&SlotDesc { stride: 511, ..slot() }, u64::MAX, &mods).is_err());
        assert!(check_slot(&slot(), 512 * 64 - 1, &mods).is_err());
        assert!(check_slot(&SlotDesc { offset: 1, ..slot() }, 512 * 64, &mods).is_err());
        assert!(check_slot(&slot(), 512 * 64, &[]).is_err(), "a modifier the app did not name");
        let dcc = 0x0200_0000_0040_1a01u64 | (1 << 13);
        assert!(check_slot(&SlotDesc { modifier: dcc, ..slot() }, 512 * 64, &[dcc]).is_err(), "compressed");
    }

    #[test]
    fn a_frame_is_checked_against_its_slot() {
        assert!(check_frame(128, 64, 100, 50, [0, 0, 100, 50]).is_ok());
        assert!(check_frame(128, 64, 100, 50, [99, 49, 1, 1]).is_ok());
        assert!(check_frame(128, 64, 129, 50, [0, 0, 1, 1]).is_err());
        assert!(check_frame(128, 64, 0, 50, [0, 0, 1, 1]).is_err());
        assert!(check_frame(128, 64, 100, 50, [0, 0, 0, 1]).is_err());
        assert!(check_frame(128, 64, 100, 50, [90, 0, 11, 1]).is_err());
        assert!(check_frame(128, 64, 100, 50, [u32::MAX, 0, 2, 2]).is_err());
    }

    #[test]
    fn slots_are_made_at_multiples_of_64() {
        assert_eq!(slot_size(1, 1), (64, 64));
        assert_eq!(slot_size(1920, 1080), (1920, 1088));
        assert_eq!(slot_size(1921, 64), (1984, 64));
        assert_eq!(slot_size(16384, 16384), (16384, 16384));
    }

    #[test]
    fn uncompressed_layouts_by_vendor() {
        assert!(uncompressed(0));
        assert!(uncompressed(0x0200_0000_0040_1a01), "AMD tiled, no DCC (the PC's)");
        assert!(!uncompressed(0x0200_0000_0040_1a01 | (1 << 13)), "AMD DCC");
        assert!(uncompressed(0x0100_0000_0000_0002), "Intel Y");
        assert!(!uncompressed(0x0100_0000_0000_0006), "Intel Y CCS");
        assert!(uncompressed(0x0300_0000_000f_e014), "NVIDIA block linear, no compression");
        assert!(!uncompressed(0x0300_0000_000f_e014 | (1 << 23)), "NVIDIA compressed");
        assert!(!uncompressed(MOD_INVALID));
        assert!(!uncompressed(0x0500_0000_0000_0001), "another vendor's");
    }

    #[test]
    fn the_check_picture_differs_everywhere_it_should() {
        let p = probe_pixels(PROBE_SIDE, PROBE_SIDE);
        assert_eq!(p.len(), (PROBE_SIDE * PROBE_SIDE * 4) as usize);
        let at = |x: u32, y: u32| { let i = ((y * PROBE_SIDE + x) * 4) as usize; [p[i], p[i + 1], p[i + 2], p[i + 3]] };
        // Four quarters, a gradient: no two pixels of a row or a column alike.
        assert_eq!(at(0, 0), [40, 40, 220, 255]);
        for y in 0..PROBE_SIDE { for x in 1..PROBE_SIDE { assert_ne!(at(x, y), at(x - 1, y), "{x},{y}"); } }
        for x in 0..PROBE_SIDE { for y in 1..PROBE_SIDE { assert_ne!(at(x, y), at(x, y - 1), "{x},{y}"); } }
    }
}
