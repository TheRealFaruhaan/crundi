//! What the Docker tab knows, and its loads.

use super::*;

#[derive(Clone, Default)]
pub(super) struct LogRec { pub(super) ts: String, pub(super) text: String, pub(super) err: bool, pub(super) sys: bool }

#[derive(Default)]
pub(super) struct Detail {
    pub(super) id: String,
    pub(super) tab: String,
    pub(super) loaded: bool,
    pub(super) error: String,
    /// The detail answer: container, overview, inspect.
    pub(super) data: Value,
    pub(super) lines: Vec<LogRec>,
    pub(super) partial: [String; 2],
    pub(super) log_ref: Option<String>,
    pub(super) shell_ref: Option<String>,
    pub(super) shell_msg: Option<String>,
    pub(super) samples: Vec<Value>,
    pub(super) stats_msg: Option<String>,
    pub(super) prompt: String,
}

/// What the virtual page lists.
pub(super) enum PageRows { Ctr(Vec<Ctr>), Things(String, Vec<Row>) }

impl PageRows { pub(super) fn len(&self) -> usize { match self { PageRows::Ctr(r) => r.len(), PageRows::Things(_, r) => r.len() } } }
#[derive(Default)]
pub(super) struct Job { pub(super) id: String, pub(super) title: String, pub(super) text: String, pub(super) next: i64, pub(super) done: bool, pub(super) code: i64 }

/// The inputs (made once, with the window).
pub(super) struct Inputs {
    pub(super) filter: Entity<w::InputState>,
    pub(super) pull: Entity<w::InputState>,
    pub(super) form_name: Entity<w::InputState>,
    pub(super) form_target: Entity<w::InputState>,
    pub(super) newname: Entity<w::InputState>,
    pub(super) log_filter: Entity<w::InputState>,
}

pub struct Docker {
    pub(super) shown: bool,
    pub(super) connected: bool,
    pub(super) status: Option<Value>,
    pub(super) view: String,
    pub(super) filter: HashMap<String, String>,
    pub(super) data: HashMap<String, Value>,
    /// The last load's error for the view (title, words).
    pub(super) error: Option<(String, String)>,
    pub(super) disk: Option<Value>,
    pub(super) disk_loading: bool,
    pub(super) fwd_list: Option<Vec<Value>>,
    pub(super) fwd_at: f64,
    pub(super) fwd_opts: Option<Value>,
    /// The forward form: under which port ("any": the Forwards view's), its modes.
    pub(super) form: Option<String>,
    pub(super) form_values: Vec<String>,
    pub(super) form_labels: Vec<String>,
    pub(super) form_mode: usize,
    pub(super) form_public: bool,
    pub(super) form_watch: bool,
    pub(super) form_help: String,
    pub(super) detail: Option<Detail>,
    pub(super) job: Option<Job>,
    pub(super) loading: bool,
    pub(super) refs: u64,
    pub(super) last_url: String,
    pub(super) copied: String,
    pub(super) labels_open: bool,
    pub(super) rmvol: bool,
    pub(super) rmforce: bool,
    pub(super) log_follow: bool,
    pub(super) log_ts: bool,
    pub(super) log_wrap: bool,
    pub(super) timer: Option<Task<()>>,
    pub(super) stats_timer: Option<Task<()>>,
    pub(super) inputs: Option<Inputs>,
    pub(super) log_list: ListState,
    /// What the log list shows: its rows, for the filter and Times it was made with.
    pub(super) log_rows: Rc<Vec<usize>>,
    pub(super) log_key: (String, usize),
    /// The shell's emulator and its two cached leaves (made with the window).
    pub(super) shell: Option<Entity<shell::ShellTerm>>,
    pub(super) shell_views: Option<shell::ShellViews>,
    /// The page's virtual list (containers, images, volumes, networks), its
    /// rows as last made and what they were made for (view, data version).
    pub(super) page_list: ListState,
    pub(super) page_rows: Rc<Option<PageRows>>,
    pub(super) page_key: (String, usize),
    pub(super) job_scroll: ScrollHandle,
    pub(super) subs: Vec<Subscription>,
}

impl Default for Docker {
    fn default() -> Self {
        Docker {
            shown: false, connected: true, status: None, view: "containers".into(), filter: HashMap::new(), data: HashMap::new(), error: None,
            disk: None, disk_loading: false, fwd_list: None, fwd_at: 0.0, fwd_opts: None, form: None, form_values: vec![], form_labels: vec![],
            form_mode: 0, form_public: false, form_watch: false, form_help: String::new(), detail: None, job: None, loading: false, refs: 0,
            last_url: String::new(), copied: String::new(), labels_open: false, rmvol: false, rmforce: true, log_follow: true, log_ts: false, log_wrap: true,
            timer: None, stats_timer: None, inputs: None, log_list: ListState::new(0, ListAlignment::Top, T::SP_48 * 4.),
            log_rows: Rc::new(vec![]), log_key: (String::new(), usize::MAX), shell: None, shell_views: None, page_list: ListState::new(0, ListAlignment::Top, T::SP_48 * 4.), page_rows: Rc::new(None), page_key: (String::new(), usize::MAX), job_scroll: ScrollHandle::new(), subs: vec![],
        }
    }
}

pub(super) struct Handle(pub(super) Entity<Docker>);
impl Global for Handle {}
pub(super) fn ent(cx: &mut App) -> Entity<Docker> {
    if let Some(h) = cx.try_global::<Handle>() { return h.0.clone(); }
    let e = cx.new(|_| Docker::default());
    cx.set_global(Handle(e.clone()));
    e
}

pub(super) fn upd<R>(cx: &mut App, f: impl FnOnce(&mut Docker) -> R) -> R {
    let e = ent(cx);
    e.update(cx, |s, cx| { let r = f(s); cx.notify(); r })
}

/// Change what the screen does not draw (bookkeeping: no redraw).
pub(super) fn hush<R>(cx: &mut App, f: impl FnOnce(&mut Docker) -> R) -> R {
    let e = ent(cx);
    e.update(cx, |s, _| f(s))
}

pub(super) fn rd<R>(cx: &mut App, f: impl FnOnce(&Docker) -> R) -> R {
    let e = ent(cx);
    f(e.read(cx))
}

pub(super) fn running(c: &Value) -> bool { t(c, "running") }
/// A server answer: `{ok:false, error}` as the server's words.
pub(super) fn answer(r: Result<Value, String>) -> Result<Value, String> {
    match r {
        Ok(v) if v.get("ok") == Some(&Value::Bool(false)) => Err(ss(&v, "error")),
        other => other,
    }
}

pub(super) fn get(cx: &mut App, path: String, done: impl FnOnce(Result<Value, String>, &mut App) + 'static) {
    crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| done(answer(r), cx));
}

pub(super) fn post(cx: &mut App, path: &'static str, body: Value, done: impl FnOnce(Result<Value, String>, &mut App) + 'static) {
    crundi_shell::call(cx, move |api| api.post(path, &body), move |r, cx| done(answer(r), cx));
}

/// The server's words, or `d` when it gave none.
pub(super) fn eo(e: &str, d: &str) -> String { if e.is_empty() { d.to_string() } else { e.to_string() } }

pub(super) fn after(cx: &mut App, ms: u64, f: impl FnOnce(&mut App) + 'static) -> Task<()> {
    cx.spawn(async move |cx: &mut AsyncApp| {
        cx.background_executor().timer(Duration::from_millis(ms)).await;
        let _ = cx.update(f);
    })
}

pub(super) fn copy(cx: &mut App, text: &str) {
    if text.is_empty() { return; }
    upd(cx, |s| s.copied = text.to_string());
    cx.write_to_clipboard(ClipboardItem::new_string(text.to_string()));
    kit::info(cx, "Copied");
}

pub(super) fn open_url(cx: &mut App, url: &str) {
    let full = kit::open_url(cx, url);
    if !full.is_empty() { upd(cx, |s| s.last_url = full); }
}

pub(super) fn show(cx: &mut App) {
    upd(cx, |s| s.shown = true);
    get(cx, "/api/docker/status".into(), |r, cx| {
        let st = r.unwrap_or_else(|e| json!({ "installed": true, "reachable": false, "error": e }));
        upd(cx, |s| s.status = Some(st));
        if !gate_ok(cx) { return; }
        let detail = rd(cx, |s| s.detail.as_ref().map(|d| d.tab.clone()));
        if let Some(tab) = detail { select_tab(&tab, cx); refresh_head(true, cx); } else { load(true, cx); }
        schedule(cx);
    });
}

pub(super) fn hide(cx: &mut App) {
    upd(cx, |s| { s.shown = false; s.timer = None; s.stats_timer = None; });
    // Logs stop following while nobody looks; a shell is left alone, since
    // whatever runs in it would die with it.
    stop_logs(cx);
}

pub(super) fn gate_ok(cx: &mut App) -> bool {
    rd(cx, |s| s.status.as_ref().is_some_and(|x| t(x, "installed") && t(x, "reachable")))
}

pub(super) fn recheck(cx: &mut App) { get(cx, "/api/docker/status?force=1".into(), |_, cx| show(cx)); }
pub(super) fn refresh(cx: &mut App) {
    if rd(cx, |s| s.detail.is_some()) { refresh_head(true, cx); } else { load(false, cx); }
}

pub(super) fn set_view(v: &str, window: &mut Window, cx: &mut App) {
    close_detail(cx);
    let (f, input) = upd(cx, |s| {
        s.view = v.to_string(); s.error = None; s.form = None; s.data.remove(v);
        (s.filter.get(v).cloned().unwrap_or_default(), s.inputs.as_ref().map(|i| i.filter.clone()))
    });
    kit::set_value(&input, &f, window, cx);
    load(true, cx);
    schedule(cx);
}

pub(super) fn path_of(v: &str) -> &'static str {
    match v {
        "containers" => "/api/docker/containers?stats=1",
        "stacks" => "/api/docker/stacks",
        "images" => "/api/docker/images",
        "volumes" => "/api/docker/volumes",
        "networks" => "/api/docker/networks",
        "system" => "/api/docker/system",
        _ => "/api/docker/forwards",
    }
}

/// A poll skips its turn while a request is out; a first load never waits.
pub(super) fn load(first: bool, cx: &mut App) {
    let (go, detail, v) = hush(cx, |s| {
        if !s.shown || (s.loading && !first) { return (false, false, String::new()); }
        s.loading = true;
        (true, s.detail.is_some(), s.view.clone())
    });
    if !go { return; }
    if detail { hush(cx, |s| s.loading = false); refresh_head(false, cx); return; }
    let vv = v.clone();
    get(cx, path_of(&v).into(), move |r, cx| {
        hush(cx, |s| s.loading = false);
        if rd(cx, |s| s.view != vv || s.detail.is_some()) { return; }
        match r {
            Err(e) => upd(cx, |s| s.error = Some(("Docker did not answer".into(), e))),
            Ok(d) => {
                let key = if vv == "system" { "engine" } else { vv.as_str() };
                let val = d.get(key).cloned().unwrap_or(d.clone());
                // A refresh that brings nothing new draws nothing.
                let same = rd(cx, |s| s.error.is_none() && s.data.get(&vv) == Some(&val));
                if !same { upd(cx, |s| { s.error = None; s.data.insert(vv.clone(), val); }); }
                if vv == "system" { load_disk(cx); }
                if vv == "forwards" { take_forwards(arr(&d, "forwards").into_iter().cloned().collect(), cx); }
                if vv == "containers" {
                    load_forwards(false, cx);
                    // The Stacks count follows from the container labels.
                    let mut seen: Vec<String> = arr(&d, "containers").iter().map(|c| ss(c, "project")).filter(|p| !p.is_empty()).collect();
                    seen.sort(); seen.dedup();
                    let n = rd(cx, |s| s.data.get("stacks").and_then(|x| x.as_array()).map(|a| a.len()));
                    if n != Some(seen.len()) { upd(cx, |s| { s.data.insert("stacks".into(), Value::Array(seen.iter().map(|k| json!({ "name": k })).collect())); }); }
                }
            }
        }
    });
}

pub(super) fn schedule(cx: &mut App) {
    let (shown, detail, v) = rd(cx, |s| (s.shown, s.detail.is_some(), s.view.clone()));
    hush(cx, |s| s.timer = None);
    if !shown { return; }
    let every = if detail { 4000 } else { match v.as_str() { "containers" => 3000, "stacks" => 5000, "forwards" => 10000, _ => 0 } };
    if every == 0 { return; }
    let task = after(cx, every, |cx| { load(false, cx); schedule(cx); });
    hush(cx, |s| s.timer = Some(task));
}

pub(super) fn on_reconnect(cx: &mut App) {
    let Some((log, tab, shell)) = rd(cx, |s| if s.shown { s.detail.as_ref().map(|d| (d.log_ref.is_some(), d.tab.clone(), d.shell_ref.is_some())) } else { None }) else { return };
    // The server dropped our streams with the old socket.
    if log || tab == "logs" { follow_logs(cx); }
    if shell {
        shell_ended("The connection dropped, which ended the shell.".into(), cx);
    }
}

impl Docker {
    pub(super) fn cur_filter(&self) -> String { self.filter.get(&self.view).cloned().unwrap_or_default() }

    pub(super) fn gate(&self) -> &'static str {
        match &self.status {
            None => "loading",
            Some(x) if !t(x, "installed") => "absent",
            Some(x) if !t(x, "reachable") => "unreachable",
            _ => "ok",
        }
    }

    pub(super) fn state(&self) -> &'static str {
        if self.error.is_some() { "error" } else if self.data.contains_key(&self.view) || (self.view == "forwards" && self.fwd_list.is_some()) { "data" } else { "loading" }
    }

    pub(super) fn count(&self, k: &str) -> String {
        if k == "forwards" { return self.fwd_list.as_ref().map(|l| l.len().to_string()).unwrap_or_default(); }
        self.data.get(k).and_then(|x| x.as_array()).map(|a| a.len().to_string()).unwrap_or_default()
    }

    pub(super) fn list(&self, k: &str) -> Vec<Value> { self.data.get(k).and_then(|x| x.as_array()).cloned().unwrap_or_default() }
}
