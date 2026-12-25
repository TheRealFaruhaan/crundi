//! The host's GPU path on macOS (docs/build/redesign-8-gpu.md 3.3, 3.4, step 6): a Metal
//! device (the one whose registry id the app named in `Hello`, else the system's default),
//! slots as IOSurfaces the host makes, each with a Metal texture on it, CEF's IOSurface taken
//! as a texture inside the callback (`newTextureWithDescriptor:iosurface:plane:`) and blitted
//! into a slot on the GPU, the blit waited for (100 ms at most). A slot's surface crosses to
//! the app as a mach port (`IOSurfaceCreateMachPort`) sent to the app's bootstrap service with
//! the slot's key (browser-link's mach.rs); its message then goes on the ordinary link.
//!
//! Retains: a `Surface` holds one retain of its IOSurface (released when it goes); a slot keeps
//! its own and the Metal texture on it, and `Handle` is one more, given to `send`. CEF's
//! surface is CEF's: the texture made on it (which retains it) lives for the callback only.

use super::Picture;
use crate::gpu::{GpuIdentity, SlotDesc};
use crate::ipc::Ev;
use crundi_browser_link::mach::Port;
use objc2::encode::{Encoding, RefEncode};
use objc2::msg_send;
use objc2::rc::Retained;
use objc2::runtime::ProtocolObject;
use objc2_foundation::NSError;
use objc2_metal::{
    MTLBlitCommandEncoder, MTLCommandBuffer, MTLCommandBufferError, MTLCommandBufferStatus, MTLCommandEncoder, MTLCommandQueue,
    MTLCopyAllDevices, MTLCreateSystemDefaultDevice, MTLDevice, MTLOrigin, MTLPixelFormat, MTLResourceOptions, MTLSize,
    MTLStorageMode, MTLTexture, MTLTextureDescriptor, MTLTextureUsage,
};
use std::ffi::c_void;
use std::ptr::NonNull;
use std::rc::Rc;
use std::time::{Duration, Instant};

/// What an `IOSurfaceRef` points at, named as the Objective-C runtime names it (the
/// `iosurface:` argument of `newTextureWithDescriptor:iosurface:plane:`).
#[repr(C)]
pub struct IOSurface { _p: [u8; 0] }

// SAFETY: IOSurfaceRef is `struct __IOSurface *`.
unsafe impl RefEncode for IOSurface {
    const ENCODING_REF: Encoding = Encoding::Pointer(&Encoding::Struct("__IOSurface", &[]));
}

#[link(name = "IOSurface", kind = "framework")]
unsafe extern "C" {
    static kIOSurfaceWidth: *const c_void;
    static kIOSurfaceHeight: *const c_void;
    static kIOSurfaceBytesPerElement: *const c_void;
    static kIOSurfaceBytesPerRow: *const c_void;
    static kIOSurfacePixelFormat: *const c_void;
    fn IOSurfaceCreate(properties: *const c_void) -> *mut IOSurface;
    fn IOSurfaceGetWidth(s: *const IOSurface) -> usize;
    fn IOSurfaceGetHeight(s: *const IOSurface) -> usize;
    fn IOSurfaceGetBytesPerRow(s: *const IOSurface) -> usize;
    fn IOSurfaceGetBytesPerElement(s: *const IOSurface) -> usize;
    fn IOSurfaceGetPixelFormat(s: *const IOSurface) -> u32;
    fn IOSurfaceAlignProperty(property: *const c_void, value: usize) -> usize;
    // A new send right for the surface, the caller's to deallocate (or to move in a message).
    fn IOSurfaceCreateMachPort(s: *const IOSurface) -> u32;
}

#[link(name = "CoreFoundation", kind = "framework")]
unsafe extern "C" {
    static kCFTypeDictionaryKeyCallBacks: u8;
    static kCFTypeDictionaryValueCallBacks: u8;
    fn CFDictionaryCreateMutable(allocator: *const c_void, capacity: isize, keys: *const c_void, values: *const c_void) -> *mut c_void;
    fn CFDictionarySetValue(dict: *mut c_void, key: *const c_void, value: *const c_void);
    fn CFNumberCreate(allocator: *const c_void, kind: isize, value: *const c_void) -> *const c_void;
    fn CFRetain(cf: *const c_void) -> *const c_void;
    fn CFRelease(cf: *const c_void);
}
/// kCFNumberSInt32Type.
const CF_SINT32: isize = 3;

/// The surfaces' pixel formats ('BGRA', 'RGBA').
const FOURCC_BGRA: u32 = 0x4247_5241;
const FOURCC_RGBA: u32 = 0x5247_4241;

fn fourcc(bgra: bool) -> u32 { if bgra { FOURCC_BGRA } else { FOURCC_RGBA } }

fn fourcc_words(v: u32) -> String { v.to_be_bytes().iter().map(|b| if b.is_ascii_graphic() { *b as char } else { '?' }).collect() }

fn pixel_format(bgra: bool) -> MTLPixelFormat { if bgra { MTLPixelFormat::BGRA8Unorm } else { MTLPixelFormat::RGBA8Unorm } }

/// What went wrong, and whether the device is gone (3.8).
#[derive(Debug)]
pub struct Fault { pub why: String, pub lost: bool }

impl Fault {
    fn new(why: impl Into<String>) -> Fault { Fault { why: why.into(), lost: false } }
}

/// An IOSurface held by one retain.
pub struct Surface(NonNull<IOSurface>);

/// `key` = `v` in the dictionary `d`, as a CFNumber.
unsafe fn set_number(d: *mut c_void, key: *const c_void, v: i32) {
    unsafe {
        let n = CFNumberCreate(std::ptr::null(), CF_SINT32, &v as *const i32 as *const c_void);
        if !n.is_null() {
            CFDictionarySetValue(d, key, n);
            CFRelease(n);
        }
    }
}

impl Surface {
    /// A new surface of `w` x `h`, 4 bytes a pixel in `bgra`'s order, rows as the GPU wants them.
    fn new(w: u32, h: u32, bgra: bool) -> Result<Surface, Fault> {
        unsafe {
            let d = CFDictionaryCreateMutable(std::ptr::null(), 0, &raw const kCFTypeDictionaryKeyCallBacks as *const c_void, &raw const kCFTypeDictionaryValueCallBacks as *const c_void);
            if d.is_null() { return Err(Fault::new("no dictionary for a slot's surface")); }
            let row = IOSurfaceAlignProperty(kIOSurfaceBytesPerRow, w as usize * 4);
            set_number(d, kIOSurfaceWidth, w as i32);
            set_number(d, kIOSurfaceHeight, h as i32);
            set_number(d, kIOSurfaceBytesPerElement, 4);
            set_number(d, kIOSurfaceBytesPerRow, row as i32);
            set_number(d, kIOSurfacePixelFormat, fourcc(bgra) as i32);
            let s = IOSurfaceCreate(d);
            CFRelease(d);
            NonNull::new(s).map(Surface).ok_or_else(|| Fault::new(format!("IOSurfaceCreate of {w}x{h} failed")))
        }
    }

    fn ptr(&self) -> *mut IOSurface { self.0.as_ptr() }

    /// Another retain of the same surface.
    fn retained(&self) -> Surface {
        unsafe { CFRetain(self.0.as_ptr() as *const c_void) };
        Surface(self.0)
    }
}

impl Drop for Surface {
    fn drop(&mut self) { unsafe { CFRelease(self.0.as_ptr() as *const c_void) }; }
}

/// The host's device.
pub struct Gpu {
    dev: Retained<ProtocolObject<dyn MTLDevice>>,
    queue: Retained<ProtocolObject<dyn MTLCommandQueue>>,
    /// Which device, in words (the mode's reason).
    pub words: String,
}

/// What a slot crosses with: its surface (a retain of its own), whose mach port `send` makes.
pub type Handle = Surface;

/// A slot's (or the check's) message: first its surface as a mach port to the app's service
/// (`Hello`'s `port`) under the slot's key, then the message on the link. A port that could
/// not go is said in the log; the app, finding none, answers as for any slot it cannot take.
pub fn send(ev: &Ev, h: Handle) {
    let key = match ev {
        Ev::Slot { id, epoch, slot, .. } => Some((*id, *epoch, *slot)),
        Ev::Probe { .. } => Some(crate::gpu::PROBE_KEY),
        _ => None,
    };
    if let Some(key) = key {
        if let Err(e) = send_port(&h, key) { eprintln!("[browser host] a slot's surface did not go to the app ({key:?}): {e}"); }
    }
    drop(h);
    crate::host::emit(ev);
}

fn send_port(h: &Surface, key: (u64, u32, u32)) -> Result<(), String> {
    let service = super::with(|s| s.port.clone());
    if service.is_empty() { return Err("the app named no mach service".into()); }
    let port = unsafe { IOSurfaceCreateMachPort(h.ptr()) };
    if port == 0 { return Err("IOSurfaceCreateMachPort gave no port".into()); }
    // SAFETY: a new send right of ours, moved with the message (or let go if it cannot be).
    crundi_browser_link::mach::send(&service, unsafe { Port::from_raw(port) }, key)
}

/// The device whose registry id the app named (0: the system's default).
pub fn open(app: &GpuIdentity) -> Result<Rc<Gpu>, String> {
    let dev = if app.adapter == 0 {
        MTLCreateSystemDefaultDevice().ok_or("no Metal device")?
    } else {
        MTLCopyAllDevices().iter().find(|d| d.registryID() == app.adapter).ok_or_else(|| format!("no Metal device with the app's registry id {:016x}", app.adapter))?
    };
    let queue = dev.newCommandQueue().ok_or("no Metal command queue")?;
    let words = format!("{} (registry id {:016x})", dev.name(), dev.registryID());
    Ok(Rc::new(Gpu { dev, queue, words }))
}

impl Gpu {
    /// Slots have one layout here (an IOSurface): any answer will do.
    pub fn pick_layout(&self, _app: &[u64], _bgra: bool) -> Option<u64> { Some(0) }

    /// A Metal texture of `w` x `h` on surface `s` (plane 0), on this device.
    fn texture_on(&self, s: *mut IOSurface, w: usize, h: usize, bgra: bool) -> Result<Retained<ProtocolObject<dyn MTLTexture>>, Fault> {
        let d = MTLTextureDescriptor::new();
        // SAFETY: sizes of a surface that exists, at most 16384 (checked by the callers).
        unsafe {
            d.setWidth(w);
            d.setHeight(h);
        }
        d.setPixelFormat(pixel_format(bgra));
        d.setUsage(MTLTextureUsage::ShaderRead);
        // (A texture on an IOSurface is Managed on macOS, as Dawn makes them.)
        d.setStorageMode(MTLStorageMode::Managed);
        // SAFETY: `s` is a live IOSurfaceRef (retained by the caller) and plane 0 exists; the
        // texture retains the surface. A `new…` method: the texture comes retained.
        let t: Option<Retained<ProtocolObject<dyn MTLTexture>>> = unsafe { msg_send![&*self.dev, newTextureWithDescriptor: &*d, iosurface: s, plane: 0usize] };
        t.ok_or_else(|| Fault::new(format!("no Metal texture of {w}x{h} on the surface")))
    }

    /// `cb` committed and run to its end on the GPU, 100 ms at most (3.3).
    fn finish(&self, cb: &ProtocolObject<dyn MTLCommandBuffer>, what: &str) -> Result<(), Fault> {
        cb.commit();
        let end = Instant::now() + Duration::from_millis(100);
        loop {
            let status = cb.status();
            if status == MTLCommandBufferStatus::Completed { return Ok(()); }
            if status == MTLCommandBufferStatus::Error {
                let error: Option<Retained<NSError>> = cb.error();
                let (code, words) = error.map(|e| (e.code(), e.localizedDescription().to_string())).unwrap_or((0, String::new()));
                let lost = code == MTLCommandBufferError::DeviceRemoved.0 as isize;
                return Err(Fault { why: format!("{what} failed: {words} (code {code})"), lost });
            }
            if Instant::now() >= end { return Err(Fault::new(format!("{what} did not end in 100 ms"))); }
            std::thread::yield_now();
        }
    }

    /// A slot of `w` x `h`: an IOSurface of the host's with a texture on it.
    pub fn slot(self: &Rc<Self>, w: u32, h: u32, bgra: bool, _layout: u64) -> Result<(Slot, Handle), Fault> {
        let surface = Surface::new(w, h, bgra)?;
        let tex = self.texture_on(surface.ptr(), w as usize, h as usize, bgra)?;
        let stride = unsafe { IOSurfaceGetBytesPerRow(surface.ptr()) } as u32;
        let desc = SlotDesc { w, h, format: if bgra { "bgra" } else { "rgba" }.into(), stride, offset: 0, modifier: 0, handle: 0 };
        let handle = surface.retained();
        Ok((Slot { desc, tex, _surface: surface, gpu: self.clone() }, handle))
    }

    /// The check's slot (3.6): 64x64 of `probe_pixels`, written on the GPU (a blit from a
    /// buffer, as frames are blitted) and done before this returns.
    pub fn probe(self: &Rc<Self>, _app: &[u64]) -> Result<(Slot, Handle), Fault> {
        let side = crate::gpu::PROBE_SIDE;
        let (slot, h) = self.slot(side, side, true, 0)?;
        let px = crate::gpu::probe_pixels(side, side);
        // SAFETY: `px` is side x side x 4 bytes, copied into the new buffer here.
        let buf = unsafe { self.dev.newBufferWithBytes_length_options(NonNull::from(&px[..]).cast(), px.len(), MTLResourceOptions::StorageModeShared) }
            .ok_or_else(|| Fault::new("no buffer for the check's picture"))?;
        let cb = self.queue.commandBuffer().ok_or_else(|| Fault::new("no command buffer"))?;
        let blit = cb.blitCommandEncoder().ok_or_else(|| Fault::new("no blit encoder"))?;
        let s = side as usize;
        // SAFETY: the buffer holds s x s x 4 bytes, the slot is s x s; the command buffer keeps
        // both alive until it is done.
        unsafe {
            blit.copyFromBuffer_sourceOffset_sourceBytesPerRow_sourceBytesPerImage_sourceSize_toTexture_destinationSlice_destinationLevel_destinationOrigin(
                &buf, 0, s * 4, s * s * 4, MTLSize { width: s, height: s, depth: 1 }, &slot.tex, 0, 0, MTLOrigin { x: 0, y: 0, z: 0 },
            );
        }
        blit.endEncoding();
        self.finish(&cb, "writing the check's slot")?;
        Ok((slot, h))
    }

    /// CEF's surface of this callback, as a texture on our device.
    pub fn import(self: &Rc<Self>, f: &CefFrame) -> Result<Imported, Fault> {
        let s = f.surface;
        if s.is_null() { return Err(Fault::new("a frame with no IOSurface")); }
        let (sw, sh, pf, bpe) = unsafe { (IOSurfaceGetWidth(s), IOSurfaceGetHeight(s), IOSurfaceGetPixelFormat(s), IOSurfaceGetBytesPerElement(s)) };
        if pf != fourcc(f.bgra) || bpe != 4 {
            return Err(Fault::new(format!("CEF's surface is in pixel format '{}' ({bpe} bytes) for {}", fourcc_words(pf), if f.bgra { "BGRA" } else { "RGBA" })));
        }
        let (w, h) = f.size();
        let (x, y) = f.at();
        if sw == 0 || sh == 0 || sw > 16384 || sh > 16384 || x as usize + w as usize > sw || y as usize + h as usize > sh {
            return Err(Fault::new(format!("a picture of {w}x{h} at {x},{y} in a surface of {sw}x{sh}")));
        }
        Ok(Imported { tex: self.texture_on(s, sw, sh, f.bgra)? })
    }

    /// `r` (x, y, w, h of the picture) from CEF's texture, the picture at `at` in it, into
    /// the same place in `dst`; done on the GPU before this returns.
    pub fn copy(&self, src: &Imported, at: (u32, u32), dst: &mut Slot, r: (u32, u32, u32, u32)) -> Result<(), Fault> {
        let (x, y, w, h) = r;
        if x + w > dst.desc.w || y + h > dst.desc.h { return Err(Fault::new(format!("a copy of {w}x{h} at {x},{y} into a slot of {}x{}", dst.desc.w, dst.desc.h))); }
        let (sx, sy) = ((at.0 + x) as usize, (at.1 + y) as usize);
        if sx + w as usize > src.tex.width() || sy + h as usize > src.tex.height() { return Err(Fault::new(format!("a copy of {w}x{h} from {sx},{sy} of CEF's {}x{}", src.tex.width(), src.tex.height()))); }
        if w == 0 || h == 0 { return Ok(()); }
        let cb = self.queue.commandBuffer().ok_or_else(|| Fault::new("no command buffer"))?;
        let blit = cb.blitCommandEncoder().ok_or_else(|| Fault::new("no blit encoder"))?;
        // SAFETY: both rectangles checked above, both textures of one pixel format; the command
        // buffer keeps them alive until it is done, which is waited for below.
        unsafe {
            blit.copyFromTexture_sourceSlice_sourceLevel_sourceOrigin_sourceSize_toTexture_destinationSlice_destinationLevel_destinationOrigin(
                &src.tex, 0, 0, MTLOrigin { x: sx, y: sy, z: 0 }, MTLSize { width: w as usize, height: h as usize, depth: 1 },
                &dst.tex, 0, 0, MTLOrigin { x: x as usize, y: y as usize, z: 0 },
            );
        }
        blit.endEncoding();
        self.finish(&cb, "the copy into a slot")
    }
}

/// One slot: an IOSurface of the host's and the texture on it.
pub struct Slot {
    pub desc: SlotDesc,
    tex: Retained<ProtocolObject<dyn MTLTexture>>,
    _surface: Surface,
    gpu: Rc<Gpu>,
}

impl Slot {
    /// Made on this device (not one since replaced).
    pub fn of(&self, gpu: &Rc<Gpu>) -> bool { Rc::ptr_eq(&self.gpu, gpu) }
}

/// CEF's surface of one callback, as a texture.
pub struct Imported { tex: Retained<ProtocolObject<dyn MTLTexture>> }

/// One frame of CEF's: its IOSurface (CEF's, good for this callback only) and its picture.
pub struct CefFrame {
    surface: *mut IOSurface,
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
    pub fn key(&self) -> (u64, u64, u32, u32, u64) { (self.surface as usize as u64, 0, self.pic.coded.0, self.pic.coded.1, 0) }
    /// CEF's surface is only CEF's during this callback: nothing made on it is kept.
    pub fn lasting(&self) -> bool { false }
}

/// CEF's frame as it came.
pub fn parse(i: &cef::AcceleratedPaintInfo) -> Result<CefFrame, String> {
    let mut pic = super::picture(i)?;
    let surface = i.shared_texture_io_surface as *mut IOSurface;
    if surface.is_null() { return Err("a frame with no IOSurface".into()); }
    let (sw, sh) = unsafe { (IOSurfaceGetWidth(surface) as u32, IOSurfaceGetHeight(surface) as u32) };
    if pic.coded == (0, 0) { pic.coded = (sw, sh); }
    // (A CEF that sends no sizes: the picture is the whole surface.)
    if pic.visible.2 <= 0 || pic.visible.3 <= 0 {
        pic.visible = (0, 0, sw as i32, sh as i32);
        pic.content = pic.visible;
    }
    Ok(CefFrame { surface, bgra: pic.bgra, damage: pic.damage, pic })
}
