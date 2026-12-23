//! DS › View and page (`.ds-view`, `.ds-page`): a tab's root, or a panel's.
//! The bar (`page_bar`), then the page: the one scroller under it, 16 in, its
//! column in the middle, 880 at most (`form` 720, `wide` as wide as the
//! page), 24 between sections; `foot`: a form page's buttons, right, under the
//! scroller so they stay in view, in line with the column of 720.
//!
//! With something changed and not saved (`dirty`), Esc asks "Leave this
//! page?" before it goes back, and so does what `leave_if` guards (Back, a
//! crumb, another tab). `Dirty` counts what a form's Esc, scrim and Cancel
//! need (form.rs, modal.rs): they ask with three fields changed, or any in a
//! form of five or more.

use crate::part::Act;
use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};

/// How much of a form is changed.
#[derive(Clone, Copy, Default, PartialEq, Eq, Debug)]
pub struct Dirty { pub changed: usize, pub of: usize }

impl Dirty {
    /// From its fields' first values and what they hold now.
    pub fn of<'a>(fields: impl IntoIterator<Item = (&'a str, &'a str)>) -> Dirty {
        fields.into_iter().fold(Dirty::default(), |d, (was, now)| Dirty { changed: d.changed + (was != now) as usize, of: d.of + 1 })
    }
    /// A dialog's form asks before it throws the words away.
    pub fn asks(self) -> bool { self.changed >= 3 || (self.changed > 0 && self.of >= 5) }
}

/// `go` at once, or after "Leave this page?" when something is not saved.
/// The one question everywhere (`CrundiDS.leave`): Leave, or Stay.
pub fn leave_if(unsaved: bool, window: &mut Window, cx: &mut App, go: Act) {
    if !unsaved { return go(window, cx); }
    crate::leave(window, cx, None, move |yes, w, cx| if yes { go(w, cx); });
}

/// How wide the page's column is.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum PageWidth { #[default] Column, Form, Wide }

/// `view_page("notes").bar(…).section(…).section(…)`.
pub fn view_page(key: impl Into<ElementId>) -> ViewPage {
    ViewPage { key: key.into(), bar: None, notice: None, width: PageWidth::Column, sections: vec![], body: None, foot: vec![], scroll: None, unsaved: false, back: None, alone: false }
}

#[derive(IntoElement)]
pub struct ViewPage {
    key: ElementId, bar: Option<AnyElement>, notice: Option<AnyElement>, width: PageWidth, sections: Vec<AnyElement>, body: Option<AnyElement>, foot: Vec<AnyElement>, scroll: Option<ScrollHandle>, unsaved: bool, back: Option<Act>, alone: bool,
}

impl ViewPage {
    /// The bar over it (`page_bar`).
    pub fn bar(mut self, e: impl IntoElement) -> Self { self.bar = Some(e.into_any_element()); self }
    /// A line between the bar and the page that does not scroll (a refresh that failed).
    pub fn notice(mut self, e: impl IntoElement) -> Self { self.notice = Some(e.into_any_element()); self }
    pub fn form(mut self) -> Self { self.width = PageWidth::Form; self }
    pub fn wide(mut self) -> Self { self.width = PageWidth::Wide; self }
    pub fn section(mut self, e: impl IntoElement) -> Self { self.sections.push(e.into_any_element()); self }
    /// In the page's place, filling what is under the bar (`cols`, a log).
    pub fn body(mut self, e: impl IntoElement) -> Self { self.body = Some(e.into_any_element()); self }
    /// A button of its foot, right, 8 apart.
    pub fn foot(mut self, e: impl IntoElement) -> Self { self.foot.push(e.into_any_element()); self }
    /// The caller's handle, to keep the page's place.
    pub fn scroll(mut self, h: &ScrollHandle) -> Self { self.scroll = Some(h.clone()); self }
    /// Something in it is changed and not saved.
    pub fn dirty(mut self, on: bool) -> Self { self.unsaved = on; self }
    /// What Esc does, once nothing inside took it (it asks first when `dirty`).
    pub fn back(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.back = Some(crate::part::act(f)); self }
    /// It took the place of what opened it (a detail over its list): the keys
    /// come to it as it opens, so Esc goes back and Tab starts at its Back.
    /// One that was open beside its list and is alone now, because its place
    /// became narrow, leaves them where they are. (`Cols::back_to` gives them
    /// back to the row.)
    pub fn alone(mut self, on: bool) -> Self { self.alone = on; self }
}

impl RenderOnce for ViewPage {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let ViewPage { key, bar, notice, width, sections, body, foot, scroll, unsaved, back, alone } = self;
        // Kept from its first frame, alone or not: only one that opens alone takes the keys.
        let keys = window.use_keyed_state(ElementId::from((key.clone(), "keys")), cx, |window, cx| {
            let f = cx.focus_handle();
            if alone { let to = f.clone(); window.defer(cx, move |window, cx| to.focus(window, cx)); }
            f
        }).read(cx).clone();
        let focus = alone.then_some(keys);
        let scroll = scroll.unwrap_or_else(|| window.use_keyed_state(ElementId::from((key.clone(), "scroll")), cx, |_, _| ScrollHandle::new()).read(cx).clone());
        let page = body.unwrap_or_else(|| {
            let col = div().flex().flex_col().gap(T::S_6).w_full().min_w_0().min_h_full().mx_auto()
                .map(|d| match width { PageWidth::Column => d.max_w(T::PAGE_COL), PageWidth::Form => d.max_w(T::PAGE_COL_FORM), PageWidth::Wide => d })
                .children(sections);
            let page = div().id("page").flex().flex_col().flex_1().min_w_0().min_h_0().overflow_y_scroll().track_scroll(&scroll).p(T::S_4).child(col.flex_none());
            div().relative().flex().flex_col().flex_1().min_w_0().min_h_0().child(page).child(crate::bar_over("page-y", &scroll)).into_any_element()
        });
        div().id(key).relative().size_full().min_w_0().min_h_0().flex().flex_col().bg(T::bg0()).text_color(T::t1())
            .when_some(focus, |d, f| d.track_focus(&f))
            // Esc, once nothing inside has taken it (a menu, a dialog, a field with words).
            .when_some(back, |d, go| d.on_key_down(move |e: &KeyDownEvent, w, cx| {
                if e.keystroke.key != "escape" || e.keystroke.modifiers.modified() { return; }
                cx.stop_propagation();
                leave_if(unsaved, w, cx, go.clone());
            }))
            .children(bar)
            .when_some(notice, |d, n| d.child(div().flex_none().pt(T::S_3).px(T::S_4).child(n)))
            .child(page)
            .when(!foot.is_empty(), |d| d.child(div().flex_none().py(T::S_3).px(T::S_4).border_t_1().border_color(T::line())
                .child(div().w_full().max_w(T::PAGE_COL_FORM).mx_auto().flex().flex_wrap().items_center().justify_end().gap(T::S_2).children(foot))))
    }
}

#[cfg(test)]
mod tests {
    use super::Dirty;

    #[core::prelude::v1::test]
    fn a_form_asks_when_much_would_be_lost() {
        let d = |changed, of| Dirty { changed, of }.asks();
        assert!(!d(0, 9) && !d(1, 4) && !d(2, 4));
        assert!(d(3, 4) && d(1, 5) && d(3, 3));
        assert_eq!(Dirty::of([("a", "a"), ("b", "c"), ("", "x")]), Dirty { changed: 2, of: 3 });
    }
}
