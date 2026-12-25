//! Icon… (the web's shlIcon, redesign-8.md 3.10; docs/build/redesign-8.md
//! section 10, `icon_dlg.rs`): a project's own icon. A dialog 400 wide
//! (.shl-sheet--dialog): "Icon for <name>", the picture at 64 and where it
//! comes from (Your own, Found in …, Letters), Upload an image (Replace when
//! it is yours) and Remove yours; a picked picture goes to a square crop
//! (CrundiDS.crop: `core::crop`, `w::crop_view`) with Save and Cancel. The
//! server is PUT / DELETE /api/project-icon/own?project=<alias>; an older one
//! answers 404 or 405, which is said. Offered only where the server's
//! handshake names `project-icon-own` (the project menu greys it otherwise).
//! A picture untouched and already square goes as it is, so an SVG or ICO
//! stays itself; anything else is the crop's PNG, 32 to 512 square.

use crate::{projects::sniff, stores};
use crundi_core::crop::{Crop, Key, Send as Cut, UNREADABLE};
use crundi_theme::{IconName, Ico, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{cell::RefCell, io::Cursor, sync::Arc};

/// The largest picture the server takes.
const MAX_BYTES: usize = 2 * 1024 * 1024;
const TOO_BIG: &str = "The picture is over 2 MB";
const NOT_SUPPORTED: &str = "Your own icon is not supported by this server";

/// The picture being cropped: the file's bytes and type, its picture for the
/// stage, whether it is an SVG (drawn by GPUI's renderer to be cut), its crop.
struct Picked { bytes: Arc<Vec<u8>>, mime: &'static str, image: Arc<Image>, svg: bool, crop: Crop }

pub struct IconDlg {
    alias: String,
    picked: Option<Picked>,
    busy: bool,
    err: String,
    /// Just after Remove yours, on a server whose reply did not say where the
    /// found picture is: the source line stays empty until the state says (F204).
    found_wait: bool,
    focus: FocusHandle,
    stage: FocusHandle,
    zoom: FocusHandle,
    /// The project as last drawn (its entry and its picture): a change to
    /// another project draws nothing here.
    shown: Option<(crate::projects::Project, usize)>,
}

/// What the dialog shows of the project `alias`.
fn shown_of(alias: &str, p: &crate::projects::Projects) -> Option<(crate::projects::Project, usize)> {
    let pr = p.list.iter().find(|x| x.alias == alias)?;
    Some((pr.clone(), p.icon_of(alias).map_or(0, |i| std::sync::Arc::as_ptr(&i) as *const u8 as usize)))
}

thread_local! { static OPEN: RefCell<Option<WeakEntity<IconDlg>>> = const { RefCell::new(None) }; }

fn open_dlg() -> Option<Entity<IconDlg>> { OPEN.with(|o| o.borrow().as_ref().and_then(|w| w.upgrade())) }

/// Open the icon dialog for the project `alias`.
pub fn open(alias: &str, window: &mut Window, cx: &mut App) {
    if !stores(cx).projects.read(cx).list.iter().any(|p| p.alias == alias) { return; }
    let alias = alias.to_string();
    let view = cx.new(|cx| {
        // The project's icon changing under it (saved, removed, the state) draws it again; nothing else does.
        cx.observe(&stores(cx).projects, |d: &mut IconDlg, p, cx| {
            let now = shown_of(&d.alias, p.read(cx));
            if now != d.shown { d.shown = now; cx.notify(); }
        }).detach();
        let shown = shown_of(&alias, stores(cx).projects.read(cx));
        IconDlg { alias, picked: None, busy: false, err: String::new(), found_wait: false, focus: cx.focus_handle(), stage: cx.focus_handle(), zoom: cx.focus_handle(), shown }
    });
    OPEN.with(|o| *o.borrow_mut() = Some(view.downgrade()));
    let fh = view.read(cx).focus.clone();
    // However it closes (Esc, the scrim, Done), the crop goes with it.
    w::modal_pinned(window, cx, T::ICON_DLG_W, view.into(), |_, _| OPEN.with(|o| *o.borrow_mut() = None));
    window.focus(&fh, cx);
}

/// Where the picture comes from (shlIconSource): (words, a found picture's path, set in mono).
fn source(own: bool, found: bool, at: &str, wait: bool) -> (String, String) {
    if own { return ("Your own".into(), String::new()); }
    if found {
        if at.is_empty() && wait { return (String::new(), String::new()); }
        return if at.is_empty() { ("Found in the project folder".into(), String::new()) } else { ("Found in ".into(), at.to_string()) };
    }
    ("Letters".into(), String::new())
}

/// An older server has no such route: a 405, or a 404 from the router itself
/// ("Not found", or no error at all). This server's own 404s say what is
/// wrong ("Unknown project") and are said as they are (F318).
fn not_supported(status: u16, body: &str) -> bool {
    if status == 405 { return true; }
    if status != 404 { return false; }
    let e = serde_json::from_str::<Value>(body).ok().and_then(|d| d.get("error").and_then(|e| e.as_str()).map(str::to_string)).unwrap_or_default();
    e.is_empty() || e == "Not found"
}

/// The type a file goes with, from its first bytes.
fn mime_of(f: ImageFormat) -> &'static str {
    match f {
        ImageFormat::Png => "image/png",
        ImageFormat::Jpeg => "image/jpeg",
        ImageFormat::Webp => "image/webp",
        ImageFormat::Gif => "image/gif",
        ImageFormat::Svg => "image/svg+xml",
        ImageFormat::Ico => "image/x-icon",
        ImageFormat::Bmp => "image/bmp",
        _ => "application/octet-stream",
    }
}

impl IconDlg {
    fn close(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.picked = None;
        w::close_dialog(window, cx);
    }

    /// Upload an image (Replace): the system's picker (the driver's pick first).
    fn pick(&mut self, cx: &mut Context<Self>) {
        let me = cx.entity().downgrade();
        crate::run(cx, || crundi_core::driver::take_pick().or_else(|| rfd::FileDialog::new()
            .add_filter("Images", &["png", "jpg", "jpeg", "webp", "svg", "ico"]).pick_file()).map(|p| std::fs::read(p).map_err(|e| e.to_string())),
            move |r, cx| { let _ = me.update(cx, |d, cx| d.picked_file(r, cx)); });
    }

    fn picked_file(&mut self, r: Option<Result<Vec<u8>, String>>, cx: &mut Context<Self>) {
        let Some(r) = r else { return };
        self.err.clear();
        let bytes = match r { Ok(b) => b, Err(e) => { self.err = e; cx.notify(); return; } };
        if bytes.len() > MAX_BYTES { self.err = TOO_BIG.into(); cx.notify(); return; }
        let Some(format) = sniff(&bytes) else { self.err = UNREADABLE.into(); cx.notify(); return; };
        let svg = format == ImageFormat::Svg;
        // Its own size: an SVG's as GPUI's renderer reads it, anything else's from its header.
        let size = if svg {
            let r = cx.svg_renderer();
            r.parse_svg(&bytes).ok().and_then(|t| r.render_parsed(&t, SvgSize::ScaleFactor(1.)).ok())
                .map(|i| { let s = i.size(0); (s.width.0 as f64 / f64::from(SMOOTH_SVG_SCALE_FACTOR), s.height.0 as f64 / f64::from(SMOOTH_SVG_SCALE_FACTOR)) })
        } else {
            image::ImageReader::new(Cursor::new(&bytes)).with_guessed_format().ok().and_then(|r| r.into_dimensions().ok()).map(|(w, h)| (w as f64, h as f64))
        };
        let Some((nw, nh)) = size.filter(|(w, h)| *w > 0. && *h > 0.) else { self.err = UNREADABLE.into(); cx.notify(); return; };
        let mut crop = Crop::new(nw, nh);
        crop.layout(w::crop_frame());
        let bytes = Arc::new(bytes);
        self.picked = Some(Picked { image: Arc::new(Image::from_bytes(format, (*bytes).clone())), bytes, mime: mime_of(format), svg, crop });
        cx.notify();
    }

    /// Save: the file as it is when untouched and square, else the crop's PNG.
    fn save(&mut self, cx: &mut Context<Self>) {
        let Some(p) = self.picked.as_ref() else { return };
        if self.busy { return; }
        let Some(send) = p.crop.send(true) else { return };
        // An SVG is drawn here, at the size the cut needs (GPUI's renderer is the app's).
        let svg_px = match (send, p.svg) {
            (Cut::Png(k), true) => {
                let r = cx.svg_renderer();
                let scale = ((k.out as f64 / k.side).max(1.)) as f32;
                r.parse_svg(&p.bytes).ok().and_then(|t| r.render_parsed(&t, SvgSize::ScaleFactor(scale)).ok()).and_then(|i| {
                    let s = i.size(0);
                    let mut px = i.as_bytes(0)?.to_vec();
                    // BGRA to RGBA.
                    for c in px.chunks_exact_mut(4) { c.swap(0, 2); }
                    image::RgbaImage::from_raw(s.width.0 as u32, s.height.0 as u32, px)
                })
            }
            _ => None,
        };
        let (bytes, mime, nw, svg) = (p.bytes.clone(), p.mime, p.crop.nw, p.svg);
        let alias = self.alias.clone();
        self.busy = true;
        self.err.clear();
        cx.notify();
        let Some(api) = crate::api(cx) else { return };
        let me = cx.entity().downgrade();
        crate::run(cx, move || -> Result<Value, String> {
            let (body, ty): (Vec<u8>, &str) = match send {
                Cut::Whole => ((*bytes).clone(), mime),
                Cut::Png(k) => {
                    let pic = if svg { svg_px.map(image::DynamicImage::ImageRgba8) } else { image::load_from_memory(&bytes).ok() };
                    let pic = pic.ok_or_else(|| crundi_core::crop::FAILED.to_string())?;
                    // The cut in the picture's own pixels (an SVG's drawn larger: scaled to it).
                    let f = if svg && nw > 0. { pic.width() as f64 / nw } else { 1. };
                    let (sx, sy, side) = ((k.sx * f).round().max(0.) as u32, (k.sy * f).round().max(0.) as u32, (k.side * f).round().max(1.) as u32);
                    let side = side.min(pic.width().saturating_sub(sx)).min(pic.height().saturating_sub(sy)).max(1);
                    let sq = pic.crop_imm(sx, sy, side, side).resize_exact(k.out, k.out, image::imageops::FilterType::Lanczos3);
                    let mut out = Vec::new();
                    sq.write_to(&mut Cursor::new(&mut out), image::ImageFormat::Png).map_err(|_| crundi_core::crop::FAILED.to_string())?;
                    (out, "image/png")
                }
            };
            let path = format!("/api/project-icon/own?project={}", crate::rail::enc(&alias));
            let (status, text) = api.send_raw("PUT", &path, ty, &body).map_err(|e| e.to_string())?;
            if not_supported(status, &text) { return Err(NOT_SUPPORTED.into()); }
            let d: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
            if !(200..300).contains(&status) || d.get("ok").and_then(|o| o.as_bool()) != Some(true) {
                let e = d.get("error").and_then(|e| e.as_str()).unwrap_or("").to_string();
                return Err(if !e.is_empty() { e } else if status == 413 { TOO_BIG.into() } else { format!("The picture was not saved ({status})") });
            }
            Ok(d)
        }, move |r, cx| {
            let _ = me.update(cx, |d, cx| {
                d.busy = false;
                match r {
                    // The crop stays as it was placed: only the button and the words change.
                    Err(e) => d.err = e,
                    Ok(v) => {
                        let icon = v.get("icon").and_then(|x| x.as_str()).map(str::to_string)
                            .or_else(|| stores(cx).projects.read(cx).list.iter().find(|p| p.alias == d.alias).map(|p| p.icon.clone())).unwrap_or_default();
                        let a = d.alias.clone();
                        stores(cx).projects.update(cx, |p, cx| p.set_icon(&a, &icon, "own", "", cx));
                        d.picked = None;
                        d.found_wait = false;
                    }
                }
                cx.notify();
            });
        });
    }

    /// Remove yours: the found picture or the letters again.
    fn remove(&mut self, cx: &mut Context<Self>) {
        if self.busy { return; }
        let Some(api) = crate::api(cx) else { return };
        self.busy = true;
        self.err.clear();
        cx.notify();
        let path = format!("/api/project-icon/own?project={}", crate::rail::enc(&self.alias));
        let me = cx.entity().downgrade();
        crate::run(cx, move || -> Result<Value, String> {
            let (status, text) = api.send_raw("DELETE", &path, "", &[]).map_err(|e| e.to_string())?;
            if not_supported(status, &text) { return Err(NOT_SUPPORTED.into()); }
            let d: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
            if !(200..300).contains(&status) || d.get("ok").and_then(|o| o.as_bool()) != Some(true) {
                let e = d.get("error").and_then(|e| e.as_str()).unwrap_or("").to_string();
                return Err(if e.is_empty() { format!("Your icon was not removed ({status})") } else { e });
            }
            Ok(d)
        }, move |r, cx| {
            let _ = me.update(cx, |d, cx| {
                d.busy = false;
                match r {
                    Err(e) => d.err = e,
                    Ok(v) => {
                        let of = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
                        let (icon, src, at) = (of("icon"), of("iconSource"), of("iconFoundAt"));
                        d.found_wait = at.is_empty() && src == "found";
                        let a = d.alias.clone();
                        stores(cx).projects.update(cx, |p, cx| p.set_icon(&a, &icon, &src, &at, cx));
                    }
                }
                cx.notify();
            });
        });
    }

    fn crop_moved(&mut self, f: impl FnOnce(&mut Crop) -> bool, cx: &mut Context<Self>) {
        if let Some(p) = self.picked.as_mut() { if f(&mut p.crop) { cx.notify(); } }
    }

    /// What the driver sees.
    fn state(&self, cx: &App) -> Value {
        let p = stores(cx).projects.read(cx);
        let pr = p.list.iter().find(|x| x.alias == self.alias);
        let own = pr.is_some_and(|x| x.icon_source == "own");
        let found = pr.is_some_and(|x| x.icon_source == "found" || (!x.icon.is_empty() && x.icon_source.is_empty()));
        let (words, path) = source(own, found, pr.map(|x| x.icon_found_at.as_str()).unwrap_or(""), self.found_wait);
        json!({
            "alias": self.alias, "step": if self.picked.is_some() { "crop" } else { "now" }, "source": format!("{words}{path}"),
            "own": own, "busy": self.busy, "error": self.err,
            "untouched": self.picked.as_ref().map(|p| p.crop.untouched()), "zoom": self.picked.as_ref().map(|p| p.crop.range_value()),
        })
    }
}

impl Render for IconDlg {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("icon-dialog");
        let projects = stores(cx).projects.read(cx);
        let Some(pr) = projects.list.iter().find(|p| p.alias == self.alias) else { return div().into_any_element() };
        let name = pr.name.clone();
        let own = pr.icon_source == "own";
        let found = pr.icon_source == "found" || (!pr.icon.is_empty() && pr.icon_source.is_empty());
        let (words, path) = source(own, found, &pr.icon_found_at, self.found_wait);
        let pic = projects.icon_of(&self.alias).map(ImageSource::Image);
        let err = (!self.err.is_empty()).then(|| div().px(T::S_3).pb(T::S_2).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::bad()).child(self.err.clone()));
        let mut body = div().id("icon-dlg").flex().flex_col().w_full().pt(T::S_2).px(T::S_2).pb(T::S_4).track_focus(&self.focus)
            .on_key_down(cx.listener(|d, e: &KeyDownEvent, window, cx| if e.keystroke.key == "escape" { cx.stop_propagation(); d.close(window, cx); }))
            // The sheet's title (.ds-sheet__title).
            .child(div().px(T::S_3).pt(T::S_1).pb(T::S_2).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t2()).child(format!("Icon for {name}")));
        if let Some(p) = self.picked.as_ref() {
            // Crop to a square: the stage, Save and Cancel under it on its column.
            let me = cx.entity().downgrade();
            let (m1, m2, m3, m4) = (me.clone(), me.clone(), me.clone(), me);
            let crop = w::crop_view("icon-crop", ImageSource::Image(p.image.clone()), p.crop.place(), p.crop.range_value())
                .hint_move(true).disabled(self.busy).focus(self.stage.clone()).zoom_focus(self.zoom.clone())
                .on_drag(move |dx, dy, _, cx| { let _ = m1.update(cx, |d, cx| d.crop_moved(|c| c.drag(dx, dy), cx)); })
                .on_wheel(move |dy, x, y, _, cx| { let _ = m2.update(cx, |d, cx| d.crop_moved(|c| c.wheel(dy, x, y), cx)); })
                .on_key(move |k: Key, shift, _, cx| { let _ = m3.update(cx, |d, cx| d.crop_moved(|c| c.key(k, shift), cx)); })
                .on_zoom(move |z, _, cx| { let _ = m4.update(cx, |d, cx| d.crop_moved(|c| c.zoom(z), cx)); });
            let save = if self.busy { w::busy("icon-save", "Saving\u{2026}", w::Kind::Primary, w::Ctl::Normal) }
                else { w::primary_icon("icon-save", IconName::Check, "Save").on_click(cx.listener(|d, _, _, cx| d.save(cx))) };
            body = body
                .child(div().flex().items_center().gap(T::S_2).px(T::S_3).pt(T::S_1).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t2())
                    .child(div().flex().flex_none().text_color(T::t3()).child(w::ico(Ico::Crop, T::ICON_MD))).child("Crop to a square"))
                .child(div().px(T::S_3).py(T::S_2).child(crop))
                .child(div().flex().flex_wrap().justify_center().gap(T::S_2).w_full().max_w(T::CROP_STAGE + T::S_3 * 2.).mx_auto().px(T::S_3).pb(T::S_2)
                    .child(save)
                    .child(w::button("icon-cancel", "Cancel").on_click(cx.listener(|d, _, _, cx| { d.picked = None; d.err.clear(); cx.notify(); }))))
                .children(err);
        } else {
            // The picture at 64 and where it comes from; Upload (Replace) and Remove yours; Done.
            let remove = own.then(|| if self.busy { w::busy("icon-remove", "Remove yours", w::Kind::Danger, w::Ctl::Normal) }
                else { w::danger("icon-remove", "Remove yours").icon(IconName::Trash).on_click(cx.listener(|d, _, _, cx| d.remove(cx))) });
            body = body
                .child(div().flex().items_center().gap(T::S_3).pt(T::S_2).px(T::S_3).pb(T::S_3)
                    .child(w::project_pic(w::letters(&name), pic, w::Pic::S64).bg(T::bg3()))
                    // The words, then a found picture's path in mono on the same line (wrapping after them when long).
                    .child(div().flex_1().flex().flex_wrap().items_baseline().gap_x(T::S_1).min_w_0().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t2())
                        .child(words.trim_end().to_string()).when(!path.is_empty(), |d| d.child(div().min_w_0().font_family(T::MONO_DS).text_color(T::t2()).child(path)))))
                .child(div().flex().flex_wrap().gap(T::S_2).px(T::S_3).pb(T::S_2)
                    .child(w::disabled(w::icon_label_button("icon-pick", IconName::Upload, if own { "Replace" } else { "Upload an image" }), self.busy).on_click(cx.listener(|d, _, _, cx| d.pick(cx))))
                    .children(remove))
                .children(err)
                // A way out a mouse can see (F158, F226): Done at the foot.
                .child(div().flex().justify_end().pt(T::S_2).px(T::S_3)
                    .child(w::ghost("icon-done", "Done").on_click(cx.listener(|d, _, window, cx| d.close(window, cx)))));
        }
        body.into_any_element()
    }
}

/// The open dialog, for the driver's state (null when none).
pub fn driver_state(cx: &App) -> Value { open_dlg().map(|d| d.read(cx).state(cx)).unwrap_or(Value::Null) }

/// The driver's presses: "icon-open" <alias>, "icon-save", "icon-cancel", "icon-remove", "icon-zoom" <z>, "icon-drag" <dx> <dy>, "icon-close".
pub fn driver(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    match name {
        "icon-open" => open(&a(0), window, cx),
        _ => {
            let d = open_dlg()?;
            match name {
                "icon-save" => d.update(cx, |d, cx| d.save(cx)),
                "icon-cancel" => d.update(cx, |d, cx| { d.picked = None; d.err.clear(); cx.notify(); }),
                "icon-remove" => d.update(cx, |d, cx| d.remove(cx)),
                "icon-pick" => d.update(cx, |d, cx| d.pick(cx)),
                "icon-zoom" => { let z = a(0).parse().unwrap_or(1.); d.update(cx, |d, cx| d.crop_moved(|c| c.zoom(z), cx)) }
                "icon-drag" => { let (x, y) = (a(0).parse().unwrap_or(0.), a(1).parse().unwrap_or(0.)); d.update(cx, |d, cx| d.crop_moved(|c| c.drag(x, y), cx)) }
                "icon-close" => d.update(cx, |d, cx| d.close(window, cx)),
                _ => return None,
            }
        }
    }
    Some(json!({ "ok": true }))
}

#[cfg(test)]
mod tests {
    use super::{not_supported, source};

    #[test]
    fn where_the_picture_comes_from_as_the_web_says() {
        assert_eq!(source(true, false, "", false), ("Your own".to_string(), String::new()));
        assert_eq!(source(false, true, "assets/logo.png", false), ("Found in ".to_string(), "assets/logo.png".to_string()));
        assert_eq!(source(false, true, "", false), ("Found in the project folder".to_string(), String::new()));
        // Just after Remove yours, nothing until the state says where (F204).
        assert_eq!(source(false, true, "", true), (String::new(), String::new()));
        assert_eq!(source(false, false, "", false), ("Letters".to_string(), String::new()));
    }

    #[test]
    fn an_older_servers_answer_is_not_supported_and_this_ones_404_is_said() {
        assert!(not_supported(405, ""));
        assert!(not_supported(404, ""));
        assert!(not_supported(404, r#"{"error":"Not found"}"#));
        assert!(!not_supported(404, r#"{"error":"Unknown project"}"#));
        assert!(!not_supported(413, ""));
        assert!(!not_supported(200, r#"{"ok":true}"#));
    }
}
