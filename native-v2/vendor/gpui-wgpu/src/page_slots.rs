// crundi patch (h): the GPU path's slots (native-v2 docs/build/redesign-8-gpu.md section 3,
// step 4). The browser host's slots are images on this machine's GPU that it shares as
// dma-bufs; one is imported here once, as a texture of this device, and each frame is a GPU
// copy of the rectangle a page's texture is behind by, from the slot into it. The copy is
// wrapped in queue-family ownership barriers (from and back to the external queue), so the
// host may write the slot again once the copy is done, which `on_submitted_work_done` says:
// a thread of the atlas's own waits for that submission, so a page that stops does not leave
// a slot taken (wgpu runs the callbacks only when the device is polled).
//
// Linux on Vulkan only. Everywhere else `identity` is None and nothing is imported.

use anyhow::Result;
use gpui::{Bounds, DevicePixels, GpuIdentity, PageCopyDone, PageFormat, PageSlot, PageSlotDesc, PageSlotHandle};
use std::{collections::HashMap, sync::Arc};

/// The slots one atlas has imported, and its waiter.
#[derive(Default)]
pub(crate) struct Slots {
    next: u64,
    map: HashMap<u64, Imported>,
    waiter: Option<Waiter>,
}

pub(crate) struct Imported {
    texture: wgpu::Texture,
    #[cfg(target_os = "linux")]
    image: ash::vk::Image,
    width: u32,
    height: u32,
}

/// A thread that polls the device for each copy's submission (100 ms at a time, until it is
/// done), so its `done` runs when no frame is drawn after it.
struct Waiter {
    tx: std::sync::mpsc::Sender<wgpu::SubmissionIndex>,
}

impl Waiter {
    fn new(device: Arc<wgpu::Device>) -> Option<Waiter> {
        let (tx, rx) = std::sync::mpsc::channel::<wgpu::SubmissionIndex>();
        std::thread::Builder::new()
            .name("page-slot-waiter".into())
            .spawn(move || {
                for index in rx {
                    loop {
                        match device.poll(wgpu::PollType::Wait { submission_index: Some(index.clone()), timeout: Some(std::time::Duration::from_millis(100)) }) {
                            Err(wgpu::PollError::Timeout) => log::warn!("a page slot's copy took over 100 ms"),
                            _ => break,
                        }
                    }
                }
            })
            .ok()?;
        Some(Waiter { tx })
    }
}

impl Slots {
    /// The device was lost or the atlas cleared: every import goes (they are the old
    /// device's), and so does the waiter.
    pub(crate) fn clear(&mut self) {
        self.map.clear();
        self.waiter = None;
    }

    pub(crate) fn live(&self, slot: PageSlot) -> bool { self.map.contains_key(&slot.0) }

    pub(crate) fn drop_slot(&mut self, slot: PageSlot) { self.map.remove(&slot.0); }

    #[allow(unused_variables)]
    pub(crate) fn import(&mut self, device: &wgpu::Device, desc: &PageSlotDesc, handle: PageSlotHandle) -> Result<Option<PageSlot>> {
        #[cfg(target_os = "linux")]
        {
            let Some(imported) = (unsafe { linux::import(device, desc, handle)? }) else { return Ok(None) };
            self.next += 1;
            self.map.insert(self.next, imported);
            Ok(Some(PageSlot(self.next)))
        }
        #[cfg(not(target_os = "linux"))]
        Ok(None)
    }

    /// `rect` of `slot` into `target` at `at` + `rect`'s origin, submitted now.
    #[allow(unused_variables)]
    pub(crate) fn copy(&mut self, device: &Arc<wgpu::Device>, queue: &wgpu::Queue, target: &wgpu::Texture, at: (u32, u32), slot: PageSlot, rect: Bounds<DevicePixels>, done: PageCopyDone) -> Result<bool> {
        #[cfg(target_os = "linux")]
        {
            let Some(s) = self.map.get(&slot.0) else { return Ok(false) };
            let (x, y, w, h) = (rect.origin.x.0 as u32, rect.origin.y.0 as u32, rect.size.width.0 as u32, rect.size.height.0 as u32);
            anyhow::ensure!(x + w <= s.width && y + h <= s.height, "the rectangle {x},{y} {w}x{h} is outside the slot's {}x{}", s.width, s.height);
            anyhow::ensure!(target.format() == s.texture.format(), "the page texture is {:?}, the slot {:?}", target.format(), s.texture.format());
            let index = unsafe { linux::copy(device, queue, s, target, at, (x, y, w, h))? };
            queue.on_submitted_work_done(move || done(true));
            if self.waiter.is_none() { self.waiter = Waiter::new(device.clone()); }
            if let Some(waiter) = &self.waiter { let _ = waiter.tx.send(index); }
            Ok(true)
        }
        #[cfg(not(target_os = "linux"))]
        Ok(false)
    }
}

/// A page format's texture format.
pub(crate) fn texture_format(format: PageFormat) -> wgpu::TextureFormat {
    match format { PageFormat::Bgra => wgpu::TextureFormat::Bgra8Unorm, PageFormat::Rgba => wgpu::TextureFormat::Rgba8Unorm }
}

/// Which GPU `device` is, for the host to follow (3.5): Linux on Vulkan with dma-buf import
/// on, with its render node and the BGRA layouts it can import. None anywhere else.
#[allow(unused_variables)]
pub(crate) fn identity(adapter: &wgpu::Adapter, device: &wgpu::Device) -> Option<GpuIdentity> {
    #[cfg(target_os = "linux")]
    {
        if !device.features().contains(wgpu::Features::VULKAN_EXTERNAL_MEMORY_DMA_BUF) { return None; }
        unsafe { linux::identity(adapter) }
    }
    #[cfg(not(target_os = "linux"))]
    None
}

#[cfg(target_os = "linux")]
mod linux {
    use super::*;
    use ash::vk;
    use std::os::fd::IntoRawFd;
    use wgpu::hal::api::Vulkan;

    /// The state wgpu keeps an imported slot in between copies.
    const EXTERNAL_STATE: wgpu::TextureUses = wgpu::TextureUses::COPY_SRC.union(wgpu::TextureUses::RESOURCE);

    pub(super) unsafe fn identity(adapter: &wgpu::Adapter) -> Option<GpuIdentity> {
        let info = adapter.get_info();
        let hal = unsafe { adapter.as_hal::<Vulkan>() }?;
        let instance = hal.shared_instance().raw_instance();
        let pd = hal.raw_physical_device();
        let exts = unsafe { instance.enumerate_device_extension_properties(pd) }.ok()?;
        let has = |n: &std::ffi::CStr| exts.iter().any(|e| e.extension_name_as_c_str().is_ok_and(|x| x == n));
        if !has(ash::ext::physical_device_drm::NAME) || !has(ash::ext::image_drm_format_modifier::NAME) { return None; }
        let mut drm = vk::PhysicalDeviceDrmPropertiesEXT::default();
        let mut p2 = vk::PhysicalDeviceProperties2::default().push_next(&mut drm);
        unsafe { instance.get_physical_device_properties2(pd, &mut p2) };
        if drm.has_render == 0 { return None; }
        let modifiers = importable(instance, pd, vk::Format::B8G8R8A8_UNORM);
        if modifiers.is_empty() { return None; }
        Some(GpuIdentity {
            render_node: format!("/dev/dri/renderD{}", drm.render_minor),
            driver: format!("{} {} ({})", info.driver, info.driver_info, info.name).trim().to_string(),
            modifiers,
            adapter: 0,
        })
    }

    /// The single-plane layouts of `format` this device can import from a dma-buf and copy
    /// from, as its driver lists them (linear among them when it can).
    fn importable(instance: &ash::Instance, pd: vk::PhysicalDevice, format: vk::Format) -> Vec<u64> {
        let mut list = vk::DrmFormatModifierPropertiesListEXT::default();
        let mut fp = vk::FormatProperties2::default().push_next(&mut list);
        unsafe { instance.get_physical_device_format_properties2(pd, format, &mut fp) };
        let n = list.drm_format_modifier_count as usize;
        let mut props = vec![vk::DrmFormatModifierPropertiesEXT::default(); n];
        let mut list = vk::DrmFormatModifierPropertiesListEXT::default().drm_format_modifier_properties(&mut props);
        let mut fp = vk::FormatProperties2::default().push_next(&mut list);
        unsafe { instance.get_physical_device_format_properties2(pd, format, &mut fp) };
        props
            .iter()
            .filter(|p| p.drm_format_modifier_plane_count == 1 && p.drm_format_modifier_tiling_features.contains(vk::FormatFeatureFlags::TRANSFER_SRC | vk::FormatFeatureFlags::SAMPLED_IMAGE))
            .map(|p| p.drm_format_modifier)
            .filter(|m| {
                let mut drm = vk::PhysicalDeviceImageDrmFormatModifierInfoEXT::default().drm_format_modifier(*m).sharing_mode(vk::SharingMode::EXCLUSIVE);
                let mut ext = vk::PhysicalDeviceExternalImageFormatInfo::default().handle_type(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT);
                let info = vk::PhysicalDeviceImageFormatInfo2::default().format(format).ty(vk::ImageType::TYPE_2D).tiling(vk::ImageTiling::DRM_FORMAT_MODIFIER_EXT)
                    .usage(vk::ImageUsageFlags::TRANSFER_SRC | vk::ImageUsageFlags::SAMPLED).push_next(&mut drm).push_next(&mut ext);
                let mut eprops = vk::ExternalImageFormatProperties::default();
                let mut out = vk::ImageFormatProperties2::default().push_next(&mut eprops);
                let ok = unsafe { instance.get_physical_device_image_format_properties2(pd, &info, &mut out) }.is_ok();
                ok && eprops.external_memory_properties.external_memory_features.contains(vk::ExternalMemoryFeatureFlags::IMPORTABLE)
            })
            .collect()
    }

    /// The slot as an image of this device, with the layout the host gave, and as a wgpu
    /// texture that owns it. The fd is the import's: closed with it, or here on a refusal.
    pub(super) unsafe fn import(device: &wgpu::Device, desc: &PageSlotDesc, handle: PageSlotHandle) -> Result<Option<Imported>> {
        let Some(hal) = (unsafe { device.as_hal::<Vulkan>() }) else { return Ok(None) };
        let raw = hal.raw_device();
        let instance = hal.shared_instance().raw_instance();
        let fd = handle.into_raw_fd();
        let close = |why: String| -> anyhow::Error { unsafe { libc::close(fd) }; anyhow::anyhow!(why) };
        let (w, h) = (desc.width, desc.height);
        // The layout inside the buffer's real size (a dma-buf's size is its end).
        let size = unsafe { libc::lseek(fd, 0, libc::SEEK_END) };
        let end = desc.offset as u64 + desc.stride as u64 * h as u64;
        if size <= 0 || end > size as u64 {
            return Err(close(format!("{w}x{h} at stride {} offset {} is past the buffer's {size} bytes", desc.stride, desc.offset)));
        }
        let bgra = desc.format == PageFormat::Bgra;
        let vk_format = if bgra { vk::Format::B8G8R8A8_UNORM } else { vk::Format::R8G8B8A8_UNORM };
        let layouts = [vk::SubresourceLayout { offset: desc.offset as u64, row_pitch: desc.stride as u64, ..Default::default() }];
        let mut explicit = vk::ImageDrmFormatModifierExplicitCreateInfoEXT::default().drm_format_modifier(desc.modifier).plane_layouts(&layouts);
        let mut ext = vk::ExternalMemoryImageCreateInfo::default().handle_types(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT);
        let info = vk::ImageCreateInfo::default()
            .image_type(vk::ImageType::TYPE_2D)
            .format(vk_format)
            .extent(vk::Extent3D { width: w, height: h, depth: 1 })
            .mip_levels(1)
            .array_layers(1)
            .samples(vk::SampleCountFlags::TYPE_1)
            .tiling(vk::ImageTiling::DRM_FORMAT_MODIFIER_EXT)
            .usage(vk::ImageUsageFlags::TRANSFER_SRC | vk::ImageUsageFlags::SAMPLED)
            .sharing_mode(vk::SharingMode::EXCLUSIVE)
            .push_next(&mut explicit)
            .push_next(&mut ext);
        let image = unsafe { raw.create_image(&info, None) }.map_err(|e| close(format!("the slot's image: {e}")))?;
        let req = unsafe { raw.get_image_memory_requirements(image) };
        let fd_ext = ash::khr::external_memory_fd::Device::new(instance, raw);
        let mut fdp = vk::MemoryFdPropertiesKHR::default();
        if let Err(e) = unsafe { fd_ext.get_memory_fd_properties(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT, fd, &mut fdp) } {
            unsafe { raw.destroy_image(image, None) };
            return Err(close(format!("the slot's fd: {e}")));
        }
        let mp = unsafe { instance.get_physical_device_memory_properties(hal.raw_physical_device()) };
        let bits = req.memory_type_bits & fdp.memory_type_bits;
        let Some(ty) = (0..mp.memory_type_count).find(|i| bits & (1 << i) != 0) else {
            unsafe { raw.destroy_image(image, None) };
            return Err(close("no memory type takes the slot".into()));
        };
        let mut import = vk::ImportMemoryFdInfoKHR::default().handle_type(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT).fd(fd);
        let mut dedicated = vk::MemoryDedicatedAllocateInfo::default().image(image);
        let alloc = vk::MemoryAllocateInfo::default().allocation_size(req.size).memory_type_index(ty).push_next(&mut import).push_next(&mut dedicated);
        // From here the fd is Vulkan's (on success).
        let mem = match unsafe { raw.allocate_memory(&alloc, None) } {
            Ok(m) => m,
            Err(e) => {
                unsafe { raw.destroy_image(image, None) };
                return Err(close(format!("the slot's memory: {e}")));
            }
        };
        if let Err(e) = unsafe { raw.bind_image_memory(image, mem, 0) } {
            unsafe { raw.destroy_image(image, None); raw.free_memory(mem, None) };
            anyhow::bail!("binding the slot: {e}");
        }
        let format = texture_format(desc.format);
        let size = wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 };
        let hal_texture = unsafe {
            hal.texture_from_raw(
                image,
                &wgpu::hal::TextureDescriptor {
                    label: Some("page slot"),
                    size,
                    mip_level_count: 1,
                    sample_count: 1,
                    dimension: wgpu::TextureDimension::D2,
                    format,
                    usage: EXTERNAL_STATE,
                    memory_flags: wgpu::hal::MemoryFlags::empty(),
                    view_formats: vec![],
                },
                None,
                wgpu::hal::vulkan::TextureMemory::Dedicated(mem),
            )
        };
        drop(hal);
        let texture = unsafe {
            device.create_texture_from_hal::<Vulkan>(
                hal_texture,
                &wgpu::TextureDescriptor {
                    label: Some("page slot"),
                    size,
                    mip_level_count: 1,
                    sample_count: 1,
                    dimension: wgpu::TextureDimension::D2,
                    format,
                    usage: wgpu::TextureUsages::COPY_SRC | wgpu::TextureUsages::TEXTURE_BINDING,
                    view_formats: &[],
                },
                EXTERNAL_STATE,
            )
        };
        Ok(Some(Imported { texture, image, width: w, height: h }))
    }

    /// The slot's ownership taken from the external queue (`acquire`) or given back, in a
    /// command buffer of its own.
    fn ownership(device: &wgpu::Device, image: vk::Image, acquire: bool) -> Result<wgpu::CommandBuffer> {
        let (raw, family) = unsafe {
            let h = device.as_hal::<Vulkan>().ok_or_else(|| anyhow::anyhow!("not on Vulkan"))?;
            (h.raw_device().clone(), h.queue_family_index())
        };
        let (from, to) = if acquire { (vk::QUEUE_FAMILY_EXTERNAL, family) } else { (family, vk::QUEUE_FAMILY_EXTERNAL) };
        let range = vk::ImageSubresourceRange { aspect_mask: vk::ImageAspectFlags::COLOR, base_mip_level: 0, level_count: 1, base_array_layer: 0, layer_count: 1 };
        let barrier = vk::ImageMemoryBarrier::default()
            .image(image)
            .subresource_range(range)
            .src_queue_family_index(from)
            .dst_queue_family_index(to)
            .old_layout(vk::ImageLayout::GENERAL)
            .new_layout(vk::ImageLayout::GENERAL)
            .src_access_mask(if acquire { vk::AccessFlags::empty() } else { vk::AccessFlags::MEMORY_READ })
            .dst_access_mask(if acquire { vk::AccessFlags::MEMORY_READ } else { vk::AccessFlags::empty() });
        let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("page slot ownership") });
        unsafe {
            enc.as_hal_mut::<Vulkan, _, _>(|e| {
                if let Some(e) = e {
                    raw.cmd_pipeline_barrier(
                        e.raw_handle(),
                        if acquire { vk::PipelineStageFlags::TOP_OF_PIPE } else { vk::PipelineStageFlags::ALL_COMMANDS },
                        if acquire { vk::PipelineStageFlags::ALL_COMMANDS } else { vk::PipelineStageFlags::BOTTOM_OF_PIPE },
                        vk::DependencyFlags::empty(),
                        &[],
                        &[],
                        &[barrier],
                    );
                }
            });
        }
        Ok(enc.finish())
    }

    /// The copy, between the two ownership barriers, in one submission.
    pub(super) unsafe fn copy(device: &wgpu::Device, queue: &wgpu::Queue, s: &Imported, target: &wgpu::Texture, at: (u32, u32), r: (u32, u32, u32, u32)) -> Result<wgpu::SubmissionIndex> {
        let acquire = ownership(device, s.image, true)?;
        let release = ownership(device, s.image, false)?;
        let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("page slot copy") });
        enc.copy_texture_to_texture(
            wgpu::TexelCopyTextureInfo { texture: &s.texture, mip_level: 0, origin: wgpu::Origin3d { x: r.0, y: r.1, z: 0 }, aspect: wgpu::TextureAspect::All },
            wgpu::TexelCopyTextureInfo { texture: target, mip_level: 0, origin: wgpu::Origin3d { x: at.0 + r.0, y: at.1 + r.1, z: 0 }, aspect: wgpu::TextureAspect::All },
            wgpu::Extent3d { width: r.2, height: r.3, depth_or_array_layers: 1 },
        );
        enc.transition_resources(std::iter::empty(), std::iter::once(wgpu::TextureTransition { texture: &s.texture, selector: None, state: EXTERNAL_STATE }));
        Ok(queue.submit([acquire, enc.finish(), release]))
    }
}
