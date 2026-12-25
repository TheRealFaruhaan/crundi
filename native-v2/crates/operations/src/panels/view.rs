//! The copies of a widget's page (an off-screen CEF page each): made when
//! first drawn, loaded with the document and data, its bridge read every
//! tick, freed by the lifetimes' rule (`plan`).

use super::*;

/// The places whose copies are widget pages of their own: the Widgets tab
/// and a widget in a pane of its own (the longer grace).
pub fn own_page(frame: &str) -> bool { matches!(frame, "tab" | "cell") }

/// One copy as the tick sees it.
#[derive(Clone, Debug)]
pub struct Look {
    pub frame: String,
    /// Since it was last drawn (None: never).
    pub unseen: Option<Duration>,
    /// It holds a page.
    pub live: bool,
}

/// What the tick does with the copies (indices into the looks).
#[derive(Debug, Default, PartialEq)]
pub struct Plan { pub free: Vec<usize>, pub forget: Vec<usize> }

/// Drawn within this: on screen (never freed, never counted out).
pub const ON_SCREEN: Duration = Duration::from_secs(2);

/// The one rule of every copy's page: freed once not drawn for its grace
/// (`widget` for a page of its own, `other` elsewhere; 2 s at least); past
/// `cap` live pages, the ones seen longest ago are freed early, never one
/// on screen; a copy not drawn for its grace (30 s at least) and 5 s is
/// forgotten.
pub fn plan(looks: &[Look], widget: Duration, other: Duration, cap: usize) -> Plan {
    let grace = |l: &Look| if own_page(&l.frame) { widget } else { other }.max(ON_SCREEN);
    let past = |l: &Look, d: Duration| l.unseen.is_none_or(|u| u > d);
    let mut p = Plan::default();
    for (i, l) in looks.iter().enumerate() {
        if l.live && past(l, grace(l)) { p.free.push(i); }
        if past(l, grace(l).max(Duration::from_secs(30)) + Duration::from_secs(5)) { p.forget.push(i); }
    }
    let mut kept: Vec<usize> = (0..looks.len()).filter(|i| looks[*i].live && !p.free.contains(i)).collect();
    if kept.len() > cap {
        // The off-screen ones, seen longest ago first.
        let mut off: Vec<usize> = kept.iter().copied().filter(|i| past(&looks[*i], ON_SCREEN)).collect();
        off.sort_by_key(|i| std::cmp::Reverse(looks[*i].unseen.unwrap_or(Duration::MAX)));
        for i in off {
            if kept.len() <= cap { break; }
            p.free.push(i);
            kept.retain(|k| *k != i);
        }
    }
    p
}

/// The frame's name as the panel's context says it (the web's).
pub fn frame_name(frame: &str) -> &'static str {
    match frame.split(':').next().unwrap_or("") {
        "tab" => "tab", "cell" => "cell", "inline" => "inline", "dock" => "dock", "chip" => "chipbar", "pop" => "chip", _ => "cell",
    }
}

/// The title channel's prefix (an invisible separator, then "wg<load>").
pub(crate) const TITLE_MARK: char = '\u{2063}';

/// The messages a page wrote to its title for load `nonce`: (seq, message).
pub fn parse_title(title: &str, nonce: u64) -> Option<Vec<(u64, Value)>> {
    let rest = title.strip_prefix(TITLE_MARK)?.strip_prefix("wg")?;
    let (nn, body) = rest.split_once(' ')?;
    if nn.parse::<u64>().ok()? != nonce { return None; }
    let arr: Vec<Value> = serde_json::from_str(body).ok()?;
    Some(arr.into_iter().filter_map(|e| Some((e.get(0)?.as_u64()?, e.get(1)?.clone()))).collect())
}

/// JSON for inside a <script>: no "</" that could end it.
pub(crate) fn script_json(v: &Value) -> String { v.to_string().replace("</", "<\\/").replace('\u{2028}', "\\u2028").replace('\u{2029}', "\\u2029") }

/// The page for a view: the server's document with the bridge ahead of the
/// runtime (see the top of this file). `init` is the runtime's first message.
pub fn build_html(doc: &str, nonce: u64, init: &Value) -> String {
    let shim = format!(
        r#"<script data-crundi>(function(){{var N={nonce},I={init},q=0,out=[],real=window.postMessage.bind(window);
function flush(){{var s=JSON.stringify(out);while(s.length>3000&&out.length>1){{out.shift();s=JSON.stringify(out);}}document.title='\u2063wg'+N+' '+s;}}
function give(m){{m.crundi=1;m.__in=1;window.postMessage(m,'*');}}
window.postMessage=function(m,o){{
if(m&&m.crundi===1&&m.__in){{delete m.__in;return real(m,'*');}}
if(m&&m.crundi===1){{
if(m.t==='ready'){{setTimeout(function(){{give(I);setTimeout(function(){{give({{t:'measure'}});}},200);}},0);}}
if(m.t==='height')out=out.filter(function(x){{return x[1].t!=='height';}});
if(m.t==='lint')return;
out.push([++q,m]);if(out.length>12)out.shift();flush();return;}}
return real(m,o);}};}})();</script>"#,
        nonce = nonce, init = script_json(init)
    );
    match doc.find("<head>") {
        Some(i) => format!("{}{}{}", &doc[..i + 6], shim, &doc[i + 6..]),
        None => format!("{shim}{doc}"),
    }
}

pub(crate) struct Grant { pub(crate) hash: String, pub(crate) items: Vec<(String, String)> }

#[derive(Default)]
pub(crate) struct PageCopy {
    pub(crate) frame: String,
    pub(crate) alias: String,
    pub(crate) id: String,
    /// Each load of the page; the title channel names it.
    pub(crate) nonce: u64,
    pub(crate) loading: bool,
    /// "" not yet, "loading", "error", "ready".
    pub(crate) state: String,
    pub(crate) error: String,
    pub(crate) grant: Option<Grant>,
    pub(crate) grant_hidden: bool,
    pub(crate) approving: bool,
    pub(crate) height: f32,
    pub(crate) measured: bool,
    pub(crate) chip_w: f32,
    pub(crate) title: String,
    pub(crate) last_seq: u64,
    pub(crate) faults: u32,
    pub(crate) calls: Vec<Instant>,
    pub(crate) size: (f32, f32),
    pub(crate) seen: Option<Instant>,
    /// Not drawn: its page hidden in the browser host (no frames) until drawn again.
    pub(crate) hidden: bool,
    pub(crate) handed: Option<Instant>,
    pub(crate) reload_at: Option<Instant>,
    pub(crate) msgs: u64,
    /// The engine's panel showing it, and its view.
    pub(crate) panel: Option<usize>,
    pub(crate) page: Option<PageView>,
    /// The page said ready (its runtime is up) since it was handed.
    pub(crate) ready: bool,
    /// Handed 8 s ago and never ready: "did not start" (said once).
    pub(crate) stalled: bool,
    /// Approved here: the line says so until the widget loads again.
    pub(crate) approved: bool,
    /// A native widget: the host draws it; no page is handed.
    pub(crate) native: bool,
    /// A native widget's copy: no page and no browser, only its doc's grant and data (the host draws it).
    pub(crate) light: bool,
    /// The data the page was given, by source ({ value, error }), for the meta.
    pub(crate) data: Value,
    /// The widget's own meta (crundi.meta), until it loads again.
    pub(crate) own_meta: String,
    /// New data came before the page was ready: sent once it is.
    pub(crate) missed: bool,
    /// Messages posted into the page (new data, the store), for the driver.
    pub(crate) posts: u64,
}

// ─── Views (the copies on screen) ───

/// A copy's view, made the first time it is drawn (its first load then).
pub(crate) fn ensure_view(key: &str, cx: &mut App) -> Option<PageView> {
    let (frame, alias, id) = parse_key(key)?;
    if let Some(p) = with(cx, |st| st.views.get(key).and_then(|v| v.page.clone())) { return Some(p); }
    let page = crate::web::host(cx).map(|h| h.page_view(cx));
    let first = with(cx, |st| {
        let v = st.views.entry(key.to_string()).or_insert_with(|| PageCopy { frame, alias, id, ..Default::default() });
        v.page = page.clone();
        v.seen = Some(Instant::now());
        v.state.is_empty()
    });
    if first { let k = key.to_string(); cx.defer(move |cx| load(&k, cx)); }
    ticker(cx);
    page
}

/// A native widget's copy where a frame draws it: no page and no browser,
/// only its doc's approval line and data (the host draws the widget). Seen
/// each time it is drawn, so it is kept while on screen.
pub(crate) fn ensure_light(key: &str, cx: &mut App) {
    let Some((frame, alias, id)) = parse_key(key) else { return };
    let first = with(cx, |st| {
        let v = st.views.entry(key.to_string()).or_insert_with(|| PageCopy { frame, alias, id, native: true, light: true, ..Default::default() });
        v.seen = Some(Instant::now());
        v.state.is_empty()
    });
    if first { let k = key.to_string(); cx.defer(move |cx| load(&k, cx)); ticker(cx); }
}

/// A copy's box was laid out: it is on screen (and this big). One that gave
/// its browser back loads again.
pub(crate) fn seen_box(key: &str, b: Bounds<Pixels>, cx: &mut App) {
    let (w0, h0) = (f32::from(b.size.width), f32::from(b.size.height));
    let host = crate::web::host(cx);
    let again = with(cx, |st| {
        let Some(v) = st.views.get_mut(key) else { return false };
        v.seen = Some(Instant::now());
        v.size = (w0, h0);
        // Drawn again: shown in the host at once.
        if std::mem::take(&mut v.hidden) { if let Some(i) = v.panel { if let Some(h) = &host { h.panel_parked(i, false); } } }
        v.state == "ready" && !v.native && !v.loading && v.panel.is_none() && v.reload_at.is_none() && v.handed.is_none_or(|t| t.elapsed() > Duration::from_millis(1500))
    });
    if again { with(cx, |st| if let Some(v) = st.views.get_mut(key) { v.reload_at = Some(Instant::now()); }); let _ = cx; }
}

/// The engine panel is there and has drawn.
pub(crate) fn panel_live(i: Option<usize>, cx: &App) -> (bool, bool) {
    let (Some(i), Some(h)) = (i, crate::web::host(cx)) else { return (false, false) };
    let p = h.panel_state(i);
    (p.live, p.painted)
}


/// Load (or reload) a view's page: its document and data, then the page.
pub(crate) fn load(key: &str, cx: &mut App) {
    let Some((alias, id, frame, nonce)) = with(cx, |st| st.views.get_mut(key).map(|v| {
        v.loading = true;
        v.nonce += 1;
        v.reload_at = None;
        if v.state.is_empty() { v.state = "loading".into(); }
        (v.alias.clone(), v.id.clone(), v.frame.clone(), v.nonce)
    })) else { return };
    bump(cx);
    let chip = frame == "chip";
    let doc_q = format!("/api/widgets/doc?project={}&id={}{}", enc(&alias), enc(&id), if chip { "&chip=1" } else { "" });
    let data_q = format!("/api/widgets/data?project={}&id={}", enc(&alias), enc(&id));
    let key = key.to_string();
    crundi_shell::call(cx, move |api| {
        let doc = match api.get(&doc_q) {
            Ok(d) => d,
            // "No such widget" comes as a 404 with the server's words.
            Err(ApiError::Status(404, m)) if !m.is_empty() => json!({ "ok": false, "error": m }),
            Err(e) => return Err(e),
        };
        let data = if ok_of(&doc) { api.get(&data_q).unwrap_or(Value::Null) } else { Value::Null };
        Ok(json!({ "doc": doc, "data": data }))
    }, move |r, cx| loaded(&key, nonce, r, cx));
}

pub(crate) fn loaded(key: &str, nonce: u64, r: Result<Value, String>, cx: &mut App) {
    let mut hand: Option<String> = None;
    let started = crate::web::started(cx);
    let stale = with(cx, |st| {
        let Some(v) = st.views.get_mut(key) else { return true };
        if v.nonce != nonce { return true; }
        v.loading = false;
        match &r {
            Err(e) => { v.state = "error".into(); v.error = e.clone(); }
            Ok(d) => {
                let doc = d.get("doc").cloned().unwrap_or(Value::Null);
                if !ok_of(&doc) {
                    v.state = "error".into();
                    v.error = err_or(&doc, "This widget could not be loaded.");
                } else if !started {
                    v.state = "error".into();
                    v.error = "The browser did not start, so widgets cannot be shown here.".into();
                } else {
                    v.state = "ready".into();
                    v.error.clear();
                    v.title = doc.get("widget").map(|x| s(x, "title")).unwrap_or_default();
                    v.ready = false;
                    v.missed = false;
                    v.stalled = false;
                    v.approved = false;
                    v.own_meta.clear();
                    v.native = v.light || s(&doc, "kind") == "native";
                    let g = doc.get("grant").cloned().unwrap_or(Value::Null);
                    v.grant = (flag(&g, "needed") && !flag(&g, "granted")).then(|| Grant {
                        hash: s(&g, "hash"),
                        items: g.get("items").and_then(|x| x.as_array()).map(|a| a.iter().map(|i| (s(i, "what"), s(i, "detail"))).collect()).unwrap_or_default(),
                    });
                    v.grant_hidden = false;
                    v.approving = false;
                    v.last_seq = 0;
                    v.faults = 0;
                    let data = d.get("data").cloned().unwrap_or(Value::Null);
                    let ok = ok_of(&data);
                    v.data = if ok { data.get("data").cloned().unwrap_or(json!({})) } else { json!({}) };
                    let init = json!({
                        "t": "init",
                        "data": if ok { data.get("data").cloned().unwrap_or(json!({})) } else { json!({}) },
                        "store": if ok { data.get("store").cloned().filter(|x| x.is_object()).unwrap_or(json!({})) } else { json!({}) },
                        "context": { "frame": frame_name(&v.frame), "platform": "desktop", "touch": false, "width": v.size.0.round(), "height": v.size.1.round() },
                    });
                    // A native widget is the host's to draw (no page).
                    if !v.native {
                        hand = Some(build_html(&s(&doc, "html"), nonce, &init));
                        v.handed = Some(Instant::now());
                    }
                }
            }
        }
        false
    });
    if stale { return; }
    if let Some(html) = hand { show_html(key, &html, cx); }
    bump(cx);
}

/// Put the page in the view's engine panel (made, or navigated again).
pub(crate) fn show_html(key: &str, html: &str, cx: &mut App) {
    use base64::Engine as _;
    let url = format!("data:text/html;charset=utf-8;base64,{}", base64::engine::general_purpose::STANDARD.encode(html.as_bytes()));
    let Some((panel, page, size)) = with(cx, |st| st.views.get(key).map(|v| (v.panel, v.page.clone(), v.size))) else { return };
    let Some(h) = crate::web::host(cx) else { return };
    let i = match panel {
        Some(i) if panel_live(Some(i), cx).0 => { h.panel_navigate(i, &url); i }
        other => {
            if let Some(i) = other { h.panel_close(i); }
            let i = h.panel_open(&url);
            if size.0 > 1.0 && size.1 > 1.0 { h.panel_resized(i, size.0, size.1); }
            i
        }
    };
    with(cx, |st| if let Some(v) = st.views.get_mut(key) { v.panel = Some(i); });
    if let Some(p) = page { (p.set_panel)(Some(i), cx); }
}

/// A view gives its browser back (not drawn for a while, or signed out).
pub(crate) fn release(key: &str, cx: &mut App) {
    let (panel, page) = with(cx, |st| st.views.get_mut(key).map(|v| { v.handed = None; v.hidden = false; (v.panel.take(), v.page.clone()) }).unwrap_or((None, None)));
    if let (Some(i), Some(h)) = (panel, crate::web::host(cx)) { h.panel_close(i); }
    if let Some(p) = page { (p.set_panel)(None, cx); }
}

/// The page's messages, from its title (see the top of this file).
pub(crate) fn read_title(key: &str, cx: &mut App) {
    let Some((nonce, panel)) = with(cx, |st| st.views.get(key).map(|v| (v.nonce, v.panel))) else { return };
    let Some(i) = panel else { return };
    let Some(h) = crate::web::host(cx) else { return };
    let title = h.panel_state(i).title;
    let Some(msgs) = parse_title(&title, nonce) else { return };
    let fresh: Vec<Value> = with(cx, |st| {
        let Some(v) = st.views.get_mut(key) else { return vec![] };
        let out: Vec<Value> = msgs.iter().filter(|(q, _)| *q > v.last_seq).map(|(_, m)| m.clone()).collect();
        if let Some((q, _)) = msgs.last() { v.last_seq = v.last_seq.max(*q); }
        v.msgs += out.len() as u64;
        out
    });
    for m in fresh { on_message(key, &m, cx); }
}

pub(crate) fn on_message(key: &str, m: &Value, cx: &mut App) {
    match s(m, "t").as_str() {
        "ready" => {
            let missed = with(cx, |st| st.views.get_mut(key).is_some_and(|v| { v.ready = true; v.stalled = false; std::mem::take(&mut v.missed) }));
            bump(cx);
            // A change that came while it started: catch up now.
            if missed { send_data(key, "", cx); }
        }
        "meta" => {
            // crundi.meta(text): its own short value beside its title, one line, at most 80.
            let text = m.get("text").map(|x| match x { Value::String(t) => t.clone(), Value::Null => String::new(), o => o.to_string() }).unwrap_or_default();
            let text: String = text.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(80).collect();
            let changed = with(cx, |st| st.views.get_mut(key).is_some_and(|v| v.own_meta != text && { v.own_meta = text; true }));
            if changed { bump(cx); }
        }
        "height" => {
            // A measure that changes nothing draws nothing (a widget reports its height on every layout).
            let changed = with(cx, |st| st.views.get_mut(key).is_some_and(|v| {
                let (h, w) = (n(m, "h") as f32, m.get("w").map(|_| n(m, "w") as f32));
                let was = (v.height, v.measured, v.chip_w);
                v.height = h;
                v.measured = true;
                if let Some(w) = w { v.chip_w = w; }
                was != (v.height, v.measured, v.chip_w)
            }));
            if changed { bump(cx); }
        }
        "fault" => {
            let Some((alias, id, k)) = with(cx, |st| st.views.get_mut(key).map(|v| { v.faults += 1; (v.alias.clone(), v.id.clone(), v.faults) })) else { return };
            // A handful is a diagnosis; a flood is a loop.
            if k > 5 { return; }
            let body = json!({ "project": alias, "id": id, "message": s(m, "message").chars().take(500).collect::<String>(), "where": s(m, "where").chars().take(120).collect::<String>() });
            crundi_shell::call(cx, move |api| api.post("/api/widgets/fault", &body), |_, _| {});
        }
        "call" => on_call(key, m, cx),
        _ => {}
    }
}

/// A message into a copy's page, as the bridge's own (`give`): its runtime
/// takes it as it takes its first data.
pub(crate) fn post(key: &str, m: &Value, cx: &mut App) {
    let Some(i) = rd(cx, |st| st.views.get(key).and_then(|v| v.panel)) else { return };
    let code = format!("(function(){{var m={};m.crundi=1;m.__in=1;window.postMessage(m,'*');return 1;}})()", script_json(m));
    crundi_webview::engine::eval(i, &code, Box::new(|_| {}));
    with(cx, |st| if let Some(v) = st.views.get_mut(key) { v.posts += 1; });
}

/// The driver's look into a copy's page: the last answer of `eval_in`.
pub(crate) static EVAL: std::sync::Mutex<Option<Value>> = std::sync::Mutex::new(None);

/// The driver's: run `code` in a copy's page; its answer comes to `EVAL`.
pub(crate) fn eval_in(key: &str, code: &str, cx: &App) -> bool {
    let Some(i) = rd(cx, |st| st.views.get(key).and_then(|v| v.panel)) else { return false };
    if let Ok(mut e) = EVAL.lock() { *e = None; }
    crundi_webview::engine::eval(i, code, Box::new(|r| if let Ok(mut e) = EVAL.lock() { *e = Some(r.unwrap_or_else(|e| json!({ "error": e }))); }));
    true
}

/// New data for a copy (the web's sendData): read from the server and
/// posted, one message per source. One not ready yet takes it once it is.
pub(crate) fn send_data(key: &str, source: &str, cx: &mut App) {
    let Some((alias, id, ready)) = with(cx, |st| st.views.get_mut(key).map(|v| { if !v.ready { v.missed = true; } (v.alias.clone(), v.id.clone(), v.ready) })) else { return };
    if !ready { return; }
    let q = format!("/api/widgets/data?project={}&id={}{}", enc(&alias), enc(&id), if source.is_empty() { String::new() } else { format!("&source={}", enc(source)) });
    let key = key.to_string();
    crundi_shell::call(cx, move |api| api.get(&q), move |r, cx| {
        let Ok(d) = r else { return };
        if !ok_of(&d) { return; }
        let Some(obj) = d.get("data").and_then(|x| x.as_object()).cloned() else { return };
        for (name, e) in &obj {
            post(&key, &json!({ "t": "data", "source": name, "value": e.get("value").cloned().unwrap_or(Value::Null), "error": s(e, "error") }), cx);
        }
        // Its data, for the meta beside its title (drawn again only for a widget with one).
        let changed = with(cx, |st| st.views.get_mut(&key).is_some_and(|v| {
            if !v.data.is_object() { v.data = json!({}); }
            let before = v.data.clone();
            for (name, e) in &obj { v.data[name] = e.clone(); }
            before != v.data
        }));
        if changed && rd(cx, |st| by_id(st, &id).is_some_and(|w| w.get("meta").is_some_and(|m| !m.is_null()))) { bump(cx); }
    });
}

/// Another copy (or this one) saved to the store: the whole store, posted.
pub(crate) fn send_store(key: &str, cx: &mut App) {
    let Some((alias, id, ready)) = rd(cx, |st| st.views.get(key).map(|v| (v.alias.clone(), v.id.clone(), v.ready))) else { return };
    if !ready { return; }
    let q = format!("/api/widgets/data?project={}&id={}&storeOnly=1", enc(&alias), enc(&id));
    let key = key.to_string();
    crundi_shell::call(cx, move |api| api.get(&q), move |r, cx| {
        let Ok(d) = r else { return };
        if !ok_of(&d) { return; }
        let store = d.get("store").cloned().filter(|x| x.is_object()).unwrap_or(json!({}));
        post(&key, &json!({ "t": "store", "store": store }), cx);
    });
}

/// Something done inside a panel: toast and openLink here, the rest by the server.
pub(crate) fn on_call(key: &str, m: &Value, cx: &mut App) {
    let Some((alias, id, ok)) = with(cx, |st| st.views.get_mut(key).map(|v| {
        let now = Instant::now();
        v.calls.retain(|t| now.duration_since(*t) < Duration::from_secs(10));
        let ok = v.calls.len() < 40;
        if ok { v.calls.push(now); }
        (v.alias.clone(), v.id.clone(), ok)
    })) else { return };
    if !ok { return; }
    let op = s(m, "op");
    let a = m.get("args").cloned().unwrap_or(Value::Null);
    match op.as_str() {
        "toast" => {
            let text: String = s(&a, "text").chars().take(200).collect();
            toast(cx, text, if s(&a, "kind") == "error" { w::Toast::Error } else { w::Toast::Info });
            with(cx, |st| st.last_call = json!({ "op": op, "ok": true }));
        }
        "openLink" => {
            let url = s(&a, "url");
            let lower = url.to_lowercase();
            // http(s) only: never javascript: or data: in a real browser.
            if lower.starts_with("http://") || lower.starts_with("https://") {
                with(cx, |st| st.opened = url.clone());
                if std::env::var_os("CRUNDI_TEST_PORT").is_none() { let _ = open::that(&url); }
            }
            with(cx, |st| st.last_call = json!({ "op": op, "url": url }));
        }
        _ => {
            let body = json!({ "project": alias, "id": id, "op": op, "args": a });
            let op2 = op.clone();
            crundi_shell::call(cx, move |api| api.post("/api/widgets/call", &body), move |r, cx| {
                let res = match r { Ok(v) => v, Err(e) => json!({ "ok": false, "error": e }) };
                with(cx, |st| st.last_call = json!({ "op": op2, "result": res }));
            });
        }
    }
}

pub(crate) fn approve(key: &str, cx: &mut App) {
    let Some((alias, id, hash)) = with(cx, |st| st.views.get_mut(key).and_then(|v| { v.approving = true; v.grant.as_ref().map(|g| (v.alias.clone(), v.id.clone(), g.hash.clone())) })) else { return };
    bump(cx);
    let body = json!({ "project": alias, "id": id, "hash": hash });
    let key = key.to_string();
    crundi_shell::call(cx, move |api| api.post("/api/widgets/grant", &body), move |r, cx| {
        let v = r.unwrap_or_else(|e| json!({ "ok": false, "error": e }));
        // The result in the line itself, not a toast (the web's): it loads
        // again with the approval, and the line goes with that.
        if ok_of(&v) {
            with(cx, |st| if let Some(v) = st.views.get_mut(&key) { v.approved = true; v.approving = false; });
            return bump(cx);
        }
        toast_error(cx, err_or(&v, "Could not approve"));
        if flag(&v, "stale") { load(&key, cx); } else { with(cx, |st| if let Some(v) = st.views.get_mut(&key) { v.approving = false; }); bump(cx); }
    });
}

/// "approve" in a head: the approval line shows again (Not now hid it).
pub(crate) fn show_grant(key: &str, cx: &mut App) {
    with(cx, |st| if let Some(v) = st.views.get_mut(key) { v.grant_hidden = false; });
    bump(cx);
}

pub(crate) fn not_now(key: &str, cx: &mut App) {
    with(cx, |st| if let Some(v) = st.views.get_mut(key) { v.grant_hidden = true; });
    bump(cx);
}

/// What a copy shows: (state, error, grant items when the banner shows,
/// approving, height when measured, title, chip width).
pub(crate) struct FrameInfo {
    pub state: String, pub error: String, pub grant: Option<Vec<(String, String)>>, pub approving: bool, pub height: Option<f32>, pub title: String,
    pub stalled: bool, pub approved: bool, pub own_meta: String,
}

pub(crate) fn frame_info(key: &str, cx: &App) -> FrameInfo {
    rd(cx, |st| match st.views.get(key) {
        None => FrameInfo { state: "loading".into(), error: String::new(), grant: None, approving: false, height: None, title: String::new(), stalled: false, approved: false, own_meta: String::new() },
        Some(v) => FrameInfo {
            state: if v.state.is_empty() { "loading".into() } else { v.state.clone() }, error: v.error.clone(),
            grant: v.grant.as_ref().filter(|_| !v.grant_hidden).map(|g| g.items.clone()), approving: v.approving,
            height: v.measured.then_some(v.height), title: v.title.clone(),
            stalled: v.stalled, approved: v.approved, own_meta: v.own_meta.clone(),
        },
    })
}

/// Is a copy on screen? Known for the tab, the popover and the workbench's
/// panes (None for a chat's inline card and dock: their own draws say so).
pub(crate) fn on_screen(key: &str, cx: &mut App) -> Option<bool> {
    let (frame, _, id) = parse_key(key)?;
    let tab = crate::compat::current_tab(cx);
    // Only the copy its place draws now: the widget's key in this project
    // (a copy left under its other scope, global or not, is not on screen).
    let project = rd(cx, |st| st.project.clone());
    if matches!(frame.as_str(), "tab" | "pop" | "cell" | "chip") && key != key_of(&frame, &project, &id, cx) { return Some(false); }
    Some(match frame.as_str() {
        "tab" => tab == "panels" && with(cx, |st| st.selected == id && st.pane.is_empty()),
        "pop" => with(cx, |st| st.pop == id),
        // A chip's face: while its chip is in the bar, not folded.
        "chip" => !crundi_shell::top_fold(cx).chips && super::chip::chip_list(cx).iter().any(|w| s(w, "id") == id),
        "cell" => tab == "workbench" && crundi_workbench::workbench(cx).is_some_and(|wb| {
            let keys = wb.update(cx, |w, _| w.keys());
            keys.iter().any(|k| k.starts_with("panel:widget:") && picked_of(k, cx) == id)
        }),
        _ => return None,
    })
}

/// While copies exist, every 250 ms: the pages' messages, due reloads,
/// copies no longer on screen give their browser back and are forgotten
/// (30 s); every 25 s the server hears which panels are on screen. It stops
/// when no copy is left (nothing wakes an idle window).
pub(crate) fn ticker(cx: &mut App) {
    if with(cx, |st| std::mem::replace(&mut st.ticking, true)) { return; }
    cx.spawn(async move |cx: &mut AsyncApp| loop {
        cx.background_executor().timer(Duration::from_millis(250)).await;
        let go = cx.update(|cx| {
            tick(cx);
            with(cx, |st| { if st.views.is_empty() { st.ticking = false; false } else { true } })
        });
        if !go { break; }
    }).detach();
}

pub(crate) fn tick(cx: &mut App) {
    let keys: Vec<String> = with(cx, |st| st.views.keys().cloned().collect());
    for k in &keys { read_title(k, cx); }
    // A copy known to be on screen is seen now (a cached view on a still
    // screen is not laid out again, so its own report would stop).
    let now = Instant::now();
    for k in &keys {
        if on_screen(k, cx) == Some(true) { with(cx, |st| if let Some(v) = st.views.get_mut(k) { v.seen = Some(now); }); }
    }
    let other = crate::web::unload_grace(cx);
    let (widget, cap) = (prefs::grace(cx), prefs::cap(cx));
    let host = crate::web::host(cx);
    let (due, free, gone, watch, stalled) = with(cx, |st| {
        st.ticks += 1;
        let now = Instant::now();
        // A page handed 8 s ago that never said ready did not start (not a
        // chip's face: it has its own fallback). Said once.
        let mut stalled = false;
        for v in st.views.values_mut() {
            if !v.ready && !v.stalled && !v.native && v.frame != "chip" && v.handed.is_some_and(|t| now.saturating_duration_since(t) >= super::frame::STALL) {
                v.stalled = true;
                stalled = true;
            }
        }
        let due: Vec<String> = st.views.iter().filter(|(_, v)| v.reload_at.is_some_and(|t| t <= now) && !v.loading).map(|(k, _)| k.clone()).collect();
        // Not drawn: hidden at once (no frames); then `plan`'s rule.
        let hide: Vec<usize> = st.views.values_mut().filter(|v| v.panel.is_some() && !v.hidden && v.seen.is_none_or(|t| t.elapsed() > ON_SCREEN)).filter_map(|v| { v.hidden = true; v.panel }).collect();
        if let Some(h) = &host { for i in hide { h.panel_parked(i, true); } }
        let keys: Vec<String> = st.views.keys().cloned().collect();
        let looks: Vec<Look> = keys.iter().map(|k| { let v = &st.views[k]; Look { frame: v.frame.clone(), unseen: v.seen.map(|t| now.saturating_duration_since(t)), live: v.panel.is_some() } }).collect();
        let p = plan(&looks, widget, other, cap);
        (due, p.free.iter().map(|i| keys[*i].clone()).collect::<Vec<_>>(), p.forget.iter().map(|i| keys[*i].clone()).collect::<Vec<_>>(), st.ticks % 100 == 0, stalled)
    });
    if stalled { bump(cx); }
    for k in due {
        let drawn = with(cx, |st| st.views.get(&k).is_some_and(|v| v.seen.is_some_and(|t| t.elapsed() < Duration::from_secs(2))));
        if drawn { load(&k, cx); } else { with(cx, |st| if let Some(v) = st.views.get_mut(&k) { v.reload_at = None; }); release(&k, cx); }
    }
    for k in free { release(&k, cx); }
    for k in gone { release(&k, cx); with(cx, |st| st.views.remove(&k)); }
    if watch { keep_alive(cx); }
}

pub(crate) fn keep_alive(cx: &mut App) {
    let (p, list, mut by) = with(cx, |st| {
        let mut by: HashMap<String, Vec<String>> = HashMap::new();
        for v in st.views.values().filter(|v| v.seen.is_some_and(|t| t.elapsed() < Duration::from_secs(2))) {
            let e = by.entry(v.alias.clone()).or_default();
            if !e.contains(&v.id) { e.push(v.id.clone()); }
        }
        (st.project.clone(), st.widgets.clone(), by)
    });
    for wv in list.iter().filter(|w| s(w, "state") == "open" && s(w, "slot") == "chip") {
        let e = by.entry(p.clone()).or_default();
        let id = s(wv, "id");
        if !e.contains(&id) { e.push(id); }
    }
    for (alias, ids) in by {
        let body = json!({ "project": alias, "ids": ids });
        crundi_shell::call(cx, move |api| api.post("/api/widgets/watch", &body), |_, _| {});
    }
}

/// Reload: every copy of the panel in this project loads again.
pub(crate) fn reload_id(id: &str, cx: &mut App) {
    let pk = with(cx, |st| pkey(&st.project));
    let keys: Vec<String> = with(cx, |st| st.views.iter().filter(|(_, v)| v.id == id && (v.alias == GLOBAL || pkey(&v.alias) == pk)).map(|(k, _)| k.clone()).collect());
    for k in keys { load(&k, cx); }
    // A native widget: its host reads it again.
    let p = rd(cx, |st| st.project.clone());
    if rd(cx, |st| by_id(st, id).is_some_and(|w| super::frame::is_native(&w))) { super::host::reload(&alias_of(&p, id, cx), id, cx); }
}
