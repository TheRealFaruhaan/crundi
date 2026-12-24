//! The small forms the run's controls open: Pause with its two ways, Recover
//! with a note for the team; and the question before a PC's steps move here.

use super::super::run_store::{self, Run};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::*;
use serde_json::json;

enum Open { Pause { on_reset: bool }, Recover { note: Entity<w::TextareaState> } }

/// The popover of a run's controls: one at a time, over what opened it.
pub(in super::super) struct RunPop { run: Entity<Run>, open: Option<(Open, Bounds<Pixels>)>, focus: FocusHandle, back: Option<FocusHandle> }

impl RunPop {
    pub(in super::super) fn new(run: &Entity<Run>, cx: &mut App) -> Entity<RunPop> { let run = run.clone(); cx.new(|cx| RunPop { run, open: None, focus: cx.focus_handle(), back: None }) }
    pub(in super::super) fn word(&self) -> &'static str { match &self.open { None => "", Some((Open::Pause { .. }, _)) => "pause", Some((Open::Recover { .. }, _)) => "recover" } }

    fn show(&mut self, o: Open, at: Bounds<Pixels>, window: &mut Window, cx: &mut Context<Self>) {
        self.back = window.focused(cx);
        self.open = Some((o, at));
        let f = self.focus.clone();
        window.focus(&f, cx);
        cx.notify();
    }
    /// (Its own button again shuts it.)
    pub(in super::super) fn pause(&mut self, at: Bounds<Pixels>, window: &mut Window, cx: &mut Context<Self>) {
        if self.word() == "pause" { return self.close(window, cx); }
        self.show(Open::Pause { on_reset: false }, at, window, cx);
    }
    pub(in super::super) fn recover(&mut self, at: Bounds<Pixels>, window: &mut Window, cx: &mut Context<Self>) {
        if self.word() == "recover" { return self.close(window, cx); }
        let note = cx.new(|cx| w::TextareaState::new(window, cx).placeholder("Anything the team should know (optional)"));
        self.show(Open::Recover { note: note.clone() }, at, window, cx);
        note.update(cx, |n, cx| n.focus(window, cx));
    }
    pub(in super::super) fn close(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.open.take().is_none() { return; }
        // The keys go back to what opened it.
        if let Some(f) = self.back.take() { window.focus(&f, cx); }
        cx.notify();
    }
    /// Its answer: "finish" and "now" for Pause, "" for Recover.
    pub(in super::super) fn go(&mut self, mode: &'static str, window: &mut Window, cx: &mut Context<Self>) {
        let (key, body) = match &self.open {
            Some((Open::Pause { on_reset }, _)) => ("ctl:pause", json!({ "action": "pause", "mode": mode, "resumeOnReset": on_reset })),
            Some((Open::Recover { note }, _)) => ("ctl:recover", json!({ "action": "recover", "note": note.read(cx).value().to_string() })),
            None => return,
        };
        self.close(window, cx);
        let run = self.run.clone();
        cx.defer(move |cx| run_store::control(&run, key, body, cx));
    }
}

impl Render for RunPop {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let Some((o, at)) = &self.open else { return div() };
        let at = *at;
        let me = cx.entity().downgrade();
        let pop = w::pop("fac-pop").focus(&self.focus).trigger(at).on_close(move |window, cx| { let me = me.clone(); window.defer(cx, move |window, cx| { let _ = me.update(cx, |p, cx| p.close(window, cx)); }); });
        let act = |id: &'static str, label: &'static str, icon: Option<IconName>, kind: w::Kind, mode: &'static str, cx: &mut Context<Self>| w::small_button(id, label, icon, kind).on_click(cx.listener(move |p, _, window, cx| p.go(mode, window, cx)));
        let body = |e: AnyElement| div().w_full().p(T::S_2).child(e);
        let pop = match o {
            Open::Pause { on_reset } => {
                let me = cx.entity().downgrade();
                pop.title("Pause").desc("Nobody new starts a step. Steps in progress can finish their turn, or stop now and carry on at Resume.")
                    .row(body(w::check("fac-pop-reset", "Carry on by itself when usage resets", *on_reset, move |on, _, cx| { let on = *on; let _ = me.update(cx, |p, cx| { if let Some((Open::Pause { on_reset }, _)) = &mut p.open { *on_reset = on; } cx.notify(); }); }).into_any_element()))
                    .row(div().flex().flex_wrap().gap(T::S_2).p(T::S_2).child(act("fac-pop-finish", "Let current steps finish", None, w::Kind::Default, "finish", cx)).child(act("fac-pop-now", "Stop them now", None, w::Kind::Ghost, "now", cx).text_color(T::bad())))
            }
            Open::Recover { note } => {
                let why = self.run.read(cx).parts.ctl.read(cx).get().crash.clone();
                pop.title("Recover").desc(format!("It stopped: {}. Recover picks it up where it was.", if why.is_empty() { "it was interrupted" } else { why.trim_end_matches('.') }))
                    .row(body(w::textarea(note).into_any_element()))
                    .row(div().flex().gap(T::S_2).p(T::S_2).child(act("fac-pop-recover", "Recover", Some(IconName::RotateCcw), w::Kind::Primary, "", cx)))
            }
        };
        // (Over the button when there is no room under it: the foot's.)
        let below = point(at.left(), at.bottom() + T::S_1);
        div().absolute().size_0().child(deferred(anchored().position(below).snap_to_window_with_margin(T::S_2).child(pop)).with_priority(2))
    }
}

/// Move the steps of a PC that is away to this server: asked first.
pub(in super::super) fn ask_move(run: &Entity<Run>, worker: &str, window: &mut Window, cx: &mut App, then: impl Fn(&mut Window, &mut App) + 'static) {
    let a = run.read(cx).parts.ctl.read(cx).get().away.iter().find(|a| worker.is_empty() || a.id == worker).cloned().unwrap_or_default();
    let title = format!("Move {} from {} to this server?", if a.who.is_empty() { "Its people" } else { &a.who }, if a.pc.is_empty() { "the PC" } else { &a.pc });
    w::ask_confirm(window, cx, w::Ask { title: title.into(), message: "Their steps start again here from the run’s worktree; work on the PC since their last handoff does not come back".into(), ok: "Move".into(), ..Default::default() }, move |yes, window, cx| if yes { then(window, cx) });
}
