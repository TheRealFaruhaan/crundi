//! The fields that give a file (docs/design-system.md, "Native widgets:
//! captures"; docs/build/redesign-8-3.md 9.9; the web's `captureCtl`):
//! `file` (`file.rs`), `draw` (`draw.rs`) and `mic` (`mic.rs`). A file is checked, handed to the host (`Host::upload`)
//! and shown while it goes: its bar, then its row, or why it failed with
//! Retry, which sends the same bytes. What the store keeps is `{ ref, name,
//! size, mime, at }`, a recording's `seconds` too. `camera` (`camera.rs`) takes a photo or a clip
//! through the host's page in the browser host.

mod camera;
mod draw;
mod file;
mod mic;

use crate::host::{Done, Host, Upload, UploadId};
use crate::inputs::{list_of, FieldM, How, What};
use crate::leaf::Leaf;
use crate::look::{self, body, icon, mono};
use crate::sizes::{BAR_H, ROW_PAD, THUMB};
use crundi_core::nw_bind::{self, Part, Tone};
use crundi_core::upload_error;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets::{self as w, Ctl, Kind};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::cell::Cell;
use std::rc::Rc;

pub use draw::Pad;

/// A file on its way, or that did not get there.
struct Going { n: u64, name: SharedString, mime: SharedString, bytes: Rc<Vec<u8>>, seconds: Option<u64>, part: f32, failed: Option<SharedString>, id: Rc<Cell<Option<UploadId>>> }

/// What a field that takes files keeps beside its value.
#[derive(Default)]
pub struct Cap {
    going: Vec<Going>,
    count: u64,
    /// The files refused at the last choice, each with its reason.
    refused: Vec<SharedString>,
    /// Who waits for what is on its way: a form, a press. Told whether all
    /// of it got there.
    waits: Vec<Box<dyn FnOnce(bool, &mut App)>>,
    /// What `draw` draws on.
    pub pad: Option<Pad>,
    /// What `mic` records with.
    mic: mic::Mic,
    /// What `camera` shows.
    cam: camera::CamState,
}

impl Cap {
    fn moves(&self) -> bool { self.going.iter().any(|g| g.failed.is_none()) || self.pad.as_ref().is_some_and(Pad::moves) || self.mic.moves() || self.cam.open() }
    /// A drawing on its way is not taken away by what its key holds meanwhile.
    pub fn stays(&self) -> bool { self.pad.is_some() && self.moves() }
}

/// The files a field's value names, in order.
fn kept_of(v: &Value) -> Vec<Value> { list_of(v).into_iter().filter(|f| !ref_of(f).is_empty()).collect() }
fn ref_of(f: &Value) -> &str { f.get("ref").and_then(Value::as_str).unwrap_or_default() }

/// What the store keeps of an answer of the host, or why it keeps nothing.
fn kept(out: Result<Value, String>, name: &str, mime: &str, size: usize) -> Result<Value, String> {
    let v = out?;
    let f = v.get("file").filter(|f| f.is_object()).unwrap_or(&v);
    if v.get("ok") == Some(&Value::Bool(false)) || ref_of(f).is_empty() {
        return Err(v.get("error").and_then(Value::as_str).filter(|e| !e.is_empty()).unwrap_or("the server did not keep it").into());
    }
    let or = |k: &str, d: Value| f.get(k).filter(|x| !x.is_null()).cloned().unwrap_or(d);
    Ok(json!({ "ref": ref_of(f), "name": or("name", name.into()), "size": or("size", size.into()), "mime": or("mime", mime.into()), "at": or("at", crate::runtime::now_ms().into()) }))
}

/// A field that is gone by the time its file is kept: its key takes the file
/// from the host itself. Only a key of the store has a place outside the copy.
fn keep_late(host: &Rc<dyn Host>, path: &str, many: bool, file: Value, cx: &mut App) {
    let parts = nw_bind::parse_path(path).unwrap_or_default();
    let (Some(Part::Key(root)), Some(Part::Key(top))) = (parts.first(), parts.get(1)) else { return };
    if root != "store" { return; }
    let now = host.data("store").and_then(|s| s.get(top).cloned()).or_else(|| host.doc().store_defaults.get(top).cloned());
    let put = if many {
        let mut l = parts[2..].iter().try_fold(now.clone().unwrap_or_default(), |v, p| match p { Part::Key(k) => v.get(k).cloned(), Part::Index(i) => v.get(*i as usize).cloned() }).map(|v| kept_of(&v)).unwrap_or_default();
        l.push(file);
        Value::Array(l)
    } else { file };
    let key = top.clone();
    host.store_set(top, crate::actions::set_in(now.as_ref(), &parts[2..], put), Box::new(move |out, _| if let Err(e) = out { log::warn!("{key} not saved: {e}") }), cx);
}

impl Leaf {
    fn cap(&mut self) -> Option<&mut Cap> { self.field.as_mut()?.cap.as_deref_mut() }

    /// Hand these bytes to the host, `name` made a safe one before. A field
    /// of one file goes by the last one given.
    fn give(&mut self, name: String, mime: String, bytes: Vec<u8>, cx: &mut Context<Self>) { self.give_long(name, mime, bytes, None, cx) }
    /// One that lasts so many seconds.
    fn give_long(&mut self, name: String, mime: String, bytes: Vec<u8>, seconds: Option<u64>, cx: &mut Context<Self>) {
        let Some(m) = self.meta() else { return };
        if !m.many() { self.stop_all(cx); }
        let Some(c) = self.cap() else { return };
        c.count += 1;
        let n = c.count;
        c.going.push(Going { n, name: name.into(), mime: mime.into(), bytes: Rc::new(bytes), seconds, part: 0., failed: None, id: Rc::default() });
        self.send(n, cx);
    }

    /// Send one: the first time, or again.
    fn send(&mut self, n: u64, cx: &mut Context<Self>) {
        let (Some(m), form) = (self.meta(), self.env.form.is_some()) else { return };
        let host = self.host();
        let me = cx.weak_entity();
        let Some(g) = self.cap().and_then(|c| c.going.iter_mut().find(|g| g.n == n)) else { return };
        (g.part, g.failed) = (0., None);
        // Each time has its own answer: one from before is not this one's.
        g.id = Rc::default();
        let (name, mime, bytes, id, seconds) = (g.name.clone(), g.mime.clone(), g.bytes.clone(), g.id.clone(), g.seconds);
        cx.defer(move |cx| {
            let there = move |id: &Rc<Cell<Option<UploadId>>>, me: &mut Leaf| me.cap().is_some_and(|c| c.going.iter().any(|g| g.n == n && Rc::ptr_eq(&g.id, id)));
            // Taken away before it began.
            if !me.update(cx, |me, _| there(&id, me)).unwrap_or(false) { return; }
            let (m1, i1) = (me.clone(), id.clone());
            let progress = Box::new(move |part: f32, cx: &mut App| {
                let (me, id) = (m1.clone(), i1.clone());
                cx.defer(move |cx| { me.update(cx, |me, cx| if there(&id, me) { me.went(n, part, cx) }).ok(); });
            });
            let (m2, i2, late, size) = (me.clone(), id.clone(), host.clone(), bytes.len());
            let (nm, mm) = (name.clone(), mime.clone());
            let done: Done = Box::new(move |out, cx| cx.defer(move |cx| {
                let mut out = kept(out, &nm, &mm, size);
                if let (Ok(f), Some(s)) = (&mut out, seconds) { f["seconds"] = s.into(); }
                let got = out.clone();
                if m2.update(cx, |me, cx| if there(&i2, me) { me.arrived(n, got, cx) }).is_ok() { return; }
                match (out, &m.path) {
                    (Ok(f), Some(p)) if !form => keep_late(&late, p, m.many(), f, cx),
                    (Err(e), _) => log::warn!("{nm} not kept: {e}"),
                    _ => {}
                }
            }));
            let is = host.upload(Upload { name: name.to_string(), mime: mime.to_string(), bytes, progress, done }, cx);
            id.set(Some(is));
        });
        self.changed(cx);
    }

    /// So much of it went: drawn when the bar is a pixel longer.
    fn went(&mut self, n: u64, part: f32, cx: &mut Context<Self>) {
        let room = self.room();
        let Some(g) = self.cap().and_then(|c| c.going.iter_mut().find(|g| g.n == n)) else { return };
        let part = part.clamp(0., 1.);
        let px = |p: f32| (p * room).round();
        let new = px(part) != px(g.part);
        g.part = part;
        if new { cx.notify(); }
    }

    fn arrived(&mut self, n: u64, out: Result<Value, String>, cx: &mut Context<Self>) {
        let (Some(m), Some(f)) = (self.meta(), self.field.as_mut()) else { return };
        let now = f.value.clone();
        let Some(c) = f.cap.as_mut() else { return };
        match out {
            Err(e) => if let Some(g) = c.going.iter_mut().find(|g| g.n == n) { g.failed = Some(upload_error::line(&g.name, &Value::from(e)).into()); }
            Ok(file) => {
                c.going.retain(|g| g.n != n);
                self.pad_kept(&file);
                let v = if m.many() { let mut l = kept_of(&now); l.push(file); Value::Array(l) } else { file };
                self.changes(v, How::Now, cx);
            }
        }
        self.changed(cx);
        self.all_there(cx);
    }

    /// Take one away that is on its way, or failed.
    fn stop(&mut self, n: u64, cx: &mut Context<Self>) {
        let host = self.host();
        let Some(c) = self.cap() else { return };
        for g in c.going.extract_if(.., |g| g.n == n) { halt(&host, &g, cx); }
        self.changed(cx);
        self.all_there(cx);
    }
    /// All of them.
    fn stop_all(&mut self, cx: &mut Context<Self>) {
        let host = self.host();
        let Some(c) = self.cap() else { return };
        for g in c.going.drain(..) { halt(&host, &g, cx); }
    }

    /// Nothing is on its way any more: who waited is told.
    fn all_there(&mut self, cx: &mut Context<Self>) {
        let Some(c) = self.cap().filter(|c| !c.moves()) else { return };
        let ok = c.going.is_empty();
        self.tell(ok, cx);
    }
    fn tell(&mut self, ok: bool, cx: &mut Context<Self>) {
        // Its key may have had another drawing meanwhile. A form's field waits for its form.
        let form = self.env.form.is_some();
        let Some(c) = self.cap() else { return };
        let pad = c.pad.is_some() && !form;
        for w in std::mem::take(&mut c.waits) { cx.defer(move |cx| w(ok, cx)); }
        if pad { self.catch_key(cx); }
    }
    /// Whether a file of it is still on its way.
    pub(crate) fn on_its_way(&self) -> bool { self.field.as_ref().and_then(|f| f.cap.as_ref()).is_some_and(|c| c.moves()) }
    /// Told once nothing is.
    pub(crate) fn when_there(&mut self, told: Box<dyn FnOnce(bool, &mut App)>, cx: &mut Context<Self>) {
        if let Some(c) = self.cap() { c.waits.push(told); }
        self.keep_drawing(cx);
        self.all_there(cx);
    }

    /// A form was sent, or its field emptied: nothing of before is left in it.
    pub(crate) fn empty_cap(&mut self, cx: &mut Context<Self>) {
        self.stop_all(cx);
        if let Some(c) = self.cap() { c.refused.clear(); }
        self.pad_empty(cx);
        self.all_there(cx);
    }

    /// Its row, or the whole copy, is gone: what has no key to go to stops.
    pub(crate) fn drop_cap(&mut self, cx: &mut App) {
        let form = self.env.form.is_some();
        let keeps = self.meta().and_then(|m| m.path.clone()).filter(|p| !form && p.starts_with("store."));
        let host = self.host();
        if let Some(p) = keeps { return self.pad_gone(&p, cx); }
        if let Some(c) = self.cap() { for g in c.going.drain(..) { halt(&host, &g, cx); } }
    }

    // ─── How it is drawn ───

    /// The files there are, then those on their way.
    fn files(&self, off: bool, cx: &mut Context<Self>) -> Option<Div> {
        let f = self.field.as_ref()?;
        let c = f.cap.as_ref()?;
        let host = self.host();
        let mic = self.meta().is_some_and(|m| m.what == What::Mic);
        let all = kept_of(&f.value);
        if all.is_empty() && c.going.is_empty() { return None; }
        let rows: Vec<AnyElement> = all.iter().enumerate().map(|(i, k)| {
            let word = |x: &str| k.get(x).and_then(Value::as_str).unwrap_or_default().to_string();
            let (name, mime) = (Some(word("name")).filter(|n| !n.is_empty()).unwrap_or("file".into()), word("mime"));
            let pic = if mime.starts_with("image/") { host.file(ref_of(k)).image } else { None };
            let of = k.clone();
            let rm = remove(("rm", i), &name, off, cx.listener(move |me, _: &ClickEvent, _, cx| me.take_out(&of, cx)));
            let long = k.get("seconds").and_then(Value::as_f64).filter(|_| mic);
            let lead = mic.then(|| self.clip_button(i, k, cx));
            let r = row(&name, &mime, mic::length(long, k.get("size").and_then(Value::as_f64)), pic, lead, rm);
            match self.clip_line(i, k, cx) { None => r, Some(why) => div().w_full().flex().flex_col().child(r).child(why) }.into_any_element()
        }).collect();
        let going = c.going.iter().map(|g| {
            let n = g.n;
            let rm = remove(("stop", n as usize), &g.name, off, cx.listener(move |me, _: &ClickEvent, _, cx| me.stop(n, cx)));
            let r = row(&g.name, &g.mime, mic::length(g.seconds.map(|s| s as f64), Some(g.bytes.len() as f64)), None, None, rm);
            let col = div().w_full().flex().flex_col();
            match &g.failed {
                None => col.child(r.min_h(px(0.)).pb(px(0.))).child(div().mt(T::S_1).mb(ROW_PAD).w_full().h(BAR_H).rounded(BAR_H / 2.).bg(T::bg3()).overflow_hidden().child(div().h_full().w(relative(g.part)).rounded(BAR_H / 2.).bg(T::t2()))),
                Some(why) => {
                    let again = crate::button::face(("retry", n as usize), &"Retry".into(), Ico::from_name("refresh"), Kind::Default, Ctl::Small, false, false).on_click(cx.listener(move |me, _: &ClickEvent, _, cx| me.send(n, cx)));
                    col.child(r.min_h(px(0.)).pb(px(0.))).child(look::alert(Tone::Bad, why.clone(), Some(again.into_any_element())).w_full().mt(T::S_2).mb(ROW_PAD))
                }
            }
        });
        Some(div().w_full().flex().flex_col().children(rows).children(going.map(|r| r.into_any_element()).collect::<Vec<_>>()))
    }

    fn take_out(&mut self, file: &Value, cx: &mut Context<Self>) {
        let (Some(m), Some(f)) = (self.meta(), self.field.as_ref()) else { return };
        let mut l = kept_of(&f.value);
        if let Some(i) = l.iter().position(|x| x == file) { l.remove(i); }
        self.changes(if m.many() { Value::Array(l) } else { l.into_iter().next().unwrap_or_default() }, How::Now, cx);
    }

    /// The lines of what was refused.
    pub(crate) fn refused(&self) -> Vec<SharedString> { self.field.as_ref().and_then(|f| f.cap.as_ref()).map(|c| c.refused.clone()).unwrap_or_default() }

    /// The control of a field that takes files.
    pub(crate) fn capture(&mut self, m: &Rc<FieldM>, wide: f32, bad: bool, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        match m.what { What::Draw => self.draw_pad(m, wide, bad, window, cx), What::Mic => self.draw_mic(m, window, cx), What::Camera => self.draw_camera(m, wide, window, cx), _ => self.draw_file(m, window, cx) }
    }
}

/// It is not wanted any more. Asked for just now, it has its number by then.
fn halt(host: &Rc<dyn Host>, g: &Going, cx: &mut App) {
    if g.failed.is_some() { return; }
    let (host, id) = (host.clone(), g.id.clone());
    cx.defer(move |cx| if let Some(id) = id.get() { host.stop_upload(id, cx) });
}

fn remove(id: impl Into<ElementId>, name: &str, off: bool, go: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> gpui_component::button::Button {
    let b = w::row_icon_button(id, IconName::X, format!("Remove {name}")).p_0();
    if off { w::disabled(b, true) } else { b.on_click(go) }
}

/// A file's row: its picture or its kind (or `lead` in its place), its name,
/// its size.
fn row(name: &str, mime: &str, size: Option<String>, pic: Option<ImageSource>, lead: Option<AnyElement>, rm: gpui_component::button::Button) -> Div {
    let kind = match mime.split('/').next() { Some("image") => "image", Some("audio") => "music", Some("video") => "film", _ => "file" };
    div().w_full().min_h(T::H_CTL).py(ROW_PAD).flex().items_center().gap(T::S_2)
        .child(match (lead, pic) {
            (Some(l), _) => l,
            (_, Some(p)) => div().flex_none().size(THUMB).rounded(T::R_ITEM).overflow_hidden().bg(T::bg3()).child(img(small(p)).size_full().rounded(T::R_ITEM).object_fit(ObjectFit::Cover)).into_any_element(),
            _ => icon(kind, T::IC_ROW, T::t3()),
        })
        .child(body(name.to_string(), T::t1()).flex_1().min_w_0().truncate())
        .when_some(size, |d, s| d.child(mono(s, T::t3()).flex_none()))
        .child(rm)
}

/// "2.2 KB".
fn bytes(n: f64) -> String { crundi_core::nw_format::format(&crate::inputs::figure(n), "bytes", 0, &crate::eval::Zone::utc()) }

/// A picture as its row shows it: made small first, since GPUI takes one point
/// in many of a large one, which breaks the lines of a drawing into dots.
fn small(from: ImageSource) -> ImageSource {
    ImageSource::Custom(std::sync::Arc::new(move |window, cx| {
        let whole = match &from {
            ImageSource::Render(i) => i.clone(),
            ImageSource::Resource(r) => match window.use_asset::<ImgResourceLoader>(r, cx)? { Ok(i) => i, no => return Some(no) },
            ImageSource::Custom(f) => match f(window, cx)? { Ok(i) => i, no => return Some(no) },
            ImageSource::Image(i) => i.clone().use_render_image(window, cx)?,
        };
        let side = (f32::from(THUMB) * window.scale_factor()).ceil() as u32;
        let size = whole.size(0);
        // One that moves stays as it is.
        if whole.frame_count() > 1 || size.width.0.min(size.height.0) as u32 <= side * 2 { return Some(Ok(whole)); }
        window.use_asset::<Small>(&Whole { whole, side }, cx).map(Ok)
    }))
}

struct Small;
#[derive(Clone)]
struct Whole { whole: std::sync::Arc<RenderImage>, side: u32 }
impl std::hash::Hash for Whole { fn hash<H: std::hash::Hasher>(&self, h: &mut H) { (self.whole.id, self.side).hash(h) } }
impl Asset for Small {
    type Source = Whole;
    type Output = std::sync::Arc<RenderImage>;
    fn load(from: Whole, _: &mut App) -> impl std::future::Future<Output = Self::Output> + Send + 'static {
        async move { shrink(&from.whole, from.side).map(std::sync::Arc::new).unwrap_or(from.whole) }
    }
}

/// Its shorter side `side` long, each point the mean of those it stands for.
fn shrink(i: &RenderImage, side: u32) -> Option<RenderImage> {
    let (w, h) = (i.size(0).width.0 as u32, i.size(0).height.0 as u32);
    let by = side as f32 / w.min(h).max(1) as f32;
    let to = |x: u32| ((x as f32 * by).round() as u32).max(1);
    let px = image::RgbaImage::from_raw(w, h, i.as_bytes(0)?.to_vec())?;
    Some(RenderImage::new(vec![image::Frame::new(image::imageops::thumbnail(&px, to(w), to(h)))]))
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    /// A line one point wide in a large picture is still a whole line in the small one.
    #[test]
    fn a_thin_line_stays_whole_when_small() {
        let px = image::RgbaImage::from_fn(960, 720, |x, _| image::Rgba(if x == 500 { [255; 4] } else { [0, 0, 0, 255] }));
        let s = shrink(&RenderImage::new(vec![image::Frame::new(px)]), 28).unwrap();
        assert_eq!((s.size(0).width.0, s.size(0).height.0), (37, 28));
        let b = s.as_bytes(0).unwrap();
        for y in 0..28 { assert!((0..37).any(|x| b[(y * 37 + x) * 4] > 0), "nothing of the line at {y}"); }
    }
}
