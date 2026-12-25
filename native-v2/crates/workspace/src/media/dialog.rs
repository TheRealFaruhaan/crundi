//! The same media in a dialog 680 wide: one card's, subtask's or idea's, or a
//! board's (the web's `CrundiMedia.dialog`). What is uploaded there goes to
//! what it was opened for.

use super::*;

/// What a view of media is about.
#[derive(Clone, Default)]
pub struct About {
    /// Whose media ("" for none).
    pub project: String,
    /// All projects' at first.
    pub all: bool,
    /// What it is linked to, at first: "kanban", "mindmap", "unlinked" ("" for everything).
    pub link: String,
    /// One card's, subtask's or idea's alone.
    pub target: Option<Value>,
    /// What is uploaded is linked to this, and goes to this project.
    pub upload_link: Option<Value>,
    pub upload_project: Option<String>,
}

pub struct Dialog { title: SharedString, view: Entity<MediaView>, back: Option<w::Act>, focus: FocusHandle }

struct Handle(Entity<Dialog>);
impl Global for Handle {}

/// The media of the dialog that is open.
pub fn view(cx: &App) -> Option<Entity<MediaView>> { cx.try_global::<Handle>().filter(|_| w::modal_open(cx)).map(|h| h.0.read(cx).view.clone()) }

/// `changed` runs after an upload or a delete (the board's strips again);
/// `back` when it closes, unless it closed to go to a card or an idea.
pub fn open(title: &str, about: About, changed: Option<Rc<dyn Fn(&mut App)>>, back: Option<w::Act>, cx: &mut App) {
    let title: SharedString = title.to_string().into();
    crate::with_window(cx, move |window, cx| {
        let view = cx.new(|cx| { let mut m = MediaView::with(about, changed, window, cx); (m.follows, m.bare) = (false, true); m.leave = Some(w::act(go_from)); m });
        view.update(cx, |m, cx| m.load(cx));
        // The keys are in it from the start (Esc closes it) and go back to where they were.
        let (focus, from) = (cx.focus_handle(), window.focused(cx).map(|f| f.downgrade()));
        let d = cx.new(|_| Dialog { title, view, back, focus: focus.clone() });
        cx.set_global(Handle(d.clone()));
        w::modal_pinned(window, cx, T::FORM_W_WIDE, d.into(), move |window, cx| {
            let Some(d) = cx.try_global::<Handle>().map(|h| h.0.clone()) else { return };
            cx.remove_global::<Handle>();
            if let (Some(f), false) = (from.as_ref().and_then(|f| f.upgrade()), w::keys_held()) { f.focus(window, cx); }
            if let Some(b) = d.update(cx, |d, _| d.back.take()) { b(window, cx); }
        });
        // It has nothing to lose: Esc and the scrim close it.
        w::modal_asks(cx, |_| w::Dirty::default());
        if !w::keys_held() { focus.focus(window, cx); }
    });
}

/// It closes to go elsewhere: what it was opened from does not come back.
fn go_from(window: &mut Window, cx: &mut App) {
    let Some(d) = cx.try_global::<Handle>().map(|h| h.0.clone()) else { return };
    d.update(cx, |d, _| d.back = None);
    w::close_dialog(window, cx);
}

/// The driver's: what it shows (null when closed).
pub fn props(cx: &App) -> Value {
    let Some(d) = cx.try_global::<Handle>().filter(|_| w::modal_open(cx)).map(|h| h.0.clone()) else { return Value::Null };
    let d = d.read(cx);
    let m = d.view.read(cx);
    let mut p = m.props();
    let empty = m.store.read(cx).items.as_ref().is_some_and(|i| i.is_empty());
    p["title"] = json!(d.title);
    p["loaded"] = json!(p["state"] != "loading");
    p["attachedHere"] = json!(m.target.is_some());
    p["empty"] = json!(empty.then_some(if m.target.is_some() { "Nothing attached here yet" } else if m.all() { "No media yet" } else { "No media in this project yet" }));
    for (c, it) in p["cards"].as_array_mut().into_iter().flatten().zip(m.shown.iter()) { c["link"] = it.get("link").cloned().unwrap_or(Value::Null); }
    p
}

const BODY_H: Pixels = px(560.);
/// Over and under the body: the window's edges, the title and Close.
const AROUND: Pixels = px(200.);

impl Render for Dialog {
    fn render(&mut self, window: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("media-dialog");
        let head = div().px(T::S_4 + T::S_1).pt(T::S_4).pb(T::S_1).text_size(T::TX_TITLE).font_weight(T::W_500).text_color(T::t1()).child(self.title.clone());
        let body = div().w_full().mt(T::S_2).h((window.viewport_size().height - AROUND).min(BODY_H)).border_y_1().border_color(T::line()).child(self.view.clone().cached(StyleRefinement::default().size_full()));
        w::dialog("media-dialog", head, body, Some(w::modal_foot().child(w::button("media-dialog-close", "Close").on_click(|_, window, cx| w::close_dialog(window, cx))).into_any_element())).track_focus(&self.focus)
    }
}
