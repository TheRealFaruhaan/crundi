//! The start form, drawn (`.fac-start`): the words, the project and the
//! factory, the change request in its frame, the two tiles, what stands in
//! the way of a start, and the button. The column scrolls by itself; the
//! dialog has the button at its foot.

use super::super::{act, answers::{b, s}, sizes as z, store};
use super::{boxes::{area, area_box, line}, draft_words, form::{sec_key, section_hint, Form, Say}, frame::{field, frame, hint, words}};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::Disableable as _;

const LEDE: &str = "A factory is a team you designed: a Director, its departments and their people. It takes one change request to a merged result in its own worktree.";
pub const MERGE_WORDS: [&str; 3] = ["As the factory says", "Show me first, I decide", "Merge automatically (with Undo)"];

fn choices(list: impl IntoIterator<Item = String>) -> Vec<SharedString> { list.into_iter().map(SharedString::from).collect() }

impl Form {
    /// A button's or a field's change, on this form.
    fn on<E: ?Sized>(&self, cx: &mut Context<Self>, f: impl Fn(&mut Form, &mut Context<Form>) + 'static) -> impl Fn(&E, &mut Window, &mut App) + 'static {
        let me = cx.weak_entity();
        move |_, _, cx| { let _ = me.update(cx, |x, cx| f(x, cx)); }
    }

    fn which(&self, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let (me, m2) = (cx.weak_entity(), cx.weak_entity());
        let mut out = vec![];
        if self.projects.len() > 1 {
            let at = self.projects.iter().position(|p| p.0 == self.project).unwrap_or(0);
            out.push(field("Project", false, "", w::dropdown_of("st-project", choices(self.projects.iter().map(|p| p.1.clone())), at, !self.work.is_empty(), true, move |i, _, cx| { let _ = me.update(cx, |f, cx| f.pick_project(i, cx)); })).into_any_element());
        }
        let list = self.factories.clone().unwrap_or_default();
        let select = if list.is_empty() {
            let none = if !self.failed.is_empty() { "Not loaded" } else if self.factories.is_none() { "Loading" } else { "No factories yet" };
            w::dropdown_off("st-factory", choices([none.to_string()]), &[true], 0, true, true, |_, _, _| {})
        } else {
            let (off, at): (Vec<bool>, _) = (list.iter().map(|f| !b(f, "runnable")).collect(), list.iter().position(|f| s(f, "id") == self.factory));
            // (None of them can run: the first is named, and not chosen.)
            let ids: Vec<String> = list.iter().map(|f| s(f, "id")).collect();
            w::dropdown_off("st-factory", choices(list.iter().map(draft_words)), &off, at.unwrap_or(0), !self.work.is_empty(), true, move |i, _, cx| if let Some(id) = ids.get(i).cloned() { let _ = m2.update(cx, |f, cx| f.pick_factory(&id, cx)); })
        };
        out.push(field("Factory", false, self.departments(), select).into_any_element());
        out
    }

    /// The change request: a title, the factory's own sections, the files.
    fn request(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let me = cx.weak_entity();
        let paste = move |i: &ClipboardItem, _: &mut Window, cx: &mut App| me.update(cx, |f, cx| f.paste(i, cx)).unwrap_or(false);
        let busy = !self.work.is_empty();
        let title = line(self, "title", |e| e.placeholder("One line: what should change"), window, cx);
        let mut fields = vec![self.sought("title", field("Title", true, "", w::invalid(w::input(&title).on_paste(paste.clone()).disabled(busy), self.wrong == "title")), window, cx)];
        for sec in self.template() {
            let k = sec_key(&sec);
            let e = area(self, &k, if b(&sec, "list") { 3 } else { 2 }, window, cx);
            let bad = self.wrong == k;
            let label = s(&sec, "label");
            let e = area_box(&e, &label, &section_hint(&sec), false, cx, |e| w::invalid(e.on_paste(paste.clone()).disabled(busy), bad));
            fields.push(self.sought(&k, field(label, b(&sec, "required"), "", e), window, cx));
        }
        let drop = cx.weak_entity();
        div().id("request").flex().flex_col().gap(T::S_3).p(T::S_3).rounded(T::R_CARD).border_1().border_color(T::line())
            .drag_over::<ExternalPaths>(|st, _, _, _| st.border_color(T::line_2()).bg(T::bg2()))
            .on_drop(move |p: &ExternalPaths, _, cx| { let paths = p.paths().to_vec(); let _ = drop.update(cx, |f, cx| f.add(paths, cx)); cx.stop_propagation(); })
            .child(div().flex().flex_col().gap(T::S_05)
                .child(div().text_size(T::TX_META).line_height(relative(z::LH_META)).font_weight(T::W_500).text_color(T::t1()).child("Change request"))
                .child(hint("The Director gets all of it; every step gets the title, goal and the checks for done, and can open the rest")))
            .children(fields)
            .child(self.attachments(busy, cx))
            .into_any_element()
    }

    fn attachments(&self, busy: bool, cx: &mut Context<Self>) -> Div {
        let bad = |t: String| div().w_full().text_size(T::TX_META).line_height(relative(z::LH_META)).text_color(T::bad()).child(t);
        div().flex().flex_wrap().items_center().gap(T::S_2)
            .children(self.files.iter().enumerate().map(|(i, f)| {
                w::tip(w::pill_box(("file", i)).max_w(z::CHIP_W).border_1().border_color(if f.error.is_empty() { T::line_2() } else { T::bad() }).bg(transparent_black()), f.name.clone())
                    .child(div().flex_none().child(w::ico(if f.is_image() { Ico::Image } else { Ico::File }, T::IC_CHEV)))
                    .child(div().min_w_0().truncate().child(f.name.clone()))
                    // (The pill's own ×, not a row icon button: 24 square would make the pill taller.)
                    .child(div().id("remove").flex_none().role(Role::Button).aria_label(format!("Remove {}", f.name)).tab_index(0).rounded(T::R_KEY).cursor_pointer().text_color(T::t3()).hover(|d| d.text_color(T::t1())).focus_visible(|d| d.bg(T::bg3()).text_color(T::t1()))
                        .child(w::ico(Ico::X, T::IC_CHEV)).on_click(self.on(cx, move |f, cx| f.unattach(i, cx))))
            }))
            .child(w::disabled(w::small_button("st-attach", "Attach", Some(IconName::Paperclip), w::Kind::Ghost), busy).on_click(self.on(cx, |f, cx| f.attach(cx))))
            .children(self.files.iter().filter(|f| !f.error.is_empty()).map(|f| bad(format!("{}: {}", f.name, f.error))))
            .children(self.refused.iter().map(|t| bad(t.clone())))
            .child(hint("Screenshots, mockups, specs, logs. Drop or paste them here too.").w_full())
    }

    /// A field, scrolled to when it is the wrong one.
    fn sought(&mut self, key: &str, el: Div, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        if !self.seek || self.wrong != key { return el.into_any_element(); }
        self.seek = false;
        let at = w::Anchor::of(ElementId::Name(format!("seek-{key}").into()), window, cx);
        let (scroll, a) = (self.scroll.clone(), at.clone());
        let me = cx.weak_entity();
        window.on_next_frame(move |_, cx| {
            let (view, is) = (scroll.bounds(), a.bounds());
            let off = scroll.offset();
            let by = if is.top() < view.top() { is.top() - view.top() } else if is.bottom() > view.bottom() { (is.bottom() - view.bottom()).min(is.top() - view.top()) } else { return };
            scroll.set_offset(point(off.x, off.y - by));
            let _ = me.update(cx, |_, cx| cx.notify());
        });
        el.relative().child(at.measure()).into_any_element()
    }

    fn tiles(&self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let tile = || div().flex_1().min_w_0().flex().flex_col().gap(T::S_05).py(T::S_2).px(T::S_3).border_1().border_color(T::line()).rounded(T::R_CTL);
        let name = |t: &'static str| div().text_size(T::TX_META).line_height(relative(z::LH_META)).text_color(T::t3()).child(t);
        let value = || div().flex().items_center().gap(T::S_1).min_w_0().text_size(T::TX).line_height(relative(z::LH_META)).text_color(T::t1());
        let key: SharedString = if self.in_dialog() { "st-merge-dlg" } else { "st-merge" }.into();
        let at = w::Anchor::of(key.clone(), window, cx);
        let open = w::menu_opener(cx).is_some_and(|o| o == key);
        let (me, a, now) = (cx.weak_entity(), at.clone(), self.merge);
        let pick = move |e: &ClickEvent, _: &mut Window, cx: &mut App| {
            let me = me.clone();
            let rows = MERGE_WORDS.iter().enumerate().map(|(i, l)| w::MenuRow::item(i.to_string(), *l).on(i == now)).collect();
            w::open_menu(cx, w::Placement::Below(a.bounds()), rows, w::MenuOpts { select: true, keyboard: e.is_keyboard(), opener: Some(key.clone()), ..Default::default() }, move |id, _, cx| { let _ = me.update(cx, |f, cx| f.pick_merge(id.parse().unwrap_or(0), cx)); });
        };
        div().flex().gap(T::S_2)
            .child(tile().child(name("Start from")).child(value().font_family(T::MONO_DS).child(div().truncate().child(self.branch()))))
            .child(tile().id("st-merge").relative().cursor_pointer().tab_index(0).role(Role::ComboBox).aria_label("When the work is done").when(open, |d| d.bg(T::bg2())).hover(|d| d.bg(T::bg2())).focus_visible(|d| d.border_color(T::accent())).on_click(pick)
                .child(at.measure()).child(w::find::mark("When the work is done")).child(name("When the work is done"))
                .child(value().child(div().flex_1().min_w_0().truncate().child(MERGE_WORDS[self.merge])).child(div().flex_none().text_color(T::t3()).child(w::ico(Ico::ChevronDown, T::IC_CHEV)))))
            .into_any_element()
    }

    fn recover_row(&self, cx: &mut Context<Self>) -> AnyElement {
        let is = self.recovers();
        let me = cx.weak_entity();
        let row = w::check("st-recover", "Recover by itself after a crash", is.unwrap_or(false), move |on, _, cx| { let on = *on; let _ = me.update(cx, |f, cx| f.set_recover(on, cx)); }).disabled(is.is_none() || self.recover.is_some());
        div().flex().flex_col().gap(T::S_1).child(row)
            .when(is.is_none() && self.current().is_some(), |d| d.child(hint("This server does not support it here: set it in the factory's settings")))
            .into_any_element()
    }

    fn says(&self, cx: &mut Context<Self>) -> Option<AnyElement> {
        let info = self.info();
        if info.is_empty() { return None; }
        let me = cx.weak_entity();
        Some(div().flex().flex_col().gap(T::S_2).children(info.into_iter().enumerate().map(|(i, x)| {
            let me = me.clone();
            match x {
                Say::Bad(t) => w::notice(("say", i), w::Tone::Bad, t).into_any_element(),
                Say::Warn(t) => w::notice(("say", i), w::Tone::Warn, t).into_any_element(),
                Say::Sent => w::notice(("say", i), w::Tone::Info, store::SENT).into_any_element(),
                Say::More(t) => words(t).py(T::S_2).px(T::S_1).into_any_element(),
                Say::Going(t, id) => w::notice(("say", i), w::Tone::Warn, t).action("Open it", None, move |_, cx| act("st-open-active", &id, "", cx)).into_any_element(),
                Say::Anyway(t) => w::notice(("say", i), w::Tone::Warn, t).action("Start anyway", Some(IconName::Play), move |_, cx| { let _ = me.update(cx, |f, cx| f.start(true, cx)); }).into_any_element(),
            }
        })).into_any_element())
    }

    /// What is told under the button: where the team works.
    fn after(&self) -> Option<AnyElement> {
        let p = self.pre.as_ref().filter(|p| b(p, "ok") && !p.get("active").is_some_and(|a| a.is_object()))?;
        let br = s(p, "branch");
        Some(div().pt(T::S_3).border_t_1().border_color(T::line()).text_size(T::TX_META).line_height(relative(z::LH_LEDE)).text_color(T::t3())
            .child(w::words("The team works in its own worktree, on a new branch cut from ").mono(&br).text("; your checkout is not touched. The Director's chat opens in the workbench; nothing merges into ").mono(&br).text(" until you approve, unless you choose otherwise above.").el(Some(T::t2()))).into_any_element())
    }

    fn go(&self, cx: &mut Context<Self>) -> gpui_component::button::Button {
        if !self.work.is_empty() { return w::busy("st-go", self.work.clone(), w::Kind::Primary, w::Ctl::Normal); }
        w::disabled(w::primary_icon("st-go", IconName::Play, "Start a factory"), !self.can_go()).on_click(self.on(cx, |f, cx| f.start(false, cx)))
    }
    fn clear_button(&self, cx: &mut Context<Self>) -> gpui_component::button::Button { w::disabled(w::small_button("st-clear", "Clear form", None, w::Kind::Ghost), !self.work.is_empty()).on_click(self.on(cx, |f, cx| f.clear(cx))) }

    fn body(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let mut out = vec![div().max_w(z::LEDE_W).text_size(T::TX_DESC).line_height(relative(z::LH_LEDE)).text_color(T::t2()).child(LEDE).into_any_element()];
        out.extend(self.which(cx));
        if !self.failed.is_empty() { out.push(w::not_loaded("st-failed", "the factories", &w::LoadError::Said(self.failed.clone().into()), Some(w::act(|_, cx| act("retry", "", "", cx)))).into_any_element()); }
        out.push(self.request(window, cx));
        out.push(self.tiles(window, cx));
        out.push(self.recover_row(cx));
        out.extend(self.says(cx));
        out
    }
}

impl Render for Form {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered(if self.in_dialog() { "factories-start-dialog" } else { "factories-start" });
        if !self.in_dialog() {
            let body = self.body(window, cx);
            // (The two buttons stand nearer: `.fac-start__acts`.)
            let foot = div().flex().flex_col().gap(T::S_2).child(div().flex().justify_end().child(self.clear_button(cx))).child(self.go(cx).w_full());
            return div().id("fac-start").size_full().overflow_y_scroll().track_scroll(&self.scroll).child(div().flex().flex_col().w_full().gap(T::S_4).p(T::S_4).children(body).child(foot).children(self.after())).into_any_element();
        }
        let close = || w::button("st-close", "Close").on_click(|_, window, cx| window.defer(cx, w::modal_leave)).into_any_element();
        let list = self.factories.as_ref().map(|l| l.len());
        let (body, foot) = if !self.failed.is_empty() || list.is_none_or(|n| n == 0) {
            let say = if !self.failed.is_empty() { w::not_loaded("st-failed", "the factories", &w::LoadError::Said(self.failed.clone().into()), Some(w::act(|_, cx| act("retry", "", "", cx)))).into_any_element() }
                else { words(if list.is_none() { "Loading the factories" } else { "There are no factories yet. Create one in the Factories tab first." }).into_any_element() };
            (vec![say], (vec![], vec![close()]))
        } else {
            let mut body = self.body(window, cx);
            body.extend(self.after());
            (body, (vec![self.clear_button(cx).into_any_element()], vec![self.go(cx).into_any_element()]))
        };
        let (trap, scroll) = (self.trap.clone(), self.scroll.clone());
        frame("fac-start-dlg", "Start a factory", &trap, Some(&scroll), body, Some(foot)).into_any_element()
    }
}
