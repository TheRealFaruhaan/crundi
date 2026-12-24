//! The panel's foot (the web's `.fac-bench__foot`): Pause, Resume, Let it
//! carry on or Recover, whichever the run is at; Stop; Move to this server
//! for each PC that is away; Run detail. A run that is over keeps the last.

use super::{pops::RunPop, sizes as z};
use crate::factories::{list, run_store::{self, Control, Run, Said}, run_tree::spot};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::*;
use gpui_component::{button::Button, Sizable as _};
use std::{cell::Cell, rc::Rc};

pub(super) struct Foot { run: Entity<Run>, pop: Entity<RunPop>, at: Rc<Cell<Bounds<Pixels>>>, _subs: [Subscription; 2] }

impl Foot {
    pub(super) fn new(run: &Entity<Run>, pop: &Entity<RunPop>, cx: &mut App) -> Entity<Foot> {
        let (run, pop, p) = (run.clone(), pop.clone(), run.read(cx).parts.clone());
        cx.new(|cx| Foot { run, pop, at: Default::default(), _subs: [cx.observe(&p.ctl, |_, _, cx| cx.notify()), cx.observe(&p.said, |_, _, cx| cx.notify())] })
    }
    /// The first control pressed (its popover opens over it).
    pub(super) fn press(&mut self, a: Control, _: &mut Window, cx: &mut Context<Self>) {
        let (run, pop, at) = (self.run.clone(), self.pop.clone(), self.at.get());
        cx.defer(move |cx| crate::util::in_window(cx, move |window, cx| match a {
            Control::Pause if crundi_shell::caps::has(cx, "factory-pause-options") != Some(true) => run_store::control(&run, "ctl:pause", serde_json::json!({ "action": "pause" }), cx),
            Control::Pause => pop.update(cx, |p, cx| p.pause(at, window, cx)),
            Control::Recover => pop.update(cx, |p, cx| p.recover(at, window, cx)),
            Control::Resume | Control::CarryOn => run_store::control(&run, "ctl:resume", serde_json::json!({ "action": "resume" }), cx),
        }));
    }
}

/// A ghost small button with one of Crundi's own icons before its words.
fn tool(id: &'static str, words: &'static str, icon: Ico) -> Button {
    w::small_button(id, words, None, w::Kind::Ghost).icon(w::ico(icon, T::IC)).with_size(gpui_component::Size::Size(T::IC / 0.75))
}

/// Ask, then stop the run.
pub(in super::super) fn stop(run: &Entity<Run>, window: &mut Window, cx: &mut App) {
    let run = run.clone();
    w::ask_confirm(window, cx, w::Ask { title: "Stop this factory?".into(), message: "Its team stops; the worktree is kept".into(), ok: "Stop".into(), danger: true, ..Default::default() },
        move |yes, _, cx| if yes { run_store::control(&run, "ctl:stop", serde_json::json!({ "action": "stop" }), cx) });
}

impl Render for Foot {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("factory-foot");
        let ctl = self.run.read(cx).parts.ctl.read(cx).get();
        let busy = |k: &str, cx: &App| matches!(run_store::said(&self.run, k, cx), Some(Said::Busy(_)));
        let mut d = div().size_full().flex().items_center().gap(T::S_2).px(T::S_3).border_t_1().border_color(T::line()).overflow_hidden();
        if let Some(a) = ctl.act {
            let (word, icon, key) = match a { Control::Pause => ("Pause", IconName::Pause, "ctl:pause"), Control::Resume => ("Resume", IconName::Play, "ctl:resume"), Control::CarryOn => ("Let it carry on", IconName::Play, "ctl:resume"), Control::Recover => ("Recover", IconName::RotateCcw, "ctl:recover") };
            d = d.child(div().relative().flex_none().child(if busy(key, cx) { w::busy("ff-act", word, w::Kind::Default, w::Ctl::Small) } else { w::small_button("ff-act", word, Some(icon), w::Kind::Default).on_click(cx.listener(move |f, _, window, cx| f.press(a, window, cx))) }).child(spot(&self.at)));
        }
        if ctl.live {
            d = d.child(if busy("ctl:stop", cx) { w::busy("ff-stop", "Stop", w::Kind::Ghost, w::Ctl::Small) } else {
                tool("ff-stop", "Stop", Ico::Stop).text_color(T::bad()).on_click(cx.listener(|f, _, window, cx| { let run = f.run.clone(); window.defer(cx, move |window, cx| stop(&run, window, cx)); }))
            });
        }
        d = d.child(div().flex_1().min_w_0());
        for (i, a) in ctl.away.iter().enumerate() {
            let id = a.id.clone();
            d = d.child(if busy("ctl:move", cx) { w::busy(("ff-move", i), "Move to this server", w::Kind::Ghost, w::Ctl::Small) } else {
                w::small_button(("ff-move", i), "Move to this server", Some(IconName::Server), w::Kind::Ghost).tooltip(format!("{} is offline: {} wait for it", a.pc, a.who))
                    .on_click(cx.listener(move |f, _, window, cx| { let (run, id) = (f.run.clone(), id.clone()); window.defer(cx, move |window, cx| {
                        let (r2, w2) = (run.clone(), id.clone());
                        super::ask_move(&run, &id, window, cx, move |_, cx| run_store::control(&r2, "ctl:move", serde_json::json!({ "action": "moveToServer", "worker": w2 }), cx));
                    }); }))
            });
        }
        let id = self.run.read(cx).id.clone();
        div().size_full().h(z::BAR_H).child(d.child(tool("ff-detail", "Run detail", Ico::History).on_click(move |_, _, cx| { let id = id.clone(); cx.defer(move |cx| list::open_run_in_tab(&id, cx)); })))
    }
}
