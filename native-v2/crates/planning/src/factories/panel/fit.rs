//! A view as high as what it shows, placed cached: a tick or a change beside
//! it replays it. A cached view takes its size from its style, so it is drawn
//! uncached when what it shows changed, measured, and cached at that height
//! from then on (as `store::Leaf::fit`, for a view that is not a `Leaf`).

use gpui::*;

/// The height a view took. The view keeps it, calls `changed` when what it
/// shows differs, and puts what it draws in `frame`.
#[derive(Default)]
pub struct Fit { height: Option<Pixels>, cached: bool }

pub trait Fits: Render + Sized { fn fit(&mut self) -> &mut Fit; }

impl Fit { pub fn changed(&mut self) { self.height = None; } }

/// As wide as its parent, as high as what it shows.
pub fn place<V: Fits>(v: &Entity<V>, cx: &mut App) -> AnyElement {
    let h = v.update(cx, |v, _| { let f = v.fit(); f.cached = f.height.is_some(); f.height });
    match h {
        Some(h) => v.clone().cached(StyleRefinement::default().w_full().h(h).flex_none()).into_any_element(),
        None => div().w_full().flex_none().child(v.clone()).into_any_element(),
    }
}

/// What the view draws, measured.
pub fn frame<V: Fits>(el: impl IntoElement, cx: &mut Context<V>) -> Div {
    let me = cx.entity().downgrade();
    div().relative().w_full().child(el)
        .child(canvas(move |b, _, cx| { let _ = me.update(cx, |v, cx| measured(v, b.size.height, cx)); }, |_, _, _, _| {}).absolute().top_0().left_0().size_full())
}

fn measured<V: Fits>(v: &mut V, h: Pixels, cx: &mut Context<V>) {
    let f = v.fit();
    if !f.cached {
        let new = f.height.is_none();
        f.height = Some(h);
        // Measured for a change: placed cached at once, so its cache is filled now and not on
        // whatever frame comes next (a clock beside it), which would draw it then.
        if new { let me = cx.entity(); cx.defer(move |cx| me.update(cx, |_, cx| cx.notify())); }
        return;
    }
    if f.height.is_some_and(|was| (was - h).abs() <= px(0.5)) { return; }
    // Not the height it was placed at (its width changed, a box in it grew): measured again.
    f.height = None;
    // (A notify while the window draws is not heard: after it.)
    let me = cx.entity();
    cx.defer(move |cx| me.update(cx, |_, cx| cx.notify()));
}
