//! The side panel (the web's `.ff-right`): what is chosen, or the settings, the issues, the Dry run, the team; its head,
//! and the pieces every panel is made of (tools/factory-flow/src/ui.jsx and fields.jsx).

use super::*;

/// Why a control is off while a dry run is on.
pub(super) const HELD: &str = "End the dry run first";
/// Over the fields of a step, a person, a connection and the settings while a dry run is on.
const CHANGE_HELD: &str = "Nothing can be changed during a dry run. End it first.";

thread_local! {
    /// Whether the panel being drawn is held by a dry run: the pieces below read it (they are made without the panel).
    static HOLD: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// A dry run holds the panel being drawn: switches, choices, Delete and adding are off, the boxes read only.
pub(super) fn held() -> bool { HOLD.with(|h| h.get()) }
/// A button that changes the factory: off, saying why, while a dry run is on.
pub(super) fn hold(b: gpui_component::button::Button, off: bool, on_click: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> gpui_component::button::Button {
    if held() { w::disabled(b, true).tooltip(HELD) } else { w::disabled(b, off).on_click(on_click) }
}

/// A segmented control that changes the factory: dimmed, not pressable, saying why, while a dry run is on (the
/// shared segmented control has no off state of its own; its keys reach a factory that refuses the change).
pub(super) fn hold_seg(id: &'static str, el: Div) -> AnyElement {
    if !held() { return el.into_any_element(); }
    w::tip(div().id(id).relative().w_full().flex().opacity(T::O_OFF).child(el).child(div().absolute().inset_0().occlude()), HELD).into_any_element()
}

/// Which panel.
#[derive(Clone, Default, PartialEq, Debug)]
pub enum Pane { #[default] Settings, Person { id: String, node: String }, Node(String), Edge(String), Team(Option<String>), Issues, Dry }

/// What the side panel shows.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Side {
    pub pane: Pane,
    /// The factory without its steps' places, and what the server found in it at its last save.
    pub f: Shared<Value>,
    pub v: Shared<Value>,
    pub can: Can,
    pub known: Shared<Vec<(String, String)>>,
    pub secrets: Option<Shared<Vec<Value>>>,
    pub workers: Option<Shared<Vec<(String, String, bool)>>>,
    pub windows: Shared<Value>,
    pub sizes: Shared<Value>,
    pub sects: Shared<BTreeSet<String>>,
    pub renaming: String,
    pub slash: Option<Slash>,
    pub draft: bool,
    pub dry: Option<Dry>,
    pub dry_err: String,
    pub dry_busy: bool,
    /// A dry run is on: nothing of the factory can be changed (`held()` while the panel is drawn).
    pub held: bool,
}

impl Side {
    pub fn of(e: &E, f: Shared<Value>, can: Can, slash: Option<Slash>) -> Side {
        let pane = match e.side {
            InSide::Issues => Pane::Issues,
            InSide::Dry => Pane::Dry,
            InSide::Team => Pane::Team(e.add_to.clone()),
            InSide::Settings => Pane::Settings,
            InSide::None => match (e.person(), &e.sel) {
                (Some(id), _) => Pane::Person { id, node: e.node().unwrap_or("").into() },
                (_, Some(Sel::Node(i))) => Pane::Node(i.clone()),
                (_, Some(Sel::Edge(i))) => Pane::Edge(i.clone()),
                _ => Pane::Settings,
            },
        };
        let dry = if pane == Pane::Dry { e.dry.clone() } else { None };
        Side { pane, f, v: e.validation.clone(), can, known: e.known.clone(), secrets: e.secrets.clone(), workers: e.workers.clone(), windows: e.windows.clone(), sizes: e.sizes.clone(), sects: e.sects.clone(),
            renaming: e.renaming.clone(), slash, draft: e.draft(), dry, dry_err: e.dry_err.clone(), dry_busy: e.dry_busy, held: e.dry.is_some() }
    }
    /// What the boxes are of: another panel has its own.
    fn scope(&self) -> String {
        match &self.pane {
            Pane::Settings => "settings".into(), Pane::Person { id, .. } => format!("person:{id}"), Pane::Node(i) => format!("node:{i}"), Pane::Edge(i) => format!("edge:{i}"),
            Pane::Team(_) => "team".into(), Pane::Issues => "issues".into(), Pane::Dry => format!("dry:{}", self.dry.as_ref().map_or(0, |d| d.n)),
        }
    }
    pub fn is_open(&self, sect: &str) -> bool { self.sects.contains(sect) }
    /// What the driver reads of the panel.
    pub fn props(&self) -> Value {
        let (f, v) = (&*self.f, &*self.v);
        let words = |l: Vec<Issue>| l.into_iter().map(|i| if i.fix.is_empty() { i.message } else { format!("{} {}", i.message, i.fix) }).collect::<Vec<_>>();
        let mut o = json!({ "mode": "settings", "kindLabel": "", "label": "", "name": "", "issues": [], "people": employees(f).iter().map(|p| team::name_of(Some(p))).collect::<Vec<_>>(), "dkind": "", "options": [], "rounds": "", "issuesTitle": "", "persona": "", "edgeDesc": "" });
        match &self.pane {
            Pane::Settings => o["name"] = json!(s(f, "name")),
            Pane::Person { id, node } => {
                let r = tree::person(f, id);
                o["mode"] = json!("person");
                (o["name"], o["persona"]) = (json!(tree::shown_name(r)), json!(r.map(|r| s(r, "persona")).unwrap_or_default()));
                (o["kindLabel"], o["model"]) = (json!(role_words(f, id)), json!(r.map(|r| team::model_label(&s(r, "model"), &s(r, "effort"))).unwrap_or_default()));
                o["compact"] = json!(team::tokens_short(r.and_then(team::autocompact_of)));
                if let Some(n) = tree::node(f, node) {
                    o["label"] = json!(tree::shown_label(Some(n)));
                    o["branches"] = json!(team::branch_rows(f, node, v).into_iter().map(|b| json!({ "id": b.id, "name": b.name, "words": b.words, "bad": b.bad, "edge": b.edge })).collect::<Vec<_>>());
                    o["finish"] = json!(team::finish_words(f, node).text);
                }
                o["issues"] = json!(words(issues_of(v, |i| of_person(i, id) || !node.is_empty() && of_node(i, node))));
            }
            Pane::Node(id) => if let Some(n) = tree::node(f, id) {
                o["mode"] = json!("node");
                (o["kindLabel"], o["label"]) = (json!(kind_label(n)), json!(tree::shown_label(Some(n))));
                let (kind, options) = tree::decision_of(n);
                if tree::node_type(n) == "decision" { (o["dkind"], o["options"]) = (json!(kind), json!(options.iter().map(|x| x.label.clone()).collect::<Vec<_>>())); }
                if tree::node_type(n) == "ask" { o["options"] = json!(arr(&n["ask"], "replies").iter().map(|r| s(r, "label")).collect::<Vec<_>>()); }
                o["issues"] = json!(words(issues_of(v, |i| of_node(i, id))));
            },
            Pane::Edge(id) => if let Some(e) = rules::edge(f, id) {
                let note = tree::edge_kind(e) == "note";
                (o["mode"], o["kindLabel"]) = (json!("edge"), json!(edge_name(e)));
                (o["rounds"], o["edgeDesc"], o["label"]) = (json!(if note { String::new() } else { number_text("rounds", tree::max_rounds(e)) }), json!(edge_words(f, e)), json!(tree::note_label(e)));
                o["issues"] = json!(words(issues_of(v, |i| s(i, "edgeId") == *id)));
            },
            Pane::Team(to) => { o["mode"] = json!("team"); o["kindLabel"] = json!(if to.is_some() { "Who does this step" } else { "Team" }); }
            Pane::Issues => { o["mode"] = json!("issues"); o["issuesTitle"] = json!(issues_title(v)); o["issues"] = json!(words(issues_of(v, |_| true))); }
            Pane::Dry => o["mode"] = json!("dry"),
        }
        o
    }
}

/// A branch's name is no longer typed.
pub(super) fn left(key: &str, cx: &mut App) {
    if key.starts_with("branch-name:") && with(cx, |e| !std::mem::take(&mut e.renaming).is_empty()) { crate::factories::publish(cx); }
}

/// The side panel.
pub(super) fn side_view(d: &Side, p: &mut Fields, window: &mut Window, cx: &mut Context<Fields>) -> AnyElement {
    let scope = d.scope();
    p.scope(&scope, d.known.clone());
    let changes = matches!(d.pane, Pane::Settings | Pane::Person { .. } | Pane::Node(_) | Pane::Edge(_) | Pane::Team(_));
    p.held = d.held && changes;
    HOLD.with(|h| h.set(p.held));
    let (head, body) = match &d.pane {
        Pane::Settings => settings(d, p, window, cx),
        Pane::Person { id, node } => person_side(d, id, node, p, window, cx),
        Pane::Node(id) => node(d, id, p, window, cx),
        Pane::Edge(id) => edge(d, id, p, window, cx),
        Pane::Team(to) => who(d, to.as_deref()),
        Pane::Issues => issues(d),
        Pane::Dry => dry(d, p, window, cx),
    };
    HOLD.with(|h| h.set(false));
    // (A dry run: the web's ff-hint over the fields, as the left column's.)
    let body = if p.held { div().flex().flex_col().gap(T::S_3).child(div().id("ed-held").role(Role::Status).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(w::find::mark(CHANGE_HELD)).child(CHANGE_HELD)).child(body) } else { body };
    // (.ff-pbody: its scroll is the panel's own, and starts over with another panel.)
    div().id("ed-side").key_context("FactorySide").size_full().flex().flex_col().bg(T::bg1()).border_l_1().border_color(T::line()).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1())
        .child(head)
        .child(div().id(SharedString::from(format!("ed-body:{scope}"))).flex_1().min_h_0().w_full().overflow_y_scroll()
            .child(body.w_full().pt(T::S_3).px(T::S_4).pb(T::S_6)))
        .into_any_element()
}

/// A panel's body: its fields, 16 apart.
pub(super) fn body() -> Div { div().flex().flex_col().gap(T::S_4) }

/// A panel's head (`PanelHead`): the icon in its tone, the name, its role unless the name says it already, and what can be done.
pub(super) struct Head { pub icon: Ico, pub tone: Hsla, pub name: String, pub role: String, pub role_tone: Hsla, pub copy: bool, pub delete: Option<(&'static str, &'static str, String)>, pub close: bool }
impl Head {
    pub fn new(icon: Ico, name: impl Into<String>, role: impl Into<String>) -> Head { Head { icon, tone: T::t2(), name: name.into(), role: role.into(), role_tone: T::t3(), copy: true, delete: None, close: true } }
    pub fn tone(mut self, icon: Hsla, role: Hsla) -> Self { (self.tone, self.role_tone) = (icon, role); self }
    pub fn no_copy(mut self) -> Self { self.copy = false; self }
    pub fn stays(mut self) -> Self { self.close = false; self }
    pub fn delete(mut self, tip: &'static str, what: &'static str, x: impl Into<String>) -> Self { self.delete = Some((tip, what, x.into())); self }
    pub fn el(self) -> AnyElement {
        let same = self.role.trim().to_lowercase() == self.name.trim().to_lowercase();
        div().flex().flex_none().w_full().min_w_0().items_center().gap(T::S_2).h(T::PH_H).pl(T::S_4).pr(T::S_2).border_b_1().border_color(T::line())
            .child(div().flex().flex_none().text_color(self.tone).child(w::ico(self.icon, z::HEAD_ICON)))
            .child(div().min_w_0().truncate().text_size(T::TX).font_weight(T::W_500).child(self.name))
            .when(!self.role.is_empty() && !same, |d| d.child(div().flex_shrink(1.).min_w_0().truncate().text_size(T::TX_META).text_color(self.role_tone).child(self.role)))
            .child(div().flex_1())
            .child(div().flex().flex_none().items_center().gap(T::S_05)
                .when(self.copy, |d| d.child(w::icon_button("ed-copy", IconName::Copy, "Copy as JSON").on_click(a("e-copy-json", ""))))
                .when_some(self.delete, |d, (tip, what, x)| d.child(hold(w::icon_button("ed-delete", IconName::Trash, tip), false, a(what, x))))
                .when(self.close, |d| d.child(w::icon_button("ed-close", IconName::X, "Close").on_click(a("e-close", "")))))
            .into_any_element()
    }
}

/// What the panel is about, for the clipboard.
pub(super) fn copy_json(cx: &mut App) {
    let v = with(cx, |e| {
        let f = &*e.f;
        if let Some(id) = e.person() {
            let r = tree::person(f, &id).cloned().unwrap_or_default();
            return match e.node().and_then(|n| tree::node(f, n)) { Some(n) => json!({ "person": r, "node": n }), None => r };
        }
        match &e.sel { Some(Sel::Node(i)) => tree::node(f, i).cloned(), Some(Sel::Edge(i)) => rules::edge(f, i).cloned(), _ => None }.unwrap_or_else(|| f.clone())
    });
    w::copy_text(serde_json::to_string_pretty(&v).unwrap_or_default(), "Copied as JSON", cx);
}

// ─── The pieces ───

/// A line that explains (.ff-hint).
pub(super) fn hint(t: impl Into<SharedString>) -> Div { div().w_full().text_size(T::TX_META).line_height(relative(z::HINT_LH)).text_color(T::t3()).child(t.into()) }
/// A field's label (.ds-label: 18 high, 8 under it).
pub(super) fn label(t: impl Into<SharedString>) -> Div { w::field_label(t).line_height(relative(T::LH)).pb(T::S_2) }
/// A field: its label, itself, and what explains it ("" for nothing).
pub(super) fn field(label: impl Into<SharedString>, el: impl IntoElement, explains: impl Into<SharedString>) -> Div {
    let explains: SharedString = explains.into();
    div().w_full().min_w_0().flex().flex_col().gap(z::FIELD_GAP).child(self::label(label)).child(el).when(!explains.is_empty(), |d| d.child(hint(explains)))
}
/// Two fields side by side (.ff-grid2).
pub(super) fn pair(a: impl IntoElement, b: impl IntoElement) -> Div { div().w_full().flex().items_start().gap(T::S_2).child(div().flex_1().min_w_0().child(a)).child(div().flex_1().min_w_0().child(b)) }
/// What is wrong with what the panel shows.
pub(super) fn alerts(l: Vec<Issue>) -> Option<Div> {
    (!l.is_empty()).then(|| div().w_full().flex().flex_col().gap(T::S_2).children(l.into_iter().enumerate().map(|(i, x)| {
        let t = if x.fix.is_empty() { x.message } else { format!("{} {}", x.message, x.fix) };
        w::notice(("ed-alert", i), if x.error { w::Tone::Bad } else { w::Tone::Warn }, t).icon(if x.error { Ico::AlertCircle } else { Ico::AlertTriangle })
    })))
}
pub(super) fn warn(key: &'static str, t: impl Into<SharedString>) -> w::Notice { w::notice(key, w::Tone::Warn, t) }

/// A tick that is the field `key` ("1" or "0").
pub(super) fn tick(key: impl Into<String>, label: impl Into<SharedString>, on: bool) -> w::Check {
    let key = key.into();
    let c = w::check(SharedString::from(format!("ed-{key}")), label, on, move |v, _, cx| set(&key, if *v { "1" } else { "0" }, cx));
    if held() { gpui_component::Disableable::disabled(c, true) } else { c }
}

/// A select over values: what is chosen is the value itself, so one this client does not know stays what it is.
pub(super) fn pick(key: &'static str, rows: Vec<(String, String)>, now: &str) -> impl IntoElement + use<> {
    let on = rows.iter().position(|r| r.0 == now).unwrap_or(usize::MAX);
    let vals: Vec<String> = rows.iter().map(|r| r.0.clone()).collect();
    w::dropdown_of(SharedString::from(format!("ed-{key}")), rows.into_iter().map(|r| r.1.into()).collect(), on, held(), true, move |i, _, cx| if let Some(v) = vals.get(i) { set(key, v, cx) })
}
pub(super) fn rows(l: &[(&str, &str)]) -> Vec<(String, String)> { l.iter().map(|(v, t)| (v.to_string(), t.to_string())).collect() }

/// A number's box: what was typed stands while it is typed in, its clean value after.
pub(super) fn num(p: &mut Fields, key: &'static str, x: i64, placeholder: &str, window: &mut Window, cx: &mut App) -> AnyElement {
    if let Some(f) = tidied(key) { tidy(p, key, f); }
    line(p, key, &number_text(key, x), placeholder, MONO, window, cx)
}
/// A list's box, its items between commas (or one a line, for the rules).
pub(super) fn list_box(p: &mut Fields, key: &'static str, l: &Value, rows: usize, placeholder: &str, look: Look, window: &mut Window, cx: &mut App) -> AnyElement {
    if let Some(f) = tidied(key) { tidy(p, key, f); }
    let l = str_list(l);
    if rows > 0 { fields::area(p, key, &l.join("\n"), placeholder, rows, look, window, cx) } else { line(p, key, &l.join(", "), placeholder, look, window, cx) }
}

/// A box where /skill-name can be written, and the skills it names under it.
pub(super) fn skill_text(d: &Side, p: &mut Fields, key: &'static str, value: &str, rows: usize, placeholder: &str, window: &mut Window, cx: &mut App) -> AnyElement {
    let named = find_mentions(value);
    let chips: Vec<AnyElement> = named.iter().enumerate().map(|(i, n)| {
        let has = d.known.iter().find(|k| k.0 == *n);
        let tip = match has { Some(k) => k.1.clone(), None => "Not installed for all projects. It will need to exist in the project you run this in.".into() };
        let c = if has.is_some() { T::t1() } else { T::warn() };
        w::tip(w::pill_box(SharedString::from(format!("ed-{key}-skill-{i}"))).gap(z::FIELD_GAP).border_1().border_color(T::line_2()).bg(T::bg2()).text_color(c)
            .child(w::ico(if has.is_some() { Ico::Check } else { Ico::AlertTriangle }, z::CHIP_ICON)).child(div().font_family(T::MONO_DS).child(format!("/{n}")))
            .when(has.is_none(), |d| d.child(div().text_color(T::t3()).child("not installed for all projects"))), tip).into_any_element()
    }).collect();
    div().w_full().flex().flex_col().child(fields::area(p, key, value, placeholder, rows, SKILLS, window, cx))
        .when(!chips.is_empty(), |d| d.child(div().flex().flex_wrap().gap(z::FIELD_GAP).mt(z::FIELD_GAP).children(chips))).into_any_element()
}

/// Where someone's chat runs: this server, or a PC by its name; the PCs known are offered (RunsOnField).
pub(super) fn runs_on(d: &Side, p: &mut Fields, key: &'static str, label: &'static str, value: &str, placeholder: &str, explains: &str, window: &mut Window, cx: &mut App) -> Div {
    let l: &[(String, String, bool)] = d.workers.as_ref().map_or(&[], |l| l);
    let known = l.iter().find(|x| !value.is_empty() && (x.0 == value || x.1.to_lowercase() == value.to_lowercase()));
    let note = match known { None if !value.is_empty() && d.workers.is_some() => " No PC of yours is called that; it runs on this server until one is".to_string(), Some(x) if !x.2 => format!(" {} is offline now; its steps wait for it", x.1), _ => String::new() };
    let menu = (!l.is_empty()).then(|| {
        let rows = std::iter::once(w::MenuRow::item("", "This server").on(value.is_empty())).chain(l.iter().map(|x| w::MenuRow::item(x.1.clone(), x.1.clone()).value(if x.2 { "online" } else { "offline" }).on(known.is_some_and(|k| k.0 == x.0)))).collect();
        let o = opener(format!("ed-{key}-pcs"), rows, true, move |v, _, cx| set(key, &v, cx), window, cx);
        let (at, go) = (o.at.clone(), o.go.clone());
        div().relative().flex_none().child(w::icon_button(SharedString::from(format!("ed-{key}-pcs")), IconName::ChevronDown, "Choose a PC").on_click(move |e, _, cx| go(e.is_keyboard(), cx))).child(at.measure())
    });
    field(label, div().w_full().flex().items_center().gap(T::S_1).child(div().flex_1().min_w_0().child(line(p, key, value, placeholder, PLAIN, window, cx))).children(menu), format!("{explains}{note}"))
}

/// What opens a menu under itself: where it is, whether its menu is open, and the opening (by a key, its ring shows).
pub(super) struct Opener { pub at: w::Anchor, pub open: bool, pub go: Rc<dyn Fn(bool, &mut App)> }
pub(super) fn opener(key: impl Into<SharedString>, rows: Vec<w::MenuRow>, end: bool, pick: impl Fn(String, &mut Window, &mut App) + 'static, window: &mut Window, cx: &mut App) -> Opener {
    let key: SharedString = key.into();
    let at = w::Anchor::of(ElementId::from((SharedString::from(format!("{key}:anchor")), 0usize)), window, cx);
    let open = w::menu_opener(cx).as_ref() == Some(&key);
    let (a, pick) = (at.clone(), Rc::new(pick));
    let go = Rc::new(move |keyboard: bool, cx: &mut App| {
        let (pick, b) = (pick.clone(), a.bounds());
        w::open_menu(cx, if end { w::Placement::BelowEnd(b) } else { w::Placement::Below(b) }, rows.clone(), w::MenuOpts { keyboard, opener: Some(key.clone()), ..Default::default() }, move |id, w, cx| pick(id, w, cx));
    });
    Opener { at, open, go }
}

/// A select field's face with any value in it (the web's MenuField).
fn face(id: &'static str, value: String, mono: bool, icon: Option<Ico>, open: bool, off: bool) -> Stateful<Div> {
    div().id(id).relative().w_full().flex().flex_none().items_center().gap(T::S_2).h(T::H_CTL).px(T::S_3).rounded(T::R_CTL)
        .bg(if open { T::bg3() } else { T::bg2() }).border_1().border_color(T::line_2()).text_size(T::TX).text_color(T::t1())
        .when(off, |d| d.opacity(T::O_OFF))
        .when_some(icon, |d, i| d.child(div().flex().flex_none().text_color(T::t3()).child(w::ico(i, T::IC))))
        .child(w::find::mark(value.clone()))
        .child(div().flex_1().min_w_0().truncate().when(mono, |d| d.font_family(T::MONO_DS)).child(value))
        .child(div().flex().flex_none().text_color(T::t3()).child(w::ico(Ico::ChevronDown, T::IC_CHEV)))
}
/// A field that opens a menu of any rows: Enter, Space, Down, Up or a press.
#[allow(clippy::too_many_arguments)]
pub(super) fn menu_field(id: &'static str, value: String, mono: bool, off: bool, rows: Vec<w::MenuRow>, pick: impl Fn(String, &mut Window, &mut App) + 'static, window: &mut Window, cx: &mut App) -> AnyElement {
    let o = opener(id, rows, false, pick, window, cx);
    let focus = keys(id, window, cx);
    let (g1, g2, at) = (o.go.clone(), o.go, o.at);
    face(id, value, mono, None, o.open, off)
        .when(!off, |d| d.cursor_pointer().track_focus(&focus).focus_visible(|s| s.border_color(T::accent())).on_click(move |e, _, cx| g1(e.is_keyboard(), cx))
            .on_key_down(move |e, _, cx| if matches!(e.keystroke.key.as_str(), "down" | "up") { cx.stop_propagation(); g2(true, cx); }))
        .child(at.measure()).into_any_element()
}
/// A field that only goes somewhere: Enter, Space or a press.
pub(super) fn jump_field(id: &'static str, value: String, icon: Option<Ico>, off: bool, focus: &FocusHandle, go: impl Fn(&mut App) + 'static) -> AnyElement {
    face(id, value, false, icon, false, off)
        .when(!off, |d| d.cursor_pointer().track_focus(focus).focus_visible(|s| s.border_color(T::accent())).on_click(move |_, _, cx| go(cx))).into_any_element()
}
/// The keys' place on a control drawn here (Tab reaches it).
pub(super) fn keys(id: impl Into<SharedString>, window: &mut Window, cx: &mut App) -> FocusHandle {
    let id: SharedString = id.into();
    window.use_keyed_state(ElementId::from((SharedString::from(format!("{id}:focus")), 0usize)), cx, |_, cx| cx.focus_handle().tab_index(0).tab_stop(true)).read(cx).clone()
}

/// A pill with an edge (`.ds-pill--edge`); `off`: dashed, no fill (`.ds-pill--off`).
pub(super) fn chip(id: impl Into<ElementId>, icon: Option<Ico>, label: impl Into<SharedString>, off: bool, tip: impl Into<SharedString>) -> Stateful<Div> {
    let d = w::pill_box(id).gap(z::FIELD_GAP).border_1().border_color(T::line_2());
    let d = if off { d.border_dashed().bg(transparent_black()).text_color(T::t3()) } else { d.bg(T::bg2()).text_color(T::t1()) };
    w::tip(d.when_some(icon, |d, i| d.child(div().flex().text_color(T::t3()).child(w::ico(i, z::CHIP_ICON)))).child(label.into()), tip)
}
/// What a press on a chip does, by the mouse or the keys.
pub(super) fn pressed(d: Stateful<Div>, f: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Stateful<Div> {
    d.cursor_pointer().tab_index(0).role(Role::Button).hover(|s| s.text_color(T::t1()).bg(T::bg3())).focus_visible(|s| s.border_color(T::accent())).on_click(f)
}
