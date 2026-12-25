//! The GPUI patch (vendor/gpui/PATCH.md) holds: (a) a cached view that renders
//! again keeps its clean cached children; (b) a cached view that only moved
//! by whole pixels is replayed, not rendered, and renders once when it stops;
//! a resized one renders; (e) inside a wide clip, one coming into view and a
//! pan within the margin are replayed, and nothing outside the real clip is
//! hit. Runs on every OS in CI (`cargo test`).

use gpui::{deferred, div, point, prelude::*, px, rgb, size, Context, Entity, IntoElement, Modifiers, MouseButton, Pixels, Render, StyleRefinement, TestAppContext, VisualTestContext, Window};
use std::{cell::Cell, rc::Rc, time::Duration};

struct Leaf { renders: Rc<Cell<u32>> }
impl Render for Leaf {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        self.renders.set(self.renders.get() + 1);
        div().size_full().bg(rgb(0x336699)).child("leaf")
    }
}

/// A leaf with a mouse listener (its presses counted): a move it is
/// replayed through is followed by one render once still.
struct Pressed { renders: Rc<Cell<u32>>, presses: Rc<Cell<u32>> }
impl Render for Pressed {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        self.renders.set(self.renders.get() + 1);
        let p = self.presses.clone();
        div().size_full().bg(rgb(0x336699)).child("leaf").on_mouse_down(MouseButton::Left, move |_, _, _| p.set(p.get() + 1))
    }
}

/// Holds the leaf, cached, at `top`.
struct Mid { leaf: Entity<Pressed>, top: Pixels, wide: bool, renders: Rc<Cell<u32>> }
impl Render for Mid {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        self.renders.set(self.renders.get() + 1);
        div().relative().size_full().child(
            div().absolute().top(self.top).left(px(10.)).w(px(if self.wide { 160. } else { 100. })).h(px(40.))
                .child(self.leaf.clone().cached(StyleRefinement::default().size_full())),
        )
    }
}

struct Root { mid: Entity<Mid> }
impl Render for Root {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.mid.clone().cached(StyleRefinement::default().size_full()))
    }
}

fn draw(cx: &mut VisualTestContext) {
    cx.update(|window, cx| window.draw(cx).clear(cx));
}

#[gpui::test]
fn cached_views_keep_clean_children_and_replay_moves(cx: &mut TestAppContext) {
    let (leaf_n, mid_n) = (Rc::new(Cell::new(0)), Rc::new(Cell::new(0)));
    let (l, m) = (leaf_n.clone(), mid_n.clone());
    let (root, cx) = cx.add_window_view(move |_, cx| {
        let leaf = cx.new(|_| Pressed { renders: l, presses: Rc::default() });
        let mid = cx.new(|_| Mid { leaf, top: px(20.), wide: false, renders: m });
        Root { mid }
    });
    let mid = root.read_with(cx, |r, _| r.mid.clone());
    draw(cx);
    draw(cx);
    let (l0, m0) = (leaf_n.get(), mid_n.get());
    assert!(l0 >= 1 && m0 >= 1, "both drawn once at least");

    // (a) The middle view changes: it renders, its clean cached leaf doesn't.
    mid.update(cx, |_, cx| cx.notify());
    draw(cx);
    assert_eq!(mid_n.get(), m0 + 1, "the notified view renders");
    assert_eq!(leaf_n.get(), l0, "its clean cached child is replayed (patch a)");

    // (b) The leaf moves by whole pixels: replayed at the offset, not rendered.
    mid.update(cx, |m, cx| { m.top = px(60.); cx.notify(); });
    draw(cx);
    assert_eq!(leaf_n.get(), l0, "a cached view that only moved is replayed (patch b)");
    mid.update(cx, |m, cx| { m.top = px(90.); cx.notify(); });
    draw(cx);
    assert_eq!(leaf_n.get(), l0, "…while it keeps moving");

    // Once still, it renders once (what its listeners captured is current again).
    cx.executor().advance_clock(Duration::from_millis(200));
    cx.run_until_parked();
    draw(cx);
    assert_eq!(leaf_n.get(), l0 + 1, "it settles with one render");
    draw(cx);
    assert_eq!(leaf_n.get(), l0 + 1, "and is cached again after");

    // A view whose size changed renders (only a move is replayed).
    let l1 = leaf_n.get();
    mid.update(cx, |m, cx| { m.wide = true; cx.notify(); });
    draw(cx);
    assert_eq!(leaf_n.get(), l1 + 1, "a resized view renders");
}

/// Holds the leaf, cached, at `top` inside a 200 px clip (F241).
struct Clip { leaf: Entity<Leaf>, top: Pixels }
impl Render for Clip {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().relative().w(px(200.)).h(px(200.)).overflow_hidden().child(
            div().absolute().top(self.top).left(px(10.)).w(px(100.)).h(px(40.))
                .child(self.leaf.clone().cached(StyleRefinement::default().size_full())),
        )
    }
}
struct ClipRoot { clip: Entity<Clip> }
impl Render for ClipRoot {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.clip.clone().cached(StyleRefinement::default().size_full()))
    }
}

fn settle(cx: &mut VisualTestContext) {
    cx.executor().advance_clock(Duration::from_millis(200));
    cx.run_until_parked();
    draw(cx);
}

#[gpui::test]
fn partly_clipped_moves_replay_and_hidden_views_skip(cx: &mut TestAppContext) {
    let leaf_n = Rc::new(Cell::new(0));
    let l = leaf_n.clone();
    let (root, cx) = cx.add_window_view(move |_, cx| {
        let leaf = cx.new(|_| Leaf { renders: l });
        ClipRoot { clip: cx.new(|_| Clip { leaf, top: px(20.) }) }
    });
    let (clip, leaf) = root.read_with(cx, |r, cx| (r.clip.clone(), r.clip.read(cx).leaf.clone()));
    let at = |cx: &mut VisualTestContext, top: f32| { clip.update(cx, |c, cx| { c.top = px(top); cx.notify(); }); draw(cx); };
    draw(cx);
    draw(cx);
    let n = leaf_n.get();

    // Moving across the clip's edge, and further out: nothing new comes into
    // view, so it is replayed (patch b, F241).
    at(cx, 170.);
    assert_eq!(leaf_n.get(), n, "a move that crosses the clip's edge is replayed");
    at(cx, 180.);
    assert_eq!(leaf_n.get(), n, "…and one further out of it");
    // Back in: what the clip cut off must be drawn, so it renders.
    at(cx, 160.);
    assert_eq!(leaf_n.get(), n + 1, "a partly clipped view moving into view renders");
    settle(cx);
    let n = leaf_n.get();

    // Wholly outside its clip: neither rendered nor painted, even when it changes.
    at(cx, 300.);
    assert_eq!(leaf_n.get(), n, "a view moved out of its clip isn't rendered");
    leaf.update(cx, |_, cx| cx.notify());
    draw(cx);
    at(cx, 320.);
    assert_eq!(leaf_n.get(), n, "…nor when it changes or moves while outside");
    settle(cx);
    assert_eq!(leaf_n.get(), n, "…nor when the moves settle");
    // In view again, it renders.
    at(cx, 20.);
    assert_eq!(leaf_n.get(), n + 1, "it renders once in view again");
    draw(cx);
    assert_eq!(leaf_n.get(), n + 1, "and is cached again after");
}

/// Overlapping quads and shadows in a cached leaf, and a quad of its parent's
/// over it: the draw order decides how they batch.
struct Stack { renders: Rc<Cell<u32>> }
impl Render for Stack {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        self.renders.set(self.renders.get() + 1);
        div().relative().size_full().bg(rgb(0x202020))
            .child(div().absolute().top(px(5.)).left(px(5.)).w(px(60.)).h(px(30.)).bg(rgb(0x404040)).shadow_md())
            .child(div().absolute().top(px(10.)).left(px(10.)).w(px(30.)).h(px(10.)).bg(rgb(0x606060)))
            .child(div().absolute().top(px(70.)).left(px(70.)).w(px(10.)).h(px(10.)).bg(rgb(0x808080)).shadow_sm())
    }
}
struct StackParent { leaf: Entity<Stack>, top: Pixels, over: bool }
impl Render for StackParent {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().relative().size_full().bg(rgb(0x101010))
            .child(div().absolute().top(self.top).left(px(10.)).w(px(100.)).h(px(100.))
                .child(self.leaf.clone().cached(StyleRefinement::default().size_full())))
            .when(self.over, |d| d.child(div().absolute().top(px(0.)).left(px(0.)).w(px(300.)).h(px(300.)).bg(rgb(0xa0a0a0)).shadow_sm()))
    }
}
struct StackRoot { p: Entity<StackParent> }
impl Render for StackRoot {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.p.clone().cached(StyleRefinement::default().size_full()))
    }
}

/// (d) A replayed range keeps its draw orders, shifted: a frame that replays
/// a cached view (in place or moved) batches exactly as one that renders it.
#[gpui::test]
fn replayed_views_draw_in_the_same_order(cx: &mut TestAppContext) {
    let n = Rc::new(Cell::new(0));
    let l = n.clone();
    let (root, cx) = cx.add_window_view(move |_, cx| {
        let leaf = cx.new(|_| Stack { renders: l });
        StackRoot { p: cx.new(|_| StackParent { leaf, top: px(20.), over: true }) }
    });
    let (p, leaf) = root.read_with(cx, |r, cx| (r.p.clone(), r.p.read(cx).leaf.clone()));
    // The change, the draw and the read in one update: a test window draws
    // when an update's effects are flushed, so a draw between them would be
    // a replay of the frame to compare with.
    let frame = |cx: &mut VisualTestContext, top: f32, over: bool, leaf_too: bool| {
        let (p, leaf) = (p.clone(), leaf.clone());
        cx.update(move |window, cx| {
            p.update(cx, |p, cx| { p.top = px(top); p.over = over; cx.notify(); });
            if leaf_too { leaf.update(cx, |_, cx| cx.notify()); }
            window.draw(cx).clear(cx);
            window.crundi_scene_batches()
        })
    };
    for over in [true, false] {
        let r0 = n.get();
        let fresh = frame(cx, 20., over, true);
        assert_eq!(n.get(), r0 + 1, "the leaf renders");
        assert!(fresh.len() >= 3, "kinds interleave by order: {fresh:?}");
        // In place: the parent renders, the leaf is replayed.
        assert_eq!(frame(cx, 20., over, false), fresh, "a replay batches as the render did (over: {over})");
        // Moved: replayed at an offset (patch b), the same batches.
        assert_eq!(frame(cx, 31., over, false), fresh, "a moved replay batches as the render did (over: {over})");
        // And again (orders shifted from shifted orders).
        assert_eq!(frame(cx, 40., over, false), fresh, "a second moved replay batches the same (over: {over})");
        assert_eq!(n.get(), r0 + 1, "the leaf was replayed each time");
        settle(cx);
    }
}

/// (e) Holds a pressable leaf, cached, at `top` inside a 200 px wide clip
/// recorded 150 px past it on each side.
struct Wide { leaf: Entity<Pressed>, top: Pixels }
impl Render for Wide {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().relative().w(px(200.)).h(px(200.)).overflow_hidden().wide_clip(size(px(150.), px(150.))).child(
            div().absolute().top(self.top).left(px(10.)).w(px(100.)).h(px(40.))
                .child(self.leaf.clone().cached(StyleRefinement::default().size_full())),
        )
    }
}
struct WideRoot { wide: Entity<Wide> }
impl Render for WideRoot {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.wide.clone().cached(StyleRefinement::default().size_full()))
    }
}

/// (e) In a wide clip a view coming into view across the clip's edge is
/// replayed (its last scene holds what was cut off), and a press lands on it
/// only where the clip shows it, before and after a replay moves it.
#[gpui::test]
fn wide_clip_replays_entering_views_and_cuts_hits(cx: &mut TestAppContext) {
    let (n, hits) = (Rc::new(Cell::new(0)), Rc::new(Cell::new(0)));
    let (l, h) = (n.clone(), hits.clone());
    let (root, cx) = cx.add_window_view(move |_, cx| {
        let leaf = cx.new(|_| Pressed { renders: l, presses: h });
        WideRoot { wide: cx.new(|_| Wide { leaf, top: px(20.) }) }
    });
    let wide = root.read_with(cx, |r, _| r.wide.clone());
    let at = |cx: &mut VisualTestContext, top: f32| { wide.update(cx, |c, cx| { c.top = px(top); cx.notify(); }); draw(cx); };
    let press = |cx: &mut VisualTestContext, y: f32| { cx.simulate_mouse_down(point(px(50.), px(y)), MouseButton::Left, Modifiers::default()); cx.simulate_mouse_up(point(px(50.), px(y)), MouseButton::Left, Modifiers::default()); };
    draw(cx);
    draw(cx);
    let r = n.get();

    // Out across the edge, then back in: both replayed.
    at(cx, 170.);
    at(cx, 180.);
    assert_eq!(n.get(), r, "a move out across a wide clip's edge is replayed");
    let h0 = hits.get();
    press(cx, 205.);
    assert_eq!(hits.get(), h0, "a press on the leaf outside the clip finds nothing");
    press(cx, 190.);
    assert_eq!(hits.get(), h0 + 1, "a press on the leaf inside the clip lands");
    at(cx, 160.);
    assert_eq!(n.get(), r, "a view coming into view across a wide clip's edge is replayed (patch e)");
    at(cx, 100.);
    assert_eq!(n.get(), r, "…and wholly in view");
    // What came into view is pressed where it now is (the hitbox cut again).
    press(cx, 135.);
    assert_eq!(hits.get(), h0 + 2, "a press on what came into view lands");
    press(cx, 150.);
    assert_eq!(hits.get(), h0 + 2, "…and one past the leaf doesn't");
    settle(cx);
    assert_eq!(n.get(), r + 1, "a view with a listener settles with one render");
    let r = n.get();

    // Wholly outside the real clip but inside the wider mask: still
    // recorded (skipped only past the margin, F213), so back in view it is
    // replayed, and pressed where it shows.
    at(cx, 260.);
    assert_eq!(n.get(), r, "a view wholly outside the real clip isn't rendered");
    press(cx, 270.);
    assert_eq!(hits.get(), h0 + 2, "…nor pressed");
    at(cx, 190.);
    assert_eq!(n.get(), r, "back from the margin, it is replayed (it was recorded there)");
    press(cx, 195.);
    assert_eq!(hits.get(), h0 + 3, "…and pressed where the clip shows it");
    at(cx, 150.);
    assert_eq!(n.get(), r, "…and replayed as it moves on");
}

/// (e) A big content view panned inside a 300x200 wide clip recorded 100 px
/// past it: its quads, drawn whole (no cull), 100 px apart.
struct Board { renders: Rc<Cell<u32>> }
impl Render for Board {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        self.renders.set(self.renders.get() + 1);
        let mut d = div().relative().size_full();
        for i in 0..10 { for j in 0..10 {
            d = d.child(div().absolute().left(px(i as f32 * 100. + 10.)).top(px(j as f32 * 100. + 10.)).w(px(60.)).h(px(30.)).bg(rgb(0x404040 + (i * 10 + j) as u32)));
        } }
        d
    }
}
struct Pan { board: Entity<Board>, x: f32, y: f32 }
impl Render for Pan {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().relative().w(px(300.)).h(px(200.)).overflow_hidden().wide_clip(size(px(100.), px(100.)))
            .child(self.board.clone().cached(StyleRefinement::default().absolute().left(px(-self.x)).top(px(-self.y)).w(px(1000.)).h(px(1000.))))
    }
}
struct PanRoot { pan: Entity<Pan> }
impl Render for PanRoot {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.pan.clone().cached(StyleRefinement::default().size_full()))
    }
}

/// (e) A pan within the wide clip's margin is replayed, and draws what a
/// render there draws; one past the margin renders.
#[gpui::test]
fn wide_clip_replays_a_pan_within_its_margin(cx: &mut TestAppContext) {
    let n = Rc::new(Cell::new(0));
    let l = n.clone();
    let (root, cx) = cx.add_window_view(move |_, cx| {
        let board = cx.new(|_| Board { renders: l });
        PanRoot { pan: cx.new(|_| Pan { board, x: 200., y: 200. }) }
    });
    let (pan, board) = root.read_with(cx, |r, cx| (r.pan.clone(), r.pan.read(cx).board.clone()));
    let frame = |cx: &mut VisualTestContext, x: f32, y: f32, render: bool| {
        let (pan, board) = (pan.clone(), board.clone());
        cx.update(move |window, cx| {
            pan.update(cx, |p, cx| { p.x = x; p.y = y; cx.notify(); });
            if render { board.update(cx, |_, cx| cx.notify()); }
            window.draw(cx).clear(cx);
            window.crundi_scene_batches()
        })
    };
    frame(cx, 200., 200., false);
    frame(cx, 200., 200., false);
    let r = n.get();
    let a = frame(cx, 240., 230., false);
    let b = frame(cx, 280., 270., false);
    assert_eq!(n.get(), r, "a pan within the margin is replayed (patch e)");
    let fresh = frame(cx, 280., 270., true);
    assert_eq!(n.get(), r + 1, "(a render at the same place)");
    assert_eq!(b, fresh, "the replayed pan draws what a render there draws");
    assert!(!a.is_empty());
    // From the render at 280,270: 90 px (within), then 60 more (past the margin).
    frame(cx, 190., 270., false);
    assert_eq!(n.get(), r + 1, "within the margin of where it last rendered: replayed");
    frame(cx, 130., 270., false);
    assert_eq!(n.get(), r + 2, "past it: rendered");
}

/// (e) A cached pane holding two cached leaves side by side, 300 px apart.
struct TwoLeaves { a: Entity<Leaf>, b: Entity<Leaf> }
impl Render for TwoLeaves {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().relative().size_full()
            .child(div().absolute().left(px(0.)).top(px(0.)).w(px(100.)).h(px(40.)).child(self.a.clone().cached(StyleRefinement::default().size_full())))
            .child(div().absolute().left(px(300.)).top(px(0.)).w(px(100.)).h(px(40.)).child(self.b.clone().cached(StyleRefinement::default().size_full())))
    }
}
struct NestClip { pane: Entity<TwoLeaves>, left: Pixels }
impl Render for NestClip {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().relative().w(px(200.)).h(px(200.)).overflow_hidden().wide_clip(size(px(300.), px(0.))).child(
            div().absolute().top(px(20.)).left(self.left).w(px(400.)).h(px(40.))
                .child(self.pane.clone().cached(StyleRefinement::default().size_full())),
        )
    }
}
struct NestRoot { clip: Entity<NestClip> }
impl Render for NestRoot {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.clip.clone().cached(StyleRefinement::default().size_full()))
    }
}

/// (e) Inside a wide clip a cached child is skipped only wholly outside
/// what is recorded (the clip and its margin), F213: one outside the real
/// clip but in the margin is recorded, so it is replayed, not rendered, as
/// it comes into view (its parent stays whole). A child wholly past the
/// margin is skipped (nothing of it recorded) and renders once it is back.
#[gpui::test]
fn wide_clip_records_a_child_in_its_margin_and_skips_one_past_it(cx: &mut TestAppContext) {
    let (na, nb) = (Rc::new(Cell::new(0)), Rc::new(Cell::new(0)));
    let (a, b) = (na.clone(), nb.clone());
    let (root, cx) = cx.add_window_view(move |_, cx| {
        let a = cx.new(|_| Leaf { renders: a });
        let b = cx.new(|_| Leaf { renders: b });
        let pane = cx.new(|_| TwoLeaves { a, b });
        NestRoot { clip: cx.new(|_| NestClip { pane, left: px(0.) }) }
    });
    let (clip, pane) = root.read_with(cx, |r, cx| (r.clip.clone(), r.clip.read(cx).pane.clone()));
    let at = |cx: &mut VisualTestContext, left: f32| { clip.update(cx, |c, cx| { c.left = px(left); cx.notify(); }); draw(cx); };
    draw(cx);
    draw(cx);
    let b0 = nb.get();
    // The second leaf (280..380) is outside the 200 px clip, in its 300 px
    // margin: while the pane renders there, it is recorded (drawn cut).
    at(cx, -20.);
    pane.update(cx, |_, cx| cx.notify());
    draw(cx);
    assert_eq!(nb.get(), b0, "a clean leaf in the margin is reused as its pane renders");
    // Moved so it comes into view (130..230): replayed, not drawn again.
    at(cx, -170.);
    assert_eq!(nb.get(), b0, "a leaf recorded in the margin comes into view replayed (F213)");
    at(cx, -150.);
    assert_eq!(nb.get(), b0, "…and is replayed as it moves on");
    // Past the margin (the pane at 700..1100, the mask -300..500): skipped.
    at(cx, 700.);
    // Back in view: drawn, not left out.
    at(cx, -170.);
    assert_eq!(nb.get(), b0 + 1, "a leaf skipped past the margin renders once back in view");
    at(cx, -150.);
    assert_eq!(nb.get(), b0 + 1, "…then it is replayed as it moves on");
}

/// A pane that clips its own body, the leaf in it taller than the body (a
/// chat's log scrolled inside its pane).
struct ClipPane { leaf: Entity<Leaf>, renders: Rc<Cell<u32>> }
impl Render for ClipPane {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        self.renders.set(self.renders.get() + 1);
        div().relative().size_full().overflow_hidden()
            .child(div().absolute().left(px(0.)).top(px(-20.)).w(px(100.)).h(px(80.)).child(self.leaf.clone().cached(StyleRefinement::default().size_full())))
    }
}
struct EnterClip { pane: Entity<ClipPane>, left: Pixels }
impl Render for EnterClip {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().relative().w(px(200.)).h(px(200.)).overflow_hidden().wide_clip(size(px(300.), px(0.))).child(
            div().absolute().top(px(20.)).left(self.left).w(px(100.)).h(px(40.))
                .child(self.pane.clone().cached(StyleRefinement::default().size_full())),
        )
    }
}
struct EnterRoot { clip: Entity<EnterClip> }
impl Render for EnterRoot {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.clip.clone().cached(StyleRefinement::default().size_full()))
    }
}

/// (e) F213: a pane drawn in a wide clip's margin whose own clip cuts the
/// cached view inside it (its log, scrolled) is whole all the same: coming
/// into view across the clip's edge it is replayed, not drawn again.
#[gpui::test]
fn wide_clip_replays_an_entering_pane_that_clips_its_own_child(cx: &mut TestAppContext) {
    let (np, nl) = (Rc::new(Cell::new(0)), Rc::new(Cell::new(0)));
    let (p, l) = (np.clone(), nl.clone());
    let (root, cx) = cx.add_window_view(move |_, cx| {
        let leaf = cx.new(|_| Leaf { renders: l });
        let pane = cx.new(|_| ClipPane { leaf, renders: p });
        EnterRoot { clip: cx.new(|_| EnterClip { pane, left: px(-250.) }) }
    });
    let (clip, pane) = root.read_with(cx, |r, cx| (r.clip.clone(), r.clip.read(cx).pane.clone()));
    let at = |cx: &mut VisualTestContext, left: f32| { clip.update(cx, |c, cx| { c.left = px(left); cx.notify(); }); draw(cx); };
    draw(cx);
    draw(cx);
    // In the margin (-250..-150, the real clip 0..200): drawn there.
    pane.update(cx, |_, cx| cx.notify());
    draw(cx);
    let (p0, l0) = (np.get(), nl.get());
    for left in [-60., -40., -20., 0.] {
        at(cx, left);
        assert_eq!((np.get(), nl.get()), (p0, l0), "the pane entering at {left} is replayed, its clipped leaf too (F213)");
    }
}

// ─── Downstream checks of patch (a) (the Manager's, F247's step) ───

/// A parent that makes its child (a cached view) the first time it renders.
struct Maker { child: Option<Entity<Leaf>>, renders: Rc<Cell<u32>>, child_renders: Rc<Cell<u32>> }
impl Render for Maker {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        self.renders.set(self.renders.get() + 1);
        let n = self.child_renders.clone();
        let child = self.child.get_or_insert_with(|| cx.new(|_| Leaf { renders: n })).clone();
        div().size_full().child(child.cached(StyleRefinement::default().size_full()))
    }
}
struct MakerRoot { maker: Entity<Maker> }
impl Render for MakerRoot {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.maker.clone().cached(StyleRefinement::default().size_full()))
    }
}

/// (a) radiosilence/koan#2031: a child made by its parent with `cx.new`,
/// reused while the parent renders again (and while the root renders around
/// both, reused whole), still wakes the window when it notifies: its notify
/// draws a frame that renders it, with no other input.
#[gpui::test]
fn a_child_made_in_render_and_reused_still_wakes_the_window(cx: &mut TestAppContext) {
    let (pn, cn) = (Rc::new(Cell::new(0)), Rc::new(Cell::new(0)));
    let (p, c) = (pn.clone(), cn.clone());
    let (root, cx) = cx.add_window_view(move |_, cx| MakerRoot { maker: cx.new(|_| Maker { child: None, renders: p, child_renders: c }) });
    let maker = root.read_with(cx, |r, _| r.maker.clone());
    draw(cx);
    draw(cx);
    let child = maker.read_with(cx, |m, _| m.child.clone().expect("made"));
    // The parent renders again: the clean child is reused.
    let c0 = cn.get();
    maker.update(cx, |_, cx| cx.notify());
    draw(cx);
    assert_eq!(cn.get(), c0, "the clean child is reused while its parent renders");
    // The root renders again: the parent (and the child in it) reused whole.
    root.update(cx, |_, cx| cx.notify());
    draw(cx);
    draw(cx);
    assert_eq!(cn.get(), c0, "…and while the root renders around them");
    // The child notifies: the window draws on its own, and the child renders.
    child.update(cx, |_, cx| cx.notify());
    cx.run_until_parked();
    assert_eq!(cn.get(), c0 + 1, "a reused child's notify reaches the window (it draws, the child renders)");
    // And again, after one more reuse.
    maker.update(cx, |_, cx| cx.notify());
    cx.run_until_parked();
    let c1 = cn.get();
    child.update(cx, |_, cx| cx.notify());
    cx.run_until_parked();
    assert_eq!(cn.get(), c1 + 1, "…every time");
}

/// A cached leaf under a parent that may be `invisible()`.
struct Hider { leaf: Entity<Leaf>, hidden: bool }
impl Render for Hider {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().relative().size_full().bg(rgb(0x101010)).child(
            div().absolute().top(px(10.)).left(px(10.)).w(px(100.)).h(px(40.)).when(self.hidden, |d| d.invisible())
                .child(self.leaf.clone().cached(StyleRefinement::default().size_full())),
        )
    }
}
struct HiderRoot { hider: Entity<Hider> }
impl Render for HiderRoot {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.hider.clone().cached(StyleRefinement::default().size_full()))
    }
}

/// (a) MaestrIA-rs#52: a cached view under an `invisible()` parent is
/// prepainted but not painted. Its parent rendering again or reused whole
/// while it is hidden, then shown again: no panic (`reuse_layouts`), and it
/// draws what a render draws (nothing stale).
#[gpui::test]
fn a_cached_view_under_an_invisible_parent(cx: &mut TestAppContext) {
    let n = Rc::new(Cell::new(0));
    let l = n.clone();
    let (root, cx) = cx.add_window_view(move |_, cx| { let leaf = cx.new(|_| Leaf { renders: l }); HiderRoot { hider: cx.new(|_| Hider { leaf, hidden: false }) } });
    let (hider, leaf) = root.read_with(cx, |r, cx| (r.hider.clone(), r.hider.read(cx).leaf.clone()));
    let frame = |cx: &mut VisualTestContext, f: &dyn Fn(&mut gpui::App)| {
        cx.update(|window, cx| { f(cx); window.draw(cx).clear(cx); window.crundi_scene_batches() })
    };
    draw(cx);
    let shown = frame(cx, &|_| {});
    // Hidden: the parent renders; then it is reused whole (the root renders)
    // and renders again, a few frames each, the leaf changing meanwhile.
    let h = hider.clone();
    frame(cx, &move |cx| h.update(cx, |h, cx| { h.hidden = true; cx.notify(); }));
    let r = root.clone();
    for _ in 0..3 { frame(cx, &|cx| r.update(cx, |_, cx| cx.notify())); }
    let h = hider.clone();
    frame(cx, &move |cx| h.update(cx, |_, cx| cx.notify()));
    let lf = leaf.clone();
    frame(cx, &move |cx| lf.update(cx, |_, cx| cx.notify()));
    for _ in 0..2 { frame(cx, &|cx| r.update(cx, |_, cx| cx.notify())); }
    // Shown again: it draws as before.
    let h = hider.clone();
    let back = frame(cx, &move |cx| h.update(cx, |h, cx| { h.hidden = false; cx.notify(); }));
    assert_eq!(back, shown, "shown again, it draws what it drew");
    let again = frame(cx, &|cx| r.update(cx, |_, cx| cx.notify()));
    assert_eq!(again, shown, "…and replayed after");
    let lf = leaf.clone();
    let fresh = frame(cx, &move |cx| lf.update(cx, |_, cx| cx.notify()));
    assert_eq!(fresh, shown, "…as a render of it does");
}

/// A cached view drawn `deferred` inside a cached ancestor.
struct Holder { leaf: Entity<Leaf>, renders: Rc<Cell<u32>> }
impl Render for Holder {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        self.renders.set(self.renders.get() + 1);
        div().relative().size_full().bg(rgb(0x101010)).child(
            div().absolute().top(px(10.)).left(px(10.)).w(px(100.)).h(px(40.))
                .child(deferred(div().size_full().child(self.leaf.clone().cached(StyleRefinement::default().size_full())))),
        )
    }
}
struct HolderRoot { holder: Entity<Holder>, top: Pixels }
impl Render for HolderRoot {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().relative().size_full().child(
            div().absolute().top(self.top).left(px(0.)).w(px(300.)).h(px(200.))
                .child(self.holder.clone().cached(StyleRefinement::default().size_full())),
        )
    }
}

/// (a) MaestrIA-rs#52: a `deferred` cached view carried by a cached ancestor
/// that is reused whole (and moved, which (b) renders rather than replays:
/// a deferred draw is placed in window coordinates). No panic, nothing
/// stale.
#[gpui::test]
fn a_deferred_cached_view_in_a_reused_ancestor(cx: &mut TestAppContext) {
    let (n, hn) = (Rc::new(Cell::new(0)), Rc::new(Cell::new(0)));
    let (l, h) = (n.clone(), hn.clone());
    let (root, cx) = cx.add_window_view(move |_, cx| { let leaf = cx.new(|_| Leaf { renders: l }); HolderRoot { holder: cx.new(|_| Holder { leaf, renders: h }), top: px(0.) } });
    let (holder, leaf) = root.read_with(cx, |r, cx| (r.holder.clone(), r.holder.read(cx).leaf.clone()));
    let frame = |cx: &mut VisualTestContext, f: &dyn Fn(&mut gpui::App)| {
        cx.update(|window, cx| { f(cx); window.draw(cx).clear(cx); window.crundi_scene_batches() })
    };
    draw(cx);
    let r = root.clone();
    let first = frame(cx, &|cx| r.update(cx, |_, cx| cx.notify()));
    // Reused whole a few times (the root renders around it).
    for _ in 0..3 { assert_eq!(frame(cx, &|cx| r.update(cx, |_, cx| cx.notify())), first, "reused whole, it draws the same"); }
    // The leaf in the deferred draw changes while the ancestor is reused.
    let lf = leaf.clone();
    let l0 = n.get();
    assert_eq!(frame(cx, &move |cx| lf.update(cx, |_, cx| cx.notify())), first, "the deferred leaf renders, the same");
    assert_eq!(n.get(), l0 + 1, "(it rendered)");
    for _ in 0..2 { assert_eq!(frame(cx, &|cx| r.update(cx, |_, cx| cx.notify())), first); }
    // The ancestor renders again around its clean deferred leaf.
    let hd = holder.clone();
    assert_eq!(frame(cx, &move |cx| hd.update(cx, |_, cx| cx.notify())), first, "the ancestor renders around it");
    for _ in 0..2 { assert_eq!(frame(cx, &|cx| r.update(cx, |_, cx| cx.notify())), first); }
    // Moved: the ancestor renders (a deferred draw isn't replayed moved).
    let h0 = hn.get();
    let r2 = root.clone();
    frame(cx, &move |cx| r2.update(cx, |r, cx| { r.top = px(30.); cx.notify(); }));
    assert_eq!(hn.get(), h0 + 1, "moved, the ancestor with a deferred draw renders");
    let r3 = root.clone();
    assert_eq!(frame(cx, &move |cx| r3.update(cx, |r, cx| { r.top = px(0.); cx.notify(); })), first, "and back, it draws as before");
    for _ in 0..2 { assert_eq!(frame(cx, &|cx| r.update(cx, |_, cx| cx.notify())), first); }
}

/// (e) A clip that becomes a wide clip and back (the workbench grid while a
/// pane is moved) around a cached leaf wholly in view.
struct Toggle { leaf: Entity<Pressed>, wide: bool }
impl Render for Toggle {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().relative().w(px(200.)).h(px(200.)).overflow_hidden().when(self.wide, |d| d.wide_clip(size(px(200.), px(0.)))).child(
            div().absolute().top(px(20.)).left(px(10.)).w(px(100.)).h(px(40.))
                .child(self.leaf.clone().cached(StyleRefinement::default().size_full())),
        )
    }
}
struct ToggleRoot { t: Entity<Toggle> }
impl Render for ToggleRoot {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.t.clone().cached(StyleRefinement::default().size_full()))
    }
}

/// (e) A leaf wholly in view isn't drawn again when its clip becomes a wide
/// clip or a plain one again (it draws the same), and is still pressed.
#[gpui::test]
fn a_clip_turning_wide_keeps_views_in_view_cached(cx: &mut TestAppContext) {
    let (n, hits) = (Rc::new(Cell::new(0)), Rc::new(Cell::new(0)));
    let (l, h) = (n.clone(), hits.clone());
    let (root, cx) = cx.add_window_view(move |_, cx| { let leaf = cx.new(|_| Pressed { renders: l, presses: h }); ToggleRoot { t: cx.new(|_| Toggle { leaf, wide: false }) } });
    let t = root.read_with(cx, |r, _| r.t.clone());
    draw(cx);
    draw(cx);
    let r = n.get();
    for wide in [true, false, true] {
        t.update(cx, |t, cx| { t.wide = wide; cx.notify(); });
        draw(cx);
        assert_eq!(n.get(), r, "the leaf is reused as its clip turns wide: {wide}");
    }
    let h0 = hits.get();
    cx.simulate_mouse_down(point(px(50.), px(40.)), MouseButton::Left, Modifiers::default());
    cx.simulate_mouse_up(point(px(50.), px(40.)), MouseButton::Left, Modifiers::default());
    assert_eq!(hits.get(), h0 + 1, "…and pressed as before");
}

// ─── T1: a touchpad glides only after a real flick (gpui::crundi_flick) ───

/// Steps every `every` ms, oldest first, each (dx, dy): (age before the last, dx, dy).
fn timed(every: f32, deltas: &[(f32, f32)]) -> Vec<(f32, f32, f32)> {
    let n = deltas.len();
    deltas.iter().enumerate().map(|(i, &(x, y))| ((n - 1 - i) as f32 * every, x, y)).collect()
}

#[test]
fn a_flick_glides() {
    // A flick: a short burst still fast (and speeding up) at lift-off.
    let v = gpui::crundi_flick(&timed(10., &[(0., 4.), (0., 10.), (0., 18.), (0., 24.), (0., 26.)])).expect("a flick glides");
    assert!(v.1 > 1000. && v.0.abs() < 1., "{v:?}");
    // Sideways too.
    assert!(gpui::crundi_flick(&timed(12., &[(-12., 1.), (-15., 0.), (-16., -1.), (-18., 0.)])).is_some_and(|v| v.0 < -500.));
}

#[test]
fn no_glide_after_scroll_hold_slow_drag_slip_or_wobble() {
    // Scrolled fast, held still (a 200 ms pause), then lifted with a slip.
    let mut hold = timed(10., &[(0., 20.), (0., 22.), (0., 21.), (0., 20.)]);
    for s in hold.iter_mut() { s.0 += 210.; }
    hold.extend([(10., 0., 1.), (0., 0., 2.)]);
    assert_eq!(gpui::crundi_flick(&hold), None, "scroll, hold, lift");
    // Scrolled fast, slowing to a stop under the finger (no pause in events).
    assert_eq!(gpui::crundi_flick(&timed(10., &[(0., 20.), (0., 18.), (0., 12.), (0., 5.), (0., 2.), (0., 1.)])), None, "slowing into a hold");
    // A rest reported at the end (zero deltas) zeroes it.
    assert_eq!(gpui::crundi_flick(&timed(10., &[(0., 20.), (0., 22.), (0., 21.), (0., 0.)])), None, "a rest at the end");
    // A slow drag: 1 px every 12 ms (~80 px/s).
    assert_eq!(gpui::crundi_flick(&timed(12., &[(0., 1.); 12])), None, "slow drag");
    // A lift-off's micro-slip: 1-3 px.
    assert_eq!(gpui::crundi_flick(&timed(8., &[(0., 1.), (0., 2.), (0., 3.)])), None, "slip on lift");
    assert_eq!(gpui::crundi_flick(&timed(8., &[(1., 0.), (0., 2.)])), None, "two-step slip");
    // A wobble: back and forth, fast but going nowhere.
    assert_eq!(gpui::crundi_flick(&timed(10., &[(0., 15.), (0., -14.), (0., 16.), (0., -15.), (0., 14.)])), None, "wobble");
    // Nothing at all.
    assert_eq!(gpui::crundi_flick(&[]), None);
}

// ─── T8: a cached pane scrolled sideways and down through its range never panics ───

struct Strip { panes: Vec<Entity<Leaf>>, scroll: gpui::ScrollHandle }
impl Render for Strip {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let mut row = div().flex().w(px(4. * 300.)).h(px(600.));
        for p in &self.panes { row = row.child(div().w(px(300.)).h(px(600.)).child(p.clone().cached(StyleRefinement::default().size_full()))); }
        div().id("strip").size_full().overflow_scroll().track_scroll(&self.scroll).child(row)
    }
}

#[gpui::test]
fn cached_panes_scrolled_through_their_range_never_panic(cx: &mut TestAppContext) {
    let n = Rc::new(Cell::new(0));
    let (root, cx) = cx.add_window_view(move |_, cx| {
        let panes = (0..4).map(|_| cx.new(|_| Leaf { renders: n.clone() })).collect();
        Strip { panes, scroll: gpui::ScrollHandle::new() }
    });
    let sc = root.read_with(cx, |r, _| r.scroll.clone());
    draw(cx);
    for round in 0..4 {
        for i in 0..=40 {
            let f = if round % 2 == 0 { i as f32 / 40. } else { 1. - i as f32 / 40. };
            let max = sc.max_offset();
            sc.set_offset(point(-max.x * f, -max.y * (1. - f)));
            // A pane changes now and then (its range is laid down afresh).
            if i % 7 == 0 { root.update(cx, |r, cx| r.panes[i % 4].update(cx, |_, cx| cx.notify())); }
            root.update(cx, |_, cx| cx.notify());
            draw(cx);
        }
        settle(cx);
    }
}

// ─── T11: a floating layer on top owns every scroll over it ───

/// A tall list behind (the chat) and, over it, a popover (occluding, as
/// cru-panel and every menu panel) with its own scrolling list and padding.
struct Under { back: gpui::ScrollHandle, pop: gpui::ScrollHandle }
impl Render for Under {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let rows = |n: usize| div().flex().flex_col().children((0..n).map(|i| div().h(px(20.)).child(format!("row {i}"))));
        div().relative().size_full()
            .child(div().id("back").absolute().top_0().left_0().w(px(400.)).h(px(400.)).overflow_y_scroll().track_scroll(&self.back).child(rows(200)))
            .child(div().id("pop").occlude().absolute().top(px(50.)).left(px(100.)).w(px(200.)).h(px(200.)).p(px(30.))
                .child(div().id("pop-list").size_full().overflow_y_scroll().track_scroll(&self.pop).child(rows(30))))
    }
}

#[gpui::test]
fn a_layer_on_top_owns_every_scroll_over_it(cx: &mut TestAppContext) {
    let (root, cx) = cx.add_window_view(|_, _| Under { back: gpui::ScrollHandle::new(), pop: gpui::ScrollHandle::new() });
    let (back, pop) = root.read_with(cx, |r, _| (r.back.clone(), r.pop.clone()));
    back.set_offset(point(px(0.), px(-500.)));
    draw(cx);
    let wheel = |cx: &mut VisualTestContext, x: f32, y: f32, dy: f32| {
        cx.simulate_event(gpui::ScrollEvent { position: point(px(x), px(y)), delta: gpui::ScrollDelta::Pixels(point(px(0.), px(dy))), ..Default::default() });
        draw(cx);
    };
    let b0 = back.offset();
    // Over the popover's list, mid-range: the list scrolls, the chat stays.
    wheel(cx, 200., 150., -60.);
    assert!(pop.offset().y < px(0.), "the popover's list scrolls");
    assert_eq!(back.offset(), b0, "mid-range: the chat behind stays");
    // At the list's ends, both ways.
    for _ in 0..20 { wheel(cx, 200., 150., -100.); }
    assert_eq!(back.offset(), b0, "at the bottom end: the chat behind stays");
    for _ in 0..20 { wheel(cx, 200., 150., 100.); }
    assert_eq!(pop.offset().y, px(0.));
    assert_eq!(back.offset(), b0, "at the top end: the chat behind stays");
    // Over its padding.
    wheel(cx, 110., 60., -80.);
    wheel(cx, 110., 60., 80.);
    assert_eq!(back.offset(), b0, "over the padding: the chat behind stays");
    // Beside the popover the chat scrolls as before.
    wheel(cx, 50., 300., -40.);
    assert!(back.offset().y < b0.y, "beside it the chat scrolls");
}

/// (i) A list whose item asks to be revealed lays its items out again in the
/// same frame (`Window::transact`); the first try's a11y nodes go back with
/// it, so each row is in the tree once (it was a duplicate-id assert:
/// kanban's text box in a new card, round 3).
struct Rows { list: gpui::ListState, asked: Rc<Cell<bool>> }
impl Render for Rows {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let asked = self.asked.clone();
        div().id("rows").role(gpui::Role::List).aria_label("rows").w(px(300.)).h(px(190.)).child(gpui::list(self.list.clone(), move |ix, _, _| {
            let asked = asked.clone();
            div().id(("row", ix)).role(gpui::Role::ListItem).aria_label(format!("{ix}")).h(px(20.)).child(format!("row {ix}"))
                .when(ix == 9, |d| d.child(gpui::canvas(move |b, window, _| if !asked.replace(true) { window.request_autoscroll(gpui::Bounds::new(b.origin + point(px(0.), px(200.)), b.size)) }, |_, _, _, _| {}).size_full()))
                .into_any_element()
        }).size_full())
    }
}

#[gpui::test]
fn a_list_laid_out_again_puts_each_row_in_the_a11y_tree_once(cx: &mut TestAppContext) {
    let asked = Rc::new(Cell::new(false));
    let a = asked.clone();
    let (root, cx) = cx.add_window_view(move |_, _| Rows { list: gpui::ListState::new(40, gpui::ListAlignment::Top, px(0.)), asked: a });
    // The window's first frame came before a11y: start the list again.
    cx.update(|window, _| window.crundi_a11y_on());
    root.read_with(cx, |r, _| r.list.reset(40));
    asked.set(false);
    draw(cx);
    assert!(asked.get(), "row 9 asked to be revealed");
    let json = cx.update(|window, _| window.debug_a11y_tree_json()).expect("an a11y tree");
    let tree: serde_json::Value = serde_json::from_str(&json).unwrap();
    let nodes = tree["nodes"].as_object().unwrap();
    assert_eq!(tree["frame"]["node_count"].as_u64().unwrap() as usize, nodes.len(), "no node twice");
    let list = nodes.values().find(|n| n["aria"]["label"] == "rows").expect("the list's node");
    let kids: Vec<&str> = list["children"].as_array().unwrap().iter().map(|k| k.as_str().unwrap()).collect();
    let mut once = kids.clone(); once.sort(); once.dedup();
    assert_eq!(once.len(), kids.len(), "each row once under the list");
    assert!(!kids.is_empty(), "the rows in view are there");
    let top = root.read_with(cx, |r, _| r.list.logical_scroll_top().item_ix);
    assert!(top >= 5, "scrolled past the first try's top rows: {top}");
    for k in &kids {
        // By its label: a node's element id is in the tree of debug builds only.
        let ix: usize = nodes[*k]["aria"]["label"].as_str().and_then(|t| t.parse().ok()).expect("a row's number");
        assert!(ix >= top, "a row of the first try stayed in the tree: {ix}");
    }
}

// ─── (j) a view's window listeners follow the window that draws it ───

type Log = Rc<std::cell::RefCell<Vec<(&'static str, gpui::WindowId)>>>;

/// Hears focus, blur, activation, bounds and visibility of "its" window,
/// and writes down what and from which.
struct Probe { handle: gpui::FocusHandle, _subs: Vec<gpui::Subscription> }
impl Probe {
    fn new(log: Log, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let handle = cx.focus_handle();
        let at = |w: &Window| w.window_handle().window_id();
        let (a, b, c, d, e) = (log.clone(), log.clone(), log.clone(), log.clone(), log);
        let _subs = vec![
            cx.on_focus(&handle, window, move |_, w, _| a.borrow_mut().push(("focus", at(w)))),
            cx.on_blur(&handle, window, move |_, w, _| b.borrow_mut().push(("blur", at(w)))),
            cx.observe_window_activation(window, move |_, w, _| c.borrow_mut().push(("activation", at(w)))),
            cx.observe_window_bounds(window, move |_, w, _| d.borrow_mut().push(("bounds", at(w)))),
            cx.observe_window_visibility(window, move |_, _, w, _| e.borrow_mut().push(("visibility", at(w)))),
        ];
        Probe { handle, _subs }
    }
}
impl Render for Probe {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().track_focus(&self.handle).child("probe")
    }
}

/// A window's root: draws `probe` if it has one, and only reads `peek`.
struct Host { probe: Option<Entity<Probe>>, peek: Option<Entity<Probe>> }
impl Render for Host {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        if let Some(p) = &self.peek { let _ = p.read(cx).handle.is_focused(window); }
        div().size_full().children(self.probe.clone())
    }
}

fn frame(cx: &mut TestAppContext, w: gpui::WindowHandle<Host>) {
    cx.update_window(w.into(), |_, window, cx| window.draw(cx).clear(cx)).unwrap();
}

/// Everything the probe heard since the last call, emptied.
fn heard(log: &Log) -> Vec<(&'static str, gpui::WindowId)> { std::mem::take(&mut *log.borrow_mut()) }

/// Each event of a window once: visibility (hidden and back), a resize,
/// and activation (this window, then the other one).
fn poke(cx: &mut TestAppContext, w: gpui::WindowHandle<Host>, other: Option<gpui::WindowHandle<Host>>) {
    cx.simulate_window_visibility_change(w.into(), gpui::WindowVisibility::Hidden);
    cx.simulate_window_visibility_change(w.into(), gpui::WindowVisibility::Visible);
    cx.simulate_window_resize(w.into(), size(px(640.), px(480.)));
    w.update(cx, |_, window, _| window.activate_window()).unwrap();
    cx.run_until_parked();
    if let Some(o) = other { o.update(cx, |_, window, _| window.activate_window()).unwrap(); cx.run_until_parked(); }
}

#[gpui::test]
fn j_a_moved_view_hears_the_window_that_draws_it(cx: &mut TestAppContext) {
    let log: Log = Rc::default();
    let w1 = cx.add_window(|_, _| Host { probe: None, peek: None });
    let w2 = cx.add_window(|_, _| Host { probe: None, peek: None });
    let (id1, id2) = (w1.window_id(), w2.window_id());
    let l = log.clone();
    let probe = w1.update(cx, |h, window, cx| {
        let p = cx.new(|cx| Probe::new(l, window, cx));
        h.probe = Some(p.clone());
        cx.notify();
        p
    }).unwrap();
    frame(cx, w1);
    frame(cx, w2);
    heard(&log);

    // Drawn in window 1: it hears 1, and nothing of 2.
    poke(cx, w2, None);
    assert!(heard(&log).iter().all(|(_, w)| *w == id1), "nothing of window 2 while drawn in 1");
    poke(cx, w1, Some(w2));
    let got = heard(&log);
    for what in ["visibility", "bounds", "activation"] {
        assert!(got.iter().any(|e| *e == (what, id1)), "{what} of window 1 while drawn there: {got:?}");
    }
    assert!(got.iter().all(|(_, w)| *w == id1), "only window 1: {got:?}");

    // Moved: window 1 lets go and draws, then window 2 draws it.
    w1.update(cx, |h, _, cx| { h.probe = None; cx.notify(); }).unwrap();
    frame(cx, w1);
    w2.update(cx, |h, _, cx| { h.probe = Some(probe.clone()); cx.notify(); }).unwrap();
    frame(cx, w2);
    heard(&log);

    // Focus and blur in window 2: each once, from 2.
    w2.update(cx, |_, window, cx| probe.read(cx).handle.clone().focus(window, cx)).unwrap();
    frame(cx, w2);
    assert_eq!(heard(&log), vec![("focus", id2)], "focus once, from window 2");
    w2.update(cx, |_, window, cx| window.blur(cx)).unwrap();
    frame(cx, w2);
    assert_eq!(heard(&log), vec![("blur", id2)], "blur once, from window 2");

    // Window 1's events reach it no more; window 2's do.
    poke(cx, w1, None);
    let got = heard(&log);
    assert!(got.iter().all(|(_, w)| *w == id2), "nothing of window 1 after the move: {got:?}");
    poke(cx, w2, Some(w1));
    let got = heard(&log);
    for what in ["visibility", "bounds", "activation"] {
        assert!(got.iter().any(|e| *e == (what, id2)), "{what} of window 2 after the move: {got:?}");
    }
    assert!(got.iter().all(|(_, w)| *w == id2), "only window 2: {got:?}");

    // Window 1 closed: it still hears 2 (focus goes to the active window: 2 again).
    w1.update(cx, |_, window, _| window.remove_window()).unwrap();
    cx.run_until_parked();
    w2.update(cx, |_, window, _| window.activate_window()).unwrap();
    cx.run_until_parked();
    heard(&log);
    w2.update(cx, |_, window, cx| probe.read(cx).handle.clone().focus(window, cx)).unwrap();
    frame(cx, w2);
    cx.simulate_window_resize(w2.into(), size(px(500.), px(400.)));
    let got = heard(&log);
    assert_eq!(got.iter().filter(|e| **e == ("focus", id2)).count(), 1, "focus once with window 1 gone: {got:?}");
    assert!(got.iter().any(|e| *e == ("bounds", id2)), "bounds of window 2 with window 1 gone: {got:?}");
}

#[gpui::test]
fn j_a_view_never_drawn_or_only_read_hears_its_own_window(cx: &mut TestAppContext) {
    let log: Log = Rc::default();
    let w1 = cx.add_window(|_, _| Host { probe: None, peek: None });
    let w2 = cx.add_window(|_, _| Host { probe: None, peek: None });
    let (id1, id2) = (w1.window_id(), w2.window_id());
    // Made in window 1, drawn by nobody.
    let l = log.clone();
    let probe = w1.update(cx, |_, window, cx| cx.new(|cx| Probe::new(l, window, cx))).unwrap();
    frame(cx, w1);
    frame(cx, w2);
    heard(&log);
    poke(cx, w2, None);
    assert!(heard(&log).iter().all(|(_, w)| *w == id1), "never drawn: nothing of window 2");
    poke(cx, w1, None);
    assert!(heard(&log).iter().any(|e| *e == ("bounds", id1)), "never drawn: its own window 1");

    // Drawn by window 1 and read in window 2's render: it stays with 1.
    w1.update(cx, |h, _, cx| { h.probe = Some(probe.clone()); cx.notify(); }).unwrap();
    w2.update(cx, |h, _, cx| { h.peek = Some(probe.clone()); cx.notify(); }).unwrap();
    frame(cx, w1);
    frame(cx, w2);
    heard(&log);
    poke(cx, w2, None);
    let got = heard(&log);
    assert!(got.iter().all(|(_, w)| *w != id2), "read by window 2, drawn by 1: nothing of 2: {got:?}");
    // (Focus goes to the active window: 1 again.)
    w1.update(cx, |_, window, _| window.activate_window()).unwrap();
    cx.run_until_parked();
    heard(&log);
    w1.update(cx, |_, window, cx| probe.read(cx).handle.clone().focus(window, cx)).unwrap();
    frame(cx, w1);
    frame(cx, w2);
    assert_eq!(heard(&log), vec![("focus", id1)], "its focus from window 1");
}

/// Patch (k): a callback deferred in a window's update runs as of that
/// window (`crundi_window_now`), so a menu a header opens after its update
/// goes to the header's window; one deferred outside any window runs
/// outside any; one whose window has closed meanwhile, too.
#[gpui::test]
fn k_a_deferred_callback_runs_as_of_its_window(cx: &mut TestAppContext) {
    let seen: Rc<std::cell::RefCell<Vec<Option<gpui::WindowId>>>> = Rc::default();
    let w1 = cx.add_window(|_, _| Host { probe: None, peek: None });
    let w2 = cx.add_window(|_, _| Host { probe: None, peek: None });
    let (id1, id2) = (w1.window_id(), w2.window_id());
    for w in [w2, w1] {
        let s = seen.clone();
        w.update(cx, |_, _, cx| cx.defer(move |cx| {
            s.borrow_mut().push(cx.crundi_window_now());
            // (Deferred again from there: still that window.)
            let s = s.clone();
            cx.defer(move |cx| s.borrow_mut().push(cx.crundi_window_now()));
        })).unwrap();
    }
    cx.run_until_parked();
    let got = std::mem::take(&mut *seen.borrow_mut());
    assert!(got.iter().filter(|x| **x == Some(id1)).count() == 2 && got.iter().filter(|x| **x == Some(id2)).count() == 2, "{got:?}");
    // Outside any window: none.
    let s = seen.clone();
    cx.update(|cx| cx.defer(move |cx| s.borrow_mut().push(cx.crundi_window_now())));
    cx.run_until_parked();
    assert_eq!(std::mem::take(&mut *seen.borrow_mut()), vec![None]);
    // As of a window taken earlier (a server call's answer): it, and a
    // defer from inside it too; after it, none again.
    let s = seen.clone();
    cx.update(|cx| {
        cx.crundi_as_of(Some(id1), |cx| { s.borrow_mut().push(cx.crundi_window_now()); let s = s.clone(); cx.defer(move |cx| s.borrow_mut().push(cx.crundi_window_now())); });
        s.borrow_mut().push(cx.crundi_window_now());
    });
    cx.run_until_parked();
    assert_eq!(std::mem::take(&mut *seen.borrow_mut()), vec![Some(id1), None, Some(id1)]);
    // Its window closed before it runs: none.
    let s = seen.clone();
    w2.update(cx, |_, window, cx| { cx.defer(move |cx| s.borrow_mut().push(cx.crundi_window_now())); window.remove_window(); }).unwrap();
    cx.run_until_parked();
    assert_eq!(std::mem::take(&mut *seen.borrow_mut()), vec![None]);
}

/// Patch (l): a highlight's font family becomes its runs' family; a later
/// highlight's wins; none keeps the text's.
#[test]
fn l_a_highlight_carries_a_font_family() {
    let base = gpui::TextStyle { font_family: "Sans".into(), ..Default::default() };
    let code = gpui::HighlightStyle { font_family: Some("Mono"), ..Default::default() };
    assert_eq!(base.clone().highlight(code).font_family.as_ref(), "Mono");
    assert_eq!(base.clone().highlight(gpui::HighlightStyle::color(gpui::black())).font_family.as_ref(), "Sans");
    let both = gpui::HighlightStyle { font_family: Some("Other"), ..Default::default() }.highlight(code);
    assert_eq!(both.font_family, Some("Mono"));
    assert_eq!(gpui::HighlightStyle::from(&base).font_family, None);
}
