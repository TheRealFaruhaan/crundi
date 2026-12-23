//! DS › Issues pill (`.ds-issues`): how many problems and warnings a factory
//! has, a button of 28 with a `line_2` edge and no fill: an icon, the count
//! in mono and its word, the problems in `bad`, the warnings in `warn`. One
//! group when the other is 0, nothing at all when both are.

use crate::part::{ico, ring_on, ring_out, Act, Show};
use crundi_theme::{Ico, T};
use gpui::{prelude::FluentBuilder as _, *};

/// The words of a count ("1 problem", "3 warnings").
pub fn issue_words(n: usize, one: &str) -> String { if n == 1 { format!("1 {one}") } else { format!("{n} {one}s") } }

/// `on`: opens the list of them. None: it is only drawn (the gallery's states).
pub fn issues_pill(key: impl Into<ElementId>, bad: usize, warn: usize, show: Show, on: Option<Act>) -> Option<Stateful<Div>> {
    if bad == 0 && warn == 0 { return None; }
    let group = |icon: Ico, n: usize, one: &str, c: Hsla| (n > 0).then(|| div().flex().items_center().gap(T::S_1).text_color(c)
        .child(ico(icon, T::IC_ROW))
        .child(div().font_family(T::MONO_DS).child(n.to_string()))
        .child(if n == 1 { one.to_string() } else { format!("{one}s") }));
    let name = [(bad, "problem"), (warn, "warning")].iter().filter(|(n, _)| *n > 0).map(|(n, w)| issue_words(*n, w)).collect::<Vec<_>>().join(", ");
    let ground = T::bg0();
    Some(div().id(key).flex().flex_none().items_center().gap(T::S_2).h(T::H_SM).px(T::S_2).border_1().border_color(T::line_2()).rounded(T::R_CTL)
        .text_size(T::TX_META).line_height(relative(1.)).whitespace_nowrap()
        .map(|d| match show { Show::Hover | Show::Press => d.bg(T::bg3()), Show::Focus => d.bg(ground).shadow(ring_out(ground)), Show::Live => d })
        .aria_label(name.clone())
        .children(group(Ico::AlertCircle, bad, "problem", T::bad()))
        .children(group(Ico::AlertTriangle, warn, "warning", T::warn()))
        .child(crate::find::label_mark(name))
        .when_some(on, |d, on| d.cursor_pointer().tab_index(0).role(Role::Button).hover(|s| s.bg(T::bg3())).active(|s| s.bg(T::bg3()))
            .focus_visible(move |s| ring_on(s, ground)).on_click(move |_, w, cx| on(w, cx))))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[core::prelude::v1::test]
    fn one_group_when_the_other_is_none_and_nothing_for_neither() {
        assert_eq!((issue_words(1, "problem"), issue_words(3, "warning")), ("1 problem".into(), "3 warnings".into()));
        assert!(issues_pill("a", 0, 0, Show::Live, None).is_none());
        assert!(issues_pill("a", 1, 0, Show::Live, None).is_some() && issues_pill("a", 0, 1, Show::Live, None).is_some());
    }
}
