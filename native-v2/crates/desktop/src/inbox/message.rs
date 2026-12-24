//! A message: what it says, the pictures and files that came with it, and
//! where it leads (`message`, `words`, `media`). Its words can be chosen, the
//! title's with the rest; they are drawn under the message's own name, so a
//! change elsewhere leaves what is chosen.

use super::{sizes, store::{self, File, Leads, Msg, Pic, Thread}};
use crundi_core::plain_text;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::text::{TextView, TextViewStyle};
use std::{collections::HashMap, rc::Rc};

/// What kind it is: its icon and name.
pub fn kind(k: &str) -> (Ico, &'static str) {
    match k {
        "photo" => (Ico::Image, "Picture"), "file" => (Ico::File, "File"), "alert" => (Ico::Bell, "Alert"), "question" => (Ico::HelpCircle, "Question"), "permission" => (Ico::ShieldAlert, "Permission"),
        "report" => (Ico::Mic, "Report"), "schedule" => (Ico::Clock, "Scheduled job"), "system" => (Ico::Info, "Crundi"), _ => (Ico::MessageSquare, "Message"),
    }
}
/// It asks for something, or something is wrong.
fn warns(k: &str) -> bool { matches!(k, "alert" | "question" | "permission") }

fn named(what: &str, m: &Msg) -> ElementId { ElementId::Name(format!("inbox-{what}-{}", m.id).into()) }

/// The words of `ds-md`, by the kit's Markdown: 13 at 1.55, headings 14/600, code 12 on `bg3`, a block of it on `bg1`.
fn words(m: &Msg, window: &Window) -> TextView {
    let mut code = StyleRefinement::default().bg(T::bg1()).p(T::S_2).rounded(T::R_CTL).font_family(T::MONO_DS).text_size(T::TX_META).line_height(relative(T::LH));
    code.overflow.x = Some(Overflow::Scroll);
    let mut table = StyleRefinement::default().rounded(px(0.)).text_size(T::TX_DESC);
    table.overflow.x = Some(Overflow::Scroll);
    let style = TextViewStyle { heading_font_size: Some(std::sync::Arc::new(|_, _| T::TX_TITLE)), ..Default::default() }
        .paragraph_gap(rems(T::S_2 / window.rem_size())).code_block(code).table(table).table_head(StyleRefinement::default().bg(transparent_black()).text_color(T::t1()).font_weight(T::W_500)).table_cell(StyleRefinement::default().px(T::S_2).py(T::S_1))
        .inline_code(HighlightStyle { background_color: Some(T::bg3()), ..Default::default() });
    w::markdown(named("text", m), m.words.clone(), |url, _, cx| store::to_web(url, cx)).style(style)
        .inline_code_style(StyleRefinement::default().font_family(T::MONO_DS).text_size(T::TX_META).bg(T::bg3()).text_color(T::t1()).px(T::S_1).rounded(sizes::CODE_R))
        .blockquote_style(StyleRefinement::default().border_l_1().border_color(T::line_2()).pl(T::S_3).text_color(T::t2()))
}

fn head(m: &Rc<Msg>, fresh: bool) -> Div {
    let (icon, what) = kind(&m.kind);
    let (copy, id) = (m.clone(), m.id.clone());
    div().flex().items_start().gap(T::S_2)
        .child(w::tip(div().id(named("kind", m)), what).flex_none().flex().items_center().h(sizes::HEAD_H).text_color(if warns(&m.kind) { T::warn() } else { T::t3() }).role(Role::Image).aria_label(what).child(w::ico(icon, T::IC)))
        .child(div().flex_1().min_w_0().font_weight(T::W_500).relative().child(w::markdown(named("title", m), m.head.clone(), |_, _, _| {})).child(w::find::own_mark(m.said[0].clone())))
        .when(fresh, |d| d.child(w::tip(div().id(named("new", m)), "New").flex_none().mt(sizes::DOT_MT).size(T::DOT_DS).rounded_full().bg(T::accent())))
        .child(div().flex_none().text_size(T::TX_META).line_height(sizes::HEAD_H).text_color(T::t3()).whitespace_nowrap().child(store::full(m.at)))
        .child(w::row_icon_button(named("copy", m), IconName::Copy, "Copy").my(sizes::BTN_MY).on_click(move |_, _, cx| w::copy_text(plain_text::whole(&copy.title, &copy.text), "", cx)))
        .child(w::row_icon_button(named("delete", m), IconName::Trash, "Delete").my(sizes::BTN_MY).mx(sizes::BTN_MX).on_click(move |_, window, cx| store::ask_delete_message(&id, window, cx)))
}

/// A picture, at most half the window high; pressed, it opens in the viewer.
fn picture(m: &Msg, i: usize, f: &File, img: std::sync::Arc<RenderImage>, window: &Window) -> AnyElement {
    let s = img.size(0);
    let (wide, high) = (i32::from(s.width) as f32, i32::from(s.height).max(1) as f32);
    let ratio = wide / high;
    let wide = wide.min(f32::from(window.viewport_size().height) * sizes::PIC_MAX * ratio);
    let of = f.clone();
    let press = move |cx: &mut App| store::view(&of, cx);
    div().id(ElementId::from((named("pic", m), i.to_string()))).max_w_full().w(px(wide)).aspect_ratio(ratio).rounded(T::R_CTL).cursor_pointer().tab_index(0).role(Role::Button).aria_label(f.name.clone())
        .focus_visible(|s| s.shadow(w::looks::ring(T::bg2()))).on_click(move |_, _, cx| press(cx))
        .child(gpui::img(ImageSource::Render(img)).size_full().rounded(T::R_CTL).object_fit(ObjectFit::Contain).with_fallback(|| div().into_any_element())).into_any_element()
}

/// A file 40 high with its size, downloaded by a press; one the server did not keep only says so.
fn file(m: &Msg, i: usize, f: &File) -> AnyElement {
    let gone = f.url.is_empty();
    let of = f.clone();
    let d = w::tip(div().id(ElementId::from((named("file", m), i.to_string()))), f.name.clone()).flex().items_center().gap(T::S_2).max_w_full().h(T::H_FIELD).px(T::S_3).border_1().border_color(T::line_2()).rounded(T::R_CTL)
        .text_color(if gone { T::t3() } else { T::t1() })
        .child(div().flex_none().text_color(T::t3()).child(w::ico(Ico::File, T::IC)))
        .child(div().min_w_0().truncate().child(f.name.clone()));
    if gone { return d.child(div().flex_none().text_size(T::TX_META).child("Not kept")).into_any_element(); }
    d.child(div().flex_none().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(crundi_core::files::size(f.size)))
        .child(div().flex_none().text_color(T::t3()).child(w::ico(Ico::Download, T::IC)))
        .cursor_pointer().tab_index(0).role(Role::Button).aria_label(format!("Download {}", f.name)).hover(|s| s.bg(T::bg3())).active(|s| s.bg(T::bg3())).focus_visible(|s| s.shadow(w::looks::ring(T::bg2())))
        .on_click(move |_, _, cx| store::save(&of, cx)).into_any_element()
}

pub fn message(m: &Rc<Msg>, thread: &Thread, fresh: bool, marked: bool, pics: &HashMap<String, Pic>, window: &mut Window, cx: &mut App) -> AnyElement {
    let files: Vec<AnyElement> = m.files.iter().enumerate().map(|(i, f)| {
        if !f.is_picture() { return file(m, i, f); }
        match pics.get(&f.url) {
            Some(Pic::Here(img)) => picture(m, i, f, img.clone(), window),
            // It did not come: it can still be downloaded.
            Some(Pic::Not) => file(m, i, f),
            Some(Pic::Wait) => div().into_any_element(),
            None => { let url = f.url.clone(); cx.defer(move |cx| store::want(&url, cx)); div().into_any_element() }
        }
    }).collect();
    let leads = m.leads(thread).map(|l| {
        let project = m.project.clone();
        let (label, icon) = match l { Leads::Chat(_) => ("Open chat", IconName::MessageSquare), Leads::Link(_) => ("Open", IconName::ExternalLink) };
        div().flex().mt(T::S_3).child(w::small_button(named("open", m), label, Some(icon), w::Kind::Default).on_click(move |_, window, cx| match &l { Leads::Chat(id) => store::to_chat(id, &project), Leads::Link(to) => store::to_link(to, window, cx) }))
    });
    div().id(named("msg", m)).w_full().max_w(sizes::MSG_W).p(T::S_3).border_1().border_color(if marked { T::accent() } else { T::line() }).rounded(T::R_CARD).bg(T::bg2()).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1())
        .child(head(m, fresh))
        .when(!m.words.is_empty(), |d| d.child(div().mt(sizes::TEXT_MT).line_height(relative(sizes::TEXT_LH)).relative().child(words(m, window)).child(w::find::own_mark(m.said[1].clone()))))
        .when(!files.is_empty(), |d| d.child(div().flex().flex_col().items_start().gap(T::S_2).mt(T::S_3).children(files)))
        .children(leads).into_any_element()
}
