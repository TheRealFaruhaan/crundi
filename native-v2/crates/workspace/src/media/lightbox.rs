//! The lightbox: a dark layer over the whole window.

use super::*;

/// The lightbox (#media-lightbox): its own layer over the window, drawn by
/// the shell (register_overlay), so opening it redraws nothing else.
pub struct Lightbox {
    pub id: String,
    item: Option<Value>,
    pub(super) img: Option<Arc<Image>>,
    url: String,
    media: WeakEntity<MediaView>,
}

impl Lightbox {
    pub(super) fn show(&mut self, it: Value, img: Option<Arc<Image>>, url: String, media: WeakEntity<MediaView>) {
        self.id = s(&it, "id");
        (self.item, self.img, self.url, self.media) = (Some(it), img, url, media);
    }
    pub(super) fn hide(&mut self) { self.id.clear(); self.item = None; self.img = None; self.url.clear(); }
}

impl Render for Lightbox {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("lightbox");
        let Some(it) = self.item.clone() else { return div().into_any_element() };
        let id = s(&it, "id");
        let kind = s(&it, "kind");
        let vs = window.viewport_size();
        let (mw, mh) = (vs.width * T::WS_ML_W, vs.height * T::WS_ML_H);
        let media = self.media.clone();
        let close = move |cx: &mut App| { let _ = media.update(cx, |m, cx| m.close_lightbox(cx)); };
        let (c1, c2) = (close.clone(), close);
        let stage: AnyElement = if kind == "image" {
            match &self.img {
                Some(img) => div().id("ml-stage").max_w(mw).max_h(mh).flex().items_center().justify_center().shadow_lg()
                    .on_click(|_, _, cx| cx.stop_propagation())
                    .child(gpui::img(img.clone()).max_w(mw).max_h(mh).object_fit(ObjectFit::Contain)).into_any_element(),
                None => div().into_any_element(),
            }
        } else {
            // A PDF, video or audio plays in the browser (iframe, <video controls autoplay>, <audio>).
            let h = if kind == "audio" { T::WS_ML_AUDIO_H } else { mh };
            div().id("ml-stage").relative().w(mw).h(h).rounded(T::SP_6).overflow_hidden().when(kind == "pdf", |d| d.bg(T::white()))
                .on_click(|_, _, cx| cx.stop_propagation())
                .child(crate::frames::page(&format!("lb-{id}"), &self.url, window, cx)).into_any_element()
        };
        let mv = self.media.clone();
        div().id("media-lightbox").occlude().absolute().inset_0().flex().flex_col().items_center().justify_center().p(T::SP_24).bg(T::ws_ml_scrim())
            .on_click(move |_, _, cx| c1(cx))
            .child(div().absolute().top_0().left_0().w_full().flex().items_center().gap(T::SP_10).px(T::SP_16).py(T::SP_12).text_color(T::white())
                .child(div().text_size(T::TEXT_13).font_weight(T::W_SEMIBOLD).child(s(&it, "originalName")))
                .child(div().flex_1())
                .child(w::scrim_button("ml-download", "Download").on_click(move |_, _, cx| { cx.stop_propagation(); let id = id.clone(); let _ = mv.update(cx, |m, cx| m.get(&id, cx)); }))
                .child(w::scrim_button("ml-close", "Close").on_click(move |_, _, cx| { cx.stop_propagation(); c2(cx) })))
            .child(stage)
            .into_any_element()
    }
}

struct LightboxHandle(Entity<Lightbox>);
impl Global for LightboxHandle {}
pub(super) fn lightbox(cx: &App) -> Option<Entity<Lightbox>> { cx.try_global::<LightboxHandle>().map(|h| h.0.clone()) }

/// The lightbox's layer (at the area's init: the shell takes its overlays then).
pub fn init(cx: &mut App) {
    let l = cx.new(|_| Lightbox { id: String::new(), item: None, img: None, url: String::new(), media: WeakEntity::new_invalid() });
    cx.set_global(LightboxHandle(l.clone()));
    crundi_shell::register_overlay(cx, l.into());
}
