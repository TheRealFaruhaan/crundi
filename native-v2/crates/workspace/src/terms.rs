//! The Claude terminal panes (3.2; the web's mountXterm, termSendKey,
//! termSendInput and the input bar; native-gpui's terms.rs): each terminal in
//! a pane ("term:<id>") is subscribed on /ws (`subscribe`: the server sends
//! its scrollback, then `output`), fed into its emulator (vt.rs) and drawn in
//! cells; keys typed into it, a paste, the wheel and its size go back as
//! `input` and `resize`. Its own input bar: the text box (Ctrl+Enter or Send
//! sends the text, then Enter on its own), the key tools, attach (to
//! crundi_attachments).
//!
//! Built on ARCHITECTURE.md:
//! - `TermState` (an entity) holds the emulator. The live hub's batch is one
//!   frame's events: each terminal's `output` in it is joined and fed once,
//!   and the state notifies once (at most one update per frame, as Zed's
//!   terminal batches its pty events).
//! - The pane's body is layout only: three cached leaves side by side, the
//!   screen (`TermScreen`), the cursor over it (`TermCursor`: its blink
//!   redraws only itself) and the input bar (`TermInput`: typing in the box
//!   never redraws the screen; output never redraws the box).
//! - The screen's rows are runs of one style, derived and shaped once per
//!   change of a line (not per frame). While the shell prints, each line is
//!   a cached view of its own (`TermLine`, F205): a line that only moved up
//!   is replayed where it now is (GPUI patch (b); the row height is a whole
//!   number of device pixels), so a frame renders only the lines written.
//!   A still screen, or one partly out of its clip (where a moved view
//!   cannot be replayed), is one element (`grid`) painting every row.
//! - A find mark over each line on show, for Cru's highlight (F202).

use crate::vt;
use crundi_core::attach as rules;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::Sizable as _;
use serde_json::{json, Value};
use std::{cell::Cell as StdCell, collections::HashMap, rc::Rc, sync::{Arc, Mutex}, time::Duration};

pub fn key_of(id: &str) -> String { format!("term:{id}") }
pub fn id_of(key: &str) -> String { key.strip_prefix("term:").unwrap_or(key).to_string() }

/// A terminal's text size (A- / A+, the web's setTermFont): 14 px at first,
/// a pixel a step from 8 to 28; Reset is 14 again.
pub const FONT_BASE: i32 = 14;
pub const FONT_LO: i32 = 8;
pub const FONT_HI: i32 = 28;

/// What the sizes are kept under, the web's own names: `crundi_term_font`
/// (each terminal's size, pinned when it first shows, so a later default
/// does not move it) and `crundi_font_default`'s `term` (the size a new
/// terminal starts at: the last one set; its `chat` is the chats').
pub mod fonts {
    use serde_json::{json, Value};
    fn path() -> std::path::PathBuf { crundi_core::store::config_dir().join("terminals.json") }
    fn all() -> Value {
        if cfg!(test) { return json!({}); }
        std::fs::read_to_string(path()).ok().and_then(|s| serde_json::from_str(&s).ok()).filter(Value::is_object).unwrap_or(json!({}))
    }
    fn ok(v: Option<&Value>) -> Option<i32> { v.and_then(Value::as_i64).map(|n| n as i32).filter(|n| (super::FONT_LO..=super::FONT_HI).contains(n)) }
    /// Terminal `id`'s size: its own, else the default, else 14; and whether it was its own.
    pub fn of(id: &str) -> (i32, bool) {
        let a = all();
        match ok(a.get("crundi_term_font").and_then(|m| m.get(id))) {
            Some(n) => (n, true),
            None => (ok(a.get("crundi_font_default").and_then(|d| d.get("term"))).unwrap_or(super::FONT_BASE), false),
        }
    }
    /// Keep terminal `id` at `px`; `default`: the size new terminals start at too.
    pub fn keep(id: &str, px: i32, default: bool) {
        if cfg!(test) { return; }
        let mut a = all();
        if !a["crundi_term_font"].is_object() { a["crundi_term_font"] = json!({}); }
        a["crundi_term_font"][id] = json!(px);
        if default {
            if !a["crundi_font_default"].is_object() { a["crundi_font_default"] = json!({}); }
            a["crundi_font_default"]["term"] = json!(px);
        }
        let _ = std::fs::create_dir_all(crundi_core::store::config_dir());
        if let Err(e) = std::fs::write(path(), a.to_string()) { log::warn!("terminals: the text size was not kept: {e}"); }
    }
}

/// The size after A- (`d` < 0), A+ (`d` > 0) or Reset (0), as the web's.
pub fn next_font(now: i32, d: i32) -> i32 { if d == 0 { FONT_BASE } else { (now + d.signum()).clamp(FONT_LO, FONT_HI) } }

fn send(cx: &App, id: &str, data: &str) {
    if data.is_empty() { return; }
    crundi_shell::ws_send(cx, &json!({ "type": "input", "id": id, "data": data }));
}

// ─── The state ───

/// One terminal: its emulator, how far the view is scrolled back, its size
/// as sent to the server, its text size.
pub struct TermState {
    pub id: String,
    /// The project it is in (a kept project's terminals stay alive while hidden).
    pub project: String,
    pub term: vt::Term,
    pub back: usize,
    pub sized: bool,
    sent: (usize, usize),
    /// The text size in px (`fonts`).
    pub font: i32,
    /// The output batches fed (one per frame at most).
    pub batches: u64,
    /// A cell's size as last measured by the screen (the cursor reads it).
    pub cell: Rc<StdCell<(f32, f32)>>,
    /// The screen's height as last laid out (the foot grows to 40% of the panel).
    pub screen_h: Rc<StdCell<f32>>,
}

impl TermState {
    fn new(id: &str, project: &str) -> Self {
        TermState { id: id.to_string(), project: project.to_string(), term: vt::Term::new(80, 24), back: 0, sized: false, sent: (0, 0), font: FONT_BASE, batches: 0, cell: Rc::new(StdCell::new((8., 16.))), screen_h: Rc::new(StdCell::new(0.)) }
    }

    /// A frame's output, joined: fed once, one notify.
    pub fn output(&mut self, data: &str, cx: &mut Context<Self>) {
        let before = self.term.scrollback.len();
        self.term.feed(data);
        // Scrolled up: the view stays on the same lines as more come.
        if self.back > 0 { self.back = (self.back + self.term.scrollback.len().saturating_sub(before)).min(self.term.scrollback.len()); }
        self.batches += 1;
        for r in std::mem::take(&mut self.term.replies) { send(cx, &self.id, &r); }
        cx.notify();
    }

    /// The pane's size in cells: the terminal and the server follow.
    pub fn size(&mut self, cols: usize, rows: usize, cx: &mut Context<Self>) {
        let (c, r) = (cols.max(2), rows.max(1));
        if self.sized && self.sent == (c, r) { return; }
        self.term.resize(c, r);
        self.sized = true;
        self.sent = (c, r);
        crundi_shell::ws_send(cx, &json!({ "type": "resize", "id": self.id, "cols": c, "rows": r }));
        cx.notify();
    }

    /// Back online: from the scrollback the server sends on subscribe again
    /// (the web resets each first).
    pub fn resubscribe(&mut self, cx: &mut Context<Self>) {
        self.term.reset();
        self.back = 0;
        crundi_shell::ws_send(cx, &json!({ "type": "subscribe", "id": self.id }));
        crundi_shell::ws_send(cx, &json!({ "type": "resize", "id": self.id, "cols": self.term.cols, "rows": self.term.rows }));
        cx.notify();
    }

    /// A key typed into the terminal: its bytes (xterm's); the newline key
    /// (Settings › Terminal: Shift+Enter, the default, or Ctrl+Enter) a new
    /// line (ESC CR, as the web's); Ctrl+V a paste. True: taken.
    pub fn key(&mut self, text: &str, ctrl: bool, alt: bool, shift: bool, cx: &mut Context<Self>) -> bool {
        if ctrl && (text == "v" || text == "V") { self.paste(cx); return true; }
        let enter = text == "\n" || text == "\r";
        let newline = enter && !alt && (ctrl || shift) && { let c = newline_ctrl(); if c { ctrl && !shift } else { shift && !ctrl } };
        let bytes = if newline { Some("\x1b\r".to_string()) } else { vt::key_bytes(text, ctrl, alt, shift, self.term.app_cursor) };
        let Some(b) = bytes else { return false };
        send(cx, &self.id, &b);
        self.bottom(cx);
        true
    }

    /// Ctrl+V: a picture on the clipboard is saved in the project
    /// (/api/clipboard/paste-image) and its path typed in, "Screenshot
    /// saved: <name>"; else the clipboard's text (bracketed when it asks).
    pub fn paste(&mut self, cx: &mut Context<Self>) {
        let item = cx.read_from_clipboard();
        if let Some(img) = item.as_ref().and_then(clip_image) { return self.paste_image(img, cx); }
        let Some(text) = item.and_then(|c| c.text()).filter(|t| !t.is_empty()) else { return };
        let d = if self.term.bracketed { format!("\x1b[200~{text}\x1b[201~") } else { text };
        send(cx, &self.id, &d);
    }

    /// A picture's bytes to /api/clipboard/paste-image (in the open
    /// project); the path it was saved at goes to the terminal.
    pub fn paste_image(&mut self, bytes: Vec<u8>, cx: &mut Context<Self>) {
        // (Its own project: a terminal of another project's panel saves there.)
        let project = self.project.clone();
        if project.is_empty() { return; }
        use base64::Engine;
        let body = json!({ "project": project, "data": base64::engine::general_purpose::STANDARD.encode(&bytes) });
        let id = self.id.clone();
        crundi_shell::call(cx, move |api| api.post("/api/clipboard/paste-image", &body), move |r, cx| {
            let Ok(d) = r else { return };
            let path = d.get("path").and_then(|p| p.as_str()).unwrap_or("").to_string();
            if d.get("ok").and_then(|o| o.as_bool()) != Some(true) || path.is_empty() { return; }
            send(cx, &id, &path);
            let name = d.get("name").and_then(|n| n.as_str()).unwrap_or("").to_string();
            crate::toast(cx, format!("Screenshot saved: {name}"), w::Toast::Info);
        });
    }

    /// A selection (cells on the lines in view): copied to the clipboard (as xterm.js does).
    pub fn select(&mut self, c0: usize, r0: usize, c1: usize, r1: usize, cx: &mut Context<Self>) {
        let top = self.term.view_top(self.back);
        self.select_at(c0, top + r0, c1, top + r1, cx);
    }

    /// A selection by the lines' places (`vt::Term::view_top`: the same
    /// text wherever the view has scrolled since).
    pub fn select_at(&mut self, c0: usize, r0: usize, c1: usize, r1: usize, cx: &mut Context<Self>) {
        let (c0, r0, c1, r1) = if (r1, c1) < (r0, c0) { (c1, r1, c0, r0) } else { (c0, r0, c1, r1) };
        let text = { let v = self.term.lines_at(r0, r1); selection_text(&v, c0, 0, c1, r1 - r0) };
        if text.is_empty() { return; }
        cx.write_to_clipboard(ClipboardItem::new_string(text.clone()));
        crate::note_copy(cx, text);
    }

    /// The wheel: up or down the scrollback; on the alternate screen (a
    /// full-screen program) the arrow keys instead.
    pub fn scroll(&mut self, lines: i32, cx: &mut Context<Self>) {
        if self.term.is_alt() {
            let app = self.term.app_cursor;
            let k = if lines > 0 { if app { "\x1bOA" } else { "\x1b[A" } } else if app { "\x1bOB" } else { "\x1b[B" };
            send(cx, &self.id, &k.repeat(lines.unsigned_abs() as usize));
            return;
        }
        let max = self.term.scrollback.len();
        let back = if lines > 0 { (self.back + lines as usize).min(max) } else { self.back.saturating_sub(lines.unsigned_abs() as usize) };
        if back != self.back { self.back = back; cx.notify(); }
    }

    pub fn bottom(&mut self, cx: &mut Context<Self>) { if self.back != 0 { self.back = 0; cx.notify(); } }

    pub fn tool(&mut self, name: &str, cx: &mut Context<Self>) { if let Some(b) = tool_bytes(name) { send(cx, &self.id, b); } }

    /// Send: the text, then Enter as its own write 60 ms later (an agent's
    /// interface takes a burst as a paste and would keep a trailing CR in
    /// it); an empty Send is Enter, at once (the web's termSendInput).
    pub fn send_text(&mut self, text: &str, cx: &mut Context<Self>) {
        if text.is_empty() { send(cx, &self.id, "\r"); self.bottom(cx); return; }
        send(cx, &self.id, text);
        let id = self.id.clone();
        cx.spawn(async move |_, cx: &mut AsyncApp| {
            cx.background_executor().timer(Duration::from_millis(60)).await;
            let _ = cx.update(|cx| send(cx, &id, "\r"));
        }).detach();
        self.bottom(cx);
    }

    pub fn set_zoom(&mut self, d: i32, cx: &mut Context<Self>) {
        let f = next_font(self.font, d);
        // (The web's applyCellFont: kept for this terminal, and the size new ones start at, reset too.)
        let id = self.id.clone();
        crundi_shell::run(cx, move || fonts::keep(&id, f, true), |_, _| {});
        if f != self.font { self.font = f; cx.notify(); }
    }

    pub fn props(&self) -> Value {
        let (cx, cy) = self.term.cursor();
        json!({
            "id": self.id, "key": key_of(&self.id), "cols": self.term.cols, "rows": self.term.rows, "sized": self.sized,
            "screen": self.term.screen_text(), "cursor": [cx, cy], "alt": self.term.is_alt(), "back": self.back,
            "scrollback": self.term.scrollback.len(), "title": self.term.title, "zoom": self.font - FONT_BASE, "font": self.font, "batches": self.batches,
        })
    }
}

// ─── Colours and runs (derived once per change) ───

fn rgb3(r: u8, g: u8, b: u8) -> Hsla { rgb(((r as u32) << 16) | ((g as u32) << 8) | b as u32).into() }

/// TERM_THEME's sixteen: black, red, green, yellow, blue, magenta, cyan,
/// white, then the bright ones.
pub(crate) fn named() -> [Hsla; 16] {
    [T::bg2(), T::bad(), T::ok(), T::warn(), T::accent(), T::ws_term_magenta(), T::ws_term_cyan(), T::t1(),
     T::t3(), T::ws_diff_del_text(), T::ws_diff_add_text(), T::brand_warm(), T::t1(), T::ws_term_magenta_hi(), T::ws_term_cyan_hi(), T::white()]
}

/// The xterm 256-colour palette's colour (16 named from the theme).
pub fn palette(i: u8, named: &[Hsla]) -> Hsla {
    let i = i as usize;
    if i < 16 { return named.get(i).copied().unwrap_or_default(); }
    if i < 232 {
        let lv = [0u8, 95, 135, 175, 215, 255];
        let n = i - 16;
        return rgb3(lv[n / 36], lv[(n / 6) % 6], lv[n % 6]);
    }
    let v = (8 + 10 * (i - 232)) as u8;
    rgb3(v, v, v)
}

fn resolve(c: vt::Color, fallback: Hsla, bold: bool, named: &[Hsla]) -> Hsla {
    match c {
        vt::Color::Default => fallback,
        // Bold text in the eight colours is drawn bright (xterm.js's default).
        vt::Color::Idx(i) if bold && i < 8 => palette(i + 8, named),
        vt::Color::Idx(i) => palette(i, named),
        vt::Color::Rgb(r, g, b) => rgb3(r, g, b),
    }
}

/// A run's colours as drawn (inverse swapped, dim faded): fg, bg.
pub(crate) fn run_colors(st: &vt::Style, named: &[Hsla]) -> (Hsla, Option<Hsla>) {
    let mut fg = resolve(st.fg, T::t1(), st.bold, named);
    let bgc = if st.bg == vt::Color::Default { None } else { Some(resolve(st.bg, T::bg0(), false, named)) };
    let mut bg = bgc;
    if st.inverse { let f = fg; fg = bgc.unwrap_or(T::bg0()); bg = Some(f); }
    if st.dim { fg = fg.opacity(T::WS_TERM_DIM); }
    (fg, bg)
}

/// A line's runs, each character past ASCII on its own (a font's fallback
/// glyph may not be a cell wide: each lands on its own column).
pub fn split_runs(row: &[vt::Cell]) -> Vec<vt::Run> {
    let mut out = vec![];
    for r in vt::runs(row) {
        if r.text.is_ascii() { out.push(r); continue; }
        let mut col = r.col;
        let mut buf = String::new();
        let mut start = col;
        for ch in r.text.chars() {
            let wd = vt::width(ch).max(1);
            if ch.is_ascii() { if buf.is_empty() { start = col; } buf.push(ch); col += 1; continue; }
            if !buf.is_empty() { out.push(vt::Run { col: start, cells: buf.len(), text: std::mem::take(&mut buf), st: r.st }); }
            out.push(vt::Run { col, cells: wd, text: ch.to_string(), st: r.st });
            col += wd;
        }
        if !buf.is_empty() { out.push(vt::Run { col: start, cells: buf.len(), text: buf, st: r.st }); }
    }
    out
}

/// A run as painted: its column and width in cells, its text, colours and face.
#[derive(Clone)]
struct PRun { col: usize, cells: usize, text: SharedString, fg: Hsla, bg: Option<Hsla>, bold: bool, italic: bool, underline: bool }

/// A line's runs, derived once per change of the line (not per frame).
fn paint_runs(row: &[vt::Cell], named: &[Hsla]) -> Vec<PRun> {
    split_runs(row).into_iter().filter_map(|r| {
        let (fg, bg) = run_colors(&r.st, named);
        if bg.is_none() && r.text.trim().is_empty() && !r.st.underline { return None; }
        Some(PRun { col: r.col, cells: r.cells, text: r.text.into(), fg, bg, bold: r.st.bold, italic: r.st.italic, underline: r.st.underline })
    }).collect()
}

/// A glyph of a row, as painted: its place from the row's top left (on its
/// run's baseline), its face and colour.
#[derive(Clone, Copy)]
struct PGlyph { at: Point<Pixels>, font: FontId, id: GlyphId, emoji: bool, color: Hsla }

/// A character as shaped once in a face (bold, italic) at the screen's text
/// size: its glyphs from the cell's left (an ASCII one fills its cell, as
/// the web's xterm.js draws a cell at a time: no ligatures), the baseline
/// and the underline's offset from the row's top.
struct CharShape { glyphs: Vec<(Pixels, FontId, GlyphId, bool)>, base: Pixels, uy: Pixels }

type CharKey = (char, bool, bool);

fn shape_char(c: char, bold: bool, italic: bool, fsize: Pixels, cw: f32, lh: Pixels, window: &Window) -> CharShape {
    let mut buf = [0u8; 4];
    let text = c.encode_utf8(&mut buf);
    let tr = TextRun { len: text.len(), font: mono(bold, italic), color: T::t1(), background_color: None, underline: None, strikethrough: None };
    let layout = window.text_system().layout_line(text, fsize, &[tr], c.is_ascii().then_some(px(cw)));
    let glyphs = layout.runs.iter().flat_map(|sr| sr.glyphs.iter().map(move |g| (g.position.x, sr.font_id, g.id, g.is_emoji))).collect();
    CharShape { glyphs, base: (lh - layout.ascent - layout.descent) / 2. + layout.ascent, uy: underline_y_offset(lh, layout.ascent, layout.descent) }
}

/// One row as painted (one per visible line): its backgrounds, its glyphs
/// (from the characters' shapes, at the text size and cell width it was
/// made for) and its underlines (column, width in cells, colour, offset
/// from the row's top).
struct RowPaint { bgs: Vec<(usize, usize, Hsla)>, glyphs: Vec<PGlyph>, unders: Vec<(usize, usize, Hsla, Pixels)>, text: SharedString }

impl RowPaint {
    fn is_blank(&self) -> bool { self.bgs.is_empty() && self.glyphs.is_empty() && self.unders.is_empty() }

    /// The row's backgrounds, from its top left `o`.
    fn paint_bgs(&self, o: Point<Pixels>, cw: f32, lh: Pixels, window: &mut Window) {
        for &(col, cells, b) in &self.bgs { window.paint_quad(fill(Bounds { origin: point(o.x + px(col as f32 * cw), o.y), size: size(px(cells as f32 * cw), lh) }, b)); }
    }

    /// The row's glyphs and underlines, from its top left `o`.
    fn paint_text(&self, o: Point<Pixels>, cw: f32, fsize: Pixels, window: &mut Window) {
        for g in &self.glyphs {
            let at = o + g.at;
            let _ = if g.emoji { window.paint_emoji(at, g.font, g.id, fsize) } else { window.paint_glyph(at, g.font, g.id, fsize, g.color) };
        }
        for &(col, cells, c, uy) in &self.unders {
            window.paint_underline(point(o.x + px(col as f32 * cw), o.y + uy), px(cells as f32 * cw), &UnderlineStyle { thickness: px(1.), color: Some(c), wavy: false });
        }
    }

    fn new(row: &[vt::Cell], named: &[Hsla], fsize: Pixels, cw: f32, lh: Pixels, chars: &mut HashMap<CharKey, Rc<CharShape>>, window: &Window) -> RowPaint {
        // Its words, for Cru's highlight (a find mark over the line, F202).
        let text: String = row.iter().filter(|c| !c.cont).map(|c| c.ch).collect();
        let mut p = RowPaint { bgs: vec![], glyphs: vec![], unders: vec![], text: text.trim().to_string().into() };
        let mut shape = |c: char, b: bool, i: bool| chars.entry((c, b, i)).or_insert_with(|| Rc::new(shape_char(c, b, i, fsize, cw, lh, window))).clone();
        for run in paint_runs(row, named) {
            if let Some(b) = run.bg { p.bgs.push((run.col, run.cells, b)); }
            if run.underline { let s = shape(' ', run.bold, run.italic); p.unders.push((run.col, run.cells, run.fg, s.uy)); }
            // Each character at its cell (split_runs: an ASCII run one cell
            // a character, anything else a run of its own); spaces draw nothing.
            let mut col = run.col;
            for c in run.text.chars() {
                if c != ' ' {
                    let s = shape(c, run.bold, run.italic);
                    let x0 = px(col as f32 * cw);
                    for &(x, font, id, emoji) in &s.glyphs { p.glyphs.push(PGlyph { at: point(x0 + x, s.base), font, id, emoji, color: run.fg }); }
                }
                col += if c.is_ascii() { 1 } else { vt::width(c).max(1) };
            }
        }
        p
    }
}

/// The rows on show, by line id: what the screen derived from each line,
/// kept while the line is on show and unchanged (a batch derives only the
/// lines it wrote; scrolling only the lines that came into view), and the
/// characters shaped so far, for one text size and cell width.
#[derive(Default)]
struct RowCache { rows: HashMap<u64, Rc<RowPaint>>, chars: HashMap<CharKey, Rc<CharShape>>, for_size: (Pixels, u32), derived: u64 }

impl RowCache {
    /// The visible lines' rows, each from the cache or derived now; lines
    /// no longer on show are let go.
    fn visible(&mut self, lines: &[&vt::Line], fsize: Pixels, cell: (f32, f32), window: &Window) -> Vec<(u64, Rc<RowPaint>)> {
        let key = (fsize, cell.0.to_bits());
        if self.for_size != key { self.rows.clear(); self.chars.clear(); self.for_size = key; }
        let named = named();
        let lh = px(cell.1);
        let mut next: HashMap<u64, Rc<RowPaint>> = HashMap::with_capacity(lines.len());
        let out = lines.iter().map(|l| {
            let id = l.id();
            let r = match next.get(&id).or_else(|| self.rows.get(&id)) {
                Some(r) => r.clone(),
                None => { self.derived += 1; Rc::new(RowPaint::new(l, &named, fsize, cell.0, lh, &mut self.chars, window)) }
            };
            next.insert(id, r.clone());
            (id, r)
        }).collect();
        self.rows = next;
        out
    }
}

/// The text of a selection on the lines in view (from c0,r0 to c1,r1 in
/// order), each line's trailing spaces dropped.
pub fn selection_text(lines: &[&vt::Line], c0: usize, r0: usize, c1: usize, r1: usize) -> String {
    let mut out = vec![];
    for r in r0..=r1.min(lines.len().saturating_sub(1)) {
        let row: &[vt::Cell] = lines[r];
        let from = if r == r0 { c0 } else { 0 };
        let to = if r == r1 { (c1 + 1).min(row.len()) } else { row.len() };
        let s: String = row.get(from.min(row.len())..to.max(from).min(row.len())).unwrap_or(&[]).iter().filter(|c| !c.cont).map(|c| c.ch).collect();
        out.push(s.trim_end().to_string());
    }
    out.join("\n")
}

/// A key of the tools (termSendKey's map).
pub fn tool_bytes(name: &str) -> Option<&'static str> {
    Some(match name {
        "Escape" => "\x1b", "Tab" => "\t", "shift+tab" => "\x1b[Z",
        "ArrowUp" => "\x1b[A", "ArrowDown" => "\x1b[B", "ArrowRight" => "\x1b[C", "ArrowLeft" => "\x1b[D",
        "Home" => "\x1b[H", "End" => "\x1b[F",
        "ctrl+c" => "\x03", "ctrl+z" => "\x1a", "ctrl+a" => "\x01", "ctrl+e" => "\x05", "ctrl+l" => "\x0c", "ctrl+d" => "\x04",
        "Enter" => "\r", "Space" => " ",
        _ => return None,
    })
}

/// Which key makes a new line in a terminal (Settings › Terminal, kept on
/// this device in the client's saved settings, core's `Saved.term_newline`:
/// "ctrl" or the default Shift). Read when Enter comes with Ctrl or Shift,
/// so a change applies to the terminals already open (the web reads it live).
pub fn newline_ctrl() -> bool { crundi_core::store::load().term_newline == "ctrl" }

/// A picture on the clipboard, as bytes.
pub fn clip_image(item: &ClipboardItem) -> Option<Vec<u8>> {
    item.entries().iter().find_map(|e| if let ClipboardEntry::Image(img) = e { Some(img.bytes.clone()) } else { None })
}

/// Text put in the box where the caret is (insertIntoTermInput): a space
/// before it unless one is there, and one after.
pub fn insert_at(text: &str, at: usize, ins: &str) -> (String, usize) {
    let mut at = at.min(text.len());
    while !text.is_char_boundary(at) { at -= 1; }
    let (before, after) = text.split_at(at);
    let lead = if !before.is_empty() && !before.ends_with(char::is_whitespace) { " " } else { "" };
    let trail = if after.is_empty() || !after.starts_with(char::is_whitespace) { " " } else { "" };
    let piece = format!("{lead}{ins}{trail}");
    (format!("{before}{piece}{after}"), at + piece.len())
}

/// A path put in the text box (insertIntoTermInput, at its end): a space
/// each side unless one is there.
pub fn with_path(text: &str, path: &str) -> String {
    let lead = if !text.is_empty() && !text.ends_with(char::is_whitespace) { " " } else { "" };
    format!("{text}{lead}{path} ")
}

/// A GPUI key as the emulator's key text (vt::key_bytes reads the Slint
/// client's: its private-use codes for the arrows, Home, End, F-keys…).
pub fn key_text(key: &str, key_char: Option<&str>, ctrl: bool) -> Option<String> {
    let s = match key {
        "up" => "\u{f700}", "down" => "\u{f701}", "left" => "\u{f702}", "right" => "\u{f703}",
        "home" => "\u{f729}", "end" => "\u{f72b}", "pageup" => "\u{f72c}", "pagedown" => "\u{f72d}",
        "insert" => "\u{f727}", "delete" => "\u{7f}", "backspace" => "\u{8}",
        "enter" => "\n", "tab" => "\t", "escape" => "\u{1b}", "space" => " ",
        k if k.len() >= 2 && k.starts_with('f') && k[1..].parse::<u32>().is_ok_and(|n| (1..=12).contains(&n)) => {
            let n: u32 = k[1..].parse().unwrap_or(1);
            return char::from_u32(0xf704 + n - 1).map(|c| c.to_string());
        }
        k => {
            if ctrl && k.chars().count() == 1 { return Some(k.to_string()); }
            return key_char.filter(|c| !c.is_empty()).map(String::from).or_else(|| (k.chars().count() == 1).then(|| k.to_string()));
        }
    };
    Some(s.to_string())
}

// ─── The screen (a cached leaf) ───

/// A drag over the terminal, by cells: from (c0, r0) to (c1, r1), the rows
/// the lines' places (`vt::Term::view_top`), so it keeps to the same text
/// when the view scrolls or output moves it up, as xterm.js's selection
/// does (F251); `alt`: made on the alternate screen (shown only there).
#[derive(Clone, Copy, Default, PartialEq)]
struct Sel { c0: usize, r0: usize, c1: usize, r1: usize, on: bool, screen: u64 }

fn mono(bold: bool, italic: bool) -> Font {
    let mut f = font(T::MONO_DS);
    if bold { f.weight = T::W_700; }
    if italic { f.style = FontStyle::Italic; }
    f
}

/// The time the screens spent rendering and painting (µs, all terminals),
/// and how many paints: the driver's props show it (what a terminal frame
/// costs the UI thread, measured, not sampled).
pub static SCREEN_US: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
pub static SCREEN_PAINTS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
fn add_us(t: std::time::Instant) { SCREEN_US.fetch_add(t.elapsed().as_micros() as u64, std::sync::atomic::Ordering::Relaxed); }

/// One line of the screen, as painted (a cached leaf, F205): a line's id
/// changes with its content, so its view never changes; when the terminal
/// scrolls, the lines that moved are replayed where they now are (GPUI patch
/// (b): a whole number of device pixels, the row height being one), and only
/// the lines written or come into view render and paint.
pub struct TermLine { row: Rc<RowPaint>, fsize: Pixels, cw: f32, lh: Pixels }

impl Render for TermLine {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("term-line");
        let (row, fsize, cw, lh) = (self.row.clone(), self.fsize, self.cw, self.lh);
        let text = row.text.clone();
        div().relative().size_full().child(canvas(|_, _, _| {}, move |bounds, _, window, _| {
            // Out of sight (the pane scrolled out of the grid): nothing to paint.
            if !bounds.intersects(&window.content_mask().bounds) { return; }
            let t0 = std::time::Instant::now();
            window.paint_layer(bounds, |window| {
                row.paint_bgs(bounds.origin, cw, lh, window);
                row.paint_text(bounds.origin, cw, fsize, window);
            });
            add_us(t0);
        }).size_full()).child(w::find::mark(text))
    }
}

pub struct TermScreen {
    state: Entity<TermState>,
    pub focus: FocusHandle,
    /// Each visible line's row as painted, kept by line id (RowCache), and
    /// the rows on show (by line id, a blank one without a view) with what
    /// they were taken for (the terminal's generation, the scroll, the text
    /// size and the cell; the selection does not count: its rows are drawn
    /// by the screen itself, under the others).
    cache: RowCache,
    shown: Rc<Vec<(Rc<RowPaint>, Option<Entity<TermLine>>)>>,
    lines: HashMap<u64, Entity<TermLine>>,
    drawn: Option<(u64, usize, Pixels, u32)>,
    /// A cell's size, for the text size and scale it was measured at.
    cell: (f32, f32),
    cell_for: (Pixels, u32),
    origin: Rc<StdCell<Point<Pixels>>>,
    /// The screen was not wholly inside its clip when last laid out (its
    /// pane partly or wholly out of the grid's view): its lines, moved,
    /// cannot be replayed (GPUI patch (b) replays only what is wholly in
    /// its clip), so the screen paints them all itself, as one element.
    clipped: Rc<StdCell<bool>>,
    /// Nothing of it was in its clip (its pane out of the grid's view): its
    /// words get no find marks (each mark is made again as a line's words
    /// change, a cost on every frame of a printing terminal no one sees).
    hidden: Rc<StdCell<bool>>,
    /// The shell is printing (changes come within 250 ms of each other):
    /// only then are the lines views of their own. A still screen is one
    /// element: a cached view nested in a pane costs a little on every frame
    /// the Workbench replays that pane, 50 lines' worth for nothing (F205).
    printing: bool,
    last_change: Option<std::time::Instant>,
    quiet: Option<Task<()>>,
    /// Whether `shown` holds the lines' views.
    made_views: bool,
    /// The find marks over the rows the screen paints itself, and what they
    /// were made for.
    own_marks: Rc<Vec<(SharedString, Bounds<Pixels>)>>,
    marks_for: Option<(Option<(u64, usize, Pixels, u32)>, bool, bool, Vec<(usize, usize, usize)>)>,
    pressing: bool,
    sel: Sel,
    _sub: Subscription,
}

impl TermScreen {
    fn new(state: Entity<TermState>, cx: &mut Context<Self>) -> Self {
        let _sub = cx.observe(&state, |this: &mut Self, _, cx| {
            let now = std::time::Instant::now();
            if this.last_change.is_some_and(|t| now - t < Duration::from_millis(250)) { this.printing = true; }
            this.last_change = Some(now);
            // Quiet for 400 ms: the screen is one element again.
            if this.printing && this.quiet.is_none() {
                this.quiet = Some(cx.spawn(async move |this: WeakEntity<Self>, cx: &mut AsyncApp| loop {
                    cx.background_executor().timer(Duration::from_millis(400)).await;
                    let done = this.update(cx, |t, cx| {
                        if t.last_change.is_some_and(|l| l.elapsed() < Duration::from_millis(400)) { return false; }
                        t.printing = false; t.quiet = None; cx.notify(); true
                    });
                    if done.unwrap_or(true) { return; }
                }));
            }
            cx.notify();
        });
        TermScreen { state, focus: cx.focus_handle(), cache: RowCache::default(), shown: Rc::new(vec![]), lines: HashMap::new(), drawn: None, cell: (8., 16.), cell_for: (px(0.), 0), origin: Rc::new(StdCell::new(point(px(0.), px(0.)))), clipped: Rc::new(StdCell::new(false)), hidden: Rc::new(StdCell::new(false)), printing: false, last_change: None, quiet: None, made_views: false, own_marks: Rc::new(vec![]), marks_for: None, pressing: false, sel: Sel::default(), _sub }
    }

    /// The place of the view's first row, and the screen on show (its
    /// count of main/alternate switches).
    fn top(&self, cx: &App) -> (usize, u64) {
        let t = self.state.read(cx);
        (t.term.view_top(t.back), t.term.switches)
    }

    /// The driver's look at the selection: the rows on show it covers and
    /// their text there.
    fn sel_props(&self, cx: &App) -> Value {
        let t = self.state.read(cx);
        let view = t.term.view(t.back);
        let rows = sel_rows(self.sel, t.term.cols, t.term.view_top(t.back), view.len(), t.term.switches);
        Value::Array(rows.iter().map(|(r, a, b)| json!({ "row": r, "text": selection_text(&view, *a, *r, *b, *r) })).collect())
    }

    fn cell_at(&self, p: Point<Pixels>) -> (usize, usize) {
        let pad = f32::from(T::S_1);
        let o = self.origin.get();
        let (cw, ch) = (self.cell.0.max(1.), self.cell.1.max(1.));
        let x = (f32::from(p.x - o.x) - pad).max(0.);
        let y = (f32::from(p.y - o.y) - pad).max(0.);
        ((x / cw) as usize, (y / ch) as usize)
    }
}

/// A selection's rows on show (of `rows` from the place `top`) and, for
/// each, its first and last cell (in order).
/// A selection made before the screen last switched (main/alternate) shows
/// nothing: xterm.js clears it when the buffer changes.
fn sel_rows(sel: Sel, cols: usize, top: usize, rows: usize, screen: u64) -> Vec<(usize, usize, usize)> {
    if !sel.on || sel.screen != screen { return vec![]; }
    let ((c0, r0), (c1, r1)) = if (sel.r1, sel.c1) < (sel.r0, sel.c0) { ((sel.c1, sel.r1), (sel.c0, sel.r0)) } else { ((sel.c0, sel.r0), (sel.c1, sel.r1)) };
    (r0.max(top)..=r1.min((top + rows).saturating_sub(1))).filter_map(|r| {
        let from = if r == r0 { c0 } else { 0 };
        let to = if r == r1 { c1 } else { cols.saturating_sub(1) };
        (to >= from).then_some((r - top, from, to))
    }).collect()
}

impl Render for TermScreen {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("term-screen");
        let t0 = std::time::Instant::now();
        let st = self.state.read(cx);
        let fsize = px(st.font as f32);
        let sf = window.scale_factor();
        // The cell: the mono face's advance at this size, measured on a
        // shaped line of cells (a glyph's advance alone may be off by the
        // renderer's rounding over a long run), and the row a whole number
        // of device pixels (as xterm.js floors its cell height), so a line
        // that scrolls moves by whole pixels; once per text size and scale.
        if self.cell_for != (fsize, sf.to_bits()) {
            const PROBE: &str = "MMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMM";
            let run = TextRun { len: PROBE.len(), font: font(T::MONO_DS), color: T::t1(), background_color: None, underline: None, strikethrough: None };
            let line = window.text_system().shape_line(PROBE.into(), fsize, &[run], None);
            let ch = (f32::from(fsize) * T::WS_TERM_LH * sf).floor().max(1.) / sf;
            self.cell = (f32::from(line.width) / PROBE.len() as f32, ch);
            self.cell_for = (fsize, sf.to_bits());
            st.cell.set(self.cell);
        }
        // The rows on show, taken again only when the terminal changed; of
        // those only the lines that changed or came into view are derived,
        // shaped and given a view (the rest are the cache's).
        let key = (st.term.generation, st.back, fsize, self.cell.1.to_bits());
        let per_line = self.printing && !self.clipped.get();
        if self.drawn != Some(key) || self.made_views != per_line {
            let lines = st.term.view(st.back);
            let rows = self.cache.visible(&lines, fsize, self.cell, window);
            let (cw, lh) = (self.cell.0, px(self.cell.1));
            let mut keep: HashMap<u64, Entity<TermLine>> = HashMap::with_capacity(rows.len());
            let mut shown = Vec::with_capacity(rows.len());
            for (id, row) in rows {
                // A blank row draws nothing; a line twice on show (a copy
                // keeps its id) is drawn by the screen the second time.
                let view = (per_line && !row.is_blank() && !keep.contains_key(&id)).then(|| {
                    let v = self.lines.remove(&id).filter(|v| { let l = v.read(cx); l.fsize == fsize && l.cw == cw && l.lh == lh })
                        .unwrap_or_else(|| { let row = row.clone(); cx.new(|_| TermLine { row, fsize, cw, lh }) });
                    keep.insert(id, v.clone());
                    v
                });
                shown.push((row, view));
            }
            self.lines = keep;
            self.shown = Rc::new(shown);
            self.drawn = Some(key);
            self.made_views = per_line;
        }
        let st = self.state.read(cx);
        let (cw, ch) = self.cell;
        let (back, cols) = (st.back, st.term.cols);
        let id = st.id.clone();
        let sel = sel_rows(self.sel, cols, st.term.view_top(back), self.shown.len(), st.term.switches);
        let origin = self.origin.clone();
        let screen_h = st.screen_h.clone();
        let state = self.state.downgrade();
        let pad = T::S_1;
        // What the screen paints itself: the rows under the selection (their
        // backgrounds, the selection, then their text) and a line twice on
        // show; every row while the screen is clipped.
        let all = !per_line;
        let own: Vec<(usize, Rc<RowPaint>, Option<(usize, usize)>)> = self.shown.iter().enumerate().filter_map(|(r, (row, view))| {
            let s = sel.iter().find(|x| x.0 == r).map(|x| (x.1, x.2));
            (s.is_some() || ((all || view.is_none()) && !row.is_blank())).then(|| (r, row.clone(), s))
        }).collect();
        let (clipped, hidden) = (self.clipped.clone(), self.hidden.clone());
        // Their words' find marks, one element for them all, made again only
        // when what the screen paints itself changed (none while out of sight).
        let mk = (self.drawn, all, self.hidden.get(), sel.clone());
        if self.marks_for.as_ref() != Some(&mk) {
            let items: Vec<(SharedString, Bounds<Pixels>)> = if self.hidden.get() { vec![] } else {
                own.iter().filter(|(_, row, _)| !row.text.is_empty())
                    .map(|(r, row, _)| (row.text.clone(), Bounds::new(point(pad, pad + px(*r as f32 * ch)), size(px(cols as f32 * cw), px(ch))))).collect()
            };
            self.own_marks = Rc::new(items);
            self.marks_for = Some(mk);
        }
        let own_marks = w::find::marks(self.own_marks.clone());
        let grid = canvas(
            move |bounds, window, cx| {
                origin.set(bounds.origin);
                screen_h.set(f32::from(bounds.size.height));
                // (What is shown: a wide clip's real clip; the paint below
                // draws all its wider mask holds.)
                let m = window.visible_mask();
                hidden.set(!bounds.intersects(&m));
                clipped.set(!(bounds.left() >= m.left() && bounds.top() >= m.top() && bounds.right() <= m.right() && bounds.bottom() <= m.bottom()));
                let (bw, bh) = (f32::from(bounds.size.width) - 2. * f32::from(pad), f32::from(bounds.size.height) - 2. * f32::from(pad));
                let (c, r) = ((bw / cw.max(1.)).floor().max(2.) as usize, (bh / ch.max(1.)).floor().max(1.) as usize);
                // (After the frame: the server and the emulator follow the pane.)
                let state = state.clone();
                cx.defer(move |cx| { let _ = state.update(cx, |t, cx| t.size(c, r, cx)); });
            },
            move |bounds, _, window, _| {
                if own.is_empty() || !bounds.intersects(&window.content_mask().bounds) { return; }
                let t0 = std::time::Instant::now();
                SCREEN_PAINTS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                let o = bounds.origin + point(pad, pad);
                let lh = px(ch);
                window.paint_layer(bounds, |window| {
                    for (r, row, s) in &own {
                        let top = point(o.x, o.y + px(*r as f32 * ch));
                        row.paint_bgs(top, cw, lh, window);
                        // The selection: whole cells.
                        if let Some((from, to)) = *s { window.paint_quad(fill(Bounds { origin: point(o.x + px(from as f32 * cw), top.y), size: size(px((to - from + 1) as f32 * cw), lh) }, T::ws_term_sel())); }
                        row.paint_text(top, cw, fsize, window);
                    }
                });
                add_us(t0);
            },
        ).absolute().top_0().left_0().size_full();
        // The other lines, each its own cached view at its row.
        let width = px(cols as f32 * cw);
        let line_views: Vec<AnyElement> = self.shown.iter().enumerate().filter_map(|(r, (_, view))| {
            let v = view.as_ref()?;
            if all || sel.iter().any(|x| x.0 == r) { return None; }
            Some(v.clone().cached(StyleRefinement::default().absolute().top(pad + px(r as f32 * ch)).left(pad).w(width).h(px(ch))).into_any_element())
        }).collect();
        add_us(t0);
        div().id(SharedString::from(format!("term-{id}"))).track_focus(&self.focus).relative().size_full().overflow_hidden().bg(T::bg0()).cursor_text()
            .child(grid)
            .children(line_views)
            .child(own_marks)
            .on_key_down(cx.listener(|this, e: &KeyDownEvent, _, cx| {
                let m = &e.keystroke.modifiers;
                let Some(text) = key_text(&e.keystroke.key, e.keystroke.key_char.as_deref(), m.control) else { return };
                if this.state.update(cx, |t, cx| t.key(&text, m.control, m.alt, m.shift, cx)) { cx.stop_propagation(); }
            }))
            .on_mouse_down(MouseButton::Left, cx.listener(|this, e: &MouseDownEvent, window, cx| {
                this.focus.focus(window, cx);
                let (c, r) = this.cell_at(e.position);
                let (top, screen) = this.top(cx);
                let r = top + r;
                this.pressing = true;
                let was = this.sel.on;
                this.sel = Sel { c0: c, r0: r, c1: c, r1: r, on: false, screen };
                if was { cx.notify(); }
            }))
            .on_mouse_move(cx.listener(|this, e: &MouseMoveEvent, _, cx| {
                if !this.pressing || e.pressed_button != Some(MouseButton::Left) { return; }
                let (c, r) = this.cell_at(e.position);
                let r = this.top(cx).0 + r;
                let mut s = this.sel;
                s.c1 = c; s.r1 = r;
                if (c, r) != (s.c0, s.r0) { s.on = true; }
                if s != this.sel { this.sel = s; cx.notify(); }
            }))
            .on_mouse_up(MouseButton::Left, cx.listener(|this, _, _, cx| {
                if !this.pressing { return; }
                this.pressing = false;
                if this.sel.on { let s = this.sel; this.state.update(cx, |t, cx| t.select_at(s.c0, s.r0, s.c1, s.r1, cx)); }
            }))
            .on_scroll(cx.listener(move |this, e: &ScrollEvent, _, cx| {
                let y = f32::from(e.delta.pixel_delta(px(ch)).y);
                // (T7: a sideways scroll is not the terminal's: it goes on, to
                // the workbench strip.)
                let d = e.delta.pixel_delta(px(ch));
                if (e.modifiers.shift && d.x == px(0.)) || d.x.abs() > d.y.abs() { return; }
                if y > 0. { this.state.update(cx, |t, cx| t.scroll(T::WS_TERM_WHEEL, cx)); } else if y < 0. { this.state.update(cx, |t, cx| t.scroll(-T::WS_TERM_WHEEL, cx)); }
                cx.stop_propagation();
            }))
            // Scrolled up: the jump to the bottom (.term-scroll-bottom).
            .when(back > 0, |d| d.child(div().absolute().right(T::S_3).bottom(T::S_3)
                .child(w::icon_button(SharedString::from(format!("term-bottom-{id}")), IconName::ArrowDown, "Scroll to bottom").on_click(cx.listener(|this, _, _, cx| this.state.update(cx, |t, cx| t.bottom(cx)))))))
    }
}

// ─── The cursor (a cached leaf over the screen: its blink redraws it alone) ───

pub struct TermCursor {
    state: Entity<TermState>,
    focus: FocusHandle,
    blink_on: bool,
    /// Drawn since the blink's last tick: a caret not on screen (its project
    /// or tab hidden) stops; its next draw starts it again.
    painted: Rc<StdCell<bool>>,
    _blink: Option<Task<()>>,
    _subs: Vec<Subscription>,
}

impl TermCursor {
    fn new(state: Entity<TermState>, focus: FocusHandle, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let subs = vec![
            cx.observe(&state, |this: &mut Self, _, cx| { this.blink_on = true; cx.notify(); }),
            // While the terminal has the keys the cursor blinks (rule 6: only
            // then; a blur stops it).
            cx.on_focus(&focus, window, |this, _, cx| { this.blink_on = true; this.blink(cx); cx.notify(); }),
            cx.on_blur(&focus, window, |this, _, cx| { this._blink = None; this.blink_on = true; cx.notify(); }),
            // Another app in front: the caret stands still (the focus stays).
            cx.observe_window_activation(window, |_, _, cx| cx.notify()),
        ];
        TermCursor { state, focus, blink_on: true, painted: Rc::new(StdCell::new(true)), _blink: None, _subs: subs }
    }

    fn blink(&mut self, cx: &mut Context<Self>) {
        let painted = self.painted.clone();
        self._blink = Some(cx.spawn(async move |this: WeakEntity<Self>, cx: &mut AsyncApp| loop {
            cx.background_executor().timer(Duration::from_millis(T::WS_TERM_BLINK_MS)).await;
            if !painted.replace(false) { let _ = this.update(cx, |c, _| { c._blink = None; c.blink_on = true; }); return; }
            if this.update(cx, |c, cx| { c.blink_on = !c.blink_on; cx.notify(); }).is_err() { return; }
        }));
    }

    /// The caret blinks now (its timer runs).
    pub fn blinking(&self) -> bool { self._blink.is_some() }
}

impl Render for TermCursor {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("term-cursor");
        // It blinks only drawn, with the keys, in the window in front, and
        // with a caret to show (none while the program hides it or the view
        // is scrolled back): else its timer stops, nothing redrawn for it.
        let shown = { let st = self.state.read(cx); st.term.cursor_on && st.back == 0 };
        if shown && self.focus.is_focused(window) && window.is_window_active() {
            self.painted.set(true);
            if self._blink.is_none() { self.blink(cx); }
        } else if self._blink.is_some() { self._blink = None; self.blink_on = true; }
        let st = self.state.read(cx);
        let root = div().size_full();
        if !shown { return root; }
        let (cw, ch) = st.cell.get();
        let (x, y) = st.term.cursor();
        let pad = T::S_1;
        let focused = self.focus.is_focused(window);
        // A block while the terminal has the keys, a frame when not.
        let c = div().absolute().top(pad + px(y as f32 * ch)).left(pad + px(x as f32 * cw)).w(px(cw)).h(px(ch));
        root.child(if focused { c.when(self.blink_on, |d| d.bg(T::line_2())) } else { c.border_1().border_color(T::accent()) })
    }
}

// ─── The foot (a cached leaf; its height measured, as the composer's) ───

/// An upload under way (the row over the box).
#[derive(Default, Clone)]
struct Up { on: bool, busy: bool, name: String, label: String, frac: f32, hide_gen: u64 }

/// The send hint by Settings' New line key (the web's termSendHint): Ctrl
/// Enter is a new line, so Enter sends; else Ctrl Enter sends.
pub fn send_hint(newline_ctrl: bool) -> &'static [&'static str] { if newline_ctrl { &["Enter"] } else { &["Ctrl", "Enter"] } }

/// The field's line (mono 12/1.5).
const LINE: f32 = 18.;

/// How many lines the field grows to: 40% of the panel (the web's termGrow).
pub fn max_rows(panel_h: f32) -> usize { ((panel_h * 0.4) / LINE).floor().max(1.) as usize }

/// Every terminal's foot, for Settings' New line key.
#[derive(Default)]
struct Feet(Vec<WeakEntity<TermInput>>);
impl Global for Feet {}

/// Settings' New line key changed: every foot follows (its hint, its Enter).
pub fn newline_changed(cx: &mut App) {
    let ctrl = newline_ctrl();
    let feet: Vec<Entity<TermInput>> = cx.try_global::<Feet>().map(|f| f.0.iter().filter_map(|w| w.upgrade()).collect()).unwrap_or_default();
    for f in feet { f.update(cx, |t, cx| t.set_newline(ctrl, cx)); }
}

pub struct TermInput {
    state: Entity<TermState>,
    id: String,
    /// Settings' New line key is Ctrl Enter (then Enter sends).
    ctrl: bool,
    /// The lines the field grows to (40% of the panel).
    rows: usize,
    pub input: Entity<w::TextareaState>,
    up: Up,
    pub height: Pixels,
    _subs: Vec<Subscription>,
}

/// Files copied in the system's file manager (Windows' CF_HDROP): their
/// paths, a space between; None when the clipboard has words of its own
/// (those are pasted as they are). Only its own words count as text: gpui's
/// `ClipboardItem::text()` falls back to the paths run together, nothing
/// between them.
pub fn pasted_paths(item: &ClipboardItem) -> Option<String> {
    if item.entries().iter().any(|e| matches!(e, ClipboardEntry::String(s) if !s.text().is_empty())) { return None; }
    let paths: Vec<String> = item.entries().iter().filter_map(|e| if let ClipboardEntry::ExternalPaths(p) = e { Some(p.paths().iter().map(|x| x.to_string_lossy().to_string()).collect::<Vec<_>>()) } else { None }).flatten().collect();
    (!paths.is_empty()).then(|| paths.join(" "))
}

impl TermInput {
    fn new(state: Entity<TermState>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let ctrl = newline_ctrl();
        let input = cx.new(|cx| w::TextareaState::new(window, cx).auto_grow(1, 5).submit_on_enter(ctrl).placeholder("Type to this terminal"));
        let mut subs = vec![
            cx.subscribe_in(&input, window, |this, st, ev: &w::InputEvent, window, cx| {
                let w::InputEvent::PressEnter { secondary, shift } = ev else { return };
                // The New line key (the web's keydown): with Ctrl Enter for a
                // new line, Enter sends and Ctrl Enter puts one in; else Ctrl
                // Enter sends (Enter and Shift Enter are new lines).
                if this.ctrl {
                    if *secondary { st.update(cx, |s, cx| s.insert("\n", window, cx)); }
                    else if !*shift { this.send_box(window, cx); }
                } else if *secondary { this.send_box(window, cx); }
            }),
        ];
        let focus = input.focus_handle(cx);
        subs.extend(w::watch_focus(&focus, window, cx));
        let id = state.read(cx).id.clone();
        let me = cx.entity().downgrade();
        let feet = cx.default_global::<Feet>();
        feet.0.retain(|w| w.upgrade().is_some());
        feet.0.push(me);
        TermInput { state, id, ctrl, rows: 5, input, up: Up::default(), height: px(76.), _subs: subs }
    }

    pub fn text(&self, cx: &App) -> String { self.input.read(cx).value().to_string() }

    pub fn set_text(&mut self, text: &str, window: &mut Window, cx: &mut Context<Self>) {
        let (t, n) = (text.to_string(), text.len());
        self.input.update(cx, |st, cx| { st.set_value(t, window, cx); st.set_selected_range(n..n, cx); });
    }

    /// Settings' New line key: the hint and what Enter does.
    pub fn set_newline(&mut self, ctrl: bool, cx: &mut Context<Self>) {
        if self.ctrl == ctrl { return; }
        self.ctrl = ctrl;
        self.input.update(cx, |s, cx| s.set_submit_on_enter(ctrl, cx));
        cx.notify();
    }

    pub fn newline_ctrl(&self) -> bool { self.ctrl }

    /// Send (and its key): the box's text, then Enter on its own 60 ms
    /// later; an empty Send is Enter. The box empties.
    pub fn send_box(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let t = self.text(cx);
        // The key's own new line is not part of what is sent.
        let t = if self.ctrl { t } else { t.strip_suffix('\n').map(String::from).unwrap_or(t) };
        self.send(&t, window, cx);
    }

    /// The text to the terminal (Enter after it; none: Enter alone), the box empties.
    pub fn send(&mut self, text: &str, window: &mut Window, cx: &mut Context<Self>) {
        let t = text.to_string();
        self.state.update(cx, |s, cx| s.send_text(&t, cx));
        if !self.text(cx).is_empty() { self.set_text("", window, cx); }
    }

    pub fn uploading(&self) -> bool { self.up.on }

    /// Text into the box (insertIntoTermInput): at the caret when the box
    /// has the keys, else at its end; spaced from what is there; the box
    /// takes the keys.
    pub fn insert(&mut self, text: &str, window: &mut Window, cx: &mut Context<Self>) {
        let focused = self.input.focus_handle(cx).is_focused(window);
        let old = self.text(cx);
        let at = if focused { self.input.read(cx).selected_range().start } else { old.len() };
        let (new, caret) = insert_at(&old, at, text);
        self.input.update(cx, |st, cx| { st.set_value(new, window, cx); st.set_selected_range(caret..caret, cx); st.focus(window, cx); });
        cx.notify();
    }

    /// Attach: the system's picker, then the file uploads.
    pub fn attach(&mut self, cx: &mut Context<Self>) {
        if self.up.busy { return; }
        if self.state.read(cx).project.is_empty() { return; }
        let me = cx.entity().downgrade();
        crundi_shell::run(cx, || crundi_core::driver::take_pick().or_else(|| rfd::FileDialog::new().pick_file()), move |p, cx| {
            let Some(path) = p else { return };
            let _ = me.update(cx, |t, cx| t.upload_path(&path, cx));
        });
    }

    /// A file from this machine, uploaded.
    pub fn upload_path(&mut self, path: &std::path::Path, cx: &mut Context<Self>) {
        let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "file".into());
        match std::fs::read(path) { Ok(b) => self.upload(name, b, cx), Err(e) => crate::toast(cx, format!("Upload failed: {e}"), w::Toast::Error) }
    }

    /// Files dropped on the terminal (the web's .terminal-wrap drop): on the
    /// machine Crundi runs on, their own paths go into the box ("File added",
    /// "N files added"); otherwise each uploads. `upload_anyway`: as from
    /// another machine (the driver's).
    pub fn drop_files(&mut self, paths: Vec<std::path::PathBuf>, upload_anyway: bool, window: &mut Window, cx: &mut Context<Self>) {
        if paths.is_empty() || self.state.read(cx).project.is_empty() { return; }
        let local = crundi_shell::api(cx).is_some_and(|a| rules::is_local(a.base()));
        if local && !upload_anyway {
            let joined = paths.iter().map(|p| p.to_string_lossy().to_string()).collect::<Vec<_>>().join(" ");
            self.insert(&joined, window, cx);
            crate::toast(cx, rules::added_toast(paths.len()), w::Toast::Info);
        } else {
            for p in paths { self.upload_path(&p, cx); }
        }
    }

    /// The box's paste: a picture uploads (uploadAttachment, as image.png); a
    /// copied file's path goes in; anything else is the ordinary paste.
    fn paste_handler(cx: &mut Context<Self>) -> impl Fn(&ClipboardItem, &mut Window, &mut App) -> bool + 'static {
        let me = cx.entity().downgrade();
        move |item, window, cx| me.upgrade().is_some_and(|t| Self::paste_item(&t, item, window, cx))
    }

    /// What the box's paste does with a clipboard item; false: the ordinary paste.
    pub fn paste_item(t: &Entity<Self>, item: &ClipboardItem, window: &mut Window, cx: &mut App) -> bool {
        if t.read(cx).state.read(cx).project.is_empty() { return false; }
        if let Some(img) = clip_image(item) { t.update(cx, |t, cx| t.upload("image.png".into(), img, cx)); return true; }
        if let Some(line) = pasted_paths(item) { t.update(cx, |t, cx| t.insert(&line, window, cx)); return true; }
        false
    }

    /// An upload to /api/attachments/upload in the project (the strip shows
    /// its progress), its path into the box, "Attached: <name>".
    pub fn upload(&mut self, name: String, bytes: Vec<u8>, cx: &mut Context<Self>) {
        let project = self.state.read(cx).project.clone();
        if project.is_empty() { return; }
        let me = cx.entity().downgrade();
        let Some(api) = crundi_shell::api(cx) else { return };
        self.up = Up { on: true, busy: true, name: name.clone(), label: "0%".into(), frac: 0.0, hide_gen: self.up.hide_gen + 1 };
        cx.notify();
        // The strip follows the body going out (10 times a second, only while it goes).
        let prog = Arc::new(Mutex::new((0u64, 0u64, false)));
        {
            let (prog, me) = (prog.clone(), me.clone());
            cx.spawn(async move |_, cx: &mut AsyncApp| loop {
                cx.background_executor().timer(Duration::from_millis(100)).await;
                let (sent, total, done) = *prog.lock().unwrap();
                if done { break; }
                let _ = me.update(cx, |t, cx| {
                    let label = rules::progress_label(sent, total);
                    if label != t.up.label { t.up.label = label; t.up.frac = if total == 0 { 0.0 } else { sent as f32 / total as f32 }; cx.notify(); }
                });
            }).detach();
        }
        let n2 = name.clone();
        crundi_shell::run(cx, move || {
            use base64::Engine;
            let body = serde_json::to_vec(&json!({ "project": project, "name": n2, "data": base64::engine::general_purpose::STANDARD.encode(&bytes) })).unwrap_or_default();
            let p2 = prog.clone();
            let r = api.post_with_progress("/api/attachments/upload", &body, &move |sent: u64, total: u64| { let mut g = p2.lock().unwrap(); g.0 = sent; g.1 = total; });
            prog.lock().unwrap().2 = true;
            r
        }, move |r, cx| {
            let answer = match r {
                Err(crundi_core::api::ApiError::SignedOut) => { let s = crundi_shell::stores(cx); s.session.update(cx, |s, cx| s.sign_out("Your sign-in ended. Sign in again.", cx)); return; }
                Err(_) => rules::upload_answer(0, "", &name),
                Ok((status, body)) => rules::upload_answer(status, &body, &name),
            };
            let path = answer.as_ref().ok().map(|(p, _)| p.clone());
            let g = me.update(cx, |t, cx| { t.up.busy = false; cx.notify(); t.up.hide_gen }).ok();
            if let Some(p) = path {
                let me = me.clone();
                crate::with_window(cx, move |window, cx| { let _ = me.update(cx, |t, cx| t.insert(&p, window, cx)); });
            }
            match answer { Ok((_, n)) => crate::toast(cx, format!("Attached: {n}"), w::Toast::Info), Err(e) => crate::toast(cx, e, w::Toast::Error) }
            // The strip stays a moment, then goes.
            if let Some(g) = g {
                let me = me.clone();
                cx.spawn(async move |cx: &mut AsyncApp| {
                    cx.background_executor().timer(Duration::from_millis(350)).await;
                    let _ = me.update(cx, |t, cx| if t.up.hide_gen == g && !t.up.busy { t.up.on = false; cx.notify(); });
                }).detach();
            }
        });
    }

    /// The upload's row over the box (the web's .term-upload): its name,
    /// the bar, how far.
    fn upload_row(&self) -> Option<Div> {
        let u = &self.up;
        if !u.on { return None; }
        let frac = u.frac.clamp(0.0, 1.0);
        Some(div().flex().items_center().gap(T::S_2).mb(T::S_2).text_size(T::TX_META)
            .child(div().flex_1().min_w_0().overflow_hidden().text_ellipsis().whitespace_nowrap().text_color(T::t3()).child(u.name.clone()))
            .child(div().flex_grow(2.).min_w_0().child(w::meter(frac, T::t2(), px(4.))))
            .child(div().flex_none().min_w(px(30.)).text_right().font_family(T::MONO_DS).line_height(relative(1.)).text_color(T::t3()).child(u.label.clone())))
    }
}

impl Render for TermInput {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("term-input");
        let id = self.id.clone();
        let me = cx.entity();
        let measure = canvas(move |b, _, cx| {
            let h = b.size.height;
            // (After the frame: a notify while drawing would not draw again.)
            if (me.read(cx).height - h).abs() > px(0.5) { let me = me.clone(); cx.defer(move |cx| me.update(cx, |c, cx| { c.height = h; cx.notify(); })); }
        }, |_, _, _, _| {}).absolute().top_0().left_0().size_full();
        // The field grows to 40% of the panel (the screen and the foot).
        let rows = max_rows(self.state.read(cx).screen_h.get() + f32::from(self.height));
        if rows != self.rows {
            self.rows = rows;
            let input = self.input.clone();
            cx.defer(move |cx| input.update(cx, |s, cx| s.set_auto_grow(1, rows, cx)));
        }
        let f = self.input.focus_handle(cx);
        let focused = f.contains_focused(window, cx);
        // The field: no look of its own (the box is the look), mono 12/1.5.
        // (XSmall: the kit pads a multi-line field by its size, 4 px at the
        // sides and none above and below at this one; the box's S_2 and these
        // 4 put the text the web's s-3 in.)
        let field = gpui_component::input::Textarea::new(&self.input).appearance(false).bordered(false)
            .with_size(gpui_component::Size::XSmall).p_0().font_family(T::MONO_DS).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t1())
            .on_paste(Self::paste_handler(cx));
        let field = if focused { field.into_any_element() } else { w::text_box(&f, field, window, cx) };
        let hint = div().flex().flex_none().items_center().gap(T::S_05).text_size(T::TX_META).text_color(T::t3()).whitespace_nowrap()
            .children(send_hint(self.ctrl).iter().map(|k| w::kbd(*k)))
            .child(div().ml(T::S_05).child("sends"));
        let attach = w::icon_button(SharedString::from(format!("term-attach-{id}")), IconName::Paperclip, "Attach a file (uploads to crundi_attachments)")
            .when(self.up.busy, |b| gpui_component::Disableable::disabled(b, true))
            .on_click(cx.listener(|this, _, _, cx| this.attach(cx)));
        let send = w::split("term-send", IconName::Send, "Send to terminal").only(true).main_w(T::H_CTL)
            .on_main(cx.listener(|this, _, window, cx| this.send_box(window, cx)));
        // A press anywhere in the box puts the caret in the field.
        let fh = f.clone();
        let boxed = div().relative().flex().flex_col().pt(T::S_2).pr(T::S_1).pb(T::S_1).pl(T::S_2)
            .rounded(T::R_CARD).border_1().border_color(T::line_2()).bg(T::bg2())
            .on_mouse_down(MouseButton::Left, move |_, window, cx| if !fh.contains_focused(window, cx) { window.focus(&fh, cx); })
            .child(div().w_full().min_h(T::S_5).mb(T::S_1).child(field))
            .child(div().flex().items_center().gap(T::S_15)
                .child(w::layer(attach))
                .child(div().flex_1().min_w_0())
                .child(hint)
                .child(w::layer(send)))
            .when(focused, |d| d.child(w::looks::ring_box(T::R_CARD)));
        let me = cx.entity().downgrade();
        // A dragged reference: into this terminal's box (insertIntoTermInput).
        w::ref_target(div().id(SharedString::from(format!("term-drop-{id}"))), move |text, window, cx| {
            let _ = me.update(cx, |t, cx| t.insert(text, window, cx));
        })
            .relative().w_full().flex().flex_col().flex_none().p(T::S_2).border_t_1().border_color(T::line()).bg(T::bg1())
            .when_some(self.upload_row(), |d, r| d.child(r))
            .child(boxed)
            .child(measure)
    }
}

// ─── The panes ───

/// One terminal's entities.
#[derive(Clone)]
pub struct TermParts {
    pub state: Entity<TermState>,
    pub screen: Entity<TermScreen>,
    pub cursor: Entity<TermCursor>,
    pub input: Entity<TermInput>,
}

impl TermParts {
    /// The pane's body (the workbench's PaneParts::body): screen and cursor
    /// over the input bar, each cached (the bar at its measured height).
    pub fn body(&self, cx: &App) -> AnyElement {
        let h = self.input.read(cx).height;
        let id = self.state.read(cx).id.clone();
        // A dragged reference dropped on the screen goes to the program (the
        // web's insertRefToTarget 'term': the reference and a space; several
        // lines as one bracketed paste), and the terminal takes the keys.
        let screen = w::ref_target_drag(div().id(SharedString::from(format!("term-screen-drop-{id}"))), {
            let (id, focus) = (id.clone(), self.screen.read(cx).focus.clone());
            move |d, window, cx| {
                let r = d.text.to_string();
                let data = if r.contains('\n') { format!("\x1b[200~{r}\x1b[201~") } else { format!("{r} ") };
                send(cx, &id, &data);
                focus.focus(window, cx);
                crate::toast(cx, "Sent to terminal".into(), w::Toast::Info);
            }
        });
        // Files from the system dropped anywhere on the terminal: into its box.
        let input = self.input.clone();
        div().id(SharedString::from(format!("term-files-{id}"))).flex().flex_col().size_full().min_h_0().bg(T::bg0())
            .drag_over::<ExternalPaths>(|s, _, _, _| s.border_2().border_color(T::accent()))
            .on_drop(move |p: &ExternalPaths, window, cx| { let v = p.paths().to_vec(); input.update(cx, |t, cx| t.drop_files(v, false, window, cx)); cx.stop_propagation(); })
            .child(screen.relative().w_full().flex_1().min_h_0().overflow_hidden()
                .child(self.screen.clone().cached(StyleRefinement::default().size_full()))
                .child(self.cursor.clone().cached(StyleRefinement::default().absolute().top_0().left_0().size_full())))
            .child(div().w_full().h(h).flex_none().child(self.input.clone().cached(StyleRefinement::default().w_full().h(h))))
            .into_any_element()
    }
}

/// Every terminal in a pane, by id (a handle registry: read in handlers),
/// and the ones closed here (the server may list them a while longer: no
/// pane comes back for them).
#[derive(Default)]
pub struct Terms(pub HashMap<String, TermParts>, pub std::collections::HashSet<String>);
impl Global for Terms {}

pub fn find(cx: &App, id: &str) -> Option<TermParts> { cx.try_global::<Terms>()?.0.get(id).cloned() }

/// The terminal's parts, made (and subscribed) the first time.
pub fn ensure(id: &str, window: &mut Window, cx: &mut App) -> TermParts {
    if let Some(p) = find(cx, id) { return p; }
    let project = {
        let p = crundi_shell::stores(cx).projects.read(cx);
        // Its folder: a worktree's alias, else its project (the Director's shapes, 30 Dec).
        p.terminals.iter().find(|t| t.get("id").and_then(|i| i.as_str()) == Some(id)).map(|t| crundi_core::worktrees::folder(t).to_string()).filter(|x| !x.is_empty()).unwrap_or_else(|| p.open.clone())
    };
    // Its size: its own, else the default, pinned to it now (the web's cellFont on first mount).
    let (font, own) = fonts::of(id);
    if !own { let id = id.to_string(); crundi_shell::run(cx, move || fonts::keep(&id, font, false), |_, _| {}); }
    let state = cx.new(|_| { let mut s = TermState::new(id, &project); s.font = font; s });
    let screen = cx.new(|cx| TermScreen::new(state.clone(), cx));
    let focus = screen.read(cx).focus.clone();
    let cursor = cx.new(|cx| TermCursor::new(state.clone(), focus, window, cx));
    let input = cx.new(|cx| TermInput::new(state.clone(), window, cx));
    let p = TermParts { state, screen, cursor, input };
    cx.default_global::<Terms>().0.insert(id.to_string(), p.clone());
    crundi_shell::ws_send(cx, &json!({ "type": "subscribe", "id": id }));
    p
}

fn drop_term(cx: &mut App, id: &str) {
    if cx.default_global::<Terms>().0.remove(id).is_some() { crundi_shell::ws_send(cx, &json!({ "type": "unsubscribe", "id": id })); }
}

pub fn clear(cx: &mut App) {
    let ids: Vec<String> = cx.default_global::<Terms>().0.keys().cloned().collect();
    for id in ids { drop_term(cx, &id); }
}

/// A kept project let go (P2d): its terminals are let go too.
pub fn release(project: &str, cx: &mut App) {
    let ids: Vec<String> = cx.try_global::<Terms>().map(|t| t.0.iter()).into_iter().flatten().filter(|(_, p)| p.state.read(cx).project == project).map(|(id, _)| id.clone()).collect();
    for id in ids { drop_term(cx, &id); }
}

/// The open project's Claude terminals (the event stream's terminals of
/// kind "terminal").
fn listed(stores: &crundi_shell::Stores, cx: &App) -> Vec<Value> {
    let p = stores.projects.read(cx);
    // A worktree's terminals only in that worktree's workbench (next-4.md E).
    p.terminals.iter().filter(|t| t.get("kind").and_then(|k| k.as_str()) == Some("terminal") && crundi_core::worktrees::listed_in(t, &p.open, p.open_parent(), false)).cloned().collect()
}

/// A pane each, as the chats; panes of ones gone close, and their
/// terminals are let go.
pub fn sync(stores: &crundi_shell::Stores, cx: &mut App) {
    if stores.projects.read(cx).open.is_empty() { return; }
    let Some(wb) = crundi_workbench::workbench(cx) else { return };
    let closed = cx.default_global::<Terms>().1.clone();
    let ids: Vec<String> = listed(stores, cx).iter().filter_map(|t| t.get("id").and_then(|i| i.as_str()).map(String::from)).filter(|i| !closed.contains(i)).collect();
    let keys = wb.update(cx, |w, cx| {
        let keep = ids.clone();
        w.retain(move |k| !k.starts_with("term:") || keep.iter().any(|i| *k == key_of(i)), cx);
        for id in &ids { w.place(&key_of(id), cx); }
        w.keys()
    });
    // A kept project's terminals stay alive and quiet while hidden (P2d: its
    // panes stay as they stand); the rest of the hidden ones go.
    let open = stores.projects.read(cx).open.clone();
    let kept = crundi_shell::keep::kept(cx);
    let all: Vec<(String, String)> = cx.try_global::<Terms>().map(|t| t.0.iter()).into_iter().flatten().map(|(id, p)| (id.clone(), p.state.read(cx).project.clone())).collect();
    let gone: Vec<String> = all.into_iter().filter(|(id, project)| {
        if *project == open || project.is_empty() { return !keys.contains(&key_of(id)); }
        !(kept.contains(project) && wb.read(cx).keys_in(project).contains(&key_of(id)))
    }).map(|(id, _)| id).collect();
    for id in gone { drop_term(cx, &id); }
}

/// A frame's `output` messages joined per terminal, in order.
pub fn join_output(batch: &[crundi_core::live::Event]) -> Vec<(String, String)> {
    let mut by: Vec<(String, String)> = vec![];
    for e in batch {
        let crundi_core::live::Event::Ws(t, v) = e else { continue };
        if t != "output" { continue; }
        let id = v.get("id").and_then(|x| x.as_str()).unwrap_or("");
        let data = v.get("data").and_then(|x| x.as_str()).unwrap_or("");
        match by.iter_mut().find(|(i, _)| i == id) { Some((_, d)) => d.push_str(data), None => by.push((id.to_string(), data.to_string())) }
    }
    by
}

/// The live hub's frame: each terminal's output joined and fed once (one
/// notify per terminal per frame, however fast it prints).
pub fn route(batch: &[crundi_core::live::Event], cx: &mut App) {
    for (id, data) in join_output(batch) {
        if let Some(p) = find(cx, &id) { p.state.update(cx, |t, cx| t.output(&data, cx)); }
    }
}

pub fn resubscribe(cx: &mut App) {
    let all: Vec<TermParts> = cx.try_global::<Terms>().map(|t| t.0.values().cloned().collect()).unwrap_or_default();
    for p in all { p.state.update(cx, |t, cx| t.resubscribe(cx)); }
}

/// The head: its title from the event stream's list (a rename reaches every
/// client there), its state.
pub fn head_info(stores: &crundi_shell::Stores, id: &str, cx: &App) -> crundi_workbench::HeadInfo {
    let p = stores.projects.read(cx);
    let item = p.terminals.iter().find(|t| t.get("id").and_then(|i| i.as_str()) == Some(id));
    let s = |k: &str| item.and_then(|c| c.get(k)).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let mut title = s("title");
    if title.is_empty() { title = "Terminal".into(); }
    let st = if s("status") == "exited" { "exited".to_string() } else { s("state") };
    crundi_workbench::HeadInfo { title, long: String::new(), state: if st.is_empty() { "idle".into() } else { st } }
}

/// Start a terminal in a launcher's pane (Empty shell or Terminal, on the
/// launcher's Runs on): Terminal asks the resume picker first, as the web's
/// openSessionChooser.
pub fn launch(l: &crundi_workbench::launcher::Launch, cx: &mut App) {
    use crundi_workbench::launcher::LaunchKind;
    // (The launcher's pane's project, not the one open now.)
    let project = l.id.project.clone();
    if project.is_empty() { return crate::toast(cx, "Select a project first".into(), w::Toast::Error); }
    let (key, place) = (l.id.key.clone(), l.place.clone().unwrap_or_default());
    if l.kind == LaunchKind::Shell { return create(&project, &key, true, "", "", &place, cx); }
    if let Some(choose) = crundi_workbench::launcher::chooser(cx) {
        let (k, p, pr) = (key.clone(), place.clone(), project.clone());
        let go: Rc<dyn Fn(&'static str, String, &mut App)> = Rc::new(move |m, id, cx| create(&pr, &k, false, m, &id, &p, cx));
        return choose(&project, false, true, cx, go);
    }
    create(&project, &key, false, "new", "", &place, cx);
}

/// POST /api/terminals/create's body (the web's launchTerminal): the
/// project, shell or Claude, the PC it runs on, the conversation (not for a
/// shell). No `skipPermissions` and no `permissionMode` (9.6).
pub fn create_body(project: &str, shell: bool, mode: &str, resume_id: &str, place: &str) -> Value {
    let mut body = json!({ "project": project, "shell": shell });
    if !place.is_empty() { body["where"] = json!(place); }
    if !shell && !mode.is_empty() { body["sessionMode"] = json!(mode); body["resumeId"] = json!(resume_id); }
    body
}

/// POST /api/terminals/create; the terminal takes the launcher's place;
/// refused or failed, a toast.
fn create(project: &str, key: &str, shell: bool, mode: &str, resume_id: &str, place: &str, cx: &mut App) {
    let body = create_body(project, shell, mode, resume_id, place);
    let (key, project) = (key.to_string(), project.to_string());
    // The pressed button is busy until the server answers. (Deferred: a
    // click on it runs this inside the launcher's own update.)
    let (k, busy) = (key.clone(), if shell { 3 } else { 4 });
    cx.defer(move |cx| crundi_workbench::launcher::set_busy(cx, &k, busy));
    crundi_shell::call(cx, move |api| api.post("/api/terminals/create", &body), move |r, cx| {
        crundi_workbench::launcher::set_busy(cx, &key, 0);
        let v = match r {
            Ok(v) if v.get("ok").and_then(|o| o.as_bool()) == Some(false) => {
                let e = v.get("error").and_then(|e| e.as_str()).unwrap_or("").to_string();
                return crate::toast(cx, if e.is_empty() { "Failed to launch".into() } else { e }, w::Toast::Error);
            }
            Ok(v) => v,
            Err(e) => return crate::toast(cx, format!("Failed to launch terminal: {e}"), w::Toast::Error),
        };
        let Some(id) = v.get("id").and_then(|i| i.as_str()).map(String::from) else { return };
        // (In the launcher's own project: the open one's workbench, or a kept project's layout.)
        if let Some(wb) = crundi_workbench::workbench(cx) { let p = project.clone(); wb.update(cx, |w, cx| w.replace_in(&p, &key, &key_of(&id), cx)); }
    });
}

/// × on a terminal's pane: the server closes it, then its pane goes.
pub fn close(key: &str, cx: &mut App, done: Box<dyn FnOnce(bool, &mut App)>) {
    let id = id_of(key);
    let path = format!("/api/terminals/{id}/close");
    crundi_shell::call(cx, move |api| api.post(&path, &json!({})), move |r, cx| match r {
        Ok(_) => { drop_term(cx, &id); cx.default_global::<Terms>().1.insert(id); done(true, cx) }
        Err(e) => { crate::toast(cx, format!("Failed to close terminal: {e}"), w::Toast::Error); done(false, cx) }
    });
}

/// The driver's terminal actions ("term-…"): the pane's key first.
pub fn act(name: &str, a: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let s = |i: usize| a.get(i).cloned().unwrap_or_default();
    let n = |i: usize| s(i).parse::<i64>().unwrap_or(0);
    let Some(p) = find(cx, &id_of(&s(0))) else { return Some(json!({ "ok": false, "error": "no such terminal" })) };
    let (st, input) = (p.state.clone(), p.input.clone());
    match name {
        // Send as pressed (the box's text; empty: Enter), or the given text.
        "term-send" => { if a.len() > 1 { let t = s(1); input.update(cx, |x, cx| x.send(&t, window, cx)); } else { input.update(cx, |x, cx| x.send_box(window, cx)); } }
        "term-input" => { let t = s(1); input.update(cx, |x, cx| x.set_text(&t, window, cx)); }
        "term-tool" => { let t = s(1); st.update(cx, |x, cx| x.tool(&t, cx)); }
        "term-attach" => input.update(cx, |x, cx| x.attach(cx)),
        "term-bottom" => st.update(cx, |x, cx| x.bottom(cx)),
        "term-paste" => st.update(cx, |x, cx| x.paste(cx)),
        // A picture pasted on the screen (Ctrl+V) or in the box, from a file.
        "term-paste-image" | "term-input-paste-image" => {
            let b = match std::fs::read(s(1)) { Ok(b) => b, Err(e) => return Some(json!({ "ok": false, "error": e.to_string() })) };
            if name == "term-paste-image" { st.update(cx, |x, cx| x.paste_image(b, cx)); } else { input.update(cx, |x, cx| x.upload("image.png".into(), b, cx)); }
        }
        // Files copied in the system's file manager, pasted in the box (Ctrl+V): the clipboard as Windows gives it.
        "term-input-paste-files" => {
            let paths: Vec<std::path::PathBuf> = a.iter().skip(1).filter(|x| !x.is_empty()).map(Into::into).collect();
            let item = ClipboardItem { entries: vec![ClipboardEntry::ExternalPaths(ExternalPaths(paths.into()))] };
            if !TermInput::paste_item(&input, &item, window, cx) { return Some(json!({ "ok": false, "error": "not taken" })); }
        }
        // Files from the system dropped on the terminal ("upload" first: as from another machine).
        "term-drop-files" => {
            let v: Vec<String> = a.iter().skip(1).filter(|x| !x.is_empty()).cloned().collect();
            let force = v.first().is_some_and(|x| x == "upload");
            let paths: Vec<std::path::PathBuf> = v.into_iter().filter(|x| x != "upload").map(Into::into).collect();
            input.update(cx, |x, cx| x.drop_files(paths, force, window, cx));
        }
        // The pane's × (twice): the server closes the terminal, the pane goes.
        "term-close" => {
            let key = s(0);
            let k2 = key.clone();
            close(&k2, cx, Box::new(move |ok, cx| if ok { if let Some(w) = crundi_workbench::workbench(cx) { w.update(cx, |w, cx| w.retain(|k| k != key, cx)); } }));
        }
        // The pane's title renamed (/api/terminals/:id/rename): every client
        // sees it through the event stream's list, the head with it.
        "term-rename" => {
            let (id, title) = (id_of(&s(0)), s(1));
            crundi_shell::call(cx, move |api| api.post(&format!("/api/terminals/{id}/rename"), &json!({ "title": title })), |r, cx| if let Err(e) = r { crate::toast(cx, e, w::Toast::Error) });
        }
        "term-focus" => { let f = p.screen.read(cx).focus.clone(); f.focus(window, cx); }
        // The input bar's box takes the keys (a click in it).
        "term-input-focus" => { let b = input.read(cx).input.clone(); b.update(cx, |x, cx| x.focus(window, cx)); }
        // The keys taken away from the terminal and its box (a click elsewhere).
        "term-blur" => window.blur(cx),
        "term-select" => st.update(cx, |x, cx| x.select(n(1).max(0) as usize, n(2).max(0) as usize, n(3).max(0) as usize, n(4).max(0) as usize, cx)),
        "term-scroll" => { let l = n(1) as i32; st.update(cx, |x, cx| x.scroll(l, cx)); }
        "term-zoom" => { let d = n(1) as i32; st.update(cx, |x, cx| x.set_zoom(d, cx)); }
        "term-key" => {
            let (t, m) = (s(1), s(2));
            let took = st.update(cx, |x, cx| x.key(&t, m == "ctrl", m == "alt", m == "shift", cx));
            return Some(json!({ "ok": took }));
        }
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

pub fn props(cx: &App) -> Value {
    Value::Array(cx.try_global::<Terms>().map(|t| t.0.values().map(|p| {
        let mut v = p.state.read(cx).props();
        let i = p.input.read(cx);
        v["text"] = json!(i.text(cx));
        // The foot: its hint by Settings' New line key, the field's lines at most.
        v["hint"] = json!(send_hint(i.newline_ctrl()).join(" "));
        v["inputRows"] = json!(i.rows);
        v["project"] = json!(p.state.read(cx).project);
        v["blinking"] = json!(p.cursor.read(cx).blinking());
        v["upload"] = json!(i.uploading());
        v["inputH"] = json!(f32::from(i.height));
        // The rows the screen derived and shaped so far (a batch: the lines it wrote).
        v["derived"] = json!(p.screen.read(cx).cache.derived);
        let sc = p.screen.read(cx);
        v["sel"] = sc.sel_props(cx);
        // Where the screen's first cell is drawn, and a cell's size (the
        // driver's mouse drags over it).
        let o = sc.origin.get() + point(T::S_1, T::S_1);
        v["grid"] = json!({ "x": f32::from(o.x), "y": f32::from(o.y), "cw": sc.cell.0, "ch": sc.cell.1 });
        v["screenUs"] = json!(SCREEN_US.load(std::sync::atomic::Ordering::Relaxed));
        v["screenPaints"] = json!(SCREEN_PAINTS.load(std::sync::atomic::Ordering::Relaxed));
        v
    }).collect()).unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::{join_output, key_text, palette, pasted_paths, resolve, rgb3, selection_text, split_runs, tool_bytes, with_path, TermState};
    use crate::vt;
    use crundi_core::live::Event;
    use gpui::{AppContext as _, Hsla};
    use serde_json::json;
    use std::{cell::Cell, rc::Rc};

    #[test]
    fn copied_files_paste_as_their_paths_a_space_between() {
        use gpui::{ClipboardEntry, ClipboardItem, ExternalPaths};
        let files = |v: &[&str]| ClipboardEntry::ExternalPaths(ExternalPaths(v.iter().map(Into::into).collect()));
        let two = ClipboardItem { entries: vec![files(&["/tmp/a/shot.png", "/tmp/a/notes one.txt"])] };
        assert_eq!(pasted_paths(&two).as_deref(), Some("/tmp/a/shot.png /tmp/a/notes one.txt"));
        // gpui's own text() runs them together: the reason the box does not use it.
        assert_eq!(two.text().as_deref(), Some("/tmp/a/shot.png/tmp/a/notes one.txt"));
        // Words of its own: pasted as they are.
        let words = ClipboardItem { entries: vec![ClipboardEntry::String(gpui::ClipboardString::new("ls -la".into())), files(&["/tmp/x"])] };
        assert_eq!(pasted_paths(&words), None);
        assert_eq!(pasted_paths(&ClipboardItem::new_string(String::new())), None);
    }

    #[test]
    fn a_frames_output_is_joined() {
        let mut batch: Vec<Event> = (0..200).map(|i| Event::Ws("output".into(), json!({ "id": "a", "data": format!("{i}\r\n") }))).collect();
        batch.insert(5, Event::Ws("output".into(), json!({ "id": "b", "data": "x" })));
        batch.push(Event::Ws("other".into(), json!({ "id": "a", "data": "no" })));
        let j = join_output(&batch);
        assert_eq!(j.len(), 2);
        assert_eq!(j[0].0, "a");
        assert!(j[0].1.starts_with("0\r\n1\r\n") && j[0].1.ends_with("199\r\n") && !j[0].1.contains("no"));
        assert_eq!(j[1], ("b".into(), "x".into()));
    }

    /// A frame's output (200 lines) is one feed and one notify of the
    /// terminal's state: its views redraw once.
    #[gpui::test]
    fn a_frames_output_is_one_update(cx: &mut gpui::TestAppContext) {
        let st = cx.new(|_| TermState::new("t", "demo"));
        let n = Rc::new(Cell::new(0));
        let n2 = n.clone();
        let _sub = cx.update(|cx| cx.observe(&st, move |_, _| n2.set(n2.get() + 1)));
        let data: String = (1..=200).map(|i| format!("{i}\r\n")).collect();
        st.update(cx, |t, cx| t.output(&data, cx));
        cx.run_until_parked();
        assert_eq!(n.get(), 1);
        st.read_with(cx, |t, _| { assert_eq!(t.batches, 1); assert!(t.term.scrollback.len() > 150); });
    }

    #[test]
    fn text_size_as_the_webs() {
        // 14 at first; a pixel a step from 8 to 28; Reset is 14 whatever it was.
        assert_eq!(super::FONT_BASE, 14);
        assert_eq!(super::next_font(14, 1), 15);
        assert_eq!(super::next_font(14, -1), 13);
        assert_eq!(super::next_font(28, 1), 28);
        assert_eq!(super::next_font(8, -1), 8);
        assert_eq!(super::next_font(20, 0), 14);
        assert_eq!(super::next_font(14, 5), 15, "a step, however far the driver says");
        // (No file in tests: the default.)
        assert_eq!(super::fonts::of("t1"), (14, false));
    }

    #[test]
    fn the_foot_as_the_webs() {
        // Create: no skipPermissions, no permissionMode; where for a PC; no conversation for a shell.
        let b = super::create_body("demo", false, "resume", "abc", "worker:w1");
        assert_eq!(b, json!({ "project": "demo", "shell": false, "where": "worker:w1", "sessionMode": "resume", "resumeId": "abc" }));
        assert_eq!(super::create_body("demo", true, "new", "", ""), json!({ "project": "demo", "shell": true }));
        for b in [b, super::create_body("demo", false, "new", "", "")] { assert!(b.get("skipPermissions").is_none() && b.get("permissionMode").is_none()); }
        // The hint by Settings' New line key.
        assert_eq!(super::send_hint(false), &["Ctrl", "Enter"]);
        assert_eq!(super::send_hint(true), &["Enter"]);
        // The field grows to 40% of the panel, a line at least.
        assert_eq!(super::max_rows(450.), 10);
        assert_eq!(super::max_rows(20.), 1);
    }

    #[gpui::test]
    fn send_is_the_text_then_enter_and_empty_is_enter(cx: &mut gpui::TestAppContext) {
        // (No socket in a test: what would go is the same call; here the
        // text's Enter comes 60 ms later and an empty Send is Enter at once.)
        let st = cx.new(|_| TermState::new("t", "demo"));
        st.update(cx, |t, cx| { t.back = 3; t.send_text("", cx); assert_eq!(t.back, 0); });
        st.update(cx, |t, cx| { t.back = 2; t.send_text("ls", cx); assert_eq!(t.back, 0); });
        cx.executor().advance_clock(std::time::Duration::from_millis(60));
        cx.run_until_parked();
    }

    #[test]
    fn colours() {
        let named: Vec<Hsla> = (0..16).map(|i| rgb3(i, i, i)).collect();
        assert_eq!(palette(3, &named), rgb3(3, 3, 3));
        assert_eq!(palette(16, &named), rgb3(0, 0, 0));
        assert_eq!(palette(231, &named), rgb3(255, 255, 255));
        assert_eq!(palette(232, &named), rgb3(8, 8, 8));
        assert_eq!(resolve(vt::Color::Idx(1), Hsla::default(), true, &named), rgb3(9, 9, 9));
    }

    #[test]
    fn splits_wide() {
        let mut t = vt::Term::new(10, 1);
        t.feed("ab●cd");
        let r = split_runs(&t.view(0)[0]);
        assert_eq!(r.iter().map(|r| (r.col, r.text.as_str())).collect::<Vec<_>>(), vec![(0, "ab"), (2, "●"), (3, "cd")]);
    }

    #[test]
    fn selections() {
        let mut t = vt::Term::new(10, 3);
        t.feed("hello\r\nworld  x\r\nend");
        let v = t.view(0);
        assert_eq!(selection_text(&v, 1, 0, 2, 0), "el");
        assert_eq!(selection_text(&v, 3, 0, 4, 1), "lo\nworld");
        assert_eq!(selection_text(&v, 0, 1, 9, 2), "world  x\nend");
    }

    #[test]
    fn input_bits() {
        assert_eq!(with_path("", "/a/b.png"), "/a/b.png ");
        assert_eq!(with_path("see", "/a"), "see /a ");
        assert_eq!(with_path("see ", "/a"), "see /a ");
        assert_eq!(tool_bytes("ctrl+c"), Some("\x03"));
        assert_eq!(tool_bytes("nope"), None);
    }

    #[test]
    fn gpui_keys() {
        assert_eq!(key_text("up", None, false).as_deref(), Some("\u{f700}"));
        assert_eq!(key_text("enter", None, false).as_deref(), Some("\n"));
        assert_eq!(key_text("a", Some("A"), false).as_deref(), Some("A"));
        assert_eq!(key_text("c", None, true).as_deref(), Some("c"));
        assert_eq!(key_text("f1", None, false).as_deref(), Some("\u{f704}"));
        assert_eq!(key_text("shift", None, false), None);
        assert_eq!(vt::key_bytes(&key_text("c", None, true).unwrap(), true, false, false, false).as_deref(), Some("\x03"));
    }
}
