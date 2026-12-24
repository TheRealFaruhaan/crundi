//! A lock that is old: once it was accepted, a passphrase is offered in its
//! place, one dialog at a time. What was typed is kept in the offer alone.

use super::{form::{self, Job}, rules::Lock};
use crate::services::kit;
use crundi_shell::caps;
use crundi_widgets as w;
use gpui::*;
use std::{cell::RefCell, collections::VecDeque};

thread_local! { static WAIT: RefCell<VecDeque<Job>> = const { RefCell::new(VecDeque::new()) }; }

/// `typed`: the lock just accepted. (A server that cannot change one is not asked.)
pub fn offer(id: &str, name: &str, lock: Lock, typed: &str, cx: &mut App) {
    if id.is_empty() || typed.is_empty() || caps::has(cx, "secret-upgrade") != Some(true) { return; }
    WAIT.with(|q| q.borrow_mut().push_back(Job::Relock { id: id.into(), name: name.into(), lock, old: typed.into() }));
    cx.defer(next);
}

/// The next one, once no dialog of the tab's is up. Another screen's is not
/// covered: its row's tag goes on saying it.
pub fn next(cx: &mut App) {
    if form::is_open(cx) { return; }
    let Some(job) = WAIT.with(|q| q.borrow_mut().pop_front()) else { return };
    kit::with_window(cx, |window, cx| if !w::dialog_open(window, cx) { form::open(job, window, cx); });
}

pub fn forget() { WAIT.with(|q| q.borrow_mut().clear()); }
