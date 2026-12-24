//! Activity: the answered requests, and every change in a log that is read
//! and searched, not a list of cards.

use super::{networks as net, rules, store::Store};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;

pub fn view(st: &Store, log: &Entity<w::LogView>, n: usize) -> Vec<AnyElement> {
    let proj = |a: &str| st.project_name(a);
    let mut out: Vec<AnyElement> = vec![];
    let done = rules::answered(st.d(), &proj, st.now);
    if !done.is_empty() {
        out.push(div().child(w::sect("hp-answered", "Requests").n(done.len())).child(div().mt(T::S_1).children(done.into_iter().map(|(id, dot, title, sub, said)| w::lrow(ElementId::Name(format!("hp-ans-{id}").into()), title).dot(dot, false).sub(sub).rt(said, "")))).into_any_element());
    }
    let sect = w::sect("hp-changes", "Changes");
    out.push(div().child(if n > 0 { sect.n(n) } else { sect }).child(div().mt(T::S_2).child(if n > 0 { w::output_box(log).into_any_element() } else { net::para("Nothing yet. Every grant and every change is written here.").into_any_element() })).into_any_element());
    out
}
