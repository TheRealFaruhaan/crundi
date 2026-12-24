//! Cru's blocks on the live screen (crundi-voice.js blocksHtml), drawn
//! natively: heading, text, list (ordered or not), checklist, table,
//! progress, image (https, or a data: picture), chips coloured by tone
//! (ok green, warn yellow, bad red, info sky, muted). Every size and colour
//! a token; `kid` takes the kid screen's colours.

use crundi_theme::T;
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

/// About how wide `t` is, in em of Inter: the narrow letters, the wide ones and the rest (a 500 weight a little
/// wider). A card's table has no window to measure with (it is drawn for the kid's screen too), and its columns
/// must line up across rows, so each takes its widest cell by this (the web's auto table layout).
fn text_em(t: &str, bold: bool) -> f32 {
    let em: f32 = t.chars().map(|c| match c {
        'i' | 'j' | 'l' | 'I' | '.' | ',' | ':' | ';' | '\'' | '|' | '!' => 0.27,
        ' ' | 'f' | 't' | 'r' | '(' | ')' | '-' => 0.36,
        'm' | 'w' | 'M' | 'W' | '@' | '%' => 0.86,
        c if c.is_uppercase() || c.is_ascii_digit() => 0.64,
        _ => 0.54,
    }).sum();
    if bold { em * 1.05 } else { em }
}

pub fn blocks(list: &[Value], kid: bool) -> Div {
    let (fg, sub) = if kid { (T::kid_text(), T::kid_text()) } else { (T::text(), T::text_secondary()) };
    // (.crv-scr-b and .crv-card: 10 between blocks.)
    let mut d = div().flex().flex_col().gap(if kid { T::SP_8 } else { T::SP_10 }).text_color(fg);
    for (n, b) in list.iter().enumerate() {
        let el: Option<AnyElement> = match s(b, "type").as_str() {
            // (.crv-b-h 15/500; .crv-b-t in the box's own colour.)
            "heading" => Some(div().text_size(if kid { T::KID_HEADING } else { T::TEXT_15 }).font_weight(if kid { T::W_BOLD } else { T::W_500 }).child(s(b, "text")).into_any_element()),
            "text" => Some(div().text_size(if kid { T::KID_TEXT } else { T::TEXT_13 }).child(s(b, "text")).into_any_element()),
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
                // (.crv-b-c: 3 above, below and between the rows; a 13 box with a t3 edge, radius 4, 3 down, filled ok when done; done words t2, struck.)
                let mut l = div().flex().flex_col().gap(T::CRU_CHECK_GAP).py(T::CRU_CHECK_GAP);
                for it in b.get("items").and_then(|x| x.as_array()).cloned().unwrap_or_default() {
                    let done = it.get("done").and_then(|x| x.as_bool()).unwrap_or(false);
                    l = l.child(div().flex().items_start().gap(T::SP_8).text_size(T::TEXT_13)
                        .child(div().flex_none().size(T::CRU_CHECK).mt(T::CRU_CHECK_GAP).rounded(T::CRU_CHECK_R).border_1()
                            .map(|d| if done { d.bg(T::ok()).border_color(T::ok()) } else { d.border_color(T::t3()) }))
                        .child(div().flex_1().when(done, |d| d.line_through().text_color(sub)).child(s(&it, "text"))));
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
                // Each column as wide as its widest words (the header's in 500), in em of the cells' text.
                // (The kid's screen: larger and bold, so measured so too, never too narrow.)
                let size = if kid { T::TEXT_16 } else { T::TX };
                let ems: Vec<f32> = (0..n).map(|i| rows.iter().filter_map(|r| r.get(i)).map(|t| text_em(t, kid)).chain(heads.get(i).map(|t| text_em(t, true))).fold(1., f32::max)).collect();
                let line = |cells: &[String], head: bool| {
                    let mut r = div().flex().w_full().border_b_1().border_color(T::line()).when(head, |d| d.text_color(T::t2()).font_weight(T::W_500));
                    for (i, em) in ems.iter().enumerate() {
                        let t = cells.get(i).cloned().unwrap_or_default();
                        r = r.child(div().flex_grow(*em).flex_basis(size * *em + T::S_2 * 2.).min_w_0().px(T::S_2).py(T::S_1)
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
                    .child(div().h(T::SP_6).rounded(T::R_PILL).bg(T::bg3()).child(div().h_full().rounded(T::R_PILL).bg(if kid { T::accent() } else { T::t2() }).w(relative(v as f32 / 100.0))))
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

#[cfg(test)]
mod tests {
    use super::text_em;

    #[test]
    fn a_tables_columns_are_as_wide_as_the_webs() {
        // Measured on the web's card at 13 px: "Leaves" (500) 43, "Pearl Island" 69, "14:20" 33: never narrower
        // (it would wrap), and within a few px of them.
        for (t, bold, px) in [("Leaves", true, 43.), ("Pearl Island", false, 69.), ("14:20", false, 33.)] {
            let w = text_em(t, bold) * 13.;
            assert!(w >= px && w <= px + 6., "{t}: {w}");
        }
    }
}
