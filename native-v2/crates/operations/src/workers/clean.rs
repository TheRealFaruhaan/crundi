//! A cleanup (`cleanCard`): each thing asked for with how it went, what it
//! freed or why it stayed; put away once it is over.

use super::{sizes, store::{self, Store}};
use crate::services::kit;
use crundi_core::workers::{self as rules, Tone};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};

/// The cleanup to show: the one under way, or the last until it is put away.
pub fn shown<'a>(s: &Store, storage: &'a Value) -> Option<&'a Value> { storage.get("clean").filter(|c| c.is_object() && !s.seen.contains(&kit::s(c, "req"))) }

fn row(i: usize, icon: Ico, tone: Hsla, name: String, sub: String, errors: Vec<String>, freed: i64) -> Div {
    div().w_full().flex().items_center().gap(T::S_2).min_h(T::H_ROW).py(sizes::PAD_6).px(T::S_3).border_t_1().border_color(T::line()).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1())
        .child(div().flex_none().w(sizes::CARD_ICON).flex().justify_center().text_color(tone).child(w::ico(icon, T::IC_TAB)))
        .child(div().flex_1().min_w_0().flex().flex_col()
            .child(w::find::mark(name.clone())).child(div().id(("name", i)).truncate().font_weight(T::W_500).child(name))
            .child(div().text_size(T::TX_META).text_color(T::t2()).child(sub))
            .when(!errors.is_empty(), |d| d.child(div().mt(T::S_05).font_family(T::MONO_DS).text_size(T::TX_SMALL).line_height(relative(sizes::ERR_LH)).text_color(T::t3()).children(errors.into_iter().take(5).map(|e| div().child(e))))))
        .when(freed > 0, |d| d.child(div().flex_none().font_family(T::MONO_DS).child(rules::size(freed as f64))))
}

pub fn card(s: &Store, storage: &Value) -> Option<Stateful<Div>> {
    let c = shown(s, storage)?;
    let run = kit::s(c, "state") == "running";
    let null = Value::Null;
    let report = storage.get("report").unwrap_or(&null);
    let rows = rules::clean_rows(storage);
    let words = |r: &rules::CleanRow| r.result.map(rules::result_words);
    let bad = rows.iter().any(|r| words(r).is_some_and(|w| !w.ok));
    let head = rules::clean_head(storage);
    let req = kit::s(c, "req");
    let edge = if bad { Hsla { a: sizes::WARN_EDGE, ..T::warn() } } else { T::line() };
    Some(div().id("workers-clean").role(Role::Status).aria_label(head.clone()).mt(T::S_2).w_full().min_w_0().flex().flex_col().flex_none().rounded(T::R_CARD).border_1().border_color(edge).bg(T::bg2())
        .child(div().flex().flex_none().items_center().gap(T::S_2).h(T::H_FIELD).px(T::S_3).text_size(T::TX).font_weight(T::W_500).text_color(if bad { T::warn() } else { T::t1() })
            .when(run, |d| d.child(w::spinner(T::SPIN)))
            .child(w::find::mark(head.clone())).child(div().min_w_0().truncate().child(super::kit::figures(&head).el(None)))
            .when(run, |d| d.child(div().flex_none().font_family(T::MONO_DS).font_weight(T::W_400).text_size(T::TX_META).text_color(T::t3()).child(rules::clean_count(storage))))
            .child(w::bar_space())
            .when(!run, |d| d.child(w::row_icon_button("workers-clean-seen", IconName::X, "Put it away").on_click(move |_, _, cx| store::put_away(&req, cx)))))
        .children(rows.iter().enumerate().map(|(i, r)| {
            let wd = words(r);
            let (icon, tone) = match &wd {
                None => (Ico::Clock, if bad { T::warn() } else { T::t3() }),
                Some(w) if w.ok => (Ico::Check, T::t2()),
                Some(w) => (Ico::AlertCircle, if w.tone == Tone::Bad { T::bad() } else { T::warn() }),
            };
            row(i, icon, tone, s.names.row_name(&r.id, r.result, report), rules::clean_row_sub(r, run), wd.as_ref().and_then(|w| w.errors.clone()).unwrap_or_default(), wd.map_or(0, |w| w.freed))
        })))
}

pub fn props(s: &Store, storage: &Value) -> Value {
    let Some(c) = shown(s, storage) else { return Value::Null };
    let run = kit::s(c, "state") == "running";
    let report = storage.get("report").cloned().unwrap_or_default();
    json!({ "running": run, "head": rules::clean_head(storage), "count": rules::clean_count(storage), "rows": rules::clean_rows(storage).iter().map(|r| json!([s.names.row_name(&r.id, r.result, &report), rules::clean_row_sub(r, run)])).collect::<Vec<_>>() })
}
