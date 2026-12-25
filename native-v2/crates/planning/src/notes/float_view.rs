//! What floats over a page: the "/" menu and the languages, the format bar, and
//! what is in hand while a block is dragged.

use super::{block_view::grip, place_view::PlaceView, sizes, store::{scale_of, Float, Mi}};
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

/// The sign of a kind of block in the "/" menu: its icon, or a heading's letters.
fn sign(id: &str) -> AnyElement {
    let i = match id {
        "p" => Ico::Type, "todo" => Ico::CheckSquare, "bullet" => Ico::List, "number" => Ico::ListOrdered, "quote" => Ico::Quote, "code" => Ico::Code, "table" => Ico::Table, "divider" => Ico::Minus,
        h => return div().font_family(T::MONO_DS).font_weight(T::W_500).text_size(sizes::MENU_LETTERS).line_height(relative(1.)).child(h.to_uppercase()).into_any_element(),
    };
    w::ico(i, sizes::MENU_IC).into_any_element()
}

impl PlaceView {
    /// The caret's place as just laid out: the "/" menu goes there.
    fn slash_follow(&mut self, line: f32, cx: &mut Context<Self>) {
        let Some((b, _)) = self.edit_in.read(cx).cursor_layout() else { return };
        let to = (f32::from(b.origin.x), f32::from(b.origin.y) + line + sizes::MENU_GAP);
        if self.slash_at.get() == Some(to) { return; }
        self.slash_at.set(Some(to));
        self.store.update(cx, |s, _| (s.menu.x, s.menu.y) = to);
        cx.notify();
    }

    pub(super) fn floats(&self, window: &mut Window, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let typed = matches!(&self.store.read(cx).float, Some(Float::Slash { key, start: Some(_), .. }) if *key == self.key);
        if !typed { self.slash_at.set(None); }
        let (mine, mut menu, fmt, scale) = { let s = self.store.read(cx); (s.float.as_ref().is_some_and(|f| f.key() == self.key), s.menu.clone(), s.fmt.clone(), scale_of(s)) };
        if !mine { return vec![]; }
        let mut out = vec![];
        let win = window.viewport_size();
        // The height of a line, for what stands under it or over it.
        let line = f32::from(sizes::TEXT) * sizes::LH_TEXT * scale;
        // The menu of a "/" typed follows the caret as each frame lays it out.
        if typed {
            let me = cx.entity().downgrade();
            out.push(canvas(|_, _, _| {}, move |_, _, window, _| {
                let me = me.clone();
                window.on_next_frame(move |_, cx| { let _ = me.update(cx, |v, cx| v.slash_follow(line, cx)); });
            }).absolute().size_0().into_any_element());
        }
        if let Some((x, y)) = self.slash_at.get() { (menu.x, menu.y) = (x, y); }
        if menu.open && !(typed && self.slash_at.get().is_none()) {
            let x = menu.x.min(f32::from(win.width - T::MENU_W)).max(sizes::FLOAT_GAP);
            // The active item in view (the language menu opens at the current one).
            if menu.act >= 0 && self.menu_shown.get() != (menu.gen_n, menu.act) {
                self.menu_shown.set((menu.gen_n, menu.act));
                self.menu_scroll.scroll_to_item((menu.query_on || !menu.label.is_empty()) as usize + menu.act as usize);
            }
            let mut panel = w::menu_panel("nt-menu").w(T::MENU_W).max_h(T::MENU_MAX_H).overflow_y_scroll().track_scroll(&self.menu_scroll).font_family(T::SANS).text_color(T::t1())
                .on_mouse_down_out(|_, _, cx| super::close_float(cx));
            if menu.query_on { panel = panel.child(div().flex_none().pb(T::S_1).child(w::search_field(&self.query_in).h(T::H_SM))); }
            if !menu.label.is_empty() { panel = panel.child(div().flex_none().pt(sizes::BLOCK_GAP).px(T::S_2).pb(T::S_05).text_size(T::TX).line_height(relative(T::LH)).font_weight(T::W_500).child(menu.label.clone())); }
            if menu.items.is_empty() { panel = panel.child(div().flex_none().p(T::S_2).text_size(T::TX_DESC).line_height(relative(T::LH)).text_color(T::t3()).child(menu.empty.clone())); }
            for (i, it) in menu.items.iter().enumerate() { panel = panel.child(menu_row(i, it, menu.query_on, i as i32 == menu.act)); }
            // Under its line; with no room below, above the line.
            let room = f32::from(T::MENU_MAX_H) + sizes::MENU_ROOM;
            let y = if menu.y + room > f32::from(win.height) { (menu.y - line - sizes::MENU_GAP - room).max(sizes::FLOAT_GAP) } else { menu.y };
            out.push(deferred(anchored().position(point(px(x), px(y))).snap_to_window_with_margin(T::S_2).child(panel)).with_priority(2).into_any_element());
        }
        if fmt.open {
            // (Its size as laid out: it stands in the middle over the words.)
            let (size, me) = (self.fmt_size.clone(), cx.entity().downgrade());
            let measure = canvas(move |b, _, cx| {
                let now = (f32::from(b.size.width), f32::from(b.size.height));
                if size.get() != now { size.set(now); if let Some(me) = me.upgrade() { cx.defer(move |cx| me.update(cx, |_, cx| cx.notify())); } }
            }, |_, _, _, _| {}).absolute().top_0().left_0().size_full();
            let act = |a: &'static str| move |_: &ClickEvent, _: &mut Window, cx: &mut App| super::fmt_act(a, cx);
            let mut bar = div().id("nt-fmt").occlude().relative().flex().items_center().gap(T::S_05).p(T::S_1).rounded(sizes::FMT_R).bg(T::bg2()).border_1().border_color(T::line_2()).shadow(T::shadow_float()).font_family(T::SANS).text_color(T::t1()).child(measure);
            if !fmt.link {
                bar = bar.on_mouse_down(MouseButton::Left, |_, window, _| window.prevent_default())
                    .child(grip("__fmt", "", "Drag the selected text onto a chat or terminal", false, cx));
                for (a, icon, tip) in [("bold", Ico::Bold, "Bold (Ctrl+B)"), ("italic", Ico::Italic, "Italic (Ctrl+I)"), ("underline", Ico::Underline, "Underline (Ctrl+U)"), ("strike", Ico::Strikethrough, "Strikethrough (Ctrl+Shift+S)"), ("code", Ico::Code, "Code (Ctrl+E)"), ("link", Ico::Link, "Link (Ctrl+K)")] {
                    bar = bar.child(w::ico_button(SharedString::from(format!("nt-fmt-{a}")), icon, tip).on_click(act(a)));
                }
                bar = bar.child(div().self_stretch().w(px(1.)).my(sizes::FMT_SEP_MY).mx(T::S_1).bg(T::line()))
                    .child(w::small_button("nt-fmt-copy", "Copy", None, w::Kind::Ghost).tooltip("Copy as Markdown").on_click(act("copy")))
                    .child(w::small_button("nt-fmt-all", "Select all", None, w::Kind::Ghost).tooltip("Select every block (Ctrl+Shift+A)").on_click(act("all")));
            } else {
                bar = bar.on_mouse_down_out(|_, _, cx| super::link_cancel(cx))
                    .child(div().w(sizes::LINK_W).child(w::input(&self.link_in).h(T::H_SM).prefix(div().flex().flex_none().text_color(T::t3()).child(w::ico(Ico::Link, T::IC_ROW)))))
                    .when(fmt.has_link, |d| d.child(w::small_button("nt-link-rm", "Remove", None, w::Kind::Ghost).tooltip("Remove the link").on_click(|_, _, cx| super::link_apply("", cx))));
            }
            // Over the selection's middle (under it when there is no room), inside the window.
            let (bw, bh) = self.fmt_size.get();
            let above = fmt.y - bh - sizes::FLOAT_GAP;
            let y = if above < sizes::FLOAT_GAP { fmt.y + line + sizes::FLOAT_GAP } else { above };
            let x = (fmt.x - bw / 2.).min(f32::from(win.width) - bw - sizes::FLOAT_GAP).max(sizes::FLOAT_GAP);
            out.push(deferred(anchored().position(point(px(x), px(y))).snap_to_window_with_margin(T::S_2).child(bar)).with_priority(2).into_any_element());
        }
        out
    }
}

/// A row of the "/" menu, or of the languages (`ticks`: the one in use is ticked).
// (Not w::open_menu's rows: this menu follows the caret and leaves the typing in the editor, and its rows take heading letters and a mono value.)
fn menu_row(i: usize, it: &Mi, ticks: bool, on: bool) -> impl IntoElement {
    let lead = div().flex_none().size(sizes::MENU_IC).mt(T::S_05).flex().items_center().justify_center().text_color(T::t3());
    div().id(ElementId::Name(format!("nt-mi-{i}").into())).flex_none().w_full().flex().items_start().gap(sizes::MENU_ROW_GAP).p(T::S_2).rounded(T::R_ITEM).cursor_pointer()
        .text_size(T::TX).line_height(relative(T::LH)).font_weight(T::W_500)
        .when(on || it.check, |d| d.bg(T::bg3())).hover(|s| s.bg(T::bg3())).aria_label(it.name.clone())
        .child(if ticks { lead.text_color(T::t1()).when(it.check, |d| d.child(w::ico(Ico::Check, sizes::MENU_IC))) } else { lead.child(sign(&it.id)) })
        .child(div().flex_1().min_w_0().truncate().child(it.name.clone()))
        .when(!it.d.is_empty(), |d| d.child(div().flex_none().pl(T::S_3).font_family(T::MONO_DS).font_weight(T::W_400).text_size(T::TX_META).text_color(T::t3()).child(it.d.clone())))
        .on_mouse_down(MouseButton::Left, |_, window, _| window.prevent_default())
        .on_click(move |_, _, cx| super::float_pick(i as i32, cx))
}

/// A block being dragged: its first words by the pointer.
pub(super) struct DragGhost(pub(super) String);

impl Render for DragGhost {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().ml(T::S_3).mt(T::S_2).max_w(T::POP_MIN_W).px(T::S_2).py(sizes::BLOCK_GAP).rounded(T::R_CTL)
            .bg(T::bg2()).border_1().border_color(T::line_2()).shadow(T::shadow_float()).font_family(T::SANS)
            .text_size(T::TX_META).text_color(T::t1()).truncate().child(self.0.clone())
    }
}
