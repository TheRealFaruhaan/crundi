//! The view strip, and the pieces the views share.

use super::*;

pub(super) fn chip_act(act: &str, target: &str, cx: &mut App) {
    match act {
        "open" => open_detail(target, cx),
        "url" => open_url(cx, target),
        _ => {}
    }
}

/// A chip (.dk-chip): its text, tone ("", ok, warn, bad, fwd), what a click
/// does ("" nothing, "open" a container by name, "url" a link, "watch"
/// nothing: the watched mark), its tooltip.
#[derive(Clone, Default)]
pub(super) struct Chip { pub(super) text: String, pub(super) tone: &'static str, pub(super) act: &'static str, pub(super) target: String, pub(super) tip: String }

pub(super) fn chip(text: &str, tone: &'static str, act: &'static str, target: &str) -> Chip {
    Chip { text: text.into(), tone, act, target: target.into(), tip: String::new() }
}

pub(super) fn fwd_chip(f: &Value) -> Chip {
    let mut c = chip(&ss(f, "host"), "fwd", "url", &ss(f, "url"));
    c.tip = format!("Forward: {}{}", ss(f, "url"), if t(f, "public") { " (public)" } else { "" });
    c
}

pub(super) fn kv(k: &str, v: &str) -> (String, String) { (k.to_string(), v.to_string()) }
pub(super) fn state_ink(s: &str) -> Hsla {
    match s { "running" => T::green(), "paused" | "unhealthy" => T::yellow(), "restarting" => T::accent(), "dead" => T::red(), _ => T::text_muted() }
}

/// A state dot with its ring (.dk-dot).
pub(super) fn dk_dot(state: &str) -> Div {
    let ring = match state { "running" => T::green_dim(), "paused" | "unhealthy" => T::yellow_dim(), _ => gpui::transparent_black() };
    div().flex_none().size(T::SP_8 + T::SP_6).rounded_full().bg(ring).flex().items_center().justify_center().child(w::dot(state_ink(state)))
}

pub(super) fn quiet(text: impl Into<SharedString>) -> Div { div().text_size(T::TEXT_12).text_color(T::text_muted()).child(text.into()) }
pub(super) fn group_title(text: impl Into<SharedString>) -> Div { div().text_size(T::TEXT_10).text_color(T::text_muted()).child(text.into()) }
pub(super) fn mono_sub(text: impl Into<SharedString>) -> Div { div().truncate().font_family(T::MONO).text_size(T::TEXT_11).text_color(T::text_muted()).child(text.into()) }
/// A centred empty state: an icon, a title, a hint (.dk-empty).
pub(super) fn dk_empty(icon: IconName, title: impl Into<SharedString>, hint: impl Into<SharedString>) -> Div {
    let hint: SharedString = hint.into();
    div().flex().flex_col().items_center().gap(T::SP_8).py(T::SP_40).px(T::SP_24)
        .child(div().text_color(T::text_muted()).opacity(0.4).child(w::icon(icon, T::SP_40)))
        .child(div().text_size(T::TEXT_15).font_weight(T::W_SEMIBOLD).text_color(T::text()).child(title.into()))
        .when(!hint.is_empty(), |d| d.child(div().text_size(T::TEXT_13).text_color(T::text_muted()).child(hint)))
}

/// A bordered list of rows (.dk-list).
pub(super) fn dk_list() -> Div { div().flex().flex_col().rounded(T::R_FIELD).border_1().border_color(T::border()).bg(T::bg_card()).overflow_hidden() }

/// A titled section box (.dk-sec).
pub(super) fn dk_sec(title: &str) -> Div {
    div().flex().flex_col().min_w_0().overflow_hidden().gap(T::SP_6).p(T::SP_12).rounded(T::R_FIELD).bg(T::bg_secondary()).border_1().border_color(T::border())
        .when(!title.is_empty(), |d| d.child(div().text_size(T::TEXT_10).font_weight(T::W_SEMIBOLD).text_color(T::text_muted()).child(title.to_string())))
}

pub(super) fn dk_kv(k: &str, v: &str, hid: bool) -> Div {
    div().flex().gap(T::SP_8).text_size(T::TEXT_12)
        .child(div().flex_none().w(T::DOCKER_KV_W).text_color(T::text_muted()).child(k.to_string()))
        .child(div().flex_1().min_w_0().overflow_hidden().text_color(if hid { T::text_muted() } else { T::text() }).when(hid, |d| d.italic()).when(!hid, |d| d.font_family(T::MONO)).child(v.to_string()))
}

pub(super) fn row_frame(id: impl Into<ElementId>) -> Stateful<Div> {
    div().id(id).flex().items_center().gap(T::SP_12).min_h(T::CONTROL + T::SP_8).px(T::SP_12).py(T::SP_8)
}

pub(super) fn chip_el(id: impl Into<ElementId>, c: &Chip) -> AnyElement {
    let tone = match c.tone { "ok" => "ok", "warn" => "warn", "bad" => "error", "fwd" => "accent", _ => "" };
    let mut label = c.text.clone();
    if c.tone == "fwd" { label = format!("\u{2197} {label}"); }
    // The watched mark carries its bell (icon('bell') + 'watched').
    let el = div().id(id).flex_none().child(if c.act == "watch" { w::icon_tag(IconName::Bell, label, tone) } else { w::tag(label, tone) });
    let el = w::tip(el, c.tip.clone());
    if c.act == "open" || c.act == "url" {
        let (a, tg) = (c.act, c.target.clone());
        el.cursor_pointer().on_click(move |_, _, cx| { cx.stop_propagation(); chip_act(a, &tg, cx); }).into_any_element()
    } else { el.into_any_element() }
}

pub(super) fn chips_el(prefix: &str, i: usize, chips: &[Chip]) -> Div {
    let p = SharedString::from(prefix.to_string());
    div().flex().flex_wrap().items_center().gap(T::SP_4).children(chips.iter().enumerate().map(|(j, c)| chip_el((p.clone(), i * 64 + j), c)))
}

pub(super) fn num_col(width: Pixels, v: String, l: &'static str) -> Div {
    div().flex_none().w(width).flex().flex_col().items_end()
        .child(div().font_family(T::MONO).text_size(T::TEXT_12).text_color(T::text_secondary()).child(v.clone()))
        .when(!v.is_empty(), |d| d.child(div().text_size(T::TEXT_10).text_color(T::text_muted()).child(l)))
}

/// An element in a flex column filling the rest (a scrolling page in the detail).
pub(super) trait IntoDiv { fn into_div(self) -> Div; }

impl IntoDiv for AnyElement { fn into_div(self) -> Div { div().flex().flex_col().flex_1().min_w_0().min_h_0().child(self) } }

impl Docker {
    pub(super) fn render_nav(&self, cx: &mut Context<Self>) -> Div {
        let on = if self.detail.is_some() { usize::MAX } else { VIEWS.iter().position(|v| v.0 == self.view).unwrap_or(0) };
        let tabs = VIEWS.iter().map(|(k, l, ic)| w::SegTab { icon: Some(*ic), label: (*l).into(), count: self.count(k).into(), alert: false }).collect();
        let _ = cx;
        div().flex().flex_none().items_center().gap(T::SP_8).px(T::SP_16).py(T::SP_10).border_b_1().border_color(T::border())
            .child(w::seg_tabs("dk-nav", tabs, on, |i, window, cx| set_view(VIEWS[i].0, window, cx)))
            .child(div().flex_1().min_w_0())
            .when(self.detail.is_none() && self.view != "system", |d| d.children(self.inputs.as_ref().map(|i| div().w(T::DOCKER_FILTER_W).child(w::input(&i.filter)))))
            .child(w::icon_button("dk-refresh", IconName::RefreshCw, "Refresh").on_click(|_, _, cx| refresh(cx)))
    }
}
