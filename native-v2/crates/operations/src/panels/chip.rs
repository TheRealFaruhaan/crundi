//! The top bar's chips, their fold and the chip's popover.

use super::*;
use crundi_theme::{IconName, T};
use gpui::prelude::FluentBuilder as _;

/// A dotted path into a value (a chip's value).
pub fn path_get<'a>(v: &'a Value, path: &str) -> Option<&'a Value> {
    if path.is_empty() { return Some(v); }
    path.split('.').try_fold(v, |cur, p| cur.get(p))
}

/// A chip's value as text: at most 60 characters, objects as JSON.
pub fn chip_text(v: Option<&Value>) -> String {
    let t = match v { None | Some(Value::Null) => String::new(), Some(Value::String(x)) => x.clone(), Some(o) => o.to_string() };
    t.chars().take(60).collect()
}

/// A chip's tone from its value (the web's toneOf): `chip.tone` maps the
/// value at its path to a tone, else its `else`; only the design system's
/// tones count (ok, warn, bad, info a coloured dot; default, muted the plain one).
pub fn chip_tone(w: &Value, value: &Value) -> String {
    let Some(t) = w.get("chip").and_then(|c| c.get("tone")).filter(|t| t.get("map").is_some_and(|m| m.is_object())) else { return String::new() };
    let key = path_get(value, t.get("path").and_then(|p| p.as_str()).unwrap_or("")).filter(|k| !k.is_null());
    let key = key.map(|k| match k { Value::String(x) => x.clone(), o => o.to_string() });
    let tone = key.and_then(|k| t["map"].get(&k).cloned()).unwrap_or_else(|| t.get("else").cloned().unwrap_or(Value::Null));
    let tone = match tone { Value::String(x) => x, Value::Null => String::new(), o => o.to_string() };
    if ["ok", "warn", "bad", "info", "default", "muted"].contains(&tone.as_str()) { tone } else { String::new() }
}

pub(crate) fn load_chip_value(wv: &Value, cx: &mut App) {
    let Some(chip) = wv.get("chip").filter(|c| c.is_object()) else { return };
    let source = s(chip, "source");
    if source.is_empty() { return; }
    let path = s(chip, "path");
    let id = s(wv, "id");
    let p = with(cx, |st| st.project.clone());
    let q = format!("/api/widgets/data?project={}&id={}&source={}", enc(&p), enc(&id), enc(&source));
    let wv2 = wv.clone();
    crundi_shell::call(cx, move |api| api.get(&q), move |r, cx| {
        let Ok(d) = r else { return };
        let entry = if ok_of(&d) { d.get("data").and_then(|x| x.get(&source)).and_then(|e| e.get("value")) } else { None };
        let text = chip_text(entry.and_then(|v| path_get(v, &path)));
        let tone = entry.map(|v| chip_tone(&wv2, v)).unwrap_or_default();
        with(cx, |st| { st.chip_tones.insert(id.clone(), tone); st.chip_values.insert(id, text); });
        bump(cx);
    });
}

pub(crate) fn open_pop(id: &str, cx: &mut App) { with(cx, |st| st.pop = id.to_string()); bump(cx); }
pub(crate) fn close_pop(cx: &mut App) { with(cx, |st| st.pop.clear()); bump(cx); }

/// The top bar's chips (.wf-chips, crundi-widgets.js paintChips): one per
/// panel placed there, 28 high, a hairline, up to 260: a status dot when the
/// panel names a tone, its label `t3`, its value mono `t1`, "approve" while
/// it waits; a click opens its popover. Folded by the bar's fit (step 1,
/// shlChipsFit) into one "Widgets n" chip whose menu lists them, with a
/// `warn` dot while a folded one waits. Step 1 is told what folding gives
/// back: both forms are drawn hidden and measured. None when no panel is a chip.
pub fn chips(_window: &mut Window, cx: &mut App) -> Option<AnyElement> {
    let (p, list, values, tones, pop) = rd(cx, |st| (st.project.clone(), st.widgets.clone(), st.chip_values.clone(), st.chip_tones.clone(), st.pop.clone()));
    let live = live_chats(&p, cx);
    let chips: Vec<Value> = list.iter().filter(|w| place_of(w, &live) == "chip").cloned().collect();
    if chips.is_empty() { crundi_shell::fold_saves(1, px(0.), cx); return None; }
    let folded = crundi_shell::top_fold(cx).chips;
    let row_of = |id_base: &'static str, chips: &[Value]| -> Div {
        let mut row = div().flex().flex_none().items_center().gap(T::SP_6);
        for (i, wv) in chips.iter().enumerate() {
            let id = s(wv, "id");
            let grant = flag(wv, "needsGrant");
            let label = wv.get("chip").map(|c| s(c, "label")).filter(|l| !l.is_empty()).unwrap_or_else(|| s(wv, "title"));
            let value = values.get(&id).cloned().unwrap_or_default();
            let tone = tones.get(&id).cloned().unwrap_or_default();
            let tip = format!("{}{}", s(wv, "title"), if grant { ", waiting for your approval" } else { "" });
            let open = pop == id;
            let dot = |c: Hsla| div().flex_none().size(T::CHIP_DOT).rounded_full().bg(c);
            let el = div().id((id_base, i)).flex().flex_none().items_center().gap(T::SP_6).max_w(T::CHIP_MAX).h(T::H_SM).px(T::CHIP_PX)
                .rounded(T::R_CTL).border_1().border_color(T::line()).text_size(T::TX_META).text_color(T::t2()).whitespace_nowrap().cursor_pointer()
                .when(open, |d| d.bg(T::bg3())).when(!open, |d| d.hover(|d| d.bg(T::bg2()).border_color(T::line_2())))
                .when(!tone.is_empty(), |d| d.child(dot(match tone.as_str() { "ok" => T::ok(), "warn" => T::warn(), "bad" => T::bad(), "info" => T::t2(), _ => T::t3() })))
                .child(div().flex_shrink(1.).min_w_0().truncate().text_color(T::t3()).child(label.clone()))
                .when(!value.is_empty(), |d| d.child(div().flex_shrink(1.).min_w_0().truncate().font_family(T::MONO_DS).text_color(T::t1()).child(value)))
                .when(grant, |d| d.child(w::tag("approve", "warn")))
                .child(w::find::label_mark(tip.clone()))
                .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                .on_click(move |_, _, cx| if rd(cx, |st| st.pop == id) { close_pop(cx) } else { open_pop(&id, cx) });
            row = row.child(w::tip(el, tip));
        }
        row
    };
    // The fold: "Widgets" and how many (.shl-chipfold), a warn dot while one of them waits.
    let wait = chips.iter().any(|w| flag(w, "needsGrant"));
    let n = chips.len();
    let fold_of = |id: &'static str| div().id(id).relative().flex().flex_none().items_center().gap(T::SP_6).h(T::H_SM).px(T::S_3)
        .rounded(T::R_CTL).border_1().border_color(T::line()).text_size(T::TX_META).text_color(T::t3()).cursor_pointer()
        .hover(|d| d.bg(T::bg2()))
        .when(wait, |d| d.child(w::status_dot("warn", false)))
        .child("Widgets").child(div().font_family(T::MONO_DS).text_color(T::t1()).child(n.to_string()));
    let shown: AnyElement = if folded {
        let rows: Vec<w::MenuRow> = chips.iter().map(|wv| {
            let id = s(wv, "id");
            let (title, label) = (s(wv, "title"), wv.get("chip").map(|c| s(c, "label")).unwrap_or_default());
            let value = values.get(&id).cloned().unwrap_or_default();
            let lv = if label.is_empty() || label == title { value } else if value.is_empty() { label } else { format!("{label} {value}") };
            let r = w::MenuRow::item(id, title).icon(IconName::LayoutGrid).value(lv);
            if flag(wv, "needsGrant") { r.tag("approve", "warn") } else { r }
        }).collect();
        let tip = if wait { "Widgets, one waiting for your approval" } else { "Widgets" };
        w::tip(fold_of("shl-chipfold")
            .child(canvas(|b, _, _| FOLD_AT.with(|f| f.set(Some(b))), |_, _, _, _| {}).absolute().inset_0())
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .on_click(move |_, _, cx| {
                let Some(b) = FOLD_AT.with(|f| f.get()) else { return };
                w::open_menu(cx, w::Placement::BelowEnd(b), rows.clone(), w::MenuOpts { opener: Some("shl-chipfold".into()), ..Default::default() }, |id, _, cx| open_pop(&id, cx));
            }), tip).into_any_element()
    } else { row_of("wg-chip", &chips).into_any_element() };
    // What step 1 gives back: the row less the fold, both drawn hidden (items_start: a column
    // stretches its children to the widest, and both would measure the same).
    let widths: std::rc::Rc<std::cell::Cell<[f32; 2]>> = Default::default();
    let probe = |k: usize, el: AnyElement, ws: std::rc::Rc<std::cell::Cell<[f32; 2]>>| div().flex().flex_none().child(el)
        .child(canvas(move |b, _, _| { let mut a = ws.get(); a[k] = f32::from(b.size.width); ws.set(a); }, |_, _, _, _| {}).absolute().inset_0());
    let w2 = widths.clone();
    let hidden = div().absolute().top_0().left_0().invisible().flex().flex_col().items_start()
        .child(probe(0, row_of("wg-chip-m", &chips).into_any_element(), widths.clone()))
        .child(probe(1, fold_of("shl-chipfold-m").into_any_element(), widths.clone()))
        .child(canvas(move |_, _, cx| { let a = w2.get(); if a[0] > 0. { crundi_shell::fold_saves(1, px((a[0] - a[1]).max(0.)), cx); } }, |_, _, _, _| {}).size_0());
    Some(div().relative().flex().flex_none().items_center().child(shown).child(hidden).into_any_element())
}

thread_local! { static FOLD_AT: std::cell::Cell<Option<Bounds<Pixels>>> = const { std::cell::Cell::new(None) }; }

/// This screen's overlays over the window: a chip's popover (.wg-pop: its
/// head, title, slot select, ×, over the panel; the backdrop closes it),
/// and the driver's look at an inline card. None when neither is open.
pub fn overlay(window: &mut Window, cx: &mut App) -> Option<AnyElement> {
    let (pop, preview, project) = rd(cx, |st| (by_id(st, &st.pop), st.preview.clone(), st.project.clone()));
    if pop.is_none() && preview.1.is_empty() { return None; }
    let vp = window.viewport_size();
    let mut root = div().absolute().top_0().left_0().w(vp.width).h(vp.height);
    if let Some(pw) = pop {
        let id = s(&pw, "id");
        let pop_w = T::PANELS_POP_W.min(vp.width - T::SP_24);
        let pop_h = T::PANELS_POP_H.min(vp.height - T::TOPBAR_H - T::SP_24);
        root = root
            .child(div().id("wg-pop-back").occlude().absolute().inset_0().bg(T::scrim()).on_mouse_down(MouseButton::Left, |_, _, cx| close_pop(cx)))
            .child(div().id("wg-pop").occlude().absolute().top(T::TOPBAR_H + T::SP_8).right(T::SP_12).w(pop_w).h(pop_h)
                .flex().flex_col().rounded(T::R_CARD).border_1().border_color(T::border()).bg(T::bg()).overflow_hidden()
                .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                // What is under the scrim is out of sight (the toast keeps off the popover's controls).
                .child(w::find::cover())
                .child(div().flex().flex_none().items_center().gap(T::SP_6).pl(T::SP_8).pr(T::SP_6).py(T::SP_2).bg(T::bg_secondary()).border_b_1().border_color(T::border_subtle())
                    .child(div().text_color(T::accent_hover()).child(w::icon(IconName::LayoutDashboard, T::ICON_MD)))
                    .child(div().flex_1().min_w_0().truncate().text_size(T::TEXT_11).font_weight(T::W_BOLD).text_color(T::text_secondary()).child(s(&pw, "title").to_uppercase()))
                    .child(slot_select("wg-pop-slot", &pw))
                    .child(w::icon_button("wg-pop-x", IconName::X, "Close").on_click(|_, _, cx| close_pop(cx))))
                .child(frame(&key_of("pop", &project, &id, cx), false, T::PANELS_INLINE_MAX, true, window, cx)));
    }
    if !preview.1.is_empty() {
        let card = inline_card(&preview.0, &preview.1, &preview.2, window, cx);
        root = root.child(div().absolute().top(T::TOPBAR_H + T::SP_48).left((vp.width - T::PANELS_POP_W - T::SP_48) / 2.).w(T::PANELS_POP_W + T::SP_48)
            .p(T::SP_16).rounded(T::R_CARD).bg(T::bg()).child(card));
    }
    Some(deferred(anchored().position(point(px(0.), px(0.))).child(root)).with_priority(1).into_any_element())
}
