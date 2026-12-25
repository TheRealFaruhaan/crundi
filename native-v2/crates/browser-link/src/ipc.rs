//! The browser host's protocol: commands from the app (`Cmd`), events from
//! the host (`Ev`), each a length-prefixed JSON message on one local link.
//!
//! The link: on Linux and macOS a Unix socket pair, the host's end as its
//! stdin (both ways on one socket; on Linux a frame segment's memfd travels
//! with its `Shm` event as SCM_RIGHTS). On Windows the host's stdin carries
//! the commands and its stdout the events (anonymous pipes).
//!
//! A message: [u32 LE length][JSON]. Pixels never go through the link: a
//! view's shared-memory segment (shm.rs) has two halves, each a whole frame.
//! The host writes the parts a free half is behind by into it and sends
//! `Paint` with those rectangles; the app copies them straight into the
//! page's texture and answers `Release`, and only then is that half the
//! host's again. Meanwhile the host writes the other one
//! (docs/build/redesign-8-gpu.md section 4).
//!
//! On the GPU path (Linux, gpu.rs) a view has three slots, images of the
//! host's whose fds came once with `Slot`; `Frame` says which holds the
//! newest picture and the rectangle to copy, and `Release` gives the slot
//! back once the app's GPU copy of it is done (section 3).

use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
use std::{collections::VecDeque, io};

/// A proxy a network's profile goes out through (net.rs), with its sign-in.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Proxy { pub port: u16, pub user: String, pub pass: String }

/// What the app asks of the host. `id` is a view (one browser), made by `Open`.
#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(tag = "c")]
pub enum Cmd {
    /// The first command: the host may start CEF (on Windows only once it
    /// is in the app's job object). `gpu`: the app's window's GPU, for the
    /// GPU path's check (3.6: the host answers `Ev::Probe`); None: the CPU
    /// path, `why` says why. `port`: macOS's mach service for the slots'
    /// surfaces (3.4); `pid`: the app's process (Windows duplicates the
    /// slots' handles into it).
    Hello { #[serde(default)] gpu: Option<crate::gpu::GpuIdentity>, #[serde(default)] port: String, #[serde(default)] why: String, #[serde(default)] pid: u32 },
    /// The check's answer (3.6): shared slots work, or why not. Sent again
    /// later with `shared: false` when the app's side gives up (its device
    /// lost twice within a minute): the host reads frames back from then on.
    Frames { shared: bool, why: String },
    /// The app could not import or copy slot `slot` of the view's `epoch`th
    /// set: the host makes new slots once, then reads frames back.
    SlotFailed { id: u64, epoch: u32, slot: u32, why: String },
    /// A view at `url`, `w` x `h` CSS px at `dpr`. `frame`: a chat's or a
    /// panel's live frame (transparent, no menus or dialogs, new windows to
    /// the system's browser, the referrer `origin` on its first request);
    /// else a drawer tab's page or a hidden browser, on `network`'s profile.
    Open { id: u64, url: String, frame: bool, network: String, proxy: Option<Proxy>, origin: String, w: i32, h: i32, dpr: f32 },
    Close { id: u64 },
    /// The view's size; `screen`: its scale changed too.
    Size { id: u64, w: i32, h: i32, dpr: f32, screen: bool },
    Navigate { id: u64, url: String },
    /// Back (-1), forward (1), reload (0).
    History { id: u64, h: i32 },
    /// 0 move, 1 down, 2 up, 3 leave; button 0 left, 1 middle, 2 right.
    Mouse { id: u64, kind: i32, x: i32, y: i32, button: i32, clicks: i32, modifiers: u32 },
    Wheel { id: u64, x: i32, y: i32, dx: i32, dy: i32 },
    /// kind: 0 raw key down, 2 key up, 3 char (CEF's cef_key_event_type_t).
    Key { id: u64, kind: i32, modifiers: u32, code: i32, ch: u16 },
    /// Text an input method committed.
    Ime { id: u64, text: String },
    Focus { id: u64, on: bool },
    /// The view is not on screen (a tab behind another, the drawer closed,
    /// an embed scrolled away, a hidden browser): Chromium's WasHidden, its
    /// frame rate down to 1, and no frames sent until it is shown again
    /// (then one at once).
    Hidden { id: u64, on: bool },
    /// A DevTools protocol call; the answer is `CdpResult` with this `call`.
    Cdp { id: u64, call: i32, method: String, params: Value },
    /// Script in the view's main frame (no answer).
    Js { id: u64, code: String },
    /// DevTools for the view, in a window of its own (or closed when open).
    DevTools { id: u64 },
    /// The app has taken a frame out of half `slot` of the view's `epoch`th
    /// segment (the GPU path: its GPU copy of slot `slot` of the `epoch`th
    /// set is done): the host may write it again.
    Release { id: u64, epoch: u32, slot: u32 },
    /// One whole frame, please (the page's texture was made again: another
    /// window, a lost device).
    Repaint { id: u64 },
    /// Cookies in every profile (one site and its subdomains, or all).
    ClearCookies { site: Option<String> },
    /// Where a download the host told of (`Ev::Download`) is saved: the
    /// whole path the person picked, or "" to cancel it.
    DownloadTo { id: u64, dl: u32, path: String },
    /// An edit command on the view's focused frame (the drawer's right-click
    /// menu): "selectAll", "undo", "redo", "delete". (Copy, cut and paste go
    /// through the page with the app's clipboard: webview's clip.rs.)
    Edit { id: u64, op: String },
    /// The view is the camera's page of a widget's `camera` field (D13): it
    /// may have the camera and the microphone, for its life only. Every other
    /// view is answered as before.
    Camera { id: u64 },
    /// The view's file dialogs (an <input type=file>) are the app's: the
    /// host tells of each (`Ev::Files`) and waits for `Cmd::FilesChosen`.
    /// Every other view keeps CEF's own dialog.
    AskFiles { id: u64 },
    /// The app's answer to `Ev::Files` `req`: the files picked, none to cancel.
    FilesChosen { id: u64, req: u32, paths: Vec<String> },
    /// Close every view and leave.
    Quit,
}

/// What the host tells the app.
#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(tag = "e")]
pub enum Ev {
    /// CEF started.
    Ready { pid: u32 },
    /// CEF did not start: the host leaves.
    Failed { why: String },
    /// The view's frames are now in a new segment of `cap` bytes, its
    /// `epoch`th: on Linux its memfd came with this message; elsewhere
    /// `name` opens it.
    Shm { id: u64, cap: usize, name: String, #[serde(default)] epoch: u32 },
    /// A frame is in half `half` of the view's `epoch`th segment: BGRA, `w` x
    /// `h` device px, rows of 4 x `w` bytes, the half at `half` x 4 x `w` x
    /// `h` (`frame_at`). `rects` (x, y, width, height) changed since that half
    /// was last written: the app copies those (all of it into a new texture).
    Paint { id: u64, #[serde(default)] epoch: u32, #[serde(default)] half: u32, w: u32, h: u32, #[serde(default)] rects: Vec<[u32; 4]> },
    Loading { id: u64, loading: bool, back: bool, fwd: bool },
    /// A main-frame load failed (not ERR_ABORTED).
    LoadError { id: u64, code: i32, text: String },
    /// A main-frame load ended with this HTTP status.
    LoadEnd { id: u64, status: i32 },
    Title { id: u64, title: String },
    Address { id: u64, url: String },
    Cursor { id: u64, kind: i32 },
    Console { id: u64, level: String, text: String, source: String, line: i32 },
    /// A link or script asked for a new window (none was opened).
    Popup { id: u64, url: String },
    Scrolled { id: u64 },
    /// A DevTools Network.* event.
    Net { id: u64, method: String, params: Value },
    CdpResult { id: u64, call: i32, ok: bool, result: Value },
    /// The view's page process ended (crashed, killed, out of memory).
    Gone { id: u64, status: i32 },
    /// The view is closed and its segment let go.
    Closed { id: u64 },
    /// The page started a download (held until `Cmd::DownloadTo`): its
    /// suggested file name and address (app/main.js wireDownloads).
    Download { id: u64, dl: u32, name: String, url: String },
    /// A download ended: saved at `path` (ok) or cancelled or failed.
    Downloaded { id: u64, dl: u32, path: String, ok: bool },
    /// A page of a view that asks (`Cmd::AskFiles`) wants files picked:
    /// `mode` 0 one file, 1 several, 2 a folder, 3 a file to save; the
    /// title, the suggested path and the accepted types (".png", "image/*").
    /// Held until `Cmd::FilesChosen` with this `req`.
    Files { id: u64, req: u32, mode: i32, title: String, path: String, accept: Vec<String> },
    /// The check's slot (3.6), its fd with this message: `PROBE_SIDE`
    /// square, `probe_pixels` on it. `cef`: CEF's version (browser-gpu.json).
    Probe { slot: crate::gpu::SlotDesc, cef: String },
    /// Slot `slot` of the view's `epoch`th set (three, of one size), its fd
    /// with this message (Linux). The older sets' are let go.
    Slot { id: u64, epoch: u32, slot: u32, desc: crate::gpu::SlotDesc },
    /// The view's slots of `epoch` are gone (hidden for 10 s): its imports go too.
    Unslot { id: u64, epoch: u32 },
    /// A GPU frame: slot `slot` of the `epoch`th set holds the newest
    /// picture, `w` x `h` of it; `rect` (x, y, width, height) is what the
    /// page's texture is behind by (all of it into a new texture).
    Frame { id: u64, epoch: u32, slot: u32, w: u32, h: u32, rect: [u32; 4] },
    /// The host's mode now (gpu.rs `Mode`'s name) and, in words, why: once
    /// CEF starts, and at every fallback.
    Mode { mode: String, why: String },
    /// A right click the page let through (a drawer page): where (view px),
    /// what may be done there (CEF's edit flags: 4 cut, 8 copy, 16 paste,
    /// 64 select all), whether it is a field, and the link and image under it.
    Menu { id: u64, x: i32, y: i32, edit: u32, editable: bool, link: String, image: String, selection: String },
    /// The host's frame counters (every 2 s while they move): frames sent,
    /// frames not sent because nothing in them changed, frames of hidden
    /// views not sent, bytes copied into segments, GPU frames (through
    /// slots or read back), slots made, frames that found no slot free,
    /// frames a resize scaled (dropped), the longest time in CEF's callback
    /// (ms), and the GPU path's mode, why, and last error. Then the link's
    /// own counts (webview hops.rs): messages the host made (`events`, not
    /// counting these), written to the link (`written`), and the longest
    /// single write (ms: a write the app's side never reads stays there).
    Stats {
        sent: u64, unchanged: u64, hidden: u64, copied: u64, gpu: u64,
        #[serde(default)] slots: u64, #[serde(default)] no_free: u64, #[serde(default)] scaled: u64, #[serde(default)] longest_ms: f64,
        mode: String, #[serde(default)] why: String, error: String,
        #[serde(default)] events: u64, #[serde(default)] written: u64, #[serde(default)] write_ms: u64,
    },
}

/// Most rectangles a `Paint` carries; more are sent as their union.
pub const MAX_RECTS: usize = 8;

/// The largest side of a frame either side accepts.
pub const MAX_SIDE: u32 = 16384;

/// Where half `half` of a `w` x `h` frame starts in its segment, and its length.
pub fn frame_at(w: u32, h: u32, half: u32) -> (usize, usize) {
    let n = w as usize * h as usize * 4;
    (half as usize * n, n)
}

/// What the app checks of a `Paint` before it reads the segment (the host
/// runs web pages' browser process, so it is trusted less than the app):
/// sizes 1 to MAX_SIDE, one of two halves, inside the segment's `cap` bytes,
/// at most MAX_RECTS rectangles, each non-empty and inside the frame.
pub fn check_paint(cap: usize, half: u32, w: u32, h: u32, rects: &[[u32; 4]]) -> Result<(), String> {
    if w == 0 || h == 0 || w > MAX_SIDE || h > MAX_SIDE { return Err(format!("a frame of {w}x{h}")); }
    if half > 1 { return Err(format!("half {half}")); }
    let (at, n) = frame_at(w, h, half);
    if at + n > cap { return Err(format!("half {half} of {w}x{h} is past the segment's {cap} bytes")); }
    if rects.is_empty() || rects.len() > MAX_RECTS { return Err(format!("{} rectangles", rects.len())); }
    for &[x, y, rw, rh] in rects {
        if rw == 0 || rh == 0 || x.checked_add(rw).is_none_or(|r| r > w) || y.checked_add(rh).is_none_or(|b| b > h) {
            return Err(format!("the rectangle {x},{y} {rw}x{rh} is outside {w}x{h}"));
        }
    }
    Ok(())
}

/// Most a message may be (a CDP answer with a PDF or a screenshot in it).
const MAX: usize = 256 * 1024 * 1024;

pub fn encode<T: Serialize>(m: &T) -> Vec<u8> {
    let body = serde_json::to_vec(m).unwrap_or_default();
    let mut b = Vec::with_capacity(4 + body.len());
    b.extend_from_slice(&(body.len() as u32).to_le_bytes());
    b.extend_from_slice(&body);
    b
}

/// Bytes in, whole messages out.
#[derive(Default)]
pub struct Decoder { buf: Vec<u8> }

impl Decoder {
    pub fn push(&mut self, d: &[u8]) { self.buf.extend_from_slice(d); }
    /// The next whole message: None when it hasn't all come yet; Err when
    /// the stream is broken (the link is then dropped).
    pub fn next<T: DeserializeOwned>(&mut self) -> Option<Result<T, String>> {
        if self.buf.len() < 4 { return None; }
        let n = u32::from_le_bytes([self.buf[0], self.buf[1], self.buf[2], self.buf[3]]) as usize;
        if n > MAX { return Some(Err(format!("a message of {n} bytes"))); }
        if self.buf.len() < 4 + n { return None; }
        let r = serde_json::from_slice::<T>(&self.buf[4..4 + n]).map_err(|e| e.to_string());
        self.buf.drain(..4 + n);
        Some(r)
    }
}

/// A file descriptor passed with a message (Linux), else nothing.
#[cfg(unix)]
pub type Fd = std::os::fd::OwnedFd;
#[cfg(not(unix))]
pub type Fd = ();

/// One end's sending half: the bytes, and an fd to pass with them.
pub type SendFn = Box<dyn FnMut(&[u8], Option<Fd>) -> io::Result<()> + Send>;
/// One end's receiving half: bytes into the buffer (0: the other end is
/// gone), any fds that came with them onto the queue.
pub type RecvFn = Box<dyn FnMut(&mut [u8], &mut VecDeque<Fd>) -> io::Result<usize> + Send>;

#[cfg(unix)]
pub mod unix {
    //! A Unix socket's halves, with SCM_RIGHTS on Linux.
    use super::*;
    use std::io::{Read, Write};
    use std::os::fd::AsRawFd;
    use std::os::unix::net::UnixStream;

    pub fn sender(s: UnixStream) -> SendFn {
        let mut s = s;
        Box::new(move |b: &[u8], fd: Option<Fd>| {
            match fd {
                None => s.write_all(b),
                Some(fd) => {
                    let sent = send_with_fd(&s, b, fd.as_raw_fd())?;
                    drop(fd);
                    s.write_all(&b[sent..])
                }
            }
        })
    }

    pub fn receiver(s: UnixStream) -> RecvFn {
        let mut s = s;
        Box::new(move |buf: &mut [u8], fds: &mut VecDeque<Fd>| {
            if cfg!(target_os = "linux") { recv_with_fds(&s, buf, fds) } else { s.read(buf) }
        })
    }

    /// sendmsg with one fd as SCM_RIGHTS: the bytes sent.
    fn send_with_fd(s: &UnixStream, b: &[u8], fd: i32) -> io::Result<usize> {
        unsafe {
            let mut iov = libc::iovec { iov_base: b.as_ptr() as *mut libc::c_void, iov_len: b.len() };
            let space = libc::CMSG_SPACE(std::mem::size_of::<i32>() as u32) as usize;
            let mut cbuf = vec![0u8; space];
            let mut msg: libc::msghdr = std::mem::zeroed();
            msg.msg_iov = &mut iov;
            msg.msg_iovlen = 1;
            msg.msg_control = cbuf.as_mut_ptr() as *mut libc::c_void;
            msg.msg_controllen = space as _;
            let c = libc::CMSG_FIRSTHDR(&msg);
            (*c).cmsg_level = libc::SOL_SOCKET;
            (*c).cmsg_type = libc::SCM_RIGHTS;
            (*c).cmsg_len = libc::CMSG_LEN(std::mem::size_of::<i32>() as u32) as _;
            std::ptr::write_unaligned(libc::CMSG_DATA(c) as *mut i32, fd);
            loop {
                let n = libc::sendmsg(s.as_raw_fd(), &msg, 0);
                if n >= 0 { return Ok(n as usize); }
                let e = io::Error::last_os_error();
                if e.kind() != io::ErrorKind::Interrupted { return Err(e); }
            }
        }
    }

    /// recvmsg: the bytes read, and every fd that came with them.
    #[allow(unused_variables)]
    fn recv_with_fds(s: &UnixStream, buf: &mut [u8], fds: &mut VecDeque<Fd>) -> io::Result<usize> {
        use std::os::fd::FromRawFd;
        unsafe {
            let mut iov = libc::iovec { iov_base: buf.as_mut_ptr() as *mut libc::c_void, iov_len: buf.len() };
            let space = libc::CMSG_SPACE((16 * std::mem::size_of::<i32>()) as u32) as usize;
            let mut cbuf = vec![0u8; space];
            let mut msg: libc::msghdr = std::mem::zeroed();
            msg.msg_iov = &mut iov;
            msg.msg_iovlen = 1;
            msg.msg_control = cbuf.as_mut_ptr() as *mut libc::c_void;
            msg.msg_controllen = space as _;
            #[cfg(target_os = "linux")]
            let flags = libc::MSG_CMSG_CLOEXEC;
            #[cfg(not(target_os = "linux"))]
            let flags = 0;
            let n = loop {
                let n = libc::recvmsg(s.as_raw_fd(), &mut msg, flags);
                if n >= 0 { break n as usize; }
                let e = io::Error::last_os_error();
                if e.kind() != io::ErrorKind::Interrupted { return Err(e); }
            };
            let mut c = libc::CMSG_FIRSTHDR(&msg);
            while !c.is_null() {
                if (*c).cmsg_level == libc::SOL_SOCKET && (*c).cmsg_type == libc::SCM_RIGHTS {
                    let data = libc::CMSG_DATA(c) as *const i32;
                    let count = ((*c).cmsg_len as usize - libc::CMSG_LEN(0) as usize) / std::mem::size_of::<i32>();
                    for k in 0..count { fds.push_back(std::os::fd::OwnedFd::from_raw_fd(std::ptr::read_unaligned(data.add(k)))); }
                }
                c = libc::CMSG_NXTHDR(&msg, c);
            }
            Ok(n)
        }
    }
}

/// Plain pipes' halves (Windows: the host's stdin and stdout).
#[allow(dead_code)]
pub mod pipe {
    use super::*;
    use std::io::{Read, Write};

    pub fn sender(mut w: impl Write + Send + 'static) -> SendFn {
        Box::new(move |b: &[u8], _fd: Option<Fd>| { w.write_all(b)?; w.flush() })
    }
    pub fn receiver(mut r: impl Read + Send + 'static) -> RecvFn {
        Box::new(move |buf: &mut [u8], _fds: &mut VecDeque<Fd>| r.read(buf))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_paint_is_checked_before_it_is_read() {
        let cap = 2 * 100 * 50 * 4;
        assert!(check_paint(cap, 0, 100, 50, &[[0, 0, 100, 50]]).is_ok());
        assert!(check_paint(cap, 1, 100, 50, &[[10, 10, 5, 5], [90, 40, 10, 10]]).is_ok());
        assert_eq!(frame_at(100, 50, 1), (100 * 50 * 4, 100 * 50 * 4));
        // Sizes, halves, the segment's end.
        assert!(check_paint(cap, 0, 0, 50, &[[0, 0, 1, 1]]).is_err());
        assert!(check_paint(usize::MAX, 0, MAX_SIDE + 1, 1, &[[0, 0, 1, 1]]).is_err());
        assert!(check_paint(cap, 2, 100, 50, &[[0, 0, 1, 1]]).is_err());
        assert!(check_paint(cap - 1, 1, 100, 50, &[[0, 0, 1, 1]]).is_err());
        // Rectangles: none, too many, empty, outside, overflowing.
        assert!(check_paint(cap, 0, 100, 50, &[]).is_err());
        assert!(check_paint(cap, 0, 100, 50, &[[0, 0, 1, 1]; MAX_RECTS + 1]).is_err());
        assert!(check_paint(cap, 0, 100, 50, &[[0, 0, 0, 5]]).is_err());
        assert!(check_paint(cap, 0, 100, 50, &[[95, 0, 6, 5]]).is_err());
        assert!(check_paint(cap, 0, 100, 50, &[[0, 49, 5, 2]]).is_err());
        assert!(check_paint(cap, 0, 100, 50, &[[u32::MAX, 0, 2, 2]]).is_err());
    }

    #[test]
    fn the_gpu_messages_round_trip() {
        let id = crate::gpu::GpuIdentity { render_node: "/dev/dri/renderD128".into(), driver: "radv Mesa 26.2.4".into(), modifiers: vec![0x0200_0000_0040_1a01, 0], adapter: 0 };
        let desc = crate::gpu::SlotDesc { w: 64, h: 64, format: "bgra".into(), stride: 256, offset: 0, modifier: 0x0200_0000_0040_1a01, handle: 0 };
        let mut d = Decoder::default();
        d.push(&encode(&Cmd::Hello { gpu: Some(id.clone()), port: String::new(), why: String::new(), pid: 7 }));
        d.push(&encode(&Ev::Slot { id: 3, epoch: 2, slot: 1, desc: desc.clone() }));
        d.push(&encode(&Ev::Frame { id: 3, epoch: 2, slot: 1, w: 60, h: 50, rect: [0, 0, 60, 50] }));
        match d.next::<Cmd>() { Some(Ok(Cmd::Hello { gpu: Some(g), .. })) => assert_eq!(g, id), x => panic!("{x:?}") }
        match d.next::<Ev>() { Some(Ok(Ev::Slot { id: 3, epoch: 2, slot: 1, desc: s })) => assert_eq!(s, desc), x => panic!("{x:?}") }
        assert!(matches!(d.next::<Ev>(), Some(Ok(Ev::Frame { id: 3, epoch: 2, slot: 1, w: 60, h: 50, rect: [0, 0, 60, 50] }))));
        // An older Hello (no GPU fields) still reads: the CPU path.
        let mut d = Decoder::default();
        let old = br#"{"c":"Hello","textures":false}"#;
        d.push(&(old.len() as u32).to_le_bytes());
        d.push(old);
        assert!(matches!(d.next::<Cmd>(), Some(Ok(Cmd::Hello { gpu: None, .. }))));
    }

    #[test]
    fn messages_round_trip_in_pieces() {
        let a = encode(&Cmd::Navigate { id: 7, url: "https://example.com/".into() });
        let b = encode(&Ev::Paint { id: 7, epoch: 2, half: 1, w: 10, h: 20, rects: vec![[0, 0, 10, 20]] });
        let mut d = Decoder::default();
        d.push(&a[..3]);
        assert!(d.next::<Cmd>().is_none());
        d.push(&a[3..]);
        match d.next::<Cmd>() { Some(Ok(Cmd::Navigate { id: 7, url })) => assert_eq!(url, "https://example.com/"), x => panic!("{x:?}") }
        d.push(&b);
        match d.next::<Ev>() { Some(Ok(Ev::Paint { id: 7, epoch: 2, half: 1, w: 10, h: 20, rects })) => assert_eq!(rects, vec![[0, 0, 10, 20]]), x => panic!("{x:?}") }
        assert!(d.next::<Ev>().is_none());
    }

    /// A segment's memfd passed with its message, on a real socket pair.
    #[cfg(target_os = "linux")]
    #[test]
    fn an_fd_goes_with_its_message() {
        use std::os::unix::net::UnixStream;
        let (a, b) = UnixStream::pair().unwrap();
        let mut tx = unix::sender(a);
        let mut rx = unix::receiver(b);
        let (seg, fd, _) = crate::shm::Segment::create(4096, 1, 1).unwrap();
        let mut seg = seg;
        seg.bytes_mut()[..3].copy_from_slice(b"abc");
        tx(&encode(&Ev::Title { id: 1, title: "first".into() }), None).unwrap();
        tx(&encode(&Ev::Shm { id: 1, cap: 4096, name: String::new(), epoch: 1 }), fd).unwrap();
        let mut fds = VecDeque::new();
        let mut d = Decoder::default();
        let mut buf = vec![0u8; 65536];
        let mut got = vec![];
        while got.len() < 2 {
            let n = rx(&mut buf, &mut fds).unwrap();
            d.push(&buf[..n]);
            while let Some(m) = d.next::<Ev>() { got.push(m.unwrap()); }
        }
        assert!(matches!(got[1], Ev::Shm { cap: 4096, .. }));
        let fd = fds.pop_front().expect("the fd came");
        let m = crate::shm::Segment::open(4096, Some(fd), "").unwrap();
        assert_eq!(&m.bytes()[..3], b"abc");
    }
}
