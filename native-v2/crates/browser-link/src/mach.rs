//! macOS: how a slot's surface crosses from the browser host to the app
//! (docs/build/redesign-8-gpu.md 3.4), as plain mach ports (nothing of
//! IOSurface here). The app checks in a bootstrap service of its own,
//! `com.crundi.pages.<pid>.<random>` (`bootstrap_check_in`, as Chromium's
//! MachPortRendezvous does), and names it in `Hello`; the host looks it up
//! and sends, per slot, one message holding one port (a send right, moved)
//! and the slot's key {view, epoch, slot}. Each message received carries its
//! sender's pid (the audit trailer), so the app can keep only the host's.
//!
//! Rights: a `Port` is one user reference of a send right of this task, let
//! go when it is dropped. `send` moves its port into the message (gone from
//! here once sent; also when the send fails, after which it is deallocated
//! or was destroyed by the kernel). A received `Message` owns the right that
//! came with it. Anything that is not one of our messages is destroyed with
//! its rights (`mach_msg_destroy`).

use mach2::bootstrap::{bootstrap_check_in, bootstrap_look_up, bootstrap_port, bootstrap_strerror};
use mach2::kern_return::{kern_return_t, KERN_SUCCESS};
use mach2::mach_port::{mach_port_deallocate, mach_port_mod_refs};
use mach2::message::{
    mach_msg, mach_msg_audit_trailer_t, mach_msg_body_t, mach_msg_destroy, mach_msg_header_t, mach_msg_port_descriptor_t,
    MACH_MSGH_BITS, MACH_MSGH_BITS_COMPLEX, MACH_MSG_PORT_DESCRIPTOR, MACH_MSG_SUCCESS, MACH_MSG_TIMEOUT_NONE,
    MACH_MSG_TRAILER_FORMAT_0, MACH_MSG_TYPE_COPY_SEND, MACH_MSG_TYPE_MOVE_SEND, MACH_RCV_BODY_ERROR, MACH_RCV_HEADER_ERROR,
    MACH_RCV_INTERRUPTED, MACH_RCV_MSG, MACH_RCV_TOO_LARGE, MACH_RCV_TRAILER_AUDIT, MACH_SEND_INVALID_MEMORY,
    MACH_SEND_INVALID_RIGHT, MACH_SEND_INVALID_TYPE, MACH_SEND_MSG,
};
use mach2::port::{mach_port_limits_t, mach_port_t, MACH_PORT_DEAD, MACH_PORT_NULL, MACH_PORT_QLIMIT_LARGE, MACH_PORT_RIGHT_RECEIVE};
use mach2::traps::mach_task_self;
use std::ffi::{CStr, CString};

/// A slot's key: (view, the set's epoch, the slot). The check's is
/// `gpu::PROBE_KEY`.
pub type Key = (u64, u32, u32);

/// Our messages' id ("crup").
const MSG_ID: i32 = 0x6372_7570;

unsafe extern "C" {
    // (mach/mach_port.h; not in mach2.)
    fn mach_port_set_attributes(task: mach_port_t, name: mach_port_t, flavor: i32, info: *mut i32, count: u32) -> kern_return_t;
}
const MACH_PORT_LIMITS_INFO: i32 = 1;

/// One user reference of a send right of this task: deallocated when dropped.
#[derive(Debug)]
pub struct Port(mach_port_t);

impl Port {
    /// Takes over `name`, a send right of this task (one user reference).
    ///
    /// # Safety
    /// The caller holds that reference and gives it up.
    pub unsafe fn from_raw(name: mach_port_t) -> Port { Port(name) }
    /// The right's name in this task, still held by this.
    pub fn as_raw(&self) -> mach_port_t { self.0 }
    /// The name, the reference given up by this (moved into a message).
    pub fn into_raw(self) -> mach_port_t {
        let n = self.0;
        std::mem::forget(self);
        n
    }
}

impl Drop for Port {
    fn drop(&mut self) {
        if self.0 != MACH_PORT_NULL && self.0 != MACH_PORT_DEAD {
            unsafe { mach_port_deallocate(mach_task_self(), self.0) };
        }
    }
}

/// The key as it travels: the view's low half first.
#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Body { view: [u32; 2], epoch: u32, slot: u32 }

/// One message as it is sent: one port, the key.
#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Sent {
    header: mach_msg_header_t,
    body: mach_msg_body_t,
    port: mach_msg_port_descriptor_t,
    key: Body,
}

/// One message as it is received: the audit trailer after it.
#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Received {
    sent: Sent,
    trailer: mach_msg_audit_trailer_t,
}

/// mach/message.h's MACH_RCV_TRAILER_TYPE and MACH_RCV_TRAILER_ELEMENTS.
fn trailer_option(kind: u32, elements: u32) -> i32 { (((kind & 0xf) << 28) | ((elements & 0xf) << 24)) as i32 }

fn bootstrap_words(kr: kern_return_t) -> String {
    let s = unsafe { bootstrap_strerror(kr) };
    if s.is_null() { format!("{kr:#x}") } else { format!("{} ({kr:#x})", unsafe { CStr::from_ptr(s) }.to_string_lossy()) }
}

/// A new name for the app's service: `com.crundi.pages.<pid>.<random>`.
pub fn new_name() -> String {
    use std::hash::{BuildHasher, Hasher};
    let mut h = std::collections::hash_map::RandomState::new().build_hasher();
    h.write_u128(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
    format!("com.crundi.pages.{}.{:016x}", std::process::id(), h.finish())
}

/// What came: a slot's key, the port (ours now), and who sent it.
#[derive(Debug)]
pub struct Message {
    pub key: Key,
    pub port: Port,
    /// The sender's pid, from the audit trailer (the kernel's word, not the sender's).
    pub pid: i32,
}

/// The app's service: the receive right it checked in under its name.
#[derive(Debug)]
pub struct Service {
    name: String,
    port: mach_port_t,
}

impl Service {
    /// Checks in `name` with the bootstrap server: messages sent to it come here.
    pub fn check_in(name: &str) -> Result<Service, String> {
        let c = CString::new(name).map_err(|_| "a service name with a NUL".to_string())?;
        let mut port = MACH_PORT_NULL;
        let kr = unsafe { bootstrap_check_in(bootstrap_port, c.as_ptr(), &mut port) };
        if kr != KERN_SUCCESS { return Err(format!("bootstrap_check_in({name}): {}", bootstrap_words(kr))); }
        // Room for a burst (three slots a set, several views at once; the default is 5), so the
        // host's send never waits for the app.
        let mut limits = mach_port_limits_t { mpl_qlimit: MACH_PORT_QLIMIT_LARGE };
        let kr = unsafe { mach_port_set_attributes(mach_task_self(), port, MACH_PORT_LIMITS_INFO, &mut limits as *mut mach_port_limits_t as *mut i32, 1) };
        if kr != KERN_SUCCESS { eprintln!("[browser] the slots' service keeps its default queue: mach_port_set_attributes {kr:#x}"); }
        Ok(Service { name: name.to_string(), port })
    }

    pub fn name(&self) -> &str { &self.name }

    /// The next message, waited for as long as it takes (a thread of its own). Ok(None): one
    /// that was not ours (another layout, a message too large), destroyed with its rights.
    /// Err: the service cannot receive any more.
    pub fn receive(&self) -> Result<Option<Message>, String> {
        let mut m = Received::default();
        let options = MACH_RCV_MSG | trailer_option(MACH_MSG_TRAILER_FORMAT_0, MACH_RCV_TRAILER_AUDIT);
        let r = unsafe { mach_msg(&mut m.sent.header, options, 0, std::mem::size_of::<Received>() as u32, self.port, MACH_MSG_TIMEOUT_NONE, MACH_PORT_NULL) };
        match r {
            MACH_MSG_SUCCESS => {}
            // (Too large: the kernel destroyed it. Header or body errors: what came was let go.)
            MACH_RCV_TOO_LARGE | MACH_RCV_INTERRUPTED | MACH_RCV_HEADER_ERROR | MACH_RCV_BODY_ERROR => return Ok(None),
            e => return Err(format!("mach_msg (receive): {e:#x}")),
        }
        let s = m.sent;
        let ours = s.header.msgh_size as usize == std::mem::size_of::<Sent>()
            && s.header.msgh_bits & MACH_MSGH_BITS_COMPLEX != 0
            && s.header.msgh_id == MSG_ID
            // (No reply right asked for: nothing else came in the header.)
            && s.header.msgh_remote_port == MACH_PORT_NULL
            && s.body.msgh_descriptor_count == 1
            && s.port.type_ as u32 == MACH_MSG_PORT_DESCRIPTOR
            // (A moved send right arrives as MACH_MSG_TYPE_PORT_SEND, the same number.)
            && s.port.disposition as u32 == MACH_MSG_TYPE_MOVE_SEND
            && s.port.name != MACH_PORT_NULL && s.port.name != MACH_PORT_DEAD
            && m.trailer.msgh_trailer_type == MACH_MSG_TRAILER_FORMAT_0
            && m.trailer.msgh_trailer_size as usize >= std::mem::size_of::<mach_msg_audit_trailer_t>();
        if !ours {
            unsafe { mach_msg_destroy(&mut m.sent.header) };
            return Ok(None);
        }
        let k = s.key;
        let key = ((k.view[1] as u64) << 32 | k.view[0] as u64, k.epoch, k.slot);
        // The audit token's pid (audit_token_to_pid).
        let pid = m.trailer.msgh_audit.val[5] as i32;
        Ok(Some(Message { key, port: Port(s.port.name), pid }))
    }
}

impl Drop for Service {
    fn drop(&mut self) {
        unsafe { mach_port_mod_refs(mach_task_self(), self.port, MACH_PORT_RIGHT_RECEIVE, -1) };
    }
}

/// `port` with `key` to the service checked in as `service` (looked up here). The right goes
/// with the message; if it cannot be sent it is let go here.
pub fn send(service: &str, port: Port, key: Key) -> Result<(), String> {
    let c = CString::new(service).map_err(|_| "a service name with a NUL".to_string())?;
    let mut dest = MACH_PORT_NULL;
    let kr = unsafe { bootstrap_look_up(bootstrap_port, c.as_ptr(), &mut dest) };
    if kr != KERN_SUCCESS { return Err(format!("bootstrap_look_up({service}): {}", bootstrap_words(kr))); }
    // (The service's send right from the bootstrap server: ours, let go at the end.)
    let dest = Port(dest);
    let mut m = Sent {
        header: mach_msg_header_t {
            msgh_bits: MACH_MSGH_BITS(MACH_MSG_TYPE_COPY_SEND, 0) | MACH_MSGH_BITS_COMPLEX,
            msgh_size: std::mem::size_of::<Sent>() as u32,
            msgh_remote_port: dest.as_raw(),
            msgh_local_port: MACH_PORT_NULL,
            msgh_voucher_port: MACH_PORT_NULL,
            msgh_id: MSG_ID,
        },
        body: mach_msg_body_t { msgh_descriptor_count: 1 },
        port: mach_msg_port_descriptor_t::new(port.as_raw(), MACH_MSG_TYPE_MOVE_SEND),
        key: Body { view: [key.0 as u32, (key.0 >> 32) as u32], epoch: key.1, slot: key.2 },
    };
    // (No timeout: the service's queue has room for far more than a host sends at once, and
    // the app's thread empties it.)
    let r = unsafe { mach_msg(&mut m.header, MACH_SEND_MSG, m.header.msgh_size, 0, MACH_PORT_NULL, MACH_MSG_TIMEOUT_NONE, MACH_PORT_NULL) };
    match r {
        MACH_MSG_SUCCESS => { let _ = port.into_raw(); Ok(()) }
        // The kernel destroyed the message, and the right in it.
        MACH_SEND_INVALID_MEMORY | MACH_SEND_INVALID_RIGHT | MACH_SEND_INVALID_TYPE => { let _ = port.into_raw(); Err(format!("mach_msg (send): {r:#x}")) }
        // Nothing was sent: the right is still ours, let go as `port` goes.
        _ => Err(format!("mach_msg (send): {r:#x}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mach2::mach_port::{mach_port_allocate, mach_port_insert_right};
    use mach2::message::MACH_MSG_TYPE_MAKE_SEND;

    /// A port of this task's: its receive right, and a send right made from it.
    fn new_port() -> mach_port_t {
        let task = unsafe { mach_task_self() };
        let mut p = MACH_PORT_NULL;
        assert_eq!(unsafe { mach_port_allocate(task, MACH_PORT_RIGHT_RECEIVE, &mut p) }, KERN_SUCCESS);
        assert_eq!(unsafe { mach_port_insert_right(task, p, p, MACH_MSG_TYPE_MAKE_SEND) }, KERN_SUCCESS);
        p
    }

    #[test]
    fn a_port_crosses_by_the_service_with_its_key_and_sender() {
        let name = new_name();
        assert!(name.starts_with(&format!("com.crundi.pages.{}.", std::process::id())));
        let service = Service::check_in(&name).expect("check in");
        assert_eq!(service.name(), name);
        let p = new_port();
        let key = (u64::MAX - 1, 7, 2);
        send(&name, unsafe { Port::from_raw(p) }, key).expect("send");
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || { let _ = tx.send(service.receive()); });
        let m = rx.recv_timeout(std::time::Duration::from_secs(10)).expect("nothing came in 10 s").expect("receive").expect("our message refused");
        assert_eq!(m.key, key);
        assert_eq!(m.pid, std::process::id() as i32, "the sender, from the audit trailer");
        // (Send and receive rights of one port share their name in a task.)
        assert_eq!(m.port.as_raw(), p, "the same port");
        drop(m);
        unsafe { mach_port_mod_refs(mach_task_self(), p, MACH_PORT_RIGHT_RECEIVE, -1) };
        // A name nobody checked in: refused, and the right let go.
        let q = new_port();
        assert!(send(&format!("{name}.nobody"), unsafe { Port::from_raw(q) }, key).is_err());
        unsafe { mach_port_mod_refs(mach_task_self(), q, MACH_PORT_RIGHT_RECEIVE, -1) };
    }
}
