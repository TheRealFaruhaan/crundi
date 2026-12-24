//! A shell in the client (Docker's container shell, a worker PC's terminal):
//! the web's xterm.js over /ws, on the workspace's terminal emulator
//! (`crundi_workspace::vt`) and its key and colour rules
//! (`crundi_workspace::terms`), as the Claude terminal panes are.
//!
//! What differs between the two is what is handed to `ShellTerm::new`: the
//! names of its messages (`ShellMsgs`) and its target (a container's id, a
//! PC's id). The size in cells is measured by the screen and sent with them.
//!
//! ```ignore
//! let term = cx.new(|cx| ShellTerm::new(ShellMsgs::WORKER, pc_id, cx));
//! let views = shell_term::views(&term, window, cx); // kept by the screen
//! cx.subscribe(&term, |this, _, end: &ShellEnd, cx| …);
//! term.update(cx, |t, cx| t.open(cx));              // the size is sent with it
//! term.update(cx, |t, cx| t.take(ty, msg, cx));     // its messages on /ws
//! term.update(cx, |t, cx| t.dropped(cx));           // after a reconnect
//! term.update(cx, |t, cx| t.close(cx));             // the screen is left
//! views.element()
//! ```
//!
//! On ARCHITECTURE.md: the emulator lives in `ShellTerm` (an entity); the
//! screen (`ShellScreen`) and its caret (`ShellCaret`) are cached leaves of
//! their own, so output redraws the two of them and nothing round them. A line
//! is shaped once, when it changes or comes into view (kept by line id). The
//! caret stands still: a still shell draws nothing.

use crundi_theme::T;
use crundi_workspace::{terms, vt};
use gpui::*;
use serde_json::{json, Value};
use std::{cell::Cell as StdCell, collections::HashMap, rc::Rc, sync::atomic::{AtomicU64, Ordering}};

/// xterm.js's scrollback in the web's shells (`scrollback: 5000`).
pub const SCROLLBACK: usize = 5000;
/// A row's height, of the text's size (xterm.js floors it to a whole pixel).
const LINE: f32 = 1.2;
/// How many lines a wheel's notch scrolls.
const WHEEL: i32 = 3;
/// Dim text (SGR 2), and the ground of what is chosen: at this share.
const DIM: f32 = 0.5;
const CHOSEN: f32 = 0.3;

/// The names of a shell's messages on /ws, and what its target is called in
/// the one that opens it.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct ShellMsgs {
    /// Sent.
    pub open: &'static str,
    pub input: &'static str,
    pub resize: &'static str,
    pub close: &'static str,
    /// The target's key in `open`.
    pub target: &'static str,
    /// Heard.
    pub data: &'static str,
    pub exit: &'static str,
    pub error: &'static str,
}

impl ShellMsgs {
    /// A container's shell (`{ type: "docker-shell-open", ref, id, cols, rows }`).
    pub const DOCKER: ShellMsgs = ShellMsgs {
        open: "docker-shell-open", input: "docker-shell-input", resize: "docker-shell-resize", close: "docker-shell-close", target: "id",
        data: "docker-shell-data", exit: "docker-shell-exit", error: "docker-shell-error",
    };
    /// A worker PC's terminal (`{ type: "worker-term-open", ref, worker, cols, rows }`).
    #[allow(dead_code)] // (job AF's)
    pub const WORKER: ShellMsgs = ShellMsgs {
        open: "worker-term-open", input: "worker-term-input", resize: "worker-term-resize", close: "worker-term-close", target: "worker",
        data: "worker-term-data", exit: "worker-term-exit", error: "worker-term-error",
    };
}

/// How a shell ended; the screen's owner has the words for it.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum ShellEnd {
    /// Its program ended, with its code where the server gave one, and the
    /// server's own words ("The PC disconnected."), or "".
    Exit(Option<i64>, String),
    /// It could not open, or was refused: the server's words, or "".
    Error(String),
    /// The connection dropped, and the server ends its shells with it.
    Dropped,
}

type Send = Rc<dyn Fn(&Value, &App)>;

/// One shell's emulator: the ref it talks on, how far the view is scrolled
/// back, the size last sent.
pub struct ShellTerm {
    msgs: ShellMsgs,
    target: String,
    term: vt::Term,
    r#ref: Option<String>,
    /// How the last one ended; none while one is open or none was.
    end: Option<ShellEnd>,
    back: usize,
    sent: (usize, usize),
    /// Bumped when a shell opens: the screen takes the keys (term.focus()).
    focus_gen: u64,
    /// The screen has measured its size in cells (the fit addon's first fit).
    measured: bool,
    /// A shell asked for before the screen measured: opened at the fitted
    /// size (as the web fits xterm before it opens one), never at a guess
    /// then resized (a resize redraws the prompt as the first keys come).
    pending: bool,
    /// A cell's size as measured by the screen (the caret reads it).
    cell: Rc<StdCell<(f32, f32)>>,
    send: Send,
}

impl EventEmitter<ShellEnd> for ShellTerm {}

impl ShellTerm {
    pub fn new(msgs: ShellMsgs, target: impl Into<String>, _: &mut Context<Self>) -> Self {
        Self::with(msgs, target.into(), Rc::new(|m, cx| crundi_shell::ws_send(cx, m)))
    }

    fn with(msgs: ShellMsgs, target: String, send: Send) -> Self {
        let mut term = vt::Term::new(80, 24);
        term.max_scrollback = SCROLLBACK;
        ShellTerm { msgs, target, term, r#ref: None, end: None, back: 0, sent: (80, 24), focus_gen: 0, measured: false, pending: false, cell: Rc::new(StdCell::new((8., 15.))), send }
    }

    pub fn target(&self) -> &str { &self.target }
    /// A shell is open (or opens as soon as the screen has its size).
    pub fn is_open(&self) -> bool { self.r#ref.is_some() }
    #[allow(dead_code)] // (job AF's)
    pub fn end(&self) -> Option<&ShellEnd> { self.end.as_ref() }
    /// Everything the shell printed, as text (the driver's).
    pub fn text(&self) -> String { term_text(&self.term) }

    /// A shell for another target: the one open is closed, the screen empty.
    pub fn retarget(&mut self, target: impl Into<String>, cx: &mut Context<Self>) {
        self.close(cx);
        self.target = target.into();
        self.empty(cx);
    }

    /// A new shell on a fresh terminal (the web disposes the old xterm and
    /// makes a new one), opened once the screen knows its size.
    pub fn open(&mut self, cx: &mut Context<Self>) {
        static REFS: AtomicU64 = AtomicU64::new(0);
        self.close(cx);
        self.empty(cx);
        self.sent = (self.term.cols, self.term.rows);
        self.r#ref = Some(format!("s{}", REFS.fetch_add(1, Ordering::Relaxed) + 1));
        self.focus_gen += 1;
        if self.measured { self.send_open(cx); } else { self.pending = true; }
    }

    /// The shell is let go of, and the server told; the screen keeps what it showed.
    pub fn close(&mut self, cx: &mut Context<Self>) {
        let was = std::mem::take(&mut self.pending);
        let Some(r) = self.r#ref.take() else { return };
        if !was { (self.send)(&json!({ "type": self.msgs.close, "ref": r }), cx); }
        cx.notify();
    }

    /// The connection came back: the server ended its shells with the old one.
    pub fn dropped(&mut self, cx: &mut Context<Self>) { if self.is_open() { self.ended(ShellEnd::Dropped, cx); } }

    /// An empty screen, and nothing said of an earlier shell.
    pub fn empty(&mut self, cx: &mut Context<Self>) {
        let (c, r) = (self.term.cols, self.term.rows);
        self.term = vt::Term::new(c, r);
        self.term.max_scrollback = SCROLLBACK;
        self.back = 0;
        self.end = None;
        cx.notify();
    }

    fn ended(&mut self, end: ShellEnd, cx: &mut Context<Self>) {
        self.r#ref = None;
        self.pending = false;
        self.end = Some(end.clone());
        cx.emit(end);
        cx.notify();
    }

    /// A message on /ws. True when it was one of this shell's names; one with
    /// another ref (a shell let go of) changes nothing.
    pub fn take(&mut self, ty: &str, m: &Value, cx: &mut Context<Self>) -> bool {
        let k = self.msgs;
        if ![k.data, k.exit, k.error].contains(&ty) { return false; }
        if self.r#ref.is_none() || m["ref"].as_str() != self.r#ref.as_deref() { return true; }
        let error = m["error"].as_str().unwrap_or_default();
        if ty == k.data { self.output(m["data"].as_str().unwrap_or_default(), cx); }
        else if ty == k.exit { self.ended(ShellEnd::Exit(m["code"].as_i64(), error.into()), cx); }
        else { self.ended(ShellEnd::Error(error.into()), cx); }
        true
    }

    fn send_open(&self, cx: &App) {
        let Some(r) = &self.r#ref else { return };
        let mut m = json!({ "type": self.msgs.open, "ref": r, "cols": self.term.cols, "rows": self.term.rows });
        m[self.msgs.target] = self.target.clone().into();
        (self.send)(&m, cx);
    }

    /// Output: fed, one notify (GPUI draws once a frame).
    fn output(&mut self, data: &str, cx: &mut Context<Self>) {
        let gone = |t: &vt::Term| t.trimmed + t.scrollback.len();
        let before = gone(&self.term);
        self.term.feed(data);
        // Scrolled back, the view stays on the lines it shows.
        if self.back > 0 { self.back = (self.back + gone(&self.term).saturating_sub(before)).min(self.term.scrollback.len()); }
        for r in std::mem::take(&mut self.term.replies) { self.input(&r, cx); }
        cx.notify();
    }

    /// Typed, or pasted: sent as it is.
    pub fn input(&self, data: &str, cx: &App) {
        if data.is_empty() || self.pending { return; }
        if let Some(r) = &self.r#ref { (self.send)(&json!({ "type": self.msgs.input, "ref": r, "data": data }), cx); }
    }

    /// The screen's size in cells (the fit addon): the emulator and the
    /// shell follow.
    fn size(&mut self, cols: usize, rows: usize, cx: &mut Context<Self>) {
        let now = (cols.max(2), rows.max(1));
        self.measured = true;
        if (self.term.cols, self.term.rows) != now { self.term.resize(now.0, now.1); cx.notify(); }
        // The shell waiting for its size opens now, at it.
        if std::mem::take(&mut self.pending) { self.sent = now; self.send_open(cx); return; }
        if self.sent == now { return; }
        self.sent = now;
        if let Some(r) = &self.r#ref { (self.send)(&json!({ "type": self.msgs.resize, "ref": r, "cols": now.0, "rows": now.1 }), cx); }
    }

    fn key(&mut self, text: &str, ctrl: bool, alt: bool, shift: bool, cx: &mut Context<Self>) -> bool {
        // What is chosen is copied as it is let go: Ctrl Shift C is no key of the shell.
        if ctrl && shift && text.eq_ignore_ascii_case("c") { return false; }
        if ctrl && text.eq_ignore_ascii_case("v") {
            if let Some(t) = cx.read_from_clipboard().and_then(|c| c.text()) {
                let t = t.replace("\r\n", "\r").replace('\n', "\r");
                let t = if self.term.bracketed { format!("\x1b[200~{t}\x1b[201~") } else { t };
                self.input(&t, cx);
            }
            return true;
        }
        let Some(b) = vt::key_bytes(text, ctrl, alt, shift, self.term.app_cursor) else { return false };
        self.input(&b, cx);
        if self.back != 0 { self.back = 0; cx.notify(); }
        true
    }

    fn scroll(&mut self, lines: i32, cx: &mut Context<Self>) {
        let n = lines.unsigned_abs() as usize;
        if self.term.is_alt() {
            let k = match (lines > 0, self.term.app_cursor) { (true, true) => "\x1bOA", (true, false) => "\x1b[A", (false, true) => "\x1bOB", (false, false) => "\x1b[B" };
            self.input(&k.repeat(n), cx);
            return;
        }
        let back = if lines > 0 { (self.back + n).min(self.term.scrollback.len()) } else { self.back.saturating_sub(n) };
        if back != self.back { self.back = back; cx.notify(); }
    }
}

fn term_text(t: &vt::Term) -> String {
    let mut lines: Vec<String> = t.scrollback.iter().map(|l| vt::Term::text_of(l)).collect();
    lines.extend(t.screen_text());
    while lines.last().is_some_and(|l| l.is_empty()) { lines.pop(); }
    lines.join("\n")
}

// ─── Colours ───

/// The sixteen named colours, from the system's own (black, red, green,
/// yellow, blue, magenta, cyan, white; then the bright ones).
fn named() -> [Hsla; 16] {
    [T::bg3(), T::bad(), T::ok(), T::warn(), T::accent(), T::series(4), T::series(2), T::t1(),
     T::t3(), T::series(7), T::series(6), T::brand_warm(), T::brand_1(), T::cru_think(), T::cru_listen(), T::white()]
}

fn resolve(c: vt::Color, fallback: Hsla, bold: bool, named: &[Hsla]) -> Hsla {
    match c {
        vt::Color::Default => fallback,
        // Bold text in the eight colours is drawn bright (xterm.js's default).
        vt::Color::Idx(i) if bold && i < 8 => terms::palette(i + 8, named),
        vt::Color::Idx(i) => terms::palette(i, named),
        vt::Color::Rgb(r, g, b) => rgb(((r as u32) << 16) | ((g as u32) << 8) | b as u32).into(),
    }
}

fn mono(bold: bool, italic: bool) -> Font {
    let mut f = font(T::MONO_DS);
    if bold { f.weight = T::W_600; }
    if italic { f.style = FontStyle::Italic; }
    f
}

/// A run as painted: its column and width in cells, its shaped text, its ground.
struct Piece { col: usize, cells: usize, line: ShapedLine, bg: Option<Hsla> }

fn shape_row(row: &[vt::Cell], named: &[Hsla], size: Pixels, cw: f32, window: &Window) -> Rc<Vec<Piece>> {
    Rc::new(terms::split_runs(row).into_iter().map(|r| {
        let st = &r.st;
        let mut fg = resolve(st.fg, T::t1(), st.bold, named);
        let mut bg = (st.bg != vt::Color::Default).then(|| resolve(st.bg, T::bg0(), false, named));
        if st.inverse { (fg, bg) = (bg.unwrap_or(T::bg0()), Some(fg)); }
        if st.dim { fg = fg.opacity(DIM); }
        let underline = st.underline.then(|| UnderlineStyle { thickness: px(1.), color: Some(fg), wavy: false });
        let text: SharedString = r.text.into();
        let run = TextRun { len: text.len(), font: mono(st.bold, st.italic), color: fg, background_color: None, underline, strikethrough: None };
        let force = text.is_ascii().then_some(px(cw));
        Piece { col: r.col, cells: r.cells, line: window.text_system().shape_line(text, size, &[run], force), bg }
    }).collect())
}

/// What is chosen, by cells, from where it began to where it is now; a row is
/// the line's own place (`vt::Term::view_top`), so it stays on the same words
/// when the view scrolls or output moves them, as xterm.js's does.
/// `screen`: the main or the alternate screen it was made on.
#[derive(Clone, Copy, Default, PartialEq, Debug)]
struct Sel { from: (usize, usize), to: (usize, usize), on: bool, screen: u64 }

impl Sel {
    /// Its first and last (row, column), in order.
    fn ends(&self) -> ((usize, usize), (usize, usize)) { if self.to < self.from { (self.to, self.from) } else { (self.from, self.to) } }

    /// The rows on show it covers (of `rows` from the place `top`), each with its first and last cell.
    fn rows(&self, cols: usize, top: usize, rows: usize, screen: u64) -> Vec<(usize, usize, usize)> {
        if !self.on || self.screen != screen { return vec![]; }
        let ((r0, c0), (r1, c1)) = self.ends();
        (r0.max(top)..=r1.min((top + rows).saturating_sub(1))).filter_map(|r| {
            let (from, to) = (if r == r0 { c0 } else { 0 }, if r == r1 { c1 } else { cols.saturating_sub(1) });
            (to >= from).then_some((r - top, from, to))
        }).collect()
    }
}

// ─── The screen (a cached leaf) ───

type Rows = Rc<Vec<Rc<Vec<Piece>>>>;

pub struct ShellScreen {
    state: Entity<ShellTerm>,
    focus: FocusHandle,
    /// The rows shaped, by line id, and those on show with what they were
    /// taken for (the terminal's generation, the scroll, the cell).
    rows: HashMap<u64, Rc<Vec<Piece>>>,
    shown: Rows,
    drawn: Option<(u64, usize, u32)>,
    cell: (f32, f32),
    /// The scale the cell was measured at.
    cell_for: Option<u32>,
    focus_seen: u64,
    origin: Rc<StdCell<Point<Pixels>>>,
    pressing: bool,
    sel: Sel,
    _sub: Subscription,
}

/// The shell's area: the caret under the screen's words, both cached.
pub struct ShellViews { pub screen: Entity<ShellScreen>, caret: Entity<ShellCaret> }

pub fn views(state: &Entity<ShellTerm>, window: &mut Window, cx: &mut App) -> ShellViews {
    let screen = cx.new(|cx| ShellScreen::new(state.clone(), cx));
    let focus = screen.read(cx).focus.clone();
    let caret = cx.new(|cx| ShellCaret::new(state.clone(), focus, window, cx));
    ShellViews { screen, caret }
}

impl ShellViews {
    pub fn element(&self) -> Div {
        div().relative().flex_1().min_w_0().min_h_0().bg(T::bg0())
            .child(AnyView::from(self.caret.clone()).cached(StyleRefinement::default().absolute().top_0().left_0().size_full()))
            .child(AnyView::from(self.screen.clone()).cached(StyleRefinement::default().absolute().top_0().left_0().size_full()))
    }
    /// The shell has the keys.
    #[allow(dead_code)] // (job AF's)
    pub fn focused(&self, window: &Window, cx: &App) -> bool { self.screen.read(cx).focus.is_focused(window) }
}

/// The room round the cells (docker.css `.dk-term`: 4 over, 8 before).
fn pad() -> Point<Pixels> { point(T::S_2, T::S_1) }

impl ShellScreen {
    fn new(state: Entity<ShellTerm>, cx: &mut Context<Self>) -> Self {
        let _sub = cx.observe(&state, |_, _, cx| cx.notify());
        ShellScreen { state, focus: cx.focus_handle(), rows: HashMap::new(), shown: Rc::new(vec![]), drawn: None, cell: (8., 15.), cell_for: None, focus_seen: 0, origin: Default::default(), pressing: false, sel: Sel::default(), _sub }
    }

    /// The (row, column) under a point, the row the line's own place; and the screen on show.
    fn at(&self, p: Point<Pixels>, cx: &App) -> ((usize, usize), u64) {
        let o = self.origin.get() + pad();
        let (cw, ch) = (self.cell.0.max(1.), self.cell.1.max(1.));
        let t = self.state.read(cx);
        let row = ((f32::from(p.y - o.y).max(0.) / ch) as usize).min(t.term.rows.saturating_sub(1));
        ((t.term.view_top(t.back) + row, (f32::from(p.x - o.x).max(0.) / cw) as usize), t.term.switches)
    }

    /// The words of what is chosen, the lines above and below the view too.
    fn chosen(&self, cx: &App) -> String {
        let t = &self.state.read(cx).term;
        if !self.sel.on || self.sel.screen != t.switches { return String::new(); }
        let ((r0, c0), (r1, c1)) = self.sel.ends();
        let lines = t.lines_at(r0, r1);
        terms::selection_text(&lines, c0, 0, c1, r1 - r0)
    }

    fn measure(&mut self, window: &Window) {
        let sf = window.scale_factor();
        if self.cell_for == Some(sf.to_bits()) { return; }
        // On a shaped line of cells: one glyph's advance may be off by the
        // renderer's rounding over a long run.
        const PROBE: &str = "MMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMM";
        let run = TextRun { len: PROBE.len(), font: mono(false, false), color: T::t1(), background_color: None, underline: None, strikethrough: None };
        let line = window.text_system().shape_line(PROBE.into(), T::TX, &[run], None);
        self.cell = (f32::from(line.width) / PROBE.len() as f32, (f32::from(T::TX) * LINE * sf).floor().max(1.) / sf);
        self.cell_for = Some(sf.to_bits());
        self.rows.clear();
    }
}

impl Render for ShellScreen {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("shell-screen");
        self.measure(window);
        // A new shell takes the keys (the web's term.focus()).
        let fg = self.state.read(cx).focus_gen;
        if fg != self.focus_seen {
            self.focus_seen = fg;
            self.sel = Sel::default();
            let f = self.focus.clone();
            window.defer(cx, move |window, cx| f.focus(window, cx));
        }
        let st = self.state.read(cx);
        st.cell.set(self.cell);
        // The rows on show, taken again only when the terminal changed; only
        // lines that changed or came into view are shaped.
        let key = (st.term.generation, st.back, self.cell.1.to_bits());
        if self.drawn != Some(key) {
            let (named, mut next) = (named(), HashMap::new());
            self.shown = Rc::new(st.term.view(st.back).iter().map(|l| {
                let r = next.get(&l.id()).or_else(|| self.rows.get(&l.id())).cloned().unwrap_or_else(|| shape_row(l, &named, T::TX, self.cell.0, window));
                next.insert(l.id(), r.clone());
                r
            }).collect());
            self.rows = next;
            self.drawn = Some(key);
        }
        let (cw, ch) = self.cell;
        let rows = self.shown.clone();
        let sel = self.sel.rows(st.term.cols, st.term.view_top(st.back), rows.len(), st.term.switches);
        let (origin, state) = (self.origin.clone(), self.state.downgrade());
        let grid = canvas(
            move |bounds, _, cx| {
                origin.set(bounds.origin);
                let p = pad();
                let (bw, bh) = (f32::from(bounds.size.width - p.x), f32::from(bounds.size.height - p.y));
                let (c, r) = ((bw / cw.max(1.)).floor().max(2.) as usize, (bh / ch.max(1.)).floor().max(1.) as usize);
                cx.defer(move |cx| { let _ = state.update(cx, |t, cx| t.size(c, r, cx)); });
            },
            move |bounds, _, window, cx| {
                let o = bounds.origin + pad();
                let at = |col: usize, r: usize| point(o.x + px(col as f32 * cw), o.y + px(r as f32 * ch));
                let cells = |r: usize, col: usize, n: usize| Bounds { origin: at(col, r), size: size(px(n as f32 * cw), px(ch)) };
                window.paint_layer(bounds, |window| {
                    for (r, row) in rows.iter().enumerate() {
                        for p in row.iter() { if let Some(b) = p.bg { window.paint_quad(fill(cells(r, p.col, p.cells), b)); } }
                    }
                    for (r, from, to) in &sel { window.paint_quad(fill(cells(*r, *from, to - from + 1), T::accent().opacity(CHOSEN))); }
                    for (r, row) in rows.iter().enumerate() {
                        for p in row.iter() { let _ = p.line.paint(at(p.col, r), px(ch), TextAlign::Left, None, window, cx); }
                    }
                });
            },
        ).size_full();
        div().id("shell-screen").track_focus(&self.focus).role(Role::Terminal).aria_label("Shell").size_full().overflow_hidden().cursor_text()
            .child(grid)
            .on_key_down(cx.listener(|this, e: &KeyDownEvent, _, cx| {
                let m = &e.keystroke.modifiers;
                let Some(text) = terms::key_text(&e.keystroke.key, e.keystroke.key_char.as_deref(), m.control) else { return };
                if this.state.update(cx, |t, cx| t.key(&text, m.control, m.alt, m.shift, cx)) { cx.stop_propagation(); }
            }))
            .on_mouse_down(MouseButton::Left, cx.listener(|this, e: &MouseDownEvent, window, cx| {
                this.focus.focus(window, cx);
                let (at, screen) = this.at(e.position, cx);
                this.pressing = true;
                let was = this.sel.on;
                this.sel = Sel { from: at, to: at, on: false, screen };
                if was { cx.notify(); }
            }))
            .on_mouse_move(cx.listener(|this, e: &MouseMoveEvent, _, cx| {
                if !this.pressing || e.pressed_button != Some(MouseButton::Left) { return; }
                let (at, _) = this.at(e.position, cx);
                let s = Sel { to: at, on: this.sel.on || at != this.sel.from, ..this.sel };
                if s != this.sel { this.sel = s; cx.notify(); }
            }))
            .on_mouse_up(MouseButton::Left, cx.listener(|this, _, _, cx| {
                if !std::mem::take(&mut this.pressing) { return; }
                let t = this.chosen(cx);
                if !t.is_empty() { cx.write_to_clipboard(ClipboardItem::new_string(t)); }
            }))
            .on_scroll(cx.listener(move |this, e: &ScrollEvent, _, cx| {
                let d = e.delta.pixel_delta(px(ch));
                // A sideways scroll is not the shell's.
                if (e.modifiers.shift && d.x == px(0.)) || d.x.abs() > d.y.abs() || d.y == px(0.) { return; }
                this.state.update(cx, |t, cx| t.scroll(if d.y > px(0.) { WHEEL } else { -WHEEL }, cx));
                cx.stop_propagation();
            }))
    }
}

// ─── The caret: one, and it stands still ───

/// A block while the shell has the keys, an outline while not (xterm.js's).
pub struct ShellCaret { state: Entity<ShellTerm>, focus: FocusHandle, drawn: Option<(usize, usize)>, _subs: Vec<Subscription> }

impl ShellCaret {
    fn new(state: Entity<ShellTerm>, focus: FocusHandle, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let subs = vec![
            // Output that leaves it where it is does not draw it again.
            cx.observe(&state, |this: &mut Self, _, cx| { if this.place(cx) != this.drawn { cx.notify(); } }),
            cx.on_focus(&focus, window, |_, _, cx| cx.notify()),
            cx.on_blur(&focus, window, |_, _, cx| cx.notify()),
        ];
        ShellCaret { state, focus, drawn: None, _subs: subs }
    }

    /// Its column and row; none where there is no caret to draw.
    fn place(&self, cx: &App) -> Option<(usize, usize)> {
        let st = self.state.read(cx);
        (st.is_open() && st.term.cursor_on && st.back == 0).then(|| st.term.cursor())
    }
}

impl Render for ShellCaret {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("shell-caret");
        self.drawn = self.place(cx);
        let (cw, ch) = self.state.read(cx).cell.get();
        let focused = self.focus.is_focused(window);
        div().size_full().children(self.drawn.map(|(x, y)| {
            let c = div().absolute().top(pad().y + px(y as f32 * ch)).left(pad().x + px(x as f32 * cw)).w(px(cw)).h(px(ch));
            if focused { c.bg(T::accent()) } else { c.border_1().border_color(T::accent()) }
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use std::cell::RefCell;

    type Sent = Rc<RefCell<Vec<Value>>>;

    fn made(msgs: ShellMsgs, target: &str, cx: &mut TestAppContext) -> (Entity<ShellTerm>, Sent, Rc<RefCell<Vec<ShellEnd>>>) {
        let (sent, ends) = (Sent::default(), Rc::new(RefCell::new(vec![])));
        let (s, e) = (sent.clone(), ends.clone());
        let t = cx.update(|cx| {
            let t = cx.new(|_| ShellTerm::with(msgs, target.into(), Rc::new(move |m, _| s.borrow_mut().push(m.clone()))));
            cx.subscribe(&t, move |_, x: &ShellEnd, _| e.borrow_mut().push(x.clone())).detach();
            t
        });
        (t, sent, ends)
    }

    fn types(s: &Sent) -> Vec<String> { s.borrow().iter().map(|m| m["type"].as_str().unwrap_or_default().to_string()).collect() }

    /// The whole life of a shell, in the words of Docker and of Workers.
    #[gpui::test]
    fn speaks_both_sets_of_messages(cx: &mut TestAppContext) {
        for (msgs, target, key) in [(ShellMsgs::DOCKER, "a1b2", "id"), (ShellMsgs::WORKER, "pc-7", "worker")] {
            let (t, sent, ends) = made(msgs, target, cx);
            // It waits for its size, and opens at it once: no resize after.
            t.update(cx, |t, cx| { t.open(cx); t.input("x", cx); });
            assert!(sent.borrow().is_empty());
            t.update(cx, |t, cx| t.size(100, 30, cx));
            assert_eq!(types(&sent), [msgs.open]);
            let open = sent.borrow()[0].clone();
            assert_eq!((open[key].as_str(), open["cols"].as_u64(), open["rows"].as_u64()), (Some(target), Some(100), Some(30)));
            let r = open["ref"].as_str().unwrap().to_string();
            // Typing, another size, and only when it is another.
            t.update(cx, |t, cx| { t.input("ls\r", cx); t.size(100, 30, cx); t.size(90, 20, cx); });
            assert_eq!(types(&sent)[1..], [msgs.input, msgs.resize]);
            assert_eq!(sent.borrow()[1], json!({ "type": msgs.input, "ref": r, "data": "ls\r" }));
            assert_eq!(sent.borrow()[2], json!({ "type": msgs.resize, "ref": r, "cols": 90, "rows": 20 }));
            // Its output; another shell's, and another's names, are not its own.
            t.update(cx, |t, cx| {
                assert!(t.take(msgs.data, &json!({ "ref": r, "data": "one\r\ntwo" }), cx));
                assert!(t.take(msgs.data, &json!({ "ref": "s0", "data": "three" }), cx));
                assert!(!t.take("docker-logs", &json!({ "ref": r }), cx));
                assert_eq!(t.text(), "one\ntwo");
                assert!(t.take(msgs.exit, &json!({ "ref": r, "code": 0 }), cx));
                assert!(!t.is_open());
                assert_eq!(t.text(), "one\ntwo");
                t.input("no one hears", cx);
                t.close(cx);
            });
            assert_eq!(*ends.borrow(), [ShellEnd::Exit(Some(0), String::new())]);
            assert_eq!(sent.borrow().len(), 3);
            // Opened again: a fresh terminal. The connection drops, and it is over without a word sent.
            t.update(cx, |t, cx| { t.open(cx); assert_eq!((t.text(), t.end()), (String::new(), None)); t.dropped(cx); t.dropped(cx); });
            assert_eq!(ends.borrow()[1..], [ShellEnd::Dropped]);
            // One that is refused, then one for another target: the open one is closed first.
            t.update(cx, |t, cx| { t.open(cx); let r = t.r#ref.clone(); t.take(msgs.error, &json!({ "ref": r, "error": "Too many" }), cx); t.open(cx); t.retarget("other", cx); });
            assert_eq!(ends.borrow()[2..], [ShellEnd::Error("Too many".into())]);
            assert_eq!(types(&sent)[3..], [msgs.open, msgs.open, msgs.open, msgs.close]);
        }
    }

    #[test]
    fn text_keeps_scrollback() {
        let mut t = vt::Term::new(10, 2);
        t.feed("a\r\nb\r\nc\r\n$ ");
        assert_eq!(term_text(&t), "a\nb\nc\n$");
    }

    /// 5,000 lines behind the screen; scrolled back, output leaves the view on its lines.
    #[gpui::test]
    fn keeps_five_thousand_lines(cx: &mut TestAppContext) {
        let (t, _, _) = made(ShellMsgs::DOCKER, "a", cx);
        t.update(cx, |t, cx| {
            t.size(20, 5, cx);
            t.output(&(0..6000).map(|i| format!("line {i}\r\n")).collect::<String>(), cx);
            assert_eq!(t.term.scrollback.len(), SCROLLBACK);
            t.scroll(100, cx);
            let was = vt::Term::text_of(t.term.view(t.back)[0]);
            t.output(&"more\r\n".repeat(50), cx);
            assert_eq!(vt::Term::text_of(t.term.view(t.back)[0]), was);
        });
    }

    #[test]
    fn what_is_chosen_stays_on_its_words() {
        let s = Sel { from: (12, 3), to: (10, 5), on: true, screen: 0 };
        assert_eq!(s.rows(20, 10, 5, 0), [(0, 5, 19), (1, 0, 19), (2, 0, 3)]);
        assert_eq!(s.rows(20, 11, 5, 0), [(0, 0, 19), (1, 0, 3)]);
        assert!(s.rows(20, 13, 5, 0).is_empty() && s.rows(20, 10, 5, 1).is_empty());
    }

    /// Drawn in a window: it measures itself, takes the keys, and then stands still.
    #[gpui::test]
    fn stands_still(cx: &mut TestAppContext) {
        struct Host(ShellViews);
        impl Render for Host { fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().size_full().flex().flex_col().child(self.0.element()) } }
        let (t, sent, _) = made(ShellMsgs::DOCKER, "a", cx);
        let term = t.clone();
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crundi_widgets::init(cx); });
        let (host, cx) = cx.add_window_view(move |window, cx| Host(views(&term, window, cx)));
        t.update(cx, |t, cx| t.open(cx));
        cx.run_until_parked();
        assert_eq!(types(&sent), ["docker-shell-open"]);
        assert!(host.update_in(cx, |h, window, cx| h.0.focused(window, cx)));
        cx.simulate_keystrokes("l s enter");
        let typed: String = sent.borrow()[1..].iter().map(|m| m["data"].as_str().unwrap_or_default().to_string()).collect();
        assert_eq!(typed, "ls\r");
        let draws = |cx: &mut VisualTestContext| cx.update(|_, _| { let r = crundi_core::driver::renders(); [r["shell-screen"].clone(), r["shell-caret"].clone()] });
        let was = draws(cx);
        cx.executor().advance_clock(std::time::Duration::from_secs(5));
        cx.run_until_parked();
        assert_eq!(draws(cx), was);
    }
}
