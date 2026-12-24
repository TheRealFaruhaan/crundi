//! What the tab holds, and its talk with the server: the conversations, the
//! one that is open, what of it is read. The views only draw it, each told
//! only of its own part (`Told`).
//!
//! A message is read when it is on the screen of a window one looks at: read
//! is `owed` from when a conversation is opened, or something comes into it,
//! until then. Times are the clock's, so nothing ticks.

use super::text::{self, When};
use crate::ctx as kit;
use crundi_core::{api::{Api, ApiError, ApiResult}, plain_text};
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};
use std::{cell::{Cell, RefCell}, collections::{HashMap, HashSet}, ops::Range, rc::Rc, sync::Arc, time::Duration};

pub const PAGE: usize = 100;
/// A link to an old message reads back this many pages at most.
const BACK: usize = 5;
/// A burst of the server's events is one.
const GATHER: Duration = Duration::from_millis(150);
/// A picture larger than this is drawn from a smaller one (the viewer has it whole).
const PIC_SIDE: u32 = 1600;

// ─── What it holds ───

/// A conversation, as the list shows it.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Thread {
    pub key: String,
    pub kind: String,
    pub title: String,
    pub subtitle: String,
    pub project: String,
    pub chat: String,
    pub count: i64,
    pub unread: i64,
    /// The last message: when, and its first line.
    pub at: i64,
    pub last: String,
}

impl Thread {
    pub fn of(v: &Value) -> Thread {
        let s = |k| kit::s(v, k);
        Thread { key: s("key"), kind: s("kind"), title: s("title"), subtitle: s("subtitle"), project: s("project"), chat: s("chatId"), count: kit::n(v, "count") as i64, unread: kit::n(v, "unread") as i64,
            at: kit::n(&v["last"], "at") as i64, last: plain_text::plain(&kit::s(&v["last"], "title")).lines().next().unwrap_or_default().into() }
    }
    /// It is a chat's, and the chat is known.
    pub fn is_chat(&self) -> bool { self.kind == "chat" && !self.chat.is_empty() }
}

/// What a message brought. One the server did not keep has no address.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct File { pub name: String, pub mime: String, pub size: i64, pub url: String }

impl File {
    pub fn is_picture(&self) -> bool { !self.url.is_empty() && matches!(self.mime.as_str(), "image/png" | "image/jpeg" | "image/gif" | "image/webp") }
}

#[derive(Clone, PartialEq, Debug, Default)]
pub struct Msg {
    pub id: String,
    pub kind: String,
    /// The first line, kept apart by the server, and the rest: as they came (Copy reads them).
    pub title: String,
    pub text: String,
    /// The same as they are drawn.
    pub head: SharedString,
    pub words: SharedString,
    /// The title and the words with no marks: what is found on the screen.
    pub said: [SharedString; 2],
    pub at: i64,
    pub link: String,
    pub project: String,
    pub files: Vec<File>,
    read: bool,
}

impl Msg {
    pub fn of(v: &Value) -> Msg {
        let s = |k| kit::s(v, k);
        let (title, text) = (s("title"), s("text"));
        let said = [plain_text::plain(&title), plain_text::plain(&text)].map(SharedString::from);
        Msg { id: s("id"), kind: s("kind"), head: text::literal(&said[0]).into(), words: text::shown(&text).into(), said, title, text, at: kit::n(v, "at") as i64, link: s("link"), project: s("project"),
            files: v["media"].as_array().into_iter().flatten().map(|m| File { name: kit::s(m, "name"), mime: kit::s(m, "mime"), size: kit::n(m, "size") as i64, url: kit::s(m, "url") }).collect(),
            read: v["read"].as_bool().unwrap_or(false) }
    }
    /// The chat it leads to, and whether it leads anywhere.
    pub fn leads(&self, thread: &Thread) -> Option<Leads> {
        if self.link.is_empty() { return None; }
        match crate::notify::chat_of_url(self.link.trim_end_matches('/')) {
            // A chat's conversation has it once, over them all.
            Some(_) if thread.kind == "chat" => None,
            Some(id) => Some(Leads::Chat(id)),
            None => Some(Leads::Link(self.link.clone())),
        }
    }
}

#[derive(Clone, PartialEq, Debug)]
pub enum Leads { Chat(String), Link(String) }

/// A row of the open conversation, oldest first.
#[derive(Clone, PartialEq, Debug)]
pub enum Row { Older, Msg(Rc<Msg>) }

/// What is put in its place once the rows were laid out.
enum Settle { At(usize, Pixels), Middle(usize) }

/// The open conversation.
pub struct Talk {
    pub key: String,
    /// This opening of it: what comes for another is dropped.
    id: u64,
    turn: u64,
    /// Newest first, as the server sends them.
    msgs: Vec<Rc<Msg>>,
    pub rows: Vec<Row>,
    pub list: ListState,
    settle: Option<Settle>,
    /// The rows and the width that had their heights guessed.
    guessed: (usize, Pixels),
    /// It was read once; until then why not, or nothing yet.
    pub got: bool,
    pub error: Option<w::LoadError>,
    more: bool,
    pub older: bool,
    /// New when they came: their dot stays while it is open.
    pub fresh: HashSet<String>,
    /// The message a link named, and whether it is still looked for.
    pub mark: String,
    pub seeking: bool,
    /// Something in it is still to be marked read.
    owed: bool,
}

/// A picture of a message.
#[derive(Clone)]
pub enum Pic { Wait, Here(Arc<RenderImage>), Not }

pub struct Store {
    /// The tab is the one in front, of a window one looks at.
    pub shown: bool,
    pub active: bool,
    /// Both columns stand side by side.
    pub beside: bool,
    pub supported: bool,
    pub loaded: bool,
    pub error: Option<w::LoadError>,
    pub threads: Vec<Rc<Thread>>,
    pub unread: i64,
    pub refreshing: bool,
    pub talk: Option<Talk>,
    /// The rows' keys, and the one the keys go back to.
    pub keys: HashMap<String, FocusHandle>,
    pub last: String,
    pub scroll: UniformListScrollHandle,
    pub pics: HashMap<String, Pic>,
    loads: u64,
    turns: u64,
    told: Gathered,
    gather: Option<Task<()>>,
}

impl Default for Store {
    fn default() -> Self {
        Store { shown: false, active: false, beside: true, supported: true, loaded: false, error: None, threads: vec![], unread: 0, refreshing: false, talk: None, keys: HashMap::new(), last: String::new(),
            scroll: UniformListScrollHandle::new(), pics: HashMap::new(), loads: 0, turns: 0, told: Gathered::default(), gather: None }
    }
}

/// Which parts changed: the bar, the conversations, the open one, how they stand.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Told(pub u8);
impl Told {
    pub const BAR: Told = Told(1);
    pub const LIST: Told = Told(2);
    pub const TALK: Told = Told(4);
    pub const SHAPE: Told = Told(8);
    pub const ALL: Told = Told(15);
    pub fn has(self, o: Told) -> bool { self.0 & o.0 != 0 }
}
impl std::ops::BitOr for Told { type Output = Told; fn bitor(self, o: Told) -> Told { Told(self.0 | o.0) } }
impl EventEmitter<Told> for Store {}

struct Handle(Entity<Store>);
impl Global for Handle {}

pub fn ent(cx: &mut App) -> Entity<Store> {
    if let Some(h) = cx.try_global::<Handle>() { return h.0.clone(); }
    let e = cx.new(|_| Store::default());
    cx.set_global(Handle(e.clone()));
    e
}
pub fn upd<R>(cx: &mut App, f: impl FnOnce(&mut Store, &mut Context<Store>) -> R) -> R { let e = ent(cx); e.update(cx, f) }
pub fn read<R>(cx: &mut App, f: impl FnOnce(&Store) -> R) -> R { let e = ent(cx); f(e.read(cx)) }

// ─── What the rest of the area reads, with no App at hand ───

/// The rail's: is there an Inbox, and how much of it is new.
#[derive(Clone, Copy)]
pub struct Count { pub supported: bool, pub unread: i64 }
thread_local! {
    static COUNT: Cell<Count> = const { Cell::new(Count { supported: true, unread: 0 }) };
    static PROPS: RefCell<Value> = const { RefCell::new(Value::Null) };
}
pub fn with<R>(f: impl FnOnce(Count) -> R) -> R { f(COUNT.with(|c| c.get())) }
/// The driver's.
pub fn props() -> Value { PROPS.with(|p| p.borrow().clone()) }

impl Store {
    /// Changed: its parts are told, the rail and the driver with them.
    fn tell(&self, what: Told, cx: &mut Context<Self>) {
        let c = Count { supported: self.supported, unread: self.unread };
        COUNT.with(|x| x.set(c));
        cx.defer(move |cx| if crundi_shell::try_stores(cx).is_some() { crundi_shell::set_inbox_badge(cx, c.supported, c.unread) });
        if crundi_core::driver::port().is_some() { let p = self.props(); PROPS.with(|x| *x.borrow_mut() = p); }
        cx.emit(what);
    }

    fn props(&self) -> Value {
        let t = self.talk.as_ref();
        json!({
            "supported": self.supported, "state": if self.loaded || !self.supported { "ok" } else if self.error.is_some() { "error" } else { "loading" }, "unread": self.unread, "beside": self.beside, "active": self.active,
            "error": self.error.as_ref().map(why), "talkError": t.and_then(|t| t.error.as_ref()).map(why),
            "threads": self.threads.iter().map(|t| json!({ "key": t.key, "title": t.title, "unread": t.unread, "last": t.last, "count": t.count })).collect::<Vec<_>>(),
            "open": t.map(|t| t.key.clone()).unwrap_or_default(), "more": t.is_some_and(|t| t.more), "got": t.is_some_and(|t| t.got), "mark": t.map(|t| t.mark.clone()),
            "items": t.map(|t| t.msgs.iter().map(|m| json!({ "id": m.id, "title": m.title, "kind": m.kind, "media": m.files.len(), "fresh": t.fresh.contains(&m.id) })).collect::<Vec<_>>()).unwrap_or_default(),
            "following": t.map(|t| t.list.is_following_tail()), "pics": self.pics.values().filter(|p| matches!(p, Pic::Here(_))).count(),
        })
    }

    pub fn thread(&self, key: &str) -> Option<&Rc<Thread>> { self.threads.iter().find(|t| t.key == key) }
    /// The conversation that is open, of the list.
    pub fn open(&self) -> Option<&Rc<Thread>> { self.talk.as_ref().and_then(|t| self.thread(&t.key)) }
    /// One looks at the open conversation, and it is there.
    fn seen(&self) -> bool { self.shown && self.active && !kit::hidden() && !kit::window_locked() && self.talk.as_ref().is_some_and(|t| t.got && !t.seeking) }
}

fn why(e: &w::LoadError) -> String { match e { w::LoadError::Missing => "missing".into(), w::LoadError::Said(s) => s.to_string() } }

// ─── Asking ───

/// Work with the server, then `done` with what it meant: `ok: false` is a refusal. An ended sign-in signs out.
fn go(cx: &mut App, work: impl FnOnce(&Api) -> ApiResult + Send + 'static, done: impl FnOnce(Result<Value, ApiError>, &mut App) + 'static) {
    let Some(api) = crundi_shell::api(cx) else { return };
    crundi_shell::run(cx, move || work(&api), move |r, cx| match r {
        Err(ApiError::SignedOut) => { let s = crundi_shell::stores(cx); s.session.update(cx, |s, cx| s.sign_out("Your sign-in ended. Sign in again.", cx)); }
        Ok(v) if v["ok"].as_bool() == Some(false) => done(Err(ApiError::Status(400, kit::s(&v, "error"))), cx),
        r => done(r, cx),
    });
}

/// Why it did not come.
fn failure(e: ApiError) -> w::LoadError { match e { ApiError::Status(code, m) => w::LoadError::of(code, &m), e => w::LoadError::Said(e.to_string().into()) } }
fn reason(e: ApiError) -> String { match failure(e) { w::LoadError::Missing => "this server does not support it".into(), w::LoadError::Said(s) => s.into() } }
fn say(cx: &mut App, text: String) { crundi_shell::toast(cx, text, w::Toast::Error); }

/// The conversations and the count; `then` hears why they did not come.
pub fn load_then(cx: &mut App, then: impl FnOnce(Option<String>, &mut App) + 'static) {
    let n = upd(cx, |s, _| { s.loads += 1; s.loads });
    go(cx, |api| api.get("/api/inbox/threads"), move |r, cx| {
        let bad = upd(cx, |s, cx| if s.loads == n { s.threads_came(r, cx) } else { None });
        then(bad, cx);
        look(cx);
    });
}
pub fn load_now(cx: &mut App) { load_then(cx, |_, _| {}); }

impl Store {
    fn threads_came(&mut self, r: Result<Value, ApiError>, cx: &mut Context<Self>) -> Option<String> {
        let (what, bad) = self.take_threads(r);
        self.keys.retain(|k, _| self.threads.iter().any(|t| t.key == *k));
        for t in &self.threads { self.keys.entry(t.key.clone()).or_insert_with(|| cx.focus_handle()); }
        if self.talk.is_none() { self.drop_pictures(cx); }
        if what != Told(0) { self.tell(what, cx); }
        bad
    }

    /// The answer taken in: which parts it changed, and why it did not come.
    pub(super) fn take_threads(&mut self, r: Result<Value, ApiError>) -> (Told, Option<String>) {
        match r {
            Ok(v) => {
                let threads: Vec<Rc<Thread>> = v["threads"].as_array().into_iter().flatten().map(|t| Rc::new(Thread::of(t))).collect();
                let unread = kit::n(&v, "unread") as i64;
                let mut what = 0;
                if !self.supported || !self.loaded || self.error.is_some() { what |= Told::ALL.0; }
                if self.unread != unread { what |= Told::BAR.0; }
                if self.threads != threads {
                    what |= Told::LIST.0;
                    let open = |l: &[Rc<Thread>], key: &str| l.iter().find(|t| t.key == key).cloned();
                    // The open one's head has its name and whether something in it is new; the rest of the list is not its.
                    if let Some(key) = self.talk.as_ref().map(|t| t.key.clone()) {
                        match (open(&self.threads, &key), open(&threads, &key)) {
                            (_, None) => { self.talk = None; what |= Told::ALL.0; }
                            (Some(a), Some(b)) if (&a.title, &a.subtitle, a.unread > 0, &a.chat) == (&b.title, &b.subtitle, b.unread > 0, &b.chat) => {}
                            _ => what |= Told::TALK.0,
                        }
                    } else if self.threads.is_empty() != threads.is_empty() { what |= Told::TALK.0; }
                }
                (self.supported, self.loaded, self.error, self.unread) = (true, true, None, unread);
                self.threads = threads;
                (Told(what), None)
            }
            // An older server, or one who is not the owner: there is no Inbox, and nothing is said of it.
            Err(ApiError::Status(403, _)) => (self.none(), None),
            Err(e) => match failure(e) {
                w::LoadError::Missing => (self.none(), None),
                w::LoadError::Said(s) => {
                    let new = !self.loaded && self.error != Some(w::LoadError::Said(s.clone()));
                    if new { self.error = Some(w::LoadError::Said(s.clone())); }
                    (if new { Told::ALL } else { Told(0) }, Some(s.into()))
                }
            },
        }
    }
    fn none(&mut self) -> Told { if std::mem::replace(&mut self.supported, false) { Told::ALL } else { Told(0) } }
}

/// The open conversation: its newest page, or the one before the oldest shown.
fn load_talk(older: bool, cx: &mut App, then: impl FnOnce(&mut App) + 'static) {
    let ask = upd(cx, |s, cx| {
        s.turns += 1;
        let turn = s.turns;
        let t = s.talk.as_mut()?;
        if older && t.older { return None; }
        if older { t.older = true; } else { t.turn = turn; }
        let ask = (t.key.clone(), t.id, t.turn, t.msgs.last().filter(|_| older).map(|m| m.id.clone()));
        if older { s.tell(Told::TALK, cx); }
        Some(ask)
    });
    let Some((key, id, turn, before)) = ask else { return };
    go(cx, move |api| api.get(&format!("/api/inbox?limit={PAGE}&thread={}{}", kit::enc(&key), before.map(|b| format!("&before={}", kit::enc(&b))).unwrap_or_default())), move |r, cx| {
        let mine = upd(cx, |s, _| s.talk.as_ref().is_some_and(|t| t.id == id && (older || t.turn == turn)));
        if !mine { return; }
        let bad = upd(cx, |s, cx| { let (what, bad) = s.take_page(older, r); if what != Told(0) { s.tell(what, cx); } bad });
        if let Some(bad) = bad.filter(|_| older) { say(cx, format!("Could not load older messages: {bad}")); }
        then(cx);
    });
}

/// The newest page laid over what is there: the older pages stay, unless what
/// lies between was missed. And whether there is more before it, where the page says so.
fn merged(had: &[Rc<Msg>], page: Vec<Rc<Msg>>) -> (Vec<Rc<Msg>>, Option<bool>) {
    let full = page.len() >= PAGE;
    let at = page.last().filter(|_| full).and_then(|end| had.iter().position(|m| m.id == end.id));
    let rest = at.map(|i| &had[i + 1..]).unwrap_or_default();
    let more = rest.is_empty().then_some(full);
    let mut all = page;
    all.extend(rest.iter().cloned());
    (all, more)
}

/// The common head and tail of two lists: the range of `old` that changed,
/// and how many rows of `new` replace it (None: nothing changed).
pub fn changed<R: PartialEq>(old: &[R], new: &[R]) -> Option<(Range<usize>, usize)> {
    let pre = old.iter().zip(new).take_while(|(a, b)| a == b).count();
    if pre == old.len() && pre == new.len() { return None; }
    let max = old.len().min(new.len()) - pre;
    let suf = old.iter().rev().zip(new.iter().rev()).take(max).take_while(|(a, b)| a == b).count();
    Some((pre..old.len() - suf, new.len() - suf - pre))
}

impl Talk {
    pub(super) fn new(key: &str, mark: &str, id: u64) -> Talk {
        let list = ListState::new(0, ListAlignment::Top, super::sizes::OVERDRAW);
        list.set_follow_mode(FollowMode::Tail);
        Talk { key: key.into(), id, turn: 0, msgs: vec![], rows: vec![], list, settle: None, guessed: (0, px(0.)), got: false, error: None, more: false, older: false, fresh: HashSet::new(), mark: mark.into(), seeking: !mark.is_empty(), owed: false }
    }
    fn row_of(&self, id: &str) -> Option<usize> { self.rows.iter().position(|r| matches!(r, Row::Msg(m) if m.id == id)) }

    /// The rows as the messages now are; only those that changed are laid out anew. False: none did.
    fn sync(&mut self) -> bool {
        let rows: Vec<Row> = self.more.then_some(Row::Older).into_iter().chain(self.msgs.iter().rev().cloned().map(Row::Msg)).collect();
        let Some((range, n)) = changed(&self.rows, &rows) else { return false };
        self.list.splice(range, n);
        self.rows = rows;
        true
    }

    /// Older ones come in over the first one there is: that one stays where it is.
    fn keep_place(&mut self, change: impl FnOnce(&mut Self)) {
        let first = self.rows.iter().position(|r| matches!(r, Row::Msg(_)));
        let was = first.and_then(|i| { let Row::Msg(m) = &self.rows[i] else { return None }; Some((m.id.clone(), self.list.bounds_for_item(i)?.top() - self.list.viewport_bounds().top())) });
        // (Under them, the list keeps its place by itself.)
        let at_top = first.is_some_and(|i| self.list.logical_scroll_top().item_ix <= i);
        change(self);
        let Some((id, top)) = was.filter(|_| at_top) else { return };
        if let Some(i) = self.row_of(&id) { self.list.scroll_to(ListOffset { item_ix: i, offset_in_item: px(0.) }); self.settle = Some(Settle::At(i, top)); }
    }

    /// The rows were laid out: what is still to be put in its place moves there. True when it is to be drawn once more.
    pub fn settle(&mut self) -> bool {
        let moved = self.place();
        // Those not drawn yet have a height too, for the thumb and a long scroll (the list forgets it at another width).
        let now = (self.rows.len(), self.list.viewport_bounds().size.width);
        if self.guessed == now { return moved; }
        self.guessed = now;
        self.list.clone().with_uniform_item_height(super::sizes::MSG_H);
        true
    }
    fn place(&mut self) -> bool {
        let (i, to) = match &self.settle { None => return false, Some(Settle::At(i, top)) => (*i, Some(*top)), Some(Settle::Middle(i)) => (*i, None) };
        let (Some(b), v) = (self.list.bounds_for_item(i), self.list.viewport_bounds()) else { return false };
        self.settle = None;
        let to = to.unwrap_or_else(|| ((v.size.height - b.size.height) / 2.).max(px(0.)));
        let by = b.top() - v.top() - to;
        if by.abs() < px(1.) { return false; }
        self.list.scroll_by(by);
        true
    }
}

impl Store {
    /// The open conversation's page taken in: as `take_threads`.
    pub(super) fn take_page(&mut self, older: bool, r: Result<Value, ApiError>) -> (Told, Option<String>) {
        let Some(t) = self.talk.as_mut() else { return (Told(0), None) };
        if older { t.older = false; }
        match r {
            Ok(v) => {
                let page: Vec<Rc<Msg>> = v["items"].as_array().into_iter().flatten().map(|m| Rc::new(Msg::of(m))).collect();
                let new = page.iter().filter(|m| !m.read).fold(false, |n, m| t.fresh.insert(m.id.clone()) || n);
                let first = !std::mem::replace(&mut t.got, true);
                let failed = t.error.take().is_some();
                let mut moved = false;
                if older {
                    t.more = page.len() >= PAGE;
                    t.keep_place(|t| { t.msgs.extend(page); moved = t.sync(); });
                } else {
                    let (all, more) = merged(&t.msgs, page);
                    t.msgs = all;
                    if let Some(m) = more { t.more = m; }
                    moved = t.sync();
                }
                (if older || new || first || failed || moved { Told::TALK } else { Told(0) }, None)
            }
            Err(e) => {
                let e = failure(e);
                let said = match &e { w::LoadError::Missing => "the server did not answer".to_string(), w::LoadError::Said(s) => s.to_string() };
                if !t.got { t.error = Some(w::LoadError::Said(said.clone().into())); t.seeking = false; }
                (Told::TALK, Some(said))
            }
        }
    }

    /// No conversation is open. Its pictures go with it.
    fn shut(&mut self, cx: &mut Context<Self>) {
        self.talk = None;
        self.drop_pictures(cx);
    }
    fn drop_pictures(&mut self, cx: &mut Context<Self>) {
        if self.pics.is_empty() { return; }
        let gone: Vec<_> = self.pics.drain().filter_map(|(_, p)| if let Pic::Here(i) = p { Some(i) } else { None }).collect();
        cx.defer(move |cx| for i in gone { cx.drop_image(i, None); });
    }
}

// ─── Opening and reading ───

/// A conversation, at its newest message, or at the one a link named.
pub fn open_talk(key: &str, mark: &str, cx: &mut App) {
    upd(cx, |s, cx| {
        s.shut(cx);
        s.turns += 1;
        (s.talk, s.last) = (Some(Talk::new(key, mark, s.turns)), key.into());
        s.tell(Told::ALL, cx);
    });
    load_talk(false, cx, |cx| back(0, cx));
}

/// Pages before it, until the message looked for is there.
fn back(pages: usize, cx: &mut App) {
    let on = read(cx, |s| s.talk.as_ref().is_some_and(|t| t.seeking && t.got && t.more && t.row_of(&t.mark).is_none()));
    if on && pages < BACK { return load_talk(true, cx, move |cx| back(pages + 1, cx)); }
    upd(cx, |s, cx| if s.found() { s.tell(Told::TALK, cx) });
    look(cx);
}

impl Store {
    /// It stands where it was to open, and what is new in it is owed a look. True: it was looking for a message until now.
    pub(super) fn found(&mut self) -> bool {
        let unread = self.open().is_some_and(|t| t.unread > 0);
        let Some(t) = &mut self.talk else { return false };
        t.owed = unread && t.got;
        let sought = std::mem::replace(&mut t.seeking, false);
        if sought {
            match t.row_of(&t.mark) {
                Some(i) => { t.list.scroll_to(ListOffset { item_ix: i, offset_in_item: px(0.) }); t.settle = Some(Settle::Middle(i)); }
                None => t.list.set_follow_mode(FollowMode::Tail),
            }
        }
        sought
    }

    /// The conversation that is read now, as one looks at it and it is owed that.
    pub(super) fn looked(&mut self) -> Option<String> {
        if !self.seen() { return None; }
        let t = self.talk.as_mut().filter(|t| t.owed)?;
        t.owed = false;
        let key = t.key.clone();
        if let Some(t) = self.threads.iter_mut().find(|t| t.key == key && t.unread > 0) { *t = Rc::new(Thread { unread: 0, ..(**t).clone() }); }
        Some(key)
    }
}

/// What is owed is read, if one looks at it now.
pub fn look(cx: &mut App) {
    let key = upd(cx, |s, cx| { let key = s.looked(); if key.is_some() { s.tell(Told::LIST | Told::TALK, cx); } key });
    if let Some(key) = key { post(cx, "read", json!({ "thread": key }), |_, _| {}); }
}

/// Older messages than those shown.
pub fn older_now(cx: &mut App) {
    upd(cx, |s, _| if let Some(t) = &s.talk { t.list.pause_following_tail(); });
    load_talk(true, cx, |_| {});
}

/// One screen at a time: from a conversation to the list. False when none was open.
pub fn back_to_list(cx: &mut App) -> bool { upd(cx, |s, cx| { if s.talk.is_none() { return false; } s.shut(cx); s.tell(Told::ALL, cx); true }) }

/// The bar's button: what is shown stays, and it says when it failed.
pub fn refresh(cx: &mut App) {
    if upd(cx, |s, cx| { let was = std::mem::replace(&mut s.refreshing, true); if !was { s.tell(Told::BAR, cx); } was }) { return; }
    if read(cx, |s| s.talk.as_ref().is_some_and(|t| t.got)) { load_talk(false, cx, |_| {}); }
    load_then(cx, |bad, cx| {
        let loaded = upd(cx, |s, cx| { s.refreshing = false; s.tell(Told::BAR, cx); s.loaded });
        if let Some(bad) = bad.filter(|_| loaded) { say(cx, format!("Could not refresh the inbox: {bad}")); }
    });
}

/// The tab came in front: the conversations and the open one again, and what came into it is read.
pub fn come_in(cx: &mut App) {
    load_then(cx, |_, cx| upd(cx, |s, _| { let unread = s.open().is_some_and(|t| t.unread > 0); if let Some(t) = &mut s.talk { t.owed |= unread; } }));
    if read(cx, |s| s.talk.as_ref().is_some_and(|t| t.got)) { load_talk(false, cx, look); }
}

/// The tab is in front or not; the window is the one one works in or not.
pub fn on_show(on: bool, cx: &mut App) { if !upd(cx, |s, _| std::mem::replace(&mut s.shown, on)) && on { come_in(cx); } }
pub fn on_active(on: bool, cx: &mut App) { upd(cx, |s, cx| if std::mem::replace(&mut s.active, on) != on { s.tell(Told(0), cx); }); look(cx); }
pub fn on_shape(beside: bool, cx: &mut App) { upd(cx, |s, cx| if std::mem::replace(&mut s.beside, beside) != beside { s.tell(Told::ALL, cx); }); }

/// Something came at a message's own address: its conversation, at it.
pub fn open_message(id: &str, cx: &mut App) {
    let id = id.to_string();
    go(cx, move |api| api.get(&format!("/api/inbox/{}", kit::enc(&id))), |r, cx| match r {
        Ok(v) if v["item"].is_object() => {
            let (key, id) = (kit::s(&v["item"], "thread"), kit::s(&v["item"], "id"));
            if read(cx, |s| s.thread(&key).is_some()) { open_talk(&key, &id, cx) } else { load_then(cx, move |_, cx| open_talk(&key, &id, cx)) }
        }
        Ok(_) | Err(ApiError::Status(404, _)) => crundi_shell::toast(cx, "That message is no longer in the inbox", w::Toast::Info),
        // It stays on the list.
        Err(_) => {}
    });
}

// ─── The server's events ───

/// What a burst of events was about.
#[derive(Default, Debug, PartialEq)]
pub(super) struct Gathered { pub unread: Option<i64>, pub threads: HashSet<String>, pub came: HashSet<String>, pub any: bool }

impl Gathered {
    pub fn add(&mut self, v: &Value) {
        if v["unread"].is_number() { self.unread = Some(kit::n(v, "unread") as i64); }
        let of = kit::s(&v["item"], "thread");
        let key = Some(kit::s(v, "thread")).filter(|k| !k.is_empty()).unwrap_or_else(|| of.clone());
        if key.is_empty() { self.any = true; } else { self.threads.insert(key); }
        if !of.is_empty() { self.came.insert(of); }
    }
}

/// The count at once; the rest when the burst is over.
fn heard(vs: Vec<Value>, cx: &mut App) {
    upd(cx, |s, cx| {
        for v in &vs { s.told.add(v); }
        if let Some(n) = s.told.unread.take().filter(|n| *n != s.unread) { s.unread = n; s.tell(Told::BAR, cx); }
        s.gather = Some(cx.spawn(async move |_, cx| { cx.background_executor().timer(GATHER).await; let _ = cx.update(burst_over); }));
    });
}

fn burst_over(cx: &mut App) {
    let (told, open, shown) = upd(cx, |s, _| (std::mem::take(&mut s.told), s.talk.as_ref().filter(|t| t.got).map(|t| t.key.clone()), s.shown));
    if let Some(key) = open.filter(|k| shown && (told.any || told.threads.contains(k))) {
        let came = told.came.contains(&key);
        return load_talk(false, cx, move |cx| {
            upd(cx, |s, _| if let Some(t) = s.talk.as_mut().filter(|t| came && t.key == key) { t.owed = true; });
            if came && read(cx, |s| s.seen()) { look(cx) } else { load_now(cx) }
        });
    }
    load_now(cx);
}

// ─── Changing ───

/// A change: the count it left, then `done` with why it was refused; the list again when it worked.
fn post(cx: &mut App, what: &'static str, body: Value, done: impl FnOnce(Option<String>, &mut App) + 'static) {
    go(cx, move |api| api.post(&format!("/api/inbox/{what}"), &body), move |r, cx| {
        let bad = match r {
            Ok(v) => { if v["unread"].is_number() { let n = kit::n(&v, "unread") as i64; upd(cx, |s, cx| if s.unread != n { s.unread = n; s.tell(Told::BAR, cx); }); } None }
            Err(e) => Some(reason(e)),
        };
        done(bad, cx);
        load_now(cx);
    });
}

pub fn read_all(cx: &mut App) {
    upd(cx, |s, cx| {
        s.unread = 0;
        for t in &mut s.threads { if t.unread > 0 { *t = Rc::new(Thread { unread: 0, ..(**t).clone() }); } }
        s.tell(Told::BAR | Told::LIST | Told::TALK, cx);
    });
    post(cx, "read", json!({ "all": true }), |bad, cx| if let Some(e) = bad { say(cx, format!("Could not mark them read: {e}")); });
}
pub fn read_thread(key: &str, cx: &mut App) { post(cx, "read", json!({ "thread": key }), |bad, cx| if let Some(e) = bad { say(cx, format!("Could not mark it read: {e}")); }); }

/// Asked first, by both; the question waits while it runs, and stays with the reason when it is refused.
fn ask(title: &str, intro: String, body: Value, gone: impl Fn(&mut Store, &mut Context<Store>) + Clone + 'static, window: &mut Window, cx: &mut App) {
    let f = w::Form { title: title.to_string().into(), intro: intro.into(), ok: "Delete".into(), danger: true, ..Default::default() };
    w::form(window, cx, f, move |_, reply, _, cx| {
        let gone = gone.clone();
        post(cx, "delete", body.clone(), move |bad, cx| match bad {
            Some(e) => reply.refused(e, None, cx),
            None => {
                upd(cx, |s, cx| gone(s, cx));
                cx.defer(move |cx| if let Some(h) = cx.active_window().or_else(|| cx.windows().first().copied()) { let _ = h.update(cx, |_, window, cx| reply.done(window, cx)); });
            }
        });
    }, |_, _, _| {});
}

pub fn ask_delete_thread(key: &str, window: &mut Window, cx: &mut App) {
    let Some(n) = read(cx, |s| s.thread(key).map(|t| t.count)) else { return };
    let intro = if n == 1 { "Its one message leaves the inbox, with any pictures and files.".to_string() } else { format!("All {n} messages in it leave the inbox, with their pictures and files.") };
    let k = key.to_string();
    ask("Delete this conversation?", intro, json!({ "thread": key }), move |s, cx| if s.talk.as_ref().is_some_and(|t| t.key == k) { s.shut(cx); s.tell(Told::ALL, cx); }, window, cx);
}

pub fn ask_delete_message(id: &str, window: &mut Window, cx: &mut App) {
    let Some(files) = read(cx, |s| s.talk.as_ref().and_then(|t| t.msgs.iter().find(|m| m.id == id).map(|m| !m.files.is_empty()))) else { return };
    let i = id.to_string();
    ask("Delete this message?", if files { "It leaves the inbox, with what is attached." } else { "It leaves the inbox." }.into(), json!({ "ids": [id] }), move |s, cx| if let Some(t) = &mut s.talk { t.msgs.retain(|m| m.id != i); t.sync(); s.tell(Told::TALK, cx); }, window, cx);
}

// ─── Where it leads ───

/// A chat's pane, or its project with a word when it is gone.
pub fn to_chat(id: &str, project: &str) {
    if kit::get().terminals.iter().any(|t| kit::s(t, "id") == id && kit::s(t, "status") != "exited") {
        crate::go_to_chat(id);
        let key = format!("live:{id}");
        kit::on_app(move |_, cx| if let Some(wb) = crundi_workbench::workbench(cx) { wb.update(cx, |w, cx| { w.place(&key, cx); w.focus_key(&key, cx); }); });
        return;
    }
    if !project.is_empty() { kit::select_project(project); }
    kit::show_tab("workbench");
    kit::toast("That chat is not open any more");
}

/// A run in Factories, by the same act as a press there (it has no function of its own for others); anything else in the browser.
pub fn to_link(link: &str, window: &mut Window, cx: &mut App) {
    if let Some(run) = link.strip_prefix("/factories/run/").map(|r| r.trim_end_matches('/')).filter(|r| !r.is_empty() && r.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')) {
        let st = crundi_shell::stores(cx);
        crundi_planning::factories::test_ui(&st, "factories-act", &["open-run".into(), run.into()], window, cx);
        return;
    }
    let base = crundi_shell::api(cx).map(|a| a.base().trim_end_matches('/').to_string()).unwrap_or_default();
    to_web(&if link.starts_with('/') { format!("{base}{link}") } else { link.to_string() }, cx);
}

/// A link in the words: the web and mail alone.
pub fn to_web(url: &str, cx: &mut App) {
    if crundi_shell::jump::open_link(url, cx) { return; }
    if !["http://", "https://", "mailto:"].iter().any(|p| url.starts_with(p)) { return; }
    if let Err(e) = crundi_shell::session::open_url(url) { say(cx, format!("Could not open the link: {e}")); }
}

// ─── Pictures and files ───

/// A picture that is drawn, and not asked for yet.
pub fn want(url: &str, cx: &mut App) {
    let new = upd(cx, |s, _| s.talk.is_some() && !s.pics.contains_key(url) && s.pics.insert(url.into(), Pic::Wait).is_none());
    if !new { return; }
    let Some(api) = crundi_shell::api(cx) else { return };
    let (from, url) = (url.to_string(), url.to_string());
    crundi_shell::run(cx, move || match api.get_bytes(&from) { Ok((200, b)) => picture(&b), _ => None }, move |img, cx| upd(cx, |s, cx| {
        // The conversation it is of may be left by now.
        let Some(p) = s.pics.get_mut(&url) else { return };
        *p = img.map(Pic::Here).unwrap_or(Pic::Not);
        if let Some(t) = &s.talk { for (i, r) in t.rows.iter().enumerate() { if matches!(r, Row::Msg(m) if m.files.iter().any(|f| f.url == url)) { t.list.remeasure_items(i..i + 1); } } }
        s.tell(Told::TALK, cx);
    }));
}

/// Its first frame, the right way up.
fn picture(b: &[u8]) -> Option<Arc<RenderImage>> {
    use image::{DynamicImage, ImageDecoder, ImageReader};
    let mut d = ImageReader::new(std::io::Cursor::new(b)).with_guessed_format().ok()?.into_decoder().ok()?;
    let turn = d.orientation().ok();
    let mut i = DynamicImage::from_decoder(d).ok()?;
    if let Some(t) = turn { i.apply_orientation(t); }
    if i.width().max(i.height()) > PIC_SIDE { i = i.thumbnail(PIC_SIDE, PIC_SIDE); }
    let mut i = i.to_rgba8();
    // GPUI's are BGRA.
    for px in i.chunks_exact_mut(4) { px.swap(0, 2); }
    Some(Arc::new(RenderImage::new([image::Frame::new(i)])))
}

/// The picture in the viewer, with Download.
pub fn view(f: &File, cx: &mut App) {
    use crundi_shell::viewer::{self, Item, Kind};
    let ext = f.name.rsplit_once('.').map(|(_, e)| e.to_lowercase()).unwrap_or_default();
    let of = f.clone();
    viewer::open(vec![Item { key: f.url.clone().into(), kind: Kind::Picture, name: f.name.clone().into(), ext: ext.clone().into(), size: (f.size > 0).then_some(f.size), linked: None, load: Some(viewer::from_server(f.url.clone(), ext)), url: None,
        save: Some(w::act(move |_, cx| save(&of, cx))) }], 0, None, cx);
}

/// A name for the disk: its own, no folder in it.
pub(super) fn on_disk(name: &str) -> String {
    let n: String = name.rsplit(['/', '\\']).next().unwrap_or_default().chars().filter(|c| !c.is_control() && !"<>:\"|?*".contains(*c)).collect();
    if n.trim_matches(['.', ' ']).is_empty() { "file".into() } else { n }
}

/// Into Downloads, never over another file.
pub fn save(f: &File, cx: &mut App) {
    let Some(api) = crundi_shell::api(cx) else { return };
    let (url, name) = (format!("{}{}download=1", f.url, if f.url.contains('?') { '&' } else { '?' }), on_disk(&f.name));
    crundi_shell::run(cx, move || -> Result<std::path::PathBuf, String> {
        let bytes = match api.get_bytes(&url) { Ok((200, b)) => b, Ok((code, _)) => return Err(format!("the server answered {code}")), Err(e) => return Err(e.to_string()) };
        let to = crundi_core::driver::take_pick().unwrap_or_else(|| {
            let dir = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(|h| std::path::PathBuf::from(h).join("Downloads")).unwrap_or_else(std::env::temp_dir);
            let _ = std::fs::create_dir_all(&dir);
            (0..).map(|n| dir.join(if n == 0 { name.clone() } else { format!("{n}-{name}") })).find(|p| !p.exists()).unwrap_or_else(|| dir.join(&name))
        });
        std::fs::write(&to, bytes).map(|_| to).map_err(|e| e.to_string())
    }, |r, cx| match r {
        Ok(p) => crundi_shell::toast(cx, format!("Saved to {}", p.display()), w::Toast::Success),
        Err(e) => say(cx, format!("Download failed: {e}")),
    });
}

// ─── The rest of the area's ───

/// Signed out: nothing of that server stays.
pub fn forget(cx: &mut App) {
    upd(cx, |s, cx| {
        s.shut(cx);
        *s = Store { shown: s.shown, active: s.active, beside: s.beside, loads: s.loads + 1, turns: s.turns + 1, ..Default::default() };
        s.tell(Told::ALL, cx);
    });
}

// (lib.rs's words for it: it has no App at hand, so each runs at the next pump.)
fn soon(f: impl FnOnce(&mut Window, &mut App) + 'static) { kit::on_app(f); }
pub fn load() { soon(|_, cx| load_now(cx)); }
pub fn events(vs: &[&Value]) { if !vs.is_empty() { let vs: Vec<Value> = vs.iter().map(|v| (*v).clone()).collect(); soon(move |_, cx| heard(vs, cx)); } }
pub fn signed_out() { soon(|_, cx| forget(cx)); }
/// The rail's: the page, or all of it again when it is there already.
pub fn open_page() { if kit::get().tab == "inbox" { soon(|_, cx| come_in(cx)); } else { kit::show_tab("inbox"); } }
/// A conversation by its key; or a message by its own address, "#inbox/<id>" (the link the server puts in a notice).
pub fn open_thread(key: &str) { let k = key.to_string(); soon(move |_, cx| match k.trim_start_matches('/').strip_prefix("#inbox/") { Some(id) => open_message(id, cx), None => open_talk(&k, "", cx) }); }
pub fn mark_all() { soon(|_, cx| read_all(cx)); }
pub fn mark_read() { soon(|_, cx| if let Some(k) = open_key(cx) { read_thread(&k, cx) }); }
pub fn delete_thread() { soon(|window, cx| if let Some(k) = open_key(cx) { ask_delete_thread(&k, window, cx) }); }
pub fn delete_item(id: &str) { let id = id.to_string(); soon(move |window, cx| ask_delete_message(&id, window, cx)); }
pub fn open_chat() { soon(|_, cx| if let Some(t) = read(cx, |s| s.open().cloned()) { to_chat(&t.chat, &t.project) }); }
fn open_key(cx: &mut App) -> Option<String> { read(cx, |s| s.talk.as_ref().map(|t| t.key.clone())) }

/// A row's time, and a message's.
pub fn day(at: i64) -> String { text::when(&chrono::Local, at, now(), When::Day) }
pub fn full(at: i64) -> String { text::when(&chrono::Local, at, now(), When::Full) }
fn now() -> i64 { chrono::Utc::now().timestamp_millis() }
