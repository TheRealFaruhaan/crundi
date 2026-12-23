//! crundi patch (h): the page texture in wgpu's atlas (vendor/gpui/PATCH.md (h),
//! docs/build/redesign-8-gpu.md 7.1). Each test passes as skipped on a machine with no
//! adapter (no Vulkan, no GL).

use gpui::{Bounds, DevicePixels, PageFormat, PlatformAtlas, Point, Size};
use gpui_wgpu::{wgpu, WgpuAtlas};
use std::sync::Arc;

fn device() -> Option<(Arc<wgpu::Device>, Arc<wgpu::Queue>)> {
    let made = gpui::block_on(async {
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
            backends: wgpu::Backends::all(),
            flags: wgpu::InstanceFlags::default(),
            backend_options: wgpu::BackendOptions::default(),
            memory_budget_thresholds: wgpu::MemoryBudgetThresholds::default(),
            display: None,
        });
        let adapter = instance
            .request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::LowPower,
                compatible_surface: None,
                force_fallback_adapter: false,
                apply_limit_buckets: false,
            })
            .await
            .map_err(|e| format!("no adapter: {e}"))?;
        adapter
            .request_device(&wgpu::DeviceDescriptor {
                label: Some("page_texture_test"),
                required_features: wgpu::Features::empty(),
                required_limits: wgpu::Limits::downlevel_defaults().using_resolution(adapter.limits()).using_alignment(adapter.limits()),
                memory_hints: wgpu::MemoryHints::MemoryUsage,
                trace: wgpu::Trace::Off,
                experimental_features: wgpu::ExperimentalFeatures::disabled(),
            })
            .await
            .map_err(|e| format!("no device: {e}"))
    });
    match made {
        Ok((d, q)) => Some((Arc::new(d), Arc::new(q))),
        Err(e) => {
            eprintln!("skipped: {e}");
            None
        }
    }
}

fn rect(x: i32, y: i32, w: i32, h: i32) -> Bounds<DevicePixels> {
    Bounds { origin: Point { x: DevicePixels(x), y: DevicePixels(y) }, size: Size { width: DevicePixels(w), height: DevicePixels(h) } }
}

fn size(w: i32, h: i32) -> Size<DevicePixels> { Size { width: DevicePixels(w), height: DevicePixels(h) } }

#[test]
fn a_rectangle_written_changes_only_that_rectangle() {
    let Some((device, queue)) = device() else { return };
    // Both of the renderer's colour formats, each written in both byte orders.
    for format in [wgpu::TextureFormat::Bgra8Unorm, wgpu::TextureFormat::Rgba8Unorm] {
        let atlas = WgpuAtlas::new(device.clone(), queue.clone(), format);
        let (w, h) = (8usize, 6usize);
        let page = atlas.new_page_texture(size(w as i32, h as i32)).unwrap().expect("a page texture");
        assert_eq!(page.tile.bounds.size, size(w as i32, h as i32), "one tile, the texture's size");
        // Rows longer than the picture (a stride), to prove it is followed.
        let stride = w * 4 + 12;
        let grey = [10u8, 20, 30, 255];
        let mut px = vec![0u8; stride * h];
        for y in 0..h {
            for x in 0..w {
                px[y * stride + x * 4..y * stride + x * 4 + 4].copy_from_slice(&grey);
            }
        }
        assert!(atlas.write_page_texture(&page, rect(0, 0, w as i32, h as i32), stride, &px, PageFormat::Bgra).unwrap());
        // A rectangle of red (BGRA) from a buffer that is noise everywhere else.
        let mut red = vec![99u8; stride * h];
        for y in 1..3 {
            for x in 2..5 {
                red[y * stride + x * 4..y * stride + x * 4 + 4].copy_from_slice(&[0, 0, 255, 255]);
            }
        }
        assert!(atlas.write_page_texture(&page, rect(2, 1, 3, 2), stride, &red, PageFormat::Bgra).unwrap());
        // One pixel of green, given as RGBA.
        let mut green = vec![7u8; stride * h];
        green[5 * stride + 7 * 4..5 * stride + 7 * 4 + 4].copy_from_slice(&[0, 255, 0, 255]);
        assert!(atlas.write_page_texture(&page, rect(7, 5, 1, 1), stride, &green, PageFormat::Rgba).unwrap());
        let back = atlas.read_page_texture(&page).unwrap().expect("read back");
        assert_eq!(back.len(), w * h * 4);
        for y in 0..h {
            for x in 0..w {
                let want: [u8; 4] = if (2..5).contains(&x) && (1..3).contains(&y) {
                    [0, 0, 255, 255]
                } else if (x, y) == (7, 5) {
                    [0, 255, 0, 255]
                } else {
                    grey
                };
                assert_eq!(back[(y * w + x) * 4..(y * w + x) * 4 + 4], want, "{format:?} at {x},{y}");
            }
        }
    }
}

#[test]
fn a_dropped_texture_is_freed_and_its_handle_stays_dead() {
    let Some((device, queue)) = device() else { return };
    let atlas = WgpuAtlas::new(device, queue, wgpu::TextureFormat::Bgra8Unorm);
    let first = atlas.new_page_texture(size(4, 4)).unwrap().expect("a page texture");
    assert!(atlas.page_texture_live(&first));
    atlas.drop_page_texture(&first);
    assert!(!atlas.page_texture_live(&first));
    // Dropped twice: nothing happens. A write or a read of it: refused.
    atlas.drop_page_texture(&first);
    let px = vec![0u8; 4 * 4 * 4];
    assert!(!atlas.write_page_texture(&first, rect(0, 0, 4, 4), 16, &px, PageFormat::Bgra).unwrap());
    assert!(atlas.read_page_texture(&first).unwrap().is_none());
    // The next one takes the freed place; the old handle stays dead.
    let second = atlas.new_page_texture(size(4, 4)).unwrap().expect("a page texture");
    assert_eq!(second.tile.texture_id, first.tile.texture_id, "the freed place is reused");
    assert!(atlas.page_texture_live(&second) && !atlas.page_texture_live(&first));
    // Too large for the device, or empty: refused, not made.
    assert!(atlas.new_page_texture(size(1 << 20, 4)).is_err());
    assert!(atlas.new_page_texture(size(0, 4)).is_err());
}
