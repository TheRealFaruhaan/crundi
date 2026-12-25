use super::{message::kind, store::*, threads::badge};
use crundi_core::api::ApiError;
use crundi_widgets as w;
use serde_json::{json, Value};

fn thread(key: &str, unread: i64) -> Value { json!({ "key": key, "kind": "chat", "title": "Seed", "subtitle": "Harbour", "project": "harbour", "chatId": "c1", "count": 3, "unread": unread, "last": { "title": "**Done** at last", "at": 5 } }) }
fn msg(id: usize) -> Value { json!({ "id": format!("m{id}"), "title": format!("Message {id}"), "at": id, "read": true }) }
/// Messages `from` down to `to`, the newest first.
fn page(from: usize, to: usize) -> Value { json!({ "ok": true, "items": (to..=from).rev().map(msg).collect::<Vec<_>>() }) }
/// The list came, with one conversation; and it is open.
fn opened(unread: i64) -> Store {
    let mut s = Store::default();
    s.take_threads(Ok(json!({ "threads": [thread("chat:c1", unread)], "unread": unread })));
    s.talk = Some(Talk::new("chat:c1", "", 1));
    s
}
fn shown(s: &Store) -> Vec<String> { s.talk.as_ref().unwrap().rows.iter().map(|r| match r { Row::Older => "older".into(), Row::Msg(m) => m.id.clone() }).collect() }
const NOBODY: Told = Told(0);

#[test]
fn only_what_changed_is_spliced() {
    assert_eq!(changed(&[1, 2, 3], &[1, 2, 3]), None);
    assert_eq!(changed::<i32>(&[], &[]), None);
    assert_eq!(changed(&[1, 2, 3], &[1, 9, 3]), Some((1..2, 1)));
    assert_eq!(changed(&[1, 2, 3], &[1, 2, 3, 4]), Some((3..3, 1)));
    assert_eq!(changed(&[1, 2, 3], &[0, 1, 2, 3]), Some((0..0, 1)));
    assert_eq!(changed(&[1, 2, 3], &[1, 3]), Some((1..2, 0)));
    assert_eq!(changed(&[1, 1], &[1, 1, 1]), Some((2..2, 1)));
    assert_eq!(changed(&[1, 2], &[]), Some((0..2, 0)));
    assert_eq!(changed(&[], &[5]), Some((0..0, 1)));
}

#[test]
fn words_of_the_list() {
    assert_eq!((badge(99), badge(120)), ("99".into(), "99+".into()));
    assert_eq!((kind("schedule").1, kind("weird").1), ("Scheduled job", "Message"));
    let t = Thread::of(&thread("chat:c1", 2));
    assert_eq!((t.last.as_str(), t.unread, t.is_chat()), ("Done at last", 2, true));
    let f = |mime: &str, url: &str| File { mime: mime.into(), url: url.into(), ..Default::default() }.is_picture();
    assert!(f("image/webp", "/x") && !f("image/svg+xml", "/x") && !f("image/png", ""));
}

#[test]
fn a_message_leads_where_its_conversation_does_not() {
    let of = |link: &str| Msg::of(&json!({ "id": "m", "link": link }));
    let (chat, project) = (Thread::of(&thread("chat:c1", 0)), Thread { kind: "project".into(), ..Default::default() });
    assert_eq!(of("").leads(&project), None);
    assert_eq!(of("/chat/c1").leads(&chat), None);
    assert_eq!(of("/chat/c1/").leads(&project), Some(Leads::Chat("c1".into())));
    assert_eq!(of("/factories/run/r1").leads(&chat), Some(Leads::Link("/factories/run/r1".into())));
}

#[test]
fn a_file_has_a_name_of_its_own() {
    assert_eq!(on_disk("report 1.pdf"), "report 1.pdf");
    assert_eq!(on_disk("../../etc/pass:wd"), "passwd");
    assert_eq!((on_disk(".."), on_disk("a\\")), ("file".to_string(), "file".to_string()));
}

#[test]
fn a_burst_is_one() {
    let mut g = Gathered::default();
    for v in [json!({ "unread": 3, "item": { "thread": "chat:x" } }), json!({ "unread": 4, "thread": "chat:y" })] { g.add(&v); }
    assert_eq!((g.unread, g.threads.len(), g.came.contains("chat:x"), g.came.contains("chat:y"), g.any), (Some(4), 2, true, false, false));
    g.add(&json!({}));
    assert!(g.any);
}

#[test]
fn an_answer_that_says_the_same_tells_nobody() {
    let list = |unread: i64, last: &str| { let mut t = thread("chat:c1", unread); t["last"]["title"] = json!(last); Ok(json!({ "ok": true, "threads": [t, thread("chat:c2", 0)], "unread": unread })) };
    let mut s = Store::default();
    assert_eq!(s.take_threads(list(1, "a")), (Told::ALL, None));
    assert_eq!(s.take_threads(list(1, "a")), (NOBODY, None));
    s.talk = Some(Talk::new("chat:c1", "", 1));
    assert_eq!(s.take_page(false, Ok(page(3, 1))), (Told::TALK, None));
    assert_eq!(s.take_page(false, Ok(page(3, 1))), (NOBODY, None));
    // The last words are the list's alone; what is new is the bar's and the open one's too.
    assert_eq!(s.take_threads(list(1, "b")), (Told::LIST, None));
    assert_eq!(s.take_threads(list(0, "b")), (Told::BAR | Told::LIST | Told::TALK, None));
}

#[test]
fn a_failure_is_not_an_empty_inbox() {
    let mut s = Store::default();
    assert_eq!(s.take_threads(Err(ApiError::Status(500, "The file cannot be read".into()))), (Told::ALL, Some("The file cannot be read".into())));
    assert!(s.supported && !s.loaded && s.error == Some(w::LoadError::Said("The file cannot be read".into())));
    s.take_threads(Ok(json!({ "threads": [thread("chat:c1", 0)], "unread": 0 })));
    assert!(s.loaded && s.error.is_none());
    // What is there stays, and Refresh hears why.
    assert_eq!(s.take_threads(Err(ApiError::Status(500, "gone".into()))), (NOBODY, Some("gone".into())));
    assert!(s.error.is_none() && s.threads.len() == 1);
}

#[test]
fn who_has_no_inbox_hears_nothing() {
    for e in [ApiError::Status(403, "Owner only".into()), ApiError::Status(404, "Not found".into())] {
        let mut s = Store::default();
        assert_eq!(s.take_threads(Err(e)), (Told::ALL, None));
        assert!(!s.supported && s.error.is_none());
        s.take_threads(Ok(json!({ "threads": [], "unread": 0 })));
        assert!(s.supported);
    }
}

#[test]
fn older_pages_stay() {
    let mut s = opened(0);
    let mut take = |older, from, to| { s.take_page(older, Ok(page(from, to))); let l = shown(&s); (l.len(), l[0].clone(), l[1].clone(), l.last().unwrap().clone()) };
    let is = |n: usize, a: &str, b: &str, z: &str| (n, a.to_string(), b.to_string(), z.to_string());
    assert_eq!(take(false, 250, 151), is(101, "older", "m151", "m250"));
    assert_eq!(take(true, 150, 51), is(201, "older", "m51", "m250"));
    // Three came: the newest page now, and all that was read back.
    assert_eq!(take(false, 253, 154), is(204, "older", "m51", "m253"));
    // The oldest page: nothing is before it, and no newer one brings the button back.
    assert_eq!(take(true, 50, 1), is(253, "m1", "m2", "m253"));
    assert_eq!(take(false, 254, 155), is(254, "m1", "m2", "m254"));
    // More than a page came: what lies between is not known, so it starts anew.
    assert_eq!(take(false, 500, 401), is(101, "older", "m401", "m500"));
}

#[test]
fn it_is_read_when_one_looks_at_it() {
    let mut s = opened(2);
    s.take_page(false, Ok(page(3, 1)));
    assert!(!s.found());
    s.shown = true;
    // The window is not the one one works in.
    assert_eq!((s.looked(), s.threads[0].unread), (None, 2));
    s.active = true;
    assert_eq!((s.looked(), s.threads[0].unread), (Some("chat:c1".into()), 0));
    // The server says it is still new: it is not asked again and again.
    s.take_threads(Ok(json!({ "threads": [thread("chat:c1", 2)], "unread": 2 })));
    assert_eq!((s.looked(), s.threads[0].unread), (None, 2));
}

#[test]
fn a_message_looked_for_is_not_read_before_it_is_there() {
    let mut s = opened(1);
    s.talk = Some(Talk::new("chat:c1", "m1", 1));
    (s.shown, s.active) = (true, true);
    s.take_page(false, Ok(page(250, 151)));
    assert_eq!(s.looked(), None);
    s.take_page(true, Ok(page(150, 1)));
    assert!(s.found() && !s.found());
    assert_eq!(s.looked(), Some("chat:c1".into()));
}

#[test]
fn a_conversation_that_went_is_not_open() {
    let mut s = opened(0);
    s.take_threads(Ok(json!({ "threads": [thread("chat:c2", 0)], "unread": 0 })));
    assert!(s.talk.is_none());
}
