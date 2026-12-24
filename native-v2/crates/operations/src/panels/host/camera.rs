//! A `camera` field's page (docs/build/redesign-8-3.md D13, 9.9): a small
//! page of ours in the browser host, made when the person presses for the
//! camera and let go when the photo is taken, the clip used, Cancel, the
//! field hidden, the widget gone or the person signed out. The host lets
//! that page alone have the camera and the microphone, for its life
//! (`frames::allow_camera`, the browser host's ViewPermissions); every other
//! page is answered as before.
//!
//! The page asks for the camera at once and tells how it goes as console
//! lines (frames' bridge, `MSG_PREFIX`): live, recording, refused; a photo or
//! a clip comes in parts of base64 and then its end. A photo closes the
//! camera there (the field shows it from memory); a clip's camera is closed
//! and the page plays the clip. The page is drawn as the chat's frames are,
//! its picture the page's texture; a press on it goes to it (the clip's
//! controls).

use super::widget::Live;
use base64::Engine as _;
use crundi_native_widgets::{Cam, CameraAsk, Camera};
use crundi_webview::frames;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{cell::{Cell, RefCell}, rc::{Rc, Weak}, time::Duration};

/// How often the page's news is read, only while it is open.
const LOOK: Duration = Duration::from_millis(100);
/// A part of a photo or a clip, in base64 characters.
const PART: usize = 256 * 1024;

thread_local! { static N: Cell<u64> = const { Cell::new(0) }; }

/// The camera's page while it is open. Let go, it goes, and the camera with it.
pub struct Page { key: String, view: Entity<CamView>, _look: Task<()> }

impl Camera for Page {
    fn view(&self) -> AnyView { self.view.clone().into() }
    fn shutter(&self, _: &mut App) { frames::run_js(&self.key, "window.camShutter && window.camShutter()"); }
}
impl Drop for Page { fn drop(&mut self) { frames::close(&self.key); } }

/// Open the page for `live`'s field. None: no browser this run.
pub fn open(live: &Live, ask: CameraAsk, cx: &mut App) -> Option<Rc<Page>> {
    if !crundi_webview::started() { return None; }
    let n = N.with(|c| { c.set(c.get() + 1); c.get() });
    let key = format!("cam:{n}");
    let url = page_url(ask.video, ask.front, ask.most);
    let view = cx.new(|cx| CamView { key: key.clone(), url, focus: cx.focus_handle(), origin: Point::default(), size: (0., 0.), drawn_at: 0 });
    let told = ask.told.clone();
    let (k, v) = (key.clone(), view.downgrade());
    let look = cx.spawn(async move |cx: &mut AsyncApp| {
        let mut parts: Vec<String> = vec![];
        loop {
            cx.background_executor().timer(LOOK).await;
            let go = cx.update(|cx| {
                let Some(v) = v.upgrade() else { return false };
                // A frame of it came, or it loaded or crashed: drawn again.
                let g = frames::generation();
                v.update(cx, |v, cx| if v.drawn_at != g { v.drawn_at = g; cx.notify(); });
                for m in frames::take_messages(&k) {
                    if m["cru"] != "cam" { continue; }
                    if let Some(c) = news(&m, &mut parts) { told(c, cx); }
                }
                true
            });
            if !go { return; }
        }
    });
    let page = Rc::new(Page { key, view, _look: look });
    live.camera_opened(&page);
    Some(page)
}

/// What one line of the page says (a part is kept until its end comes).
fn news(m: &Value, parts: &mut Vec<String>) -> Option<Cam> {
    let s = |k: &str| m[k].as_str().unwrap_or_default().to_string();
    let whole = |parts: &mut Vec<String>| -> Option<Rc<Vec<u8>>> {
        let all: String = parts.drain(..).collect();
        // The base64 alone, also from a page that sent its data URL's head
        // (a clip's type has a comma: "video/webm;codecs=vp8,opus;base64,…").
        let b64 = all.split_once(";base64,").map_or(all.as_str(), |(_, b)| b);
        base64::engine::general_purpose::STANDARD.decode(b64).ok().filter(|b| !b.is_empty()).map(Rc::new)
    };
    match m["k"].as_str()? {
        "live" => Some(Cam::Live),
        "rec" => Some(Cam::Recording),
        "part" => { if m["i"] == 0 { parts.clear(); } parts.push(s("d")); None }
        "shot" => Some(match whole(parts) { Some(b) => Cam::Still(b), None => Cam::Refused { name: String::new(), message: "the photo could not be made".into() } }),
        "clip" => Some(match whole(parts) {
            Some(bytes) => Cam::Clip { bytes, mime: s("mime").split(';').next().unwrap_or("video/webm").trim().to_string(), seconds: m["seconds"].as_u64().unwrap_or(0) },
            None => Cam::Refused { name: String::new(), message: "the clip could not be made".into() },
        }),
        "refused" => Some(Cam::Refused { name: s("name"), message: s("message") }),
        _ => None,
    }
}

/// The page: what the camera sees over the whole box; then the clip, with its
/// controls. It asks for the camera as it loads.
pub fn page_url(video: bool, front: bool, most: u32) -> String {
    let ask = json!({ "video": video, "front": front, "most": most.clamp(1, 60), "part": PART });
    let html = format!(r#"<!doctype html><html><head><meta charset="utf-8"><style>
html,body{{margin:0;height:100%;background:#0e0f11;overflow:hidden}}
video{{display:block;width:100%;height:100%;object-fit:cover;background:#0e0f11}}
#clip{{display:none;object-fit:contain}}
</style></head><body><video id="v" autoplay muted playsinline></video><video id="clip" controls playsinline></video>
<script>(function(){{
var P={prefix},A={ask};
function say(m){{m.cru='cam';try{{console.debug(P+JSON.stringify(m));}}catch(e){{}}}}
var v=document.getElementById('v'),clip=document.getElementById('clip'),stream=null,rec=null,chunks=[],t0=0,timer=0;
function stop(){{if(stream)stream.getTracks().forEach(function(t){{try{{t.stop();}}catch(e){{}}}});stream=null;v.srcObject=null;}}
function send(kind,b,more){{var r=new FileReader();r.onload=function(){{var s=String(r.result);s=s.slice(s.indexOf(';base64,')+8);var n=Math.max(1,Math.ceil(s.length/A.part));for(var i=0;i<n;i++)say({{k:'part',i:i,d:s.slice(i*A.part,(i+1)*A.part)}});var m={{k:kind,parts:n,mime:b.type}};for(var x in more)m[x]=more[x];say(m);}};r.readAsDataURL(b);}}
if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){{say({{k:'refused',name:'secure',message:''}});return;}}
navigator.mediaDevices.getUserMedia({{video:{{facingMode:A.front?'user':'environment'}},audio:!!A.video}}).then(function(s){{stream=s;v.srcObject=s;v.play().catch(function(){{}});say({{k:'live'}});}},function(e){{say({{k:'refused',name:(e&&e.name)||'',message:(e&&e.message)||''}});}});
window.camShutter=function(){{
if(!stream)return;
if(!A.video){{var vw=v.videoWidth||1280,vh=v.videoHeight||960,k=Math.min(1,2048/Math.max(vw,vh)),c=document.createElement('canvas');c.width=Math.round(vw*k);c.height=Math.round(vh*k);c.getContext('2d').drawImage(v,0,0,c.width,c.height);c.toBlob(function(b){{stop();if(b)send('shot',b,{{}});else say({{k:'refused',name:'',message:'the photo could not be made'}});}},'image/jpeg',0.85);return;}}
if(rec&&rec.state==='recording'){{rec.stop();return;}}
try{{rec=new MediaRecorder(stream);}}catch(e){{say({{k:'refused',name:(e&&e.name)||'',message:(e&&e.message)||''}});return;}}
chunks=[];rec.ondataavailable=function(ev){{if(ev.data&&ev.data.size)chunks.push(ev.data);}};
rec.onstop=function(){{clearTimeout(timer);var b=new Blob(chunks,{{type:rec.mimeType||'video/webm'}}),secs=Math.max(1,Math.round((Date.now()-t0)/1000));stop();v.style.display='none';clip.src=URL.createObjectURL(b);clip.style.display='block';send('clip',b,{{seconds:secs}});}};
rec.start();t0=Date.now();say({{k:'rec'}});timer=setTimeout(function(){{if(rec&&rec.state==='recording')rec.stop();}},A.most*1000);
}};
addEventListener('pagehide',stop);
}})();</script></body></html>"#, prefix = serde_json::to_string(frames::MSG_PREFIX).unwrap_or_default(), ask = ask);
    format!("data:text/html;base64,{}", base64::engine::general_purpose::STANDARD.encode(html))
}

/// The page in its box: made at the box's size as it is laid out, its newest
/// picture, the pointer passed to it.
pub struct CamView { key: String, url: String, focus: FocusHandle, origin: Point<Pixels>, size: (f32, f32), drawn_at: u64 }

impl CamView {
    fn at(&self, p: Point<Pixels>) -> (f32, f32) { let q = p - self.origin; (f32::from(q.x), f32::from(q.y)) }
}

impl Render for CamView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("nw:camera-page");
        let picture = frames::texture(&self.key, window);
        let me = cx.entity();
        let (url, over) = (self.url.clone(), frames::overlay(&self.key));
        div().id(SharedString::from(self.key.clone())).relative().size_full().overflow_hidden().track_focus(&self.focus)
            .when_some(picture, |d, t| d.child(gpui::page_picture(Some(t)).absolute().inset_0().size_full()))
            .child(canvas(move |b, window, cx| {
                let scale = window.scale_factor();
                let (w, h) = (f32::from(b.size.width), f32::from(b.size.height));
                me.update(cx, |this, _| {
                    this.origin = b.origin;
                    if w < 1. || h < 1. { return; }
                    if !frames::exists(&this.key) || (this.size.0 - w).abs() > 0.5 || (this.size.1 - h).abs() > 0.5 {
                        let first = !frames::exists(&this.key);
                        this.size = (w, h);
                        frames::open(&this.key, &url, w, h, scale);
                        if first { frames::allow_camera(&this.key); }
                        crundi_webview::wake();
                    }
                });
            }, |_, _, _, _| {}).absolute().top_0().left_0().size_full())
            .children(over)
            .on_mouse_down(MouseButton::Left, cx.listener(|this, e: &MouseDownEvent, window, cx| { window.focus(&this.focus, cx); let (x, y) = this.at(e.position); frames::pointer(&this.key, 1, x, y, e.button, e.click_count); cx.stop_propagation(); }))
            .on_mouse_up(MouseButton::Left, cx.listener(|this, e: &MouseUpEvent, _, _| { let (x, y) = this.at(e.position); frames::pointer(&this.key, 2, x, y, e.button, e.click_count); }))
            .on_mouse_move(cx.listener(|this, e: &MouseMoveEvent, _, _| { let (x, y) = this.at(e.position); frames::pointer(&this.key, 0, x, y, e.pressed_button.unwrap_or(MouseButton::Left), 1); }))
    }
}

/// The pages a widget has open, for its end (`Live::end`).
#[derive(Default)]
pub struct Open(RefCell<Vec<Weak<Page>>>);
impl Open {
    pub fn add(&self, p: &Rc<Page>) { let mut all = self.0.borrow_mut(); all.retain(|p| p.strong_count() > 0); all.push(Rc::downgrade(p)); }
    /// The widget ended, or the person signed out: every camera goes off now,
    /// whoever still holds its page.
    pub fn close_all(&self) { for p in self.0.borrow_mut().drain(..) { if let Some(p) = p.upgrade() { frames::close(&p.key); } } }
    pub fn count(&self) -> usize { self.0.borrow().iter().filter(|p| p.upgrade().is_some_and(|p| frames::exists(&p.key))).count() }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn what_the_page_says() {
        let mut parts = vec![];
        assert_eq!(news(&json!({ "cru": "cam", "k": "live" }), &mut parts), Some(Cam::Live));
        let b64 = base64::engine::general_purpose::STANDARD.encode(b"\xff\xd8 a photo");
        let (a, b) = b64.split_at(5);
        assert_eq!(news(&json!({ "k": "part", "i": 0, "d": a }), &mut parts), None);
        assert_eq!(news(&json!({ "k": "part", "i": 1, "d": b }), &mut parts), None);
        assert_eq!(news(&json!({ "k": "shot", "parts": 2, "mime": "image/jpeg" }), &mut parts), Some(Cam::Still(Rc::new(b"\xff\xd8 a photo".to_vec()))));
        assert!(parts.is_empty());
        news(&json!({ "k": "part", "i": 0, "d": base64::engine::general_purpose::STANDARD.encode(b"webm") }), &mut parts);
        assert_eq!(news(&json!({ "k": "clip", "mime": "video/webm;codecs=vp8,opus", "seconds": 3 }), &mut parts), Some(Cam::Clip { bytes: Rc::new(b"webm".to_vec()), mime: "video/webm".into(), seconds: 3 }));
        // What the page sent in round 10 (its cut at the first comma, inside the codecs): still the clip.
        news(&json!({ "k": "part", "i": 0, "d": format!("opus;base64,{}", base64::engine::general_purpose::STANDARD.encode(b"webm")) }), &mut parts);
        assert_eq!(news(&json!({ "k": "clip", "mime": "video/webm;codecs=vp8,opus", "seconds": 2 }), &mut parts), Some(Cam::Clip { bytes: Rc::new(b"webm".to_vec()), mime: "video/webm".into(), seconds: 2 }));
        assert_eq!(news(&json!({ "k": "refused", "name": "NotFoundError", "message": "Requested device not found" }), &mut parts), Some(Cam::Refused { name: "NotFoundError".into(), message: "Requested device not found".into() }));
        assert_eq!(news(&json!({ "k": "shot" }), &mut parts), Some(Cam::Refused { name: String::new(), message: "the photo could not be made".into() }));
    }

    #[test]
    fn the_page_asks_for_what_the_field_says() {
        let page = |v, f, m| String::from_utf8(base64::engine::general_purpose::STANDARD.decode(page_url(v, f, m).trim_start_matches("data:text/html;base64,")).unwrap()).unwrap();
        let p = page(true, true, 90);
        assert!(p.contains(r#""most":60"#) && p.contains(r#""video":true"#) && p.contains(r#""front":true"#));
        assert!(page(false, false, 0).contains(r#""most":1"#));
        assert!(p.contains("getUserMedia") && p.contains("camShutter"));
        // The data URL is cut after ";base64,", never at its first comma (a clip's codecs have one).
        assert!(p.contains("indexOf(';base64,')+8") && !p.contains("indexOf(',')+1"));
    }
}
