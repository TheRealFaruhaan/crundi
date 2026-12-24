//! One chat's conversation: the server's entries (ui-history, then ui-event
//! entry / patch / delta / state), kept in order, and turned into what the
//! chat view shows. The shapes are the server's (src/claude-ui.js).

use crate::tools;
use serde_json::Value;

#[derive(Default)]
pub struct Conversation {
    pub id: String,
    pub entries: Vec<Value>,
    /// idle | working | waiting | needs-input (the agent's state).
    pub state: String,
    pub title: String,
    pub model: String,
    /// For the composer's meta row: Claude's session id, the permission mode, the cost so far.
    pub session_id: String,
    pub mode: String,
    pub cost: f64,
    /// Launched with skip permissions: Bypass all is in its list of modes.
    pub skip: bool,
    /// Messages handed over while Claude works (2.9): the server keeps them
    /// until the CLI reads them (its pendingInjections), oldest first.
    pub slots: Vec<Slot>,
    /// The CLI's commands for the slash menu (2.11): names, or {name, description}.
    pub slash: Vec<Value>,
    /// The chat's agent records (2.14: a call that started a sub-agent is an
    /// agent row), by their toolUseId.
    pub agents: Vec<Value>,
    /// The suggestion Claude Code offers after a turn (2.17), shown while
    /// idle; and the recap (its text, why: idle | resumed).
    pub suggestion: String,
    pub recap: Option<(String, String)>,
    /// Each agent's own transcript (2.18), by its toolUseId.
    pub agent_msgs: std::collections::HashMap<String, Vec<Value>>,
    /// The goal (2.19) {condition, verdicts, looping}, and the plan {text, status}.
    pub goal: Option<Value>,
    pub plan: Option<Value>,
    /// What changed since the last [Conversation::take_changes] (v2: the
    /// store re-derives only these rows): entry ids, and whether the whole
    /// conversation was replaced (a history).
    pub changed: Vec<String>,
    pub reloaded: bool,
    /// What the server says of the chat besides its entries (3.1 of
    /// docs/build/redesign-8-2.md): None while it has not said (an older
    /// server, or not yet), never a guess.
    pub info: Info,
    /// Each entry's place in `entries`, by its id (finding one is O(1)).
    index: std::collections::HashMap<String, usize>,
}

/// The chat's fields of 3.1, as the snapshot, `init`, `meta`, `state` and
/// `exit` give them (src/claude-ui.js chatInfo; the web's composerSync and
/// transcriptSync). Each is None until the server has sent it.
#[derive(Default, Debug, Clone, PartialEq)]
pub struct Info {
    /// The resolved model (modelId), its effort, whether effort rides in the
    /// conversation, Ultracode and whether it is offered.
    pub model_id: Option<String>,
    pub effort: Option<String>,
    pub per_turn_effort: Option<bool>,
    pub ultracode: Option<bool>,
    pub ultracode_available: Option<bool>,
    /// How full the context is (Some(None): the server says it does not know).
    pub context: Option<Option<Ctx>>,
    /// The Auto-compact choice ("" the default).
    pub autocompact: Option<String>,
    pub bypass: Option<Bypass>,
    /// When the turn under way started (ms since the epoch); Some(0): not working.
    pub working_since: Option<u64>,
    /// What the chat waits for, first of all (Some(None): nothing). A
    /// snapshot without it clears it, as the web's transcriptSync.
    pub waiting_on: Option<Option<WaitingOn>>,
    /// The person's icon for the chat (Some(""): none), and who named it
    /// (person | auto).
    pub icon: Option<String>,
    pub title_by: Option<String>,
    /// How its Claude ended (an exit's code; a snapshot of an ended chat).
    /// Some(None): ended without a code (a signal).
    pub exit_code: Option<Option<i64>>,
    /// A factory chat's role (manager | employee).
    pub factory_role: Option<String>,
    /// running | exited (the snapshot's status).
    pub status: Option<String>,
}

/// The context meter's reading (the server's context object).
#[derive(Default, Debug, Clone, PartialEq)]
pub struct Ctx {
    pub tokens: u64,
    pub window: u64,
    pub compact_at: u64,
    pub max: u64,
    pub source: String,
    pub raised_from: Option<u64>,
}

/// Whether the chat can be switched into Bypass all, and if not, why.
#[derive(Default, Debug, Clone, PartialEq)]
pub struct Bypass { pub ok: bool, pub why: String }

/// The first thing the chat waits for (src/chat-waiting.js waitingOf), and
/// how many more there are.
#[derive(Default, Debug, Clone, PartialEq)]
pub struct WaitingOn {
    /// permission | question | factory | plan | homepool | secret | pc | task | limit
    pub kind: String,
    pub words: String,
    pub code: String,
    pub target: Value,
    pub more: u64,
}

impl Info {
    /// The fields a snapshot, an `init` or a `meta` carries (only those it
    /// carries: a meta is a patch). `snap`: a whole snapshot, where a
    /// missing waitingOn means nothing is waited for.
    fn read(&mut self, v: &Value, snap: bool) {
        let str_of = |k: &str| v.get(k).and_then(|x| x.as_str()).map(str::to_string);
        if let Some(m) = str_of("modelId") { if snap || !m.is_empty() { self.model_id = Some(m); } }
        if let Some(e) = str_of("effort") { self.effort = Some(e); }
        if let Some(p) = v.get("perTurnEffort") { self.per_turn_effort = p.as_bool(); }
        if let Some(u) = v.get("ultracode") { self.ultracode = Some(u.as_bool().unwrap_or(false)); }
        if let Some(u) = v.get("ultracodeAvailable") { self.ultracode_available = Some(u.as_bool().unwrap_or(false)); }
        if let Some(a) = v.get("autocompact") { self.autocompact = Some(match a { Value::Null => String::new(), Value::String(x) => x.clone(), x => x.to_string() }); }
        if let Some(c) = v.get("context") { self.context = Some(ctx_of(c)); }
        if let Some(b) = v.get("bypass") {
            self.bypass = b.as_object().map(|_| Bypass { ok: b.get("ok").and_then(|o| o.as_bool()).unwrap_or(false), why: s(b, "why") });
        }
        if let Some(w) = v.get("workingSince") { self.working_since = Some(w.as_f64().map(|x| x.max(0.0) as u64).unwrap_or(0)); }
        match v.get("waitingOn") {
            Some(w) => self.waiting_on = Some(waiting_of(w)),
            None if snap => self.waiting_on = Some(None),
            None => {}
        }
        // The server's icon is { name, color } (null: none); an older one, or a test, a bare name.
        match v.get("icon") {
            Some(Value::String(i)) => self.icon = Some(i.clone()),
            Some(Value::Object(o)) => self.icon = Some(o.get("name").and_then(|n| n.as_str()).unwrap_or("").to_string()),
            Some(_) => self.icon = Some(String::new()),
            None if snap => self.icon = Some(String::new()),
            None => {}
        }
        if let Some(b) = str_of("titleBy") { self.title_by = Some(b); }
        if snap {
            if let Some(st) = str_of("status") { self.status = Some(st); }
            if let Some(r) = v.pointer("/factory/role").and_then(|r| r.as_str()) { self.factory_role = Some(r.to_string()); }
            else if v.get("factory").is_some() { self.factory_role = Some(String::new()); }
            // Sent only for an ended chat: a number, or null (no code).
            if let Some(c) = v.get("exitCode") { self.exit_code = Some(c.as_i64()); }
            else if self.status.as_deref() == Some("running") { self.exit_code = None; }
        }
    }
}

fn ctx_of(c: &Value) -> Option<Ctx> {
    c.as_object()?;
    let n = |k: &str| c.get(k).and_then(|x| x.as_f64()).map(|x| x.max(0.0) as u64);
    Some(Ctx { tokens: n("tokens").unwrap_or(0), window: n("window").unwrap_or(0), compact_at: n("compactAt").unwrap_or(0), max: n("max").unwrap_or(0), source: s(c, "source"), raised_from: n("raisedFrom").filter(|&x| x > 0) })
}

fn waiting_of(w: &Value) -> Option<WaitingOn> {
    w.as_object()?;
    Some(WaitingOn { kind: s(w, "kind"), words: s(w, "words"), code: s(w, "code"), target: w.get("target").cloned().unwrap_or(Value::Null), more: w.get("more").and_then(|m| m.as_u64()).unwrap_or(0) })
}

/// A permission mode as the server or an older one says it: `manual` is
/// `default` (the web's composerSync).
pub fn mode_of(m: &str) -> &str { if m == "manual" { "default" } else { m } }

/// A message handed over to a busy chat (2.9, the web's handedOver).
#[derive(Default, Debug, Clone, PartialEq)]
pub struct Slot {
    pub text: String,
    /// The server's id for it, once known.
    pub uuid: String,
    /// sent (not yet confirmed) | queued (can still be taken back) | started (being read)
    pub state: String,
}

/// What the handed-over drawer says, from its slots (the first that applies).
#[derive(Debug, PartialEq)]
pub enum Handed { Recallable, Started, Waiting }

impl Conversation {
    /// The whole snapshot (ui-history, or a history event).
    pub fn load(&mut self, session: &Value) {
        self.id = s(session, "id");
        self.title = s(session, "title");
        self.model = s(session, "model");
        self.state = s(session, "state");
        self.session_id = s(session, "sessionId");
        self.mode = mode_of(&s(session, "permissionMode")).to_string();
        self.skip = session.get("skipPermissions").and_then(|v| v.as_bool()).unwrap_or(false);
        self.slash = session.get("slashCommands").and_then(|v| v.as_array()).cloned().unwrap_or_default();
        self.cost = session.get("totalCostUsd").and_then(|c| c.as_f64()).unwrap_or(0.0);
        self.entries = session.get("messages").and_then(|m| m.as_array()).cloned().unwrap_or_default();
        self.reindex();
        self.reloaded = true;
        self.changed.clear();
        self.agents = session.get("agents").and_then(|m| m.as_array()).cloned().unwrap_or_default();
        self.agent_msgs = self.agents.iter().map(|a| (s(a, "toolUseId"), a.get("messages").and_then(|m| m.as_array()).cloned().unwrap_or_default())).collect();
        self.goal = session.get("goal").filter(|g| !g.is_null()).cloned();
        self.plan = session.get("plan").filter(|g| !g.is_null()).cloned();
        self.suggestion = session.pointer("/suggestion/text").and_then(|t| t.as_str()).unwrap_or("").to_string();
        self.recap = session.get("recap").filter(|r| !r.is_null()).map(|r| (s(r, "text"), s(r, "why"))).filter(|r| !r.0.is_empty());
        self.slots = session.get("pendingInjections").and_then(|p| p.as_array()).map(|p| p.iter().map(|x| Slot {
            text: s(x, "text"), uuid: s(x, "uuid"), state: { let st = s(x, "state"); if st.is_empty() { "sent".into() } else { st } },
        }).collect()).unwrap_or_default();
        // A new snapshot says everything again: what it leaves out is not
        // known (an older server), except what 3.1 says it clears.
        let mut info = Info::default();
        info.read(session, true);
        self.info = info;
    }

    /// A message handed over from here: its slot, until the server says.
    pub fn add_slot(&mut self, text: &str) {
        self.slots.push(Slot { text: text.into(), uuid: String::new(), state: "sent".into() });
    }

    /// The send's answer for a slot, keyed by the server's id from here on
    /// (fd291355): not injected (the server was idle: it's in the log, no
    /// slot); injected and already held under that id (the CLI's queued-state
    /// or a history's pendingInjections came first, over the socket): that
    /// slot is the message, nothing is added; else the oldest slot with that
    /// text and no id takes the id; else (a plain send the server took as
    /// handed over) a slot of its own.
    pub fn sent(&mut self, text: &str, injected: bool, uuid: &str) {
        let i = self.slots.iter().position(|x| x.text == text && x.uuid.is_empty());
        if !injected {
            if let Some(i) = i { self.slots.remove(i); }
            return;
        }
        if !uuid.is_empty() && self.slots.iter().any(|x| x.uuid == uuid) { return; }
        match i {
            Some(i) => { if !uuid.is_empty() { self.slots[i].uuid = uuid.into(); } }
            None => self.slots.push(Slot { text: text.into(), uuid: uuid.into(), state: "sent".into() }),
        }
    }

    /// The send was refused: its slot goes (the text is given back).
    pub fn drop_slot(&mut self, text: &str) {
        if let Some(i) = self.slots.iter().position(|x| x.text == text) { self.slots.remove(i); }
    }

    /// The slots that can still be taken back: (uuid, text), oldest first.
    pub fn recallable(&self) -> Vec<(String, String)> {
        let mut out: Vec<(String, String)> = vec![];
        for x in self.slots.iter().filter(|x| !x.uuid.is_empty() && x.state == "queued") {
            if !out.iter().any(|(u, _)| *u == x.uuid) { out.push((x.uuid.clone(), x.text.clone())); }
        }
        out
    }

    /// The handed-over drawer: what it says, and its body (every slot's text,
    /// oldest first). None: no drawer.
    pub fn handed(&self) -> Option<(Handed, String)> {
        if self.slots.is_empty() { return None; }
        let body = self.slots.iter().map(|x| x.text.as_str()).collect::<Vec<_>>().join("\n");
        let kind = if !self.recallable().is_empty() { Handed::Recallable } else if self.slots.iter().any(|x| x.state == "started") { Handed::Started } else { Handed::Waiting };
        Some((kind, body))
    }

    fn reindex(&mut self) {
        self.index = self.entries.iter().enumerate().filter_map(|(i, e)| { let id = s(e, "id"); (!id.is_empty()).then_some((id, i)) }).collect();
    }

    fn find_mut(&mut self, id: &str) -> Option<&mut Value> {
        let i = *self.index.get(id)?;
        self.entries.get_mut(i)
    }

    fn touched(&mut self, id: &str) {
        if !self.reloaded && !self.changed.iter().any(|c| c == id) { self.changed.push(id.to_string()); }
    }

    /// What changed since the last call: (replaced whole, the entries changed).
    pub fn take_changes(&mut self) -> (bool, Vec<String>) {
        (std::mem::take(&mut self.reloaded), std::mem::take(&mut self.changed))
    }

    /// The place of an entry in `entries`.
    pub fn position(&self, id: &str) -> Option<usize> { self.index.get(id).copied() }

    /// One ui-event. Returns true when what is shown changed.
    pub fn apply(&mut self, event: &Value) -> bool {
        match event.get("type").and_then(|t| t.as_str()).unwrap_or("") {
            "entry" => {
                let Some(e) = event.get("entry") else { return false };
                let id = s(e, "id");
                match self.find_mut(&id) {
                    Some(old) => *old = e.clone(),
                    // (The cost is the snapshot's, as the web's: it refreshes
                    // with the next snapshot, not after each turn.)
                    None => {
                        if !id.is_empty() { self.index.insert(id.clone(), self.entries.len()); }
                        self.entries.push(e.clone());
                        // V6: a handed-over message now in the conversation as
                        // the user's (the server adds it the moment the CLI
                        // reads it, then says "injected"): its slot goes with
                        // it, even when that word is lost.
                        if s(e, "kind") == "user" {
                            let t = s(e, "text");
                            let t = t.trim_start_matches('\u{200b}');
                            if let Some(i) = self.slots.iter().position(|x| x.text.trim_start_matches('\u{200b}') == t) { self.slots.remove(i); }
                        }
                    }
                }
                self.touched(&id);
                true
            }
            // 2.19: the goal (null: it goes); a meta carrying a plan (null: it goes).
            "goal" => { self.goal = event.get("goal").filter(|g| !g.is_null()).cloned(); true }
            // 2.17: a suggestion (null: it goes), a recap (null: it goes).
            "suggestion" => {
                self.suggestion = event.pointer("/suggestion/text").and_then(|t| t.as_str()).unwrap_or("").to_string();
                true
            }
            "recap" => {
                self.recap = event.get("recap").filter(|r| !r.is_null()).map(|r| (s(r, "text"), s(r, "why"))).filter(|r| !r.0.is_empty());
                true
            }
            // An agent's own entry, or a patch to one (2.18).
            "agent-entry" => {
                let (Some(e), tid) = (event.get("entry"), s(event, "toolUseId")) else { return false };
                let list = self.agent_msgs.entry(tid).or_default();
                let id = s(e, "id");
                match list.iter_mut().find(|x| s(x, "id") == id && !id.is_empty()) { Some(old) => *old = e.clone(), None => list.push(e.clone()) }
                true
            }
            "agent-patch" => {
                let (tid, id) = (s(event, "toolUseId"), s(event, "id"));
                let Some(list) = self.agent_msgs.get_mut(&tid) else { return false };
                let (Some(entry), Some(patch)) = (list.iter_mut().find(|x| s(x, "id") == id), event.get("patch").and_then(|p| p.as_object())) else { return false };
                if let Some(o) = entry.as_object_mut() { for (k, v) in patch { o.insert(k.clone(), v.clone()); } }
                true
            }
            "agent" => {
                let Some(ag) = event.get("agent") else { return false };
                let tid = s(ag, "toolUseId");
                if tid.is_empty() { return false; }
                match self.agents.iter_mut().find(|x| s(x, "toolUseId") == tid) {
                    Some(old) => {
                        // A record may come as a partial update: merged.
                        if let (Some(o), Some(n)) = (old.as_object_mut(), ag.as_object()) { for (k, v) in n { o.insert(k.clone(), v.clone()); } }
                    }
                    None => self.agents.push(ag.clone()),
                }
                true
            }
            "patch" => {
                let id = s(event, "id");
                let Some(patch) = event.get("patch").and_then(|p| p.as_object()) else { return false };
                let Some(entry) = self.find_mut(&id) else { return false };
                if let Some(o) = entry.as_object_mut() {
                    for (k, v) in patch { o.insert(k.clone(), v.clone()); }
                }
                self.touched(&id);
                true
            }
            "delta" => {
                let id = s(event, "id");
                let text = s(event, "text");
                let Some(entry) = self.find_mut(&id) else { return false };
                // Appended in place (no copy of the whole text per delta).
                match entry.get_mut("text") {
                    Some(Value::String(t)) => t.push_str(&text),
                    _ => if let Some(o) = entry.as_object_mut() { o.insert("text".into(), Value::String(text)); },
                }
                self.touched(&id);
                true
            }
            "state" => {
                self.state = s(event, "state");
                // When the turn started (0: none); an older server sends no since.
                if let Some(w) = event.get("since") { self.info.working_since = Some(w.as_f64().map(|x| x.max(0.0) as u64).unwrap_or(0)); }
                else if self.state != "working" && self.info.working_since.is_some() { self.info.working_since = Some(0); }
                // V6: idle, the server has settled every handed-over message
                // (settleInjections): none is in flight any more.
                if self.state == "idle" { self.slots.retain(|x| x.state == "queued"); }
                // A suggestion is for an idle chat: it goes for good the
                // moment the chat is anything else (2.17).
                if self.state != "idle" { self.suggestion.clear(); }
                true
            }
            "history" => {
                if let Some(sess) = event.get("session") { self.load(sess); }
                true
            }
            // The handed-over messages' life (2.9): the CLI's word on one, by
            // its id or else the oldest with that text and no id.
            "queued-state" => {
                let (uuid, st, text) = (s(event, "uuid"), s(event, "state"), s(event, "text"));
                let i = self.slots.iter().position(|x| !uuid.is_empty() && x.uuid == uuid)
                    .or_else(|| self.slots.iter().position(|x| x.uuid.is_empty() && x.text == text));
                let Some(i) = i else { return false };
                if self.slots[i].uuid.is_empty() { self.slots[i].uuid = uuid; }
                match st.as_str() {
                    "queued" | "started" => self.slots[i].state = st,
                    "cancelled" | "discarded" | "refused" => { self.slots.remove(i); }
                    _ => return false,
                }
                true
            }
            // Read by the CLI: the slot with that text, else the oldest.
            "injected" => {
                if self.slots.is_empty() { return false; }
                let text = s(event, "text");
                let i = self.slots.iter().position(|x| x.text == text).unwrap_or(0);
                self.slots.remove(i);
                true
            }
            // Gone with the session: beyond recall.
            "exit" => {
                self.slots.clear(); self.suggestion.clear(); self.recap = None;
                self.info.exit_code = Some(event.get("code").and_then(|c| c.as_i64()));
                self.info.status = Some("exited".into());
                self.info.working_since = Some(0);
                true
            }
            "meta" | "init" => {
                // init replaces the slash commands (names only after a first turn).
                if let Some(c) = event.get("slashCommands").and_then(|v| v.as_array()) { self.slash = c.clone(); }
                if let Some(m) = event.get("model").and_then(|m| m.as_str()) { if !m.is_empty() { self.model = m.to_string(); } }
                // Every mode the server names (all six are always listed now;
                // `manual` is `default`).
                if let Some(m) = event.get("permissionMode").and_then(|m| m.as_str()) { if !m.is_empty() { self.mode = mode_of(m).to_string(); } }
                if let Some(k) = event.get("skipPermissions").and_then(|k| k.as_bool()) { self.skip = k; }
                if let Some(m) = event.get("sessionId").and_then(|m| m.as_str()) { if !m.is_empty() { self.session_id = m.to_string(); } }
                // The cost follows each turn (the server's meta after a result).
                if let Some(c) = event.get("totalCostUsd").and_then(|c| c.as_f64()) { self.cost = c; }
                if let Some(t) = event.get("title").and_then(|t| t.as_str()) { self.title = t.to_string(); }
                // 2.19: a meta carrying a plan (null: it goes), read with the rest.
                if let Some(p) = event.get("plan") { self.plan = Some(p).filter(|g| !g.is_null()).cloned(); }
                self.info.read(event, false);
                true
            }
            _ => false,
        }
    }

    /// The entries the view shows, in order.
    pub fn view(&self) -> Vec<Shown> {
        self.entries.iter().filter_map(shown).collect()
    }
}

/// The box after a take-back (2.9): the cancelled messages (oldest first),
/// then the held text, joined with newlines; then the box's own text, if
/// any (trimmed), after a newline.
pub fn taken_back(cancelled: &[String], held: &str, box_text: &str) -> String {
    let mut parts: Vec<&str> = cancelled.iter().map(String::as_str).collect();
    if !held.is_empty() { parts.push(held); }
    let mut out = parts.join("\n");
    let own = box_text.trim();
    if !own.is_empty() { if !out.is_empty() { out.push('\n'); } out.push_str(own); }
    out
}

/// A refused send's text, given back in front of what the box holds.
pub fn given_back(text: &str, box_text: &str) -> String {
    if box_text.is_empty() { text.to_string() } else { format!("{text}\n{box_text}") }
}

/// An entry as the chat view draws it (ui/chat.slint EntryView).
#[derive(Default, Debug, Clone, PartialEq)]
pub struct Shown {
    pub id: String,
    /// user | assistant | thinking | tool | permission | question | result | error | notice
    pub kind: &'static str,
    pub text: String,
    pub title: String,
    pub detail: String,
    /// tool: running | done; permission / question: pending | allowed | denied …
    pub status: String,
    pub error: bool,
    pub request_id: String,
    /// question: the first question's choices.
    pub options: Vec<String>,
    /// tool: Claude's own description of the call.
    pub note: String,
    /// tool: the batch Claude Code summed up in one line (its id, and the line).
    pub group: String,
    pub group_summary: String,
    /// A widget_render call (2.20): the widget's id (its screenshots row).
    pub widget: String,
    /// question: the whole entry (its questions, status, answers: 2.13).
    pub raw: Value,
    /// tool (2.14): the call's id (an agent record's key), its body's
    /// arguments (src/tools.rs), and the JSON of its input (the body of a
    /// tool with no look of its own).
    pub tool_use_id: String,
    pub body: tools::Body,
    pub args: String,
    /// When it happened (ms since the epoch; capability `chat-times`): the
    /// day labels, a running step's clock. None from an older server.
    pub at: Option<u64>,
    /// tool: what came of it, for the right of its row (tools::result_words;
    /// worked out here, from the whole result, once per change of the entry).
    pub res: Option<tools::Res>,
}

fn s(v: &Value, k: &str) -> String {
    match v.get(k) {
        Some(Value::String(x)) => x.clone(),
        Some(Value::Null) | None => String::new(),
        Some(other) => other.to_string(),
    }
}

impl Shown {
    /// One entry as the view draws it (None: not drawn).
    pub fn of(e: &Value) -> Option<Shown> { shown(e) }
}

fn shown(e: &Value) -> Option<Shown> {
    let id = s(e, "id");
    let at = e.get("at").and_then(|a| a.as_f64()).filter(|a| *a > 0.0).map(|a| a as u64);
    let base = Shown { id, at, ..Default::default() };
    Some(match s(e, "kind").as_str() {
        "user" => Shown { kind: "user", text: s(e, "text"), title: s(e, "by"), ..base },
        "assistant-text" => Shown { kind: "assistant", text: s(e, "text"), status: if e.get("streaming").and_then(|v| v.as_bool()).unwrap_or(false) { "streaming".into() } else { String::new() }, ..base },
        // 2.15: streaming while it streams; the "Thought" line's wording.
        "thinking" => Shown {
            kind: "thinking", text: s(e, "text"),
            status: if e.get("streaming").and_then(|v| v.as_bool()).unwrap_or(false) { "streaming".into() } else { String::new() },
            detail: crate::think::thought(e.get("tokens").and_then(|t| t.as_f64()).map(|t| t.max(0.0) as u64).unwrap_or(0)),
            ..base
        },
        "tool" => {
            let input = e.get("input").cloned().unwrap_or(Value::Null);
            let name = s(e, "name");
            let body = tools::body(&name, &input);
            Shown {
                kind: "tool",
                // The name as sent (an MCP tool's mcp__server__tool too).
                title: name.clone(),
                detail: tools::summary(&name, &input),
                text: tools::expand_tabs(&tools::result_shown(e.get("result"))),
                args: if body == tools::Body::Json { tools::expand_tabs(&tools::json_args(&input)) } else { String::new() },
                body,
                tool_use_id: s(e, "toolUseId"),
                // A show_* call's result (its media: 2.16m), whole.
                raw: if crate::media::is_show(&name) { json_result(e) } else { Value::Null },
                res: tools::result_words(&name, &input, e.get("result"), e.get("isError").and_then(|v| v.as_bool()).unwrap_or(false), s(e, "status") == "running"),
                status: s(e, "status"),
                error: e.get("isError").and_then(|v| v.as_bool()).unwrap_or(false),
                note: input.get("description").and_then(|d| d.as_str()).unwrap_or("").to_string(),
                group: s(e, "group"),
                group_summary: s(e, "groupSummary"),
                widget: if name.ends_with("widget_render") { input.get("id").and_then(|x| x.as_str()).unwrap_or("").to_string() } else { String::new() },
                ..base
            }
        }
        // The web's permissionNode: pending, its title (or "Claude wants to
        // use <name>"), description, reason and input; closed, the name and
        // a tag (never answered / denied / allowed / always allowed, by Cru),
        // and what it asked when nobody answered.
        "permission" => {
            let name = { let d = s(e, "displayName"); if d.is_empty() { s(e, "toolName") } else { d } };
            let st = s(e, "status");
            let closed = st == "unanswered" || st == "cancelled";
            let mut tag = if st == "denied" { "denied".to_string() } else if closed { "never answered".into() } else if e.get("always").and_then(|v| v.as_bool()).unwrap_or(false) { "always allowed".into() } else { "allowed".into() };
            if s(e, "answeredBy") == "cru" && !closed { tag.push_str(" by Cru"); }
            let raw_title = s(e, "title");
            // Pending: escalated to the project owner (or a factory's
            // Manager), its approval's id; "Allow always" only with the CLI's
            // suggestions and no suppressAlwaysAllow (F110).
            let escalated = e.get("escalated").and_then(|v| v.as_bool()).unwrap_or(false);
            let pending = st == "pending";
            let always_ok = !e.get("suppressAlwaysAllow").and_then(|v| v.as_bool()).unwrap_or(false) && e.get("suggestions").and_then(|v| v.as_array()).is_some_and(|a| !a.is_empty());
            Shown {
                options: if pending && always_ok { vec!["always".into()] } else { vec![] },
                kind: "permission",
                title: if raw_title.is_empty() { format!("Claude wants to use {name}") } else { raw_title.clone() },
                text: name,
                detail: s(e, "description"),
                note: tools::strip_ansi(&s(e, "decisionReason")),
                args: permission_input(e.get("input").unwrap_or(&Value::Null)),
                group_summary: if pending { if !escalated { String::new() } else if s(e, "routedTo") == "manager" { "manager".into() } else { "escalated".into() } } else { tag },
                group: if closed { raw_title } else if pending && escalated { s(e, "approvalId") } else { String::new() },
                error: st == "denied" || closed,
                status: st,
                request_id: s(e, "requestId"),
                raw: e.clone(),
                ..base
            }
        }
        // A factory's result card (2.20): drawn from the whole entry.
        "factory-result" => Shown { kind: "factory-result", status: s(e, "state"), raw: e.clone(), ..base },
        "question" => {
            let q = e.pointer("/input/questions/0").cloned().unwrap_or(Value::Null);
            Shown {
                kind: "question",
                title: s(&q, "header"),
                text: s(&q, "question"),
                options: q.get("options").and_then(|o| o.as_array()).map(|a| a.iter().map(|o| s(o, "label")).collect()).unwrap_or_default(),
                status: s(e, "status"),
                request_id: s(e, "requestId"),
                raw: e.clone(),
                ..base
            }
        }
        "result" => {
            let cost = e.get("costUsd").and_then(|v| v.as_f64());
            let secs = e.get("durationMs").and_then(|v| v.as_f64()).map(|ms| ms / 1000.0);
            let mut parts = Vec::new();
            if let Some(sec) = secs { parts.push(format!("{sec:.1}s")); }
            if let Some(c) = cost { if c > 0.0 { parts.push(format!("${c:.4}")); } }
            // A turn that did not succeed (its subtype, e.g. error_max_turns):
            // the error box, with its text or else the subtype.
            let sub = s(e, "subtype");
            let error = e.get("isError").and_then(|v| v.as_bool()).unwrap_or(false) || (!sub.is_empty() && sub != "success");
            let text = if error { let t = s(e, "text"); if t.is_empty() { sub } else { t } } else { String::new() };
            Shown { kind: "result", detail: parts.join(" · "), error, text, ..base }
        }
        "error" => Shown { kind: "error", text: s(e, "text"), error: true, ..base },
        "notice" => Shown { kind: "notice", text: s(e, "text"), ..base },
        // A goal check that said "not yet" (2.19).
        "goal-verdict" => Shown { kind: "goal-verdict", text: s(e, "text"), detail: format!("Goal not yet met · check {}", e.get("n").and_then(|n| n.as_u64()).unwrap_or(0)), ..base },
        // A homepool request of this chat (capability homepool-in-chat): its
        // card is drawn from the whole entry (chat/src/log/homepool.rs);
        // until then its line says what it is.
        "homepool" => {
            let st = { let x = s(e, "status"); if x.is_empty() { "pending".to_string() } else { x } };
            Shown { kind: "homepool", text: homepool_line(&st), status: st, request_id: s(e, "requestId"), raw: e.clone(), ..base }
        }
        // A job a chat started on a PC (worker_run): a live card from the
        // whole entry; its status the state (running while it runs).
        "worker-job" => {
            let running = e.get("running").and_then(|r| r.as_bool()).unwrap_or(false);
            let st = if running { "running".to_string() } else { s(e, "state") };
            let error = ["failed", "lost", "error", "refused"].contains(&st.as_str());
            Shown { kind: "worker-job", text: crate::pc_job::line(e), title: s(e, "command"), status: st, error, raw: e.clone(), ..base }
        }
        _ => return None,
    })
}

/// A chat's or terminal's own icon in a row of the server's list, or in a
/// conversation of the chooser (`icon`: { name, color }, or an older bare
/// name; None: none, and the kind's is drawn). The jump list, the chooser
/// and the parked and live heads read it, and draw it with
/// `crundi_widgets::chat_icon(name, color, size)` (13 in a list, 15 in a head).
pub fn listed_icon(row: &Value) -> Option<(String, String)> {
    match row.get("icon")? {
        Value::String(n) if !n.is_empty() => Some((n.clone(), String::new())),
        Value::Object(o) => o.get("name").and_then(|n| n.as_str()).filter(|n| !n.is_empty())
            .map(|n| (n.to_string(), o.get("color").and_then(|c| c.as_str()).unwrap_or("").to_string())),
        _ => None,
    }
}

/// What a permission allows, as plainly as it can be shown (the web's
/// permissionInput): the command, the file, else the whole input.
pub fn permission_input(i: &Value) -> String {
    if let Some(c) = i.get("command").and_then(|c| c.as_str()) { return c.to_string(); }
    let has = |k: &str| i.get(k).is_some_and(|v| v.is_string());
    if has("file_path") && !has("content") && !has("new_string") { return s(i, "file_path"); }
    tools::truncate(&serde_json::to_string_pretty(i).unwrap_or_default(), 2500)
}

/// A homepool card's line until its card is drawn: the web's own stand-in
/// (claude-chat.js homepoolNode).
fn homepool_line(status: &str) -> String {
    if status != "pending" { format!("A homepool request, {status}") } else { "A homepool request: answer it in Homepool".into() }
}

#[cfg(test)]
mod v2_tests {
    //! v2: what changed is reported, so the store re-derives only those rows.
    use super::*;
    use serde_json::json;

    #[test]
    fn changes_are_tracked_per_entry() {
        let mut c = Conversation::default();
        c.load(&json!({ "id": "c1", "messages": [ { "id": "u1", "kind": "user", "text": "hi" } ] }));
        assert_eq!(c.take_changes(), (true, vec![]));
        assert!(c.apply(&json!({ "type": "entry", "entry": { "id": "a1", "kind": "assistant-text", "text": "He", "streaming": true } })));
        assert!(c.apply(&json!({ "type": "delta", "id": "a1", "text": "llo" })));
        assert!(c.apply(&json!({ "type": "delta", "id": "a1", "text": "!" })));
        assert_eq!(c.take_changes(), (false, vec!["a1".to_string()]));
        assert_eq!(c.entries[1]["text"], "Hello!");
        assert_eq!(c.position("a1"), Some(1));
        assert!(c.apply(&json!({ "type": "patch", "id": "u1", "patch": { "text": "hey" } })));
        assert_eq!(c.take_changes(), (false, vec!["u1".to_string()]));
        // A delta for an entry nobody has: nothing changes.
        assert!(!c.apply(&json!({ "type": "delta", "id": "zz", "text": "x" })));
        assert_eq!(c.take_changes(), (false, vec![]));
    }
}

#[cfg(test)]
mod tests {
    /// V6: a handed-over message's slot goes when it shows up as the user's
    /// entry, and when the chat goes idle, even without the "injected" word.
    #[test]
    fn handed_over_slots_settle() {
        let mut c = Conversation::default();
        c.load(&json!({ "id": "c", "messages": [] }));
        c.add_slot("change the ticker");
        c.apply(&json!({ "type": "entry", "entry": { "id": "u1", "kind": "user", "text": "change the ticker" } }));
        assert!(c.slots.is_empty(), "the entry took the slot");
        c.add_slot("another");
        c.apply(&json!({ "type": "state", "state": "idle" }));
        assert!(c.slots.is_empty(), "idle settled it");
    }

    use super::*;
    use serde_json::json;

    #[test]
    fn history_then_events() {
        let mut c = Conversation::default();
        c.load(&json!({ "id": "c1", "title": "T", "state": "idle", "messages": [
            { "id": "1", "kind": "user", "text": "hi" },
            { "id": "2", "kind": "assistant-text", "text": "Hel", "streaming": true },
        ]}));
        assert!(c.apply(&json!({ "type": "delta", "id": "2", "text": "lo" })));
        assert!(c.apply(&json!({ "type": "patch", "id": "2", "patch": { "streaming": false } })));
        assert!(c.apply(&json!({ "type": "entry", "entry": { "id": "3", "kind": "tool", "name": "Bash", "input": { "command": "ls -la\nmore" }, "status": "running" } })));
        assert!(c.apply(&json!({ "type": "patch", "id": "3", "patch": { "status": "done", "result": [{ "type": "text", "text": "a b" }] } })));
        assert!(c.apply(&json!({ "type": "state", "state": "working" })));
        let v = c.view();
        assert_eq!(v.len(), 3);
        assert_eq!(v[1].text, "Hello");
        assert_eq!(v[1].status, "");
        assert_eq!((v[2].title.as_str(), v[2].detail.as_str(), v[2].text.as_str(), v[2].status.as_str()), ("Bash", "ls -la\nmore", "a b", "done"));
        assert_eq!(c.state, "working");
    }

    #[test]
    fn agents_and_tool_names() {
        let mut c = Conversation::default();
        c.load(&json!({ "messages": [
            { "id": "t", "kind": "tool", "name": "mcp__crundi__list_services", "toolUseId": "u1", "input": {}, "status": "done", "result": "ok" },
        ], "agents": [{ "toolUseId": "u1", "kind": "agent", "subagentType": "web-fetch", "status": "running" }] }));
        let v = c.view();
        assert_eq!((v[0].title.as_str(), v[0].detail.as_str(), v[0].args.as_str(), v[0].tool_use_id.as_str()), ("mcp__crundi__list_services", "", "{}", "u1"));
        assert!(c.apply(&json!({ "type": "agent", "agent": { "toolUseId": "u1", "status": "done" } })));
        assert_eq!(c.agents.len(), 1);
        assert_eq!(c.agents[0]["status"], "done");
        assert_eq!(c.agents[0]["subagentType"], "web-fetch");
        assert!(c.apply(&json!({ "type": "agent", "agent": { "toolUseId": "u2", "kind": "task" } })));
        assert_eq!(c.agents.len(), 2);
    }

    #[test]
    fn approvals_and_questions() {
        let mut c = Conversation::default();
        c.load(&json!({ "messages": [
            { "id": "p", "kind": "permission", "requestId": "r1", "toolName": "mcp__crundi__browser_open", "input": { "url": "https://x" }, "status": "pending" },
            { "id": "q", "kind": "question", "requestId": "r2", "status": "pending", "input": { "questions": [{ "header": "Pick", "question": "Which?", "options": [{ "label": "A" }, { "label": "B" }] }] } },
            { "id": "g", "kind": "gone" },
        ]}));
        let v = c.view();
        assert_eq!(v.len(), 2);
        assert_eq!(v[0].title, "Claude wants to use mcp__crundi__browser_open");
        assert!(v[0].args.contains("\"url\": \"https://x\""));
        assert_eq!(permission_input(&json!({ "command": "npm test", "description": "x" })), "npm test");
        assert_eq!(permission_input(&json!({ "file_path": "/a/b.rs" })), "/a/b.rs");
        assert_eq!(listed_icon(&json!({ "icon": { "name": "bug", "color": "ok" } })), Some(("bug".into(), "ok".into())));
        assert_eq!(listed_icon(&json!({ "icon": "rocket" })), Some(("rocket".into(), String::new())));
        assert_eq!((listed_icon(&json!({ "icon": null })), listed_icon(&json!({ "icon": { "name": "" } })), listed_icon(&json!({}))), (None, None, None));
        assert!(permission_input(&json!({ "file_path": "/a/b.rs", "content": "x" })).contains("\"content\""));
        assert_eq!(v[0].group_summary, "");
        assert!(v[0].options.is_empty());
        assert_eq!(v[1].options, vec!["A", "B"]);
        assert_eq!(v[1].request_id, "r2");
    }

    #[test]
    fn handed_over_messages() {
        let mut c = Conversation::default();
        c.load(&json!({ "id": "c", "messages": [], "pendingInjections": [{ "text": "from before", "uuid": "u0", "state": "queued" }] }));
        assert_eq!(c.handed(), Some((Handed::Recallable, "from before".into())));
        c.add_slot("one");
        c.sent("one", true, "u1");
        assert_eq!(c.slots[1].uuid, "u1");
        // Not injected: the server was idle, no slot.
        c.add_slot("two");
        c.sent("two", false, "u2");
        assert_eq!(c.slots.len(), 2);
        // queued-state: by id; started is too late; cancelled goes.
        assert!(c.apply(&json!({ "type": "queued-state", "uuid": "u1", "state": "queued", "text": "one" })));
        assert_eq!(c.recallable(), vec![("u0".into(), "from before".into()), ("u1".into(), "one".into())]);
        assert!(c.apply(&json!({ "type": "queued-state", "uuid": "u0", "state": "started", "text": "from before" })));
        assert!(c.apply(&json!({ "type": "queued-state", "uuid": "u1", "state": "cancelled", "text": "one" })));
        assert_eq!(c.handed(), Some((Handed::Started, "from before".into())));
        // A slot with no id adopts the id of the event with its text.
        c.add_slot("three");
        assert!(c.apply(&json!({ "type": "queued-state", "uuid": "u3", "state": "queued", "text": "three" })));
        assert_eq!(c.slots[1].uuid, "u3");
        // Read: by text, else the oldest.
        assert!(c.apply(&json!({ "type": "injected", "text": "three" })));
        assert_eq!(c.slots.len(), 1);
        assert!(c.apply(&json!({ "type": "injected", "text": "something else", "assumed": true })));
        assert_eq!(c.handed(), None);
        // Waiting: sent, not yet confirmed.
        c.add_slot("four");
        assert_eq!(c.handed(), Some((Handed::Waiting, "four".into())));
        assert!(c.apply(&json!({ "type": "exit", "code": 0 })));
        assert!(c.slots.is_empty());
    }

    /// fd291355: one queued send is held once, whichever comes first: the
    /// CLI's queued-state on the socket or the send's answer; a history
    /// replayed (a reconnect, a re-subscribe) before the answer too.
    #[test]
    fn a_queued_send_is_held_once() {
        let mut c = Conversation::default();
        c.load(&json!({ "id": "c", "state": "working", "messages": [] }));
        // The queued-state first, then the answer.
        c.add_slot("hello");
        assert!(c.apply(&json!({ "type": "queued-state", "uuid": "u1", "state": "queued", "text": "hello" })));
        c.sent("hello", true, "u1");
        assert_eq!(c.slots.len(), 1, "{:?}", c.slots);
        assert_eq!(c.handed(), Some((Handed::Recallable, "hello".into())));
        assert_eq!(c.recallable(), vec![("u1".into(), "hello".into())]);
        // The answer first, then the queued-state.
        c.add_slot("again");
        c.sent("again", true, "u2");
        assert!(c.apply(&json!({ "type": "queued-state", "uuid": "u2", "state": "queued", "text": "again" })));
        assert_eq!(c.slots.iter().map(|x| x.uuid.as_str()).collect::<Vec<_>>(), vec!["u1", "u2"]);
        // A history before the answer (a reconnect replays pendingInjections).
        c.add_slot("third");
        c.load(&json!({ "id": "c", "state": "working", "messages": [], "pendingInjections": [
            { "text": "hello", "uuid": "u1", "state": "queued" }, { "text": "again", "uuid": "u2", "state": "queued" }, { "text": "third", "uuid": "u3", "state": "queued" }] }));
        c.sent("third", true, "u3");
        assert_eq!(c.slots.len(), 3, "{:?}", c.slots);
        // …and the same history again (a second replay) changes nothing.
        let before = c.slots.clone();
        c.load(&json!({ "id": "c", "state": "working", "messages": [], "pendingInjections": [
            { "text": "hello", "uuid": "u1", "state": "queued" }, { "text": "again", "uuid": "u2", "state": "queued" }, { "text": "third", "uuid": "u3", "state": "queued" }] }));
        assert_eq!(c.slots, before);
        // A plain send the server took as handed over: one slot of its own.
        c.sent("plain", true, "u4");
        c.sent("plain", true, "u4");
        assert_eq!(c.slots.iter().filter(|x| x.uuid == "u4").count(), 1);
        // Two identical texts are two messages, each by its own id.
        c.add_slot("same");
        c.add_slot("same");
        c.sent("same", true, "u5");
        c.sent("same", true, "u6");
        assert_eq!(c.slots.iter().filter(|x| x.text == "same").map(|x| x.uuid.as_str()).collect::<Vec<_>>(), vec!["u5", "u6"]);
        // Even a slot held twice is taken back once.
        c.slots.push(Slot { text: "hello".into(), uuid: "u1".into(), state: "queued".into() });
        assert_eq!(c.recallable().iter().filter(|(u, _)| u == "u1").count(), 1);
    }

    #[test]
    fn take_back_and_give_back() {
        assert_eq!(taken_back(&["h".into()], "k", ""), "h\nk");
        assert_eq!(taken_back(&[], "x", "y "), "x\ny");
        assert_eq!(taken_back(&["a".into(), "b".into()], "", ""), "a\nb");
        assert_eq!(taken_back(&[], "", "own"), "own");
        assert_eq!(given_back("sent", "typed"), "sent\ntyped");
        assert_eq!(given_back("sent", ""), "sent");
    }
}

/// A show_* call's result as JSON text (a string, or text blocks joined).
fn json_result(e: &Value) -> Value {
    match e.get("result") {
        Some(Value::String(t)) => Value::String(t.clone()),
        Some(Value::Array(b)) => Value::String(b.iter().filter_map(|x| x.get("text").and_then(|t| t.as_str())).collect::<Vec<_>>().join("")),
        _ => Value::Null,
    }
}

#[cfg(test)]
mod info_tests {
    //! 3.1 of docs/build/redesign-8-2.md: every field from a snapshot and
    //! from each event, unknown while not sent; and the bugs of the meta arm.
    use super::{Bypass, Conversation, Ctx, Info, WaitingOn};
    use serde_json::json;

    fn snap() -> serde_json::Value {
        json!({ "id": "c1", "title": "T", "state": "working", "status": "running", "model": "opus", "permissionMode": "manual",
            "totalCostUsd": 0.5, "messages": [ { "id": "u1", "kind": "user", "text": "hi", "at": 1700000000000u64 } ],
            "factory": { "runId": "r1", "role": "manager", "employeeId": "e1" },
            "bypass": { "ok": false, "why": "Started without it" },
            "modelId": "claude-opus-4-5", "effort": "high", "perTurnEffort": true, "ultracode": false, "ultracodeAvailable": true,
            "autocompact": "", "context": { "tokens": 1200, "window": 200000, "compactAt": 180000, "max": 200000, "source": "model-default", "raisedFrom": 100000 },
            "workingSince": 1700000000500u64,
            "waitingOn": { "kind": "permission", "words": "Waiting for you: allow ls", "code": "ls", "target": { "entryId": "p1" }, "more": 2 },
            "icon": "rocket" })
    }

    #[test]
    fn every_field_from_a_snapshot() {
        let mut c = Conversation::default();
        c.load(&snap());
        let i = &c.info;
        assert_eq!(i.model_id.as_deref(), Some("claude-opus-4-5"));
        assert_eq!(i.effort.as_deref(), Some("high"));
        assert_eq!((i.per_turn_effort, i.ultracode, i.ultracode_available), (Some(true), Some(false), Some(true)));
        assert_eq!(i.context, Some(Some(Ctx { tokens: 1200, window: 200000, compact_at: 180000, max: 200000, source: "model-default".into(), raised_from: Some(100000) })));
        assert_eq!(i.autocompact.as_deref(), Some(""));
        assert_eq!(i.bypass, Some(Bypass { ok: false, why: "Started without it".into() }));
        assert_eq!(i.working_since, Some(1700000000500));
        assert_eq!(i.waiting_on, Some(Some(WaitingOn { kind: "permission".into(), words: "Waiting for you: allow ls".into(), code: "ls".into(), target: json!({ "entryId": "p1" }), more: 2 })));
        assert_eq!(i.icon.as_deref(), Some("rocket"));
        assert_eq!(i.factory_role.as_deref(), Some("manager"));
        assert_eq!(i.status.as_deref(), Some("running"));
        assert_eq!(i.exit_code, None, "a running chat has no code");
        // A mode `manual` is `default`; the entry's time is read.
        assert_eq!(c.mode, "default");
        assert_eq!(c.view()[0].at, Some(1700000000000));
    }

    #[test]
    fn an_older_servers_snapshot_leaves_them_unknown() {
        let mut c = Conversation::default();
        c.load(&json!({ "id": "c1", "title": "T", "state": "idle", "messages": [ { "id": "u1", "kind": "user", "text": "hi" } ] }));
        let i = &c.info;
        assert_eq!((i.model_id.clone(), i.effort.clone(), i.per_turn_effort, i.context.clone(), i.bypass.clone(), i.working_since, i.factory_role.clone(), i.exit_code), (None, None, None, None, None, None, None, None));
        // What a snapshot says by leaving out: nothing waited for, no icon.
        assert_eq!(i.waiting_on, Some(None));
        assert_eq!(i.icon.as_deref(), Some(""));
        assert_eq!(c.view()[0].at, None);
        // A snapshot without waitingOn clears one.
        let mut c = Conversation::default();
        c.load(&snap());
        assert!(matches!(c.info.waiting_on, Some(Some(_))));
        c.load(&json!({ "id": "c1", "messages": [] }));
        assert_eq!(c.info.waiting_on, Some(None));
    }

    #[test]
    fn every_field_from_its_events() {
        let mut c = Conversation::default();
        c.load(&json!({ "id": "c1", "state": "idle", "messages": [] }));
        let ev = |c: &mut Conversation, v: serde_json::Value| assert!(c.apply(&v), "{v}");
        ev(&mut c, json!({ "type": "meta", "modelId": "claude-fable-1", "perTurnEffort": true }));
        ev(&mut c, json!({ "type": "meta", "effort": "max", "ultracode": true, "ultracodeAvailable": true }));
        ev(&mut c, json!({ "type": "meta", "context": { "tokens": 5, "window": 10, "compactAt": 8, "max": 10, "source": "user" }, "autocompact": "150000" }));
        ev(&mut c, json!({ "type": "meta", "waitingOn": { "kind": "plan", "words": "Waiting for you to approve the plan", "code": "", "target": { "plan": true }, "more": 0 } }));
        ev(&mut c, json!({ "type": "meta", "icon": "bug" }));
        ev(&mut c, json!({ "type": "meta", "title": "Named", "titleBy": "person" }));
        ev(&mut c, json!({ "type": "state", "state": "working", "since": 42 }));
        let i = c.info.clone();
        assert_eq!(i.model_id.as_deref(), Some("claude-fable-1"));
        assert_eq!((i.effort.as_deref(), i.per_turn_effort, i.ultracode, i.ultracode_available), (Some("max"), Some(true), Some(true), Some(true)));
        assert_eq!(i.context, Some(Some(Ctx { tokens: 5, window: 10, compact_at: 8, max: 10, source: "user".into(), raised_from: None })));
        assert_eq!(i.autocompact.as_deref(), Some("150000"));
        assert_eq!(i.waiting_on.clone().flatten().map(|w| w.kind), Some("plan".into()));
        assert_eq!((i.icon.as_deref(), i.title_by.as_deref(), c.title.as_str()), (Some("bug"), Some("person"), "Named"));
        assert_eq!(i.working_since, Some(42));
        // An empty modelId in a meta is no model (the web's `snap || src.modelId`).
        ev(&mut c, json!({ "type": "meta", "modelId": "" }));
        assert_eq!(c.info.model_id.as_deref(), Some("claude-fable-1"));
        // Cleared: context unknown to the server, nothing waited for, no icon, perTurnEffort unknown.
        ev(&mut c, json!({ "type": "meta", "context": null, "waitingOn": null, "icon": "", "perTurnEffort": null }));
        assert_eq!((c.info.context.clone(), c.info.waiting_on.clone(), c.info.icon.as_deref(), c.info.per_turn_effort), (Some(None), Some(None), Some(""), None));
        // The server's own shape: { name, color }, and null for none.
        ev(&mut c, json!({ "type": "meta", "icon": { "name": "rocket", "color": "" } }));
        assert_eq!(c.info.icon.as_deref(), Some("rocket"));
        ev(&mut c, json!({ "type": "meta", "icon": null }));
        assert_eq!(c.info.icon.as_deref(), Some(""));
        // Idle: no clock; ended with a code, then without one.
        ev(&mut c, json!({ "type": "state", "state": "idle", "since": 0 }));
        assert_eq!(c.info.working_since, Some(0));
        ev(&mut c, json!({ "type": "exit", "code": 1 }));
        assert_eq!((c.info.exit_code, c.info.status.as_deref()), (Some(Some(1)), Some("exited")));
        ev(&mut c, json!({ "type": "exit", "code": null }));
        assert_eq!(c.info.exit_code, Some(None));
        // A snapshot of an ended chat says its code.
        c.load(&json!({ "id": "c1", "status": "exited", "exitCode": 137, "messages": [] }));
        assert_eq!(c.info.exit_code, Some(Some(137)));
        // An init carries the model id too (afterReady's meta, the init's own fields).
        let mut d = Conversation::default();
        d.apply(&json!({ "type": "init", "sessionId": "s1", "model": "opus", "slashCommands": ["compact"], "permissionMode": "plan" }));
        assert_eq!((d.session_id.as_str(), d.model.as_str(), d.mode.as_str(), d.slash.len()), ("s1", "opus", "plan", 1));
        let _ = Info::default();
    }

    /// A meta with a plan read its plan and returned: mode, model and title were lost.
    #[test]
    fn a_meta_with_a_plan_keeps_the_rest() {
        let mut c = Conversation::default();
        c.load(&json!({ "id": "c1", "title": "Old", "model": "sonnet", "permissionMode": "default", "messages": [] }));
        assert!(c.apply(&json!({ "type": "meta", "plan": { "text": "1. do it", "status": "proposed" }, "permissionMode": "plan", "model": "opus", "title": "New", "totalCostUsd": 0.25 })));
        assert_eq!(c.plan.as_ref().and_then(|p| p.get("status")).and_then(|s| s.as_str()), Some("proposed"));
        assert_eq!((c.mode.as_str(), c.model.as_str(), c.title.as_str(), c.cost), ("plan", "opus", "New", 0.25));
        // A null plan goes; the rest of that meta is read as well.
        assert!(c.apply(&json!({ "type": "meta", "plan": null, "permissionMode": "acceptEdits" })));
        assert!(c.plan.is_none());
        assert_eq!(c.mode, "acceptEdits");
        // A meta without a plan leaves it.
        c.apply(&json!({ "type": "meta", "plan": { "text": "x", "status": "approved" } }));
        c.apply(&json!({ "type": "meta", "title": "Again" }));
        assert!(c.plan.is_some());
    }

    /// The cost follows each turn: the server's meta { totalCostUsd } after a result.
    #[test]
    fn a_cost_in_meta_is_read() {
        let mut c = Conversation::default();
        c.load(&json!({ "id": "c1", "totalCostUsd": 0.1, "messages": [] }));
        assert_eq!(c.cost, 0.1);
        assert!(c.apply(&json!({ "type": "meta", "totalCostUsd": 0.35 })));
        assert_eq!(c.cost, 0.35);
        // A meta about something else leaves it.
        c.apply(&json!({ "type": "meta", "effort": "low" }));
        assert_eq!(c.cost, 0.35);
    }

    /// Every mode the server names is taken (all six are listed now), `manual` as `default`.
    #[test]
    fn modes_from_the_server() {
        let mut c = Conversation::default();
        c.load(&json!({ "id": "c1", "permissionMode": "default", "skipPermissions": false, "messages": [] }));
        assert!(c.apply(&json!({ "type": "meta", "permissionMode": "bypassPermissions" })));
        assert_eq!(c.mode, "bypassPermissions", "a mode outside the old list is no longer ignored");
        c.apply(&json!({ "type": "meta", "permissionMode": "manual" }));
        assert_eq!(c.mode, "default");
        c.apply(&json!({ "type": "meta", "permissionMode": "dontAsk" }));
        assert_eq!(c.mode, "dontAsk");
        c.apply(&json!({ "type": "meta", "permissionMode": "" }));
        assert_eq!(c.mode, "dontAsk", "an empty one changes nothing");
    }

    /// The entry kinds homepool and worker-job fell through shown() and were drawn as nothing.
    #[test]
    fn homepool_and_worker_job_entries_are_shown() {
        let mut c = Conversation::default();
        c.load(&json!({ "id": "c1", "messages": [
            { "id": "h1", "kind": "homepool", "requestId": "rq1", "req": { "kind": "fetch", "name": "github" }, "networks": [], "status": "pending" },
            { "id": "w1", "kind": "worker-job", "job": "j1", "worker": "farhan-RP-15", "command": "cargo test", "running": true, "state": "running", "phase": "copying" },
            { "id": "w2", "kind": "worker-job", "job": "j2", "worker": "pc", "command": "make", "running": false, "state": "failed", "exitCode": 2 },
        ] }));
        let v = c.view();
        assert_eq!(v.len(), 3);
        assert_eq!((v[0].kind, v[0].status.as_str(), v[0].request_id.as_str()), ("homepool", "pending", "rq1"));
        assert_eq!(v[0].text, "A homepool request: answer it in Homepool");
        assert_eq!(v[0].raw["req"]["name"], "github");
        assert_eq!((v[1].kind, v[1].status.as_str(), v[1].error), ("worker-job", "running", false));
        assert_eq!(v[1].text, "On farhan-RP-15: cargo test · copying");
        assert_eq!((v[2].status.as_str(), v[2].error), ("failed", true));
        assert_eq!(v[2].text, "On pc: make · failed (exit 2)");
        // A decision patches the homepool entry.
        assert!(c.apply(&json!({ "type": "patch", "id": "h1", "patch": { "status": "allowed" } })));
        assert_eq!(c.view()[0].text, "A homepool request, allowed");
    }
}
