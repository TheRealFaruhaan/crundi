//! A window's frame (`.ds-pn.fw`): its head with the file's icon, name, folder and tools, Fill and Close, what is in it,
//! and its eight edges. Drawn when its file says so, or its size changed; never because another window moved.

use super::{Said, WinLayer};
use crate::files::{base_name, folder_of, sizes::*, tools};
use crundi_core::files as rules;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

pub struct Frame { id: u32, layer: WeakEntity<WinLayer>, _sub: Subscription }

impl Frame {
    pub fn new(id: u32, layer: &Entity<WinLayer>, cx: &mut Context<Self>) -> Self {
        let _sub = cx.subscribe(layer, move |_, _, e: &Said, cx| if *e == Said::Doc(id) { cx.notify() });
        Frame { id, layer: layer.downgrade(), _sub }
    }

    /// One of the eight edges: 6 deep, the corners 14.
    fn edge(&self, e: &'static str, cx: &mut Context<Self>) -> Stateful<Div> {
        let (id, l) = (self.id, self.layer.clone());
        let d = div().id(SharedString::from(format!("edge-{e}"))).absolute()
            .on_mouse_down(MouseButton::Left, cx.listener(move |_, e2: &MouseDownEvent, _, cx| { cx.stop_propagation(); let _ = l.update(cx, |l, cx| l.size(id, e, 0, f32::from(e2.position.x), f32::from(e2.position.y), cx)); }));
        let (g, c) = (EDGE, CORNER);
        match e {
            "n" => d.top_0().left(c).right(c).h(g / 2.).cursor_ns_resize(),
            "s" => d.bottom_0().left(c).right(c).h(g).cursor_ns_resize(),
            "e" => d.right_0().top(c).bottom(c).w(g).cursor_ew_resize(),
            "w" => d.left_0().top(c).bottom(c).w(g).cursor_ew_resize(),
            "ne" => d.top_0().right_0().size(g).cursor_nesw_resize(),
            "nw" => d.top_0().left_0().size(g).cursor_nwse_resize(),
            "se" => d.bottom_0().right_0().size(c).cursor_nwse_resize(),
            _ => d.bottom_0().left_0().size(c).cursor_nesw_resize(),
        }
    }
}

impl Render for Frame {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("wins-frame");
        let id = self.id;
        let Some(layer) = self.layer.upgrade() else { return div().into_any_element() };
        let l = layer.read(cx);
        let Some(wn) = l.get(id) else { return div().into_any_element() };
        let r = l.shown_rect(wn);
        let (file, max, dirty, is_file, narrow) = (wn.file.clone(), wn.max, wn.dirty(), wn.is_file(), px(r.w) < NARROW_WIN);
        let folder = if is_file { folder_of(&wn.project, &file, cx) } else { String::new() };
        let name = if is_file { base_name(&file) } else { file.clone() };
        let icon = match &wn.icon { Some(i) => w::icon(*i, T::IC_TAB), None if is_file => w::ico(Ico::from_name(rules::icon(&file, false)).unwrap_or(Ico::File), T::IC_TAB), None => w::ico(Ico::GitCompare, T::IC_TAB) };
        let body: Option<AnyView> = wn.body.clone().map(AnyView::from).or_else(|| wn.view.clone());
        let on = layer.clone();
        let acts = |f: fn(&mut WinLayer, u32, &mut Context<WinLayer>)| { let l = on.clone(); move |_: &ClickEvent, _: &mut Window, cx: &mut App| l.update(cx, |l, cx| f(l, id, cx)) };
        let quiet = |_: &MouseDownEvent, _: &mut Window, cx: &mut App| cx.stop_propagation();
        let head = div().id("win-head").flex().flex_none().items_center().gap(T::S_2).h(T::PH_H).pl(T::S_3).pr(HEAD_END).border_b_1().border_color(T::line()).cursor_move()
            .on_mouse_down(MouseButton::Left, cx.listener(move |v, e: &MouseDownEvent, _, cx| { cx.stop_propagation(); let _ = v.layer.update(cx, |l, cx| l.drag(id, 0, f32::from(e.position.x), f32::from(e.position.y), cx)); }))
            .on_click({ let l = layer.clone(); move |e, _, cx| if e.click_count() == 2 { l.update(cx, |l, cx| l.expand(id, cx)) } })
            .child(div().flex().flex_none().text_color(T::t3()).child(icon))
            .when(dirty, |d| d.child(w::tip(div().id("dirty"), "Not saved").flex_none().size(T::DOT_DS).rounded_full().bg(T::t1())))
            .child(w::tip(div().id("title"), rules::norm(&file)).min_w_0().flex_shrink(1.).truncate().text_size(T::TX_TITLE).font_weight(T::W_500).text_color(T::t1()).child(name.clone()))
            .when(!folder.is_empty() && !narrow, |d| d.child(div().min_w_0().flex_shrink(1000.).truncate().text_size(T::TX_META).text_color(T::t3()).child(folder)))
            .child(div().flex_1())
            .when(is_file, |d| d.child(div().flex().flex_none().items_center().gap(T::S_05).on_mouse_down(MouseButton::Left, quiet).child(tools::row(id, if narrow { tools::Room::Least } else { tools::Room::Window }, window, cx))))
            .child(div().flex().flex_none().items_center().gap(T::S_05).on_mouse_down(MouseButton::Left, quiet)
                .child(w::ico_button("win-max", if max { Ico::Minimize } else { Ico::Maximize }, if max { "Back to its size" } else { "Fill the window" }).on_click(acts(|l, id, cx| l.expand(id, cx))))
                .child(w::icon_button("win-x", IconName::X, "Close").on_click(acts(|l, id, cx| l.ask_close(id, cx)))));
        let l2 = layer.clone();
        let mut root = div().id(("win", id as usize)).role(Role::Dialog).aria_label(name).occlude().relative().size_full()
            .on_mouse_down(MouseButton::Left, move |_, _, cx| l2.update(cx, |l, cx| l.front(id, cx)))
            .child(div().size_full().flex().flex_col().overflow_hidden().rounded(T::R_PANEL).border_1().border_color(T::line_2()).bg(T::bg1()).shadow(T::shadow_float())
                .child(head)
                .child(div().flex().flex_col().flex_1().min_h_0().min_w_0().bg(T::bg0()).children(body.map(|b| b.cached(StyleRefinement::default().size_full())))));
        if !max { for e in rules::EDGES { root = root.child(self.edge(e, cx)); } }
        root.into_any_element()
    }
}
