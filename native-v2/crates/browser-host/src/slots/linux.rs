//! The host's Vulkan (ash), on the app's GPU (redesign-8-gpu.md 3.3): CEF's frame (a
//! dma-buf) imported, copied on the GPU into a slot, an exportable image of one uncompressed
//! layout whose fd went to the app once. Every wait has a limit of 100 ms. From the probe of
//! section 5 (its result is 5.1), which in turn follows the `cef` crate's
//! osr_texture_import/dmabuf.rs and vulkan.rs (cef-rs, Apache-2.0 or MIT).

use crate::gpu::{SlotDesc, MOD_INVALID};
use ash::vk;
use std::cell::Cell;
use std::os::fd::{FromRawFd, OwnedFd, RawFd};
use std::rc::Rc;

/// The 100 ms of every wait (3.3), in Vulkan's nanoseconds.
const WAIT_NS: u64 = 100_000_000;

/// What went wrong, and whether the device was lost with it.
#[derive(Debug)]
pub struct Fault { pub why: String, pub lost: bool }

impl Fault {
    fn new(why: impl Into<String>) -> Fault { Fault { why: why.into(), lost: false } }
    fn vk(what: &str, e: vk::Result) -> Fault { Fault { why: format!("{what}: {e}"), lost: e == vk::Result::ERROR_DEVICE_LOST } }
}

/// The host's device on the app's GPU, with one command buffer and its fence.
pub struct Gpu {
    _entry: ash::Entry,
    instance: ash::Instance,
    pd: vk::PhysicalDevice,
    device: ash::Device,
    queue: vk::Queue,
    family: u32,
    /// The queue family CEF's buffers come from (foreign when the driver has it).
    foreign: u32,
    fd_ext: ash::khr::external_memory_fd::Device,
    mod_ext: ash::ext::image_drm_format_modifier::Device,
    pool: vk::CommandPool,
    cmd: vk::CommandBuffer,
    fence: vk::Fence,
    mem: vk::PhysicalDeviceMemoryProperties,
    /// A submission that outlived its 100 ms: waited for before the buffer is used again.
    pending: Cell<bool>,
    /// In words: the device, its driver, its node.
    pub words: String,
}

impl Drop for Gpu {
    fn drop(&mut self) {
        unsafe {
            let _ = self.device.wait_for_fences(&[self.fence], true, WAIT_NS);
            self.device.destroy_fence(self.fence, None);
            self.device.destroy_command_pool(self.pool, None);
            self.device.destroy_device(None);
            self.instance.destroy_instance(None);
        }
    }
}

/// What a slot crosses to the app with: its dma-buf's fd.
pub type Handle = OwnedFd;

/// A slot's (or the check's) message, its fd beside it on the link (`SCM_RIGHTS`).
pub fn send(ev: &crate::ipc::Ev, fd: OwnedFd) { crate::host::emit_fd(ev, Some(fd)); }

/// A device on the app's GPU: the physical device whose render node is the app's.
pub fn open(app: &crate::gpu::GpuIdentity) -> Result<Rc<Gpu>, String> { open_node(&app.render_node) }

/// A device on the physical device whose render node is `node`.
fn open_node(node: &str) -> Result<Rc<Gpu>, String> {
    let entry = unsafe { ash::Entry::load() }.map_err(|e| format!("no Vulkan loader: {e}"))?;
    let app = vk::ApplicationInfo::default().api_version(vk::API_VERSION_1_2);
    let instance = unsafe { entry.create_instance(&vk::InstanceCreateInfo::default().application_info(&app), None) }.map_err(|e| format!("vkCreateInstance: {e}"))?;
    let mut seen = Vec::new();
    let pds = unsafe { instance.enumerate_physical_devices() }.unwrap_or_default();
    for pd in pds {
        let exts: Vec<String> = unsafe { instance.enumerate_device_extension_properties(pd) }.unwrap_or_default().iter()
            .map(|e| e.extension_name_as_c_str().unwrap_or_default().to_string_lossy().into_owned()).collect();
        let has = |n: &std::ffi::CStr| exts.iter().any(|e| e.as_bytes() == n.to_bytes());
        let mut driver = vk::PhysicalDeviceDriverProperties::default();
        let mut drm = vk::PhysicalDeviceDrmPropertiesEXT::default();
        let mut p2 = vk::PhysicalDeviceProperties2::default().push_next(&mut driver);
        if has(ash::ext::physical_device_drm::NAME) { p2 = p2.push_next(&mut drm); }
        unsafe { instance.get_physical_device_properties2(pd, &mut p2) };
        let props = p2.properties;
        let name = props.device_name_as_c_str().unwrap_or_default().to_string_lossy().into_owned();
        let at = if drm.has_render != 0 { format!("/dev/dri/renderD{}", drm.render_minor) } else { "no render node".into() };
        let words = format!("{name} [{:04x}:{:04x}], {} {}, {at}", props.vendor_id, props.device_id,
            driver.driver_name_as_c_str().unwrap_or_default().to_string_lossy(), driver.driver_info_as_c_str().unwrap_or_default().to_string_lossy());
        seen.push(words.clone());
        if at != node { continue; }
        let need = [ash::khr::external_memory_fd::NAME, ash::ext::external_memory_dma_buf::NAME, ash::ext::image_drm_format_modifier::NAME];
        if let Some(n) = need.iter().find(|n| !has(n)) {
            unsafe { instance.destroy_instance(None) };
            return Err(format!("{words}: no {}", n.to_string_lossy()));
        }
        let foreign_ok = has(ash::ext::queue_family_foreign::NAME);
        let mut names: Vec<*const std::ffi::c_char> = need.iter().map(|n| n.as_ptr()).collect();
        if foreign_ok { names.push(ash::ext::queue_family_foreign::NAME.as_ptr()); }
        let Some(family) = unsafe { instance.get_physical_device_queue_family_properties(pd) }.iter().position(|q| q.queue_flags.contains(vk::QueueFlags::GRAPHICS)) else {
            unsafe { instance.destroy_instance(None) };
            return Err(format!("{words}: no graphics queue"));
        };
        let family = family as u32;
        let prio = [1.0f32];
        let qci = [vk::DeviceQueueCreateInfo::default().queue_family_index(family).queue_priorities(&prio)];
        let device = match unsafe { instance.create_device(pd, &vk::DeviceCreateInfo::default().queue_create_infos(&qci).enabled_extension_names(&names), None) } {
            Ok(d) => d,
            Err(e) => { unsafe { instance.destroy_instance(None) }; return Err(format!("vkCreateDevice on {words}: {e}")); }
        };
        let queue = unsafe { device.get_device_queue(family, 0) };
        let made = (|| unsafe {
            let pool = device.create_command_pool(&vk::CommandPoolCreateInfo::default().queue_family_index(family).flags(vk::CommandPoolCreateFlags::RESET_COMMAND_BUFFER), None)?;
            let cmd = device.allocate_command_buffers(&vk::CommandBufferAllocateInfo::default().command_pool(pool).command_buffer_count(1))?[0];
            let fence = device.create_fence(&vk::FenceCreateInfo::default(), None)?;
            Ok::<_, vk::Result>((pool, cmd, fence))
        })();
        let (pool, cmd, fence) = match made {
            Ok(x) => x,
            Err(e) => { unsafe { device.destroy_device(None); instance.destroy_instance(None) }; return Err(format!("the host's command buffer: {e}")); }
        };
        let mem = unsafe { instance.get_physical_device_memory_properties(pd) };
        return Ok(Rc::new(Gpu {
            fd_ext: ash::khr::external_memory_fd::Device::new(&instance, &device),
            mod_ext: ash::ext::image_drm_format_modifier::Device::new(&instance, &device),
            _entry: entry, instance, pd, device, queue, family,
            foreign: if foreign_ok { vk::QUEUE_FAMILY_FOREIGN_EXT } else { vk::QUEUE_FAMILY_EXTERNAL },
            pool, cmd, fence, mem, pending: Cell::new(false), words,
        }));
    }
    unsafe { instance.destroy_instance(None) };
    Err(format!("no Vulkan device on {node}; devices: {}", if seen.is_empty() { "none".into() } else { seen.join("; ") }))
}

fn vk_format(bgra: bool) -> vk::Format { if bgra { vk::Format::B8G8R8A8_UNORM } else { vk::Format::R8G8B8A8_UNORM } }

const COLOR: vk::ImageSubresourceRange = vk::ImageSubresourceRange { aspect_mask: vk::ImageAspectFlags::COLOR, base_mip_level: 0, level_count: 1, base_array_layer: 0, layer_count: 1 };
const LAYERS: vk::ImageSubresourceLayers = vk::ImageSubresourceLayers { aspect_mask: vk::ImageAspectFlags::COLOR, mip_level: 0, base_array_layer: 0, layer_count: 1 };

/// An image barrier in GENERAL layout, moving `img` from queue family `from` to `to`.
fn barrier(img: vk::Image, from: u32, to: u32, old: vk::ImageLayout, src: vk::AccessFlags, dst: vk::AccessFlags) -> vk::ImageMemoryBarrier<'static> {
    vk::ImageMemoryBarrier::default().image(img).subresource_range(COLOR).src_queue_family_index(from).dst_queue_family_index(to)
        .old_layout(old).new_layout(vk::ImageLayout::GENERAL).src_access_mask(src).dst_access_mask(dst)
}

impl Gpu {
    fn memory_type(&self, bits: u32, want: vk::MemoryPropertyFlags) -> Option<u32> {
        (0..self.mem.memory_type_count).find(|i| bits & (1 << i) != 0 && self.mem.memory_types[*i as usize].property_flags.contains(want))
    }

    /// The layouts this device can make slots in (one plane, copied to and from, exported
    /// and imported as dma-bufs), the driver's order.
    pub fn slot_modifiers(&self, bgra: bool) -> Vec<u64> {
        let format = vk_format(bgra);
        let mut list = vk::DrmFormatModifierPropertiesListEXT::default();
        let mut fp = vk::FormatProperties2::default().push_next(&mut list);
        unsafe { self.instance.get_physical_device_format_properties2(self.pd, format, &mut fp) };
        let n = list.drm_format_modifier_count as usize;
        let mut props = vec![vk::DrmFormatModifierPropertiesEXT::default(); n];
        let mut list = vk::DrmFormatModifierPropertiesListEXT::default().drm_format_modifier_properties(&mut props);
        let mut fp = vk::FormatProperties2::default().push_next(&mut list);
        unsafe { self.instance.get_physical_device_format_properties2(self.pd, format, &mut fp) };
        let need = vk::FormatFeatureFlags::TRANSFER_DST | vk::FormatFeatureFlags::TRANSFER_SRC;
        props.iter()
            .filter(|p| p.drm_format_modifier_plane_count == 1 && p.drm_format_modifier_tiling_features.contains(need))
            .map(|p| p.drm_format_modifier)
            .filter(|m| self.shareable(format, *m))
            .collect()
    }

    fn shareable(&self, format: vk::Format, m: u64) -> bool {
        let mut drm = vk::PhysicalDeviceImageDrmFormatModifierInfoEXT::default().drm_format_modifier(m).sharing_mode(vk::SharingMode::EXCLUSIVE);
        let mut ext = vk::PhysicalDeviceExternalImageFormatInfo::default().handle_type(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT);
        let info = vk::PhysicalDeviceImageFormatInfo2::default().format(format).ty(vk::ImageType::TYPE_2D).tiling(vk::ImageTiling::DRM_FORMAT_MODIFIER_EXT)
            .usage(vk::ImageUsageFlags::TRANSFER_DST | vk::ImageUsageFlags::TRANSFER_SRC).push_next(&mut drm).push_next(&mut ext);
        let mut eprops = vk::ExternalImageFormatProperties::default();
        let mut out = vk::ImageFormatProperties2::default().push_next(&mut eprops);
        let ok = unsafe { self.instance.get_physical_device_image_format_properties2(self.pd, &info, &mut out) }.is_ok();
        ok && eprops.external_memory_properties.external_memory_features.contains(vk::ExternalMemoryFeatureFlags::EXPORTABLE | vk::ExternalMemoryFeatureFlags::IMPORTABLE)
    }

    /// The slots' layout: the first of the app's list (its order) that this device can make
    /// and that is uncompressed, else linear; None when neither works.
    pub fn pick_layout(&self, app: &[u64], bgra: bool) -> Option<u64> {
        let mine = self.slot_modifiers(bgra);
        app.iter().copied().find(|m| *m != 0 && crate::gpu::uncompressed(*m) && mine.contains(m))
            .or_else(|| mine.contains(&0).then_some(0))
    }

    /// Wait for a submission that outlived its limit before the buffer is reused.
    fn ready(&self) -> Result<(), Fault> {
        if !self.pending.get() { return Ok(()); }
        unsafe { self.device.wait_for_fences(&[self.fence], true, WAIT_NS) }.map_err(|e| Fault::vk("the GPU is still busy with the last copy", e))?;
        let _ = unsafe { self.device.reset_fences(&[self.fence]) };
        self.pending.set(false);
        Ok(())
    }

    /// Record with `f`, submit, wait 100 ms at most.
    fn run(&self, what: &str, f: impl FnOnce(&ash::Device, vk::CommandBuffer)) -> Result<(), Fault> {
        self.ready()?;
        let (d, cb) = (&self.device, self.cmd);
        unsafe {
            d.begin_command_buffer(cb, &vk::CommandBufferBeginInfo::default().flags(vk::CommandBufferUsageFlags::ONE_TIME_SUBMIT)).map_err(|e| Fault::vk(what, e))?;
            f(d, cb);
            d.end_command_buffer(cb).map_err(|e| Fault::vk(what, e))?;
            d.queue_submit(self.queue, &[vk::SubmitInfo::default().command_buffers(&[cb])], self.fence).map_err(|e| Fault::vk(what, e))?;
            match d.wait_for_fences(&[self.fence], true, WAIT_NS) {
                Ok(()) => { let _ = d.reset_fences(&[self.fence]); Ok(()) }
                Err(vk::Result::TIMEOUT) => { self.pending.set(true); Err(Fault::new(format!("{what} did not end in 100 ms"))) }
                Err(e) => Err(Fault::vk(what, e)),
            }
        }
    }

    /// An exportable slot of `w` x `h` in layout `modifier`: its fd, and what the app needs.
    pub fn slot(self: &Rc<Self>, w: u32, h: u32, bgra: bool, modifier: u64) -> Result<(Slot, Handle), Fault> {
        let d = &self.device;
        let mods = [modifier];
        let mut list = vk::ImageDrmFormatModifierListCreateInfoEXT::default().drm_format_modifiers(&mods);
        let mut ext = vk::ExternalMemoryImageCreateInfo::default().handle_types(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT);
        let info = vk::ImageCreateInfo::default().image_type(vk::ImageType::TYPE_2D).format(vk_format(bgra))
            .extent(vk::Extent3D { width: w, height: h, depth: 1 }).mip_levels(1).array_layers(1).samples(vk::SampleCountFlags::TYPE_1)
            .tiling(vk::ImageTiling::DRM_FORMAT_MODIFIER_EXT).usage(vk::ImageUsageFlags::TRANSFER_DST | vk::ImageUsageFlags::TRANSFER_SRC)
            .sharing_mode(vk::SharingMode::EXCLUSIVE).push_next(&mut list).push_next(&mut ext);
        let image = unsafe { d.create_image(&info, None) }.map_err(|e| Fault::vk("a slot's image", e))?;
        let mut slot = Slot { gpu: self.clone(), image, mem: vk::DeviceMemory::null(), desc: SlotDesc { w, h, format: if bgra { "bgra" } else { "rgba" }.into(), stride: 0, offset: 0, modifier, handle: 0 }, fresh: true };
        let req = unsafe { d.get_image_memory_requirements(image) };
        let ty = self.memory_type(req.memory_type_bits, vk::MemoryPropertyFlags::DEVICE_LOCAL).ok_or_else(|| Fault::new("a slot: no memory type"))?;
        let mut export = vk::ExportMemoryAllocateInfo::default().handle_types(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT);
        let mut dedicated = vk::MemoryDedicatedAllocateInfo::default().image(image);
        slot.mem = unsafe { d.allocate_memory(&vk::MemoryAllocateInfo::default().allocation_size(req.size).memory_type_index(ty).push_next(&mut export).push_next(&mut dedicated), None) }.map_err(|e| Fault::vk("a slot's memory", e))?;
        unsafe { d.bind_image_memory(image, slot.mem, 0) }.map_err(|e| Fault::vk("a slot's bind", e))?;
        let mut mp = vk::ImageDrmFormatModifierPropertiesEXT::default();
        unsafe { self.mod_ext.get_image_drm_format_modifier_properties(image, &mut mp) }.map_err(|e| Fault::vk("a slot's layout", e))?;
        let layout = unsafe { d.get_image_subresource_layout(image, vk::ImageSubresource { aspect_mask: vk::ImageAspectFlags::MEMORY_PLANE_0_EXT, mip_level: 0, array_layer: 0 }) };
        let fd = unsafe { self.fd_ext.get_memory_fd(&vk::MemoryGetFdInfoKHR::default().memory(slot.mem).handle_type(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT)) }.map_err(|e| Fault::vk("a slot's fd", e))?;
        slot.desc.modifier = mp.drm_format_modifier;
        slot.desc.stride = layout.row_pitch as u32;
        slot.desc.offset = layout.offset as u32;
        Ok((slot, unsafe { OwnedFd::from_raw_fd(fd) }))
    }

    /// A host-visible buffer of `size` bytes, mapped.
    fn host_buffer(self: &Rc<Self>, size: u64, usage: vk::BufferUsageFlags) -> Result<Staging, Fault> {
        let d = &self.device;
        let buffer = unsafe { d.create_buffer(&vk::BufferCreateInfo::default().size(size).usage(usage), None) }.map_err(|e| Fault::vk("a staging buffer", e))?;
        let mut s = Staging { gpu: self.clone(), buffer, mem: vk::DeviceMemory::null(), ptr: std::ptr::null_mut(), size };
        let req = unsafe { d.get_buffer_memory_requirements(buffer) };
        let ty = self.memory_type(req.memory_type_bits, vk::MemoryPropertyFlags::HOST_VISIBLE | vk::MemoryPropertyFlags::HOST_COHERENT).ok_or_else(|| Fault::new("no host-visible memory"))?;
        s.mem = unsafe { d.allocate_memory(&vk::MemoryAllocateInfo::default().allocation_size(req.size).memory_type_index(ty), None) }.map_err(|e| Fault::vk("a staging buffer's memory", e))?;
        unsafe { d.bind_buffer_memory(buffer, s.mem, 0) }.map_err(|e| Fault::vk("a staging buffer's bind", e))?;
        s.ptr = unsafe { d.map_memory(s.mem, 0, size, vk::MemoryMapFlags::empty()) }.map_err(|e| Fault::vk("mapping a staging buffer", e))? as *mut u8;
        Ok(s)
    }

    /// The check's slot (3.6): `PROBE_SIDE` square, the check's picture written into it on
    /// the GPU (a buffer copied in, so the tiling is the driver's), given to the app's queue.
    pub fn probe(self: &Rc<Self>, app: &[u64]) -> Result<(Slot, Handle), Fault> {
        let side = crate::gpu::PROBE_SIDE;
        let layout = self.pick_layout(app, true).ok_or_else(|| Fault::new("no slot layout both sides can use"))?;
        let (mut slot, fd) = self.slot(side, side, true, layout)?;
        let px = crate::gpu::probe_pixels(side, side);
        let staging = self.host_buffer(px.len() as u64, vk::BufferUsageFlags::TRANSFER_SRC)?;
        unsafe { std::ptr::copy_nonoverlapping(px.as_ptr(), staging.ptr, px.len()) };
        let region = vk::BufferImageCopy { buffer_offset: 0, buffer_row_length: side, buffer_image_height: side, image_subresource: LAYERS, image_offset: vk::Offset3D::default(), image_extent: vk::Extent3D { width: side, height: side, depth: 1 } };
        let (img, family) = (slot.image, self.family);
        self.run("the check's picture", |d, cb| unsafe {
            let fresh = barrier(img, vk::QUEUE_FAMILY_IGNORED, vk::QUEUE_FAMILY_IGNORED, vk::ImageLayout::UNDEFINED, vk::AccessFlags::empty(), vk::AccessFlags::TRANSFER_WRITE);
            d.cmd_pipeline_barrier(cb, vk::PipelineStageFlags::TOP_OF_PIPE, vk::PipelineStageFlags::TRANSFER, vk::DependencyFlags::empty(), &[], &[], &[fresh]);
            d.cmd_copy_buffer_to_image(cb, staging.buffer, img, vk::ImageLayout::GENERAL, &[region]);
            let release = barrier(img, family, vk::QUEUE_FAMILY_EXTERNAL, vk::ImageLayout::GENERAL, vk::AccessFlags::TRANSFER_WRITE, vk::AccessFlags::empty());
            d.cmd_pipeline_barrier(cb, vk::PipelineStageFlags::TRANSFER, vk::PipelineStageFlags::BOTTOM_OF_PIPE, vk::DependencyFlags::empty(), &[], &[], &[release]);
        })?;
        slot.fresh = false;
        Ok((slot, fd))
    }

    /// CEF's buffer as an image on this device (its planes in one allocation: `parse`).
    pub fn import(self: &Rc<Self>, f: &CefFrame) -> Result<Imported, Fault> {
        let layouts: Vec<vk::SubresourceLayout> = f.planes.iter().map(|p| vk::SubresourceLayout { offset: p.1, row_pitch: p.0 as u64, ..Default::default() }).collect();
        let mut explicit = vk::ImageDrmFormatModifierExplicitCreateInfoEXT::default().drm_format_modifier(f.modifier).plane_layouts(&layouts);
        let mut ext = vk::ExternalMemoryImageCreateInfo::default().handle_types(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT);
        let base = vk::ImageCreateInfo::default().image_type(vk::ImageType::TYPE_2D).format(vk_format(f.bgra))
            .extent(vk::Extent3D { width: f.coded.0, height: f.coded.1, depth: 1 }).mip_levels(1).array_layers(1).samples(vk::SampleCountFlags::TYPE_1)
            .usage(vk::ImageUsageFlags::TRANSFER_SRC).sharing_mode(vk::SharingMode::EXCLUSIVE);
        // DRM_FORMAT_MOD_INVALID (CEF names none on Mesa, 5.1): the layout is implicit, in the
        // buffer's own metadata, which RADV reads at a dedicated import of an optimally tiled
        // image. An explicit modifier would be a lie (and crashes RADV).
        let info = if f.modifier == MOD_INVALID { base.tiling(vk::ImageTiling::OPTIMAL).push_next(&mut ext) }
            else { base.tiling(vk::ImageTiling::DRM_FORMAT_MODIFIER_EXT).push_next(&mut explicit).push_next(&mut ext) };
        let d = &self.device;
        let image = unsafe { d.create_image(&info, None) }.map_err(|e| Fault::vk("CEF's buffer, its image", e))?;
        let mut imp = Imported { gpu: self.clone(), image, mem: vk::DeviceMemory::null() };
        let req = unsafe { d.get_image_memory_requirements(image) };
        let fd = unsafe { libc::fcntl(f.fd, libc::F_DUPFD_CLOEXEC, 0) };
        if fd < 0 { return Err(Fault::new(format!("CEF's buffer, its fd: {}", std::io::Error::last_os_error()))); }
        let mut fdp = vk::MemoryFdPropertiesKHR::default();
        let _ = unsafe { self.fd_ext.get_memory_fd_properties(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT, fd, &mut fdp) };
        let bits = req.memory_type_bits & if fdp.memory_type_bits != 0 { fdp.memory_type_bits } else { !0 };
        let Some(ty) = self.memory_type(bits, vk::MemoryPropertyFlags::empty()) else { unsafe { libc::close(fd) }; return Err(Fault::new("CEF's buffer: no memory type")) };
        let mut import = vk::ImportMemoryFdInfoKHR::default().handle_type(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT).fd(fd);
        let mut dedicated = vk::MemoryDedicatedAllocateInfo::default().image(image);
        imp.mem = match unsafe { d.allocate_memory(&vk::MemoryAllocateInfo::default().allocation_size(req.size).memory_type_index(ty).push_next(&mut import).push_next(&mut dedicated), None) } {
            Ok(m) => m,
            Err(e) => { unsafe { libc::close(fd) }; return Err(Fault::vk("CEF's buffer, its memory", e)); }
        };
        unsafe { d.bind_image_memory(image, imp.mem, 0) }.map_err(|e| Fault::vk("CEF's buffer, its bind", e))?;
        Ok(imp)
    }

    /// CEF's image (`src`, from `at` on) -> the slot, only `r` (x, y, w, h of the frame);
    /// waits for the copy, 100 ms at most.
    pub fn copy(&self, src: &Imported, at: (u32, u32), dst: &mut Slot, r: (u32, u32, u32, u32)) -> Result<(), Fault> {
        let (si, di, family, foreign, fresh) = (src.image, dst.image, self.family, self.foreign, dst.fresh);
        let region = vk::ImageCopy {
            src_subresource: LAYERS, src_offset: vk::Offset3D { x: (at.0 + r.0) as i32, y: (at.1 + r.1) as i32, z: 0 },
            dst_subresource: LAYERS, dst_offset: vk::Offset3D { x: r.0 as i32, y: r.1 as i32, z: 0 },
            extent: vk::Extent3D { width: r.2, height: r.3, depth: 1 },
        };
        self.run("the copy into a slot", |d, cb| unsafe {
            let dst_in = if fresh { barrier(di, vk::QUEUE_FAMILY_IGNORED, vk::QUEUE_FAMILY_IGNORED, vk::ImageLayout::UNDEFINED, vk::AccessFlags::empty(), vk::AccessFlags::TRANSFER_WRITE) }
                else { barrier(di, vk::QUEUE_FAMILY_EXTERNAL, family, vk::ImageLayout::GENERAL, vk::AccessFlags::empty(), vk::AccessFlags::TRANSFER_WRITE) };
            let acquire = [barrier(si, foreign, family, vk::ImageLayout::GENERAL, vk::AccessFlags::empty(), vk::AccessFlags::TRANSFER_READ), dst_in];
            let release = [barrier(si, family, foreign, vk::ImageLayout::GENERAL, vk::AccessFlags::TRANSFER_READ, vk::AccessFlags::empty()),
                barrier(di, family, vk::QUEUE_FAMILY_EXTERNAL, vk::ImageLayout::GENERAL, vk::AccessFlags::TRANSFER_WRITE, vk::AccessFlags::empty())];
            d.cmd_pipeline_barrier(cb, vk::PipelineStageFlags::TOP_OF_PIPE, vk::PipelineStageFlags::TRANSFER, vk::DependencyFlags::empty(), &[], &[], &acquire);
            d.cmd_copy_image(cb, si, vk::ImageLayout::GENERAL, di, vk::ImageLayout::GENERAL, &[region]);
            d.cmd_pipeline_barrier(cb, vk::PipelineStageFlags::TRANSFER, vk::PipelineStageFlags::BOTTOM_OF_PIPE, vk::DependencyFlags::empty(), &[], &[], &release);
        })?;
        dst.fresh = false;
        Ok(())
    }

    /// CEF's image (`w` x `h` from `at` on) read back into `out` (packed rows): the
    /// readback fallback (3.6), through a host-visible buffer kept in `keep`.
    pub fn readback(self: &Rc<Self>, src: &Imported, at: (u32, u32), w: u32, h: u32, keep: &mut Option<Staging>, out: &mut [u8]) -> Result<(), Fault> {
        let size = w as u64 * h as u64 * 4;
        if (out.len() as u64) < size { return Err(Fault::new("the segment's half is too small")); }
        if keep.as_ref().is_none_or(|s| s.size < size || !Rc::ptr_eq(&s.gpu, self)) { *keep = Some(self.host_buffer(size, vk::BufferUsageFlags::TRANSFER_DST)?); }
        let staging = keep.as_ref().expect("made above");
        let (si, family, foreign, buf) = (src.image, self.family, self.foreign, staging.buffer);
        let region = vk::BufferImageCopy { buffer_offset: 0, buffer_row_length: w, buffer_image_height: h, image_subresource: LAYERS, image_offset: vk::Offset3D { x: at.0 as i32, y: at.1 as i32, z: 0 }, image_extent: vk::Extent3D { width: w, height: h, depth: 1 } };
        self.run("the readback", |d, cb| unsafe {
            let acquire = barrier(si, foreign, family, vk::ImageLayout::GENERAL, vk::AccessFlags::empty(), vk::AccessFlags::TRANSFER_READ);
            let release = barrier(si, family, foreign, vk::ImageLayout::GENERAL, vk::AccessFlags::TRANSFER_READ, vk::AccessFlags::empty());
            d.cmd_pipeline_barrier(cb, vk::PipelineStageFlags::TOP_OF_PIPE, vk::PipelineStageFlags::TRANSFER, vk::DependencyFlags::empty(), &[], &[], &[acquire]);
            d.cmd_copy_image_to_buffer(cb, si, vk::ImageLayout::GENERAL, buf, &[region]);
            d.cmd_pipeline_barrier(cb, vk::PipelineStageFlags::TRANSFER, vk::PipelineStageFlags::BOTTOM_OF_PIPE, vk::DependencyFlags::empty(), &[], &[], &[release]);
        })?;
        unsafe { std::ptr::copy_nonoverlapping(staging.ptr, out.as_mut_ptr(), size as usize) };
        Ok(())
    }
}

/// A slot: the host's image, exported. Freed with its device's own calls when dropped.
pub struct Slot {
    gpu: Rc<Gpu>,
    image: vk::Image,
    mem: vk::DeviceMemory,
    pub desc: SlotDesc,
    /// Never written: its first copy starts from an undefined layout, not the app's queue.
    fresh: bool,
}

impl Drop for Slot {
    fn drop(&mut self) {
        unsafe {
            if self.image != vk::Image::null() { self.gpu.device.destroy_image(self.image, None); }
            if self.mem != vk::DeviceMemory::null() { self.gpu.device.free_memory(self.mem, None); }
        }
    }
}

impl Slot {
    /// On this device (not one lost and replaced since).
    pub fn of(&self, gpu: &Rc<Gpu>) -> bool { Rc::ptr_eq(&self.gpu, gpu) }
}

/// CEF's buffer imported (cached per buffer: CEF goes round a few).
pub struct Imported {
    gpu: Rc<Gpu>,
    image: vk::Image,
    mem: vk::DeviceMemory,
}

impl Drop for Imported {
    fn drop(&mut self) {
        unsafe {
            if self.image != vk::Image::null() { self.gpu.device.destroy_image(self.image, None); }
            if self.mem != vk::DeviceMemory::null() { self.gpu.device.free_memory(self.mem, None); }
        }
    }
}

/// A host-visible buffer, mapped while it lives.
pub struct Staging {
    gpu: Rc<Gpu>,
    buffer: vk::Buffer,
    mem: vk::DeviceMemory,
    ptr: *mut u8,
    size: u64,
}

impl Drop for Staging {
    fn drop(&mut self) {
        unsafe {
            if !self.ptr.is_null() { self.gpu.device.unmap_memory(self.mem); }
            if self.buffer != vk::Buffer::null() { self.gpu.device.destroy_buffer(self.buffer, None); }
            if self.mem != vk::DeviceMemory::null() { self.gpu.device.free_memory(self.mem, None); }
        }
    }
}

/// One frame of CEF's, as `on_accelerated_paint` gives it.
pub struct CefFrame {
    pub fd: RawFd,
    /// (stride, offset) per plane.
    pub planes: Vec<(u32, u64)>,
    pub modifier: u64,
    pub bgra: bool,
    /// The buffer's size.
    pub coded: (u32, u32),
    /// The picture's place in it.
    pub visible: (i32, i32, i32, i32),
    /// Where the capturer put the page inside the frame (letterboxed while sizes change).
    pub content: (i32, i32, i32, i32),
    /// The size the page was captured at before the capturer scaled it, when CEF says.
    pub source: Option<(i32, i32)>,
    /// What changed (`capture_update_rect`), in the picture's px.
    pub damage: Option<(u32, u32, u32, u32)>,
    /// The buffer's identity (device, inode), for the import cache.
    pub key: (u64, u64),
}

impl CefFrame {
    /// The picture's size.
    pub fn size(&self) -> (u32, u32) { (self.visible.2.max(0) as u32, self.visible.3.max(0) as u32) }
    /// Where the picture starts in the buffer.
    pub fn at(&self) -> (u32, u32) { (self.visible.0.max(0) as u32, self.visible.1.max(0) as u32) }
    /// At a resize Chromium's capturer sends one frame at the old size with the new page
    /// scaled into it (5.1 finding 2): not a picture of the page as it is, so not shown.
    pub fn scaled(&self) -> bool {
        self.content != self.visible || self.source.is_some_and(|s| s != (self.visible.2, self.visible.3))
    }
    /// The import cache's key: the buffer (device, inode), its size and layout.
    pub fn key(&self) -> (u64, u64, u32, u32, u64) { (self.key.0, self.key.1, self.coded.0, self.coded.1, self.modifier) }
    /// The buffer outlives the callback (CEF's pool of dma-bufs): its import is kept.
    pub fn lasting(&self) -> bool { true }
    /// Wait for CEF's drawing to be done: the dma-buf's fence (Mesa attaches it), 100 ms at most.
    pub fn wait(&self) -> Result<(), String> {
        let mut p = libc::pollfd { fd: self.fd, events: libc::POLLIN, revents: 0 };
        match unsafe { libc::poll(&mut p, 1, 100) } {
            n if n > 0 => Ok(()),
            0 => Err("CEF's drawing did not end in 100 ms".into()),
            _ => Err(format!("waiting for CEF's drawing: {}", std::io::Error::last_os_error())),
        }
    }
}

/// CEF's frame, checked: every plane in one buffer, or none of this applies (3.3).
pub fn parse(i: &cef::AcceleratedPaintInfo) -> Result<CefFrame, String> {
    let n = (i.plane_count.max(0) as usize).min(i.planes.len());
    if n == 0 { return Err("a frame with no planes".into()); }
    let ids: Vec<(u64, u64)> = i.planes[..n].iter().map(|p| {
        let mut st = unsafe { std::mem::zeroed::<libc::stat>() };
        unsafe { libc::fstat(p.fd, &mut st) };
        (st.st_dev as u64, st.st_ino as u64)
    }).collect();
    if ids.iter().any(|x| *x != ids[0]) { return Err(format!("a frame in {} buffers", ids.len())); }
    let e = &i.extra;
    let damage = (e.has_capture_update_rect != 0).then(|| { let r = &e.capture_update_rect; (r.x.max(0) as u32, r.y.max(0) as u32, r.width.max(0) as u32, r.height.max(0) as u32) });
    let format = *i.format.as_ref();
    let bgra = format == cef::sys::cef_color_type_t::CEF_COLOR_TYPE_BGRA_8888;
    if !bgra && format != cef::sys::cef_color_type_t::CEF_COLOR_TYPE_RGBA_8888 { return Err("a frame in neither BGRA nor RGBA".into()); }
    Ok(CefFrame {
        fd: i.planes[0].fd,
        planes: i.planes[..n].iter().map(|p| (p.stride, p.offset)).collect(),
        modifier: i.modifier,
        bgra,
        coded: (e.coded_size.width.max(0) as u32, e.coded_size.height.max(0) as u32),
        visible: (e.visible_rect.x, e.visible_rect.y, e.visible_rect.width, e.visible_rect.height),
        content: (e.content_rect.x, e.content_rect.y, e.content_rect.width, e.content_rect.height),
        source: (e.has_source_size != 0).then_some((e.source_size.width, e.source_size.height)),
        damage,
        key: ids[0],
    })
}
