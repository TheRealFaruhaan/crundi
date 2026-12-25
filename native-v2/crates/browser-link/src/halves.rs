//! The bookkeeping for one view in the host (docs/build/redesign-8-gpu.md sections 3.2 and
//! 4): the CPU path's two halves of its segment, or the GPU path's three slots, each a whole
//! frame, which ones the app holds, and what each is behind by.
//!
//! A frame's changed rectangles are added to what both halves are behind by. It is written
//! into a free half (not the newest, when both are free): only what that half is behind by is
//! copied, and those rectangles go to the app, which copies them into the page's texture. A
//! frame that finds both halves taken is not queued: its damage stays added up, and once a
//! half comes back the host asks CEF for one repaint, so the newest picture always wins.
//! Every half is a whole picture once written (it starts behind by everything), so the app
//! can fill a new texture from any one of them.

use crate::ipc::MAX_RECTS;

/// A rectangle, `x0..x1` by `y0..y1`, in device px.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct R { pub x0: u32, pub y0: u32, pub x1: u32, pub y1: u32 }

impl R {
    pub fn whole(w: u32, h: u32) -> R { R { x0: 0, y0: 0, x1: w, y1: h } }
    pub fn union(self, o: R) -> R { R { x0: self.x0.min(o.x0), y0: self.y0.min(o.y0), x1: self.x1.max(o.x1), y1: self.y1.max(o.y1) } }
    /// The one rectangle around them all (None for none).
    pub fn around(rs: &[R]) -> Option<R> { rs.iter().copied().reduce(R::union) }
    /// Inside `w` x `h` (None when nothing is left).
    pub fn clip(self, w: u32, h: u32) -> Option<R> {
        let r = R { x0: self.x0.min(w), y0: self.y0.min(h), x1: self.x1.min(w), y1: self.y1.min(h) };
        (r.x1 > r.x0 && r.y1 > r.y0).then_some(r)
    }
    /// As `Ev::Paint` carries it: x, y, width, height.
    pub fn xywh(self) -> [u32; 4] { [self.x0, self.y0, self.x1 - self.x0, self.y1 - self.y0] }
}

#[derive(Clone, Debug, Default)]
struct Behind { full: bool, rects: Vec<R> }

impl Behind {
    fn add(&mut self, rs: &[R]) {
        if self.full { return; }
        self.rects.extend_from_slice(rs);
        if self.rects.len() > MAX_RECTS {
            let u = self.rects.iter().copied().reduce(R::union).expect("more than none");
            self.rects = vec![u];
        }
    }
}

/// One view's halves (or slots).
#[derive(Clone, Debug)]
pub struct Halves {
    w: u32,
    h: u32,
    taken: Vec<bool>,
    behind: Vec<Behind>,
    newest: Option<usize>,
    /// A frame found no half free: a repaint is asked for when one comes back.
    pub want: bool,
}

impl Halves {
    /// A new segment for `w` x `h` frames: both halves free and behind by everything.
    pub fn new(w: u32, h: u32) -> Halves { Halves::of(2, w, h) }

    /// `n` of them (the GPU path's three slots), all free and behind by everything.
    pub fn of(n: usize, w: u32, h: u32) -> Halves {
        let full = Behind { full: true, rects: vec![] };
        Halves { w, h, taken: vec![false; n], behind: vec![full; n], newest: None, want: false }
    }

    /// How many there are.
    pub fn len(&self) -> usize { self.taken.len() }

    pub fn is_empty(&self) -> bool { self.taken.is_empty() }

    /// The frame's size.
    pub fn size(&self) -> (u32, u32) { (self.w, self.h) }

    /// Frames of another size in the same segment: both behind by everything, nothing to
    /// compare with. (What the app holds stays held until it releases it.)
    pub fn resize(&mut self, w: u32, h: u32) {
        self.w = w;
        self.h = h;
        self.all();
    }

    /// Both halves behind by everything and nothing to compare with, so the next frame goes
    /// whole (frames of a hidden view were not kept; the app asked for a repaint).
    pub fn all(&mut self) {
        for b in &mut self.behind { *b = Behind { full: true, rects: vec![] }; }
        self.newest = None;
    }

    /// The half that holds the newest picture, to compare a new frame with (None: the next
    /// frame is changed everywhere).
    pub fn newest(&self) -> Option<usize> { self.newest }

    /// A frame changed `rs`: both halves are behind by them.
    pub fn changed(&mut self, rs: &[R]) {
        for b in &mut self.behind { b.add(rs); }
    }

    /// A free half to write, not the newest when both are free. None: both are the app's.
    pub fn pick(&self) -> Option<usize> {
        let free: Vec<usize> = (0..self.len()).filter(|&i| !self.taken[i]).collect();
        free.iter().copied().find(|&i| Some(i) != self.newest).or(free.first().copied())
    }

    /// Half `i` is written: what it was behind by (to copy, and to send), and it is the app's
    /// until released.
    pub fn write(&mut self, i: usize) -> Vec<R> {
        let b = std::mem::take(&mut self.behind[i]);
        self.taken[i] = true;
        self.newest = Some(i);
        if b.full { vec![R::whole(self.w, self.h)] } else { b.rects }
    }

    /// The app released half `i` (any other number is ignored). True when a frame found no
    /// half free meanwhile: ask CEF for one repaint.
    pub fn release(&mut self, i: usize) -> bool {
        if i >= self.len() || !self.taken[i] { return false; }
        self.taken[i] = false;
        std::mem::take(&mut self.want)
    }

    /// Is half `i` the app's?
    pub fn taken(&self, i: usize) -> bool { self.taken.get(i).copied().unwrap_or(false) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn r(x0: u32, y0: u32, x1: u32, y1: u32) -> R { R { x0, y0, x1, y1 } }

    #[test]
    fn the_first_frame_of_each_half_is_whole_then_only_what_it_is_behind_by() {
        let mut h = Halves::new(100, 50);
        assert_eq!(h.newest(), None);
        h.changed(&[r(0, 0, 100, 50)]);
        let a = h.pick().unwrap();
        assert_eq!(h.write(a), vec![R::whole(100, 50)]);
        // The other half: free, so the next frame goes there, whole (never written).
        h.changed(&[r(10, 10, 20, 20)]);
        let b = h.pick().unwrap();
        assert_ne!(a, b);
        assert_eq!(h.write(b), vec![R::whole(100, 50)]);
        assert_eq!(h.newest(), Some(b));
        // Half a back: behind by the second frame's damage only, and the third's.
        assert!(!h.release(a));
        h.changed(&[r(30, 0, 40, 5)]);
        assert_eq!(h.pick(), Some(a));
        assert_eq!(h.write(a), vec![r(10, 10, 20, 20), r(30, 0, 40, 5)]);
    }

    #[test]
    fn both_taken_the_frame_is_noted_and_a_repaint_asked_on_the_release() {
        let mut h = Halves::new(10, 10);
        for _ in 0..2 { h.changed(&[R::whole(10, 10)]); let i = h.pick().unwrap(); h.write(i); }
        h.changed(&[r(1, 1, 2, 2)]);
        assert_eq!(h.pick(), None);
        h.want = true;
        assert!(h.release(0), "the noted frame asks for a repaint");
        assert!(!h.release(0), "a second release of the same half does nothing");
        assert!(!h.release(7));
        // Half 0 is behind by the second frame (whole), the noted one and the next.
        h.changed(&[r(5, 5, 6, 6)]);
        assert_eq!(h.pick(), Some(0));
        assert_eq!(h.write(0), vec![R::whole(10, 10), r(1, 1, 2, 2), r(5, 5, 6, 6)]);
    }

    #[test]
    fn more_than_eight_rectangles_become_their_union() {
        let mut h = Halves::new(100, 100);
        h.changed(&[R::whole(100, 100)]);
        h.write(0);
        h.release(0);
        h.write(1); // half 1 written whole; half 0 is the one behind.
        for i in 0..9 { h.changed(&[r(i * 10, i, i * 10 + 5, i + 1)]); }
        assert_eq!(h.write(0), vec![r(0, 0, 85, 9)]);
    }

    #[test]
    fn a_resize_or_a_repaint_sends_the_next_frame_whole() {
        let mut h = Halves::new(10, 10);
        h.changed(&[R::whole(10, 10)]);
        h.write(0);
        h.release(0);
        h.resize(20, 5);
        assert_eq!((h.size(), h.newest()), ((20, 5), None));
        assert_eq!(h.write(0), vec![R::whole(20, 5)]);
        h.release(0);
        h.all();
        assert_eq!(h.newest(), None);
        assert_eq!(h.write(1), vec![R::whole(20, 5)]);
        assert!(h.taken(1) && !h.taken(0));
    }

    #[test]
    fn three_slots_go_round_and_each_is_behind_by_what_it_missed() {
        let mut h = Halves::of(3, 64, 64);
        assert_eq!(h.len(), 3);
        for i in 0..3 { h.changed(&[R::whole(64, 64)]); let s = h.pick().unwrap(); assert_eq!(s, i); assert_eq!(h.write(s), vec![R::whole(64, 64)]); }
        h.changed(&[r(1, 1, 2, 2)]);
        assert_eq!(h.pick(), None, "all three are the app's");
        assert!(!h.release(3), "no fourth slot");
        h.release(1);
        assert_eq!(h.pick(), Some(1));
        // Slot 1 missed slot 2's whole frame, and the noted one.
        assert_eq!(R::around(&h.write(1)), Some(R::whole(64, 64)));
        h.release(0);
        h.release(2);
        h.changed(&[r(3, 3, 4, 4)]);
        // Two free: not the newest (1); 0 missed 1's and 2's frames.
        assert_eq!(h.pick(), Some(0));
        assert_eq!(r(5, 0, 9, 9).clip(6, 4), Some(r(5, 0, 6, 4)));
        assert_eq!(r(5, 0, 9, 9).clip(5, 4), None);
    }
}
