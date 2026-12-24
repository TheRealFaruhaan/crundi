//! "Reclaim space": what can go from this machine, each asked about first,
//! with what goes named.

use super::{ask, card, rules::Task, store::{self, Store}, tag, Ask};
use crate::services::kit;
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::json;

pub fn view(s: &Store) -> Vec<AnyElement> {
    let mut out: Vec<AnyElement> = vec![];
    if let Some(e) = &s.tasks.why { out.push(w::not_loaded("info-tasks-why", "the clean-ups", e, Some(w::act(|_, cx| store::load_tasks(cx)))).name("reclaiming space").icon(Ico::Server).again(s.tasks.is.is_some()).into_any_element()); }
    match &s.tasks.is {
        Some((_, l)) if l.is_empty() => out.push(card::empty(w::empty_state("Nothing to reclaim here").icon(Ico::Trash))),
        Some((_, l)) => out.push(l.iter().fold(w::list_card(), |c, t| c.block(row(t))).into_any_element()),
        None => {}
    }
    out
}

fn row(t: &Task) -> AnyElement {
    let id = t.id.clone();
    let kind = if t.danger { w::Kind::Danger } else { w::Kind::Default };
    let words = div().flex_1().min_w_0().flex().flex_col().gap(T::S_05).when(!t.has, |d| d.opacity(T::O_OFF))
        .child(div().flex().flex_wrap().items_center().gap(T::S_2).child(w::find::mark(t.label.clone())).child(div().font_weight(T::W_500).child(t.label.clone())).when(t.root, |d| d.child(tag("root"))))
        .child(div().text_size(T::TX_DESC).text_color(T::t2()).child(t.desc.clone()))
        .when(!t.under.is_empty(), |d| d.child(div().text_size(T::TX_META).text_color(T::t3()).child(t.under.clone())));
    div().id(ElementId::Name(format!("info-task-{}", t.id).into())).flex().items_center().gap(T::S_4).min_h(T::H_ROW - px(1.)).py(T::S_2).px(T::S_3).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1())
        .child(words)
        .child(div().flex().flex_none().items_center().gap(T::S_3)
            .child(div().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t2()).whitespace_nowrap().child(t.size.clone()))
            .child(w::disabled(w::small_button("info-task-go", t.verb(), None, kind), !t.has).on_click(move |_, window, cx| clear(&id, window, cx))))
        .into_any_element()
}

pub fn clear(id: &str, window: &mut Window, cx: &mut App) {
    let Some(t) = store::read(cx, |s| s.tasks.is.as_ref().and_then(|l| l.1.iter().find(|t| t.id == id && t.has).cloned())) else { return };
    let body = json!({ "id": t.id });
    ask(Ask { title: t.ask(), words: format!("{}{}", t.desc, if t.root { " It runs as root." } else { "" }), names: t.names.clone(), ok: t.verb(), danger: t.danger },
        move |cx, done| { let body = body.clone(); store::send(move |api| api.post("/api/maintenance", &body), cx, done) },
        |v, cx| {
            let freed = v.get("freed").and_then(serde_json::Value::as_f64);
            kit::ok(cx, &freed.map_or("Done".into(), |b| format!("Freed {}", super::rules::bytes(Some(b)))));
            store::load_tasks(cx);
            // The disk's figure moves with it.
            if let Some(w) = store::read(cx, |s| s.watch.clone()) { w.now(cx); }
        }, window, cx);
}
