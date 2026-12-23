//! Ports CrundiDS.crop's sums (app/vendor/crundi-ds.js, "Crop view"): a square crop of a picture for a project's
//! own icon. The picture always covers the frame; drag moves it, pinch, the wheel, the range and + and - zoom it
//! (1x to 8x) round a point that stays put; arrows nudge it 4 (16 with Shift). A square picture never moved or
//! zoomed is sent as its own file, so an SVG or an ICO stays itself. Coordinates are the stage's; the caller
//! measures the frame when the stage's size changes and draws what `place` says. No pointer or clock here.

/// The zoom's range.
pub const ZOOM_MIN: f64 = 1.0;
pub const ZOOM_MAX: f64 = 8.0;
/// The output's least and most side, by default.
pub const OUT_MIN: u32 = 32;
pub const OUT_MAX: u32 = 512;
/// An arrow's nudge, and with Shift.
pub const NUDGE: f64 = 4.0;
pub const NUDGE_SHIFT: f64 = 16.0;
/// + and - zoom by this.
pub const KEY_ZOOM: f64 = 1.1;
/// The wheel: zoom * exp(-deltaY * this).
pub const WHEEL: f64 = 0.002;
/// The stage's words for a screen reader.
pub const LABEL: &str = "Picture to crop: arrow keys move it, plus and minus zoom";
/// When the picture cannot be read, and when the crop cannot be made.
pub const UNREADABLE: &str = "This picture could not be read";
pub const FAILED: &str = "The crop could not be made";

/// The frame's square in the stage: its largest centred square inside its border (a frame squeezed narrower than
/// it is high still crops a square the picture covers, F211).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Frame {
    pub x: f64,
    pub y: f64,
    pub side: f64,
}

impl Frame {
    /// From the frame's box inside its border, at (x, y) in the stage, w by h.
    pub fn of(x: f64, y: f64, w: f64, h: f64) -> Self {
        let side = w.min(h);
        Frame { x: x + (w - side) / 2.0, y: y + (h - side) / 2.0, side }
    }
    fn centre(&self) -> (f64, f64) {
        (self.x + self.side / 2.0, self.y + self.side / 2.0)
    }
}

/// Where and how big to draw the picture: its top left in the stage and its drawn size.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Place {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// What to cut from the picture (in its own pixels) and the output's side.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Cut {
    pub sx: f64,
    pub sy: f64,
    pub side: f64,
    pub out: u32,
}

/// What `blob` sends: the file as it came, or a PNG of this cut.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Send {
    Whole,
    Png(Cut),
}

/// A key the crop takes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Key {
    Left,
    Right,
    Up,
    Down,
    Plus,
    Minus,
}

/// One crop. `nw`, `nh`: the picture's own size (an SVG with none is drawn at the output's size).
#[derive(Clone, Debug, PartialEq)]
pub struct Crop {
    pub nw: f64,
    pub nh: f64,
    cover: f64,
    pub z: f64,
    pub x: f64,
    pub y: f64,
    touched: bool,
    /// The frame it was last laid out in; None until the stage has a size.
    seen: Option<Frame>,
    pub min: u32,
    pub out: u32,
}

impl Crop {
    /// A picture of `nw` by `nh` (0: no size of its own, so the output's), not yet laid out.
    pub fn new(nw: f64, nh: f64) -> Self {
        let nw = if nw > 0.0 { nw } else { OUT_MAX as f64 };
        let nh = if nh > 0.0 { nh } else { OUT_MAX as f64 };
        Crop { nw, nh, cover: 1.0, z: 1.0, x: 0.0, y: 0.0, touched: false, seen: None, min: OUT_MIN, out: OUT_MAX }
    }

    /// Laid out (or not yet: the stage has no size) and ready for moves.
    pub fn ready(&self) -> bool {
        self.seen.is_some()
    }

    fn scale(&self) -> f64 {
        self.cover * self.z
    }

    /// The first lay-out: covering the frame, centred, at 1x. A frame of no size waits.
    pub fn layout(&mut self, f: Frame) {
        if f.side <= 0.0 {
            return;
        }
        self.cover = f.side / self.nw.min(self.nh);
        self.z = 1.0;
        self.x = f.x + (f.side - self.nw * self.cover) / 2.0;
        self.y = f.y + (f.side - self.nh * self.cover) / 2.0;
        self.seen = Some(f);
    }

    /// The stage changed size: the same part of the picture stays in the frame, at the same zoom. Returns whether
    /// anything moved (to draw again).
    pub fn resized(&mut self, f: Frame) -> bool {
        let Some(s) = self.seen else {
            self.layout(f);
            return self.seen.is_some();
        };
        if f.side <= 0.0 || f == s {
            return false;
        }
        let k = f.side / s.side;
        self.cover = f.side / self.nw.min(self.nh);
        self.x = f.x + (self.x - s.x) * k;
        self.y = f.y + (self.y - s.y) * k;
        self.seen = Some(f);
        self.hold();
        true
    }

    fn hold(&mut self) {
        let Some(f) = self.seen else { return };
        let s = self.scale();
        self.x = f.x.min((f.x + f.side - self.nw * s).max(self.x));
        self.y = f.y.min((f.y + f.side - self.nh * s).max(self.y));
    }

    /// Where to draw the picture now.
    pub fn place(&self) -> Place {
        let s = self.scale();
        Place { x: self.x, y: self.y, w: self.nw * s, h: self.nh * s }
    }

    /// The range's value: the zoom to two decimals.
    pub fn range_value(&self) -> f64 {
        (self.z * 100.0).round() / 100.0
    }

    fn moved_from(&mut self, x0: f64, y0: f64) -> bool {
        let m = (self.x - x0).abs() > 0.01 || (self.y - y0).abs() > 0.01;
        if m {
            self.touched = true;
        }
        m
    }

    /// A drag by (dx, dy). A move counts only when the picture really moved (one held straight back leaves it
    /// untouched, F193). Returns whether to draw.
    pub fn drag(&mut self, dx: f64, dy: f64) -> bool {
        if self.seen.is_none() {
            return false;
        }
        let (x0, y0) = (self.x, self.y);
        self.x += dx;
        self.y += dy;
        self.hold();
        self.moved_from(x0, y0)
    }

    /// Zoom to `z` (held to 1 to 8) with the stage's point (px, py) staying where it is.
    pub fn zoom_at(&mut self, z: f64, px: f64, py: f64) -> bool {
        if self.seen.is_none() {
            return false;
        }
        let z = z.clamp(ZOOM_MIN, ZOOM_MAX);
        if z == self.z {
            return false;
        }
        let before = self.scale();
        self.z = z;
        let after = self.scale();
        self.x = px - (px - self.x) * after / before;
        self.y = py - (py - self.y) * after / before;
        self.hold();
        self.touched = true;
        true
    }

    /// Zoom to `z` round the frame's centre (the range, and the crop's own zoom(z)).
    pub fn zoom(&mut self, z: f64) -> bool {
        let Some(f) = self.seen else { return false };
        let (cx, cy) = f.centre();
        self.zoom_at(z, cx, cy)
    }

    /// The wheel, at the stage's point.
    pub fn wheel(&mut self, delta_y: f64, px: f64, py: f64) -> bool {
        self.zoom_at(self.z * (-delta_y * WHEEL).exp(), px, py)
    }

    /// Two fingers from `d0` to `d1` apart, round the stage's point between them.
    pub fn pinch(&mut self, d0: f64, d1: f64, px: f64, py: f64) -> bool {
        d0 > 0.0 && self.zoom_at(self.z * d1 / d0, px, py)
    }

    /// A key: arrows nudge, + and - zoom round the centre.
    pub fn key(&mut self, k: Key, shift: bool) -> bool {
        let Some(f) = self.seen else { return false };
        let step = if shift { NUDGE_SHIFT } else { NUDGE };
        let (cx, cy) = f.centre();
        match k {
            Key::Plus => self.zoom_at(self.z * KEY_ZOOM, cx, cy),
            Key::Minus => self.zoom_at(self.z / KEY_ZOOM, cx, cy),
            Key::Left => self.drag(-step, 0.0),
            Key::Right => self.drag(step, 0.0),
            Key::Up => self.drag(0.0, -step),
            Key::Down => self.drag(0.0, step),
        }
    }

    /// Nothing moved or zoomed it (a picture that is not square is still cut).
    pub fn untouched(&self) -> bool {
        !self.touched
    }

    /// What is sent: a square file never touched goes whole; anything else, the square the frame shows, at its
    /// own size held to `min`..`out`. `from_file`: the picture is a file picked here (a URL is always cut).
    pub fn send(&self, from_file: bool) -> Option<Send> {
        if from_file && !self.touched && self.nw == self.nh {
            return Some(Send::Whole);
        }
        let f = self.seen?;
        let s = self.scale();
        let side = f.side / s;
        let out = (side.round() as i64).clamp(self.min as i64, self.out as i64) as u32;
        Some(Send::Png(Cut { sx: (f.x - self.x) / s, sy: (f.y - self.y) / s, side, out }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The web's test stage: w by h, its frame 16 in with a 1 border, so the box inside is (17, 17) and w - 34 wide.
    fn frame(w: f64, h: f64) -> Frame {
        Frame::of(17.0, 17.0, w - 34.0, h - 34.0)
    }
    fn cut(c: &Crop) -> Cut {
        match c.send(true) {
            Some(Send::Png(k)) => k,
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn untouched_wide_picture_is_its_full_height_centred() {
        let mut c = Crop::new(300.0, 200.0);
        c.layout(frame(240.0, 240.0));
        let k = cut(&c);
        assert_eq!(k.out, 200);
        assert!(k.sy.abs() < 0.01 && (k.side - 200.0).abs() < 0.01 && (k.sx - 50.0).abs() < 0.01, "{k:?}");
    }

    #[test]
    fn a_frame_not_square_still_cuts_inside_the_picture() {
        let mut c = Crop::new(300.0, 200.0);
        c.layout(frame(220.0, 240.0));
        let k = cut(&c);
        assert!(k.sy >= -0.01 && k.sy + k.side <= 200.01 && k.sx >= -0.01 && k.sx + k.side <= 300.01, "{k:?}");
    }

    #[test]
    fn a_square_held_back_goes_whole_until_really_moved() {
        let mut c = Crop::new(200.0, 200.0);
        assert!(!c.drag(5.0, 5.0), "not laid out yet");
        c.layout(frame(240.0, 240.0));
        assert!(!c.drag(10.0, 5.0));
        assert!(!c.key(Key::Left, false));
        assert!(c.untouched() && c.send(true) == Some(Send::Whole));
        // A URL (not a file) is always cut.
        assert!(matches!(c.send(false), Some(Send::Png(_))));
        assert!(c.zoom(1.5));
        assert!(c.drag(10.0, 0.0));
        assert!(!c.untouched() && matches!(c.send(true), Some(Send::Png(_))));
    }

    #[test]
    fn zoom_holds_its_point_and_range() {
        let mut c = Crop::new(400.0, 400.0);
        let f = frame(240.0, 240.0);
        c.layout(f);
        let (px, py) = (f.x + 50.0, f.y + 60.0);
        let before = ((px - c.x) / c.place().w, (py - c.y) / c.place().h);
        assert!(c.zoom_at(2.0, px, py));
        let after = ((px - c.x) / c.place().w, (py - c.y) / c.place().h);
        assert!((before.0 - after.0).abs() < 1e-9 && (before.1 - after.1).abs() < 1e-9);
        assert!(c.zoom_at(50.0, px, py) && c.z == ZOOM_MAX);
        assert!(!c.zoom_at(9.0, px, py), "already at 8x");
        assert!(c.zoom_at(0.1, px, py) && c.z == ZOOM_MIN);
        // Back at 1x the picture covers the frame exactly again.
        let p = c.place();
        assert!((p.x - f.x).abs() < 1e-9 && (p.y - f.y).abs() < 1e-9 && (p.w - f.side).abs() < 1e-9);
        assert!(c.key(Key::Plus, false) && (c.range_value() - 1.1).abs() < 1e-9);
        assert!(c.wheel(-100.0, px, py) && c.z > 1.1);
        assert!(c.pinch(100.0, 50.0, px, py));
        assert!(!c.pinch(0.0, 50.0, px, py));
    }

    #[test]
    fn the_cut_size_is_held() {
        let mut c = Crop::new(2000.0, 1000.0);
        c.layout(frame(240.0, 240.0));
        assert_eq!(cut(&c).out, 512);
        let mut s = Crop::new(20.0, 10.0);
        s.layout(frame(240.0, 240.0));
        assert_eq!(cut(&s).out, 32);
        assert_eq!(Crop::new(0.0, 0.0).nw, 512.0);
    }

    #[test]
    fn a_resize_keeps_the_same_part_in_the_frame() {
        let mut c = Crop::new(300.0, 200.0);
        c.layout(frame(240.0, 240.0));
        c.zoom(2.0);
        c.drag(-30.0, -10.0);
        let k0 = cut(&c);
        assert!(c.resized(frame(340.0, 340.0)));
        let k1 = cut(&c);
        assert!((k0.sx - k1.sx).abs() < 1e-6 && (k0.sy - k1.sy).abs() < 1e-6 && (k0.side - k1.side).abs() < 1e-6);
        assert!(!c.resized(frame(340.0, 340.0)));
        assert!(!c.resized(Frame::of(0.0, 0.0, 0.0, 0.0)), "hidden: keeps its place");
        let mut late = Crop::new(100.0, 100.0);
        assert!(!late.resized(Frame::of(0.0, 0.0, 0.0, 0.0)) && !late.ready());
        assert!(late.resized(frame(240.0, 240.0)) && late.ready());
    }
}
