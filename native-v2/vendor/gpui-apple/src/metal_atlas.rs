use anyhow::{Context as _, Result, ensure};
use etagere::BucketedAtlasAllocator;
use gpui::{
    AtlasBackend, AtlasKey, AtlasState, AtlasTextureId, AtlasTextureKind, AtlasTextureList,
    AtlasTile, Bounds, DevicePixels, PageFormat, PageTile, PlatformAtlas, Point, Size,
};
use objc2::{rc::Retained, runtime::ProtocolObject};
use objc2_metal::{
    MTLBlitCommandEncoder, MTLBuffer, MTLCommandBuffer, MTLCommandEncoder, MTLCommandQueue,
    MTLDevice, MTLOrigin, MTLPixelFormat, MTLRegion, MTLResourceOptions, MTLSize, MTLStorageMode,
    MTLTexture, MTLTextureDescriptor, MTLTextureUsage,
};
use parking_lot::Mutex;
use std::{borrow::Cow, ptr::NonNull};

// crundi patch (h): the browser host's slots on macOS are IOSurfaces (gpui's `PageSurface`),
// taken as Metal textures by `newTextureWithDescriptor:iosurface:plane:`, and copied by a blit
// whose completed handler gives the slot back.
#[cfg(target_os = "macos")]
use block2::RcBlock;
#[cfg(target_os = "macos")]
use objc2::{
    encode::{Encoding, RefEncode},
    msg_send,
};
#[cfg(target_os = "macos")]
use objc2_metal::MTLCommandBufferStatus;

/// crundi patch (h): what an `IOSurfaceRef` points at, named as the Objective-C runtime names
/// it (the `iosurface:` argument).
#[cfg(target_os = "macos")]
#[repr(C)]
struct IOSurface {
    _p: [u8; 0],
}

// SAFETY: IOSurfaceRef is `struct __IOSurface *`.
#[cfg(target_os = "macos")]
unsafe impl RefEncode for IOSurface {
    const ENCODING_REF: Encoding = Encoding::Pointer(&Encoding::Struct("__IOSurface", &[]));
}

#[cfg(target_os = "macos")]
#[link(name = "IOSurface", kind = "framework")]
unsafe extern "C" {
    fn IOSurfaceGetWidth(surface: *const IOSurface) -> usize;
    fn IOSurfaceGetHeight(surface: *const IOSurface) -> usize;
    fn IOSurfaceGetBytesPerElement(surface: *const IOSurface) -> usize;
    fn IOSurfaceGetPixelFormat(surface: *const IOSurface) -> u32;
}

/// crundi patch (h): the slots' pixel formats ('BGRA', 'RGBA').
#[cfg(target_os = "macos")]
const FOURCC_BGRA: u32 = 0x4247_5241;
#[cfg(target_os = "macos")]
const FOURCC_RGBA: u32 = 0x5247_4241;

pub struct MetalAtlas(Mutex<AtlasState<MetalAtlasTextures>>);

impl MetalAtlas {
    pub(crate) fn new(
        device: Retained<ProtocolObject<dyn MTLDevice>>,
        supports_shared_storage: bool,
    ) -> Self {
        MetalAtlas(Mutex::new(AtlasState::new(MetalAtlasTextures {
            device,
            supports_shared_storage,
            monochrome_textures: AtlasTextureList::default(),
            polychrome_textures: AtlasTextureList::default(),
            page_writes: Vec::new(),
            page_generations: Default::default(),
            next_page_generation: 0,
            readback_queue: None,
            #[cfg(target_os = "macos")]
            slots: Default::default(),
            #[cfg(target_os = "macos")]
            next_slot: 1,
        })))
    }

    /// crundi patch (h): the page textures' waiting writes, as blits at the start of the
    /// frame's command buffer (before its render pass), so a texture the GPU may still be
    /// reading is never changed under it (no `replaceRegion` for pages).
    pub(crate) fn encode_page_writes(&self, command_buffer: &ProtocolObject<dyn MTLCommandBuffer>) {
        let writes = std::mem::take(&mut self.0.lock().backend.page_writes);
        if writes.is_empty() {
            return;
        }
        let Some(blit) = command_buffer.blitCommandEncoder() else {
            log::error!("no blit encoder for {} page writes", writes.len());
            return;
        };
        for w in &writes {
            // SAFETY: the buffer holds `bytes_per_row` x height bytes (made for this write);
            // both stay alive with the command buffer, which retains them.
            unsafe {
                blit.copyFromBuffer_sourceOffset_sourceBytesPerRow_sourceBytesPerImage_sourceSize_toTexture_destinationSlice_destinationLevel_destinationOrigin(
                    &w.buffer,
                    0,
                    w.bytes_per_row,
                    w.bytes_per_row * w.size.height,
                    w.size,
                    &w.texture,
                    0,
                    0,
                    w.origin,
                );
            }
        }
        blit.endEncoding();
    }

    /// Returns the GPU texture backing `id`, or `None` once every tile in it
    /// has been removed. A scene can still reference such a texture when a
    /// cached view replays a paint from before the image was dropped, so
    /// callers must skip those sprites rather than assume the texture exists.
    pub(crate) fn metal_texture(
        &self,
        id: AtlasTextureId,
    ) -> Option<Retained<ProtocolObject<dyn MTLTexture>>> {
        Some(self.0.lock().backend.texture(id)?.metal_texture.clone())
    }
}

struct MetalAtlasTextures {
    device: Retained<ProtocolObject<dyn MTLDevice>>,
    supports_shared_storage: bool,
    monochrome_textures: AtlasTextureList<MetalAtlasTexture>,
    polychrome_textures: AtlasTextureList<MetalAtlasTexture>,
    // crundi patch (h): page textures' writes not yet encoded, each live page texture's
    // generation by its polychrome index, the next one, and a queue for readbacks and the
    // slots' copies; the browser host's slots taken here, and the next one's number.
    page_writes: Vec<PageWrite>,
    page_generations: std::collections::HashMap<u32, u64>,
    next_page_generation: u64,
    readback_queue: Option<Retained<ProtocolObject<dyn MTLCommandQueue>>>,
    #[cfg(target_os = "macos")]
    slots: std::collections::HashMap<u64, PageSlotTexture>,
    #[cfg(target_os = "macos")]
    next_slot: u64,
}

/// crundi patch (h): a slot of the browser host's: a texture on its IOSurface, the surface
/// held as long as the texture is.
#[cfg(target_os = "macos")]
struct PageSlotTexture {
    texture: Retained<ProtocolObject<dyn MTLTexture>>,
    width: u32,
    height: u32,
    format: PageFormat,
    _surface: gpui::PageSurface,
}

/// crundi patch (h): one rectangle for a page texture, in a shared buffer of its own.
struct PageWrite {
    buffer: Retained<ProtocolObject<dyn MTLBuffer>>,
    texture: Retained<ProtocolObject<dyn MTLTexture>>,
    origin: MTLOrigin,
    size: MTLSize,
    bytes_per_row: usize,
}

impl PlatformAtlas for MetalAtlas {
    fn get_or_insert_with<'a>(
        &self,
        key: AtlasKey,
        build: &mut dyn FnMut() -> Result<Option<(Size<DevicePixels>, Cow<'a, [u8]>)>>,
    ) -> Result<Option<AtlasTile>> {
        self.0.lock().get_or_insert_with(key, build)
    }

    fn remove(&self, key: &AtlasKey) {
        self.0.lock().remove(key);
    }

    // crundi patch (h): page textures (gpui's page_texture.rs). A BGRA texture of its own in
    // the polychrome list, drawn as any image; written through a shared buffer and a blit.
    fn new_page_texture(&self, size: Size<DevicePixels>) -> Result<Option<PageTile>> {
        self.0.lock().backend.push_page_texture(size, PageFormat::Bgra).map(Some)
    }

    // crundi patch (h): a page texture in a slot's byte order (a blit copies it as it is).
    fn new_page_texture_as(&self, size: Size<DevicePixels>, format: PageFormat) -> Result<Option<PageTile>> {
        self.0.lock().backend.push_page_texture(size, format).map(Some)
    }

    fn write_page_texture(
        &self,
        page: &PageTile,
        rect: Bounds<DevicePixels>,
        stride: usize,
        bytes: &[u8],
        format: PageFormat,
    ) -> Result<bool> {
        let mut lock = self.0.lock();
        let b = &mut lock.backend;
        let Some(texture) = b.page(page).map(|t| t.metal_texture.clone()) else { return Ok(false) };
        let (x, y) = (rect.origin.x.0 as usize, rect.origin.y.0 as usize);
        let (w, h) = (rect.size.width.0 as usize, rect.size.height.0 as usize);
        let start = y * stride + x * 4;
        let mut data = Vec::with_capacity(w * h * 4);
        // (Into the texture's own byte order: an RGBA one is a slot's.)
        let swap = (format == PageFormat::Rgba) != (texture.pixelFormat() == MTLPixelFormat::RGBA8Unorm);
        for r in 0..h {
            let row = &bytes[start + r * stride..start + r * stride + w * 4];
            if swap {
                for px in row.chunks_exact(4) {
                    data.extend_from_slice(&[px[2], px[1], px[0], px[3]]);
                }
            } else {
                data.extend_from_slice(row);
            }
        }
        // SAFETY: `data` is w x h x 4 bytes and is copied into the new buffer here.
        let buffer = unsafe {
            b.device.newBufferWithBytes_length_options(
                NonNull::from(&data[..]).cast(),
                data.len(),
                MTLResourceOptions::StorageModeShared,
            )
        }
        .context("a buffer for a page write")?;
        b.page_writes.push(PageWrite {
            buffer,
            texture,
            origin: MTLOrigin {
                x: page.tile.bounds.origin.x.0 as usize + x,
                y: page.tile.bounds.origin.y.0 as usize + y,
                z: 0,
            },
            size: MTLSize { width: w, height: h, depth: 1 },
            bytes_per_row: w * 4,
        });
        Ok(true)
    }

    fn drop_page_texture(&self, page: &PageTile) {
        let mut lock = self.0.lock();
        if lock.backend.page(page).is_some() {
            let b = &mut lock.backend;
            b.page_generations.remove(&page.tile.texture_id.index);
            if let Some(t) = b.texture(page.tile.texture_id).map(|t| t.metal_texture.clone()) {
                b.page_writes.retain(|w| !std::ptr::eq(&*w.texture, &*t));
            }
            AtlasBackend::remove(&mut lock.backend, page.tile);
        }
    }

    fn page_texture_live(&self, page: &PageTile) -> bool {
        self.0.lock().backend.page(page).is_some()
    }

    fn read_page_texture(&self, page: &PageTile) -> Result<Option<Vec<u8>>> {
        let mut lock = self.0.lock();
        let b = &mut lock.backend;
        let Some(texture) = b.page(page).map(|t| t.metal_texture.clone()) else { return Ok(None) };
        if b.readback_queue.is_none() {
            b.readback_queue = b.device.newCommandQueue();
        }
        let queue = b.readback_queue.clone().context("a queue for a page readback")?;
        let (w, h) = (page.tile.bounds.size.width.0 as usize, page.tile.bounds.size.height.0 as usize);
        let buffer = b
            .device
            .newBufferWithLength_options(w * h * 4, MTLResourceOptions::StorageModeShared)
            .context("a buffer for a page readback")?;
        let command_buffer = queue.commandBuffer().context("a command buffer for a page readback")?;
        // Writes not drawn yet go first, so the picture read is the newest.
        let writes = std::mem::take(&mut b.page_writes);
        drop(lock);
        let blit = command_buffer.blitCommandEncoder().context("a blit encoder for a page readback")?;
        // SAFETY: the buffer holds w x h x 4 bytes; everything stays alive until the wait below.
        unsafe {
            for wr in &writes {
                blit.copyFromBuffer_sourceOffset_sourceBytesPerRow_sourceBytesPerImage_sourceSize_toTexture_destinationSlice_destinationLevel_destinationOrigin(
                    &wr.buffer, 0, wr.bytes_per_row, wr.bytes_per_row * wr.size.height, wr.size, &wr.texture, 0, 0, wr.origin,
                );
            }
            blit.copyFromTexture_sourceSlice_sourceLevel_sourceOrigin_sourceSize_toBuffer_destinationOffset_destinationBytesPerRow_destinationBytesPerImage(
                &texture,
                0,
                0,
                MTLOrigin { x: page.tile.bounds.origin.x.0 as usize, y: page.tile.bounds.origin.y.0 as usize, z: 0 },
                MTLSize { width: w, height: h, depth: 1 },
                &buffer,
                0,
                w * 4,
                w * h * 4,
            );
        }
        blit.endEncoding();
        command_buffer.commit();
        command_buffer.waitUntilCompleted();
        // SAFETY: a shared buffer of w x h x 4 bytes, the GPU done with it.
        let mut out = unsafe { std::slice::from_raw_parts(buffer.contents().as_ptr() as *const u8, w * h * 4).to_vec() };
        // (Always BGRA out: an RGBA page texture, a slot's copy, is swapped.)
        if texture.pixelFormat() == MTLPixelFormat::RGBA8Unorm {
            for px in out.chunks_exact_mut(4) {
                px.swap(0, 2);
            }
        }
        Ok(Some(out))
    }

    // crundi patch (h): the GPU path on macOS (step 6): this device's registry id, the host's
    // slots taken as textures on their IOSurfaces, and the copy into a page texture on the GPU.
    #[cfg(target_os = "macos")]
    fn page_gpu(&self) -> Option<gpui::GpuIdentity> {
        let lock = self.0.lock();
        let device = &lock.backend.device;
        let id = device.registryID();
        Some(gpui::GpuIdentity {
            render_node: String::new(),
            // (With the system's version: Metal's driver comes with it, so the check's crash
            // guard starts again after an update.)
            driver: format!(
                "{} (registry id {id:016x}), {}",
                device.name(),
                objc2_foundation::NSProcessInfo::processInfo().operatingSystemVersionString()
            ),
            modifiers: Vec::new(),
            adapter: id,
        })
    }

    #[cfg(target_os = "macos")]
    fn import_page_slot(&self, desc: &gpui::PageSlotDesc, handle: gpui::PageSlotHandle) -> Result<Option<gpui::PageSlot>> {
        let mut lock = self.0.lock();
        let b = &mut lock.backend;
        ensure!(
            desc.width > 0 && desc.height > 0 && desc.width <= 16384 && desc.height <= 16384,
            "a slot of {}x{}",
            desc.width,
            desc.height
        );
        let surface = handle.as_ptr() as *mut IOSurface;
        // SAFETY: `handle` holds the surface (one retain) for as long as this.
        let (width, height, pixel_format, bytes) = unsafe {
            (
                IOSurfaceGetWidth(surface),
                IOSurfaceGetHeight(surface),
                IOSurfaceGetPixelFormat(surface),
                IOSurfaceGetBytesPerElement(surface),
            )
        };
        let want = if desc.format == PageFormat::Rgba { FOURCC_RGBA } else { FOURCC_BGRA };
        ensure!(
            pixel_format == want && bytes == 4,
            "the slot's surface is in pixel format {pixel_format:08x} ({bytes} bytes) for {:?}",
            desc.format
        );
        ensure!(
            width >= desc.width as usize && height >= desc.height as usize && width <= 16384 && height <= 16384,
            "the slot's surface is {width}x{height}, said to be {}x{}",
            desc.width,
            desc.height
        );
        let descriptor = MTLTextureDescriptor::new();
        // SAFETY: both sizes checked above.
        unsafe {
            descriptor.setWidth(width);
            descriptor.setHeight(height);
        }
        descriptor.setPixelFormat(if desc.format == PageFormat::Rgba { MTLPixelFormat::RGBA8Unorm } else { MTLPixelFormat::BGRA8Unorm });
        descriptor.setUsage(MTLTextureUsage::ShaderRead);
        // (A texture on an IOSurface is Managed on macOS.)
        descriptor.setStorageMode(MTLStorageMode::Managed);
        // SAFETY: a live IOSurfaceRef with plane 0, of the descriptor's size and format; the
        // texture retains the surface. A `new…` method: the texture comes retained.
        let texture: Option<Retained<ProtocolObject<dyn MTLTexture>>> =
            unsafe { msg_send![&*b.device, newTextureWithDescriptor: &*descriptor, iosurface: surface, plane: 0usize] };
        let texture = texture.context("no Metal texture on the slot's surface")?;
        let id = b.next_slot;
        b.next_slot += 1;
        b.slots.insert(id, PageSlotTexture { texture, width: desc.width, height: desc.height, format: desc.format, _surface: handle });
        Ok(Some(gpui::PageSlot(id)))
    }

    #[cfg(target_os = "macos")]
    fn drop_page_slot(&self, slot: gpui::PageSlot) {
        // (A copy already committed keeps the texture alive: its command buffer retains it.)
        self.0.lock().backend.slots.remove(&slot.0);
    }

    #[cfg(target_os = "macos")]
    fn page_slot_live(&self, slot: gpui::PageSlot) -> bool {
        self.0.lock().backend.slots.contains_key(&slot.0)
    }

    #[cfg(target_os = "macos")]
    fn copy_page_slot(&self, page: &PageTile, slot: gpui::PageSlot, rect: Bounds<DevicePixels>, done: gpui::PageCopyDone) -> Result<bool> {
        let mut lock = self.0.lock();
        let b = &mut lock.backend;
        let (Some(texture), Some(s)) = (b.page(page).map(|t| t.metal_texture.clone()), b.slots.get(&slot.0)) else { return Ok(false) };
        let source = s.texture.clone();
        let (x, y, w, h) = (rect.origin.x.0, rect.origin.y.0, rect.size.width.0, rect.size.height.0);
        ensure!(x >= 0 && y >= 0 && w > 0 && h > 0, "a copy of {w}x{h} at {x},{y}");
        let (x, y, w, h) = (x as u32, y as u32, w as u32, h as u32);
        let (pw, ph) = (page.tile.bounds.size.width.0 as u32, page.tile.bounds.size.height.0 as u32);
        ensure!(
            x + w <= s.width && y + h <= s.height && x + w <= pw && y + h <= ph,
            "a copy of {w}x{h} at {x},{y} (slot {}x{}, page {pw}x{ph})",
            s.width,
            s.height
        );
        let page_format = if texture.pixelFormat() == MTLPixelFormat::RGBA8Unorm { PageFormat::Rgba } else { PageFormat::Bgra };
        ensure!(page_format == s.format, "a {:?} slot into a {:?} page texture", s.format, page_format);
        if b.readback_queue.is_none() {
            b.readback_queue = b.device.newCommandQueue();
        }
        let queue = b.readback_queue.clone().context("a queue for a slot's copy")?;
        let command_buffer = queue.commandBuffer().context("a command buffer for a slot's copy")?;
        let blit = command_buffer.blitCommandEncoder().context("a blit encoder for a slot's copy")?;
        // This texture's writes not drawn yet go first, so the copy lands over them, not under.
        let (writes, rest): (Vec<PageWrite>, Vec<PageWrite>) =
            std::mem::take(&mut b.page_writes).into_iter().partition(|w| std::ptr::eq(&*w.texture, &*texture));
        b.page_writes = rest;
        let origin = (page.tile.bounds.origin.x.0 as usize, page.tile.bounds.origin.y.0 as usize);
        drop(lock);
        // SAFETY: the rectangle is inside both textures (checked above), of one pixel format;
        // the command buffer retains the buffers and textures until it is done.
        unsafe {
            for wr in &writes {
                blit.copyFromBuffer_sourceOffset_sourceBytesPerRow_sourceBytesPerImage_sourceSize_toTexture_destinationSlice_destinationLevel_destinationOrigin(
                    &wr.buffer, 0, wr.bytes_per_row, wr.bytes_per_row * wr.size.height, wr.size, &wr.texture, 0, 0, wr.origin,
                );
            }
            blit.copyFromTexture_sourceSlice_sourceLevel_sourceOrigin_sourceSize_toTexture_destinationSlice_destinationLevel_destinationOrigin(
                &source,
                0,
                0,
                MTLOrigin { x: x as usize, y: y as usize, z: 0 },
                MTLSize { width: w as usize, height: h as usize, depth: 1 },
                &texture,
                0,
                0,
                MTLOrigin { x: origin.0 + x as usize, y: origin.1 + y as usize, z: 0 },
            );
        }
        blit.endEncoding();
        // The slot may go back to the host once the GPU has read it: the completed handler.
        let done = std::cell::Cell::new(Some(done));
        let block = RcBlock::new(move |finished: NonNull<ProtocolObject<dyn MTLCommandBuffer>>| {
            if let Some(done) = done.take() {
                // SAFETY: Metal passes the command buffer that has completed.
                done(unsafe { finished.as_ref() }.status() == MTLCommandBufferStatus::Completed);
            }
        });
        // SAFETY: Metal copies the live block and calls it once, when the copy has completed.
        unsafe { command_buffer.addCompletedHandler(RcBlock::as_ptr(&block)) };
        command_buffer.commit();
        // Done before the next frame's draw (on the renderer's queue) reads the page texture:
        // waited for here, a blit well under a millisecond, 100 ms at most.
        let end = std::time::Instant::now() + std::time::Duration::from_millis(100);
        loop {
            let status = command_buffer.status();
            if status == MTLCommandBufferStatus::Completed || status == MTLCommandBufferStatus::Error {
                break;
            }
            if std::time::Instant::now() >= end {
                log::warn!("a page slot's copy did not end in 100 ms");
                break;
            }
            std::thread::yield_now();
        }
        Ok(true)
    }
}

impl AtlasBackend for MetalAtlasTextures {
    fn insert(
        &mut self,
        kind: AtlasTextureKind,
        size: Size<DevicePixels>,
        bytes: &[u8],
    ) -> Result<AtlasTile> {
        let upload = AtlasUpload::new(kind, size, bytes)?;
        let tile = self.allocate(size, kind)?;
        let texture = self
            .texture(tile.texture_id)
            .context("looking up allocated atlas texture")?;
        texture.upload(tile.bounds.origin, &upload)?;
        Ok(tile)
    }

    fn remove(&mut self, tile: AtlasTile) {
        let id = tile.texture_id;

        let textures = match id.kind {
            AtlasTextureKind::Monochrome => &mut self.monochrome_textures,
            AtlasTextureKind::Polychrome => &mut self.polychrome_textures,
            AtlasTextureKind::Subpixel => unreachable!(),
        };

        let Some(texture_slot) = textures
            .textures
            .iter_mut()
            .find(|texture| texture.as_ref().is_some_and(|v| v.id == id))
        else {
            return;
        };

        if let Some(mut texture) = texture_slot.take() {
            texture.allocator.deallocate(tile.tile_id.into());
            texture.decrement_ref_count();
            if texture.is_unreferenced() {
                textures.free_list.push(id.index as usize);
            } else {
                *texture_slot = Some(texture);
            }
        }
    }
}

impl MetalAtlasTextures {
    fn allocate(
        &mut self,
        size: Size<DevicePixels>,
        texture_kind: AtlasTextureKind,
    ) -> Result<AtlasTile> {
        {
            let textures = match texture_kind {
                AtlasTextureKind::Monochrome => &mut self.monochrome_textures,
                AtlasTextureKind::Polychrome => &mut self.polychrome_textures,
                AtlasTextureKind::Subpixel => unreachable!(),
            };

            if let Some(tile) = textures
                .iter_mut()
                .rev()
                .find_map(|texture| texture.allocate(size))
            {
                return Ok(tile);
            }
        }

        let texture = self.push_texture(size, texture_kind)?;
        texture.allocate(size).context("allocating atlas tile")
    }

    fn push_texture(
        &mut self,
        min_size: Size<DevicePixels>,
        kind: AtlasTextureKind,
    ) -> Result<&mut MetalAtlasTexture> {
        const DEFAULT_ATLAS_SIZE: Size<DevicePixels> = Size {
            width: DevicePixels(1024),
            height: DevicePixels(1024),
        };
        // Max texture size on all modern Apple GPUs. Anything bigger than that crashes in validateWithDevice.
        const MAX_ATLAS_SIZE: Size<DevicePixels> = Size {
            width: DevicePixels(16384),
            height: DevicePixels(16384),
        };
        let size = min_size.min(&MAX_ATLAS_SIZE).max(&DEFAULT_ATLAS_SIZE);
        let texture_descriptor = MTLTextureDescriptor::new();
        // SAFETY: Both dimensions are clamped to the existing 1024..=16384 atlas size limits.
        unsafe {
            texture_descriptor.setWidth(size.width.0 as usize);
            texture_descriptor.setHeight(size.height.0 as usize);
        }
        let pixel_format;
        let usage;
        match kind {
            AtlasTextureKind::Monochrome => {
                pixel_format = MTLPixelFormat::A8Unorm;
                usage = MTLTextureUsage::ShaderRead;
            }
            AtlasTextureKind::Polychrome => {
                pixel_format = MTLPixelFormat::BGRA8Unorm;
                usage = MTLTextureUsage::ShaderRead;
            }
            AtlasTextureKind::Subpixel => unreachable!(),
        }
        texture_descriptor.setPixelFormat(pixel_format);
        texture_descriptor.setUsage(usage);
        // Shared memory mode can be used only on Apple GPU families
        // https://developer.apple.com/documentation/metal/mtlresourceoptions/storagemodeshared
        texture_descriptor.setStorageMode(if self.supports_shared_storage {
            MTLStorageMode::Shared
        } else {
            MTLStorageMode::Managed
        });
        let metal_texture = self
            .device
            .newTextureWithDescriptor(&texture_descriptor)
            .context("allocating atlas texture")?;

        let texture_list = match kind {
            AtlasTextureKind::Monochrome => &mut self.monochrome_textures,
            AtlasTextureKind::Polychrome => &mut self.polychrome_textures,
            AtlasTextureKind::Subpixel => unreachable!(),
        };

        let index = texture_list.free_list.pop().unwrap_or_else(|| {
            let index = texture_list.textures.len();
            texture_list.textures.push(None);
            index
        });

        let atlas_texture = MetalAtlasTexture {
            id: AtlasTextureId {
                index: index as u32,
                kind,
            },
            allocator: etagere::BucketedAtlasAllocator::new(size_to_etagere(size)),
            metal_texture,
            live_atlas_keys: 0,
        };

        Ok(texture_list.textures[index].insert(atlas_texture))
    }

    // crundi patch (h): a page texture, of exactly its size and filled by one tile, so no
    // image is ever placed in it, in `format` (BGRA; RGBA for an RGBA slot's copies).
    // Private: only blits write it.
    fn push_page_texture(&mut self, size: Size<DevicePixels>, format: PageFormat) -> Result<PageTile> {
        ensure!(
            size.width.0 > 0 && size.height.0 > 0 && size.width.0 <= 16384 && size.height.0 <= 16384,
            "a page texture of {}x{} does not fit",
            size.width.0,
            size.height.0
        );
        let descriptor = MTLTextureDescriptor::new();
        // SAFETY: both dimensions checked above.
        unsafe {
            descriptor.setWidth(size.width.0 as usize);
            descriptor.setHeight(size.height.0 as usize);
        }
        descriptor.setPixelFormat(if format == PageFormat::Rgba { MTLPixelFormat::RGBA8Unorm } else { MTLPixelFormat::BGRA8Unorm });
        descriptor.setUsage(MTLTextureUsage::ShaderRead);
        descriptor.setStorageMode(MTLStorageMode::Private);
        let metal_texture = self.device.newTextureWithDescriptor(&descriptor).context("allocating a page texture")?;
        let kind = AtlasTextureKind::Polychrome;
        let list = &mut self.polychrome_textures;
        let index = list.free_list.pop().unwrap_or_else(|| {
            list.textures.push(None);
            list.textures.len() - 1
        });
        let texture = list.textures[index].insert(MetalAtlasTexture {
            id: AtlasTextureId { index: index as u32, kind },
            allocator: etagere::BucketedAtlasAllocator::new(size_to_etagere(size)),
            metal_texture,
            live_atlas_keys: 0,
        });
        let tile = texture.allocate(size).context("allocating a page texture's tile")?;
        let generation = self.next_page_generation;
        self.next_page_generation += 1;
        self.page_generations.insert(index as u32, generation);
        Ok(PageTile { tile, generation })
    }

    /// crundi patch (h): the page texture `page` names, if it is still the one made for it.
    fn page(&self, page: &PageTile) -> Option<&MetalAtlasTexture> {
        (self.page_generations.get(&page.tile.texture_id.index) == Some(&page.generation))
            .then(|| self.texture(page.tile.texture_id))
            .flatten()
    }

    fn texture(&self, id: AtlasTextureId) -> Option<&MetalAtlasTexture> {
        let textures = match id.kind {
            AtlasTextureKind::Monochrome => &self.monochrome_textures,
            AtlasTextureKind::Polychrome => &self.polychrome_textures,
            AtlasTextureKind::Subpixel => unreachable!(),
        };
        textures.textures.get(id.index as usize)?.as_ref()
    }
}

struct MetalAtlasTexture {
    id: AtlasTextureId,
    allocator: BucketedAtlasAllocator,
    metal_texture: Retained<ProtocolObject<dyn MTLTexture>>,
    live_atlas_keys: u32,
}

impl MetalAtlasTexture {
    fn allocate(&mut self, size: Size<DevicePixels>) -> Option<AtlasTile> {
        let allocation = self.allocator.allocate(size_to_etagere(size))?;
        let tile = AtlasTile {
            texture_id: self.id,
            tile_id: allocation.id.into(),
            bounds: Bounds {
                origin: point_from_etagere(allocation.rectangle.min),
                size,
            },
            padding: 0,
        };
        self.live_atlas_keys += 1;
        Some(tile)
    }

    fn upload(&self, origin: Point<DevicePixels>, upload: &AtlasUpload<'_>) -> Result<()> {
        ensure!(
            self.id.kind == upload.kind,
            "atlas upload kind does not match texture"
        );
        ensure!(
            origin.x.0 >= 0
                && origin.y.0 >= 0
                && (origin.x.0 as usize)
                    .checked_add(upload.size.width.0 as usize)
                    .is_some_and(|end| end <= self.metal_texture.width())
                && (origin.y.0 as usize)
                    .checked_add(upload.size.height.0 as usize)
                    .is_some_and(|end| end <= self.metal_texture.height()),
            "atlas upload is outside texture bounds"
        );
        let region = MTLRegion {
            origin: MTLOrigin {
                x: origin.x.0 as usize,
                y: origin.y.0 as usize,
                z: 0,
            },
            size: MTLSize {
                width: upload.size.width.0 as usize,
                height: upload.size.height.0 as usize,
                depth: 1,
            },
        };
        // SAFETY: Validated bytes cover every row of the checked region in this CPU-accessible texture.
        // The borrowed bytes remain live for the copy; GPU ordering is a separate caller requirement.
        unsafe {
            self.metal_texture
                .replaceRegion_mipmapLevel_withBytes_bytesPerRow(
                    region,
                    0,
                    NonNull::from(upload.bytes).cast(),
                    upload.bytes_per_row,
                );
        }
        Ok(())
    }

    fn decrement_ref_count(&mut self) {
        self.live_atlas_keys -= 1;
    }

    fn is_unreferenced(&mut self) -> bool {
        self.live_atlas_keys == 0
    }
}

struct AtlasUpload<'a> {
    kind: AtlasTextureKind,
    size: Size<DevicePixels>,
    bytes: &'a [u8],
    bytes_per_row: usize,
}

impl<'a> AtlasUpload<'a> {
    fn new(kind: AtlasTextureKind, size: Size<DevicePixels>, bytes: &'a [u8]) -> Result<Self> {
        ensure!(
            size.width.0 > 0 && size.height.0 > 0,
            "atlas dimensions must be positive"
        );
        let bytes_per_pixel = match kind {
            AtlasTextureKind::Monochrome => 1,
            AtlasTextureKind::Polychrome => 4,
            AtlasTextureKind::Subpixel => unreachable!(),
        };
        let bytes_per_row = (size.width.0 as usize)
            .checked_mul(bytes_per_pixel)
            .context("calculating atlas row byte count")?;
        let byte_count = bytes_per_row
            .checked_mul(size.height.0 as usize)
            .context("calculating atlas byte count")?;
        ensure!(
            bytes.len() >= byte_count,
            "atlas upload byte length is {}, expected at least {byte_count}",
            bytes.len()
        );
        Ok(Self {
            kind,
            size,
            bytes,
            bytes_per_row,
        })
    }
}

fn size_to_etagere(size: Size<DevicePixels>) -> etagere::Size {
    etagere::Size::new(size.width.into(), size.height.into())
}

fn point_from_etagere(value: etagere::Point) -> Point<DevicePixels> {
    Point {
        x: DevicePixels::from(value.x),
        y: DevicePixels::from(value.y),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use gpui::{PlatformAtlas, point, size};
    use objc2_metal::{MTLCreateSystemDefaultDevice, MTLGPUFamily};
    use std::borrow::Cow;

    #[test]
    fn test_remove_clears_stale_keys_from_tiles_by_key() {
        let Some(atlas) = create_atlas() else {
            return;
        };

        let small = Size {
            width: DevicePixels(64),
            height: DevicePixels(64),
        };

        let key_a = make_image_key(1, 0);
        let key_b = make_image_key(2, 0);
        let key_c = make_image_key(3, 0);

        let tile_a = insert_tile(&atlas, key_a.clone(), small);
        let tile_b = insert_tile(&atlas, key_b.clone(), small);
        let tile_c = insert_tile(&atlas, key_c.clone(), small);

        assert_eq!(tile_a.texture_id, tile_b.texture_id);
        assert_eq!(tile_b.texture_id, tile_c.texture_id);

        // Remove A: texture still has B and C, so it stays.
        // The key for A must be removed from tiles_by_key.
        atlas.remove(&key_a);

        // Remove B: texture still has C.
        atlas.remove(&key_b);

        // Remove C: texture becomes unreferenced and is deleted.
        atlas.remove(&key_c);

        // Re-inserting A must allocate a fresh tile on a new texture,
        // NOT return a stale tile referencing the deleted texture.
        let tile_a2 = insert_tile(&atlas, key_a, small);
        assert_eq!(tile_a2.texture_id, tile_a.texture_id);

        // The texture must actually exist — this would panic before the fix.
        assert!(atlas.metal_texture(tile_a2.texture_id).is_some());
    }

    #[test]
    fn test_metal_texture_is_none_after_last_tile_removed() {
        let Some(atlas) = create_atlas() else {
            return;
        };

        let key = make_image_key(1, 0);
        let tile = insert_tile(
            &atlas,
            key.clone(),
            Size {
                width: DevicePixels(64),
                height: DevicePixels(64),
            },
        );
        assert!(atlas.metal_texture(tile.texture_id).is_some());

        // A scene built before the removal may still carry `tile`; looking its
        // texture up must report the gap instead of panicking.
        atlas.remove(&key);
        assert!(atlas.metal_texture(tile.texture_id).is_none());
    }

    #[test]
    fn test_remove_deallocates_tile_space_for_reuse() {
        let Some(atlas) = create_atlas() else {
            return;
        };

        let small = Size {
            width: DevicePixels(64),
            height: DevicePixels(64),
        };
        let big = Size {
            width: DevicePixels(700),
            height: DevicePixels(700),
        };

        let keeper_key = make_image_key(1, 0);
        let big_key_a = make_image_key(2, 0);
        let big_key_b = make_image_key(3, 0);

        let keeper_tile = insert_tile(&atlas, keeper_key, small);
        let tile_a = insert_tile(&atlas, big_key_a.clone(), big);
        assert_eq!(keeper_tile.texture_id, tile_a.texture_id);

        atlas.remove(&big_key_a);
        let tile_b = insert_tile(&atlas, big_key_b, big);
        assert_eq!(tile_b.texture_id, keeper_tile.texture_id);
    }

    #[test]
    fn test_remove_nonexistent_key_is_noop() {
        let Some(atlas) = create_atlas() else {
            return;
        };
        let key = make_image_key(999, 0);
        atlas.remove(&key);
    }

    #[test]
    fn test_invalid_upload_does_not_allocate() {
        let Some(atlas) = create_atlas() else {
            return;
        };
        let mut state = atlas.0.lock();
        for (kind, short_bytes, short_error) in [
            (
                AtlasTextureKind::Monochrome,
                &[][..],
                "atlas upload byte length is 0, expected at least 1",
            ),
            (
                AtlasTextureKind::Polychrome,
                &[0][..],
                "atlas upload byte length is 1, expected at least 4",
            ),
        ] {
            for (width, height, bytes, expected_error) in [
                (1, 1, short_bytes, short_error),
                (0, 1, &[][..], "atlas dimensions must be positive"),
                (1, 0, &[][..], "atlas dimensions must be positive"),
                (i32::MIN, 1, &[][..], "atlas dimensions must be positive"),
                (1, i32::MIN, &[][..], "atlas dimensions must be positive"),
            ] {
                assert_eq!(
                    state
                        .backend
                        .insert(kind, size(DevicePixels(width), DevicePixels(height)), bytes)
                        .err()
                        .map(|error| error.to_string()),
                    Some(expected_error.to_owned())
                );
                for textures in [
                    &state.backend.monochrome_textures,
                    &state.backend.polychrome_textures,
                ] {
                    assert_eq!((textures.textures.len(), textures.free_list.len()), (0, 0));
                }
            }
        }
    }

    #[test]
    fn test_texture_upload_preserves_pixel_layout() -> Result<()> {
        let Some(atlas) = create_atlas() else {
            return Ok(());
        };
        let mut state = atlas.0.lock();
        for (kind, bytes_per_pixel) in [
            (AtlasTextureKind::Monochrome, 1),
            (AtlasTextureKind::Polychrome, 4),
        ] {
            let texture = state
                .backend
                .push_texture(size(DevicePixels(8), DevicePixels(8)), kind)?;
            texture.upload(
                Point::default(),
                &AtlasUpload::new(
                    kind,
                    size(DevicePixels(8), DevicePixels(8)),
                    &vec![0; 8 * 8 * bytes_per_pixel],
                )?,
            )?;
            let pixels = (1..=3 * 2 * bytes_per_pixel)
                .map(|value| value as u8)
                .collect::<Vec<_>>();
            texture.upload(
                point(DevicePixels(2), DevicePixels(3)),
                &AtlasUpload::new(kind, size(DevicePixels(3), DevicePixels(2)), &pixels)?,
            )?;
            let mut actual = vec![0; 8 * 8 * bytes_per_pixel];
            unsafe {
                texture
                    .metal_texture
                    .getBytes_bytesPerRow_fromRegion_mipmapLevel(
                        NonNull::from(actual.as_mut_slice()).cast(),
                        8 * bytes_per_pixel,
                        MTLRegion {
                            origin: MTLOrigin { x: 0, y: 0, z: 0 },
                            size: MTLSize {
                                width: 8,
                                height: 8,
                                depth: 1,
                            },
                        },
                        0,
                    );
            }
            let mut expected = vec![0; actual.len()];
            for row in 0..2 {
                let start = ((row + 3) * 8 + 2) * bytes_per_pixel;
                let source = row * 3 * bytes_per_pixel;
                expected[start..start + 3 * bytes_per_pixel]
                    .copy_from_slice(&pixels[source..source + 3 * bytes_per_pixel]);
            }
            assert_eq!(actual, expected);
        }
        Ok(())
    }

    // crundi patch (h): the GPU path's sharing on macOS (docs/build/redesign-8-gpu.md 7.1): a
    // slot made in another process, as the browser host makes it (an IOSurface whose mach port
    // crosses by a bootstrap service this process checked in, as the app does), imported,
    // copied whole and in part, read back, and the refusals. It skips, with a line, only on a
    // machine with no Metal device.

    #[cfg(target_os = "macos")]
    mod page_slots {
        use super::*;
        use mach2::bootstrap::{bootstrap_check_in, bootstrap_look_up, bootstrap_port};
        use mach2::kern_return::KERN_SUCCESS;
        use mach2::mach_port::{mach_port_deallocate, mach_port_mod_refs};
        use mach2::message::{
            MACH_MSG_SUCCESS, MACH_MSG_TIMEOUT_NONE, MACH_MSG_TYPE_COPY_SEND, MACH_MSG_TYPE_MOVE_SEND, MACH_MSGH_BITS,
            MACH_MSGH_BITS_COMPLEX, MACH_RCV_MSG, MACH_RCV_TIMEOUT, MACH_SEND_MSG, mach_msg, mach_msg_audit_trailer_t,
            mach_msg_body_t, mach_msg_header_t, mach_msg_port_descriptor_t,
        };
        use mach2::port::MACH_PORT_RIGHT_RECEIVE;
        use mach2::traps::mach_task_self;
        use std::ffi::{CString, c_void};

        const SLOT_W: u32 = 64;
        const SLOT_H: u32 = 48;

        fn slot_pixel(x: u32, y: u32) -> [u8; 4] {
            [(x * 4) as u8, (y * 5) as u8, 200, 255]
        }

        #[link(name = "IOSurface", kind = "framework")]
        unsafe extern "C" {
            static kIOSurfaceWidth: *const c_void;
            static kIOSurfaceHeight: *const c_void;
            static kIOSurfaceBytesPerElement: *const c_void;
            static kIOSurfacePixelFormat: *const c_void;
            fn IOSurfaceCreate(properties: *const c_void) -> *mut IOSurface;
            fn IOSurfaceLock(surface: *mut IOSurface, options: u32, seed: *mut u32) -> i32;
            fn IOSurfaceUnlock(surface: *mut IOSurface, options: u32, seed: *mut u32) -> i32;
            fn IOSurfaceGetBaseAddress(surface: *mut IOSurface) -> *mut c_void;
            fn IOSurfaceGetBytesPerRow(surface: *const IOSurface) -> usize;
            fn IOSurfaceCreateMachPort(surface: *const IOSurface) -> u32;
            fn IOSurfaceLookupFromMachPort(port: u32) -> *mut c_void;
        }

        #[link(name = "CoreFoundation", kind = "framework")]
        unsafe extern "C" {
            static kCFTypeDictionaryKeyCallBacks: u8;
            static kCFTypeDictionaryValueCallBacks: u8;
            fn CFDictionaryCreateMutable(allocator: *const c_void, capacity: isize, keys: *const c_void, values: *const c_void) -> *mut c_void;
            fn CFDictionarySetValue(dict: *mut c_void, key: *const c_void, value: *const c_void);
            fn CFNumberCreate(allocator: *const c_void, kind: isize, value: *const c_void) -> *const c_void;
            fn CFRelease(cf: *const c_void);
        }

        /// One port, as the host sends a slot's (without its key).
        #[repr(C)]
        #[derive(Clone, Copy, Default)]
        struct PortMessage {
            header: mach_msg_header_t,
            body: mach_msg_body_t,
            port: mach_msg_port_descriptor_t,
        }

        #[repr(C)]
        #[derive(Clone, Copy, Default)]
        struct PortReceived {
            message: PortMessage,
            trailer: mach_msg_audit_trailer_t,
        }

        /// A BGRA IOSurface of `w` x `h`, as the host makes a slot.
        fn new_surface(w: u32, h: u32) -> *mut IOSurface {
            unsafe {
                let d = CFDictionaryCreateMutable(
                    std::ptr::null(),
                    0,
                    &raw const kCFTypeDictionaryKeyCallBacks as *const c_void,
                    &raw const kCFTypeDictionaryValueCallBacks as *const c_void,
                );
                assert!(!d.is_null());
                for (key, value) in [(kIOSurfaceWidth, w as i32), (kIOSurfaceHeight, h as i32), (kIOSurfaceBytesPerElement, 4), (kIOSurfacePixelFormat, FOURCC_BGRA as i32)] {
                    // kCFNumberSInt32Type.
                    let n = CFNumberCreate(std::ptr::null(), 3, &value as *const i32 as *const c_void);
                    CFDictionarySetValue(d, key, n);
                    CFRelease(n);
                }
                let s = IOSurfaceCreate(d);
                CFRelease(d);
                assert!(!s.is_null(), "IOSurfaceCreate failed");
                s
            }
        }

        /// The child's side (run by the test below as its own process, with
        /// CRUNDI_SLOT_SERVICE): the surface made and filled, its mach port sent to the parent's
        /// service; it lives until the parent says so on stdin.
        #[test]
        #[ignore]
        fn page_slot_child() {
            use std::io::BufRead;
            let Ok(service) = std::env::var("CRUNDI_SLOT_SERVICE") else { return };
            let surface = new_surface(SLOT_W, SLOT_H);
            unsafe {
                assert_eq!(IOSurfaceLock(surface, 0, std::ptr::null_mut()), 0);
                let base = IOSurfaceGetBaseAddress(surface) as *mut u8;
                let row = IOSurfaceGetBytesPerRow(surface);
                for y in 0..SLOT_H {
                    for x in 0..SLOT_W {
                        std::ptr::copy_nonoverlapping(slot_pixel(x, y).as_ptr(), base.add(y as usize * row + x as usize * 4), 4);
                    }
                }
                assert_eq!(IOSurfaceUnlock(surface, 0, std::ptr::null_mut()), 0);
            }
            let port = unsafe { IOSurfaceCreateMachPort(surface) };
            assert_ne!(port, 0, "IOSurfaceCreateMachPort");
            let name = CString::new(service).unwrap();
            let mut dest = 0;
            assert_eq!(unsafe { bootstrap_look_up(bootstrap_port, name.as_ptr(), &mut dest) }, KERN_SUCCESS, "bootstrap_look_up");
            let mut m = PortMessage {
                header: mach_msg_header_t {
                    msgh_bits: MACH_MSGH_BITS(MACH_MSG_TYPE_COPY_SEND, 0) | MACH_MSGH_BITS_COMPLEX,
                    msgh_size: std::mem::size_of::<PortMessage>() as u32,
                    msgh_remote_port: dest,
                    msgh_local_port: 0,
                    msgh_voucher_port: 0,
                    msgh_id: 1,
                },
                body: mach_msg_body_t { msgh_descriptor_count: 1 },
                port: mach_msg_port_descriptor_t::new(port, MACH_MSG_TYPE_MOVE_SEND),
            };
            let sent = unsafe { mach_msg(&mut m.header, MACH_SEND_MSG, m.header.msgh_size, 0, 0, MACH_MSG_TIMEOUT_NONE, 0) };
            assert_eq!(sent, MACH_MSG_SUCCESS, "mach_msg (send)");
            unsafe { mach_port_deallocate(mach_task_self(), dest) };
            let mut line = String::new();
            let _ = std::io::stdin().lock().read_line(&mut line);
            unsafe { CFRelease(surface as *const c_void) };
        }

        #[test]
        fn a_slot_made_in_another_process_is_imported_and_copied() {
            use std::io::Write;
            let Some(atlas) = create_atlas() else {
                println!("no Metal device: the slot sharing test of 7.1 skips");
                return;
            };
            // The parent's service, as the app checks in its own.
            let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.subsec_nanos()).unwrap_or(0);
            let name = format!("com.crundi.pages.test.{}.{nanos:08x}", std::process::id());
            let c = CString::new(name.clone()).unwrap();
            let mut service = 0;
            assert_eq!(unsafe { bootstrap_check_in(bootstrap_port, c.as_ptr(), &mut service) }, KERN_SUCCESS, "bootstrap_check_in");
            let mut child = std::process::Command::new(std::env::current_exe().unwrap())
                .args(["page_slot_child", "--ignored", "--nocapture", "--test-threads=1"])
                .env("CRUNDI_SLOT_SERVICE", &name)
                .stdin(std::process::Stdio::piped())
                .stdout(std::process::Stdio::null())
                .spawn()
                .unwrap();
            // The port, with its sender (the audit trailer: MACH_RCV_TRAILER_ELEMENTS(AUDIT)), 30 s at most.
            let mut r = PortReceived::default();
            let options = MACH_RCV_MSG | MACH_RCV_TIMEOUT | (3 << 24);
            let got = unsafe { mach_msg(&mut r.message.header, options, 0, std::mem::size_of::<PortReceived>() as u32, service, 30_000, 0) };
            assert_eq!(got, MACH_MSG_SUCCESS, "the child sent no port");
            assert_eq!(r.message.body.msgh_descriptor_count, 1);
            assert_eq!(r.trailer.msgh_audit.val[5], child.id(), "the sender is the child");
            let port = r.message.port.name;
            let surface = unsafe { IOSurfaceLookupFromMachPort(port) };
            unsafe { mach_port_deallocate(mach_task_self(), port) };
            let handle = unsafe { gpui::PageSurface::from_retained(surface) }.expect("no surface for the port");
            let desc = gpui::PageSlotDesc { width: SLOT_W, height: SLOT_H, format: PageFormat::Bgra, stride: SLOT_W * 4, offset: 0, modifier: 0 };
            // Refused: bigger than the surface, another byte order.
            let big = gpui::PageSlotDesc { width: 128, height: 128, ..desc.clone() };
            assert!(atlas.import_page_slot(&big, handle.try_clone().unwrap()).is_err(), "a slot said to be bigger than its surface");
            let rgba = gpui::PageSlotDesc { format: PageFormat::Rgba, ..desc.clone() };
            assert!(atlas.import_page_slot(&rgba, handle.try_clone().unwrap()).is_err(), "a BGRA slot said to be RGBA");
            let slot = atlas.import_page_slot(&desc, handle).unwrap().expect("the slot was not taken");
            assert!(atlas.page_slot_live(slot));
            let size = Size { width: DevicePixels(SLOT_W as i32), height: DevicePixels(SLOT_H as i32) };
            let whole = Bounds { origin: Point { x: DevicePixels(0), y: DevicePixels(0) }, size };
            // All of it.
            let page = atlas.new_page_texture(size).unwrap().unwrap();
            let (tx, rx) = std::sync::mpsc::channel();
            assert!(atlas.copy_page_slot(&page, slot, whole, Box::new(move |ok| { let _ = tx.send(ok); })).unwrap());
            assert_eq!(rx.recv_timeout(std::time::Duration::from_secs(5)), Ok(true), "the copy's end was not told");
            let read = atlas.read_page_texture(&page).unwrap().unwrap();
            for y in 0..SLOT_H {
                for x in 0..SLOT_W {
                    let i = ((y * SLOT_W + x) * 4) as usize;
                    assert_eq!(&read[i..i + 4], &slot_pixel(x, y), "at {x},{y}");
                }
            }
            // A rectangle of it, into a page texture of zeros: only that rectangle changes.
            let part = atlas.new_page_texture(size).unwrap().unwrap();
            let zeros = vec![0u8; (SLOT_W * SLOT_H * 4) as usize];
            assert!(atlas.write_page_texture(&part, whole, (SLOT_W * 4) as usize, &zeros, PageFormat::Bgra).unwrap());
            let r = Bounds { origin: Point { x: DevicePixels(8), y: DevicePixels(4) }, size: Size { width: DevicePixels(16), height: DevicePixels(12) } };
            assert!(atlas.copy_page_slot(&part, slot, r, Box::new(|_| {})).unwrap());
            let read = atlas.read_page_texture(&part).unwrap().unwrap();
            for y in 0..SLOT_H {
                for x in 0..SLOT_W {
                    let i = ((y * SLOT_W + x) * 4) as usize;
                    let inside = (8..24).contains(&x) && (4..16).contains(&y);
                    assert_eq!(&read[i..i + 4], if inside { slot_pixel(x, y) } else { [0, 0, 0, 0] }, "at {x},{y}");
                }
            }
            // A rectangle past the slot, and a BGRA slot into an RGBA texture, are refused.
            let past = Bounds { origin: Point { x: DevicePixels(60), y: DevicePixels(0) }, size: Size { width: DevicePixels(16), height: DevicePixels(16) } };
            assert!(atlas.copy_page_slot(&page, slot, past, Box::new(|_| {})).is_err());
            let other = atlas.new_page_texture_as(size, PageFormat::Rgba).unwrap().unwrap();
            assert!(atlas.copy_page_slot(&other, slot, whole, Box::new(|_| {})).is_err());
            // The device is known (its registry id).
            assert!(atlas.page_gpu().is_some_and(|g| g.adapter != 0), "no device identity");
            atlas.drop_page_slot(slot);
            assert!(!atlas.page_slot_live(slot));
            writeln!(child.stdin.take().unwrap(), "done").unwrap();
            assert!(child.wait().unwrap().success(), "the child failed");
            unsafe { mach_port_mod_refs(mach_task_self(), service, MACH_PORT_RIGHT_RECEIVE, -1) };
        }

        #[test]
        fn an_rgba_page_texture_takes_and_gives_bgra() {
            let Some(atlas) = create_atlas() else { return };
            let size = Size { width: DevicePixels(4), height: DevicePixels(2) };
            let whole = Bounds { origin: Point { x: DevicePixels(0), y: DevicePixels(0) }, size };
            let bgra: Vec<u8> = (0..32u8).map(|v| v * 7 + 1).collect();
            let rgba: Vec<u8> = bgra.chunks_exact(4).flat_map(|p| [p[2], p[1], p[0], p[3]]).collect();
            let t = atlas.new_page_texture_as(size, PageFormat::Rgba).unwrap().unwrap();
            assert!(atlas.write_page_texture(&t, whole, 16, &bgra, PageFormat::Bgra).unwrap());
            assert_eq!(atlas.read_page_texture(&t).unwrap().unwrap(), bgra, "BGRA in, BGRA out");
            assert!(atlas.write_page_texture(&t, whole, 16, &rgba, PageFormat::Rgba).unwrap());
            assert_eq!(atlas.read_page_texture(&t).unwrap().unwrap(), bgra, "RGBA in, BGRA out");
        }
    }

    fn create_atlas() -> Option<MetalAtlas> {
        let device = MTLCreateSystemDefaultDevice()?;
        let supports_shared_storage =
            cfg!(target_os = "ios") || device.supportsFamily(MTLGPUFamily::Apple1);
        Some(MetalAtlas::new(device, supports_shared_storage))
    }

    fn make_image_key(image_id: usize, frame_index: usize) -> AtlasKey {
        AtlasKey::Image(gpui::RenderImageParams {
            image_id: gpui::ImageId(image_id),
            frame_index,
        })
    }

    fn insert_tile(atlas: &MetalAtlas, key: AtlasKey, size: Size<DevicePixels>) -> AtlasTile {
        atlas
            .get_or_insert_with(key, &mut || {
                let byte_count = (size.width.0 as usize) * (size.height.0 as usize) * 4;
                Ok(Some((size, Cow::Owned(vec![0u8; byte_count]))))
            })
            .expect("inserting atlas tile")
            .expect("retrieving inserted atlas tile")
    }
}
