//! crundi patch (h): the browser host's slots in wgpu's atlas (vendor/gpui/PATCH.md (h),
//! docs/build/redesign-8-gpu.md 7.1). A slot is made here as the host makes one (an
//! exportable image of one uncompressed layout, by ash, on the device whose render node the
//! atlas names), filled on the GPU, exported as a dma-buf, then imported by the atlas, copied
//! into a page texture and read back. Linux only; each test passes as skipped on a machine
//! with no Vulkan device that can import dma-bufs (CI's software Vulkan may not).

#![cfg(target_os = "linux")]

use ash::vk;
use gpui::{Bounds, DevicePixels, PageFormat, PageSlotDesc, PlatformAtlas, Point, Size};
use gpui_wgpu::{wgpu, WgpuAtlas};
use std::os::fd::{FromRawFd, OwnedFd};
use std::sync::{mpsc, Arc};
use std::time::Duration;

fn rect(x: i32, y: i32, w: i32, h: i32) -> Bounds<DevicePixels> {
    Bounds { origin: Point { x: DevicePixels(x), y: DevicePixels(y) }, size: Size { width: DevicePixels(w), height: DevicePixels(h) } }
}

/// The atlas on a Vulkan device with dma-buf import, as the client's renderer asks for it.
fn atlas() -> Option<WgpuAtlas> {
    let made = gpui::block_on(async {
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
            backends: wgpu::Backends::VULKAN,
            flags: wgpu::InstanceFlags::default(),
            backend_options: wgpu::BackendOptions::default(),
            memory_budget_thresholds: wgpu::MemoryBudgetThresholds::default(),
            display: None,
        });
        let adapter = instance
            .request_adapter(&wgpu::RequestAdapterOptions { power_preference: wgpu::PowerPreference::LowPower, compatible_surface: None, force_fallback_adapter: false, apply_limit_buckets: false })
            .await
            .map_err(|e| format!("no Vulkan adapter: {e}"))?;
        if !adapter.features().contains(wgpu::Features::VULKAN_EXTERNAL_MEMORY_DMA_BUF) {
            return Err(format!("{}: no dma-buf import", adapter.get_info().name));
        }
        let (device, queue) = adapter
            .request_device(&wgpu::DeviceDescriptor {
                label: Some("page_slots_test"),
                required_features: wgpu::Features::VULKAN_EXTERNAL_MEMORY_DMA_BUF,
                required_limits: wgpu::Limits::downlevel_defaults().using_resolution(adapter.limits()).using_alignment(adapter.limits()),
                memory_hints: wgpu::MemoryHints::MemoryUsage,
                trace: wgpu::Trace::Off,
                experimental_features: wgpu::ExperimentalFeatures::disabled(),
            })
            .await
            .map_err(|e| format!("no device: {e}"))?;
        Ok::<_, String>(WgpuAtlas::new(Arc::new(device), Arc::new(queue), wgpu::TextureFormat::Bgra8Unorm).with_gpu_of(&adapter))
    });
    match made {
        Ok(a) if a.page_gpu().is_some() => Some(a),
        Ok(_) => { eprintln!("skipped: the device names no render node or importable layout"); None }
        Err(e) => { eprintln!("skipped: {e}"); None }
    }
}

/// The host's side, made small: a device on the render node, an exportable slot.
struct Host {
    _entry: ash::Entry,
    instance: ash::Instance,
    device: ash::Device,
    queue: vk::Queue,
    pool: vk::CommandPool,
    mem: vk::PhysicalDeviceMemoryProperties,
    fd_ext: ash::khr::external_memory_fd::Device,
    mod_ext: ash::ext::image_drm_format_modifier::Device,
    family: u32,
}

impl Host {
    fn open(node: &str) -> Option<Host> {
        let entry = unsafe { ash::Entry::load() }.ok()?;
        let app = vk::ApplicationInfo::default().api_version(vk::API_VERSION_1_2);
        let instance = unsafe { entry.create_instance(&vk::InstanceCreateInfo::default().application_info(&app), None) }.ok()?;
        for pd in unsafe { instance.enumerate_physical_devices() }.ok()? {
            let mut drm = vk::PhysicalDeviceDrmPropertiesEXT::default();
            let mut p2 = vk::PhysicalDeviceProperties2::default().push_next(&mut drm);
            unsafe { instance.get_physical_device_properties2(pd, &mut p2) };
            if drm.has_render == 0 || format!("/dev/dri/renderD{}", drm.render_minor) != node { continue; }
            let names = [ash::khr::external_memory_fd::NAME.as_ptr(), ash::ext::external_memory_dma_buf::NAME.as_ptr(), ash::ext::image_drm_format_modifier::NAME.as_ptr()];
            let family = unsafe { instance.get_physical_device_queue_family_properties(pd) }.iter().position(|q| q.queue_flags.contains(vk::QueueFlags::GRAPHICS))? as u32;
            let prio = [1.0f32];
            let qci = [vk::DeviceQueueCreateInfo::default().queue_family_index(family).queue_priorities(&prio)];
            let device = unsafe { instance.create_device(pd, &vk::DeviceCreateInfo::default().queue_create_infos(&qci).enabled_extension_names(&names), None) }.ok()?;
            let queue = unsafe { device.get_device_queue(family, 0) };
            let pool = unsafe { device.create_command_pool(&vk::CommandPoolCreateInfo::default().queue_family_index(family), None) }.ok()?;
            let mem = unsafe { instance.get_physical_device_memory_properties(pd) };
            return Some(Host {
                fd_ext: ash::khr::external_memory_fd::Device::new(&instance, &device),
                mod_ext: ash::ext::image_drm_format_modifier::Device::new(&instance, &device),
                _entry: entry, instance, device, queue, pool, mem, family,
            });
        }
        None
    }

    fn memory_type(&self, bits: u32, want: vk::MemoryPropertyFlags) -> Option<u32> {
        (0..self.mem.memory_type_count).find(|i| bits & (1 << i) != 0 && self.mem.memory_types[*i as usize].property_flags.contains(want))
    }

    /// A `w` x `h` BGRA slot of layout `modifier`, holding `px` (packed BGRA), given to the
    /// external queue; its fd and description.
    fn slot(&self, w: u32, h: u32, modifier: u64, px: &[u8]) -> Result<(OwnedFd, PageSlotDesc), String> {
        let d = &self.device;
        let mods = [modifier];
        let mut list = vk::ImageDrmFormatModifierListCreateInfoEXT::default().drm_format_modifiers(&mods);
        let mut ext = vk::ExternalMemoryImageCreateInfo::default().handle_types(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT);
        let info = vk::ImageCreateInfo::default().image_type(vk::ImageType::TYPE_2D).format(vk::Format::B8G8R8A8_UNORM)
            .extent(vk::Extent3D { width: w, height: h, depth: 1 }).mip_levels(1).array_layers(1).samples(vk::SampleCountFlags::TYPE_1)
            .tiling(vk::ImageTiling::DRM_FORMAT_MODIFIER_EXT).usage(vk::ImageUsageFlags::TRANSFER_DST | vk::ImageUsageFlags::TRANSFER_SRC)
            .sharing_mode(vk::SharingMode::EXCLUSIVE).push_next(&mut list).push_next(&mut ext);
        let image = unsafe { d.create_image(&info, None) }.map_err(|e| format!("slot image: {e}"))?;
        let req = unsafe { d.get_image_memory_requirements(image) };
        let ty = self.memory_type(req.memory_type_bits, vk::MemoryPropertyFlags::DEVICE_LOCAL).ok_or("no memory type")?;
        let mut export = vk::ExportMemoryAllocateInfo::default().handle_types(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT);
        let mut dedicated = vk::MemoryDedicatedAllocateInfo::default().image(image);
        let mem = unsafe { d.allocate_memory(&vk::MemoryAllocateInfo::default().allocation_size(req.size).memory_type_index(ty).push_next(&mut export).push_next(&mut dedicated), None) }.map_err(|e| format!("slot memory: {e}"))?;
        unsafe { d.bind_image_memory(image, mem, 0) }.map_err(|e| e.to_string())?;
        let mut mp = vk::ImageDrmFormatModifierPropertiesEXT::default();
        unsafe { self.mod_ext.get_image_drm_format_modifier_properties(image, &mut mp) }.map_err(|e| e.to_string())?;
        let layout = unsafe { d.get_image_subresource_layout(image, vk::ImageSubresource { aspect_mask: vk::ImageAspectFlags::MEMORY_PLANE_0_EXT, mip_level: 0, array_layer: 0 }) };
        // The pixels through a buffer, copied on the GPU (the tiling is the driver's).
        let buf = unsafe { d.create_buffer(&vk::BufferCreateInfo::default().size(px.len() as u64).usage(vk::BufferUsageFlags::TRANSFER_SRC), None) }.map_err(|e| e.to_string())?;
        let breq = unsafe { d.get_buffer_memory_requirements(buf) };
        let bty = self.memory_type(breq.memory_type_bits, vk::MemoryPropertyFlags::HOST_VISIBLE | vk::MemoryPropertyFlags::HOST_COHERENT).ok_or("no host memory")?;
        let bmem = unsafe { d.allocate_memory(&vk::MemoryAllocateInfo::default().allocation_size(breq.size).memory_type_index(bty), None) }.map_err(|e| e.to_string())?;
        unsafe {
            d.bind_buffer_memory(buf, bmem, 0).map_err(|e| e.to_string())?;
            let p = d.map_memory(bmem, 0, px.len() as u64, vk::MemoryMapFlags::empty()).map_err(|e| e.to_string())? as *mut u8;
            std::ptr::copy_nonoverlapping(px.as_ptr(), p, px.len());
            d.unmap_memory(bmem);
        }
        let cb = unsafe { d.allocate_command_buffers(&vk::CommandBufferAllocateInfo::default().command_pool(self.pool).command_buffer_count(1)) }.map_err(|e| e.to_string())?[0];
        let range = vk::ImageSubresourceRange { aspect_mask: vk::ImageAspectFlags::COLOR, base_mip_level: 0, level_count: 1, base_array_layer: 0, layer_count: 1 };
        let to_general = vk::ImageMemoryBarrier::default().image(image).subresource_range(range).old_layout(vk::ImageLayout::UNDEFINED).new_layout(vk::ImageLayout::GENERAL)
            .src_queue_family_index(vk::QUEUE_FAMILY_IGNORED).dst_queue_family_index(vk::QUEUE_FAMILY_IGNORED).dst_access_mask(vk::AccessFlags::TRANSFER_WRITE);
        let release = vk::ImageMemoryBarrier::default().image(image).subresource_range(range).old_layout(vk::ImageLayout::GENERAL).new_layout(vk::ImageLayout::GENERAL)
            .src_queue_family_index(self.family).dst_queue_family_index(vk::QUEUE_FAMILY_EXTERNAL).src_access_mask(vk::AccessFlags::TRANSFER_WRITE);
        let layers = vk::ImageSubresourceLayers { aspect_mask: vk::ImageAspectFlags::COLOR, mip_level: 0, base_array_layer: 0, layer_count: 1 };
        let region = vk::BufferImageCopy { buffer_offset: 0, buffer_row_length: w, buffer_image_height: h, image_subresource: layers, image_offset: vk::Offset3D::default(), image_extent: vk::Extent3D { width: w, height: h, depth: 1 } };
        let fence = unsafe { d.create_fence(&vk::FenceCreateInfo::default(), None) }.map_err(|e| e.to_string())?;
        unsafe {
            d.begin_command_buffer(cb, &vk::CommandBufferBeginInfo::default()).map_err(|e| e.to_string())?;
            d.cmd_pipeline_barrier(cb, vk::PipelineStageFlags::TOP_OF_PIPE, vk::PipelineStageFlags::TRANSFER, vk::DependencyFlags::empty(), &[], &[], &[to_general]);
            d.cmd_copy_buffer_to_image(cb, buf, image, vk::ImageLayout::GENERAL, &[region]);
            d.cmd_pipeline_barrier(cb, vk::PipelineStageFlags::TRANSFER, vk::PipelineStageFlags::BOTTOM_OF_PIPE, vk::DependencyFlags::empty(), &[], &[], &[release]);
            d.end_command_buffer(cb).map_err(|e| e.to_string())?;
            d.queue_submit(self.queue, &[vk::SubmitInfo::default().command_buffers(&[cb])], fence).map_err(|e| e.to_string())?;
            d.wait_for_fences(&[fence], true, 2_000_000_000).map_err(|e| e.to_string())?;
        }
        let fd = unsafe { self.fd_ext.get_memory_fd(&vk::MemoryGetFdInfoKHR::default().memory(mem).handle_type(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT)) }.map_err(|e| e.to_string())?;
        // (The image and memory live on with the host, as a slot does; the test's end frees all.)
        let desc = PageSlotDesc { width: w, height: h, format: PageFormat::Bgra, stride: layout.row_pitch as u32, offset: layout.offset as u32, modifier: mp.drm_format_modifier };
        Ok((unsafe { OwnedFd::from_raw_fd(fd) }, desc))
    }
}

impl Drop for Host {
    fn drop(&mut self) {
        unsafe {
            let _ = self.device.device_wait_idle();
            self.device.destroy_command_pool(self.pool, None);
            self.device.destroy_device(None);
            self.instance.destroy_instance(None);
        }
    }
}

/// A picture where every pixel differs from its neighbours (a wrong stride or tiling shows).
fn picture(w: u32, h: u32, seed: u8) -> Vec<u8> {
    let mut v = Vec::with_capacity((w * h * 4) as usize);
    for y in 0..h { for x in 0..w { v.extend_from_slice(&[(x * 4) as u8 ^ seed, (y * 4) as u8, ((x + y) * 2) as u8, 255]); } }
    v
}

/// The layout to make the slot in: the atlas's first uncompressed one (AMD without DCC,
/// linear), as the host picks it.
fn layout(mods: &[u64]) -> u64 {
    mods.iter().copied().find(|m| *m != 0 && !(m >> 56 == 0x02 && m & (1 << 13) != 0) && (m >> 56 == 0x02 || m >> 56 == 0x01)).unwrap_or(0)
}

#[test]
fn a_slot_is_imported_copied_and_read_back() {
    let Some(atlas) = atlas() else { return };
    let gpu = atlas.page_gpu().unwrap();
    let Some(host) = Host::open(&gpu.render_node) else { eprintln!("skipped: no host device on {}", gpu.render_node); return };
    let (w, h) = (128u32, 64u32);
    for modifier in [layout(&gpu.modifiers), 0] {
        if modifier != 0 && !gpu.modifiers.contains(&modifier) { continue; }
        let px = picture(w, h, 0);
        let (fd, desc) = match host.slot(w, h, modifier, &px) { Ok(x) => x, Err(e) => { eprintln!("skipped layout 0x{modifier:x}: {e}"); continue } };
        let slot = atlas.import_page_slot(&desc, fd).expect("imported").expect("supported");
        assert!(atlas.page_slot_live(slot));
        // The page texture the frame's size (smaller than the slot: the used part).
        let page = atlas.new_page_texture_as(Size { width: DevicePixels(100), height: DevicePixels(50) }, PageFormat::Bgra).unwrap().expect("a page texture");
        let (tx, rx) = mpsc::channel();
        assert!(atlas.copy_page_slot(&page, slot, rect(0, 0, 100, 50), Box::new(move |ok| { let _ = tx.send(ok); })).unwrap());
        // Done comes without anything else polling the device (the atlas's waiter).
        assert_eq!(rx.recv_timeout(Duration::from_secs(2)), Ok(true), "the copy's done");
        let back = atlas.read_page_texture(&page).unwrap().expect("read back");
        for y in 0..50usize { for x in 0..100usize {
            let s = (y * w as usize + x) * 4;
            assert_eq!(back[(y * 100 + x) * 4..(y * 100 + x) * 4 + 4], px[s..s + 4], "layout 0x{modifier:x} at {x},{y}");
        } }
        // A rectangle only: the rest stays as it was.
        let (fd2, desc2) = host.slot(w, h, modifier, &picture(w, h, 0x55)).expect("a second slot");
        let slot2 = atlas.import_page_slot(&desc2, fd2).unwrap().unwrap();
        let (tx, rx) = mpsc::channel();
        assert!(atlas.copy_page_slot(&page, slot2, rect(10, 5, 20, 7), Box::new(move |ok| { let _ = tx.send(ok); })).unwrap());
        assert_eq!(rx.recv_timeout(Duration::from_secs(2)), Ok(true));
        let back = atlas.read_page_texture(&page).unwrap().unwrap();
        let other = picture(w, h, 0x55);
        for y in 0..50usize { for x in 0..100usize {
            let s = (y * w as usize + x) * 4;
            let want = if (10..30).contains(&x) && (5..12).contains(&y) { &other[s..s + 4] } else { &px[s..s + 4] };
            assert_eq!(&back[(y * 100 + x) * 4..(y * 100 + x) * 4 + 4], want, "after the rectangle, at {x},{y}");
        } }
        // Outside the slot, another format's texture: refused.
        assert!(atlas.copy_page_slot(&page, slot, rect(0, 0, 100, 50), Box::new(|_| {})).unwrap());
        let big = atlas.new_page_texture_as(Size { width: DevicePixels(200), height: DevicePixels(50) }, PageFormat::Bgra).unwrap().unwrap();
        assert!(atlas.copy_page_slot(&big, slot, rect(0, 0, 200, 50), Box::new(|_| {})).is_err(), "past the slot");
        let rgba = atlas.new_page_texture_as(Size { width: DevicePixels(100), height: DevicePixels(50) }, PageFormat::Rgba).unwrap().unwrap();
        assert!(atlas.copy_page_slot(&rgba, slot, rect(0, 0, 10, 10), Box::new(|_| {})).is_err(), "another format");
        // Dropped: no longer live, no copy.
        atlas.drop_page_slot(slot);
        assert!(!atlas.page_slot_live(slot));
        assert!(!atlas.copy_page_slot(&page, slot, rect(0, 0, 1, 1), Box::new(|_| {})).unwrap());
        atlas.drop_page_slot(slot2);
        eprintln!("layout 0x{modifier:016x}: imported, copied, read back right");
    }
}

#[test]
fn a_layout_the_device_cannot_take_is_refused() {
    let Some(atlas) = atlas() else { return };
    let gpu = atlas.page_gpu().unwrap();
    let Some(host) = Host::open(&gpu.render_node) else { return };
    let (fd, desc) = match host.slot(64, 64, 0, &picture(64, 64, 1)) { Ok(x) => x, Err(e) => { eprintln!("skipped: {e}"); return } };
    // A vendor's layout nobody makes, and a stride past the buffer: refused, not imported.
    let bad = PageSlotDesc { modifier: 0x0500_0000_0000_0001, ..desc.clone() };
    assert!(atlas.import_page_slot(&bad, fd.try_clone().unwrap()).is_err());
    let past = PageSlotDesc { stride: 1 << 20, ..desc.clone() };
    assert!(atlas.import_page_slot(&past, fd.try_clone().unwrap()).is_err());
    // The right one still is.
    assert!(atlas.import_page_slot(&desc, fd).unwrap().is_some());
}
