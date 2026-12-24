//! Where the editor's parts are placed (3.3: 208, the canvas, 380), and its keys.

use super::*;

type Draw<T> = fn(&T, &mut Fields, &mut Window, &mut Context<Fields>) -> AnyElement;

/// A view that draws one part and nothing else.
struct Leaf<T: 'static> { name: &'static str, part: Entity<Part<T>>, fields: Entity<Fields>, draw: Draw<T>, _sub: Subscription }
impl<T: PartialEq + 'static> Leaf<T> {
    fn new(name: &'static str, part: &Entity<Part<T>>, fields: &Entity<Fields>, draw: Draw<T>, cx: &mut App) -> Entity<Self> {
        let (part, fields) = (part.clone(), fields.clone());
        cx.new(|cx| Leaf { name, _sub: cx.observe(&part, |_, _, cx| cx.notify()), part, fields, draw })
    }
    /// Over all the room its parent gives.
    fn full(this: &Entity<Self>) -> AnyElement { this.clone().cached(StyleRefinement::default().size_full()).into_any_element() }
}
impl<T: PartialEq + 'static> Render for Leaf<T> {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered(self.name);
        let (shown, draw) = (self.part.read(cx).get(), self.draw);
        // (An update, not a read: a text box is made on its first draw.)
        self.fields.update(cx, |p, cx| draw(&shown, p, window, cx))
    }
}

/// Counted for the driver; and in a test for that test alone, which others draw beside.
fn rendered(name: &'static str) {
    crundi_core::driver::rendered(name);
    #[cfg(test)]
    DREW.with_borrow_mut(|d| *d.entry(name).or_default() += 1);
}
#[cfg(test)]
thread_local! { pub(super) static DREW: std::cell::RefCell<std::collections::BTreeMap<&'static str, usize>> = std::cell::RefCell::default(); }

/// The factory editor: one for each factory opened.
pub(in crate::factories) struct EditView {
    pub(in crate::factories) store: Entity<EditStore>,
    frame: Entity<Part<Frame>>,
    top: Entity<Leaf<Top>>,
    notes: Entity<Leaf<Notes>>,
    left: Entity<Leaf<LeftCol>>,
    side: Entity<Leaf<Side>>,
    focus: FocusHandle,
    _sub: Subscription,
}

impl EditView {
    pub(in crate::factories) fn new(store: &Entity<EditStore>, cx: &mut App) -> Entity<Self> {
        let (parts, fields) = { let x = store.read(cx); (x.parts.clone(), x.fields.clone()) };
        let (top, notes) = (Leaf::new("fx-edit-top", &parts.top, &fields, top_view, cx), Leaf::new("fx-edit-notes", &parts.notes, &fields, notes_view, cx));
        let (left, side) = (Leaf::new("fx-edit-left", &parts.left, &fields, left_view, cx), Leaf::new("fx-edit-side", &parts.side, &fields, side_view, cx));
        let (store, frame) = (store.clone(), parts.frame);
        cx.new(|cx| EditView { _sub: cx.observe(&frame, |_, _, cx| cx.notify()), store, frame, top, notes, left, side, focus: cx.focus_handle() })
    }
}

/// How many of the bar's words are folded at a width.
fn narrow(w: Pixels) -> u8 { [z::FOLD_ALL, z::FOLD_ISSUES, z::FOLD_WORDS].iter().filter(|x| w < **x).count() as u8 }

impl Render for EditView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("fx-edit");
        let f = self.frame.read(cx).get();
        let was = self.store.read(cx).e.narrow;
        // (The bar's width is known once it is laid out; its words change only at a step.)
        let probe = canvas(move |b, _, cx| { let n = narrow(b.size.width); if n != was { cx.defer(move |cx| { with(cx, |e| e.narrow = n); crate::factories::publish(cx); }); } }, |_, _, _, _| {}).absolute().top_0().left_0().size_full();
        let body = match f.state.as_str() {
            "ok" => {
                let c = self.store.read(cx).canvas.clone();
                div().flex_1().min_h_0().w_full().flex()
                    .child(div().flex_none().w(z::LEFT).h_full().child(Leaf::full(&self.left)))
                    .child(div().id("ed-canvas").relative().flex_1().min_w_0().h_full().children(c.map(|c| c.cached(StyleRefinement::default().size_full())))
                        .on_drop(|d: &PalDrag, window, cx| { let at = window.mouse_position(); add(&d.kind, Some(at), cx); crate::factories::publish(cx); }))
                    .child(div().flex_none().w(z::RIGHT).h_full().child(Leaf::full(&self.side))).into_any_element()
            }
            "error" => div().flex_1().w_full().flex().flex_col().items_center().justify_center().gap(T::S_3).px(T::S_4)
                .child(div().max_w(z::RIGHT).child(w::failed("ed-failed", f.error.clone(), Some(w::act(|_, cx| { let id = with(cx, |e| e.id.clone()); open(&id, cx); crate::factories::publish(cx); }))))).into_any_element(),
            _ => div().flex_1().w_full().flex().items_center().justify_center().text_size(T::TX).text_color(T::t3()).child("Loading\u{2026}").into_any_element(),
        };
        div().id("ed").track_focus(&self.focus).key_context("FactoryEditor").relative().size_full().min_h_0().flex().flex_col().bg(T::bg0()).text_color(T::t1())
            .capture_key_down(|e, window, cx| keys_first(e, window, cx)).on_key_down(|e, _, cx| keys_last(e, cx))
            .child(div().relative().w_full().h(T::H_ROW).flex_none().child(Leaf::full(&self.top)).child(probe))
            .when(f.notes, |d| d.child(div().w_full().flex_none().child(self.notes.clone())))
            .child(body)
    }
}

/// Before a box or the canvas has it: Ctrl+S, also while a box is typed in; and Esc on the canvas while something else
/// stands in the side, which closes that and leaves the choice.
fn keys_first(e: &KeyDownEvent, window: &mut Window, cx: &mut App) {
    let k = &e.keystroke;
    if k.key == "escape" && with(cx, |e| e.side != InSide::None) && flow_view(cx).is_some_and(|c| c.read(cx).takes_esc_last(window, cx)) {
        esc(cx);
        cx.stop_propagation();
        crate::factories::publish(cx);
    }
    if k.modifiers.secondary(cx) && !k.modifiers.shift && !k.modifiers.alt && k.key == "s" { cx.stop_propagation(); fact("e-save", "key", "", cx); }
}
/// The rest: what no box and not the canvas took. Undo, redo, and Esc, which closes one thing.
fn keys_last(e: &KeyDownEvent, cx: &mut App) {
    let k = &e.keystroke;
    let done = match (k.key.as_str(), k.modifiers.secondary(cx), k.modifiers.shift) {
        ("z", true, false) => { fact("e-undo", "", "", cx); true }
        ("z", true, true) | ("y", true, false) => { fact("e-redo", "", "", cx); true }
        ("escape", false, false) => { let did = esc(cx); if did { crate::factories::publish(cx); } did }
        _ => false,
    };
    if done { cx.stop_propagation(); }
}
