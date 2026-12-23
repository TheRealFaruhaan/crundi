//! The GPU frames' probe (docs/build/redesign-8-gpu.md section 5): does a page's frame cross from CEF to the
//! app on the GPU, with no pixel through the processor, on this machine? Linux only, off screen, behind the
//! feature `gpu-probe`, in no build of the client. Thrown away or turned into tests after.
//!
//!   cargo build -p crundi-browser-host --features gpu-probe --example gpu_probe   (tools/pc-build.sh)
//!   gpu_probe [--gpu amd|nvidia] [--frames 300] [--ozone x11|wayland]            (CEF's files beside it)
//!
//! The host (this process) starts CEF windowless with shared textures and the GPU switches of 3.3, on a page of
//! four colour fields, the frame's number as a row of black and white blocks, and a square the script moves. In
//! `on_accelerated_paint` it waits on the dma-buf's fence, imports CEF's texture (Vulkan by ash, cached per
//! buffer), copies what the slot is behind by into one of three exportable, uncompressed slots, waits for the
//! copy and returns. Each slot's fd goes once (SCM_RIGHTS) to a second process, this one started again with
//! `--consumer`, which opens wgpu on the same GPU with the dma-buf feature, imports the slot (tiled, or linear
//! if the tiled one is refused), copies it to a texture of its own, reads it back and checks the fields, the
//! number and the square's place, then releases the slot. Three changes of size and one hide and show on the
//! way. At the end: frames right and wrong, the time in the callback (median, 95th, worst) at 1920x1080, frames
//! that found no slot free, and go or no-go by section 5.
//!
//! `PROBE_TRACE=1` prints each step of the host's callback; `PROBE_BREAK=1` leaves the copy out, so every frame
//! must be found wrong (the check's own negative control). The result is in section 5.1.
//!
//! The import of CEF's buffer and the consumer's import follow the `cef` crate's osr_texture_import/dmabuf.rs
//! and vulkan.rs (cef-rs, Apache-2.0 or MIT).

#[cfg(not(target_os = "linux"))]
fn main() {
    eprintln!("gpu_probe: Linux only (redesign-8-gpu.md section 5)");
    std::process::exit(2);
}

#[cfg(target_os = "linux")]
fn main() {
    linux::main()
}

#[cfg(target_os = "linux")]
mod linux {
    use ash::vk;
    use cef::*;
    use serde_json::{Value, json};
    use std::cell::RefCell;
    use std::collections::HashMap;
    use std::os::fd::RawFd;
    use std::time::{Duration, Instant};

    // ─── The page ───

    /// Four fields, the number as 24 blocks of 32 along the top, a 64 square moved by the number.
    const PAGE: &str = "<html><body style='margin:0;overflow:hidden;background:#000'><canvas id=c style='display:block'></canvas><script>\
let n=0;const c=document.getElementById('c'),g=c.getContext('2d',{alpha:false});\
function f(){const W=innerWidth,H=innerHeight,w=W>>1,h=H>>1;if(c.width!==W||c.height!==H){c.width=W;c.height=H;}n++;\
g.fillStyle='rgb(220,40,40)';g.fillRect(0,0,w,h);g.fillStyle='rgb(40,180,60)';g.fillRect(w,0,W-w,h);\
g.fillStyle='rgb(40,80,220)';g.fillRect(0,h,w,H-h);g.fillStyle='rgb(230,200,40)';g.fillRect(w,h,W-w,H-h);\
for(let i=0;i<24;i++){g.fillStyle=((n>>i)&1)?'#fff':'#000';g.fillRect(i*32,0,32,32);}\
g.fillStyle='rgb(255,0,255)';g.fillRect(100+(n*7)%(W-264),h-32,64,64);requestAnimationFrame(f);}\
requestAnimationFrame(f);</script></body></html>";
    const FIELDS: [[u8; 3]; 4] = [[220, 40, 40], [40, 180, 60], [40, 80, 220], [230, 200, 40]];
    const SQUARE: [u8; 3] = [255, 0, 255];
    /// The sizes in turn, a change every quarter of the frames; hidden and shown once in the last quarter.
    const SIZES: [(i32, i32); 4] = [(1920, 1080), (1280, 720), (800, 600), (1920, 1080)];

    /// A step's name on stderr, with PROBE_TRACE=1: where a driver's crash happened.
    fn trace(step: &str) { if std::env::var_os("PROBE_TRACE").is_some() { eprintln!("probe: {step}"); } }

    fn data_url(html: &str) -> String {
        let mut s = String::from("data:text/html,");
        for b in html.bytes() {
            if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { s.push(b as char) } else { s.push_str(&format!("%{b:02X}")) }
        }
        s
    }

    /// What a frame's pixels say, or why they are wrong.
    fn check(px: &[u8], row: usize, w: usize, h: usize, bgra: bool) -> Result<u32, String> {
        let at = |x: usize, y: usize| {
            let i = y * row + x * 4;
            if bgra { [px[i + 2], px[i + 1], px[i]] } else { [px[i], px[i + 1], px[i + 2]] }
        };
        let near = |a: [u8; 3], b: [u8; 3]| a.iter().zip(b).all(|(x, y)| x.abs_diff(y) <= 6);
        let mut n = 0u32;
        for i in 0..24 {
            let p = at(i * 32 + 16, 16);
            let white = p.iter().all(|c| *c > 200);
            if !white && !p.iter().all(|c| *c < 55) { return Err(format!("block {i} is {p:?}, neither black nor white")); }
            if white { n |= 1 << i; }
        }
        let (hw, hh) = (w / 2, h / 2);
        let points = [(hw / 2, hh / 2 + 40), (hw + (w - hw) / 2, hh / 2 + 40), (hw / 2, hh + (h - hh) / 2), (hw + (w - hw) / 2, hh + (h - hh) / 2)];
        for (k, (x, y)) in points.iter().enumerate() {
            if !near(at(*x, *y), FIELDS[k]) { return Err(format!("field {k} at {x},{y} is {:?}", at(*x, *y))); }
        }
        if !near(at(w - 3, h - 3), FIELDS[3]) { return Err(format!("the last pixel is {:?}", at(w - 3, h - 3))); }
        let sx = 100 + (n as usize * 7) % (w - 264);
        if !near(at(sx + 32, hh), SQUARE) { return Err(format!("frame {n}: the square is not at {sx} ({:?})", at(sx + 32, hh))); }
        if sx >= 8 && near(at(sx - 6, hh), SQUARE) { return Err(format!("frame {n}: the square is wider than 64 at {sx}")); }
        Ok(n)
    }

    // ─── The link between the two processes: SOCK_SEQPACKET, JSON, one fd at most ───

    fn send(sock: RawFd, msg: &Value, fd: Option<RawFd>) {
        let body = msg.to_string().into_bytes();
        let mut iov = libc::iovec { iov_base: body.as_ptr() as *mut _, iov_len: body.len() };
        let mut cbuf = [0u8; 64];
        let mut m: libc::msghdr = unsafe { std::mem::zeroed() };
        m.msg_iov = &mut iov;
        m.msg_iovlen = 1;
        if let Some(fd) = fd {
            m.msg_control = cbuf.as_mut_ptr() as *mut _;
            m.msg_controllen = unsafe { libc::CMSG_SPACE(4) } as _;
            unsafe {
                let c = libc::CMSG_FIRSTHDR(&m);
                (*c).cmsg_level = libc::SOL_SOCKET;
                (*c).cmsg_type = libc::SCM_RIGHTS;
                (*c).cmsg_len = libc::CMSG_LEN(4) as _;
                std::ptr::write_unaligned(libc::CMSG_DATA(c) as *mut i32, fd);
            }
        }
        if unsafe { libc::sendmsg(sock, &m, 0) } < 0 { eprintln!("gpu_probe: send failed: {}", std::io::Error::last_os_error()); std::process::exit(1); }
    }

    /// One message, waiting `wait` at most (None: until one comes). Ok(None) when none came.
    fn recv(sock: RawFd, wait: Option<Duration>) -> Result<Option<(Value, Option<RawFd>)>, String> {
        let ms = wait.map(|d| d.as_millis() as i32).unwrap_or(-1);
        let mut p = libc::pollfd { fd: sock, events: libc::POLLIN, revents: 0 };
        if unsafe { libc::poll(&mut p, 1, ms) } == 0 { return Ok(None); }
        let mut buf = vec![0u8; 64 * 1024];
        let mut iov = libc::iovec { iov_base: buf.as_mut_ptr() as *mut _, iov_len: buf.len() };
        let mut cbuf = [0u8; 64];
        let mut m: libc::msghdr = unsafe { std::mem::zeroed() };
        m.msg_iov = &mut iov;
        m.msg_iovlen = 1;
        m.msg_control = cbuf.as_mut_ptr() as *mut _;
        m.msg_controllen = cbuf.len() as _;
        let n = unsafe { libc::recvmsg(sock, &mut m, libc::MSG_CMSG_CLOEXEC) };
        if n <= 0 { return Err("the other process is gone".into()); }
        let mut fd = None;
        unsafe {
            let c = libc::CMSG_FIRSTHDR(&m);
            if !c.is_null() && (*c).cmsg_type == libc::SCM_RIGHTS { fd = Some(std::ptr::read_unaligned(libc::CMSG_DATA(c) as *const i32)); }
        }
        serde_json::from_slice(&buf[..n as usize]).map(|v| Some((v, fd))).map_err(|e| e.to_string())
    }

    // ─── Formats and modifiers ───

/// DRM_FORMAT_MOD_INVALID: no modifier given, the layout is implicit.
    const MOD_INVALID: u64 = 0x00ff_ffff_ffff_ffff;

    fn vk_format(bgra: bool) -> vk::Format { if bgra { vk::Format::B8G8R8A8_UNORM } else { vk::Format::R8G8B8A8_UNORM } }

    /// A modifier's words: linear, or the vendor's tiling, and whether it is compressed (AMD's DCC bit).
    fn modifier_words(m: u64) -> String {
        if m == 0 { return "linear (0x0)".into(); }
        if m == MOD_INVALID { return "none given (DRM_FORMAT_MOD_INVALID): an implicit layout, read from the buffer's metadata".into(); }
        let vendor = m >> 56;
        let compressed = vendor == 0x02 && m & (1 << 13) != 0;
        let who = match vendor { 0x01 => "Intel", 0x02 => "AMD", 0x03 => "NVIDIA", _ => "other" };
        format!("{who} tiled 0x{m:016x}{}", if compressed { ", compressed (DCC)" } else { ", uncompressed" })
    }

    // ─── The host's Vulkan (ash) ───

    struct Gpu {
        /// The Vulkan loader: dropping it unloads the library under every instance call.
        _entry: ash::Entry,
        instance: ash::Instance,
        pd: vk::PhysicalDevice,
        device: ash::Device,
        queue: vk::Queue,
        family: u32,
        foreign: u32,
        fd_ext: ash::khr::external_memory_fd::Device,
        mod_ext: ash::ext::image_drm_format_modifier::Device,
        cmd: vk::CommandBuffer,
        fence: vk::Fence,
        mem: vk::PhysicalDeviceMemoryProperties,
        vendor: u32,
        device_id: u32,
        words: String,
    }

    fn open_gpu(vendor: u32) -> Result<Gpu, String> {
        let entry = unsafe { ash::Entry::load() }.map_err(|e| format!("no Vulkan loader: {e}"))?;
        let app = vk::ApplicationInfo::default().api_version(vk::API_VERSION_1_2);
        let instance = unsafe { entry.create_instance(&vk::InstanceCreateInfo::default().application_info(&app), None) }.map_err(|e| format!("vkCreateInstance: {e}"))?;
        let mut seen = Vec::new();
        for pd in unsafe { instance.enumerate_physical_devices() }.map_err(|e| e.to_string())? {
            let exts: Vec<String> = unsafe { instance.enumerate_device_extension_properties(pd) }.unwrap_or_default().iter().map(|e| e.extension_name_as_c_str().unwrap_or_default().to_string_lossy().into_owned()).collect();
            let has = |n: &std::ffi::CStr| exts.iter().any(|e| e.as_bytes() == n.to_bytes());
            let mut driver = vk::PhysicalDeviceDriverProperties::default();
            let mut drm = vk::PhysicalDeviceDrmPropertiesEXT::default();
            let mut p2 = vk::PhysicalDeviceProperties2::default().push_next(&mut driver);
            if has(ash::ext::physical_device_drm::NAME) { p2 = p2.push_next(&mut drm); }
            unsafe { instance.get_physical_device_properties2(pd, &mut p2) };
            let props = p2.properties;
            let name = props.device_name_as_c_str().unwrap_or_default().to_string_lossy().into_owned();
            let node = if drm.has_render != 0 { format!("/dev/dri/renderD{}", drm.render_minor) } else { "no render node known".into() };
            let words = format!("{name} [{:04x}:{:04x}], driver {} {}, {node}", props.vendor_id, props.device_id,
                driver.driver_name_as_c_str().unwrap_or_default().to_string_lossy(), driver.driver_info_as_c_str().unwrap_or_default().to_string_lossy());
            seen.push(words.clone());
            if props.vendor_id != vendor { continue; }
            let need = [ash::khr::external_memory_fd::NAME, ash::ext::external_memory_dma_buf::NAME, ash::ext::image_drm_format_modifier::NAME];
            if let Some(n) = need.iter().find(|n| !has(n)) { return Err(format!("{words}: no {}", n.to_string_lossy())); }
            let foreign_ok = has(ash::ext::queue_family_foreign::NAME);
            let mut names: Vec<*const i8> = need.iter().map(|n| n.as_ptr()).collect();
            if foreign_ok { names.push(ash::ext::queue_family_foreign::NAME.as_ptr()); }
            let family = unsafe { instance.get_physical_device_queue_family_properties(pd) }.iter().position(|q| q.queue_flags.contains(vk::QueueFlags::GRAPHICS)).ok_or("no graphics queue")? as u32;
            let prio = [1.0f32];
            let qci = [vk::DeviceQueueCreateInfo::default().queue_family_index(family).queue_priorities(&prio)];
            let device = unsafe { instance.create_device(pd, &vk::DeviceCreateInfo::default().queue_create_infos(&qci).enabled_extension_names(&names), None) }.map_err(|e| format!("vkCreateDevice: {e}"))?;
            let queue = unsafe { device.get_device_queue(family, 0) };
            let pool = unsafe { device.create_command_pool(&vk::CommandPoolCreateInfo::default().queue_family_index(family).flags(vk::CommandPoolCreateFlags::RESET_COMMAND_BUFFER), None) }.map_err(|e| e.to_string())?;
            let cmd = unsafe { device.allocate_command_buffers(&vk::CommandBufferAllocateInfo::default().command_pool(pool).command_buffer_count(1)) }.map_err(|e| e.to_string())?[0];
            let fence = unsafe { device.create_fence(&vk::FenceCreateInfo::default(), None) }.map_err(|e| e.to_string())?;
            let mem = unsafe { instance.get_physical_device_memory_properties(pd) };
            return Ok(Gpu {
                fd_ext: ash::khr::external_memory_fd::Device::new(&instance, &device),
                mod_ext: ash::ext::image_drm_format_modifier::Device::new(&instance, &device),
                _entry: entry, instance, pd, device, queue, family, foreign: if foreign_ok { vk::QUEUE_FAMILY_FOREIGN_EXT } else { vk::QUEUE_FAMILY_EXTERNAL },
                cmd, fence, mem, vendor, device_id: props.device_id, words,
            });
        }
        Err(format!("no Vulkan device of vendor {vendor:04x}; devices: {}", if seen.is_empty() { "none".into() } else { seen.join("; ") }))
    }

    impl Gpu {
        fn memory_type(&self, bits: u32, want: vk::MemoryPropertyFlags) -> Option<u32> {
            (0..self.mem.memory_type_count).find(|i| bits & (1 << i) != 0 && self.mem.memory_types[*i as usize].property_flags.contains(want))
                .or_else(|| (0..self.mem.memory_type_count).find(|i| bits & (1 << i) != 0))
        }

        /// The slots' layouts to try, best first: single-plane, uncompressed tilings both exportable and importable
        /// for copies, then linear.
        fn slot_modifiers(&self, format: vk::Format) -> Vec<u64> {
            let mut list = vk::DrmFormatModifierPropertiesListEXT::default();
            let mut fp = vk::FormatProperties2::default().push_next(&mut list);
            unsafe { self.instance.get_physical_device_format_properties2(self.pd, format, &mut fp) };
            let n = list.drm_format_modifier_count as usize;
            let mut props = vec![vk::DrmFormatModifierPropertiesEXT::default(); n];
            let mut list = vk::DrmFormatModifierPropertiesListEXT::default().drm_format_modifier_properties(&mut props);
            let mut fp = vk::FormatProperties2::default().push_next(&mut list);
            unsafe { self.instance.get_physical_device_format_properties2(self.pd, format, &mut fp) };
            let need = vk::FormatFeatureFlags::TRANSFER_DST | vk::FormatFeatureFlags::TRANSFER_SRC;
            let mut out: Vec<u64> = props.iter()
                .filter(|p| p.drm_format_modifier_plane_count == 1 && p.drm_format_modifier_tiling_features.contains(need))
                .map(|p| p.drm_format_modifier)
                .filter(|m| !(m >> 56 == 0x02 && m & (1 << 13) != 0))
                .filter(|m| self.shareable(format, *m))
                .collect();
            out.sort_by_key(|m| (*m == 0) as u8);
            out.dedup();
            if !out.contains(&0) { out.push(0); }
            out
        }

        fn shareable(&self, format: vk::Format, m: u64) -> bool {
            let mut drm = vk::PhysicalDeviceImageDrmFormatModifierInfoEXT::default().drm_format_modifier(m).sharing_mode(vk::SharingMode::EXCLUSIVE);
            let mut ext = vk::PhysicalDeviceExternalImageFormatInfo::default().handle_type(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT);
            let info = vk::PhysicalDeviceImageFormatInfo2::default().format(format).ty(vk::ImageType::TYPE_2D).tiling(vk::ImageTiling::DRM_FORMAT_MODIFIER_EXT)
                .usage(vk::ImageUsageFlags::TRANSFER_DST | vk::ImageUsageFlags::TRANSFER_SRC).push_next(&mut drm).push_next(&mut ext);
            let mut eprops = vk::ExternalImageFormatProperties::default();
            let mut out = vk::ImageFormatProperties2::default().push_next(&mut eprops);
            let ok = unsafe { self.instance.get_physical_device_image_format_properties2(self.pd, &info, &mut out) }.is_ok();
            let f = eprops.external_memory_properties.external_memory_features;
            ok && f.contains(vk::ExternalMemoryFeatureFlags::EXPORTABLE | vk::ExternalMemoryFeatureFlags::IMPORTABLE)
        }

        /// CEF's buffer as an image on this device (its planes in one allocation, checked by the caller).
        fn import(&self, f: &Frame) -> Result<(vk::Image, vk::DeviceMemory), String> {
            let layouts: Vec<vk::SubresourceLayout> = f.planes.iter().map(|p| vk::SubresourceLayout { offset: p.1, row_pitch: p.0 as u64, ..Default::default() }).collect();
            let mut explicit = vk::ImageDrmFormatModifierExplicitCreateInfoEXT::default().drm_format_modifier(f.modifier).plane_layouts(&layouts);
            let mut ext = vk::ExternalMemoryImageCreateInfo::default().handle_types(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT);
            let base = vk::ImageCreateInfo::default().image_type(vk::ImageType::TYPE_2D).format(vk_format(f.bgra))
                .extent(vk::Extent3D { width: f.w, height: f.h, depth: 1 }).mip_levels(1).array_layers(1).samples(vk::SampleCountFlags::TYPE_1)
                .usage(vk::ImageUsageFlags::TRANSFER_SRC).sharing_mode(vk::SharingMode::EXCLUSIVE);
            // DRM_FORMAT_MOD_INVALID: the layout is implicit, in the buffer's own metadata. Mesa's RADV reads it at a
            // dedicated import of an optimally tiled image; an explicit modifier would be a lie.
            let info = if f.modifier == MOD_INVALID { base.tiling(vk::ImageTiling::OPTIMAL).push_next(&mut ext) }
                else { base.tiling(vk::ImageTiling::DRM_FORMAT_MODIFIER_EXT).push_next(&mut explicit).push_next(&mut ext) };
            let image = unsafe { self.device.create_image(&info, None) }.map_err(|e| format!("import, create image: {e}"))?;
            let req = unsafe { self.device.get_image_memory_requirements(image) };
            let fd = unsafe { libc::fcntl(f.fd, libc::F_DUPFD_CLOEXEC, 0) };
            let mut fdp = vk::MemoryFdPropertiesKHR::default();
            let _ = unsafe { self.fd_ext.get_memory_fd_properties(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT, fd, &mut fdp) };
            let ty = self.memory_type(req.memory_type_bits & fdp.memory_type_bits, vk::MemoryPropertyFlags::empty()).ok_or("import: no memory type")?;
            let mut import = vk::ImportMemoryFdInfoKHR::default().handle_type(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT).fd(fd);
            let mut dedicated = vk::MemoryDedicatedAllocateInfo::default().image(image);
            let mem = match unsafe { self.device.allocate_memory(&vk::MemoryAllocateInfo::default().allocation_size(req.size).memory_type_index(ty).push_next(&mut import).push_next(&mut dedicated), None) } {
                Ok(m) => m,
                Err(e) => { unsafe { libc::close(fd); self.device.destroy_image(image, None) }; return Err(format!("import, memory: {e}")); }
            };
            unsafe { self.device.bind_image_memory(image, mem, 0) }.map_err(|e| format!("import, bind: {e}"))?;
            Ok((image, mem))
        }

        /// An exportable slot of one layout; its fd, modifier, stride and offset.
        fn slot(&self, w: u32, h: u32, bgra: bool, modifier: u64) -> Result<Slot, String> {
            let mods = [modifier];
            let mut list = vk::ImageDrmFormatModifierListCreateInfoEXT::default().drm_format_modifiers(&mods);
            let mut ext = vk::ExternalMemoryImageCreateInfo::default().handle_types(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT);
            let info = vk::ImageCreateInfo::default().image_type(vk::ImageType::TYPE_2D).format(vk_format(bgra))
                .extent(vk::Extent3D { width: w, height: h, depth: 1 }).mip_levels(1).array_layers(1).samples(vk::SampleCountFlags::TYPE_1)
                .tiling(vk::ImageTiling::DRM_FORMAT_MODIFIER_EXT).usage(vk::ImageUsageFlags::TRANSFER_DST | vk::ImageUsageFlags::TRANSFER_SRC)
                .sharing_mode(vk::SharingMode::EXCLUSIVE).push_next(&mut list).push_next(&mut ext);
            let image = unsafe { self.device.create_image(&info, None) }.map_err(|e| format!("slot image: {e}"))?;
            let req = unsafe { self.device.get_image_memory_requirements(image) };
            let ty = self.memory_type(req.memory_type_bits, vk::MemoryPropertyFlags::DEVICE_LOCAL).ok_or("slot: no memory type")?;
            let mut export = vk::ExportMemoryAllocateInfo::default().handle_types(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT);
            let mut dedicated = vk::MemoryDedicatedAllocateInfo::default().image(image);
            let mem = unsafe { self.device.allocate_memory(&vk::MemoryAllocateInfo::default().allocation_size(req.size).memory_type_index(ty).push_next(&mut export).push_next(&mut dedicated), None) }.map_err(|e| format!("slot memory: {e}"))?;
            unsafe { self.device.bind_image_memory(image, mem, 0) }.map_err(|e| format!("slot bind: {e}"))?;
            let mut mp = vk::ImageDrmFormatModifierPropertiesEXT::default();
            unsafe { self.mod_ext.get_image_drm_format_modifier_properties(image, &mut mp) }.map_err(|e| format!("slot modifier: {e}"))?;
            let layout = unsafe { self.device.get_image_subresource_layout(image, vk::ImageSubresource { aspect_mask: vk::ImageAspectFlags::MEMORY_PLANE_0_EXT, mip_level: 0, array_layer: 0 }) };
            let fd = unsafe { self.fd_ext.get_memory_fd(&vk::MemoryGetFdInfoKHR::default().memory(mem).handle_type(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT)) }.map_err(|e| format!("slot fd: {e}"))?;
            Ok(Slot { image, mem, fd, modifier: mp.drm_format_modifier, stride: layout.row_pitch, offset: layout.offset, size: req.size, fresh: true, busy: false, behind: Some((0, 0, w, h)) })
        }

        /// CEF's image -> the slot, only `r`; waits for the copy, 100 ms at most.
        fn copy(&self, src: vk::Image, dst: &mut Slot, r: (u32, u32, u32, u32)) -> Result<(), String> {
            let range = vk::ImageSubresourceRange { aspect_mask: vk::ImageAspectFlags::COLOR, base_mip_level: 0, level_count: 1, base_array_layer: 0, layer_count: 1 };
            let bar = |img, from, to, old, sa, da| vk::ImageMemoryBarrier::default().image(img).subresource_range(range).src_queue_family_index(from).dst_queue_family_index(to)
                .old_layout(old).new_layout(vk::ImageLayout::GENERAL).src_access_mask(sa).dst_access_mask(da);
            let (cb, d) = (self.cmd, &self.device);
            let dst_in = if dst.fresh { bar(dst.image, vk::QUEUE_FAMILY_IGNORED, vk::QUEUE_FAMILY_IGNORED, vk::ImageLayout::UNDEFINED, vk::AccessFlags::empty(), vk::AccessFlags::TRANSFER_WRITE) }
                else { bar(dst.image, vk::QUEUE_FAMILY_EXTERNAL, self.family, vk::ImageLayout::GENERAL, vk::AccessFlags::empty(), vk::AccessFlags::TRANSFER_WRITE) };
            let acquire = [bar(src, self.foreign, self.family, vk::ImageLayout::GENERAL, vk::AccessFlags::empty(), vk::AccessFlags::TRANSFER_READ), dst_in];
            let release = [bar(src, self.family, self.foreign, vk::ImageLayout::GENERAL, vk::AccessFlags::TRANSFER_READ, vk::AccessFlags::empty()),
                bar(dst.image, self.family, vk::QUEUE_FAMILY_EXTERNAL, vk::ImageLayout::GENERAL, vk::AccessFlags::TRANSFER_WRITE, vk::AccessFlags::empty())];
            let layers = vk::ImageSubresourceLayers { aspect_mask: vk::ImageAspectFlags::COLOR, mip_level: 0, base_array_layer: 0, layer_count: 1 };
            let off = vk::Offset3D { x: r.0 as i32, y: r.1 as i32, z: 0 };
            let region = vk::ImageCopy { src_subresource: layers, src_offset: off, dst_subresource: layers, dst_offset: off, extent: vk::Extent3D { width: r.2, height: r.3, depth: 1 } };
            unsafe {
                d.begin_command_buffer(cb, &vk::CommandBufferBeginInfo::default().flags(vk::CommandBufferUsageFlags::ONE_TIME_SUBMIT)).map_err(|e| e.to_string())?;
                d.cmd_pipeline_barrier(cb, vk::PipelineStageFlags::TOP_OF_PIPE, vk::PipelineStageFlags::TRANSFER, vk::DependencyFlags::empty(), &[], &[], &acquire);
                d.cmd_copy_image(cb, src, vk::ImageLayout::GENERAL, dst.image, vk::ImageLayout::GENERAL, &[region]);
                d.cmd_pipeline_barrier(cb, vk::PipelineStageFlags::TRANSFER, vk::PipelineStageFlags::BOTTOM_OF_PIPE, vk::DependencyFlags::empty(), &[], &[], &release);
                d.end_command_buffer(cb).map_err(|e| e.to_string())?;
                d.queue_submit(self.queue, &[vk::SubmitInfo::default().command_buffers(&[cb])], self.fence).map_err(|e| format!("submit: {e}"))?;
                let waited = d.wait_for_fences(&[self.fence], true, 100_000_000);
                let _ = d.reset_fences(&[self.fence]);
                waited.map_err(|e| format!("the copy did not end in 100 ms: {e}"))?;
            }
            dst.fresh = false;
            Ok(())
        }
    }

    struct Slot {
        image: vk::Image,
        mem: vk::DeviceMemory,
        fd: RawFd,
        modifier: u64,
        stride: u64,
        offset: u64,
        size: u64,
        fresh: bool,
        busy: bool,
        /// What this slot is behind by: the union of the damage since it was last written.
        behind: Option<(u32, u32, u32, u32)>,
    }

    /// One frame of CEF's, as the callback gives it.
    struct Frame {
        fd: RawFd,
        planes: Vec<(u32, u64)>,
        modifier: u64,
        bgra: bool,
        w: u32,
        h: u32,
        visible: (i32, i32, i32, i32),
        /// Where the capturer put the page inside the frame; the rest is its black (letterbox) while sizes change.
        content: (i32, i32, i32, i32),
        /// The size the page was captured at before the capturer scaled it, when CEF says.
        source: Option<(i32, i32)>,
        damage: Option<(u32, u32, u32, u32)>,
    }

    fn union(a: Option<(u32, u32, u32, u32)>, b: (u32, u32, u32, u32)) -> (u32, u32, u32, u32) {
        match a {
            None => b,
            Some(a) => {
                let (x0, y0) = (a.0.min(b.0), a.1.min(b.1));
                let (x1, y1) = ((a.0 + a.2).max(b.0 + b.2), (a.1 + a.3).max(b.1 + b.3));
                (x0, y0, x1 - x0, y1 - y0)
            }
        }
    }

    // ─── The host's state, on CEF's UI thread ───

    struct Probe {
        gpu: Gpu,
        sock: RawFd,
        /// The layouts to try for slots, and which one is in use.
        layouts: Vec<u64>,
        layout: usize,
        epoch: u64,
        slots: Vec<Slot>,
        slots_key: (u32, u32, bool),
        retired: HashMap<(u64, usize), Slot>,
        imports: HashMap<(u64, u64, u32, u32, u64), (vk::Image, vk::DeviceMemory)>,
        first: bool,
        frames: u64,
        no_slot: u64,
        errors: Vec<String>,
        times_full: Vec<f64>,
        times_all: Vec<f64>,
        fence_waits: Vec<f64>,
        cpu_paints: u64,
        /// Frames the capturer scaled (a resize's first): dropped.
        scaled: u64,
        t0: Instant,
    }

    thread_local! {
        static P: RefCell<Option<Probe>> = const { RefCell::new(None) };
        static SIZE: RefCell<(i32, i32)> = const { RefCell::new((1920, 1080)) };
    }

    fn on_frame(f: Frame) {
        let t0 = Instant::now();
        P.with(|p| {
            let mut p = p.borrow_mut();
            let Some(p) = p.as_mut() else { return };
            if p.first {
                p.first = false;
                println!("first frame: host GPU {}", p.gpu.words);
                println!("  planes {}: {}", f.planes.len(), f.planes.iter().map(|(s, o)| format!("stride {s} offset {o}")).collect::<Vec<_>>().join("; "));
                println!("  modifier {}", modifier_words(f.modifier));
                println!("  format {}, coded size {}x{}, visible {:?}", if f.bgra { "BGRA" } else { "RGBA" }, f.w, f.h, f.visible);
            }
            // CEF's drawing done: the dma-buf's implicit fence (Mesa attaches it).
            trace("fence");
            let tf = Instant::now();
            let mut pfd = libc::pollfd { fd: f.fd, events: libc::POLLIN, revents: 0 };
            if unsafe { libc::poll(&mut pfd, 1, 100) } == 0 { p.errors.push(format!("frame {}: the fence did not signal in 100 ms", p.frames)); return; }
            p.fence_waits.push(tf.elapsed().as_secs_f64() * 1000.0);
            // At a resize Chromium's capturer sends one frame at the old size with the new page scaled into it
            // (source_size the new size, letterboxed into content_rect when the shapes differ): not a picture of
            // the page as it is. It is not shown; the next frame comes at the new size.
            if f.content != f.visible || f.source.is_some_and(|s| s != (f.visible.2, f.visible.3)) { p.scaled += 1; return; }
            p.frames += 1;
            let key = (f.w, f.h, f.bgra);
            let view = SIZE.with(|s| *s.borrow());
            if f.content != f.visible || f.source.is_some_and(|s| s != (f.visible.2, f.visible.3)) || p.slots_key != key {
                println!("  frame {} at {:.0} ms: view {}x{}, coded {}x{}, visible {:?}, content {:?}, source {:?}", p.frames, p.t0.elapsed().as_secs_f64() * 1000.0, view.0, view.1, f.w, f.h, f.visible, f.content, f.source);
            }
            if p.slots_key != key || p.slots.is_empty() {
                trace("new slots");
                if let Err(e) = new_slots(p, key) { p.errors.push(e); return; }
            }
            let dmg = f.damage.unwrap_or((0, 0, f.w, f.h));
            for s in p.slots.iter_mut() { s.behind = Some(union(s.behind, dmg)); }
            let Some(i) = p.slots.iter().position(|s| !s.busy) else { p.no_slot += 1; return; };
            let mut st = unsafe { std::mem::zeroed::<libc::stat>() };
            unsafe { libc::fstat(f.fd, &mut st) };
            let ikey = (st.st_dev, st.st_ino, f.w, f.h, f.modifier);
            if !p.imports.contains_key(&ikey) {
                trace("import");
                match p.gpu.import(&f) { Ok(x) => { p.imports.insert(ikey, x); } Err(e) => { p.errors.push(e); return; } }
            }
            let src = p.imports[&ikey].0;
            let r = p.slots[i].behind.unwrap_or((0, 0, f.w, f.h));
            let r = (r.0, r.1, r.2.min(f.w - r.0), r.3.min(f.h - r.1));
            let mut slot = std::mem::replace(&mut p.slots[i], dummy());
            trace("copy");
            // PROBE_BREAK=1: no copy, so the slot never holds the frame: the check must find it wrong.
            let res = if std::env::var_os("PROBE_BREAK").is_some() { Ok(()) } else { p.gpu.copy(src, &mut slot, r) };
            slot.behind = None;
            slot.busy = res.is_ok();
            p.slots[i] = slot;
            if let Err(e) = res { p.errors.push(e); return; }
            send(p.sock, &json!({ "frame": { "epoch": p.epoch, "slot": i, "w": f.visible.2, "h": f.visible.3, "bgra": f.bgra, "content": [f.content.0, f.content.1, f.content.2, f.content.3], "source": f.source.map(|s| [s.0, s.1]), "full": f.content == f.visible } }), None);
            let ms = t0.elapsed().as_secs_f64() * 1000.0;
            p.times_all.push(ms);
            if (f.visible.2, f.visible.3) == (1920, 1080) { p.times_full.push(ms); }
        });
    }

    fn dummy() -> Slot { Slot { image: vk::Image::null(), mem: vk::DeviceMemory::null(), fd: -1, modifier: 0, stride: 0, offset: 0, size: 0, fresh: true, busy: true, behind: None } }

    fn new_slots(p: &mut Probe, key: (u32, u32, bool)) -> Result<(), String> {
        if p.layouts.is_empty() { p.layouts = p.gpu.slot_modifiers(vk_format(key.2)); println!("slot layouts to try: {}", p.layouts.iter().map(|m| modifier_words(*m)).collect::<Vec<_>>().join(", ")); }
        let old = std::mem::take(&mut p.slots);
        for (i, s) in old.into_iter().enumerate() {
            if s.busy { p.retired.insert((p.epoch, i), s); } else { free(&p.gpu, s); }
        }
        // CEF's textures of the old size go too.
        for (_, (img, mem)) in p.imports.drain() { unsafe { p.gpu.device.destroy_image(img, None); p.gpu.device.free_memory(mem, None) } }
        p.epoch += 1;
        p.slots_key = key;
        let m = *p.layouts.get(p.layout).ok_or("no slot layout left to try")?;
        for i in 0..3 {
            trace("slot");
            let s = p.gpu.slot(key.0, key.1, key.2, m)?;
            send(p.sock, &json!({ "slot": { "epoch": p.epoch, "slot": i, "w": key.0, "h": key.1, "bgra": key.2, "modifier": s.modifier, "stride": s.stride, "offset": s.offset, "size": s.size } }), Some(s.fd));
            unsafe { libc::close(s.fd) };
            p.slots.push(s);
        }
        Ok(())
    }

    fn free(g: &Gpu, s: Slot) { unsafe { g.device.destroy_image(s.image, None); g.device.free_memory(s.mem, None) } }

    // ─── CEF ───

    mod cef_parts {
        use super::*;
        wrap_app! {
            pub struct ProbeApp { ozone: String, }
            impl App {
                fn on_before_command_line_processing(&self, process_type: Option<&CefString>, command_line: Option<&mut CommandLine>) {
                    if process_type.map(|t| !t.to_string().is_empty()).unwrap_or(false) { return; }
                    let Some(cl) = command_line else { return };
                    // The host's GPU mode (redesign-8-gpu.md 3.3): no disable-gpu*, ANGLE on EGL, X11 first.
                    cl.append_switch(Some(&CefString::from("enable-begin-frame-scheduling")));
                    cl.append_switch_with_value(Some(&CefString::from("use-angle")), Some(&CefString::from("gl-egl")));
                    cl.append_switch_with_value(Some(&CefString::from("ozone-platform")), Some(&CefString::from(self.ozone.as_str())));
                }
            }
        }
        wrap_render_handler! {
            pub struct ProbeRender {}
            impl RenderHandler {
                fn view_rect(&self, _browser: Option<&mut Browser>, rect: Option<&mut Rect>) {
                    if let Some(r) = rect { let (w, h) = SIZE.with(|s| *s.borrow()); *r = Rect { x: 0, y: 0, width: w, height: h }; }
                }
                fn screen_info(&self, _browser: Option<&mut Browser>, info: Option<&mut ScreenInfo>) -> ::std::os::raw::c_int {
                    let Some(s) = info else { return 0 };
                    let (w, h) = SIZE.with(|s| *s.borrow());
                    s.device_scale_factor = 1.0;
                    s.rect = Rect { x: 0, y: 0, width: w, height: h };
                    s.available_rect = s.rect.clone();
                    1
                }
                fn on_paint(&self, _browser: Option<&mut Browser>, _type_: PaintElementType, _dirty: Option<&[Rect]>, _buffer: *const u8, _width: ::std::os::raw::c_int, _height: ::std::os::raw::c_int) {
                    P.with(|p| if let Some(p) = p.borrow_mut().as_mut() { p.cpu_paints += 1; });
                }
                fn on_accelerated_paint(&self, _browser: Option<&mut Browser>, type_: PaintElementType, _dirty: Option<&[Rect]>, info: Option<&AcceleratedPaintInfo>) {
                    if type_ != PaintElementType::VIEW { return; }
                    let Some(i) = info else { return };
                    let n = (i.plane_count.max(0) as usize).min(4);
                    let planes: Vec<(u32, u64)> = i.planes[..n].iter().map(|p| (p.stride, p.offset)).collect();
                    // Every plane in one buffer, or none of this applies (3.3).
                    let ids: Vec<(u64, u64)> = i.planes[..n].iter().map(|p| { let mut st = unsafe { std::mem::zeroed::<libc::stat>() }; unsafe { libc::fstat(p.fd, &mut st) }; (st.st_dev, st.st_ino) }).collect();
                    if n == 0 || ids.iter().any(|x| *x != ids[0]) { P.with(|p| if let Some(p) = p.borrow_mut().as_mut() { p.errors.push(format!("planes in {} buffers", ids.len())); }); return; }
                    let e = &i.extra;
                    let damage = (e.has_capture_update_rect != 0).then(|| { let r = &e.capture_update_rect; (r.x.max(0) as u32, r.y.max(0) as u32, r.width.max(0) as u32, r.height.max(0) as u32) });
                    on_frame(Frame {
                        fd: i.planes[0].fd, planes, modifier: i.modifier, bgra: *i.format.as_ref() == cef::sys::cef_color_type_t::CEF_COLOR_TYPE_BGRA_8888,
                        w: e.coded_size.width as u32, h: e.coded_size.height as u32,
                        visible: (e.visible_rect.x, e.visible_rect.y, e.visible_rect.width, e.visible_rect.height), content: (e.content_rect.x, e.content_rect.y, e.content_rect.width, e.content_rect.height), source: (e.has_source_size != 0).then_some((e.source_size.width, e.source_size.height)), damage,
                    });
                }
            }
        }
        wrap_client! {
            pub struct ProbeClient { render: RenderHandler, }
            impl Client {
                fn render_handler(&self) -> Option<RenderHandler> { Some(self.render.clone()) }
            }
        }
    }

    fn arg(name: &str) -> Option<String> {
        let a: Vec<String> = std::env::args().collect();
        a.iter().position(|x| x == name).and_then(|i| a.get(i + 1).cloned())
    }

    pub fn main() {
        if let Some(fd) = arg("--consumer") { consumer::run(fd.parse().unwrap_or(-1)); }
        let _ = cef::api_hash(cef::sys::CEF_API_VERSION_LAST, 0);
        let args = cef::args::Args::new();
        let ozone = arg("--ozone").unwrap_or_else(|| "x11".into());
        let mut app = cef_parts::ProbeApp::new(ozone.clone());
        let code = cef::execute_process(Some(args.as_main_args()), Some(&mut app), std::ptr::null_mut());
        if code >= 0 { std::process::exit(code); }
        host(args, app, &ozone);
    }

    fn host(args: cef::args::Args, mut app: App, ozone: &str) -> ! {
        let vendor = match arg("--gpu").as_deref() { Some("nvidia") => 0x10de, _ => 0x1002 };
        let want: usize = arg("--frames").and_then(|s| s.parse().ok()).unwrap_or(300);
        let gpu = match open_gpu(vendor) { Ok(g) => g, Err(e) => { println!("NO-GO: {e}"); std::process::exit(3) } };
        println!("host GPU: {} (ozone {ozone})", gpu.words);
        // The second process: this one again, on the other end of a socket pair.
        let mut sv = [0; 2];
        if unsafe { libc::socketpair(libc::AF_UNIX, libc::SOCK_SEQPACKET | libc::SOCK_CLOEXEC, 0, sv.as_mut_ptr()) } != 0 { println!("NO-GO: socketpair"); std::process::exit(1); }
        unsafe { libc::fcntl(sv[1], libc::F_SETFD, 0) };
        let mut child = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--consumer", &sv[1].to_string(), "--vendor", &gpu.vendor.to_string(), "--device", &gpu.device_id.to_string()]).spawn().expect("the consumer");
        unsafe { libc::close(sv[1]) };
        let sock = sv[0];
        match recv(sock, Some(Duration::from_secs(20))) {
            Ok(Some((v, _))) if v["ready"].is_string() => println!("consumer GPU: {}", v["ready"].as_str().unwrap_or("")),
            Ok(Some((v, _))) => { println!("NO-GO: the consumer: {}", v["error"].as_str().unwrap_or("?")); let _ = child.kill(); std::process::exit(3) }
            other => { println!("NO-GO: the consumer did not start: {:?}", other.err()); let _ = child.kill(); std::process::exit(3) }
        }
        P.with(|p| *p.borrow_mut() = Some(Probe {
            gpu, sock, layouts: Vec::new(), layout: 0, epoch: 0, slots: Vec::new(), slots_key: (0, 0, false), retired: HashMap::new(), imports: HashMap::new(),
            first: true, frames: 0, no_slot: 0, errors: Vec::new(), times_full: Vec::new(), times_all: Vec::new(), fence_waits: Vec::new(), cpu_paints: 0, scaled: 0, t0: Instant::now(),
        }));
        let exe_dir = std::env::current_exe().ok().and_then(|p| p.parent().map(|p| p.to_path_buf())).unwrap_or_default();
        let cache = exe_dir.join("probe-cache");
        let settings = cef::Settings {
            no_sandbox: 1, windowless_rendering_enabled: 1, multi_threaded_message_loop: 0, external_message_pump: 0,
            root_cache_path: CefString::from(cache.to_string_lossy().as_ref()),
            resources_dir_path: CefString::from(exe_dir.to_string_lossy().as_ref()),
            locales_dir_path: CefString::from(exe_dir.join("locales").to_string_lossy().as_ref()),
            log_file: CefString::from(exe_dir.join("probe-cef.log").to_string_lossy().as_ref()),
            log_severity: LogSeverity::WARNING, ..Default::default()
        };
        if cef::initialize(Some(args.as_main_args()), Some(&settings), Some(&mut app), std::ptr::null_mut()) != 1 { println!("NO-GO: CEF did not start"); std::process::exit(1); }
        let mut wi = WindowInfo::default().set_as_windowless(Default::default());
        wi.shared_texture_enabled = 1;
        let bs = BrowserSettings { windowless_frame_rate: 60, background_color: 0xff00_0000, ..Default::default() };
        let mut client = cef_parts::ProbeClient::new(cef_parts::ProbeRender::new());
        let Some(browser) = browser_host_create_browser_sync(Some(&wi), Some(&mut client), Some(&CefString::from(data_url(PAGE).as_str())), Some(&bs), None, None) else { println!("NO-GO: no browser"); std::process::exit(1) };
        let bh = browser.host().expect("the browser's host");

        let (mut right, mut wrong, mut late_seen) = (0usize, Vec::<String>::new(), 0u64);
        let (mut last_n, mut older) = (0u32, 0usize);
        let mut consumer_ms = Vec::new();
        let mut tiled_ok: Option<bool> = None;
        let (mut phase, mut hidden_at, mut hid) = (0usize, None::<Instant>, false);
        let start = Instant::now();
        while right + wrong.len() < want && start.elapsed() < Duration::from_secs(120) {
            cef::do_message_loop_work();
            loop {
                match recv(sock, Some(Duration::from_millis(1))) {
                    Ok(None) => break,
                    Err(e) => { println!("NO-GO: {e}"); std::process::exit(1) }
                    Ok(Some((v, _))) => {
                        if let Some(r) = v.get("release") {
                            let (ep, i) = (r["epoch"].as_u64().unwrap_or(0), r["slot"].as_u64().unwrap_or(0) as usize);
                            P.with(|p| {
                                let mut p = p.borrow_mut();
                                let p = p.as_mut().unwrap();
                                if ep == p.epoch { if let Some(s) = p.slots.get_mut(i) { s.busy = false; } }
                                else if let Some(s) = p.retired.remove(&(ep, i)) { free(&p.gpu, s); }
                            });
                            consumer_ms.push(r["ms"].as_f64().unwrap_or(0.0));
                            match r["n"].as_u64() {
                                Some(n) => {
                                    right += 1;
                                    if (n as u32) < last_n { older += 1; }
                                    last_n = n as u32;
                                }
                                None => wrong.push(format!("epoch {ep} slot {i}: {}", r["why"].as_str().unwrap_or("?"))),
                            }
                            let seen = right + wrong.len();
                            if seen * 4 >= want * (phase + 1) && phase + 1 < SIZES.len() {
                                phase += 1;
                                SIZE.with(|s| *s.borrow_mut() = SIZES[phase]);
                                println!("size {}x{} after {seen} frames, at {:.0} ms", SIZES[phase].0, SIZES[phase].1, P.with(|p| p.borrow().as_ref().unwrap().t0.elapsed().as_secs_f64() * 1000.0));
                                bh.was_resized();
                            }
                            if !hid && seen * 8 >= want * 7 { hid = true; hidden_at = Some(Instant::now()); bh.was_hidden(1); println!("hidden after {seen} frames"); }
                        } else if let Some(s) = v.get("slot_ok") {
                            if tiled_ok.is_none() { tiled_ok = Some(s["modifier"].as_u64().unwrap_or(0) != 0); }
                        } else if let Some(s) = v.get("slot_failed") {
                            println!("the consumer refused a slot of {}: {}", modifier_words(s["modifier"].as_u64().unwrap_or(0)), s["why"].as_str().unwrap_or("?"));
                            P.with(|p| { let mut p = p.borrow_mut(); let p = p.as_mut().unwrap(); p.layout += 1; p.slots_key = (0, 0, false); for s in p.slots.iter_mut() { s.busy = false; } });
                            bh.invalidate(PaintElementType::VIEW);
                        }
                    }
                }
            }
            if let Some(t) = hidden_at { if t.elapsed() > Duration::from_millis(600) { hidden_at = None; bh.was_hidden(0); println!("shown again"); } }
        }
        P.with(|p| { let p = p.borrow(); let p = p.as_ref().unwrap(); late_seen = p.no_slot; report(p, right, &wrong, older, late_seen, &consumer_ms, tiled_ok, want); });
        let _ = child.kill();
        std::process::exit(0);
    }

    fn pct(v: &[f64], q: f64) -> f64 {
        if v.is_empty() { return f64::NAN; }
        let mut s = v.to_vec();
        s.sort_by(|a, b| a.partial_cmp(b).unwrap());
        s[((s.len() as f64 - 1.0) * q).round() as usize]
    }

    fn report(p: &Probe, right: usize, wrong: &[String], older: usize, late: u64, consumer: &[f64], tiled: Option<bool>, want: usize) {
        println!("── result ──");
        println!("frames checked {}: right {right}, wrong {}, an older picture after a newer {older}", right + wrong.len(), wrong.len());
        for w in wrong.iter().take(10) { println!("  wrong: {w}"); }
        for e in p.errors.iter().take(10) { println!("  host error: {e}"); }
        println!("frames from CEF {} (and {} scaled by the capturer at a resize, dropped), found no slot free {late}, on_paint (CPU) {}", p.frames, p.scaled, p.cpu_paints);
        let (m, q, w) = (pct(&p.times_full, 0.5), pct(&p.times_full, 0.95), pct(&p.times_full, 1.0));
        println!("callback at 1920x1080 ({} frames): median {m:.2} ms, 95th {q:.2} ms, worst {w:.2} ms", p.times_full.len());
        println!("callback, all sizes ({}): median {:.2} ms, 95th {:.2} ms, worst {:.2} ms", p.times_all.len(), pct(&p.times_all, 0.5), pct(&p.times_all, 0.95), pct(&p.times_all, 1.0));
        println!("of which the fence: median {:.2} ms, worst {:.2} ms; the consumer's import, copy and readback: median {:.2} ms", pct(&p.fence_waits, 0.5), pct(&p.fence_waits, 1.0), pct(consumer, 0.5));
        let slot = p.layouts.get(p.layout).map(|m| modifier_words(*m)).unwrap_or_else(|| "none".into());
        println!("slot layout in use: {slot} (tiled taken: {})", tiled.map(|t| if t { "yes" } else { "no, linear" }).unwrap_or("not known"));
        let go = wrong.is_empty() && p.errors.is_empty() && right >= want && tiled.is_some() && m < 4.0 && q < 8.0;
        println!("{}", if go { "GO" } else { "NO-GO" });
    }

    // ─── The second process: wgpu on the same GPU ───

    mod consumer {
        use super::*;
        use wgpu::hal::api::Vulkan;

        const EXTERNAL_STATE: wgpu::TextureUses = wgpu::TextureUses::COPY_SRC.union(wgpu::TextureUses::RESOURCE);

        struct Imported { tex: wgpu::Texture, image: vk::Image }

        pub fn run(sock: RawFd) -> ! {
            let vendor: u32 = arg("--vendor").and_then(|s| s.parse().ok()).unwrap_or(0);
            let device_id: u32 = arg("--device").and_then(|s| s.parse().ok()).unwrap_or(0);
            let fail = |why: String| -> ! { send(sock, &json!({ "error": why }), None); std::process::exit(3) };
            let inst = wgpu::Instance::new(wgpu::InstanceDescriptor { backends: wgpu::Backends::VULKAN, ..wgpu::InstanceDescriptor::new_without_display_handle() });
            let adapters = futures::executor::block_on(inst.enumerate_adapters(wgpu::Backends::VULKAN));
            let Some(adapter) = adapters.into_iter().find(|a| { let i = a.get_info(); i.vendor == vendor && i.device == device_id }) else { fail("wgpu has no adapter on that GPU".into()) };
            let info = adapter.get_info();
            let words = format!("{} [{:04x}:{:04x}], {} {}", info.name, info.vendor, info.device, info.driver, info.driver_info);
            if !adapter.features().contains(wgpu::Features::VULKAN_EXTERNAL_MEMORY_DMA_BUF) { fail(format!("{words}: no VULKAN_EXTERNAL_MEMORY_DMA_BUF")) }
            let (device, queue) = match futures::executor::block_on(adapter.request_device(&wgpu::DeviceDescriptor { required_features: wgpu::Features::VULKAN_EXTERNAL_MEMORY_DMA_BUF, ..Default::default() })) {
                Ok(d) => d,
                Err(e) => fail(format!("{words}: {e}")),
            };
            send(sock, &json!({ "ready": words }), None);
            let mut slots: HashMap<(u64, u64), Imported> = HashMap::new();
            let mut own: Option<(wgpu::Texture, wgpu::Buffer, u32, u32, u32)> = None;
            loop {
                let (v, fd) = match recv(sock, None) { Ok(Some(x)) => x, _ => std::process::exit(0) };
                if let Some(s) = v.get("slot") {
                    let (ep, i) = (s["epoch"].as_u64().unwrap_or(0), s["slot"].as_u64().unwrap_or(0));
                    slots.retain(|k, _| k.0 == ep);
                    let m = s["modifier"].as_u64().unwrap_or(0);
                    match unsafe { import(&device, s, fd.unwrap_or(-1)) } {
                        Ok(x) => { slots.insert((ep, i), x); send(sock, &json!({ "slot_ok": { "epoch": ep, "slot": i, "modifier": m } }), None); }
                        Err(e) => send(sock, &json!({ "slot_failed": { "epoch": ep, "slot": i, "modifier": m, "why": e } }), None),
                    }
                } else if let Some(f) = v.get("frame") {
                    let (ep, i) = (f["epoch"].as_u64().unwrap_or(0), f["slot"].as_u64().unwrap_or(0));
                    let (w, h, bgra) = (f["w"].as_u64().unwrap_or(1) as u32, f["h"].as_u64().unwrap_or(1) as u32, f["bgra"].as_bool().unwrap_or(true));
                    let t = Instant::now();
                    let res = match slots.get(&(ep, i)) {
                        Some(s) => read(&device, &queue, s, &mut own, w, h).and_then(|(px, row)| check(&px, row as usize, w as usize, h as usize, bgra)),
                        None => Err("no such slot".into()),
                    };
                    let ms = t.elapsed().as_secs_f64() * 1000.0;
                    match res {
                        Ok(n) => send(sock, &json!({ "release": { "epoch": ep, "slot": i, "n": n, "ms": ms } }), None),
                        Err(why) => send(sock, &json!({ "release": { "epoch": ep, "slot": i, "why": format!("{why} (content {}, source {}, all of the frame: {})", f["content"], f["source"], f["full"]), "full": f["full"], "ms": ms } }), None),
                    }
                }
            }
        }

        /// The host's slot on this device, once per slot.
        unsafe fn import(device: &wgpu::Device, s: &Value, fd: RawFd) -> Result<Imported, String> {
            if fd < 0 { return Err("no fd came with the slot".into()); }
            let (w, h, bgra) = (s["w"].as_u64().unwrap_or(0) as u32, s["h"].as_u64().unwrap_or(0) as u32, s["bgra"].as_bool().unwrap_or(true));
            let format = if bgra { wgpu::TextureFormat::Bgra8Unorm } else { wgpu::TextureFormat::Rgba8Unorm };
            let size = wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 };
            let hal = unsafe { device.as_hal::<Vulkan>() }.ok_or("not on Vulkan")?;
            let raw = hal.raw_device();
            let layouts = [vk::SubresourceLayout { offset: s["offset"].as_u64().unwrap_or(0), row_pitch: s["stride"].as_u64().unwrap_or(0), ..Default::default() }];
            let mut explicit = vk::ImageDrmFormatModifierExplicitCreateInfoEXT::default().drm_format_modifier(s["modifier"].as_u64().unwrap_or(0)).plane_layouts(&layouts);
            let mut ext = vk::ExternalMemoryImageCreateInfo::default().handle_types(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT);
            let info = vk::ImageCreateInfo::default().image_type(vk::ImageType::TYPE_2D).format(vk_format(bgra)).extent(vk::Extent3D { width: w, height: h, depth: 1 })
                .mip_levels(1).array_layers(1).samples(vk::SampleCountFlags::TYPE_1).tiling(vk::ImageTiling::DRM_FORMAT_MODIFIER_EXT)
                .usage(vk::ImageUsageFlags::TRANSFER_SRC | vk::ImageUsageFlags::SAMPLED).sharing_mode(vk::SharingMode::EXCLUSIVE).push_next(&mut explicit).push_next(&mut ext);
            let image = unsafe { raw.create_image(&info, None) }.map_err(|e| { unsafe { libc::close(fd) }; format!("create image: {e}") })?;
            let req = unsafe { raw.get_image_memory_requirements(image) };
            let fd_ext = ash::khr::external_memory_fd::Device::new(hal.shared_instance().raw_instance(), raw);
            let mut fdp = vk::MemoryFdPropertiesKHR::default();
            unsafe { fd_ext.get_memory_fd_properties(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT, fd, &mut fdp) }.map_err(|e| format!("fd properties: {e}"))?;
            let mp = unsafe { hal.shared_instance().raw_instance().get_physical_device_memory_properties(hal.raw_physical_device()) };
            let bits = req.memory_type_bits & fdp.memory_type_bits;
            let ty = (0..mp.memory_type_count).find(|i| bits & (1 << i) != 0).ok_or("no memory type")?;
            let mut import = vk::ImportMemoryFdInfoKHR::default().handle_type(vk::ExternalMemoryHandleTypeFlags::DMA_BUF_EXT).fd(fd);
            let mut dedicated = vk::MemoryDedicatedAllocateInfo::default().image(image);
            let mem = unsafe { raw.allocate_memory(&vk::MemoryAllocateInfo::default().allocation_size(req.size).memory_type_index(ty).push_next(&mut import).push_next(&mut dedicated), None) }
                .map_err(|e| { unsafe { libc::close(fd); raw.destroy_image(image, None) }; format!("import memory: {e}") })?;
            unsafe { raw.bind_image_memory(image, mem, 0) }.map_err(|e| format!("bind: {e}"))?;
            let hal_tex = unsafe {
                hal.texture_from_raw(image, &wgpu::hal::TextureDescriptor {
                    label: Some("slot"), size, mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2, format,
                    usage: wgpu::TextureUses::COPY_SRC | wgpu::TextureUses::RESOURCE, memory_flags: wgpu::hal::MemoryFlags::empty(), view_formats: vec![],
                }, None, wgpu::hal::vulkan::TextureMemory::Dedicated(mem))
            };
            drop(hal);
            let tex = unsafe {
                device.create_texture_from_hal::<Vulkan>(hal_tex, &wgpu::TextureDescriptor {
                    label: Some("slot"), size, mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2, format,
                    usage: wgpu::TextureUsages::COPY_SRC | wgpu::TextureUsages::TEXTURE_BINDING, view_formats: &[],
                }, EXTERNAL_STATE)
            };
            Ok(Imported { tex, image })
        }

        fn ownership(device: &wgpu::Device, image: vk::Image, acquire: bool) -> wgpu::CommandBuffer {
            let (raw, family) = unsafe { let h = device.as_hal::<Vulkan>().unwrap(); (h.raw_device().clone(), h.queue_family_index()) };
            let (from, to) = if acquire { (vk::QUEUE_FAMILY_EXTERNAL, family) } else { (family, vk::QUEUE_FAMILY_EXTERNAL) };
            let range = vk::ImageSubresourceRange { aspect_mask: vk::ImageAspectFlags::COLOR, base_mip_level: 0, level_count: 1, base_array_layer: 0, layer_count: 1 };
            let b = vk::ImageMemoryBarrier::default().image(image).subresource_range(range).src_queue_family_index(from).dst_queue_family_index(to)
                .old_layout(vk::ImageLayout::GENERAL).new_layout(vk::ImageLayout::GENERAL)
                .src_access_mask(if acquire { vk::AccessFlags::empty() } else { vk::AccessFlags::MEMORY_READ })
                .dst_access_mask(if acquire { vk::AccessFlags::MEMORY_READ } else { vk::AccessFlags::empty() });
            let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("slot ownership") });
            unsafe {
                enc.as_hal_mut::<Vulkan, _, _>(|e| if let Some(e) = e {
                    raw.cmd_pipeline_barrier(e.raw_handle(), if acquire { vk::PipelineStageFlags::TOP_OF_PIPE } else { vk::PipelineStageFlags::ALL_COMMANDS },
                        if acquire { vk::PipelineStageFlags::ALL_COMMANDS } else { vk::PipelineStageFlags::BOTTOM_OF_PIPE }, vk::DependencyFlags::empty(), &[], &[], &[b]);
                });
            }
            enc.finish()
        }

        /// Slot -> a texture of this process's own -> bytes (what the app's page texture would be read back as).
        fn read(device: &wgpu::Device, queue: &wgpu::Queue, s: &Imported, own: &mut Option<(wgpu::Texture, wgpu::Buffer, u32, u32, u32)>, w: u32, h: u32) -> Result<(Vec<u8>, u32), String> {
            let row = (w * 4).div_ceil(256) * 256;
            if own.as_ref().is_none_or(|o| (o.2, o.3) != (w, h) || o.0.format() != s.tex.format()) {
                let t = device.create_texture(&wgpu::TextureDescriptor { label: Some("page texture"), size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
                    mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2, format: s.tex.format(),
                    usage: wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::COPY_SRC | wgpu::TextureUsages::TEXTURE_BINDING, view_formats: &[] });
                let b = device.create_buffer(&wgpu::BufferDescriptor { label: Some("readback"), size: (row * h) as u64, usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ, mapped_at_creation: false });
                *own = Some((t, b, w, h, row));
            }
            let (t, b, ..) = own.as_ref().unwrap();
            let size = wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 };
            let acquire = ownership(device, s.image, true);
            let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("slot copy") });
            enc.copy_texture_to_texture(s.tex.as_image_copy(), t.as_image_copy(), size);
            enc.transition_resources(std::iter::empty(), std::iter::once(wgpu::TextureTransition { texture: &s.tex, selector: None, state: EXTERNAL_STATE }));
            enc.copy_texture_to_buffer(t.as_image_copy(), wgpu::TexelCopyBufferInfo { buffer: b, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(row), rows_per_image: Some(h) } }, size);
            let release = ownership(device, s.image, false);
            queue.submit([acquire, enc.finish(), release]);
            let slice = b.slice(..);
            slice.map_async(wgpu::MapMode::Read, |_| {});
            device.poll(wgpu::PollType::Wait { submission_index: None, timeout: Some(Duration::from_millis(500)) }).map_err(|e| format!("poll: {e}"))?;
            let px = slice.get_mapped_range().map_err(|e| format!("map: {e:?}"))?.to_vec();
            b.unmap();
            Ok((px, row))
        }
    }
}
