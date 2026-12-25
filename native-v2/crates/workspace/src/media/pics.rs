//! The small pictures of the tiles and the strips. A picture is asked for
//! when its tile is drawn, six at a time, the last drawn first; it is cut to
//! a square and made as small as its tile away from the UI, so a photo of 12
//! megapixels is never kept, or drawn, whole for a square of 200. What is on
//! screen keeps its own hold on its picture: only the others are let go when
//! there are too many.

use super::*;
use std::collections::HashMap;

const AT_ONCE: usize = 6;
/// More than any screen has tiles: those wanted longest ago were scrolled past.
const WAITING: usize = 400;
/// What the pictures out of sight may take, in bytes.
const ROOM: usize = 96 << 20;

#[derive(Clone, PartialEq, Eq, Hash)]
struct Key { id: String, side: u32 }

/// A tile's picture now.
#[derive(Clone)]
pub enum Face {
    /// On its way.
    Wait,
    Here(Arc<RenderImage>),
    /// It is no picture, or did not come: the kind's icon.
    None,
}

enum Slot { Wanted, Here { pic: Arc<RenderImage>, used: u64 }, Not { net: bool } }

struct Want { key: Key, ext: String, tell: Vec<EntityId> }

#[derive(Default)]
struct Pics { slots: HashMap<Key, Slot>, wants: Vec<Want>, going: Vec<Want>, tick: u64 }
impl Global for Pics {}

/// The picture of `id` for a square `side` device pixels wide. `who` is told
/// when it is there. Call it where it is drawn.
pub fn pic(id: &str, ext: &str, side: u32, who: EntityId, cx: &mut App) -> Face {
    let key = Key { id: id.into(), side };
    let p = cx.default_global::<Pics>();
    p.tick += 1;
    let tick = p.tick;
    match p.slots.get_mut(&key) {
        Some(Slot::Here { pic, used }) => { *used = tick; return Face::Here(pic.clone()); }
        Some(Slot::Not { .. }) => return Face::None,
        Some(Slot::Wanted) => {
            if let Some(w) = p.wants.iter_mut().chain(p.going.iter_mut()).find(|w| w.key == key) { if !w.tell.contains(&who) { w.tell.push(who); } }
            return Face::Wait;
        }
        None => {}
    }
    p.slots.insert(key.clone(), Slot::Wanted);
    p.wants.push(Want { key, ext: ext.into(), tell: vec![who] });
    if p.wants.len() > WAITING { let old = p.wants.remove(0); p.slots.remove(&old.key); }
    cx.defer(pump);
    Face::Wait
}

fn pump(cx: &mut App) {
    loop {
        let Some(api) = crundi_shell::api(cx) else { return };
        let svg = cx.svg_renderer();
        let p = cx.default_global::<Pics>();
        if p.going.len() >= AT_ONCE { return; }
        let Some(want) = p.wants.pop() else { return };
        let (key, ext) = (want.key.clone(), want.ext.clone());
        p.going.push(want);
        let (k, path) = (key.clone(), raw_path(&key.id));
        crundi_shell::run(cx, move || match api.get_bytes(&path) {
            Ok((200, b)) => small(b, &ext, k.side, svg).map(Arc::new).ok_or(false),
            Ok(_) => Err(false),
            Err(_) => Err(true),
        }, move |r, cx| { took(key, r, cx); pump(cx); });
    }
}

fn took(key: Key, r: Result<Arc<RenderImage>, bool>, cx: &mut App) {
    let p = cx.default_global::<Pics>();
    // (Signed out meanwhile: it is no longer wanted.)
    let Some(i) = p.going.iter().position(|w| w.key == key) else { return };
    let want = p.going.remove(i);
    p.tick += 1;
    let used = p.tick;
    p.slots.insert(key, match r { Ok(pic) => Slot::Here { pic, used }, Err(net) => Slot::Not { net } });
    let gone = make_room(p);
    for g in gone { cx.drop_image(g, None); }
    for id in want.tell { cx.notify(id); }
}

fn bytes(i: &RenderImage) -> usize { i.as_bytes(0).map(|b| b.len()).unwrap_or(0) }

/// The pictures nobody shows, the longest unused first, until the rest fits.
fn make_room(p: &mut Pics) -> Vec<Arc<RenderImage>> {
    let mut all: usize = p.slots.values().map(|s| if let Slot::Here { pic, .. } = s { bytes(pic) } else { 0 }).sum();
    if all <= ROOM { return vec![]; }
    let mut free: Vec<(u64, Key)> = p.slots.iter().filter_map(|(k, s)| if let Slot::Here { pic, used } = s { (Arc::strong_count(pic) == 1).then(|| (*used, k.clone())) } else { None }).collect();
    free.sort_by_key(|(used, _)| *used);
    let mut gone = vec![];
    for (_, k) in free {
        if all <= ROOM { break; }
        if let Some(Slot::Here { pic, .. }) = p.slots.remove(&k) { all -= bytes(&pic); gone.push(pic); }
    }
    gone
}

/// Back on the line: those that did not come are asked for again when drawn.
pub fn again(cx: &mut App) { cx.default_global::<Pics>().slots.retain(|_, s| !matches!(s, Slot::Not { net: true })); }

/// Signed out: none of them is this person's any more.
pub fn clear(cx: &mut App) {
    let p = std::mem::take(cx.default_global::<Pics>());
    for s in p.slots.into_values() { if let Slot::Here { pic, .. } = s { cx.drop_image(pic, None); } }
}


/// The middle square of a picture file, `side` wide at most, the right way up.
fn small(b: Vec<u8>, ext: &str, side: u32, svg: SvgRenderer) -> Option<RenderImage> {
    use image::{DynamicImage, ImageDecoder, ImageReader};
    let kind = match crundi_shell::viewer::format_of(&b, ext)? {
        ImageFormat::Png => Some(image::ImageFormat::Png), ImageFormat::Jpeg => Some(image::ImageFormat::Jpeg),
        ImageFormat::Gif => Some(image::ImageFormat::Gif), ImageFormat::Webp => Some(image::ImageFormat::WebP), _ => None,
    };
    let bgra = match kind {
        // (Of a moving one, its first frame.)
        Some(f) => {
            let mut d = ImageReader::with_format(std::io::Cursor::new(b), f).into_decoder().ok()?;
            let way = d.orientation().ok();
            let mut i = DynamicImage::from_decoder(d).ok()?;
            if let Some(o) = way { i.apply_orientation(o); }
            let mut i = square(&i.into_rgba8(), side);
            for px in i.pixels_mut() { px.0.swap(0, 2); }
            i
        }
        None => {
            let whole = crundi_shell::viewer::decode(b, ext, svg)?.image;
            let size = whole.size(0);
            square(&image::RgbaImage::from_raw(size.width.0 as u32, size.height.0 as u32, whole.as_bytes(0)?.to_vec())?, side)
        }
    };
    Some(RenderImage::new(vec![image::Frame::new(bgra)]))
}

fn square(i: &image::RgbaImage, side: u32) -> image::RgbaImage {
    let (w, h) = i.dimensions();
    let s = w.min(h).max(1);
    let cut = image::imageops::crop_imm(i, (w - s.min(w)) / 2, (h - s.min(h)) / 2, s, s);
    if s <= side { cut.to_image() } else { image::imageops::thumbnail(&*cut, side, side) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn a_large_picture_is_a_small_square() {
        // Its middle third is red, its sides blue.
        let wide = image::RgbaImage::from_fn(900, 300, |x, _| image::Rgba(if (300..600).contains(&x) { [255, 0, 0, 255] } else { [0, 0, 255, 255] }));
        let s = square(&wide, 100);
        assert_eq!(s.dimensions(), (100, 100));
        assert!(s.pixels().all(|p| p.0 == [255, 0, 0, 255]));
        // One smaller than its tile is not made larger.
        assert_eq!(square(&image::RgbaImage::new(40, 60), 100).dimensions(), (40, 40));
    }
}
