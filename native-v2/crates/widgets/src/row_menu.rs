//! A row's menu, opened four ways to the same rows: its "…", a right click
//! on it, Shift F10 and the Menu key while the keys are on it or in it. An
//! item that can't be done now is greyed and says why under its name
//! (`cannot`).

use crate::{ask::open_menu, menu::{Anchor, MenuOpts, MenuRow, Placement}};
use crundi_theme::IconName;
use gpui::*;
use std::rc::Rc;

type Rows = Rc<dyn Fn(&mut App) -> Vec<MenuRow>>;
type Then = Rc<dyn Fn(String, &mut Window, &mut App)>;

/// An item greyed because of `why` ("It is not running.").
pub fn cannot(row: MenuRow, why: impl Into<SharedString>) -> MenuRow { row.off(true).desc(why) }

/// Is this the key that opens a menu? Shift F10, or the Menu key.
pub fn is_menu_key(k: &Keystroke) -> bool {
    let m = &k.modifiers;
    if m.control || m.alt || m.platform { return false; }
    (k.key == "f10" && m.shift) || (k.key == "menu" && !m.shift)
}

/// `name`: what the row is ("web-1"), for who hears the button's name. `rows` is
/// asked when it opens; `then` gets the id of what was picked.
pub fn row_menu(key: impl Into<ElementId>, name: impl AsRef<str>, rows: impl Fn(&mut App) -> Vec<MenuRow> + 'static, then: impl Fn(String, &mut Window, &mut App) + 'static) -> RowMenu {
    let key = key.into();
    RowMenu { opener: format!("row-menu:{key}").into(), key, name: name.as_ref().to_string().into(), rows: Rc::new(rows), then: Rc::new(then), tip: "More".into() }
}

#[derive(Clone)]
pub struct RowMenu { key: ElementId, opener: SharedString, name: SharedString, rows: Rows, then: Then, tip: SharedString }

impl RowMenu {
    /// The "…"'s tip ("More").
    pub fn tip(mut self, t: impl Into<SharedString>) -> Self { self.tip = t.into(); self }

    /// Open it (a painted list's own rows do).
    pub fn open(&self, at: Placement, keyboard: bool, cx: &mut App) {
        let rows = (self.rows)(cx);
        if rows.is_empty() { return; }
        let then = self.then.clone();
        // Only its own "…" closes it by a second press; a right click elsewhere moves it.
        let opener = matches!(at, Placement::Below(_) | Placement::BelowEnd(_)).then(|| self.opener.clone());
        open_menu(cx, at, rows, MenuOpts { keyboard, opener, ..Default::default() }, move |id, window, cx| then(id, window, cx));
    }

    /// Is it the one that is open?
    pub fn is_open(&self, cx: &App) -> bool { crate::menu_opener(cx).is_some_and(|o| o == self.opener) }

    /// The "…" (24, its icon 13), at the row's right: its menu's right edge on
    /// the button's (the web's rows open theirs `align: 'end'`).
    pub fn button(&self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let anchor = Anchor::of(ElementId::from((self.key.clone(), "more")), window, cx);
        let (me, a) = (self.clone(), anchor.clone());
        // The kit's button takes no name of its own: the group says whose it is.
        div().id(ElementId::from((self.key.clone(), "group"))).role(Role::Group).aria_label(self.name.clone()).relative().flex_none().child(anchor.measure())
            .child(crate::part::row_ib(ElementId::from((self.key.clone(), "button")), IconName::Ellipsis, self.tip.clone())
                .on_click(move |e, _, cx| { cx.stop_propagation(); me.open(Placement::BelowEnd(a.bounds()), e.is_keyboard(), cx) }))
    }

    /// The row itself: the right click on it, and the two keys on it or in it.
    pub fn on(&self, row: Stateful<Div>, window: &mut Window, cx: &mut App) -> Stateful<Div> {
        let anchor = Anchor::of(ElementId::from((self.key.clone(), "row")), window, cx);
        let (a, by_key, by_hand) = (anchor.clone(), self.clone(), self.clone());
        row.relative().child(anchor.measure())
            .on_mouse_down(MouseButton::Right, move |e, _, cx| { cx.stop_propagation(); by_hand.open(Placement::At(e.position), false, cx) })
            .on_key_down(move |e, _, cx| if is_menu_key(&e.keystroke) && !e.is_held { cx.stop_propagation(); by_key.open(Placement::Below(a.bounds()), true, cx) })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[core::prelude::v1::test]
    fn the_two_keys_and_a_reason() {
        let k = |s: &'static str| is_menu_key(&Keystroke::parse(s).unwrap());
        assert!(k("shift-f10") && k("menu"));
        assert!(!k("f10") && !k("ctrl-shift-f10") && !k("alt-menu") && !k("m"));
        let r = cannot(MenuRow::item("stop", "Stop"), "It is not running.");
        assert!(r.off && r.desc == "It is not running.");
    }
}
