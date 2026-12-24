//! One frame of a widget (its banners over its page), the workbench pane,
//! the inline card and the docks.

use super::*;
use crundi_theme::{IconName, T};
use gpui::prelude::FluentBuilder as _;

/// The panels docked to a chat: (id, title, approve, collapsed, the slot select).
pub(crate) fn docks(chat: &str, cx: &App) -> Vec<Value> {
    let (p, list) = rd(cx, |st| (st.project.clone(), st.widgets.clone()));
    let mut live = live_chats(&p, cx);
    // The chat asking is on screen, whatever the last state said.
    if !live.iter().any(|c| c == chat) { live.push(chat.to_string()); }
    list.into_iter().filter(|w| s(w, "chat") == chat && place_of(w, &live) == "dock").collect()
}

pub(crate) fn collapse(id: &str, c: bool, cx: &mut App) {
    with(cx, |st| if let Some(w) = st.widgets.iter_mut().find(|w| s(w, "id") == id) { w["collapsed"] = Value::Bool(c); });
    bump(cx);
    user_patch(id, json!({ "collapsed": c }), cx, |_, _| {});
}

/// The slot <select> (.wg-select): "Where this panel sits".
pub(crate) fn slot_select(eid: impl Into<SharedString>, wv: &Value) -> impl IntoElement {
    let (labels, values, cur) = slot_options(wv);
    let id = s(wv, "id");
    let eid: SharedString = eid.into();
    div().flex_none().w(T::PANELS_SELECT_W).child(w::dropdown(ElementId::Name(eid), &labels, cur, false, move |i, _, cx| {
        if i != cur { if let Some(v) = values.get(i) { slot(&id, v, cx); } }
    }))
}

/// The approval banner (.wg-banner.grant): what the panel asks for, then Approve and Not now.
pub(crate) fn grant_banner(key: &str, items: Vec<(String, String)>, approving: bool) -> impl IntoElement {
    let (k1, k2) = (key.to_string(), key.to_string());
    let mut d = div().flex().flex_col().flex_none().gap(T::SP_6).px(T::SP_10).py(T::SP_8).bg(T::yellow_dim()).border_b_1().border_color(T::border())
        .child(div().text_size(T::TEXT_12).text_color(T::text()).child("This widget is asking for more than it gets by default. It keeps doing these after the chat that built it is gone."));
    for (what, detail) in items {
        d = d.child(div().flex().flex_col().px(T::SP_8).py(T::SP_4).rounded(T::R_CONTROL).bg(T::backdrop())
            .child(div().text_size(T::TEXT_10).font_weight(T::W_BOLD).text_color(T::yellow()).child(what.to_uppercase()))
            .when(!detail.is_empty(), |d| d.child(div().font_family(T::MONO).text_size(T::TEXT_11).text_color(T::text()).child(detail))));
    }
    d.child(div().flex().gap(T::SP_6)
        .child(w::disabled(w::primary("wg-approve", "Approve").icon(IconName::Shield), approving).on_click(move |_, _, cx| approve(&k1, cx)))
        .child(w::button("wg-not-now", "Not now").on_click(move |_, _, cx| not_now(&k2, cx))))
}

/// One copy of a panel (the web's createView): its banners over its page.
/// `auto`: as tall as its content (an inline card, a dock), between
/// panels-frame-min and `max_h`; else it fills what it is given.
pub(crate) fn frame(key: &str, auto: bool, max_h: Pixels, wheel: bool, _window: &mut Window, cx: &mut App) -> AnyElement {
    let _ = wheel;
    let page = ensure_view(key, cx);
    let f = frame_info(key, cx);
    let painted = painted(key, cx);
    let err = f.state == "error";
    let body_h = f.height.map(px).unwrap_or(T::PANELS_FRAME_START).min(max_h).max(T::PANELS_FRAME_MIN);
    let k = key.to_string();
    let body = div().relative().w_full().overflow_hidden().bg(T::bg())
        .map(|d| if auto { d.flex_none().h(body_h) } else { d.flex_1().min_w_0().min_h_0() })
        .children(page.map(|p| div().absolute().inset_0().size_full().child(p.view)))
        .when(!painted, |d| d.child(div().absolute().inset_0().flex().items_center().justify_center().bg(T::bg()).child(w::spinner(T::ICON_LG))))
        .child(canvas(move |b, _, cx| seen_box(&k, b, cx), |_, _, _, _| {}).absolute().inset_0().size_full());
    div().flex().flex_col().w_full().bg(T::bg())
        .map(|d| if auto { d.flex_none() } else { d.flex_1().min_w_0().size_full().min_h_0() })
        .when(err, |d| d.child(div().flex_none().px(T::SP_10).py(T::SP_8).bg(T::red_dim()).text_size(T::TEXT_12).text_color(T::red())
            .child(if f.error.is_empty() { "This widget could not be loaded.".to_string() } else { f.error.clone() })))
        .when_some(f.grant, |d, items| d.child(grant_banner(key, items, f.approving)))
        .when(!err, |d| d.child(body))
        .into_any_element()
}

/// A workbench pane (kind "panel:widget"): "panel:widget:@<id>" that
/// panel; a chooser (the "+" menu's Panel) until a panel is picked in it.
pub(crate) fn pane(key: &str, window: &mut Window, cx: &mut App) -> AnyElement {
    let id = picked_of(key, cx);
    let project = rd(cx, |st| st.project.clone());
    if !id.is_empty() { return div().flex().flex_col().size_full().child(frame(&key_of("cell", &project, &id, cx), false, T::PANELS_INLINE_MAX, true, window, cx)).into_any_element(); }
    // A workbench pane is replayed on every frame another pane draws: its
    // chooser (text over backgrounds only) paints in one layer.
    w::layer(picker(key, cx)).into_any_element()
}

/// The inline card under a widget_open call (.wg-inline): a head with the
/// title and "Open in the Widgets tab", then the panel at its content's
/// height (at most panels-inline-max). For the chat log: the chat's
/// project, the call's input id, the chat's id.
pub fn inline_card(project: &str, id: &str, chat: &str, window: &mut Window, cx: &mut App) -> AnyElement {
    let key = key_of(&format!("inline:{chat}"), project, id, cx);
    let f = frame_info(&key, cx);
    let name = if !f.title.is_empty() { f.title.clone() } else { Some(title_of(id, cx)).filter(|t| !t.is_empty()).unwrap_or_else(|| id.to_string()) };
    let id2 = id.to_string();
    w::card().overflow_hidden()
        .child(div().flex().flex_none().items_center().gap(T::SP_6).pl(T::SP_10).pr(T::SP_6).py(T::SP_4).border_b_1().border_color(T::border_subtle())
            .child(div().text_color(T::text_secondary()).child(w::icon(IconName::LayoutDashboard, T::ICON_MD)))
            .child(div().flex_1().min_w_0().truncate().text_size(T::TEXT_12).font_weight(T::W_SEMIBOLD).text_color(T::text_secondary()).child(name))
            .child(w::icon_button(SharedString::from(format!("wg-open-{chat}-{id}")), IconName::Maximize2, "Open in the Widgets tab").on_click(move |_, _, cx| open_tab(&id2, cx))))
        .child(frame(&key, true, T::PANELS_INLINE_MAX, false, window, cx))
        .into_any_element()
}

/// The panels docked to a chat (.wg-dock): each a head (its title, which
/// folds it too; "approve"; the slot select; collapse; ×) over the panel at
/// its content's height (at most `max_h`). None when none is docked. For
/// the chat pane: at the top of its body.
pub fn dock(chat: &str, max_h: Pixels, window: &mut Window, cx: &mut App) -> Option<AnyElement> {
    let list = docks(chat, cx);
    if list.is_empty() { return None; }
    let project = rd(cx, |st| st.project.clone());
    let mut col = div().flex().flex_col().flex_none().w_full().bg(T::bg()).border_b_1().border_color(T::border());
    for (i, wv) in list.iter().enumerate() {
        let id = s(wv, "id");
        let folded = flag(wv, "collapsed");
        let (i1, i2, i3) = (id.clone(), id.clone(), id.clone());
        col = col.child(div().id(("wg-dock-head", i)).flex().flex_none().items_center().gap(T::SP_6).pl(T::SP_8).pr(T::SP_6).py(T::SP_2).bg(T::bg_secondary())
            .when(!folded, |d| d.border_b_1().border_color(T::border_subtle()))
            .child(div().id(("wg-dock-fold", i)).flex().flex_1().min_w_0().items_center().gap(T::SP_6).cursor_pointer().on_click(move |_, _, cx| collapse(&i1, !folded, cx))
                .child(div().text_color(T::accent_hover()).child(w::icon(IconName::LayoutDashboard, T::ICON_MD)))
                .child(div().flex_1().min_w_0().truncate().text_size(T::TEXT_11).font_weight(T::W_BOLD).text_color(T::text_secondary()).child(s(wv, "title").to_uppercase())))
            .when(flag(wv, "needsGrant"), |d| d.child(w::tag("APPROVE", "warn")))
            .child(slot_select(format!("wg-dock-slot-{chat}-{i}"), wv))
            .child(w::icon_button(("wg-dock-collapse", i), if folded { IconName::ChevronDown } else { IconName::ChevronUp }, if folded { "Expand" } else { "Collapse" }).on_click(move |_, _, cx| collapse(&i2, !folded, cx)))
            .child(w::icon_button(("wg-dock-x", i), IconName::X, "Close widget").on_click(move |_, _, cx| close(&i3, cx))));
        if !folded { col = col.child(frame(&key_of(&format!("dock:{chat}"), &project, &id, cx), true, max_h, true, window, cx)); }
    }
    Some(col.into_any_element())
}
