//! Copy, cut and paste in a drawer page, both ways (389cbd68).
//!
//! The browser host draws off screen, in a process of its own: its
//! Chromium's clipboard is not reliably the system's (no window of its own,
//! and on Wayland not the app's display at all), so the app's clipboard is
//! the one used. A copy or cut runs in the page as a `copy` / `cut` event
//! carrying a DataTransfer of ours (a page's own handler fills it, as an
//! editor's does), else the selection is taken; the text comes back and the
//! app puts it on the system clipboard. A paste is a `paste` event carrying
//! the clipboard's text and images as files (a page's own handler takes
//! them, as a chat page takes a picture); a field the page left alone gets
//! the text as typed (execCommand insertText: its input events, its undo).
//! Select all is the frame's own command.
//!
//! The keys (Ctrl+C / X / V, Ctrl+Insert, Shift+Delete, Shift+Insert, ⌘ on
//! macOS), the right-click menu the app draws (the page's edit flags say
//! what it allows) and, on Linux, the middle button (the primary selection
//! into the field under it) all come here. Results that need the app (the
//! clipboard written, a menu shown) wait in this module's queues for the
//! page view's pump, which has the app.

use crate::engine;
use serde_json::{json, Value};
use std::{cell::RefCell, collections::VecDeque};

/// What a key does to the clipboard.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Op { Copy, Cut, Paste, PastePlain }

/// The edit shortcut a key is, if any: `ctrl` is Control, `cmd` the
/// platform key (⌘ on macOS: there it is the one that edits).
pub fn shortcut(key: &str, ctrl: bool, shift: bool, alt: bool, cmd: bool) -> Option<Op> {
    if alt { return None; }
    let primary = if cfg!(target_os = "macos") { cmd && !ctrl } else { ctrl && !cmd };
    let k = key.to_ascii_lowercase();
    match (k.as_str(), primary, shift) {
        ("c", true, false) => Some(Op::Copy),
        ("x", true, false) => Some(Op::Cut),
        ("v", true, false) => Some(Op::Paste),
        // Paste as plain text (Chrome's Ctrl+Shift+V).
        ("v", true, true) => Some(Op::PastePlain),
        ("insert", true, false) if !cfg!(target_os = "macos") => Some(Op::Copy),
        ("insert", false, true) if !ctrl && !cmd => Some(Op::Paste),
        ("delete", false, true) if !ctrl && !cmd => Some(Op::Cut),
        _ => None,
    }
}

/// Something for the app to do once the page answered.
#[derive(Debug, Clone, PartialEq)]
pub enum Out {
    /// Put this text on the clipboard (and, on Linux, the primary selection).
    Text(String),
    /// Put this image on the clipboard: its type and bytes.
    Image(String, Vec<u8>),
}

/// A right click the page let through (the host's `Ev::Menu`).
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Menu { pub x: i32, pub y: i32, pub edit: u32, pub editable: bool, pub link: String, pub image: String, pub selection: String }

// CEF's edit flags (cef_context_menu_edit_state_flags_t).
const CAN_CUT: u32 = 4;
const CAN_COPY: u32 = 8;
const CAN_PASTE: u32 = 16;
const CAN_SELECT_ALL: u32 = 64;

/// One item of the drawer page's menu: its id, label and whether it is on.
#[derive(Debug, Clone, PartialEq)]
pub struct Item { pub id: &'static str, pub label: &'static str, pub on: bool, pub sep: bool }

impl Menu {
    /// The menu's items: Cut, Copy, Paste in a field (each as the page
    /// allows), Copy where text is selected, Select all; then Copy link
    /// address over a link and Copy image over a picture.
    pub fn items(&self, clipboard_has: bool) -> Vec<Item> {
        let mut v = Vec::new();
        let has_sel = !self.selection.is_empty();
        if self.editable {
            v.push(Item { id: "cut", label: "Cut", on: self.edit & CAN_CUT != 0, sep: false });
            v.push(Item { id: "copy", label: "Copy", on: self.edit & CAN_COPY != 0, sep: false });
            v.push(Item { id: "paste", label: "Paste", on: self.edit & CAN_PASTE != 0 && clipboard_has, sep: false });
        } else if has_sel {
            v.push(Item { id: "copy", label: "Copy", on: self.edit & CAN_COPY != 0 || has_sel, sep: false });
        }
        v.push(Item { id: "select-all", label: "Select all", on: self.edit & CAN_SELECT_ALL != 0 || !self.editable, sep: !v.is_empty() });
        let first_extra = !v.is_empty();
        if !self.link.is_empty() { v.push(Item { id: "copy-link", label: "Copy link address", on: true, sep: first_extra }); }
        if !self.image.is_empty() { v.push(Item { id: "copy-image", label: "Copy image", on: true, sep: first_extra && self.link.is_empty() }); }
        v
    }
}

thread_local! {
    static OUT: RefCell<VecDeque<Out>> = const { RefCell::new(VecDeque::new()) };
    static MENUS: RefCell<Option<(usize, Menu)>> = const { RefCell::new(None) };
}

/// The clipboard writes waiting for the app (the page view's pump).
pub fn take_out() -> Vec<Out> { OUT.with(|o| o.borrow_mut().drain(..).collect()) }

fn put(o: Out) { OUT.with(|q| q.borrow_mut().push_back(o)); crate::wake(); }

/// The right click waiting for its menu (panel, where and what).
pub fn take_menu() -> Option<(usize, Menu)> { MENUS.with(|m| m.borrow_mut().take()) }

/// The host's right click: the page view shows the menu at its next pump.
pub(crate) fn menu(i: usize, m: Menu) { MENUS.with(|x| *x.borrow_mut() = Some((i, m))); crate::wake(); }

// The page's side. A field (input of a text kind, a textarea) or an
// editable element; the document is the innermost one the keys are in
// (same-origin frames). A password field is never copied out (as Chrome).
const DEEP: &str = r#"function crundiDeep(){var d=document,a=d.activeElement;while(a&&(a.tagName==='IFRAME'||a.tagName==='FRAME')){try{var c=a.contentDocument;if(!c)break;d=c;a=d.activeElement;}catch(e){break;}}return {d:d,el:(a&&a!==d.body)?a:null};}
function crundiField(el){return !!el&&(el.tagName==='TEXTAREA'||(el.tagName==='INPUT'&&/^(text|search|url|tel|email|number|password|)$/i.test(el.type||'')));}"#;

/// The copy or cut, in the page: what goes on the clipboard.
pub fn copy_js(cut: bool) -> String {
    format!(r#"(function(cut){{{DEEP}
var f=crundiDeep(),d=f.d,el=f.el,s=d.getSelection();
var at=el||(s&&s.anchorNode?(s.anchorNode.nodeType===1?s.anchorNode:s.anchorNode.parentElement):null)||d.body||d.documentElement;
var dt=new DataTransfer(),ev=new ClipboardEvent(cut?'cut':'copy',{{clipboardData:dt,bubbles:true,cancelable:true,composed:true}});
var taken=!at.dispatchEvent(ev),field=crundiField(el),text='';
if(taken){{text=dt.getData('text/plain');}}
else if(field){{if(el.type==='password')return {{text:'',taken:false,password:true}};try{{text=el.value.substring(el.selectionStart,el.selectionEnd);}}catch(e){{text='';}}}}
else{{text=s?String(s):'';}}
if(cut&&!taken&&text){{
 if(field){{if(!el.readOnly&&!el.disabled){{el.setRangeText('',el.selectionStart,el.selectionEnd,'end');el.dispatchEvent(new InputEvent('input',{{bubbles:true,inputType:'deleteByCut'}}));}}}}
 else if(el&&el.isContentEditable){{d.execCommand('delete');}}
}}
return {{text:text,taken:taken}};}})({cut})"#)
}

/// The paste, in the page: a `paste` event with the text and the images as
/// files; a field the page left alone gets the text. `at`: first put the
/// caret at that point (the middle button), and only if it is over a field.
pub fn paste_js(text: &str, files: &[(String, String, String)], at: Option<(f64, f64)>) -> String {
    let files: Vec<Value> = files.iter().map(|(name, ty, b64)| json!({ "name": name, "type": ty, "b64": b64 })).collect();
    let at = match at { Some((x, y)) => json!([x, y]), None => Value::Null };
    format!(r#"(function(text,files,at){{{DEEP}
var f=crundiDeep(),d=f.d,el=f.el;
if(at){{var p=document.elementFromPoint(at[0],at[1]);var e=p&&p.closest?p.closest('textarea,input,[contenteditable]'):null;
 if(!e||(e.tagName==='INPUT'&&!crundiField(e))||e.getAttribute('contenteditable')==='false')return {{taken:false,editable:false,placed:false}};
 d=document;el=e;el.focus();
 if(el.isContentEditable&&d.caretRangeFromPoint){{var r=d.caretRangeFromPoint(at[0],at[1]);if(r){{var s=d.getSelection();s.removeAllRanges();s.addRange(r);}}}}}}
var to=el||d.body||d.documentElement,dt=new DataTransfer();
if(text)dt.setData('text/plain',text);
for(var i=0;i<files.length;i++){{try{{var b=atob(files[i].b64),u=new Uint8Array(b.length);for(var j=0;j<b.length;j++)u[j]=b.charCodeAt(j);dt.items.add(new File([u],files[i].name,{{type:files[i].type}}));}}catch(e){{}}}}
var ev=new ClipboardEvent('paste',{{clipboardData:dt,bubbles:true,cancelable:true,composed:true}});
var taken=!to.dispatchEvent(ev),ed=!!el&&(crundiField(el)||el.isContentEditable),typed=false;
if(!taken&&text&&ed&&!el.readOnly&&!el.disabled){{
 typed=d.execCommand('insertText',false,text);
 if(!typed&&el.setRangeText){{el.setRangeText(text,el.selectionStart,el.selectionEnd,'end');el.dispatchEvent(new InputEvent('input',{{bubbles:true,inputType:'insertFromPaste',data:text}}));typed=true;}}
}}
return {{taken:taken,editable:ed,typed:typed,placed:true}};}})({},{},{})"#, Value::String(text.to_string()), Value::Array(files), at)
}

/// The page's copy or cut: its text to the clipboard.
pub fn copy(i: usize, cut: bool) {
    engine::eval(i, &copy_js(cut), Box::new(|r| {
        if let Ok(v) = r { if let Some(t) = v.get("text").and_then(|t| t.as_str()).filter(|t| !t.is_empty()) { put(Out::Text(t.to_string())); } }
    }));
}

/// The clipboard into the page: its text and its images (type, bytes).
pub fn paste(i: usize, text: Option<String>, images: Vec<(String, Vec<u8>)>) {
    let files = image_files(images);
    let text = text.unwrap_or_default();
    if text.is_empty() && files.is_empty() { return; }
    engine::eval(i, &paste_js(&text, &files, None), Box::new(|_| {}));
}

/// The middle button on Linux: the primary selection into the field under
/// it, at that point. `done(false)`: no field there (the click goes to the
/// page as a click).
pub fn paste_at(i: usize, x: f64, y: f64, text: String, done: Box<dyn FnOnce(bool)>) {
    engine::eval(i, &paste_js(&text, &[], Some((x, y))), Box::new(move |r| {
        done(r.ok().and_then(|v| v.get("placed").and_then(|p| p.as_bool())).unwrap_or(false))
    }));
}

/// Select all, undo, redo, delete: the frame's own command.
pub fn command(i: usize, op: &str) { engine::edit(i, op); }

/// Images as the files a paste event carries: a name, the type, base64.
fn image_files(images: Vec<(String, Vec<u8>)>) -> Vec<(String, String, String)> {
    use base64::Engine;
    images.into_iter().enumerate().map(|(n, (ty, bytes))| {
        let ext = ty.rsplit('/').next().unwrap_or("png").split('+').next().unwrap_or("png").replace("jpeg", "jpg");
        (if n == 0 { format!("image.{ext}") } else { format!("image-{}.{ext}", n + 1) }, ty, base64::engine::general_purpose::STANDARD.encode(bytes))
    }).collect()
}

/// An image's type from its first bytes.
pub fn sniff(b: &[u8]) -> Option<&'static str> {
    Some(match b {
        [0x89, b'P', b'N', b'G', ..] => "image/png",
        [0xFF, 0xD8, 0xFF, ..] => "image/jpeg",
        [b'G', b'I', b'F', b'8', ..] => "image/gif",
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => "image/webp",
        [b'B', b'M', ..] => "image/bmp",
        _ => return None,
    })
}

/// The picture under a right click (Copy image): its bytes from the page's
/// own resources (DevTools: as loaded, whatever its origin), else fetched
/// by the page; then on the clipboard.
pub fn copy_image(i: usize, src: String) {
    use base64::Engine;
    let decode = |s: &str| base64::engine::general_purpose::STANDARD.decode(s.trim()).ok();
    let s2 = src.clone();
    engine::cdp(i, "Page.getFrameTree", json!({}), Box::new(move |ok, v| {
        let frame = v.pointer("/frameTree/frame/id").and_then(|f| f.as_str()).filter(|_| ok).map(str::to_string);
        let fetch = move || {
            let js = format!(r#"fetch({}).then(function(r){{return r.blob();}}).then(function(b){{return new Promise(function(ok){{var f=new FileReader();f.onload=function(){{ok(String(f.result).split(',')[1]||'');}};f.readAsDataURL(b);}});}})"#, Value::String(s2));
            engine::eval(i, &js, Box::new(move |r| {
                if let Some(b) = r.ok().and_then(|v| v.as_str().and_then(decode)) { put_image(b); }
            }));
        };
        let Some(frame) = frame else { return fetch() };
        engine::cdp(i, "Page.getResourceContent", json!({ "frameId": frame, "url": src }), Box::new(move |ok, v| {
            let b = v.get("content").and_then(|c| c.as_str()).filter(|_| ok && v.get("base64Encoded").and_then(|b| b.as_bool()) == Some(true)).and_then(decode);
            match b { Some(b) if sniff(&b).is_some() => put_image(b), _ => fetch() }
        }));
    }));
}

fn put_image(b: Vec<u8>) { if let Some(ty) = sniff(&b) { put(Out::Image(ty.to_string(), b)); } }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn edit_keys() {
        let (c, m) = if cfg!(target_os = "macos") { (false, true) } else { (true, false) };
        assert_eq!(shortcut("c", c, false, false, m), Some(Op::Copy));
        assert_eq!(shortcut("x", c, false, false, m), Some(Op::Cut));
        assert_eq!(shortcut("v", c, false, false, m), Some(Op::Paste));
        assert_eq!(shortcut("V", c, true, false, m), Some(Op::PastePlain));
        assert_eq!(shortcut("a", c, false, false, m), None, "select all is the page's own key");
        assert_eq!(shortcut("c", false, false, false, false), None);
        assert_eq!(shortcut("c", c, false, true, m), None, "Alt+Ctrl+C is not a copy");
        if !cfg!(target_os = "macos") {
            assert_eq!(shortcut("insert", true, false, false, false), Some(Op::Copy));
            assert_eq!(shortcut("insert", false, true, false, false), Some(Op::Paste));
            assert_eq!(shortcut("delete", false, true, false, false), Some(Op::Cut));
            assert_eq!(shortcut("c", false, false, false, true), None, "Super+C on Linux and Windows is not a copy");
        }
    }

    #[test]
    fn menu_items_follow_the_page() {
        // A field with text selected, the clipboard full: all three.
        let f = Menu { edit: CAN_CUT | CAN_COPY | CAN_PASTE | CAN_SELECT_ALL, editable: true, selection: "ab".into(), ..Default::default() };
        let ids: Vec<_> = f.items(true).iter().map(|i| (i.id, i.on)).collect();
        assert_eq!(ids, vec![("cut", true), ("copy", true), ("paste", true), ("select-all", true)]);
        // An empty field, nothing on the clipboard: Cut and Copy and Paste off.
        let e = Menu { edit: CAN_PASTE | CAN_SELECT_ALL, editable: true, ..Default::default() };
        assert_eq!(e.items(false).iter().map(|i| (i.id, i.on)).collect::<Vec<_>>(), vec![("cut", false), ("copy", false), ("paste", false), ("select-all", true)]);
        // Page text selected: Copy; a link and a picture under it.
        let t = Menu { edit: CAN_COPY, selection: "hi".into(), link: "https://a/".into(), image: "https://a/i.png".into(), ..Default::default() };
        let it = t.items(true);
        assert_eq!(it.iter().map(|i| i.id).collect::<Vec<_>>(), vec!["copy", "select-all", "copy-link", "copy-image"]);
        assert!(it[2].sep && !it[3].sep);
        // Nothing at all under it: Select all alone.
        assert_eq!(Menu::default().items(true).iter().map(|i| i.id).collect::<Vec<_>>(), vec!["select-all"]);
    }

    #[test]
    fn scripts_carry_their_values() {
        let c = copy_js(true);
        assert!(c.contains("new ClipboardEvent(cut?'cut':'copy'") && c.ends_with("})(true)"), "{c}");
        let p = paste_js("a\"b\nc", &[("image.png".into(), "image/png".into(), "AAAA".into())], None);
        assert!(p.contains(r#"})("a\"b\nc",[{"name":"image.png","type":"image/png","b64":"AAAA"}],null)"#), "{p}");
        assert!(paste_js("x", &[], Some((3.0, 4.5))).ends_with(r#"})("x",[],[3.0,4.5])"#));
        // (No bare newline inside a string literal of the page's script.)
        for js in [c, p] { for line in js.lines() { assert_eq!(line.matches('\'').count() % 2, 0, "{line}"); } }
    }

    #[test]
    fn images_become_files() {
        let f = image_files(vec![("image/png".into(), vec![1, 2, 3]), ("image/jpeg".into(), vec![4])]);
        assert_eq!(f[0], ("image.png".into(), "image/png".into(), "AQID".into()));
        assert_eq!(f[1].0, "image-2.jpg");
        assert_eq!(sniff(&[0x89, b'P', b'N', b'G', 13, 10]), Some("image/png"));
        assert_eq!(sniff(b"GIF89a"), Some("image/gif"));
        assert_eq!(sniff(b"RIFF\0\0\0\0WEBPVP8 "), Some("image/webp"));
        assert_eq!(sniff(b"<svg"), None);
    }
}
