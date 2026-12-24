//! What a schedule's page draws (`drawEditor`, `drawWhen`, `drawConds`,
//! `drawDoes`): its name and project, When, Conditions, Does, On.

use super::{called, draft::{ss, Board, Field}, list, page::{act, Page}, rules::{self, Choice}, sizes};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;

/// A line under a field, or in its place (`.sch-hint`).
pub fn hint(text: impl Into<SharedString>) -> Div {
    div().min_w_0().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(text.into())
}

/// A field: its label over it, a line under it where it needs one.
pub fn field(label: &'static str, control: impl IntoElement, about: impl Into<SharedString>) -> Div {
    let about = about.into();
    div().flex().flex_col().w_full().min_w_0().child(w::field_label(label).line_height(relative(T::LH)).mb(T::S_2)).child(control)
        .when(!about.is_empty(), |d| d.child(hint(about).mt(T::S_1)))
}

/// A part of the page: its head, and what is in it 16 apart.
fn part(title: &'static str, inside: Vec<AnyElement>) -> AnyElement {
    div().flex().flex_col().w_full().min_w_0().child(w::sect(title, title)).child(div().flex().flex_col().gap(T::S_4).w_full().min_w_0().children(inside)).into_any_element()
}

fn two() -> Div { div().grid().grid_cols(2).gap(T::S_3).w_full().min_w_0() }

type Keyed = [(&'static str, &'static str)];

impl Page {
    /// A field with the reason it cannot be saved under it.
    fn asked(&mut self, f: Field, body: Div, cx: &mut Context<Self>) -> Div {
        let why = self.err(f);
        self.spot(f, body.when_some(why, |d, why| d.child(w::field_msg(ElementId::Name(format!("sched-err-{}", f.key()).into()), why).mt(T::S_2))), cx)
    }

    fn seg_at(&self, group: &str, of: &Keyed) -> usize {
        let v = match group { "whenmode" => self.d.when("mode"), "hookauth" => self.d.hook("auth"), g => self.d.action(g) };
        // What it does not know is none of them; what is not said, the first.
        if v.is_empty() || group == "mode" && v != "skip" { 0 } else { of.iter().position(|x| x.0 == v).unwrap_or(usize::MAX) }
    }

    fn seg_pick(of: &'static Keyed, group: &'static str, cx: &Context<Self>) -> impl Fn(&usize, &mut Window, &mut App) + 'static {
        let me = cx.entity().downgrade();
        move |i, window, cx| { let _ = me.update(cx, |p, cx| if p.seg_at(group, of) != *i { p.seg(group, of[*i].0, window, cx) }); }
    }

    pub fn seg_of(&self, id: &'static str, group: &'static str, of: &'static Keyed, cx: &Context<Self>) -> Div {
        let words: Vec<&'static str> = of.iter().map(|x| x.1).collect();
        div().flex().child(w::segmented(id, &words, self.seg_at(group, of), Self::seg_pick(of, group, cx)))
    }

    fn select(&self, id: impl Into<ElementId>, c: Choice, off: bool, cx: &Context<Self>, pick: impl Fn(&mut Page, &str, &mut Window, &mut Context<Page>) + 'static) -> w::SelectField {
        let me = cx.entity().downgrade();
        let ids = c.ids;
        w::dropdown_off(id, c.words.into_iter().map(Into::into).collect(), &c.off, c.on, off, true, move |i, window, cx| {
            let Some(v) = ids.get(i).cloned() else { return };
            let _ = me.update(cx, |p, cx| pick(p, &v, window, cx));
        })
    }

    // ─── Its parts ───

    pub fn parts(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Vec<AnyElement> {
        vec![self.top(cx), part("When", self.when(cx)), part("Conditions", self.conditions(window, cx)), part("Does", self.does(cx)), self.on(window, cx)]
    }

    fn top(&mut self, cx: &mut Context<Self>) -> AnyElement {
        let name = field("Name", w::invalid(w::input(&self.t.name), self.err(Field::Name).is_some()), "");
        let none = self.lists.projects.is_empty();
        let project = field("Project", self.select("sched-project", self.d.projects(&self.lists), none, cx, |p, v, window, cx| p.pick("project", v, window, cx)).invalid(self.err(Field::Project).is_some()), "");
        div().flex().flex_col().gap(T::S_4).w_full().min_w_0().child(self.asked(Field::Name, name, cx)).child(self.asked(Field::Project, project, cx)).into_any_element()
    }

    fn when(&mut self, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let mut out = vec![self.seg_of("sched-when", "whenmode", &[("once", "Once"), ("recurring", "Repeats"), ("webhook", "When called")], cx).into_any_element()];
        if self.d.called() { out.extend(called::part(self, cx)); return out; }
        let once = self.d.when("mode") == "once";
        if !once {
            let me = cx.entity().downgrade();
            let on = rules::WEEK.map(|d| self.d.has_day(d));
            let days = w::seg::toggles("sched-days", &rules::WEEK_WORDS, &on, move |i, _, cx| { let d = rules::WEEK[*i]; let _ = me.update(cx, |p, cx| p.day(d, cx)); });
            out.push(self.asked(Field::Days, field("Days", days.w_full().justify_between(), ""), cx).into_any_element());
        }
        let picker = |p: &Page, name: &'static str, id: &'static str, kind, min: String, cx: &Context<Page>| {
            let me = cx.entity().downgrade();
            w::when(id, kind, &p.d.when(name), w::WhenOpts { min, ..Default::default() }, move |v, _, cx| { let _ = me.update(cx, |p, cx| p.set_when(name, &v, cx)); }).full()
        };
        let mut row = two();
        if once {
            let today = crundi_core::when::day_str(chrono::Local::now().date_naive());
            let date = field("Date", picker(self, "date", "sched-date", w::WhenKind::Date, today, cx), "");
            row = row.child(self.asked(Field::Date, date, cx));
        }
        let time = field("Time", picker(self, "time", "sched-time", w::WhenKind::Time, String::new(), cx), "");
        out.push(row.child(self.asked(Field::Time, time, cx)).into_any_element());
        out
    }

    fn conditions(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let n = self.conds.len();
        let mut out = vec![];
        if n == 0 { out.push(hint(if self.d.called() { "None: it runs whenever it is called." } else { "None: it runs whenever it is due." }).into_any_element()); }
        else {
            out.push(hint("All of these must be true, or it waits for the next time.").into_any_element());
            let mut card = w::list_card();
            for i in 0..n { card = card.block(self.condition(i, cx)); }
            out.push(card.into_any_element());
        }
        let anchor = w::Anchor::of("sched-add-cond-at", window, cx);
        let (at, me) = (anchor.clone(), cx.entity().downgrade());
        out.push(div().flex().track_focus(&self.add_keys).child(div().relative().child(anchor.measure()).child(w::small_button("sched-add-cond", "Add a condition", Some(IconName::Plus), w::Kind::Default).on_click(move |e, _, cx| {
            let me = me.clone();
            let row = |id: &str, words: &'static str, icon| w::MenuRow::item(id, words).icon(icon);
            let rows = vec![row("usage", "5h usage", IconName::Zap), row("usage-week", "Weekly usage", IconName::Zap), row("terminals", "Open terminals", IconName::Terminal), row("kanban", "A card’s status", IconName::Kanban)];
            let o = w::MenuOpts { keyboard: e.is_keyboard(), opener: Some("sched-add-cond".into()), ..Default::default() };
            w::open_menu(cx, w::Placement::Below(at.bounds()), rows, o, move |kind, window, cx| { let _ = me.update(cx, |p, cx| p.add_cond(&kind, window, cx)); });
        }))).into_any_element());
        out
    }

    /// A condition: its name, its fields, and Remove at the right.
    fn condition(&mut self, i: usize, cx: &mut Context<Self>) -> AnyElement {
        let c = self.d.conds()[i].clone();
        let no = self.conds[i].no;
        let bad = self.err(Field::Cond(i)).is_some();
        let id = |k: &str| ElementId::Name(format!("sched-{k}-{no}").into());
        let mut fields = div().flex().flex_1().flex_basis(sizes::COND_BOX_W).flex_wrap().items_center().gap(T::S_2).min_w_0();
        let narrow = |e: w::SelectField| div().flex_none().min_w(sizes::COND_SELECT_W).max_w_full().child(e);
        let pick = move |field: &'static str| move |p: &mut Page, v: &str, _: &mut Window, cx: &mut Context<Page>| if let Some(i) = p.conds.iter().position(|c| c.no == no) { p.cond_pick(i, field, v, cx) };
        if let Some(number) = &self.conds[i].number {
            let op = { let o = ss(&c, "op"); if o.is_empty() { "below".to_string() } else { o } };
            let ops = Choice::of(None, rules::OPS.map(|(k, l)| (k.into(), l.into())), &op, &op);
            fields = fields.child(narrow(self.select(id("cop"), ops, false, cx, pick("op"))))
                .child(w::invalid(w::number_input(number), bad).w(sizes::COND_NUM_W).flex_none().when(c["type"] == "usage", |d| d.suffix(div().text_color(T::t3()).child("%"))));
        } else if c["type"] == "kanban" {
            let choice = self.d.card(&c, &self.board);
            let waits = self.board.get().is_none();
            fields = fields.child(div().flex_1().flex_basis(sizes::COND_CARD_W).min_w_0().child(self.select(id("ctask"), choice.card, waits, cx, pick("task")).invalid(bad)));
            if let Board::Failed(why) = &self.board {
                let again = act(cx, |p, _, cx| p.load_board(cx));
                fields = fields.child(w::tip(div().id(id("retry-tip")), why.clone()).child(w::small_button(id("retry"), "Retry", Some(IconName::RefreshCw), w::Kind::Default).on_click(move |_, window, cx| again(window, cx))));
            }
            if let Some(todo) = choice.todo { fields = fields.child(narrow(self.select(id("ctodo"), todo, false, cx, pick("todo")))); }
            fields = fields.child(div().flex_none().text_size(T::TX_DESC).text_color(T::t2()).child("is")).child(narrow(self.select(id("cst"), choice.status, false, cx, pick("status"))));
        }
        let gone = act(cx, move |p, window, cx| if let Some(i) = p.conds.iter().position(|c| c.no == no) { p.remove_cond(i, window, cx) });
        let row = div().flex().flex_col().justify_center().w_full().min_w_0().min_h(T::H_ROW).py(T::S_2).pl(T::S_3).pr(T::S_2)
            .child(div().flex().flex_wrap().items_center().gap_x(T::S_3).gap_y(T::S_2).w_full().min_w_0()
                .child(div().flex_none().w(sizes::COND_NAME_W).text_size(T::TX).line_height(relative(T::LH)).font_weight(T::W_500).child(rules::cond_name(&c)))
                .child(fields)
                .child(w::icon_button(id("cx"), IconName::X, "Remove this condition").on_click(move |_, window, cx| gone(window, cx))));
        self.asked(Field::Cond(i), row, cx).into_any_element()
    }

    fn does(&mut self, cx: &mut Context<Self>) -> Vec<AnyElement> {
        const ALL: &Keyed = &[("agent", "Agent"), ("chat", "Chat"), ("command", "Command"), ("service", "Service")];
        const CALLED: &Keyed = &[("chat", "Chat"), ("service", "Service")];
        let called = self.d.called();
        let of = if called { CALLED } else { ALL };
        let words: Vec<&'static str> = of.iter().map(|x| x.1).collect();
        let mut out = vec![div().flex().w_full().child(w::segmented_full(if called { "sched-kind-called" } else { "sched-kind" }, &words, self.seg_at("kind", of), Self::seg_pick(of, "kind", cx))).into_any_element()];
        if called { out.push(hint("Called from outside, it runs a background chat or a service action.").into_any_element()); }
        match self.d.action("kind").as_str() {
            "agent" => {
                out.push(hint("Opens a terminal with the agent and gives it the prompt; the terminal stays open.").into_any_element());
                out.push(field("Agent", self.seg_of("sched-agent", "agent", &[("claude", "Claude")], cx), "").into_any_element());
                out.extend(self.model_mode(cx));
                out.push(field("Session", self.seg_of("sched-session", "session", &[("new", "New"), ("continue", "Continue last"), ("resume", "Resume an id")], cx), "").into_any_element());
                if self.d.action("session") == "resume" { out.push(field("Session id", w::input(&self.t.session).font_family(T::MONO_DS), "").into_any_element()); }
                out.push(self.prompt("Slash commands such as /frontend-design or /loop run as they do when typed in the terminal.".into(), cx));
            }
            "chat" => {
                out.push(hint("Opens a background chat, runs the prompt, and closes it when the work is done. It stays open if it needs you or hits an error, and does not close while it waits on a background command.").into_any_element());
                out.extend(self.model_mode(cx));
                let blank = match self.folder() { Some(p) => format!("Blank: the project’s folder, {p}."), None => "Blank: the project’s folder.".into() };
                out.push(field("Folder", w::input(&self.t.cwd).font_family(T::MONO_DS), blank).into_any_element());
                out.push(field("Conversation", self.seg_of("sched-conv", "session", &[("new", "Fresh each run"), ("resume", "One ongoing chat")], cx), "").into_any_element());
                if self.d.action("session") == "resume" { out.push(self.conversation(cx)); }
                let leaves = "The job can rewrite this prompt for its next run with the schedule_update tool, so it can leave notes for itself.";
                let about = if called { format!("Read the call with {{{{payload.some.field}}}} (arrays by index: {{{{payload.alerts.0.labels.alertname}}}}), {{{{headers.name}}}} and {{{{date}}}}. What a call does not have comes out empty and never stops it, and the chat always gets the whole request too. {leaves}") } else { leaves.into() };
                out.push(self.prompt(about.into(), cx));
            }
            "command" => {
                let e = field("Command", w::invalid(w::input(&self.t.command).font_family(T::MONO_DS), self.err(Field::Command).is_some()), "Runs in the project’s folder.");
                out.push(self.asked(Field::Command, e, cx).into_any_element());
            }
            "service" => {
                let c = self.d.services(&self.lists);
                let off = c.off.iter().all(|x| *x);
                let e = field("Service", self.select("sched-service", c, off, cx, |p, v, window, cx| p.pick("service", v, window, cx)).invalid(self.err(Field::Service).is_some()), "");
                out.push(self.asked(Field::Service, e, cx).into_any_element());
                out.push(field("Operation", self.seg_of("sched-op", "op", &[("start", "Start if stopped"), ("stop", "Stop if running"), ("toggle", "Toggle")], cx), "").into_any_element());
            }
            _ => {}
        }
        out
    }

    fn model_mode(&self, cx: &mut Context<Self>) -> [AnyElement; 2] {
        [two().child(field("Model", self.select("sched-model", self.d.models(), false, cx, |p, v, window, cx| p.pick("model", v, window, cx)), ""))
            .child(field("Effort", self.select("sched-effort", self.d.efforts(), false, cx, |p, v, window, cx| p.pick("effort", v, window, cx)), "")).into_any_element(),
        field("Mode", self.seg_of("sched-mode", "mode", &[("normal", "Normal"), ("skip", "Skip permissions")], cx), "").into_any_element()]
    }

    fn prompt(&mut self, about: SharedString, cx: &mut Context<Self>) -> AnyElement {
        let area = w::textarea(&self.t.prompt).when(self.err(Field::Prompt).is_some(), |d| d.border_color(T::bad()));
        self.asked(Field::Prompt, field("Prompt", area, about), cx).into_any_element()
    }

    /// One ongoing chat: which it comes back to, and "Start a new one".
    fn conversation(&self, cx: &mut Context<Self>) -> AnyElement {
        let id = self.d.action("sessionId");
        let line = div().flex().flex_wrap().items_center().gap(T::S_2).min_w_0();
        let turn = |words: &'static str, fresh: bool| { let f = act(cx, move |p, _, cx| p.set_fresh(fresh, cx)); w::small_button("sched-prov", words, None, w::Kind::Default).on_click(move |_, window, cx| f(window, cx)) };
        if id.is_empty() { return line.child(hint("Its conversation starts when you save, and every run comes back to it.")).into_any_element(); }
        if self.d.fresh { return line.child(hint("A new conversation starts when you save.")).child(turn("Keep this one", false)).into_any_element(); }
        let short = id.chars().take(8).collect::<String>() + "…";
        line.child(hint("").child(w::words("Comes back to ").mono(short).el(None))).child(turn("Start a new one", true)).into_any_element()
    }

    fn on(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let flip = act(cx, |p, _, cx| { let on = !p.d.enabled(); p.set_on(on, cx) });
        let press: Rc<dyn Fn(&mut Window, &mut App)> = flip.clone();
        w::list_card().row(w::set_row("sched-on-row", "On").desc("Off, it keeps its settings and does not run.").control(list::switch("sched-on".into(), self.d.enabled(), "On".into(), &self.on_keys, window, flip)).press(move |window, cx| press(window, cx))).into_any_element()
    }
}
