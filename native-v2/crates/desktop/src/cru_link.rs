//! Cru's socket brought back (design-system.md, "Cru's socket lost (every
//! client, 25 Dec)"; the web's crundi-voice.js `openLink` and `mergeTurns`):
//! the waits between tries, and the conversation read again after it was
//! away, each message once and in its place. Pure: cru.rs keeps the state.

use serde_json::Value;
use std::time::Duration;

/// The waits before each try (the web's LINK_STEPS): at once, then 1, 2, 4 and 8 s, then every 15 s.
pub const STEPS_MS: [u64; 6] = [0, 1000, 2000, 4000, 8000, 15000];
/// Up this long, the next loss starts from the first step again (LINK_STEADY_MS).
pub const STEADY: Duration = Duration::from_secs(10);
/// Not ready by then: a failed try, given up (LINK_OPEN_MS; a dead network can leave it hanging).
pub const OPEN: Duration = Duration::from_secs(15);
/// A try under way this long while lost says Offline; a blip says nothing (LINK_BLIP_MS).
pub const BLIP: Duration = Duration::from_millis(1200);
/// A socket that looks open but was silent this long is dead without knowing it, once the client's own connection is back.
pub const SILENT: Duration = Duration::from_secs(3);
/// The kid screen's line while it is lost: never a bare error (KID_LOST).
pub const KID_LOST: &str = "Hold on, I am getting ready again!";

/// The wait before try `n` (0: the first after the loss), up to a tenth
/// earlier or later (`chance` in 0..1), so many clients do not come back on
/// the same second after a restart (linkWait).
pub fn wait(n: u32, chance: f64) -> Duration {
    let step = STEPS_MS[(n as usize).min(STEPS_MS.len() - 1)] as f64;
    Duration::from_millis((step * (0.9 + 0.2 * chance.clamp(0.0, 1.0))).round() as u64)
}

/// A number in 0..1 that differs from client to client and try to try.
pub fn chance() -> f64 {
    use std::hash::{BuildHasher, Hasher};
    let mut h = std::collections::hash_map::RandomState::new().build_hasher();
    h.write_u128(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
    (h.finish() % 10_000) as f64 / 10_000.0
}

fn s(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }
fn at(v: &Value) -> f64 { v.get("at").and_then(|x| x.as_f64()).unwrap_or(0.0) }

/// Words with their spaces made one (norm).
pub fn norm(t: &str) -> String { t.split_whitespace().collect::<Vec<_>>().join(" ") }

fn words(t: &str) -> Vec<String> { t.to_lowercase().split(|c: char| !(c.is_alphanumeric() || c == '\'')).filter(|w| !w.is_empty()).map(str::to_string).collect() }

/// Heard back: mostly the other's words (isEcho).
pub fn is_echo(heard: &str, said: &str) -> bool {
    let (h, s) = (words(heard), words(said));
    if h.len() < 2 { return h.len() == 1 && s.contains(&h[0]) && s.len() <= 3; }
    h.iter().filter(|w| s.contains(w)).count() as f64 / h.len() as f64 >= 0.6
}

fn media(m: &Value) -> Vec<Value> {
    m.get("media").and_then(|l| l.as_array()).map(|l| l.iter().filter(|x| x.get("kind").is_some_and(|k| k.is_string())).take(24).cloned().collect()).unwrap_or_default()
}

/// What makes two messages the same one (sameKey): his words, her words, or
/// what she showed when there are no words.
pub fn same_key(m: &Value) -> String {
    let out = norm(&format!("{} {}", s(m, "speak"), s(m, "show")));
    let said = norm(&s(m, "said"));
    let mut k = format!("{said}\u{1}{out}");
    if out.is_empty() && said.is_empty() {
        let id = |x: &Value| ["id", "url", "title", "name"].iter().map(|f| s(x, f)).find(|v| !v.is_empty()).unwrap_or_default();
        k.push('\u{1}');
        k.push_str(&media(m).iter().map(|x| format!("{}:{}", s(x, "kind"), id(x))).collect::<Vec<_>>().join(","));
    }
    k
}

/// The web's expandTurns: a turn with lines said during it is his words,
/// each line, then the answer, each its own message.
pub fn expand(list: Vec<Value>) -> Vec<Value> {
    let mut out = vec![];
    for t in list {
        let ups: Vec<String> = t.get("updates").and_then(|u| u.as_array()).map(|u| u.iter().map(|x| x.as_str().map(str::to_string).unwrap_or_else(|| s(x, "speak"))).filter(|x| !x.trim().is_empty()).collect()).unwrap_or_default();
        if ups.is_empty() { out.push(t); continue; }
        let a = t.get("at").cloned().unwrap_or(Value::Null);
        if !s(&t, "said").is_empty() { out.push(serde_json::json!({ "at": a, "said": s(&t, "said"), "workings": t.get("workings").cloned().unwrap_or(Value::Null), "key": t.get("key").cloned().unwrap_or(Value::Null) })); }
        for u in ups { out.push(serde_json::json!({ "at": a, "speak": u.trim() })); }
        out.push(serde_json::json!({ "at": a, "speak": s(&t, "speak"), "show": s(&t, "show"), "media": t.get("media").cloned().unwrap_or(Value::Null) }));
    }
    out
}

/// What `merge` made: the conversation, the messages it never had, and how
/// many of his answered-elsewhere messages got their answer.
#[derive(Debug, Default)]
pub struct Merged { pub msgs: Vec<Value>, pub added: Vec<Value>, pub filled: usize }

#[derive(Clone, Copy, PartialEq)]
enum Slot { Got(usize), Have(usize) }

/// The conversation on this screen (`have`) with the server's last turns
/// (`raw`) put in, each message once (mergeTurns). One the screen has stays
/// as it is (its workings, its key), one it never got comes in its place;
/// `mine` (the index of his message of the turn still being answered) is left
/// to its own answer, and news waiting to be told (`waiting`: speak, show,
/// media) to its telling. What only this screen has (older pages, the turn
/// under way) stays after what it came after.
pub fn merge(mut have: Vec<Value>, raw: Vec<Value>, mine: Option<usize>, waiting: &[Value]) -> Merged {
    let mut raw = raw;
    let mine_said = mine.and_then(|i| have.get(i)).map(|m| norm(&s(m, "said"))).unwrap_or_default();
    if !mine_said.is_empty() {
        if let Some(a) = raw.iter().rposition(|r| { let q = norm(&s(r, "said")); !q.is_empty() && (q == mine_said || q.contains(&mine_said) || is_echo(&q, &mine_said)) }) { raw.remove(a); }
    }
    let mut got: Vec<Value> = expand(raw).into_iter().filter(|m| !norm(&s(m, "said")).is_empty() || !norm(&s(m, "speak")).is_empty() || !norm(&s(m, "show")).is_empty() || !media(m).is_empty()).collect();
    for w in waiting {
        let wk = same_key(w);
        if let Some(i) = got.iter().rposition(|g| same_key(g) == wk) { got.remove(i); }
    }
    let mut res: Vec<Slot> = (0..got.len()).map(Slot::Got).collect();
    let (mut used, mut had) = (vec![false; have.len()], vec![false; got.len()]);
    let live = |m: &Value| m.get("live").and_then(|x| x.as_bool()).unwrap_or(false);
    let out_of = |m: &Value| norm(&format!("{} {}", s(m, "speak"), s(m, "show")));
    // Newest first, each once: the same words said twice are two messages.
    for pass in 0..2 {
        for g in (0..got.len()).rev() {
            if had[g] { continue; }
            for h in (0..have.len()).rev() {
                if used[h] || Some(h) == mine { continue; }
                let same = if pass == 0 { same_key(&have[h]) == same_key(&got[g]) } else {
                    // His words put right by the server (misheard names), the answer the same.
                    let o = out_of(&have[h]);
                    live(&have[h]) && !s(&have[h], "said").is_empty() && !s(&got[g], "said").is_empty() && !o.is_empty() && o == out_of(&got[g])
                };
                if same { used[h] = true; had[g] = true; res[g] = Slot::Have(h); have[h]["srv"] = got[g]["at"].clone(); break; }
            }
        }
    }
    // His words without the answer (it was lost on the way): the answer comes in under them.
    let mut filled = 0;
    for g in (0..got.len()).rev() {
        if had[g] || s(&got[g], "said").is_empty() { continue; }
        for h in (0..have.len()).rev() {
            let m = &have[h];
            let lost = m.get("lost").and_then(|x| x.as_bool()).unwrap_or(false);
            if used[h] || !live(m) || Some(h) == mine || !s(m, "speak").is_empty() || !s(m, "show").is_empty()
                || !(norm(&s(m, "said")) == norm(&s(&got[g], "said")) || (lost && is_echo(&s(&got[g], "said"), &s(m, "said")))) { continue; }
            let m = &mut have[h];
            m["speak"] = got[g].get("speak").cloned().unwrap_or(Value::String(String::new()));
            m["show"] = got[g].get("show").cloned().unwrap_or(Value::String(String::new()));
            m["media"] = Value::Array(media(&got[g]));
            if m.get("workings").is_none_or(|w| w.is_null()) { if let Some(w) = got[g].get("workings") { m["workings"] = w.clone(); } }
            if let Some(o) = m.as_object_mut() { o.remove("lost"); }
            m["srv"] = got[g]["at"].clone();
            used[h] = true; had[g] = true; res[g] = Slot::Have(h); filled += 1;
            break;
        }
    }
    // What only this screen has stays after what it came after.
    let mut pos: isize = -1;
    for i in 0..have.len() {
        if used[i] { pos = res.iter().position(|x| *x == Slot::Have(i)).map_or(pos, |p| p as isize); continue; }
        pos += 1;
        while (pos as usize) < res.len() && matches!(res[pos as usize], Slot::Got(g) if !had[g] && at(&got[g]) <= at(&have[i])) { pos += 1; }
        res.insert(pos as usize, Slot::Have(i));
    }
    let added = (0..got.len()).filter(|g| !had[*g]).map(|g| got[g].clone()).collect();
    let mut have: Vec<Option<Value>> = have.into_iter().map(Some).collect();
    let msgs = res.into_iter().map(|x| match x { Slot::Got(g) => got[g].clone(), Slot::Have(h) => have[h].take().unwrap_or_default() }).collect();
    Merged { msgs, added, filled }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn at_once_then_slower_each_a_tenth_either_way() {
        let mid: Vec<u64> = (0..7).map(|n| wait(n, 0.5).as_millis() as u64).collect();
        assert_eq!(mid, vec![0, 1000, 2000, 4000, 8000, 15000, 15000]);
        assert_eq!(wait(3, 0.0), Duration::from_millis(3600));
        assert_eq!(wait(3, 1.0), Duration::from_millis(4400));
        assert_eq!(wait(9, 0.0), Duration::from_millis(13500));
        assert_eq!(wait(9, 1.0), Duration::from_millis(16500));
        assert_eq!(wait(0, 1.0), Duration::ZERO, "the first try is at once");
        for _ in 0..50 { let c = chance(); assert!((0.0..1.0).contains(&c)); }
    }

    #[test]
    fn each_message_once_and_in_its_place() {
        // On screen: his question answered, then her news, then his next question (under way).
        let have = vec![
            json!({ "at": 100.0, "said": "what time is it", "speak": "Ten past two.", "live": true, "key": "w1", "workings": [{ "tool": "clock" }] }),
            json!({ "at": 200.0, "speak": "The build is done.", "live": true }),
            json!({ "at": 300.0, "said": "and the weather", "live": true, "key": "w3" }),
        ];
        // The server: those two, news that came while it was away, and the turn under way.
        let raw = vec![
            json!({ "at": 90.0, "said": "what time is it", "speak": "Ten past two." }),
            json!({ "at": 190.0, "speak": "The build is done." }),
            json!({ "at": 250.0, "speak": "Your tea is ready." }),
            json!({ "at": 290.0, "said": "and the weather" }),
        ];
        let m = merge(have, raw, Some(2), &[]);
        let keys: Vec<String> = m.msgs.iter().map(same_key).collect();
        assert_eq!(m.msgs.len(), 4, "{keys:?}");
        assert_eq!(s(&m.msgs[0], "key"), "w1", "the one on screen stays as it is");
        assert!(m.msgs[0]["workings"].is_array());
        assert_eq!(m.msgs[0]["srv"], json!(90.0), "with the server's time, for the page before it");
        assert_eq!(s(&m.msgs[2], "speak"), "Your tea is ready.", "news missed comes in its place");
        assert_eq!(s(&m.msgs[3], "key"), "w3", "his turn under way stays last, once");
        assert_eq!(m.added.len(), 1);
        assert_eq!(s(&m.added[0], "speak"), "Your tea is ready.");
    }

    #[test]
    fn the_same_words_twice_are_two_messages_and_a_lost_answer_comes_under_his_words() {
        let have = vec![
            json!({ "at": 10.0, "said": "hello", "speak": "Hi.", "live": true }),
            json!({ "at": 20.0, "said": "hello", "speak": "Hi.", "live": true }),
            json!({ "at": 30.0, "said": "turn the lights off", "live": true, "lost": true, "key": "w9" }),
        ];
        let raw = vec![
            json!({ "at": 9.0, "said": "hello", "speak": "Hi." }),
            json!({ "at": 19.0, "said": "hello", "speak": "Hi." }),
            json!({ "at": 29.0, "said": "turn the lights off", "speak": "Done.", "show": "Lights: off" }),
        ];
        let m = merge(have, raw, None, &[]);
        assert_eq!(m.msgs.len(), 3);
        assert_eq!(m.filled, 1);
        assert_eq!(s(&m.msgs[2], "speak"), "Done.");
        assert_eq!(s(&m.msgs[2], "key"), "w9");
        assert!(m.msgs[2].get("lost").is_none(), "no longer lost");
        assert!(m.added.is_empty());
    }

    #[test]
    fn news_waiting_to_be_told_is_left_to_its_telling() {
        let raw = vec![json!({ "at": 5.0, "speak": "A message for you." }), json!({ "at": 6.0, "speak": "Another." })];
        let m = merge(vec![], raw, None, &[json!({ "speak": "A message for you.", "show": "" })]);
        assert_eq!(m.msgs.len(), 1);
        assert_eq!(s(&m.msgs[0], "speak"), "Another.");
    }

    #[test]
    fn echoes() {
        assert!(is_echo("the build is done", "The build is done now."));
        assert!(!is_echo("what is the weather", "The build is done."));
        assert!(is_echo("done", "Done."));
        assert!(!is_echo("done", "The build is done now."));
    }
}
