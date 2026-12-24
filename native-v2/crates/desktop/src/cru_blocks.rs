//! Cru's blocks on the live screen (crundi-voice.js blocksHtml), drawn
//! natively: heading, text, list (ordered or not), checklist, table,
//! progress, image (https, or a data: picture), chips coloured by tone
//! (ok green, warn yellow, bad red, info sky, muted). Every size and colour
//! a token; `kid` takes the kid screen's colours.

use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::Value;
use std::{collections::HashMap, sync::Arc};

fn s(v: &Value, k: &str) -> String { v.get(k).map(|x| match x { Value::String(s) => s.clone(), Value::Null => String::new(), o => o.to_string() }).unwrap_or_default() }

/// A tone's colour (TONE_COLOURS).
pub fn tone(t: &str) -> Hsla {
    // (.crv-b-ch: ok, warn, bad, muted t3, else info in Cru's listening colour.)
    match t { "ok" => T::ok(), "warn" => T::warn(), "bad" => T::bad(), "muted" => T::t3(), _ => T::cru_listen() }
}

thread_local! {
    /// data: pictures, decoded once.
    static PICS: std::cell::RefCell<HashMap<String, Option<Arc<RenderImage>>>> = std::cell::RefCell::new(HashMap::new());
}

fn data_image(url: &str) -> Option<Arc<RenderImage>> {
    PICS.with(|p| p.borrow_mut().entry(url.to_string()).or_insert_with(|| {
        use base64::Engine as _;
        let b64 = url.split_once(";base64,")?.1;
        let bytes = base64::engine::general_purpose::STANDARD.decode(b64).ok()?;
        let mut i = image::load_from_memory(&bytes).ok()?.to_rgba8();
        for px in i.chunks_exact_mut(4) { px.swap(0, 2); }
        Some(Arc::new(RenderImage::new([image::Frame::new(i)])))
    }).clone())
}

pub fn blocks(list: &[Value], kid: bool) -> Div {
    let (fg, sub) = if kid { (T::kid_text(), T::kid_text()) } else { (T::text(), T::text_secondary()) };
    let mut d = div().flex().flex_col().gap(T::SP_8).text_color(fg);
    for (n, b) in list.iter().enumerate() {
        let el: Option<AnyElement> = match s(b, "type").as_str() {
            "heading" => Some(div().text_size(if kid { T::KID_HEADING } else { T::TEXT_16 }).font_weight(T::W_BOLD).child(s(b, "text")).into_any_element()),
            "text" => Some(div().text_size(if kid { T::KID_TEXT } else { T::TEXT_13 }).text_color(sub).child(s(b, "text")).into_any_element()),
            "list" => {
                let ordered = b.get("ordered").and_then(|x| x.as_bool()).unwrap_or(false);
                let mut l = div().flex().flex_col().gap(T::SP_4).pl(T::SP_8);
                for (i, it) in b.get("items").and_then(|x| x.as_array()).cloned().unwrap_or_default().iter().enumerate() {
                    let t = match it { Value::String(s) => s.clone(), o => o.to_string() };
                    l = l.child(div().flex().gap(T::SP_8).text_size(T::TEXT_13)
                        .child(div().text_color(T::text_muted()).child(if ordered { format!("{}.", i + 1) } else { "•".to_string() }))
                        .child(div().flex_1().child(t)));
                }
                Some(l.into_any_element())
            }
            "checklist" => {
                let mut l = div().flex().flex_col().gap(T::SP_4);
                for it in b.get("items").and_then(|x| x.as_array()).cloned().unwrap_or_default() {
                    let done = it.get("done").and_then(|x| x.as_bool()).unwrap_or(false);
                    l = l.child(div().flex().items_center().gap(T::SP_8).text_size(T::TEXT_13)
                        .child(div().text_size(T::ICON_MD).text_color(if done { T::green() } else { T::text_muted() }).child(if done { IconName::SquareCheck } else { IconName::Square }))
                        .child(div().flex_1().when(done, |d| d.line_through().text_color(T::text_muted())).child(s(&it, "text"))));
                }
                Some(l.into_any_element())
            }
            "table" => {
                // (.crv-b-tb: no frame, a line under each row, the header and the first column in t2; the columns as wide
                // as their words, any room left shared out by the same measure, as a table's auto layout.)
                let cell = |c: &Value| match c { Value::String(s) => s.clone(), o => o.to_string() };
                let heads: Vec<String> = b.get("headers").and_then(|x| x.as_array()).map(|h| h.iter().map(cell).collect()).unwrap_or_default();
                let rows: Vec<Vec<String>> = b.get("rows").and_then(|x| x.as_array()).cloned().unwrap_or_default().iter().map(|r| r.as_array().cloned().unwrap_or_default().iter().map(cell).collect()).collect();
                let n = rows.iter().map(Vec::len).chain([heads.len()]).max().unwrap_or(0);
                let chars: Vec<usize> = (0..n).map(|i| rows.iter().filter_map(|r| r.get(i)).chain(heads.get(i)).map(|t| t.chars().count()).max().unwrap_or(1).max(1)).collect();
                let line = |cells: &[String], head: bool| {
                    let mut r = div().flex().w_full().border_b_1().border_color(T::line()).when(head, |d| d.text_color(T::t2()).font_weight(T::W_500));
                    for (i, w) in chars.iter().enumerate() {
                        let t = cells.get(i).cloned().unwrap_or_default();
                        r = r.child(div().flex_grow(*w as f32).flex_basis(T::CRU_TABLE_CH * *w as f32 + T::S_2 * 2.).min_w_0().px(T::S_2).py(T::S_1)
                            .when(i == 0 && !head, |d| d.text_color(T::t2())).child(t));
                    }
                    r
                };
                let mut t = div().flex().flex_col().w_full();
                if !heads.is_empty() { t = t.child(line(&heads, true)); }
                for r in &rows { t = t.child(line(r, false)); }
                Some(t.into_any_element())
            }
            "progress" => {
                let v = b.get("value").and_then(|x| x.as_f64()).unwrap_or(0.0).clamp(0.0, 100.0);
                Some(div().flex().flex_col().gap(T::SP_4)
                    .child(div().text_size(T::TEXT_12).text_color(sub).child(format!("{} {}%", s(b, "label"), v.round())))
                    .child(div().h(T::SP_6).rounded(T::R_PILL).bg(T::bg_tertiary()).child(div().h_full().rounded(T::R_PILL).bg(T::accent()).w(relative(v as f32 / 100.0))))
                    .into_any_element())
            }
            "image" => {
                let url = s(b, "url");
                if url.starts_with("data:image/") { data_image(&url).map(|i| gpui::img(ImageSource::Render(i)).max_w_full().max_h(T::CRU_SCREEN_H).object_fit(ObjectFit::Contain).into_any_element()) }
                else if url.starts_with("https:") { Some(gpui::img(SharedUri::from(url)).max_w_full().max_h(T::CRU_SCREEN_H).object_fit(ObjectFit::Contain).into_any_element()) }
                else { None }
            }
            "chips" => {
                let mut r = div().flex().flex_wrap().gap(T::SP_6);
                for c in b.get("items").and_then(|x| x.as_array()).cloned().unwrap_or_default() {
                    let col = tone(&s(&c, "tone"));
                    // (.crv-b-ch span: the tone in the words alone, on a line-2 edge, radius 6.)
                    r = r.child(div().px(T::S_2).py(px(2.)).rounded(T::CRV_CELL_R).border_1().border_color(T::line_2()).text_color(col).text_size(T::TEXT_12).child(s(&c, "text")));
                }
                Some(r.into_any_element())
            }
            _ => None,
        };
        if let Some(e) = el { d = d.child(div().id(("cru-block", n)).child(e)); }
    }
    d
}
