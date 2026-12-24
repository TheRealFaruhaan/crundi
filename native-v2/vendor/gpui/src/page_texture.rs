// crundi patch (h): the page texture (native-v2 docs/build/redesign-8-gpu.md section 2).
//
// A web page's picture as one lasting texture of a window's renderer, changed in place, a
// rectangle at a time, instead of a new image for every frame. It lives in the window's
// sprite atlas as an ordinary colour tile in a texture of its own, so it is drawn as any
// image is (a `PolychromeSprite`): clipping, round corners, opacity and cached views keep
// working, and a cached view that is replayed shows the newest picture.
//
// Each renderer implements the atlas's page methods (wgpu, Direct3D 11, Metal); every other
// atlas answers "not supported" and a page then draws nothing. A texture belongs to the
// window that made it: drawn in another window it is skipped, and its owner makes a new one
// there (`PageTexture::window`).

use crate::{
    canvas, AtlasTile, Bounds, Canvas, Corners, DevicePixels, PlatformAtlas, Pixels, Size, WindowId,
};
use std::sync::Arc;

/// The byte order of a page's pixels.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum PageFormat {
    /// Blue, green, red, alpha (CEF's software frames).
    Bgra,
    /// Red, green, blue, alpha.
    Rgba,
}

/// An atlas's handle on a page texture: the tile it fills, and the texture's generation, so a
/// texture the atlas let go (a lost device, a cleared atlas) is never taken for a new one
/// that reuses its place.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PageTile {
    /// The whole texture, as one tile.
    pub tile: AtlasTile,
    /// Distinguishes a new texture that reuses the tile's texture id.
    pub generation: u64,
}

/// Which GPU a window draws with, for a page's frames to come straight from it (step 4 of
/// the spec: the wgpu renderer on Vulkan with dma-buf import; `None` elsewhere).
#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct GpuIdentity {
    /// Linux: the render node (`/dev/dri/renderD128`).
    pub render_node: String,
    /// The driver's name and version.
    pub driver: String,
    /// Linux: the dma-buf modifiers the window can import (BGRA).
    pub modifiers: Vec<u64>,
    /// Windows: the adapter's LUID; macOS: the device's registry id.
    pub adapter: u64,
}

/// A shared image another process made (the browser host's slot, step 4), described as it
/// came: its size, byte order and, on Linux, the dma-buf's layout.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PageSlotDesc {
    /// Its size in device pixels.
    pub width: u32,
    /// Its size in device pixels.
    pub height: u32,
    /// Its pixels' byte order.
    pub format: PageFormat,
    /// Bytes from one row to the next (plane 0).
    pub stride: u32,
    /// Where plane 0 starts in the buffer.
    pub offset: u32,
    /// The DRM format modifier (0: linear).
    pub modifier: u64,
}

/// What a slot's memory comes as: a dma-buf's fd on Linux.
#[cfg(all(unix, not(target_os = "macos")))]
pub type PageSlotHandle = std::os::fd::OwnedFd;
/// What a slot's memory comes as: an NT handle of a shared Direct3D 11 texture on Windows.
#[cfg(windows)]
pub type PageSlotHandle = std::os::windows::io::OwnedHandle;
/// What a slot's memory comes as: an IOSurface on macOS.
#[cfg(target_os = "macos")]
pub type PageSlotHandle = PageSurface;
/// What a slot's memory comes as elsewhere: nothing can be imported.
#[cfg(not(any(unix, windows)))]
pub type PageSlotHandle = u64;

/// An IOSurface (`IOSurfaceRef`) held by one retain: macOS's slot handle. `try_clone` retains
/// it again, as `OwnedFd::try_clone` and `OwnedHandle::try_clone` duplicate theirs.
#[cfg(target_os = "macos")]
#[derive(Debug)]
pub struct PageSurface(std::ptr::NonNull<std::ffi::c_void>);

#[cfg(target_os = "macos")]
#[link(name = "CoreFoundation", kind = "framework")]
unsafe extern "C" {
    fn CFRetain(cf: *const std::ffi::c_void) -> *const std::ffi::c_void;
    fn CFRelease(cf: *const std::ffi::c_void);
}

// An IOSurface may be used from any thread.
#[cfg(target_os = "macos")]
unsafe impl Send for PageSurface {}
#[cfg(target_os = "macos")]
unsafe impl Sync for PageSurface {}

#[cfg(target_os = "macos")]
impl PageSurface {
    /// Takes over one retain of `surface` (an `IOSurfaceRef`); None for null.
    ///
    /// # Safety
    /// `surface` is an IOSurfaceRef whose one retain the caller gives up.
    pub unsafe fn from_retained(surface: *mut std::ffi::c_void) -> Option<PageSurface> {
        std::ptr::NonNull::new(surface).map(PageSurface)
    }
    /// The `IOSurfaceRef`, still held by this.
    pub fn as_ptr(&self) -> *mut std::ffi::c_void {
        self.0.as_ptr()
    }
    /// Another hold on the same surface.
    pub fn try_clone(&self) -> std::io::Result<PageSurface> {
        unsafe { CFRetain(self.0.as_ptr()) };
        Ok(PageSurface(self.0))
    }
}

#[cfg(target_os = "macos")]
impl Drop for PageSurface {
    fn drop(&mut self) {
        unsafe { CFRelease(self.0.as_ptr()) };
    }
}

/// An atlas's handle on an imported slot. Never reused, so a slot let go with a lost device
/// is never taken for a new one (`Window::page_slot_live`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct PageSlot(pub u64);

/// Called once the GPU has finished a slot's copy (from any thread): the slot may be given
/// back. False: the copy was never run (the device was lost).
pub type PageCopyDone = Box<dyn FnOnce(bool) + Send>;

struct Inner {
    tile: PageTile,
    size: Size<DevicePixels>,
    format: Option<PageFormat>,
    window: WindowId,
    atlas: Arc<dyn PlatformAtlas>,
}

impl Drop for Inner {
    fn drop(&mut self) {
        // The renderer keeps the texture alive for a frame it already submitted.
        self.atlas.drop_page_texture(&self.tile);
    }
}

/// A page's texture in one window's renderer. Clones share it; it is freed when the last
/// clone goes (`Window::new_page_texture`).
#[derive(Clone)]
pub struct PageTexture(Arc<Inner>);

impl PageTexture {
    pub(crate) fn new(tile: PageTile, size: Size<DevicePixels>, format: Option<PageFormat>, window: WindowId, atlas: Arc<dyn PlatformAtlas>) -> Self {
        Self(Arc::new(Inner { tile, size, format, window, atlas }))
    }
    /// Its size in device pixels.
    pub fn size(&self) -> Size<DevicePixels> { self.0.size }
    /// The format it was made in (`Window::new_page_texture_as`); None: the renderer's own.
    pub fn format(&self) -> Option<PageFormat> { self.0.format }
    /// The window whose renderer holds it.
    pub fn window(&self) -> WindowId { self.0.window }
    /// The renderer still has it (false after a lost device or a cleared atlas: make a new one
    /// and fill it whole).
    pub fn is_live(&self) -> bool { self.0.atlas.page_texture_live(&self.0.tile) }
    pub(crate) fn tile(&self) -> PageTile { self.0.tile }
    pub(crate) fn atlas(&self) -> &Arc<dyn PlatformAtlas> { &self.0.atlas }
}

impl std::fmt::Debug for PageTexture {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("PageTexture").field("tile", &self.0.tile).field("size", &self.0.size).finish()
    }
}

impl PartialEq for PageTexture {
    fn eq(&self, other: &Self) -> bool { Arc::ptr_eq(&self.0, &other.0) }
}

/// The element: the texture painted over its bounds, scaled when the sizes differ (as
/// `img(..).size_full()`). Nothing is painted for `None`, or in another window than the
/// texture's.
pub fn page_picture(texture: Option<PageTexture>) -> Canvas<()> {
    page_picture_rounded(texture, Corners::default())
}

/// `page_picture` with round corners.
pub fn page_picture_rounded(texture: Option<PageTexture>, corners: Corners<Pixels>) -> Canvas<()> {
    canvas(|_, _, _| {}, move |bounds: Bounds<Pixels>, _, window, _| {
        if let Some(t) = &texture { window.paint_page(bounds, corners, t); }
    })
}
