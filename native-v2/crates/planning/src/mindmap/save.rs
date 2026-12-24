//! What the server refused, as the map keeps it (the web's kept, withKept,
//! sendNew and resend, app/vendor/crundi-mindmap.js): an idea's words stay on
//! the map, marked "Not saved" with the reason, until they are saved, changed
//! or thrown away. Pure rules, unit-tested below.

use super::tree::Node;
use std::collections::HashMap;

/// Why what hangs under a refused idea is not sent.
pub const ABOVE: &str = "the idea above it is not saved";

/// Words refused for an idea the server has: they lie over its own.
#[derive(Clone, Debug, PartialEq)]
pub struct Kept { pub text: String, pub why: String }

/// The ideas the server has not taken (typed here), each after the one it hangs under.
fn waiting(nodes: &[Node]) -> Vec<&Node> {
    let depth = |n: &Node| {
        let (mut d, mut cur) = (0, n.parent.as_deref());
        while let Some(p) = cur.and_then(|p| nodes.iter().find(|x| x.id == p)) { d += 1; if d > nodes.len() { break; } cur = p.parent.as_deref(); }
        d
    };
    let mut out: Vec<&Node> = nodes.iter().filter(|n| n.pending).collect();
    out.sort_by_key(|n| depth(n));
    out
}

/// The refused new ideas, in the order they are sent again.
pub fn again(nodes: &[Node]) -> Vec<String> { waiting(nodes).into_iter().filter(|n| !n.unsaved.is_empty()).map(|n| n.id.clone()).collect() }

/// The server's ideas (`list`) with what it has not taken laid over them:
/// refused words over its own, and the new ideas where they hang on the map
/// as it is (`now`). One whose parent is gone hangs from the nearest above
/// that is still there, else it stands at the top, its words with it.
/// Refused words for an idea that is gone are let go.
pub fn over(mut list: Vec<Node>, now: &[Node], kept: &mut HashMap<String, Kept>) -> Vec<Node> {
    kept.retain(|id, _| list.iter().any(|n| n.id == *id));
    for n in &mut list { if let Some(k) = kept.get(&n.id) { n.text = k.text.clone(); n.unsaved = k.why.clone(); } }
    for w in waiting(now) {
        let mut n = w.clone();
        let mut hops = 0;
        while let Some(p) = n.parent.clone() {
            if let Some(up) = list.iter().find(|x| x.id == p) { n.eff = up.eff.clone(); break; }
            hops += 1;
            n.parent = if hops > now.len() { None } else { now.iter().find(|x| x.id == p).and_then(|x| x.parent.clone()) };
        }
        if n.parent.is_none() { n.eff.clear(); }
        // Beside the idea it was beside: after the one before it, else before the one after it.
        let sibs: Vec<&str> = now.iter().filter(|x| x.parent == w.parent).map(|x| x.id.as_str()).collect();
        let me = sibs.iter().position(|id| *id == w.id).unwrap_or(0);
        let find = |id: &&str| list.iter().position(|x| x.id == **id && x.parent == n.parent);
        let at = sibs[..me].iter().rev().find_map(find).map(|i| i + 1).or_else(|| sibs[me..].iter().skip(1).find_map(find)).unwrap_or(list.len());
        list.insert(at, n);
    }
    list
}

/// A new idea's turn to be sent.
#[derive(Clone, Debug, PartialEq)]
pub enum Turn {
    /// It was deleted while it waited.
    Gone,
    /// The idea it hangs under is not saved, so neither is it.
    Above,
    Send { text: String, parent: Option<String> },
}
pub fn turn(nodes: &[Node], id: &str) -> Turn {
    let Some(n) = nodes.iter().find(|n| n.id == id) else { return Turn::Gone };
    if n.parent.as_ref().is_some_and(|p| nodes.iter().any(|x| x.id == *p && x.pending)) { return Turn::Above; }
    Turn::Send { text: n.text.clone(), parent: n.parent.clone() }
}

/// Among the ideas the server has under `parent`: how many come before the
/// `index`-th on the map (`id`, the one being placed, is not counted), and
/// how many there are. The server does not know of the ones not saved.
pub fn place(nodes: &[Node], id: &str, parent: Option<&str>, index: usize) -> (usize, usize) {
    let sibs: Vec<&Node> = nodes.iter().filter(|n| n.parent.as_deref() == parent && n.id != id).collect();
    (sibs.iter().take(index).filter(|n| !n.pending).count(), sibs.iter().filter(|n| !n.pending).count())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn n(id: &str, parent: Option<&str>) -> Node { Node { id: id.into(), text: id.into(), parent: parent.map(String::from), ..Default::default() } }
    fn new(id: &str, parent: Option<&str>, why: &str) -> Node { Node { pending: true, unsaved: why.into(), ..n(id, parent) } }
    fn ids(l: &[Node]) -> Vec<&str> { l.iter().map(|n| n.id.as_str()).collect() }

    #[test]
    fn a_load_keeps_what_was_refused_where_it_was() {
        let now = [n("a", None), new("t1", None, "no"), n("b", None), new("t2", Some("t1"), ABOVE), new("t3", Some("a"), "no")];
        let mut kept: HashMap<String, Kept> = [("b".into(), Kept { text: "b, again".into(), why: "no".into() }), ("gone".into(), Kept { text: "x".into(), why: "no".into() })].into();
        let l = over(vec![n("a", None), n("b", None), n("c", None)], &now, &mut kept);
        assert_eq!(ids(&l), ["a", "t1", "b", "c", "t2", "t3"]);
        assert_eq!((l[2].text.as_str(), l[2].unsaved.as_str()), ("b, again", "no"));
        assert_eq!(l[4].parent.as_deref(), Some("t1"));
        assert!(!kept.contains_key("gone"));
        // First on its level: it stays first.
        assert_eq!(ids(&over(vec![n("a", None)], &[new("t", None, "no"), n("a", None)], &mut HashMap::new())), ["t", "a"]);
    }

    #[test]
    fn an_idea_whose_parent_is_gone_keeps_its_words() {
        let l = over(vec![n("b", None)], &[n("a", None), new("t1", Some("a"), "no"), new("t2", Some("t1"), ABOVE), n("b", None)], &mut HashMap::new());
        assert_eq!(ids(&l), ["b", "t1", "t2"]);
        assert_eq!((l[1].parent.as_deref(), l[2].parent.as_deref()), (None, Some("t1")));
        // The nearest above that is still there takes it.
        let now = [n("a", None), n("b", Some("a")), n("c", Some("b")), new("t", Some("c"), "no")];
        assert_eq!(over(vec![n("a", None)], &now, &mut HashMap::new())[1].parent.as_deref(), Some("a"));
    }

    #[test]
    fn they_are_sent_the_parent_first() {
        let nodes = [new("t2", Some("t1"), ABOVE), n("a", None), new("t1", Some("a"), "no"), new("on its way", None, "")];
        assert_eq!(again(&nodes), ["t1", "t2"]);
        assert_eq!(turn(&nodes, "t2"), Turn::Above);
        assert_eq!(turn(&nodes, "t1"), Turn::Send { text: "t1".into(), parent: Some("a".into()) });
        assert_eq!(turn(&nodes, "t9"), Turn::Gone);
    }

    #[test]
    fn a_place_leaves_out_what_the_server_does_not_have() {
        let nodes = [new("t1", None, "no"), n("a", None), n("x", None), n("b", None)];
        assert_eq!(place(&nodes, "x", None, 2), (1, 2));
        assert_eq!(place(&nodes, "t1", None, 0), (0, 3));
    }
}
