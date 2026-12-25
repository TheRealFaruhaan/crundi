//! The composer's mode and model menus as data (redesign-8-2.md 9.2; the web's
//! claude-chat.js `modeMenu`, `bypassWhy`, `useAsDefault`, `modelMenu`,
//! `effortMenu`, `compactMenu`, `prettyModel`, `currentModel`; the server's
//! `src/chat-models.js` for the list's own shape). Pure: the composer hands
//! in what it knows (`Facts`) and draws the rows it gets back, so every word,
//! tick and reason is tested here.
//!
//! A server capability is three-valued (`Option<bool>`): `None` while the
//! handshake has not answered, and only `Some(false)` greys a row with
//! "This server does not support it", so nothing flashes before it is known.

use crate::chat::{Bypass, Ctx};
use serde_json::Value;

/// The words of a row the server cannot do.
pub const NOT_SUPPORTED: &str = "This server does not support it";
const ENDED: &str = "This chat has ended";

// ─── Permission modes (R3 3.4) ───

/// A permission mode as the pill and the menu show it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Mode { pub id: &'static str, pub name: &'static str, pub short: &'static str, pub icon: &'static str, pub desc: &'static str }

/// All six, in the menu's order; Bypass checks last, after a line.
pub const MODES: [Mode; 6] = [
    Mode { id: "default", name: "Manual", short: "Ask", icon: "shield", desc: "Asks before edits and most commands" },
    Mode { id: "acceptEdits", name: "Accept edits", short: "Edits", icon: "pencil", desc: "Edits and deletes project files without asking" },
    Mode { id: "plan", name: "Plan", short: "Plan", icon: "list", desc: "Explores and presents a plan before editing" },
    Mode { id: "auto", name: "Auto", short: "Auto", icon: "zap", desc: "Runs what it judges lower-risk, blocks the rest, rarely asks" },
    Mode { id: "dontAsk", name: "Don't ask", short: "Don't ask", icon: "slash", desc: "Never asks. Anything not already allowed is refused." },
    Mode { id: "bypassPermissions", name: "Bypass checks", short: "Bypass", icon: "shield-alert", desc: "Claude never pauses, even for unsafe actions" },
];

/// A mode by id; anything unknown is Manual.
pub fn mode_of(id: &str) -> &'static Mode { MODES.iter().find(|m| m.id == id).unwrap_or(&MODES[0]) }

/// The server's word for a mode as the menu keys it (`manual` is `default`).
pub fn norm_mode(m: &str) -> &str { if m == "manual" || m.is_empty() { "default" } else { m } }

// ─── The model list ───

/// One model as `/api/chat-models` lists it.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct ModelInfo {
    /// The alias Claude Code takes ("opus").
    pub id: String,
    /// The full model id ("claude-opus-5-5"); empty in an older server's list.
    pub full: String,
    pub name: String,
    pub description: String,
    pub efforts: Vec<String>,
    /// Its context window, 0 when not known.
    pub window: u64,
}

/// Effort levels, lowest first, as Claude Code names them.
pub const EFFORTS: [&str; 5] = ["low", "medium", "high", "xhigh", "max"];
/// The Auto-compact sizes offered (capped by the model's window).
pub const COMPACT_SIZES: [u64; 6] = [200_000, 300_000, 400_000, 600_000, 800_000, 1_000_000];

fn s(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }

/// `/api/chat-models`' answer: its models, or none (then the old list stands).
pub fn parse_models(v: &Value) -> Vec<ModelInfo> {
    let Some(a) = v.get("models").and_then(|m| m.as_array()) else { return vec![] };
    a.iter().filter(|m| m.is_object()).filter_map(|m| {
        let id = s(m, "id");
        if id.is_empty() { return None; }
        Some(ModelInfo {
            id, full: s(m, "full"), name: s(m, "name"), description: s(m, "description"),
            efforts: m.get("efforts").and_then(|e| e.as_array()).map(|e| e.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default(),
            window: m.get("window").and_then(|w| w.as_u64()).unwrap_or(0),
        })
    }).collect()
}

/// The server's `modelsFromInit` (Claude Code's `initialize` models as the
/// menu lists them: no `default`, no overflow, Fable first), for the fixture.
pub fn from_init(models: &Value) -> Vec<ModelInfo> {
    let Some(a) = models.as_array() else { return vec![] };
    let mut out: Vec<ModelInfo> = vec![];
    for m in a.iter().filter(|m| m.is_object()) {
        let id = s(m, "value").trim().to_string();
        if id.is_empty() || id == "default" || m.get("overflow").and_then(|o| o.as_bool()) == Some(true) || out.iter().any(|x| x.id == id) { continue; }
        let efforts = m.get("supportedEffortLevels").and_then(|e| e.as_array()).map(|e| e.iter().filter_map(|x| x.as_str()).filter(|x| EFFORTS.contains(x)).map(String::from).collect()).unwrap_or_default();
        let full = [s(m, "resolvedModel"), s(m, "model")].into_iter().find(|x| !x.is_empty()).unwrap_or_else(|| id.clone());
        let name = Some(s(m, "displayName")).filter(|x| !x.is_empty()).unwrap_or_else(|| id.clone());
        out.push(ModelInfo { id, full, name, description: s(m, "description"), efforts, window: 0 });
    }
    fable_first(out)
}

fn is_fable(m: &ModelInfo) -> bool { format!("{} {}", m.id, m.full).to_lowercase().contains("fable") }

/// Fable heads the list, the rest keep their order (the owner's rule).
pub fn fable_first(l: Vec<ModelInfo>) -> Vec<ModelInfo> {
    let (mut a, b): (Vec<_>, Vec<_>) = l.into_iter().partition(is_fable);
    a.extend(b);
    a
}

fn bare(id: &str, name: &str) -> ModelInfo { ModelInfo { id: id.into(), name: name.into(), ..Default::default() } }

/// The menu's models: the server's (Fable first), else an older server's
/// three families, with Fable added when the chat is on it (so it is ticked).
pub fn model_list(models: &[ModelInfo], model_id: &str, model: &str) -> Vec<ModelInfo> {
    if !models.is_empty() { return fable_first(models.to_vec()); }
    let old = vec![bare("opus", "Opus"), bare("sonnet", "Sonnet"), bare("haiku", "Haiku")];
    if format!("{model_id} {model}").to_lowercase().contains("fable") {
        let mut l = vec![bare("fable", "Fable")];
        l.extend(old);
        l
    } else { old }
}

/// "claude-fable-5-2" → "fable", "opus[1m]" → "opus"; "" when it names none.
pub fn family_of(m: &str) -> &'static str {
    let l = m.to_lowercase();
    let t = l.strip_prefix("claude-").unwrap_or(&l);
    for f in ["opus", "sonnet", "haiku", "fable"] {
        if let Some(rest) = t.strip_prefix(f) {
            // A word boundary after the family (\b): not "opusx".
            if rest.chars().next().is_none_or(|c| !c.is_alphanumeric() && c != '_') { return f; }
        }
    }
    ""
}

/// The model in use, matched by its full id (or the alias it was chosen by),
/// never by a part of a name.
pub fn current_model<'a>(list: &'a [ModelInfo], model_id: &str, model: &str) -> Option<&'a ModelInfo> {
    if !model_id.is_empty() { if let Some(m) = list.iter().find(|m| !m.full.is_empty() && m.full == model_id) { return Some(m); } }
    if !model.is_empty() { if let Some(m) = list.iter().find(|m| m.id == model || (!m.full.is_empty() && m.full == model)) { return Some(m); } }
    if !model_id.is_empty() { if let Some(m) = list.iter().find(|m| m.id == model_id) { return Some(m); } }
    let fam = Some(family_of(model_id)).filter(|f| !f.is_empty()).unwrap_or_else(|| family_of(model));
    if fam.is_empty() { return None; }
    list.iter().find(|m| m.full.is_empty() && m.id == fam)
}

/// "claude-opus-5-5" → "Opus 5.5", "claude-haiku-4-5-20251001" → "Haiku 4.5", "sonnet" → "Sonnet".
pub fn pretty_model(id: &str) -> String {
    let t = id.trim();
    let t = if t.to_lowercase().ends_with("[1m]") { t[..t.len() - 4].trim() } else { t };
    if let Some(p) = pretty_parts(t) { return p; }
    let mut c = t.chars();
    match c.next() { Some(f) => f.to_uppercase().collect::<String>() + c.as_str(), None => String::new() }
}

// (?:^|claude-)([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{6,})?$, case-insensitive.
fn pretty_parts(t: &str) -> Option<String> {
    let parts: Vec<&str> = t.split('-').collect();
    let digits = |x: &str| !x.is_empty() && x.chars().all(|c| c.is_ascii_digit());
    // Try each start where the family may begin: the whole, or after "claude-" anywhere it ends.
    let starts: Vec<usize> = (0..parts.len()).filter(|&i| i == 0 || parts[i - 1].eq_ignore_ascii_case("claude")).collect();
    for i in starts {
        let fam = parts[i];
        if fam.is_empty() || !fam.chars().all(|c| c.is_ascii_alphabetic()) { continue; }
        let r = &parts[i + 1..];
        let ok = match r.len() {
            1 => digits(r[0]).then(|| (r[0], None)),
            2 if digits(r[0]) && digits(r[1]) && r[1].len() <= 2 => Some((r[0], Some(r[1]))),
            2 if digits(r[0]) && digits(r[1]) && r[1].len() >= 6 => Some((r[0], None)),
            3 if digits(r[0]) && digits(r[1]) && r[1].len() <= 2 && digits(r[2]) && r[2].len() >= 6 => Some((r[0], Some(r[1]))),
            _ => None,
        };
        if let Some((maj, min)) = ok {
            let mut c = fam.chars();
            let f = c.next().unwrap().to_uppercase().collect::<String>() + &c.as_str().to_lowercase();
            return Some(format!("{f} {maj}{}", min.map(|m| format!(".{m}")).unwrap_or_default()));
        }
    }
    None
}

/// The model's name for the pill: the list's, else from its id.
pub fn model_name(list: &[ModelInfo], model_id: &str, model: &str) -> String {
    match current_model(list, model_id, model) {
        Some(m) => m.name.clone(),
        None => pretty_model(if model_id.is_empty() { model } else { model_id }),
    }
}

/// "low" → "Low", "xhigh" → "Extra high"; "" for anything else.
pub fn effort_word(e: &str) -> &'static str {
    match e { "low" => "Low", "medium" => "Medium", "high" => "High", "xhigh" => "Extra high", "max" => "Max", _ => "" }
}

/// Tokens as the meter writes them: 842, 84.2k, 1.2M.
pub fn tok_text(n: u64) -> String {
    if n < 1000 { return n.to_string(); }
    let h = (n as f64 / 100.0).round();
    if h < 10000.0 { return format!("{:.1}k", h / 10.0); }
    format!("{:.1}M", (n as f64 / 100000.0).round() / 10.0)
}

/// A window size: 200k, 1M, 1.5M.
pub fn size_text(n: u64) -> String {
    if n >= 999_500 {
        let mm = (n as f64 / 100000.0).round() / 10.0;
        return if mm.fract() != 0.0 { format!("{mm:.1}M") } else { format!("{}M", mm as u64) };
    }
    format!("{}k", (n as f64 / 1000.0).round() as u64)
}

// ─── What the composer knows, handed in ───

/// Auto-compact's window: Claude Code's own, or a size.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Win { Auto, Size(u64) }

impl Win {
    pub fn words(self) -> String { match self { Win::Auto => "Auto".into(), Win::Size(n) => size_text(n) } }
    /// The body's `window` value.
    pub fn json(self) -> Value { match self { Win::Auto => Value::from("auto"), Win::Size(n) => Value::from(n) } }
}

/// The chat's defaults for new chats (`/api/chat-defaults`).
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Defaults { pub permission_mode: String, pub autocompact: String }

/// Everything the menus read.
pub struct Facts<'a> {
    pub mode: &'a str,
    pub skip: bool,
    pub bypass: Option<&'a Bypass>,
    /// The person is a collaborator (the defaults answered 403).
    pub confined: bool,
    /// Running and not ended.
    pub live: bool,
    /// Working or needing input.
    pub working: bool,
    pub caps: &'a dyn Fn(&str) -> Option<bool>,
    pub models: &'a [ModelInfo],
    pub model_id: &'a str,
    pub model: &'a str,
    pub effort: &'a str,
    pub per_turn_effort: Option<bool>,
    pub ultracode: bool,
    pub ultracode_available: Option<bool>,
    pub context: Option<&'a Ctx>,
    /// The stored size for the next start (an older server's Auto-compact).
    pub autocompact: &'a str,
    /// A size picked and held for the turn's end.
    pub ac_pending: Option<Win>,
    pub defaults: Option<&'a Defaults>,
}

impl Facts<'_> {
    fn missing(&self, cap: &str) -> bool { (self.caps)(cap) == Some(false) }
    fn has(&self, cap: &str) -> bool { (self.caps)(cap) == Some(true) }
    pub fn list(&self) -> Vec<ModelInfo> { model_list(self.models, self.model_id, self.model) }
    pub fn name(&self) -> String { model_name(&self.list(), self.model_id, self.model) }
}

// ─── The menus' rows ───

/// What a row does when chosen.
#[derive(Debug, Clone, PartialEq)]
pub enum Act {
    Mode(String),
    UseDefault,
    Model(String),
    Effort(String),
    Ultracode(bool),
    /// The stored size for the next start (no `chat-autocompact-live`).
    Compact(Win),
    /// Claude Code's setting, now or from the turn's end.
    CompactLive(Win),
    /// A submenu in place: "effort", "compact", or "" back to Model.
    Open(&'static str),
    /// Send later: schedule the field with this trigger (sched.rs).
    Later(Value),
    /// Send later's "Pick a date and time…".
    Pick,
    None,
}

/// One row of a menu.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Item {
    pub title: String,
    pub desc: String,
    /// The leading icon's name (the theme's IconName by its web name).
    pub lead: Option<&'static str>,
    /// The digit that picks it.
    pub key: Option<String>,
    pub checked: bool,
    /// Unavailable: `desc` says why.
    pub off: bool,
    /// A value on the right, with a chevron when `more`.
    pub value: Option<String>,
    pub more: bool,
    /// The menu stays open after it.
    pub keep: bool,
    /// Drawn as a switch.
    pub switch: bool,
    pub mono: bool,
    /// The value in mono (a time).
    pub value_mono: bool,
    pub act: Act,
}

impl Default for Act { fn default() -> Self { Act::None } }

#[derive(Debug, Clone, PartialEq)]
pub enum Row { Item(Item), Sep, Note(String) }

#[derive(Debug, Clone, PartialEq)]
pub struct Menu {
    pub title: String,
    pub desc: String,
    /// The tick on the trailing edge (the mode menu: its rows lead with icons).
    pub tick_end: bool,
    pub rows: Vec<Row>,
}

impl Menu {
    /// The rows that are items, in order (for keys and focus).
    pub fn items(&self) -> Vec<&Item> { self.rows.iter().filter_map(|r| if let Row::Item(i) = r { Some(i) } else { None }).collect() }
}

/// Why Bypass checks cannot be chosen here, or "" when it can.
pub fn bypass_why(f: &Facts) -> String {
    if f.mode == "bypassPermissions" || f.skip { return String::new(); }
    if f.confined { return "Only the owner can turn this on".into(); }
    if let Some(b) = f.bypass {
        if !b.ok { return if b.why.is_empty() { "This chat was started without the bypass option. Start a new chat to use it".into() } else { b.why.clone() }; }
        return String::new();
    }
    if f.missing("chat-launch-bypass") { return "This server cannot switch to it in a running chat".into(); }
    String::new()
}

/// The mode pill's menu: the six modes (digits 1-6), then "Use as default for new chats".
pub fn mode_menu(f: &Facts) -> Menu {
    let mut rows = vec![];
    for (i, m) in MODES.iter().enumerate() {
        let off = if m.id == "bypassPermissions" { bypass_why(f) } else { String::new() };
        if m.id == "bypassPermissions" { rows.push(Row::Sep); }
        rows.push(Row::Item(Item {
            title: m.name.into(), lead: Some(m.icon), desc: if off.is_empty() { m.desc.into() } else { off.clone() },
            key: Some((i + 1).to_string()), checked: f.mode == m.id, off: !off.is_empty(), act: Act::Mode(m.id.into()), ..Default::default()
        }));
    }
    let def = f.defaults.map(|d| d.permission_mode.as_str()).unwrap_or("");
    let def_off = if !f.live { ENDED } else if f.confined { "Only the owner can change this" } else if f.missing("chat-defaults") { NOT_SUPPORTED } else { "" };
    rows.push(Row::Sep);
    rows.push(Row::Item(Item {
        title: "Use as default for new chats".into(), lead: Some("star"), checked: !def.is_empty() && def == f.mode, off: !def_off.is_empty(),
        desc: if !def_off.is_empty() { def_off.into() } else if !def.is_empty() { format!("New chats start in {}", mode_of(def).name) } else { "New chats start as Claude Code's own setting".into() },
        keep: true, act: Act::UseDefault, ..Default::default()
    }));
    Menu { title: "Permission mode".into(), desc: "How Claude asks before it acts".into(), tick_end: true, rows }
}

/// What "Use as default" saves when chosen: "" (back to Claude Code's own) when ticked, else this chat's mode.
pub fn use_default_value(f: &Facts) -> String {
    let on = f.defaults.is_some_and(|d| !d.permission_mode.is_empty() && d.permission_mode == f.mode);
    if on { String::new() } else { f.mode.to_string() }
}

/// "Opus 5.5, high effort, Ultracode on" (or Claude Code's default model).
pub fn now_line(f: &Facts) -> String {
    let n = f.name();
    let mut parts = vec![if n.is_empty() { "Claude Code's default model".to_string() } else { n }];
    if !f.effort.is_empty() { parts.push(format!("{} effort", effort_word(f.effort).to_lowercase())); }
    if f.ultracode { parts.push("Ultracode on".into()); }
    parts.join(", ")
}

/// The model pill's words: the family, and the version apart ("Opus", " 5.5").
pub fn pill_words(f: &Facts) -> (String, String) {
    let n = f.name();
    match n.find(' ') {
        Some(i) if i > 0 => (n[..i].to_string(), n[i..].to_string()),
        _ => (if n.is_empty() { "Model".into() } else { n }, String::new()),
    }
}

/// The model menu, or one of its submenus in place ("effort", "compact").
pub fn model_menu(f: &Facts, sub: &str) -> Menu {
    match sub { "effort" => return effort_menu(f), "compact" => return compact_menu(f), _ => {} }
    let list = f.list();
    let cur = current_model(&list, f.model_id, f.model).map(|m| m.id.clone());
    let described = !f.models.is_empty();
    let mut rows = vec![];
    for m in &list {
        let mut desc = if described { m.description.clone() } else { String::new() };
        if f.working { desc = if desc.is_empty() { "From the next turn".into() } else { format!("{desc}. From the next turn") }; }
        rows.push(Row::Item(Item { title: m.name.clone(), desc, checked: cur.as_deref() == Some(m.id.as_str()), off: !f.live, act: Act::Model(m.id.clone()), ..Default::default() }));
    }
    rows.push(Row::Sep);
    let eff_off = if f.missing("chat-effort") { NOT_SUPPORTED } else if !f.live { ENDED } else { "" };
    rows.push(Row::Item(Item {
        title: "Effort".into(), desc: if !eff_off.is_empty() { eff_off.into() } else if f.working { "From the next turn".into() } else { String::new() },
        value: Some(Some(effort_word(f.effort)).filter(|w| !w.is_empty()).unwrap_or("Default").into()), more: true, off: !eff_off.is_empty(), keep: true, act: Act::Open("effort"), ..Default::default()
    }));
    let uc_off = if f.missing("chat-ultracode") { NOT_SUPPORTED } else if !f.live { ENDED } else if f.ultracode_available == Some(false) { "Not available on this model" } else { "" };
    rows.push(Row::Item(Item {
        title: "Ultracode".into(), switch: true, checked: f.ultracode, off: !uc_off.is_empty(), keep: true,
        desc: if !uc_off.is_empty() { uc_off.into() } else if f.working { "From the next turn".into() } else { "For big tasks. Not available on older models.".into() },
        act: Act::Ultracode(!f.ultracode), ..Default::default()
    }));
    let ac_off = ac_unavailable(f);
    rows.push(Row::Item(Item {
        title: "Auto-compact".into(), desc: if ac_off.is_empty() { ac_desc(f) } else { ac_off.clone() }, value: Some(ac_value(f)).filter(|v| !v.is_empty()),
        more: true, off: !ac_off.is_empty(), keep: true, act: Act::Open("compact"), ..Default::default()
    }));
    let t = f.context.map(|c| c.tokens).unwrap_or(0);
    if t > 0 {
        rows.push(Row::Sep);
        rows.push(Row::Note(format!("Changing the model re-reads the whole conversation once ({} tokens){}", tok_text(t),
            if f.per_turn_effort == Some(false) { ". Changing the effort re-reads it too" } else { "" })));
    }
    Menu { title: "Model".into(), desc: format!("Now: {}", now_line(f)), tick_end: false, rows }
}

fn back_to_model() -> Vec<Row> {
    vec![Row::Item(Item { title: "Model".into(), lead: Some("chevron-left"), keep: true, act: Act::Open(""), ..Default::default() }), Row::Sep]
}

/// Effort: the model's levels (or all five), a way back.
pub fn effort_menu(f: &Facts) -> Menu {
    let list = f.list();
    let cur = current_model(&list, f.model_id, f.model);
    let levels: Vec<String> = match cur { Some(m) if !m.efforts.is_empty() => m.efforts.clone(), _ => EFFORTS.iter().map(|e| e.to_string()).collect() };
    let mut rows = back_to_model();
    for e in levels {
        let w = effort_word(&e);
        rows.push(Row::Item(Item { title: if w.is_empty() { e.clone() } else { w.into() }, checked: f.effort == e, off: !f.live, act: Act::Effort(e), ..Default::default() }));
    }
    Menu { title: "Effort".into(), desc: format!("Now: {}{}", now_line(f), if f.working { ". From the next turn" } else { "" }), tick_end: false, rows }
}

fn ac_live(f: &Facts) -> bool { f.has("chat-autocompact-live") }
fn ac_model_words(f: &Facts) -> String { Some(f.name()).filter(|n| !n.is_empty()).unwrap_or_else(|| "this model".into()) }

/// What Claude Code uses: Auto (its own window), a size, or not known yet.
pub fn ac_current(f: &Facts) -> Option<Win> {
    let c = f.context?;
    if c.source.is_empty() { return None; }
    Some(if c.source == "model-default" || c.source == "experiment" || c.max == 0 { Win::Auto } else { Win::Size(c.max) })
}

/// The size shown ticked: one held for the turn's end, else what Claude Code uses.
pub fn ac_pick(f: &Facts) -> Option<Win> { f.ac_pending.or_else(|| ac_current(f)) }

fn stored(v: &str) -> Win { match v.parse::<u64>() { Ok(n) if n > 0 => Win::Size(n), _ => Win::Auto } }

/// The Auto-compact row's value.
pub fn ac_value(f: &Facts) -> String {
    if !ac_live(f) { return stored(f.autocompact).words(); }
    ac_pick(f).map(|w| w.words()).unwrap_or_default()
}

/// Why Auto-compact cannot be changed, or "".
pub fn ac_unavailable(f: &Facts) -> String {
    if f.missing("chat-autocompact") { return NOT_SUPPORTED.into(); }
    if !ac_live(f) { return String::new(); }
    if f.confined { return "Only the owner can change this".into(); }
    if f.context.is_some_and(|c| c.source == "env") { return "Set on the server by CLAUDE_CODE_AUTO_COMPACT_WINDOW".into(); }
    if !f.live { return ENDED.into(); }
    String::new()
}

/// The Auto-compact row's description.
pub fn ac_desc(f: &Facts) -> String {
    if !ac_live(f) { return "From the next start".into(); }
    if f.ac_pending.is_some() || f.working { return "From the end of this turn".into(); }
    format!("Claude Code's setting for every {} chat", ac_model_words(f))
}

/// Auto-compact: Auto and the sizes that fit the model's window.
pub fn compact_menu(f: &Facts) -> Menu {
    let list = f.list();
    let cur = current_model(&list, f.model_id, f.model);
    let win = cur.map(|m| m.window).filter(|w| *w > 0).or_else(|| f.context.map(|c| c.window)).unwrap_or(0);
    let mut rows = back_to_model();
    let fits = |n: &u64| win == 0 || *n <= win;
    if !ac_live(f) {
        let on = stored(f.autocompact);
        rows.push(Row::Item(Item { title: "Auto".into(), checked: on == Win::Auto, act: Act::Compact(Win::Auto), ..Default::default() }));
        for n in COMPACT_SIZES.iter().filter(|n| fits(n)) {
            rows.push(Row::Item(Item { title: size_text(*n), mono: true, checked: on == Win::Size(*n), act: Act::Compact(Win::Size(*n)), ..Default::default() }));
        }
        return Menu { title: "Auto-compact".into(), desc: "From the next start".into(), tick_end: false, rows };
    }
    let off = ac_unavailable(f);
    let pick = ac_pick(f);
    let mut sizes: Vec<u64> = COMPACT_SIZES.iter().copied().filter(|n| fits(n)).collect();
    // A size in use that the list lacks (set elsewhere: 250k) is shown in its place, ticked.
    if let Some(Win::Size(n)) = pick { if !sizes.contains(&n) { sizes.push(n); sizes.sort(); } }
    let c = f.context;
    let tokens = c.map(|c| c.tokens).unwrap_or(0);
    let buffer = c.filter(|c| c.max > 0 && c.compact_at > 0).map(|c| c.max.saturating_sub(c.compact_at)).unwrap_or(0);
    rows.push(Row::Item(Item { title: "Auto".into(), checked: pick == Some(Win::Auto), off: !off.is_empty(), act: Act::CompactLive(Win::Auto), ..Default::default() }));
    for n in sizes {
        // Its point is under what the conversation holds: the next message compacts it.
        let soon = pick != Some(Win::Size(n)) && tokens > 0 && n.saturating_sub(buffer) <= tokens;
        rows.push(Row::Item(Item { title: size_text(n), mono: true, checked: pick == Some(Win::Size(n)), off: !off.is_empty(),
            desc: if soon { "Compacts on the next message".into() } else { String::new() }, act: Act::CompactLive(Win::Size(n)), ..Default::default() }));
    }
    rows.push(Row::Sep);
    rows.push(Row::Note(if off.is_empty() { format!("Applies now, and becomes Claude Code's setting for every {} chat and terminal", ac_model_words(f)) } else { off }));
    Menu { title: "Auto-compact".into(), desc: ac_desc(f), tick_end: false, rows }
}

/// The context meter (DS › Context meter; CrundiDS.ctx): hidden while the
/// context is not known; the figure, its fill and auto-compact tick (shares
/// of the bar, the bar hidden with no window), warn past 100k, and the title
/// with CC's "raised by Claude Code from 200k".
#[derive(Debug, Clone, PartialEq)]
pub struct Meter { pub text: String, pub fill: Option<f32>, pub tick: Option<f32>, pub warn: bool, pub title: String }

pub const METER_WARN: u64 = 100_000;

/// The meter for a context, None while unknown.
pub fn meter(c: Option<&Ctx>) -> Option<Meter> {
    use crate::gauge::{tok_round, tok_text};
    let c = c?;
    let (t, win, at) = (c.tokens as f64, c.window as f64, c.compact_at as f64);
    let known = c.window > 0;
    let marked = known && c.compact_at > 0 && c.compact_at <= c.window;
    let mut title = format!("Context: {}{}{}", tok_text(t), if known { format!(" of {}", tok_round(win)) } else { String::new() },
        if marked { format!(", auto-compact at {}", tok_round(at)) } else { String::new() });
    if let Some(r) = c.raised_from.filter(|r| *r > 0) { title.push_str(&format!(", raised by Claude Code from {}", size_text(r))); }
    Some(Meter {
        text: tok_text(t), fill: known.then(|| (t / win).min(1.0) as f32), tick: marked.then(|| (at / win) as f32),
        warn: c.tokens > METER_WARN, title,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures;
    use serde_json::json;

    fn caps_all(_: &str) -> Option<bool> { Some(true) }
    fn caps_none(_: &str) -> Option<bool> { Some(false) }
    fn caps_unknown(_: &str) -> Option<bool> { None }

    fn list() -> Vec<ModelInfo> {
        let mut l = from_init(&fixtures::json("claude-init-models-2.1.347.json")["models"]);
        for m in &mut l { m.window = 1_000_000; }
        l
    }

    fn facts<'a>(l: &'a [ModelInfo], caps: &'a dyn Fn(&str) -> Option<bool>) -> Facts<'a> {
        Facts { mode: "acceptEdits", skip: false, bypass: None, confined: false, live: true, working: false, caps, models: l, model_id: "claude-opus-5-5", model: "opus",
            effort: "high", per_turn_effort: None, ultracode: false, ultracode_available: None, context: None, autocompact: "", ac_pending: None, defaults: None }
    }

    fn titles(m: &Menu) -> Vec<String> { m.items().iter().map(|i| i.title.clone()).collect() }

    #[test]
    fn the_fixture_lists_four_fable_first() {
        let l = list();
        assert_eq!(l.iter().map(|m| m.name.as_str()).collect::<Vec<_>>(), ["Fable 5.2", "Opus 5.5", "Sonnet 5.5", "Haiku 5.5"]);
        assert_eq!(l.iter().map(|m| m.full.as_str()).collect::<Vec<_>>(), ["claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]);
        assert!(l.iter().all(|m| m.efforts == EFFORTS));
        assert!(from_init(&json!(null)).is_empty() && from_init(&json!([{ "value": "" }, { "value": "default" }])).is_empty());
        let ids = |v: Vec<ModelInfo>| v.into_iter().map(|m| m.id).collect::<Vec<_>>().join(",");
        let m = |id: &str, full: &str| ModelInfo { id: id.into(), full: full.into(), ..Default::default() };
        assert_eq!(ids(fable_first(vec![m("opus", ""), m("sonnet", ""), m("x", "claude-fable-6"), m("haiku", "")])), "x,opus,sonnet,haiku");
    }

    #[test]
    fn parse_takes_the_servers_list() {
        let v = json!({ "ok": true, "models": [{ "id": "opus", "full": "claude-opus-5-5", "name": "Opus 5.5", "description": "d", "efforts": ["low", "high"], "window": 1000000 }, { "id": "" }, 3] });
        let l = parse_models(&v);
        assert_eq!(l.len(), 1);
        assert_eq!(l[0].efforts, ["low", "high"]);
        assert_eq!(l[0].window, 1_000_000);
        assert!(parse_models(&json!({})).is_empty());
    }

    #[test]
    fn the_model_in_use_by_full_id_never_by_part_of_a_name() {
        let l = list();
        assert_eq!(current_model(&l, "claude-sonnet-5-5", "").unwrap().id, "sonnet");
        assert_eq!(current_model(&l, "", "haiku").unwrap().id, "haiku");
        // A full id the list does not know is no match by a part of its name.
        assert!(current_model(&l, "claude-opus-4-1", "").is_none());
        // An older server's list (aliases only): the full id's family names it.
        let old = model_list(&[], "claude-fable-5-2", "");
        assert_eq!(old.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(), ["fable", "opus", "sonnet", "haiku"]);
        assert_eq!(current_model(&old, "claude-fable-5-2", "").unwrap().id, "fable");
        assert_eq!(model_list(&[], "claude-opus-5-5", "").len(), 3);
        assert_eq!(family_of("opus[1m]"), "opus");
        assert_eq!(family_of("opusx"), "");
    }

    #[test]
    fn pretty_names() {
        assert_eq!(pretty_model("claude-opus-5-5"), "Opus 5.5");
        assert_eq!(pretty_model("claude-haiku-4-5-20251001"), "Haiku 4.5");
        assert_eq!(pretty_model("sonnet"), "Sonnet");
        assert_eq!(pretty_model("claude-sonnet-4-20250514"), "Sonnet 4");
        assert_eq!(pretty_model("opus[1m]"), "Opus");
        assert_eq!(pretty_model("claude-fable-5-2[1m]"), "Fable 5.2");
        assert_eq!(pretty_model(""), "");
    }

    #[test]
    fn words_for_tokens_and_sizes() {
        assert_eq!(tok_text(842), "842");
        assert_eq!(tok_text(84_210), "84.2k");
        assert_eq!(tok_text(999_960), "1.0M");
        assert_eq!(tok_text(1_250_000), "1.3M");
        assert_eq!(size_text(200_000), "200k");
        assert_eq!(size_text(1_000_000), "1M");
        assert_eq!(size_text(1_500_000), "1.5M");
        assert_eq!(effort_word("xhigh"), "Extra high");
    }

    #[test]
    fn mode_menu_rows_and_bypass_why() {
        let l = list();
        let mut f = facts(&l, &caps_all);
        let m = mode_menu(&f);
        assert_eq!(titles(&m), ["Manual", "Accept edits", "Plan", "Auto", "Don't ask", "Bypass checks", "Use as default for new chats"]);
        assert!(m.tick_end);
        assert!(m.items()[1].checked && m.items()[1].key.as_deref() == Some("2"));
        assert!(!m.items()[5].off, "Bypass open while nothing says otherwise");
        let no = Bypass { ok: false, why: String::new() };
        f.bypass = Some(&no);
        assert_eq!(bypass_why(&f), "This chat was started without the bypass option. Start a new chat to use it");
        assert!(mode_menu(&f).items()[5].off);
        f.bypass = None;
        f.caps = &caps_none;
        assert_eq!(bypass_why(&f), "This server cannot switch to it in a running chat");
        f.caps = &caps_unknown;
        assert_eq!(bypass_why(&f), "", "nothing greyed before the handshake answers");
        f.confined = true;
        assert_eq!(bypass_why(&f), "Only the owner can turn this on");
        f.skip = true;
        assert_eq!(bypass_why(&f), "");
    }

    #[test]
    fn use_as_default() {
        let l = list();
        let mut f = facts(&l, &caps_all);
        let u = |m: &Menu| m.items().last().cloned().cloned().unwrap();
        assert_eq!(u(&mode_menu(&f)).desc, "New chats start as Claude Code's own setting");
        assert!(u(&mode_menu(&f)).keep);
        assert_eq!(use_default_value(&f), "acceptEdits");
        let d = Defaults { permission_mode: "acceptEdits".into(), autocompact: String::new() };
        f.defaults = Some(&d);
        assert!(u(&mode_menu(&f)).checked);
        assert_eq!(u(&mode_menu(&f)).desc, "New chats start in Accept edits");
        assert_eq!(use_default_value(&f), "");
        f.caps = &caps_none;
        assert_eq!(u(&mode_menu(&f)).desc, NOT_SUPPORTED);
        f.live = false;
        assert_eq!(u(&mode_menu(&f)).desc, "This chat has ended");
    }

    #[test]
    fn model_menu_rows() {
        let l = list();
        let mut f = facts(&l, &caps_all);
        let m = model_menu(&f, "");
        assert_eq!(m.desc, "Now: Opus 5.5, high effort");
        assert_eq!(titles(&m), ["Fable 5.2", "Opus 5.5", "Sonnet 5.5", "Haiku 5.5", "Effort", "Ultracode", "Auto-compact"]);
        assert!(m.items()[1].checked && m.items()[1].desc == "For complex work and everyday tasks");
        assert_eq!(m.items()[4].value.as_deref(), Some("High"));
        assert!(m.items()[4].more && m.items()[4].keep);
        assert!(m.items()[5].switch && m.items()[5].desc == "For big tasks. Not available on older models.");
        assert!(!m.rows.iter().any(|r| matches!(r, Row::Note(_))), "no closing line with nothing to re-read");
        f.working = true;
        let ctx = Ctx { tokens: 84_210, window: 1_000_000, compact_at: 380_000, max: 400_000, source: "settings".into(), raised_from: None };
        f.context = Some(&ctx);
        f.per_turn_effort = Some(false);
        let m = model_menu(&f, "");
        assert_eq!(m.items()[0].desc, "For your toughest challenges. From the next turn");
        assert_eq!(m.items()[4].desc, "From the next turn");
        assert_eq!(m.rows.last(), Some(&Row::Note("Changing the model re-reads the whole conversation once (84.2k tokens). Changing the effort re-reads it too".into())));
        f.ultracode_available = Some(false);
        assert_eq!(model_menu(&f, "").items()[5].desc, "Not available on this model");
        f.caps = &caps_none;
        assert_eq!(model_menu(&f, "").items()[4].desc, NOT_SUPPORTED);
    }

    #[test]
    fn effort_submenu_in_place_with_a_way_back() {
        let l = list();
        let f = facts(&l, &caps_all);
        let m = model_menu(&f, "effort");
        assert_eq!(titles(&m), ["Model", "Low", "Medium", "High", "Extra high", "Max"]);
        assert_eq!(m.items()[0].act, Act::Open(""));
        assert!(m.items()[3].checked);
        assert_eq!(m.items()[4].act, Act::Effort("xhigh".into()));
    }

    #[test]
    fn auto_compact_live_and_stored() {
        let l = list();
        let live = |c: &str| if c == "chat-autocompact-live" || c == "chat-autocompact" { Some(true) } else { None };
        let old = |c: &str| if c == "chat-autocompact-live" { Some(false) } else { None };
        let mut f = facts(&l, &live);
        // Not known yet: no value.
        assert_eq!(ac_value(&f), "");
        assert_eq!(ac_desc(&f), "Claude Code's setting for every Opus 5.5 chat");
        let ctx = Ctx { tokens: 250_000, window: 1_000_000, compact_at: 380_000, max: 400_000, source: "settings".into(), raised_from: None };
        f.context = Some(&ctx);
        assert_eq!(ac_value(&f), "400k");
        let m = compact_menu(&f);
        assert_eq!(titles(&m), ["Model", "Auto", "200k", "300k", "400k", "600k", "800k", "1M"]);
        // Buffer 20k: 200k-20k and 300k-20k sit under 250k held, so the next message compacts.
        assert_eq!(m.items()[2].desc, "Compacts on the next message");
        assert_eq!(m.items()[3].desc, "");
        assert!(m.items()[4].checked && m.items()[4].desc.is_empty());
        assert_eq!(m.rows.last(), Some(&Row::Note("Applies now, and becomes Claude Code's setting for every Opus 5.5 chat and terminal".into())));
        // A size set elsewhere is shown in its place.
        let c2 = Ctx { max: 250_000, ..ctx.clone() };
        f.context = Some(&c2);
        assert!(titles(&compact_menu(&f)).contains(&"250k".to_string()));
        // Held for the turn's end.
        f.ac_pending = Some(Win::Auto);
        assert_eq!(ac_value(&f), "Auto");
        assert_eq!(ac_desc(&f), "From the end of this turn");
        // Set by the server's environment.
        let c3 = Ctx { source: "env".into(), ..ctx.clone() };
        f.context = Some(&c3);
        assert_eq!(ac_unavailable(&f), "Set on the server by CLAUDE_CODE_AUTO_COMPACT_WINDOW");
        // An older server: the stored size, from the next start.
        let mut g = facts(&l, &old);
        g.autocompact = "300000";
        assert_eq!(ac_value(&g), "300k");
        assert_eq!(ac_desc(&g), "From the next start");
        let m = compact_menu(&g);
        assert!(m.items()[3].checked && m.items()[3].act == Act::Compact(Win::Size(300_000)));
        assert!(!m.rows.iter().any(|r| matches!(r, Row::Note(_))));
    }

    #[test]
    fn the_meter() {
        assert!(meter(None).is_none());
        let c = Ctx { tokens: 136_000, window: 1_000_000, compact_at: 400_000, max: 0, source: String::new(), raised_from: Some(200_000) };
        let m = meter(Some(&c)).unwrap();
        assert_eq!(m.text, "136.0k");
        assert!(m.warn);
        assert_eq!(m.title, "Context: 136.0k of 1M, auto-compact at 400k, raised by Claude Code from 200k");
        assert_eq!(m.tick, Some(0.4));
        let n = meter(Some(&Ctx { tokens: 850, window: 0, compact_at: 0, raised_from: None, ..c })).unwrap();
        assert_eq!((n.text.as_str(), n.fill, n.warn, n.title.as_str()), ("850", None, false, "Context: 850"));
    }

    #[test]
    fn manual_is_default() {
        assert_eq!(norm_mode("manual"), "default");
        assert_eq!(mode_of("nope").name, "Manual");
        assert_eq!(mode_of("bypassPermissions").short, "Bypass");
    }
}
