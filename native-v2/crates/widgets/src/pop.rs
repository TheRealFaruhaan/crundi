//! DS › Popover (`.ds-pop`; CrundiDS.openPop): a small dialog under its
//! trigger, as a menu is placed. `bg2`, a `line_2` edge, radius 12, the float
//! shadow, 6 in, 240 to 392 wide. The head: the title 13/500 `t1` and its
//! description 12 `t2` in a column, an action (ghost small) at their right;
//! then its rows (the caller's: menu rows, two-line rows, fields), lines
//! between groups (`sep`) and a closing line 12 `t2` (`note`).
//!
//! It is a dialog to screen readers, named by its title. Esc and a press
//! outside it call `on_close` (the caller closes it and gives the focus back
//! to the trigger); with `focus`, the popover holds that handle so the keys
//! reach it, and Tab and Shift+Tab stay inside it. Placing it is the caller's (the menus' anchor, deferred).

use crate::part::{act, Act};
use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::FocusTrapElement as _;

pub fn pop(id: impl Into<ElementId>) -> Pop {
    Pop { id: id.into(), title: None, desc: None, head: None, body: Vec::new(), note: None, focus: None, close: None, trigger: None }
}

#[derive(IntoElement)]
pub struct Pop {
    id: ElementId, title: Option<SharedString>, desc: Option<SharedString>, head: Option<AnyElement>,
    body: Vec<AnyElement>, note: Option<SharedString>, focus: Option<FocusHandle>, close: Option<Act>, trigger: Option<Bounds<Pixels>>,
}

impl Pop {
    pub fn title(mut self, t: impl Into<SharedString>) -> Self { self.title = Some(t.into()); self }
    pub fn desc(mut self, t: impl Into<SharedString>) -> Self { self.desc = Some(t.into()); self }
    /// The head's action (a ghost small button).
    pub fn head_act(mut self, e: impl IntoElement) -> Self { self.head = Some(e.into_any_element()); self }
    /// A row of its body.
    pub fn row(mut self, e: impl IntoElement) -> Self { self.body.push(e.into_any_element()); self }
    /// A line between two groups of rows.
    pub fn sep(mut self) -> Self { self.body.push(div().flex_none().h(px(1.)).my(T::S_1).bg(T::line()).into_any_element()); self }
    /// The closing line.
    pub fn note(mut self, t: impl Into<SharedString>) -> Self { self.note = Some(t.into()); self }
    /// The handle the popover holds while it is open.
    pub fn focus(mut self, f: &FocusHandle) -> Self { self.focus = Some(f.clone()); self }
    /// The trigger's bounds: a press on it is not outside (the trigger
    /// itself closes an open popover, as the web's asks first).
    pub fn trigger(mut self, b: Bounds<Pixels>) -> Self { self.trigger = Some(b); self }
    /// Esc, or a press outside it.
    pub fn on_close(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.close = Some(act(f)); self }
}

impl RenderOnce for Pop {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let Pop { id, title, desc, head, body, note, focus, close, trigger } = self;
        let named = title.clone().unwrap_or_default();
        let has_head = title.is_some() || desc.is_some() || head.is_some();
        let (esc, out) = (close.clone(), close);
        let trap = focus.clone();
        let d = div().id(id).role(Role::Dialog).aria_label(named).occlude()
            .flex().flex_col().min_w(T::POP_MIN_W).max_w(T::POP_MAX_W).p(T::GAP_6)
            .rounded(T::R_CARD).border_1().border_color(T::line_2()).bg(T::bg2()).shadow(T::shadow_float()).text_color(T::t1())
            .when_some(focus, |d, f| d.track_focus(&f))
            .when_some(esc, |d, f| d.on_key_down(move |e: &KeyDownEvent, w, cx| if e.keystroke.key == "escape" { cx.stop_propagation(); f(w, cx) }))
            .when_some(out, |d, f| d.on_mouse_down_out(move |e: &MouseDownEvent, w, cx| if !trigger.is_some_and(|t| t.contains(&e.position)) { f(w, cx) }))
            .when(has_head, |d| d.child(div().flex().items_start().gap(T::S_2).min_w_0()
                .child(div().flex_1().min_w_0().flex().flex_col()
                    .when_some(title, |d, t| d.child(div().pt(T::GAP_6).px(T::S_2).pb(T::S_05).text_size(T::TX).line_height(relative(T::LH)).font_weight(T::W_500).child(t)))
                    .when_some(desc, |d, t| d.child(div().px(T::S_2).pb(T::S_2).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t2()).child(t))))
                .when_some(head, |d, e| d.child(div().flex_none().mt(T::S_05).child(e)))))
            .child(div().flex().flex_col().min_w_0().children(body))
            .when_some(note, |d, t| d.child(div().pt(T::GAP_6).px(T::S_2).pb(T::S_1).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t2()).child(t)));
        // Holding the keys, Tab and Shift+Tab go round its rows and buttons.
        match trap { Some(f) => d.focus_trap("pop-trap", &f).into_any_element(), None => d.into_any_element() }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    struct Host { out: FocusHandle, inside: FocusHandle }
    impl Render for Host {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            div().size_full().child(div().id("out").size(px(20.)).track_focus(&self.out))
                .child(pop("p").title("Agents").focus(&self.inside).row(crate::button("a", "A")).row(crate::button("b", "B")))
        }
    }

    /// Holding the keys, Tab and Shift+Tab go round the popover's buttons and never behind it.
    #[gpui::test]
    fn tab_stays_inside_the_popover(cx: &mut TestAppContext) {
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crate::init(cx); });
        let (out, inside) = cx.update(|cx| (cx.focus_handle().tab_stop(true), cx.focus_handle()));
        let (o, i) = (out.clone(), inside.clone());
        let (_, vcx) = cx.add_window_view(move |window, cx| { let h = cx.new(|_| Host { out: o.clone(), inside: i.clone() }); gpui_component::Root::new(h, window, cx) });
        vcx.update(|window, cx| { window.activate_window(); window.draw(cx).clear(cx); inside.focus(window, cx); });
        let mut seen: Vec<FocusHandle> = Vec::new();
        for k in ["tab", "tab", "tab", "shift-tab", "shift-tab", "shift-tab"] {
            vcx.simulate_keystrokes(k);
            let (behind, f) = vcx.update(|window, cx| { window.draw(cx).clear(cx); (out.is_focused(window) || !inside.contains_focused(window, cx), window.focused(cx)) });
            assert!(!behind, "{k} left the popover");
            if let Some(f) = f { if !seen.contains(&f) { seen.push(f); } }
        }
        assert_eq!(seen.len(), 2, "Tab reached both of its buttons");
    }
}
