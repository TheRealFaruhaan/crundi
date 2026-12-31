//! The top bar's leaves (cut from views.rs, nothing changed on screen): the
//! usage rows behind the bar, the mark and the project with a panel's chips
//! (TopBar), the "updated … ago" pill, Telegram and a collaborator's Push /
//! Ask to merge (TopRight), Cru's mark, the approvals button and the window
//! buttons. The Shell lays them out side by side (views.rs `top_bar`); what
//! ticks or moves redraws only its own leaf (rules 3 and 6).

use crate::{registry, slots::{self, measured, Slot}, Stores};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::json;
use std::{cell::Cell, rc::Rc, sync::Arc};

/// The shell's own sizes (shell.css 28 to 130) until the theme has them
/// (`SHL_*`, redesign-8.md 6.1).
const WHERE_MIN: Pixels = px(152.);
const NAME_MIN: Pixels = px(36.);
const SEARCH_W: Pixels = px(320.);
const SEARCH_MIN: Pixels = px(120.);
/// Under this window width the jump search goes (`.shl-search`, 1179).
const SEARCH_FROM: Pixels = px(1180.);

// ─── The fold by fit (8.1; shlTopFit, W 2886 to 2940) ───

/// What the bar needs at each step 0 to 6, from what it needs at step `at`
/// (`need`) and what each step gives back (`saves[n]`, 1 to 6): a step past
/// `at` takes its room off, one up to `at` puts it back.
pub fn step_widths(need: f32, at: usize, saves: &[f32; 7]) -> Vec<f32> {
    (0..=crundi_core::fit::TOP_STEPS).map(|i| {
        let back: f32 = (i + 1..=at).map(|j| saves[j]).sum();
        let off: f32 = (at + 1..=i).map(|j| saves[j]).sum();
        need + back - off
    }).collect()
}

/// The top bar's step (`shl-top--f1` to `f6`): what the bar needs at the
/// step it is at and the room it has (the window's width), both measured
/// once it is laid out, never before; and what each step gives back, said
/// by the piece that folds (`saves`). Notifies only when the step changes:
/// the pieces that fold redraw then, and nothing else.
#[derive(Default)]
pub struct TopFit { step: usize, saves: [f32; 7], need: Option<(f32, f32)>, seen: Option<(f32, f32)> }

impl TopFit {
    pub fn step(&self) -> usize { self.step }
    pub fn fold(&self) -> crundi_core::fit::TopFold { crundi_core::fit::TopFold::at(self.step) }

    /// A measurement at the current step; true when the step changed.
    pub fn measured(&mut self, need: f32, room: f32) -> bool {
        if self.seen == Some((need, room)) { return false; }
        self.seen = Some((need, room));
        self.need = Some((need, room));
        self.refit()
    }

    /// Step `n` gives back `w` (0: it changes nothing now); true when the step changed.
    pub fn saves(&mut self, n: usize, w: f32) -> bool {
        if n == 0 || n > crundi_core::fit::TOP_STEPS || (self.saves[n] - w).abs() < 0.5 { return false; }
        self.saves[n] = w;
        self.refit()
    }

    fn refit(&mut self) -> bool {
        let Some((need, room)) = self.need else { return false };
        let widths = step_widths(need, self.step, &self.saves);
        let s = crundi_core::fit::top_step(&widths, room);
        if s == self.step { return false; }
        // Until it is measured there, what it needs at the new step is foreseen.
        self.need = Some((widths[s], room));
        self.step = s;
        true
    }

    pub fn props(&self) -> serde_json::Value {
        json!({ "step": self.step, "need": self.need.map(|n| n.0), "room": self.need.map(|n| n.1), "saves": self.saves })
    }
}

pub(crate) struct TopFitH(pub(crate) Entity<TopFit>);
impl Global for TopFitH {}

pub fn top_fit(cx: &mut App) -> Entity<TopFit> {
    if let Some(h) = cx.try_global::<TopFitH>() { return h.0.clone(); }
    let e = cx.new(|_| TopFit::default());
    cx.set_global(TopFitH(e.clone()));
    e
}

/// The top bar's folds now (for a piece that folds: the chips, the meters,
/// the connection, Telegram). Observe `top_fit` to hear a change.
pub fn top_fold(cx: &App) -> crundi_core::fit::TopFold {
    cx.try_global::<TopFitH>().map(|h| h.0.read(cx).fold()).unwrap_or_default()
}

/// Step `n` gives back `w` (a piece's width with its gap), told after the draw.
pub fn fold_saves(n: usize, w: Pixels, cx: &mut App) {
    let e = top_fit(cx);
    let w = f32::from(w);
    if (e.read(cx).saves[n.min(6)] - w).abs() < 0.5 { return; }
    cx.defer(move |cx| e.update(cx, |f, cx| if f.saves(n, w) { cx.notify(); }));
}

/// Where each part of the bar's left was last laid out (for the fit).
#[derive(Default, Clone, Copy)]
struct Parts { place: Option<Bounds<Pixels>>, name: Option<Bounds<Pixels>>, search: Option<Bounds<Pixels>>, fill: Option<Bounds<Pixels>>, chips: Option<Bounds<Pixels>> }

/// A probe over its parent: its bounds into `parts` as it is laid out.
fn probe(parts: &Rc<Cell<Parts>>, put: fn(&mut Parts, Bounds<Pixels>)) -> impl IntoElement {
    let p = parts.clone();
    canvas(move |b, _, _| { let mut v = p.get(); put(&mut v, b); p.set(v); }, |_, _, _, _| {}).absolute().inset_0()
}

/// The search's words, whole or not at all: where they would be cut ("Ju…"
/// says nothing) the icon and the keys stand alone. Drawn into the room
/// left, so nothing is laid out again for it.
fn search_words() -> impl IntoElement {
    const WORDS: &str = "Jump to a panel, card or chat";
    canvas(|_, _, _| {}, |b, _, window, cx| {
        let run = TextRun { len: WORDS.len(), font: crundi_theme::ui_font(), color: T::t3(), background_color: None, underline: None, strikethrough: None };
        let line = window.text_system().shape_line(WORDS.into(), T::TX_META, &[run], None);
        if line.width > b.size.width { return; }
        let h = line.ascent + line.descent;
        let _ = line.paint(point(b.left(), b.top() + (b.size.height - h) / 2.), h, TextAlign::Left, None, window, cx);
    }).flex_1().min_w_0().h_full()
}

/// What the bar needs (at its step) and has, from its parts: the left's
/// content with the name at its least (36, the place at 152), the search at
/// its least, no spare room; and the leaves at the right as they are.
fn bar_need(p: &Parts, row: Bounds<Pixels>, vw: Pixels) -> Option<(f32, f32)> {
    let (place, name, fill) = (p.place?, p.name?, p.fill?);
    let right = [Some(place), p.search, Some(fill), p.chips].into_iter().flatten().map(|b| b.right()).fold(row.left(), |a, b| a.max(b));
    let place_least = WHERE_MIN.max(place.size.width - name.size.width + NAME_MIN);
    let give = (place.size.width - place_least).max(px(0.)) + p.search.map(|s| (s.size.width - SEARCH_MIN).max(px(0.))).unwrap_or(px(0.));
    let need = (right - row.left()) - fill.size.width - give + (vw - row.size.width);
    Some((f32::from(need).round(), f32::from(vw).round()))
}

/// A new message's first line in the project name's place, 3.5 s, once
/// (Q9a; shlFlash, W 2763): None when nothing is said.
#[derive(Default)]
pub struct NameFlash { line: Option<String>, turn: u64 }

struct NameFlashH(Entity<NameFlash>);
impl Global for NameFlashH {}

/// The line the project name's place says now, if any (the driver's "nameFlash").
pub(crate) fn flash_props(cx: &App) -> Option<String> { cx.try_global::<NameFlashH>().and_then(|h| h.0.read(cx).line.clone()) }

fn name_flash(cx: &mut App) -> Entity<NameFlash> {
    if let Some(h) = cx.try_global::<NameFlashH>() { return h.0.clone(); }
    let e = cx.new(|_| NameFlash::default());
    cx.set_global(NameFlashH(e.clone()));
    e
}

/// The first line of an inbox message (its title, else its text), if any.
pub fn flash_line(item: &serde_json::Value) -> Option<String> {
    let s = |k: &str| item.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let t = if s("title").trim().is_empty() { s("text") } else { s("title") };
    let line = t.lines().next().unwrap_or("").trim().to_string();
    (!line.is_empty()).then_some(line)
}

/// Show `line` in the name's place for 3.5 s (a newer one starts again).
pub fn flash_name(line: String, cx: &mut App) {
    let e = name_flash(cx);
    let turn = e.update(cx, |f, cx| { f.turn += 1; f.line = Some(line); cx.notify(); f.turn });
    cx.spawn(async move |cx| {
        cx.background_executor().timer(std::time::Duration::from_millis(3500)).await;
        let _ = cx.update(|cx| end_flash(turn, cx));
    }).detach();
}

/// The flash ends (its time, or a press on it); `turn` 0: whichever is showing.
fn end_flash(turn: u64, cx: &mut App) {
    let e = name_flash(cx);
    e.update(cx, |f, cx| if f.line.is_some() && (turn == 0 || f.turn == turn) { f.line = None; cx.notify(); });
}

/// `crundi / Project ▾` (the switcher), the jump search, the spare room
/// (the Shell's: it drags the window) and a panel's chips at the right (the
/// "chips" top item). It measures itself for the fold by fit (TopFit).
pub struct TopBar { stores: Stores, shown: (String, Option<Arc<Image>>, String), wt_asked: Option<String>, chips: Entity<TopChips>, chips_w: Option<Pixels>, menu_open: bool, anchor: Option<w::Anchor>, flash: Option<String>, parts: Rc<Cell<Parts>>, told: Rc<Cell<Option<(f32, f32)>>>, _subs: Vec<Subscription> }

impl TopBar {
    pub(crate) fn new(stores: Stores, cx: &mut Context<Self>) -> Self {
        // The open project's name and icon, and an open worktree's branch (next-4.md E: `crundi / <branch>` with
        // the project's picture).
        fn of(s: &Stores, cx: &mut App) -> (String, Option<Arc<Image>>, String) {
            let wt = crate::worktrees::store(cx);
            let p = s.projects.read(cx);
            let branch = if p.open_is_worktree() { wt.read(cx).branch_of(&p.open) } else { String::new() };
            (p.open_name(), p.icon_of(&p.open), branch)
        }
        // Only those redraw it (not every state event).
        let changed = |this: &mut Self, cx: &mut Context<Self>| {
            // A worktree open: its project's list is on screen here (its branch), so it is read.
            let p = this.stores.projects.read(cx);
            let want = (p.open_is_worktree() && crate::worktrees::on(cx)).then(|| p.open_parent().to_string());
            if want != this.wt_asked {
                if let Some(old) = this.wt_asked.take() { crate::worktrees::show(&old, false, cx); }
                if let Some(new) = &want { crate::worktrees::show(new, true, cx); }
                this.wt_asked = want;
            }
            let n = of(&this.stores, cx);
            let same = n.0 == this.shown.0 && n.2 == this.shown.2 && match (&n.1, &this.shown.1) { (Some(a), Some(b)) => Arc::ptr_eq(a, b), (None, None) => true, _ => false };
            if !same { this.shown = n; cx.notify(); }
        };
        let wt = crate::worktrees::store(cx);
        let mut subs = vec![cx.observe(&stores.projects, move |this: &mut Self, _, cx| changed(this, cx)), cx.observe(&wt, move |this: &mut Self, _, cx| changed(this, cx))];
        let fl = name_flash(cx);
        subs.push(cx.observe(&fl, |this: &mut Self, f, cx| { let l = f.read(cx).line.clone(); if l != this.flash { this.flash = l; cx.notify(); } }));
        let bar = cx.entity().downgrade();
        let chips = cx.new(|cx| TopChips::new(bar, cx));
        let shown = of(&stores, cx);
        TopBar { stores, shown, wt_asked: None, chips, chips_w: None, menu_open: false, anchor: None, flash: None, parts: Rc::default(), told: Rc::default(), _subs: subs }
    }

    /// A press on `Project ▾`, where it was last laid out (the driver).
    pub(crate) fn press_switcher(&mut self, cx: &mut Context<Self>) {
        if let Some(b) = self.anchor.as_ref().map(|a| a.bounds()) { self.switcher(b, cx); }
    }

    fn switcher(&mut self, at: Bounds<Pixels>, cx: &mut Context<Self>) {
        // A press on a flash opens the Inbox (the message it says).
        if self.flash.is_some() {
            end_flash(0, cx);
            self.stores.nav.update(cx, |n, cx| n.show_tab("inbox", cx));
            return;
        }
        let me = cx.entity().downgrade();
        self.menu_open = true;
        cx.notify();
        let closed: Rc<dyn Fn(&mut Window, &mut App)> = Rc::new(move |_, cx| { let _ = me.update(cx, |t, cx| if t.menu_open { t.menu_open = false; cx.notify(); }); });
        crate::project_menu::open_switcher(&self.stores, w::Placement::Below(at), Some(closed), cx);
    }
}

impl Render for TopBar {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("top-bar");
        let (name, picon, branch) = self.shown.clone();
        let name_raw = name.clone();
        // A worktree open: `Project / branch` (the branch in mono, t2); short of room the project's name goes first,
        // its picture stays, the branch is cut last (next-4.md E, as the web's).
        let wt = !branch.is_empty() && self.flash.is_none();
        let wide = window.viewport_size().width >= SEARCH_FROM;
        self.parts.set(Parts::default());
        let parts = self.parts.clone();
        let anchor = w::Anchor::of("shl-proj", window, cx);
        self.anchor = Some(anchor.clone());
        let a2 = anchor.clone();
        let shown_name: SharedString = match &self.flash { Some(l) => l.clone(), None if name.is_empty() => "No project".to_string(), None => name }.into();
        // (The branch gives way far slower than the project's name: it is cut last.)
        const WT_BRANCH_SHRINK: f32 = 0.02;
        // crundi / Project ▾ (.shl-where, flex 0 1 auto: it gives way down to 152, the name cut with its ellipsis).
        let place = div().relative().flex().flex_shrink(1.).items_center().gap(T::S_15).min_w(WHERE_MIN).overflow_hidden()
            .child(w::brand_word())
            .child(div().flex_none().text_color(T::t3()).child("/"))
            .child(div().id("shl-proj").relative().flex().items_center().gap(T::S_15).min_w_0().h(T::H_SM).px(T::S_15).rounded(T::R_CTL).cursor_pointer()
                .text_size(T::TX).font_weight(T::W_500).text_color(T::t1())
                .when(self.menu_open, |d| d.bg(T::bg3())).when(!self.menu_open, |d| d.hover(|s| s.bg(T::bg2())))
                .when(!name_raw.is_empty(), |d| d.child(w::project_pic(w::letters(&name_raw), picon.map(|i| ImageSource::from(i)), w::Pic::S16)))
                .when(!wt, |d| d.child(div().id("current-project").relative().min_w(NAME_MIN).truncate()
                    .when(self.flash.is_some(), |d| d.text_color(T::t2()).font_weight(FontWeight::NORMAL))
                    .child(shown_name.clone()).child(w::find::mark(shown_name.clone()))
                    .child(probe(&parts, |p, b| p.name = Some(b)))))
                .when(wt, |d| d
                    .child(div().flex().items_center().gap(T::S_15).min_w_0().flex_shrink(1.).overflow_hidden()
                        .child(div().id("current-project").relative().min_w_0().truncate().child(shown_name.clone()).child(w::find::mark(shown_name.clone())))
                        .child(div().flex_none().text_color(T::t3()).child("/")))
                    .child(div().id("current-branch").relative().min_w_0().flex_shrink(WT_BRANCH_SHRINK).truncate().font_family(T::MONO_DS).text_color(T::t2())
                        .child(SharedString::from(branch.clone())).child(w::find::mark(SharedString::from(branch.clone())))
                        .child(probe(&parts, |p, b| p.name = Some(b)))))
                .child(div().flex_none().text_color(T::t3()).child(w::icon(IconName::ChevronDown, T::IC)))
                .child(anchor.measure())
                .child(w::find::label_mark("Switch project"))
                // (No tip over its own open menu.)
                .when(!self.menu_open, |d| d.tooltip(w::tooltip(if self.flash.is_some() { "New message: open the Inbox".to_string() } else if !branch.is_empty() { format!("{name_raw}'s worktree {branch}: switch project") } else { "Switch project".to_string() })))
                .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                .on_click(cx.listener(move |this, _, _, cx| this.switcher(a2.bounds(), cx))))
            .child(probe(&parts, |p, b| p.place = Some(b)));
        let stores = self.stores.clone();
        // The jump search (.shl-search): it opens the jump list; gone under 1180.
        let search = wide.then(|| {
            let mut d = div().id("shl-search").relative().flex().items_center().gap(T::S_2).flex_basis(SEARCH_W).min_w(SEARCH_MIN).ml(T::S_4)
                .h(T::H_SM).pl(T::S_3).pr(T::S_1).rounded(T::R_CTL).border_1().border_color(T::line()).bg(T::bg1()).cursor_pointer()
                .text_size(T::TX_META).text_color(T::t3()).hover(|s| s.bg(T::bg2()).border_color(T::line_2()))
                .child(w::icon(IconName::Search, T::IC))
                .child(search_words())
                .child(w::kbd("Ctrl K"))
                .child(w::find::label_mark("Jump to a panel, card or chat"))
                .child(probe(&parts, |p, b| p.search = Some(b)))
                .tooltip(w::tooltip("Jump to a panel, card or chat"))
                .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                .on_click(move |_, _, cx| crate::jump::open(&stores, cx));
            // It gives way before the name (flex-shrink 400 against 1).
            d.style().flex_shrink = Some(400.);
            d
        });
        let fill = div().relative().flex_1().min_w_0().h_full().child(probe(&parts, |p, b| p.fill = Some(b)));
        // The chips at the width they last took (their own view: the bar redrawn, they are not); with none, out of the row.
        let cw = self.chips_w.unwrap_or(px(0.));
        let chips_v = self.chips.clone().cached(StyleRefinement::default().flex_none().h_full().w(cw));
        let chips = if cw > px(0.) { div().relative().flex_none().h_full().child(chips_v).child(probe(&parts, |p, b| p.chips = Some(b))) } else { div().absolute().size_0().overflow_hidden().child(chips_v) };
        // Last: everything above is laid out; what the bar needs goes to the fit.
        let (p3, told) = (parts.clone(), self.told.clone());
        let measure = canvas(move |row, window, cx| {
            let Some(m) = bar_need(&p3.get(), row, window.viewport_size().width) else { return };
            if told.get() == Some(m) { return; }
            told.set(Some(m));
            let e = top_fit(cx);
            cx.defer(move |cx| e.update(cx, |f, cx| if f.measured(m.0, m.1) { cx.notify(); }));
        }, |_, _, _, _| {}).absolute().inset_0();
        w::layer(div().relative().flex().size_full().min_w_0().items_center().gap(T::S_2).pl(T::S_2).overflow_hidden()
            .child(place).children(search).child(fill).child(chips).child(measure))
    }
}

/// The widget chips (`slots` "chips"), a view of their own in the bar: a new message's line there redraws the bar
/// and not them. They tell the bar the width they take; only a change lays the bar out again.
pub struct TopChips { chips: Vec<Slot>, folded: bool, bar: WeakEntity<TopBar>, _subs: Vec<Subscription> }

impl TopChips {
    fn new(bar: WeakEntity<TopBar>, cx: &mut Context<Self>) -> Self {
        let chips: Vec<Slot> = slots::top_items(cx).into_iter().filter(|s| s.name == "chips").collect();
        let mut subs = slots::observe_slots(&chips, cx);
        // Step 1 folds the chips into "Widgets n": they redraw then, and only then.
        let fit = top_fit(cx);
        subs.push(cx.observe(&fit, |this: &mut Self, f, cx| { let c = f.read(cx).fold().chips; if c != this.folded { this.folded = c; cx.notify(); } }));
        TopChips { chips, folded: false, bar, _subs: subs }
    }
}

impl Render for TopChips {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let els: Vec<AnyElement> = self.chips.iter().filter_map(|s| (s.draw)(window, cx)).collect();
        let bar = self.bar.clone();
        // At its own width, from the leaf's right edge (as `slots::measured`).
        div().size_full().relative().child(div().absolute().top_0().bottom_0().right_0().flex().items_center().gap(T::S_15).children(els)
            .child(canvas(move |b, _, cx| {
                let w = b.size.width;
                let bar = bar.clone();
                if bar.upgrade().is_some_and(|t| t.read(cx).chips_w != Some(w)) {
                    cx.defer(move |cx| { let _ = bar.update(cx, |t, cx| if t.chips_w != Some(w) { t.chips_w = Some(w); cx.notify(); }); });
                }
            }, |_, _, _, _| {}).absolute().inset_0()))
    }
}

/// The meters (8.2, DS › Usage pacing): five hours and the week as one
/// button that opens the usage history; the tooltip is the sentence. Drawn
/// from `Usage::meters` (worked out when a sample came), never by a clock.
/// It folds with the bar: step 2 drops the pace word and reset, step 3
/// stacks the pair, step 6 turns a stale sample's "last known" into the
/// dot. What each step gives back is measured on still copies of the other
/// forms, drawn hidden beside it.
pub struct MetersLeaf { stores: Stores, m: crate::usage::Meters, access: serde_json::Value, fold: crundi_core::fit::TopFold, open: bool, _subs: Vec<Subscription> }

impl MetersLeaf {
    pub(crate) fn new(stores: Stores, cx: &mut Context<Self>) -> Self {
        let fit = top_fit(cx);
        let hist = crate::usage_dlg::hist(cx);
        let subs = vec![
            cx.observe(&stores.usage, |this: &mut Self, u, cx| { let m = u.read(cx).meters.clone(); if m != this.m { this.m = m; cx.notify(); } }),
            cx.observe(&fit, |this: &mut Self, f, cx| { let n = f.read(cx).fold(); if n != this.fold { this.fold = n; cx.notify(); } }),
            // A collaborator's own access (her meter in place of the account's).
            cx.observe(&stores.projects, |this: &mut Self, p, cx| { let a = access_of(p.read(cx)); if a != this.access { this.access = a; cx.notify(); } }),
            // The history open or closed: the pair's open look.
            cx.observe(&hist, |this: &mut Self, h, cx| { let o = crate::usage_dlg::is_open(&h, cx); if o != this.open { this.open = o; cx.notify(); } }),
        ];
        let m = stores.usage.read(cx).meters.clone();
        let access = access_of(stores.projects.read(cx));
        MetersLeaf { stores, m, access, fold: Default::default(), open: false, _subs: subs }
    }
}

/// A collaborator's access as the state gives it; null for the owner.
fn access_of(p: &crate::Projects) -> serde_json::Value { if p.collaborator() { p.collab.clone() } else { serde_json::Value::Null } }

/// A count of tokens as the web writes it (fmtTok): 950, 12k, 1.2M.
fn tokens(n: f64) -> String {
    if n >= 1e6 { format!("{}M", (n / 1e5).round() / 10.) } else if n >= 1e3 { format!("{}k", (n / 1e3).round()) } else { format!("{}", n.round()) }
}

/// A collaborator's one meter, "Access" (the web's renderCollabBar): its tick is how much of her access window has
/// gone, its fill how much of her token limit is spent (empty with none); the reset is the time left. With the
/// sentence of its tooltip.
pub fn access_meter(c: &serde_json::Value, now: i64) -> (crundi_core::pace::Pace, bool, String) {
    use crundi_core::pace::{pace, to_ms, PaceIn};
    let mut invs: Vec<&serde_json::Value> = c["invitations"].as_array().map(|a| a.iter().collect()).unwrap_or_default();
    invs.sort_by_key(|i| to_ms(&i["expiresAt"]).unwrap_or(0));
    let inv = invs.first().copied().unwrap_or(&serde_json::Value::Null);
    let end = to_ms(&inv["expiresAt"]).filter(|e| *e > 0).or_else(|| to_ms(&c["expiresAt"])).unwrap_or(0);
    let start = to_ms(&inv["createdAt"]).unwrap_or(0);
    let (used, limit) = (c["usage"]["used"].as_f64().unwrap_or(0.), c["usage"]["limit"].as_f64().unwrap_or(0.));
    let has = limit > 0.;
    let up = if has { (used / limit * 100.).round().min(100.) } else { 0. };
    let mut m = pace(PaceIn { used: up, resets_at: (end > 0).then_some(end), window_ms: if start > 0 && end > start { end - start } else { 0 }, segments: 7, now });
    if !m.reset.is_empty() { m.reset.push_str(" left"); }
    let gone = m.gone.filter(|_| m.known).map(|g| g.round() as i64);
    let ends = crundi_core::day::date_text(&chrono::Local, end, now, crundi_core::day::DateOpts { today: true, ..Default::default() });
    let first = if end > 0 { format!("Access: {}ends {ends}", gone.map_or(String::new(), |g| format!("{g}% of your time used, "))) } else { "Access".into() };
    let second = if has { format!("Tokens: {} of {} ({up}%)", tokens(used), tokens(limit)) } else { "No token limit".into() };
    (m, !has, format!("{first}. {second}"))
}

/// A model without its pace word and reset (step 2).
fn bare(p: &crundi_core::pace::Pace) -> crundi_core::pace::Pace { crundi_core::pace::Pace { word: String::new(), reset: String::new(), ..p.clone() } }

/// The pair in one of its forms: 0 whole, 2 without the pace words, 3
/// stacked with "last known" beside it when stale, 6 stacked with the dot.
fn meters_form(id: &'static str, m: &crate::usage::Meters, form: u8, open: bool) -> AnyElement {
    let (f, wk) = (m.five.as_ref().map(|x| if form >= 2 { bare(&x.model) } else { x.model.clone() }), m.week.as_ref().map(|x| if form >= 2 { bare(&x.model) } else { x.model.clone() }));
    let compact = form >= 3;
    let words_beside = form == 3 && m.stale;
    let b = w::pace_meters(id, w::Meters { five: f.as_ref(), week: wk.as_ref(), stale: m.stale && !words_beside, unavailable: m.unavailable.is_some(), open, compact });
    if words_beside {
        div().flex().flex_none().items_center().gap(T::S_4).child(b).child(div().text_size(T::TX_META).text_color(T::t3()).whitespace_nowrap().child("last known")).into_any_element()
    } else { b.into_any_element() }
}

impl Render for MetersLeaf {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("meters");
        let collab = self.stores.projects.read(cx).collaborator();
        let f = self.fold;
        let form = if f.stale_words { 6 } else if f.stacked { 3 } else if f.pace_word { 2 } else { 0 };
        let stores = self.stores.clone();
        // A collaborator's is her one "Access" meter (the same place, folding as the pair does: no time left, then
        // stacked); the owner's pair opens the history.
        let access = collab.then(|| access_meter(&self.access, (crundi_core::time::now_secs() * 1000.0) as i64));
        let m = self.m.clone();
        let form_of = move |id: &'static str, form: u8, open: bool| match &access {
            Some((a, empty, _)) => match form { 0 => w::pace_meter("Access", a, *empty, true), 2 => w::pace_meter("Access", &bare(a), *empty, false), _ => w::pace_meter_compact("Access", &bare(a), *empty) }.id(id).into_any_element(),
            None => meters_form(id, &m, form, open),
        };
        let (label, title) = match collab { true => { let t = access_meter(&self.access, (crundi_core::time::now_secs() * 1000.0) as i64).2; (t.clone(), t) } false => (self.m.label.clone(), self.m.title.clone()) };
        let shown = div().id(if collab { "access-meter" } else { "meters-btn" }).relative().flex_none().child(form_of("usage-meters", form, self.open)).child(w::find::label_mark(label))
            .tooltip(w::tooltip(title))
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .when(!collab, |d| d.on_click(move |_, window, cx| { registry::run_action(&stores, "open-usage", window, cx); }));
        // What steps 2, 3 and 6 give back: the other forms, drawn hidden, measured.
        let widths: Rc<Cell<[f32; 4]>> = Rc::default();
        let probe_w = |k: usize, el: AnyElement, widths: Rc<Cell<[f32; 4]>>| div().flex().flex_none().child(el)
            .child(canvas(move |b, _, _| { let mut a = widths.get(); a[k] = f32::from(b.size.width); widths.set(a); }, |_, _, _, _| {}).absolute().inset_0());
        let (w2, w3) = (widths.clone(), widths.clone());
        // (items_start: a column stretches its children to the widest, and every copy would measure the same.)
        let hidden = div().absolute().top_0().left_0().invisible().flex().flex_col().items_start()
            .child(probe_w(0, form_of("m-f0", 0, false), widths.clone()))
            .child(probe_w(1, form_of("m-f2", 2, false), widths.clone()))
            .child(probe_w(2, form_of("m-f3", 3, false), widths.clone()))
            .child(probe_w(3, form_of("m-f6", 6, false), widths.clone()))
            .child(canvas(move |_, _, cx| {
                let a = w2.get();
                let has = !a.iter().all(|x| *x == 0.);
                if !has { return; }
                fold_saves(2, px((a[0] - a[1]).max(0.)), cx);
                fold_saves(3, px((a[1] - a[2]).max(0.)), cx);
                fold_saves(6, px((a[2] - a[3]).max(0.)), cx);
            }, |_, _, _, _| {}).size_0());
        let _ = w3;
        // (pl: the gap before it, part of the measured width.)
        w::layer(measured("meters", div().relative().flex().items_center().pl(T::S_2).child(shown).child(hidden)))
    }
}

/// Telegram's badge and a collaborator's Push and Ask to merge. (Cru's mark
/// and the approvals button sit beside it, each a leaf of its own.)
pub struct TopRight {
    /// The Telegram bot: configured, connected, its @name (copied from Usage when it changed).
    tg: Option<(bool, bool, String)>,
    collab: bool,
    pushing: bool,
    merging: bool,
    /// The fold by fit took the pill (step 5; the popover still says it).
    tg_folded: bool,
    _subs: Vec<Subscription>,
}

impl TopRight {
    pub(crate) fn new(stores: Stores, cx: &mut Context<Self>) -> Self {
        let fit = top_fit(cx);
        let subs = vec![
            // Only Telegram's status redraws this (not every sample).
            cx.observe(&stores.usage, |this: &mut Self, u, cx| { let t = u.read(cx).tg.clone(); if t != this.tg { this.tg = t; cx.notify(); } }),
            cx.observe(&stores.projects, |this: &mut Self, p, cx| { let c = p.read(cx).collaborator(); if c != this.collab { this.collab = c; cx.notify(); } }),
            // The fold's step 5 hides the pill.
            cx.observe(&fit, |this: &mut Self, f, cx| { let t = f.read(cx).fold().telegram; if t != this.tg_folded { this.tg_folded = t; cx.notify(); } }),
        ];
        TopRight { tg: None, collab: false, pushing: false, merging: false, tg_folded: false, _subs: subs }
    }

    /// Push your branch (collabPush).
    fn push(&mut self, cx: &mut Context<Self>) {
        self.pushing = true;
        cx.notify();
        let me = cx.entity().downgrade();
        crate::projects::collab_push(cx, move |cx| { let _ = me.update(cx, |t, cx| { t.pushing = false; cx.notify(); }); });
    }

    /// Ask the owner to merge your branch (collabAskMerge).
    fn ask_merge(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let (me, me2) = (cx.entity().downgrade(), cx.entity().downgrade());
        crate::projects::collab_ask_merge(window, cx, move |cx| { let _ = me.update(cx, |t, cx| { t.merging = true; cx.notify(); }); },
            move |cx| { let _ = me2.update(cx, |t, cx| { t.merging = false; cx.notify(); }); });
    }
}

/// Telegram's pill (Q8, redesign-8.md 8.1): only while a bot is set up and
/// not connected; a connected bot is said in the connection's popover.
pub fn tg_badge(tg: &Option<(bool, bool, String)>) -> Option<(String, bool)> {
    let (configured, connected, _) = tg.clone()?;
    (configured && !connected).then(|| ("Telegram offline".to_string(), false))
}

impl Render for TopRight {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("top-right");
        // (A collaborator has no reason to see the owner's bot.)
        let tg = tg_badge(&self.tg).filter(|_| !self.collab);
        if tg.is_none() { fold_saves(5, px(0.), cx); }
        // Telegram offline (.shl-tg): what step 5 gives back is its width and the gap.
        let tg = tg.filter(|_| !self.tg_folded).map(|(label, _)| w::tip(div().id("tg-badge").relative().flex().flex_none().items_center().h(T::H_PILL).px(T::S_2).rounded(T::R_CTL)
            .bg(T::warn_dim()).text_color(T::warn()).text_size(T::TX_META).font_weight(T::W_500).whitespace_nowrap()
            .child(SharedString::from(label.clone())).child(w::find::mark(label))
            .child(canvas(|b, _, cx| fold_saves(5, b.size.width + T::S_2, cx), |_, _, _, _| {}).absolute().inset_0()),
            "The Telegram bot is set up but not connected"));
        let collab = self.collab;
        let push = collab.then(|| if self.pushing { w::busy("collab-push", "Push", w::Kind::Default, w::Ctl::Small).into_any_element() } else {
            w::small_button("collab-push", "Push", Some(IconName::Upload), w::Kind::Default).tooltip("Push your branch so the owner can see it").on_click(cx.listener(|this, _, _, cx| this.push(cx))).into_any_element() });
        let merge = collab.then(|| if self.merging { w::busy("collab-merge", "Ask to merge", w::Kind::Default, w::Ctl::Small).into_any_element() } else {
            w::small_button("collab-merge", "Ask to merge", Some(IconName::GitBranch), w::Kind::Default).tooltip("Ask the owner to merge your branch").on_click(cx.listener(|this, _, window, cx| this.ask_merge(window, cx))).into_any_element() });
        let any = tg.is_some() || push.is_some();
        // One paint layer (w::layer): replayed every frame.
        w::layer(measured("right", div().flex().items_center().gap(T::S_2).when(any, |d| d.pl(T::S_2))
            .children(push).children(merge).children(tg)))
    }
}

/// The mark at the bar's left (8.1; W 541, 2711): it opens Cru, the web's
/// "Talk to Cru" (today's Cru button at the right went; its hover-open is
/// kept here, phase 5 O6). Hover and press tint it; unread reports put a sky
/// dot on it, their count in the tooltip. A collaborator's mark is the logo
/// and does nothing. A leaf of its own: Cru's changes redraw it alone.
pub struct CruButton { stores: Stores, mark: Entity<crate::CruMark>, collab: bool, cru_hover: u64, _subs: Vec<Subscription> }

impl CruButton {
    pub(crate) fn new(stores: Stores, cx: &mut Context<Self>) -> Self {
        let mark = crate::cru_mark(cx);
        let subs = vec![
            cx.observe(&mark, |_, _, cx| cx.notify()),
            cx.observe(&stores.projects, |this: &mut Self, p, cx| { let c = p.read(cx).collaborator(); if c != this.collab { this.collab = c; cx.notify(); } }),
        ];
        CruButton { stores, mark, collab: false, cru_hover: 0, _subs: subs }
    }
}

impl Render for CruButton {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("cru-mark");
        // The 36 square in a column as wide as the rail (.shl-mark: 8 either side).
        if self.collab { return measured("cru", div().px(T::S_2).child(w::mark_button("cru", false, false, false, true))); }
        let stores = self.stores.clone();
        let m = self.mark.read(cx).clone();
        let tip: SharedString = if m.unread > 0 { format!("Talk to Cru ({} unread)", m.unread).into() } else { "Talk to Cru".into() };
        let cru = w::mark_button("cru", m.live, m.float, m.unread > 0, false)
            // Where the mark is: Cru's screen opens under it (cru_anchor).
            .child(canvas(|b, _, cx| crate::set_cru_anchor(cx, b), |_, _, _, _| {}).absolute().inset_0())
            .child(w::find::label_mark(tip.clone()))
            .tooltip(w::tooltip(tip))
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .on_click(cx.listener(move |this, _, window, cx| { this.cru_hover += 1; registry::run_action(&stores, "cru", window, cx); }))
            .on_hover(cx.listener(|this, on: &bool, window, cx| {
                this.cru_hover += 1;
                let stores = this.stores.clone();
                if !*on { registry::run_action(&stores, "cru-leave", window, cx); return; }
                if window.viewport_size().width < T::CRU_HOVER_MIN_W { return; }
                let n = this.cru_hover;
                cx.spawn_in(window, async move |this, cx| {
                    cx.background_executor().timer(std::time::Duration::from_millis(350)).await;
                    let _ = this.update_in(cx, |this, window, cx| if this.cru_hover == n { registry::run_action(&stores, "cru-hover", window, cx); });
                }).detach();
            }));
        measured("cru", div().px(T::S_2).child(cru))
    }
}

/// The approvals button (the "approvals" top item, Operations'): the owner's.
pub struct Approvals { stores: Stores, appr: Vec<Slot>, collab: bool, _subs: Vec<Subscription> }

impl Approvals {
    pub(crate) fn new(stores: Stores, cx: &mut Context<Self>) -> Self {
        let appr: Vec<Slot> = slots::top_items(cx).into_iter().filter(|s| s.name == "approvals").collect();
        let mut subs = slots::observe_slots(&appr, cx);
        subs.push(cx.observe(&stores.projects, |this: &mut Self, p, cx| { let c = p.read(cx).collaborator(); if c != this.collab { this.collab = c; cx.notify(); } }));
        Approvals { stores, appr, collab: false, _subs: subs }
    }
}

impl Render for Approvals {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let _ = &self.stores;
        let appr: Vec<AnyElement> = if self.collab { vec![] } else { self.appr.iter().filter_map(|s| (s.draw)(window, cx)).collect() };
        let appr: Vec<AnyElement> = appr.into_iter().map(|el| div().relative().flex_none().child(el).into_any_element()).collect();
        let any = !appr.is_empty();
        w::layer(measured("appr", div().flex().items_center().gap(T::S_2).when(any, |d| d.pl(T::S_2)).children(appr)))
    }
}

/// Minimise, maximise, close (the web's .shl-win): `win_row`, 36 wide, `t2`; Close hovers `bad`.
pub struct WinButtons;
impl Render for WinButtons {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        use crundi_theme::Ico;
        w::layer(measured("win", w::win_row().pr(T::S_2)
            .child(w::win_button("win-min", Ico::Minus, "Minimize", false).on_click(|_, window, _| window.minimize_window()))
            .child(w::win_button("win-max", Ico::Square, "Maximize", false).on_click(|_, window, _| crate::winctl::toggle_maximize(window)))
            .child(w::win_button("win-close", Ico::X, "Close", true).on_click(|_, window, cx| crate::close_window(window, cx)))))
    }
}

#[cfg(test)]
mod tests {
    use super::{access_meter, flash_line, step_widths, TopFit};

    #[test]
    fn a_collaborators_access_meter() {
        const H: i64 = 3_600_000;
        let now = 1_766_000_000_000;
        // A week's access, a day of it gone, no token limit: the tick at a seventh, the track empty, the time left.
        let c = serde_json::json!({ "expiresAt": now + 6 * 24 * H, "invitations": [{ "createdAt": now - 24 * H, "expiresAt": now + 6 * 24 * H }], "usage": { "used": 0, "limit": 0 } });
        let (m, empty, sentence) = access_meter(&c, now);
        assert!(empty && m.known && m.reset == "6d 0h left", "{:?}", m.reset);
        assert_eq!(m.gone.map(|g| g.round()), Some(14.));
        assert!(sentence.starts_with("Access: 14% of your time used, ends ") && sentence.ends_with(". No token limit"), "{sentence}");
        // A limit, a third spent; the soonest of two invitations counts.
        let c = serde_json::json!({ "invitations": [{ "createdAt": now - H, "expiresAt": now + 9 * H }, { "createdAt": now - H, "expiresAt": now + 99 * H }], "usage": { "used": 40_000, "limit": 120_000 } });
        let (m, empty, sentence) = access_meter(&c, now);
        assert!(!empty && m.used == 33. && m.reset.ends_with(" left"));
        assert!(sentence.ends_with("Tokens: 40k of 120k (33%)"), "{sentence}");
        // Nothing known of it: the meter alone, its words "Access".
        assert_eq!(access_meter(&serde_json::Value::Null, now).2, "Access. No token limit");
    }

    #[test]
    fn a_messages_first_line() {
        assert_eq!(flash_line(&serde_json::json!({ "title": "Build done\nall green", "text": "x" })).as_deref(), Some("Build done"));
        assert_eq!(flash_line(&serde_json::json!({ "title": " ", "text": "  The deploy failed  \r\nsee logs" })).as_deref(), Some("The deploy failed"));
        assert_eq!(flash_line(&serde_json::json!({ "text": "" })), None);
    }

    #[test]
    fn the_fold_steps_from_what_the_bar_needs() {
        // Only Telegram (step 5, 120) and the chips (step 1, 200) give anything back.
        let mut saves = [0.0; 7];
        saves[1] = 200.0;
        saves[5] = 120.0;
        assert_eq!(step_widths(1000.0, 0, &saves), vec![1000.0, 800.0, 800.0, 800.0, 800.0, 680.0, 680.0]);
        // At step 5 the same bar: the steps before put their room back.
        assert_eq!(step_widths(680.0, 5, &saves), vec![1000.0, 800.0, 800.0, 800.0, 800.0, 680.0, 680.0]);

        let mut f = TopFit::default();
        // Nothing before it is measured.
        assert!(!f.saves(5, 120.0));
        assert!(!f.saves(1, 200.0));
        assert_eq!(f.step(), 0);
        // Room for it all: no fold.
        assert!(!f.measured(1000.0, 1440.0));
        // A narrower window: the chips fold, and no further than needed.
        assert!(f.measured(1000.0, 900.0));
        assert_eq!(f.step(), 1);
        assert!(f.fold().chips && !f.fold().telegram);
        // Measured there as foreseen: it stays.
        assert!(!f.measured(800.0, 900.0));
        // Narrower still: through to Telegram.
        assert!(f.measured(800.0, 700.0));
        assert_eq!(f.step(), 5);
        // The same measurement again changes nothing.
        assert!(!f.measured(800.0, 700.0));
        // Wide again: everything back.
        assert!(f.measured(680.0, 1440.0));
        assert_eq!(f.step(), 0);
        // Too narrow for even the last step: the last step.
        assert!(f.measured(1000.0, 300.0));
        assert_eq!(f.step(), 6);
    }
}
