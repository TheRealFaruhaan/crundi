use etagere::BucketedAtlasAllocator;
use parking_lot::Mutex;
use windows::Win32::Graphics::{
    Direct3D11::{
        D3D11_BIND_SHADER_RESOURCE, D3D11_BOX, D3D11_CPU_ACCESS_READ, D3D11_MAP_READ,
        D3D11_MAPPED_SUBRESOURCE, D3D11_TEXTURE2D_DESC, D3D11_USAGE_DEFAULT, D3D11_USAGE_STAGING,
        ID3D11Device, ID3D11Device1, ID3D11DeviceContext, ID3D11ShaderResourceView, ID3D11Texture2D,
    },
    Dxgi::Common::*,
};

use gpui::{
    AtlasBackend, AtlasKey, AtlasState, AtlasTextureId, AtlasTextureKind, AtlasTextureList,
    AtlasTile, Bounds, DevicePixels, PageFormat, PageTile, PlatformAtlas, Point, Size,
};

pub(crate) struct DirectXAtlas(Mutex<AtlasState<DirectXAtlasTextures>>);

struct DirectXAtlasTextures {
    device: ID3D11Device,
    device_context: ID3D11DeviceContext,
    monochrome_textures: AtlasTextureList<DirectXAtlasTexture>,
    polychrome_textures: AtlasTextureList<DirectXAtlasTexture>,
    subpixel_textures: AtlasTextureList<DirectXAtlasTexture>,
    // crundi patch (h): each live page texture's generation, by its polychrome index
    // (emptied with the textures on a lost device), and the next one.
    page_generations: std::collections::HashMap<u32, u64>,
    next_page_generation: u64,
    // crundi patch (h): the browser host's slots opened here (emptied on a lost device),
    // the next one's number, and which adapter this is (asked once per device).
    slots: std::collections::HashMap<u64, PageSlotTexture>,
    next_slot: u64,
    gpu: Option<Option<gpui::GpuIdentity>>,
}

/// crundi patch (h): a slot of the browser host's, opened by its NT handle.
struct PageSlotTexture {
    texture: ID3D11Texture2D,
    width: u32,
    height: u32,
    format: PageFormat,
}

struct DirectXAtlasTexture {
    id: AtlasTextureId,
    bytes_per_pixel: u32,
    allocator: BucketedAtlasAllocator,
    texture: ID3D11Texture2D,
    view: [Option<ID3D11ShaderResourceView>; 1],
    live_atlas_keys: u32,
}

impl DirectXAtlas {
    pub(crate) fn new(device: &ID3D11Device, device_context: &ID3D11DeviceContext) -> Self {
        DirectXAtlas(Mutex::new(AtlasState::new(DirectXAtlasTextures {
            device: device.clone(),
            device_context: device_context.clone(),
            monochrome_textures: Default::default(),
            polychrome_textures: Default::default(),
            subpixel_textures: Default::default(),
            page_generations: Default::default(),
            next_page_generation: 0,
            slots: Default::default(),
            next_slot: 1,
            gpu: None,
        })))
    }

    /// Returns the view backing `id`, or `None` once every tile in it has been
    /// removed. A scene can still reference such a texture when a cached view
    /// replays a paint from before the image was dropped, so callers must skip
    /// those sprites rather than assume the texture exists.
    pub(crate) fn get_texture_view(
        &self,
        id: AtlasTextureId,
    ) -> Option<[Option<ID3D11ShaderResourceView>; 1]> {
        let lock = self.0.lock();
        let texture = lock.backend.texture(id)?;
        Some(texture.view.clone())
    }

    pub(crate) fn handle_device_lost(
        &self,
        device: &ID3D11Device,
        device_context: &ID3D11DeviceContext,
    ) {
        let mut lock = self.0.lock();
        lock.clear(|textures| {
            textures.device = device.clone();
            textures.device_context = device_context.clone();
            textures.monochrome_textures = AtlasTextureList::default();
            textures.polychrome_textures = AtlasTextureList::default();
            textures.subpixel_textures = AtlasTextureList::default();
            textures.page_generations.clear();
            // crundi patch (h): the old device's slots are gone with it.
            textures.slots.clear();
            textures.gpu = None;
        });
    }
}

impl PlatformAtlas for DirectXAtlas {
    fn get_or_insert_with<'a>(
        &self,
        key: AtlasKey,
        build: &mut dyn FnMut() -> anyhow::Result<
            Option<(Size<DevicePixels>, std::borrow::Cow<'a, [u8]>)>,
        >,
    ) -> anyhow::Result<Option<AtlasTile>> {
        self.0.lock().get_or_insert_with(key, build)
    }

    fn remove(&self, key: &AtlasKey) {
        self.0.lock().remove(key);
    }

    // crundi patch (h): page textures (gpui's page_texture.rs). A BGRA texture of its own in
    // the polychrome list, drawn as any image; written in place by `UpdateSubresource`. All
    // of it on the UI thread, which owns the immediate context, as the renderer does.
    fn new_page_texture(&self, size: Size<DevicePixels>) -> anyhow::Result<Option<PageTile>> {
        self.0.lock().backend.push_page_texture(size, PageFormat::Bgra).map(Some)
    }

    // crundi patch (h): a page texture in a slot's byte order (a GPU copy keeps it).
    fn new_page_texture_as(&self, size: Size<DevicePixels>, format: PageFormat) -> anyhow::Result<Option<PageTile>> {
        self.0.lock().backend.push_page_texture(size, format).map(Some)
    }

    fn write_page_texture(
        &self,
        page: &PageTile,
        rect: Bounds<DevicePixels>,
        stride: usize,
        bytes: &[u8],
        format: PageFormat,
    ) -> anyhow::Result<bool> {
        let lock = self.0.lock();
        let b = &lock.backend;
        let Some(texture) = b.page(page) else { return Ok(false) };
        let (x, y) = (rect.origin.x.0 as usize, rect.origin.y.0 as usize);
        let (w, h) = (rect.size.width.0 as usize, rect.size.height.0 as usize);
        let (ox, oy) = (page.tile.bounds.origin.x.0 as u32, page.tile.bounds.origin.y.0 as u32);
        let dst = D3D11_BOX {
            left: ox + x as u32,
            top: oy + y as u32,
            front: 0,
            right: ox + (x + w) as u32,
            bottom: oy + (y + h) as u32,
            back: 1,
        };
        let start = y * stride + x * 4;
        // The texture is BGRA: RGBA frames are swapped into one buffer of the rectangle.
        let swapped;
        let (src, pitch) = if format == PageFormat::Rgba {
            let mut data = Vec::with_capacity(w * h * 4);
            for r in 0..h {
                for px in bytes[start + r * stride..start + r * stride + w * 4].chunks_exact(4) {
                    data.extend_from_slice(&[px[2], px[1], px[0], px[3]]);
                }
            }
            swapped = data;
            (&swapped[..], w * 4)
        } else {
            (&bytes[start..], stride)
        };
        unsafe {
            b.device_context.UpdateSubresource(&texture.texture, 0, Some(&dst), src.as_ptr() as _, pitch as u32, 0);
        }
        Ok(true)
    }

    fn drop_page_texture(&self, page: &PageTile) {
        let mut lock = self.0.lock();
        if lock.backend.page(page).is_some() {
            lock.backend.page_generations.remove(&page.tile.texture_id.index);
            AtlasBackend::remove(&mut lock.backend, page.tile);
        }
    }

    fn page_texture_live(&self, page: &PageTile) -> bool {
        self.0.lock().backend.page(page).is_some()
    }

    fn read_page_texture(&self, page: &PageTile) -> anyhow::Result<Option<Vec<u8>>> {
        let lock = self.0.lock();
        let b = &lock.backend;
        let Some(texture) = b.page(page) else { return Ok(None) };
        let (w, h) = (page.tile.bounds.size.width.0 as u32, page.tile.bounds.size.height.0 as u32);
        let mut own = D3D11_TEXTURE2D_DESC::default();
        unsafe { texture.texture.GetDesc(&mut own) };
        let rgba = own.Format == DXGI_FORMAT_R8G8B8A8_UNORM;
        let desc = D3D11_TEXTURE2D_DESC {
            Width: w,
            Height: h,
            MipLevels: 1,
            ArraySize: 1,
            Format: own.Format,
            SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
            Usage: D3D11_USAGE_STAGING,
            BindFlags: 0,
            CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
            MiscFlags: 0,
        };
        let mut staging: Option<ID3D11Texture2D> = None;
        unsafe { b.device.CreateTexture2D(&desc, None, Some(&mut staging))?; }
        let staging = staging.ok_or_else(|| anyhow::anyhow!("no staging texture"))?;
        let mut out = Vec::with_capacity((w * h * 4) as usize);
        unsafe {
            // The page texture is the whole of its own texture (one tile at 0,0).
            b.device_context.CopyResource(&staging, &texture.texture);
            let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
            b.device_context.Map(&staging, 0, D3D11_MAP_READ, 0, Some(&mut mapped))?;
            let base = mapped.pData as *const u8;
            for r in 0..h as usize {
                let row = std::slice::from_raw_parts(base.add(r * mapped.RowPitch as usize), w as usize * 4);
                out.extend_from_slice(row);
            }
            b.device_context.Unmap(&staging, 0);
        }
        // (Always BGRA out: an RGBA page texture, a slot's copy, is swapped.)
        if rgba { for px in out.chunks_exact_mut(4) { px.swap(0, 2); } }
        Ok(Some(out))
    }

    // crundi patch (h): the GPU path on Windows (step 5): this adapter's LUID, the host's
    // slots opened by their NT handles, and the copy into a page texture on the GPU.
    fn page_gpu(&self) -> Option<gpui::GpuIdentity> {
        let mut lock = self.0.lock();
        let b = &mut lock.backend;
        if b.gpu.is_none() { b.gpu = Some(adapter_identity(&b.device)); }
        b.gpu.clone().flatten()
    }

    fn import_page_slot(&self, desc: &gpui::PageSlotDesc, handle: gpui::PageSlotHandle) -> anyhow::Result<Option<gpui::PageSlot>> {
        use std::os::windows::io::AsRawHandle;
        use windows::core::Interface;
        let mut lock = self.0.lock();
        let b = &mut lock.backend;
        anyhow::ensure!(desc.width > 0 && desc.height > 0 && desc.width <= 16384 && desc.height <= 16384, "a slot of {}x{}", desc.width, desc.height);
        let dev1: ID3D11Device1 = b.device.cast()?;
        // (Our duplicate of the host's handle is closed when `handle` goes, at the end.)
        let texture: ID3D11Texture2D = unsafe { dev1.OpenSharedResource1(windows::Win32::Foundation::HANDLE(handle.as_raw_handle())) }?;
        let mut d = D3D11_TEXTURE2D_DESC::default();
        unsafe { texture.GetDesc(&mut d) };
        let want = if desc.format == PageFormat::Rgba { DXGI_FORMAT_R8G8B8A8_UNORM } else { DXGI_FORMAT_B8G8R8A8_UNORM };
        anyhow::ensure!(d.Format == want, "the slot is in format {} for {:?}", d.Format.0, desc.format);
        anyhow::ensure!(d.Width >= desc.width && d.Height >= desc.height, "the slot is {}x{}, said to be {}x{}", d.Width, d.Height, desc.width, desc.height);
        let id = b.next_slot;
        b.next_slot += 1;
        b.slots.insert(id, PageSlotTexture { texture, width: desc.width, height: desc.height, format: desc.format });
        Ok(Some(gpui::PageSlot(id)))
    }

    fn drop_page_slot(&self, slot: gpui::PageSlot) {
        self.0.lock().backend.slots.remove(&slot.0);
    }

    fn page_slot_live(&self, slot: gpui::PageSlot) -> bool {
        self.0.lock().backend.slots.contains_key(&slot.0)
    }

    fn copy_page_slot(&self, page: &PageTile, slot: gpui::PageSlot, rect: Bounds<DevicePixels>, done: gpui::PageCopyDone) -> anyhow::Result<bool> {
        let lock = self.0.lock();
        let b = &lock.backend;
        let (Some(texture), Some(s)) = (b.page(page), b.slots.get(&slot.0)) else { return Ok(false) };
        let (x, y) = (rect.origin.x.0.max(0) as u32, rect.origin.y.0.max(0) as u32);
        let (w, h) = (rect.size.width.0.max(0) as u32, rect.size.height.0.max(0) as u32);
        let (pw, ph) = (page.tile.bounds.size.width.0 as u32, page.tile.bounds.size.height.0 as u32);
        anyhow::ensure!(x + w <= s.width && y + h <= s.height && x + w <= pw && y + h <= ph, "a copy of {w}x{h} at {x},{y} (slot {}x{}, page {pw}x{ph})", s.width, s.height);
        let mut own = D3D11_TEXTURE2D_DESC::default();
        unsafe { texture.texture.GetDesc(&mut own) };
        let page_format = if own.Format == DXGI_FORMAT_R8G8B8A8_UNORM { PageFormat::Rgba } else { PageFormat::Bgra };
        anyhow::ensure!(page_format == s.format, "a {:?} slot into a {:?} page texture", s.format, page_format);
        let (ox, oy) = (page.tile.bounds.origin.x.0 as u32, page.tile.bounds.origin.y.0 as u32);
        let from = D3D11_BOX { left: x, top: y, front: 0, right: x + w, bottom: y + h, back: 1 };
        unsafe { b.device_context.CopySubresourceRegion(&texture.texture, 0, ox + x, oy + y, 0, &s.texture, 0, Some(&from)) };
        // The slot goes back to the host only once the GPU has read it: an event query,
        // waited for here (a copy on the GPU, well under a millisecond), 100 ms at most.
        let finished = wait_for_gpu(&b.device, &b.device_context);
        if !finished { log::warn!("a page slot's copy did not end in 100 ms"); }
        drop(lock);
        done(true);
        Ok(true)
    }
}

/// crundi patch (h): everything submitted on `context` done on the GPU (an event query), or
/// 100 ms gone.
fn wait_for_gpu(device: &ID3D11Device, context: &ID3D11DeviceContext) -> bool {
    use windows::Win32::Graphics::Direct3D11::{D3D11_QUERY_DESC, D3D11_QUERY_EVENT, ID3D11Query};
    let desc = D3D11_QUERY_DESC { Query: D3D11_QUERY_EVENT, MiscFlags: 0 };
    let mut query: Option<ID3D11Query> = None;
    if unsafe { device.CreateQuery(&desc, Some(&mut query)) }.is_err() { return false; }
    let Some(query) = query else { return false };
    unsafe {
        context.End(&query);
        context.Flush();
    }
    let end = std::time::Instant::now() + std::time::Duration::from_millis(100);
    loop {
        // (S_FALSE, not done yet, is a success too: the event's BOOL says.)
        let mut finished = windows::core::BOOL(0);
        let asked = unsafe { context.GetData(&query, Some(&mut finished as *mut _ as *mut std::ffi::c_void), std::mem::size_of::<windows::core::BOOL>() as u32, 0) };
        if asked.is_err() { return false; }
        if finished.as_bool() { return true; }
        if std::time::Instant::now() >= end { return false; }
        std::thread::yield_now();
    }
}

/// crundi patch (h): which adapter `device` is on (`page_gpu`): its LUID, and its name, ids
/// and driver version as the driver's words (the crash guard's key, browser-gpu.json).
fn adapter_identity(device: &ID3D11Device) -> Option<gpui::GpuIdentity> {
    use windows::core::Interface;
    use windows::Win32::Graphics::Dxgi::{IDXGIDevice, IDXGIAdapter};
    let dxgi: IDXGIDevice = device.cast().ok()?;
    let adapter: IDXGIAdapter = unsafe { dxgi.GetAdapter() }.ok()?;
    let d = unsafe { adapter.GetDesc() }.ok()?;
    let name = String::from_utf16_lossy(&d.Description).trim_end_matches('\0').to_string();
    let version = unsafe { adapter.CheckInterfaceSupport(&IDXGIDevice::IID) }.ok().map(|v| {
        let v = v as u64;
        format!("{}.{}.{}.{}", v >> 48, (v >> 32) & 0xffff, (v >> 16) & 0xffff, v & 0xffff)
    }).unwrap_or_default();
    let luid = ((d.AdapterLuid.HighPart as u32 as u64) << 32) | d.AdapterLuid.LowPart as u64;
    Some(gpui::GpuIdentity {
        render_node: String::new(),
        driver: format!("{name} [{:04x}:{:04x}] {version}", d.VendorId, d.DeviceId).trim_end().to_string(),
        modifiers: Vec::new(),
        adapter: luid,
    })
}

impl AtlasBackend for DirectXAtlasTextures {
    fn insert(
        &mut self,
        kind: AtlasTextureKind,
        size: Size<DevicePixels>,
        bytes: &[u8],
    ) -> anyhow::Result<AtlasTile> {
        let tile = self
            .allocate(size, kind)
            .ok_or_else(|| anyhow::anyhow!("failed to allocate"))?;
        let texture = self
            .texture(tile.texture_id)
            .ok_or_else(|| anyhow::anyhow!("allocated tile refers to a missing texture"))?;
        texture.upload(&self.device_context, tile.bounds, bytes);
        Ok(tile)
    }

    fn remove(&mut self, tile: AtlasTile) {
        let id = tile.texture_id;

        let textures = match id.kind {
            AtlasTextureKind::Monochrome => &mut self.monochrome_textures,
            AtlasTextureKind::Polychrome => &mut self.polychrome_textures,
            AtlasTextureKind::Subpixel => &mut self.subpixel_textures,
        };

        let Some(texture_slot) = textures.textures.get_mut(id.index as usize) else {
            return;
        };

        if let Some(mut texture) = texture_slot.take() {
            texture.allocator.deallocate(tile.tile_id.into());
            texture.decrement_ref_count();
            if texture.is_unreferenced() {
                textures.free_list.push(texture.id.index as usize);
            } else {
                *texture_slot = Some(texture);
            }
        }
    }
}

impl DirectXAtlasTextures {
    fn allocate(
        &mut self,
        size: Size<DevicePixels>,
        texture_kind: AtlasTextureKind,
    ) -> Option<AtlasTile> {
        {
            let textures = match texture_kind {
                AtlasTextureKind::Monochrome => &mut self.monochrome_textures,
                AtlasTextureKind::Polychrome => &mut self.polychrome_textures,
                AtlasTextureKind::Subpixel => &mut self.subpixel_textures,
            };

            if let Some(tile) = textures
                .iter_mut()
                .rev()
                .find_map(|texture| texture.allocate(size))
            {
                return Some(tile);
            }
        }

        let texture = self.push_texture(size, texture_kind)?;
        texture.allocate(size)
    }

    fn push_texture(
        &mut self,
        min_size: Size<DevicePixels>,
        kind: AtlasTextureKind,
    ) -> Option<&mut DirectXAtlasTexture> {
        const DEFAULT_ATLAS_SIZE: Size<DevicePixels> = Size {
            width: DevicePixels(1024),
            height: DevicePixels(1024),
        };
        // Max texture size for DirectX. See:
        // https://learn.microsoft.com/en-us/windows/win32/direct3d11/overviews-direct3d-11-resources-limits
        const MAX_ATLAS_SIZE: Size<DevicePixels> = Size {
            width: DevicePixels(16384),
            height: DevicePixels(16384),
        };
        let size = min_size.min(&MAX_ATLAS_SIZE).max(&DEFAULT_ATLAS_SIZE);
        let pixel_format;
        let bind_flag;
        let bytes_per_pixel;
        match kind {
            AtlasTextureKind::Monochrome => {
                pixel_format = DXGI_FORMAT_R8_UNORM;
                bind_flag = D3D11_BIND_SHADER_RESOURCE;
                bytes_per_pixel = 1;
            }
            AtlasTextureKind::Polychrome => {
                pixel_format = DXGI_FORMAT_B8G8R8A8_UNORM;
                bind_flag = D3D11_BIND_SHADER_RESOURCE;
                bytes_per_pixel = 4;
            }
            AtlasTextureKind::Subpixel => {
                pixel_format = DXGI_FORMAT_R8G8B8A8_UNORM;
                bind_flag = D3D11_BIND_SHADER_RESOURCE;
                bytes_per_pixel = 4;
            }
        }
        let texture_desc = D3D11_TEXTURE2D_DESC {
            Width: size.width.0 as u32,
            Height: size.height.0 as u32,
            MipLevels: 1,
            ArraySize: 1,
            Format: pixel_format,
            SampleDesc: DXGI_SAMPLE_DESC {
                Count: 1,
                Quality: 0,
            },
            Usage: D3D11_USAGE_DEFAULT,
            BindFlags: bind_flag.0 as u32,
            CPUAccessFlags: 0,
            MiscFlags: 0,
        };
        let mut texture: Option<ID3D11Texture2D> = None;
        unsafe {
            // This only returns None if the device is lost, which we will recreate later.
            // So it's ok to return None here.
            self.device
                .CreateTexture2D(&texture_desc, None, Some(&mut texture))
                .ok()?;
        }
        let texture = texture.unwrap();

        let texture_list = match kind {
            AtlasTextureKind::Monochrome => &mut self.monochrome_textures,
            AtlasTextureKind::Polychrome => &mut self.polychrome_textures,
            AtlasTextureKind::Subpixel => &mut self.subpixel_textures,
        };
        let index = texture_list.free_list.pop();
        let view = unsafe {
            let mut view = None;
            self.device
                .CreateShaderResourceView(&texture, None, Some(&mut view))
                .ok()?;
            [view]
        };
        let atlas_texture = DirectXAtlasTexture {
            id: AtlasTextureId {
                index: index.unwrap_or(texture_list.textures.len()) as u32,
                kind,
            },
            bytes_per_pixel,
            allocator: etagere::BucketedAtlasAllocator::new(device_size_to_etagere(size)),
            texture,
            view,
            live_atlas_keys: 0,
        };
        if let Some(ix) = index {
            texture_list.textures[ix] = Some(atlas_texture);
            texture_list.textures.get_mut(ix).unwrap().as_mut()
        } else {
            texture_list.textures.push(Some(atlas_texture));
            texture_list.textures.last_mut().unwrap().as_mut()
        }
    }

    // crundi patch (h): a page texture, of exactly its size and filled by one tile, so no
    // image is ever placed in it.
    fn push_page_texture(&mut self, size: Size<DevicePixels>, format: PageFormat) -> anyhow::Result<PageTile> {
        anyhow::ensure!(
            size.width.0 > 0 && size.height.0 > 0 && size.width.0 <= 16384 && size.height.0 <= 16384,
            "a page texture of {}x{} does not fit",
            size.width.0,
            size.height.0
        );
        let desc = D3D11_TEXTURE2D_DESC {
            Width: size.width.0 as u32,
            Height: size.height.0 as u32,
            MipLevels: 1,
            ArraySize: 1,
            Format: if format == PageFormat::Rgba { DXGI_FORMAT_R8G8B8A8_UNORM } else { DXGI_FORMAT_B8G8R8A8_UNORM },
            SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
            Usage: D3D11_USAGE_DEFAULT,
            BindFlags: D3D11_BIND_SHADER_RESOURCE.0 as u32,
            CPUAccessFlags: 0,
            MiscFlags: 0,
        };
        let mut texture: Option<ID3D11Texture2D> = None;
        unsafe { self.device.CreateTexture2D(&desc, None, Some(&mut texture))?; }
        let texture = texture.ok_or_else(|| anyhow::anyhow!("no page texture"))?;
        let view = unsafe {
            let mut view = None;
            self.device.CreateShaderResourceView(&texture, None, Some(&mut view))?;
            [view]
        };
        let kind = AtlasTextureKind::Polychrome;
        let list = &mut self.polychrome_textures;
        let index = list.free_list.pop();
        let mut atlas_texture = DirectXAtlasTexture {
            id: AtlasTextureId { index: index.unwrap_or(list.textures.len()) as u32, kind },
            bytes_per_pixel: 4,
            allocator: etagere::BucketedAtlasAllocator::new(device_size_to_etagere(size)),
            texture,
            view,
            live_atlas_keys: 0,
        };
        let tile = atlas_texture.allocate(size).ok_or_else(|| anyhow::anyhow!("allocating a page texture's tile"))?;
        match index {
            Some(ix) => list.textures[ix] = Some(atlas_texture),
            None => list.textures.push(Some(atlas_texture)),
        }
        let generation = self.next_page_generation;
        self.next_page_generation += 1;
        self.page_generations.insert(tile.texture_id.index, generation);
        Ok(PageTile { tile, generation })
    }

    /// crundi patch (h): the page texture `page` names, if it is still the one made for it.
    fn page(&self, page: &PageTile) -> Option<&DirectXAtlasTexture> {
        (self.page_generations.get(&page.tile.texture_id.index) == Some(&page.generation)).then(|| self.texture(page.tile.texture_id)).flatten()
    }

    fn texture(&self, id: AtlasTextureId) -> Option<&DirectXAtlasTexture> {
        let textures = match id.kind {
            AtlasTextureKind::Monochrome => &self.monochrome_textures,
            AtlasTextureKind::Polychrome => &self.polychrome_textures,
            AtlasTextureKind::Subpixel => &self.subpixel_textures,
        };
        textures.textures.get(id.index as usize)?.as_ref()
    }
}

impl DirectXAtlasTexture {
    fn allocate(&mut self, size: Size<DevicePixels>) -> Option<AtlasTile> {
        let allocation = self.allocator.allocate(device_size_to_etagere(size))?;
        let tile = AtlasTile {
            texture_id: self.id,
            tile_id: allocation.id.into(),
            bounds: Bounds {
                origin: etagere_point_to_device(allocation.rectangle.min),
                size,
            },
            padding: 0,
        };
        self.live_atlas_keys += 1;
        Some(tile)
    }

    fn upload(
        &self,
        device_context: &ID3D11DeviceContext,
        bounds: Bounds<DevicePixels>,
        bytes: &[u8],
    ) {
        // `UpdateSubresource` reads `row_pitch * height` bytes from `bytes` based on the
        // `D3D11_BOX` below. If the caller hands us a slice shorter than that, the driver would
        // over-read past the end of the source buffer (potentially by multiple megabytes), so bail
        // out instead. This is a first-insert path rather than a per-frame one, so the check is
        // effectively free.
        let row_bytes = bounds.size.width.to_bytes(self.bytes_per_pixel as u8) as usize;
        let expected = row_bytes * bounds.size.height.0.max(0) as usize;
        if bytes.len() < expected {
            log::error!(
                "DirectXAtlasTexture::upload: source slice is {} bytes but the {}x{} region \
                 requires {} bytes; skipping upload to avoid a driver over-read",
                bytes.len(),
                bounds.size.width.0,
                bounds.size.height.0,
                expected,
            );
            return;
        }
        unsafe {
            device_context.UpdateSubresource(
                &self.texture,
                0,
                Some(&D3D11_BOX {
                    left: bounds.left().0 as u32,
                    top: bounds.top().0 as u32,
                    front: 0,
                    right: bounds.right().0 as u32,
                    bottom: bounds.bottom().0 as u32,
                    back: 1,
                }),
                bytes.as_ptr() as _,
                bounds.size.width.to_bytes(self.bytes_per_pixel as u8),
                0,
            );
        }
    }

    fn decrement_ref_count(&mut self) {
        self.live_atlas_keys -= 1;
    }

    fn is_unreferenced(&mut self) -> bool {
        self.live_atlas_keys == 0
    }
}

fn device_size_to_etagere(size: Size<DevicePixels>) -> etagere::Size {
    etagere::Size::new(size.width.into(), size.height.into())
}

fn etagere_point_to_device(value: etagere::Point) -> Point<DevicePixels> {
    Point {
        x: DevicePixels::from(value.x),
        y: DevicePixels::from(value.y),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use gpui::{ImageId, RenderImageParams};
    use std::borrow::Cow;
    use windows::Win32::{
        Foundation::HMODULE,
        Graphics::{
            Direct3D::D3D_DRIVER_TYPE_WARP,
            Direct3D11::{D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_SDK_VERSION, D3D11CreateDevice},
        },
    };

    fn create_atlas() -> Option<DirectXAtlas> {
        let mut device: Option<ID3D11Device> = None;
        let mut device_context: Option<ID3D11DeviceContext> = None;
        unsafe {
            D3D11CreateDevice(
                None,
                D3D_DRIVER_TYPE_WARP,
                HMODULE::default(),
                D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                None,
                D3D11_SDK_VERSION,
                Some(&mut device),
                None,
                Some(&mut device_context),
            )
        }
        .ok()?;
        Some(DirectXAtlas::new(&device?, &device_context?))
    }

    fn make_image_key(image_id: usize) -> AtlasKey {
        AtlasKey::Image(RenderImageParams {
            image_id: ImageId(image_id),
            frame_index: 0,
        })
    }

    fn insert_tile(atlas: &DirectXAtlas, key: AtlasKey, size: Size<DevicePixels>) -> AtlasTile {
        atlas
            .get_or_insert_with(key, &mut || {
                let byte_count = (size.width.0 as usize) * (size.height.0 as usize) * 4;
                Ok(Some((size, Cow::Owned(vec![0u8; byte_count]))))
            })
            .expect("allocation should succeed")
            .expect("callback returns Some")
    }

    // crundi patch (h): the GPU path's sharing on Windows (docs/build/redesign-8-gpu.md 7.1):
    // a slot made in another process, as the browser host makes it (a shared texture with an
    // NT handle, duplicated into this process), opened, copied whole and in part, read back.
    // On WARP, so it runs in CI and the VM, and never skipped: no WARP device fails it.

    const SLOT_W: u32 = 64;
    const SLOT_H: u32 = 48;

    fn slot_pixel(x: u32, y: u32) -> [u8; 4] {
        [(x * 4) as u8, (y * 5) as u8, 200, 255]
    }

    /// The child's side (run by the test below as its own process, with CRUNDI_SLOT_PARENT):
    /// the slot made, filled, its handle duplicated into the parent and printed; it lives
    /// until the parent says so on stdin.
    #[test]
    #[ignore]
    fn page_slot_child() {
        use windows::Win32::Foundation::{CloseHandle, DUPLICATE_SAME_ACCESS, DuplicateHandle, HANDLE};
        use windows::Win32::Graphics::Direct3D11::{D3D11_BIND_SHADER_RESOURCE, D3D11_RESOURCE_MISC_SHARED, D3D11_RESOURCE_MISC_SHARED_NTHANDLE};
        use windows::Win32::Graphics::Dxgi::{DXGI_SHARED_RESOURCE_READ, DXGI_SHARED_RESOURCE_WRITE, IDXGIResource1};
        use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcess, PROCESS_DUP_HANDLE};
        use windows::core::{Interface, PCWSTR};
        let Ok(parent) = std::env::var("CRUNDI_SLOT_PARENT") else { return };
        let parent: u32 = parent.parse().unwrap();
        let mut device: Option<ID3D11Device> = None;
        let mut context: Option<ID3D11DeviceContext> = None;
        unsafe { D3D11CreateDevice(None, D3D_DRIVER_TYPE_WARP, HMODULE::default(), D3D11_CREATE_DEVICE_BGRA_SUPPORT, None, D3D11_SDK_VERSION, Some(&mut device), None, Some(&mut context)) }.unwrap();
        let (device, context) = (device.unwrap(), context.unwrap());
        let desc = D3D11_TEXTURE2D_DESC {
            Width: SLOT_W, Height: SLOT_H, MipLevels: 1, ArraySize: 1, Format: DXGI_FORMAT_B8G8R8A8_UNORM,
            SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 }, Usage: D3D11_USAGE_DEFAULT,
            BindFlags: D3D11_BIND_SHADER_RESOURCE.0 as u32, CPUAccessFlags: 0,
            MiscFlags: (D3D11_RESOURCE_MISC_SHARED.0 | D3D11_RESOURCE_MISC_SHARED_NTHANDLE.0) as u32,
        };
        let mut texture: Option<ID3D11Texture2D> = None;
        unsafe { device.CreateTexture2D(&desc, None, Some(&mut texture)) }.unwrap();
        let texture = texture.unwrap();
        let mut px = Vec::new();
        for y in 0..SLOT_H { for x in 0..SLOT_W { px.extend_from_slice(&slot_pixel(x, y)); } }
        unsafe { context.UpdateSubresource(&texture, 0, None, px.as_ptr() as _, SLOT_W * 4, 0) };
        assert!(wait_for_gpu(&device, &context), "the child's write did not end");
        let own = unsafe { texture.cast::<IDXGIResource1>().unwrap().CreateSharedHandle(None, (DXGI_SHARED_RESOURCE_READ | DXGI_SHARED_RESOURCE_WRITE).0, PCWSTR::null()) }.unwrap();
        let target = unsafe { OpenProcess(PROCESS_DUP_HANDLE, false, parent) }.unwrap();
        let mut theirs = HANDLE::default();
        unsafe { DuplicateHandle(GetCurrentProcess(), own, target, &mut theirs, 0, false, DUPLICATE_SAME_ACCESS) }.unwrap();
        unsafe { let _ = CloseHandle(own); let _ = CloseHandle(target); }
        // (On a line of its own: with one thread the test runner has printed "test … ... " first.)
        println!("\nSLOT {}", theirs.0 as usize);
        use std::io::{BufRead, Write};
        std::io::stdout().flush().unwrap();
        let mut line = String::new();
        let _ = std::io::stdin().lock().read_line(&mut line);
        drop(texture);
    }

    #[test]
    fn a_slot_made_in_another_process_is_imported_and_copied() {
        use std::io::{BufRead, BufReader, Write};
        use std::os::windows::io::FromRawHandle;
        let atlas = create_atlas().expect("no WARP device: the sharing test of 7.1 must run on Windows");
        let mut child = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["page_slot_child", "--ignored", "--nocapture", "--test-threads=1"])
            .env("CRUNDI_SLOT_PARENT", std::process::id().to_string())
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        let mut out = BufReader::new(child.stdout.take().unwrap());
        let mut value = None;
        let mut line = String::new();
        while out.read_line(&mut line).unwrap() > 0 {
            if let Some(v) = line.trim().strip_prefix("SLOT ") { value = Some(v.parse::<usize>().unwrap()); break; }
            line.clear();
        }
        let value = value.expect("the child sent no slot");
        let handle = unsafe { std::os::windows::io::OwnedHandle::from_raw_handle(value as *mut std::ffi::c_void) };
        let desc = gpui::PageSlotDesc { width: SLOT_W, height: SLOT_H, format: PageFormat::Bgra, stride: SLOT_W * 4, offset: 0, modifier: 0 };
        // Refused: bigger than the texture, another byte order.
        let big = gpui::PageSlotDesc { width: 128, height: 128, ..desc.clone() };
        assert!(atlas.import_page_slot(&big, handle.try_clone().unwrap()).is_err(), "a slot said to be bigger than its texture");
        let rgba = gpui::PageSlotDesc { format: PageFormat::Rgba, ..desc.clone() };
        assert!(atlas.import_page_slot(&rgba, handle.try_clone().unwrap()).is_err(), "a BGRA slot said to be RGBA");
        let slot = atlas.import_page_slot(&desc, handle).unwrap().expect("the slot was not opened");
        assert!(atlas.page_slot_live(slot));
        let size = Size { width: DevicePixels(SLOT_W as i32), height: DevicePixels(SLOT_H as i32) };
        let whole = Bounds { origin: Point { x: DevicePixels(0), y: DevicePixels(0) }, size };
        // All of it.
        let page = atlas.new_page_texture(size).unwrap().unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        assert!(atlas.copy_page_slot(&page, slot, whole, Box::new(move |ok| { let _ = tx.send(ok); })).unwrap());
        assert_eq!(rx.recv_timeout(std::time::Duration::from_secs(5)), Ok(true), "the copy's end was not told");
        let read = atlas.read_page_texture(&page).unwrap().unwrap();
        for y in 0..SLOT_H { for x in 0..SLOT_W {
            let i = ((y * SLOT_W + x) * 4) as usize;
            assert_eq!(&read[i..i + 4], &slot_pixel(x, y), "at {x},{y}");
        } }
        // A rectangle of it, into a page texture of zeros: only that rectangle changes.
        let part = atlas.new_page_texture(size).unwrap().unwrap();
        let zeros = vec![0u8; (SLOT_W * SLOT_H * 4) as usize];
        assert!(atlas.write_page_texture(&part, whole, (SLOT_W * 4) as usize, &zeros, PageFormat::Bgra).unwrap());
        let r = Bounds { origin: Point { x: DevicePixels(8), y: DevicePixels(4) }, size: Size { width: DevicePixels(16), height: DevicePixels(12) } };
        assert!(atlas.copy_page_slot(&part, slot, r, Box::new(|_| {})).unwrap());
        let read = atlas.read_page_texture(&part).unwrap().unwrap();
        for y in 0..SLOT_H { for x in 0..SLOT_W {
            let i = ((y * SLOT_W + x) * 4) as usize;
            let inside = (8..24).contains(&x) && (4..16).contains(&y);
            assert_eq!(&read[i..i + 4], if inside { slot_pixel(x, y) } else { [0, 0, 0, 0] }, "at {x},{y}");
        } }
        // A rectangle past the slot is refused.
        let past = Bounds { origin: Point { x: DevicePixels(60), y: DevicePixels(0) }, size: Size { width: DevicePixels(16), height: DevicePixels(16) } };
        assert!(atlas.copy_page_slot(&page, slot, past, Box::new(|_| {})).is_err());
        // The adapter is known (its LUID).
        assert!(atlas.page_gpu().is_some_and(|g| g.adapter != 0), "no adapter identity");
        atlas.drop_page_slot(slot);
        assert!(!atlas.page_slot_live(slot));
        writeln!(child.stdin.take().unwrap(), "done").unwrap();
        assert!(child.wait().unwrap().success(), "the child failed");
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

        let keeper_key = make_image_key(1);
        let big_key_a = make_image_key(2);
        let big_key_b = make_image_key(3);

        let keeper_tile = insert_tile(&atlas, keeper_key, small);
        let tile_a = insert_tile(&atlas, big_key_a.clone(), big);
        assert_eq!(keeper_tile.texture_id, tile_a.texture_id);

        atlas.remove(&big_key_a);

        let tile_b = insert_tile(&atlas, big_key_b, big);
        assert_eq!(tile_b.texture_id, keeper_tile.texture_id);
    }
}
