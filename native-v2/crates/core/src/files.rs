//! Files' own rules, pure (docs/build/redesign-8-4a.md section 12; the web's
//! app/vendor/crundi-files.js, Android's ui/workspace/files/FileNames.kt and
//! FileDoc.kt): paths of both slashes, a path as it is said, crumbs, the
//! icon of a type, sizes, names that are refused, a text's own line ends,
//! what follows a rename or a move, and where the file windows stand.
//!
//! A path is the server's own and absolute, with either slash: the server
//! may be a Windows PC.

// ─── Paths ───

fn cut(p: &str) -> Option<usize> { p.rfind(['/', '\\']) }

/// The last part of a path (one that ends in a slash: the folder's name).
pub fn base_name(path: &str) -> &str {
    let mut p = path;
    while p.len() > 1 && cut(p) == Some(p.len() - 1) { p = &p[..p.len() - 1]; }
    cut(p).map_or(p, |i| &p[i + 1..])
}

/// The folder a path stands in, "" when it has none.
pub fn parent_of(path: &str) -> &str {
    match cut(path) {
        Some(0) => &path[..1],
        // "C:\a" stands in "C:\", not in "C:".
        Some(i) if path[..i].ends_with(':') => &path[..=i],
        Some(i) => &path[..i],
        None => "",
    }
}

/// With "/" and no slash at its end: for comparing.
pub fn norm(path: &str) -> String { path.replace('\\', "/").trim_end_matches('/').to_string() }

pub fn same(a: &str, b: &str) -> bool { norm(a) == norm(b) }

/// `path` is `dir` or stands somewhere in it.
pub fn under(dir: &str, path: &str) -> bool {
    let (a, b) = (norm(dir), norm(path));
    b.strip_prefix(a.as_str()).is_some_and(|r| r.is_empty() || r.starts_with('/'))
}

pub fn is_absolute(path: &str) -> bool {
    let b = path.as_bytes();
    let slash = |i: usize| matches!(b.get(i), Some(b'/' | b'\\'));
    slash(0) || (b.first().is_some_and(u8::is_ascii_alphabetic) && b.get(1) == Some(&b':') && slash(2))
}

/// `name` (it may be a path of its own with "/") in `dir`, with the slash `dir` uses.
pub fn join(dir: &str, name: &str) -> String {
    let sep = if dir.contains('\\') && !dir.contains('/') { "\\" } else { "/" };
    format!("{}{sep}{}", dir.trim_end_matches(['/', '\\']), name.replace('/', sep))
}

/// A path as it is said: from the project's folder (`root`) when it is inside it ("" for that folder itself).
pub fn rel(root: &str, path: &str) -> String {
    let p = norm(path);
    if root.is_empty() || !is_absolute(path) || !under(root, path) { return p; }
    p[norm(root).len()..].trim_start_matches('/').to_string()
}

/// A folder as it is said: the project's own by its name.
pub fn said_folder(root: &str, dir: &str) -> String {
    let r = rel(root, dir);
    if !r.is_empty() { return r; }
    let b = base_name(dir);
    if b.is_empty() { dir.to_string() } else { b.to_string() }
}

/// What stood at `from` stands at `to` now: `path` with it, if it was there or under it (else None).
pub fn moved(path: &str, from: &str, to: &str) -> Option<String> {
    let from = from.trim_end_matches(['/', '\\']);
    if path.is_empty() || from.is_empty() || !under(from, path) { return None; }
    Some(format!("{}{}", to.trim_end_matches(['/', '\\']), path.get(from.len()..).unwrap_or_default()))
}

/// Open files, chosen rows, a cut mark and unfolded folders after a rename or a move: which of them changed.
pub fn follow<'a>(paths: impl IntoIterator<Item = &'a mut String>, from: &str, to: &str) -> usize {
    let mut n = 0;
    for p in paths { if let Some(q) = moved(p, from, to) { if q != *p { *p = q; n += 1; } } }
    n
}

/// One step of the folder's path, each a place to go to.
#[derive(Clone, Debug, PartialEq)]
pub struct Crumb { pub name: String, pub path: String }

/// The bar's steps, and the folders above the project that a narrow bar keeps behind "…". `all`: the server's, from the
/// disk's root; `root`: the project's folder; `lost`: a folder asked for that could not be read, said last; `confined`:
/// a collaborator, who has none above.
pub fn crumbs(all: &[Crumb], root: &str, here: &str, lost: Option<&str>, wide: bool, confined: bool) -> (Vec<Crumb>, Vec<Crumb>) {
    let mut all = all.to_vec();
    if let Some(l) = lost {
        if !(under(here, l) && !same(here, l)) { all.clear(); }
        all.push(Crumb { name: base_name(l).into(), path: l.into() });
    }
    if all.is_empty() { return (vec![], vec![Crumb { name: if here.is_empty() { "/".into() } else { here.into() }, path: here.into() }]); }
    let mut n = if root.is_empty() { 0 } else { all.iter().filter(|c| under(&c.path, root) && !same(&c.path, root)).count() };
    if n == all.len() { n = 0; }
    let steps = all.split_off(n);
    match (confined, wide) {
        (true, _) => (vec![], steps),
        (_, true) => (vec![], all.into_iter().chain(steps).collect()),
        _ => (all, steps),
    }
}

// ─── Names, sizes, kinds ───

/// A name's type in small letters, "" for none (".env" has none).
pub fn ext_of(name: &str) -> String {
    let n = base_name(name).to_lowercase();
    match n.rfind('.') { Some(i) if i > 0 => n[i + 1..].to_string(), _ => String::new() }
}

/// What is wrong with a new name: one name in the folder, never a path. The server says the same.
pub fn bad_name(name: &str) -> Option<&'static str> {
    if name.contains(['/', '\\']) { return Some("A name cannot contain / or \\"); }
    if name == "." || name == ".." { return Some("That name is not allowed"); }
    None
}

/// "0 B", "412 B", "3.1 KB", "88 KB", "3.4 MB": one figure after the point under ten. "" for a size not known.
pub fn size(bytes: i64) -> String {
    if bytes < 0 { return String::new(); }
    if bytes < 1024 { return format!("{bytes} B"); }
    let units = ["KB", "MB", "GB", "TB"];
    let (mut n, mut i) = (bytes as f64 / 1024., 0);
    while n >= 1023.5 && i + 1 < units.len() { n /= 1024.; i += 1; }
    // A half goes up, as the web's toFixed and Math.round do it.
    if n < 10. { format!("{:.1} {}", (n * 10. + 0.5).floor() / 10., units[i]) } else { format!("{} {}", (n + 0.5).floor(), units[i]) }
}

/// How a file opens.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind { Text, Picture, Pdf }

const PICTURES: &str = "png jpg jpeg gif webp bmp ico svg avif";
/// Never text, whatever their first bytes: said at once, without fetching them.
const BINARY: &str = "zip gz tgz bz2 xz 7z rar tar jar war apk aab ipa dmg iso exe msi dll so dylib a o obj lib bin class pyc wasm db sqlite sqlite3 mdb \
    mp3 m4a aac ogg oga opus flac wav wma mp4 m4v mov avi mkv webm mpg mpeg woff woff2 ttf otf eot psd ai sketch fig heic tif tiff raw \
    doc docx xls xlsx ppt pptx odt ods odp keystore jks p12 pfx";
/// The set's icon by type; a later line wins over an earlier one, as in the web's table.
const ICONS: [(&str, &str); 13] = [
    ("code", "js mjs cjs ts mts cts tsx jsx json jsonl html htm css scss sass less py pyw go rs java kt kts c h cc cpp cxx hpp cs swift rb php lua sql vue svelte xml scala dart r pl ex exs clj wat graphql proto"),
    ("terminal", "sh bash zsh fish ps1 psm1 bat cmd"),
    ("settings", "yml yaml toml ini conf cfg env properties editorconfig example plist"),
    ("file-text", "md mdx markdown txt rst tex doc docx odt rtf"),
    ("list", "log csv tsv xls xlsx ods"),
    ("image", "png jpg jpeg gif webp bmp ico svg avif heic tif tiff psd"),
    ("book", "pdf epub"),
    ("archive", "zip gz tgz bz2 xz 7z rar tar jar apk aab dmg iso"),
    ("database", "db sqlite sqlite3 mdb"),
    ("music", "mp3 m4a aac ogg oga opus flac wav wma"),
    ("film", "mp4 m4v mov avi mkv webm mpg mpeg"),
    ("lock", "lock pem key crt cer p12 pfx keystore jks"),
    ("type", "woff woff2 ttf otf eot"),
];
fn in_set(set: &str, e: &str) -> bool { !e.is_empty() && set.split_ascii_whitespace().any(|x| x == e) }

pub fn kind(name: &str) -> Kind {
    let e = ext_of(name);
    if in_set(PICTURES, &e) { Kind::Picture } else if e == "pdf" { Kind::Pdf } else { Kind::Text }
}
pub fn is_binary(name: &str) -> bool { in_set(BINARY, &ext_of(name)) }
/// A picture whose file is text worth editing.
pub fn is_source_picture(name: &str) -> bool { ext_of(name) == "svg" }

/// A file's icon, by its name in Crundi's set (theme's `Ico::name`).
pub fn icon(name: &str, is_dir: bool) -> &'static str {
    if is_dir { return "folder"; }
    let b = base_name(name).to_lowercase();
    if b == "dockerfile" || b.starts_with("dockerfile.") { return "docker"; }
    if b == ".env" || b.starts_with(".env.") { return "settings"; }
    if b.starts_with(".git") { return "git-branch"; }
    if b == "package-lock.json" { return "lock"; }
    let e = ext_of(&b);
    ICONS.iter().rev().find(|(_, set)| in_set(set, &e)).map_or("file", |(i, _)| i)
}

// ─── Line ends ───

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Eol { Lf, CrLf, Cr }
impl Eol { pub fn text(self) -> &'static str { match self { Eol::Lf => "\n", Eol::CrLf => "\r\n", Eol::Cr => "\r" } } }

/// How a text's lines end: the way most of them do and, only where they differ, each line's own. An editor's lines end
/// in "\n"; the file's own ends are put back when it is saved, so a save changes no line that was not touched.
#[derive(Clone, Debug, PartialEq)]
pub struct LineEnds { pub most: Eol, pub each: Option<Vec<Eol>> }
impl Default for LineEnds { fn default() -> Self { LineEnds { most: Eol::Lf, each: None } } }

impl LineEnds {
    pub fn of(s: &str) -> LineEnds {
        if !s.contains('\r') { return LineEnds::default(); }
        let b = s.as_bytes();
        let (mut all, mut i) = (vec![], 0);
        while i < b.len() {
            match b[i] {
                b'\r' if b.get(i + 1) == Some(&b'\n') => { all.push(Eol::CrLf); i += 1; }
                b'\r' => all.push(Eol::Cr),
                b'\n' => all.push(Eol::Lf),
                _ => {}
            }
            i += 1;
        }
        let n = |e: Eol| all.iter().filter(|x| **x == e).count();
        // As many of two kinds: "\n" where it is one of them.
        let most = [Eol::CrLf, Eol::Cr].into_iter().fold(Eol::Lf, |m, e| if n(e) > n(m) { e } else { m });
        let mixed = n(most) != all.len();
        LineEnds { most, each: mixed.then_some(all) }
    }

    /// `text` with these ends. Its lines end in "\n" (an editor's); any other
    /// end in it (a paste keeps "\r\n" on X11 and Windows) is one too.
    pub fn put(&self, text: &str) -> String {
        let lf = to_lf(text);
        let text = lf.as_str();
        let Some(each) = &self.each else { return if self.most == Eol::Lf { text.to_string() } else { text.replace('\n', self.most.text()) } };
        let mut out = String::with_capacity(text.len() + each.len());
        for (i, line) in text.split('\n').enumerate() {
            if i > 0 { out.push_str(each.get(i - 1).unwrap_or(&self.most).text()); }
            out.push_str(line);
        }
        out
    }

    /// The ends after a change of `was` to `now`: a line that was not touched keeps its own, a new one has the usual.
    pub fn over(&self, was: &str, now: &str) -> LineEnds {
        let Some(e) = &self.each else { return self.clone() };
        let (was, now) = (to_lf(was), to_lf(now));
        let (w, n) = (was.as_bytes(), now.as_bytes());
        let a = w.iter().zip(n).take_while(|(x, y)| x == y).count();
        let b = w[a..].iter().rev().zip(n[a..].iter().rev()).take_while(|(x, y)| x == y).count();
        let lines = |s: &[u8]| s.iter().filter(|c| **c == b'\n').count();
        let (before, after, fresh) = (lines(&w[..a]), lines(&w[w.len() - b..]), lines(&n[a..n.len() - b]));
        if before + after > e.len() || fresh + before + after == e.len() { return self.clone(); }
        let mut each = e[..before].to_vec();
        each.extend(std::iter::repeat_n(self.most, fresh));
        each.extend_from_slice(&e[e.len() - after..]);
        LineEnds { most: self.most, each: Some(each) }
    }
}

/// A text as an editor holds it: every line ends in "\n".
pub fn to_lf(s: &str) -> String { if s.contains('\r') { s.replace("\r\n", "\n").replace('\r', "\n") } else { s.to_string() } }

// ─── The file windows: zones, arranging, sizing ───

/// The room kept over the windows, the least a window is, and how near an edge snaps (the theme's WS_WIN_*).
pub const WIN_TOP: f32 = 48.0;
pub const WIN_MIN_W: f32 = 360.0;
pub const WIN_MIN_H: f32 = 200.0;
pub const WIN_ZONE: f32 = 36.0;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Rect { pub x: f32, pub y: f32, pub w: f32, pub h: f32 }

/// A new window's place: 900 or 80% wide, 820 or 72% high, each next one 28 down and right, six then round again, and
/// never past the screen.
pub fn new_rect(n: u32, vw: f32, vh: f32) -> Rect {
    let step = 28.0 * (n % 6) as f32;
    let (w, h) = ((vw * 0.8).round().min(900.0).max(WIN_MIN_W), (vh * 0.72).round().min(820.0).max(WIN_MIN_H));
    Rect { x: ((vw * 0.18).round().max(40.0) + step).min((vw - w - 8.0).max(4.0)), y: (54.0 + step).min((vh - h - 8.0).max(WIN_TOP)), w, h }
}

/// A window that fills the screen: 48 down, 4 in, to the edges.
pub fn max_rect(vw: f32, vh: f32) -> Rect { Rect { x: 4.0, y: WIN_TOP, w: vw - 8.0, h: vh - WIN_TOP - 4.0 } }

/// A window dragged so that its corner is at (x, y): 80 of its head stay on the screen, and it never goes over the top bar.
pub fn dragged(r: Rect, x: f32, y: f32, vw: f32, vh: f32) -> Rect {
    Rect { x: x.min(vw - 80.0).max(80.0 - r.w), y: y.min(vh - 40.0).max(WIN_TOP), ..r }
}

/// The snap zone at a pointer (feZoneAt).
pub fn zone_at(x: f32, y: f32, vw: f32, vh: f32) -> Option<&'static str> {
    let (l, r, t, b) = (x < WIN_ZONE, x > vw - WIN_ZONE, y < WIN_ZONE, y > vh - WIN_ZONE);
    if t && l { return Some("tl"); } if t && r { return Some("tr"); }
    if b && l { return Some("bl"); } if b && r { return Some("br"); }
    if l { return Some("left"); } if r { return Some("right"); } if t { return Some("max"); }
    None
}

/// A zone's rect (feSnapRect).
pub fn snap_rect(zone: &str, vw: f32, vh: f32) -> Option<Rect> {
    let h = vh - WIN_TOP - 4.0;
    let w2 = vw / 2.0;
    let hh = h / 2.0 - 2.0;
    Some(match zone {
        "left" => Rect { x: 4.0, y: WIN_TOP, w: w2 - 6.0, h },
        "right" => Rect { x: w2 + 2.0, y: WIN_TOP, w: w2 - 6.0, h },
        "max" => Rect { x: 4.0, y: WIN_TOP, w: vw - 8.0, h },
        "tl" => Rect { x: 4.0, y: WIN_TOP, w: w2 - 6.0, h: hh },
        "tr" => Rect { x: w2 + 2.0, y: WIN_TOP, w: w2 - 6.0, h: hh },
        "bl" => Rect { x: 4.0, y: WIN_TOP + h / 2.0 + 2.0, w: w2 - 6.0, h: hh },
        "br" => Rect { x: w2 + 2.0, y: WIN_TOP + h / 2.0 + 2.0, w: w2 - 6.0, h: hh },
        _ => return None,
    })
}

/// Arrange's rects (feArrange) for n windows.
pub fn arrange_rects(mode: &str, n: usize, vw: f32, vh: f32) -> Vec<Rect> {
    let (gap, h) = (6.0, vh - WIN_TOP - 4.0);
    match mode {
        "cascade" => {
            let (dw, dh) = ((vw * 0.7).min(900.0), (vh * 0.7).min(760.0));
            (0..n).map(|i| { let off = 28.0 * (i % 8) as f32; Rect { x: 40.0 + off, y: WIN_TOP + off, w: dw, h: dh } }).collect()
        }
        "tile" => {
            let cw = (vw - gap) / n.max(1) as f32;
            (0..n).map(|i| Rect { x: gap / 2.0 + i as f32 * cw, y: WIN_TOP, w: cw - gap, h }).collect()
        }
        _ => {
            let cols = (n as f32).sqrt().ceil().max(1.0) as usize;
            let rows = n.div_ceil(cols).max(1);
            let cw = (vw - gap) / cols as f32;
            let ch = (h - gap * (rows as f32 - 1.0)) / rows as f32;
            (0..n).map(|i| { let (c, r) = (i % cols, i / cols); Rect { x: gap / 2.0 + c as f32 * cw, y: WIN_TOP + r as f32 * (ch + gap), w: cw - gap, h: ch } }).collect()
        }
    }
}

/// A window's eight edges: its four sides and its four corners, by the compass.
pub const EDGES: [&str; 8] = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

/// A resize by one of the eight, from where it started and by the pointer's travel: the other side stays where it is,
/// and the top never goes over the top bar.
pub fn resized(r: Rect, edge: &str, dx: f32, dy: f32) -> Rect {
    let mut n = r;
    if edge.contains('e') { n.w = (r.w + dx).max(WIN_MIN_W); }
    if edge.contains('s') { n.h = (r.h + dy).max(WIN_MIN_H); }
    if edge.contains('w') { n.w = (r.w - dx).max(WIN_MIN_W); n.x = r.x + r.w - n.w; }
    if edge.contains('n') { n.h = (r.h - dy).max(WIN_MIN_H).min((r.y + r.h - WIN_TOP).max(WIN_MIN_H)); n.y = r.y + r.h - n.h; }
    n
}

// ─── Find and replace in a text ───

/// How a text is looked for.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct FindBy { pub case: bool, pub word: bool, pub regex: bool }

fn pattern(what: &str, by: FindBy) -> syntect::parsing::Regex {
    let mut p = String::from(if by.case { "(?m)" } else { "(?mi)" });
    if by.regex { p.push_str(what); } else { for c in what.chars() { if !c.is_alphanumeric() && c.is_ascii() && !c.is_ascii_whitespace() && !c.is_ascii_control() { p.push('\\'); } p.push(c); } }
    syntect::parsing::Regex::new(p)
}

/// Whether both ends of a match stand at a word's edge.
fn whole(text: &str, at: &std::ops::Range<usize>) -> bool {
    let w = |c: Option<char>| c.is_some_and(|c| c.is_alphanumeric() || c == '_');
    let edge = |i: usize| !(w(text[..i].chars().next_back()) && w(text[i..].chars().next()));
    edge(at.start) && edge(at.end)
}

/// Every place `what` stands at, `most` at most, by bytes. None: a pattern that is not valid.
pub fn find_all(text: &str, what: &str, by: FindBy, most: usize) -> Option<Vec<std::ops::Range<usize>>> {
    if what.is_empty() { return Some(vec![]); }
    if by.regex && syntect::parsing::Regex::try_compile(&format!("(?m){what}")).is_some() { return None; }
    let (re, mut out, mut at) = (pattern(what, by), vec![], 0);
    let mut reg = syntect::parsing::Region::new();
    while at < text.len() && out.len() < most && re.search(text, at, text.len(), Some(&mut reg)) {
        let Some((a, b)) = reg.pos(0) else { break };
        // A match of nothing ("x*"): on by one letter.
        if a == b { at = b + text[b..].chars().next().map_or(1, char::len_utf8); continue; }
        if !by.word || whole(text, &(a..b)) { out.push(a..b); }
        at = b;
    }
    Some(out)
}

/// What takes a match's place: the words as they are, or in a pattern with its groups ("$1", "$&", "$$").
pub fn put_for(text: &str, hit: &std::ops::Range<usize>, what: &str, by: FindBy, with: &str) -> String {
    if !by.regex || !with.contains('$') { return with.to_string(); }
    let mut reg = syntect::parsing::Region::new();
    if !pattern(what, by).search(text, hit.start, text.len(), Some(&mut reg)) { return with.to_string(); }
    let (mut out, mut it) = (String::new(), with.chars().peekable());
    while let Some(c) = it.next() {
        if c != '$' { out.push(c); continue; }
        match it.peek().copied() {
            Some('$') => { it.next(); out.push('$'); }
            Some('&') => { it.next(); out.push_str(&text[hit.clone()]); }
            Some(d) if d.is_ascii_digit() => { it.next(); if let Some((a, b)) = reg.pos(d as usize - '0' as usize) { out.push_str(&text[a..b]); } }
            _ => out.push('$'),
        }
    }
    out
}

/// "3 of 18", "2 of 2000+", "None", "Not valid", or nothing with nothing to look for. `at`: from 0.
pub fn found_words(what: &str, hits: Option<usize>, at: usize, most: usize) -> String {
    match hits { _ if what.is_empty() => String::new(), None => "Not valid".into(), Some(0) => "None".into(), Some(n) => format!("{} of {n}{}", at + 1, if n >= most { "+" } else { "" }) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_of_both_slashes() {
        assert_eq!([base_name("/a/b.js"), base_name("C:\\a\\b.js"), base_name("/a/"), base_name("a"), base_name("/"), base_name("")], ["b.js", "b.js", "a", "a", "", ""]);
        assert_eq!([parent_of("/a/b"), parent_of("/a"), parent_of("C:\\a"), parent_of("C:\\a\\b"), parent_of("a")], ["/a", "/", "C:\\", "C:\\a", ""]);
        assert!(under("C:\\p", "C:/p/x") && under("/", "/a") && under("/a/", "/a") && !under("/a/b", "/a/bc"));
        assert!(same("C:\\p\\x\\", "C:/p/x") && !same("/a", "/A"));
        assert!(is_absolute("/a") && is_absolute("C:\\a") && is_absolute("c:/a") && is_absolute("\\\\nas\\x") && !is_absolute("a/b") && !is_absolute("C:") && !is_absolute(""));
        assert_eq!([join("C:\\p", "x"), join("/p/", "x"), join("C:\\p", "a/b"), join("/", "x")], ["C:\\p\\x", "/p/x", "C:\\p\\a\\b", "/x"]);
        // A letter of more than one byte beside a slash.
        assert_eq!((base_name("/é/ü.md"), parent_of("/é/ü.md")), ("ü.md", "/é"));
    }

    #[test]
    fn paths_as_they_are_said() {
        assert_eq!([rel("/p", "/p/src/a.js"), rel("/p", "/q/a"), rel("/p/", "/p"), rel("", "/p/a"), rel("C:\\p", "C:\\p\\src\\a.js"), rel("/p", "src/a.js")], ["src/a.js", "/q/a", "", "/p/a", "src/a.js", "src/a.js"]);
        assert_eq!([said_folder("/x/p", "/x/p"), said_folder("/x/p", "/x/p/src"), said_folder("", "/")], ["p", "src", "/"]);
    }

    #[test]
    fn open_files_follow_a_rename_or_a_move() {
        assert_eq!(moved("/a/c/d", "/a", "/b").as_deref(), Some("/b/c/d"));
        assert_eq!(moved("/ab", "/a", "/b"), None);
        assert_eq!(moved("C:\\p\\src\\a.js", "C:\\p\\src", "C:\\p\\lib").as_deref(), Some("C:\\p\\lib\\a.js"));
        let mut open = vec!["/p/src/a.js".to_string(), "/p/src".into(), "/p/srcs/b.js".into(), String::new()];
        assert_eq!(follow(open.iter_mut(), "/p/src/", "/p/lib"), 2);
        assert_eq!(open, ["/p/lib/a.js", "/p/lib", "/p/srcs/b.js", ""]);
        assert_eq!(follow(open.iter_mut(), "/p/lib", "/p/lib"), 0);
    }

    #[test]
    fn crumbs_keep_what_is_above_behind_one() {
        let c = |p: &str| Crumb { name: base_name(p).into(), path: p.into() };
        let all: Vec<Crumb> = ["/home", "/home/crew", "/home/crew/harbour", "/home/crew/harbour/src"].map(c).to_vec();
        let (root, here) = ("/home/crew/harbour", "/home/crew/harbour/src");
        let names = |v: &[Crumb]| v.iter().map(|c| c.name.clone()).collect::<Vec<_>>();
        let (above, steps) = crumbs(&all, root, here, None, false, false);
        assert_eq!((names(&above), names(&steps)), (vec!["home".into(), "crew".into()], vec!["harbour".into(), "src".into()]));
        let (above, steps) = crumbs(&all, root, here, None, true, false);
        assert_eq!((above.len(), steps.len()), (0, 4));
        // A collaborator has none above, however wide.
        let (above, steps) = crumbs(&all, root, here, None, true, true);
        assert_eq!((above.len(), names(&steps)), (0, vec!["harbour".into(), "src".into()]));
        // Above the project itself: nothing is hidden.
        let (above, steps) = crumbs(&all[..2], root, "/home/crew", None, false, false);
        assert_eq!((above.len(), steps.len()), (0, 2));
        // A folder that could not be read is said last; one elsewhere stands alone.
        assert_eq!(names(&crumbs(&all, root, here, Some("/home/crew/harbour/src/icons"), true, false).1).last().unwrap(), "icons");
        assert_eq!(names(&crumbs(&all, root, here, Some("/etc/ssl"), true, false).1), ["ssl"]);
        assert_eq!(names(&crumbs(&[], "", "", None, true, false).1), ["/"]);
    }

    #[test]
    fn sizes_and_names() {
        assert_eq!([-1, 0, 412, 3174, 90_112, 3_565_158, 1_048_300, 2304].map(size), ["", "0 B", "412 B", "3.1 KB", "88 KB", "3.4 MB", "1.0 MB", "2.3 KB"]);
        assert!(bad_name("a/b").is_some() && bad_name("a\\b").is_some() && bad_name("..").is_some() && bad_name(".").is_some() && bad_name(".env").is_none());
        assert_eq!([ext_of("a/b.SVG"), ext_of("x"), ext_of(".env"), ext_of("a.tar.GZ"), ext_of("/a.b/c")], ["svg", "", "", "gz", ""]);
    }

    #[test]
    fn kinds_and_icons() {
        assert_eq!([kind("a.SVG"), kind("a.pdf"), kind("a.rs"), kind("Makefile")], [Kind::Picture, Kind::Pdf, Kind::Text, Kind::Text]);
        assert!(is_binary("x.db") && !is_binary("x.md") && is_source_picture("x.svg") && !is_source_picture("x.png"));
        let got = [("src", true), ("a.js", false), ("Dockerfile", false), ("dockerfile.dev", false), (".env.local", false), (".gitignore", false), ("package-lock.json", false), ("LICENSE", false), ("a.pdf", false), ("x.odt", false), ("Cargo.lock", false)].map(|(n, d)| icon(n, d));
        assert_eq!(got, ["folder", "code", "docker", "docker", "settings", "git-branch", "lock", "file", "book", "file-text", "lock"]);
    }

    #[test]
    fn line_ends_stay_as_they_were() {
        for s in ["", "a", "a\nb\n", "a\r\nb\r\n", "a\rb", "a\r\nb\nc\rd\n", "\r\n\r\n\n", "é\r\nü\n"] {
            assert_eq!(LineEnds::of(s).put(&to_lf(s)), s, "{s:?} comes back as it was");
        }
        assert_eq!(LineEnds::of("a\r\nb\r\nc\n").most, Eol::CrLf);
        assert_eq!(LineEnds::of("a\r\nb\n").most, Eol::Lf);
    }

    #[test]
    fn a_change_moves_no_other_lines_end() {
        let s = "one\r\ntwo\nthree\r\nfour\r\n";
        let (e, was) = (LineEnds::of(s), to_lf(s));
        let edit = |now: &str| e.over(&was, now).put(now);
        assert_eq!(edit("one\ntwo!\nthree\nfour\n"), "one\r\ntwo!\nthree\r\nfour\r\n");
        assert_eq!(edit("one\nnew\ntwo\nthree\nfour\n"), "one\r\nnew\r\ntwo\nthree\r\nfour\r\n");
        assert_eq!(edit("one\nthree\nfour\n"), "one\r\nthree\r\nfour\r\n");
        assert_eq!(edit(""), "");
        // One kind only: what is typed ends as the file does.
        let e = LineEnds::of("a\r\nb");
        assert_eq!(e.over("a\nb", "a\nx\nb").put("a\nx\nb"), "a\r\nx\r\nb");
    }

    /// Review 2: a paste that brought "\r\n" in is written with the file's own ends, never "\r\r\n" or mixed.
    #[test]
    fn a_pasted_crlf_takes_the_files_ends() {
        let paste = |file: &str, typed: &str| { let e = LineEnds::of(file); e.over(&to_lf(file), typed).put(typed) };
        assert_eq!(paste("x\ny\n", "x\na\r\nb\ny\n"), "x\na\nb\ny\n", "an LF file stays LF");
        assert_eq!(paste("x\r\ny\r\n", "x\na\r\nb\ny\n"), "x\r\na\r\nb\r\ny\r\n", "a CRLF file: no \\r\\r\\n");
        assert_eq!(paste("x\r\ny\nz\r\n", "x\na\r\nb\ny\nz\n"), "x\r\na\r\nb\r\ny\nz\r\n", "a mixed one: the others keep theirs");
    }

    #[test]
    fn zones_and_arranging() {
        assert_eq!(zone_at(10.0, 400.0, 1400.0, 860.0), Some("left"));
        assert_eq!(zone_at(10.0, 10.0, 1400.0, 860.0), Some("tl"));
        assert_eq!(zone_at(700.0, 10.0, 1400.0, 860.0), Some("max"));
        assert_eq!(zone_at(700.0, 400.0, 1400.0, 860.0), None);
        assert_eq!(snap_rect("left", 1400.0, 860.0), Some(Rect { x: 4.0, y: 48.0, w: 694.0, h: 808.0 }));
        assert_eq!(snap_rect("nowhere", 1400.0, 860.0), None);
        let t = arrange_rects("tile", 2, 1400.0, 860.0);
        assert_eq!((t[0].y, t[1].y), (48.0, 48.0));
        assert!(t[0].x < t[1].x);
        let g = arrange_rects("grid", 5, 1400.0, 860.0);
        assert_eq!((g.len(), g[3].x), (5, g[0].x));
        assert!(arrange_rects("grid", 0, 1400.0, 860.0).is_empty());
    }

    #[test]
    fn resizing_by_eight_edges() {
        let r = Rect { x: 10., y: 60., w: 500., h: 400. };
        assert_eq!(resized(r, "e", 40., 90.), Rect { w: 540., ..r });
        assert_eq!(resized(r, "s", 40., 90.), Rect { h: 490., ..r });
        assert_eq!(resized(r, "se", -400., -400.), Rect { w: 360., h: 200., ..r });
        // The side across stays where it is, also at the least size.
        assert_eq!(resized(r, "w", 40., 0.), Rect { x: 50., w: 460., ..r });
        assert_eq!(resized(r, "w", 400., 0.), Rect { x: 150., w: 360., ..r });
        assert_eq!(resized(r, "nw", 40., 40.), Rect { x: 50., y: 100., w: 460., h: 360. });
        assert_eq!(resized(r, "ne", 40., 300.), Rect { x: 10., y: 260., w: 540., h: 200. });
        assert_eq!(resized(r, "n", 0., -100.), Rect { y: 48., h: 412., ..r }, "not over the top bar");
        for e in EDGES { assert_eq!(resized(r, e, 0., 0.), r); }
    }

    #[test]
    fn new_and_dragged_windows_stay_on_the_screen() {
        assert_eq!(new_rect(0, 1440., 900.), Rect { x: 259., y: 54., w: 900., h: 648. });
        let r = new_rect(5, 1024., 700.);
        assert!(r.x + r.w <= 1024. - 7. && r.y + r.h <= 700. - 7., "{r:?}");
        assert_eq!(max_rect(1440., 900.), snap_rect("max", 1440., 900.).unwrap());
        let r = Rect { x: 0., y: 60., w: 500., h: 400. };
        assert_eq!(dragged(r, -900., 0., 1000., 700.), Rect { x: -420., y: 48., ..r });
        assert_eq!(dragged(r, 990., 690., 1000., 700.), Rect { x: 920., y: 660., ..r });
    }

    #[test]
    fn a_text_is_found_as_it_is_asked_for() {
        let t = "Set the set.\nreset = set_a; é set\n";
        let at = |what: &str, case, word, regex| find_all(t, what, FindBy { case, word, regex }, 100).map(|v| v.into_iter().map(|r| t[r].to_string()).collect::<Vec<_>>());
        assert_eq!(at("set", false, false, false).unwrap().len(), 5);
        assert_eq!(at("set", true, false, false).unwrap().len(), 4);
        assert_eq!(at("set", false, true, false).unwrap(), ["Set", "set", "set"], "a word, not reset or set_a");
        assert_eq!(at("set.", false, false, false).unwrap(), ["set."], "a point is a point");
        assert_eq!(at("^\\w+", false, false, true).unwrap(), ["Set", "reset"], "by lines");
        assert_eq!(at("x*", false, false, true).unwrap().len(), 0);
        assert_eq!(at("(", false, false, true), None);
        assert_eq!(at("(", false, false, false).unwrap().len(), 0);
        assert_eq!(find_all(t, "set", FindBy::default(), 2).unwrap().len(), 2);
        assert_eq!([found_words("", Some(0), 0, 9), found_words("(", None, 0, 9), found_words("a", Some(0), 0, 9), found_words("a", Some(3), 1, 9), found_words("a", Some(9), 0, 9)], ["", "Not valid", "None", "2 of 3", "1 of 9+"]);
    }

    #[test]
    fn a_pattern_puts_its_groups_back() {
        let t = "let ab = cd;";
        let by = FindBy { regex: true, ..Default::default() };
        let hit = find_all(t, "(\\w+) = (\\w+)", by, 9).unwrap()[0].clone();
        assert_eq!(put_for(t, &hit, "(\\w+) = (\\w+)", by, "$2 = $1 $$ $& $x"), "cd = ab $ ab = cd $x");
        assert_eq!(put_for(t, &hit, "ab", FindBy::default(), "$1"), "$1", "words as they are");
    }
}
