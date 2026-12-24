//! The one screen, drawn (`.fac-tab`): the bar; Start, Saved factories,
//! Recent runs and Triggers, each a framed panel that scrolls on its own;
//! All runs in their place.
//!
//! `Home` has a part per piece and per row, put in by `publish`; `ListView`
//! only places their leaves. So a list that is open while a run goes on draws
//! that run's row, and nothing else.

use super::super::{act, cleanup, model::{self, s}, sizes as z, start, store::{self, with, Leaf, Part, Rows}};
use super::{new_menu, rows::{self, End, RunLine, Saved, Template, Trigger}};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::Value;

/// Recent runs shows so many; the rest are in All runs.
const RECENT: usize = 30;

// ─── What is drawn ───

/// How the panels stand at a width of the tab.
#[derive(Clone, Copy, Default, PartialEq, Debug)]
pub struct Size {
    pub three: bool,
    /// Which panels are too narrow for their count: the saved ones, the runs, the triggers.
    folds: [bool; 3],
    /// A run's time and cost go under its two lines: in Recent runs, in All runs.
    narrow: [bool; 2],
    known: bool,
}
impl Size {
    pub fn of(width: Pixels) -> Size {
        let three = width >= z::THREE_FROM;
        let rest = width - T::S_2 * 2. - z::START_W - T::S_2;
        let (saved, side) = if three { let w = (rest - T::S_2) / 2.; (w, w) } else { (rest, (rest - T::S_2) / 2.) };
        // (Inside its edge.)
        let fold = |w: Pixels| w - px(2.) < T::PH_FOLD_KIND;
        Size { three, folds: [fold(saved), fold(side), fold(side)], narrow: [side - px(2.) < z::RUN_NARROW, width - T::S_2 * 2. - px(2.) < z::RUN_NARROW], known: true }
    }
}

#[derive(Clone, Default, PartialEq, Debug)]
struct Bar { all: bool, n: Option<usize> }
/// A panel's head: its count ("" where it is not known, or has no room).
#[derive(Clone, Default, PartialEq, Debug)]
struct Head { of: &'static str, n: String }
/// What stands where a list has no rows.
#[derive(Clone, Default, PartialEq, Debug)]
enum Note { #[default] None, Say(String), Failed(&'static str, String) }
#[derive(Clone, Default, PartialEq, Debug)]
struct Foot { on: bool, n: usize, running: Option<usize> }
#[derive(Clone, Default, PartialEq, Debug)]
struct Chips { factory: Option<String>, states: Vec<(&'static str, &'static str, usize, bool)> }

/// A piece: what it shows, and its leaf.
struct Piece<T: 'static> { part: Entity<Part<T>>, leaf: Entity<Leaf<T>> }
impl<T: PartialEq + Default + 'static> Piece<T> {
    fn new(name: &'static str, draw: fn(&T, &mut Window, &mut App) -> AnyElement, cx: &mut App) -> Self { let part = Part::new(cx); Piece { leaf: Leaf::plain(name, &part, draw, cx), part } }
    fn set(&self, v: T, cx: &mut App) { Part::set(&self.part, v, cx); }
}

/// The screen's parts. It notifies only when a piece came, went or moved.
pub struct Home {
    bar: Piece<Bar>,
    heads: [Piece<Head>; 5],
    saved: Rows<Saved>,
    saved_note: Piece<Note>,
    foot: Piece<Foot>,
    tpl_head: Piece<(usize, bool)>,
    templates: Rows<Template>,
    runs: Rows<RunLine>,
    runs_note: Piece<Note>,
    triggers: Rows<Trigger>,
    triggers_note: Piece<Note>,
    chips: Piece<Chips>,
    all: Rows<RunLine>,
    all_note: Piece<Note>,
    by_name: Entity<Part<bool>>,
    place: Place,
}
/// Where the pieces stand.
#[derive(Clone, Default, PartialEq, Debug)]
struct Place { all: bool, size: Size, chosen: String, foot: bool, templates: bool, notes: [bool; 4] }

impl Home {
    pub fn make(cx: &mut App) -> Entity<Home> {
        let head = |cx: &mut App| Piece::new("factories-head", panel_head, cx);
        let note = |cx: &mut App| Piece::new("factories-note", note, cx);
        let h = Home {
            bar: Piece::new("factories-bar", bar, cx), heads: [head(cx), head(cx), head(cx), head(cx), head(cx)],
            saved: Rows::new("factories-saved", saved_row), saved_note: note(cx), foot: Piece::new("factories-foot", foot, cx),
            tpl_head: Piece::new("factories-templates", templates_head, cx), templates: Rows::new("factories-template", template_row),
            runs: Rows::new("factories-run", run_row), runs_note: note(cx), triggers: Rows::new("factories-trigger", trigger_row), triggers_note: note(cx),
            chips: Piece::new("factories-chips", chips, cx), all: Rows::new("factories-run", run_row), all_note: note(cx), by_name: Part::new(cx), place: Place::default(),
        };
        cx.new(|_| h)
    }

    #[cfg(test)]
    pub(crate) fn run_part(&self, id: &str) -> Option<&Entity<Part<RunLine>>> { self.runs.part(id) }
}

/// A trigger's row, with its factory's name.
pub(super) fn trigger_of(t: &Value, factories: &[Value], at: f64) -> Trigger {
    let id = s(t, "factoryId");
    rows::trigger(t, &factories.iter().find(|f| s(f, "id") == id).map(|f| s(f, "name")).unwrap_or_default(), &chrono::Local, at)
}

const NO_FACTORIES: &str = "No factories of your own yet. A factory is a team: a Director who owns the change request and employees with personas, wired together as a flow of steps and decisions. Start from one of the templates, build your own with New factory, or ask any Claude chat to build one for you.";
const NO_TRIGGERS: &str = "Start a factory at a time of day, when a kanban card enters a column, or when a webhook is called (CI, an issue tracker). The change request is filled in from the card or the call.";

/// Work the parts out again; what differs is put in.
pub(super) fn publish(cx: &mut App) {
    let h = store::handles(cx);
    let (facs, tpls, runs, trigs) = { let l = h.lists.read(cx); (l.factories.clone(), l.templates.clone(), l.runs.clone(), l.triggers.clone()) };
    let list = facs.clone().unwrap_or_default();
    let known = runs.as_deref().map(|r| r.as_slice());
    let all = known.unwrap_or(&[]);
    // On arrival the first factory is chosen; closed by the person, it stays so.
    with(cx, |f| { let t = &mut f.tab; if !t.sel_init && !list.is_empty() { t.sel_init = true; if t.sel.is_empty() { t.sel = rows::sorted(&list, all, &t.filter, t.by_name).first().map(|f| s(f, "id")).unwrap_or_default(); } } });
    let now = model::now_ms();
    let f = h.place.read(cx);
    let t = &f.tab;
    let count = |n: usize, why: &str, fold: bool| if !t.loaded || !why.is_empty() || fold { String::new() } else { n.to_string() };
    let failed = |what: &'static str, why: &str| Note::Failed(what, why.to_string());
    let loading = || if t.loaded { Note::None } else { Note::Say("Loading".into()) };

    let shown = rows::sorted(&list, all, &t.filter, t.by_name);
    let saved: Vec<(String, Saved)> = shown.iter().map(|v| { let id = s(v, "id"); let x = rows::saved(v, known, id == t.sel, t.at('f', &id, now)); (id, x) }).collect();
    let saved_note = if !t.failed.factories.is_empty() { failed("factories", &t.failed.factories) } else if !t.loaded { Note::Say("Loading the factories".into()) } else if list.is_empty() { Note::Say(NO_FACTORIES.into()) }
        else if saved.is_empty() { Note::Say(format!("No factory matches \"{}\"", t.filter.trim())) } else { Note::None };
    let foot = Foot { on: t.loaded && t.failed.factories.is_empty(), n: list.len(), running: known.map(|r| rows::running(&list, r)) };
    let tpl_open = t.folded("templates", false);
    let templates: Vec<(String, Template)> = if tpl_open { tpls.iter().map(|x| (s(x, "id"), rows::template(x, t.busy_tpl == s(x, "id")))).collect() } else { vec![] };

    let line = |r: &Value, project: bool, narrow: bool| { let id = s(r, "id"); let x = rows::run(r, project, narrow, t.at('r', &id, now)); (id, x) };
    let recent: Vec<(String, RunLine)> = if t.view == "runs" { vec![] } else { all.iter().take(RECENT).map(|r| line(r, false, t.size.narrow[0])).collect() };
    let runs_note = if !t.failed.runs.is_empty() { failed("runs", &t.failed.runs) } else if !t.loaded { loading() } else if all.is_empty() { Note::Say("No runs yet. Start a factory here, or from a project's Factory panel.".into()) } else { Note::None };
    let trig = trigs.clone().unwrap_or_default();
    let triggers: Vec<(String, Trigger)> = trig.iter().map(|v| { let id = s(v, "id"); let x = trigger_of(v, &list, t.at('t', &id, now)); (id, x) }).collect();
    let triggers_note = if !t.failed.triggers.is_empty() { failed("triggers", &t.failed.triggers) } else if !t.loaded { loading() } else if triggers.is_empty() { Note::Say(NO_TRIGGERS.into()) } else { Note::None };

    let (mut chips, mut every, mut all_n, mut all_note) = (Chips::default(), vec![], String::new(), Note::None);
    if t.view == "runs" {
        let of: Vec<&Value> = all.iter().filter(|r| t.run_factory.is_empty() || s(r, "factoryId") == t.run_factory).collect();
        all_n = count(of.len(), &t.failed.runs, false);
        if !t.run_factory.is_empty() { chips.factory = Some(list.iter().find(|f| s(f, "id") == t.run_factory).map(|f| s(f, "name")).filter(|n| !n.is_empty()).unwrap_or_else(|| "This factory".into())); }
        if t.loaded && t.failed.runs.is_empty() {
            chips.states = rows::FILTERS.iter().map(|(k, words)| (*k, *words, of.iter().filter(|r| rows::matches(r, k)).count(), t.run_filter == *k)).filter(|c| c.2 > 0 || c.0 == "all" || c.3).collect();
        }
        every = of.iter().filter(|r| rows::matches(r, &t.run_filter)).map(|r| line(r, true, t.size.narrow[1])).collect();
        all_note = if !t.failed.runs.is_empty() { failed("runs", &t.failed.runs) } else if !t.loaded { loading() } else if of.is_empty() { Note::Say("No runs yet. Start a factory from the list, or from a project's Factory panel.".into()) }
            else if every.is_empty() { Note::Say("No run is in this state".into()) } else { Note::None };
    }
    let bar = Bar { all: t.view == "runs", n: (t.loaded && t.failed.factories.is_empty()).then_some(list.len()) };
    let heads = [("start", String::new()), ("saved", count(list.len(), &t.failed.factories, t.size.folds[0])), ("runs", count(all.len(), &t.failed.runs, t.size.folds[1])), ("triggers", count(trig.len(), &t.failed.triggers, t.size.folds[2])), ("all", all_n)];
    let place = Place { all: bar.all, size: t.size, chosen: t.sel.clone(), foot: foot.on, templates: !tpls.is_empty(), notes: [&saved_note, &runs_note, &triggers_note, &all_note].map(|n| *n != Note::None) };
    let by_name = t.by_name;

    h.shown.home.update(cx, |x, cx| {
        x.bar.set(bar, cx);
        for (p, (of, n)) in x.heads.iter().zip(heads) { p.set(Head { of, n }, cx); }
        x.saved_note.set(saved_note, cx); x.foot.set(foot, cx); x.tpl_head.set((tpls.len(), tpl_open), cx); x.runs_note.set(runs_note, cx); x.triggers_note.set(triggers_note, cx); x.chips.set(chips, cx); x.all_note.set(all_note, cx);
        Part::set(&x.by_name, by_name, cx);
        let moved = [x.saved.set(saved, cx), x.templates.set(templates, cx), x.runs.set(recent, cx), x.triggers.set(triggers, cx), x.all.set(every, cx), x.place != place];
        x.place = place;
        if moved.contains(&true) { cx.notify(); }
    });
}

// ─── The pieces ───

/// Words in a list's place (`.fac-note`), or why it did not come.
fn note(n: &Note, _: &mut Window, _: &mut App) -> AnyElement {
    match n {
        Note::None => div().into_any_element(),
        Note::Say(t) => div().py(T::S_2).px(T::S_1).text_size(T::TX_DESC).line_height(relative(z::LH_LEDE)).text_color(T::t2()).child(t.clone()).into_any_element(),
        Note::Failed(what, why) => w::not_loaded(*what, *what, &w::LoadError::Said(why.clone().into()), Some(w::act(|_, cx| act("retry", "", "", cx)))).into_any_element(),
    }
}

/// A small button with one of Crundi's own icons (`small_button` takes the kit's names, which have no history).
fn small_ico(id: &'static str, icon: Ico, words: &'static str) -> gpui_component::button::Button {
    w::look(gpui_component::button::Button::new(id), w::Kind::Ghost).rounded(T::BTN_RADIUS).flex_none().child(w::find::mark(words)).h(T::BTN_H_SM).px(T::BTN_PAD_X_SM).gap(T::BTN_GAP)
        .child(w::ico(icon, T::BTN_ICON)).child(div().min_w_0().whitespace_nowrap().text_size(T::BTN_TEXT_SM).font_weight(T::BTN_WEIGHT).child(words))
}

fn bar(x: &Bar, window: &mut Window, cx: &mut App) -> AnyElement {
    let at = w::Anchor::of("fac-new-at", window, cx);
    let (a, open) = (at.clone(), w::menu_opener(cx).is_some_and(|o| o == "fac-new"));
    let trail = if x.all { vec![w::crumb("Factories", |_, cx| act("view", "library", "", cx)), w::crumb_here("All runs")] } else { vec![w::crumb_here("Factories")] };
    w::page_bar().bg(T::bg0())
        .child(div().flex().items_center().min_w_0().child(w::crumbs("fac-crumbs", Some(Ico::Factory), trail))
            .when_some(x.n.filter(|_| !x.all), |d, n| d.child(div().flex_none().ml(T::S_2).font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(n.to_string()))))
        .child(w::bar_space())
        .when(!x.all, |d| d.child(small_ico("fac-all-runs", Ico::History, "All runs").on_click(|_, _, cx| act("view", "runs", "", cx))))
        .child(w::small_button("fac-cleanup", "Cleanup", Some(IconName::Trash), w::Kind::Ghost).on_click(|_, _, cx| cx.defer(cleanup::open)))
        .child(w::small_button("fac-import", "Import", Some(IconName::Upload), w::Kind::Ghost).on_click(|_, _, cx| act("import", "", "", cx)))
        .child(div().relative().flex_none().child(at.measure()).child(w::small_button("fac-new", "New factory", Some(IconName::Plus), if open { w::Kind::Open } else { w::Kind::Default })
            .on_click(move |e, _, cx| new_menu(w::Placement::BelowEnd(a.bounds()), e.is_keyboard(), cx))))
        .into_any_element()
}

fn panel_head(x: &Head, _: &mut Window, _: &mut App) -> AnyElement {
    let (icon, title) = match x.of { "start" => (Ico::Play, "Start a factory"), "saved" => (Ico::Factory, "Saved factories"), "runs" => (Ico::History, "Recent runs"), "triggers" => (Ico::Clock, "Triggers"), _ => (Ico::History, "All runs") };
    div().flex().flex_none().items_center().gap(T::S_2).w_full().h(T::PH_H).pl(T::S_3).pr(T::S_1).border_b_1().border_color(T::line())
        .child(div().flex_none().text_color(T::t3()).child(w::ico(icon, T::IC_TAB)))
        .child(div().min_w_0().truncate().text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child(title))
        .when(!x.n.is_empty(), |d| d.child(div().flex_none().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(x.n.clone())))
        .child(div().flex_1())
        .when(x.of == "runs", |d| d.child(w::small_button("fac-runs-all", "All runs", None, w::Kind::Ghost).on_click(|_, _, cx| act("view", "runs", "", cx))))
        .when(x.of == "triggers", |d| d.child(w::small_button("fac-trigger-add", "Add trigger", Some(IconName::Plus), w::Kind::Ghost).on_click(|_, _, cx| act("list-trigger", "", "", cx))))
        .into_any_element()
}

/// The end of a row: a dot, words, and a figure in mono.
fn end(e: &End, off: bool) -> w::RtLine {
    let (dot, words) = (e.dot, w::words(&e.text).mono(&e.mono).el(Some(if off { T::t3() } else { T::t2() })));
    div().flex().items_center().when(!dot.is_empty(), |d| d.child(div().flex_none().mr(z::DOT_GAP).child(w::status_dot(dot, false)))).child(words).into_any_element().into()
}

fn saved_row(x: &Saved, _: &mut Window, _: &mut App) -> AnyElement {
    let on = |what: &'static str| { let id = x.id.clone(); move |_: &ClickEvent, _: &mut Window, cx: &mut App| act(what, &id, "", cx) };
    let id = x.id.clone();
    let lit = x.open && x.crown;
    let row = w::lrow("row", x.name.clone()).sub(x.sub.clone()).on(move |_, cx| act("pick", &id, "", cx)).rt(end(&x.end, false), "");
    // (The chosen one's crown is lit: the row's own icon has one colour.)
    let row = if lit { row } else { row.icon(if x.crown { Ico::Crown } else { Ico::Factory }) };
    let ghost = |id: &'static str, words: SharedString, icon: Option<IconName>| w::small_button(id, words, icon, w::Kind::Ghost);
    div().id("factory").relative().w_full().rounded(T::R_CTL).aria_expanded(x.open)
        .child(div().relative().child(row).when(lit, |d| d.child(div().absolute().left(T::S_2).top_0().bottom_0().w(z::LROW_LEAD).flex().items_center().justify_center().text_color(T::warn()).child(w::ico(Ico::Crown, T::IC)))))
        .when(x.open, |d| d.bg(T::bg2())
            .child(div().absolute().left_0().top(z::BAR_IN).bottom(z::BAR_IN).w(z::BAR_W).rounded(z::BAR_W / 2.).bg(T::accent()))
            .child(div().pl(z::OPEN_IN).pr(T::S_3).pb(T::S_3)
                .when(!x.desc.is_empty(), |d| d.child(div().mb(T::S_2).text_size(T::TX_DESC).line_height(relative(z::LH_DESC)).text_color(T::t2()).child(x.desc.clone())))
                .child(div().flex().flex_wrap().gap(T::S_1).mb(T::S_3)
                    .children(x.departments.iter().enumerate().map(|(i, n)| w::pill(("dept", i), n.clone()).bg(transparent_black()).border_1().border_dashed().border_color(T::accent().opacity(z::DASH))))
                    .child(w::pill_box("ready").bg(transparent_black()).border_1().border_color(T::line_2()).text_color(if x.ready { T::t1() } else { T::warn() })
                        .child(div().flex_none().text_color(if x.ready { T::ok() } else { T::warn() }).child(w::ico(if x.ready { Ico::Check } else { Ico::AlertTriangle }, T::IC_CHEV)))
                        .child(if x.ready { "Ready".to_string() } else { format!("Draft · {} to fix", x.to_fix) })))
                .child(div().flex().flex_wrap().gap(T::S_2)
                    .child(w::small_button("edit", "Edit", Some(IconName::Pencil), w::Kind::Default).on_click(on("edit")))
                    .when_some(x.run.clone(), |d, (run, short)| d.child(ghost("open-run", if short.is_empty() { "Open run".into() } else { format!("Open run {short}").into() }, None).on_click(move |_, _, cx| act("open-run", &run, "", cx))))
                    .child(w::disabled(ghost("start", "Start".into(), Some(IconName::Play)), !x.ready).when(!x.ready, |b| b.tooltip("Fix it in the editor first")).on_click(on("list-start")))
                    .child(ghost("copy", "Duplicate".into(), Some(IconName::Copy)).on_click(on("copy")))
                    .child(ghost("export", "Export".into(), Some(IconName::Download)).on_click(on("export")))
                    .child(ghost("delete", "Delete".into(), Some(IconName::Trash)).text_color(T::bad()).on_click(on("delete"))))))
        .into_any_element()
}

fn foot(x: &Foot, _: &mut Window, _: &mut App) -> AnyElement {
    let words = w::words("").mono(x.n.to_string()).text(if x.n == 1 { " factory" } else { " factories" });
    let words = match x.running { Some(k) => words.text(", ").mono(k.to_string()).text(" running"), None => words };
    div().flex().flex_none().items_center().w_full().h(z::FOOT_H).px(T::S_3).border_t_1().border_color(T::line()).text_size(T::TX_META).text_color(T::t3()).child(words.el(Some(T::t2()))).into_any_element()
}

fn templates_head(&(n, open): &(usize, bool), _: &mut Window, _: &mut App) -> AnyElement {
    div().w_full().child(w::sect("fac-templates", "Templates").n(n).folds(open, |_, cx| act("fold", "templates", "", cx)))
        .when(open, |d| d.child(div().py(T::S_2).px(T::S_1).text_size(T::TX_DESC).line_height(relative(z::LH_LEDE)).text_color(T::t2()).child("Modelled on how real teams work. Use one as it is, then change it to fit how your team works.")))
        .into_any_element()
}

fn template_row(x: &Template, _: &mut Window, _: &mut App) -> AnyElement {
    let id = x.id.clone();
    let use_it = if x.busy { w::busy("use", "Use this", w::Kind::Default, w::Ctl::Small) } else { w::small_button("use", "Use this", None, w::Kind::Default).on_click(move |_, _, cx| act("use-template", &id, "", cx)) };
    w::lrow("template", x.name.clone()).icon(Ico::Copy).sub(x.good_for.clone()).tip(x.tip.clone()).rt(use_it.into_any_element(), "").into_any_element()
}

fn run_row(x: &RunLine, _: &mut Window, _: &mut App) -> AnyElement {
    let id = x.id.clone();
    let open = move |cx: &mut App| act("open-run", &id, "", cx);
    let line = if x.project.is_empty() { x.line.clone() } else { format!("{} · {}", x.project, x.line) };
    let took = if x.cost.is_empty() { w::mono(&x.took) } else { w::mono(&x.took).text(" · ").mono(&x.cost) };
    let row = w::lrow("run", x.name.clone()).id(x.short.clone()).note(x.task.clone()).sub(line).sub_tone(x.tone).dot(x.dot, false).tip(x.task.clone());
    if !x.narrow { return row.rt(w::mono(&x.at), took).on(move |_, cx| open(cx)).into_any_element(); }
    // Too narrow for the two lines at the right: they are its third.
    let last = |t: w::Words| t.el(Some(T::t2()));
    div().id("run-narrow").relative().w_full().h(z::RUN_NARROW_H).py(T::S_05).rounded(T::R_CTL).cursor_pointer().tab_index(0).role(Role::Button).aria_label(x.name.clone())
        .hover(|d| d.bg(T::bg2())).active(|d| d.bg(T::bg3())).focus_visible(|d| d.border_1().border_color(T::accent())).on_click(move |_, _, cx| open(cx))
        .child(div().h(z::LROW_H - T::S_1).child(row))
        .child(div().flex().justify_between().h(z::LINE_H).pl(T::S_2 + z::LROW_LEAD + T::S_3).pr(T::S_2).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(last(w::mono(&x.at))).child(last(took)))
        .into_any_element()
}

fn trigger_row(x: &Trigger, _: &mut Window, _: &mut App) -> AnyElement {
    let id = x.id.clone();
    let icon = match x.kind.as_str() { "schedule" => Ico::Calendar, "kanban" => Ico::Kanban, "webhook" => Ico::Link, "tag" => Ico::Branch, _ => Ico::Zap };
    w::lrow("trigger", x.name.clone()).icon(icon).sub(x.sub.clone()).off(!x.on).rt(end(&x.end, !x.on), "").on(move |_, cx| act("list-trigger", &id, "", cx)).into_any_element()
}

fn chips(x: &Chips, _: &mut Window, _: &mut App) -> AnyElement {
    let chip = |id: ElementId, on: bool| w::pill_box(id).border_1().border_color(T::line_2()).cursor_pointer().tab_index(0).role(Role::Button).aria_toggled(if on { Toggled::True } else { Toggled::False })
        .bg(if on { T::bg3() } else { transparent_black() }).text_color(if on { T::t1() } else { T::t2() }).hover(|d| d.bg(T::bg3())).focus_visible(|d| d.border_color(T::accent()));
    div().flex().flex_wrap().w_full().gap(T::S_2).pt(T::S_3).px(T::S_3).pb(T::S_2)
        .when_some(x.factory.clone(), |d, n| d.child(w::tip(chip("of".into(), true), "Show every factory's runs").child(w::find::mark(n.clone())).child(n).child(w::ico(Ico::X, T::IC_CHEV)).on_click(|_, _, cx| act("runs-of", "", "", cx))))
        .children(x.states.iter().map(|(k, words, n, on)| {
            let k = *k;
            chip(ElementId::Name(k.into()), *on).gap(z::DOT_GAP).text_color(T::t1()).child(w::find::mark(*words)).child(*words).child(div().ml(z::DOT_GAP).font_family(T::MONO_DS).text_color(T::t3()).child(n.to_string())).on_click(move |_, _, cx| act("run-filter", k, "", cx))
        })).into_any_element()
}

/// The filter of the saved factories, and their order: a view of its own, for its caret.
struct Tools { by_name: Entity<Part<bool>>, box_: Option<(Entity<w::InputState>, Subscription)>, _sub: Subscription }
impl Tools {
    fn new(by_name: &Entity<Part<bool>>, cx: &mut App) -> Entity<Tools> { let by_name = by_name.clone(); cx.new(|cx| Tools { _sub: cx.observe(&by_name, |_, _, cx| cx.notify()), by_name, box_: None }) }
}
impl Render for Tools {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("factories-tools");
        // What was filtered before stays (the driver's word too).
        let is = with(cx, |f| f.tab.filter.clone());
        let e = self.box_.get_or_insert_with(|| {
            let e = cx.new(|cx| w::InputState::new(window, cx).placeholder("Filter by name, department or person").default_value(is));
            let sub = cx.subscribe(&e, |_, e, ev: &w::InputEvent, cx| if matches!(ev, w::InputEvent::Change) { let v = e.read(cx).value().to_string(); cx.defer(move |cx| act("filter", &v, "", cx)); });
            (e, sub)
        }).0.clone();
        let on = *self.by_name.read(cx).get() as usize;
        div().w_full().h(z::TOOLS_H).flex().items_center().gap(T::S_2).pt(T::S_3).px(T::S_3).pb(T::S_2)
            .child(div().flex_1().min_w_0().child(gpui::Styled::h(w::input(&e), T::H_SM).prefix(div().text_color(T::t3()).child(w::ico(Ico::Search, T::IC)))))
            .child(w::segmented("fac-sort", &["Last run", "Name"], on, |i, _, cx| act("sort", if *i == 1 { "name" } else { "run" }, "", cx)))
    }
}

// ─── The layout ───

/// The tab's screen, placed by the area's `Screen`.
pub struct ListView { home: Entity<Home>, tools: Entity<Tools>, form: Entity<start::Form>, _sub: Subscription }
impl ListView {
    pub fn new(cx: &mut App) -> Entity<ListView> {
        let home = store::handles(cx).shown.home;
        let by_name = home.read(cx).by_name.clone();
        let (tools, form) = (Tools::new(&by_name, cx), start::column(cx));
        cx.new(|cx| ListView { _sub: cx.observe(&home, |_, _, cx| cx.notify()), home, tools, form })
    }
}

/// A framed panel (`.ds-pn`): its head, and what follows.
fn panel(head: &Piece<Head>) -> Div { w::panel_frame(false, false).child(Leaf::row(&head.leaf, T::PH_H)) }
fn scroll(id: &'static str) -> Stateful<Div> { div().id(id).flex_1().min_h_0().overflow_y_scroll() }

impl Render for ListView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        // (Measured as it is laid out; before that, the window less its rail.)
        let size = { let s = self.home.read(cx).place.size; if s.known { s } else { Size::of(window.viewport_size().width - T::H_ROW - T::S_2) } };
        let me = self.home.clone();
        let probe = canvas(move |b, _, cx| { let is = Size::of(b.size.width); if me.read(cx).place.size != is { cx.defer(move |cx| { with(cx, |f| f.tab.size = is); super::super::publish(cx); }); } }, |_, _, _, _| {}).absolute().inset_0();
        // (What a leaf's height needs is asked before the parts are borrowed.)
        let fits = |rows: Vec<Entity<Leaf<Saved>>>, chosen: Option<usize>, cx: &mut App| rows.iter().enumerate().map(|(i, l)| if Some(i) == chosen { Leaf::fit(l, cx) } else { Leaf::row(l, z::LROW_H) }).collect::<Vec<_>>();
        let (saved, chosen, all) = { let h = self.home.read(cx); (h.saved.iter().map(|r| r.1.clone()).collect::<Vec<_>>(), h.saved.iter().position(|r| r.0 == h.place.chosen), h.place.all) };
        let saved = if all { vec![] } else { fits(saved, chosen, cx) };
        let (notes, tpl, chips) = { let h = self.home.read(cx); ([&h.saved_note, &h.runs_note, &h.triggers_note, &h.all_note].map(|p| p.leaf.clone()), h.tpl_head.leaf.clone(), h.chips.leaf.clone()) };
        let notes = notes.map(|l| Leaf::fit(&l, cx));
        let (tpl, chips) = (Leaf::fit(&tpl, cx), Leaf::fit(&chips, cx));

        let h = self.home.read(cx);
        let on = h.place.notes;
        let mut notes = notes.into_iter().zip(on).map(|(n, on)| on.then_some(n));
        let (saved_note, runs_note, triggers_note, all_note) = (notes.next().flatten(), notes.next().flatten(), notes.next().flatten(), notes.next().flatten());
        let root = div().relative().flex().flex_col().size_full().min_h_0().bg(T::bg0()).text_color(T::t1()).child(probe).child(Leaf::row(&h.bar.leaf, T::H_ROW));
        let run_h = |narrow: bool| if narrow { z::RUN_NARROW_H } else { z::LROW_H };
        if all {
            let (n, home, rh) = (h.all.len(), self.home.clone(), run_h(size.narrow[1]));
            // (Only the rows in view are made; the filter stands over them.)
            let list = uniform_list("fac-all-list", n, move |range, _, cx| { let h = home.read(cx); range.filter_map(|i| h.all.leaf(i).map(|l| div().px(T::S_2).w_full().h(rh).child(Leaf::row(l, rh)))).collect::<Vec<_>>() }).flex_1().min_h_0().pt(T::S_1).pb(T::S_2);
            return root.child(panel(&h.heads[4]).flex_1().m(T::S_2).child(chips).when_some(all_note, |d, n| d.child(div().px(T::S_2).child(n))).child(list));
        }
        let start = panel(&h.heads[0]).flex_none().w(z::START_W).child(div().flex_1().min_h_0().child(self.form.clone().cached(StyleRefinement::default().size_full())));
        let list = scroll("fac-saved").child(self.tools.clone().cached(StyleRefinement::default().w_full().h(z::TOOLS_H)))
            .child(div().flex().flex_col().px(T::S_2).pb(T::S_2).children(saved_note).children(saved))
            .when(h.place.templates, |d| d.child(div().flex().flex_col().pt(T::S_3).px(T::S_2).pb(T::S_2).child(tpl).children(h.templates.iter().map(|r| Leaf::row(r.1, z::LROW_H)))));
        let saved = panel(&h.heads[1]).child(list).when(h.place.foot, |d| d.child(Leaf::row(&h.foot.leaf, z::FOOT_H)));
        let rows = || div().flex().flex_col().pt(T::S_1).px(T::S_2).pb(T::S_2);
        let runs = panel(&h.heads[2]).child(scroll("fac-runs").child(rows().children(runs_note).children(h.runs.iter().map(|r| Leaf::row(r.1, run_h(size.narrow[0]))))));
        let triggers = panel(&h.heads[3]).child(scroll("fac-triggers").child(rows().children(triggers_note).children(h.triggers.iter().map(|r| Leaf::row(r.1, z::LROW_H)))));
        let share = |d: Div, by: f32| { let mut d = d.min_w_0().min_h_0(); let st = d.style(); (st.flex_grow, st.flex_shrink, st.flex_basis) = (Some(by), Some(1.), Some(relative(0.).into())); d };
        let cols = div().flex().flex_1().min_h_0().gap(T::S_2).p(T::S_2).child(start);
        root.child(if size.three {
            cols.child(share(saved, 1.)).child(share(div(), 1.).flex().flex_col().gap(T::S_2).child(share(runs, z::RUNS_SHARE)).child(share(triggers, 1.)))
        } else {
            cols.child(share(div(), 1.).flex().flex_col().gap(T::S_2).child(share(saved, z::SAVED_SHARE)).child(share(div(), 1.).flex().gap(T::S_2).child(share(runs, 1.)).child(share(triggers, 1.))))
        })
    }
}
