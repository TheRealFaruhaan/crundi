//! `camera`: a photo or a short clip (the web's `B.camera`; D13, 9.9). The
//! PC has no camera of its own to read: the host opens a page of its own in
//! the browser host (`Host::camera`) in the field's box, and only on a press.
//! The stage is 4:3, at most 480 wide, with the shutter over its foot;
//! Cancel, Retake and Use as the web's. The camera is on from the press to
//! the shutter and never else: Cancel, Use, the field hidden, its widget gone
//! or the person signed out let the page go, and with it the camera and its
//! light. A photo is shown from memory; a clip is played by the page, its
//! camera off. Use sends it up as any file. No camera, or one refused: the
//! web's words (`refusal`), the system's settings named and not a browser's.

use crate::host::{Cam, CameraAsk, Camera};
use crate::inputs::FieldM;
use crate::leaf::Leaf;
use crate::look;
use crate::sizes::{CAM_W, SHUTTER, SHUTTER_IN, SHUTTER_ON_R, SHUTTER_REC, SHUTTER_RING};
use crundi_core::nw_bind::Tone;
use crundi_theme::{Ico, T};
use crundi_widgets::{self as w, elapsed::now_ms, Ctl, Kind};
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

/// The longest a clip may be, in seconds, and what it is with none said.
const MOST: u32 = 60;

#[derive(Default)]
enum Now {
    #[default]
    Still,
    /// The page is open and asks for the camera.
    Opening,
    Live,
    /// Since when.
    Recording(i64),
    /// The photo, its bytes and its picture.
    Shot(Rc<Vec<u8>>, Arc<Image>),
    Clip { bytes: Rc<Vec<u8>>, mime: String, seconds: u64 },
}

/// What the field keeps beside its files.
#[derive(Default)]
pub struct CamState {
    now: Now,
    /// Which press this is: what an earlier page still says is let go.
    turn: u64,
    /// Why there is no photo: a refusal (a warning).
    why: Option<SharedString>,
    page: Option<Rc<dyn Camera>>,
    /// The clip's clock, a second at a time, while it records.
    tick: Option<Task<()>>,
}

impl CamState {
    /// The camera's page is open.
    pub fn open(&self) -> bool { self.page.is_some() }
    /// Let the page go: the camera is off.
    fn close(&mut self) { self.turn += 1; self.page = None; self.tick = None; self.now = Now::Still; }
}

/// Why the camera cannot be used, in the widget's words (the web's
/// `mediaRefusal`; on a PC it is the system that asks and not a browser).
pub fn refusal(name: &str, message: &str) -> SharedString {
    match name {
        "NotAllowedError" | "SecurityError" => "Camera access is blocked. Allow it in the system's settings, then try again.".into(),
        "NotFoundError" | "OverconstrainedError" | "NotReadableError" => "No camera was found.".into(),
        _ => format!("The camera could not start: {}", if message.is_empty() { "it gave no reason" } else { message }).into(),
    }
}

fn video(m: &FieldM) -> bool { crate::eval::s(&m.p, "mode") == Some("video") }
fn most(m: &FieldM) -> u32 { crate::eval::n(&m.p, "maxSeconds").filter(|s| *s != 0.).map_or(MOST, |s| s.clamp(1., MOST as f64) as u32) }

impl Leaf {
    fn cam(&mut self) -> Option<&mut CamState> { self.cap().map(|c| &mut c.cam) }

    /// "Take a photo" or the stage in its place; why it could not; the files.
    pub(super) fn draw_camera(&mut self, m: &Rc<FieldM>, wide: f32, _: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let Some(f) = self.field.as_ref() else { return div().into_any_element() };
        let focus = f.focus.clone();
        let vid = video(m);
        let Some(cam) = self.cam() else { return div().into_any_element() };
        let why = cam.why.clone();
        let open = !matches!(cam.now, Now::Still);
        let picture = match &cam.now {
            Now::Shot(_, i) => Some(img(ImageSource::Image(i.clone())).size_full().object_fit(ObjectFit::Cover).into_any_element()),
            _ => cam.page.as_ref().map(|p| p.view().into_any_element()),
        };
        let stage = open.then(|| {
            let w = px(wide.max(1.)).min(CAM_W);
            let foot = self.camera_foot(vid, cx);
            div().id("cam").relative().w(w).h(w * 0.75).flex_none().overflow_hidden().rounded(T::R_CTL).bg(T::bg0())
                .children(picture.map(|p| div().absolute().inset_0().size_full().child(p)))
                .child(foot)
        });
        let control = stage.is_none().then(|| {
            let off = m.off;
            let (label, ic) = if vid { ("Record a video", "film") } else { ("Take a photo", "image") };
            crate::button::face("camera", &label.into(), Ico::from_name(ic), Kind::Default, Ctl::Normal, false, off).track_focus(&focus).on_click(cx.listener(|me, _: &ClickEvent, _, cx| me.camera_open(cx)))
        });
        let files = self.files(m.off, cx);
        div().id("camera").w_full().flex().flex_col().items_start().gap(T::S_2)
            .children(control).children(stage)
            .children(why.map(|t| look::alert(Tone::Warn, t, None).w_full())).children(files)
            .into_any_element()
    }

    /// Over the stage's foot: Cancel, the shutter and a clip's time; then
    /// Retake and Use.
    fn camera_foot(&mut self, vid: bool, cx: &mut Context<Self>) -> Div {
        let Some(cam) = self.cam() else { return div() };
        let (live, rec, done) = (matches!(cam.now, Now::Live), matches!(cam.now, Now::Recording(_)), matches!(cam.now, Now::Shot(..) | Now::Clip { .. }));
        let since = match cam.now { Now::Recording(t) => Some(t), _ => None };
        let ghost = |id: &'static str, label: &'static str| crate::button::face(id, &label.into(), None, Kind::Ghost, Ctl::Normal, false, false);
        let shutter = (live || rec).then(|| {
            let (inner, r) = if vid { (SHUTTER_REC, if rec { SHUTTER_ON_R } else { SHUTTER_REC / 2. }) } else { (SHUTTER_IN, SHUTTER_IN / 2.) };
            let tip = if !vid { "Take the photo" } else if rec { "Stop" } else { "Record" };
            div().id("cam-shutter").flex().flex_none().items_center().justify_center().size(SHUTTER).rounded_full().border(SHUTTER_RING).border_color(T::t1()).cursor_pointer()
                .child(div().size(inner).rounded(r).bg(if vid { T::bad() } else { T::t1() }))
                .child(w::find::label_mark(tip))
                .tooltip(w::tooltip(tip))
                .on_click(cx.listener(|me, _: &ClickEvent, _, cx| me.camera_shutter(cx)))
        });
        let time = (vid && (live || rec)).then(|| look::mono(w::elapsed::clock(since.map_or(0, |t| now_ms() - t)), T::t1()));
        div().absolute().left_0().right_0().bottom_0().flex().items_center().justify_center().gap(T::S_3).p(T::S_3)
            .when(!rec && !done, |d| d.child(ghost("cam-cancel", "Cancel").on_click(cx.listener(|me, _: &ClickEvent, _, cx| me.camera_cancel(cx)))))
            .children(shutter).children(time)
            .when(done, |d| d.child(ghost("cam-retake", "Retake").on_click(cx.listener(|me, _: &ClickEvent, _, cx| me.camera_open(cx))))
                .child(crate::button::face("cam-use", &"Use".into(), None, Kind::Primary, Ctl::Normal, false, false).on_click(cx.listener(|me, _: &ClickEvent, _, cx| me.camera_use(cx)))))
    }

    // ─── The camera ───

    /// A press: the camera's page opens (again, for Retake).
    pub(crate) fn camera_open(&mut self, cx: &mut Context<Self>) {
        let Some(m) = self.meta().filter(|m| !m.off) else { return };
        if !self.seen { return; }
        let host = self.host();
        let Some(cam) = self.cam() else { return };
        cam.close();
        (cam.now, cam.why) = (Now::Opening, None);
        let turn = cam.turn;
        let me = cx.weak_entity();
        // What the page says may come while it is asked: heard once that is over.
        let told: Rc<dyn Fn(Cam, &mut App)> = Rc::new(move |c, cx| { let me = me.clone(); cx.defer(move |cx| { me.update(cx, |me, cx| me.camera_told(turn, c, cx)).ok(); }); });
        let ask = CameraAsk { video: video(&m), front: crate::eval::s(&m.p, "facing") == Some("front"), most: most(&m), told };
        self.changed(cx);
        let me = cx.weak_entity();
        cx.defer(move |cx| {
            let page = host.camera(ask, cx);
            me.update(cx, |me, cx| {
                let Some(cam) = me.cam().filter(|c| c.turn == turn) else { return };
                match page {
                    Some(p) => cam.page = Some(p),
                    None => (cam.now, cam.why) = (Now::Still, Some("The camera could not start: this PC has no browser to show it in".into())),
                }
                me.changed(cx);
            }).ok();
        });
    }

    /// The page's news.
    fn camera_told(&mut self, turn: u64, c: Cam, cx: &mut Context<Self>) {
        let Some(cam) = self.cam().filter(|cam| cam.turn == turn) else { return };
        match c {
            Cam::Live => cam.now = Now::Live,
            Cam::Recording => {
                cam.now = Now::Recording(now_ms());
                cam.tick = Some(cx.spawn(async move |me, cx| loop {
                    cx.background_executor().timer(Duration::from_millis(1000 - (now_ms() % 1000) as u64 + 10)).await;
                    if me.update(cx, |me, cx| me.camera_ticks(turn, cx)).ok() != Some(true) { return; }
                }));
            }
            Cam::Still(bytes) => {
                let pic = Arc::new(Image::from_bytes(ImageFormat::Jpeg, bytes.to_vec()));
                cam.now = Now::Shot(bytes, pic);
                // The photo is here: the page goes, and the camera with it.
                (cam.page, cam.tick) = (None, None);
            }
            Cam::Clip { bytes, mime, seconds } => { cam.now = Now::Clip { bytes, mime, seconds }; cam.tick = None; }
            Cam::Refused { name, message } => { cam.close(); cam.why = Some(refusal(&name, &message)); }
        }
        self.changed(cx);
    }

    /// A clip's second. Whether it goes on.
    fn camera_ticks(&mut self, turn: u64, cx: &mut Context<Self>) -> bool {
        let seen = self.seen;
        let Some(cam) = self.cam().filter(|c| c.turn == turn && matches!(c.now, Now::Recording(_))) else { return false };
        if !seen { cam.close(); self.changed(cx); return false; }
        cx.notify();
        true
    }

    fn camera_shutter(&mut self, cx: &mut Context<Self>) {
        let Some(p) = self.cam().filter(|c| matches!(c.now, Now::Live | Now::Recording(_))).and_then(|c| c.page.clone()) else { return };
        cx.defer(move |cx| p.shutter(cx));
    }

    /// Nothing is kept of it.
    fn camera_cancel(&mut self, cx: &mut Context<Self>) {
        let Some(cam) = self.cam() else { return };
        cam.close();
        self.changed(cx);
    }

    /// The photo or the clip goes up as a file; the camera is closed.
    fn camera_use(&mut self, cx: &mut Context<Self>) {
        let Some(cam) = self.cam() else { return };
        let now = std::mem::take(&mut cam.now);
        cam.close();
        if let Some(f) = self.field.as_mut() { f.error = None; }
        match now {
            Now::Shot(bytes, _) => self.give("photo.jpg".into(), "image/jpeg".into(), bytes.to_vec(), cx),
            Now::Clip { bytes, mime, seconds } => self.give_long(if mime.contains("mp4") { "video.mp4" } else { "video.webm" }.into(), mime, bytes.to_vec(), Some(seconds), cx),
            _ => self.changed(cx),
        }
    }

    /// Hidden (another tab, scrolled away, minimised): the camera goes off,
    /// and what it recorded with it.
    pub(crate) fn camera_hidden(&mut self, cx: &mut Context<Self>) {
        let Some(cam) = self.cam().filter(|c| c.open() || matches!(c.now, Now::Opening)) else { return };
        cam.close();
        self.changed(cx);
    }

    /// Shown as it looks with no camera (the gallery): none is asked.
    pub(crate) fn hold_camera(&mut self, cx: &mut Context<Self>) {
        let Some(cam) = self.cam() else { return };
        cam.why = Some(refusal("NotFoundError", ""));
        self.changed(cx);
    }
}

/// What a test sees of it: what it shows, why not, and whether its page is open.
#[cfg(test)]
impl Leaf {
    pub(crate) fn camera_says(&self) -> (&'static str, Option<String>, bool) {
        let cam = &self.field.as_ref().unwrap().cap.as_ref().unwrap().cam;
        let now = match cam.now { Now::Still => "still", Now::Opening => "opening", Now::Live => "live", Now::Recording(_) => "recording", Now::Shot(..) => "shot", Now::Clip { .. } => "clip" };
        (now, cam.why.as_ref().map(|w| w.to_string()), cam.page.is_some())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::runtime::Native;
    use crate::samples::Memory;
    use crate::tests::*;
    use core::prelude::v1::test;
    use serde_json::json;

    fn one(mode: &str) -> Rc<Memory> { widget(json!({ "type": "stack", "children": [{ "type": "camera", "id": "pic", "label": "Photo", "mode": mode, "maxSeconds": 90 }] }), json!({}), json!({})) }
    fn says(n: &Entity<Native>, cx: &mut VisualTestContext) -> (&'static str, Option<String>, bool) { n.update(cx, |n, cx| n.leaf("1").unwrap().read(cx).camera_says()) }
    fn leaf(n: &Entity<Native>, cx: &mut VisualTestContext, f: impl FnOnce(&mut Leaf, &mut Context<Leaf>)) { let l = n.update(cx, |n, _| n.leaf("1").unwrap().clone()); l.update(cx, |l, cx| f(l, cx)); cx.run_until_parked(); }
    fn tell(host: &Memory, c: Cam, cx: &mut VisualTestContext) { let t = host.cams.borrow().last().unwrap().told.clone(); cx.update(|_, cx| t(c, cx)); cx.run_until_parked(); }

    #[gpui::test]
    fn a_photo_is_taken_shown_and_used(cx: &mut TestAppContext) {
        let _g = alone();
        init(cx);
        let host = one("photo");
        let (n, cx) = mount(&host, 360., cx);
        assert_eq!(says(&n, cx), ("still", None, false));
        leaf(&n, cx, |l, cx| l.camera_open(cx));
        assert_eq!(says(&n, cx), ("opening", None, true));
        let cam = host.cams.borrow()[0].clone();
        assert!(!cam.video, "a photo asks for no sound");
        tell(&host, Cam::Live, cx);
        leaf(&n, cx, |l, cx| l.camera_shutter(cx));
        assert_eq!((says(&n, cx).0, cam.shutters.get()), ("live", 1));
        // The photo: shown from memory, and the page let go (the camera off).
        let mut jpeg = vec![];
        image::RgbImage::from_pixel(8, 6, image::Rgb([200, 120, 40])).write_to(&mut std::io::Cursor::new(&mut jpeg), image::ImageFormat::Jpeg).unwrap();
        let jpeg = Rc::new(jpeg);
        tell(&host, Cam::Still(jpeg.clone()), cx);
        assert_eq!(says(&n, cx), ("shot", None, false));
        assert!(cam.gone(1));
        // Retake opens it again; Use sends the photo up as a file.
        leaf(&n, cx, |l, cx| l.camera_open(cx));
        assert_eq!((says(&n, cx).0, host.cams.borrow().len()), ("opening", 2));
        tell(&host, Cam::Still(jpeg.clone()), cx);
        leaf(&n, cx, |l, cx| l.camera_use(cx));
        wait(400, cx);
        let pic = host.stored("pic").unwrap();
        assert_eq!((&pic["name"], &pic["mime"], pic["size"].as_u64()), (&json!("photo.jpg"), &json!("image/jpeg"), Some(jpeg.len() as u64)));
        assert_eq!(says(&n, cx), ("still", None, false));
    }

    #[gpui::test]
    fn hidden_refused_and_a_clip(cx: &mut TestAppContext) {
        let _g = alone();
        init(cx);
        let host = one("video");
        let (n, cx) = mount(&host, 360., cx);
        leaf(&n, cx, |l, cx| l.camera_open(cx));
        assert!(host.cams.borrow()[0].video);
        tell(&host, Cam::Live, cx);
        tell(&host, Cam::Recording, cx);
        assert_eq!(says(&n, cx).0, "recording");
        // Hidden: the camera goes off, and what it recorded with it.
        n.update(cx, |n, cx| n.set_seen(false, cx));
        cx.run_until_parked();
        assert_eq!(says(&n, cx), ("still", None, false));
        assert!(host.cams.borrow()[0].gone(0));
        // What the old page says now is let go.
        tell(&host, Cam::Live, cx);
        assert_eq!(says(&n, cx).0, "still");
        n.update(cx, |n, cx| n.set_seen(true, cx));
        // No camera: the web's words, and the button stays for another try.
        leaf(&n, cx, |l, cx| l.camera_open(cx));
        tell(&host, Cam::Refused { name: "NotFoundError".into(), message: "Requested device not found".into() }, cx);
        assert_eq!(says(&n, cx), ("still", Some("No camera was found.".into()), false));
        // A clip: its page plays it; Use sends it with its length.
        leaf(&n, cx, |l, cx| l.camera_open(cx));
        assert_eq!(says(&n, cx).1, None);
        tell(&host, Cam::Live, cx);
        tell(&host, Cam::Clip { bytes: Rc::new(b"webm".to_vec()), mime: "video/webm".into(), seconds: 4 }, cx);
        assert_eq!(says(&n, cx), ("clip", None, true));
        leaf(&n, cx, |l, cx| l.camera_use(cx));
        wait(400, cx);
        let clip = host.stored("pic").unwrap();
        assert_eq!((&clip["name"], &clip["mime"], &clip["seconds"]), (&json!("video.webm"), &json!("video/webm"), &json!(4)));
        assert!(host.cams.borrow().last().unwrap().gone(0));
    }

    #[test]
    fn the_webs_words() {
        assert_eq!(refusal("NotAllowedError", "Permission denied"), "Camera access is blocked. Allow it in the system's settings, then try again.");
        assert_eq!(refusal("NotFoundError", "Requested device not found"), "No camera was found.");
        assert_eq!(refusal("NotReadableError", ""), "No camera was found.");
        assert_eq!(refusal("AbortError", "Timeout starting video source"), "The camera could not start: Timeout starting video source");
        assert_eq!(refusal("", ""), "The camera could not start: it gave no reason");
    }
}
