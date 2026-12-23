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
/// the spec; `None` everywhere until then).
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

struct Inner {
    tile: PageTile,
    size: Size<DevicePixels>,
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
    pub(crate) fn new(tile: PageTile, size: Size<DevicePixels>, window: WindowId, atlas: Arc<dyn PlatformAtlas>) -> Self {
        Self(Arc::new(Inner { tile, size, window, atlas }))
    }
    /// Its size in device pixels.
    pub fn size(&self) -> Size<DevicePixels> { self.0.size }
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
