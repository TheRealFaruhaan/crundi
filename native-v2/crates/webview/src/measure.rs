//! The key page's mark for `tools/measure-pages.mjs` (redesign-8-gpu.md 7.3), read only with
//! `CRUNDI_MEASURE_PAGES=1` (off: one cached flag per frame, nothing else).
//!
//! The page draws a number as a strip at its top left: a white square, a black one, then 16
//! squares for the number's bits (white for 1, the highest first), each 16 CSS px. The reader
//! reads it as it takes a frame (client.rs), and keeps when each number first arrived, by the
//! wall clock in ms, so the script, on the same machine, measures from the key it sent to the
//! first frame that shows it. The white square gives the scale: its width is 16 CSS px.

use serde_json::{json, Value};
use std::collections::VecDeque;
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

const BITS: usize = 16;
const KEEP: usize = 512;

static MARKS: Mutex<VecDeque<(u32, f64)>> = Mutex::new(VecDeque::new());

/// Is the mark read (CRUNDI_MEASURE_PAGES=1)?
pub(crate) fn on() -> bool {
    static ON: OnceLock<bool> = OnceLock::new();
    *ON.get_or_init(|| std::env::var("CRUNDI_MEASURE_PAGES").is_ok_and(|v| v == "1"))
}

/// A frame as it is taken (4 bytes a pixel, rows of `w`): a new number is kept with the time.
pub(crate) fn frame(bytes: &[u8], w: u32, h: u32) {
    let Some(n) = read(bytes, w, h) else { return };
    let mut m = MARKS.lock().unwrap();
    if m.back().is_some_and(|&(last, _)| last == n) { return; }
    let at = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs_f64() * 1000.0).unwrap_or(0.0);
    m.push_back((n, at));
    while m.len() > KEEP { m.pop_front(); }
}

/// The numbers seen, each with when it first arrived: `[[n, ms], …]`; null when off.
pub(crate) fn props() -> Value {
    if !on() { return Value::Null; }
    json!(MARKS.lock().unwrap().iter().map(|&(n, at)| json!([n, at])).collect::<Vec<_>>())
}

/// The strip's number, or None when the frame has none (another page, or a frame drawn before it).
pub fn read(bytes: &[u8], w: u32, h: u32) -> Option<u32> {
    let (w, h) = (w as usize, h as usize);
    if bytes.len() < w * h * 4 { return None; }
    let px = |x: usize, y: usize| -> Option<[u8; 3]> { (x < w && y < h).then(|| { let i = (y * w + x) * 4; [bytes[i], bytes[i + 1], bytes[i + 2]] }) };
    let white = |p: [u8; 3]| p.iter().all(|&c| c > 200);
    let black = |p: [u8; 3]| p.iter().all(|&c| c < 55);
    // The white square's width along its middle row: 16 CSS px at the page's scale.
    let mut cell = 0;
    while px(cell, 2).is_some_and(white) { cell += 1; }
    if cell < 8 || (2 + BITS) * cell > w || cell > h { return None; }
    let mid = cell / 2;
    if !px(mid, mid).is_some_and(white) || !px(cell + mid, mid).is_some_and(black) { return None; }
    let mut n = 0u32;
    for i in 0..BITS {
        let p = px((2 + i) * cell + mid, mid)?;
        n = (n << 1) | match (white(p), black(p)) { (true, _) => 1, (_, true) => 0, _ => return None };
    }
    Some(n)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A frame of `w`x`h` grey with the strip for `n` at scale `s`.
    fn page(w: usize, h: usize, s: usize, n: u32) -> Vec<u8> {
        let mut b = vec![128u8; w * h * 4];
        let cell = 16 * s;
        for i in 0..2 + BITS {
            let on = i == 0 || (i >= 2 && n >> (BITS - 1 - (i - 2)) & 1 == 1);
            for y in 0..cell { for x in i * cell..(i + 1) * cell { let o = (y * w + x) * 4; b[o..o + 4].copy_from_slice(&if on { [255; 4] } else { [0, 0, 0, 255] }); } }
        }
        b
    }

    #[test]
    fn reads_the_number_at_each_scale() {
        for (s, n) in [(1, 0), (1, 1), (1, 41_234), (2, 65_535), (2, 7)] {
            let (w, h) = (800, 400);
            assert_eq!(read(&page(w, h, s, n), w as u32, h as u32), Some(n), "scale {s} number {n}");
        }
    }

    #[test]
    fn no_strip_no_number() {
        let (w, h) = (800, 400);
        assert_eq!(read(&vec![128u8; w * h * 4], w as u32, h as u32), None, "a grey page");
        assert_eq!(read(&vec![255u8; w * h * 4], w as u32, h as u32), None, "a white page");
        let mut b = page(w, h, 1, 5);
        let o = (8 * w + 16 * 9 + 8) * 4;
        b[o..o + 3].copy_from_slice(&[128, 128, 128]);
        assert_eq!(read(&b, w as u32, h as u32), None, "a square neither white nor black");
        assert_eq!(read(&page(w, h, 1, 5)[..100], w as u32, h as u32), None, "too few bytes");
        assert_eq!(read(&page(200, 40, 1, 5)[..], 200, 40), None, "narrower than the strip");
    }
}
