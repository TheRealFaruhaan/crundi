//! Settings' pages Skills (page.rs, with its list and what talks with the
//! server) and Backup and restore (backup.rs, with "A backup is due" over the
//! app), and the first sign-in's "Restore from a backup instead" (restore.rs).
//!
//! kit.rs and sheet.rs are what these pages share with Cru's, Kid mode's and
//! the PIN's; common.rs what the other areas use too. The restore's state is
//! one Global (`Sk`); the pages hold their own.

pub mod common;
pub(crate) mod kit;
pub(crate) mod sheet;
mod backup;
mod list;
mod page;
mod restore;
mod sizes;
mod store;

use common::{Fields, HasFields};
use crate::compat::AreaEvent;
use crate::settings::pages::PageView;
use gpui::*;
use serde_json::{json, Value};

pub use restore::open_login_restore;

/// The restore's boxes the driver can type into.
const FIELDS: &[&str] = &["lr-endpoint", "lr-bucket", "lr-region", "lr-prefix", "lr-key", "lr-secret", "lr-pass"];

#[derive(Default)]
pub struct Sk {
    pub(crate) b: restore::Lr,
    pub(crate) f: Fields,
}

/// The handle to the state (a Global holds only it: ARCHITECTURE.md rule 1).
struct SkH(Entity<Sk>);
impl Global for SkH {}
impl HasFields for Sk {
    fn handle(cx: &App) -> Option<Entity<Sk>> { cx.try_global::<SkH>().map(|h| h.0.clone()) }
    fn fields(&mut self) -> &mut Fields { &mut self.f }
}

/// The state's entity (made on first use); the sign-in page observes it.
pub(crate) fn ent(cx: &mut App) -> Entity<Sk> {
    if let Some(h) = cx.try_global::<SkH>() { return h.0.clone(); }
    let e = cx.new(|_| Sk::default());
    cx.set_global(SkH(e.clone()));
    e
}

/// Change the state; what shows it draws again.
pub(crate) fn upd<R>(cx: &mut App, f: impl FnOnce(&mut Sk) -> R) -> R {
    let e = ent(cx);
    e.update(cx, |s, cx| { let r = f(s); cx.notify(); r })
}
/// Change what no view shows (no redraw).
pub(crate) fn quiet<R>(cx: &mut App, f: impl FnOnce(&mut Sk) -> R) -> R { let e = ent(cx); e.update(cx, |s, _| f(s)) }
pub(crate) fn get<R>(cx: &mut App, f: impl FnOnce(&Sk) -> R) -> R { let e = ent(cx); f(e.read(cx)) }
/// The state, while it is drawn (after `ent`).
pub(crate) fn st(cx: &App) -> &Sk { cx.global::<SkH>().0.read(cx) }

pub fn init(cx: &mut App) {
    let e = ent(cx);
    let due = backup::layer(cx);
    crundi_shell::register_overlay(cx, due);
    crundi_shell::register_login_restore(cx, &e, open_login_restore, login_restore);
}

/// Settings' pages Skills, and Backup and restore.
pub fn make_skills(_: &mut Window, cx: &mut App) -> Box<dyn PageView> { page::make(cx) }
pub fn make_backup(window: &mut Window, cx: &mut App) -> Box<dyn PageView> { backup::make(window, cx) }

/// The sign-in page's restore, in its box while open (None when closed).
pub fn login_restore(window: &mut Window, cx: &mut App) -> Option<AnyElement> { ent(cx); restore::lr_render(window, cx) }

/// No tab of its own: its pages are Settings'.
pub fn view(_tab: &str, _window: &mut Window, _cx: &mut App) -> Option<AnyView> { None }

pub fn on_event(e: &AreaEvent, cx: &mut App) {
    match e {
        AreaEvent::Server("backup", v) => backup::on_status(cx, v),
        AreaEvent::Connected(true) => backup::refresh(cx),
        _ => {}
    }
}
pub fn on_project(_alias: &str, _cx: &mut App) {}
pub fn on_signed_in(cx: &mut App) { backup::refresh(cx); }
pub fn on_signed_out(cx: &mut App) {
    sheet::shut(cx);
    upd(cx, |s| s.b.signed_out());
    backup::signed_out(cx);
}
/// ("A backup is due" does not stand on the page that says the same.)
pub fn on_tab(_tab: &str, cx: &mut App) { backup::due(cx); }

/// The driver's "ops:skills-*" actions (None: not mine). The pages' own
/// controls are Settings' (`settings-do`, `settings-field`).
///   skills-lr-open <server>       open the sign-in restore
///   skills-act lr-find|lr-go|lr-back
///   skills-field <name> <text>    type into the restore
///   skills-due run|skip|close     the notice's buttons
///   skills-url                    the last link opened
pub fn test_ui(name: &str, args: &[String], _window: &mut Window, cx: &mut App) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    if !name.starts_with("skills-") { return None; }
    ent(cx);
    match name {
        "skills-act" => restore::lr_act(cx, &a(0)),
        "skills-lr-open" => open_login_restore(cx, &a(0)),
        "skills-due" => return Some(json!({ "ok": backup::due_press(&a(0), cx) })),
        "skills-url" => return Some(json!({ "ok": true, "url": common::last_opened() })),
        "skills-field" => match (a(0).as_str(), a(1)) {
            ("lr-vhost", v) => upd(cx, |s| s.b.lr_vhost = v == "true"),
            ("lr-picked", v) => upd(cx, |s| s.b.lr_picked = v.parse().unwrap_or(0)),
            (k, v) => match FIELDS.iter().find(|x| **x == k) {
                Some(k) => upd(cx, |s| s.f.set(k, v)),
                None => return Some(json!({ "ok": false, "error": "unknown field" })),
            },
        },
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

/// This screen's part of the area's props (under "skills").
pub fn props(_window: &mut Window, cx: &mut App) -> Value {
    ent(cx);
    json!({ "due": backup::due_shows(cx), "restore": restore::props(cx) })
}

// 4a: these go with settings/legacy.rs, which draws them where no page does.
pub(crate) fn skills_section(_: crate::rows::Want, _: &mut Window, _: &mut App) -> crate::rows::Parts { crate::rows::Parts::one(div()) }
pub(crate) fn usage_section(w: crate::rows::Want, window: &mut Window, cx: &mut App) -> crate::rows::Parts { skills_section(w, window, cx) }
pub(crate) fn backup_section(w: crate::rows::Want, window: &mut Window, cx: &mut App) -> crate::rows::Parts { skills_section(w, window, cx) }
pub(crate) fn open_row_y() -> Option<Pixels> { None }
