//! Tool cards (2.14, specs/tool-cards.md): what a tool call's card shows,
//! as the web's toolSummary() and toolDetailHtml() (app/vendor/claude-chat.js):
//! the head's one-line summary, the body's arguments per tool, and the
//! result as shown. Pure.

use serde_json::Value;

/// The arguments' look in the body.
#[derive(Clone, Debug, PartialEq, Default)]
pub enum Body {
    /// Bash: the command, and its description (muted) when there is one.
    Bash { command: String, description: String },
    /// Edit, MultiEdit and Write: the file and each change's old and new
    /// text (a Write's old text is empty), whole: its line diff is worked
    /// out when it is drawn (`change_diff`, the web's toolDiff).
    Change { path: String, edits: Vec<(String, String)> },
    /// TodoWrite: (text, completed | in_progress | pending).
    Todos(Vec<(String, String)>),
    /// Anything else: the input as pretty JSON.
    #[default]
    Json,
}

/// The body's JSON and Write cut, and the result's.
pub const ARGS_MAX: usize = 4000;
pub const RESULT_MAX: usize = 6000;
/// A Bash command, and the key=value fallback, in the head.
pub const SUMMARY_MAX: usize = 140;

/// "…/" and the last two parts of a long path (more than three parts).
pub fn short_path(p: &str) -> String {
    let s = p.replace('\\', "/");
    let parts: Vec<&str> = s.split('/').collect();
    if parts.len() > 3 { format!("…/{}", parts[parts.len() - 2..].join("/")) } else { s }
}

/// The first n characters, and "…" when there was more.
pub fn truncate(s: &str, n: usize) -> String {
    if s.chars().count() > n { format!("{}…", s.chars().take(n).collect::<String>()) } else { s.to_string() }
}

/// A field as the web prints it into the summary: a string as is; nothing
/// for a missing one (the web would print "undefined"; it never happens).
fn field(input: &Value, k: &str) -> String {
    match input.get(k) {
        Some(Value::String(s)) => s.clone(),
        None | Some(Value::Null) => String::new(),
        Some(v) => v.to_string(),
    }
}

/// The head's summary of a call's arguments.
pub fn summary(name: &str, input: &Value) -> String {
    let f = |k: &str| field(input, k);
    match name {
        "Read" | "Write" | "Edit" => short_path(&f("file_path")),
        "NotebookEdit" => short_path(&f("notebook_path")),
        "Bash" => truncate(&f("command"), SUMMARY_MAX),
        "Glob" => { let p = f("path"); format!("{}{}", f("pattern"), if p.is_empty() { String::new() } else { format!(" in {}", short_path(&p)) }) }
        "Grep" => { let g = f("glob"); format!("{}{}", f("pattern"), if g.is_empty() { String::new() } else { format!(" ({g})") }) }
        "WebFetch" => f("url"),
        "WebSearch" => f("query"),
        "Task" | "Agent" => { let d = f("description"); if d.is_empty() { f("subagent_type") } else { d } }
        "TodoWrite" => format!("{} items", input.get("todos").and_then(|t| t.as_array()).map(|t| t.len()).unwrap_or(0)),
        "Skill" => f("skill"),
        "AskUserQuestion" => input.get("questions").and_then(|q| q.as_array()).map(|qs| qs.iter().filter_map(|q| q.get("question").and_then(|t| t.as_str())).filter(|t| !t.is_empty()).collect::<Vec<_>>().join(" \u{b7} ")).unwrap_or_default(),
        "ExitPlanMode" => { let p = f("planFilePath"); if p.is_empty() { "the plan".into() } else { short_path(&p) } }
        // A homepool request: why it is asked (its card says the rest).
        n if is_homepool(n) => { let r = [f("reason"), f("name"), f("kind")].into_iter().find(|x| !x.is_empty()).unwrap_or_default(); truncate(&r, SUMMARY_MAX) }
        _ => match input.as_object() {
            Some(o) if !o.is_empty() => truncate(&o.iter().map(|(k, v)| format!("{k}={v}")).collect::<Vec<_>>().join(" "), SUMMARY_MAX),
            _ => String::new(),
        },
    }
}

/// The body's arguments.
pub fn body(name: &str, input: &Value) -> Body {
    let f = |k: &str| field(input, k);
    match name {
        "Bash" => Body::Bash { command: f("command"), description: f("description") },
        "Write" => Body::Change { path: f("file_path"), edits: vec![(String::new(), f("content"))] },
        "Edit" => Body::Change { path: f("file_path"), edits: vec![(f("old_string"), f("new_string"))] },
        "MultiEdit" => Body::Change { path: f("file_path"), edits: input.get("edits").and_then(|e| e.as_array()).map(|es| es.iter().map(|e| (field(e, "old_string"), field(e, "new_string"))).collect()).unwrap_or_default() },
        "TodoWrite" => Body::Todos(input.get("todos").and_then(|t| t.as_array()).map(|ts| ts.iter().map(|t| {
            let status = field(t, "status");
            let active = field(t, "activeForm");
            let text = if status == "in_progress" && !active.is_empty() { active } else { field(t, "content") };
            let state = match status.as_str() { "completed" => "completed", "in_progress" => "in_progress", _ => "pending" };
            (text, state.to_string())
        }).collect()).unwrap_or_default()),
        _ => Body::Json,
    }
}

/// A homepool request's call (`…homepool_request`, `…homepool_browser`).
pub fn is_homepool(name: &str) -> bool {
    let n = name.rsplit("__").next().unwrap_or(name);
    n == "homepool_request" || n == "homepool_browser"
}

/// The row's icon, by the web's TOOL_ICONS (a name of the one icon set).
pub fn icon(name: &str) -> &'static str {
    if name.starts_with("mcp__") { return "server"; }
    match name {
        "Bash" | "BashOutput" | "KillShell" => "terminal",
        "Read" | "NotebookRead" => "file-text",
        "Edit" | "MultiEdit" | "Write" | "NotebookEdit" => "pencil",
        "Grep" | "Glob" => "search",
        "WebFetch" | "WebSearch" => "globe",
        "Task" | "Agent" => "network",
        "TodoWrite" | "ExitPlanMode" => "list",
        "AskUserQuestion" => "help-circle",
        _ => "zap",
    }
}

/// The row's verb (the web's toolVerb): an MCP tool's own name with its
/// server cut off and spaces for underscores; a few named as the person reads them.
pub fn verb(name: &str) -> String {
    let n = if name.is_empty() { "Tool" } else { name };
    if let Some(rest) = n.strip_prefix("mcp__") {
        // mcp__<server>__<tool>: the server's name may hold single underscores.
        let tool = rest.find("__").map(|i| &rest[i + 2..]).unwrap_or(rest);
        return tool.replace('_', " ");
    }
    match n {
        "AskUserQuestion" => "Question", "ExitPlanMode" => "Plan", "Grep" | "Glob" => "Search", "WebFetch" => "Fetch",
        "WebSearch" => "Web search", "MultiEdit" | "NotebookEdit" => "Edit", _ => n,
    }.to_string()
}

/// A change's line diff (the web's toolDiff): a Write against nothing, an
/// Edit's old text against its new, a MultiEdit's edits one after another
/// with their counts summed; the first `max` lines kept (None: 400).
pub fn change_diff(edits: &[(String, String)], max: Option<usize>) -> crate::diff::Diff {
    if let [(a, b)] = edits { return crate::diff::line_diff(a, b, max); }
    let max = max.unwrap_or(crate::diff::MAX_LINES);
    let mut d = crate::diff::Diff::default();
    for (a, b) in edits {
        let one = crate::diff::line_diff(a, b, Some(usize::MAX));
        d.add += one.add; d.del += one.del; d.total += one.total;
        d.lines.extend(one.lines);
    }
    if d.lines.len() > max { d.more = d.lines.len() - max; d.lines.truncate(max); }
    d
}

/// "1,204 lines": a count and its word, the count with its thousands apart.
pub fn plural(n: usize, one: &str, many: &str) -> String {
    let s = n.to_string();
    let mut t = String::new();
    for (i, c) in s.chars().enumerate() { if i > 0 && (s.len() - i) % 3 == 0 { t.push(','); } t.push(c); }
    format!("{t} {}", if n == 1 { one } else { many })
}

fn line_count(s: &str) -> usize {
    let s = s.replace("\r\n", "\n").replace('\r', "\n");
    let s = s.trim_end_matches('\n');
    if s.is_empty() { 0 } else { s.split('\n').count() }
}

/// What came of a finished call, for the right of its row (the web's
/// toolResult): ("exit 1", bad), ("failed", bad), "+18 −4" for a change,
/// "12 lines" for a Read, files or matches for a search; None for nothing.
/// A change's counts are its diff's (`Res::Counts`, drawn in `ok` and `bad`).
#[derive(Clone, Debug, PartialEq)]
pub enum Res { Words(String, bool), Counts { add: usize, del: Option<usize> } }

pub fn result_words(name: &str, input: &Value, result: Option<&Value>, is_error: bool, running: bool) -> Option<Res> {
    if running { return None; }
    let r = strip_ansi(&result_text(result));
    if name == "Bash" {
        let code = r.split('\n').find_map(|l| l.trim_start().strip_prefix("Exit code ").and_then(|c| c.split_whitespace().next()).filter(|c| c.chars().all(|x| x.is_ascii_digit()) && !c.is_empty()).map(str::to_string));
        if let Some(c) = code.filter(|c| c != "0") { return Some(Res::Words(format!("exit {c}"), true)); }
        return is_error.then(|| Res::Words("failed".into(), true));
    }
    if is_error { return Some(Res::Words("failed".into(), true)); }
    if let Body::Change { edits, .. } = body(name, input) {
        let d = change_diff(&edits, Some(0));
        return Some(Res::Counts { add: d.add, del: if name == "Write" || d.del == 0 { None } else { Some(d.del) } });
    }
    if result.is_none_or(|v| v.is_null()) { return None; }
    let f = |k: &str| field(input, k);
    match name {
        "Read" => { let n = line_count(&r); (n > 0).then(|| Res::Words(plural(n, "line", "lines"), false)) }
        "Glob" | "Grep" => {
            let content = name == "Grep" && f("output_mode") == "content";
            let t = r.trim_start();
            if t.to_lowercase().starts_with("no files found") || t.to_lowercase().starts_with("no matches found") {
                return Some(Res::Words(if content { "0 matches" } else { "0 files" }.into(), false));
            }
            let low = r.to_lowercase();
            if let Some(i) = low.find("found ") {
                let rest = &low[i + 6..];
                let num: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
                if !num.is_empty() && rest[num.len()..].trim_start().starts_with("file") {
                    return Some(Res::Words(plural(num.parse().unwrap_or(0), "file", "files"), false));
                }
            }
            let k = line_count(&r);
            Some(Res::Words(if content { plural(k, "match", "matches") } else { plural(k, "file", "files") }, false))
        }
        _ => None,
    }
}

/// A <pre>'s text drops one trailing newline.
pub fn drop_last_newline(s: &str) -> &str {
    s.strip_suffix('\n').unwrap_or(s)
}

/// The body's JSON: the input pretty-printed (2 spaces), cut.
pub fn json_args(input: &Value) -> String {
    let v = if input.is_null() { Value::Object(Default::default()) } else { input.clone() };
    truncate(&serde_json::to_string_pretty(&v).unwrap_or_default(), ARGS_MAX)
}

/// ANSI colour and cursor escapes out (ESC [ … letter).
pub fn strip_ansi(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut it = s.chars().peekable();
    while let Some(c) = it.next() {
        if c == '\x1b' && it.peek() == Some(&'[') {
            it.next();
            let mut ended = false;
            let mut held = String::from("\x1b[");
            while let Some(&n) = it.peek() {
                if n.is_ascii_digit() || n == ';' || n == '?' { held.push(n); it.next(); continue; }
                if n.is_ascii_alphabetic() { it.next(); ended = true; }
                break;
            }
            if !ended { out.push_str(&held); }
        } else {
            out.push(c);
        }
    }
    out
}

/// A tool result: text, or content blocks (text joined; others as [type]).
pub fn result_text(v: Option<&Value>) -> String {
    match v {
        Some(Value::String(t)) => t.clone(),
        Some(Value::Array(blocks)) => blocks.iter().map(|b| match b.get("text").and_then(|t| t.as_str()) {
            Some(t) => t.to_string(),
            None => format!("[{}]", b.get("type").and_then(|t| t.as_str()).unwrap_or("")),
        }).collect::<Vec<_>>().join("\n"),
        Some(Value::Null) | None => String::new(),
        Some(other) => other.to_string(),
    }
}

/// The result as the body shows it: escapes out, cut.
pub fn result_shown(v: Option<&Value>) -> String {
    truncate(drop_last_newline(&strip_ansi(&result_text(v))), RESULT_MAX)
}

/// Tabs to the next stop of 8 (Slint's text has no tab stops).
pub fn expand_tabs(s: &str) -> String {
    if !s.contains('\t') { return s.to_string(); }
    let mut out = String::with_capacity(s.len() + 16);
    let mut col = 0usize;
    for c in s.chars() {
        match c {
            '\t' => { let n = 8 - col % 8; out.extend(std::iter::repeat(' ').take(n)); col += n; }
            '\n' => { out.push(c); col = 0; }
            _ => { out.push(c); col += 1; }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn summaries_per_kind() {
        let p = "/tmp/crundi-devtest-4810/proj/app.js";
        assert_eq!(short_path(p), "…/proj/app.js");
        assert_eq!(short_path("a/b/c"), "a/b/c");
        assert_eq!(short_path("C:\\x\\y\\z\\w.txt"), "…/z/w.txt");
        assert_eq!(summary("Read", &json!({ "file_path": p })), "…/proj/app.js");
        assert_eq!(summary("Edit", &json!({ "file_path": p })), "…/proj/app.js");
        assert_eq!(summary("NotebookEdit", &json!({ "notebook_path": "/a/b/notebooks/analysis.ipynb" })), "…/notebooks/analysis.ipynb");
        assert_eq!(summary("Bash", &json!({ "command": "ls -la" })), "ls -la");
        let long = "x".repeat(150);
        assert_eq!(summary("Bash", &json!({ "command": long })), format!("{}…", "x".repeat(140)));
        assert_eq!(summary("Glob", &json!({ "pattern": "**/*.md", "path": "/tmp/x/proj/docs" })), "**/*.md in …/proj/docs");
        assert_eq!(summary("Glob", &json!({ "pattern": "*.rs" })), "*.rs");
        assert_eq!(summary("Grep", &json!({ "pattern": "port", "glob": "*.js" })), "port (*.js)");
        assert_eq!(summary("WebFetch", &json!({ "url": "https://example.com/docs" })), "https://example.com/docs");
        assert_eq!(summary("WebSearch", &json!({ "query": "slint" })), "slint");
        assert_eq!(summary("Task", &json!({ "description": "Count lines", "subagent_type": "x" })), "Count lines");
        assert_eq!(summary("Agent", &json!({ "subagent_type": "general-purpose" })), "general-purpose");
        assert_eq!(summary("TodoWrite", &json!({ "todos": [{}, {}, {}, {}] })), "4 items");
        assert_eq!(summary("Skill", &json!({ "skill": "crundi" })), "crundi");
        assert_eq!(summary("mcp__crundi__list_services", &json!({})), "");
        assert_eq!(summary("mcp__x__kanban_add_task", &json!({ "title": "Write tests", "column": "backlog" })), "title=\"Write tests\" column=\"backlog\"");
        assert_eq!(summary("AskUserQuestion", &json!({ "questions": [{ "header": "Database", "question": "Which?" }, { "question": "When?" }] })), "Which? \u{b7} When?");
        assert_eq!(summary("ExitPlanMode", &json!({})), "the plan");
        assert_eq!(summary("mcp__crundi__homepool_request", &json!({ "reason": "Fetch the tide table", "kind": "access" })), "Fetch the tide table");
    }

    #[test]
    fn bodies() {
        assert_eq!(body("Bash", &json!({ "command": "ls", "description": "List" })), Body::Bash { command: "ls".into(), description: "List".into() });
        assert_eq!(body("Write", &json!({ "file_path": "/a.md", "content": "y" })), Body::Change { path: "/a.md".into(), edits: vec![("".into(), "y".into())] });
        assert_eq!(body("Edit", &json!({ "file_path": "/a.md", "old_string": "a\nb", "new_string": "" })), Body::Change { path: "/a.md".into(), edits: vec![("a\nb".into(), "".into())] });
        assert_eq!(body("MultiEdit", &json!({ "file_path": "/a", "edits": [{ "old_string": "x", "new_string": "y" }] })), Body::Change { path: "/a".into(), edits: vec![("x".into(), "y".into())] });
        assert_eq!(body("TodoWrite", &json!({ "todos": [
            { "content": "Done one", "status": "completed" },
            { "content": "Doing", "activeForm": "Doing it now", "status": "in_progress" },
            { "content": "Later", "status": "pending" } ] })),
            Body::Todos(vec![("Done one".into(), "completed".into()), ("Doing it now".into(), "in_progress".into()), ("Later".into(), "pending".into())]));
        assert_eq!(body("Read", &json!({})), Body::Json);
        assert_eq!(json_args(&json!({})), "{}");
        assert_eq!(json_args(&Value::Null), "{}");
        assert_eq!(json_args(&json!({ "file_path": "/a", "limit": 5 })), "{\n  \"file_path\": \"/a\",\n  \"limit\": 5\n}");
        assert!(json_args(&json!({ "x": "z".repeat(5000) })).ends_with('…'));
    }

    /// The row's words as the web's toolIcon, toolVerb and toolResult (CC's).
    #[test]
    fn rows_words() {
        assert_eq!((icon("Bash"), icon("Read"), icon("MultiEdit"), icon("Glob"), icon("WebSearch"), icon("Agent"), icon("TodoWrite"), icon("AskUserQuestion"), icon("mcp__a__b"), icon("Other")),
            ("terminal", "file-text", "pencil", "search", "globe", "network", "list", "help-circle", "server", "zap"));
        assert_eq!(verb("mcp__crundi__list_services"), "list services");
        assert_eq!(verb("mcp__claude_ai_Gmail__search_threads"), "search threads");
        assert_eq!((verb("Grep"), verb("WebFetch"), verb("MultiEdit"), verb("ExitPlanMode"), verb("Bash"), verb("")), ("Search".into(), "Fetch".into(), "Edit".into(), "Plan".into(), "Bash".into(), "Tool".into()));
        let w = |s: &str, bad| Some(Res::Words(s.into(), bad));
        assert_eq!(result_words("Bash", &json!({}), Some(&json!("npm ERR!\nExit code 1")), true, false), w("exit 1", true));
        assert_eq!(result_words("Bash", &json!({}), Some(&json!("ok")), false, false), None);
        assert_eq!(result_words("Bash", &json!({}), Some(&json!("killed")), true, false), w("failed", true));
        assert_eq!(result_words("Bash", &json!({}), None, false, true), None);
        assert_eq!(result_words("Read", &json!({}), Some(&json!("a\nb\nc\n")), false, false), w("3 lines", false));
        let big = "x\n".repeat(1204);
        assert_eq!(result_words("Read", &json!({}), Some(&json!(big)), false, false), w("1,204 lines", false));
        assert_eq!(result_words("Glob", &json!({}), Some(&json!("No files found")), false, false), w("0 files", false));
        assert_eq!(result_words("Grep", &json!({ "output_mode": "content" }), Some(&json!("No matches found")), false, false), w("0 matches", false));
        assert_eq!(result_words("Grep", &json!({}), Some(&json!("Found 3 files\na\nb\nc")), false, false), w("3 files", false));
        assert_eq!(result_words("Grep", &json!({ "output_mode": "content" }), Some(&json!("a:1\nb:2")), false, false), w("2 matches", false));
        assert_eq!(result_words("Edit", &json!({ "old_string": "a\nb", "new_string": "a\nc\nd" }), Some(&json!("ok")), false, false), Some(Res::Counts { add: 2, del: Some(1) }));
        assert_eq!(result_words("Edit", &json!({ "old_string": "a", "new_string": "a\nb" }), None, false, false), Some(Res::Counts { add: 1, del: None }));
        assert_eq!(result_words("Write", &json!({ "content": "1\n2\n3\n" }), None, false, false), Some(Res::Counts { add: 3, del: None }));
        assert_eq!(result_words("Edit", &json!({}), Some(&json!("no")), true, false), w("failed", true));
        assert_eq!(result_words("WebFetch", &json!({}), Some(&json!("page")), false, false), None);
        let d = change_diff(&[("a".into(), "b".into()), ("".into(), "c\nd".into())], None);
        assert_eq!((d.add, d.del, d.lines.len()), (3, 1, 4));
        let long: Vec<(String, String)> = vec![("".into(), "l\n".repeat(1204))];
        let d = change_diff(&long, None);
        assert_eq!((d.add, d.lines.len(), d.more, d.total), (1204, 400, 804, 1204));
        assert_eq!(plural(1, "line", "lines"), "1 line");
    }

    #[test]
    fn results() {
        assert_eq!(strip_ansi("\x1b[31mred\x1b[0m and \x1b[?25lplain"), "red and plain");
        assert_eq!(result_text(Some(&json!([{ "type": "text", "text": "a" }, { "type": "image" }]))), "a\n[image]");
        let r = result_shown(Some(&json!("n".repeat(6001))));
        assert_eq!(r.chars().count(), 6001);
        assert!(r.ends_with('…'));
        assert_eq!(expand_tabs("1\tx\n12345678\ty"), "1       x\n12345678        y");
    }
}
