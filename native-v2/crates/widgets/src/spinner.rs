//! The spinner (DS › Spinner, `.ds-spin`): a 1.5 px ring in `line_2` with
//! its top quarter in `t1`, turning once in 0.9 s, at most T::ANIM_FPS
//! frames a second and only while it is drawn (rule 6; gpui-component's
//! Spinner turns at the display's rate, so it is never used). `.icon(i)`
//! turns that icon instead (the drawer's Reload turns its own arrow while a
//! page loads); `.color(c)` the moving part's colour.
use crundi_theme::{IconName, T};
use gpui::{prelude::*, *};
use gpui_component::{Icon, Sizable as _, Size};
use std::time::Duration;

/// The spinner, `size` across (T::SPIN, 12, in the system).
pub fn spinner(size: Pixels) -> Spin { Spin { size, color: T::t1(), icon: None } }

#[derive(IntoElement)]
pub struct Spin { size: Pixels, color: Hsla, icon: Option<IconName> }

impl Spin {
    /// Another colour for the turning part (`bg0` on a primary button).
    pub fn color(mut self, c: Hsla) -> Self { self.color = c; self }
    /// Another icon turning, in place of the ring.
    pub fn icon(mut self, i: IconName) -> Self { self.icon = Some(i); self }
    /// The ring (the default; kept for a caller that says so).
    pub fn ring(mut self) -> Self { self.icon = None; self }
}

const TURN: Duration = Duration::from_millis(900);

/// A circle's points from `a0` to `a1` (radians, 0 at the top, clockwise).
fn arc(c: Point<Pixels>, r: f32, a0: f32, a1: f32) -> Vec<Point<Pixels>> {
    let n = (((a1 - a0).abs() / std::f32::consts::TAU) * 32.).ceil().max(2.) as usize;
    (0..=n).map(|i| { let a = a0 + (a1 - a0) * i as f32 / n as f32; point(c.x + px(r * a.sin()), c.y - px(r * a.cos())) }).collect()
}

impl RenderOnce for Spin {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let anim = Animation::new(TURN).repeat().with_max_fps(T::ANIM_FPS);
        if let Some(i) = self.icon {
            let icon: Icon = i.into();
            return div().flex_none().child(icon.with_size(Size::Size(self.size)).text_color(self.color)
                .with_animation("spin", anim, |this, t| this.transform(Transformation::rotate(percentage(t))))).into_any_element();
        }
        let (size, color) = (self.size, self.color);
        div().flex_none().size(size).with_animation("spin", anim, move |d, t| {
            d.child(canvas(|_, _, _| {}, move |b, _, window, _| {
                let w = 1.5f32;
                let r = f32::from(b.size.width.min(b.size.height)) / 2. - w / 2.;
                let c = b.center();
                let tau = std::f32::consts::TAU;
                let mut ring = PathBuilder::stroke(px(w));
                ring.add_polygon(&arc(c, r, 0., tau), true);
                if let Ok(p) = ring.build() { window.paint_path(p, T::line_2()); }
                let a = t * tau;
                let mut top = PathBuilder::stroke(px(w));
                top.add_polygon(&arc(c, r, a - tau / 8., a + tau / 8.), false);
                if let Ok(p) = top.build() { window.paint_path(p, color); }
            }).size_full())
        }).into_any_element()
    }
}
