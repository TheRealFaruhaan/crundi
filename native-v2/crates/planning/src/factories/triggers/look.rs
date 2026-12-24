//! The trigger's form, drawn: groups of fields under section heads
//! (`.fac-grp`), with Delete, Run now and Save at the dialog's foot.

use super::{did_what, placeholders, Form, Preview, DOTS, KINDS};
use super::super::{act, list::when, answers::{arr, now_ms, s, COLUMNS, DAYS}, sizes as z};
use super::super::start::{area, area_box, field, frame, hint, line, pair, words, MERGE_WORDS};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

const BUSY_WORDS: [&str; 3] = ["Tell its Director (a run of the same factory)", "Wait its turn, then start", "Skip it"];
const PROOF: [&str; 2] = ["A key in the address (or X-Crundi-Key / Bearer header)", "Signed with a secret (HMAC-SHA256)"];

fn group(head: impl IntoElement, fields: Vec<AnyElement>) -> AnyElement {
    // (The head keeps 8 under it; the group's fields stand 12 apart.)
    div().flex().flex_col().child(head).child(div().mt(T::S_1).flex().flex_col().gap(T::S_3).children(fields)).into_any_element()
}

impl Form {
    /// A list of choices that sets one thing of the form.
    fn choose(&self, id: &'static str, items: &[&'static str], on: usize, cx: &mut Context<Self>, set: impl Fn(&mut Form, usize) + 'static) -> w::SelectField {
        let me = cx.weak_entity();
        w::dropdown_of(id, items.iter().map(|x| SharedString::from(*x)).collect(), on, false, true, move |i, _, cx| { let _ = me.update(cx, |f, cx| { set(f, i); cx.notify(); }); })
    }
    /// A text box of one line.
    fn box_(&mut self, key: &str, mono: bool, ph: &'static str, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let e = line(self, key, |e| e.placeholder(ph), window, cx);
        w::input(&e).when(mono, |i| i.font_family(T::MONO_DS).text_size(T::TX_META)).into_any_element()
    }

    fn named(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let list = self.factories.clone().unwrap_or_default();
        let lost = !self.has();
        let mut labels: Vec<SharedString> = if lost { vec![if self.fresh { "No longer there" } else { "Loading" }.into()] } else { vec![] };
        let mut ids: Vec<String> = if lost { vec![self.factory.clone()] } else { vec![] };
        for f in list.iter() { labels.push(s(f, "name").into()); ids.push(s(f, "id")); }
        let at = ids.iter().position(|i| *i == self.factory).unwrap_or(0);
        let me = cx.weak_entity();
        let factory = w::dropdown_of("tr-factory", labels, at, false, true, move |i, _, cx| if let Some(id) = ids.get(i).cloned() { let _ = me.update(cx, |f, cx| f.pick_factory(id, cx)); }).invalid(self.wrong);
        let name = self.box_("name", false, "Cards to the team", window, cx);
        let mut out = vec![pair(field("Name", false, "", name), field("Factory", false, "", factory).when(self.wrong, |d| d.child(w::field_msg("tr-lost", "This factory is no longer there: pick another")))).into_any_element()];
        if self.saved.is_none() && self.projects.len() > 1 {
            let at = self.projects.iter().position(|p| p.0 == self.project).unwrap_or(0);
            let me = cx.weak_entity();
            out.push(field("Project", false, "", w::dropdown_of("tr-project", self.projects.iter().map(|p| p.1.clone().into()).collect(), at, false, true, move |i, _, cx| { let _ = me.update(cx, |f, cx| { if let Some(p) = f.projects.get(i) { f.project = p.0.clone(); } cx.notify(); }); })).into_any_element());
        }
        group(w::sect("tr-named", "Name and factory"), out)
    }

    fn starts(&mut self, cx: &mut Context<Self>) -> AnyElement {
        let me = cx.weak_entity();
        let mut out = vec![div().flex().child(w::segmented("tr-kind", &["Kanban", "Time", "Webhook"], self.kind, move |i, _, cx| { let i = *i; let _ = me.update(cx, |f, cx| f.pick_kind(i, cx)); })).into_any_element()];
        match KINDS[self.kind] {
            "kanban" => out.push(field("Column", false, "", self.choose("tr-column", &COLUMNS.map(|c| c.1), self.column, cx, |f, i| f.column = i)).into_any_element()),
            "schedule" => {
                let me = cx.weak_entity();
                out.push(field("At (this server's time)", false, "", w::when("tr-at", w::WhenKind::Time, &self.at, w::WhenOpts::default(), move |v, _, cx| { let _ = me.update(cx, |f, cx| { f.at = v; cx.notify(); }); }).full()).into_any_element());
                out.push(field("On (none = every day)", false, "", div().flex().flex_wrap().gap(T::S_1).children(DAYS.iter().enumerate().map(|(i, d)| {
                    let (on, me) = (self.days.contains(&(i as i64)), cx.weak_entity());
                    w::small_button(("tr-day", i), *d, None, if on { w::Kind::Primary } else { w::Kind::Default }).on_click(move |_, _, cx| { let _ = me.update(cx, |f, cx| f.flip_day(i as i64, cx)); })
                }))).into_any_element());
            }
            _ => {}
        }
        group(w::sect("tr-starts", "Start when"), out)
    }

    fn request_group(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let title = self.box_("title", false, "", window, cx);
        let mut out = vec![hint(placeholders(KINDS[self.kind])).into_any_element(), field("Title", true, "", title).into_any_element()];
        for sec in self.sections.clone() {
            let e = area(self, &format!("sec:{}", s(&sec, "id")), 2, window, cx);
            out.push(field(s(&sec, "label"), false, "", area_box(&e, &s(&sec, "label"), &s(&sec, "hint"), false, cx, |e| e)).into_any_element());
        }
        group(w::sect("tr-request", "Change request"), out)
    }

    fn runs(&mut self, cx: &mut Context<Self>) -> AnyElement {
        let me = cx.weak_entity();
        let needs: Vec<SharedString> = std::iter::once("Always".into()).chain(COLUMNS.iter().map(|c| format!("Only if {} has a card", c.1).into())).collect();
        let m2 = cx.weak_entity();
        group(w::sect("tr-runs", "When it runs"), vec![
            field("When the work is done", false, "", self.choose("tr-merge", &MERGE_WORDS, self.merge, cx, |f, i| f.merge = i)).into_any_element(),
            field("If a run is already going", false, "", self.choose("tr-busy", &BUSY_WORDS, self.busy, cx, |f, i| f.busy = i)).into_any_element(),
            field("Start a run", false, "", w::dropdown_of("tr-needs", needs, self.needs, false, true, move |i, _, cx| { let _ = m2.update(cx, |f, cx| { f.needs = i; cx.notify(); }); })).into_any_element(),
            div().flex().items_center().justify_between().gap(T::S_3).min_h(T::H_CTL).text_size(T::TX).text_color(T::t1()).child(w::find::mark("On")).child("On")
                .child(w::switch("tr-on", self.on, move |on, _, cx| { let on = *on; let _ = me.update(cx, |f, cx| { f.on = on; cx.notify(); }); })).into_any_element(),
        ])
    }

    /// How calls prove who they are from, what makes a repeat, and a try with a sample.
    fn webhook(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let mut out = vec![
            hint("A public address, so every call must prove it is from you: the key, or a signature made with the secret. Calls are answered at once; the change request above is filled from the call's JSON.").into_any_element(),
            field("Security", false, "", self.choose("tr-auth", &PROOF, self.signed as usize, cx, |f, i| f.signed = i == 1)).into_any_element(),
        ];
        if self.signed {
            let (sig, ts) = (self.box_("sig-h", true, "", window, cx), self.box_("ts-h", true, "None (Grafana: X-Grafana-Alerting-Signature-Timestamp)", window, cx));
            out.push(pair(field("Signature header", false, "", sig), field("Timestamp header (optional)", false, "", ts)).into_any_element());
        }
        let idem = self.box_("idem", true, "{{payload.messageId}}", window, cx);
        out.push(field("Idempotency key: a call with a key already seen is not processed again", false, "", idem).into_any_element());
        let mut sample = div().flex().flex_col().child(w::sect("tr-sample", "Try it with a sample payload").folds(self.sample_open, |_, cx| act("tr-sample", "", "", cx)));
        if self.sample_open {
            let e = area(self, "sample", 4, window, cx);
            let e = area_box(&e, "Payload (JSON)", "{\"messageId\": \"a1\", \"message\": \"CPU above 90% on web-1\"}", true, cx, |e| e);
            let me = cx.weak_entity();
            sample = sample.child(div().flex().flex_col().gap(T::S_2)
                .child(field("Payload (JSON)", false, "", e))
                .child(div().flex().child(w::small_button("tr-preview", "Preview", Some(IconName::Play), w::Kind::Default).on_click(move |_, _, cx| { let _ = me.update(cx, |f, cx| f.show_preview(cx)); })))
                .children(self.previewed()));
        }
        out.push(sample.into_any_element());
        group(w::sect("tr-webhook", "Webhook"), out)
    }
    fn previewed(&self) -> Option<AnyElement> {
        let line = |t: w::Words| div().text_size(T::TX_META).line_height(relative(z::LH_META)).text_color(T::t2()).child(t.el(None));
        Some(match self.preview.as_ref()? {
            Preview::Wrong(tone, t) => w::notice("tr-prev", *tone, t.clone()).into_any_element(),
            Preview::Is { title, sections, idem, none, missing } => div().flex().flex_col().gap(T::S_1)
                .child(div().text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child(title.clone()))
                .children(sections.iter().map(|(k, v)| line(w::words(format!("{k}: {v}")))))
                .child(line(if idem.is_empty() { w::words(format!("Idempotency key: {none}")) } else { w::words("Idempotency key: ").mono(idem) }))
                .when(!missing.is_empty(), |d| d.child(line(w::words("Not in this payload (left empty, never an error): ").mono(missing.join(" ")))))
                .child(line(w::words("The Director also gets the whole request (headers, query, body) as a file"))).into_any_element(),
        })
    }

    /// Its address, once it is saved: the key or the secret behind dots until it is asked for.
    fn address(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Option<AnyElement> {
        let h = self.hook(cx)?;
        let shown = self.shown;
        let mut out = vec![];
        let fixed = |f: &mut Form, key: &'static str, label: &'static str, real: String, dots: Option<String>, out: &mut Vec<AnyElement>, window: &mut Window, cx: &mut Context<Form>| {
            let is = match &dots { Some(d) if !shown => d.clone(), _ => real.clone() };
            f.boxes.put(key, is, cx);
            let e = line(f, key, |e| e, window, cx);
            let me = cx.weak_entity();
            let tools = div().flex().items_center().gap(T::S_1).child(w::copy_button((key, 0usize), "Copy", move |_| real.clone()))
                .when(dots.is_some(), |d| d.child(w::row_icon_button((key, 1usize), if shown { IconName::EyeOff } else { IconName::Eye }, if shown { "Hide" } else { "Show" }).on_click(move |_, _, cx| { let _ = me.update(cx, |f, cx| { f.shown = !f.shown; cx.notify(); }); })));
            out.push(field(label, false, "", w::input(&e).readonly(true).font_family(T::MONO_DS).text_size(T::TX_META).suffix(tools)).into_any_element());
        };
        fixed(self, "hook-url", "Webhook address (POST, JSON body)", h.url.clone(), (!h.signed).then(|| h.masked_url.clone()), &mut out, window, cx);
        if h.signed {
            fixed(self, "hook-secret", "Secret (sign the raw body with HMAC-SHA256)", h.secret.clone(), Some(DOTS.into()), &mut out, window, cx);
            out.push(hint(h.hint.clone()).into_any_element());
        }
        let curl = &h.curl[shown as usize];
        if !curl.is_empty() { out.push(div().py(T::S_2).px(T::S_3).border_1().border_color(T::line()).rounded(T::R_CTL).bg(T::bg0()).font_family(T::MONO_DS).text_size(T::TX_META).line_height(relative(z::LH_META)).text_color(T::t2()).child(curl.clone()).into_any_element()); }
        if !h.seen.is_empty() { out.push(hint(h.seen.clone()).into_any_element()); }
        let me = cx.weak_entity();
        out.push(div().flex().justify_center().child(w::small_button("tr-rotate", if h.signed { "New secret" } else { "New key" }, Some(IconName::RefreshCw), w::Kind::Ghost).on_click(move |_, _, cx| { let _ = me.update(cx, |f, cx| f.rotate(cx)); })).into_any_element());
        Some(group(w::sect("tr-address", "Its address"), out))
    }

    fn history(&self) -> Option<AnyElement> {
        let t = self.saved.as_ref()?;
        let list = arr(t, "history");
        if list.is_empty() { return None; }
        let now = now_ms();
        Some(div().flex().flex_col().child(w::sect("tr-history", "What it did").n(list.len()).folds(self.history_open, |_, cx| act("tr-history", "", "", cx)))
            .when(self.history_open, |d| d.child(div().flex().flex_col().gap(T::S_1).children(list.iter().map(|h| div().flex().items_baseline().gap(T::S_2).text_size(T::TX_DESC).line_height(relative(z::LH_META)).text_color(T::t2())
                .child(div().flex_none().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(when(&s(h, "at"), now))).child(div().flex_1().min_w_0().child(did_what(h))))))).into_any_element())
    }
}

impl Render for Form {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("factories-trigger-form");
        let list = self.factories.as_ref().map(|l| l.len());
        // (With one of its own that is gone there may be none left: the form is still there, to say so.)
        if !self.failed.is_empty() || list.is_none() || (list == Some(0) && self.saved.is_none()) {
            let say = if !self.failed.is_empty() { w::not_loaded("tr-failed", "the factories", &w::LoadError::Said(self.failed.clone().into()), Some(w::act(|_, cx| act("retry", "", "", cx)))).into_any_element() }
                else { words(if list.is_none() { "Loading the factories" } else { "There are no runnable factories yet. Create one in the Factories tab first." }).into_any_element() };
            let close = w::button("tr-close", "Close").on_click(|_, window, cx| window.defer(cx, w::modal_leave)).into_any_element();
            return frame("fac-trigger", self.title(), &self.trap, None, vec![say], Some((vec![], vec![close])));
        }
        let mut body = vec![self.named(window, cx), self.starts(cx), self.request_group(window, cx), self.runs(cx)];
        if self.kind == 2 { body.push(self.webhook(window, cx)); }
        body.extend(self.address(window, cx));
        body.extend(self.history());
        let on = |cx: &mut Context<Self>, f: fn(&mut Form, &mut Context<Form>)| { let me = cx.weak_entity(); move |_: &ClickEvent, _: &mut Window, cx: &mut App| { let _ = me.update(cx, |x, cx| f(x, cx)); } };
        let working = self.work;
        let (mut left, mut right) = (vec![], vec![]);
        if self.saved.is_some() {
            left.push(w::disabled(w::sized(w::look(gpui_component::button::Button::new("tr-delete"), w::Kind::Ghost), Some("Delete".into()), Some(IconName::Trash), false, w::Ctl::Normal).text_color(T::bad()), !working.is_empty()).on_click(on(cx, Form::delete)).into_any_element());
            right.push(if working == "run" { w::busy("tr-run", "Run now", w::Kind::Default, w::Ctl::Normal).into_any_element() } else { w::disabled(w::icon_label_button("tr-run", IconName::Play, "Run now"), !working.is_empty()).on_click(on(cx, Form::run)).into_any_element() });
        }
        right.push(if working == "save" { w::busy("tr-save", "Save", w::Kind::Primary, w::Ctl::Normal).into_any_element() } else { w::disabled(w::primary_icon("tr-save", IconName::Check, "Save"), !working.is_empty()).on_click(on(cx, Form::save)).into_any_element() });
        frame("fac-trigger", self.title(), &self.trap, Some(&self.scroll), body, Some((left, right)))
    }
}
