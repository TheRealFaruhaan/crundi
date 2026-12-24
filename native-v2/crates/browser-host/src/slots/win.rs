//! The host's GPU path on Windows (docs/build/redesign-8-gpu.md 3.3, step 5): a Direct3D 11
//! device on the app's adapter (its LUID, `Hello`), slots as shared textures
//! (`SHARED | SHARED_NTHANDLE`) whose NT handles are duplicated into the app, CEF's texture
//! opened by its handle inside the callback (`OpenSharedResource1`) and copied into a slot on
//! the GPU, the copy waited for by an event query (100 ms at most).

use super::Picture;
use crate::gpu::{GpuIdentity, SlotDesc};
use std::ffi::c_void;
use std::rc::Rc;
use std::time::{Duration, Instant};
use windows::core::{Interface, PCWSTR};
use windows::core::BOOL;
use windows::Win32::Foundation::{CloseHandle, HANDLE, HMODULE};
use windows::Win32::Graphics::Direct3D::{D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_UNKNOWN, D3D_FEATURE_LEVEL_10_1, D3D_FEATURE_LEVEL_11_0, D3D_FEATURE_LEVEL_11_1};
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT, DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_FORMAT_R8G8B8A8_UNORM, DXGI_SAMPLE_DESC};
use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIAdapter, IDXGIFactory1, IDXGIResource1, DXGI_ERROR_DEVICE_REMOVED, DXGI_ERROR_DEVICE_RESET, DXGI_SHARED_RESOURCE_READ, DXGI_SHARED_RESOURCE_WRITE};

/// What went wrong, and whether the device is gone (3.8).
#[derive(Debug)]
pub struct Fault { pub why: String, pub lost: bool }

impl Fault {
    fn new(why: impl Into<String>) -> Fault { Fault { why: why.into(), lost: false } }
    fn hr(what: &str, e: windows::core::Error) -> Fault {
        let lost = e.code() == DXGI_ERROR_DEVICE_REMOVED || e.code() == DXGI_ERROR_DEVICE_RESET;
        Fault { why: format!("{what}: {e}"), lost }
    }
}

/// The host's device on the app's adapter.
pub struct Gpu {
    dev: ID3D11Device1,
    ctx: ID3D11DeviceContext,
    /// Which adapter, in words (the mode's reason).
    pub words: String,
}

/// What a slot crosses with: nothing beside the message, its handle was duplicated into the
/// app and its value is in `SlotDesc::handle`.
pub type Handle = ();

/// A slot's (or the check's) message: the handle is already the app's.
pub fn send(ev: &crate::ipc::Ev, _: Handle) { crate::host::emit(ev); }

fn luid_of(l: windows::Win32::Foundation::LUID) -> u64 { ((l.HighPart as u32 as u64) << 32) | l.LowPart as u64 }

/// A device on the app's adapter: the one whose LUID the app named (0: the default one).
pub fn open(app: &GpuIdentity) -> Result<Rc<Gpu>, String> {
    let (adapter, words) = if app.adapter == 0 { (None, "the default adapter".to_string()) } else {
        let factory: IDXGIFactory1 = unsafe { CreateDXGIFactory1() }.map_err(|e| format!("no DXGI factory: {e}"))?;
        let mut found = None;
        for i in 0.. {
            let Ok(a) = (unsafe { factory.EnumAdapters1(i) }) else { break };
            let Ok(d) = (unsafe { a.GetDesc1() }) else { continue };
            if luid_of(d.AdapterLuid) == app.adapter {
                let name = String::from_utf16_lossy(&d.Description).trim_end_matches('\0').to_string();
                found = Some((a.cast::<IDXGIAdapter>().map_err(|e| format!("the adapter: {e}"))?, format!("{name} (LUID {:016x})", app.adapter)));
                break;
            }
        }
        let (a, w) = found.ok_or_else(|| format!("no adapter with the app's LUID {:016x}", app.adapter))?;
        (Some(a), w)
    };
    let mut dev: Option<ID3D11Device> = None;
    let mut ctx: Option<ID3D11DeviceContext> = None;
    // (With an adapter given, the driver type must be UNKNOWN.)
    let kind = if adapter.is_some() { D3D_DRIVER_TYPE_UNKNOWN } else { D3D_DRIVER_TYPE_HARDWARE };
    unsafe {
        D3D11CreateDevice(
            adapter.as_ref(), kind, HMODULE::default(), D3D11_CREATE_DEVICE_BGRA_SUPPORT,
            Some(&[D3D_FEATURE_LEVEL_11_1, D3D_FEATURE_LEVEL_11_0, D3D_FEATURE_LEVEL_10_1]),
            D3D11_SDK_VERSION, Some(&mut dev), None, Some(&mut ctx),
        ).map_err(|e| format!("no D3D11 device: {e}"))?;
    }
    let dev = dev.ok_or("no D3D11 device")?.cast::<ID3D11Device1>().map_err(|e| format!("no ID3D11Device1: {e}"))?;
    Ok(Rc::new(Gpu { dev, ctx: ctx.ok_or("no D3D11 context")?, words }))
}

fn format(bgra: bool) -> DXGI_FORMAT { if bgra { DXGI_FORMAT_B8G8R8A8_UNORM } else { DXGI_FORMAT_R8G8B8A8_UNORM } }

impl Gpu {
    /// Slots have one layout here (a plain texture): any answer will do.
    pub fn pick_layout(&self, _app: &[u64], _bgra: bool) -> Option<u64> { Some(0) }

    /// The device was removed (3.8)?
    fn removed(&self) -> Option<Fault> {
        unsafe { self.dev.GetDeviceRemovedReason() }.err().map(|e| Fault::hr("the device was removed", e))
    }

    /// Everything submitted so far done on the GPU: an event query, 100 ms at most (3.3).
    fn finish(&self, what: &str) -> Result<(), Fault> {
        let desc = D3D11_QUERY_DESC { Query: D3D11_QUERY_EVENT, MiscFlags: 0 };
        let mut q: Option<ID3D11Query> = None;
        unsafe { self.dev.CreateQuery(&desc, Some(&mut q)) }.map_err(|e| Fault::hr("an event query", e))?;
        let q = q.ok_or_else(|| Fault::new("no event query"))?;
        unsafe {
            self.ctx.End(&q);
            self.ctx.Flush();
        }
        let end = Instant::now() + Duration::from_millis(100);
        loop {
            // (S_FALSE, not done yet, is a success too: the event's BOOL says.)
            let mut done = BOOL(0);
            let r = unsafe { self.ctx.GetData(&q, Some(&mut done as *mut BOOL as *mut c_void), std::mem::size_of::<BOOL>() as u32, 0) };
            if let Err(e) = r { return Err(self.removed().unwrap_or_else(|| Fault::hr(what, e))); }
            if done.as_bool() { return Ok(()); }
            if Instant::now() >= end { return Err(self.removed().unwrap_or_else(|| Fault::new(format!("{what} did not end in 100 ms")))); }
            std::thread::yield_now();
        }
    }

    /// A slot of `w` x `h`, shared with an NT handle duplicated into the app.
    pub fn slot(self: &Rc<Self>, w: u32, h: u32, bgra: bool, _layout: u64) -> Result<(Slot, Handle), Fault> {
        let desc = D3D11_TEXTURE2D_DESC {
            Width: w, Height: h, MipLevels: 1, ArraySize: 1, Format: format(bgra),
            SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 }, Usage: D3D11_USAGE_DEFAULT,
            BindFlags: D3D11_BIND_SHADER_RESOURCE.0 as u32, CPUAccessFlags: 0,
            MiscFlags: (D3D11_RESOURCE_MISC_SHARED.0 | D3D11_RESOURCE_MISC_SHARED_NTHANDLE.0) as u32,
        };
        let mut tex: Option<ID3D11Texture2D> = None;
        unsafe { self.dev.CreateTexture2D(&desc, None, Some(&mut tex)) }.map_err(|e| Fault::hr("a slot", e))?;
        let tex = tex.ok_or_else(|| Fault::new("no slot texture"))?;
        let res: IDXGIResource1 = tex.cast().map_err(|e| Fault::hr("the slot's DXGI resource", e))?;
        let own = unsafe { res.CreateSharedHandle(None, (DXGI_SHARED_RESOURCE_READ | DXGI_SHARED_RESOURCE_WRITE).0, PCWSTR::null()) }.map_err(|e| Fault::hr("the slot's handle", e))?;
        let pid = super::with(|s| s.app_pid);
        let theirs = unsafe { crate::gpu::duplicate_into(pid, own.0) };
        unsafe { let _ = CloseHandle(own); }
        let handle = theirs.map_err(|e| Fault::new(format!("the slot's handle to the app: {e}")))?;
        let desc = SlotDesc { w, h, format: if bgra { "bgra" } else { "rgba" }.into(), stride: w * 4, offset: 0, modifier: 0, handle };
        Ok((Slot { desc, tex, gpu: self.clone() }, ()))
    }

    /// The check's slot (3.6): 64x64 of `probe_pixels`, written and done on the GPU.
    pub fn probe(self: &Rc<Self>, _app: &[u64]) -> Result<(Slot, Handle), Fault> {
        let side = crate::gpu::PROBE_SIDE;
        let (slot, h) = self.slot(side, side, true, 0)?;
        let px = crate::gpu::probe_pixels(side, side);
        unsafe { self.ctx.UpdateSubresource(&slot.tex, 0, None, px.as_ptr() as *const c_void, side * 4, 0) };
        self.finish("writing the check's slot")?;
        Ok((slot, h))
    }

    /// CEF's texture of this callback, opened on our device.
    pub fn import(self: &Rc<Self>, f: &CefFrame) -> Result<Imported, Fault> {
        if f.handle == 0 { return Err(Fault::new("a frame with no handle")); }
        let tex = unsafe { self.dev.OpenSharedResource1::<ID3D11Texture2D>(HANDLE(f.handle as *mut c_void)) }.map_err(|e| Fault::hr("OpenSharedResource1", e))?;
        let mut d = D3D11_TEXTURE2D_DESC::default();
        unsafe { tex.GetDesc(&mut d) };
        if d.Format != format(f.bgra) { return Err(Fault::new(format!("CEF's texture is in format {} for {}", d.Format.0, if f.bgra { "BGRA" } else { "RGBA" }))); }
        let (w, h) = f.size();
        let (x, y) = f.at();
        if x + w > d.Width || y + h > d.Height { return Err(Fault::new(format!("a picture of {w}x{h} at {x},{y} in a texture of {}x{}", d.Width, d.Height))); }
        Ok(Imported { tex })
    }

    /// `r` (x, y, w, h of the picture) from CEF's texture, the picture at `at` in it, into
    /// the same place in `dst`; done on the GPU before this returns.
    pub fn copy(&self, src: &Imported, at: (u32, u32), dst: &mut Slot, r: (u32, u32, u32, u32)) -> Result<(), Fault> {
        let (x, y, w, h) = r;
        if x + w > dst.desc.w || y + h > dst.desc.h { return Err(Fault::new(format!("a copy of {w}x{h} at {x},{y} into a slot of {}x{}", dst.desc.w, dst.desc.h))); }
        let b = D3D11_BOX { left: at.0 + x, top: at.1 + y, front: 0, right: at.0 + x + w, bottom: at.1 + y + h, back: 1 };
        unsafe { self.ctx.CopySubresourceRegion(&dst.tex, 0, x, y, 0, &src.tex, 0, Some(&b)) };
        self.finish("the copy into a slot")
    }
}

/// One slot: a shared texture of the host's.
pub struct Slot {
    pub desc: SlotDesc,
    tex: ID3D11Texture2D,
    gpu: Rc<Gpu>,
}

impl Slot {
    /// Made on this device (not one since replaced).
    pub fn of(&self, gpu: &Rc<Gpu>) -> bool { Rc::ptr_eq(&self.gpu, gpu) }
}

/// CEF's texture of one callback, opened.
pub struct Imported { tex: ID3D11Texture2D }

/// One frame of CEF's: its texture's handle (good for this callback only) and its picture.
pub struct CefFrame {
    pub handle: usize,
    pub pic: Picture,
    pub bgra: bool,
    pub damage: Option<(u32, u32, u32, u32)>,
}

impl CefFrame {
    pub fn size(&self) -> (u32, u32) { self.pic.size() }
    pub fn at(&self) -> (u32, u32) { self.pic.at() }
    pub fn scaled(&self) -> bool { self.pic.scaled() }
    /// CEF has finished drawing before it calls (3.3).
    pub fn wait(&self) -> Result<(), String> { Ok(()) }
    /// The import cache's key (not kept: see `lasting`).
    pub fn key(&self) -> (u64, u64, u32, u32, u64) { (self.handle as u64, 0, self.pic.coded.0, self.pic.coded.1, 0) }
    /// CEF's handle is only good for this callback: nothing opened from it is kept.
    pub fn lasting(&self) -> bool { false }
}

/// CEF's frame as it came.
pub fn parse(i: &cef::AcceleratedPaintInfo) -> Result<CefFrame, String> {
    let pic = super::picture(i)?;
    if pic.visible.2 <= 0 || pic.visible.3 <= 0 { return Err("a frame without its sizes".into()); }
    Ok(CefFrame { handle: i.shared_texture_handle as usize, bgra: pic.bgra, damage: pic.damage, pic })
}
