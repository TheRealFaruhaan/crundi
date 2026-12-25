//! The open files over the one on show (`.fl-tabs`): a tab each, then the tools of the one on show. In a narrow Files one
//! stands at a time, and its head (`.fl-head`) is here instead, with the way back to the list.

use super::{sizes::*, store::*, tools::{self, Room}, *};
use crate::wins::{Said, WinLayer};
use crundi_core::files as rules;
use crundi_theme::Ico;

pub struct Tabs { store: Entity<FilesStore>, layer: Option<Entity<WinLayer>>, strip: ScrollHandle, keys: FocusHandle, last: Option<u32>, _subs: Vec<Subscription> }

/// The dot of a text not saved.
pub(super) fn dirty_dot() -> Stateful<Div> { w::tip(div().id("dirty"), "Not saved").flex_none().size(T::DOT_DS).rounded_full().bg(T::t1()) }

impl Tabs {
    pub fn new(store: &Entity<FilesStore>, layer: Option<Entity<WinLayer>>, cx: &mut Context<Self>) -> Self {
        let mut _subs = vec![cx.subscribe(store, |_, _, e: &Part, cx| if *e == Part::Folder { cx.notify() })];
        if let Some(l) = &layer { _subs.push(cx.subscribe(l, |t: &mut Self, l, e: &Said, cx| {
            // A window's file is none of its business.
            if let Said::Doc(id) = e { if l.read(cx).get(*id).is_none_or(|w| w.host != crate::wins::Host::Tab || w.project != t.store.read(cx).project) { return; } }
            cx.notify();
        })); }
        Tabs { store: store.clone(), layer, strip: ScrollHandle::new(), keys: cx.focus_handle().tab_index(0).tab_stop(true), last: None, _subs }
    }

    fn step(&mut self, by: isize, cx: &mut Context<Self>) {
        let Some(l) = self.layer.clone() else { return };
        let p = self.store.read(cx).project.clone();
        let next = { let l = l.read(cx); let t = l.tabs(&p); l.at(&p).and_then(|at| t.iter().position(|x| *x == at)).and_then(|i| usize::try_from(i as isize + by).ok()).and_then(|i| t.get(i).copied()) };
        if let Some(id) = next { l.update(cx, |l, cx| l.choose(id, cx)); }
    }
}

impl Render for Tabs {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("files-tabs");
        let (project, wide) = { let s = self.store.read(cx); (s.project.clone(), s.wide) };
        let none = || div().into_any_element();
        let Some(layer) = self.layer.clone() else { return none() };
        let Some(at) = layer.read(cx).at(&project) else { return none() };
        if !wide {
            let l = layer.read(cx);
            let Some(wn) = l.get(at) else { return none() };
            let (file, dirty) = (wn.file.clone(), wn.dirty());
            let sub = folder_of(&project, &file, cx);
            let st = self.store.clone();
            return div().flex().flex_none().items_center().gap(T::S_1).size_full().pl(T::S_1).pr(T::S_2).border_b_1().border_color(T::line()).text_color(T::t1())
                .child(w::ico_button("files-back", Ico::ArrowLeft, "Back to the list").on_click(move |_, _, cx| st.update(cx, |s, cx| s.set_file_side(false, cx))))
                .child(div().flex().flex_col().flex_1().min_w_0().line_height(relative(HEAD_LH))
                    .child(div().flex().items_center().gap(T::S_2).min_w_0().text_size(T::TX_TITLE).font_weight(T::W_500).when(dirty, |d| d.child(dirty_dot()))
                        .child(w::tip(div().id("name"), rules::norm(&file)).min_w_0().truncate().child(base_name(&file))))
                    .when(!sub.is_empty(), |d| d.child(div().truncate().text_size(T::TX_META).text_color(T::t3()).child(sub))))
                .child(tools::row(at, Room::Narrow, window, cx)).into_any_element();
        }
        let ids = layer.read(cx).tabs(&project);
        if self.last != Some(at) { self.last = Some(at); if let Some(i) = ids.iter().position(|x| *x == at) { self.strip.scroll_to_item(i); } }
        let ring = self.keys.is_focused(window) && window.last_input_was_keyboard();
        let mut strip = div().id("files-tabs").track_scroll(&self.strip).track_focus(&self.keys).role(Role::TabList).flex().flex_1().items_center().gap(T::S_05).min_w_0().h_full().overflow_x_scroll()
            .on_key_down(cx.listener(|t, e: &KeyDownEvent, _, cx| { let by = match e.keystroke.key.as_str() { "left" => -1, "right" => 1, _ => return }; if !e.keystroke.modifiers.modified() { cx.stop_propagation(); t.step(by, cx); } }));
        for id in ids {
            let l = layer.read(cx);
            let Some(wn) = l.get(id) else { continue };
            let (name, on) = (base_name(&wn.file), id == at);
            let (a, b, c) = (layer.clone(), layer.clone(), layer.clone());
            // (A closable file tab with its dirty dot and ×: w::nav_tab has neither.)
            strip = strip.child(w::tip(div().id(("tab", id as usize)), rules::norm(&wn.file)).role(Role::Tab).aria_label(name.clone()).flex().flex_none().items_center().max_w(TAB_W).h(T::H_SM).pr(T::S_05).rounded(T::R_CTL).cursor_pointer()
                .map(|d| if on { d.bg(T::bg3()).text_color(T::t1()) } else { d.text_color(T::t2()).hover(|s| s.text_color(T::t1())) })
                .when(on && ring, |d| d.map(|mut d| { let s = ring_in(StyleRefinement::default()); d.style().box_shadow = s.box_shadow; d }))
                .on_click(move |_, _, cx| a.update(cx, |l, cx| l.choose(id, cx)))
                .on_mouse_down(MouseButton::Middle, move |_, _, cx| { cx.stop_propagation(); b.update(cx, |l, cx| l.ask_close(id, cx)) })
                .child(div().flex().items_center().gap(TAB_GAP).min_w_0().h_full().pl(TAB_IN).pr(T::S_1)
                    .child(div().flex().flex_none().text_color(T::t3()).child(w::ico(Ico::from_name(rules::icon(&wn.file, false)).unwrap_or(Ico::File), T::IC_ROW)))
                    .child(div().min_w_0().truncate().child(name.clone()))
                    .when(wn.dirty(), |d| d.child(dirty_dot())))
                .child(w::row_icon_button("tab-x", IconName::X, format!("Close {name}")).on_click(move |_, _, cx| { cx.stop_propagation(); c.update(cx, |l, cx| l.ask_close(id, cx)) })));
        }
        div().flex().items_center().gap(T::S_2).size_full().pl(T::S_2).pr(T::S_3).border_b_1().border_color(T::line()).bg(T::bg1()).text_size(T::TX).line_height(relative(T::LH))
            .child(strip).child(tools::row(at, Room::Tab, window, cx)).into_any_element()
    }
}
