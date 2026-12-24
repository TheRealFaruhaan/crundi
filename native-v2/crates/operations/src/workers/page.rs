//! A PC's page (`drawDetail`), its parts in the web's order: what it is, its
//! labels, what it may do, what Crundi keeps on it, its jobs, a terminal, its
//! tools, what it said, its history, its key.

use super::{dialogs, jobs, kit::{command, meta, section, small_ico, stop}, sizes, storage, store::{self, Store}, term};
use crate::{services::kit, shell_term::{self, ShellViews}};
use crundi_core::workers as rules;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};

/// The switches, as the server names them.
pub const SWITCHES: [&str; 4] = ["allowChats", "allowCommands", "paused", "notOnBattery"];
/// The most lines of a PC's own log (the server keeps more).
const LOG_MAX: usize = 50;

pub struct Page {
    store: Entity<Store>,
    /// What the PC said, its history, what the open job printed.
    log: Entity<w::LogView>,
    logged: (String, Vec<(String, String)>),
    hist: Entity<w::LogView>,
    output: Entity<w::LogView>,
    job: Option<String>,
    shell: Option<ShellViews>,
    ways: [FocusHandle; 4],
    away: FocusHandle,
    pub chosen: storage::Chosen,
    term_at: ScrollAnchor,
    _sub: Subscription,
}

impl Page {
    pub fn new(store: Entity<Store>, cx: &mut Context<Self>) -> Self {
        let sub = cx.observe(&store, |p: &mut Page, _, cx| { p.fill(cx); cx.notify() });
        let at = ScrollAnchor::for_handle(store.read(cx).page_scroll.clone());
        let mut p = Page {
            log: cx.new(|cx| w::LogView::output("From the PC", cx).max(LOG_MAX)), logged: Default::default(), hist: cx.new(|cx| w::LogView::output("History", cx)), output: cx.new(|cx| w::LogView::output("Its output", cx)), job: None,
            shell: None, ways: std::array::from_fn(|_| stop(cx)), away: stop(cx), chosen: Default::default(), term_at: at, _sub: sub, store,
        };
        p.fill(cx);
        p
    }

    /// The three outputs, told only what is new in them.
    fn fill(&mut self, cx: &mut Context<Self>) {
        let s = self.store.read(cx);
        let Some(pc) = s.open() else { return };
        let id = kit::s(pc, "id");
        let lines = rules::log_lines(pc);
        let hist = s.history.get(&id).map(|h| rules::history_text(h)).unwrap_or_default();
        let (job, output) = (s.job.clone(), s.output.as_ref().map(|v| { let t = kit::s(v, "tail"); if t.is_empty() { "(no output yet)".into() } else { t } }));
        if self.logged != (id.clone(), lines.clone()) {
            // The same PC with lines after those it had: only these are added.
            let had = &self.logged.1;
            let from = (0..had.len()).find(|k| lines.starts_with(&had[*k..])).filter(|_| self.logged.0 == id).map(|k| had.len() - k);
            let new = lines[from.unwrap_or(0)..].to_vec();
            self.log.update(cx, |v, cx| {
                if from.is_none() { v.clear(cx); v.set_follow(true, cx); }
                for (t, level) in &new { v.append(&format!("{t}\n"), match level.as_str() { "error" => w::LineKind::Bad, "warn" => w::LineKind::Warn, _ => w::LineKind::Plain }, cx); }
            });
            self.logged = (id, lines);
        }
        self.hist.update(cx, |v, cx| v.set(&hist, cx));
        if self.job != job { self.output.update(cx, |v, cx| { v.clear(cx); v.set_follow(true, cx); }); self.job = job; }
        if let Some(t) = output { self.output.update(cx, |v, cx| v.set(&t, cx)); }
    }
}

// ─── Its parts ───

fn tone(d: rules::Dot) -> Hsla { match d { rules::Dot::Ok => T::ok(), rules::Dot::Warn => T::warn(), rules::Dot::Bad => T::bad(), rules::Dot::Idle => T::t3() } }

fn head(s: &Store, pc: &Value) -> Div {
    let [a, v, z] = rules::head_parts(pc, s.now);
    div().flex().flex_col().gap(T::S_2)
        .child(div().flex().items_center().gap(T::S_3).min_w_0()
            .child(w::dot(tone(rules::dot_of(pc))).size(sizes::HEAD_DOT))
            .child(div().min_w_0().text_size(T::TX_DESC).line_height(relative(T::LH)).text_color(T::t2()).child(w::find::mark(a.clone())).child(w::words(a).mono(v).text(z).el(None))))
        .when(kit::t(pc, "revoked"), |d| d.child(w::notice("workers-revoked", w::Tone::Warn, "Its key was revoked: it cannot connect until it joins again with a new code.").icon(Ico::Lock)))
}

fn figures(pc: &Value) -> Div {
    let figs = rules::figures(pc);
    let own = kit::strs(pc, "customLabels");
    let labels = kit::strs(pc, "labels");
    let card = if figs.is_empty() { meta("No details yet: they come when the PC first connects.").into_any_element() } else {
        w::list_card().block(w::kv("workers-figures", figs.into_iter().map(|f| {
            let r = w::kv_row(f.name, f.value);
            let r = if f.words { r.words() } else { r };
            if f.copy { r.copy() } else { r }
        }))).into_any_element()
    };
    let edit = small_ico("workers-labels", "Edit", Ico::Tag, w::Kind::Ghost).on_click(|_, window, cx| dialogs::labels(window, cx));
    let mut name = w::sect("workers-labels-head", "Labels").right(edit);
    if !labels.is_empty() { name = name.n(labels.len()); }
    div().flex().flex_col().min_w_0().child(div().mb(T::S_6).child(card))
        .child(section(name).child(meta("Jobs ask for labels. The ones in grey come from the PC itself; yours are in white."))
            .when(!labels.is_empty(), |d| d.child(div().mt(T::S_2).flex().flex_wrap().gap(T::S_1).children(labels.into_iter().map(|l| { let t = w::tag(l.clone(), ""); if own.contains(&l) { t.text_color(T::t1()) } else { t } })))))
}

/// A setting's row: its title and words, and at its end `right`.
fn set_words(title: &'static str, desc: String) -> Div {
    div().flex().flex_col().flex_1().min_w_0().child(w::find::mark(title)).child(div().font_weight(T::W_500).child(title)).child(div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t2()).child(desc))
}
fn set_row(i: usize) -> Div { div().flex().items_center().gap(T::S_3).min_h(T::H_ROW).py(sizes::PAD_6).when(i > 0, |d| d.border_t_1().border_color(T::line())) }

impl Page {
    fn may(&self, s: &Store, pc: &Value, window: &Window) -> Div {
        let from_pc = kit::t(pc, "paused") && kit::s(pc, "pausedBy") == "pc";
        let words = [
            ("Allow chats", "Whole chats may run on this PC."),
            ("Allow commands", "Builds, renders and other commands from chats and factories."),
            ("Paused", if from_pc { "Paused from the PC itself. Nothing new starts here; the terminal still works." } else { "Nothing new starts here. The terminal still works." }),
            ("Not on battery", "Jobs wait while this PC runs on battery."),
        ];
        let mut d = section(w::sect("workers-may", "What it may do"));
        for (i, ((title, desc), key)) in words.into_iter().zip(SWITCHES).enumerate() {
            let on = s.on(pc, key);
            // The whole row is the switch's.
            d = d.child(set_row(i).id(("workers-set", i)).cursor_pointer().role(Role::Switch).aria_label(title).aria_toggled(if on { Toggled::True } else { Toggled::False }).track_focus(&self.ways[i]).on_click(move |_, _, cx| store::set(key, !on, cx))
                .child(set_words(title, desc.into()))
                .child(div().relative().flex_none().rounded(T::SWITCH_H / 2.).when(w::looks::key_focused(&self.ways[i], window), |d| d.child(w::looks::ring_box(T::SWITCH_H / 2.))).child(w::switch(("workers-switch", i), on, |_, _, _| {}))));
        }
        let v = pc.get("onlyWhenAwayMin").and_then(Value::as_i64).unwrap_or(0);
        let list = rules::away_options(v);
        let at = list.iter().position(|x| x.0 == v).unwrap_or(0);
        let mins: Vec<i64> = list.iter().map(|x| x.0).collect();
        let keys = mins.clone();
        let mut desc = "Jobs start only after this PC has been idle that long.".to_string();
        if rules::no_idle(pc) { desc.push_str(" This PC cannot tell when it is idle, so this has no effect on it."); }
        // (Tab does not reach the shared select: this box does, and the arrows choose in it.)
        let field = div().id("workers-away-at").relative().flex_none().w(sizes::AWAY_W).rounded(T::R_CTL).role(Role::ComboBox).aria_label("Only when I am away").track_focus(&self.away)
            .on_key_down(move |e: &KeyDownEvent, _, cx| {
                let to = match e.keystroke.key.as_str() { "down" => (at + 1).min(keys.len() - 1), "up" => at.saturating_sub(1), "home" => 0, "end" => keys.len() - 1, _ => return };
                cx.stop_propagation();
                if to != at { store::set_away(keys[to], cx); }
            })
            .when(w::looks::key_focused(&self.away, window), |d| d.child(w::looks::ring_box(T::R_CTL)))
            .child(w::dropdown_of("workers-away", list.into_iter().map(|x| x.1.into()).collect(), at, false, true, move |i, _, cx| if let Some(m) = mins.get(i) { store::set_away(*m, cx); }));
        d.child(set_row(SWITCHES.len()).child(set_words("Only when I am away", desc)).child(field))
    }

    fn said(&self, s: &Store, pc: &Value) -> Vec<AnyElement> {
        let id = kit::s(pc, "id");
        let mut out = vec![];
        let tools = rules::tools(pc);
        if !tools.is_empty() {
            // As many columns of 160 as the page has room for (the web's auto-fill).
            let room = (s.page_scroll.bounds().size.width - T::S_4 * 2.).min(T::PAGE_COL).max(sizes::TOOL_W);
            let cols = ((room + T::S_3) / (sizes::TOOL_W + T::S_3)).floor() as u16;
            out.push(section(w::sect("workers-tools", "Tools found").n(tools.len())).child(div().mt(T::S_1).grid().grid_cols(cols).gap_x(T::S_3).gap_y(T::S_1).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3())
                .children(tools.into_iter().map(|(k, v)| div().min_w_0().flex().gap(T::S_1).child(div().flex_none().text_color(T::t2()).child(k)).child(div().min_w_0().truncate().font_family(T::MONO_DS).child(v))))).into_any_element());
        }
        let n = self.logged.1.len();
        let mut name = w::sect("workers-log", "From the PC");
        if n > 0 { name = name.n(n); }
        out.push(section(name).child(if n > 0 { div().mt(T::S_1).child(w::output_box(&self.log)) } else { meta("Nothing logged yet.") }).into_any_element());
        let hist = s.history.get(&id);
        let words = if hist.is_some() { "Refresh" } else { "Show" };
        let show = if s.reading_history { w::busy("workers-history", words, w::Kind::Ghost, w::Ctl::Small) } else { small_ico("workers-history", words, Ico::History, w::Kind::Ghost).on_click(|_, _, cx| store::read_history(cx)) };
        out.push(section(w::sect("workers-history-head", "History").right(show)).children(hist.map(|h| if h.is_empty() { meta("Nothing yet.") } else { div().mt(T::S_1).child(w::output_box(&self.hist)) })).into_any_element());
        out
    }
}

fn key(s: &Store, pc: &Value, base: &str) -> Div {
    let first = if kit::t(pc, "revoked") { w::small_button("workers-reissue", "Let it join again", Some(IconName::RefreshCw), w::Kind::Default).on_click(|_, _, cx| store::reissue(cx)) }
        else { w::small_button("workers-revoke", "Revoke its key", Some(IconName::Lock), w::Kind::Danger).on_click(|_, window, cx| dialogs::revoke(window, cx)) };
    section(w::sect("workers-key", "Its key")).child(meta("Revoke cuts it off at once and keeps its record; Remove forgets it, with its history."))
        .child(super::kit::acts().child(first).child(w::small_button("workers-remove", "Remove", Some(IconName::Trash), w::Kind::Danger).on_click(|_, window, cx| dialogs::remove(window, cx))))
        .children(s.rejoin.get(&kit::s(pc, "id")).map(|c| div().child(command("workers-rejoin", format!("crundi-worker join {base} {c}"))).child(meta("On the PC. Works once, for 10 minutes."))))
}

fn bar(s: &Store, pc: &Value) -> Div {
    w::page_bar()
        .when(!s.wide, |d| d.child(w::icon_button("workers-back", IconName::ArrowLeft, "Back to the PCs").on_click(|_, _, cx| store::back(cx))))
        .child(div().min_w_0().child(w::crumbs("workers-here", None, vec![w::crumb_here(kit::s(pc, "name"))])))
        .child(w::bar_space()).child(w::small_button("workers-rename", "Rename", Some(IconName::Pencil), w::Kind::Ghost).on_click(|_, window, cx| dialogs::rename(window, cx)))
}

impl Render for Page {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("workers-page");
        let base = kit::base(cx);
        if self.shell.is_none() && let Some(t) = self.store.read(cx).term.shell.as_ref().map(|t| t.0.clone()) { self.shell = Some(shell_term::views(&t, window, cx)); }
        let me = cx.entity().downgrade();
        let go = self.store.update(cx, |s, _| std::mem::take(&mut s.to_term));
        if go {
            // Laid out with its terminal first, then the page goes to it.
            let at = self.term_at.clone();
            let me = me.clone();
            window.on_next_frame(move |window, cx| { at.scroll_to(window, cx); window.on_next_frame(move |_, cx| { let _ = me.update(cx, |_, cx| cx.notify()); }); });
        }
        let s = self.store.read(cx);
        let Some(pc) = s.open() else { return div().into_any_element() };
        let mut page = w::view_page("workers-page").scroll(&s.page_scroll).alone(!s.wide).bar(bar(s, pc))
            .section(head(s, pc)).section(figures(pc)).section(self.may(s, pc, window))
            .section(storage::section(s, pc, &self.chosen, me))
            .section(jobs::section(s, pc, &self.output))
            .section(div().id("workers-term-at").anchor_scroll(Some(self.term_at.clone())).child(term::section(s, pc, self.shell.as_ref())));
        for part in self.said(s, pc) { page = page.section(part); }
        page = page.section(key(s, pc, &base));
        if !s.wide { page = page.back(|_, cx| store::back(cx)); }
        div().relative().size_full().text_size(T::TX).line_height(relative(T::LH)).child(page).children(storage::held(s, pc, &self.chosen)).into_any_element()
    }
}

/// The open page, for the driver.
pub fn props(s: &Store) -> Value {
    let Some(pc) = s.open() else { return Value::Null };
    let id = kit::s(pc, "id");
    let mut may = json!({ "away": pc.get("onlyWhenAwayMin").cloned().unwrap_or(json!(0)) });
    for k in SWITCHES { may[k] = json!(s.on(pc, k)); }
    json!({
        "head": rules::head_parts(pc, s.now).concat(), "revoked": kit::t(pc, "revoked"), "may": may, "labels": kit::strs(pc, "labels"),
        "figures": rules::figures(pc).into_iter().map(|f| json!([f.name, f.value])).collect::<Vec<_>>(),
        "storage": storage::props(s, pc), "jobs": jobs::props(s, pc),
        "terminal": if s.term.pc.as_ref() == Some(&id) { json!({ "said": s.term.said.to_string() }) } else { Value::Null },
        "history": s.history.get(&id).map(|h| rules::history_text(h)), "rejoin": s.rejoin.get(&id),
    })
}
