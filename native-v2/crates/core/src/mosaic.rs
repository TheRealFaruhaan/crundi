//! The workbench's tiling layout, as the web UI keeps it (src/webapp-html.js,
//! the "mosaic"): a tree of splits and leaves. A split lays its children out
//! in a row or a column, sized by percentages; a leaf holds one pane (a chat,
//! a launcher, a panel) by its key, or nothing (an empty leaf).
//!
//! Slint draws flat lists, so the tree is laid out here into rectangles: one
//! per leaf, one per gutter (the 7px grab strip between two siblings).
//! Sizes as the web UI's: 6px around the grid, 7px gutters, leaves at least
//! 340px wide (wider than that and the grid scrolls sideways).

use serde::{Deserialize, Serialize};
use std::collections::HashSet;

// As ui/theme.slint's tokens: sp-6 round the grid, gutter, pane-min.
pub const PAD: f32 = 6.0;
pub const GUTTER: f32 = 7.0;
pub const MIN_W: f32 = 340.0;
/// The share each sibling keeps when a pane is maximised in its split (%).
pub const MAX_SIBLING: f32 = 8.0;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(tag = "t")]
pub enum Node {
    #[serde(rename = "split")]
    Split { _id: u32, dir: Dir, sizes: Vec<f32>, kids: Vec<Node> },
    #[serde(rename = "leaf")]
    Leaf {
        _id: u32,
        key: Option<String>,
        /// Pinned: the pane keeps this size in px (the web UI's leaf.pin).
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pin: Option<Pin>,
    },
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq)]
pub struct Pin {
    pub w: f32,
    pub h: f32,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Dir {
    Row,
    Col,
}

#[derive(Clone, Debug, PartialEq)]
pub struct LeafRect {
    pub id: u32,
    pub key: Option<String>,
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    pub pinned: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct GutterRect {
    /// The split it belongs to, and the gap after child `index`.
    pub split: u32,
    pub index: usize,
    /// The two children it stands between (their node ids): with panels
    /// left out of the layout they need not be next to each other.
    pub a: u32,
    pub b: u32,
    pub dir: Dir,
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    /// The pair's extent along the split (for turning a drag into percentages).
    pub span: f32,
    /// A pinned pane is next to it: it can't be dragged.
    pub locked: bool,
}

/// The Layout presets, by the web's ids.
pub const PRESETS: [&str; 5] = ["cols2", "cols3", "cross4", "left-right2", "top-bottom2"];

/// What a drop did.
#[derive(Debug, PartialEq, Eq)]
pub enum Dropped {
    Nothing,
    Swapped,
    Moved,
    /// The dragged pane is pinned: refused.
    Pinned,
    /// Let go outside the window, a panel of this size (w, h): nothing yet
    /// (a panel in its own window comes later).
    Outside(i32, i32),
}

/// What Move left or right did.
#[derive(Debug, PartialEq, Eq)]
pub enum Moved {
    Yes,
    /// Nothing on that side.
    Edge,
    /// It, or the one it would trade with, is pinned.
    Pinned,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Mosaic {
    pub root: Node,
    pub next_id: u32,
}

impl Default for Mosaic {
    fn default() -> Self {
        Mosaic { root: Node::Leaf { _id: 1, key: None, pin: None }, next_id: 2 }
    }
}

/// CSS's resolution of flexible lengths for children with flex-basis 0
/// (`flex: <grow> 1 0`) in `avail` px: each takes its share of what is
/// left; one that comes out under its minimum is frozen there and the rest
/// is shared again, until none is under. Fixed children (`0 0 <px>`) are
/// frozen from the start.
pub fn flex_lens(avail: f32, grow: &[f32], fixed: &[Option<f32>], mins: &[f32]) -> Vec<f32> {
    let n = grow.len();
    let mut len = vec![0.0f32; n];
    let mut frozen = vec![false; n];
    for i in 0..n { if let Some(f) = fixed.get(i).copied().flatten() { len[i] = f; frozen[i] = true; } }
    loop {
        let open: Vec<usize> = (0..n).filter(|&i| !frozen[i]).collect();
        if open.is_empty() { break; }
        let used: f32 = (0..n).filter(|&i| frozen[i]).map(|i| len[i]).sum();
        let free = avail - used;
        let g: f32 = open.iter().map(|&i| grow[i].max(0.0)).sum();
        let target = |i: usize| if g > 0.0 { (free * grow[i].max(0.0) / g).max(0.0) } else { 0.0 };
        let under: Vec<usize> = open.iter().copied().filter(|&i| target(i) < mins.get(i).copied().unwrap_or(0.0)).collect();
        if under.is_empty() {
            for &i in &open { len[i] = target(i); }
            break;
        }
        for &i in &under { len[i] = mins[i]; frozen[i] = true; }
    }
    len
}

fn node_id(n: &Node) -> u32 {
    match n { Node::Split { _id, .. } | Node::Leaf { _id, .. } => *_id }
}

impl Mosaic {
    fn id(&mut self) -> u32 {
        self.next_id += 1;
        self.next_id
    }

    /// Every pane key in the tree, in reading order.
    pub fn keys(&self) -> Vec<String> {
        let mut out = vec![];
        fn walk(n: &Node, out: &mut Vec<String>) {
            match n {
                Node::Leaf { key: Some(k), .. } => out.push(k.clone()),
                Node::Leaf { .. } => {}
                Node::Split { kids, .. } => kids.iter().for_each(|k| walk(k, out)),
            }
        }
        walk(&self.root, &mut out);
        out
    }

    /// The pane keys laid out when the panes in `out` are left out (shown
    /// elsewhere), in reading order.
    pub fn keys_here(&self, out: &HashSet<String>) -> Vec<String> {
        self.keys().into_iter().filter(|k| !out.contains(k)).collect()
    }

    /// Left out of the layout: a leaf whose pane is in `out`, or a split
    /// with nothing left in it. An empty leaf always stays.
    fn is_out(n: &Node, out: &HashSet<String>) -> bool {
        match n {
            Node::Leaf { key: Some(k), .. } => out.contains(k),
            Node::Leaf { .. } => false,
            Node::Split { kids, .. } => kids.iter().all(|k| Self::is_out(k, out)),
        }
    }

    /// The minimum width the tree needs (leaves at MIN_W, gutters between),
    /// with the panes in `out` left out.
    fn min_width_without(n: &Node, out: &HashSet<String>) -> f32 {
        if Self::is_out(n, out) { return 0.0; }
        if let (Some(w), _) = Self::fixed_without(n, out) { return w; }
        match n {
            Node::Leaf { .. } => MIN_W,
            Node::Split { dir: Dir::Row, kids, .. } => {
                let here: Vec<&Node> = kids.iter().filter(|k| !Self::is_out(k, out)).collect();
                here.iter().map(|k| Self::min_width_without(k, out)).sum::<f32>() + GUTTER * (here.len().saturating_sub(1)) as f32
            }
            Node::Split { kids, .. } => kids.iter().map(|k| Self::min_width_without(k, out)).fold(0.0, f32::max),
        }
    }

    /// A node's fixed size in px (w, h), or None where it flexes (the web UI's
    /// mosaicFixed): a pinned leaf fixes both; a split is fixed along its own
    /// axis only when every child is, and across it by its largest fixed child.
    pub fn fixed(n: &Node) -> (Option<f32>, Option<f32>) { Self::fixed_without(n, &HashSet::new()) }

    fn fixed_without(n: &Node, out: &HashSet<String>) -> (Option<f32>, Option<f32>) {
        match n {
            Node::Leaf { pin: Some(p), .. } => (Some(p.w), Some(p.h)),
            Node::Leaf { .. } => (None, None),
            Node::Split { dir, kids, .. } => {
                let fs: Vec<(Option<f32>, Option<f32>)> = kids.iter().filter(|k| !Self::is_out(k, out)).map(|k| Self::fixed_without(k, out)).collect();
                if fs.is_empty() { return (None, None); }
                let gut = GUTTER * (fs.len().saturating_sub(1)) as f32;
                let along = |f: &(Option<f32>, Option<f32>)| if *dir == Dir::Row { f.0 } else { f.1 };
                let across = |f: &(Option<f32>, Option<f32>)| if *dir == Dir::Row { f.1 } else { f.0 };
                let a = if fs.iter().all(|f| along(f).is_some()) { Some(fs.iter().filter_map(along).sum::<f32>() + gut) } else { None };
                let x = fs.iter().filter_map(across).fold(None, |m: Option<f32>, v| Some(m.map_or(v, |m| m.max(v))));
                if *dir == Dir::Row { (a, x) } else { (x, a) }
            }
        }
    }

    /// The width the grid takes in an area this wide (wider: it scrolls).
    pub fn content_width(&self, area_w: f32) -> f32 { self.content_width_without(area_w, &HashSet::new()) }

    /// The same, with the panes in `out` left out.
    pub fn content_width_without(&self, area_w: f32, out: &HashSet<String>) -> f32 {
        area_w.max(Self::min_width_without(&self.root, out) + PAD * 2.0)
    }

    /// Lay the tree out in a content area of w × h (from content_width).
    pub fn layout(&self, w: f32, h: f32) -> (Vec<LeafRect>, Vec<GutterRect>) { self.layout_without(w, h, &HashSet::new()) }

    /// Lay the tree out leaving out the panes in `out` (shown elsewhere): a
    /// leaf in `out` takes no space and gets no gutter; a split with nothing
    /// left takes none; the others share the room by their shares, which
    /// are not changed. Each gutter names the two children it stands between.
    pub fn layout_without(&self, w: f32, h: f32, out: &HashSet<String>) -> (Vec<LeafRect>, Vec<GutterRect>) {
        let (mut leaves, mut gutters) = (vec![], vec![]);
        #[allow(clippy::too_many_arguments)]
        fn place(n: &Node, x: f32, y: f32, w: f32, h: f32, out: &HashSet<String>, leaves: &mut Vec<LeafRect>, gutters: &mut Vec<GutterRect>) {
            match n {
                Node::Leaf { _id, key, pin } => leaves.push(LeafRect { id: *_id, key: key.clone(), x, y, w, h, pinned: pin.is_some() }),
                Node::Split { _id, dir, sizes, kids } => {
                    // The children laid out here, with their place in the split.
                    let here: Vec<usize> = (0..kids.len()).filter(|&i| !Mosaic::is_out(&kids[i], out)).collect();
                    let along = if *dir == Dir::Row { w } else { h };
                    let gaps = GUTTER * (here.len().saturating_sub(1)) as f32;
                    let free = (along - gaps).max(0.0);
                    // As the web's CSS lays a split out: each child is
                    // `flex: <size> 1 0` (a pinned one, or a split holding
                    // one, `0 0 <px>`), with a 340px floor for a leaf and its
                    // min-content for a split along a row; nothing below 0
                    // down a column (flex_lens).
                    let fixed: Vec<Option<f32>> = here.iter().map(|&i| { let f = Mosaic::fixed_without(&kids[i], out); if *dir == Dir::Row { f.0 } else { f.1 } }).collect();
                    let mins: Vec<f32> = if *dir == Dir::Row { here.iter().map(|&i| Mosaic::min_width_without(&kids[i], out)).collect() } else { vec![0.0; here.len()] };
                    let grow: Vec<f32> = here.iter().map(|&i| sizes.get(i).copied().unwrap_or(0.0)).collect();
                    let lens = flex_lens(free, &grow, &fixed, &mins);
                    let mut at = if *dir == Dir::Row { x } else { y };
                    for (j, &i) in here.iter().enumerate() {
                        let len = lens[j];
                        let (cx, cy, cw, ch) = if *dir == Dir::Row { (at, y, len, h) } else { (x, at, w, len) };
                        place(&kids[i], cx, cy, cw, ch, out, leaves, gutters);
                        at += len;
                        if j + 1 < here.len() {
                            let span = lens[j] + lens[j + 1] + GUTTER;
                            let locked = fixed[j].is_some() || fixed[j + 1].is_some();
                            let (a, b) = (node_id(&kids[i]), node_id(&kids[here[j + 1]]));
                            gutters.push(if *dir == Dir::Row {
                                GutterRect { split: *_id, index: i, a, b, dir: *dir, x: at, y, w: GUTTER, h, span, locked }
                            } else {
                                GutterRect { split: *_id, index: i, a, b, dir: *dir, x, y: at, w, h: GUTTER, span, locked }
                            });
                            at += GUTTER;
                        }
                    }
                }
            }
        }
        if !Self::is_out(&self.root, out) {
            place(&self.root, PAD, PAD, (w - PAD * 2.0).max(0.0), (h - PAD * 2.0).max(0.0), out, &mut leaves, &mut gutters);
        }
        (leaves, gutters)
    }

    /// A child's place in a split, by its node id.
    fn kid_index(kids: &[Node], id: u32) -> Option<usize> { kids.iter().position(|k| node_id(k) == id) }

    fn find_mut(n: &mut Node, id: u32) -> Option<&mut Node> {
        if node_id(n) == id { return Some(n); }
        match n {
            Node::Split { kids, .. } => kids.iter_mut().find_map(|k| Self::find_mut(k, id)),
            _ => None,
        }
    }

    /// Drag gutter `index` of split `split` by `delta` px from where the drag
    /// started, as the web does (setupMosaicResize): at the press it takes the
    /// pair's shares (`a0`, `b0`) and their width in px (`total_px`, the two
    /// panes without the gutter), and each move sets
    /// a = a0 + delta / total_px × (a0 + b0), within 10–90% of the pair.
    pub fn drag_from(&mut self, split: u32, index: usize, a0: f32, b0: f32, total_px: f32, delta: f32) {
        let Some(Node::Split { sizes, kids, dir, .. }) = Self::find_mut(&mut self.root, split) else { return };
        if index + 1 >= sizes.len() { return; }
        // A divider next to a pinned pane is locked.
        let along = |k: &Node| { let f = Mosaic::fixed(k); if *dir == Dir::Row { f.0 } else { f.1 } };
        if along(&kids[index]).is_some() || along(&kids[index + 1]).is_some() { return; }
        let pair = a0 + b0;
        let frac = if total_px > 0.0 { delta / total_px } else { 0.0 };
        let a = (a0 + frac * pair).clamp(pair * 0.1, pair * 0.9);
        sizes[index] = a;
        sizes[index + 1] = pair - a;
    }

    /// Drag the gutter between children `a` and `b` of split `split` (by
    /// their node ids: with panes left out between them they need not be
    /// next to each other), as `drag_from` does: only their two shares move.
    #[allow(clippy::too_many_arguments)]
    pub fn drag_pair(&mut self, split: u32, a: u32, b: u32, a0: f32, b0: f32, total_px: f32, delta: f32) {
        let Some(Node::Split { sizes, kids, dir, .. }) = Self::find_mut(&mut self.root, split) else { return };
        let (Some(i), Some(j)) = (Self::kid_index(kids, a), Self::kid_index(kids, b)) else { return };
        let along = |k: &Node| { let f = Mosaic::fixed(k); if *dir == Dir::Row { f.0 } else { f.1 } };
        if along(&kids[i]).is_some() || along(&kids[j]).is_some() { return; }
        let pair = a0 + b0;
        let frac = if total_px > 0.0 { delta / total_px } else { 0.0 };
        let v = (a0 + frac * pair).clamp(pair * 0.1, pair * 0.9);
        sizes[i] = v;
        sizes[j] = pair - v;
    }

    /// The two shares of a gutter's children (for a drag's start).
    pub fn pair_shares(&self, split: u32, a: u32, b: u32) -> Option<(f32, f32)> {
        fn go(n: &Node, id: u32, a: u32, b: u32) -> Option<(f32, f32)> {
            match n {
                Node::Split { _id, sizes, kids, .. } if *_id == id => {
                    let (i, j) = (Mosaic::kid_index(kids, a)?, Mosaic::kid_index(kids, b)?);
                    Some((*sizes.get(i)?, *sizes.get(j)?))
                }
                Node::Split { kids, .. } => kids.iter().find_map(|k| go(k, id, a, b)),
                _ => None,
            }
        }
        go(&self.root, split, a, b)
    }

    /// Double-click on the gutter between `a` and `b`: their two shares even.
    pub fn even_pair(&mut self, split: u32, a: u32, b: u32) {
        if let Some(Node::Split { sizes, kids, .. }) = Self::find_mut(&mut self.root, split) {
            let (Some(i), Some(j)) = (Self::kid_index(kids, a), Self::kid_index(kids, b)) else { return };
            let pair = sizes[i] + sizes[j];
            sizes[i] = pair / 2.0;
            sizes[j] = pair / 2.0;
        }
    }

    /// A split's shares (for a drag's start).
    pub fn shares(&self, split: u32) -> Option<Vec<f32>> {
        fn go(n: &Node, id: u32) -> Option<Vec<f32>> {
            match n {
                Node::Split { _id, sizes, kids, .. } => if *_id == id { Some(sizes.clone()) } else { kids.iter().find_map(|k| go(k, id)) },
                _ => None,
            }
        }
        go(&self.root, split)
    }

    /// One drag of `delta` px from the current shares, across a pair `span`
    /// px long with its gutter (the tests' shorthand).
    #[cfg(test)]
    pub fn drag(&mut self, split: u32, index: usize, delta: f32, span: f32) {
        let Some(s) = self.shares(split) else { return };
        if index + 1 >= s.len() || span <= GUTTER { return; }
        self.drag_from(split, index, s[index], s[index + 1], span - GUTTER, delta);
    }

    /// Double-click on a gutter: the two sides even again.
    pub fn even(&mut self, split: u32, index: usize) {
        if let Some(Node::Split { sizes, .. }) = Self::find_mut(&mut self.root, split) {
            if index + 1 < sizes.len() {
                let pair = sizes[index] + sizes[index + 1];
                sizes[index] = pair / 2.0;
                sizes[index + 1] = pair / 2.0;
            }
        }
    }

    /// Split a leaf: a new empty leaf beside it (row) or under it (col).
    /// Returns the new leaf's id.
    pub fn split(&mut self, leaf: u32, dir: Dir) -> u32 {
        let new_leaf = self.id();
        let new_split = self.id();
        fn go(n: &mut Node, leaf: u32, dir: Dir, new_leaf: u32, new_split: u32) -> bool {
            match n {
                Node::Leaf { _id, .. } if *_id == leaf => {
                    let old = std::mem::replace(n, Node::Leaf { _id: 0, key: None, pin: None });
                    *n = Node::Split { _id: new_split, dir, sizes: vec![50.0, 50.0], kids: vec![old, Node::Leaf { _id: new_leaf, key: None, pin: None }] };
                    true
                }
                Node::Split { dir: d, sizes, kids, .. } => {
                    // Into a split of the same direction: a sibling, sizes shared.
                    if let Some(i) = kids.iter().position(|k| matches!(k, Node::Leaf { _id, .. } if *_id == leaf)) {
                        if *d == dir {
                            kids.insert(i + 1, Node::Leaf { _id: new_leaf, key: None, pin: None });
                            let n = kids.len();
                            *sizes = vec![100.0 / n as f32; n];
                            return true;
                        }
                    }
                    kids.iter_mut().any(|k| go(k, leaf, dir, new_leaf, new_split))
                }
                _ => false,
            }
        }
        go(&mut self.root, leaf, dir, new_leaf, new_split);
        new_leaf
    }

    /// Close a leaf (the web's mosaicCollapseLeaf): it goes, its siblings'
    /// sizes become even, and a split left with one child becomes that child.
    /// The root leaf alone becomes an empty root leaf.
    pub fn close(&mut self, leaf: u32) {
        fn go(n: &mut Node, leaf: u32) -> bool {
            let Node::Split { sizes, kids, .. } = n else { return false };
            if let Some(i) = kids.iter().position(|k| matches!(k, Node::Leaf { _id, .. } if *_id == leaf)) {
                kids.remove(i);
                let len = kids.len();
                *sizes = vec![100.0 / len.max(1) as f32; len];
                if len == 1 { *n = kids.pop().unwrap(); }
                return true;
            }
            kids.iter_mut().any(|k| go(k, leaf))
        }
        if matches!(&self.root, Node::Leaf { _id, .. } if *_id == leaf) {
            if let Node::Leaf { key, pin, .. } = &mut self.root { *key = None; *pin = None; }
            return;
        }
        go(&mut self.root, leaf);
    }

    /// Put a pane in a leaf (or clear it).
    pub fn assign(&mut self, leaf: u32, key: Option<String>) {
        if let Some(Node::Leaf { key: k, .. }) = Self::find_mut(&mut self.root, leaf) { *k = key; }
    }

    pub fn leaf_of(&self, key: &str) -> Option<u32> {
        let (leaves, _) = self.layout(1000.0, 1000.0);
        leaves.iter().find(|l| l.key.as_deref() == Some(key)).map(|l| l.id)
    }

    /// Show this pane (the web's mosaicAddKey): in the first empty leaf in tree
    /// order if there is one, else appended to the root split, whose sizes
    /// become even (a root leaf becomes a row of two).
    pub fn place(&mut self, key: &str) -> u32 {
        if let Some(id) = self.leaf_of(key) { return id; }
        let (leaves, _) = self.layout(1000.0, 1000.0);
        if let Some(empty) = leaves.iter().find(|l| l.key.is_none()) {
            let id = empty.id;
            self.assign(id, Some(key.to_string()));
            return id;
        }
        let new_leaf = self.id();
        let leaf = Node::Leaf { _id: new_leaf, key: Some(key.to_string()), pin: None };
        if let Node::Split { sizes, kids, .. } = &mut self.root {
            kids.push(leaf);
            let n = kids.len();
            *sizes = vec![100.0 / n as f32; n];
        } else {
            let split = self.id();
            let old = std::mem::replace(&mut self.root, Node::Leaf { _id: 0, key: None, pin: None });
            self.root = Node::Split { _id: split, dir: Dir::Row, sizes: vec![50.0, 50.0], kids: vec![old, leaf] };
        }
        new_leaf
    }

    /// Fit to screen: every split's sizes even, all the way down (pins keep
    /// their px size: a pin overrides the share).
    pub fn fit(&mut self) {
        fn go(n: &mut Node) {
            if let Node::Split { sizes, kids, .. } = n {
                *sizes = vec![100.0 / kids.len() as f32; kids.len()];
                kids.iter_mut().for_each(go);
            }
        }
        go(&mut self.root);
    }

    /// "Share the width out again" with panes left out: the splits' laid-out
    /// children share evenly what they had between them; the shares of the
    /// ones left out stay as they are.
    pub fn fit_without(&mut self, out: &HashSet<String>) {
        fn go(n: &mut Node, out: &HashSet<String>) {
            if let Node::Split { sizes, kids, .. } = n {
                let here: Vec<usize> = (0..kids.len()).filter(|&i| !Mosaic::is_out(&kids[i], out)).collect();
                if here.len() == kids.len() {
                    *sizes = vec![100.0 / kids.len() as f32; kids.len()];
                } else if !here.is_empty() {
                    let total: f32 = here.iter().map(|&i| sizes[i]).sum();
                    let each = total / here.len() as f32;
                    for &i in &here { sizes[i] = each; }
                }
                kids.iter_mut().for_each(|k| go(k, out));
            }
        }
        go(&mut self.root, out);
    }

    /// Move left or right (the web's shlPaneMove): the pane trades places
    /// with the one before or after it among the panes laid out, in reading
    /// order. A pinned pane stays, and so does one beside a pinned pane.
    pub fn move_by(&mut self, key: &str, dir: i32, out: &HashSet<String>) -> Moved {
        let (leaves, _) = self.layout_without(1000.0, 1000.0, out);
        let keyed: Vec<&LeafRect> = leaves.iter().filter(|l| l.key.is_some()).collect();
        let Some(i) = keyed.iter().position(|l| l.key.as_deref() == Some(key)) else { return Moved::Edge };
        let j = i as i64 + dir.signum() as i64;
        if dir == 0 || j < 0 || j as usize >= keyed.len() { return Moved::Edge; }
        let (a, b) = (keyed[i], keyed[j as usize]);
        if a.pinned || b.pinned { return Moved::Pinned; }
        let (ida, idb, ka, kb) = (a.id, b.id, a.key.clone(), b.key.clone());
        self.assign(ida, kb);
        self.assign(idb, ka);
        Moved::Yes
    }

    /// Whether Move left or right has somewhere to go.
    pub fn can_move(&self, key: &str, dir: i32, out: &HashSet<String>) -> bool {
        let keys: Vec<String> = self.layout_without(1000.0, 1000.0, out).0.into_iter().filter_map(|l| l.key).collect();
        let Some(i) = keys.iter().position(|k| k == key) else { return false };
        let j = i as i64 + dir.signum() as i64;
        dir != 0 && j >= 0 && (j as usize) < keys.len()
    }

    /// Any pin in the tree.
    pub fn has_pin(&self) -> bool {
        fn go(n: &Node) -> bool {
            match n { Node::Leaf { pin, .. } => pin.is_some(), Node::Split { kids, .. } => kids.iter().any(go) }
        }
        go(&self.root)
    }

    fn leaf_mut(&mut self, leaf: u32) -> Option<(&mut Option<String>, &mut Option<Pin>)> {
        match Self::find_mut(&mut self.root, leaf) {
            Some(Node::Leaf { key, pin, .. }) => Some((key, pin)),
            _ => None,
        }
    }

    /// Drop the pane of leaf `src` on leaf `dst` (the web's mosaicAssignToLeaf):
    /// a pane there swaps with it (each leaf keeps its size and pin); an empty
    /// leaf takes it, and the old leaf collapses.
    pub fn drop_on(&mut self, src: u32, dst: u32) -> Dropped {
        if src == dst { return Dropped::Nothing; }
        let Some(src_key) = self.leaf_mut(src).and_then(|(k, _)| k.clone()) else { return Dropped::Nothing };
        if self.leaf_mut(src).is_some_and(|(_, p)| p.is_some()) { return Dropped::Pinned; }
        let Some((dst_key, dst_pin)) = self.leaf_mut(dst) else { return Dropped::Nothing };
        if dst_pin.is_some() { return Dropped::Nothing; }
        match dst_key.replace(src_key) {
            Some(other) => {
                if let Some((k, _)) = self.leaf_mut(src) { *k = Some(other); }
                Dropped::Swapped
            }
            None => {
                self.close(src);
                Dropped::Moved
            }
        }
    }

    /// Pin a leaf at this size in px, or unpin it (the header's pin button).
    pub fn toggle_pin(&mut self, leaf: u32, w: f32, h: f32) {
        if let Some(Node::Leaf { pin, .. }) = Self::find_mut(&mut self.root, leaf) {
            *pin = if pin.is_some() { None } else { Some(Pin { w: w.round(), h: h.round() }) };
        }
    }

    pub fn pin_of(&self, key: &str) -> Option<Pin> {
        fn go(n: &Node, key: &str) -> Option<Pin> {
            match n {
                Node::Leaf { key: Some(k), pin, .. } if k == key => *pin,
                Node::Split { kids, .. } => kids.iter().find_map(|k| go(k, key)),
                _ => None,
            }
        }
        go(&self.root, key)
    }

    fn set_pin(&mut self, key: &str, p: Pin) {
        fn go(n: &mut Node, key: &str, p: Pin) {
            match n {
                Node::Leaf { key: Some(k), pin, .. } if k == key => *pin = Some(p),
                Node::Split { kids, .. } => kids.iter_mut().for_each(|k| go(k, key, p)),
                _ => {}
            }
        }
        go(&mut self.root, key, p);
    }

    /// Double-click a pane's header: it takes its parent split (each sibling
    /// 8%, held at its floor); again, an even split. A lone pane: nothing.
    pub fn maximize(&mut self, leaf: u32) {
        fn go(n: &mut Node, leaf: u32) -> bool {
            let Node::Split { sizes, kids, .. } = n else { return false };
            if let Some(i) = kids.iter().position(|k| node_id(k) == leaf) {
                let len = kids.len();
                let big = 100.0 - (len as f32 - 1.0) * MAX_SIBLING;
                let total: f32 = sizes.iter().sum::<f32>().max(0.0001);
                let already = sizes[i] * 100.0 / total >= big - 0.5;
                *sizes = (0..len).map(|j| if already { 100.0 / len as f32 } else if j == i { big } else { MAX_SIBLING }).collect();
                return true;
            }
            kids.iter_mut().any(|k| go(k, leaf))
        }
        go(&mut self.root, leaf);
    }

    /// The "+" menu's Layout presets (the web's mosaicApplyPreset), filled with
    /// these panes in order; missing slots are empty leaves, panes beyond the
    /// slots are added as `place` does. Even sizes. The ids are the web's, so
    /// both share the saved tree:
    ///   cols2        row[0, 1]
    ///   cols3        row[0, 1, 2]
    ///   cross4       row[col[0, 2], col[1, 3]]
    ///   left-right2  row[0, col[1, 2]]
    ///   top-bottom2  col[0, row[1, 2]]
    pub fn preset(name: &str, keys: Vec<String>) -> Mosaic {
        let mut m = Mosaic { root: Node::Leaf { _id: 1, key: None, pin: None }, next_id: 1 };
        let slots: Vec<Option<String>> = (0..4).map(|i| keys.get(i).cloned()).collect();
        let used = match name { "cols2" => 2, "cols3" | "left-right2" | "top-bottom2" => 3, "cross4" => 4, _ => 0 };
        if used == 0 { return m; }
        let leaf = |m: &mut Mosaic, i: usize| Node::Leaf { _id: m.id(), key: slots[i].clone(), pin: None };
        let split = |m: &mut Mosaic, dir: Dir, kids: Vec<Node>| { let n = kids.len() as f32; Node::Split { _id: m.id(), dir, sizes: vec![100.0 / n; kids.len()], kids } };
        let root = match name {
            "cols2" => { let k = vec![leaf(&mut m, 0), leaf(&mut m, 1)]; split(&mut m, Dir::Row, k) }
            "cols3" => { let k = vec![leaf(&mut m, 0), leaf(&mut m, 1), leaf(&mut m, 2)]; split(&mut m, Dir::Row, k) }
            "cross4" => {
                let left = vec![leaf(&mut m, 0), leaf(&mut m, 2)];
                let right = vec![leaf(&mut m, 1), leaf(&mut m, 3)];
                let (l, r) = (split(&mut m, Dir::Col, left), split(&mut m, Dir::Col, right));
                split(&mut m, Dir::Row, vec![l, r])
            }
            "left-right2" => {
                let first = leaf(&mut m, 0);
                let right = vec![leaf(&mut m, 1), leaf(&mut m, 2)];
                let r = split(&mut m, Dir::Col, right);
                split(&mut m, Dir::Row, vec![first, r])
            }
            _ => {
                let top = leaf(&mut m, 0);
                let bottom = vec![leaf(&mut m, 1), leaf(&mut m, 2)];
                let b = split(&mut m, Dir::Row, bottom);
                split(&mut m, Dir::Col, vec![top, b])
            }
        };
        m.root = root;
        // Panes beyond the slots: the first empty leaf, or appended to the root.
        for k in keys.into_iter().skip(used) { m.place(&k); }
        m
    }

    /// A preset that keeps each pinned pane's pin wherever it lands.
    /// `order`: the panes in display order (the web's currentDesiredKeys: the
    /// chats in the server's order); panes in the tree but not in it follow.
    pub fn preset_from(&self, name: &str, order: &[String]) -> Mosaic {
        // An unknown preset leaves the layout as it is.
        if !PRESETS.contains(&name) { return self.clone(); }
        let have = self.keys();
        let mut keys: Vec<String> = order.iter().filter(|k| have.contains(k)).cloned().collect();
        keys.extend(have.into_iter().filter(|k| !order.contains(k)));
        let mut m = Mosaic::preset(name, keys);
        for k in self.keys() { if let Some(p) = self.pin_of(&k) { m.set_pin(&k, p); } }
        m
    }

    /// Drop panes whose keys are gone (a chat that ended elsewhere).
    pub fn retain(&mut self, keep: impl Fn(&str) -> bool) {
        let (leaves, _) = self.layout(1000.0, 1000.0);
        for l in leaves {
            if let Some(k) = &l.key {
                if !keep(k) { self.close(l.id); }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn layout_place_split_close() {
        let mut m = Mosaic::default();
        m.place("live:a");
        m.place("live:b");
        let (leaves, gutters) = m.layout(1160.0, 770.0);
        assert_eq!(leaves.len(), 2);
        assert_eq!(gutters.len(), 1);
        assert_eq!(leaves[0].x, PAD);
        assert!((leaves[0].w - leaves[1].w).abs() < 1.0);
        assert!((leaves[1].x - (leaves[0].x + leaves[0].w + GUTTER)).abs() < 0.01);
        // Drag the gutter right by 100px.
        let g = &gutters[0];
        m.drag(g.split, g.index, 100.0, g.span);
        let (l2, _) = m.layout(1160.0, 770.0);
        assert!((l2[0].w - leaves[0].w - 100.0).abs() < 0.5);
        // A third pane, then close the first.
        m.place("live:c");
        assert_eq!(m.keys(), vec!["live:a", "live:b", "live:c"]);
        let a = m.leaf_of("live:a").unwrap();
        m.close(a);
        assert_eq!(m.keys(), vec!["live:b", "live:c"]);
        // Narrow area: leaves keep 340px and the grid gets wider.
        assert!(m.content_width(500.0) >= 2.0 * MIN_W + GUTTER + 2.0 * PAD);
        // Round trip through JSON (saved per project).
        let j = serde_json::to_string(&m).unwrap();
        let back: Mosaic = serde_json::from_str(&j).unwrap();
        assert_eq!(back.keys(), m.keys());
    }

    #[test]
    fn split_down_and_retain() {
        let mut m = Mosaic::default();
        let first = m.place("live:a");
        let below = m.split(first, Dir::Col);
        m.assign(below, Some("pend:1".into()));
        let (leaves, gutters) = m.layout(800.0, 600.0);
        assert_eq!(leaves.len(), 2);
        assert_eq!(gutters[0].dir, Dir::Col);
        assert!(leaves[1].y > leaves[0].y);
        m.retain(|k| k != "live:a");
        assert_eq!(m.keys(), vec!["pend:1"]);
    }

    #[test]
    fn pin_fixes_size_and_locks_dividers() {
        let mut m = Mosaic::default();
        m.place("live:a");
        m.place("live:b");
        m.place("live:c");
        let (leaves, _) = m.layout(1400.0, 800.0);
        let a = leaves[0].id;
        m.toggle_pin(a, 400.4, 788.0);
        assert_eq!(m.pin_of("live:a"), Some(Pin { w: 400.0, h: 788.0 }));
        let (leaves, gutters) = m.layout(1400.0, 800.0);
        assert!(leaves[0].pinned);
        assert_eq!(leaves[0].w, 400.0);
        // The others share the rest evenly.
        let rest = 1400.0 - 2.0 * PAD - 2.0 * GUTTER - 400.0;
        assert!((leaves[1].w - rest / 2.0).abs() < 0.5);
        // The divider by the pinned pane is locked, the other isn't.
        assert!(gutters[0].locked && !gutters[1].locked);
        let before = leaves[0].w;
        m.drag(gutters[0].split, 0, 120.0, gutters[0].span);
        assert_eq!(m.layout(1400.0, 800.0).0[0].w, before);
        // The pin survives JSON (it is saved) and a preset.
        let back: Mosaic = serde_json::from_str(&serde_json::to_string(&m).unwrap()).unwrap();
        assert_eq!(back.pin_of("live:a"), Some(Pin { w: 400.0, h: 788.0 }));
        assert_eq!(m.preset_from("nonsense", &[]).keys(), m.keys());
        let p = m.preset_from("cols3", &[]);
        assert_eq!(p.pin_of("live:a"), Some(Pin { w: 400.0, h: 788.0 }));
        // Unpin: back to shares.
        m.toggle_pin(a, 0.0, 0.0);
        assert_eq!(m.pin_of("live:a"), None);
        assert!(!serde_json::to_string(&m).unwrap().contains("pin"));
    }

    #[test]
    fn maximize_then_even() {
        let mut m = Mosaic::default();
        m.place("live:a");
        // A lone pane: nothing happens.
        let lone = m.leaf_of("live:a").unwrap();
        m.maximize(lone);
        assert_eq!(m.keys(), vec!["live:a"]);
        m.place("live:b");
        let a = m.leaf_of("live:a").unwrap();
        m.maximize(a);
        let Node::Split { sizes, .. } = &m.root else { panic!() };
        assert_eq!(sizes, &vec![92.0, 8.0]);
        m.maximize(a);
        let Node::Split { sizes, .. } = &m.root else { panic!() };
        assert_eq!(sizes, &vec![50.0, 50.0]);
        // In 1400px, the small one sits at its 340px floor.
        m.maximize(a);
        let (leaves, _) = m.layout(1154.0, 770.0);
        assert_eq!(leaves[1].w, MIN_W);
    }

    /// The tree as the spec writes it: row[a, col[b, ∅]].
    fn shape(n: &Node) -> String {
        match n {
            Node::Leaf { key: Some(k), .. } => k.trim_start_matches("live:").to_string(),
            Node::Leaf { .. } => "∅".into(),
            Node::Split { dir, kids, .. } => format!("{}[{}]", if *dir == Dir::Row { "row" } else { "col" }, kids.iter().map(shape).collect::<Vec<_>>().join(", ")),
        }
    }

    fn keys(n: usize) -> Vec<String> { (0..n).map(|i| format!("live:{i}")).collect() }

    #[test]
    fn presets_as_the_web() {
        let cases = [
            (4, "cols2", "row[0, 1, 2, 3]"), (4, "cols3", "row[0, 1, 2, 3]"),
            (4, "cross4", "row[col[0, 2], col[1, 3]]"),
            (4, "left-right2", "row[0, col[1, 2], 3]"), (4, "top-bottom2", "col[0, row[1, 2], 3]"),
            (3, "cross4", "row[col[0, 2], col[1, ∅]]"), (3, "top-bottom2", "col[0, row[1, 2]]"),
            (2, "cols3", "row[0, 1, ∅]"), (2, "cross4", "row[col[0, ∅], col[1, ∅]]"),
            (2, "left-right2", "row[0, col[1, ∅]]"), (2, "top-bottom2", "col[0, row[1, ∅]]"),
            (1, "cols2", "row[0, ∅]"), (1, "cols3", "row[0, ∅, ∅]"), (1, "cross4", "row[col[0, ∅], col[∅, ∅]]"),
        ];
        for (n, name, want) in cases {
            let m = Mosaic::preset(name, keys(n));
            assert_eq!(shape(&m.root), want, "{n} chats, {name}");
        }
        // Even sizes, and the 3-chat cross's geometry (spec: 570.5×378.5 leaves).
        let m = Mosaic::preset("cross4", keys(3));
        let (leaves, _) = m.layout(1160.0, 776.0);
        assert!((leaves[0].w - 570.5).abs() < 0.01 && (leaves[0].h - 378.5).abs() < 0.01);
        assert!((leaves[2].x - 823.5 + 240.0).abs() < 0.01, "{:?}", leaves[2]);
        // Four from left-right2: 378 wide, the root's sizes even.
        let m = Mosaic::preset("left-right2", keys(4));
        let (leaves, _) = m.layout(1160.0, 776.0);
        assert!((leaves[0].w - 378.0).abs() < 0.01 && (leaves[3].x - (1016.0 - 240.0)).abs() < 0.01, "{leaves:?}");
    }

    #[test]
    fn drop_swaps_or_moves() {
        // row[col[A, B], col[C, ∅]]: drag B onto ∅ gives row[A, col[C, B]].
        let mut m = Mosaic::preset("cross4", vec!["live:A".into(), "live:C".into(), "live:B".into()]);
        assert_eq!(shape(&m.root), "row[col[A, B], col[C, ∅]]");
        let (leaves, _) = m.layout(1160.0, 776.0);
        let id = |k: Option<&str>| leaves.iter().find(|l| l.key.as_deref() == k).unwrap().id;
        assert_eq!(m.drop_on(id(Some("live:B")), id(None)), Dropped::Moved);
        assert_eq!(shape(&m.root), "row[A, col[C, B]]");
        // A swap trades the panes; each leaf keeps its pin and size.
        let (leaves, _) = m.layout(1160.0, 776.0);
        let id = |k: &str| leaves.iter().find(|l| l.key.as_deref() == Some(k)).unwrap().id;
        let (a, c) = (id("live:A"), id("live:C"));
        assert_eq!(m.drop_on(c, a), Dropped::Swapped);
        assert_eq!(shape(&m.root), "row[C, col[A, B]]");
        // On itself: nothing. A pinned pane is refused; a pinned target takes nothing.
        assert_eq!(m.drop_on(a, a), Dropped::Nothing);
        m.toggle_pin(a, 400.0, 700.0);
        assert_eq!(m.drop_on(a, c), Dropped::Pinned);
        assert_eq!(m.drop_on(c, a), Dropped::Nothing);
        assert_eq!(shape(&m.root), "row[C, col[A, B]]");
    }

    #[test]
    fn split_close_place_and_fit_even_out() {
        // Split down on A of row[A, col[C, B]]: row[col[A, ∅], col[C, B]];
        // then split right on C: row[col[A, ∅], col[row[C, ∅], B]].
        let mut m = Mosaic::preset("left-right2", vec!["live:A".into(), "live:C".into(), "live:B".into()]);
        let id = |m: &Mosaic, k: &str| m.leaf_of(k).unwrap();
        m.split(id(&m, "live:A"), Dir::Col);
        assert_eq!(shape(&m.root), "row[col[A, ∅], col[C, B]]");
        m.split(id(&m, "live:C"), Dir::Row);
        assert_eq!(shape(&m.root), "row[col[A, ∅], col[row[C, ∅], B]]");
        // A sibling in a same-direction split: sizes even.
        let mut r = Mosaic::preset("cols2", vec!["live:A".into(), "live:B".into()]);
        r.split(id(&r, "live:A"), Dir::Row);
        let Node::Split { sizes, .. } = &r.root else { panic!() };
        assert!(sizes.iter().all(|s| (s - 100.0 / 3.0).abs() < 1e-3));
        // Closing: even again, a one-child split hoisted.
        r.close(id(&r, "live:B"));
        let Node::Split { sizes, .. } = &r.root else { panic!() };
        assert_eq!(sizes, &vec![50.0, 50.0]);
        // A new pane fills the first empty leaf, else goes on the root, even.
        let mut p = Mosaic::preset("cols2", vec!["live:A".into(), "live:B".into()]);
        p.place("live:C");
        assert_eq!(shape(&p.root), "row[A, B, C]");
        let Node::Split { sizes, .. } = &p.root else { panic!() };
        assert!(sizes.iter().all(|s| (s - 100.0 / 3.0).abs() < 1e-3));
        // Fit: every split even, all the way down.
        let (_, gutters) = m.layout(1160.0, 776.0);
        let g = &gutters[0];
        m.drag(g.split, g.index, 120.0, g.span);
        m.fit();
        fn all_even(n: &Node) -> bool {
            match n { Node::Leaf { .. } => true, Node::Split { sizes, kids, .. } => sizes.iter().all(|s| (s - 100.0 / kids.len() as f32).abs() < 1e-3) && kids.iter().all(all_even) }
        }
        assert!(all_even(&m.root));
    }

    #[test]
    fn flex_floors_as_css() {
        // Four leaves at [45, 5, 25, 25] in a 1400px window: 1160 of grid, 1148
        // inside its padding. The floors need 4 × 340 + 3 × 7 = 1381, so the
        // row is that wide, and every leaf ends at its 340 floor (the web's
        // x246/593/940/1287).
        let mut m = Mosaic::preset("cols3", keys(4));
        if let Node::Split { sizes, .. } = &mut m.root { *sizes = vec![45.0, 5.0, 25.0, 25.0]; }
        let cw = m.content_width(1160.0);
        assert!((cw - 1393.0).abs() < 0.01);
        let (leaves, _) = m.layout(cw, 776.0);
        for (l, x) in leaves.iter().zip([246.0, 593.0, 940.0, 1287.0]) {
            assert!((l.w - 340.0).abs() < 0.01 && (l.x + 240.0 - x).abs() < 0.01, "{leaves:?}");
        }
        // The resolution itself: shares, then freeze what falls under its floor,
        // share again.
        let l = flex_lens(1360.0, &[45.0, 5.0, 25.0, 25.0], &[None; 4], &[340.0; 4]);
        assert!(l.iter().all(|w| (w - 340.0).abs() < 0.01), "{l:?}");
        let l = flex_lens(1000.0, &[60.0, 20.0, 20.0], &[None; 3], &[340.0; 3]);
        assert_eq!(l, vec![340.0, 340.0, 340.0]);
        let l = flex_lens(1200.0, &[60.0, 20.0, 20.0], &[None; 3], &[340.0; 3]);
        assert!((l[0] - 520.0).abs() < 0.01 && l[1] == 340.0 && l[2] == 340.0, "{l:?}");
        let l = flex_lens(800.0, &[1.0, 1.0], &[Some(300.0), None], &[340.0, 340.0]);
        assert_eq!(l, vec![300.0, 500.0]);
    }

    #[test]
    fn gutter_drag_as_the_web() {
        // From four 340s at 25% each: +100px on the first gutter. The web's
        // arithmetic gives 25 + 100/680 × 50 = 32.35 and 17.65, and every leaf
        // stays at 340 throughout.
        let mut m = Mosaic::preset("cols3", keys(4));
        let cw = m.content_width(1160.0);
        let (_, gutters) = m.layout(cw, 776.0);
        let g = &gutters[0];
        let s0 = m.shares(g.split).unwrap();
        for step in 1..=10 {
            m.drag_from(g.split, 0, s0[0], s0[1], g.span - GUTTER, step as f32 * 10.0);
            let (leaves, _) = m.layout(m.content_width(1160.0), 776.0);
            assert!(leaves.iter().all(|l| (l.w - 340.0).abs() < 0.01), "step {step}: {leaves:?}");
        }
        let s = m.shares(g.split).unwrap();
        assert!((s[0] - 32.35).abs() < 0.01 && (s[1] - 17.65).abs() < 0.01, "{s:?}");
        // Clamped to 10–90% of the pair.
        m.drag_from(g.split, 0, s0[0], s0[1], g.span - GUTTER, 10_000.0);
        let s = m.shares(g.split).unwrap();
        assert!((s[0] - 45.0).abs() < 0.01 && (s[1] - 5.0).abs() < 0.01, "{s:?}");
    }

    fn out(keys: &[&str]) -> HashSet<String> { keys.iter().map(|k| k.to_string()).collect() }

    /// The laid-out leaves' keys and widths, and the gutters' pairs.
    fn laid(m: &Mosaic, o: &HashSet<String>) -> (Vec<(String, f32)>, Vec<(u32, u32)>) {
        let (l, g) = m.layout_without(1160.0, 776.0, o);
        (l.iter().map(|l| (l.key.clone().unwrap_or_default().trim_start_matches("live:").to_string(), l.w)).collect(), g.iter().map(|g| (g.a, g.b)).collect())
    }

    #[test]
    fn layout_without_leaves_panes_out() {
        let m = Mosaic::preset("cols3", keys(3));
        let id = |k: &str| m.leaf_of(k).unwrap();
        // None out: the same as layout, and the gutters name their pairs.
        let (all, gs) = m.layout(1160.0, 776.0);
        assert_eq!(m.layout_without(1160.0, 776.0, &out(&[])), (all.clone(), gs.clone()));
        assert_eq!(gs.iter().map(|g| (g.a, g.b)).collect::<Vec<_>>(), vec![(id("live:0"), id("live:1")), (id("live:1"), id("live:2"))]);
        let two = (1160.0 - 2.0 * PAD - GUTTER) / 2.0;
        // The first, the middle, the last out: two panes share the row, one gutter between them.
        for (gone, left, right) in [("live:0", "1", "2"), ("live:1", "0", "2"), ("live:2", "0", "1")] {
            let (l, g) = laid(&m, &out(&[gone]));
            assert_eq!(l.iter().map(|x| x.0.as_str()).collect::<Vec<_>>(), vec![left, right], "{gone}");
            assert!(l.iter().all(|x| (x.1 - two).abs() < 0.01), "{gone}: {l:?}");
            assert_eq!(g, vec![(id(&format!("live:{left}")), id(&format!("live:{right}")))], "{gone}");
        }
        // The shares are not changed by leaving a pane out.
        assert_eq!(m.shares(gs[0].split).unwrap(), vec![100.0 / 3.0; 3]);
        assert_eq!(m.keys_here(&out(&["live:1"])), vec!["live:0", "live:2"]);
        assert_eq!(m.keys().len(), 3);
        // All out: nothing laid out, no gutter; the grid needs no width.
        let (l, g) = m.layout_without(1160.0, 776.0, &out(&["live:0", "live:1", "live:2"]));
        assert!(l.is_empty() && g.is_empty());
        assert_eq!(m.content_width_without(500.0, &out(&["live:0", "live:1", "live:2"])), 500.0);
        // Out panes need no width: two left fit in 700.
        assert_eq!(m.content_width_without(500.0, &out(&["live:0"])), 2.0 * MIN_W + GUTTER + 2.0 * PAD);
    }

    #[test]
    fn layout_without_a_whole_split() {
        // row[0, col[1, 2], 3]: with 1 and 2 out the column takes nothing.
        let m = Mosaic::preset("left-right2", keys(4));
        let (l, g) = laid(&m, &out(&["live:1", "live:2"]));
        assert_eq!(l.iter().map(|x| x.0.as_str()).collect::<Vec<_>>(), vec!["0", "3"]);
        let two = (1160.0 - 2.0 * PAD - GUTTER) / 2.0;
        assert!(l.iter().all(|x| (x.1 - two).abs() < 0.01), "{l:?}");
        assert_eq!(g.len(), 1);
        assert_eq!(g[0], (m.leaf_of("live:0").unwrap(), m.leaf_of("live:3").unwrap()));
        // One of the column's two out: the other has the column to itself, no gutter in it.
        let (l, g) = m.layout_without(1160.0, 776.0, &out(&["live:1"]));
        let two_h = l.iter().find(|x| x.key.as_deref() == Some("live:2")).unwrap().h;
        assert!((two_h - (776.0 - 2.0 * PAD)).abs() < 0.01);
        assert!(g.iter().all(|g| g.dir == Dir::Row));
        // An empty leaf is never out.
        let e = Mosaic::preset("cols2", keys(1));
        assert_eq!(e.layout_without(1160.0, 776.0, &out(&["live:0"])).0.len(), 1);
    }

    #[test]
    fn layout_without_a_pinned_neighbour_and_a_drag_across_the_gap() {
        let mut m = Mosaic::preset("cols3", keys(3));
        let (a, b, c) = (m.leaf_of("live:0").unwrap(), m.leaf_of("live:1").unwrap(), m.leaf_of("live:2").unwrap());
        // With 1 out, 0 and 2 stand side by side: their gutter is locked once 0 is pinned.
        m.toggle_pin(a, 400.0, 760.0);
        let (l, g) = m.layout_without(1160.0, 776.0, &out(&["live:1"]));
        assert_eq!(l[0].w, 400.0);
        assert!((l[1].w - (1160.0 - 2.0 * PAD - GUTTER - 400.0)).abs() < 0.01);
        assert!(g[0].locked && g[0].a == a && g[0].b == c);
        m.toggle_pin(a, 0.0, 0.0);
        // The gutter across the gap moves 0's and 2's shares only; 1 keeps its own.
        let (_, g) = m.layout_without(1160.0, 776.0, &out(&["live:1"]));
        let g = &g[0];
        let (a0, b0) = m.pair_shares(g.split, g.a, g.b).unwrap();
        m.drag_pair(g.split, g.a, g.b, a0, b0, g.span - GUTTER, 100.0);
        let s = m.shares(g.split).unwrap();
        assert!((s[1] - 100.0 / 3.0).abs() < 1e-3, "{s:?}");
        assert!((s[0] + s[2] - 200.0 / 3.0).abs() < 1e-3 && s[0] > s[2], "{s:?}");
        let (l, _) = m.layout_without(1160.0, 776.0, &out(&["live:1"]));
        assert!((l[0].w - l[1].w - 200.0).abs() < 0.5, "{l:?}");
        // Double-click on it: the two even again.
        m.even_pair(g.split, g.a, g.b);
        let s = m.shares(g.split).unwrap();
        assert!((s[0] - s[2]).abs() < 1e-3 && (s[1] - 100.0 / 3.0).abs() < 1e-3);
        let _ = b;
    }

    #[test]
    fn move_left_and_right_by_what_is_laid_out() {
        let mut m = Mosaic::preset("cols3", keys(3));
        assert_eq!(m.move_by("live:0", -1, &out(&[])), Moved::Edge);
        assert!(!m.can_move("live:0", -1, &out(&[])) && m.can_move("live:0", 1, &out(&[])));
        assert_eq!(m.move_by("live:0", 1, &out(&[])), Moved::Yes);
        assert_eq!(m.keys(), vec!["live:1", "live:0", "live:2"]);
        // With the middle out, the first trades with the last.
        assert_eq!(m.move_by("live:1", 1, &out(&["live:0"])), Moved::Yes);
        assert_eq!(m.keys(), vec!["live:2", "live:0", "live:1"]);
        // A pinned pane stays, and so does its neighbour.
        let p = m.leaf_of("live:0").unwrap();
        m.toggle_pin(p, 400.0, 700.0);
        assert_eq!(m.move_by("live:0", 1, &out(&[])), Moved::Pinned);
        assert_eq!(m.move_by("live:2", 1, &out(&[])), Moved::Pinned);
        // Share the width out again with one out: the others even, its share kept.
        let mut f = Mosaic::preset("cols3", keys(3));
        if let Node::Split { sizes, .. } = &mut f.root { *sizes = vec![50.0, 20.0, 30.0]; }
        f.fit_without(&out(&["live:1"]));
        let Node::Split { sizes, .. } = &f.root else { panic!() };
        assert_eq!(sizes, &vec![40.0, 20.0, 40.0]);
    }


    /// N2 (redesign-8.md): a session.json written by today's client (its
    /// layouts as they were on 24 Dec, the project names and the sign-in's
    /// fields blanked) opens as before, and what this client writes back an
    /// older one reads: the same fields, the same tree.
    #[test]
    fn todays_session_json_opens_as_before_and_an_older_client_reads_ours() {
        fn fields(v: &serde_json::Value, out: &mut std::collections::BTreeSet<String>) {
            match v {
                serde_json::Value::Object(m) => for (k, x) in m { out.insert(k.clone()); fields(x, out); },
                serde_json::Value::Array(a) => for x in a { fields(x, out); },
                _ => {}
            }
        }
        let raw = include_str!("../tests/fixtures/session-2026-12-24.json");
        let saved: crate::store::Saved = serde_json::from_str(raw).expect("today's session.json");
        assert!(saved.layouts.len() >= 12, "{}", saved.layouts.len());
        let known: std::collections::BTreeSet<String> = ["root", "next_id", "t", "_id", "dir", "sizes", "kids", "key", "pin", "w", "h"].iter().map(|s| s.to_string()).collect();
        let none = HashSet::new();
        for (p, v) in &saved.layouts {
            let m: Mosaic = serde_json::from_value(v.clone()).unwrap_or_else(|e| panic!("{p}: {e}"));
            // Opens as before: nothing held elsewhere, the same rectangles.
            assert_eq!(m.layout_without(1440.0, 860.0, &none), m.layout(1440.0, 860.0), "{p}");
            assert_eq!(m.keys_here(&none), m.keys(), "{p}");
            assert_eq!(m.content_width_without(1440.0, &none), m.content_width(1440.0), "{p}");
            // Written back, it reads as the same tree, with the same fields.
            let back = serde_json::to_value(&m).unwrap();
            let (mut a, mut b) = (Default::default(), Default::default());
            fields(v, &mut a);
            fields(&back, &mut b);
            assert_eq!(a, b, "{p}");
            assert_eq!(serde_json::from_value::<Mosaic>(back).unwrap().root, m.root, "{p}");
            // After this client's own changes (Move, Share the width out
            // again, a pin), still only what an older client knows.
            let mut n = m.clone();
            for k in n.keys() { let _ = n.move_by(&k, 1, &none); }
            n.fit_without(&none);
            if let Some(l) = n.layout(1440.0, 860.0).0.into_iter().find(|l| l.key.is_some()) { n.toggle_pin(l.id, l.w, l.h); }
            let ours = serde_json::to_value(&n).unwrap();
            let mut f = Default::default();
            fields(&ours, &mut f);
            assert!(f.is_subset(&known), "{p}: {f:?}");
            assert_eq!(serde_json::from_value::<Mosaic>(ours).unwrap().root, n.root, "{p}");
        }
        // The pinned pane of today's file keeps its size.
        let pinned: Mosaic = serde_json::from_value(saved.layouts["project-pinned"].clone()).unwrap();
        assert_eq!(pinned.pin_of("term:0c1d2e3f40516273"), Some(Pin { w: 420.0, h: 610.0 }));
    }
}
