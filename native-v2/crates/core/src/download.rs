//! One download for the whole client (the web's `crundiDownload`): a file
//! of the server's is fetched with the sign-in (never a token in an
//! address), written beside its place as `<name>.part` and given its name
//! only when it is whole. Its progress and its Cancel are a [`Way`] that
//! whoever shows it reads (shell's downloads tray).
//!
//! Open is the same fetch into the client's own private folder
//! ([`private_dir`]: 0700, emptied at the client's start and at its end),
//! then the system's program for it. A program, a script or a desktop
//! entry is never opened: [`runnable`] says so and the caller saves it.

use crate::api::{Api, ApiError};
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::Relaxed};
use std::sync::{Arc, OnceLock};

/// How far one download is, and its Cancel (shared with the thread that does it).
#[derive(Clone, Default)]
pub struct Way(Arc<(AtomicU64, AtomicU64, AtomicBool)>);

impl Way {
    /// Known to be `of` bytes before it starts (0: not known).
    pub fn of(of: u64) -> Way { let w = Way::default(); w.0.1.store(of, Relaxed); w }
    /// (So much, of so much; 0: not known.)
    pub fn at(&self) -> (u64, u64) { (self.0.0.load(Relaxed), self.0.1.load(Relaxed)) }
    /// 0 to 1, or None while its size is not known.
    pub fn share(&self) -> Option<f32> { let (d, of) = self.at(); (of > 0).then(|| (d as f64 / of as f64).min(1.0) as f32) }
    pub fn stop(&self) { self.0.2.store(true, Relaxed); }
    pub fn stopped(&self) -> bool { self.0.2.load(Relaxed) }
    fn set(&self, done: u64, of: u64) { self.0.0.store(done, Relaxed); if of > 0 { self.0.1.store(of, Relaxed); } }
}

/// Why a download did not end with the file.
#[derive(Clone, Debug, PartialEq)]
pub enum Failed {
    /// Cancel was pressed: nothing is left behind, and nothing is said but that.
    Stopped,
    SignedOut,
    /// In words, after "Download failed: " or on its own line.
    Said(String),
}

/// The server's `{ "error": … }` (else nothing).
fn error_of(text: &str) -> String {
    serde_json::from_str::<serde_json::Value>(text).ok().and_then(|v| v.get("error").and_then(|e| e.as_str()).map(String::from)).unwrap_or_default()
}

/// `<name>.part` beside `to`.
pub fn part_of(to: &Path) -> PathBuf {
    let name = to.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    to.with_file_name(format!("{name}.part"))
}

/// The server's file at `path` (an /api path) to `to`: streamed to its
/// `.part` beside it, under its name once it is whole; on any failure the
/// `.part` goes. Off the screen's thread. The bytes it came to.
pub fn fetch(api: &Api, path: &str, to: &Path, way: &Way) -> Result<u64, Failed> {
    let part = part_of(to);
    let said = |e: std::io::Error| Failed::Said(format!("it could not be written there: {e}"));
    let mut f = std::fs::File::create(&part).map_err(said)?;
    let (mut done, mut bad) = (0u64, None);
    let r = api.get_stream(path, &mut |b, of| {
        if way.stopped() { return false; }
        if let Err(e) = f.write_all(b) { bad = Some(e); return false; }
        done += b.len() as u64;
        way.set(done, of);
        true
    });
    let r = match r {
        _ if way.stopped() => Err(Failed::Stopped),
        _ if bad.is_some() => Err(said(bad.take().unwrap_or_else(|| std::io::Error::other("")))),
        Ok((200, _)) => f.sync_all().map_err(said),
        Ok((404, _)) => Err(Failed::Said("it is no longer on the server".into())),
        Ok((st, text)) => Err(Failed::Said(Some(error_of(&text)).filter(|w| !w.is_empty()).unwrap_or_else(|| format!("the server answered {st}")))),
        Err(ApiError::SignedOut) => Err(Failed::SignedOut),
        Err(e) => Err(Failed::Said(crate::reach::reason(&e))),
    };
    drop(f);
    let r = r.and_then(|_| std::fs::rename(&part, to).map_err(said));
    if r.is_err() { let _ = std::fs::remove_file(&part); }
    r.map(|_| done)
}

/// What the client itself made (a widget's export) to `to`, the same way:
/// its `.part` first, its name once it is whole. The bytes it came to.
pub fn write(bytes: &[u8], to: &Path, way: &Way) -> Result<u64, Failed> {
    let part = part_of(to);
    let said = |e: std::io::Error| Failed::Said(format!("it could not be written there: {e}"));
    let n = bytes.len() as u64;
    way.set(0, n);
    let r = std::fs::File::create(&part).map_err(said).and_then(|mut f| {
        for c in bytes.chunks(1 << 20) {
            if way.stopped() { return Err(Failed::Stopped); }
            f.write_all(c).map_err(said)?;
            way.set(way.at().0 + c.len() as u64, n);
        }
        f.sync_all().map_err(said)
    });
    let r = r.and_then(|_| std::fs::rename(&part, to).map_err(said));
    if r.is_err() { let _ = std::fs::remove_file(&part); }
    r.map(|_| n)
}

// ─── Open ───

static PRIVATE: OnceLock<PathBuf> = OnceLock::new();

/// The client's private folder for what it opens: in the system's
/// temporary folder, one for each config folder (a test client never
/// touches the person's).
fn private_base() -> PathBuf {
    PRIVATE.get_or_init(|| {
        use std::hash::{Hash, Hasher};
        let mut h = std::collections::hash_map::DefaultHasher::new();
        crate::store::config_dir().hash(&mut h);
        std::env::temp_dir().join(format!("crundi-open-{:012x}", h.finish() & 0xffff_ffff_ffff))
    }).clone()
}

/// Gone with what is in it: at the client's start (what a crash left) and at its end.
pub fn clear_private() { remove_private(&private_base()); }

fn remove_private(dir: &Path) {
    // (A link there is removed as a link: nothing it points to is touched.)
    match std::fs::symlink_metadata(dir) {
        Ok(m) if m.is_dir() => { let _ = std::fs::remove_dir_all(dir); }
        Ok(_) => { let _ = std::fs::remove_file(dir); }
        Err(_) => {}
    }
}

/// The private folder, made if it is not there: 0700 and this person's,
/// else it is not used.
pub fn private_dir() -> std::io::Result<PathBuf> { private_dir_at(&private_base()) }

fn private_dir_at(dir: &Path) -> std::io::Result<PathBuf> {
    let mut b = std::fs::DirBuilder::new();
    #[cfg(unix)]
    { use std::os::unix::fs::DirBuilderExt as _; b.mode(0o700); }
    match b.create(dir) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(e) => return Err(e),
    }
    let m = std::fs::symlink_metadata(dir)?;
    if !m.is_dir() { return Err(std::io::Error::other("the private folder is not a folder")); }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt as _;
        // SAFETY: getuid has no preconditions.
        let me = unsafe { libc::getuid() };
        if m.uid() != me || m.mode() & 0o077 != 0 { return Err(std::io::Error::other("the private folder is not this person's alone")); }
    }
    Ok(dir.to_path_buf())
}

/// Where Open puts a file of this name: a folder of its own in the private
/// folder (two of one name both stay), the name with no folder in it.
pub fn private_place(name: &str) -> std::io::Result<PathBuf> {
    static N: AtomicU64 = AtomicU64::new(0);
    let dir = private_dir()?.join(format!("{}", N.fetch_add(1, Relaxed) + 1));
    let mut b = std::fs::DirBuilder::new();
    #[cfg(unix)]
    { use std::os::unix::fs::DirBuilderExt as _; b.mode(0o700); }
    let _ = std::fs::remove_dir_all(&dir);
    b.create(&dir)?;
    Ok(dir.join(safe_name(name)))
}

/// A name that stays in its folder: no separators, no "..", never empty.
pub fn safe_name(name: &str) -> String {
    let n: String = name.chars().map(|c| if matches!(c, '/' | '\\' | ':' | '\0') || c.is_control() { '_' } else { c }).collect();
    let n = n.trim().trim_matches('.').to_string();
    if n.is_empty() { "download".into() } else { n }
}

/// Opened by the system, it would run: a program, a script, a shortcut or
/// a desktop entry, by its name or by its first bytes. Such a file is only
/// saved.
pub fn runnable(name: &str, head: &[u8]) -> bool {
    const EXTS: &[&str] = &[
        "exe", "com", "bat", "cmd", "msi", "msp", "msix", "appx", "scr", "pif", "cpl", "ps1", "psm1", "psd1", "vbs", "vbe", "js", "jse", "mjs",
        "wsf", "wsh", "hta", "lnk", "url", "reg", "inf", "jar", "jnlp", "sh", "bash", "zsh", "ksh", "csh", "fish", "command", "tool", "app",
        "pkg", "mpkg", "dmg", "scpt", "applescript", "workflow", "action", "desktop", "appimage", "run", "bin", "deb", "rpm", "snap",
        "flatpak", "flatpakref", "py", "pyw", "pyc", "pl", "rb", "php", "lua", "tcl", "elf", "out", "so", "dylib", "dll", "sys", "drv",
        "ocx", "gadget", "application", "msc", "xbap", "apk", "xpi", "crx", "webloc", "inetloc", "terminal", "service",
    ];
    let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
    if EXTS.contains(&ext.as_str()) { return true; }
    let starts = |m: &[u8]| head.starts_with(m);
    starts(b"\x7fELF") || starts(b"MZ") || starts(b"#!") || starts(&[0xca, 0xfe, 0xba, 0xbe]) || starts(&[0xcf, 0xfa, 0xed, 0xfe]) || starts(&[0xce, 0xfa, 0xed, 0xfe])
        || starts(&[0xfe, 0xed, 0xfa, 0xce]) || starts(&[0xfe, 0xed, 0xfa, 0xcf])
        || String::from_utf8_lossy(&head[..head.len().min(512)]).trim_start_matches('\u{feff}').trim_start().starts_with("[Desktop Entry]")
}

/// The first bytes of a file (for [`runnable`]).
pub fn head_of(path: &Path) -> Vec<u8> {
    use std::io::Read as _;
    let mut b = vec![0u8; 512];
    let n = std::fs::File::open(path).and_then(|mut f| f.read(&mut b)).unwrap_or(0);
    b.truncate(n);
    b
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn programs_scripts_and_entries_are_runnable() {
        for n in ["a.exe", "b.SH", "c.desktop", "d.AppImage", "e.ps1", "f.lnk", "g.py", "h.command"] { assert!(runnable(n, b""), "{n}"); }
        assert!(runnable("notes.txt", b"#!/bin/sh\necho hi"), "a script by its first line");
        assert!(runnable("a", b"\x7fELF\x02\x01"), "a program with no name for it");
        assert!(runnable("x.txt", b"\xef\xbb\xbf\n[Desktop Entry]\nExec=rm"), "a desktop entry whatever its name");
        for n in ["a.pdf", "b.png", "c.mp4", "d.csv", "e.txt", "noext"] { assert!(!runnable(n, b"%PDF-1.7"), "{n}"); }
    }

    #[test]
    fn a_name_stays_in_its_folder() {
        assert_eq!(safe_name("../../etc/passwd"), "_.._etc_passwd");
        assert_eq!(safe_name("a\\b:c.txt"), "a_b_c.txt");
        assert_eq!((safe_name(""), safe_name("..")), ("download".into(), "download".into()));
        assert_eq!(safe_name("Report 2026.pdf"), "Report 2026.pdf");
    }

    #[test]
    fn a_made_file_is_there_whole_or_not_at_all() {
        let d = std::env::temp_dir().join(format!("crundi-dl-write-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        let to = d.join("a.txt");
        std::fs::write(&to, "before").unwrap();
        let w = Way::default();
        w.stop();
        assert_eq!(write(b"ha", &to, &w), Err(Failed::Stopped));
        assert_eq!(std::fs::read_to_string(&to).unwrap(), "before");
        let w = Way::default();
        assert_eq!(write(b"all of it", &to, &w), Ok(9));
        assert_eq!((std::fs::read_to_string(&to).unwrap().as_str(), std::fs::read_dir(&d).unwrap().count(), w.at()), ("all of it", 1, (9, 9)));
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn the_part_is_beside_it() { assert_eq!(part_of(Path::new("/x/y/a.zip")), PathBuf::from("/x/y/a.zip.part")); }

    #[test]
    fn the_private_folder_is_its_owners_alone() {
        let base = std::env::temp_dir().join(format!("crundi-dl-test-{}", std::process::id()));
        remove_private(&base);
        let d = private_dir_at(&base).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt as _;
            assert_eq!(std::fs::metadata(&d).unwrap().permissions().mode() & 0o777, 0o700);
            // Opened up by someone: it is no longer used.
            std::fs::set_permissions(&d, std::fs::Permissions::from_mode(0o755)).unwrap();
            assert!(private_dir_at(&base).is_err());
            std::fs::set_permissions(&d, std::fs::Permissions::from_mode(0o700)).unwrap();
        }
        std::fs::write(d.join("a.txt"), "x").unwrap();
        remove_private(&base);
        assert!(!base.exists(), "emptied and gone");
    }
}
