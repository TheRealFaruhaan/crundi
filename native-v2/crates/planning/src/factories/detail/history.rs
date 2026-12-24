//! A department's history: which one, how it stands, its lanes, its rounds.

use super::{block, hint, lanes::lanes, rrow, sizes as z, History};
use crate::factories::run::bar::to_page;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

pub fn view(d: &History, _: &mut Window, _: &mut App) -> AnyElement {
    let head = w::sect("run-history", "Department history");
    if d.options.is_empty() { return block(head).child(hint("This factory has no departments or branches")).into_any_element(); }
    let ids: Vec<String> = d.options.iter().map(|o| o.0.clone()).collect();
    let at = d.options.iter().position(|o| o.0 == d.on);
    let pick = w::select("run-dept", d.options.iter().map(|o| o.1.clone().into()).collect(), at, "Department", false, move |i, window, cx| { let id = ids[i].clone(); to_page(move |p, cx| p.dept(&id, cx))(window, cx) });
    let rounds = w::sect("run-rounds", "Rounds").n(d.rounds.len()).folds(d.open, to_page(|p, cx| p.fold("rounds", cx)));
    block(head.right(div().w(z::SELECT_W).child(pick)))
        .child(div().text_size(T::TX_DESC).text_color(T::t2()).child(d.line.clone()))
        .child(div().flex().flex_wrap().gap(T::S_6)
            .child(w::stat("Branches out", d.out.to_string()).of(format!(" of {}", d.branches)).bare())
            .child(w::stat("To read", d.unread.to_string()).bare())
            .child(w::stat("Cost", d.cost.clone()).bare()))
        .child(lanes(&d.lanes))
        .child(div().mx(-T::S_2).child(rounds))
        .when(d.open, |b| {
            let last = d.rounds.len().saturating_sub(1);
            b.when(d.rounds.is_empty(), |b| b.child(hint("No round has gone out yet")))
                .child(div().w_full().min_w_0().flex().flex_col().children(d.rounds.iter().enumerate().map(|(i, r)| rrow(("run-round", i), r.dot, r.head.clone(), r.sub.clone(), r.time.clone(), i == last))))
        })
        .into_any_element()
}
