//! What another area puts over a chat's message box: a factory's cards over
//! the Director's (docs/build/redesign-8-4a.md 10.3; the web's `opts.band`).
//! It stands over the queue and the attachments, as wide as the box, as high
//! as its view (which scrolls in itself when it is too high).
//!
//! One area provides it: `provide(cx, make)`, where `make` is asked once for
//! each message box with its chat's id, and answers the view that stands
//! there (`Over`) or None. When that answer may be another one (a run began,
//! ended, or got another chat), the area calls `changed`; when the view has
//! something to show now, or nothing any more, `shown`. What the view shows is
//! its own: it observes its run itself, so the message box draws nothing for it.

use crate::composer::Composer;
use gpui::*;
use std::rc::Rc;

/// What stands over a message box, and whether it has something to show (with
/// nothing it takes no room).
#[derive(Clone)]
pub struct Over { pub view: AnyView, pub shows: Rc<dyn Fn(&App) -> bool> }

type Make = Rc<dyn Fn(&str, &mut Window, &mut App) -> Option<Over>>;

/// A message box and what stands over it.
struct Placed { chat: String, at: WeakEntity<Composer>, over: Option<Over> }

#[derive(Default)]
struct Band { make: Option<Make>, placed: Vec<Placed> }
impl Global for Band {}

/// Who answers for the band of a chat.
pub fn provide(cx: &mut App, make: impl Fn(&str, &mut Window, &mut App) -> Option<Over> + 'static) { cx.default_global::<Band>().make = Some(Rc::new(make)); changed(cx, None); }

/// What stands over this chat's boxes (None: over any) may be something else
/// now: it is asked for again as they draw.
pub fn changed(cx: &mut App, chat: Option<&str>) {
    let b = cx.default_global::<Band>();
    let (gone, kept): (Vec<Placed>, Vec<Placed>) = std::mem::take(&mut b.placed).into_iter().partition(|p| chat.is_none_or(|c| c == p.chat));
    b.placed = kept;
    for c in gone.into_iter().filter_map(|p| p.at.upgrade()) { c.update(cx, |_, cx| cx.notify()); }
}

/// The view over this chat's boxes has something to show now, or nothing any more.
pub fn shown(cx: &mut App, chat: &str) {
    let at: Vec<_> = cx.default_global::<Band>().placed.iter().filter(|p| p.chat == chat).filter_map(|p| p.at.upgrade()).collect();
    for c in at { c.update(cx, |_, cx| cx.notify()); }
}

/// The band over a message box, placed by it.
pub(crate) fn place(chat: &str, window: &mut Window, cx: &mut Context<Composer>) -> Option<AnyElement> {
    let make = cx.try_global::<Band>()?.make.clone()?;
    let me = cx.entity_id();
    let have = cx.global::<Band>().placed.iter().find(|p| p.at.entity_id() == me && p.chat == chat).map(|p| p.over.clone());
    let over = have.unwrap_or_else(|| {
        let over = make(chat, window, cx);
        let at = cx.weak_entity();
        let b = cx.global_mut::<Band>();
        b.placed.retain(|p| p.at.entity_id() != me && p.at.upgrade().is_some());
        b.placed.push(Placed { chat: chat.into(), at, over: over.clone() });
        over
    }).filter(|o| (o.shows)(cx))?;
    Some(div().id("chat-band").w_full().min_w_0().child(over.view).into_any_element())
}
