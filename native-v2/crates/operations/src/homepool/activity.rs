//! The activity log.

use super::*;

pub(super) fn activity(m: &Model) -> Vec<AnyElement> {
    let mut d = div().flex().flex_col().flex_none().gap(T::SP_4).p(T::SP_12).rounded(T::R_FIELD).border_1().border_color(T::border()).bg(T::bg_secondary());
    if m.log.is_empty() { d = d.child(meta("Nothing yet.")); }
    for e in &m.log {
        d = d.child(div().flex().gap(T::SP_8).font_family(T::MONO).text_size(T::TEXT_12)
            .child(div().flex_none().text_color(T::text_muted()).child(e.at.clone()))
            .child(div().flex_none().text_color(T::text()).child(e.what.clone()))
            .when(!e.subj.is_empty(), |d| d.child(div().flex_1().min_w_0().truncate().font_weight(T::W_BOLD).text_color(T::text()).child(e.subj.clone()))));
    }
    vec![d.into_any_element()]
}
