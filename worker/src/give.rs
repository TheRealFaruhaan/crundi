//! Files the server gives a chat here: `mcp.give` -> `mcp.take` ->
//! `mcp.part` ... -> `mcp.kept` (specs/workers-protocol.md, "Files a tool
//! gives a chat on a PC").
//!
//! A chat here calls a tool whose answer is a file on the SERVER (a media
//! item, the artifacts of a job). The chat's own file tools run on this PC
//! and cannot open a path there, so the server sends the file and the answer
//! names where it is here. This is the other way round from `mcp.need` /
//! `mcp.file` (chats.rs), where the file is here and the tool is there.
//!
//! Where it lands: `<workDir>/.crundi-chats/<chat>.files/<slot>/<name>`.
//! Beside the chat's folder, never in it: what is in the folder is the
//! chat's work, and a file the server sent is not work to bring back (a
//! pull, the "work not brought back" of a cleanup). It is counted with the
//! chat's copy in the storage report and goes with it in a cleanup
//! (storage.rs).
//!
//! The server names the slot and the file; this side takes neither on
//! trust. A slot is a short hex word, the name is cut down to one plain file
//! name (no folder, no "..", nothing a file system reads as a path), so
//! whatever the server says, the file is written inside that one folder.
//!
//! Like `mcp.need`, it is answered for ONE thing only: a call this worker's
//! own relay is waiting on right now, for that chat (chats.rs checks that).
//! The size is checked before a byte is written: against GIVE_MAX and
//! against the room on the disk.
//!
//! The pace is this disk's: every piece written is told to the server
//! (`mcp.got`), which sends no further ahead of that than a few megabytes,
//! so a slow disk on a fast link never has much of a file waiting in memory.
//!
//! What is here is plain files and no async: chats.rs drives it.

use std::io::Write;
use std::path::{Path, PathBuf};

/// The cap a worker lists when it takes files the server gives a chat.
pub const CAP: &str = "mcp-give";
/// Never more than this in one file, whatever the server offers.
pub const GIVE_MAX: u64 = 4 * 1024 * 1024 * 1024;
/// Room left on the disk after the file, at least.
pub const KEEP_FREE: u64 = 256 * 1024 * 1024;
/// A file's name on a common file system is at most 255 bytes; `.part` is added while it arrives.
const NAME_MAX: usize = 200;

/// Where the files given to a chat are kept.
pub fn files_dir(work_dir: &Path, chat: &str) -> PathBuf {
    work_dir.join(".crundi-chats").join(format!("{chat}.files"))
}

/// A slot is a short hex word (the server's choice, one per file).
pub fn valid_slot(slot: &str) -> bool {
    (8..=32).contains(&slot.len()) && slot.bytes().all(|b| b.is_ascii_hexdigit())
}

/// A chat's id as a file name part: what chats.rs and storage.rs already take.
pub fn valid_chat(chat: &str) -> bool {
    !chat.is_empty() && chat.len() <= 80 && chat.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// One plain file name from whatever the server called the file: the last
/// part of it, with nothing a file system reads as a path or refuses
/// (separators, control characters, the characters Windows forbids, a
/// trailing dot or space, a reserved device name). Never empty, never "."
/// or "..".
pub fn safe_name(name: &str) -> String {
    let last = name.rsplit(['/', '\\']).next().unwrap_or("");
    let mut out: String = last
        .chars()
        .map(|c| if c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*' | '/' | '\\') { '_' } else { c })
        .collect();
    while out.len() > NAME_MAX {
        out.pop();
    }
    let out = out.trim_end_matches([' ', '.']).trim_start().to_string();
    let stem = out.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && stem.as_bytes()[3].is_ascii_digit());
    if out.is_empty() || out == "." || out == ".." {
        "file".into()
    } else if reserved {
        format!("_{out}")
    } else {
        out
    }
}

/// The file a slot already holds, whole: `<chat>.files/<slot>/<name>` with
/// exactly that length. The server offers a file it brought before to the
/// slot it went to; when it is still there nothing is sent again, and when
/// it is gone (removed here by hand, or with the chat's folder) it comes
/// anew. Never the server's word for what is on this disk.
pub fn have(work_dir: &Path, chat: &str, slot: &str, name: &str, size: u64) -> Option<PathBuf> {
    if !valid_chat(chat) || !valid_slot(slot) {
        return None;
    }
    let p = files_dir(work_dir, chat).join(slot).join(safe_name(name));
    let md = std::fs::symlink_metadata(&p).ok()?;
    (md.is_file() && md.len() == size).then_some(p)
}

/// Why a file the server offers is not taken (or was not kept).
#[derive(Debug, PartialEq, Eq)]
pub enum GiveNo {
    /// The slot or the chat is not a name this side makes folders from.
    BadName,
    /// Larger than this PC takes in one file.
    TooLarge { size: u64, max: u64 },
    /// Not enough room on the disk for it.
    NoRoom { need: u64, free: u64 },
    /// The folder or the file could not be written.
    Unwritable(String),
    /// It ended with another length than was said.
    Incomplete { got: u64, size: u64 },
}

impl GiveNo {
    /// The word the server is told, and the detail with it.
    pub fn words(&self) -> (&'static str, String) {
        match self {
            GiveNo::BadName => ("bad-name", String::new()),
            GiveNo::TooLarge { size, max } => ("too-large", format!("{size} bytes; at most {max}")),
            GiveNo::NoRoom { need, free } => ("no-room", format!("{need} bytes are needed, {free} are free")),
            GiveNo::Unwritable(d) => ("unwritable", d.clone()),
            GiveNo::Incomplete { got, size } => ("incomplete", format!("{got} of {size} bytes")),
        }
    }
}

/// A file on its way in.
#[derive(Debug)]
pub struct Recv {
    pub slot: String,
    pub name: String,
    pub size: u64,
    /// Bytes written so far: what the server is told to send from.
    pub received: u64,
    part: PathBuf,
    dest: PathBuf,
    file: Option<std::fs::File>,
}

/// What became of a piece.
#[derive(Debug, PartialEq, Eq)]
pub enum Piece {
    /// Written; more to come.
    More,
    /// Written, and it was the last: the file is whole.
    Whole,
    /// Bytes this side has already (a piece sent twice): dropped.
    Had,
    /// Not the next byte: something was lost. The server is asked again from `received`.
    Gap,
}

impl Recv {
    /// Start (or start again) taking a file into `<chat>.files/<slot>/`.
    /// `free`: the room on the disk now. Nothing is written when it is
    /// refused.
    pub fn begin(work_dir: &Path, chat: &str, slot: &str, name: &str, size: u64, free: u64) -> Result<Recv, GiveNo> {
        if !valid_chat(chat) || !valid_slot(slot) {
            return Err(GiveNo::BadName);
        }
        if size > GIVE_MAX {
            return Err(GiveNo::TooLarge { size, max: GIVE_MAX });
        }
        if size.saturating_add(KEEP_FREE) > free {
            return Err(GiveNo::NoRoom { need: size.saturating_add(KEEP_FREE), free });
        }
        let name = safe_name(name);
        let dir = files_dir(work_dir, chat).join(slot);
        std::fs::create_dir_all(&dir).map_err(|e| GiveNo::Unwritable(format!("{}: {e}", dir.display())))?;
        let part = dir.join(format!("{name}.part"));
        let dest = dir.join(&name);
        // Whatever a file of that name was before, it begins empty.
        let file = std::fs::File::create(&part).map_err(|e| GiveNo::Unwritable(format!("{}: {e}", part.display())))?;
        Ok(Recv { slot: slot.to_string(), name, size, received: 0, part, dest, file: Some(file) })
    }

    /// Is this the same file being offered again (after a dropped link)?
    pub fn same(&self, slot: &str, name: &str, size: u64) -> bool {
        self.slot == slot && self.name == safe_name(name) && self.size == size
    }

    /// One piece, at byte `off`.
    pub fn piece(&mut self, off: u64, data: &[u8], last: bool) -> Result<Piece, GiveNo> {
        if off < self.received {
            return Ok(Piece::Had);
        }
        if off > self.received {
            return Ok(Piece::Gap);
        }
        if self.received + data.len() as u64 > self.size {
            return Err(GiveNo::Incomplete { got: self.received + data.len() as u64, size: self.size });
        }
        let Some(f) = self.file.as_mut() else { return Err(GiveNo::Unwritable("the file is closed".into())) };
        f.write_all(data).map_err(|e| GiveNo::Unwritable(e.to_string()))?;
        self.received += data.len() as u64;
        if !last {
            return Ok(Piece::More);
        }
        if self.received != self.size {
            return Err(GiveNo::Incomplete { got: self.received, size: self.size });
        }
        let f = self.file.take();
        if let Some(mut f) = f {
            f.flush().map_err(|e| GiveNo::Unwritable(e.to_string()))?;
        }
        // In place under its own name only once it is whole.
        std::fs::rename(&self.part, &self.dest).map_err(|e| GiveNo::Unwritable(format!("{}: {e}", self.dest.display())))?;
        Ok(Piece::Whole)
    }

    /// Where the whole file is.
    pub fn path(&self) -> &Path {
        &self.dest
    }

    /// Is the file whole and in place?
    pub fn whole(&self) -> bool {
        self.file.is_none() && self.dest.is_file()
    }

    /// Give up on a file that is not whole: the part goes, and its slot when
    /// nothing else is in it.
    pub fn abandon(&mut self) {
        self.file = None;
        if self.dest.is_file() && self.received == self.size {
            return;
        }
        let _ = std::fs::remove_file(&self.part);
        if let Some(dir) = self.part.parent() {
            let _ = std::fs::remove_dir(dir);
        }
    }
}

/// The bytes and files under a chat's given files (0, 0 when it has none). A
/// link is counted as a link, never followed.
pub fn measure(work_dir: &Path, chat: &str) -> (u64, u64) {
    fn walk(dir: &Path, depth: u32, bytes: &mut u64, files: &mut u64) {
        let Ok(rd) = std::fs::read_dir(dir) else { return };
        for e in rd.flatten() {
            let Ok(md) = std::fs::symlink_metadata(e.path()) else { continue };
            if md.is_dir() && !md.file_type().is_symlink() {
                if depth < 8 {
                    walk(&e.path(), depth + 1, bytes, files);
                }
            } else {
                *bytes += md.len();
                *files += 1;
            }
        }
    }
    let (mut bytes, mut files) = (0, 0);
    walk(&files_dir(work_dir, chat), 0, &mut bytes, &mut files);
    (bytes, files)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ROOM: u64 = 100 * 1024 * 1024 * 1024;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("crundi-give-{name}-{}", crate::util::random_hex(6)));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn a_name_from_the_server_is_cut_down_to_one_plain_file_name() {
        assert_eq!(safe_name("report.pdf"), "report.pdf");
        assert_eq!(safe_name("/srv/data/media/ab/report.pdf"), "report.pdf");
        assert_eq!(safe_name("..\\..\\Windows\\system32\\evil.dll"), "evil.dll");
        assert_eq!(safe_name("../../../etc/passwd"), "passwd");
        assert_eq!(safe_name(".."), "file");
        assert_eq!(safe_name("."), "file");
        assert_eq!(safe_name(""), "file");
        assert_eq!(safe_name("a/b/"), "file");
        assert_eq!(safe_name("what?*<is>|this\".txt"), "what___is__this_.txt");
        assert_eq!(safe_name("tab\tand\nline.txt"), "tab_and_line.txt");
        assert_eq!(safe_name("trailing. . "), "trailing");
        assert_eq!(safe_name("NUL"), "_NUL");
        assert_eq!(safe_name("com1.txt"), "_com1.txt");
        assert_eq!(safe_name("common.txt"), "common.txt");
        assert_eq!(safe_name("C:evil.txt"), "C_evil.txt");
        let long = "x".repeat(500) + ".bin";
        assert!(safe_name(&long).len() <= 200);
        // Whatever comes out is one path component that stays in its folder.
        for n in ["../x", "a/../../b", "/abs", "c:\\d", "..", "...", " . ", "\u{0}", "name\u{0}.txt"] {
            let s = safe_name(n);
            let p = Path::new("slot").join(&s);
            assert_eq!(p.components().count(), 2, "{n:?} -> {s:?}");
            assert!(!s.contains('/') && !s.contains('\\') && s != ".." && s != "." && !s.is_empty(), "{n:?} -> {s:?}");
        }
    }

    #[test]
    fn slots_and_chats_are_plain_words() {
        assert!(valid_slot("0123abcd") && valid_slot("0123456789abcdef0123456789abcdef"));
        for bad in ["", "abc", "../../ab", "0123abc/", "0123abcg", "0123456789abcdef0123456789abcdef0"] {
            assert!(!valid_slot(bad), "{bad}");
        }
        assert!(valid_chat("f1") && valid_chat("927c2f5887f00ae4"));
        for bad in ["", "..", "a/b", "a.b", "a b"] {
            assert!(!valid_chat(bad), "{bad}");
        }
    }

    #[test]
    fn a_file_arrives_in_pieces_and_is_in_place_only_when_whole() {
        let w = tmp("pieces");
        let mut r = Recv::begin(&w, "c1", "0123abcd", "../../up/notes.txt", 10, ROOM).unwrap();
        let dir = w.join(".crundi-chats/c1.files/0123abcd");
        assert_eq!(r.path(), dir.join("notes.txt"));
        assert!(dir.join("notes.txt.part").is_file() && !dir.join("notes.txt").exists());
        assert_eq!(r.piece(0, b"hello", false).unwrap(), Piece::More);
        // A piece sent twice is dropped; one from further on is a gap.
        assert_eq!(r.piece(0, b"hello", false).unwrap(), Piece::Had);
        assert_eq!(r.piece(7, b"xyz", true).unwrap(), Piece::Gap);
        assert_eq!(r.received, 5);
        assert!(!r.whole());
        assert_eq!(r.piece(5, b"world", true).unwrap(), Piece::Whole);
        assert!(r.whole());
        assert_eq!(std::fs::read(dir.join("notes.txt")).unwrap(), b"helloworld");
        assert!(!dir.join("notes.txt.part").exists());
        assert_eq!(measure(&w, "c1"), (10, 1));
        // Giving up on a whole file leaves it.
        r.abandon();
        assert!(dir.join("notes.txt").is_file());
        let _ = std::fs::remove_dir_all(&w);
    }

    #[test]
    fn a_file_a_slot_already_holds_is_known_only_when_it_is_there_whole() {
        let w = tmp("have");
        assert_eq!(have(&w, "c1", "0123abcd", "notes.txt", 10), None);
        let mut r = Recv::begin(&w, "c1", "0123abcd", "notes.txt", 10, ROOM).unwrap();
        r.piece(0, b"hello", false).unwrap();
        assert_eq!(have(&w, "c1", "0123abcd", "notes.txt", 10), None, "a part is not the file");
        r.piece(5, b"world", true).unwrap();
        let p = w.join(".crundi-chats/c1.files/0123abcd/notes.txt");
        assert_eq!(have(&w, "c1", "0123abcd", "x/../notes.txt", 10), Some(p.clone()));
        // Another length, another slot, another chat, a name that is a path: not it.
        assert_eq!(have(&w, "c1", "0123abcd", "notes.txt", 11), None);
        assert_eq!(have(&w, "c1", "89abcdef", "notes.txt", 10), None);
        assert_eq!(have(&w, "c2", "0123abcd", "notes.txt", 10), None);
        assert_eq!(have(&w, "c1", "../c1.files/0123abcd", "notes.txt", 10), None);
        // Removed here: gone, so it is sent again.
        std::fs::remove_file(&p).unwrap();
        assert_eq!(have(&w, "c1", "0123abcd", "notes.txt", 10), None);
        let _ = std::fs::remove_dir_all(&w);
    }

    #[test]
    fn nothing_is_written_for_a_file_that_is_refused() {
        let w = tmp("refused");
        assert_eq!(Recv::begin(&w, "c1", "0123abcd", "big.bin", GIVE_MAX + 1, u64::MAX).unwrap_err(), GiveNo::TooLarge { size: GIVE_MAX + 1, max: GIVE_MAX });
        assert_eq!(Recv::begin(&w, "c1", "0123abcd", "big.bin", 1000, 999 + KEEP_FREE).unwrap_err(), GiveNo::NoRoom { need: 1000 + KEEP_FREE, free: 999 + KEEP_FREE });
        assert_eq!(Recv::begin(&w, "c1", "../../../x", "a.txt", 1, ROOM).unwrap_err(), GiveNo::BadName);
        assert_eq!(Recv::begin(&w, "../c1", "0123abcd", "a.txt", 1, ROOM).unwrap_err(), GiveNo::BadName);
        assert!(!w.join(".crundi-chats").exists(), "a refusal makes no folder");
        assert_eq!(measure(&w, "c1"), (0, 0));
        let _ = std::fs::remove_dir_all(&w);
    }

    #[test]
    fn more_or_less_than_was_said_is_not_kept() {
        let w = tmp("lengths");
        let dir = w.join(".crundi-chats/c1.files/0123abcd");
        let mut r = Recv::begin(&w, "c1", "0123abcd", "a.bin", 4, ROOM).unwrap();
        assert_eq!(r.piece(0, b"abcdef", true).unwrap_err(), GiveNo::Incomplete { got: 6, size: 4 });
        r.abandon();
        assert!(!dir.exists(), "the part and its empty slot are gone");
        let mut r = Recv::begin(&w, "c1", "0123abcd", "a.bin", 4, ROOM).unwrap();
        assert_eq!(r.piece(0, b"ab", true).unwrap_err(), GiveNo::Incomplete { got: 2, size: 4 });
        r.abandon();
        assert!(!dir.exists());
        // An empty file is a file.
        let mut r = Recv::begin(&w, "c1", "0123abcd", "empty.txt", 0, ROOM).unwrap();
        assert_eq!(r.piece(0, b"", true).unwrap(), Piece::Whole);
        assert!(dir.join("empty.txt").is_file());
        // The same file offered again is known; another is not.
        assert!(r.same("0123abcd", "x/empty.txt", 0) && !r.same("0123abcd", "empty.txt", 1) && !r.same("89abcdef", "empty.txt", 0));
        let _ = std::fs::remove_dir_all(&w);
    }
}
