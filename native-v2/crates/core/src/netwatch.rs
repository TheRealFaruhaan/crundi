//! The device's network, from the system's own notices (redesign phase 8,
//! the live socket's network change; the web's `netChanged`, phase 3's L3):
//! a change of network (Wi-Fi to mobile data, a cable, back online) is told
//! to the live link, which opens a new socket at once (`live`), and whether
//! the device is offline is told with it (the shell's reconnect line).
//!
//! One thread for the whole process, started with the first watcher, blocked
//! in the system's call until it says something changed: Linux's rtnetlink
//! (addresses, links, routes), macOS's route socket (addresses, links),
//! Windows' IP Helper (unicast addresses, interfaces). No timer, nothing runs
//! while the network stays as it is.
//!
//! A notice is not yet a change: Linux tells an IPv6 address's lifetimes
//! again at every router advertisement, a Wi-Fi driver its scans. So after a
//! notice (and the burst that comes with it, [SETTLE]) each watcher compares
//! the network as it sees it: the machine's addresses on interfaces that are
//! up and running, and the address its own server is reached from (a route
//! that moved). Only a difference is a change. Windows' address added or
//! removed is a change as it is.

use std::{
    net::{IpAddr, SocketAddr, UdpSocket},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex, OnceLock, Weak,
    },
    time::Duration,
};

/// How long after a notice the burst that comes with it is let in, before
/// the network is looked at (one change, not five).
pub const SETTLE: Duration = Duration::from_millis(300);

/// One watcher: the live link's. Dropped, it is no longer told.
pub struct NetWatch {
    generation: AtomicU64,
    offline: AtomicBool,
    /// The server's address, once a connection is made (its route is watched).
    target: Mutex<Option<SocketAddr>>,
    /// The network as last seen: the addresses, and the route to the target.
    last: Mutex<(String, Option<(SocketAddr, Option<IpAddr>)>)>,
    on_change: Box<dyn Fn(bool) + Send + Sync>,
}

impl NetWatch {
    /// A watcher the system's notices don't reach (`watch` registers one).
    pub fn new(on_change: impl Fn(bool) + Send + Sync + 'static) -> NetWatch {
        let addrs = addresses();
        NetWatch {
            generation: AtomicU64::new(0),
            offline: AtomicBool::new(is_offline(&addrs, None)),
            target: Mutex::new(None),
            last: Mutex::new((addrs, None)),
            on_change: Box::new(on_change),
        }
    }

    /// Changes seen so far (a change makes it differ from a value read before).
    pub fn generation(&self) -> u64 { self.generation.load(Ordering::SeqCst) }
    /// No network to reach the server on (as last seen).
    pub fn offline(&self) -> bool { self.offline.load(Ordering::SeqCst) }
    /// The server's address now (its route is part of what is compared).
    pub fn set_target(&self, to: SocketAddr) { *self.target.lock().unwrap() = Some(to); }

    /// A change, as the system's notice would make it (and for tests).
    pub fn changed(&self, offline: bool) {
        self.offline.store(offline, Ordering::SeqCst);
        self.generation.fetch_add(1, Ordering::SeqCst);
        (self.on_change)(offline);
    }

    /// After a notice: compare the network with the last look; a change is told.
    /// `hard`: the system said an address came or went (Windows): a change
    /// whatever the comparison says.
    fn look(&self, addrs: &str, hard: bool) {
        let target = *self.target.lock().unwrap();
        let route = target.map(|t| (t, route_to(t)));
        let changed = {
            let mut last = self.last.lock().unwrap();
            // The route counts only when it was looked at for the same server before.
            let moved = matches!((&last.1, &route), (Some((t1, r1)), Some((t2, r2))) if t1 == t2 && r1 != r2);
            let c = hard || last.0 != addrs || moved;
            *last = (addrs.to_string(), route);
            c
        };
        if changed { self.changed(is_offline(addrs, route)); }
    }
}

/// Offline: no address to go out from, or no route to the server (a server
/// on this machine is always reached).
fn is_offline(addrs: &str, route: Option<(SocketAddr, Option<IpAddr>)>) -> bool {
    match route {
        Some((t, _)) if t.ip().is_loopback() => false,
        Some((_, None)) => true,
        Some((_, Some(_))) => false,
        None => addrs.is_empty() && cfg!(unix),
    }
}

/// The address this machine would reach `to` from (no packet is sent: a UDP
/// socket's connect only picks the route). None: no route.
pub fn route_to(to: SocketAddr) -> Option<IpAddr> {
    let bind: SocketAddr = if to.is_ipv4() { "0.0.0.0:0".parse().ok()? } else { "[::]:0".parse().ok()? };
    let s = UdpSocket::bind(bind).ok()?;
    s.connect(to).ok()?;
    s.local_addr().ok().map(|a| a.ip())
}

/// Start watching (the thread starts with the first watcher); `on_change`
/// hears each change, with whether the device is offline now, on the
/// watcher's thread.
pub fn watch(on_change: impl Fn(bool) + Send + Sync + 'static) -> Arc<NetWatch> {
    let w = Arc::new(NetWatch::new(on_change));
    let subs = SUBS.get_or_init(|| {
        if let Err(e) = std::thread::Builder::new().name("netwatch".into()).spawn(os::run) { log::warn!("netwatch: no thread: {e}"); }
        Mutex::new(Vec::new())
    });
    let mut s = subs.lock().unwrap();
    s.retain(|x| x.strong_count() > 0);
    s.push(Arc::downgrade(&w));
    w
}

static SUBS: OnceLock<Mutex<Vec<Weak<NetWatch>>>> = OnceLock::new();

/// The system said something changed: every watcher looks.
fn notice(hard: bool) {
    let Some(subs) = SUBS.get() else { return };
    let live: Vec<Arc<NetWatch>> = subs.lock().unwrap().iter().filter_map(|w| w.upgrade()).collect();
    if live.is_empty() { return; }
    let addrs = addresses();
    for w in live { w.look(&addrs, hard); }
}

/// The machine's addresses on interfaces that are up and running, loopback
/// left out, sorted (the network as compared). Windows: none (its notices
/// say what came and went).
pub fn addresses() -> String {
    #[cfg(unix)]
    {
        let mut v = os::addresses();
        v.sort();
        v.dedup();
        v.join(" ")
    }
    #[cfg(not(unix))]
    { String::new() }
}

#[cfg(unix)]
mod os {
    use std::net::{Ipv4Addr, Ipv6Addr};

    pub fn addresses() -> Vec<String> {
        let mut out = vec![];
        // SAFETY: getifaddrs gives a list we only read, then free once.
        unsafe {
            let mut head: *mut libc::ifaddrs = std::ptr::null_mut();
            if libc::getifaddrs(&mut head) != 0 { return out; }
            let mut p = head;
            while !p.is_null() {
                let a = &*p;
                p = a.ifa_next;
                let flags = a.ifa_flags as libc::c_int;
                if flags & libc::IFF_LOOPBACK != 0 || flags & libc::IFF_UP == 0 || flags & libc::IFF_RUNNING == 0 || a.ifa_addr.is_null() { continue; }
                let name = std::ffi::CStr::from_ptr(a.ifa_name).to_string_lossy();
                let ip = match (*a.ifa_addr).sa_family as libc::c_int {
                    libc::AF_INET => { let s = &*(a.ifa_addr as *const libc::sockaddr_in); Ipv4Addr::from(u32::from_be(s.sin_addr.s_addr)).to_string() }
                    libc::AF_INET6 => { let s = &*(a.ifa_addr as *const libc::sockaddr_in6); Ipv6Addr::from(s.sin6_addr.s6_addr).to_string() }
                    _ => continue,
                };
                out.push(format!("{name}={ip}"));
            }
            libc::freeifaddrs(head);
        }
        out
    }

    /// Blocked on the system's socket; each notice (and its burst) is one look.
    pub fn run() {
        let Some(fd) = open() else { log::warn!("netwatch: the system's notices are not available here"); return };
        let mut buf = vec![0u8; 16 * 1024];
        loop {
            // SAFETY: a read into our own buffer, on our own socket.
            let n = unsafe { libc::recv(fd, buf.as_mut_ptr().cast(), buf.len(), 0) };
            if n < 0 {
                if std::io::Error::last_os_error().kind() == std::io::ErrorKind::Interrupted { continue; }
                log::warn!("netwatch: {}", std::io::Error::last_os_error());
                return;
            }
            if !wanted(&buf[..n as usize]) { continue; }
            std::thread::sleep(super::SETTLE);
            // The burst: what came meanwhile is the same change.
            // SAFETY: as above, without waiting.
            while unsafe { libc::recv(fd, buf.as_mut_ptr().cast(), buf.len(), libc::MSG_DONTWAIT) } > 0 {}
            super::notice(false);
        }
    }

    #[cfg(target_os = "linux")]
    pub(super) fn open() -> Option<libc::c_int> {
        // SAFETY: a netlink socket bound to the route groups; checked.
        unsafe {
            let fd = libc::socket(libc::AF_NETLINK, libc::SOCK_RAW | libc::SOCK_CLOEXEC, libc::NETLINK_ROUTE);
            if fd < 0 { return None; }
            let mut sa: libc::sockaddr_nl = std::mem::zeroed();
            sa.nl_family = libc::AF_NETLINK as libc::sa_family_t;
            sa.nl_groups = (libc::RTMGRP_LINK | libc::RTMGRP_IPV4_IFADDR | libc::RTMGRP_IPV6_IFADDR | libc::RTMGRP_IPV4_ROUTE | libc::RTMGRP_IPV6_ROUTE) as u32;
            if libc::bind(fd, (&sa as *const libc::sockaddr_nl).cast(), std::mem::size_of::<libc::sockaddr_nl>() as libc::socklen_t) != 0 { libc::close(fd); return None; }
            Some(fd)
        }
    }
    /// Every rtnetlink message of those groups is a notice (the look decides).
    #[cfg(target_os = "linux")]
    fn wanted(_msg: &[u8]) -> bool { true }

    #[cfg(not(target_os = "linux"))]
    pub(super) fn open() -> Option<libc::c_int> {
        // SAFETY: a route socket for every family; checked.
        let fd = unsafe { libc::socket(libc::PF_ROUTE, libc::SOCK_RAW, libc::AF_UNSPEC) };
        (fd >= 0).then_some(fd)
    }
    /// The route socket tells every route (each neighbour learnt): only an
    /// address that came or went, or an interface's change, is a notice.
    /// (rtm_type is the fourth byte of every message: msglen u16, version, type.)
    #[cfg(not(target_os = "linux"))]
    fn wanted(msg: &[u8]) -> bool {
        const RTM_NEWADDR: u8 = 0xc;
        const RTM_DELADDR: u8 = 0xd;
        const RTM_IFINFO: u8 = 0xe;
        msg.len() > 3 && matches!(msg[3], RTM_NEWADDR | RTM_DELADDR | RTM_IFINFO)
    }
}

#[cfg(windows)]
mod os {
    use std::sync::mpsc;
    use windows_sys::Win32::{
        Foundation::HANDLE,
        NetworkManagement::IpHelper::{NotifyIpInterfaceChange, NotifyUnicastIpAddressChange, MibAddInstance, MibDeleteInstance, MIB_IPINTERFACE_ROW, MIB_NOTIFICATION_TYPE, MIB_UNICASTIPADDRESS_ROW},
        Networking::WinSock::AF_UNSPEC,
    };

    static TX: std::sync::OnceLock<std::sync::Mutex<mpsc::Sender<bool>>> = std::sync::OnceLock::new();
    fn send(hard: bool) { if let Some(tx) = TX.get() { let _ = tx.lock().unwrap().send(hard); } }

    unsafe extern "system" fn on_address(_: *const core::ffi::c_void, _: *const MIB_UNICASTIPADDRESS_ROW, kind: MIB_NOTIFICATION_TYPE) {
        send(kind == MibAddInstance || kind == MibDeleteInstance);
    }
    unsafe extern "system" fn on_interface(_: *const core::ffi::c_void, _: *const MIB_IPINTERFACE_ROW, kind: MIB_NOTIFICATION_TYPE) {
        send(kind == MibAddInstance || kind == MibDeleteInstance);
    }

    /// IP Helper calls back on a thread of its own; this thread waits on
    /// what they send (and the burst) and looks once.
    pub fn run() {
        let (tx, rx) = mpsc::channel::<bool>();
        let _ = TX.set(std::sync::Mutex::new(tx));
        let (mut h1, mut h2): (HANDLE, HANDLE) = (std::ptr::null_mut(), std::ptr::null_mut());
        // SAFETY: callbacks that only send on a channel; the handles live as long as the process.
        let ok = unsafe {
            NotifyUnicastIpAddressChange(AF_UNSPEC, Some(on_address), std::ptr::null(), 0, &mut h1) == 0
                && NotifyIpInterfaceChange(AF_UNSPEC, Some(on_interface), std::ptr::null(), 0, &mut h2) == 0
        };
        if !ok { log::warn!("netwatch: the system's notices are not available here"); return; }
        while let Ok(first) = rx.recv() {
            std::thread::sleep(super::SETTLE);
            let mut hard = first;
            while let Ok(h) = rx.try_recv() { hard |= h; }
            super::notice(hard);
        }
    }
}

#[cfg(not(any(unix, windows)))]
mod os { pub fn run() {} }

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;

    #[test]
    fn a_look_tells_only_a_change() {
        let heard = Arc::new(AtomicUsize::new(0));
        let h = heard.clone();
        let w = NetWatch::new(move |_| { h.fetch_add(1, Ordering::SeqCst); });
        *w.last.lock().unwrap() = ("eth0=10.0.0.2".into(), None);
        // The same network (an IPv6 lifetime told again): nothing.
        w.look("eth0=10.0.0.2", false);
        assert_eq!((heard.load(Ordering::SeqCst), w.generation()), (0, 0));
        // Another address: a change, online.
        w.look("wlan0=192.168.1.5", false);
        assert_eq!((heard.load(Ordering::SeqCst), w.generation(), w.offline()), (1, 1, false));
        // Windows' address added or removed: a change as it is.
        w.look("wlan0=192.168.1.5", true);
        assert_eq!(w.generation(), 2);
        // A server on this machine: its route is loopback, never offline.
        let local: SocketAddr = "127.0.0.1:4460".parse().unwrap();
        assert_eq!(route_to(local), Some("127.0.0.1".parse().unwrap()));
        w.set_target(local);
        w.look("", false);
        assert_eq!(w.generation(), 3);
        assert!(!w.offline(), "a server on this machine is reached offline too");
        // The route seen for the same server again, unchanged: nothing.
        w.look("", false);
        assert_eq!(w.generation(), 3);
    }

    #[test]
    fn offline_is_no_route_or_no_address() {
        let t: SocketAddr = "203.0.113.9:443".parse().unwrap();
        assert!(is_offline("", Some((t, None))));
        assert!(!is_offline("eth0=10.0.0.2", Some((t, Some("10.0.0.2".parse().unwrap())))));
        assert!(!is_offline("", Some(("127.0.0.1:1".parse().unwrap(), None))));
        assert_eq!(is_offline("", None), cfg!(unix));
    }

    /// This machine's addresses: never loopback.
    #[cfg(unix)]
    #[test]
    fn addresses_leave_loopback_out() {
        assert!(!addresses().split(' ').any(|a| a.ends_with("=127.0.0.1") || a.ends_with("=::1")), "{}", addresses());
    }

    /// The system's socket for its notices opens here (Linux, macOS).
    #[cfg(unix)]
    #[test]
    fn the_systems_socket_opens() {
        let fd = super::os::open().expect("the system's notices");
        // SAFETY: our own socket.
        unsafe { libc::close(fd) };
    }

    /// The system's own notice (Linux): run alone in a network namespace of
    /// its own, where an address can be added without privileges:
    ///   unshare -rn <the test binary> --ignored netwatch::tests::the_systems_notice
    #[cfg(target_os = "linux")]
    #[test]
    #[ignore]
    fn the_systems_notice() {
        let heard = Arc::new(AtomicUsize::new(0));
        let h = heard.clone();
        let _w = watch(move |_| { h.fetch_add(1, Ordering::SeqCst); });
        std::thread::sleep(Duration::from_millis(200));
        let ip = |a: &[&str]| assert!(std::process::Command::new("ip").args(a).status().unwrap().success(), "ip {a:?}");
        ip(&["link", "add", "nw0", "type", "dummy"]);
        ip(&["link", "set", "nw0", "up"]);
        ip(&["addr", "add", "10.9.8.7/24", "dev", "nw0"]);
        let t = std::time::Instant::now();
        while heard.load(Ordering::SeqCst) == 0 && t.elapsed() < Duration::from_secs(3) { std::thread::sleep(Duration::from_millis(20)); }
        assert!(heard.load(Ordering::SeqCst) >= 1, "no change heard for a new address");
        // Nothing more while the network stays as it is.
        let n = heard.load(Ordering::SeqCst);
        std::thread::sleep(Duration::from_secs(1));
        assert_eq!(heard.load(Ordering::SeqCst), n);
        ip(&["addr", "del", "10.9.8.7/24", "dev", "nw0"]);
        let t = std::time::Instant::now();
        while heard.load(Ordering::SeqCst) == n && t.elapsed() < Duration::from_secs(3) { std::thread::sleep(Duration::from_millis(20)); }
        assert!(heard.load(Ordering::SeqCst) > n, "no change heard for an address gone");
    }
}
