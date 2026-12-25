//! Cru's voices, a step further in from Cru's page: each can be heard before
//! it is used (the web's `chooser()`).

use super::Voice;
use crate::{services::kit as net, skills::kit::{self, s, Held as _}};
use crundi_core::voiceio::{self, Out};
use crundi_theme::Ico;
use crundi_widgets::{self as w, IconName};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::sync::mpsc::Sender;

const SAYS: &str = "Yes, Sir. Your weekly usage is at forty two percent, and all four services are running.";
pub const OWN: &str = "The device\u{2019}s own";

/// The list, what of it is shown, and the one being heard.
pub struct Voices {
    pub open: bool,
    pub list: Option<Vec<Value>>,
    pub scroll: ScrollHandle,
    british: bool,
    male: bool,
    /// The speaker, while one was heard here (dropped, it is silent).
    out: Option<Sender<Out>>,
    said: u64,
}

impl Voices {
    pub fn new() -> Self { Voices { open: false, list: None, scroll: ScrollHandle::new(), british: true, male: false, out: None, said: 0 } }
    pub fn quiet(&mut self) { self.said += 1; self.out = None; }
    pub fn named(&self, id: &str) -> String {
        if id.is_empty() { return OWN.into(); }
        self.list.iter().flatten().find(|v| s(v, "model") == id).map(|v| s(v, "name")).filter(|n| !n.is_empty()).unwrap_or_else(|| id.into())
    }
    /// By the two marks. A voice whose accent or gender is not listed stays.
    fn fit(&self) -> Vec<&Value> {
        self.list.iter().flatten().filter(|v| {
            let (a, g) = (s(v, "accent").to_lowercase(), s(v, "gender"));
            (!self.british || a.is_empty() || ["brit", "uk", "england"].iter().any(|b| a.contains(b))) && (!self.male || g.is_empty() || g == "male")
        }).collect()
    }
    pub fn state(&self) -> Value { json!({ "open": self.open, "british": self.british, "male": self.male, "of": self.list.as_ref().map(Vec::len), "shown": self.fit().iter().map(|v| s(v, "model")).collect::<Vec<_>>() }) }
}

/// Read them once (they do not change while the page stands).
pub fn load(me: &Entity<Voice>, cx: &mut App) {
    if me.read(cx).voices.list.is_some() || me.read(cx).set["deepgramKeySet"] != true { return; }
    let me = me.downgrade();
    net::go(cx, |api| api.get("/api/voice/voices"), move |r, cx| {
        let l = r.ok().filter(|v| v["ok"] == true).map(|v| kit::arr(&v, "voices").into_iter().cloned().collect()).unwrap_or_default();
        let _ = me.update(cx, |p, cx| { p.voices.list = Some(l); cx.notify(); });
    });
}

/// Say a sentence with it, from the first bytes on.
fn hear(me: &Entity<Voice>, id: &str, cx: &mut App) {
    let row = format!("hear:{id}");
    if me.read(cx).hold.busy(&row) { return; }
    let (out, n) = me.update(cx, |p, _| { p.voices.said += 1; (p.voices.out.get_or_insert_with(|| voiceio::speaker(|_| {})).clone(), p.voices.said) });
    let _ = out.send(Out::Stop);
    let body = json!({ "text": SAYS, "voice": id });
    let me2 = me.downgrade();
    me.update(cx, |p, cx| { p.voices_busy = Some(row.clone().into()); cx.notify(); });
    net::go(cx, move |api| {
        let mut carry: Vec<u8> = vec![];
        let (tx, tx2) = (out.clone(), out.clone());
        let mut began = false;
        let r = api.post_stream("/api/voice/speak?stream=1", &body, "audio/L16", &mut |ct, rate| { began = ct.starts_with("audio/L16"); if began { let _ = tx.send(Out::Begin(n, crundi_core::voice::speak_rate(rate, ct))); } }, &mut |b| {
            carry.extend_from_slice(b);
            let whole = carry.len() / 2 * 2;
            let pcm: Vec<i16> = carry[..whole].chunks_exact(2).map(|c| i16::from_le_bytes([c[0], c[1]])).collect();
            carry.drain(..whole);
            tx2.send(Out::Pcm(n, pcm)).is_ok()
        });
        let _ = out.send(Out::End(n));
        r.map(|_| began)
    }, move |r, cx| {
        let mine = me2.update(cx, |p, cx| { let mine = p.voices.said == n; if p.voices_busy.as_deref() == Some(row.as_str()) { p.voices_busy = None; cx.notify(); } mine }).unwrap_or(false);
        if mine && !matches!(r, Ok(true)) { net::err(cx, "Could not play that voice"); }
    });
}

/// The step's controls: `british`, `male`, `hear <id>`, `use <id>`.
pub fn choose(me: &Entity<Voice>, name: &str, v: &str, cx: &mut App) -> bool {
    if !me.read(cx).voices.open { return false; }
    match name {
        "british" | "male" => me.update(cx, |p, cx| { let on = v == "true"; if name == "male" { p.voices.male = on } else { p.voices.british = on } cx.notify(); }),
        "hear" if !v.is_empty() => hear(me, v, cx),
        "use" => { let v = v.to_string(); Voice::put(me, format!("voice:{v}"), json!(true), json!({ "ttsVoice": v }), cx) }
        _ => return false,
    }
    true
}

/// The step itself.
pub fn view(p: &Voice, cx: &Context<Voice>) -> AnyElement {
    let now = s(&p.set, "ttsVoice");
    let keyed = p.set["deepgramKeySet"] == true;
    let hears = crundi_shell::caps::has(cx, "voice-tts-stream") != Some(false);
    let acts = |id: &str, can: bool| {
        let (on, busy) = (id == now, p.hold.busy(&format!("voice:{id}")));
        let use_ = ElementId::Name(format!("use-{id}").into());
        let use_ = if busy { w::busy(use_, "Use", w::Kind::Default, w::Ctl::Small) } else {
            let b = w::small_button(use_, if on { "In use" } else { "Use" }, None, w::Kind::Default);
            if on { w::disabled(b, true) } else { b.on_click(kit::press(cx, "use", id)) }
        };
        kit::ctls().when(can && hears, |d| {
            let key = ElementId::Name(format!("hear-{id}").into());
            d.child(if p.voices_busy.as_deref() == Some(format!("hear:{id}").as_str()) { w::busy(key, "Hear", w::Kind::Default, w::Ctl::Small) } else { w::small_button(key, "Hear", Some(IconName::Play), w::Kind::Default).on_click(kit::press(cx, "hear", id)) })
        }).child(use_)
    };
    let row = |id: &str, name: String, desc: String, can: bool| w::set_row(kit::row_id(&format!("voice-{id}")), name).desc(desc).error(p.hold.wrong(&format!("voice:{id}"))).control(acts(id, can));
    let mut card = w::list_card().row(row("", "The device\u{2019}s own voice".into(), "Costs nothing. Sounds different on each device.".into(), false));
    let fit = p.voices.fit();
    for v in &fit {
        let accent = s(v, "accent");
        let about = [if accent.is_empty() { "accent not listed".into() } else { accent }, s(v, "gender")].into_iter().filter(|t| !t.is_empty()).collect::<Vec<_>>().join(", ");
        card = card.row(row(&s(v, "model"), s(v, "name"), about, true));
    }
    let box_ = div().w_full().flex().flex_col().gap(crundi_theme::T::S_2);
    if !keyed { return box_.child(card).child(kit::words("Cru\u{2019}s own voices need a Deepgram key, under Keys.")).into_any_element(); }
    let me = cx.weak_entity();
    let mark = |name: &'static str, label: &'static str, on: bool| { let me = me.clone(); w::check(name, label, on, move |on, window, cx| if let Some(me) = me.upgrade() { let on = on.to_string(); window.defer(cx, move |window, cx| { Voice::choose(&me, name, &on, window, cx); }); }) };
    box_.child(kit::acts().child(mark("british", "British", p.voices.british)).child(mark("male", "Male", p.voices.male)))
        .child(if p.voices.list.is_none() { w::loading("Loading\u{2026}").into_any_element() } else { card.into_any_element() })
        .when(p.voices.list.is_some() && fit.is_empty(), |d| d.child(w::empty_state("No voice is both").icon(Ico::Search)))
        .into_any_element()
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn british_and_male_together() {
        let mut v = Voices::new();
        v.list = Some(vec![json!({ "model": "a", "name": "Ada", "accent": "British", "gender": "female" }), json!({ "model": "b", "name": "Ben", "accent": "American", "gender": "male" }), json!({ "model": "c", "name": "Cy" })]);
        let ids = |v: &Voices| v.fit().iter().map(|x| s(x, "model")).collect::<String>();
        assert_eq!(ids(&v), "ac");
        v.male = true;
        assert_eq!(ids(&v), "c");
        v.british = false;
        assert_eq!(ids(&v), "bc");
        assert_eq!((v.named("b"), v.named("x"), v.named("")), ("Ben".into(), "x".into(), OWN.into()));
    }
}
